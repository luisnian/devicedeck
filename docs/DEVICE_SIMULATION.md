# Device simulation

DeviceDeck shows your page in a frame sized like an Apple device. It is a **simulation inside your system's web engine**, not a physical or iOS device.

## What each value is

Every profile in `src/devices/registry.ts` labels its data:

| Kind | Meaning | Examples |
|---|---|---|
| Official (`apple`) | Taken from Apple's published specifications | Pixel resolution, sizes |
| Calculated (`derived`) | Computed from official values | CSS viewport = pixels ÷ scale |
| Approximate | Estimated, not published as web-facing values | Safe-area insets, bezel, corner radius, Dynamic Island shape, buttons |
| Simulated | Injected by DeviceDeck | `env(safe-area-inset-*)`, touch events, User-Agent, geolocation |
| User | Entered by you | Custom profile (shown as *Concept*) |

Checked on 2026-12-01 against Apple's page: iPhone 18 Pro 2622×1206 px and iPhone 18 Pro Max 2868×1320 px (460 ppi). The other profiles were checked when added (sources are linked in the app) and have **not been re-verified in this audit**. Physical dimensions and safe-area values for the 18 series are not confirmed from Apple's web-facing documentation and are carried over from the previous generation.

## Engine differences

| | macOS | Windows | Real iOS Safari |
|---|---|---|---|
| Engine | WKWebView (WebKit) | WebView2 (Chromium) | Mobile Safari (WebKit) |
| Closeness to iOS | Close, not identical | Different engine: CSS/JS support and rendering can differ | — |
| User-Agent | Set per device | Set per device (the engine stays Chromium) | Real |

## Not reproduced or only approximated

- Real touch input and gestures: emulated with mouse events; no multi-touch.
- On-screen keyboard and its effect on the viewport.
- Dynamic toolbar / `100vh` / `dvh` behaviour, overscroll and momentum.
- iOS font rendering and system UI, permission prompts, Safari features, PWA install behaviour.
- Performance, GPU and memory limits of real hardware.
- Dark mode / accessibility settings of the device.

Test on real hardware before shipping. Integrating official Apple simulators on macOS is a possible future option, deliberately not a requirement (it would make Xcode mandatory).
