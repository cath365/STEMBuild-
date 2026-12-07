// 3D Hardware Lab boards: geometry for inspection, slots with the net under every hole, guided
// lessons, and a logic-level behaviour model. Dimensions follow the real boards (Uno R3 68.6 × 53.3 mm,
// Raspberry Pi 4-style 85 × 56 mm with the standard 40-pin header).
import { correct, fitted, ledCurrentMa, partAt, type Fitted } from "@/lib/hwlab/assembly";
import { HW_PART_BY_TYPE } from "@/lib/hwlab/parts";
import type { Assembly, BoardDef, FeatureDef, FirmwareView, FunctionResult, HwInputs, LessonStep, NetDef } from "@/lib/hwlab/types";
import { designCheck, maxZsTypeB, measure } from "@/lib/equipment/electrical";

const gpio = (id: string, label: string, logicVolts: number, extra: Partial<NetDef> = {}): NetDef => ({ id, label, gpio: true, logicVolts, ...extra });
const step = (boardId: string, id: string, title: string, instruction: string, slot: string, part: string, types = [part]): LessonStep => ({
  id, title, instruction, slot, part,
  done: (a: Assembly) => correct(BOARD_BY_ID[boardId], a, slot, types),
});
const blink = (t: number, periodMs = 1000) => t % periodMs < periodMs / 2;
const RESISTORS = ["res-220", "res-1k", "res-2k", "res-10k", "link-0"];

/** An LED + series resistor pair: lit, dim, dark or burnt, from the real current. */
function ledFunction(board: BoardDef, a: Assembly, opts: { id: string; label: string; rSlot: string; ledSlot: string; supply: number; on: boolean; driver: string }): FunctionResult {
  const r = fitted(board, a, opts.rSlot, RESISTORS);
  const led = fitted(board, a, opts.ledSlot, ["led-red", "led-green"]);
  const base = { id: opts.id, label: opts.label, slot: opts.ledSlot };
  if (led.status === "missing") return { ...base, state: "not-working", reason: led.reason };
  if (led.status !== "ok") return { ...base, state: led.status === "damage" ? "damaged" : "not-working", reason: led.reason };
  if (r.status === "missing") return { ...base, state: "not-working", reason: `${r.reason} With no resistor there is no path for current, so the LED stays dark.` };
  if (r.status !== "ok") return { ...base, state: "not-working", reason: r.reason };
  const vf = led.part!.type === "led-green" ? 2.2 : 2.0;
  const ohms = r.part!.ohms ?? 0;
  const ma = ledCurrentMa(opts.supply, vf, ohms);
  const colour = led.part!.type === "led-green" ? "#39d353" : "#ff3b30";
  if (ohms === 0) return { ...base, state: "damaged", reason: `A wire link instead of a resistor: about ${Math.round(ma)} mA would flow, far above the LED's 20 mA and the pin's 20–40 mA limit. The LED burns out (and may take the pin with it). Fit a 220 Ω–1 kΩ resistor.`, output: { ledOn: false, ledColour: colour } };
  const note = ma < 1 ? `Only ${ma.toFixed(1)} mA flows through ${ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`}, so the LED is very dim.` : `${ma.toFixed(1)} mA through ${ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`}: a safe, clear glow.`;
  return { ...base, state: ma < 1 ? "warning" : "working", reason: `${opts.driver} ${note}`, output: { ledOn: opts.on, ledColour: colour } };
}

/** A plug-in module: working, missing, wrong way round or damaged, with its reading when it works. */
function moduleFunction(board: BoardDef, a: Assembly, id: string, label: string, slot: string, types: string[], powered: boolean, ok: () => FunctionResult["output"] & { reason: string }): FunctionResult {
  const f: Fitted = fitted(board, a, slot, types);
  if (f.status === "missing") return { id, label, slot, state: "not-working", reason: f.reason };
  if (f.status === "wrong-part") return { id, label, slot, state: "not-working", reason: f.reason };
  if (f.status === "damage") return { id, label, slot, state: "damaged", reason: f.reason };
  if (f.status === "dead") return { id, label, slot, state: "not-working", reason: f.reason };
  if (!powered) return { id, label, slot, state: "no-power", reason: "Fitted correctly, but the board has no power." };
  const { reason, ...output } = ok();
  return { id, label, slot, state: f.status === "warn" ? "warning" : "working", reason: f.status === "warn" ? `${f.reason} ${reason}` : reason, output };
}

// ---------------------------------------------------------------------------------------------
// Arduino Uno + STEMBuild training shield
// ---------------------------------------------------------------------------------------------

const UNO_NETS: NetDef[] = [
  { id: "5V", label: "5V", volts: 5 }, { id: "3V3", label: "3.3V", volts: 3.3 }, { id: "GND", label: "GND", ground: true },
  { id: "VIN", label: "VIN (from DC jack)", volts: 9 }, { id: "USB", label: "USB VBUS", volts: 5 },
  gpio("D13", "D13", 5), gpio("D8", "D8", 5), gpio("D2", "D2", 5), gpio("D4", "D4", 5), gpio("D9", "D9 (PWM)", 5), gpio("D7", "D7", 5), gpio("D6", "D6", 5), gpio("A0", "A0", 5),
  gpio("SDA", "A4 / SDA", 5, { bus: "sda" }), gpio("SCL", "A5 / SCL", 5, { bus: "scl" }),
  gpio("TX", "D1 / TX", 5, { bus: "uart-tx" }), gpio("RX", "D0 / RX", 5, { bus: "uart-rx" }),
  { id: "LED1_A", label: "R1–LED1 junction" }, { id: "BT_STATE", label: "not connected" }, { id: "BT_EN", label: "not connected" },
];

const UNO_DIGITAL = ["SCL", "SDA", "AREF", "GND", "13", "12", "~11", "~10", "~9", "8", "7", "~6", "~5", "4", "~3", "2", "TX 1", "RX 0"];
const UNO_POWER = ["NC", "IOREF", "RESET", "3.3V", "5V", "GND", "GND", "VIN", "", "A0", "A1", "A2", "A3", "A4", "A5"];

const UNO_BASE_FEATURES: FeatureDef[] = [
  { id: "u-mcu", label: "ATmega328P", detail: "The Uno's microcontroller (DIP-28 in a socket): 32 KB flash, 2 KB RAM, 16 MHz.", kind: "chip", x: 12, z: 13, w: 35.6, d: 7.6, h: 3.5 },
  { id: "u-16u2", label: "ATmega16U2", detail: "USB-to-serial chip: turns the USB link into the TX/RX serial lines used for uploading and Serial.print().", kind: "smd", x: -14, z: -9, w: 7, d: 7, h: 1 },
  { id: "u-xtal", label: "16 MHz crystal", detail: "Clock for the ATmega328P.", kind: "crystal", x: -4, z: 10, w: 11, d: 4.5, h: 3.5 },
  { id: "u-usb", label: "USB-B socket", detail: "5 V power (500 mA max from a computer) and the upload / serial link.", kind: "usb-b", x: -28, z: -14, w: 16, d: 12, h: 11, colour: "#c9ced6" },
  { id: "u-dc", label: "DC barrel jack", detail: "7–12 V, 2.1 mm centre positive. Feeds the on-board 5 V regulator.", kind: "dc-jack", x: -27.5, z: 16, w: 14, d: 9, h: 11 },
  { id: "u-reg", label: "5 V regulator", detail: "NCP1117 low-dropout regulator: makes 5 V from the DC jack.", kind: "regulator", x: -22, z: 4, w: 6.5, d: 6.5, h: 2.3 },
  { id: "u-reset", label: "Reset button", detail: "Restarts the sketch.", kind: "button", x: -26, z: -24, w: 6, d: 6, h: 3 },
  { id: "u-led", label: "L / TX / RX / ON LEDs", detail: "The L LED is wired to D13 through a resistor; TX and RX flash during serial traffic.", kind: "led-smd", x: -8, z: -18, w: 3, d: 6, h: 0.6, colour: "#ffd166" },
  { id: "u-icsp", label: "ICSP header", detail: "In-circuit programming of the ATmega328P (MISO, SCK, MOSI, RESET, 5V, GND).", kind: "header-male", x: 30, z: 0, w: 5, d: 7.6, h: 8.5 },
];

function unoEvaluate(a: Assembly, inputs: HwInputs, t: number) {
  const b = BOARD_BY_ID.uno;
  const usb = fitted(b, a, "J1", ["usb-b-cable"]), dc = fitted(b, a, "J2", ["dc-plug-9v"]);
  const powered = usb.status === "ok" || dc.status === "ok";
  const powerNote = usb.status === "ok" && dc.status === "ok" ? "USB and the 9 V adapter are both in: the Uno switches to the DC jack automatically." : usb.status === "ok" ? "Powered from USB (5 V, 500 mA max)." : dc.status === "ok" ? "Powered from the 9 V adapter through the on-board regulator." : "No power: plug the USB cable into J1 or the 9 V adapter into J2.";
  const fns: FunctionResult[] = [];
  const on = (r: FunctionResult): FunctionResult => (powered || r.state === "damaged" || r.state === "not-working" ? r : { ...r, state: "no-power", reason: "Fitted correctly, but the board has no power.", output: undefined });
  fns.push(on(ledFunction(b, a, { id: "led", label: "LED on D13 (blinks once a second)", rSlot: "R1", ledSlot: "LED1", supply: 5, on: powered && blink(t), driver: "D13 drives the LED through R1." })));
  const button = fitted(b, a, "SW1", ["button"]);
  const pressed = button.status === "ok" && inputs.button;
  fns.push(moduleFunction(b, a, "button", "Button on D2", "SW1", ["button"], powered, () => ({ reason: pressed ? "Pressed: D2 reads LOW (the internal pull-up is pulled to ground)." : "Released: D2 reads HIGH through the internal pull-up. Hold the button in the controls to press it." })));
  fns.push(moduleFunction(b, a, "buzzer", "Buzzer on D8 (sounds while the button is pressed)", "BZ1", ["buzzer-active"], powered, () => ({ buzzer: pressed, reason: button.status === "ok" ? (pressed ? "Beeping at about 2.3 kHz." : "Silent until the button is pressed.") : "Works, but the firmware only sounds it while SW1 is pressed, and SW1 is not fitted." })));
  fns.push(moduleFunction(b, a, "dht", "DHT22 on D4", "J3", ["dht22"], powered, () => ({ reading: `${inputs.celsius.toFixed(1)} °C, ${inputs.humidity.toFixed(0)} % RH`, reason: "A new reading every 2 s on the one-wire data line." })));
  fns.push(moduleFunction(b, a, "servo", "Servo on D9 (sweeps 0–180°)", "J4", ["servo-sg90"], powered, () => ({ servoAngle: Math.round(90 + 80 * Math.sin(t / 900)), reason: usb.status === "ok" && dc.status !== "ok" ? "Sweeping. On USB power a stalled servo can pull the 5 V rail down and reset the Uno; use the 9 V adapter or a separate 5 V supply for bigger loads." : "Sweeping on a 50 Hz pulse of 1–2 ms." })));
  const dhtOk = fns.find((f) => f.id === "dht")?.state === "working";
  fns.push(moduleFunction(b, a, "oled", "OLED on I²C (0x3C)", "J5", ["oled-i2c"], powered, () => ({ screen: ["STEMBuild trainer", dhtOk ? `T ${inputs.celsius.toFixed(1)}C H ${inputs.humidity.toFixed(0)}%` : "DHT22: not found", partAt(a, "J6")?.type === "hcsr04" ? `Distance ${inputs.distanceCm} cm` : "", `Up ${Math.floor(t / 1000)} s`], reason: "Found at address 0x3C; showing the sensor readings." })));
  fns.push(moduleFunction(b, a, "sonar", "HC-SR04 on D7 / D6", "J6", ["hcsr04"], powered, () => ({ reading: `${inputs.distanceCm} cm (echo ${Math.round(inputs.distanceCm * 58)} µs)`, reason: "TRIG on D7, ECHO on D6. 5 V ECHO is fine on a 5 V Uno." })));
  fns.push(moduleFunction(b, a, "ldr", "Light sensor on A0", "J7", ["ldr-module"], powered, () => ({ reading: `analogRead(A0) = ${Math.round(inputs.light * 1023)}`, reason: "Brighter light, higher reading." })));
  fns.push(moduleFunction(b, a, "bt", "HC-05 Bluetooth on D0/D1", "J8", ["hc05"], powered, () => ({ reading: "Pairable as HC-05 (PIN 1234), 9600 baud", reason: "RXD to TX and TXD to RX: crossed correctly. Unplug it while uploading, because it shares the USB serial lines." })));
  return { powered, powerNote, functions: fns };
}

const UNO: BoardDef = {
  id: "uno",
  name: "Arduino Uno training assembly",
  short: "Uno + training shield",
  summary: "An Arduino Uno R3 with a STEMBuild training shield on top. Fit the resistor, LED, buzzer, button and plug-in modules, power it, and watch the preloaded firmware run them.",
  level: "Secondary · TVET",
  width: 68.6, depth: 53.3, thickness: 1.6, colour: "#0b6b5a", silk: "#f4f7f2", logicVolts: 5,
  nets: UNO_NETS,
  base: { name: "Arduino Uno R3", width: 68.6, depth: 53.3, thickness: 1.6, colour: "#0b5f86", gap: 11, features: UNO_BASE_FEATURES },
  features: [
    { id: "s-dig", label: "Digital header (stacking)", detail: "D0–D13, GND, AREF, SDA and SCL, passed through from the Uno below.", kind: "header-male", x: 4, z: -24.4, w: 45.7, d: 2.5, h: 8.5, pinLabels: UNO_DIGITAL, pinAxis: "x" },
    { id: "s-pwr", label: "Power and analogue header (stacking)", detail: "IOREF, RESET, 3.3V, 5V, GND, VIN and A0–A5.", kind: "header-male", x: 2, z: 24.4, w: 38, d: 2.5, h: 8.5, pinLabels: UNO_POWER, pinAxis: "x" },
    { id: "s-logo", label: "STEMBuild training shield", detail: "Each footprint is labelled with its reference (R1, LED1…). The + pad of polarised parts is square.", kind: "smd", x: -24, z: 8, w: 12, d: 4, h: 0.1, colour: "#f4f7f2" },
  ],
  slots: [
    { id: "J1", ref: "J1", label: "USB-B power / upload", footprint: "usb-b", x: -36.5, z: -14, y: -12.6, nets: ["USB"], intended: ["usb-b-cable"], hint: "The cable plugs into the Uno's USB-B socket below the shield." },
    { id: "J2", ref: "J2", label: "DC jack, 7–12 V", footprint: "dc-jack", x: -35.5, z: 16, y: -12.6, nets: ["VIN"], intended: ["dc-plug-9v"] },
    { id: "R1", ref: "R1", label: "LED resistor", footprint: "axial-10", x: -15, z: -13, nets: ["D13", "LED1_A"], intended: ["res-220", "res-1k"], hint: "220 Ω–1 kΩ limits the LED current." },
    { id: "LED1", ref: "LED1", label: "LED on D13", footprint: "radial-2", x: -5, z: -13, nets: ["LED1_A", "GND"], intended: ["led-red", "led-green"], hint: "Long leg (anode) in the square + pad." },
    { id: "BZ1", ref: "BZ1", label: "Buzzer on D8", footprint: "radial-2", x: 7, z: -13, nets: ["D8", "GND"], intended: ["buzzer-active"], hint: "+ leg in the square pad." },
    { id: "J8", ref: "J8", label: "Bluetooth header (STATE RXD TXD GND VCC EN)", footprint: "header-6", x: 24, z: -15, nets: ["BT_STATE", "TX", "RX", "GND", "5V", "BT_EN"], intended: ["hc05"] },
    { id: "SW1", ref: "SW1", label: "Button on D2", footprint: "tactile-4", x: -25, z: 0, nets: ["D2", "D2", "GND", "GND"], intended: ["button"] },
    { id: "J3", ref: "J3", label: "DHT22 header (+ OUT −)", footprint: "header-3", x: -11, z: 0, nets: ["5V", "D4", "GND"], intended: ["dht22"] },
    { id: "J4", ref: "J4", label: "Servo header (GND +5V SIG)", footprint: "header-3", x: 1, z: 0, nets: ["GND", "5V", "D9"], intended: ["servo-sg90"], hint: "Brown wire to the GND end." },
    { id: "J7", ref: "J7", label: "Light sensor header (S + −)", footprint: "header-3", x: 14, z: 0, nets: ["A0", "5V", "GND"], intended: ["ldr-module"] },
    { id: "J5", ref: "J5", label: "OLED header (GND VCC SCL SDA)", footprint: "header-4", x: -19, z: 11, nets: ["GND", "5V", "SCL", "SDA"], intended: ["oled-i2c"] },
    { id: "J6", ref: "J6", label: "HC-SR04 header (VCC TRIG ECHO GND)", footprint: "header-4", x: 14, z: 17, nets: ["5V", "D7", "D6", "GND"], intended: ["hcsr04"] },
  ],
  lessons: [{
    id: "uno-shield",
    title: "Assemble the Uno training shield",
    summary: "Power, an LED with its resistor, a buzzer and button, then three plug-in modules. Each step completes only when the part is in the right place, the right way round.",
    steps: [
      step("uno", "pwr", "Power the Uno", "Plug the USB-B cable into J1, the Uno's USB socket. The ON LED lights.", "J1", "usb-b-cable"),
      step("uno", "r1", "Fit the LED's resistor", "Put a 220 Ω resistor (red-red-brown) in R1. Resistors are not polarised.", "R1", "res-220", ["res-220", "res-1k"]),
      step("uno", "led", "Fit the LED", "Put the red LED in LED1 with its long leg (anode) in the square + pad. It starts blinking.", "LED1", "led-red", ["led-red", "led-green"]),
      step("uno", "bz", "Fit the buzzer", "Put the active buzzer in BZ1 with + in the square pad.", "BZ1", "buzzer-active"),
      step("uno", "sw", "Fit the button", "Press the push button into SW1. Then hold it in the controls: the buzzer sounds.", "SW1", "button"),
      step("uno", "dht", "Plug in the DHT22", "Plug the DHT22 module into J3 so + meets + and − meets −.", "J3", "dht22"),
      step("uno", "oled", "Plug in the OLED", "Plug the OLED into J5. Match GND-VCC-SCL-SDA on the module to the header label.", "J5", "oled-i2c"),
      step("uno", "sonar", "Plug in the HC-SR04", "Plug the ultrasonic sensor into J6, VCC to VCC. Move the distance slider: the OLED follows.", "J6", "hcsr04"),
      step("uno", "servo", "Connect the servo", "Plug the servo lead into J4 with the brown wire on GND. It starts sweeping.", "J4", "servo-sg90"),
    ],
  }],
  evaluate: unoEvaluate,
  required: ["J1", "R1", "LED1", "BZ1", "SW1", "J3", "J4", "J5", "J6", "J7", "J8"],
};

// ---------------------------------------------------------------------------------------------
// ESP32 training board (3.3 V logic)
// ---------------------------------------------------------------------------------------------

function esp32Evaluate(a: Assembly, inputs: HwInputs, t: number, fw?: FirmwareView) {
  const b = BOARD_BY_ID.esp32;
  const usb = fitted(b, a, "J1", ["usb-c-cable"]);
  const kit = fitted(b, a, "U1", ["esp32-devkit"]);
  const fns: FunctionResult[] = [];
  const has5v = usb.status === "ok";
  const running = has5v && kit.status === "ok";
  const powerNote = !has5v ? "No power: plug the USB-C supply into J1." : kit.status === "missing" ? "5 V present, but no DevKit: nothing makes 3.3 V and nothing runs the firmware." : kit.status === "damage" ? "Unplug now: the DevKit is in backwards." : "5 V from USB-C; the DevKit's regulator makes 3.3 V for the sensors.";
  const own = Boolean(fw?.running) && running;
  const pin = (n: number) => fw?.pins[n] ?? 0;
  fns.push({ id: "mcu", label: own ? "ESP32 running YOUR MicroPython program" : "ESP32 running the preloaded training firmware", slot: "U1", state: kit.status === "damage" ? "damaged" : kit.status === "missing" ? "not-working" : running ? "working" : "no-power", reason: kit.status === "ok" ? (running ? (own ? "Your program runs on MicroPython; GPIO, I²C and sensors are connected to the parts on this board." : "Preloaded firmware (behaviour model): blinks the LED, reads the sensors. Open the Code tab to run your own MicroPython.") : "Fitted correctly, but the board has no power.") : kit.reason });
  const gate = (r: FunctionResult): FunctionResult => (r.state === "working" || r.state === "warning") && !running ? { ...r, state: "no-power", reason: kit.status === "ok" ? "Fitted correctly, but the board has no power." : "Fitted correctly, but there is no running ESP32 to drive it.", output: undefined } : r;
  // With SW1 fitted, the lesson firmware makes the LED follow the button (INPUT_PULLUP: pressed = LOW).
  const sw = fitted(b, a, "SW1", ["button"]);
  const pressed = sw.status === "ok" && inputs.button;
  fns.push(gate(ledFunction(b, a, { id: "led", label: sw.status === "ok" ? "LED on GPIO2 (lights while SW1 is held)" : "LED on GPIO2", rSlot: "R1", ledSlot: "LED1", supply: 3.3, on: running && (own ? pin(2) === 1 : sw.status === "ok" ? pressed : blink(t)), driver: own ? `Your program sets GPIO2 ${pin(2) === 1 ? "HIGH" : "LOW"}.` : sw.status === "ok" ? (pressed ? "SW1 held: GPIO15 reads LOW, so GPIO2 goes HIGH." : "SW1 released: GPIO15 reads HIGH (internal pull-up), so GPIO2 stays LOW.") : "GPIO2 drives the LED at 3.3 V." })));
  if (sw.status !== "missing") fns.push(gate(moduleFunction(b, a, "button", "Push button on GPIO15", "SW1", ["button"], running, () => ({ reason: pressed ? "Pressed: GPIO15 reads LOW." : "Released: GPIO15 reads HIGH through the internal pull-up. Hold the button in the Bench panel." }))));
  fns.push(gate(moduleFunction(b, a, "dht", "DHT22 on GPIO4 (3.3 V)", "J2", ["dht22"], running, () => ({ reading: `${inputs.celsius.toFixed(1)} °C, ${inputs.humidity.toFixed(0)} % RH`, reason: "Powered from 3.3 V, so its data line is safe for the ESP32." }))));
  fns.push(gate(moduleFunction(b, a, "oled", "OLED on I²C (GPIO21 SDA, GPIO22 SCL)", "J3", ["oled-i2c"], running, () => (own
    ? { bitmap: fw?.oledOn && fw.oled ? fw.oled : new Uint8Array(1024), bitmapVersion: fw?.oledVersion ?? 0, reason: fw?.oledOn ? "Showing what your program drew (SSD1306 at 0x3C)." : "At 0x3C; your program has not switched the display on yet." }
    : { screen: ["ESP32 trainer", `T ${inputs.celsius.toFixed(1)}C`, `Up ${Math.floor(t / 1000)} s`, ""], reason: "Found at 0x3C." }))));
  // HC-SR04: its 5 V ECHO must be divided down to 3.3 V by R2 (top) and R3 (bottom).
  const sonar = fitted(b, a, "J4", ["hcsr04"]);
  const r2 = fitted(b, a, "R2", RESISTORS), r3 = fitted(b, a, "R3", RESISTORS);
  const sonarResult: FunctionResult = (() => {
    const base = { id: "sonar", label: "HC-SR04 on GPIO5 / GPIO18 via divider", slot: "J4" };
    if (sonar.status !== "ok" && sonar.status !== "warn") return { ...base, state: sonar.status === "damage" ? "damaged" : "not-working", reason: sonar.reason };
    if (r2.status === "missing") return { ...base, state: "not-working", reason: "R2 is empty, so the ECHO pulse never reaches GPIO18: no reading." };
    const top = r2.part?.ohms ?? 0, bottom = r3.status === "missing" ? Infinity : r3.part?.ohms ?? 0;
    const v = bottom === Infinity ? 5 : (5 * bottom) / Math.max(1e-9, top + bottom);
    if (v > 3.6) return { ...base, state: "damaged", reason: `GPIO18 sees ${v.toFixed(2)} V from the 5 V ECHO pin. The ESP32's pins are rated to 3.6 V: fit R2 = 1 kΩ and R3 = 2 kΩ to make 3.3 V.` };
    if (v < 2.5) return { ...base, state: "not-working", reason: `The divider only gives ${v.toFixed(2)} V, below the ESP32's 2.5 V logic-HIGH threshold, so the echo is never seen. Swap R2 and R3?` };
    if (!running) return { ...base, state: "no-power", reason: "Wired correctly, but nothing is running." };
    return { ...base, state: "working", reason: `ECHO divided to ${v.toFixed(2)} V: safe and readable.`, output: { reading: `${inputs.distanceCm} cm` } };
  })();
  fns.push(sonarResult);
  fns.push(gate(moduleFunction(b, a, "relay", own ? "Relay on GPIO26 (active-LOW)" : "Relay on GPIO26 (toggles every 2 s)", "J5", ["relay-module"], running, () => (own
    ? { relay: pin(26) === 0, reason: pin(26) === 0 ? "GPIO26 is LOW: the coil is energised." : "GPIO26 is HIGH (or not driven): released." }
    : { relay: blink(t, 4000), reason: "Clicks every 2 s. The module's 5 V coil supply comes from USB; its input works from a 3.3 V pin." }))));
  return { powered: has5v, powerNote, functions: fns };
}

/** What a MicroPython program on the ESP32 board would see on its pins, from the parts actually fitted. */
export function esp32Inputs(a: Assembly, inputs: HwInputs) {
  const b = BOARD_BY_ID.esp32;
  const sw = fitted(b, a, "SW1", ["button"]), dht = fitted(b, a, "J2", ["dht22"]), oled = fitted(b, a, "J3", ["oled-i2c"]);
  const sonar = esp32Evaluate(a, inputs, 0).functions.find((f) => f.id === "sonar");
  const ok = (s: string) => s === "ok" || s === "warn";
  return {
    pins: (sw.status === "ok" && inputs.button ? { 15: 0 } : {}) as Record<number, number>,
    dht: ok(dht.status) ? { pin: 4, celsius: inputs.celsius, humidity: inputs.humidity } : null,
    // An echo reaches GPIO18 when the sensor and divider are fitted (even an unsafe divider passes the pulse on).
    sonar: sonar && (sonar.state === "working" || sonar.state === "damaged" || sonar.state === "no-power") && !/no reading|never seen|R2 is empty/.test(sonar.reason) ? { trig: 5, echo: 18, mm: inputs.distanceCm * 10 } : null,
    oled: ok(oled.status) ? { sda: 21, scl: 22 } : null,
  };
}

const ESP32: BoardDef = {
  id: "esp32",
  name: "ESP32 training board",
  short: "ESP32 trainer",
  summary: "A carrier board for an ESP32 DevKitC with sensor and display headers. Everything runs at 3.3 V, so the 5 V ultrasonic sensor needs a voltage divider you fit yourself.",
  level: "TVET · University",
  width: 100, depth: 64, thickness: 1.6, colour: "#1f2a44", silk: "#e9eef7", logicVolts: 3.3,
  nets: [
    { id: "5V", label: "5V (USB)", volts: 5 }, { id: "3V3", label: "3.3V", volts: 3.3 }, { id: "GND", label: "GND", ground: true }, { id: "VBUS", label: "USB-C VBUS", volts: 5 },
    gpio("GPIO2", "GPIO2", 3.3), gpio("GPIO4", "GPIO4", 3.3), gpio("GPIO5", "GPIO5", 3.3), gpio("GPIO18", "GPIO18", 3.3), gpio("GPIO26", "GPIO26", 3.3), gpio("GPIO15", "GPIO15", 3.3),
    gpio("SDA", "GPIO21 / SDA", 3.3, { bus: "sda" }), gpio("SCL", "GPIO22 / SCL", 3.3, { bus: "scl" }),
    { id: "ECHO_RAW", label: "ECHO (5 V, before the divider)" }, { id: "LED1_A", label: "R1–LED1 junction" }, { id: "KIT", label: "DevKit headers" },
  ],
  features: [
    { id: "e-reg", label: "AMS1117 3.3 V regulator", detail: "Backup 3.3 V rail for the sensors.", kind: "regulator", x: -40, z: 22, w: 6.5, d: 6.5, h: 2.3 },
    { id: "e-pwr-led", label: "Power LED", detail: "Lights when J1 has 5 V.", kind: "led-smd", x: -40, z: -14, w: 2, d: 1.2, h: 0.6, colour: "#ff3b30" },
    { id: "e-mh1", label: "M3 mounting hole", detail: "3.2 mm hole for a standoff.", kind: "mount-hole", x: -46, z: -28, w: 3.2, d: 3.2, h: 0 },
    { id: "e-mh2", label: "M3 mounting hole", detail: "3.2 mm hole for a standoff.", kind: "mount-hole", x: 46, z: -28, w: 3.2, d: 3.2, h: 0 },
    { id: "e-mh3", label: "M3 mounting hole", detail: "3.2 mm hole for a standoff.", kind: "mount-hole", x: -46, z: 28, w: 3.2, d: 3.2, h: 0 },
    { id: "e-mh4", label: "M3 mounting hole", detail: "3.2 mm hole for a standoff.", kind: "mount-hole", x: 46, z: 28, w: 3.2, d: 3.2, h: 0 },
  ],
  slots: [
    { id: "J1", ref: "J1", label: "USB-C power, 5 V", footprint: "usb-c", x: -47, z: -22, nets: ["VBUS"], intended: ["usb-c-cable"] },
    { id: "U1", ref: "U1", label: "ESP32 DevKitC sockets (USB end to the left)", footprint: "devkit-38", x: -16, z: 0, nets: ["KIT"], intended: ["esp32-devkit"] },
    { id: "R1", ref: "R1", label: "LED resistor", footprint: "axial-10", x: 20, z: -24, nets: ["GPIO2", "LED1_A"], intended: ["res-220", "res-1k"] },
    { id: "LED1", ref: "LED1", label: "LED on GPIO2", footprint: "radial-2", x: 31, z: -24, nets: ["LED1_A", "GND"], intended: ["led-red", "led-green"] },
    { id: "J2", ref: "J2", label: "DHT22 header (+ OUT −), 3.3 V", footprint: "header-3", x: 22, z: -12, nets: ["3V3", "GPIO4", "GND"], intended: ["dht22"] },
    { id: "J5", ref: "J5", label: "Relay header (VCC GND IN)", footprint: "header-3", x: 40, z: -12, nets: ["5V", "GND", "GPIO26"], intended: ["relay-module"] },
    { id: "J3", ref: "J3", label: "OLED header (GND VCC SCL SDA), 3.3 V", footprint: "header-4", x: 30, z: 4, nets: ["GND", "3V3", "SCL", "SDA"], intended: ["oled-i2c"] },
    { id: "J4", ref: "J4", label: "HC-SR04 header (VCC TRIG ECHO GND)", footprint: "header-4", x: 26, z: 22, nets: ["5V", "GPIO5", "ECHO_RAW", "GND"], intended: ["hcsr04"] },
    { id: "SW1", ref: "SW1", label: "Push button on GPIO15", footprint: "tactile-4", x: 42, z: -24, nets: ["GPIO15", "GPIO15", "GND", "GND"], intended: ["button"], hint: "Uses the ESP32's internal pull-up: pressed = LOW." },
    { id: "R2", ref: "R2", label: "Divider top (ECHO → GPIO18)", footprint: "axial-10", x: -30, z: 24, nets: ["ECHO_RAW", "GPIO18"], intended: ["res-1k"], hint: "1 kΩ" },
    { id: "R3", ref: "R3", label: "Divider bottom (GPIO18 → GND)", footprint: "axial-10", x: -14, z: 24, nets: ["GPIO18", "GND"], intended: ["res-2k"], hint: "2 kΩ: 5 V × 2k / (1k + 2k) = 3.33 V" },
  ],
  lessons: [{
    id: "esp32-board",
    title: "Assemble the ESP32 trainer",
    summary: "Seat the DevKit, power it, then add an LED, sensors and a relay. The 5 V ultrasonic sensor needs a two-resistor divider before its echo can reach a 3.3 V pin.",
    steps: [
      step("esp32", "kit", "Seat the ESP32 DevKit", "Press the DevKit into U1's two header rows with its USB end toward the left edge.", "U1", "esp32-devkit"),
      step("esp32", "pwr", "Power the board", "Plug the USB-C supply into J1.", "J1", "usb-c-cable"),
      step("esp32", "r1", "Fit the LED resistor", "Put a 220 Ω resistor in R1. At 3.3 V that gives about 6 mA.", "R1", "res-220", ["res-220", "res-1k"]),
      step("esp32", "led", "Fit the LED", "Long leg in the square pad of LED1.", "LED1", "led-red", ["led-red", "led-green"]),
      step("esp32", "dht", "Plug in the DHT22", "J2 supplies 3.3 V, so the sensor's data line stays at a safe level.", "J2", "dht22"),
      step("esp32", "oled", "Plug in the OLED", "J3: GND-VCC-SCL-SDA.", "J3", "oled-i2c"),
      step("esp32", "r2", "Fit the divider's top resistor", "1 kΩ in R2, from ECHO to GPIO18.", "R2", "res-1k"),
      step("esp32", "r3", "Fit the divider's bottom resistor", "2 kΩ in R3, from GPIO18 to GND. Now ECHO's 5 V becomes 3.33 V.", "R3", "res-2k"),
      step("esp32", "sonar", "Plug in the HC-SR04", "J4 gives it the 5 V it needs; the divider protects GPIO18.", "J4", "hcsr04"),
      step("esp32", "relay", "Plug in the relay", "J5: VCC-GND-IN. It clicks every 2 seconds.", "J5", "relay-module"),
    ],
  }, {
    id: "esp32-button-led",
    title: "Project: ESP32 LED and push button",
    summary: "An input and an output at 3.3 V: the LED on GPIO2 lights while the button on GPIO15 is held. Behaviour model of the lesson firmware (the ESP32's own firmware is not executed).",
    steps: [
      step("esp32", "kit", "Seat the ESP32 DevKit", "USB end toward the left edge.", "U1", "esp32-devkit"),
      step("esp32", "pwr", "Power the board", "USB-C supply into J1.", "J1", "usb-c-cable"),
      step("esp32", "r1", "Fit the LED resistor", "220 Ω in R1: (3.3 − 2.0) V / 220 Ω ≈ 6 mA, safe for an ESP32 pin (40 mA max, 20 mA recommended).", "R1", "res-220", ["res-220", "res-1k"]),
      step("esp32", "led", "Fit the LED", "Long leg in the square pad of LED1.", "LED1", "led-red", ["led-red", "led-green"]),
      step("esp32", "sw", "Fit the push button", "Press the button into SW1. No resistor needed: the firmware enables the internal pull-up, so GPIO15 reads HIGH until you press.", "SW1", "button"),
    ],
  }, {
    id: "esp32-oled",
    title: "Project: ESP32 with an I²C OLED",
    summary: "Show text on an SSD1306 OLED over I²C (GPIO21 = SDA, GPIO22 = SCL) at 3.3 V. Behaviour model of the lesson firmware.",
    steps: [
      step("esp32", "kit", "Seat the ESP32 DevKit", "USB end toward the left edge.", "U1", "esp32-devkit"),
      step("esp32", "pwr", "Power the board", "USB-C supply into J1.", "J1", "usb-c-cable"),
      step("esp32", "oled", "Plug in the OLED", "J3 is GND-VCC-SCL-SDA, powered from 3.3 V. Match the module's silkscreen: some clones swap GND and VCC.", "J3", "oled-i2c"),
      step("esp32", "dht", "Add the DHT22 to display", "Plug the DHT22 into J2 so the OLED shows a live temperature.", "J2", "dht22"),
    ],
  }],
  evaluate: esp32Evaluate,
  required: ["J1", "U1", "R1", "LED1", "J2", "J3", "J4", "J5", "R2", "R3"],
};

// ---------------------------------------------------------------------------------------------
// Raspberry Pi–style single-board computer: ports, the 40-pin header, boot, camera and cooling
// ---------------------------------------------------------------------------------------------

const PI_HEADER = [
  "3V3", "5V", "GPIO2 SDA", "5V", "GPIO3 SCL", "GND", "GPIO4", "GPIO14 TXD", "GND", "GPIO15 RXD",
  "GPIO17", "GPIO18", "GPIO27", "GND", "GPIO22", "GPIO23", "3V3", "GPIO24", "GPIO10 MOSI", "GND",
  "GPIO9 MISO", "GPIO25", "GPIO11 SCLK", "GPIO8 CE0", "GND", "GPIO7 CE1", "GPIO0 ID_SD", "GPIO1 ID_SC", "GPIO5", "GND",
  "GPIO6", "GPIO12", "GPIO13", "GND", "GPIO19", "GPIO16", "GPIO26", "GPIO20", "GND", "GPIO21",
];
/** Pin n of the 40-pin header: odd pins on the inner row, even pins on the board edge, pin 1 at the left. */
export const piPin = (n: number) => ({ x: -24.13 + Math.floor((n - 1) / 2) * 2.54, z: n % 2 ? -22.7 : -25.24 });
const fanSlot = (a: number, b: number, nets: [string, string], conflicts: string[]) => ({
  id: `H${a}-${b}`, ref: `GPIO pins ${a}–${b}`, label: `Fan on header pins ${a} (${PI_HEADER[a - 1]}) and ${b} (${PI_HEADER[b - 1]})`, footprint: "header-2" as const,
  x: (piPin(a).x + piPin(b).x) / 2, z: piPin(a).z, y: 8.5, nets, conflicts, intended: a === 4 && b === 6 ? ["fan-5v"] : [],
});

function piEvaluate(a: Assembly, _inputs: HwInputs, t: number) {
  const b = BOARD_BY_ID.pi;
  const pwr = fitted(b, a, "PWR", ["usb-c-cable"]);
  const sd = fitted(b, a, "SD", ["microsd"]);
  const powered = pwr.status === "ok";
  const booted = powered && sd.status === "ok";
  const fns: FunctionResult[] = [];
  fns.push({ id: "boot", label: "Boot from microSD", slot: "SD", state: !powered ? "no-power" : booted ? "working" : "not-working", reason: !powered ? "No power: connect the USB-C supply." : booted ? "Boots to the desktop in about 30 s. The green ACT LED flickers with SD activity." : "No boot medium: the green ACT LED flashes an error pattern and the HDMI diagnostic screen reports that no boot media was found." });
  const cam = fitted(b, a, "CSI", ["camera-ribbon"]);
  fns.push({ id: "camera", label: "Camera on CSI", slot: "CSI", state: cam.status === "missing" ? "not-working" : cam.status !== "ok" ? "not-working" : booted ? "working" : powered ? "not-working" : "no-power", reason: cam.status !== "ok" ? cam.reason : booted ? "Detected: rpicam-hello shows a live preview." : powered ? "Fitted, but nothing has booted to use it." : "Fitted correctly, but the board has no power." });
  const fanSlots = b.slots.filter((s) => s.footprint === "header-2");
  const fan = fanSlots.map((s) => ({ slot: s, f: fitted(b, a, s.id, ["fan-5v"]) })).find((x) => x.f.status !== "missing");
  const fanSpinning = powered && fan?.f.status === "ok";
  if (fan) fns.push({ id: "fan", label: `Fan on ${fan.slot.ref}`, slot: fan.slot.id, state: fan.f.status === "damage" ? "damaged" : fan.f.status === "ok" ? (powered ? "working" : "no-power") : fan.f.status === "warn" ? (powered ? "warning" : "no-power") : "not-working", reason: fan.f.status === "ok" ? (powered ? "Spinning at full speed from 5 V." : "Fitted correctly, but the board has no power.") : fan.f.reason, output: { fan: fanSpinning || (powered && fan.f.status === "warn") } });
  const sink = fitted(b, a, "HS", ["heatsink"]).status === "ok";
  const temp = !booted ? null : sink && fanSpinning ? 52 : fanSpinning ? 61 : sink ? 71 : 84;
  fns.push({ id: "thermal", label: "SoC temperature under a full-load test", slot: "HS", state: temp === null ? (powered ? "not-working" : "no-power") : temp >= 80 ? "warning" : "working", reason: temp === null ? "Boot it first, then run a stress test." : temp >= 80 ? `${temp} °C: above 80 °C the processor throttles its clock to protect itself. Add the heatsink and a fan on pins 4 and 6.` : `${temp} °C under load: no throttling.`, output: temp === null ? undefined : { reading: `${temp} °C${temp >= 80 ? " (throttling)" : ""}` } });
  void t;
  return { powered, powerNote: powered ? "5.1 V / 3 A from the USB-C supply." : "No power: connect the USB-C supply to the power port.", functions: fns };
}

const PI: BoardDef = {
  id: "pi",
  name: "Raspberry Pi–style computer",
  short: "Pi-style board",
  summary: "Inspect a credit-card-sized Linux computer: every port, the 40-pin GPIO header pin by pin, then fit the SD card, cooling and camera, and find where a fan really belongs on the header.",
  level: "Secondary · University",
  width: 85, depth: 56, thickness: 1.6, colour: "#167a3a", silk: "#f7f9f5", logicVolts: 3.3,
  nets: [
    { id: "5V", label: "5V", volts: 5 }, { id: "3V3", label: "3.3V", volts: 3.3 }, { id: "GND", label: "GND", ground: true }, { id: "VBUS", label: "USB-C 5.1 V", volts: 5.1 },
    gpio("GPIO2", "GPIO2 / SDA1", 3.3, { bus: "sda" }), gpio("GPIO14", "GPIO14 / TXD", 3.3, { bus: "uart-tx" }),
    { id: "SDIO", label: "SD card interface" }, { id: "CSI", label: "Camera interface" }, { id: "SOC", label: "Processor top" },
  ],
  features: [
    { id: "p-header", label: "40-pin GPIO header", detail: "3.3 V logic. Pin 1 (3.3 V) has the square pad. 5 V on pins 2 and 4, GND on 6, 9, 14, 20, 25, 30, 34 and 39. Turn on labels to read every pin.", kind: "header-male", x: 0, z: -23.97, w: 50.8, d: 5.08, h: 8.5, pinLabels: PI_HEADER, pinAxis: "x", rows: 2 },
    { id: "p-soc", label: "Processor (SoC)", detail: "Quad-core 64-bit Arm processor and GPU. It throttles above 80 °C.", kind: "chip", x: -11, z: -2, w: 15, d: 15, h: 1.2, colour: "#9aa3ad" },
    { id: "p-ram", label: "LPDDR4 RAM", detail: "Main memory, 1–8 GB.", kind: "chip", x: 6, z: -2, w: 11, d: 14, h: 1 },
    { id: "p-wifi", label: "Wi-Fi / Bluetooth module", detail: "Shielded 2.4/5 GHz radio. Keep metal cases away from the antenna.", kind: "can", x: -30, z: -10, w: 10, d: 12, h: 1.4, colour: "#c0c6cc" },
    { id: "p-eth", label: "Gigabit Ethernet (RJ45)", detail: "Wired network, 1000 Mb/s.", kind: "ethernet", x: 37.5, z: -18.5, w: 21, d: 16, h: 13.5 },
    { id: "p-usb2", label: "USB 2.0 ports (×2)", detail: "Black: keyboard, mouse.", kind: "usb-a", x: 38, z: 0, w: 17, d: 13.2, h: 16, colour: "#20242a" },
    { id: "p-usb3", label: "USB 3.0 ports (×2)", detail: "Blue: 5 Gb/s, for SSDs and fast drives.", kind: "usb-a", x: 38, z: 17.5, w: 17, d: 13.2, h: 16, colour: "#1f5fbf" },
    { id: "p-hdmi0", label: "micro-HDMI 0", detail: "Primary display, up to 4K60. Use port 0 first.", kind: "micro-hdmi", x: -18.5, z: 25.5, w: 6.5, d: 7.5, h: 3 },
    { id: "p-hdmi1", label: "micro-HDMI 1", detail: "Second display.", kind: "micro-hdmi", x: -5, z: 25.5, w: 6.5, d: 7.5, h: 3 },
    { id: "p-audio", label: "3.5 mm audio / composite video", detail: "Stereo audio and composite video out.", kind: "dc-jack", x: 11, z: 23.5, w: 7, d: 12, h: 6, colour: "#20242a" },
    { id: "p-dsi", label: "DSI display connector", detail: "15-way ribbon for an official touchscreen.", kind: "ribbon", x: -39, z: 4, w: 4, d: 20, h: 5.5, colour: "#f4f1e8" },
    { id: "p-poe", label: "PoE header", detail: "For a Power-over-Ethernet HAT.", kind: "header-male", x: 26, z: -13, w: 5, d: 5, h: 8.5 },
    { id: "p-leds", label: "PWR (red) and ACT (green) LEDs", detail: "Red: power good. Green: SD card activity or boot error codes.", kind: "led-smd", x: -38, z: 20, w: 2, d: 5, h: 0.6, colour: "#ff6b6b" },
    { id: "p-mh1", label: "M2.5 mounting hole", detail: "58 × 49 mm hole pattern.", kind: "mount-hole", x: -39, z: -24.5, w: 2.75, d: 2.75, h: 0 },
    { id: "p-mh2", label: "M2.5 mounting hole", detail: "58 × 49 mm hole pattern.", kind: "mount-hole", x: 19, z: -24.5, w: 2.75, d: 2.75, h: 0 },
    { id: "p-mh3", label: "M2.5 mounting hole", detail: "58 × 49 mm hole pattern.", kind: "mount-hole", x: -39, z: 24.5, w: 2.75, d: 2.75, h: 0 },
    { id: "p-mh4", label: "M2.5 mounting hole", detail: "58 × 49 mm hole pattern.", kind: "mount-hole", x: 19, z: 24.5, w: 2.75, d: 2.75, h: 0 },
  ],
  slots: [
    { id: "PWR", ref: "J1", label: "USB-C power in, 5.1 V 3 A", footprint: "usb-c", x: -31.5, z: 27, angle: 90, nets: ["VBUS"], intended: ["usb-c-cable"] },
    { id: "SD", ref: "J3", label: "microSD slot (underside)", footprint: "microsd", x: -38, z: 0, y: -3.2, nets: ["SDIO"], intended: ["microsd"] },
    { id: "CSI", ref: "J2", label: "Camera connector (CSI)", footprint: "csi-15", x: 3, z: 17, nets: ["CSI"], intended: ["camera-ribbon"] },
    { id: "HS", ref: "U1", label: "Processor top (for a heatsink)", footprint: "heatsink-soc", x: -11, z: -2, y: 1.2, nets: ["SOC"], intended: ["heatsink"] },
    fanSlot(1, 3, ["3V3", "GPIO2"], []),
    fanSlot(2, 4, ["5V", "5V"], ["H4-6"]),
    fanSlot(4, 6, ["5V", "GND"], ["H2-4", "H6-8"]),
    fanSlot(6, 8, ["GND", "GPIO14"], ["H4-6"]),
  ],
  lessons: [{
    id: "pi-setup",
    title: "Set up the Pi-style computer",
    summary: "Fit the boot card, cooling and camera, then power it. Inspect each port as you go (click any part of the board).",
    steps: [
      step("pi", "sd", "Insert the microSD card", "Slide the card into the slot on the underside, contacts facing the board.", "SD", "microsd"),
      step("pi", "hs", "Fit the heatsink", "Stick the heatsink centred on the processor.", "HS", "heatsink"),
      step("pi", "fan", "Connect the fan", "Red wire to pin 4 (5 V), black to pin 6 (GND). Pin 1 is the square pad at the left of the inner row.", "H4-6", "fan-5v"),
      step("pi", "cam", "Connect the camera", "Lift the CSI latch, insert the ribbon with its contacts facing the HDMI ports, close the latch.", "CSI", "camera-ribbon"),
      step("pi", "pwr", "Power it up", "Connect the 5.1 V / 3 A USB-C supply. It boots from the card.", "PWR", "usb-c-cable"),
    ],
  }],
  evaluate: piEvaluate,
  required: ["PWR", "SD", "CSI", "HS", "H4-6"],
};

// ---------------------------------------------------------------------------------------------
// STEMBuild Trainer PCB: build a minimal Arduino-compatible board from loose parts
// ---------------------------------------------------------------------------------------------

function trainerEvaluate(a: Assembly, inputs: HwInputs, t: number) {
  const b = BOARD_BY_ID.trainer;
  const fns: FunctionResult[] = [];
  const jack = fitted(b, a, "J1", ["dc-plug-9v"]);
  const reg = fitted(b, a, "U2", ["reg-7805"]);
  const raw = jack.status === "ok";
  const five = raw && reg.status === "ok";
  const c1 = fitted(b, a, "C1", ["cap-10u"]), c2 = fitted(b, a, "C2", ["cap-10u"]);
  const capDamage = [c1, c2].find((c) => c.status === "damage");
  fns.push({
    id: "reg", label: "5 V regulator (9 V in → 5 V out)", slot: "U2",
    state: reg.status === "damage" || capDamage ? "damaged" : !raw ? "no-power" : reg.status !== "ok" ? "not-working" : c1.status === "missing" || c2.status === "missing" ? "warning" : "working",
    reason: reg.status === "damage" ? reg.reason : capDamage ? capDamage.reason : !raw ? "No 9 V in: plug the adapter into J1." : reg.status !== "ok" ? `${reg.reason} The 5 V rail is dead.` : c1.status === "missing" || c2.status === "missing" ? "5 V present, but without C1 and C2 the 7805 can oscillate and the rail is noisy. Fit both 10 µF capacitors." : "Steady 5.0 V. The 7805 drops 4 V, so at 50 mA it dissipates about 0.2 W: warm, not hot.",
    output: five ? { reading: "5.00 V" } : undefined,
  });
  const powerLed = ledFunction(b, a, { id: "pled", label: "Power LED", rSlot: "R1", ledSlot: "LED1", supply: 5, on: five, driver: "Lit straight from the 5 V rail." });
  fns.push(five || powerLed.state === "damaged" || powerLed.state === "not-working" ? powerLed : { ...powerLed, state: "no-power", reason: "No 5 V rail yet.", output: undefined });

  const mcu = fitted(b, a, "U1", ["atmega328p"]);
  const xtal = fitted(b, a, "Y1", ["xtal-16m"]);
  const loadCaps = [fitted(b, a, "C3", ["cap-22p"]), fitted(b, a, "C4", ["cap-22p"])];
  const pull = fitted(b, a, "R2", ["res-10k", "res-1k", "res-2k", "res-220", "link-0"]);
  const decouple = fitted(b, a, "C5", ["cap-100n"]);
  const reset = fitted(b, a, "SW1", ["button"]);
  const warnings: string[] = [];
  let state: FunctionResult["state"] = "working";
  let reason = "";
  if (mcu.status === "damage") { state = "damaged"; reason = mcu.reason; }
  else if (mcu.status !== "ok") { state = "not-working"; reason = mcu.reason; }
  else if (!five) { state = "no-power"; reason = "Fitted correctly, but there is no 5 V rail."; }
  else if (xtal.status !== "ok") { state = "not-working"; reason = "No clock: the chip's fuses select an external 16 MHz crystal, so without Y1 it never starts."; }
  else if (pull.part?.type === "link-0" && reset.status === "ok") { state = "damaged"; reason = "R2 is a wire link: RESET is tied hard to 5 V, so pressing SW1 shorts 5 V to GND. Fit a 10 kΩ pull-up."; }
  else if (reset.status === "ok" && inputs.button) { state = "not-working"; reason = "Held in reset while SW1 is pressed. Release it to restart."; }
  else {
    if (loadCaps.some((c) => c.status !== "ok")) warnings.push("C3/C4 (22 pF) missing: the crystal may not start reliably.");
    if (pull.status === "missing") warnings.push("R2 missing: RESET floats and the chip can reset at random.");
    if (decouple.status !== "ok") warnings.push("C5 (100 nF) missing: supply spikes can cause brown-out resets.");
    state = warnings.length ? "warning" : "working";
    reason = warnings.length ? `Running, with risks: ${warnings.join(" ")}` : "Running the bootloader's blink sketch at 16 MHz.";
  }
  const running = state === "working" || state === "warning";
  fns.push({ id: "mcu", label: "ATmega328P running at 16 MHz", slot: "U1", state, reason });
  const blinkLed = ledFunction(b, a, { id: "blink", label: "Blink LED on D13", rSlot: "R3", ledSlot: "LED2", supply: 5, on: running && blink(t), driver: "D13 blinks it once a second." });
  fns.push(running || blinkLed.state === "damaged" || blinkLed.state === "not-working" ? blinkLed : { ...blinkLed, state: five ? "not-working" : "no-power", reason: five ? "Fitted correctly, but the microcontroller is not running." : "No 5 V rail yet.", output: undefined });
  return { powered: raw, powerNote: raw ? (five ? "9 V adapter in; the 7805 makes 5 V." : "9 V adapter in, but no 5 V rail.") : "No power: plug the 9 V adapter into J1.", functions: fns };
}

const TRAINER: BoardDef = {
  id: "trainer",
  name: "STEMBuild Trainer PCB",
  short: "Build-your-own Arduino",
  summary: "A bare PCB that becomes a working Arduino-compatible board when you fit every part: a 5 V regulator with its capacitors, the ATmega328P, its crystal, reset circuit and two LEDs.",
  level: "TVET · University",
  width: 80, depth: 60, thickness: 1.6, colour: "#3a2a72", silk: "#f3f0ff", logicVolts: 5,
  nets: [
    { id: "VRAW", label: "9 V raw", volts: 9 }, { id: "5V", label: "5V", volts: 5 }, { id: "GND", label: "GND", ground: true },
    { id: "PWR_A", label: "R1–LED1 junction" }, { id: "XTAL1", label: "XTAL1 (pin 9)" }, { id: "XTAL2", label: "XTAL2 (pin 10)" },
    { id: "RESET", label: "RESET (pin 1)" }, gpio("D13", "D13 (pin 19)", 5), { id: "LED2_A", label: "R3–LED2 junction" }, { id: "MCU", label: "MCU socket" },
  ],
  features: [
    { id: "t-ftdi", label: "FTDI programming header", detail: "GND CTS VCC TXD RXD DTR: plug a USB-serial adapter here to upload sketches.", kind: "header-male", x: 26, z: 26, w: 15.2, d: 2.5, h: 8.5, pinLabels: ["GND", "CTS", "VCC", "TXD", "RXD", "DTR"], pinAxis: "x" },
    { id: "t-io", label: "I/O header", detail: "D2–D13 and A0–A5 broken out for experiments.", kind: "header-male", x: 0, z: -27, w: 45.7, d: 2.5, h: 8.5, pinLabels: ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13", "A0", "A1", "A2", "A3", "A4", "A5"], pinAxis: "x" },
    { id: "t-mh1", label: "M3 mounting hole", detail: "", kind: "mount-hole", x: -36, z: -26, w: 3.2, d: 3.2, h: 0 },
    { id: "t-mh2", label: "M3 mounting hole", detail: "", kind: "mount-hole", x: 36, z: -26, w: 3.2, d: 3.2, h: 0 },
    { id: "t-mh3", label: "M3 mounting hole", detail: "", kind: "mount-hole", x: -36, z: 26, w: 3.2, d: 3.2, h: 0 },
    { id: "t-mh4", label: "M3 mounting hole", detail: "", kind: "mount-hole", x: 36, z: 26, w: 3.2, d: 3.2, h: 0 },
  ],
  slots: [
    { id: "J1", ref: "J1", label: "DC jack, 9 V", footprint: "dc-jack", x: -33, z: -14, nets: ["VRAW"], intended: ["dc-plug-9v"] },
    { id: "U2", ref: "U2", label: "7805 regulator (IN GND OUT)", footprint: "to220-3", x: -18, z: -16, nets: ["VRAW", "GND", "5V"], intended: ["reg-7805"], hint: "Metal tab to the back; IN on the left." },
    { id: "C1", ref: "C1", label: "Input capacitor 10 µF", footprint: "radial-5", x: -26, z: -2, nets: ["VRAW", "GND"], intended: ["cap-10u"], hint: "Stripe (−) away from the square pad." },
    { id: "C2", ref: "C2", label: "Output capacitor 10 µF", footprint: "radial-5", x: -12, z: -2, nets: ["5V", "GND"], intended: ["cap-10u"] },
    { id: "R1", ref: "R1", label: "Power LED resistor 1 kΩ", footprint: "axial-10", x: -28, z: 12, nets: ["5V", "PWR_A"], intended: ["res-1k"] },
    { id: "LED1", ref: "LED1", label: "Power LED", footprint: "radial-2", x: -18, z: 12, nets: ["PWR_A", "GND"], intended: ["led-green"] },
    { id: "C5", ref: "C5", label: "Decoupling 100 nF", footprint: "radial-2", x: -4, z: -18, nets: ["5V", "GND"], intended: ["cap-100n"] },
    { id: "U1", ref: "U1", label: "ATmega328P socket (notch left)", footprint: "dip-28", x: 12, z: -6, nets: ["MCU"], intended: ["atmega328p"], hint: "Match the chip's notch to the socket's notch." },
    { id: "Y1", ref: "Y1", label: "16 MHz crystal", footprint: "radial-2", x: 4, z: 9, nets: ["XTAL1", "XTAL2"], intended: ["xtal-16m"] },
    { id: "C3", ref: "C3", label: "Crystal load 22 pF", footprint: "radial-2", x: -2, z: 17, nets: ["XTAL1", "GND"], intended: ["cap-22p"] },
    { id: "C4", ref: "C4", label: "Crystal load 22 pF", footprint: "radial-2", x: 10, z: 17, nets: ["XTAL2", "GND"], intended: ["cap-22p"] },
    { id: "R2", ref: "R2", label: "Reset pull-up 10 kΩ", footprint: "axial-10", x: 24, z: -19, nets: ["5V", "RESET"], intended: ["res-10k"] },
    { id: "SW1", ref: "SW1", label: "Reset button", footprint: "tactile-4", x: 34, z: -8, nets: ["RESET", "RESET", "GND", "GND"], intended: ["button"] },
    { id: "R3", ref: "R3", label: "Blink LED resistor 220 Ω", footprint: "axial-10", x: 22, z: 12, nets: ["D13", "LED2_A"], intended: ["res-220"] },
    { id: "LED2", ref: "LED2", label: "Blink LED on D13", footprint: "radial-2", x: 32, z: 12, nets: ["LED2_A", "GND"], intended: ["led-red"] },
  ],
  lessons: [{
    id: "trainer-build",
    title: "Build a working Arduino from parts",
    summary: "Fit parts lowest-first, as you would when soldering: resistors, small capacitors, crystal, button, LEDs, electrolytics, regulator, then the chip and power.",
    steps: [
      step("trainer", "r1", "R1: 1 kΩ power LED resistor", "Brown-black-red.", "R1", "res-1k"),
      step("trainer", "r2", "R2: 10 kΩ reset pull-up", "Brown-black-orange. It holds RESET high so the chip runs.", "R2", "res-10k"),
      step("trainer", "r3", "R3: 220 Ω blink LED resistor", "Red-red-brown.", "R3", "res-220"),
      step("trainer", "c5", "C5: 100 nF decoupling", "Marked 104, right next to the chip's supply pins.", "C5", "cap-100n"),
      step("trainer", "c3", "C3: 22 pF", "One of the crystal's two load capacitors.", "C3", "cap-22p"),
      step("trainer", "c4", "C4: 22 pF", "The other load capacitor.", "C4", "cap-22p"),
      step("trainer", "y1", "Y1: 16 MHz crystal", "Not polarised.", "Y1", "xtal-16m"),
      step("trainer", "sw1", "SW1: reset button", "Pressing it pulls RESET to ground.", "SW1", "button"),
      step("trainer", "led1", "LED1: green power LED", "Long leg in the square pad.", "LED1", "led-green"),
      step("trainer", "led2", "LED2: red blink LED", "Long leg in the square pad.", "LED2", "led-red"),
      step("trainer", "c1", "C1: 10 µF input capacitor", "Stripe (−) to the round pad.", "C1", "cap-10u"),
      step("trainer", "c2", "C2: 10 µF output capacitor", "Stripe (−) to the round pad.", "C2", "cap-10u"),
      step("trainer", "u2", "U2: 7805 regulator", "IN on the left, metal tab to the back.", "U2", "reg-7805"),
      step("trainer", "u1", "U1: ATmega328P", "Notch matching the socket's notch, on the left.", "U1", "atmega328p"),
      step("trainer", "j1", "Power it", "Plug the 9 V adapter into J1. The green LED lights and the red one blinks.", "J1", "dc-plug-9v"),
    ],
  }],
  evaluate: trainerEvaluate,
  required: ["J1", "U2", "C1", "C2", "R1", "LED1", "C5", "U1", "Y1", "C3", "C4", "R2", "SW1", "R3", "LED2"],
};

// ---------------------------------------------------------------------------------------------
// Split-load consumer unit (distribution board): real devices, real cable sizes, verified checks
// STATUS: training model, PENDING REVIEW BY A REGISTERED ELECTRICIAN; values follow the
// IEC 60364 / BS 7671-style tables in lib/equipment/electrical.ts. Never work on live equipment.
// ---------------------------------------------------------------------------------------------

const ZE = 0.35; // Ω, TN-C-S supply
export const CU_CIRCUITS = [
  { way: "W1", cable: "C1", name: "Kitchen sockets (20 A radial)", loadA: 18, lengthM: 24, lighting: false, sockets: true, rcdSide: true, mcb: [20], csa: [2.5] },
  { way: "W2", cable: "C2", name: "Bedroom sockets (radial)", loadA: 14, lengthM: 32, lighting: false, sockets: true, rcdSide: true, mcb: [16, 20], csa: [2.5] },
  { way: "W3", cable: "C3", name: "Lighting", loadA: 4, lengthM: 30, lighting: true, sockets: false, rcdSide: true, mcb: [6, 10], csa: [1.5] },
  { way: "W4", cable: "C4", name: "Cooker (7 kW)", loadA: 26, lengthM: 12, lighting: false, sockets: false, rcdSide: false, mcb: [32], csa: [4, 6] },
  { way: "W5", cable: "C5", name: "Water heater (3 kW)", loadA: 13, lengthM: 15, lighting: false, sockets: false, rcdSide: false, mcb: [16, 20], csa: [2.5] },
] as const;
const MCBS = [6, 10, 16, 20, 32, 40].map((a) => `mcb-b${a}`);
const CABLES = ["cable-1_5", "cable-2_5", "cable-4", "cable-6", "cable-10"];

function cuEvaluate(a: Assembly) {
  const b = BOARD_BY_ID["consumer-unit"];
  const main = fitted(b, a, "M1", ["main-switch"]);
  const rcd = fitted(b, a, "RCD1", ["rcd-40-30", "rcd-63-100"]);
  const powered = main.status === "ok";
  const rcd30 = rcd.status === "ok" && rcd.part?.type === "rcd-40-30";
  const fns: FunctionResult[] = [];
  fns.push({ id: "main", label: "Main switch (isolation)", slot: "M1", state: powered ? "working" : "not-working", reason: powered ? "Both line and neutral can be isolated for the whole board." : "No main switch: the board cannot be isolated, and the busbars are not fed. Fit the 100 A double-pole switch." });
  fns.push({ id: "rcd", label: "RCD (additional protection, RCD side)", slot: "RCD1", state: !powered ? "no-power" : rcd.status === "missing" ? "not-working" : rcd30 ? "working" : "warning",
    reason: rcd.status === "missing" ? "No RCD: ways 1–3 have no supply." : rcd30 ? "30 mA: trips at 24 ms at 1 × IΔn and 14 ms at 5 × (limits 300 ms / 40 ms). Press T monthly." : "100 mA RCD: protects against fire, not against electric shock. Socket circuits need 30 mA.",
    output: rcd30 && powered ? { reading: "IΔn 30 mA · 24 ms / 14 ms" } : undefined });
  for (const c of CU_CIRCUITS) {
    const m = fitted(b, a, c.way, MCBS), cab = fitted(b, a, c.cable, CABLES);
    const base = { id: c.way, label: `Way ${c.way.slice(1)}: ${c.name}`, slot: c.way };
    if (m.status === "missing" || cab.status === "missing") { fns.push({ ...base, state: "not-working", reason: `${m.status === "missing" ? "No MCB" : "No cable"} fitted for this circuit.` }); continue; }
    const inA = m.part!.ratingA!, csa = cab.part!.csa!;
    const fed = powered && (!c.rcdSide || rcd.status === "ok");
    const d = designCheck(c.loadA, inA, csa, c.lengthM, ZE, c.lighting);
    const r = measure({ id: c.way, name: c.name, mcb: inA, csa, lengthM: c.lengthM, ze: ZE, rcd: c.rcdSide && rcd.status === "ok", fault: "none", loadA: c.loadA });
    const reading = `Zs ${d.zs.toFixed(2)} Ω (max ${maxZsTypeB(inA).toFixed(2)}) · Vd ${d.vdropPct.toFixed(1)} % · R1+R2 ${r.r1r2?.toFixed(2)} Ω`;
    const [ibIn, inIz, vd, zs] = d.checks;
    let state: FunctionResult["state"] = "working", reason = `B${inA} with ${csa} mm²: Ib ${c.loadA} A ≤ In ${inA} A ≤ Iz; voltage drop and Zs within limits.`;
    if (!inIz.pass) { state = "damaged"; reason = `${inIz.label}: FAILS. The cable can overheat before the breaker trips: a fire risk. Use a bigger cable or a smaller breaker.`; }
    else if (!zs.pass) { state = "damaged"; reason = `${zs.label}: FAILS. In an earth fault the breaker would not disconnect within 0.4 s: shock risk.`; }
    else if (!ibIn.pass) { state = "not-working"; reason = `${ibIn.label}: FAILS. The breaker will trip under normal load (nuisance tripping).`; }
    else if (!vd.pass) { state = "warning"; reason = `${vd.label}: FAILS. Appliances at the far end get too little voltage; use a larger cable.`; }
    else if (c.sockets && !rcd30) { state = "warning"; reason = "Socket outlets need 30 mA RCD protection."; }
    if (!fed && state === "working") { state = "no-power"; reason = c.rcdSide && rcd.status !== "ok" ? "Correct, but the RCD side has no supply (fit the RCD)." : "Correct, but the main switch is missing."; }
    fns.push({ ...base, state, reason, output: { reading } });
  }
  return { powered, powerNote: powered ? "Supply: 230 V TN-C-S, Ze 0.35 Ω, via the meter tails and the main switch." : "Meter tails connected, but no main switch: nothing downstream is fed.", functions: fns };
}

const CONSUMER_UNIT: BoardDef = {
  id: "consumer-unit",
  name: "Split-load consumer unit",
  short: "Consumer unit",
  summary: "A domestic distribution board: main switch, a 30 mA RCD protecting the socket and lighting ways, and MCBs. Choose each breaker and cable from the circuit schedule; every circuit is checked for Ib ≤ In ≤ Iz, voltage drop and earth-fault loop impedance.",
  level: "TVET · Electrical",
  width: 300, depth: 220, thickness: 3, colour: "#e6e8ea", silk: "#3f444b", logicVolts: 0,
  nets: [
    { id: "LINE", label: "Line (meter tails)", volts: 230 }, { id: "NEUTRAL", label: "Neutral" }, { id: "EARTH", label: "Main earthing terminal", ground: true },
    ...["W1", "W2", "W3", "W4", "W5", "W6"].map((w) => ({ id: `${w}_OUT`, label: `Way ${w.slice(1)} outgoing` })),
    { id: "RCD_SIDE", label: "RCD-protected busbar" },
  ],
  features: [
    { id: "cu-rail", label: "DIN rail (35 mm top-hat)", detail: "Devices clip onto the rail; a comb busbar along their tops feeds every MCB from the main switch or RCD.", kind: "module", x: -20, z: -45, w: 250, d: 35, h: 1, colour: "#b8bec6" },
    { id: "cu-nbar1", label: "Neutral bar (RCD side)", detail: "Neutrals of ways 1–3 return through the RCD: a neutral on the wrong bar trips it.", kind: "module", x: -45, z: 25, w: 60, d: 8, h: 7, colour: "#c9a227" },
    { id: "cu-nbar2", label: "Neutral bar (main side)", detail: "Neutrals of the non-RCD ways (4–6).", kind: "module", x: 45, z: 25, w: 50, d: 8, h: 7, colour: "#c9a227" },
    { id: "cu-ebar", label: "Earth bar (main earthing terminal)", detail: "Every circuit's protective conductor (green-yellow sleeving) and the main earthing conductor.", kind: "module", x: 0, z: 92, w: 140, d: 8, h: 7, colour: "#a8743a" },
    { id: "cu-tails", label: "Meter tails in (25 mm²)", detail: "Line and neutral from the energy meter: the supply. Only the supply authority may disconnect these.", kind: "module", x: -128, z: -90, w: 20, d: 18, h: 10, colour: "#4a4f57" },
  ],
  slots: [
    { id: "M1", ref: "M1", label: "Main switch", footprint: "din-2", x: -110, z: -45, nets: ["LINE"], intended: ["main-switch"] },
    { id: "RCD1", ref: "RCD1", label: "RCD for ways 1–3", footprint: "din-2", x: -72, z: -45, nets: ["RCD_SIDE"], intended: ["rcd-40-30"] },
    ...CU_CIRCUITS.flatMap((c, i) => {
      const x = c.rcdSide ? -45 + i * 18 : 27 + (i - 3) * 18;
      return [
        { id: c.way, ref: `MCB${i + 1}`, label: `Way ${i + 1}: ${c.name}`, footprint: "din-1" as const, x, z: -45, nets: [`${c.way}_OUT`], intended: c.mcb.map((a) => `mcb-b${a}`), hint: `Load ${c.loadA} A, ${c.lengthM} m run${c.lighting ? ", lighting (3 % voltage-drop limit)" : ""}.` },
        { id: c.cable, ref: `CCT${i + 1}`, label: `Circuit ${i + 1} cable: ${c.name}`, footprint: "cable-te" as const, x, z: 55, nets: [`${c.way}_OUT`], intended: c.csa.map((mm) => `cable-${String(mm).replace(".", "_")}`), hint: `${c.loadA} A design current over ${c.lengthM} m.` },
      ];
    }),
    { id: "W6", ref: "MCB6", label: "Way 6: spare", footprint: "din-1", x: 63, z: -45, nets: ["W6_OUT"], intended: [] },
  ],
  lessons: [{
    id: "cu-fit-out",
    title: "Fit out a split-load consumer unit",
    summary: "Main switch, 30 mA RCD, then a breaker and cable for each circuit on the schedule. Each step completes only when the device is right for that circuit. (Training model, pending review by a registered electrician.)",
    steps: [
      step("consumer-unit", "m1", "Fit the main switch", "Clip the 100 A double-pole main switch onto the rail at M1.", "M1", "main-switch"),
      step("consumer-unit", "rcd", "Fit the 30 mA RCD", "Socket circuits need 30 mA additional protection: fit the 40 A 30 mA RCD at RCD1.", "RCD1", "rcd-40-30"),
      ...CU_CIRCUITS.flatMap((c, i) => [
        step("consumer-unit", `mcb${i}`, `Way ${i + 1}: breaker for ${c.name}`, `Choose In with Ib ≤ In: the design current is ${c.loadA} A.`, c.way, `mcb-b${c.mcb[c.mcb.length - 1]}`, c.mcb.map((a) => `mcb-b${a}`)),
        step("consumer-unit", `cab${i}`, `Way ${i + 1}: cable for ${c.name}`, `Choose a cable with Iz ≥ In and an acceptable voltage drop over ${c.lengthM} m.`, c.cable, `cable-${String(c.csa[c.csa.length - 1]).replace(".", "_")}`, c.csa.map((mm) => `cable-${String(mm).replace(".", "_")}`)),
      ]),
    ],
  }],
  evaluate: (a) => cuEvaluate(a),
  required: ["M1", "RCD1", ...CU_CIRCUITS.flatMap((c) => [c.way, c.cable])],
};

export const HW_BOARDS: BoardDef[] = [UNO, ESP32, PI, TRAINER, CONSUMER_UNIT];
export const BOARD_BY_ID: Record<string, BoardDef> = Object.fromEntries(HW_BOARDS.map((b) => [b.id, b]));

/** Parts that fit at least one slot of the board: the library shows these first. */
export const partsForBoard = (board: BoardDef) => Object.values(HW_PART_BY_TYPE).filter((p) => board.slots.some((s) => s.footprint === p.footprint));

/** The step a learner is on: the first one not yet satisfied by the real assembly. */
export function lessonProgress(board: BoardDef, lessonId: string, a: Assembly) {
  const lesson = board.lessons.find((l) => l.id === lessonId) ?? board.lessons[0];
  const done = lesson.steps.map((s) => s.done(a));
  const current = done.findIndex((d) => !d);
  return { lesson, done, current: current === -1 ? lesson.steps.length : current, complete: current === -1 };
}
