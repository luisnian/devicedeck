# Build instructions

Installers must be built **on the target OS** (Tauri does not cross-compile bundles).

## Common
```bash
npm install
npm run build:agent   # regenerates src-tauri/assets/agent.js (also run by tauri build)
npm run tauri build
```

## macOS (DMG + .app)
Prereqs: Xcode Command Line Tools, Rust (`rustup`), Node 20+.
```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri build -- --target aarch64-apple-darwin      # Apple Silicon
npm run tauri build -- --target x86_64-apple-darwin       # Intel
npm run tauri build -- --target universal-apple-darwin    # both
```
Output: `src-tauri/target/<target>/release/bundle/{dmg,macos}/`.
For distribution outside your own Mac, sign and notarize (`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`). Unsigned builds need right-click → Open the first time.

## Windows (NSIS + MSI)
Prereqs: Visual Studio Build Tools (C++), WebView2 runtime, Rust (MSVC toolchain), Node 20+. For MSI, WiX is downloaded automatically by Tauri.
```powershell
npm run tauri build
```
Output: `src-tauri\target\release\bundle\{nsis,msi}\`. Unsigned installers trigger SmartScreen.

## Linux (development only)
Needs `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`.
