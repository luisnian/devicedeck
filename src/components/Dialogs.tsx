import { useEffect } from "react";
import { useT } from "../i18n/index";
import { useApp } from "../state/app";
import { IconX } from "./Icons";
import type { Language, ShellChoice } from "../state/settings";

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

export function SettingsDialog() {
  const open = useApp((s) => s.settingsOpen);
  const setOpen = useApp((s) => s.setSettingsOpen);
  const settings = useApp((s) => s.settings);
  const shells = useApp((s) => s.shells);
  const info = useApp((s) => s.info);
  const update = useApp((s) => s.update);
  const t = useT();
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
          <h3>{t("settings.about")}</h3>
          <p className="hint">
            PDI Device Lab {info?.version} · {info?.os} {info?.arch}
            <br />
            {t("settings.local")}
          </p>
        </section>
      </div>
    </div>
  );
}
