"use client";

/** A step is "done" when the instrument's own state shows the learner actually did it. */
export type TrainingStep = { id: string; title: string; task: string; realLife: string; done: boolean };

export function TrainingPanel({ title, intro, steps, safety }: { title: string; intro: string; steps: TrainingStep[]; safety?: string[] }) {
  const doneCount = steps.filter((s) => s.done).length;
  const current = steps.find((s) => !s.done);
  return <aside className="card eq-training" aria-labelledby="training-title" data-testid="training-panel">
    <div className="eyebrow">Hands-on training</div>
    <h2 id="training-title" style={{ marginTop: 6 }}>{title}</h2>
    <p className="small muted">{intro}</p>
    <div className="roadmap-meter" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} aria-label="Training progress"><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
    <p className="small" aria-live="polite"><strong>{doneCount} of {steps.length}</strong> tasks done{doneCount === steps.length ? ": you can operate this instrument." : ""}</p>
    <ol className="eq-steps">
      {steps.map((step, i) => <li key={step.id} className={step.done ? "is-done" : step === current ? "is-current" : undefined}>
        <span className="eq-step-mark" aria-hidden="true">{step.done ? "✓" : i + 1}</span>
        <div>
          <strong>{step.title}</strong><span className="sr-only">{step.done ? " (done)" : ""}</span>
          {step === current || step.done ? <p className="small">{step.task}</p> : null}
          {step === current ? <p className="small muted eq-reallife"><strong>In real life:</strong> {step.realLife}</p> : null}
        </div>
      </li>)}
    </ol>
    {safety?.length ? <details className="eq-safety"><summary>Safety on the real instrument</summary><ul className="small">{safety.map((s) => <li key={s}>{s}</li>)}</ul></details> : null}
  </aside>;
}

/** Trigger a browser download of text content. Works in every modern browser, no server needed. */
export function downloadText(filename: string, content: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
