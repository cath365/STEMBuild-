import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { ComponentBrowser } from "@/components/component-browser";
import { buildProjects, componentCatalog } from "@/lib/build-catalog";
import { getMessages } from "@/lib/i18n/server";
import { fill } from "@/lib/i18n/locales";
import { localProject } from "@/lib/i18n/projects-text";
import type { LibraryText } from "@/lib/i18n/library-text";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.library.metaTitle, description: t.library.metaDescription };
}

export default async function ComponentsPage() {
  const { locale, t: messages } = await getMessages();
  const t = messages.library;
  const text: LibraryText = {
    ...t,
    levels: messages.start.levels,
    projectLevels: messages.projects.levels,
    projectAreas: messages.projects.areas,
    projectTitles: Object.fromEntries(buildProjects.map((p) => [p.slug, localProject(p, locale).title])),
  };
  return <div>
    <PublicHeader />
    <main>
      <PageHeader
        crumbs={[{ label: t.home, href: "/" }, { label: t.crumb }]}
        title={t.title}
        description={fill(t.description, { count: componentCatalog.length })}
      />
      <section className="container section">
        <div className="card start-banner">
          <div>
            <div className="eyebrow">{t.newEyebrow}</div>
            <h2 style={{ marginTop: 6 }}>{t.newTitle}</h2>
            <p className="small muted">{t.newText}</p>
            {locale !== "en" ? <p className="small muted">{t.englishDetails}</p> : null}
          </div>
          <Link className="btn btn-primary" href="/start">{t.startRoadmap}</Link>
        </div>
        <ComponentBrowser t={text} />
      </section>
    </main>
    <PublicFooter />
  </div>;
}
