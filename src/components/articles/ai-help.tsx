"use client";

import { useState } from "react";
import type { Question } from "@/lib/articles/ai-help";
import { ArticleText } from "./article-text";
import css from "./articles.module.css";

export function AiHelp({ slug, questions }: { slug: string; questions: { key: Question; label: string }[] }) {
  const [busy, setBusy] = useState<Question | null>(null);
  const [answer, setAnswer] = useState<{ label: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const ask = async (q: { key: Question; label: string }) => {
    setBusy(q.key); setError(""); setAnswer(null);
    try {
      const r = await fetch("/api/article-help", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, question: q.key }) });
      const reply = await r.json() as { answer?: string; error?: string };
      if (reply.answer) setAnswer({ label: q.label, text: reply.answer }); else setError(reply.error ?? "That did not work. Try again.");
    } catch { setError("AI help needs the internet. Check the connection and try again."); }
    setBusy(null);
  };
  return <section className={css.help} aria-labelledby="ai-help" data-testid="ai-help">
    <h2 id="ai-help">Ask AI about this article</h2>
    <div className={css.actions}>{questions.map((q) => <button key={q.key} type="button" className="btn" disabled={busy !== null} onClick={() => void ask(q)}>{busy === q.key ? "Thinking…" : q.label}</button>)}</div>
    <div aria-live="polite">
      {error ? <p>{error}</p> : null}
      {answer ? <div className={css.aside}>
        <h3>{answer.label}</h3>
        <p className={css.label}>Written by AI from this article only. No person has checked it, and it can be wrong. Check anything important against the <a href="#sources">sources</a>.</p>
        <ArticleText text={answer.text} />
      </div> : null}
    </div>
  </section>;
}
