import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { BoardPicker } from "@/components/learn/component-lab";
import { RoadmapProgress } from "@/components/learn/roadmap-progress";
import { PlacementCheck } from "@/components/learn/placement-check";
import { componentCatalog } from "@/lib/build-catalog";
import { COMPONENT_GUIDES } from "@/lib/learn/guides";
import { CAREER_ROLES, ROADMAP } from "@/lib/learn/roadmap";
import { getMessages } from "@/lib/i18n/server";
import { fill } from "@/lib/i18n/locales";
import { PROJECT_TEXT } from "@/lib/i18n/projects-text";
import { stageText, type StartText } from "@/lib/i18n/start-text";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.start.metaTitle, description: t.start.metaDescription };
}

const NAMES = Object.fromEntries(componentCatalog.map((c) => [c.slug, c.name]));
const STUDIO_READY = COMPONENT_GUIDES.filter((g) => g.studio).map((g) => g.slug);
const CORE_COUNT = ROADMAP.reduce((n, s) => n + s.core.length, 0);

/** Pairs [title, text, title, text, …] from a flat list. */
const pairs = (list: readonly string[]) => list.flatMap((item, i) => (i % 2 ? [] : [[item, list[i + 1]] as const]));

export default async function StartPage() {
  const { locale, t: messages } = await getMessages();
  const projectTitles = Object.fromEntries(ROADMAP.map((s) => [s.project.slug, locale === "en" ? s.project.title : PROJECT_TEXT[locale][s.project.slug]?.title ?? s.project.title]));
  const t: StartText = { ...messages.start, projectTitles };
  const roleName = Object.fromEntries(ROADMAP.map((s, i) => [s.id, `${i + 1}. ${stageText(t, s).title}`]));
  return <div>
    <PublicHeader />
    <main>
      <section className="sample-hero start-hero">
        <div className="container">
          <div className="eyebrow">{t.eyebrow}</div>
          <h1>{t.title}</h1>
          <p className="lead">{fill(t.lead, { count: CORE_COUNT })}</p>
          {locale !== "en" ? <p className="small muted">{t.englishLessons}</p> : null}
          <div className="inline" style={{ marginTop: 18 }}>
            <a className="btn btn-primary" href="#roadmap">{t.seeRoadmap}</a>
            <Link className="btn" href="/studio">{t.noParts}</Link>
          </div>
        </div>
      </section>

      <div className="container section stack">
        <PlacementCheck names={NAMES} t={t} />

        <section className="card" aria-labelledby="board-heading">
          <div className="eyebrow">{t.boardEyebrow}</div>
          <h2 id="board-heading" style={{ marginTop: 8 }}>{t.boardTitle}</h2>
          <p className="small muted">{t.boardLead}</p>
          <BoardPicker label={t.boardGroup} logic={t.logic} locale={locale} />
        </section>

        <section aria-labelledby="lesson-heading">
          <h2 id="lesson-heading">{t.howTitle}</h2>
          <ol className="lesson-steps">{pairs(t.how).map(([title, text], i) => <li key={title} className="card"><span className="roadmap-number" aria-hidden="true">{i + 1}</span><h3>{title}</h3><p className="small muted">{text}</p></li>)}</ol>
        </section>

        <section id="roadmap" aria-labelledby="roadmap-heading">
          <h2 id="roadmap-heading">{t.roadmapTitle}</h2>
          <p className="muted">{t.roadmapLeadBefore} <small className="sim-key">sim</small> {t.roadmapLeadAfter}</p>
          <RoadmapProgress names={NAMES} studioReady={STUDIO_READY} t={t} />
        </section>

        <section aria-labelledby="career-heading">
          <h2 id="career-heading">{t.careerTitle}</h2>
          <p className="muted">{t.careerLead}</p>
          <div className="career-grid">{CAREER_ROLES.map((role, i) => <div key={role.title} className="card">
            <h3>{t.careers[i]?.title ?? role.title}</h3>
            <p className="small muted">{t.careers[i]?.what ?? role.what}</p>
            <p className="small"><strong>{t.focusOn}</strong> {role.stages.map((s) => roleName[s]).join(" · ")}</p>
          </div>)}</div>
        </section>

        <section className="card" aria-labelledby="portfolio-heading">
          <div className="eyebrow">{t.hiredEyebrow}</div>
          <h2 id="portfolio-heading" style={{ marginTop: 8 }}>{t.hiredTitle}</h2>
          <div className="career-grid">
            {pairs(t.hired).map(([title, text]) => <div key={title}><h3>{title}</h3><p className="small muted">{text}</p></div>)}
          </div>
          <div className="inline" style={{ marginTop: 16 }}>
            <Link className="btn" href="/components">{fill(t.browseComponents, { count: componentCatalog.length })}</Link>
            <Link className="btn" href="/tools">{t.instruments}</Link>
            <Link className="btn" href="/projects">{t.allProjects}</Link>
          </div>
        </section>
      </div>
    </main>
    <PublicFooter />
  </div>;
}
