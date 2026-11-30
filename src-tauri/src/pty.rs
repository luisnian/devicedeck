//! PTY session management.
//!
//! Every terminal (interactive shell or managed dev-server command) is a real
//! pseudo-terminal owned by a [`Session`]. Sessions are independent: stopping a
//! dev server only signals the process group(s) that belong to *that* PTY, never
//! other user processes and never the interactive shell session.

use crate::url_detect::{UrlDetector, UrlKind};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const SCROLLBACK_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionKind {
    Shell,
    Server,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum PtyEvent {
    /// Raw terminal output, base64 encoded (bytes may split UTF-8 sequences).
    Data { id: String, data: String },
    Exit {
        id: String,
        code: Option<i32>,
        signal: Option<String>,
        /// `true` when the exit followed an explicit stop request.
        stopped: bool,
    },
    Url {
        id: String,
        url: String,
        kind: UrlKind,
    },
}

pub trait EventSink: Send + Sync + 'static {
    fn emit(&self, event: PtyEvent);
}

#[derive(Debug, Clone)]
pub struct SpawnSpec {
    pub kind: SessionKind,
    pub label: String,
    pub program: String,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: Vec<(String, String)>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: String,
    pub kind: SessionKind,
    pub label: String,
    pub cwd: String,
    pub pid: Option<u32>,
    pub alive: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct StopTimings {
    /// Time to wait after sending Ctrl+C.
    pub interrupt: Duration,
    /// Time to wait after SIGHUP/SIGTERM before SIGKILL.
    pub terminate: Duration,
    /// Time to wait after the final kill.
    pub kill: Duration,
}

impl StopTimings {
    pub const GRACEFUL: StopTimings = StopTimings {
        interrupt: Duration::from_millis(2500),
        terminate: Duration::from_millis(2000),
        kill: Duration::from_millis(1500),
    };
    pub const QUICK: StopTimings = StopTimings {
        interrupt: Duration::from_millis(400),
        terminate: Duration::from_millis(600),
        kill: Duration::from_millis(800),
    };
}

#[derive(Debug, Clone, Default)]
struct ExitInfo {
    code: Option<i32>,
    signal: Option<String>,
}

pub struct Session {
    pub id: String,
    pub kind: SessionKind,
    pub label: String,
    pub cwd: PathBuf,
    pid: Option<u32>,
    writer: Mutex<Box<dyn Write + Send>>,
    master: Mutex<Box<dyn MasterPty + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    exited: Arc<(Mutex<Option<ExitInfo>>, Condvar)>,
    scrollback: Arc<Mutex<VecDeque<u8>>>,
    stop_requested: Arc<AtomicBool>,
}

impl Session {
    pub fn info(&self) -> SessionInfo {
        SessionInfo {
            id: self.id.clone(),
            kind: self.kind,
            label: self.label.clone(),
            cwd: self.cwd.to_string_lossy().into_owned(),
            pid: self.pid,
            alive: self.is_alive(),
        }
    }

    pub fn is_alive(&self) -> bool {
        self.exited.0.lock().unwrap().is_none()
    }

    pub fn exit_code(&self) -> Option<Option<i32>> {
        self.exited.0.lock().unwrap().as_ref().map(|e| e.code)
    }

    pub fn write(&self, data: &[u8]) -> Result<(), String> {
        if !self.is_alive() {
            return Err("session has exited".into());
        }
        let mut w = self.writer.lock().unwrap();
        w.write_all(data).map_err(|e| e.to_string())?;
        w.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        let cols = cols.clamp(2, 1000);
        let rows = rows.clamp(2, 1000);
        self.master
            .lock()
            .unwrap()
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }

    pub fn snapshot(&self) -> Vec<u8> {
        self.scrollback.lock().unwrap().iter().copied().collect()
    }

    /// Block until the session has exited or `dur` has elapsed.
    pub fn wait_exit(&self, dur: Duration) -> bool {
        let (lock, cv) = &*self.exited;
        let guard = lock.lock().unwrap();
        let (guard, _) = cv.wait_timeout_while(guard, dur, |e| e.is_none()).unwrap();
        guard.is_some()
    }

    /// Stop the session: Ctrl+C → hangup/terminate → kill, escalating only when
    /// the previous step did not end the process. Only this PTY's process
    /// groups are signalled.
    pub fn stop(&self, t: StopTimings) {
        if !self.is_alive() {
            return;
        }
        self.stop_requested.store(true, Ordering::SeqCst);
        // 1. Ask nicely: Ctrl+C reaches the PTY's foreground process group.
        let _ = self.write(b"\x03");
        if self.wait_exit(t.interrupt) {
            return;
        }
        // Interactive shells ignore SIGINT; ask them to leave.
        if self.kind == SessionKind::Shell {
            let _ = self.write(b"\x04");
            if self.wait_exit(Duration::from_millis(250)) {
                return;
            }
        }
        // 2. Terminate the groups that live on this PTY.
        self.signal_groups(Signal::Hangup);
        self.signal_groups(Signal::Terminate);
        if self.wait_exit(t.terminate) {
            return;
        }
        // 3. Force.
        self.signal_groups(Signal::Kill);
        let _ = self.killer.lock().unwrap().kill();
        self.wait_exit(t.kill);
    }

    #[cfg(unix)]
    fn signal_groups(&self, sig: Signal) {
        let signo = match sig {
            Signal::Hangup => libc::SIGHUP,
            Signal::Terminate => libc::SIGTERM,
            Signal::Kill => libc::SIGKILL,
        };
        let own_pgrp = unsafe { libc::getpgrp() };
        let mut targets: Vec<i32> = Vec::new();
        if let Some(pid) = self.pid {
            let pid = pid as i32;
            // The child is a session leader (portable-pty calls setsid), so its
            // pid is its pgid. Verify before signalling the whole group.
            if unsafe { libc::getpgid(pid) } == pid && pid > 1 && pid != own_pgrp {
                targets.push(pid);
            }
        }
        if let Some(fg) = self.master.lock().unwrap().process_group_leader() {
            if fg > 1 && fg != own_pgrp && !targets.contains(&fg) {
                targets.push(fg);
            }
        }
        for pg in targets {
            unsafe {
                libc::killpg(pg, signo);
            }
        }
    }

    #[cfg(windows)]
    fn signal_groups(&self, sig: Signal) {
        if matches!(sig, Signal::Hangup) {
            return;
        }
        if let Some(pid) = self.pid {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
                .output();
        }
    }
}

#[derive(Clone, Copy)]
enum Signal {
    Hangup,
    Terminate,
    Kill,
}

pub struct SessionManager {
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    sink: Arc<dyn EventSink>,
    counter: AtomicU64,
}

impl SessionManager {
    pub fn new(sink: Arc<dyn EventSink>) -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            sink,
            counter: AtomicU64::new(1),
        }
    }

    pub fn spawn(&self, spec: SpawnSpec) -> Result<SessionInfo, String> {
        let pty = native_pty_system();
        let pair = pty
            .openpty(PtySize {
                rows: spec.rows.clamp(2, 1000),
                cols: spec.cols.clamp(2, 1000),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("could not open a PTY: {e}"))?;

        let mut cmd = CommandBuilder::new(&spec.program);
        cmd.args(&spec.args);
        cmd.cwd(&spec.cwd);
        for (k, v) in &spec.env {
            cmd.env(k, v);
        }
        let mut child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("could not start `{}`: {e}", spec.program))?;
        drop(pair.slave);

        let pid = child.process_id();
        let killer = child.clone_killer();
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        let id = format!("s{}", self.counter.fetch_add(1, Ordering::SeqCst));
        let exited: Arc<(Mutex<Option<ExitInfo>>, Condvar)> =
            Arc::new((Mutex::new(None), Condvar::new()));
        let scrollback = Arc::new(Mutex::new(VecDeque::<u8>::new()));
        let stop_requested = Arc::new(AtomicBool::new(false));

        // Reader thread: PTY output → scrollback, URL detector, UI.
        let sink = self.sink.clone();
        let sb = scrollback.clone();
        let rid = id.clone();
        let reader_handle = thread::Builder::new()
            .name(format!("pty-read-{id}"))
            .spawn(move || {
                let mut detector = UrlDetector::new();
                let mut buf = [0u8; 16 * 1024];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            let chunk = &buf[..n];
                            {
                                let mut q = sb.lock().unwrap();
                                q.extend(chunk.iter().copied());
                                let over = q.len().saturating_sub(SCROLLBACK_BYTES);
                                if over > 0 {
                                    q.drain(..over);
                                }
                            }
                            sink.emit(PtyEvent::Data {
                                id: rid.clone(),
                                data: B64.encode(chunk),
                            });
                            for u in detector.feed(chunk) {
                                sink.emit(PtyEvent::Url {
                                    id: rid.clone(),
                                    url: u.url,
                                    kind: u.kind,
                                });
                            }
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break, // EIO when the slave side closes on Linux
                    }
                }
            })
            .map_err(|e| e.to_string())?;

        // Waiter thread: reap the child, flush trailing output, report exit.
        let sink = self.sink.clone();
        let ex = exited.clone();
        let stop_flag = stop_requested.clone();
        let wid = id.clone();
        thread::Builder::new()
            .name(format!("pty-wait-{id}"))
            .spawn(move || {
                let status = child.wait();
                let info = match status {
                    Ok(s) => ExitInfo {
                        code: Some(s.exit_code() as i32),
                        signal: s.signal().map(|s| s.to_string()),
                    },
                    Err(_) => ExitInfo::default(),
                };
                // Let the reader drain what the child printed before exiting.
                let deadline = Instant::now() + Duration::from_millis(600);
                while !reader_handle.is_finished() && Instant::now() < deadline {
                    thread::sleep(Duration::from_millis(10));
                }
                {
                    let (lock, cv) = &*ex;
                    *lock.lock().unwrap() = Some(info.clone());
                    cv.notify_all();
                }
                sink.emit(PtyEvent::Exit {
                    id: wid,
                    code: info.code,
                    signal: info.signal,
                    stopped: stop_flag.load(Ordering::SeqCst),
                });
            })
            .map_err(|e| e.to_string())?;

        let session = Arc::new(Session {
            id: id.clone(),
            kind: spec.kind,
            label: spec.label,
            cwd: spec.cwd,
            pid,
            writer: Mutex::new(writer),
            master: Mutex::new(pair.master),
            killer: Mutex::new(killer),
            exited,
            scrollback,
            stop_requested,
        });
        let info = session.info();
        self.sessions.lock().unwrap().insert(id, session);
        Ok(info)
    }

    pub fn get(&self, id: &str) -> Result<Arc<Session>, String> {
        self.sessions
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| format!("unknown session {id}"))
    }

    pub fn list(&self) -> Vec<SessionInfo> {
        let mut v: Vec<_> = self
            .sessions
            .lock()
            .unwrap()
            .values()
            .map(|s| s.info())
            .collect();
        v.sort_by(|a, b| a.id.len().cmp(&b.id.len()).then(a.id.cmp(&b.id)));
        v
    }

    /// Forget a session (stopping it first if still running).
    pub fn close(&self, id: &str, t: StopTimings) -> Result<(), String> {
        let s = self.get(id)?;
        s.stop(t);
        self.sessions.lock().unwrap().remove(id);
        Ok(())
    }

    /// Stop every session in parallel. Used on application exit.
    pub fn kill_all(&self, t: StopTimings) {
        let all: Vec<Arc<Session>> = self.sessions.lock().unwrap().values().cloned().collect();
        let handles: Vec<_> = all
            .into_iter()
            .map(|s| thread::spawn(move || s.stop(t)))
            .collect();
        for h in handles {
            let _ = h.join();
        }
        self.sessions.lock().unwrap().clear();
    }
}

#[cfg(all(test, unix))] // the PTY tests drive /bin/sh; Windows PTY behaviour is covered by the manual checklist
mod tests {
    use super::*;
    use std::sync::mpsc::{channel, Receiver, Sender};

    struct ChanSink(Mutex<Sender<PtyEvent>>);
    impl EventSink for ChanSink {
        fn emit(&self, e: PtyEvent) {
            let _ = self.0.lock().unwrap().send(e);
        }
    }

    fn manager() -> (SessionManager, Receiver<PtyEvent>) {
        let (tx, rx) = channel();
        (SessionManager::new(Arc::new(ChanSink(Mutex::new(tx)))), rx)
    }

    fn sh(script: &str, kind: SessionKind) -> SpawnSpec {
        SpawnSpec {
            kind,
            label: "test".into(),
            program: "/bin/sh".into(),
            args: vec!["-c".into(), script.into()],
            cwd: std::env::temp_dir(),
            env: vec![("TERM".into(), "xterm-256color".into())],
            cols: 80,
            rows: 24,
        }
    }

    fn collect_until(
        rx: &Receiver<PtyEvent>,
        secs: u64,
        mut done: impl FnMut(&str, &[PtyEvent]) -> bool,
    ) -> (String, Vec<PtyEvent>) {
        let mut text = String::new();
        let mut events = Vec::new();
        let end = Instant::now() + Duration::from_secs(secs);
        while Instant::now() < end {
            if let Ok(ev) = rx.recv_timeout(Duration::from_millis(100)) {
                if let PtyEvent::Data { data, .. } = &ev {
                    text.push_str(&String::from_utf8_lossy(&B64.decode(data).unwrap()));
                }
                events.push(ev);
                if done(&text, &events) {
                    break;
                }
            }
        }
        (text, events)
    }

    fn pid_alive(pid: i32) -> bool {
        unsafe { libc::kill(pid, 0) == 0 }
    }

    #[test]
    fn streams_output_and_reports_exit_code() {
        let (m, rx) = manager();
        m.spawn(sh("echo hello-pty; exit 3", SessionKind::Server))
            .unwrap();
        let (text, events) = collect_until(&rx, 10, |_, ev| {
            ev.iter().any(|e| matches!(e, PtyEvent::Exit { .. }))
        });
        assert!(text.contains("hello-pty"), "output was {text:?}");
        let exit = events.iter().find_map(|e| {
            if let PtyEvent::Exit { code, stopped, .. } = e {
                Some((*code, *stopped))
            } else {
                None
            }
        });
        assert_eq!(exit, Some((Some(3), false)));
    }

    #[test]
    fn interactive_input_is_echoed_through_the_pty() {
        let (m, rx) = manager();
        let info = m
            .spawn(sh("read line; echo got:$line", SessionKind::Shell))
            .unwrap();
        m.get(&info.id).unwrap().write(b"ping\n").unwrap();
        let (text, _) = collect_until(&rx, 10, |t, _| t.contains("got:ping"));
        assert!(text.contains("got:ping"), "output was {text:?}");
    }

    #[test]
    fn resize_is_visible_to_the_child() {
        let (m, rx) = manager();
        let info = m
            .spawn(sh("read x; stty size", SessionKind::Shell))
            .unwrap();
        let s = m.get(&info.id).unwrap();
        s.resize(100, 30).unwrap();
        s.write(b"\n").unwrap();
        let (text, _) = collect_until(&rx, 10, |t, _| t.contains("30 100"));
        assert!(text.contains("30 100"), "output was {text:?}");
    }

    #[test]
    fn working_directory_is_respected() {
        let dir = tempfile::tempdir().unwrap();
        let (m, rx) = manager();
        let mut spec = sh("pwd", SessionKind::Server);
        spec.cwd = dir.path().canonicalize().unwrap();
        let expected = spec.cwd.to_string_lossy().into_owned();
        m.spawn(spec).unwrap();
        let (text, _) = collect_until(&rx, 10, |t, _| t.contains(&expected));
        assert!(text.contains(&expected), "output was {text:?}");
    }

    #[test]
    fn urls_are_detected_in_session_output() {
        let (m, rx) = manager();
        m.spawn(sh(
            "printf '  Local:   http://localhost:5173/\\n'",
            SessionKind::Server,
        ))
        .unwrap();
        let (_, events) = collect_until(&rx, 10, |_, ev| {
            ev.iter().any(|e| matches!(e, PtyEvent::Url { .. }))
        });
        let url = events.iter().find_map(|e| {
            if let PtyEvent::Url { url, .. } = e {
                Some(url.clone())
            } else {
                None
            }
        });
        assert_eq!(url.as_deref(), Some("http://localhost:5173/"));
    }

    #[test]
    fn ctrl_c_stops_a_foreground_process() {
        let (m, rx) = manager();
        let info = m
            .spawn(sh("echo ready; sleep 300", SessionKind::Server))
            .unwrap();
        collect_until(&rx, 10, |t, _| t.contains("ready"));
        let s = m.get(&info.id).unwrap();
        s.stop(StopTimings::GRACEFUL);
        assert!(!s.is_alive());
        let (_, events) = collect_until(&rx, 3, |_, ev| {
            ev.iter().any(|e| matches!(e, PtyEvent::Exit { .. }))
        });
        assert!(events
            .iter()
            .any(|e| matches!(e, PtyEvent::Exit { stopped: true, .. })));
    }

    #[test]
    fn stop_kills_background_children_but_not_unrelated_processes() {
        // `sleep 300 &` ignores SIGINT (non-interactive async job), so the stop
        // has to escalate to SIGTERM on the session's own process group.
        let unrelated = std::process::Command::new("sleep")
            .arg("300")
            .spawn()
            .unwrap();
        let unrelated_pid = unrelated.id() as i32;

        let (m, rx) = manager();
        let info = m
            .spawn(sh("sleep 300 & echo child=$!; wait", SessionKind::Server))
            .unwrap();
        let (text, _) = collect_until(&rx, 10, |t, _| t.contains("child=") && t.contains('\n'));
        let child_pid: i32 = text
            .split("child=")
            .nth(1)
            .and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next())
            .and_then(|s| s.parse().ok())
            .expect("child pid in output");
        assert!(pid_alive(child_pid));

        let s = m.get(&info.id).unwrap();
        s.stop(StopTimings::QUICK);
        assert!(!s.is_alive());
        thread::sleep(Duration::from_millis(300));
        // Reaped or zombie-free: the grandchild must be gone.
        let gone = !pid_alive(child_pid)
            || std::fs::read_to_string(format!("/proc/{child_pid}/stat"))
                .map(|s| s.contains(") Z"))
                .unwrap_or(true);
        assert!(gone, "background child {child_pid} survived stop()");
        assert!(pid_alive(unrelated_pid), "unrelated process was killed");

        let mut unrelated = unrelated;
        let _ = unrelated.kill();
        let _ = unrelated.wait();
    }

    #[test]
    fn kill_all_cleans_up_every_session() {
        let (m, _rx) = manager();
        let a = m.spawn(sh("sleep 300", SessionKind::Server)).unwrap();
        let b = m.spawn(sh("sleep 300", SessionKind::Shell)).unwrap();
        let sa = m.get(&a.id).unwrap();
        let sb = m.get(&b.id).unwrap();
        m.kill_all(StopTimings::QUICK);
        assert!(!sa.is_alive() && !sb.is_alive());
        assert!(m.list().is_empty());
    }

    #[test]
    fn scrollback_snapshot_replays_recent_output() {
        let (m, rx) = manager();
        let info = m
            .spawn(sh("echo snapshot-me; sleep 5", SessionKind::Server))
            .unwrap();
        collect_until(&rx, 10, |t, _| t.contains("snapshot-me"));
        let snap = String::from_utf8_lossy(&m.get(&info.id).unwrap().snapshot()).into_owned();
        assert!(snap.contains("snapshot-me"));
        m.kill_all(StopTimings::QUICK);
    }

    #[test]
    fn spawn_failure_is_reported() {
        let (m, _rx) = manager();
        let mut spec = sh("true", SessionKind::Server);
        spec.program = "/definitely/not/a/shell".into();
        assert!(m.spawn(spec).is_err());
    }
}
