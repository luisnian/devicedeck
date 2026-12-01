# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] — 2026-12-01

### Added
- Static landing page in `site/` (no scripts, no external requests; not deployed). Simulation-limits note under every device.
- CI supply-chain job: cargo-deny (advisories, licences, sources) and gitleaks; proxy now resolves names once, refuses link-local results, keeps `localhost` names on loopback, caps connections and times out slow header reads.
- Checks dialog: responsive audit per device (confirmed / possible / advice findings) and visual regression (baseline, compare, diff image, per project, stored next to the screenshots).
- First-run notice (terminal is not a sandbox; previews are not Safari/iOS).
- New identity: DeviceDeck name, logo and icons; MIT licence.
- Settings are migrated from the previous app identifier on first launch.
- CI: format, clippy, tests, Playwright, dependency audit, Windows and macOS builds.
- Docs: security model, privacy, device simulation, contributing, issue templates.

### Changed
- Product renamed from PDI Device Lab to DeviceDeck (bundle identifier `dev.devicedeck.app`).
- Preview proxy: loopback-only by default, link-local addresses always refused, IPv6 classified, `Host` header enforced.
- The preview agent only talks to the app's own origin (where the engine exposes it).

### Fixed
- Server status label was cut off in the narrow side panel.

## 0.1.0

Initial internal version (as PDI Device Lab): terminal, server manager, device previews, comparison, screenshots, GitHub sync, project profiles.
