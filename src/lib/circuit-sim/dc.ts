// DC operating point by modified nodal analysis, for circuits given as named nodes (nets) rather than
// grid points. Every element is a two-terminal branch: a conductance G in series with an EMF E, so the
// current a→b is I = G·(Va − Vb − E), the same form the circuit lab's engine (engine.ts) uses:
// - resistor: G = 1/R, E = 0;
// - source (Thevenin): G = 1/rOut, E = volts, with a = + and b = −: open-circuit V+ − V− = volts;
// - diode / LED (piecewise linear): conducting, G = 1/rs and E = vf (anode = a); off, a tiny leak.
// Diode states are iterated until they agree with the voltages they produce. Every node also leaks a
// tiny conductance to ground, so a part wired to nothing still has a defined voltage (about 0 V).

export type DcElement =
  | { kind: "r"; id: string; a: string; b: string; ohms: number }
  | { kind: "v"; id: string; plus: string; minus: string; volts: number; rOut: number }
  | { kind: "d"; id: string; anode: string; cathode: string; vf: number; rs: number };

export type DcResult = {
  /** False when the diodes did not settle (the readings are then the last attempt). */
  converged: boolean;
  /** Node voltages to ground. */
  volts: Map<string, number>;
  /**
   * Element currents: resistor a→b, diode anode→cathode, source the current it delivers (out of + into
   * the circuit, back into −).
   */
  current: Map<string, number>;
  /** Diodes that conduct. */
  on: Set<string>;
};

const LEAK_G = 1e-9, OFF_G = 1e-12, MAX_ITER = 60;

type Branch = { id: string; a: string; b: string; g: number; e: number };

function branches(els: DcElement[], on: Set<string>): Branch[] {
  return els.map((el) => {
    if (el.kind === "r") return { id: el.id, a: el.a, b: el.b, g: 1 / Math.max(el.ohms, 1e-6), e: 0 };
    if (el.kind === "v") return { id: el.id, a: el.plus, b: el.minus, g: 1 / Math.max(el.rOut, 1e-6), e: el.volts };
    return on.has(el.id) ? { id: el.id, a: el.anode, b: el.cathode, g: 1 / Math.max(el.rs, 1e-6), e: el.vf } : { id: el.id, a: el.anode, b: el.cathode, g: OFF_G, e: 0 };
  });
}

/** Solves G·V = I by Gaussian elimination with partial pivoting (small dense systems). */
function solveLinear(G: number[][], I: number[]): number[] {
  const n = I.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(G[r][c]) > Math.abs(G[p][c])) p = r;
    [G[c], G[p]] = [G[p], G[c]]; [I[c], I[p]] = [I[p], I[c]];
    const piv = G[c][c] || 1e-30;
    for (let r = c + 1; r < n; r++) {
      const f = G[r][c] / piv;
      if (!f) continue;
      for (let k = c; k < n; k++) G[r][k] -= f * G[c][k];
      I[r] -= f * I[c];
    }
  }
  const v = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = I[r];
    for (let k = r + 1; k < n; k++) s -= G[r][k] * v[k];
    v[r] = s / (G[r][r] || 1e-30);
  }
  return v;
}

/** The DC operating point of a circuit; `ground` is the 0 V node. */
export function solveDc(elements: DcElement[], ground: string): DcResult {
  const nodes = [...new Set(elements.flatMap((e) => (e.kind === "r" ? [e.a, e.b] : e.kind === "v" ? [e.plus, e.minus] : [e.anode, e.cathode])))].filter((n) => n !== ground);
  const index = new Map(nodes.map((n, i) => [n, i]));
  const at = (n: string) => (n === ground ? -1 : index.get(n)!);
  let on = new Set<string>();
  let volts = new Map<string, number>([[ground, 0]]);
  let converged = false;
  const seen = new Set<string>();
  for (let iter = 0; iter < MAX_ITER; iter++) {
    const n = nodes.length;
    const G = Array.from({ length: n }, () => new Array<number>(n).fill(0)), I = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) G[i][i] += LEAK_G;
    for (const br of branches(elements, on)) {
      const a = at(br.a), b = at(br.b);
      if (a >= 0) { G[a][a] += br.g; I[a] += br.g * br.e; }
      if (b >= 0) { G[b][b] += br.g; I[b] -= br.g * br.e; }
      if (a >= 0 && b >= 0) { G[a][b] -= br.g; G[b][a] -= br.g; }
    }
    const v = solveLinear(G, I);
    volts = new Map([[ground, 0], ...nodes.map((nd, i) => [nd, v[i]] as [string, number])]);
    // A diode conducts when it would carry current forward: past vf when on; over vf to turn on.
    const next = new Set<string>();
    for (const el of elements) if (el.kind === "d") {
      const vd = volts.get(el.anode)! - volts.get(el.cathode)!;
      if (vd > el.vf + 1e-9) next.add(el.id);
    }
    const key = [...next].sort().join("|");
    if (key === [...on].sort().join("|")) { converged = true; break; }
    // A state seen before means the guesses cycle: keep the union (conducting diodes clamp each other).
    if (seen.has(key)) { on = new Set([...on, ...next]); continue; }
    seen.add(key);
    on = next;
  }
  const current = new Map<string, number>();
  for (const br of branches(elements, on)) {
    const i = br.g * ((volts.get(br.a) ?? 0) - (volts.get(br.b) ?? 0) - br.e);
    const el = elements.find((e) => e.id === br.id)!;
    current.set(br.id, el.kind === "v" ? -i : i);
  }
  return { converged, volts, current, on };
}
