import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dayOf, httpsUrl, isPublic, LABS, nextStatus, parseInline, parseText, readArticleForm, readingMinutes, readyProblems, sectionsOf, slugify, statusAfterEdit, stepsFrom, type Status, type Step } from "../../src/lib/articles/content";

const STATUSES: Status[] = ["DRAFT", "REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"];
const STEPS: Step[] = ["submit", "return", "approve", "publish", "unpublish", "archive", "restore"];

test("no way to Published except through review and approval", () => {
  for (const s of STATUSES) for (const step of STEPS) {
    const to = nextStatus(s, step);
    if (to === "PUBLISHED") assert.deepEqual([s, step], ["APPROVED", "publish"]);
    if (to === "APPROVED") assert.deepEqual([s, step], ["REVIEW", "approve"]);
  }
  assert.equal(statusAfterEdit("APPROVED"), "REVIEW", "what was approved is what gets published");
  assert.equal(nextStatus("ARCHIVED", "restore"), "DRAFT");
  assert.equal(nextStatus("PUBLISHED", "unpublish"), "DRAFT", "it must be reviewed again");
  assert.deepEqual(stepsFrom("DRAFT"), ["submit", "archive"]);
});

test("only a published article whose time has come is public", () => {
  const now = new Date("2026-12-14T10:00:00Z"), past = new Date("2026-12-14T09:00:00Z"), later = new Date("2026-12-14T11:00:00Z");
  for (const status of STATUSES) assert.equal(isPublic({ status, publishedAt: past }, now), status === "PUBLISHED");
  assert.equal(isPublic({ status: "PUBLISHED", publishedAt: later }, now), false, "scheduled");
  assert.equal(isPublic({ status: "PUBLISHED", publishedAt: null }, now), false);
});

const ready = { intro: "A long enough introduction to the article for a reader.", sections: { changed: "a", matters: "b", how: "c" }, sources: [{ url: "https://example.org/" }], imagePath: null, imageAlt: null, imageCredit: null, imageLicence: null };
test("approval needs the main sections, a source, and the picture's rights", () => {
  assert.deepEqual(readyProblems(ready), []);
  assert.match(readyProblems({ ...ready, sources: [] }).join(), /source/);
  assert.match(readyProblems({ ...ready, sections: { changed: "a", how: "c" } }).join(), /Why does it matter/);
  assert.match(readyProblems({ ...ready, imagePath: "x", imageAlt: "A robot" }).join(), /credit and licence/);
});

function form(over: Record<string, string | string[]> = {}) {
  const f = new FormData();
  const values: Record<string, string | string[]> = { title: "A new sensor", intro: "Intro", topic: "robotics", level: "BEGINNER", tags: "Sensors, sensors, IoT", section_changed: "One\r\nTwo", source_title: ["Data sheet", ""], source_publisher: ["Maker", ""], source_url: ["https://example.org/a", ""], source_kind: ["DATASHEET", "NEWS"], source_date: ["2026-12-01", ""], ...over };
  for (const [k, v] of Object.entries(values)) for (const x of [v].flat()) f.append(k, x);
  return f;
}
test("the editor's form: read, cleaned, and every problem named", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  const good = readArticleForm(form(), now);
  assert.deepEqual(good.problems, []);
  assert.deepEqual(good.input.tags, ["sensors", "iot"]);
  assert.equal(good.input.sections.changed, "One\nTwo");
  assert.equal(good.input.sources.length, 1, "the empty row is ignored");
  assert.equal(good.input.byline, "STEMBuild editorial");
  const bad = readArticleForm(form({ title: "", topic: "gossip", level: "toString", project: "no-such-project", source_url: ["http://example.org", ""], source_date: ["2026-02-30", ""] }), now).problems.join("\n");
  for (const re of [/title/, /topic/, /level/, /projects no longer exists/, /https/, /not a real date/]) assert.match(bad, re);
  assert.match(readArticleForm(form({ source_date: ["2027-01-01", ""] }), now).problems.join(), /future/);
  assert.match(readArticleForm(form({ section_changed: "x".repeat(8001) }), now).problems.join(), /limit is 8000/);
});

test("text becomes data, never HTML, and unsafe links are only text", () => {
  assert.deepEqual(parseText("One\ntwo\n\n- a\n- **b**\n\n1. x\n\n### Head\n```\nif (a < b) {}\n```"), [
    { t: "p", c: [{ t: "text", v: "One two" }] }, { t: "ul", items: [[{ t: "text", v: "a" }], [{ t: "bold", v: "b" }]] },
    { t: "ol", items: [[{ t: "text", v: "x" }]] }, { t: "h", c: [{ t: "text", v: "Head" }] }, { t: "code", v: "if (a < b) {}" }]);
  assert.deepEqual(parseInline("[ok](/studio) and [no](javascript:alert(1))")[0], { t: "link", v: "ok", href: "/studio" });
  for (const bad of ["javascript:alert", "//evil.example", "/\\evil.example", "http://x.org", "data:text/html,x"]) assert.ok(parseInline(`[a](${bad})`).every((p) => p.t !== "link"), bad);
  assert.equal(parseText("<script>alert(1)</script>")[0].t, "p");
  assert.deepEqual(parseText("```\nnever closed"), [{ t: "code", v: "never closed" }]);
});

test("addresses, dates, stored sections and reading time", () => {
  assert.equal(slugify("  Édge AI: what's new? "), "edge-ai-what-s-new");
  assert.equal(httpsUrl("https://user@example.org"), null);
  assert.equal(httpsUrl("https://localhost"), null);
  assert.equal(dayOf("2026-13-01"), null);
  assert.deepEqual(sectionsOf({ changed: "x", how: 5, unknown: "y" }), { changed: "x" });
  assert.deepEqual(sectionsOf(null), {});
  assert.equal(readingMinutes("", { how: "word ".repeat(600) }), 3);
});

test("every lab an article can link to is a real page", () => {
  for (const { href } of LABS) assert.ok(existsSync(`src/app/[lang]${href}/page.tsx`), href);
});

test("the service worker keeps and reads the same cache the pages write", () => {
  const name = (file: string) => readFileSync(file, "utf8").match(/const ARTICLE_CACHE = "([^"]+)"/)?.[1];
  assert.ok(name("public/sw.js"));
  assert.equal(name("public/sw.js"), name("src/lib/articles/offline.ts"));
  assert.match(readFileSync("public/sw.js", "utf8"), /!\[[^\]]*ARTICLE_CACHE[^\]]*\]\.includes\(key\)/);   // not cleaned up with old caches
});
