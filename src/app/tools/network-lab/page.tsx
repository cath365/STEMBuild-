import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { NetworkLab } from "@/components/tools/network-lab";

export const metadata: Metadata = {
  title: "Network Lab",
  description: "Troubleshoot real network faults: subnet masks, gateways, duplicate IPs, DNS, VLANs, switching loops, firewall ACLs and DHCP, using ping, traceroute, nslookup and ip.",
};

export default function Page() {
  return <ToolShell wide slug="network-lab" description="Eight broken networks to diagnose and fix with the same commands technicians use on real machines. Packets are routed hop by hop, so the symptoms are the real ones.">
    <NetworkLab />
  </ToolShell>;
}
