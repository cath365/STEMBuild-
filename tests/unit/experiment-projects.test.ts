import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_OBS, evaluateSteps, genericSteps, observeFrame, resolve, serialValues, codeUses, type Obs } from "../../src/lib/studio/experiments/framework";
import { DHT_LCD, HCSR04, PROJECTS, projectCode, RELAY, SERVO, WATER_TANK, ledDrive } from "../../src/lib/studio/experiments/projects";
import { buildNets, type PlacedPart, type StudioDoc, type StudioWire } from "../../src/lib/studio/circuit";
import { columnX, rowY } from "../../src/lib/studio/breadboard";

let wid = 0;
const w = (a: string, b: string): StudioWire => ({ id: `w${wid++}`, a, b, colour: "blue" });
const part = (id: string, type: string, props: PlacedPart["props"] = {}, x = 600, y = 100): PlacedPart => ({ id, type, x, y, props } as PlacedPart);
const doc = (parts: PlacedPart[], wires: StudioWire[], code = ""): StudioDoc => ({ version: 1, name: "t", parts, wires, code } as unknown as StudioDoc);
const obsWith = (samples: Obs["samples"], serial = ""): Obs => ({ ...EMPTY_OBS, samples, serial });

test("every project is self-consistent: guide, concepts, generated code passes its own code check", () => {
  for (const def of PROJECTS) {
    assert.ok(def.guide.bom.length && def.guide.wiring.length && def.guide.safety.length, def.id);
    assert.ok(def.concepts.length >= 2, def.id);
    const pins = Object.fromEntries(def.reqs.filter((r) => ["digital", "pwm", "analog", "A4", "A5"].includes(r.to)).map((r, i) => [r.id, r.to === "analog" ? "A0" : r.to === "A4" ? "A4" : r.to === "A5" ? "A5" : `D${4 + i}`]));
    const code = projectCode(def, doc([], []), pins);
    assert.ok(def.codeOk(code, pins), `${def.id}: generated sketch fails its own check`);
  }
});

test("HC-SR04: correct wiring resolves with the real pins; TRIG and ECHO on one pin is a fault", () => {
  const good = doc([part("us", "ultrasonic", { distance: 40 })], [w("us:vcc", "uno:5V"), w("us:gnd", "uno:GND_T"), w("us:trig", "uno:D9"), w("us:echo", "uno:D10")]);
  const r = resolve(good, HCSR04);
  assert.equal(r.ok, true, JSON.stringify(r.faults));
  assert.deepEqual([r.pins.trig, r.pins.echo], ["D9", "D10"]);
  const code = HCSR04.code(r.pins);
  assert.ok(code.includes("TRIG_PIN = 9") && code.includes("ECHO_PIN = 10"));
  const shared = resolve(doc([part("us", "ultrasonic")], [w("us:vcc", "uno:5V"), w("us:gnd", "uno:GND_T"), w("us:trig", "uno:D9"), w("us:echo", "uno:D9")]), HCSR04);
  assert.equal(shared.ok, false);
  const swappedPower = resolve(doc([part("us", "ultrasonic")], [w("us:vcc", "uno:GND_T"), w("us:gnd", "uno:5V"), w("us:trig", "uno:D9"), w("us:echo", "uno:D10")]), HCSR04);
  assert.ok(swappedPower.reqs.some((x) => !x.ok && /not 5V/.test(x.detail)));
  // Working only when the printed distance matches the slider.
  const ctx = (serial: string) => ({ doc: good, resolved: r, obs: obsWith([], serial) });
  assert.equal(HCSR04.working(ctx("distance:10\ndistance:40.1\n")), true);
  assert.equal(HCSR04.working(ctx("distance:10\ndistance:80\n")), false);
  assert.deepEqual(serialValues("distance:12.5\nlevel:3\ndistance:7", "distance"), [12.5, 7]);
});

test("DHT11 + LCD: I²C must be on A4/A5, and the sensor must be set to DHT11", () => {
  const wires = [w("d:vcc", "uno:5V"), w("d:gnd", "uno:GND_T"), w("d:data", "uno:D2"), w("l:gnd", "uno:GND_B1"), w("l:vcc", "uno:5V"), w("l:sda", "uno:A4"), w("l:scl", "uno:A5")];
  const ok = resolve(doc([part("d", "dht22", { model: "DHT11", celsius: 27 }), part("l", "lcd1602")], wires), DHT_LCD);
  assert.equal(ok.ok, true, JSON.stringify(ok.faults));
  const dht22 = resolve(doc([part("d", "dht22", { model: "DHT22" }), part("l", "lcd1602")], wires), DHT_LCD);
  assert.ok(dht22.faults.some((f) => f.id === "dht-model"));
  const swapped = resolve(doc([part("d", "dht22", { model: "DHT11" }), part("l", "lcd1602")], [...wires.slice(0, 5), w("l:sda", "uno:A5"), w("l:scl", "uno:A4")]), DHT_LCD);
  assert.equal(swapped.ok, false);
  const d = doc([part("d", "dht22", { model: "DHT11", celsius: 27 }), part("l", "lcd1602")], wires);
  assert.equal(DHT_LCD.working({ doc: d, resolved: ok, obs: obsWith([{ t: 1, inputs: {}, outputs: { l: { text: "Temp: 27 C\nHum: 55 %" } } }]) }), true);
  assert.equal(DHT_LCD.working({ doc: d, resolved: ok, obs: obsWith([{ t: 1, inputs: {}, outputs: { l: { text: "Sensor error" } } }]) }), false);
});

test("Servo: battery-powered with a common ground is correct; 9 V and missing common ground are faults", () => {
  const base = [w("s:gnd", "uno:GND_T"), w("s:vcc", "b:plus"), w("s:signal", "uno:D9"), w("b:minus", "uno:GND_B1")];
  const ok = resolve(doc([part("s", "servo"), part("b", "battery", { volts: 6 })], base), SERVO);
  assert.equal(ok.ok, true, JSON.stringify(ok.faults));
  const nine = resolve(doc([part("s", "servo"), part("b", "battery", { volts: 9 })], base), SERVO);
  assert.ok(nine.faults.some((f) => f.id === "servo-volts"));
  const noCommon = resolve(doc([part("s", "servo"), part("b", "battery", { volts: 6 })], base.slice(0, 3)), SERVO);
  assert.equal(noCommon.ok, false);
  const usb = resolve(doc([part("s", "servo"), part("b", "battery", { volts: 6 })], [w("s:gnd", "uno:GND_T"), w("s:vcc", "uno:5V"), w("s:signal", "uno:D9"), w("b:minus", "uno:GND_B1")]), SERVO);
  assert.ok(usb.faults.some((f) => f.id === "servo-usb"));
  const d = doc([part("s", "servo"), part("b", "battery", { volts: 6 })], base);
  const sweep = [0, 45, 90, 180].map((a, i) => ({ t: i * 100, inputs: {}, outputs: { s: { angle: a } } }));
  assert.equal(SERVO.working({ doc: d, resolved: ok, obs: obsWith(sweep) }), true);
});

test("Relay: works only when it is on in the dark and off in the light", () => {
  const d = doc([part("ls", "light-sensor", { light: 0.6 }), part("rl", "relay")], [w("ls:vcc", "uno:5V"), w("ls:gnd", "uno:GND_T"), w("ls:ao", "uno:A0"), w("rl:vcc", "uno:5V"), w("rl:gnd", "uno:GND_B1"), w("rl:in", "uno:D7")]);
  const r = resolve(d, RELAY);
  assert.equal(r.ok, true, JSON.stringify(r.faults));
  const s = (light: number, on: boolean, t: number) => ({ t, inputs: { "ls.light": light }, outputs: { rl: { on } } });
  assert.equal(RELAY.working({ doc: d, resolved: r, obs: obsWith([s(0.1, true, 0), s(0.9, false, 100)]) }), true);
  assert.equal(RELAY.working({ doc: d, resolved: r, obs: obsWith([s(0.1, false, 0), s(0.9, true, 100)]) }), false, "inverted logic is not working");
  const analogueOnDigital = resolve(doc(d.parts, [...d.wires.filter((x) => x.a !== "ls:ao"), w("ls:ao", "uno:D4")]), RELAY);
  assert.ok(analogueOnDigital.reqs.some((x) => !x.ok && /analogue/.test(x.detail)));
});

test("Water tank: LED circuits are found per pin and colour; the sketch uses them", () => {
  const BB = { x: 520, y: 40 };
  const hole = (col: number, row: string) => ({ x: BB.x + columnX(col), y: BB.y + rowY(row) });
  const res = (id: string, col: number): PlacedPart => ({ id, type: "resistor", x: hole(col, "c").x, y: hole(col, "c").y - 12, props: { ohms: 220 } } as PlacedPart);
  const led = (id: string, col: number, colour: string): PlacedPart => ({ id, type: "led", x: hole(col, "e").x - 14, y: hole(col, "e").y - 78, props: { colour } } as PlacedPart);
  const parts = [part("bb", "breadboard", {}, BB.x, BB.y), res("r1", 2), led("g", 8, "green"), res("r2", 14), led("r", 20, "red"), part("us", "ultrasonic", { distance: 30 }, 700, 500), part("bz", "active-buzzer", {}, 900, 500)];
  const wires = [w("uno:D5", "bb:a2"), w("bb:a9", "uno:GND_T"), w("uno:D6", "bb:a14"), w("bb:a21", "uno:GND_B1"), w("us:vcc", "uno:5V"), w("us:gnd", "uno:GND_B2"), w("us:trig", "uno:D9"), w("us:echo", "uno:D10"), w("bz:plus", "uno:D7"), w("bz:minus", "uno:GND_T")];
  const d = doc(parts, wires);
  const nets = buildNets(d);
  assert.deepEqual(ledDrive(d, nets, "g"), { pin: "D5", ok: true, reversed: false });
  assert.deepEqual(ledDrive(d, nets, "r"), { pin: "D6", ok: true, reversed: false });
  const r = resolve(d, WATER_TANK);
  assert.equal(r.ok, true, JSON.stringify(r.faults));
  const code = projectCode(WATER_TANK, d, r.pins);
  assert.ok(code.includes("GREEN_LED = 5") && code.includes("RED_LED = 6") && code.includes("BUZZER = 7"));
  assert.ok(WATER_TANK.codeOk(code, r.pins));
  const sample = (dist: number, g: boolean, red: boolean, b: boolean, t: number) => ({ t, inputs: { "us.distance": dist }, outputs: { g: { lit: g }, r: { lit: red }, bz: { lit: b } } });
  assert.equal(WATER_TANK.working({ doc: d, resolved: r, obs: obsWith([sample(30, true, false, false, 0), sample(92, false, true, true, 100)]) }), true);
  const noGreen = resolve(doc(parts.filter((p) => p.id !== "g"), wires), WATER_TANK);
  assert.ok(noGreen.faults.some((f) => f.id === "tank-leds"));
});

test("generic steps: break and fix only count after it worked; observeFrame records toggles", () => {
  const d = doc([part("rl", "relay")], []);
  let o = observeFrame(EMPTY_OBS, 0, d, { rl: { direction: 0 } }, "");
  o = observeFrame(o, 50, d, { rl: { direction: 1 } }, "");
  assert.deepEqual(o.toggles.rl, [50]);
  const steps = evaluateSteps(genericSteps(RELAY), { doc: d, resolved: resolve(d, RELAY), obs: { ...EMPTY_OBS, faultAfterWorking: "x", fixedAndWorking: true, saved: true } });
  assert.ok(!steps.find((s) => s.id === "fix")!.done, "earlier steps are not done, so fix cannot count");
  assert.ok(codeUses("const int RELAY = 7;", "D7") && !codeUses("delay(17);", "D7") && codeUses("analogRead(A0)", "A0"));
});
