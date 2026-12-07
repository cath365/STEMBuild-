// Virtual builds for every STEMBuild project. Each project is a set of real parts to assemble on the
// Maker Studio bench, wiring rules checked against the actual nets, an Arduino sketch generated for
// the pins the learner really used, and test cases ("hand close → lid opens"). A project counts as
// working only when the learner has made each case happen in the running simulation, and the
// assessment repeats the cases itself on the test bench. Sensor thresholds below follow the
// simulator's models: light module AO = 5 V × light, soil AOUT = (0.82 − 0.56 × moisture) × 5 V,
// potentiometer wiper = position × 5 V, active-LOW relay module, servo 0.544–2.4 ms for 0–180°.

import { buildNets, type Nets, type PartView, type StudioDoc } from "@/lib/studio/circuit";
import type { LedColour, PartType } from "@/lib/studio/parts";
import type { Check, Harness } from "@/lib/studio/challenges";
import { codeUses, pinNumber, serialValues, sevenSegDigit, type BuildGuide, type Ctx, type ExperimentDef, type Req, type Resolved, type Sample } from "@/lib/studio/experiments/framework";
import type { Fault } from "@/lib/studio/experiments/led-d8";
import { DHT_LCD, HCSR04, ledDrive, SERVO, WATER_TANK } from "@/lib/studio/experiments/projects";
import { buildProjects } from "@/lib/build-catalog";

// ───────────────────────── reading outputs the same way from samples and from the test bench ─────────────────────────
type O = Sample["outputs"][string];
export function outOf(type: PartType, v: PartView): O {
  const o: O = {};
  if (type === "led" || type === "active-buzzer" || type === "buzzer") o.lit = !v.burnt && ((v.brightness ?? 0) > 0.4 || (v.frequency ?? 0) > 0);
  if (type === "relay") o.on = v.direction === 1;
  if (type === "servo" && v.angle !== undefined) o.angle = v.angle;
  if ((type === "lcd1602" || type === "oled") && v.lines) o.text = v.lines.join("\n");
  if (type === "seven-segment" && v.segments) o.text = sevenSegDigit(v.segments);
  if (type === "traffic-light" && v.segments) o.text = `${(v.segments.r ?? 0) > 0.4 ? "R" : ""}${(v.segments.y ?? 0) > 0.4 ? "Y" : ""}${(v.segments.g ?? 0) > 0.4 ? "G" : ""}`;
  if (type === "motor-driver") o.speed = Math.round((v.speed ?? 0) * (v.direction ?? 0) * 100) / 100;
  if (type === "vibration-motor" || type === "dc-motor") o.speed = Math.round((v.speed ?? 0) * 100) / 100;
  return o;
}
export type Look = {
  led: (colour?: LedColour) => boolean;
  servo: () => number | undefined;
  buzzer: () => boolean;
  relay: () => boolean;
  motor: (nth?: number) => number;
  text: (type: "lcd1602" | "seven-segment" | "traffic-light") => string;
};
export function makeLook(doc: StudioDoc, get: (id: string) => O | undefined): Look {
  const of = (t: PartType) => doc.parts.filter((p) => p.type === t);
  return {
    led: (colour) => of("led").filter((p) => !colour || (p.props.colour ?? "red") === colour).some((p) => Boolean(get(p.id)?.lit)),
    servo: () => get(of("servo")[0]?.id ?? "")?.angle,
    buzzer: () => [...of("active-buzzer"), ...of("buzzer")].some((p) => Boolean(get(p.id)?.lit)),
    relay: () => of("relay").some((p) => Boolean(get(p.id)?.on)),
    motor: (nth = 0) => get([...of("motor-driver"), ...of("vibration-motor")][nth]?.id ?? "")?.speed ?? 0,
    text: (t) => get(of(t)[0]?.id ?? "")?.text ?? "",
  };
}

// ───────────────────────── test cases ─────────────────────────
type Setting = { part: PartType; key: string; value: number | boolean; nth?: number; match?: (v: unknown) => boolean };
export type Case = { name: string; set: Setting[]; expect: (o: Look) => boolean; settleMs?: number };
const num = (part: PartType, key: string, value: number, lo: number, hi: number, nth?: number): Setting => ({ part, key, value, nth, match: (v) => typeof v === "number" && v >= lo && v <= hi });
const flag = (part: PartType, key: string, value: boolean, nth?: number): Setting => ({ part, key, value, nth, match: (v) => Boolean(v) === value });

const partOf = (doc: StudioDoc, s: Setting) => doc.parts.filter((p) => p.type === s.part)[s.nth ?? 0];
/** The case was seen in this run: some sample has its inputs set that way and the outputs right. */
export function caseSeen(c: Ctx, k: Case) {
  return c.obs.samples.some((s) => k.set.every((st) => { const p = partOf(c.doc, st); return p && st.match!(s.inputs[`${p.id}.${st.key}`]); }) && k.expect(makeLook(c.doc, (id) => s.outputs[id])));
}
async function runCase(h: Harness, k: Case): Promise<Check> {
  for (const st of k.set) {
    const p = partOf(h.doc, st);
    if (!p) return { label: k.name, passed: false, detail: "A part is missing." };
    if (st.key === "pressed") (st.value ? h.press : h.release)(p.id);
    else h.setProp(p.id, st.key, st.value);
  }
  const t0 = h.now(), limit = k.settleMs ?? 1500;
  let ok = false;
  while (h.now() - t0 < limit) {
    await h.wait(50);
    if (k.expect(makeLook(h.doc, (id) => { const part = h.doc.parts.find((x) => x.id === id); return part ? outOf(part.type, h.view(id)) : undefined; }))) { ok = true; break; }
  }
  return { label: k.name, passed: ok, detail: ok ? undefined : `Not seen within ${(limit / 1000).toFixed(1)} s of the test bench setting the inputs.` };
}
const wiringCheck = (r: Resolved): Check => ({ label: "Wiring matches the datasheet pinout", passed: r.ok, detail: r.ok ? undefined : (r.faults[0]?.explain.beginner ?? r.reqs.find((x) => !x.ok)?.detail) });
async function sampleFor<T>(h: Harness, ms: number, read: () => T) {
  const out: T[] = [];
  const t0 = h.now();
  while (h.now() - t0 < ms) { out.push(read()); await h.wait(25); }
  return out;
}
const hLook = (h: Harness) => makeLook(h.doc, (id) => { const part = h.doc.parts.find((x) => x.id === id); return part ? outOf(part.type, h.view(id)) : undefined; });

// ───────────────────────── wiring helpers ─────────────────────────
const power = (part: PartType, vcc = "vcc", gnd = "gnd", name?: string, nth?: number): Req[] => [
  { id: `${part}${nth ?? ""}-vcc`, part, pin: vcc, to: "5V", label: `${name ?? part} VCC to 5V`, nth },
  { id: `${part}${nth ?? ""}-gnd`, part, pin: gnd, to: "GND", label: `${name ?? part} GND to GND`, nth },
];
const US: Req[] = [
  { id: "us-vcc", part: "ultrasonic", pin: "vcc", to: "5V", label: "HC-SR04 VCC to 5V" },
  { id: "us-gnd", part: "ultrasonic", pin: "gnd", to: "GND", label: "HC-SR04 GND to GND" },
  { id: "trig", part: "ultrasonic", pin: "trig", to: "digital", label: "TRIG to a digital pin" },
  { id: "echo", part: "ultrasonic", pin: "echo", to: "digital", label: "ECHO to another digital pin" },
];
const MOTOR = (nth: number, side: string): Req[] => [
  ...power("motor-driver", "vcc", "gnd", `${side} motor driver`, nth),
  { id: `${side[0].toLowerCase()}-in1`, part: "motor-driver", pin: "in1", to: "digital", label: `${side} motor IN1 to a digital pin`, nth },
  { id: `${side[0].toLowerCase()}-in2`, part: "motor-driver", pin: "in2", to: "digital", label: `${side} motor IN2 to a digital pin`, nth },
  { id: `${side[0].toLowerCase()}-en`, part: "motor-driver", pin: "en", to: "pwm", label: `${side} motor EN to a PWM pin (~)`, nth },
];

/** Each LED must be pin → resistor → LED → GND, the right way round, in the right colours. */
function ledFaults(need: { colour?: LedColour; role: string }[]) {
  return (doc: StudioDoc, nets: Nets): Fault[] => {
    const out: Fault[] = [];
    const drives = doc.parts.filter((p) => p.type === "led").map((l) => ({ l, d: ledDrive(doc, nets, l.id) }));
    for (const { l, d } of drives) if (d.reversed) out.push({ id: `rev-${l.id}`, title: "An LED is in backwards", partId: l.id, explain: { beginner: "Long leg (+, anode) towards the resistor and the pin; short leg (−, cathode) to GND.", advanced: "The LED is reverse-biased, so no current flows and it stays dark." } });
    const good = drives.filter((x) => x.d.ok);
    const taken = new Set<string>();
    for (const n of need) {
      const hit = good.find((x) => !taken.has(x.l.id) && (!n.colour || (x.l.props.colour ?? "red") === n.colour));
      if (hit) { taken.add(hit.l.id); continue; }
      out.push({ id: `led-${n.role}`, title: `${n.colour ? `${n.colour[0].toUpperCase()}${n.colour.slice(1)} LED` : "LED"} (${n.role}) not wired yet`, explain: { beginner: `Wire ${n.colour ? `a ${n.colour}` : "an"} LED like this: digital pin → 220 Ω resistor → LED long leg; LED short leg → GND.${n.colour ? ` Set the LED's colour to ${n.colour} in the Inspector.` : ""}`, advanced: "Series resistor sets the current: (5 V − Vf) / R ≈ 14 mA for a red LED with 220 Ω. Without it the LED and the pin are over-stressed." } });
    }
    return out;
  };
}
/** Pins that drive LEDs correctly, by colour (first match), for generated sketches. */
function ledPins(doc: StudioDoc) {
  const nets = buildNets(doc);
  const out: Record<string, string> = {};
  for (const l of doc.parts.filter((p) => p.type === "led")) {
    const d = ledDrive(doc, nets, l.id);
    const c = String(l.props.colour ?? "red");
    if (d.ok && d.pin && !out[c]) out[c] = d.pin;
    if (d.ok && d.pin && !out.any) out.any = d.pin;
  }
  return out;
}
const P = (pins: Record<string, string>, key: string, fallback: string) => pinNumber(pins[key] ?? fallback);

const US_CODE = (pins: Record<string, string>) => `const int TRIG_PIN = ${P(pins, "trig", "D9")};
const int ECHO_PIN = ${P(pins, "echo", "D10")};

// One measurement: a 10 µs pulse on TRIG, then time how long ECHO stays HIGH (58 µs per cm).
float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);
  if (us == 0) return 999;      // no echo: nothing in range
  return us / 58.0;
}
`;
const MOTOR_CODE = (pins: Record<string, string>) => `const int L_IN1 = ${P(pins, "l-in1", "D2")}, L_IN2 = ${P(pins, "l-in2", "D4")}, L_EN = ${P(pins, "l-en", "D5")};
const int R_IN1 = ${P(pins, "r-in1", "D7")}, R_IN2 = ${P(pins, "r-in2", "D8")}, R_EN = ${P(pins, "r-en", "D6")};

// speed: -255 (full reverse) … 0 (stop) … 255 (full forward)
void motor(int in1, int in2, int en, int speed) {
  digitalWrite(in1, speed > 0 ? HIGH : LOW);
  digitalWrite(in2, speed < 0 ? HIGH : LOW);
  analogWrite(en, abs(speed));
}
void drive(int left, int right) {
  motor(L_IN1, L_IN2, L_EN, left);
  motor(R_IN1, R_IN2, R_EN, right);
}
void motorPins() {
  int pins[] = { L_IN1, L_IN2, L_EN, R_IN1, R_IN2, R_EN };
  for (int i = 0; i < 6; i++) pinMode(pins[i], OUTPUT);
}
`;

// ───────────────────────── definition builder ─────────────────────────
type Spec = {
  slug: string; title?: string; level?: ExperimentDef["level"];
  parts: ExperimentDef["parts"]; reqs: Req[]; leds?: { colour?: LedColour; role: string }[];
  code: (pins: Record<string, string>, leds: Record<string, string>) => string;
  codeOk: (code: string, pins: Record<string, string>) => boolean;
  cases?: Case[];
  working?: (c: Ctx) => boolean;
  assess?: (h: Harness, r: Resolved) => Promise<Check[]>;
  brief: string; concepts: ExperimentDef["concepts"]; electrical: string[]; limits?: string[];
  extraFaults?: ExperimentDef["extraFaults"];
};
const SIM = "Your compiled sketch runs on an emulated ATmega328P. Sensors give the values you set in the Real-world view or the Inspector, with no noise or mounting effects.";

const LED_NEEDS: Record<string, { colour?: LedColour; role: string }[]> = {};
function makeDef(s: Spec): ExperimentDef {
  LED_NEEDS[`bp-${s.slug}`] = s.leds ?? [];
  const project = buildProjects.find((p) => p.slug === s.slug)!;
  const cases = s.cases ?? [];
  const guide: BuildGuide = {
    title: `${project.title}: real-hardware build guide`, objective: project.outcome,
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable" }, ...s.parts.map((p) => ({ qty: p.qty, item: p.label })), { qty: 1, item: "Breadboard and jumper wires" }],
    wiring: s.reqs.map((r) => ({ from: r.label.split(" to ")[0], to: r.label.split(" to ").slice(1).join(" to ") || "—", via: "jumper wire" })).concat((s.leds ?? []).map((l) => ({ from: `${l.colour ?? "Any"} LED (${l.role})`, to: "digital pin through 220 Ω; short leg to GND", via: "breadboard" }))),
    electrical: s.electrical, firmware: "",
    steps: ["Unplug USB before wiring.", "Make the power and ground connections first, then the signals, exactly as in the wiring table.", "Check every wire against the table, then plug in USB and upload the sketch.", ...cases.map((k) => `Test: ${k.name}.`)],
    safety: ["Wire with USB unplugged; check every connection before powering.", "Motors and servos need their own supply for real loads; join its − to the Arduino GND.", "Low voltage only (5 V). Never connect anything to mains."],
    testing: cases.length ? cases.map((k) => k.name) : [project.firstTest],
    mistakes: ["A missing GND connection: modules behave randomly or not at all.", "The pin numbers in the sketch do not match the wiring.", "An LED in backwards or without its resistor."],
    troubleshooting: project.troubleshoot.map((t) => ({ symptom: "It does not behave as expected", check: t })),
    limitations: [SIM, ...(s.limits ?? [])],
  };
  return {
    id: `bp-${s.slug}`, title: s.title ?? project.title, level: s.level ?? project.level, summary: project.summary, brief: s.brief,
    platform: "Arduino Uno · your code runs",
    parts: s.parts, reqs: s.reqs,
    extraFaults: (doc, nets, r) => [...(s.leds ? ledFaults(s.leds)(doc, nets) : []), ...(s.extraFaults?.(doc, nets, r) ?? [])],
    code: (pins) => s.code(pins, {}),
    codeDoc: (doc, pins) => s.code(pins, ledPins(doc)),
    codeOk: s.codeOk,
    working: s.working ?? ((c) => cases.length > 0 && cases.every((k) => caseSeen(c, k))),
    caseList: cases.map((k) => k.name),
    caseSeen: (c) => cases.map((k) => caseSeen(c, k)),
    concepts: s.concepts, guide,
    assess: s.assess ?? (async (h, r) => { const checks = [wiringCheck(r)]; for (const k of cases) checks.push(await runCase(h, k)); return checks; }),
  };
}

const usesLib = (code: string, re: RegExp) => re.test(code.replace(/\/\/.*$/gm, ""));
const all = (code: string, pins: Record<string, string>, keys: string[]) => keys.every((k) => pins[k] && codeUses(code, pins[k]));

// ───────────────────────── the projects ─────────────────────────
const LIVESTOCK_CASES: Case[] = [{ name: "Battery low (10 %): the warning light comes on", set: [num("potentiometer", "position", 0.1, 0, 0.18)], expect: (o) => o.led("red") }, { name: "Battery good (90 %): warning light off", set: [num("potentiometer", "position", 0.9, 0.3, 1)], expect: (o) => !o.led("red") }];
const defs: ExperimentDef[] = [
  makeDef({
    slug: "first-led", parts: [{ type: "led", qty: 1, label: "an LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }], reqs: [], leds: [{ role: "blinking light" }],
    brief: "Blink the LED once a second: 500 ms on, 500 ms off.",
    code: (_p, l) => `const int LED_PIN = ${pinNumber(l.any ?? "D8")};

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);   // on
  delay(500);
  digitalWrite(LED_PIN, LOW);    // off
  delay(500);
}
`,
    codeOk: (code) => /digitalWrite\s*\(/.test(code) && /delay\s*\(/.test(code),
    working: (c) => Object.entries(c.obs.toggles).some(([id, t]) => c.doc.parts.find((p) => p.id === id)?.type === "led" && t.length >= 4),
    assess: async (h, r) => { const states = await sampleFor(h, 2500, () => hLook(h).led()); let flips = 0; for (let i = 1; i < states.length; i++) if (states[i] !== states[i - 1]) flips++; return [wiringCheck(r), { label: "The LED blinks", passed: flips >= 3, detail: `${flips} changes in 2.5 s.` }]; },
    concepts: [{ title: "Why the resistor", explain: { beginner: "Without a resistor the LED takes far too much current and burns out (and can damage the pin).", advanced: "I = (5 V − Vf) / R. A red LED (Vf ≈ 2 V) with 220 Ω draws ≈ 14 mA, inside the 20 mA LED and 40 mA pin ratings." } }],
    electrical: ["Red LED Vf ≈ 2.0 V; with 220 Ω from a 5 V pin, I ≈ 14 mA."],
  }),
  makeDef({
    slug: "traffic-light", parts: [{ type: "traffic-light", qty: 1, label: "a traffic-light module (R, Y, G with built-in resistors)" }],
    reqs: [{ id: "tl-r", part: "traffic-light", pin: "r", to: "digital", label: "R to a digital pin" }, { id: "tl-y", part: "traffic-light", pin: "y", to: "digital", label: "Y to a digital pin" }, { id: "tl-g", part: "traffic-light", pin: "g", to: "digital", label: "G to a digital pin" }, { id: "tl-gnd", part: "traffic-light", pin: "gnd", to: "GND", label: "GND to GND" }],
    brief: "Cycle red (3 s) → green (3 s) → yellow (1 s) → red, one light at a time.",
    code: (p) => `const int RED = ${P(p, "tl-r", "D4")};
const int YELLOW = ${P(p, "tl-y", "D3")};
const int GREEN = ${P(p, "tl-g", "D2")};

void show(int r, int y, int g, int ms) {
  digitalWrite(RED, r);
  digitalWrite(YELLOW, y);
  digitalWrite(GREEN, g);
  delay(ms);
}

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void loop() {
  show(HIGH, LOW, LOW, 3000);   // stop
  show(LOW, LOW, HIGH, 3000);   // go
  show(LOW, HIGH, LOW, 1000);   // get ready to stop
}
`,
    codeOk: (code, p) => all(code, p, ["tl-r", "tl-y", "tl-g"]),
    working: (c) => { const id = c.doc.parts.find((p) => p.type === "traffic-light")?.id ?? ""; const seq = c.obs.samples.map((s) => s.outputs[id]?.text ?? "").filter((x, i, a) => x && x !== a[i - 1]); const str = seq.join(","); return /R,G,Y,R/.test(str); },
    assess: async (h, r) => { const id = r.parts["traffic-light"]?.[0]?.id ?? ""; const seq = (await sampleFor(h, 8000, () => hLook(h).text("traffic-light"))).filter((x, i, a) => x && x !== a[i - 1]); return [wiringCheck(r), { label: "Red → green → yellow → red, one light at a time", passed: /R,G,Y,R/.test(seq.join(",")) && seq.every((x) => x.length === 1), detail: `Seen: ${seq.join(" → ") || "nothing"}${id ? "" : " (no module)"}` }]; },
    concepts: [{ title: "Sequences and timing", explain: { beginner: "The sketch turns one light on, waits, then moves to the next: a fixed sequence.", advanced: "delay() blocks; a real controller uses a millis()-based state machine so it can also read a pedestrian button." } }],
    electrical: ["The module has its own series resistors: drive each pin directly."],
  }),
  makeDef({
    slug: "button-light", parts: [{ type: "button", qty: 1, label: "a push button" }, { type: "led", qty: 1, label: "an LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }],
    reqs: [{ id: "btn", part: "button", pin: "a", to: "digital", label: "Button leg 1 to a digital pin" }, { id: "btn-gnd", part: "button", pin: "b", to: "GND", label: "Button leg 2 to GND" }], leds: [{ role: "light" }],
    brief: "The LED is on only while the button is held (INPUT_PULLUP, active LOW).",
    code: (p, l) => `const int BUTTON = ${P(p, "btn", "D2")};
const int LED_PIN = ${pinNumber(l.any ?? "D8")};

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);   // reads HIGH when released, LOW when pressed
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  bool pressed = digitalRead(BUTTON) == LOW;
  digitalWrite(LED_PIN, pressed ? HIGH : LOW);
}
`,
    codeOk: (code, p) => /INPUT_PULLUP/.test(code) && all(code, p, ["btn"]),
    cases: [{ name: "Hold the button: the light comes on", set: [flag("button", "pressed", true)], expect: (o) => o.led() }, { name: "Let go: the light goes off", set: [flag("button", "pressed", false)], expect: (o) => !o.led() }],
    concepts: [{ title: "Floating inputs and pull-ups", explain: { beginner: "A pin connected to nothing reads random values. INPUT_PULLUP holds it HIGH until the button pulls it to GND.", advanced: "The internal ~35 kΩ pull-up gives a defined idle level; the button shorts the pin to GND, so the logic is active-LOW." } }],
    electrical: ["Internal pull-up ≈ 20–50 kΩ; button current < 0.25 mA."],
  }),
  makeDef({
    slug: "light-detector", parts: [{ type: "light-sensor", qty: 1, label: "a light-sensor module" }, { type: "led", qty: 1, label: "an LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }],
    reqs: [...power("light-sensor", "vcc", "gnd", "Light sensor"), { id: "ls", part: "light-sensor", pin: "ao", to: "analog", label: "Light sensor AO to an analogue pin" }], leds: [{ role: "night light" }],
    brief: "Turn the LED on when it is dark (reading below 300) and off when it is bright.",
    code: (p, l) => `const int SENSOR = ${p.ls ?? "A0"};
const int LED_PIN = ${pinNumber(l.any ?? "D8")};
const int DARK = 300;   // 0 (black) … 1023 (very bright)

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  int light = analogRead(SENSOR);
  Serial.print("light:"); Serial.println(light);
  digitalWrite(LED_PIN, light < DARK ? HIGH : LOW);
  delay(200);
}
`,
    codeOk: (code, p) => /analogRead\s*\(/.test(code) && all(code, p, ["ls"]),
    cases: [{ name: "Make it dark: the light turns on", set: [num("light-sensor", "light", 0.1, 0, 0.25)], expect: (o) => o.led() }, { name: "Make it bright: the light turns off", set: [num("light-sensor", "light", 0.9, 0.4, 1)], expect: (o) => !o.led() }],
    concepts: [{ title: "Analogue readings and thresholds", explain: { beginner: "analogRead gives 0–1023 for 0–5 V. Pick a number that separates dark from bright.", advanced: "10-bit ADC, 4.9 mV per step. A single threshold flickers near the edge; real designs add hysteresis (two thresholds)." } }],
    electrical: ["Module AO is 0–5 V; read it on A0–A5."],
  }),
  makeDef({
    slug: "reaction-game", parts: [{ type: "led", qty: 1, label: "an LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }, { type: "button", qty: 1, label: "a push button" }],
    reqs: [{ id: "btn", part: "button", pin: "a", to: "digital", label: "Button leg 1 to a digital pin" }, { id: "btn-gnd", part: "button", pin: "b", to: "GND", label: "Button leg 2 to GND" }], leds: [{ role: "go signal" }],
    brief: "After a random wait the LED lights; print how many milliseconds it took to press the button (\"reaction:245\").",
    code: (p, l) => `const int BUTTON = ${P(p, "btn", "D2")};
const int LED_PIN = ${pinNumber(l.any ?? "D8")};

void setup() {
  Serial.begin(9600);
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  randomSeed(analogRead(A5));
  Serial.println("Get ready...");
}

void loop() {
  digitalWrite(LED_PIN, LOW);
  delay(random(1500, 4000));             // a wait you cannot predict
  if (digitalRead(BUTTON) == LOW) {       // pressed too early
    Serial.println("Too soon!");
    while (digitalRead(BUTTON) == LOW) {}
    return;
  }
  digitalWrite(LED_PIN, HIGH);           // GO!
  unsigned long start = millis();
  while (digitalRead(BUTTON) == HIGH) {}  // wait for the press
  unsigned long ms = millis() - start;
  digitalWrite(LED_PIN, LOW);
  Serial.print("reaction:"); Serial.println(ms);
  while (digitalRead(BUTTON) == LOW) {}   // wait for release
  delay(1000);
}
`,
    codeOk: (code, p) => /millis\s*\(/.test(code) && all(code, p, ["btn"]),
    working: (c) => serialValues(c.obs.serial, "reaction").some((v) => v > 0 && v < 5000),
    assess: async (h, r) => {
      const btn = r.parts.button?.[0]?.id;
      if (!btn) return [wiringCheck(r)];
      const t0 = h.now();
      while (!hLook(h).led() && h.now() - t0 < 6000) await h.wait(20);
      const lit = hLook(h).led();
      await h.wait(300);
      h.press(btn); await h.wait(400); h.release(btn); await h.wait(300);
      const v = serialValues(h.serial(), "reaction");
      const last = v[v.length - 1];
      return [wiringCheck(r), { label: "The GO light comes on after a wait", passed: lit }, { label: "The reaction time is measured and printed", passed: last !== undefined && last >= 250 && last <= 450, detail: last !== undefined ? `Printed ${last} ms for a 300 ms press.` : "Nothing printed." }];
    },
    concepts: [{ title: "Measuring time with millis()", explain: { beginner: "millis() counts milliseconds since the board started. Subtract two readings to time something.", advanced: "millis() is driven by Timer0 overflow; resolution 1 ms (actually 1.024 ms steps with a correction). For µs timing use micros()." } }],
    electrical: ["Button to GND with INPUT_PULLUP; LED through 220 Ω."],
  }),
  makeDef({
    slug: "door-alarm", parts: [{ type: "pir", qty: 1, label: "a PIR motion sensor" }, { type: "active-buzzer", qty: 1, label: "an active buzzer" }, { type: "led", qty: 1, label: "a red LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }],
    reqs: [...power("pir", "vcc", "gnd", "PIR"), { id: "pir", part: "pir", pin: "out", to: "digital", label: "PIR OUT to a digital pin" }, { id: "bz", part: "active-buzzer", pin: "plus", to: "digital", label: "Buzzer + to a digital pin" }, { id: "bz-gnd", part: "active-buzzer", pin: "minus", to: "GND", label: "Buzzer − to GND" }], leds: [{ colour: "red", role: "alarm light" }],
    brief: "When the PIR sees movement, sound the buzzer and light the red LED; silence both when the movement stops.",
    code: (p, l) => `const int PIR = ${P(p, "pir", "D2")};
const int BUZZER = ${P(p, "bz", "D7")};
const int ALARM_LED = ${pinNumber(l.red ?? "D8")};

void setup() {
  Serial.begin(9600);
  pinMode(PIR, INPUT);
  pinMode(BUZZER, OUTPUT);
  pinMode(ALARM_LED, OUTPUT);
}

void loop() {
  bool motion = digitalRead(PIR) == HIGH;
  digitalWrite(BUZZER, motion ? HIGH : LOW);
  digitalWrite(ALARM_LED, motion ? HIGH : LOW);
  if (motion) Serial.println("Motion detected!");
  delay(100);
}
`,
    codeOk: (code, p) => all(code, p, ["pir", "bz"]),
    cases: [{ name: "Someone walks in: alarm sounds and the light flashes on", set: [flag("pir", "motion", true)], expect: (o) => o.buzzer() && o.led("red") }, { name: "Nobody there: alarm is quiet", set: [flag("pir", "motion", false)], expect: (o) => !o.buzzer() && !o.led("red") }],
    concepts: [{ title: "How a PIR sensor works", explain: { beginner: "It notices the heat of a moving person. OUT goes HIGH while it sees movement.", advanced: "Pyroelectric sensor behind a Fresnel lens detects changes in IR between zones; real modules have adjustable hold time (seconds) and a ~1 min warm-up." } }],
    electrical: ["Active buzzer draws ≈ 25–30 mA: fine from one pin."],
    limits: ["A real PIR needs about a minute to settle after power-up and holds OUT HIGH for a few seconds."],
  }),
  makeDef({
    slug: "electronic-dice", parts: [{ type: "button", qty: 1, label: "a push button" }, { type: "seven-segment", qty: 1, label: "a common-cathode 7-segment display" }],
    reqs: [{ id: "btn", part: "button", pin: "a", to: "digital", label: "Button leg 1 to a digital pin" }, { id: "btn-gnd", part: "button", pin: "b", to: "GND", label: "Button leg 2 to GND" },
      ...["a", "b", "c", "d", "e", "f", "g"].map((s): Req => ({ id: `seg-${s}`, part: "seven-segment", pin: s, to: "digital", label: `Segment ${s} to a digital pin` })),
      { id: "seg-com", part: "seven-segment", pin: "common", to: "GND", label: "Display common (−) to GND" }],
    brief: "Each press of the button shows a random number from 1 to 6 on the display.",
    code: (p) => `const int BUTTON = ${P(p, "btn", "D2")};
// segment pins in the order a, b, c, d, e, f, g
const int SEG[7] = { ${["a", "b", "c", "d", "e", "f", "g"].map((s, i) => P(p, `seg-${s}`, `D${3 + i}`)).join(", ")} };
// which segments light for 0–9 (bit 0 = a … bit 6 = g)
const byte DIGIT[10] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F };

void show(int n) {
  for (int s = 0; s < 7; s++) digitalWrite(SEG[s], (DIGIT[n] >> s) & 1);
}

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  for (int s = 0; s < 7; s++) pinMode(SEG[s], OUTPUT);
  show(0);
}

void loop() {
  if (digitalRead(BUTTON) == LOW) {
    randomSeed(micros());               // the moment you pressed is unpredictable
    show(random(1, 7));                 // 1 … 6
    delay(50);                          // ignore contact bounce
    while (digitalRead(BUTTON) == LOW) {}
    delay(50);
  }
}
`,
    codeOk: (code, p) => all(code, p, ["btn"]) && /random\s*\(/.test(code),
    working: (c) => { const id = c.doc.parts.find((p) => p.type === "seven-segment")?.id ?? ""; const seen = new Set(c.obs.samples.map((s) => s.outputs[id]?.text).filter((x): x is string => Boolean(x) && x !== "0")); return seen.size >= 3 && [...seen].every((d) => /^[1-6]$/.test(d)); },
    assess: async (h, r) => {
      const btn = r.parts.button?.[0]?.id;
      if (!btn) return [wiringCheck(r)];
      const seen: string[] = [];
      for (let i = 0; i < 8; i++) { h.press(btn); await h.wait(150); h.release(btn); await h.wait(200); seen.push(hLook(h).text("seven-segment")); }
      const vals = new Set(seen);
      return [wiringCheck(r), { label: "Every throw shows 1–6", passed: seen.every((d) => /^[1-6]$/.test(d)), detail: `Seen: ${seen.join(" ")}` }, { label: "Throws vary (at least 3 different numbers in 8)", passed: vals.size >= 3 }];
    },
    concepts: [{ title: "Driving a 7-segment display", explain: { beginner: "Seven LEDs shaped like an 8. Turning on the right ones draws a digit.", advanced: "Common cathode: segments are active-HIGH. Real builds need a resistor per segment (≈ 330 Ω); a lookup table maps each digit to a bit pattern." } }],
    electrical: ["Use a 330 Ω resistor in series with each segment on real hardware (the simulator's display has them built in)."],
    limits: ["The simulated display does not need per-segment resistors; a real one does."],
  }),
  makeDef({
    slug: "smart-environment-monitor", parts: [{ type: "dht22", qty: 1, label: "a DHT22 temperature & humidity sensor" }, { type: "lcd1602", qty: 1, label: "a 16×2 I²C LCD" }, { type: "led", qty: 1, label: "a red LED" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }],
    reqs: [...power("dht22", "vcc", "gnd", "DHT22"), { id: "dht", part: "dht22", pin: "data", to: "digital", label: "DHT22 OUT to a digital pin" }, ...power("lcd1602", "vcc", "gnd", "LCD"), { id: "sda", part: "lcd1602", pin: "sda", to: "A4", label: "LCD SDA to A4" }, { id: "scl", part: "lcd1602", pin: "scl", to: "A5", label: "LCD SCL to A5" }], leds: [{ colour: "red", role: "too hot" }],
    brief: "Show temperature and humidity on the LCD; light the red LED above 30 °C.",
    code: (p, l) => `#include <DHT.h>
#include <LiquidCrystal_I2C.h>

DHT dht(${P(p, "dht", "D2")}, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);
const int HOT_LED = ${pinNumber(l.red ?? "D8")};
const float HOT_C = 30.0;

void setup() {
  dht.begin();
  lcd.init();
  lcd.backlight();
  pinMode(HOT_LED, OUTPUT);
}

void loop() {
  delay(2000);                             // DHT22: one reading every 2 s
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  lcd.setCursor(0, 0);
  if (isnan(t) || isnan(h)) { lcd.print("Sensor error    "); return; }
  lcd.print("Temp "); lcd.print(t, 1); lcd.print(" C    ");
  lcd.setCursor(0, 1);
  lcd.print("Hum  "); lcd.print(h, 0); lcd.print(" %     ");
  digitalWrite(HOT_LED, t > HOT_C ? HIGH : LOW);
}
`,
    codeOk: (code, p) => /LiquidCrystal_I2C/.test(code) && /DHT22/.test(code) && all(code, p, ["dht"]),
    cases: [{ name: "Heat wave (35 °C): display shows 35 and the warning light is on", set: [num("dht22", "celsius", 35, 33, 50)], expect: (o) => o.led("red") && /3[3-9]|4\d|50/.test(o.text("lcd1602")), settleMs: 6000 }, { name: "Comfortable (22 °C): warning light off", set: [num("dht22", "celsius", 22, 0, 28)], expect: (o) => !o.led("red") && /Temp/.test(o.text("lcd1602")), settleMs: 6000 }],
    concepts: [{ title: "Digital sensors and I²C displays", explain: { beginner: "The DHT22 sends its reading as timed pulses on one wire; the LCD listens on two wires (SDA, SCL) at its own address.", advanced: "DHT22: 40-bit frame, ±0.5 °C, ≤ 0.5 Hz. LCD: HD44780 behind a PCF8574 I²C expander at 0x27 on A4/A5." } }],
    electrical: ["DHT22 3.3–6 V; LCD backpack 5 V, ≈ 20–30 mA with backlight."],
  }),
  makeDef({
    slug: "motor-driver-test", parts: [{ type: "motor-driver", qty: 1, label: "a DC motor with an H-bridge driver" }],
    reqs: [...power("motor-driver", "vcc", "gnd", "Motor driver"), { id: "l-in1", part: "motor-driver", pin: "in1", to: "digital", label: "IN1 to a digital pin" }, { id: "l-in2", part: "motor-driver", pin: "in2", to: "digital", label: "IN2 to a digital pin" }, { id: "l-en", part: "motor-driver", pin: "en", to: "pwm", label: "EN to a PWM pin (~)" }],
    brief: "Run the motor forward for 2 s, stop for 1 s, reverse for 2 s, stop for 1 s, and repeat.",
    code: (p) => `const int IN1 = ${P(p, "l-in1", "D2")};
const int IN2 = ${P(p, "l-in2", "D4")};
const int EN = ${P(p, "l-en", "D5")};

void motor(int speed) {              // -255 … 255
  digitalWrite(IN1, speed > 0 ? HIGH : LOW);
  digitalWrite(IN2, speed < 0 ? HIGH : LOW);
  analogWrite(EN, abs(speed));
}

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  pinMode(EN, OUTPUT);
}

void loop() {
  motor(200);  delay(2000);   // forward
  motor(0);    delay(1000);   // stop before reversing: protects the gearbox and driver
  motor(-200); delay(2000);   // reverse
  motor(0);    delay(1000);
}
`,
    codeOk: (code, p) => all(code, p, ["l-in1", "l-in2", "l-en"]) && /analogWrite\s*\(/.test(code),
    working: (c) => { const id = c.doc.parts.find((p) => p.type === "motor-driver")?.id ?? ""; const sp = c.obs.samples.map((s) => s.outputs[id]?.speed ?? 0); return sp.some((v) => v > 0.3) && sp.some((v) => v < -0.3) && sp.some((v) => v === 0); },
    assess: async (h, r) => { const sp = await sampleFor(h, 6500, () => hLook(h).motor()); return [wiringCheck(r), { label: "Runs forward", passed: sp.some((v) => v > 0.3) }, { label: "Stops", passed: sp.some((v) => v === 0) }, { label: "Runs in reverse", passed: sp.some((v) => v < -0.3) }]; },
    concepts: [{ title: "H-bridge direction and PWM speed", explain: { beginner: "IN1 and IN2 choose the direction; the PWM on EN sets how fast.", advanced: "Four switches reverse the motor's polarity; PWM duty sets average voltage. Braking (IN1 = IN2) vs coasting (EN low) differ; never switch direction at full speed without a pause." } }],
    electrical: ["Real motors need their own supply (e.g. 6–12 V to the driver's motor input) with a common ground; the Arduino 5 V pin cannot drive a motor."],
  }),
  makeDef({
    slug: "plant-monitor", parts: [{ type: "soil-moisture", qty: 1, label: "a soil-moisture sensor" }, { type: "led", qty: 2, label: "two LEDs (red and green)" }, { type: "resistor", qty: 2, label: "two 220 Ω resistors" }],
    reqs: [...power("soil-moisture", "vcc", "gnd", "Soil sensor"), { id: "soil", part: "soil-moisture", pin: "aout", to: "analog", label: "Soil sensor AOUT to an analogue pin" }], leds: [{ colour: "red", role: "needs water" }, { colour: "green", role: "soil OK" }],
    brief: "Green LED when the soil is moist enough; red LED when it is dry (reading above 600).",
    code: (p, l) => `const int SOIL = ${p.soil ?? "A0"};
const int RED_LED = ${pinNumber(l.red ?? "D7")};
const int GREEN_LED = ${pinNumber(l.green ?? "D6")};
const int DRY = 600;   // capacitive probe: higher reading = drier soil. Calibrate with your own soil!

void setup() {
  Serial.begin(9600);
  pinMode(RED_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);
}

void loop() {
  int reading = analogRead(SOIL);
  bool dry = reading > DRY;
  digitalWrite(RED_LED, dry ? HIGH : LOW);
  digitalWrite(GREEN_LED, dry ? LOW : HIGH);
  Serial.print("soil:"); Serial.println(reading);
  delay(500);
}
`,
    codeOk: (code, p) => /analogRead\s*\(/.test(code) && all(code, p, ["soil"]),
    cases: [{ name: "Dry soil: red light says “water me”", set: [num("soil-moisture", "moisture", 0.1, 0, 0.3)], expect: (o) => o.led("red") && !o.led("green") }, { name: "After watering: green light", set: [num("soil-moisture", "moisture", 0.8, 0.5, 1)], expect: (o) => o.led("green") && !o.led("red") }],
    concepts: [{ title: "Calibrating a sensor", explain: { beginner: "Write down the reading in dry soil and in wet soil, then choose a number in between.", advanced: "Capacitive probes respond to permittivity; readings depend on soil type, temperature and probe depth, so thresholds must be calibrated per pot." } }],
    electrical: ["Capacitive module 3.3–5.5 V, ≈ 5 mA; AOUT 0–3 V on most boards."],
  }),
  makeDef({
    slug: "smart-dustbin", parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04 distance sensor" }, { type: "servo", qty: 1, label: "an SG90 micro servo (lid hinge)" }],
    reqs: [...US, { id: "sv-gnd", part: "servo", pin: "gnd", to: "GND", label: "Servo GND (brown) to GND" }, { id: "sv-vcc", part: "servo", pin: "vcc", to: "battery+", label: "Servo V+ (red) to 5V or a 4.8–6 V battery pack" }, { id: "servo", part: "servo", pin: "signal", to: "digital", label: "Servo SIG (orange) to a digital pin" }],
    brief: "When a hand comes closer than 20 cm, open the lid (servo to 90°) and keep it open 3 s; otherwise keep it closed (0°).",
    code: (p) => `#include <Servo.h>

${US_CODE(p)}
const int SERVO_PIN = ${P(p, "servo", "D6")};
const float OPEN_CM = 20;          // a hand closer than this opens the lid
const int CLOSED = 0, OPEN = 90;   // servo angles for the lid
Servo lid;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  lid.attach(SERVO_PIN);
  lid.write(CLOSED);
}

void loop() {
  float cm = readDistanceCm();
  Serial.print("distance:"); Serial.println(cm);
  if (cm < OPEN_CM) {
    lid.write(OPEN);
    delay(3000);                   // keep it open while the rubbish goes in
  } else {
    lid.write(CLOSED);
  }
  delay(100);
}
`,
    codeOk: (code, p) => /#include\s*<Servo\.h>/.test(code) && /pulseIn\s*\(/.test(code) && all(code, p, ["trig", "echo", "servo"]),
    cases: [{ name: "Hand close (10 cm): the lid opens", set: [num("ultrasonic", "distance", 10, 2, 18)], expect: (o) => (o.servo() ?? 0) >= 80 }, { name: "Hand gone (80 cm): the lid closes", set: [num("ultrasonic", "distance", 80, 30, 400)], expect: (o) => (o.servo() ?? 90) <= 10, settleMs: 4500 }],
    concepts: [{ title: "Sensor → decision → actuator", explain: { beginner: "The sensor measures, the code decides (closer than 20 cm?), and the servo acts.", advanced: "A distance threshold with a hold time; a better design adds hysteresis (open < 20 cm, close > 30 cm) and a non-blocking millis() timer." } }, { title: "Powering a servo", explain: { beginner: "A small unloaded servo can run from 5V, but a real lid needs its own 4.8–6 V supply with a shared ground.", advanced: "SG90 stall ≈ 650 mA; USB gives 500 mA in total, so a loaded lid browns out the Uno. Separate supply + common ground + 100 µF across the servo." } }],
    electrical: ["HC-SR04: 5 V, 15 mA. SG90: 4.8–6 V, 100–250 mA moving, ≈ 650 mA stalled: use a battery pack for a real lid."],
    limits: ["The simulated servo has no load; a real lid needs enough torque (an SG90 gives ≈ 1.8 kg·cm) and a hinge arm."],
  }),
  makeDef({
    slug: "parking-assistant", parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04" }, { type: "active-buzzer", qty: 1, label: "an active buzzer" }, { type: "led", qty: 2, label: "two LEDs (green and red)" }, { type: "resistor", qty: 2, label: "two 220 Ω resistors" }],
    reqs: [...US, { id: "bz", part: "active-buzzer", pin: "plus", to: "digital", label: "Buzzer + to a digital pin" }, { id: "bz-gnd", part: "active-buzzer", pin: "minus", to: "GND", label: "Buzzer − to GND" }], leds: [{ colour: "green", role: "plenty of room" }, { colour: "red", role: "stop" }],
    brief: "Further than 50 cm: green. Closer than 20 cm: red and a continuous beep. In between: red on, quiet.",
    code: (p, l) => `${US_CODE(p)}
const int GREEN_LED = ${pinNumber(l.green ?? "D6")};
const int RED_LED = ${pinNumber(l.red ?? "D7")};
const int BUZZER = ${P(p, "bz", "D8")};

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(GREEN_LED, OUTPUT);
  pinMode(RED_LED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
}

void loop() {
  float cm = readDistanceCm();
  Serial.print("distance:"); Serial.println(cm);
  digitalWrite(GREEN_LED, cm > 50 ? HIGH : LOW);
  digitalWrite(RED_LED, cm <= 50 ? HIGH : LOW);
  digitalWrite(BUZZER, cm < 20 ? HIGH : LOW);
  delay(100);
}
`,
    codeOk: (code, p) => /pulseIn\s*\(/.test(code) && all(code, p, ["trig", "echo", "bz"]),
    cases: [{ name: "Wall far away (100 cm): green, quiet", set: [num("ultrasonic", "distance", 100, 55, 400)], expect: (o) => o.led("green") && !o.led("red") && !o.buzzer() }, { name: "Getting close (35 cm): red, quiet", set: [num("ultrasonic", "distance", 35, 22, 48)], expect: (o) => o.led("red") && !o.buzzer() }, { name: "Too close (10 cm): red and beeping", set: [num("ultrasonic", "distance", 10, 2, 18)], expect: (o) => o.led("red") && o.buzzer() }],
    concepts: [{ title: "Zones from one measurement", explain: { beginner: "One distance is split into zones (far, close, too close), each with its own warning.", advanced: "Use if / else-if from the nearest zone outwards; add hysteresis so the beeper does not chatter at a boundary." } }],
    electrical: ["Active buzzer ≈ 30 mA; two LEDs ≈ 14 mA each."],
  }),
  makeDef({
    slug: "room-light", parts: [{ type: "light-sensor", qty: 1, label: "a light-sensor module" }, { type: "pir", qty: 1, label: "a PIR motion sensor" }, { type: "relay", qty: 1, label: "a 5 V relay module (switching a low-voltage lamp)" }],
    reqs: [...power("light-sensor", "vcc", "gnd", "Light sensor"), { id: "ls", part: "light-sensor", pin: "ao", to: "analog", label: "Light sensor AO to an analogue pin" }, ...power("pir", "vcc", "gnd", "PIR"), { id: "pir", part: "pir", pin: "out", to: "digital", label: "PIR OUT to a digital pin" }, ...power("relay", "vcc", "gnd", "Relay"), { id: "relay", part: "relay", pin: "in", to: "digital", label: "Relay IN to a digital pin" }],
    brief: "The lamp (relay) turns on only when it is dark (reading < 300) AND someone is moving. The relay module is active-LOW.",
    code: (p) => `const int LIGHT = ${p.ls ?? "A0"};
const int PIR = ${P(p, "pir", "D2")};
const int RELAY = ${P(p, "relay", "D7")};
const int DARK = 300;

void lamp(bool on) {
  digitalWrite(RELAY, on ? LOW : HIGH);   // most relay modules switch ON when IN is LOW
}

void setup() {
  Serial.begin(9600);
  pinMode(PIR, INPUT);
  pinMode(RELAY, OUTPUT);
  lamp(false);
}

void loop() {
  bool dark = analogRead(LIGHT) < DARK;
  bool someone = digitalRead(PIR) == HIGH;
  lamp(dark && someone);
  delay(200);
}
`,
    codeOk: (code, p) => all(code, p, ["ls", "pir", "relay"]),
    cases: [{ name: "Night, someone walks in: the lamp turns on", set: [num("light-sensor", "light", 0.1, 0, 0.25), flag("pir", "motion", true)], expect: (o) => o.relay() }, { name: "Daytime, someone there: lamp stays off", set: [num("light-sensor", "light", 0.9, 0.4, 1), flag("pir", "motion", true)], expect: (o) => !o.relay() }, { name: "Night, room empty: lamp off", set: [num("light-sensor", "light", 0.1, 0, 0.25), flag("pir", "motion", false)], expect: (o) => !o.relay() }],
    concepts: [{ title: "Combining conditions (AND)", explain: { beginner: "The lamp needs two things at once: dark AND someone there.", advanced: "Boolean logic over sensor states; real systems add a timeout after the last motion so the light doesn't switch off while someone sits still." } }],
    electrical: ["Relay coil ≈ 70 mA from the module's VCC. Switch only low-voltage DC lamps in class: mains wiring needs a qualified electrician."],
    limits: ["The lamp on the relay contacts is low-voltage only. Never wire mains to a hobby relay module in class."],
  }),
  makeDef({
    slug: "bluetooth-car", parts: [{ type: "motor-driver", qty: 2, label: "two motor drivers with DC motors (left and right wheels)" }],
    reqs: [...MOTOR(0, "Left"), ...MOTOR(1, "Right")],
    brief: "Drive from serial commands: F forward, B back, L turn left, R turn right, S stop. Any other byte stops the car (fail safe).",
    code: (p) => `${MOTOR_CODE(p)}
void setup() {
  Serial.begin(9600);          // an HC-05 Bluetooth module sends its bytes to RX at 9600 baud
  motorPins();
  drive(0, 0);
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == '\\n' || c == '\\r') return;
    if (c == 'F') drive(200, 200);
    else if (c == 'B') drive(-200, -200);
    else if (c == 'L') drive(-150, 150);
    else if (c == 'R') drive(150, -150);
    else drive(0, 0);          // 'S' or anything unexpected: stop
    Serial.print("cmd:"); Serial.println(c);
  }
}
`,
    codeOk: (code, p) => /Serial\.read\s*\(/.test(code) && all(code, p, ["l-in1", "l-in2", "r-in1", "r-in2"]),
    working: (c) => { const ids = c.doc.parts.filter((p) => p.type === "motor-driver").map((p) => p.id); if (ids.length < 2) return false; const pairs = c.obs.samples.map((s) => [s.outputs[ids[0]]?.speed ?? 0, s.outputs[ids[1]]?.speed ?? 0]); return pairs.some(([l, r]) => l > 0.3 && r > 0.3) && pairs.some(([l, r]) => l < -0.3 && r < -0.3) && pairs.some(([l, r]) => l * r < 0) && pairs.some(([l, r]) => l === 0 && r === 0); },
    assess: async (h, r) => {
      const checks = [wiringCheck(r)];
      const want: [string, string, (l: number, r: number) => boolean][] = [["F", "F: both wheels forward", (l, rr) => l > 0.3 && rr > 0.3], ["B", "B: both wheels backward", (l, rr) => l < -0.3 && rr < -0.3], ["L", "L: wheels turn opposite ways (left turn)", (l, rr) => l < 0 && rr > 0], ["S", "S: stop", (l, rr) => l === 0 && rr === 0], ["X", "Unknown command: stops (fail safe)", (l, rr) => l === 0 && rr === 0]];
      for (const [cmd, label, ok] of want) {
        if (cmd === "X") { h.send("F"); await h.wait(300); }
        h.send(cmd); await h.wait(400);
        const o = hLook(h);
        checks.push({ label, passed: ok(o.motor(0), o.motor(1)) });
      }
      return checks;
    },
    concepts: [{ title: "Serial commands and fail-safe", explain: { beginner: "Each letter is one command. Anything the car doesn't understand makes it stop.", advanced: "UART bytes from the HC-05 arrive in the RX buffer; a fail-safe default (stop) and a command timeout prevent a runaway car when the link drops." } }],
    electrical: ["Motors from a separate 6–9 V pack through the drivers, common ground with the Uno. HC-05 TX → Uno RX; Uno TX → HC-05 RX through a 1 k / 2 k divider (3.3 V input)."],
    limits: ["The HC-05 Bluetooth module is not simulated: type the commands into the Serial monitor (they reach the same RX pin)."],
  }),
  makeDef({
    slug: "obstacle-robot", parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04 (front)" }, { type: "motor-driver", qty: 2, label: "two motor drivers with DC motors" }],
    reqs: [...US, ...MOTOR(0, "Left"), ...MOTOR(1, "Right")],
    brief: "Drive forward while the way is clear; when something is closer than 25 cm, stop and turn until the way is clear.",
    code: (p) => `${US_CODE(p)}
${MOTOR_CODE(p)}
const float CLEAR_CM = 25;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  motorPins();
}

void loop() {
  float cm = readDistanceCm();
  Serial.print("distance:"); Serial.println(cm);
  if (cm > CLEAR_CM) {
    drive(180, 180);           // clear: go
  } else {
    drive(0, 0);               // obstacle: stop first
    delay(150);
    drive(160, -160);          // spin right on the spot
    delay(400);
  }
  delay(60);
}
`,
    codeOk: (code, p) => /pulseIn\s*\(/.test(code) && all(code, p, ["trig", "echo", "l-in1", "r-in1"]),
    cases: [{ name: "Clear road (100 cm): drives forward", set: [num("ultrasonic", "distance", 100, 30, 400)], expect: (o) => o.motor(0) > 0.3 && o.motor(1) > 0.3 }, { name: "Wall ahead (10 cm): stops and turns", set: [num("ultrasonic", "distance", 10, 2, 20)], expect: (o) => o.motor(0) * o.motor(1) < 0 }],
    concepts: [{ title: "Sense → think → act loop", explain: { beginner: "Measure, decide, move, again and again many times a second.", advanced: "A reactive controller; pinging every ≈ 60 ms sets the reaction distance at a given speed. Real robots add a servo-scanned sensor to choose the better side." } }],
    electrical: ["Motors from their own battery through the drivers; common ground."],
  }),
  makeDef({
    slug: "line-follower", parts: [{ type: "line-sensor", qty: 2, label: "two line sensors (left and right)" }, { type: "motor-driver", qty: 2, label: "two motor drivers with DC motors" }],
    reqs: [...power("line-sensor", "vcc", "gnd", "Left line sensor", 0), { id: "ls-l", part: "line-sensor", pin: "do", to: "digital", label: "Left sensor DO to a digital pin", nth: 0 }, ...power("line-sensor", "vcc", "gnd", "Right line sensor", 1), { id: "ls-r", part: "line-sensor", pin: "do", to: "digital", label: "Right sensor DO to a digital pin", nth: 1 }, ...MOTOR(0, "Left"), ...MOTOR(1, "Right")],
    brief: "Both sensors on white: forward. Left sensor on the black line: turn left. Right sensor on the line: turn right.",
    code: (p) => `${MOTOR_CODE(p)}
const int LEFT_SENSOR = ${P(p, "ls-l", "D11")};
const int RIGHT_SENSOR = ${P(p, "ls-r", "D12")};

void setup() {
  pinMode(LEFT_SENSOR, INPUT);
  pinMode(RIGHT_SENSOR, INPUT);
  motorPins();
}

void loop() {
  bool leftOnLine = digitalRead(LEFT_SENSOR) == HIGH;    // HIGH over black
  bool rightOnLine = digitalRead(RIGHT_SENSOR) == HIGH;
  if (leftOnLine && !rightOnLine) drive(0, 170);         // line went left: turn left
  else if (rightOnLine && !leftOnLine) drive(170, 0);    // line went right: turn right
  else if (!leftOnLine && !rightOnLine) drive(170, 170); // line between the sensors: straight on
  else drive(0, 0);                                      // both on black: junction or end, stop
}
`,
    codeOk: (code, p) => all(code, p, ["ls-l", "ls-r", "l-in1", "r-in1"]),
    cases: [{ name: "Line between the sensors: straight on", set: [flag("line-sensor", "black", false, 0), flag("line-sensor", "black", false, 1)], expect: (o) => o.motor(0) > 0.3 && o.motor(1) > 0.3 }, { name: "Line under the left sensor: turns left", set: [flag("line-sensor", "black", true, 0), flag("line-sensor", "black", false, 1)], expect: (o) => o.motor(1) > o.motor(0) + 0.3 }, { name: "Line under the right sensor: turns right", set: [flag("line-sensor", "black", false, 0), flag("line-sensor", "black", true, 1)], expect: (o) => o.motor(0) > o.motor(1) + 0.3 }],
    concepts: [{ title: "Bang-bang steering", explain: { beginner: "Each sensor tells the robot which way the line went, so it steers back.", advanced: "On/off control oscillates around the line; analogue sensors with a PID controller give smoother, faster following." } }],
    electrical: ["Line sensors 3.3–5 V, ≈ 20 mA each (IR LED)."],
  }),
  makeDef({
    slug: "weather-station", parts: [{ type: "dht22", qty: 1, label: "a DHT22 sensor" }, { type: "lcd1602", qty: 1, label: "a 16×2 I²C LCD" }],
    reqs: [...power("dht22", "vcc", "gnd", "DHT22"), { id: "dht", part: "dht22", pin: "data", to: "digital", label: "DHT22 OUT to a digital pin" }, ...power("lcd1602", "vcc", "gnd", "LCD"), { id: "sda", part: "lcd1602", pin: "sda", to: "A4", label: "LCD SDA to A4" }, { id: "scl", part: "lcd1602", pin: "scl", to: "A5", label: "LCD SCL to A5" }],
    brief: "Show temperature and humidity on the LCD and log them to Serial with the time since start (\"t:123 temp:24.0 hum:55\").",
    code: (p) => `#include <DHT.h>
#include <LiquidCrystal_I2C.h>

DHT dht(${P(p, "dht", "D2")}, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(9600);
  dht.begin();
  lcd.init();
  lcd.backlight();
}

void loop() {
  delay(2000);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) { lcd.setCursor(0, 0); lcd.print("Sensor error    "); return; }
  lcd.setCursor(0, 0); lcd.print("Temp "); lcd.print(t, 1); lcd.print(" C   ");
  lcd.setCursor(0, 1); lcd.print("Hum  "); lcd.print(h, 0); lcd.print(" %    ");
  Serial.print("t:"); Serial.print(millis() / 1000);
  Serial.print(" temp:"); Serial.print(t, 1);
  Serial.print(" hum:"); Serial.println(h, 0);
}
`,
    codeOk: (code, p) => /LiquidCrystal_I2C/.test(code) && /DHT22/.test(code) && all(code, p, ["dht"]),
    cases: [{ name: "Hot humid day (32 °C, 80 %): both shown", set: [num("dht22", "celsius", 32, 30, 34), num("dht22", "humidity", 80, 75, 85)], expect: (o) => /3[0-4]/.test(o.text("lcd1602")) && /[78]\d/.test(o.text("lcd1602")), settleMs: 6000 }, { name: "Cool dry day (15 °C, 30 %): both shown", set: [num("dht22", "celsius", 15, 13, 17), num("dht22", "humidity", 30, 25, 35)], expect: (o) => /1[3-7]/.test(o.text("lcd1602")) && /[23]\d/.test(o.text("lcd1602")), settleMs: 6000 }],
    concepts: [{ title: "Logging with timestamps", explain: { beginner: "Each reading is printed with the time, so you can plot how the weather changes.", advanced: "millis() gives relative time; a real station adds an RTC (DS3231) or NTP for absolute time and an SD card for storage." } }],
    electrical: ["DHT22 + LCD ≈ 35 mA total from 5 V."],
    limits: ["Air pressure (BME280) is not simulated: this build covers temperature and humidity."],
  }),
  makeDef({
    slug: "connected-sensor-dashboard", parts: [{ type: "dht22", qty: 1, label: "a DHT22 sensor" }],
    reqs: [...power("dht22", "vcc", "gnd", "DHT22"), { id: "dht", part: "dht22", pin: "data", to: "digital", label: "DHT22 OUT to a digital pin" }],
    brief: "Send one JSON telemetry message every 2 s: {\"device\":\"stembuild-01\",\"temp\":24.0,\"hum\":55}. The dashboard plots what arrives.",
    code: (p) => `#include <DHT.h>

DHT dht(${P(p, "dht", "D2")}, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  delay(2000);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) return;      // never send a bad reading
  // One JSON message per line: easy for a gateway or an ESP32 to forward over HTTPS / MQTT.
  Serial.print("{\\"device\\":\\"stembuild-01\\",\\"temp\\":");
  Serial.print(t, 1);
  Serial.print(",\\"hum\\":");
  Serial.print(h, 0);
  Serial.println("}");
}
`,
    codeOk: (code, p) => /DHT22/.test(code) && /temp/.test(code) && all(code, p, ["dht"]),
    working: (c) => { const temps = [...c.obs.serial.matchAll(/\{[^{}\n]*"temp"\s*:\s*(-?\d+(?:\.\d+)?)[^{}\n]*\}/g)].map((m) => Number(m[1])); return new Set(temps.map((t) => Math.round(t))).size >= 2; },
    assess: async (h, r) => {
      const id = r.parts.dht22?.[0]?.id;
      if (!id) return [wiringCheck(r)];
      const got: number[] = [];
      for (const t of [18, 29]) { h.setProp(id, "celsius", t); await h.wait(4500); const m = [...h.serial().matchAll(/\{[^{}\n]*\}/g)].map((x) => { try { return JSON.parse(x[0]) as { temp?: number }; } catch { return null; } }).filter(Boolean); const last = m[m.length - 1]; if (last && typeof last.temp === "number") got.push(last.temp); }
      return [wiringCheck(r), { label: "Messages are valid JSON with a temp field", passed: got.length === 2 }, { label: "The temperature follows the sensor", passed: got.length === 2 && Math.abs(got[0] - 18) < 1 && Math.abs(got[1] - 29) < 1, detail: `Received ${got.join(" and ")} °C.` }];
    },
    concepts: [{ title: "Telemetry messages", explain: { beginner: "The board sends small messages with its readings; the dashboard turns them into a chart.", advanced: "Line-delimited JSON over UART to a gateway; on an ESP32 the same payload goes over HTTPS or MQTT with device authentication (a per-device token, TLS). Validate and rate-limit on the server." } }],
    electrical: ["DHT22 ≈ 1.5 mA while measuring."],
    limits: ["The network link is not simulated: the dashboard here reads the Serial messages. On real hardware an ESP32 (or a gateway) forwards them over Wi-Fi with authentication."],
  }),
  makeDef({
    slug: "livestock-tracker", title: "Livestock Tracker: collar activity & battery monitor", parts: [{ type: "tilt-switch", qty: 1, label: "a tilt switch (collar movement)" }, { type: "potentiometer", qty: 1, label: "a potentiometer (stands in for the battery-voltage divider)" }, { type: "led", qty: 1, label: "a red LED (low battery)" }, { type: "resistor", qty: 1, label: "a 220 Ω resistor" }],
    reqs: [{ id: "tilt", part: "tilt-switch", pin: "a", to: "digital", label: "Tilt switch leg 1 to a digital pin" }, { id: "tilt-gnd", part: "tilt-switch", pin: "b", to: "GND", label: "Tilt switch leg 2 to GND" }, { id: "pot-gnd", part: "potentiometer", pin: "end1", to: "GND", label: "Potentiometer end 1 to GND" }, { id: "pot-5v", part: "potentiometer", pin: "end2", to: "5V", label: "Potentiometer end 2 to 5V" }, { id: "batt", part: "potentiometer", pin: "wiper", to: "analog", label: "Potentiometer W to an analogue pin" }], leds: [{ colour: "red", role: "low battery" }],
    brief: "Count collar movements, report \"activity:N battery:P\" every 2 s, and light the red LED when the battery is below 20 %.",
    code: (p, l) => `const int TILT = ${P(p, "tilt", "D2")};
const int BATTERY = ${p.batt ?? "A0"};       // the real collar reads its cell through a voltage divider
const int LOW_LED = ${pinNumber(l.red ?? "D8")};
int activity = 0;
bool lastUpright = true;
unsigned long lastReport = 0;

void setup() {
  Serial.begin(9600);
  pinMode(TILT, INPUT_PULLUP);    // upright: the ball joins the legs, so the pin reads LOW
  pinMode(LOW_LED, OUTPUT);
}

void loop() {
  bool upright = digitalRead(TILT) == LOW;
  if (upright != lastUpright) { activity++; lastUpright = upright; delay(30); }
  int percent = map(analogRead(BATTERY), 0, 1023, 0, 100);
  digitalWrite(LOW_LED, percent < 20 ? HIGH : LOW);
  if (millis() - lastReport >= 2000) {
    lastReport = millis();
    Serial.print("activity:"); Serial.print(activity);
    Serial.print(" battery:"); Serial.println(percent);
    activity = 0;
  }
}
`,
    codeOk: (code, p) => all(code, p, ["tilt", "batt"]) && /analogRead\s*\(/.test(code),
    cases: LIVESTOCK_CASES,
    working: (c) => LIVESTOCK_CASES.every((k) => caseSeen(c, k)) && serialValues(c.obs.serial, "activity").some((v) => v > 0),
    concepts: [{ title: "Designing for the field", explain: { beginner: "A collar must run for weeks on a battery, so it measures, reports briefly, and saves power.", advanced: "Duty-cycled GPS fixes, LoRa uplinks and deep sleep set battery life; monitor the cell through a divider and alarm before brown-out." } }],
    electrical: ["Battery sense: a 100 k / 100 k divider halves a 3.0–4.2 V Li-ion cell for the ADC (here a potentiometer stands in for it)."],
    limits: ["GPS and the radio link are not simulated. This build covers the collar's activity counter and battery alarm; complete positioning on real hardware."],
  }),
  makeDef({
    slug: "assistive-distance-aid", parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04" }, { type: "vibration-motor", qty: 1, label: "a vibration-motor module" }],
    reqs: [...US, { id: "vib", part: "vibration-motor", pin: "in", to: "pwm", label: "Vibration motor IN to a PWM pin (~)" }, ...power("vibration-motor", "vcc", "gnd", "Vibration motor")],
    brief: "Vibrate more strongly the closer an obstacle is: off beyond 100 cm, full strength at 20 cm or closer.",
    code: (p) => `${US_CODE(p)}
const int VIBE = ${P(p, "vib", "D5")};

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(VIBE, OUTPUT);
}

void loop() {
  float cm = readDistanceCm();
  int strength = 0;
  if (cm < 100) strength = map(constrain((int)cm, 20, 100), 20, 100, 255, 60);   // closer = stronger
  analogWrite(VIBE, strength);
  Serial.print("distance:"); Serial.print(cm); Serial.print(" strength:"); Serial.println(strength);
  delay(80);
}
`,
    codeOk: (code, p) => /analogWrite\s*\(/.test(code) && all(code, p, ["trig", "echo", "vib"]),
    cases: [{ name: "Open space (150 cm): no vibration", set: [num("ultrasonic", "distance", 150, 105, 400)], expect: (o) => o.motor(0) === 0 }, { name: "Obstacle at 60 cm: gentle vibration", set: [num("ultrasonic", "distance", 60, 40, 80)], expect: (o) => o.motor(0) > 0.1 && o.motor(0) < 0.8 }, { name: "Very close (15 cm): strong vibration", set: [num("ultrasonic", "distance", 15, 2, 20)], expect: (o) => o.motor(0) > 0.9 }],
    concepts: [{ title: "Feedback people can feel", explain: { beginner: "Vibration lets someone feel how close an obstacle is without looking.", advanced: "Map distance to PWM duty with a dead zone; test with real users (co-design), and never claim it replaces a cane or guide without evaluation." } }],
    electrical: ["Vibration module ≈ 60–90 mA from its own VCC; the pin only drives its transistor."],
    limits: ["A prototype for learning, not a certified assistive device."],
  }),
];

export const BUILD_DEFS: ExperimentDef[] = defs;

// ───────────────────────── project → virtual build and real-world scene ─────────────────────────
export type SceneKind = "led" | "traffic" | "torch" | "streetlight" | "game" | "alarm" | "thermometer" | "dice" | "monitor" | "ruler" | "servo" | "wheel" | "plant" | "dustbin" | "parking" | "room" | "tank" | "car" | "robot" | "line" | "weather" | "dashboard" | "collar" | "cane";
export type VirtualBuild = { slug: string; defId: string; scene: SceneKind };
const SCENES: Record<string, SceneKind> = {
  "first-led": "led", "traffic-light": "traffic", "button-light": "torch", "light-detector": "streetlight", "reaction-game": "game", "door-alarm": "alarm",
  "temperature-display": "thermometer", "electronic-dice": "dice", "smart-environment-monitor": "monitor", "ultrasonic-distance-lab": "ruler", "servo-sweep-lab": "servo",
  "motor-driver-test": "wheel", "plant-monitor": "plant", "smart-dustbin": "dustbin", "parking-assistant": "parking", "room-light": "room", "water-level-monitor": "tank",
  "bluetooth-car": "car", "obstacle-robot": "robot", "line-follower": "line", "weather-station": "weather", "connected-sensor-dashboard": "dashboard", "livestock-tracker": "collar", "assistive-distance-aid": "cane",
};
/** Projects whose virtual build is one of the original Maker Studio reference experiments. */
const REUSED: Record<string, string> = { "temperature-display": DHT_LCD.id, "ultrasonic-distance-lab": HCSR04.id, "servo-sweep-lab": SERVO.id, "water-level-monitor": WATER_TANK.id };

export const VIRTUAL_BUILDS: Record<string, VirtualBuild> = Object.fromEntries(buildProjects.map((p) => [p.slug, { slug: p.slug, defId: REUSED[p.slug] ?? `bp-${p.slug}`, scene: SCENES[p.slug] ?? "led" }]));
/** Progress of a project's virtual build (steps verified, seen working), shown on the project page. */
export const buildProgressKey = (slug: string) => `stembuild-build-progress-${slug}`;
export const virtualBuildByDef = (defId: string) => Object.values(VIRTUAL_BUILDS).find((v) => v.defId === defId) ?? null;


/**
 * A correctly wired reference circuit for a virtual build, made from its own wiring rules: used by
 * the tests to prove every project can be completed, and as a worked example.
 */
export function solutionDoc(def: ExperimentDef): StudioDoc {
  const parts: StudioDoc["parts"] = [];
  const wires: StudioDoc["wires"] = [];
  let n = 0;
  const free = { digital: ["D2", "D4", "D7", "D8", "D12", "D13", "D3", "D5", "D6", "D9", "D10", "D11"], pwm: ["D5", "D6", "D9", "D10", "D11", "D3"], analog: ["A0", "A1", "A2", "A3"] };
  const used = new Set<string>();
  const take = (list: string[]) => { const p = list.find((x) => !used.has(x))!; used.add(p); return p; };
  const add = (type: PartType, props: Record<string, string | number | boolean> = {}) => { const id = `${type}-${n++}`; parts.push({ id, type, x: 520 + (n % 4) * 140, y: 60 + Math.floor(n / 4) * 130, props } as StudioDoc["parts"][number]); return id; };
  const wire = (a: string, b: string) => wires.push({ id: `w${wires.length}`, a, b, colour: "auto" } as StudioDoc["wires"][number]);
  const byType: Record<string, string[]> = {};
  for (const p of def.parts) for (let i = 0; i < p.qty; i++) {
    if (p.type === "led" || p.type === "resistor") continue;
    (byType[p.type] ??= []).push(add(p.type, p.type === "battery" ? { volts: 6 } : p.type === "dht22" && def.id === "dht11-lcd" ? { model: "DHT11" } : {}));
  }
  for (const r of [...def.reqs].sort((a, b) => Number(b.to === "pwm") - Number(a.to === "pwm"))) {
    const id = byType[r.part]?.[r.nth ?? 0];
    if (!id) continue;
    const to = r.to === "5V" || r.to === "battery+" ? "5V" : r.to === "GND" || r.to === "battery-gnd" ? "GND_T" : r.to === "A4" || r.to === "A5" ? r.to : take(r.to === "pwm" ? free.pwm : r.to === "analog" ? free.analog : free.digital);
    wire(`${id}:${r.pin}`, `uno:${to}`);
  }
  for (const need of LED_NEEDS[def.id] ?? []) {
    const led = add("led", { colour: need.colour ?? "red" }), res = add("resistor", { ohms: 220 });
    wire(`uno:${take(free.digital)}`, `${res}:a`);
    wire(`${res}:b`, `${led}:anode`);
    wire(`${led}:cathode`, "uno:GND_T");
  }
  return { version: 1, name: def.title, parts, wires, code: "" };
}
