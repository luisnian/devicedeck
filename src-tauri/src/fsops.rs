//! The only filesystem operations the UI can request, each narrowly typed.

use crate::shell::{clean_path, expand_home};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
const MAX_PNG_BYTES: usize = 96 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirInfo {
    pub path: String,
    pub name: String,
    pub has_package_json: bool,
    pub package_manager: Option<String>,
    pub suggested_command: Option<String>,
    /// "worker" (Cloudflare, wrangler), "node", or "unknown".
    pub kind: String,
    /// package.json exists but dependencies are not installed.
    pub needs_install: bool,
}

/// Check that `path` is a directory and describe it (never reads file contents
/// other than a possible `package.json` scripts hint).
pub fn describe_project_dir(path: &str) -> Result<DirInfo, String> {
    let p = expand_home(path);
    let canon = p
        .canonicalize()
        .map_err(|e| format!("cannot open `{path}`: {e}"))?;
    if !canon.is_dir() {
        return Err(format!("`{path}` is not a directory"));
    }
    let canon = clean_path(canon);
    let name = canon
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| canon.to_string_lossy().into_owned());
    let pkg = canon.join("package.json");
    let has_pkg = pkg.is_file();
    let pm = if canon.join("pnpm-lock.yaml").exists() {
        Some("pnpm")
    } else if canon.join("yarn.lock").exists() {
        Some("yarn")
    } else if canon.join("bun.lockb").exists() || canon.join("bun.lock").exists() {
        Some("bun")
    } else if has_pkg {
        Some("npm")
    } else {
        None
    };
    let is_worker = ["wrangler.toml", "wrangler.json", "wrangler.jsonc"]
        .iter()
        .any(|f| canon.join(f).is_file());
    let pm_name = pm.unwrap_or("npm");
    let script = if has_pkg {
        suggest_script(&pkg, pm_name)
    } else {
        None
    };
    let suggested = if is_worker {
        // Prefer the project's own script when it already runs wrangler.
        match script {
            Some(s) if script_mentions_wrangler(&pkg) => Some(s),
            _ => Some(wrangler_command(pm_name)),
        }
    } else {
        script
    };
    let kind = if is_worker {
        "worker"
    } else if has_pkg {
        "node"
    } else {
        "unknown"
    };
    Ok(DirInfo {
        kind: kind.into(),
        needs_install: has_pkg && !canon.join("node_modules").is_dir(),
        path: canon.to_string_lossy().into_owned(),
        name,
        has_package_json: has_pkg,
        package_manager: pm.map(String::from),
        suggested_command: suggested,
    })
}

fn wrangler_command(pm: &str) -> String {
    match pm {
        "pnpm" => "pnpm exec wrangler dev",
        "yarn" => "yarn wrangler dev",
        "bun" => "bunx wrangler dev",
        _ => "npx wrangler dev",
    }
    .to_string()
}

fn script_mentions_wrangler(pkg: &Path) -> bool {
    let Ok(text) = fs::read_to_string(pkg) else {
        return false;
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
        return false;
    };
    let Some(scripts) = v.get("scripts").and_then(|s| s.as_object()) else {
        return false;
    };
    ["dev", "start", "serve"]
        .iter()
        .find_map(|k| scripts.get(*k))
        .and_then(|s| s.as_str())
        .is_some_and(|s| s.contains("wrangler"))
}

fn suggest_script(pkg: &Path, pm: &str) -> Option<String> {
    let text = fs::read_to_string(pkg).ok()?;
    if text.len() > 512 * 1024 {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    let scripts = v.get("scripts")?.as_object()?;
    let script = ["dev", "start", "serve"]
        .into_iter()
        .find(|s| scripts.contains_key(*s))?;
    Some(match (pm, script) {
        ("npm", "start") => "npm start".to_string(),
        ("yarn", s) => format!("yarn {s}"),
        (pm, s) => format!("{pm} run {s}"),
    })
}

/// Turn arbitrary text into a safe single path component.
pub fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let cleaned = cleaned.trim_matches(|c| c == '.' || c == '_').to_string();
    let cleaned = if cleaned.is_empty() {
        "screenshot".to_string()
    } else {
        cleaned
    };
    let mut out: String = cleaned.chars().take(120).collect();
    if !out.to_ascii_lowercase().ends_with(".png") {
        out.push_str(".png");
    }
    out
}

/// Visual-regression image kinds; each lives in its own folder.
const VISUAL_KINDS: [&str; 3] = ["baseline", "current", "diff"];

fn visual_path(
    dir: &str,
    project: &str,
    kind: &str,
    name: &str,
    create: bool,
) -> Result<PathBuf, String> {
    if !VISUAL_KINDS.contains(&kind) {
        return Err("unknown image kind".into());
    }
    let root = expand_home(dir);
    if !root.is_dir() {
        return Err(format!("folder `{}` does not exist", root.display()));
    }
    let project = sanitize_filename(project);
    let project = project.trim_end_matches(".png");
    let folder = root.join(project).join("visual").join(kind);
    if create {
        fs::create_dir_all(&folder)
            .map_err(|e| format!("cannot create `{}`: {e}", folder.display()))?;
    }
    Ok(folder.join(sanitize_filename(name)))
}

/// Write (or replace) a visual-regression PNG at
/// `<dir>/<project>/visual/<kind>/<name>.png`.
pub fn visual_write(
    dir: &str,
    project: &str,
    kind: &str,
    name: &str,
    data_b64: &str,
) -> Result<PathBuf, String> {
    let payload = data_b64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(data_b64);
    let bytes = B64
        .decode(payload.trim())
        .map_err(|_| "image data is not valid base64".to_string())?;
    if bytes.len() < 33 || bytes[..8] != PNG_MAGIC {
        return Err("image data is not a PNG image".into());
    }
    if bytes.len() > MAX_PNG_BYTES {
        return Err("image is too large".into());
    }
    let path = visual_path(dir, project, kind, name, true)?;
    let tmp = path.with_extension("png.tmp");
    fs::write(&tmp, &bytes).map_err(|e| format!("cannot write image: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("cannot replace image: {e}"))?;
    Ok(path)
}

/// Read a visual-regression PNG as base64; `None` when it does not exist.
pub fn visual_read(
    dir: &str,
    project: &str,
    kind: &str,
    name: &str,
) -> Result<Option<String>, String> {
    let path = visual_path(dir, project, kind, name, false)?;
    match fs::metadata(&path) {
        Ok(m) if m.is_file() && m.len() as usize <= MAX_PNG_BYTES => {}
        Ok(_) => return Err("image is not readable".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("cannot read image: {e}")),
    }
    let bytes = fs::read(&path).map_err(|e| format!("cannot read image: {e}"))?;
    if bytes.len() < 33 || bytes[..8] != PNG_MAGIC {
        return Err("stored file is not a PNG image".into());
    }
    Ok(Some(B64.encode(bytes)))
}

/// Save a PNG (base64) into `dir`, never overwriting an existing file.
pub fn save_png(dir: &str, file_name: &str, data_b64: &str) -> Result<PathBuf, String> {
    let dir = expand_home(dir);
    if !dir.is_dir() {
        return Err(format!(
            "destination folder `{}` does not exist",
            dir.display()
        ));
    }
    let payload = data_b64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(data_b64);
    let bytes = B64
        .decode(payload.trim())
        .map_err(|_| "screenshot data is not valid base64".to_string())?;
    if bytes.len() < 33 || bytes[..8] != PNG_MAGIC {
        return Err("screenshot data is not a PNG image".into());
    }
    if bytes.len() > MAX_PNG_BYTES {
        return Err("screenshot is too large".into());
    }
    let safe = sanitize_filename(file_name);
    let stem = safe.trim_end_matches(".png").to_string();
    for n in 0..1000u32 {
        let candidate = if n == 0 {
            format!("{stem}.png")
        } else {
            format!("{stem}-{}.png", n + 1)
        };
        let path = dir.join(&candidate);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(mut f) => {
                f.write_all(&bytes)
                    .map_err(|e| format!("cannot write screenshot: {e}"))?;
                return Ok(path);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("cannot create `{}`: {e}", path.display())),
        }
    }
    Err("too many screenshots with the same name".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiny_png() -> String {
        let mut b = PNG_MAGIC.to_vec();
        b.extend_from_slice(&[0u8; 40]);
        B64.encode(b)
    }

    #[test]
    fn sanitizes_names() {
        assert_eq!(
            sanitize_filename("PDI_iPhone12_2026-11-30"),
            "PDI_iPhone12_2026-11-30.png"
        );
        assert_eq!(sanitize_filename("../../etc/passwd"), "etc_passwd.png");
        assert_eq!(sanitize_filename("a b/c\\d.png"), "a_b_c_d.png");
        assert_eq!(sanitize_filename("..."), "screenshot.png");
        assert!(sanitize_filename(&"x".repeat(500)).len() <= 124);
    }

    #[test]
    fn saves_png_and_never_overwrites() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().to_str().unwrap();
        let a = save_png(dir, "shot", &tiny_png()).unwrap();
        let b = save_png(
            dir,
            "shot.png",
            &format!("data:image/png;base64,{}", tiny_png()),
        )
        .unwrap();
        assert_eq!(a.file_name().unwrap(), "shot.png");
        assert_eq!(b.file_name().unwrap(), "shot-2.png");
        assert!(a.exists() && b.exists());
    }

    #[test]
    fn rejects_non_png_and_bad_destinations() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().to_str().unwrap();
        assert!(save_png(
            dir,
            "x",
            &B64.encode(b"hello world, definitely not a png at all..")
        )
        .is_err());
        assert!(save_png(dir, "x", "!!!").is_err());
        assert!(save_png("/no/such/dir", "x", &tiny_png()).is_err());
    }

    #[test]
    fn describes_project_directories() {
        let d = tempfile::tempdir().unwrap();
        fs::write(
            d.path().join("package.json"),
            r#"{"scripts":{"dev":"vite","build":"vite build"}}"#,
        )
        .unwrap();
        fs::write(d.path().join("pnpm-lock.yaml"), "").unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert!(info.has_package_json);
        assert_eq!(info.package_manager.as_deref(), Some("pnpm"));
        assert_eq!(info.suggested_command.as_deref(), Some("pnpm run dev"));

        let e = tempfile::tempdir().unwrap();
        let info = describe_project_dir(e.path().to_str().unwrap()).unwrap();
        assert!(!info.has_package_json && info.suggested_command.is_none());
        assert!(describe_project_dir("/no/such/place").is_err());
    }

    #[test]
    fn detects_cloudflare_workers() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("wrangler.jsonc"), "{}").unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert_eq!(info.kind, "worker");
        assert_eq!(info.suggested_command.as_deref(), Some("npx wrangler dev"));
        assert!(!info.needs_install);

        // package.json without a wrangler script, pnpm project with no node_modules
        fs::write(
            d.path().join("package.json"),
            r#"{"scripts":{"dev":"vite"}}"#,
        )
        .unwrap();
        fs::write(d.path().join("pnpm-lock.yaml"), "").unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert_eq!(
            info.suggested_command.as_deref(),
            Some("pnpm exec wrangler dev")
        );
        assert!(info.needs_install);

        // its own script wins when it already runs wrangler
        fs::write(
            d.path().join("package.json"),
            r#"{"scripts":{"dev":"wrangler dev --port 9000"}}"#,
        )
        .unwrap();
        fs::create_dir(d.path().join("node_modules")).unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert_eq!(info.suggested_command.as_deref(), Some("pnpm run dev"));
        assert!(!info.needs_install);
    }

    #[test]
    fn suggests_npm_start_when_no_dev_script() {
        let d = tempfile::tempdir().unwrap();
        fs::write(
            d.path().join("package.json"),
            r#"{"scripts":{"start":"node ."}}"#,
        )
        .unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert_eq!(info.suggested_command.as_deref(), Some("npm start"));
    }

    #[test]
    fn visual_images_are_written_replaced_and_read_back() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().to_str().unwrap();
        let mut png = PNG_MAGIC.to_vec();
        png.extend_from_slice(&[0u8; 40]);
        let b64 = B64.encode(&png);
        assert_eq!(
            visual_read(dir, "My App", "baseline", "home__iPhone").unwrap(),
            None
        );
        let p = visual_write(dir, "My App", "baseline", "home__iPhone", &b64).unwrap();
        assert!(
            p.ends_with("My_App/visual/baseline/home__iPhone.png"),
            "{p:?}"
        );
        png.push(1);
        visual_write(dir, "My App", "baseline", "home__iPhone", &B64.encode(&png)).unwrap();
        let back = visual_read(dir, "My App", "baseline", "home__iPhone")
            .unwrap()
            .unwrap();
        assert_eq!(B64.decode(back).unwrap(), png, "replaced, not duplicated");
        assert_eq!(fs::read_dir(p.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn visual_paths_cannot_escape_and_reject_non_png() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().to_str().unwrap();
        let mut png = PNG_MAGIC.to_vec();
        png.extend_from_slice(&[0u8; 40]);
        let b64 = B64.encode(&png);
        assert!(visual_write(dir, "p", "../etc", "x", &b64).is_err());
        assert!(visual_write(
            dir,
            "p",
            "baseline",
            "x",
            &B64.encode(b"not a png at all, just text........")
        )
        .is_err());
        let p = visual_write(dir, "../../evil", "diff", "../../../x", &b64).unwrap();
        assert!(p.starts_with(tmp.path()), "{p:?}");
        assert!(visual_read(dir, "p", "baseline", "../../../etc/passwd")
            .unwrap()
            .is_none());
        assert!(visual_read("/definitely/missing/dir", "p", "baseline", "x").is_err());
    }
}
