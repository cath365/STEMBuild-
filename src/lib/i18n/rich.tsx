import Link from "next/link";
import { Fragment, type ReactNode } from "react";

/**
 * Translated sentences with a little markup: **bold** and [link text](/address).
 * Translators move the marks with the words, so the bold part or the link can sit anywhere in their sentence.
 */
export function rich(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\[(.+?)\]\((\/[^)\s]*)\)/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(m[1] !== undefined
      ? <strong key={m.index}>{m[1]}</strong>
      : <Link key={m.index} className="text-link" href={m[3]}>{m[2]}</Link>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.map((p, i) => typeof p === "string" ? <Fragment key={`t${i}`}>{p}</Fragment> : p);
}
