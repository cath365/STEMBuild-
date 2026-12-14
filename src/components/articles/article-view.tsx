import Image from "next/image";
import Link from "next/link";
import { KIND_LABEL, LABS, LEVELS, SECTIONS, sectionsOf, SOURCE_KINDS, topicBySlug } from "@/lib/articles/content";
import { buildProjects, componentCatalog } from "@/lib/build-catalog";
import { imageUrl, type ArticleCard, type FullArticle } from "@/lib/articles/queries";
import { ArticleText } from "./article-text";
import css from "./articles.module.css";

export const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function ArticleRow({ article: a }: { article: ArticleCard }) {
  const src = imageUrl(a);
  return <article className={css.row}>
    <div>
      <p className={css.meta}>{topicBySlug(a.topic)?.name}</p>
      <h3><Link href={`/tech-intelligence/${a.slug}`}>{a.title}</Link></h3>
      <p>{a.intro}</p>
      <p className={css.meta}>{a.publishedAt ? day(a.publishedAt) : null} · {a.readingMinutes} min read · {LEVELS[a.level]}</p>
    </div>
    {src ? <Image src={src} alt="" width={320} height={200} sizes="(max-width: 640px) 96px, 200px" className={css.thumb} /> : null}
  </article>;
}

/** The article itself: the same for readers and for an editor's preview. */
export function ArticleView({ article: a, actions, preview = false }: { article: FullArticle; actions?: React.ReactNode; preview?: boolean }) {
  const sections = sectionsOf(a.sections), shown = SECTIONS.filter((s) => sections[s.key]), src = imageUrl(a);
  const projects = buildProjects.filter((p) => a.projectSlugs.includes(p.slug));
  const parts = componentCatalog.filter((c) => a.componentSlugs.includes(c.slug));
  const labs = LABS.filter((l) => a.labHrefs.includes(l.href));
  const build = projects.length + parts.length + labs.length > 0;
  return <article className={css.article}>
    <header>
      <p className={css.topic}><Link href={`/tech-intelligence?topic=${a.topic}`}>{topicBySlug(a.topic)?.name}</Link></p>
      <h1>{a.title}</h1>
      <p className={css.intro}>{a.intro}</p>
      <p className={css.meta}>{a.byline}
        {a.publishedAt ? <> · <time dateTime={a.publishedAt.toISOString()}>{day(a.publishedAt)}</time></> : null}
        {a.correctedAt ? <> · corrected <time dateTime={a.correctedAt.toISOString()}>{day(a.correctedAt)}</time></> : null}
        {" "}· {a.readingMinutes} min read · {LEVELS[a.level]}</p>
      {a.aiAssisted ? <p className={css.meta}>Drafted with the help of AI{a.factsCheckedAt ? ", then checked against its sources by a person" : ""}.</p> : null}
      {actions}
    </header>
    {src ? <figure className={css.figure}>
      <Image src={src} alt={a.imageAlt ?? ""} width={1200} height={675} sizes="(max-width: 1100px) 100vw, 1100px" loading="eager" unoptimized={preview} />
      <figcaption>{a.imageSourceUrl ? <a href={a.imageSourceUrl} rel="noopener noreferrer" target="_blank">{a.imageCredit}</a> : a.imageCredit}{a.imageLicence ? ` · ${a.imageLicence}` : ""}</figcaption>
    </figure> : null}
    <div className={css.columns}>
      <nav className={css.contents} aria-label="In this article">
        <h2>In this article</h2>
        <ul>
          {shown.map((s) => <li key={s.key}><a href={`#${s.key}`}>{s.title}</a></li>)}
          {build ? <li><a href="#build">Build something with it</a></li> : null}
          <li><a href="#sources">Sources</a></li>
        </ul>
      </nav>
      <div className={css.body}>
        {shown.map((s) => <section key={s.key} id={s.key} className={s.kind === "fact" ? undefined : css.aside} aria-labelledby={`h-${s.key}`}>
          <h2 id={`h-${s.key}`}>{s.title}</h2>
          {KIND_LABEL[s.kind] ? <p className={css.label}>{KIND_LABEL[s.kind]}</p> : null}
          <ArticleText text={sections[s.key]!} />
        </section>)}
        {build ? <section id="build" aria-labelledby="h-build">
          <h2 id="h-build">Build something with it</h2>
          {projects.length ? <ul className={css.links}>{projects.map((p) => <li key={p.slug}><Link href={`/build/${p.slug}`}>{p.title}</Link><span>{p.level} · about {p.minutes} min. {p.summary}</span></li>)}</ul> : null}
          {parts.length ? <><h3>Components, and how to wire them</h3><ul className={css.links}>{parts.map((c) => <li key={c.slug}><Link href={`/components/${c.slug}`}>{c.name}</Link><span>{c.summary}</span></li>)}</ul></> : null}
          {labs.length ? <><h3>Try it first in STEMBuild</h3><ul className={css.inline}>{labs.map((l) => <li key={l.href}><Link href={l.href}>{l.name}</Link></li>)}</ul></> : null}
        </section> : null}
        <section id="sources" aria-labelledby="h-sources">
          <h2 id="h-sources">Sources</h2>
          <ol className={css.sources}>{a.sources.map((s) => <li key={s.id}><a href={s.url} rel="noopener noreferrer" target="_blank">{s.title}</a><span>{s.publisher} · {SOURCE_KINDS[s.kind]} · {s.publishedAt ? day(s.publishedAt) : "no date given"}</span></li>)}</ol>
          {a.factsCheckedAt ? <p className={css.meta}>Facts checked against these sources on {day(a.factsCheckedAt)}.</p> : null}
        </section>
      </div>
    </div>
  </article>;
}
