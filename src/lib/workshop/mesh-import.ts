// Mesh import: STL (binary and text) and 3MF (the 3D Manufacturing Format: a ZIP with an XML model).
// The result is an indexed triangle mesh in millimetres with shared corners welded, ready for the
// geometry kernel, which then decides whether it is a closed, printable solid. Nothing here repairs a
// mesh silently: problems are reported to the learner.

import { unzipAny } from "@/lib/zip";

export type ImportedMesh = {
  positions: Float32Array;
  indices: Uint32Array;
  triangles: number;
  /** Units the file declared (3MF) or assumed (STL has none: millimetres by convention). */
  units: string;
  warnings: string[];
};
export const IMPORT_LIMITS = { bytes: 60 * 2 ** 20, triangles: 400_000 };

/** Weld identical corners (to 1e-4 mm) and drop degenerate triangles. */
export function weld(raw: Float32Array | number[], scale = 1): { positions: Float32Array; indices: Uint32Array; dropped: number } {
  const map = new Map<string, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  let dropped = 0;
  const q = (v: number) => Math.round(v * scale * 1e4);
  for (let t = 0; t < raw.length; t += 9) {
    const tri: number[] = [];
    for (let c = 0; c < 9; c += 3) {
      const x = q(raw[t + c]), y = q(raw[t + c + 1]), z = q(raw[t + c + 2]);
      const key = `${x},${y},${z}`;
      let i = map.get(key);
      if (i === undefined) { i = pos.length / 3; map.set(key, i); pos.push(x / 1e4, y / 1e4, z / 1e4); }
      tri.push(i);
    }
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) { dropped++; continue; }
    idx.push(...tri);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), dropped };
}

/** Read an STL file (binary or text). */
export function parseStl(bytes: Uint8Array): ImportedMesh {
  if (bytes.length > IMPORT_LIMITS.bytes) throw new Error(`The file is ${(bytes.length / 2 ** 20).toFixed(0)} MB; the importer accepts up to ${IMPORT_LIMITS.bytes / 2 ** 20} MB.`);
  if (bytes.length < 84) throw new Error("This file is too short to be an STL.");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = dv.getUint32(80, true);
  const warnings: string[] = [];
  let raw: Float32Array;
  if (84 + n * 50 === bytes.length) {
    if (n > IMPORT_LIMITS.triangles) throw new Error(`${n.toLocaleString()} triangles is more than the ${IMPORT_LIMITS.triangles.toLocaleString()} this importer accepts: simplify the mesh first.`);
    raw = new Float32Array(n * 9);
    for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) raw[t * 9 + i] = dv.getFloat32(84 + t * 50 + 12 + i * 4, true);
  } else {
    const text = new TextDecoder().decode(bytes);
    if (!/^\s*solid/i.test(text) || !/facet/i.test(text)) throw new Error("This is not an STL file (neither binary nor text STL).");
    const nums: number[] = [];
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const v = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (v.some((x) => !Number.isFinite(x))) throw new Error("The STL contains a vertex that is not a number.");
      nums.push(...v);
      if (nums.length / 9 > IMPORT_LIMITS.triangles) throw new Error(`More than ${IMPORT_LIMITS.triangles.toLocaleString()} triangles: simplify the mesh first.`);
    }
    if (nums.length % 9) throw new Error("The text STL has a facet without exactly three vertices.");
    raw = new Float32Array(nums);
  }
  if (!raw.length) throw new Error("The STL has no triangles.");
  for (const v of raw) if (!Number.isFinite(v)) throw new Error("The STL contains coordinates that are not numbers (NaN or infinity).");
  const w = weld(raw);
  if (w.dropped) warnings.push(`${w.dropped} zero-area triangle${w.dropped === 1 ? "" : "s"} removed.`);
  warnings.push("STL files carry no units: millimetres assumed. If the part looks 25× too small it was drawn in inches.");
  return { positions: w.positions, indices: w.indices, triangles: w.indices.length / 3, units: "millimetre (assumed)", warnings };
}

const UNIT_MM: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
type M = number[];   // 3MF affine transform: m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32
const IDENTITY: M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const mul = (a: M, b: M): M => {
  // Row-vector convention (3MF): p' = p · A, then · B.
  const r = (i: number, j: number, m: M) => m[i * 3 + j];
  const out: M = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) out.push(r(i, 0, a) * r(0, j, b) + r(i, 1, a) * r(1, j, b) + r(i, 2, a) * r(2, j, b) + (i === 3 ? r(3, j, b) : 0));
  return out;
};
const attr = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag); return m ? m[1] : null; };
const parseTransform = (s: string | null): M => {
  if (!s) return IDENTITY;
  const v = s.trim().split(/\s+/).map(Number);
  if (v.length !== 12 || v.some((x) => !Number.isFinite(x))) throw new Error("A 3MF transform is not 12 numbers.");
  return v;
};

/** Read a 3MF file: every build item, with its transforms and the model's units, merged into one mesh. */
export async function parse3mf(bytes: Uint8Array): Promise<ImportedMesh> {
  if (bytes.length > IMPORT_LIMITS.bytes) throw new Error(`The file is ${(bytes.length / 2 ** 20).toFixed(0)} MB; the importer accepts up to ${IMPORT_LIMITS.bytes / 2 ** 20} MB.`);
  const files = await unzipAny(bytes);
  const dec = new TextDecoder();
  const rels = files.find((f) => /^_rels\/\.rels$/i.test(f.name));
  let modelPath = "3D/3dmodel.model";
  if (rels) { const t = /Target="\/?([^"]+\.model)"/i.exec(dec.decode(rels.data)); if (t) modelPath = t[1]; }
  const model = files.find((f) => f.name.toLowerCase() === modelPath.toLowerCase()) ?? files.find((f) => f.name.toLowerCase().endsWith(".model"));
  if (!model) throw new Error("This 3MF file has no 3D model inside.");
  const xml = dec.decode(model.data);
  const unitName = attr(/<model\b[^>]*>/i.exec(xml)?.[0] ?? "", "unit") ?? "millimeter";
  const scale = UNIT_MM[unitName];
  if (!scale) throw new Error(`Unknown 3MF unit “${unitName}”.`);
  const warnings: string[] = [];
  // Objects: either a mesh, or components referring to other objects.
  const objects = new Map<string, { verts: number[]; tris: number[]; comps: { id: string; t: M }[] }>();
  for (const om of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/gi)) {
    const id = attr(om[1], "id");
    if (!id) continue;
    const body = om[2];
    const verts: number[] = [], tris: number[] = [], comps: { id: string; t: M }[] = [];
    for (const v of body.matchAll(/<vertex\b([^>]*)\/?>/gi)) {
      const p = [Number(attr(v[1], "x")), Number(attr(v[1], "y")), Number(attr(v[1], "z"))];
      if (p.some((x) => !Number.isFinite(x))) throw new Error("A 3MF vertex is not a number.");
      verts.push(...p);
    }
    for (const t of body.matchAll(/<triangle\b([^>]*)\/?>/gi)) {
      const i = [Number(attr(t[1], "v1")), Number(attr(t[1], "v2")), Number(attr(t[1], "v3"))];
      if (i.some((x) => !Number.isInteger(x) || x < 0 || x * 3 >= verts.length)) throw new Error("A 3MF triangle refers to a vertex that does not exist.");
      tris.push(...i);
    }
    for (const c of body.matchAll(/<component\b([^>]*)\/?>/gi)) { const cid = attr(c[1], "objectid"); if (cid) comps.push({ id: cid, t: parseTransform(attr(c[1], "transform")) }); }
    objects.set(id, { verts, tris, comps });
  }
  const raw: number[] = [];
  const emit = (id: string, t: M, depth: number) => {
    if (depth > 8) throw new Error("3MF components nest too deeply.");
    const o = objects.get(id);
    if (!o) throw new Error(`The 3MF build refers to object ${id}, which is missing.`);
    for (let k = 0; k < o.tris.length; k++) {
      const i = o.tris[k] * 3, x = o.verts[i], y = o.verts[i + 1], z = o.verts[i + 2];
      raw.push(x * t[0] + y * t[3] + z * t[6] + t[9], x * t[1] + y * t[4] + z * t[7] + t[10], x * t[2] + y * t[5] + z * t[8] + t[11]);
      if (raw.length / 9 > IMPORT_LIMITS.triangles) throw new Error(`More than ${IMPORT_LIMITS.triangles.toLocaleString()} triangles: simplify the model first.`);
    }
    for (const c of o.comps) emit(c.id, mul(c.t, t), depth + 1);
  };
  const items = [...xml.matchAll(/<item\b([^>]*)\/?>/gi)];
  if (!items.length) throw new Error("The 3MF file has no build items (nothing to print).");
  for (const it of items) { const id = attr(it[1], "objectid"); if (id) emit(id, parseTransform(attr(it[1], "transform")), 0); }
  if (items.length > 1) warnings.push(`${items.length} objects merged into one part.`);
  if (!raw.length) throw new Error("The 3MF model has no triangles.");
  const w = weld(raw, scale);
  if (w.dropped) warnings.push(`${w.dropped} zero-area triangle${w.dropped === 1 ? "" : "s"} removed.`);
  if (scale !== 1) warnings.push(`Converted from ${unitName}s to millimetres.`);
  return { positions: w.positions, indices: w.indices, triangles: w.indices.length / 3, units: unitName, warnings };
}

/** Pick the reader from the file name (and contents). */
export async function importMesh(name: string, bytes: Uint8Array): Promise<ImportedMesh> {
  if (bytes.length > IMPORT_LIMITS.bytes) throw new Error(`${name} is larger than ${IMPORT_LIMITS.bytes / 2 ** 20} MB.`);
  if (/\.obj$/i.test(name)) return parseObj(new TextDecoder().decode(bytes));
  if (/\.glb$/i.test(name) || (bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46)) return parseGlb(bytes);
  if (/\.gltf$/i.test(name)) return parseGltfJson(JSON.parse(new TextDecoder().decode(bytes)) as Gltf, null);
  if (/\.3mf$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return parse3mf(bytes);
  if (/\.stl$/i.test(name) || bytes.length >= 84) return parseStl(bytes);
  throw new Error("Choose an .stl, .3mf, .obj, .glb or .gltf file.");
}

/** Wavefront OBJ: `v x y z` vertices and `f a b c …` faces (polygons are fanned into triangles). */
export function parseObj(text: string): ImportedMesh {
  const verts: number[] = [];
  const tris: number[] = [];
  const warnings: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) { const [, x, y, z] = line.split(/\s+/); verts.push(Number(x), Number(y), Number(z)); }
    else if (line.startsWith("f ")) {
      const nv = verts.length / 3;
      const ids = line.split(/\s+/).slice(1).map((t) => { const i = parseInt(t.split("/")[0], 10); return i < 0 ? nv + i : i - 1; });
      if (ids.some((i) => !Number.isInteger(i) || i < 0 || i >= nv)) throw new Error("The OBJ file refers to a vertex that does not exist.");
      for (let k = 1; k + 1 < ids.length; k++) for (const i of [ids[0], ids[k], ids[k + 1]]) tris.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
    }
    if (tris.length / 9 > IMPORT_LIMITS.triangles) throw new Error(`More than ${IMPORT_LIMITS.triangles.toLocaleString()} triangles: simplify the model first.`);
  }
  if (!tris.length) throw new Error("No faces found in this OBJ file.");
  if (verts.some((v) => !Number.isFinite(v))) throw new Error("The OBJ file has invalid numbers.");
  // OBJ has no units. Most 3D-printing OBJs are in millimetres; models from 3D apps are often in metres.
  const maxDim = Math.max(...[0, 1, 2].map((a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < verts.length; i += 3) { lo = Math.min(lo, verts[i]); hi = Math.max(hi, verts[i]); } return hi - lo; }));
  let scale = 1;
  if (maxDim < 2) { scale = 1000; warnings.push("The model is under 2 units across, so it is probably in metres: converted to millimetres. Check the size."); }
  const w = weld(tris, scale);
  if (w.dropped) warnings.push(`${w.dropped} zero-area triangles were dropped.`);
  return { positions: w.positions, indices: w.indices, triangles: w.indices.length / 3, units: scale === 1 ? "millimetre (assumed)" : "metre (converted)", warnings };
}

type Gltf = {
  scene?: number; scenes?: { nodes?: number[] }[]; nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives: { attributes: { POSITION?: number }; indices?: number; mode?: number }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  buffers?: { uri?: string; byteLength: number }[];
  extensionsRequired?: string[];
};

/** Binary glTF (.glb): a JSON chunk describing the scene and a binary chunk with the vertex data. */
export function parseGlb(bytes: Uint8Array): ImportedMesh {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("This is not a GLB file.");
  let off = 12, json: Gltf | null = null, bin: Uint8Array | null = null;
  while (off + 8 <= bytes.length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const chunk = bytes.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json) throw new Error("The GLB file has no scene description.");
  return parseGltfJson(json, bin);
}

export function parseGltfJson(g: Gltf, bin: Uint8Array | null): ImportedMesh {
  if (g.extensionsRequired?.length) throw new Error(`This model needs ${g.extensionsRequired.join(", ")} (compressed geometry). Export it again without compression (for example Draco off).`);
  const buffers = (g.buffers ?? []).map((b, i) => {
    if (b.uri === undefined) { if (i === 0 && bin) return bin; throw new Error("The model's data is missing."); }
    const m = /^data:[^,]*;base64,(.*)$/.exec(b.uri);
    if (!m) throw new Error("This .gltf keeps its data in a separate .bin file. Export it as a single .glb file instead.");
    return Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  });
  const read = (ai: number, comps: number): number[] => {
    const a = g.accessors?.[ai]; if (!a || a.bufferView === undefined) throw new Error("The model refers to missing data.");
    const bv = g.bufferViews![a.bufferView], buf = buffers[bv.buffer];
    const size: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as "SCALAR"] ?? comps;
    const stride = bv.byteStride || size[a.componentType] * n;
    const dv = new DataView(buf.buffer, buf.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0));
    const out: number[] = [];
    for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) {
      const o = i * stride + c * size[a.componentType];
      out.push(a.componentType === 5126 ? dv.getFloat32(o, true) : a.componentType === 5125 ? dv.getUint32(o, true) : a.componentType === 5123 ? dv.getUint16(o, true) : a.componentType === 5121 ? dv.getUint8(o) : a.componentType === 5122 ? dv.getInt16(o, true) : dv.getInt8(o));
    }
    return out;
  };
  // Node transforms (column-major 4×4), composed from the root down.
  const mul = (a: number[], b: number[]) => { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
  const local = (nd: NonNullable<Gltf["nodes"]>[number]) => {
    if (nd.matrix?.length === 16) return nd.matrix;
    const [tx, ty, tz] = nd.translation ?? [0, 0, 0], [qx, qy, qz, qw] = nd.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = nd.scale ?? [1, 1, 1];
    return [(1 - 2 * (qy * qy + qz * qz)) * sx, 2 * (qx * qy + qz * qw) * sx, 2 * (qx * qz - qy * qw) * sx, 0, 2 * (qx * qy - qz * qw) * sy, (1 - 2 * (qx * qx + qz * qz)) * sy, 2 * (qy * qz + qx * qw) * sy, 0, 2 * (qx * qz + qy * qw) * sz, 2 * (qy * qz - qx * qw) * sz, (1 - 2 * (qx * qx + qy * qy)) * sz, 0, tx, ty, tz, 1];
  };
  const tris: number[] = [];
  const warnings: string[] = [];
  const visit = (ni: number, parent: number[]) => {
    const nd = g.nodes?.[ni]; if (!nd) return;
    const m = mul(parent, local(nd));
    if (nd.mesh !== undefined) for (const prim of g.meshes?.[nd.mesh]?.primitives ?? []) {
      if ((prim.mode ?? 4) !== 4) { warnings.push("Lines or points in the model were skipped (only surfaces can be printed)."); continue; }
      if (prim.attributes.POSITION === undefined) continue;
      const v = read(prim.attributes.POSITION, 3);
      const ix = prim.indices !== undefined ? read(prim.indices, 1) : v.map((_, i) => i).filter((i) => i < v.length / 3);
      for (const i of ix) { const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2]; tris.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]); }
      if (tris.length / 9 > IMPORT_LIMITS.triangles) throw new Error(`More than ${IMPORT_LIMITS.triangles.toLocaleString()} triangles: simplify the model first.`);
    }
    for (const c of nd.children ?? []) visit(c, m);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? (g.nodes ?? []).map((_, i) => i);
  for (const r of roots) visit(r, identity);
  if (!tris.length) throw new Error("No surfaces found in this model.");
  // glTF is Y-up and in metres; printers are Z-up and in millimetres.
  const zUp: number[] = [];
  for (let i = 0; i < tris.length; i += 3) zUp.push(tris[i], -tris[i + 2], tris[i + 1]);
  const w = weld(zUp, 1000);
  if (w.dropped) warnings.push(`${w.dropped} zero-area triangles were dropped.`);
  warnings.push("glTF models are in metres with Y up: converted to millimetres with Z up. Models made for screens are often not closed solids; if building fails, repair the model first.");
  return { positions: w.positions, indices: w.indices, triangles: w.indices.length / 3, units: "metre (converted)", warnings };
}

/**
 * Printability analysis of a mesh lying on the bed (+Z up): the area that overhangs more steeply than
 * `angle` degrees from vertical (and is not on the bed), and the area resting on the bed.
 */
export function overhangs(positions: Float32Array, indices: Uint32Array, angle = 50): { overhang: number; onBed: number; minZ: number } {
  let minZ = Infinity;
  for (let i = 2; i < positions.length; i += 3) minZ = Math.min(minZ, positions[i]);
  let overhang = 0, onBed = 0;
  const limit = -Math.cos(((90 - angle) * Math.PI) / 180);   // face normals pointing further down than this need support
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    const area = len / 2, cz = nz / len;
    const low = Math.max(positions[a + 2], positions[b + 2], positions[c + 2]) - minZ < 0.05;
    if (low && cz < -0.999) onBed += area;
    else if (cz < limit) overhang += area;
  }
  return { overhang, onBed, minZ };
}

export type Orientation = { label: string; rot: [number, number, number]; overhang: number; onBed: number; height: number; size: [number, number, number] };
const rotate = (p: Float32Array, [rx, ry, rz]: [number, number, number]) => {
  const out = new Float32Array(p.length);
  const [cx, sx, cy, sy, cz, sz] = [rx, rx, ry, ry, rz, rz].map((d, i) => (i % 2 ? Math.sin : Math.cos)((d * Math.PI) / 180));
  for (let i = 0; i < p.length; i += 3) {
    let x = p[i], y = p[i + 1], z = p[i + 2];
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return out;
};
/** Compare the six "face down" orientations: less overhang, more bed contact and less height print better. */
export function compareOrientations(positions: Float32Array, indices: Uint32Array, angle = 50): Orientation[] {
  const opts: [string, [number, number, number]][] = [["As designed", [0, 0, 0]], ["Upside down", [180, 0, 0]], ["On its front", [90, 0, 0]], ["On its back", [-90, 0, 0]], ["On its left side", [0, 90, 0]], ["On its right side", [0, -90, 0]]];
  return opts.map(([label, rot]) => {
    const p = rotate(positions, rot);
    const o = overhangs(p, indices, angle);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
    const size: [number, number, number] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    return { label, rot, overhang: o.overhang, onBed: o.onBed, height: size[2], size };
  });
}
/** The orientation with the least overhang; ties broken by more bed contact, then lower height. */
export function bestOrientation(list: Orientation[]): Orientation {
  return [...list].sort((a, b) => (Math.abs(a.overhang - b.overhang) > 1 ? a.overhang - b.overhang : Math.abs(a.onBed - b.onBed) > 1 ? b.onBed - a.onBed : a.height - b.height))[0];
}
