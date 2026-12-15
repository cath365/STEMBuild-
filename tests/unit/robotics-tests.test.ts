import { test } from "node:test";
import assert from "node:assert/strict";
import { GOAL, Referee, type Journey } from "../../src/lib/robotics/referee";
import { lineCarProject, robotCarProject } from "../../src/lib/robotics/robot-car";
import { handover, handoverText, readyToUpload } from "../../src/lib/robotics/handover";
import { evidenceFor } from "../../src/lib/workshop/evidence";
import { parseProject, type WorkshopProject } from "../../src/lib/workshop/project";
import { arenaRev, describeStep, designRev, drivePresets, firmwareRev, judgeDrive, staleness, type TestReport } from "../../src/lib/workshop/scenarios";
import { connect } from "../../src/lib/workshop/wiring";

// Driving tests and the hand-over to a real robot (Phase 5 step 4).
const car = robotCarProject(), line = lineCarProject();   // making them draws every part, which is slow
const id = (s: string) => s;
const copy = (p: WorkshopProject): WorkshopProject => structuredClone(p);

/** A robot that drives straight up from (0, 0) at 200 mm/s, seen every 50 ms. */
function drive(seconds: number, goal: { x: number; y: number; r: number } | null, touch: (t: number) => string[] = () => []) {
  const r = new Referee(); r.start(goal);
  for (let i = 0; i <= Math.round(seconds * 20); i++) { const t = i / 20; r.see({ t, x: 0, y: 200 * t, touched: touch(t), line: null }); }
  return r;
}

test("the referee: distance, the moment the goal is reached, and each touch once", () => {
  const j = drive(5, { x: 0, y: 700, r: 100 }, (t) => (t >= 1 && t <= 2 ? ["wall"] : t === 4 ? ["wall", "box"] : [])).journey();
  assert.ok(Math.abs(j.mm - 1000) < 1e-6); assert.equal(j.goalAt, 3); assert.equal(j.nearest, 0);
  assert.deepEqual(j.touches, [{ t: 1, id: "wall" }, { t: 4, id: "wall" }, { t: 4, id: "box" }], "a long touch is one touch; touching again later is another");
  assert.equal(drive(2, { x: 0, y: 700, r: 100 }).journey().goalAt, null); assert.equal(drive(2, { x: 0, y: 700, r: 100 }).journey().nearest, 300);
  assert.equal(drive(1, { x: 0, y: 50, r: 100 }).journey().goalAt, 0, "it started inside");
  const again = drive(5, { x: 0, y: 700, r: 100 }); again.start(null); assert.deepEqual([again.journey().mm, again.journey().goalAt, again.journey().touches], [0, null, []], "a new run starts from nothing");
});

const round = (from: number, turns: number, mm: (k: number) => number) => {
  const r = new Referee(); r.start(null);
  for (let i = 0; i <= 200; i++) { const k = i / 200; r.see({ t: k * 20, x: 0, y: 0, touched: [], line: { round: (((from + turns * k) % 1) + 1) % 1, mm: mm(k) } }); }
  return r.journey();
};
test("a lap counts across the loop's seam, either way round, and only when it is whole", () => {
  for (const turns of [1.02, -1.02]) { const j = round(0.9, turns, () => 12); assert.ok(j.lapAt! > 19 && j.lapAt! <= 20); assert.equal(j.off!.mm, 12); }
  assert.equal(round(0.2, 0.97, () => 5).lapAt, null);
  const back = round(0.2, 0, (k) => 5 + 40 * k); assert.equal(back.lapAt, null); assert.equal(back.off!.mm, 45);
  // What happens after the lap does not count against it.
  assert.equal(round(0, 2, (k) => (k > 0.7 ? 300 : 10)).off!.mm, 10);
});

test("judging: undecided until the time is up, and a touch counts only up to where the test ended", () => {
  const goal = { kind: "reach-goal", s: 4 } as const, clean = { kind: "no-touch" } as const;
  const at = (s: number, touch?: (t: number) => string[]) => drive(s, { x: 0, y: 700, r: 100 }, touch).journey();
  assert.equal(judgeDrive(goal, at(2), 0, id), null);
  assert.deepEqual(judgeDrive(goal, at(5), 0, id), { ok: true, observed: "reached after 3.0 s", at: 3 });
  assert.match(judgeDrive({ ...goal, s: 2 }, at(2), 0, id)!.observed, /not reached: it came within 30 cm/);
  assert.match(judgeDrive({ ...goal, s: 2 }, at(5), 0, id)!.observed, /too late: reached after 3\.0 s/);
  const inside = judgeDrive(goal, drive(1, { x: 0, y: 50, r: 100 }).journey(), 0, id)!; assert.equal(inside.ok, false); assert.match(inside.observed, /already stands in the goal/);
  const late = at(5, (t) => (t === 4 ? ["box"] : []));
  assert.equal(judgeDrive(clean, late, 3, id)!.ok, true, "it hit the box after reaching the goal at 3 s");
  assert.deepEqual([judgeDrive(clean, late, 4, () => "Box 1")!.ok, judgeDrive(clean, late, 4, () => "Box 1")!.observed], [false, "touched Box 1 at 4.0 s"]);
  assert.equal(judgeDrive(clean, at(2), 3, id), null, "the machine has not come that far yet");
  assert.equal(judgeDrive(clean, at(2), 0, id)!.ok, false, "a robot that has done nothing has not passed");
  assert.equal(judgeDrive({ kind: "drive", cm: 50, s: 3 }, at(2), 0, id), null);
  assert.equal(judgeDrive({ kind: "drive", cm: 50, s: 3 }, at(3), 0, id)!.ok, true);
  assert.match(judgeDrive({ kind: "drive", cm: 90, s: 3 }, at(3), 0, id)!.observed, /only 60 cm/);
  const lap = { kind: "follow-line", s: 25, mm: 80 } as const;
  assert.equal(judgeDrive(lap, round(0, 1.01, () => 20), 0, id)!.ok, true);
  assert.match(judgeDrive(lap, round(0, 1.01, (k) => 200 * k), 0, id)!.observed, /left the line/);
  assert.match(judgeDrive({ ...lap, s: 15 }, round(0, 0.5, () => 20) as Journey, 0, id)!.observed, /only \d+% of the way round/);
});

test("goals, resting arenas and driving steps are saved, and nonsense in a file is dropped", () => {
  const p = copy(car); p.arena = { size: 2000, goal: { x: 100, y: -300, r: 150 } };
  p.tests = [{ id: "t1", name: "T", steps: [{ kind: "reach-goal", s: 60 }, { kind: "follow-line", s: 60, mm: 80 }, { kind: "drive", cm: 50, s: 20 }, { kind: "no-touch" }] }];
  const back = parseProject(JSON.parse(JSON.stringify(p)))!;
  assert.deepEqual([back.arena, back.tests], [p.arena, p.tests]);
  const bad = JSON.parse(JSON.stringify(p)); bad.arena.goal = { x: "1", y: 0, r: 150 }; bad.tests[0].steps = [{ kind: "reach-goal", s: 1e9 }, { kind: "drive", cm: -4, s: 2 }, { kind: "no-touch", extra: 1 }];
  const cleaned = parseProject(bad)!; assert.deepEqual([cleaned.arena, cleaned.tests[0].steps], [{ size: 2000 }, [{ kind: "no-touch" }]]);
  const rest = parseProject({ ...JSON.parse(JSON.stringify(p)), arena: undefined, restArena: p.arena })!;
  assert.equal(rest.arena, undefined); assert.deepEqual(rest.restArena, p.arena);
});

test("the ready-made tests fit the arena, and their goal is clear of the robot, the boxes and the walls", () => {
  assert.deepEqual(drivePresets(line).map((t) => t.name), ["Go once round the line"]);
  assert.deepEqual(drivePresets(car).map((t) => t.name), ["Reach the goal without touching anything"]);
  assert.deepEqual(drivePresets({ ...car, arena: undefined }), []);
  const g = car.arena!.goal!, half = car.arena!.size / 2;
  assert.ok(g.r >= GOAL.min && g.r <= GOAL.max && Math.max(Math.abs(g.x), Math.abs(g.y)) + g.r < half);
  assert.ok(Math.hypot(g.x, g.y) > g.r + 200, "the robot does not start in it");
  for (const b of car.bodies) if (b.kind === "stock" && b.stockId === "test-object") assert.ok(Math.hypot(b.t.pos[0] + 50 - g.x, b.t.pos[1] + 50 - g.y) > g.r, `${b.name} stands in the goal`);
  assert.equal(describeStep({ kind: "follow-line", s: 60, mm: 80 }, id), "Go once round the line within 60 s, never more than 80 mm from it");
});

const report = (p: WorkshopProject, over: Partial<TestReport> = {}): TestReport => ({ id: "r1", scenarioId: p.tests[0].id, scenarioName: p.tests[0].name, at: 1, projectId: p.id, projectName: p.name, designRev: designRev(p), firmwareRev: firmwareRev(p), arenaRev: arenaRev(p), config: { sensorModel: "x", servoSpeed: "y", controller: "z" }, results: [], status: "pass", limitations: ["l"], simulated: ["s"], assumed: ["a"], measured: [{ name: "Distance driven", value: "90 cm" }], ...over });
test("a report keeps what was simulated apart from what was assumed, and goes out of date when the arena changes", () => {
  const p = copy(car), r = report(p); p.reports = [r];
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(p)))!.reports[0], r);
  assert.equal(staleness(r, p), null);
  assert.match(staleness(r, { ...p, arena: { ...p.arena!, size: 1500 } })!, /the arena changed since/);
  const moved = copy(p); moved.bodies.find((b) => b.kind === "stock" && b.stockId === "test-object")!.t.pos[0] += 10; assert.match(staleness(r, moved)!, /the arena changed/);
  assert.equal(staleness(r, { ...p, arena: { goal: p.arena!.goal, line: undefined, size: p.arena!.size } }), null, "the same arena, however it was put together");
  const { arenaRev: _, ...old } = r; void _; assert.equal(staleness(old, moved), null, "other reports do not depend on where the test object stands");
});
test("a report claims only what this project has", () => {
  const robot = { massG: 512, guessed: ["Flag"] }, a = evidenceFor(car, robot), b = evidenceFor(line, robot), stand = evidenceFor(car, null);
  const has = (e: typeof a, q: RegExp) => [...e.simulated, ...e.assumed, ...e.limitations].some((t) => q.test(t));
  assert.ok(has(a, /HC-SR04/) && !has(a, /line sensor/i) && has(a, /Boxes weigh 100 g/)); assert.ok(has(b, /19 mm black line/) && !has(b, /HC-SR04/) && !has(b, /Boxes/));
  assert.ok(a.assumed.some((t) => /512 g.*Guessed from size only: Flag/.test(t))); assert.ok(a.assumed.some((t) => /250 rpm at 6 V/.test(t)));
  assert.ok(!has(stand, /Tyre grip|walls and boxes/)); for (const e of [a, b, stand]) assert.match(e.limitations[0], /No real hardware was tested/);
});

test("hand-over: the wiring list, the jumpers, the Uno's missing power and the numbers to adjust come from the project", () => {
  const h = handover(car), l = handover(line), text = (x: typeof h, i: string) => x.checks.find((c) => c.id.startsWith(i))?.text ?? "";
  assert.equal(h.wires.length, car.circuit.wires.length);
  const trig = h.wires.find((w) => /D9$/.test(w.from))!; assert.match(trig.to, /TRIG/i); assert.equal(trig.colour, "blue"); assert.deepEqual([trig.fromEnd, trig.toEnd], ["Uno socket (male plug)", "pin (female plug)"]);
  assert.match(text(h, "en-on"), /Leave the ENA and ENB jumpers on/); assert.match(text(l, "en-off"), /Take the ENA and ENB jumpers off/); assert.equal(text(l, "en-on"), "");
  assert.ok(l.wireNotes.some((n) => /2 wires share .*5V, but the socket takes one/.test(n)), l.wireNotes.join("\n"));
  assert.match(text(h, "power"), /nothing supplies it.*7 to 12 V.*this 6 V battery is below it/);
  assert.match(text(h, "sonar"), /9600 baud/); assert.equal(text(l, "sonar"), ""); assert.match(text(l, "line"), /trimmer/);
  assert.match(text(h, "ground"), /joined together/);
  const apart = copy(car); apart.circuit.wires = apart.circuit.wires.filter((w) => !w.a.startsWith("uno:GND_B1")); assert.match(handover(apart).checks.find((c) => c.id === "ground")!.text, /WARNING/);
  assert.deepEqual(h.tune.map((t) => t.name), ["NEAR_CM", "TURN_MS", "DRIVE_MS"]); assert.deepEqual(l.tune.map((t) => t.name), ["SPEED", "TURN"]);
  // Only current reports are quoted.
  const p = copy(car); p.reports = [report(p)]; assert.equal(handover(p).tests.length, 1);
  assert.equal(handover({ ...p, circuit: { ...p.circuit, code: p.circuit.code + "\n" } }).tests.length, 0);
  const doc = handoverText(p, handover(p)); assert.match(doc, /has only been simulated/); assert.match(doc, /passed: distance driven 90 cm \| \|/); assert.match(doc, /```cpp[\s\S]*void loop/);
  assert.match(handoverText(car, h), /No driving test has been run/);
});

test("the upload stays locked until every first check is ticked, and while the wiring has a fault", () => {
  const h = handover(car), first = h.checks.filter((c) => c.first).map((c) => c.id);
  assert.ok(first.includes("off") && first.includes("wires") && first.includes("stand"));
  assert.equal(readyToUpload(h, new Set(), car).ok, false);
  for (const skip of first) assert.equal(readyToUpload(h, new Set(first.filter((x) => x !== skip)), car).ok, false, skip);
  assert.equal(readyToUpload(h, new Set(first), car).ok, true);
  const short = connect(copy(car), "uno:5V", "uno:GND_B1", "#e5484d").project, r = readyToUpload(handover(short), new Set(first), short);
  assert.equal(r.ok, false); assert.ok(r.faults.length);
});
