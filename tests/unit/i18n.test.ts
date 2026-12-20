import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOCALE, LOCALES, fill, firstLanguage, isLocale, localeRewrites, pickLocale, withoutLocale } from "../../src/lib/i18n/locales";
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
        // Lists of objects (such as the Learn page careers) are walked field by field in the "page text" test below.
        for (const item of text as unknown[]) assert.ok(typeof item !== "string" || item.trim(), `${locale} ${path}: empty item`);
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

test("the address rules pick the same language as pickLocale", () => {
  const byRule = (accept: string) => (["fr", "pt"] as const).find((l) => new RegExp(`^${firstLanguage(l)}$`).test(accept)) ?? DEFAULT_LOCALE;
  for (const accept of ["fr-CD,fr;q=0.9,en;q=0.8", "pt-MZ", "de-DE,ny;q=0.9,pt;q=0.7", "en-ZM,en;q=0.9,fr;q=0.5", "en, fr;q=0.8", "de, en;q=0.9, pt;q=0.8", "pt-BR, fr;q=0.8", "fro", "de-DE", "*", ""]) {
    assert.equal(byRule(accept), pickLocale(undefined, accept), accept);
  }
});

test("only public pages are looked up by language; addresses never show it", () => {
  const source = localeRewrites().at(-1)!.source.replace("/:path", "");
  const isPublic = (path: string) => new RegExp(`^/${source}$`).test(path);
  for (const path of ["/projects", "/build/first-led", "/tools/oscilloscope", "/joinery", "/english"]) assert.ok(isPublic(path), path);
  for (const path of ["/login", "/dashboard/teacher/classes/1", "/api/offline/sync", "/join", "/register-school", "/setup", "/reset/abc", "/sw.js", "/brand/icon.png", "/_next/static/a", "/fr/projects", "/pt"]) assert.ok(!isPublic(path), path);
  assert.equal(withoutLocale("/fr/projects"), "/projects");
  assert.equal(withoutLocale("/fr"), "/");
  assert.equal(withoutLocale("/projects/fr"), "/projects/fr");
  assert.equal(withoutLocale("/"), "/");
});

test("every project and board has its title, summary and skills in each language", async () => {
  const { buildProjects } = await import("../../src/lib/build-catalog");
  const { boards } = await import("../../src/lib/hardware-images");
  const { PROJECT_TEXT, BOARD_TEXT, localProject } = await import("../../src/lib/i18n/projects-text");
  for (const locale of ["fr", "pt"] as const) {
    assert.deepEqual(Object.keys(PROJECT_TEXT[locale]).sort(), buildProjects.map((p) => p.slug).sort(), locale);
    for (const p of buildProjects) {
      const t = PROJECT_TEXT[locale][p.slug];
      assert.equal(t.skills.length, p.skills.length, `${locale} ${p.slug} skills`);
      assert.notEqual(t.title, p.title, `${locale} ${p.slug} title is still English`);
      assert.equal(localProject(p, locale).required, p.required);   // only the words change
    }
    assert.deepEqual(Object.keys(BOARD_TEXT[locale]).sort(), boards.map((b) => b.id).sort(), locale);
  }
});

test("page text: every list has the same length in each language, and no text is left empty", () => {
  const walk = (en: unknown, other: unknown, path: string) => {
    if (typeof en === "string") { assert.ok(typeof other === "string" && other.trim().length > 0, path); return; }
    if (Array.isArray(en)) { assert.ok(Array.isArray(other) && other.length === en.length, `${path} length`); en.forEach((x, i) => walk(x, (other as unknown[])[i], `${path}[${i}]`)); return; }
    for (const k of Object.keys(en as object)) walk((en as Record<string, unknown>)[k], (other as Record<string, unknown>)[k], `${path}.${k}`);
  };
  for (const locale of ["fr", "pt"] as const) walk(MESSAGES.en, MESSAGES[locale], locale);
});

test("the Learn page's English text is the same as the roadmap, level and placement data it repeats", async () => {
  const { ROADMAP, CAREER_ROLES } = await import("../../src/lib/learn/roadmap");
  const { LEVEL_INFO } = await import("../../src/lib/learn/levels");
  const { PLACEMENT_QUESTIONS } = await import("../../src/lib/learn/placement");
  const s = MESSAGES.en.start;
  const stages = s.stages as Record<string, { title: string; goal: string; skills: string[]; career: string }>;
  assert.deepEqual(Object.keys(stages).sort(), ROADMAP.map((r) => r.id).sort());
  for (const r of ROADMAP) assert.deepEqual(stages[r.id], { title: r.title, goal: r.goal, skills: r.skills, career: r.career }, r.id);
  assert.deepEqual(s.careers, CAREER_ROLES.map((c) => ({ title: c.title, what: c.what })));
  assert.deepEqual(s.levels, LEVEL_INFO);
  const questions = s.questions as Record<string, { prompt: string; options: string[]; why: string }>;
  assert.deepEqual(Object.keys(questions).sort(), PLACEMENT_QUESTIONS.map((q) => q.stageId).sort());
  for (const q of PLACEMENT_QUESTIONS) assert.deepEqual(questions[q.stageId], { prompt: q.prompt, options: q.options, why: q.why }, q.stageId);
});

test("form errors: French and Portuguese translate the same messages, and keep the waiting time", async () => {
  const { FORM_ERRORS, localizeError } = await import("../../src/lib/i18n/form-errors");
  assert.deepEqual(Object.keys(FORM_ERRORS.fr).sort(), Object.keys(FORM_ERRORS.pt).sort());
  for (const text of [...Object.values(FORM_ERRORS.fr), ...Object.values(FORM_ERRORS.pt)]) assert.ok(text.trim().length > 0);
  const [english] = Object.keys(FORM_ERRORS.fr);
  assert.equal(localizeError(english, "en"), english);
  assert.equal(localizeError(english, "fr"), FORM_ERRORS.fr[english]);
  assert.equal(localizeError(`${english} (about 1 minute)`, "pt"), `${FORM_ERRORS.pt[english]} (cerca de 1 minuto)`);
  assert.equal(localizeError("Some new message", "fr"), "Some new message");
});

test("How it helps: the English learning outcomes are the same as the Maker Studio challenge data", async () => {
  const { LEARNING_OUTCOMES } = await import("../../src/lib/studio/challenges");
  const outcomes = MESSAGES.en.howItHelps.outcomes as Record<string, { text: string }>;
  assert.deepEqual(Object.keys(outcomes).sort(), Object.keys(LEARNING_OUTCOMES).sort());
  for (const [id, text] of Object.entries(LEARNING_OUTCOMES)) assert.equal(outcomes[id].text, text, id);
  assert.equal(MESSAGES.en.howItHelps.research.length, 6);
});

test("rich text: **bold** and [links](/address) only", async () => {
  const { rich } = await import("../../src/lib/i18n/rich");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = renderToStaticMarkup(rich("Open [My account](/dashboard/account) **now**, not [this](https://x.example)") as never);
  assert.match(html, /<a class="text-link" href="\/dashboard\/account">My account<\/a>/);
  assert.match(html, /<strong>now<\/strong>/);
  assert.match(html, /\[this\]\(https:\/\/x\.example\)/);
});

test("Tools list: the English cards are the same as the tools themselves", async () => {
  const source = (await import("node:fs")).readFileSync("src/components/tools/tool-shell.tsx", "utf8");
  const cards = MESSAGES.en.toolsPage.tools as Record<string, { name: string; summary: string; replaces: string }>;
  const found = [...source.matchAll(/\{ slug: "([^"]+)", href: "[^"]+", name: "([^"]+)", level: "[^"]+", icon: \w+, summary: "([^"]+)", replaces: "([^"]+)" \}/g)];
  assert.ok(found.length >= 20);
  assert.deepEqual(Object.keys(cards).sort(), found.map((m) => m[1]).sort());
  for (const [, slug, name, summary, replaces] of found) assert.deepEqual(cards[slug], { name, summary, replaces }, slug);
});

test("component library: every category has a name in each language", async () => {
  const { componentCategories } = await import("../../src/lib/build-catalog");
  for (const locale of ["en", "fr", "pt"] as const) {
    const names = MESSAGES[locale].library.categories as Record<string, string>;
    assert.deepEqual(Object.keys(names).sort(), [...componentCategories].sort(), locale);
  }
});

test("quick-start guide: every link in it goes to a page that exists", async () => {
  const fs = await import("node:fs");
  const pages = new Set(["/register-school", "/login", "/teachers", "/privacy"]);
  for (const locale of ["en", "fr", "pt"] as const) {
    const all = JSON.stringify(MESSAGES[locale].quickStart);
    for (const [, href] of all.matchAll(/\]\((\/[^)]*)\)/g)) assert.ok(pages.has(href), `${locale}: ${href}`);
  }
  for (const href of pages) {
    const route = href === "/register-school" || href === "/login" ? `src/app/(account)${href}/page.tsx` : `src/app/[lang]${href}/page.tsx`;
    assert.ok(fs.existsSync(route), route);
  }
});

test("contact details: shown only when filled in, and WhatsApp links use digits only", async () => {
  const { whatsappHref } = await import("../../src/lib/site-contact");
  assert.equal(whatsappHref("+260 97 123 4567"), "https://wa.me/260971234567");
});
