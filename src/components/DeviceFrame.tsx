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

  const chassisStyle: CSSProperties = {
    left: P,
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
            style={{ ...px(b.rect, P, P), background: `linear-gradient(90deg, ${f.finish.edgeShade}, ${f.finish.edge})` }}
          />
        ))}
        {layout.base && (
          <div
            className="df-base"
            data-testid="laptop-base"
            style={{ ...px(layout.base, P, P), background: `linear-gradient(180deg, ${f.finish.edge}, ${f.finish.edgeShade})` }}
          >
            <span className="df-base-groove" />
          </div>
        )}
        <div className="df-chassis" style={chassisStyle}>
          <div className="df-bezel" style={{ inset: layout.rim, borderRadius: layout.bodyRadius - layout.rim, background: f.finish.bezel }} />
        </div>

        <div
          className="df-screen"
          style={{ left: P + screen.x, top: P + screen.y, width: screen.w, height: screen.h, borderRadius: layout.screenRadius, clipPath: `inset(0 round ${layout.screenRadius}px)` }}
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
              ...px(cutoutRect, P, P),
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
            style={{ ...px(layout.camera.rect, P, P), borderRadius: "50%" }}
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
