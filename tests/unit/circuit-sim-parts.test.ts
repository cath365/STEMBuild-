import test from "node:test";
import assert from "node:assert/strict";
import { createState, ldrOhms, step, terminals, thermistorOhms, timer555, type SimElement } from "../../src/lib/circuit-sim/engine";
import { SIM_EXAMPLES } from "../../src/lib/circuit-sim/examples";

const example = (id: string) => structuredClone(SIM_EXAMPLES.find((e) => e.id === id)!.elements);
const first = (els: SimElement[], kind: SimElement["kind"], n = 0) => els.filter((e) => e.kind === kind)[n];
const near = (actual: number, expected: number, tolerance: number, label: string) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} not within ${tolerance} of ${expected}`);
function run(els: SimElement[], seconds: number, dt = 1e-3, pressed = new Set<string>(), state = createState()) {
  let result = step(els, state, dt, pressed);
  for (let t = dt; t < seconds; t += dt) result = step(els, state, dt, pressed);
  return { result, state };
}

test("part models: LDR, thermistor and 555 formulas", () => {
  assert.ok(ldrOhms({ id: "l", kind: "ldr", x1: 0, y1: 0, x2: 1, y2: 0, light: 0 }) > 150_000);
  assert.ok(ldrOhms({ id: "l", kind: "ldr", x1: 0, y1: 0, x2: 1, y2: 0, light: 1 }) < 1_500);
  near(thermistorOhms({ id: "t", kind: "thermistor", x1: 0, y1: 0, x2: 1, y2: 0, celsius: 25 }), 10_000, 1, "10 kΩ at 25 °C");
  assert.ok(thermistorOhms({ id: "t", kind: "thermistor", x1: 0, y1: 0, x2: 1, y2: 0, celsius: 50 }) < 5_000, "NTC falls when hot");
  near(timer555({ id: "x", kind: "timer555", x1: 0, y1: 0, x2: 1, y2: 0, r1: 10_000, r2: 47_000, value: 10e-6 }).frequency, 1.44 / ((10_000 + 2 * 47_000) * 10e-6), 0.01, "555 frequency");
  const pot: SimElement = { id: "p", kind: "potentiometer", x1: 0, y1: 0, x2: 4, y2: 0 };
  assert.equal(terminals(pot).length, 3);
});

test("potentiometer dimmer: less resistance, more LED current", () => {
  const els = example("pot-dimmer");
  const pot = first(els, "potentiometer"), led = first(els, "led").id;
  const current = (position: number) => { pot.position = position; return run(els, 0.005).result.readings.get(led)!.current; };
  const high = current(0.9), mid = current(0.5), low = current(0.02);
  assert.ok(high < mid && mid < low, `${high} < ${mid} < ${low}`);
  near(low, (9 - 2.1) / (220 + 94 + 12), 0.002, "nearly full brightness");
  assert.equal(run(els, 0.005).result.readings.get(led)!.burnt, undefined, "the fixed resistor protects the LED");
});

test("night light: the LED comes on only in the dark", () => {
  const els = example("night-light");
  const ldr = first(els, "ldr"), led = first(els, "led").id;
  const lit = (light: number) => { ldr.light = light; return run(els, 0.005).result.readings.get(led)!.level! > 0.3; };
  assert.equal(lit(0.8), false);
  assert.equal(lit(0.1), true);
  assert.equal(lit(0.95), false);
});

test("555 flasher toggles at about 1.4 Hz", () => {
  const els = example("flasher-555");
  const state = createState(), timer = first(els, "timer555").id;
  let edges = 0, last = "";
  for (let i = 0; i < 3000; i++) { const s = step(els, state, 1e-3).readings.get(timer)!.state!; if (last && s !== last) edges++; last = s; }
  // 3 s at ~1.39 Hz: about 8 transitions.
  assert.ok(edges >= 7 && edges <= 9, `${edges} transitions in 3 s`);
  const high = step(els, state, 1e-3);
  assert.ok(high.readings.get(timer)!.aux! > 1.3 && high.readings.get(timer)!.aux! < 1.5);
});

test("Zener regulator holds about 5.1 V as the battery changes", () => {
  const els = example("zener");
  const battery = first(els, "battery"), meter = first(els, "voltmeter").id;
  for (const volts of [9, 12, 15]) {
    battery.value = volts;
    near(run(els, 0.005).result.readings.get(meter)!.voltage, 5.1, 0.25, `${volts} V battery`);
  }
});

test("relay: pressing the button lights the separate lamp circuit", () => {
  const els = example("relay");
  const lamp = first(els, "lamp").id, button = first(els, "button").id, relay = first(els, "relay").id;
  assert.ok(run(els, 0.01).result.readings.get(lamp)!.level! < 0.01);
  const on = run(els, 0.01, 1e-3, new Set([button])).result;
  assert.equal(on.readings.get(relay)!.state, "on");
  assert.ok(on.readings.get(lamp)!.level! > 0.9);
});

test("heat alarm: the op-amp output flips when the thermistor warms up", () => {
  const els = example("heat-alarm");
  const sensor = first(els, "thermistor"), opamp = first(els, "opamp").id, led = first(els, "led").id;
  const at = (c: number) => { sensor.celsius = c; return run(els, 0.005).result; };
  const cold = at(25), hot = at(45);
  assert.equal(cold.readings.get(opamp)!.state, "low");
  assert.ok(cold.readings.get(led)!.level! < 0.01);
  assert.equal(hot.readings.get(opamp)!.state, "high");
  near(hot.readings.get(opamp)!.aux!, 12, 0.5, "output at the +12 V rail");
  assert.ok(hot.readings.get(led)!.level! > 0.5);
});

test("fuse blows on a short and stays open until reset", () => {
  const els = example("fuse");
  const fuse = first(els, "fuse").id, sw = first(els, "switch"), lamp = first(els, "lamp").id;
  const state = createState();
  assert.ok(run(els, 0.01, 1e-3, new Set(), state).result.readings.get(lamp)!.level! > 0.05);
  sw.closed = true;
  const shorted = run(els, 0.01, 1e-3, new Set(), state).result;
  assert.ok(shorted.readings.get(fuse)!.burnt);
  assert.ok(shorted.warnings.some((w) => /fuse blew/.test(w)));
  sw.closed = false;
  assert.ok(run(els, 0.01, 1e-3, new Set(), state).result.readings.get(lamp)!.level! < 0.01, "still dead until reset");
  assert.ok(run(els, 0.01, 1e-3, new Set(), createState()).result.readings.get(lamp)!.level! > 0.05, "a new fuse after reset");
});

test("inductor: the flyback diode carries the coil's current after the switch opens; without it, a spike", () => {
  const els = example("flyback");
  const sw = first(els, "switch"), diode = first(els, "diode").id, coil = first(els, "inductor").id;
  const state = createState();
  const steady = run(els, 0.2, 1e-4, new Set(), state).result;
  near(steady.readings.get(coil)!.current, 9 / 100.1, 0.003, "steady coil current");
  assert.equal(steady.readings.get(diode)!.state, "off");
  sw.closed = false;
  const after = run(els, 0.002, 1e-4, new Set(), state).result;
  assert.equal(after.readings.get(diode)!.state, "on");
  assert.ok(after.readings.get(diode)!.current > 0.05, "the coil current now flows through the diode");
  const withoutDiode = els.filter((e) => e.id !== diode);
  const s2 = createState();
  const close = withoutDiode.find((e) => e.kind === "switch")!; close.closed = true;
  run(withoutDiode, 0.2, 1e-4, new Set(), s2);
  close.closed = false;
  const spike = run(withoutDiode, 0.001, 1e-4, new Set(), s2).result;
  assert.ok(spike.warnings.some((w) => /spike/.test(w)), "kickback warning");
});
