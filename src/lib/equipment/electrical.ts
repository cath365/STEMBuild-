// Electrical installation lab: safe isolation, inspection & testing of final circuits, circuit
// design checks and motor calculations.
//
// STATUS: training simulation, PENDING REVIEW BY A REGISTERED ELECTRICIAN. Values follow
// IEC 60364-style practice as published in BS 7671 tables (copper resistances, type-B MCB maximum
// earth-fault loop impedance with Cmin = 0.95, 1 MΩ minimum insulation resistance at 500 V DC,
// RCD trip times, voltage-drop mV/A/m). Zambia's adopted wiring standard (ZABS) must be confirmed
// before this is used for anything other than practice. Never test live installations without
// supervision and training.

export const U0 = 230;          // nominal line-to-earth voltage (V), 50 Hz
export const CMIN = 0.95;       // voltage factor for maximum Zs

/** Copper conductor resistance at 20 °C (mΩ per metre). */
export const CU_MOHM_PER_M: Record<number, number> = { 1: 18.1, 1.5: 12.1, 2.5: 7.41, 4: 4.61, 6: 3.08, 10: 1.83 };
/** Twin-and-earth cable: protective conductor size for each live conductor size. */
export const CPC_FOR: Record<number, number> = { 1: 1, 1.5: 1, 2.5: 1.5, 4: 1.5, 6: 2.5, 10: 4 };
/** Twin-and-earth current capacity clipped direct (A), and voltage drop (mV/A/m). */
export const CABLE: Record<number, { iz: number; mvAm: number }> = { 1: { iz: 16, mvAm: 44 }, 1.5: { iz: 20, mvAm: 29 }, 2.5: { iz: 27, mvAm: 18 }, 4: { iz: 37, mvAm: 11 }, 6: { iz: 47, mvAm: 7.3 }, 10: { iz: 64, mvAm: 4.4 } };
/** Conductor resistance rises when the cable runs warm: multiply 20 °C values by 1.2 for Zs checks. */
export const TEMP_FACTOR = 1.2;

export const MCB_RATINGS = [6, 10, 16, 20, 32, 40] as const;
/** Type-B MCB trips magnetically at 5 × In, so max Zs = U0 × Cmin ÷ (5 × In). */
export const maxZsTypeB = (inA: number) => (U0 * CMIN) / (5 * inA);

// ───────────────────────────── Safe isolation ─────────────────────────────

export const ISOLATION_STEPS = [
  { id: "identify", label: "Identify the circuit (circuit chart, labels)" },
  { id: "warn", label: "Tell people affected that the supply will be off" },
  { id: "off", label: "Switch off the circuit's MCB" },
  { id: "lock", label: "Lock off the MCB and attach a warning tag; keep the key" },
  { id: "prove1", label: "Prove the voltage tester works on a known live source" },
  { id: "test", label: "Test dead at the work point: L–N, L–E, N–E" },
  { id: "prove2", label: "Prove the tester again on the known live source" },
] as const;
export type IsolationStep = (typeof ISOLATION_STEPS)[number]["id"];

/** Check an ordered list of steps against safe-isolation practice. */
export function checkIsolation(done: IsolationStep[]) {
  const order = ISOLATION_STEPS.map((s) => s.id);
  const missing = order.filter((s) => !done.includes(s));
  const outOfOrder = done.some((s, i) => i > 0 && order.indexOf(s) < order.indexOf(done[i - 1]));
  const problems: string[] = [];
  if (missing.length) problems.push(`Missing: ${missing.map((m) => ISOLATION_STEPS.find((s) => s.id === m)!.label).join("; ")}.`);
  if (outOfOrder) problems.push("Steps are out of order. In particular, the tester must be proved before AND after testing dead, and the circuit locked off before testing.");
  if (done.indexOf("test") >= 0 && done.indexOf("lock") > done.indexOf("test")) problems.push("You tested before locking off: someone could switch it back on while you work.");
  return { safe: !missing.length && !outOfOrder, problems };
}

// ───────────────────────────── Circuits and faults ─────────────────────────────

export type Fault = "none" | "reversed-polarity" | "open-cpc" | "insulation" | "too-long" | "slow-rcd" | "loose-neutral";
export const FAULT_INFO: Record<Fault, { label: string; remedy: string }> = {
  none: { label: "No fault: the circuit is satisfactory", remedy: "Complete the certificate and schedule of test results." },
  "reversed-polarity": { label: "Reversed polarity: the switch is in the neutral", remedy: "Re-terminate so the switch breaks the line conductor. The lampholder is live even when switched off: a shock hazard." },
  "open-cpc": { label: "Broken protective conductor (no earth to the fitting)", remedy: "Find and repair the CPC break (often a loose terminal at a box); re-test continuity before re-energising." },
  insulation: { label: "Damaged insulation between line and earth", remedy: "Find the damaged cable section (often a nail or screw through it) and replace it; never re-energise a circuit that fails insulation resistance." },
  "too-long": { label: "Earth-fault loop impedance too high for the MCB", remedy: "Shorten the run, use a larger cable, or a lower-rated / different protective device so it disconnects in time." },
  "slow-rcd": { label: "RCD trips too slowly", remedy: "Replace the RCD: a slow RCD may not prevent a fatal shock." },
  "loose-neutral": { label: "High-resistance (loose) neutral connection", remedy: "Re-make the neutral connection: loose neutrals overheat and cause fires and wrong voltages." },
};

export type Circuit = { id: string; name: string; mcb: number; csa: number; lengthM: number; ze: number; rcd: boolean; fault: Fault; loadA: number };

export type Readings = {
  r1r2: number | null;        // Ω, continuity of line + protective conductor (null = open circuit)
  rn: number;                 // Ω, neutral conductor end to end
  insulationMohm: number;     // MΩ at 500 V DC, line–earth
  polarityOk: boolean;
  zs: number | null;          // Ω, measured live
  rcdX1ms: number | null;     // trip time at 1 × IΔn
  rcdX5ms: number | null;     // trip time at 5 × IΔn
};

/** What a calibrated multifunction tester reads on this circuit. */
export function measure(c: Circuit): Readings {
  const r1 = (CU_MOHM_PER_M[c.csa] * c.lengthM) / 1000;
  const r2 = (CU_MOHM_PER_M[CPC_FOR[c.csa]] * c.lengthM) / 1000;
  const r1r2 = c.fault === "open-cpc" ? null : round(r1 + r2, 2);
  const rn = round(r1 + (c.fault === "loose-neutral" ? 1.8 : 0), 2);
  return {
    r1r2,
    rn,
    insulationMohm: c.fault === "insulation" ? 0.08 : 299,
    polarityOk: c.fault !== "reversed-polarity",
    zs: r1r2 === null ? null : round(c.ze + (r1 + r2) * TEMP_FACTOR, 2),
    rcdX1ms: c.rcd ? (c.fault === "slow-rcd" ? 420 : 24) : null,
    rcdX5ms: c.rcd ? (c.fault === "slow-rcd" ? 61 : 14) : null,
  };
}
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export type Verdict = { test: string; pass: boolean; detail: string };

/** Compare readings with the limits, as on a schedule of test results. */
export function assess(c: Circuit, r: Readings): Verdict[] {
  const zsMax = maxZsTypeB(c.mcb);
  const out: Verdict[] = [
    { test: "Continuity of protective conductor (R1+R2)", pass: r.r1r2 !== null, detail: r.r1r2 === null ? "Open circuit (>2000 Ω): the earth is broken." : `${r.r1r2.toFixed(2)} Ω (expected about ${(((CU_MOHM_PER_M[c.csa] + CU_MOHM_PER_M[CPC_FOR[c.csa]]) * c.lengthM) / 1000).toFixed(2)} Ω for ${c.lengthM} m of ${c.csa}/${CPC_FOR[c.csa]} mm²)` },
    { test: "Neutral conductor continuity", pass: r.rn <= ((CU_MOHM_PER_M[c.csa] * c.lengthM) / 1000) * 1.5 + 0.05, detail: `${r.rn.toFixed(2)} Ω (a sound conductor reads about the same as the line: ${((CU_MOHM_PER_M[c.csa] * c.lengthM) / 1000).toFixed(2)} Ω)` },
    { test: "Insulation resistance (500 V DC, L–E)", pass: r.insulationMohm >= 1, detail: `${r.insulationMohm >= 299 ? ">299" : r.insulationMohm} MΩ (minimum 1 MΩ)` },
    { test: "Polarity", pass: r.polarityOk, detail: r.polarityOk ? "Switches and protective devices are in the line conductor." : "The switch is in the neutral: the lampholder stays live when switched off." },
    { test: `Earth-fault loop impedance Zs (B${c.mcb})`, pass: r.zs !== null && r.zs <= zsMax, detail: r.zs === null ? "No reading: no earth path." : `${r.zs.toFixed(2)} Ω (maximum ${zsMax.toFixed(2)} Ω for a B${c.mcb} to disconnect within 0.4 s)` },
  ];
  if (c.rcd) out.push(
    { test: "RCD 30 mA at 1 × IΔn", pass: (r.rcdX1ms ?? 999) <= 300, detail: `${r.rcdX1ms} ms (maximum 300 ms)` },
    { test: "RCD 30 mA at 5 × IΔn", pass: (r.rcdX5ms ?? 999) <= 40, detail: `${r.rcdX5ms} ms (maximum 40 ms)` },
  );
  return out;
}

/** The order an electrician tests in: dead tests first (circuit isolated), then live tests. */
export const TEST_ORDER = ["continuity", "insulation", "polarity", "zs", "rcd"] as const;
export type TestId = (typeof TEST_ORDER)[number];
export const LIVE_TESTS: TestId[] = ["zs", "rcd"];

export function testOrderProblems(done: TestId[]) {
  const problems: string[] = [];
  const firstLive = done.findIndex((t) => LIVE_TESTS.includes(t));
  if (firstLive >= 0 && TEST_ORDER.filter((t) => !LIVE_TESTS.includes(t)).some((t) => !done.slice(0, firstLive).includes(t))) problems.push("You energised the circuit for live tests before completing the dead tests (continuity, insulation, polarity). A hidden fault could have made it dangerous.");
  if (done.includes("insulation") && done.includes("continuity") && done.indexOf("insulation") < done.indexOf("continuity")) problems.push("Test continuity before insulation resistance: an insulation test on a circuit with a broken CPC proves nothing about that part.");
  return problems;
}

// ───────────────────────────── Circuit design ─────────────────────────────

export function designCheck(loadA: number, mcb: number, csa: number, lengthM: number, ze: number, lighting: boolean) {
  const cable = CABLE[csa];
  const vdropV = (cable.mvAm * loadA * lengthM) / 1000;
  const vdropPct = (vdropV / U0) * 100;
  const limitPct = lighting ? 3 : 5;
  const zs = ze + ((CU_MOHM_PER_M[csa] + CU_MOHM_PER_M[CPC_FOR[csa]]) * lengthM / 1000) * TEMP_FACTOR;
  const checks = [
    { label: `Design current ≤ MCB rating (Ib ${loadA} A ≤ In ${mcb} A)`, pass: loadA <= mcb },
    { label: `MCB rating ≤ cable capacity (In ${mcb} A ≤ Iz ${cable.iz} A)`, pass: mcb <= cable.iz },
    { label: `Voltage drop ${vdropPct.toFixed(1)} % ≤ ${limitPct} % (${lighting ? "lighting" : "other circuits"})`, pass: vdropPct <= limitPct },
    { label: `Zs ${zs.toFixed(2)} Ω ≤ ${maxZsTypeB(mcb).toFixed(2)} Ω for a B${mcb}`, pass: zs <= maxZsTypeB(mcb) },
  ];
  return { vdropV, vdropPct, zs, checks, ok: checks.every((c) => c.pass) };
}

// ───────────────────────────── Motors ─────────────────────────────

/** Three-phase induction motor: full-load current from output power. I = P / (√3 · V · pf · η). */
export function motorCurrent(kw: number, lineV = 400, pf = 0.85, eff = 0.88) {
  return (kw * 1000) / (Math.sqrt(3) * lineV * pf * eff);
}

/** Starting current and torque, as a multiple of full load: DOL draws ~6–8×; star-delta a third of DOL. */
export function starting(flc: number, method: "dol" | "star-delta", dolMultiple = 7) {
  const dol = flc * dolMultiple;
  return method === "dol" ? { current: dol, torqueFraction: 1 } : { current: dol / 3, torqueFraction: 1 / 3 };
}

/** Capacitor bank (kVAr) to raise power factor from pf1 to pf2: Q = P(tan φ1 − tan φ2). */
export function pfCorrectionKvar(kw: number, pf1: number, pf2: number) {
  return kw * (Math.tan(Math.acos(pf1)) - Math.tan(Math.acos(pf2)));
}

export const DEFAULT_CIRCUITS: Circuit[] = [
  { id: "c1", name: "Lighting, ground floor", mcb: 6, csa: 1.5, lengthM: 28, ze: 0.35, rcd: true, fault: "none", loadA: 3 },
  { id: "c2", name: "Sockets, kitchen (radial)", mcb: 20, csa: 2.5, lengthM: 22, ze: 0.35, rcd: true, fault: "none", loadA: 16 },
];

/** Inspection jobs: same circuits with a hidden fault for the learner to find. */
export const JOBS: { id: string; title: string; circuit: Circuit }[] = [
  { id: "j1", title: "New lighting circuit, pre-handover check", circuit: { ...DEFAULT_CIRCUITS[0], fault: "none" } },
  { id: "j2", title: "Customer felt a tingle changing a bulb", circuit: { ...DEFAULT_CIRCUITS[0], fault: "reversed-polarity" } },
  { id: "j3", title: "Metal light fitting in a bathroom extension", circuit: { ...DEFAULT_CIRCUITS[0], fault: "open-cpc" } },
  { id: "j4", title: "Kitchen sockets trip the RCD after renovation", circuit: { ...DEFAULT_CIRCUITS[1], fault: "insulation" } },
  { id: "j5", title: "Long run to an outbuilding", circuit: { ...DEFAULT_CIRCUITS[1], name: "Sockets, workshop (radial)", mcb: 32, lengthM: 48, fault: "too-long" } },
  { id: "j6", title: "Periodic inspection of an older board", circuit: { ...DEFAULT_CIRCUITS[1], fault: "slow-rcd" } },
  { id: "j7", title: "Lights dim and a socket smells hot", circuit: { ...DEFAULT_CIRCUITS[1], fault: "loose-neutral" } },
];

/** The fault the readings point to (what a competent tester would conclude). */
export function diagnose(c: Circuit, r: Readings): Fault {
  const v = assess(c, r);
  const failed = (name: RegExp) => v.some((x) => name.test(x.test) && !x.pass);
  if (failed(/R1\+R2/)) return "open-cpc";
  if (failed(/Insulation/)) return "insulation";
  if (failed(/Polarity/)) return "reversed-polarity";
  if (failed(/Neutral/)) return "loose-neutral";
  if (failed(/Zs/)) return "too-long";
  if (failed(/RCD/)) return "slow-rcd";
  return "none";
}
