import { test } from "node:test";
import assert from "node:assert/strict";
import { houseProject } from "../../src/lib/workshop/sample-house";
import { findWorkshopTask } from "../../src/lib/workshop/tasks";
import { newProject } from "../../src/lib/workshop/project";

const house = findWorkshopTask("build-house")!;
test("a house built like the ready-made one passes; opening the ready-made one does not", () => {
  const p = houseProject();
  assert.deepEqual(house.check(p).filter((c) => !c.ok).map((c) => c.label), ["You built it yourself (not the ready-made house)"]);
  assert.ok(house.check({ ...p, revisions: [{ at: 1, note: "Created" }] }).every((c) => c.ok));
});
test("an empty project, or walls not fitted, does not pass", () => {
  assert.ok(house.check(newProject("x")).filter((c) => !c.label.startsWith("You built")).every((c) => !c.ok));
  const p = houseProject();
  const loose = { ...p, joints: p.joints.filter((j) => !j.name.startsWith("Left wall")) };
  const r = house.check(loose);
  assert.equal(r.find((c) => c.label.startsWith("Every wall"))!.ok, false);
  assert.match(r.find((c) => c.label.startsWith("Every wall"))!.label, /3 of 4/);
});
test("design-and-print needs a finished print", () => {
  const t = findWorkshopTask("design-print")!;
  const p = houseProject();
  assert.deepEqual(t.check(p).map((c) => c.ok), [true, false]);
});

import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { arrayPolar } from "../../src/lib/workshop/copies";
import { groupBodies } from "../../src/lib/workshop/groups";
import { DRAWING_NOTE } from "../../src/lib/workshop/tasks";
import type { WorkshopProject } from "../../src/lib/workshop/project";

function pavilion(n: number) {
  const slab = { ...PART_TEMPLATES.find((t) => t.id === "bld-floor")!.make(), id: "pf" };
  const col = { ...PART_TEMPLATES.find((t) => t.id === "bld-column")!.make(), id: "pc" };
  let p: WorkshopProject = { ...newProject("pav"), parts: [slab, col], bodies: [
    { id: "f", kind: "custom", partId: "pf", name: "Slab", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#999999" },
    { id: "c", kind: "custom", partId: "pc", name: "Column", t: { pos: [140, 75, 3], rot: [0, 0, 0] }, colour: "#999999" },
  ] };
  p = arrayPolar(p, "c", n, [100, 75])!;
  return groupBodies(p, ["f", ...p.bodies.filter((b) => b.kind === "custom" && b.partId === "pc").map((b) => b.id)]).project;
}
test("column ring: six evenly spaced, glued columns pass; five do not", () => {
  const t = findWorkshopTask("column-ring")!;
  assert.ok(t.check(pavilion(6)).every((c) => c.ok), JSON.stringify(t.check(pavilion(6))));
  assert.equal(t.check(pavilion(5)).find((c) => c.label.startsWith("At least six"))!.ok, false);
  const uneven = pavilion(6); uneven.bodies[3].t.pos = [uneven.bodies[3].t.pos[0] + 8, uneven.bodies[3].t.pos[1], 3];
  assert.equal(t.check(uneven).find((c) => c.label.startsWith("The columns stand"))!.ok, false);
});
test("hinge: needs a revolute joint with its range changed", () => {
  const t = findWorkshopTask("hinge")!;
  const base = { ...newProject("h"), bodies: pavilion(6).bodies.slice(0, 2) };
  const j = { id: "j", type: "revolute" as const, name: "h", parent: base.bodies[0].id, child: base.bodies[1].id, origin: [0, 0, 0] as [number, number, number], axis: "x" as const, min: -90, max: 90, value: 0 };
  assert.deepEqual(t.check({ ...base, joints: [j] }).map((c) => c.ok), [true, true, false]);
  assert.ok(t.check({ ...base, joints: [{ ...j, min: 0, max: 120 }] }).every((c) => c.ok));
});
test("drawing: passes once a drawing note is in the project", () => {
  const t = findWorkshopTask("drawing")!;
  const p = pavilion(6);
  assert.equal(t.check(p)[1].ok, false);
  assert.ok(t.check({ ...p, revisions: [...p.revisions, { at: 1, note: `${DRAWING_NOTE} Column` }] }).every((c) => c.ok));
});
