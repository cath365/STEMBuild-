import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { HardwareLabLoader } from "@/components/hwlab/hardware-lab-loader";

export const metadata: Metadata = {
  title: "3D Hardware Lab",
  description: "Inspect real boards in 3D, assemble an Arduino Uno shield, an ESP32 trainer, a Raspberry Pi-style computer or a build-your-own Arduino PCB, and see whether your assembly is correct and what it does.",
};

export default function HardwareLabPage() {
  return <div>
    <PublicHeader />
    <main>
      <h1 className="sr-only">3D Hardware Lab</h1>
      <HardwareLabLoader />
      <section className="container section" aria-labelledby="hw-how">
        <div className="section-heading"><div><h2 id="hw-how">How the 3D Hardware Lab works</h2><p>What it checks, and where it simplifies.</p></div></div>
        <div className="grid grid-3">
          <div className="card"><h3>Real boards, real footprints</h3><p className="muted small">Boards are drawn to their real size (an Uno is 68.6 × 53.3 mm) with every connector, header pin and pad in place. A part only fits a footprint of the right shape, and keyed plugs only go in one way.</p></div>
          <div className="card"><h3>Every pin is checked</h3><p className="muted small">Each hole knows its signal: 5 V, GND, SDA, a GPIO. Each part pin knows what it needs. Plug a module in backwards, put an LED in the wrong way, swap RX and TX or feed 5 V into a 3.3 V pin and the lab tells you what would really happen.</p></div>
          <div className="card"><h3>Where it simplifies</h3><p className="muted small">The bench models supply voltages, polarity, pin functions and LED current, and runs a fixed training program. It is not an analogue (SPICE) simulation and does not run your own code: write and run real code in <Link className="text-link" href="/studio">Maker Studio</Link>.</p></div>
        </div>
        <details className="card" style={{ marginTop: 16 }}>
          <summary><strong>Mouse, touch and keyboard</strong></summary>
          <ul className="small">
            <li>Drag to orbit, right-drag or two fingers to pan, scroll or pinch to zoom. 1–4: 3D, top, front and side views.</li>
            <li>Drag a part from the library onto the board, or tap it and then tap a glowing position. Drag a fitted part to move it.</li>
            <li>R: turn the selected part 180° · Delete: remove · Ctrl+Z / Ctrl+Y: undo / redo · E: exploded view · X: x-ray · L: labels · Esc: cancel.</li>
            <li>No mouse? Open Inspect → Positions, choose a position and place a part from the list.</li>
          </ul>
        </details>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
