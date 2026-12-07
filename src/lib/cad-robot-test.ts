// Lets the CAD robot template be tested: the seven template parts are the same robot as the Robot
// Builder's obstacle avoider, so its wiring is checked with the same rules and it runs in the same arena.
import { requiredRobotNets, terminalLabel, validateRobotCircuit, type RobotWire } from "./robot-circuit";
import { cadNames, parseAssembly, type CADAssembly } from "./robot-cad";

// CAD template slot → Robot Builder mount index (both describe the same seven parts).
const CAD_TO_MOUNT = [1, 0, 4, 6, 5, 3, 2];
const MOUNT_TO_CAD = CAD_TO_MOUNT.reduce<number[]>((acc, mount, cad) => { acc[mount] = cad; return acc; }, []);
const MOUNT_TOLERANCE_CM = 1;

export function isRobotAssembly(a: CADAssembly) {
  return a.version === 1;
}

const label = (text: string) => text.replace(/(\d):([^\s,.]+)/g, (_, i, pin) => terminalLabel(`${i}:${pin}`));

/** Checks the CAD robot: every part shown and on its mount, and the same wiring the Robot Builder requires. */
export function checkCADRobot(a: CADAssembly) {
  const fail = (message: string, missing = 0) => ({ ready: false, message, missing });
  const template = a.parts.slice(0, 7);
  const hidden = template.map((p, i) => (p.visible ? null : cadNames[i])).filter(Boolean);
  if (hidden.length) return fail(`Show the hidden parts first: ${hidden.join(", ")}.`);
  const off = template.map((p, i) => (p.offset.some((v) => Math.abs(v) > MOUNT_TOLERANCE_CM) || p.rotation.some((v) => v % 360 !== 0) ? cadNames[i] : null)).filter(Boolean);
  if (off.length) return fail(`Not on its mounting point: ${off.join(", ")}. Select it and press "Snap to reference mount".`);
  const wires: RobotWire[] = (a.wires ?? []).filter((w) => w.from < 7 && w.to < 7).map((w) => ({ from: `${CAD_TO_MOUNT[w.from]}:${w.fromPin}`, to: `${CAD_TO_MOUNT[w.to]}:${w.toPin}` }));
  const result = validateRobotCircuit(wires);
  if (result.errors.length) return fail(label(result.errors[0]));
  if (result.missing.length) {
    const [x, y] = result.missing[0];
    return fail(`${result.missing.length} of ${requiredRobotNets.length} connections still to make. Next: ${terminalLabel(x)} → ${terminalLabel(y)}.`, result.missing.length);
  }
  const extras = (a.wires ?? []).some((w) => w.from >= 7 || w.to >= 7) ? " Wires to extra library parts are not part of this test." : "";
  return { ready: true, message: `Robot assembled and wired correctly. Ready to test in the arena.${extras}`, missing: 0 };
}

/** Adds every missing robot connection (the CAD equivalent of "Wire it for me"). */
export function wireCADRobot(a: CADAssembly): CADAssembly {
  const existing = (a.wires ?? []).filter((w) => w.from < 7 && w.to < 7).map((w) => ({ from: `${CAD_TO_MOUNT[w.from]}:${w.fromPin}`, to: `${CAD_TO_MOUNT[w.to]}:${w.toPin}` }));
  const missing = validateRobotCircuit(existing).missing;
  const added = missing.map(([x, y]) => {
    const [mx, px] = x.split(":"), [my, py] = y.split(":");
    return { from: MOUNT_TO_CAD[Number(mx)], fromPin: px, to: MOUNT_TO_CAD[Number(my)], toPin: py, color: /GND|−/.test(px + py) ? "#1f2937" : /5V|VCC|VS|\+/.test(px + py) ? "#d93025" : "#297aad" };
  });
  return parseAssembly({ ...a, wires: [...(a.wires ?? []), ...added] });
}
