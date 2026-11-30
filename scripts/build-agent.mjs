// Bundles agent/agent.ts into src-tauri/assets/agent.js (embedded by the Rust proxy).
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  entryPoints: [resolve(root, "agent/agent.ts")],
  outfile: resolve(root, "src-tauri/assets/agent.js"),
  bundle: true,
  minify: true,
  format: "iife",
  target: ["safari15", "chrome100", "edge100"],
  legalComments: "none",
  logLevel: "info",
});
