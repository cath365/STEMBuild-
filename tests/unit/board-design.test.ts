import { test } from "node:test";
import assert from "node:assert/strict";
import { autoSize, checkBoard, checkCircuit, defaultBoard, demandWithDiversity, designCurrent, maxZs, newCircuit, parseBoard, workshopBoard, type Board, type CircuitDesign } from "@/lib/equipment/board-design";
import { railDevices, scheduleCsv, scheduleHtml } from "@/lib/equipment/board-schedule";

const near = (a: number, b: number, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b} ± ${tol}`);
const level = (b: Board, c: CircuitDesign, id: string) => checkCircuit(b, c).checks.find((x) => x.id === id)?.level;
const board = (id: string, b: Board) => checkBoard(b).checks.find((x) => x.id === id)?.level;
const supply = (p: Partial<Board["supply"]>): Board => { const b = defaultBoard(); return { ...b, supply: { ...b.supply, ...p } }; };

test("maximum Zs matches the published table for curves B, C and D", () => {
  for (const [curve, a, z] of [["B", 6, 7.28], ["B", 32, 1.37], ["C", 16, 1.37], ["C", 32, 0.68], ["D", 10, 1.09]] as const) near(maxZs(curve, a), z, 0.005);
});

test("design current: single-phase and three-phase", () => {
  near(designCurrent({ powerKw: 7.2, pf: 1, phase: "L1" }), 31.3, 0.05);
  near(designCurrent({ powerKw: 11, pf: 0.85, phase: "3P" }), 18.68, 0.05);
});

test("a hot roof space and grouping derate the cable below the breaker", () => {
  const b = defaultBoard();
  const c = newCircuit({ csa: 2.5, method: "C", ratingA: 25 });
  assert.equal(level(b, c, "in-iz"), "ok");
  const hot = { ...c, ambientC: 40 };
  near(checkCircuit(b, hot).iz!, 27 * 0.87);
  assert.equal(level(b, hot, "in-iz"), "fail");
  near(checkCircuit(b, { ...c, grouped: 3 }).iz!, 27 * 0.79);
});

test("voltage drop and Zs, worked by hand", () => {
  const r = checkCircuit(defaultBoard(), newCircuit({ powerKw: 4.6, lengthM: 30, csa: 2.5 }));
  near(r.vdropV!, 18 * 20 * 30 / 1000);               // 10.8 V
  near(r.zs!, 0.35 + (7.41 + 12.1) * 30 / 1000 * 1.2); // 1.05 Ω
});

test("a curve C breaker on a long run leans on the RCD, and fails without one", () => {
  const b = defaultBoard();
  const c = newCircuit({ curve: "C", ratingA: 20, lengthM: 45 });
  assert.equal(level(b, c, "ads"), "warn");
  assert.equal(level(b, { ...c, rcdId: null }, "ads"), "fail");
});

test("TT: the electrode and RCD protect, not the breaker", () => {
  const c = newCircuit({});
  assert.equal(level(supply({ earthing: "TT", ra: 100 }), c, "ads"), "ok");
  near(checkCircuit(supply({ earthing: "TT", ra: 100 }), c).zsMax, 1666.67); // the schedule shows the RCD's limit
  assert.equal(level(supply({ earthing: "TT", ra: 400 }), c, "ads"), "warn");
  assert.equal(level(supply({ earthing: "TT", ra: 2000 }), c, "ads"), "fail");
  assert.equal(level(supply({ earthing: "TT" }), { ...c, rcdId: null }, "ads"), "fail");
});

test("breaking capacity against the fault level", () => {
  const c = newCircuit({ icnKa: 6 });
  assert.equal(level(supply({ pfcKa: 6 }), c, "icn"), "ok");
  assert.equal(level(supply({ pfcKa: 12 }), c, "icn"), "warn");
  assert.equal(level(supply({ pfcKa: 12, phases: 3 }), c, "icn"), "fail");
});

test("30 mA protection: sockets and bathrooms always, lighting in dwellings", () => {
  const b = defaultBoard(), none = { rcdId: null, inWall: false } as const;
  assert.equal(level(b, newCircuit({ ...none, kind: "sockets" }), "rcd30"), "fail");
  assert.equal(level(b, newCircuit({ ...none, kind: "lighting" }), "rcd30"), "fail");
  assert.equal(level(supply({ premises: "commercial" }), newCircuit({ ...none, kind: "lighting" }), "rcd30"), undefined);
  assert.equal(level(b, newCircuit({ ...none, kind: "water-heater" }), "rcd30"), undefined);
  assert.equal(level(b, newCircuit({ ...none, kind: "water-heater", bathroom: true }), "rcd30"), "fail");
});

test("diversity for a dwelling and a shop", () => {
  const items = [{ kind: "cooker", ib: 30 }, { kind: "sockets", ib: 20 }, { kind: "sockets", ib: 10 }, { kind: "lighting", ib: 10 }] as const;
  near(demandWithDiversity([...items]).total, (10 + 6) + (20 + 4) + 6.6);
  near(demandWithDiversity([...items], "commercial").total, 30 + (20 + 5) + 9);
});

test("three-phase: balanced loads cancel in the neutral, one-sided loads do not", () => {
  const base = workshopBoard();
  const on = (phases: ("L1" | "L2" | "L3")[]): Board => ({ ...base, circuits: phases.map((phase, i) => newCircuit({ id: `p${i}`, phase, powerKw: 2.3, device: "RCBO" })) });
  near(checkBoard(on(["L1", "L2", "L3"])).neutralA!, 0);
  near(checkBoard(on(["L1", "L1"])).neutralA!, 20);
  assert.equal(board("balance", on(["L1", "L1"])), "warn");
});

test("RCDs: overload cover and selectivity", () => {
  const b = defaultBoard();
  assert.equal(board("rcd-RCD1", b), "ok");
  assert.equal(board("rcd-RCD1", { ...b, rcds: b.rcds.map((r) => ({ ...r, ratingA: 40 })) }), "fail");
  const w = workshopBoard();
  assert.equal(board("selectivity", w), "ok");
  assert.equal(board("selectivity", { ...w, supply: { ...w.supply, mainRcd: { ...w.supply.mainRcd!, delayed: false } } }), "fail");
});

test("twin-and-earth cannot feed a three-phase load", () => {
  assert.equal(level(workshopBoard(), newCircuit({ phase: "3P" }), "cable"), "fail");
});

test("both starting boards have no failures", () => {
  for (const b of [defaultBoard(), workshopBoard()]) {
    const r = checkBoard(b);
    assert.deepEqual([...r.checks, ...r.circuits.flatMap((x) => x.r.checks.map((k) => ({ ...k, label: `${x.c.name}: ${k.label}` })))].filter((x) => x.level === "fail").map((x) => x.label), []);
  }
});

test("auto-size picks the smallest breaker and cable that pass, and gives up when nothing does", () => {
  const b = defaultBoard();
  assert.deepEqual(autoSize(b, newCircuit({ kind: "water-heater", powerKw: 3, lengthM: 15 })), { ratingA: 16, csa: 1.5, cpc: 1 });
  assert.equal(autoSize(b, newCircuit({ kind: "water-heater", powerKw: 3, lengthM: 60 }))!.csa, 4);
  assert.equal(autoSize(b, newCircuit({ powerKw: 30 })), null);
});

test("saved designs come back the same; damaged files are cleaned or refused", () => {
  for (const b of [defaultBoard(), workshopBoard()]) assert.deepEqual(parseBoard(JSON.parse(JSON.stringify(b))), b);
  assert.equal(parseBoard({ hello: 1 }), null);
  const bad = parseBoard({ supply: { ze: "x", phases: 9 }, rcds: [null], circuits: [{ csa: 3, ratingA: 33, pf: 0, method: "Z" }, 7, { id: "c1" }, { id: "c1" }] })!;
  assert.equal(bad.circuits.length, 3);
  assert.equal(new Set(bad.circuits.map((c) => c.id)).size, 3);
  assert.ok(Number.isFinite(checkBoard(bad).maxDemandA));
});

test("schedule: rail order, CSV and printed sheet are complete and safe to open", () => {
  const b = defaultBoard();
  b.circuits[0].name = '=HYPERLINK("http://x")';
  b.circuits[1].name = "<script>alert(1)</script>";
  const res = checkBoard(b);
  for (const x of [b, workshopBoard()]) {
    assert.deepEqual(railDevices(x).filter((d) => d.way).map((d) => d.way), x.circuits.map((_, i) => i + 1));
    assert.equal(railDevices(x).reduce((n, d) => n + d.modules, 0), checkBoard(x).modules);
  }
  const csv = scheduleCsv(b, res);
  assert.equal(csv.split("\r\n").length, b.circuits.length + 1);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://x"")"'));
  const html = scheduleHtml(b, res, "14/12/2026");
  assert.ok(!html.includes("<script>") && html.includes("&lt;script&gt;"));
  assert.ok(html.includes("not a certificate"));
});
