import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNets, IDLE_BOARD, simulate } from "../../src/lib/studio/circuit";
import { posedBodies } from "../../src/lib/workshop/kinematics";
import { newProject, parseProject, type Body, type WorkshopProject } from "../../src/lib/workshop/project";
import { connect, disconnect, electricalIssues, linkElectronics, netOf, pinsOf, pinWorld, unlinkElectronics } from "../../src/lib/workshop/wiring";

function add(p: WorkshopProject, stockId: string, name: string, pos: [number, number, number]): { p: WorkshopProject; body: Body } {
  const body: Body = { id: `b-${p.bodies.length}`, kind: "stock", stockId, name, t: { pos, rot: [0, 0, 0] } };
  const linked = linkElectronics({ ...p, bodies: [...p.bodies, body] }, body).project;
  return { p: linked, body: linked.bodies.find((b) => b.id === body.id)! };
}
function dustbin() {
  let p = newProject("Smart dustbin");
  let r = add(p, "arduino-uno", "Arduino Uno R3", [0, 0, 0]); p = r.p; const uno = r.body;
  r = add(p, "hc-sr04", "HC-SR04", [100, 0, 0]); p = r.p; const sonar = r.body;
  r = add(p, "sg90", "SG90 servo", [0, 100, 0]); p = r.p; const servo = r.body;
  return { p, uno, sonar, servo };
}
const wire = (p: WorkshopProject, a: string, b: string) => { const r = connect(p, a, b, "#e5484d"); assert.equal(r.error, undefined, r.error); return r.project; };

test("electronic bodies become parts of the Maker Studio circuit; the Uno is the board", () => {
  const { p, uno, sonar, servo } = dustbin();
  assert.equal(uno.kind === "stock" && uno.studioPartId, "uno");
  assert.deepEqual(p.circuit.parts.map((x) => x.type).sort(), ["servo", "ultrasonic"]);
  assert.deepEqual(pinsOf(sonar).map((x) => x.endpoint.split(":")[1]), ["vcc", "trig", "echo", "gnd"]);
  assert.equal(pinsOf(servo).length, 3);
  assert.ok(pinsOf(uno).some((x) => x.endpoint === "uno:D9") && pinsOf(uno).some((x) => x.endpoint === "uno:5V"));
  // A second Uno is mechanical only.
  const second = add(p, "arduino-uno", "Spare Uno", [200, 0, 0]);
  assert.equal(second.body.kind === "stock" && second.body.studioPartId, undefined);
});

test("3D wires are real nets: the servo moves to the angle the board's pulse sets; the sonar is read on its pins", () => {
  let { p, sonar, servo } = dustbin();
  const S = (b: Body, pin: string) => `${b.kind === "stock" ? b.studioPartId : ""}:${pin}`;
  p = wire(p, "uno:5V", S(servo, "vcc")); p = wire(p, "uno:GND_B1", S(servo, "gnd")); p = wire(p, "uno:D9", S(servo, "signal"));
  p = wire(p, "uno:5V", S(sonar, "vcc")); p = wire(p, "uno:GND_T", S(sonar, "gnd")); p = wire(p, "uno:D7", S(sonar, "trig")); p = wire(p, "uno:D6", S(sonar, "echo"));
  const nets = buildNets(p.circuit);
  assert.equal(nets.of("uno:D9"), nets.of(S(servo, "signal")));
  assert.deepEqual(netOf(p, "uno:5V").sort(), ["uno:5V", S(servo, "vcc"), S(sonar, "vcc")].sort());
  // A 1500 µs pulse on D9 (what Servo.write(90) produces) → about 90°; 1000 µs → about 44°.
  const board = (us: number) => ({ ...IDLE_BOARD, mode: IDLE_BOARD.mode.map((m, i) => (i === 9 ? "output" as const : m)), pulseUs: IDLE_BOARD.pulseUs.map((v, i) => (i === 9 ? us : v)) });
  const sid = servo.kind === "stock" ? servo.studioPartId! : "";
  assert.equal(simulate(p.circuit, nets, board(1500)).views[sid].angle, 93);
  assert.equal(simulate(p.circuit, nets, board(1000)).views[sid].angle, 44);
  const link = simulate(p.circuit, nets, IDLE_BOARD).ultrasonic[0];
  assert.deepEqual([link.trigPin, link.echoPin], [7, 6]);
  assert.deepEqual(electricalIssues(p).filter((i) => i.level === "error"), []);
});

test("wiring mistakes are caught by the electrical checks", () => {
  let { p, servo, sonar } = dustbin();
  const S = (b: Body, pin: string) => `${b.kind === "stock" ? b.studioPartId : ""}:${pin}`;
  // Servo signal wired but no power or ground.
  p = wire(p, "uno:D9", S(servo, "signal"));
  assert.ok(electricalIssues(p).some((i) => /Servo has no power/.test(i.message)));
  // 5V straight to GND.
  const shorted = wire(p, "uno:5V", "uno:GND_T");
  assert.ok(electricalIssues(shorted).some((i) => i.level === "error" && /Short circuit/.test(i.message)));
  // HC-SR04 with power but TRIG/ECHO missing.
  p = wire(wire(p, "uno:5V", S(sonar, "vcc")), "uno:GND_B2", S(sonar, "gnd"));
  assert.ok(electricalIssues(p).some((i) => /TRIG and ECHO/.test(i.message)));
  // Duplicate and invalid wires are refused.
  assert.match(connect(p, "uno:D9", S(servo, "signal"), "#000000").error!, /already wired/);
  assert.match(connect(p, "uno:D9", "nonsense:pin", "#000000").error!, /pins of parts in this assembly/);
});

test("pins follow their body; removing a body removes its part and wires; wiring survives save and reload", () => {
  let { p, uno, servo } = dustbin();
  const sig = `${servo.kind === "stock" ? servo.studioPartId : ""}:signal`;
  p = wire(p, "uno:D9", sig);
  const before = pinWorld(p, posedBodies(p), "uno:D9")!;
  p = { ...p, bodies: p.bodies.map((b) => (b.id === uno.id ? { ...b, t: { pos: [10, 20, 30], rot: [0, 0, 90] } } : b)) };
  const after = pinWorld(p, posedBodies(p), "uno:D9")!;
  assert.notDeepEqual(before, after);
  // D9 is at (1.64 in, 2.0 in, 10.1 mm) on the board; turned 90° about Z and moved: (10 − 50.8, 20 + 41.656, 40.1).
  assert.ok(Math.abs(after[0] - (10 - 50.8)) < 1e-6 && Math.abs(after[1] - (20 + 1.64 * 25.4)) < 1e-6 && Math.abs(after[2] - 40.1) < 1e-6, `${after}`);
  const back = parseProject(JSON.stringify(p))!;
  assert.deepEqual(back.circuit.wires, p.circuit.wires);
  assert.deepEqual(back.bodies.map((b) => b.kind === "stock" && b.studioPartId), p.bodies.map((b) => b.kind === "stock" && b.studioPartId));
  const removed = unlinkElectronics(p, servo);
  assert.equal(removed.circuit.wires.length, 0);
  assert.ok(!removed.circuit.parts.some((x) => x.type === "servo"));
  assert.equal(disconnect(p, p.circuit.wires[0].id).circuit.wires.length, 0);
});
