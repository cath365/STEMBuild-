import type { Metadata } from "next";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { MakerStudio } from "@/components/studio/maker-studio";

export const metadata: Metadata = {
  title: "Maker Studio",
  description: "Build any Arduino circuit from real parts on a breadboard, wire it, write the code and run it on a simulated ATmega328P. Includes advanced engineering challenges with an automatic test bench.",
};

export default function StudioPage() {
  return <div>
    <PublicHeader />
    <main>
      <h1 className="sr-only">Maker Studio</h1>
      <MakerStudio />
      <section className="container section" aria-labelledby="studio-how">
        <div className="section-heading"><div><h2 id="studio-how">How the studio works</h2><p>What happens on this page, and where it differs from a real bench.</p></div></div>
        <div className="grid grid-3">
          <div className="card"><h3>Real wiring rules</h3><p className="muted small">Wires join real pins and form electrical nets. Breadboard strips are connected exactly like the metal clips inside a real board, and legs plugged into holes join those strips. The connection check finds shorts, wrong supply voltages and loose ends.</p></div>
          <div className="card"><h3>Real machine code</h3><p className="muted small">Your sketch is compiled with avr-gcc into the same machine code a real Uno runs, and executed instruction by instruction at 16 MHz. Timers, PWM, interrupts, serial and the ADC all behave like the chip.</p></div>
          <div className="card"><h3>Where it simplifies</h3><p className="muted small">The bench check models logic levels, resistor paths and module behaviour, not full analogue circuit physics. Sensors are idealised, and the servo moves instantly. Design and debug here, then build it for real and measure it with the Live hardware monitor.</p></div>
        </div>
        <details className="card" style={{ marginTop: 16 }}>
          <summary><strong>Keyboard and mouse shortcuts</strong></summary>
          <ul className="small">
            <li>Click a pin, then another pin: wire. Click empty space while wiring: add a bend. Esc: remove the last bend, or cancel.</li>
            <li>Drag a part to move it (parts dropped near breadboard holes plug in). Shift-click or drag a box to select several.</li>
            <li>R rotate · Ctrl+D duplicate · Delete remove · Ctrl+Z undo · Ctrl+Y or Ctrl+Shift+Z redo · arrows nudge · Ctrl+A select all.</li>
            <li>Mouse wheel or pinch: zoom. Space+drag, middle mouse or one-finger drag on empty space: pan. 0: zoom to fit.</li>
            <li>Select a wire to recolour or reroute it; drag its handles to bend it or move an end to another pin.</li>
          </ul>
        </details>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
