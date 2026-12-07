import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, splitPart, type Kernel, type PartDef, type Feature } from "../../src/lib/workshop/cad";
import { parseGlb, parseObj } from "../../src/lib/workshop/mesh-import";
import { area, fitOutline, lithophane, traceBitmap } from "../../src/lib/workshop/outline";
import { PRINTER_BY_ID } from "../../src/lib/workshop/slicer";
import { cleanPart } from "../../src/lib/workshop/project";

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const part = (features: Feature[], extra: Partial<PartDef> = {}): PartDef => ({ id: "p", name: "Test", params: [], features, mounts: [], material: "PLA", revision: 1, ...extra });
const near = (a: number, b: number, tol: number, msg: string) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const meshPart = (m: { positions: ArrayLike<number>; indices: ArrayLike<number> }) => part([{ id: "m", type: "mesh", name: "m", hash: "x", positions: Array.from(m.positions), indices: Array.from(m.indices), at: [0, 0, 0], rot: [0, 0, 0], op: "add" }]);

// A 10 mm cube as quads (OBJ) and as triangles.
const cubeV = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
const cubeQ = [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];

test("OBJ: quads are triangulated, welded and build into a 1000 mm³ cube", () => {
  const text = `# cube\n${cubeV.map((v) => `v ${v.join(" ")}`).join("\n")}\n${cubeQ.map((f) => `f ${f.map((i) => `${i}/1/1`).join(" ")}`).join("\n")}\n`;
  const m = parseObj(text);
  assert.equal(m.triangles, 12);
  assert.equal(m.positions.length, 8 * 3);
  near(evaluatePart(k, meshPart(m)).volume, 1000, 0.01, "cube volume");
  // The same cube in metres is recognised and converted.
  const metres = parseObj(text.replace(/^v (.*)$/gm, (_, r: string) => `v ${r.split(" ").map((x) => Number(x) / 1000).join(" ")}`));
  assert.match(metres.units, /metre/);
  near(evaluatePart(k, meshPart(metres)).volume, 1000, 0.01, "metre cube volume");
  assert.throws(() => parseObj("v 0 0 0\nf 1 2 3\n"), /does not exist/);
});

test("GLB: binary glTF with a node scale is read in millimetres, Z up", () => {
  const tris = cubeQ.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].map((i) => i - 1));
  const pos = new Float32Array(cubeV.flat().map((v) => v / 1000));   // metres
  const idx = new Uint16Array(tris);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength + (idx.byteLength % 4 ? 2 : 0));
  bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  const json = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, scale: [2, 2, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: "VEC3" }, { bufferView: 1, componentType: 5123, count: tris.length, type: "SCALAR" }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength }], buffers: [{ byteLength: bin.byteLength }] };
  let js = new TextEncoder().encode(JSON.stringify(json));
  if (js.length % 4) { const pad = new Uint8Array(js.length + 4 - (js.length % 4)).fill(0x20); pad.set(js); js = pad; }
  const total = 12 + 8 + js.length + 8 + bin.length;
  const glb = new Uint8Array(total), dv = new DataView(glb.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); glb.set(js, 20);
  dv.setUint32(20 + js.length, bin.length, true); dv.setUint32(24 + js.length, 0x004e4942, true); glb.set(bin, 28 + js.length);
  const m = parseGlb(glb);
  assert.equal(m.triangles, 12);
  const r = evaluatePart(k, meshPart(m));
  near(r.volume, 8000, 0.1, "20 mm cube (scaled ×2)");
  near(r.bbox.max[2] - r.bbox.min[2], 20, 1e-3, "height");
});

test("tracing: a square with a hole gives an outline and a hole that build as a frame", () => {
  // 40×40 px filled square with a 20×20 hole.
  const inside = (x: number, y: number) => x >= 10 && x < 50 && y >= 10 && y < 50 && !(x >= 20 && x < 40 && y >= 20 && y < 40);
  const loops = traceBitmap(60, 60, inside, 0.5);
  assert.equal(loops.length, 2);
  assert.deepEqual(loops.map((l) => Math.abs(area(l))).sort((a, b) => a - b), [400, 1600]);
  assert.ok(loops.every((l) => l.length >= 4 && l.length <= 6), "straight edges simplify to (nearly) just the corners");
  const polys = fitOutline(loops, 40);   // 1 px = 1 mm
  const r = evaluatePart(k, part([{ id: "o", type: "outline", name: "frame", polys, h: 3, at: [0, 0, 0], op: "add" }]));
  near(r.volume, (1600 - 400) * 3, 0.01, "frame volume");
  assert.equal(r.genus, 1);
});

test("lithophane: a closed plate whose thickness follows darkness", () => {
  const grey = [0, 255, 255, 0, 128, 128, 255, 0, 0];   // 3×3
  const m = lithophane(grey, 3, 3, { widthMm: 20, minMm: 1, maxMm: 3 });
  const r = evaluatePart(k, meshPart(m));
  assert.equal(r.watertight, true);
  near(r.bbox.max[0], 20, 1e-6, "width");
  near(r.bbox.max[2], 3, 1e-6, "thickest where black");
  assert.ok(r.volume > 20 * 20 * 1 && r.volume < 20 * 20 * 3);
});

test("scale and cut into pieces: pieces are smaller than the printer and add up to the part", () => {
  const big = part([{ id: "b", type: "box", size: [100, 40, 20], at: [0, 0, 0], op: "add" }], { scale: 5 });   // 500 mm long
  const r = evaluatePart(k, big);
  near(r.bbox.max[0], 500, 1e-6, "scaled length");
  near(r.volume, 100 * 40 * 20 * 125, 1, "scaled volume");
  const pieces = splitPart(big, r.bbox, "x", 2, true);
  assert.equal(pieces.length, 2);
  const printer = PRINTER_BY_ID["generic-large-300"];
  let total = 0;
  for (const p of pieces) {
    const pr = evaluatePart(k, p);
    const size = pr.bbox.max.map((v, i) => v - pr.bbox.min[i]);
    assert.ok(size[0] <= printer.bed[0] && size[1] <= printer.bed[1] && size[2] <= printer.height, `${p.name} fits: ${size}`);
    total += pr.volume;
    assert.ok(cleanPart(p), "pieces survive saving");
  }
  // Two peg holes (Ø3.2 × 6 mm) per cut, one in each piece.
  near(total, r.volume - 2 * Math.PI * 1.6 ** 2 * 6, 2, "pieces add up (minus peg holes)");
  // Saved parts keep scale, colour and outlines.
  const saved = cleanPart({ ...big, colour: "#D62828", features: [...big.features, { id: "t", type: "outline", name: "Text", polys: [[[0, 0], [5, 0], [5, 5]]], h: 1, at: [0, 0, 0], op: "add", colour: "#ffffff", text: { value: "Hi", font: "Arial", bold: true, size: 8 } }] })!;
  assert.equal(saved.scale, 5);
  assert.equal(saved.colour, "#d62828");
  const o = saved.features.find((f) => f.type === "outline")!;
  assert.equal(o.colour, "#ffffff");
  assert.equal(o.type === "outline" && o.text?.value, "Hi");
});

test("cut pieces carry matching joint points: snapped together they rebuild the original exactly", () => {
  const def = part([{ id: "b", type: "box", size: [100, 40, 20], at: [0, 0, 0], op: "add" }]);
  const r = evaluatePart(k, def);
  const [p1, p2, p3] = splitPart(def, r.bbox, "x", 3, false);
  const m = (p: PartDef) => evaluatePart(k, p).mounts;
  const m1 = m(p1), m2 = m(p2), m3 = m(p3);
  assert.deepEqual(m1.map((x) => x.name), ["Joins piece 2"]);
  assert.deepEqual(m2.map((x) => x.name), ["Joins piece 1", "Joins piece 3"]);
  assert.deepEqual(m3.map((x) => x.name), ["Joins piece 2"]);
  // Same coordinates on both sides of each cut.
  assert.deepEqual(m1[0].at, m2[0].at);
  assert.deepEqual(m2[1].at, m3[0].at);
  near(m1[0].at[0], 100 / 3, 1e-9, "first cut at a third");
  assert.equal(m1[0].kind, "surface");
});
