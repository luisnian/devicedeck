//! DeviceDeck backend.
//!
//! The frontend never executes operating-system commands itself: every
//! capability is a typed Tauri command defined in [`commands`].

pub mod commands;
pub mod fsops;
pub mod github;
pub mod port;
pub mod proxy;
pub mod pty;
pub mod shell;
pub mod store;
pub mod url_detect;

use pty::{EventSink, PtyEvent, SessionManager, StopTimings};
use std::collections::HashMap;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, RunEvent};

pub struct AppState {
    pub sessions: Arc<SessionManager>,
    pub previews: Mutex<HashMap<String, proxy::ProxyHandle>>,
    pub preview_counter: AtomicU64,
    pub store: store::Store,
}

struct TauriSink(AppHandle);

impl EventSink for TauriSink {
    fn emit(&self, event: PtyEvent) {
        let _ = self.0.emit("devicedeck://pty", event);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
            let sink: Arc<dyn EventSink> = Arc::new(TauriSink(app.handle().clone()));
            app.manage(AppState {
                sessions: Arc::new(SessionManager::new(sink)),
                previews: Mutex::new(HashMap::new()),
                preview_counter: AtomicU64::new(1),
                store: store::Store::with_migration(dir),
            });

            // Make Ctrl+C in the terminal that launched us (and SIGTERM) shut
            // everything down cleanly instead of orphaning dev servers.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                wait_for_termination_signal().await;
                handle.exit(0);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::list_shells,
            commands::pty_spawn,
            commands::pty_write,
            commands::pty_resize,
            commands::pty_stop,
            commands::pty_close,
            commands::pty_snapshot,
            commands::pty_list,
            commands::probe_url,
            commands::port_in_use,
            commands::project_describe,
            commands::home_dir,
            commands::settings_load,
            commands::settings_save,
            commands::save_screenshot,
            commands::visual_write,
            commands::visual_read,
            commands::preview_open,
            commands::preview_update,
            commands::preview_close,
            commands::github_sync,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DeviceDeck");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<AppState>() {
                state.sessions.kill_all(StopTimings::QUICK);
                for (_, p) in state.previews.lock().unwrap().drain() {
                    p.stop();
                }
            }
        }
    });
}

#[cfg(unix)]
async fn wait_for_termination_signal() {
    use tokio::signal::unix::{signal, SignalKind};
    let (Ok(mut int), Ok(mut term)) = (
        signal(SignalKind::interrupt()),
        signal(SignalKind::terminate()),
    ) else {
        std::future::pending::<()>().await;
        return;
    };
    tokio::select! { _ = int.recv() => {}, _ = term.recv() => {} }
}

#[cfg(not(unix))]
async fn wait_for_termination_signal() {
    let _ = tokio::signal::ctrl_c().await;
}
