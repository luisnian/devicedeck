# Public release checklist (DeviceDeck 1.0)

Status: **PASS** (verified, evidence given) · **FAIL** · **BLOCKED** (needs something outside this environment) · **NOT TESTED**.
Updated 2026-12-01 after the v1.0.0 release. A PASS only means what the evidence column says.

| # | Item | Status | Evidence / note |
|---|---|---|---|
| 1 | App compiles on macOS | PASS | CI run 46588254871: Rust tests + `tauri build` + DMG artifact (3.5 MB) on `macos-latest` (Apple Silicon runner) |
| 2 | App compiles on Windows | PASS | CI run 46588254871: tests + `tauri build` + installer artifact (5.2 MB). One earlier run failed with a transient `hash mismatch of downloaded file` while Tauri fetched bundler tools; it passed on retry |
| 3 | Rust fmt / clippy `-D warnings` | PASS | CI quality job |
| 4 | TypeScript check, unit tests | PASS | RAN locally and CI (run 46596493368, commit 2a46a01): tsc, vitest 81 |
| 5 | Rust tests | PASS (Linux, Windows, macOS) | 71 tests in CI run 46596493368; PTY tests run on Unix only |
| 6 | Playwright e2e (simulated backend) | PASS | 48/48 in CI run 46596493368 and locally; Chromium on Linux only |
| 7 | `npm audit --omit=dev`, `cargo audit` | PASS | 0 vulnerabilities; cargo audit warnings on transitive Tauri deps listed in the audit |
| 8 | `cargo deny`, secret scanner (gitleaks) | PASS | RAN: CI run 46594625383, job `supply-chain` (advisories, licences, bans, sources + gitleaks over full history) green |
| 9 | Tauri capabilities least-privilege | PASS (reviewed) | no fs/shell/http plugin; `reveal-item-in-dir` unscoped (P2) |
| 10 | Proxy SSRF policy and Host check | PASS (automated) | cargo tests (resolved-IP check, link-local, Host, connection cap); no per-session token, accepted residual risk in docs/SECURITY.md |
| 11 | Terminal: Unix process-group stop, kill-all | PASS | cargo tests on Linux |
| 12 | Terminal on Windows (stop, children, resize) | PASS (REPORTED) | Owner tested by hand on 2026-12-01 and reported it works; no automated test, no details recorded |
| 13 | First-run security notice | PASS | e2e `first run` |
| 14 | Rename to DeviceDeck, no PDI in UI/docs | PASS | grep; screenshots from the owner still show the old build's UI |
| 15 | Settings migration from old identifier | PASS (automated) / NOT TESTED (real upgrade) | cargo tests |
| 16 | Logo and icons | PASS (first version) | `branding/`, `src-tauri/icons`; not yet seen in Dock/taskbar |
| 17 | Device data vs Apple sources | PARTIAL | iPhone 18 Pro/Pro Max pixels verified 2026-12-01; others not re-verified |
| 18 | Simulation limits stated in UI | PASS | first-run notice + note under every device (e2e `every device shows the simulation-limits note`) |
| 19 | Real screenshots in README | PASS (2) | owner's macOS captures, private values blurred; one shows a pre-fix UI |
| 20 | README EN/ES, SECURITY, PRIVACY, CONTRIBUTING, CODE_OF_CONDUCT, CHANGELOG, templates | PASS (written) | files exist; not reviewed by a second person |
| 21 | Licence | PASS | MIT (owner delegated); no legal review |
| 22 | Installers install, launch and uninstall cleanly on macOS | PASS (REPORTED) | Owner tested the v1.0.0 installer on 2026-12-01 and reported it works; uninstall not itemised |
| 23 | Installers on Windows | PASS (REPORTED) | Owner tested the v1.0.0 installer on 2026-12-01 and reported it works |
| 24 | Intel macOS installer | NOT TESTED | not built (decision: not for 1.0) |
| 25 | Code signing / notarization | BLOCKED | decision: unsigned; warnings documented |
| 26 | Updater | N/A | none shipped by design |
| 27 | Responsive test mode | PASS (v1, heuristic) | RAN: 3 Playwright tests (overflow confirmed, advice levels, clean page); limits in docs/VISUAL_REGRESSION.md. Not run on real macOS/Windows by me |
| 28 | Visual regression | PASS (foundation) | RAN: vitest imageDiff (5), cargo visual storage (2), Playwright baseline→same→changed with diff image. Same-machine only; limits documented |
| 29 | Screenshots per project / multi-device export | PARTIAL (deferred past 1.0) | one file per device exists; flat folder kept on purpose; visual-regression images are per project |
| 30 | Landing page content | PASS (content written, not deployed) | `site/index.html`, static, no scripts or external requests; hosting needs owner authorization |
| 31 | Rename of the GitHub repository / visibility / releases | PASS | Repo `luisnian/devicedeck` public; PR #1 merged; private vulnerability reporting on; Pages live at luisnian.github.io/devicedeck/; release v1.0.0 published (macOS and Windows .zip); `main` protected by ruleset (owner) |
