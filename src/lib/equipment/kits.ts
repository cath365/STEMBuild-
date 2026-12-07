// Real-hardware bridge: affordable kits for each field and "do it for real" tasks that follow the
// virtual labs. Prices are entered by each school from local suppliers (we do not invent prices).

export type KitItem = { part: string; qty: number; note: string };
export type RealTask = { title: string; lab: string; steps: string[]; evidence: string[] };
export type Kit = { id: string; field: string; summary: string; items: KitItem[]; tasks: RealTask[]; safety: string };

export const KITS: Kit[] = [
  {
    id: "electronics", field: "Electronics", summary: "A starter bench for circuits, measurement and soldering.",
    items: [
      { part: "Arduino Uno (or compatible)", qty: 1, note: "With USB cable" },
      { part: "Solderless breadboard, 830 holes", qty: 1, note: "" },
      { part: "Jumper wires (M–M, M–F)", qty: 40, note: "Mixed colours" },
      { part: "Resistor assortment (10 Ω–1 MΩ)", qty: 1, note: "E12 values" },
      { part: "5 mm LEDs, assorted colours", qty: 20, note: "" },
      { part: "Digital multimeter", qty: 1, note: "With continuity buzzer and fused 10 A range" },
      { part: "Bench power supply 0–30 V, 0–5 A", qty: 1, note: "One per lab is enough to start" },
      { part: "Soldering iron (temperature controlled), solder, flux", qty: 1, note: "Lead-free solder for school use" },
    ],
    tasks: [
      { title: "LED with current limiting, measured", lab: "/tools/bench-psu", steps: ["Calculate the resistor for 15 mA from 5 V", "Build it on the breadboard", "Set the supply current limit to 30 mA first, then power it", "Measure the LED voltage and the current"], evidence: ["Photo of the circuit", "Calculated vs measured current", "LED forward voltage reading"] },
      { title: "Voltage divider for a sensor", lab: "/tools/multimeter", steps: ["Build a 10 kΩ + LDR divider", "Measure the midpoint in dark and light", "Compare with the calculation"], evidence: ["Table of readings", "One sentence explaining the difference from theory"] },
    ],
    safety: "Hot soldering irons: use a stand, work ventilated, wash hands after handling solder.",
  },
  {
    id: "iot", field: "IoT", summary: "Connected sensing with Wi-Fi and MQTT.",
    items: [
      { part: "ESP32 development board", qty: 1, note: "With USB cable" },
      { part: "Capacitive soil-moisture sensor", qty: 1, note: "Not the resistive fork type: it corrodes" },
      { part: "DHT22 or BME280 temperature/humidity sensor", qty: 1, note: "" },
      { part: "5 V relay module (opto-isolated)", qty: 1, note: "For pump control demonstrations at low voltage only" },
      { part: "18650 Li-ion cell + holder with protection", qty: 1, note: "For battery-life experiments" },
      { part: "Small 5 V water pump + tubing", qty: 1, note: "Low-voltage demo only" },
    ],
    tasks: [
      { title: "Publish real soil moisture to MQTT", lab: "/tools/iot-sandbox", steps: ["Download the sketch from the IoT sandbox", "Calibrate the probe in air (dry) and in water (wet)", "Publish to a test broker", "Subscribe from a phone or laptop and watch readings arrive"], evidence: ["Screenshot of messages arriving", "Your dry and wet calibration values", "Measured RSSI at two distances"] },
      { title: "Automate a pump with hysteresis", lab: "/tools/iot-sandbox", steps: ["Wire the relay to the 5 V pump (never mains)", "Implement ON below the low threshold, OFF above the high one", "Run for a day and log"], evidence: ["Log of moisture and pump state", "Photo of the wiring"] },
    ],
    safety: "Keep pump experiments at low voltage. Mains pumps must be wired by a qualified electrician.",
  },
  {
    id: "networking", field: "Networking", summary: "A small switched and routed network.",
    items: [
      { part: "Unmanaged 8-port switch", qty: 1, note: "" },
      { part: "Managed switch with VLAN support", qty: 1, note: "For VLAN exercises" },
      { part: "Home/SOHO router with DHCP", qty: 1, note: "Or a Raspberry Pi as a router" },
      { part: "Cat6 patch cables", qty: 6, note: "Mixed lengths" },
      { part: "RJ45 crimp tool, connectors, cable tester", qty: 1, note: "For cable-making practice" },
    ],
    tasks: [
      { title: "Build and test a two-subnet network", lab: "/tools/network-lab", steps: ["Configure two subnets through the router", "Set static IPs, masks and gateways on two laptops", "ping and traceroute between them", "Break the gateway on one side and diagnose it"], evidence: ["ip addr / ipconfig output from both hosts", "traceroute output", "What you broke, what you saw, how you fixed it"] },
      { title: "Make and test a patch cable", lab: "/tools/network-lab", steps: ["Crimp a T568B cable", "Test it with the cable tester", "Use it in your network"], evidence: ["Photo of the tester showing all 8 pairs"] },
    ],
    safety: "Only test networks you own or have written permission to test.",
  },
  {
    id: "power", field: "Power & solar", summary: "Low-voltage solar and battery practice.",
    items: [
      { part: "Solar panel 50–100 Wp", qty: 1, note: "" },
      { part: "PWM or MPPT charge controller, 12 V", qty: 1, note: "" },
      { part: "12 V battery (LiFePO₄ or sealed lead-acid)", qty: 1, note: "With an inline fuse at the positive terminal" },
      { part: "12 V DC LED lamp", qty: 2, note: "" },
      { part: "DC isolator switch, fuse holder, MC4 connectors", qty: 1, note: "" },
      { part: "Clamp meter (DC capable)", qty: 1, note: "" },
    ],
    tasks: [
      { title: "Size and build a 12 V lighting system", lab: "/tools/solar-design", steps: ["Size it in the solar designer for two lamps, 5 hours a night", "Wire panel → controller → battery → load, fuse at the battery first", "Log battery voltage morning and evening for three days"], evidence: ["Your design CSV", "Wiring photo showing the fuse and isolator", "Three days of voltage readings vs the simulation"] },
    ],
    safety: "Battery shorts can start fires: fit the fuse before connecting anything else. Building and household wiring stays with qualified electricians.",
  },
  {
    id: "software", field: "Software", summary: "Any computer, phone or Raspberry Pi.",
    items: [
      { part: "Computer with VS Code (or any editor)", qty: 1, note: "School PCs are fine" },
      { part: "Node.js and Python installed", qty: 1, note: "Both free" },
      { part: "Free Git hosting account (e.g. GitHub)", qty: 1, note: "Optional, for sharing" },
    ],
    tasks: [
      { title: "Run your solution outside STEMBuild", lab: "/tools/software-lab", steps: ["Download an exercise with its checks", "Run it with node or python", "Commit it with git and push it to a repository"], evidence: ["Terminal output showing all checks passed", "Link to the repository or a screenshot of git log"] },
    ],
    safety: "Never commit passwords or keys. Share only code you wrote or are allowed to share.",
  },
];

export const PRICE_KEY = "stembuild-kit-prices-v1";
export function parsePrices(raw: string | null): Record<string, number> {
  try { const v = JSON.parse(raw ?? "{}"); return Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === "number" && Number.isFinite(n) && n >= 0)) as Record<string, number>; } catch { return {}; }
}
export function kitTotal(kit: Kit, prices: Record<string, number>) {
  let total = 0, priced = 0;
  for (const item of kit.items) { const p = prices[`${kit.id}:${item.part}`]; if (p !== undefined) { total += p * item.qty; priced++; } }
  return { total, priced, missing: kit.items.length - priced };
}
