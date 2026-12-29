import { test } from "node:test";
import assert from "node:assert/strict";
import { extendClick, prompt, textInput, trimClick, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { fenceExtend, fenceTrim } from "../../src/lib/workshop/fence";
import type { SkPt, SkShape, Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `n${++n}`;
const line = (i: string, a: SkPt, b: SkPt): SkShape => ({ id: i, kind: "line", pts: [a, b], h: 3, op: "add" });
const sk = (...shapes: SkShape[]): Sketch => ({ shapes, grid: 5 });
const board = (...shapes: SkShape[]): Board => ({ sk: sk(...shapes), tool: "select", draft: null });
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) { s = textInput(s.board, e, null, DEF, id); assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`); }
  return s;
}
const sorted = (x: Sketch) => x.shapes.map((s) => JSON.stringify(s.pts)).sort();

/** Three uprights between two rails: a fence across the middle trims the piece of each between the rails. */
const ladder = () => [line("r1", [0, 5], [40, 5]), line("r2", [0, 15], [40, 15]), line("a", [10, 0], [10, 20]), line("b", [20, 0], [20, 20]), line("c", [30, 0], [30, 20])];

test("fence trim: every piece the fence crosses goes, up to the nearest crossings", () => {
  const r = fenceTrim(sk(...ladder()), [[5, 10], [35, 10]], id);
  assert.ok(!("error" in r));
  assert.equal(r.done, 3);
  assert.equal(r.sketch.shapes.length, 8);
  for (const x of [10, 20, 30]) {
    assert.ok(sorted(r.sketch).includes(JSON.stringify([[x, 0], [x, 5]])), `bottom of ${x} kept`);
    assert.ok(sorted(r.sketch).includes(JSON.stringify([[x, 15], [x, 20]])), `top of ${x} kept`);
  }
  // A fence that crosses nothing is refused and changes nothing.
  const none = fenceTrim(sk(...ladder()), [[50, 0], [60, 0]], id);
  assert.ok("error" in none && /crosses nothing/.test(none.error));
});

test("fence extend: each line the fence crosses grows at the end nearer the crossing", () => {
  const wall = line("w", [30, -10], [30, 30]);
  const r = fenceExtend(sk(line("a", [0, 0], [5, 0]), line("b", [0, 10], [5, 10]), line("c", [0, 20], [5, 20]), wall), [[4, -5], [4, 25]]);
  assert.ok(!("error" in r));
  assert.equal(r.done, 3);
  assert.deepEqual(r.sketch.shapes.slice(0, 3).map((s) => s.pts), [[[0, 0], [30, 0]], [[0, 10], [30, 10]], [[0, 20], [30, 20]]]);
});

test("TR, F: the fence is clicked or typed, Enter trims along it as one step", () => {
  let s = type(board(...ladder()), "TR", "F");
  assert.match(prompt(s.board), /Fence: click/);
  s = type(s.board, "5,10", "35,10");
  assert.match(prompt(s.board), /Enter to trim every piece/);
  s = type(s.board, "");
  assert.match(s.msg!.text, /Trimmed 3 pieces along the fence/);
  assert.equal(s.board.sk.shapes.length, 8);
  // Still in TRIM, ready for the next click; the fence is gone.
  assert.equal(s.board.tool, "trim");
  assert.equal(s.board.draft?.fence, undefined);
  // EX, F does the same for extending.
  const e = type(board(line("a", [0, 0], [5, 0]), line("w", [30, -10], [30, 10])), "EX", "F", "4,-5", "4,5", "");
  assert.match(e.msg!.text, /Extended 1 shape along the fence/);
  assert.deepEqual(e.board.sk.shapes[0].pts, [[0, 0], [30, 0]]);
});

test("Shift swaps them: Shift+click in TRIM extends, Shift+click in EXTEND trims", () => {
  const short = line("a", [0, 0], [5, 0]), wall = line("w", [30, -10], [30, 10]);
  let s = type(board(short, wall), "TR");
  s = trimClick(s.board, [4.5, 0], 1, id, true);
  assert.match(s.msg!.text, /Extended by 25 mm/);
  assert.deepEqual(s.board.sk.shapes[0].pts, [[0, 0], [30, 0]]);
  assert.equal(s.board.tool, "trim");
  let e = type(board(line("h", [0, 0], [40, 0]), line("v", [20, -10], [20, 10])), "EX");
  e = extendClick(e.board, [35, 0], 1, id, true);
  assert.match(e.msg!.text, /Trimmed/);
  assert.deepEqual(e.board.sk.shapes.find((x) => x.id === "h")!.pts, [[0, 0], [20, 0]]);
  assert.equal(e.board.tool, "extend");
});

test("TR, R: the next click erases a whole shape, then it is back to trimming", () => {
  let s = type(board(...ladder()), "TR", "R");
  assert.match(prompt(s.board), /click the shape to erase/);
  s = trimClick(s.board, [20, 18], 1, id);
  assert.match(s.msg!.text, /Erased 1 shape/);
  assert.equal(s.board.sk.shapes.length, 4);
  assert.ok(!s.board.sk.shapes.some((x) => x.id === "b"));
  assert.equal(s.board.draft?.rm, undefined);
  assert.match(prompt(s.board), /^Trim: click the piece/);
});
