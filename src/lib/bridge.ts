/**
 * The only module that talks to the Rust backend.
 *
 * Outside Tauri (plain browser: `npm run dev:web`, Playwright) a mock backend is
 * used so the UI can be exercised end-to-end without a native shell.
 */
import type { ShellChoice } from "../state/settings";

export type SessionKind = "shell" | "server";

export type VisualKind = "baseline" | "current" | "diff";

export interface SessionInfo {
  id: string;
  kind: SessionKind;
  label: string;
  cwd: string;
  pid: number | null;
  alive: boolean;
}

export type GithubOutcome = { kind: "cloned" | "updated" | "upToDate" } | { kind: "skipped" | "failed"; message: string };
export interface GithubSummary {
  cloned: number;
  updated: number;
  upToDate: number;
  skipped: number;
  failed: number;
}
export type GithubEvent =
  | { type: "listed"; total: number }
  | { type: "repo"; name: string; index: number; total: number; outcome: GithubOutcome }
  | { type: "done"; summary: GithubSummary }
  | { type: "error"; message: string };

export type PtyEvent =
  | { type: "data"; id: string; data: string }
  | { type: "exit"; id: string; code: number | null; signal: string | null; stopped: boolean }
  | { type: "url"; id: string; url: string; kind: "local" | "network" };

export interface AppInfo {
  version: string;
  os: string;
  arch: string;
  defaultShell: string;
}

export interface ShellOption {
  id: ShellChoice;
  label: string;
  available: boolean;
}

export interface DirInfo {
  path: string;
  name: string;
  hasPackageJson: boolean;
  packageManager: string | null;
  suggestedCommand: string | null;
  kind: "worker" | "node" | "unknown";
  needsInstall: boolean;
}

export interface PreviewConfig {
  insets: { top: number; right: number; bottom: number; left: number };
  touch: boolean;
  userAgent: string | null;
  platform: string | null;
  maxTouchPoints: number;
  devicePixelRatio: number;
  /** Simulated location; null/undefined = the page sees the real one. */
  geo?: { lat: number; lon: number; accuracy: number } | null;
}

export interface PreviewInfo {
  id: string;
  origin: string;
  path: string;
  targetOrigin: string;
}

export interface SpawnArgs {
  kind: SessionKind;
  cwd: string;
  command?: string;
  shell?: ShellChoice;
  label?: string;
  cols: number;
  rows: number;
}

export interface Backend {
  readonly isNative: boolean;
  appInfo(): Promise<AppInfo>;
  listShells(): Promise<ShellOption[]>;
  ptySpawn(args: SpawnArgs): Promise<SessionInfo>;
  ptyWrite(id: string, data: string, binary?: boolean): Promise<void>;
  ptyResize(id: string, cols: number, rows: number): Promise<void>;
  ptyStop(id: string): Promise<void>;
  ptyClose(id: string): Promise<void>;
  ptySnapshot(id: string): Promise<string>;
  ptyList(): Promise<SessionInfo[]>;
  probeUrl(url: string, timeoutMs?: number): Promise<boolean>;
  portInUse(port: number): Promise<boolean>;
  projectDescribe(path: string): Promise<DirInfo>;
  homeDir(): Promise<string | null>;
  settingsLoad(): Promise<{ value: unknown; recovered: boolean }>;
  settingsSave(value: unknown): Promise<void>;
  saveScreenshot(dir: string, fileName: string, dataBase64: string): Promise<string>;
  visualWrite(dir: string, project: string, kind: VisualKind, name: string, dataBase64: string): Promise<string>;
  visualRead(dir: string, project: string, kind: VisualKind, name: string): Promise<string | null>;
  previewOpen(url: string, config: PreviewConfig, allowExternal: boolean): Promise<PreviewInfo>;
  previewUpdate(id: string, config: PreviewConfig): Promise<void>;
  previewClose(id: string): Promise<void>;
  onPtyEvent(handler: (e: PtyEvent) => void): Promise<() => void>;
  githubSync(dir: string | null, owner: string | null): Promise<string>;
  onGithubEvent(handler: (e: GithubEvent) => void): Promise<() => void>;
  pickDirectory(title: string, defaultPath?: string): Promise<string | null>;
  revealInFolder(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let backendPromise: Promise<Backend> | null = null;

export function getBackend(): Promise<Backend> {
  backendPromise ??= isTauri ? createNativeBackend() : import("./mockBackend").then((m) => m.createMockBackend());
  return backendPromise;
}

async function createNativeBackend(): Promise<Backend> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const dialog = await import("@tauri-apps/plugin-dialog");
  const opener = await import("@tauri-apps/plugin-opener");

  return {
    isNative: true,
    appInfo: () => invoke("app_info"),
    listShells: () => invoke("list_shells"),
    ptySpawn: (args) => invoke("pty_spawn", { args }),
    ptyWrite: (id, data, binary) => invoke("pty_write", { id, data, binary: !!binary }),
    ptyResize: (id, cols, rows) => invoke("pty_resize", { id, cols, rows }),
    ptyStop: (id) => invoke("pty_stop", { id }),
    ptyClose: (id) => invoke("pty_close", { id }),
    ptySnapshot: (id) => invoke("pty_snapshot", { id }),
    ptyList: () => invoke("pty_list"),
    probeUrl: (url, timeoutMs) => invoke("probe_url", { url, timeoutMs }),
    portInUse: (port) => invoke("port_in_use", { port }),
    projectDescribe: (path) => invoke("project_describe", { path }),
    homeDir: () => invoke("home_dir"),
    settingsLoad: () => invoke("settings_load"),
    settingsSave: (value) => invoke("settings_save", { value }),
    saveScreenshot: (dir, fileName, dataBase64) => invoke("save_screenshot", { dir, fileName, dataBase64 }),
    visualWrite: (dir, project, kind, name, dataBase64) => invoke("visual_write", { dir, project, kind, name, dataBase64 }),
    visualRead: (dir, project, kind, name) => invoke("visual_read", { dir, project, kind, name }),
    previewOpen: (url, config, allowExternal) => invoke("preview_open", { url, config, allowExternal }),
    previewUpdate: (id, config) => invoke("preview_update", { id, config }),
    previewClose: (id) => invoke("preview_close", { id }),
    async onPtyEvent(handler) {
      return listen<PtyEvent>("devicedeck://pty", (e) => handler(e.payload));
    },
    githubSync: (dir, owner) => invoke("github_sync", { dir, owner }),
    async onGithubEvent(handler) {
      return listen<GithubEvent>("devicedeck://github", (e) => handler(e.payload));
    },
    async pickDirectory(title, defaultPath) {
      const r = await dialog.open({ directory: true, multiple: false, title, defaultPath });
      return typeof r === "string" ? r : null;
    },
    revealInFolder: (path) => opener.revealItemInDir(path),
    openExternal: (url) => opener.openUrl(url),
  };
}
