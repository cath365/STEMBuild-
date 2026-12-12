// STEP import: what STEMBuild does with a STEP file around the reader that understands its exact surfaces
// (OpenCascade). The reader gives every body as triangles, as close to the true surface as asked. Here the
// closeness is chosen, each body is welded and checked to be a closed solid, and becomes one shape in the
// part, with its name and colour. The exact surfaces themselves are not kept: printing works on triangles.

import { meshHash, type Feature } from "./cad";
import { weld } from "./mesh-import";
import { MESH_LIMIT_TRIANGLES, wid } from "./project";

/** One body as the reader returns it (occt-import-js): triangles in millimetres, colour parts 0 to 1. */
export type StepBody = { name?: string; color?: number[]; attributes: { position: { array: ArrayLike<number> } }; index: { array: ArrayLike<number> } };
export type StepResult = { success: boolean; meshes?: StepBody[] };
/** How far a triangle may stray from the true surface (mm), and the largest turn between neighbours (radians). */
export type StepDetail = { linear: number; angular: number };
/** Finest first: the next is tried only when a file gives more triangles than a part can hold. */
export const STEP_DETAIL: StepDetail[] = [{ linear: 0.02, angular: 0.2 }, { linear: 0.05, angular: 0.35 }, { linear: 0.1, angular: 0.5 }, { linear: 0.25, angular: 0.8 }];

export const STEP_TYPES = /\.(step|stp)$/i;
/** Every STEP file starts with this line, after optional blank space. */
export const isStep = (bytes: Uint8Array) => /^\uFEFF?\s*ISO-10303-21\s*;/.test(new TextDecoder().decode(bytes.subarray(0, 200)));

/** Closed: every edge is walked once in each direction, so inside and outside are certain. */
export function isClosed(indices: ArrayLike<number>) {
  const edges = new Set<string>();
  for (let t = 0; t < indices.length; t += 3) for (let i = 0; i < 3; i++) {
    const key = `${indices[t + i]},${indices[t + ((i + 1) % 3)]}`;
    if (edges.has(key)) return false;
    edges.add(key);
  }
  for (const e of edges) { const [a, b] = e.split(","); if (!edges.has(`${b},${a}`)) return false; }
  return edges.size > 0;
}

/**
 * The surface runs through itself: somewhere a line upwards enters twice before it leaves, or leaves before it
 * enters. The reader can pick the wrong side of a curved face (seen with a CATIA file); the result is still
 * closed, so only this shows that the shape is wrong. Looks along `n` × `n` lines, so a small fault can be missed.
 */
export function overlapsItself(p: ArrayLike<number>, indices: ArrayLike<number>, n = 24, slack = 0.1) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 2; a++) { lo[a] = Math.min(lo[a], p[i + a]); hi[a] = Math.max(hi[a], p[i + a]); }
  // Lines a little off centre, so they do not run along edges of a symmetrical part.
  const step = [0, 1].map((a) => (hi[a] - lo[a]) / n), at = (a: number, i: number) => lo[a] + (i + 0.4871 + a * 0.0317) * step[a];
  const hits: [number, number][][] = Array.from({ length: n * n }, () => []);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => indices[t + i] * 3), ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!area) continue;
    const first = (d: number, v: number) => Math.max(0, Math.ceil((v - lo[d]) / step[d] - 0.6)), last = (d: number, v: number) => Math.min(n - 1, Math.floor((v - lo[d]) / step[d]));
    for (let i = first(0, Math.min(ax, bx, cx)); i <= last(0, Math.max(ax, bx, cx)); i++) for (let j = first(1, Math.min(ay, by, cy)); j <= last(1, Math.max(ay, by, cy)); j++) {
      const x = at(0, i), y = at(1, j);
      const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, w = 1 - u - v;
      if (u >= 0 && v >= 0 && w >= 0) hits[i * n + j].push([u * p[a + 2] + v * p[b + 2] + w * p[c + 2], area < 0 ? 1 : -1]);   // facing down: going in
    }
  }
  return hits.some((h) => {
    h.sort((x, y) => x[0] - y[0]);
    let inside = 0;
    // Surfaces closer than `slack` count as touching: their order here is only rounding.
    return h.some(([z, d], i) => { inside += d; return i + 1 < h.length && h[i + 1][0] - z > slack && inside !== 0 && inside !== 1; });
  });
}

const hex = (c: number[]) => `#${c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("")}`;

/**
 * Read a STEP file into part features, one per closed body. `read` is the STEP reader; it is called with
 * finer detail first. Bodies that are only surfaces are left out and named in the notes.
 */
export async function stepFeatures(name: string, bytes: Uint8Array, read: (bytes: Uint8Array, d: StepDetail) => Promise<StepResult>): Promise<{ features: Feature[]; notes: string[] }> {
  if (!isStep(bytes)) throw new Error(`${name} is not a STEP file (it does not start with ISO-10303-21).`);
  let result: StepResult = { success: false }, used = STEP_DETAIL[0], triangles = 0;
  for (const d of STEP_DETAIL) {
    used = d; result = await read(bytes, d);
    if (!result.success) throw new Error(`${name} could not be read: the file is damaged, or uses something the STEP reader does not know. Export it again as STEP AP214 or AP242.`);
    triangles = (result.meshes ?? []).reduce((n, m) => n + m.index.array.length / 3, 0);
    if (triangles <= MESH_LIMIT_TRIANGLES) break;
  }
  // Assemblies can keep their parts in files of their own, which the browser cannot open by itself.
  const text = new TextDecoder().decode(bytes), elsewhere = [...new Set([...text.matchAll(/\bDOCUMENT_FILE\s*\(\s*'([^']+\.(?:stp|step))'/gi)].map((m) => m[1]))];
  const parts = elsewhere.slice(0, 6).join(", ") + (elsewhere.length > 6 ? ` and ${elsewhere.length - 6} more` : "");
  if (!triangles && elsewhere.length) throw new Error(`${name} is an assembly that keeps its parts in other files: ${parts}. Import those one by one, or export the assembly again as a single STEP file.`);
  if (!triangles) throw new Error(`${name} has no solid bodies (it may hold only sketches or curves).`);
  if (triangles > MESH_LIMIT_TRIANGLES) throw new Error(`${name} is too detailed: ${triangles.toLocaleString("en")} triangles even at ${used.linear} mm, and a part holds up to ${MESH_LIMIT_TRIANGLES.toLocaleString("en")}. Export fewer bodies, or remove small details such as threads and text.`);

  const features: Feature[] = [], open: string[] = [], wrong: string[] = [], names = new Map<string, number>(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  result.meshes!.forEach((m, n) => {
    const raw: number[] = [];
    for (let i = 0; i < m.index.array.length; i++) for (let a = 0; a < 3; a++) raw.push(m.attributes.position.array[m.index.array[i] * 3 + a]);
    const w = weld(raw), own = (m.name?.trim() || `${name.replace(STEP_TYPES, "")} body ${n + 1}`).slice(0, 70), same = (names.get(own) ?? 0) + 1;
    const label = same > 1 ? `${own} (${same})` : own;   // four bolts: bolt, bolt (2), bolt (3) …
    names.set(own, same);
    if (raw.some((v) => !Number.isFinite(v)) || !isClosed(w.indices)) { open.push(label); return; }
    if (overlapsItself(w.positions, w.indices)) { wrong.push(label); return; }
    for (let i = 0; i < w.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], w.positions[i]); hi[i % 3] = Math.max(hi[i % 3], w.positions[i]); }
    const positions = Array.from(w.positions, (v) => Math.round(v * 1e4) / 1e4), indices = Array.from(w.indices);
    features.push({ id: wid("f"), type: "mesh", name: label, hash: meshHash(positions, indices), positions, indices, at: [0, 0, 0], rot: [0, 0, 0], op: "add", ...(m.color && m.color.length >= 3 ? { colour: hex(m.color) } : {}) });
  });
  const list = (l: string[]) => l.slice(0, 5).join(", ") + (l.length > 5 ? ` and ${l.length - 5} more` : "");
  if (!features.length && wrong.length) throw new Error(`${name} was read, but the shape runs through itself (${list(wrong)}), so it is not what was drawn. Export it again from the CAD program with other STEP settings (AP203, AP214 or AP242), or as STL.`);
  if (!features.length) throw new Error(`${name} holds only open surfaces, not solid bodies, so there is nothing to print. Close or thicken the surfaces in the program that made it.`);
  const notes = [`${features.length === 1 ? "1 body" : `${features.length} bodies`}, in millimetres, curves within ${used.linear} mm of the exact shape.`];
  const largest = Math.max(...hi.map((v, a) => v - lo[a]));
  if (largest > 1000) notes.push(`It is ${(largest / 1000).toFixed(2)} m across: if that is not right, the units were set wrongly when the file was saved.`);
  if (open.length) notes.push(`Left out, because ${open.length === 1 ? "it is an open surface" : "they are open surfaces"}, not solid: ${list(open)}.`);
  if (wrong.length) notes.push(`Left out, because the shape read from the file runs through itself and would be wrong: ${list(wrong)}. Export ${wrong.length === 1 ? "it" : "them"} again with other STEP settings, or as STL.`);
  if (elsewhere.length) notes.push(`Some parts are kept in other files: ${parts}. Import those separately.`);
  return { features, notes };
}
