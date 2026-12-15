// What leaves the board designer: the order of devices on the rail, the circuit schedule as CSV,
// and a printable sheet (circuit schedule, findings, and space for test results and signatures).
import { KIND_LABEL, U0, U_LINE, cableText, deviceModules, earthPath, swaCores, type Board, type BoardResult, type Check, type CircuitDesign, type CircuitResult, type ProjectBoard } from "@/lib/equipment/board-design";

export type RailDevice = { id: string; type: "main" | "rcd" | "circuit"; modules: number; title: string; rating: string; circuitId?: string; way?: number };

/** Devices in the order they sit on the rail: main switch, origin RCD, each RCD with its breakers, then the rest. */
export function railDevices(b: Board): RailDevice[] {
  const poles = b.supply.phases === 3 ? 4 : 2;
  const out: RailDevice[] = [{ id: "main", type: "main", modules: poles, title: "Main switch", rating: `${b.supply.mainSwitchA} A` }];
  if (b.supply.mainRcd) out.push({ id: "MAIN", type: "rcd", modules: poles, title: "Incoming RCD", rating: `${b.supply.mainRcd.ma} mA${b.supply.mainRcd.delayed ? " S" : ""}` });
  let way = 0;
  const put = (c: CircuitDesign) => out.push({ id: c.id, type: "circuit", circuitId: c.id, way: ++way, modules: deviceModules(c), title: c.name, rating: `${c.curve}${c.ratingA}` });
  for (const g of b.rcds) {
    out.push({ id: g.id, type: "rcd", modules: poles, title: g.label, rating: `${g.ma} mA` });
    b.circuits.filter((c) => c.device === "MCB" && c.rcdId === g.id).forEach(put);
  }
  const placed = new Set(out.map((d) => d.circuitId));
  b.circuits.filter((c) => !placed.has(c.id)).forEach(put);
  return out;
}

export const rcdText = (r: CircuitResult) => (r.rcd ? `${r.rcd.ma} mA type ${r.rcd.type}${r.rcd.delayed ? " S" : ""}` : "none");
export const RESULT_TEXT = { ok: "Pass", warn: "Check", fail: "Fail" } as const;

/** Circuits in way order, with their results. */
export function inWayOrder(b: Board, res: BoardResult) {
  const ways = new Map(railDevices(b).filter((d) => d.circuitId).map((d) => [d.circuitId!, d.way!]));
  return res.circuits.map((x) => ({ ...x, way: ways.get(x.c.id)! })).sort((p, q) => p.way - q.way);
}

/** One CSV cell. Text that a spreadsheet would run as a formula is made plain text. */
const cell = (v: string | number | null) => {
  const s = v === null ? "" : typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fix = (n: number | null, d: number) => (n === null ? null : Number(n.toFixed(d)));

export function scheduleCsv(boards: ProjectBoard[]) {
  const head = ["Board", "Way", "Circuit", "Load type", "Phase", "Load (kW)", "Power factor", "Ib (A)", "Device", "Curve", "In (A)", "Icn (kA)", "RCD", "Cable", "Line (mm2)", "Earth path", "Earth (mm2)", "Method", "Length (m)", "Ambient (C)", "Grouped", "Ca", "Cg", "Iz (A)", "Voltage drop (%)", "Voltage drop from origin (%)", "R1+R2 (ohm at 20 C)", "Zs design (ohm)", "Zs max (ohm)", "Result"];
  const rows = boards.flatMap(({ b, res }) => inWayOrder(b, res).map(({ c, r, way }) => [b.name, way, c.name, KIND_LABEL[c.kind], c.phase === "3P" ? "L1-L2-L3" : c.phase, c.feeds ? null : c.powerKw, c.feeds ? null : c.pf, fix(r.ib, 1), c.device, c.curve, c.ratingA, c.icnKa, rcdText(r), c.cable === "TE" ? "Twin and earth" : c.cable === "SC" ? "Single cores" : `${swaCores(c)}-core armoured`, c.csa, earthPath(c).text === "armour" ? "Steel armour" : "Copper", earthPath(c).mm2, c.method, c.lengthM, c.ambientC, c.grouped, r.ca, r.cg, fix(r.iz, 1), fix(r.vdropPct, 2), fix(r.vdTotalPct, 2), r.r1r2, r.zs, fix(r.zsMax, 2), RESULT_TEXT[r.level]]));
  return [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const list = (checks: Check[]) => checks.filter((k) => k.level !== "ok").map((k) => `<li><b>${RESULT_TEXT[k.level]}:</b> ${esc(k.label)}. ${esc(k.detail)} <i>(${esc(k.ref)})</i></li>`).join("");

/** One board's sheet. */
function boardSheet({ b, res, ctx }: ProjectBoard, date: string) {
  const s = b.supply, up = ctx.up, rows = inWayOrder(b, res);
  const n = (v: number | null, d = 2) => (v === null ? "–" : v.toFixed(d));
  const findings = [list(res.checks), ...rows.map(({ c, r, way }) => { const l = list(r.checks); return l && `<li><b>Way ${way}, ${esc(c.name)}</b><ul>${l}</ul></li>`; })].join("");
  return `<section>
<h1>${esc(b.name)}: circuit schedule</h1>
<div>${up ? `Fed from ${esc(up.board)}, ${esc(up.way)} · ` : ""}${s.phases === 3 ? `Three-phase ${U_LINE}/${U0} V` : `Single-phase ${U0} V`}, 50 Hz · ${s.earthing} · ${s.earthing === "TT" ? `electrode RA ${n(s.ra, 1)} Ω` : `Ze ${n(s.ze)} Ω`} · fault level ${s.pfcKa} kA · ${up ? "feeding breaker" : "supply fuse"} ${s.mainFuseA} A · main switch ${s.mainSwitchA} A · maximum demand ${res.maxDemandA.toFixed(1)} A${s.phases === 3 ? " on the busiest phase" : ""}${up ? ` · ${n(up.vdropPct, 1)} % voltage drop used by the sub-main` : ""} · printed ${esc(date)}</div>
<p class="note"><b>Design calculations only, not a certificate.</b> The values are calculated, not measured. A qualified, registered electrician must check this design against the wiring rules in force, then install, test and certify it. Design result: <b>${RESULT_TEXT[res.level]}</b>.</p>
<table><thead><tr><th>Way</th><th>Circuit</th><th>Phase</th><th>Ib A</th><th>Device</th><th>Icn kA</th><th>RCD</th><th>Cable mm² (line/earth)</th><th>Method</th><th>Length m</th><th>Iz A</th><th>Volt drop from origin %</th><th>R1+R2 Ω</th><th>Zs Ω</th><th>Zs max Ω</th><th>Result</th></tr></thead><tbody>
${rows.map(({ c, r, way }) => `<tr><td>${way}</td><td>${esc(c.name)}</td><td>${c.phase === "3P" ? "L1-L2-L3" : c.phase}</td><td>${n(r.ib, 1)}</td><td>${c.device} ${c.curve}${c.ratingA}</td><td>${c.icnKa}</td><td>${rcdText(r)}</td><td>${cableText(c)}</td><td>${c.method}</td><td>${c.lengthM}</td><td>${n(r.iz, 1)}</td><td>${n(r.vdTotalPct, 1)}</td><td>${n(r.r1r2)}</td><td>${n(r.zs)}</td><td>${n(r.zsMax)}</td><td>${RESULT_TEXT[r.level]}</td></tr>`).join("\n")}
</tbody></table>
${findings ? `<h2>Findings to settle before installing</h2><ul>${findings}</ul>` : ""}
<h2>Test results (fill in on site)</h2>
<table><thead><tr><th>Way</th><th>Circuit</th><th>R1+R2 Ω</th><th>Insulation L–N MΩ</th><th>Insulation L–E MΩ</th><th>Polarity</th><th>Zs Ω</th><th>RCD time ms</th><th>RCD test button</th><th>Remarks</th></tr></thead><tbody>
${rows.map(({ c, way }) => `<tr><td>${way}</td><td>${esc(c.name)}</td>${'<td class="blank">&nbsp;</td>'.repeat(8)}</tr>`).join("\n")}
</tbody></table>
<div class="sign"><div>Designed by</div><div>Checked by (registered electrician, licence no.)</div><div>Tested by</div><div>Date</div></div>
</section>`;
}

/** Landscape A4 sheets, one set for each board, to print, sign and keep with the boards. */
export function scheduleHtml(boards: ProjectBoard[], date: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Distribution board schedule</title><style>
@page{size:A4 landscape;margin:10mm}body{font:11px/1.4 Arial,Helvetica,sans-serif;color:#111;background:#fff;margin:16px}section+section{break-before:page;margin-top:40px}h1{font-size:18px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 4px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #777;padding:3px 4px;text-align:left}th{background:#eee;font-size:10px}tr{break-inside:avoid}.note{border:1px solid #111;padding:6px 8px;margin:8px 0}.blank{min-width:38px}.sign{display:flex;gap:24px;margin-top:34px}.sign div{flex:1;border-top:1px solid #111;padding-top:4px}ul{margin:2px 0;padding-left:18px}@media print{body{margin:0}section+section{margin-top:0}}
</style></head><body>
${boards.map((x) => boardSheet(x, date)).join("\n")}
</body></html>`;
}
