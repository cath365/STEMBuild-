import Link from "next/link";
import { parseText, type Inline } from "@/lib/articles/content";
import css from "./articles.module.css";

function Words({ parts }: { parts: Inline[] }) {
  return <>{parts.map((p, i) => {
    if (p.t === "bold") return <strong key={i}>{p.v}</strong>;
    if (p.t === "code") return <code key={i}>{p.v}</code>;
    if (p.t === "link") return p.href.startsWith("/") ? <Link key={i} href={p.href}>{p.v}</Link> : <a key={i} href={p.href} rel="noopener noreferrer" target="_blank">{p.v}</a>;
    return p.v;
  })}</>;
}

/** An article section's text. It is parsed to data, so nothing an editor types can become HTML. */
export function ArticleText({ text }: { text: string }) {
  return <div className={css.prose}>{parseText(text).map((b, i) => {
    if ("c" in b) return b.t === "h" ? <h3 key={i}><Words parts={b.c} /></h3> : <p key={i}><Words parts={b.c} /></p>;
    if (b.t === "code") return <pre key={i} tabIndex={0}><code>{b.v}</code></pre>;
    const items = b.items.map((it, k) => <li key={k}><Words parts={it} /></li>);
    return b.t === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
  })}</div>;
}
