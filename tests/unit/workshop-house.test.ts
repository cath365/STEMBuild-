import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { houseProject } from "../../src/lib/workshop/sample-house";
import { parseProject } from "../../src/lib/workshop/project";

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });

test("the ready-made house survives saving and every part is one printable solid", () => {
  const p = parseProject(JSON.stringify(houseProject()))!;
  assert.ok(p, "passes the project validator");
  assert.equal(p.bodies.length, 10);
  assert.equal(p.joints.length, 9, "everything is glued to the floor");
  for (const def of p.parts) {
    const r = evaluatePart(k, def);
    assert.equal(r.watertight, true, def.name);
  }
});
