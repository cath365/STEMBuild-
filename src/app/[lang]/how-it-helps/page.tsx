import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PageHeader } from "@/components/page-header";
import { LEARNING_OUTCOMES, CHALLENGES, type OutcomeId } from "@/lib/studio/challenges";
import { getMessages } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.howItHelps.metaTitle, description: t.howItHelps.metaDescription };
}

/** The published sources, in the order of the research findings. Citations stay as published. */
const SOURCES = [
  "Freeman et al. (2014). Active learning increases student performance in science, engineering, and mathematics. PNAS, 111(23), 8410–8415.",
  "de Jong, Linn & Zacharia (2013). Physical and virtual laboratories in science and engineering education. Science, 340(6130), 305–308.",
  "Hattie & Timperley (2007). The power of feedback. Review of Educational Research, 77(1), 81–112.",
  "Renkl & Atkinson (2003). Structuring the transition from example study to problem solving in cognitive skill acquisition. Educational Psychologist, 38(1), 15–22.",
  "Roediger & Karpicke (2006). Test-enhanced learning. Psychological Science, 17(3), 249–255.",
  "McCauley et al. (2008). Debugging: a review of the literature from an educational perspective. Computer Science Education, 18(2), 67–92."
];

/** Groups a flat list [a, b, a, b, …] into tuples of n. */
const groups = (list: readonly string[], n: number) => list.flatMap((_, i) => (i % n ? [] : [list.slice(i, i + n)]));

export default async function HowItHelpsPage() {
  const { locale, t: { howItHelps: h } } = await getMessages();
  const outcomes = h.outcomes as Record<OutcomeId, { text: string; tools: string; course: string }>;
  const challengesFor = (outcome: OutcomeId) => CHALLENGES.filter((c) => c.outcomes.includes(outcome)).length;
  return <div>
    <PublicHeader />
    <main className="how-page">
      <PageHeader
        crumbs={[{ label: h.home, href: "/" }, { label: h.teachers, href: "/teachers" }, { label: h.crumb }]}
        title={h.title}
        description={h.description}
      />

      <section className="container section" aria-labelledby="gap-title">
        <div className="grid grid-2">
          <div>
            <h2 id="gap-title">{h.gapTitle}</h2>
            {h.gap.map((text) => <p key={text} className="muted">{text}</p>)}
          </div>
          <div className="card card-muted">
            <h3>{h.honestTitle}</h3>
            <p className="small muted">{rich(h.honest)}</p>
          </div>
        </div>
      </section>

      <section className="container section" aria-labelledby="research-title" style={{ paddingTop: 0 }}>
        <div className="section-heading"><div><h2 id="research-title">{h.researchTitle}</h2><p>{h.researchLead}</p>{locale !== "en" ? <p className="small muted">{h.sourcesEnglish}</p> : null}</div></div>
        <div className="evidence-list">
          {h.research.map((item, i) => <article key={item.principle} className="evidence-row">
            <h3>{item.principle}</h3>
            <div><span className="evidence-label">{h.found}</span><p>{item.finding}</p></div>
            <div><span className="evidence-label">{h.inStembuild}</span><p>{item.applied}</p></div>
            <p className="evidence-source" lang="en">{SOURCES[i]}</p>
          </article>)}
        </div>
      </section>

      <section className="container section" aria-labelledby="outcomes-title" style={{ paddingTop: 0 }}>
        <div className="section-heading"><div><h2 id="outcomes-title">{h.outcomesTitle}</h2><p>{h.outcomesLead}</p></div></div>
        <div className="table-wrap"><table>
          <thead><tr>{h.outcomesHead.map((th) => <th key={th}>{th}</th>)}</tr></thead>
          <tbody>{(Object.keys(LEARNING_OUTCOMES) as OutcomeId[]).map((id) => <tr key={id}>
            <td><strong>{id}</strong> · {outcomes[id]?.text ?? LEARNING_OUTCOMES[id]}</td>
            <td>{outcomes[id]?.tools}</td>
            <td>{challengesFor(id)}</td>
            <td>{outcomes[id]?.course}</td>
          </tr>)}</tbody>
        </table></div>
      </section>

      <section className="container section" aria-labelledby="data-title" style={{ paddingTop: 0 }}>
        <div className="grid grid-2">
          <div>
            <h2 id="data-title">{h.dataTitle}</h2>
            <p className="muted">{h.dataLead}</p>
            <Link className="text-link" href="/teachers">{h.seeWorkflow}</Link>
          </div>
          <dl className="data-list">{groups(h.recorded, 2).map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}</dl>
        </div>
      </section>

      <section className="container section" aria-labelledby="pilot-title" style={{ paddingTop: 0 }}>
        <div className="section-heading"><div><h2 id="pilot-title">{h.pilotTitle}</h2><p>{h.pilotLead}</p></div></div>
        <div className="table-wrap"><table>
          <thead><tr>{h.pilotHead.map((th) => <th key={th}>{th}</th>)}</tr></thead>
          <tbody>{groups(h.pilotRows, 3).map(([q, m, a]) => <tr key={q}><td><strong>{q}</strong></td><td>{m}</td><td>{a}</td></tr>)}</tbody>
        </table></div>
        <p className="small muted" style={{ marginTop: 12 }}>{h.consent}</p>
      </section>

      <section className="container section" aria-labelledby="partners-title" style={{ paddingTop: 0 }}>
        <div className="card partner-card">
          <div>
            <h2 id="partners-title">{h.partnersTitle}</h2>
            <p className="muted">{h.partnersLead}</p>
          </div>
          <ul className="list">
            {h.partners.map((item) => <li key={item}>{item}</li>)}
          </ul>
          <div className="inline"><Link className="btn btn-primary" href="/studio">{h.tryStudio}</Link><Link className="btn" href="/about">{h.aboutProject}</Link></div>
        </div>
      </section>
    </main>
    <PublicFooter />
  </div>;
}
