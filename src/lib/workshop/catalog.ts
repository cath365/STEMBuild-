// Physical bodies for electronic and mechanical stock parts in the 3D Engineering Workshop:
// outline, mounting holes and the Maker Studio part they are wired as. Every item says whether its
// numbers come from a published drawing ("datasheet") or are typical values that vary between
// makers ("nominal": measure yours before you print a bracket for it).

import type { PartType } from "@/lib/studio/parts";
import type { PartDef } from "./cad";
import { KIT_STOCK } from "./catalog-kit";
import unoData from "../../../data/components/arduino-uno.json";
import esp32cData from "../../../data/components/esp32-devkitc-v4.json";
import { COMPONENT_DATA, unverified } from "./component-data";

export type Accuracy = "datasheet" | "nominal";
export type StockBody = {
  id: string;
  name: string;
  category: "Microcontrollers" | "Computers" | "Sensors" | "Motors" | "Drivers" | "Power" | "Mechanical" | "Test objects";
  /** Size of the body's bounding box, mm (x, y, z), origin at its lower-left-bottom corner. */
  size: [number, number, number];
  colour: string;
  /** Mounting holes in body coordinates (centre, diameter), mm. */
  /** Direction of each hole (default Z: through the board or base). */
  holes: { name: string; at: [number, number, number]; d: number; axis?: "x" | "y" | "z" }[];
  /** Shaft or horn axis for motors and servos. */
  shaft?: { at: [number, number, number]; axis: "x" | "y" | "z"; d: number };
  /** The Maker Studio part this is wired and simulated as ("uno" is the board itself). */
  studio?: PartType | "uno";
  accuracy: Accuracy;
  source: string;
  /** Boards: how it is programmed, and where on STEMBuild that can be practised for real. */
  program?: { text: string; href?: string; link?: string };
};

export const STOCK: StockBody[] = [
  {
    // Outline, holes and source from data/components/arduino-uno.json (Arduino's own board file).
    id: unoData.id, name: unoData.name, category: "Microcontrollers", size: [unoData.outline.length, unoData.outline.width, unoData.height.value], colour: "#0f7f8f", studio: "uno",
    holes: unoData.holes.map((h) => ({ name: h.name, at: [h.x, h.y, 0] as [number, number, number], d: h.d })),
    accuracy: "datasheet", source: unoData.sources.map((x) => `${x.title}: ${x.url}`).join("; "),
    program: { text: "Arduino C++, compiled by avr-gcc and run on the emulated ATmega328P right here: wire it in the Wire tab, write code in the Code tab." },
  },
  {
    id: "arduino-nano", name: "Arduino Nano", category: "Microcontrollers", size: [43.18, 18.54, 8], colour: "#1b5e9e", studio: "uno",
    holes: [
      { name: "Hole USB end, D-side", at: [1.27, 1.27, 0], d: 1.78 }, { name: "Hole USB end, A-side", at: [1.27, 17.27, 0], d: 1.78 },
      { name: "Hole far end, D-side", at: [41.91, 1.27, 0], d: 1.78 }, { name: "Hole far end, A-side", at: [41.91, 17.27, 0], d: 1.78 },
    ],
    accuracy: "nominal", source: "Arduino Nano 3 design files: 0.73 × 1.70 in board, two rows of 15 pins 0.6 in apart at 0.1 in pitch, four Ø0.07 in holes 0.05 in from the corners. USB end at x = 0. Clones vary slightly: measure yours.",
    program: { text: "Same chip as the Uno (ATmega328P), so it is wired and programmed exactly like the Uno here: D0–D13 and A0–A5 are the same pins. One controller per project." },
  },
  {
    id: "arduino-mega", name: "Arduino Mega 2560", category: "Microcontrollers", size: [101.52, 53.34, 15], colour: "#0f7f8f",
    holes: [
      { name: "Hole near DC jack", at: [13.97, 2.54, 0], d: 3.2 }, { name: "Hole near USB-B", at: [15.24, 50.8, 0], d: 3.2 },
      { name: "Hole middle, lower", at: [66.04, 7.62, 0], d: 3.2 }, { name: "Hole middle, upper", at: [66.04, 35.56, 0], d: 3.2 },
      { name: "Hole far end, upper", at: [90.17, 50.8, 0], d: 3.2 }, { name: "Hole far end, lower", at: [96.52, 2.54, 0], d: 3.2 },
    ],
    accuracy: "datasheet", source: "Arduino Mega 2560 Rev3 drawing: 4.0 × 2.1 in board. The first four holes match the Uno, so Uno brackets fit; two more at (3.55, 2.00) and (3.80, 0.10) in.",
    program: { text: "Arduino C++ like the Uno, but an ATmega2560 (54 digital pins, 256 KB flash). STEMBuild emulates the Uno's ATmega328P, not the 2560, so in the Workshop the Mega is a mechanical part: design its mounts and enclosure here, and practise the code on the Uno." },
  },
  {
    // Outline from data/components/esp32-devkitc-v4.json (Espressif's dimensions drawing).
    id: esp32cData.id, name: esp32cData.name, category: "Microcontrollers", size: [esp32cData.outline.length, esp32cData.outline.width, esp32cData.height.value], colour: "#222831",
    holes: [],
    accuracy: "datasheet", source: esp32cData.sources.map((x) => `${x.title}: ${x.url}`).join("; ") + ". No mounting holes: held by its pins. Antenna overhangs 6.04 mm at the far end: keep metal away from it.",
    program: { text: "MicroPython or Arduino C++ (ESP32 core). In the Workshop it is a mechanical part; program and test MicroPython on the virtual ESP32 trainer in the 3D Hardware Lab." },
  },
  {
    id: "esp32-devkit", name: "ESP32 DevKit V1 (30-pin)", category: "Microcontrollers", size: [51.5, 28.3, 10], colour: "#222831",
    holes: [],
    accuracy: "nominal", source: "Typical DOIT ESP32 DevKit V1: about 51.5 × 28.3 mm, two rows of 15 pins 25.4 mm apart, no mounting holes (hold it by its pins in headers or a clip). Many versions exist: measure yours.",
    program: { text: "MicroPython or Arduino C++ (ESP32 core). In the Workshop it is a mechanical part; program and test MicroPython on the virtual ESP32 trainer in the 3D Hardware Lab (official MicroPython running in your browser).", href: "/hardware-lab", link: "Open the 3D Hardware Lab" },
  },
  {
    id: "pi-pico", name: "Raspberry Pi Pico", category: "Microcontrollers", size: [51, 21, 3.9], colour: "#2f7d32",
    holes: [
      { name: "Hole USB end, top", at: [2, 4.8, 0], d: 2.1 }, { name: "Hole USB end, bottom", at: [2, 16.2, 0], d: 2.1 },
      { name: "Hole far end, top", at: [49, 4.8, 0], d: 2.1 }, { name: "Hole far end, bottom", at: [49, 16.2, 0], d: 2.1 },
    ],
    accuracy: "datasheet", source: "Raspberry Pi Pico datasheet: 51 × 21 × 1 mm board, four Ø2.1 mm holes 11.4 mm apart across and 47 mm apart along (2 mm from the ends). Height includes the USB connector.",
    program: { text: "MicroPython or C/C++ (Pico SDK) on the RP2040. In the Workshop it is a mechanical part; practise Python in the Developer Studio.", href: "/tools/developer-studio", link: "Open the Developer Studio" },
  },
  {
    id: "microbit-v2", name: "BBC micro:bit V2", category: "Microcontrollers", size: [51.6, 42, 11.7], colour: "#3a3a3a",
    holes: [
      { name: "Ring 0", at: [6.2, 4, 0], d: 4 }, { name: "Ring 1", at: [16.85, 4, 0], d: 4 }, { name: "Ring 2", at: [27.5, 4, 0], d: 4 },
      { name: "Ring 3V", at: [38.15, 4, 0], d: 4 }, { name: "Ring GND", at: [45.4, 4, 0], d: 4 },
    ],
    accuracy: "nominal", source: "micro:bit V2: 51.60 × 42.00 mm board (published). The five rings on the edge connector take 4 mm bolts or crocodile clips; ring positions here are approximate: measure yours.",
    program: { text: "MicroPython or MakeCode blocks. In the Workshop it is a mechanical part (design a case or a robot mount); practise Python in the Developer Studio.", href: "/tools/developer-studio", link: "Open the Developer Studio" },
  },
  {
    id: "raspberry-pi-4", name: "Raspberry Pi 4 Model B", category: "Computers", size: [85, 56, 17], colour: "#1e7a3c",
    holes: [
      { name: "Hole by the GPIO, left", at: [3.5, 52.5, 0], d: 2.7 }, { name: "Hole by the GPIO, right", at: [61.5, 52.5, 0], d: 2.7 },
      { name: "Hole lower left", at: [3.5, 3.5, 0], d: 2.7 }, { name: "Hole lower right", at: [61.5, 3.5, 0], d: 2.7 },
    ],
    accuracy: "datasheet", source: "Raspberry Pi 4 Model B mechanical drawing: 85 × 56 mm, four M2.5 holes (Ø2.7 mm) on a 58 × 49 mm rectangle, 3.5 mm in from the edges. Height to the top of the USB/Ethernet ports about 17 mm.",
    program: { text: "A full Linux computer: Python, C, JavaScript (Node.js) and more, using a terminal and Git. In the Workshop it is a mechanical part; practise the terminal, Git and Python in the Developer Studio.", href: "/tools/developer-studio", link: "Open the Developer Studio" },
  },
  {
    id: "hc-sr04", name: "HC-SR04 ultrasonic sensor", category: "Sensors", size: [45, 20, 15], colour: "#1f5fbf", studio: "ultrasonic",
    holes: [{ name: "Hole top-left", at: [2.5, 17.5, 0], d: 1.8 }, { name: "Hole top-right", at: [42.5, 17.5, 0], d: 1.8 }, { name: "Hole bottom-left", at: [2.5, 2.5, 0], d: 1.8 }, { name: "Hole bottom-right", at: [42.5, 2.5, 0], d: 1.8 }],
    accuracy: "nominal", source: "Typical HC-SR04 module: 45 × 20 mm PCB, transducers 16 mm Ø. Hole positions differ between makers: measure yours.",
  },
  {
    id: "sg90", name: "SG90 micro servo", category: "Motors", size: [32.2, 12.2, 31], colour: "#2a62c9", studio: "servo",
    holes: [{ name: "Left tab hole", at: [2.35, 6.1, 15.9], d: 2.0 }, { name: "Right tab hole", at: [29.85, 6.1, 15.9], d: 2.0 }],
    shaft: { at: [10.6, 6.1, 31], axis: "z", d: 4.8 },
    accuracy: "nominal", source: "TowerPro SG90 drawing (typical): body 22.2 × 11.8 mm, tab span 32.2 mm, tab holes 27.5 mm apart. Clones vary by ±0.5 mm.",
  },
  {
    id: "tt-motor", name: "TT geared DC motor (yellow)", category: "Motors", size: [70, 22.5, 18.8], colour: "#e3b505", studio: "dc-motor",
    holes: [{ name: "Upper fixing hole", at: [24, 11.25, 15.5], d: 3.0, axis: "y" }, { name: "Lower fixing hole", at: [24, 11.25, 3.3], d: 3.0, axis: "y" }],
    shaft: { at: [11.25, 11.25, 9.4], axis: "y", d: 5.4 },
    accuracy: "nominal", source: "Typical 1:48 TT gear motor; shaft is double-D, 5.4 mm across. Hole spacing varies: measure yours.",
  },
  {
    id: "l298n", name: "L298N motor driver module", category: "Drivers", size: [43, 43, 27], colour: "#c62828", studio: "l298n",
    holes: [{ name: "Corner hole 1", at: [3, 3, 0], d: 3.0 }, { name: "Corner hole 2", at: [40, 3, 0], d: 3.0 }, { name: "Corner hole 3", at: [40, 40, 0], d: 3.0 }, { name: "Corner hole 4", at: [3, 40, 0], d: 3.0 }],
    accuracy: "nominal", source: "Typical red L298N module, 43 × 43 mm with heatsink; holes about 37 mm apart. Measure yours.",
  },
  {
    id: "battery-4aa", name: "4 × AA battery holder (6 V)", category: "Power", size: [62, 58, 15], colour: "#222222", studio: "battery",
    holes: [{ name: "Fixing hole 1", at: [31, 18, 0], d: 3.0 }, { name: "Fixing hole 2", at: [31, 40, 0], d: 3.0 }],
    accuracy: "nominal", source: "Typical 4 × AA flat holder. Measure yours.",
  },
  {
    id: "m3-screw-10", name: "M3 × 10 mm screw", category: "Mechanical", size: [5.5, 5.5, 13], colour: "#b0b7c0",
    holes: [], shaft: { at: [2.75, 2.75, 0], axis: "z", d: 3 }, accuracy: "datasheet", source: "Box outline (head and thread) with its axis at the centre. ISO 4762 M3: 3 mm thread, 5.5 mm head, 3 mm head height; use 3.2–3.4 mm clearance holes (ISO 273 medium: 3.4 mm).",
  },
  {
    id: "test-object", name: "Test object (100 mm cube)", category: "Test objects", size: [100, 100, 100], colour: "#9b59b6",
    holes: [], accuracy: "datasheet", source: "A simulation prop for testing: stands in for a hand, rubbish or an obstacle. Not a part to buy or print.",
  },
  // Parts built straight from their data files (data/components/*.json), with the maker's datasheet.
  fromData("dht22", "#e9e9e4", "Sensors"),
  fromData("tactile-switch-6x6", "#2b2b2b", "Sensors"),
  fromData("stepper-28byj48", "#c9cfd6", "Motors"),
  // The Robot Builder's kit parts (generated from its 3D models).
  ...KIT_STOCK,
];

/** A library body from a component data file: outline, height, holes, shaft and source; flagged if any value is unverified. */
function fromData(id: string, colour: string, category: StockBody["category"]): StockBody {
  const d = COMPONENT_DATA[id];
  const allVerified = unverified(d).length === 0;
  return {
    id: d.id, name: d.name, category, size: [d.outline.length, d.outline.width, d.height.value], colour,
    holes: d.holes.map((h) => ({ name: h.name, at: [h.x, h.y, 0] as [number, number, number], d: h.d })),
    ...(d.shaft ? { shaft: { at: [d.shaft.x, d.shaft.y, d.height.value] as [number, number, number], axis: "z" as const, d: d.shaft.d } } : {}),
    accuracy: allVerified ? "datasheet" : "nominal",
    source: `${d.sources.map((x) => `${x.title}: ${x.url}`).join("; ")}${allVerified ? "" : `. Not verified: ${unverified(d).join(", ")}.`}`,
  };
}
export const STOCK_BY_ID: Record<string, StockBody> = Object.fromEntries(STOCK.map((s) => [s.id, s]));

/** Starting points for custom parts (all parameters editable). */
export const PART_TEMPLATES: { id: string; title: string; summary: string; make: () => PartDef }[] = [
  {
    id: "blank", title: "Blank part", summary: "Start from a 40 × 30 × 5 mm block.",
    make: () => ({ id: "", name: "New part", params: [{ name: "length", value: 40 }, { name: "width", value: 30 }, { name: "thickness", value: 5 }], features: [{ id: "body", type: "box", size: ["length", "width", "thickness"], at: [0, 0, 0], op: "add" }], mounts: [], material: "PLA", revision: 1 }),
  },
  {
    id: "servo-bracket", title: "SG90 servo bracket", summary: "An L-bracket with a window for an SG90 and holes for its tab screws, plus two M3 holes to fix it down.",
    make: () => ({
      id: "", name: "SG90 servo bracket", material: "PLA", revision: 1,
      params: [
        { name: "body_l", value: 22.6, label: "Servo body length + clearance" }, { name: "body_w", value: 12.4, label: "Servo body width + clearance" },
        { name: "tab_pitch", value: 27.5, label: "Servo tab hole spacing" }, { name: "tab_hole", value: 1.8, label: "Tab screw pilot hole" },
        { name: "plate_t", value: 3 }, { name: "upright_h", value: 40 }, { name: "base_d", value: 25 }, { name: "width", value: 42 }, { name: "m3", value: 3.4 },
      ],
      features: [
        { id: "upright", type: "box", size: ["width", "plate_t", "upright_h"], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 1 } },
        { id: "base", type: "box", size: ["width", "base_d", "plate_t"], at: [0, 0, 0], op: "add" },
        { id: "window", type: "box", size: ["body_l", "plate_t + 2", "body_w"], at: ["(width - body_l)/2", -1, "upright_h - body_w - 8"], op: "cut" },
        { id: "tab1", type: "hole", d: "tab_hole", at: ["width/2 - tab_pitch/2", 0, "upright_h - body_w/2 - 8"], axis: "y" },
        { id: "tab2", type: "mirror", of: ["tab1"], plane: "x", offset: "width/2" },
        { id: "fix1", type: "hole", d: "m3", at: [7, "base_d - 8", 0], axis: "z" },
        { id: "fix2", type: "mirror", of: ["fix1"], plane: "x", offset: "width/2" },
      ],
      mounts: [
        { id: "servo-left", name: "Servo tab screw (left)", kind: "screw", at: ["width/2 - tab_pitch/2", 0, "upright_h - body_w/2 - 8"], axis: "y", d: "tab_hole" },
        { id: "servo-right", name: "Servo tab screw (right)", kind: "screw", at: ["width/2 + tab_pitch/2", 0, "upright_h - body_w/2 - 8"], axis: "y", d: "tab_hole" },
        { id: "base-left", name: "Base screw (left)", kind: "screw", at: [7, "base_d - 8", 0], axis: "z", d: "m3" },
        { id: "base-right", name: "Base screw (right)", kind: "screw", at: ["width - 7", "base_d - 8", 0], axis: "z", d: "m3" },
      ],
      source: "Template: dimensions follow the nominal SG90 entry; measure your servo and edit the parameters.",
    }),
  },
  {
    id: "motor-bracket", title: "TT motor bracket", summary: "An upright plate with the two TT-motor fixing holes and a base with M3 holes.",
    make: () => ({
      id: "", name: "TT motor bracket", material: "PLA", revision: 1,
      params: [{ name: "hole_pitch", value: 12.2, label: "Motor fixing-hole spacing (measure yours)" }, { name: "hole_d", value: 3.2 }, { name: "plate_t", value: 3 }, { name: "upright_h", value: 22 }, { name: "width", value: 22 }, { name: "base_d", value: 18 }, { name: "m3", value: 3.4 }],
      features: [
        { id: "upright", type: "box", size: ["width", "plate_t", "upright_h"], at: [0, 0, 0], op: "add" },
        { id: "base", type: "box", size: ["width", "base_d", "plate_t"], at: [0, 0, 0], op: "add" },
        { id: "m1", type: "hole", d: "hole_d", at: ["width/2", 0, "plate_t + 3.3"], axis: "y" },
        { id: "m2", type: "hole", d: "hole_d", at: ["width/2", 0, "plate_t + 3.3 + hole_pitch"], axis: "y" },
        { id: "fix", type: "hole", d: "m3", at: ["width/2", "base_d - 7", 0], axis: "z" },
      ],
      mounts: [
        { id: "motor-low", name: "Motor fixing hole (lower)", kind: "screw", at: ["width/2", 0, "plate_t + 3.3"], axis: "y", d: "hole_d" },
        { id: "motor-high", name: "Motor fixing hole (upper)", kind: "screw", at: ["width/2", 0, "plate_t + 3.3 + hole_pitch"], axis: "y", d: "hole_d" },
        { id: "base", name: "Base screw", kind: "screw", at: ["width/2", "base_d - 7", 0], axis: "z", d: "m3" },
      ],
      source: "Template: measure the hole spacing of your TT motor and edit hole_pitch.",
    }),
  },
  {
    id: "bin-body", title: "Dustbin body", summary: "An open-top box with wall and floor thickness, rounded corners and a hinge block behind the back wall for the lid's pin.",
    make: () => ({
      id: "", name: "Dustbin body", material: "PLA", revision: 1,
      params: [{ name: "w", value: 120 }, { name: "d", value: 100 }, { name: "h", value: 140 }, { name: "wall", value: 2.4 }, { name: "floor", value: 2.4 }, { name: "corner", value: 8 }],
      features: [
        { id: "bin", type: "hollowBox", size: ["w", "d", "h"], wall: "wall", floor: "floor", at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: "corner" } },
        // Hinge block: 20 mm wide, behind the back wall, standing 8 mm above the rim; the pin runs along X 4 mm above the rim.
        { id: "hinge-block", type: "box", size: [20, 8, 14], at: ["w/2 - 10", "d", "h - 6"], op: "add" },
        { id: "hinge-hole", type: "hole", d: 3.4, at: ["w/2", "d + 4", "h + 4"], axis: "x" },
      ],
      mounts: [{ id: "hinge", name: "Lid hinge axis", kind: "hinge", at: ["w/2", "d + 4", "h + 4"], axis: "x", d: 3.4 }],
      source: "Template: the lid template with the same w and d fits this body; their hinge axes snap together.",
    }),
  },
  {
    id: "bin-lid", title: "Dustbin lid", summary: "A lid that rests on the body's rim, with two hinge lugs either side of the body's hinge block and a notch so it can swing open over it.",
    make: () => ({
      id: "", name: "Dustbin lid", material: "PLA", revision: 1,
      params: [{ name: "w", value: 120, label: "Body width (the lid overhangs it by 2 mm a side)" }, { name: "d", value: 100, label: "Body depth" }, { name: "t", value: 3 }, { name: "clr", value: 0.5, label: "Clearance around the hinge block" }, { name: "corner", value: 9 }],
      features: [
        { id: "plate", type: "box", size: ["w + 4", "d + 2", "t"], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: "corner" } },
        { id: "notch", type: "box", size: ["20 + 2*clr", "6 + clr", "t + 2"], at: ["w/2 + 2 - 10 - clr", "d + 2 - 6 - clr", -1], op: "cut" },
        { id: "lug-1", type: "box", size: [6, 10, 8], at: ["w/2 + 2 - 16 - clr", "d + 1", 0], op: "add" },
        { id: "lug-2", type: "box", size: [6, 10, 8], at: ["w/2 + 2 + 10 + clr", "d + 1", 0], op: "add" },
        { id: "pin", type: "hole", d: 3.4, at: ["w/2 + 2", "d + 6", 4], axis: "x" },
      ],
      mounts: [{ id: "hinge", name: "Hinge axis", kind: "hinge", at: ["w/2 + 2", "d + 6", 4], axis: "x", d: 3.4 }],
      source: "Template: snap its Hinge axis onto the body's Lid hinge axis; it then rests on the rim. It opens by turning about the pin (negative angles lift the front) up to 90°: just past vertical it rests against the hinge block.",
    }),
  },
  {
    id: "robot-chassis", title: "Robot car chassis", summary: "A plate with rounded corners, Arduino Uno mounting holes (official positions) and slots for wiring.",
    make: () => ({
      id: "", name: "Robot car chassis", material: "PLA", revision: 1,
      params: [{ name: "L", value: 160 }, { name: "W", value: 110 }, { name: "t", value: 4 }, { name: "uno_x", value: 45 }, { name: "uno_y", value: 28 }],
      features: [
        { id: "plate", type: "box", size: ["L", "W", "t"], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 10 } },
        { id: "u1", type: "hole", d: 3.2, at: ["uno_x + 13.97", "uno_y + 2.54", 0], axis: "z" },
        { id: "u2", type: "hole", d: 3.2, at: ["uno_x + 15.24", "uno_y + 50.8", 0], axis: "z" },
        { id: "u3", type: "hole", d: 3.2, at: ["uno_x + 66.04", "uno_y + 35.56", 0], axis: "z" },
        { id: "u4", type: "hole", d: 3.2, at: ["uno_x + 66.04", "uno_y + 7.62", 0], axis: "z" },
        { id: "slot", type: "box", size: [30, 8, "t + 2"], at: ["L/2 - 15", "W - 20", -1], op: "cut", edges: { kind: "fillet", size: 3.9 } },
      ],
      mounts: [
        { id: "uno-1", name: "Uno hole (DC-jack corner)", kind: "screw", at: ["uno_x + 13.97", "uno_y + 2.54", "t"], axis: "z", d: 3.2 },
        { id: "uno-2", name: "Uno hole (USB corner)", kind: "screw", at: ["uno_x + 15.24", "uno_y + 50.8", "t"], axis: "z", d: 3.2 },
        { id: "uno-3", name: "Uno hole (right, upper)", kind: "screw", at: ["uno_x + 66.04", "uno_y + 35.56", "t"], axis: "z", d: 3.2 },
        { id: "uno-4", name: "Uno hole (right, lower)", kind: "screw", at: ["uno_x + 66.04", "uno_y + 7.62", "t"], axis: "z", d: 3.2 },
      ],
      source: "Template: Uno holes use Arduino's published positions.",
    }),
  },
  ...([
    { id: "pi4-mount", title: "Raspberry Pi 4 mounting plate", summary: "A base plate with four standoffs on the Pi 4's 58 × 49 mm hole pattern, for M2.5 screws.", name: "Pi 4 mounting plate", hx: 58, hy: 49, hole: 2.2, standoff_d: 6, L: 95, W: 66, board: "Raspberry Pi 4", note: "Pi 4 holes: 58 × 49 mm apart (Raspberry Pi mechanical drawing). 2.2 mm holes let M2.5 screws cut their own thread in PLA; use 2.7 mm for a loose fit with nuts." },
    { id: "pico-mount", title: "Raspberry Pi Pico mounting plate", summary: "A small base with four standoffs on the Pico's 47 × 11.4 mm hole pattern, for M2 screws.", name: "Pico mounting plate", hx: 47, hy: 11.4, hole: 1.8, standoff_d: 4.5, L: 60, W: 30, board: "Pico", note: "Pico holes: 47 × 11.4 mm apart, Ø2.1 mm (Raspberry Pi Pico datasheet). 1.8 mm holes let M2 screws cut their own thread in PLA." },
  ].map((b) => ({
    id: b.id, title: b.title, summary: b.summary,
    make: (): PartDef => ({
      id: "", name: b.name, material: "PLA", revision: 1,
      params: [
        { name: "L", value: b.L }, { name: "W", value: b.W }, { name: "t", value: 3, label: "Plate thickness" },
        { name: "hx", value: b.hx, label: "Hole spacing along" }, { name: "hy", value: b.hy, label: "Hole spacing across" },
        { name: "standoff_h", value: 5, label: "Standoff height (room for solder joints under the board)" }, { name: "standoff_d", value: b.standoff_d }, { name: "hole_d", value: b.hole, label: "Screw hole" },
        { name: "x0", value: "L/2 - hx/2" }, { name: "y0", value: "W/2 - hy/2" },
      ],
      features: [
        { id: "plate", type: "box", size: ["L", "W", "t"], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 4 } },
        { id: "s1", type: "cylinder", d: "standoff_d", h: "standoff_h", at: ["x0", "y0", "t"], axis: "z", op: "add" },
        { id: "s2", type: "cylinder", d: "standoff_d", h: "standoff_h", at: ["x0 + hx", "y0", "t"], axis: "z", op: "add" },
        { id: "s3", type: "cylinder", d: "standoff_d", h: "standoff_h", at: ["x0", "y0 + hy", "t"], axis: "z", op: "add" },
        { id: "s4", type: "cylinder", d: "standoff_d", h: "standoff_h", at: ["x0 + hx", "y0 + hy", "t"], axis: "z", op: "add" },
        { id: "h1", type: "hole", d: "hole_d", at: ["x0", "y0", 0], axis: "z" },
        { id: "h2", type: "hole", d: "hole_d", at: ["x0 + hx", "y0", 0], axis: "z" },
        { id: "h3", type: "hole", d: "hole_d", at: ["x0", "y0 + hy", 0], axis: "z" },
        { id: "h4", type: "hole", d: "hole_d", at: ["x0 + hx", "y0 + hy", 0], axis: "z" },
      ],
      mounts: [
        { id: "m1", name: `${b.board} hole 1`, kind: "screw", at: ["x0", "y0", "t + standoff_h"], axis: "z", d: "hole_d" },
        { id: "m2", name: `${b.board} hole 2`, kind: "screw", at: ["x0 + hx", "y0", "t + standoff_h"], axis: "z", d: "hole_d" },
        { id: "m3", name: `${b.board} hole 3`, kind: "screw", at: ["x0", "y0 + hy", "t + standoff_h"], axis: "z", d: "hole_d" },
        { id: "m4", name: `${b.board} hole 4`, kind: "screw", at: ["x0 + hx", "y0 + hy", "t + standoff_h"], axis: "z", d: "hole_d" },
      ],
      source: `Template: ${b.note}`,
    }),
  }))),
  {
    id: "robot-wheel", title: "Robot wheel (TT motor)", summary: "A spoked wheel with a groove for a rubber tyre and a double-D bore that fits the TT gear motor shaft. Prints lying flat.",
    make: () => ({
      id: "", name: "Robot wheel", material: "PLA", revision: 1,
      params: [
        { name: "D", value: 65, label: "Wheel diameter" }, { name: "W", value: 26, label: "Wheel width" }, { name: "rim", value: 2.4, label: "Rim thickness" },
        { name: "web", value: 2.4, label: "Disc thickness" }, { name: "hub_d", value: 12 }, { name: "hub_h", value: 9, label: "Hub length (TT shaft is about 9 mm)" },
        { name: "spokes", value: 5 }, { name: "spoke_w", value: 4 },
        { name: "groove_w", value: 4, label: "Tyre groove width" }, { name: "groove_depth", value: 1.5 },
        { name: "shaft_d", value: 5.4, label: "Shaft across the round (measure yours)" }, { name: "flat", value: 3.7, label: "Shaft across the flats (measure yours)" }, { name: "clr", value: 0.15, label: "Fit clearance" },
        { name: "bore_r", value: "shaft_d/2 + clr" }, { name: "bore_f", value: "flat/2 + clr" }, { name: "bore_a", value: "acos(bore_f/bore_r)" },
        { name: "span", value: "D/2 - rim - hub_d/2" },
      ],
      features: [
        { id: "tyre", type: "cylinder", d: "D", h: "W", at: [0, 0, 0], axis: "z", op: "add" },
        { id: "groove", type: "cylinder", d: "D + 2", h: "groove_w", at: [0, 0, "W/2 - groove_w/2"], axis: "z", op: "cut" },
        { id: "groove-floor", type: "cylinder", d: "D - 2*groove_depth", h: "groove_w", at: [0, 0, "W/2 - groove_w/2"], axis: "z", op: "add" },
        { id: "hollow", type: "cylinder", d: "D - 2*rim", h: "W", at: [0, 0, "web"], axis: "z", op: "cut" },
        { id: "hub", type: "cylinder", d: "hub_d", h: "max(hub_h, web)", at: [0, 0, 0], axis: "z", op: "add" },
        { id: "spoke", type: "box", size: ["span + 1", "spoke_w", "W/2"], at: ["hub_d/2 - 0.5", "-spoke_w/2", 0], op: "add" },
        { id: "spokes-all", type: "polar", of: ["spoke"], count: "spokes", center: [0, 0, 0], axis: "z" },
        { id: "window", type: "hole", d: "span*0.55", at: ["(hub_d/2 + span/2)*cos(180/spokes)", "(hub_d/2 + span/2)*sin(180/spokes)", 0], axis: "z" },
        { id: "windows-all", type: "polar", of: ["window"], count: "spokes", center: [0, 0, 0], axis: "z" },
        { id: "bore", type: "extrude", profile: [{"x":"bore_r*cos(bore_a + 0*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 0*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 1*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 1*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 2*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 2*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 3*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 3*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 4*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 4*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 5*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 5*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 6*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 6*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 7*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 7*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(bore_a + 8*(180 - 2*bore_a)/8)","y":"bore_r*sin(bore_a + 8*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 0*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 0*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 1*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 1*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 2*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 2*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 3*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 3*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 4*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 4*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 5*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 5*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 6*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 6*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 7*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 7*(180 - 2*bore_a)/8)"},{"x":"bore_r*cos(180 + bore_a + 8*(180 - 2*bore_a)/8)","y":"bore_r*sin(180 + bore_a + 8*(180 - 2*bore_a)/8)"}], h: "max(hub_h, web) + 2", at: [0, 0, -1], op: "cut" },
      ],
      mounts: [{ id: "shaft", name: "Motor shaft (double-D)", kind: "shaft", at: [0, 0, 0], axis: "z", d: "shaft_d" }],
      source: "Template: a 65 × 26 mm wheel like the ones sold with TT motors. The double-D bore is 5.4 mm across the round and 3.7 mm across the flats (typical): measure your motor's shaft and adjust shaft_d, flat and clr.",
    }),
  },
  {
    id: "spur-gear", title: "Spur gear (involute)", summary: "A true involute spur gear from its module, tooth count and pressure angle. Two gears mesh when they share module and pressure angle.",
    make: () => ({
      id: "", name: "Spur gear", material: "PLA", revision: 1,
      params: [
        { name: "m", value: 1.5, label: "Module (mm): tooth size" }, { name: "z", value: 20, label: "Number of teeth" }, { name: "pa", value: 20, label: "Pressure angle (°)" },
        { name: "thick", value: 6 }, { name: "bore", value: 5.2 },
        { name: "rp", value: "m*z/2" }, { name: "rb", value: "rp*cos(pa)" }, { name: "ra", value: "rp + m" }, { name: "rf", value: "rp - 1.25*m" },
        { name: "half", value: "90/z" }, { name: "inv_pa", value: "tan(pa)*180/pi - pa" },
      ],
      features: [
        { id: "root", type: "cylinder", d: "2*rf", h: "thick", at: [0, 0, 0], axis: "z", op: "add" },
        { id: "tooth", type: "extrude", profile: [{"x":"(rf - 1)*cos(half + inv_pa)","y":"-(rf - 1)*sin(half + inv_pa)"},{"x":"(rb + 0*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 0*(ra - rb)/6)))*180/pi + acos(rb/(rb + 0*(ra - rb)/6))))","y":"-(rb + 0*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 0*(ra - rb)/6)))*180/pi + acos(rb/(rb + 0*(ra - rb)/6))))"},{"x":"(rb + 1*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 1*(ra - rb)/6)))*180/pi + acos(rb/(rb + 1*(ra - rb)/6))))","y":"-(rb + 1*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 1*(ra - rb)/6)))*180/pi + acos(rb/(rb + 1*(ra - rb)/6))))"},{"x":"(rb + 2*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 2*(ra - rb)/6)))*180/pi + acos(rb/(rb + 2*(ra - rb)/6))))","y":"-(rb + 2*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 2*(ra - rb)/6)))*180/pi + acos(rb/(rb + 2*(ra - rb)/6))))"},{"x":"(rb + 3*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 3*(ra - rb)/6)))*180/pi + acos(rb/(rb + 3*(ra - rb)/6))))","y":"-(rb + 3*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 3*(ra - rb)/6)))*180/pi + acos(rb/(rb + 3*(ra - rb)/6))))"},{"x":"(rb + 4*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 4*(ra - rb)/6)))*180/pi + acos(rb/(rb + 4*(ra - rb)/6))))","y":"-(rb + 4*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 4*(ra - rb)/6)))*180/pi + acos(rb/(rb + 4*(ra - rb)/6))))"},{"x":"(rb + 5*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 5*(ra - rb)/6)))*180/pi + acos(rb/(rb + 5*(ra - rb)/6))))","y":"-(rb + 5*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 5*(ra - rb)/6)))*180/pi + acos(rb/(rb + 5*(ra - rb)/6))))"},{"x":"(rb + 6*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 6*(ra - rb)/6)))*180/pi + acos(rb/(rb + 6*(ra - rb)/6))))","y":"-(rb + 6*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 6*(ra - rb)/6)))*180/pi + acos(rb/(rb + 6*(ra - rb)/6))))"},{"x":"(rb + 6*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 6*(ra - rb)/6)))*180/pi + acos(rb/(rb + 6*(ra - rb)/6))))","y":"(rb + 6*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 6*(ra - rb)/6)))*180/pi + acos(rb/(rb + 6*(ra - rb)/6))))"},{"x":"(rb + 5*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 5*(ra - rb)/6)))*180/pi + acos(rb/(rb + 5*(ra - rb)/6))))","y":"(rb + 5*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 5*(ra - rb)/6)))*180/pi + acos(rb/(rb + 5*(ra - rb)/6))))"},{"x":"(rb + 4*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 4*(ra - rb)/6)))*180/pi + acos(rb/(rb + 4*(ra - rb)/6))))","y":"(rb + 4*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 4*(ra - rb)/6)))*180/pi + acos(rb/(rb + 4*(ra - rb)/6))))"},{"x":"(rb + 3*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 3*(ra - rb)/6)))*180/pi + acos(rb/(rb + 3*(ra - rb)/6))))","y":"(rb + 3*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 3*(ra - rb)/6)))*180/pi + acos(rb/(rb + 3*(ra - rb)/6))))"},{"x":"(rb + 2*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 2*(ra - rb)/6)))*180/pi + acos(rb/(rb + 2*(ra - rb)/6))))","y":"(rb + 2*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 2*(ra - rb)/6)))*180/pi + acos(rb/(rb + 2*(ra - rb)/6))))"},{"x":"(rb + 1*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 1*(ra - rb)/6)))*180/pi + acos(rb/(rb + 1*(ra - rb)/6))))","y":"(rb + 1*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 1*(ra - rb)/6)))*180/pi + acos(rb/(rb + 1*(ra - rb)/6))))"},{"x":"(rb + 0*(ra - rb)/6)*cos((half + inv_pa - tan(acos(rb/(rb + 0*(ra - rb)/6)))*180/pi + acos(rb/(rb + 0*(ra - rb)/6))))","y":"(rb + 0*(ra - rb)/6)*sin((half + inv_pa - tan(acos(rb/(rb + 0*(ra - rb)/6)))*180/pi + acos(rb/(rb + 0*(ra - rb)/6))))"},{"x":"(rf - 1)*cos(half + inv_pa)","y":"(rf - 1)*sin(half + inv_pa)"}], h: "thick", at: [0, 0, 0], op: "add" },
        { id: "teeth", type: "polar", of: ["tooth"], count: "z", center: [0, 0, 0], axis: "z" },
        { id: "bore-hole", type: "hole", d: "bore", at: [0, 0, 0], axis: "z" },
      ],
      mounts: [{ id: "axle", name: "Axle", kind: "shaft", at: [0, 0, 0], axis: "z", d: "bore" }],
      source: "Template: involute profile from the standard formulas (pitch radius m·z/2, base radius rp·cos(pa), addendum m, dedendum 1.25 m). Two gears mesh at a centre distance of m·(z1 + z2)/2. Below about 17 teeth at 20° the teeth are undercut in real manufacture; this model does not cut the undercut.",
    }),
  },
  {
    id: "hinge-leaf", title: "Hinge leaf", summary: "One leaf of a pin hinge. Print one with second = 0 and one with second = 1; their knuckles interleave on an M3 pin.",
    make: () => ({
      id: "", name: "Hinge leaf", material: "PLA", revision: 1,
      params: [
        { name: "leaf_w", value: 40 }, { name: "leaf_l", value: 25 }, { name: "t", value: 3 }, { name: "knuckle_d", value: 8 }, { name: "pin", value: 3.4, label: "Pin hole (M3 screw as pin)" },
        { name: "segs", value: 5, label: "Knuckle segments in total (odd)" }, { name: "gap", value: 0.4, label: "Gap between knuckles" }, { name: "second", value: 0, label: "0 = first leaf, 1 = second leaf" },
        { name: "seg", value: "leaf_w/segs" },
      ],
      features: [
        { id: "leaf", type: "box", size: ["leaf_w", "leaf_l", "t"], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 3 } },
        { id: "knuckle", type: "cylinder", d: "knuckle_d", h: "seg - gap", at: ["second*seg + gap/2", 0, "knuckle_d/2"], axis: "x", op: "add" },
        { id: "knuckles", type: "pattern", of: ["knuckle"], count: "floor((segs - second + 1)/2)", step: ["2*seg", 0, 0] },
        { id: "clear", type: "cylinder", d: "knuckle_d + 2*gap", h: "seg + gap", at: ["(1 - second)*seg - gap/2", 0, "knuckle_d/2"], axis: "x", op: "cut" },
        { id: "clears", type: "pattern", of: ["clear"], count: "floor((segs + second)/2)", step: ["2*seg", 0, 0] },
        { id: "pin-hole", type: "hole", d: "pin", at: [0, 0, "knuckle_d/2"], axis: "x" },
        { id: "s1", type: "hole", d: 3.4, at: ["leaf_w*0.25", "leaf_l - 8", 0], axis: "z" },
        { id: "s2", type: "hole", d: 3.4, at: ["leaf_w*0.75", "leaf_l - 8", 0], axis: "z" },
      ],
      mounts: [
        { id: "axis", name: "Hinge axis", kind: "hinge", at: [0, 0, "knuckle_d/2"], axis: "x", d: "pin" },
        { id: "screw-1", name: "Leaf screw 1", kind: "screw", at: ["leaf_w*0.25", "leaf_l - 8", 0], axis: "z", d: 3.4 },
        { id: "screw-2", name: "Leaf screw 2", kind: "screw", at: ["leaf_w*0.75", "leaf_l - 8", 0], axis: "z", d: 3.4 },
      ],
      source: "Template: knuckles sit on the bed edge-on; the clearance cuts leave room for the other leaf's knuckles.",
    }),
  },
  {
    id: "uno-enclosure", title: "Arduino Uno enclosure", summary: "An open box that holds an Uno on four stand-offs at its official hole positions, with openings for the USB-B socket and the DC jack.",
    make: () => ({
      id: "", name: "Uno enclosure", material: "PLA", revision: 1,
      params: [
        { name: "wall", value: 2 }, { name: "floor", value: 2 }, { name: "clr", value: 1, label: "Clearance around the board" }, { name: "h", value: 30 }, { name: "stand_h", value: 5 },
        { name: "x0", value: "wall + clr" }, { name: "y0", value: "wall + clr" }, { name: "zb", value: "floor + stand_h", label: "Height of the board's underside" },
      ],
      features: [
        { id: "box", type: "hollowBox", size: ["68.58 + 2*x0", "53.34 + 2*y0", "h"], wall: "wall", floor: "floor", at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 3 } },
        { id: "so1", type: "cylinder", d: 6, h: "stand_h", at: ["x0 + 13.97", "y0 + 2.54", "floor"], axis: "z", op: "add" },
        { id: "so2", type: "cylinder", d: 6, h: "stand_h", at: ["x0 + 15.24", "y0 + 50.8", "floor"], axis: "z", op: "add" },
        { id: "so3", type: "cylinder", d: 6, h: "stand_h", at: ["x0 + 66.04", "y0 + 35.56", "floor"], axis: "z", op: "add" },
        { id: "so4", type: "cylinder", d: 6, h: "stand_h", at: ["x0 + 66.04", "y0 + 7.62", "floor"], axis: "z", op: "add" },
        { id: "h1", type: "hole", d: 2.8, at: ["x0 + 13.97", "y0 + 2.54", 0], axis: "z" },
        { id: "h2", type: "hole", d: 2.8, at: ["x0 + 15.24", "y0 + 50.8", 0], axis: "z" },
        { id: "h3", type: "hole", d: 2.8, at: ["x0 + 66.04", "y0 + 35.56", 0], axis: "z" },
        { id: "h4", type: "hole", d: 2.8, at: ["x0 + 66.04", "y0 + 7.62", 0], axis: "z" },
        { id: "usb", type: "box", size: ["wall + 2", 13, 12], at: [-1, "y0 + 38.1 - 6.5", "zb + 0.6"], op: "cut" },
        { id: "dc", type: "box", size: ["wall + 2", 10, 12], at: [-1, "y0 + 7.62 - 5", "zb + 0.6"], op: "cut" },
      ],
      mounts: [
        { id: "uno-1", name: "Stand-off (DC-jack corner)", kind: "screw", at: ["x0 + 13.97", "y0 + 2.54", "zb"], axis: "z", d: 2.8 },
        { id: "uno-2", name: "Stand-off (USB corner)", kind: "screw", at: ["x0 + 15.24", "y0 + 50.8", "zb"], axis: "z", d: 2.8 },
        { id: "uno-3", name: "Stand-off (right, upper)", kind: "screw", at: ["x0 + 66.04", "y0 + 35.56", "zb"], axis: "z", d: 2.8 },
        { id: "uno-4", name: "Stand-off (right, lower)", kind: "screw", at: ["x0 + 66.04", "y0 + 7.62", "zb"], axis: "z", d: 2.8 },
      ],
      source: "Template: stand-offs at the Uno's published hole positions (2.8 mm holes for M3 thread-forming screws). The USB and DC-jack openings are generous nominal sizes: check them against your board.",
    }),
  },
  {
    id: "sonar-mount", title: "HC-SR04 sensor mount", summary: "An upright plate with two openings for the ultrasonic sensor's transducers and a base with two M3 holes.",
    make: () => ({
      id: "", name: "HC-SR04 mount", material: "PLA", revision: 1,
      params: [
        { name: "w", value: 52 }, { name: "plate_h", value: 30 }, { name: "t", value: 3 }, { name: "base_d", value: 20 },
        { name: "trans_d", value: 16.6, label: "Transducer opening (16 mm + clearance)" }, { name: "pitch", value: 25.8, label: "Transducer centre spacing (measure yours)" }, { name: "trans_z", value: 16 },
      ],
      features: [
        { id: "plate", type: "box", size: ["w", "t", "plate_h"], at: [0, 0, 0], op: "add" },
        { id: "base", type: "box", size: ["w", "base_d", "t"], at: [0, 0, 0], op: "add" },
        { id: "rib-l", type: "extrude", profile: [{ x: 0, y: 0 }, { x: "base_d - 2", y: 0 }, { x: 0, y: "plate_h*0.6" }], h: 3, at: [0, 0, 0], op: "add" },
        { id: "eye-l", type: "hole", d: "trans_d", at: ["w/2 - pitch/2", 0, "trans_z"], axis: "y" },
        { id: "eye-r", type: "hole", d: "trans_d", at: ["w/2 + pitch/2", 0, "trans_z"], axis: "y" },
        { id: "f1", type: "hole", d: 3.4, at: ["w*0.25", "base_d - 7", 0], axis: "z" },
        { id: "f2", type: "hole", d: 3.4, at: ["w*0.75", "base_d - 7", 0], axis: "z" },
      ],
      mounts: [
        { id: "fix-1", name: "Base screw 1", kind: "screw", at: ["w*0.25", "base_d - 7", 0], axis: "z", d: 3.4 },
        { id: "fix-2", name: "Base screw 2", kind: "screw", at: ["w*0.75", "base_d - 7", 0], axis: "z", d: 3.4 },
      ],
      source: "Template: HC-SR04 modules vary between makers (nominal 45 × 20 mm board, 16 mm transducers about 26 mm apart): measure yours.",
    }),
  },
  {
    id: "toy-dog", title: "Toy dog", summary: "A small dog figure (about 85 mm long, 53 mm tall) standing on four legs: body, head, snout, ears, eyes and a tail. Its belly is an overhang, so it prints with supports.",
    make: () => ({
      id: "", name: "Toy dog", material: "PLA", revision: 1,
      params: [
        { name: "L", value: 50, label: "Body length" }, { name: "W", value: 22, label: "Body width" }, { name: "H", value: 18, label: "Body height" },
        { name: "leg", value: 16, label: "Leg height" }, { name: "legd", value: 8, label: "Leg thickness" },
        { name: "head", value: 20, label: "Head size" }, { name: "neck", value: 6 },
        { name: "z0", value: "leg" }, { name: "hx", value: "L - neck" }, { name: "hz", value: "leg + H - 6" },
      ],
      features: [
        { id: "leg-fl", type: "cylinder", d: "legd", h: "leg + 2", at: ["legd/2 + 2", "legd/2 + 1", 0], axis: "z", op: "add" },
        { id: "leg-fr", type: "cylinder", d: "legd", h: "leg + 2", at: ["legd/2 + 2", "W - legd/2 - 1", 0], axis: "z", op: "add" },
        { id: "leg-bl", type: "cylinder", d: "legd", h: "leg + 2", at: ["L - legd/2 - 2", "legd/2 + 1", 0], axis: "z", op: "add" },
        { id: "leg-br", type: "cylinder", d: "legd", h: "leg + 2", at: ["L - legd/2 - 2", "W - legd/2 - 1", 0], axis: "z", op: "add" },
        { id: "body", type: "box", size: ["L", "W", "H"], at: [0, 0, "z0"], op: "add", edges: { kind: "fillet", size: 6 } },
        { id: "head", type: "box", size: ["head", "head", "head - 2"], at: ["hx", "(W - head)/2", "hz"], op: "add", edges: { kind: "fillet", size: 5 } },
        { id: "snout", type: "box", size: [10, 12, 9], at: ["hx + head - 2", "(W - 12)/2", "hz + 2"], op: "add", edges: { kind: "fillet", size: 3 } },
        { id: "nose", type: "cylinder", d: 4, h: 3, at: ["hx + head + 7", "W/2", "hz + 8"], axis: "z", op: "add" },
        { id: "ear-l", type: "box", size: [6, 4, 8], at: ["hx + 3", "(W - head)/2 + 1", "hz + head - 3"], op: "add", edges: { kind: "fillet", size: 1.5 } },
        { id: "ear-r", type: "box", size: [6, 4, 8], at: ["hx + 3", "(W + head)/2 - 5", "hz + head - 3"], op: "add", edges: { kind: "fillet", size: 1.5 } },
        { id: "eyes", type: "hole", d: 3, at: ["hx + head - 6", 0, "hz + 12"], axis: "y" },
        { id: "tail", type: "box", size: [14, 4, 4], at: [-12, "W/2 - 2", "z0 + H - 6"], op: "add", edges: { kind: "fillet", size: 1.5 } },
      ],
      mounts: [],
      source: "Template: a toy figure made of simple shapes. Change the parameters to make it longer, taller or chunkier.",
    }),
  },
  // ── Building parts: walls, floors, roofs, beams, stairs, doors and windows for models of houses and
  // structures. Sizes are in millimetres for a printable scale model (at 1:50, a 200 mm wall is 10 m).
  {
    id: "bld-wall-openings", title: "Wall with door and window", summary: "A wall panel with a door opening at floor level and a window opening above a sill; every size and position is a parameter.",
    make: () => ({
      id: "", name: "Wall with door and window", material: "PLA", revision: 1,
      params: [{ name: "L", value: 200, label: "Length" }, { name: "T", value: 4, label: "Thickness" }, { name: "H", value: 60, label: "Height" },
        { name: "door_x", value: 30 }, { name: "door_w", value: 18 }, { name: "door_h", value: 42 },
        { name: "win_x", value: 120 }, { name: "win_w", value: 30 }, { name: "win_h", value: 18 }, { name: "sill", value: 24, label: "Window sill height" }],
      features: [
        { id: "wall", type: "box", size: ["L", "T", "H"], at: [0, 0, 0], op: "add" },
        { id: "door", type: "box", size: ["door_w", "T + 2", "door_h + 1"], at: ["door_x", -1, -1], op: "cut" },
        { id: "window", type: "box", size: ["win_w", "T + 2", "win_h"], at: ["win_x", -1, "sill"], op: "cut" },
      ],
      mounts: [],
      source: "Template (building): fit walls together with Fit faces; at 1:50 the default wall is 10 m long and 3 m high.",
    }),
  },
  {
    id: "bld-wall", title: "Plain wall", summary: "A plain wall panel: length, thickness and height.",
    make: () => ({ id: "", name: "Wall", material: "PLA", revision: 1, params: [{ name: "L", value: 150 }, { name: "T", value: 4 }, { name: "H", value: 60 }],
      features: [{ id: "wall", type: "box", size: ["L", "T", "H"], at: [0, 0, 0], op: "add" }], mounts: [], source: "Template (building)." }),
  },
  {
    id: "bld-floor", title: "Floor slab", summary: "A flat floor or base slab for a building.",
    make: () => ({ id: "", name: "Floor slab", material: "PLA", revision: 1, params: [{ name: "L", value: 200 }, { name: "W", value: 150 }, { name: "T", value: 3 }],
      features: [{ id: "slab", type: "box", size: ["L", "W", "T"], at: [0, 0, 0], op: "add" }], mounts: [], source: "Template (building): the base the walls stand on." }),
  },
  {
    id: "bld-roof", title: "Gable roof", summary: "A triangular gable roof. It is made standing on its end (that is also how it prints best); in the assembly turn it 90° about X.",
    make: () => ({ id: "", name: "Gable roof", material: "PLA", revision: 1, params: [{ name: "W", value: 158, label: "Width (house width + overhang)" }, { name: "rise", value: 40, label: "Ridge height" }, { name: "L", value: 208, label: "Length" }],
      features: [{ id: "roof", type: "extrude", profile: [{ x: 0, y: 0 }, { x: "W", y: 0 }, { x: "W/2", y: "rise" }], h: "L", at: [0, 0, 0], op: "add" }],
      mounts: [], source: "Template (building): printed on its triangular end, no supports needed. Place it, then turn it 90° about X so it lies over the walls." }),
  },
  {
    id: "bld-beam", title: "Beam", summary: "A rectangular beam with a fixing hole at each end.",
    make: () => ({ id: "", name: "Beam", material: "PLA", revision: 1, params: [{ name: "L", value: 120 }, { name: "W", value: 6 }, { name: "H", value: 8 }, { name: "hole", value: 3.2 }],
      features: [{ id: "beam", type: "box", size: ["L", "W", "H"], at: [0, 0, 0], op: "add" }, { id: "h1", type: "hole", d: "hole", at: [5, "W/2", 0], axis: "z" }, { id: "h2", type: "hole", d: "hole", at: ["L - 5", "W/2", 0], axis: "z" }],
      mounts: [{ id: "end1", name: "End hole 1", kind: "screw", at: [5, "W/2", "H"], axis: "z", d: "hole" }, { id: "end2", name: "End hole 2", kind: "screw", at: ["L - 5", "W/2", "H"], axis: "z", d: "hole" }],
      source: "Template (building)." }),
  },
  {
    id: "bld-column", title: "Column", summary: "A round column with a square base and cap.",
    make: () => ({ id: "", name: "Column", material: "PLA", revision: 1, params: [{ name: "d", value: 10 }, { name: "H", value: 60 }, { name: "base", value: 14 }],
      features: [
        { id: "foot", type: "box", size: ["base", "base", 3], at: [0, 0, 0], op: "add" },
        { id: "shaft", type: "cylinder", d: "d", h: "H - 6", at: ["base/2", "base/2", 3], axis: "z", op: "add" },
        { id: "cap", type: "box", size: ["base", "base", 3], at: [0, 0, "H - 3"], op: "add" },
      ], mounts: [], source: "Template (building)." }),
  },
  {
    id: "bld-stairs", title: "Stairs", summary: "A straight flight of six steps: width, step depth (run) and step height (rise).",
    make: () => ({ id: "", name: "Stairs", material: "PLA", revision: 1, params: [{ name: "W", value: 20 }, { name: "run", value: 6 }, { name: "rise", value: 4 }],
      features: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `step${i + 1}`, type: "box" as const, size: ["W", "run", `rise * ${i + 1}`], at: [0, `run * ${i}`, 0], op: "add" as const })),
      mounts: [], source: "Template (building): six solid steps, printable as they are." }),
  },
  {
    id: "bld-door", title: "Door", summary: "A door panel with a handle, to fit the wall's door opening.",
    make: () => ({ id: "", name: "Door", material: "PLA", revision: 1, params: [{ name: "w", value: 17.4, label: "Width (opening − clearance)" }, { name: "h", value: 41.6 }, { name: "t", value: 2 }],
      features: [{ id: "panel", type: "box", size: ["w", "t", "h"], at: [0, 0, 0], op: "add" }, { id: "handle", type: "cylinder", d: 1.6, h: 1.5, at: ["w - 3", "t", "h/2"], axis: "y", op: "add" }],
      mounts: [], source: "Template (building): 0.3 mm smaller than the opening each side, so it fits." }),
  },
  {
    id: "bld-window", title: "Window frame", summary: "A window frame with a cross bar and a sill, to fit the wall's window opening.",
    make: () => ({ id: "", name: "Window frame", material: "PLA", revision: 1, params: [{ name: "w", value: 29.4 }, { name: "h", value: 17.4 }, { name: "t", value: 2 }, { name: "bar", value: 1.6 }],
      features: [
        { id: "frame", type: "box", size: ["w", "t", "h"], at: [0, 0, 0], op: "add" },
        { id: "pane-l", type: "box", size: ["(w - 3*bar)/2", "t + 2", "h - 2*bar"], at: ["bar", -1, "bar"], op: "cut" },
        { id: "pane-r", type: "box", size: ["(w - 3*bar)/2", "t + 2", "h - 2*bar"], at: ["w/2 + bar/2", -1, "bar"], op: "cut" },
        { id: "sill", type: "box", size: ["w + 4", "t + 3", 1.2], at: [-2, -1, -1.2], op: "add" },
      ], mounts: [], source: "Template (building)." }),
  },
  {
    id: "bld-brick", title: "Brick", summary: "One brick (scale model): use Copy this part to lay rows of them.",
    make: () => ({ id: "", name: "Brick", material: "PLA", revision: 1, params: [{ name: "L", value: 12 }, { name: "W", value: 6 }, { name: "H", value: 4 }],
      features: [{ id: "brick", type: "box", size: ["L", "W", "H"], at: [0, 0, 0], op: "add", edges: { kind: "chamfer", size: 0.4 } }], mounts: [], source: "Template (building)." }),
  },
];
