import type { Metadata } from "next";
import Link from "next/link";
import { ArticleRow, day } from "@/components/articles/article-view";
import css from "@/components/articles/articles.module.css";
import { ClearHistory, OfflineList } from "@/components/articles/reader-actions";
import { PageHeader } from "@/components/page-header";
import { PublicFooter } from "@/components/public-footer";
import { PublicHeader } from "@/components/public-header";
import { shelfOf } from "@/lib/articles/queries";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "My saved articles", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SavedArticlesPage() {
  const user = await getCurrentUser(), shelf = user ? await shelfOf(user.id) : null;
  return <div>
    <PublicHeader />
    <main>
      <PageHeader crumbs={[{ label: "Tech Intelligence", href: "/tech-intelligence" }, { label: "Saved" }]} title="My saved articles" />
      <div className={`container ${css.shelf}`}>
        <section aria-labelledby="offline"><h2 id="offline" className={css.heading}>On this device</h2><OfflineList /></section>
        {shelf ? <>
          <section aria-labelledby="bookmarks"><h2 id="bookmarks" className={css.heading}>Bookmarks</h2>
            {shelf.bookmarks.length ? shelf.bookmarks.map((a) => <ArticleRow key={a.id} article={a} />) : <p className={css.meta}>No bookmarks yet.</p>}
          </section>
          <section aria-labelledby="history"><h2 id="history" className={css.heading}>Recently read</h2>
            {shelf.reads.length ? <>
              <ul className={css.links}>{shelf.reads.map((r) => <li key={r.articleId}><Link href={`/tech-intelligence/${r.article.slug}`}>{r.article.title}</Link><span>{day(r.readAt)}</span></li>)}</ul>
              <ClearHistory />
            </> : <p className={css.meta}>Articles you read while signed in appear here.</p>}
          </section>
        </> : <p className={css.meta} style={{ marginTop: 28 }}><Link className="text-link" href="/login">Sign in</Link> to see your bookmarks and reading history.</p>}
      </div>
    </main>
    <PublicFooter />
  </div>;
}
