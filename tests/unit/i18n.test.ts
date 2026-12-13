import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOCALE, LOCALES, fill, isLocale, pickLocale } from "../../src/lib/i18n/locales";
import { MESSAGES } from "../../src/lib/i18n/messages";

test("the visitor's own choice wins over the browser", () => {
  assert.equal(pickLocale("pt", "fr-FR,fr;q=0.9"), "pt");
  assert.equal(pickLocale("xx", "fr-FR,fr;q=0.9"), "fr");   // an unknown cookie is ignored
});

test("the browser's languages are tried in order of preference", () => {
  assert.equal(pickLocale(undefined, "fr-CD,fr;q=0.9,en;q=0.8"), "fr");
  assert.equal(pickLocale(undefined, "pt-MZ"), "pt");
  assert.equal(pickLocale(undefined, "pt-BR;q=0.5, fr;q=0.8"), "fr");
  assert.equal(pickLocale(undefined, "de-DE,ny;q=0.9,pt;q=0.7"), "pt");   // skips the languages we don't have
  assert.equal(pickLocale(undefined, "en-ZM,en;q=0.9,fr;q=0.5"), "en");
  assert.equal(pickLocale(undefined, "fr;q=0"), DEFAULT_LOCALE);   // q=0 means "not this one"
  assert.equal(pickLocale(undefined, ""), DEFAULT_LOCALE);
  assert.equal(pickLocale(undefined, null), DEFAULT_LOCALE);
  assert.equal(pickLocale(undefined, "*"), DEFAULT_LOCALE);
});

test("isLocale and fill", () => {
  assert.ok(isLocale("fr") && !isLocale("FR") && !isLocale(undefined));
  assert.equal(fill("All {count} projects →", { count: 24 }), "All 24 projects →");
  assert.equal(fill("{a} and {b}", { a: 1 }), "1 and {b}");   // a missing value stays visible, never "undefined"
});

/** Every text of a language, by its path, e.g. "home.title". */
function leaves(value: unknown, at = ""): Map<string, string | string[]> {
  const out = new Map<string, string | string[]>();
  if (typeof value === "string" || Array.isArray(value)) out.set(at, value as string | string[]);
  else for (const [k, v] of Object.entries(value as object)) for (const [p, x] of leaves(v, at ? `${at}.${k}` : k)) out.set(p, x);
  return out;
}
const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("every language has every text, none empty, with the same {slots} and list lengths as English", () => {
  const en = leaves(MESSAGES.en);
  assert.ok(en.size > 100);
  for (const locale of LOCALES) {
    const other = leaves(MESSAGES[locale]);
    assert.deepEqual([...other.keys()].sort(), [...en.keys()].sort(), locale);
    for (const [path, source] of en) {
      const text = other.get(path)!;
      if (Array.isArray(source)) {
        assert.ok(Array.isArray(text) && text.length === source.length, `${locale} ${path}: list length`);
        for (const item of text as string[]) assert.ok(item.trim(), `${locale} ${path}: empty item`);
      } else {
        assert.equal(typeof text, "string", `${locale} ${path}`);
        assert.ok((text as string).trim(), `${locale} ${path}: empty`);
        assert.equal(slots(text as string), slots(source), `${locale} ${path}: {slots} differ`);
      }
    }
  }
});

test("French and Portuguese are really translated, not copied from English", () => {
  for (const locale of ["fr", "pt"] as const) {
    const m = MESSAGES[locale];
    assert.notEqual(m.home.title, MESSAGES.en.home.title);
    assert.notEqual(m.common.signIn, MESSAGES.en.common.signIn);
    assert.notEqual(m.footer.about, MESSAGES.en.footer.about);
  }
});
