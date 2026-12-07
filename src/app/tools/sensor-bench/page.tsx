import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { SensorBench } from "@/components/tools/sensor-bench";

export const metadata: Metadata = {
  title: "Sensor Test Bench",
  description: "Twelve real sensors modelled from physics to firmware: thermistors, thermocouples, ultrasonic, load cells, Hall, current, gas, accelerometer, pressure and soil moisture.",
};

export default function Page() {
  return <ToolShell slug="sensor-bench" description="Change the real-world quantity and follow it through the sensor, the electronics and the ADC to the number your code prints. Then calibrate it the way engineers do.">
    <SensorBench />
  </ToolShell>;
}
