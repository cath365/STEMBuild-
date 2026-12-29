import { test } from "node:test";
import assert from "node:assert/strict";
import { pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { alignShapes } from "../../src/lib/workshop/transform";
import type { SkPt, SkShape, Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `n${++n}`;
const line = (i: string, a: SkPt, b: SkPt): SkShape => ({ id: i, kind: "line", pts: [a, b], h: 3, op: "add" });
const board = (sel: string, ...shapes: SkShape[]): Board => ({ sk: { shapes, grid: 5 } as Sketch, tool: "select", draft: null, sel });
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) { s = textInput(s.board, e, null, DEF, id); assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`); }
  return s;
}
const nearPts = (a: SkPt[], b: SkPt[], what: string) => a.forEach((p, i) => assert.ok(Math.abs(p[0] - b[i][0]) < 1e-3 && Math.abs(p[1] - b[i][1]) < 1e-3, `${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`));

test("RO, C: a turned copy, the original stays where it was", () => {
  const s = type(board("l", line("l", [0, 0], [10, 0])), "RO", "0,0", "C");
  assert.match(prompt(s.board), /A turned copy is made/);
  const t = type(s.board, "90");
  assert.match(t.msg!.text, /Turned a copy of 1 shape 90°.*the originals stay/);
  assert.equal(t.board.sk.shapes.length, 2);
  assert.deepEqual(t.board.sk.shapes[0].pts, [[0, 0], [10, 0]]);
  nearPts(t.board.sk.shapes[1].pts, [[0, 0], [0, 10]], "the copy is turned");
});

test("RO, R: from a reference angle to a new one, typed or clicked along an edge", () => {
  // A 45° edge made level: reference 45, new angle 0.
  let t = type(board("l", line("l", [0, 0], [10, 10])), "RO", "0,0", "R");
  assert.match(prompt(t.board), /Reference angle/);
  t = type(t.board, "45");
  assert.match(prompt(t.board), /New angle \(the reference is 45°\)/);
  t = type(t.board, "0");
  assert.match(t.msg!.text, /-45°/);
  nearPts(t.board.sk.shapes[0].pts, [[0, 0], [Math.SQRT2 * 10, 0]], "level now");
  // The reference measured by clicking two points along the edge, then the new angle typed: straight up.
  let c = type(board("l", line("l", [0, 0], [10, 10])), "RO", "0,0", "R");
  c = pointInput(c.board, [2, 2], DEF, id);
  assert.match(prompt(c.board), /Second point of the reference line/);
  c = pointInput(c.board, [8, 8], DEF, id);
  c = type(c.board, "90");
  nearPts(c.board.sk.shapes[0].pts, [[0, 0], [0, Math.SQRT2 * 10]], "upright now");
});

test("M, D: the displacement typed with no base point to click; CO, D copies by it", () => {
  const m = type(board("l", line("l", [0, 0], [10, 0])), "M", "D");
  assert.match(prompt(m.board), /Displacement: type how far/);
  assert.equal(pointInput(m.board, [3, 3], DEF, id).msg?.kind, "error", "a click is not a displacement");
  const t = type(m.board, "20,10");
  assert.match(t.msg!.text, /Moved 1 shape by 20, 10 mm/);
  assert.deepEqual(t.board.sk.shapes[0].pts, [[20, 10], [30, 10]]);
  const c = type(board("l", line("l", [0, 0], [10, 0])), "CO", "D", "@0,15");
  assert.equal(c.board.sk.shapes.length, 2);
  assert.deepEqual(c.board.sk.shapes[1].pts, [[0, 15], [10, 15]]);
});

test("AL: two pairs of points move and turn the shapes; Y also scales; one pair and Enter only moves", () => {
  const start = () => type(board("l", line("l", [0, 0], [10, 0])), "AL");
  let t = type(start().board, "0,0", "50,50", "10,0", "50,70");
  assert.match(prompt(t.board), /Scale the shapes/);
  const keep = type(t.board, "N");
  assert.match(keep.msg!.text, /Aligned 1 shape: moved by 50, 50 mm, turned 90°/);
  nearPts(keep.board.sk.shapes[0].pts, [[50, 50], [50, 60]], "turned, same length");
  const scaled = type(t.board, "Y");
  assert.match(scaled.msg!.text, /scaled ×2/);
  nearPts(scaled.board.sk.shapes[0].pts, [[50, 50], [50, 70]], "both pairs meet");
  t = type(start().board, "0,0", "5,5", "");
  assert.match(t.msg!.text, /Aligned 1 shape: moved by 5, 5 mm\./);
  assert.deepEqual(t.board.sk.shapes[0].pts, [[5, 5], [15, 5]]);
});

test("align refuses a placed part turned off 90° steps, and two source points that are the same", () => {
  const part: SkShape = { id: "p", kind: "rect", pts: [[0, 0], [10, 5]], h: 1, op: "add", comp: { id: "uno", group: "g", role: "outline" } as SkShape["comp"] };
  const r = alignShapes([part], ["p"], [0, 0], [0, 0], [[10, 0], [10, 10]], false);
  assert.ok("error" in r && /90° steps/.test(r.error));
  const same = alignShapes([part], ["p"], [0, 0], [5, 5], [[0, 0], [9, 9]], false);
  assert.ok("error" in same && /same point/.test(same.error));
});
