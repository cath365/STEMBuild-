// Passes the test arena's motion to the 3D bench, so the robot a learner assembled drives (or the
// arm moves) exactly as the arena simulation or their compiled sketch makes it, without re-rendering
// the page on every frame.

/** Arena coordinates are centimetres with heading 0 facing +Z (as in the top-view arenas). */
export type ArenaScene =
  | { kind: "line"; rx: number; rz: number; half: number }
  | { kind: "sumo"; r: number; edge: number; opponent: { x: number; z: number } }
  | { kind: "light"; light: { x: number; z: number } }
  | { kind: "blocks"; blocks: { x: number; z: number; size: number }[] }
  | { kind: "floor" }
  | { kind: "arm"; block: { r: number; yaw: number; y: number; held: boolean }; cup: { r: number; yaw: number } };
export type DriveFrame3D = {
  pose?: { x: number; z: number; heading: number };
  /** Wheel commands −1…1 (they set how fast each wheel turns). */
  left?: number; right?: number;
  /** Robot arm servo angles in degrees: base, shoulder, elbow, gripper. */
  angles?: number[];
  arena: ArenaScene;
};
export type DriveBus = { publish: (f: DriveFrame3D | null) => void; subscribe: (fn: (f: DriveFrame3D | null) => void) => () => void };

export function createDriveBus(): DriveBus {
  const listeners = new Set<(f: DriveFrame3D | null) => void>();
  let last: DriveFrame3D | null = null;
  return {
    publish(f) { last = f; listeners.forEach((l) => l(f)); },
    subscribe(fn) { listeners.add(fn); if (last) fn(last); return () => listeners.delete(fn); },
  };
}
