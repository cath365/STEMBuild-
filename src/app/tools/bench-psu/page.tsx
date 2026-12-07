import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { BenchPsu } from "@/components/tools/bench-psu";

export const metadata: Metadata = {
  title: "Bench Power Supply",
  description: "A CV/CC bench power supply with current limiting, over-voltage protection and real loads: resistors, LEDs, motors, short circuits and microcontroller boards.",
};

export default function Page() {
  return <ToolShell slug="bench-psu" description="Learn the instrument every electronics lab is built around: set the current limit first, read voltage and current together, and see constant-voltage and constant-current modes at work.">
    <BenchPsu />
  </ToolShell>;
}
