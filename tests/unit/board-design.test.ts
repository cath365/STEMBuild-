import { test } from "node:test";
import assert from "node:assert/strict";
import { autoSize, checkBoard, checkCircuit, checkProject, defaultBoard, faultLevelAt, homeWithWorkshop, mainBoard, parseProject, tabulatedIt, withSubBoards, demandWithDiversity, designCurrent, maxZs, newCircuit, parseBoard, workshopBoard, type Board, type CircuitDesign } from "@/lib/equipment/board-design";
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
  for (const x of [b, workshopBoard()]) {
    assert.deepEqual(railDevices(x).filter((d) => d.way).map((d) => d.way), x.circuits.map((_, i) => i + 1));
    assert.equal(railDevices(x).reduce((n, d) => n + d.modules, 0), checkBoard(x).modules);
  }
  const csv = scheduleCsv(checkProject(mainBoard(b)));
  assert.equal(csv.split("\r\n").length, b.circuits.length + 1);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://x"")"'));
  const html = scheduleHtml(checkProject(mainBoard(b)), "14/12/2026");
  assert.ok(!html.includes("<script>") && html.includes("&lt;script&gt;"));
  assert.ok(html.includes("not a certificate"));
});

test("cable tables match the published copies where earlier entries were wrong, and for armoured cable", () => {
  assert.equal(tabulatedIt("TE", "103", 4, false), 18.5);
  assert.equal(tabulatedIt("SC", "A", 2.5, false), 20);
  assert.equal(tabulatedIt("SWA", "C", 16, false), 89);
  assert.equal(tabulatedIt("SWA", "D2", 16, false), 83);
  assert.equal(tabulatedIt("SWA", "D1", 25, true), 82);
  assert.equal(tabulatedIt("SWA", "E", 95, true), 251);
});

test("buried armoured cable: ground heat, soil, grouping and the 0.9 factor, by hand", () => {
  const c = newCircuit({ cable: "SWA", method: "D2", csa: 10, ambientC: 30, soil: 3, grouped: 2 });
  near(checkCircuit(defaultBoard(), c).iz!, 64 * 0.89 * 0.75 * 0.9 * 0.9);
  near(checkCircuit(defaultBoard(), { ...c, method: "C", ambientC: 40, grouped: 1 }).iz!, 67 * 0.87); // none of the ground factors in air
});

test("armour or a core as the earth changes Zs", () => {
  const c = newCircuit({ cable: "SWA", method: "D2", csa: 16, lengthM: 50 });
  near(checkCircuit(defaultBoard(), { ...c, earthBy: "armour" }).zs!, 0.35 + (1.15 + 3.7) * 0.05 * 1.2);
  near(checkCircuit(defaultBoard(), { ...c, earthBy: "core" }).zs!, 0.35 + (1.15 + 1.15) * 0.05 * 1.2);
  const five = checkCircuit(workshopBoard(), { ...c, phase: "3P", csa: 50, earthBy: "core" });
  assert.equal(five.checks.find((x) => x.id === "cable")?.level, "fail");
});

test("sub-board: load goes up, Ze, fault level and voltage drop come down", () => {
  const p = homeWithWorkshop(), [main, sub] = checkProject(p);
  const feed = main.res.circuits.find(({ c }) => c.feeds === sub.b.id)!;
  near(feed.r.ib, sub.res.maxDemandA);
  near(sub.b.supply.ze, 0.35 + (1.15 + 3.7) * 0.035 * 1.2, 0.001);
  near(sub.b.supply.pfcKa, 2.58);
  assert.equal(sub.b.supply.mainFuseA, feed.c.ratingA);
  const sockets = sub.res.circuits[0].r;
  near(sockets.vdTotalPct!, feed.r.vdropPct! + sockets.vdropPct!);
  for (const x of [main, sub]) assert.notEqual(x.res.level, "fail");
  // A longer sub-main fails the lighting at the far end even though the lighting circuit itself is unchanged.
  feed.c.lengthM = 130;
  const far = checkProject({ boards: p.boards.map((b) => ({ ...b, circuits: b.circuits.map((c) => (c.feeds ? { ...c, lengthM: 130 } : c)) })) })[1];
  assert.equal(far.res.circuits.find(({ c }) => c.kind === "lighting")!.r.checks.find((x) => x.id === "vd")!.level, "fail");
});

test("sub-board: earth rod, PME warning and RCD selectivity", () => {
  const p = homeWithWorkshop();
  const find = (q: typeof p, i: number, id: string) => { const x = checkProject(q)[i]; return [...x.res.checks, ...x.res.circuits.filter(({ c }) => i || c.feeds).flatMap(({ r }) => r.checks)].find((k) => k.id === id)?.level; };
  assert.equal(find(p, 0, "pme"), "warn");
  const rod = { boards: p.boards.map((b) => (b.id === "sub1" ? { ...b, earth: "rod" as const } : b)) };
  assert.equal(find(rod, 0, "pme"), undefined);
  assert.equal(checkProject(rod)[1].b.supply.earthing, "TT");
  const onRcd = { boards: p.boards.map((b) => ({ ...b, circuits: b.circuits.map((c) => (c.feeds ? { ...c, rcdId: "RCD1" } : c)) })) };
  assert.equal(find(onRcd, 1, "sel-up"), "fail");
  assert.equal(find(p, 1, "sel-up"), undefined);
});

test("three-phase sub-board loads each phase of the main board with its own demand", () => {
  const p = mainBoard(workshopBoard()), before = checkProject(p)[0].res.phaseDemand;
  const sub = homeWithWorkshop().boards[1];
  sub.circuits = [newCircuit({ id: "a", kind: "fixed", phase: "L1", powerKw: 2.3 }), newCircuit({ id: "b", kind: "fixed", phase: "L3", powerKw: 1.15 })];
  p.boards[0].circuits.push(newCircuit({ id: "m", kind: "submain", phase: "3P", cable: "SWA", method: "D2", csa: 16, feeds: "sub1", ratingA: 40 }));
  p.boards.push(sub);
  const after = checkProject(p)[0].res.phaseDemand;
  near(after.L1 - before.L1, 10); near(after.L2 - before.L2, 0); near(after.L3 - before.L3, 5);
});

test("fault level falls along the cable and never rises above the source", () => {
  assert.equal(faultLevelAt(6, 16, 0, false, null), 6);
  assert.ok(faultLevelAt(6, 16, 50, false, null) < faultLevelAt(6, 16, 20, false, null));
  near(faultLevelAt(10, 25, 100, true, null), 230 / Math.hypot(0.023, 0.0727) / 1000);
});

test("auto-size a sub-main: leaves room for selectivity and voltage drop on the sub-board", () => {
  const p = homeWithWorkshop(), [main] = checkProject(p), c = main.b.circuits.find((x) => x.feeds)!;
  const fit = autoSize(main.b, { ...c, ratingA: 6, csa: 1.5 }, main.ctx)!;
  assert.ok(fit.ratingA >= 32);
  const r = checkCircuit(main.b, { ...c, ...fit }, main.ctx);
  assert.equal(r.checks.find((x) => x.id === "vd")!.level, "ok");
  assert.equal(r.checks.filter((x) => x.level === "fail").length, 0);
});

test("projects: saved files come back, old single boards open, loops and lost boards are removed", () => {
  const p = homeWithWorkshop();
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(p))), p);
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(defaultBoard()))), mainBoard(defaultBoard()));
  const loop = JSON.parse(JSON.stringify(p));
  loop.boards[1].circuits[0].feeds = "main";
  loop.boards.push({ ...loop.boards[1], id: "lost", circuits: [] });
  const fixed = parseProject(loop)!;
  assert.deepEqual(fixed.boards.map((b) => b.id), ["main", "sub1"]);
  assert.equal(fixed.boards[1].circuits[0].feeds, null);
  assert.equal(checkProject(fixed).length, 2);
  assert.deepEqual([...withSubBoards(p, "main")], ["main", "sub1"]);
  const html = scheduleHtml(checkProject(p), "14/12/2026");
  assert.equal(html.split("<section>").length - 1, 2);
  assert.ok(html.includes("2-core SWA 16/armour"));
});
