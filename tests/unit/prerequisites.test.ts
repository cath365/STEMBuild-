import test from "node:test";
import assert from "node:assert/strict";
import { allPrerequisites, findCycle, graphProblems, missingPrerequisites, prerequisiteStatus, topologicalOrder, wouldCreateCycle } from "../../src/lib/learn/prerequisites";
import { EDUCATION_LEVELS, LEVEL_INFO, levelRank, parseEducationLevel, suitsLevel } from "../../src/lib/learn/levels";
import { ROADMAP, STAGE_ORDER, currentStage, nextAfter, stageProgress } from "../../src/lib/learn/roadmap";

const graph = [
  { id: "ohm", requires: [] },
  { id: "pwm", requires: ["ohm"] },
  { id: "motors", requires: ["pwm"] },
  { id: "sensors", requires: ["ohm"] },
  { id: "pid", requires: ["motors", "sensors"] },
];

test("a valid graph has no problems and sorts prerequisites first, keeping the given order on ties", () => {
  assert.deepEqual(graphProblems(graph), []);
  assert.deepEqual(topologicalOrder(graph).map((n) => n.id), ["ohm", "pwm", "motors", "sensors", "pid"]);
  const shuffled = [graph[4], graph[2], graph[0], graph[3], graph[1]];
  const order = topologicalOrder(shuffled).map((n) => n.id);
  for (const node of graph) for (const required of node.requires) assert.ok(order.indexOf(required) < order.indexOf(node.id), `${required} before ${node.id}`);
});

test("cycles, self-references, duplicates and unknown ids are reported", () => {
  const cyclic = [{ id: "a", requires: ["c"] }, { id: "b", requires: ["a"] }, { id: "c", requires: ["b"] }];
  assert.ok(findCycle(cyclic));
  assert.throws(() => topologicalOrder(cyclic), /cycle/i);
  assert.match(graphProblems([{ id: "a", requires: ["a"] }]).join(), /requires itself/);
  assert.match(graphProblems([{ id: "a", requires: ["ghost"] }]).join(), /unknown "ghost"/);
  assert.match(graphProblems([{ id: "a", requires: [] }, { id: "a", requires: [] }]).join(), /twice/);
});

test("adding a link that would loop back is detected before it is saved", () => {
  assert.equal(wouldCreateCycle(graph, "ohm", "pid"), true);    // pid already depends on ohm
  assert.equal(wouldCreateCycle(graph, "pid", "pid"), true);
  assert.equal(wouldCreateCycle(graph, "sensors", "pwm"), false);
  assert.equal(wouldCreateCycle(graph, "new-lesson", "ohm"), false);
});

test("status, missing and transitive prerequisites", () => {
  const status = prerequisiteStatus(graph, new Set(["ohm", "pwm"]));
  assert.equal(status.get("ohm"), "done");
  assert.equal(status.get("motors"), "ready");
  assert.equal(status.get("sensors"), "ready");
  assert.equal(status.get("pid"), "locked");
  assert.deepEqual(missingPrerequisites(graph, "pid", new Set(["motors"])), ["sensors"]);
  assert.deepEqual(allPrerequisites(graph, "pid"), ["ohm", "pwm", "motors", "sensors"]);
});

test("education levels run from primary to postgraduate and reject unknown input", () => {
  assert.equal(EDUCATION_LEVELS[0], "PRIMARY");
  assert.equal(EDUCATION_LEVELS.at(-1), "POSTGRAD");
  for (const level of EDUCATION_LEVELS) assert.ok(LEVEL_INFO[level].label);
  assert.equal(parseEducationLevel("TVET"), "TVET");
  assert.equal(parseEducationLevel("tvet"), null);
  assert.equal(parseEducationLevel("'; DROP TABLE"), null);
  assert.equal(parseEducationLevel(undefined), null);
  assert.ok(levelRank("PRIMARY") < levelRank("POSTGRAD"));
  assert.equal(suitsLevel("SECONDARY", "UNDERGRAD_LOWER"), true);
  assert.equal(suitsLevel("POSTGRAD", "SECONDARY"), false);
});

test("the roadmap is a valid graph whose order matches the stage list", () => {
  assert.deepEqual(graphProblems(ROADMAP), []);
  assert.deepEqual(STAGE_ORDER.map((s) => s.id), ROADMAP.map((s) => s.id));
  for (const stage of ROADMAP) for (const required of stage.requires) {
    const before = ROADMAP.find((s) => s.id === required)!;
    assert.ok(levelRank(before.level) <= levelRank(stage.level), `${stage.id} is pitched below its prerequisite ${required}`);
  }
});

test("roadmap progress: first circuits is ready at the start, and finishing it unlocks sensing and motion together", () => {
  const empty = stageProgress(new Set());
  assert.equal(empty[0].status, "ready");
  assert.ok(empty.slice(1).every((p) => p.status === "locked"));
  assert.equal(currentStage(new Set()).id, "first-circuits");

  const basics = new Set(ROADMAP[0].core);
  const after = new Map(stageProgress(basics).map((p) => [p.stage.id, p]));
  assert.equal(after.get("first-circuits")!.status, "done");
  assert.equal(after.get("sensing")!.status, "ready");
  assert.equal(after.get("motion")!.status, "ready");
  assert.equal(after.get("buses")!.status, "locked");
  assert.deepEqual(after.get("buses")!.missing.map((s) => s.id), ["sensing"]);
  assert.equal(currentStage(basics).id, "sensing");

  // Motion done but sensing not: sensing is still the stage to work on.
  const withMotion = new Set([...basics, ...ROADMAP.find((s) => s.id === "motion")!.core]);
  assert.equal(currentStage(withMotion).id, "sensing");
  assert.equal(nextAfter("breadboard", new Set()), "led");                 // unchanged behaviour
});
