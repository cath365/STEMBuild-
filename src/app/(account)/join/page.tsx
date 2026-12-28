import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { JoinForm } from "@/components/account-forms";
import { joinWithCode } from "@/lib/account-actions";
import { getCurrentUser } from "@/lib/session";
import { getMessages } from "@/lib/i18n/server";
import { fill } from "@/lib/i18n/locales";

export async function generateMetadata(): Promise<Metadata> {
  const { t: { account: a } } = await getMessages();
  return { title: a.joinEyebrow, description: a.joinMetaDescription };
}
export const dynamic = "force-dynamic";

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const user = await getCurrentUser();
  const { t: { account: a } } = await getMessages();
  const role = user ? (a.roles as Record<string, string>)[user.role.toLowerCase()] ?? user.role.toLowerCase() : "";
  return <div className="auth-page"><PublicHeader /><main className="container auth-layout">
    <section className="auth-intro">
      <div className="eyebrow">{a.joinEyebrow}</div>
      <h1>{a.joinTitle}</h1>
      <p className="lead">{a.joinLead}</p>
      <ul className="list small"><li>{a.joinNoEmail}</li><li>{a.joinForgot}</li></ul>
    </section>
    <section className="card login-card">
      <h2>{a.joinHeading}</h2>
      {user && user.role !== "STUDENT"
        ? <p className="muted">{fill(a.joinNotStudent, { role })} <Link className="text-link" href={`/dashboard/${user.role.toLowerCase()}`}>{a.goDashboard}</Link></p>
        : <JoinForm action={joinWithCode} code={code ?? ""} signedInAs={user ? user.displayName : null} t={a} />}
      <hr />
      <p className="small muted">{a.haveAccount} <Link className="text-link" href="/login">{a.signIn}</Link></p>
    </section>
  </main></div>;
}
