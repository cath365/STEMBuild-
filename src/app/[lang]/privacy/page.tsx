import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { PublicFooter } from "@/components/public-footer";

export const metadata: Metadata = {
  title: "Privacy and safety",
  description: "What STEMBuild keeps about learners and teachers, how the AI helpers are used, and how to download or delete your data.",
};

const S = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) =>
  <section className="card section" aria-labelledby={id}><h2 id={id} style={{ fontSize: 22 }}>{title}</h2>{children}</section>;

export default function PrivacyPage() {
  return <div>
    <PublicHeader />
    <main className="container section" style={{ maxWidth: 860 }}>
      <div className="eyebrow">For schools, parents and learners</div>
      <h1>Privacy and safety</h1>
      <p className="lead">STEMBuild is a learning tool for schools. We keep as little about learners as we can, we never sell it, and we show no adverts.</p>
      <p className="small muted">Last updated 20 December 2026.</p>

      <S id="p-what" title="What we keep">
        <ul>
          <li><strong>Account:</strong> name, role (learner, teacher, administrator), school and class. Pupils whose teacher made their account have a username instead of an email address: we do not collect a pupil&apos;s email.</li>
          <li><strong>Password:</strong> stored only in scrambled (hashed) form. Nobody at STEMBuild or the school can read it.</li>
          <li><strong>Learning records:</strong> lessons opened and finished, quiz answers, challenge checks, robot and circuit builds, and work handed in, so teachers can see progress and mark it.</li>
          <li><strong>Articles:</strong> for people who are signed in, which Tech Intelligence articles they bookmarked and when they last read each one. No other user sees this list in STEMBuild, and you can clear your reading history on the Saved articles page.</li>
          <li><strong>Photos or files a learner uploads as evidence</strong> of practical work, which only their teacher and school administrators can see.</li>
          <li><strong>A record of administrative actions</strong> (for example who created or deleted an account), for safeguarding. It keeps names, not learning content.</li>
        </ul>
        <p><strong>When a school registers:</strong> the school&apos;s name, town, country, language, time zone, type and rough number of learners, and the name, role, email and phone or WhatsApp number of the person registering it. We use the phone number to tell them when the school is approved, because STEMBuild does not send email yet. A request that is approved or turned down is deleted 90 days after the decision; the activity log keeps only the school name and the decision.</p>
        <p>3D Workshop projects and Maker Studio drafts are kept <strong>in the browser on your computer</strong> until you save them to your account.</p>
      </S>

      <S id="p-not" title="What we do not do">
        <ul>
          <li>No adverts, no selling or sharing data for marketing, and no tracking across other websites.</li>
          <li>No public profiles, chat between learners, or messages from strangers. Learners only see their own work; teachers see their own classes.</li>
          <li>We only use one cookie: it keeps you signed in. Settings (such as light graphics) stay in your browser.</li>
        </ul>
      </S>

      <S id="p-ai" title="The AI helpers">
        <p>Three features use an AI model: the <strong>AI Lab Coach</strong> (suggests next learning steps), <strong>Describe a part</strong> in the 3D Workshop (turns a description into a design), and <strong>Ask AI about this article</strong> in Tech Intelligence (sends the article and the question you chose, nothing about you).</p>
        <ul>
          <li>The Lab Coach sends the learner&apos;s learning evidence (which lessons and checks were done, and the result they report) <strong>without their name, username or email</strong>.</li>
          <li>Describe a part sends only the words typed into the box. <strong>Do not type names or personal details</strong> into it.</li>
          <li>Requests go through Vercel&apos;s AI Gateway to the model&apos;s provider, which processes them under its own terms.</li>
          <li>AI suggestions can be wrong. They are checked by STEMBuild&apos;s rules before use, and a learner&apos;s own report is never counted as proof that practical work passed. Teachers make the assessment decisions.</li>
        </ul>
      </S>

      <S id="p-where" title="Where it is kept, and for how long">
        <p>STEMBuild runs on Vercel. Accounts and learning records are kept in a PostgreSQL database, and uploaded evidence in Vercel&apos;s file storage, both run by our hosting providers. Connections are encrypted (HTTPS).</p>
        <p>We keep an account until it is deleted. A school administrator can disable or delete accounts at any time, for example when a pupil leaves.</p>
      </S>

      <S id="p-rights" title="Seeing, downloading and deleting data">
        <ul>
          <li><strong>Learners and teachers:</strong> signed in, open <Link className="text-link" href="/dashboard/account">My account</Link> to download everything we keep about you. Learners can delete their own account there.</li>
          <li><strong>Parents and guardians:</strong> ask your child&apos;s school. The school&apos;s STEMBuild administrator can download a copy of your child&apos;s data, correct it, or delete the account.</li>
          <li><strong>Schools:</strong> administrators can export, disable or delete any account in their school from the Users page. Every such action is recorded in the activity log.</li>
        </ul>
      </S>

      <S id="p-safety" title="Safety for younger learners">
        <ul>
          <li>Teachers can make pupil accounts from a class list, with no email address, and print login cards. Pupils cannot change who sees their work.</li>
          <li>Classes have a join code that the teacher can change or close at any time.</li>
          <li>Simulations are virtual. A virtual test passing does not prove that real wiring is safe. Practical work with real electricity, batteries, motors or tools must be supervised by a teacher.</li>
        </ul>
      </S>

      <S id="p-contact" title="Questions or concerns">
        <p>Speak to your teacher or your school&apos;s STEMBuild administrator first. Your school&apos;s administrator is responsible for the school&apos;s accounts and can act straight away: disable an account, change its password, or download or delete its data.</p>
      </S>
    </main>
    <PublicFooter />
  </div>;
}
