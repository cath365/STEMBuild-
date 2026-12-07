import test from "node:test";
import assert from "node:assert/strict";
import { ACTIVITIES, activityStatus, findActivity } from "../../src/lib/activities";
import { checkCADRobot, isRobotAssembly, wireCADRobot } from "../../src/lib/cad-robot-test";
import { ROADMAP } from "../../src/lib/learn/roadmap";
import { robotTemplate } from "../../src/lib/robot-cad";

const day = (n: number) => new Date(Date.UTC(2026, 10, n));

test("the activity catalogue covers every lesson, stage, challenge and robot, with unique keys and links", () => {
  const keys = ACTIVITIES.map((a) => `${a.kind}:${a.ref}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(ACTIVITIES.filter((a) => a.kind === "ROADMAP_STAGE").length, ROADMAP.length);
  assert.equal(ACTIVITIES.filter((a) => a.kind === "COMPONENT_LESSON").length, ROADMAP.flatMap((s) => [...s.core, ...s.more]).length);
  assert.equal(ACTIVITIES.filter((a) => a.kind === "ROBOT_BUILD").length, 7);
  assert.ok(ACTIVITIES.filter((a) => a.kind === "STUDIO_CHALLENGE").length >= 10);
  assert.equal(findActivity("COMPONENT_LESSON", "led")?.href, "/components/led");
  assert.equal(findActivity("STUDIO_CHALLENGE", "blink-2hz")?.href, "/studio?challenge=blink-2hz");
  assert.equal(findActivity("ROBOT_BUILD", "line-follower")?.href, "/3d-lab?robot=line-follower#robot-arena");
  assert.equal(findActivity("COMPONENT_LESSON", "not-a-part"), null);
});

test("lesson and robot status: not started, started, done", () => {
  assert.equal(activityStatus("COMPONENT_LESSON", "led", [], []).state, "not-started");
  assert.equal(activityStatus("COMPONENT_LESSON", "led", [{ kind: "COMPONENT_LESSON", ref: "led", startedAt: day(1), completedAt: null }], []).state, "started");
  const done = activityStatus("COMPONENT_LESSON", "led", [{ kind: "COMPONENT_LESSON", ref: "led", startedAt: day(1), completedAt: day(2) }], []);
  assert.equal(done.state, "done");
  assert.deepEqual(done.completedAt, day(2));
  assert.equal(activityStatus("ROBOT_BUILD", "led", [{ kind: "COMPONENT_LESSON", ref: "led", startedAt: day(1), completedAt: day(2) }], []).state, "not-started", "kinds do not mix");
});

test("challenge status comes from Maker Studio attempts", () => {
  const tries = [{ challengeId: "blink-2hz", passed: false, createdAt: day(1) }, { challengeId: "blink-2hz", passed: true, createdAt: day(2) }, { challengeId: "blink-2hz", passed: true, createdAt: day(3) }];
  assert.equal(activityStatus("STUDIO_CHALLENGE", "blink-2hz", [], tries.slice(0, 1)).detail, "1 try, not passed yet");
  const passed = activityStatus("STUDIO_CHALLENGE", "blink-2hz", [], tries);
  assert.equal(passed.state, "done");
  assert.equal(passed.detail, "Passed after 2 tries");
  assert.deepEqual(passed.completedAt, day(2));
});

test("a roadmap stage is done when every core lesson in it is learned", () => {
  const stage = ROADMAP[0];
  const learned = (slugs: string[]) => slugs.map((ref, i) => ({ kind: "COMPONENT_LESSON", ref, startedAt: day(1), completedAt: day(2 + i) }));
  assert.equal(activityStatus("ROADMAP_STAGE", stage.id, learned(stage.core.slice(0, 2)), []).detail, `2/${stage.core.length} lessons`);
  assert.equal(activityStatus("ROADMAP_STAGE", stage.id, learned(stage.core.slice(0, 2)), []).state, "started");
  const all = activityStatus("ROADMAP_STAGE", stage.id, learned(stage.core), []);
  assert.equal(all.state, "done");
  assert.deepEqual(all.completedAt, day(1 + stage.core.length));
});

test("CAD robot template: guides the learner, then passes once wired", () => {
  const template = robotTemplate();
  assert.ok(isRobotAssembly(template));
  const unwired = checkCADRobot(template);
  assert.equal(unwired.ready, false);
  assert.match(unwired.message, /15 connections still to make\. Next: Arduino Uno 5V → HC-SR04 ultrasonic sensor VCC/);
  const wired = wireCADRobot(template);
  assert.equal(checkCADRobot(wired).ready, true);
  const moved = { ...wired, parts: wired.parts.map((p, i) => (i === 1 ? { ...p, offset: [4, 0, 0] as [number, number, number] } : p)) };
  assert.match(checkCADRobot(moved).message, /Not on its mounting point: Arduino Uno/);
  const short = { ...wired, wires: [...(wired.wires ?? []), { from: 1, fromPin: "5V", to: 1, toPin: "GND", color: "#000000" }] };
  assert.match(checkCADRobot(short).message, /Short circuit/);
  const hidden = { ...wired, parts: wired.parts.map((p, i) => (i === 4 ? { ...p, visible: false } : p)) };
  assert.match(checkCADRobot(hidden).message, /Show the hidden parts first: HC-SR04 sensor/);
});
