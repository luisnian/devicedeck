import { useEffect } from "react";
import { useApp } from "../state/app";
import { IconX } from "./Icons";
import type { ShellChoice } from "../state/settings";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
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
          <button className="btn btn-icon btn-bare" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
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
            Cancel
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
      <div className="dialog dialog-wide" role="dialog" aria-modal="true" aria-label="Settings" onMouseDown={(e) => e.stopPropagation()} data-testid="settings-dialog">
        <header className="dialog-head">
          <h2>Settings</h2>
          <button className="btn btn-icon btn-bare" aria-label="Close settings" onClick={() => setOpen(false)}>
            <IconX />
          </button>
        </header>

        <section>
          <h3>Terminal</h3>
          <label className="field">
            <span>Shell (applies to new sessions)</span>
            <select
              value={settings.terminal.shell}
              onChange={(e) => update((s) => void (s.terminal.shell = e.target.value as ShellChoice))}
              data-testid="setting-shell"
            >
              {shells.map((s) => (
                <option key={s.id} value={s.id} disabled={!s.available}>
                  {s.label}
                  {s.available ? "" : " (not found)"}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Font size · {settings.terminal.fontSize}px</span>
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
            Commands typed in the terminal run with your operating-system user’s permissions, exactly like Terminal.app or PowerShell. Only run commands you trust.
          </p>
        </section>

        <section>
          <h3>Preview</h3>
          <label className="field field-row">
            <input
              type="radio"
              name="mode"
              checked={settings.preview.mode === "proxy"}
              onChange={() => update((s) => void (s.preview.mode = "proxy"))}
              data-testid="mode-proxy"
            />
            <span>
              <b>Proxy (recommended)</b> — safe-area simulation, touch emulation, per-device User-Agent, screenshots and navigation state. Local http/https dev servers by default (self-signed certificates accepted); never disables web security.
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
              <b>Direct</b> — loads the URL as-is, with no proxy. No safe-area, touch, UA, simulated location or screenshots.
            </span>
          </label>
          <label className="field field-row">
            <input
              type="checkbox"
              checked={settings.preview.allowExternal}
              onChange={(e) => update((s) => void (s.preview.allowExternal = e.target.checked))}
            />
            <span>Allow previewing public hosts such as https://pdi.luisnietofoto.com through the proxy (traffic leaves this computer)</span>
          </label>
        </section>

        <section>
          <h3>Folders</h3>
          <div className="field-row">
            <span className="grow mono small">{settings.projects.defaultDir ?? "Default working directory: home folder"}</span>
            <button className="btn btn-small" onClick={() => void chooseDefaultDir()}>
              Choose…
            </button>
            {settings.projects.defaultDir && (
              <button className="btn btn-small" onClick={() => update((s) => void (s.projects.defaultDir = null))}>
                Reset
              </button>
            )}
          </div>
          <div className="field-row">
            <span className="grow mono small">{settings.screenshots.dir ?? "Screenshots: you will be asked on first capture"}</span>
            {settings.screenshots.dir && (
              <button className="btn btn-small" onClick={() => update((s) => void (s.screenshots.dir = null))}>
                Change next time
              </button>
            )}
          </div>
        </section>

        <section>
          <h3>About</h3>
          <p className="hint">
            PDI Device Lab {info?.version} · {info?.os} {info?.arch}
            <br />
            Local only: no accounts, analytics, telemetry or uploads.
          </p>
        </section>
      </div>
    </div>
  );
}
