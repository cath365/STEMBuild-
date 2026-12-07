import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildRobot } from "../../src/lib/parts3d/assembly";
import { obstacleLayout, OBSTACLE_IDS, PLATE, PLATE_Y, robotLayout, TOP } from "../../src/lib/parts3d/robot-layout";
import { ROBOT_KITS } from "../../src/lib/robot-kits";
import { robotMounts } from "../../src/lib/robot-circuit";

// The real-assembly bench builds every robot from true-size parts. These checks are what a
// builder would find with the real kit: holes line up, nothing is in the way of anything else,
// the wheels go onto the shafts, and every pin the wiring needs exists.

const robots = [
  ...ROBOT_KITS.filter((k) => k.parts.some((p) => p.id === "chassis")).map((k) => ({ name: k.title, layout: robotLayout(k.parts.map((p) => p.id)), kit: k })),
  { name: "Obstacle-avoiding robot", layout: obstacleLayout(), kit: null },
];

for (const r of robots) {
  test(`${r.name}: every standoff and screw lands on a drilled hole, inside the plate`, () => {
    const built = buildRobot(r.layout);
    assert.ok(built.holes.length >= 8, "plate has holes");
    for (const h of built.holes) {
      assert.ok(Math.abs(h.x) < PLATE.width / 2 - 3 && Math.abs(h.z) < PLATE.length / 2 - 3, `hole (${h.x}, ${h.z}) is inside the plate`);
      for (const o of built.holes) if (o !== h) assert.ok(Math.hypot(o.x - h.x, o.z - h.z) > 5, `holes (${h.x}, ${h.z}) and (${o.x}, ${o.z}) are not on top of each other`);
    }
    for (const b of built.items) for (const f of b.fasteners) {
      if (f.kind !== "standoff" && !(f.kind === "screw" && Math.abs(f.axis[1]) === 1)) continue;
      const near = built.holes.some((h) => Math.hypot(h.x - f.at[0], h.z - f.at[2]) < 0.01);
      assert.ok(near, `${b.item.name}: ${f.kind} at (${f.at.map((v) => v.toFixed(1))}) has a hole`);
    }
  });

  test(`${r.name}: parts do not collide and sit on the correct side of the plate`, () => {
    const built = buildRobot(r.layout);
    const boxes = built.items.flatMap((b) => b.objects.map((o, i) => ({ item: b.item, model: b.item.models[i], box: new THREE.Box3().setFromObject(o) })));
    // Joined parts may touch: wheels on motor shafts, and the arm joints bolted to each other.
    const allowed = (a: string, b: string) => a === b || (/wheels/.test(a + b) && /motor/.test(a + b)) || (/^servo/.test(a) && /^servo/.test(b));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (allowed(A.item.id, B.item.id)) continue;
      const a = A.box.clone().expandByScalar(-0.8), b = B.box.clone().expandByScalar(-0.8);
      assert.ok(!a.intersectsBox(b), `${A.item.name} (${A.model.kind}) and ${B.item.name} (${B.model.kind}) overlap`);
    }
    for (const { item, model, box } of boxes) {
      if (model.kind === "wheel") {
        // Wheels run beside the plate, not under it: the tyre must clear the plate's edge.
        assert.ok(Math.min(Math.abs(box.min.x), Math.abs(box.max.x)) > PLATE.width / 2 + 1, `${model.label} clears the plate edge`);
      } else if (item.through) {
        // Hangs through its cut-out: checked by the plate cut-out itself.
      } else if (item.side === "top") assert.ok(box.min.y >= TOP - 0.01, `${item.name} (${model.kind}) is above the plate: ${box.min.y}`);
      else if (model.kind !== "bracket") assert.ok(box.max.y <= PLATE_Y + 0.01, `${item.name} (${model.kind}) is below the plate: ${box.max.y}`);
      assert.ok(box.min.y >= -0.01, `${item.name} does not go through the floor`);
    }
  });

  test(`${r.name}: wheels go onto the motor shafts`, () => {
    const built = buildRobot(r.layout);
    const wheels = built.items.find((b) => b.item.id === "wheels");
    if (!wheels) return;   // the robot arm has no wheels
    const motors = built.items.filter((b) => b.item.models.some((m) => m.kind === "motor"));
    wheels.item.models.forEach((m, i) => {
      if (m.kind !== "wheel") return;
      const bore = wheels.models[i].anchors.find((a) => a.name === "bore")!;
      const at = new THREE.Vector3(...bore.at).applyMatrix4(wheels.objects[i].matrix);
      const shafts = motors.flatMap((mb) => mb.item.models.map((mm, k) => ({ mm, k, mb })).filter((x) => x.mm.kind === "motor")
        .flatMap(({ k, mb }) => mb.models[k].anchors.filter((a) => a.kind === "shaft").map((a) => new THREE.Vector3(...a.at).applyMatrix4(mb.objects[k].matrix))));
      const shaft = shafts.sort((p, q) => p.distanceTo(at) - q.distanceTo(at))[0];
      assert.ok(Math.abs(shaft.y - at.y) < 0.01 && Math.abs(shaft.z - at.z) < 0.01, `${m.label} is on the shaft axis`);
      const into = Math.abs(shaft.x) - Math.abs(at.x);
      assert.ok(into >= 4 && into <= 9, `${m.label}: shaft goes ${into.toFixed(1)} mm into the hub`);
    });
  });

  test(`${r.name}: every pin the wiring uses is a real connector`, () => {
    const built = buildRobot(r.layout);
    const byId = new Map(built.items.map((b) => [b.item.id, b]));
    const parts = r.kit ? r.kit.parts.map((p) => ({ id: p.id, pins: p.pins })) : robotMounts.map((m) => ({ id: OBSTACLE_IDS[m.name], pins: m.pins }));
    for (const p of parts) for (const pin of p.pins) {
      const c = byId.get(p.id)?.pins[pin];
      assert.ok(c, `${p.id}:${pin} has a connector`);
      assert.ok(c!.at.every(Number.isFinite));
    }
  });
}
