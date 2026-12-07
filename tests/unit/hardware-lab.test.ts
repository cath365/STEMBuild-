import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_BY_ID, HW_BOARDS, lessonProgress, partsForBoard, piPin } from "../../src/lib/hwlab/boards";
import { canPlace, checkAssembly, fitted, ledCurrentMa, movePart, placePart, removePart, rotatePart } from "../../src/lib/hwlab/assembly";
import { HW_PART_BY_TYPE, HW_PARTS } from "../../src/lib/hwlab/parts";
import { DEFAULT_INPUTS, emptyHwDoc, parseHwDoc } from "../../src/lib/hwlab/doc";
import type { Assembly, BoardDef } from "../../src/lib/hwlab/types";

const uno = BOARD_BY_ID.uno, esp = BOARD_BY_ID.esp32, pi = BOARD_BY_ID.pi, trainer = BOARD_BY_ID.trainer;
const empty = (b: BoardDef): Assembly => ({ boardId: b.id, placements: [] });
function build(b: BoardDef, items: [string, string, (0 | 180)?][]): Assembly {
  let a = empty(b);
  for (const [part, slot, rot] of items) {
    const r = placePart(b, a, part, slot, rot ?? 0);
    assert.ok(r.check.ok, `${part} → ${slot}: ${r.check.ok ? "" : r.check.reason}`);
    a = r.assembly;
  }
  return a;
}
const fn = (b: BoardDef, a: Assembly, id: string, t = 100) => b.evaluate(a, DEFAULT_INPUTS, t).functions.find((f) => f.id === id)!;
/** The complete reference build: every lesson part in its slot. */
const reference = (b: BoardDef) => build(b, b.lessons[0].steps.map((s) => [s.part!, s.slot!] as [string, string]));

test("every board definition is self-consistent", () => {
  for (const b of HW_BOARDS) {
    const nets = new Set(b.nets.map((n) => n.id));
    const ids = new Set<string>();
    for (const s of b.slots) {
      assert.ok(!ids.has(s.id), `${b.id}: duplicate slot ${s.id}`); ids.add(s.id);
      for (const n of s.nets) assert.ok(nets.has(n), `${b.id}/${s.id}: unknown net ${n}`);
      for (const t of s.intended ?? []) assert.ok(HW_PART_BY_TYPE[t], `${b.id}/${s.id}: unknown part ${t}`);
      for (const c of s.conflicts ?? []) assert.ok(b.slots.some((x) => x.id === c), `${b.id}/${s.id}: unknown conflict ${c}`);
      assert.ok(Math.abs(s.x) <= b.width / 2 + 8 && Math.abs(s.z) <= b.depth / 2 + 8, `${b.id}/${s.id} lies off the board`);
    }
    for (const id of b.required) assert.ok(ids.has(id), `${b.id}: required slot ${id} missing`);
    for (const l of b.lessons) for (const st of l.steps) {
      assert.ok(ids.has(st.slot!), `${b.id}: lesson slot ${st.slot}`);
      assert.ok(HW_PART_BY_TYPE[st.part!], `${b.id}: lesson part ${st.part}`);
    }
  }
  for (const p of HW_PARTS) assert.ok(HW_BOARDS.some((b) => b.slots.some((s) => s.footprint === p.footprint)), `${p.type} fits no board`);
});

test("the reference build of every board is fault-free, complete and fully working", () => {
  for (const b of HW_BOARDS) {
    const a = reference(b);
    const issues = checkAssembly(b, a, { missing: true });
    assert.deepEqual(issues.filter((i) => i.level !== "info").map((i) => i.message), [], `${b.id} faults`);
    assert.equal(issues.some((i) => i.code === "incomplete"), b.id === "uno", `${b.id}: only the Uno has optional extras outside the lesson`);
    const p = lessonProgress(b, b.lessons[0].id, a);
    assert.ok(p.complete, `${b.id}: lesson not complete`);
    const result = b.evaluate(a, DEFAULT_INPUTS, 100);
    assert.ok(result.powered, `${b.id} powered`);
    for (const f of result.functions) {
      if (b.id === "uno" && (f.id === "ldr" || f.id === "bt")) continue; // optional extras, not in the lesson
      assert.ok(f.state === "working", `${b.id}/${f.id}: ${f.state} — ${f.reason}`);
    }
  }
});

test("parts only fit matching footprints, and keyed parts only go one way", () => {
  assert.equal(canPlace(uno, empty(uno), "led-red", "R1").ok, false);
  assert.equal(canPlace(uno, empty(uno), "res-220", "R1").ok, true);
  assert.equal(canPlace(uno, empty(uno), "usb-b-cable", "J1", 180).ok, false);
  const a = build(uno, [["usb-b-cable", "J1"]]);
  assert.equal(rotatePart(a, a.placements[0].id).check.ok, false);
});

test("placing into an occupied slot replaces the part; move and remove work", () => {
  let a = build(uno, [["res-220", "R1"], ["res-1k", "R1"]]);
  assert.equal(a.placements.length, 1);
  assert.equal(a.placements[0].part, "res-1k");
  const moved = movePart(uno, a, a.placements[0].id, "LED1");
  assert.equal(moved.check.ok, false, "a resistor cannot move into an LED footprint");
  a = removePart(a, a.placements[0].id);
  assert.equal(a.placements.length, 0);
});

test("a reversed LED stays dark; a wire link instead of a resistor burns it", () => {
  const ok = build(uno, [["usb-b-cable", "J1"], ["res-220", "R1"], ["led-red", "LED1"]]);
  assert.equal(fn(uno, ok, "led").state, "working");
  assert.equal(fn(uno, ok, "led", 100).output?.ledOn, true);
  assert.equal(fn(uno, ok, "led", 600).output?.ledOn, false, "it blinks");
  const reversed = build(uno, [["usb-b-cable", "J1"], ["res-220", "R1"], ["led-red", "LED1", 180]]);
  assert.equal(fn(uno, reversed, "led").state, "not-working");
  assert.match(fn(uno, reversed, "led").reason, /backwards/);
  const link = build(uno, [["usb-b-cable", "J1"], ["link-0", "R1"], ["led-red", "LED1"]]);
  assert.equal(fn(uno, link, "led").state, "damaged");
  const noRes = build(uno, [["usb-b-cable", "J1"], ["led-red", "LED1"]]);
  assert.match(fn(uno, noRes, "led").reason, /no path for current/);
  const dim = build(uno, [["usb-b-cable", "J1"], ["res-10k", "R1"], ["led-red", "LED1"]]);
  assert.equal(fn(uno, dim, "led").state, "warning");
  assert.ok(Math.abs(ledCurrentMa(5, 2, 220) - 13.6) < 0.1);
});

test("without power nothing works, but faults are still reported", () => {
  const a = build(uno, [["res-220", "R1"], ["led-red", "LED1"], ["dht22", "J3", 180]]);
  const r = uno.evaluate(a, DEFAULT_INPUTS, 0);
  assert.equal(r.powered, false);
  assert.equal(r.functions.find((f) => f.id === "led")!.state, "no-power");
  assert.equal(r.functions.find((f) => f.id === "dht")!.state, "damaged", "reverse polarity is reported even unpowered");
});

test("a module plugged in backwards is reverse-polarity; the wrong header is caught", () => {
  const rev = build(uno, [["usb-b-cable", "J1"], ["oled-i2c", "J5", 180]]);
  const issues = checkAssembly(uno, rev);
  // Turned round on GND-VCC-SCL-SDA, VCC lands on SCL: no power (not reverse polarity), and it does not answer.
  assert.ok(issues.some((i) => i.code === "supply-on-signal" && i.effect === "dead"));
  assert.equal(fn(uno, rev, "oled").state, "not-working");
  // HC-SR04 (VCC TRIG ECHO GND) in the OLED header (GND VCC SCL SDA): VCC on GND.
  const wrong = build(uno, [["hcsr04", "J5"]]);
  assert.ok(checkAssembly(uno, wrong).some((i) => i.code === "reverse-supply"));
  // OLED in the HC-SR04 header: GND pin on 5 V.
  const wrong2 = build(uno, [["oled-i2c", "J6"]]);
  assert.ok(checkAssembly(uno, wrong2).some((i) => i.effect === "damage"));
});

test("Bluetooth RX/TX must cross; turned round it fails", () => {
  const ok = build(uno, [["usb-b-cable", "J1"], ["hc05", "J8"]]);
  assert.equal(fn(uno, ok, "bt").state, "working");
  const rev = build(uno, [["usb-b-cable", "J1"], ["hc05", "J8", 180]]);
  assert.notEqual(fn(uno, rev, "bt").state, "working");
});

test("ESP32: the HC-SR04 echo divider decides between working, unseen and damaging", () => {
  const base: [string, string, (0 | 180)?][] = [["esp32-devkit", "U1"], ["usb-c-cable", "J1"], ["hcsr04", "J4"]];
  assert.equal(fn(esp, build(esp, [...base, ["res-1k", "R2"], ["res-2k", "R3"]]), "sonar").state, "working");
  assert.equal(fn(esp, build(esp, [...base, ["res-1k", "R2"]]), "sonar").state, "damaged", "no bottom resistor: 5 V on GPIO18");
  assert.equal(fn(esp, build(esp, [...base, ["res-2k", "R2"], ["res-1k", "R3"]]), "sonar").state, "not-working", "swapped: 1.67 V is below the threshold");
  assert.equal(fn(esp, build(esp, base), "sonar").state, "not-working");
  // A reversed DevKit is a damaging fault; with no DevKit the modules have nothing to run them.
  assert.equal(fn(esp, build(esp, [["esp32-devkit", "U1", 180], ["usb-c-cable", "J1"]]), "mcu").state, "damaged");
  assert.equal(fn(esp, build(esp, [["usb-c-cable", "J1"], ["dht22", "J2"]]), "dht").state, "no-power");
});

test("Pi: the fan works only on pins 4–6, overlapping header positions are blocked, and cooling changes the temperature", () => {
  const p46 = piPin(4), p6 = piPin(6);
  assert.equal(p46.z, p6.z, "pins 4 and 6 are in the same (edge) row");
  const powered: [string, string][] = [["usb-c-cable", "PWR"], ["microsd", "SD"]];
  assert.equal(fn(pi, build(pi, [...powered, ["fan-5v", "H4-6"]]), "fan").state, "working");
  assert.equal(fn(pi, build(pi, [...powered, ["fan-5v", "H2-4"]]), "fan").state, "damaged", "GND wire on 5 V shorts the supply");
  assert.equal(fn(pi, build(pi, [...powered, ["fan-5v", "H1-3"]]), "fan").state, "not-working", "3.3 V and no ground");
  const a = build(pi, [["fan-5v", "H4-6"]]);
  assert.equal(canPlace(pi, a, "fan-5v", "H2-4").ok, false, "pins 2–4 overlap pins 4–6");
  assert.match(fn(pi, build(pi, powered), "thermal").reason, /throttles/);
  assert.equal(fn(pi, build(pi, [...powered, ["heatsink", "HS"], ["fan-5v", "H4-6"]]), "thermal").output?.reading, "52 °C");
  assert.equal(fn(pi, build(pi, [["usb-c-cable", "PWR"]]), "boot").state, "not-working");
});

test("Trainer: regulator, crystal, reset and chip orientation all matter", () => {
  const full = reference(trainer);
  assert.equal(fn(trainer, full, "mcu").state, "working");
  const without = (slot: string) => ({ ...full, placements: full.placements.filter((p) => p.slot !== slot) });
  assert.equal(fn(trainer, without("Y1"), "mcu").state, "not-working");
  assert.equal(fn(trainer, without("C5"), "mcu").state, "warning");
  assert.equal(fn(trainer, without("U2"), "mcu").state, "no-power");
  const chip = full.placements.find((p) => p.slot === "U1")!;
  assert.equal(fn(trainer, rotatePart(full, chip.id).assembly, "mcu").state, "damaged");
  const reg = full.placements.find((p) => p.slot === "U2")!;
  assert.equal(fn(trainer, rotatePart(full, reg.id).assembly, "reg").state, "damaged");
  const cap = full.placements.find((p) => p.slot === "C1")!;
  assert.equal(fn(trainer, rotatePart(full, cap.id).assembly, "reg").state, "damaged", "reversed electrolytic");
  const held = trainer.evaluate(full, { ...DEFAULT_INPUTS, button: true }, 100).functions.find((f) => f.id === "mcu")!;
  assert.equal(held.state, "not-working");
  assert.match(held.reason, /reset/i);
});

test("lesson steps complete only when the part is really in place, the right way round", () => {
  const lesson = trainer.lessons[0];
  let a = empty(trainer);
  assert.equal(lessonProgress(trainer, lesson.id, a).current, 0);
  a = build(trainer, [["res-1k", "R1"]]);
  assert.equal(lessonProgress(trainer, lesson.id, a).current, 1);
  a = build(trainer, [["res-220", "R1"]]);
  assert.equal(lessonProgress(trainer, lesson.id, a).current, 0, "wrong value does not count");
  const led = build(uno, [["led-red", "LED1", 180]]);
  assert.equal(uno.lessons[0].steps.find((s) => s.id === "led")!.done(led), false, "reversed LED does not count");
});

test("duplicates and missing parts are reported in free build", () => {
  const dup: Assembly = { boardId: "uno", placements: [{ id: "a", part: "res-220", slot: "R1", rot: 0 }, { id: "b", part: "res-1k", slot: "R1", rot: 0 }] };
  assert.ok(checkAssembly(uno, dup).some((i) => i.code === "duplicate"));
  assert.ok(checkAssembly(uno, empty(uno), { missing: true }).some((i) => i.code === "incomplete"));
  assert.equal(fitted(uno, empty(uno), "R1").status, "missing");
});

test("saved documents are validated: unknown boards, parts, slots and duplicates are dropped", () => {
  assert.equal(parseHwDoc("not json"), null);
  assert.equal(parseHwDoc({ boardId: "nope", placements: [] }), null);
  const doc = parseHwDoc({ boardId: "uno", name: "  My   shield ", mode: "free", placements: [
    { id: "1", part: "res-220", slot: "R1", rot: 0 },
    { id: "2", part: "res-220", slot: "R1", rot: 0 },
    { id: "3", part: "hacker", slot: "LED1", rot: 0 },
    { id: "4", part: "led-red", slot: "NOPE", rot: 0 },
    { id: "5", part: "led-red", slot: "LED1", rot: 90 },
  ], inputs: { celsius: 999, button: true } });
  assert.ok(doc);
  assert.equal(doc.name, "My shield");
  assert.equal(doc.mode, "free");
  assert.deepEqual(doc.placements.map((p) => [p.id, p.rot]), [["1", 0], ["5", 0]]);
  assert.equal(doc.inputs.celsius, 80);
  assert.equal(doc.inputs.button, false);
  assert.equal(parseHwDoc(JSON.stringify(emptyHwDoc("pi")))?.boardId, "pi");
  assert.equal(parseHwDoc("x".repeat(50_000)), null);
});

test("each board's library offers only parts that fit it", () => {
  assert.ok(partsForBoard(pi).every((p) => pi.slots.some((s) => s.footprint === p.footprint)));
  assert.ok(partsForBoard(trainer).some((p) => p.type === "atmega328p"));
  assert.ok(!partsForBoard(pi).some((p) => p.type === "atmega328p"));
});

test("Consumer unit: classic installation mistakes are caught by the verified electrical model", () => {
  const cu = BOARD_BY_ID["consumer-unit"];
  const full = reference(cu);
  const swap = (slot: string, part: string) => placePart(cu, full, part, slot).assembly;
  const fnOf = (a: Assembly, id: string) => cu.evaluate(a, DEFAULT_INPUTS, 0).functions.find((f) => f.id === id)!;
  assert.equal(fnOf(full, "W1").state, "working");
  assert.match(fnOf(full, "W1").output!.reading!, /Zs 0\.91/);
  // B32 on 2.5 mm²: In 32 A > Iz 27 A, the cable can overheat before the breaker trips.
  assert.equal(fnOf(swap("W1", "mcb-b32"), "W1").state, "damaged");
  // 1.5 mm² on the 18 A kitchen radial: In ≤ Iz holds (20 A), but the voltage drop is 5.4 %.
  const thin = fnOf(swap("C1", "cable-1_5"), "W1");
  assert.equal(thin.state, "warning");
  assert.match(thin.reason, /Voltage drop/);
  // B16 on the 18 A kitchen load: nuisance tripping.
  assert.equal(fnOf(swap("W1", "mcb-b16"), "W1").state, "not-working");
  // A 100 mA RCD does not give socket circuits their 30 mA protection.
  assert.equal(fnOf(swap("RCD1", "rcd-63-100"), "W2").state, "warning");
  // No main switch: nothing is fed.
  const noMain = removePart(full, full.placements.find((p) => p.slot === "M1")!.id);
  assert.equal(cu.evaluate(noMain, DEFAULT_INPUTS, 0).powered, false);
  assert.equal(fnOf(noMain, "W4").state, "no-power");
});

test("ESP32 project: with SW1 fitted the LED follows the button", () => {
  const a = build(esp, [["esp32-devkit", "U1"], ["usb-c-cable", "J1"], ["res-220", "R1"], ["led-red", "LED1"], ["button", "SW1"]]);
  const held = esp.evaluate(a, { ...DEFAULT_INPUTS, button: true }, 600).functions.find((f) => f.id === "led")!;
  const released = esp.evaluate(a, { ...DEFAULT_INPUTS, button: false }, 100).functions.find((f) => f.id === "led")!;
  assert.equal(held.output?.ledOn, true);
  assert.equal(released.output?.ledOn, false);
  const lesson = esp.lessons.find((l) => l.id === "esp32-button-led")!;
  assert.ok(lessonProgress(esp, lesson.id, a).complete);
});

test("ESP32 with the learner's program: outputs follow its pins; inputs come only from fitted parts", async () => {
  const { esp32Inputs } = await import("../../src/lib/hwlab/boards");
  const a = build(esp, [["esp32-devkit", "U1"], ["usb-c-cable", "J1"], ["res-220", "R1"], ["led-red", "LED1"], ["relay-module", "J5"], ["button", "SW1"]]);
  const fw = (pins: Record<number, number>) => ({ running: true, pins, oled: null, oledOn: false, oledVersion: 0 });
  const r = (pins: Record<number, number>) => esp.evaluate(a, DEFAULT_INPUTS, 0, fw(pins)).functions;
  assert.equal(r({ 2: 1 }).find((f) => f.id === "led")!.output?.ledOn, true);
  assert.equal(r({ 2: 0 }).find((f) => f.id === "led")!.output?.ledOn, false);
  assert.equal(r({ 26: 0 }).find((f) => f.id === "relay")!.output?.relay, true, "active-LOW relay");
  assert.match(r({}).find((f) => f.id === "mcu")!.label, /YOUR MicroPython/);
  // Inputs: button pressed pulls GPIO15 low; no DHT or OLED fitted means none appear on the bus.
  const ins = esp32Inputs(a, { ...DEFAULT_INPUTS, button: true });
  assert.deepEqual(ins.pins, { 15: 0 });
  assert.equal(ins.dht, null);
  assert.equal(ins.oled, null);
  const withOled = build(esp, [["esp32-devkit", "U1"], ["usb-c-cable", "J1"], ["oled-i2c", "J3"], ["dht22", "J2"]]);
  const ins2 = esp32Inputs(withOled, DEFAULT_INPUTS);
  assert.deepEqual(ins2.oled, { sda: 21, scl: 22 });
  assert.deepEqual(ins2.dht, { pin: 4, celsius: 24, humidity: 55 });
  // A reversed OLED is not on the bus (VCC on SCL): the program would get ENODEV, as on a real board.
  const rev = build(esp, [["esp32-devkit", "U1"], ["usb-c-cable", "J1"], ["oled-i2c", "J3", 180]]);
  assert.equal(esp32Inputs(rev, DEFAULT_INPUTS).oled, null);
});
