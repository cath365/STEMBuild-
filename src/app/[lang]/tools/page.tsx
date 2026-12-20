import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { ArrowRightIcon } from "@/components/icons";
import { VIRTUAL_TOOLS } from "@/components/tools/tool-shell";
import { getMessages } from "@/lib/i18n/server";
import { fill } from "@/lib/i18n/locales";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.toolsPage.metaTitle, description: t.toolsPage.metaDescription };
}

const LADDER = [
  { level: "1", name: "Foundations", tools: "Multimeter, breadboard, resistor colour code, Ohm’s law", here: ["calculators", "multimeter", "bench-psu"] },
  { level: "2", name: "Building, coding and connecting", tools: "Arduino programming, digital logic, serial monitor, IoT and MQTT", here: ["virtual-arduino", "logic", "hardware-monitor", "iot-sandbox", "network-lab", "software-lab", "developer-studio"] },
  { level: "3", name: "Seeing signals and measuring power", tools: "Oscilloscope, sensors and calibration, electronic load, thermal camera", here: ["oscilloscope", "sensor-bench", "electronic-load", "thermal-camera", "solar-design"] },
  { level: "4", name: "Designing products and automating machines", tools: "PCB design and prototyping, parametric CAD and 3D printing, PLCs and HMIs", here: ["pcb-designer", "3d-printing", "design-studio", "plc-trainer", "electrical-lab", "board-designer"], external: "Then move on to the free professional desktop apps: KiCad (PCB), FreeCAD (CAD), LTspice (simulation)" },
  { level: "5", name: "Advanced systems", tools: "ROS 2, control systems, computer vision, TinyML", here: [], external: "Free and open source: ROS 2, OpenCV, Edge Impulse" },
];

export default async function ToolsPage() {
  const { locale, t: { toolsPage: t } } = await getMessages();
  const cards = t.tools as Record<string, { name: string; summary: string; replaces: string }>;
  const text = (tool: (typeof VIRTUAL_TOOLS)[number]) => cards[tool.slug] ?? tool;
  const levelText = (level: string) => level.startsWith("Level ") ? fill(t.level, { n: level.slice(6) }) : level === "All levels" ? t.allLevels : level === "Real hardware" ? t.realHardware : level;
  return <div>
    <PublicHeader />
    <main>
      <PageHeader
        crumbs={[{ label: t.home, href: "/" }, { label: t.crumb }]}
        title={t.title}
        description={t.description}
      />
      <section className="container section">
        {locale !== "en" ? <p className="small muted" style={{ marginTop: 0 }}>{t.englishTools}</p> : null}
        <div className="vl-grid">
          {VIRTUAL_TOOLS.map((tool) => { const { slug, href, level, icon: Icon } = tool; const { name, summary, replaces } = text(tool); return <Link key={slug} href={href} className="vl-card">
            <div className="vl-card-top"><span className="icon-tile"><Icon /></span><span className="badge">{levelText(level)}</span></div>
            <h2>{name}</h2>
            <p>{summary}</p>
            <span className="tool-replaces">{fill(t.replaces, { list: replaces })}</span>
            <span className="vl-open">{t.open} <ArrowRightIcon className="vl-arrow" /></span>
          </Link>; })}
        </div>
      </section>

      <section className="container" aria-labelledby="ladder-title">
        <div className="section-heading"><div><h2 id="ladder-title">{t.ladderTitle}</h2><p>{t.ladderLead}</p></div></div>
        <ol className="vl-ladder">
          {LADDER.map((row, i) => { const words: { name: string; tools: string; external?: string } = t.ladder[i] ?? row; return <li key={row.level}>
            <span className="vl-ladder-level">{row.level}</span>
            <div><h3>{words.name}</h3><p>{words.tools}</p></div>
            <div className="vl-ladder-links">
              {row.here.map((slug) => { const tool = VIRTUAL_TOOLS.find((t) => t.slug === slug)!; return <Link key={slug} className="text-link" href={tool.href}>{text(tool).name}</Link>; })}
              {words.external ? <span className="muted small">{words.external}</span> : null}
            </div>
          </li>; })}
        </ol>
        <p className="small muted" style={{ marginTop: 20 }}>{t.ladderNote}</p>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
