import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { PRINTER_BY_ID } from "../../src/lib/workshop/slicer";
import { costOf, DEFAULT_PRICES, estimate, INFO, PROCESSES, suggest, type Estimate, type Process } from "../../src/lib/print/compare";
import { thinWallAt } from "../../src/lib/print/powder";
import type { M, ResinKernel } from "../../src/lib/print/resin";

type K = Kernel & { Manifold: { new (m: unknown): M } };
let k: K;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as K; });
const near = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} should be ${b} ± ${tol}`);

const def = (features: PartDef["features"]): PartDef => ({ id: "p", name: "Part", params: [], features, mounts: [], material: "PLA", revision: 1 });
const block = (x: number, y: number, z: number) => def([{ id: "b", type: "box", size: [x, y, z], at: [0, 0, 0], op: "add" }]);
function solidOf(part: PartDef) { const r = evaluatePart(k, part); return { mesh: r.mesh, solid: new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: r.mesh.positions, triVerts: r.mesh.indices })) as unknown as M }; }
function run(part: PartDef, process: Process, copies = 1, resinPrinterId = "formlabs-form-4"): Estimate {
  const { mesh, solid } = solidOf(part);
  const e = estimate(k as unknown as ResinKernel, solid, mesh, process, { copies, printer: PRINTER_BY_ID["generic-220"], resinPrinterId });
  solid.delete(); return e;
}
const all = (part: PartDef, copies = 1) => PROCESSES.map((p) => run(part, p, copies));

test("one 20 × 20 × 10 mm block, five ways: each weighs its own material", () => {
  const [fdm, resin, sls, lpbf, bj] = all(block(20, 20, 10));
  for (const e of [fdm, resin, sls, lpbf, bj]) { assert.ok(e.ok, `${e.process}: ${JSON.stringify(e.issues)}`); assert.equal(e.builds, 1); assert.ok(e.seconds > 60); }
  // 4 cm³: solid in resin, nylon and steel; filament has 20 % infill, so it is lighter than solid PLA.
  near(resin.partG, 4 * 1.12, 1e-3); near(sls.partG, 4 * 1.01, 1e-6); near(lpbf.partG, 4 * 7.9, 1e-6); near(bj.partG, 4 * 7.9, 1e-3);
  assert.ok(fdm.partG > 0.3 * 4 * 1.24 && fdm.partG < 4 * 1.24, String(fdm.partG));
  // Supports are paid for, except in powder that holds the part; nylon pays for 30 % new powder in the bed.
  assert.ok(resin.used * 1000 > 4 && lpbf.used * 1000 > lpbf.partG); near(bj.used * 1000, bj.partG, 1e-9);
  near(sls.used * 1000, 0.3 * 16.5 * 16.5 * (137 * 0.011) * 0.45 * 1.01, 0.5);   // 46 + 91 layers of 0.11 mm
  near(costOf(sls, { ...DEFAULT_PRICES, sls: 100 }), sls.used * 100, 1e-9);
  assert.deepEqual([fdm, resin, sls, lpbf, bj].map((e) => Math.round(e.draws * 1000)), [450, 50, 247, 100, 21]);
});

test("copies: filament takes each one's time, a resin screen fills its plate for free, a laser does not", () => {
  const part = block(20, 20, 10), one = run(part, "fdm"), five = run(part, "fdm", 5);
  near(five.seconds, 5 * one.seconds, 1e-6); near(five.used, 5 * one.used, 1e-12); assert.equal(five.builds, 5);
  const r1 = run(part, "resin"), rFull = run(part, "resin", r1.perBuild), rOver = run(part, "resin", r1.perBuild + 1);
  assert.ok(r1.perBuild > 10, String(r1.perBuild));
  near(rFull.seconds, r1.seconds, 1e-6); near(rOver.seconds, 2 * r1.seconds, 1e-6); assert.equal(rOver.builds, 2);
  const s1 = run(part, "resin", 1, "formlabs-form-3plus"), s4 = run(part, "resin", 4, "formlabs-form-3plus");
  assert.ok(s4.seconds > s1.seconds * 1.02 && s4.seconds < s1.seconds * 4);
});

test("more copies than a machine holds: full builds plus the rest", () => {
  const part = block(100, 100, 1), one = run(part, "lpbf");   // 240 mm of room: (240 + 5) ÷ 105 = 2 each way
  assert.equal(one.perBuild, 4);
  const four = run(part, "lpbf", 4), nine = run(part, "lpbf", 9), eight = run(part, "lpbf", 8);
  near(eight.seconds, 2 * four.seconds, 1e-3); assert.equal(eight.builds, 2);
  near(nine.seconds, 2 * four.seconds + one.seconds, 1e-3); assert.equal(nine.builds, 3);
  near(nine.used, 9 * one.used, 1e-6); near(nine.partG, one.partG, 1e-6);
});

test("a part that does not fit says so for that process only", () => {
  const part = block(190, 60, 2), got = all(part);
  assert.deepEqual(got.map((e) => e.ok), [true, true, false, true, true], JSON.stringify(got.map((e) => e.issues)));
  assert.match(got[2].issues.find((i) => i.severity === "error")!.message, /Fuse 1\+/);
});

test("a 0.5 mm wall: too thin for filament, nylon and binder jetting; fine in resin and fused metal", () => {
  const part = def([{ id: "a", type: "box", size: [20, 20, 3], at: [0, 0, 0], op: "add" }, { id: "f", type: "box", size: [0.5, 20, 12], at: [10, 0, 2], op: "add" }]);
  const thin = all(part).map((e) => e.issues.some((i) => /thinner than/.test(i.message)));
  assert.deepEqual(thin, [true, false, true, false, true]);
  const { solid } = solidOf(part); near(thinWallAt(solid, 0.6)!, 3, 0.3); assert.equal(thinWallAt(solid, 0.4), null); solid.delete();
});

test("suggestions follow the rules, use the sliced results, and skip what cannot print the part", () => {
  const ok = all(block(20, 20, 10)), say = (list: Estimate[], need: Parameters<typeof suggest>[1], n = 1, prices = DEFAULT_PRICES) => suggest(list, need, n, prices);
  assert.equal(say(ok, "detail").process, "resin"); assert.match(say(ok, "detail").why, /50 µm dots/);
  assert.equal(say(ok, "tough").process, "sls");
  assert.equal(say(ok, "metal", 1).process, "lpbf"); assert.equal(say(ok, "metal", 50).process, "bj");
  const cheap = say(ok, "cheap"); assert.equal(cheap.process, "fdm");
  assert.ok(cheap.why.includes(`$${costOf(ok[0], DEFAULT_PRICES).toFixed(2)}`));
  // The user's own prices decide: with dear filament, resin wins.
  assert.equal(say(ok, "cheap", 1, { ...DEFAULT_PRICES, fdm: 500 }).process, "resin");
  const big = all(block(190, 60, 2)), tough = say(big, "tough");
  assert.equal(tough.process, "fdm"); assert.equal(tough.skipped.length, 1); assert.ok(tough.skipped[0].startsWith(INFO.sls.title));
  const none = ok.map((e) => ({ ...e, ok: false, issues: [{ severity: "error" as const, message: "no" }] }));
  assert.equal(say(none, "metal").process, null); assert.equal(say(none, "cheap").process, null);
});
