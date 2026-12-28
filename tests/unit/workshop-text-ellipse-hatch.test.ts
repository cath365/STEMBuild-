import { test } from "node:test";
import assert from "node:assert/strict";
import { hatchPick, pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { ellipsePoints, hatchLines, hatchRegion, pruneHatches } from "../../src/lib/workshop/hatch";
import { missingChars, mirrorText, shownText, textFrame, textStrokes, textWidth } from "../../src/lib/workshop/font";
import { cleanSketch, isFlat, polyArea, resolveSketch, shapeProblem, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";
import { mirrorShapes, rotateShapes } from "../../src/lib/workshop/transform";
import { planDxf } from "../../src/lib/workshop/plan-export";
import { pruneDims } from "../../src/lib/workshop/dims";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `t${++n}`;
const S = (s: Omit<SkShape, "h" | "op">): SkShape => ({ h: 3, op: "auto", v: 2, ...s });
const board = (...shapes: SkShape[]): Board => ({ sk: { shapes, grid: 5 }, tool: "select", draft: null });
const near = (a: number, b: number, what: string, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) {
    s = textInput(s.board, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
  }
  return s;
}

test("TEXT typed: start, height, angle, words with spaces; flat, saved, and Enter keeps the last height", () => {
  const s = type(board(), "T", "10,10", "5", "0", "UNO R3 v2");
  const t = s.board.sk.shapes[0];
  assert.equal(t.kind, "text"); assert.equal(t.text, "UNO R3 v2");
  assert.deepEqual(t.pts, [[10, 10], [10, 15]]);
  assert.ok(isFlat(t), "a label, never solid"); assert.equal(shapeProblem(t), null);
  assert.equal(s.board.textH, 5);
  assert.match(prompt(type(s.board, "T", "0,0").board), /Enter on its own uses 5/);
  // The letters are typed, never taken for commands (L is line, S is stretch).
  assert.equal(type(board(), "T", "0,0", "", "", "LS").board.sk.shapes[0].text, "LS");
  // Saved and read back.
  const back = cleanSketch(JSON.parse(JSON.stringify(s.board.sk)))!;
  assert.deepEqual(back.shapes[0], t);
  assert.equal(textInput(type(board(), "T", "0,0").board, "0.2", null, DEF, id).msg?.kind, "error", "too small to print is refused");
});

test("text strokes: 5 mm capitals, width from the number of letters, turned with the angle", () => {
  const t = S({ id: "t", kind: "text", pts: [[0, 0], [0, 6]], text: "HH" });
  const xs = textStrokes(t).flat().map((p) => p[0]), ys = textStrokes(t).flat().map((p) => p[1]);
  near(Math.min(...ys), 0, "on the baseline"); near(Math.max(...ys), 6, "capital height");
  near(Math.max(...xs), textWidth("HH", 6), "width"); near(textWidth("HH", 6), 9, "two letters, 6 mm high");
  assert.equal(shownText("ab~€"), "AB~?"); assert.deepEqual(missingChars("a€"), ["€"]);
  const up = rotateShapes([t], ["t"], [0, 0], 90);
  assert.ok("shapes" in up);
  near(textFrame(up.shapes[0]).dir[1], 1, "turned 90°: reads upwards");
  // Mirrored in an upright line: in the mirror image's place, still reading left to right.
  const m = mirrorText(t, ([x, y]) => [-x, y]);
  near(textFrame(m).dir[0], 1, "still reads left to right");
  near(m.pts[0][0], -9, "starts where the mirror image starts");
});

test("text goes in the DXF as engraving strokes; erasing it is ordinary", () => {
  const sk: Sketch = { grid: 5, shapes: [S({ id: "t", kind: "text", pts: [[0, 0], [0, 5]], text: "A" })] };
  const dxf = planDxf(sk);
  assert.match(dxf, /POLYLINE/);
  assert.match(dxf, /\r\nLINES\r\n/, "on the drawing-lines layer, not cut as an outline");
  const m = mirrorShapes(sk, ["t"], [0, -1], [0, 1], true, id);
  assert.ok("sketch" in m && m.sketch.shapes[1].kind === "text", "MI copies text as text");
});

test("ELLIPSE: corners on the true curve, edges within 0.01 mm, area close to πab", () => {
  const pts = ellipsePoints([0, 0], [30, 0], 15);
  for (const [x, y] of pts) near((x / 30) ** 2 + (y / 15) ** 2, 1, "on the ellipse", 1e-6);
  // The middle of every edge is less than 0.01 mm inside the curve.
  let worst = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const k = Math.sqrt((m[0] / 30) ** 2 + (m[1] / 15) ** 2);
    worst = Math.max(worst, Math.hypot(m[0] / k - m[0], m[1] / k - m[1]));
  }
  assert.ok(worst < 0.01, `edge ${worst} mm inside the curve`);
  // Corners on the curve: never bigger than the true ellipse, and short by less than perimeter × 0.01 mm.
  const area = Math.abs(polyArea(pts)), perim = pts.reduce((t, p, i) => t + Math.hypot(pts[(i + 1) % pts.length][0] - p[0], pts[(i + 1) % pts.length][1] - p[1]), 0);
  assert.ok(area < Math.PI * 30 * 15 && Math.PI * 30 * 15 - area < perim * 0.01, `area ${area}`);
  // Turned with its axis.
  const r = ellipsePoints([0, 0], [0, 30], 15);
  near(Math.max(...r.map((p) => p[1])), 30, "the long axis upright");
});

test("EL typed: centre, axis end, other half-axis; a hole inside a plate", () => {
  const s = type(board(S({ id: "plate", kind: "rect", pts: [[-50, -50], [50, 50]] })), "EL", "0,0", "@30<0", "15");
  const e = s.board.sk.shapes[1];
  assert.equal(e.name, "Ellipse"); assert.equal(e.kind, "poly");
  assert.match(s.msg!.text, /Ellipse 60 × 30 mm/);
  assert.equal(resolveSketch(s.board.sk).get(e.id)?.op, "cut", "inside the plate: a hole through it");
  // The other half-axis by a click: its distance from the first axis.
  const c = pointInput(type(board(), "EL", "0,0", "20,0").board, [7, 10], DEF, id);
  assert.match(c.msg!.text, /Ellipse 40 × 20 mm/);
});

test("HATCH: lines across a plate, its hole left clear; the hatch follows, and goes with its shape", () => {
  const sk: Sketch = { grid: 5, shapes: [S({ id: "p", kind: "rect", pts: [[0, 0], [20, 10]] }), S({ id: "h", kind: "circle", pts: [[10, 5], [13, 5]] })] };
  assert.equal(hatchRegion(sk, "p").length, 2, "the plate and its hole");
  const lines = hatchLines(sk, { id: "x", shape: "p", pattern: "lines", gap: 1, ang: 0 })!;
  // Level lines 1 mm apart at y = 1 … 9; those through the hole are in two pieces.
  for (const [a, b] of lines) { near(a[1], b[1], "level"); assert.ok(!(Math.hypot((a[0] + b[0]) / 2 - 10, a[1] - 5) < 2.9), "never through the hole"); }
  assert.equal(lines.filter(([a]) => a[1] === 5).length, 2, "the line through the hole is split");
  const cross = hatchLines(sk, { id: "x", shape: "p", pattern: "cross", gap: 1, ang: 0 })!;
  assert.ok(cross.length > lines.length);
  assert.deepEqual(hatchLines(sk, { id: "x", shape: "p", pattern: "solid", gap: 1, ang: 0 }), []);
  assert.equal(hatchLines(sk, { id: "x", shape: "p", pattern: "lines", gap: 0.0001, ang: 0 }), null, "too fine for the area");
  // Erased shape: its hatch goes too.
  const gone = pruneDims({ ...sk, shapes: sk.shapes.slice(1), hatches: [{ id: "x", shape: "p", pattern: "lines", gap: 1, ang: 0 }] });
  assert.equal(gone.hatches, undefined);
  assert.equal(pruneHatches({ ...sk, hatches: [{ id: "x", shape: "p", pattern: "lines", gap: 1, ang: 0 }] }).hatches?.length, 1);
});

test("H typed and clicked: options, a click hatches, again takes it off; lines and text cannot be hatched", () => {
  const b = board(S({ id: "p", kind: "rect", pts: [[0, 0], [20, 10]] }), S({ id: "l", kind: "line", pts: [[0, 20], [10, 20]] }));
  const on = type(b, "H", "X", "3", "<30").board;
  assert.match(prompt(on), /cross-hatch, 3 mm apart at 30°/);
  const done = hatchPick(on, "p", id);
  assert.deepEqual(done.board.sk.hatches?.map((h) => [h.shape, h.pattern, h.gap, h.ang]), [["p", "cross", 3, 30]]);
  assert.match(done.msg!.text, /Drawing only/);
  assert.equal(done.board.tool, "hatch", "stays on");
  assert.equal(hatchPick(done.board, "p", id).board.sk.hatches, undefined, "the same hatch again: off");
  assert.equal(hatchPick(on, "l", id).msg?.kind, "error");
  assert.equal(textInput(type(b, "H").board, "", null, DEF, id).board.tool, "select", "Enter ends");
  // Saved and read back with the sketch.
  const back = cleanSketch(JSON.parse(JSON.stringify(done.board.sk)))!;
  assert.deepEqual(back.hatches, done.board.sk.hatches);
  // In the DXF only when asked for.
  assert.doesNotMatch(planDxf(done.board.sk), /HATCH/);
  assert.match(planDxf(done.board.sk, { hatch: true }), /\r\nHATCH\r\n/);
});
