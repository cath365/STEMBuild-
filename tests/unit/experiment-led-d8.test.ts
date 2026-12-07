import { test } from "node:test";
import assert from "node:assert/strict";
import { analyseLedD8, BLINK_D8_CODE, EMPTY_EVIDENCE, guidedSteps, outputPins, periodMs } from "../../src/lib/studio/experiments/led-d8";
import { columnX, railColumn, rowY } from "../../src/lib/studio/breadboard";
import { resistorBands, to2D, to3D } from "../../src/components/studio/bench-scene";
import type { PlacedPart, StudioDoc, StudioWire } from "../../src/lib/studio/circuit";

const BB = { x: 520, y: 40 };
const hole = (col: number, row: string) => ({ x: BB.x + columnX(col), y: BB.y + rowY(row) });
const bb: PlacedPart = { id: "bb", type: "breadboard", x: BB.x, y: BB.y, props: {} };
/** Resistor legs at (col, row c) and (col + 6, row c). */
const resistorAt = (col: number, ohms = 220, id = "r1"): PlacedPart => ({ id, type: "resistor", x: hole(col, "c").x, y: hole(col, "c").y - 12, props: { ohms } });
/** LED anode at (col, row e), cathode at (col + 1, row e); reversed turns it round. */
const ledAt = (col: number, reversed = false): PlacedPart => reversed
  ? { id: "l1", type: "led", x: hole(col, "e").x - 14, y: hole(col, "e").y, rot: 180, props: { colour: "red" } }
  : { id: "l1", type: "led", x: hole(col, "e").x - 14, y: hole(col, "e").y - 78, props: { colour: "red" } };
const w = (id: string, a: string, b: string): StudioWire => ({ id, a, b, colour: "blue" });
const doc = (parts: PlacedPart[], wires: StudioWire[], code = BLINK_D8_CODE): StudioDoc => ({ version: 2, name: "t", parts, wires, code } as unknown as StudioDoc);

const good = () => doc([bb, resistorAt(10), ledAt(16)], [w("w1", "uno:D8", "bb:a10"), w("w2", "bb:a17", "uno:GND_T")]);

test("the reference circuit is recognised: series, correct polarity, ~13.6 mA", () => {
  const a = analyseLedD8(good());
  assert.equal(a.resistorOnBoard, true);
  assert.equal(a.ledOnBoard, true);
  assert.equal(a.series, true);
  assert.equal(a.ok, true, JSON.stringify(a.faults));
  assert.ok(a.currentMa && Math.abs(a.currentMa - 13.6) < 0.1);
});

test("a reversed LED is reported as backwards, not as working", () => {
  const a = analyseLedD8(doc([bb, resistorAt(10), ledAt(16, true)], [w("w1", "uno:D8", "bb:a10"), w("w2", "bb:a17", "uno:GND_T")]));
  assert.equal(a.ok, false);
  assert.ok(a.faults.some((f) => f.id === "reversed-led"), JSON.stringify(a.faults.map((f) => f.id)));
});

test("both resistor legs in one rail strip: the resistor is bypassed", () => {
  const onRail: PlacedPart = { id: "r1", type: "resistor", x: BB.x + columnX(railColumn(1)), y: BB.y + 14 - 12, props: { ohms: 220 } };
  const a = analyseLedD8(doc([bb, onRail, ledAt(16)], [w("w1", "uno:D8", "bb:tp1"), w("w2", "bb:tp20", "bb:a16"), w("w3", "bb:a17", "uno:GND_T")]));
  assert.equal(a.resistorBypassed, true);
  assert.ok(a.faults.some((f) => f.id === "resistor-bypassed"));
  assert.equal(a.ok, false);
});

test("missing ground, and D8 shorted to GND, are both caught", () => {
  const noGnd = analyseLedD8(doc([bb, resistorAt(10), ledAt(16)], [w("w1", "uno:D8", "bb:a10")]));
  assert.ok(noGnd.faults.some((f) => f.id === "no-ground"));
  const short = analyseLedD8(doc([bb, resistorAt(10), ledAt(16)], [w("w1", "uno:D8", "bb:a10"), w("w2", "bb:a17", "uno:GND_T"), w("w3", "uno:D8", "uno:GND_B1")]));
  assert.ok(short.faults.some((f) => f.id === "short-d8-gnd"));
});

test("an LED straight on D8 without a resistor is an over-current fault", () => {
  const a = analyseLedD8(doc([bb, ledAt(16)], [w("w1", "uno:D8", "bb:a16"), w("w2", "bb:a17", "uno:GND_T")]));
  assert.ok(a.faults.some((f) => f.id === "no-resistor"));
});

test("a 10 kΩ resistor works but is flagged as very dim", () => {
  const a = analyseLedD8(doc([bb, resistorAt(10, 10_000), ledAt(16)], [w("w1", "uno:D8", "bb:a10"), w("w2", "bb:a17", "uno:GND_T")]));
  assert.equal(a.ok, true);
  assert.ok(a.faults.some((f) => f.id === "too-dim"));
});

test("output pins are read from the sketch, including named constants", () => {
  assert.deepEqual(outputPins(BLINK_D8_CODE), [8]);
  assert.deepEqual(outputPins("#define LED 8\nvoid setup(){ pinMode(LED, OUTPUT); }"), [8]);
  assert.deepEqual(outputPins("void setup(){ pinMode(13, OUTPUT); } // pinMode(8, OUTPUT)"), [13]);
});

test("guided steps complete only from real wiring and simulation evidence, in order", () => {
  const d = good();
  const a = analyseLedD8(d);
  let steps = guidedSteps(d, a, EMPTY_EVIDENCE);
  assert.deepEqual(steps.filter((s) => s.done).map((s) => s.id), ["board", "resistor", "led", "d8", "gnd", "check", "code"]);
  // Blink evidence from the simulation: 1 s on / 1 s off.
  const toggles = [0, 1000, 2000, 3000, 4000];
  steps = guidedSteps(d, a, { ...EMPTY_EVIDENCE, toggles, firstPeriodMs: 2000 });
  assert.ok(steps.find((s) => s.id === "run")!.done);
  assert.ok(!steps.find((s) => s.id === "faster")!.done);
  steps = guidedSteps(d, a, { ...EMPTY_EVIDENCE, toggles: [...toggles, 4250, 4500, 4750, 5000, 5250], firstPeriodMs: 2000 });
  assert.ok(steps.find((s) => s.id === "faster")!.done);
  // "Fix" cannot complete without a fault first; "save" needs the earlier steps.
  steps = guidedSteps(d, a, { ...EMPTY_EVIDENCE, toggles, firstPeriodMs: 2000, fixedAndBlinking: true, saved: true });
  assert.ok(!steps.find((s) => s.id === "fix")!.done);
  assert.ok(!steps.find((s) => s.id === "save")!.done);
  assert.equal(periodMs([0, 250, 500, 750, 1000]), 500);
});

test("3D bench mapping: canvas pixels to millimetres and back; resistor colour bands", () => {
  const p = to3D(700, 300), q = to2D(p.x, p.z);
  assert.ok(Math.abs(q.x - 700) < 1e-9 && Math.abs(q.y - 300) < 1e-9);
  assert.ok(Math.abs(to3D(16, 0).x - to3D(0, 0).x - 2.54) < 1e-9, "one hole pitch is 2.54 mm");
  assert.deepEqual(resistorBands(220), ["red", "red", "brown", "gold"]);
  assert.deepEqual(resistorBands(1000), ["brown", "black", "red", "gold"]);
  assert.deepEqual(resistorBands(10_000), ["brown", "black", "orange", "gold"]);
  assert.deepEqual(resistorBands(47_000), ["yellow", "violet", "orange", "gold"]);
});
