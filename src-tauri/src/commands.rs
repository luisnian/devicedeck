//! Typed Tauri commands: the complete surface the frontend can call.

use crate::proxy::{self, PreviewConfig};
use crate::pty::{SessionInfo, SessionKind, StopTimings};
use crate::shell::{self, BuildArgs, ShellChoice, ShellOption};
use crate::{fsops, port, store::LoadResult, AppState};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub default_shell: String,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        default_shell: shell::resolve_shell(ShellChoice::Default)
            .map(|s| s.program)
            .unwrap_or_default(),
    }
}

#[tauri::command]
pub fn list_shells() -> Vec<ShellOption> {
    shell::list_shells()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnArgs {
    pub kind: SessionKind,
    pub cwd: String,
    pub command: Option<String>,
    pub shell: Option<ShellChoice>,
    pub label: Option<String>,
    pub cols: u16,
    pub rows: u16,
}

#[tauri::command]
pub fn pty_spawn(state: State<'_, AppState>, args: SpawnArgs) -> Result<SessionInfo, String> {
    // Shell sessions are always interactive; only server sessions run a command.
    let command = match args.kind {
        SessionKind::Server => Some(
            args.command
                .as_deref()
                .ok_or("a server session needs a command")?,
        ),
        SessionKind::Shell => None,
    };
    let label = args.label.clone().unwrap_or_else(|| {
        if args.kind == SessionKind::Server {
            "Server".into()
        } else {
            "Shell".into()
        }
    });
    let spec = shell::build_spec(BuildArgs {
        kind: args.kind,
        shell: args.shell.unwrap_or(ShellChoice::Default),
        cwd: &args.cwd,
        command,
        label: &label,
        cols: args.cols,
        rows: args.rows,
    })?;
    state.sessions.spawn(spec)
}

#[tauri::command]
pub fn pty_write(
    state: State<'_, AppState>,
    id: String,
    data: String,
    binary: Option<bool>,
) -> Result<(), String> {
    let session = state.sessions.get(&id)?;
    if binary.unwrap_or(false) {
        // xterm.js `onBinary`: each char is one raw byte (0–255).
        let bytes: Vec<u8> = data.chars().map(|c| c as u32 as u8).collect();
        session.write(&bytes)
    } else {
        session.write(data.as_bytes())
    }
}

#[tauri::command]
pub fn pty_resize(
    state: State<'_, AppState>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state.sessions.get(&id)?.resize(cols, rows)
}

#[tauri::command]
pub async fn pty_stop(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let session = state.sessions.get(&id)?;
    tauri::async_runtime::spawn_blocking(move || session.stop(StopTimings::GRACEFUL))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pty_close(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let sessions = state.sessions.clone();
    tauri::async_runtime::spawn_blocking(move || sessions.close(&id, StopTimings::GRACEFUL))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn pty_snapshot(state: State<'_, AppState>, id: String) -> Result<String, String> {
    Ok(B64.encode(state.sessions.get(&id)?.snapshot()))
}

#[tauri::command]
pub fn pty_list(state: State<'_, AppState>) -> Vec<SessionInfo> {
    state.sessions.list()
}

#[tauri::command]
pub async fn probe_url(url: String, timeout_ms: Option<u64>) -> bool {
    let t = Duration::from_millis(timeout_ms.unwrap_or(800).clamp(50, 5000));
    tauri::async_runtime::spawn_blocking(move || port::probe_url(&url, t))
        .await
        .unwrap_or(false)
}

#[tauri::command]
pub async fn port_in_use(port: u16) -> bool {
    tauri::async_runtime::spawn_blocking(move || port::port_in_use(port))
        .await
        .unwrap_or(false)
}

#[tauri::command]
pub fn project_describe(path: String) -> Result<fsops::DirInfo, String> {
    fsops::describe_project_dir(&path)
}

#[tauri::command]
pub fn home_dir() -> Option<String> {
    shell::home_dir().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn settings_load(state: State<'_, AppState>) -> Result<LoadResult, String> {
    state.store.load()
}

#[tauri::command]
pub fn settings_save(state: State<'_, AppState>, value: serde_json::Value) -> Result<(), String> {
    state.store.save(&value)
}

#[tauri::command]
pub fn save_screenshot(
    dir: String,
    file_name: String,
    data_base64: String,
) -> Result<String, String> {
    fsops::save_png(&dir, &file_name, &data_base64).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn visual_write(
    dir: String,
    project: String,
    kind: String,
    name: String,
    data_base64: String,
) -> Result<String, String> {
    fsops::visual_write(&dir, &project, &kind, &name, &data_base64)
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn visual_read(
    dir: String,
    project: String,
    kind: String,
    name: String,
) -> Result<Option<String>, String> {
    fsops::visual_read(&dir, &project, &kind, &name)
}

// ── preview proxy ──

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewInfo {
    pub id: String,
    pub origin: String,
    /// Path + query of the requested URL, to append to `origin`.
    pub path: String,
    pub target_origin: String,
}

#[tauri::command]
pub async fn preview_open(
    state: State<'_, AppState>,
    url: String,
    config: PreviewConfig,
    allow_external: Option<bool>,
) -> Result<PreviewInfo, String> {
    let (target, path) = proxy::validate_target(&url, allow_external.unwrap_or(false))?;
    let handle = proxy::start(target.clone(), config)
        .await
        .map_err(|e| format!("cannot start preview proxy: {e}"))?;
    let id = format!("p{}", state.preview_counter.fetch_add(1, Ordering::SeqCst));
    let info = PreviewInfo {
        id: id.clone(),
        origin: handle.origin(),
        path,
        target_origin: target.origin(),
    };
    state.previews.lock().unwrap().insert(id, handle);
    Ok(info)
}

#[tauri::command]
pub fn preview_update(
    state: State<'_, AppState>,
    id: String,
    config: PreviewConfig,
) -> Result<(), String> {
    let map = state.previews.lock().unwrap();
    map.get(&id)
        .ok_or("unknown preview")?
        .state
        .set_config(config);
    Ok(())
}

#[tauri::command]
pub fn preview_close(state: State<'_, AppState>, id: String) -> Result<(), String> {
    if let Some(p) = state.previews.lock().unwrap().remove(&id) {
        p.stop();
    }
    Ok(())
}

// ───────────── GitHub sync ─────────────

static GITHUB_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase", tag = "type")]
enum GithubEvent {
    Listed {
        total: usize,
    },
    Repo {
        name: String,
        index: usize,
        total: usize,
        outcome: crate::github::Outcome,
    },
    Done {
        summary: crate::github::Summary,
    },
    Error {
        message: String,
    },
}

/// Clone or fast-forward every repository of `owner` (default: the signed-in user)
/// into `dir` (default: `~\\github` on Windows, `~/Downloads/github` elsewhere). Returns the resolved folder at once;
/// progress arrives as `devicedeck://github` events.
#[tauri::command]
pub fn github_sync(
    app: tauri::AppHandle,
    dir: Option<String>,
    owner: Option<String>,
) -> Result<String, String> {
    use tauri::Emitter;
    let target = match dir.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => shell::expand_home(d),
        None => crate::github::default_dir(shell::home_dir().ok_or("cannot find the home folder")?),
    };
    std::fs::create_dir_all(&target)
        .map_err(|e| format!("cannot create {}: {e}", target.display()))?;
    if GITHUB_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("A sync is already running.".into());
    }
    let shown = target.to_string_lossy().into_owned();
    std::thread::spawn(move || {
        let emit = |e: GithubEvent| {
            let _ = app.emit("devicedeck://github", e);
        };
        let result = (|| -> Result<crate::github::Summary, String> {
            crate::github::check_tools()?;
            let repos = crate::github::list_repos(owner.as_deref())?;
            emit(GithubEvent::Listed { total: repos.len() });
            let mut summary = crate::github::Summary::default();
            for (i, repo) in repos.iter().enumerate() {
                let outcome = crate::github::sync_repo(&target, repo);
                summary.add(&outcome);
                emit(GithubEvent::Repo {
                    name: repo.name.clone(),
                    index: i + 1,
                    total: repos.len(),
                    outcome,
                });
            }
            Ok(summary)
        })();
        match result {
            Ok(summary) => emit(GithubEvent::Done { summary }),
            Err(message) => emit(GithubEvent::Error { message }),
        }
        GITHUB_RUNNING.store(false, Ordering::SeqCst);
    });
    Ok(shown)
}
