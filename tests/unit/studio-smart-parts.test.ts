import test from "node:test";
import assert from "node:assert/strict";
import { buildNets, simulate, IDLE_BOARD, type BoardSnapshot, type PlacedPart, type StudioWire } from "../../src/lib/studio/circuit";
import { dhtReply, I2cLcd, multiplexedDigits, neopixelColours, Ssd1306, StepperTracker, type Edge } from "../../src/lib/studio/devices";
import { injectSimLibraries } from "../../src/lib/studio/sim-libraries";
import { libraryObjects, tailorManifest } from "../../src/lib/studio/link-plan";
import { STUDIO_EXAMPLES } from "../../src/lib/studio/examples";

const part = (id: string, type: PlacedPart["type"], props: PlacedPart["props"] = {}): PlacedPart => ({ id, type, x: 0, y: 0, props });
let n = 0;
const wire = (a: string, b: string): StudioWire => ({ id: `w${n++}`, a, b, colour: "blue" });
const board = (outputs: Record<number, number>): BoardSnapshot => ({
  ...IDLE_BOARD,
  duty: IDLE_BOARD.duty.map((_, i) => outputs[i] ?? 0),
  mode: IDLE_BOARD.mode.map((_, i) => (i in outputs ? "output" : "input")),
});
const run = (doc: { parts: PlacedPart[]; wires: StudioWire[] }, outputs: Record<number, number> = {}) => simulate(doc, buildNets(doc), board(outputs));

// ---------- Device models ----------

test("SSD1306 decodes commands split across transactions and draws data in horizontal mode", () => {
  const oled = new Ssd1306();
  const send = (control: number, bytes: number[]) => { oled.begin(); oled.write(control); bytes.forEach((b) => oled.write(b)); };
  send(0x00, [0xae, 0xd5, 0x80, 0xa8, 0x3f, 0xd3, 0x00, 0x40, 0x8d, 0x14, 0x20, 0x00, 0xa1, 0xc8, 0xda, 0x12, 0x81, 0xcf, 0xa6, 0xaf]);
  assert.equal(oled.on, true);
  // The Adafruit library sends PAGEADDR, COLUMNADDR and its first parameter, then the last parameter alone.
  send(0x00, [0x22, 0x00, 0xff, 0x21, 0x00]);
  send(0x00, [0x7f]);
  const frame = new Array(1024).fill(0);
  frame[0] = 0x01;              // pixel (0, 0)
  frame[128 + 5] = 0x80;        // page 1, column 5, bit 7 → pixel (5, 15)
  send(0x40, frame.slice(0, 600));
  send(0x40, frame.slice(600));
  assert.equal(oled.pixel(0, 0), true);
  assert.equal(oled.pixel(5, 15), true);
  assert.equal(oled.pixel(1, 0), false);
  assert.ok(oled.path().startsWith("M0 0h1v1"), "lit pixels become path runs");
});

test("I2C LCD follows the PCF8574 4-bit protocol, including setCursor and custom characters", () => {
  const lcd = new I2cLcd();
  const BL = 0x08, EN = 0x04, RS = 0x01;
  const nibble = (value: number, mode: number) => { lcd.write(value | mode | BL | EN); lcd.write(value | mode | BL); };
  const byte = (value: number, mode = 0) => { nibble(value & 0xf0, mode); nibble((value << 4) & 0xf0, mode); };
  [0x30, 0x30, 0x30, 0x20].forEach((v) => nibble(v, 0));
  [0x28, 0x0c, 0x01, 0x06].forEach((c) => byte(c));
  [..."Hi"].forEach((ch) => byte(ch.charCodeAt(0), RS));
  byte(0x48);                                         // createChar(1, …): writes go to CGRAM
  for (let i = 0; i < 8; i++) byte(0x1f, RS);
  byte(0x80 | 0x43);                                   // setCursor(3, 1)
  [..."Ok"].forEach((ch) => byte(ch.charCodeAt(0), RS));
  assert.deepEqual(lcd.lines(), ["Hi              ", "   Ok           "]);
  assert.equal(lcd.displayOn, true);
  assert.equal(lcd.backlight, true);
});

test("DHT replies carry the reading and a valid checksum", () => {
  const decode = (pulses: [boolean, number][]) => {
    const bits: number[] = [];
    for (let i = 2; i < 2 + 80; i += 2) bits.push(pulses[i + 1][1] > pulses[i][1] ? 1 : 0);
    return Array.from({ length: 5 }, (_, b) => bits.slice(b * 8, b * 8 + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  };
  const warm = decode(dhtReply("DHT22", 24.5, 55.3));
  assert.deepEqual(warm.slice(0, 4), [0x02, 0x29, 0x00, 0xf5]);   // 553 ‰ RH, 245 tenths of °C
  assert.equal(warm[4], (warm[0] + warm[1] + warm[2] + warm[3]) & 0xff);
  const cold = decode(dhtReply("DHT22", -5.2, 40));
  assert.equal(cold[2], 0x80, "the sign bit marks below zero");
  assert.equal(cold[3], 52);
  assert.deepEqual(decode(dhtReply("DHT11", 23, 61)).slice(0, 4), [61, 0, 23, 0]);
});

test("stepper tracker counts the Arduino Stepper sequence in both directions", () => {
  // Stepper(2048, IN1, IN3, IN2, IN4) on IN1–IN4 = D8–D11.
  const stepperPins = [8, 10, 9, 11];
  const PATTERN = [0b1010, 0b0110, 0b0101, 0b1001];
  const levels = new Map<number, boolean>();
  let index = 0, cycle = 0;
  const step = (count: number) => {
    const edges: Edge[] = [];
    for (let k = 0; k < Math.abs(count); k++) {
      index = (index + Math.sign(count) + 4) % 4;
      stepperPins.forEach((pin, i) => {
        const high = ((PATTERN[index] >> (3 - i)) & 1) === 1;
        if ((levels.get(pin) ?? false) !== high) { levels.set(pin, high); edges.push({ pin, high, cycle: cycle++ }); }
      });
    }
    return edges;
  };
  const tracker = new StepperTracker([8, 9, 10, 11]);
  tracker.feed(step(1));
  const start = tracker.halfSteps;
  tracker.feed(step(512));
  assert.equal(tracker.halfSteps - start, 1024, "512 full steps = 1024 half-steps = a quarter turn");
  assert.ok(Math.abs(tracker.degrees() - 90) < 1);
  tracker.feed(step(-512));
  assert.equal(tracker.halfSteps, start);
});

test("multiplexed digits: each digit lit a quarter of the time looks fully bright", () => {
  const segmentPins = [6, 7, 8, 9, 10, 11, 12, 13];   // a b c d e f g dp
  const digitPins = [2, 3, 4, 5];
  const start = Array<boolean>(14).fill(false);
  digitPins.forEach((pin) => (start[pin] = true));   // all digits off
  const shows = [[1, 2], [0, 1, 2], [], [6]];          // "1", "7", blank, "-"
  const edges: Edge[] = [];
  const levels = start.slice();
  const set = (pin: number, high: boolean, cycle: number) => { if (levels[pin] !== high) { levels[pin] = high; edges.push({ pin, high, cycle }); } };
  shows.forEach((segments, d) => {
    const t = d * 4000;
    digitPins.forEach((pin, i) => set(pin, i !== d, t));
    segmentPins.forEach((pin, s) => set(pin, segments.includes(s), t));
  });
  const digits = multiplexedDigits(edges, start, 0, 16000, segmentPins, digitPins);
  assert.deepEqual(digits[0].map((b) => Math.round(b)), [0, 1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(digits[1].map((b) => Math.round(b)), [1, 1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(digits[2].map((b) => Math.round(b)), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(digits[3].map((b) => Math.round(b)), [0, 0, 0, 0, 0, 0, 1, 0]);
  // A digit wired straight to GND is always selected.
  const lit = Array<boolean>(14).fill(false); lit[6] = true;
  assert.equal(multiplexedDigits([], lit, 0, 1000, segmentPins, ["gnd", null, null, null])[0][0], 1);
});

test("NeoPixel colours come from the r, g, b bytes; black LEDs are off; dim LEDs look brighter than their PWM", () => {
  assert.deepEqual(neopixelColours([255, 0, 0, 0, 0, 0, 0, 0, 255], 4), ["rgb(255,0,0)", "", "rgb(0,0,255)", ""]);
  const [dim] = neopixelColours([80, 0, 0], 1);
  assert.ok(Number(dim.match(/rgb\((\d+)/)![1]) > 140, "80/255 is drawn as about 151");
});

test("simulation libraries replace their include and keep the sketch's line numbers", () => {
  const sketch = ["#include <Arduino.h>", "#include <Keypad.h>", "#include <Servo.h>", "#include <Keypad.h>", "void setup() {}", "void loop() {}"].join("\n");
  const out = injectSimLibraries(sketch).split("\n");
  const directive = out.findIndex((line) => line === "#line 3");
  assert.ok(directive > 0, "a #line directive follows the library");
  assert.ok(out.slice(0, directive).some((line) => line.includes("class Keypad")));
  assert.deepEqual(out.slice(directive + 1), ["#include <Servo.h>", "", "void setup() {}", "void loop() {}"], "lines after it are unchanged, and a repeated include is blanked");
  assert.equal(injectSimLibraries("void setup() {}\nvoid loop() {}"), "void setup() {}\nvoid loop() {}");
  for (const name of ["LiquidCrystal_I2C", "Stepper", "Adafruit_NeoPixel"]) assert.ok(injectSimLibraries(`#include <${name}.h>`).includes(`class ${name}`));
});

test("only the libraries a sketch includes are linked, freeing RAM", () => {
  const manifest = { headerFiles: [], objectGroups: { base: ["/objects/core_main.o", "/objects/lib_Wire.o", "/objects/lib_twi.o", "/objects/lib_Servo.o", "/objects/lib_Firmata.o", "/objects/lib_DHT.o", "/objects/lib_SPI.o", "/objects/lib_I2CDevice.o"], oled: ["/objects/lib_GFX.o"] } };
  assert.deepEqual(tailorManifest(manifest, "void setup() {}").objectGroups.base, ["/objects/core_main.o"]);
  assert.deepEqual(tailorManifest(manifest, "#include <Servo.h>\n#include <DHT.h>").objectGroups.base, ["/objects/core_main.o", "/objects/lib_Servo.o", "/objects/lib_DHT.o"]);
  const oled = libraryObjects("#include <Adafruit_SSD1306.h>");
  assert.ok(oled["lib_Wire.o"] && oled["lib_SPI.o"] && oled["lib_I2CDevice.o"], "the OLED library brings Wire, SPI and BusIO");
  assert.equal(oled["lib_Firmata.o"], false);
  assert.ok(libraryObjects(injectSimLibraries("#include <LiquidCrystal_I2C.h>"))["lib_Wire.o"], "the simulated LCD library uses Wire");
  assert.deepEqual(tailorManifest(manifest, "").objectGroups.oled, ["/objects/lib_GFX.o"], "other groups are untouched");
});

// ---------- Circuit behaviour ----------

test("photoresistor and fixed resistor form a voltage divider on an analog pin", () => {
  const doc = (light: number) => ({ parts: [part("ldr1", "ldr", { light }), part("r1", "resistor", { ohms: 10_000 })], wires: [wire("uno:5V", "ldr1:a"), wire("ldr1:b", "uno:A0"), wire("r1:a", "uno:A0"), wire("r1:b", "uno:GND_T")] });
  const dark = run(doc(0)).analogVolts[0], bright = run(doc(1)).analogVolts[0];
  assert.ok(dark > 0.15 && dark < 0.35, `dark ≈ 0.24 V (got ${dark})`);
  assert.ok(bright > 4.4 && bright < 4.7, `bright ≈ 4.55 V (got ${bright})`);
  // The same divider on a digital pin reads LOW in the dark and HIGH in the light.
  const digital = (light: number) => ({ parts: [part("ldr1", "ldr", { light }), part("r1", "resistor", { ohms: 10_000 })], wires: [wire("uno:5V", "ldr1:a"), wire("ldr1:b", "uno:D7"), wire("r1:a", "uno:D7"), wire("r1:b", "uno:GND_T")] });
  assert.equal(run(digital(0)).digitalInputs[7], false);
  assert.equal(run(digital(1)).digitalInputs[7], true);
});

test("MOSFET switches a battery-powered motor; a missing common ground or a pin-powered motor is explained", () => {
  const parts = [part("bat", "battery", { volts: 6 }), part("m1", "dc-motor"), part("q1", "mosfet")];
  const wires = [wire("bat:plus", "m1:plus"), wire("m1:minus", "q1:d"), wire("q1:s", "uno:GND_T"), wire("q1:g", "uno:D9")];
  const grounded = { parts, wires: [...wires, wire("bat:minus", "uno:GND_B1")] };
  const result = run(grounded, { 9: 0.7 });
  assert.ok(Math.abs(result.views.m1.speed! - 0.7) < 0.01);
  assert.equal(result.views.m1.direction, 1);
  assert.equal(run(grounded, { 9: 0 }).views.m1.speed, 0, "gate LOW: motor stops");
  const floating = run({ parts, wires }, { 9: 1 });
  assert.equal(floating.views.m1.speed, 0);
  assert.ok(floating.warnings.some((w) => w.message.includes("Join the battery −")));
  const onPin = { parts: [part("m1", "dc-motor")], wires: [wire("uno:D3", "m1:plus"), wire("m1:minus", "uno:GND_T")] };
  assert.ok(run(onPin, { 3: 1 }).warnings.some((w) => w.level === "error" && w.message.includes("straight to D3")));
});

test("a held keypad key links its row and column pins, which the per-frame inputs leave alone", () => {
  const pins = ["r1", "r2", "r3", "r4", "c1", "c2", "c3", "c4"];
  const doc = (key: string) => ({ parts: [part("k", "keypad", { key })], wires: pins.map((pin, i) => wire(`k:${pin}`, `uno:D${9 - i}`)) });
  const held = run(doc("5"));
  assert.deepEqual(held.keypad.links, [{ a: 8, b: 4 }], "5 is row 2 (D8) × column 2 (D4)");
  assert.deepEqual([...held.keypad.managed].sort((a, b) => a - b), [2, 3, 4, 5, 6, 7, 8, 9]);
  for (let pin = 2; pin <= 9; pin++) assert.equal(pin in held.digitalInputs, false);
  assert.deepEqual(run(doc("")).keypad.links, []);
});

test("DHT22, OLED, LCD, NeoPixel, stepper and 4-digit display report their wiring to the emulator", () => {
  const power = (id: string) => [wire(`${id}:vcc`, "uno:5V"), wire(`${id}:gnd`, "uno:GND_T")];
  const doc = {
    parts: [part("t", "dht22", { celsius: 30, humidity: 40 }), part("o", "oled"), part("l", "lcd1602"), part("np", "neopixel", { count: 8 }), part("s", "stepper"), part("q", "four-digit")],
    wires: [
      ...power("t"), wire("t:data", "uno:D7"),
      ...power("o"), wire("o:sda", "uno:A4"), wire("o:scl", "uno:A5"),
      ...power("l"), wire("l:sda", "uno:A4"), wire("l:scl", "uno:A5"),
      ...power("np"), wire("np:din", "uno:D6"),
      ...power("s"), wire("s:in1", "uno:D8"), wire("s:in2", "uno:D9"), wire("s:in3", "uno:D10"), wire("s:in4", "uno:D11"),
      wire("q:a", "uno:D2"), wire("q:d1", "uno:GND_B2"),
    ],
  };
  const result = run(doc);
  assert.deepEqual(result.dht, [{ partId: "t", pin: 7, model: "DHT22", celsius: 30, humidity: 40 }]);
  assert.equal(7 in result.digitalInputs, false, "the DHT data line is timed by the emulator");
  assert.deepEqual(result.i2c.map((d) => [d.kind, d.address]), [["ssd1306", 0x3c], ["lcd1602", 0x27]]);
  assert.deepEqual(result.neopixels, [{ partId: "np", pin: 6, count: 8 }]);
  assert.deepEqual(result.steppers, [{ partId: "s", pins: [8, 9, 10, 11] }]);
  assert.equal(result.multiplex[0].segmentPins[0], 2);
  assert.equal(result.multiplex[0].digitPins[0], "gnd");

  const swapped = { parts: [part("o", "oled")], wires: [...power("o"), wire("o:sda", "uno:A5"), wire("o:scl", "uno:A4")] };
  const bad = run(swapped);
  assert.deepEqual(bad.i2c, []);
  assert.ok(bad.warnings.some((w) => w.message.includes("swapped")));
  const unpowered = run({ parts: [part("t", "dht22")], wires: [wire("t:data", "uno:D7")] });
  assert.deepEqual(unpowered.dht, []);
  assert.ok(unpowered.warnings.some((w) => w.message.includes("no power")));
});

test("the smart-part examples are wired without problems", () => {
  const example = (id: string) => STUDIO_EXAMPLES.find((e) => e.id === id)!.doc;
  const problems = (result: ReturnType<typeof run>) => result.warnings.filter((w) => w.level !== "info").map((w) => w.message);

  const fan = run(example("fan-speed"), { 9: 0.6 });
  assert.deepEqual(problems(fan), []);
  assert.ok(Math.abs(fan.views.m1.speed! - 0.6) < 0.01);
  assert.ok(Math.abs(fan.analogVolts[0] - 3) < 0.01, "the knob at 60% reads 3 V");

  const dial = run(example("colour-dial"));
  assert.deepEqual(problems(dial), []);
  assert.deepEqual(dial.neopixels, [{ partId: "n1", pin: 6, count: 12 }]);
  assert.equal(dial.digitalInputs[2], true, "the encoder's pull-ups hold CLK HIGH");

  const weather = run(example("weather-station"));
  assert.deepEqual(problems(weather), []);
  assert.equal(weather.dht[0].pin, 7);
  assert.deepEqual(weather.i2c.map((d) => d.kind), ["ssd1306"]);

  const lock = run(example("keypad-lock"), { 12: 1 });
  assert.deepEqual(problems(lock), []);
  assert.equal(lock.keypad.managed.length, 8);
  assert.deepEqual(lock.i2c.map((d) => d.kind), ["lcd1602"]);
  assert.ok(lock.views.g1.brightness! > 0.9, "the green LED lights when D12 is HIGH");
});
