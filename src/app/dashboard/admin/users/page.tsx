import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { requireAdmin, userWhere } from "@/lib/admin-scope";
import { createUser, toggleUserActive } from "@/lib/admin-actions";
import { createAdminResetLink, createTeacherInvite } from "@/lib/account-actions";
import { importUsers, revokeInvite } from "@/lib/admin-user-actions";
import { CreateUserForm, LinkMaker } from "@/components/account-forms";
import { ImportUsersForm } from "@/components/admin-forms";

const PAGE_SIZE = 50;
type Search = { q?: string; role?: string; school?: string; status?: string; page?: string; deleted?: string };

export default async function AdminUsers({ searchParams }: { searchParams: Promise<Search> }) {
  const scope = await requireAdmin();
  const params = await searchParams;
  const q = (params.q ?? "").trim().slice(0, 100);
  const role = ["STUDENT", "TEACHER", "ADMIN"].includes(params.role ?? "") ? (params.role as "STUDENT" | "TEACHER" | "ADMIN") : undefined;
  const page = Math.max(1, Number(params.page) || 1);
  const where: Prisma.UserWhereInput = {
    AND: [
      userWhere(scope),
      q ? { OR: [{ displayName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {},
      role ? { role } : {},
      scope.platform && params.school ? (params.school === "none" ? { schoolId: null } : { schoolId: params.school }) : {},
      params.status === "active" ? { isActive: true } : params.status === "disabled" ? { isActive: false } : params.status === "pending" ? { passwordHash: { startsWith: "unset$" } } : {},
    ],
  };
  const [users, total, schools, classes, invites] = await Promise.all([
    db.user.findMany({ where, include: { school: true }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.user.count({ where }),
    db.school.findMany({ where: scope.platform ? {} : { id: scope.schoolId! }, orderBy: { name: "asc" } }),
    db.classroom.findMany({ where: scope.platform ? {} : { schoolId: scope.schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.accountToken.findMany({ where: { kind: "TEACHER_INVITE", usedAt: null, expiresAt: { gt: new Date() }, ...(scope.platform ? {} : { schoolId: scope.schoolId }) }, orderBy: { createdAt: "desc" }, include: { createdBy: { select: { displayName: true } } } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const mySchool = scope.platform ? null : schools[0]?.name ?? "your school";
  const link = (overrides: Partial<Search>) => {
    const next = new URLSearchParams(Object.entries({ q, role: role ?? "", school: params.school ?? "", status: params.status ?? "", page: String(page), ...overrides }).filter(([, v]) => v));
    return `/dashboard/admin/users?${next}`;
  };

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Users</div><h1 style={{fontSize:38}}>Accounts and roles</h1><div className="muted">{scope.platform ? "Everyone on STEMBuild." : `People in ${mySchool}.`} Students join with their class code; teachers with an invitation link; whole classes can be imported from a list.</div></div></div>
    {params.deleted ? <div className="notice" role="status">The account was deleted.</div> : null}

    <div className="grid grid-2">
      <div className="card"><h2 style={{fontSize:22}}>Invite a teacher</h2><p className="small muted">Creates a single-use link that expires in 7 days. The teacher chooses their own password.</p>
        <LinkMaker action={createTeacherInvite} label="Create invitation link">
          <div className="field"><label htmlFor="invite-email">Teacher email (optional, locks the invite to it)</label><input id="invite-email" className="input" type="email" name="email"/></div>
          {scope.platform ? <div className="field"><label htmlFor="invite-school">School</label><select id="invite-school" className="select" name="schoolId"><option value="">No school</option>{schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div> : <p className="small">School: <strong>{mySchool}</strong></p>}
        </LinkMaker>
        {invites.length ? <details style={{marginTop:12}}><summary>{invites.length} invitation{invites.length === 1 ? "" : "s"} waiting to be used</summary><ul className="invite-list">{invites.map((i) => <li key={i.id}><span>{i.email ?? "Open invitation"} · by {i.createdBy.displayName} · expires {formatDate(i.expiresAt)}</span><form action={revokeInvite.bind(null, i.id)}><button className="btn btn-small">Cancel</button></form></li>)}</ul></details> : null}
      </div>
      <div className="card"><h2 style={{fontSize:22}}>Create an account directly</h2><p className="small muted">For special cases. Share the temporary password privately and ask the person to change it with a reset link.</p><CreateUserForm action={createUser} schools={scope.platform ? schools.map(s=>({id:s.id,name:s.name})) : []}/></div>
    </div>

    <section className="section card" aria-labelledby="import-title">
      <h2 id="import-title" style={{fontSize:22}}>Import a class list</h2>
      <p className="small muted">Create many accounts at once. Nobody gets a shared password: each person receives their own link to set one.</p>
      <ImportUsersForm action={importUsers} schools={schools.map(s=>({id:s.id,name:s.name}))} classes={classes} fixedSchool={mySchool} />
    </section>

    <section className="section">
      <form className="user-filters" method="get">
        <div className="field"><label htmlFor="q">Search</label><input id="q" className="input" name="q" defaultValue={q} placeholder="Name or email"/></div>
        <div className="field"><label htmlFor="f-role">Role</label><select id="f-role" className="select" name="role" defaultValue={role ?? ""}><option value="">All roles</option><option value="STUDENT">Students</option><option value="TEACHER">Teachers</option><option value="ADMIN">Administrators</option></select></div>
        {scope.platform ? <div className="field"><label htmlFor="f-school">School</label><select id="f-school" className="select" name="school" defaultValue={params.school ?? ""}><option value="">All schools</option><option value="none">No school</option>{schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></div> : null}
        <div className="field"><label htmlFor="f-status">Status</label><select id="f-status" className="select" name="status" defaultValue={params.status ?? ""}><option value="">Any status</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="pending">Not set a password yet</option></select></div>
        <button className="btn btn-primary">Filter</button>
        {q || role || params.school || params.status ? <Link className="btn" href="/dashboard/admin/users">Clear</Link> : null}
      </form>
      <p className="small muted" style={{marginTop:10}}>{total} account{total === 1 ? "" : "s"}{pages > 1 ? ` · page ${page} of ${pages}` : ""}</p>
      <div className="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>School</th><th>State</th><th>Access</th><th>Password</th><th></th></tr></thead><tbody>{users.map(u=><tr key={u.id}>
        <td>{u.displayName}<div className="small muted">{u.email}{u.isDemo?" · DEMO":""}</div></td>
        <td>{u.role === "ADMIN" ? (u.schoolId ? "School admin" : "Site admin") : u.role.toLowerCase()}</td>
        <td>{u.school?.name??"—"}</td>
        <td>{!u.isActive ? "Disabled" : u.passwordHash.startsWith("unset$") ? "Not set a password yet" : "Active"}</td>
        <td>{u.id === scope.user.id ? <span className="small muted">You</span> : <form action={toggleUserActive.bind(null,u.id)}><button className="btn btn-small">{u.isActive?"Disable":"Enable"}</button></form>}</td>
        <td><LinkMaker action={createAdminResetLink.bind(null,u.id)} label="Reset link"/></td>
        <td><Link className="btn btn-small" href={`/dashboard/admin/users/${u.id}`}>Edit</Link></td>
      </tr>)}{users.length === 0 ? <tr><td colSpan={7} className="muted">No accounts match.</td></tr> : null}</tbody></table></div>
      {pages > 1 ? <nav className="inline pager" aria-label="Pages" style={{marginTop:12}}>
        {page > 1 ? <Link className="btn" href={link({ page: String(page - 1) })}>← Previous</Link> : null}
        <span className="small muted">Page {page} of {pages}</span>
        {page < pages ? <Link className="btn" href={link({ page: String(page + 1) })}>Next →</Link> : null}
      </nav> : null}
    </section>
  </>;
}
