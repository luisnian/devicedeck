/** Extract an explicit port from a dev command (`--port 3001`, `-p=3001`, `PORT=3001 …`). */
export function extractPort(command: string): number | null {
  const patterns = [
    /(?:^|\s)PORT=(\d{2,5})(?:\s|$)/,
    /(?:^|\s)--port(?:=|\s+)(\d{2,5})(?:\s|$)/,
    /(?:^|\s)-p(?:=|\s*)(\d{2,5})(?:\s|$)/,
    /\$env:PORT\s*=\s*['"]?(\d{2,5})/i,
    /set\s+PORT=(\d{2,5})/i,
  ];
  // wrangler dev listens on 8787 unless told otherwise.
  const wranglerDefault = /\bwrangler\s+dev\b/.test(command) ? 8787 : null;
  for (const re of patterns) {
    const m = command.match(re);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 65535) return n;
    }
  }
  return wranglerDefault;
}

/** Most-recent-first history without duplicates, capped. */
export function pushHistory(history: string[], command: string, max = 100): string[] {
  const c = command.trim();
  if (!c) return history;
  return [c, ...history.filter((h) => h !== c)].slice(0, max);
}

/** Cycle through history like a shell: `index === -1` means the draft line. */
export function stepHistory(history: string[], index: number, dir: "up" | "down"): number {
  if (history.length === 0) return -1;
  if (dir === "up") return Math.min(history.length - 1, index + 1);
  return Math.max(-1, index - 1);
}
