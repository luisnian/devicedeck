# DeviceDeck 1.0.0

**Build locally. Preview everywhere.** A desktop workspace (macOS, Windows) with an integrated terminal, a dev-server manager and device previews.

## Highlights
- Terminal + preview side by side; dev servers with honest status and URL detection.
- iPhone, iPad and MacBook previews: orientation, zoom, safe areas, touch, user agent; compare up to three.
- Checks: responsive audit per device and visual regression (baseline, diff images).
- English and Spanish interface. No account, no telemetry, no cloud.
- MIT licensed.

## Read before installing
- **Installers are not signed or notarized.** macOS Gatekeeper and Windows SmartScreen will warn; steps are in the README.
- **Apple Silicon only on macOS** (11+). No Intel build. Windows 10/11 (x64).
- Previews use your system web engine; they approximate devices and are **not Safari or iOS**.
- The integrated terminal is a real shell, not a sandbox.
- Not yet tested by hand on a clean Windows machine (terminal, install/uninstall) or with a real upgrade from the old PDI Device Lab settings. See `docs/PUBLIC_RELEASE_CHECKLIST.md`.

## Assets
Built by CI from the tagged commit (workflow `ci`, jobs `build (macos-latest)` and `build (windows-latest)`). Compare checksums with `SHA256SUMS`.

Full changelog: `CHANGELOG.md`.
