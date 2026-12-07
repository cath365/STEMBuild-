import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { readGcode, type GcodeCheck } from "../../src/lib/workshop/gcode";
import { PrinterMachine, THERMAL, motionSeconds } from "../../src/lib/workshop/machine";
import { DEFAULT_SETTINGS, PRINTER_BY_ID, slice, toGcode, type SliceKernel, type SliceMesh } from "../../src/lib/workshop/slicer";

const printer = PRINTER_BY_ID["generic-large-300"];
let k: Kernel & SliceKernel & { Manifold: { new (m: unknown): SliceMesh }; Mesh: new (o: unknown) => unknown };
let check: GcodeCheck;
let slicerSeconds = 0;

before(async () => {
  const wasm = await Module(); wasm.setup(); k = wasm as unknown as typeof k;
  const part: PartDef = { id: "t", name: "Test block", params: [], features: [{ id: "b", type: "box", size: [20, 14, 1.6], at: [0, 0, 0], op: "add" }], mounts: [], material: "PLA", revision: 1 };
  const r = evaluatePart(k, part);
  const mesh = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices }));
  const sliced = slice(k, mesh, printer, DEFAULT_SETTINGS);
  const g = toGcode(sliced, printer, DEFAULT_SETTINGS, "PLA", "Test block");
  slicerSeconds = g.seconds;
  check = readGcode(g.gcode, { bed: printer.bed, height: printer.height, filament: printer.filament });
  assert.deepEqual(check.errors, []);
});

/** Run until `until` is true (or a time limit), in steps of `dt` simulated seconds. Returns all events. */
function run(m: PrinterMachine, until: () => boolean, dt = 2, limit = 20000) {
  const events = [];
  for (let t = 0; t < limit && !until(); t += dt) events.push(...m.tick(dt));
  return events;
}

test("machine: nothing moves until it is switched on; a print needs loaded G-code", () => {
  const m = new PrinterMachine(printer);
  assert.throws(() => m.jog("x", 10), /Switch the printer on/);
  assert.throws(() => m.start(), /Switch the printer on/);
  m.powerOn();
  assert.throws(() => m.start(), /Slice a part/);
});

test("machine: a full print heats, homes, then follows every G-code move to the end", () => {
  const m = new PrinterMachine(printer);
  m.powerOn(); m.load(check); m.start();
  let tempsAtFirstExtrusion: { nozzle: number; bed: number } | null = null;
  const events = [];
  for (let t = 0; t < 20000 && m.state !== "done"; t += 0.5) {
    events.push(...m.tick(0.5));
    if (!tempsAtFirstExtrusion && m.speeds.e > 0 && m.state === "printing") tempsAtFirstExtrusion = { ...m.temps };
  }
  assert.equal(m.state, "done");
  // Heated before extruding (M190 / M109 wait), within the controller's window.
  assert.ok(tempsAtFirstExtrusion && tempsAtFirstExtrusion.nozzle >= 205 - THERMAL.nozzle.window && tempsAtFirstExtrusion.bed >= 60 - THERMAL.bed.window, JSON.stringify(tempsAtFirstExtrusion));
  // Homing touched each endstop twice (fast, then slow) at the start; X and Y again at the end (G28 X Y).
  const hits = events.filter((e) => e.type === "endstop").map((e) => (e as { axis: string }).axis);
  assert.deepEqual(hits.slice(0, 6), ["x", "x", "y", "y", "z", "z"]);
  assert.deepEqual(hits.slice(6), ["x", "x", "y", "y"]);
  // Every extrusion move laid down its plastic; travel moves none.
  check.moves.forEach((mv, i) => assert.equal(m.flow[i], mv.extrude ? 1 : 0, `move ${i}`));
  assert.equal(m.progress, 1);
  // Where the end G-code leaves the head: X and Y homed, nozzle lifted 10 mm above the last layer.
  const lastZ = Math.max(...check.moves.filter((mv) => mv.extrude).map((mv) => mv.z));
  assert.equal(m.pos.x, 0); assert.equal(m.pos.y, 0); assert.ok(Math.abs(m.pos.z - (lastZ + 10)) < 1e-6);
  // Layers were reported in order.
  const layers = events.filter((e) => e.type === "layer").map((e) => (e as { layer: number }).layer);
  assert.deepEqual(layers, [...layers].sort((a, b) => a - b));
  assert.equal(layers.length, check.layers);
  assert.equal(m.fan, 0, "M107 at the end switched the fan off");
  assert.equal(m.motorsEnabled, false, "M84 at the end released the motors");
});

test("machine: motion time agrees with the slicer's estimate; heating adds a realistic wait", () => {
  const moving = motionSeconds(check);
  assert.ok(Math.abs(moving - slicerSeconds) / slicerSeconds < 0.03, `machine ${moving.toFixed(1)} s vs slicer ${slicerSeconds.toFixed(1)} s`);
  // Approximate heater model: a nozzle reaches 205 °C in roughly a minute or two, as typical hot ends do.
  const m = new PrinterMachine(printer);
  m.powerOn(); m.targets.nozzle = 205;
  let t = 0;
  while (m.temps.nozzle < 203.5 && t < 1000) { m.tick(0.5); t += 0.5; }
  assert.ok(t > 40 && t < 150, `nozzle heat-up ${t} s`);
});

test("machine: pause stops after the current move and nothing moves until resume; the result is the same", () => {
  const m = new PrinterMachine(printer);
  m.powerOn(); m.load(check); m.start();
  run(m, () => m.state === "printing" && m.moveIndex > check.moves.length / 2, 0.25);
  m.pause();
  run(m, () => m.state === "paused", 0.05);
  assert.equal(m.state, "paused");
  const at = { ...m.pos }, idx = m.moveIndex;
  assert.equal(m.moveFrac, 0, "paused on a move boundary");
  m.tick(120);
  assert.deepEqual(m.pos, at); assert.equal(m.moveIndex, idx);
  assert.deepEqual(m.speeds, { x: 0, y: 0, z: 0, e: 0 }, "silent while paused");
  assert.ok(m.temps.nozzle > 200, "heaters stay on while paused");
  m.resume();
  run(m, () => m.state === "done");
  assert.equal(m.state, "done");
  check.moves.forEach((mv, i) => assert.equal(m.flow[i], mv.extrude ? 1 : 0));
});

test("machine: cancel turns the heaters off and lifts the nozzle clear of the part", () => {
  const m = new PrinterMachine(printer);
  m.powerOn(); m.load(check); m.start();
  run(m, () => m.state === "printing" && m.layer >= 3, 0.25);
  const z = m.pos.z;
  m.cancel();
  run(m, () => m.speeds.z === 0 && m.pos.z > z, 0.1, 100);
  assert.equal(m.state, "cancelled");
  assert.deepEqual(m.targets, { nozzle: 0, bed: 0 });
  assert.ok(Math.abs(m.pos.z - (z + 10)) < 1e-6);
  assert.ok(m.progress < 1);
  m.load(check); m.start();
  assert.throws(() => m.start(), /busy/, "a second Start while printing is refused");
});

test("machine: emergency stop freezes everything until reset; homing is lost", () => {
  const m = new PrinterMachine(printer);
  m.powerOn(); m.home();
  run(m, () => m.state === "idle");
  assert.deepEqual(m.homed, { x: true, y: true, z: true });
  m.jog("x", 100);
  m.tick(0.5);
  m.emergencyStop();
  const at = { ...m.pos };
  m.tick(10);
  assert.deepEqual(m.pos, at);
  assert.throws(() => m.jog("x", 1), /Reset/);
  m.reset();
  assert.equal(m.state, "idle");
  assert.deepEqual(m.homed, { x: false, y: false, z: false });
});

test("machine: jogging respects the soft limits once homed", () => {
  const m = new PrinterMachine(printer);
  m.powerOn(); m.home(["x"]);
  run(m, () => m.state === "idle");
  m.jog("x", -50);
  const ev = run(m, () => m.state === "idle");
  assert.equal(m.pos.x, 0);
  m.jog("x", 1000);
  ev.push(...run(m, () => m.state === "idle"));
  assert.equal(m.pos.x, printer.bed[0]);
  assert.ok(ev.length >= 0);
});

test("training scenarios are labelled and change only the plastic laid down", () => {
  // Runout with a sensor: the printer pauses itself; resuming needs filament.
  const a = new PrinterMachine(printer);
  a.powerOn(); a.load(check); a.setScenario({ runoutAtLayer: 3, runoutSensor: true }); a.start();
  const ev = run(a, () => a.state === "runout", 0.5);
  assert.equal(a.state, "runout");
  assert.ok(ev.some((e) => e.type === "message" && /Training scenario/.test(e.text)));
  assert.throws(() => a.resume(), /Load filament/);
  a.loadFilament(); a.resume();
  run(a, () => a.state === "done");
  check.moves.forEach((mv, i) => assert.equal(a.flow[i], mv.extrude ? 1 : 0), "nothing lost when the sensor caught it");

  // Runout without a sensor: it keeps moving and prints nothing from that layer on.
  const b = new PrinterMachine(printer);
  b.powerOn(); b.load(check); b.setScenario({ runoutAtLayer: 3 }); b.start();
  run(b, () => b.state === "done");
  check.moves.forEach((mv, i) => { if (mv.extrude) assert.equal(b.flow[i], mv.layer >= 3 ? 0 : 1); });

  // A clog reduces flow layer by layer.
  const c = new PrinterMachine(printer);
  c.powerOn(); c.load(check); c.setScenario({ clogAtLayer: 2 }); c.start();
  run(c, () => c.state === "done");
  const flowAt = (layer: number) => c.flow[check.moves.findIndex((mv) => mv.extrude && mv.layer === layer)];
  assert.equal(flowAt(1), 1); assert.ok(Math.abs(flowAt(2) - 0.7) < 1e-6); assert.ok(Math.abs(flowAt(3) - 0.4) < 1e-6);
});
