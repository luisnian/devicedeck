# Architecture

```
React UI (src/)  ──typed invoke──▶  Rust (src-tauri/src)
 Zustand store                       commands.rs   typed commands only
 xterm.js terminals                  pty.rs        portable-pty sessions, stop escalation
 DeviceFrame / PreviewFrame          url_detect.rs ANSI-stripped, line-buffered URL detection
        │ iframe                     proxy.rs      per-frame loopback preview proxy
        ▼                            store.rs      atomic settings JSON, corrupt-file recovery
 127.0.0.1:<ephemeral> proxy ──▶ dev server   fsops.rs / port.rs / shell.rs
   injects agent.js
```

## Terminal and processes
- One PTY per session (`shell` or `server`); lifecycles are separate, so closing a shell never kills the server.
- Output is streamed as events on `devicedeck://pty` (base64) with a 256 KB scrollback ring for UI reloads.
- **Stop escalation**: Ctrl+C → (shells also Ctrl+D) → SIGHUP+SIGTERM to the session’s process group and the PTY foreground group → SIGKILL. Windows: `taskkill /PID /T /F`. Our own process group is never signalled; unrelated processes are untouched.
- All sessions are killed on app exit and on SIGINT/SIGTERM.

## Preview
Native child webviews cannot be framed, scaled with an unchanged CSS viewport, or given safe-area/UA/touch control. Instead each device slot is a sandboxed `<iframe>` loading a **local proxy** that forwards to the dev server and:
- injects `/__devicedeck__/agent.js` and a config block into HTML;
- rewrites `env(safe-area-inset-*)` to CSS variables the agent sets from the active device/orientation;
- sets per-device User-Agent and strips frame-blocking headers/CSP `frame-ancestors`;
- tunnels WebSockets (HMR) and makes redirects relative.

The agent (`agent/agent.ts`) overrides `navigator` identity, emulates touch from mouse, reports navigation, handles reload/back/forward and renders screenshots (`html-to-image`). Messages are tagged `__devicedeck:1` and validated by `event.source` and `event.origin`.
HTTP and HTTPS upstreams are supported: the proxy opens TLS itself (rustls). Loopback/private targets accept self-signed certificates; public targets are verified against webpki roots. For HTTPS targets it also strips `Secure`/`Domain` from `Set-Cookie`, drops HSTS, and rewrites absolute links to the real origin to the proxy origin.
The agent also simulates `navigator.geolocation` (and the geolocation permission query) from the config the host sends.
**Direct mode** loads the URL as-is (also HTTPS) without these features.

## Geometry
`devices/geometry.ts` lays frames out in portrait coordinates and rotates for landscape. Bezel width derives from physical mm dimensions. Hardware parts rotate; software overlays (status bar, home indicator) do not. Scaling is a CSS `transform` on the frame, so the page viewport stays exact.

## State
Zustand store (`state/app.ts`); settings schema v1 (`state/settings.ts`) normalised on load and saved debounced via the backend.

## Contextos de proyecto (`suspended`)

`state/app.ts` guarda el proyecto activo en `tabs/server/previewUrl/...` y los demás en `suspended[path]` (`SuspendedProject`). `openProject` aparca el contexto actual, restaura el del destino si existe (o crea shell nueva y, con `autoStart`, arranca el servidor). Los eventos PTY se enrutan por id de sesión (`serverOf`, `updateServerBy`, `suspendedOwner`), de modo que un servidor en segundo plano sigue actualizando su estado y su URL. El layout por proyecto (`RecentProject.layout`, `layoutOf`) se escribe en cada `update()`.

## i18n

`src/i18n/{en,es}.ts` + `index.ts`: `tr()` (fuera de React) y `useT()` (hook). La clave `Key` se deriva del diccionario inglés y `es` es `Record<Key,string>`, por lo que una clave que falte rompe `tsc`. Ajuste `language: auto|en|es` (auto = `navigator.language`).

## GitHub sync (`src-tauri/src/github.rs`)

Sin shell: `gh repo list --json name,url` y `git clone` / `git -C <repo> pull --ff-only` con argumentos fijos y `credential.helper=!gh auth git-credential` (los repos privados usan la sesión de `gh`). Los nombres de repo deben ser `[A-Za-z0-9._-]` y no empezar por `.`. El comando `github_sync` devuelve la carpeta al instante y emite eventos `devicedeck://github` (`listed`, `repo`, `done`, `error`); solo una sincronización a la vez.
