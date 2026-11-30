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
}

/// Check that `path` is a directory and describe it (never reads file contents
/// other than a possible `package.json` scripts hint).
pub fn describe_project_dir(path: &str) -> Result<DirInfo, String> {
    let p = expand_home(path);
    let canon = p.canonicalize().map_err(|e| format!("cannot open `{path}`: {e}"))?;
    if !canon.is_dir() {
        return Err(format!("`{path}` is not a directory"));
    }
    let canon = clean_path(canon);
    let name = canon.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| canon.to_string_lossy().into_owned());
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
    let suggested = if has_pkg { suggest_script(&pkg, pm.unwrap_or("npm")) } else { None };
    Ok(DirInfo {
        path: canon.to_string_lossy().into_owned(),
        name,
        has_package_json: has_pkg,
        package_manager: pm.map(String::from),
        suggested_command: suggested,
    })
}

fn suggest_script(pkg: &Path, pm: &str) -> Option<String> {
    let text = fs::read_to_string(pkg).ok()?;
    if text.len() > 512 * 1024 {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    let scripts = v.get("scripts")?.as_object()?;
    let script = ["dev", "start", "serve"].into_iter().find(|s| scripts.contains_key(*s))?;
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
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_matches(|c| c == '.' || c == '_').to_string();
    let cleaned = if cleaned.is_empty() { "screenshot".to_string() } else { cleaned };
    let mut out: String = cleaned.chars().take(120).collect();
    if !out.to_ascii_lowercase().ends_with(".png") {
        out.push_str(".png");
    }
    out
}

/// Save a PNG (base64) into `dir`, never overwriting an existing file.
pub fn save_png(dir: &str, file_name: &str, data_b64: &str) -> Result<PathBuf, String> {
    let dir = expand_home(dir);
    if !dir.is_dir() {
        return Err(format!("destination folder `{}` does not exist", dir.display()));
    }
    let payload = data_b64.strip_prefix("data:image/png;base64,").unwrap_or(data_b64);
    let bytes = B64.decode(payload.trim()).map_err(|_| "screenshot data is not valid base64".to_string())?;
    if bytes.len() < 33 || bytes[..8] != PNG_MAGIC {
        return Err("screenshot data is not a PNG image".into());
    }
    if bytes.len() > MAX_PNG_BYTES {
        return Err("screenshot is too large".into());
    }
    let safe = sanitize_filename(file_name);
    let stem = safe.trim_end_matches(".png").to_string();
    for n in 0..1000u32 {
        let candidate = if n == 0 { format!("{stem}.png") } else { format!("{stem}-{}.png", n + 1) };
        let path = dir.join(&candidate);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                f.write_all(&bytes).map_err(|e| format!("cannot write screenshot: {e}"))?;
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
        assert_eq!(sanitize_filename("PDI_iPhone12_2026-11-30"), "PDI_iPhone12_2026-11-30.png");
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
        let b = save_png(dir, "shot.png", &format!("data:image/png;base64,{}", tiny_png())).unwrap();
        assert_eq!(a.file_name().unwrap(), "shot.png");
        assert_eq!(b.file_name().unwrap(), "shot-2.png");
        assert!(a.exists() && b.exists());
    }

    #[test]
    fn rejects_non_png_and_bad_destinations() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().to_str().unwrap();
        assert!(save_png(dir, "x", &B64.encode(b"hello world, definitely not a png at all..")).is_err());
        assert!(save_png(dir, "x", "!!!").is_err());
        assert!(save_png("/no/such/dir", "x", &tiny_png()).is_err());
    }

    #[test]
    fn describes_project_directories() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("package.json"), r#"{"scripts":{"dev":"vite","build":"vite build"}}"#).unwrap();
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
    fn suggests_npm_start_when_no_dev_script() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("package.json"), r#"{"scripts":{"start":"node ."}}"#).unwrap();
        let info = describe_project_dir(d.path().to_str().unwrap()).unwrap();
        assert_eq!(info.suggested_command.as_deref(), Some("npm start"));
    }
}
