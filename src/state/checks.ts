import { create } from "zustand";
import { getBackend } from "../lib/bridge";
import { auditFrame, captureFrame, type AuditResult } from "../lib/previewBus";
import { DEFAULT_TOLERANCE, diffImages } from "../lib/imageDiff";
import { pixelsToDataUrl, pngToPixels } from "../lib/imageIo";
import { tr } from "../i18n/index";
import { useApp } from "./app";
import type { VisualRow } from "./settings";

export interface AuditRow {
  slot: number;
  device: string;
  landscape: boolean;
  result?: AuditResult;
  error?: string;
}

export interface VisualImages {
  baseline?: string;
  current?: string;
  diff?: string;
}

interface ChecksState {
  open: boolean;
  tab: "responsive" | "visual";
  busy: boolean;
  audit: { at: number; url: string; rows: AuditRow[] } | null;
  /** Images of the last comparison, by row name (memory only; originals are on disk). */
  images: Record<string, VisualImages>;
  setOpen(open: boolean): void;
  setTab(tab: "responsive" | "visual"): void;
  runAudit(): Promise<void>;
  setBaseline(): Promise<void>;
  compare(): Promise<void>;
}

/** Folder-safe page label from the preview URL path ("/" → "home"). */
export function pageSlug(url: string | null): string {
  try {
    const p = new URL(url ?? "").pathname.replace(/^\/+|\/+$/g, "");
    return (p ? p.replace(/[^A-Za-z0-9]+/g, "-") : "home").slice(0, 40) || "home";
  } catch {
    return "home";
  }
}

async function ensureDir(): Promise<string | null> {
  const app = useApp.getState();
  let dir = app.settings.screenshots.dir;
  if (dir) return dir;
  const b = await getBackend();
  dir = await b.pickDirectory("Choose a folder for screenshots", app.homeDir ?? undefined);
  if (dir) useApp.getState().update((s) => void (s.screenshots.dir = dir));
  return dir;
}

function ready(): { ok: true } | { ok: false; why: string } {
  const s = useApp.getState();
  if (s.settings.preview.mode !== "proxy") return { ok: false, why: tr("toast.shotProxy") };
  if (!s.previewUrl) return { ok: false, why: tr("toast.shotNothing") };
  return { ok: true };
}

const projectKey = () => useApp.getState().activeProject()?.path ?? "";
const projectName = () => useApp.getState().activeProject()?.name ?? "Preview";

function slotName(i: number): { name: string; device: string; landscape: boolean } {
  const app = useApp.getState();
  const profile = app.slotProfile(i);
  const landscape = app.settings.devices.slots[i].orientation === "landscape";
  return { name: `${pageSlug(app.previewUrl)}__${profile.fileToken}${landscape ? "_landscape" : ""}`, device: profile.name, landscape };
}

export const useChecks = create<ChecksState>((set) => ({
  open: false,
  tab: "responsive",
  busy: false,
  audit: null,
  images: {},
  setOpen: (open) => set({ open }),
  setTab: (tab) => set({ tab }),

  async runAudit() {
    const r = ready();
    if (!r.ok) return useApp.getState().toast("error", r.why);
    set({ busy: true });
    const app = useApp.getState();
    const rows: AuditRow[] = [];
    for (let i = 0; i < app.settings.devices.count; i++) {
      const { device, landscape } = slotName(i);
      try {
        rows.push({ slot: i, device, landscape, result: await auditFrame(`slot-${i}`) });
      } catch (e) {
        rows.push({ slot: i, device, landscape, error: e instanceof Error ? e.message : String(e) });
      }
    }
    set({ busy: false, audit: { at: Date.now(), url: app.previewUrl ?? "", rows } });
  },

  async setBaseline() {
    const r = ready();
    if (!r.ok) return useApp.getState().toast("error", r.why);
    const dir = await ensureDir();
    if (!dir) return;
    set({ busy: true });
    const b = await getBackend();
    const app = useApp.getState();
    try {
      for (let i = 0; i < app.settings.devices.count; i++) {
        const { name } = slotName(i);
        const shot = await captureFrame(`slot-${i}`, app.slotProfile(i).display.dpr, 20000, true);
        await b.visualWrite(dir, projectName(), "baseline", name, shot.dataUrl);
      }
      const key = projectKey();
      useApp.getState().update((s) => {
        s.visual[key] = { baselineAt: new Date().toISOString(), run: null };
      });
      set({ images: {} });
      useApp.getState().toast("success", tr("checks.baselineSaved"));
    } catch (e) {
      useApp.getState().toast("error", tr("toast.shotFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      set({ busy: false });
    }
  },

  async compare() {
    const r = ready();
    if (!r.ok) return useApp.getState().toast("error", r.why);
    const dir = await ensureDir();
    if (!dir) return;
    set({ busy: true });
    const b = await getBackend();
    const app = useApp.getState();
    const rows: VisualRow[] = [];
    const images: Record<string, VisualImages> = {};
    try {
      for (let i = 0; i < app.settings.devices.count; i++) {
        const { name, device } = slotName(i);
        const shot = await captureFrame(`slot-${i}`, app.slotProfile(i).display.dpr, 20000, true);
        await b.visualWrite(dir, projectName(), "current", name, shot.dataUrl);
        const baseB64 = await b.visualRead(dir, projectName(), "baseline", name);
        if (!baseB64) {
          rows.push({ name, device, status: "new", ratio: 0 });
          images[name] = { current: shot.dataUrl };
          continue;
        }
        const [a, c] = await Promise.all([pngToPixels(baseB64), pngToPixels(shot.dataUrl)]);
        const d = diffImages(a, c);
        const baselineUrl = `data:image/png;base64,${baseB64}`;
        if (d.sizeMismatch) {
          rows.push({ name, device, status: "size", ratio: 0 });
          images[name] = { baseline: baselineUrl, current: shot.dataUrl };
          continue;
        }
        const diffUrl = pixelsToDataUrl(d.width, d.height, d.diff);
        if (d.ratio > DEFAULT_TOLERANCE) await b.visualWrite(dir, projectName(), "diff", name, diffUrl);
        rows.push({ name, device, status: d.ratio > DEFAULT_TOLERANCE ? "changed" : "same", ratio: d.ratio });
        images[name] = { baseline: baselineUrl, current: shot.dataUrl, diff: diffUrl };
      }
      const key = projectKey();
      useApp.getState().update((s) => {
        const prev = s.visual[key] ?? { baselineAt: null, run: null };
        s.visual[key] = { baselineAt: prev.baselineAt, run: { at: new Date().toISOString(), url: app.previewUrl ?? "", results: rows } };
      });
      set({ images });
    } catch (e) {
      useApp.getState().toast("error", tr("toast.shotFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      set({ busy: false });
    }
  },
}));
