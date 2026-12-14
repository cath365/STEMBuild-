import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { AUDIT_LABEL, canManageUser, requireAdmin } from "@/lib/admin-scope";
import { toggleUserActive } from "@/lib/admin-actions";
import { createAdminResetLink } from "@/lib/account-actions";
import { deleteUser, transferClasses, updateUser } from "@/lib/admin-user-actions";
import { LinkMaker } from "@/components/account-forms";
import { DeleteUserForm, EditUserForm, TransferClassesForm } from "@/components/admin-forms";

export default async function AdminUserDetail({ params }: { params: Promise<{ userId: string }> }) {
  const scope = await requireAdmin();
  const { userId } = await params;
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      school: true,
      taughtClasses: { select: { id: true, name: true, _count: { select: { enrollments: true } } } },
      enrollments: { include: { classroom: { select: { name: true } } } },
      _count: { select: { activityProgress: true, challengeAttempts: true, practicalSubmissions: true, quizAttempts: true, sessions: true } },
    },
  });
  if (!user || !canManageUser(scope, user)) notFound();
  const [schools, teachers, history] = await Promise.all([
    scope.platform ? db.school.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    user.role === "TEACHER" ? db.user.findMany({ where: { role: "TEACHER", isActive: true, id: { not: user.id }, ...(scope.platform ? {} : { schoolId: scope.schoolId }) }, orderBy: { displayName: "asc" }, select: { id: true, displayName: true } }) : Promise.resolve([]),
    db.auditLog.findMany({ where: { targetUserId: user.id }, orderBy: { createdAt: "desc" }, take: 20, include: { actor: { select: { displayName: true } } } }),
  ]);
  const self = user.id === scope.user.id;

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow"><Link href="/dashboard/admin/users">Users</Link> / Account</div><h1 style={{fontSize:34}}>{user.displayName}</h1><div className="muted">{user.email} · {user.role === "ADMIN" ? (user.schoolId ? "School administrator" : "Whole-site administrator") : user.role.toLowerCase()} · {user.school?.name ?? "No school"} · joined {formatDate(user.createdAt)}{!user.isActive ? " · disabled" : user.passwordHash.startsWith("unset$") ? " · has not set a password yet" : ""}</div></div></div>

    <div className="grid grid-2">
      <section className="card"><h2 style={{fontSize:22}}>Details</h2><EditUserForm action={updateUser.bind(null, user.id)} user={{ displayName: user.displayName, role: user.role, schoolId: user.schoolId }} schools={schools} canChangeSchool={scope.platform && !self} /></section>
      <section className="card"><h2 style={{fontSize:22}}>Access</h2>
        <p className="small muted">Disabling signs the person out everywhere and blocks sign-in; nothing is deleted.</p>
        {self ? <p className="small">This is your own account.</p> : <form action={toggleUserActive.bind(null, user.id)}><button className="btn">{user.isActive ? "Disable account" : "Re-enable account"}</button></form>}
        <h3 style={{marginTop:16,fontSize:16}}>Password</h3>
        <p className="small muted">A reset link lets them choose a new password. It works once, for 24 hours.</p>
        <LinkMaker action={createAdminResetLink.bind(null, user.id)} label="Create reset link" />
      </section>
    </div>

    <section className="section card"><h2 style={{fontSize:22}}>Classes and records</h2>
      <ul className="small">
        {user.taughtClasses.map((c) => <li key={c.id}>Teaches <strong>{c.name}</strong> ({c._count.enrollments} learners)</li>)}
        {user.enrollments.map((e) => <li key={e.id}>Learner in <strong>{e.classroom.name}</strong> ({e.status.toLowerCase()})</li>)}
        {!user.taughtClasses.length && !user.enrollments.length ? <li className="muted">Not in any class.</li> : null}
        <li>{user._count.activityProgress} activity records · {user._count.challengeAttempts} challenge attempts · {user._count.quizAttempts} quiz attempts · {user._count.practicalSubmissions} practical submissions · {user._count.sessions} active sign-ins</li>
      </ul>
      {user.role === "TEACHER" ? <><h3 style={{fontSize:16}}>Move their classes</h3><p className="small muted">{user.taughtClasses.length ? "Needed before a teacher can be deleted or given another role. Learners and their work stay in the classes." : "They have no classes now."}</p><TransferClassesForm action={transferClasses.bind(null, user.id)} teachers={teachers.map((t) => ({ id: t.id, name: t.displayName }))} disabled={!user.taughtClasses.length} /></> : null}
    </section>

    <section className="section card"><h2 style={{fontSize:22}}>Privacy</h2>
      <p className="small muted">Download everything STEMBuild stores about this person (for a data request), or delete the account and their personal records permanently.</p>
      <a className="btn" href={`/dashboard/admin/users/${user.id}/export`} download>Download their data (JSON)</a>
      {self ? null : <div style={{marginTop:16}}><DeleteUserForm action={deleteUser.bind(null, user.id)} name={user.displayName} /></div>}
    </section>

    <section className="section"><h2 style={{fontSize:22}}>History</h2>
      {history.length ? <ul className="audit-list">{history.map((h) => <li key={h.id}><span className="small muted">{formatDate(h.createdAt)}</span> {h.actor?.displayName ?? "A deleted account"} {AUDIT_LABEL[h.action] ?? h.action}{h.details && typeof h.details === "object" && Object.keys(h.details).length ? <span className="small muted"> · {Object.entries(h.details as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`).join(", ")}</span> : null}</li>)}</ul> : <p className="muted small">No administrator changes recorded yet.</p>}
    </section>
  </>;
}
