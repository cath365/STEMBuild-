import test from "node:test";
import assert from "node:assert/strict";
import { PLACEMENT_QUESTIONS, componentsFromPlacement, parseStoredLevel, placementResult, type PlacementAnswers } from "../../src/lib/learn/placement";
import { ROADMAP, levelOf } from "../../src/lib/learn/roadmap";
import { componentCatalog } from "../../src/lib/build-catalog";
import { EDUCATION_LEVELS, suitsLevel } from "../../src/lib/learn/levels";

const allCorrect: PlacementAnswers = Object.fromEntries(PLACEMENT_QUESTIONS.map((q) => [q.stageId, q.answer]));
const allUnsure: PlacementAnswers = Object.fromEntries(PLACEMENT_QUESTIONS.map((q) => [q.stageId, null]));

test("there is exactly one valid placement question per roadmap stage", () => {
  assert.deepEqual(PLACEMENT_QUESTIONS.map((q) => q.stageId).sort(), ROADMAP.map((s) => s.id).sort());
  for (const q of PLACEMENT_QUESTIONS) {
    assert.ok(q.answer >= 0 && q.answer < q.options.length, `${q.stageId}: answer out of range`);
    assert.equal(new Set(q.options).size, q.options.length, `${q.stageId}: duplicate option`);
    assert.ok(q.why.length > 20, `${q.stageId}: explain the answer`);
  }
});

test("a complete beginner starts at stage 1 and nothing is passed", () => {
  const result = placementResult(allUnsure);
  assert.equal(result.start.id, "first-circuits");
  assert.deepEqual(result.passed, []);
  assert.deepEqual(componentsFromPlacement(result), []);
  assert.equal(placementResult({}).start.id, "first-circuits");
});

test("someone who knows everything passes every stage", () => {
  const result = placementResult(allCorrect);
  assert.equal(result.passed.length, ROADMAP.length);
  assert.deepEqual(result.heldBack, []);
  assert.equal(componentsFromPlacement(result).length, ROADMAP.reduce((n, s) => n + s.core.length, 0));
});

test("a lucky guess on an advanced stage cannot skip its foundations", () => {
  // Knows first circuits and power, but not sensing: power needs motion + connected, connected needs buses, buses needs sensing.
  const result = placementResult({ ...allUnsure, "first-circuits": allCorrect["first-circuits"], power: allCorrect.power });
  assert.deepEqual(result.passed.map((s) => s.id), ["first-circuits"]);
  assert.deepEqual(result.heldBack.map((s) => s.id), ["power"]);
  assert.equal(result.start.id, "sensing");
});

test("branches are respected: knowing motion but not sensing starts you at sensing", () => {
  const answers = { ...allUnsure, "first-circuits": allCorrect["first-circuits"], motion: allCorrect.motion };
  const result = placementResult(answers);
  assert.deepEqual(result.passed.map((s) => s.id), ["first-circuits", "motion"]);
  assert.equal(result.start.id, "sensing");
});

test("wrong answers count as not passed", () => {
  const wrong = Object.fromEntries(PLACEMENT_QUESTIONS.map((q) => [q.stageId, (q.answer + 1) % q.options.length]));
  assert.deepEqual(placementResult(wrong).passed, []);
});

test("stored level is validated", () => {
  assert.equal(parseStoredLevel("POSTGRAD"), "POSTGRAD");
  assert.equal(parseStoredLevel("phd"), null);
  assert.equal(parseStoredLevel(null), null);
});

test("every component has a level, and the level filter only ever widens as the level rises", () => {
  let previous = -1;
  for (const learner of EDUCATION_LEVELS) {
    const visible = componentCatalog.filter((c) => suitsLevel(levelOf(c.slug), learner)).length;
    assert.ok(visible >= previous, `${learner} sees fewer components than the level below`);
    previous = visible;
  }
  assert.equal(previous, componentCatalog.length, "the top level sees everything");
  assert.ok(componentCatalog.filter((c) => suitsLevel(levelOf(c.slug), "PRIMARY")).length > 0, "primary learners see something");
  assert.equal(levelOf("led"), "PRIMARY");
  assert.equal(levelOf("esp32"), "TVET");
});
