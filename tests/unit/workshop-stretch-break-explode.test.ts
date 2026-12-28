import { test } from "node:test";
import assert from "node:assert/strict";
import { breakPick, pointInput, prompt, startTool, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { explodeShapes, stretchShapes } from "../../src/lib/workshop/stretch";
import { breakAt } from "../../src/lib/workshop/trim";
import { arcGeom, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";
import { measureShape } from "../../src/lib/workshop/measure";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `n${++n}`;
const S = (s: Omit<SkShape, "h" | "op">): SkShape => ({ h: 3, op: "add", ...s });
const sk = (...shapes: SkShape[]): Sketch => ({ shapes, grid: 5 });
const board = (...shapes: SkShape[]): Board => ({ sk: sk(...shapes), tool: "select", draft: null });
const near = (a: number | undefined, b: number, what: string, tol = 1e-6) => assert.ok(a !== undefined && Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) {
    s = textInput(s.board, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
  }
  return s;
}
const shape = (x: Sketch, i: string) => x.shapes.find((s) => s.id === i)!;

test("STRETCH: a window round a rectangle's right side makes it 20 mm wider, still a rectangle", () => {
  const r = stretchShapes(sk(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] })), [50, -5], [70, 45], [20, 0]);
  assert.ok("sketch" in r);
  assert.deepEqual(shape(r.sketch, "r"), { ...S({ id: "r", kind: "rect", pts: [[0, 0], [80, 40]] }) });
  assert.equal(r.stretched, 1);
  // Moving one corner off square: a closed outline with the same four corners.
  const c = stretchShapes(sk(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] })), [55, 35], [65, 45], [10, 10]);
  assert.ok("sketch" in c);
  assert.equal(shape(c.sketch, "r").kind, "poly");
  assert.deepEqual(shape(c.sketch, "r").pts, [[0, 0], [60, 0], [70, 50], [0, 40]]);
});

test("STRETCH: lines and polylines stretch at the points inside; wholly inside moves; circles by their centre", () => {
  const r = stretchShapes(sk(
    S({ id: "l", kind: "line", pts: [[0, 0], [10, 0]] }),
    S({ id: "p", kind: "poly", pts: [[0, 20], [10, 20], [10, 30]], open: true }),
    S({ id: "c", kind: "circle", pts: [[10, 50], [12, 50]] }),
    S({ id: "far", kind: "circle", pts: [[100, 100], [102, 100]] }),
    S({ id: "in", kind: "rect", pts: [[8, 60], [9, 61]] }),
  ), [5, -5], [15, 65], [0, 5]);
  assert.ok("sketch" in r);
  assert.deepEqual(shape(r.sketch, "l").pts, [[0, 0], [10, 5]]);
  assert.deepEqual(shape(r.sketch, "p").pts, [[0, 20], [10, 25], [10, 35]]);
  assert.deepEqual(shape(r.sketch, "c").pts, [[10, 55], [12, 55]], "centre inside: the circle moves, same size");
  assert.deepEqual(shape(r.sketch, "far").pts, [[100, 100], [102, 100]]);
  assert.deepEqual(shape(r.sketch, "in").pts, [[8, 65], [9, 66]]);
  assert.equal(r.moved, 2); assert.equal(r.stretched, 2);
});

test("STRETCH: an arc with one end inside keeps its sweep; a placed part moves whole, never stretched", () => {
  const r = stretchShapes(sk(S({ id: "a", kind: "arc", pts: [[-10, 0], [0, 10], [10, 0]] })), [5, -5], [15, 5], [10, 0]);
  assert.ok("sketch" in r);
  const a = shape(r.sketch, "a").pts, g = arcGeom(a[0], a[1], a[2])!;
  assert.deepEqual([a[0], a[2]], [[-10, 0], [20, 0]]);
  near(Math.abs(g.sweep), Math.PI, "still a half circle", 1e-3);
  const part = (role: "outline" | "hole", pts: SkShape["pts"], kind: SkShape["kind"]) => S({ id: role, kind, pts, comp: { id: "uno", group: "g1", role } } as Omit<SkShape, "h" | "op">);
  const p = sk(part("outline", [[0, 0], [68.6, 53.3]], "rect"), part("hole", [[14, 2.5], [15.6, 2.5]], "circle"));
  const m = stretchShapes(p, [-5, -5], [5, 5], [10, 0]);
  assert.ok("sketch" in m);
  assert.deepEqual(shape(m.sketch, "outline").pts, [[10, 0], [78.6, 53.3]], "the board keeps its real size");
  assert.deepEqual(shape(m.sketch, "hole").pts, [[24, 2.5], [25.6, 2.5]]);
  assert.ok("error" in stretchShapes(p, [60, 40], [70, 60], [10, 0]), "only its far corner in the window: it stays");
});

test("S typed: window, base point, @20,0 — one step, and nothing inside gives a plain message", () => {
  const b = board(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] }));
  const s = type(b, "S", "50,-5", "70,45", "60,0");
  assert.match(prompt(s.board), /Second point/);
  const done = type(s.board, "@20,0");
  assert.deepEqual(shape(done.board.sk, "r").pts, [[0, 0], [80, 40]]);
  assert.match(done.msg!.text, /Stretched 1 shape by 20, 0 mm/);
  const none = textInput(type(b, "S", "200,200", "210,210", "0,0").board, "@5,0", null, DEF, id);
  assert.equal(none.msg?.kind, "error");
  assert.equal(none.board.sk, b.sk);
});

test("BREAK: the piece between two points of a line goes; @ splits it with no gap", () => {
  const b = sk(S({ id: "l", kind: "line", pts: [[0, 0], [100, 0]] }));
  const r = breakAt(b, "l", [30, 0], [60, 1], id);
  assert.ok("sketch" in r);
  assert.deepEqual(r.sketch.shapes.map((s) => s.pts), [[[0, 0], [30, 0]], [[60, 0], [100, 0]]], "the second point is taken onto the line");
  const at = breakAt(b, "l", [40, 0], [40, 0], id);
  assert.ok("sketch" in at);
  assert.deepEqual(at.sketch.shapes.map((s) => s.pts), [[[0, 0], [40, 0]], [[40, 0], [100, 0]]]);
  const end = breakAt(b, "l", [0, 0], [25, 0], id);
  assert.ok("sketch" in end);
  assert.deepEqual(end.sketch.shapes.map((s) => s.pts), [[[25, 0], [100, 0]]], "from the very end: one piece left");
});

test("BREAK: a circle keeps a true arc of the same centre and radius; a rectangle opens into a polyline", () => {
  const c = breakAt(sk(S({ id: "c", kind: "circle", pts: [[0, 0], [10, 0]] })), "c", [10, 0], [0, 10], id);
  assert.ok("sketch" in c && c.opened);
  const a = c.sketch.shapes[0];
  assert.equal(a.kind, "arc");
  const g = arcGeom(a.pts[0], a.pts[1], a.pts[2])!;
  near(g.r, 10, "radius"); near(g.c[0], 0, "centre x"); near(g.c[1], 0, "centre y");
  near(measureShape(a)!.length, 15 * Math.PI, "three quarters of the circle are left");
  const r = breakAt(sk(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] })), "r", [20, 0], [40, 0], id);
  assert.ok("sketch" in r && r.opened);
  const p = r.sketch.shapes[0];
  assert.equal(p.kind, "poly"); assert.equal(p.open, true);
  assert.deepEqual(p.pts, [[40, 0], [60, 0], [60, 40], [0, 40], [0, 0], [20, 0]]);
  assert.ok("error" in breakAt(sk(S({ id: "w", kind: "wall", pts: [[0, 0], [10, 0]], thick: 4 })), "w", [2, 0], [5, 0], id));
});

test("BR typed and clicked: pick, second point, and the tool stays on", () => {
  const b = board(S({ id: "l", kind: "line", pts: [[0, 0], [100, 0]] }));
  const picked = breakPick(startTool(b, "break").board, "l", [30, 0]);
  assert.match(prompt(picked.board), /Second break point/);
  const done = pointInput(picked.board, [60, 0], DEF, id);
  assert.equal(done.board.sk.shapes.length, 2);
  assert.equal(done.board.tool, "break");
  assert.match(done.msg!.text, /piece between/);
  const split = type(b, "BR", "40,0", "@");
  assert.equal(split.board.sk.shapes.length, 2);
  assert.match(split.msg!.text, /in two/);
  assert.equal(textInput(type(b, "BR").board, "500,500", null, DEF, id).msg?.kind, "error", "nothing there");
});

test("EXPLODE: a rounded rectangle becomes exact lines and arcs that measure the same; circles and parts stay", () => {
  const p = S({ id: "p", kind: "poly", pts: [[0, 0], [10, 0], [10, 10], [0, 10]], radii: [2, 2, 2, 2], layer: "Cut" });
  const r = explodeShapes(sk(p), ["p"], id);
  assert.ok("sketch" in r);
  assert.deepEqual(r.sketch.shapes.map((s) => s.kind), ["line", "arc", "line", "arc", "line", "arc", "line", "arc"]);
  assert.ok(r.sketch.shapes.every((s) => s.layer === "Cut"), "the pieces stay on the shape's layer");
  near(r.sketch.shapes.reduce((t, s) => t + measureShape(s)!.length!, 0), measureShape(p)!.perimeter!, "same length all round");
  assert.equal(r.wasSolid, 1);
  const rect = explodeShapes(sk(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] })), ["r"], id);
  assert.ok("sketch" in rect);
  assert.deepEqual(rect.sketch.shapes.map((s) => s.pts), [[[0, 0], [60, 0]], [[60, 0], [60, 40]], [[60, 40], [0, 40]], [[0, 40], [0, 0]]]);
  assert.ok("error" in explodeShapes(sk(S({ id: "c", kind: "circle", pts: [[0, 0], [5, 0]] })), ["c"], id));
});

test("X typed: pick, Enter; with a shape chosen first it explodes at once", () => {
  const b = board(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] }));
  const now = startTool({ ...b, sel: "r" }, "explode");
  assert.equal(now.board.sk.shapes.length, 4);
  assert.match(now.msg!.text, /Exploded 1 shape into 4 pieces\. It was solid or a hole/);
  assert.equal(now.msg!.kind, "warn");
  assert.equal(new Set(now.board.sk.shapes.map((s) => s.id)).size, 4, "every piece has its own id");
});
