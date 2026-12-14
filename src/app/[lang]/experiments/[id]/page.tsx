import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { notFound } from "next/navigation";
import { BUILD_GUIDE } from "@/lib/studio/experiments/led-d8";
import { PROJECT_BY_ID as BASE_BY_ID, PROJECTS as BASE, projectCode } from "@/lib/studio/experiments/projects";
import { BUILD_DEFS } from "@/lib/studio/experiments/build-projects";

const PROJECTS = [...BASE, ...BUILD_DEFS];
const PROJECT_BY_ID = { ...BASE_BY_ID, ...Object.fromEntries(BUILD_DEFS.map((d) => [d.id, d])) };
import type { BuildGuide } from "@/lib/studio/experiments/framework";
import type { StudioDoc } from "@/lib/studio/circuit";

/** Every reference experiment's guide; firmware for projects is generated for the guide's default pins. */
function guideFor(id: string): BuildGuide | null {
  if (id === "led-d8") return BUILD_GUIDE;
  const def = PROJECT_BY_ID[id];
  if (!def) return null;
  return { ...def.guide, firmware: projectCode(def, { version: 1, parts: [], wires: [], code: "" } as unknown as StudioDoc, {}) };
}

export function generateStaticParams() {
  return [{ id: "led-d8" }, ...PROJECTS.map((p) => ({ id: p.id }))];
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const g = guideFor((await params).id);
  return g ? { title: g.title, description: g.objective } : { title: "Build guide" };
}

/** A schematic of the series loop, drawn to standard symbols. */
function Schematic() {
  return <svg viewBox="0 0 520 170" role="img" aria-label="Schematic: Arduino D8, through a 220 ohm resistor, to the LED anode; LED cathode to GND" className="guide-schematic">
    <g fill="none" stroke="#0f172a" strokeWidth="2">
      <rect x="10" y="30" width="90" height="110" rx="6" />
      <path d="M100 55 H170" /><path d="M170 55 l6 -10 l12 20 l12 -20 l12 20 l12 -20 l12 20 l6 -10" /><path d="M242 55 H320" />
      <path d="M320 40 V70" /><path d="M320 55 L350 40 V70 Z" fill="#fde68a" /><path d="M350 40 V70" />
      <path d="M350 55 H430 V115 H100" />
      <path d="M330 32 l8 -10 M338 36 l8 -10" stroke="#ef4444" />
    </g>
    <g fontFamily="system-ui, sans-serif" fontSize="13" fill="#0f172a">
      <text x="22" y="24">Arduino Uno</text><text x="70" y="60" textAnchor="end">D8</text><text x="70" y="120" textAnchor="end">GND</text>
      <text x="206" y="35" textAnchor="middle">R1 220 Ω</text><text x="335" y="95" textAnchor="middle">LED1 (red)</text>
      <text x="300" y="50" textAnchor="end" fontSize="11">+</text><text x="365" y="50" fontSize="11">−</text>
      <text x="440" y="90">≈ 13.6 mA</text>
    </g>
  </svg>;
}

export default async function GuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = guideFor(id);
  if (!g) notFound();
  return <div>
    <PublicHeader />
    <main className="container section guide">
      <nav className="page-header-crumbs" aria-label="Breadcrumb"><Link href="/studio">Maker Studio</Link><span aria-hidden="true">/</span><span aria-current="page">Build guide</span></nav>
      <h1>{g.title}</h1>
      <p className="lead">{g.objective}</p>
      <p className="small muted">Practise it first in <Link className="text-link" href="/studio">Maker Studio</Link> (Experiment tab), then build it for real with this guide.</p>

      {id === "led-d8" ? <><h2>Circuit</h2><Schematic /></> : null}

      <h2>Bill of materials</h2>
      <table className="guide-table"><thead><tr><th>Qty</th><th>Part</th></tr></thead><tbody>{g.bom.map((b) => <tr key={b.item}><td>{b.qty}</td><td>{b.item}</td></tr>)}</tbody></table>

      <h2>Wiring table</h2>
      <table className="guide-table"><thead><tr><th>From</th><th>To</th><th>How</th></tr></thead><tbody>{g.wiring.map((w) => <tr key={w.from + w.to}><td>{w.from}</td><td>{w.to}</td><td>{w.via}</td></tr>)}</tbody></table>

      <h2>Voltages, current and power</h2>
      <ul>{g.electrical.map((e) => <li key={e}>{e}</li>)}</ul>

      <h2>Firmware</h2>
      <pre className="guide-code"><code>{g.firmware}</code></pre>

      <h2>Assembly</h2>
      <ol>{g.steps.map((st) => <li key={st}>{st}</li>)}</ol>

      <h2>Safety</h2>
      <ul className="guide-safety">{g.safety.map((st) => <li key={st}>{st}</li>)}</ul>

      <h2>Testing and expected results</h2>
      <ul>{g.testing.map((st) => <li key={st}>{st}</li>)}</ul>

      <h2>Common mistakes</h2>
      <ul>{g.mistakes.map((st) => <li key={st}>{st}</li>)}</ul>

      <h2>Troubleshooting</h2>
      <table className="guide-table"><thead><tr><th>Symptom</th><th>Check</th></tr></thead><tbody>{g.troubleshooting.map((t) => <tr key={t.symptom}><td>{t.symptom}</td><td>{t.check}</td></tr>)}</tbody></table>

      <h2>What the simulation does not model</h2>
      <ul>{g.limitations.map((st) => <li key={st}>{st}</li>)}</ul>
    </main>
    <PublicFooter />
  </div>;
}
