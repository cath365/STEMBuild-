// A Workshop project: custom CAD parts, the 3D assembly (bodies and joints) and the electrical
// circuit, in one document. The circuit is a Maker Studio StudioDoc, so wiring checks, simulation
// and firmware use the existing engine; an electronic body points at its StudioDoc part.

import { cleanSketch } from "./sketch";
import type { StudioDoc } from "@/lib/studio/circuit";
import { parseDoc as parseStudioDoc } from "@/lib/studio/doc";
import { EMPTY_DOC } from "@/lib/studio/examples";
import { meshHash, type Feature, type Mount, type PartDef } from "./cad";
import { STOCK_BY_ID } from "./catalog";
import type { Transform, Vec } from "./fit";
import { GOAL, type Goal } from "@/lib/robotics/referee";
import type { ScenarioStep, TestReport, TestScenario } from "./scenarios";

export type Body =
  | { id: string; kind: "custom"; partId: string; name: string; t: Transform; colour: string }
  | { id: string; kind: "stock"; stockId: string; name: string; t: Transform; studioPartId?: string };
export type JointType = "fixed" | "revolute" | "prismatic";
export type Joint = {
  id: string; type: JointType; name: string;
  parent: string; child: string;
  /** Pivot point and axis, in the parent body's own coordinates (so the joint moves with the parent). */
  origin: Vec; axis: "x" | "y" | "z";
  min: number; max: number; value: number;
  /** An actuator in the circuit that drives this joint (a servo's angle, a motor's speed). */
  drive?: { studioPartId: string; kind: "servo-angle" | "motor-speed"; /** Servo angle at which the joint is at 0 (default 0). */ servoAt0?: number; /** +1 or −1: which way the joint turns as the servo angle grows. */ sign?: 1 | -1 };
};
/** How a part was virtually printed. */
export type PrintRecord = { printer: string; material: string; layers: number; seconds: number; grams: number; layerHeight: number; infill: number; at: number };
/** A finished virtual print of one revision of a project part. */
export type PartPrint = { partId: string; revision: number; record: PrintRecord };
export type ArenaSetup = { size: number; line?: boolean; goal?: Goal };
export type WorkshopProject = {
  version: 1; id: string; name: string; createdAt: number; updatedAt: number;
  parts: PartDef[];
  bodies: Body[];
  joints: Joint[];
  circuit: StudioDoc;
  revisions: { at: number; note: string }[];
  /** Finished virtual prints (added later: older project files have none). */
  prints: PartPrint[];
  /** Saved test scenarios and the reports of their runs (older project files have none). */
  tests: TestScenario[];
  reports: TestReport[];
  /** A square walled floor for a driving robot, side in mm, with or without a black line to follow and a goal to reach (older project files have none). */
  arena?: ArenaSetup;
  /** The arena as it was, while the robot is on a stand with its wheels off the ground. */
  restArena?: ArenaSetup;
};

/** Imported meshes are stored inside the project in the browser, whose storage is about 5 MB in all. */
export const MESH_LIMIT_TRIANGLES = 40_000;
export const PROJECT_LIMITS = { parts: 60, features: 120, bodies: 120, joints: 60, revisions: 50, bytes: 3_000_000 };

let counter = 0;
export const wid = (p: string) => `${p}${Date.now().toString(36)}${(counter = (counter + 1) % 1e6).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function newProject(name: string): WorkshopProject {
  const now = Date.now();
  return { version: 1, id: wid("ws"), name: name.trim().slice(0, 80) || "Untitled project", createdAt: now, updatedAt: now, parts: [], bodies: [], joints: [], circuit: { ...structuredClone(EMPTY_DOC), name: name.trim().slice(0, 80) }, revisions: [{ at: now, note: "Created" }], prints: [], tests: [], reports: [] };
}

// ───────────────────────── validation of saved / imported projects (untrusted) ─────────────────────────
const num = (v: unknown, lo = -1e5, hi = 1e5): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const idOk = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,48}$/.test(v);
const value = (v: unknown) => (num(v) ? v : typeof v === "string" && v.length <= 200 && /^[\w\s.+\-*/(),]*$/.test(v) ? v : 0);
const v3 = (v: unknown) => (Array.isArray(v) && v.length === 3 ? v.map(value) : [0, 0, 0]) as [number, number, number];
const vec = (v: unknown, lo = -1e5, hi = 1e5): Vec => (Array.isArray(v) && v.length === 3 && v.every((x) => num(x, lo, hi)) ? [v[0], v[1], v[2]] : [0, 0, 0]);
const axis = (v: unknown) => (v === "x" || v === "y" ? v : "z") as "x" | "y" | "z";
const op = (v: unknown) => (v === "cut" ? "cut" : "add") as "add" | "cut";

const colourOk = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
const profile = (v: unknown) => (Array.isArray(v) ? v.slice(0, 100).map((p) => { const q = p as Record<string, unknown>; return { x: value(q.x), y: value(q.y), ...(q.r !== undefined ? { r: value(q.r) } : {}) }; }) : []);

function cleanFeature(f: Record<string, unknown>): Feature | null {
  const out = cleanShape(f);
  return out && colourOk(f.colour) && "op" in out ? { ...out, colour: f.colour.toLowerCase() } : out;
}
function cleanShape(f: Record<string, unknown>): Feature | null {
  if (!idOk(f.id)) return null;
  const id = f.id;
  const edges = f.edges && typeof f.edges === "object" ? { kind: (f.edges as { kind?: unknown }).kind === "chamfer" ? "chamfer" as const : "fillet" as const, size: value((f.edges as { size?: unknown }).size) } : undefined;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter(idOk).slice(0, 40) : []);
  switch (f.type) {
    case "box": return { id, type: "box", size: v3(f.size), at: v3(f.at), op: op(f.op), ...(edges ? { edges } : {}) };
    case "hollowBox": return { id, type: "hollowBox", size: v3(f.size), wall: value(f.wall), floor: value(f.floor), at: v3(f.at), op: op(f.op), ...(edges ? { edges } : {}) };
    case "cylinder": return { id, type: "cylinder", d: value(f.d), h: value(f.h), at: v3(f.at), axis: axis(f.axis), op: op(f.op) };
    case "hole": return { id, type: "hole", d: value(f.d), at: v3(f.at), axis: axis(f.axis), ...(f.depth !== undefined ? { depth: value(f.depth) } : {}) };
    case "extrude": return Array.isArray(f.profile) ? { id, type: "extrude", profile: f.profile.slice(0, 100).map((p) => { const q = p as Record<string, unknown>; return { x: value(q.x), y: value(q.y), ...(q.r !== undefined ? { r: value(q.r) } : {}) }; }), h: value(f.h), at: v3(f.at), op: op(f.op) } : null;
    case "mirror": return { id, type: "mirror", of: ids(f.of), plane: axis(f.plane), offset: value(f.offset) };
    case "pattern": return { id, type: "pattern", of: ids(f.of), count: value(f.count), step: v3(f.step) };
    case "polar": return { id, type: "polar", of: ids(f.of), count: value(f.count), center: v3(f.center), axis: axis(f.axis) };
    case "sphere": return { id, type: "sphere", d: value(f.d), at: v3(f.at), op: op(f.op) };
    case "cone": return { id, type: "cone", d1: value(f.d1), d2: value(f.d2), h: value(f.h), at: v3(f.at), axis: axis(f.axis), op: op(f.op) };
    case "torus": return { id, type: "torus", d: value(f.d), tube: value(f.tube), at: v3(f.at), axis: axis(f.axis), op: op(f.op) };
    case "revolve": return Array.isArray(f.profile) ? { id, type: "revolve", profile: profile(f.profile), ...(f.degrees !== undefined ? { degrees: value(f.degrees) } : {}), at: v3(f.at), axis: axis(f.axis), op: op(f.op) } : null;
    case "shell": return { id, type: "shell", wall: value(f.wall), ...(f.openTop === true ? { openTop: true } : {}) };
    case "outline": {
      if (!Array.isArray(f.polys) || f.polys.length > 2000) return null;
      let points = 0;
      const polys: [number, number][][] = [];
      for (const poly of f.polys) {
        if (!Array.isArray(poly) || poly.length < 3) continue;
        const pts = poly.filter((q): q is [number, number] => Array.isArray(q) && q.length === 2 && num(q[0], -5000, 5000) && num(q[1], -5000, 5000)).map((q) => [q[0], q[1]] as [number, number]);
        points += pts.length;
        if (pts.length >= 3) polys.push(pts);
      }
      if (!polys.length || points > 60_000) return null;
      const t = f.text as Record<string, unknown> | undefined;
      const text = t && typeof t.value === "string" && typeof t.font === "string" && num(t.size, 0.5, 500) ? { text: { value: t.value.slice(0, 200), font: t.font.slice(0, 60), bold: t.bold === true, size: t.size as number } } : {};
      return { id, type: "outline", name: str(f.name, 80) || "Outline", polys, h: value(f.h), at: v3(f.at), op: op(f.op), ...text };
    }
    case "mesh": {
      const pos = f.positions, idx = f.indices;
      if (!Array.isArray(pos) || !Array.isArray(idx) || pos.length % 3 || idx.length % 3 || !idx.length) return null;
      if (idx.length / 3 > MESH_LIMIT_TRIANGLES || !pos.every((v) => num(v, -1e4, 1e4))) return null;
      const nv = pos.length / 3;
      if (!idx.every((i) => Number.isInteger(i) && i >= 0 && i < nv)) return null;
      return { id, type: "mesh", name: str(f.name, 80) || "Imported mesh", hash: meshHash(pos as number[], idx as number[]), positions: pos as number[], indices: idx as number[], at: v3(f.at), rot: v3(f.rot), op: op(f.op) };
    }
    default: return null;
  }
}
export function cleanPrintRecord(raw: unknown): PrintRecord | null {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== "object") return null;
  if (![r.layers, r.seconds, r.grams, r.layerHeight, r.infill, r.at].every((v) => num(v, 0, 1e14))) return null;
  return { printer: str(r.printer, 120), material: str(r.material, 12), layers: r.layers as number, seconds: r.seconds as number, grams: r.grams as number, layerHeight: r.layerHeight as number, infill: r.infill as number, at: r.at as number };
}

function cleanArena(raw: unknown): ArenaSetup | null {
  const a = raw as Record<string, unknown>;
  if (!a || typeof a !== "object" || !num(a.size, 600, 4000)) return null;
  const g = a.goal as Record<string, unknown> | undefined;
  return { size: a.size, ...(a.line === true ? { line: true } : {}), ...(g && typeof g === "object" && num(g.x, -2000, 2000) && num(g.y, -2000, 2000) && num(g.r, GOAL.min, GOAL.max) ? { goal: { x: g.x, y: g.y, r: g.r } } : {}) };
}
function cleanStep(raw: unknown, jointIds: Set<string>): ScenarioStep | null {
  const q = raw as Record<string, unknown>;
  if (!q || typeof q !== "object") return null;
  if (q.kind === "place" && num(q.mm, 0, 5000)) return { kind: "place", mm: q.mm as number };
  if (q.kind === "wait" && num(q.s, 0, 600)) return { kind: "wait", s: q.s as number };
  if (q.kind === "expect-joint" && typeof q.jointId === "string" && jointIds.has(q.jointId) && (q.op === "<=" || q.op === ">=") && num(q.deg, -1e4, 1e4)) return { kind: "expect-joint", jointId: q.jointId, op: q.op, deg: q.deg as number };
  if (q.kind === "reach-goal" && num(q.s, 1, 600)) return { kind: "reach-goal", s: q.s };
  if (q.kind === "follow-line" && num(q.s, 1, 600) && num(q.mm, 10, 500)) return { kind: "follow-line", s: q.s, mm: q.mm };
  if (q.kind === "drive" && num(q.cm, 1, 10_000) && num(q.s, 1, 600)) return { kind: "drive", cm: q.cm, s: q.s };
  if (q.kind === "no-touch") return { kind: "no-touch" };
  if (q.kind === "expect-serial" && typeof q.text === "string" && q.text.length && q.text.length <= 120) return { kind: "expect-serial", text: q.text };
  return null;
}
const texts = (v: unknown) => (Array.isArray(v) ? v.slice(0, 20).map((x) => str(x, 400)) : []);
function cleanReport(raw: unknown): TestReport | null {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== "object" || !idOk(r.id) || !num(r.at, 0, 1e14) || !["pass", "fail", "error"].includes(r.status as string)) return null;
  const results = Array.isArray(r.results) ? r.results.slice(0, 100).flatMap((x) => { const q = x as Record<string, unknown>; return q && num(q.step, 0, 1000) ? [{ step: q.step as number, text: str(q.text, 160), ok: q.ok === true ? true : q.ok === false ? false : null, observed: str(q.observed, 160) }] : []; }) : [];
  const c = (r.config ?? {}) as Record<string, unknown>;
  return {
    id: r.id, scenarioId: str(r.scenarioId, 48), scenarioName: str(r.scenarioName, 80), at: r.at as number, projectId: str(r.projectId, 48), projectName: str(r.projectName, 80),
    designRev: str(r.designRev, 16), firmwareRev: str(r.firmwareRev, 16), config: { sensorModel: str(c.sensorModel, 120), servoSpeed: str(c.servoSpeed, 120), controller: str(c.controller, 120) },
    results, status: r.status as TestReport["status"], ...(typeof r.error === "string" ? { error: r.error.slice(0, 300) } : {}),
    limitations: texts(r.limitations),
    ...(typeof r.arenaRev === "string" ? { arenaRev: r.arenaRev.slice(0, 16) } : {}),
    ...(Array.isArray(r.simulated) ? { simulated: texts(r.simulated) } : {}), ...(Array.isArray(r.assumed) ? { assumed: texts(r.assumed) } : {}),
    ...(Array.isArray(r.measured) ? { measured: r.measured.slice(0, 20).flatMap((x) => { const q = x as Record<string, unknown>; return q && typeof q === "object" ? [{ name: str(q.name, 80), value: str(q.value, 160) }] : []; }) } : {}),
  };
}

export function cleanPart(raw: unknown): PartDef | null {
  const p = raw as Record<string, unknown>;
  if (!p || !idOk(p.id)) return null;
  const params = Array.isArray(p.params) ? p.params.slice(0, 60).flatMap((x) => { const q = x as Record<string, unknown>; return typeof q.name === "string" && /^[A-Za-z_]\w{0,30}$/.test(q.name) ? [{ name: q.name, value: value(q.value), ...(typeof q.label === "string" ? { label: q.label.slice(0, 80) } : {}) }] : []; }) : [];
  const features = Array.isArray(p.features) ? p.features.slice(0, PROJECT_LIMITS.features).map((f) => cleanFeature(f as Record<string, unknown>)).filter((f): f is Feature => !!f) : [];
  const mounts: Mount[] = Array.isArray(p.mounts) ? p.mounts.slice(0, 60).flatMap((m) => { const q = m as Record<string, unknown>; return idOk(q.id) ? [{ id: q.id, name: str(q.name, 60) || q.id, kind: (["shaft", "hinge", "surface"].includes(q.kind as string) ? q.kind : "screw") as Mount["kind"], at: v3(q.at), axis: axis(q.axis), ...(q.d !== undefined ? { d: value(q.d) } : {}) }] : []; }) : [];
  const material = (["PETG", "ABS", "TPU"].includes(p.material as string) ? p.material : "PLA") as PartDef["material"];
  return { id: p.id, name: str(p.name, 80) || "Part", params, features, mounts, material, ...(colourOk(p.colour) ? { colour: p.colour.toLowerCase() } : {}), ...(num(p.scale, 0.01, 100) && p.scale !== 1 ? { scale: p.scale as number } : {}), revision: num(p.revision, 1, 1e6) ? Math.round(p.revision) : 1, ...(typeof p.source === "string" ? { source: p.source.slice(0, 300) } : {}), ...(p.sketch ? (() => { const sk = cleanSketch(p.sketch); return sk ? { sketch: sk } : {}; })() : {}) };
}

export function parseProject(raw: unknown): WorkshopProject | null {
  let data = raw;
  if (typeof raw === "string") { if (raw.length > PROJECT_LIMITS.bytes) return null; try { data = JSON.parse(raw); } catch { return null; } }
  const d = data as Record<string, unknown>;
  if (!d || d.version !== 1 || !idOk(d.id)) return null;
  const parts = Array.isArray(d.parts) ? d.parts.slice(0, PROJECT_LIMITS.parts).map(cleanPart).filter((p): p is PartDef => !!p) : [];
  const partIds = new Set(parts.map((p) => p.id));
  const circuit = parseStudioDoc(d.circuit) ?? structuredClone(EMPTY_DOC);
  const studioIds = new Set(circuit.parts.map((p) => p.id));
  const tf = (v: unknown): Transform => { const t = v as Record<string, unknown>; return { pos: vec(t?.pos), rot: vec(t?.rot, -720, 720) }; };
  const bodies: Body[] = (Array.isArray(d.bodies) ? d.bodies.slice(0, PROJECT_LIMITS.bodies) : []).flatMap((x): Body[] => {
    const b = x as Record<string, unknown>;
    if (!idOk(b.id)) return [];
    if (b.kind === "custom" && typeof b.partId === "string" && partIds.has(b.partId)) return [{ id: b.id, kind: "custom" as const, partId: b.partId, name: str(b.name, 80) || "Part", t: tf(b.t), colour: typeof b.colour === "string" && /^#[0-9a-f]{6}$/i.test(b.colour) ? b.colour : "#4f8fd6" }];
    if (b.kind === "stock" && typeof b.stockId === "string" && STOCK_BY_ID[b.stockId]) return [{ id: b.id, kind: "stock" as const, stockId: b.stockId, name: str(b.name, 80) || STOCK_BY_ID[b.stockId].name, t: tf(b.t), ...(typeof b.studioPartId === "string" && (studioIds.has(b.studioPartId) || b.studioPartId === "uno") ? { studioPartId: b.studioPartId } : {}) }];
    return [];
  });
  const bodyIds = new Set(bodies.map((b) => b.id));
  const joints: Joint[] = (Array.isArray(d.joints) ? d.joints.slice(0, PROJECT_LIMITS.joints) : []).flatMap((x) => {
    const j = x as Record<string, unknown>;
    if (!idOk(j.id) || typeof j.parent !== "string" || typeof j.child !== "string" || !bodyIds.has(j.parent) || !bodyIds.has(j.child) || j.parent === j.child) return [];
    const type = (j.type === "revolute" || j.type === "prismatic" ? j.type : "fixed") as JointType;
    const drive = j.drive && typeof j.drive === "object" ? j.drive as Record<string, unknown> : null;
    return [{ id: j.id, type, name: str(j.name, 60) || type, parent: j.parent, child: j.child, origin: vec(j.origin), axis: axis(j.axis), min: num(j.min, -1e4, 1e4) ? j.min : 0, max: num(j.max, -1e4, 1e4) ? j.max : 0, value: num(j.value, -1e4, 1e4) ? j.value : 0,
      ...(drive && typeof drive.studioPartId === "string" && studioIds.has(drive.studioPartId) ? { drive: { studioPartId: drive.studioPartId, kind: drive.kind === "motor-speed" ? "motor-speed" as const : "servo-angle" as const, ...(num(drive.servoAt0, 0, 180) ? { servoAt0: drive.servoAt0 } : {}), ...(drive.sign === -1 ? { sign: -1 as const } : {}) } } : {}) }];
  });
  return {
    version: 1, id: d.id, name: str(d.name, 80) || "Untitled project",
    createdAt: num(d.createdAt, 0, 1e14) ? d.createdAt : Date.now(), updatedAt: num(d.updatedAt, 0, 1e14) ? d.updatedAt : Date.now(),
    parts, bodies, joints, circuit,
    revisions: Array.isArray(d.revisions) ? d.revisions.slice(-PROJECT_LIMITS.revisions).flatMap((r) => { const q = r as Record<string, unknown>; return num(q.at, 0, 1e14) ? [{ at: q.at, note: str(q.note, 120) }] : []; }) : [],
    prints: (Array.isArray(d.prints) ? d.prints.slice(-PROJECT_LIMITS.parts * 4) : []).flatMap((x) => {
      const q = x as Record<string, unknown>;
      const record = cleanPrintRecord(q?.record);
      return q && typeof q.partId === "string" && partIds.has(q.partId) && num(q.revision, 1, 1e6) && record ? [{ partId: q.partId, revision: Math.round(q.revision as number), record }] : [];
    }),
    tests: (Array.isArray(d.tests) ? d.tests.slice(0, 30) : []).flatMap((x) => {
      const q = x as Record<string, unknown>;
      if (!q || !idOk(q.id) || !Array.isArray(q.steps)) return [];
      const jointIds = new Set(joints.map((j) => j.id));
      const steps = q.steps.slice(0, 60).map((st) => cleanStep(st, jointIds)).filter((st): st is ScenarioStep => !!st);
      return steps.length ? [{ id: q.id, name: str(q.name, 80) || "Test", steps }] : [];
    }),
    reports: (Array.isArray(d.reports) ? d.reports.slice(-20) : []).map(cleanReport).filter((r): r is TestReport => !!r),
    ...(cleanArena(d.arena) ? { arena: cleanArena(d.arena)! } : cleanArena(d.restArena) ? { restArena: cleanArena(d.restArena)! } : {}),
  };
}
