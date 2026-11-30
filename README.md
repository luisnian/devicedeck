# PDI Device Lab

Native desktop app (macOS and Windows) to preview **local web apps inside realistic Apple device frames**, with a real terminal and dev-server manager beside it. Independent of any other project. No accounts, analytics, telemetry or network calls of its own.

Stack: Tauri 2 · Rust · React · TypeScript · Vite · xterm.js · Zustand · Playwright.

## What it does

- **Left (≈35 %) terminal, right (≈65 %) workspace**, draggable divider (remembered; keyboard ←/→; double-click resets).
- **Real PTY terminal** (login shell; PowerShell/cmd on Windows): ANSI colour, Ctrl+C/D, resize, scrollback, history, multiple tabs.
- **Dev server manager**: Start / Stop / Restart, status never says “running” before the process exists and the URL answers, exit codes, port-in-use warning, no orphaned processes on quit.
- **URL auto-detection** from output (`Local:`, `Network:`, `localhost`, `127.0.0.1`, Vite, Next…). No hard-coded port. Manual URL also works.
- **Devices**: iPhone 12, iPhone 18 Pro, iPhone 18 Pro Max, iPad mini, iPad Pro 11″, iPad Pro 13″, MacBook Pro 16″ + custom (concept) profiles. Each shows a *Verified* or *Concept* badge and its sources.
- **CSS frames** (notch / Dynamic Island, buttons, bezel, status bar, home indicator), portrait/landscape, zoom Fit/50/75/100/125/custom. Zoom never changes the CSS viewport.
- **Safe-area simulation**: `env(safe-area-inset-*)` and `viewport-fit=cover`; overlay distinguishes frame, viewport and safe area.
- **Comparison mode**: 1–3 devices, shared server/URL, independent orientation and zoom, synchronized reload.
- **Screenshots**: PNG of the viewport only, to a chosen folder, `Project_Device_Date_Time.png`; one per device in comparison mode.
- **MacBook Pro 16″** with notch and base: full-screen or a **resizable macOS window** (drag the title bar/edges, presets 1440×900, 1280×800…) to see a desktop app at real window sizes before compiling.
- **Simulated geolocation** (pin button): preset places or custom lat/lon reach `navigator.geolocation` with no permission prompt.
- **HTTPS** previews through the proxy (self-signed local certs accepted; public hosts verified).
- Touch emulation, per-device User-Agent, back/forward/reload, loading bar, connection-error screen, recent projects, remembered settings.

## Run it

```bash
npm install
npm run tauri dev        # desktop app
npm run dev:web          # UI only in a browser with a simulated backend
```

Requirements: Node 20+, Rust stable, and the Tauri 2 platform prerequisites (Xcode CLT on macOS; WebView2 + MSVC build tools on Windows; webkit2gtk on Linux).

## Test

```bash
npm run test:all   # typecheck + vitest + cargo test + Playwright
```

See [docs/TESTING.md](docs/TESTING.md) for the manual checklist, [docs/BUILD.md](docs/BUILD.md) for installers, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEVICES.md](docs/DEVICES.md) and [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Security & privacy

- The terminal runs **with your OS user’s permissions**, exactly like Terminal.app / PowerShell. Only run commands you trust.
- The frontend can only call a fixed set of typed Tauri commands. It never supplies an executable path (shells are a fixed enum) and there is no “run arbitrary command” bridge beyond the PTY you type into.
- The preview proxy listens on `127.0.0.1` only, targets loopback/private hosts by default, and **never disables web security**.
- Everything is stored locally in the app’s config directory (`settings.json`).

## Perfiles por proyecto e idioma

- **Perfil por proyecto.** Cada proyecto recuerda su comando, nº de dispositivos (1–3), dispositivo, orientación, zoom, ventana del Mac, ubicación simulada y los interruptores de vista previa. Al abrirlo desde *Proyectos recientes* se restaura todo de un clic. Opción «Arrancar el servidor al abrir este proyecto».
- **Varios servidores a la vez.** Cambiar de proyecto ya no detiene nada: los terminales y el servidor del proyecto anterior siguen en segundo plano (punto verde en el menú) y al volver recuperas su terminal y su URL. El botón ■ del menú los cierra.
- **Idioma.** Español e inglés; *Ajustes → Idioma* (Automático sigue al sistema).

## Detección automática de proyectos

Al abrir una carpeta por primera vez, la app detecta el tipo y arranca sola: **Worker de Cloudflare** (`wrangler.toml/json/jsonc` → `npx wrangler dev`, o el script del `package.json` si ya usa wrangler; puerto 8787 por defecto) o proyecto **Node** (`dev`/`start`/`serve`). Si falta `node_modules`, ofrece ejecutar `<gestor> install` en vez de fallar. La URL que imprime el servidor se abre en el visor.

## Sincronizar proyectos de GitHub

*Menú de proyectos → «Sincronizar proyectos de GitHub…»* clona en `~/Downloads/github` (en Windows, `C:\Users\<tu usuario>\github`; configurable en Ajustes → GitHub) los repositorios tuyos que falten y hace `git pull --ff-only` en los que ya existen. No fusiona, sobrescribe ni borra nada: si un repo tiene cambios locales divergentes, se marca como fallido y no se toca. Excluye los archivados. Requiere `git` y la [GitHub CLI](https://cli.github.com) con sesión iniciada una vez (`gh auth login`); la app no guarda ni pide credenciales. Opcionalmente puedes indicar otro usuario u organización.

## Panel lateral

El botón de la esquina superior izquierda de la barra (o **Ctrl/⌘+B**) oculta el panel del terminal para dar todo el ancho a la vista previa; el estado se recuerda. El servidor y los terminales siguen funcionando mientras está oculto.

## Solo el dispositivo

El botón de marco con dispositivo en la barra (o **Ctrl/⌘+Shift+F**) deja a pantalla completa únicamente el dispositivo (o los 2–3 de la comparación), sin panel lateral, barras ni textos. **Esc** o el botón «Salir» que aparece arriba a la derecha al acercar el ratón vuelven a la vista normal; el servidor sigue funcionando. Los ajustes de zoom, orientación y ventana se conservan.
