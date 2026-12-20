import type { Metadata } from "next";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";
import { getMessages } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";
import { ContactLine } from "@/components/contact-line";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getMessages();
  return { title: t.privacy.metaTitle, description: t.privacy.metaDescription };
}

const S = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) =>
  <section className="card section" aria-labelledby={id}><h2 id={id} style={{ fontSize: 22 }}>{title}</h2>{children}</section>;
const List = ({ items }: { items: readonly string[] }) => <ul>{items.map((item) => <li key={item}>{rich(item)}</li>)}</ul>;

export default async function PrivacyPage() {
  const { locale, t: { privacy: p } } = await getMessages();
  return <div>
    <PublicHeader />
    <main className="container section" style={{ maxWidth: 860 }}>
      <div className="eyebrow">{p.eyebrow}</div>
      <h1>{p.title}</h1>
      <p className="lead">{p.lead}</p>
      <p className="small muted">{p.updated}</p>
      {locale !== "en" ? <p className="notice small">{p.englishCounts}</p> : null}

      <S id="p-what" title={p.whatTitle}>
        <List items={p.what} />
        <p>{rich(p.schoolRegisters)}</p>
        <p>{rich(p.browser)}</p>
      </S>
      <S id="p-not" title={p.notTitle}><List items={p.not} /></S>
      <S id="p-ai" title={p.aiTitle}>
        <p>{rich(p.aiLead)}</p>
        <List items={p.ai} />
      </S>
      <S id="p-where" title={p.whereTitle}>{p.where.map((text) => <p key={text}>{rich(text)}</p>)}</S>
      <S id="p-rights" title={p.rightsTitle}><List items={p.rights} /></S>
      <S id="p-safety" title={p.safetyTitle}><List items={p.safety} /></S>
      <S id="p-contact" title={p.contactTitle}><p>{rich(p.contact)}</p><ContactLine className="" /></S>
    </main>
    <PublicFooter />
  </div>;
}
