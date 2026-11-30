/**
 * Owns the xterm.js instances. A Terminal is created as soon as the first bytes
 * of a session arrive (or its tab is created), so output that is emitted before
 * the tab is mounted is never lost.
 */
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { b64ToBytes } from "./base64";
import { getBackend } from "./bridge";

interface Entry {
  term: Terminal;
  fit: FitAddon;
  opened: boolean;
}

const entries = new Map<string, Entry>();
let linkHandler: (url: string) => void = () => {};
let fontSize = 12.5;
export const lastSize = { cols: 100, rows: 30 };

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

export function setLinkHandler(fn: (url: string) => void) {
  linkHandler = fn;
}

export function setTerminalFontSize(size: number) {
  fontSize = size;
  for (const e of entries.values()) {
    e.term.options.fontSize = size;
    if (e.opened) safeFit(e);
  }
}

function safeFit(e: Entry) {
  // A hidden panel measures 0 px; fitting then would shrink the shell to a couple of columns.
  if (!e.term.element || e.term.element.clientWidth < 80) return;
  try {
    e.fit.fit();
  } catch {
    /* container not measurable yet */
  }
}

export function getTerminal(id: string): Entry {
  const existing = entries.get(id);
  if (existing) return existing;
  const term = new Terminal({
    fontFamily: '"SF Mono", Menlo, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace',
    fontSize,
    lineHeight: 1.18,
    cursorBlink: true,
    cursorStyle: "bar",
    scrollback: 10000,
    allowProposedApi: true,
    macOptionIsMeta: true,
    convertEol: false,
    theme: {
      background: "#141518",
      foreground: "#e6e7eb",
      cursor: "#0a84ff",
      cursorAccent: "#141518",
      selectionBackground: "rgba(10,132,255,0.35)",
      black: "#2b2d33",
      red: "#ff6b6b",
      green: "#5fd38d",
      yellow: "#f5c451",
      blue: "#5aa9ff",
      magenta: "#d68cff",
      cyan: "#5fd0e6",
      white: "#d7d9df",
      brightBlack: "#6c707c",
      brightRed: "#ff8f8f",
      brightGreen: "#86e8ac",
      brightYellow: "#ffd87a",
      brightBlue: "#8cc2ff",
      brightMagenta: "#e5b0ff",
      brightCyan: "#8ee3f2",
      brightWhite: "#ffffff",
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon((_e, uri) => linkHandler(uri)));

  const backend = getBackend();
  term.onData((d) => void backend.then((b) => b.ptyWrite(id, d).catch(() => {})));
  term.onBinary((d) => void backend.then((b) => b.ptyWrite(id, d, true).catch(() => {})));
  term.onResize(({ cols, rows }) => {
    lastSize.cols = cols;
    lastSize.rows = rows;
    void backend.then((b) => b.ptyResize(id, cols, rows).catch(() => {}));
  });

  term.attachCustomKeyEventHandler((ev) => {
    if (ev.type !== "keydown") return true;
    const mod = isMac ? ev.metaKey : ev.ctrlKey;
    const key = ev.key.toLowerCase();
    // Clear: ⌘K (macOS) / Ctrl+Shift+K (others)
    if ((isMac && ev.metaKey && key === "k") || (!isMac && ev.ctrlKey && ev.shiftKey && key === "k")) {
      term.clear();
      return false;
    }
    // Copy: ⌘C / Ctrl+Shift+C always; Ctrl+C only when text is selected, so it still interrupts.
    if (key === "c" && mod && (isMac || ev.shiftKey || term.hasSelection())) {
      if (term.hasSelection()) {
        void navigator.clipboard?.writeText(term.getSelection());
        return false;
      }
      return isMac ? false : true;
    }
    // Paste: let the browser fire a paste event instead of sending ^V.
    if (key === "v" && mod) return false;
    return true;
  });

  const entry: Entry = { term, fit, opened: false };
  entries.set(id, entry);
  return entry;
}

export function writeToTerminal(id: string, base64: string) {
  getTerminal(id).term.write(b64ToBytes(base64));
}

/** Attach the terminal to a DOM node (once) and fit it. */
export function mountTerminal(id: string, el: HTMLElement) {
  const e = getTerminal(id);
  if (!e.opened) {
    e.term.open(el);
    e.opened = true;
  } else if (e.term.element && e.term.element.parentElement !== el) {
    el.appendChild(e.term.element);
  }
  safeFit(e);
  return e;
}

export function fitTerminal(id: string) {
  const e = entries.get(id);
  if (e?.opened) safeFit(e);
}

export function focusTerminal(id: string) {
  entries.get(id)?.term.focus();
}

export function clearTerminal(id: string) {
  entries.get(id)?.term.clear();
}

export function disposeTerminal(id: string) {
  const e = entries.get(id);
  if (!e) return;
  e.term.dispose();
  entries.delete(id);
}

export function hasTerminal(id: string) {
  return entries.has(id);
}

export function replayInto(id: string, base64: string) {
  const e = getTerminal(id);
  e.term.reset();
  e.term.write(b64ToBytes(base64));
}
