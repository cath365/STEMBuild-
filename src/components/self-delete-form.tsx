"use client";

import { useActionState } from "react";
import { deleteMyAccount } from "@/lib/self-actions";

export function SelfDeleteForm() {
  const [state, submit, pending] = useActionState(deleteMyAccount, {});
  return <form action={submit} className="form">
    <div className="field"><label htmlFor="confirm-delete">Type DELETE to confirm</label><input id="confirm-delete" name="confirm" className="input" autoComplete="off" data-testid="confirm-delete" /></div>
    <button className="btn btn-danger" disabled={pending} data-testid="delete-account">{pending ? "Deleting…" : "Delete my account for ever"}</button>
    {state.error ? <div className="error small" role="alert">{state.error}</div> : null}
  </form>;
}
