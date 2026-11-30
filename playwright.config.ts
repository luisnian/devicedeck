import { defineConfig } from "@playwright/test";

const exe = process.env.PW_CHROME ?? (process.platform === "linux" ? "/usr/bin/google-chrome" : undefined);

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:1420",
    viewport: { width: 1500, height: 940 },
    launchOptions: { executablePath: exe, args: ["--no-sandbox"] },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npx vite --port 1420 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:1420",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
