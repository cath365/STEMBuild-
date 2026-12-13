// How a wheeled robot moves on a flat floor: its weight, the grip of each tyre, the caster that drags,
// and motors that slow down when they have to push. SI units (m, kg, N, s); the floor is the plane
// z = 0, the robot's own axes are x forwards and y to its left, and its origin is its centre of mass.
//
// Each small step: the motors turn the wheels (drivetrain.ts), then every contact is solved together as
// impulses. A tyre holds its patch of floor still (no slip) for as long as that takes no more than
// grip × weight on it; past that it slides, sideways or along, with exactly that force. The gearbox's
// own friction is solved the same way, so a robot at rest stays at rest. Walls and obstacles are not
// here: whoever owns the world changes the robot's velocity between steps.
//
// Limits: a flat level floor, Coulomb friction, and weight shared between the wheels as when standing
// still (a robot that brakes very hard really leans onto its front).

import { motorCurrents, TT_MOTOR, type MotorDrive } from "./drivetrain";

export const G = 9.81;
export type RoverWheel = { /** Circuit id of the motor that drives it. */ motor: string; x: number; y: number; /** +1 when current into the motor's + terminal drives the robot forwards. */ sign: 1 | -1 };
export type RoverSpec = {
  mass: number;
  /** Moment of inertia about the vertical axis through the centre of mass, kg·m². */
  yawInertia: number;
  wheelRadius: number;
  wheels: RoverWheel[];
  caster: { x: number; y: number };
  /** Friction coefficients: rubber tyre on the floor, and the caster being dragged over it. */
  tyreGrip: number; casterDrag: number;
};
export type RoverState = {
  x: number; y: number; heading: number;
  /** Velocity in world axes (m/s) and turning rate (rad/s, + = to the left). */
  vx: number; vy: number; turn: number;
  /** Motor shaft speeds, rad/s, + = current into the + terminal. */
  wheels: Record<string, number>;
  /** The pushes every contact settled on in the last step: where the next step starts looking (only saves time). */
  pushes?: { gear: number[]; along: number[]; side: number[]; drag: [number, number] };
};
export type RoverReading = { amps: Record<string, number>; batteries: Record<string, number>; /** How fast each tyre slides over the floor, m/s. */ slip: Record<string, number> };
export const restingRover = (x = 0, y = 0, heading = 0): RoverState => ({ x, y, heading, vx: 0, vy: 0, turn: 0, wheels: {} });

/**
 * Weight on each of the three points the robot stands on (two wheels, then the caster), N. Null when
 * the centre of mass is outside their triangle: the robot would tip over.
 */
export function supportLoads(s: RoverSpec): [number, number, number] | null {
  const [a, b] = s.wheels, c = s.caster;
  const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (s.wheels.length !== 2 || Math.abs(det) < 1e-9) return null;
  // Barycentric coordinates of the centre of mass (0, 0) in the triangle.
  const lb = (-a.x * (c.y - a.y) + (c.x - a.x) * a.y) / det, lc = (-(b.x - a.x) * a.y + b.y * a.x - a.y * a.x) / det;
  const share = [1 - lb - lc, lb, lc];
  return share.some((v) => v < -1e-9) ? null : (share.map((v) => Math.max(0, v) * s.mass * G) as [number, number, number]);
}

/** One small step (use 1 ms). Returns the robot after it, and what its motors and tyres did. */
export function stepRover(s: RoverSpec, st: RoverState, drives: Record<string, MotorDrive>, h: number, loads = supportLoads(s)): { state: RoverState; reading: RoverReading } {
  if (!loads) return { state: st, reading: { amps: {}, batteries: {}, slip: {} } };
  const c = Math.cos(st.heading), q = Math.sin(st.heading);
  // Work in the robot's own axes: u forwards, v to the left, r turning left.
  let u = st.vx * c + st.vy * q, v = -st.vx * q + st.vy * c, r = st.turn;
  const { kt, freeAmps, inertia: J } = TT_MOTOR, R = s.wheelRadius;
  const now = motorCurrents(drives, st.wheels);
  // Wheel speeds with + = rolling the robot forwards.
  const w = s.wheels.map((wh) => wh.sign * ((st.wheels[wh.motor] ?? 0) + (kt * (now.amps[wh.motor] ?? 0) * h) / J));
  const im = 1 / s.mass, ii = 1 / s.yawInertia, ij = 1 / J;
  const was = st.pushes;
  const gear = w.map((_, i) => was?.gear[i] ?? 0), along = w.map((_, i) => was?.along[i] ?? 0), side = w.map((_, i) => was?.side[i] ?? 0);
  const drag: [number, number] = was ? [...was.drag] : [0, 0];
  const push = (fx: number, fy: number, x: number, y: number) => { u += fx * im; v += fy * im; r += (x * fy - y * fx) * ii; };
  /** Keep a 2-D impulse inside the friction circle. */
  const cap = (x: number, y: number, max: number): [number, number] => { const l = Math.hypot(x, y); return l > max ? [(x * max) / l, (y * max) / l] : [x, y]; };
  if (was) {
    for (let i = 0; i < w.length; i++) { w[i] += gear[i] * ij - along[i] * R * ij; push(along[i], side[i], s.wheels[i].x, s.wheels[i].y); }
    push(drag[0], drag[1], s.caster.x, s.caster.y);
  }
  const settled = 1e-5 * h;   // the pushes change by less than 0.01 mN: far below any force here
  for (let pass = 0; pass < 60; pass++) {
    let change = 0;
    for (let i = 0; i < w.length; i++) {
      const wh = s.wheels[i];
      // Gearbox friction: up to kt × 0.16 A, towards standing still.
      const g = Math.max(-kt * freeAmps * h, Math.min(kt * freeAmps * h, gear[i] - w[i] * J));
      w[i] += (g - gear[i]) * ij; gear[i] = g;
      // Tyre: the patch of rubber on the floor should not move over it.
      const sx = u - r * wh.y - w[i] * R, sy = v + r * wh.x;
      const [fx, fy] = cap(along[i] - sx / (im + wh.y * wh.y * ii + R * R * ij), side[i] - sy / (im + wh.x * wh.x * ii), s.tyreGrip * loads[i] * h);
      change = Math.max(change, Math.abs(fx - along[i]), Math.abs(fy - side[i]));
      push(fx - along[i], fy - side[i], wh.x, wh.y); w[i] -= (fx - along[i]) * R * ij;
      along[i] = fx; side[i] = fy;
    }
    const k = s.caster, d = im + (k.x * k.x + k.y * k.y) * ii;
    const [fx, fy] = cap(drag[0] - (u - r * k.y) / d, drag[1] - (v + r * k.x) / d, s.casterDrag * loads[2] * h);
    push(fx - drag[0], fy - drag[1], k.x, k.y);
    change = Math.max(change, Math.abs(fx - drag[0]), Math.abs(fy - drag[1]));
    drag[0] = fx; drag[1] = fy;
    if (change < settled) break;
  }
  const slip = Object.fromEntries(s.wheels.map((wh, i) => [wh.motor, Math.hypot(u - r * wh.y - w[i] * R, v + r * wh.x)]));
  const mid = st.heading + (r * h) / 2, vx = u * Math.cos(mid) - v * Math.sin(mid), vy = u * Math.sin(mid) + v * Math.cos(mid);
  const heading = st.heading + r * h;
  // The velocity is fixed in the robot's axes at the start of the step; carry it in world axes.
  return {
    state: { x: st.x + vx * h, y: st.y + vy * h, heading, vx: u * c - v * q, vy: u * q + v * c, turn: r, wheels: { ...st.wheels, ...Object.fromEntries(s.wheels.map((wh, i) => [wh.motor, wh.sign * w[i] + 0])) }, pushes: { gear, along, side, drag } },
    reading: { amps: now.amps, batteries: now.draw, slip },
  };
}
