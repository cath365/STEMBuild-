import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { BoxIcon, CalculatorIcon, ChipIcon, CubeIcon, LoadIcon, LogicIcon, MultimeterIcon, PcbIcon, PlcIcon, PrinterIcon, RouteIcon, ScopeIcon, SensorIcon, ThermalIcon, UsbIcon } from "@/components/icons";

export type ToolInfo = { slug: string; href: string; name: string; level: string; summary: string; replaces: string; icon: (props: { className?: string }) => React.ReactElement };

// Ordered basic → advanced, mirroring the tools engineers pick up as they progress.
export const VIRTUAL_TOOLS: ToolInfo[] = [
  { slug: "calculators", href: "/tools/calculators", name: "Engineering calculators", level: "Level 1", icon: CalculatorIcon, summary: "Ohm’s law, resistor colour codes, LED resistors, voltage dividers, RC and 555 timers, battery life.", replaces: "Calculator, datasheets, colour chart" },
  { slug: "multimeter", href: "/tools/multimeter", name: "Circuit bench & multimeter", level: "Level 1", icon: MultimeterIcon, summary: "Build circuits from batteries, resistors, LEDs and switches, then measure volts, amps, ohms and continuity.", replaces: "Breadboard, components, multimeter" },
  { slug: "bench-psu", href: "/tools/bench-psu", name: "Bench power supply", level: "Level 1–2", icon: LoadIcon, summary: "CV/CC lab supply with current limiting and over-voltage protection, driving resistors, LEDs, motors, shorts and boards.", replaces: "Lab bench power supply" },
  { slug: "circuit-simulator", href: "/tools/circuit-simulator", name: "Live circuit simulator", level: "Level 1–3", icon: MultimeterIcon, summary: "Draw any circuit and watch it run: moving current, voltage colours, a live graph, capacitors, transistors, op-amps, a 555 timer, relays and more. 23 ready-made circuits to explore.", replaces: "Breadboard, parts kit, bench power supply" },
  { slug: "logic", href: "/tools/logic", name: "Logic gate lab", level: "Level 2", icon: LogicIcon, summary: "AND, OR, NOT, XOR and the rest, with truth tables, adders and real-world logic circuits.", replaces: "74HC logic ICs, breadboard" },
  { slug: "virtual-arduino", href: "/tools/virtual-arduino", name: "Virtual Arduino Uno", level: "Level 2", icon: ChipIcon, summary: "Write Arduino C++, compile it in the browser and run it on an emulated ATmega328P with LEDs, buttons, sensors and a serial monitor.", replaces: "Arduino Uno, USB cable, LEDs, sensors" },
  { slug: "hardware-lab", href: "/hardware-lab", name: "3D Hardware Lab", level: "Level 2–4", icon: BoxIcon, summary: "Inspect real boards in 3D and assemble an Uno shield, an ESP32 trainer, a Pi-style computer or a build-your-own Arduino. Every pin is checked, and the board shows what it would really do.", replaces: "Boards, modules, soldering practice kits" },
  { slug: "oscilloscope", href: "/tools/oscilloscope", name: "Oscilloscope & signal generator", level: "Level 3", icon: ScopeIcon, summary: "Watch signals change over time through filters, PWM and rectifiers, with timebase, volts/div, trigger and measurements.", replaces: "Oscilloscope, function generator" },
  { slug: "sensor-bench", href: "/tools/sensor-bench", name: "Sensor test bench", level: "Level 2–3", icon: SensorIcon, summary: "12 real sensors from thermistors to load cells, gas and pressure: signal chain, noise, non-linearity and real calibration procedures.", replaces: "Sensor kits, reference meters, calibration weights" },
  { slug: "software-lab", href: "/tools/software-lab", name: "Software lab", level: "Level 2–4", icon: ChipIcon, summary: "JavaScript and Python exercises from IoT, networking and electronics, checked by hidden tests like real CI, plus Git commits, branches, merges and conflicts.", replaces: "Code editor, test runner, Git" },
  { slug: "developer-studio", href: "/tools/developer-studio", name: "Developer Studio", level: "Level 2–5", icon: ChipIcon, summary: "Real software development in the browser: JavaScript, TypeScript, Python and C++ with tests, web pages with live phone/desktop preview, SQL on SQLite, a terminal with Git, pull requests and CI, an HTTP client, a debugger, and career tracks from web to cybersecurity.", replaces: "VS Code, terminal, GitHub, Postman, database client" },
  { slug: "network-lab", href: "/tools/network-lab", name: "Network lab", level: "Level 2–4", icon: RouteIcon, summary: "Diagnose and fix broken networks: subnet masks, gateways, duplicate IPs, DNS, VLANs, switching loops, firewall rules and DHCP, with ping, traceroute and nslookup.", replaces: "Switches, routers, cabling, network test bench" },
  { slug: "iot-sandbox", href: "/tools/iot-sandbox", name: "IoT cloud sandbox", level: "Level 2–4", icon: SensorIcon, summary: "Sensor nodes on Wi-Fi, BLE or LoRa links publish to an MQTT broker: dashboards, wildcards, QoS, retained messages, automation, battery life and broker security.", replaces: "ESP32 nodes, MQTT broker, LoRa gateway, IoT dashboard" },
  { slug: "electrical-lab", href: "/tools/electrical-lab", name: "Electrical installation lab", level: "Level 3–4", icon: MultimeterIcon, summary: "Safe isolation, inspection and testing (R1+R2, insulation, polarity, Zs, RCD), hidden faults, circuit design and motor starting. Pending electrician review.", replaces: "Multifunction installation tester, training rig" },
  { slug: "board-designer", href: "/tools/board-designer", name: "Distribution board designer", level: "Level 4", icon: MultimeterIcon, summary: "Design a consumer unit or three-phase board and its armoured sub-mains: size breakers and cables with derating, check voltage drop, Zs, fault level, RCDs, diversity and phase balance, and print the schedule. Pending electrician review.", replaces: "Cable sizing software, design spreadsheets" },
  { slug: "solar-design", href: "/tools/solar-design", name: "Solar home system designer", level: "Level 2–4", icon: LoadIcon, summary: "Size panels, battery, controller, inverter, cables and fuses for a real household, then simulate a week of load-shedding hour by hour, with payback in ZMW.", replaces: "Installer sizing sheets, site survey, design software" },
  { slug: "electronic-load", href: "/tools/electronic-load", name: "DC electronic load", level: "Level 3", icon: LoadIcon, summary: "Test batteries, power supplies, chargers and solar panels in CC, CR, CV and CP modes, with 4-wire sense, protections and capacity tests.", replaces: "Programmable DC electronic load" },
  { slug: "thermal-camera", href: "/tools/thermal-camera", name: "Thermal camera", level: "Level 3", icon: ThermalIcon, summary: "Find hot spots and faults on a live board. Learn emissivity, reflected temperature, level/span and resolution limits.", replaces: "Infrared thermal imaging camera" },
  { slug: "pcb-designer", href: "/tools/pcb-designer", name: "PCB design & prototyping", level: "Level 3–4", icon: PcbIcon, summary: "Place, route and design-rule-check two-layer boards, then export real Gerber and drill files for a fab, CNC mill or home etching.", replaces: "PCB CAD software, fab DRC, prototyping workshop" },
  { slug: "3d-printing", href: "/tools/3d-printing", name: "CAD & 3D printing lab", level: "Level 3–4", icon: PrinterIcon, summary: "Design parametric enclosures and brackets, export STL, slice to real G-code, simulate the print and troubleshoot failures.", replaces: "Parametric CAD, slicer, FDM 3D printer" },
  { slug: "design-studio", href: "/tools/design-studio", name: "Design & 3D print studio", level: "Level 4", icon: CubeIcon, summary: "Sketch any shape, turn it into a 3D part, mount motors, batteries and boards, check it will really work, then prepare it for the 3D printer you choose.", replaces: "CAD software, slicer pre-check, parts calculator" },
  { slug: "plc-trainer", href: "/tools/plc-trainer", name: "PLC training rig & HMI", level: "Level 3–4", icon: PlcIcon, summary: "Program ladder logic with timers and counters, run it against motor, traffic, conveyor and tank simulations, add an HMI and commission it.", replaces: "PLC trainer, I/O panel, HMI touch screen" },
  { slug: "real-kits", href: "/tools/real-kits", name: "Real hardware kits", level: "All levels", icon: BoxIcon, summary: "Kit lists for each field priced from your own local suppliers, and do-it-for-real tasks with the evidence to record.", replaces: "Shopping lists, practical worksheets" },
  { slug: "hardware-monitor", href: "/hardware-monitor", name: "Live hardware monitor", level: "Real hardware", icon: UsbIcon, summary: "When you do have a board: plug it in over USB and graph its real serial output.", replaces: "Arduino IDE Serial Monitor & Plotter" },
];

export function ToolShell({ slug, description, children, wide = false }: { slug: string; description: string; children: React.ReactNode; wide?: boolean }) {
  const tool = VIRTUAL_TOOLS.find((item) => item.slug === slug)!;
  return <div>
    <PublicHeader />
    <main>
      <PageHeader crumbs={[{ label: "Home", href: "/" }, { label: "Virtual lab", href: "/tools" }, { label: tool.name }]} title={tool.name} description={description} />
      <nav className="container tool-tabs" aria-label="Virtual lab tools">
        {VIRTUAL_TOOLS.map((item) => <Link key={item.slug} href={item.href} aria-current={item.slug === slug ? "page" : undefined}>{item.name}</Link>)}
      </nav>
      <section className={wide ? "section ws-wide" : "container section"} style={{ paddingTop: 24 }}>{children}</section>
    </main>
    <PublicFooter />
  </div>;
}
