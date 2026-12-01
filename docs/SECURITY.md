# Security model

DeviceDeck runs commands on your computer and loads web pages you point it at. This page says what is protected, what is not, and what has and has not been verified. Nothing here claims the app is "secure" or isolated beyond what is described.

## What the terminal is

A real terminal. Commands run through your login shell **with your user's permissions**; it is not a sandbox and cannot be one without breaking its purpose. A malicious project script (`npm install` hooks, `dev` scripts) has the same power as running it in Terminal.app or PowerShell. Open only projects you trust. The first launch shows this notice and asks you to acknowledge it.

## Trust boundary

- The app window (webview) is **fully trusted**: it can start processes through the terminal. Protecting it is therefore the core defence: strict Content-Security-Policy (`script-src 'self'`), no `eval` or HTML injection in the UI code, no Tauri `fs`, `shell` or `http` plugins, and every privileged action is a typed Rust command.
- Previewed pages are **untrusted**. They load in a sandboxed `iframe` through a local proxy on a *different origin* than the app, so a page cannot reach the app's webview or its commands. The messages the preview agent exchanges with the app are checked for source and origin (origin pinning depends on the engine exposing `ancestorOrigins`; verified in Chromium only).

## Preview proxy

- Listens on `127.0.0.1` on an ephemeral port; answers only requests whose `Host` is its own loopback address (blocks DNS-rebinding pages).
- Resolves the target name once, never connects to link-local results (cloud metadata), keeps `localhost` names on loopback, and connects to the checked address rather than resolving again.
- Serves at most 128 simultaneous connections and drops clients that do not finish sending headers within 30 s. Transformed (HTML/CSS) bodies are capped at 32 MiB.
- No per-session token: any process of the same user can reach the proxy port. It forwards only to the one target you chose, and a local process could already reach a loopback target directly; for an external target (opt-in) this is a residual risk, accepted for 1.0.
- Targets: loopback only by default. Private-network and public hosts require the *external hosts* setting. Link-local addresses (`169.254.0.0/16`, `fe80::/10`, including cloud metadata) are always refused, including IPv4-mapped IPv6 forms.
- Redirects to other origins are returned to the page, never followed by the proxy. Self-signed certificates are accepted only for loopback/private targets; public hosts are verified.
- **Known gaps:** no per-session secret (another process running as you can use the proxy); hostnames other than `localhost` are not re-checked after DNS resolution; no size or idle limits.

## GitHub and credentials

DeviceDeck stores no tokens or passwords. GitHub sync runs `gh` and `git` with fixed arguments (no shell); authentication is whatever `gh auth login` already set up. Settings (`settings.json`) hold project paths, layout and the GitHub folder/owner only.

## Verification status

| Claim | Evidence |
|---|---|
| Proxy policy, Host check, redirects | Automated Rust tests (CI: Linux, Windows; macOS when a runner is available) |
| UI/preview flows | 44 Playwright tests against a simulated backend in Chromium (CI, Linux) |
| `cargo audit`, `npm audit --omit=dev` | 0 vulnerabilities at 2026-11-30; `cargo audit` reports unmaintained/unsound warnings in transitive Tauri dependencies |
| Not verified | WKWebView/WebView2 behaviour of origin pinning; Windows process cleanup; crash/orphan processes; independent security review |

## Your responsibilities

Trust the projects you open; keep `gh`, Node and your OS updated; do not enable *external hosts* for sites you do not control. Installers are unsigned (see [BUILD.md](BUILD.md)): verify where you downloaded them from.

## Reporting

See [../SECURITY.md](../SECURITY.md).
