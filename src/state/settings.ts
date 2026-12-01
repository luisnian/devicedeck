import type { DesktopWindow } from "../devices/window";
import { DEFAULT_DEVICE_ID, DEVICES } from "../devices/registry";
import type { Orientation, Zoom } from "../devices/types";
import { clampZoom } from "../devices/geometry";

export type ShellChoice = "default" | "zsh" | "bash" | "sh" | "powershell" | "pwsh" | "cmd";

export interface RecentProject {
  path: string;
  name: string;
  /** Dev command remembered for this project. */
  command: string;
  lastOpened: number;
  /** Device layout and preview toggles remembered for this project. */
  layout?: ProjectLayout;
  /** Start the dev server as soon as the project is opened. */
  autoStart?: boolean;
}

export type PreviewFlags = Pick<Settings["preview"], "safeAreaOverlay" | "systemUi" | "touch" | "geo">;

export interface ProjectLayout {
  devices: Settings["devices"];
  preview: PreviewFlags;
}

export type Language = "auto" | "en" | "es";

export interface CustomDevice {
  width: number;
  height: number;
  dpr: number;
}

export interface SlotSettings {
  /** A registry id, or `custom` for a user-defined concept device. */
  deviceId: string;
  orientation: Orientation;
  zoom: Zoom;
  custom?: CustomDevice;
  /** Laptops only: null/absent = full-screen app, otherwise a resizable macOS window. */
  window?: DesktopWindow | null;
}

export interface Settings {
  version: 1;
  language: Language;
  /** The user has read that the terminal runs with their permissions (not a sandbox). */
  terminalNoticeAccepted: boolean;
  layout: { sidebarRatio: number; sidebarHidden: boolean };
  projects: { recent: RecentProject[]; activePath: string | null; defaultDir: string | null };
  devices: { count: 1 | 2 | 3; slots: SlotSettings[] };
  preview: {
    mode: "proxy" | "direct";
    safeAreaOverlay: boolean;
    systemUi: boolean;
    touch: boolean;
    allowExternal: boolean;
    geo: GeoSettings;
  };
  screenshots: { dir: string | null };
  /** Last visual-regression summary per project path (images live on disk). */
  visual: Record<string, VisualSummary>;
  github: { dir: string | null; owner: string };
  terminal: { shell: ShellChoice; fontSize: number; history: string[]; serverHistory: string[] };
}

export interface VisualRow {
  name: string;
  device: string;
  status: "same" | "changed" | "new" | "size";
  /** Share of changed pixels, 0..1. */
  ratio: number;
}
export interface VisualSummary {
  baselineAt: string | null;
  run: { at: string; url: string; results: VisualRow[] } | null;
}

export interface GeoSettings {
  enabled: boolean;
  lat: number;
  lon: number;
  label: string;
}

export const GEO_PRESETS: readonly { label: string; lat: number; lon: number }[] = [
  { label: "Donostia – La Concha", lat: 43.3183, lon: -1.9812 },
  { label: "Monte Igueldo", lat: 43.3086, lon: -2.0397 },
  { label: "Sierra de Urbasa", lat: 42.8333, lon: -2.1 },
  { label: "Madrid – Puerta del Sol", lat: 40.4169, lon: -3.7035 },
  { label: "Barcelona – Sagrada Família", lat: 41.4036, lon: 2.1744 },
  { label: "Cabo Norte (Noruega)", lat: 71.1695, lon: 25.7838 },
];

export const MIN_SIDEBAR_RATIO = 0.2;
export const MAX_SIDEBAR_RATIO = 0.6;
export const DEFAULT_SIDEBAR_RATIO = 0.35;
export const MAX_RECENT = 12;

export const DEFAULT_COMMAND = "npm run dev";

export function defaultSettings(): Settings {
  return {
    version: 1,
    language: "auto",
    terminalNoticeAccepted: false,
    layout: { sidebarRatio: DEFAULT_SIDEBAR_RATIO, sidebarHidden: false },
    projects: { recent: [], activePath: null, defaultDir: null },
    devices: {
      count: 1,
      slots: [
        { deviceId: DEFAULT_DEVICE_ID, orientation: "portrait", zoom: "fit" },
        { deviceId: "iphone-18-pro-max", orientation: "portrait", zoom: "fit" },
        { deviceId: "ipad-mini", orientation: "portrait", zoom: "fit" },
      ],
    },
    preview: { mode: "proxy", safeAreaOverlay: false, systemUi: true, touch: true, allowExternal: false, geo: { enabled: false, lat: GEO_PRESETS[0].lat, lon: GEO_PRESETS[0].lon, label: GEO_PRESETS[0].label } },
    screenshots: { dir: null },
    visual: {},
    github: { dir: null, owner: "" },
    terminal: { shell: "default", fontSize: 12.5, history: [], serverHistory: [] },
  };
}

function normalizeGeo(v: unknown, d: GeoSettings): GeoSettings {
  if (!isObj(v)) return d;
  return {
    enabled: bool(v.enabled, d.enabled),
    lat: num(v.lat, d.lat, -90, 90),
    lon: num(v.lon, d.lon, -180, 180),
    label: typeof v.label === "string" ? v.label.slice(0, 60) : d.label,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function normalizeVisual(v: unknown): Record<string, VisualSummary> {
  const out: Record<string, VisualSummary> = {};
  if (!isObj(v)) return out;
  const isoOrNull = (x: unknown) => (typeof x === "string" && x.length <= 40 ? x : null);
  for (const [path, raw] of Object.entries(v).slice(0, 50)) {
    if (!isObj(raw) || path.length > 1024) continue;
    let run: VisualSummary["run"] = null;
    if (isObj(raw.run) && Array.isArray(raw.run.results)) {
      const results: VisualRow[] = [];
      for (const r of raw.run.results.slice(0, 12)) {
        if (!isObj(r) || typeof r.name !== "string" || typeof r.device !== "string") continue;
        const status = r.status === "same" || r.status === "changed" || r.status === "new" || r.status === "size" ? r.status : null;
        if (!status) continue;
        results.push({ name: r.name.slice(0, 160), device: r.device.slice(0, 80), status, ratio: typeof r.ratio === "number" && r.ratio >= 0 && r.ratio <= 1 ? r.ratio : 0 });
      }
      run = { at: isoOrNull(raw.run.at) ?? "", url: typeof raw.run.url === "string" ? raw.run.url.slice(0, 500) : "", results };
    }
    out[path] = { baselineAt: isoOrNull(raw.baselineAt), run };
  }
  return out;
}

const str = (v: unknown, d: string | null): string | null => (typeof v === "string" && v.length > 0 ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const strArray = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, max) : [];

export function clampSidebarRatio(r: number): number {
  return Math.min(MAX_SIDEBAR_RATIO, Math.max(MIN_SIDEBAR_RATIO, r));
}

function normalizeFlags(v: Record<string, unknown>, base: PreviewFlags): PreviewFlags {
  return {
    safeAreaOverlay: bool(v.safeAreaOverlay, base.safeAreaOverlay),
    systemUi: bool(v.systemUi, base.systemUi),
    touch: bool(v.touch, base.touch),
    geo: normalizeGeo(v.geo, base.geo),
  };
}

function normalizeDevices(rawDevices: unknown, base: Settings["devices"]): Settings["devices"] {
  const d = { count: base.count, slots: base.slots.map((x) => ({ ...x })) } as Settings["devices"];
  const devices = isObj(rawDevices) ? rawDevices : {};
  d.count = devices.count === 2 || devices.count === 3 ? devices.count : 1;
  if (Array.isArray(devices.slots)) {
    devices.slots.slice(0, 3).forEach((s, i) => {
      if (!isObj(s)) return;
      const c = isObj(s.custom) ? s.custom : null;
      const custom = c ? { width: num(c.width, 390, 200, 3000), height: num(c.height, 844, 200, 3000), dpr: num(c.dpr, 3, 1, 4) } : undefined;
      const known = DEVICES.some((x) => x.id === s.deviceId) || (s.deviceId === "custom" && !!custom);
      d.slots[i] = {
        deviceId: known ? (s.deviceId as string) : d.slots[i].deviceId,
        orientation: s.orientation === "landscape" ? "landscape" : "portrait",
        zoom: s.zoom === "fit" || s.zoom === undefined ? "fit" : typeof s.zoom === "number" ? clampZoom(s.zoom) : "fit",
        ...(custom ? { custom } : {}),
        ...(isObj(s.window)
          ? { window: { w: num(s.window.w, 1280, 100, 10000), h: num(s.window.h, 800, 100, 10000), x: num(s.window.x, 0, 0, 10000), y: num(s.window.y, 0, 0, 10000) } }
          : {}),
      };
    });
  }
  return d;
}

/** Merge untrusted stored JSON onto defaults, discarding anything malformed. */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isObj(raw)) return d;

  const layout = isObj(raw.layout) ? raw.layout : {};
  d.layout.sidebarRatio = clampSidebarRatio(num(layout.sidebarRatio, d.layout.sidebarRatio, 0, 1));
  d.layout.sidebarHidden = layout.sidebarHidden === true;

  const projects = isObj(raw.projects) ? raw.projects : {};
  const recent: RecentProject[] = [];
  if (Array.isArray(projects.recent)) {
    for (const p of projects.recent) {
      if (!isObj(p) || typeof p.path !== "string" || !p.path) continue;
      if (recent.some((r) => r.path === p.path)) continue;
      recent.push({
        path: p.path,
        name: str(p.name, p.path.split(/[\\/]/).filter(Boolean).pop() ?? p.path) as string,
        command: str(p.command, DEFAULT_COMMAND) as string,
        lastOpened: num(p.lastOpened, 0, 0, Number.MAX_SAFE_INTEGER),
        ...(isObj(p.layout)
          ? { layout: { devices: normalizeDevices(p.layout.devices, d.devices), preview: normalizeFlags(isObj(p.layout.preview) ? p.layout.preview : {}, d.preview) } }
          : {}),
        ...(p.autoStart === true ? { autoStart: true } : {}),
      });
    }
  }
  d.projects.recent = recent.slice(0, MAX_RECENT);
  d.projects.activePath = str(projects.activePath, null);
  d.projects.defaultDir = str(projects.defaultDir, null);

  d.devices = normalizeDevices(raw.devices, d.devices);

  const preview = isObj(raw.preview) ? raw.preview : {};
  d.preview = {
    mode: preview.mode === "direct" ? "direct" : "proxy",
    allowExternal: bool(preview.allowExternal, d.preview.allowExternal),
    ...normalizeFlags(preview, d.preview),
  };
  d.terminalNoticeAccepted = raw.terminalNoticeAccepted === true;
  d.language = raw.language === "en" || raw.language === "es" ? raw.language : "auto";

  d.screenshots.dir = str(isObj(raw.screenshots) ? raw.screenshots.dir : null, null);
  d.visual = normalizeVisual(raw.visual);
  const gh = isObj(raw.github) ? raw.github : {};
  d.github = { dir: str(gh.dir, null), owner: typeof gh.owner === "string" && /^[A-Za-z0-9-]{0,39}$/.test(gh.owner.trim()) ? gh.owner.trim() : "" };

  const term = isObj(raw.terminal) ? raw.terminal : {};
  const shells: ShellChoice[] = ["default", "zsh", "bash", "sh", "powershell", "pwsh", "cmd"];
  d.terminal = {
    shell: shells.includes(term.shell as ShellChoice) ? (term.shell as ShellChoice) : "default",
    fontSize: num(term.fontSize, d.terminal.fontSize, 9, 24),
    history: strArray(term.history, 100),
    serverHistory: strArray(term.serverHistory, 30),
  };
  return d;
}

/** Snapshot of what should be remembered per project. */
export function layoutOf(s: Settings): ProjectLayout {
  const { safeAreaOverlay, systemUi, touch, geo } = s.preview;
  return { devices: structuredClone(s.devices), preview: { safeAreaOverlay, systemUi, touch, geo: { ...geo } } };
}

/** Return `recent` with `project` moved/added to the front. */
export function upsertRecent(recent: RecentProject[], project: RecentProject): RecentProject[] {
  return [project, ...recent.filter((r) => r.path !== project.path)].slice(0, MAX_RECENT);
}

export function forgetRecent(recent: RecentProject[], path: string): RecentProject[] {
  return recent.filter((r) => r.path !== path);
}
