import { test } from "node:test";
import assert from "node:assert/strict";
import { bulgeArc, bulgePath, planBounds, planDxf, planEntities, planSvg } from "../../src/lib/workshop/plan-export";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import type { Sketch, SkPt, SkShape } from "../../src/lib/workshop/sketch";

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const rect = (id: string, a: SkPt, b: SkPt): SkShape => ({ id, kind: "rect", pts: [a, b], h: 3, op: "auto", v: 2 });
const circle = (id: string, c: SkPt, r: number): SkShape => ({ id, kind: "circle", pts: [c, [c[0] + r, c[1]]], h: 3, op: "auto", v: 2 });

/** Reads a DXF into its group-code pairs, checking every code is a number. */
function pairs(dxf: string): [number, string][] {
  const lines = dxf.split("\r\n");
  assert.equal(lines.pop(), "", "the file ends with a line break");
  assert.equal(lines.length % 2, 0, "codes and values come in pairs");
  const out: [number, string][] = [];
  for (let i = 0; i < lines.length; i += 2) { const c = Number(lines[i]); assert.ok(Number.isInteger(c), `group code ${lines[i]}`); out.push([c, lines[i + 1]]); }
  return out;
}
/** The entities of a DXF: each one's type and its codes. */
function entities(dxf: string) {
  const p = pairs(dxf), start = p.findIndex(([c, v], i) => c === 2 && v === "ENTITIES" && p[i - 1][1] === "SECTION");
  const out: { type: string; g: Map<number, string[]> }[] = [];
  for (let i = start + 1; p[i][1] !== "ENDSEC"; i++) {
    if (p[i][0] === 0) out.push({ type: p[i][1], g: new Map() });
    else { const g = out[out.length - 1].g; g.set(p[i][0], [...(g.get(p[i][0]) ?? []), p[i][1]]); }
  }
  return out;
}

test("plan export: a plate with a hole is an outline and a true circle, in millimetres", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("a", [0, 0], [60, 40]), circle("b", [30, 20], 1.7)] };
  const dxf = planDxf(sk), p = pairs(dxf);
  const header = (name: string) => p[p.findIndex(([c, v]) => c === 9 && v === name) + 1];
  assert.deepEqual(header("$ACADVER"), [1, "AC1009"]);
  assert.deepEqual(header("$INSUNITS"), [70, "4"], "units: millimetres");
  assert.deepEqual(p[p.length - 1], [0, "EOF"]);
  const es = entities(dxf);
  assert.deepEqual(es.map((e) => e.type), ["POLYLINE", "VERTEX", "VERTEX", "VERTEX", "VERTEX", "SEQEND", "CIRCLE"]);
  assert.equal(es[0].g.get(8)![0], "OUTLINE");
  assert.equal(es[0].g.get(70)![0], "1", "closed");
  assert.deepEqual(es.slice(1, 5).map((v) => [v.g.get(10)![0], v.g.get(20)![0]]), [["0", "0"], ["60", "0"], ["60", "40"], ["0", "40"]]);
  const c = es[6];
  assert.equal(c.g.get(8)![0], "HOLES", "the circle inside the plate is a hole");
  assert.deepEqual([c.g.get(10)![0], c.g.get(20)![0], c.g.get(40)![0]], ["30", "20", "1.7"], "exactly as drawn: no FDM hole compensation");
  // Every layer an entity uses is in the layer table.
  const table = p.filter(([c], i) => c === 2 && p[i - 1][1] === "LAYER").map(([, v]) => v);
  for (const e of es) assert.ok(table.includes(e.g.get(8)![0]), `layer ${e.g.get(8)} is declared`);
});

test("plan export: rounded corners become exact arcs (bulges), not facets", () => {
  // A 40 × 20 outline with every corner rounded to 5 mm.
  const sk: Sketch = { grid: 5, shapes: [{ id: "r", kind: "poly", pts: [[0, 0], [40, 0], [40, 20], [0, 20]], radii: [5, 5, 5, 5], h: 3, op: "auto", v: 2 }] };
  const [e] = planEntities(sk);
  assert.equal(e.type, "poly");
  if (e.type !== "poly") return;
  assert.equal(e.v.length, 8, "two points per rounded corner");
  const arcs = e.v.filter((v) => v.bulge);
  assert.equal(arcs.length, 4);
  for (const v of arcs) near(v.bulge, Math.tan(Math.PI / 8), 1e-12, "a quarter turn anticlockwise");
  // Each bulge describes a 5 mm arc round the right centre.
  const first = e.v.findIndex((v) => v.bulge), g = bulgeArc(e.v[first].p, e.v[(first + 1) % 8].p, e.v[first].bulge)!;
  near(g.r, 5, 1e-9, "radius");
  const b = planBounds([e])!;
  assert.deepEqual([b.min, b.max].flat().map((n) => Math.round(n * 1e9) / 1e9), [0, 0, 40, 20], "the arcs stay inside the outline");
  // Two arcs that meet (a 10 mm edge rounded 5 + 5) share one point: no zero-length edge.
  const pill = bulgePath([[0, 0], [30, 0], [30, 10], [0, 10]], [5, 5, 5, 5], true);
  assert.equal(pill.length, 6);
  for (let i = 0; i < pill.length; i++) assert.ok(Math.hypot(pill[i].p[0] - pill[(i + 1) % 6].p[0], pill[i].p[1] - pill[(i + 1) % 6].p[1]) > 1e-6);
});

test("plan export: lines, arcs and walls; guides only when asked", () => {
  const sk: Sketch = { grid: 5, shapes: [
    { id: "l", kind: "line", pts: [[0, 0], [10, 5]], h: 3, op: "auto", v: 2 },
    // Through (10,0), (0,10), (−10,0): the top half of a circle of radius 10, anticlockwise.
    { id: "a", kind: "arc", pts: [[10, 0], [0, 10], [-10, 0]], h: 3, op: "auto", v: 2 },
    // The same half drawn the other way round is the same arc.
    { id: "a2", kind: "arc", pts: [[-10, 0], [0, 10], [10, 0]], h: 3, op: "auto", v: 2 },
    { id: "w", kind: "wall", pts: [[0, 50], [100, 50]], h: 60, thick: 4, op: "add", v: 2 },
  ] };
  const es = planEntities(sk);
  assert.deepEqual(es.map((e) => `${e.type}:${e.layer}`), ["line:LINES", "arc:LINES", "arc:LINES", "poly:OUTLINE"]);
  for (const a of es.filter((e) => e.type === "arc")) if (a.type === "arc") { near(a.start, 0, 1e-9, "start"); near(a.end, 180, 1e-9, "end"); near(a.r, 10, 1e-9, "r"); }
  const wall = es[3];
  if (wall.type === "poly") { const b = planBounds([wall])!; near(b.max[1] - b.min[1], 4, 1e-9, "wall thickness"); }

  let n = 0;
  const placed = footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 10, () => `u${++n}`, "g1");
  const plate: Sketch = { grid: 5, shapes: [rect("p", [-10, -10], [80, 65]), ...placed] };
  const plain = planEntities(plate), all = planEntities(plate, { guides: true });
  assert.ok(!plain.some((e) => e.layer === "GUIDES"), "the board outline is not cut by default");
  assert.ok(all.some((e) => e.layer === "GUIDES"), "guides when asked");
  const holes = plain.filter((e) => e.layer === "HOLES");
  assert.equal(holes.length, 4, "the Uno's four mounting holes");
  assert.ok(holes.every((h) => h.type === "circle"));
  assert.ok(!planDxf(plate).includes("\r\nGUIDES\r\n"), "no GUIDES layer unless used");
});

test("plan export: SVG is 1:1 in millimetres, Y up, with true arcs", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("a", [0, 0], [60, 40]), circle("b", [10, 30], 2), { id: "r", kind: "poly", pts: [[20, 5], [50, 5], [50, 25], [20, 25]], radii: [0, 4, 0, 0], h: 3, op: "auto", v: 2 }] };
  const svg = planSvg(sk, { title: "Plate <1>" });
  assert.match(svg, /width="64mm" height="44mm" viewBox="0 0 64 44"/, "2 mm margin round a 60 × 40 plate");
  // The hole near the top left of the plate (y = 30 of 40) is near the top of the picture.
  assert.match(svg, /<circle cx="12" cy="12" r="2"\/>/);
  assert.match(svg, /<title>Plate &lt;1&gt;<\/title>/);
  assert.match(svg, /A4 4 0 0 0 /, "the rounded corner is an anticlockwise SVG arc");
  assert.ok(svg.includes('id="HOLES"') && svg.includes('id="OUTLINE"'));
});

test("plan export: an empty plan is still a valid file", () => {
  const dxf = planDxf({ grid: 5, shapes: [] });
  assert.equal(entities(dxf).length, 0);
  assert.match(planSvg({ grid: 5, shapes: [] }), /<svg /);
});
