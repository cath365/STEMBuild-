// Maker Studio part library: geometry (for drawing and wiring) and behaviour notes.
// Pin coordinates are relative to the part's top-left corner on the studio canvas.

import { BREADBOARD_PINS, BREADBOARD_SIZE } from "@/lib/studio/breadboard";

export type PinRole = "signal" | "power" | "ground" | "passive";
export type PartPin = { id: string; label: string; x: number; y: number; role: PinRole };
export type PartCategory = "Outputs" | "Displays" | "Inputs" | "Sensors" | "Motion" | "Power" | "Passive" | "Prototyping";
export type Rotation = 0 | 90 | 180 | 270;

export type PartType =
  | "led" | "rgb-led" | "seven-segment" | "buzzer" | "active-buzzer" | "traffic-light"
  | "four-digit" | "oled" | "lcd1602" | "neopixel"
  | "button" | "switch" | "potentiometer" | "tilt-switch" | "joystick" | "keypad" | "rotary-encoder"
  | "light-sensor" | "temp-sensor" | "ultrasonic" | "pir" | "ldr" | "dht22"
  | "ir-obstacle" | "line-sensor" | "flame-sensor" | "sound-sensor" | "hall-sensor" | "soil-moisture" | "gas-sensor"
  | "servo" | "motor-driver" | "vibration-motor" | "relay" | "stepper" | "dc-motor"
  | "mosfet" | "battery" | "l298n"
  | "resistor" | "breadboard";

/** A control shown under the workbench while running, to change what a sensor senses. */
export type PartControl =
  | { kind: "toggle"; prop: string; on: string; off: string }
  | { kind: "range"; prop: string; min: number; max: number; step: number; format: (value: number) => string };

export type PartDefinition = {
  type: PartType;
  name: string;
  category: PartCategory;
  width: number;
  height: number;
  pins: PartPin[];
  summary: string;
  /** How to wire it, in one line. */
  wiring: string;
  defaults?: Record<string, string | number | boolean>;
  control?: PartControl | PartControl[];
  /** Supply voltage range from the module's datasheet, checked against what VCC is wired to. */
  supply?: { min: number; max: number };
  /** Searchable extra words. */
  keywords?: string;
};

/** The 4×4 keypad's keys, row by row. */
export const KEYPAD_KEYS = ["1", "2", "3", "A", "4", "5", "6", "B", "7", "8", "9", "C", "*", "0", "#", "D"];
/** Light-dependent resistor: about 200 kΩ in the dark, 10 kΩ in a room, 1 kΩ in bright light. */
export const ldrOhms = (light: number) => 10 ** (5.3 - 2.3 * Math.max(0, Math.min(1, light)));
export const BATTERY_VOLTS = [3, 4.5, 6, 9];
export const NEOPIXEL_COUNTS = [8, 12, 16];

const row = (ids: [string, string, PinRole][], y: number, startX: number, gap: number): PartPin[] =>
  ids.map(([id, label, role], index) => ({ id, label, role, x: startX + index * gap, y }));

export const PART_DEFINITIONS: PartDefinition[] = [
  { type: "led", name: "LED", category: "Outputs", width: 44, height: 78, pins: [{ id: "anode", label: "+", x: 14, y: 78, role: "signal" }, { id: "cathode", label: "−", x: 30, y: 78, role: "ground" }], summary: "Lights when current flows from + (anode, long leg) to − (cathode). Always needs a series resistor.", wiring: "Pin → resistor → LED + ; LED − → GND", defaults: { colour: "red" } },
  { type: "rgb-led", name: "RGB LED", category: "Outputs", width: 64, height: 82, pins: row([["r", "R", "signal"], ["common", "−", "ground"], ["g", "G", "signal"], ["b", "B", "signal"]], 82, 11, 14), summary: "Three LEDs in one (common cathode). Mix colours with analogWrite on each channel.", wiring: "Each of R, G, B through its own resistor to a PWM pin (~); − to GND" },
  { type: "seven-segment", name: "7-segment display", category: "Outputs", width: 96, height: 124, pins: [...row([["g", "g", "signal"], ["f", "f", "signal"], ["common", "−", "ground"], ["a", "a", "signal"], ["b", "b", "signal"]], 0, 12, 18), ...row([["e", "e", "signal"], ["d", "d", "signal"], ["common2", "−", "ground"], ["c", "c", "signal"], ["dp", "dp", "signal"]], 124, 12, 18)], summary: "Common-cathode digit; this module has a resistor on every segment. Drive a segment HIGH to light it.", wiring: "a–g and dp to digital pins; − to GND" },
  { type: "buzzer", name: "Passive buzzer", category: "Outputs", width: 60, height: 70, pins: [{ id: "plus", label: "+", x: 22, y: 70, role: "signal" }, { id: "minus", label: "−", x: 38, y: 70, role: "ground" }], summary: "Plays the frequency of the square wave on its + pin. Use tone(pin, frequency).", wiring: "+ to a digital pin; − to GND" },
  { type: "button", name: "Push button", category: "Inputs", width: 56, height: 62, pins: [{ id: "a", label: "1", x: 14, y: 62, role: "passive" }, { id: "b", label: "2", x: 42, y: 62, role: "passive" }], summary: "Connects its two legs while held. Press and hold it on the canvas.", wiring: "One leg to a pin, other leg to GND; use pinMode(pin, INPUT_PULLUP)" },
  { type: "switch", name: "Slide switch", category: "Inputs", width: 72, height: 50, pins: row([["a", "A", "passive"], ["common", "C", "passive"], ["b", "B", "passive"]], 50, 14, 22), summary: "Connects the middle pin (C) to A or to B. Click it to slide.", wiring: "C to a pin; A to GND and B to 5V" },
  { type: "potentiometer", name: "Potentiometer", category: "Inputs", width: 76, height: 78, pins: row([["end1", "1", "passive"], ["wiper", "W", "signal"], ["end2", "2", "passive"]], 78, 16, 22), summary: "A voltage divider you can turn. The wiper voltage moves between the two ends.", wiring: "1 to GND, 2 to 5V, W to an analog pin (A0–A5)", defaults: { position: 0.5 } },
  { type: "light-sensor", name: "Light sensor module", category: "Sensors", width: 78, height: 64, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["ao", "AO", "signal"]], 64, 16, 23), summary: "LDR module. AO voltage rises as the light gets brighter.", wiring: "VCC to 5V, GND to GND, AO to an analog pin", defaults: { light: 0.6 } },
  { type: "temp-sensor", name: "TMP36 temperature sensor", category: "Sensors", width: 56, height: 70, pins: row([["vcc", "+Vs", "power"], ["out", "OUT", "signal"], ["gnd", "GND", "ground"]], 70, 10, 18), summary: "Outputs 0.5 V at 0 °C plus 10 mV per °C.", wiring: "+Vs to 5V, GND to GND, OUT to an analog pin", defaults: { celsius: 24 } },
  { type: "ultrasonic", name: "HC-SR04 distance sensor", category: "Sensors", width: 116, height: 70, pins: row([["vcc", "VCC", "power"], ["trig", "TRIG", "signal"], ["echo", "ECHO", "signal"], ["gnd", "GND", "ground"]], 70, 22, 24), summary: "Send a 10 µs pulse on TRIG; ECHO stays HIGH for 58 µs per cm. Read it with pulseIn().", wiring: "VCC to 5V, GND to GND, TRIG and ECHO to digital pins", defaults: { distance: 60 } },
  { type: "pir", name: "PIR motion sensor", category: "Sensors", width: 70, height: 70, pins: row([["vcc", "VCC", "power"], ["out", "OUT", "signal"], ["gnd", "GND", "ground"]], 70, 13, 22), summary: "OUT goes HIGH while it detects movement.", wiring: "VCC to 5V, GND to GND, OUT to a digital pin", defaults: { motion: false } },
  { type: "servo", name: "Micro servo", category: "Motion", width: 88, height: 74, pins: row([["gnd", "GND", "ground"], ["vcc", "V+", "power"], ["signal", "SIG", "signal"]], 74, 22, 22), summary: "Turns to an angle set by the pulse width (about 0.5–2.4 ms). Use the Servo library.", wiring: "GND to GND, V+ to 5V, SIG to a digital pin" },
  { type: "motor-driver", name: "DC motor + driver", category: "Motion", width: 120, height: 84, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["in1", "IN1", "signal"], ["in2", "IN2", "signal"], ["en", "EN", "signal"]], 84, 14, 23), summary: "One H-bridge channel with its motor. IN1/IN2 set direction, PWM on EN sets speed.", wiring: "VCC to 5V, GND to GND, IN1/IN2 to digital pins, EN to a PWM pin (~)" },
  { type: "active-buzzer", name: "Active buzzer", category: "Outputs", width: 60, height: 70, pins: [{ id: "plus", label: "+", x: 22, y: 70, role: "signal" }, { id: "minus", label: "−", x: 38, y: 70, role: "ground" }], summary: "Has its own oscillator: it beeps at one pitch whenever + is HIGH. No tone() needed.", wiring: "+ to a digital pin; − to GND" },
  { type: "traffic-light", name: "Traffic-light module", category: "Outputs", width: 64, height: 120, pins: row([["r", "R", "signal"], ["y", "Y", "signal"], ["g", "G", "signal"], ["gnd", "GND", "ground"]], 120, 11, 14), summary: "Red, yellow and green LEDs with resistors already on the board. Drive each pin HIGH to light it.", wiring: "R, Y, G to digital pins; GND to GND" },
  { type: "tilt-switch", name: "Tilt switch", category: "Inputs", width: 50, height: 62, pins: [{ id: "a", label: "1", x: 15, y: 62, role: "passive" }, { id: "b", label: "2", x: 35, y: 62, role: "passive" }], summary: "A ball inside joins the two legs while it is upright and lets go when tilted.", wiring: "One leg to a pin, the other to GND; use INPUT_PULLUP", defaults: { tilted: false }, control: { kind: "toggle", prop: "tilted", on: "Tilted", off: "Upright" } },
  { type: "joystick", name: "Joystick", category: "Inputs", width: 100, height: 92, pins: row([["gnd", "GND", "ground"], ["vcc", "+5V", "power"], ["vrx", "VRx", "signal"], ["vry", "VRy", "signal"], ["sw", "SW", "signal"]], 92, 14, 18), summary: "Two potentiometers (X and Y) and a push switch. Centre reads about half-scale.", wiring: "GND to GND, +5V to 5V, VRx and VRy to analog pins, SW to a digital pin (INPUT_PULLUP)", defaults: { x: 0.5, y: 0.5, pressed: false } },
  { type: "ir-obstacle", name: "IR obstacle sensor", category: "Sensors", width: 70, height: 66, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["out", "OUT", "signal"]], 66, 13, 22), summary: "Infrared LED and receiver. OUT goes LOW when something is close in front.", wiring: "VCC to 5V, GND to GND, OUT to a digital pin", defaults: { obstacle: false }, control: { kind: "toggle", prop: "obstacle", on: "Obstacle in front", off: "Clear" } },
  { type: "line-sensor", name: "Line sensor", category: "Sensors", width: 70, height: 66, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["do", "DO", "signal"]], 66, 13, 22), summary: "Looks down at the floor. DO goes HIGH over a black line, LOW over a light floor.", wiring: "VCC to 5V, GND to GND, DO to a digital pin", defaults: { black: false }, control: { kind: "toggle", prop: "black", on: "Over the black line", off: "Over the light floor" } },
  { type: "flame-sensor", name: "Flame sensor", category: "Sensors", width: 70, height: 66, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["do", "DO", "signal"]], 66, 13, 22), summary: "Infrared photodiode tuned to flames. DO goes LOW when it sees one.", wiring: "VCC to 5V, GND to GND, DO to a digital pin", defaults: { flame: false }, control: { kind: "toggle", prop: "flame", on: "Flame seen", off: "No flame" } },
  { type: "sound-sensor", name: "Sound sensor", category: "Sensors", width: 70, height: 66, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["do", "DO", "signal"]], 66, 13, 22), summary: "Microphone with a threshold. DO goes HIGH while the sound is loud.", wiring: "VCC to 5V, GND to GND, DO to a digital pin", defaults: { loud: false }, control: { kind: "toggle", prop: "loud", on: "Loud (clap!)", off: "Quiet" } },
  { type: "hall-sensor", name: "Hall (magnet) sensor", category: "Sensors", width: 70, height: 66, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["s", "S", "signal"]], 66, 13, 22), summary: "Senses a magnet without touching it. S goes LOW while a magnet is near.", wiring: "VCC to 5V, GND to GND, S to a digital pin", defaults: { magnet: false }, control: { kind: "toggle", prop: "magnet", on: "Magnet near", off: "No magnet" } },
  { type: "soil-moisture", name: "Soil-moisture sensor", category: "Sensors", width: 60, height: 110, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["aout", "AOUT", "signal"]], 110, 10, 20), summary: "Capacitive probe. AOUT voltage falls as the soil gets wetter.", wiring: "VCC to 5V, GND to GND, AOUT to an analog pin", defaults: { moisture: 0.3 }, control: { kind: "range", prop: "moisture", min: 0, max: 1, step: 0.01, format: (v) => `${Math.round(v * 100)}% wet` } },
  { type: "gas-sensor", name: "Gas sensor (MQ-2)", category: "Sensors", width: 70, height: 72, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["ao", "AO", "signal"]], 72, 13, 22), summary: "Heated sensing element. AO voltage rises with smoke or gas in the air.", wiring: "VCC to 5V, GND to GND, AO to an analog pin", defaults: { gas: 0.1 }, control: { kind: "range", prop: "gas", min: 0, max: 1, step: 0.01, format: (v) => (v < 0.25 ? "Clean air" : v < 0.6 ? "Some smoke" : "Heavy smoke") } },
  { type: "vibration-motor", name: "Vibration motor", category: "Motion", width: 66, height: 66, pins: row([["in", "IN", "signal"], ["vcc", "VCC", "power"], ["gnd", "GND", "ground"]], 66, 12, 21), summary: "Module with its own transistor. Buzzes while IN is HIGH; PWM on IN sets the strength.", wiring: "IN to a digital pin (~ for strength), VCC to 5V, GND to GND" },
  { type: "relay", name: "Relay module", category: "Motion", width: 96, height: 76, pins: row([["vcc", "VCC", "power"], ["gnd", "GND", "ground"], ["in", "IN", "signal"]], 76, 16, 22), summary: "An electromagnet switch with a lamp on its contacts. Most modules switch ON when IN is LOW.", wiring: "VCC to 5V, GND to GND, IN to a digital pin" },
  { type: "four-digit", name: "4-digit display", category: "Displays", width: 200, height: 96, pins: row([["a", "a", "signal"], ["b", "b", "signal"], ["c", "c", "signal"], ["d", "d", "signal"], ["e", "e", "signal"], ["f", "f", "signal"], ["g", "g", "signal"], ["dp", "dp", "signal"], ["d1", "D1", "signal"], ["d2", "D2", "signal"], ["d3", "D3", "signal"], ["d4", "D4", "signal"]], 96, 12, 16), summary: "Four common-cathode digits sharing a–g. Light one digit at a time (its D pin LOW) quickly enough and all four look lit: multiplexing. Segment resistors are on the module.", wiring: "a–g (and dp) to digital pins; D1–D4 to four more digital pins" },
  { type: "oled", name: "OLED 128×64 (I2C)", category: "Displays", width: 120, height: 96, pins: row([["gnd", "GND", "ground"], ["vcc", "VCC", "power"], ["scl", "SCL", "signal"], ["sda", "SDA", "signal"]], 96, 24, 24), summary: "SSD1306 graphics screen at I2C address 0x3C. Draw text and shapes with the Adafruit_SSD1306 library.", wiring: "GND to GND, VCC to 5V, SDA to A4, SCL to A5" },
  { type: "lcd1602", name: "LCD 16×2 (I2C)", category: "Displays", width: 200, height: 86, pins: row([["gnd", "GND", "ground"], ["vcc", "VCC", "power"], ["sda", "SDA", "signal"], ["scl", "SCL", "signal"]], 86, 73, 18), summary: "Two lines of 16 characters with a PCF8574 I2C backpack at address 0x27. Use the LiquidCrystal_I2C library.", wiring: "GND to GND, VCC to 5V, SDA to A4, SCL to A5" },
  { type: "neopixel", name: "NeoPixel ring", category: "Displays", width: 110, height: 118, pins: row([["din", "DIN", "signal"], ["vcc", "5V", "power"], ["gnd", "GND", "ground"]], 118, 33, 22), summary: "Addressable RGB LEDs (WS2812B) controlled through one data pin. Use the Adafruit_NeoPixel library.", wiring: "DIN to a digital pin, 5V to 5V, GND to GND", defaults: { count: 12 } },
  { type: "keypad", name: "4×4 keypad", category: "Inputs", width: 150, height: 176, pins: row([["r1", "R1", "signal"], ["r2", "R2", "signal"], ["r3", "R3", "signal"], ["r4", "R4", "signal"], ["c1", "C1", "signal"], ["c2", "C2", "signal"], ["c3", "C3", "signal"], ["c4", "C4", "signal"]], 176, 19, 16), summary: "16 keys in a grid of 4 rows and 4 columns. A key joins its row wire to its column wire; the Keypad library scans them.", wiring: "R1–R4 and C1–C4 to eight digital pins" },
  { type: "rotary-encoder", name: "Rotary encoder", category: "Inputs", width: 100, height: 82, pins: row([["clk", "CLK", "signal"], ["dt", "DT", "signal"], ["sw", "SW", "signal"], ["vcc", "+", "power"], ["gnd", "GND", "ground"]], 82, 14, 18), summary: "A knob that clicks round forever. CLK and DT pulse in turn as it turns; which one changes first tells the direction. Press it for SW.", wiring: "CLK and DT to digital pins, SW to a digital pin (INPUT_PULLUP), + to 5V, GND to GND", defaults: { turns: 0, pressed: false } },
  { type: "ldr", name: "Photoresistor (LDR)", category: "Sensors", width: 44, height: 72, pins: [{ id: "a", label: "", x: 14, y: 72, role: "passive" }, { id: "b", label: "", x: 30, y: 72, role: "passive" }], summary: "A resistor whose value falls as light gets brighter (about 200 kΩ dark, 1 kΩ bright). Pair it with a 10 kΩ resistor to make a voltage divider.", wiring: "One leg to 5V; the other leg to an analog pin and through a 10 kΩ resistor to GND", defaults: { light: 0.6 }, control: { kind: "range", prop: "light", min: 0, max: 1, step: 0.01, format: (v) => `${Math.round(v * 1000)} lux` } },
  { type: "dht22", name: "DHT22 temp & humidity", category: "Sensors", width: 60, height: 92, pins: row([["vcc", "+", "power"], ["data", "OUT", "signal"], ["gnd", "−", "ground"]], 92, 12, 18), summary: "Digital sensor that sends temperature and humidity as a 40-bit timed pulse train on one wire. Read it with the DHT library.", wiring: "+ to 5V, − to GND, OUT to a digital pin", defaults: { celsius: 24, humidity: 55, model: "DHT22" }, control: [{ kind: "range", prop: "celsius", min: -20, max: 60, step: 0.5, format: (v) => `${v} °C` }, { kind: "range", prop: "humidity", min: 0, max: 100, step: 1, format: (v) => `${v}% RH` }] },
  { type: "stepper", name: "Stepper motor + ULN2003", category: "Motion", width: 140, height: 122, pins: row([["in1", "IN1", "signal"], ["in2", "IN2", "signal"], ["in3", "IN3", "signal"], ["in4", "IN4", "signal"], ["vcc", "+", "power"], ["gnd", "−", "ground"]], 122, 20, 20), summary: "28BYJ-48 geared stepper on its driver board: energise the four coils in order and the shaft moves in exact steps (2048 per turn).", wiring: "IN1–IN4 to digital pins, + to 5V, − to GND. In code: Stepper(2048, IN1, IN3, IN2, IN4)" },
  { type: "dc-motor", name: "DC motor", category: "Motion", width: 80, height: 76, pins: [{ id: "plus", label: "+", x: 28, y: 76, role: "passive" }, { id: "minus", label: "−", x: 52, y: 76, role: "passive" }], summary: "A plain hobby motor. It needs far more current than a pin can give, so switch it with a MOSFET or an L298N driver from a battery.", wiring: "+ to the battery +; − to the MOSFET drain (D); battery − to GND" },
  { type: "mosfet", name: "MOSFET (N-channel)", category: "Power", width: 50, height: 88, pins: row([["g", "G", "signal"], ["d", "D", "passive"], ["s", "S", "ground"]], 88, 11, 14), summary: "Logic-level IRLZ44N: a 5 V gate (G) lets large current flow from drain (D) to source (S). PWM on G sets a motor's speed.", wiring: "G to a PWM pin (~) with 10 kΩ from G to GND; S to GND; D to the motor −" },
  { type: "l298n", name: "L298N motor driver", category: "Motion", width: 210, height: 130, keywords: "h-bridge dual robot car wheels module",
    pins: [...row([["out1", "OUT1", "passive"], ["out2", "OUT2", "passive"], ["out3", "OUT3", "passive"], ["out4", "OUT4", "passive"]], 0, 36, 46), ...row([["vs", "12V", "power"], ["gnd", "GND", "ground"], ["ena", "ENA", "signal"], ["in1", "IN1", "signal"], ["in2", "IN2", "signal"], ["in3", "IN3", "signal"], ["in4", "IN4", "signal"], ["enb", "ENB", "signal"]], 130, 21, 24)],
    summary: "Drives two DC motors both ways from a battery. IN1/IN2 set motor A's direction, IN3/IN4 motor B's. ENA and ENB have jumpers on: full speed until you wire them to PWM pins (~). About 2 V is lost inside the chip.",
    wiring: "Battery + to 12V; battery − and Arduino GND both to GND; IN1–IN4 to digital pins; motors to OUT1/OUT2 and OUT3/OUT4" },
  { type: "battery", name: "Battery pack", category: "Power", width: 96, height: 58, pins: [{ id: "plus", label: "+", x: 26, y: 58, role: "power" }, { id: "minus", label: "−", x: 70, y: 58, role: "ground" }], summary: "Separate power for motors, so they don’t brown out the Arduino. Join its − to the Arduino GND (common ground).", wiring: "+ to the motor +; − to GND", defaults: { volts: 6 } },
  { type: "resistor", name: "Resistor", category: "Passive", width: 96, height: 24, pins: [{ id: "a", label: "", x: 0, y: 12, role: "passive" }, { id: "b", label: "", x: 96, y: 12, role: "passive" }], summary: "Limits current. 220–330 Ω for LEDs; 10 kΩ as a pull-up or pull-down.", wiring: "In series with an LED, or between a pin and GND/5V", defaults: { ohms: 220 } },
  { type: "breadboard", name: "Breadboard (400 holes)", category: "Prototyping", width: BREADBOARD_SIZE.width, height: BREADBOARD_SIZE.height, pins: BREADBOARD_PINS, keywords: "solderless prototype rail strip", summary: "Each numbered column of five holes (a–e, and f–j) is connected inside. The centre gap separates the two halves. The + and − rails run along the edges.", wiring: "Plug LEDs, resistors and buzzers straight into holes, or connect any hole with a jumper wire. Feed the rails from 5V and GND.", defaults: { splitRails: false } },
];

// Datasheet supply ranges for modules that do not run on 3.3 V.
const SUPPLY: Partial<Record<PartType, { min: number; max: number }>> = {
  ultrasonic: { min: 4.5, max: 5.5 }, relay: { min: 4.5, max: 5.5 }, servo: { min: 4.8, max: 6 }, pir: { min: 4.5, max: 20 },
  "gas-sensor": { min: 4.9, max: 5.1 }, "motor-driver": { min: 4.5, max: 5.5 },
};
for (const def of PART_DEFINITIONS) if (SUPPLY[def.type]) def.supply = SUPPLY[def.type];

export const PART_BY_TYPE = Object.fromEntries(PART_DEFINITIONS.map((part) => [part.type, part])) as Record<PartType, PartDefinition>;
export const PART_CATEGORIES: PartCategory[] = ["Prototyping", "Outputs", "Displays", "Inputs", "Sensors", "Motion", "Power", "Passive"];
export const RESISTOR_VALUES = [100, 150, 220, 330, 470, 1000, 2200, 4700, 10_000, 47_000, 100_000];
export const LED_COLOURS = { red: { hex: "#ff3b30", vf: 2.0 }, yellow: { hex: "#ffd60a", vf: 2.1 }, green: { hex: "#30d158", vf: 2.2 }, blue: { hex: "#0a84ff", vf: 3.0 }, white: { hex: "#f5f5f7", vf: 3.0 } } as const;
export type LedColour = keyof typeof LED_COLOURS;

// ---------- Arduino Uno header ----------

export const UNO = { x: 40, y: 300, width: 400, height: 270 } as const;
export const DIGITAL_PINS = Array.from({ length: 14 }, (_, i) => `D${i}`);
export const ANALOG_PINS = Array.from({ length: 6 }, (_, i) => `A${i}`);
export const PWM_PINS = new Set(["D3", "D5", "D6", "D9", "D10", "D11"]);

/** Header pins in board order, with canvas coordinates. GND pins are electrically one node. */
export const UNO_PINS: { id: string; label: string; x: number; y: number }[] = [
  ...["GND_T", "D13", "D12", "D11", "D10", "D9", "D8"].map((id, i) => ({ id, label: id === "GND_T" ? "GND" : id.slice(1), x: UNO.x + 132 + i * 18, y: UNO.y + 16 })),
  ...["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"].map((id, i) => ({ id, label: id.slice(1), x: UNO.x + 270 + i * 15.5, y: UNO.y + 16 })),
  ...["3V3", "5V", "GND_B1", "GND_B2"].map((id, i) => ({ id, label: id.startsWith("GND") ? "GND" : id, x: UNO.x + 150 + i * 18, y: UNO.y + UNO.height - 16 })),
  ...ANALOG_PINS.map((id, i) => ({ id, label: id, x: UNO.x + 256 + i * 18, y: UNO.y + UNO.height - 16 })),
];

export function isGround(unoPin: string) { return unoPin.startsWith("GND"); }

type Positioned = { id: string; type: PartType; x: number; y: number; rot?: Rotation };

/** Width and height of a part on the canvas after rotation. */
export function partBox(part: Positioned) {
  const def = PART_BY_TYPE[part.type];
  const turned = part.rot === 90 || part.rot === 270;
  return { x: part.x, y: part.y, width: turned ? def.height : def.width, height: turned ? def.width : def.height };
}

/**
 * Rotate a point given in the part's own coordinates. The part keeps its top-left corner at
 * (part.x, part.y) after rotation, so the rotated box still starts there.
 */
export function rotateLocal(x: number, y: number, w: number, h: number, rot: Rotation = 0) {
  if (rot === 90) return { x: h - y, y: x };
  if (rot === 180) return { x: w - x, y: h - y };
  if (rot === 270) return { x: y, y: w - x };
  return { x, y };
}

/** SVG transform that draws a part's artwork (in its own coordinates) rotated in place. */
export function partTransform(part: Positioned) {
  const def = PART_BY_TYPE[part.type];
  const rot = part.rot ?? 0;
  if (rot === 90) return `translate(${part.x + def.height} ${part.y}) rotate(90)`;
  if (rot === 180) return `translate(${part.x + def.width} ${part.y + def.height}) rotate(180)`;
  if (rot === 270) return `translate(${part.x} ${part.y + def.width}) rotate(270)`;
  return `translate(${part.x} ${part.y})`;
}

export function pinPosition(endpoint: string, parts: Positioned[]) {
  const [owner, pinId] = endpoint.split(":");
  if (owner === "uno") {
    const pin = UNO_PINS.find((p) => p.id === pinId);
    return pin ? { x: pin.x, y: pin.y } : null;
  }
  const part = parts.find((p) => p.id === owner);
  if (!part) return null;
  const def = PART_BY_TYPE[part.type];
  const pin = def.pins.find((p) => p.id === pinId);
  if (!pin) return null;
  const r = rotateLocal(pin.x, pin.y, def.width, def.height, part.rot);
  return { x: part.x + r.x, y: part.y + r.y };
}

/** Which way a wire should leave a pin (outward from the part), accounting for rotation. */
export function pinDirection(endpoint: string, parts: Positioned[]) {
  const [owner, pinId] = endpoint.split(":");
  if (owner === "uno") return (UNO_PINS.find((p) => p.id === pinId)?.y ?? 0) < UNO.y + 40 ? { x: 0, y: -1 } : { x: 0, y: 1 };
  const part = parts.find((p) => p.id === owner);
  if (!part) return { x: 0, y: 1 };
  if (part.type === "breadboard") return { x: 0, y: -1 };
  const def = PART_BY_TYPE[part.type], pin = def.pins.find((p) => p.id === pinId);
  if (!pin) return { x: 0, y: 1 };
  const local = pin.x <= 0 ? { x: -1, y: 0 } : pin.x >= def.width ? { x: 1, y: 0 } : pin.y <= 0 ? { x: 0, y: -1 } : { x: 0, y: 1 };
  const rot = part.rot ?? 0;
  const v = (x: number, y: number) => ({ x: x + 0, y: y + 0 });   // + 0 turns -0 into 0
  if (rot === 90) return v(-local.y, local.x);
  if (rot === 180) return v(-local.x, -local.y);
  if (rot === 270) return v(local.y, -local.x);
  return local;
}

/** Every pin on the canvas with its absolute position, for snapping and hit testing. */
export function allPins(parts: Positioned[]) {
  const out: { endpoint: string; x: number; y: number }[] = UNO_PINS.map((p) => ({ endpoint: `uno:${p.id}`, x: p.x, y: p.y }));
  for (const part of parts) for (const pin of PART_BY_TYPE[part.type].pins) {
    const pos = pinPosition(`${part.id}:${pin.id}`, parts)!;
    out.push({ endpoint: `${part.id}:${pin.id}`, ...pos });
  }
  return out;
}
