import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArticleRow, day } from "@/components/articles/article-view";
import css from "@/components/articles/articles.module.css";
import { PublicFooter } from "@/components/public-footer";
import { PublicHeader } from "@/components/public-header";
import { topicBySlug, TOPICS } from "@/lib/articles/content";
import { imageUrl, leadArticle, listArticles, topicsCoveredLately } from "@/lib/articles/queries";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

type Search = Promise<{ topic?: string | string[]; q?: string | string[]; page?: string | string[] }>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const DESCRIPTION = "New developments in robotics, IoT, AI and electronics, explained from their sources and connected to projects you can build.";

async function read(searchParams: Search) {
  const s = await searchParams;
  return { topic: topicBySlug(one(s.topic)), q: one(s.q).trim().slice(0, 100), page: Math.min(500, Math.max(1, Math.floor(Number(one(s.page))) || 1)) };
}
function address({ topic, q, page = 1 }: { topic?: string; q?: string; page?: number }) {
  const p = new URLSearchParams();
  if (topic) p.set("topic", topic);
  if (q) p.set("q", q);
  if (page > 1) p.set("page", String(page));
  return `/tech-intelligence${p.size ? `?${p}` : ""}`;
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const { topic, q, page } = await read(searchParams);
  const title = topic ? `${topic.name}: Tech Intelligence` : "Tech Intelligence", url = SITE_URL + address({ topic: topic?.slug, page });
  return { title, description: DESCRIPTION, alternates: { canonical: url }, robots: q ? { index: false } : undefined, openGraph: { title, description: DESCRIPTION, url, siteName: "STEMBuild", type: "website" } };
}

export default async function TechIntelligencePage({ searchParams }: { searchParams: Search }) {
  const { topic, q, page } = await read(searchParams), front = !topic && !q && page === 1;
  const [{ articles, total, pages }, lead, lately] = await Promise.all([listArticles({ topic: topic?.slug, q, page }), front ? leadArticle() : null, front ? topicsCoveredLately() : []]);
  const rest = articles.filter((a) => a.id !== lead?.id), compare = rest.length > 0 && lately.length > 1, src = lead ? imageUrl(lead) : null;
  return <div>
    <PublicHeader />
    <main className={`container ${css.front}`}>
      <header className={css.masthead}>
        <div><h1>Tech Intelligence</h1><p>Discover technology. Understand innovation. Build real solutions.</p></div>
        <div className={css.tools}>
        <form action="/tech-intelligence" role="search" className={css.search}>
          {topic ? <input type="hidden" name="topic" value={topic.slug} /> : null}
          <input className="input" type="search" name="q" defaultValue={q} maxLength={100} aria-label="Search articles" placeholder="Search articles" />
          <button className="btn">Search</button>
        </form>
        <Link className="text-link" href="/tech-intelligence/saved">My saved articles</Link>
        </div>
      </header>
      <nav className={css.topics} aria-label="Topics">
        <Link href="/tech-intelligence" aria-current={!topic ? "page" : undefined}>All</Link>
        {TOPICS.map((t) => <Link key={t.slug} href={address({ topic: t.slug })} aria-current={t.slug === topic?.slug ? "page" : undefined}>{t.name}</Link>)}
      </nav>
      {lead ? <section className={src ? css.lead : css.leadText} aria-label="Featured article">
        {src ? <Image src={src} alt={lead.imageAlt ?? ""} width={960} height={600} sizes="(max-width: 900px) 100vw, 620px" loading="eager" /> : null}
        <div>
          <p className={css.topic}>{topicBySlug(lead.topic)?.name}</p>
          <h2><Link href={`/tech-intelligence/${lead.slug}`}>{lead.title}</Link></h2>
          <p className={css.leadIntro}>{lead.intro}</p>
          <p className={css.meta}>{lead.publishedAt ? day(lead.publishedAt) : null} · {lead.readingMinutes} min read</p>
        </div>
      </section> : null}
      <div className={compare ? css.split : undefined}>
        <section aria-label="Articles">
          {front ? (rest.length ? <h2 className={css.heading}>Latest</h2> : null)
            : <h2 className={css.heading} data-testid="result-count">{total} {total === 1 ? "article" : "articles"}{topic ? ` in ${topic.name}` : ""}{q ? ` for “${q}”` : ""}</h2>}
          {rest.map((a) => <ArticleRow key={a.id} article={a} />)}
          {total ? null : front ? <div className={css.empty}>
            <p>No articles yet. Each one is checked by a person against its sources before it appears here.</p>
            <p>Until then, <Link className="text-link" href="/projects">choose a project to build</Link>.</p>
          </div> : <div className={css.empty}>
            <p>Nothing found. Try fewer words or another topic.</p>
            <p><Link className="text-link" href="/tech-intelligence">See all articles</Link></p>
          </div>}
          {pages > 1 ? <nav className={css.pager} aria-label="Pages">
            {page > 1 ? <Link className="btn" href={address({ topic: topic?.slug, q, page: page - 1 })}>Newer</Link> : null}
            <span>Page {page} of {pages}</span>
            {page < pages ? <Link className="btn" href={address({ topic: topic?.slug, q, page: page + 1 })}>Older</Link> : null}
          </nav> : null}
        </section>
        {compare ? <aside aria-labelledby="lately">
          <h2 id="lately" className={css.heading}>Most covered lately</h2>
          <ul className={css.lately}>{lately.map((t) => <li key={t.slug}><Link href={address({ topic: t.slug })}>{t.name}</Link><span>{t.count} in 90 days</span></li>)}</ul>
        </aside> : null}
      </div>
    </main>
    <PublicFooter />
  </div>;
}
