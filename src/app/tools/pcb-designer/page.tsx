import type { Metadata } from "next";
import Link from "next/link";
import { ToolShell } from "@/components/tools/tool-shell";
import { PcbDesigner } from "@/components/tools/pcb-designer";
import { WorkspaceFrame } from "@/components/workspace/workspace-shell";

export const metadata: Metadata = {
  title: "PCB Design & Prototyping",
  description: "Design two-layer printed circuit boards in the browser: place, route, run design-rule checks and export real Gerber and Excellon drill files.",
};

export default function Page() {
  return <ToolShell wide slug="pcb-designer" description="Turn a schematic into a board you can manufacture: place parts, route copper, check the design rules for your fabrication method and export the files a fab or CNC mill needs.">
    <p className="card small" style={{ marginBottom: 12 }}><b>New: <Link className="text-link" href="/pcb-studio">PCB Studio</Link></b>, the full workspace: schematic with ERC, custom board shapes, ground planes, DRC, a realistic 3D board and complete manufacturing files. This trainer stays here for a first, guided board.</p>
    <WorkspaceFrame title="PCB design & prototyping" label="PCB design workspace">
      <PcbDesigner />
    </WorkspaceFrame>
  </ToolShell>;
}
