// Reference projects for Maker Studio (Arduino Uno, real compiled code). Pin orders, supply ranges
// and timings follow the module datasheets: HC-SR04 (5 V, 10 µs trigger, 58 µs/cm), DHT11
// (3–5.5 V, 0–50 °C ±2 °C, 1 Hz max), HD44780 LCD on a PCF8574 I²C backpack at 0x27 (5 V),
// SG90 servo (4.8–6 V, 50 Hz, 0.5–2.4 ms, up to ~650 mA stalled), 5 V active-LOW relay module.
import { buildNets, type Nets, type StudioDoc } from "@/lib/studio/circuit";
import type { LedColour } from "@/lib/studio/parts";
import type { Check } from "@/lib/studio/challenges";
import { codeUses, pinNumber, serialValues, type ExperimentDef, type Resolved } from "@/lib/studio/experiments/framework";
import type { Fault } from "@/lib/studio/experiments/led-d8";

const lit = (b?: number) => (b ?? 0) > 0.4;
async function sampleFor<T>(h: Parameters<ExperimentDef["assess"]>[0], ms: number, read: () => T) {
  const out: T[] = [];
  const t0 = h.now();
  while (h.now() - t0 < ms) { out.push(read()); await h.wait(25); }
  return out;
}
const wiringCheck = (r: Resolved): Check => ({ label: "Wiring matches the datasheet pinout", passed: r.ok, detail: r.ok ? undefined : (r.faults[0]?.explain.beginner ?? r.reqs.find((x) => !x.ok)?.detail) });
const SAFETY_USB = "Wire with the USB cable unplugged; check every connection against the table before powering.";
const SIM_LIMITS = "Your compiled sketch runs on an emulated ATmega328P; sensors return the values you set with their sliders and are otherwise ideal (no noise, no mounting effects).";

/** For an LED on the breadboard: the digital pin that drives it through a resistor to GND (correct polarity), if any. */
export function ledDrive(doc: StudioDoc, nets: Nets, ledId: string): { pin: string | null; ok: boolean; reversed: boolean } {
  const la = nets.of(`${ledId}:anode`), lk = nets.of(`${ledId}:cathode`);
  const gnd = (n: string) => Boolean(nets.info.get(n)?.gnd);
  const pinOf = (n: string) => nets.info.get(n)?.pins.find((p) => /^D\d+$/.test(p)) ?? null;
  for (const r of doc.parts.filter((p) => p.type === "resistor")) {
    const ra = nets.of(`${r.id}:a`), rb = nets.of(`${r.id}:b`);
    if (ra === rb) continue;
    const other = (n: string) => (n === ra ? rb : ra);
    if ((ra === la || rb === la) && gnd(lk) && pinOf(other(la))) return { pin: pinOf(other(la)), ok: true, reversed: false };
    if ((ra === lk || rb === lk) && pinOf(la) && gnd(other(lk))) return { pin: pinOf(la), ok: true, reversed: false };
    if ((ra === lk || rb === lk) && gnd(la) && pinOf(other(lk))) return { pin: pinOf(other(lk)), ok: false, reversed: true };
  }
  return { pin: null, ok: false, reversed: false };
}

// ───────────────────────── 1. HC-SR04 distance ─────────────────────────

const ultrasonicReqs = [
  { id: "us-vcc", part: "ultrasonic", pin: "vcc", to: "5V", label: "HC-SR04 VCC to 5V" },
  { id: "us-gnd", part: "ultrasonic", pin: "gnd", to: "GND", label: "GND to GND" },
  { id: "trig", part: "ultrasonic", pin: "trig", to: "digital", label: "TRIG to a digital pin" },
  { id: "echo", part: "ultrasonic", pin: "echo", to: "digital", label: "ECHO to another digital pin" },
] as const;
const usCode = (pins: Record<string, string>, extra = "") => `const int TRIG_PIN = ${pinNumber(pins.trig ?? "D9")};
const int ECHO_PIN = ${pinNumber(pins.echo ?? "D10")};
${extra}
// One measurement: a 10 µs pulse on TRIG, then time how long ECHO stays HIGH.
float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);   // 30 ms timeout ≈ 5 m
  return us / 58.0;                                      // sound: 58 µs per cm, there and back
}
`;

export const HCSR04: ExperimentDef = {
  id: "hcsr04-distance", title: "Measure distance with an HC-SR04", level: "Beginner", platform: "Arduino Uno · your code runs",
  summary: "Wire the ultrasonic sensor, time its echo with pulseIn() and print the distance to the Serial monitor.",
  brief: "Wire an HC-SR04 to the Uno and program it to print the distance in centimetres to the Serial monitor (\"distance:123\") several times a second.",
  parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04 distance sensor" }],
  reqs: [...ultrasonicReqs],
  code: (pins) => `${usCode(pins)}
void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
}

void loop() {
  float cm = readDistanceCm();
  Serial.print("distance:");
  Serial.println(cm);
  delay(200);   // the sensor needs ≥ 60 ms between pings
}
`,
  codeOk: (code, pins) => /pulseIn\s*\(/.test(code) && Boolean(pins.trig && pins.echo && codeUses(code, pins.trig) && codeUses(code, pins.echo)),
  working: (c) => {
    const v = serialValues(c.obs.serial, "distance");
    const d = Number(c.doc.parts.find((p) => p.type === "ultrasonic")?.props.distance ?? 60);
    return v.length >= 2 && Math.abs(v[v.length - 1] - d) <= Math.max(2, d * 0.03);
  },
  interact: { id: "follow", title: "Move the target and watch the reading follow", instruction: "Drag the HC-SR04 distance slider to a very different value. The step completes when the printed distance matches the new setting.", done: (c) => {
    const v = serialValues(c.obs.serial, "distance");
    const settings = [...new Set(c.obs.samples.map((s) => Object.entries(s.inputs).find(([k]) => k.endsWith(".distance"))?.[1]).filter((x): x is number => typeof x === "number"))];
    return settings.length >= 2 && settings.filter((d) => v.some((x) => Math.abs(x - d) <= Math.max(2, d * 0.03))).length >= 2;
  } },
  facts: (c) => { const v = serialValues(c.obs.serial, "distance"); const d = c.doc.parts.find((p) => p.type === "ultrasonic")?.props.distance; return [{ label: "Target distance (slider)", value: d !== undefined ? `${d} cm` : "—" }, { label: "Last reading", value: v.length ? `${v[v.length - 1].toFixed(1)} cm` : "—", note: v.length ? `echo ≈ ${Math.round(v[v.length - 1] * 58)} µs` : undefined }]; },
  concepts: [
    { title: "How the HC-SR04 measures distance", explain: { beginner: "It sends a short burst of ultrasound and listens for the echo. The longer the echo takes, the further away the object is.", advanced: "A ≥10 µs TRIG pulse starts eight 40 kHz cycles; ECHO goes HIGH for the round-trip time. d = t × v / 2 with v ≈ 343 m/s at 20 °C, i.e. ≈ 58 µs per cm. Range 2–400 cm, ~15° cone." } },
    { title: "pulseIn() and timeouts", explain: { beginner: "pulseIn() waits for ECHO to go HIGH and measures how long it stays HIGH.", advanced: "pulseIn() blocks; without a timeout a missing echo stalls the loop for 1 s. 30 ms caps it near 5 m. For non-blocking code use input-capture or pin-change interrupts." } },
    { title: "Speed of sound and temperature", explain: { beginner: "Sound travels a bit faster in warm air, so readings drift slightly with temperature.", advanced: "v ≈ 331.3 + 0.606·T m/s. Between 10 °C and 35 °C that is a ~4 % change; compensate with a temperature sensor for precise work." } },
  ],
  guide: {
    title: "HC-SR04 distance sensor: real-hardware build guide", objective: "Measure distance with an HC-SR04 on an Arduino Uno and print it to the Serial Monitor.",
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable" }, { qty: 1, item: "HC-SR04 ultrasonic module (5 V)" }, { qty: 4, item: "Female-to-male jumper wires" }],
    wiring: [{ from: "HC-SR04 VCC", to: "Uno 5V", via: "red jumper" }, { from: "HC-SR04 TRIG", to: "Uno D9", via: "jumper" }, { from: "HC-SR04 ECHO", to: "Uno D10", via: "jumper" }, { from: "HC-SR04 GND", to: "Uno GND", via: "black jumper" }],
    electrical: ["Supply 5 V, ~15 mA.", "ECHO is a 5 V signal: fine for the 5 V Uno, but needs a divider (1 k / 2 k) for 3.3 V boards such as the ESP32."],
    firmware: "", steps: ["Unplug USB.", "Connect the four wires exactly as in the table.", "Upload the sketch, open the Serial Monitor at 9600 baud.", "Point the sensor at a flat object and move it."],
    safety: [SAFETY_USB, "Do not connect the module to 12 V; it is a 5 V part."],
    testing: ["A book 20 cm away should read 19–21 cm.", "Readings should change smoothly as you move the object."],
    mistakes: ["TRIG and ECHO swapped: always 0 cm (timeout).", "Soft or angled targets absorb or deflect sound: erratic readings.", "Pinging faster than every 60 ms: echoes from the previous ping."],
    troubleshooting: [{ symptom: "Always 0", check: "TRIG/ECHO pins in the sketch match the wiring; GND connected; target within 2–400 cm." }, { symptom: "Jumps around", check: "Hard, flat target; average several readings; keep the sensor still." }],
    limitations: [SIM_LIMITS, "The simulated echo is exact; real modules have a ~3 mm resolution and occasional spurious readings."],
  },
  async assess(h, r) {
    const checks: Check[] = [wiringCheck(r)];
    const id = r.parts.ultrasonic?.[0]?.id;
    if (!id) return checks;
    let good = 0;
    for (const d of [25, 150]) {
      h.setProp(id, "distance", d);
      await h.wait(700);
      const v = serialValues(h.serial(), "distance");
      if (v.length && Math.abs(v[v.length - 1] - d) <= Math.max(2, d * 0.03)) good++;
    }
    checks.push({ label: "Prints the correct distance at 25 cm and 150 cm", passed: good === 2, detail: `${good} of 2 settings read correctly from the Serial output.` });
    return checks;
  },
};

// ───────────────────────── 2. DHT11 + LCD ─────────────────────────

export const DHT_LCD: ExperimentDef = {
  id: "dht11-lcd", title: "Thermometer: DHT11 on a 16×2 LCD", level: "Intermediate", platform: "Arduino Uno · your code runs",
  summary: "Read temperature and humidity from a DHT11 and show them on an I²C character LCD.",
  brief: "Show the DHT11's temperature and humidity on the 16×2 I²C LCD, updating at least every 2 seconds.",
  parts: [{ type: "dht22", qty: 1, label: "a DHT11 sensor (DHT module set to DHT11)" }, { type: "lcd1602", qty: 1, label: "a 16×2 I²C LCD" }],
  reqs: [
    { id: "dht-vcc", part: "dht22", pin: "vcc", to: "5V", label: "DHT11 + to 5V" },
    { id: "dht-gnd", part: "dht22", pin: "gnd", to: "GND", label: "− to GND" },
    { id: "dht", part: "dht22", pin: "data", to: "digital", label: "OUT to a digital pin" },
    { id: "lcd-gnd", part: "lcd1602", pin: "gnd", to: "GND", label: "LCD GND to GND" },
    { id: "lcd-vcc", part: "lcd1602", pin: "vcc", to: "5V", label: "VCC to 5V" },
    { id: "sda", part: "lcd1602", pin: "sda", to: "A4", label: "SDA to A4" },
    { id: "scl", part: "lcd1602", pin: "scl", to: "A5", label: "SCL to A5" },
  ],
  extraFaults: (doc) => {
    const dht = doc.parts.find((p) => p.type === "dht22");
    return dht && dht.props.model !== "DHT11" ? [{ id: "dht-model", title: "Sensor set to DHT22", explain: { beginner: "This project uses a DHT11. Select the sensor and set its model to DHT11 in the Inspector (the two use different data formats).", advanced: "DHT11 sends integer bytes (resolution 1 °C / 1 %RH); DHT22 sends 16-bit values ×10. Decoding one as the other gives wrong readings." } }] : [];
  },
  code: (pins) => `#include <DHT.h>
#include <LiquidCrystal_I2C.h>

const int DHT_PIN = ${pinNumber(pins.dht ?? "D2")};
DHT dht(DHT_PIN, DHT11);
LiquidCrystal_I2C lcd(0x27, 16, 2);   // PCF8574 backpack at address 0x27

void setup() {
  dht.begin();
  lcd.init();
  lcd.backlight();
  lcd.print("Starting...");
}

void loop() {
  delay(2000);                        // the DHT11 can be read at most once a second
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  lcd.setCursor(0, 0);
  if (isnan(t) || isnan(h)) { lcd.print("Sensor error    "); return; }
  lcd.print("Temp: "); lcd.print(t, 0); lcd.print(" C     ");
  lcd.setCursor(0, 1);
  lcd.print("Hum:  "); lcd.print(h, 0); lcd.print(" %     ");
}
`,
  codeOk: (code, pins) => /LiquidCrystal_I2C/.test(code) && /DHT11/.test(code) && Boolean(pins.dht && codeUses(code, pins.dht)),
  working: (c) => {
    const lcd = c.doc.parts.find((p) => p.type === "lcd1602"), dht = c.doc.parts.find((p) => p.type === "dht22");
    const text = c.obs.samples.at(-1)?.outputs[lcd?.id ?? ""]?.text ?? "";
    return Boolean(dht && text.includes(String(Math.round(Number(dht.props.celsius ?? 24)))));
  },
  interact: { id: "follow", title: "Warm it up and watch the display", instruction: "Move the DHT11's temperature slider. The step completes when the LCD shows the new temperature.", done: (c) => {
    const lcd = c.doc.parts.find((p) => p.type === "lcd1602")?.id ?? "", dht = c.doc.parts.find((p) => p.type === "dht22")?.id ?? "";
    const shown = new Set(c.obs.samples.map((s) => { const t = Number(s.inputs[`${dht}.celsius`] ?? 24); return (s.outputs[lcd]?.text ?? "").includes(String(Math.round(t))) ? Math.round(t) : null; }).filter((x) => x !== null));
    return shown.size >= 2;
  } },
  facts: (c) => { const dht = c.doc.parts.find((p) => p.type === "dht22"); const lcd = c.doc.parts.find((p) => p.type === "lcd1602"); return [{ label: "Sensor setting", value: dht ? `${dht.props.celsius ?? 24} °C, ${dht.props.humidity ?? 55} %RH (${dht.props.model ?? "DHT22"})` : "—" }, { label: "LCD shows", value: (c.obs.samples.at(-1)?.outputs[lcd?.id ?? ""]?.text ?? "—").replace("\n", " | ") }]; },
  concepts: [
    { title: "One-wire DHT protocol", explain: { beginner: "The DHT11 sends its readings as a burst of pulses on one wire; the library decodes them.", advanced: "The host pulls DATA low ≥18 ms; the sensor replies with 40 bits (RH int, RH dec, T int, T dec, checksum) where a 26–28 µs HIGH is 0 and ~70 µs is 1. A 10 kΩ pull-up holds the idle line HIGH." } },
    { title: "I²C: two wires, many devices", explain: { beginner: "SDA carries data and SCL the clock. On the Uno they are A4 and A5. The LCD has an address (0x27) so the Arduino knows who it is talking to.", advanced: "Open-drain bus with pull-ups (on the backpack, ~4.7 kΩ); 100 kHz standard mode. The PCF8574 expander drives the HD44780 in 4-bit mode: each character is several I²C writes." } },
    { title: "Sensor accuracy", explain: { beginner: "The DHT11 is a cheap sensor: about ±2 °C and ±5 % humidity.", advanced: "DHT11: 0–50 °C ±2 °C, 20–90 %RH ±5 %, 1 Hz max. For better accuracy use a DHT22/AM2302 (±0.5 °C) or an SHT3x on I²C." } },
  ],
  guide: {
    title: "DHT11 thermometer with an I²C LCD: build guide", objective: "Display temperature and humidity from a DHT11 on a 16×2 LCD driven over I²C.",
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable" }, { qty: 1, item: "DHT11 module (3-pin, with pull-up)" }, { qty: 1, item: "16×2 LCD with PCF8574 I²C backpack (address 0x27 or 0x3F)" }, { qty: 7, item: "Jumper wires" }],
    wiring: [{ from: "DHT11 +", to: "Uno 5V", via: "red" }, { from: "DHT11 OUT", to: "Uno D2", via: "jumper" }, { from: "DHT11 −", to: "Uno GND", via: "black" }, { from: "LCD GND", to: "Uno GND", via: "black" }, { from: "LCD VCC", to: "Uno 5V", via: "red" }, { from: "LCD SDA", to: "Uno A4", via: "jumper" }, { from: "LCD SCL", to: "Uno A5", via: "jumper" }],
    electrical: ["Total 5 V load ≈ 25 mA (LCD backlight ≈ 20 mA).", "I²C pull-ups are on the backpack."],
    firmware: "", steps: ["Install the 'DHT sensor library' and 'LiquidCrystal I2C' libraries in the Arduino IDE.", "Wire as in the table with USB unplugged.", "Upload; if the screen is blank, turn the contrast trimmer on the backpack.", "If nothing appears, run an I²C scanner sketch: your backpack may be at 0x3F."],
    safety: [SAFETY_USB],
    testing: ["Room temperature should read about right (±2 °C).", "Breathe on the sensor: humidity rises within a few seconds."],
    mistakes: ["SDA/SCL swapped: blank screen.", "Wrong I²C address in the sketch.", "Contrast trimmer turned fully: blocks or nothing."],
    troubleshooting: [{ symptom: "Sensor error", check: "DHT OUT on the pin in the sketch; library set to DHT11, not DHT22." }, { symptom: "Backlight on, no text", check: "Contrast trimmer; I²C address (scan it)." }],
    limitations: [SIM_LIMITS, "The simulated LCD has fixed contrast and address 0x27."],
  },
  async assess(h, r) {
    const checks: Check[] = [wiringCheck(r)];
    const dht = r.parts.dht22?.[0]?.id, lcd = r.parts.lcd1602?.[0]?.id;
    if (!dht || !lcd) return checks;
    let ok = 0;
    for (const t of [18, 33]) {
      h.setProp(dht, "celsius", t);
      await h.wait(4500);
      const lines = (h.view(lcd).lines ?? []).join(" ");
      if (lines.includes(String(t))) ok++;
    }
    checks.push({ label: "The LCD follows the temperature (18 °C and 33 °C)", passed: ok === 2, detail: `${ok} of 2 temperatures appeared on the LCD.` });
    return checks;
  },
};

// ───────────────────────── 3. Servo with its own supply ─────────────────────────

export const SERVO: ExperimentDef = {
  id: "servo-sweep", title: "Servo sweep with an external supply", level: "Intermediate", platform: "Arduino Uno · your code runs",
  summary: "Drive an SG90 servo through 0–180° from a 4×AA battery pack, with a common ground to the Uno.",
  brief: "Make the servo sweep 0° → 180° and back, powered from the battery pack (not the Uno's 5V), with a common ground.",
  parts: [{ type: "servo", qty: 1, label: "an SG90 micro servo" }, { type: "battery", qty: 1, label: "a battery pack (set to 6 V = 4×AA)" }],
  reqs: [
    { id: "sv-gnd", part: "servo", pin: "gnd", to: "GND", label: "Servo GND (brown) to Uno GND" },
    { id: "sv-vcc", part: "servo", pin: "vcc", to: "battery+", label: "V+ (red) to the battery pack +" },
    { id: "servo", part: "servo", pin: "signal", to: "digital", label: "SIG (orange) to a digital pin" },
    { id: "bat-gnd", part: "battery", pin: "minus", to: "battery-gnd", label: "Battery − to Uno GND (common ground)" },
  ],
  extraFaults: (doc, nets) => {
    const out: Fault[] = [];
    const bat = doc.parts.find((p) => p.type === "battery"), sv = doc.parts.find((p) => p.type === "servo");
    const volts = Number(bat?.props.volts ?? 6);
    if (bat && (volts > 6 || volts < 4.5)) out.push({ id: "servo-volts", title: `Battery set to ${volts} V`, explain: { beginner: "The SG90 is rated 4.8–6 V. Use 4×AA (6 V) or 4×NiMH (4.8 V).", advanced: `At ${volts} V the servo is outside its 4.8–6 V rating: ${volts > 6 ? "the motor and driver overheat and gears strip" : "torque collapses and the control IC may reset"}.` } });
    if (sv && nets.info.get(nets.of(`${sv.id}:vcc`))?.v5) out.push({ id: "servo-usb", title: "Servo powered from the Uno's 5V", explain: { beginner: "It may work for a tiny servo, but a stalled servo pulls up to 650 mA and can reset the Arduino. Use the battery pack for V+.", advanced: "USB supplies 500 mA total; servo current spikes (~650 mA stall) sag the 5 V rail below the ATmega's brown-out threshold (2.7 V BOD is not reached, but the 5 V regulator drops and USB may disconnect). Separate supplies with a shared ground isolate the logic from motor noise." } });
    return out;
  },
  code: (pins) => `#include <Servo.h>

const int SERVO_PIN = ${pinNumber(pins.servo ?? "D9")};
Servo servo;

void setup() {
  Serial.begin(9600);
  servo.attach(SERVO_PIN);      // 50 Hz pulses, 0.544–2.4 ms for 0–180°
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 45) {
    servo.write(angle);
    Serial.print("angle:"); Serial.println(angle);
    delay(600);                 // give it time to get there (≈0.1 s per 60° unloaded)
  }
  for (int angle = 180; angle >= 0; angle -= 45) {
    servo.write(angle);
    Serial.print("angle:"); Serial.println(angle);
    delay(600);
  }
}
`,
  codeOk: (code, pins) => /#include\s*<Servo\.h>/.test(code) && /\.attach\s*\(/.test(code) && Boolean(pins.servo && codeUses(code, pins.servo)),
  working: (c) => {
    const id = c.doc.parts.find((p) => p.type === "servo")?.id ?? "";
    const angles = c.obs.samples.map((s) => s.outputs[id]?.angle).filter((a): a is number => typeof a === "number");
    return angles.some((a) => a <= 10) && angles.some((a) => a >= 170);
  },
  facts: (c) => { const id = c.doc.parts.find((p) => p.type === "servo")?.id ?? ""; const a = c.obs.samples.at(-1)?.outputs[id]?.angle; const bat = c.doc.parts.find((p) => p.type === "battery"); return [{ label: "Servo angle (simulated)", value: a !== undefined ? `${a}°` : "—" }, { label: "Servo supply", value: bat ? `${bat.props.volts ?? 6} V battery pack` : "—" }]; },
  concepts: [
    { title: "How a hobby servo is controlled", explain: { beginner: "The servo reads the length of a pulse sent 50 times a second: about 0.5 ms means 0°, 2.4 ms means 180°.", advanced: "Pulse-width position command at 50 Hz (20 ms frame); the servo's internal P-controller drives the motor until its potentiometer feedback matches. The Servo library uses Timer1 (so analogWrite on D9/D10 stops working)." } },
    { title: "Why a separate supply and a common ground", explain: { beginner: "Motors need more current than the Arduino can give. Power the servo from its own battery, and join the grounds so the signal has the same reference.", advanced: "Motor inrush and brush noise couple into the logic supply via shared impedance. Separate supplies decouple them; the common ground is required because the control pulse is measured relative to GND." } },
  ],
  guide: {
    title: "Servo with an external supply: build guide", objective: "Sweep an SG90 servo from an Arduino Uno with the servo powered by its own 4×AA pack.",
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable" }, { qty: 1, item: "SG90 micro servo" }, { qty: 1, item: "4×AA battery holder with switch (6 V) + 4 AA cells" }, { qty: 4, item: "Jumper wires" }],
    wiring: [{ from: "Servo brown (GND)", to: "Battery − AND Uno GND", via: "black, joined on the breadboard − rail" }, { from: "Servo red (V+)", to: "Battery +", via: "red" }, { from: "Servo orange (SIG)", to: "Uno D9", via: "jumper" }],
    electrical: ["Servo: 4.8–6 V, ~100–250 mA moving, up to ~650 mA stalled.", "Battery − must connect to Uno GND; never connect battery + to the Uno's 5V pin."],
    firmware: "", steps: ["Unplug USB and switch the battery pack off.", "Make the common ground first (battery − to Uno GND).", "Connect servo V+ to battery +, SIG to D9.", "Upload, then switch the battery pack on."],
    safety: [SAFETY_USB, "Keep fingers clear of the horn while it moves.", "Never connect the battery pack + to the Uno's 5V or 3.3V pins."],
    testing: ["The horn steps 0°, 45°, 90°, 135°, 180° and back.", "Serial Monitor shows the commanded angles."],
    mistakes: ["No common ground: the servo twitches or ignores commands.", "Powering from the Uno's 5V: the board resets when the servo stalls.", "9 V battery: exceeds the servo's rating."],
    troubleshooting: [{ symptom: "Jitters", check: "Common ground; fresh batteries; add 100 µF across the servo supply." }, { symptom: "Doesn't reach 0° or 180°", check: "Some servos need writeMicroseconds(500–2500); don't force the end-stops." }],
    limitations: [SIM_LIMITS, "The simulated servo moves instantly to the commanded angle and has no load or stall current."],
  },
  async assess(h, r) {
    const checks: Check[] = [wiringCheck(r)];
    const id = r.parts.servo?.[0]?.id;
    if (!id) return checks;
    const angles = await sampleFor(h, 6000, () => h.view(id).angle ?? 90);
    checks.push({ label: "The servo sweeps to 0° and to 180°", passed: angles.some((a) => a <= 10) && angles.some((a) => a >= 170), detail: `Angles seen: ${Math.min(...angles)}°–${Math.max(...angles)}°.` });
    return checks;
  },
};

// ───────────────────────── 4. Light-controlled relay (low-voltage load) ─────────────────────────

export const RELAY: ExperimentDef = {
  id: "light-relay", title: "Dark-activated relay (low-voltage load)", level: "Intermediate", platform: "Arduino Uno · your code runs",
  summary: "A light sensor switches a 5 V relay module when it gets dark. The relay's contacts switch a separate 12 V DC lamp, never mains.",
  brief: "When the light sensor reads dark, energise the relay; when it is bright, release it. (The relay module is active-LOW.)",
  parts: [{ type: "light-sensor", qty: 1, label: "a light-sensor (LDR) module" }, { type: "relay", qty: 1, label: "a 5 V relay module" }],
  reqs: [
    { id: "ls-vcc", part: "light-sensor", pin: "vcc", to: "5V", label: "Light sensor VCC to 5V" },
    { id: "ls-gnd", part: "light-sensor", pin: "gnd", to: "GND", label: "GND to GND" },
    { id: "light", part: "light-sensor", pin: "ao", to: "analog", label: "AO to an analogue pin" },
    { id: "rl-vcc", part: "relay", pin: "vcc", to: "5V", label: "Relay VCC to 5V" },
    { id: "rl-gnd", part: "relay", pin: "gnd", to: "GND", label: "GND to GND" },
    { id: "relay", part: "relay", pin: "in", to: "digital", label: "IN to a digital pin" },
  ],
  code: (pins) => `const int LIGHT_PIN = ${pins.light ?? "A0"};
const int RELAY_PIN = ${pinNumber(pins.relay ?? "D7")};
const int DARK = 350;      // below this reading counts as dark
const int BRIGHT = 450;    // above this counts as bright (hysteresis stops chattering)
bool on = false;

void setup() {
  Serial.begin(9600);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, HIGH);   // this module is active-LOW: HIGH = released
}

void loop() {
  int light = analogRead(LIGHT_PIN);
  if (!on && light < DARK) on = true;
  if (on && light > BRIGHT) on = false;
  digitalWrite(RELAY_PIN, on ? LOW : HIGH);
  Serial.print("light:"); Serial.println(light);
  delay(100);
}
`,
  codeOk: (code, pins) => /analogRead\s*\(/.test(code) && Boolean(pins.light && pins.relay && codeUses(code, pins.light) && codeUses(code, pins.relay)),
  working: (c) => {
    const ls = c.doc.parts.find((p) => p.type === "light-sensor")?.id ?? "", rl = c.doc.parts.find((p) => p.type === "relay")?.id ?? "";
    const pts = c.obs.samples.map((s) => ({ light: Number(s.inputs[`${ls}.light`] ?? 0.6), on: s.outputs[rl]?.on }));
    return pts.some((p) => p.light < 0.25 && p.on === true) && pts.some((p) => p.light > 0.6 && p.on === false);
  },
  interact: undefined,
  facts: (c) => { const ls = c.doc.parts.find((p) => p.type === "light-sensor"); const rl = c.doc.parts.find((p) => p.type === "relay"); return [{ label: "Light (slider)", value: ls ? `${Math.round(Number(ls.props.light ?? 0.6) * 100)} %` : "—" }, { label: "Relay", value: rl ? (c.obs.samples.at(-1)?.outputs[rl.id]?.on ? "energised (click)" : "released") : "—" }]; },
  concepts: [
    { title: "What a relay does", explain: { beginner: "A relay is a switch worked by an electromagnet. A small signal from the Arduino switches a separate circuit that can carry much more current.", advanced: "The module's transistor drives the ~70 mA coil (the Uno pin only supplies the opto/transistor input, a few mA); a flyback diode absorbs the coil's turn-off spike. Contacts: COM, NO, NC, rated 10 A 30 V DC / 250 V AC." } },
    { title: "Hysteresis", explain: { beginner: "Using two thresholds (dark below 350, bright above 450) stops the relay clicking on and off when the light is right at the edge.", advanced: "A Schmitt-trigger style dead band larger than the sensor noise prevents contact chatter, which wears relay contacts and causes EMI." } },
    { title: "Safe loads only", explain: { beginner: "In this course the relay switches a low-voltage lamp (12 V DC). Switching mains (230 V) is dangerous and must only be done by a qualified electrician with an enclosed, certified device.", advanced: "Breadboards and dupont leads are not rated for mains clearance or creepage; exposed relay-module tracks are live. Use a certified enclosure, fusing and earthing per the wiring regulations, or a pre-built certified smart relay." } },
  ],
  guide: {
    title: "Dark-activated relay with a 12 V lamp: build guide", objective: "Switch a 12 V DC lamp with a relay module when a light sensor reports darkness.",
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable" }, { qty: 1, item: "LDR light-sensor module (AO output)" }, { qty: 1, item: "1-channel 5 V relay module (active-LOW)" }, { qty: 1, item: "12 V DC lamp (≤ 5 W) or LED strip" }, { qty: 1, item: "12 V DC adapter, 1 A" }, { qty: 8, item: "Jumper wires + 2 screw-terminal wires" }],
    wiring: [{ from: "Sensor VCC / GND", to: "Uno 5V / GND", via: "red / black" }, { from: "Sensor AO", to: "Uno A0", via: "jumper" }, { from: "Relay VCC / GND", to: "Uno 5V / GND", via: "red / black" }, { from: "Relay IN", to: "Uno D7", via: "jumper" }, { from: "12 V adapter +", to: "Relay COM", via: "screw terminal" }, { from: "Relay NO", to: "Lamp +", via: "screw terminal" }, { from: "Lamp −", to: "12 V adapter −", via: "—" }],
    electrical: ["Relay coil ~70 mA from 5 V.", "Lamp circuit: 12 V DC, ≤ 0.4 A, completely separate from the Arduino except through the relay contacts."],
    firmware: "", steps: ["Build and test the sensor and relay with no lamp connected (listen for the click).", "Then wire the 12 V lamp circuit through COM/NO.", "Cover the sensor: the lamp turns on; uncover it: off."],
    safety: [SAFETY_USB, "Low voltage only: never connect mains (230 V) to a breadboard project or an unenclosed relay module.", "Fit the lamp circuit only after the logic side works."],
    testing: ["Cover the sensor with your hand: relay clicks on.", "Shine a torch: relay releases.", "Near the threshold it must not chatter."],
    mistakes: ["Forgetting the module is active-LOW: the lamp is on in daylight.", "Using NC instead of NO: inverted behaviour.", "One threshold only: relay chatters at dusk."],
    troubleshooting: [{ symptom: "Relay never clicks", check: "VCC/GND to the module; IN pin matches the sketch; jumper on JD-VCC (if fitted) in place." }, { symptom: "Chatters", check: "Widen the hysteresis gap; average the light reading." }],
    limitations: [SIM_LIMITS, "The relay's contacts and the 12 V lamp circuit are not simulated: only the coil switching is."],
  },
  async assess(h, r) {
    const checks: Check[] = [wiringCheck(r)];
    const ls = r.parts["light-sensor"]?.[0]?.id, rl = r.parts.relay?.[0]?.id;
    if (!ls || !rl) return checks;
    h.setProp(ls, "light", 0.1); await h.wait(600);
    const dark = h.view(rl).direction === 1;
    h.setProp(ls, "light", 0.9); await h.wait(600);
    const bright = h.view(rl).direction !== 1;
    checks.push({ label: "Relay on in the dark, off in bright light", passed: dark && bright, detail: `Dark: ${dark ? "on" : "off"}; bright: ${bright ? "off" : "on"}.` });
    return checks;
  },
};

// ───────────────────────── 5. Water-tank level monitor ─────────────────────────

const TANK_DEPTH = 100; // cm from the sensor to the empty tank's floor
export const WATER_TANK: ExperimentDef = {
  id: "water-tank", title: "Smart water-tank level monitor", level: "Advanced", platform: "Arduino Uno · your code runs",
  summary: "An HC-SR04 above a 100 cm tank measures the water level. Green LED: level OK. Red LED and buzzer: low water (below 20 %).",
  brief: "Sensor 100 cm above the tank floor. Level % = (100 − distance) / 100. Green LED on at ≥ 20 %; below 20 % turn the red LED and the active buzzer on and the green LED off. Print the level to Serial.",
  parts: [{ type: "ultrasonic", qty: 1, label: "an HC-SR04" }, { type: "led", qty: 2, label: "two LEDs (one green, one red)" }, { type: "resistor", qty: 2, label: "two 220 Ω resistors" }, { type: "active-buzzer", qty: 1, label: "an active buzzer" }, { type: "breadboard", qty: 1, label: "a breadboard" }],
  reqs: [
    ...ultrasonicReqs,
    { id: "bz", part: "active-buzzer", pin: "plus", to: "digital", label: "Buzzer + to a digital pin" },
    { id: "bz-gnd", part: "active-buzzer", pin: "minus", to: "GND", label: "Buzzer − to GND" },
  ],
  extraFaults: (doc, nets) => {
    const out: Fault[] = [];
    const leds = doc.parts.filter((p) => p.type === "led");
    const drives = leds.map((l) => ({ l, d: ledDrive(doc, nets, l.id) }));
    for (const { l, d } of drives) if (d.reversed) out.push({ id: `rev-${l.id}`, title: "An LED is in backwards", partId: l.id, explain: { beginner: "Long leg (+) towards the resistor and pin, short leg (−) to GND.", advanced: "Reverse-biased LED: no current." } });
    const colours = drives.filter((x) => x.d.ok).map((x) => (x.l.props.colour as LedColour) ?? "red");
    if (!colours.includes("green") || !colours.includes("red")) out.push({ id: "tank-leds", title: "Need a green and a red LED, each pin → resistor → LED → GND", explain: { beginner: "Wire two LED circuits like the D8 experiment: one green (level OK) and one red (low). Set an LED's colour in the Inspector.", advanced: "Each indicator needs its own pin and current-limiting resistor; sharing a resistor between two LEDs makes their brightness depend on each other." } });
    return out;
  },
  code: (pins) => {
    void pins;
    return "";
  },
  codeOk: (code, pins) => /pulseIn\s*\(/.test(code) && Boolean(pins.trig && pins.echo && pins.bz && [pins.trig, pins.echo, pins.bz].every((p) => codeUses(code, p))),
  working: (c) => {
    const us = c.doc.parts.find((p) => p.type === "ultrasonic")?.id ?? "";
    const nets = buildNets(c.doc);
    const leds = c.doc.parts.filter((p) => p.type === "led").map((l) => ({ id: l.id, colour: l.props.colour ?? "red", d: ledDrive(c.doc, nets, l.id) })).filter((x) => x.d.ok);
    const green = leds.find((x) => x.colour === "green")?.id ?? "", red = leds.find((x) => x.colour === "red")?.id ?? "";
    const bz = c.doc.parts.find((p) => p.type === "active-buzzer")?.id ?? "";
    const pts = c.obs.samples.map((s) => ({ d: Number(s.inputs[`${us}.distance`] ?? 60), g: s.outputs[green]?.lit, r: s.outputs[red]?.lit, b: s.outputs[bz]?.lit }));
    return pts.some((p) => p.d < 60 && p.g && !p.r && !p.b) && pts.some((p) => p.d > 85 && !p.g && p.r && p.b);
  },
  facts: (c) => { const us = c.doc.parts.find((p) => p.type === "ultrasonic"); const d = Number(us?.props.distance ?? 60); const v = serialValues(c.obs.serial, "level"); return [{ label: "Water level (from the slider)", value: us ? `${Math.max(0, Math.min(100, TANK_DEPTH - d))} %` : "—", note: us ? `sensor to water: ${d} cm` : undefined }, { label: "Level printed by your sketch", value: v.length ? `${v[v.length - 1]} %` : "—" }]; },
  concepts: [
    { title: "Measuring level without touching the water", explain: { beginner: "The sensor sits above the tank and measures the distance down to the water. Less distance means more water.", advanced: "level = (H − d) / H where H is the sensor-to-floor distance. Mount the sensor ≥ 20 cm above the full level (its 2 cm minimum range plus the cone), and keep it clear of the tank walls." } },
    { title: "Alarms that people notice", explain: { beginner: "A red light and a buzzer together tell someone to act, even if they are not looking at a screen.", advanced: "Use hysteresis on the alarm threshold (e.g. on below 20 %, off above 25 %) so a rippling surface doesn't toggle the alarm; log levels over time to spot leaks." } },
    { title: "Real tanks in Zambia", explain: { beginner: "This system can warn a household or school before the tank runs dry, giving time to refill.", advanced: "Use a waterproof JSN-SR04T for humid tanks; power from a 12 V solar battery via a buck converter; send alerts by GSM (SIM800L) or an ESP32 over Wi-Fi." } },
  ],
  guide: {
    title: "Smart water-tank level monitor: build guide", objective: "Measure a tank's water level with an ultrasonic sensor and warn with a red LED and buzzer when it drops below 20 %.",
    bom: [{ qty: 1, item: "Arduino Uno R3 + USB cable (or 9 V adapter)" }, { qty: 1, item: "HC-SR04 (JSN-SR04T waterproof version for a real tank)" }, { qty: 1, item: "Green 5 mm LED" }, { qty: 1, item: "Red 5 mm LED" }, { qty: 2, item: "220 Ω resistors" }, { qty: 1, item: "5 V active buzzer" }, { qty: 1, item: "Breadboard and jumper wires" }],
    wiring: [{ from: "HC-SR04 VCC / GND", to: "5V / GND", via: "—" }, { from: "TRIG / ECHO", to: "D9 / D10", via: "—" }, { from: "D5 → 220 Ω → green LED +", to: "LED − to GND", via: "breadboard" }, { from: "D6 → 220 Ω → red LED +", to: "LED − to GND", via: "breadboard" }, { from: "Buzzer +", to: "D7", via: "—" }, { from: "Buzzer −", to: "GND", via: "—" }],
    electrical: ["LEDs ≈ 14 mA each, buzzer ≈ 25 mA: well within the Uno's limits.", "For permanent installation, power from a regulated 9–12 V adapter, not USB."],
    firmware: "", steps: ["Build and test on the bench first (move your hand under the sensor).", "Measure H: the distance from the sensor face to the empty tank floor; put it in the sketch.", "Mount the sensor pointing straight down, centred, away from the inlet."],
    safety: [SAFETY_USB, "Keep all electronics outside the tank and away from splashes; use a sealed enclosure.", "Never run mains cables near the water or the electronics."],
    testing: ["Hand at 30 cm (level 70 %): green only.", "Hand at 90 cm (level 10 %): red LED and buzzer.", "Serial shows the level in %."],
    mistakes: ["Sensor mounted too close to the full level: below its 2 cm minimum range.", "Condensation on the transducers: erratic readings (use the waterproof sensor).", "No hysteresis: the alarm flickers at 20 %."],
    troubleshooting: [{ symptom: "Level stuck at 0 %", check: "Timeout: ECHO pin in the sketch, sensor pointing at the water, range < 400 cm." }, { symptom: "Buzzer silent", check: "Active (not passive) buzzer; + to the pin, − to GND." }],
    limitations: [SIM_LIMITS, "The simulated tank is the distance slider; real water surfaces ripple and the sensor cone can catch the tank walls."],
  },
  async assess(h, r) {
    const checks: Check[] = [wiringCheck(r)];
    const us = r.parts.ultrasonic?.[0]?.id;
    const doc = h.doc, nets = buildNets(doc);
    const leds = doc.parts.filter((p) => p.type === "led").map((l) => ({ id: l.id, colour: l.props.colour ?? "red", d: ledDrive(doc, nets, l.id) })).filter((x) => x.d.ok);
    const green = leds.find((x) => x.colour === "green")?.id, red = leds.find((x) => x.colour === "red")?.id;
    const bz = doc.parts.find((p) => p.type === "active-buzzer")?.id;
    if (!us || !green || !red || !bz) return [...checks, { label: "Indicators respond to the level", passed: false, detail: "Needs the sensor, a green and a red LED circuit, and the buzzer." }];
    h.setProp(us, "distance", 30); await h.wait(900);
    const full = lit(h.view(green).brightness) && !lit(h.view(red).brightness) && !lit(h.view(bz).brightness);
    h.setProp(us, "distance", 92); await h.wait(900);
    const low = !lit(h.view(green).brightness) && lit(h.view(red).brightness) && (lit(h.view(bz).brightness) || (h.view(bz).frequency ?? 0) > 0);
    checks.push({ label: "70 % full: green only", passed: full }, { label: "8 % full: red LED and buzzer, green off", passed: low });
    return checks;
  },
};

/** The water-tank sketch needs the LED pins, which come from the LED circuits rather than a single requirement. */
export function waterTankCode(doc: StudioDoc, pins: Record<string, string>) {
  const nets = buildNets(doc);
  const leds = doc.parts.filter((p) => p.type === "led").map((l) => ({ colour: l.props.colour ?? "red", d: ledDrive(doc, nets, l.id) })).filter((x) => x.d.ok);
  const green = leds.find((x) => x.colour === "green")?.d.pin ?? "D5", red = leds.find((x) => x.colour === "red")?.d.pin ?? "D6";
  return `${usCode(pins, `const int GREEN_LED = ${pinNumber(green)};
const int RED_LED = ${pinNumber(red)};
const int BUZZER = ${pinNumber(pins.bz ?? "D7")};
const float TANK_DEPTH_CM = ${TANK_DEPTH};   // sensor face to the empty tank floor
const int LOW_PERCENT = 20;
`)}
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
  int level = constrain((int)((TANK_DEPTH_CM - cm) * 100 / TANK_DEPTH_CM), 0, 100);
  bool low = level < LOW_PERCENT;
  digitalWrite(GREEN_LED, low ? LOW : HIGH);
  digitalWrite(RED_LED, low ? HIGH : LOW);
  digitalWrite(BUZZER, low ? HIGH : LOW);
  Serial.print("level:"); Serial.println(level);
  delay(250);
}
`;
}

export const PROJECTS: ExperimentDef[] = [HCSR04, DHT_LCD, SERVO, RELAY, WATER_TANK];
export const PROJECT_BY_ID: Record<string, ExperimentDef> = Object.fromEntries(PROJECTS.map((p) => [p.id, p]));
/** Generated sketch for a project and the learner's current wiring. */
export function projectCode(def: ExperimentDef, doc: StudioDoc, pins: Record<string, string>) {
  return def.id === "water-tank" ? waterTankCode(doc, pins) : def.codeDoc ? def.codeDoc(doc, pins) : def.code(pins);
}
