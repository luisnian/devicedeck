# Known limitations

- **Not real Safari.** Previews run in the OS webview (WKWebView on macOS, WebView2 on Windows). Frames and viewports are exact; rendering engine quirks, iOS-only APIs, real touch/gesture physics and the iOS keyboard are not reproduced.
- **Safe-area and bezel values are approximations** (labelled “approximate”). Dynamic Island/notch shapes are stylised.
- **HTTPS** works in Proxy mode. Local servers (`localhost`, private IPs) may use self-signed certificates, which are accepted; public hosts (e.g. `https://example.com`, after enabling external hosts in Settings) are verified against the Mozilla root store, so a corporate/MITM CA is rejected (use Direct mode). `Secure`/`Domain` are stripped from cookies and absolute links to the real origin are rewritten to the proxy so the page keeps working on `http://127.0.0.1`; sites that hard-code other origins, use HSTS preload-only behaviour or depend on third-party cookies may still misbehave.
- **Simulated location** replaces `navigator.geolocation` and the `geolocation` permission query only; it does not affect IP-based location, Wi-Fi/Bluetooth APIs or native app geolocation.
- **Laptop window mode** is an approximation: the menu bar (37 pt), title bar (28 pt) and traffic lights are drawn from typical macOS sizes, there is no Dock, and window content never exceeds the desktop area. It shows the web content, not a native Tauri window (no native menus, title-bar overlay or WKWebView-specific behaviour).
- **Compressed upstream responses** are requested uncompressed; a server that ignores that has HTML left un-rewritten.
- **Third-party cookies/storage inside iframes** may be restricted by the webview.
- **Screenshots** are rendered from the DOM (`html-to-image`): inner scroll containers keep their top position, and some CSS (backdrop-filter, cross-origin images/fonts, video, canvas/WebGL) can render differently.
- **Touch emulation** is synthesised from the mouse (touch events + drag scroll); no multi-touch/pinch.
- Status bar and home indicator are decorative overlays, not iOS.
- The terminal has the user’s full OS permissions.
- Installers were not built or run on macOS/Windows in the development environment (Linux); see docs/BUILD.md and run the manual checklist.

- Tras recargar la interfaz (solo desarrollo) todas las sesiones PTY vivas se reasocian al proyecto activo; los contextos en segundo plano no se reconstruyen.
- La barra de menús simulada del Mac (File/Edit…) y los nombres de lugares predefinidos no se traducen.
- **Preview targets**: only loopback hosts (`localhost`, `127.0.0.0/8`, `::1`) are previewed by default. Private-network and public hosts need “external hosts” in Settings; link-local addresses (`169.254.0.0/16`, `fe80::/10`, e.g. cloud metadata) are always refused. Names other than `localhost`/`*.localhost` are classified as public and are not re-checked after DNS resolution (known gap, tracked in docs/PUBLIC_RELEASE_AUDIT.md).
- The preview proxy only answers requests whose `Host` is its own loopback address (blocks DNS-rebinding pages). It has no per-session secret, so another process running as you can still talk to it.
