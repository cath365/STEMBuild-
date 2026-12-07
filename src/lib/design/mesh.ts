import { cross, ensureCCW, ensureCW, sub, type Vec2 } from "@/lib/design/geometry";
import type { Profile } from "@/lib/design/sketch";

/** Triangle soup: 9 numbers (three xyz vertices) per triangle, millimetres, counter-clockwise = outward. */
export type Mesh = { triangles: Float32Array };
export type Vec3 = [number, number, number];

export const triangleCount = (mesh: Mesh) => mesh.triangles.length / 9;

// ---------- Triangulation (ear clipping with hole bridging) ----------

type Pt = Vec2 & { i: number };

function isConvex(a: Vec2, b: Vec2, c: Vec2) { return cross(sub(b, a), sub(c, b)) > 1e-12; }

function inTriangle(p: Vec2, a: Vec2, b: Vec2, c: Vec2) {
  const d1 = cross(sub(b, a), sub(p, a)), d2 = cross(sub(c, b), sub(p, b)), d3 = cross(sub(a, c), sub(p, c));
  return d1 >= -1e-12 && d2 >= -1e-12 && d3 >= -1e-12;
}

const same = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** Join each hole to the outer loop with a zero-width bridge so one loop remains. */
function bridgeHoles(outer: Vec2[], holes: Vec2[][]): Vec2[] {
  let poly = ensureCCW(outer).slice();
  const sorted = holes.map((h) => ensureCW(h)).sort((a, b) => Math.max(...b.map((p) => p.x)) - Math.max(...a.map((p) => p.x)));
  for (const hole of sorted) {
    let mi = 0;
    for (let i = 1; i < hole.length; i++) if (hole[i].x > hole[mi].x) mi = i;
    const m = hole[mi];
    // Cast a ray to +x and find the closest outer edge it hits.
    let bestX = Infinity, bestEdge = -1;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      if ((a.y <= m.y && b.y >= m.y) || (b.y <= m.y && a.y >= m.y)) {
        if (a.y === b.y) continue;
        const x = a.x + ((m.y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (x >= m.x - 1e-9 && x < bestX) { bestX = x; bestEdge = i; }
      }
    }
    if (bestEdge < 0) continue; // hole is not inside: ignore it
    const ea = poly[bestEdge], eb = poly[(bestEdge + 1) % poly.length];
    let pi = ea.x > eb.x ? bestEdge : (bestEdge + 1) % poly.length;
    const hit = { x: bestX, y: m.y };
    // A vertex inside triangle (m, hit, p) would block the bridge: use the one with the smallest angle.
    let bestAngle = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const q = poly[i];
      if (i === pi || same(q, poly[pi])) continue;
      if (inTriangle(q, m, hit, poly[pi]) || inTriangle(q, m, poly[pi], hit)) {
        const angle = Math.abs(Math.atan2(q.y - m.y, q.x - m.x));
        if (q.x >= m.x && angle < bestAngle) { bestAngle = angle; pi = i; }
      }
    }
    const holeOrder = [...hole.slice(mi), ...hole.slice(0, mi), hole[mi]];
    poly = [...poly.slice(0, pi + 1), ...holeOrder, poly[pi], ...poly.slice(pi + 1)];
  }
  return poly;
}

/** Triangulate an outline with holes. Returns counter-clockwise triangles. */
export function triangulate(outer: Vec2[], holes: Vec2[][] = []): [Vec2, Vec2, Vec2][] {
  const poly = bridgeHoles(outer, holes);
  const pts: Pt[] = poly.map((p, i) => ({ ...p, i }));
  const out: [Vec2, Vec2, Vec2][] = [];
  let idx = pts.map((_, i) => i);
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = pts[idx[(k - 1 + idx.length) % idx.length]], b = pts[idx[k]], c = pts[idx[(k + 1) % idx.length]];
      if (!isConvex(a, b, c)) continue;
      let blocked = false;
      for (const j of idx) {
        const p = pts[j];
        if (p === a || p === b || p === c || same(p, a) || same(p, b) || same(p, c)) continue;
        if (inTriangle(p, a, b, c)) { blocked = true; break; }
      }
      if (blocked) continue;
      out.push([a, b, c]);
      idx = idx.filter((_, i) => i !== k);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Degenerate input (collinear runs): drop the flattest vertex and continue.
      let flat = 0, flatValue = Infinity;
      for (let k = 0; k < idx.length; k++) {
        const a = pts[idx[(k - 1 + idx.length) % idx.length]], b = pts[idx[k]], c = pts[idx[(k + 1) % idx.length]];
        const value = Math.abs(cross(sub(b, a), sub(c, b)));
        if (value < flatValue) { flatValue = value; flat = k; }
      }
      idx = idx.filter((_, i) => i !== flat);
    }
  }
  if (idx.length === 3) {
    const [a, b, c] = idx.map((i) => pts[i]);
    if (isConvex(a, b, c)) out.push([a, b, c]);
  }
  return out;
}

// ---------- Solids ----------

class Builder {
  data: number[] = [];
  tri(a: Vec3, b: Vec3, c: Vec3) { this.data.push(...a, ...b, ...c); }
  mesh(): Mesh { return orientOutward({ triangles: new Float32Array(this.data) }); }
}

/** Push a flat profile straight up by `height` millimetres (z from `z0`). */
export function extrudeProfiles(profiles: Profile[], height: number, z0 = 0): Mesh {
  const b = new Builder();
  const top = z0 + height;
  for (const profile of profiles) {
    for (const [p, q, r] of triangulate(profile.outer, profile.holes)) {
      b.tri([p.x, p.y, top], [q.x, q.y, top], [r.x, r.y, top]);
      b.tri([p.x, p.y, z0], [r.x, r.y, z0], [q.x, q.y, z0]);
    }
    for (const loop of [ensureCCW(profile.outer), ...profile.holes.map((h) => ensureCW(h))]) {
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i], c = loop[(i + 1) % loop.length];
        b.tri([a.x, a.y, z0], [c.x, c.y, z0], [c.x, c.y, top]);
        b.tri([a.x, a.y, z0], [c.x, c.y, top], [a.x, a.y, top]);
      }
    }
  }
  return b.mesh();
}

/**
 * Spin a profile around the sketch's vertical centre line (x = 0). Sketch x becomes the radius
 * and sketch y the height. Points left of the line are folded over, so draw on one side.
 */
export function revolveProfiles(profiles: Profile[], segments = 64): Mesh {
  const b = new Builder();
  const at = (p: Vec2, k: number): Vec3 => {
    const t = (2 * Math.PI * k) / segments, r = Math.abs(p.x);
    return [r * Math.cos(t), r * Math.sin(t), p.y];
  };
  for (const profile of profiles) {
    for (const loop of [profile.outer, ...profile.holes]) {
      for (let i = 0; i < loop.length; i++) {
        const p = loop[i], q = loop[(i + 1) % loop.length];
        for (let k = 0; k < segments; k++) {
          b.tri(at(p, k), at(q, k), at(q, k + 1));
          b.tri(at(p, k), at(q, k + 1), at(p, k + 1));
        }
      }
    }
  }
  return b.mesh();
}

// ---------- Measurements ----------

export function signedVolume(mesh: Mesh) {
  const t = mesh.triangles;
  let v6 = 0;
  for (let i = 0; i < t.length; i += 9) {
    v6 += t[i] * (t[i + 4] * t[i + 8] - t[i + 5] * t[i + 7]) - t[i + 1] * (t[i + 3] * t[i + 8] - t[i + 5] * t[i + 6]) + t[i + 2] * (t[i + 3] * t[i + 7] - t[i + 4] * t[i + 6]);
  }
  return v6 / 6;
}

export const volume = (mesh: Mesh) => Math.abs(signedVolume(mesh));

/** Flip every triangle if the mesh is inside-out, so normals point away from the material. */
export function orientOutward(mesh: Mesh): Mesh {
  if (signedVolume(mesh) >= 0) return mesh;
  const t = mesh.triangles.slice();
  for (let i = 0; i < t.length; i += 9) for (let k = 0; k < 3; k++) { const tmp = t[i + 3 + k]; t[i + 3 + k] = t[i + 6 + k]; t[i + 6 + k] = tmp; }
  return { triangles: t };
}

export function triangleNormal(t: Float32Array | number[], i: number): { n: Vec3; area: number } {
  const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2];
  const wx = t[i + 6] - t[i], wy = t[i + 7] - t[i + 1], wz = t[i + 8] - t[i + 2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  const l = Math.hypot(nx, ny, nz);
  return { n: l > 0 ? [nx / l, ny / l, nz / l] : [0, 0, 0], area: l / 2 };
}

export function surfaceArea(mesh: Mesh) {
  let total = 0;
  for (let i = 0; i < mesh.triangles.length; i += 9) total += triangleNormal(mesh.triangles, i).area;
  return total;
}

export function meshBounds(mesh: Mesh) {
  const t = mesh.triangles;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], t[i + k]); max[k] = Math.max(max[k], t[i + k]); }
  if (!t.length) return { min: [0, 0, 0] as Vec3, max: [0, 0, 0] as Vec3, size: [0, 0, 0] as Vec3 };
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as Vec3 };
}

/** Apply a function to every vertex. */
export function mapVertices(mesh: Mesh, f: (p: Vec3) => Vec3): Mesh {
  const t = new Float32Array(mesh.triangles.length);
  for (let i = 0; i < t.length; i += 3) { const p = f([mesh.triangles[i], mesh.triangles[i + 1], mesh.triangles[i + 2]]); t[i] = p[0]; t[i + 1] = p[1]; t[i + 2] = p[2]; }
  return { triangles: t };
}

export const scaleMesh = (mesh: Mesh, k: number) => mapVertices(mesh, ([x, y, z]) => [x * k, y * k, z * k]);

/** Move the mesh so it sits on the bed (z = 0) centred on x = y = 0. */
export function placeOnBed(mesh: Mesh): Mesh {
  const { min, max } = meshBounds(mesh);
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  return mapVertices(mesh, ([x, y, z]) => [x - cx, y - cy, z - min[2]]);
}

export function mergeMeshes(meshes: Mesh[]): Mesh {
  const total = meshes.reduce((n, m) => n + m.triangles.length, 0);
  const t = new Float32Array(total);
  let offset = 0;
  for (const m of meshes) { t.set(m.triangles, offset); offset += m.triangles.length; }
  return { triangles: t };
}

/**
 * Closed-surface check. A printable solid has every edge shared by exactly two triangles,
 * running in opposite directions. Vertices are welded at 1 µm.
 */
export function checkWatertight(mesh: Mesh): { watertight: boolean; openEdges: number; badEdges: number } {
  const key = (i: number) => `${Math.round(mesh.triangles[i] * 1000)},${Math.round(mesh.triangles[i + 1] * 1000)},${Math.round(mesh.triangles[i + 2] * 1000)}`;
  const directed = new Map<string, number>();
  for (let i = 0; i < mesh.triangles.length; i += 9) {
    const ks = [key(i), key(i + 3), key(i + 6)];
    if (ks[0] === ks[1] || ks[1] === ks[2] || ks[0] === ks[2]) continue; // zero-area triangle
    for (let e = 0; e < 3; e++) {
      const edge = `${ks[e]}>${ks[(e + 1) % 3]}`;
      directed.set(edge, (directed.get(edge) ?? 0) + 1);
    }
  }
  let openEdges = 0, badEdges = 0;
  for (const [edge, count] of directed) {
    const [a, b] = edge.split(">");
    const back = directed.get(`${b}>${a}`) ?? 0;
    if (back === 0) openEdges++;
    else if (count !== back || count > 1) badEdges++;
  }
  return { watertight: openEdges === 0 && badEdges === 0 && directed.size > 0, openEdges, badEdges };
}
