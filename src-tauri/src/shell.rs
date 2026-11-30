//! Shell resolution and spawn-spec construction.
//!
//! The frontend never supplies an executable path: it picks one of a fixed set
//! of shell kinds, which this module maps to known executables.

use crate::pty::{SessionKind, SpawnSpec};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShellChoice {
    Default,
    Zsh,
    Bash,
    Sh,
    Powershell,
    Pwsh,
    Cmd,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    Posix,
    PowerShell,
    Cmd,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedShell {
    pub program: String,
    pub family: Family,
    /// Basename, e.g. `zsh` or `powershell`.
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellOption {
    pub id: ShellChoice,
    pub label: String,
    pub available: bool,
}

/// Pick the POSIX shell to use as the default (pure for testing).
pub fn pick_posix_default(
    env_shell: Option<&str>,
    exists: &dyn Fn(&str) -> bool,
) -> Option<String> {
    if let Some(s) = env_shell {
        if !s.is_empty() && exists(s) {
            return Some(s.to_string());
        }
    }
    for cand in ["/bin/zsh", "/bin/bash", "/usr/bin/bash", "/bin/sh"] {
        if exists(cand) {
            return Some(cand.to_string());
        }
    }
    None
}

fn file_exists(p: &str) -> bool {
    Path::new(p).is_file()
}

fn find_in_path(exe: &str) -> Option<String> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let cand = dir.join(exe);
        if cand.is_file() {
            return Some(cand.to_string_lossy().into_owned());
        }
    }
    None
}

fn family_of(name: &str) -> Family {
    let n = name.to_ascii_lowercase();
    let n = n.trim_end_matches(".exe");
    match n {
        "powershell" | "pwsh" => Family::PowerShell,
        "cmd" => Family::Cmd,
        _ => Family::Posix,
    }
}

pub fn resolve_shell(choice: ShellChoice) -> Result<ResolvedShell, String> {
    let program = match choice {
        ShellChoice::Default => {
            if cfg!(windows) {
                find_in_path("powershell.exe").unwrap_or_else(|| "powershell.exe".into())
            } else {
                let env_shell = std::env::var("SHELL").ok();
                pick_posix_default(env_shell.as_deref(), &file_exists).ok_or_else(|| {
                    "no usable shell found (looked at $SHELL, zsh, bash, sh)".to_string()
                })?
            }
        }
        ShellChoice::Zsh => find_posix("zsh")?,
        ShellChoice::Bash => find_posix("bash")?,
        ShellChoice::Sh => find_posix("sh")?,
        ShellChoice::Powershell => find_in_path(if cfg!(windows) {
            "powershell.exe"
        } else {
            "powershell"
        })
        .ok_or("PowerShell was not found on PATH")?,
        ShellChoice::Pwsh => find_in_path(if cfg!(windows) { "pwsh.exe" } else { "pwsh" })
            .ok_or("PowerShell 7 (pwsh) was not found on PATH")?,
        ShellChoice::Cmd => {
            if cfg!(windows) {
                std::env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".into())
            } else {
                return Err("cmd.exe is only available on Windows".into());
            }
        }
    };
    let name = Path::new(&program)
        .file_stem()
        .map(|s| s.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    Ok(ResolvedShell {
        family: family_of(&name),
        name,
        program,
    })
}

fn find_posix(name: &str) -> Result<String, String> {
    for dir in ["/bin", "/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"] {
        let p = format!("{dir}/{name}");
        if file_exists(&p) {
            return Ok(p);
        }
    }
    find_in_path(name).ok_or_else(|| format!("{name} was not found"))
}

pub fn list_shells() -> Vec<ShellOption> {
    let mut v = vec![ShellOption {
        id: ShellChoice::Default,
        label: "System default".into(),
        available: resolve_shell(ShellChoice::Default).is_ok(),
    }];
    let candidates: &[(ShellChoice, &str)] = if cfg!(windows) {
        &[
            (ShellChoice::Powershell, "Windows PowerShell"),
            (ShellChoice::Pwsh, "PowerShell 7"),
            (ShellChoice::Cmd, "Command Prompt"),
        ]
    } else {
        &[
            (ShellChoice::Zsh, "zsh"),
            (ShellChoice::Bash, "bash"),
            (ShellChoice::Sh, "sh"),
            (ShellChoice::Pwsh, "PowerShell 7"),
        ]
    };
    for (id, label) in candidates {
        v.push(ShellOption {
            id: *id,
            label: (*label).into(),
            available: resolve_shell(*id).is_ok(),
        });
    }
    v
}

/// Strip the `\\?\` verbatim prefix Windows' canonicalize adds; cmd.exe and many
/// tools choke on it.
pub fn clean_path(p: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let s = p.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    p
}

pub fn validate_cwd(path: &str) -> Result<PathBuf, String> {
    if path.trim().is_empty() {
        return Err("working directory is empty".into());
    }
    let p = expand_home(path);
    let canon = p
        .canonicalize()
        .map_err(|e| format!("cannot use `{path}` as working directory: {e}"))?;
    if !canon.is_dir() {
        return Err(format!("`{path}` is not a directory"));
    }
    Ok(clean_path(canon))
}

pub fn expand_home(path: &str) -> PathBuf {
    if path == "~" || path.starts_with("~/") || path.starts_with("~\\") {
        if let Some(home) = home_dir() {
            return if path.len() <= 2 {
                home
            } else {
                home.join(&path[2..])
            };
        }
    }
    PathBuf::from(path)
}

pub fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("USERPROFILE").map(PathBuf::from)
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

pub fn validate_command(command: &str) -> Result<(), String> {
    if command.trim().is_empty() {
        return Err("the command is empty".into());
    }
    if command.len() > 8192 {
        return Err("the command is too long".into());
    }
    if command.contains('\0') {
        return Err("the command contains a NUL byte".into());
    }
    Ok(())
}

pub struct BuildArgs<'a> {
    pub kind: SessionKind,
    pub shell: ShellChoice,
    pub cwd: &'a str,
    /// `None` → interactive shell. `Some` → run that command line.
    pub command: Option<&'a str>,
    pub label: &'a str,
    pub cols: u16,
    pub rows: u16,
}

pub fn build_spec(a: BuildArgs) -> Result<SpawnSpec, String> {
    let shell = resolve_shell(a.shell)?;
    let cwd = validate_cwd(a.cwd)?;
    if let Some(c) = a.command {
        validate_command(c)?;
    }
    let args = shell_args(&shell, a.command);
    let mut env = vec![
        ("TERM".to_string(), "xterm-256color".to_string()),
        ("COLORTERM".to_string(), "truecolor".to_string()),
        ("TERM_PROGRAM".to_string(), "PDI-Device-Lab".to_string()),
    ];
    if !cfg!(windows) && std::env::var_os("LANG").is_none() {
        env.push(("LANG".into(), "en_US.UTF-8".into()));
    }
    Ok(SpawnSpec {
        kind: a.kind,
        label: a.label.to_string(),
        program: shell.program,
        args,
        cwd,
        env,
        cols: a.cols,
        rows: a.rows,
    })
}

pub fn shell_args(shell: &ResolvedShell, command: Option<&str>) -> Vec<String> {
    match (shell.family, command) {
        // Login + interactive so PATH managers (nvm, fnm, volta, brew) from
        // .zprofile/.zshrc/.bash_profile are loaded exactly like in Terminal.app.
        (Family::Posix, None) => match shell.name.as_str() {
            "zsh" | "bash" | "fish" => vec!["-l".into()],
            _ => vec![],
        },
        (Family::Posix, Some(c)) => match shell.name.as_str() {
            "zsh" | "bash" => vec!["-l".into(), "-i".into(), "-c".into(), c.into()],
            "fish" => vec!["-l".into(), "-i".into(), "-c".into(), c.into()],
            _ => vec!["-c".into(), c.into()],
        },
        (Family::PowerShell, None) => vec!["-NoLogo".into()],
        (Family::PowerShell, Some(c)) => vec!["-NoLogo".into(), "-Command".into(), c.into()],
        (Family::Cmd, None) => vec![],
        (Family::Cmd, Some(c)) => vec!["/C".into(), c.into()],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn respects_shell_env_when_it_exists() {
        let exists = |p: &str| p == "/usr/local/bin/fish" || p == "/bin/zsh";
        assert_eq!(
            pick_posix_default(Some("/usr/local/bin/fish"), &exists).as_deref(),
            Some("/usr/local/bin/fish")
        );
    }

    #[test]
    fn falls_back_when_shell_env_is_missing_or_bogus() {
        let exists = |p: &str| p == "/bin/bash";
        assert_eq!(
            pick_posix_default(Some("/nope"), &exists).as_deref(),
            Some("/bin/bash")
        );
        assert_eq!(
            pick_posix_default(None, &exists).as_deref(),
            Some("/bin/bash")
        );
        assert_eq!(
            pick_posix_default(Some(""), &|p| p == "/bin/zsh").as_deref(),
            Some("/bin/zsh")
        );
        assert_eq!(pick_posix_default(None, &|_| false), None);
    }

    fn rs(name: &str, family: Family) -> ResolvedShell {
        ResolvedShell {
            program: name.into(),
            family,
            name: name.into(),
        }
    }

    #[test]
    fn posix_args_use_login_interactive_for_commands() {
        assert_eq!(shell_args(&rs("zsh", Family::Posix), None), vec!["-l"]);
        assert_eq!(
            shell_args(&rs("zsh", Family::Posix), Some("npm run dev")),
            vec!["-l", "-i", "-c", "npm run dev"]
        );
        assert_eq!(
            shell_args(&rs("bash", Family::Posix), Some("ls")),
            vec!["-l", "-i", "-c", "ls"]
        );
        assert_eq!(
            shell_args(&rs("sh", Family::Posix), Some("ls")),
            vec!["-c", "ls"]
        );
        assert!(shell_args(&rs("sh", Family::Posix), None).is_empty());
    }

    #[test]
    fn windows_shell_args() {
        assert_eq!(
            shell_args(&rs("powershell", Family::PowerShell), None),
            vec!["-NoLogo"]
        );
        assert_eq!(
            shell_args(&rs("powershell", Family::PowerShell), Some("npm run dev")),
            vec!["-NoLogo", "-Command", "npm run dev"]
        );
        assert_eq!(
            shell_args(&rs("cmd", Family::Cmd), Some("npm run dev")),
            vec!["/C", "npm run dev"]
        );
        assert!(shell_args(&rs("cmd", Family::Cmd), None).is_empty());
    }

    #[test]
    fn family_detection() {
        assert_eq!(family_of("powershell.exe"), Family::PowerShell);
        assert_eq!(family_of("pwsh"), Family::PowerShell);
        assert_eq!(family_of("CMD.EXE"), Family::Cmd);
        assert_eq!(family_of("zsh"), Family::Posix);
    }

    #[test]
    fn command_validation() {
        assert!(validate_command("npm run dev").is_ok());
        assert!(validate_command("   ").is_err());
        assert!(validate_command("a\0b").is_err());
        assert!(validate_command(&"x".repeat(9000)).is_err());
    }

    #[test]
    fn cwd_validation() {
        let d = tempfile::tempdir().unwrap();
        assert!(validate_cwd(d.path().to_str().unwrap()).is_ok());
        assert!(validate_cwd("/definitely/not/here").is_err());
        let f = d.path().join("f.txt");
        std::fs::write(&f, "x").unwrap();
        assert!(validate_cwd(f.to_str().unwrap()).is_err());
        assert!(validate_cwd("").is_err());
    }

    #[test]
    #[cfg(unix)]
    fn build_spec_for_a_server_command() {
        let d = tempfile::tempdir().unwrap();
        let spec = build_spec(BuildArgs {
            kind: SessionKind::Server,
            shell: ShellChoice::Sh,
            cwd: d.path().to_str().unwrap(),
            command: Some("echo hi"),
            label: "Server",
            cols: 80,
            rows: 24,
        })
        .unwrap();
        assert_eq!(spec.args, vec!["-c", "echo hi"]);
        assert!(spec
            .env
            .iter()
            .any(|(k, v)| k == "TERM" && v == "xterm-256color"));
    }
}
