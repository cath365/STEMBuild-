"use client";

import Link from "next/link";
import { useMemo } from "react";
import { BUILD_DEFS, buildProgressKey, VIRTUAL_BUILDS } from "@/lib/studio/experiments/build-projects";
import { PROJECT_BY_ID } from "@/lib/studio/experiments/projects";
import { PART_BY_TYPE } from "@/lib/studio/parts";
import { useStoredValue } from "@/lib/use-stored-value";
import { OfflineLabsButton } from "@/components/offline-labs-button";

const ALL = { ...PROJECT_BY_ID, ...Object.fromEntries(BUILD_DEFS.map((d) => [d.id, d])) };

/** Project-page step: assemble the project from real parts on the virtual bench and watch it work. */
export function VirtualBuildCard({ slug, title }: { slug: string; title: string }) {
  const vb = VIRTUAL_BUILDS[slug];
  const def = vb ? ALL[vb.defId] : undefined;
  const [raw] = useStoredValue(buildProgressKey(slug));
  const progress = useMemo(() => { try { return JSON.parse(raw ?? "null") as { done: number; total: number; working: boolean } | null; } catch { return null; } }, [raw]);
  if (!vb || !def) return null;
  const pct = progress?.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return <div className="vbuild" data-testid="virtual-build-card">
    <p>Put the real parts together on the virtual bench: place them, connect every wire to the right pin, load the code and press Run. The <strong>Real world</strong> view then shows the {title.toLowerCase()} working, driven by <em>your</em> wiring and code. A wrong wire really breaks it.</p>
    <div className="vbuild-grid">
      <div>
        <h3>Parts you will place</h3>
        <ul className="vbuild-parts">{def.parts.map((p) => <li key={p.type}><span className="vbuild-qty">{p.qty}×</span> {PART_BY_TYPE[p.type]?.name ?? p.type} <small className="muted">({p.label})</small></li>)}<li><span className="vbuild-qty">1×</span> Arduino Uno <small className="muted">(already on the bench)</small></li></ul>
      </div>
      <div>
        <h3>Make it really work</h3>
        <ol className="vbuild-goals">
          <li>Wire it: {def.reqs.length ? `${def.reqs.length} connections are checked against the datasheet pinouts` : "every connection is checked"}{def.parts.some((p) => p.type === "led") ? ", plus each LED through its resistor" : ""}.</li>
          <li>Load the sketch generated for your pins (or write your own) and press Run.</li>
          {(def.caseList ?? []).map((c) => <li key={c}>{c}</li>)}
        </ol>
      </div>
    </div>
    <div className="vbuild-status" role="status">
      {progress?.working ? <span className="vbuild-done">✓ You built it and saw it work.</span> : progress ? <span>{progress.done} of {progress.total} build steps verified</span> : <span>Not started yet</span>}
      <span className="vbuild-bar" aria-hidden="true"><span style={{ width: `${progress?.working ? 100 : pct}%` }} /></span>
    </div>
    <div className="inline">
      <Link className="btn btn-primary" href={`/studio/build/${slug}`} data-testid="open-virtual-bench">{progress ? "Continue building on the virtual bench →" : "Build it on the virtual bench →"}</Link>
      <Link className="btn" href={`/experiments/${def.id}`}>Printable build guide</Link>
    </div>
    <p className="small muted">No internet at school? Save the labs on this device first, while you have Wi-Fi:</p>
    <OfflineLabsButton />
    <p className="small muted">The virtual build proves your design and code. It is not a substitute for building the real thing: when you have the parts, build it for real with the next steps.</p>
  </div>;
}
