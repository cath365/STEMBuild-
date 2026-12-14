import type { MetadataRoute } from "next";
import { VIRTUAL_TOOLS } from "@/components/tools/tool-shell";
import { publicWhere } from "@/lib/articles/queries";
import { buildProjects, componentCatalog } from "@/lib/build-catalog";
import { db } from "@/lib/db";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

const PAGES = ["/", "/tech-intelligence", "/projects", "/components", "/start", "/learning-paths/first-robot", "/studio", "/workshop", "/hardware-lab", "/pcb-studio", "/3d-lab", "/tools", "/teachers", "/how-it-helps", "/about", "/privacy"];

/** Every public page. Private pages, and articles that are not published yet, are never listed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Without its database the site still has all its other pages to list.
  const articles = await db.article.findMany({ where: publicWhere(), select: { slug: true, publishedAt: true, correctedAt: true }, orderBy: { publishedAt: "desc" }, take: 5000 }).catch(() => []);
  const paths = new Set([...PAGES, ...VIRTUAL_TOOLS.map((t) => t.href), ...buildProjects.map((p) => `/build/${p.slug}`), ...componentCatalog.map((c) => `/components/${c.slug}`)]);
  return [...[...paths].map((p) => ({ url: p === "/" ? SITE_URL : SITE_URL + p })), ...articles.map((a) => ({ url: `${SITE_URL}/tech-intelligence/${a.slug}`, lastModified: a.correctedAt ?? a.publishedAt ?? undefined }))];
}
