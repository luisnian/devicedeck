/**
 * In-browser stand-in for the Rust backend (used by `npm run dev:web` and the
 * Playwright suite). It simulates sessions and a dev server; it never executes
 * real commands.
 *
 * Query parameters:
 *   mock=1                      (implied outside Tauri)
 *   devUrl=http://127.0.0.1:4173   URL the fake `npm run dev` announces
 *   proxy=http://127.0.0.1:5555    origin returned by previewOpen (a real proxy)
 */
import type { Backend, GithubEvent, PreviewConfig, PtyEvent, SessionInfo, SpawnArgs } from "./bridge";

const enc = new TextEncoder();
const b64 = (s: string) => {
  let bin = "";
  for (const b of enc.encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
};

export function createMockBackend(): Backend {
  const q = new URLSearchParams(location.search);
  const devUrl = q.get("devUrl") ?? "http://127.0.0.1:4173/";
  const proxyOrigin = q.get("proxy");
  const listeners = new Set<(e: PtyEvent) => void>();
  const ghListeners = new Set<(e: GithubEvent) => void>();
  const emit = (e: PtyEvent) => listeners.forEach((l) => l(e));
  const sessions = new Map<string, SessionInfo & { buffer: string; line: string; stopped: boolean }>();
  const snapshots = new Map<string, string>();
  let counter = 1;
  let previewCounter = 1;
  const printed: string[] = [];
  const w = window as unknown as { __PDI_MOCK_LOG__?: string[] };
  w.__PDI_MOCK_LOG__ = printed;

  const print = (id: string, text: string) => {
    snapshots.set(id, (snapshots.get(id) ?? "") + text);
    emit({ type: "data", id, data: b64(text) });
  };
  const banner = (id: string) => {
    print(id, "\r\n\x1b[32m\x1b[1mVITE\x1b[22m v6.0.0\x1b[39m  ready in \x1b[1m320\x1b[22m ms\r\n\r\n");
    print(id, `  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36m${devUrl}\x1b[39m\r\n`);
    emit({ type: "url", id, url: devUrl, kind: "local" });
  };
  const prompt = (id: string) => print(id, "\x1b[36m~/project\x1b[0m $ ");
  const exit = (id: string, code: number | null, stopped: boolean) => {
    const s = sessions.get(id);
    if (!s || !s.alive) return;
    s.alive = false;
    emit({ type: "exit", id, code, signal: null, stopped });
  };

  const run = (id: string, cmd: string) => {
    const s = sessions.get(id)!;
    printed.push(`${s.kind}:${cmd}`);
    if (/^(npm|pnpm|yarn|bun)( run)? (dev|start)|^vite|^next dev/.test(cmd)) {
      banner(id);
      return;
    }
    if (cmd.startsWith("echo ")) print(id, `${cmd.slice(5)}\r\n`);
    else if (cmd === "exit") return exit(id, 0, false);
    else if (cmd) print(id, `mock-shell: ${cmd}: command not found\r\n`);
    prompt(id);
  };

  return {
    isNative: false,
    async appInfo() {
      return { version: "0.1.0-mock", os: "linux", arch: "x86_64", defaultShell: "/bin/zsh" };
    },
    async listShells() {
      return [
        { id: "default", label: "System default", available: true },
        { id: "zsh", label: "zsh", available: true },
        { id: "bash", label: "bash", available: true },
      ];
    },
    async ptySpawn(args: SpawnArgs) {
      const id = `m${counter++}`;
      const info: SessionInfo = { id, kind: args.kind, label: args.label ?? (args.kind === "server" ? "Server" : "Shell"), cwd: args.cwd, pid: 1000 + counter, alive: true };
      sessions.set(id, { ...info, buffer: "", line: "", stopped: false });
      setTimeout(() => {
        if (args.kind === "server") {
          printed.push(`server:${args.command}`);
          if (args.command?.includes("--fail")) {
            print(id, "error: boom\r\n");
            exit(id, 1, false);
          } else banner(id);
        } else {
          print(id, `Welcome to the mock shell\r\n`);
          prompt(id);
        }
      }, 30);
      return info;
    },
    async ptyWrite(id, data) {
      const s = sessions.get(id);
      if (!s?.alive) throw new Error("session has exited");
      for (const ch of data) {
        if (ch === "\r" || ch === "\n") {
          print(id, "\r\n");
          const cmd = s.line.trim();
          s.line = "";
          run(id, cmd);
        } else if (ch === "\x03") {
          print(id, "^C\r\n");
          s.line = "";
          if (s.kind === "server") exit(id, null, true);
          else prompt(id);
        } else if (ch === "\x7f") {
          if (s.line) {
            s.line = s.line.slice(0, -1);
            print(id, "\b \b");
          }
        } else {
          s.line += ch;
          print(id, ch);
        }
      }
    },
    async ptyResize() {},
    async ptyStop(id) {
      const s = sessions.get(id);
      if (!s) return;
      s.stopped = true;
      setTimeout(() => exit(id, null, true), 80);
    },
    async ptyClose(id) {
      exit(id, null, true);
      sessions.delete(id);
    },
    async ptySnapshot(id) {
      return b64(snapshots.get(id) ?? "");
    },
    async ptyList() {
      return [...sessions.values()].map(({ buffer: _b, line: _l, stopped: _s, ...i }) => i);
    },
    async probeUrl(url) {
      if (q.get("unreachable") === "1") return false;
      try {
        await fetch(url, { mode: "no-cors" });
        return true;
      } catch {
        return false;
      }
    },
    async portInUse(port) {
      return q.get("busyPort") === String(port);
    },
    async projectDescribe(path) {
      if (path.includes("missing")) throw new Error(`cannot open \`${path}\`: No such file or directory`);
      const name = path.split("/").filter(Boolean).pop() ?? path;
      if (path.includes("worker")) return { path, name, hasPackageJson: true, packageManager: "npm", suggestedCommand: "npx wrangler dev", kind: "worker", needsInstall: path.includes("noinstall") };
      return { path, name, hasPackageJson: true, packageManager: "npm", suggestedCommand: "npm run dev", kind: path.includes("node-app") ? "node" : "unknown", needsInstall: false };
    },
    async homeDir() {
      return "/home/mock";
    },
    async settingsLoad() {
      const raw = localStorage.getItem("dd-mock-settings");
      // e2e tests start with the first-run notice accepted unless ?firstRun=1
      let value = raw ? JSON.parse(raw) : null;
      if (!q.get("firstRun")) value = { ...(value ?? {}), terminalNoticeAccepted: value?.terminalNoticeAccepted ?? true };
      return { value, recovered: false };
    },
    async settingsSave(value) {
      localStorage.setItem("dd-mock-settings", JSON.stringify(value));
    },
    async saveScreenshot(dir, fileName, dataBase64) {
      const store = ((window as unknown as { __PDI_SHOTS__?: unknown[] }).__PDI_SHOTS__ ??= []);
      store.push({ dir, fileName, bytes: dataBase64.length });
      return `${dir}/${fileName}`;
    },
    async visualWrite(dir, project, kind, name, dataBase64) {
      const w = window as unknown as { __DD_VISUAL__?: Record<string, string> };
      (w.__DD_VISUAL__ ??= {})[`${dir}|${project}|${kind}|${name}`] = dataBase64.replace(/^data:image\/png;base64,/, "");
      return `${dir}/${project}/visual/${kind}/${name}.png`;
    },
    async visualRead(dir, project, kind, name) {
      const w = window as unknown as { __DD_VISUAL__?: Record<string, string> };
      return w.__DD_VISUAL__?.[`${dir}|${project}|${kind}|${name}`] ?? null;
    },
    async previewOpen(url, _config: PreviewConfig) {
      const u = new URL(url);
      return {
        id: `mp${previewCounter++}`,
        origin: proxyOrigin ?? u.origin,
        path: u.pathname + u.search + u.hash,
        targetOrigin: u.origin,
      };
    },
    async previewUpdate() {},
    async previewClose() {},
    async githubSync(dir, owner) {
      if (q.get("ghFail")) {
        window.setTimeout(() => ghListeners.forEach((l) => l({ type: "error", message: "The GitHub CLI (gh) is not installed." })), 50);
        return dir ?? "/home/mock/Downloads/github";
      }
      const names = ["raw-studio", "pano-studio", "devicedeck-app", "modobulb", "old-notes"];
      window.setTimeout(() => {
        ghListeners.forEach((l) => l({ type: "listed", total: names.length }));
        names.forEach((name, i) =>
          window.setTimeout(() => {
            const outcome = i === 0 ? { kind: "cloned" as const } : i === 1 ? { kind: "updated" as const } : i === 4 ? { kind: "failed" as const, message: `diverged (${owner ?? "me"})` } : { kind: "upToDate" as const };
            ghListeners.forEach((l) => l({ type: "repo", name, index: i + 1, total: names.length, outcome }));
            if (i === names.length - 1) ghListeners.forEach((l) => l({ type: "done", summary: { cloned: 1, updated: 1, upToDate: 2, skipped: 0, failed: 1 } }));
          }, 120 * (i + 1)),
        );
      }, 50);
      return dir ?? "/home/mock/Downloads/github";
    },
    async onGithubEvent(handler) {
      ghListeners.add(handler);
      return () => ghListeners.delete(handler);
    },
    async onPtyEvent(handler) {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    async pickDirectory(_t, def) {
      return q.get("pickDir") ?? def ?? "/home/mock/Shots";
    },
    async revealInFolder() {},
    async openExternal(url) {
      (w as unknown as { __PDI_OPENED__?: string[] }).__PDI_OPENED__ = [...((w as unknown as { __PDI_OPENED__?: string[] }).__PDI_OPENED__ ?? []), url];
    },
  };
}
