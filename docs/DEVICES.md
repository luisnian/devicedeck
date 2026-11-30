# Device spec registry

Profiles live in `src/devices/registry.ts` as data. Each carries a `status`:

- **verified** – the display resolution and size were checked against Apple’s published specs (sources listed per profile and shown in the app).
- **concept** – user-defined or unconfirmed. Never presented as official.

Per-field provenance: `apple` (published) · `derived` (computed from published values, e.g. points = pixels ÷ scale) · `approximate` (safe-area insets, bezel, corner radius, cutout geometry) · `user`.

| Device | Viewport (pt) | Pixels | Scale | Status |
|---|---|---|---|---|
| iPhone 12 | 390×844 | 1170×2532 | 3× | verified |
| iPhone 18 Pro | 402×874 | 1206×2622 | 3× | verified (pixels) |
| iPhone 18 Pro Max | 440×956 | 1320×2868 | 3× | verified (pixels) |
| iPad mini | 744×1133 | 1488×2266 | 2× | verified |
| iPad Pro 11″ | 834×1210 | 1668×2420 | 2× | verified |
| iPad Pro 13″ | 1032×1376 | 2064×2752 | 2× | verified |

Safe-area insets, bezels and cutout shapes are **approximations** of real hardware/iOS behaviour and are labelled as such in the spec popover. Re-check Apple’s pages before relying on a number; edit the registry to correct it.

To add a device: add an entry to `DEVICES` (id, display, frame, safeArea, sources) and the tests in `tests/devices.test.ts` will validate its geometry.
