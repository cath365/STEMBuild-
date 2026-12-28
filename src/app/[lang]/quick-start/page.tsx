import type { Metadata } from "next";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { PrintButton } from "@/components/print-button";
import { ContactLine } from "@/components/contact-line";
import { getMessages } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.quickStart.metaTitle, description: t.quickStart.metaDescription };
}

/** [title, text, title, text, …] as numbered steps. */
function Steps({ list }: { list: readonly string[] }) {
  const steps = list.flatMap((item, i) => (i % 2 ? [] : [[item, list[i + 1]] as const]));
  return <ol className="quick-steps">{steps.map(([title, text]) => <li key={title}><strong>{title}.</strong> {rich(text)}</li>)}</ol>;
}

export default async function QuickStartPage() {
  const { locale, t: { quickStart: q } } = await getMessages();
  return <div>
    <PublicHeader />
    <main className="container section quick-start" style={{ maxWidth: 860 }}>
      <div className="eyebrow">{q.eyebrow}</div>
      <h1>{q.title}</h1>
      <p className="lead">{q.lead}</p>
      {locale !== "en" ? <p className="small muted">{q.englishMenus}</p> : null}
      <p className="no-print"><PrintButton label={q.print} /></p>

      <section className="card section" aria-labelledby="qs-admin">
        <h2 id="qs-admin">{q.adminTitle}</h2>
        <p className="muted">{q.adminLead}</p>
        <Steps list={q.admin} />
      </section>

      <section className="card section" aria-labelledby="qs-teacher">
        <h2 id="qs-teacher">{q.teacherTitle}</h2>
        <p className="muted">{q.teacherLead}</p>
        <Steps list={q.teacher} />
      </section>

      <section className="card section" aria-labelledby="qs-pupils">
        <h2 id="qs-pupils">{q.pupilsTitle}</h2>
        <ul>{q.pupils.map((item) => <li key={item}>{rich(item)}</li>)}</ul>
      </section>

      <section className="card section" aria-labelledby="qs-safety">
        <h2 id="qs-safety">{q.safetyTitle}</h2>
        <ul>{q.safety.map((item) => <li key={item}>{rich(item)}</li>)}</ul>
      </section>

      <section className="card section" aria-labelledby="qs-more">
        <h2 id="qs-more">{q.moreTitle}</h2>
        <ul>{q.more.map((item) => <li key={item}>{rich(item)}</li>)}</ul>
        <ContactLine />
      </section>
      <p className="small muted print-only">{q.printed}</p>
    </main>
    <PublicFooter />
  </div>;
}
