import { useEffect } from "react";
import { useT } from "../i18n/index";
import { useApp } from "../state/app";
import { IconX } from "./Icons";
import type { Language, ShellChoice } from "../state/settings";
import { getBackend, type GithubOutcome } from "../lib/bridge";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  const tt = useT();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role="status" data-testid="toast">
          <span>{t.text}</span>
          {t.action && (
            <button className="btn btn-small" onClick={t.action.run}>
              {t.action.label}
            </button>
          )}
          <button className="btn btn-icon btn-bare" aria-label={tt("common.dismiss")} onClick={() => dismiss(t.id)}>
            <IconX size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function ConfirmDialog() {
  const req = useApp((s) => s.confirmRequest);
  const resolve = useApp((s) => s.resolveConfirm);
  const t = useT();
  useEffect(() => {
    if (!req) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && resolve(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [req, resolve]);
  if (!req) return null;
  return (
    <div className="scrim" onMouseDown={() => resolve(false)}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" onMouseDown={(e) => e.stopPropagation()} data-testid="confirm-dialog">
        <h2 id="dlg-title">{req.title}</h2>
        <p>{req.body}</p>
        <div className="dialog-actions">
          <button className="btn" onClick={() => resolve(false)} data-testid="confirm-cancel">
            {t("common.cancel")}
          </button>
          <button className={`btn ${req.danger ? "btn-danger" : "btn-primary"}`} autoFocus onClick={() => resolve(true)} data-testid="confirm-ok">
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shown once, before anything can run: the terminal is not a sandbox. */
export function FirstRunNotice() {
  const hydrated = useApp((s) => s.hydrated);
  const accepted = useApp((s) => s.settings.terminalNoticeAccepted);
  const update = useApp((s) => s.update);
  const t = useT();
  if (!hydrated || accepted) return null;
  return (
    <div className="scrim">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="first-run-title" data-testid="first-run-notice">
        <h2 id="first-run-title">{t("firstRun.title")}</h2>
        <p>{t("firstRun.body")}</p>
        <p>{t("firstRun.sim")}</p>
        <div className="dialog-actions">
          <button className="btn btn-primary" autoFocus onClick={() => update((s) => void (s.terminalNoticeAccepted = true))} data-testid="first-run-ok">
            {t("firstRun.ok")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function GithubDialog() {
  const g = useApp((s) => s.github);
  const settings = useApp((s) => s.settings);
  const setOpen = useApp((s) => s.setGithubOpen);
  const start = useApp((s) => s.startGithubSync);
  const os = useApp((s) => s.info?.os);
  const t = useT();
  useEffect(() => {
    if (!g.open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && !g.running && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [g.open, g.running, setOpen]);
  if (!g.open) return null;
  const shownDir = g.dir ?? settings.github.dir ?? (os === "windows" ? "~\\github" : "~/Downloads/github");
  const pct = g.total ? Math.round((g.done / g.total) * 100) : 0;
  const label = (o: GithubOutcome) => {
    if ("message" in o) return `${t(o.kind === "skipped" ? "github.skipped" : "github.failed")}: ${o.message}`;
    return t(o.kind === "cloned" ? "github.cloned" : o.kind === "updated" ? "github.updated" : "github.upToDate");
  };
  return (
    <div className="scrim" onMouseDown={() => !g.running && setOpen(false)}>
      <div className="dialog dialog-wide" role="dialog" aria-modal="true" aria-label={t("github.title")} onMouseDown={(e) => e.stopPropagation()} data-testid="github-dialog">
        <header className="dialog-head">
          <h2>{t("github.title")}</h2>
          <button className="btn btn-icon btn-bare" aria-label={t("settings.close")} disabled={g.running} onClick={() => setOpen(false)}>
            <IconX />
          </button>
        </header>
        <p className="hint">{t("github.intro", { dir: shownDir })}</p>
        {g.error && (
          <div className="server-note" role="alert" data-testid="github-error">
            {g.error}
          </div>
        )}
        {(g.running || g.items.length > 0) && (
          <>
            <div className="gh-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} data-testid="github-progress">
              <i style={{ width: `${pct}%` }} />
            </div>
            <p className="hint" data-testid="github-count">
              {g.total ? t("github.count", { done: g.done, total: g.total }) : t("github.listing")}
            </p>
            <ul className="gh-list" data-testid="github-list">
              {g.items.map((i) => (
                <li key={i.name} className={`gh-${i.outcome.kind}`}>
                  <b>{i.name}</b>
                  <span>{label(i.outcome)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {g.summary && (
          <p className="hint" data-testid="github-summary">
            {t("github.summary", { cloned: g.summary.cloned, updated: g.summary.updated, upToDate: g.summary.upToDate, skipped: g.summary.skipped, failed: g.summary.failed })}
          </p>
        )}
        <div className="dialog-actions">
          {g.dir && !g.running && (
            <button className="btn" onClick={() => void getBackend().then((b) => b.revealInFolder(g.dir!))}>
              {t("github.show")}
            </button>
          )}
          <button className="btn btn-primary" disabled={g.running} onClick={() => void start()} data-testid="github-start">
            {g.running ? t("github.running") : g.summary || g.error ? t("github.again") : t("github.start")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SettingsDialog() {
  const open = useApp((s) => s.settingsOpen);
  const setOpen = useApp((s) => s.setSettingsOpen);
  const settings = useApp((s) => s.settings);
  const shells = useApp((s) => s.shells);
  const info = useApp((s) => s.info);
  const update = useApp((s) => s.update);
  const t = useT();
  const os = useApp((s) => s.info?.os);
  const { chooseDefaultDir } = useApp.getState();

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, setOpen]);
  if (!open) return null;

  return (
    <div className="scrim" onMouseDown={() => setOpen(false)}>
      <div className="dialog dialog-wide" role="dialog" aria-modal="true" aria-label={t("settings.title")} onMouseDown={(e) => e.stopPropagation()} data-testid="settings-dialog">
        <header className="dialog-head">
          <h2>{t("settings.title")}</h2>
          <button className="btn btn-icon btn-bare" aria-label={t("settings.close")} onClick={() => setOpen(false)}>
            <IconX />
          </button>
        </header>

        <section>
          <h3>{t("settings.language")}</h3>
          <label className="field">
            <span>{t("settings.languageHint")}</span>
            <select value={settings.language} onChange={(e) => update((s) => void (s.language = e.target.value as Language))} data-testid="setting-language">
              <option value="auto">{t("settings.langAuto")}</option>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          </label>
        </section>

        <section>
          <h3>{t("settings.terminal")}</h3>
          <label className="field">
            <span>{t("settings.shell")}</span>
            <select
              value={settings.terminal.shell}
              onChange={(e) => update((s) => void (s.terminal.shell = e.target.value as ShellChoice))}
              data-testid="setting-shell"
            >
              {shells.map((s) => (
                <option key={s.id} value={s.id} disabled={!s.available}>
                  {s.label}
                  {s.available ? "" : ` ${t("settings.notFound")}`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("settings.fontSize", { px: settings.terminal.fontSize })}</span>
            <input
              type="range"
              min={10}
              max={20}
              step={0.5}
              value={settings.terminal.fontSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                update((s) => void (s.terminal.fontSize = v));
                void import("../lib/terminals").then((t) => t.setTerminalFontSize(v));
              }}
            />
          </label>
          <p className="hint">
            {t("settings.terminalHint")}
          </p>
        </section>

        <section>
          <h3>{t("settings.preview")}</h3>
          <label className="field field-row">
            <input
              type="radio"
              name="mode"
              checked={settings.preview.mode === "proxy"}
              onChange={() => update((s) => void (s.preview.mode = "proxy"))}
              data-testid="mode-proxy"
            />
            <span>
              <b>{t("settings.proxyTitle")}</b> — {t("settings.proxyBody")}
            </span>
          </label>
          <label className="field field-row">
            <input
              type="radio"
              name="mode"
              checked={settings.preview.mode === "direct"}
              onChange={() => update((s) => void (s.preview.mode = "direct"))}
              data-testid="mode-direct"
            />
            <span>
              <b>{t("settings.directTitle")}</b> — {t("settings.directBody")}
            </span>
          </label>
          <label className="field field-row">
            <input
              type="checkbox"
              checked={settings.preview.allowExternal}
              onChange={(e) => update((s) => void (s.preview.allowExternal = e.target.checked))}
            />
            <span>{t("settings.external")}</span>
          </label>
        </section>

        <section>
          <h3>{t("settings.folders")}</h3>
          <div className="field-row">
            <span className="grow mono small">{settings.projects.defaultDir ?? t("settings.defaultDirEmpty")}</span>
            <button className="btn btn-small" onClick={() => void chooseDefaultDir()}>
              {t("settings.choose")}
            </button>
            {settings.projects.defaultDir && (
              <button className="btn btn-small" onClick={() => update((s) => void (s.projects.defaultDir = null))}>
                {t("settings.reset")}
              </button>
            )}
          </div>
          <div className="field-row">
            <span className="grow mono small">{settings.screenshots.dir ?? t("settings.shotsEmpty")}</span>
            {settings.screenshots.dir && (
              <button className="btn btn-small" onClick={() => update((s) => void (s.screenshots.dir = null))}>
                {t("settings.shotsChange")}
              </button>
            )}
          </div>
        </section>

        <section>
          <h3>GitHub</h3>
          <div className="field-row">
            <span className="grow mono small">{settings.github.dir ?? t("github.dirEmpty", { dir: os === "windows" ? "~\\github" : "~/Downloads/github" })}</span>
            <button
              className="btn btn-small"
              onClick={() =>
                void getBackend().then(async (b) => {
                  const d = await b.pickDirectory(t("github.chooseDir"), settings.github.dir ?? undefined);
                  if (d) update((s) => void (s.github.dir = d));
                })
              }
            >
              {t("settings.choose")}
            </button>
            {settings.github.dir && (
              <button className="btn btn-small" onClick={() => update((s) => void (s.github.dir = null))}>
                {t("settings.reset")}
              </button>
            )}
          </div>
          <label className="field">
            <span>{t("github.owner")}</span>
            <input value={settings.github.owner} placeholder="luisnian" spellCheck={false} onChange={(e) => update((s) => void (s.github.owner = e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 39)))} data-testid="github-owner" />
          </label>
        </section>

        <section>
          <h3>{t("settings.about")}</h3>
          <p className="hint">
            DeviceDeck {info?.version} · {info?.os} {info?.arch}
            <br />
            {t("settings.local")}
          </p>
        </section>
      </div>
    </div>
  );
}
