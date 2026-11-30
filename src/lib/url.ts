/** Helpers for the preview URL bar. All pure and unit-tested. */

export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h === "::1" ||
    h === "0.0.0.0" ||
    /^127(\.\d{1,3}){3}$/.test(h)
  );
}

/**
 * Turn whatever the user typed into an absolute URL.
 * `5173` → http://localhost:5173/, `localhost:3000/x` → http://localhost:3000/x
 */
export function normalizeUserUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^\d{2,5}$/.test(raw)) return `http://localhost:${raw}/`;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.hostname === "0.0.0.0") u.hostname = "localhost";
    return u.toString();
  } catch {
    return null;
  }
}

export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function sameOrigin(a: string, b: string): boolean {
  const oa = originOf(a);
  return oa !== null && oa === originOf(b);
}

/** Map a URL on the proxy origin back to the real dev-server URL for display. */
export function toTargetUrl(proxied: string, proxyOrigin: string, targetOrigin: string): string {
  return proxied.startsWith(proxyOrigin) ? targetOrigin + proxied.slice(proxyOrigin.length) : proxied;
}

/** Map a real dev-server URL to the proxy origin. */
export function toProxyUrl(target: string, proxyOrigin: string, targetOrigin: string): string {
  return target.startsWith(targetOrigin) ? proxyOrigin + target.slice(targetOrigin.length) : target;
}

export function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}

export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url;
  }
}
