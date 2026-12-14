import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { ThermalCamera } from "@/components/tools/thermal-camera";

export const metadata: Metadata = {
  title: "Thermal Camera",
  description: "A virtual infrared thermal camera on a live circuit board: emissivity, reflected temperature, level and span, resolution and fault finding.",
};

export default function Page() {
  return <ToolShell slug="thermal-camera" description="A thermal camera shows heat you cannot see. Point it at a powered board, learn which readings to trust, and find the faulty part.">
    <ThermalCamera />
  </ToolShell>;
}
