import { useEffect, useMemo, useRef, useState } from "react";
import { getBackend, type PreviewConfig, type PreviewInfo } from "../lib/bridge";
import { buildPreviewConfig } from "../lib/previewConfig";
import { postToFrame, registerFrame, type AgentMessage } from "../lib/previewBus";
import { originOf, pathOf, toProxyUrl, toTargetUrl } from "../lib/url";
import { useApp } from "../state/app";
import type { DeviceProfile, Orientation } from "../devices/types";

interface Props {
  slotId: string;
  profile: DeviceProfile;
  orientation: Orientation;
}

type Phase = "opening" | "ready" | "failed";

/**
 * One live preview. The iframe keeps the device's real CSS dimensions (the frame
 * around it is scaled with a CSS transform) and talks to the injected agent over
 * postMessage. Switching device / orientation never remounts the iframe, so the
 * page keeps its state and only its viewport changes.
 */
export function PreviewFrame({ slotId, profile, orientation }: Props) {
  const previewUrl = useApp((s) => s.previewUrl);
  const navNonce = useApp((s) => s.navNonce);
  const reloadNonce = useApp((s) => s.reloadNonce);
  const mode = useApp((s) => s.settings.preview.mode);
  const touch = useApp((s) => s.settings.preview.touch);
  const geo = useApp((s) => s.settings.preview.geo);
  const allowExternal = useApp((s) => s.settings.preview.allowExternal);
  const connection = useApp((s) => s.connection);
  const loading = useApp((s) => !!s.loadingSlots[slotId]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [preview, setPreview] = useState<PreviewInfo | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  const [error, setError] = useState<string | null>(null);
  const agentReady = useRef(false);
  const configRef = useRef<PreviewConfig>(buildPreviewConfig(profile, orientation, touch, geo));
  const previewRef = useRef<PreviewInfo | null>(null);
  const urlRef = useRef<string | null>(previewUrl);
  urlRef.current = previewUrl;

  const config = useMemo(() => buildPreviewConfig(profile, orientation, touch, geo), [profile, orientation, touch, geo]);
  configRef.current = config;

  const targetOrigin = previewUrl ? originOf(previewUrl) : null;

  // Open (or re-open) the preview when the target origin or the mode changes.
  useEffect(() => {
    const { setLoading, setCover } = useApp.getState();
    agentReady.current = false;
    setPreview(null);
    previewRef.current = null;
    setError(null);
    if (!targetOrigin || !urlRef.current) {
      setPhase("opening");
      setLoading(slotId, false);
      return;
    }
    setPhase("opening");
    let cancelled = false;
    let opened: PreviewInfo | null = null;
    const url = urlRef.current;
    void (async () => {
      const b = await getBackend();
      try {
        const info: PreviewInfo =
          mode === "direct"
            ? { id: "direct", origin: targetOrigin, path: pathOf(url), targetOrigin }
            : await b.previewOpen(url, configRef.current, allowExternal);
        opened = info;
        if (cancelled) {
          if (info.id !== "direct") void b.previewClose(info.id);
          return;
        }
        previewRef.current = info;
        setPreview(info);
        setPhase("ready");
        setLoading(slotId, true);
        setCover(slotId, false);
      } catch (e) {
        if (!cancelled) {
          setError(String(e));
          setPhase("failed");
          setLoading(slotId, false);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (opened && opened.id !== "direct") void getBackend().then((b) => b.previewClose(opened!.id));
    };
  }, [targetOrigin, mode, allowExternal, slotId]);

  // Keep the proxy and the in-page agent in sync with the device.
  useEffect(() => {
    if (!preview || preview.id === "direct") return;
    void getBackend().then((b) => b.previewUpdate(preview.id, config).catch(() => {}));
    postToFrame(slotId, { type: "config", config });
  }, [preview, config, slotId]);

  // Agent messages.
  useEffect(() => {
    if (!preview) return;
    const store = useApp.getState();
    return registerFrame(slotId, {
      win: () => iframeRef.current?.contentWindow ?? null,
      origin: () => (preview.id === "direct" ? null : preview.origin),
      onMessage: (m: AgentMessage) => {
        switch (m.type) {
          case "hello":
            agentReady.current = true;
            postToFrame(slotId, { type: "config", config: configRef.current });
            break;
          case "nav": {
            agentReady.current = true;
            const shown = toTargetUrl(String(m.url), preview.origin, preview.targetOrigin);
            store.setFrameInfo(slotId, { url: shown, canGoBack: !!m.canGoBack, canGoForward: !!m.canGoForward });
            store.setCover(slotId, !!m.cover);
            store.setLoading(slotId, false);
            break;
          }
          case "config-applied":
            store.setCover(slotId, !!m.cover);
            break;
          case "unload":
            store.setLoading(slotId, true);
            break;
          case "error":
            store.setLoading(slotId, false);
            break;
        }
      },
    });
  }, [preview, slotId]);

  // Navigate when the user submits a URL on the same origin.
  const firstNav = useRef(true);
  useEffect(() => {
    if (firstNav.current) {
      firstNav.current = false;
      return;
    }
    const p = previewRef.current;
    const url = urlRef.current;
    const el = iframeRef.current;
    if (!p || !url || !el || originOf(url) !== p.targetOrigin) return;
    const dest = toProxyUrl(url, p.origin, p.targetOrigin);
    useApp.getState().setLoading(slotId, true);
    if (!agentReady.current || !postToFrame(slotId, { type: "navigate", url: dest })) el.src = dest;
  }, [navNonce, slotId]);

  // Synchronised reload.
  const firstReload = useRef(true);
  useEffect(() => {
    if (firstReload.current) {
      firstReload.current = false;
      return;
    }
    const el = iframeRef.current;
    if (!el || !previewRef.current) return;
    useApp.getState().setLoading(slotId, true);
    if (!agentReady.current || !postToFrame(slotId, { type: "reload" })) {
      const src = el.src;
      el.src = src;
    }
  }, [reloadNonce, slotId]);

  if (!previewUrl) {
    return (
      <div className="pv-empty" data-testid="preview-empty">
        <div className="pv-empty-title">No preview yet</div>
        <p>
          Run <code>npm run dev</code> in the terminal, or press <b>Start</b>. The address is detected automatically — or type one in the address bar.
        </p>
      </div>
    );
  }
  if (phase === "failed") {
    return (
      <div className="pv-empty pv-error" data-testid="preview-error">
        <div className="pv-empty-title">Can’t open this preview</div>
        <p>{error}</p>
      </div>
    );
  }
  if (!preview) return <div className="pv-empty" />;

  return (
    <>
      <iframe
        ref={iframeRef}
        key={preview.id}
        className="pv-iframe"
        data-testid={`preview-iframe-${slotId}`}
        title={`Preview ${profile.name}`}
        src={preview.origin + preview.path}
        onLoad={() => {
          useApp.getState().setLoading(slotId, false);
          postToFrame(slotId, { type: "config", config: configRef.current });
        }}
        // The page needs scripts and its own origin; nothing else is granted.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        allow="clipboard-read; clipboard-write; fullscreen"
      />
      {loading && <div className="pv-loading" data-testid="preview-loading" />}
      {mode === "direct" && connection === "unreachable" && (
        <div className="pv-empty pv-overlay" data-testid="preview-unreachable">
          <div className="pv-empty-title">Waiting for the dev server</div>
          <p>Nothing is answering at {preview.targetOrigin}.</p>
        </div>
      )}
    </>
  );
}
