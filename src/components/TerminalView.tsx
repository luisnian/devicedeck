import { useEffect, useRef } from "react";
import { fitTerminal, focusTerminal, mountTerminal } from "../lib/terminals";

export function TerminalView({ id, active }: { id: string; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    mountTerminal(id, el);
    const ro = new ResizeObserver(() => fitTerminal(id));
    ro.observe(el);
    return () => ro.disconnect();
  }, [id]);

  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => {
      fitTerminal(id);
      focusTerminal(id);
    });
  }, [active, id]);

  return <div ref={ref} className={`term-host ${active ? "is-active" : ""}`} data-testid={`terminal-${id}`} />;
}
