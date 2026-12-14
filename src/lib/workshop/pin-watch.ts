// What the program is doing to each pin right now, and where the code and the wiring disagree.
// For debugging: every pin that is wired or used, the name the sketch gives it, what it is wired to,
// and its level. The disagreements are faults no simulation of the robot can guess away: a sketch that
// reads D10 while the sensor is on D8 really does get nothing.

import { buildNets, type StudioDoc } from "@/lib/studio/circuit";
import { PART_BY_TYPE } from "@/lib/studio/parts";
import type { StudioPinMode } from "@/lib/avr-browser-engine";

/** Remove comments and text in quotes, so that nothing in them is taken for code. */
const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, " ");

/** Pins the sketch names (const int TRIG = 9; #define TRIG 9) and the ones it uses, as digital pin numbers. */
export function sketchPins(code: string): { names: Record<number, string[]>; used: Set<number>; /** Some pins are worked out while the program runs (a loop over pins): `used` is then not the whole list. */ partly: boolean } {
  const src = strip(code), value = new Map<string, number>();
  const num = (s: string): number | null => { const t = s.trim(); if (/^\d+$/.test(t)) return Number(t); const a = /^A([0-5])$/.exec(t); return a ? 14 + Number(a[1]) : value.get(t) ?? null; };
  for (const m of src.matchAll(/#define\s+(\w+)\s+(\w+)/g)) { const v = num(m[2]); if (v !== null) value.set(m[1], v); }
  for (const m of src.matchAll(/(?<!\(\s*)\b(?:int|byte|uint8_t|short|long)\s+([^;(){}]+);/g)) for (const d of m[1].split(",")) { const q = /^\s*(\w+)\s*=\s*(\w+)\s*$/.exec(d); const v = q ? num(q[2]) : null; if (q && v !== null) value.set(q[1], v); }
  const used = new Set<number>();
  let partly = false;
  const names: Record<number, string[]> = {};
  for (const m of src.matchAll(/\b(?:pinMode|digitalWrite|digitalRead|analogWrite|analogRead|pulseIn|tone|noTone|attach)\s*\(\s*(\w+)/g)) {
    const v = num(m[1]);
    if (v === null) partly = true;
    if (v === null || v > 19) continue;
    // analogRead(0) means A0.
    const pin = m[0].startsWith("analogRead") && v < 6 ? v + 14 : v;
    used.add(pin);
    if (value.has(m[1]) && !(names[pin] ??= []).includes(m[1])) names[pin].push(m[1]);
  }
  return { names, used, partly };
}

const label = (pin: number) => (pin < 14 ? `D${pin}` : `A${pin - 14}`);
/** Pins of parts that only listen to the Uno, and pins of sensors that answer it. */
const LISTENS: Record<string, RegExp> = { l298n: /^(in\d|en[ab])$/, ultrasonic: /^trig$/, servo: /^signal$/ };
const ANSWERS: Record<string, RegExp> = { ultrasonic: /^echo$/, "line-sensor": /^do$/, "ir-obstacle": /^out$/ };

export type PinRow = { pin: string; names: string[]; /** Parts on this pin: "L298N IN1". */ to: string[]; mode: StudioPinMode | null; high: boolean | null; /** Share of the time it is HIGH, for a pin that switches fast (PWM). */ duty: number; problem: string | null };
export type PinState = { mode: StudioPinMode[]; levels: boolean[]; duty: number[]; inputs: Record<number, boolean> };

/** One row per digital or analogue pin that is wired or used. `state` is null before the program has run. */
export function watchPins(doc: StudioDoc, state: PinState | null, nameOf: (partId: string) => string): PinRow[] {
  const { names, used, partly } = sketchPins(doc.code), nets = buildNets(doc), rows: PinRow[] = [];
  const ends = [...new Set(doc.wires.flatMap((w) => [w.a, w.b]))];
  for (let i = 0; i < 20; i++) {
    const pin = label(i), wired = ends.includes(`uno:${pin}`);
    if (!wired && !used.has(i)) continue;
    const net = nets.of(`uno:${pin}`);
    const on = wired ? ends.filter((e) => !e.startsWith("uno:") && nets.of(e) === net).flatMap((e) => { const [id, p] = e.split(":"), part = doc.parts.find((x) => x.id === id); return part && part.type !== "breadboard" ? [{ id, p, type: part.type, text: `${nameOf(id)} ${PART_BY_TYPE[part.type]?.pins.find((x) => x.id === p)?.label ?? p}` }] : []; }) : [];
    const mode = state?.mode[i] ?? null, output = mode === "output";
    const called = names[i]?.length ? ` (${names[i].join(", ")})` : "";
    const listener = on.find((x) => LISTENS[x.type]?.test(x.p)), answer = on.find((x) => ANSWERS[x.type]?.test(x.p));
    let problem: string | null = null;
    if (used.has(i) && !on.length) problem = `The program uses ${pin}${called}, but nothing is wired to it.`;
    else if (listener && !used.has(i) && !partly) problem = `${listener.text} is on ${pin}, but the program never uses ${pin}.`;
    else if (answer && !used.has(i) && !partly) problem = `${answer.text} is on ${pin}, but the program never reads ${pin}.`;
    else if (state && listener && !output && i < 14) problem = `The program has not made ${pin}${called} an OUTPUT, so it cannot drive ${listener.text}.`;
    else if (state && answer && output) problem = `The program drives ${pin}${called} as an OUTPUT, but ${answer.text} sends its signal there. It must be an INPUT.`;
    rows.push({ pin, names: names[i] ?? [], to: on.map((x) => x.text), mode, high: state && i < 14 ? (output ? state.levels[i] : state.inputs[i] ?? null) : null, duty: state?.duty[i] ?? 0, problem });
  }
  return rows;
}
