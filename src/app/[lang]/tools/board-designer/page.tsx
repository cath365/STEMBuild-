import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { BoardDesignerLoader } from "@/components/tools/board-designer-loader";

export const metadata: Metadata = {
  title: "Distribution Board Designer",
  description: "Design a consumer unit or three-phase board and the sub-boards it feeds: breaker and cable sizing with derating, armoured sub-mains, voltage drop, Zs, fault level, RCDs, diversity and phase balance, with a printable circuit schedule. Pending electrician review.",
};

export default function Page() {
  return <ToolShell wide slug="board-designer" description="Plan a consumer unit or a three-phase board circuit by circuit, with armoured sub-mains to other boards. Every breaker, cable and RCD is checked, with the reason and the rule behind each result.">
    <BoardDesignerLoader />
  </ToolShell>;
}
