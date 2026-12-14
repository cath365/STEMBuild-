"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { clearReadingHistory, recordRead, setBookmark } from "@/lib/articles/actions";
import { articlesOfflineSupported, OFFLINE_EVENT, offlineArticles, removeArticleOffline, saveArticleOffline, type OfflineArticle } from "@/lib/articles/offline";
import css from "./articles.module.css";

/** The articles kept on this device, or null while looking. */
function useOfflineArticles() {
  const [list, setList] = useState<OfflineArticle[] | null>(null);
  useEffect(() => {
    let on = true;
    const read = () => void offlineArticles().catch(() => []).then((l) => { if (on) setList(l); });
    read();
    window.addEventListener(OFFLINE_EVENT, read);
    return () => { on = false; window.removeEventListener(OFFLINE_EVENT, read); };
  }, []);
  return list;
}

export function ReaderActions({ id, slug, title, image, signedIn, bookmarked }: { id: string; slug: string; title: string; image: string | null; signedIn: boolean; bookmarked: boolean }) {
  const [marked, setMarked] = useState(bookmarked);
  const [busy, start] = useTransition();
  const [message, setMessage] = useState("");
  const list = useOfflineArticles(), saved = !!list?.some((a) => a.slug === slug);

  // Reading history: only for someone signed in who stays on the page a while.
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => void recordRead(id).catch(() => undefined), 10_000);
    return () => clearTimeout(timer);
  }, [id, signedIn]);

  const bookmark = () => start(async () => {
    const ok = await setBookmark(id, !marked).then((r) => r.ok, () => false);
    if (ok) setMarked(!marked);
    setMessage(ok ? (marked ? "Bookmark removed." : "Bookmarked.") : "That did not work. Check the connection and try again.");
  });
  const offline = () => start(async () => {
    try {
      if (saved) await removeArticleOffline(slug); else await saveArticleOffline({ slug, title, image });
      setMessage(saved ? "Removed from this device." : "Saved. You can read it here without internet.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "It could not be saved."); }
  });

  return <div className={css.actions}>
    {signedIn ? <button type="button" className="btn" aria-pressed={marked} onClick={bookmark} disabled={busy} data-testid="bookmark">{marked ? "Bookmarked" : "Bookmark"}</button> : <Link className="btn" href="/login">Sign in to bookmark</Link>}
    {list && articlesOfflineSupported() ? <button type="button" className="btn" onClick={offline} disabled={busy} data-testid="save-offline">{busy ? "Working…" : saved ? "Remove from this device" : "Save to read offline"}</button> : null}
    <span role="status" className={css.meta}>{message}</span>
  </div>;
}

export function OfflineList() {
  const list = useOfflineArticles();
  if (!list) return <p className={css.meta}>Looking on this device…</p>;
  if (!list.length) return <p className={css.meta}>Nothing saved on this device. Open an article and choose “Save to read offline”.</p>;
  // Plain links: without internet, only a full page load can be answered from the device.
  return <ul className={css.links} data-testid="offline-list">{list.map((a) => <li key={a.slug}>
    <a href={`/tech-intelligence/${a.slug}`}>{a.title}</a>
    <button type="button" className="btn" onClick={() => void removeArticleOffline(a.slug)} aria-label={`Remove ${a.title} from this device`}>Remove</button>
  </li>)}</ul>;
}

export function ClearHistory() {
  const [busy, start] = useTransition();
  return <button type="button" className="btn" disabled={busy} onClick={() => start(() => clearReadingHistory())}>Clear my reading history</button>;
}
