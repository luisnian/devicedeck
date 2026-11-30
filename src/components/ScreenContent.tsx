import { useEffect, useRef, useState, type ReactNode } from "react";
import { MENU_BAR_HEIGHT, TITLE_BAR_HEIGHT, clampWindow, moveWindow, resizeWindow, type DesktopWindow, type ResizeDir } from "../devices/window";
import type { Size } from "../devices/types";

interface Props {
  /** Laptop screen in pt. */
  screen: Size;
  /** null = full-screen app. */
  win: DesktopWindow | null;
  scale: number;
  title: string;
  onChange: (w: DesktopWindow) => void;
  children: ReactNode;
}

const HANDLES: ResizeDir[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/**
 * Everything drawn inside a laptop screen. The tree has the same shape in every
 * mode so the preview iframe (children) is never remounted when switching
 * between full screen and a window.
 */
export function ScreenContent({ screen, win, scale, title, onChange, children }: Props) {
  const windowed = !!win;
  const [draft, setDraft] = useState<DesktopWindow | null>(null);
  const drag = useRef<{ mode: "move" | ResizeDir; x0: number; y0: number; start: DesktopWindow } | null>(null);
  const current = windowed ? clampWindow(draft ?? win!, screen) : null;

  useEffect(() => setDraft(null), [win]);

  const begin = (mode: "move" | ResizeDir) => (e: React.PointerEvent) => {
    if (!win) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, x0: e.clientX, y0: e.clientY, start: clampWindow(win, screen) };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / (scale || 1);
    const dy = (e.clientY - d.y0) / (scale || 1);
    setDraft(d.mode === "move" ? moveWindow(d.start, dx, dy, screen) : resizeWindow(d.start, d.mode, dx, dy, screen));
  };
  const end = () => {
    if (drag.current && draft) onChange(draft);
    drag.current = null;
  };

  const frameStyle = current
    ? { left: current.x, top: MENU_BAR_HEIGHT + current.y, width: current.w, height: current.h + TITLE_BAR_HEIGHT }
    : { left: 0, top: 0, right: 0, bottom: 0 };

  return (
    <div className={`desk ${windowed ? "is-desktop" : ""}`} data-testid="screen-content" data-mode={windowed ? "window" : "fullscreen"}>
      {windowed && <MenuBar title={title} />}
      <div className={`win ${windowed ? "is-window" : ""}`} style={frameStyle} data-testid={windowed ? "mac-window" : undefined}>
        {windowed && (
          <div className="win-title" onPointerDown={begin("move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid="window-titlebar">
            <span className="win-lights" aria-hidden="true">
              <i className="tl tl-close" />
              <i className="tl tl-min" />
              <i className="tl tl-max" />
            </span>
            <span className="win-name">{title}</span>
            <span className="win-size" data-testid="window-size">
              {current!.w}×{current!.h}
            </span>
          </div>
        )}
        <div className="win-content" style={{ top: windowed ? TITLE_BAR_HEIGHT : 0 }}>
          {children}
        </div>
        {windowed &&
          HANDLES.map((h) => (
            <div key={h} className={`win-handle win-handle-${h}`} onPointerDown={begin(h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid={`window-handle-${h}`} />
          ))}
      </div>
    </div>
  );
}

function MenuBar({ title }: { title: string }) {
  return (
    <div className="mac-menubar" style={{ height: MENU_BAR_HEIGHT }} aria-hidden="true">
      <b>{title}</b>
      <span>File</span>
      <span>Edit</span>
      <span>View</span>
      <span>Window</span>
      <span>Help</span>
      <span className="mb-right">Mon 9:41</span>
    </div>
  );
}
