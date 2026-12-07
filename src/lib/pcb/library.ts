// PCB Studio component library: schematic symbol, footprint and 3D model for each part.
//
// Footprint geometry follows the official KiCad library footprint named in `source` (IPC-7351 /
// manufacturer land patterns). Pin numbering follows the named datasheet. Units: millimetres,
// footprint origin at its centre, +y down (as on screen). Parts whose land pattern has not been
// checked against a datasheet are NOT included; see UNVERIFIED below.

export type PinType = "passive" | "power_in" | "power_out" | "input" | "output" | "bidi" | "nc";
export type PadShape = "circle" | "rect" | "oval" | "roundrect";
export type Pad = { num: string; x: number; y: number; w: number; h: number; shape: PadShape; drill?: number };
export type SymbolKind = "resistor" | "capacitor" | "cap-pol" | "led" | "diode" | "npn" | "nmos" | "ic" | "connector" | "switch" | "crystal";
/** Symbol pin: position in schematic units (1 unit = 2.54 mm grid), and which side it leaves from. */
export type SymPin = { num: string; name: string; type: PinType; x: number; y: number; side: "L" | "R" | "T" | "B" };
export type ModelKind = "axial" | "chip0805" | "disc" | "radial-cap" | "led5" | "led0805" | "do35" | "do41" | "to92" | "to220" | "dip" | "hc49" | "tact6" | "header" | "terminal";

export type LibPart = {
  id: string;
  name: string;
  category: "Resistors" | "Capacitors" | "Diodes & LEDs" | "Transistors" | "Regulators" | "ICs" | "Microcontrollers" | "Crystals" | "Switches" | "Connectors";
  refPrefix: string;
  value: string;
  symbol: { kind: SymbolKind; w: number; h: number; pins: SymPin[] };
  footprint: { name: string; pads: Pad[]; body: { w: number; h: number }; courtyard: { w: number; h: number }; smd?: boolean };
  model: ModelKind;
  /** Body height above the board, for 3D and courtyard checks. */
  height: number;
  datasheet: string;
  source: string;
  note?: string;
};

// ---------- footprint builders ----------
const thtRow = (n: number, pitch: number, pad: number, drill: number, firstRect = true, shape: PadShape = "circle"): Pad[] =>
  Array.from({ length: n }, (_, i) => ({ num: String(i + 1), x: i * pitch - ((n - 1) * pitch) / 2, y: 0, w: pad, h: pad, shape: i === 0 && firstRect ? "rect" : shape, drill }));
/** DIP-n, 7.62 mm rows: pin 1 top-left, counter-clockwise (KiCad DIP-n_W7.62mm: pads 1.6 × 1.6, drill 0.8). */
function dip(n: number): Pad[] {
  const half = n / 2, y0 = -((half - 1) * 2.54) / 2;
  const left = Array.from({ length: half }, (_, i) => ({ num: String(i + 1), x: -3.81, y: y0 + i * 2.54, w: 1.6, h: 1.6, shape: (i === 0 ? "rect" : "oval") as PadShape, drill: 0.8 }));
  const right = Array.from({ length: half }, (_, i) => ({ num: String(n - i), x: 3.81, y: y0 + i * 2.54, w: 1.6, h: 1.6, shape: "oval" as PadShape, drill: 0.8 }));
  return [...left, ...right];
}
const smd2 = (dx: number, w: number, h: number): Pad[] => [{ num: "1", x: -dx, y: 0, w, h, shape: "roundrect" }, { num: "2", x: dx, y: 0, w, h, shape: "roundrect" }];

// ---------- symbol builders ----------
const two = (kind: SymbolKind, a: [string, PinType] = ["1", "passive"], b: [string, PinType] = ["2", "passive"]) => ({
  kind, w: 4, h: 2,
  pins: [{ num: "1", name: a[0], type: a[1], x: -2, y: 0, side: "L" as const }, { num: "2", name: b[0], type: b[1], x: 2, y: 0, side: "R" as const }],
});
/** IC box: left pins top→bottom, right pins top→bottom. */
function icSym(left: [string, string, PinType][], right: [string, string, PinType][]) {
  const rows = Math.max(left.length, right.length);
  const h = rows + 1, w = 8;
  const pin = (side: "L" | "R") => ([num, name, type]: [string, string, PinType], i: number): SymPin => ({ num, name, type, x: side === "L" ? -w / 2 - 1 : w / 2 + 1, y: -h / 2 + 1 + i, side });
  return { kind: "ic" as const, w, h, pins: [...left.map(pin("L")), ...right.map(pin("R"))] };
}
function connSym(n: number) {
  return { kind: "connector" as const, w: 2, h: n + 1, pins: Array.from({ length: n }, (_, i): SymPin => ({ num: String(i + 1), name: `Pin_${i + 1}`, type: "passive", x: -2, y: -(n - 1) / 2 + i, side: "L" })) };
}

const KICAD = "KiCad official library footprint";
const header = (n: number): LibPart => ({
  id: `header-1x${n}`, name: `Pin header 1×${n}, 2.54 mm`, category: "Connectors", refPrefix: "J", value: `Conn_01x${String(n).padStart(2, "0")}`,
  symbol: connSym(n), footprint: { name: `PinHeader_1x${String(n).padStart(2, "0")}_P2.54mm_Vertical`, pads: thtRow(n, 2.54, 1.7, 1.0, true, "oval"), body: { w: n * 2.54, h: 2.54 }, courtyard: { w: n * 2.54 + 0.5, h: 3.1 } },
  model: "header", height: 8.5, datasheet: "Generic 2.54 mm (0.1\") pin header", source: `${KICAD} Connector_PinHeader_2.54mm:PinHeader_1x${String(n).padStart(2, "0")}_P2.54mm_Vertical`,
});
const terminal = (n: number): LibPart => ({
  id: `terminal-${n}`, name: `Screw terminal ${n}-way, 5.00 mm`, category: "Connectors", refPrefix: "J", value: `Screw_Terminal_01x${String(n).padStart(2, "0")}`,
  symbol: connSym(n), footprint: { name: `TerminalBlock_Phoenix_MKDS-1,5-${n}_1x${String(n).padStart(2, "0")}_P5.00mm_Horizontal`, pads: thtRow(n, 5.0, 2.6, 1.3), body: { w: n * 5.0, h: 9.8 }, courtyard: { w: n * 5.0 + 0.6, h: 10.4 } },
  model: "terminal", height: 10, datasheet: "Phoenix Contact MKDS 1,5 (1.5 mm², 5.00 mm pitch)", source: `${KICAD} TerminalBlock_Phoenix:TerminalBlock_Phoenix_MKDS-1,5-${n}_1x${String(n).padStart(2, "0")}_P5.00mm_Horizontal`,
});

export const LIBRARY: LibPart[] = [
  { id: "r-axial", name: "Resistor, ¼ W axial (0207)", category: "Resistors", refPrefix: "R", value: "1k",
    symbol: two("resistor"), footprint: { name: "R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal", pads: thtRow(2, 10.16, 1.6, 0.8, false), body: { w: 6.3, h: 2.5 }, courtyard: { w: 12.3, h: 3.1 } },
    model: "axial", height: 2.5, datasheet: "DIN 0207 (6.3 × 2.5 mm body)", source: `${KICAD} Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P10.16mm_Horizontal` },
  { id: "r-0805", name: "Resistor, 0805 SMD", category: "Resistors", refPrefix: "R", value: "10k",
    symbol: two("resistor"), footprint: { name: "R_0805_2012Metric", pads: smd2(0.9125, 1.025, 1.4), body: { w: 2.0, h: 1.25 }, courtyard: { w: 3.36, h: 1.96 }, smd: true },
    model: "chip0805", height: 0.5, datasheet: "EIA 0805 / 2012 metric chip", source: `${KICAD} Resistor_SMD:R_0805_2012Metric (IPC-7351 nominal)` },
  { id: "c-disc", name: "Ceramic capacitor, disc, 5.00 mm", category: "Capacitors", refPrefix: "C", value: "100n",
    symbol: two("capacitor"), footprint: { name: "C_Disc_D5.0mm_W2.5mm_P5.00mm", pads: thtRow(2, 5.0, 1.6, 0.8, false), body: { w: 5.0, h: 2.5 }, courtyard: { w: 7.0, h: 3.1 } },
    model: "disc", height: 6, datasheet: "Disc ceramic, 5 mm diameter, 5.00 mm lead spacing", source: `${KICAD} Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm` },
  { id: "c-0805", name: "Capacitor, 0805 SMD", category: "Capacitors", refPrefix: "C", value: "100n",
    symbol: two("capacitor"), footprint: { name: "C_0805_2012Metric", pads: smd2(0.95, 1.0, 1.45), body: { w: 2.0, h: 1.25 }, courtyard: { w: 3.4, h: 1.96 }, smd: true },
    model: "chip0805", height: 0.9, datasheet: "EIA 0805 / 2012 metric chip", source: `${KICAD} Capacitor_SMD:C_0805_2012Metric` },
  { id: "cp-radial", name: "Electrolytic capacitor, 5 mm radial", category: "Capacitors", refPrefix: "C", value: "10u",
    symbol: two("cap-pol", ["+", "passive"], ["-", "passive"]), footprint: { name: "CP_Radial_D5.0mm_P2.00mm", pads: thtRow(2, 2.0, 1.6, 0.8), body: { w: 5.0, h: 5.0 }, courtyard: { w: 6.0, h: 6.0 } },
    model: "radial-cap", height: 11, datasheet: "Radial electrolytic, Ø5 × 11 mm; pad 1 = +", source: `${KICAD} Capacitor_THT:CP_Radial_D5.0mm_P2.00mm` },
  { id: "led-5mm", name: "LED, 5 mm THT", category: "Diodes & LEDs", refPrefix: "D", value: "LED",
    symbol: two("led", ["K", "passive"], ["A", "passive"]), footprint: { name: "LED_D5.0mm", pads: thtRow(2, 2.54, 1.8, 0.9), body: { w: 5.8, h: 5.8 }, courtyard: { w: 6.8, h: 6.8 } },
    model: "led5", height: 8.6, datasheet: "5 mm round LED; pad 1 = cathode (flat side)", source: `${KICAD} LED_THT:LED_D5.0mm` },
  { id: "led-0805", name: "LED, 0805 SMD", category: "Diodes & LEDs", refPrefix: "D", value: "LED",
    symbol: two("led", ["K", "passive"], ["A", "passive"]), footprint: { name: "LED_0805_2012Metric", pads: smd2(0.9375, 0.975, 1.4), body: { w: 2.0, h: 1.25 }, courtyard: { w: 3.36, h: 1.96 }, smd: true },
    model: "led0805", height: 0.8, datasheet: "0805 chip LED; pad 1 = cathode", source: `${KICAD} LED_SMD:LED_0805_2012Metric` },
  { id: "d-1n4148", name: "Signal diode 1N4148 (DO-35)", category: "Diodes & LEDs", refPrefix: "D", value: "1N4148",
    symbol: two("diode", ["K", "passive"], ["A", "passive"]), footprint: { name: "D_DO-35_SOD27_P7.62mm_Horizontal", pads: thtRow(2, 7.62, 1.6, 0.8), body: { w: 4.0, h: 2.0 }, courtyard: { w: 9.8, h: 2.6 } },
    model: "do35", height: 2, datasheet: "onsemi 1N4148; pad 1 = cathode (band)", source: `${KICAD} Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal` },
  { id: "d-1n4007", name: "Rectifier diode 1N4007 (DO-41)", category: "Diodes & LEDs", refPrefix: "D", value: "1N4007",
    symbol: two("diode", ["K", "passive"], ["A", "passive"]), footprint: { name: "D_DO-41_SOD81_P10.16mm_Horizontal", pads: thtRow(2, 10.16, 2.2, 1.1), body: { w: 5.2, h: 2.7 }, courtyard: { w: 12.8, h: 3.3 } },
    model: "do41", height: 2.7, datasheet: "onsemi 1N4001–1N4007; pad 1 = cathode (band)", source: `${KICAD} Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal` },
  { id: "q-bc547", name: "NPN transistor BC547 (TO-92)", category: "Transistors", refPrefix: "Q", value: "BC547",
    symbol: { kind: "npn", w: 4, h: 4, pins: [{ num: "1", name: "C", type: "passive", x: 1, y: -2, side: "T" }, { num: "2", name: "B", type: "input", x: -2, y: 0, side: "L" }, { num: "3", name: "E", type: "passive", x: 1, y: 2, side: "B" }] },
    footprint: { name: "TO-92_Inline", pads: thtRow(3, 1.27, 1.05, 0.75, true, "oval").map((p) => ({ ...p, h: 1.5 })), body: { w: 4.8, h: 3.8 }, courtyard: { w: 5.6, h: 4.4 } },
    model: "to92", height: 4.6, datasheet: "onsemi BC546–BC550: 1 = collector, 2 = base, 3 = emitter (flat face toward you)", source: `${KICAD} Package_TO_SOT_THT:TO-92_Inline` },
  { id: "q-2n7000", name: "N-MOSFET 2N7000 (TO-92)", category: "Transistors", refPrefix: "Q", value: "2N7000",
    symbol: { kind: "nmos", w: 4, h: 4, pins: [{ num: "1", name: "S", type: "passive", x: 1, y: 2, side: "B" }, { num: "2", name: "G", type: "input", x: -2, y: 0, side: "L" }, { num: "3", name: "D", type: "passive", x: 1, y: -2, side: "T" }] },
    footprint: { name: "TO-92_Inline", pads: thtRow(3, 1.27, 1.05, 0.75, true, "oval").map((p) => ({ ...p, h: 1.5 })), body: { w: 4.8, h: 3.8 }, courtyard: { w: 5.6, h: 4.4 } },
    model: "to92", height: 4.6, datasheet: "onsemi 2N7000: 1 = source, 2 = gate, 3 = drain", source: `${KICAD} Package_TO_SOT_THT:TO-92_Inline` },
  { id: "q-irlz44n", name: "Logic-level N-MOSFET IRLZ44N (TO-220)", category: "Transistors", refPrefix: "Q", value: "IRLZ44N",
    symbol: { kind: "nmos", w: 4, h: 4, pins: [{ num: "1", name: "G", type: "input", x: -2, y: 0, side: "L" }, { num: "2", name: "D", type: "passive", x: 1, y: -2, side: "T" }, { num: "3", name: "S", type: "passive", x: 1, y: 2, side: "B" }] },
    footprint: { name: "TO-220-3_Vertical", pads: thtRow(3, 2.54, 1.905, 1.1, true, "oval").map((p) => ({ ...p, h: 2.0 })), body: { w: 10.0, h: 4.4 }, courtyard: { w: 10.6, h: 5.0 } },
    model: "to220", height: 15.6, datasheet: "Infineon IRLZ44N: 1 = gate, 2 = drain (tab), 3 = source", source: `${KICAD} Package_TO_SOT_THT:TO-220-3_Vertical` },
  { id: "u-7805", name: "5 V regulator L7805 (TO-220)", category: "Regulators", refPrefix: "U", value: "L7805",
    symbol: icSym([["1", "IN", "power_in"]], [["3", "OUT", "power_out"], ["2", "GND", "power_in"]]),
    footprint: { name: "TO-220-3_Vertical", pads: thtRow(3, 2.54, 1.905, 1.1, true, "oval").map((p) => ({ ...p, h: 2.0 })), body: { w: 10.0, h: 4.4 }, courtyard: { w: 10.6, h: 5.0 } },
    model: "to220", height: 15.6, datasheet: "ST L78xx: 1 = input, 2 = ground (tab), 3 = output", source: `${KICAD} Package_TO_SOT_THT:TO-220-3_Vertical` },
  { id: "u-lm1117-33", name: "3.3 V LDO LM1117T-3.3 (TO-220)", category: "Regulators", refPrefix: "U", value: "LM1117T-3.3",
    symbol: icSym([["3", "IN", "power_in"]], [["2", "OUT", "power_out"], ["1", "GND", "power_in"]]),
    footprint: { name: "TO-220-3_Vertical", pads: thtRow(3, 2.54, 1.905, 1.1, true, "oval").map((p) => ({ ...p, h: 2.0 })), body: { w: 10.0, h: 4.4 }, courtyard: { w: 10.6, h: 5.0 } },
    model: "to220", height: 15.6, datasheet: "TI LM1117 (TO-220 KTT/NDE): 1 = ADJ/GND, 2 = output (tab), 3 = input", source: `${KICAD} Package_TO_SOT_THT:TO-220-3_Vertical` },
  { id: "u-ne555", name: "Timer NE555 (DIP-8)", category: "ICs", refPrefix: "U", value: "NE555P",
    symbol: icSym([["2", "TRIG", "input"], ["6", "THR", "input"], ["7", "DIS", "output"], ["4", "R", "input"], ["5", "CV", "input"]], [["8", "VCC", "power_in"], ["3", "Q", "output"], ["1", "GND", "power_in"]]),
    footprint: { name: "DIP-8_W7.62mm", pads: dip(8), body: { w: 6.35, h: 9.27 }, courtyard: { w: 9.6, h: 10.4 } },
    model: "dip", height: 4.3, datasheet: "TI NE555: 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CONT, 6 THRES, 7 DISCH, 8 VCC", source: `${KICAD} Package_DIP:DIP-8_W7.62mm` },
  { id: "u-l293d", name: "Motor driver L293D (DIP-16)", category: "ICs", refPrefix: "U", value: "L293D",
    symbol: icSym([["1", "EN12", "input"], ["2", "1A", "input"], ["7", "2A", "input"], ["9", "EN34", "input"], ["10", "3A", "input"], ["15", "4A", "input"], ["16", "VCC1", "power_in"], ["8", "VCC2", "power_in"]], [["3", "1Y", "output"], ["6", "2Y", "output"], ["11", "3Y", "output"], ["14", "4Y", "output"], ["4", "GND", "power_in"], ["5", "GND", "power_in"], ["12", "GND", "power_in"], ["13", "GND", "power_in"]]),
    footprint: { name: "DIP-16_W7.62mm", pads: dip(16), body: { w: 6.35, h: 19.3 }, courtyard: { w: 9.6, h: 20.4 } },
    model: "dip", height: 4.3, datasheet: "TI L293D: 1 EN1,2 · 2 1A · 3 1Y · 4,5,12,13 GND · 6 2Y · 7 2A · 8 VCC2 · 9 EN3,4 · 10 3A · 11 3Y · 14 4Y · 15 4A · 16 VCC1", source: `${KICAD} Package_DIP:DIP-16_W7.62mm`, note: "GND pins 4, 5, 12, 13 also sink heat: give them generous copper." },
  { id: "u-atmega328p", name: "ATmega328P-PU (DIP-28)", category: "Microcontrollers", refPrefix: "U", value: "ATmega328P-PU",
    symbol: icSym(
      [["1", "PC6/RESET", "input"], ["9", "PB6/XTAL1", "bidi"], ["10", "PB7/XTAL2", "bidi"], ["7", "VCC", "power_in"], ["20", "AVCC", "power_in"], ["21", "AREF", "input"], ["8", "GND", "power_in"], ["22", "GND", "power_in"], ["2", "PD0/RXD", "bidi"], ["3", "PD1/TXD", "bidi"], ["4", "PD2", "bidi"], ["5", "PD3", "bidi"], ["6", "PD4", "bidi"], ["11", "PD5", "bidi"]],
      [["12", "PD6", "bidi"], ["13", "PD7", "bidi"], ["14", "PB0", "bidi"], ["15", "PB1", "bidi"], ["16", "PB2", "bidi"], ["17", "PB3/MOSI", "bidi"], ["18", "PB4/MISO", "bidi"], ["19", "PB5/SCK", "bidi"], ["23", "PC0/ADC0", "bidi"], ["24", "PC1/ADC1", "bidi"], ["25", "PC2/ADC2", "bidi"], ["26", "PC3/ADC3", "bidi"], ["27", "PC4/SDA", "bidi"], ["28", "PC5/SCL", "bidi"]]),
    footprint: { name: "DIP-28_W7.62mm", pads: dip(28), body: { w: 6.35, h: 34.7 }, courtyard: { w: 9.6, h: 35.6 } },
    model: "dip", height: 4.3, datasheet: "Microchip ATmega328P datasheet, PDIP-28 pinout", source: `${KICAD} Package_DIP:DIP-28_W7.62mm`, note: "Decouple VCC (7) and AVCC (20) with 100 nF each, close to the pins." },
  { id: "y-hc49", name: "Crystal, HC-49/4H", category: "Crystals", refPrefix: "Y", value: "16MHz",
    symbol: two("crystal"), footprint: { name: "Crystal_HC49-4H_Vertical", pads: thtRow(2, 4.88, 1.5, 0.8, false), body: { w: 10.9, h: 4.65 }, courtyard: { w: 11.5, h: 5.2 } },
    model: "hc49", height: 3.5, datasheet: "HC-49/4H (low-profile HC-49/S), 4.88 mm lead spacing", source: `${KICAD} Crystal:Crystal_HC49-4H_Vertical` },
  { id: "sw-tact6", name: "Tactile switch, 6 × 6 mm THT", category: "Switches", refPrefix: "SW", value: "SW_Push",
    symbol: { kind: "switch", w: 4, h: 2, pins: [{ num: "1", name: "1", type: "passive", x: -2, y: 0, side: "L" }, { num: "2", name: "2", type: "passive", x: 2, y: 0, side: "R" }] },
    footprint: { name: "SW_PUSH_6mm", pads: [{ num: "1", x: -3.25, y: -2.25, w: 2.0, h: 2.0, shape: "circle", drill: 1.1 }, { num: "2", x: 3.25, y: -2.25, w: 2.0, h: 2.0, shape: "circle", drill: 1.1 }, { num: "1", x: -3.25, y: 2.25, w: 2.0, h: 2.0, shape: "circle", drill: 1.1 }, { num: "2", x: 3.25, y: 2.25, w: 2.0, h: 2.0, shape: "circle", drill: 1.1 }], body: { w: 6.0, h: 6.0 }, courtyard: { w: 9.0, h: 7.0 } },
    model: "tact6", height: 5, datasheet: "Generic 6 × 6 mm tactile switch (pins 1–1 and 2–2 joined inside)", source: `${KICAD} Button_Switch_THT:SW_PUSH_6mm`, note: "Each pin number appears twice: those pads are joined inside the switch." },
  header(2), header(3), header(4), header(6), header(8), terminal(2), terminal(3),
];

export const LIB_BY_ID: Record<string, LibPart> = Object.fromEntries(LIBRARY.map((p) => [p.id, p]));
export const LIB_CATEGORIES = [...new Set(LIBRARY.map((p) => p.category))];

/** Parts left out until their land pattern is checked against the manufacturer's drawing. */
export const UNVERIFIED = ["ESP32-WROOM-32 module", "USB connectors", "DC barrel jack", "RJ45 jack", "Relays", "SOT-223 / SOT-23 packages"];
