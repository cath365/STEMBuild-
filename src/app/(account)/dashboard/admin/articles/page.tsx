import Link from "next/link";
import { day } from "@/components/articles/article-view";
import { requirePlatformAdmin } from "@/lib/admin-scope";
import { isPublic, STATUS_LABEL, topicBySlug, type Status } from "@/lib/articles/content";
import { db } from "@/lib/db";

const ORDER: Status[] = ["REVIEW", "APPROVED", "DRAFT", "PUBLISHED", "ARCHIVED"];

export default async function ArticlesAdminPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePlatformAdmin();
  const asked = (await searchParams).status, status = ORDER.find((s) => s === asked);
  const [articles, counts] = await Promise.all([
    db.article.findMany({ where: status ? { status } : {}, orderBy: { updatedAt: "desc" }, take: 200, select: { id: true, title: true, topic: true, status: true, publishedAt: true, updatedAt: true, featured: true, aiAssisted: true, author: { select: { displayName: true } }, _count: { select: { sources: true } } } }),
    db.article.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const count = (s: Status) => counts.find((c) => c.status === s)?._count._all ?? 0;
  return <>
    <div className="topbar">
      <div className="page-title"><h1 style={{ fontSize: 38 }}>Tech Intelligence</h1><div className="muted">Articles go from draft to review to approved to published. Nobody can publish without sources and a fact check.</div></div>
      <Link className="btn btn-primary" href="/dashboard/admin/articles/new">Write an article</Link>
    </div>
    <nav className="inline" aria-label="Filter by status" style={{ marginBottom: 18 }}>
      <Link className="text-link" href="/dashboard/admin/articles" aria-current={status ? undefined : "page"}>All</Link>
      {ORDER.map((s) => <Link key={s} className="text-link" href={`/dashboard/admin/articles?status=${s}`} aria-current={s === status ? "page" : undefined}>{STATUS_LABEL[s]} ({count(s)})</Link>)}
    </nav>
    {articles.length ? <div className="table-wrap"><table data-testid="articles">
      <thead><tr><th>Title</th><th>Status</th><th>Topic</th><th>Sources</th><th>Author</th><th>Changed</th></tr></thead>
      <tbody>{articles.map((a) => <tr key={a.id}>
        <td><Link className="text-link" href={`/dashboard/admin/articles/${a.id}`}>{a.title}</Link>{a.aiAssisted ? " (AI-assisted)" : ""}</td>
        <td>{a.status === "PUBLISHED" && !isPublic(a) ? `Scheduled for ${day(a.publishedAt!)}` : STATUS_LABEL[a.status]}{a.featured ? ", featured" : ""}</td>
        <td>{topicBySlug(a.topic)?.name}</td><td>{a._count.sources}</td><td>{a.author?.displayName ?? "Deleted account"}</td><td>{day(a.updatedAt)}</td>
      </tr>)}</tbody></table></div> : <div className="empty">No articles here yet.</div>}
  </>;
}
