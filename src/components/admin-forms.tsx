"use client";

import { useActionState, useState } from "react";
import type { FormState } from "@/lib/account-actions";
import type { ImportState } from "@/lib/admin-user-actions";

type Action<S> = (state: S, formData: FormData) => Promise<S>;
type Option = { id: string; name: string };

const SAMPLE = "Name,Email,Role,Class\nMwila Banda,mwila.banda@school.zm,student,STEM-1A2B3C\nChanda Phiri,chanda.phiri@school.zm,student,STEM-1A2B3C\nMrs Tembo,tembo@school.zm,teacher,";

function csvCell(value: string) { return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value; }

/** Paste or upload a class list; shows each person's result and their personal "set your password" link. */
export function ImportUsersForm({ action, schools, classes, fixedSchool }: { action: Action<ImportState>; schools: Option[]; classes: Option[]; fixedSchool: string | null }) {
  const [state, submit, pending] = useActionState(action, {});
  const [list, setList] = useState("");
  const created = state.results?.filter((r) => r.status === "created") ?? [];
  function download() {
    const rows = [["Name", "Email", "Role", "Result", "Set-password link"], ...(state.results ?? []).map((r) => [r.name, r.email, r.role, r.detail, r.link ?? ""])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "stembuild-imported-accounts.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <div>
    <form action={submit} className="form" style={{ marginTop: 12 }}>
      <div className="field">
        <label htmlFor="import-list">Class list (CSV): Name, Email, optional Role and Class code</label>
        <textarea id="import-list" name="list" className="input import-list" rows={7} value={list} onChange={(e) => setList(e.target.value)} placeholder={SAMPLE} required />
        <span className="small muted">Paste from Excel or Google Sheets, or choose a .csv file. Role is student unless you say teacher or admin.</span>
      </div>
      <div className="inline">
        <label className="btn">Choose CSV file<input type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f && f.size < 500_000) setList(await f.text()); e.target.value = ""; }} /></label>
        <button type="button" className="btn" onClick={() => setList(SAMPLE)}>Use the example</button>
      </div>
      <div className="grid grid-2">
        {fixedSchool ? <p className="small">School: <strong>{fixedSchool}</strong></p> : <div className="field"><label htmlFor="import-school">School</label><select id="import-school" name="schoolId" className="select"><option value="">No school</option>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
        <div className="field"><label htmlFor="import-class">Add students to a class (when no class code is given)</label><select id="import-class" name="classroomId" className="select"><option value="">Do not add to a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      </div>
      {state.error ? <div className="error" role="alert">{state.error}</div> : null}
      <button className="btn btn-primary" disabled={pending}>{pending ? "Importing…" : "Import accounts"}</button>
    </form>
    {state.results ? <div className="import-results" role="status">
      <p><strong>{created.length} account{created.length === 1 ? "" : "s"} created.</strong> {state.results.length - created.length ? `${state.results.length - created.length} not created (see below).` : ""} Give each person their own link: it lets them choose a password and works once, for 14 days.</p>
      <div className="inline"><button type="button" className="btn btn-primary" onClick={download}>Download links (CSV)</button></div>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Result</th><th>Set-password link</th></tr></thead>
        <tbody>{state.results.map((r) => <tr key={r.email} className={r.status === "created" ? undefined : "row-warn"}><td>{r.name}</td><td>{r.email}</td><td>{r.role.toLowerCase()}</td><td>{r.detail}</td><td>{r.link ? <code className="import-link">{r.link}</code> : "—"}</td></tr>)}</tbody></table></div>
    </div> : null}
    {state.skipped?.length ? <div className="notice" style={{ marginTop: 10 }}><strong>Lines skipped:</strong><ul>{state.skipped.map((s) => <li key={`${s.line}-${s.message}`}>Line {s.line}: {s.message}</li>)}</ul></div> : null}
  </div>;
}

export function EditUserForm({ action, user, schools, canChangeSchool }: { action: Action<FormState>; user: { displayName: string; role: string; schoolId: string | null }; schools: Option[]; canChangeSchool: boolean }) {
  const [state, submit, pending] = useActionState(action, {});
  return <form action={submit} className="form">
    <div className="grid grid-2">
      <div className="field"><label htmlFor="edit-name">Name</label><input id="edit-name" className="input" name="displayName" defaultValue={user.displayName} required maxLength={80} /></div>
      <div className="field"><label htmlFor="edit-role">Role</label><select id="edit-role" className="select" name="role" defaultValue={user.role}><option value="STUDENT">Student</option><option value="TEACHER">Teacher</option><option value="ADMIN">Administrator</option></select></div>
    </div>
    {canChangeSchool ? <div className="field"><label htmlFor="edit-school">School</label><select id="edit-school" className="select" name="schoolId" defaultValue={user.schoolId ?? ""}><option value="">No school{user.role === "ADMIN" ? " (whole-site administrator)" : ""}</option>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><span className="small muted">An administrator with a school manages only that school.</span></div> : null}
    {state.error ? <div className="error" role="alert">{state.error}</div> : null}
    {state.message ? <div className="notice" role="status">{state.message}</div> : null}
    <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
  </form>;
}

export function TransferClassesForm({ action, teachers, disabled = false }: { action: Action<FormState>; teachers: Option[]; disabled?: boolean }) {
  const [state, submit, pending] = useActionState(action, {});
  return <form action={submit} className="form">
    <div className="field"><label htmlFor="transfer-to">Move all their classes to</label><select id="transfer-to" className="select" name="toTeacherId" required defaultValue=""><option value="" disabled>Choose a teacher…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
    {state.error ? <div className="error" role="alert">{state.error}</div> : null}
    {state.message ? <div className="notice" role="status">{state.message}</div> : null}
    <button className="btn" disabled={pending || disabled || !teachers.length}>{pending ? "Moving…" : "Move classes"}</button>
  </form>;
}

export function DeleteUserForm({ action, name }: { action: Action<FormState>; name: string }) {
  const [state, submit, pending] = useActionState(action, {});
  return <form action={submit} className="form">
    <div className="field"><label htmlFor="delete-confirm">Type DELETE to permanently delete {name} and their personal records</label><input id="delete-confirm" className="input" name="confirm" autoComplete="off" required /></div>
    {state.error ? <div className="error" role="alert">{state.error}</div> : null}
    <button className="btn btn-danger" disabled={pending}>{pending ? "Deleting…" : "Delete account permanently"}</button>
  </form>;
}
