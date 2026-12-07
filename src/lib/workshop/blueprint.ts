// Blueprint sheets: front, back, side and top views of a whole model (or one part) on an A3 sheet,
// laid out like a vehicle or building blueprint: the two end views side by side, the long side view
// under them, the top view at the bottom, a ground line, and dimension chains in millimetres.
//
// How it is drawn:
// - The views are true orthographic projections of the model's solid meshes, placed as assembled.
// - Lines are feature edges (where faces meet at an angle) plus silhouette edges (the outline of
//   round surfaces such as wheels), so curved parts get their outline.
// - Hidden lines are removed with a depth buffer: every line is sampled and kept only where nothing
//   in front of it covers it. Optionally hidden lines are drawn dashed instead, as in engineering
//   drawings. The depth test has a resolution of about 1/1400 of the model's size: lines closer
//   than that to a covering surface may be shown or hidden wrongly.
// - Dimension chains: along the length, from the ends to the centres of the parts that stand on the
//   ground (a car's wheels: overhang, wheelbase, overhang); across, the distance between the
//   outermost ground parts' centres (a car's track); and the overall length, width and height.

import type { MeshData } from "./cad";
import { apply, type Pose } from "./kinematics";

type V3 = [number, number, number];
export type BlueprintBody = { name: string; mesh: MeshData; pose: Pose };
export type BlueprintInfo = { title: string; project: string; date?: string; note?: string };
export type BlueprintOptions = { hidden?: "removed" | "dashed"; /** Which horizontal axis is the model's length; default: the longer one. */ length?: "x" | "y" };
export type Blueprint = {
  svg: string; scale: string; sheet: string;
  /** Overall length, width, height (mm). */
  size: { length: number; width: number; height: number };
  /** Dimension chain along the length (mm, sums to the length), and the track across, if any. */
  chain: number[]; track: number | null;
  lines: number; hiddenLines: number;
};

const SCALES: [number, string][] = [[10, "10:1"], [5, "5:1"], [2, "2:1"], [1, "1:1"], [0.5, "1:2"], [0.2, "1:5"], [0.1, "1:10"], [0.05, "1:20"], [0.02, "1:50"], [0.01, "1:100"], [0.005, "1:200"], [0.002, "1:500"], [0.001, "1:1000"]];
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A box body (stock electronics are drawn as their outline box). Local corner at the origin. */
export function boxMesh(size: V3): MeshData {
  const [x, y, z] = size;
  const p = [0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z];
  const f = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions: new Float32Array(p), indices: new Uint32Array(f) };
}

type Edge = { a: V3; b: V3; n1: V3; n2: V3 | null };
type Tri = [V3, V3, V3];
type Body = { name: string; tris: Tri[]; edges: Edge[]; min: V3; max: V3 };

/** World-space triangles and edges (with the normals of the faces on each side) of one body. */
function prepare(b: BlueprintBody): Body {
  const { positions: p, indices: ix } = b.mesh;
  const key = (i: number) => `${r2(p[3 * i])},${r2(p[3 * i + 1])},${r2(p[3 * i + 2])}`;
  const weld = new Map<string, number>(), id: number[] = [];
  for (let i = 0; i < p.length / 3; i++) { const k = key(i); if (!weld.has(k)) weld.set(k, i); id[i] = weld.get(k)!; }
  const world: V3[] = [];
  const at = (i: number) => (world[i] ??= apply(b.pose, [p[3 * i], p[3 * i + 1], p[3 * i + 2]]) as V3);
  const tris: Tri[] = [], normals: V3[] = [];
  const edges = new Map<string, { a: number; b: number; faces: number[] }>();
  for (let t = 0; t < ix.length / 3; t++) {
    const [a, b2, c] = [id[ix[3 * t]], id[ix[3 * t + 1]], id[ix[3 * t + 2]]];
    const A = at(a), B = at(b2), C = at(c);
    tris.push([A, B, C]);
    const n = cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]);
    const len = Math.hypot(...n) || 1;
    normals.push([n[0] / len, n[1] / len, n[2] / len]);
    for (const [u, v] of [[a, b2], [b2, c], [c, a]]) {
      if (u === v) continue;
      const k = u < v ? `${u}|${v}` : `${v}|${u}`;
      const e = edges.get(k) ?? { a: Math.min(u, v), b: Math.max(u, v), faces: [] };
      e.faces.push(t); edges.set(k, e);
    }
  }
  const out: Edge[] = [];
  for (const e of edges.values()) out.push({ a: at(e.a), b: at(e.b), n1: normals[e.faces[0]], n2: e.faces.length === 2 ? normals[e.faces[1]] : null });
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const v of t) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
  return { name: b.name, tris, edges: out, min, max };
}

type View = { id: "front" | "back" | "side" | "top"; label: string; R: V3; U: V3; F: V3 };
function viewsFor(length: "x" | "y"): View[] {
  // R: right on the sheet, U: up on the sheet, F: the direction the viewer looks (F = −(R × U)).
  const v = (id: View["id"], label: string, R: V3, U: V3): View => { const c = cross(R, U); return { id, label, R, U, F: [-c[0], -c[1], -c[2]] }; };
  return length === "x"
    ? [v("front", "FRONT (from −X)", [0, -1, 0], [0, 0, 1]), v("back", "BACK (from +X)", [0, 1, 0], [0, 0, 1]), v("side", "SIDE (from −Y)", [1, 0, 0], [0, 0, 1]), v("top", "TOP", [1, 0, 0], [0, 1, 0])]
    : [v("front", "FRONT (from −Y)", [1, 0, 0], [0, 0, 1]), v("back", "BACK (from +Y)", [-1, 0, 0], [0, 0, 1]), v("side", "SIDE (from +X)", [0, 1, 0], [0, 0, 1]), v("top", "TOP", [0, 1, 0], [-1, 0, 0])];
}

const N = 1400;   // depth-buffer resolution along the larger side of a view

/** Visible (and hidden) pieces of every line of one view, in model units (u right, v up). */
function project(bodies: Body[], view: View, hiddenToo: boolean) {
  const { R, U, F } = view;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (const b of bodies) for (const t of b.tris) for (const p of t) {
    const u = dot(p, R), v = dot(p, U), d = dot(p, F);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); d0 = Math.min(d0, d); d1 = Math.max(d1, d);
  }
  const span = Math.max(u1 - u0, v1 - v0, 1e-6), px = span / N;
  const W = Math.ceil((u1 - u0) / px) + 3, H = Math.ceil((v1 - v0) / px) + 3;
  const zb = new Float32Array(W * H).fill(Infinity);
  const X = (u: number) => (u - u0) / px + 1, Y = (v: number) => (v - v0) / px + 1;
  // Depth buffer: nearest surface depth at every pixel centre.
  for (const b of bodies) for (const [A, B, C] of b.tris) {
    const ax = X(dot(A, R)), ay = Y(dot(A, U)), az = dot(A, F);
    const bx = X(dot(B, R)), by = Y(dot(B, U)), bz = dot(B, F);
    const cx = X(dot(C, R)), cy = Y(dot(C, U)), cz = dot(C, F);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const xa = Math.max(0, Math.floor(Math.min(ax, bx, cx))), xb = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const ya = Math.max(0, Math.floor(Math.min(ay, by, cy))), yb = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const z = w0 * az + w1 * bz + w2 * cz, i = y * W + x;
      if (z < zb[i]) zb[i] = z;
    }
  }
  // A point is hidden when even the farthest surface around it is clearly in front of it.
  const eps = Math.max(1e-3, (d1 - d0) * 0.004) + px * 1.5;
  const hidden = (x: number, y: number, d: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    let far = -Infinity;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = ix + i, yy = iy + j;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) { far = Infinity; continue; }
      far = Math.max(far, zb[yy * W + xx]);
    }
    return d > far + eps;
  };
  const vis: [number, number, number, number][] = [], hid: [number, number, number, number][] = [];
  for (const b of bodies) for (const e of b.edges) {
    const f1 = dot(e.n1, F), f2 = e.n2 ? dot(e.n2, F) : 0;
    const sharp = !e.n2 || dot(e.n1, e.n2) < Math.cos((20 * Math.PI) / 180);
    const silhouette = !!e.n2 && f1 * f2 < 0;
    if (!sharp && !silhouette) continue;
    const ua = dot(e.a, R), va = dot(e.a, U), da = dot(e.a, F), ub = dot(e.b, R), vb = dot(e.b, U), db = dot(e.b, F);
    const lenPx = Math.hypot(ub - ua, vb - va) / px;
    if (lenPx < 0.3) continue;                                   // seen end-on: a point
    const n = Math.max(2, Math.ceil(lenPx / 0.7));
    let start = 0, state = hidden(X(ua), Y(va), da);
    const push = (t0: number, t1: number, h: boolean) => {
      if (t1 - t0 < 1e-6) return;
      const seg: [number, number, number, number] = [ua + (ub - ua) * t0, va + (vb - va) * t0, ua + (ub - ua) * t1, va + (vb - va) * t1];
      (h ? hid : vis).push(seg);
    };
    for (let i = 1; i <= n; i++) {
      const t = i / n, h = hidden(X(ua + (ub - ua) * t), Y(va + (vb - va) * t), da + (db - da) * t);
      if (h !== state) { const tm = (i - 0.5) / n; push(start, tm, state); start = tm; state = h; }
    }
    push(start, 1, state);
  }
  return { vis, hid: hiddenToo ? hid : [], hiddenCount: hid.length, box: { u0, u1, v0, v1 } };
}

/** Points along the length (or width) at the centres of the bodies standing on the ground. */
function groundCentres(bodies: Body[], axis: 0 | 1, min: V3, max: V3) {
  if (bodies.length < 2) return [];
  const span = max[axis] - min[axis], tol = Math.max(0.5, (max[2] - min[2]) * 0.01);
  const pts = bodies
    .filter((b) => b.min[2] <= min[2] + tol && b.max[axis] - b.min[axis] < span * 0.8)
    .map((b) => (b.min[axis] + b.max[axis]) / 2).sort((a, c) => a - c);
  const merged: number[] = [];
  for (const p of pts) if (!merged.length || p - merged[merged.length - 1] > span * 0.02) merged.push(p);
  return merged;
}

export function blueprint(input: BlueprintBody[], info: BlueprintInfo, opts: BlueprintOptions = {}): Blueprint {
  const bodies = input.filter((b) => b.mesh.indices.length).map(prepare);
  if (!bodies.length) throw new Error("Nothing to draw: the model has no solid parts yet.");
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b.min[k]); max[k] = Math.max(max[k], b.max[k]); }
  const lengthAxis = opts.length ?? (max[0] - min[0] >= max[1] - min[1] ? "x" : "y");
  const li = lengthAxis === "x" ? 0 : 1, wi = 1 - li;
  const L = max[li] - min[li], Wd = max[wi] - min[wi], Ht = max[2] - min[2];
  const views = viewsFor(lengthAxis);
  const proj = Object.fromEntries(views.map((v) => [v.id, { view: v, ...project(bodies, v, opts.hidden === "dashed") }])) as Record<View["id"], ReturnType<typeof project> & { view: View }>;

  // Dimension chains.
  const lc = groundCentres(bodies, li as 0 | 1, min, max), wc = groundCentres(bodies, wi as 0 | 1, min, max);
  const stops = [min[li], ...lc.filter((p) => p - min[li] > L * 0.01 && max[li] - p > L * 0.01), max[li]];
  const chain = stops.slice(1).map((p, i) => p - stops[i]);
  const track = wc.length >= 2 ? wc[wc.length - 1] - wc[0] : null;

  // Sheet: A3, portrait or landscape, whichever gives the larger standard scale.
  const gapX = 34, gapY = 30, dimBelow = 22, dimRight = 16, margin = 14, titleH = 32;
  const layoutW = (s: number) => Math.max(2 * Wd * s + gapX + dimRight, L * s + dimRight);
  const layoutH = (s: number) => 2 * Ht * s + Wd * s + 2 * gapY + 3 * dimBelow;
  const fitFor = (w: number, h: number) => Math.min((w - 2 * margin - dimRight - gapX) / Math.max(2 * Wd, L), (h - 2 * margin - titleH - 3 * dimBelow - 2 * gapY) / (2 * Ht + Wd));
  const sheets: [string, number, number][] = [["A3 landscape", 420, 297], ["A3 portrait", 297, 420]];
  const best = sheets.map(([n, w, h]) => ({ n, w, h, fit: fitFor(w, h), pick: SCALES.find(([v]) => v <= fitFor(w, h)) ?? SCALES[SCALES.length - 1] })).sort((a, b) => b.pick[0] - a.pick[0] || b.fit - a.fit)[0];
  const [s, scale] = best.pick;
  const SW = best.w, SH = best.h;
  const ox = margin + (SW - 2 * margin - layoutW(s)) / 2, oy = margin + Math.max(0, (SH - 2 * margin - titleH - layoutH(s)) / 2);

  // Where each view's model box goes on the sheet (top-left corner, mm).
  const rowW = 2 * Wd * s + gapX, blockW = Math.max(rowW, L * s);
  const place: Record<View["id"], [number, number]> = {
    front: [ox + (blockW - rowW) / 2, oy],
    back: [ox + (blockW - rowW) / 2 + Wd * s + gapX, oy],
    side: [ox + (blockW - L * s) / 2, oy + Ht * s + dimBelow + gapY],
    top: [ox + (blockW - L * s) / 2, oy + 2 * (Ht * s + dimBelow + gapY)],
  };
  const toSheet = (id: View["id"], u: number, v: number): [number, number] => {
    const p = proj[id].box, [x0, y0] = place[id];
    return [x0 + (u - p.u0) * s, y0 + (p.v1 - v) * s];
  };
  const seen = new Set<string>();
  const out: string[] = [], dashed: string[] = [];
  for (const id of ["front", "back", "side", "top"] as const) {
    for (const [list, sink] of [[proj[id].vis, out], [proj[id].hid, dashed]] as const) for (const [ua, va, ub, vb] of list) {
      const a = toSheet(id, ua, va), b = toSheet(id, ub, vb);
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05) continue;
      const k = `${sink === out ? "v" : "h"}${[a, b].map((q) => `${r2(q[0])},${r2(q[1])}`).sort().join(" ")}`;
      if (seen.has(k)) continue; seen.add(k);
      sink.push(`M${r2(a[0])} ${r2(a[1])}L${r2(b[0])} ${r2(b[1])}`);
    }
  }

  // Dimensions: extension lines from the model, arrows, value above the line.
  const dims: string[] = [];
  const dimH = (x1: number, x2: number, from: number, y: number, label: string) => {
    dims.push(`<path d="M${r2(x1)} ${r2(from + 1)}V${r2(y + 1.5)}M${r2(x2)} ${r2(from + 1)}V${r2(y + 1.5)}" class="x"/>`);
    dims.push(`<line x1="${r2(x1)}" y1="${r2(y)}" x2="${r2(x2)}" y2="${r2(y)}" marker-start="url(#a)" marker-end="url(#a)"/>`);
    dims.push(`<text x="${r2((x1 + x2) / 2)}" y="${r2(y - 1)}" text-anchor="middle">${label}</text>`);
  };
  const dimV = (x: number, from: number, y1: number, y2: number, label: string) => {
    dims.push(`<path d="M${r2(from + 1)} ${r2(y1)}H${r2(x + 1.5)}M${r2(from + 1)} ${r2(y2)}H${r2(x + 1.5)}" class="x"/>`);
    dims.push(`<line x1="${r2(x)}" y1="${r2(y1)}" x2="${r2(x)}" y2="${r2(y2)}" marker-start="url(#a)" marker-end="url(#a)"/>`);
    const cy = (y1 + y2) / 2;
    dims.push(`<text x="${r2(x - 1)}" y="${r2(cy)}" text-anchor="middle" transform="rotate(-90 ${r2(x - 1)} ${r2(cy)})">${label}</text>`);
  };
  const ground: string[] = [];
  const along = (id: View["id"], world: number, axis: number) => {
    // Sheet x of a world coordinate along `axis` in a view whose right vector is ±that axis.
    const R = proj[id].view.R;
    return toSheet(id, world * R[axis], 0)[0];
  };
  for (const id of ["front", "back"] as const) {
    const [x0, y0] = place[id], w = Wd * s, base = y0 + Ht * s;
    ground.push(`M${r2(x0 - 6)} ${r2(base)}H${r2(x0 + w + 6)}`);
    let level = base + 9;
    if (track !== null) {
      const a = along(id, wc[0], wi), b = along(id, wc[wc.length - 1], wi);
      dimH(Math.min(a, b), Math.max(a, b), base, level, fmt(track)); level += 8;
    }
    dimH(x0, x0 + w, base, level, fmt(Wd));
  }
  { const [x0, y0] = place.back; dimV(x0 + Wd * s + 9, x0 + Wd * s, y0, y0 + Ht * s, fmt(Ht)); }
  {
    const [x0, y0] = place.side, base = y0 + Ht * s;
    ground.push(`M${r2(x0 - 6)} ${r2(base)}H${r2(x0 + L * s + 6)}`);
    let level = base + 9;
    if (chain.length > 1) {
      const xs = stops.map((p) => along("side", p, li));
      for (let i = 0; i + 1 < xs.length; i++) dimH(Math.min(xs[i], xs[i + 1]), Math.max(xs[i], xs[i + 1]), base, level, fmt(chain[i]));
      level += 8;
    }
    dimH(x0, x0 + L * s, base, level, fmt(L));
  }
  { const [x0, y0] = place.top; dimV(x0 + L * s + 9, x0 + L * s, y0, y0 + Wd * s, fmt(Wd)); }
  const labels = (["front", "back", "side", "top"] as const).map((id) => {
    const [x0, y0] = place[id];
    return `<text x="${r2(x0)}" y="${r2(y0 - 3)}" class="v">${proj[id].view.label}</text>`;
  }).join("");

  const tx = SW - margin - 130, ty = SH - margin - titleH + 4;
  const date = info.date ?? new Date().toISOString().slice(0, 10);
  const title = `<g class="tb"><rect x="${tx}" y="${ty}" width="130" height="${titleH - 4}"/><line x1="${tx}" y1="${ty + 10}" x2="${tx + 130}" y2="${ty + 10}"/><line x1="${tx + 65}" y1="${ty + 10}" x2="${tx + 65}" y2="${ty + titleH - 4}"/>
<text x="${tx + 2}" y="${ty + 7}" class="big">${esc(info.title.slice(0, 44))}</text>
<text x="${tx + 2}" y="${ty + 16}">Scale ${scale} · ${best.n}</text><text x="${tx + 67}" y="${ty + 16}">Units: mm</text>
<text x="${tx + 2}" y="${ty + 23}">${esc(info.project.slice(0, 30))}</text><text x="${tx + 67}" y="${ty + 23}">${esc(date)}</text></g>
<text x="${margin + 2}" y="${SH - margin - 6}" class="note">STEMBuild 3D Workshop blueprint · ${opts.hidden === "dashed" ? "hidden lines dashed" : "hidden lines removed"} · overall ${fmt(L)} × ${fmt(Wd)} × ${fmt(Ht)} mm${info.note ? ` · ${esc(info.note)}` : ""}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}mm" height="${SH}mm" viewBox="0 0 ${SW} ${SH}" font-family="Arial, sans-serif">
<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 1.5 L10 5 L0 8.5 z" fill="#111"/></marker></defs>
<style>.e{fill:none;stroke:#111;stroke-width:0.28;stroke-linecap:round;stroke-linejoin:round}.h{fill:none;stroke:#666;stroke-width:0.18;stroke-dasharray:1.2 0.8}.g{fill:none;stroke:#111;stroke-width:0.5}.d line{stroke:#111;stroke-width:0.18}.d .x{fill:none;stroke:#111;stroke-width:0.12}.d text{font-size:3.4px;fill:#111}.tb rect,.tb line{fill:none;stroke:#111;stroke-width:0.4}.tb text{font-size:3.2px}.tb .big{font-size:4.6px;font-weight:bold}.note{font-size:2.8px;fill:#444}.v{font-size:3px;fill:#444;letter-spacing:.3px}</style>
<rect width="${SW}" height="${SH}" fill="#fff"/><rect x="${margin - 4}" y="${margin - 4}" width="${SW - 2 * margin + 8}" height="${SH - 2 * margin + 8}" fill="none" stroke="#111" stroke-width="0.5"/>
<path class="h" d="${dashed.join("")}"/><path class="e" d="${out.join("")}"/><path class="g" d="${ground.join("")}"/><g class="d">${dims.join("")}</g>${labels}${title}
</svg>`;
  return { svg, scale, sheet: best.n, size: { length: r2(L), width: r2(Wd), height: r2(Ht) }, chain: chain.map(r2), track: track === null ? null : r2(track), lines: out.length, hiddenLines: dashed.length };
}
