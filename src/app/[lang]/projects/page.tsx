import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { ProjectExplorer } from "@/components/project-explorer";
import { fill } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/server";
import { localProjects } from "@/lib/i18n/projects-text";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.projects.title, description: t.projects.metaDescription };
}

export default async function ProjectsPage() {
  const { locale, t: { projects: p } } = await getMessages();
  const projects = localProjects(locale);
  return <div>
    <PublicHeader />
    <main>
      <PageHeader
        crumbs={[{ label: p.home, href: "/" }, { label: p.title }]}
        title={p.title}
        description={<>{fill(p.description, { count: projects.length })}{locale === "en" ? null : <><br /><span className="small">{p.englishSteps}</span></>}</>}
        actions={<><Link className="btn btn-primary" href="/learning-paths/first-robot">{p.firstRobot}</Link><Link className="btn" href="/components">{p.matchKit}</Link></>}
      />
      <div className="container section">
        <ProjectExplorer projects={projects} t={p} />
      </div>
    </main>
    <PublicFooter />
  </div>;
}
