// Starter designs. Each is written as a parts list plus a net table; the schematic (pin stubs with
// net labels) and the netlist are generated from the library's pin data, so no pin numbers are
// copied by hand. Some starters are fully routed references, the others are placed and left for
// the learner to route.

import { LIB_BY_ID, type SymPin } from "./library";
import { allPads, blankDoc, flatten, rotPt, roundedRect, uid, type CuLayer, type PcbDoc, type Pt, type Side, type Vertex } from "./model";
import { schPins, syncToPcb } from "./schematic";

type PartSpec = { ref: string; lib: string; value?: string; sch: [number, number, number?]; pcb: [number, number, number?, Side?] };
type Spec = {
  name: string; level: "Beginner" | "Intermediate" | "Advanced" | "Professional"; summary: string; teaches: string[];
  outline: Vertex[]; holes?: [number, number, number][];
  parts: PartSpec[];
  /** net name → ["R1.1", "U1.8", ...] (REF.pin-number) */
  nets: Record<string, string[]>;
  power?: string[];
  nc?: string[];
  route?: (doc: PcbDoc, t: Router) => void;
  texts?: [string, number, number, number?][];
};

const DIR: Record<SymPin["side"], Pt> = { L: { x: -1, y: 0 }, R: { x: 1, y: 0 }, T: { x: 0, y: -1 }, B: { x: 0, y: 1 } };

type Router = {
  pad: (key: string) => Pt;
  track: (layer: CuLayer, width: number, ...pts: (Pt | string)[]) => void;
  via: (at: Pt) => void;
  zone: (layer: CuLayer, net: string) => void;
};

function build(spec: Spec): PcbDoc {
  let doc: PcbDoc = { ...blankDoc(spec.name), board: { ...blankDoc().board, outline: spec.outline } };
  doc.parts = spec.parts.map((p) => {
    const lib = LIB_BY_ID[p.lib];
    if (!lib) throw new Error(`starter ${spec.name}: unknown part ${p.lib}`);
    return { id: uid("p"), ref: p.ref, libId: lib.id, value: p.value ?? lib.value, sch: { x: p.sch[0], y: p.sch[1], rot: p.sch[2] ?? 0 }, pcb: { x: p.pcb[0], y: p.pcb[1], rot: p.pcb[2] ?? 0, side: p.pcb[3] ?? "top" } };
  });
  const pins = schPins(doc);
  const pinAt = (ref: string, num: string) => {
    const pin = pins.find((p) => p.ref === ref && p.num === num);
    if (!pin) throw new Error(`starter ${spec.name}: ${ref} has no pin ${num}`);
    const part = doc.parts.find((p) => p.ref === ref)!;
    const d = rotPt(DIR[pin.side].x, DIR[pin.side].y, part.sch.rot);
    return { at: pin.at, end: { x: pin.at.x + d.x, y: pin.at.y + d.y } };
  };
  for (const [net, members] of Object.entries(spec.nets)) for (const m of members) {
    const [ref, num] = m.split(".");
    const { at, end } = pinAt(ref, num);
    doc.wires.push({ id: uid("w"), a: at, b: end });
    doc.labels.push({ id: uid("l"), x: end.x, y: end.y, name: net, ...(spec.power?.includes(net) ? { power: true } : {}) });
  }
  for (const m of spec.nc ?? []) { const [ref, num] = m.split("."); const { at } = pinAt(ref, num); doc.labels.push({ id: uid("l"), x: at.x, y: at.y, name: "NC", nc: true }); }
  doc = syncToPcb(doc).doc;
  doc.holes = (spec.holes ?? []).map(([x, y, d]) => ({ id: uid("h"), x, y, drill: d, plated: false }));
  doc.texts = (spec.texts ?? []).map(([text, x, y, size]) => ({ id: uid("s"), text, x, y, size: size ?? 1.2, rot: 0, side: "top" as Side }));
  if (spec.route) {
    const pads = allPads(doc);
    const r: Router = {
      pad: (key) => { const p = pads.find((q) => q.key === key); if (!p) throw new Error(`starter ${spec.name}: no pad ${key}`); return { x: p.x, y: p.y }; },
      track: (layer, width, ...pts) => doc.tracks.push({ id: uid("t"), layer, width, pts: pts.map((p) => (typeof p === "string" ? r.pad(p) : p)) }),
      via: (at) => doc.vias.push({ id: uid("v"), x: at.x, y: at.y, d: 0.8, drill: 0.4 }),
      zone: (layer, net) => { doc.zones.push({ id: uid("z"), layer, net, pts: flatten(spec.outline, 0.5), clearance: 0.4, thermal: true }); },
    };
    spec.route(doc, r);
  }
  return doc;
}

const M3 = 3.2; // M3 clearance hole

export const STARTERS: (Omit<Spec, "route" | "outline" | "parts" | "nets" | "power" | "nc" | "holes" | "texts"> & { id: string; routed: boolean; make: () => PcbDoc })[] = [];
function starter(id: string, spec: Spec) {
  STARTERS.push({ id, name: spec.name, level: spec.level, summary: spec.summary, teaches: spec.teaches, routed: Boolean(spec.route), make: () => build(spec) });
}

starter("led-board", {
  name: "LED indicator board", level: "Beginner",
  summary: "A 2-pin power header, a 1 kΩ resistor and a 5 mm LED. Routed on the top layer with a ground plane on the bottom.",
  teaches: ["Schematic to board", "Track width", "Ground plane with thermal reliefs", "Mounting holes"],
  outline: roundedRect(30, 20, 1.5), holes: [[3.5, 3.5, M3], [26.5, 16.5, M3]],
  parts: [
    { ref: "J1", lib: "header-1x2", sch: [-8, 0], pcb: [6, 12, 90] },
    { ref: "R1", lib: "r-axial", value: "1k", sch: [0, -3], pcb: [16, 8] },
    { ref: "D1", lib: "led-5mm", value: "Red", sch: [8, 0, 90], pcb: [21, 14.5] },
  ],
  nets: { VCC: ["J1.1", "R1.1"], LED_A: ["R1.2", "D1.2"], GND: ["J1.2", "D1.1"] },
  power: ["VCC", "GND"],
  texts: [["LED BOARD", 15, 18.2, 1.2]],
  route: (_doc, r) => {
    r.track("F.Cu", 0.5, "J1.1", { x: 6, y: 8 }, "R1.1");
    r.track("F.Cu", 0.5, "R1.2", { x: 22.27, y: 9.19 }, "D1.2");
    r.zone("B.Cu", "GND");
  },
});

starter("led-flasher", {
  name: "555 LED flasher", level: "Beginner",
  summary: "NE555 astable at about 1 Hz (R1 = 1 kΩ, R2 = 68 kΩ, C1 = 10 µF: f ≈ 1.44 / ((R1 + 2·R2)·C1)). Placed; route it yourself.",
  teaches: ["Reading a timer datasheet", "Decoupling capacitor placement", "Routing a DIP IC"],
  outline: roundedRect(45, 32, 2), holes: [[3.5, 3.5, M3], [41.5, 3.5, M3], [3.5, 28.5, M3], [41.5, 28.5, M3]],
  parts: [
    { ref: "U1", lib: "u-ne555", sch: [0, 0], pcb: [22, 16] },
    { ref: "R1", lib: "r-axial", value: "1k", sch: [-14, -6, 90], pcb: [12, 8, 90] },
    { ref: "R2", lib: "r-axial", value: "68k", sch: [-14, 4, 90], pcb: [8, 16, 90] },
    { ref: "C1", lib: "cp-radial", value: "10u", sch: [-20, 6, 90], pcb: [13, 24, 0] },
    { ref: "C2", lib: "c-disc", value: "10n", sch: [-8, 10, 90], pcb: [22, 26] },
    { ref: "C3", lib: "c-disc", value: "100n", sch: [12, -8, 90], pcb: [30, 7] },
    { ref: "R3", lib: "r-axial", value: "470", sch: [14, 0], pcb: [34, 16, 90] },
    { ref: "D1", lib: "led-5mm", value: "Red", sch: [20, 4, 90], pcb: [36, 27] },
    { ref: "J1", lib: "header-1x2", sch: [-24, -6], pcb: [4.5, 11, 90] },
  ],
  nets: {
    VCC: ["J1.1", "U1.8", "U1.4", "R1.1", "C3.1"],
    GND: ["J1.2", "U1.1", "C1.2", "C2.2", "C3.2", "D1.1"],
    DIS: ["U1.7", "R1.2", "R2.1"],
    THR: ["U1.6", "U1.2", "R2.2", "C1.1"],
    CV: ["U1.5", "C2.1"],
    OUT: ["U1.3", "R3.1"],
    LED_A: ["R3.2", "D1.2"],
  },
  power: ["VCC", "GND"],
  texts: [["555 FLASHER", 22.5, 30, 1.2]],
});

starter("atmega-min", {
  name: "ATmega328P minimum system", level: "Intermediate",
  summary: "ATmega328P-PU with 16 MHz crystal, 22 pF load capacitors, decoupling, reset pull-up and button, FTDI-style serial header and an LED on PB5 (Arduino D13).",
  teaches: ["Crystal layout (short, symmetric)", "Decoupling every supply pin", "Auto-reset through a 100 nF capacitor"],
  outline: roundedRect(60, 45, 2), holes: [[3.5, 3.5, M3], [56.5, 3.5, M3], [3.5, 41.5, M3], [56.5, 41.5, M3]],
  parts: [
    { ref: "U1", lib: "u-atmega328p", sch: [0, 0], pcb: [30, 22.5, 90] },
    { ref: "Y1", lib: "y-hc49", sch: [-18, -2, 90], pcb: [24, 32] },
    { ref: "C1", lib: "c-disc", value: "22p", sch: [-24, 2, 90], pcb: [18, 38] },
    { ref: "C2", lib: "c-disc", value: "22p", sch: [-12, 2, 90], pcb: [30, 38] },
    { ref: "C3", lib: "c-disc", value: "100n", sch: [-18, -12, 90], pcb: [14, 14] },
    { ref: "C4", lib: "c-disc", value: "100n", sch: [-12, -12, 90], pcb: [44, 14] },
    { ref: "C6", lib: "c-disc", value: "100n", sch: [-24, -12, 90], pcb: [44, 31] },
    { ref: "R1", lib: "r-axial", value: "10k", sch: [-18, -20, 90], pcb: [10, 26, 90] },
    { ref: "SW1", lib: "sw-tact6", sch: [-26, -20], pcb: [10, 37] },
    { ref: "C5", lib: "c-disc", value: "100n", sch: [-26, -28], pcb: [22, 6] },
    { ref: "J1", lib: "header-1x6", sch: [-34, -26], pcb: [36, 5] },
    { ref: "R2", lib: "r-axial", value: "1k", sch: [16, 12, 90], pcb: [52, 22, 90] },
    { ref: "D1", lib: "led-5mm", value: "Green", sch: [22, 16, 90], pcb: [52, 34] },
  ],
  nets: {
    VCC: ["U1.7", "U1.20", "C3.1", "C4.1", "R1.1", "J1.3"],
    GND: ["U1.8", "U1.22", "C1.2", "C2.2", "C3.2", "C4.2", "C6.2", "SW1.2", "J1.1", "D1.1"],
    XTAL1: ["U1.9", "Y1.1", "C1.1"], XTAL2: ["U1.10", "Y1.2", "C2.1"],
    AREF: ["U1.21", "C6.1"],
    RESET: ["U1.1", "R1.2", "SW1.1", "C5.2"], DTR: ["J1.6", "C5.1"],
    RXD: ["U1.2", "J1.5"], TXD: ["U1.3", "J1.4"],
    D13: ["U1.19", "R2.1"], LED_A: ["R2.2", "D1.2"],
  },
  power: ["VCC", "GND"],
  nc: ["J1.2", "U1.4", "U1.5", "U1.6", "U1.11", "U1.12", "U1.13", "U1.14", "U1.15", "U1.16", "U1.17", "U1.18", "U1.23", "U1.24", "U1.25", "U1.26", "U1.27", "U1.28"],
});

starter("esp32-sensor", {
  name: "ESP32 sensor interface board", level: "Intermediate",
  summary: "Carrier for sensors wired to an ESP32 dev board through a 6-pin header: I²C pull-ups and a 4-pin sensor socket, a battery-sense divider (100 k / 100 k, safe for ADC1 GPIO 32 up to 6.6 V) and a status LED. The ESP32 module itself is not placed: its land pattern is not yet in the verified library.",
  teaches: ["3.3 V logic", "I²C pull-ups", "Voltage divider for an ADC input"],
  outline: [{ x: 0, y: 0, r: 2 }, { x: 40, y: 0, r: 2 }, { x: 40, y: 22 }, { x: 30, y: 30, r: 2 }, { x: 0, y: 30, r: 2 }],
  holes: [[3.5, 3.5, M3], [36.5, 3.5, M3], [3.5, 26.5, M3]],
  parts: [
    { ref: "J1", lib: "header-1x6", value: "To ESP32", sch: [-16, 0], pcb: [14, 5] },
    { ref: "J2", lib: "header-1x4", value: "I2C sensor", sch: [16, -6], pcb: [22, 26.5] },
    { ref: "J3", lib: "terminal-2", value: "Battery", sch: [-16, 12], pcb: [10.5, 21] },
    { ref: "R1", lib: "r-axial", value: "4k7", sch: [6, -12, 90], pcb: [26.5, 9, 90] },
    { ref: "R2", lib: "r-axial", value: "4k7", sch: [10, -12, 90], pcb: [30.5, 9, 90] },
    { ref: "R3", lib: "r-axial", value: "100k", sch: [-6, 10, 90], pcb: [24, 17.5] },
    { ref: "R4", lib: "r-axial", value: "100k", sch: [-6, 18, 90], pcb: [24, 21] },
    { ref: "C1", lib: "c-disc", value: "100n", sch: [0, 18, 90], pcb: [35, 19] },
    { ref: "R5", lib: "r-axial", value: "330", sch: [6, 6], pcb: [14, 10.5] },
    { ref: "D1", lib: "led-5mm", value: "Blue", sch: [12, 8, 90], pcb: [35.5, 12] },
  ],
  nets: {
    "3V3": ["J1.1", "J2.1", "R1.1", "R2.1"], GND: ["J1.2", "J2.2", "J3.2", "R4.2", "C1.2", "D1.1"],
    SCL: ["J1.3", "J2.3", "R1.2"], SDA: ["J1.4", "J2.4", "R2.2"],
    VBAT: ["J3.1", "R3.1"], VBAT_SENSE: ["R3.2", "R4.1", "C1.1", "J1.5"],
    LED: ["J1.6", "R5.1"], LED_A: ["R5.2", "D1.2"],
  },
  power: ["3V3", "GND"],
  texts: [["3V3 GND SCL SDA IO32 IO4", 14, 8, 0.8]],
});

starter("regulator", {
  name: "5 V regulator (L7805)", level: "Beginner",
  summary: "7–20 V in through a reverse-polarity diode, L7805 with the datasheet's 0.33 µF input and 0.1 µF output capacitors, a 10 µF bulk capacitor and a power LED. Routed with wide power tracks.",
  teaches: ["Power track width", "Datasheet capacitor values", "Reverse-polarity protection"],
  outline: roundedRect(40, 25, 2), holes: [[3.5, 21.5, M3], [36.5, 3.5, M3]],
  parts: [
    { ref: "J1", lib: "terminal-2", value: "VIN 7-20V", sch: [-20, 0], pcb: [6, 9, 90] },
    { ref: "D1", lib: "d-1n4007", sch: [-12, -4], pcb: [19, 4, 180] },
    { ref: "C1", lib: "c-disc", value: "330n", sch: [-6, 4, 90], pcb: [20, 10, 180] },
    { ref: "U1", lib: "u-7805", sch: [2, 0], pcb: [30, 9] },
    { ref: "C2", lib: "c-disc", value: "100n", sch: [10, 4, 90], pcb: [35.5, 16.5, 90] },
    { ref: "C3", lib: "cp-radial", value: "10u", sch: [14, 4, 90], pcb: [29, 17, 180] },
    { ref: "R1", lib: "r-axial", value: "1k", sch: [20, -2, 90], pcb: [18.7, 22.5, 180] },
    { ref: "D2", lib: "led-5mm", value: "Green", sch: [20, 6, 90], pcb: [9, 18.5] },
    { ref: "J2", lib: "header-1x2", value: "5V out", sch: [26, 0], pcb: [33.81, 22.5] },
  ],
  nets: {
    VIN: ["J1.1", "D1.2"], VIN_P: ["D1.1", "C1.1", "U1.1"], "+5V": ["U1.3", "C2.1", "C3.1", "R1.1", "J2.1"],
    GND: ["J1.2", "C1.2", "U1.2", "C2.2", "C3.2", "D2.1", "J2.2"], LED_A: ["R1.2", "D2.2"],
  },
  power: ["GND", "VIN_P"],
  route: (_doc, r) => {
    r.track("F.Cu", 1.0, "J1.1", { x: 8.5, y: 4 }, "D1.2");
    r.track("F.Cu", 1.0, "D1.1", { x: 26, y: 4 }, { x: 27.46, y: 5.46 }, "U1.1");
    r.track("F.Cu", 0.8, "C1.1", { x: 22.5, y: 5.58 }, "D1.1");
    r.track("F.Cu", 1.0, "U1.3", "J2.1");
    r.track("F.Cu", 0.8, { x: 32.54, y: 14 }, "C2.1");
    r.track("F.Cu", 0.8, { x: 32.54, y: 17 }, "C3.1");
    r.track("F.Cu", 0.5, "J2.1", "R1.1");
    r.track("F.Cu", 0.5, "R1.2", { x: 10.27, y: 19.15 }, "D2.2");
    r.zone("B.Cu", "GND");
  },
  texts: [["5V REG", 20, 1.6, 1.0]],
});

starter("sensor-interface", {
  name: "Sensor input conditioning", level: "Intermediate",
  summary: "A 3-wire sensor input with a 10 kΩ pull-up, 1 kΩ series resistor, 100 nF RC filter (fc ≈ 1.6 kHz) and 1N4148 clamp diodes to the rails, feeding a microcontroller header.",
  teaches: ["Input protection", "RC filter corner frequency", "Analogue signal routing"],
  outline: roundedRect(36, 24, 1.5), holes: [[3.5, 20.5, M3], [32.5, 20.5, M3]],
  parts: [
    { ref: "J1", lib: "terminal-3", value: "Sensor", sch: [-18, 0], pcb: [6.5, 9, 90] },
    { ref: "R1", lib: "r-axial", value: "10k", sch: [-8, -8, 90], pcb: [19, 4] },
    { ref: "R2", lib: "r-axial", value: "1k", sch: [-2, 0], pcb: [19, 9.5] },
    { ref: "C1", lib: "c-disc", value: "100n", sch: [6, 6, 90], pcb: [28, 14, 90] },
    { ref: "D1", lib: "d-1n4148", sch: [10, -6, 90], pcb: [19, 14] },
    { ref: "D2", lib: "d-1n4148", sch: [14, 6, 90], pcb: [19, 18.5] },
    { ref: "J2", lib: "header-1x3", value: "To MCU", sch: [22, 0], pcb: [32.5, 9, 90] },
  ],
  nets: {
    VCC: ["J1.1", "R1.1", "D1.1", "J2.1"], GND: ["J1.3", "C1.2", "D2.2", "J2.3"],
    SENSOR: ["J1.2", "R1.2", "R2.1"], ADC: ["R2.2", "C1.1", "D1.2", "D2.1", "J2.2"],
  },
  power: ["VCC", "GND"],
});

starter("motor-driver", {
  name: "DC motor driver (L293D)", level: "Advanced",
  summary: "One L293D H-bridge channel pair driving a DC motor: logic header (5 V, GND, EN, IN1, IN2), separate motor supply with 100 nF and 10 µF decoupling, and the four GND pins joined to copper for heat. Unused channels are disabled.",
  teaches: ["Separate logic and motor supplies", "Heat-sinking through copper", "Wide motor current tracks"],
  outline: roundedRect(50, 40, 2), holes: [[3.5, 3.5, M3], [46.5, 3.5, M3], [3.5, 36.5, M3], [46.5, 36.5, M3]],
  parts: [
    { ref: "U1", lib: "u-l293d", sch: [0, 0], pcb: [25, 18] },
    { ref: "J1", lib: "header-1x6", value: "Logic", sch: [-20, 0], pcb: [8, 16, 90] },
    { ref: "J2", lib: "terminal-2", value: "Motor supply", sch: [-20, 14], pcb: [14, 33] },
    { ref: "J3", lib: "terminal-2", value: "Motor", sch: [20, 0], pcb: [43, 18, 90] },
    { ref: "C1", lib: "c-disc", value: "100n", sch: [-10, 14, 90], pcb: [14, 26] },
    { ref: "C2", lib: "cp-radial", value: "10u", sch: [-6, 14, 90], pcb: [35, 33] },
    { ref: "C3", lib: "c-disc", value: "100n", sch: [-10, -12, 90], pcb: [25, 4.5] },
  ],
  nets: {
    "+5V": ["J1.1", "U1.16", "C3.1"], GND: ["J1.2", "U1.4", "U1.5", "U1.12", "U1.13", "U1.9", "U1.10", "U1.15", "C1.2", "C2.2", "C3.2", "J2.2"],
    EN: ["J1.3", "U1.1"], IN1: ["J1.4", "U1.2"], IN2: ["J1.5", "U1.7"],
    VMOT: ["J2.1", "U1.8", "C1.1", "C2.1"], MOT_A: ["U1.3", "J3.1"], MOT_B: ["U1.6", "J3.2"],
  },
  power: ["+5V", "GND", "VMOT"],
  nc: ["J1.6", "U1.11", "U1.14"],
});

export const STARTER_BY_ID = Object.fromEntries(STARTERS.map((s) => [s.id, s]));
