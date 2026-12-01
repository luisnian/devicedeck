# Contributing

Thanks for helping. DeviceDeck is a small project; keep changes focused.

## Setup

```bash
npm ci
npm run tauri dev
```

Requirements: Node 20+, Rust stable, [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

## Before opening a pull request

```bash
npm run build:agent      # only if agent/ or proxy.rs changed
npm run typecheck && npm test
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run test:rust && npm run test:e2e
```

CI runs the same checks on every push and pull request.

## Guidelines

- Privileged work belongs in Rust commands with validation, never only in the UI.
- Do not add telemetry, accounts or network calls; document any new external communication in `docs/PRIVACY.md`.
- Do not claim exactness for simulated values; label provenance (see `docs/DEVICE_SIMULATION.md`).
- Add a test with each fix. UI strings go in both `src/i18n/en.ts` and `es.ts`.
- Keep dependencies minimal and justify new ones in the pull request.

## Licence

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE).

## Security

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).
