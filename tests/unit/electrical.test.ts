import test from "node:test";
import assert from "node:assert/strict";
import { JOBS, assess, checkIsolation, designCheck, diagnose, maxZsTypeB, measure, motorCurrent, pfCorrectionKvar, starting, testOrderProblems, type IsolationStep } from "../../src/lib/equipment/electrical";

const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);

test("type-B MCB maximum Zs matches the published table values (Cmin 0.95)", () => {
  near(maxZsTypeB(6), 7.28, 0.01);
  near(maxZsTypeB(10), 4.37, 0.01);
  near(maxZsTypeB(16), 2.73, 0.01);
  near(maxZsTypeB(20), 2.19, 0.01);
  near(maxZsTypeB(32), 1.37, 0.01);
});

test("safe isolation: the full sequence is safe; skipping or reordering is not", () => {
  const all: IsolationStep[] = ["identify", "warn", "off", "lock", "prove1", "test", "prove2"];
  assert.equal(checkIsolation(all).safe, true);
  assert.equal(checkIsolation(all.filter((s) => s !== "prove2")).safe, false, "must prove the tester again");
  assert.equal(checkIsolation(all.filter((s) => s !== "lock")).safe, false, "must lock off");
  const testedFirst: IsolationStep[] = ["identify", "warn", "off", "prove1", "test", "lock", "prove2"];
  const r = checkIsolation(testedFirst);
  assert.equal(r.safe, false);
  assert.ok(r.problems.some((p) => /before locking off/.test(p)));
});

test("readings follow copper resistance: 28 m of 1.5/1.0 mm² gives R1+R2 ≈ 0.85 Ω", () => {
  const r = measure(JOBS[0].circuit);
  near(r.r1r2!, (12.1 + 18.1) * 28 / 1000, 0.01);
  near(r.zs!, 0.35 + (12.1 + 18.1) * 28 / 1000 * 1.2, 0.01);
  assert.ok(assess(JOBS[0].circuit, r).every((v) => v.pass), "the fault-free job passes every test");
});

test("each job's hidden fault shows up in the right test and is diagnosed correctly", () => {
  for (const job of JOBS) {
    const r = measure(job.circuit);
    assert.equal(diagnose(job.circuit, r), job.circuit.fault, `${job.id}: ${job.title}`);
    if (job.circuit.fault !== "none") assert.ok(assess(job.circuit, r).some((v) => !v.pass), `${job.id} fails at least one test`);
  }
  const longRun = JOBS.find((j) => j.circuit.fault === "too-long")!.circuit;
  assert.ok(measure(longRun).zs! > maxZsTypeB(32), "48 m of 2.5 mm² is too long for a B32");
});

test("test order: live tests only after the dead tests, continuity before insulation", () => {
  assert.deepEqual(testOrderProblems(["continuity", "insulation", "polarity", "zs", "rcd"]), []);
  assert.ok(testOrderProblems(["zs", "continuity"]).some((p) => /energised/.test(p)));
  assert.ok(testOrderProblems(["insulation", "continuity"]).some((p) => /continuity before insulation/.test(p)));
});

test("circuit design: Ib ≤ In ≤ Iz, voltage drop and Zs", () => {
  assert.equal(designCheck(16, 20, 2.5, 20, 0.35, false).ok, true);
  assert.ok(!designCheck(16, 32, 2.5, 20, 0.35, false).checks[1].pass, "a B32 on 2.5 mm² clipped T&E exceeds Iz 27 A");
  const vd = designCheck(18, 20, 2.5, 60, 0.35, false);
  near(vd.vdropV, 18 * 18 * 60 / 1000, 1e-9);
  assert.ok(!designCheck(5, 6, 1.5, 40, 0.35, true).checks[2].pass || designCheck(5, 6, 1.5, 40, 0.35, true).vdropPct > 2.5);
});

test("motors: full-load current, star-delta start and power-factor correction", () => {
  near(motorCurrent(7.5), 7500 / (Math.sqrt(3) * 400 * 0.85 * 0.88), 1e-9);
  near(motorCurrent(7.5), 14.5, 0.2, "a 7.5 kW motor draws about 14.5 A");
  const flc = motorCurrent(7.5);
  near(starting(flc, "star-delta").current, starting(flc, "dol").current / 3, 1e-9);
  near(starting(flc, "star-delta").torqueFraction, 1 / 3, 1e-9);
  near(pfCorrectionKvar(10, 0.75, 0.95), 10 * (Math.tan(Math.acos(0.75)) - Math.tan(Math.acos(0.95))), 1e-9);
  near(pfCorrectionKvar(10, 0.75, 0.95), 5.53, 0.02);
});
