<p align="center"><img src="branding/logo.svg" width="96" alt="DeviceDeck logo"></p>

# DeviceDeck

**Build locally. Preview everywhere.**

DeviceDeck is a local development workspace that combines an integrated terminal, local web server management and realistic device previews in one desktop application (macOS and Windows).

> Status: pre-release (0.x). Not yet published; no signed installers. See [docs/PUBLIC_RELEASE_AUDIT.md](docs/PUBLIC_RELEASE_AUDIT.md) for the honest state of the release.

<p align="center"><img src="docs/images/preview-iphone-terminal.png" alt="DeviceDeck on macOS: terminal running a Cloudflare Worker on the left, the site in an iPhone 18 Pro Max frame on the right" width="900"></p>

<sub>Real screenshot taken on macOS (Spanish UI); private values in the terminal are blurred. English and Spanish are both supported.</sub>

DeviceDeck is an independent tool. It is **not** an Apple product and it does **not** reproduce Safari or iOS exactly; see [Simulation limits](#simulation-limits).

## What it does

- **Terminal + preview side by side.** A real PTY terminal (your login shell; PowerShell/cmd on Windows) with tabs, history and scrollback, next to a preview workspace.
- **Dev server manager.** Start, stop, restart; the status says "running" only when the process exists and the URL answers; exit codes; port-in-use warning; child processes are stopped when you quit.
- **URL auto-detection** from server output (Vite, Next, Wrangler…), or type any URL.
- **Project detection.** Open a folder and DeviceDeck recognises Node projects and Cloudflare Workers (`wrangler`), proposes the right command and offers to install dependencies.
- **Device previews.** iPhone 12, iPhone 18 Pro / Pro Max, iPad mini, iPad Pro 11″ / 13″, MacBook Pro 16″ and a custom profile. Frames, portrait/landscape, zoom, safe-area simulation, per-device User-Agent, touch emulation.
- **Compare 1–3 devices** at once with a shared server, independent orientation/zoom and synchronized reload.
- **MacBook window mode**: a resizable macOS-style window to check a desktop layout at real window sizes.
- **Checks.** A responsive audit per device (confirmed / possible / advice findings, heuristic) and a visual-regression baseline-and-compare with diff images; limits in [docs/VISUAL_REGRESSION.md](docs/VISUAL_REGRESSION.md).
- **Screenshots** of the viewport (`Project_Device_Date_Time.png`), one per device in comparison mode.
- **Per-project profiles** (command, devices, zoom, orientation, switches), several servers in the background, GitHub sync, device-only mode, side-panel toggle, English/Spanish UI.

<p align="center"><img src="docs/images/empty-state.png" alt="DeviceDeck with a project open and no preview yet" width="900"></p>

## Platforms

| Platform | Preview engine | Status |
|---|---|---|
| macOS 11+ (Apple Silicon) | WKWebView (WebKit) | Built in CI; author uses it daily |
| Windows 10/11 | WebView2 (Chromium) | Built and unit-tested in CI; manual test pending |
| macOS Intel | — | No installer yet |
| Linux | — | Development and CI only |

## Install

There is no public release yet. Until there is one, build from source (below) or take the installers from a CI run's artifacts. Installers are **not signed or notarized**:

- macOS: Gatekeeper will refuse the first launch; right-click the app and choose *Open* (or allow it in *System Settings → Privacy & Security*).
- Windows: SmartScreen shows "unknown publisher"; choose *More info → Run anyway*.

Requirements to run: macOS 11+ or Windows 10/11 with the WebView2 runtime. Node.js, `git` and the GitHub CLI are needed only for the features that use them.

## Open a project and run a server

1. *Projects → Open folder…* (or pick a recent project). DeviceDeck detects Node and Cloudflare Worker projects and fills in the command (`npm run dev`, `npx wrangler dev`…). If `node_modules` is missing it offers to install.
2. Press **Start**, or type the command in the terminal. The URL the server prints is detected and opened in the preview.
3. Pick a device, rotate it, zoom, or switch to 2–3 devices to compare. Use the camera button for a screenshot.

Shortcuts: <kbd>Ctrl/⌘</kbd>+<kbd>B</kbd> toggles the side panel, <kbd>Ctrl/⌘</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> shows only the device(s), <kbd>Esc</kbd> exits.

## Simulation limits

Previews run in your operating system's web engine, not in Safari on a real device:

- **macOS** uses WKWebView, close to Safari's engine but not identical. **Windows** uses WebView2 (Chromium), so rendering and feature support can differ noticeably from Safari on iOS.
- Touch, the on-screen keyboard, scrolling physics, system fonts, dynamic viewport behaviour and many iOS-specific features are approximated or absent.
- Display resolution and pixel density come from Apple's published specifications; **safe areas, bezels and corner radii are approximations**. Every profile shows its provenance in the app.

Details: [docs/DEVICE_SIMULATION.md](docs/DEVICE_SIMULATION.md).

## Security and privacy

- The terminal runs **with your user's permissions and is not a sandbox**. Anything you or a project's scripts run can read, change or delete your files.
- DeviceDeck has no telemetry, accounts or updater. Network traffic happens only when you start it: previewing external hosts, GitHub sync (through `git` and `gh`), and whatever the pages you preview request. See [docs/PRIVACY.md](docs/PRIVACY.md).
- The preview proxy listens on `127.0.0.1`, previews loopback hosts by default, refuses link-local addresses and never disables web security. See [docs/SECURITY.md](docs/SECURITY.md) for the model and its limits, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Build from source

```bash
npm ci
npm run tauri dev        # desktop app
npm run dev:web          # UI in a browser with a simulated backend
npm run tauri build      # installers for the current OS
npm run test:all         # typecheck + vitest + cargo test + Playwright
```

Requirements: Node 20+, Rust stable and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). More in [docs/BUILD.md](docs/BUILD.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TESTING.md](docs/TESTING.md).

Built with Tauri 2, Rust, React, TypeScript, Vite, xterm.js, Zustand and Playwright.

## Roadmap

- **1.0** — security reviewed, stable, documented, tested installers, real screenshots.
- **1.1** — workflow: favourites, richer screenshots, responsive checks.
- **1.5** — visual regression across devices, reports, custom profiles.
- **2.0** — research: official simulators, more devices, inspection tools.

Details and what is already done: [docs/PUBLIC_RELEASE_AUDIT.md](docs/PUBLIC_RELEASE_AUDIT.md).

## Report a bug

Open an [issue](../../issues/new/choose) with your OS, DeviceDeck version and steps to reproduce. For security problems use the private channel in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). See [docs/LICENSING.md](docs/LICENSING.md) for the decision and dependency licences.

Documentation in Spanish: [README.es.md](README.es.md).
