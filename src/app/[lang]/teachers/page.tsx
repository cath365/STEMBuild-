import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { fill } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.teachers.metaTitle, description: t.teachers.metaDescription };
}

export default async function TeacherGuide() {
  const { t: { teachers: g, quickStart: { link: quickLink } } } = await getMessages();
  const steps = g.steps.flatMap((title, i) => (i % 2 ? [] : [[title, g.steps[i + 1]] as const]));
  return <><PublicHeader /><main id="main" className="container guide-page"><p className="eyebrow">{g.eyebrow}</p><h1>{g.title1}<br /><span>{g.title2}</span></h1><p className="lead">{g.lead}</p>
    <div className="actions"><Link className="btn btn-primary" href="/login">{g.workspace}</Link><Link className="btn" href="/register-school">{g.register}</Link><Link className="btn" href="/quick-start">{quickLink}</Link><Link className="btn" href="/showcase/smart-environment-monitor">{g.sample}</Link></div>
    <section className="section"><h2>{g.firstSession}</h2><div className="guide-steps">{steps.map(([title, text], i) => <article className="card" key={title}><p className="eyebrow">{fill(g.step, { n: i + 1 })}</p><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <section className="grid grid-2"><article className="card"><h2>{g.offlineTitle}</h2>{g.offline.map((x) => <p key={x}>{x}</p>)}</article><article className="card"><h2>{g.analyticsTitle}</h2>{g.analytics.map((x) => <p key={x}>{x}</p>)}</article></section>
    <section className="section card"><h2>{g.beforeTitle}</h2><ul className="list">{g.before.map((x) => <li key={x}>{x}</li>)}</ul><Link className="text-link" href="/about">{g.pilot}</Link></section>
  </main><PublicFooter /></>;
}
