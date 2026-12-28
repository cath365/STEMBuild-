"use client";

import Link from "next/link";
import { useState } from "react";
import { EDUCATION_LEVELS, LEVEL_INFO, levelRank } from "@/lib/learn/levels";
import { PLACEMENT_QUESTIONS, componentsFromPlacement, placementResult, type PlacementAnswers, type PlacementResult } from "@/lib/learn/placement";
import { STAGE_ORDER } from "@/lib/learn/roadmap";
import { useLearned, useLevel, useMarkManyLearned } from "@/components/learn/use-learning";
import { fill } from "@/lib/i18n/locales";
import { levelText, questionText, stageText, type StartText } from "@/lib/i18n/start-text";

const NOT_SURE = -1;
const stageNumber = Object.fromEntries(STAGE_ORDER.map((s, i) => [s.id, i + 1]));

/** Step 1: who are you? Step 2 (optional): six questions to find a starting stage. */
export function PlacementCheck({ names, t }: { names: Record<string, string>; t: StartText }) {
  const [level, setLevel] = useLevel();
  const [learned] = useLearned();
  const markMany = useMarkManyLearned();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<PlacementAnswers>({});
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [marked, setMarked] = useState(false);

  const answeredAll = PLACEMENT_QUESTIONS.every((q) => answers[q.stageId] !== undefined);
  const toMark = result ? componentsFromPlacement(result).filter((slug) => !learned.has(slug)) : [];
  const firstPart = result?.start.core.find((slug) => !learned.has(slug)) ?? result?.start.core[0];

  const stageN = (id: string) => fill(t.stageN, { n: stageNumber[id] });
  const startStage = result ? stageText(t, result.start) : null;

  function answer(stageId: string, choice: number) {
    setAnswers((current) => ({ ...current, [stageId]: choice === NOT_SURE ? null : choice }));
    setResult(null);
    setMarked(false);
  }

  return <section className="card stack" aria-labelledby="placement-heading" data-testid="placement-check">
    <div>
      <div className="eyebrow">{t.placeEyebrow}</div>
      <h2 id="placement-heading" style={{ marginTop: 8 }}>{t.placeTitle}</h2>
      <p className="small muted">{t.placeLead}</p>
    </div>
    <div className="mcu-picker level-picker" role="radiogroup" aria-label={t.levelGroup}>
      {EDUCATION_LEVELS.map((id) => <button key={id} type="button" role="radio" aria-checked={level === id} className="mcu-choice" onClick={() => setLevel(id)}>
        <strong>{levelText(t, id)?.label ?? LEVEL_INFO[id].label}</strong>
        <span>{levelText(t, id)?.who ?? LEVEL_INFO[id].who}</span>
      </button>)}
    </div>

    {level && levelRank(level) >= levelRank("TVET")
      ? <p className="notice small">{t.knowBasics}</p>
      : level ? <p className="notice small">{t.startStage1}</p> : null}

    <div>
      <button type="button" className={open ? "btn" : "btn btn-primary"} aria-expanded={open} aria-controls="placement-questions" onClick={() => setOpen((v) => !v)}>
        {open ? t.hideCheck : t.takeCheck}
      </button>
    </div>

    {open ? <form id="placement-questions" className="stack" onSubmit={(event) => { event.preventDefault(); setResult(placementResult(answers)); }}>
      <ol className="stack" style={{ paddingLeft: 20 }}>
        {PLACEMENT_QUESTIONS.map((q) => {
          const chosen = answers[q.stageId];
          const qt = questionText(t, q);
          return <li key={q.stageId}>
            <p><strong>{stageN(q.stageId)}.</strong> {qt.prompt}</p>
            <div className="guide-options" role="radiogroup" aria-label={qt.prompt}>
              {qt.options.map((option, i) => <button key={option} type="button" role="radio" aria-checked={chosen === i} className="guide-option" onClick={() => answer(q.stageId, i)}>{option}</button>)}
              <button type="button" role="radio" aria-checked={chosen === null} className="guide-option" onClick={() => answer(q.stageId, NOT_SURE)}>{t.notSure}</button>
            </div>
            {result ? <p className="small muted">{chosen === q.answer ? t.correct : t.wrong} {qt.why}</p> : null}
          </li>;
        })}
      </ol>
      <div className="inline">
        <button className="btn btn-primary" disabled={!answeredAll}>{t.seeStart}</button>
        {!answeredAll ? <span className="small muted">{t.answerAll}</span> : null}
      </div>
    </form> : null}

    {result ? <div className="card card-muted" role="status" data-testid="placement-result">
      <h3>{fill(t.startAt, { n: stageNumber[result.start.id], title: startStage!.title })}</h3>
      <p className="small muted">{startStage!.goal}</p>
      {result.passed.length
        ? <p className="small">{fill(t.youKnow, { list: result.passed.map((s) => `${stageN(s.id)} (${stageText(t, s).title})`).join(", ") })}</p>
        : <p className="small">{t.fromStart}</p>}
      {result.heldBack.length
        ? <p className="small muted">{fill(t.heldBack, { list: result.heldBack.map((s) => stageN(s.id)).join(t.and) })}</p>
        : null}
      <div className="inline" style={{ marginTop: 12 }}>
        {firstPart ? <Link className="btn btn-primary" href={`/components/${firstPart}`}>{fill(t.beginWith, { name: names[firstPart] ?? firstPart })}</Link> : null}
        {toMark.length && !marked
          ? <button type="button" className="btn" onClick={() => { markMany(toMark); setMarked(true); }}>{fill(t.markPassed, { count: toMark.length })}</button>
          : marked ? <span className="badge badge-green">{t.updated}</span> : null}
      </div>
    </div> : null}
  </section>;
}
