import type { Metadata } from "next";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { WorkshopLoader } from "@/components/workshop/workshop-loader";
import { WorkshopTaskPanel } from "@/components/workshop/task-panel";

export const metadata: Metadata = {
  title: "3D Engineering Workshop",
  description: "Design your own parts with parametric CAD, check how they fit, slice and virtually 3D-print them, and assemble your machine in 3D.",
};

export default function WorkshopPage() {
  return <div>
    <PublicHeader />
    <main>
      <h1 className="sr-only">3D Engineering Workshop</h1>
      <WorkshopTaskPanel />
      <WorkshopLoader />
      <section className="container section" aria-labelledby="ws-how">
        <div className="section-heading"><div><h2 id="ws-how">How the Workshop works</h2><p>What is real, and what is still being built.</p></div></div>
        <div className="grid grid-3">
          <div className="card"><h3>Real geometry</h3><p className="muted small">Parts are built by a solid-modelling kernel (manifold-3d) from your parameters: every part is a watertight mesh with exact volume, holes and mounting points. Fillets and chamfers apply to vertical edges and sketch corners.</p></div>
          <div className="card"><h3>Real toolpaths</h3><p className="muted small">The STEMBuild slicer makes walls, solid skins, infill and supports, and writes G-code that is checked by an independent reader. The virtual printer moves along exactly those moves. Real prints also depend on your printer, filament and settings.</p></div>
          <div className="card"><h3>Assemble, wire and code</h3><p className="muted small">Fit parts face to face, copy them in rows or rings, wire boards in 3D, and run Arduino code in simulation. Everything is tested virtually: a real build also depends on your parts, printer and wiring. Still to come: measuring, groups, 2D drawings and very large models.</p></div>
        </div>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
