"use client";

import Link from "next/link";
import { useState } from "react";
import { EDUCATION_LEVELS, LEVEL_INFO, levelRank } from "@/lib/learn/levels";
import { PLACEMENT_QUESTIONS, componentsFromPlacement, placementResult, type PlacementAnswers, type PlacementResult } from "@/lib/learn/placement";
import { STAGE_ORDER } from "@/lib/learn/roadmap";
import { useLearned, useLevel, useMarkManyLearned } from "@/components/learn/use-learning";

const NOT_SURE = -1;
const stageNumber = Object.fromEntries(STAGE_ORDER.map((s, i) => [s.id, i + 1]));

/** Step 1: who are you? Step 2 (optional): six questions to find a starting stage. */
export function PlacementCheck({ names }: { names: Record<string, string> }) {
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

  function answer(stageId: string, choice: number) {
    setAnswers((current) => ({ ...current, [stageId]: choice === NOT_SURE ? null : choice }));
    setResult(null);
    setMarked(false);
  }

  return <section className="card stack" aria-labelledby="placement-heading" data-testid="placement-check">
    <div>
      <div className="eyebrow">Find your starting point</div>
      <h2 id="placement-heading" style={{ marginTop: 8 }}>Where are you in your studies?</h2>
      <p className="small muted">This changes what is suggested to you, not what you may open. Saved on this device only.</p>
    </div>
    <div className="mcu-picker level-picker" role="radiogroup" aria-label="Your education level">
      {EDUCATION_LEVELS.map((id) => <button key={id} type="button" role="radio" aria-checked={level === id} className="mcu-choice" onClick={() => setLevel(id)}>
        <strong>{LEVEL_INFO[id].label}</strong>
        <span>{LEVEL_INFO[id].who}</span>
      </button>)}
    </div>

    {level && levelRank(level) >= levelRank("TVET")
      ? <p className="notice small">Already know the basics? Take the six-question check below to skip what you know.</p>
      : level ? <p className="notice small">Start with Stage 1. Every stage says which level it is pitched at, and you can look ahead at any time.</p> : null}

    <div>
      <button type="button" className={open ? "btn" : "btn btn-primary"} aria-expanded={open} aria-controls="placement-questions" onClick={() => setOpen((v) => !v)}>
        {open ? "Hide the placement check" : "Take the six-question placement check"}
      </button>
    </div>

    {open ? <form id="placement-questions" className="stack" onSubmit={(event) => { event.preventDefault(); setResult(placementResult(answers)); }}>
      <ol className="stack" style={{ paddingLeft: 20 }}>
        {PLACEMENT_QUESTIONS.map((q) => {
          const chosen = answers[q.stageId];
          return <li key={q.stageId}>
            <p><strong>Stage {stageNumber[q.stageId]}.</strong> {q.prompt}</p>
            <div className="guide-options" role="radiogroup" aria-label={q.prompt}>
              {q.options.map((option, i) => <button key={option} type="button" role="radio" aria-checked={chosen === i} className="guide-option" onClick={() => answer(q.stageId, i)}>{option}</button>)}
              <button type="button" role="radio" aria-checked={chosen === null} className="guide-option" onClick={() => answer(q.stageId, NOT_SURE)}>Not sure yet</button>
            </div>
            {result ? <p className="small muted">{chosen === q.answer ? "✓ Correct." : "✗ Not this time."} {q.why}</p> : null}
          </li>;
        })}
      </ol>
      <div className="inline">
        <button className="btn btn-primary" disabled={!answeredAll}>See where to start</button>
        {!answeredAll ? <span className="small muted">Answer every question (or choose “Not sure yet”).</span> : null}
      </div>
    </form> : null}

    {result ? <div className="card card-muted" role="status" data-testid="placement-result">
      <h3>Start at Stage {stageNumber[result.start.id]}: {result.start.title}</h3>
      <p className="small muted">{result.start.goal}</p>
      {result.passed.length
        ? <p className="small">You showed you know: {result.passed.map((s) => `Stage ${stageNumber[s.id]} (${s.title})`).join(", ")}.</p>
        : <p className="small">Starting from the beginning is the quickest way to solid foundations.</p>}
      {result.heldBack.length
        ? <p className="small muted">You also got {result.heldBack.map((s) => `Stage ${stageNumber[s.id]}`).join(" and ")} right, but an earlier stage it builds on needs work first.</p>
        : null}
      <div className="inline" style={{ marginTop: 12 }}>
        {firstPart ? <Link className="btn btn-primary" href={`/components/${firstPart}`}>Begin with {names[firstPart] ?? firstPart}</Link> : null}
        {toMark.length && !marked
          ? <button type="button" className="btn" onClick={() => { markMany(toMark); setMarked(true); }}>Mark the {toMark.length} core parts of the stages I passed as learned</button>
          : marked ? <span className="badge badge-green">Roadmap updated</span> : null}
      </div>
    </div> : null}
  </section>;
}
