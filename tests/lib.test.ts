import { describe, expect, it } from "vitest";
import { extractPort, pushHistory, stepHistory } from "../src/lib/command";
import { isLoopbackHost, normalizeUserUrl, pathOf, sameOrigin, shortUrl, toProxyUrl, toTargetUrl } from "../src/lib/url";

describe("URL helpers", () => {
  it("normalises what people type into the URL bar", () => {
    expect(normalizeUserUrl("5173")).toBe("http://localhost:5173/");
    expect(normalizeUserUrl("localhost:3000/app")).toBe("http://localhost:3000/app");
    expect(normalizeUserUrl("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080/");
    expect(normalizeUserUrl("0.0.0.0:8000")).toBe("http://localhost:8000/");
    expect(normalizeUserUrl("  ")).toBeNull();
    expect(normalizeUserUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUserUrl("file:///etc/passwd")).toBeNull();
  });

  it("recognises loopback hosts", () => {
    for (const h of ["localhost", "127.0.0.1", "127.1.2.3", "[::1]", "app.localhost", "0.0.0.0"]) expect(isLoopbackHost(h), h).toBe(true);
    for (const h of ["example.com", "192.168.1.2", "localhost.evil.com"]) expect(isLoopbackHost(h), h).toBe(false);
  });

  it("maps between proxy and target origins", () => {
    const p = "http://127.0.0.1:50000";
    const t = "http://localhost:5173";
    expect(toTargetUrl(`${p}/a/b?c=1#d`, p, t)).toBe(`${t}/a/b?c=1#d`);
    expect(toProxyUrl(`${t}/x`, p, t)).toBe(`${p}/x`);
    expect(toTargetUrl("http://other/x", p, t)).toBe("http://other/x");
  });

  it("compares origins and extracts paths", () => {
    expect(sameOrigin("http://localhost:5173/a", "http://localhost:5173/b")).toBe(true);
    expect(sameOrigin("http://localhost:5173/a", "http://localhost:5174/a")).toBe(false);
    expect(pathOf("http://localhost:5173/a?b=1#c")).toBe("/a?b=1#c");
    expect(shortUrl("http://localhost:5173/")).toBe("localhost:5173");
  });
});

describe("command helpers", () => {
  it("extracts explicit ports", () => {
    expect(extractPort("npm run dev -- --port 3001")).toBe(3001);
    expect(extractPort("vite --port=4000")).toBe(4000);
    expect(extractPort("next dev -p 3005")).toBe(3005);
    expect(extractPort("PORT=8080 npm start")).toBe(8080);
    expect(extractPort("$env:PORT=9000; npm run dev")).toBe(9000);
    expect(extractPort("npm run dev")).toBeNull();
    expect(extractPort("npm run dev --port 99999")).toBeNull();
    expect(extractPort("npx wrangler dev")).toBe(8787);
    expect(extractPort("npx wrangler dev --port 9000")).toBe(9000);
  });

  it("keeps a deduplicated, most-recent-first history", () => {
    let h: string[] = [];
    h = pushHistory(h, "npm install");
    h = pushHistory(h, "npm run dev");
    h = pushHistory(h, "npm install");
    h = pushHistory(h, "   ");
    expect(h).toEqual(["npm install", "npm run dev"]);
    expect(pushHistory(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });

  it("cycles through history like a shell", () => {
    const h = ["c", "b", "a"];
    expect(stepHistory(h, -1, "up")).toBe(0);
    expect(stepHistory(h, 0, "up")).toBe(1);
    expect(stepHistory(h, 2, "up")).toBe(2);
    expect(stepHistory(h, 0, "down")).toBe(-1);
    expect(stepHistory(h, -1, "down")).toBe(-1);
    expect(stepHistory([], -1, "up")).toBe(-1);
  });
});
