"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { FormState } from "@/lib/account-actions";
import type { Messages } from "@/lib/i18n/messages/en";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
type Props = { action: Action; countries: [string, string][]; timeZones: string[]; types: [string, string][]; languages: [string, string][]; t: Messages["account"] };

const Field = ({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) =>
  <div className="field"><label htmlFor={id}>{label}</label>{children}{hint ? <span className="small muted" id={`${id}-hint`}>{hint}</span> : null}</div>;

export function SchoolRequestForm({ action, countries, timeZones, types, languages, t }: Props) {
  const [state, submit, pending] = useActionState(action, {});
  // The browser knows its own time zone; most people register from the school's own country. Set once, when the list appears.
  const browserZone = (el: HTMLSelectElement | null) => {
    if (!el || el.dataset.filled) return;
    el.dataset.filled = "1";
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (z && timeZones.includes(z)) el.value = z;
  };
  return <form action={submit} className="form" data-testid="school-request-form">
    <h3 style={{ margin: "4px 0 0" }}>{t.regSchool}</h3>
    <Field id="schoolName" label={t.regSchoolName}><input className="input" id="schoolName" name="schoolName" required maxLength={120} autoComplete="organization" /></Field>
    <div className="grid grid-2">
      <Field id="town" label={t.regTown}><input className="input" id="town" name="town" required maxLength={80} autoComplete="address-level2" /></Field>
      <Field id="country" label={t.regCountry}><select className="select" id="country" name="country" defaultValue="ZM" required>{countries.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
      <Field id="language" label={t.regLanguage}><select className="select" id="language" name="language" defaultValue="en">{languages.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
      <Field id="timeZone" label={t.regTimeZone}><select className="select" id="timeZone" name="timeZone" defaultValue="Africa/Lusaka" ref={browserZone}>{timeZones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select></Field>
      <Field id="schoolType" label={t.regType}><select className="select" id="schoolType" name="schoolType" defaultValue="secondary">{types.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
      <Field id="learnerEstimate" label={t.regLearners}><input className="input" id="learnerEstimate" name="learnerEstimate" type="number" inputMode="numeric" min={1} max={100000} required /></Field>
    </div>
    <h3 style={{ margin: "8px 0 0" }}>{t.regYou}</h3>
    <p className="small muted" style={{ margin: 0 }}>{t.regYouLead}</p>
    <div className="grid grid-2">
      <Field id="contactName" label={t.yourName}><input className="input" id="contactName" name="contactName" required maxLength={80} autoComplete="name" /></Field>
      <Field id="contactRole" label={t.regRole} hint={t.regRoleHint}><input className="input" id="contactRole" name="contactRole" required maxLength={80} aria-describedby="contactRole-hint" /></Field>
      <Field id="email" label={t.email} hint={t.regEmailHint}><input className="input" id="email" name="email" type="email" required autoComplete="email" aria-describedby="email-hint" /></Field>
      <Field id="phone" label={t.regPhone} hint={t.regPhoneHint}><input className="input" id="phone" name="phone" type="tel" required maxLength={30} autoComplete="tel" placeholder="+260 97 123 4567" aria-describedby="phone-hint" /></Field>
      <Field id="password" label={t.password} hint={t.regPasswordHint}><input className="input" id="password" name="password" type="password" minLength={12} required autoComplete="new-password" aria-describedby="password-hint" /></Field>
      <Field id="confirm" label={t.repeatPassword}><input className="input" id="confirm" name="confirm" type="password" minLength={12} required autoComplete="new-password" /></Field>
    </div>
    {/* Not for people: left empty by anyone who can see the page. */}
    <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}><label htmlFor="website">Website</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
    <label className="small" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="checkbox" name="authorised" required style={{ marginTop: 3 }} /> {t.regAuthorised}</label>
    <label className="small" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="checkbox" name="privacy" required style={{ marginTop: 3 }} /><span>{t.regReadBefore} <Link className="text-link" href="/privacy" target="_blank">{t.regPrivacy}</Link>{t.regReadAfter}</span></label>
    {state.error ? <div className="error" role="alert">{state.error}</div> : null}
    <button className="btn btn-primary" disabled={pending}>{pending ? t.regSending : t.regSend}</button>
  </form>;
}
