import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Module from "manifold-3d";
import { evaluatePart, type Feature, type Kernel } from "../../src/lib/workshop/cad";
import { cleanPart } from "../../src/lib/workshop/project";
import { isClosed, isStep, overlapsItself, STEP_DETAIL, stepFeatures, type StepBody, type StepDetail, type StepResult } from "../../src/lib/workshop/step-import";

// STEP import: first STEMBuild's side with a stand-in for the reader, then real files from several CAD programs
// (the reader package's own samples) read by Open CASCADE.

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const file = new TextEncoder().encode("ISO-10303-21;\nHEADER;\n");
const part = (features: Feature[]) => ({ id: "p", name: "T", params: [], features, mounts: [], material: "PLA" as const, revision: 1 });

/** A box the way the reader gives it: four corners per face, so corners are not shared between faces. */
function box(x0: number, s: number, extra: Partial<StepBody> = {}, faces = 6): StepBody {
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => [x0 + p[0] * s, p[1] * s, p[2] * s]);
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].slice(0, faces);
  return { attributes: { position: { array: quads.flat().flatMap((i) => v[i]) } }, index: { array: quads.flatMap((_, q) => [0, 1, 2, 0, 2, 3].map((i) => q * 4 + i)) }, ...extra };
}

test("bodies keep their names, colours and places, and build into a closed part of the right volume", async () => {
  const { features, notes } = await stepFeatures("rig.step", file, async () => ({ success: true, meshes: [box(0, 10, { name: "Base", color: [1, 0.5, 0] }), box(20, 5)] }));
  assert.deepEqual(features.map((f) => ("name" in f ? f.name : "")), ["Base", "rig body 2"]);
  assert.deepEqual(features.map((f) => f.colour), ["#ff8000", undefined]);
  const r = evaluatePart(k, part(features));
  assert.ok(Math.abs(r.volume - 1125) < 1e-3, String(r.volume)); assert.equal(r.watertight, true);
  assert.equal(r.bbox.max[0], 25); assert.match(notes[0], /2 bodies.*0\.02 mm/);
  // It survives being saved and opened again.
  assert.equal(cleanPart(JSON.parse(JSON.stringify(part(features))))?.features.length, 2);
});

test("open surfaces are left out by name; only surfaces is an error", async () => {
  const got = await stepFeatures("a.stp", file, async () => ({ success: true, meshes: [box(0, 10), box(20, 5, { name: "Skin" }, 5)] }));
  assert.equal(got.features.length, 1); assert.match(got.notes[1], /Skin/);
  await assert.rejects(stepFeatures("a.stp", file, async () => ({ success: true, meshes: [box(0, 10, {}, 5)] })), /only open surfaces/);
  assert.equal(isClosed([0, 1, 2]), false); assert.equal(isClosed([]), false);
});

test("too many triangles: coarser detail is tried, then a clear refusal", async () => {
  const big: StepBody = { attributes: { position: { array: [0, 0, 0] } }, index: { array: new Array(3 * 40_001).fill(0) } }, asked: StepDetail[] = [];
  const got = await stepFeatures("b.step", file, async (_, d) => { asked.push(d); return { success: true, meshes: [asked.length < 3 ? big : box(0, 10)] }; });
  assert.deepEqual(asked, STEP_DETAIL.slice(0, 3)); assert.match(got.notes[0], /0\.1 mm/);
  await assert.rejects(stepFeatures("b.step", file, async () => ({ success: true, meshes: [big] })), /too detailed/);
});

test("wrong, damaged and empty files say what is wrong", async () => {
  assert.equal(isStep(file), true); assert.equal(isStep(new TextEncoder().encode("solid cube")), false);
  await assert.rejects(stepFeatures("x.step", new TextEncoder().encode("hello"), async () => { throw new Error("not called"); }), /not a STEP file/);
  await assert.rejects(stepFeatures("x.step", file, async () => ({ success: false })), /could not be read/);
  await assert.rejects(stepFeatures("x.step", file, async () => ({ success: true, meshes: [] })), /no solid bodies/);
});

const SAMPLES = "node_modules/occt-import-js/test/testfiles/";
type Reader = { ReadStepFile(b: Uint8Array, o: unknown): StepResult };
let reader: Promise<Reader> | null = null;
async function real(path: string) {
  const occt = await (reader ??= (createRequire(import.meta.url)("occt-import-js") as () => Promise<Reader>)());
  const got = await stepFeatures(path.split("/").pop()!, new Uint8Array(readFileSync(SAMPLES + path)), async (b, d) => occt.ReadStepFile(b, { linearUnit: "millimeter", linearDeflectionType: "absolute_value", linearDeflection: d.linear, angularDeflection: d.angular }));
  const r = evaluatePart(k, part(got.features));
  return { ...got, volume: r.volume, watertight: r.watertight, size: r.bbox.max.map((v, i) => v - r.bbox.min[i]) };
}
const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} should be ${b} ± ${tol}`);

test("real files: the same 1 m cube saved in inches, metres and millimetres has the same size", async () => {
  for (const u of ["in", "m", "mm"]) { const r = await real(`cube-units/cube-${u}.step`); for (const s of r.size) near(s, 1000, 1e-3); }
  const small = await real("cube-fcstd/cube.step"); near(small.volume, 1000, 1e-3); assert.equal(small.features[0].type === "mesh" && small.features[0].name, "Cube");
});

test("real files: a cone is closed; an assembly keeps its 18 bodies in place", async () => {
  const cone = await real("conical-surface/conical-surface.step"); assert.equal(cone.watertight, true);
  // as1 (the CAx-IF test assembly) from two CAD programs: the same plate, brackets, rod, nuts and bolts.
  const a = await real("cax-if/as1-oc-214.stp"), b = await real("cax-if/as1-tu-203.stp");
  for (const r of [a, b]) { assert.equal(r.features.length, 18); assert.equal(r.watertight, true); near(r.size[0], 200, 0.01); near(r.size[1], 150, 0.01); near(r.size[2], 84, 0.01); }
  near(a.volume, b.volume, 5);   // two programs' curves, split into triangles differently
  assert.ok(a.features.some((f) => "name" in f && f.name === "nut (2)"));
});

test("real files: a wrongly read shape is refused, and an assembly kept in several files names them", async () => {
  await assert.rejects(real("cax-if/s1-c5-214/HEAD_BACK.stp"), /runs through itself/);
  await assert.rejects(real("cax-if/s1-c5-214/FOOT.stp"), /FOOT_FRONT_000\.stp, FOOT_BACK_000\.stp/);
});

test("overlap check: a hollow box is fine, a box inside out or doubled is not", () => {
  const solid = (b: StepBody, flip = false) => { const p = Array.from(b.attributes.position.array), i = Array.from(b.index.array); if (flip) for (let t = 0; t < i.length; t += 3) [i[t + 1], i[t + 2]] = [i[t + 2], i[t + 1]]; return { p, i }; };
  const join = (a: { p: number[]; i: number[] }, b: { p: number[]; i: number[] }) => ({ p: [...a.p, ...b.p], i: [...a.i, ...b.i.map((x) => x + a.p.length / 3)] });
  const outer = solid(box(0, 10)), moved = (dx: number, flip: boolean) => { const s = solid(box(0, 4), flip); return { p: s.p.map((v, n) => v + (n % 3 ? 3 : dx)), i: s.i }; };
  assert.equal(overlapsItself(outer.p, outer.i), false);
  const hollow = join(outer, moved(3, true)); assert.equal(overlapsItself(hollow.p, hollow.i), false);
  const doubled = join(outer, moved(3, false)); assert.equal(overlapsItself(doubled.p, doubled.i), true);
  const out = solid(box(0, 10), true); assert.equal(overlapsItself(out.p, out.i), true);
});

test("the served STEP reader is byte-identical to the installed package", () => {
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  for (const x of ["js", "wasm"]) assert.equal(sha(`public/workshop/occt-import-js-0.0.23.${x}`), sha(`node_modules/occt-import-js/dist/occt-import-js.${x}`));
});
