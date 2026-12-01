import { useEffect, useRef, useState } from "react";
import { ChecksDialog } from "./components/Checks";
import { ConfirmDialog, FirstRunNotice, GithubDialog, SettingsDialog, Toasts } from "./components/Dialogs";
import { Sidebar } from "./components/Sidebar";
import { Workspace } from "./components/Workspace";
import { useT } from "./i18n/index";
import { useApp } from "./state/app";
import { DEFAULT_SIDEBAR_RATIO, clampSidebarRatio } from "./state/settings";

const MIN_SIDEBAR_PX = 340;
const MIN_WORKSPACE_PX = 420;

export default function App() {
  const hydrated = useApp((s) => s.hydrated);
  const ratio = useApp((s) => s.settings.layout.sidebarRatio);
  const sidebarHidden = useApp((s) => s.settings.layout.sidebarHidden);
  const focus = useApp((s) => s.focusMode);
  const hidden = sidebarHidden || focus;
  const os = useApp((s) => s.info?.os);
  const update = useApp((s) => s.update);
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);

  useEffect(() => {
    void useApp.getState().init();
  }, []);

  // Global shortcuts. ⌘/Ctrl+R reload preview, +L focus address, +Shift+S screenshot, +O open folder.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && useApp.getState().focusMode) {
        useApp.getState().setFocusMode(false);
        return;
      }
      const mod = /Mac/i.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      const s = useApp.getState();
      if (key === "r" && !e.shiftKey) {
        e.preventDefault();
        s.reloadAll();
      } else if (key === "l") {
        e.preventDefault();
        (document.getElementById("url-input") as HTMLInputElement | null)?.focus();
      } else if (key === "s" && e.shiftKey) {
        e.preventDefault();
        void s.takeScreenshots();
      } else if (key === "f" && e.shiftKey) {
        e.preventDefault();
        s.setFocusMode(!s.focusMode);
      } else if (key === "b" && !e.shiftKey) {
        e.preventDefault();
        s.update((st) => void (st.layout.sidebarHidden = !st.layout.sidebarHidden));
      } else if (key === "o") {
        e.preventDefault();
        void s.chooseProject();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const clampToWindow = (r: number) => {
    const w = rootRef.current?.clientWidth ?? window.innerWidth;
    const min = MIN_SIDEBAR_PX / w;
    const max = Math.min(0.6, 1 - MIN_WORKSPACE_PX / w);
    return Math.max(min, Math.min(max, clampSidebarRatio(r)));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(clampToWindow(ratio));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (drag === null) return;
    const rect = rootRef.current!.getBoundingClientRect();
    setDrag(clampToWindow((e.clientX - rect.left) / rect.width));
  };
  const endDrag = () => {
    if (drag !== null) update((s) => void (s.layout.sidebarRatio = drag));
    setDrag(null);
  };

  const effective = clampToWindow(drag ?? ratio);

  return (
    <div
      ref={rootRef}
      className={`app ${os === "macos" ? "is-mac" : ""} ${drag !== null ? "is-dragging" : ""} ${hidden ? "sidebar-hidden" : ""} ${focus ? "focus-mode" : ""}`}
      style={{ gridTemplateColumns: hidden ? "0 0 1fr" : `${(effective * 100).toFixed(3)}% 7px 1fr` }}
      data-testid="app"
      data-ready={hydrated}
    >
      <Sidebar />
      <div
        className="divider"
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={Math.round(effective * 100)}
        aria-valuemin={20}
        aria-valuemax={60}
        aria-label={t("app.resizePanel")}
        tabIndex={0}
        data-testid="divider"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => update((s) => void (s.layout.sidebarRatio = DEFAULT_SIDEBAR_RATIO))}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") update((s) => void (s.layout.sidebarRatio = clampToWindow(s.layout.sidebarRatio - 0.02)));
          if (e.key === "ArrowRight") update((s) => void (s.layout.sidebarRatio = clampToWindow(s.layout.sidebarRatio + 0.02)));
        }}
      />
      <Workspace />
      {focus && (
        <div className="focus-bar" data-tauri-drag-region>
          <button className="btn focus-exit" onClick={() => useApp.getState().setFocusMode(false)} data-testid="exit-focus" title="Esc">
            {t("focus.exit")}
          </button>
        </div>
      )}
      <ConfirmDialog />
      <FirstRunNotice />
      <ChecksDialog />
      <SettingsDialog />
      <GithubDialog />
      <Toasts />
    </div>
  );
}
