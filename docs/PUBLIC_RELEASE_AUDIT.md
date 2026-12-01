# DeviceDeck 1.0 — Public release audit (Phase A)

Baseline: commit `0067827` of `main` (branch `release/device-deck-1.0`, no push).
Date: 2026-11-30. Product at this point is still named **PDI Device Lab** (v0.1.0).

## How to read this document

Every statement carries its evidence level:

- **RAN** — I executed it in this audit (Linux, Rust 1.97, Node/Chromium). Output observed.
- **READ** — I read the code/config; not executed against a real target.
- **REPORTED** — result from an earlier session (commit `0067827`), not re-run here.
- **NOT TESTED** — no evidence either way.

Nothing runs on real macOS or Windows in this environment. Everything about WKWebView, WebView2, installers and signing is therefore **NOT TESTED**.

Severity: **P0** blocks publishing · **P1** needed for 1.0 · **P2** recommended · **P3** future.

---

## 1. Current architecture (READ)

| Layer | What exists |
|---|---|
| Shell | Tauri 2, one window `main`, plugins `dialog` and `opener` only. No `fs`, `shell` or `http` plugin. |
| Backend (Rust, ~3,700 lines) | `commands.rs` (typed command surface), `pty.rs` (portable-pty sessions, ring buffer, staged stop), `shell.rs` (shell resolution, cwd/command validation), `proxy.rs` (per-frame loopback HTTP proxy, WS tunnel, agent injection), `fsops.rs` (project description, PNG save), `github.rs` (`gh`/`git` sync), `store.rs` (atomic settings.json), `url_detect.rs`, `port.rs`. |
| Frontend | React 19 + Zustand + xterm.js. Sandboxed iframe per device slot, loaded through the proxy; `agent.js` is injected and talks via `postMessage`. |
| i18n | `en.ts` / `es.ts`, `language: auto|en|es`. |
| Tests | 62 cargo, 76 vitest, 42 Playwright (mock backend). |
| CI | One workflow, manual trigger, Windows + macOS build and artifact upload. |

Command surface exposed to the webview (20): `app_info, list_shells, pty_spawn/write/resize/stop/close/snapshot/list, probe_url, port_in_use, project_describe, home_dir, settings_load/save, save_screenshot, preview_open/update/close, github_sync`.

## 2. Features — verified status

| Feature | Evidence | Status |
|---|---|---|
| Real PTY terminal, multiple tabs, staged stop (Ctrl+C → hangup → kill, process group) | READ + 62 cargo tests RAN (incl. "stop kills background children but not unrelated processes") | Implemented, Unix tested on Linux only. Windows path (`taskkill`) NOT TESTED. |
| Dev server start/stop, URL detection, port check | READ + cargo RAN | Implemented |
| Per-project profiles, autostart, recent projects | READ + e2e REPORTED | Implemented |
| Project autodetect (Node / Cloudflare Worker) | cargo test RAN | Implemented |
| Proxy preview (HTTP/HTTPS, WS, cookies, redirects relative) | cargo tests RAN | Implemented |
| 7 device profiles, orientation, zoom, comparison 1–3 | READ, e2e REPORTED | Implemented. Spec accuracy not yet audited (see §6). |
| Screenshots (DOM-based, `Project_Device_Date_Time.png`) | READ | Implemented; no per-project folders, no multi-device bundle export. |
| GitHub sync via `gh`/`git` | cargo tests RAN (local repos only) | Implemented. Real `gh` flow on user machines NOT TESTED; user reported "no funciona" earlier, fix shipped, no confirmation. |
| Device-only mode, sidebar toggle, ES/EN | e2e REPORTED | Implemented |
| macOS-style restyle, MacBook keyboard deck | e2e REPORTED | Implemented; real WKWebView rendering NOT TESTED (user has not confirmed the corner clipping fix either). |
| Responsive test mode (overflow detection) | grep | **Missing** |
| Visual regression (baseline/compare) | grep | **Missing** |
| Favorites, custom device profiles in UI | READ | Partial ("custom (concept)" profiles exist; no favorites) |
| First-run security notice | grep | **Missing** |
| Updater | READ (no plugin) | Not present (fine; see §8) |

## 3. Baseline checks (RAN)

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `vitest run` | PASS — 76/76 |
| `cargo test` | PASS — 62/62 |
| `cargo fmt --check` | **FAIL** — 163 diffs (formatting never applied) |
| `cargo clippy --all-targets -- -D warnings` | **FAIL** — 2 warnings (`unnecessary_sort_by`, `map_or` simplification) |
| `npm audit --omit=dev` | PASS — 0 vulnerabilities (production deps) |
| `npm audit` (all) | 3 findings, all dev-only (vitest 3.x → `@vitest/mocker` moderate, `tinypool` critical). Fix needs a major vitest bump; test-time only, not shipped. |
| `cargo audit` | 0 vulnerabilities; 7 warnings: `unmaintained` (chrono, proc-macro-error, zbus_names, zvariant, zvariant_derive), `unsound` (glib 0.18), `yanked` (sha2 0.11.2). All transitive via Tauri; the gtk/glib/zbus ones belong to the Linux backend — not verified per platform. `sha2` yanked needs a lockfile check. |
| `cargo deny` | NOT TESTED (not installed here; to add in CI) |
| Secret scan | Pattern grep (`ghp_`, `AKIA`, private keys, `api_key=`) → no hits. This is a grep, not a dedicated scanner (gitleaks not run). |
| ESLint | **Not configured** |
| Playwright e2e | 42 pass — REPORTED, not re-run |

## 4. Security findings

### 4.1 Tauri capabilities (READ)

Good: single capability file, window `main` only; no `fs`/`shell`/`http` plugin; `opener:allow-open-url` scoped to `*.apple.com`; every privileged operation is a typed Rust command; CSP is `script-src 'self'`.

- **P2** `opener:allow-reveal-item-in-dir` is unscoped. Low impact (reveals a path in the file manager) but should be limited or replaced by a typed command.
- **P2** Production CSP contains `ws://127.0.0.1:1420` (dev server) in `connect-src`. Move to a dev-only config.
- **P2** `save_screenshot(dir, …)` and `project_describe(path)` accept any directory from the webview. Acceptable only because the webview already has `pty_spawn`; see 4.2.

### 4.2 Trust boundary — the webview is fully trusted (READ)

`pty_spawn` runs arbitrary commands with the user's rights (by design). So **any script execution inside the app's own webview is equivalent to remote code execution**. The protection is therefore: strict CSP (present), no `dangerouslySetInnerHTML`/`eval` in `src` or `agent` (grep: none), preview content in a **sandboxed iframe on a different origin** (proxy port), and host-side `message` handling that checks both `e.source` and `e.origin` (present, `previewBus.ts`).

- **P1** Document this model honestly in `docs/SECURITY.md`; do not claim isolation.
- **P1** `agent.js` posts to the parent with target `"*"`. The parent is the only possible receiver, but the target origin should be pinned to the app origin that loaded it.
- **P1** The iframe uses `allow-scripts allow-same-origin`. That is required for the agent, and safe only because the proxy origin differs from the app origin. Add a regression test that the iframe origin never equals the app origin.

### 4.3 Terminal (READ + RAN)

- Process-group kill, Ctrl+C escalation, kill-all on exit and on SIGINT/SIGTERM: present; Unix tests pass.
- `validate_cwd` canonicalises and requires a directory; `validate_command` rejects empty/NUL/>8 KiB. Commands run through the user's shell by design — correct for a terminal, not a sandbox.
- **P0** Missing first-run notice that the terminal runs with the user's permissions and is not a sandbox (required by the brief).
- **P1** Windows process-tree cleanup (`taskkill`) and "app killed with SIGKILL / crash → orphan dev servers" are NOT TESTED. A hard crash cannot run `kill_all`; document it or add a Windows Job Object / Unix `PR_SET_PDEATHSIG`-style mitigation.
- **P2** `TERM_PROGRAM=PDI-Device-Lab` is exported to child shells (branding).

### 4.4 Proxy / SSRF (READ + cargo RAN)

What exists: URL scheme limited to http/https; targets must be loopback/private unless `allow_external`; unspecified `0.0.0.0` rewritten to `127.0.0.1`; listener bound to 127.0.0.1 on an ephemeral port; redirects to the target origin become relative, others are returned to the webview (not followed server-side); upgrade tunnel; `Set-Cookie` `Secure`/`Domain` stripped; `X-Frame-Options`, HSTS, COOP/COEP stripped from responses.

Findings:

- **P1** "Local" includes all RFC1918 ranges and **link-local `169.254.0.0/16`** (cloud metadata, e.g. 169.254.169.254). Default should be loopback-only; LAN ranges as an explicit opt-in; link-local never.
- **P1** IPv6: only `::1`/`::` count as local. ULA `fc00::/7`, link-local `fe80::/10` and IPv4-mapped `::ffff:a.b.c.d` are not classified — decide explicitly and test.
- **P1** The proxy listener has **no per-session secret and does not check the `Host` header**. Any local process, and in principle a web page reached by DNS rebinding, can read through the proxy to the target. Mitigation: random path/token prefix or `Host` allow-list; test it.
- **P1** `allow_external` is a flag sent by the webview on each call. Given 4.2 this is not an additional exposure, but the decision should live in Rust state (set from Settings) so the command contract is enforceable and testable.
- **P1** Hostnames are resolved by the OS at connect time; `*.localhost` is trusted by name. Resolve once and verify the resolved IP against the policy (rebinding of non-`localhost` private names).
- **P2** `rustls` verifier accepts any certificate for "local" hosts (intentional for self-signed dev certs); document it, and keep public hosts on webpki roots (already so).
- **P2** WebSocket and chunked/streamed bodies: tunnel works in tests; no limits on header/body sizes or idle timeouts (resource exhaustion by a hostile page).

### 4.5 GitHub and credentials (READ + cargo RAN)

- No token, OAuth or password is stored or logged by the app: authentication is delegated to `gh` (`!gh auth git-credential`); `settings.json` holds only dir/owner, recent projects and layout. **Good.**
- Fixed argument lists, no shell, repo folder names restricted to `[A-Za-z0-9._-]`, `pull --ff-only`. **Good.**
- **P1** `README.md` says "no network calls of its own". That is inaccurate now: GitHub sync (via `gh`/`git`) and "external hosts" preview send traffic. Fix wording; document in `docs/PRIVACY.md`.
- **P2** Subprocess stderr is surfaced to the UI; confirm it cannot contain a URL with embedded credentials (git can echo remote URLs). Add a redaction step.
- **P2** Path to `gh` is searched in extra directories (Homebrew, Program Files). Document, since a writable PATH entry would be trusted.

### 4.6 Persistence (READ)

`settings.json` in `app_config_dir()`, atomic write, 1 MiB cap, corrupt file set aside. **Good.** The directory derives from the bundle identifier, so **changing `dev.pdi.devicelab` will orphan existing settings** unless migrated (see §5).

## 5. Identity / branding (READ)

PDI references to remove or justify: `productName`, window titles (both config files), `identifier dev.pdi.devicelab`, package and crate names, `TERM_PROGRAM`, i18n strings, README, docs, `agent.js` path `/__pdi__/`, event channel `pdi://pty|github`, `__pdi` message marker, example `preview_proxy`, CI artifact name, and the hard-coded public example `pdi.luisnietofoto.com` in `docs/LIMITATIONS.md` and i18n.

- **P0** Rename to DeviceDeck (name, identifier, titles, artifacts) **with a one-time settings migration** from the old config directory; otherwise existing users lose their projects.
- **P0** Remove personal domain references from public docs/strings.
- **P0** Icons: `icons/source.png` exists; there is no DeviceDeck identity yet (logo, icns/ico regeneration).
- Internal markers (`__pdi`, event names) may stay if justified, but renaming is cheap and avoids a leaking legacy name; decide in Phase C.

## 6. Device simulation accuracy (READ; not yet audited against sources)

The registry already marks profiles *Verified* / *Concept* with sources. Not yet done:

- **P1** Re-check every *Verified* value (resolution, CSS viewport, DPR, safe areas, UA) against Apple's published specifications, and label each field as official / calculated / approximate / simulated as the brief requires. I have not verified them yet; do not treat the current badges as audited.
- **P1** The UI must state, near the preview, that it is a WKWebView/WebView2 simulation, not Safari/iOS; `docs/LIMITATIONS.md` has the content, the UI notice does not exist.
- **P3** Official simulator integration (Xcode) as a future option only.

## 7. UX (READ)

- **P0** First-run security notice (see 4.3).
- **P1** Empty states, error messages and the server-status indicators need a review pass in the new restyle at small window sizes (min 980×620). Only Linux/Chromium screenshots exist.
- **P1** Only a dark theme exists.
- **P2** Simulated Mac menu bar and place names are not translated.
- **P2** Screenshots: no per-project folders, no "all devices" export, no history view.

## 8. Distribution and CI (READ)

- CI: manual `workflow_dispatch` only; **no tests, lint, fmt or clippy run**; actions pinned to major tags (`@v4`, `@stable`, `@v2`), not commit SHAs; `npm run tauri build` only. **P1**.
- macOS job uses `macos-latest` (Apple Silicon). **No Intel build, no universal binary.** **P1/P2** depending on the Intel decision.
- `bundle.targets: "all"` — Windows produces NSIS and MSI; macOS produces `.app` and DMG. Nothing verifies that the artifacts exist or install. **P1**.
- **P0 (BLOCKED)** Installers have **never been installed or launched** on macOS or Windows by this process; CI builds only prove compilation. Needs the owner's machines (or manual QA) — will be recorded as BLOCKED/NOT TESTED in the checklist, not claimed as PASS.
- **P0 (decision)** No code signing / notarization. Documentation must state Gatekeeper and SmartScreen warnings.
- No Tauri updater present. Recommendation: do not add one for 1.0 (needs signing keys and a hosted manifest the owner has not set up); document manual updates.
- Version `0.1.0` in `Cargo.toml`, `package.json`, `tauri.conf.json` — three places to keep in sync.
- Release creation / publishing: forbidden without authorisation (respected).

## 9. Documentation and repository (READ)

Present: README (EN, old name), `docs/{ARCHITECTURE,BUILD,DEVICES,LIMITATIONS,TESTING}.md`.
Missing: `README.es.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, root `SECURITY.md`, `docs/SECURITY.md`, `docs/PRIVACY.md`, `docs/DEVICE_SIMULATION.md`, `CHANGELOG.md`, issue templates, **LICENSE**, and **real screenshots** (none in repo).

- **P0 (owner decision)** License. Not chosen; will be documented as an open decision (see §10).
- **P0** Public README requires real screenshots. They can only be produced from the real app on a real desktop; Linux/Chromium mock captures would not be honest "screenshots of the product". Needs the owner (or a clearly labelled "UI preview with simulated backend").

## 10. Open owner decisions (documented, work continues around them)

1. **License** — recommendation to be written in Phase D (MIT vs Apache-2.0 trade-offs, dependency licence check via `cargo license`/`license-checker`). Until chosen, the repo must not be described as open source.
2. **Signing/notarization** — Apple Developer ID and a Windows certificate: yes/no for 1.0.
3. **Intel macOS build** — include or not.
4. **Publication** — repository visibility, tags, releases, push of this branch.

## 11. Prioritised plan

**P0**
1. First-run notice: commands run with user permissions, not a sandbox (UI + docs).
2. Rename to DeviceDeck with settings migration; remove PDI/personal references; new logo and icon set.
3. Owner decisions: license, signing (documented; not decided by me).
4. Real installer testing on macOS and Windows (BLOCKED until a machine is available) and real screenshots.

**P1**
5. Proxy hardening: loopback-only by default, block link-local, IPv6 classes, per-session token / `Host` check, resolved-IP verification, size/idle limits, tests for each.
6. Pin `agent.js` postMessage target; regression test for sandbox/origin separation.
7. Fix README network claim; add `docs/SECURITY.md`, root `SECURITY.md`, `docs/PRIVACY.md`.
8. Quality gates: `cargo fmt` applied, clippy clean, ESLint added, `cargo deny` + `npm audit` + gitleaks in CI; CI on push/PR (not only manual), SHA-pinned actions, tests on both OSes.
9. Device registry audit with field-level provenance; simulation-limits notice in the UI.
10. Windows process-tree cleanup test; crash/orphan behaviour documented or mitigated.
11. EN/ES public documentation set, issue templates, CONTRIBUTING, CODE_OF_CONDUCT, CHANGELOG, `docs/BUILD.md` update.
12. Settings recovery and persistence test through the rename.

**P2**
13. Scope `reveal-item-in-dir`; dev-only CSP entries; redact stderr; screenshots per project / multi-device export.
14. Light theme following the system; translate menu-bar/place names.
15. Responsive test mode v1 (horizontal overflow, elements outside viewport, tiny tap targets) — reported per device, with heuristics clearly labelled; no "confirmed" claims for false-positive-prone checks.
16. Visual regression foundation: baseline/new/diff per device and project using a tolerance-based pixel compare; architecture documented, advanced work deferred.

**P3**
17. Official simulator integration, custom device editor, inspection tools, assistant integrations, updater (once signing exists).

## 12. Execution plan by phase

- **B** — items 5, 6, 10, 12 (+ fmt/clippy), each with tests. Commit per item.
- **C** — items 1, 2, 9 (UI part), 14 as time allows; responsive and visual regression only after B/C are green.
- **D** — items 7, 11, license analysis.
- **E** — item 8, run the pipeline in CI (requires pushing; **will ask for authorisation first**, since the brief forbids pushing).
- **F** — installers: configure and build in CI; manual install verification stays BLOCKED until tested on real machines.
- **G** — re-audit and `docs/PUBLIC_RELEASE_CHECKLIST.md` (PASS/FAIL/BLOCKED/NOT TESTED with evidence).

Note: the brief forbids pushing, but the only place where macOS/Windows builds run is GitHub Actions. CI-dependent items will stay NOT TESTED until the owner authorises a push of this branch.

---

## 13. Phase B progress (2026-11-30)

| Item | State | Evidence |
|---|---|---|
| `cargo fmt` applied; clippy `-D warnings` clean | DONE | RAN: `cargo clippy --all-targets -- -D warnings` passes; commit `c26e055` |
| Proxy: loopback-only by default; LAN/public need “external hosts”; link-local always refused; IPv6 ULA / link-local / IPv4-mapped classified | DONE | RAN: new cargo tests `host_classes`, `link_local_is_refused_…`; 65/65 cargo tests pass |
| Proxy: only serves requests with its own loopback `Host` (anti DNS-rebinding) | DONE | RAN: `requests_for_another_host_are_refused` (upstream never contacted) |
| `agent.js` posts only to the host origin (when the browser exposes `ancestorOrigins`) and ignores messages from other origins | DONE (Chromium) | RAN: 42/42 Playwright e2e pass incl. real proxy + agent. WKWebView / WebView2 behaviour NOT TESTED (falls back to `"*"` if `ancestorOrigins` is missing). |
| Personal domain removed from the external-hosts setting text and LIMITATIONS | DONE | grep; vitest 76/76 |
| Per-session proxy token | NOT DONE (accepted gap, documented in LIMITATIONS) | — |
| Resolved-IP re-check for non-`localhost` names | NOT DONE (documented) | — |
| Proxy size / idle limits | NOT DONE | — |
| Windows process-tree cleanup test, crash orphans | NOT DONE | needs a Windows machine |
| iframe origin ≠ app origin regression test | NOT DONE | — |
| Settings migration for the rename | NOT DONE (belongs with the rename, Phase C) | — |

Behaviour change to be aware of: previewing a LAN address (e.g. `http://192.168.1.20:5173`) now requires enabling external hosts in Settings.

## 14. Phase B/C progress, update 2 (2026-11-30)

Decisions delegated by the owner on 2026-11-30: rename to DeviceDeck; **MIT** licence (see `docs/LICENSING.md`); push of `release/device-deck-1.0` (not `main`); no signing and no Intel build for 1.0 (documented, revisit later).

| Item | State | Evidence |
|---|---|---|
| Rename to DeviceDeck (product, identifier `dev.devicedeck.app`, crate, titles, markers, CSS vars) | DONE | `grep` finds no `PDI` outside the audit/history; tests updated |
| Settings migrated from `dev.pdi.devicelab` on first run (old file kept) | DONE | RAN: 2 new cargo tests; real upgrade on a user machine NOT TESTED |
| First-run notice: terminal is not a sandbox; previews are not Safari/iOS | DONE | RAN: new e2e `first run`; 43/43 e2e |
| Logo + icon set (png/ico/icns) | DONE (first version) | `branding/logo.svg`; generated with `tauri icon`; looks checked on the 1024 PNG only, not in a Dock/taskbar |
| LICENSE (MIT), `license` fields | DONE | files; dependency licences summarised in `docs/LICENSING.md` (metadata check, not legal review) |
| CI: quality job (fmt, clippy `-D warnings`, cargo test, tsc, vitest, Playwright, `npm audit --omit=dev`) + Windows/macOS test+build+artifact | DONE | RAN on GitHub: run `46514266073` — ubuntu **success**, Windows **success** (tests + `tauri build` + artifact, 5.2 MB). macOS job could not get a hosted arm64 runner ("capacity constraints", cancelled twice); the macOS job of the previous run `46508409465` (same sources, before two test-only fixes) **succeeded**. |
| Bugs found by CI and fixed | DONE | PATH-duplicate test assumption (Linux); `libc` used by PTY tests on Windows (all `/bin/sh` PTY tests are now unix-only, so **Windows PTY behaviour has no automated test**); flaky Fit-label e2e |
| Actions pinned to commit SHAs | NOT DONE | no access to third-party repos from this environment to resolve SHAs; still major tags (P2 supply-chain) |
| Intel macOS / universal build | NOT DONE (decision: not for 1.0) | — |
| Signing / notarization | NOT DONE (decision: no) — installers will trigger Gatekeeper / SmartScreen | — |
| Installers installed and launched on real macOS/Windows | NOT TESTED | needs the owner's machines |

Still open from §11: public docs (README rewrite, `README.es.md`, `SECURITY.md`, `docs/SECURITY.md`, `docs/PRIVACY.md`, `docs/DEVICE_SIMULATION.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, issue templates), device registry audit, real screenshots, `cargo deny`/gitleaks in CI, responsive test mode, visual regression foundation, proxy token / size limits, Windows PTY manual test.

## 15. Final review (2026-12-01)

State of branch `release/device-deck-1.0`: all work that can be done and verified without the owner is done. CI is green on Linux, Windows and macOS (quality, supply-chain, two desktop builds). `main` is untouched; nothing has been pushed to it, released, renamed or made public.

**Added since §14:** responsive audit and visual regression (docs/VISUAL_REGRESSION.md), proxy hardening (resolved-IP check, connection cap, header timeout), cargo-deny + gitleaks job, per-device simulation note, static landing page.

**Not done, and why**

| Item | Reason |
|---|---|
| Installers on real macOS / Windows, uninstall, Dock/taskbar icon | needs the owner's machines (checklist 22, 23) |
| Terminal on Windows (stop, child processes, resize) | no automated test exists; manual test (12) |
| Real settings upgrade from the old identifier | automated only (15) |
| Other device specs besides iPhone 18 Pro / Pro Max re-checked against Apple | not verified (17) |
| Code signing, notarization, Intel build | decided out of 1.0 (24, 25) |
| Repo rename, visibility, GitHub Pages, release, private vulnerability reporting | owner authorization / owner setting (31) |
| Per-project screenshot folders | deferred; low value |
| Docs reviewed by a second person; legal review of licences | not done |

**Remaining residual risks:** no per-session proxy token; terminal is a real shell by design (first-run notice); GitHub Actions pinned to major tags, not SHAs; unsigned installers trigger OS warnings; `reveal-item-in-dir` is unscoped.

**Release gate:** do not publish until rows 12, 22 and 23 are PASS on real machines and the owner has authorized row 31.

## 16. Release closed (2026-12-01)

The release gate in §15 was met: rows 12, 22 and 23 were tested by the owner on real machines (REPORTED, not independently verified), and the owner authorized and performed the publication. v1.0.0 is public. Still open and tracked for later: signing/notarization, Intel macOS, per-project screenshot folders, SHA-pinned Actions, per-session proxy token, second-person doc review. Version numbers in the source were aligned to 1.0.0 afterwards; the published v1.0.0 installers were built before that and still report 0.1.0 internally.
