import { test } from "node:test";
import assert from "node:assert/strict";
import { chamferPick, drawing, editPick, pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { chamferAll, chamferCorner, chamferLines, type Chamfered } from "../../src/lib/workshop/chamfer";
import { arrayGrid, arrayRound, type ArrayResult } from "../../src/lib/workshop/array";
import { rotateShapes } from "../../src/lib/workshop/transform";
import { dimGeom } from "../../src/lib/workshop/dims";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import { dist, MAX_SHAPES, pathArea, polyArea, resolveSketch, shapeProblem, sketchFeatures, type SkDim, type SkPt, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `k${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, what: string, tol = 1e-8) => { near(a[0], b[0], tol, `${what} x`); near(a[1], b[1], tol, `${what} y`); };
const mk = (sid: string, kind: SkShape["kind"], pts: SkPt[], more: Partial<SkShape> = {}): SkShape => ({ id: sid, kind, pts, h: 3, op: kind === "line" || kind === "arc" || more.open ? "add" : "auto", v: 2, ...more });
const line = (sid: string, a: SkPt, b: SkPt, more: Partial<SkShape> = {}) => mk(sid, "line", [a, b], more);
const rect = (sid: string, a: SkPt, b: SkPt, more: Partial<SkShape> = {}) => mk(sid, "rect", [a, b], more);
const circle = (sid: string, c: SkPt, r: number, more: Partial<SkShape> = {}) => mk(sid, "circle", [c, [c[0] + r, c[1]]], more);
const board = (shapes: SkShape[], sel: string | null = null, more: Partial<Sketch> = {}): Board => ({ sk: { shapes, grid: 5, ...more }, tool: "select", draft: null, sel });
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);
const whyNot = (r: object) => ("error" in r ? String(r.error) : "no error");
const ok = (r: Chamfered) => { assert.ok("shape" in r, whyNot(r)); assert.equal(shapeProblem(r.shape), null); return r; };
const made = (r: ArrayResult) => { assert.ok("shapes" in r, whyNot(r)); return r; };
const radius = (s: SkShape) => dist(s.pts[0], s.pts[1]);
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) { const s = textInput(b, e, null, DEF, id); assert.equal(errorOf(s), null, `"${e}"`); b = s.board; }
  return b;
}

// ---- CHAMFER

test("CHA: one corner, every corner, and two distances (across, up), exact", () => {
  const plate = rect("p", [0, 0], [60, 40], { name: "Plate" });
  const one = ok(chamferCorner(plate, 0, [5, 5])).shape;
  assert.equal(one.kind, "poly"); assert.equal(one.name, "Plate"); assert.deepEqual(one.pts, [[0, 5], [5, 0], [60, 0], [60, 40], [0, 40]]);
  const all = ok(chamferAll(plate, [2, 3])).shape;
  assert.deepEqual(all.pts, [[0, 3], [2, 0], [58, 0], [60, 3], [60, 37], [58, 40], [2, 40], [0, 37]]);
  near(polyArea(all.pts), 2400 - 4 * 3, 1e-9, "area");
  // Drawn from another corner, the same: across stays across.
  near(Math.abs(polyArea(ok(chamferAll(rect("q", [60, 40], [0, 0]), [2, 3])).shape.pts)), 2388, 1e-9, "area");
  assert.ok(ok(chamferAll(rect("q", [60, 0], [0, 40]), [2, 3])).shape.pts.some((p) => dist(p, [2, 0]) < 1e-9));
  // A sloping corner: both distances are along the edges.
  const tri = ok(chamferCorner(mk("t", "poly", [[0, 0], [30, 0], [0, 40]]), 1, [5, 5])).shape;
  nearPt(tri.pts[1], [25, 0], "along the bottom"); nearPt(tri.pts[2], [27, 4], "along the 3-4-5 slope");
});

test("CHA: the edges used up exactly, too big, rounded neighbours, open and curved shapes", () => {
  const sq = rect("s", [0, 0], [20, 20]);
  const diamond = ok(chamferAll(sq, [10, 10])).shape;
  assert.equal(diamond.pts.length, 4); near(Math.abs(polyArea(diamond.pts)), 200, 1e-9, "a diamond");
  assert.match(whyNot(chamferAll(sq, [10.1, 10.1])), /too big/); assert.match(whyNot(chamferCorner(sq, 0, [21, 5])), /too big/);
  const r = mk("r", "poly", [[0, 0], [20, 0], [20, 20], [0, 20]], { radii: [0, 6, 0, 0] });
  const c = ok(chamferCorner(r, 0, [4, 4])).shape;
  assert.deepEqual(c.radii, [0, 0, 6, 0, 0]); assert.match(whyNot(chamferCorner(r, 0, [15, 4])), /too big/);
  // A rounded corner can be chamfered instead.
  assert.equal(ok(chamferCorner(r, 1, [4, 4])).shape.radii, undefined);
  const open = mk("o", "poly", [[0, 0], [20, 0], [20, 20]], { open: true });
  assert.deepEqual(ok(chamferCorner(open, 0, [5, 5])).shape.pts, [[0, 0], [15, 0], [20, 5], [20, 20]]);
  assert.deepEqual(ok(chamferAll(open, [20, 20])).shape.pts, [[0, 0], [20, 20]]);
  // A slot's corners are all beside its curved ends; a plate with one curved side keeps it exactly.
  assert.match(whyNot(chamferAll(mk("sl", "poly", [[0, 0], [40, 0], [40, 10], [0, 10]], { bulges: [0, 1, 0, 1] }), [1, 1])), /no corner between two straight/);
  const dome = mk("d", "poly", [[0, 0], [40, 0], [40, 10], [0, 10]], { bulges: [0, 0, 1, 0] }), cut = ok(chamferAll(dome, [3, 3])).shape;
  near(pathArea(cut.pts, cut.bulges), pathArea(dome.pts, dome.bulges) - 9, 1e-9, "only the two square corners");
  assert.match(whyNot(chamferCorner(dome, 2, [1, 1])), /straight edge on both sides/);
  assert.match(whyNot(chamferCorner(mk("w", "wall", [[0, 0], [9, 0]]), 0, [1, 1])), /Only corners/);
});

test("CHA: two lines that cross, fall short or are used up; dimensions follow their edge", () => {
  const cut = (a: SkShape, p: SkPt, b: SkShape, q: SkPt, size: [number, number]) => { const r = chamferLines(a, p, b, q, size, id); assert.ok("lines" in r, whyNot(r)); return r; };
  const r = cut(line("a", [0, 0], [30, 0]), [5, 0], line("b", [40, 10], [40, 50]), [40, 45], [4, 6]);   // they meet at 40,0
  assert.deepEqual(r.lines.map((l) => l.pts), [[[0, 0], [36, 0]], [[40, 6], [40, 50]]]); assert.deepEqual(r.cut.pts, [[36, 0], [40, 6]]);
  const x = cut(line("a", [-20, 0], [20, 0]), [-9, 0], line("b", [0, -20], [0, 20]), [0, 9], [3, 3]);
  assert.deepEqual(x.lines.map((l) => l.pts), [[[-20, 0], [-3, 0]], [[0, 3], [0, 20]]]);
  assert.deepEqual(cut(line("a", [0, 0], [5, 0]), [4, 0], line("b", [0, 0], [0, 9]), [0, 8], [5, 5]).removed, ["a"]);
  assert.match(whyNot(chamferLines(line("a", [0, 0], [9, 0]), [5, 0], line("b", [0, 5], [9, 5]), [5, 5], [1, 1], id)), /parallel/);
  assert.match(whyNot(chamferLines(line("a", [0, 0], [9, 0]), [5, 0], line("b", [0, 0], [0, 9]), [0, 5], [10, 1], id)), /too short/);

  const dims: SkDim[] = [{ id: "d0", shape: "p", kind: "aligned", edge: 0 }, { id: "d2", shape: "p", kind: "aligned", edge: 2 }];
  let b = type(board([rect("p", [0, 0], [60, 40])], null, { dims }), "CHA", "5");
  b = chamferPick(b, { id: "p", vertex: 0, at: [0, 0] }, id).board;
  const value = (k: string) => (dimGeom(b.sk, b.sk.dims!.find((d) => d.id === k)!) as { value: number }).value;
  near(value("d0"), 55, 1e-9, "the bottom is shorter now"); near(value("d2"), 60, 1e-9, "the top is not");
});

test("CHA: the command: distances remembered, P, lines joined, mistakes change nothing", () => {
  const b0 = board([rect("p", [0, 0], [60, 40]), line("a", [100, 0], [130, 0]), line("b", [130, 0], [130, 30]), circle("c", [80, 80], 5), rect("k", [0, 90], [9, 99], { layer: "L" })], null, { layers: [{ name: "L", locked: true }] });
  assert.match(errorOf(chamferPick(type(b0, "CHA"), { id: "p", vertex: 0, at: [0, 0] }, id)) ?? "", /Type the chamfer distance first/);
  let b = type(b0, "CHAMFER", "2, 3");
  assert.deepEqual(b.draft!.cham, [2, 3]); assert.match(prompt(b), /2 × 3 mm/); assert.equal(drawing(b.draft), false);
  for (const [t, why] of [["0", /above 0/], ["-1", /above 0/], ["1,2,3", /as a number/], ["1,", /as a number/], ["3<", /length and the angle/], ["3<200", /between 0 and 180/]] as [string, RegExp][]) { const s = textInput(b, t, null, DEF, id); assert.match(errorOf(s) ?? "", why, t); assert.equal(s.board, b); }
  assert.match(errorOf(pointInput(b, [1, 1], DEF, id)) ?? "", /Click a corner/);
  for (const [pick, why] of [[{ id: "c" }, /works on corners/], [{ id: "p" }, /right on a corner/], [{ id: "k", vertex: 0 }, /locked/], [{}, /Nothing there/]] as [{ id?: string; vertex?: number }, RegExp][]) { const s = chamferPick(b, { ...pick, at: [0, 0] }, id); assert.match(errorOf(s) ?? "", why); assert.equal(s.board, b); }
  const all = chamferPick(type(b, "P"), { id: "p", at: [30, 0] }, id);
  assert.equal(all.board.sk.shapes[0].pts.length, 8); assert.equal(all.board.tool, "chamfer"); assert.equal(all.board.draft!.all, true);
  // Two lines: the first takes the first distance.
  b = chamferPick(b, { id: "a", at: [105, 0] }, id).board;
  assert.match(prompt(b), /2 mm along the first line, 3 along this one/);
  const two = chamferPick(b, { id: "b", at: [130, 25] }, id);
  assert.deepEqual(two.board.sk.shapes.at(-1)!.pts, [[128, 0], [130, 3]]); assert.equal(two.board.sk.shapes.length, 6);
  // Enter: drops the first line; ends; and next time keeps the distances.
  assert.equal(type(b, "").draft!.target, undefined); assert.equal(type(b, "", "").tool, "select");
  assert.deepEqual(type(two.board, "", "CHA", "").draft!.cham, [2, 3]);
});

// ---- ARRAY

test("AR: rows and columns, exact, holes stay holes of the same size", () => {
  const sk = [rect("p", [0, 0], [100, 60]), circle("c", [10, 10], 1.7)];
  const r = made(arrayGrid(sk, ["c"], 4, 3, 80 / 3, 20, id)), holes = r.shapes.filter((s) => s.kind === "circle");
  assert.equal(holes.length, 12); assert.equal(r.made.length, 11); assert.equal(new Set(r.shapes.map((s) => s.id)).size, 13);
  nearPt(holes.at(-1)!.pts[0], [90, 50], "the far corner, not drifted"); for (const h of holes) near(radius(h), 1.7, 1e-12, "radius");
  const res = resolveSketch({ shapes: r.shapes, grid: 5 }); assert.ok(holes.every((h) => res.get(h.id)!.op === "cut"));
  assert.equal(sketchFeatures({ shapes: r.shapes, grid: 5 }).length, 13);
  const down = made(arrayGrid([circle("c", [0, 0], 1)], ["c"], 1, 3, 5, -10, id)); assert.deepEqual(down.shapes.map((s) => s.pts[0]), [[0, 0], [0, -10], [0, -20]]);
  assert.match(whyNot(arrayGrid(sk, ["c"], 2, 1, 0, 5, id)), /cannot be 0/); assert.match(whyNot(arrayGrid(sk, ["c"], 1, 1, 5, 5, id)), /at least 2/);
  assert.match(whyNot(arrayGrid(sk, ["c"], 30, 10, 5, 5, id)), new RegExp(`301 shapes; a drawing holds ${MAX_SHAPES}`)); assert.match(whyNot(arrayGrid(sk, ["c"], 1e6, 1e6, 5, 5, id)), /holds 300/);
});

test("AR: round a centre: a bolt circle, part of a circle, turned or upright", () => {
  const bolt = made(arrayRound([circle("c", [25, 0], 1.6)], ["c"], [0, 0], 7, 360, false, id)).shapes;
  assert.equal(bolt.length, 7);
  bolt.forEach((h, i) => { near(dist(h.pts[0], [0, 0]), 25, 1e-8, "on the circle"); near(radius(h), 1.6, 1e-9, "its size"); near(dist(h.pts[0], bolt[(i + 1) % 7].pts[0]), 50 * Math.sin(Math.PI / 7), 1e-8, "evenly spread"); });
  const half = made(arrayRound([circle("c", [25, 0], 1.6)], ["c"], [0, 0], 5, 180, false, id)).shapes; nearPt(half[4].pts[0], [-25, 0], "the last at 180°"); nearPt(half[2].pts[0], [0, 25], "the middle at 90°");
  nearPt(made(arrayRound([circle("c", [25, 0], 1.6)], ["c"], [0, 0], 2, -90, false, id)).shapes[1].pts[0], [0, -25], "clockwise");
  const slot = rect("r", [20, -2], [30, 2]);
  const turned = made(arrayRound([slot], ["r"], [0, 0], 6, 360, false, id)).shapes; assert.equal(turned[1].kind, "poly"); assert.equal(turned[3].kind, "rect"); near(Math.abs(polyArea(turned[1].pts)), 40, 1e-6, "same size");
  const up = made(arrayRound([slot], ["r"], [0, 0], 6, 360, true, id)).shapes; assert.ok(up.every((s) => s.kind === "rect" && Math.abs(Math.abs(s.pts[1][0] - s.pts[0][0]) - 10) < 1e-8)); nearPt([(up[1].pts[0][0] + up[1].pts[1][0]) / 2, (up[1].pts[0][1] + up[1].pts[1][1]) / 2], [12.5, 25 * Math.sin(Math.PI / 3)], "its middle goes round");
  // A bar through the centre may be turned about its own middle (a star), but a circle on the centre may not.
  assert.equal(made(arrayRound([rect("b", [-20, -1], [20, 1])], ["b"], [0, 0], 3, 180, false, id)).made.length, 2);
  assert.match(whyNot(arrayRound([circle("c", [0, 0], 2)], ["c"], [0, 0], 6, 360, false, id)), /centred on that point/);
  assert.match(whyNot(arrayRound([slot], ["r"], [0, 0], 1, 360, false, id)), /at least 2/); assert.match(whyNot(arrayRound([slot], ["r"], [0, 0], 4, 0, false, id)), /angle/); assert.match(whyNot(arrayRound([slot], ["r"], [0, 0], 4, 400, false, id)), /angle/);
});

test("AR: each copy of a placed part is its own part; parts turn in 90° steps only", () => {
  const uno = Object.values(COMPONENT_DATA).find((c) => /uno/i.test(c.id))!, part = footprintShapes(uno, [50, 0], 0, "clear", 3, id, "g");
  const one = [part[0].id], k = part.length;
  const r = made(arrayGrid(part, one, 2, 2, 100, 80, id));
  assert.equal(r.shapes.length, 4 * k); const groups = new Set(r.shapes.map((s) => s.comp!.group)); assert.equal(groups.size, 4);
  for (const g of groups) assert.equal(r.shapes.filter((s) => s.comp!.group === g).length, k);
  assert.match(whyNot(arrayRound(part, one, [0, 0], 3, 360, false, id)), /90° steps only. Type K/);
  assert.equal(made(arrayRound(part, one, [0, 0], 4, 360, false, id)).shapes.length, 4 * k); assert.equal(made(arrayRound(part, one, [0, 0], 3, 360, true, id)).shapes.length, 3 * k);
});

test("AR: the command, typed; mistakes change nothing; copies keep their layer", () => {
  const b0 = board([rect("p", [0, 0], [100, 60]), circle("c", [10, 10], 1.5, { layer: "H" })], null, { layers: [{ name: "H" }] });
  let b = editPick(type(b0, "AR"), "c").board;
  assert.match(prompt(b), /1 picked, Enter when done/);
  b = type(b, ""); assert.match(prompt(b), /how many across and up/);
  const bad = (at: Board, t: string, why: RegExp) => { const s = textInput(at, t, null, DEF, id); assert.match(errorOf(s) ?? "", why, t); assert.equal(s.board, at); };
  bad(b, "1x1", /at least 2/); bad(b, "0x3", /whole numbers/); bad(b, "2.5", /whole numbers/); bad(b, "-3", /whole numbers/);
  assert.match(errorOf(pointInput(b, [5, 5], DEF, id)) ?? "", /Type how many/);
  const grid = type(b, "4 x 3"); assert.deepEqual(grid.draft!.grid, [4, 3]); assert.match(prompt(grid), /20,15 \(across, up\)/);
  bad(grid, "0", /cannot be 0/); bad(grid, "5,5,5", /spacing in mm/); bad(grid, "50000", /too far/);
  const s = textInput(grid, "20,15", null, DEF, id);
  assert.match(s.msg!.text, /4 across and 3 up, 11 new shapes/); assert.equal(s.keepLayers, true); assert.equal(s.board.tool, "select");
  assert.deepEqual(s.board.sk.shapes.at(-1)!.pts[0], [70, 40]); assert.equal(s.board.sk.shapes.at(-1)!.layer, "H");
  assert.equal(type(b, "5", "12").sk.shapes.length, 6);
  // A shape chosen first is picked already; round a centre, kept upright or turned.
  const p = type({ ...b0, sel: "c" }, "ARRAY", "P"); assert.match(prompt(p), /Centre to go round/);
  const at = type(p, "50,30"); assert.match(prompt(at), /K keeps them upright/); assert.equal(type(at, "K").draft!.upright, true); assert.ok(!type(at, "K", "T").draft!.upright);
  bad(at, "2.5", /whole number/); bad(at, "6<", /whole number/); bad(at, "6<0", /angle/);
  const six = textInput(at, "6", null, DEF, id); assert.match(six.msg!.text, /6 round 50, 30, 5 new shapes/); assert.equal(six.board.sk.shapes.length, 7);
  assert.match(textInput(at, "3<180", null, DEF, id).msg!.text, /over 180°/);
  assert.equal(type(at, "").sk, b0.sk, "Enter on its own ends it, nothing made");
});

test("RO: a turned circle keeps its exact size", () => {
  const r = rotateShapes([circle("c", [17.3, 4.1], 1.7)], ["c"], [0, 0], 37); assert.ok("shapes" in r); near(radius(r.shapes[0]), 1.7, 1e-12, "radius");
});
