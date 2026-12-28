import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { getMessages } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.about.metaTitle, description: t.about.metaDescription };
}

/** Rows of three from a flat list. */
const rows = (list: readonly string[]) => list.flatMap((item, i) => (i % 3 ? [] : [[item, list[i + 1], list[i + 2]] as const]));

export default async function AboutPage() {
  const { locale, t: { about: a } } = await getMessages();
  return <><PublicHeader /><main id="main" className="container guide-page">
    <p className="eyebrow">{a.eyebrow}</p>
    <h1>{a.title1}<br /><span>{a.title2}</span></h1>
    <p className="lead">{a.lead}</p>
    <section className="grid grid-2 section">
      <article className="card"><h2>{a.buildingTitle}</h2>{a.building.map((text) => <p key={text}>{rich(text)}</p>)}</article>
      <article className="card"><h2>{a.whoTitle}</h2>{a.who.map((text) => <p key={text}>{rich(text)}</p>)}</article>
    </section>
    <section className="card">
      <p className="eyebrow">{a.stageEyebrow}</p>
      <h2>{a.stageTitle}</h2>
      <p>{rich(a.stage)}</p>
      <p>{rich(a.stageHonest)}</p>
      <div className="actions"><Link className="btn btn-primary" href="/showcase/smart-environment-monitor">{a.sample}</Link><Link className="btn" href="/teachers">{a.workflow}</Link><Link className="btn" href="/how-it-helps">{a.research}</Link></div>
    </section>
    <section className="section">
      <p className="eyebrow">{a.pilotEyebrow}</p>
      <h2>{a.pilotTitle}</h2>
      <p className="lead">{a.pilotLead}</p>
      <div className="table-wrap"><table><caption>{a.pilotCaption}</caption><thead><tr>{a.pilotHead.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows(a.pilotRows).map(([q, m, i]) => <tr key={q}><td>{q}</td><td>{m}</td><td>{i}</td></tr>)}</tbody></table></div>
      <p className="small muted">{a.pilotNote}</p>
    </section>
    <section className="grid grid-2">
      <article className="card"><h2>{a.supportTitle}</h2><ul className="list">{a.support.map((s) => <li key={s}>{s}</li>)}</ul><p>{a.supportNote}</p></article>
      <article className="card"><h2>{a.engTitle}</h2>{a.eng.map((text) => <p key={text}>{text}</p>)}</article>
    </section>
    <section className="section card">
      <h2>{a.nextTitle}</h2>
      <ol className="list">{a.next.map((s) => <li key={s}>{s}</li>)}</ol>
      <a className="btn" href="/lessons/pilot-planning-brief.md" download>{a.brief}{locale !== "en" ? ` ${a.briefEnglish}` : null}</a>
      <p className="small muted">{a.briefNote}</p>
    </section>
  </main><PublicFooter /></>;
}
