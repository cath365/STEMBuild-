import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { SchoolRequestForm } from "@/components/school-request-form";
import { registerSchool } from "@/lib/school-request-actions";
import { LANGUAGE_NAMES, SCHOOL_TYPES, countryOptions, timeZones } from "@/lib/school-requests";
import { getMessages } from "@/lib/i18n/server";
import { ContactLine } from "@/components/contact-line";

export async function generateMetadata(): Promise<Metadata> {
  const { t: { account: a } } = await getMessages();
  return { title: a.regMetaTitle, description: a.regMetaDescription };
}

export default async function RegisterSchoolPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  const { locale, t: { account: a, quickStart: q } } = await getMessages();
  const typeNames = a.schoolTypes as Record<string, string>;
  return <div className="auth-page"><PublicHeader /><main className="container auth-layout">
    <section className="auth-intro">
      <div className="eyebrow">{a.regEyebrow}</div>
      <h1>{a.regTitle}</h1>
      <p className="lead">{a.regLead}</p>
      <ol className="small" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
        {a.regSteps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <p className="small muted">{a.regAlready} <Link className="text-link" href="/login">{a.signIn}</Link>. {a.regTeacherNote}</p>
      <p className="small"><Link className="text-link" href="/quick-start">{q.link} →</Link></p>
      <ContactLine />
    </section>
    <section className="card login-card">
      {sent ? <div data-testid="school-request-sent">
        <h2>{a.regThanks}</h2>
        <p>{a.regWaiting}</p>
        <p className="muted">{a.regSignInAnyTime}</p>
        <div className="inline"><Link className="btn btn-primary" href="/login">{a.regGoSignIn}</Link><Link className="btn" href="/quick-start">{q.link}</Link></div>
        <ContactLine />
      </div> : <>
        <h2>{a.regDetails}</h2>
        <SchoolRequestForm action={registerSchool} countries={countryOptions(locale)} timeZones={timeZones()} types={Object.entries(SCHOOL_TYPES).map(([id, name]) => [id, typeNames[id] ?? name])} languages={Object.entries(LANGUAGE_NAMES)} t={a} />
      </>}
    </section>
  </main></div>;
}
