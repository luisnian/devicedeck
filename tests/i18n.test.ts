import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { es } from "../src/i18n/es";
import { format, resolveLanguage, setLanguage, tr } from "../src/i18n/index";
import { defaultSettings, layoutOf, normalizeSettings } from "../src/state/settings";

const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("i18n", () => {
  it("Spanish defines exactly the English keys", () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });
  it("every placeholder survives translation", () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(vars(es[k]), k).toBe(vars(en[k]));
  });
  it("no translation is empty", () => {
    for (const v of Object.values(es)) expect(v.trim().length).toBeGreaterThan(0);
  });
  it("resolves auto from the system language", () => {
    expect(resolveLanguage("auto", "es-ES")).toBe("es");
    expect(resolveLanguage("auto", "es-MX")).toBe("es");
    expect(resolveLanguage("auto", "fr-FR")).toBe("en");
    expect(resolveLanguage("en", "es-ES")).toBe("en");
    expect(resolveLanguage("es", "en-US")).toBe("es");
  });
  it("formats and switches language", () => {
    expect(format("a {x} b {y}", { x: 1 })).toBe("a 1 b {y}");
    setLanguage("es");
    expect(tr("server.start")).toBe("Iniciar");
    setLanguage("en");
    expect(tr("server.start")).toBe("Start");
  });
});

describe("per-project profiles", () => {
  it("round-trips a layout through normalization", () => {
    const s = defaultSettings();
    s.devices.count = 2;
    s.devices.slots[0].deviceId = "macbook-pro-16";
    s.devices.slots[0].window = { w: 1200, h: 700, x: 10, y: 10 };
    s.devices.slots[1].zoom = 0.75;
    s.preview.touch = false;
    s.preview.geo = { enabled: true, lat: 43.3, lon: -1.99, label: "Donostia" };
    s.projects.recent = [{ path: "/p/a", name: "a", command: "npm run dev", lastOpened: 1, layout: layoutOf(s), autoStart: true }];
    const back = normalizeSettings(JSON.parse(JSON.stringify(s)));
    const p = back.projects.recent[0];
    expect(p.autoStart).toBe(true);
    expect(p.layout?.devices.count).toBe(2);
    expect(p.layout?.devices.slots[0].deviceId).toBe("macbook-pro-16");
    expect(p.layout?.devices.slots[0].window?.w).toBe(1200);
    expect(p.layout?.devices.slots[1].zoom).toBe(0.75);
    expect(p.layout?.preview.geo.enabled).toBe(true);
  });
  it("discards a malformed layout and unknown devices", () => {
    const raw = {
      version: 1,
      projects: { recent: [{ path: "/p/b", name: "b", command: "x", lastOpened: 1, layout: { devices: { count: 9, slots: [{ deviceId: "nope" }] }, preview: 5 }, autoStart: "yes" }] },
    };
    const p = normalizeSettings(raw).projects.recent[0];
    expect(p.autoStart).toBeUndefined();
    expect(p.layout?.devices.count).toBe(1);
    expect(p.layout?.devices.slots[0].deviceId).not.toBe("nope");
  });
  it("github settings default and sanitise", () => {
    expect(defaultSettings().github).toEqual({ dir: null, owner: "" });
    expect(normalizeSettings({ github: { dir: "/x/gh", owner: " luisnian " } }).github).toEqual({ dir: "/x/gh", owner: "luisnian" });
    expect(normalizeSettings({ github: { owner: "bad name; rm -rf" } }).github.owner).toBe("");
  });
  it("language defaults to auto and rejects junk", () => {
    expect(defaultSettings().language).toBe("auto");
    expect(normalizeSettings({ language: "fr" }).language).toBe("auto");
    expect(normalizeSettings({ language: "es" }).language).toBe("es");
  });
});
