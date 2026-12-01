import { useEffect } from "react";
import { useApp } from "../state/app";
import { useChecks, type AuditRow } from "../state/checks";
import { useT } from "../i18n/index";
import { DEFAULT_TOLERANCE } from "../lib/imageDiff";
import { IconX } from "./Icons";
import type { AuditFinding } from "../lib/previewBus";

const LEVELS = ["confirmed", "possible", "advice"] as const;

function Finding({ f }: { f: AuditFinding }) {
  return (
    <li className={`ck-f ck-${f.level}`} data-testid={`finding-${f.kind}`}>
      <span className="ck-tag">{f.kind}</span>
      {f.selector && <code>{f.selector}</code>}
      <span>{f.detail}</span>
    </li>
  );
}

function AuditSection({ row }: { row: AuditRow }) {
  const t = useT();
  if (row.error) {
    return (
      <section className="ck-dev" data-testid={`audit-slot-${row.slot}`}>
        <h4>{row.device}</h4>
        <p className="hint">{t("checks.auditError", { error: row.error })}</p>
      </section>
    );
  }
  const r = row.result!;
  const by = (lvl: string) => r.findings.filter((f) => f.level === lvl);
  const clean = r.findings.length === 0;
  return (
    <section className="ck-dev" data-testid={`audit-slot-${row.slot}`}>
      <h4>
        {row.device} <small>{r.viewport.w}×{r.viewport.h}{row.landscape ? ` · ${t("checks.landscape")}` : ""}</small>
      </h4>
      {clean ? (
        <p className="hint" data-testid={`audit-clean-${row.slot}`}>{t("checks.clean")}</p>
      ) : (
        LEVELS.map((lvl) =>
          by(lvl).length ? (
            <div key={lvl}>
              <div className={`ck-lvl ck-${lvl}`}>{t(`checks.level.${lvl}`)} · {by(lvl).length}</div>
              <ul className="ck-list">{by(lvl).map((f, i) => <Finding key={i} f={f} />)}</ul>
            </div>
          ) : null,
        )
      )}
      {r.truncated && <p className="hint">{t("checks.truncated")}</p>}
    </section>
  );
}

function Responsive() {
  const t = useT();
  const { audit, busy, runAudit } = useChecks();
  return (
    <>
      <p className="hint">{t("checks.auditIntro")}</p>
      <div className="dialog-actions ck-actions">
        <button className="btn btn-primary" disabled={busy} onClick={() => void runAudit()} data-testid="run-audit">{busy ? t("checks.running") : t("checks.run")}</button>
      </div>
      {audit && (
        <div data-testid="audit-results">
          <p className="hint">{t("checks.auditOf", { url: audit.url })}</p>
          {audit.rows.map((row) => <AuditSection key={row.slot} row={row} />)}
          <p className="hint ck-legend">{t("checks.legend")}</p>
        </div>
      )}
    </>
  );
}

function Visual() {
  const t = useT();
  const { busy, setBaseline, compare, images } = useChecks();
  const summary = useApp((s) => s.settings.visual[s.activeProject()?.path ?? ""]);
  const rows = summary?.run?.results ?? [];
  return (
    <>
      <p className="hint">{t("checks.visualIntro", { tol: (DEFAULT_TOLERANCE * 100).toFixed(1) })}</p>
      <p className="hint" data-testid="baseline-status">
        {summary?.baselineAt ? t("checks.baselineAt", { at: new Date(summary.baselineAt).toLocaleString() }) : t("checks.noBaseline")}
      </p>
      <div className="dialog-actions ck-actions">
        <button className="btn" disabled={busy} onClick={() => void setBaseline()} data-testid="set-baseline">{t("checks.setBaseline")}</button>
        <button className="btn btn-primary" disabled={busy || !summary?.baselineAt} onClick={() => void compare()} data-testid="compare-baseline">{busy ? t("checks.running") : t("checks.compare")}</button>
      </div>
      {rows.length > 0 && (
        <ul className="ck-list" data-testid="visual-results">
          {rows.map((r) => (
            <li key={r.name} className={`ck-f ck-v-${r.status}`} data-testid={`visual-${r.status}`}>
              <strong>{r.device}</strong>
              <span>{t(`checks.status.${r.status}`)}{r.status === "changed" || r.status === "same" ? ` · ${(r.ratio * 100).toFixed(2)} %` : ""}</span>
              {images[r.name]?.diff && r.status === "changed" && (
                <div className="ck-imgs">
                  <figure><img src={images[r.name].baseline} alt={t("checks.baseline")} /><figcaption>{t("checks.baseline")}</figcaption></figure>
                  <figure><img src={images[r.name].current} alt={t("checks.current")} /><figcaption>{t("checks.current")}</figcaption></figure>
                  <figure><img src={images[r.name].diff} alt={t("checks.diff")} data-testid="diff-image" /><figcaption>{t("checks.diff")}</figcaption></figure>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="hint ck-legend">{t("checks.visualLimits")}</p>
    </>
  );
}

export function ChecksDialog() {
  const { open, tab, setOpen, setTab } = useChecks();
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);
  if (!open) return null;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="dialog ck-dialog" role="dialog" aria-modal="true" aria-labelledby="ck-title" data-testid="checks-dialog">
        <div className="ck-head">
          <h2 id="ck-title">{t("checks.title")}</h2>
          <button className="btn btn-icon" aria-label={t("common.close")} onClick={() => setOpen(false)} data-testid="checks-close"><IconX /></button>
        </div>
        <div className="seg ck-tabs" role="tablist">
          {(["responsive", "visual"] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`seg-btn ck-tab ${tab === k ? "is-on" : ""}`} onClick={() => setTab(k)} data-testid={`checks-tab-${k}`}>
              {t(`checks.tab.${k}`)}
            </button>
          ))}
        </div>
        {tab === "responsive" ? <Responsive /> : <Visual />}
      </div>
    </div>
  );
}
