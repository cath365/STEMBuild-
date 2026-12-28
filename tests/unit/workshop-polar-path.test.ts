import { test } from "node:test";
import assert from "node:assert/strict";
import { polarTrack, polarText } from "../../src/lib/workshop/polar";
import { pathLength, pathStations, stationAt } from "../../src/lib/workshop/path-array";
import { pathOf } from "../../src/lib/workshop/trim";
import type { SkShape } from "../../src/lib/workshop/sketch";

const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("polar tracking pulls a point near 45° onto the 45° ray, length on the grid", () => {
  // 3° off 45°, about 28.3 mm out.
  const a = (48 * Math.PI) / 180, p: [number, number] = [10 + 28.3 * Math.cos(a), 5 + 28.3 * Math.sin(a)];
  const h = polarTrack(p, [10, 5], 45, 1)!;
  assert.ok(h);
  assert.equal(h.ang, 45);
  assert.equal(h.len, 28);
  near(h.p[0], 10 + 28 * Math.SQRT1_2, 1e-3);
  near(h.p[1], 5 + 28 * Math.SQRT1_2, 1e-3);
  assert.equal(polarText(h), "Polar: 28.00 < 45°");
});

test("polar tracking leaves the pointer alone when it is far from every tracking angle", () => {
  const a = (22 * Math.PI) / 180;
  assert.equal(polarTrack([20 * Math.cos(a), 20 * Math.sin(a)], [0, 0], 45, 1), null);
  // With 22.5° steps the same pointer is tracked.
  assert.equal(polarTrack([20 * Math.cos(a), 20 * Math.sin(a)], [0, 0], 22.5, 0)!.ang, 22.5);
});

test("polar tracking works round the whole circle, including just below 0°", () => {
  const h = polarTrack([30, -1], [0, 0], 90, 0)!;
  assert.equal(h.ang, 0);
  near(h.p[1], 0);
  const v = polarTrack([1, -30], [0, 0], 90, 0)!;
  assert.equal(v.ang, 270);
  near(v.p[0], 0);
  assert.equal(polarTrack([0, 0], [0, 0], 90, 0), null);
});

const line = (pts: [number, number][], kind: SkShape["kind"] = "poly", open = true): SkShape => ({ id: "p", kind, pts, h: 1, op: "add", ...(kind === "poly" && open ? { open: true as const } : {}) });

test("path stations: evenly by length along an open polyline, ends included, with its direction", () => {
  const path = pathOf(line([[0, 0], [30, 0], [30, 30]]))!;
  near(pathLength(path), 60);
  const st = pathStations(path, 5);
  assert.deepEqual(st.map((s) => s.p.map((v) => Math.round(v * 1e6) / 1e6)), [[0, 0], [15, 0], [30, 0], [30, 15], [30, 30]]);
  near(st[1].deg, 0);
  near(st[3].deg, 90);
});

test("path stations round a circle are spread all the way round without doubling up, tangent to it", () => {
  const path = pathOf({ id: "c", kind: "circle", pts: [[0, 0], [10, 0]], h: 1, op: "add" })!;
  near(pathLength(path), 20 * Math.PI);
  const st = pathStations(path, 4);
  const pts = st.map((s) => s.p.map((v) => Math.round(v * 1e6) / 1e6 + 0));
  assert.deepEqual(pts, [[10, 0], [0, 10], [-10, 0], [0, -10]]);
  near(st[0].deg, 90);
  near(st[1].deg, 180);
  // Past the end of the path: the end.
  assert.deepEqual(stationAt(pathOf(line([[0, 0], [10, 0]], "line"))!, 99).p, [10, 0]);
});
