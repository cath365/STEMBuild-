import { test } from "node:test";
import assert from "node:assert/strict";
import { drawing, editPick, pointInput, prompt, textInput, trimClick, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { mirrorShapes } from "../../src/lib/workshop/transform";
import { trimAt, trimPick } from "../../src/lib/workshop/trim";
import { dimGeom } from "../../src/lib/workshop/dims";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import { arcGeom, cleanSketch, corners, dist, polyArea, shapeProblem, type SkDim, type SkPt, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `m${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, what: string, tol = 1e-6) => { near(a[0], b[0], tol, `${what} x`); near(a[1], b[1], tol, `${what} y`); };
const board = (shapes: SkShape[], sel: string | null = null, more: Partial<Sketch> = {}): Board => ({ sk: { shapes, grid: 5, ...more }, tool: "select", draft: null, sel });
const mk = (sid: string, kind: SkShape["kind"], pts: SkPt[], more: Partial<SkShape> = {}): SkShape => ({ id: sid, kind, pts, h: 3, op: kind === "line" || kind === "arc" ? "add" : "auto", v: 2, ...more });
const line = (sid: string, a: SkPt, b: SkPt) => mk(sid, "line", [a, b]);
const rect = (sid: string, a: SkPt, b: SkPt) => mk(sid, "rect", [a, b]);
const circle = (sid: string, c: SkPt, r: number) => mk(sid, "circle", [c, [c[0] + r, c[1]]]);
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) { const s = textInput(b, e, null, DEF, id); assert.equal(errorOf(s), null, `"${e}"`); b = s.board; }
  return b;
}
const trim = (shapes: SkShape[], target: string, p: SkPt, more: Partial<Sketch> = {}) => {
  const r = trimAt({ shapes, grid: 5, ...more }, target, p, id);
  assert.ok("sketch" in r, "error" in r ? r.error : "");
  for (const s of r.sketch.shapes) assert.equal(shapeProblem(s), null);
  return r;
};

// ---- MIRROR

test("MI: typed only; Enter keeps the originals, Y erases them, anything else changes nothing", () => {
  const b0 = board([rect("a", [0, 0], [20, 10]), circle("c", [5, 5], 1.5)]);
  let b = type(b0, "MI");
  b = editPick(editPick(b, "a").board, "c").board;
  b = type(b, "", "30,0");
  assert.match(prompt(b), /Second point of the mirror line/);
  b = type(b, "@10<90");
  assert.match(prompt(b), /Erase the originals/);
  assert.equal(b.sk, b0.sk, "nothing changes before the answer");
  const keep = type(b, "");
  assert.equal(keep.sk.shapes.length, 4);
  assert.deepEqual(keep.sk.shapes[2].pts, [[60, 0], [40, 10]]);
  assert.equal(keep.sk.shapes[2].kind, "rect");
  assert.deepEqual(keep.sk.shapes[3].pts[0], [55, 5]);
  near(dist(...(keep.sk.shapes[3].pts as [SkPt, SkPt])), 1.5, 1e-12, "the hole keeps its radius");
  assert.equal(new Set(keep.sk.shapes.map((s) => s.id)).size, 4);
  assert.equal(keep.tool, "select");
  const gone = type(b, "Y");
  assert.deepEqual(gone.sk.shapes.map((s) => s.id), ["a", "c"]);
  assert.deepEqual(gone.sk.shapes[0].pts, [[60, 0], [40, 10]]);
  for (const bad of ["5", "10,10"]) { const s = textInput(b, bad, null, DEF, id); assert.match(errorOf(s) ?? "", /Type Y/); assert.equal(s.board, b); }
  assert.match(errorOf(pointInput(b, [1, 1], DEF, id)) ?? "", /Type Y/);
  const one = type({ ...b0, sel: "a" }, "MIRROR", "30,0");
  assert.match(errorOf(textInput(one, "30,0", null, DEF, id)) ?? "", /two different points/);
});

test("mirror: every kind of shape, in a level, upright, 45° and any other line", () => {
  const poly = mk("p", "poly", [[0, 0], [40, 0], [40, 10], [10, 10], [10, 30], [0, 30]], { radii: [2, 0, 3, 5, 0, 2] });
  const arc = mk("r", "arc", [[0, 0], [5, 5], [10, 0]]);
  const all = [poly, arc, line("l", [0, 0], [7, 3]), rect("q", [0, 0], [20, 10]), circle("c", [5, 5], 1.5), mk("w", "wall", [[0, 0], [50, 0], [50, 30]], { thick: 4, op: "add" })];
  for (const b of [[10, 0], [0, 10], [10, 10], [7, 3]] as SkPt[]) {
    const once = mirrorShapes({ shapes: all, grid: 5 }, all.map((s) => s.id), [0, 0], b, false, id);
    assert.ok("sketch" in once);
    for (const s of once.sketch.shapes) assert.equal(shapeProblem(s), null, `${s.kind} in ${b}`);
    const m = once.sketch.shapes;
    near(Math.abs(polyArea(m[0].pts)), Math.abs(polyArea(poly.pts)), 0.05, "area");
    assert.equal(corners(m[0].pts, m[0].radii, true)?.length, 4, "the same rounded corners");
    const g = arcGeom(m[1].pts[0], m[1].pts[1], m[1].pts[2])!, g0 = arcGeom(arc.pts[0], arc.pts[1], arc.pts[2])!;
    near(g.r, 5, 0.002, "arc radius"); assert.equal(Math.sign(g.sweep), -Math.sign(g0.sweep), "a mirrored arc turns the other way");
    assert.equal(m[3].kind, b[0] === 7 ? "poly" : "rect");
    near(dist(m[4].pts[0], m[4].pts[1]), 1.5, 1e-9, "circle radius");
    // Mirrored twice in the same line, everything is back.
    const twice = mirrorShapes(once.sketch, all.map((s) => s.id), [0, 0], b, false, id);
    assert.ok("sketch" in twice);
    for (const [i, s] of twice.sketch.shapes.entries()) if (i !== 3) s.pts.forEach((p, j) => nearPt(p, all[i].pts[j], `${s.kind} back`, 0.002));
  }
});

test("mirror: dimensions go with shapes mirrored in place, on the same side of their edge", () => {
  const shapes = [rect("q", [0, 0], [20, 10]), mk("p", "poly", [[40, 0], [60, 0], [60, 10]]), circle("c", [80, 5], 2)];
  const dims: SkDim[] = [
    { id: "d1", shape: "q", kind: "aligned", edge: 0, off: -8 }, { id: "d2", shape: "q", kind: "v", edge: 1, off: -6 },
    { id: "d3", shape: "p", kind: "h", edge: 0, off: -8 }, { id: "d4", shape: "c", kind: "diameter", ang: 30 }, { id: "d5", shape: "p", kind: "aligned", edge: 1 },
  ];
  const sk: Sketch = { shapes, dims, grid: 5 }, ids = ["q", "p", "c"];
  for (const to of [[10, 0], [0, 10], [10, 10]] as SkPt[]) {
    const r = mirrorShapes(sk, ids, [0, 0], to, false, id);
    assert.ok("sketch" in r);
    const flip = (p: SkPt): SkPt => (to[0] && to[1] ? [p[1], p[0]] : to[0] ? [p[0], -p[1]] : [-p[0], p[1]]);
    r.sketch.dims!.forEach((d, i) => {
      const was = dimGeom(sk, dims[i])!, now = dimGeom(r.sketch, d)!;
      near(now.value, was.value, 1e-9, `${d.id} value in ${to}`);
      // The middle of the dimension line is mirrored too.
      const mid = (g: typeof was): SkPt => (g.kind === "length" ? [(g.p1[0] + g.p2[0]) / 2, (g.p1[1] + g.p2[1]) / 2] : g.to);
      nearPt(mid(now), flip(mid(was)), `${d.id} place in ${to}`, 0.002);
    });
  }
});

test("mirror: a placed part is refused, and layers are kept", () => {
  const uno = footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 3, id, "g1");
  const b = type(board(uno, uno[0].id), "MI", "0,0", "0,10");
  assert.match(errorOf(textInput(b, "", null, DEF, id)) ?? "", /real board/);
  const s = textInput(type(board([{ ...line("l", [1, 0], [5, 0]), layer: "LID" }], "l"), "MI", "0,0", "0,10"), "N", null, DEF, id);
  assert.equal(s.board.sk.shapes[1].layer, "LID"); assert.equal(s.keepLayers, true);
});

// ---- TRIM

test("trim a line: an end, or the middle between two others", () => {
  const ls = [line("a", [0, 0], [100, 0]), line("b", [30, -10], [30, 10]), line("c", [70, -10], [70, 10])];
  assert.deepEqual(trim(ls, "a", [10, 0]).sketch.shapes[0].pts, [[30, 0], [100, 0]]);
  assert.deepEqual(trim(ls, "a", [90, 0.2]).sketch.shapes[0].pts, [[0, 0], [70, 0]]);
  const mid = trim(ls, "a", [50, 0]);
  assert.deepEqual(mid.sketch.shapes.slice(0, 2).map((s) => s.pts), [[[0, 0], [30, 0]], [[70, 0], [100, 0]]]);
  assert.equal(mid.sketch.shapes.length, 4); assert.equal(mid.opened, false);
  assert.equal(new Set(mid.sketch.shapes.map((s) => s.id)).size, 4);
  assert.deepEqual(mid.removed, [[30, 0], [70, 0]]);
});

test("trim a circle and an arc: true arcs with the same centre and radius", () => {
  const sk = [circle("c", [0, 0], 10), line("l", [-20, 6], [20, 6])];
  const top = trim(sk, "c", [0, 10]);
  assert.equal(top.opened, true);
  const s = top.sketch.shapes[0], g = arcGeom(s.pts[0], s.pts[1], s.pts[2])!;
  assert.equal(s.kind, "arc");
  nearPt(g.c, [0, 0], "centre"); near(g.r, 10, 1e-6, "radius");
  nearPt(s.pts[1], [0, -10], "the bottom is kept");
  // The line crosses at (±8, 6).
  for (const e of [s.pts[0], s.pts[2]]) { near(Math.abs(e[0]), 8, 1e-6, "end x"); near(e[1], 6, 1e-6, "end y"); }
  nearPt(trim(sk, "c", [0, -10]).sketch.shapes[0].pts[1], [0, 10], "click the bottom: the top is kept");
  // The side that runs through the circle's starting angle (0°).
  const v = trim([circle("c", [0, 0], 10), line("l", [6, -20], [6, 20])], "c", [10, 0]).sketch.shapes[0];
  nearPt(v.pts[1], [-10, 0], "click the right: the left is kept");
  // The arc again, cut in three: the middle goes.
  const arc = trim([s, line("x", [-3, -20], [-3, 0]), line("y", [3, -20], [3, 0])], "c", [0, -10]);
  assert.equal(arc.sketch.shapes.length, 4);
  for (const a of arc.sketch.shapes.slice(0, 2)) { const h = arcGeom(a.pts[0], a.pts[1], a.pts[2])!; nearPt(h.c, [0, 0], "centre", 1e-5); near(h.r, 10, 1e-5, "radius"); }
});

test("trim closed outlines: a side, part of a side, and all but part of a side", () => {
  const cut = [rect("r", [0, 0], [60, 40]), line("a", [20, -5], [20, 5]), line("b", [40, -5], [40, 5])];
  const slot = trim(cut, "r", [30, 0]);
  assert.equal(slot.opened, true);
  assert.deepEqual(slot.sketch.shapes[0].pts, [[40, 0], [60, 0], [60, 40], [0, 40], [0, 0], [20, 0]]);
  assert.equal(slot.sketch.shapes[0].open, true);
  const rest = trim(cut, "r", [60, 20]).sketch.shapes[0];
  assert.equal(rest.kind, "line"); assert.deepEqual(rest.pts, [[20, 0], [40, 0]]);
  // Cut exactly through two corners.
  const diag = trim([rect("r", [0, 0], [10, 10]), line("d", [-5, -5], [15, 15])], "r", [5, 10]).sketch.shapes[0];
  assert.deepEqual(diag.pts, [[0, 0], [10, 0], [10, 10]]);
});

test("trim keeps rounded corners, and refuses a cut inside one", () => {
  const p = mk("p", "poly", [[0, 0], [60, 0], [60, 40], [0, 40]], { radii: [5, 5, 5, 5] });
  const r = trim([p, line("a", [20, -5], [20, 5]), line("b", [-5, 20], [5, 20])], "p", [0, 10]).sketch.shapes[0];
  assert.deepEqual(r.pts, [[20, 0], [60, 0], [60, 40], [0, 40], [0, 20]]);
  assert.deepEqual(r.radii, [0, 5, 5, 5, 0]);
  const bad = trimAt({ shapes: [p, line("a", [1, -5], [1, 5]), line("b", [-5, 20], [5, 20])], grid: 5 }, "p", [0, 10], id);
  assert.ok("error" in bad && /rounded corner/.test(bad.error));
  // A crossing inside a removed rounded corner's neighbour edge is fine: the whole corner goes.
  const c = trim([p, line("a", [20, -5], [20, 5]), line("b", [-5, 20], [5, 20])], "p", [1.4645, 1.4645]).sketch.shapes[0];
  assert.equal(c.pts.length, 5);
});

test("trim: the cut lies exactly on a rounded shape's arc, and a saved sketch keeps it", () => {
  const p = mk("p", "poly", [[0, 0], [60, 0], [60, 40], [0, 40]], { radii: [5, 5, 5, 5] });
  const r = trim([p, line("l", [-10, 1], [30, 1])], "l", [20, 1]).sketch;
  // The arc round (5, 5) meets y = 1 at x = 5 − √(25 − 16) = 2.
  nearPt(r.shapes[1].pts[1], [2, 1], "on the arc");
  assert.deepEqual(cleanSketch(JSON.parse(JSON.stringify(r)))!.shapes[1].pts, r.shapes[1].pts);
});

test("trim: what cuts and what does not; nothing to trim to changes nothing", () => {
  const a = line("a", [0, 0], [100, 0]);
  const none = trimAt({ shapes: [a], grid: 5 }, "a", [5, 0], id);
  assert.ok("error" in none && /Nothing crosses/.test(none.error));
  // A hidden layer does not cut; a locked one does, but cannot be trimmed itself.
  const b: SkShape = { ...line("b", [30, -10], [30, 10]), layer: "X" };
  assert.ok("error" in trimAt({ shapes: [a, b], grid: 5, layers: [{ name: "X", hidden: true }] }, "a", [5, 0], id));
  const locked: Partial<Sketch> = { layers: [{ name: "X", locked: true }] };
  trim([a, b], "a", [5, 0], locked);
  const bd = type(board([a, b], null, locked), "TR");
  assert.match(errorOf(trimClick(bd, [30, 8], 0.5, id)) ?? "", /locked layer X/);
  // A wall cuts at its two faces, not at its middle line.
  const w = mk("w", "wall", [[50, -20], [50, 20]], { thick: 4, op: "add" });
  assert.deepEqual(trim([a, w], "a", [50, 0]).sketch.shapes.slice(0, 2).map((s) => s.pts), [[[0, 0], [48, 0]], [[52, 0], [100, 0]]]);
  // Touching only at the end is not a crossing.
  assert.ok("error" in trimAt({ shapes: [a, line("e", [100, 0], [100, 9])], grid: 5 }, "a", [5, 0], id));
  // A line touching a closed shape once is not enough.
  const once = trimAt({ shapes: [rect("r", [0, 0], [10, 10]), line("t", [5, -5], [5, 5])], grid: 5 }, "r", [10, 5], id);
  assert.ok("error" in once && /two crossings/.test(once.error));
  for (const [s, why] of [[w, /Walls/], [footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 3, id, "g")[0], /real component/]] as const) {
    const r = trimAt({ shapes: [s, a], grid: 5 }, s.id, [50, 0], id);
    assert.ok("error" in r && why.test(r.error));
  }
  // The nearest edge is picked, out to the reach.
  assert.equal(trimPick({ shapes: [a, b], grid: 5 }, [29, 5], 2), "b");
  assert.equal(trimPick({ shapes: [a, b], grid: 5 }, [60, 5], 2), undefined);
});

test("trim: dimensions follow their edge, or go with the piece removed", () => {
  const cut = [rect("r", [0, 0], [60, 40]), line("a", [20, -5], [20, 5]), line("b", [60, 20], [70, 20]), circle("c", [100, 0], 10), line("l", [80, 0], [120, 0])];
  const dims: SkDim[] = [0, 1, 2].map((edge) => ({ id: `d${edge}`, shape: "r", kind: "aligned" as const, edge }));
  dims.push({ id: "dc", shape: "c", kind: "diameter" });
  // The corner at (60, 0) goes: 20 mm is left of the bottom edge and 20 mm of the right one.
  const r = trim(cut, "r", [60, 10], { dims }).sketch;
  assert.deepEqual(r.dims!.slice(0, 3).map((d) => dimGeom(r, d)?.value), [20, 20, 60]);
  const c = trimAt({ shapes: cut, dims, grid: 5 }, "c", [100, 10], id);
  assert.ok("sketch" in c);
  assert.equal(dimGeom(c.sketch, c.sketch.dims![3])?.text, "R10", "a circle's diameter becomes its arc's radius");
  const gone = trim([rect("r", [0, 0], [60, 40]), line("a", [-5, 10], [65, 10])], "r", [30, 0], { dims: dims.slice(0, 1) });
  assert.deepEqual(gone.sketch.dims, []);
});

test("TR: typed; the tool stays on; a point that hits nothing changes nothing; undo and redo work between trims", () => {
  let b = type(board([line("a", [0, 0], [100, 0]), line("b", [30, -10], [30, 10]), line("c", [70, -10], [70, 10])]), "TR");
  assert.match(prompt(b), /Trim: click the piece/);
  assert.equal(drawing(b.draft), false);
  b = type(b, "10,0", "90,0");
  assert.deepEqual(b.sk.shapes[0].pts, [[30, 0], [70, 0]]);
  const miss = textInput(b, "50,20", null, DEF, id);
  assert.match(errorOf(miss) ?? "", /Nothing there/); assert.equal(miss.board, b);
  assert.equal(textInput(b, "U", null, DEF, id).undo, true);
  const warn = trimClick(type(board([circle("c", [0, 0], 10), line("l", [-20, 0], [20, 0])]), "TR"), [0, 10], 0.5, id);
  assert.equal(warn.msg?.kind, "warn"); assert.match(warn.msg!.text, /open now/);
  assert.equal(type(b, "").tool, "select", "Enter ends it");
});
