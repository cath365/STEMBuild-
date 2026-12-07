import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PcbStudioLoader } from "@/components/pcb/pcb-studio-loader";

export const metadata: Metadata = {
  title: "PCB Studio",
  description: "Design a real printed circuit board in the browser: schematic with ERC, verified footprints, 45° routing, ground planes, design-rule checks, a realistic 3D board generated from your layout, and Gerber, drill, BOM and position files.",
};

export default function PcbStudioPage() {
  return <div>
    <PublicHeader />
    <main>
      <h1 className="sr-only">PCB Studio</h1>
      <PcbStudioLoader />
      <section className="container section" aria-labelledby="pcb-how">
        <div className="section-heading"><div><h2 id="pcb-how">How PCB Studio works</h2><p>What is real, and where it stops.</p></div></div>
        <div className="grid grid-3">
          <div className="card"><h3>Schematic first</h3><p className="muted small">Draw the circuit with symbols whose pins are numbered as in the datasheet. The electrical rules check (ERC) finds unconnected pins, undriven power inputs and outputs fighting each other. <b>Update PCB</b> pushes the netlist to the board and keeps your placement and routing.</p></div>
          <div className="card"><h3>A board you can order</h3><p className="muted small">Footprints follow the official KiCad library land patterns. Route at 45°, add vias and ground planes with thermal reliefs, then run DRC against a fab preset or your fab&apos;s own numbers. Exports are Gerber X2, Excellon, BOM and pick-and-place files.</p></div>
          <div className="card"><h3>Honest limits</h3><p className="muted small">There is no autorouter: you route by hand. Component 3D bodies are built from datasheet dimensions, not manufacturer STEP files. Parts whose land patterns are not yet verified (such as the ESP32 module) are left out rather than guessed. Designs save in this browser and as project files.</p></div>
        </div>
        <details className="card" style={{ marginTop: 16 }}>
          <summary><strong>Keyboard shortcuts</strong></summary>
          <ul className="small">
            <li>Schematic: S select · W wire · L label · P power port · Q no-connect · R rotate · / change wire corner · Enter finish · Esc cancel.</li>
            <li>Board: S select · X route · V via (while routing: via + change layer) · Z zone · T text · H hole · O outline · M measure · L switch layer · R rotate · F flip side · Backspace remove last route corner.</li>
            <li>Everywhere: Ctrl+Z / Ctrl+Y undo / redo · Ctrl+S save project file · Delete remove selection · mouse wheel zoom · drag empty space or right-drag to pan.</li>
          </ul>
        </details>
        <p className="small muted" style={{ marginTop: 12 }}>Looking for the guided introduction? The <Link className="text-link" href="/tools/pcb-designer">PCB design trainer</Link> walks through one board step by step.</p>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
