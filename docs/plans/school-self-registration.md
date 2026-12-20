# Plan: schools register themselves

> **Status: approved by the owner on 2026-12-20 (owner approves every school; phone number asked; any country) and built; not live until the owner approves the push.** The database change adds a table and columns; nothing existing is changed or removed.

## The problem

Today only the site owner can add a school: the owner creates the school record, makes an invitation link, and sends it by hand. That works for a 2–3 school pilot, not for many schools.

## What the school sees

1. On the home page, the Teachers page and the sign-in page: **"Register your school"** (/register-school).
2. A short form, one page:
   - School name, town or city, **country** (list, Zambia first), **language** of the school (English, French, Portuguese), **time zone** (filled in from the country and the browser; can be changed).
   - Type of school: primary, secondary, college/university, training centre, other. Roughly how many learners will use it.
   - The person registering: name, role at the school (head teacher, ICT teacher, …), email, **phone or WhatsApp number**, and a password.
   - Ticks: "I am authorised by this school to register it" and "I have read the Privacy page" (and the Terms of Use, once they are approved by the lawyer).
3. After sending: **"Thank you. Your request is waiting for approval. We usually reply within [2 working days]. You can sign in to see where it stands."**
4. If they sign in before approval, the sign-in page tells them the request is waiting (only when the password is right). No account exists yet, so they cannot do anything else.
5. On approval, the next sign-in takes them to their school's admin dashboard. They are the **school administrator**: they invite teachers, make classes and pupils, as already works today.
6. If turned down, sign-in shows a short reason (written by the owner) and how to get in touch.

## What the owner sees

- A new **"School requests"** page in the admin dashboard, with a count on the dashboard ("3 schools waiting").
- Each request shows every detail from the form, when it came in, and **possible duplicates** (a school with a similar name in the same town, or an email already in use).
- Buttons: **Approve**, **Turn down** (with a reason), or **Approve into an existing school** (when the school is already on STEMBuild, the person becomes an administrator of it instead).
- Every decision is recorded in the activity log.
- Because the site cannot send email yet, the owner tells the person by phone or WhatsApp that they are approved. The request page shows the number with a WhatsApp link.

## Why approval by the owner, not automatic

- The site holds children's data. A person who is not really from the school should not be able to make a "school" and invite pupils.
- Without email, the site cannot check that the email address belongs to the person.
- It keeps spam and fake schools out without extra services.
- Later, once email is connected and trust is built, approval could be made automatic for some cases (for example a school email domain). Not in this step.

## Database change (one migration, adds only)

**New table `SchoolRequest`**: the request is kept here, and **no school or account exists until it is approved**. That way a pending request cannot reach anything in the site, even by mistake.

| Field | Notes |
|---|---|
| schoolName, town, country (ISO code, e.g. ZM), language (en/fr/pt), timeZone (e.g. Africa/Lusaka), schoolType, learnerEstimate | from the form |
| contactName, contactRole, email, phone, passwordHash | the future school administrator; the password is stored only hashed, as for accounts |
| status: PENDING / APPROVED / DECLINED | |
| decidedById, decidedAt, decisionNote, schoolId (the school it became or joined) | filled in by the owner's decision |
| createdAt | (abuse limits use the existing rate limiter, which stores only a one-way hash of the network address, so no address is kept with the request) |

Decided requests (approved or turned down) are **deleted 90 days after the decision**; the activity log keeps the school name and decision. On approval the password hash moves to the new account. On a turn-down it stays until deletion, so that only the person (who knows the password) can read the reason at sign-in.

**Added to `School`** (all optional, so existing schools are unchanged): `country`, `town`, `language`, `timeZone`.

No change to `User`, classes, pupils or anything else.

## What country, language and time zone are used for (now and later)

- **Now:** stored with the school and shown on the owner's school list.
- **Later steps:** showing dates in the school's time zone, the school's language as the default for its people, number formats, curriculum links per country, inch/mm (item 6 of the plan).

## Protection against abuse

- At most **5 requests per hour from one network**, using the existing rate limiter.
- A hidden form field that people never fill in but simple bots do (a "honeypot").
- The same email cannot have two open requests, or be used if an account already has it.
- Optional later: Vercel BotID, if spam appears.

## Privacy page and Terms

- The Privacy page gets a short section: what the registration form keeps (including the phone number), why, and that turned-down requests are deleted after 90 days.
- The Terms tick box is added once the Terms are approved. Until then the form links only to the Privacy page.

## Acceptance tests

1. A visitor registers a school → the owner sees it under School requests; signing in shows only the waiting page; no school or account exists yet.
2. Owner approves → the school and its administrator account exist; the person signs in and reaches their school's admin dashboard; they can invite a teacher; they cannot see any other school.
3. Owner turns it down with a reason → signing in shows the reason; no school or account exists.
4. Approve into an existing school → the person becomes an administrator of that school; no duplicate school.
5. The 6th request from one network within an hour is refused with a plain message; a request with the hidden field filled is silently dropped.
6. Existing schools and accounts work exactly as before (the migration only adds).
7. Phone layout: the form fits a 390 px wide screen; works on a slow connection (one page, no large files).

## Size of the work

Built in one session: one migration, the public form page, the waiting message at sign-in, the owner's requests page, privacy text, tests. **In English only for now**, like the other sign-in pages (/login, /join); they are translated together in the translation step.

## Not in this step

- Sending emails (needs an email service, which may cost money; decide separately).
- Automatic approval.
- Schools paying or choosing plans.
- Importing a whole school's pupil list at registration (teachers already add pupils per class).

## Decisions for the owner

1. **Approval:** owner approves every school (recommended), or automatic with the owner able to disable a school afterwards.
2. **Phone number:** ask for it (recommended, since there is no email yet), or leave it out.
3. **Countries:** any country, or only a list (e.g. Zambia and neighbours) during the pilot.
4. **Reply time** promised on the waiting page (e.g. 2 working days).
