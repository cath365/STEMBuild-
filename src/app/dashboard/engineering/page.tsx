import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { formatDate } from "@/lib/format";
import { reviewableByTeacher } from "@/lib/engineering-access";
import { KINDS, isKind } from "@/lib/engineering-kinds";
import type { VersionSummary } from "@/lib/workshop/account-save";

export const metadata: Metadata = { title: "My engineering projects" };

/** Where each lab opens an account project. Maker Studio keeps its own table and links (?project=). */
const OPEN: Record<string, (id: string) => string> = {
  workshop: (id) => `/workshop?open=${encodeURIComponent(id)}`,
  pcb: (id) => `/pcb-studio?open=${encodeURIComponent(id)}`,
  studio: (id) => `/studio?project=${encodeURIComponent(id)}`,
};
const contents = (s: VersionSummary | null) => (s ? s.counts.slice(0, 2).map(([label, n]) => `${n} ${label}`).join(", ") : "—");

type Row = { id: string; kind: string; label: string; name: string; contents: string; createdAt: Date; updatedAt: Date; revision: number };

export default async function EngineeringProjects() {
  const user = await requireUser();
  // Only this user's own projects: every lab saved in the shared table, plus Maker Studio's.
  const [shared, studio] = await Promise.all([
    db.engineeringProject.findMany({
      where: { ownerId: user.id }, orderBy: { updatedAt: "desc" }, take: 300,
      select: { id: true, kind: true, name: true, revision: true, createdAt: true, updatedAt: true, doc: true },
    }),
    db.studioProject.findMany({
      where: { ownerId: user.id }, orderBy: { updatedAt: "desc" }, take: 100,
      select: { id: true, name: true, revision: true, createdAt: true, updatedAt: true },
    }),
  ]);
  const rows: Row[] = [
    ...shared.map((r) => ({ id: r.id, kind: r.kind, label: isKind(r.kind) ? KINDS[r.kind].label : r.kind, name: r.name, contents: contents(isKind(r.kind) ? KINDS[r.kind].summarize(r.doc) : null), createdAt: r.createdAt, updatedAt: r.updatedAt, revision: r.revision })),
    ...studio.map((r) => ({ id: r.id, kind: "studio", label: "Maker Studio", name: r.name, contents: "Circuit, code and simulation", createdAt: r.createdAt, updatedAt: r.updatedAt, revision: r.revision })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  // Teachers also see their students' Workshop projects (read-only), by the one shared rule.
  const students = user.role === "TEACHER" ? await db.engineeringProject.findMany({
    where: { kind: "workshop", ...reviewableByTeacher(user.id) },
    orderBy: { updatedAt: "desc" },
    take: 300,
    select: {
      id: true, name: true, updatedAt: true, doc: true,
      owner: { select: { displayName: true, enrollments: { where: { status: "ACTIVE", classroom: { teacherId: user.id } }, select: { classroom: { select: { name: true } } } } } },
    },
  }) : null;

  return <>
    <div className="topbar"><div className="page-title">
      <div className="eyebrow">Engineering</div>
      <h1 style={{ fontSize: 38 }}>My engineering projects</h1>
      <div className="muted">Designs saved to your account from the 3D Workshop, PCB Studio and Maker Studio. Open one on any device and carry on where you stopped.</div>
    </div></div>

    {rows.length === 0 ? <div className="card" data-testid="engineering-empty">
      <h2>No projects saved yet</h2>
      <p className="muted">Open the 3D Workshop or PCB Studio, then choose ☁ → <strong>Save to my account</strong>. Maker Studio projects saved to your account appear here too. Later changes save automatically.</p>
      <div className="inline"><Link className="btn btn-primary" href="/workshop">Open the 3D Workshop</Link> <Link className="btn" href="/pcb-studio">Open PCB Studio</Link></div>
    </div> : <div className="table-wrap">
      <table data-testid="engineering-projects">
        <thead><tr><th>Project</th><th>Lab</th><th>Contents</th><th>Last saved</th><th>Revision</th><th><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{rows.map((r) => {
          const open = OPEN[r.kind];
          return <tr key={`${r.kind}:${r.id}`}>
            <td><strong>{r.name}</strong><div className="muted small">Started {formatDate(r.createdAt)}</div></td>
            <td>{r.label}</td>
            <td className="small">{r.contents}</td>
            <td>{formatDate(r.updatedAt)}</td>
            <td>{r.revision}</td>
            <td>{open ? <Link className="btn btn-small" href={open(r.id)}>Open</Link> : <span className="muted small">Not available yet</span>}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}

    {students ? <section className="stack" style={{ marginTop: 32 }} aria-labelledby="student-projects">
      <div><h2 id="student-projects">My students’ projects</h2>
        <p className="muted">3D Workshop projects saved by students in your classes. You can open them to look around; nothing you change is saved, and the student’s project is never altered.</p></div>
      {students.length === 0 ? <div className="card muted" data-testid="student-projects-empty">No student in your classes has saved a Workshop project to their account yet.</div> : <div className="table-wrap">
        <table data-testid="student-projects">
          <thead><tr><th>Student</th><th>Class</th><th>Project</th><th>Contents</th><th>Last saved</th><th><span className="sr-only">View</span></th></tr></thead>
          <tbody>{students.map((r) => <tr key={r.id}>
            <td>{r.owner.displayName}</td>
            <td className="small">{r.owner.enrollments.map((e) => e.classroom.name).join(", ")}</td>
            <td><strong>{r.name}</strong></td>
            <td className="small">{contents(KINDS.workshop.summarize(r.doc))}</td>
            <td>{formatDate(r.updatedAt)}</td>
            <td><Link className="btn btn-small" href={`/workshop?review=${encodeURIComponent(r.id)}`}>View</Link></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section> : null}
  </>;
}
