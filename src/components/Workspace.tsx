import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { devicesByFamily } from "../devices/registry";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_PRESETS,
  clampZoom,
  describeDisplay,
  fitScale,
  layoutFrame,
  paddedOuter,
  resolveScale,
  stepZoom,
  toggleOrientation,
  zoomLabel,
} from "../devices/geometry";
import type { DeviceProfile } from "../devices/types";
import { useClickOutside, useElementSize } from "../hooks";
import { GEO_PRESETS } from "../state/settings";
import { ScreenContent } from "./ScreenContent";
import { centerWindow, desktopArea, windowPresets } from "../devices/window";
import { getBackend } from "../lib/bridge";
import { postToAll } from "../lib/previewBus";
import { shortUrl } from "../lib/url";
import { useApp } from "../state/app";
import { DeviceFrame } from "./DeviceFrame";
import {
  IconBack,
  IconCamera,
  IconChevron,
  IconForward,
  IconGear,
  IconInfo,
  IconLayout1,
  IconLayout2,
  IconLayout3,
  IconPhone,
  IconReload,
  IconRotate,
  IconShield,
  IconStatusBar,
  IconLaptop,
  IconPin,
  IconTablet,
  IconTouch,
} from "./Icons";
import { PreviewFrame } from "./PreviewFrame";

function Badge({ profile }: { profile: DeviceProfile }) {
  return (
    <span className={`badge badge-${profile.status}`} title={profile.note} data-testid="spec-badge">
      {profile.status === "verified" ? "Verified" : "Concept"}
    </span>
  );
}

// ───────────── device picker ─────────────

function DevicePicker({ index }: { index: number }) {
  const slot = useApp((s) => s.settings.devices.slots[index]);
  const update = useApp((s) => s.update);
  const slotProfile = useApp((s) => s.slotProfile);
  const profile = slotProfile(index);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const groups = devicesByFamily();
  const [custom, setCustom] = useState(slot.custom ?? { width: 393, height: 852, dpr: 3 });

  const choose = (id: string) => {
    update((s) => {
      s.devices.slots[index].deviceId = id;
    });
    setOpen(false);
  };

  return (
    <div className="popover-host" ref={ref}>
      <button className="btn btn-select" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} data-testid={`device-select-${index}`}>
        {profile.family === "iphone" ? <IconPhone /> : profile.family === "mac" ? <IconLaptop /> : <IconTablet />}
        <span className="btn-label">{profile.name}</span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div className="popover device-menu" role="listbox">
          {(["iphone", "ipad", "mac"] as const).map((fam) => (
            <div key={fam}>
              <div className="menu-heading">{fam === "iphone" ? "iPhone" : fam === "ipad" ? "iPad" : "Mac"}</div>
              {groups[fam].map((d) => (
                <button
                  key={d.id}
                  role="option"
                  aria-selected={slot.deviceId === d.id}
                  className={`menu-item ${slot.deviceId === d.id ? "is-active" : ""}`}
                  onClick={() => choose(d.id)}
                  data-testid={`device-option-${d.id}`}
                >
                  <span className="menu-main">{d.name}</span>
                  <span className="menu-sub">
                    {d.display.widthPt}×{d.display.heightPt} · @{d.display.dpr}x
                  </span>
                  <Badge profile={d} />
                </button>
              ))}
            </div>
          ))}
          <div className="menu-heading">Custom (concept)</div>
          <div className="custom-device">
            {(["width", "height", "dpr"] as const).map((k) => (
              <label key={k}>
                <span>{k === "dpr" ? "DPR" : k === "width" ? "W (pt)" : "H (pt)"}</span>
                <input
                  type="number"
                  value={custom[k]}
                  min={k === "dpr" ? 1 : 200}
                  max={k === "dpr" ? 4 : 3000}
                  step={k === "dpr" ? 0.5 : 1}
                  onChange={(e) => setCustom({ ...custom, [k]: Number(e.target.value) })}
                  data-testid={`custom-${k}`}
                />
              </label>
            ))}
            <button
              className="btn btn-small"
              onClick={() => {
                update((s) => {
                  s.devices.slots[index].deviceId = "custom";
                  s.devices.slots[index].custom = { ...custom };
                });
                setOpen(false);
              }}
              data-testid="custom-apply"
            >
              Use
            </button>
          </div>
          <p className="menu-note">Custom sizes are never presented as Apple specifications.</p>
        </div>
      )}
    </div>
  );
}

// ───────────── zoom ─────────────

function ZoomControl({ index, scale }: { index: number; scale: number }) {
  const zoom = useApp((s) => s.settings.devices.slots[index].zoom);
  const update = useApp((s) => s.update);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const set = (z: "fit" | number) => update((s) => void (s.devices.slots[index].zoom = z));
  const current = zoom === "fit" ? scale : zoom;

  return (
    <div className="zoom" ref={ref}>
      <button className="btn btn-icon" aria-label="Zoom out" onClick={() => set(stepZoom(current, -1))} data-testid={`zoom-out-${index}`}>
        −
      </button>
      <button className="btn btn-select zoom-value" onClick={() => setOpen(!open)} data-testid={`zoom-value-${index}`}>
        {zoomLabel(zoom, scale)}
        <IconChevron size={12} />
      </button>
      <button className="btn btn-icon" aria-label="Zoom in" onClick={() => set(stepZoom(current, 1))} data-testid={`zoom-in-${index}`}>
        +
      </button>
      {open && (
        <div className="popover zoom-menu">
          <button className={`menu-item ${zoom === "fit" ? "is-active" : ""}`} onClick={() => (set("fit"), setOpen(false))} data-testid="zoom-fit">
            Fit to window
          </button>
          {ZOOM_PRESETS.map((z) => (
            <button key={z} className={`menu-item ${zoom === z ? "is-active" : ""}`} onClick={() => (set(z), setOpen(false))} data-testid={`zoom-${z * 100}`}>
              {z * 100}%
            </button>
          ))}
          <label className="zoom-custom">
            <span>Custom</span>
            <input
              type="number"
              min={MIN_ZOOM * 100}
              max={MAX_ZOOM * 100}
              step={5}
              defaultValue={Math.round(current * 100)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  set(clampZoom(Number((e.target as HTMLInputElement).value) / 100));
                  setOpen(false);
                }
              }}
              data-testid="zoom-custom"
            />
            <span>%</span>
          </label>
        </div>
      )}
    </div>
  );
}

function WindowControl({ index }: { index: number }) {
  const profile = useApp((s) => s.slotProfile(index));
  const win = useApp((s) => s.settings.devices.slots[index].window ?? null);
  const update = useApp((s) => s.update);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const [cw, setCw] = useState("1280");
  const [ch, setCh] = useState("800");
  if (profile.family !== "mac") return null;
  const screen = { width: profile.display.widthPt, height: profile.display.heightPt };
  const { maxContent } = desktopArea(screen);
  const set = (w: number, h: number) => {
    update((s) => void (s.devices.slots[index].window = centerWindow(w, h, screen)));
    setOpen(false);
  };
  return (
    <div className="popover-host" ref={ref}>
      <button className="btn btn-select" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} data-testid={`window-button-${index}`}>
        <IconLaptop />
        <span className="btn-label">{win ? `Window ${win.w}×${win.h}` : "Full screen"}</span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div className="popover window-menu" role="menu" data-testid="window-menu">
          <button
            className={`menu-item ${!win ? "is-active" : ""}`}
            onClick={() => {
              update((s) => void (s.devices.slots[index].window = null));
              setOpen(false);
            }}
            data-testid="window-fullscreen"
          >
            <span className="menu-main">Full screen</span>
            <span className="menu-sub">
              {screen.width}×{screen.height}
            </span>
          </button>
          <div className="menu-heading">Window</div>
          {windowPresets(screen).map((p) => (
            <button key={p.label} className="menu-item" onClick={() => set(p.w, p.h)} data-testid={`window-preset-${p.w}x${p.h}`}>
              <span className="menu-main">{p.label}</span>
              <span className="menu-sub">
                {p.w}×{p.h}
              </span>
            </button>
          ))}
          <div className="menu-heading">Custom content size</div>
          <div className="custom-device">
            <label>
              <span>W (pt)</span>
              <input type="number" value={cw} onChange={(e) => setCw(e.target.value)} data-testid="window-w" />
            </label>
            <label>
              <span>H (pt)</span>
              <input type="number" value={ch} onChange={(e) => setCh(e.target.value)} data-testid="window-h" />
            </label>
            <button className="btn btn-small" disabled={!(Number(cw) > 0 && Number(ch) > 0)} onClick={() => set(Number(cw), Number(ch))} data-testid="window-apply">
              Apply
            </button>
          </div>
          <p className="menu-note">
            Drag the title bar to move, any edge to resize. Largest content box: {maxContent.width}×{maxContent.height}. Menu bar and title bar are approximations.
          </p>
        </div>
      )}
    </div>
  );
}

function SlotControls({ index, scale }: { index: number; scale: number }) {
  const orientation = useApp((s) => s.settings.devices.slots[index].orientation);
  const fixed = useApp((s) => !!s.slotProfile(index).fixedOrientation);
  const update = useApp((s) => s.update);
  return (
    <div className="slot-controls">
      <DevicePicker index={index} />
      <button
        className="btn btn-icon"
        disabled={fixed}
        aria-label={fixed ? "Laptops have a fixed orientation" : `Orientation: ${orientation}. Click to rotate`}
        title={fixed ? "Laptops have a fixed orientation" : `Rotate (${orientation})`}
        onClick={() => update((s) => void (s.devices.slots[index].orientation = toggleOrientation(s.devices.slots[index].orientation)))}
        data-testid={`orientation-${index}`}
      >
        <IconRotate />
      </button>
      <WindowControl index={index} />
      <ZoomControl index={index} scale={scale} />
    </div>
  );
}

// ───────────── slot view ─────────────

function SlotView({ index }: { index: number }) {
  const slot = useApp((s) => s.settings.devices.slots[index]);
  const count = useApp((s) => s.settings.devices.count);
  const showSafe = useApp((s) => s.settings.preview.safeAreaOverlay);
  const showUi = useApp((s) => s.settings.preview.systemUi);
  const cover = useApp((s) => s.coverBySlot[`slot-${index}`]);
  const profile = useApp((s) => s.slotProfile(index));
  const [infoOpen, setInfoOpen] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);
  useClickOutside(infoRef, () => setInfoOpen(false), infoOpen);
  const [areaRef, area] = useElementSize<HTMLDivElement>();

  const layout = layoutFrame(profile, slot.orientation);
  const padded = paddedOuter(layout);
  const fit = fitScale(padded, area, 40);
  const scale = resolveScale(slot.zoom, fit);
  const update = useApp((s) => s.update);
  const project = useApp((s) => s.activeProject()?.name);
  const reportScale = useSlotScales((st) => st.set);
  useEffect(() => reportScale(index, scale), [index, scale, reportScale]);

  return (
    <section className="slot" data-testid={`slot-${index}`}>
      {count > 1 && (
        <header className="slot-head">
          <SlotControls index={index} scale={scale} />
        </header>
      )}
      <div className="slot-area" ref={areaRef}>
        <div className="slot-scroll">
          <DeviceFrame profile={profile} layout={layout} scale={scale} showSafeArea={showSafe} showSystemUi={showUi} cover={cover}>
            <ScreenContent
              screen={layout.viewport}
              win={profile.family === "mac" ? (slot.window ?? null) : null}
              scale={scale}
              title={project ?? "App"}
              onChange={(w) => update((s) => void (s.devices.slots[index].window = w))}
            >
              <PreviewFrame slotId={`slot-${index}`} profile={profile} orientation={slot.orientation} />
            </ScreenContent>
          </DeviceFrame>
        </div>
      </div>
      <footer className="slot-caption">
        <div className="caption-main" ref={infoRef}>
          <strong data-testid={`caption-name-${index}`}>{profile.name}</strong>
          <Badge profile={profile} />
          <button className="btn btn-icon btn-bare" aria-label="About this device profile" onClick={() => setInfoOpen(!infoOpen)} data-testid={`info-${index}`}>
            <IconInfo size={14} />
          </button>
          {infoOpen && <SpecPopover profile={profile} orientation={slot.orientation} />}
        </div>
        <div className="caption-dims" data-testid={`caption-dims-${index}`}>
          {profile.family === "mac" && slot.window ? `Window ${slot.window.w}×${slot.window.h} pt · screen ` : ""}
          {describeDisplay(profile, slot.orientation)} · {profile.fixedOrientation ? "landscape" : slot.orientation} · {Math.round(scale * 100)}%
        </div>
        {showSafe && (
          <div className="legend">
            <i className="lg lg-frame" /> Frame <i className="lg lg-viewport" /> CSS viewport <i className="lg lg-safe" /> Safe area
          </div>
        )}
      </footer>
    </section>
  );
}

function SpecPopover({ profile, orientation }: { profile: DeviceProfile; orientation: "portrait" | "landscape" }) {
  const label = { apple: "Published by Apple", derived: "Derived", approximate: "Approximation", user: "User-defined" } as const;
  const sa = profile.safeArea[orientation];
  const backend = () => getBackend();
  return (
    <div className="popover spec-pop" data-testid="spec-popover">
      <div className="spec-title">
        {profile.name} <Badge profile={profile} />
      </div>
      <dl>
        <dt>Display (px)</dt>
        <dd>
          {profile.display.pixelWidth}×{profile.display.pixelHeight} · {label[profile.display.provenance.resolution]}
        </dd>
        <dt>CSS viewport</dt>
        <dd>
          {profile.display.widthPt}×{profile.display.heightPt} @{profile.display.dpr}x · {label[profile.display.provenance.viewport]}
        </dd>
        <dt>Safe area ({orientation})</dt>
        <dd>
          T{sa.top} R{sa.right} B{sa.bottom} L{sa.left} · {label[profile.safeArea.provenance]}
        </dd>
        <dt>Frame & buttons</dt>
        <dd>{label[profile.frame.provenance]}</dd>
      </dl>
      <p className="spec-note">{profile.note}</p>
      {profile.sources.map((s) => (
        <a
          key={s.url}
          href={s.url}
          onClick={(e) => {
            e.preventDefault();
            void backend().then((b) => b.openExternal(s.url));
          }}
        >
          {s.label}
        </a>
      ))}
    </div>
  );
}

// ───────────── toolbars ─────────────

function UrlBar() {
  const previewUrl = useApp((s) => s.previewUrl);
  const frameUrl = useApp((s) => s.frameUrl);
  const frameNav = useApp((s) => s.frameNav);
  const connection = useApp((s) => s.connection);
  const loading = useApp((s) => Object.values(s.loadingSlots).some(Boolean));
  const submitUrl = useApp((s) => s.submitUrl);
  const reloadAll = useApp((s) => s.reloadAll);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = frameUrl ?? previewUrl ?? "";

  const status =
    !previewUrl ? "idle" : connection === "connected" ? "connected" : connection === "unreachable" ? "unreachable" : "connecting";
  const statusText = { idle: "No preview", connected: "Connected", unreachable: "Unreachable", connecting: "Connecting…" }[status];

  return (
    <div className="urlbar">
      <button className="btn btn-icon" aria-label="Back" disabled={!frameNav.canGoBack} onClick={() => postToAll({ type: "back" })} data-testid="nav-back">
        <IconBack />
      </button>
      <button className="btn btn-icon" aria-label="Forward" disabled={!frameNav.canGoForward} onClick={() => postToAll({ type: "forward" })} data-testid="nav-forward">
        <IconForward />
      </button>
      <button className="btn btn-icon" aria-label="Reload" disabled={!previewUrl} onClick={reloadAll} title="Reload all previews (⌘R)" data-testid="nav-reload">
        <IconReload />
      </button>
      <form
        className="url-field"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft !== null && submitUrl(draft)) setDraft(null);
        }}
      >
        <span className={`conn conn-${status}`} title={statusText} data-testid="connection-status" data-status={status} />
        <input
          id="url-input"
          value={draft ?? shown}
          placeholder="localhost:5173"
          spellCheck={false}
          autoCapitalize="off"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setDraft(null)}
          aria-label="Preview address"
          data-testid="url-input"
        />
        {loading && <span className="spinner" data-testid="url-loading" />}
        <span className="conn-text" data-testid="connection-text">
          {previewUrl ? statusText : ""}
        </span>
      </form>
    </div>
  );
}

function Toggle({ on, onClick, label, testid, children }: { on: boolean; onClick: () => void; label: string; testid: string; children: React.ReactNode }) {
  return (
    <button className={`btn btn-icon ${on ? "is-on" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={onClick} data-testid={testid}>
      {children}
    </button>
  );
}

function GeoControl() {
  const geo = useApp((s) => s.settings.preview.geo);
  const update = useApp((s) => s.update);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false), open);
  const [lat, setLat] = useState(String(geo.lat));
  const [lon, setLon] = useState(String(geo.lon));
  const valid = (v: string, lim: number) => v.trim() !== "" && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= lim;
  const setPlace = (label: string, la: number, lo: number) => {
    setLat(String(la));
    setLon(String(lo));
    update((s) => {
      s.preview.geo = { enabled: true, lat: la, lon: lo, label };
    });
  };

  return (
    <div className="popover-host" ref={ref}>
      <button
        className={`btn btn-icon ${geo.enabled ? "is-on" : ""}`}
        aria-pressed={geo.enabled}
        aria-label="Simulated location"
        title={geo.enabled ? `Simulated location: ${geo.label}` : "Simulate location (GPS)"}
        onClick={() => setOpen(!open)}
        data-testid="geo-button"
      >
        <IconPin />
      </button>
      {open && (
        <div className="popover geo-menu" style={{ right: 0, left: "auto" }} data-testid="geo-menu">
          <label className="geo-toggle">
            <input
              type="checkbox"
              checked={geo.enabled}
              onChange={(e) => update((s) => void (s.preview.geo.enabled = e.target.checked))}
              data-testid="geo-enabled"
            />
            <span>Simulate location</span>
          </label>
          <p className="menu-note">Pages calling <code>navigator.geolocation</code> get this position, with no permission prompt. Needs Proxy mode.</p>
          <div className="menu-heading">Places</div>
          {GEO_PRESETS.map((p) => (
            <button
              key={p.label}
              className={`menu-item ${geo.enabled && geo.label === p.label ? "is-active" : ""}`}
              onClick={() => setPlace(p.label, p.lat, p.lon)}
              data-testid={`geo-preset-${p.label.split(" ")[0].toLowerCase()}`}
            >
              <span className="menu-main">{p.label}</span>
              <span className="menu-sub">
                {p.lat.toFixed(3)}, {p.lon.toFixed(3)}
              </span>
            </button>
          ))}
          <div className="menu-heading">Custom</div>
          <div className="custom-device">
            <label>
              <span>Latitude</span>
              <input value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" data-testid="geo-lat" />
            </label>
            <label>
              <span>Longitude</span>
              <input value={lon} onChange={(e) => setLon(e.target.value)} inputMode="decimal" data-testid="geo-lon" />
            </label>
            <button
              className="btn btn-small"
              disabled={!valid(lat, 90) || !valid(lon, 180)}
              onClick={() => setPlace("Custom", Number(lat), Number(lon))}
              data-testid="geo-apply"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Toolbar({ scale0 }: { scale0: number }) {
  const count = useApp((s) => s.settings.devices.count);
  const preview = useApp((s) => s.settings.preview);
  const update = useApp((s) => s.update);
  const setSettingsOpen = useApp((s) => s.setSettingsOpen);
  const takeScreenshots = useApp((s) => s.takeScreenshots);
  const shotDir = useApp((s) => s.settings.screenshots.dir);

  return (
    <div className="toolbar" data-tauri-drag-region>
      {count === 1 && <SlotControls index={0} scale={scale0} />}
      <div className="spacer" data-tauri-drag-region />
      <div className="seg" role="group" aria-label="Number of devices">
        {([1, 2, 3] as const).map((n) => (
          <button
            key={n}
            className={`seg-btn ${count === n ? "is-on" : ""}`}
            aria-pressed={count === n}
            aria-label={`${n} device${n > 1 ? "s" : ""}`}
            title={n === 1 ? "Single device" : `Compare ${n} devices`}
            onClick={() => update((s) => void (s.devices.count = n))}
            data-testid={`layout-${n}`}
          >
            {n === 1 ? <IconLayout1 /> : n === 2 ? <IconLayout2 /> : <IconLayout3 />}
          </button>
        ))}
      </div>
      <Toggle on={preview.safeAreaOverlay} label="Show safe area" testid="toggle-safe-area" onClick={() => update((s) => void (s.preview.safeAreaOverlay = !s.preview.safeAreaOverlay))}>
        <IconShield />
      </Toggle>
      <GeoControl />
      <Toggle on={preview.touch} label="Touch emulation" testid="toggle-touch" onClick={() => update((s) => void (s.preview.touch = !s.preview.touch))}>
        <IconTouch />
      </Toggle>
      <Toggle on={preview.systemUi} label="Status bar and home indicator" testid="toggle-system-ui" onClick={() => update((s) => void (s.preview.systemUi = !s.preview.systemUi))}>
        <IconStatusBar />
      </Toggle>
      <button className="btn btn-icon" aria-label="Take screenshot" title={shotDir ? `Save to ${shotDir}` : "Take screenshot (choose a folder first)"} onClick={() => void takeScreenshots()} data-testid="screenshot">
        <IconCamera />
      </button>
      <button className="btn btn-icon" aria-label="Settings" onClick={() => setSettingsOpen(true)} data-testid="open-settings">
        <IconGear />
      </button>
    </div>
  );
}

/** Actual rendered scale of each slot, so the toolbar label always matches the frame. */
const useSlotScales = create<{ scales: number[]; set: (i: number, v: number) => void }>((set) => ({
  scales: [1, 1, 1],
  set: (i, v) => set((st) => (Math.abs(st.scales[i] - v) < 1e-4 ? st : { scales: st.scales.map((x, j) => (j === i ? v : x)) })),
}));

export function Workspace() {
  const count = useApp((s) => s.settings.devices.count);
  const previewUrl = useApp((s) => s.previewUrl);
  const scale0 = useSlotScales((st) => st.scales[0]);

  useEffect(() => {
    document.title = previewUrl ? `PDI Device Lab — ${shortUrl(previewUrl)}` : "PDI Device Lab";
  }, [previewUrl]);

  return (
    <main className="workspace">
      <Toolbar scale0={scale0} />
      <UrlBar />
      <div className="stage" data-count={count} data-testid="stage">
        {Array.from({ length: count }, (_, i) => (
          <SlotView key={i} index={i} />
        ))}
      </div>
    </main>
  );
}

