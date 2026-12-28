import Link from "next/link";
import { Brand } from "@/components/brand";
import { getMessages } from "@/lib/i18n/server";

export default async function OfflinePage() {
  const { t: { offline: o } } = await getMessages();
  return <main className="login-shell"><div className="card login-card"><Brand/><h1 style={{fontSize:40,marginTop:30}}>{o.title}</h1><p className="lead">{o.lead}</p><div className="stack"><a className="btn btn-primary" href="/offline-lesson.html">{o.openLesson}</a>{/* A plain link: offline, only a full load is answered from the saved copy. */}{/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
    <a className="btn" href="/showcase/smart-environment-monitor">{o.openSample}</a><Link className="btn" href="/">{o.home}</Link></div></div></main>;
}
