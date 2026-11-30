import { useRef, useState } from "react";
import { useClickOutside } from "../hooks";
import { stepHistory } from "../lib/command";
import { shortUrl } from "../lib/url";
import { useApp, type ServerStatus } from "../state/app";
import { IconChevron, IconFolder, IconHistory, IconPlay, IconPlus, IconRestart, IconStop, IconTerminal, IconTrash, IconX } from "./Icons";
import { TerminalView } from "./TerminalView";

const home = (p: string, homeDir: string | null) => (homeDir && p.startsWith(homeDir) ? "~" + p.slice(homeDir.length) : p);

function ProjectMenu() {
  const settings = useApp((s) => s.settings);
  const homeDir = useApp((s) => s.homeDir);
  const active = useApp((s) => s.activeProject());
  const { openProject, chooseProject, chooseDefaultDir, forgetProject } = useApp.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);

  return (
    <div className="popover-host project" ref={ref}>
      <button className="project-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} data-testid="project-button">
        <IconFolder />
        <span className="project-text">
          <span className="project-name" data-testid="project-name">
            {active?.name ?? "Open a project…"}
          </span>
          <span className="project-path" data-testid="project-path">
            <bdi>{active ? home(active.path, homeDir) : settings.projects.defaultDir ? home(settings.projects.defaultDir, homeDir) : "No folder selected"}</bdi>
          </span>
        </span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div className="popover project-menu" role="menu" data-testid="project-menu">
          <div className="menu-heading">Recent projects</div>
          {settings.projects.recent.length === 0 && <div className="menu-empty">No recent projects</div>}
          {settings.projects.recent.map((p) => (
            <div key={p.path} className={`menu-row ${p.path === active?.path ? "is-active" : ""}`}>
              <button
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void openProject(p.path);
                }}
                data-testid="recent-project"
              >
                <span className="menu-main">{p.name}</span>
                <span className="menu-sub">{home(p.path, homeDir)}</span>
              </button>
              <button className="btn btn-icon btn-bare" aria-label={`Forget ${p.name}`} onClick={() => forgetProject(p.path)}>
                <IconX size={12} />
              </button>
            </div>
          ))}
          <div className="menu-sep" />
          <button
            className="menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void chooseProject();
            }}
            data-testid="open-folder"
          >
            Open folder…
          </button>
          <button className="menu-item" role="menuitem" onClick={() => void chooseDefaultDir()} data-testid="set-default-dir">
            <span className="menu-main">Default directory…</span>
            <span className="menu-sub">{settings.projects.defaultDir ? home(settings.projects.defaultDir, homeDir) : "Home folder"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

const STATUS_TEXT: Record<ServerStatus, string> = {
  idle: "Stopped",
  starting: "Starting…",
  running: "Running",
  stopping: "Stopping…",
  exited: "Exited",
  failed: "Failed to start",
};

function ServerBar() {
  const server = useApp((s) => s.server);
  const previewUrl = useApp((s) => s.previewUrl);
  const history = useApp((s) => s.settings.terminal.serverHistory);
  const canRun = useApp((s) => !!s.workingDir());
  const { startServer, stopServer, restartServer, setProjectCommand, clearActive } = useApp.getState();
  const [idx, setIdx] = useState(-1);
  const busy = server.status === "starting" || server.status === "running" || server.status === "stopping";
  const live = server.status === "starting" || server.status === "running";

  const label =
    server.status === "exited" && server.exitCode !== null
      ? `Exited (code ${server.exitCode})`
      : server.status === "running" && previewUrl
        ? `Running · ${shortUrl(previewUrl)}`
        : STATUS_TEXT[server.status];

  return (
    <div className="serverbar">
      <div className="server-row">
        <span className="prompt-mark">$</span>
        <input
          className="mono cmd-input"
          value={server.command}
          disabled={busy}
          spellCheck={false}
          placeholder="npm run dev"
          aria-label="Dev server command"
          data-testid="server-command"
          onChange={(e) => setProjectCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void startServer();
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const next = stepHistory(history, idx, e.key === "ArrowUp" ? "up" : "down");
              setIdx(next);
              if (next >= 0) setProjectCommand(history[next]);
            }
          }}
        />
      </div>
      <div className="server-row">
        <button className="btn btn-primary" disabled={busy || !canRun} onClick={() => void startServer()} data-testid="server-start">
          <IconPlay size={13} /> Start
        </button>
        <button className="btn" disabled={!live} onClick={() => void stopServer()} data-testid="server-stop">
          <IconStop size={13} /> Stop
        </button>
        <button className="btn" disabled={server.status === "stopping" || !canRun} onClick={() => void restartServer()} data-testid="server-restart">
          <IconRestart size={13} /> Restart
        </button>
        <button className="btn btn-icon" aria-label="Clear terminal" title="Clear terminal (⌘K)" onClick={clearActive} data-testid="terminal-clear">
          <IconTrash />
        </button>
        <span className={`pill pill-${server.status}`} data-testid="server-status" data-status={server.status} title={server.note ?? undefined}>
          <i /> {label}
        </span>
      </div>
      {server.note && server.status !== "idle" && <div className="server-note" data-testid="server-note">{server.note}</div>}
    </div>
  );
}

function TerminalTabs() {
  const tabs = useApp((s) => s.tabs);
  const activeTab = useApp((s) => s.activeTab);
  const { selectTab, closeTab, newShell } = useApp.getState();
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <div key={t.id} className={`tab ${t.id === activeTab ? "is-active" : ""}`} role="tab" aria-selected={t.id === activeTab} data-testid={`tab-${t.kind}`}>
          <button className="tab-main" onClick={() => selectTab(t.id)}>
            <i className={`dot ${t.alive ? "dot-live" : "dot-dead"}`} />
            {t.label}
          </button>
          <button className="tab-close" aria-label={`Close ${t.label}`} onClick={() => void closeTab(t.id)}>
            <IconX size={11} />
          </button>
        </div>
      ))}
      <button className="btn btn-icon btn-bare" aria-label="New shell" title="New shell" onClick={() => void newShell()} data-testid="new-shell">
        <IconPlus size={14} />
      </button>
    </div>
  );
}

function CommandBar() {
  const history = useApp((s) => s.settings.terminal.history);
  const runInShell = useApp((s) => s.runInShell);
  const [value, setValue] = useState("");
  const [idx, setIdx] = useState(-1);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);

  const submit = () => {
    const c = value.trim();
    if (!c) return;
    void runInShell(c);
    setValue("");
    setIdx(-1);
  };

  return (
    <div className="cmdbar" ref={ref}>
      <span className="prompt-mark">›</span>
      <input
        className="mono cmd-input"
        value={value}
        placeholder="Run a command in the shell…"
        spellCheck={false}
        autoCapitalize="off"
        aria-label="Shell command"
        data-testid="shell-command"
        onChange={(e) => {
          setValue(e.target.value);
          setIdx(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            if (idx === -1) setDraft(value);
            const next = stepHistory(history, idx, e.key === "ArrowUp" ? "up" : "down");
            setIdx(next);
            setValue(next === -1 ? draft : history[next]);
          }
        }}
      />
      <button className="btn btn-icon btn-bare" aria-label="Command history" title="History" onClick={() => setOpen(!open)} disabled={history.length === 0} data-testid="history-button">
        <IconHistory />
      </button>
      {open && (
        <div className="popover history-menu" data-testid="history-menu">
          {history.slice(0, 14).map((h) => (
            <button
              key={h}
              className="menu-item mono"
              onClick={() => {
                setOpen(false);
                void runInShell(h);
              }}
            >
              {h}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TerminalPanel() {
  const tabs = useApp((s) => s.tabs);
  const activeTab = useApp((s) => s.activeTab);
  const current = tabs.find((t) => t.id === activeTab);
  const workingDir = useApp((s) => s.workingDir());
  const { restartShell, chooseProject } = useApp.getState();

  return (
    <div className="terminal-panel">
      <TerminalTabs />
      <div className="term-area" data-testid="terminal-area">
        {tabs.map((t) => (
          <TerminalView key={t.id} id={t.id} active={t.id === activeTab} />
        ))}
        {tabs.length === 0 && (
          <div className="term-empty">
            <IconTerminal size={28} />
            <p>{workingDir ? "Starting a shell…" : "Open a project folder to start a terminal."}</p>
            {!workingDir && (
              <button className="btn btn-primary" onClick={() => void chooseProject()}>
                Open folder…
              </button>
            )}
          </div>
        )}
        {current && !current.alive && (
          <div className="term-ended" data-testid="term-ended">
            <span>
              {current.kind === "server" ? "Server" : "Shell"} session ended{current.exitCode !== null ? ` (exit code ${current.exitCode})` : ""}.
            </span>
            {current.kind === "shell" && (
              <button className="btn btn-small" onClick={() => void restartShell(current.id)}>
                Restart shell
              </button>
            )}
          </div>
        )}
      </div>
      <CommandBar />
    </div>
  );
}

export function Sidebar() {
  const os = useApp((s) => s.info?.os);
  return (
    <aside className="sidebar" data-testid="sidebar">
      <header className={`titlebar ${os === "macos" ? "mac" : ""}`} data-tauri-drag-region>
        <ProjectMenu />
      </header>
      <ServerBar />
      <TerminalPanel />
    </aside>
  );
}
