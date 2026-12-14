"use client";

// Articles kept for reading without internet, only when the reader asks. The page is fetched without the
// reader's cookies, so the copy holds nothing personal on a shared computer. public/sw.js serves it when
// there is no connection. The cache name must match public/sw.js (a unit test checks this).

import { STATIC_CACHE } from "@/lib/offline-labs";
import { assetsIn } from "./assets";

export const ARTICLE_CACHE = "stembuild-articles-v1";
const LIST = "/__articles/list";
const SAVED_PAGE = "/tech-intelligence/saved";
export const MAX_OFFLINE = 30;
export type OfflineArticle = { slug: string; title: string; savedAt: string };
export const OFFLINE_EVENT = "stembuild-offline-articles";

export const articlesOfflineSupported = () => typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;

export async function offlineArticles(): Promise<OfflineArticle[]> {
  if (!articlesOfflineSupported()) return [];
  const hit = await (await caches.open(ARTICLE_CACHE)).match(LIST);
  return hit ? ((await hit.json()) as OfflineArticle[]) : [];
}
async function writeList(cache: Cache, list: OfflineArticle[]) {
  await cache.put(LIST, new Response(JSON.stringify(list), { headers: { "content-type": "application/json" } }));
  window.dispatchEvent(new Event(OFFLINE_EVENT));
}

async function savePage(cache: Cache, path: string) {
  const response = await fetch(path, { credentials: "omit", cache: "reload" });
  if (!response.ok || response.redirected) throw new Error("This page could not be downloaded. Check the connection and try again.");
  const html = await response.clone().text(), assets = await caches.open(STATIC_CACHE);
  for (const url of assetsIn(html)) if (!(await assets.match(url))) { const r = await fetch(url); if (r.ok) await assets.put(url, r); }
  await cache.put(path, response);
}

export async function saveArticleOffline(a: { slug: string; title: string; image: string | null }) {
  const cache = await caches.open(ARTICLE_CACHE), list = (await offlineArticles()).filter((x) => x.slug !== a.slug);
  if (list.length >= MAX_OFFLINE) throw new Error(`You have ${MAX_OFFLINE} articles saved on this device. Remove one first.`);
  await savePage(cache, `/tech-intelligence/${a.slug}`);
  await savePage(cache, SAVED_PAGE);
  // One phone-sized copy of the picture. The article is still worth having without it.
  if (a.image) { const r = await fetch(`/_next/image?url=${encodeURIComponent(a.image)}&w=828&q=75`).catch(() => null); if (r?.ok) await cache.put(a.image, r); }
  await writeList(cache, [{ slug: a.slug, title: a.title, savedAt: new Date().toISOString() }, ...list]);
}

export async function removeArticleOffline(slug: string) {
  const cache = await caches.open(ARTICLE_CACHE), path = `/tech-intelligence/${slug}`;
  const image = (await (await cache.match(path))?.text())?.match(/\/api\/article-image\/[a-z0-9]+\/[a-f0-9]{12}/)?.[0];
  if (image) await cache.delete(image);
  await cache.delete(path);
  await writeList(cache, (await offlineArticles()).filter((x) => x.slug !== slug));
}
