import { test } from "node:test";
import assert from "node:assert/strict";
import { drawing, editPick, extendClick, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { extendAt } from "../../src/lib/workshop/extend";
import { joinShapes, type JoinResult } from "../../src/lib/workshop/join";
import { trimAt } from "../../src/lib/workshop/trim";
import { mirrorShapes } from "../../src/lib/workshop/transform";
import { offsetShape } from "../../src/lib/workshop/offset";
import { filletAll, filletCorner } from "../../src/lib/workshop/fillet";
import { dimGeom, driveDim, pickDimTarget } from "../../src/lib/workshop/dims";
import { bulgeArc, planDxf, planEntities, planSvg } from "../../src/lib/workshop/plan-export";
import { snapPoints } from "../../src/lib/workshop/snaps";
import { arcGeom, cleanSketch, dist, pathArea, polyArea, resolveSketch, shapePolys, shapeProblem, sketchFeatures, type SkDim, type SkPt, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `j${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, what: string, tol = 1e-6) => { near(a[0], b[0], tol, `${what} x`); near(a[1], b[1], tol, `${what} y`); };
const mk = (sid: string, kind: SkShape["kind"], pts: SkPt[], more: Partial<SkShape> = {}): SkShape => ({ id: sid, kind, pts, h: 3, op: kind === "line" || kind === "arc" || more.open ? "add" : "auto", v: 2, ...more });
const line = (sid: string, a: SkPt, b: SkPt, more: Partial<SkShape> = {}) => mk(sid, "line", [a, b], more);
const rect = (sid: string, a: SkPt, b: SkPt) => mk(sid, "rect", [a, b]);
const circle = (sid: string, c: SkPt, r: number) => mk(sid, "circle", [c, [c[0] + r, c[1]]]);
const sketch = (shapes: SkShape[], more: Partial<Sketch> = {}): Sketch => ({ shapes, grid: 5, ...more });
const board = (sk: Sketch, sel: string | null = null): Board => ({ sk, tool: "select", draft: null, sel });
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);
const of = (sk: Sketch, sid: string) => sk.shapes.find((s) => s.id === sid)!;
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) { const s = textInput(b, e, null, DEF, id); assert.equal(errorOf(s), null, `"${e}"`); b = s.board; }
  return b;
}
const extend = (sk: Sketch, sid: string, p: SkPt) => { const r = extendAt(sk, sid, p); assert.ok("sketch" in r, "error" in r ? r.error : ""); return r; };
const join = (sk: Sketch, ...ids: string[]) => {
  const r: JoinResult = joinShapes(sk, ids);
  assert.ok("sketch" in r, "error" in r ? r.error : "");
  for (const s of r.sketch.shapes) assert.equal(shapeProblem(s), null);
  // What is saved and opened again is the same drawing.
  assert.deepEqual(cleanSketch(JSON.parse(JSON.stringify(r.sketch)))!.shapes.map((s) => [s.pts, s.bulges, s.radii]), r.sketch.shapes.map((s) => [s.pts, s.bulges, s.radii]));
  return r;
};
const whyNot = (r: object) => ("error" in r ? String(r.error) : "no error");
/** A motor-shaft D: a 5 mm circle cut by a flat 1.5 mm from its middle. */
function dShaft(): Sketch {
  let sk = sketch([circle("c", [0, 0], 2.5), line("l", [-5, 1.5], [5, 1.5])]);
  for (const [t, p] of [["c", [0, 2.5]], ["l", [4, 1.5]], ["l", [-4, 1.5]]] as [string, SkPt][]) { const r = trimAt(sk, t, p, id); assert.ok("sketch" in r, whyNot(r)); sk = r.sketch; }
  return sk;
}
const D_AREA = Math.PI * 6.25 - (6.25 * Math.acos(1.5 / 2.5) - 1.5 * 2);

// ---- EXTEND

test("EX: a line grows to the nearest shape ahead, from the end nearest the click, and keeps its direction", () => {
  const sk = sketch([line("a", [10, 10], [20, 10]), line("w1", [40, 0], [40, 30]), line("w2", [60, 0], [60, 30]), line("w0", [0, 0], [0, 30])]);
  assert.deepEqual(of(extend(sk, "a", [18, 10]).sketch, "a").pts, [[10, 10], [40, 10]]);
  assert.deepEqual(of(extend(sk, "a", [12, 10]).sketch, "a").pts, [[0, 10], [20, 10]]);
  // Already touching the first wall: it goes on to the next.
  const twice = extend(extend(sk, "a", [18, 10]).sketch, "a", [38, 10]);
  assert.deepEqual(of(twice.sketch, "a").pts, [[10, 10], [60, 10]]);
  near(twice.by, 20, 1e-9, "added"); nearPt(twice.added[0], [40, 10], "from"); nearPt(twice.added.at(-1)!, [60, 10], "to");
  const slope = of(extend(sketch([line("a", [0, 0], [3, 4]), line("w", [30, -10], [30, 90])]), "a", [3, 4]).sketch, "a");
  nearPt(slope.pts[1], [30, 40], "3-4-5 slope");
});

test("EX: reaches circles, rectangles, rounded corners and wall faces; not guides, hidden shapes or itself", () => {
  const to = (s: SkShape, more: Partial<Sketch> = {}) => extendAt(sketch([line("a", [0, 0], [10, 0]), s], more), "a", [9, 0]);
  const reach = (r: ReturnType<typeof to>) => { assert.ok("sketch" in r, whyNot(r)); return of(r.sketch, "a").pts[1][0]; };
  near(reach(to(circle("c", [50, 0], 5))), 45, 1e-9, "circle");
  near(reach(to(rect("r", [30, -5], [40, 5]))), 30, 1e-9, "rectangle");
  near(reach(to(mk("p", "poly", [[30, 0], [50, 0], [50, 20], [30, 20]], { radii: [5, 0, 0, 0] }))), 35, 1e-6, "touches the straight part where the rounded corner ends");
  near(reach(to(mk("w", "wall", [[30, -20], [30, 20]], { thick: 4 }))), 28, 1e-9, "the wall's face, not its middle");
  assert.match(whyNot(to(mk("k", "rect", [[30, -5], [40, 5]], { guide: true, comp: { id: "x", group: "g", role: "port" } }))), /Nothing ahead/);
  assert.match(whyNot(to(line("h", [30, -5], [30, 5], { layer: "OFF" }), { layers: [{ name: "OFF", hidden: true }] })), /Nothing ahead/);
  assert.match(whyNot(to(line("b", [-30, -5], [-30, 5]))), /Nothing ahead/);
});

test("EX: an arc goes on round the same circle; open polylines grow at either end", () => {
  const arc = mk("a", "arc", [[10, 0], [10 * Math.SQRT1_2, 10 * Math.SQRT1_2], [0, 10]]);
  const sk = sketch([arc, line("w", [-20, 0], [-5, 0])]);
  const g = arcGeom(...(of(extend(sk, "a", [1, 10]).sketch, "a").pts as [SkPt, SkPt, SkPt]))!;
  nearPt(g.c, [0, 0], "centre"); near(g.r, 10, 1e-8, "radius"); near(g.sweep, Math.PI, 1e-8, "half a circle");
  // The other end goes the other way round to the same line.
  const h = arcGeom(...(of(extend(sk, "a", [10, 1]).sketch, "a").pts as [SkPt, SkPt, SkPt]))!;
  near(h.sweep, 1.5 * Math.PI, 1e-8, "three quarters"); near(h.r, 10, 1e-8, "radius");
  assert.match(whyNot(extendAt(sketch([arc, line("w", [50, 0], [60, 0])]), "a", [0, 10])), /round its circle/);

  const pl = mk("p", "poly", [[0, 0], [10, 0], [10, 10]], { open: true, radii: [0, 2, 0] });
  const walls = [line("t", [0, 30], [40, 30]), line("l", [-7, -9], [-7, 9])];
  assert.deepEqual(of(extend(sketch([pl, ...walls]), "p", [10, 9]).sketch, "p").pts, [[0, 0], [10, 0], [10, 30]]);
  const back = of(extend(sketch([pl, ...walls]), "p", [1, 0]).sketch, "p");
  assert.deepEqual(back.pts, [[-7, 0], [10, 0], [10, 10]]); assert.deepEqual(back.radii, [0, 2, 0]);
  // A polyline whose last edge is an arc.
  const bent = mk("q", "poly", [[-20, 10], [0, 10], [-10, 0]], { open: true, bulges: [0, Math.tan(Math.PI / 8), 0] });   // a quarter circle round 0,0
  const on = of(extend(sketch([bent, line("w", [0, -20], [0, -5])]), "q", [-10, 0.5]).sketch, "q");
  nearPt(on.pts[2], [0, -10], "end"); near(on.bulges![1], Math.tan((Math.PI) / 4), 1e-8, "now half a circle");
});

test("EX: the command: typed points, undo of nothing on an error, what cannot be extended", () => {
  const sk = sketch([line("a", [10, 10], [20, 10]), line("w", [40, 0], [40, 30]), rect("r", [0, 50], [20, 60]), line("k", [10, 20], [20, 20], { layer: "L" })], { layers: [{ name: "L", locked: true }] });
  const b = type(board(sk), "EX");
  assert.match(prompt(b), /near the end to extend/); assert.equal(drawing(b.draft), false);
  const s = textInput(b, "19,10", null, DEF, id);
  assert.equal(errorOf(s), null); assert.match(s.msg!.text, /Extended by 20 mm/); assert.equal(s.board.tool, "extend");
  const bad = (p: string, why: RegExp) => { const e = textInput(b, p, null, DEF, id); assert.match(errorOf(e) ?? "", why); assert.equal(e.board, b); };
  bad("200,200", /Nothing there/); bad("5,50", /no ends/); bad("19,20", /locked/); bad("5", /near the end/);
  assert.equal(type(b, "").tool, "select");
  assert.match(errorOf(extendClick(type(board(sketch([line("a", [0, 0], [1, 0])])), "EXTEND"), [1, 0], 1)) ?? "", /Nothing ahead/);
  // A dimension on the line follows it.
  const dim: SkDim = { id: "d", shape: "a", kind: "aligned", edge: 0 };
  near((dimGeom(extend({ ...sk, dims: [dim] }, "a", [19, 10]).sketch, dim) as { value: number }).value, 30, 1e-9, "measured again");
});

// ---- JOIN

test("J: four lines become a solid rectangle outline, whichever way they were drawn", () => {
  const sk = sketch([line("a", [0, 0], [40, 0]), line("b", [40, 20], [40, 0]), line("c", [40, 20], [0, 20]), line("d", [0, 0], [0, 20])]);
  const r = join(sk, "a", "b", "c", "d"), s = of(r.sketch, "a");
  assert.equal(r.sketch.shapes.length, 1); assert.deepEqual(r.closed, ["a"]); assert.equal(r.used, 4);
  assert.equal(s.kind, "poly"); assert.ok(!s.open); assert.equal(s.op, "auto"); assert.equal(s.pts.length, 4);
  near(Math.abs(polyArea(s.pts)), 800, 1e-9, "area");
  assert.equal(sketchFeatures(r.sketch).length, 1);
  // One picked: all that touches it comes along; something elsewhere does not.
  const one = join({ ...sk, shapes: [...sk.shapes, line("far", [90, 0], [99, 0])] }, "c");
  assert.deepEqual(one.sketch.shapes.map((x) => x.id), ["c", "far"]); assert.deepEqual(one.closed, ["c"]);
});

test("J: a trimmed circle and its flat side become an exact D, a hole when inside a plate", () => {
  const sk = dShaft(), r = join({ ...sk, shapes: [rect("plate", [-20, -20], [20, 20]), ...sk.shapes] }, "c"), s = of(r.sketch, "c");
  assert.equal(r.sketch.shapes.length, 2);
  near(Math.abs(pathArea(s.pts, s.bulges)), D_AREA, 1e-6, "exact area");
  for (const [i, b] of s.bulges!.entries()) if (b) { const g = bulgeArc(s.pts[i], s.pts[(i + 1) % s.pts.length], b)!; nearPt(g.c, [0, 0], "centre"); near(g.r, 2.5, 1e-7, "radius"); }
  assert.equal(resolveSketch(r.sketch).get("c")!.op, "cut");
  // Built: the hole is never smaller than drawn and within 0.005 mm of it; on its own, the solid is never bigger.
  const hole = sketchFeatures(r.sketch).find((f) => f.id === "sk-c") as { polys: SkPt[][] };
  const big = Math.abs(polyArea(hole.polys[0]));
  assert.ok(big >= D_AREA - 1e-9 && big < D_AREA + 0.005 * 2 * Math.PI * 2.5, `hole ${big} for ${D_AREA}`);
  const solid = sketchFeatures(sketch([s])).find((f) => f.id === "sk-c") as { polys: SkPt[][]; op: string };
  const small = Math.abs(polyArea(solid.polys[0]));
  assert.equal(solid.op, "add"); assert.ok(small <= D_AREA + 1e-9 && small > D_AREA - 0.005 * 2 * Math.PI * 2.5, `solid ${small}`);
  // Widened for printing like any other hole.
  const wide = sketchFeatures(r.sketch, { holeComp: 0.2 }).find((f) => f.id === "sk-c") as { polys: SkPt[][] };
  near(Math.abs(polyArea(wide.polys[0])) - big, 0.1 * (2 * 2 + 2.5 * (2 * Math.PI - 2 * Math.acos(0.6))), 0.05, "0.1 mm wider all round");
});

test("J: straight runs become one line, arcs of one circle one arc, two halves the whole circle", () => {
  const l = of(join(sketch([line("a", [0, 0], [10, 0]), line("b", [30, 0], [10, 0])]), "a", "b").sketch, "a");
  assert.equal(l.kind, "line"); assert.deepEqual(l.pts, [[0, 0], [30, 0]]);
  const q = (t: number): SkPt => [5 + 8 * Math.cos(t), 5 + 8 * Math.sin(t)], arc = (sid: string, a: number, b: number) => mk(sid, "arc", [q(a), q((a + b) / 2), q(b)]);
  const a = of(join(sketch([arc("a", 0, 1), arc("b", 2.5, 1)]), "a", "b").sketch, "a"), g = arcGeom(...(a.pts as [SkPt, SkPt, SkPt]))!;
  assert.equal(a.kind, "arc"); near(g.sweep, 2.5, 1e-8, "sweep"); near(g.r, 8, 1e-8, "radius");
  const c = join(sketch([arc("a", 0, 2), arc("b", 2, 2 * Math.PI)], { dims: [{ id: "d", shape: "b", kind: "radius" }] }), "a", "b"), s = of(c.sketch, "a");
  assert.equal(s.kind, "circle"); nearPt(s.pts[0], [5, 5], "centre"); near(dist(s.pts[0], s.pts[1]), 8, 1e-8, "radius"); assert.equal(s.op, "auto"); assert.deepEqual(c.closed, ["a"]);
  near((dimGeom(c.sketch, c.sketch.dims![0]) as { value: number }).value, 8, 1e-8, "radius dimension kept");
});

test("J: a slot from two lines and two half circles, then mirror, snaps, DXF, SVG, trim", () => {
  const sk = sketch([line("t", [0, 5], [20, 5]), mk("r", "arc", [[20, 5], [25, 0], [20, -5]]), line("b", [0, -5], [20, -5]), mk("l", "arc", [[0, 5], [-5, 0], [0, -5]])]);
  const r = join(sk, "t", "r", "b", "l"), s = of(r.sketch, "t"), area = 200 + Math.PI * 25;
  assert.equal(s.pts.length, 4); near(Math.abs(pathArea(s.pts, s.bulges)), area, 1e-9, "area"); near(Math.abs(polyArea(shapePolys(s)[0])), area, 0.01 * 10 * Math.PI, "drawn to 0.01 mm");
  const m = mirrorShapes(r.sketch, ["t"], [40, -10], [47, 10], true, id);
  assert.ok("sketch" in m); const f = m.sketch.shapes[1];
  near(pathArea(f.pts, f.bulges), -pathArea(s.pts, s.bulges), 1e-2, "mirror image: same area, other way round");
  const snaps = snapPoints(r.sketch);
  assert.ok(snaps.cen.some((p) => dist(p, [20, 0]) < 1e-9) && snaps.mid.some((p) => dist(p, [25, 0]) < 1e-9) && snaps.end.some((p) => dist(p, [20, 5]) < 1e-9));
  const e = planEntities(r.sketch)[0]; assert.ok(e.type === "poly" && e.closed); assert.equal(e.v.filter((v) => Math.abs(Math.abs(v.bulge) - 1) < 1e-9).length, 2);
  assert.equal((planDxf(r.sketch).match(/^ 42\r\n/gm) ?? []).length, 2); assert.equal((planSvg(r.sketch).match(/A5 5 /g) ?? []).length, 2);
  // Trimmed again across the right half circle: the part left keeps its centre and radius.
  const cut = trimAt({ ...r.sketch, shapes: [...r.sketch.shapes, line("x", [10, 0], [40, 0]), line("y", [10, -9], [10, 9])] }, "t", [24, 3], id);
  assert.ok("sketch" in cut, whyNot(cut)); const o = of(cut.sketch, "t");
  assert.ok(o.open); const k = o.bulges!.findIndex((b, i) => b && Math.abs(bulgeArc(o.pts[i], o.pts[i + 1], b)!.c[0] - 20) < 1e-6);
  const g = bulgeArc(o.pts[k], o.pts[k + 1], o.bulges![k])!; nearPt(g.c, [20, 0], "centre"); near(g.r, 5, 1e-7, "radius"); near(Math.abs(g.sweep), Math.PI / 2, 1e-7, "half of it left");
  assert.ok([o.pts[0], o.pts.at(-1)!].some((p) => dist(p, [25, 0]) < 1e-7) && [o.pts[0], o.pts.at(-1)!].some((p) => dist(p, [10, 5]) < 1e-7));
});

test("J: rounded corners and dimensions go along; a measured edge keeps its length", () => {
  const p = mk("p", "poly", [[0, 0], [30, 0], [30, 20]], { open: true, radii: [0, 4, 0] });
  const dims: SkDim[] = [{ id: "d1", shape: "b", kind: "aligned", edge: 0, off: 6 }, { id: "d2", shape: "p", kind: "aligned", edge: 1 }, { id: "d3", shape: "e", kind: "aligned", edge: 0 }];
  const sk = sketch([p, line("b", [0, 20], [30, 20]), line("c", [0, 20], [0, 0]), line("e", [90, 0], [99, 0])], { dims });
  const r = join(sk, "p", "b", "c"), s = of(r.sketch, "p");
  assert.deepEqual(s.radii, [0, 4, 0, 0]); assert.equal(r.sketch.dims!.length, 3);
  for (const d of dims) { const a = dimGeom(sk, d)!, b = dimGeom(r.sketch, r.sketch.dims!.find((x) => x.id === d.id)!)!; assert.equal(b.text, a.text); nearPt(b.textAt, a.textAt, `${d.id} stays where it was`, 3.01); if (a.kind === "length" && b.kind === "length") { const at = [a.p1, a.p2]; for (const q of [b.p1, b.p2]) assert.ok(at.some((x) => dist(x, q) < 1e-6)); } }
  const row = join(sketch([line("a", [0, 0], [10, 0]), line("b", [10, 0], [30, 0])], { dims: [{ id: "d", shape: "b", kind: "aligned", edge: 0 }] }), "a", "b");
  near((dimGeom(row.sketch, row.sketch.dims![0]) as { value: number }).value, 20, 1e-9, "still 20");
});

test("J: refused plainly, changing nothing: gaps, branches, closed shapes, lines on top of each other", () => {
  const why = (shapes: SkShape[], ...ids: string[]) => whyNot(joinShapes(sketch(shapes), ids));
  assert.match(why([line("a", [0, 0], [10, 0]), line("b", [10.4, 0], [10, 9])], "a", "b"), /0\.4 mm apart/);
  assert.match(why([line("a", [0, 0], [10, 0]), line("b", [10, 0], [10, 9]), line("c", [10, 0], [20, 0])], "a"), /3 ends meet at 10, 0/);
  assert.match(why([line("a", [0, 0], [10, 0])], "a"), /touches its ends/);
  assert.match(why([rect("a", [0, 0], [10, 10]), line("b", [0, 0], [9, 9])], "a", "b"), /no ends/);
  assert.match(why([line("a", [0, 0], [10, 0]), line("b", [10, 0], [0, 0])], "a", "b"), /on top of each other/);
  // Picking only two of the three at a branch is fine, and a piece left over is counted.
  const r = join(sketch([line("a", [0, 0], [10, 0]), line("b", [10, 0], [10, 9]), line("c", [10, 0], [20, 5]), line("z", [50, 0], [60, 0])]), "a", "b", "z");
  assert.equal(r.left, 1); assert.equal(r.sketch.shapes.length, 3); assert.ok(of(r.sketch, "a").open);
  // Ends a hundredth of a millimetre apart are joined, and an arc keeps its circle.
  const t = join(sketch([line("a", [0, 0], [9.995, 0]), mk("b", "arc", [[10, 0], [15, 5], [10, 10]])]), "a", "b"), s = of(t.sketch, "a");
  near(bulgeArc(s.pts[1], s.pts[2], s.bulges![1])!.r, 5, 1e-9, "radius"); assert.deepEqual(s.pts[1], [10, 0]);
});

test("J: the command: clicks, ALL, one and Enter, a chosen shape, its layer, messages", () => {
  const ls = [line("a", [0, 0], [40, 0], { layer: "LID" }), line("b", [40, 0], [40, 20]), line("c", [40, 20], [0, 0]), circle("o", [30, 6], 2)];
  const b0 = board(sketch(ls, { layers: [{ name: "LID" }] }));
  let b = type(b0, "J");
  assert.match(prompt(b), /whose ends meet/);
  assert.match(errorOf(editPick(b, "o")) ?? "", /no ends to join/);
  for (const x of ["a", "b", "c"]) b = editPick(b, x).board;
  assert.match(prompt(b), /3 picked/);
  const s = textInput(b, "", null, DEF, id);
  assert.match(s.msg!.text, /Joined 3 shapes into one closed outline: solid, 3 mm high/);
  assert.equal(s.keepLayers, true); assert.equal(of(s.board.sk, "a").layer, "LID"); assert.equal(s.board.tool, "select");
  assert.equal(resolveSketch(s.board.sk).get("o")!.op, "cut", "the circle inside is a hole now");
  assert.equal(type(b0, "JOIN", "ALL", "").sk.shapes.length, 2);
  // A shape chosen first is picked, and more can be picked.
  const pre = type({ ...b0, sel: "b" }, "J");
  assert.deepEqual(pre.draft!.ids, ["b"]); assert.ok(!pre.draft!.chosen); assert.equal(type(pre, "").sk.shapes.length, 2);
  assert.deepEqual(type({ ...b0, sel: "o" }, "J").draft!.ids, []);
  // Refused: the picks stay, so one more click can put it right.
  const open = type(board(sketch([ls[0], line("q", [41, 0], [50, 9])])), "J");
  const two = editPick(editPick(open, "a").board, "q").board, no = textInput(two, "", null, DEF, id);
  assert.match(errorOf(no) ?? "", /1 mm apart/); assert.equal(no.board, two);
  assert.match(textInput(type(board(sketch([line("a", [0, 0], [9, 0]), line("b", [9, 0], [9, 9])])), "J", "ALL"), "", null, DEF, id).msg!.text, /still open/);
});

test("curved edges: fillet, offset and dimensions say what they can and cannot do", () => {
  const D = join(dShaft(), "c").sketch, s = of(D, "c"), at = s.bulges!.findIndex((b) => !b);
  assert.match(whyNot(filletCorner(s, at, 0.2)), /next to a curved edge/); assert.match(whyNot(filletAll(s, 0.2)), /no corner between two straight/);
  assert.match(whyNot(offsetShape(s, 1, [9, 9], id)), /cannot be offset yet/);
  const t = pickDimTarget(D, [0.1, -2.5], 0.5)!;
  assert.equal(t.kind, "radius"); const d: SkDim = { id: "d", ...t };
  assert.equal(dimGeom(D, d)!.text, "R2.5"); assert.match(whyNot(driveDim(D, d, 3)), /measured only/);
  const flat: SkDim = { id: "f", shape: "c", kind: "aligned", edge: at };
  assert.equal(dimGeom(D, flat)!.text, "4"); assert.match(whyNot(driveDim(D, flat, 4.4)), /curved edge out of shape/);
  // A straight part that can stretch without touching the arcs still does.
  const slot = sketch([mk("p", "poly", [[0, 0], [40, 0], [40, 10], [0, 10]], { bulges: [0, 1, 0, 1] })]);
  const w = driveDim(slot, { id: "w", shape: "p", kind: "h", edge: 0 }, 60); assert.ok("sketch" in w, whyNot(w)); assert.deepEqual(of(w.sketch, "p").pts, [[0, 0], [60, 0], [60, 10], [0, 10]]);
  // Broken numbers from a file are dropped, not drawn.
  const bad = cleanSketch({ grid: 5, shapes: [{ ...of(slot, "p"), bulges: [0, "1", 0, 1] }, { ...of(slot, "p"), id: "q", bulges: [0, 1e9, 0, 1] }, { ...of(slot, "p"), id: "r", bulges: [1] }] })!;
  assert.ok(bad.shapes.every((x) => !x.bulges));
});
