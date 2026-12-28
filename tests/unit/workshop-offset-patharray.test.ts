import { test } from "node:test";
import assert from "node:assert/strict";
import { arrayPathPick, pickShape, pointInput, prompt, startTool, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { arrayPath } from "../../src/lib/workshop/array";
import type { SkShape, Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `n${++n}`;
const S = (s: Omit<SkShape, "h" | "op"> & Partial<Pick<SkShape, "h" | "op">>): SkShape => ({ h: 3, op: "add", ...s });
const board = (...shapes: SkShape[]): Board => ({ sk: { shapes, grid: 5 } as Sketch, tool: "select", draft: null });
const ok = (s: Step, what: string) => { assert.ok(s.msg?.kind !== "error", `${what}: ${s.msg?.text}`); return s; };
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) s = ok(textInput(s.board, e, null, DEF, id), `"${e}"`);
  return s;
}
const near = (a: number, b: number, what: string, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);

test("O, T: offset through a clicked point; the distance is the gap to that point", () => {
  const ln = S({ id: "l", kind: "line", pts: [[0, 0], [40, 0]] });
  let s = type(board(ln), "O", "T");
  assert.match(prompt(s.board), /through a point/);
  s = ok(pickShape(s.board, "l"), "pick");
  s = ok(pointInput(s.board, [12, 7.5], DEF, id), "through point");
  const made = s.board.sk.shapes.find((x) => x.id === s.made)!;
  assert.deepEqual(made.pts, [[0, 7.5], [40, 7.5]]);
  assert.equal(s.board.offsetD, 7.5);
  assert.match(s.msg!.text, /7\.50 mm/);
  // A point on the shape itself is refused.
  s = ok(pickShape(s.board, "l"), "pick again");
  assert.equal(pointInput(s.board, [20, 0], DEF, id).msg?.kind, "error");
});

test("O, E: the shape offset is erased; E again keeps it; a placed part is never erased", () => {
  const r = S({ id: "r", kind: "rect", pts: [[0, 0], [20, 10]] });
  let s = type(board(r), "O", "E", "2");
  assert.ok(s.board.draft?.eraseSrc && s.board.draft.dist === 2);
  s = ok(pickShape(s.board, "r"), "pick");
  s = ok(pointInput(s.board, [10, 20], DEF, id), "side");
  assert.equal(s.board.sk.shapes.length, 1);
  assert.equal(s.board.sk.shapes[0].id, s.made);
  assert.match(s.msg!.text, /erased/);
  s = type(s.board, "E");
  assert.equal(s.board.draft?.eraseSrc, undefined);
  const part = S({ id: "p", kind: "rect", pts: [[0, 0], [5, 5]], comp: { id: "uno", group: "g", role: "outline" } as SkShape["comp"] });
  const e = type(board(part), "O", "E", "1");
  assert.match(pickShape(e.board, "p").msg?.text ?? "", /placed part/);
});

test("AR, PA: copies spread evenly along a path, upright or turned with it", () => {
  const hole = S({ id: "h", kind: "circle", pts: [[0, 0], [1.5, 0]], op: "cut" });
  const path = S({ id: "p", kind: "poly", open: true, pts: [[0, 0], [30, 0], [30, 30]] });
  let s: Step = startTool({ ...board(hole, path), sel: "h" }, "array");
  s = type(s.board, "PA");
  assert.match(prompt(s.board), /Path to copy along/);
  assert.equal(arrayPathPick(s.board, "h").msg?.kind, "error", "the path cannot be a shape being copied");
  s = ok(arrayPathPick(s.board, "p"), "path");
  s = type(s.board, "5");
  const holes = s.board.sk.shapes.filter((x) => x.kind === "circle");
  assert.deepEqual(holes.map((x) => x.pts[0]), [[0, 0], [15, 0], [30, 0], [30, 15], [30, 30]]);
  assert.ok(holes.every((x) => Math.abs(x.pts[1][0] - x.pts[0][0] - 1.5) < 1e-9 && x.op === "cut"), "same size, still holes");
  assert.match(s.msg!.text, /5 along the path, 4 new shapes/);
});

test("AR path, aligned: a slot turns with the path; a placed part refuses a turn that is not 90°", () => {
  const slot = S({ id: "s", kind: "rect", pts: [[-5, -1], [5, 1]] });
  const arc = S({ id: "a", kind: "arc", pts: [[0, 0], [20, 20], [40, 0]] });
  const r = arrayPath([slot, arc], ["s"], "a", 3, true, id);
  assert.ok(!("error" in r));
  const top = r.shapes.find((x) => x.id === r.made[0])!;
  // The arc starts heading up (+Y) and runs along +X at its top: the slot there is turned -90°, so it stands upright.
  const xs = top.pts.map((p) => p[0]), ys = top.pts.map((p) => p[1]);
  near(Math.max(...ys) - Math.min(...ys), 10, "turned slot is 10 tall");
  near((Math.max(...xs) + Math.min(...xs)) / 2, 20, "centred on the arc's top x");
  near((Math.max(...ys) + Math.min(...ys)) / 2, 20, "centred on the arc's top y");
  const part = S({ id: "q", kind: "rect", pts: [[-5, -1], [5, 1]], comp: { id: "uno", group: "g", role: "outline" } as SkShape["comp"] });
  const bad = arrayPath([part, S({ id: "c", kind: "circle", pts: [[0, 20], [20, 20]] })], ["q"], "c", 6, true, id);
  assert.ok("error" in bad && /90° steps/.test(bad.error));
});
