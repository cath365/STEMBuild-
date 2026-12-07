"use client";

// The kit manual beside the bench: first "gather the parts" (a checklist; hovering a row outlines the
// part on the mat), then for each step what it is for and exactly what you need.

import { useState } from "react";
import { billOfMaterials, itemNeeds, type RobotLayout } from "@/lib/parts3d/robot-layout";

type Props = {
  layout: RobotLayout;
  placed: string[];
  next: string | null;
  names: (id: string) => string;
  jumpers: number;
  onHighlight: (id: string | null) => void;
};

export function BuildGuide({ layout, placed, next, names, jumpers, onHighlight }: Props) {
  const [gathered, setGathered] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const items = layout.items;
  const step = next ? items.findIndex((i) => i.id === next) : -1;
  const gathering = placed.length === 0 && !gathered;

  if (gathering) {
    const bom = billOfMaterials(layout, jumpers);
    const fasteners = bom.filter((n) => /^M3|foam tape|jumper|USB/i.test(n.name));
    return <div className="bg-guide" data-testid="build-guide">
      <p className="bg-kicker">Get ready · step 0 of {items.length}</p>
      <h4>Gather the parts</h4>
      <p className="small muted">Lay the kit out on the mat and tick each part off. Hover a row to find it on the bench.</p>
      <ul className="bg-bom" aria-label="Parts list">
        {items.map((it) => {
          const needs = itemNeeds(it).filter((n) => !/^M3|foam tape/i.test(n.name));
          return <li key={it.id} onMouseEnter={() => onHighlight(it.id)} onMouseLeave={() => onHighlight(null)}>
            <label>
              <input type="checkbox" checked={ticked.includes(it.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, it.id] : t.filter((x) => x !== it.id)))} />
              <span>{needs.map((n) => `${n.qty > 1 ? `${n.qty} × ` : ""}${n.name}`).join(" · ") || names(it.id)}</span>
            </label>
          </li>;
        })}
      </ul>
      <details className="bg-fixings"><summary>Fixings and wires ({fasteners.reduce((n, f) => n + f.qty, 0)} pieces)</summary>
        <ul>{fasteners.map((f) => <li key={f.name}><b>{f.qty}×</b> {f.name}</li>)}</ul>
      </details>
      <div className="bg-actions">
        <span className="rk-count">{ticked.length}/{items.length} ticked</span>
        <button type="button" className="btn btn-primary" onClick={() => { setGathered(true); onHighlight(null); }}>Start building</button>
      </div>
    </div>;
  }
  if (step < 0) return null;
  const it = items[step];
  return <div className="bg-guide" data-testid="build-guide">
    <p className="bg-kicker">Build · step {step + 1} of {items.length}{it.side === "under" ? " · underneath" : ""}</p>
    <h4>{names(it.id)}</h4>
    <p className="small">{it.how}</p>
    <p className="bg-sub">You&apos;ll need</p>
    <ul className="bg-needs">{itemNeeds(it).map((n) => <li key={n.name}><b>{n.qty}×</b> {n.name}</li>)}</ul>
  </div>;
}

/** The steps as a strip under the bench: done, current, still to come. */
export function StepStrip({ layout, placed, next, names, wired, tested, onJump }: { layout: RobotLayout; placed: string[]; next: string | null; names: (id: string) => string; wired: boolean; tested?: boolean; onJump?: (id: "wire" | "test") => void }) {
  const steps = [...layout.items.map((i) => ({ id: i.id, label: names(i.id), done: placed.includes(i.id), now: i.id === next })),
    { id: "wire", label: "Wiring", done: wired, now: !next && !wired },
    { id: "test", label: "Test drive", done: !!tested, now: !next && wired && !tested }];
  return <ol className="bg-strip" aria-label="Build steps">
    {steps.map((s, i) => <li key={s.id} className={s.done ? "done" : s.now ? "now" : ""} aria-current={s.now ? "step" : undefined}>
      {onJump && (s.id === "wire" || s.id === "test")
        ? <button type="button" className="bg-jump" onClick={() => onJump(s.id as "wire" | "test")}><span className="rk-step-no">{i + 1}</span><span>{s.label}</span></button>
        : <><span className="rk-step-no">{i + 1}</span><span>{s.label}</span></>}
    </li>)}
  </ol>;
}
