/**
 * postMessage bridge between the host UI and the agent running inside each
 * preview iframe. Messages are only accepted from the exact iframe window and
 * origin registered for a slot.
 */
export interface AgentMessage {
  __devicedeck: 1;
  type: string;
  [key: string]: unknown;
}

interface FrameReg {
  win: () => Window | null;
  origin: () => string | null;
  onMessage: (m: AgentMessage) => void;
}

const frames = new Map<string, FrameReg>();
const audits = new Map<string, { resolve: (v: AuditResult) => void; reject: (e: Error) => void; timer: number }>();
let auditCounter = 0;
const captures = new Map<string, { resolve: (v: CaptureResult) => void; reject: (e: Error) => void; timer: number }>();
let installed = false;
let captureCounter = 0;

export type { AuditResult, AuditFinding, AuditKind, AuditLevel } from "../../agent/audit";
import type { AuditResult } from "../../agent/audit";

export interface CaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  pixelRatio: number;
}

function install() {
  if (installed) return;
  installed = true;
  window.addEventListener("message", (e: MessageEvent) => {
    const m = e.data as AgentMessage | null;
    if (!m || typeof m !== "object" || m.__devicedeck !== 1) return;
    for (const f of frames.values()) {
      if (e.source !== f.win()) continue;
      const origin = f.origin();
      if (origin && e.origin !== origin) continue;
      if (m.type === "capture-result") {
        const p = captures.get(String(m.id));
        if (p) {
          window.clearTimeout(p.timer);
          captures.delete(String(m.id));
          if (m.ok) p.resolve({ dataUrl: String(m.dataUrl), width: Number(m.width), height: Number(m.height), pixelRatio: Number(m.pixelRatio) });
          else p.reject(new Error(String(m.error ?? "capture failed")));
        }
        return;
      }
      if (m.type === "audit-result") {
        const p = audits.get(String(m.id));
        if (p) {
          window.clearTimeout(p.timer);
          audits.delete(String(m.id));
          if (m.ok) p.resolve(m.result as AuditResult);
          else p.reject(new Error(String(m.error ?? "audit failed")));
        }
        return;
      }
      f.onMessage(m);
      return;
    }
  });
}

export function registerFrame(slotId: string, reg: FrameReg): () => void {
  install();
  frames.set(slotId, reg);
  return () => {
    if (frames.get(slotId) === reg) frames.delete(slotId);
  };
}

export function postToFrame(slotId: string, msg: Record<string, unknown>): boolean {
  const f = frames.get(slotId);
  const win = f?.win();
  if (!f || !win) return false;
  win.postMessage({ __devicedeck: 1, ...msg }, f.origin() ?? "*");
  return true;
}

export function auditFrame(slotId: string, timeoutMs = 15000): Promise<AuditResult> {
  return new Promise((resolve, reject) => {
    const id = `a${++auditCounter}`;
    const timer = window.setTimeout(() => {
      audits.delete(id);
      reject(new Error("The preview did not answer. Is the page loaded and using Proxy mode?"));
    }, timeoutMs);
    audits.set(id, { resolve, reject, timer });
    if (!postToFrame(slotId, { type: "audit", id })) {
      window.clearTimeout(timer);
      audits.delete(id);
      reject(new Error("The preview frame is not ready."));
    }
  });
}

export function captureFrame(slotId: string, pixelRatio: number, timeoutMs = 20000, stable = false): Promise<CaptureResult> {
  return new Promise((resolve, reject) => {
    const id = `c${++captureCounter}`;
    const timer = window.setTimeout(() => {
      captures.delete(id);
      reject(new Error("The preview did not answer. Is the page loaded and using Proxy mode?"));
    }, timeoutMs);
    captures.set(id, { resolve, reject, timer });
    if (!postToFrame(slotId, { type: "capture", id, pixelRatio, stable })) {
      window.clearTimeout(timer);
      captures.delete(id);
      reject(new Error("The preview frame is not ready."));
    }
  });
}

/** Send a message to every registered frame (synchronised reload / back / forward). */
export function postToAll(msg: Record<string, unknown>) {
  for (const id of [...frames.keys()]) postToFrame(id, msg);
}
