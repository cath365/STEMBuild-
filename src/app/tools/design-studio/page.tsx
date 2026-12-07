import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { DesignStudioLoader } from "@/components/design/design-studio-loader";

export const metadata: Metadata = {
  title: "Design & 3D Print Studio",
  description: "Sketch any shape, turn it into a 3D part, mount motors, batteries and electronics, check the design will work, and prepare it for the 3D printer of your choice.",
};

export default function Page() {
  return <ToolShell slug="design-studio" description="Draw any outline, make it 3D, mount real parts on it and find out whether it will work before you buy or print anything. Then choose a printer and material, check the part fits and print-ready, and download the file for your slicer.">
    <DesignStudioLoader />
  </ToolShell>;
}
