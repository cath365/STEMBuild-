import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { MIN_WALL, placedGroups, plateAround } from "../../src/lib/workshop/plate";
import { applySketch, circlePoly, polyArea, type Sketch, type SkShape } from "../../src/lib/workshop/sketch";
import { cancel, platePick, prompt, startTool, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

let n = 0;
const newId = () => `p${++n}`;
const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const part = (sk: Sketch): PartDef => applySketch({ id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk);
const empty = (): Board => ({ sk: { shapes: [], grid: 5 }, tool: "select", draft: null });
/** Types each entry and Enter ("" is Enter on its own), checking no step is an error. */
const type = (b: Board, ...texts: string[]): Step => {
  let s: Step = { board: b };
  for (const t of texts) { s = textInput(s.board, t, null, DEF, newId); assert.notEqual(s.msg?.kind, "error", `${t}: ${s.msg?.text}`); }
  return s;
};
/** A board with an Arduino Uno placed with its lower-left corner at 0,0 (and a DHT22 at 100,0 when asked). */
const withParts = (dht = false): Board => cancel(type(empty(), "I", "UNO", "0,0", ...(dht ? ["DHT22", "100,0"] : [])).board).board;
// The Uno's M3 clearance holes (Ø3.4) sit 2.54 mm from the board's edges: 0.84 mm of board beside them.
const UNO_L = 68.58, UNO_W = 53.34, HOLE_R = 1.7, EDGE_GAP = 2.54 - HOLE_R;
const plateOf = (b: Board) => b.sk.shapes.find((s) => s.name === "Plate")!;

test("plateAround: the boards' outlines plus the margin, solid, with the board height", () => {
  const b = withParts();
  const r = plateAround(b.sk.shapes, [], 5, 3, newId);
  assert.ok("shape" in r);
  assert.deepEqual(r.shape.pts, [[-5, -5], [UNO_L + 5, UNO_W + 5]]);
  assert.equal(r.shape.kind, "rect"); assert.equal(r.shape.op, "add"); assert.equal(r.shape.h, 3);
  assert.equal(r.warn, undefined);
});

test("plateAround: a hole nearer the edge than the minimum wall is reported with the margin that fixes it", () => {
  const b = withParts();
  const zero = plateAround(b.sk.shapes, [], 0, 3, newId);
  assert.ok("shape" in zero && zero.warn, "margin 0 leaves 0.84 mm beside the holes");
  assert.match(zero.warn!, /0\.84 mm from the plate edge/);
  assert.equal(zero.needed, Math.ceil((MIN_WALL - EDGE_GAP) * 10) / 10);
  const fixed = plateAround(b.sk.shapes, [], zero.needed!, 3, newId);
  assert.ok("shape" in fixed && !fixed.warn, "the margin it gives is enough");
});

test("plateAround: all parts, or only the ones picked; nothing placed or a bad margin is an error", () => {
  const b = withParts(true);
  const groups = placedGroups(b.sk.shapes);
  assert.equal(groups.length, 2);
  const all = plateAround(b.sk.shapes, [], 2, 3, newId), uno = plateAround(b.sk.shapes, [groups[0]], 2, 3, newId);
  assert.ok("shape" in all && "shape" in uno);
  assert.deepEqual(all.shape.pts, [[-2, -2], [100 + 15.1 + 2, UNO_W + 2]]);
  assert.deepEqual(uno.shape.pts, [[-2, -2], [UNO_L + 2, UNO_W + 2]]);
  assert.ok("error" in plateAround([], [], 5, 3, newId));
  assert.ok("error" in plateAround(b.sk.shapes, [], -1, 3, newId));
  assert.ok("error" in plateAround(b.sk.shapes, [], Number.NaN, 3, newId));
  assert.ok("error" in plateAround(b.sk.shapes, ["gone"], 5, 3, newId));
});

test("PLATE, Enter, Enter: a 5 mm plate under every part, one step; the Uno's four holes go through", () => {
  const b = withParts();
  const before = b.sk.shapes.length;
  const s = type(b, "PLATE", "", "");
  assert.equal(s.board.sk.shapes.length, before + 1, "one shape added");
  assert.equal(s.board.tool, "select"); assert.equal(s.board.draft, null);
  assert.equal(s.board.plateM, 5); assert.equal(s.board.last, "plate");
  assert.equal(s.made, plateOf(s.board).id);
  assert.equal(s.msg?.kind, "info"); assert.match(s.msg!.text, /78\.58 × 63\.34 mm/);
  const r = evaluatePart(k, part(s.board.sk));
  assert.equal(r.genus, 4, "four holes right through");
  const hole = Math.abs(polyArea(circlePoly([0, 0], HOLE_R, true)));
  const want = ((UNO_L + 10) * (UNO_W + 10) - 4 * hole) * 3;
  near(r.volume, want, 0.5, "volume");
  const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
  near(size[0], UNO_L + 10, 1e-4, "length"); near(size[1], UNO_W + 10, 1e-4, "width"); near(size[2], 3, 1e-4, "thickness");
});

test("PLATE: a typed margin; picking parts (a second click leaves one out); the margin is offered again", () => {
  const b = withParts(true);
  const [uno, dht] = placedGroups(b.sk.shapes);
  let s = type(b, "PLATE", "3");
  assert.equal(s.board.draft?.dist, 3);
  const unoShape = s.board.sk.shapes.find((x) => x.comp?.group === uno && x.comp.role === "hole")!;
  const dhtShape = s.board.sk.shapes.find((x) => x.comp?.group === dht)!;
  s = platePick(s.board, unoShape.id); s = platePick(s.board, dhtShape.id); s = platePick(s.board, dhtShape.id);
  assert.deepEqual(s.board.draft?.parts, [uno]);
  assert.match(prompt(s.board), /1 of 2 parts picked/);
  s = type(s.board, "");
  assert.deepEqual(plateOf(s.board).pts, [[-3, -3], [UNO_L + 3, UNO_W + 3]]);
  // Next time Enter keeps 3 mm.
  const again = type(s.board, "PLATE", "");
  assert.equal(again.board.draft?.dist, 3);
});

test("PLATE: mistakes change nothing; Esc ends it; too small a margin still makes the plate but warns", () => {
  const b = withParts();
  const s = type(b, "PLATE");
  for (const bad of ["-2", "abc", "5,5"]) {
    const e = textInput(s.board, bad, null, DEF, newId);
    assert.equal(e.msg?.kind, "error", bad); assert.equal(e.board, s.board, `${bad} leaves the board as it was`);
  }
  const m = type(s.board, "4");
  const notPart = platePick(m.board, undefined);
  assert.equal(notPart.msg?.kind, "error"); assert.equal(notPart.board, m.board);
  const esc = cancel(m.board);
  assert.equal(esc.board.sk, b.sk); assert.equal(esc.board.tool, "select");
  const thin = textInput(type(b, "PLATE", "0").board, "", null, DEF, newId);
  assert.equal(thin.msg?.kind, "warn"); assert.match(thin.msg!.text, /minimum wall/);
  assert.ok(plateOf(thin.board));
  // No parts on the drawing: Enter explains and changes nothing.
  const none = type(empty(), "PLATE", "");
  const e = textInput(none.board, "", null, DEF, newId);
  assert.equal(e.msg?.kind, "error"); assert.equal(e.board, none.board);
});

test("PLATE does not block undo and redo while choosing (nothing is half drawn)", () => {
  const s = startTool(withParts(), "plate");
  const u = textInput(s.board, "U", null, DEF, newId);
  assert.equal(u.undo, true);
  const shapes: SkShape[] = s.board.sk.shapes;
  assert.ok(shapes.length > 0);
});
