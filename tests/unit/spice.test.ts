import { test } from "node:test";
import assert from "node:assert/strict";
import { ledIs, spiceNum, SPICE_LED_N, SPICE_VT, writeSpice } from "../../src/lib/circuit-sim/spice";
import { circuitLabSpice } from "../../src/lib/circuit-sim/spice-lab";
import { createState, step, type SimElement } from "../../src/lib/circuit-sim/engine";
import { breadboardSpice } from "../../src/lib/studio/spice";
import { buildNets, IDLE_BOARD, type BoardSnapshot, type PlacedPart, type StudioWire } from "../../src/lib/studio/circuit";
import { solveBreadboard } from "../../src/lib/studio/solve";

// ---------- An independent SPICE reader and DC solver (Newton, exponential diodes), for checking. ----------
type Parsed = { r: { name: string; a: string; b: string; v: number }[]; v: { name: string; p: string; m: string; v: number }[]; d: { name: string; a: string; k: string; model: string }[]; models: Map<string, { is: number; n: number; rs: number }>; other: string[]; analysis: string };
function parseSpice(text: string): Parsed {
  const out: Parsed = { r: [], v: [], d: [], models: new Map(), other: [], analysis: "" };
  const lines = text.split("\n");
  assert.ok(lines[0].startsWith("*"), "first line is the title");
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    if (!line || line.startsWith("*")) continue;
    assert.ok(!line.includes(";"), `no inline comments: ${line}`);
    const t = line.split(/\s+/);
    const num = (s: string) => { assert.match(s, /^-?\d+(\.\d+)?(e-?\d+)?$/, `plain number, no suffix: ${s}`); return Number(s); };
    if (line.startsWith(".model")) {
      const m = line.match(/^\.model (\S+) D\((.*)\)$/);
      if (!m) { out.other.push(line); continue; }
      const p = Object.fromEntries(m[2].split(" ").map((kv) => kv.split("=")));
      out.models.set(m[1], { is: num(p.IS), n: num(p.N), rs: num(p.RS) });
    } else if (line.startsWith(".")) { if (line !== ".end") out.analysis = line; }
    else if (t[0][0] === "R") out.r.push({ name: t[0], a: t[1], b: t[2], v: num(t[3]) });
    else if (t[0][0] === "V") { assert.equal(t[3], "DC"); out.v.push({ name: t[0], p: t[1], m: t[2], v: num(t[4]) }); }
    else if (t[0][0] === "D") out.d.push({ name: t[0], a: t[1], k: t[2], model: t[3] });
    else out.other.push(line);
  }
  const names = [...out.r, ...out.v, ...out.d].map((e) => e.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, "element names are unique");
  return out;
}
/** DC operating point by Newton's method: node voltages and the current through each element. */
function spiceOp(p: Parsed) {
  const nodes = new Set<string>();
  const R = p.r.map((x) => ({ ...x })), D: { name: string; a: string; k: string; is: number; nvt: number }[] = [];
  for (const d of p.d) {
    const m = p.models.get(d.model)!;
    const mid = `${d.name}#j`;
    R.push({ name: `${d.name}#rs`, a: d.a, b: mid, v: m.rs });
    D.push({ name: d.name, a: mid, k: d.k, is: m.is, nvt: m.n * SPICE_VT });
  }
  for (const e of [...R, ...D]) { nodes.add(e.a); nodes.add("b" in e ? e.b : e.k); }
  for (const v of p.v) { nodes.add(v.p); nodes.add(v.m); }
  nodes.delete("0");
  const idx = new Map([...nodes].map((n, i) => [n, i]));
  const N = nodes.size, M = p.v.length, size = N + M;
  let x = new Float64Array(size);
  const V = (n: string) => (n === "0" ? 0 : x[idx.get(n)!]);
  for (let it = 0; it < 400; it++) {
    const A = Array.from({ length: size }, () => new Float64Array(size)), B = new Float64Array(size);
    const g = (a: string, b: string, G: number, I: number) => {   // conductance G a→b, plus current source I a→b
      const ia = idx.get(a), ib = idx.get(b);
      if (ia !== undefined) { A[ia][ia] += G; B[ia] -= I; }
      if (ib !== undefined) { A[ib][ib] += G; B[ib] += I; }
      if (ia !== undefined && ib !== undefined) { A[ia][ib] -= G; A[ib][ia] -= G; }
    };
    for (let i = 0; i < N; i++) A[i][i] += 1e-12;
    for (const r of R) g(r.a, r.b, 1 / r.v, 0);
    for (const d of D) {
      const vd = Math.min(V(d.a) - V(d.k), 40 * d.nvt * 10);
      const e = Math.exp(vd / d.nvt), id = d.is * (e - 1), gd = (d.is / d.nvt) * e + 1e-12;
      g(d.a, d.k, gd, id - gd * vd);
    }
    p.v.forEach((v, j) => {
      const ip = idx.get(v.p), im = idx.get(v.m), row = N + j;
      if (ip !== undefined) { A[ip][row] += 1; A[row][ip] += 1; }
      if (im !== undefined) { A[im][row] -= 1; A[row][im] -= 1; }
      B[row] = v.v;
    });
    const next = gauss(A, B);
    // Damping: no diode junction moves more than 0.1 V per step.
    let scale = 1;
    for (const d of D) { const dv = (next[idx.get(d.a)!] ?? 0) - (d.k === "0" ? 0 : next[idx.get(d.k)!]) - (V(d.a) - V(d.k)); if (Math.abs(dv) > 0.1) scale = Math.min(scale, 0.1 / Math.abs(dv)); }
    const y = x.map((xi, i) => xi + scale * (next[i] - xi));
    const change = Math.max(...y.map((yi, i) => Math.abs(yi - x[i])));
    x = Float64Array.from(y);
    if (change < 1e-12 && scale === 1) break;
  }
  const current = (name: string) => {
    const r = R.find((q) => q.name === name);
    if (r) return (V(r.a) - V(r.b)) / r.v;
    const rs = R.find((q) => q.name === `${name}#rs`);
    if (rs) return (V(rs.a) - V(rs.b)) / rs.v;
    throw new Error(`no element ${name}`);
  };
  return { V, current };
}
function gauss(A: Float64Array[], B: Float64Array) {
  const n = B.length, a = A.map((r) => Float64Array.from(r)), b = Float64Array.from(B);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) { const f = a[r][c] / a[c][c]; if (!f) continue; for (let k = c; k < n; k++) a[r][k] -= f * a[c][k]; b[r] -= f * b[c]; }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k]; x[r] = s / a[r][r]; }
  return x;
}
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);

// ---------- Maker Studio ----------
const part = (id: string, type: PlacedPart["type"], props: PlacedPart["props"] = {}): PlacedPart => ({ id, type, x: 0, y: 0, props });
let w = 0;
const wire = (a: string, b: string): StudioWire => ({ id: `w${++w}`, a, b, colour: "red" });
const maker = (parts: PlacedPart[], wires: StudioWire[], board: BoardSnapshot = IDLE_BOARD) => {
  const doc = { parts, wires, name: "Test" }, nets = buildNets(doc);
  return { text: breadboardSpice(doc, nets, board), solved: solveBreadboard(doc, nets, board) };
};

test("SPICE writer: plain numbers, node 0, comments on their own lines", () => {
  assert.equal(spiceNum(220), "220");
  assert.equal(spiceNum(4700), "4700");
  assert.equal(spiceNum(1e-6), "1e-6");
  assert.equal(spiceNum(2.5e6), "2.5e6");
  assert.equal(spiceNum(0.05), "5e-2");
  // The LED model drops exactly Vf across its junction at 10 mA.
  near(SPICE_LED_N * SPICE_VT * Math.log(0.01 / ledIs(2) + 1), 2, 1e-9);
  const text = writeSpice({ title: "t", ground: "G", cards: [{ kind: "R", name: "r1", a: "G", b: "x", ohms: 1000, note: "a; note\nwith a newline" }, { kind: "A", name: "am", a: "x", b: "G" }] });
  assert.match(text, /^\* t\n/);
  assert.match(text, /^\* a; note with a newline$/m);
  assert.match(text, /^R_?r1 0 x 1000$/m);
  assert.match(text, /^VAM_am x 0 DC 0$/m);
  assert.match(text, /\n\.op\n\.end\n$/);
});
function near(a: number, b: number, tol: number) { assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`); }

test("Maker Studio netlist re-solved independently gives the same numbers", () => {
  // Resistive: 5V → LDR → A0 → 10 kΩ → GND, and a potentiometer. Exact (same linear circuit).
  const res = maker([part("ldr", "ldr", { light: 0.6 }), part("r", "resistor", { ohms: 10_000 }), part("p", "potentiometer", { position: 0.3 })],
    [wire("uno:5V", "ldr:a"), wire("ldr:b", "uno:A0"), wire("uno:A0", "r:a"), wire("r:b", "uno:GND_T"), wire("p:end1", "uno:GND_T"), wire("p:end2", "uno:5V"), wire("p:wiper", "uno:A1")]);
  const op = spiceOp(parseSpice(res.text));
  assert.ok(rel(op.V("A0"), res.solved.voltsAt("uno:A0")!) < 1e-5, "A0");
  assert.ok(rel(op.V("A1"), res.solved.voltsAt("uno:A1")!) < 1e-5, "wiper");
  assert.ok(rel(op.current("Rr"), res.solved.parts.r.amps) < 1e-5, "resistor current");
  assert.match(res.text, /^\.op$/m);

  // D13 HIGH → 220 Ω → red LED, and two LEDs sharing a resistor from 5V: within 3 % (diode shape).
  const b = structuredClone(IDLE_BOARD); b.mode[13] = "output"; b.duty[13] = 1;
  const led = maker([part("r1", "resistor", { ohms: 220 }), part("l1", "led", { colour: "red" }), part("r2", "resistor", { ohms: 330 }), part("a", "led", { colour: "green" }), part("c", "led", { colour: "blue" })],
    [wire("uno:D13", "r1:a"), wire("r1:b", "l1:anode"), wire("l1:cathode", "uno:GND_B1"), wire("uno:5V", "r2:a"), wire("r2:b", "a:anode"), wire("r2:b", "c:anode"), wire("a:cathode", "uno:GND_B1"), wire("c:cathode", "uno:GND_B1")], b);
  const lop = spiceOp(parseSpice(led.text));
  for (const id of ["l1", "a"]) assert.ok(rel(lop.current(`D${id}`), led.solved.parts[id].amps) < 0.03, `${id}: ${lop.current(`D${id}`)} vs ${led.solved.parts[id].amps}`);
  // The blue LED (Vf 3.0 V) next to the green (2.2 V) takes almost nothing in both.
  assert.ok(lop.current("Dc") < 1e-4 && led.solved.parts.c.amps < 1e-4);
  assert.match(led.text, /D13 OUTPUT HIGH \(25 Ω output resistance\)/);
});

test("Maker Studio netlist: names, board state and parts left out", () => {
  const { text } = maker([part("s", "servo"), part("r", "resistor", { ohms: 1000 })], [wire("uno:5V", "r:a"), wire("r:b", "uno:GND_T"), wire("s:signal", "uno:D9")]);
  assert.match(text, /^\* Test \(STEMBuild Maker Studio breadboard\)$/m);
  assert.match(text, /not running, so the Arduino's pins are inputs/);
  assert.match(text, /^\* {3}Micro servo \(s\)$/m);
  assert.match(text, /^Rr VCC_5V 0 1000$/m);
});

// ---------- Circuit lab ----------
const el = (id: string, kind: SimElement["kind"], x1: number, y1: number, x2: number, y2: number, extra: Partial<SimElement> = {}): SimElement => ({ id, kind, x1, y1, x2, y2, ...extra });

test("circuit lab netlist re-solved independently agrees with the circuit lab engine", () => {
  // Battery 9 V (− at 0,0), 1 kΩ and 2 kΩ in series through an ammeter, a closed switch and wires; ground symbol.
  const resistive = [
    el("b", "battery", 0, 0, 0, 4, { value: 9 }), el("r1", "resistor", 0, 4, 4, 4, { value: 1000 }), el("am", "ammeter", 4, 4, 6, 4),
    el("sw", "switch", 6, 4, 8, 4, { closed: true }), el("r2", "resistor", 8, 4, 8, 0, { value: 2000 }), el("w", "wire", 8, 0, 0, 0), el("g", "ground", 0, 0, 0, 0),
    el("open", "switch", 4, 4, 4, 0, { closed: false }),
  ];
  const lab = step(resistive, createState(), 0);
  const text = circuitLabSpice(resistive, { title: "Divider" });
  const op = spiceOp(parseSpice(text));
  assert.ok(rel(op.current("Rr1"), lab.readings.get("r1")!.current) < 1e-4, "same current as the engine");
  assert.ok(rel(op.current("Rr1"), 9 / 3000.05) < 1e-6, "and by hand");
  assert.match(text, /^\* ammeter: its current is I\(VAM_am\)$/m);
  assert.match(text, /Left out because they are open: switch open\./);
  assert.match(text, /Node 0 is the circuit's ground symbol/);

  // Battery 5 V, 220 Ω, red LED: within 3 % of the engine (exponential vs straight-line diode).
  const ledLoop = [el("b", "battery", 0, 0, 0, 4, { value: 5 }), el("r", "resistor", 0, 4, 4, 4, { value: 220 }), el("d", "led", 4, 4, 4, 0, { colour: "red" }), el("w", "wire", 4, 0, 0, 0)];
  const ledLab = step(ledLoop, createState(), 0).readings.get("d")!.current;
  const ledOp = spiceOp(parseSpice(circuitLabSpice(ledLoop)));
  assert.ok(rel(ledOp.current("Dd"), ledLab) < 0.03, `${ledOp.current("Dd")} vs ${ledLab}`);
});

test("circuit lab netlist: time-varying circuits get .tran; behaviour-only parts are listed, not faked", () => {
  const rc = [el("b", "ac", 0, 0, 0, 4, { value: 5, freq: 100 }), el("r", "resistor", 0, 4, 4, 4, { value: 1000 }), el("c", "capacitor", 4, 4, 4, 0, { value: 1e-6 }), el("w", "wire", 4, 0, 0, 0), el("u", "opamp", 10, 0, 10, 4), el("t", "timer555", 14, 0, 14, 4)];
  const text = circuitLabSpice(rc);
  assert.match(text, /^\.tran 2\.5e-5 5e-2$/m, "5 periods of 100 Hz");
  assert.match(text, /^Vb b_int 0 DC 0 SIN\(0 5 100\)$/m);
  assert.match(text, /^Cc \S+ \S+ 1e-6$/m);
  assert.match(text, /^\* {3}op-amp u$/m);
  assert.match(text, /^\* {3}555 timer t$/m);
  assert.match(text, /No ground symbol: node 0 is the first source's − terminal/);
});
