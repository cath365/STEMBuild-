import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AiHelp } from "@/components/articles/ai-help";
import { ArticleRow, ArticleView } from "@/components/articles/article-view";
import css from "@/components/articles/articles.module.css";
import { ReaderActions } from "@/components/articles/reader-actions";
import { PublicFooter } from "@/components/public-footer";
import { PublicHeader } from "@/components/public-header";
import { helpAvailable, QUESTIONS, type Question } from "@/lib/articles/ai-help";
import { topicBySlug } from "@/lib/articles/content";
import { imageUrl, isBookmarked, publicArticle, relatedArticles } from "@/lib/articles/queries";
import { getCurrentUser } from "@/lib/session";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;
const load = cache((slug: string) => publicArticle(slug));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const a = await load((await params).slug);
  if (!a) return {};
  const title = a.seoTitle ?? a.title, description = a.seoDescription ?? a.intro.slice(0, 170), url = `${SITE_URL}/tech-intelligence/${a.slug}`, image = imageUrl(a);
  return {
    title, description, alternates: { canonical: url }, keywords: a.tags,
    openGraph: {
      type: "article", title, description, url, siteName: "STEMBuild", section: topicBySlug(a.topic)?.name, tags: a.tags,
      publishedTime: a.publishedAt?.toISOString(), modifiedTime: (a.correctedAt ?? a.publishedAt)?.toISOString(),
      images: [image ? { url: SITE_URL + image, alt: a.imageAlt ?? "" } : { url: `${SITE_URL}/icon-512.png`, alt: "STEMBuild" }],
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  };
}

export default async function ArticlePage({ params }: { params: Params }) {
  const article = await load((await params).slug);
  if (!article) notFound();
  const [user, related] = await Promise.all([getCurrentUser(), relatedArticles(article)]);
  const bookmarked = user ? await isBookmarked(user.id, article.id) : false;
  const image = imageUrl(article), url = `${SITE_URL}/tech-intelligence/${article.slug}`;
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Article", headline: article.title, description: article.intro, url, mainEntityOfPage: url,
    datePublished: article.publishedAt, dateModified: article.correctedAt ?? article.publishedAt, ...(image ? { image: SITE_URL + image } : {}),
    author: { "@type": "Organization", name: article.byline }, publisher: { "@type": "Organization", name: "STEMBuild", url: SITE_URL },
    articleSection: topicBySlug(article.topic)?.name, citation: article.sources.map((s) => s.url),
  };
  return <div>
    <PublicHeader />
    <main className="container">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <ArticleView article={article} actions={<ReaderActions id={article.id} slug={article.slug} title={article.title} image={image} signedIn={!!user} bookmarked={bookmarked} />} />
      {user && helpAvailable() ? <AiHelp slug={article.slug} questions={(Object.keys(QUESTIONS) as Question[]).map((key) => ({ key, label: QUESTIONS[key].label }))} /> : null}
      {related.length ? <section className={css.related} aria-labelledby="related">
        <h2 id="related" className={css.heading}>Related articles</h2>
        {related.map((a) => <ArticleRow key={a.id} article={a} />)}
      </section> : null}
    </main>
    <PublicFooter />
  </div>;
}
