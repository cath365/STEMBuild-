import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { ElectronicLoad } from "@/components/tools/electronic-load";

export const metadata: Metadata = {
  title: "DC Electronic Load",
  description: "A virtual programmable DC electronic load: test batteries, power supplies, chargers and solar panels in CC, CR, CV and CP modes.",
};

export default function Page() {
  return <ToolShell slug="electronic-load" description="An electronic load is the opposite of a power supply: it draws a precise, controlled current, so you can measure how a battery, supply or solar panel really behaves under load.">
    <ElectronicLoad />
  </ToolShell>;
}
