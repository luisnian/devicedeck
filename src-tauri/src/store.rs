//! Settings persistence: one JSON document in the app config directory.
//!
//! The file is written atomically (temp file + rename). A corrupt file is moved
//! aside rather than deleted, and defaults take over.

use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

const MAX_BYTES: usize = 1024 * 1024;

pub struct Store {
    path: PathBuf,
    /// Settings file of the app's previous name (PDI Device Lab), copied once.
    legacy: Option<PathBuf>,
}

/// Bundle identifier of the app before it was renamed to DeviceDeck.
pub const LEGACY_IDENTIFIER: &str = "dev.pdi.devicelab";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadResult {
    /// `null` when nothing was stored yet.
    pub value: Value,
    /// `true` when a corrupt file was set aside.
    pub recovered: bool,
}

impl Store {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            path: dir.join("settings.json"),
            legacy: None,
        }
    }

    /// Like [`Store::new`], and on first run copies `settings.json` from the
    /// sibling directory of the previous identifier. The old file is left in
    /// place; nothing is ever deleted.
    pub fn with_migration(dir: PathBuf) -> Self {
        let legacy = dir
            .parent()
            .map(|p| p.join(LEGACY_IDENTIFIER).join("settings.json"));
        Self {
            path: dir.join("settings.json"),
            legacy,
        }
    }

    fn migrate(&self) {
        let Some(old) = &self.legacy else { return };
        if self.path.exists() || !old.is_file() {
            return;
        }
        let Ok(bytes) = fs::read(old) else { return };
        if bytes.len() > MAX_BYTES
            || !matches!(serde_json::from_slice::<Value>(&bytes), Ok(v) if v.is_object())
        {
            return;
        }
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(&self.path, bytes);
    }

    pub fn load(&self) -> Result<LoadResult, String> {
        self.migrate();
        match fs::read(&self.path) {
            Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
                Ok(v) if v.is_object() => Ok(LoadResult {
                    value: v,
                    recovered: false,
                }),
                _ => {
                    let aside = self
                        .path
                        .with_extension(format!("corrupt-{}.json", unix_secs()));
                    let _ = fs::rename(&self.path, aside);
                    Ok(LoadResult {
                        value: Value::Null,
                        recovered: true,
                    })
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(LoadResult {
                value: Value::Null,
                recovered: false,
            }),
            Err(e) => Err(format!("cannot read settings: {e}")),
        }
    }

    pub fn save(&self, value: &Value) -> Result<(), String> {
        if !value.is_object() {
            return Err("settings must be a JSON object".into());
        }
        let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
        if bytes.len() > MAX_BYTES {
            return Err("settings are too large".into());
        }
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("cannot create settings directory: {e}"))?;
        }
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, &bytes).map_err(|e| format!("cannot write settings: {e}"))?;
        fs::rename(&tmp, &self.path).map_err(|e| format!("cannot replace settings: {e}"))
    }
}

fn unix_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_of_the_previous_app_name_are_copied_once() {
        let root = tempfile::tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        let new = root.path().join("dev.devicedeck.app");
        fs::create_dir_all(&old).unwrap();
        fs::write(
            old.join("settings.json"),
            br#"{"version":1,"recentProjects":[{"path":"/a"}]}"#,
        )
        .unwrap();
        let first = Store::with_migration(new.clone()).load().unwrap();
        assert_eq!(first.value["recentProjects"][0]["path"], "/a");
        assert!(old.join("settings.json").exists(), "the old file is kept");
        // later changes in the new location win; the old file is not read again
        let s = Store::with_migration(new.clone());
        s.save(&json!({"version":1,"recentProjects":[]})).unwrap();
        fs::write(old.join("settings.json"), br#"{"changed":true}"#).unwrap();
        assert_eq!(
            Store::with_migration(new).load().unwrap().value["recentProjects"],
            json!([])
        );
    }

    #[test]
    fn invalid_legacy_settings_are_ignored() {
        let root = tempfile::tempdir().unwrap();
        let old = root.path().join(LEGACY_IDENTIFIER);
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("settings.json"), b"[1,2]").unwrap();
        let r = Store::with_migration(root.path().join("dev.devicedeck.app"))
            .load()
            .unwrap();
        assert!(r.value.is_null() && !r.recovered);
    }

    #[test]
    fn missing_file_loads_as_null() {
        let d = tempfile::tempdir().unwrap();
        let r = Store::new(d.path().to_path_buf()).load().unwrap();
        assert!(r.value.is_null());
        assert!(!r.recovered);
    }

    #[test]
    fn round_trips_settings_across_instances() {
        let d = tempfile::tempdir().unwrap();
        let v = json!({"version":1,"recentProjects":[{"path":"/a","name":"a"}],"layout":{"sidebarRatio":0.4}});
        Store::new(d.path().to_path_buf()).save(&v).unwrap();
        let r = Store::new(d.path().to_path_buf()).load().unwrap();
        assert_eq!(r.value, v);
    }

    #[test]
    fn overwriting_replaces_previous_content() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path().to_path_buf());
        s.save(&json!({"a":1})).unwrap();
        s.save(&json!({"b":2})).unwrap();
        assert_eq!(s.load().unwrap().value, json!({"b":2}));
        assert!(!d.path().join("settings.json.tmp").exists());
    }

    #[test]
    fn corrupt_file_is_set_aside() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join("settings.json"), b"{not json").unwrap();
        let r = Store::new(d.path().to_path_buf()).load().unwrap();
        assert!(r.value.is_null() && r.recovered);
        let aside = fs::read_dir(d.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.file_name().to_string_lossy().contains("corrupt"));
        assert!(aside);
    }

    #[test]
    fn rejects_non_objects_and_oversized_values() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::new(d.path().to_path_buf());
        assert!(s.save(&json!([1, 2])).is_err());
        assert!(s.save(&json!({"x": "a".repeat(2 * 1024 * 1024)})).is_err());
    }
}
