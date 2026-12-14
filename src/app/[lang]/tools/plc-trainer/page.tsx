import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { PlcTrainer } from "@/components/tools/plc-trainer";

export const metadata: Metadata = {
  title: "PLC Training Rig & HMI",
  description: "Program a PLC in ladder logic with timers and counters, run it against motor, traffic-light, conveyor and tank simulations, build an HMI and commission it.",
};

export default function Page() {
  return <ToolShell slug="plc-trainer" description="Industrial automation from first principles: read the wiring, write ladder logic, watch power flow live, add an HMI and prove your program with a commissioning test.">
    <PlcTrainer />
  </ToolShell>;
}
