import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEBAR_RATIO,
  MAX_RECENT,
  MAX_SIDEBAR_RATIO,
  MIN_SIDEBAR_RATIO,
  clampSidebarRatio,
  defaultSettings,
  forgetRecent,
  normalizeSettings,
  upsertRecent,
} from "../src/state/settings";

describe("settings persistence", () => {
  it("falls back to defaults for missing or malformed data", () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings("junk")).toEqual(defaultSettings());
    expect(normalizeSettings([])).toEqual(defaultSettings());
    expect(normalizeSettings({ layout: 5, devices: "x", projects: [] })).toEqual(defaultSettings());
  });

  it("round-trips a full settings object through JSON", () => {
    const s = defaultSettings();
    s.layout.sidebarRatio = 0.42;
    s.projects.recent = [{ path: "/Users/a/PDI", name: "PDI", command: "pnpm dev", lastOpened: 123 }];
    s.projects.activePath = "/Users/a/PDI";
    s.projects.defaultDir = "/Users/a/Projects";
    s.devices.count = 2;
    s.devices.slots[0] = { deviceId: "ipad-mini", orientation: "landscape", zoom: 0.75 };
    s.devices.slots[1] = { deviceId: "iphone-18-pro", orientation: "portrait", zoom: "fit" };
    s.preview.mode = "direct";
    s.screenshots.dir = "/Users/a/Shots";
    s.terminal.history = ["npm install", "npm run dev"];
    expect(normalizeSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it("remembers last device, orientation and zoom per slot", () => {
    const n = normalizeSettings({ devices: { count: 3, slots: [{ deviceId: "ipad-pro-13", orientation: "landscape", zoom: 1.25 }] } });
    expect(n.devices.count).toBe(3);
    expect(n.devices.slots[0]).toEqual({ deviceId: "ipad-pro-13", orientation: "landscape", zoom: 1.25 });
    expect(n.devices.slots).toHaveLength(3);
  });

  it("drops unknown devices, bad zooms and bad counts", () => {
    const n = normalizeSettings({ devices: { count: 9, slots: [{ deviceId: "iphone-99", orientation: "sideways", zoom: "huge" }] } });
    expect(n.devices.count).toBe(1);
    expect(n.devices.slots[0].deviceId).toBe(defaultSettings().devices.slots[0].deviceId);
    expect(n.devices.slots[0].orientation).toBe("portrait");
    expect(n.devices.slots[0].zoom).toBe("fit");
    expect(normalizeSettings({ devices: { slots: [{ deviceId: "ipad-mini", zoom: 99 }] } }).devices.slots[0].zoom).toBe(2);
  });

  it("keeps a custom concept device only when its dimensions are stored", () => {
    const ok = normalizeSettings({ devices: { slots: [{ deviceId: "custom", custom: { width: 393, height: 852, dpr: 3 } }] } });
    expect(ok.devices.slots[0].deviceId).toBe("custom");
    expect(ok.devices.slots[0].custom).toEqual({ width: 393, height: 852, dpr: 3 });
    const bad = normalizeSettings({ devices: { slots: [{ deviceId: "custom" }] } });
    expect(bad.devices.slots[0].deviceId).not.toBe("custom");
  });

  it("clamps the remembered panel proportion to a usable range", () => {
    expect(clampSidebarRatio(0.01)).toBe(MIN_SIDEBAR_RATIO);
    expect(clampSidebarRatio(0.99)).toBe(MAX_SIDEBAR_RATIO);
    expect(normalizeSettings({ layout: { sidebarRatio: 0.5 } }).layout.sidebarRatio).toBe(0.5);
    expect(normalizeSettings({ layout: { sidebarHidden: true } }).layout.sidebarHidden).toBe(true);
    expect(normalizeSettings({ layout: { sidebarHidden: "yes" } }).layout.sidebarHidden).toBe(false);
    expect(normalizeSettings({ layout: { sidebarRatio: "wide" } }).layout.sidebarRatio).toBe(DEFAULT_SIDEBAR_RATIO);
  });

  it("sanitises the recent-project list", () => {
    const n = normalizeSettings({
      projects: {
        recent: [
          { path: "/a", name: "A", command: "npm run dev", lastOpened: 5 },
          { path: "/a", name: "dup" },
          { name: "no path" },
          { path: "/b/c/" },
          42,
        ],
      },
    });
    expect(n.projects.recent.map((r) => r.path)).toEqual(["/a", "/b/c/"]);
    expect(n.projects.recent[1].name).toBe("c");
    expect(n.projects.recent[1].command).toBe("npm run dev");
  });

  it("moves reopened projects to the front without duplicates and caps the list", () => {
    let list = [] as ReturnType<typeof defaultSettings>["projects"]["recent"];
    for (let i = 0; i < MAX_RECENT + 5; i++) list = upsertRecent(list, { path: `/p${i}`, name: `p${i}`, command: "x", lastOpened: i });
    expect(list).toHaveLength(MAX_RECENT);
    list = upsertRecent(list, { path: "/p10", name: "p10", command: "y", lastOpened: 999 });
    expect(list[0].path).toBe("/p10");
    expect(list.filter((p) => p.path === "/p10")).toHaveLength(1);
    expect(forgetRecent(list, "/p10").some((p) => p.path === "/p10")).toBe(false);
  });

  it("ignores an unknown shell choice", () => {
    expect(normalizeSettings({ terminal: { shell: "rm -rf /" } }).terminal.shell).toBe("default");
    expect(normalizeSettings({ terminal: { shell: "pwsh" } }).terminal.shell).toBe("pwsh");
  });
});

describe("geo settings", () => {
  it("defaults to disabled and clamps out-of-range values", () => {
    const d = normalizeSettings(null);
    expect(d.preview.geo.enabled).toBe(false);
    const s = normalizeSettings({ preview: { geo: { enabled: true, lat: 999, lon: -999, label: "x" } } });
    expect(s.preview.geo).toEqual({ enabled: true, lat: 90, lon: -180, label: "x" });
  });
});
