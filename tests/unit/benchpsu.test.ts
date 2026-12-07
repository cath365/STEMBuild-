import test from "node:test";
import assert from "node:assert/strict";
import { loadCurrent, operate } from "../../src/lib/equipment/benchpsu";

const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const s = (vSet: number, iSet: number, on = true, ovp = 31) => ({ vSet, iSet, on, ovp });

test("constant voltage into a resistor obeys Ohm's law", () => {
  const r = operate(s(12, 1), { kind: "resistor", ohms: 100 });
  assert.equal(r.mode, "CV");
  near(r.v, 12, 1e-9); near(r.i, 0.12, 1e-9); near(r.powerW, 1.44, 1e-9);
});

test("crossover to constant current when the load wants more than the limit", () => {
  const r = operate(s(12, 0.05), { kind: "resistor", ohms: 100 });
  assert.equal(r.mode, "CC");
  near(r.i, 0.05, 1e-9); near(r.v, 5, 1e-6, "V = I × R in current limit");
  const short = operate(s(12, 0.5), { kind: "short", ohms: 0 });
  assert.equal(short.mode, "CC");
  assert.ok(short.v < 0.01 && Math.abs(short.i - 0.5) < 1e-9, "a short just sits at the current limit");
});

test("an LED without a resistor burns on CV but survives a 20 mA current limit", () => {
  const cv = operate(s(5, 3), { kind: "led-bare", ohms: 0 });
  assert.equal(cv.mode, "CV");
  assert.ok(cv.ledBurnt && cv.i > 1, `CV 5 V drives ${cv.i.toFixed(2)} A`);
  const cc = operate(s(5, 0.02), { kind: "led-bare", ohms: 0 });
  assert.equal(cc.mode, "CC");
  assert.ok(!cc.ledBurnt);
  near(cc.v, 1.9 + 0.02 * 2, 1e-6, "the LED sits just above its forward voltage");
});

test("LED with its resistor: about (V − Vf) ÷ R", () => {
  const r = operate(s(5, 1), { kind: "led-resistor", ohms: 150 });
  near(r.i, (5 - 1.9) / 152, 1e-9);
  assert.ok(!r.ledBurnt);
});

test("stalled motor draws far more than a running one; board browns out at low voltage", () => {
  assert.ok(loadCurrent({ kind: "motor-stall", ohms: 0 }, 6) > 5 * loadCurrent({ kind: "motor-run", ohms: 0 }, 6));
  assert.equal(operate(s(4, 1), { kind: "board", ohms: 0 }).boardBrownout, true);
  assert.equal(operate(s(5, 1), { kind: "board", ohms: 0 }).boardBrownout, false);
});

test("output off and over-voltage protection", () => {
  assert.equal(operate(s(12, 1, false), { kind: "resistor", ohms: 10 }).mode, "OFF");
  assert.equal(operate(s(12, 1, true, 10), { kind: "resistor", ohms: 10 }).mode, "OVP");
});
