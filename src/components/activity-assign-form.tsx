"use client";

import { useActionState, useMemo } from "react";
import type { FormState } from "@/lib/account-actions";

type Option = { value: string; label: string; group: string; done: string };

/** Teacher: pick any STEMBuild activity, optionally set a due date and a note, and assign it to the class. */
export function ActivityAssignForm({ action, options }: { action: (state: FormState, formData: FormData) => Promise<FormState>; options: Option[] }) {
  const [state, submit, pending] = useActionState(action, {});
  const groups = useMemo(() => [...new Set(options.map((o) => o.group))], [options]);
  return <form action={submit} className="form" style={{ marginTop: 12 }}>
    <div className="field">
      <label htmlFor="activity">Activity</label>
      <select id="activity" name="activity" className="select" required defaultValue="">
        <option value="" disabled>Choose a lesson, stage, challenge or robot…</option>
        {groups.map((group) => <optgroup key={group} label={group}>
          {options.filter((o) => o.group === group).map((o) => <option key={o.value} value={o.value} title={o.done}>{o.label}</option>)}
        </optgroup>)}
      </select>
    </div>
    <div className="grid grid-2">
      <div className="field"><label htmlFor="activity-due">Due date (optional)</label><input id="activity-due" className="input" type="date" name="dueAt" /></div>
      <div className="field"><label htmlFor="activity-note">Note for learners (optional)</label><input id="activity-note" className="input" name="note" maxLength={300} placeholder="e.g. Finish before Friday's practical" /></div>
    </div>
    {state.error ? <div className="error" role="alert">{state.error}</div> : null}
    {state.message ? <div className="notice" role="status">{state.message}</div> : null}
    <button className="btn btn-primary" disabled={pending}>{pending ? "Assigning…" : "Assign to the class"}</button>
    <p className="small muted">Progress is recorded automatically while learners work, when they are signed in: a lesson counts once its check question is answered correctly, a challenge once every check passes, a robot once it is built, wired and run.</p>
  </form>;
}
