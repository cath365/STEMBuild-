import { notFound } from "next/navigation";
import { getTeacherLearningAnalytics } from "@/lib/analytics";
import { db } from "@/lib/db";
import { formatDate, percentRatio } from "@/lib/format";
import { requireRole } from "@/lib/session";
import { addStudentToClass, assignLesson, assignProject } from "@/lib/teacher-actions";
import { addPupils, createStudentResetLink, newPupilPassword, regenerateJoinCode, setJoinOpen } from "@/lib/account-actions";
import { AddPupilsForm, PupilPasswordButton } from "@/components/pupil-accounts";
import { LinkMaker } from "@/components/account-forms";
import { ActivityAssignForm } from "@/components/activity-assign-form";
import { ACTIVITIES, KIND_LABEL } from "@/lib/activities";
import { assignActivity, setActivityAssignmentStatus } from "@/lib/activity-actions";
import { classActivityProgress } from "@/lib/activity-progress";
import { headers } from "next/headers";
import { buildProjects } from "@/lib/build-catalog";

export default async function ClassDetail({ params }: { params: Promise<{ classId: string }> }) {
  const teacher = await requireRole("TEACHER");
  const { classId } = await params;
  const classroom = await db.classroom.findUnique({ where: { id: classId }, include: { enrollments: { where: { status: "ACTIVE" }, include: { student: true } }, projects: { include: { project: true } }, lessons: { include: { lesson: { include: { module: true } } }, orderBy: { createdAt: "desc" } } } });
  if (!classroom || classroom.teacherId !== teacher.id) notFound();
  const [lessons, analytics, projects, activityProgress] = await Promise.all([
    db.lesson.findMany({ where: { status: "PUBLISHED", module: { course: { status: "PUBLISHED" } } }, include: { module: true }, orderBy: [{ module: { order: "asc" } }, { order: "asc" }] }),
    getTeacherLearningAnalytics(teacher.id, classId),
    db.project.findMany({ where: { status: "PUBLISHED", course: { status: "PUBLISHED" }, hardware: { some: { hardwarePlatform: { active: true } } } }, orderBy: { title: "asc" } }),
    classActivityProgress(classId),
  ]);
  // Activities an administrator has hidden, for this school or everywhere, are not offered.
  const hidden = await db.hiddenActivity.findMany({ where: { OR: [{ schoolId: null }, ...(classroom.schoolId ? [{ schoolId: classroom.schoolId }] : [])] } });
  const activityOptions = ACTIVITIES.filter((a) => !hidden.some((h) => h.kind === a.kind && h.ref === a.ref)).map((a) => ({ value: `${a.kind}|${a.ref}`, label: a.title, group: a.group, done: a.done }));
  const now = new Date();
  // Virtual builds by anyone in the class, assigned or not: who started each project and who saw it work.
  const builds = await db.activityProgress.findMany({ where: { kind: "VIRTUAL_BUILD", studentId: { in: classroom.enrollments.map((e) => e.studentId) } }, select: { ref: true, completedAt: true } });
  const buildRows = buildProjects.map((p) => ({ p, started: builds.filter((b) => b.ref === p.slug).length, working: builds.filter((b) => b.ref === p.slug && b.completedAt).length })).filter((r) => r.started);
  if (!analytics) notFound();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")}://${host}`;

  return <><div className="topbar"><div className="page-title"><div className="eyebrow">Class</div><h1 style={{fontSize:38}}>{classroom.name}</h1><div className="muted">{classroom.enrollments.length} learner{classroom.enrollments.length === 1 ? "" : "s"}</div></div></div>
  <section className="card join-card" aria-labelledby="join-title">
    <div>
      <h2 id="join-title" style={{fontSize:22}}>Let learners join</h2>
      <p className="small muted">Learners open the link (or go to <strong>{origin}/join</strong>) and enter the code to create their own account in this class.</p>
      <div className="join-code" aria-label="Class code">{classroom.joinCode}</div>
      <code className="join-link">{origin}/join?code={classroom.joinCode}</code>
    </div>
    <div className="join-actions">
      <span className={classroom.joinOpen ? "badge badge-green" : "badge badge-yellow"}>{classroom.joinOpen ? "Open for new learners" : "Closed to new learners"}</span>
      <form action={setJoinOpen.bind(null, classroom.id, !classroom.joinOpen)}><button className="btn">{classroom.joinOpen ? "Close joining" : "Reopen joining"}</button></form>
      <form action={regenerateJoinCode.bind(null, classroom.id)}><button className="btn">New code</button></form>
      <p className="small muted">A new code stops the old one working. Learners already in the class are not affected.</p>
    </div>
  </section>
  <div className="grid grid-2" style={{marginTop:16}}><div className="card"><h2 style={{fontSize:24}}>Add existing student</h2><form action={addStudentToClass.bind(null, classroom.id)} className="form" style={{marginTop:12}}><div className="field"><label htmlFor="student-email">Student email</label><input id="student-email" className="input" type="email" name="email" required/></div><button className="btn">Add student</button></form></div><div className="card"><h2 style={{fontSize:24}}>Assign lesson</h2><form action={assignLesson.bind(null, classroom.id)} className="form" style={{marginTop:12}}><div className="field"><label htmlFor="assigned-lesson">Lesson</label><select id="assigned-lesson" className="select" name="lessonId">{lessons.map((l) => <option key={l.id} value={l.id}>{l.module.title} — {l.title}</option>)}</select></div><div className="field"><label htmlFor="lesson-due">Due date (optional, Zambia time)</label><input id="lesson-due" className="input" type="date" name="dueAt"/></div><button className="btn btn-primary">Assign lesson</button></form></div></div>
  <section className="section card" aria-labelledby="pupils-title" data-testid="pupil-accounts">
    <h2 id="pupils-title" style={{fontSize:24}}>Add pupils without email</h2>
    <p className="small muted">For younger pupils: paste the class list and STEMBuild makes each pupil a username and password, ready to print on login cards. No email address is needed or collected.</p>
    <AddPupilsForm action={addPupils.bind(null, classroom.id)} className={classroom.name} />
  </section>
  <section className="section card" aria-labelledby="activities-title">
    <h2 id="activities-title" style={{fontSize:24}}>Assign work</h2>
    <p className="small muted">Assign any STEMBuild component lesson, roadmap stage, Maker Studio challenge or robot build. It appears on each learner&apos;s dashboard with a link straight to it.</p>
    <ActivityAssignForm action={assignActivity.bind(null, classroom.id)} options={activityOptions} />
  </section>
  <section className="section" aria-labelledby="progress-title">
    <h2 id="progress-title">Class progress</h2>
    {activityProgress.assignments.length === 0 ? <p className="muted">Nothing assigned yet. Use “Assign work” above, and each learner&apos;s progress will appear here.</p> : <>
      <p className="small muted">✓ done · ◐ started · ○ not started. Progress is recorded while learners work signed in to STEMBuild. Hover a cell for details.</p>
      <div className="table-wrap activity-grid" style={{marginTop:12}}><table>
        <thead><tr><th scope="col">Learner</th>{activityProgress.assignments.map((a) => <th key={a.id} scope="col" className={a.status === "CLOSED" ? "closed" : undefined}>
          <a href={a.activity.href} target="_blank" rel="noreferrer">{a.activity.title}</a>
          <small>{KIND_LABEL[a.kind]}{a.dueAt ? ` · due ${formatDate(a.dueAt)}` : ""}{a.status === "CLOSED" ? " · closed" : ""}</small>
        </th>)}<th scope="col">Done</th></tr></thead>
        <tbody>
          {activityProgress.rows.map((row) => <tr key={row.student.id}><th scope="row">{row.student.displayName}</th>
            {row.cells.map((cell, i) => { const a = activityProgress.assignments[i]; const late = cell.state !== "done" && a.status === "ACTIVE" && a.dueAt !== null && a.dueAt < now;
              return <td key={a.id} className={`activity-cell ${cell.state}${late ? " late" : ""}`} title={`${cell.detail}${cell.completedAt ? ` on ${formatDate(cell.completedAt)}` : ""}${late ? " · overdue" : ""}`}>
                <span aria-hidden="true">{cell.state === "done" ? "✓" : cell.state === "started" ? "◐" : "○"}</span><span className="sr-only">{cell.state === "done" ? "Done" : cell.state === "started" ? "Started" : "Not started"}</span> <small>{cell.detail}</small>{late ? <small className="late-flag">overdue</small> : null}
              </td>; })}
            <td><strong>{row.done}/{row.total}</strong></td></tr>)}
          {activityProgress.rows.length === 0 ? <tr><td colSpan={activityProgress.assignments.length + 2} className="muted">No learners yet. Share the class code above, or add pupils without email.</td></tr> : null}
        </tbody>
        {activityProgress.rows.length ? <tfoot><tr><th scope="row">Class</th>{activityProgress.assignments.map((a, i) => { const done = activityProgress.rows.filter((r) => r.cells[i].state === "done").length; return <td key={a.id}><strong>{done}/{activityProgress.rows.length}</strong> <small>done</small></td>; })}<td /></tr></tfoot> : null}
      </table></div>
      <div className="activity-manage">{activityProgress.assignments.map((a) => <form key={a.id} action={setActivityAssignmentStatus.bind(null, classroom.id, a.id, a.status === "ACTIVE" ? "CLOSED" : "ACTIVE")} className="inline">
        <span className="small">{a.activity.title}{a.note ? <span className="muted"> · “{a.note}”</span> : null}</span>
        <button className="btn btn-small">{a.status === "ACTIVE" ? "Close" : "Reopen"}</button>
      </form>)}</div>
      <p className="small muted">Closing removes an activity from learners&apos; dashboards but keeps everyone&apos;s progress.</p>
    </>}
  </section>
  <section className="section" aria-labelledby="vbuilds-title">
    <h2 id="vbuilds-title">Virtual builds</h2>
    <p className="small muted">Projects learners in this class have built on the virtual bench (Projects → a project → “Build it on the virtual bench”), assigned or not. A build counts as working only when the simulation showed every test case working with the learner&apos;s own wiring and code. To set one as work, use “Assign work” → Virtual builds.</p>
    {buildRows.length ? <div className="table-wrap" style={{ marginTop: 12 }}><table>
      <thead><tr><th scope="col">Project</th><th scope="col">Level</th><th scope="col">Started</th><th scope="col">Built and seen working</th></tr></thead>
      <tbody>{buildRows.map((r) => <tr key={r.p.slug}><th scope="row"><a href={`/build/${r.p.slug}`} target="_blank" rel="noreferrer">{r.p.title}</a></th><td>{r.p.level}</td><td>{r.started}/{classroom.enrollments.length}</td><td><strong>{r.working}</strong>/{classroom.enrollments.length}</td></tr>)}</tbody>
    </table></div> : <p className="muted">No virtual builds yet.</p>}
  </section>  <section className="section card"><h2>Assign project</h2><form action={assignProject.bind(null, classroom.id)} className="form"><div className="field"><label htmlFor="projectId">Project</label><select id="projectId" name="projectId" className="select" required>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div><div className="field"><label htmlFor="projectDue">Due date (optional, Zambia time)</label><input id="projectDue" className="input" type="date" name="dueAt"/></div><button className="btn btn-primary" disabled={!projects.length}>Assign project</button></form><h3 style={{marginTop:20}}>Assigned projects</h3>{classroom.projects.map((a) => <p key={a.id}>{a.project.title} · {a.status} · Due {formatDate(a.dueAt)}</p>)}</section>
  <section className="section"><h2>Learning engineering snapshot</h2><p className="muted">Only events generated inside this class are included.</p><div className="table-wrap" style={{marginTop:14}}><table><thead><tr><th>Learner</th><th>Practical mastery</th><th>Hints</th><th>Debug attempts</th><th>Failed/revision</th><th>Trend</th><th>Attention</th></tr></thead><tbody>{analytics.learnerRows.map((row) => <tr key={row.id}><td><strong>{row.displayName}</strong></td><td>{percentRatio(row.practicalMastery)}</td><td>{row.hints}</td><td>{row.troubleshooting}</td><td>{row.failedOutcomes}</td><td>{row.trend.label}</td><td>{row.needsAttention ? <span className="badge badge-yellow">Review evidence</span> : <span className="badge badge-green">No flag</span>}</td></tr>)}</tbody></table></div></section>
  <section><h2>Learners</h2><div className="table-wrap" style={{marginTop:14}}><table><thead><tr><th>Name</th><th>Sign-in</th><th>Status</th><th>Forgotten password</th></tr></thead><tbody>{classroom.enrollments.map((e) => <tr key={e.id}><td>{e.student.displayName}</td><td>{e.student.username ? <>Username <code>{e.student.username}</code></> : e.student.email}</td><td>{e.status}</td><td>{e.student.username ? <PupilPasswordButton action={newPupilPassword.bind(null, classroom.id, e.studentId)} className={classroom.name} /> : <LinkMaker action={createStudentResetLink.bind(null, classroom.id, e.studentId)} label="Create reset link" />}</td></tr>)}{classroom.enrollments.length === 0 ? <tr><td colSpan={4} className="muted">No learners yet. Share the class code above, or add pupils without email.</td></tr> : null}</tbody></table></div></section><section className="section"><h2>Assigned lessons</h2><div className="table-wrap" style={{marginTop:14}}><table><thead><tr><th>Module</th><th>Lesson</th><th>Due</th><th>Status</th></tr></thead><tbody>{classroom.lessons.map((a) => <tr key={a.id}><td>{a.lesson.module.title}</td><td>{a.lesson.title}</td><td>{formatDate(a.dueAt)}</td><td>{a.status}</td></tr>)}</tbody></table></div></section></>;
}
