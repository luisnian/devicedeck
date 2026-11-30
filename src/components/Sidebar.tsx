import { useRef, useState } from "react";
import { useClickOutside } from "../hooks";
import { stepHistory } from "../lib/command";
import { shortUrl } from "../lib/url";
import { useT, type Key } from "../i18n/index";
import { useApp, type ServerStatus } from "../state/app";
import { IconChevron, IconFolder, IconHistory, IconPlay, IconPlus, IconRestart, IconStop, IconTerminal, IconTrash, IconX } from "./Icons";
import { TerminalView } from "./TerminalView";

const home = (p: string, homeDir: string | null) => (homeDir && p.startsWith(homeDir) ? "~" + p.slice(homeDir.length) : p);

const STATUS_KEY: Record<ServerStatus, Key> = {
  idle: "status.idle",
  starting: "status.starting",
  running: "status.running",
  stopping: "status.stopping",
  exited: "status.exited",
  failed: "status.failed",
};

function ProjectMenu() {
  const settings = useApp((s) => s.settings);
  const homeDir = useApp((s) => s.homeDir);
  const active = useApp((s) => s.activeProject());
  const suspended = useApp((s) => s.suspended);
  const activeStatus = useApp((s) => s.server.status);
  const hasServer = useApp((s) => !!s.server.sessionId);
  const t = useT();
  const { openProject, chooseProject, chooseDefaultDir, forgetProject, setAutoStart, stopBackground } = useApp.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);

  return (
    <div className="popover-host project" ref={ref}>
      <button className="project-btn" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} data-testid="project-button">
        <IconFolder />
        <span className="project-text">
          <span className="project-name" data-testid="project-name">
            {active?.name ?? t("project.open")}
          </span>
          <span className="project-path" data-testid="project-path">
            <bdi>{active ? home(active.path, homeDir) : settings.projects.defaultDir ? home(settings.projects.defaultDir, homeDir) : t("project.noFolder")}</bdi>
          </span>
        </span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div className="popover project-menu" role="menu" data-testid="project-menu">
          <div className="menu-heading">{t("project.recent")}</div>
          {settings.projects.recent.length === 0 && <div className="menu-empty">{t("project.noRecent")}</div>}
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
                <span className="menu-main">
                  {(() => {
                    const st = p.path === active?.path ? (hasServer ? activeStatus : null) : suspended[p.path]?.server.sessionId ? suspended[p.path].server.status : null;
                    return st && st !== "idle" ? <i className={`dot dot-${st === "exited" || st === "failed" ? "dead" : "live"}`} data-testid="project-dot" data-status={st} title={t(STATUS_KEY[st])} /> : null;
                  })()}
                  {p.name}
                </span>
                <span className="menu-sub">{home(p.path, homeDir)}</span>
              </button>
              {suspended[p.path] && (
                <button className="btn btn-icon btn-bare" aria-label={t("project.stopBackground", { name: p.name })} title={t("project.stopBackground", { name: p.name })} onClick={() => void stopBackground(p.path)} data-testid="stop-background">
                  <IconStop size={11} />
                </button>
              )}
              <button className="btn btn-icon btn-bare" aria-label={t("project.forget", { name: p.name })} onClick={() => forgetProject(p.path)}>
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
            {t("project.openFolder")}
          </button>
          <button
            className="menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              useApp.getState().setGithubOpen(true);
            }}
            data-testid="github-sync"
          >
            <span className="menu-main">{t("github.menu")}</span>
            <span className="menu-sub">{t("github.menuHint")}</span>
          </button>
          {active && (
            <label className="menu-check" data-testid="autostart-row">
              <input type="checkbox" checked={!!active.autoStart} onChange={(e) => setAutoStart(e.target.checked)} data-testid="autostart" />
              <span>{t("project.autoStart")}</span>
            </label>
          )}
          <button className="menu-item" role="menuitem" onClick={() => void chooseDefaultDir()} data-testid="set-default-dir">
            <span className="menu-main">{t("project.defaultDir")}</span>
            <span className="menu-sub">{settings.projects.defaultDir ? home(settings.projects.defaultDir, homeDir) : t("project.homeFolder")}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function ServerBar() {
  const server = useApp((s) => s.server);
  const previewUrl = useApp((s) => s.previewUrl);
  const history = useApp((s) => s.settings.terminal.serverHistory);
  const canRun = useApp((s) => !!s.workingDir());
  const t = useT();
  const { startServer, stopServer, restartServer, setProjectCommand, clearActive } = useApp.getState();
  const [idx, setIdx] = useState(-1);
  const busy = server.status === "starting" || server.status === "running" || server.status === "stopping";
  const live = server.status === "starting" || server.status === "running";

  const label =
    server.status === "exited" && server.exitCode !== null
      ? t("status.exitedCode", { code: server.exitCode })
      : server.status === "running" && previewUrl
        ? t("status.runningAt", { url: shortUrl(previewUrl) })
        : t(STATUS_KEY[server.status]);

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
          aria-label={t("server.command")}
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
          <IconPlay size={13} /> {t("server.start")}
        </button>
        <button className="btn" disabled={!live} onClick={() => void stopServer()} data-testid="server-stop">
          <IconStop size={13} /> {t("server.stop")}
        </button>
        <button className="btn" disabled={server.status === "stopping" || !canRun} onClick={() => void restartServer()} data-testid="server-restart">
          <IconRestart size={13} /> {t("server.restart")}
        </button>
        <button className="btn btn-icon" aria-label={t("server.clear")} title={t("server.clearHint")} onClick={clearActive} data-testid="terminal-clear">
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
  const t18 = useT();
  const { selectTab, closeTab, newShell } = useApp.getState();
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <div key={t.id} className={`tab ${t.id === activeTab ? "is-active" : ""}`} role="tab" aria-selected={t.id === activeTab} data-testid={`tab-${t.kind}`}>
          <button className="tab-main" onClick={() => selectTab(t.id)}>
            <i className={`dot ${t.alive ? "dot-live" : "dot-dead"}`} />
            {t.label}
          </button>
          <button className="tab-close" aria-label={t18("tabs.close", { name: t.label })} onClick={() => void closeTab(t.id)}>
            <IconX size={11} />
          </button>
        </div>
      ))}
      <button className="btn btn-icon btn-bare" aria-label={t18("tabs.newShell")} title={t18("tabs.newShell")} onClick={() => void newShell()} data-testid="new-shell">
        <IconPlus size={14} />
      </button>
    </div>
  );
}

function CommandBar() {
  const history = useApp((s) => s.settings.terminal.history);
  const runInShell = useApp((s) => s.runInShell);
  const t = useT();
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
        placeholder={t("shell.placeholder")}
        spellCheck={false}
        autoCapitalize="off"
        aria-label={t("shell.command")}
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
      <button className="btn btn-icon btn-bare" aria-label={t("shell.history")} title={t("shell.historyTitle")} onClick={() => setOpen(!open)} disabled={history.length === 0} data-testid="history-button">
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
  const t = useT();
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
            <p>{workingDir ? t("term.starting") : t("term.openFirst")}</p>
            {!workingDir && (
              <button className="btn btn-primary" onClick={() => void chooseProject()}>
                {t("project.openFolder")}
              </button>
            )}
          </div>
        )}
        {current && !current.alive && (
          <div className="term-ended" data-testid="term-ended">
            <span>
              {current.kind === "server" ? t("term.endedServer") : t("term.endedShell")}
              {current.exitCode !== null ? ` ${t("term.exitCode", { code: current.exitCode })}` : ""}.
            </span>
            {current.kind === "shell" && (
              <button className="btn btn-small" onClick={() => void restartShell(current.id)}>
                {t("term.restartShell")}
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
