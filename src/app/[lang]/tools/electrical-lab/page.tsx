import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import Link from "next/link";
import { ElectricalLab } from "@/components/tools/electrical-lab";

export const metadata: Metadata = {
  title: "Electrical Installation Lab",
  description: "Training simulation (pending electrician review): safe isolation, inspection and testing of final circuits, fault finding, circuit design checks and three-phase motor starting.",
};

export default function Page() {
  return <ToolShell wide slug="electrical-lab" description="Practise what electricians do on every job: isolate safely, test in the right order, find hidden faults from real readings, design compliant circuits and size motor starters.">
    <div className="card" style={{ marginBottom: 16 }}>
      <h2 style={{ marginTop: 0 }}>Build a real consumer unit in 3D</h2>
      <p className="small">Fit a 100 A main switch, a 30 mA RCD and type-B MCBs on a DIN rail, choose the twin-and-earth cable for each circuit, and see every circuit checked for Ib ≤ In ≤ Iz, voltage drop and Zs with the same model as this lab.</p>
      <Link className="btn btn-primary" href="/hardware-lab?board=consumer-unit">Open the consumer unit →</Link>{" "}
      <Link className="btn" href="/tools/board-designer">Design your own board →</Link>
    </div>
    <ElectricalLab />
  </ToolShell>;
}
