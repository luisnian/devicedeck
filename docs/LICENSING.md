# Licensing decision

**Chosen: MIT** (owner delegated the choice on 2026-11-30; the owner can still change it before the first public release).

## Options considered

| | MIT | Apache-2.0 | GPL-3.0 / AGPL | Source-available (no OSS licence) |
|---|---|---|---|---|
| Others may use, modify, sell | Yes | Yes | Yes, but derivatives must stay open | Limited by your terms |
| Patent grant from contributors | No (implicit at best) | Yes, explicit | Yes | Your terms |
| Notice required in copies | Copyright + licence text | Plus NOTICE file and change notes | Full source offer | — |
| Fits Tauri / Rust / React ecosystem | Yes (most deps are MIT) | Yes | Possible, narrows adoption | n/a |
| Cost to the owner | Minimal; anyone may fork closed | Slightly more paperwork; patent protection | Forks must stay open, fewer corporate users | Not "open source" |

MIT is the simplest choice and matches the ecosystem. Apache-2.0 is the better one if you expect contributions from companies or want an explicit patent grant; switching later requires every contributor's consent, so decide before accepting outside contributions.

## Dependency licences (checked 2026-11-30 from `Cargo.lock` / `node_modules`)

- Rust, 514 crates: almost all MIT and/or Apache-2.0 (also Unicode-3.0, Zlib, Unlicense, BSD-3-Clause, ISC). **7 are MPL-2.0** (`cssparser`, `cssparser-macros`, `dtoa-short`, `option-ext`, `selectors`; transitive via Tauri). MPL-2.0 is file-level copyleft: using it unmodified in a binary is compatible with MIT; modifications to those files must be shared.
- npm (installed tree): MIT, ISC, Apache-2.0, BSD, one CC-BY-4.0 (`caniuse-lite` data, dev-only), one MIT-0.
- No GPL/AGPL dependency found. This is a metadata check, not a legal review; no licence text audit was done.
- Redistributed installers should ship a third-party notices file (TODO, tracked in the checklist).
