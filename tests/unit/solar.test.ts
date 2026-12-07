import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DESIGN, EXAMPLE_HOUSEHOLD, SUN_SHAPE, applianceProfile, cableSize, dailyWh, loadProfile, simulate, sizeSystem, type Design } from "../../src/lib/equipment/solar";

const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
const offgrid = (patch: Partial<Design> = {}): Design => ({ ...DEFAULT_DESIGN, mode: "offgrid", ...patch });

test("daily energy is watts × quantity × hours, and the hourly profile adds up to it", () => {
  const apps = [{ id: "x", name: "bulbs", watts: 10, qty: 5, hours: 4, period: "evening" as const, essential: true, surge: 1 }];
  assert.equal(dailyWh(apps), 200);
  near(applianceProfile(apps[0]).reduce((a, b) => a + b, 0), 200, 1e-9);
  near(loadProfile(EXAMPLE_HOUSEHOLD).reduce((a, b) => a + b, 0), dailyWh(EXAMPLE_HOUSEHOLD), 1e-6);
  near(SUN_SHAPE.reduce((a, b) => a + b, 0), 1, 1e-9, "sun shape sums to one day");
  assert.equal(SUN_SHAPE[2], 0, "no sun at 02:00");
});

test("off-grid sizing follows the standard formulas", () => {
  const apps = [{ id: "x", name: "load", watts: 100, qty: 1, hours: 10, period: "allday" as const, essential: true, surge: 1 }];
  const d = offgrid({ appliances: apps, chemistry: "lifepo4", autonomyDays: 2, systemVoltage: 24, pshWorst: 5, performanceRatio: 0.75, inverterEfficiency: 0.9, panelWatts: 400, panelsInSeries: 1 });
  const s = sizeSystem(d);
  assert.equal(s.dailyWh, 1000);
  // Battery: 1000 Wh / 0.9 inverter × 2 days / (0.8 DoD × 0.95) = 2924 Wh
  near(s.batteryKwh, (1000 / 0.9) * 2 / (0.8 * 0.95) / 1000, 1e-9);
  near(s.batteryAh, s.batteryKwh * 1000 / 24, 1e-9);
  // Array: 1000 / 0.9 / (5 × 0.75 × 0.95) = 311.9 Wp → one 400 W panel
  near(s.arrayWpNeeded, 1000 / 0.9 / (5 * 0.75 * 0.95), 1e-9);
  assert.equal(s.panels, 1);
  assert.equal(s.controllerA, Math.ceil(400 / 24 * 1.25));
});

test("lead-acid needs a bigger battery than LiFePO4 for the same job (50 % vs 80 % usable)", () => {
  const lfp = sizeSystem(offgrid({ chemistry: "lifepo4" })), agm = sizeSystem(offgrid({ chemistry: "agm" }));
  assert.ok(agm.batteryKwh > lfp.batteryKwh * 1.6);
});

test("cold mornings raise panel voltage: too many panels in series trips the controller limit", () => {
  const s = sizeSystem({ ...DEFAULT_DESIGN, panelsInSeries: 3, coldestC: 5, controllerMaxVoc: 150 });
  near(s.coldVocString, 49.5 * (1 + 0.0027 * 20) * 3, 1e-9);
  assert.ok(s.issues.some((i) => i.level === "error" && /controller/.test(i.message)), "3 × 49.5 V panels at 5 °C exceed 150 V");
  assert.ok(!sizeSystem({ ...DEFAULT_DESIGN, panelsInSeries: 2 }).issues.some((i) => i.level === "error" && /controller/.test(i.message)));
});

test("DC cable sizing keeps voltage drop under 3 %", () => {
  const c = cableSize(3, 50, 24);
  near(c.neededMm2, (2 * 3 * 50 * 0.0175) / (24 * 0.03), 1e-9);
  assert.equal(c.sizeMm2, 10);
  assert.ok(c.dropPct! <= 3);
  assert.equal(cableSize(200, 300, 12).sizeMm2, null, "impossible runs are reported, not hidden");
});

test("a correctly sized off-grid system survives a week in the worst month; an undersized one goes dark", () => {
  const d = offgrid();
  const s = sizeSystem(d);
  const good = simulate(d, s, 7);
  assert.equal(good.darkHours, 0, `unmet ${good.unmetWh} Wh`);
  assert.ok(good.minSoc >= 100 * (1 - 0.8) - 1e-6, "never below the depth-of-discharge floor");
  const small = simulate(d, { ...s, arrayWp: s.arrayWp / 3, batteryKwh: s.batteryKwh / 3 }, 7);
  assert.ok(small.darkHours > 0, "a third-size system cannot keep up");
});

test("backup mode: the battery carries essential loads through load-shedding and recharges from the grid", () => {
  const d = { ...DEFAULT_DESIGN, mode: "backup" as const };
  const s = sizeSystem(d);
  assert.ok(s.fromBatteryPerDay < dailyWh(d.appliances), "only essential loads during outages count");
  const r = simulate(d, s, 7);
  assert.equal(r.darkHours, 0);
  // Energy balance: what the battery holds can never exceed its capacity.
  assert.ok(r.hours.every((h) => h.socPct <= 100 + 1e-9 && h.socPct >= 0));
});

test("costs and payback are computed from the learner's own prices", () => {
  const s = sizeSystem(DEFAULT_DESIGN);
  near(s.totalCost, Object.values(s.cost).reduce((a, b) => a + b, 0), 1e-9);
  assert.ok(s.paybackYears !== null && s.paybackYears > 0);
  assert.equal(sizeSystem({ ...DEFAULT_DESIGN, costPerKwhNow: 0 }).paybackYears, null);
});
