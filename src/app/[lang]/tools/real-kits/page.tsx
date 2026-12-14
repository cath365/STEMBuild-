import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { RealKits } from "@/components/tools/real-kits";

export const metadata: Metadata = {
  title: "Real Hardware Kits",
  description: "Affordable kit lists for electronics, IoT, networking, solar and software, with local prices you enter, and do-it-for-real tasks that follow each virtual lab.",
};

export default function Page() {
  return <ToolShell slug="real-kits" description="Practise in the virtual labs, then do it for real. Kit lists for each field, priced from your own local suppliers, and the evidence to record for your teacher.">
    <RealKits />
  </ToolShell>;
}
