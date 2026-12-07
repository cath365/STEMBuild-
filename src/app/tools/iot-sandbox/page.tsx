import type { Metadata } from "next";
import { ToolShell } from "@/components/tools/tool-shell";
import { IotSandbox } from "@/components/tools/iot-sandbox";

export const metadata: Metadata = {
  title: "IoT Cloud Sandbox",
  description: "Connect sensor nodes over Wi-Fi, BLE or LoRa links to an MQTT broker, build a dashboard, automate irrigation, make a node last a year on batteries and secure the broker.",
};

export default function Page() {
  return <ToolShell wide slug="iot-sandbox" description="A connected farm you can break and fix: real MQTT behaviour, real radio link budgets, battery life, automation and security, then the same sketch on a real ESP32.">
    <IotSandbox />
  </ToolShell>;
}
