// Experiment framework for Maker Studio reference projects. A project is data: parts, wiring
// requirements (checked against the real nets), a sketch generated from the learner's own pins,
// and what "working" means, observed from the running AVR simulation. Breaking, fixing and saving
// are tracked the same way for every project.
import { buildNets, type Nets, type PartView, type PlacedPart, type StudioDoc } from "@/lib/studio/circuit";
import { PART_BY_TYPE, type PartType } from "@/lib/studio/parts";
import type { Check, Harness } from "@/lib/studio/challenges";
import type { Explain, Fault, Level } from "@/lib/studio/experiments/led-d8";

export type Target = "5V" | "GND" | "digital" | "pwm" | "analog" | "A4" | "A5" | "battery+" | "battery-gnd";
export type Req = { id: string; part: PartType; pin: string; to: Target; label: string; nth?: number };
export type ReqResult = { req: Req; ok: boolean; found: string; detail: string };

export type BuildGuide = {
  title: string; objective: string;
  bom: { qty: number; item: string }[];
  wiring: { from: string; to: string; via: string }[];
  electrical: string[]; firmware: string; steps: string[]; safety: string[]; testing: string[]; mistakes: string[];
  troubleshooting: { symptom: string; check: string }[]; limitations: string[];
};

/** One frame-sample of the running simulation: input settings and visible outputs, by part id. */
export type Sample = { t: number; inputs: Record<string, number | boolean | string>; outputs: Record<string, { lit?: boolean; on?: boolean; angle?: number; text?: string; /** Motor: signed speed −1…1. */ speed?: number }> };
export type Obs = {
  samples: Sample[];
  /** Times (emulated ms) at which each LED/buzzer/relay changed state during this run. */
  toggles: Record<string, number[]>;
  workingSeen: boolean;
  firstPeriodMs: number | null;
  faultAfterWorking: string | null;
  fixedAndWorking: boolean;
  saved: boolean;
  /** Serial output during this run. */
  serial: string;
};
export const EMPTY_OBS: Obs = { samples: [], toggles: {}, workingSeen: false, firstPeriodMs: null, faultAfterWorking: null, fixedAndWorking: false, saved: false, serial: "" };

export type Resolved = { parts: Record<string, PlacedPart[]>; reqs: ReqResult[]; pins: Record<string, string>; faults: Fault[]; ok: boolean };
export type Ctx = { doc: StudioDoc; resolved: Resolved; obs: Obs };
export type StepDef = { id: string; title: string; instruction: string; highlight?: string[]; done: (c: Ctx) => boolean };
export type Fact = { label: string; value: string; note?: string };

export type ExperimentDef = {
  id: string;
  title: string;
  level: "Beginner" | "Intermediate" | "Advanced";
  summary: string;
  /** "real code": the learner's sketch runs on the emulated ATmega328P. */
  platform: string;
  parts: { type: PartType; qty: number; label: string }[];
  reqs: Req[];
  extraFaults?: (doc: StudioDoc, nets: Nets, r: Omit<Resolved, "faults" | "ok">) => Fault[];
  /** A sketch for the learner's actual pins. */
  code: (pins: Record<string, string>) => string;
  /** The sketch drives the wired pins (and uses the right library calls). */
  codeOk: (code: string, pins: Record<string, string>) => boolean;
  /** Working, as seen in the simulation (not as claimed by the code). */
  working: (c: Ctx) => boolean;
  /** Sketch generated from the whole circuit (LED pins are found through their resistors). */
  codeDoc?: (doc: StudioDoc, pins: Record<string, string>) => string;
  /** Virtual builds: the named input → output cases, and which have been seen working in this run. */
  caseList?: string[];
  caseSeen?: (c: Ctx) => boolean[];
  /** Optional extra hands-on step after it runs (move a slider and watch the output follow). */
  interact?: StepDef;
  facts?: (c: Ctx) => Fact[];
  concepts: { title: string; explain: Explain }[];
  guide: BuildGuide;
  /** Test-bench assessment: drives inputs and measures outputs on the learner's build. */
  assess: (h: Harness, r: Resolved) => Promise<Check[]>;
  brief: string;
};

const PWM = new Set(["D3", "D5", "D6", "D9", "D10", "D11"]);
export const pinNumber = (unoPin: string) => (unoPin.startsWith("A") ? 14 + Number(unoPin.slice(1)) : Number(unoPin.slice(1)));
const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
/** The sketch mentions this pin (as a number, or An for analogue pins). */
export const codeUses = (code: string, unoPin: string) => {
  const c = stripComments(code);
  return unoPin.startsWith("A") ? new RegExp(`\\b${unoPin}\\b`).test(c) : new RegExp(`(?<![\\w.])${pinNumber(unoPin)}(?![\\w.])`).test(c);
};

function checkTarget(doc: StudioDoc, nets: Nets, part: PlacedPart, req: Req): ReqResult {
  const net = nets.of(`${part.id}:${req.pin}`);
  const info = nets.info.get(net);
  const unoPins = (info?.pins ?? []).filter((p) => /^[DA]\d+$/.test(p));
  const where = info?.gnd ? "GND" : info?.v5 ? "5V" : info?.v33 ? "3.3V" : unoPins[0] ?? "nothing";
  const pinLabel = `${PART_BY_TYPE[part.type].name} ${PART_BY_TYPE[part.type].pins.find((p) => p.id === req.pin)?.label ?? req.pin}`;
  const fail = (detail: string): ReqResult => ({ req, ok: false, found: where, detail: `${pinLabel}: ${detail}` });
  switch (req.to) {
    case "5V": return info?.v5 ? { req, ok: true, found: "5V", detail: "" } : fail(where === "nothing" ? "not connected to 5V." : `goes to ${where}, not 5V.`);
    case "GND": return info?.gnd ? { req, ok: true, found: "GND", detail: "" } : fail(where === "nothing" ? "not connected to GND." : `goes to ${where}, not GND.`);
    case "A4": case "A5": return unoPins.includes(req.to) ? { req, ok: true, found: req.to, detail: "" } : fail(`must go to ${req.to} (${req.to === "A4" ? "SDA" : "SCL"} on the Uno), but goes to ${where}.`);
    case "analog": { const p = unoPins.find((x) => x.startsWith("A")); return p ? { req, ok: true, found: p, detail: "" } : fail(`must go to an analogue pin A0–A5, but goes to ${where}.`); }
    case "digital": case "pwm": {
      const p = unoPins.find((x) => x.startsWith("D") && (req.to === "digital" || PWM.has(x)));
      if (!p) return fail(req.to === "pwm" ? `must go to a PWM pin (~3, 5, 6, 9, 10, 11), but goes to ${where}.` : `must go to a digital pin, but goes to ${where}.`);
      if (p === "D0" || p === "D1") return { req, ok: false, found: p, detail: `${pinLabel}: ${p} is a serial line shared with USB; use D2–D13.` };
      return { req, ok: true, found: p, detail: "" };
    }
    case "battery+": {
      const bat = doc.parts.find((b) => b.type === "battery" && nets.of(`${b.id}:plus`) === net);
      if (bat) return { req, ok: true, found: "battery +", detail: "" };
      if (info?.v5) return { req, ok: true, found: "5V", detail: "" };
      return fail(`needs a supply: a 4.8–6 V battery pack + (best for servos) or 5V.`);
    }
    case "battery-gnd": return info?.gnd ? { req, ok: true, found: "GND", detail: "" } : fail("must join the Arduino GND (common ground), or the signal has no reference.");
  }
}

export function resolve(doc: StudioDoc, def: ExperimentDef): Resolved {
  const nets = buildNets(doc);
  const parts: Record<string, PlacedPart[]> = {};
  for (const p of def.parts) parts[p.type] = doc.parts.filter((x) => x.type === p.type);
  const reqs: ReqResult[] = [];
  for (const req of def.reqs) {
    const part = parts[req.part]?.[req.nth ?? 0] ?? doc.parts.filter((x) => x.type === req.part)[req.nth ?? 0];
    if (!part) { reqs.push({ req, ok: false, found: "nothing", detail: `Add a ${PART_BY_TYPE[req.part].name}.` }); continue; }
    reqs.push(checkTarget(doc, nets, part, req));
  }
  const pins = Object.fromEntries(reqs.filter((r) => r.ok && /^[DA]\d+$/.test(r.found)).map((r) => [r.req.id, r.found]));
  const base = { parts, reqs, pins };
  const faults: Fault[] = [];
  // Two signal requirements on one pin is a wiring mistake (TRIG and ECHO on the same pin, for example).
  const used = new Map<string, string>();
  for (const r of reqs) if (r.ok && /^[DA]\d+$/.test(r.found)) {
    if (used.has(r.found)) faults.push({ id: `shared-${r.found}`, title: `Two signals share ${r.found}`, explain: { beginner: `${used.get(r.found)} and ${r.req.label} are both wired to ${r.found}. Each signal needs its own pin.`, advanced: `Shorting two module outputs (or an input and output) on one net makes the pin's level undefined and can cause bus contention.` } });
    else used.set(r.found, r.req.label);
  }
  for (const r of reqs.filter((x) => !x.ok && x.found !== "nothing")) faults.push({ id: `req-${r.req.id}`, title: `${r.req.label}: wrong connection`, explain: { beginner: r.detail, advanced: r.detail } });
  faults.push(...(def.extraFaults?.(doc, nets, base) ?? []));
  return { ...base, faults, ok: reqs.every((r) => r.ok) && !faults.length };
}

/** Steps every project shares: parts, wiring per part, check, code, run, (interact), break, fix, save. */
export function genericSteps(def: ExperimentDef): StepDef[] {
  const byPart = [...new Set(def.reqs.map((r) => r.part))];
  return [
    { id: "parts", title: "Add the parts", instruction: `Add ${def.parts.map((p) => `${p.qty > 1 ? `${p.qty} × ` : ""}${p.label}`).join(", ")} from the parts list.`, done: (c) => c.obs.workingSeen || def.parts.every((p) => (c.resolved.parts[p.type]?.length ?? 0) >= p.qty) },
    ...byPart.map((type): StepDef => {
      const reqs = def.reqs.filter((r) => r.part === type);
      return {
        id: `wire-${type}`, title: `Wire the ${PART_BY_TYPE[type].name}`,
        instruction: reqs.map((r) => r.label).join("; ") + ".",
        highlight: reqs.flatMap((r) => (r.to === "5V" ? ["uno:5V"] : r.to === "GND" ? ["uno:GND_B1", "uno:GND_T"] : r.to === "A4" ? ["uno:A4"] : r.to === "A5" ? ["uno:A5"] : [])),
        // Proven by a working run: deliberately breaking it later does not un-tick the build steps.
        done: (c) => c.obs.workingSeen || c.resolved.reqs.filter((r) => r.req.part === type).every((r) => r.ok),
      };
    }),
    { id: "check", title: "Check the circuit", instruction: "Every connection must be right before power: the panel lists anything still wrong.", done: (c) => c.obs.workingSeen || c.resolved.ok },
    { id: "code", title: "Load a sketch for your wiring", instruction: "Insert the sketch generated for the pins you actually used, or write your own.", done: (c) => c.obs.workingSeen || def.codeOk(c.doc.code, c.resolved.pins) },
    { id: "run", title: "Run it", instruction: "Press Run: your sketch is compiled and runs on the emulated ATmega328P. The step completes when the outputs actually behave as intended.", done: (c) => c.obs.workingSeen },
    ...(def.interact ? [def.interact] : []),
    { id: "break", title: "Break it on purpose", instruction: "Introduce a fault (move a wire to the wrong pin, remove GND, swap two signals) and see what the check and the simulation do.", done: (c) => c.obs.faultAfterWorking !== null },
    { id: "fix", title: "Diagnose and fix it", instruction: "Use the fault explanation to repair it, then run until it works again.", done: (c) => c.obs.faultAfterWorking !== null && c.obs.fixedAndWorking },
    { id: "save", title: "Save your work", instruction: "Save to your account (File → Save now) or export the project file.", done: (c) => c.obs.saved },
  ];
}

/** Steps complete in order: a later step only counts once the earlier ones are done. */
export function evaluateSteps(steps: StepDef[], c: Ctx) {
  let open = true;
  return steps.map((s) => { const d = open && s.done(c); if (!d) open = false; return { id: s.id, title: s.title, instruction: s.instruction, highlight: s.highlight, done: d }; });
}

/** Record one frame of the simulation into the observations (pure; the studio stores the result). */
export function observeFrame(obs: Obs, t: number, doc: StudioDoc, views: Record<string, PartView>, serial: string, pressed: ReadonlySet<string> = new Set()): Obs {
  const outputs: Sample["outputs"] = {}, inputs: Sample["inputs"] = {};
  const toggles = { ...obs.toggles };
  let changed = false;
  for (const p of doc.parts) {
    const v = views[p.id] ?? {};
    for (const [k, val] of Object.entries(p.props)) if (typeof val === "number" || typeof val === "boolean") inputs[`${p.id}.${k}`] = val;
    if (p.type === "button") inputs[`${p.id}.pressed`] = pressed.has(p.id);
    const o: Sample["outputs"][string] = {};
    if (p.type === "led" || p.type === "active-buzzer" || p.type === "buzzer") o.lit = !v.burnt && ((v.brightness ?? 0) > 0.4 || (v.frequency ?? 0) > 0);
    if (p.type === "relay") o.on = v.direction === 1;
    if (p.type === "servo" && v.angle !== undefined) o.angle = v.angle;
    if ((p.type === "lcd1602" || p.type === "oled") && v.lines) o.text = v.lines.join("\n");
    if (p.type === "seven-segment" && v.segments) o.text = sevenSegDigit(v.segments);
    if (p.type === "traffic-light" && v.segments) o.text = `${(v.segments.r ?? 0) > 0.4 ? "R" : ""}${(v.segments.y ?? 0) > 0.4 ? "Y" : ""}${(v.segments.g ?? 0) > 0.4 ? "G" : ""}`;
    if (p.type === "motor-driver" || p.type === "vibration-motor") o.speed = Math.round((v.speed ?? 0) * (p.type === "motor-driver" ? v.direction ?? 0 : 1) * 100) / 100;
    if (p.type === "dc-motor") o.speed = Math.round((v.speed ?? 0) * 100) / 100;
    outputs[p.id] = o;
    const prev = obs.samples.at(-1)?.outputs[p.id];
    const state = o.lit ?? o.on;
    if (state !== undefined && prev && (prev.lit ?? prev.on) !== state) { toggles[p.id] = [...(toggles[p.id] ?? []).slice(-30), t]; changed = true; }
  }
  const last = obs.samples.at(-1);
  const moved = last ? doc.parts.some((p) => { const a = last.outputs[p.id], b = outputs[p.id]; return !a || a.text !== b.text || a.speed !== b.speed || a.angle !== b.angle; }) || Object.keys(inputs).some((k) => last.inputs[k] !== inputs[k]) : true;
  const due = !last || t - last.t >= 100 || changed || moved;
  if (!due && serial === obs.serial) return obs;
  return { ...obs, toggles, serial, samples: due ? [...obs.samples.slice(-399), { t, inputs, outputs }] : obs.samples };
}

/** Distances printed by the sketch ("distance:123.4"), in order. */
export const serialValues = (serial: string, key: string) => [...serial.matchAll(new RegExp(`${key}\\s*[:=]\\s*(-?\\d+(?:\\.\\d+)?)`, "gi"))].map((m) => Number(m[1]));

export type ExplainLevel = Level;

const DIGITS: Record<string, string> = { abcdef: "0", bc: "1", abdeg: "2", abcdg: "3", bcfg: "4", acdfg: "5", acdefg: "6", abc: "7", abcdefg: "8", abcdfg: "9" };
/** The digit a 7-segment display shows ("" when blank, "?" for a pattern that is not a digit). */
export function sevenSegDigit(segments: Record<string, number>): string {
  const lit = "abcdefg".split("").filter((x) => (segments[x] ?? 0) > 0.4).join("");
  return lit ? DIGITS[lit] ?? "?" : "";
}
