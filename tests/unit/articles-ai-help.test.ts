import test from "node:test";
import assert from "node:assert/strict";
import { helpAvailable, helpPrompt, isQuestion, problemWith } from "../../src/lib/articles/ai-help";
import { buildProjects } from "../../src/lib/build-catalog";

const article = { title: "A sensor", intro: "It runs at 3.3 V and costs 1,500 kwacha.", sections: { changed: "Released in 2026.", outlook: "It may spread." } };
const ok = (s: string, q: Parameters<typeof problemWith>[0] = "simple") => problemWith(q, s, article);

test("an answer may only use the article's own numbers", () => {
  assert.equal(ok("The sensor needs 3.3 V and costs 1500 kwacha. It came out in 2026."), null);
  assert.match(ok("The sensor needs 5 V, so connect it to the 5 V pin.")!, /number/);
  assert.match(ok("Set the pin to 3.35 V before you start the board.")!, /number/);
  assert.equal(ok("1. What voltage does it need? Answer: 3.3 V.\n7. When did it come out? Answer: 2026.", "check"), null);
});

test("no web addresses, no invented projects, nothing dangerous", () => {
  const p = buildProjects[0];
  assert.match(ok("Read more about the sensor at example.org or elsewhere.")!, /web address/);
  assert.match(ok("Read [the data sheet](https://example.org/made-up) for details.")!, /link/);
  assert.equal(ok(`- [${p.title}](/build/${p.slug}) uses the same idea.`, "build"), null);
  assert.match(ok("- [Moon rocket](/build/moon-rocket) uses the same idea.", "build")!, /link/);
  assert.match(ok(`Look at [this project](/build/${p.slug}) to understand it.`)!, /link/);
  assert.match(ok("You could power the sensor straight from the mains supply.")!, /unsafe/);
  assert.match(ok("")!, /empty/);
});

test("the prompt marks predictions, and lists projects only when asked what to build", () => {
  assert.match(helpPrompt("simple", article), /What may come next \(prediction\)/);
  assert.doesNotMatch(helpPrompt("simple", article), /PROJECTS\n/);
  assert.ok(helpPrompt("build", article).includes(buildProjects[0].slug));
  assert.equal(isQuestion("toString"), false);
});

test("off without a key, and by the AI off switch", () => {
  const { AI_GATEWAY_API_KEY: k, VERCEL: v, AI_COACH_DISABLE_MODEL: d } = process.env;
  try {
    delete process.env.AI_GATEWAY_API_KEY; delete process.env.VERCEL; delete process.env.AI_COACH_DISABLE_MODEL;
    assert.equal(helpAvailable(), false);
    process.env.AI_GATEWAY_API_KEY = "x"; assert.equal(helpAvailable(), true);
    process.env.AI_COACH_DISABLE_MODEL = "true"; assert.equal(helpAvailable(), false);
  } finally { for (const [n, x] of [["AI_GATEWAY_API_KEY", k], ["VERCEL", v], ["AI_COACH_DISABLE_MODEL", d]] as const) if (x === undefined) delete process.env[n]; else process.env[n] = x; }
});
