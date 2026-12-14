import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { ArrowRightIcon } from "@/components/icons";
import { VIRTUAL_TOOLS } from "@/components/tools/tool-shell";

export const metadata: Metadata = {
  title: "Virtual Electronics Lab",
  description: "Free virtual engineering equipment: circuit bench, oscilloscope, virtual Arduino, sensor bench, electronic load, thermal camera, PCB design, CAD and 3D printing, and a PLC training rig with HMI. No equipment needed.",
};

const ladder = [
  { level: "1", name: "Foundations", tools: "Multimeter, breadboard, resistor colour code, Ohm’s law", here: ["calculators", "multimeter", "bench-psu"] },
  { level: "2", name: "Building, coding and connecting", tools: "Arduino programming, digital logic, serial monitor, IoT and MQTT", here: ["virtual-arduino", "logic", "hardware-monitor", "iot-sandbox", "network-lab", "software-lab", "developer-studio"] },
  { level: "3", name: "Seeing signals and measuring power", tools: "Oscilloscope, sensors and calibration, electronic load, thermal camera", here: ["oscilloscope", "sensor-bench", "electronic-load", "thermal-camera", "solar-design"] },
  { level: "4", name: "Designing products and automating machines", tools: "PCB design and prototyping, parametric CAD and 3D printing, PLCs and HMIs", here: ["pcb-designer", "3d-printing", "design-studio", "plc-trainer", "electrical-lab", "board-designer"], external: "Then move on to the free professional desktop apps: KiCad (PCB), FreeCAD (CAD), LTspice (simulation)" },
  { level: "5", name: "Advanced systems", tools: "ROS 2, control systems, computer vision, TinyML", here: [], external: "Free and open source: ROS 2, OpenCV, Edge Impulse" },
];

export default function ToolsPage() {
  return <div>
    <PublicHeader />
    <main>
      <PageHeader
        crumbs={[{ label: "Home", href: "/" }, { label: "Virtual lab" }]}
        title="Virtual electronics lab"
        description="The instruments an engineering student learns on, working in your browser. Practise measuring, debugging and coding before your parts arrive, then build the real thing."
      />
      <section className="container section">
        <div className="vl-grid">
          {VIRTUAL_TOOLS.map(({ slug, href, name, level, summary, replaces, icon: Icon }) => <Link key={slug} href={href} className="vl-card">
            <div className="vl-card-top"><span className="icon-tile"><Icon /></span><span className="badge">{level}</span></div>
            <h2>{name}</h2>
            <p>{summary}</p>
            <span className="tool-replaces">Replaces: {replaces}</span>
            <span className="vl-open">Open <ArrowRightIcon className="vl-arrow" /></span>
          </Link>)}
        </div>
      </section>

      <section className="container" aria-labelledby="ladder-title">
        <div className="section-heading"><div><h2 id="ladder-title">From a first LED to professional engineering</h2><p>Engineers pick up their tools in roughly this order. Each level builds on the one before.</p></div></div>
        <ol className="vl-ladder">
          {ladder.map((row) => <li key={row.level}>
            <span className="vl-ladder-level">{row.level}</span>
            <div><h3>{row.name}</h3><p>{row.tools}</p></div>
            <div className="vl-ladder-links">
              {row.here.map((slug) => { const tool = VIRTUAL_TOOLS.find((t) => t.slug === slug)!; return <Link key={slug} className="text-link" href={tool.href}>{tool.name}</Link>; })}
              {row.external ? <span className="muted small">{row.external}</span> : null}
            </div>
          </li>)}
        </ol>
        <p className="small muted" style={{ marginTop: 20 }}>Simulations teach the ideas and the measuring habits. Real components behave slightly differently (tolerances, noise, worn batteries), so build the real circuit when you can.</p>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
