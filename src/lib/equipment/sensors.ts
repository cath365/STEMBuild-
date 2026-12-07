// Sensor bench: real sensors modelled from physical quantity to the number your code prints.
//
//   physical quantity → sensor physics → electrical signal → ADC / digital interface → your conversion
//
// Every model includes the non-ideal behaviour that catches people out on real hardware: noise,
// part-to-part tolerance, offsets, temperature effects, warm-up, limited ADC resolution and the need
// to calibrate. Equations follow typical datasheets for the named parts.

import { gaussian, type Rng } from "./random";

export type SensorEnv = { ambientC: number; seaLevelHpa: number };
export const DEFAULT_ENV: SensorEnv = { ambientC: 25, seaLevelHpa: 1019 };

export type SensorOption = { id: string; label: string; help: string };
export type Calibration = Record<string, number>;
export type CalibrationAction = { id: string; label: string; help: string; apply: (raw: number, known: number, cal: Calibration) => Calibration };

export type Reading = {
  /** The electrical signal at the sensor output. */
  signal: number;
  signalUnit: string;
  /** What the microcontroller receives: ADC counts, microseconds, raw register value... */
  raw: number;
  rawLabel: string;
  /** The value after the conversion in code. */
  value: number;
  /** null when the reading is invalid (out of range, timeout). */
  valid: boolean;
};

export type SensorDef = {
  id: string;
  name: string;
  part: string;
  category: "Temperature" | "Light" | "Distance" | "Force" | "Magnetic" | "Current" | "Gas" | "Motion" | "Pressure" | "Moisture";
  measures: string;
  unit: string;
  min: number; max: number; initial: number; step: number;
  interface: string;
  chain: string[];
  realWorld: string;
  options: SensorOption[];
  calibration: CalibrationAction[];
  defaultCalibration: Calibration;
  read: (x: number, ctx: { env: SensorEnv; rng: Rng; options: ReadonlySet<string>; cal: Calibration; warmupS: number }) => Reading;
};

const adc10 = (v: number, vref = 5) => Math.max(0, Math.min(1023, Math.round((v / vref) * 1023)));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Two-point calibration helpers: gain and offset from (raw1, known1) and (raw2, known2). */
export function twoPoint(raw1: number, known1: number, raw2: number, known2: number) {
  if (raw1 === raw2) return null;
  const gain = (known2 - known1) / (raw2 - raw1);
  return { gain, offset: known1 - gain * raw1 };
}

// Speed of sound in air rises ~0.6 m/s per °C.
export const speedOfSound = (c: number) => 331.3 + 0.606 * c;
// Type K thermocouple sensitivity near room temperature (µV/°C); linear model within ~±2 °C to 500 °C.
const K_UV_PER_C = 41.276;

export const SENSORS: SensorDef[] = [
  {
    id: "ntc", name: "NTC thermistor", part: "10 kΩ NTC, β = 3950, with 10 kΩ divider", category: "Temperature",
    measures: "Temperature", unit: "°C", min: -20, max: 120, initial: 25, step: 0.5, interface: "Analog (ADC)",
    chain: ["Resistance falls as temperature rises (exponential)", "Voltage divider turns resistance into voltage", "10-bit ADC: 0–1023", "β equation in code turns counts back into °C"],
    realWorld: "Cheap and sensitive, but non-linear. Accuracy is limited by the fixed resistor's tolerance and the β value. Self-heating appears if the divider current is too high.",
    options: [{ id: "steinhart", label: "Use the β equation (unchecked: naive linear map)", help: "A straight-line map from counts to °C is only right near the middle of the range." }],
    calibration: [], defaultCalibration: {},
    read: (x, { rng, options }) => {
      const r = 10000 * Math.exp(3950 * (1 / (x + 273.15) - 1 / 298.15)) * 1.01;
      const v = 5 * r / (r + 10000) + gaussian(rng) * 0.002;
      const raw = adc10(v);
      let value: number;
      if (options.has("steinhart")) {
        const rm = 10000 * raw / Math.max(1, 1023 - raw);
        value = 1 / (1 / 298.15 + Math.log(rm / 10000) / 3950) - 273.15;
      } else value = 25 + (511 - raw) * 0.118;
      return { signal: v, signalUnit: "V", raw, rawLabel: "ADC counts", value, valid: raw > 0 && raw < 1023 };
    },
  },
  {
    id: "lm35", name: "Analog temperature IC", part: "LM35 (10 mV/°C)", category: "Temperature",
    measures: "Temperature", unit: "°C", min: 0, max: 100, initial: 25, step: 0.5, interface: "Analog (ADC)",
    chain: ["Output is 10 mV per °C, linear", "ADC with 5 V or 1.1 V reference", "°C = volts × 100"],
    realWorld: "Linear and easy, but with a 5 V reference each ADC step is 4.9 mV ≈ 0.5 °C. Switching to the 1.1 V internal reference makes steps ~0.1 °C (but limits the range to 110 °C).",
    options: [{ id: "ref11", label: "Use the 1.1 V internal ADC reference", help: "analogReference(INTERNAL) on an Uno." }],
    calibration: [], defaultCalibration: {},
    read: (x, { rng, options }) => {
      const v = 0.010 * x + 0.002 + gaussian(rng) * 0.0008;
      const vref = options.has("ref11") ? 1.1 : 5;
      const raw = adc10(v, vref);
      return { signal: v, signalUnit: "V", raw, rawLabel: "ADC counts", value: (raw / 1023) * vref * 100, valid: raw < 1023 };
    },
  },
  {
    id: "thermocouple", name: "Thermocouple + amplifier", part: "Type K with MAX31855-style converter", category: "Temperature",
    measures: "Hot-junction temperature", unit: "°C", min: 0, max: 1000, initial: 200, step: 5, interface: "SPI (14-bit, 0.25 °C steps)",
    chain: ["A voltage of ~41 µV/°C appears from the temperature DIFFERENCE between the hot and cold ends", "The converter measures its own (cold-junction) temperature", "It adds them back: cold-junction compensation", "SPI sends a 14-bit value in 0.25 °C steps"],
    realWorld: "Thermocouples reach furnace temperatures, but they only measure a difference. Without cold-junction compensation the reading is low by the room temperature.",
    options: [{ id: "cjc", label: "Cold-junction compensation on", help: "Real converters always do this; turn it off to see why." }],
    calibration: [], defaultCalibration: {},
    read: (x, { env, rng, options }) => {
      const uv = K_UV_PER_C * (x - env.ambientC) + gaussian(rng) * 4;
      const cold = options.has("cjc") ? env.ambientC + 0.3 : 0;
      const t = uv / K_UV_PER_C + cold;
      const raw = Math.round(t * 4);
      return { signal: uv / 1000, signalUnit: "mV", raw, rawLabel: "14-bit count (×0.25 °C)", value: raw / 4, valid: true };
    },
  },
  {
    id: "ldr", name: "Light-dependent resistor", part: "GL5528 LDR with 10 kΩ divider", category: "Light",
    measures: "Illuminance", unit: "lux", min: 1, max: 10000, initial: 300, step: 1, interface: "Analog (ADC)",
    chain: ["Resistance falls with light (power law)", "Divider: LDR on top, 10 kΩ to ground", "ADC counts", "Invert the power law to estimate lux"],
    realWorld: "Good for 'dark or bright', poor for exact lux: parts vary ±30 %, respond slowly and drift. Use a light sensor IC (e.g. BH1750) when you need numbers you can trust.",
    options: [],
    calibration: [{ id: "lux", label: "Calibrate gain against a reference lux meter", help: "Set the slider to the reference meter's reading, then press.", apply: (_raw, known, cal) => ({ ...cal, pending: known }) }],
    defaultCalibration: { gain: 1 },
    read: (x, { rng, cal }) => {
      const r = 10000 * 1.25 * Math.pow(x / 10, -0.7);
      const v = 5 * 10000 / (r + 10000) + gaussian(rng) * 0.003;
      const raw = adc10(v);
      const rm = 10000 * (1023 - raw) / Math.max(1, raw);
      const lux = 10 * Math.pow(rm / 10000, -1 / 0.7);
      return { signal: v, signalUnit: "V", raw, rawLabel: "ADC counts", value: lux * (cal.gain ?? 1), valid: raw > 0 && raw < 1023 };
    },
  },
  {
    id: "hcsr04", name: "Ultrasonic distance", part: "HC-SR04", category: "Distance",
    measures: "Distance to target", unit: "cm", min: 2, max: 450, initial: 100, step: 1, interface: "Digital pulse (echo time)",
    chain: ["Sends a 40 kHz ping", "Echo pin stays HIGH for the round-trip time", "pulseIn() measures microseconds", "distance = time × speed of sound ÷ 2"],
    realWorld: "Code usually assumes 343 m/s (20 °C). In a cold or hot room the speed of sound changes ~0.6 m/s per °C, so readings are off by a few percent. Beyond ~4 m, or with soft or angled targets, there is no echo.",
    options: [{ id: "tempcomp", label: "Compensate for air temperature", help: "Use speed = 331.3 + 0.606 × T instead of a fixed 343 m/s." }],
    calibration: [], defaultCalibration: {},
    read: (x, { env, rng, options }) => {
      if (x > 400) return { signal: 38000, signalUnit: "µs", raw: 38000, rawLabel: "echo µs (timeout)", value: 0, valid: false };
      const us = (2 * x / 100) / speedOfSound(env.ambientC) * 1e6 + gaussian(rng) * 6;
      const c = options.has("tempcomp") ? speedOfSound(env.ambientC) : 343;
      return { signal: us, signalUnit: "µs", raw: Math.round(us), rawLabel: "echo µs", value: Math.round(us) * 1e-6 * c / 2 * 100, valid: true };
    },
  },
  {
    id: "loadcell", name: "Load cell + 24-bit ADC", part: "5 kg bar load cell (2 mV/V) + HX711", category: "Force",
    measures: "Mass", unit: "kg", min: 0, max: 5, initial: 0, step: 0.01, interface: "HX711 serial (24-bit)",
    chain: ["Strain gauges in a Wheatstone bridge: millivolts per volt of excitation", "HX711 amplifies ×128 and converts to 24 bits", "Subtract the tare (zero) offset", "Multiply by the scale factor found with a known mass"],
    realWorld: "Every cell has a different zero offset and sensitivity, so a scale is useless until you tare it (empty) and calibrate it with a known mass. Readings also creep and drift with temperature.",
    options: [],
    calibration: [
      { id: "tare", label: "Tare (zero)", help: "With nothing on the scale (slider at 0), press to store the zero offset.", apply: (raw, _known, cal) => ({ ...cal, tare: raw }) },
      { id: "span", label: "Calibrate with known mass", help: "Put a known mass on (set the slider to it), then press.", apply: (raw, known, cal) => (known > 0 && raw !== (cal.tare ?? 0) ? { ...cal, scale: known / (raw - (cal.tare ?? 0)) } : cal) },
    ],
    defaultCalibration: { tare: 0, scale: 1 },
    read: (x, { rng, cal }) => {
      const mv = 5 * 2 * (x / 5) * 0.97 + 0.21 + gaussian(rng) * 0.0006;
      const raw = Math.round((mv / 1000) / (0.5 * 5 / 128) * 2 ** 23);
      return { signal: mv, signalUnit: "mV", raw, rawLabel: "24-bit counts", value: (raw - (cal.tare ?? 0)) * (cal.scale ?? 1), valid: true };
    },
  },
  {
    id: "hall", name: "Linear Hall-effect sensor", part: "A1324 (5 mV/G, ratiometric)", category: "Magnetic",
    measures: "Magnetic flux density", unit: "G", min: -400, max: 400, initial: 0, step: 5, interface: "Analog (ADC)",
    chain: ["Output sits at half the supply with no field", "Moves 5 mV per gauss; polarity gives the sign", "ADC counts", "gauss = (V − 2.5) ÷ 0.005"],
    realWorld: "Used for current sensing, position and speed (counting magnets on a wheel). The zero point moves with the supply voltage, which is why it is called ratiometric.",
    options: [], calibration: [{ id: "zero", label: "Zero with no magnet nearby", help: "Set the slider to 0 G and press.", apply: (raw, _k, cal) => ({ ...cal, zero: raw }) }],
    defaultCalibration: { zero: 512 },
    read: (x, { rng, cal }) => {
      const v = 2.5 + 0.03 + 0.005 * x + gaussian(rng) * 0.004;
      const raw = adc10(v);
      return { signal: v, signalUnit: "V", raw, rawLabel: "ADC counts", value: (raw - (cal.zero ?? 512)) * (5 / 1023) / 0.005, valid: raw > 0 && raw < 1023 };
    },
  },
  {
    id: "acs712", name: "Hall current sensor", part: "ACS712-05B (185 mV/A)", category: "Current",
    measures: "Current", unit: "A", min: -5, max: 5, initial: 0, step: 0.05, interface: "Analog (ADC)",
    chain: ["Current through the chip creates a magnetic field", "Hall element outputs 2.5 V + 185 mV per amp", "ADC counts", "amps = (V − 2.5) ÷ 0.185"],
    realWorld: "Isolated and simple, but noisy: one ADC step is ~26 mA and the output noise is larger. Averaging many samples is normal practice.",
    options: [{ id: "avg", label: "Average 64 samples", help: "Noise falls by √64 = 8×." }],
    calibration: [{ id: "zero", label: "Zero with no current", help: "Set the slider to 0 A and press.", apply: (raw, _k, cal) => ({ ...cal, zero: raw }) }],
    defaultCalibration: { zero: 512 },
    read: (x, { rng, options, cal }) => {
      const noise = 0.021 / (options.has("avg") ? 8 : 1);
      const v = 2.5 + 0.012 + 0.185 * x + gaussian(rng) * noise;
      const rawExact = clamp(v / 5 * 1023, 0, 1023);
      const raw = options.has("avg") ? Math.round(rawExact * 10) / 10 : Math.round(rawExact);
      return { signal: v, signalUnit: "V", raw, rawLabel: options.has("avg") ? "ADC counts (averaged)" : "ADC counts", value: (raw - (cal.zero ?? 512)) * (5 / 1023) / 0.185, valid: true };
    },
  },
  {
    id: "mq2", name: "Gas sensor", part: "MQ-2 (LPG/smoke), RL = 10 kΩ", category: "Gas",
    measures: "LPG concentration", unit: "ppm", min: 0, max: 10000, initial: 0, step: 50, interface: "Analog (ADC)",
    chain: ["A heated tin-oxide element's resistance Rs falls when gas is present", "Divider with load resistor RL gives a voltage", "Compute Rs from the voltage", "ppm from the datasheet curve of Rs/R0, where R0 is measured in clean air"],
    realWorld: "MQ sensors need a heater warm-up (minutes; 24–48 h burn-in when new) and calibration in clean air to find R0. They respond to many gases, so treat them as indicators, never as certified safety alarms.",
    options: [],
    calibration: [{ id: "r0", label: "Calibrate R0 in clean air", help: "With the slider at 0 ppm and the heater warm, press to store R0 = Rs ÷ 9.83.", apply: (raw, _k, cal) => ({ ...cal, r0: 10000 * (1023 - raw) / Math.max(1, raw) / 9.83 }) }],
    defaultCalibration: { r0: 10000 },
    read: (x, { rng, cal, warmupS }) => {
      const r0Device = 6800;
      const ratio = x <= 0 ? 9.83 : Math.min(9.83, 26 * Math.pow(x, -0.47));
      const warm = 1 + 1.5 * Math.exp(-warmupS / 60);
      const rs = r0Device * ratio * warm;
      const v = 5 * 10000 / (rs + 10000) + gaussian(rng) * 0.004;
      const raw = adc10(v);
      const rsm = 10000 * (1023 - raw) / Math.max(1, raw);
      const ratioM = rsm / (cal.r0 ?? 10000);
      const ppm = ratioM >= 9.83 ? 0 : Math.pow(ratioM / 26, 1 / -0.47);
      return { signal: v, signalUnit: "V", raw, rawLabel: "ADC counts", value: ppm, valid: true };
    },
  },
  {
    id: "mpu6050", name: "Accelerometer (tilt)", part: "MPU-6050 (±2 g, 16384 LSB/g)", category: "Motion",
    measures: "Tilt angle", unit: "°", min: -90, max: 90, initial: 0, step: 1, interface: "I2C (address 0x68)",
    chain: ["Gravity pulls on a tiny proof mass in X and Z", "16-bit values over I2C, 16384 counts = 1 g", "angle = atan2(ax, az)"],
    realWorld: "Every chip has a zero offset, so 'level' does not read exactly 0° until you calibrate. Accelerometers are noisy and also sense vibration; real robots fuse them with a gyroscope.",
    options: [],
    calibration: [{ id: "level", label: "Calibrate on a level surface", help: "Set the slider to 0° and press to store the X offset.", apply: (raw, _k, cal) => ({ ...cal, ax0: raw }) }],
    defaultCalibration: { ax0: 0 },
    read: (x, { rng, cal }) => {
      const rad = x * Math.PI / 180;
      const ax = Math.round(Math.sin(rad) * 16384 + 420 + gaussian(rng) * 60);
      const az = Math.round(Math.cos(rad) * 16384 + gaussian(rng) * 60);
      return { signal: ax / 16384, signalUnit: "g (X axis)", raw: ax, rawLabel: "AX register", value: Math.atan2(ax - (cal.ax0 ?? 0), az) * 180 / Math.PI, valid: true };
    },
  },
  {
    id: "bmp280", name: "Barometric pressure", part: "BMP280", category: "Pressure",
    measures: "Altitude above sea level", unit: "m", min: 0, max: 3000, initial: 100, step: 10, interface: "I2C (address 0x76)",
    chain: ["Measures air pressure (Pa)", "Air pressure falls ~12 Pa per metre near sea level", "altitude = 44330 × (1 − (p / p₀)^0.1903)"],
    realWorld: "The formula needs today's sea-level pressure p₀. Weather changes it by ±30 hPa, which moves the computed altitude by hundreds of metres. Calibrate p₀ at a known altitude, or use the local airport's QNH.",
    options: [],
    calibration: [{ id: "p0", label: "Set known altitude", help: "Set the slider to your known altitude, then press. This solves for today's p₀.", apply: (raw, known, cal) => ({ ...cal, p0: raw / Math.pow(1 - known / 44330, 5.255) }) }],
    defaultCalibration: { p0: 101325 },
    read: (x, { env, rng, cal }) => {
      const p = env.seaLevelHpa * 100 * Math.pow(1 - 2.25577e-5 * x, 5.25588) + gaussian(rng) * 1.5;
      const p0 = cal.p0 ?? 101325;
      return { signal: p / 100, signalUnit: "hPa", raw: Math.round(p), rawLabel: "pressure (Pa)", value: 44330 * (1 - Math.pow(Math.round(p) / p0, 0.1903)), valid: true };
    },
  },
  {
    id: "soil", name: "Capacitive soil moisture", part: "Capacitive soil sensor v1.2", category: "Moisture",
    measures: "Volumetric water content", unit: "%", min: 0, max: 50, initial: 20, step: 1, interface: "Analog (ADC)",
    chain: ["Soil water raises the capacitance of the probe", "On-board circuit outputs a LOWER voltage when wetter", "ADC counts (dry ≈ 520, in water ≈ 260)", "Map between your dry and wet calibration points"],
    realWorld: "Every probe and every soil type differs. Calibrate dry (in air) and wet (in a glass of water), then map between them. The mapping is not linear, so treat it as a relative moisture index.",
    options: [],
    calibration: [
      { id: "dry", label: "Store DRY point", help: "Probe in air: set slider to 0 % and press.", apply: (raw, _k, cal) => ({ ...cal, dry: raw }) },
      { id: "wet", label: "Store WET point", help: "Probe in water: set slider to 50 % and press.", apply: (raw, _k, cal) => ({ ...cal, wet: raw }) },
    ],
    defaultCalibration: { dry: 600, wet: 200 },
    read: (x, { rng, cal }) => {
      const raw = Math.round(clamp(540 - 280 * Math.pow(x / 50, 0.8) + gaussian(rng) * 3, 0, 1023));
      const dry = cal.dry ?? 600, wet = cal.wet ?? 200;
      return { signal: raw / 1023 * 5, signalUnit: "V", raw, rawLabel: "ADC counts", value: clamp((dry - raw) / (dry - wet) * 100, 0, 100), valid: true };
    },
  },
];

export const SENSOR_BY_ID = Object.fromEntries(SENSORS.map((s) => [s.id, s])) as Record<string, SensorDef>;

/** Apply a calibration action. The LDR "pending" step turns the reference reading into a gain. */
export function calibrate(sensor: SensorDef, actionId: string, raw: number, known: number, cal: Calibration, currentValue: number): Calibration {
  const action = sensor.calibration.find((a) => a.id === actionId);
  if (!action) return cal;
  const next = action.apply(raw, known, cal);
  if (sensor.id === "ldr" && next.pending !== undefined) {
    const uncalibrated = currentValue / (cal.gain ?? 1);
    const rest: Calibration = { ...next };
    delete rest.pending;
    return { ...rest, gain: uncalibrated > 0 ? known / uncalibrated : 1 };
  }
  return next;
}

/** Mean absolute error of the reading vs the true value over a sweep: how good is this setup? */
export function sweepError(sensor: SensorDef, opts: { env: SensorEnv; rng: Rng; options: ReadonlySet<string>; cal: Calibration; warmupS: number }, points = 9) {
  let total = 0, n = 0;
  for (let k = 0; k < points; k++) {
    const x = sensor.min + (sensor.max - sensor.min) * (k + 0.5) / points;
    const r = sensor.read(x, opts);
    if (!r.valid) continue;
    total += Math.abs(r.value - x);
    n++;
  }
  return n ? total / n : NaN;
}
