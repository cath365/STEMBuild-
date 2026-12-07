// DC electronic load: the instrument used to test batteries, power supplies, chargers and solar
// panels by drawing a controlled current from them. Models a typical 150 W bench load:
// CC / CR / CV / CP modes, 2-wire vs 4-wire (remote sense) measurement, OCP/OVP/OPP/OTP
// protection, heatsink temperature, and a battery-capacity test that stops at a cut-off voltage.

export type LoadMode = "CC" | "CR" | "CV" | "CP";
export type SourceId = "liion" | "psu" | "solar" | "usb";

export const LOAD_LIMITS = { maxCurrent: 30, maxVoltage: 150, maxPower: 150, otpC: 85, heatsinkCPerW: 0.45, heatsinkTauS: 40 } as const;
/** Resistance of each test lead (red and black). Two-wire measurement sees the drop across both. */
export const LEAD_OHMS = 0.025;

type SourceState = { soc: number; irradiance: number };

export type SourceDef = {
  id: SourceId;
  name: string;
  what: string;
  /** Terminal voltage at the source when it delivers `current` amps. Monotonic: falls as current rises. */
  voltage: (current: number, state: SourceState) => number;
  battery?: { capacityAh: number; cutoffV: number };
};

// Open-circuit voltage of an NMC 18650 cell against state of charge (typical datasheet shape).
const LIION_OCV: [number, number][] = [[0, 3.0], [0.05, 3.3], [0.1, 3.45], [0.2, 3.58], [0.4, 3.72], [0.6, 3.85], [0.8, 4.0], [0.95, 4.12], [1, 4.2]];
const LIION_R = 0.06;

export function liionOcv(soc: number) {
  const s = Math.min(1, Math.max(0, soc));
  for (let i = 1; i < LIION_OCV.length; i++) {
    const [s1, v1] = LIION_OCV[i];
    if (s <= s1) {
      const [s0, v0] = LIION_OCV[i - 1];
      return v0 + ((s - s0) / (s1 - s0)) * (v1 - v0);
    }
  }
  return 4.2;
}

const SOLAR = { isc: 0.55, voc: 6.6, nvt: 0.42 };

export const SOURCES: SourceDef[] = [
  {
    id: "liion", name: "18650 Li-ion cell (3000 mAh)", what: "A single cell with protection circuit. Voltage falls as it discharges and under load because of internal resistance (~60 mΩ).",
    // The cell's protection IC disconnects it below 2.5 V.
    voltage: (i, s) => { const v = liionOcv(s.soc) - i * LIION_R; return v < 2.5 ? 0 : v; },
    battery: { capacityAh: 3.0, cutoffV: 3.0 },
  },
  {
    id: "psu", name: "Bench power supply (12 V, 3 A limit)", what: "Constant voltage until the current limit, then it switches to constant current and the voltage collapses.",
    voltage: (i) => (i <= 3 ? 12 - 0.01 * i : Math.max(0, 11.97 * (1 - (i - 3) / 0.05))),
  },
  {
    id: "solar", name: "Small solar panel (6 V, 3 W)", what: "A current source that sags near its open-circuit voltage. There is one point where it delivers maximum power (MPP).",
    voltage: (i, s) => {
      const isc = SOLAR.isc * s.irradiance / 1000;
      if (isc <= 0 || i >= isc) return 0;
      const i0 = SOLAR.isc / (Math.exp(SOLAR.voc / SOLAR.nvt) - 1);
      return SOLAR.nvt * Math.log((isc - i) / i0 + 1);
    },
  },
  {
    id: "usb", name: "USB phone charger (5 V, 2.1 A)", what: "Sags a little with load, then folds back hard once you exceed its rated current.",
    voltage: (i) => (i <= 2.1 ? 5.1 - 0.12 * i : Math.max(0, 4.848 * (1 - (i - 2.1) / 0.15))),
  },
];

export const SOURCE_BY_ID = Object.fromEntries(SOURCES.map((s) => [s.id, s])) as Record<SourceId, SourceDef>;

export type LoadSettings = { mode: LoadMode; setpoint: number; inputOn: boolean; remoteSense: boolean };
export type Protection = "OCP" | "OVP" | "OPP" | "OTP" | null;

export type OperatingPoint = {
  current: number;
  /** Voltage at the source terminals. */
  sourceVoltage: number;
  /** What the load's display shows: at its own terminals (2-wire) or at the source (4-wire sense). */
  measuredVoltage: number;
  /** Power the load absorbs (what heats its heatsink). */
  loadPower: number;
  /** Power lost in the test leads. */
  leadLoss: number;
  /** True when the source cannot reach the setpoint (e.g. CC above a supply's current limit). */
  unregulated: boolean;
  message: string | null;
};

const LEADS = 2 * LEAD_OHMS;

function bisect(f: (x: number) => number, lo: number, hi: number) {
  // f(lo) and f(hi) have opposite signs; f is monotonic.
  let flo = f(lo);
  for (let n = 0; n < 80; n++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The largest current the source can push into a short (where its voltage reaches zero). */
export function shortCircuitCurrent(source: SourceDef, state: SourceState) {
  if (source.voltage(0, state) <= 0) return 0;
  let hi = 1;
  while (source.voltage(hi, state) > 0 && hi < 1000) hi *= 2;
  return bisect((i) => source.voltage(i, state) - 1e-6, 0, hi);
}

/** Maximum power point: the current where V·I is largest (golden-section search on a unimodal curve). */
export function maxPowerPoint(source: SourceDef, state: SourceState) {
  const isc = shortCircuitCurrent(source, state);
  let a = 0, b = isc;
  const g = (Math.sqrt(5) - 1) / 2;
  const p = (i: number) => source.voltage(i, state) * i;
  for (let n = 0; n < 100; n++) {
    const c = b - g * (b - a), d = a + g * (b - a);
    if (p(c) > p(d)) b = d; else a = c;
  }
  const current = (a + b) / 2;
  return { current, voltage: source.voltage(current, state), power: p(current) };
}

/** Solve the steady operating point for a source connected to the load. */
export function operatingPoint(source: SourceDef, state: SourceState, settings: LoadSettings): OperatingPoint {
  const off = (message: string | null = null): OperatingPoint => {
    const v = source.voltage(0, state);
    return { current: 0, sourceVoltage: v, measuredVoltage: v, loadPower: 0, leadLoss: 0, unregulated: false, message };
  };
  if (!settings.inputOn) return off();
  const isc = shortCircuitCurrent(source, state);
  if (isc <= 0) return off("No voltage from the source.");
  // Voltage the load regulates against: at its own terminals, or at the source with remote sense.
  const sensed = (i: number) => source.voltage(i, state) - (settings.remoteSense ? 0 : i * LEADS);
  const terminal = (i: number) => source.voltage(i, state) - i * LEADS;
  const set = Math.max(0, settings.setpoint);
  let current = 0, unregulated = false, message: string | null = null;

  if (settings.mode === "CC") {
    // The load needs a little voltage to sink current; above what the source can give it falls out of regulation.
    const maxI = bisect((i) => terminal(i) - 0.05, 0, isc);
    current = Math.min(set, maxI);
    if (set > maxI + 1e-6) { unregulated = true; message = `The source cannot supply ${set.toFixed(2)} A. It has collapsed to its limit.`; }
  } else if (settings.mode === "CR") {
    if (set <= 0) return off("Set a resistance above 0 Ω.");
    current = bisect((i) => sensed(i) - i * set, 0, isc);
  } else if (settings.mode === "CV") {
    if (sensed(0) <= set) { current = 0; unregulated = true; message = "The source voltage is already below the CV setpoint, so the load draws nothing."; }
    else current = bisect((i) => sensed(i) - set, 0, isc);
  } else {
    const mpp = maxPowerPoint(source, state);
    if (set >= mpp.power) { current = mpp.current; unregulated = true; message = `The source can only deliver about ${mpp.power.toFixed(2)} W.`; }
    else current = bisect((i) => sensed(i) * i - set, 0, mpp.current);
  }

  const sourceVoltage = source.voltage(current, state);
  const terminalV = sourceVoltage - current * LEADS;
  return {
    current,
    sourceVoltage,
    measuredVoltage: settings.remoteSense ? sourceVoltage : terminalV,
    loadPower: Math.max(0, terminalV * current),
    leadLoss: current * current * LEADS,
    unregulated,
    message,
  };
}

/** Which protection trips, if any, for this operating point and heatsink temperature. */
export function protectionFor(point: OperatingPoint, heatsinkC: number): Protection {
  if (point.sourceVoltage > LOAD_LIMITS.maxVoltage) return "OVP";
  if (point.current > LOAD_LIMITS.maxCurrent) return "OCP";
  if (point.loadPower > LOAD_LIMITS.maxPower) return "OPP";
  if (heatsinkC >= LOAD_LIMITS.otpC) return "OTP";
  return null;
}

export type LoadSim = {
  sourceId: SourceId;
  settings: LoadSettings;
  soc: number;
  irradiance: number;
  ambientC: number;
  heatsinkC: number;
  protection: Protection;
  /** Battery test: running, and the cut-off voltage at which it stops. */
  batteryTest: { running: boolean; cutoffV: number; ah: number; wh: number; seconds: number; finished: boolean };
  /** Accumulated readings for the chart: [seconds, volts, amps]. */
  log: [number, number, number][];
  elapsed: number;
  point: OperatingPoint;
};

export function createLoadSim(sourceId: SourceId = "liion"): LoadSim {
  const sim: Omit<LoadSim, "point"> = {
    sourceId,
    settings: { mode: "CC", setpoint: 0.5, inputOn: false, remoteSense: false },
    soc: 1, irradiance: 1000, ambientC: 25, heatsinkC: 25, protection: null,
    batteryTest: { running: false, cutoffV: SOURCE_BY_ID[sourceId].battery?.cutoffV ?? 3.0, ah: 0, wh: 0, seconds: 0, finished: false },
    log: [], elapsed: 0,
  };
  return { ...sim, point: operatingPoint(SOURCE_BY_ID[sourceId], sim, sim.settings) };
}

/** Recompute the operating point after the learner changes something. */
export type LoadPatch = Partial<Omit<LoadSim, "settings">> & { settings?: Partial<LoadSettings> };

export function withSettings(sim: LoadSim, patch: LoadPatch): LoadSim {
  const next: LoadSim = { ...sim, ...patch, settings: { ...sim.settings, ...patch.settings } };
  if (patch.sourceId && patch.sourceId !== sim.sourceId) {
    next.soc = 1;
    next.batteryTest = { running: false, cutoffV: SOURCE_BY_ID[patch.sourceId].battery?.cutoffV ?? 3.0, ah: 0, wh: 0, seconds: 0, finished: false };
    next.log = [];
  }
  // Turning the input on clears a latched protection, as on a real load (after the cause is fixed).
  if (patch.settings?.inputOn) next.protection = null;
  next.point = operatingPoint(SOURCE_BY_ID[next.sourceId], next, next.settings);
  return next;
}

/** Advance time by `dt` seconds: heat the heatsink, discharge a battery, run the capacity test. */
export function stepLoad(sim: LoadSim, dt: number): LoadSim {
  const source = SOURCE_BY_ID[sim.sourceId];
  let { soc, heatsinkC, protection, settings } = sim;
  const test = { ...sim.batteryTest };
  let point = operatingPoint(source, sim, settings);

  const target = sim.ambientC + point.loadPower * LOAD_LIMITS.heatsinkCPerW;
  heatsinkC += (target - heatsinkC) * (1 - Math.exp(-dt / LOAD_LIMITS.heatsinkTauS));

  const tripped = protectionFor(point, heatsinkC);
  if (tripped && settings.inputOn) {
    protection = tripped;
    settings = { ...settings, inputOn: false };
    test.running = false;
    point = operatingPoint(source, { soc, irradiance: sim.irradiance }, settings);
  }

  if (source.battery && point.current > 0) {
    soc = Math.max(0, soc - (point.current * dt) / 3600 / source.battery.capacityAh);
    if (test.running) {
      test.ah += (point.current * dt) / 3600;
      test.wh += (point.current * point.sourceVoltage * dt) / 3600;
      test.seconds += dt;
      if (point.measuredVoltage <= test.cutoffV) {
        test.running = false;
        test.finished = true;
        settings = { ...settings, inputOn: false };
        point = operatingPoint(source, { soc, irradiance: sim.irradiance }, settings);
      }
    }
  }

  const elapsed = sim.elapsed + dt;
  const log = [...sim.log, [elapsed, point.measuredVoltage, point.current] as [number, number, number]].slice(-600);
  return { ...sim, soc, heatsinkC, protection, settings, batteryTest: test, point, elapsed, log };
}

/** Internal resistance from two measurements at different currents: R = ΔV / ΔI. */
export function internalResistance(v1: number, i1: number, v2: number, i2: number) {
  if (Math.abs(i2 - i1) < 1e-9) return null;
  return Math.abs((v1 - v2) / (i2 - i1));
}
