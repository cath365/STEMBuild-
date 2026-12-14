import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { SolarDesigner } from "@/components/tools/solar-designer";

export const metadata: Metadata = {
  title: "Solar Home System Designer",
  description: "Size a solar home system for load-shedding or off-grid use: load survey, panels, battery, charge controller, inverter, cables and fuses, an hour-by-hour week simulation, and payback in ZMW.",
};

export default function Page() {
  return <ToolShell wide slug="solar-design" description="Design a real solar home system the way an installer does, then prove it keeps the lights on through a week of load-shedding in the worst month.">
    <SolarDesigner />
  </ToolShell>;
}
