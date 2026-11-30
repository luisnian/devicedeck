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
}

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
  layout: { sidebarRatio: number };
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
  terminal: { shell: ShellChoice; fontSize: number; history: string[]; serverHistory: string[] };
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
    layout: { sidebarRatio: DEFAULT_SIDEBAR_RATIO },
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
const str = (v: unknown, d: string | null): string | null => (typeof v === "string" && v.length > 0 ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const strArray = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, max) : [];

export function clampSidebarRatio(r: number): number {
  return Math.min(MAX_SIDEBAR_RATIO, Math.max(MIN_SIDEBAR_RATIO, r));
}

/** Merge untrusted stored JSON onto defaults, discarding anything malformed. */
export function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isObj(raw)) return d;

  const layout = isObj(raw.layout) ? raw.layout : {};
  d.layout.sidebarRatio = clampSidebarRatio(num(layout.sidebarRatio, d.layout.sidebarRatio, 0, 1));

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
      });
    }
  }
  d.projects.recent = recent.slice(0, MAX_RECENT);
  d.projects.activePath = str(projects.activePath, null);
  d.projects.defaultDir = str(projects.defaultDir, null);

  const devices = isObj(raw.devices) ? raw.devices : {};
  d.devices.count = devices.count === 2 || devices.count === 3 ? devices.count : 1;
  if (Array.isArray(devices.slots)) {
    devices.slots.slice(0, 3).forEach((s, i) => {
      if (!isObj(s)) return;
      const c = isObj(s.custom) ? s.custom : null;
      const custom = c ? { width: num(c.width, 390, 200, 3000), height: num(c.height, 844, 200, 3000), dpr: num(c.dpr, 3, 1, 4) } : undefined;
      const known = DEVICES.some((x) => x.id === s.deviceId) || (s.deviceId === "custom" && !!custom);
      d.devices.slots[i] = {
        deviceId: known ? (s.deviceId as string) : d.devices.slots[i].deviceId,
        orientation: s.orientation === "landscape" ? "landscape" : "portrait",
        zoom: s.zoom === "fit" || s.zoom === undefined ? "fit" : typeof s.zoom === "number" ? clampZoom(s.zoom) : "fit",
        ...(custom ? { custom } : {}),
        ...(isObj(s.window)
          ? { window: { w: num(s.window.w, 1280, 100, 10000), h: num(s.window.h, 800, 100, 10000), x: num(s.window.x, 0, 0, 10000), y: num(s.window.y, 0, 0, 10000) } }
          : {}),
      };
    });
  }

  const preview = isObj(raw.preview) ? raw.preview : {};
  d.preview = {
    mode: preview.mode === "direct" ? "direct" : "proxy",
    safeAreaOverlay: bool(preview.safeAreaOverlay, d.preview.safeAreaOverlay),
    systemUi: bool(preview.systemUi, d.preview.systemUi),
    touch: bool(preview.touch, d.preview.touch),
    allowExternal: bool(preview.allowExternal, d.preview.allowExternal),
    geo: normalizeGeo(preview.geo, d.preview.geo),
  };

  d.screenshots.dir = str(isObj(raw.screenshots) ? raw.screenshots.dir : null, null);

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

/** Return `recent` with `project` moved/added to the front. */
export function upsertRecent(recent: RecentProject[], project: RecentProject): RecentProject[] {
  return [project, ...recent.filter((r) => r.path !== project.path)].slice(0, MAX_RECENT);
}

export function forgetRecent(recent: RecentProject[], path: string): RecentProject[] {
  return recent.filter((r) => r.path !== path);
}
