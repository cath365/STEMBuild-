// Bench power supply: a linear CV/CC supply, 0–30 V, 0–5 A, with over-voltage protection.
// Like a real lab supply it regulates voltage until the load tries to draw more than the current
// limit, then automatically crosses over to constant current and lets the voltage fall.

export const PSU_LIMITS = { maxV: 30, maxA: 5 };

export type LoadKind = "resistor" | "led-resistor" | "led-bare" | "motor-run" | "motor-stall" | "short" | "board";
export type Load = { kind: LoadKind; ohms: number };

export const LOADS: Record<LoadKind, { label: string; note: string }> = {
  resistor: { label: "Resistor", note: "Obeys Ohm's law: I = V ÷ R." },
  "led-resistor": { label: "Red LED + series resistor", note: "About 2 V across the LED; the resistor sets the current." },
  "led-bare": { label: "Red LED with NO resistor", note: "Above about 2 V the current rises steeply. Only a current limit saves it." },
  "motor-run": { label: "Small DC motor, running", note: "Draws a modest current while spinning freely." },
  "motor-stall": { label: "Small DC motor, stalled", note: "With the shaft blocked there is no back-EMF: only the winding resistance (~4 Ω) limits current." },
  short: { label: "Short circuit", note: "Almost zero resistance: without a current limit this would draw huge current." },
  board: { label: "5 V microcontroller board", note: "Draws about 80 mA; below about 4.5 V it browns out and resets." },
};

const LED_VF = 1.9, LED_RS = 2;            // red LED knee voltage and dynamic resistance
export const LED_MAX_A = 0.03;             // absolute maximum for a typical 5 mm LED
const MOTOR_RA = 4;

/** Current the load would draw at a given voltage (monotonic in V). */
export function loadCurrent(load: Load, v: number) {
  switch (load.kind) {
    case "resistor": return v / Math.max(0.1, load.ohms);
    case "led-resistor": return Math.max(0, v - LED_VF) / (LED_RS + Math.max(1, load.ohms));
    case "led-bare": return Math.max(0, v - LED_VF) / LED_RS;
    case "motor-run": return v > 0.5 ? 0.08 + 0.012 * v : v / MOTOR_RA;
    case "motor-stall": return v / MOTOR_RA;
    case "short": return v / 0.01;
    case "board": return v >= 4.5 ? 0.08 : v / 60;
  }
}

export type PsuSettings = { vSet: number; iSet: number; ovp: number; on: boolean };
export type PsuState = { v: number; i: number; mode: "CV" | "CC" | "OFF" | "OVP"; powerW: number; ledBurnt: boolean; boardBrownout: boolean };

/** Solve where the supply's CV/CC characteristic meets the load's I–V curve. */
export function operate(s: PsuSettings, load: Load): PsuState {
  const vSet = Math.min(PSU_LIMITS.maxV, Math.max(0, s.vSet)), iSet = Math.min(PSU_LIMITS.maxA, Math.max(0, s.iSet));
  if (!s.on) return { v: 0, i: 0, mode: "OFF", powerW: 0, ledBurnt: false, boardBrownout: false };
  if (vSet > s.ovp) return { v: 0, i: 0, mode: "OVP", powerW: 0, ledBurnt: false, boardBrownout: false };
  let v = vSet, i = loadCurrent(load, vSet), mode: PsuState["mode"] = "CV";
  if (i > iSet) {
    // Current limit: find the voltage where the load draws exactly iSet.
    let lo = 0, hi = vSet;
    for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (loadCurrent(load, mid) > iSet) hi = mid; else lo = mid; }
    v = (lo + hi) / 2; i = iSet; mode = "CC";
  }
  const isLed = load.kind === "led-bare" || load.kind === "led-resistor";
  return { v, i, mode, powerW: v * i, ledBurnt: isLed && i > LED_MAX_A, boardBrownout: load.kind === "board" && v < 4.5 };
}
