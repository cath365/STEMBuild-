import test from "node:test";
import assert from "node:assert/strict";
import { VERSION_LIMIT, compareSummaries, decideSave, linksKey, parseAccountLinks, retryDelayMs, summarizePcbDoc, summarizeWorkshopDoc, versionsToPrune } from "../../src/lib/workshop/account-save";
import { KINDS, isKind, prepareDoc } from "../../src/lib/engineering-kinds";
import { newProject } from "../../src/lib/workshop/project";
import { blankDoc } from "../../src/lib/pcb/model";

test("a valid Workshop project is accepted and cleaned before it is stored", () => {
  const p = newProject("Robot car");
  const r = prepareDoc("workshop", JSON.stringify({ ...p, extra: "<script>" }));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.parsed.docId, p.id);
    assert.equal(r.parsed.name, "Robot car");
    assert.equal("extra" in r.parsed.doc, false, "unknown fields are dropped");
  }
});

test("invalid or oversized projects are refused with a plain message", () => {
  const bad = prepareDoc("workshop", "{not json");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.reason, "invalid");
  assert.equal(prepareDoc("workshop", JSON.stringify({ ...newProject("x"), version: 2 })).ok, false);
  const huge = prepareDoc("workshop", "x".repeat(KINDS.workshop.bytes + 1));
  assert.equal(huge.ok, false);
  if (!huge.ok) { assert.equal(huge.reason, "too-large"); assert.match(huge.message, /Save it as a file/); }
});

test("a PCB board is stored by its own id; a board without one, or a Workshop file, is refused", () => {
  const board = blankDoc("Sensor board");
  assert.match(board.id ?? "", /^board/, "new boards get an id");
  const r = prepareDoc("pcb", JSON.stringify(board));
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.parsed.docId, board.id); assert.equal(r.parsed.name, "Sensor board"); }
  const { id: _drop, ...noId } = board;
  void _drop;
  assert.equal(prepareDoc("pcb", JSON.stringify(noId)).ok, false, "PCB Studio gives every board an id before saving");
  assert.equal(prepareDoc("pcb", JSON.stringify(newProject("not a board"))).ok, false);
  assert.equal(prepareDoc("pcb", JSON.stringify({ ...board, id: "bad id!" })).ok, false, "a malformed id is not kept");
});

test("only known kinds can be saved", () => {
  assert.equal(isKind("workshop"), true);
  assert.equal(isKind("pcb"), true);
  assert.equal(isKind("studio"), false, "Maker Studio keeps its own table for now");
  assert.equal(isKind("__proto__"), false);
  assert.equal(linksKey("workshop"), "stembuild-workshop-account-v1", "the Workshop keeps its original browser key");
});

test("a save never overwrites changes it has not seen", () => {
  assert.deepEqual(decideSave(null, undefined), { action: "create" });
  assert.deepEqual(decideSave(null, 4), { action: "create" }, "a deleted account copy is created again");
  assert.deepEqual(decideSave({ revision: 3 }, 3), { action: "update", revision: 3 });
  assert.equal(decideSave({ revision: 4 }, 3).action, "conflict", "saved from another tab or device since");
  assert.equal(decideSave({ revision: 1 }, undefined).action, "conflict", "this browser was never linked to that copy");
});

test("stored account links are validated: malformed entries are dropped", () => {
  assert.deepEqual(parseAccountLinks(null), {});
  assert.deepEqual(parseAccountLinks("garbage"), {});
  assert.deepEqual(parseAccountLinks("[1,2]"), {});
  const links = parseAccountLinks(JSON.stringify({
    ws1: { id: "cabc", revision: 2 },
    ws2: { id: "cdef", revision: 0 },
    "bad id!": { id: "c1", revision: 1 },
    ws3: { id: "c2", revision: 1.5 },
    ws4: "nope",
  }));
  assert.deepEqual(links, { ws1: { id: "cabc", revision: 2 } });
});

test("version history keeps only the newest versions", () => {
  const at = (m: number) => new Date(Date.UTC(2026, 11, 11, 10, m));
  const vs = Array.from({ length: VERSION_LIMIT + 3 }, (_, i) => ({ id: `v${i}`, createdAt: at(i) }));
  // Shuffled input: the oldest three (v0, v1, v2) go, whatever the order.
  assert.deepEqual(versionsToPrune([...vs].reverse()).sort(), ["v0", "v1", "v2"]);
  assert.deepEqual(versionsToPrune(vs.slice(0, 5)), [], "under the limit nothing is deleted");
  assert.deepEqual(versionsToPrune(vs.slice(0, 3), 1).sort(), ["v0", "v1"]);
});

test("a version is summarised and compared with the open project in plain words", () => {
  const now = summarizeWorkshopDoc(newProject("Robot car"));
  assert.deepEqual(now, { name: "Robot car", counts: [["designed parts", 0], ["parts in the assembly", 0], ["joints", 0], ["recorded prints", 0]] });
  assert.deepEqual(compareSummaries(now, now), ["same contents as now (details may differ)"]);
  const older = summarizeWorkshopDoc({ ...newProject("Car v1"), bodies: [1, 2, 3] });
  const current = summarizeWorkshopDoc({ ...newProject("Robot car"), bodies: [1] });
  assert.deepEqual(compareSummaries(older, current), ["named “Car v1” (now “Robot car”)", "2 more parts in the assembly"]);
  assert.deepEqual(summarizeWorkshopDoc(null).name, "Untitled", "a damaged version still lists");

  const board = blankDoc("B");
  const routed = summarizePcbDoc({ ...board, tracks: [1, 2, 3, 4], vias: [1] });
  assert.deepEqual(compareSummaries(summarizePcbDoc(board), routed), ["4 fewer tracks", "1 fewer vias"]);
});

test("offline changes stay marked as pending in storage until they reach the account", () => {
  const links = parseAccountLinks(JSON.stringify({
    ws1: { id: "c1", revision: 3, pending: true },
    ws2: { id: "c2", revision: 1, pending: "yes" },
    ws3: { id: "c3", revision: 2 },
  }));
  assert.deepEqual(links.ws1, { id: "c1", revision: 3, pending: true }, "a reload still knows ws1 has unsent changes");
  assert.deepEqual(links.ws2, { id: "c2", revision: 1 }, "only a real true counts");
  assert.equal("pending" in links.ws3, false);
});

test("a save that cannot reach the server is retried with growing waits, at most once a minute", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(retryDelayMs), [5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
  assert.equal(retryDelayMs(0), 5_000);
});
