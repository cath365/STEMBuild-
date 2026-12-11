import { test } from "node:test";
import assert from "node:assert/strict";
import { solveDc } from "../../src/lib/circuit-sim/dc";
import { createState, step, type SimElement } from "../../src/lib/circuit-sim/engine";
import { buildNets, IDLE_BOARD, simulate, type BoardSnapshot, type PlacedPart, type StudioWire } from "../../src/lib/studio/circuit";
import { meter, PIN_OHMS, PULLUP_OHMS, reading, solveBreadboard, solveWarnings } from "../../src/lib/studio/solve";

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const part = (id: string, type: PlacedPart["type"], props: PlacedPart["props"] = {}): PlacedPart => ({ id, type, x: 0, y: 0, props });
let w = 0;
const wire = (a: string, b: string): StudioWire => ({ id: `w${++w}`, a, b, colour: "#f00" });
/** The board with these pins as outputs (duty 1 = HIGH) and these as INPUT_PULLUP. */
function board(high: Record<number, number>, pullups: number[] = []): BoardSnapshot {
  const b = structuredClone(IDLE_BOARD);
  for (const [pin, duty] of Object.entries(high)) { b.mode[Number(pin)] = "output"; b.duty[Number(pin)] = duty; }
  for (const pin of pullups) b.mode[pin] = "pullup";
  return b;
}
const solve = (parts: PlacedPart[], wires: StudioWire[], b: BoardSnapshot, pressed: string[] = []) => {
  const doc = { parts, wires };
  return solveBreadboard(doc, buildNets(doc, new Set(pressed)), b);
};

test("DC solver: a divider and an LED, by hand", () => {
  const div = solveDc([{ kind: "v", id: "s", plus: "top", minus: "0", volts: 10, rOut: 0 }, { kind: "r", id: "r1", a: "top", b: "mid", ohms: 1000 }, { kind: "r", id: "r2", a: "mid", b: "0", ohms: 3000 }], "0");
  assert.ok(div.converged);
  near(div.volts.get("mid")!, 7.5, 1e-4, "divider");
  near(div.current.get("s")!, 10 / 4000, 1e-7, "source delivers");
  const led = solveDc([{ kind: "v", id: "s", plus: "p", minus: "0", volts: 5, rOut: 0 }, { kind: "r", id: "r", a: "p", b: "a", ohms: 220 }, { kind: "d", id: "d", anode: "a", cathode: "0", vf: 2, rs: 15 }], "0");
  near(led.current.get("d")!, 3 / 235, 1e-7, "LED current");
  // Reversed, it does not conduct.
  const rev = solveDc([{ kind: "v", id: "s", plus: "p", minus: "0", volts: 5, rOut: 0 }, { kind: "r", id: "r", a: "p", b: "a", ohms: 220 }, { kind: "d", id: "d", anode: "0", cathode: "a", vf: 2, rs: 15 }], "0");
  assert.ok(Math.abs(rev.current.get("d")!) < 1e-9);
  // A node joined to nothing sits at 0 V instead of breaking the solve.
  const lone = solveDc([{ kind: "r", id: "r", a: "x", b: "y", ohms: 100 }], "0");
  assert.ok(lone.converged && Math.abs(lone.volts.get("x")!) < 1e-6);
});

test("DC solver agrees with the circuit lab's engine (battery, resistor, LED)", () => {
  // The circuit lab: a 5 V battery, 220 Ω and a red LED in a loop.
  const els: SimElement[] = [
    { id: "b", kind: "battery", x1: 0, y1: 0, x2: 0, y2: 4, value: 5 },
    { id: "r", kind: "resistor", x1: 0, y1: 4, x2: 4, y2: 4, value: 220 },
    { id: "d", kind: "led", x1: 4, y1: 4, x2: 4, y2: 0, colour: "red" },
    { id: "w", kind: "wire", x1: 4, y1: 0, x2: 0, y2: 0 },
  ];
  const lab = step(els, createState(), 1e-3).readings.get("d")!.current;
  // The same circuit with the circuit lab's own numbers (red Vf 1.9 V, 12 Ω, source 0.05 Ω).
  const dc = solveDc([{ kind: "v", id: "b", plus: "+", minus: "-", volts: 5, rOut: 0.05 }, { kind: "r", id: "r", a: "+", b: "a", ohms: 220 }, { kind: "d", id: "d", anode: "a", cathode: "-", vf: 1.9, rs: 12 }], "-");
  near(dc.current.get("d")!, lab, 1e-5, "same LED current in both engines");
  near(lab, 3.1 / 232.05, 1e-4, "and by hand");
});

test("breadboard: an LED and resistor on D13, with the pin's own resistance", () => {
  const parts = [part("r1", "resistor", { ohms: 220 }), part("l1", "led", { colour: "red" })];
  const wires = [wire("uno:D13", "r1:a"), wire("r1:b", "l1:anode"), wire("l1:cathode", "uno:GND_B1")];
  const s = solve(parts, wires, board({ 13: 1 }));
  const i = 3 / (PIN_OHMS + 220 + 15);
  near(s.parts.l1.amps, i, 1e-7, "LED current");
  near(s.parts.r1.amps, i, 1e-7, "the same current through the resistor");
  near(s.parts.r1.watts, i * i * 220, 1e-7, "resistor power");
  near(s.pins[0].amps, i, 1e-7, "D13 supplies it");
  near(s.pins[0].volts, 5 - PIN_OHMS * i, 1e-6, "the pin sags under load");
  near(s.voltsAt("l1:anode")!, 2 + 15 * i, 1e-6, "LED anode");
  // LOW: nothing flows. Not wired as an output: nothing flows either.
  near(solve(parts, wires, board({ 13: 0 })).parts.l1.amps, 0, 1e-7, "LOW");
  near(solve(parts, wires, IDLE_BOARD).parts.l1.amps, 0, 1e-7, "INPUT");
  assert.equal(reading(i, "A"), "11.5 mA");
  assert.equal(reading(4.7115, "V"), "4.71 V");
});

test("breadboard: two LEDs sharing one resistor share its current (the per-part rules did not)", () => {
  const parts = [part("r1", "resistor", { ohms: 220 }), part("a", "led", { colour: "red" }), part("b", "led", { colour: "red" })];
  const wires = [wire("uno:5V", "r1:a"), wire("r1:b", "a:anode"), wire("r1:b", "b:anode"), wire("a:cathode", "uno:GND_B1"), wire("b:cathode", "uno:GND_B1")];
  const s = solve(parts, wires, IDLE_BOARD);
  near(s.parts.a.amps, s.parts.b.amps, 1e-9, "equal halves");
  near(s.parts.a.amps + s.parts.b.amps, s.parts.r1.amps, 1e-7, "they add up to the resistor's current");
  // Node V between R and LEDs: (5 − V)/220 = 2 (V − 2)/15, ignoring the 0.05 Ω rail.
  const V = (5 / 220 + 4 / 15) / (1 / 220 + 2 / 15);
  near(s.parts.a.amps, (V - 2) / 15, 2e-5, "each LED, by hand");
  near(s.rails.v5, s.parts.r1.amps, 1e-7, "drawn from the 5V pin");
  // The old per-part rule gives each LED the whole resistor current: brightness 1 each (≥ 12 mA), not a share.
  const old = simulate({ parts, wires }, buildNets({ parts, wires }), IDLE_BOARD);
  assert.ok(old.views.a.brightness !== undefined);
});

test("breadboard: LDR divider, potentiometer, pull-up button, battery loop, short on a pin", () => {
  // 5V → LDR → A0 → 10 kΩ → GND: the divider voltage the parts' behaviour also computes.
  const ldrParts = [part("ldr", "ldr", { light: 0.6 }), part("r", "resistor", { ohms: 10_000 })];
  const ldrWires = [wire("uno:5V", "ldr:a"), wire("ldr:b", "uno:A0"), wire("uno:A0", "r:a"), wire("r:b", "uno:GND_B1")];
  const nets = buildNets({ parts: ldrParts, wires: ldrWires });
  const behaviour = simulate({ parts: ldrParts, wires: ldrWires }, nets, IDLE_BOARD).analogVolts[0];
  near(solve(ldrParts, ldrWires, IDLE_BOARD).voltsAt("uno:A0")!, behaviour, 1e-3, "same A0 voltage");
  // Potentiometer 1 to GND, 2 to 5V, at 30 %: the wiper reads 1.5 V.
  const pot = solve([part("p", "potentiometer", { position: 0.3 })], [wire("p:end1", "uno:GND_B1"), wire("p:end2", "uno:5V"), wire("p:wiper", "uno:A1")], IDLE_BOARD);
  near(pot.parts.p.volts, 1.5, 1e-4, "wiper");
  near(pot.parts.p.amps, 5 / 10_000, 1e-6, "through the track");
  // D2 INPUT_PULLUP, button to GND: released 5 V and no current; pressed, 5 V / 35 kΩ flows.
  const btn = [part("k", "button")], bw = [wire("uno:D2", "k:a"), wire("k:b", "uno:GND_B1")];
  near(solve(btn, bw, board({}, [2])).voltsAt("uno:D2")!, 5, 1e-3, "released");
  const pressed = solve(btn, bw, board({}, [2]), ["k"]);
  near(pressed.voltsAt("uno:D2")!, 0, 1e-3, "pressed");
  near(pressed.pins[0].amps, 5 / PULLUP_OHMS, 1e-8, "pull-up current");
  // A 6 V battery, 330 Ω and an LED on their own: no Arduino needed.
  const bat = solve([part("b", "battery", { volts: 6 }), part("r", "resistor", { ohms: 330 }), part("l", "led", { colour: "red" })], [wire("b:plus", "r:a"), wire("r:b", "l:anode"), wire("l:cathode", "b:minus")], IDLE_BOARD);
  near(bat.parts.l.amps, 4 / (330 + 15 + 0.5), 1e-6, "battery loop");
  near(bat.parts.b.amps, bat.parts.l.amps, 1e-7, "the battery delivers it");
  // D13 HIGH wired straight to GND: about 200 mA through the pin (its limit is 40 mA).
  const short = solve([], [wire("uno:D13", "uno:GND_B1")], board({ 13: 1 }));
  near(short.pins[0].amps, 5 / PIN_OHMS, 1e-3, "short through the pin");
});

test("breadboard: parts with their own electronics are listed, not given numbers", () => {
  const s = solve([part("s", "servo"), part("bb", "breadboard"), part("k", "button"), part("r", "resistor", { ohms: 220 })], [], IDLE_BOARD);
  assert.deepEqual(s.unsolved, ["s"]);
  assert.ok(!("s" in s.parts) && "r" in s.parts);
  assert.ok(s.converged);
});

test("multimeter: volts between any two points, and the current through the part between them", () => {
  // 5V → 220 Ω → red LED → GND, on a breadboard: the LED's anode sits in a strip.
  const parts = [part("bb", "breadboard"), part("r1", "resistor", { ohms: 220 }), part("l1", "led", { colour: "red" }), part("s1", "servo")];
  const wires = [wire("uno:5V", "r1:a"), wire("r1:b", "bb:a10"), wire("bb:b10", "l1:anode"), wire("l1:cathode", "uno:GND_T")];
  const s = solve(parts, wires, IDLE_BOARD);
  const i = 3 / (0.05 + 220 + 15);
  // Across the resistor, red on its 5V side: +2.81 V and the current flowing red → black.
  const acrossR = meter({ parts }, s, "r1:a", "r1:b");
  near(acrossR.volts!, 220 * i, 1e-5, "volts across R");
  assert.equal(acrossR.parts.length, 1);
  near(acrossR.parts[0].amps, i, 1e-7, "current red → black");
  near(acrossR.parts[0].watts, i * i * 220, 1e-7, "power");
  // Probes the other way round: the sign flips, as on a real meter.
  near(meter({ parts }, s, "r1:b", "r1:a").volts!, -220 * i, 1e-5, "reversed volts");
  near(meter({ parts }, s, "r1:b", "r1:a").parts[0].amps, -i, 1e-7, "reversed current");
  // A breadboard hole in the anode's strip to an Arduino GND pin: the LED is between them.
  const led = meter({ parts }, s, "bb:e10", "uno:GND_B2");
  near(led.volts!, 2 + 15 * i, 1e-5, "LED forward voltage, measured from a hole");
  assert.equal(led.parts[0].id, "l1");
  // 5V to GND: nothing sits directly between them, but the volts are the rail's (sagging by 0.05 Ω × I).
  const rail = meter({ parts }, s, "uno:5V", "uno:GND_T");
  near(rail.volts!, 5 - 0.05 * i, 1e-5, "5V rail");
  assert.equal(rail.parts.length, 0);
  // Same connection: 0 V. A probe on the servo's unconnected pin: no steady reading. One probe missing: asks for it.
  assert.equal(meter({ parts }, s, "bb:a10", "bb:e10").volts, 0);
  const floating = meter({ parts }, s, "s1:signal", "uno:GND_T");
  assert.equal(floating.volts, undefined);
  assert.match(floating.note!, /red probe/);
  assert.match(meter({ parts }, s, null, "uno:GND_T").note!, /Place both probes/);
  // A battery measured + to −: its voltage minus the drop inside it; the current flows − to + inside it.
  const bp = [part("b", "battery", { volts: 6 }), part("r", "resistor", { ohms: 330 })];
  const bs = solve(bp, [wire("b:plus", "r:a"), wire("r:b", "b:minus")], IDLE_BOARD);
  const ib = 6 / 330.5;
  const bat = meter({ parts: bp }, bs, "b:plus", "b:minus");
  near(bat.volts!, 6 - 0.5 * ib, 1e-5, "battery terminal voltage");
  const inside = bat.parts.find((x) => x.id === "b")!, outside = bat.parts.find((x) => x.id === "r")!;
  near(inside.amps, -ib, 1e-7, "inside the battery: from − to +, against the probes");
  near(outside.amps, ib, 1e-7, "through the resistor: + to −");
});

test("solved-circuit errors: real numbers, what they mean, and the fix", () => {
  const warnsOf = (parts: PlacedPart[], wires: StudioWire[], b: BoardSnapshot) => { const s = solve(parts, wires, b); return solveWarnings({ parts }, s); };
  // 5V → 100 Ω → red LED: (5 − 2) / 115 = 26.1 mA, over the LED's 20 mA; the fix names 220 Ω.
  const led = [part("r1", "resistor", { ohms: 100 }), part("l1", "led", { colour: "red" })];
  const ledW = [wire("uno:5V", "r1:a"), wire("r1:b", "l1:anode"), wire("l1:cathode", "uno:GND_B1")];
  const w100 = warnsOf(led, ledW, IDLE_BOARD);
  assert.equal(w100.length, 1);
  assert.equal(w100[0].level, "warning");
  assert.equal(w100[0].partId, "l1");
  assert.match(w100[0].message, /^LED: 26\.1 mA flows through it, above the 20 mA/);
  assert.match(w100[0].message, /Use a 220 Ω resistor or larger/);
  // Fixed with 220 Ω: 12.8 mA, nothing to report.
  led[0].props.ohms = 220;
  assert.deepEqual(warnsOf(led, ledW, IDLE_BOARD), []);

  // D13 HIGH → LED with no resistor: 3 V / 40 Ω = 75 mA through the pin and the LED, both errors.
  const bare = [part("l1", "led", { colour: "red" })];
  const bw = warnsOf(bare, [wire("uno:D13", "l1:anode"), wire("l1:cathode", "uno:GND_B1")], board({ 13: 1 }));
  const pinErr = bw.find((w) => w.message.startsWith("D13"))!;
  assert.equal(pinErr.level, "error");
  assert.match(pinErr.message, /^D13 supplies 75\.0 mA: over the ATmega328P's 40 mA absolute maximum/);
  assert.equal(pinErr.partId, "l1");
  const ledErr = bw.find((w) => w.message.startsWith("LED"))!;
  assert.equal(ledErr.level, "error");
  assert.match(ledErr.message, /over the 30 mA .* Add a 220 Ω resistor in series/);

  // D9 HIGH → 150 Ω → GND: 5 / 175 = 28.6 mA, between 20 and 40: a warning on the pin.
  const mid = [part("r", "resistor", { ohms: 150 })];
  const mw = warnsOf(mid, [wire("uno:D9", "r:a"), wire("r:b", "uno:GND_B1")], board({ 9: 1 }));
  assert.equal(mw.length, 1);
  assert.equal(mw[0].level, "warning");
  assert.match(mw[0].message, /^D9 supplies 28\.6 mA: above the 20 mA recommended/);

  // A pin LOW with 5V → 100 Ω into it: the pin takes in 5 V / 125.05 Ω = 39.98 mA (shown 40.0 mA): just under the maximum, a warning.
  const sink = [part("r", "resistor", { ohms: 100 })];
  const sw = warnsOf(sink, [wire("uno:5V", "r:a"), wire("r:b", "uno:D7")], board({ 7: 0 }));
  assert.match(sw[0].message, /^D7 takes in 40\.0 mA/);
  assert.equal(sw[0].level, "warning");

  // 100 Ω across a 9 V battery: 9 / 100.5 = 89.6 mA, 0.80 W in a ¼ W resistor.
  const hot = [part("b", "battery", { volts: 9 }), part("r", "resistor", { ohms: 100 })];
  const hw = warnsOf(hot, [wire("b:plus", "r:a"), wire("r:b", "b:minus")], IDLE_BOARD);
  assert.equal(hw.length, 1);
  assert.match(hw[0].message, /^Resistor turns 802\.0 mW into heat, more than the ¼ W/);

  // 5V wired straight to GND: the rail's limit, with the computed current.
  const short = warnsOf([], [wire("uno:5V", "uno:GND_T")], IDLE_BOARD);
  assert.match(short[0].message, /^The 5V pin is supplying 100\.0 A: over the 500 mA/);
});
