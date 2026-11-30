import { create } from "zustand";
import type { Language } from "../state/settings";
import { en, type Key } from "./en";
import { es } from "./es";

export type Lang = "en" | "es";
export type { Key };

const dicts: Record<Lang, Record<Key, string>> = { en, es };

/** Resolve "auto" against the system language. */
export function resolveLanguage(pref: Language, system: string | undefined = typeof navigator !== "undefined" ? navigator.language : "en"): Lang {
  if (pref === "en" || pref === "es") return pref;
  return (system ?? "en").toLowerCase().startsWith("es") ? "es" : "en";
}

interface LangStore {
  lang: Lang;
}
export const useLang = create<LangStore>(() => ({ lang: "en" }));

export function setLanguage(pref: Language) {
  const lang = resolveLanguage(pref);
  useLang.setState({ lang });
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}

export function format(template: string, vars?: Record<string, string | number>): string {
  return vars ? template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : template;
}

/** Translate outside React (store, toasts). */
export function tr(key: Key, vars?: Record<string, string | number>): string {
  return format(dicts[useLang.getState().lang][key] ?? en[key], vars);
}

/** Translate inside React; re-renders when the language changes. */
export function useT() {
  const lang = useLang((s) => s.lang);
  return (key: Key, vars?: Record<string, string | number>) => format(dicts[lang][key] ?? en[key], vars);
}
