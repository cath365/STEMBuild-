import { test } from "node:test";
import assert from "node:assert/strict";
import { CELL_OHMS, L298, rpm, stepMotors, STOPPED, TT_MOTOR, type MotorDrive } from "../../src/lib/robotics/drivetrain";
import { buildNets, IDLE_BOARD, simulate, type BoardSnapshot, type PlacedPart } from "../../src/lib/studio/circuit";
import { checkConnections } from "../../src/lib/studio/validate";
import { newProject, parseProject, type Joint } from "../../src/lib/workshop/project";
import { heldMotors, turnJoints } from "../../src/lib/workshop/run";
import { connect, electricalIssues, linkElectronics, PINS_3D } from "../../src/lib/workshop/wiring";
import { PART_BY_TYPE } from "../../src/lib/studio/parts";
import { STOCK_BY_ID } from "../../src/lib/workshop/catalog";

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
/** A motor straight on a bench supply (no battery drop, no driver chip). */
const bench = (volts: number, duty = 1): MotorDrive => ({ duty, brake: 0, volts, battery: null, via: "switch" });
const l298 = (duty: number, brake = 0): MotorDrive => ({ duty, brake, volts: 6, battery: "bat", via: "l298n" });
/** Steady running: 2 s to settle, then one short step (so the start-up surge is not in the averages). */
const settle = (drives: Record<string, MotorDrive>, load = {}, held = new Set<string>()) => stepMotors(drives, stepMotors(drives, {}, 2, load, held).motors, 0.01, load, held);

test("TT motor: fitted to the 6 V bench test, and it predicts the 3 V and 4.5 V ones within 15 %", () => {
  // Adafruit 3777: volts, no-load rpm, stall A.
  for (const [v, free, stall, tol] of [[6, 250, 1.5, 0.001], [4.5, 185, 1.2, 0.15], [3, 120, 1.1, 0.35]] as const) {
    near(rpm(settle({ m: bench(v) }).motors.m.w), free, free * Math.min(tol, 0.15), `${v} V free speed`);
    near(settle({ m: bench(v) }, {}, new Set(["m"])).motors.m.amps, stall, stall * tol, `${v} V stall current`);   // at 3 V the real motor takes more: its resistance is not constant
  }
  near(settle({ m: bench(6) }).motors.m.amps, 0.16, 1e-3, "free current");
  near(settle({ m: bench(6) }, {}, new Set(["m"])).motors.m.torque, 0.0785, 1e-4, "stall torque 0.8 kg·cm");
});

test("through an L298N from 4 AA cells: the speed worked out by hand", () => {
  // Free-running current 0.16 A. 6 V − 0.8 Ω × 0.16 A = 5.872 V; the chip takes 1.4 + 1.15 × 0.16 = 1.584 V;
  // the winding 4 Ω × 0.16 = 0.64 V. What is left, 3.648 V, is back-EMF: / 0.20473 V·s = 17.82 rad/s = 170 rpm.
  const one = settle({ a: l298(1) });
  near(rpm(one.motors.a.w), 170.1, 0.5, "one motor");
  near(one.batteries.bat.volts, 6 - 4 * CELL_OHMS * 0.16, 0.002, "battery voltage");
  // Two motors pull the battery down by 0.8 Ω × 0.32 A: 3.52 V of back-EMF, 164 rpm.
  const two = settle({ a: l298(1), b: l298(-1) });
  near(rpm(two.motors.a.w), 164.2, 0.5, "with a second motor"); near(rpm(two.motors.b.w), -164.2, 0.5, "the second, backwards");
  near(two.batteries.bat.amps, 0.32, 0.002, "both currents come from the battery");
  // Stalled: (6 − 1.4) / (4 + 0.8 + 1.15) = 0.773 A.
  near(settle({ a: l298(1) }, {}, new Set(["a"])).motors.a.amps, 0.773, 0.001, "stall current");
  assert.deepEqual([L298.dropVolts + L298.dropOhms, L298.dropVolts + 2 * L298.dropOhms].map((v) => +v.toFixed(2)), [2.55, 3.7], "datasheet typical drops at 1 A and 2 A");
});

test("load slows a motor; too much load stops it; a load never turns into free energy", () => {
  const loads = [0, 0.01, 0.02, 0.03].map((t) => settle({ a: l298(1) }, { a: t }).motors.a.w);
  for (let i = 1; i < loads.length; i++) assert.ok(loads[i] < loads[i - 1], `more load, slower: ${loads}`);
  // Most torque through the driver: 0.05855 N·m/A × (0.773 − 0.16) A = 0.0359 N·m.
  assert.equal(settle({ a: l298(1) }, { a: 0.037 }).motors.a.w <= 0.5, true);
  assert.ok(settle({ a: l298(1) }, { a: 0.034 }).motors.a.w > 0);
  // Not powered: a push smaller than the gearbox friction (0.0094 N·m) does not move it.
  assert.equal(settle({ a: l298(0) }, { a: 0.009 }).motors.a.w, 0);
});

test("PWM sets the speed, half power is slower than full, a whisper of PWM does not start it", () => {
  const at = (d: number) => settle({ a: l298(d) }).motors.a.w;
  assert.ok(at(1) > at(0.5) && at(0.5) > at(0.25) && at(0.25) > 0);
  assert.equal(at(0.1), 0, "0.1 × 0.77 A is less than the 0.16 A friction takes");
});

test("stopping: the driver's brake stops a wheel faster than coasting, and it never turns back", () => {
  const spinning = settle({ a: l298(1) }).motors;
  const time = (d: MotorDrive) => { let m = { ...spinning }, t = 0; while (m.a.w > 0 && t < 2) { m = stepMotors({ a: d }, m, 0.001).motors as typeof m; t += 0.001; } assert.equal(m.a.w, 0); return t; };
  assert.ok(time(l298(0, 1)) < 0.8 * time(l298(0)), "brake beats coast");
  assert.deepEqual(stepMotors({ a: l298(0) }, { a: STOPPED }, 0.1).motors.a, STOPPED);
});

test("the answer does not depend on how the time is cut up", () => {
  const whole = stepMotors({ a: l298(1) }, {}, 0.12).motors.a.w;
  let m = {}; for (let i = 0; i < 12; i++) m = stepMotors({ a: l298(1) }, m, 0.01).motors;
  near((m as Record<string, { w: number }>).a.w, whole, 1e-9, "12 short steps");
});

// ---------- the circuit ----------
const P = (id: string, type: PlacedPart["type"], props: PlacedPart["props"] = {}): PlacedPart => ({ id, type, x: 0, y: 0, props });
const W = (pairs: [string, string][]) => pairs.map(([a, b], i) => ({ id: `w${i}`, a, b, colour: "#000000" }));
const car = { parts: [P("d", "l298n"), P("bat", "battery", { volts: 6 }), P("L", "dc-motor"), P("R", "dc-motor")],
  wires: W([["bat:plus", "d:vs"], ["bat:minus", "d:gnd"], ["uno:GND_B1", "d:gnd"], ["uno:D4", "d:in1"], ["uno:D5", "d:in2"], ["uno:D6", "d:in3"], ["uno:D7", "d:in4"],
    ["d:out1", "L:plus"], ["d:out2", "L:minus"], ["d:out3", "R:plus"], ["d:out4", "R:minus"]]) };
const board = (duty: Record<number, number>): BoardSnapshot => ({ ...IDLE_BOARD, duty: IDLE_BOARD.duty.map((_, i) => duty[i] ?? 0), mode: IDLE_BOARD.mode.map((m, i) => (i in duty ? "output" : m)) });
const run = (doc: typeof car, duty: Record<number, number>) => simulate(doc, buildNets(doc), board(duty));

test("L298N: the datasheet's table: forward, reverse, brake, and coast with the enable low", () => {
  const go = run(car, { 4: 1, 5: 0, 6: 0, 7: 1 });
  assert.equal(go.views.L.drive!.duty, 1); assert.equal(go.views.R.drive!.duty, -1);
  assert.equal(go.views.L.direction, 1); assert.equal(go.views.R.direction, -1);
  assert.equal(go.views.L.drive!.battery, "bat");
  const stop = run(car, { 4: 0, 5: 0, 6: 1, 7: 1 });
  for (const m of ["L", "R"]) assert.deepEqual([stop.views[m].drive!.duty, stop.views[m].drive!.brake], [0, 1], "C = D: fast stop");
  const en = { parts: car.parts, wires: [...car.wires, ...W([["uno:D3", "d:ena"]]).map((w) => ({ ...w, id: "en" }))] };
  assert.deepEqual([0, 1].map((e) => { const d = run(en, { 3: e, 4: 1, 5: 0 }).views.L.drive!; return [d.duty, d.brake]; }), [[0, 0], [1, 0]], "enable LOW: coasts");
  near(run(en, { 3: 0.5, 4: 1, 5: 0 }).views.L.drive!.duty, 0.5, 1e-9, "PWM on the enable");
  // PWM on IN1 with IN2 LOW: driven part of the time, braked the rest.
  const pwm = run(car, { 4: 0.6, 5: 0 }).views.L.drive!;
  near(pwm.duty, 0.6, 1e-9, "duty"); near(pwm.brake, 0.4, 1e-9, "brake");
  assert.deepEqual(checkConnections(car).filter((i) => i.level !== "info"), []);
  assert.deepEqual(go.warnings.filter((w) => w.level !== "info"), []);
});

test("L298N wiring faults: each one stops the motors and says why", () => {
  const without = (a: string, b: string) => ({ ...car, wires: car.wires.filter((w) => !(w.a === a && w.b === b)) });
  const fault = (doc: typeof car, words: RegExp) => { const r = run(doc, { 4: 1, 5: 0, 6: 1, 7: 0 }); assert.ok(r.warnings.some((w) => words.test(w.message)), `${words}: ${r.warnings.map((w) => w.message)}`); assert.equal(r.views.L.drive?.duty ?? 0, 0); };
  fault(without("uno:GND_B1", "d:gnd"), /do not share a ground/);
  fault(without("bat:plus", "d:vs"), /no motor power/);
  fault({ ...car, parts: car.parts.map((p) => (p.id === "bat" ? { ...p, props: { volts: 3 } } : p)) }, /at least 4.8 V/);
  fault(without("d:out2", "L:minus"), /two terminals/);
  // Motors crossed between the two sides: both ends of each are HIGH when driving forwards, so neither turns.
  const crossed = { ...car, wires: car.wires.map((w) => (w.b === "L:minus" ? { ...w, a: "d:out3" } : w.b === "R:plus" ? { ...w, a: "d:out2" } : w)) };
  assert.equal(run(crossed, { 4: 1, 5: 0, 6: 1, 7: 0 }).views.L.drive!.duty, 0);
});

test("connection check: one motor on an L298N needs nothing on the other side or on the enable jumpers", () => {
  const open = (drop: RegExp) => checkConnections({ ...car, wires: car.wires.filter((w) => !drop.test(`${w.a} ${w.b}`)) }).filter((i) => i.partId === "d").map((i) => i.message);
  assert.deepEqual(open(/in3|in4|out3|out4/), []);
  assert.deepEqual(open(/in3/).length, 1, "a side in use with one input missing is reported");
});

test("a motor on a MOSFET still works, and now tells the motor model its battery and duty", () => {
  const doc = { parts: [P("b", "battery", { volts: 6 }), P("m", "dc-motor"), P("q", "mosfet")], wires: W([["b:plus", "m:plus"], ["m:minus", "q:d"], ["q:s", "uno:GND_B1"], ["b:minus", "uno:GND_B2"], ["uno:D9", "q:g"]]) };
  const v = simulate(doc, buildNets(doc), board({ 9: 0.5 })).views.m;
  assert.deepEqual(v.drive, { duty: 0.5, brake: 0, volts: 6, battery: "b", via: "switch" });
  assert.equal(v.speed, 0.5);
});

// ---------- the Workshop ----------
test("Workshop: Uno, L298N, motor and battery wire together by their real pins, and a wheel joint turns at the motor's speed", () => {
  for (const id of ["tt-motor", "l298n"]) {
    const type = STOCK_BY_ID[id].studio as keyof typeof PART_BY_TYPE;
    assert.deepEqual(PINS_3D[id].map((p) => p.pin).sort(), PART_BY_TYPE[type].pins.map((p) => p.id).sort(), `${id}: every pin of the electrical part is on the body`);
  }
  let p = newProject("Wheel");
  const stock = (id: string, stockId: string) => { const b = { id, kind: "stock" as const, stockId, name: id, t: { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] } }; p = { ...p, bodies: [...p.bodies, b] }; p = linkElectronics(p, b).project; };
  stock("UNO", "arduino-uno"); stock("DRV", "l298n"); stock("MOT", "tt-motor"); stock("BAT", "battery-4aa"); stock("WHEEL", "kit-wheel");
  const part = (id: string) => (p.bodies.find((b) => b.id === id) as { studioPartId: string }).studioPartId;
  const wire = (a: string, b: string) => { const r = connect(p, a, b, "#ff0000"); assert.equal(r.error, undefined); p = r.project; };
  wire(`${part("BAT")}:plus`, `${part("DRV")}:vs`); wire(`${part("BAT")}:minus`, `${part("DRV")}:gnd`); wire("uno:GND_B1", `${part("DRV")}:gnd`);
  wire("uno:D4", `${part("DRV")}:in1`); wire("uno:D5", `${part("DRV")}:in2`); wire(`${part("DRV")}:out1`, `${part("MOT")}:plus`); wire(`${part("DRV")}:out2`, `${part("MOT")}:minus`);
  assert.deepEqual(electricalIssues(p).filter((i) => i.level !== "info"), []);
  const j: Joint = { id: "axle", type: "revolute", name: "Axle", parent: "MOT", child: "WHEEL", origin: [0, 0, 0], axis: "y", min: -180, max: 180, value: 0, drive: { studioPartId: part("MOT"), kind: "motor-speed", sign: -1 } };
  p.joints.push(j);
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(p)))!.joints[0].drive, j.drive, "the drive is kept when the project is saved");
  const m = { [part("MOT")]: { w: Math.PI / 2, amps: 0, torque: 0 } };
  near(turnJoints(p, m, { axle: 0 }, 1).axle, -90, 1e-9, "a quarter turn a second, reversed");
  near(turnJoints(p, m, { axle: -170 }, 1).axle, 100, 1e-9, "it keeps going past 180°");
  // A joint with stops: the motor is held there, only in the direction of the stop.
  p.joints[0] = { ...j, min: -30, max: 30 };
  near(turnJoints(p, m, { axle: -20 }, 1).axle, -30, 1e-9, "the stop");
  const drives = (duty: number) => ({ [part("MOT")]: { ...l298(duty) } });
  assert.equal(heldMotors(p, drives(1), { axle: -30 }).size, 1); assert.equal(heldMotors(p, drives(-1), { axle: -30 }).size, 0);
});
