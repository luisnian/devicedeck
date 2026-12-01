/**
 * Responsive audit, run inside the previewed page.
 *
 * Findings have a level that says how much to trust them:
 *  - confirmed: a direct measurement (the page scrolls sideways).
 *  - possible:  the layout looks wrong but may be intentional (off-canvas menu,
 *               carousel, clipped text with a reveal).
 *  - advice:    a guideline, not a defect (touch target size, no viewport tag).
 *
 * Nothing here knows about the intent of the page, so "possible" and "advice"
 * must never be presented as confirmed bugs.
 */
export type AuditLevel = "confirmed" | "possible" | "advice";
export type AuditKind = "overflow" | "offscreen" | "clipped" | "small-target" | "no-viewport-meta";

export interface AuditFinding {
  kind: AuditKind;
  level: AuditLevel;
  selector?: string;
  detail: string;
  rect?: { x: number; y: number; w: number; h: number };
}

export interface AuditResult {
  url: string;
  viewport: { w: number; h: number };
  scroll: { w: number; h: number };
  findings: AuditFinding[];
  /** True when a category hit its cap and more elements were skipped. */
  truncated: boolean;
}

const MAX_PER_KIND = 12;
const MAX_ELEMENTS = 4000;
const TARGET_MIN = 44; // Apple HIG minimum touch target, in points

function selectorOf(el: Element): string {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.nodeType === 1 && parts.length < 4 && cur !== document.documentElement) {
    let part = cur.tagName.toLowerCase();
    if (cur.id) {
      parts.unshift(`#${CSS.escape(cur.id)}`);
      break;
    }
    const cls = typeof cur.className === "string" ? cur.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    if (cls.length) part += "." + cls.map((c) => CSS.escape(c)).join(".");
    parts.unshift(part);
    cur = cur.parentElement;
  }
  return parts.join(" > ");
}

const clipsX = (cs: CSSStyleDeclaration) => cs.overflowX !== "visible";

function clippedByAncestor(el: Element): boolean {
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    if (clipsX(getComputedStyle(p))) return true;
  }
  return false;
}

export function runAudit(): AuditResult {
  const doc = document.documentElement;
  const vw = doc.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const findings: AuditFinding[] = [];
  let truncated = false;
  const counts: Record<string, number> = {};
  const add = (f: AuditFinding): boolean => {
    counts[f.kind] = (counts[f.kind] ?? 0) + 1;
    if (counts[f.kind] > MAX_PER_KIND) {
      truncated = true;
      return false;
    }
    findings.push(f);
    return true;
  };

  // 1. Sideways scrolling: the page is wider than the viewport.
  const scrollW = Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0);
  const userScrolls = ![getComputedStyle(doc).overflowX, document.body ? getComputedStyle(document.body).overflowX : "visible"].some((o) => o === "hidden" || o === "clip");
  if (scrollW > vw + 1 && userScrolls) {
    add({ kind: "overflow", level: "confirmed", detail: `The page is ${scrollW}px wide in a ${vw}px viewport (+${scrollW - vw}px); it scrolls sideways.` });
  } else if (scrollW > vw + 1) {
    add({ kind: "overflow", level: "possible", detail: `Content is ${scrollW}px wide in a ${vw}px viewport but horizontal overflow is hidden on <html>/<body>; the extra ${scrollW - vw}px is cut off.` });
  }

  // 2-4. Per-element checks.
  const all = Array.from(document.body?.querySelectorAll("*") ?? []);
  if (all.length > MAX_ELEMENTS) truncated = true;
  const offscreen = new Set<Element>();
  for (const el of all.slice(0, MAX_ELEMENTS)) {
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const rect = { x: Math.round(r.left), y: Math.round(r.top + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };

    // Elements sticking out of the viewport sideways (outermost offender only).
    if ((r.right > vw + 1 || r.left < -1) && cs.position !== "fixed" && !clippedByAncestor(el)) {
      const parent = el.parentElement;
      if (!(parent && offscreen.has(parent))) {
        offscreen.add(el);
        const side = r.right > vw + 1 ? `ends ${Math.round(r.right - vw)}px past the right edge` : `starts ${Math.round(-r.left)}px past the left edge`;
        add({ kind: "offscreen", level: "possible", selector: selectorOf(el), detail: `Element ${side} (${rect.w}px wide). May be intentional (off-canvas menu, carousel).`, rect });
      } else offscreen.add(el);
    }

    // Text cut off by overflow:hidden without an ellipsis.
    if (cs.overflowX === "hidden" && cs.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && el.textContent?.trim()) {
      add({ kind: "clipped", level: "possible", selector: selectorOf(el), detail: `Content is ${el.scrollWidth}px wide inside a ${el.clientWidth}px box with overflow hidden. May be intentional.`, rect });
    }

    // Touch targets smaller than 44pt.
    const tag = el.tagName.toLowerCase();
    const interactive = tag === "button" || (tag === "a" && el.hasAttribute("href")) || tag === "select" || tag === "textarea" || (tag === "input" && (el as HTMLInputElement).type !== "hidden") || el.getAttribute("role") === "button";
    if (interactive && (r.width < TARGET_MIN || r.height < TARGET_MIN)) {
      const inlineText = tag === "a" && cs.display === "inline"; // links inside running text are exempt
      if (!inlineText) add({ kind: "small-target", level: "advice", selector: selectorOf(el), detail: `Touch target is ${rect.w}×${rect.h}px; Apple recommends at least ${TARGET_MIN}×${TARGET_MIN}pt.`, rect });
    }
  }

  // 5. No viewport meta: a phone would lay the page out at ~980px and shrink it.
  if (!document.querySelector('meta[name="viewport"]')) {
    add({ kind: "no-viewport-meta", level: "advice", detail: "No <meta name=\"viewport\"> tag. Real phones lay such pages out at about 980px wide and scale them down; this preview does not do that." });
  }

  return { url: location.href, viewport: { w: vw, h: vh }, scroll: { w: scrollW, h: Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0) }, findings, truncated };
}
