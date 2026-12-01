//! Keep a local copy of the user's GitHub repositories: clone what is missing and
//! `git pull --ff-only` what exists. Uses the installed `gh` and `git` programs
//! (no shell, fixed argument lists) so authentication stays in the user's own tools.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

#[derive(Debug, Clone, PartialEq)]
pub struct RepoRef {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "message")]
pub enum Outcome {
    Cloned,
    Updated,
    UpToDate,
    Skipped(String),
    Failed(String),
}

/// Folders where `gh` and `git` usually live. A desktop app launched from Finder or the
/// Start menu does not inherit the shell's PATH, so these are added explicitly.
fn extra_dirs() -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    #[cfg(unix)]
    for d in [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/opt/local/bin",
        "/home/linuxbrew/.linuxbrew/bin",
    ] {
        v.push(PathBuf::from(d));
    }
    #[cfg(windows)]
    {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(var) {
                let base = PathBuf::from(base);
                v.push(base.join("GitHub CLI"));
                v.push(base.join("Git").join("cmd"));
            }
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local);
            v.push(local.join("Programs").join("GitHub CLI"));
            v.push(local.join("Programs").join("Git").join("cmd"));
        }
    }
    v
}

/// The current PATH followed by the usual install folders (duplicates removed).
pub fn search_path() -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for d in extra_dirs() {
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

fn command(program: &str) -> Command {
    let mut c = Command::new(program);
    // `git` finds `gh` (credential helper) through this PATH, `Command` finds `program` through it.
    c.env("PATH", search_path())
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

/// `git` with the GitHub CLI as credential helper, so private repositories work
/// with whatever `gh auth login` already stored.
fn git() -> Command {
    let mut c = command("git");
    c.args([
        "-c",
        "credential.helper=",
        "-c",
        "credential.helper=!gh auth git-credential",
    ]);
    c
}

fn first_line(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("")
        .chars()
        .take(300)
        .collect()
}

fn run(mut c: Command) -> Result<Output, String> {
    c.output().map_err(|e| e.to_string())
}

/// Default destination: `<home>\github` on Windows (the user-profile folder, e.g.
/// `C:\Users\Luis Nieto Andia\github`), `<home>/Downloads/github` elsewhere.
pub fn default_dir(home: PathBuf) -> PathBuf {
    if cfg!(windows) {
        home.join("github")
    } else {
        home.join("Downloads").join("github")
    }
}

/// A repository name that is safe as a single folder name.
pub fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

pub fn parse_repo_list(json: &str) -> Result<Vec<RepoRef>, String> {
    let v: serde_json::Value =
        serde_json::from_str(json).map_err(|e| format!("unexpected output from gh: {e}"))?;
    let arr = v.as_array().ok_or("unexpected output from gh")?;
    let mut out: Vec<RepoRef> = arr
        .iter()
        .filter_map(|r| {
            Some(RepoRef {
                name: r.get("name")?.as_str()?.to_string(),
                url: r.get("url")?.as_str()?.to_string(),
            })
        })
        .collect();
    out.sort_by_key(|a| a.name.to_lowercase());
    Ok(out)
}

/// Ensure `git` and a logged-in `gh` exist; returns a message the user can act on.
pub fn check_tools() -> Result<(), String> {
    if run({
        let mut c = command("git");
        c.arg("--version");
        c
    })
    .is_err()
    {
        return Err(
            "Git is not installed. Install it from https://git-scm.com and try again.".into(),
        );
    }
    let mut c = command("gh");
    c.args(["auth", "status"]);
    match run(c) {
        Err(_) => Err("The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, then run “gh auth login” once.".into()),
        Ok(o) if !o.status.success() => Err("You are not signed in to GitHub. Run “gh auth login” in a terminal once, then try again.".into()),
        Ok(_) => Ok(()),
    }
}

pub fn list_repos(owner: Option<&str>) -> Result<Vec<RepoRef>, String> {
    let mut c = command("gh");
    c.args(["repo", "list"]);
    if let Some(o) = owner.map(str::trim).filter(|o| !o.is_empty()) {
        if !o.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err(format!(
                "`{o}` is not a valid GitHub user or organisation name"
            ));
        }
        c.arg(o);
    }
    c.args(["--limit", "1000", "--no-archived", "--json", "name,url"]);
    let out = run(c)?;
    if !out.status.success() {
        return Err(first_line(&out.stderr));
    }
    parse_repo_list(&String::from_utf8_lossy(&out.stdout))
}

pub fn sync_repo(dir: &Path, repo: &RepoRef) -> Outcome {
    if !safe_name(&repo.name) {
        return Outcome::Skipped("unusual repository name".into());
    }
    let dest: PathBuf = dir.join(&repo.name);
    if !dest.exists() {
        let mut c = git();
        c.arg("clone").arg("--").arg(&repo.url).arg(&dest);
        return match run(c) {
            Ok(o) if o.status.success() => Outcome::Cloned,
            Ok(o) => Outcome::Failed(first_line(&o.stderr)),
            Err(e) => Outcome::Failed(e),
        };
    }
    if !dest.join(".git").exists() {
        return Outcome::Skipped("the folder exists but is not a Git repository".into());
    }
    let mut c = git();
    c.arg("-C").arg(&dest).args(["pull", "--ff-only"]);
    match run(c) {
        Ok(o) if o.status.success() => {
            if String::from_utf8_lossy(&o.stdout).contains("Already up to date") {
                Outcome::UpToDate
            } else {
                Outcome::Updated
            }
        }
        Ok(o) => Outcome::Failed(first_line(&o.stderr)),
        Err(e) => Outcome::Failed(e),
    }
}

#[derive(Debug, Default, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub cloned: u32,
    pub updated: u32,
    pub up_to_date: u32,
    pub skipped: u32,
    pub failed: u32,
}

impl Summary {
    pub fn add(&mut self, o: &Outcome) {
        match o {
            Outcome::Cloned => self.cloned += 1,
            Outcome::Updated => self.updated += 1,
            Outcome::UpToDate => self.up_to_date += 1,
            Outcome::Skipped(_) => self.skipped += 1,
            Outcome::Failed(_) => self.failed += 1,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn sh(dir: &Path, args: &[&str]) {
        let o = Command::new("git")
            .current_dir(dir)
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .output()
            .unwrap();
        assert!(
            o.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&o.stderr)
        );
    }

    /// A "remote" with one commit, returned as a file path usable as a clone URL.
    fn remote(root: &Path, name: &str) -> RepoRef {
        let work = root.join(format!("{name}-work"));
        fs::create_dir_all(&work).unwrap();
        sh(&work, &["init", "-q", "-b", "main"]);
        fs::write(work.join("a.txt"), "1").unwrap();
        sh(&work, &["add", "."]);
        sh(&work, &["commit", "-q", "-m", "one"]);
        RepoRef {
            name: name.into(),
            url: work.to_string_lossy().into_owned(),
        }
    }

    #[test]
    fn parses_gh_json_sorted_and_ignores_bad_entries() {
        let r = parse_repo_list(r#"[{"name":"b","url":"https://github.com/u/b"},{"name":"A","url":"https://github.com/u/A"},{"nope":1}]"#).unwrap();
        assert_eq!(
            r.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(),
            ["A", "b"]
        );
        assert!(parse_repo_list("not json").is_err());
        assert!(parse_repo_list("{}").is_err());
    }

    #[test]
    fn default_folder_depends_on_the_platform() {
        let d = default_dir(PathBuf::from("home"));
        if cfg!(windows) {
            assert_eq!(d, PathBuf::from("home").join("github"));
        } else {
            assert_eq!(d, PathBuf::from("home").join("Downloads").join("github"));
        }
    }

    #[test]
    fn only_plain_names_become_folders() {
        assert!(safe_name("raw-studio") && safe_name("Pano_Studio.v2"));
        assert!(
            !safe_name("")
                && !safe_name("..")
                && !safe_name(".git")
                && !safe_name("a/b")
                && !safe_name("a\\b")
                && !safe_name("a b")
        );
        let d = tempfile::tempdir().unwrap();
        let o = sync_repo(
            d.path(),
            &RepoRef {
                name: "../evil".into(),
                url: "x".into(),
            },
        );
        assert!(matches!(o, Outcome::Skipped(_)));
        assert!(!d.path().join("../evil").exists());
    }

    #[test]
    fn clones_then_reports_up_to_date_then_pulls_new_commits() {
        let d = tempfile::tempdir().unwrap();
        let repo = remote(d.path(), "proj");
        let dest = d.path().join("github");
        fs::create_dir(&dest).unwrap();

        assert_eq!(sync_repo(&dest, &repo), Outcome::Cloned);
        assert!(dest.join("proj/a.txt").is_file());
        assert_eq!(sync_repo(&dest, &repo), Outcome::UpToDate);

        let work = Path::new(&repo.url);
        fs::write(work.join("b.txt"), "2").unwrap();
        sh(work, &["add", "."]);
        sh(work, &["commit", "-q", "-m", "two"]);
        assert_eq!(sync_repo(&dest, &repo), Outcome::Updated);
        assert!(dest.join("proj/b.txt").is_file());
    }

    #[test]
    fn never_touches_diverged_or_foreign_folders() {
        let d = tempfile::tempdir().unwrap();
        let repo = remote(d.path(), "p2");
        let dest = d.path().join("github");
        fs::create_dir(&dest).unwrap();
        assert_eq!(sync_repo(&dest, &repo), Outcome::Cloned);

        // local commit + remote commit → fast-forward is impossible, nothing is merged or overwritten
        let local = dest.join("p2");
        fs::write(local.join("mine.txt"), "x").unwrap();
        sh(&local, &["add", "."]);
        sh(&local, &["commit", "-q", "-m", "local"]);
        let work = Path::new(&repo.url);
        fs::write(work.join("theirs.txt"), "y").unwrap();
        sh(work, &["add", "."]);
        sh(work, &["commit", "-q", "-m", "remote"]);
        assert!(matches!(sync_repo(&dest, &repo), Outcome::Failed(_)));
        assert!(local.join("mine.txt").is_file() && !local.join("theirs.txt").exists());

        // a plain folder with the same name is left alone
        fs::create_dir(dest.join("plain")).unwrap();
        fs::write(dest.join("plain/keep.txt"), "k").unwrap();
        let o = sync_repo(
            &dest,
            &RepoRef {
                name: "plain".into(),
                url: repo.url.clone(),
            },
        );
        assert!(matches!(o, Outcome::Skipped(_)));
        assert!(dest.join("plain/keep.txt").is_file());
    }

    #[test]
    fn search_path_keeps_the_current_path_and_adds_install_folders() {
        let p = std::env::split_paths(&search_path()).collect::<Vec<_>>();
        if let Some(cur) = std::env::var_os("PATH") {
            for d in std::env::split_paths(&cur) {
                assert!(p.contains(&d));
            }
        }
        #[cfg(unix)]
        assert!(p.contains(&PathBuf::from("/opt/homebrew/bin")));
        // Extra folders are only added when missing; entries the user's own PATH
        // already repeats are not our concern.
        let own = std::env::var_os("PATH")
            .map(|c| std::env::split_paths(&c).count())
            .unwrap_or(0);
        assert!(p.len() <= own + extra_dirs().len());
    }

    #[test]
    fn summary_counts_each_outcome() {
        let mut s = Summary::default();
        for o in [
            Outcome::Cloned,
            Outcome::Updated,
            Outcome::UpToDate,
            Outcome::UpToDate,
            Outcome::Skipped("x".into()),
            Outcome::Failed("y".into()),
        ] {
            s.add(&o);
        }
        assert_eq!(
            s,
            Summary {
                cloned: 1,
                updated: 1,
                up_to_date: 2,
                skipped: 1,
                failed: 1
            }
        );
    }
}
