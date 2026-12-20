import Link from "next/link";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { requirePlatformAdmin } from "@/lib/admin-scope";
import { approveSchoolRequest, declineSchoolRequest } from "@/lib/school-request-actions";
import { sweepDecidedRequests } from "@/lib/school-request-status";
import { KEEP_DECIDED_DAYS, LANGUAGE_NAMES, SCHOOL_TYPES, countryName, possibleDuplicates, whatsappLink } from "@/lib/school-requests";
import { SchoolRequestDecision } from "@/components/school-request-decision";

export default async function SchoolRequests() {
  await requirePlatformAdmin();
  await sweepDecidedRequests();
  const [waiting, decided, schools, accounts] = await Promise.all([
    db.schoolRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } }),
    db.schoolRequest.findMany({ where: { status: { not: "PENDING" } }, orderBy: { decidedAt: "desc" }, take: 30, include: { school: { select: { name: true } } } }),
    db.school.findMany({ where: { isDemo: false }, select: { id: true, name: true, country: true, town: true } }),
    db.schoolRequest.findMany({ where: { status: "PENDING" }, select: { email: true } }).then((r) => db.user.findMany({ where: { email: { in: r.map((x) => x.email) } }, select: { email: true } })),
  ]);
  const taken = new Set(accounts.map((a) => a.email));
  const L = LANGUAGE_NAMES as Record<string, string>, T = SCHOOL_TYPES as Record<string, string>;
  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow"><Link className="text-link" href="/dashboard/admin/schools">Schools</Link></div><h1 style={{ fontSize: 38 }}>School requests</h1>
      <div className="muted">Schools that registered on the <Link className="text-link" href="/register-school">Register your school</Link> page. Nothing is created until you approve. The site cannot send email: tell the person yourself, by phone or WhatsApp.</div></div></div>
    <section className="section" aria-labelledby="sr-waiting">
      <h2 id="sr-waiting" style={{ fontSize: 22 }}>Waiting ({waiting.length})</h2>
      {waiting.length === 0 ? <p className="muted">No school is waiting.</p> : null}
      <div className="grid" style={{ gap: 16 }}>
        {waiting.map((r) => {
          const matches = possibleDuplicates(r, schools), wa = whatsappLink(r.phone);
          return <article className="card" key={r.id} data-testid="school-request">
            <h3 style={{ marginTop: 0 }}>{r.schoolName}</h3>
            <p className="small muted" style={{ marginTop: -6 }}>Sent {formatDate(r.createdAt)}</p>
            <dl className="grid grid-2 small" style={{ gap: "4px 16px", margin: "8px 0 14px" }}>
              <div><dt className="muted">Place</dt><dd style={{ margin: 0 }}>{r.town}, {countryName(r.country)}</dd></div>
              <div><dt className="muted">Type, learners</dt><dd style={{ margin: 0 }}>{T[r.schoolType] ?? r.schoolType}, about {r.learnerEstimate}</dd></div>
              <div><dt className="muted">Language, time zone</dt><dd style={{ margin: 0 }}>{L[r.language] ?? r.language}, {r.timeZone.replace(/_/g, " ")}</dd></div>
              <div><dt className="muted">Person</dt><dd style={{ margin: 0 }}>{r.contactName}, {r.contactRole}</dd></div>
              <div><dt className="muted">Email</dt><dd style={{ margin: 0 }}>{r.email}</dd></div>
              <div><dt className="muted">Phone</dt><dd style={{ margin: 0 }}>{r.phone}{wa ? <> · <a className="text-link" href={wa} target="_blank" rel="noreferrer">WhatsApp</a></> : null}</dd></div>
            </dl>
            {matches.length ? <div className="notice" role="note" style={{ marginBottom: 12 }}><strong>Possibly already on STEMBuild:</strong> {matches.map((m) => `${m.name}${m.town ? ` (${m.town})` : ""}`).join("; ")}. If it is the same school, approve the person as its administrator below.</div> : null}
            {taken.has(r.email) ? <div className="error" role="note" style={{ marginBottom: 12 }}>{r.email} already has an account. Approving will not work: turn the request down, or give that account the administrator role from the Users page.</div> : null}
            <SchoolRequestDecision id={r.id} approve={approveSchoolRequest.bind(null, r.id)} decline={declineSchoolRequest.bind(null, r.id)} matches={matches.map((m) => ({ id: m.id, name: m.name }))} />
          </article>;
        })}
      </div>
    </section>
    <section className="section" aria-labelledby="sr-decided">
      <h2 id="sr-decided" style={{ fontSize: 22 }}>Decided</h2>
      <p className="small muted">Kept for {KEEP_DECIDED_DAYS} days after the decision, then deleted. The activity log keeps a line for each decision.</p>
      <div className="table-wrap"><table><thead><tr><th>School</th><th>Person</th><th>Decision</th><th>Date</th></tr></thead><tbody>
        {decided.map((r) => <tr key={r.id}><td>{r.school?.name ?? r.schoolName}</td><td>{r.contactName}</td><td>{r.status === "APPROVED" ? "Approved" : `Turned down: ${r.decisionNote ?? ""}`}</td><td>{formatDate(r.decidedAt)}</td></tr>)}
        {decided.length === 0 ? <tr><td colSpan={4} className="muted">None yet.</td></tr> : null}
      </tbody></table></div>
    </section>
  </>;
}
