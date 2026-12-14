import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/", "/api/article-image/"], disallow: ["/api/", "/dashboard/", "/invite/", "/reset/", "/setup"] }, sitemap: `${SITE_URL}/sitemap.xml` };
}
