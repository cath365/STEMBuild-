// Distribution board designer: the calculations an electrician does before building a consumer
// unit or a small three-phase board. Any number of circuits; single- or three-phase supply; TN-S,
// TN-C-S or TT earthing; MCBs (curve B, C, D) or RCBOs; RCD groups; cable derating for ambient
// temperature and grouping; voltage drop; earth-fault loop impedance; fault level against the
// device breaking capacity; the adiabatic check on the protective conductor; maximum demand with
// diversity; phase balance and neutral current; RCD selectivity.
//
// STATUS: design aid for training, PENDING REVIEW BY A REGISTERED ELECTRICIAN. Table values follow
// BS 7671:2018+A2 (IEC 60364 family), as used in many Commonwealth countries; Zambia's adopted
// wiring standard (ZS 791, ZABS) must be confirmed before a design from this tool is installed.
// Every value below names the table it comes from so a reviewer can check it line by line.
// Final designs must be checked, signed and tested by a qualified person.

export const U0 = 230;            // V, line to earth
export const U_LINE = 400;        // V, line to line (three-phase)
export const CMIN = 0.95;         // voltage factor for maximum Zs (BS 7671 Appendix 3 / Table 41.3)
export const TEMP_FACTOR = 1.2;   // 20 °C conductor resistance → 70 °C operating (BS 7671 Appendix 3)
export const K_CPC = 115;         // adiabatic k, copper CPC in a 70 °C thermoplastic cable (Table 54.3)
export const RATINGS = [6, 10, 16, 20, 25, 32, 40, 50, 63] as const;

export type Earthing = "TN-S" | "TN-C-S" | "TT";
export type Curve = "B" | "C" | "D";
export type RcdType = "AC" | "A" | "F" | "B";
export type CableType = "TE" | "SC";       // flat twin-and-earth (6242Y) | single cores in conduit/trunking (6491X)
export type TeMethod = "C" | "A" | "100" | "101" | "102" | "103";
export type ScMethod = "A" | "B";
export type Method = TeMethod | ScMethod;
export type Kind = "lighting" | "sockets" | "cooker" | "water-heater" | "motor" | "aircon" | "ev" | "fixed";
export type Phase = "L1" | "L2" | "L3" | "3P";

export const KIND_LABEL: Record<Kind, string> = {
  lighting: "Lighting", sockets: "Socket outlets", cooker: "Cooker / stove", "water-heater": "Water heater (geyser)",
  motor: "Motor / pump", aircon: "Air conditioner", ev: "EV charger", fixed: "Other fixed load",
};
export const METHOD_LABEL: Record<Method, string> = {
  C: "C: clipped direct to a wall or tray",
  A: "A: in conduit in a thermally insulated wall",
  B: "B: in conduit or trunking on a wall",
  "100": "100: above a plasterboard ceiling, insulation ≤ 100 mm",
  "101": "101: above a plasterboard ceiling, insulation > 100 mm",
  "102": "102: in a stud wall with insulation, touching the inner wall",
  "103": "103: in a stud wall with insulation, not touching the wall",
};
export const TE_METHODS: TeMethod[] = ["C", "A", "100", "101", "102", "103"];
export const SC_METHODS: ScMethod[] = ["A", "B"];

// ───────────────────────────── Cable tables ─────────────────────────────

/** Copper conductor resistance at 20 °C, mΩ/m (BS 7671 On-Site Guide Table I1 / GN3). */
export const R20: Record<number, number> = { 1: 18.1, 1.5: 12.1, 2.5: 7.41, 4: 4.61, 6: 3.08, 10: 1.83, 16: 1.15, 25: 0.727 };
/** Twin-and-earth: the protective conductor inside each size of cable. */
export const TE_CPC: Record<number, number> = { 1: 1, 1.5: 1, 2.5: 1.5, 4: 1.5, 6: 2.5, 10: 4, 16: 6 };

/** BS 7671 Table 4D5, column by reference method: 70 °C thermoplastic flat twin-and-earth, current-carrying capacity It (A). */
const TE_IT: Record<TeMethod, Record<number, number>> = {
  C: { 1: 16, 1.5: 20, 2.5: 27, 4: 37, 6: 47, 10: 64, 16: 85 },
  A: { 1: 11.5, 1.5: 14.5, 2.5: 20, 4: 26, 6: 32, 10: 44, 16: 57 },
  "100": { 1: 13, 1.5: 16, 2.5: 21, 4: 27, 6: 34, 10: 45, 16: 57 },
  "101": { 1: 10.5, 1.5: 13, 2.5: 17, 4: 22, 6: 27, 10: 36, 16: 46 },
  "102": { 1: 13, 1.5: 16, 2.5: 21, 4: 27, 6: 35, 10: 47, 16: 63 },
  "103": { 1: 8, 1.5: 10, 2.5: 13.5, 4: 17.5, 6: 23.5, 10: 32, 16: 42.5 },
};
/** Table 4D5 voltage drop, mV/A/m. */
const TE_MVAM: Record<number, number> = { 1: 44, 1.5: 29, 2.5: 18, 4: 11, 6: 7.3, 10: 4.4, 16: 2.8 };

/** BS 7671 Table 4D1A: 70 °C thermoplastic single-core cables in conduit/trunking. [2 cables single-phase, 3–4 cables three-phase]. */
const SC_IT: Record<ScMethod, [Record<number, number>, Record<number, number>]> = {
  A: [{ 1: 11, 1.5: 14.5, 2.5: 19.5, 4: 26, 6: 34, 10: 46, 16: 61, 25: 80 }, { 1: 10.5, 1.5: 13.5, 2.5: 18, 4: 24, 6: 31, 10: 42, 16: 56, 25: 73 }],
  B: [{ 1: 13.5, 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101 }, { 1: 12, 1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89 }],
};
/** Table 4D1B voltage drop, mV/A/m (impedance z column for 16 and 25 mm²). [single-phase, three-phase]. */
const SC_MVAM: [Record<number, number>, Record<number, number>] = [
  { 1: 44, 1.5: 29, 2.5: 18, 4: 11, 6: 7.3, 10: 4.4, 16: 2.8, 25: 1.8 },
  { 1: 38, 1.5: 25, 2.5: 15, 4: 9.5, 6: 6.4, 10: 3.8, 16: 2.4, 25: 1.55 },
];

/** Table 4B1: ambient temperature factor Ca for 70 °C thermoplastic insulation. The next higher listed temperature is used. */
const CA: [number, number][] = [[25, 1.03], [30, 1], [35, 0.94], [40, 0.87], [45, 0.79], [50, 0.71], [55, 0.61], [60, 0.5]];
export function ambientFactor(c: number) {
  const row = CA.find(([t]) => c <= t);
  return row ? row[1] : 0;
}
/** Table 4C1: grouping factor Cg. Row 1 (bunched, enclosed) and row 4 (single layer on a wall) for clipped cables. */
const CG_BUNCHED = [1, 1, 0.8, 0.7, 0.65, 0.6, 0.57, 0.54, 0.52, 0.5];
const CG_SINGLE_LAYER = [1, 1, 0.85, 0.79, 0.75, 0.73, 0.72, 0.72, 0.71, 0.7];
export function groupingFactor(circuits: number, method: Method) {
  const n = Math.max(1, Math.round(circuits));
  if (method === "C") return CG_SINGLE_LAYER[Math.min(n, 9)];
  if (n <= 9) return CG_BUNCHED[n];
  return n <= 12 ? 0.45 : n <= 16 ? 0.41 : 0.38;
}

export const sizesFor = (cable: CableType) => Object.keys(cable === "TE" ? TE_MVAM : SC_MVAM[0]).map(Number).sort((a, b) => a - b);
export const methodsFor = (cable: CableType): Method[] => (cable === "TE" ? TE_METHODS : SC_METHODS);

/** Tabulated current-carrying capacity It, or null if the table has no such cable. */
export function tabulatedIt(cable: CableType, method: Method, csa: number, threePhase: boolean): number | null {
  if (cable === "TE") return threePhase ? null : TE_IT[method as TeMethod]?.[csa] ?? null;
  return SC_IT[method as ScMethod]?.[threePhase ? 1 : 0][csa] ?? null;
}
export function mvAm(cable: CableType, csa: number, threePhase: boolean): number | null {
  if (cable === "TE") return threePhase ? null : TE_MVAM[csa] ?? null;
  return SC_MVAM[threePhase ? 1 : 0][csa] ?? null;
}

// ───────────────────────────── Protective devices ─────────────────────────────

/** Magnetic (instantaneous) trip multiple of In: B 5, C 10, D 20 (upper limits, BS EN 60898). */
export const MAG_MULTIPLE: Record<Curve, number> = { B: 5, C: 10, D: 20 };
/** Lower edge of the magnetic band: B 3, C 5, D 10. A starting current above it can trip the breaker. */
export const MAG_LOW: Record<Curve, number> = { B: 3, C: 5, D: 10 };
/** BS 7671 Table 41.3: maximum Zs for 0.4 s (and 5 s) disconnection = U0 × Cmin ÷ Ia. */
export const maxZs = (curve: Curve, inA: number) => (U0 * CMIN) / (MAG_MULTIPLE[curve] * inA);
/** Table 41.5: maximum Zs when an RCD gives fault protection (U ≤ 50 V touch voltage). */
export const maxZsRcd = (ma: number) => 50 / (ma / 1000);

// ───────────────────────────── Data model ─────────────────────────────

export type RcdDef = { id: string; label: string; ma: 30 | 100 | 300; type: RcdType; ratingA: number; delayed: boolean };
export type Premises = "dwelling" | "commercial";
export type Supply = {
  premises: Premises;  // changes the diversity allowances and where 30 mA protection is required
  phases: 1 | 3;
  earthing: Earthing;
  ze: number;          // Ω, external earth-fault loop impedance (TN); for TT the supply's loop is not the fault path
  ra: number;          // Ω, installation earth electrode resistance (TT)
  pfcKa: number;       // kA, prospective fault current at the origin (measured or from the supply company)
  mainFuseA: number;   // A, supply fuse / cut-out rating
  mainSwitchA: number; // A
  mainRcd: RcdDef | null; // an RCD at the origin (usual in TT: 100 mA time-delayed)
};
export type CircuitDesign = {
  id: string;
  name: string;
  kind: Kind;
  powerKw: number;
  pf: number;
  phase: Phase;
  lengthM: number;
  cable: CableType;
  method: Method;
  csa: number;
  cpc: number;          // mm² (fixed by the cable for twin-and-earth)
  ambientC: number;
  grouped: number;      // number of circuits run together (including this one)
  inWall: boolean;      // concealed in a wall less than 50 mm deep, without mechanical protection
  bathroom: boolean;    // supplies a location containing a bath or shower
  device: "MCB" | "RCBO";
  curve: Curve;
  ratingA: number;
  icnKa: 6 | 10;
  rcdId: string | null; // MCB: the board RCD it sits behind (split load); RCBO: ignored
  rcboMa: 30 | 100;
  rcboType: RcdType;
};
export type Board = { supply: Supply; rcds: RcdDef[]; ways: number; circuits: CircuitDesign[] };

export type Level = "fail" | "warn" | "ok";
export type Check = { id: string; label: string; level: Level; detail: string; ref: string };

export const isThreePhase = (c: CircuitDesign) => c.phase === "3P";
export const cpcFor = (c: Pick<CircuitDesign, "cable" | "csa" | "cpc">) => (c.cable === "TE" ? TE_CPC[c.csa] ?? c.cpc : c.cpc);

/** Design current Ib (A) from the load: single-phase P/(U0·pf); three-phase P/(√3·U·pf). */
export function designCurrent(c: Pick<CircuitDesign, "powerKw" | "pf" | "phase">) {
  const w = c.powerKw * 1000, pf = c.pf > 0 ? c.pf : 1;
  return c.phase === "3P" ? w / (Math.sqrt(3) * U_LINE * pf) : w / (U0 * pf);
}

/** The RCD protecting a circuit, if any: its own (RCBO), the board group it sits behind, or the origin RCD. */
export function rcdFor(b: Board, c: CircuitDesign): RcdDef | null {
  if (c.device === "RCBO") return { id: `${c.id}-rcbo`, label: "RCBO", ma: c.rcboMa, type: c.rcboType, ratingA: c.ratingA, delayed: false };
  const g = c.rcdId ? b.rcds.find((r) => r.id === c.rcdId) : undefined;
  return g ?? b.supply.mainRcd;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const f = (n: number, d = 2) => n.toFixed(d);

export type CircuitResult = {
  ib: number; it: number | null; ca: number; cg: number; iz: number | null;
  vdropV: number | null; vdropPct: number | null; vdLimit: number;
  r1r2: number | null; zs: number | null;
  zsMax: number; // the limit that applies: the RCD's in a TT system, otherwise the breaker's
  faultA: number | null; cpcMin: number | null;
  rcd: RcdDef | null; checks: Check[]; level: Level;
};

// ───────────────────────────── Circuit checks ─────────────────────────────

export function checkCircuit(b: Board, c: CircuitDesign): CircuitResult {
  const three = isThreePhase(c), s = b.supply;
  const ib = designCurrent(c);
  const it = tabulatedIt(c.cable, c.method, c.csa, three);
  const ca = ambientFactor(c.ambientC), cg = groupingFactor(c.grouped, c.method);
  const iz = it === null ? null : it * ca * cg;
  const mv = mvAm(c.cable, c.csa, three);
  const vdropV = mv === null ? null : (mv * ib * c.lengthM) / 1000;
  const vdropPct = vdropV === null ? null : (vdropV / (three ? U_LINE : U0)) * 100;
  const vdLimit = c.kind === "lighting" ? 3 : 5;
  const cpc = cpcFor(c);
  const rr = R20[c.csa] !== undefined && R20[cpc] !== undefined ? ((R20[c.csa] + R20[cpc]) * c.lengthM) / 1000 : null;
  const tt = s.earthing === "TT";
  const zs = rr === null ? null : (tt ? s.ra : s.ze) + rr * TEMP_FACTOR;
  const zsMax = maxZs(c.curve, c.ratingA);
  const rcd = rcdFor(b, c);
  const checks: Check[] = [];
  const add = (id: string, label: string, level: Level, detail: string, ref: string) => checks.push({ id, label, level, detail, ref });

  // Cable exists in the table for this method
  if (it === null) {
    add("cable", "Cable and installation method", "fail", c.cable === "TE" && three ? "Twin-and-earth is single-phase only: use single cores in conduit (or SWA) for a three-phase circuit." : `No ${c.csa} mm² in the table for method ${c.method}.`, "Appendix 4");
  }
  if (ca === 0) add("ambient", "Ambient temperature", "fail", `${c.ambientC} °C is above the 60 °C limit of the table for 70 °C thermoplastic cable: use heat-resistant cable.`, "Table 4B1");

  // 1. Ib ≤ In
  add("ib-in", `Design current ≤ breaker rating (Ib ${f(ib, 1)} A ≤ In ${c.ratingA} A)`, ib <= c.ratingA ? "ok" : "fail",
    ib <= c.ratingA ? "The breaker carries the full load without tripping." : "The breaker will trip under normal load. Choose a larger breaker (and the cable to match), or split the load.", "433.1.1 (i)");
  // 2. In ≤ Iz (overload protection of the cable)
  if (iz !== null) add("in-iz", `Breaker rating ≤ derated cable capacity (In ${c.ratingA} A ≤ Iz ${f(iz, 1)} A)`, c.ratingA <= iz ? "ok" : "fail",
    `Iz = It ${it} A × Ca ${ca} (${c.ambientC} °C) × Cg ${cg} (${c.grouped} circuit${c.grouped > 1 ? "s" : ""} grouped) = ${f(iz, 1)} A. ${c.ratingA <= iz ? "The cable is protected against overload." : "The cable can overheat before the breaker trips: a fire risk. Use a bigger cable, reduce grouping, or route it away from heat."}`, "433.1.1 (ii), Appendix 4");
  // Smallest conductor allowed for the job, whatever its current
  const minCsa = c.kind === "lighting" ? 1 : 1.5;
  if (c.csa < minCsa) add("min-csa", `Conductor ${c.csa} mm² ≥ ${minCsa} mm²`, "fail", "Fixed power circuits need at least 1.5 mm² copper for mechanical strength, even when a thinner cable could carry the current.", "524.1, Table 52.3");
  // 3. Voltage drop
  if (vdropPct !== null) add("vd", `Voltage drop ${f(vdropPct, 1)} % ≤ ${vdLimit} %`, vdropPct <= vdLimit ? "ok" : "fail",
    `${f(vdropV!, 1)} V over ${c.lengthM} m at ${f(ib, 1)} A (${mv} mV/A/m). Limit ${vdLimit} % for ${c.kind === "lighting" ? "lighting" : "other uses"}, from the origin: leave room for any sub-main.`, "525, Appendix 4 §6.4");
  // 4. Fault protection: automatic disconnection
  if (zs !== null) {
    if (tt) {
      const ok = rcd !== null && s.ra * (rcd.ma / 1000) <= 50;
      add("ads", "Fault protection (TT): RCD with RA × IΔn ≤ 50 V", ok ? (s.ra > 200 ? "warn" : "ok") : "fail",
        rcd === null ? "In a TT system the breaker alone cannot clear an earth fault: this circuit needs an RCD." : `RA ${s.ra} Ω × ${rcd.ma} mA = ${f(s.ra * rcd.ma / 1000, 1)} V${ok ? " ≤ 50 V." : " > 50 V: improve the earth electrode."}${s.ra > 200 ? " An electrode above 200 Ω may not be stable (soil drying out): improve it." : ""}`, "411.5.3");
    } else if (zs <= zsMax) {
      add("ads", `Earth-fault loop impedance Zs ${f(zs)} Ω ≤ ${f(zsMax)} Ω (${c.curve}${c.ratingA})`, "ok", `Ze ${s.ze} Ω + (R1+R2) ${f(rr!)} Ω × ${TEMP_FACTOR} for the conductor at operating temperature. The breaker disconnects an earth fault within 0.4 s.`, "411.4.4, Table 41.3");
    } else if (rcd && zs <= maxZsRcd(rcd.ma)) {
      add("ads", `Zs ${f(zs)} Ω > ${f(zsMax)} Ω for the ${c.curve}${c.ratingA}: relying on the RCD`, "warn", `The breaker will not disconnect an earth fault in time. The ${rcd.ma} mA RCD gives fault protection (Zs ≤ ${f(maxZsRcd(rcd.ma), 0)} Ω), which is permitted, but a larger cable or a shorter run is better practice.`, "411.4.5, Table 41.5");
    } else {
      add("ads", `Earth-fault loop impedance Zs ${f(zs)} Ω > ${f(zsMax)} Ω (${c.curve}${c.ratingA})`, "fail", "An earth fault would not be cleared within 0.4 s: a shock risk on every metal part. Use a larger cable or CPC, a lower rating or curve B, or protect the circuit with an RCD.", "411.4.4, Table 41.3");
    }
  }
  // 5. Breaking capacity against the prospective fault current
  const pfcOk = s.pfcKa <= c.icnKa;
  const conditional = !pfcOk && s.pfcKa <= 16 && s.mainFuseA <= 100 && s.phases === 1;
  add("icn", `Breaking capacity ${c.icnKa} kA ≥ fault level ${s.pfcKa} kA`, pfcOk ? "ok" : conditional ? "warn" : "fail",
    pfcOk ? "The breaker can safely interrupt the largest fault at the board." : conditional ? "Above the breaker's own rating. A domestic consumer unit built and tested to BS EN 61439-3 with a supply fuse ≤ 100 A has a 16 kA conditional rating: confirm that the enclosure and devices are one tested combination." : "The breaker could explode or weld shut on a close fault. Use 10 kA devices or a back-up fuse, after measuring the fault level.", "434.5.1, 536.4");
  // 6. Adiabatic check on the CPC
  let faultA: number | null = null, cpcMin: number | null = null;
  if (zs !== null && !tt) {
    faultA = U0 / zs;
    const ia = MAG_MULTIPLE[c.curve] * c.ratingA;
    if (faultA >= ia) {
      cpcMin = Math.sqrt(faultA * faultA * 0.1) / K_CPC;
      add("adiabatic", `Protective conductor ${cpc} mm² against ${f(cpcMin)} mm² (adiabatic)`, cpc >= cpcMin ? "ok" : "warn",
        `S = √(I²t) ÷ k with I = ${f(faultA, 0)} A, t = 0.1 s and k = ${K_CPC}. ${cpc >= cpcMin ? "The earth conductor survives the fault." : "A breaker trips faster than 0.1 s at this current, so this simple check is too strict here: confirm k²S² against the maker's let-through energy (I²t)."}`, "543.1.3, Table 54.3");
    }
  }
  // 7. RCD additional protection where it is required
  const needs30: string[] = [];
  if (c.kind === "sockets" && c.ratingA <= 32) needs30.push("socket outlets rated up to 32 A");
  if (c.kind === "lighting" && s.premises === "dwelling") needs30.push("lighting in a dwelling");
  if (c.inWall) needs30.push("cable concealed in a wall less than 50 mm deep");
  if (c.bathroom) needs30.push("a location with a bath or shower");
  if (c.kind === "ev") needs30.push("an EV charge point");
  if (needs30.length) {
    const ok = rcd !== null && rcd.ma <= 30;
    add("rcd30", "30 mA RCD additional protection", ok ? "ok" : "fail", ok ? `Protected by a ${rcd!.ma} mA ${rcd!.label}.` : `Required for ${needs30.join(", ")}.`, "411.3.3, 411.3.4, 522.6.202, 701.411.3.3, 722.531.3.101");
  }
  // 8. RCD type
  if (rcd) {
    const dcRisk = ["ev", "aircon", "motor", "sockets", "lighting"].includes(c.kind);
    if (c.kind === "ev" && rcd.type !== "B") add("rcd-type", `RCD type ${rcd.type} for an EV charger`, "warn", "Charge points can leak smooth DC that blinds type A and AC RCDs. Use type B, or type A with a 6 mA DC detecting device (RDC-DD) in the charger.", "722.531.3.101");
    else if (rcd.type === "AC" && dcRisk) add("rcd-type", "RCD type AC", "warn", "Type AC only sees pure AC leakage. LED drivers, inverter air conditioners, variable-speed pumps and phone chargers leak pulsating DC: use type A (or F for variable-speed motors).", "531.3.3");
  }
  // 9. Motor starting against the magnetic trip
  if (c.kind === "motor" || c.kind === "aircon") {
    const start = ib * 6;
    const trips = start > MAG_LOW[c.curve] * c.ratingA;
    add("start", `Starting current ≈ ${f(start, 0)} A (6 × Ib) against curve ${c.curve}`, trips ? "warn" : "ok",
      trips ? `It exceeds ${MAG_LOW[c.curve]} × In = ${MAG_LOW[c.curve] * c.ratingA} A, where a curve ${c.curve} can trip on start-up. Use curve C or D, or a soft starter (then recheck Zs: curves C and D need a lower Zs).` : "Direct-on-line start should not trip the breaker.", "533.1, Table 41.3");
  }
  const level: Level = checks.some((x) => x.level === "fail") ? "fail" : checks.some((x) => x.level === "warn") ? "warn" : "ok";
  return { ib, it, ca, cg, iz, vdropV, vdropPct, vdLimit, r1r2: rr === null ? null : r2(rr), zs: zs === null ? null : r2(zs), zsMax: tt && rcd ? maxZsRcd(rcd.ma) : zsMax, faultA, cpcMin, rcd, checks, level };
}

// ───────────────────────────── Board-level checks ─────────────────────────────

/**
 * Allowance for diversity (On-Site Guide Table A2 style), per category, from the design currents.
 * Dwelling: lighting 66 %; cooker 10 A + 30 % of the rest; sockets 100 % of the largest + 40 % of the others.
 * Shops and offices: lighting 90 %; cooking 100 / 80 / 60 %; sockets 100 % of the largest + 50 % of the others.
 * Motors 100 / 80 / 60 % (no diversity in a dwelling). Water heaters (thermostatic), EV chargers and other fixed loads: no diversity.
 */
export function demandWithDiversity(items: { kind: Kind; ib: number }[], premises: Premises = "dwelling") {
  const home = premises === "dwelling";
  const by = (...kinds: Kind[]) => items.filter((i) => kinds.includes(i.kind)).map((i) => i.ib).sort((a, b) => b - a);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const steps = (xs: number[]) => sum(xs.map((x, i) => x * (i === 0 ? 1 : i === 1 ? 0.8 : 0.6)));
  const parts = {
    Lighting: sum(by("lighting")) * (home ? 0.66 : 0.9),
    Cooking: home ? sum(by("cooker").map((x) => Math.min(x, 10) + Math.max(0, x - 10) * 0.3)) : steps(by("cooker")),
    Sockets: sum(by("sockets").map((x, i) => x * (i === 0 ? 1 : home ? 0.4 : 0.5))),
    "Water heating": sum(by("water-heater")),
    "Motors and cooling": home ? sum(by("motor", "aircon")) : steps(by("motor", "aircon")),
    "EV charging": sum(by("ev")),
    "Other fixed": sum(by("fixed")),
  };
  return { parts, total: sum(Object.values(parts)) };
}

export type BoardResult = {
  circuits: { c: CircuitDesign; r: CircuitResult }[];
  phaseDemand: Record<"L1" | "L2" | "L3", number>;
  demandParts: ReturnType<typeof demandWithDiversity>["parts"];
  maxDemandA: number;
  neutralA: number | null;
  imbalancePct: number | null;
  modules: number;
  checks: Check[];
  level: Level;
};

export function checkBoard(b: Board): BoardResult {
  const s = b.supply;
  const circuits = b.circuits.map((c) => ({ c, r: checkCircuit(b, c) }));
  const phases = ["L1", "L2", "L3"] as const;
  const onPhase = (p: (typeof phases)[number]) => circuits.filter(({ c }) => c.phase === p || c.phase === "3P" || s.phases === 1).map(({ c, r }) => ({ kind: c.kind, ib: r.ib }));
  const perPhase = s.phases === 1 ? { L1: demandWithDiversity(onPhase("L1"), s.premises), L2: null, L3: null } : { L1: demandWithDiversity(onPhase("L1"), s.premises), L2: demandWithDiversity(onPhase("L2"), s.premises), L3: demandWithDiversity(onPhase("L3"), s.premises) };
  const phaseDemand = { L1: perPhase.L1.total, L2: perPhase.L2?.total ?? 0, L3: perPhase.L3?.total ?? 0 };
  const maxDemandA = Math.max(phaseDemand.L1, phaseDemand.L2, phaseDemand.L3);
  const checks: Check[] = [];
  const add = (id: string, label: string, level: Level, detail: string, ref: string) => checks.push({ id, label, level, detail, ref });

  if (s.phases === 1 && circuits.some(({ c }) => c.phase === "3P")) add("3p-on-1p", "Three-phase circuit on a single-phase supply", "fail", "A three-phase load needs a three-phase supply. Change the supply or the circuit.", "313.1");

  // Maximum demand against the supply
  add("md", `Maximum demand ${f(maxDemandA, 1)} A ≤ supply fuse ${s.mainFuseA} A${s.phases === 3 ? " per phase" : ""}`, maxDemandA <= s.mainFuseA ? (maxDemandA > 0.9 * s.mainFuseA ? "warn" : "ok") : "fail",
    maxDemandA <= s.mainFuseA ? `With diversity (On-Site Guide Table A2). ${maxDemandA > 0.9 * s.mainFuseA ? "Little room left for future loads: consider load management or a larger supply." : ""}` : "The supply fuse will blow at peak times. Ask the supply company for a larger supply, move to three-phase, or manage loads (e.g. a geyser timer).", "311.1, 132.6");
  if (s.mainSwitchA < s.mainFuseA) add("main-switch", `Main switch ${s.mainSwitchA} A ≥ supply fuse ${s.mainFuseA} A`, "fail", "The main switch is not protected against overload by the supply fuse. Fit a main switch rated at least as high as the supply fuse.", "536.4.1");

  // Phase balance and neutral current (three-phase)
  let neutralA: number | null = null, imbalancePct: number | null = null;
  if (s.phases === 3) {
    const single = (p: string) => circuits.filter(({ c }) => c.phase === p).reduce((a, { r }) => a + r.ib, 0);
    const [a, bb, cc] = phases.map(single);
    // Phasor sum of in-phase single-phase currents 120° apart: |Ia + Ib∠−120° + Ic∠120°|
    neutralA = Math.sqrt(a * a + bb * bb + cc * cc - a * bb - bb * cc - cc * a);
    const vals = phases.map((p) => phaseDemand[p]), avg = (vals[0] + vals[1] + vals[2]) / 3;
    imbalancePct = avg > 0 ? ((Math.max(...vals) - Math.min(...vals)) / avg) * 100 : 0;
    add("balance", `Phase balance: L1 ${f(phaseDemand.L1, 1)} A · L2 ${f(phaseDemand.L2, 1)} A · L3 ${f(phaseDemand.L3, 1)} A`, imbalancePct > 25 ? "warn" : "ok",
      `Spread ${f(imbalancePct, 0)} % of the average; neutral carries about ${f(neutralA, 1)} A with every single-phase load on. ${imbalancePct > 25 ? "Move single-phase circuits to the lightly loaded phases." : "Well balanced."}`, "Good practice (314, 524.2)");
  }

  // Entered fault level cannot be below the earth-fault current the supply can deliver
  if (s.earthing !== "TT" && s.ze > 0 && s.pfcKa * 1000 < U0 / s.ze) add("pfc", `Fault level ${s.pfcKa} kA is too low for Ze ${s.ze} Ω`, "warn", `Ze alone allows ${f(U0 / s.ze / 1000)} kA to earth, and the fault level is the larger of the line-neutral and line-earth values. Measure both again.`, "434.1");

  // RCD ratings: an RCD has no overload trip, so it must be covered without relying on diversity alone
  const behind = (id: string) => circuits.filter(({ c }) => c.device === "MCB" && c.rcdId === id);
  for (const g of b.rcds) {
    const on = behind(g.id);
    const load = (pick: (x: (typeof circuits)[number]) => number) => s.phases === 1 ? on.reduce((a, x) => a + pick(x), 0) : Math.max(...phases.map((p) => on.filter(({ c }) => c.phase === p || c.phase === "3P").reduce((a, x) => a + pick(x), 0)));
    const ratings = load(({ c }) => c.ratingA), current = load(({ r }) => r.ib);
    const covered = g.ratingA >= Math.min(ratings, s.mainFuseA);
    add(`rcd-${g.id}`, `${g.label}: ${g.ratingA} A rating, ${on.length} circuit${on.length === 1 ? "" : "s"} behind it`, covered ? "ok" : current <= g.ratingA ? "warn" : "fail",
      covered ? "Protected against overload by the supply fuse or by the breakers behind it." : `The breakers behind it add up to ${ratings} A and the supply fuse is ${s.mainFuseA} A, so nothing stops this RCD being overloaded. Fit one rated at least ${Math.min(ratings, s.mainFuseA)} A, or move circuits.`, "536.4.202");
  }
  if (s.mainRcd) {
    const m = s.mainRcd;
    if (m.ratingA < s.mainFuseA) add("main-rcd", `Origin RCD ${m.ratingA} A ≥ supply fuse ${s.mainFuseA} A`, "fail", "The RCD at the origin can be overloaded. Fit one rated at least as high as the supply fuse.", "536.4.202");
    // Selectivity with every RCD or RCBO downstream
    const below = [...new Set(circuits.map(({ r }) => r.rcd).filter((r): r is RcdDef => r !== null && r !== m).map((r) => r.ma))];
    if (below.length) {
      const good = m.delayed && m.ma >= 3 * Math.max(...below);
      add("selectivity", `Selectivity: ${m.ma} mA${m.delayed ? " type S" : ""} origin RCD above ${Math.max(...below)} mA`, good ? "ok" : "fail", good ? "A fault on one circuit trips only its own RCD." : "One fault can trip the whole installation. The origin RCD must be time-delayed (type S) and at least 3 × the IΔn of the RCDs below it.", "536.4.1.4");
    }
  }
  const unprotected = circuits.filter(({ c }) => c.rcdId && c.device === "MCB" && !b.rcds.some((r) => r.id === c.rcdId));
  if (unprotected.length) add("rcd-missing", "Circuits on an RCD that is not in the board", "fail", unprotected.map(({ c }) => c.name).join(", "), "411.3.3");

  // Avoiding inconvenience: all lighting lost on one RCD trip
  const lights = circuits.filter(({ c }) => c.kind === "lighting");
  if (lights.length >= 2) {
    const sources = new Set(lights.map(({ c, r }) => (c.device === "RCBO" ? c.id : r.rcd?.id ?? "none")));
    if (sources.size === 1 && !sources.has("none")) add("lighting-split", "All lighting circuits on one RCD", "warn", "One fault anywhere on that RCD leaves the whole home dark. Put lighting circuits on different RCDs, or use RCBOs.", "314.1, 314.2");
  }

  // Board size: DIN modules
  const poles = s.phases === 3 ? 4 : 2; // main switch and RCDs: 2-pole, or 4-pole on three-phase
  const modules = poles + b.rcds.length * poles + (s.mainRcd ? poles : 0) + b.circuits.reduce((n, c) => n + (c.phase === "3P" ? (c.device === "RCBO" ? 4 : 3) : 1), 0);
  add("ways", `${modules} DIN modules needed, board has ${b.ways}`, modules <= b.ways ? (b.ways - modules < 2 ? "warn" : "ok") : "fail", modules <= b.ways ? (b.ways - modules < 2 ? "Leave spare ways for future circuits." : `${b.ways - modules} spare ways.`) : "The devices do not fit: choose a bigger enclosure.", "132.12");

  const all = [...checks, ...circuits.flatMap(({ r }) => r.checks)];
  const level: Level = all.some((x) => x.level === "fail") ? "fail" : all.some((x) => x.level === "warn") ? "warn" : "ok";
  return { circuits, phaseDemand, demandParts: ([perPhase.L1, perPhase.L2, perPhase.L3].find((d) => d?.total === maxDemandA) ?? perPhase.L1).parts, maxDemandA, neutralA, imbalancePct, modules, checks, level };
}

// ───────────────────────────── Auto-sizing ─────────────────────────────

/** The smallest breaker and cable that pass every check, keeping the user's cable type, method and curve. */
export function autoSize(b: Board, c: CircuitDesign): Pick<CircuitDesign, "ratingA" | "csa" | "cpc"> | null {
  const ib = designCurrent(c);
  for (const inA of RATINGS.filter((r) => r >= ib)) {
    for (const csa of sizesFor(c.cable)) {
      const cpc = c.cable === "TE" ? TE_CPC[csa] : csa <= 16 ? csa : 16;
      const trial = { ...c, ratingA: inA, csa, cpc };
      const r = checkCircuit(b, trial);
      const blocking = r.checks.filter((x) => x.level === "fail" && ["cable", "ambient", "ib-in", "in-iz", "min-csa", "vd", "ads"].includes(x.id));
      if (!blocking.length) return { ratingA: inA, csa, cpc };
    }
  }
  return null;
}

// ───────────────────────────── A starting design ─────────────────────────────

let n = 0;
export function newCircuit(patch: Partial<CircuitDesign> = {}): CircuitDesign {
  n += 1;
  return {
    id: `new-${n}`, name: "New circuit", kind: "sockets", powerKw: 3, pf: 1, phase: "L1", lengthM: 20,
    cable: "TE", method: "C", csa: 2.5, cpc: 1.5, ambientC: 30, grouped: 1, inWall: true, bathroom: false,
    device: "MCB", curve: "B", ratingA: 20, icnKa: 6, rcdId: "RCD1", rcboMa: 30, rcboType: "A", ...patch,
  };
}

/** A Zambian family home: geyser, stove, borehole pump, security lights, air conditioner. */
export function defaultBoard(): Board {
  const c = (id: string, p: Partial<CircuitDesign>): CircuitDesign => ({ ...newCircuit(p), id });
  return {
    supply: { premises: "dwelling", phases: 1, earthing: "TN-C-S", ze: 0.35, ra: 100, pfcKa: 6, mainFuseA: 80, mainSwitchA: 100, mainRcd: null },
    rcds: [
      { id: "RCD1", label: "RCD1", ma: 30, type: "A", ratingA: 80, delayed: false },
      { id: "RCD2", label: "RCD2", ma: 30, type: "A", ratingA: 80, delayed: false },
    ],
    ways: 18,
    circuits: [
      c("c1", { name: "Lighting, bedrooms (roof space)", kind: "lighting", powerKw: 0.6, pf: 0.9, lengthM: 32, csa: 1.5, cpc: 1, method: "100", ambientC: 45, ratingA: 6, rcdId: "RCD1" }),
      c("c2", { name: "Lighting, living areas", kind: "lighting", powerKw: 0.5, pf: 0.9, lengthM: 26, csa: 1.5, cpc: 1, method: "100", ambientC: 45, ratingA: 6, rcdId: "RCD2" }),
      c("c3", { name: "Kitchen sockets (radial)", kind: "sockets", powerKw: 4, lengthM: 18, csa: 4, cpc: 1.5, ratingA: 32, rcdId: "RCD1" }),
      c("c4", { name: "Bedroom sockets (radial)", kind: "sockets", powerKw: 3, lengthM: 28, ratingA: 20, rcdId: "RCD2" }),
      c("c5", { name: "Stove", kind: "cooker", powerKw: 7.2, lengthM: 12, csa: 6, cpc: 2.5, ratingA: 32, inWall: true, rcdId: "RCD1" }),
      c("c6", { name: "Geyser (150 L, 3 kW)", kind: "water-heater", powerKw: 3, lengthM: 16, csa: 2.5, cpc: 1.5, method: "100", ambientC: 45, ratingA: 16, inWall: false, rcdId: "RCD2" }),
      c("c7", { name: "Borehole pump (1.1 kW)", kind: "motor", powerKw: 1.1, pf: 0.8, lengthM: 45, csa: 2.5, cpc: 1.5, ratingA: 16, curve: "C", inWall: false, device: "RCBO" }),
      c("c8", { name: "Air conditioner (bedroom)", kind: "aircon", powerKw: 1.5, pf: 0.9, lengthM: 20, csa: 2.5, cpc: 1.5, ratingA: 16, curve: "C", device: "RCBO" }),
      c("c9", { name: "Security lights (outdoor)", kind: "lighting", powerKw: 0.3, pf: 0.9, lengthM: 40, csa: 1.5, cpc: 1, ratingA: 6, inWall: false, device: "RCBO" }),
    ],
  };
}

/** A small three-phase workshop with an earth electrode (TT). */
export function workshopBoard(): Board {
  const c = (id: string, p: Partial<CircuitDesign>): CircuitDesign => ({ ...newCircuit({ rcdId: null, inWall: false, icnKa: 10, ...p }), id });
  const conduit = { cable: "SC", method: "B" } as const;
  return {
    supply: { premises: "commercial", phases: 3, earthing: "TT", ze: 0.35, ra: 60, pfcKa: 8, mainFuseA: 63, mainSwitchA: 100, mainRcd: { id: "MAIN", label: "Origin RCD", ma: 100, type: "A", ratingA: 63, delayed: true } },
    rcds: [],
    ways: 30,
    circuits: [
      c("w1", { name: "Welder outlet (three-phase)", kind: "sockets", powerKw: 9, pf: 0.85, phase: "3P", lengthM: 20, ...conduit, csa: 4, cpc: 4, ratingA: 20, curve: "C", device: "RCBO" }),
      c("w2", { name: "Compressor (4 kW)", kind: "motor", powerKw: 4.6, pf: 0.82, phase: "3P", lengthM: 25, ...conduit, csa: 2.5, cpc: 2.5, ratingA: 16, curve: "D" }),
      c("w3", { name: "Workshop sockets, left wall", kind: "sockets", powerKw: 3, phase: "L1", lengthM: 25, ...conduit, csa: 4, cpc: 4, ratingA: 20, device: "RCBO" }),
      c("w4", { name: "Workshop sockets, right wall", kind: "sockets", powerKw: 3, phase: "L2", lengthM: 25, ...conduit, csa: 4, cpc: 4, ratingA: 20, device: "RCBO" }),
      c("w5", { name: "Office sockets and air conditioner", kind: "sockets", powerKw: 2.5, phase: "L3", lengthM: 20, ...conduit, csa: 2.5, cpc: 2.5, ratingA: 16, device: "RCBO" }),
      c("w6", { name: "High-bay lighting", kind: "lighting", powerKw: 0.8, pf: 0.9, phase: "L3", lengthM: 30, ...conduit, csa: 1.5, cpc: 1.5, ratingA: 6, device: "RCBO" }),
    ],
  };
}

// ───────────────────────────── Saved files ─────────────────────────────

const oneOf = <T,>(v: unknown, all: readonly T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback);
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const text = (v: unknown, fallback: string) => (typeof v === "string" ? v.slice(0, 80) : fallback);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Read a saved design back, keeping only values the calculations can handle. Null if it is not a board design. */
export function parseBoard(raw: unknown): Board | null {
  const b = obj(raw), s = obj(b?.supply);
  if (!b || !s || !Array.isArray(b.circuits) || !Array.isArray(b.rcds)) return null;
  const types: RcdType[] = ["AC", "A", "F", "B"];
  const rcd = (v: unknown, i: number): RcdDef | null => {
    const r = obj(v);
    return r && { id: text(r.id, `RCD${i + 1}`), label: text(r.label, `RCD${i + 1}`), ma: oneOf(r.ma, [30, 100, 300] as const, 30), type: oneOf(r.type, types, "A"), ratingA: num(r.ratingA, 16, 125, 63), delayed: r.delayed === true };
  };
  const ids = new Set<string>();
  const circuits = b.circuits.slice(0, 60).flatMap((v, i): CircuitDesign[] => {
    const c = obj(v);
    if (!c) return [];
    let id = text(c.id, `c${i + 1}`);
    while (ids.has(id)) id += "x";
    ids.add(id);
    const cable = oneOf<CableType>(c.cable, ["TE", "SC"], "TE");
    const csa = oneOf(c.csa, sizesFor(cable), 2.5);
    return [{
      id, name: text(c.name, `Circuit ${i + 1}`), kind: oneOf(c.kind, Object.keys(KIND_LABEL) as Kind[], "fixed"),
      powerKw: num(c.powerKw, 0, 100, 1), pf: num(c.pf, 0.1, 1, 1), phase: oneOf<Phase>(c.phase, ["L1", "L2", "L3", "3P"], "L1"), lengthM: num(c.lengthM, 0, 1000, 20),
      cable, method: oneOf(c.method, methodsFor(cable), methodsFor(cable)[0]), csa, cpc: cable === "TE" ? TE_CPC[csa] : oneOf(c.cpc, sizesFor("SC"), Math.min(csa, 16)),
      ambientC: num(c.ambientC, -10, 70, 30), grouped: Math.round(num(c.grouped, 1, 20, 1)), inWall: c.inWall === true, bathroom: c.bathroom === true,
      device: oneOf(c.device, ["MCB", "RCBO"] as const, "MCB"), curve: oneOf<Curve>(c.curve, ["B", "C", "D"], "B"), ratingA: oneOf<number>(c.ratingA, RATINGS, 20), icnKa: oneOf(c.icnKa, [6, 10] as const, 6),
      rcdId: typeof c.rcdId === "string" ? c.rcdId : null, rcboMa: oneOf(c.rcboMa, [30, 100] as const, 30), rcboType: oneOf(c.rcboType, types, "A"),
    }];
  });
  return {
    supply: {
      premises: oneOf<Premises>(s.premises, ["dwelling", "commercial"], "dwelling"), phases: s.phases === 3 ? 3 : 1, earthing: oneOf<Earthing>(s.earthing, ["TN-S", "TN-C-S", "TT"], "TN-C-S"),
      ze: num(s.ze, 0, 100, 0.35), ra: num(s.ra, 0, 5000, 100), pfcKa: num(s.pfcKa, 0, 100, 6), mainFuseA: num(s.mainFuseA, 6, 200, 80), mainSwitchA: num(s.mainSwitchA, 6, 200, 100),
      mainRcd: rcd(s.mainRcd, 0) && { ...rcd(s.mainRcd, 0)!, id: "MAIN", label: "Origin RCD" },
    },
    rcds: b.rcds.slice(0, 8).map(rcd).filter((r): r is RcdDef => r !== null),
    ways: Math.round(num(b.ways, 4, 72, 18)), circuits,
  };
}
