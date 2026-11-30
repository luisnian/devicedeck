import type { ReactElement } from "react";
import type { CSSProperties, ReactNode } from "react";
import { BUTTON_PROTRUSION, paddedOuter } from "../devices/geometry";
import type { DeviceProfile, FrameLayout, Rect } from "../devices/types";

interface Props {
  profile: DeviceProfile;
  layout: FrameLayout;
  scale: number;
  showSafeArea: boolean;
  showSystemUi: boolean;
  /** Whether the page opted in with viewport-fit=cover (changes the overlay legend). */
  cover: boolean | undefined;
  children: ReactNode;
}

const P = BUTTON_PROTRUSION;

const px = (r: Rect, dx = 0, dy = 0): CSSProperties => ({ left: r.x + dx, top: r.y + dy, width: r.w, height: r.h });

/** Border radius of a notch so its rounded corners always face the screen interior. */
function notchRadius(profile: DeviceProfile, layout: FrameLayout, r: number): string {
  if (layout.orientation === "portrait") return `0 0 ${r}px ${r}px`;
  return profile.frame.landscapeRotation === "ccw" ? `0 ${r}px ${r}px 0` : `${r}px 0 0 ${r}px`;
}

export function DeviceFrame({ profile, layout, scale, showSafeArea, showSystemUi, cover, children }: Props) {
  const padded = paddedOuter(layout);
  const f = profile.frame;
  const { screen } = layout;
  const landscape = layout.orientation === "landscape";
  const cutoutRect = layout.cutout?.rect;
  const PX = (padded.width - layout.outer.width) / 2; // horizontal padding (wider when a laptop deck overhangs)

  const chassisStyle: CSSProperties = {
    left: PX,
    top: P,
    width: layout.outer.width,
    height: layout.outer.height,
    borderRadius: profile.family === "mac" ? `${layout.bodyRadius}px ${layout.bodyRadius}px 3px 3px` : layout.bodyRadius,
    background: `linear-gradient(145deg, ${f.finish.edge} 0%, ${f.finish.edgeShade} 48%, ${f.finish.edge} 100%)`,
  };

  return (
    <div className="df-box" style={{ width: padded.width * scale, height: padded.height * scale }} data-testid="device-frame" data-device={profile.id} data-orientation={layout.orientation}>
      <div className="df-scale" style={{ width: padded.width, height: padded.height, transform: `scale(${scale})` }}>
        {layout.buttons.map((b, i) => (
          <div
            key={i}
            className={`df-button df-button-${b.kind}`}
            style={{ ...px(b.rect, PX, P), background: `linear-gradient(90deg, ${f.finish.edgeShade}, ${f.finish.edge})` }}
          />
        ))}
        {layout.base && (
          <div className="df-base" data-testid="laptop-base" style={px(layout.base, PX, P)}>
            <LaptopDeck w={layout.base.w} h={layout.base.h} lid={layout.outer.width} finish={f.finish} />
          </div>
        )}
        <div className="df-chassis" style={chassisStyle}>
          <div className="df-bezel" style={{ inset: layout.rim, borderRadius: layout.bodyRadius - layout.rim, background: f.finish.bezel }} />
        </div>

        <div
          className="df-screen"
          style={{ left: PX + screen.x, top: P + screen.y, width: screen.w, height: screen.h, borderRadius: layout.screenRadius, clipPath: `inset(0 round ${layout.screenRadius}px)` }}
          data-testid="device-screen"
        >
          <div className="df-content">{children}</div>

          {showSafeArea && (
            <div className="df-overlay df-safe" aria-hidden="true" data-testid="safe-area-overlay">
              {(["top", "right", "bottom", "left"] as const).map((side) =>
                layout.safeArea[side] > 0 ? (
                  <div key={side} className={`df-safe-band df-safe-${side}`} style={px(layout.safeAreaRects[side])}>
                    <span>{layout.safeArea[side]}</span>
                  </div>
                ) : null,
              )}
              <div className="df-viewport-outline" />
              {!cover && <div className="df-safe-note">env() = 0 · page has no viewport-fit=cover</div>}
            </div>
          )}

          {showSystemUi && layout.statusBar && <StatusBar profile={profile} layout={layout} />}
          {showSystemUi && layout.homeIndicator && (
            <div className="df-home" style={{ ...px(layout.homeIndicator), borderRadius: layout.homeIndicator.h }} />
          )}
        </div>

        {layout.cutout && cutoutRect && (
          <div
            className={`df-cutout df-cutout-${layout.cutout.kind}`}
            data-testid="cutout"
            style={{
              ...px(cutoutRect, PX, P),
              borderRadius: layout.cutout.kind === "island" ? layout.cutout.radius : notchRadius(profile, layout, layout.cutout.radius),
            }}
          >
            {(layout.cutout.kind === "island" || profile.family === "mac") && <span className="df-lens" style={profile.family === "mac" ? { margin: "0 auto", width: 8, height: 8 } : undefined} />}
          </div>
        )}
        {layout.camera && (
          <div
            className="df-camera"
            data-testid="camera"
            style={{ ...px(layout.camera.rect, PX, P), borderRadius: "50%" }}
          />
        )}
        {landscape && null}
      </div>
    </div>
  );
}

function StatusBar({ profile, layout }: { profile: DeviceProfile; layout: FrameLayout }) {
  const bar = layout.statusBar!;
  const cut = layout.cutout;
  // Phones: time on the left "ear", indicators on the right. iPads: time left, indicators right.
  const earInset = profile.family === "iphone" ? 28 : 20;
  const baseline = profile.family === "iphone" ? bar.h - 36 : bar.h / 2 - 7;
  void cut;
  return (
    <div className="df-statusbar" style={{ ...px(bar), fontSize: profile.family === "iphone" ? 15 : 12 }} aria-hidden="true">
      <span className="df-time" style={{ left: earInset, top: Math.max(6, baseline) }}>
        9:41
      </span>
      <span className="df-indicators" style={{ right: earInset, top: Math.max(6, baseline) + 2 }}>
        <svg width="18" height="11" viewBox="0 0 18 11" fill="currentColor">
          <rect x="0" y="7" width="3" height="4" rx=".7" />
          <rect x="5" y="5" width="3" height="6" rx=".7" />
          <rect x="10" y="2.5" width="3" height="8.5" rx=".7" />
          <rect x="15" y="0" width="3" height="11" rx=".7" />
        </svg>
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
          <path d="M8 2.2c2.1 0 4 .8 5.4 2.2l1.1-1.1A9.6 9.6 0 0 0 8 .6a9.6 9.6 0 0 0-6.5 2.7l1.1 1.1A7.7 7.7 0 0 1 8 2.2Zm0 3.2c1.2 0 2.3.5 3.1 1.2l1.1-1.1A6.2 6.2 0 0 0 8 3.8c-1.7 0-3.2.7-4.2 1.7l1.1 1.1A4.5 4.5 0 0 1 8 5.4Zm0 3.1c-.6 0-1.1.2-1.5.6L8 10.6l1.5-1.5c-.4-.4-.9-.6-1.5-.6Z" />
        </svg>
        <svg width="26" height="12" viewBox="0 0 26 12" fill="none">
          <rect x=".6" y=".6" width="22" height="10.8" rx="3.2" stroke="currentColor" opacity=".45" />
          <rect x="2" y="2" width="19" height="8" rx="2" fill="currentColor" />
          <path d="M24 4v4c.8-.3 1.4-1.1 1.4-2S24.800 4.300 24 4Z" fill="currentColor" opacity=".5" />
        </svg>
      </span>
    </div>
  );
}


/**
 * The keyboard deck seen slightly from above: a trapezoid wider at the front, rows of keys,
 * a trackpad and the front lip with its thumb notch. Drawn from scratch, no bitmap.
 */
function LaptopDeck({ w, h, lid, finish }: { w: number; h: number; lid: number; finish: { edge: string; edgeShade: string } }) {
  const over = (w - lid) / 2;
  const deckH = h * 0.8; // the rest is the front lip
  // Left edge of the deck at depth t (0 = hinge, as wide as the lid; 1 = front edge, full width).
  const lx = (t: number) => over * (1 - t);
  const rows: { n: number; t0: number; t1: number; k: number }[] = [
    { n: 15, t0: 0.07, t1: 0.15, k: 0.7 },
    { n: 14, t0: 0.18, t1: 0.3, k: 1 },
    { n: 14, t0: 0.32, t1: 0.44, k: 1 },
    { n: 13, t0: 0.46, t1: 0.58, k: 1 },
    { n: 12, t0: 0.6, t1: 0.72, k: 1 },
  ];
  const keys: ReactElement[] = [];
  rows.forEach((r, ri) => {
    const y0 = r.t0 * deckH;
    const y1 = r.t1 * deckH;
    const inset = 0.045; // keyboard margin inside the deck
    const l0 = lx(r.t0) + (w - 2 * lx(r.t0)) * inset;
    const rr0 = w - lx(r.t0) - (w - 2 * lx(r.t0)) * inset;
    const l1 = lx(r.t1) + (w - 2 * lx(r.t1)) * inset;
    const rr1 = w - lx(r.t1) - (w - 2 * lx(r.t1)) * inset;
    const gap = 0.012;
    for (let i = 0; i < r.n; i++) {
      const a0 = i / r.n;
      const a1 = (i + 1) / r.n - gap;
      const pts = [
        [l0 + (rr0 - l0) * a0, y0],
        [l0 + (rr0 - l0) * a1, y0],
        [l1 + (rr1 - l1) * a1, y1],
        [l1 + (rr1 - l1) * a0, y1],
      ];
      keys.push(<polygon key={`${ri}-${i}`} points={pts.map((p) => p.join(",")).join(" ")} fill="url(#kf)" />);
    }
  });
  const tpT0 = 0.76;
  const tpT1 = 0.98;
  const tp = (t: number, f: number) => lx(t) + (w - 2 * lx(t)) * f;
  const lipY = deckH;
  return (
    <svg className="df-deck" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <linearGradient id="deck" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a1b1e" />
          <stop offset="0.55" stopColor="#25262a" />
          <stop offset="1" stopColor="#2f3034" />
        </linearGradient>
        <linearGradient id="kf" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b0b0d" />
          <stop offset="1" stopColor="#121316" />
        </linearGradient>
        <linearGradient id="lip" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={finish.edge} />
          <stop offset="1" stopColor={finish.edgeShade} />
        </linearGradient>
        <linearGradient id="deckGlow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="rgba(255,255,255,0)" />
          <stop offset="0.5" stopColor="rgba(255,255,255,0.07)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
      </defs>
      {/* deck */}
      <polygon points={`${lx(0)},0 ${w - lx(0)},0 ${w},${deckH} 0,${deckH}`} fill="url(#deck)" />
      <polygon points={`${lx(0)},0 ${w - lx(0)},0 ${w},${deckH} 0,${deckH}`} fill="url(#deckGlow)" />
      {keys}
      {/* trackpad */}
      <polygon
        points={`${tp(tpT0, 0.3)},${tpT0 * deckH} ${tp(tpT0, 0.7)},${tpT0 * deckH} ${tp(tpT1, 0.7)},${tpT1 * deckH} ${tp(tpT1, 0.3)},${tpT1 * deckH}`}
        fill="rgba(255,255,255,0.025)"
        stroke="rgba(255,255,255,0.1)"
        strokeWidth="1"
      />
      {/* front lip */}
      <path d={`M0 ${lipY} H${w} L${w - 5} ${h - 6} Q${w - 8} ${h} ${w - 16} ${h} H16 Q8 ${h} 5 ${h - 6} Z`} fill="url(#lip)" />
      <rect x={w / 2 - w * 0.07} y={lipY} width={w * 0.14} height={(h - lipY) * 0.55} rx="6" fill="rgba(0,0,0,0.32)" />
      <path d={`M0 ${lipY} H${w}`} stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
    </svg>
  );
}
