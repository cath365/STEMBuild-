import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleEditor, ArticleFlow, type EditorArticle } from "@/components/articles/article-editor";
import { ArticleView } from "@/components/articles/article-view";
import { requirePlatformAdmin } from "@/lib/admin-scope";
import { isPublic, sectionsOf } from "@/lib/articles/content";
import { anyArticle, imageUrl } from "@/lib/articles/queries";
import { buildProjects, componentCatalog } from "@/lib/build-catalog";
import { db } from "@/lib/db";

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const a = await anyArticle((await params).id);
  if (!a) notFound();
  const reviewer = a.reviewerId ? await db.user.findUnique({ where: { id: a.reviewerId }, select: { displayName: true } }) : null;
  const article: EditorArticle = {
    id: a.id, slug: a.slug, status: a.status, updatedAt: a.updatedAt.toISOString(), publishedAt: a.publishedAt?.toISOString() ?? null, featured: a.featured, reviewer: reviewer?.displayName ?? null,
    title: a.title, intro: a.intro, topic: a.topic, level: a.level, tags: a.tags, byline: a.byline, sections: sectionsOf(a.sections),
    sources: a.sources.map((s) => ({ title: s.title, publisher: s.publisher, url: s.url, kind: s.kind, publishedAt: s.publishedAt?.toISOString().slice(0, 10) ?? null })),
    projectSlugs: a.projectSlugs, componentSlugs: a.componentSlugs, labHrefs: a.labHrefs, aiAssisted: a.aiAssisted, seoTitle: a.seoTitle, seoDescription: a.seoDescription,
    image: imageUrl(a), imageAlt: a.imageAlt, imageCredit: a.imageCredit, imageLicence: a.imageLicence, imageSourceUrl: a.imageSourceUrl,
  };
  const live = isPublic(a);
  return <>
    <div className="topbar"><div className="page-title"><p className="muted" style={{ margin: 0 }}><Link className="text-link" href="/dashboard/admin/articles">All articles</Link></p><h1 style={{ fontSize: 32 }}>{a.title}</h1></div></div>
    <ArticleFlow article={article} live={live} scheduled={a.status === "PUBLISHED" && !live} />
    <ArticleEditor key={a.id} article={article} projects={buildProjects.map((p) => ({ value: p.slug, name: p.title }))} components={componentCatalog.map((c) => ({ value: c.slug, name: c.name }))} />
    <details style={{ marginTop: 40 }}><summary>Preview of the saved article</summary><ArticleView article={a} preview /></details>
  </>;
}
