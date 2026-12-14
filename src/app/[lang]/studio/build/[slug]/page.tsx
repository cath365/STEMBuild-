import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { MakerStudio } from "@/components/studio/maker-studio";
import { buildProjects, projectBySlug } from "@/lib/build-catalog";
import { VIRTUAL_BUILDS } from "@/lib/studio/experiments/build-projects";

export function generateStaticParams() {
  return buildProjects.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const project = projectBySlug((await params).slug);
  return project ? { title: `Build ${project.title} on the virtual bench`, description: `Assemble ${project.title} from real parts, wire it, run the code and watch it work.` } : {};
}

export default async function VirtualBuildPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = projectBySlug(slug);
  if (!project || !VIRTUAL_BUILDS[slug]) notFound();
  return <div>
    <PublicHeader />
    <main>
      <h1 className="sr-only">Build {project.title} on the virtual bench</h1>
      <MakerStudio build={slug} />
      <section className="container section">
        <p className="small muted">This bench is saved separately for this project. <Link className="text-link" href={`/build/${slug}`}>Back to the {project.title} steps</Link> · <Link className="text-link" href="/studio">Free building in Maker Studio</Link></p>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
