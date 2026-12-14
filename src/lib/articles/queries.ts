// Reading articles. Every public page goes through publicWhere, so a draft or a scheduled article cannot leak.
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { topicBySlug } from "./content";

export const publicWhere = (now = new Date()): Prisma.ArticleWhereInput => ({ status: "PUBLISHED", publishedAt: { lte: now } });

const CARD = { id: true, slug: true, title: true, intro: true, topic: true, level: true, readingMinutes: true, publishedAt: true, imagePath: true, imageAlt: true, featured: true } satisfies Prisma.ArticleSelect;
export type ArticleCard = Prisma.ArticleGetPayload<{ select: typeof CARD }>;
const NEWEST = [{ publishedAt: "desc" }, { id: "desc" }] satisfies Prisma.ArticleOrderByWithRelationInput[];
export const PER_PAGE = 12;

/** Changes when the picture changes, so browsers may keep each picture for long. */
export const imageUrl = (a: { id: string; imagePath: string | null }) => (a.imagePath ? `/api/article-image/${a.id}/${createHash("sha256").update(a.imagePath).digest("hex").slice(0, 12)}` : null);

export async function listArticles({ topic, q, page = 1 }: { topic?: string; q?: string; page?: number }) {
  const words = (q ?? "").trim().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 6);
  const where: Prisma.ArticleWhereInput = {
    AND: [publicWhere(), topic && topicBySlug(topic) ? { topic } : {},
      ...words.map((w): Prisma.ArticleWhereInput => ({ OR: [{ title: { contains: w, mode: "insensitive" } }, { intro: { contains: w, mode: "insensitive" } }, { tags: { has: w.toLowerCase() } }] }))],
  };
  const [articles, total] = await Promise.all([db.article.findMany({ where, select: CARD, orderBy: NEWEST, skip: (page - 1) * PER_PAGE, take: PER_PAGE }), db.article.count({ where })]);
  return { articles, total, pages: Math.max(1, Math.ceil(total / PER_PAGE)) };
}

export const leadArticle = () => db.article.findFirst({ where: publicWhere(), select: CARD, orderBy: [{ featured: "desc" }, ...NEWEST] });

/** Topics by how many articles were published on them in the last 90 days: our own coverage, not reader numbers. */
export async function topicsCoveredLately() {
  const now = new Date();
  const rows = await db.article.groupBy({ by: ["topic"], where: { status: "PUBLISHED", publishedAt: { lte: now, gte: new Date(now.getTime() - 90 * 86_400_000) } }, _count: { _all: true } });
  return rows.flatMap((r) => { const t = topicBySlug(r.topic); return t ? [{ ...t, count: r._count._all }] : []; }).sort((a, b) => b.count - a.count).slice(0, 5);
}

const FULL = { sources: { orderBy: { position: "asc" } } } satisfies Prisma.ArticleInclude;
export type FullArticle = Prisma.ArticleGetPayload<{ include: typeof FULL }>;
export const publicArticle = (slug: string) => db.article.findFirst({ where: { AND: [{ slug }, publicWhere()] }, include: FULL });
/** Any status: for the administration pages only. */
export const anyArticle = (id: string) => db.article.findUnique({ where: { id }, include: FULL });

export const relatedArticles = (a: { id: string; topic: string; tags: string[] }) => db.article.findMany({
  where: { AND: [publicWhere(), { id: { not: a.id } }, { OR: [{ topic: a.topic }, ...(a.tags.length ? [{ tags: { hasSome: a.tags } }] : [])] }] }, select: CARD, orderBy: NEWEST, take: 3,
});
export const articlesOnComponent = (slug: string) => db.article.findMany({ where: { AND: [publicWhere(), { componentSlugs: { has: slug } }] }, select: CARD, orderBy: NEWEST, take: 3 });

export const isBookmarked = async (userId: string, articleId: string) => !!await db.articleBookmark.findUnique({ where: { userId_articleId: { userId, articleId } }, select: { userId: true } });

export async function shelfOf(userId: string) {
  const article = { select: CARD };
  const [bookmarks, reads] = await Promise.all([
    db.articleBookmark.findMany({ where: { userId, article: publicWhere() }, orderBy: { createdAt: "desc" }, take: 100, include: { article } }),
    db.articleRead.findMany({ where: { userId, article: publicWhere() }, orderBy: { readAt: "desc" }, take: 30, include: { article } }),
  ]);
  return { bookmarks: bookmarks.map((b) => b.article), reads };
}
