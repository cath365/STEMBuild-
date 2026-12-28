import Link from "next/link";
import Image from "next/image";
import { PublicHeader } from "@/components/public-header";
import { LoginForm } from "@/components/login-form";
import { setupIsOpen } from "@/lib/setup";
import { getMessages } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  const { reset } = await searchParams;
  const firstRun = await setupIsOpen();
  const { t: { account: a } } = await getMessages();
  return <div className="auth-page"><PublicHeader /><main className="container auth-layout"><section className="auth-intro"><div className="eyebrow">{a.signInEyebrow}</div><h1>{a.signInTitle1}<br /><span>{a.signInTitle2}</span></h1><p className="lead">{a.signInLead}</p><div className="auth-photo"><Image src="/electronics-workbench.jpg" alt={a.photoAlt} fill sizes="(max-width: 760px) 100vw, 480px" /></div></section><section className="card login-card"><div className="eyebrow">{a.welcome}</div><h2>{a.signIn}</h2><p className="muted">{a.signInIntro}</p>{firstRun ? <div className="notice" role="status" style={{marginTop:16}}><strong>{a.newInstall}</strong> {a.newInstallText} <Link className="text-link" href="/setup">{a.registerAdmin}</Link>.</div> : null}{reset ? <div className="notice" role="status" style={{marginTop:16}}>{a.passwordChanged}</div> : null}<LoginForm t={{ login: a.loginLabel, password: a.password, signingIn: a.signingIn, signIn: a.signIn }} /><hr /><p className="small muted"><strong>{a.newLearner}</strong> <Link className="text-link" href="/join">{a.joinWithCode}</Link>.</p><p className="small muted"><strong>{a.newSchool}</strong> <Link className="text-link" href="/register-school">{a.registerSchool}</Link>.</p><p className="small muted"><strong>{a.pupils}</strong> {a.pupilsText}</p><p className="small muted"><strong>{a.forgotten}</strong> {a.forgottenText}</p><Link className="small" href="/">{a.explore}</Link></section></main></div>;
}
