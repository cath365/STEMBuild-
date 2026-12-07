import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { PrintLab } from "@/components/tools/print-lab";

export const metadata: Metadata = {
  title: "CAD & 3D Printing Lab",
  description: "Design parametric enclosures, standoffs and brackets, export STL, slice to Marlin G-code, simulate the print and troubleshoot failures.",
};

export default function Page() {
  return <ToolShell slug="3d-printing" description="Design a part from dimensions, check it can be printed, slice it into layers and G-code, and learn to diagnose prints that go wrong.">
    <PrintLab />
  </ToolShell>;
}
