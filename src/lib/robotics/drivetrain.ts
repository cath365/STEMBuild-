// What a DC gear motor really does with the power it gets: battery → driver chip → motor → shaft.
// The circuit engine (studio/circuit.ts) says what each motor is connected to and for how much of the
// time; this model turns that into current, torque and speed.
//
// Where the numbers come from:
// - Motor: yellow 1:48 "TT" gear motor, Adafruit product 3777. Their bench test at 6 V: 250 rpm and
//   160 mA with no load, 1.5 A stalled; listed stall torque 0.8 kg·cm. The model is fitted to the 6 V
//   row only; their 3 V and 4.5 V rows are used as a check in the tests (within 15 %). Clones vary.
// - Driver: ST L298 datasheet, total saturation drop, typical: 1.35 + 1.2 V at 1 A, 2.0 + 1.7 V at 2 A.
//   A straight line through those two points. DC limit 2 A per channel; supply at least V_IH + 2.5 V.
// - Battery: fresh AA alkaline cells, 150–300 mΩ each (Energizer E91 datasheet); 0.2 Ω is used.
// Assumptions (no published figure): the turning inertia of the motor, gears and wheel, and the voltage
// lost while braking. They set how quickly a wheel speeds up and stops, not its steady speed.
// PWM is taken as fast on/off current (winding inductance ignored), so at part power a free-running
// motor is faster, and a loaded one weaker, than "duty × full speed".

export const TT_MOTOR = {
  ohms: 6 / 1.5,
  /** Current that only overcomes the motor's and gearbox's own friction. */
  freeAmps: 0.16,
  /** Back-EMF at the wheel shaft, V per rad/s: what is left of 6 V at 250 rpm. */
  ke: (6 - 0.16 * (6 / 1.5)) / ((250 * 2 * Math.PI) / 60),
  /** Torque at the wheel shaft, N·m per amp above the friction current. */
  kt: (0.8 * 0.0980665) / (1.5 - 0.16),
  /** Assumed: motor rotor seen through the 48:1 gears, plus a 65 mm plastic wheel (kg·m²). */
  inertia: 1.1e-4,
};
export const L298 = { dropVolts: 1.4, dropOhms: 1.15, maxAmps: 2, minSupply: 4.8 };
/** Assumed: one transistor and one diode in the path while the driver brakes the motor. */
const BRAKE_DROP = 1.5;
export const CELL_OHMS = 0.2;
export const packOhms = (volts: number) => (volts / 1.5) * CELL_OHMS;

/** How a motor is being driven, from the circuit. */
export type MotorDrive = {
  /** Fraction of the time it is powered, signed: + is current into its + terminal. */
  duty: number;
  /** Fraction of the time both terminals are held together (the driver's brake). The rest it coasts. */
  brake: number;
  /** Open-circuit supply voltage. */
  volts: number;
  /** Battery the current comes from (motors on one battery share its voltage drop); null = the 5 V pin. */
  battery: string | null;
  via: "l298n" | "switch";
};
export type MotorState = {
  /** Shaft speed, rad/s. */
  w: number;
  /** Mean motor current over the last step, A (signed like the torque it makes). */
  amps: number;
  /** Torque the shaft gives after the gearbox's own friction, N·m (signed). */
  torque: number;
};
export const STOPPED: MotorState = { w: 0, amps: 0, torque: 0 };
export const rpm = (w: number) => (w * 60) / (2 * Math.PI);

/** Current while powered, in the drive direction, for every motor, with the shared battery drop solved. */
function onCurrents(ids: string[], drives: Record<string, MotorDrive>, w: (id: string) => number) {
  const i: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  for (let pass = 0; pass < 25; pass++) {
    let change = 0;
    for (const id of ids) {
      const d = drives[id];
      if (Math.abs(d.duty) < 1e-4) continue;
      const rb = d.battery ? packOhms(d.volts) : 0;
      // The other motors on the same battery pull its voltage down on average; this one while it is on.
      const others = d.battery ? ids.reduce((a, o) => (o !== id && drives[o].battery === d.battery ? a + Math.abs(drives[o].duty) * i[o] : a), 0) : 0;
      const drop = d.via === "l298n" ? L298 : { dropVolts: 0, dropOhms: 0 };
      const emf = Math.sign(d.duty) * TT_MOTOR.ke * w(id);
      // The bridge conducts one way only: a motor turning faster than its supply coasts.
      const next = Math.max(0, (d.volts - rb * others - drop.dropVolts - emf) / (TT_MOTOR.ohms + rb + drop.dropOhms));
      change = Math.max(change, Math.abs(next - i[id]));
      i[id] = next;
    }
    if (change < 1e-7) break;
  }
  return i;
}

/** Mean current in every motor at these shaft speeds (signed, brake included), and what each battery gives. */
export function motorCurrents(drives: Record<string, MotorDrive>, w: Record<string, number>) {
  const ids = Object.keys(drives), on = onCurrents(ids, drives, (id) => w[id] ?? 0);
  const amps: Record<string, number> = {}, draw: Record<string, number> = {};
  for (const id of ids) {
    const d = drives[id], emf = TT_MOTOR.ke * (w[id] ?? 0);
    const braking = d.brake > 0 ? (-Math.sign(emf) * Math.max(0, Math.abs(emf) - BRAKE_DROP) * d.brake) / TT_MOTOR.ohms : 0;
    amps[id] = d.duty * on[id] + braking;
    if (d.battery) draw[d.battery] = (draw[d.battery] ?? 0) + Math.abs(d.duty) * on[id];
  }
  return { amps, draw };
}

export type DriveResult = { motors: Record<string, MotorState>; batteries: Record<string, { amps: number; volts: number }> };
/**
 * Move every motor on by `dt` seconds. `load` is the torque the outside world puts on each shaft
 * (N·m, signed; none = the wheel is off the ground). `held` shafts cannot turn: the motor stalls.
 */
export function stepMotors(drives: Record<string, MotorDrive>, previous: Record<string, MotorState>, dt: number, load: Record<string, number> = {}, held: ReadonlySet<string> = new Set()): DriveResult {
  const ids = Object.keys(drives);
  const w: Record<string, number> = Object.fromEntries(ids.map((id) => [id, held.has(id) ? 0 : previous[id]?.w ?? 0]));
  const amps: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0])), torque = { ...amps };
  const pack: Record<string, number> = {};
  const steps = Math.max(1, Math.ceil(dt / 0.001)), h = Math.max(0, dt) / steps;
  const { kt, freeAmps, inertia } = TT_MOTOR;
  for (let s = 0; s < steps; s++) {
    const now = motorCurrents(drives, w);
    for (const [b, a] of Object.entries(now.draw)) pack[b] = (pack[b] ?? 0) + a / steps;
    for (const id of ids) {
      const i = now.amps[id];
      const push = kt * i - (load[id] ?? 0), friction = kt * freeAmps;
      amps[id] += i / steps;
      const way = Math.abs(w[id]) > 1e-9 ? Math.sign(w[id]) : Math.sign(push);
      if (held.has(id)) { torque[id] += (Math.sign(kt * i) * Math.max(0, Math.abs(kt * i) - friction)) / steps; continue; }
      torque[id] += (Math.abs(w[id]) < 1e-9 && Math.abs(kt * i) <= friction ? 0 : kt * i - way * friction) / steps;
      if (Math.abs(w[id]) < 1e-9 && Math.abs(push) <= friction) { w[id] = 0; continue; }   // friction holds it still
      const next = w[id] + ((push - way * friction) / inertia) * h;
      // Friction can stop a shaft but never turn it round: stop at zero, and start again if pushed.
      w[id] = w[id] !== 0 && Math.sign(next) !== Math.sign(w[id]) ? 0 : next;
    }
  }
  const batteries: DriveResult["batteries"] = {};
  for (const id of ids) { const d = drives[id]; if (d.battery) batteries[d.battery] = { amps: pack[d.battery] ?? 0, volts: d.volts - packOhms(d.volts) * (pack[d.battery] ?? 0) }; }
  return { motors: Object.fromEntries(ids.map((id) => [id, { w: w[id], amps: amps[id], torque: torque[id] }])), batteries };
}
