import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { LabModeSelector } from "@/components/lab-mode-selector";
import { getMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.lab3d.metaTitle, description: t.lab3d.metaDescription };
}

export default async function ThreeDLabPage() {
  const { locale, t: { lab3d: t } } = await getMessages();
  const modes = t.modes.flatMap((item, i) => (i % 2 ? [] : [[item, t.modes[i + 1]] as const]));
  return <div>
    <PublicHeader />
    <main>
      <section className="lab-hero" aria-labelledby="lab-title">
        <div className="container lab-hero-grid">
          <div className="lab-hero-copy">
            <nav className="page-header-crumbs" aria-label="Breadcrumb"><Link href="/">{t.home}</Link><span aria-hidden="true">/</span><span aria-current="page">{t.title}</span></nav>
            <h1 id="lab-title">{t.title}</h1>
            <p className="page-header-description">{t.description}</p>
            {locale !== "en" ? <p className="small muted">{t.englishWorkbench}</p> : null}
            <div className="page-header-actions">
              <a className="btn btn-primary" href="#workbench">{t.openWorkbench}</a>
              <Link className="btn" href="/3d-lab/guided">{t.guided}</Link>
            </div>
            <ul className="lab-hero-modes" aria-label={t.workspaces}>
              {modes.map(([name, what]) => <li key={name}><strong>{name}</strong><span>{what}</span></li>)}
            </ul>
            <p className="lab-hero-note"><Link className="text-link" href="/learn/arduino-led-blink">{t.newHere}</Link></p>
            <p className="lab-hero-note" style={{ marginTop: 8 }}>{t.anyPart} <Link className="text-link" href="/studio">{t.openStudio}</Link></p>
            <p className="lab-hero-note" style={{ marginTop: 8 }}>{t.realBoards} <Link className="text-link" href="/hardware-lab">{t.openHardwareLab}</Link></p>
          </div>
          <div className="lab-ux-hero-visual free circuit-hero" aria-label={t.previewLabel}>
            <div className="circuit-hero-head">
              <span className="lab-ux-diagram-top">CIRCUIT WORKBENCH / STARTER BUILD</span>
              <span className="circuit-hero-check">PIN-MAPPED EXAMPLE</span>
            </div>
            <figure className="circuit-hero-figure">
              <Image
                className="circuit-hero-picture"
                src="/illustrations/arduino-uno-led-breadboard.svg"
                width={920}
                height={510}
                priority
                alt={t.imageAlt}
              />
              <figcaption>
                <strong>Arduino Uno · LED Blink</strong>
                <span>D8 → 330 Ω → LED (+) → GND</span>
              </figcaption>
            </figure>
            <div className="circuit-hero-bottom">
              <span className="lab-ux-diagram-bottom">REAL COMPONENTS · WIRING · CODE · TEST</span>
              <a href="#workbench" className="circuit-hero-link">{t.buildThis} <span aria-hidden="true">↗</span></a>
            </div>
          </div>
        </div>
      </section>

      <section id="workbench" className="container lab3d-section lab-workspace-wide">
        <LabModeSelector />
      </section>

      <section className="container lab3d-next-section">
        <div className="card">
          <div className="eyebrow">{t.limitsEyebrow}</div>
          <h2 style={{marginTop:8}}>{t.limitsTitle}</h2>
          <p className="muted">{t.limitsBefore} <Link href="/3d-lab/guided">{t.limitsLink}</Link>{t.limitsAfter}</p>
        </div>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
