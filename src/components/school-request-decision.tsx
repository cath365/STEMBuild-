"use client";

import { useActionState } from "react";
import type { FormState } from "@/lib/account-actions";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** Approve (as a new school, or into one that already exists) or turn down one school request. */
export function SchoolRequestDecision({ id, approve, decline, matches }: { id: string; approve: Action; decline: Action; matches: { id: string; name: string }[] }) {
  const [ok, approveSubmit, approving] = useActionState(approve, {});
  const [no, declineSubmit, declining] = useActionState(decline, {});
  const done = ok.message ?? no.message;
  if (done) return <div className="notice" role="status">{done}</div>;
  return <div className="grid grid-2" style={{ alignItems: "start" }}>
    <form action={approveSubmit} className="form">
      {matches.length ? <div className="field"><label htmlFor={`into-${id}`}>Approve as</label>
        <select className="select" id={`into-${id}`} name="schoolId" defaultValue=""><option value="">A new school</option>{matches.map((m) => <option key={m.id} value={m.id}>Administrator of {m.name}, already on STEMBuild</option>)}</select></div> : null}
      {ok.error ? <div className="error" role="alert">{ok.error}</div> : null}
      <button className="btn btn-primary" disabled={approving || declining}>{approving ? "Approving…" : "Approve"}</button>
    </form>
    <form action={declineSubmit} className="form">
      <div className="field"><label htmlFor={`note-${id}`}>Reason, if turning it down</label><input className="input" id={`note-${id}`} name="note" maxLength={300} placeholder="Shown to the person when they sign in" /></div>
      {no.error ? <div className="error" role="alert">{no.error}</div> : null}
      <button className="btn" disabled={approving || declining}>{declining ? "Saving…" : "Turn down"}</button>
    </form>
  </div>;
}
