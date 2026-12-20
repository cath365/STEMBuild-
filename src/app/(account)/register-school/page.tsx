import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader } from "@/components/public-header";
import { SchoolRequestForm } from "@/components/school-request-form";
import { registerSchool } from "@/lib/school-request-actions";
import { LANGUAGE_NAMES, SCHOOL_TYPES, countryOptions, timeZones } from "@/lib/school-requests";

export const metadata: Metadata = { title: "Register your school", description: "Ask for your school to join STEMBuild. Each request is checked before the school's account opens." };

export default async function RegisterSchoolPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return <div className="auth-page"><PublicHeader /><main className="container auth-layout">
    <section className="auth-intro">
      <div className="eyebrow">For schools</div>
      <h1>Register your school.</h1>
      <p className="lead">STEMBuild is free for schools. Send a short request; we check each one before the school&apos;s account opens, because the school will hold learners&apos; work.</p>
      <ol className="small" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
        <li>You send this form.</li>
        <li>We check the request, usually within 2 working days, and contact you on the phone number you give.</li>
        <li>You sign in as the school&apos;s administrator and invite your teachers.</li>
        <li>Teachers make classes; learners join with a class code or a printed login card.</li>
      </ol>
      <p className="small muted">Already registered? <Link className="text-link" href="/login">Sign in</Link>. A teacher at a school that is already on STEMBuild should ask the school&apos;s administrator for an invitation instead.</p>
    </section>
    <section className="card login-card">
      {sent ? <div data-testid="school-request-sent">
        <h2>Thank you</h2>
        <p>Your request is waiting for approval. We usually reply within 2 working days, on the phone number you gave.</p>
        <p className="muted">You can sign in with your email and password at any time to see where it stands.</p>
        <Link className="btn btn-primary" href="/login">Go to sign in</Link>
      </div> : <>
        <h2>School details</h2>
        <SchoolRequestForm action={registerSchool} countries={countryOptions()} timeZones={timeZones()} types={Object.entries(SCHOOL_TYPES)} languages={Object.entries(LANGUAGE_NAMES)} />
      </>}
    </section>
  </main></div>;
}
