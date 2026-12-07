// Solar home-system designer: size a PV + battery system for a real household, then simulate it
// hour by hour through load-shedding.
//
// Formulas are the standard ones used by installers and in solar-design courses:
//   • daily energy = Σ watts × quantity × hours
//   • array size   = daily energy ÷ (peak sun hours × performance ratio × battery efficiency)
//   • battery      = energy needed from storage × days of autonomy ÷ (depth of discharge × efficiency)
//   • controller   = array watts ÷ battery voltage × 1.25 safety margin
//   • cold Voc     = Voc × (1 + |temperature coefficient| × (25 °C − coldest °C)) × panels in series
//   • DC cable     = cross-section for ≤ 3 % voltage drop: A = 2 · L · I · ρ ÷ ΔV, ρ(copper) = 0.0175 Ω·mm²/m
//
// Sun hours and prices are NOT built-in facts: defaults are typical values, labelled as such, that
// learners replace with site data (e.g. the Global Solar Atlas) and local quotes.

export type Period = "morning" | "daytime" | "evening" | "night" | "allday";
export type Appliance = { id: string; name: string; watts: number; qty: number; hours: number; period: Period; essential: boolean; surge: number };

/** Hours of the day (0–23) each usage period covers. */
export const PERIOD_HOURS: Record<Period, number[]> = {
  morning: [5, 6, 7],
  daytime: [8, 9, 10, 11, 12, 13, 14, 15, 16],
  evening: [17, 18, 19, 20, 21],
  night: [22, 23, 0, 1, 2, 3, 4],
  allday: Array.from({ length: 24 }, (_, h) => h),
};
export const PERIOD_LABEL: Record<Period, string> = { morning: "Morning 05–08", daytime: "Daytime 08–17", evening: "Evening 17–22", night: "Night 22–05", allday: "All day" };

/** A typical Zambian urban household, as a starting point to edit. Surge = motor start-up multiple. */
export const EXAMPLE_HOUSEHOLD: Appliance[] = [
  { id: "a1", name: "LED bulbs (9 W)", watts: 9, qty: 6, hours: 5, period: "evening", essential: true, surge: 1 },
  { id: "a2", name: "Fridge (compressor runs ~1/3 of the time)", watts: 150, qty: 1, hours: 8, period: "allday", essential: true, surge: 3 },
  { id: "a3", name: "TV + decoder", watts: 80, qty: 1, hours: 4, period: "evening", essential: false, surge: 1 },
  { id: "a4", name: "Phone charging", watts: 10, qty: 3, hours: 2, period: "evening", essential: true, surge: 1 },
  { id: "a5", name: "Wi-Fi router", watts: 12, qty: 1, hours: 24, period: "allday", essential: true, surge: 1 },
  { id: "a6", name: "Laptop", watts: 60, qty: 1, hours: 4, period: "daytime", essential: false, surge: 1 },
  { id: "a7", name: "Pedestal fan", watts: 50, qty: 1, hours: 4, period: "night", essential: false, surge: 1 },
];

export type Chemistry = "lifepo4" | "agm";
export const BATTERIES: Record<Chemistry, { label: string; dod: number; efficiency: number; cycles: string; note: string }> = {
  lifepo4: { label: "Lithium iron phosphate (LiFePO₄)", dod: 0.8, efficiency: 0.95, cycles: "about 3000–6000 cycles at 80 % depth", note: "Costs more up front, lasts many times longer, light, no maintenance. Needs a BMS (built into most packs)." },
  agm: { label: "Lead-acid (AGM/gel)", dod: 0.5, efficiency: 0.85, cycles: "about 500–800 cycles at 50 % depth", note: "Cheaper to buy but wears out fast if discharged below about 50 %. Heavy; keep it cool and ventilated." },
};

export type Design = {
  appliances: Appliance[];
  /** Peak sun hours (kWh/m²/day) in the worst month you must survive, and on average. */
  pshWorst: number;
  pshAverage: number;
  /** Overall performance ratio: dust, heat, wiring and controller losses. 0.75 is a common design value. */
  performanceRatio: number;
  chemistry: Chemistry;
  autonomyDays: number;
  systemVoltage: 12 | 24 | 48;
  panelWatts: number;
  panelVoc: number;
  panelVmp: number;
  panelTempCoeffVoc: number; // %/°C, negative
  coldestC: number;
  panelsInSeries: number;
  controllerMaxVoc: number;
  inverterEfficiency: number;
  cableLengthM: number;
  /** Load-shedding: hours of the day without grid power. */
  outageHours: number[];
  mode: "backup" | "offgrid";
  gridCharging: boolean;
  /** Example prices in ZMW: replace with local quotes. */
  prices: { perPanel: number; perBatteryKwh: number; controllerPerAmp: number; inverterPerKw: number; installation: number };
  /** For payback: what the household pays now for the energy the system replaces (ZMW per kWh), e.g. generator fuel or grid tariff. */
  costPerKwhNow: number;
};

export const DEFAULT_DESIGN: Design = {
  appliances: EXAMPLE_HOUSEHOLD,
  pshWorst: 4.5, pshAverage: 5.6, performanceRatio: 0.75,
  chemistry: "lifepo4", autonomyDays: 1, systemVoltage: 24,
  panelWatts: 450, panelVoc: 49.5, panelVmp: 41.5, panelTempCoeffVoc: -0.27, coldestC: 5, panelsInSeries: 2, controllerMaxVoc: 150,
  inverterEfficiency: 0.9, cableLengthM: 3,
  outageHours: [8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 20, 21],
  mode: "backup", gridCharging: true,
  prices: { perPanel: 2500, perBatteryKwh: 6000, controllerPerAmp: 60, inverterPerKw: 3500, installation: 3000 },
  costPerKwhNow: 6,
};

/** Hourly energy (Wh) an appliance uses, spread evenly over its period. */
export function applianceProfile(a: Appliance): number[] {
  const hours = PERIOD_HOURS[a.period];
  const run = Math.min(a.hours, hours.length);
  const perHour = (a.watts * a.qty * run) / hours.length;
  const out = Array<number>(24).fill(0);
  for (const h of hours) out[h] += perHour;
  return out;
}

export const dailyWh = (apps: Appliance[]) => apps.reduce((s, a) => s + a.watts * a.qty * Math.min(a.hours, PERIOD_HOURS[a.period].length), 0);

export function loadProfile(apps: Appliance[], onlyEssential = false) {
  const out = Array<number>(24).fill(0);
  for (const a of apps) if (!onlyEssential || a.essential) applianceProfile(a).forEach((v, h) => { out[h] += v; });
  return out;
}

/** Fraction of a day's sun energy arriving in each hour: a half-sine from 06:00 to 18:00 summing to 1. */
export const SUN_SHAPE: number[] = (() => {
  const raw = Array.from({ length: 24 }, (_, h) => (h >= 6 && h < 18 ? Math.sin((Math.PI * (h + 0.5 - 6)) / 12) : 0));
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => v / total);
})();

export const STANDARD_CABLES_MM2 = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95];
const RHO_CU = 0.0175;

/** Smallest standard copper cable keeping voltage drop within `maxDropPct` (two conductors, out and back). */
export function cableSize(lengthM: number, amps: number, volts: number, maxDropPct = 3) {
  const needed = (2 * lengthM * amps * RHO_CU) / (volts * maxDropPct / 100);
  const size = STANDARD_CABLES_MM2.find((s) => s >= needed) ?? null;
  const dropPct = size ? ((2 * lengthM * amps * RHO_CU) / size / volts) * 100 : null;
  return { neededMm2: needed, sizeMm2: size, dropPct };
}

export type Sizing = ReturnType<typeof sizeSystem>;

export function sizeSystem(d: Design) {
  const battery = BATTERIES[d.chemistry];
  const daily = dailyWh(d.appliances);
  const essentialProfile = loadProfile(d.appliances, true);
  const outage = new Set(d.outageHours);
  // Energy the battery must supply per day: everything (off-grid) or essential loads during outages (backup).
  const fromBatteryPerDay = d.mode === "offgrid" ? daily : essentialProfile.reduce((s, wh, h) => s + (outage.has(h) ? wh : 0), 0);
  const batteryKwh = (fromBatteryPerDay / d.inverterEfficiency) * d.autonomyDays / (battery.dod * battery.efficiency) / 1000;
  const batteryAh = (batteryKwh * 1000) / d.systemVoltage;
  // Off-grid: the array must cover all daily energy in the worst month. Backup: it must recharge what the outage used.
  const energyFromSun = d.mode === "offgrid" ? daily / d.inverterEfficiency : fromBatteryPerDay / d.inverterEfficiency;
  const arrayWpNeeded = energyFromSun / (d.pshWorst * d.performanceRatio * battery.efficiency);
  const panels = Math.max(d.panelsInSeries, Math.ceil(arrayWpNeeded / d.panelWatts / d.panelsInSeries) * d.panelsInSeries);
  const arrayWp = panels * d.panelWatts;
  const controllerA = Math.ceil((arrayWp / d.systemVoltage) * 1.25);
  const coldVocString = d.panelVoc * (1 + (Math.abs(d.panelTempCoeffVoc) / 100) * (25 - d.coldestC)) * d.panelsInSeries;
  const vmpString = d.panelVmp * d.panelsInSeries;
  const simultaneousW = d.appliances.reduce((s, a) => s + a.watts * a.qty, 0);
  const largestSurge = Math.max(0, ...d.appliances.map((a) => a.watts * (a.surge - 1)));
  const inverterW = Math.ceil((simultaneousW * 1.25) / 100) * 100;
  const surgeW = simultaneousW + largestSurge;
  const batteryCurrentA = simultaneousW / d.inverterEfficiency / d.systemVoltage;
  const cable = cableSize(d.cableLengthM, Math.max(batteryCurrentA, controllerA), d.systemVoltage);
  const batteryFuseA = Math.ceil(Math.max(batteryCurrentA, controllerA) * 1.25);

  const issues: { level: "error" | "warning" | "tip"; message: string }[] = [];
  if (coldVocString > d.controllerMaxVoc) issues.push({ level: "error", message: `On a ${d.coldestC} °C morning the string's open-circuit voltage reaches ${coldVocString.toFixed(0)} V, above the controller's ${d.controllerMaxVoc} V limit. That destroys MPPT controllers: use fewer panels in series.` });
  if (vmpString < d.systemVoltage * 1.3) issues.push({ level: "warning", message: `The string's working voltage (${vmpString.toFixed(0)} V) is too close to the ${d.systemVoltage} V battery for an MPPT controller to charge well in heat. Put more panels in series.` });
  const suggestedV = simultaneousW > 3000 ? 48 : simultaneousW > 1000 ? 24 : 12;
  if (d.systemVoltage < suggestedV) issues.push({ level: "warning", message: `${simultaneousW} W of loads on ${d.systemVoltage} V means about ${batteryCurrentA.toFixed(0)} A: thick cables and large fuses. ${suggestedV} V is the usual choice for this size.` });
  if (!cable.sizeMm2) issues.push({ level: "error", message: `No standard cable keeps the voltage drop under 3 % at ${d.cableLengthM} m. Shorten the run or raise the system voltage.` });
  if (d.chemistry === "agm" && d.autonomyDays < 1) issues.push({ level: "tip", message: "Lead-acid batteries last longest when they are fully recharged every day; plan for at least one day of autonomy." });
  if (d.pshWorst > d.pshAverage) issues.push({ level: "error", message: "The worst-month sun hours cannot be higher than the average." });
  if (d.appliances.some((a) => a.surge >= 3 && a.watts >= 500)) issues.push({ level: "tip", message: "Large motors (pumps, compressors) have high start-up surges. Check the inverter's surge rating against them, or use a soft-start." });
  issues.push({ level: "tip", message: `Safety: fit a DC isolator on the array, a fuse or breaker of about ${batteryFuseA} A right at the battery positive, and earth the frame. A battery short can deliver thousands of amps.` });

  const cost = {
    panels: panels * d.prices.perPanel,
    battery: batteryKwh * d.prices.perBatteryKwh,
    controller: controllerA * d.prices.controllerPerAmp,
    inverter: (inverterW / 1000) * d.prices.inverterPerKw,
    installation: d.prices.installation,
  };
  const totalCost = Object.values(cost).reduce((a, b) => a + b, 0);
  const kwhPerYear = (Math.min(arrayWp * d.pshAverage * d.performanceRatio, d.mode === "offgrid" ? daily : fromBatteryPerDay) / 1000) * 365;
  const yearlySaving = kwhPerYear * d.costPerKwhNow;

  return {
    dailyWh: daily, fromBatteryPerDay, batteryKwh, batteryAh, arrayWpNeeded, panels, arrayWp, controllerA,
    coldVocString, vmpString, inverterW, surgeW, simultaneousW, batteryCurrentA, cable, batteryFuseA,
    issues, cost, totalCost, kwhPerYear, yearlySaving, paybackYears: yearlySaving > 0 ? totalCost / yearlySaving : null,
    battery,
  };
}

export type SimHour = { day: number; hour: number; pvWh: number; loadWh: number; gridWh: number; socPct: number; unmetWh: number; wastedWh: number };

/**
 * Simulate `days` days hour by hour at the given sun hours, starting with a full battery.
 * Backup mode: during grid hours the grid supplies loads (and charges the battery if allowed);
 * during outages only essential loads run, from PV then battery. Off-grid: PV and battery only.
 */
export function simulate(d: Design, s: Sizing, days = 7, psh = d.pshWorst) {
  const battery = BATTERIES[d.chemistry];
  const capacityWh = s.batteryKwh * 1000;
  const floorWh = capacityWh * (1 - battery.dod);
  let stored = capacityWh;
  const all = loadProfile(d.appliances), essential = loadProfile(d.appliances, true);
  const outage = new Set(d.outageHours);
  const hours: SimHour[] = [];
  const chargeLimitWh = s.controllerA * d.systemVoltage;
  for (let day = 0; day < days; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const pv = Math.min(s.arrayWp * psh * d.performanceRatio * SUN_SHAPE[hour], chargeLimitWh);
      const gridOn = d.mode === "backup" && !outage.has(hour);
      const loadWh = gridOn ? all[hour] : d.mode === "offgrid" ? all[hour] : essential[hour];
      let gridWh = 0, unmet = 0, wasted = 0;
      let dcNeed = gridOn ? 0 : loadWh / d.inverterEfficiency;
      if (gridOn) gridWh += loadWh;
      // PV first serves the load, then charges the battery.
      const pvToLoad = Math.min(pv, dcNeed);
      dcNeed -= pvToLoad;
      let surplus = pv - pvToLoad;
      const room = capacityWh - stored;
      const charge = Math.min(surplus * battery.efficiency, room);
      stored += charge;
      surplus -= charge / battery.efficiency;
      wasted += surplus;
      if (gridOn && d.gridCharging && stored < capacityWh) { const g = Math.min(capacityWh - stored, chargeLimitWh * battery.efficiency); stored += g; gridWh += g / battery.efficiency; }
      // Battery covers the rest down to its depth-of-discharge floor.
      const available = Math.max(0, stored - floorWh);
      const fromBattery = Math.min(available, dcNeed);
      stored -= fromBattery;
      dcNeed -= fromBattery;
      if (dcNeed > 1e-9) unmet = dcNeed * d.inverterEfficiency;
      hours.push({ day, hour, pvWh: pv, loadWh, gridWh, socPct: capacityWh ? (stored / capacityWh) * 100 : 0, unmetWh: unmet, wastedWh: wasted });
    }
  }
  const unmetWh = hours.reduce((a, h) => a + h.unmetWh, 0);
  const minSoc = Math.min(...hours.map((h) => h.socPct));
  const darkHours = hours.filter((h) => h.unmetWh > 0.5).length;
  return { hours, unmetWh, minSoc, darkHours };
}
