"use client";
import { useActionState } from "react";
import { login } from "@/lib/auth-actions";

export function LoginForm({ t }: { t: { login: string; password: string; signingIn: string; signIn: string } }) {
  const [state, action, pending] = useActionState(login, {});
  return (
    <form action={action} className="form">
      <div className="field"><label htmlFor="email">{t.login}</label><input className="input" id="email" name="email" type="text" inputMode="email" autoCapitalize="none" spellCheck={false} required autoComplete="username" /></div>
      <div className="field"><label htmlFor="password">{t.password}</label><input className="input" id="password" name="password" type="password" required autoComplete="current-password" /></div>
      {state.error ? <div className="error" role="alert">{state.error}</div> : null}
      <button className="btn btn-primary" disabled={pending}>{pending ? t.signingIn : t.signIn}</button>
    </form>
  );
}
