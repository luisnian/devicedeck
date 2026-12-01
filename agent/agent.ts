/**
 * DeviceDeck preview agent.
 *
 * Injected by the local preview proxy into every HTML page shown in a device
 * frame. It runs *inside* the previewed page and cooperates with the host UI
 * through `postMessage`:
 *
 *  - applies device identity (User-Agent, platform, maxTouchPoints),
 *  - drives the `--dd-sai-*` variables that the proxy substituted for
 *    `env(safe-area-inset-*)`, honouring `viewport-fit=cover`,
 *  - emulates touch from mouse input,
 *  - reports navigation state and handles back / forward / reload,
 *  - captures the visible viewport as a PNG.
 */
import { runAudit } from "./audit";
import { toPng } from "html-to-image";

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
interface AgentConfig {
  insets: Insets;
  touch: boolean;
  userAgent?: string | null;
  platform?: string | null;
  maxTouchPoints?: number;
  devicePixelRatio?: number;
  geo?: { lat: number; lon: number; accuracy: number } | null;
}

declare global {
  interface Window {
    __DEVICEDECK_CONFIG__?: Partial<AgentConfig>;
    __PDI_AGENT__?: boolean;
  }
}

const MARK = "__devicedeck";

(function main() {
  if (window.__PDI_AGENT__) return;
  window.__PDI_AGENT__ = true;

  let config: AgentConfig = {
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
    touch: false,
    maxTouchPoints: 0,
    devicePixelRatio: 1,
    ...(window.__DEVICEDECK_CONFIG__ ?? {}),
  };

  // The host app is the only legitimate receiver. Pin messages to its origin
  // when the browser tells us what it is (Chromium, WebKit); fall back to "*"
  // elsewhere (Firefox has no ancestorOrigins).
  const hostOrigin = (() => {
    const o = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins?.[0];
    return o && o !== "null" ? o : null;
  })();

  const post = (msg: Record<string, unknown>) => {
    try {
      window.parent.postMessage({ [MARK]: 1, ...msg }, hostOrigin ?? "*");
    } catch {
      /* parent gone */
    }
  };

  // ── device identity ────────────────────────────────────────────────
  function applyIdentity() {
    const define = (key: string, value: unknown) => {
      try {
        Object.defineProperty(navigator, key, { get: () => value, configurable: true });
      } catch {
        /* some engines forbid it */
      }
    };
    if (config.userAgent) {
      define("userAgent", config.userAgent);
      define("appVersion", config.userAgent.replace(/^Mozilla\//, ""));
      define("vendor", "Apple Computer, Inc.");
    }
    if (config.platform) define("platform", config.platform);
    if (typeof config.maxTouchPoints === "number") define("maxTouchPoints", config.maxTouchPoints);
  }

  // ── safe-area variables ────────────────────────────────────────────
  function usesViewportFitCover(): boolean {
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="viewport" i]');
    for (const m of Array.from(metas)) if (/viewport-fit\s*=\s*cover/i.test(m.content)) return true;
    return false;
  }

  function applyInsets() {
    const cover = usesViewportFitCover();
    const i = cover ? config.insets : { top: 0, right: 0, bottom: 0, left: 0 };
    const s = document.documentElement.style;
    s.setProperty("--dd-sai-top", `${i.top}px`);
    s.setProperty("--dd-sai-right", `${i.right}px`);
    s.setProperty("--dd-sai-bottom", `${i.bottom}px`);
    s.setProperty("--dd-sai-left", `${i.left}px`);
    return cover;
  }

  // ── simulated geolocation ──────────────────────────────────────────
  const realGeo = navigator.geolocation;
  const realQuery = navigator.permissions?.query?.bind(navigator.permissions);
  const watchers = new Map<number, PositionCallback>();
  let watchId = 0;
  const fakeGeo: Geolocation = {
    getCurrentPosition(ok) {
      setTimeout(() => ok(makePosition()), 0);
    },
    watchPosition(ok) {
      const id = ++watchId;
      watchers.set(id, ok);
      setTimeout(() => ok(makePosition()), 0);
      return id;
    },
    clearWatch(id: number) {
      watchers.delete(id);
    },
  };
  function makePosition(): GeolocationPosition {
    const g = config.geo!;
    const coords = {
      latitude: g.lat,
      longitude: g.lon,
      accuracy: g.accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON() {
        return { latitude: g.lat, longitude: g.lon, accuracy: g.accuracy };
      },
    };
    return { coords, timestamp: Date.now(), toJSON: () => ({ coords: coords.toJSON(), timestamp: Date.now() }) } as GeolocationPosition;
  }
  function applyGeo() {
    const on = !!config.geo;
    try {
      Object.defineProperty(navigator, "geolocation", { get: () => (on ? fakeGeo : realGeo), configurable: true });
      if (realQuery && navigator.permissions) {
        navigator.permissions.query = (d: PermissionDescriptor) =>
          on && d?.name === "geolocation"
            ? Promise.resolve({ state: "granted", name: "geolocation", onchange: null, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true } as unknown as PermissionStatus)
            : realQuery(d);
      }
    } catch {
      /* engine forbids overriding */
    }
    if (on) watchers.forEach((cb) => cb(makePosition()));
  }

  // ── touch emulation ────────────────────────────────────────────────
  const SCROLLBAR_STYLE_ID = "__dd_touch_style";
  let touchOn = false;
  let down: { x: number; y: number; lastX: number; lastY: number; moved: boolean; target: Element; scroller: Element | null } | null = null;
  let suppressClick = false;

  function findScroller(el: Element | null): Element | null {
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const canY = /(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight;
      const canX = /(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth;
      if (canY || canX) return n;
    }
    return document.scrollingElement;
  }

  function touchPoint(target: Element, x: number, y: number) {
    return {
      identifier: 1,
      target,
      clientX: x,
      clientY: y,
      pageX: x + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x,
      screenY: y,
      radiusX: 11.5,
      radiusY: 11.5,
      rotationAngle: 0,
      force: 1,
    };
  }

  function fireTouch(type: "touchstart" | "touchmove" | "touchend", target: Element, x: number, y: number): boolean {
    const t = touchPoint(target, x, y);
    const list = type === "touchend" ? [] : [t];
    const ev = new Event(type, { bubbles: true, cancelable: true, composed: true });
    Object.defineProperties(ev, {
      touches: { value: list },
      targetTouches: { value: list },
      changedTouches: { value: [t] },
      altKey: { value: false },
      ctrlKey: { value: false },
      metaKey: { value: false },
      shiftKey: { value: false },
    });
    return target.dispatchEvent(ev);
  }

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    down = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, target, scroller: findScroller(target) };
    fireTouch("touchstart", target, e.clientX, e.clientY);
  };
  const onMouseMove = (e: MouseEvent) => {
    if (!down) return;
    if (e.buttons === 0) {
      down = null;
      return;
    }
    const dx = e.clientX - down.lastX;
    const dy = e.clientY - down.lastY;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
    if (!down.moved) return;
    e.preventDefault(); // no text selection while panning
    const notCancelled = fireTouch("touchmove", down.target, e.clientX, e.clientY);
    if (notCancelled && down.scroller) down.scroller.scrollBy({ left: -dx, top: -dy, behavior: "instant" as ScrollBehavior });
    down.lastX = e.clientX;
    down.lastY = e.clientY;
  };
  const onMouseUp = (e: MouseEvent) => {
    if (!down) return;
    fireTouch("touchend", down.target, e.clientX, e.clientY);
    suppressClick = down.moved;
    down = null;
  };
  const onClickCapture = (e: MouseEvent) => {
    if (suppressClick) {
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  function setTouch(on: boolean) {
    if (on === touchOn) return;
    touchOn = on;
    if (on) {
      if (!("ontouchstart" in window)) {
        try {
          Object.defineProperty(window, "ontouchstart", { value: null, writable: true, configurable: true });
          Object.defineProperty(document, "ontouchstart", { value: null, writable: true, configurable: true });
        } catch {
          /* ignore */
        }
      }
      window.addEventListener("mousedown", onMouseDown, true);
      window.addEventListener("mousemove", onMouseMove, true);
      window.addEventListener("mouseup", onMouseUp, true);
      window.addEventListener("click", onClickCapture, true);
      if (!document.getElementById(SCROLLBAR_STYLE_ID)) {
        const st = document.createElement("style");
        st.id = SCROLLBAR_STYLE_ID;
        st.textContent = "html{scrollbar-width:none}::-webkit-scrollbar{display:none}";
        (document.head ?? document.documentElement).appendChild(st);
      }
    } else {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("click", onClickCapture, true);
      document.getElementById(SCROLLBAR_STYLE_ID)?.remove();
      down = null;
    }
  }

  // ── navigation reporting ───────────────────────────────────────────
  type NavApi = { canGoBack?: boolean; canGoForward?: boolean };
  let lastReport = "";
  function report(force = false) {
    const nav = (window as unknown as { navigation?: NavApi }).navigation;
    const canGoBack = nav && typeof nav.canGoBack === "boolean" ? nav.canGoBack : history.length > 1;
    const canGoForward = nav && typeof nav.canGoForward === "boolean" ? nav.canGoForward : false;
    const cover = usesViewportFitCover();
    const payload = { type: "nav", url: location.href, title: document.title, canGoBack, canGoForward, cover };
    const key = JSON.stringify(payload);
    if (!force && key === lastReport) return;
    lastReport = key;
    post(payload);
  }

  for (const fn of ["pushState", "replaceState"] as const) {
    const orig = history[fn];
    history[fn] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const r = orig.apply(this, args);
      queueMicrotask(() => report());
      return r;
    } as History["pushState"];
  }
  window.addEventListener("popstate", () => report());
  window.addEventListener("hashchange", () => report());
  window.addEventListener("pagehide", () => post({ type: "unload" }));

  // ── screenshot ─────────────────────────────────────────────────────
  /** Freeze animations/transitions/caret and wait for fonts so repeated captures match. */
  async function stabilize(): Promise<() => void> {
    const style = document.createElement("style");
    style.setAttribute("data-devicedeck-stable", "");
    style.textContent = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}";
    document.head.appendChild(style);
    try {
      await document.fonts?.ready;
    } catch {
      /* fonts API unavailable */
    }
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    return () => style.remove();
  }

  async function capture(id: string, pixelRatio: number, stable = false) {
    const release = stable ? await stabilize() : null;
    try {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const cs = getComputedStyle(document.documentElement);
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const isClear = (c: string) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
      const background = !isClear(bodyBg) ? bodyBg : !isClear(cs.backgroundColor) ? cs.backgroundColor : "#ffffff";
      // Capture <body> shifted by the scroll offset rather than transforming <html>:
      // position:fixed elements then stay pinned to the captured viewport.
      const dataUrl = await toPng(document.body, {
        width,
        height,
        pixelRatio,
        backgroundColor: background,
        cacheBust: false,
        style: {
          position: "relative",
          top: `${-window.scrollY}px`,
          left: `${-window.scrollX}px`,
          margin: "0",
          width: `${width}px`,
        },
      });
      post({ type: "capture-result", id, ok: true, dataUrl, width, height, pixelRatio });
    } catch (err) {
      post({ type: "capture-result", id, ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      release?.();
    }
  }

  // ── commands from the host ─────────────────────────────────────────
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window.parent) return;
    if (hostOrigin && e.origin !== hostOrigin) return;
    const m = e.data as { [MARK]?: number; type?: string; [k: string]: unknown } | null;
    if (!m || m[MARK] !== 1) return;
    switch (m.type) {
      case "config": {
        const c = m.config as Partial<AgentConfig>;
        config = { ...config, ...c, insets: { ...config.insets, ...(c.insets ?? {}) } };
        applyIdentity();
        applyGeo();
        post({ type: "config-applied", cover: applyInsets() });
        setTouch(!!config.touch);
        break;
      }
      case "reload":
        location.reload();
        break;
      case "back":
        history.back();
        break;
      case "forward":
        history.forward();
        break;
      case "navigate":
        if (typeof m.url === "string") location.assign(m.url);
        break;
      case "capture":
        void capture(String(m.id), Number(m.pixelRatio) || 1, m.stable === true);
        break;
      case "audit":
        try {
          post({ type: "audit-result", id: String(m.id), ok: true, result: runAudit() });
        } catch (err) {
          post({ type: "audit-result", id: String(m.id), ok: false, error: err instanceof Error ? err.message : String(err) });
        }
        break;
      case "ping":
        report(true);
        break;
    }
  });

  // ── boot ───────────────────────────────────────────────────────────
  applyIdentity();
  applyGeo();
  applyInsets();
  const reapply = () => {
    const cover = applyInsets();
    post({ type: "config-applied", cover });
  };
  new MutationObserver(() => applyInsets()).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["content", "style"] });
  document.addEventListener("DOMContentLoaded", reapply);
  window.addEventListener("load", () => {
    reapply();
    report(true);
  });
  setTouch(!!config.touch);
  post({ type: "hello", url: location.href });
  report(true);
  new MutationObserver(() => report()).observe(document.querySelector("title") ?? document.documentElement, { childList: true, subtree: true, characterData: true });
})();
