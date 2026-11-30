import { create } from "zustand";
import { getBackend, type AppInfo, type GithubEvent, type GithubOutcome, type GithubSummary, type PtyEvent, type SessionInfo, type ShellOption } from "../lib/bridge";
import { extractPort, pushHistory } from "../lib/command";
import { normalizeUserUrl, originOf } from "../lib/url";
import { captureFrame } from "../lib/previewBus";
import {
  clearTerminal,
  disposeTerminal,
  hasTerminal,
  lastSize,
  replayInto,
  setLinkHandler,
  setTerminalFontSize,
  writeToTerminal,
} from "../lib/terminals";
import { setLanguage, tr } from "../i18n/index";
import { DEFAULT_COMMAND, defaultSettings, forgetRecent, layoutOf, normalizeSettings, upsertRecent, type RecentProject, type Settings, type SlotSettings } from "./settings";
import { getDevice, makeCustomProfile } from "../devices/registry";
import { screenshotFilename } from "../devices/geometry";
import type { DeviceProfile } from "../devices/types";

export type ServerStatus = "idle" | "starting" | "running" | "stopping" | "exited" | "failed";
export type Connection = "idle" | "connecting" | "connected" | "unreachable";

export interface TermTab {
  id: string;
  kind: "shell" | "server";
  label: string;
  alive: boolean;
  exitCode: number | null;
}

export interface ServerState {
  status: ServerStatus;
  sessionId: string | null;
  command: string;
  exitCode: number | null;
  note: string | null;
}

export interface Toast {
  id: number;
  kind: "info" | "success" | "error";
  text: string;
  action?: { label: string; run: () => void };
}

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

interface AppState {
  hydrated: boolean;
  settings: Settings;
  info: AppInfo | null;
  shells: ShellOption[];
  homeDir: string | null;

  tabs: TermTab[];
  activeTab: string | null;
  server: ServerState;
  /** Contexts of other projects whose terminals and servers keep running in the background. */
  suspended: Record<string, SuspendedProject>;

  previewUrl: string | null;
  urlSource: "detected" | "manual" | null;
  /** Bumped whenever the user asks every frame to navigate to `previewUrl`. */
  navNonce: number;
  reloadNonce: number;
  frameUrl: string | null;
  frameNav: { canGoBack: boolean; canGoForward: boolean };
  loadingSlots: Record<string, boolean>;
  connection: Connection;
  coverBySlot: Record<string, boolean>;

  toasts: Toast[];
  confirmRequest: ConfirmRequest | null;
  settingsOpen: boolean;
  /** Only the device(s) on screen: no side panel, toolbar, address bar or captions. */
  focusMode: boolean;
  setFocusMode(on: boolean): void;
  github: GithubState;
  setGithubOpen(open: boolean): void;
  startGithubSync(): Promise<void>;

  init(): Promise<void>;
  update(mutator: (s: Settings) => void): void;
  toast(kind: Toast["kind"], text: string, action?: Toast["action"]): void;
  dismissToast(id: number): void;
  confirm(req: Omit<ConfirmRequest, "resolve">): Promise<boolean>;
  resolveConfirm(ok: boolean): void;
  setSettingsOpen(open: boolean): void;

  activeProject(): RecentProject | null;
  workingDir(): string | null;
  openProject(path: string): Promise<void>;
  chooseProject(): Promise<void>;
  chooseDefaultDir(): Promise<void>;
  forgetProject(path: string): void;
  setProjectCommand(command: string): void;
  setAutoStart(on: boolean): void;
  stopBackground(path: string): Promise<void>;
  projectStatus(path: string): ServerStatus | null;

  ensureShell(): Promise<void>;
  newShell(): Promise<void>;
  restartShell(id: string): Promise<void>;
  closeTab(id: string): Promise<void>;
  selectTab(id: string): void;
  clearActive(): void;
  runInShell(command: string): Promise<void>;

  startServer(commandOverride?: string): Promise<void>;
  stopServer(): Promise<void>;
  restartServer(): Promise<void>;

  setPreviewUrl(url: string, source: "detected" | "manual"): void;
  submitUrl(input: string): boolean;
  reloadAll(): void;
  setFrameInfo(slotId: string, info: { url?: string; canGoBack?: boolean; canGoForward?: boolean }): void;
  setLoading(slotId: string, loading: boolean): void;
  setCover(slotId: string, cover: boolean): void;

  slotProfile(index: number): DeviceProfile;
  takeScreenshots(): Promise<void>;
}

/** Everything tied to one project that must survive switching to another. */
export interface GithubState {
  open: boolean;
  running: boolean;
  dir: string | null;
  total: number;
  done: number;
  items: { name: string; outcome: GithubOutcome }[];
  summary: GithubSummary | null;
  error: string | null;
}

export interface SuspendedProject {
  tabs: TermTab[];
  activeTab: string | null;
  server: ServerState;
  previewUrl: string | null;
  urlSource: "detected" | "manual" | null;
  frameUrl: string | null;
  connection: Connection;
}

let toastCounter = 1;
let backendEvents: (() => void) | null = null;
let githubEvents: (() => void) | null = null;
let saveTimer: number | null = null;
let monitorTimer: number | null = null;
const startWatches = new Map<string, number>();

let initStarted = false;

export const useApp = create<AppState>((set, get) => {
  const backend = () => getBackend();

  const persist = () => {
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      void backend().then((b) => b.settingsSave(get().settings).catch((e) => get().toast("error", tr("toast.saveFailed", { error: String(e) }))));
    }, 350);
  };

  const patchTab = (id: string, patch: Partial<TermTab>) =>
    set((s) => {
      const owner = suspendedOwner(id);
      if (owner) {
        const sus = s.suspended[owner];
        return { suspended: { ...s.suspended, [owner]: { ...sus, tabs: sus.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) } } };
      }
      return { tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
    });

  const clearStartWatch = (sessionId?: string) => {
    for (const [id, t] of startWatches) {
      if (sessionId === undefined || id === sessionId) {
        window.clearInterval(t);
        startWatches.delete(id);
      }
    }
  };

  /** The server state of a session, whether its project is active or in the background. */
  const onGithub = (e: GithubEvent) => {
    set((s) => {
      const g = s.github;
      switch (e.type) {
        case "listed":
          return { github: { ...g, total: e.total } };
        case "repo":
          return { github: { ...g, total: e.total, done: e.index, items: [...g.items, { name: e.name, outcome: e.outcome }] } };
        case "done":
          return { github: { ...g, running: false, summary: e.summary } };
        case "error":
          return { github: { ...g, running: false, error: e.message } };
      }
    });
  };

  const offerInstall = (pm: string) =>
    get().toast("error", tr("toast.needsInstall", { pm }), { label: tr("toast.install", { pm }), run: () => void get().runInShell(`${pm} install`) });

  const serverOf = (sessionId: string): ServerState | null => {
    const s = get();
    if (s.server.sessionId === sessionId) return s.server;
    return Object.values(s.suspended).find((x) => x.server.sessionId === sessionId)?.server ?? null;
  };
  const updateServerBy = (sessionId: string, fn: (srv: ServerState) => ServerState) => {
    const s = get();
    if (s.server.sessionId === sessionId) return set({ server: fn(s.server) });
    for (const [path, sus] of Object.entries(s.suspended)) {
      if (sus.server.sessionId === sessionId) return set({ suspended: { ...s.suspended, [path]: { ...sus, server: fn(sus.server) } } });
    }
  };
  /** Path of the background project owning a session, if any. */
  const suspendedOwner = (sessionId: string): string | null => {
    for (const [path, sus] of Object.entries(get().suspended)) {
      if (sus.tabs.some((t) => t.id === sessionId)) return path;
    }
    return null;
  };

  /** After a URL is announced, wait until it really accepts connections. */
  const watchReachable = (sessionId: string, url: string) => {
    clearStartWatch(sessionId);
    let tries = 0;
    const timer = window.setInterval(async () => {
      if (serverOf(sessionId)?.status !== "starting") return clearStartWatch(sessionId);
      tries++;
      const ok = await (await backend()).probeUrl(url, 500);
      if (ok) {
        clearStartWatch(sessionId);
        updateServerBy(sessionId, (srv) => ({ ...srv, status: "running", note: null }));
        if (get().server.sessionId === sessionId) set({ connection: "connected" });
      } else if (tries > 75) {
        clearStartWatch(sessionId);
        updateServerBy(sessionId, (srv) => ({ ...srv, status: "running", note: tr("server.notAnswering", { url }) }));
      }
    }, 400);
    startWatches.set(sessionId, timer);
  };

  const onPty = (e: PtyEvent) => {
    const s = get();
    if (e.type === "data") {
      writeToTerminal(e.id, e.data);
      return;
    }
    if (e.type === "url") {
      if (e.kind !== "local") return;
      const owner = suspendedOwner(e.id);
      if (owner) {
        // A background project announced its URL: remember it for when it is reopened.
        set((st) => ({ suspended: { ...st.suspended, [owner]: { ...st.suspended[owner], previewUrl: e.url, urlSource: "detected" } } }));
        if (serverOf(e.id)?.status === "starting") watchReachable(e.id, e.url);
        return;
      }
      const isServer = s.server.sessionId === e.id;
      const changed = s.previewUrl !== e.url;
      s.setPreviewUrl(e.url, "detected");
      if (changed && originOf(s.previewUrl ?? "") !== originOf(e.url)) s.toast("info", tr("toast.previewConnected", { url: e.url }));
      if (isServer && s.server.status === "starting") watchReachable(e.id, e.url);
      return;
    }
    // exit
    patchTab(e.id, { alive: false, exitCode: e.code });
    if (serverOf(e.id)) {
      clearStartWatch(e.id);
      const background = suspendedOwner(e.id) !== null;
      if (e.stopped) {
        updateServerBy(e.id, (srv) => ({ ...srv, status: "idle", exitCode: e.code, note: null }));
      } else if (e.code === 0) {
        updateServerBy(e.id, (srv) => ({ ...srv, status: "idle", exitCode: 0, note: tr("server.finished") }));
      } else {
        updateServerBy(e.id, (srv) => ({ ...srv, status: "exited", exitCode: e.code, note: e.signal ? tr("server.terminated", { signal: e.signal }) : null }));
        s.toast("error", tr(background ? "toast.bgServerExited" : "toast.serverExited", { code: e.code ?? "?" }));
      }
    }
  };

  const spawnShell = async (cwd: string): Promise<SessionInfo> => {
    const b = await backend();
    const label = get().tabs.filter((t) => t.kind === "shell").length === 0 ? "Shell" : `Shell ${get().tabs.filter((t) => t.kind === "shell").length + 1}`;
    const info = await b.ptySpawn({ kind: "shell", cwd, shell: get().settings.terminal.shell, label, cols: lastSize.cols, rows: lastSize.rows });
    set((st) => ({ tabs: [...st.tabs, { id: info.id, kind: "shell", label: info.label, alive: true, exitCode: null }], activeTab: info.id }));
    return info;
  };

  return {
    hydrated: false,
    settings: defaultSettings(),
    info: null,
    shells: [],
    homeDir: null,
    tabs: [],
    activeTab: null,
    suspended: {},
  server: { status: "idle", sessionId: null, command: DEFAULT_COMMAND, exitCode: null, note: null },
    previewUrl: null,
    urlSource: null,
    navNonce: 0,
    reloadNonce: 0,
    frameUrl: null,
    frameNav: { canGoBack: false, canGoForward: false },
    loadingSlots: {},
    connection: "idle",
    coverBySlot: {},
    toasts: [],
    confirmRequest: null,
    settingsOpen: false,
    focusMode: false,
    setFocusMode(on) {
      set({ focusMode: on });
    },
    github: { open: false, running: false, dir: null, total: 0, done: 0, items: [], summary: null, error: null },

    async init() {
      if (initStarted) return;
      initStarted = true;
      const b = await backend();
      const [loaded, info, shells, home] = await Promise.all([b.settingsLoad(), b.appInfo(), b.listShells(), b.homeDir()]);
      const settings = normalizeSettings(loaded.value);
      setLanguage(settings.language);
      set({ settings, info, shells, homeDir: home, hydrated: true });
      if (loaded.recovered) get().toast("info", tr("toast.settingsReset"));
      setTerminalFontSize(settings.terminal.fontSize);
      setLinkHandler((url) => {
        const n = normalizeUserUrl(url);
        if (n && /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(new URL(n).hostname)) get().setPreviewUrl(n, "manual");
      });
      githubEvents?.();
      githubEvents = await b.onGithubEvent(onGithub);
      backendEvents?.();
      backendEvents = await b.onPtyEvent(onPty);

      // Re-attach to sessions that outlived a UI reload.
      const existing = await b.ptyList();
      if (existing.length) {
        const tabs: TermTab[] = [];
        for (const i of existing) {
          tabs.push({ id: i.id, kind: i.kind, label: i.label, alive: i.alive, exitCode: null });
          if (!hasTerminal(i.id)) replayInto(i.id, await b.ptySnapshot(i.id));
        }
        const server = existing.find((i) => i.kind === "server" && i.alive);
        set({
          tabs,
          activeTab: tabs[0]?.id ?? null,
          ...(server ? { server: { status: "running" as const, sessionId: server.id, command: get().activeProject()?.command ?? DEFAULT_COMMAND, exitCode: null, note: null } } : {}),
        });
      }
      const project = get().activeProject();
      if (project) set((st) => ({ server: { ...st.server, command: project.command } }));
      await get().ensureShell();
      if (project?.autoStart && !get().server.sessionId) void get().startServer();

      if (monitorTimer) window.clearInterval(monitorTimer);
      monitorTimer = window.setInterval(async () => {
        const url = get().previewUrl;
        if (!url) return;
        const ok = await (await backend()).probeUrl(url, 600).catch(() => false);
        set((st) => (st.previewUrl === url ? { connection: ok ? "connected" : "unreachable" } : {}));
      }, 2000);
    },

    update(mutator) {
      const next = structuredClone(get().settings);
      mutator(next);
      // The device layout is remembered per project.
      const active = next.projects.recent.find((r) => r.path === next.projects.activePath);
      if (active) active.layout = layoutOf(next);
      if (next.language !== get().settings.language) setLanguage(next.language);
      set({ settings: next });
      persist();
    },

    toast(kind, text, action) {
      const id = toastCounter++;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text, action }] }));
      window.setTimeout(() => get().dismissToast(id), kind === "error" ? 9000 : 5000);
    },
    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },
    confirm(req) {
      return new Promise<boolean>((resolve) => set({ confirmRequest: { ...req, resolve } }));
    },
    resolveConfirm(ok) {
      const r = get().confirmRequest;
      set({ confirmRequest: null });
      r?.resolve(ok);
    },
    setGithubOpen(open) {
      set((s) => ({ github: { ...s.github, open } }));
    },
    async startGithubSync() {
      if (get().github.running) return;
      const { dir, owner } = get().settings.github;
      set((s) => ({ github: { ...s.github, running: true, total: 0, done: 0, items: [], summary: null, error: null } }));
      try {
        const resolved = await (await backend()).githubSync(dir, owner.trim() || null);
        set((s) => ({ github: { ...s.github, dir: resolved } }));
        if (!dir) get().update((st) => void (st.github.dir = resolved));
      } catch (e) {
        set((s) => ({ github: { ...s.github, running: false, error: String(e) } }));
      }
    },
    setSettingsOpen(open) {
      set({ settingsOpen: open });
    },

    activeProject() {
      const { projects } = get().settings;
      return projects.recent.find((p) => p.path === projects.activePath) ?? null;
    },
    workingDir() {
      const s = get();
      return s.activeProject()?.path ?? s.settings.projects.defaultDir ?? s.homeDir;
    },

    async openProject(path) {
      const s = get();
      const b = await backend();
      let dir;
      try {
        dir = await b.projectDescribe(path);
      } catch (e) {
        s.toast("error", String(e));
        set((st) => ({ settings: { ...st.settings, projects: { ...st.settings.projects, recent: forgetRecent(st.settings.projects.recent, path) } } }));
        persist();
        return;
      }
      const current = s.activeProject();
      if (current?.path === dir.path && s.tabs.some((t) => t.kind === "shell" && t.alive)) return;

      // Park the current project: its terminals and server keep running in the background.
      if (current && (get().tabs.length > 0 || get().server.sessionId)) {
        const cur = get();
        set((st) => ({
          suspended: {
            ...st.suspended,
            [current.path]: {
              tabs: cur.tabs,
              activeTab: cur.activeTab,
              server: cur.server,
              previewUrl: cur.previewUrl,
              urlSource: cur.urlSource,
              frameUrl: cur.frameUrl,
              connection: cur.connection,
            },
          },
        }));
      }

      const known = s.settings.projects.recent.find((p) => p.path === dir.path);
      const project: RecentProject = {
        ...(known ?? {}),
        path: dir.path,
        name: dir.name,
        command: known?.command ?? dir.suggestedCommand ?? DEFAULT_COMMAND,
        lastOpened: Date.now(),
      };
      get().update((st) => {
        st.projects.recent = upsertRecent(st.projects.recent, project);
        st.projects.activePath = project.path;
        // Restore the saved layout of this project.
        if (project.layout) {
          st.devices = structuredClone(project.layout.devices);
          Object.assign(st.preview, structuredClone(project.layout.preview));
        }
      });

      const back = get().suspended[project.path];
      if (back) {
        set((st) => {
          const { [project.path]: _gone, ...rest } = st.suspended;
          return { suspended: rest, tabs: back.tabs, activeTab: back.activeTab, server: back.server, previewUrl: back.previewUrl, urlSource: back.urlSource, frameUrl: back.frameUrl, connection: back.connection };
        });
        if (back.server.status === "starting" && back.previewUrl && back.server.sessionId) watchReachable(back.server.sessionId, back.previewUrl);
        if (back.server.status === "running" && back.previewUrl) set((st) => ({ navNonce: st.navNonce + 1 }));
        return;
      }

      set({
        tabs: [],
        activeTab: null,
        previewUrl: null,
        urlSource: null,
        frameUrl: null,
        connection: "idle",
        server: { status: "idle", sessionId: null, command: project.command, exitCode: null, note: null },
      });
      try {
        await spawnShell(project.path);
      } catch (e) {
        get().toast("error", tr("toast.shellFailed", { error: String(e) }));
      }
      const first = !known;
      if (first && dir.kind !== "unknown" && project.command) {
        get().toast("info", tr(dir.kind === "worker" ? "toast.detectedWorker" : "toast.detectedNode", { command: project.command }));
        if (dir.needsInstall) offerInstall(dir.packageManager ?? "npm");
        else void get().startServer();
      } else if (project.autoStart) void get().startServer();
    },
    setAutoStart(on) {
      get().update((st) => {
        const p = st.projects.recent.find((r) => r.path === st.projects.activePath);
        if (p) p.autoStart = on || undefined;
      });
    },
    projectStatus(path) {
      const s = get();
      if (s.settings.projects.activePath === path) return s.server.sessionId ? s.server.status : null;
      return s.suspended[path]?.server.sessionId ? s.suspended[path].server.status : null;
    },
    async stopBackground(path) {
      const sus = get().suspended[path];
      if (!sus) return;
      const b = await backend();
      for (const t of sus.tabs) {
        await b.ptyClose(t.id).catch(() => {});
        disposeTerminal(t.id);
      }
      set((st) => {
        const { [path]: _gone, ...rest } = st.suspended;
        return { suspended: rest };
      });
    },
    async chooseProject() {
      const b = await backend();
      const dir = await b.pickDirectory("Open project folder", get().settings.projects.defaultDir ?? get().settings.github.dir ?? get().homeDir ?? undefined);
      if (dir) await get().openProject(dir);
    },
    async chooseDefaultDir() {
      const b = await backend();
      const dir = await b.pickDirectory("Default working directory", get().settings.projects.defaultDir ?? get().homeDir ?? undefined);
      if (dir) get().update((s) => void (s.projects.defaultDir = dir));
    },
    forgetProject(path) {
      void get().stopBackground(path);
      get().update((s) => {
        s.projects.recent = forgetRecent(s.projects.recent, path);
        if (s.projects.activePath === path) s.projects.activePath = null;
      });
    },
    setProjectCommand(command) {
      set((s) => ({ server: { ...s.server, command } }));
      const p = get().activeProject();
      if (p) get().update((s) => void (s.projects.recent.find((r) => r.path === p.path)!.command = command));
    },

    async ensureShell() {
      const s = get();
      if (s.tabs.some((t) => t.kind === "shell")) return;
      const cwd = s.workingDir();
      if (!cwd) return;
      try {
        await spawnShell(cwd);
      } catch (e) {
        s.toast("error", tr("toast.shellFailed", { error: String(e) }));
      }
    },
    async newShell() {
      const cwd = get().workingDir();
      if (!cwd) return;
      try {
        await spawnShell(cwd);
      } catch (e) {
        get().toast("error", tr("toast.shellFailed", { error: String(e) }));
      }
    },
    async restartShell(id) {
      const b = await backend();
      await b.ptyClose(id).catch(() => {});
      disposeTerminal(id);
      set((s) => ({ tabs: s.tabs.filter((t) => t.id !== id) }));
      await get().newShell();
    },
    async closeTab(id) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return;
      if (tab.kind === "shell" && get().tabs.filter((t) => t.kind === "shell").length === 1 && tab.alive) {
        return get().restartShell(id);
      }
      if (tab.kind === "server" && get().server.sessionId === id && ["starting", "running"].includes(get().server.status)) {
        await get().stopServer();
      }
      const b = await backend();
      await b.ptyClose(id).catch(() => {});
      disposeTerminal(id);
      set((s) => {
        const tabs = s.tabs.filter((t) => t.id !== id);
        return {
          tabs,
          activeTab: s.activeTab === id ? (tabs[tabs.length - 1]?.id ?? null) : s.activeTab,
          server: s.server.sessionId === id ? { ...s.server, sessionId: null } : s.server,
        };
      });
    },
    selectTab(id) {
      set({ activeTab: id });
    },
    clearActive() {
      const id = get().activeTab;
      if (id) clearTerminal(id);
    },
    async runInShell(command) {
      const s = get();
      const shell = s.tabs.find((t) => t.id === s.activeTab && t.kind === "shell" && t.alive) ?? s.tabs.find((t) => t.kind === "shell" && t.alive);
      if (!shell) return s.toast("error", tr("toast.noShell"));
      const b = await backend();
      get().update((st) => void (st.terminal.history = pushHistory(st.terminal.history, command)));
      set({ activeTab: shell.id });
      // Bracketed paste is not needed: a single line followed by Enter.
      await b.ptyWrite(shell.id, command + "\r");
    },

    async startServer(commandOverride) {
      const s = get();
      if (["starting", "running", "stopping"].includes(s.server.status)) return;
      const command = (commandOverride ?? s.server.command).trim();
      if (!command) return s.toast("error", tr("toast.noCommand"));
      const cwd = s.workingDir();
      if (!cwd) return s.toast("error", tr("toast.noProject"));
      const b = await backend();

      if (/^(npm|pnpm|yarn|bun|npx|bunx)\b/.test(command) || /\bwrangler\b/.test(command)) {
        const d = await b.projectDescribe(cwd).catch(() => null);
        if (d && !d.hasPackageJson && !/^(npx|bunx)\b/.test(command)) {
          return s.toast("error", tr("toast.noPackage", { cwd }));
        }
        if (d?.needsInstall) return offerInstall(d.packageManager ?? "npm");
      }

      const port = extractPort(command);
      if (port && (await b.portInUse(port))) {
        const ok = await s.confirm({
          title: tr("dlg.portTitle", { port }),
          body: tr("dlg.portBody"),
          confirmLabel: tr("dlg.portOk"),
        });
        if (!ok) return;
      }

      // Drop the previous server tab so output is not mixed.
      const old = get().tabs.find((t) => t.kind === "server");
      if (old) {
        await b.ptyClose(old.id).catch(() => {});
        disposeTerminal(old.id);
        set((st) => ({ tabs: st.tabs.filter((t) => t.id !== old.id) }));
      }

      set({ server: { status: "starting", sessionId: null, command, exitCode: null, note: null } });
      try {
        const info = await b.ptySpawn({ kind: "server", cwd, command, shell: s.settings.terminal.shell, label: "Server", cols: lastSize.cols, rows: lastSize.rows });
        set((st) => ({
          tabs: [...st.tabs, { id: info.id, kind: "server", label: "Server", alive: true, exitCode: null }],
          activeTab: info.id,
          server: { ...st.server, sessionId: info.id },
        }));
        get().update((st) => {
          st.terminal.serverHistory = pushHistory(st.terminal.serverHistory, command, 30);
          const p = st.projects.recent.find((r) => r.path === st.projects.activePath);
          if (p) p.command = command;
        });
        // No URL after a while is not a failure: not every server prints one.
        window.setTimeout(() => {
          const cur = get().server;
          if (cur.sessionId === info.id && cur.status === "starting") {
            clearStartWatch(info.id);
            set((st) => ({ server: { ...st.server, status: "running", note: tr("server.noUrl") } }));
          }
        }, 7000);
      } catch (e) {
        set((st) => ({ server: { ...st.server, status: "failed", note: String(e) } }));
        get().toast("error", tr("toast.startFailed", { error: String(e) }));
      }
    },
    async stopServer() {
      const { server } = get();
      if (!server.sessionId || !["starting", "running"].includes(server.status)) return;
      const id = server.sessionId;
      clearStartWatch(id);
      set((s) => ({ server: { ...s.server, status: "stopping" } }));
      try {
        await (await backend()).ptyStop(id);
      } catch (e) {
        get().toast("error", tr("toast.stopFailed", { error: String(e) }));
      }
      // The exit event normally settles the state; make sure it does not hang.
      if (get().server.status === "stopping") set((s) => ({ server: { ...s.server, status: "idle", note: null } }));
    },
    async restartServer() {
      const command = get().server.command;
      await get().stopServer();
      await get().startServer(command);
    },

    setPreviewUrl(url, source) {
      const prev = get().previewUrl;
      set((s) => ({
        previewUrl: url,
        urlSource: source,
        navNonce: source === "manual" || originOf(prev ?? "") !== originOf(url) ? s.navNonce + 1 : s.navNonce,
      }));
    },
    submitUrl(input) {
      const url = normalizeUserUrl(input);
      if (!url) {
        get().toast("error", tr("toast.badUrl"));
        return false;
      }
      get().setPreviewUrl(url, "manual");
      return true;
    },
    reloadAll() {
      set((s) => ({ reloadNonce: s.reloadNonce + 1 }));
    },
    setFrameInfo(slotId, info) {
      // The address bar follows the first visible slot.
      if (slotId !== "slot-0") return;
      set((s) => ({
        frameUrl: info.url ?? s.frameUrl,
        frameNav: { canGoBack: info.canGoBack ?? s.frameNav.canGoBack, canGoForward: info.canGoForward ?? s.frameNav.canGoForward },
      }));
    },
    setLoading(slotId, loading) {
      set((s) => (s.loadingSlots[slotId] === loading ? {} : { loadingSlots: { ...s.loadingSlots, [slotId]: loading } }));
    },
    setCover(slotId, cover) {
      set((s) => (s.coverBySlot[slotId] === cover ? {} : { coverBySlot: { ...s.coverBySlot, [slotId]: cover } }));
    },

    slotProfile(index) {
      const slot: SlotSettings = get().settings.devices.slots[index];
      return slot.deviceId === "custom" && slot.custom ? makeCustomProfile(slot.custom) : getDevice(slot.deviceId);
    },

    async takeScreenshots() {
      const s = get();
      if (s.settings.preview.mode !== "proxy") return s.toast("error", tr("toast.shotProxy"));
      if (!s.previewUrl) return s.toast("error", tr("toast.shotNothing"));
      const b = await backend();
      let dir = s.settings.screenshots.dir;
      if (!dir) {
        dir = await b.pickDirectory("Choose a folder for screenshots", s.homeDir ?? undefined);
        if (!dir) return;
        get().update((st) => void (st.screenshots.dir = dir));
      }
      const project = s.activeProject()?.name ?? "Preview";
      const count = s.settings.devices.count;
      const now = new Date();
      const saved: string[] = [];
      try {
        for (let i = 0; i < count; i++) {
          const profile = get().slotProfile(i);
          const slot = get().settings.devices.slots[i];
          const shot = await captureFrame(`slot-${i}`, profile.display.dpr);
          const suffix = slot.orientation === "landscape" ? "_landscape" : "";
          const name = screenshotFilename(project, profile, now, suffix);
          saved.push(await b.saveScreenshot(dir!, name, shot.dataUrl));
        }
      } catch (e) {
        get().toast("error", tr("toast.shotFailed", { error: e instanceof Error ? e.message : String(e) }));
        if (!saved.length) return;
      }
      const first = saved[0];
      get().toast("success", saved.length === 1 ? tr("toast.shotSaved", { name: first.split(/[\\/]/).pop() ?? "" }) : tr("toast.shotSavedN", { n: saved.length }), {
        label: s.info?.os === "macos" ? tr("toast.showFinder") : tr("toast.showFolder"),
        run: () => void b.revealInFolder(first),
      });
    },
  };
});
