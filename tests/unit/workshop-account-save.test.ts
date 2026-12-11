import test from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT_LIMITS, decideSave, parseAccountLinks, prepareWorkshopSave } from "../../src/lib/workshop/account-save";
import { newProject } from "../../src/lib/workshop/project";

test("a valid Workshop project is accepted and cleaned before it is stored", () => {
  const p = newProject("Robot car");
  const r = prepareWorkshopSave(JSON.stringify({ ...p, extra: "<script>" }));
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.project.id, p.id);
    assert.equal(r.project.name, "Robot car");
    assert.equal("extra" in r.project, false, "unknown fields are dropped");
  }
});

test("invalid or oversized projects are refused with a plain message", () => {
  const bad = prepareWorkshopSave("{not json");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.reason, "invalid");
  const wrongVersion = prepareWorkshopSave(JSON.stringify({ ...newProject("x"), version: 2 }));
  assert.equal(wrongVersion.ok, false);
  const huge = prepareWorkshopSave("x".repeat(ACCOUNT_LIMITS.bytes + 1));
  assert.equal(huge.ok, false);
  if (!huge.ok) { assert.equal(huge.reason, "too-large"); assert.match(huge.message, /Save it as a file/); }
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
