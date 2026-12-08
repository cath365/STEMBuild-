import { test } from "node:test";
import assert from "node:assert/strict";
import { changedPath, emptyHistory, GROUP_MS, groupKey, HISTORY_LIMIT, record, redo, undo, type History } from "../../src/lib/workshop/history";
import { textInput, type Board, type Defaults } from "../../src/lib/workshop/sketch-commands";

/** A tiny editor on top of the history, like the Workshop's: `state` is what the user sees. */
function editor<T>(start: T) {
  let h: History<T> = emptyHistory<T>(), state = start, clock = 0;
  return {
    get state() { return state; }, get h() { return h; },
    wait(ms: number) { clock += ms; },
    change(next: T, group?: string) { h = record(h, state, group, clock); state = next; clock += 10; },
    undo() { const r = undo(h, state); if (!r) return false; h = r.history; state = r.restore; return true; },
    redo() { const r = redo(h, state); if (!r) return false; h = r.history; state = r.restore; return true; },
  };
}

test("one command = one undo step; redo walks forward again; a new command clears redo", () => {
  const e = editor("a");
  e.change("b"); e.change("c"); e.change("d");
  assert.ok(e.undo()); assert.equal(e.state, "c");
  assert.ok(e.undo()); assert.equal(e.state, "b");
  assert.ok(e.redo()); assert.equal(e.state, "c");
  assert.ok(e.redo()); assert.equal(e.state, "d");
  assert.equal(e.redo(), false, "nothing more to redo");
  e.undo(); e.undo(); e.undo();
  assert.equal(e.state, "a");
  assert.equal(e.undo(), false, "nothing more to undo");
  e.redo(); e.change("x");
  assert.equal(e.redo(), false, "a new command after undo drops the undone steps");
  e.undo(); assert.equal(e.state, "b");
});

test("typing into one field is one step; another field, or a pause, starts a new one", () => {
  const e = editor({ h: 10, z: 0 });
  e.change({ h: 1, z: 0 }, "h"); e.change({ h: 12, z: 0 }, "h"); e.change({ h: 120, z: 0 }, "h");
  e.change({ h: 120, z: 5 }, "z");
  e.wait(GROUP_MS + 1);
  e.change({ h: 120, z: 50 }, "z");
  e.undo(); assert.deepEqual(e.state, { h: 120, z: 5 }, "the pause made a new step");
  e.undo(); assert.deepEqual(e.state, { h: 120, z: 0 });
  e.undo(); assert.deepEqual(e.state, { h: 10, z: 0 }, "typing 120 comes off in one go");
  e.redo(); assert.deepEqual(e.state, { h: 120, z: 0 });
  // Undo between two keystrokes in the same field: the next keystroke is a new step, not merged into nothing.
  e.change({ h: 121, z: 0 }, "h"); e.undo(); e.change({ h: 122, z: 0 }, "h");
  e.undo(); assert.deepEqual(e.state, { h: 120, z: 0 });
});

test("the history keeps the last 100 steps", () => {
  const e = editor(0);
  for (let i = 1; i <= HISTORY_LIMIT + 20; i++) e.change(i);
  assert.equal(e.h.past.length, HISTORY_LIMIT);
  while (e.undo());
  assert.equal(e.state, 20);
});

test("one step holds the project and the unsaved part together", () => {
  type Snap = { raw: string; edit: { name: string; h: number } | null };
  const e = editor<Snap>({ raw: "p0", edit: null });
  e.change({ raw: "p0", edit: { name: "Plate", h: 3 } });              // open a part to design
  e.change({ raw: "p0", edit: { name: "Plate", h: 5 } }, "part:h");    // change it, not saved
  e.change({ raw: "p1", edit: { name: "Plate", h: 5 } });              // save: the project changes
  e.undo(); assert.deepEqual(e.state, { raw: "p0", edit: { name: "Plate", h: 5 } }, "save undone, the edit kept");
  e.undo(); assert.deepEqual(e.state, { raw: "p0", edit: { name: "Plate", h: 3 } }, "the unsaved edit undone");
  e.redo(); e.redo(); assert.deepEqual(e.state, { raw: "p1", edit: { name: "Plate", h: 5 } });
});

test("changed paths name the field that changed, and group keys stop at the thing changed", () => {
  const a = { name: "P", features: [{ id: "f", d: 3, at: [0, 0, 0] }], bodies: [{ t: { pos: [0, 0, 0] } }] };
  assert.equal(changedPath(a, structuredClone(a)), "");
  assert.equal(changedPath(a, { ...a, name: "Q" }), "name");
  assert.equal(changedPath(a, { ...a, features: [{ ...a.features[0], d: 4 }] }), "features.0.d");
  assert.equal(changedPath(a, { ...a, features: [...a.features, { id: "g", d: 1, at: [0, 0, 0] }] }), "features");
  assert.equal(groupKey(changedPath(a, { ...a, features: [{ ...a.features[0], at: [1, 0, 0] }] })), "features.0.at");
  assert.equal(groupKey(changedPath(a, { ...a, bodies: [{ t: { pos: [0, 2, 0] } }] })), "bodies.0.t");
  assert.equal(changedPath(null, {}), ".");
});

test("drawing board: REDO is a command (case-blind), not while a shape is half drawn", () => {
  const def: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
  let id = 0; const newId = () => `s${++id}`;
  const b: Board = { sk: { shapes: [], grid: 5 }, tool: "select", draft: null };
  assert.equal(textInput(b, "redo", null, def, newId).redo, true);
  assert.equal(textInput(b, "REDO", null, def, newId).board, b, "the board itself is not touched");
  const drawing = textInput(textInput(b, "REC", null, def, newId).board, "0,0", null, def, newId).board;
  const s = textInput(drawing, "REDO", null, def, newId);
  assert.equal(s.redo, undefined);
  assert.equal(s.board, drawing);
  assert.equal(s.msg?.kind, "error");
});
