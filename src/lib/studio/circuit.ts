// Maker Studio circuit model: nets from wires, then per-frame part behaviour from the emulated board.
// Pure functions so the whole electrical model is unit-testable without a browser.
import { KEYPAD_KEYS, LED_COLOURS, PART_BY_TYPE, isGround, ldrOhms, pinPosition, type LedColour, type PartType, type Rotation } from "@/lib/studio/parts";
import type { DisplayPin } from "@/lib/studio/devices";
import { breadboardGroups } from "@/lib/studio/breadboard";
import { L298, type MotorDrive } from "@/lib/robotics/drivetrain";

export type PlacedPart = { id: string; type: PartType; x: number; y: number; rot?: Rotation; props: Record<string, string | number | boolean> };
export type WireRoute = "curve" | "straight" | "orthogonal";
/** A wire always joins two real pins (`partId:pinId` or `uno:PIN`). Bend points only change how it is drawn. */
export type StudioWire = { id: string; a: string; b: string; colour: string; route?: WireRoute; points?: { x: number; y: number }[] };
export type StudioDoc = { version: 1; parts: PlacedPart[]; wires: StudioWire[]; code: string; name?: string };

/** Distance (canvas units) within which a part's leg counts as plugged into a breadboard hole. */
export const INSERT_TOLERANCE = 3;

/**
 * Part legs that sit in breadboard holes: [part pin, hole] pairs. Derived from positions every
 * time, so moving a part out of the breadboard really disconnects it, as on a real bench.
 */
export function insertedLegs(parts: PlacedPart[]): [string, string][] {
  const boards = parts.filter((p) => p.type === "breadboard");
  if (!boards.length) return [];
  const holes = boards.flatMap((b) => PART_BY_TYPE.breadboard.pins.map((pin) => ({ endpoint: `${b.id}:${pin.id}`, ...pinPosition(`${b.id}:${pin.id}`, parts)! })));
  const out: [string, string][] = [];
  for (const part of parts) {
    if (part.type === "breadboard") continue;
    for (const pin of PART_BY_TYPE[part.type].pins) {
      const pos = pinPosition(`${part.id}:${pin.id}`, parts)!;
      const hole = holes.find((h) => Math.abs(h.x - pos.x) <= INSERT_TOLERANCE && Math.abs(h.y - pos.y) <= INSERT_TOLERANCE);
      if (hole) out.push([`${part.id}:${pin.id}`, hole.endpoint]);
    }
  }
  return out;
}

export type PinMode = "output" | "input" | "pullup";
export type BoardSnapshot = { duty: number[]; mode: PinMode[]; freq: number[]; pulseUs: number[] };
export const IDLE_BOARD: BoardSnapshot = { duty: Array(14).fill(0), mode: Array(14).fill("input"), freq: Array(14).fill(0), pulseUs: Array(14).fill(0) };

export type Warning = { level: "error" | "warning" | "info"; message: string; partId?: string };

const unoEndpoint = (pin: string) => `uno:${isGround(pin) ? "GND" : pin}`;
const normalize = (endpoint: string) => endpoint.startsWith("uno:") ? unoEndpoint(endpoint.slice(4)) : endpoint;
const pinIndex = (pin: string) => Number(pin.slice(1));

// ---------- Nets ----------

export type Nets = {
  of: (endpoint: string) => string;
  info: Map<string, { pins: string[]; gnd: boolean; v5: boolean; v33: boolean }>;
  resistors: { id: string; a: string; b: string; ohms: number }[];
};

export function buildNets(doc: Pick<StudioDoc, "parts" | "wires">, pressed: ReadonlySet<string> = new Set()): Nets {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = parent.get(x) ?? x;
    if (root !== x) { root = find(root); parent.set(x, root); }
    return root;
  };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };

  for (const wire of doc.wires) union(normalize(wire.a), normalize(wire.b));
  for (const part of doc.parts) {
    if (part.type === "button" && pressed.has(part.id)) union(`${part.id}:a`, `${part.id}:b`);
    if (part.type === "switch") union(`${part.id}:common`, `${part.id}:${part.props.position === "b" ? "b" : "a"}`);
    if (part.type === "seven-segment") union(`${part.id}:common`, `${part.id}:common2`);
    if (part.type === "tilt-switch" && !part.props.tilted) union(`${part.id}:a`, `${part.id}:b`);   // the ball joins the legs while upright
    if (part.type === "breadboard") for (const group of breadboardGroups(Boolean(part.props.splitRails))) for (let i = 1; i < group.length; i++) union(`${part.id}:${group[0]}`, `${part.id}:${group[i]}`);
  }
  for (const [leg, hole] of insertedLegs(doc.parts)) union(leg, hole);

  const info: Nets["info"] = new Map();
  const touch = (endpoint: string) => {
    const root = find(endpoint);
    if (!info.has(root)) info.set(root, { pins: [], gnd: false, v5: false, v33: false });
    return info.get(root)!;
  };
  const unoPins = new Set(doc.wires.flatMap((w) => [w.a, w.b]).filter((e) => e.startsWith("uno:")).map(normalize));
  for (const endpoint of unoPins) {
    const net = touch(endpoint);
    const pin = endpoint.slice(4);
    if (pin === "GND") net.gnd = true;
    else if (pin === "5V") net.v5 = true;
    else if (pin === "3V3") net.v33 = true;
    else net.pins.push(pin);
  }
  // A photoresistor is a resistor whose value depends on the light.
  const resistors = doc.parts.filter((p) => p.type === "resistor" || p.type === "ldr").map((p) => ({ id: p.id, a: find(`${p.id}:a`), b: find(`${p.id}:b`), ohms: p.type === "ldr" ? ldrOhms(Number(p.props.light ?? 0.6)) : Number(p.props.ohms ?? 220) }));
  return { of: (endpoint) => find(normalize(endpoint)), info, resistors };
}

// ---------- Electrical helpers ----------

type Source = { volts: number; duty: number; pin?: string; rail?: "5V" | "3V3" | "GND" };

/** What drives a net: a power rail or an Arduino pin configured as OUTPUT. */
function netSource(nets: Nets, net: string, board: BoardSnapshot): Source | null {
  const info = nets.info.get(net);
  if (!info) return null;
  if (info.gnd) return { volts: 0, duty: 0, rail: "GND" };
  if (info.v5) return { volts: 5, duty: 1, rail: "5V" };
  if (info.v33) return { volts: 3.3, duty: 1, rail: "3V3" };
  const output = info.pins.find((pin) => pin.startsWith("D") && board.mode[pinIndex(pin)] === "output");
  return output ? { volts: 5, duty: board.duty[pinIndex(output)], pin: output } : null;
}

/** Lowest-resistance route from a net, through resistors, to a net matching `accept` (never through `avoid`). */
function routeTo(nets: Nets, start: string, accept: (net: string) => boolean, avoid?: string): { net: string; ohms: number } | null {
  const best = new Map<string, number>([[start, 0]]);
  const queue: string[] = [start];
  let found: { net: string; ohms: number } | null = null;
  while (queue.length) {
    queue.sort((x, y) => best.get(x)! - best.get(y)!);
    const net = queue.shift()!;
    const ohms = best.get(net)!;
    if (accept(net)) { if (!found || ohms < found.ohms) found = { net, ohms }; continue; }
    for (const r of nets.resistors) {
      const next = r.a === net ? r.b : r.b === net ? r.a : null;
      if (next === null || next === net || next === avoid) continue;
      const total = ohms + r.ohms;
      if (total < (best.get(next) ?? Infinity)) { best.set(next, total); queue.push(next); }
    }
  }
  return found;
}

const isRail = (nets: Nets, net: string, rail: "gnd" | "v5") => Boolean(nets.info.get(net)?.[rail]);

const railOf = (nets: Nets, net: string) => { const i = nets.info.get(net); return i?.v5 ? 5 : i?.v33 ? 3.3 : i?.gnd ? 0 : undefined; };

/**
 * Voltage on a net that only resistors (and photoresistors) connect to the power rails: each route to
 * a rail is a conductance, as in a voltage divider. Undefined when no resistor reaches a rail.
 */
export function dividerVolts(nets: Nets, net: string): number | undefined {
  let conductance = 0, current = 0;
  for (const r of nets.resistors) {
    const other = r.a === net ? r.b : r.b === net ? r.a : null;
    if (other === null || other === net) continue;
    const route = routeTo(nets, other, (n) => railOf(nets, n) !== undefined, net);
    if (!route) continue;
    const ohms = r.ohms + route.ohms;
    conductance += 1 / ohms;
    current += railOf(nets, route.net)! / ohms;
  }
  return conductance > 0 ? current / conductance : undefined;
}

/** The Arduino digital pin number on a net, if any. */
function boardPin(nets: Nets, net: string) {
  const pin = nets.info.get(net)?.pins.find((p) => p.startsWith("D"));
  return pin ? pinIndex(pin) : null;
}

/**
 * Powered from a battery pack: V+ on the pack's +, and the pack's − sharing the Arduino's GND
 * (a common ground, so the control signal has a reference). How servos and motors should be fed.
 */
function batteryPowered(doc: Pick<StudioDoc, "parts">, nets: Nets, partId: string) {
  const vcc = nets.of(`${partId}:vcc`), gnd = nets.of(`${partId}:gnd`);
  return doc.parts.some((b) => b.type === "battery" && nets.of(`${b.id}:plus`) === vcc && nets.of(`${b.id}:minus`) === gnd && isRail(nets, gnd, "gnd"));
}

function powered(nets: Nets, partId: string) {
  return (isRail(nets, nets.of(`${partId}:vcc`), "v5") || Boolean(nets.info.get(nets.of(`${partId}:vcc`))?.v33)) && isRail(nets, nets.of(`${partId}:gnd`), "gnd");
}

// Sensor modules with a comparator output: which pin they drive, the prop that triggers them,
// and whether the output goes LOW (most IR and flame modules) or HIGH when triggered.
const DIGITAL_MODULES: Partial<Record<PartType, { pin: string; prop: string; activeLow: boolean }>> = {
  "ir-obstacle": { pin: "out", prop: "obstacle", activeLow: true },
  "line-sensor": { pin: "do", prop: "black", activeLow: false },
  "flame-sensor": { pin: "do", prop: "flame", activeLow: true },
  "sound-sensor": { pin: "do", prop: "loud", activeLow: false },
  "hall-sensor": { pin: "s", prop: "magnet", activeLow: true },
};
// Analog modules: output voltage as a fraction of their supply.
const ANALOG_MODULES: Partial<Record<PartType, { pin: string; fraction: (props: PlacedPart["props"]) => number }>> = {
  "soil-moisture": { pin: "aout", fraction: (p) => 0.82 - 0.56 * Number(p.moisture ?? 0.3) },   // wetter = lower
  "gas-sensor": { pin: "ao", fraction: (p) => 0.06 + 0.84 * Number(p.gas ?? 0.1) },
};

function supplyVolts(nets: Nets, partId: string) {
  return nets.info.get(nets.of(`${partId}:vcc`))?.v5 ? 5 : 3.3;
}

function attached(doc: Pick<StudioDoc, "wires" | "parts">, partId: string) {
  return doc.wires.some((w) => w.a.startsWith(`${partId}:`) || w.b.startsWith(`${partId}:`)) || insertedLegs(doc.parts).some(([leg]) => leg.startsWith(`${partId}:`));
}

// ---------- Per-frame simulation ----------

export type PartView = {
  brightness?: number;
  colour?: string;
  channels?: { r: number; g: number; b: number };
  segments?: Record<string, number>;
  frequency?: number;
  angle?: number;
  speed?: number;
  direction?: -1 | 0 | 1;
  burnt?: boolean;
  powered?: boolean;
  /** DC motor: how the circuit drives it, for the motor model (robotics/drivetrain.ts). */
  drive?: MotorDrive;
  /** 4-digit display: brightness of segments a–g, dp for each digit. */
  digits?: number[][];
  /** OLED: SVG path of the lit pixels. */
  screen?: string;
  /** Character LCD: its two lines of text. */
  lines?: string[];
  backlight?: boolean;
  /** NeoPixels: CSS colour of each LED ("" = off). */
  pixels?: string[];
};

export type UltrasonicLink = { partId: string; trigPin: number; echoPin: number; distanceCm: number };
export type DhtLink = { partId: string; pin: number; model: "DHT22" | "DHT11"; celsius: number; humidity: number };
export type I2cLink = { partId: string; address: number; kind: "ssd1306" | "lcd1602" };
export type NeopixelLink = { partId: string; pin: number; count: number };
export type StepperLink = { partId: string; pins: number[] };
export type MultiplexLink = { partId: string; segmentPins: DisplayPin[]; digitPins: DisplayPin[] };

export type SimResult = {
  views: Record<string, PartView>;
  digitalInputs: Record<number, boolean>;
  analogVolts: number[];
  ultrasonic: UltrasonicLink[];
  /** Pins read through a keypad, and the pairs a held key joins. */
  keypad: { managed: number[]; links: { a: number; b: number }[] };
  dht: DhtLink[];
  i2c: I2cLink[];
  neopixels: NeopixelLink[];
  steppers: StepperLink[];
  multiplex: MultiplexLink[];
  warnings: Warning[];
  burnt: string[];
};

export const I2C_ADDRESS = { oled: 0x3c, lcd1602: 0x27 } as const;
export const FOUR_DIGIT_SEGMENTS = ["a", "b", "c", "d", "e", "f", "g", "dp"];

/**
 * Computes what every part does for the current board state, and what the board's inputs see.
 * `previous` carries state that persists between frames (servo angle, burnt LEDs).
 */
export function simulate(doc: Pick<StudioDoc, "parts" | "wires">, nets: Nets, board: BoardSnapshot, previous: { angles: Record<string, number>; burnt: ReadonlySet<string> } = { angles: {}, burnt: new Set() }): SimResult {
  const views: Record<string, PartView> = {};
  const warnings: Warning[] = [];
  const burnt = new Set(previous.burnt);
  const digitalInputs: Record<number, boolean> = {};
  const analogVolts = [0, 0, 0, 0, 0, 0];
  const ultrasonic: UltrasonicLink[] = [];
  const keypad: SimResult["keypad"] = { managed: [], links: [] };
  const dht: DhtLink[] = [], i2c: I2cLink[] = [], neopixels: NeopixelLink[] = [], steppers: StepperLink[] = [], multiplex: MultiplexLink[] = [];
  const name = (partId: string) => PART_BY_TYPE[doc.parts.find((p) => p.id === partId)!.type].name;
  const pinAt = (partId: string, pin: string) => boardPin(nets, nets.of(`${partId}:${pin}`));
  const noPower = (partId: string, message = `${name(partId)} has no power: wire VCC to 5V and GND to GND.`) => { if (attached(doc, partId)) warnings.push({ level: "warning", partId, message }); };

  // Net-level problems: shorts and fighting outputs.
  for (const [, info] of nets.info) {
    const outputs = info.pins.filter((pin) => pin.startsWith("D") && board.mode[pinIndex(pin)] === "output");
    if (info.gnd && (info.v5 || info.v33)) warnings.push({ level: "error", message: "Short circuit: 5V is wired straight to GND. A real board would reset or be damaged." });
    if (outputs.length > 1) warnings.push({ level: "error", message: `${outputs.join(" and ")} are both outputs on the same wire. If one goes HIGH while the other is LOW, it is a short circuit.` });
    for (const pin of outputs) {
      if (info.gnd && board.duty[pinIndex(pin)] > 0.01) warnings.push({ level: "error", message: `${pin} is driven HIGH but wired directly to GND: a short circuit through the pin.` });
      if ((info.v5 || info.v33) && board.duty[pinIndex(pin)] < 0.99) warnings.push({ level: "error", message: `${pin} is driven LOW but wired directly to 5V: a short circuit through the pin.` });
    }
  }

  // Analog voltages produced by parts, by net.
  const netVolts = new Map<string, number>();
  const digitalDrive = new Map<string, boolean>();
  const railVolts = (net: string) => { const i = nets.info.get(net); return i?.v5 ? 5 : i?.v33 ? 3.3 : i?.gnd ? 0 : undefined; };

  for (const part of doc.parts) {
    const p = part.props;
    switch (part.type) {
      case "potentiometer": {
        const v1 = railVolts(nets.of(`${part.id}:end1`)), v2 = railVolts(nets.of(`${part.id}:end2`));
        if (v1 !== undefined && v2 !== undefined) netVolts.set(nets.of(`${part.id}:wiper`), v1 + Number(p.position ?? 0.5) * (v2 - v1));
        else if (attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Potentiometer: connect one end to GND and the other to 5V, then read the middle pin (W)." });
        break;
      }
      case "light-sensor":
      case "temp-sensor":
      case "pir": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        if (!isPowered) { if (attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: `${name(part.id)} has no power: wire VCC to 5V and GND to GND.` }); break; }
        if (part.type === "light-sensor") netVolts.set(nets.of(`${part.id}:ao`), 5 * Number(p.light ?? 0.6));
        if (part.type === "temp-sensor") netVolts.set(nets.of(`${part.id}:out`), Math.max(0, 0.5 + Number(p.celsius ?? 24) * 0.01));
        if (part.type === "pir") { const out = nets.of(`${part.id}:out`); digitalDrive.set(out, Boolean(p.motion)); netVolts.set(out, p.motion ? 5 : 0); }
        break;
      }
      case "ir-obstacle": case "line-sensor": case "flame-sensor": case "sound-sensor": case "hall-sensor":
      case "soil-moisture": case "gas-sensor": case "joystick": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        if (!isPowered) { if (attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: `${name(part.id)} has no power: wire VCC to 5V and GND to GND.` }); break; }
        const supply = supplyVolts(nets, part.id);
        const digital = DIGITAL_MODULES[part.type], analog = ANALOG_MODULES[part.type];
        if (digital) {
          const out = nets.of(`${part.id}:${digital.pin}`);
          const level = Boolean(p[digital.prop]) !== digital.activeLow;
          digitalDrive.set(out, level);
          netVolts.set(out, level ? supply : 0);
        }
        if (analog) netVolts.set(nets.of(`${part.id}:${analog.pin}`), supply * Math.max(0, Math.min(1, analog.fraction(p))));
        if (part.type === "joystick") {
          netVolts.set(nets.of(`${part.id}:vrx`), supply * Number(p.x ?? 0.5));
          netVolts.set(nets.of(`${part.id}:vry`), supply * Number(p.y ?? 0.5));
          if (p.pressed) { const sw = nets.of(`${part.id}:sw`); digitalDrive.set(sw, false); netVolts.set(sw, 0); }   // the switch pulls SW to GND
        }
        break;
      }
      case "rotary-encoder": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        if (!isPowered) { noPower(part.id, "Rotary encoder has no power: wire + to 5V and GND to GND."); break; }
        // The module's pull-up resistors hold CLK and DT HIGH between clicks.
        for (const pin of ["clk", "dt"]) { const net = nets.of(`${part.id}:${pin}`); digitalDrive.set(net, true); netVolts.set(net, 5); }
        if (p.pressed) { const sw = nets.of(`${part.id}:sw`); digitalDrive.set(sw, false); netVolts.set(sw, 0); }
        break;
      }
      case "keypad": {
        const rows = [1, 2, 3, 4].map((i) => pinAt(part.id, `r${i}`)), cols = [1, 2, 3, 4].map((i) => pinAt(part.id, `c${i}`));
        for (const pin of [...rows, ...cols]) if (pin !== null && !keypad.managed.includes(pin)) keypad.managed.push(pin);
        const index = KEYPAD_KEYS.indexOf(String(p.key ?? ""));
        const row = rows[Math.floor(index / 4)], col = cols[index % 4];
        if (index >= 0 && row != null && col != null) keypad.links.push({ a: row, b: col });
        if (attached(doc, part.id) && [...rows, ...cols].some((pin) => pin === null)) warnings.push({ level: "info", partId: part.id, message: "Keypad: wire all eight pins (R1–R4, C1–C4) to digital pins so every key can be read." });
        break;
      }
      case "dht22": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        if (!isPowered) { noPower(part.id, "DHT22 has no power: wire + to 5V and − to GND."); break; }
        const pin = pinAt(part.id, "data");
        if (pin !== null) dht.push({ partId: part.id, pin, model: p.model === "DHT11" ? "DHT11" : "DHT22", celsius: Number(p.celsius ?? 24), humidity: Number(p.humidity ?? 55) });
        else if (attached(doc, part.id)) warnings.push({ level: "info", partId: part.id, message: "DHT22: wire OUT to a digital pin." });
        break;
      }
      case "ultrasonic": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        const trig = nets.info.get(nets.of(`${part.id}:trig`))?.pins.find((pin) => pin.startsWith("D"));
        const echo = nets.info.get(nets.of(`${part.id}:echo`))?.pins.find((pin) => pin.startsWith("D"));
        if (!isPowered) { if (attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "HC-SR04 has no power: wire VCC to 5V and GND to GND." }); break; }
        if (trig && echo) ultrasonic.push({ partId: part.id, trigPin: pinIndex(trig), echoPin: pinIndex(echo), distanceCm: Number(p.distance ?? 60) });
        else warnings.push({ level: "info", partId: part.id, message: "HC-SR04: wire TRIG and ECHO to two digital pins." });
        break;
      }
    }
  }

  // Board inputs.
  for (let index = 2; index < 14; index++) {
    if (board.mode[index] === "output") continue;
    const net = nets.of(`uno:D${index}`);
    if (!nets.info.has(net)) { digitalInputs[index] = board.mode[index] === "pullup"; continue; }
    const rail = railVolts(net);
    const other = netSource(nets, net, board);
    let level: boolean | null = rail !== undefined ? rail > 1.5 : digitalDrive.has(net) ? digitalDrive.get(net)! : other?.pin && other.pin !== `D${index}` ? other.duty > 0.5 : null;
    if (level === null) {
      // Pull-up / pull-down resistors, or a divider such as a photoresistor with a fixed resistor.
      const volts = dividerVolts(nets, net);
      if (volts !== undefined) level = volts > 2.5;
    }
    if (level === null) {
      level = board.mode[index] === "pullup";
      const usedByButton = doc.parts.some((part) => (part.type === "button" || part.type === "switch") && ["a", "b", "common"].some((pin) => nets.of(`${part.id}:${pin}`) === net));
      if (board.mode[index] === "input" && usedByButton) warnings.push({ level: "warning", message: `D${index} is floating while the button is released: use INPUT_PULLUP, or add a 10 kΩ pull-down resistor to GND.` });
    }
    digitalInputs[index] = level;
  }
  // ECHO, DHT data and keypad pins are driven with microsecond timing by the emulator, never by the
  // per-frame inputs.
  for (const link of ultrasonic) delete digitalInputs[link.echoPin];
  for (const sensor of dht) delete digitalInputs[sensor.pin];
  for (const pin of keypad.managed) delete digitalInputs[pin];
  for (let channel = 0; channel < 6; channel++) {
    const net = nets.of(`uno:A${channel}`);
    const rail = railVolts(net);
    analogVolts[channel] = rail ?? netVolts.get(net) ?? dividerVolts(nets, net) ?? 0;
  }

  // Outputs.
  const driver = (n: string) => { const s = netSource(nets, n, board); return Boolean(s && s.rail !== "GND"); };
  const sink = (n: string) => { const s = netSource(nets, n, board); return Boolean(s && (s.rail === "GND" || s.pin)); };
  const ledLevel = (anodeNet: string, cathodeNet: string, vf: number, id: string, label: string) => {
    const up = routeTo(nets, anodeNet, driver);
    const down = routeTo(nets, cathodeNet, sink);
    if (!up || !down) {
      if (routeTo(nets, anodeNet, (n) => isRail(nets, n, "gnd")) && routeTo(nets, cathodeNet, driver)) warnings.push({ level: "warning", partId: id, message: `${label} looks reversed: + (anode, long leg) goes towards the pin or 5V, − towards GND.` });
      else if (up && !down) warnings.push({ level: "warning", partId: id, message: `${label}: connect − to GND so current can flow.` });
      return 0;
    }
    const src = netSource(nets, up.net, board)!, snk = netSource(nets, down.net, board)!;
    const on = src.duty * (snk.rail === "GND" ? 1 : 1 - snk.duty);
    const ohms = up.ohms + down.ohms;
    if (on <= 0.001 || src.volts <= vf) return 0;
    if (ohms < 1) {
      burnt.add(id);
      return 0;
    }
    const current = (src.volts - vf) / (ohms + 15);
    if (current > 0.025) warnings.push({ level: "warning", partId: id, message: `${label} current is ${(current * 1000).toFixed(0)} mA, above the 20 mA safe limit. Use a 220 Ω resistor or larger.` });
    return Math.min(1, current / 0.012) * on;
  };

  // ----- Motors switched by a MOSFET from a battery (or the 5V rail) -----
  const gndNet = nets.of("uno:GND");
  const batteries = doc.parts.filter((b) => b.type === "battery");
  /** Fraction of the time a MOSFET's gate is driven HIGH (null when nothing drives it). */
  const gateDrive = (mosfetId: string) => {
    const src = netSource(nets, nets.of(`${mosfetId}:g`), board);
    if (!src) return null;
    return src.rail === "GND" ? 0 : src.rail ? 1 : src.duty;
  };
  /** What powers a motor terminal, and which net its current must return to. */
  const supplyOn = (net: string): { volts: number; duty: number; ground: string; pin?: string; battery?: string } | null => {
    const info = nets.info.get(net);
    if (info?.v5) return { volts: 5, duty: 1, ground: gndNet };
    if (info?.v33) return { volts: 3.3, duty: 1, ground: gndNet };
    const battery = batteries.find((b) => nets.of(`${b.id}:plus`) === net);
    if (battery) return { volts: Number(battery.props.volts ?? 6), duty: 1, ground: nets.of(`${battery.id}:minus`), battery: battery.id };
    const src = netSource(nets, net, board);
    return src?.pin ? { volts: 5, duty: src.duty, ground: gndNet, pin: src.pin } : null;
  };
  /** How much of the time the other terminal is connected back to `ground`. */
  const returnPath = (net: string, ground: string, motorId: string): { on: number; mosfet?: string; pin?: string } => {
    if (net === ground) return { on: 1 };
    for (const m of doc.parts.filter((q) => q.type === "mosfet" && nets.of(`${q.id}:d`) === net)) {
      const source = nets.of(`${m.id}:s`);
      if (source === ground) return { on: gateDrive(m.id) ?? 0, mosfet: m.id };
      if (source === gndNet) warnings.push({ level: "warning", partId: motorId, message: "Join the battery − to GND. The MOSFET switches to the Arduino’s GND, so without a common ground the motor current has no way back to the battery." });
    }
    if (net === gndNet && ground !== gndNet) warnings.push({ level: "warning", partId: motorId, message: "Join the battery − to GND, or the motor current has no way back to the battery." });
    const src = netSource(nets, net, board);
    if (src?.pin && ground === gndNet) return { on: 1 - src.duty, pin: src.pin };
    return { on: 0 };
  };
  // ----- L298N: two H-bridges. Each output copies its input while its bridge is enabled. -----
  const l298 = new Map(doc.parts.filter((d) => d.type === "l298n").map((d) => {
    const net = (pin: string) => nets.of(`${d.id}:${pin}`);
    const battery = batteries.find((b) => nets.of(`${b.id}:plus`) === net("vs") && nets.of(`${b.id}:minus`) === net("gnd"));
    const volts = Number(battery?.props.volts ?? 6);
    const shared = isRail(nets, net("gnd"), "gnd");
    const level = (pin: string) => netSource(nets, net(pin), board)?.duty ?? null;
    const warn = (message: string, kind: Warning["level"] = "warning") => { if (attached(doc, d.id)) warnings.push({ level: kind, partId: d.id, message }); };
    if (!battery) warn("L298N has no motor power: battery + to its 12V terminal and battery − to its GND.");
    else if (volts < L298.minSupply) warn(`L298N needs at least ${L298.minSupply} V on its 12V terminal (datasheet); this battery gives ${volts} V, so the motors will not run. Use 4 AA cells (6 V) or more.`);
    if (!shared) warn("L298N and Arduino do not share a ground, so the driver cannot read IN1–IN4. Wire the L298N GND to an Arduino GND as well as to the battery −.");
    const on = Boolean(battery) && volts >= L298.minSupply && shared;
    const enabled = (pin: string) => (nets.info.get(net(pin)) ? level(pin) ?? 0 : 1);   // nothing wired: the jumper is on
    const en = { a: enabled("ena"), b: enabled("enb") };
    views[d.id] = { powered: on };
    const out = (n: number) => ({ net: net(`out${n}`), driver: d.id, high: level(`in${n}`) ?? 0, en: n < 3 ? en.a : en.b });
    return [d.id, { on, volts, battery: battery?.id ?? null, outs: [1, 2, 3, 4].map(out) }] as const;
  }));
  const bridgeOut = (net: string) => { for (const d of l298.values()) for (const o of d.outs) if (o.net === net) return o; return null; };

  const motorView = (id: string): PartView => {
    const plus = nets.of(`${id}:plus`), minus = nets.of(`${id}:minus`);
    const a = bridgeOut(plus), b = bridgeOut(minus);
    if (a && b && plus !== minus && a.driver === b.driver) {
      const d = l298.get(a.driver)!;
      const en = d.on ? Math.min(a.en, b.en) : 0, net = (a.high - b.high) * en;
      const direction = net > 0.01 ? 1 : net < -0.01 ? -1 : 0;
      return { speed: Math.abs(net) * Math.max(0, Math.min(1, (d.volts - L298.dropVolts) / 6)), direction, powered: d.on, drive: { duty: net, brake: Math.max(0, en - Math.abs(net)), volts: d.volts, battery: d.battery, via: "l298n" } };
    }
    if (a || b) {
      warnings.push({ level: "warning", partId: id, message: "Only one of this motor’s two terminals is on the L298N. Wire both to the outputs of one side, OUT1 and OUT2 (or OUT3 and OUT4); wired any other way it is not simulated." });
      return { speed: 0, direction: 0 };
    }
    for (const [high, low, direction] of [[plus, minus, 1], [minus, plus, -1]] as const) {
      const supply = supplyOn(high);
      if (!supply) continue;
      const back = returnPath(low, supply.ground, id);
      const pin = supply.pin ?? back.pin;
      if (pin) {
        warnings.push({ level: "error", partId: id, message: `The motor is wired straight to ${pin}. A motor needs 100–500 mA but a pin gives at most 40 mA: switch it with a MOSFET or a motor driver.` });
        return { speed: 0, direction: 0 };
      }
      if (back.mosfet) warnings.push({ level: "info", partId: id, message: "In a real build, put a diode (1N4007) across the motor, stripe towards +, to absorb the voltage spike when the MOSFET switches off." });
      const speed = supply.duty * back.on * Math.min(1, supply.volts / 6);
      return { speed, direction: speed > 0.01 ? direction : 0, powered: back.on > 0, drive: { duty: direction * supply.duty * back.on, brake: 0, volts: supply.volts, battery: supply.battery ?? null, via: "switch" } };
    }
    if (attached(doc, id)) warnings.push({ level: "info", partId: id, message: "DC motor: connect + to a battery pack + and − to a MOSFET’s drain (D), with the MOSFET source (S) and battery − on GND. Or wire it to OUT1 and OUT2 of an L298N driver." });
    return { speed: 0, direction: 0 };
  };

  for (const part of doc.parts) {
    const p = part.props;
    switch (part.type) {
      case "dc-motor":
        views[part.id] = motorView(part.id);
        break;
      case "mosfet": {
        const gate = nets.info.get(nets.of(`${part.id}:g`));
        if (attached(doc, part.id) && !gate?.pins.length && !gate?.gnd && !gate?.v5) warnings.push({ level: "info", partId: part.id, message: "MOSFET: wire G to a PWM pin (~), with a 10 kΩ resistor from G to GND so the motor stays off while the board resets." });
        if (attached(doc, part.id) && !isRail(nets, nets.of(`${part.id}:s`), "gnd") && !batteries.some((b) => nets.of(`${b.id}:minus`) === nets.of(`${part.id}:s`))) warnings.push({ level: "info", partId: part.id, message: "MOSFET: an N-channel MOSFET switches the low side. Wire S (source) to GND." });
        views[part.id] = { brightness: gateDrive(part.id) ?? 0 };
        break;
      }
      case "battery": {
        const plus = nets.of(`${part.id}:plus`), minus = nets.of(`${part.id}:minus`);
        if (plus === minus) warnings.push({ level: "error", partId: part.id, message: "Battery short circuit: + is wired straight to −. It would get very hot." });
        else if (isRail(nets, plus, "v5") || nets.info.get(plus)?.v33) warnings.push({ level: "error", partId: part.id, message: "Battery + is wired to the Arduino’s 5V/3V3 pin: two power supplies fighting. Keep the battery for the motor side only." });
        else if (isRail(nets, plus, "gnd")) warnings.push({ level: "error", partId: part.id, message: "Battery + is wired to GND. Turn it round: − goes to GND." });
        break;
      }
      case "four-digit": {
        const segmentPins: DisplayPin[] = FOUR_DIGIT_SEGMENTS.map((seg) => (isRail(nets, nets.of(`${part.id}:${seg}`), "v5") ? "5v" : pinAt(part.id, seg)));
        const digitPins: DisplayPin[] = ["d1", "d2", "d3", "d4"].map((d) => (isRail(nets, nets.of(`${part.id}:${d}`), "gnd") ? "gnd" : pinAt(part.id, d)));
        if (attached(doc, part.id)) {
          multiplex.push({ partId: part.id, segmentPins, digitPins });
          if (digitPins.every((d) => d === null)) warnings.push({ level: "info", partId: part.id, message: "4-digit display: wire D1–D4 to digital pins. A digit lights while its D pin is LOW." });
        }
        views[part.id] = { digits: digitPins.map(() => FOUR_DIGIT_SEGMENTS.map(() => 0)) };
        break;
      }
      case "oled": case "lcd1602": {
        const isPowered = powered(nets, part.id);
        const label = part.type === "oled" ? "OLED" : "LCD";
        views[part.id] = { powered: isPowered };
        if (!isPowered) { noPower(part.id); break; }
        const sda = nets.info.get(nets.of(`${part.id}:sda`))?.pins ?? [], scl = nets.info.get(nets.of(`${part.id}:scl`))?.pins ?? [];
        const address = part.type === "oled" ? I2C_ADDRESS.oled : I2C_ADDRESS.lcd1602;
        if (sda.includes("A5") || scl.includes("A4")) warnings.push({ level: "warning", partId: part.id, message: `${label}: SDA and SCL are swapped. On the Uno, SDA is A4 and SCL is A5.` });
        else if (!sda.includes("A4") || !scl.includes("A5")) warnings.push({ level: "info", partId: part.id, message: `${label}: wire SDA to A4 and SCL to A5, the Uno’s I2C pins.` });
        else if (i2c.some((d) => d.address === address)) warnings.push({ level: "warning", partId: part.id, message: `Two I2C devices share address 0x${address.toString(16)}: only one can answer.` });
        else i2c.push({ partId: part.id, address, kind: part.type === "oled" ? "ssd1306" : "lcd1602" });
        break;
      }
      case "neopixel": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered };
        if (!isPowered) { noPower(part.id, "NeoPixel ring has no power: wire 5V to 5V and GND to GND."); break; }
        const pin = pinAt(part.id, "din");
        if (pin !== null) neopixels.push({ partId: part.id, pin, count: Number(p.count ?? 12) });
        else if (attached(doc, part.id)) warnings.push({ level: "info", partId: part.id, message: "NeoPixel ring: wire DIN to a digital pin." });
        break;
      }
      case "stepper": {
        const isPowered = powered(nets, part.id);
        views[part.id] = { powered: isPowered, angle: previous.angles[part.id] ?? 0 };
        if (!isPowered) { noPower(part.id, "Stepper driver has no power: wire + to 5V and − to GND."); break; }
        const pins = ["in1", "in2", "in3", "in4"].map((pin) => pinAt(part.id, pin));
        if (pins.every((pin) => pin !== null)) steppers.push({ partId: part.id, pins: pins as number[] });
        else if (attached(doc, part.id)) warnings.push({ level: "info", partId: part.id, message: "Stepper driver: wire IN1–IN4 to four digital pins." });
        break;
      }
      case "led": {
        const requested = String(p.colour ?? "red");
        const colour = (requested in LED_COLOURS ? requested : "red") as LedColour;
        if (burnt.has(part.id)) { views[part.id] = { burnt: true, brightness: 0, colour: LED_COLOURS[colour].hex }; break; }
        const brightness = ledLevel(nets.of(`${part.id}:anode`), nets.of(`${part.id}:cathode`), LED_COLOURS[colour].vf, part.id, "LED");
        views[part.id] = burnt.has(part.id) ? { burnt: true, brightness: 0, colour: LED_COLOURS[colour].hex } : { brightness, colour: LED_COLOURS[colour].hex };
        break;
      }
      case "rgb-led": {
        if (burnt.has(part.id)) { views[part.id] = { burnt: true, channels: { r: 0, g: 0, b: 0 } }; break; }
        const common = nets.of(`${part.id}:common`);
        const channels = { r: ledLevel(nets.of(`${part.id}:r`), common, 2.0, part.id, "RGB LED red"), g: ledLevel(nets.of(`${part.id}:g`), common, 3.0, part.id, "RGB LED green"), b: ledLevel(nets.of(`${part.id}:b`), common, 3.0, part.id, "RGB LED blue") };
        views[part.id] = burnt.has(part.id) ? { burnt: true, channels: { r: 0, g: 0, b: 0 } } : { channels };
        break;
      }
      case "seven-segment": {
        const grounded = isRail(nets, nets.of(`${part.id}:common`), "gnd");
        const segments: Record<string, number> = {};
        for (const seg of ["a", "b", "c", "d", "e", "f", "g", "dp"]) {
          const src = netSource(nets, nets.of(`${part.id}:${seg}`), board);
          segments[seg] = grounded && src && src.rail !== "GND" ? src.duty : 0;
        }
        if (!grounded && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "7-segment display: connect a − pin to GND." });
        views[part.id] = { segments };
        break;
      }
      case "buzzer": {
        const src = netSource(nets, nets.of(`${part.id}:plus`), board);
        const grounded = isRail(nets, nets.of(`${part.id}:minus`), "gnd");
        const frequency = src?.pin && grounded ? board.freq[pinIndex(src.pin)] : 0;
        views[part.id] = { frequency: frequency > 20 ? frequency : 0 };
        break;
      }
      case "active-buzzer": {
        const src = netSource(nets, nets.of(`${part.id}:plus`), board);
        const on = Boolean(src && src.rail !== "GND" && src.duty > 0.3) && isRail(nets, nets.of(`${part.id}:minus`), "gnd");
        views[part.id] = { frequency: on ? 2300 : 0 };
        break;
      }
      case "traffic-light": {
        const grounded = isRail(nets, nets.of(`${part.id}:gnd`), "gnd");
        const level = (pin: string) => { const s = netSource(nets, nets.of(`${part.id}:${pin}`), board); return grounded && s && s.rail !== "GND" ? s.duty : 0; };
        if (!grounded && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Traffic-light module: connect GND to GND." });
        views[part.id] = { segments: { r: level("r"), y: level("y"), g: level("g") } };
        break;
      }
      case "vibration-motor": {
        const isPowered = powered(nets, part.id);
        const src = netSource(nets, nets.of(`${part.id}:in`), board);
        if (!isPowered && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Vibration motor has no power: VCC to 5V and GND to GND." });
        views[part.id] = { powered: isPowered, speed: isPowered && src && src.rail !== "GND" ? src.duty : 0 };
        break;
      }
      case "relay": {
        const isPowered = powered(nets, part.id);
        const inNet = nets.of(`${part.id}:in`);
        const src = netSource(nets, inNet, board);
        // Active-LOW module: the coil energises when IN is pulled LOW; an unconnected IN stays off.
        const on = isPowered && Boolean(src && (src.rail === "GND" || (src.pin && src.duty < 0.5)));
        if (!isPowered && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Relay module has no power: VCC to 5V and GND to GND." });
        views[part.id] = { powered: isPowered, direction: on ? 1 : 0 };
        break;
      }
      case "servo": {
        const isPowered = powered(nets, part.id) || batteryPowered(doc, nets, part.id);
        const src = netSource(nets, nets.of(`${part.id}:signal`), board);
        const pulse = src?.pin ? board.pulseUs[pinIndex(src.pin)] : 0;
        let angle = previous.angles[part.id] ?? 90;
        if (isPowered && pulse > 400 && pulse < 2700) angle = Math.round(Math.min(180, Math.max(0, ((pulse - 544) / (2400 - 544)) * 180)));
        if (!isPowered && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Servo has no power: V+ to 5V (small loads) or to a 4.8–6 V battery pack whose − joins the Arduino GND, and GND to GND." });
        views[part.id] = { angle, powered: isPowered };
        break;
      }
      case "motor-driver": {
        const isPowered = powered(nets, part.id);
        const level = (pin: string) => { const s = netSource(nets, nets.of(`${part.id}:${pin}`), board); return s ? s.duty : null; };
        const in1 = (level("in1") ?? 0) > 0.5, in2 = (level("in2") ?? 0) > 0.5;
        const en = level("en");
        if (en === null && attached(doc, part.id)) warnings.push({ level: "info", partId: part.id, message: "Motor driver: EN sets the speed. Wire it to a PWM pin (~) or to 5V for full speed." });
        const direction: -1 | 0 | 1 = in1 && !in2 ? 1 : !in1 && in2 ? -1 : 0;
        views[part.id] = { powered: isPowered, direction, speed: isPowered && direction ? en ?? 0 : 0 };
        if (!isPowered && attached(doc, part.id)) warnings.push({ level: "warning", partId: part.id, message: "Motor driver has no power: VCC to 5V and GND to GND." });
        break;
      }
    }
  }

  for (const id of burnt) {
    const label = doc.parts.find((p) => p.id === id)?.type === "rgb-led" ? "An RGB LED" : "An LED";
    warnings.unshift({ level: "error", partId: id, message: `${label} burnt out: it was connected without a current-limiting resistor. Add a 220 Ω resistor in series, then press Run again to fit a new one.` });
  }
  return { views, digitalInputs, analogVolts, ultrasonic, keypad, dht, i2c, neopixels, steppers, multiplex, warnings: dedupe(warnings), burnt: [...burnt] };
}

function dedupe(warnings: Warning[]) {
  const seen = new Set<string>();
  return warnings.filter((w) => !seen.has(w.message) && seen.add(w.message));
}

/** Arduino pins wired to each part pin, for the inspector and the starter-code generator. */
export function connectionsOf(doc: Pick<StudioDoc, "parts" | "wires">, nets: Nets, partId: string) {
  const part = doc.parts.find((p) => p.id === partId);
  if (!part) return {};
  return Object.fromEntries(PART_BY_TYPE[part.type].pins.map((pin) => {
    const info = nets.info.get(nets.of(`${partId}:${pin.id}`));
    const direct = info ? [...info.pins, ...(info.gnd ? ["GND"] : []), ...(info.v5 ? ["5V"] : []), ...(info.v33 ? ["3V3"] : [])] : [];
    let via = "";
    if (!direct.length) {
      const route = routeTo(nets, nets.of(`${partId}:${pin.id}`), (n) => Boolean(nets.info.get(n)));
      const target = route ? nets.info.get(route.net)! : null;
      if (target && route) via = `${[...target.pins, ...(target.gnd ? ["GND"] : []), ...(target.v5 ? ["5V"] : [])].join("/")} via ${route.ohms} Ω`;
    }
    return [pin.id, direct.length ? direct.join(", ") : via];
  }));
}
