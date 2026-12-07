import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, meshHash, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { evaluate } from "../../src/lib/workshop/expr";
import { toBinaryStl } from "../../src/lib/workshop/mesh-export";
import { bestOrientation, compareOrientations, parse3mf, parseStl } from "../../src/lib/workshop/mesh-import";
import { parseProject, newProject } from "../../src/lib/workshop/project";
import { zip } from "../../src/lib/zip";

type Solid = { volume(): number; delete(): void; slice(z: number): { area(): number; toPolygons(): [number, number][][]; delete(): void }; intersect(o: unknown): { volume(): number; delete(): void }; rotate(v: number[]): unknown; translate(v: number[]): unknown };
type K = Kernel;
let k: K;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as K; });

const tpl = (id: string): PartDef => ({ ...PART_TEMPLATES.find((t) => t.id === id)!.make(), id });
const solidOf = (r: ReturnType<typeof evaluatePart>) => new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices })) as unknown as Solid;

test("expressions: trigonometry in degrees and pi", () => {
  assert.ok(Math.abs(evaluate("cos(60)", {}) - 0.5) < 1e-12);
  assert.ok(Math.abs(evaluate("acos(0.5)", {}) - 60) < 1e-9);
  assert.ok(Math.abs(evaluate("atan2(1, 1)", {}) - 45) < 1e-9);
  assert.ok(Math.abs(evaluate("2*pi", {}) - 2 * Math.PI) < 1e-12);
  assert.equal(evaluate("pi", { pi: 3 }), 3, "a parameter called pi wins over the constant");
  assert.throws(() => evaluate("constructor(1)", {}), /Unknown function/);
  assert.throws(() => evaluate("toString", {}), /Unknown parameter/);
});

test("every template builds a closed, printable solid", () => {
  for (const t of PART_TEMPLATES) {
    const r = evaluatePart(k, tpl(t.id));
    assert.ok(r.watertight, `${t.id} is watertight`);
    assert.ok(r.volume > 100, `${t.id} has volume`);
  }
});

test("robot wheel: outside size and the double-D bore measured on a cross-section through the hub", () => {
  const r = evaluatePart(k, tpl("robot-wheel"));
  const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
  assert.ok(Math.abs(size[0] - 65) < 0.2 && Math.abs(size[1] - 65) < 0.2, `diameter ${size[0]} × ${size[1]}`);
  assert.ok(Math.abs(size[2] - 26) < 1e-6, `width ${size[2]}`);
  const solid = solidOf(r);
  const cs = solid.slice(5);   // through the hub
  // The bore is the hole loop that contains the centre.
  const loops = cs.toPolygons();
  const bore = loops.find((l) => { let inside = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const [xi, yi] = l[i], [xj, yj] = l[j]; if ((yi > 0) !== (yj > 0) && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) inside = !inside; } return inside && Math.max(...l.map(([x, y]) => Math.hypot(x, y))) < 5; })!;
  assert.ok(bore, "found the bore");
  const xs = bore.map((p) => p[0]), ys = bore.map((p) => p[1]);
  const acrossFlats = Math.max(...xs) - Math.min(...xs), acrossRound = Math.max(...ys) - Math.min(...ys);
  assert.ok(Math.abs(acrossFlats - (3.7 + 0.3)) < 0.02, `across flats ${acrossFlats}`);
  assert.ok(Math.abs(acrossRound - (5.4 + 0.3)) < 0.05, `across the round ${acrossRound}`);
  assert.equal(r.mounts.find((m) => m.kind === "shaft")?.d, 5.4);
  cs.delete(); solid.delete();
});

test("spur gear: outside diameter, tooth count, and two gears at m·(z1+z2)/2 mesh without solid overlap", () => {
  const def = tpl("spur-gear");
  const r = evaluatePart(k, def);
  const od = r.bbox.max[0] - r.bbox.min[0];
  assert.ok(Math.abs(od - 1.5 * (20 + 2)) < 0.1, `outside diameter ${od}`);   // m·(z + 2)
  const a = solidOf(r);
  // Count teeth: crossings of the pitch circle at mid-height.
  const cs = a.slice(3);
  const loops = cs.toPolygons();
  const outer = loops.reduce((p, l) => (l.length > p.length ? l : p));
  let crossings = 0;
  for (let i = 0; i < outer.length; i++) { const [x1, y1] = outer[i], [x2, y2] = outer[(i + 1) % outer.length]; if ((Math.hypot(x1, y1) > 15) !== (Math.hypot(x2, y2) > 15)) crossings++; }
  assert.equal(crossings / 2, 20, "20 teeth cross the pitch circle");
  cs.delete();
  // Second gear at the textbook centre distance, turned half a tooth so a tooth meets a gap.
  const b = solidOf(r);
  const placed = (b.rotate([0, 0, 180 / 20]) as { translate(v: number[]): unknown }).translate([1.5 * (20 + 20) / 2, 0, 0]);
  const overlap = a.intersect(placed).volume();
  const toothVolume = (r.volume - Math.PI * (15 - 1.875) ** 2 * 6) / 20;
  assert.ok(overlap < toothVolume * 0.02, `overlap ${overlap.toFixed(2)} mm³ vs one tooth ${toothVolume.toFixed(1)} mm³`);
  // Pushed 0.5 mm closer, they collide.
  const tight = (b.rotate([0, 0, 180 / 20]) as { translate(v: number[]): unknown }).translate([1.5 * 20 - 0.5, 0, 0]);
  assert.ok(a.intersect(tight).volume() > toothVolume * 0.1, "too close: teeth collide");
  a.delete(); b.delete();
});

test("STL: binary round trip keeps the solid; text STL is read; units are stated", () => {
  const r = evaluatePart(k, tpl("motor-bracket"));
  const m = parseStl(toBinaryStl(r.mesh, "bracket"));
  assert.equal(m.triangles, r.mesh.indices.length / 3);
  assert.match(m.warnings.join(" "), /millimetres assumed/);
  const part: PartDef = { id: "imp", name: "Imported", params: [], material: "PLA", revision: 1, mounts: [], features: [{ id: "f", type: "mesh", name: "bracket.stl", hash: meshHash(m.positions, m.indices), positions: Array.from(m.positions), indices: Array.from(m.indices), at: [0, 0, 0], rot: [0, 0, 0], op: "add" }] };
  const back = evaluatePart(k, part);
  assert.ok(back.watertight);
  assert.ok(Math.abs(back.volume - r.volume) < r.volume * 1e-4, `${back.volume} vs ${r.volume}`);
  // A hole can still be cut into an imported mesh.
  const cut = evaluatePart(k, { ...part, features: [...part.features, { id: "h", type: "hole", d: 3, at: [11, 9, 0], axis: "z" }] });
  assert.ok(cut.volume < back.volume);

  const ascii = `solid cube\n${[[0, 0, 0, 1, 1, 0, 1, 0, 0], [0, 0, 0, 0, 1, 0, 1, 1, 0]].map((v) => `facet normal 0 0 -1\nouter loop\n${[0, 3, 6].map((i) => `vertex ${v[i]} ${v[i + 1]} ${v[i + 2]}`).join("\n")}\nendloop\nendfacet`).join("\n")}\nendsolid`;
  const t = parseStl(new TextEncoder().encode(ascii));
  assert.equal(t.triangles, 2);
  assert.equal(t.positions.length, 4 * 3, "shared corners welded");
});

test("STL: a mesh with a missing face is refused as not a closed solid", () => {
  const r = evaluatePart(k, tpl("blank"));
  const m = parseStl(toBinaryStl({ positions: r.mesh.positions, indices: r.mesh.indices.slice(3) }, "open"));
  const part: PartDef = { id: "x", name: "x", params: [], material: "PLA", revision: 1, mounts: [], features: [{ id: "f", type: "mesh", name: "open.stl", hash: "h", positions: Array.from(m.positions), indices: Array.from(m.indices), at: [0, 0, 0], rot: [0, 0, 0], op: "add" }] };
  assert.throws(() => evaluatePart(k, part), /not a closed solid/);
  assert.throws(() => parseStl(new TextEncoder().encode("hello, not an stl file at all, but long enough to have eighty-four bytes in it ......")), /not an STL/);
});

function model3mf(unit: string, transform?: string) {
  // A 10 mm cube as a 3MF object.
  const v = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
  const t = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <resources><object id="1" type="model"><mesh>
  <vertices>${v.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join("")}</vertices>
  <triangles>${t.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join("")}</triangles>
 </mesh></object></resources>
 <build><item objectid="1"${transform ? ` transform="${transform}"` : ""}/></build>
</model>`;
}
const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

test("3MF: units, build transforms and closed-solid check", async () => {
  const mm = await parse3mf(zip([{ name: "_rels/.rels", content: rels }, { name: "3D/3dmodel.model", content: model3mf("millimeter", "1 0 0 0 1 0 0 0 1 5 6 7") }]));
  assert.equal(mm.triangles, 12);
  const xs = Array.from(mm.positions).filter((_, i) => i % 3 === 0);
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [5, 15], "translated by the build transform");
  const inch = await parse3mf(zip([{ name: "3D/3dmodel.model", content: model3mf("inch") }]));
  assert.equal(Math.max(...Array.from(inch.positions)), 254, "10 inches → 254 mm");
  assert.match(inch.warnings.join(" "), /inch/);
  const part: PartDef = { id: "c", name: "c", params: [], material: "PLA", revision: 1, mounts: [], features: [{ id: "f", type: "mesh", name: "cube.3mf", hash: "h", positions: Array.from(mm.positions), indices: Array.from(mm.indices), at: [0, 0, 0], rot: [0, 0, 0], op: "add" }] };
  assert.ok(Math.abs(evaluatePart(k, part).volume - 1000) < 1e-3);
});

test("3MF: compressed (deflate) files are read; damaged or hostile ones are refused", async () => {
  // Build a deflate-compressed ZIP entry with the platform compressor, as CAD tools write them.
  const raw = new TextEncoder().encode(model3mf("millimeter"));
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  const stored = zip([{ name: "3D/3dmodel.model", content: raw }]);
  // Rewrite the stored entry as a deflate entry: method 8, compressed size, compressed data.
  const name = new TextEncoder().encode("3D/3dmodel.model");
  const dv0 = new DataView(stored.buffer);
  const crc = dv0.getUint32(14, true);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, 8, true); local.setUint32(14, crc, true); local.setUint32(18, packed.length, true); local.setUint32(22, raw.length, true); local.setUint16(26, name.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(10, 8, true); central.setUint32(16, crc, true); central.setUint32(20, packed.length, true); central.setUint32(24, raw.length, true); central.setUint16(28, name.length, true);
  const cdOff = 30 + name.length + packed.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true); end.setUint32(12, 46 + name.length, true); end.setUint32(16, cdOff, true);
  const parts = [new Uint8Array(local.buffer), name, packed, new Uint8Array(central.buffer), name, new Uint8Array(end.buffer)];
  const file = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { file.set(p, o); o += p.length; }
  assert.equal((await parse3mf(file)).triangles, 12);

  // A header that lies about the size (a "zip bomb" pattern) is refused.
  const lying = file.slice();
  new DataView(lying.buffer).setUint32(30 + name.length + packed.length + 24, 10, true);
  await assert.rejects(parse3mf(lying), /larger than its ZIP header|wrong size/);
  // A triangle pointing at a vertex that does not exist.
  await assert.rejects(parse3mf(zip([{ name: "3D/3dmodel.model", content: model3mf("millimeter").replace('v3="1"', 'v3="99"') }])), /does not exist/);
  await assert.rejects(parse3mf(zip([{ name: "readme.txt", content: "x" }])), /no 3D model/);
});

test("orientation advice: an L-shaped part prints best on its long back face", () => {
  // An L lying with its foot in the air overhangs; turned over, nothing overhangs.
  const L: PartDef = { id: "L", name: "L", params: [], material: "PLA", revision: 1, mounts: [], features: [
    { id: "a", type: "box", size: [10, 10, 40], at: [0, 0, 0], op: "add" },
    { id: "b", type: "box", size: [30, 10, 10], at: [0, 0, 30], op: "add" },
  ] };
  const r = evaluatePart(k, L);
  const list = compareOrientations(r.mesh.positions, r.mesh.indices);
  const asIs = list[0];
  assert.ok(asIs.overhang > 150, `as designed, the arm overhangs ${asIs.overhang} mm²`);
  const best = bestOrientation(list);
  assert.ok(best.overhang < 1, `${best.label}: ${best.overhang} mm² overhang`);
});

test("project files: a mesh feature is kept only if its data is valid", () => {
  const p = newProject("x");
  const good = { id: "f", type: "mesh", name: "ok", hash: "forged", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2], at: [0, 0, 0], rot: [0, 0, 0], op: "add" };
  const bad = { ...good, id: "g", indices: [0, 1, 99] };
  const back = parseProject({ ...p, parts: [{ id: "p", name: "p", params: [], features: [good, bad], mounts: [], material: "PLA", revision: 1 }] })!;
  assert.equal(back.parts[0].features.length, 1);
  const f = back.parts[0].features[0] as { hash: string };
  assert.notEqual(f.hash, "forged", "the fingerprint is recomputed, not trusted");
});
