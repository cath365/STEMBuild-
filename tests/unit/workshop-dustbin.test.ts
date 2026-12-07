import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { toWorld } from "../../src/lib/workshop/fit";
import { interference, sweepJoint, type InterferenceKernel, type SolidSpec } from "../../src/lib/workshop/interference";
import { snapTo } from "../../src/lib/workshop/kinematics";
import { newProject } from "../../src/lib/workshop/project";

let k: Kernel & InterferenceKernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as typeof k; });
const tpl = (id: string): PartDef => ({ ...PART_TEMPLATES.find((t) => t.id === id)!.make(), id });

test("dustbin: the lid snapped on the body's hinge rests on the rim, touches nothing, opens 90° freely and stops just past vertical", () => {
  const body = tpl("bin-body"), lid = tpl("bin-lid");
  const rb = evaluatePart(k, body), rl = evaluatePart(k, lid);
  assert.ok(rb.watertight && rl.watertight);
  const hingeB = rb.mounts.find((m) => m.kind === "hinge")!, hingeL = rl.mounts.find((m) => m.kind === "hinge")!;
  // Snap the lid's hinge axis onto the body's.
  const lidT = snapTo({ pos: [0, 0, 0], rot: [0, 0, 0] }, hingeL.at, toWorld({ pos: [0, 0, 0], rot: [0, 0, 0] }, hingeB.at));
  assert.deepEqual(lidT.pos, [-2, -2, 140], "the lid sits on the rim, overhanging 2 mm at the sides and front");
  const p = newProject("Dustbin");
  p.parts.push(body, lid);
  p.bodies.push({ id: "B", kind: "custom", partId: "bin-body", name: "Dustbin body", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#4f8fd6" }, { id: "L", kind: "custom", partId: "bin-lid", name: "Dustbin lid", t: lidT, colour: "#ff7a1a" });
  const specs: SolidSpec[] = [{ id: "B", name: "Dustbin body", mesh: rb.mesh }, { id: "L", name: "Dustbin lid", mesh: rl.mesh }];
  assert.deepEqual(interference(k, p, specs), [], "closed: nothing overlaps");
  // Hinge about the body's pin (in the body's coordinates); opening is negative (the front lifts).
  p.joints.push({ id: "hinge", type: "revolute", name: "Lid hinge", parent: "B", child: "L", origin: hingeB.at, axis: "x", min: -90, max: 0, value: 0 });
  const sweep = sweepJoint(k, p, specs, "hinge", { steps: 36 });
  assert.deepEqual(sweep.blocked, [], JSON.stringify(sweep.blocked.slice(0, 3)));
  // Just past vertical the lid comes to rest against the hinge block: a natural stop.
  p.joints[0] = { ...p.joints[0], min: -100, max: -95 };
  assert.ok(sweepJoint(k, p, specs, "hinge", { steps: 2 }).blocked.every((b) => b.with === "B"));
  assert.ok(sweepJoint(k, p, specs, "hinge", { steps: 2 }).blocked.length > 0);
  // Turning it the wrong way (closing further) drives it into the body: the check finds that too.
  p.joints[0] = { ...p.joints[0], min: 0, max: 20 };
  assert.ok(sweepJoint(k, p, specs, "hinge", { steps: 10 }).blocked.length > 0);
});
