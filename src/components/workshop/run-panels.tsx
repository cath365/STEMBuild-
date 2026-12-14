"use client";

// Debugging panels for a run: a table of what the program is doing to each pin (and where code and wiring
// disagree), and a chart of sensors and motors over the robot's own time. The chart keeps the last run
// after Stop, so a fault can be looked at calmly; its numbers can be saved as a table (CSV).

import { useMemo, useState } from "react";
import type { Sample } from "@/lib/robotics/recorder";
import { samplesCsv } from "@/lib/robotics/recorder";
import { watchPins } from "@/lib/workshop/pin-watch";
import type { WorkshopProject } from "@/lib/workshop/project";
import type { MachineRunner, RunnerSnapshot } from "./machine-runner";
import css from "./run-panels.module.css";

export function PinTable({ project, snap, nameOf }: { project: WorkshopProject; snap: RunnerSnapshot; nameOf: (partId: string) => string }) {
  const live = snap.state === "running" || snap.state === "paused";
  const rows = watchPins(project.circuit, live ? snap.pins : null, nameOf);
  if (!rows.length) return null;
  const wrong = rows.filter((r) => r.problem);
  return <div data-testid="pin-watch">
    <h4>The program and its pins</h4>
    {wrong.length ? <ul className="ws-checks">{wrong.map((r) => <li key={r.pin} className="pcb-warn" data-testid="pin-problem">! {r.problem}</li>)}</ul> : null}
    <table className={css.pins}><thead><tr><th scope="col">Pin</th><th scope="col">In your program</th><th scope="col">Wired to</th><th scope="col">Now</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.pin} data-testid={`pin-${r.pin}`}><td>{r.pin}</td><td>{r.names.length ? <code>{r.names.join(", ")}</code> : "–"}</td><td>{r.to.join(", ") || "nothing"}</td>
        <td>{!r.mode ? "–" : r.mode === "output" ? (r.duty > 0.02 && r.duty < 0.98 ? `out, HIGH ${Math.round(r.duty * 100)}% of the time` : `out, ${r.high ? "HIGH" : "LOW"}`) : r.high === null ? "in" : `in, ${r.high ? "HIGH" : "LOW"}`}</td></tr>)}</tbody></table>
  </div>;
}

const W = 340, LEFT = 34, RIGHT = 8, GAP = 14, TITLE = 14;
const COLOURS = ["var(--left)", "var(--right)"];
type Series = { id: string; name: string; colour: string };
type Panel = { title: string; unit: string; h: number; series: Series[]; get: (s: Sample, id: string) => number | undefined; dp: number; lanes?: boolean; min: number; atLeast: number };

/** A round number at or above v: 1, 2 or 5 times a power of ten. */
const roundUp = (v: number) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((k) => k * p).find((q) => q >= v - 1e-9)!; };

export function RunChart({ runner, version, nameOf }: { runner: MachineRunner; /** Changes whenever the run moves on. */ version: number; nameOf: (partId: string) => string }) {
  const [span, setSpan] = useState(20);
  const [at, setAt] = useState<number | null>(null);   // the time under the pointer
  // The recorder fills outside React; `version` says when to look again.
  const all = useMemo(() => [...runner.recorder.samples()], [runner, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (all.length < 2) return null;
  const end = all[all.length - 1].t, start = span ? Math.max(all[0].t, end - span) : all[0].t, long = Math.max(end - start, 0.5);
  const inView = all.filter((s) => s.t >= start - 1e-9), every = Math.max(1, Math.ceil(inView.length / 400));
  const view = inView.filter((_, i) => i % every === 0 || i === inView.length - 1);
  const last = all[all.length - 1];
  const series = (k: "cm" | "black" | "rpm" | "amps"): Series[] => Object.keys(last[k]).map((id, i) => ({ id, name: nameOf(id), colour: COLOURS[i % 2] }));
  const motors = series("rpm");
  const panels: Panel[] = ([
    { title: "Distance", unit: "cm", h: 54, series: series("cm"), get: (s, id) => s.cm[id], dp: 1, min: 0, atLeast: 50 },
    { title: "Black under the line sensors", unit: "", h: 14 * series("black").length, series: series("black"), get: (s, id) => s.black[id], dp: 0, lanes: true, min: 0, atLeast: 1 },
    { title: "Motor speed", unit: "rpm", h: 60, series: motors, get: (s, id) => s.rpm[id], dp: 0, min: -1, atLeast: 50 },
    { title: "Motor current", unit: "A", h: 46, series: motors, get: (s, id) => s.amps[id], dp: 2, min: 0, atLeast: 0.2 },
  ] as Panel[]).filter((p) => p.series.length);
  if (!panels.length) return null;
  const tops = panels.map((_, i) => panels.slice(0, i).reduce((y, p) => y + TITLE + p.h + GAP, 4));
  const H = tops[tops.length - 1] + TITLE + panels[panels.length - 1].h + 18;
  const x = (t: number) => LEFT + ((t - start) / long) * (W - LEFT - RIGHT);
  const picked = at === null ? last : view.reduce((a, s) => (Math.abs(s.t - at) < Math.abs(a.t - at) ? s : a), view[0]);
  const save = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + samplesCsv(all, nameOf)], { type: "text/csv" })); a.download = "simulated-run.csv"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const step = (end - start) > 40 ? 20 : (end - start) > 12 ? 5 : 2;
  const ticks = Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => i * step).filter((t) => t >= start);

  return <div className={css.chart} data-testid="run-chart" data-samples={all.length}>
    <h4>Sensors and motors over time</h4>
    <div className={css.bar}>
      <label>Show <select value={span} onChange={(e) => setSpan(Number(e.target.value))}><option value={5}>last 5 s</option><option value={20}>last 20 s</option><option value={0}>all kept (2 min)</option></select></label>
      {motors.length > 1 ? motors.map((m) => <span key={m.id} className={css.legend}><i style={{ background: m.colour }} />{m.name}</span>) : null}
      <button type="button" onClick={save} data-testid="save-csv">Save the numbers (CSV)</button>
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} className={css.plot} role="img" tabIndex={0} aria-label="Sensors and motors over time. Use the left and right arrow keys to read values."
      onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(start + ((((e.clientX - r.left) / r.width) * W - LEFT) / (W - LEFT - RIGHT)) * long); }}
      onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
      onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setAt(Math.max(start, Math.min(end, picked.t + d * long / 60))); } }}>
      {panels.map((p, i) => {
        const y0 = tops[i] + TITLE, vals = view.flatMap((s) => p.series.map((q) => p.get(s, q.id) ?? 0));
        const top = roundUp(Math.max(p.atLeast, ...vals.map(Math.abs))), low = p.min < 0 && vals.some((v) => v < -0.5) ? -top : 0;
        const y = (v: number) => y0 + p.h - ((v - low) / (top - low)) * p.h;
        return <g key={p.title}>
          <text className={css.title} x={LEFT} y={tops[i] + 9}>{p.title}{p.unit ? ` (${p.unit})` : ""}</text>
          {p.lanes ? p.series.map((q, n) => {
            const yy = y0 + n * 14, runs: [number, number][] = [];
            view.forEach((s, k) => { if (!p.get(s, q.id)) return; const to = view[k + 1]?.t ?? s.t; const r = runs[runs.length - 1]; if (r && r[1] >= s.t - 1e-9) r[1] = to; else runs.push([s.t, to]); });
            return <g key={q.id}><line className={css.grid} x1={LEFT} x2={W - RIGHT} y1={yy + 6} y2={yy + 6} /><text x={LEFT - 4} y={yy + 9} textAnchor="end">{q.name.split(" ")[0]}</text>{runs.map(([a, b]) => <rect key={a} x={x(a)} width={Math.max(1, x(b) - x(a))} y={yy + 2} height={8} rx={2} fill={q.colour} />)}</g>;
          }) : <>
            {[low, low < 0 ? 0 : top / 2, top].map((v) => <g key={v}><line className={css.grid} x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} /><text x={LEFT - 4} y={y(v) + 3} textAnchor="end">{Number(v.toFixed(2))}</text></g>)}
            {p.series.map((q) => <polyline key={q.id} fill="none" stroke={q.colour} strokeWidth={2} strokeLinejoin="round" points={view.map((s) => `${x(s.t).toFixed(1)},${y(p.get(s, q.id) ?? 0).toFixed(1)}`).join(" ")} />)}
            {at !== null ? p.series.map((q) => <circle key={q.id} cx={x(picked.t)} cy={y(p.get(picked, q.id) ?? 0)} r={4} fill={q.colour} stroke="#191919" strokeWidth={2} />) : null}
          </>}
        </g>;
      })}
      {ticks.map((t) => <text key={t} x={x(t)} y={H - 5} textAnchor="middle">{t} s</text>)}
      {at !== null ? <line className={css.cross} x1={x(picked.t)} x2={x(picked.t)} y1={4} y2={H - 16} /> : null}
    </svg>
    <ul className={css.now} aria-live="off" data-testid="chart-values"><li><b>At {picked.t.toFixed(2)} s</b></li>
      {panels.map((p) => <li key={p.title}>{p.title}: {p.series.map((q) => { const v = p.get(picked, q.id); return `${p.series.length > 1 ? `${q.name} ` : ""}${v === undefined ? "–" : p.lanes ? (v ? "black" : "light") : `${v.toFixed(p.dp)} ${p.unit}`}`; }).join(" · ")}</li>)}</ul>
  </div>;
}
