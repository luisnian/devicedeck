# Testing

## Automated
| Layer | Command | Covers |
|---|---|---|
| Unit (Vitest) | `npm test` | device registry, dimensions, orientation, safe area, zoom, filenames, settings persistence/normalisation, URL/command helpers |
| Rust | `npm run test:rust` | PTY lifecycle & stop escalation, process cleanup, URL detection, shell selection, port checks, settings store, file ops, preview proxy (rewrite, redirect, WebSocket, 502, validation) |
| E2E (Playwright) | `npm run test:e2e` | server start/stop/restart/failure, terminal, command bar & history, device switching & persistence, orientation, zoom, comparison, divider persistence, settings; **with the real Rust proxy**: exact CSS viewport, safe-area insets, touch + UA, navigation/reload, screenshots (single and per-device) |

E2E runs the UI against a simulated backend (`src/lib/mockBackend.ts`) and the real proxy binary (`cargo build --example preview_proxy`). Set `PW_CHROME` to a Chrome/Chromium path if needed.

## Manual checklist (run on macOS and Windows before a release)
- [ ] App opens; ≈35/65 split; drag divider, restart app → ratio kept
- [ ] Open folder; recent projects list; default directory
- [ ] Terminal: colours, `Ctrl+C`, `Ctrl+D`, resize window, arrow-key history, `vim`/`top` work
- [ ] Start a Vite/Next server → URL detected, status Running, preview loads, HMR updates
- [ ] Stop → process gone (`ps`/Task Manager); Restart works; Quit app with server running → no orphan
- [ ] Start with the port already used → warning, not “running”
- [ ] Each of the 6 devices: frame, dimensions in caption, portrait/landscape, Verified/Concept badge
- [ ] Zoom Fit/50/75/100/125/custom; page layout unchanged
- [ ] Safe-area overlay; page using `env(safe-area-inset-top)` shows inset; landscape differs
- [ ] 2- and 3-device comparison; reload syncs; per-device orientation/zoom
- [ ] Screenshot: asks for folder once, PNG opens, viewport only, name has device + timestamp
- [ ] Stop the dev server while previewing → connection error screen; restart recovers
- [ ] Windows: PowerShell default, cmd selectable, Stop kills the tree
- [ ] No network traffic from the app itself (e.g. Little Snitch / Resource Monitor)
