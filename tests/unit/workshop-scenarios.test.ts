import { test } from "node:test";
import assert from "node:assert/strict";
import { newProject, parseProject, type WorkshopProject } from "../../src/lib/workshop/project";
import { designRev, dustbinPreset, firmwareRev, judge, LIMITATIONS, staleness, type TestReport } from "../../src/lib/workshop/scenarios";

function bin(): WorkshopProject {
  const p = newProject("Smart dustbin");
  p.circuit = { ...p.circuit, code: "void setup(){}\nvoid loop(){}", parts: [{ id: "s1", type: "ultrasonic", x: 0, y: 0, props: {} }, { id: "sv", type: "servo", x: 0, y: 0, props: {} }], wires: [{ id: "w1", a: "uno:D9", b: "sv:signal", colour: "#f5a524" }] };
  p.bodies.push(
    { id: "B", kind: "stock", stockId: "l298n", name: "Body", t: { pos: [0, 0, 0], rot: [0, 0, 0] } },
    { id: "L", kind: "stock", stockId: "l298n", name: "Lid", t: { pos: [0, 0, 80], rot: [0, 0, 0] } },
    { id: "S", kind: "stock", stockId: "hc-sr04", name: "Sensor", t: { pos: [0, -20, 40], rot: [90, 0, 0] }, studioPartId: "s1" },
    { id: "T", kind: "stock", stockId: "test-object", name: "Test object", t: { pos: [0, -300, 0], rot: [0, 0, 0] } },
  );
  p.joints.push({ id: "hinge", type: "revolute", name: "Lid hinge", parent: "B", child: "L", origin: [0, 0, 80], axis: "x", min: -90, max: 0, value: 0, drive: { studioPartId: "sv", kind: "servo-angle", servoAt0: 0, sign: -1 } });
  return p;
}
const report = (p: WorkshopProject): TestReport => ({ id: "r1", scenarioId: "sc", scenarioName: "Lid", at: 1, projectId: p.id, projectName: p.name, designRev: designRev(p), firmwareRev: firmwareRev(p), config: { sensorModel: "x", servoSpeed: "y", controller: "z" }, results: [{ step: 2, text: "Expect", ok: true, observed: "0.0°" }], status: "pass", limitations: LIMITATIONS });

test("revisions: moving the test object or editing code leaves the design revision; rewiring changes it", () => {
  const p = bin();
  const d0 = designRev(p), f0 = firmwareRev(p);
  const moved = { ...p, bodies: p.bodies.map((b) => (b.id === "T" ? { ...b, t: { pos: [0, -100, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] } } : b)) };
  assert.equal(designRev(moved), d0, "test objects are not part of the design");
  const recoded = { ...p, circuit: { ...p.circuit, code: p.circuit.code + "\n// tweak" } };
  assert.equal(designRev(recoded), d0);
  assert.notEqual(firmwareRev(recoded), f0);
  const rewired = { ...p, circuit: { ...p.circuit, wires: [{ id: "w1", a: "uno:D10", b: "sv:signal", colour: "#f5a524" }] } };
  assert.notEqual(designRev(rewired), d0);
  // A report knows when it no longer describes the project.
  const r = report(p);
  assert.equal(staleness(r, moved), null);
  assert.match(staleness(r, recoded)!, /the code changed/);
  assert.match(staleness(r, rewired)!, /design or wiring changed/);
});

test("expectations are judged on what the machine shows", () => {
  assert.deepEqual(judge({ kind: "expect-joint", jointId: "hinge", op: "<=", deg: -81 }, { joints: { hinge: -90 }, serialSinceStart: "" }), { ok: true, observed: "-90.0°" });
  assert.equal(judge({ kind: "expect-joint", jointId: "hinge", op: "<=", deg: -81 }, { joints: { hinge: -3 }, serialSinceStart: "" })!.ok, false);
  assert.equal(judge({ kind: "expect-serial", text: "Distance: 10" }, { joints: {}, serialSinceStart: "Distance: 30 cm\nDistance: 10 cm\n" })!.ok, true);
  assert.match(judge({ kind: "expect-serial", text: "OPEN" }, { joints: {}, serialSinceStart: "Distance: 30 cm\n" })!.observed, /not seen \(last line: “Distance: 30 cm”\)/);
  assert.equal(judge({ kind: "wait", s: 1 }, { joints: {}, serialSinceStart: "" }), null);
});

test("dustbin preset uses the project's own hinge and which way it opens", () => {
  const sc = dustbinPreset(bin(), "sc1")!;
  const checks = sc.steps.filter((s) => s.kind === "expect-joint");
  assert.deepEqual(checks.map((s) => s.kind === "expect-joint" && [s.op, s.deg]), [[">=", -5], ["<=", -81], [">=", -5], ["<=", -81]]);
  assert.equal(dustbinPreset(newProject("empty"), "x"), null, "no driven joint: no preset");
});

test("scenarios and reports are saved with the project; bad steps are dropped", () => {
  const p = bin();
  p.tests.push(dustbinPreset(p, "sc1")!);
  p.reports.push(report(p));
  const back = parseProject(JSON.stringify(p))!;
  assert.deepEqual(back.tests, p.tests);
  assert.deepEqual(back.reports, p.reports);
  const bad = parseProject({ ...p, tests: [{ id: "x", name: "x", steps: [{ kind: "place", mm: -5 }, { kind: "expect-joint", jointId: "nope", op: "<=", deg: 1 }, { kind: "wait", s: 2 }] }] })!;
  assert.deepEqual(bad.tests[0].steps, [{ kind: "wait", s: 2 }]);
  const { tests: _t, reports: _r, ...old } = p; void _t; void _r;
  assert.deepEqual(parseProject(JSON.stringify(old))!.tests, [], "older files open with no tests");
});
