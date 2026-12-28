import Link from "next/link";
import { Brand } from "@/components/brand";
import { GraphicsSetting } from "@/components/graphics-setting";
import { fill } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/server";
import { ContactLine } from "@/components/contact-line";

const YEAR = new Date().getFullYear();

export async function PublicFooter() {
  const { t } = await getMessages();
  const f = t.footer;
  const columns: { title: string; links: [string, string][] }[] = [
    { title: f.learn, links: [[f.projects, "/projects"], [f.firstRobot, "/learning-paths/first-robot"], [f.sampleLesson, "/showcase/smart-environment-monitor"], [f.components, "/components"], [t.common.nav.tech, "/tech-intelligence"]] },
    { title: f.tools, links: [[f.lab3d, "/3d-lab"], [f.virtualLab, "/tools"], [f.virtualArduino, "/tools/virtual-arduino"], [f.monitor, "/hardware-monitor"]] },
    { title: f.schools, links: [[f.teacherGuide, "/teachers"], [t.quickStart.link, "/quick-start"], [f.howItHelps, "/how-it-helps"], [f.about2, "/about"], [f.privacy, "/privacy"], [f.signIn, "/login"]] },
  ];
  return <footer className="site-footer">
    <div className="container site-footer-inner">
      <div className="site-footer-about">
        <Brand label={t.common.homeLink} />
        <p>{f.about}</p>
        <ContactLine />
      </div>
      {columns.map((column) => <nav key={column.title} aria-label={fill(f.links, { title: column.title })}>
        <h2>{column.title}</h2>
        <ul>{column.links.map(([label, href]) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>
      </nav>)}
    </div>
    <div className="container site-footer-base">
      <span>© {YEAR} STEMBuild</span>
      <span>{f.lowBandwidth}</span>
      <GraphicsSetting compact />
    </div>
  </footer>;
}
