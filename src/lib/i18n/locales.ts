// The languages STEMBuild speaks, and how a visitor's language is chosen. Safe to import anywhere.
export const LOCALES = ["en", "fr", "pt"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/** The visitor's own choice, made with the language menu. A year long; it holds a language code only. */
export const LOCALE_COOKIE = "stembuild-lang";
/** Each language named in itself, so a visitor can find their own in the menu. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", fr: "Français", pt: "Português" };

export const isLocale = (value: unknown): value is Locale => typeof value === "string" && (LOCALES as readonly string[]).includes(value);

/** The visitor's choice if they made one, otherwise the first language their browser asks for that we have, otherwise English. */
export function pickLocale(chosen: string | undefined, acceptLanguage: string | null | undefined): Locale {
  if (isLocale(chosen)) return chosen;
  const wanted = (acceptLanguage ?? "").split(",").map((part, order) => {
    const [tag = "", ...params] = part.trim().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return { lang: tag.trim().toLowerCase().split("-")[0], q: q ? Number(q.slice(2)) : 1, order };
  }).filter((w) => w.lang && Number.isFinite(w.q) && w.q > 0).sort((a, b) => b.q - a.q || a.order - b.order);
  for (const w of wanted) if (isLocale(w.lang)) return w.lang;
  return DEFAULT_LOCALE;
}

/** Fills {name} slots in a translated sentence. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}
