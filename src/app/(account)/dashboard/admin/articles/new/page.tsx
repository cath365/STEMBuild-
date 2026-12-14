import { ArticleEditor } from "@/components/articles/article-editor";
import { requirePlatformAdmin } from "@/lib/admin-scope";
import { buildProjects, componentCatalog } from "@/lib/build-catalog";

export default async function NewArticlePage() {
  await requirePlatformAdmin();
  return <>
    <div className="topbar"><div className="page-title"><h1 style={{ fontSize: 38 }}>Write an article</h1><div className="muted">It starts as a draft that only administrators can see.</div></div></div>
    <ArticleEditor article={null} projects={buildProjects.map((p) => ({ value: p.slug, name: p.title }))} components={componentCatalog.map((c) => ({ value: c.slug, name: c.name }))} />
  </>;
}
