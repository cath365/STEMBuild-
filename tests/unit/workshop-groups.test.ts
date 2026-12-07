import { test } from "node:test";
import assert from "node:assert/strict";
import { groupBodies, ungroupBodies } from "../../src/lib/workshop/groups";
import { newProject, type Body, type WorkshopProject } from "../../src/lib/workshop/project";
import { measure } from "../../src/components/workshop/measure-tool";

const body = (id: string): Body => ({ id, kind: "custom", partId: "p", name: id.toUpperCase(), t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#4f8fd6" });
const proj = (): WorkshopProject => ({ ...newProject("g"), bodies: ["a", "b", "c"].map(body) });

test("grouping glues the others to the first ticked part; ungrouping removes only that glue", () => {
  const g = groupBodies(proj(), ["a", "b", "c"]);
  assert.deepEqual(g.grouped, ["B", "C"]);
  assert.deepEqual(g.project.joints.map((j) => [j.parent, j.child, j.type]), [["a", "b", "fixed"], ["a", "c", "fixed"]]);
  const u = ungroupBodies(g.project, ["a", "b"]);
  assert.equal(u.removed, 1);
  assert.deepEqual(u.project.joints.map((j) => j.child), ["c"]);
});

test("a part already on a joint keeps it, and no loop is made", () => {
  const g1 = groupBodies(proj(), ["a", "b"]).project;            // b hangs from a
  const g2 = groupBodies(g1, ["b", "a"]);                        // a cannot hang from b (loop)
  assert.deepEqual(g2.skipped, ["A"]);
  assert.equal(g2.project.joints.length, 1);
  const g3 = groupBodies(g1, ["c", "b"]);                        // b already has a parent
  assert.deepEqual(g3.skipped, ["B"]);
});

test("nothing happens with fewer than two parts", () => {
  assert.deepEqual(groupBodies(proj(), ["a"]).grouped, []);
});

test("measure: straight distance and distance along each axis", () => {
  const m = measure([0, 0, 0], [30, 40, -12]);
  assert.equal(m.dist, 51.4);
  assert.deepEqual([m.dx, m.dy, m.dz], [30, 40, 12]);
});
