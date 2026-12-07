// The real obstacle-avoiding robot (same parts and fasteners as the assembly bench) for the arena
// and the CAD robot template. Those scenes work in centimetres with the robot's front towards +Z,
// so each part group is scaled and turned to match; groups come back in the old model's order:
// chassis, Uno, driver, battery, sensor, wheels, motors.

import * as THREE from "three";
import { buildRobot } from "./assembly";
import { obstacleLayout } from "./robot-layout";

export function createRealRobot(car: THREE.Object3D): THREE.Group[] {
  const robot = buildRobot(obstacleLayout());
  const wrap = (fill: (inner: THREE.Group) => void) => {
    const outer = new THREE.Group();
    const inner = new THREE.Group(); inner.scale.setScalar(0.1); inner.rotation.y = Math.PI;
    outer.add(inner); fill(inner); car.add(outer);
    return outer;
  };
  const item = (id: string) => wrap((inner) => {
    const b = robot.items.find((x) => x.item.id === id);
    if (!b) return;
    b.objects.forEach((o) => inner.add(o));
    b.fasteners.forEach((f) => { if (f.kind !== "wheel") inner.add(f.object); });
  });
  const chassis = wrap((inner) => { if (robot.plate) inner.add(robot.plate.group); });
  return [chassis, item("uno"), item("driver"), item("battery"), item("sonar"), item("wheels"), item("motors")];
}
