// Real components on the drawing board: a part's footprint from its data file (data/components/*.json)
// placed on the plan — the board outline, its port and keep-out zones as guides, and its mounting holes
// sized from the hole presets (docs/PRODUCT-VISION.md, Engineering standards). Drawn round with a
// plate, the holes go right through it (automatic holes); on their own they make nothing.
// Nothing is guessed: positions come from the data files, and values the data marks as not verified
// are reported so the user can measure them.

import { COMPONENT_DATA, unverified, type ComponentData } from "./component-data";
import type { CompRef, SkPt, SkShape } from "./sketch";

export type Mount = NonNullable<CompRef["mount"]>;
export const MOUNTS: { id: Mount; label: string }[] = [
  { id: "clear", label: "screw + nut (clearance)" },
  { id: "tap", label: "self-tapping screw" },
  { id: "insert", label: "heat-set insert" },
];

/** Hole presets (mm), FDM-compensated, from the vision's engineering standards. */
const PRESETS: Record<string, Partial<Record<Mount, number>>> = {
  M2: { clear: 2.4 },
  "M2.5": { clear: 2.9 },
  M3: { clear: 3.4, tap: 2.8, insert: 4.0 },
  M4: { clear: 4.5 },
  M5: { clear: 5.5 },
};
/** The screw a board's mounting hole is made for, from the hole's size. */
export function screwFor(boardD: number): string {
  return boardD < 2.6 ? "M2" : boardD < 2.95 ? "M2.5" : boardD < 3.8 ? "M3" : boardD < 4.8 ? "M4" : "M5";
}
/**
 * The plate hole for a board hole: its diameter, what it is (for the list), and a note when the
 * chosen fixing has no preset for that screw (then the clearance hole is used).
 */
export function plateHole(boardD: number, mount: Mount): { d: number; label: string; note?: string } {
  const screw = screwFor(boardD), p = PRESETS[screw];
  const d = p[mount];
  if (d !== undefined) return { d, label: `${screw} ${MOUNTS.find((m) => m.id === mount)!.label} Ø${d}` };
  return { d: p.clear!, label: `${screw} clearance Ø${p.clear}`, note: `No ${MOUNTS.find((m) => m.id === mount)!.label} preset for ${screw}: clearance holes (Ø${p.clear}) used.` };
}

/** Names a user can type after I (INSERT) for each component. */
const TYPED: Record<string, string> = {
  UNO: "arduino-uno", ARDUINO: "arduino-uno", "ARDUINO-UNO": "arduino-uno",
  PI: "raspberry-pi-4", PI4: "raspberry-pi-4", RPI: "raspberry-pi-4", RPI4: "raspberry-pi-4", "RASPBERRY-PI-4": "raspberry-pi-4",
  ESP32: "esp32-devkitc-v4", "ESP32-DEVKITC-V4": "esp32-devkitc-v4",
  DHT22: "dht22", DHT: "dht22",
  BUTTON: "tactile-switch-6x6", "TACTILE-SWITCH-6X6": "tactile-switch-6x6",
  STEPPER: "stepper-28byj48", "28BYJ48": "stepper-28byj48", "28BYJ-48": "stepper-28byj48", "STEPPER-28BYJ48": "stepper-28byj48",
  PICO: "pi-pico", PI5: "raspberry-pi-5", RPI5: "raspberry-pi-5",
  LCD: "lcd-1602", LCD1602: "lcd-1602", OLED: "oled-096-i2c",
  SG90: "sg90", SERVO: "sg90", HCSR04: "hc-sr04", SONAR: "hc-sr04", L298N: "l298n",
  NANO: "arduino-nano", MEGA: "arduino-mega", MICROBIT: "microbit-v2",
};
/** The short name shown in prompts for each component. */
export const TYPED_NAME: Record<string, string> = { "arduino-uno": "UNO", "raspberry-pi-4": "PI4", "esp32-devkitc-v4": "ESP32", dht22: "DHT22", "tactile-switch-6x6": "BUTTON", "stepper-28byj48": "28BYJ48", "pi-pico": "PICO", "raspberry-pi-5": "PI5", "lcd-1602": "LCD", "oled-096-i2c": "OLED", sg90: "SG90", "hc-sr04": "HCSR04", l298n: "L298N", "arduino-nano": "NANO", "arduino-mega": "MEGA", "microbit-v2": "MICROBIT" };
export const PART_LIST = Object.values(COMPONENT_DATA).map((d) => ({ id: d.id, name: d.name, typed: TYPED_NAME[d.id] ?? d.id.toUpperCase() }));
/** The data of a component by its id; undefined for anything else (never Object.prototype names read from a file). */
export const partData = (id: string): ComponentData | undefined => (Object.hasOwn(COMPONENT_DATA, id) ? COMPONENT_DATA[id] : undefined);
export const findPart = (text: string): ComponentData | null => {
  const t = text.trim(), up = t.toUpperCase();
  return partData(Object.hasOwn(TYPED, up) ? TYPED[up] : t.toLowerCase()) ?? null;
};

/**
 * A point of the board (mm from its lower-left corner) placed at `base`, turned `rot` degrees
 * (0/90/180/270) anticlockwise. With the board's `size` [length, width], `base` stays the lower-left
 * corner of the board as placed, however it is turned; without it, the board turns round `base`.
 */
export function place(p: SkPt, base: SkPt, rot: number, size: SkPt = [0, 0]): SkPt {
  const r = ((Math.round(rot / 90) % 4) + 4) % 4;
  const [x, y] = p, [L, W] = size;
  const q: SkPt = r === 0 ? [x, y] : r === 1 ? [W - y, x] : r === 2 ? [L - x, W - y] : [y, L - x];
  const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
  return [r3(base[0] + q[0]), r3(base[1] + q[1])];
}

/**
 * The pieces of a component placed on the plan, all in one group: outline, port zones and keep-outs
 * as guides; mounting holes as automatic holes (through any plate they are drawn on). The hole sizes
 * are the presets, which already allow for printing: the print hole-compensation setting leaves them alone.
 */
export function footprintShapes(d: ComponentData, base: SkPt, rot: number, mount: Mount, h: number, newId: () => string, group: string): SkShape[] {
  const L = d.outline.length, W = d.outline.width, size: SkPt = [L, W];
  const rect = (a: SkPt, b: SkPt): SkPt[] => [place(a, base, rot, size), place(b, base, rot, size)];
  const comp = (role: CompRef["role"], extra: Partial<CompRef> = {}): CompRef => ({ id: d.id, group, role, ...extra });
  const out: SkShape[] = [{ id: newId(), kind: "rect", pts: rect([0, 0], [L, W]), h, op: "add", v: 2, guide: true, name: d.name, comp: comp("outline") }];
  for (const p of d.ports) {
    const a = p.from, b = p.to, o = p.overhang;
    const zone: [SkPt, SkPt] | null = p.side === "-x" ? [[-o, a], [0, b]] : p.side === "+x" ? [[L, a], [L + o, b]] : p.side === "-y" ? [[a, -o], [b, 0]] : p.side === "+y" ? [[a, W], [b, W + o]] : null;
    if (zone && o > 0) out.push({ id: newId(), kind: "rect", pts: rect(zone[0], zone[1]), h, op: "add", v: 2, guide: true, name: p.name, comp: comp("port") });
  }
  for (const k of d.keepOut ?? []) {
    if (k.length > 0 && k.width > 0) out.push({ id: newId(), kind: "rect", pts: rect([k.x, k.y], [k.x + k.length, k.y + k.width]), h, op: "add", v: 2, guide: true, name: k.name, comp: comp("keepout") });
  }
  // A display's screen: a guide showing where to cut the window.
  if (d.window) out.push({ id: newId(), kind: "rect", pts: rect([d.window.x, d.window.y], [d.window.x + d.window.length, d.window.y + d.window.width]), h, op: "add", v: 2, guide: true, name: d.window.name, comp: comp("keepout") });
  for (const hole of d.holes) {
    const ph = plateHole(hole.d, mount), c = place([hole.x, hole.y], base, rot, size);
    out.push({ id: newId(), kind: "circle", pts: [c, [Math.round((c[0] + ph.d / 2) * 1000) / 1000, c[1]]], h, op: "auto", v: 2, name: hole.name, comp: comp("hole", { boardD: hole.d, mount }) });
  }
  return out;
}

/** Re-sizes the holes of one placed component for another way of fixing it. */
export function setGroupMount(shapes: SkShape[], group: string, mount: Mount): SkShape[] {
  return shapes.map((s) => {
    if (s.comp?.group !== group || s.comp.role !== "hole" || !s.comp.boardD) return s;
    const d = plateHole(s.comp.boardD, mount).d, c = s.pts[0];
    return { ...s, pts: [c, [Math.round((c[0] + d / 2) * 1000) / 1000, c[1]]], comp: { ...s.comp, mount } };
  });
}

/** What to tell the user after placing a part: hole sizes, fixing fallbacks, and data not verified. */
export function placeNote(d: ComponentData, mount: Mount): { text: string; warn: boolean } {
  const todo = unverified(d).filter((x) => x === "mounting holes" || x === "board outline");
  const notes: string[] = [];
  if (!d.holes.length && !d.holesVerified) notes.push(`${d.name}: no holes drawn. ${d.holesNote ?? "Their positions are not published."}`);
  else if (!d.holes.length) notes.push(`${d.name} has no mounting holes: hold it with a clip, standoffs or its pin rows.`);
  else {
    const sizes = [...new Set(d.holes.map((x) => plateHole(x.d, mount).label))];
    notes.push(`${d.name}: ${d.holes.length} hole${d.holes.length === 1 ? "" : "s"}, ${sizes.join(" / ")}. Draw a plate round it and they go through.`);
    for (const n of new Set(d.holes.map((x) => plateHole(x.d, mount).note).filter(Boolean))) notes.push(n!);
  }
  if (todo.length) notes.push(`⚠ Not verified in the data: ${todo.join(", ")}. Measure your part before printing.`);
  return { text: notes.join(" "), warn: todo.length > 0 };
}
