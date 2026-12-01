# Responsive audit and visual regression

Both live in the **Checks** dialog (toolbar). They need Proxy preview mode and a loaded page.

## Responsive audit (v1)

Runs inside each previewed device and reports, per device:

| Level | Meaning | Examples |
|---|---|---|
| Confirmed | Direct measurement | The page scrolls sideways (scrollWidth > viewport) |
| Possible | Looks wrong, may be intentional | Element past the viewport edge; text clipped by `overflow:hidden` |
| Advice | Guideline, not a bug | Touch target under 44x44; no `<meta name="viewport">` |

Limits: it sees the current rendered state only (no scrolling, menus or other breakpoints), cannot tell off-canvas menus or carousels from mistakes, caps findings per kind, and "no findings" does not prove a page is fine.

## Visual regression (foundation)

1. **Save baseline**: captures every open device (animations/transitions frozen, fonts awaited, 2 frames settled).
2. Change your code. **Compare** captures again and diffs pixel by pixel per device.
3. Images are stored in `<screenshots folder>/<project>/visual/{baseline,current,diff}/`; the last result summary is kept in settings per project.

A baseline is keyed by page path + device (+ landscape). Comparison tolerates anti-aliasing and 1 px edge shifts (YIQ distance with a 3x3 neighbourhood check, both directions). A device counts as changed above 0.1 % of pixels.

What it does **not** handle (shows up as a change): shifts of 2 px or more, different fonts, different OS or display scaling, dates, ads, carousels, video, random content. Only the first screen is compared. Baselines made on another computer are not comparable. Different image size is reported as "not comparable" rather than diffed.
