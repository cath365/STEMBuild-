import Link from "next/link";
import { StatCard } from "@/components/stat-card";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { AUDIT_LABEL, requireAdmin, userWhere } from "@/lib/admin-scope";
import { findActivity, KIND_LABEL } from "@/lib/activities";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Evaluated per request (the dashboard is force-dynamic), so "now" is the request time.
function weekAgo() { return new Date(Date.now() - WEEK_MS); }

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ only?: string }> }) {
  const scope = await requireAdmin();
  const { only } = await searchParams;
  const users = userWhere(scope);
  const classWhere = scope.platform ? {} : { schoolId: scope.schoolId };
  const since = weekAgo();
  const [byRole, pending, classes, publishedCourses, activeLearners, assignments, completions, recent, schools, requests] = await Promise.all([
    db.user.groupBy({ by: ["role"], where: { ...users, isActive: true }, _count: true }),
    db.user.count({ where: { ...users, passwordHash: { startsWith: "unset$" } } }),
    db.classroom.count({ where: classWhere }),
    db.course.count({ where: { status: "PUBLISHED" } }),
    db.user.count({ where: { ...users, role: "STUDENT", OR: [{ activityProgress: { some: { OR: [{ startedAt: { gte: since } }, { completedAt: { gte: since } }] } } }, { challengeAttempts: { some: { createdAt: { gte: since } } } }, { sessions: { some: { createdAt: { gte: since } } } }] } }),
    db.activityAssignment.count({ where: { status: "ACTIVE", classroom: classWhere } }),
    db.activityProgress.groupBy({ by: ["kind", "ref"], where: { completedAt: { not: null }, student: users }, _count: true, orderBy: { _count: { ref: "desc" } }, take: 8 }),
    db.auditLog.findMany({ where: scope.platform ? {} : { schoolId: scope.schoolId }, orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { displayName: true } } } }),
    scope.platform ? db.school.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { users: true, classrooms: true } } } }) : Promise.resolve([]),
    scope.platform ? db.schoolRequest.count({ where: { status: "PENDING" } }) : Promise.resolve(0),
  ]);
  const count = (role: string) => byRole.find((r) => r.role === role)?._count ?? 0;
  const students = count("STUDENT");

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">{scope.platform ? "Whole-site administrator" : "School administrator"}</div><h1 style={{fontSize:38}}>STEMBuild administration</h1><div className="muted">{scope.platform ? "Everything on the site: people, schools, curriculum and hardware." : "Your school's people, classes and activity."}</div></div></div>
    {requests ? <div className="notice" role="status" style={{marginBottom:16}} data-testid="school-requests-waiting"><strong>{requests === 1 ? "1 school is" : `${requests} schools are`} waiting for approval.</strong> <Link className="text-link" href="/dashboard/admin/schools/requests">Open school requests</Link></div> : null}
    {only === "platform" ? <div className="notice" role="status">That page edits shared curriculum, hardware or assessment content, which only a whole-site administrator can change.</div> : null}
    {scope.platform && publishedCourses === 0 ? <div className="notice" role="status" style={{marginBottom:16}}><strong>No published curriculum yet.</strong> Teachers&apos; “Assign lesson” and “Assign project” lists stay empty until a course is published. Teachers can still assign component lessons, roadmap stages, Maker Studio challenges and robot builds. <Link className="text-link" href="/dashboard/admin/curriculum">Open Curriculum</Link></div> : null}

    <div className="grid grid-4">
      <StatCard label="Students" value={students} detail={`${activeLearners} active in the last 7 days`} />
      <StatCard label="Teachers" value={count("TEACHER")} />
      <StatCard label="Classes" value={classes} detail={`${assignments} active assignments`} />
      <StatCard label="Waiting to set a password" value={pending} detail={pending ? "Imported or invited, not signed in yet" : undefined} />
    </div>

    <div className="grid grid-2" style={{marginTop:16}}>
      <section className="card"><h2 style={{fontSize:22}}>Most completed activities</h2>
        {completions.length ? <ol className="small">{completions.map((c) => { const a = findActivity(c.kind, c.ref); return <li key={`${c.kind}:${c.ref}`}>{a ? <Link className="text-link" href={a.href}>{a.title}</Link> : c.ref} <span className="muted">· {KIND_LABEL[c.kind]} · {c._count} learner{c._count === 1 ? "" : "s"}</span></li>; })}</ol> : <p className="small muted">Completions appear here once learners finish lessons and robot builds.</p>}
      </section>
      <section className="card"><h2 style={{fontSize:22}}>Recent account activity</h2>
        {recent.length ? <ul className="audit-list small">{recent.map((r) => <li key={r.id}><span className="muted">{formatDate(r.createdAt)}</span> {r.actor?.displayName ?? (r.action === "school.request" ? "Someone registering a school" : "A deleted account")} {AUDIT_LABEL[r.action] ?? r.action}{r.targetLabel ? `: ${r.targetLabel}` : ""}</li>)}</ul> : <p className="small muted">Nothing recorded yet.</p>}
        <Link className="btn" href="/dashboard/admin/activity">Full activity log</Link>
      </section>
    </div>

    {scope.platform ? <section className="section"><h2 style={{fontSize:22}}>Schools</h2><div className="table-wrap"><table><thead><tr><th>School</th><th>People</th><th>Classes</th></tr></thead><tbody>
      {schools.map((s) => <tr key={s.id}><td><Link className="text-link" href={`/dashboard/admin/users?school=${s.id}`}>{s.name}</Link>{s.isDemo ? <span className="badge" style={{marginLeft:6}}>DEMO</span> : null}</td><td>{s._count.users}</td><td>{s._count.classrooms}</td></tr>)}
      {schools.length === 0 ? <tr><td colSpan={3} className="muted">No schools yet. <Link className="text-link" href="/dashboard/admin/schools">Add one</Link>.</td></tr> : null}
    </tbody></table></div><p className="small muted">To give a school its own administrator, create or edit an account with the Administrator role and that school.</p></section> : null}
  </>;
}
