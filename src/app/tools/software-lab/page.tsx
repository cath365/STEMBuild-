import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { SoftwareLab } from "@/components/tools/software-lab";

export const metadata: Metadata = {
  title: "Software Lab",
  description: "Write JavaScript or Python in the browser, checked by hidden tests like real CI, fix bugs from user reports, and learn Git: commits, branches, merges and conflicts.",
};

export default function Page() {
  return <ToolShell wide slug="software-lab" description="Practical coding problems from the other labs, auto-tested like real CI, in JavaScript or Python, plus the Git workflow every software team uses.">
    <SoftwareLab />
  </ToolShell>;
}
