import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { STOCK_BY_ID } from "../../src/lib/workshop/catalog";
import { toWorld } from "../../src/lib/workshop/fit";
import { parseProject } from "../../src/lib/workshop/project";
import { robotWorkshopProject } from "../../src/lib/parts3d/workshop-robot";
import { obstacleLayout, robotLayout } from "../../src/lib/parts3d/robot-layout";
import { ROBOT_KITS } from "../../src/lib/robot-kits";

// Every Robot Builder robot opens in the 3D Workshop as a CAD project: printable parts that build as
// solid, printable shapes, the bought parts at their bench positions, and chassis holes under the
// mounting holes of the parts that bolt to it.

let k: Kernel;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Kernel; });
const robots = [
  { name: "Obstacle-avoiding robot", layout: obstacleLayout() },
  ...ROBOT_KITS.map((kit) => ({ name: kit.title, layout: robotLayout(kit.parts.map((p) => p.id)) })),
];

for (const r of robots) {
  test(`${r.name}: a valid Workshop project whose printed parts are solid`, () => {
    const p = robotWorkshopProject(r.layout, r.name);
    const back = parseProject(JSON.parse(JSON.stringify(p)));
    assert.ok(back, "passes the Workshop's own validation");
    assert.equal(back!.parts.length, p.parts.length);
    assert.equal(back!.bodies.length, p.bodies.length);
    assert.equal(back!.joints.length, p.joints.length);
    assert.ok(p.parts.some((x) => x.name === "Chassis plate"));
    for (const part of p.parts) {
      const built = evaluatePart(k, part);
      assert.equal(built.watertight, true, `${part.name} is watertight`);
      assert.ok(built.volume > 100, `${part.name} has volume`);
    }
    // Every body is held by a joint (nothing floats free when the assembly moves).
    const held = new Set(p.joints.flatMap((j) => [j.parent, j.child]));
    for (const b of p.bodies) assert.ok(held.has(b.id), `${b.name} is joined to the robot`);
  });

  test(`${r.name}: chassis holes sit under the mounting holes of what bolts to it`, () => {
    const p = robotWorkshopProject(r.layout, r.name);
    const plate = p.bodies.find((b) => b.name === "Chassis plate")!;
    const platePart = p.parts.find((x) => x.name === "Chassis plate")!;
    const plateHoles = platePart.features.filter((f) => f.type === "hole").map((f) => toWorld(plate.t, f.at as [number, number, number]));
    for (const b of p.bodies) {
      if (b.kind !== "stock" || !["kit-uno", "kit-l298n", "kit-battery", "kit-caster", "kit-joystick", "kit-buck", "kit-ir", "kit-ldr"].includes(b.stockId)) continue;
      for (const h of STOCK_BY_ID[b.stockId].holes) {
        const w = toWorld(b.t, h.at);
        const nearest = Math.min(...plateHoles.map((q) => Math.hypot(q[0] - w[0], q[1] - w[1])));
        assert.ok(nearest < 0.05, `${b.name} ${h.name}: chassis hole ${nearest.toFixed(3)} mm away`);
      }
    }
  });
}
