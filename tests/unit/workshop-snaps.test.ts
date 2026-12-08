import { test } from "node:test";
import assert from "node:assert/strict";
import { curveCurve, findSnap, segCurve, segSeg, snapPoints, SNAP_KINDS, type SnapKind } from "../../src/lib/workshop/snaps";
import type { Sketch, SkPt, SkShape } from "../../src/lib/workshop/sketch";

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const has = (list: SkPt[], p: SkPt, what: string) => assert.ok(list.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9), `${what}: ${p} not in ${JSON.stringify(list)}`);
const lacks = (list: SkPt[], p: SkPt, what: string) => assert.ok(!list.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9), `${what}: ${p} should not be there`);
const sk = (...shapes: SkShape[]): Sketch => ({ grid: 5, shapes });
const S = (s: Omit<SkShape, "h" | "op">): SkShape => ({ h: 3, op: "add", ...s });

test("endpoints and midpoints: lines, rectangles, polylines; arcs at their ends and halfway round", () => {
  const p = snapPoints(sk(
    S({ id: "l", kind: "line", pts: [[0, 0], [10, 0]] }),
    S({ id: "r", kind: "rect", pts: [[20, 0], [60, 40]] }),
    S({ id: "o", kind: "poly", pts: [[100, 0], [110, 0], [110, 10]], open: true }),
    S({ id: "a", kind: "arc", pts: [[0, 50], [10, 60], [20, 50]] }),
  ));
  for (const e of [[0, 0], [10, 0], [20, 0], [60, 0], [60, 40], [20, 40], [100, 0], [110, 10], [0, 50], [20, 50]] as SkPt[]) has(p.end, e, "endpoint");
  for (const m of [[5, 0], [40, 0], [60, 20], [40, 40], [20, 20], [105, 0], [110, 5]] as SkPt[]) has(p.mid, m, "midpoint");
  lacks(p.mid, [105, 5], "an open polyline has no closing segment");
  // The arc over the top from (0,50) to (20,50) has its middle at the top: (10, 60).
  has(p.mid, [10, 60], "arc midpoint");
});

test("centres of circles and arcs", () => {
  const p = snapPoints(sk(
    S({ id: "c", kind: "circle", pts: [[5, 5], [6.5, 5]] }),
    S({ id: "a", kind: "arc", pts: [[0, 50], [10, 60], [20, 50]] }),
  ));
  has(p.cen, [5, 5], "circle centre");
  near(p.cen[1][0], 10, 1e-9, "arc centre x"); near(p.cen[1][1], 50, 1e-9, "arc centre y");
});

test("intersections: line × line, line × circle, line × arc (only on the arc), circle × circle", () => {
  assert.deepEqual(segSeg([0, 0], [10, 10], [0, 10], [10, 0]), [5, 5]);
  assert.equal(segSeg([0, 0], [10, 0], [0, 1], [10, 1]), null, "parallel");
  assert.equal(segSeg([0, 0], [4, 4], [6, 0], [10, -4]), null, "would cross only if longer");
  const circle = { c: [0, 0] as SkPt, r: 5, owner: "c" };
  const lc = segCurve([-10, 3], [10, 3], circle);
  assert.equal(lc.length, 2); near(Math.abs(lc[0][0]), 4, 1e-9, "3-4-5"); near(lc[0][1], 3, 1e-9, "y");
  assert.equal(segCurve([-10, 5], [10, 5], circle).length, 1, "touching");
  assert.equal(segCurve([-10, 6], [10, 6], circle).length, 0, "missing");
  // An arc over the top only (anticlockwise from 0° to 180°): the line below the centre misses it.
  const top = { c: [0, 0] as SkPt, r: 5, a0: 0, sweep: Math.PI, owner: "a" };
  assert.equal(segCurve([-10, -3], [10, -3], top).length, 0);
  assert.equal(segCurve([-10, 3], [10, 3], top).length, 2);
  const cc = curveCurve({ c: [0, 0], r: 5, owner: "p" }, { c: [8, 0], r: 5, owner: "q" });
  assert.equal(cc.length, 2); for (const p of cc) { near(p[0], 4, 1e-9, "x"); near(Math.abs(p[1]), 3, 1e-9, "y"); }
  assert.equal(curveCurve({ c: [0, 0], r: 5, owner: "p" }, { c: [20, 0], r: 5, owner: "q" }).length, 0);
  assert.equal(curveCurve({ c: [0, 0], r: 5, owner: "p" }, { c: [1, 0], r: 1, owner: "q" }).length, 0, "one inside the other");
  // In a drawing: two crossing lines, a line through a circle; a rectangle's own corners are endpoints, not crossings.
  const p = snapPoints(sk(
    S({ id: "a", kind: "line", pts: [[0, 0], [10, 10]] }),
    S({ id: "b", kind: "line", pts: [[0, 10], [10, 0]] }),
    S({ id: "c", kind: "circle", pts: [[30, 0], [35, 0]] }),
    S({ id: "d", kind: "line", pts: [[20, 3], [40, 3]] }),
    S({ id: "r", kind: "rect", pts: [[50, 0], [60, 10]] }),
  ));
  has(p.int, [5, 5], "lines crossing");
  for (const x of [26, 34]) assert.ok(p.int.some((q) => Math.abs(q[0] - x) < 1e-9 && Math.abs(q[1] - 3) < 1e-9), `line through the circle at x=${x}`);
  lacks(p.int, [50, 0], "a rectangle's corner is not an intersection");
  assert.equal(p.int.length, 3);
});

test("finding the snap: nearest within reach, kinds switched off are ignored, endpoints win close calls", () => {
  const p = snapPoints(sk(S({ id: "l", kind: "line", pts: [[0, 0], [10, 0]] }), S({ id: "c", kind: "circle", pts: [[30, 0], [32, 0]] })));
  const all = SNAP_KINDS;
  assert.deepEqual(findSnap(p, [0.3, 0.2], 1, all), { pt: [0, 0], kind: "end" });
  assert.deepEqual(findSnap(p, [5.2, 0.4], 1, all), { pt: [5, 0], kind: "mid" });
  assert.deepEqual(findSnap(p, [30.5, 0], 1, all), { pt: [30, 0], kind: "cen" });
  assert.equal(findSnap(p, [5.2, 0.4], 1, ["end", "cen", "int"] as SnapKind[]), null, "midpoints switched off");
  assert.equal(findSnap(p, [3, 3], 1, all), null, "nothing within reach");
  assert.equal(findSnap(p, [0.3, 0.2], 1, []), null, "all off");
  // The shape being drawn counts: its points are endpoints.
  assert.deepEqual(findSnap(p, [50.2, 50], 1, all, [[50, 50]]), { pt: [50, 50], kind: "end" });
  // A midpoint 0.40 away loses to an endpoint 0.45 away (within a tenth of the reach), but not to one 0.9 away.
  const q = snapPoints(sk(S({ id: "a", kind: "line", pts: [[0, 0], [1, 0]] }), S({ id: "b", kind: "line", pts: [[0.9, 5], [0.9, -5]] })));
  assert.equal(findSnap(q, [0.5, 0.4], 1, all)?.kind, "mid");
  assert.equal(findSnap({ end: [[0.95, 0]], mid: [[0.5, 0]], cen: [], int: [] }, [0.5, 0.4], 1, all)?.kind, "mid");
  assert.equal(findSnap({ end: [[0.5, 0.85]], mid: [[0.5, 0]], cen: [], int: [] }, [0.5, 0.4], 1, all)?.kind, "end", "end 0.45 away beats mid 0.40 away");
});

test("walls snap on their centre line and on both faces", () => {
  const p = snapPoints(sk(S({ id: "w", kind: "wall", pts: [[0, 0], [100, 0]], thick: 4 })));
  has(p.end, [0, 0], "centre line end"); has(p.mid, [50, 0], "centre line middle");
  assert.ok(p.end.some((q) => Math.abs(q[0]) < 1e-9 && Math.abs(Math.abs(q[1]) - 2) < 1e-9), "face corner");
});
