import http from "node:http";
import type { AddressInfo } from "node:net";

export const FIXTURE_HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Fixture</title></head>
<body style="margin:0;font:16px sans-serif"><style>#sai{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}</style><div id="sai"></div><h1 id="h">Fixture app</h1><div id="info"></div><a id="l2" href="/two">two</a>
<script>document.title='vw='+innerWidth+'x'+innerHeight;var g=null;function u(){navigator.geolocation.getCurrentPosition(function(p){g=p.coords.latitude+','+p.coords.longitude},function(){g=null});var c=getComputedStyle(document.getElementById('sai'));document.getElementById('info').textContent=JSON.stringify({g:g,w:innerWidth,h:innerHeight,top:c.paddingTop,bottom:c.paddingBottom,tp:navigator.maxTouchPoints,ua:navigator.userAgent})};u();setInterval(u,200)</script></body></html>`;

export async function startFixture(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    if (req.url?.startsWith("/wide")) {
      res.end(`<!doctype html><html><head><title>Wide</title></head><body style="margin:0"><div id="w" style="width:900px;height:40px;background:#c33"></div><button id="tiny" style="width:20px;height:20px">x</button></body></html>`);
      return;
    }
    if (req.url?.startsWith("/color")) {
      const c = new URL(req.url, "http://x").searchParams.get("c") ?? "blue";
      res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Color</title></head><body style="margin:0;background:#fff"><div id="box" style="height:300px;margin:20px;background:${c}"></div></body></html>`);
      return;
    }
    res.end(req.url?.startsWith("/two") ? FIXTURE_HTML.replace("Fixture app", "Page two") : FIXTURE_HTML);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/`, close: () => new Promise((r) => server.close(() => r())) };
}

import { spawn } from "node:child_process";
import path from "node:path";

export async function startProxy(target: string): Promise<{ origin: string; close: () => void }> {
  const bin = path.resolve("src-tauri/target/debug/examples/preview_proxy");
  const child = spawn(bin, [target], { stdio: ["ignore", "pipe", "inherit"] });
  const origin = await new Promise<string>((resolve, reject) => {
    child.stdout.on("data", (d) => {
      const m = /PROXY_READY (\S+)/.exec(String(d));
      if (m) resolve(m[1]);
    });
    child.on("exit", () => reject(new Error("proxy exited")));
    setTimeout(() => reject(new Error("proxy timeout")), 15000);
  });
  return { origin, close: () => child.kill() };
}
