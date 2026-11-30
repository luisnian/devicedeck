# Known limitations

- **Not real Safari.** Previews run in the OS webview (WKWebView on macOS, WebView2 on Windows). Frames and viewports are exact; rendering engine quirks, iOS-only APIs, real touch/gesture physics and the iOS keyboard are not reproduced.
- **Safe-area and bezel values are approximations** (labelled “approximate”). Dynamic Island/notch shapes are stylised.
- **HTTPS dev servers** are not supported in Proxy mode (use Direct mode: no safe-area/touch/UA/screenshots).
- **Compressed upstream responses** are requested uncompressed; a server that ignores that has HTML left un-rewritten.
- **Third-party cookies/storage inside iframes** may be restricted by the webview.
- **Screenshots** are rendered from the DOM (`html-to-image`): inner scroll containers keep their top position, and some CSS (backdrop-filter, cross-origin images/fonts, video, canvas/WebGL) can render differently.
- **Touch emulation** is synthesised from the mouse (touch events + drag scroll); no multi-touch/pinch.
- Status bar and home indicator are decorative overlays, not iOS.
- The terminal has the user’s full OS permissions.
- Installers were not built or run on macOS/Windows in the development environment (Linux); see docs/BUILD.md and run the manual checklist.
