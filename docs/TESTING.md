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
- [ ] MacBook Pro 16″: Full screen ↔ Window; presets; drag title bar and edges; page layout follows the window size
- [ ] Pin button: choose a place → a map/GPS page shows that position without a permission prompt
- [ ] `https://` local dev server (e.g. Vite with a self-signed cert) loads in Proxy mode; public https needs the external-hosts option
- [ ] Screenshot: asks for folder once, PNG opens, viewport only, name has device + timestamp
- [ ] Stop the dev server while previewing → connection error screen; restart recovers
- [ ] Windows: PowerShell default, cmd selectable, Stop kills the tree
- [ ] No unexpected network traffic (Little Snitch / Resource Monitor): only the previewed host, GitHub sync and your own commands (see docs/PRIVACY.md)

## Perfiles e i18n

- `tests/i18n.test.ts`: paridad de claves y marcadores `{x}` es/en, resolución de idioma, ida y vuelta de `layout`/`autoStart`.
- `e2e/app.spec.ts` (*project profiles*, *language*): layout propio por proyecto, servidor que sobrevive al cambio, parada en segundo plano, autoarranque, idioma persistente y automático.

## GitHub sync

`github.rs` se prueba con repositorios locales reales (clonar, al día, avance rápido, divergencia sin tocar, carpeta ajena, nombres peligrosos). La llamada a `gh` solo se prueba parseando su JSON; el flujo completo se verifica con la app simulada (`e2e/app.spec.ts`, *GitHub sync*).
