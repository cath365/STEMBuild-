import { isPublic } from "@/lib/articles/content";
import { db } from "@/lib/db";
import { readEvidence } from "@/lib/evidence-storage";
import { getCurrentUser } from "@/lib/session";

export const runtime = "nodejs";

/** An article's picture: public once the article is, before that only for whole-site administrators. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const { id } = await params;
  const article = await db.article.findUnique({ where: { id }, select: { imagePath: true, imageType: true, status: true, publishedAt: true } });
  if (!article?.imagePath) return new Response("Not found", { status: 404 });
  const open = isPublic(article);
  if (!open) {
    const user = await getCurrentUser();
    if (user?.role !== "ADMIN" || user.schoolId) return new Response("Not found", { status: 404 });
  }
  const file = await readEvidence(article.imagePath);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, { headers: {
    "Content-Type": article.imageType ?? "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    "Cache-Control": open ? "public, max-age=86400" : "private, no-store",
  } });
}
