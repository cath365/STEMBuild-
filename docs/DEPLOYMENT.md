# STEMBuild deployment checklist

## Local development

1. Copy `.env.example` to `.env`.
2. Start PostgreSQL with `docker compose up -d` or use another PostgreSQL instance.
3. Run `npm ci`.
4. Run `npm run db:generate`.
5. Run `npm run db:deploy` to apply the committed migration.
6. Run `npm run db:seed` only where synthetic DEMO records are wanted.
7. Run `npm run dev`.

## Vercel

1. Import the GitHub repository into Vercel.
2. Attach a PostgreSQL database and expose a production `DATABASE_URL`.
3. Create/attach a **private** Vercel Blob store for learner project evidence. Prefer Vercel's project-linked authentication in production; use `BLOB_READ_WRITE_TOKEN` only where a token is required by the environment/runtime.
4. Configure STEMBuild AI Lab Coach through Vercel AI Gateway. Set `AI_COACH_MODEL` (default `openai/gpt-6-luna`). Vercel project OIDC can authenticate Gateway calls; local/non-Vercel environments can use `AI_GATEWAY_API_KEY`.
5. Run the committed Prisma migrations against the production database with `npm run db:deploy` as part of the controlled release process.
6. Do **not** run the DEMO seed against a real school deployment unless synthetic demo accounts are explicitly desired.
7. Verify `/`, `/login`, all three role dashboards, evidence authorization, logout, and the PWA install metadata after deployment.

## Required production controls before a real pilot

- Replace all DEMO passwords and remove/disable DEMO users.
- Establish school/student consent and retention policies before collecting learner photos or identifying data.
- Define who may download or delete evidence and how long evidence is retained.
- Audit logging is in place (see "Audit log" below). Agree who reviews it and how long entries are kept.
- Rate limiting is in place (see "Rate limiting" below). Confirm the limits suit your schools' shared networks.
- Set `IP_HASH_SECRET` to a long random value so hashed network addresses cannot be reversed by guessing.
- Back up PostgreSQL and document restore procedures.
- Keep practical scoring teacher-controlled; AI assistance must not silently overwrite rubric results.
- Verify AI Lab Coach privacy: a student can load only their own coach sessions and the model receives no quiz answer keys or other learners' records.
- Review AI coach recommendation logs and retention policy before a real pilot.

## Release gate

A production release should pass:

```bash
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run build
```

Then test one complete workflow using synthetic data:

Teacher assigns lesson -> Student completes quiz -> Student submits practical evidence -> Teacher scores rubric -> Progress updates -> Credential remains locked/unlocked according to requirements.


Run `npx playwright install chromium` and `npm run verify:local` for the isolated demo browser verification. CI applies the same migration to PostgreSQL 16 and runs the browser workflow. Test only a dedicated synthetic database. After deployment, repeat evidence upload/download with the private Blob store and exercise live Gateway responses; local validation deliberately uses development storage and the rules-based coach fallback.

## Rate limiting

Counters live in the `RateLimitBucket` table, so every server instance shares them. Keys contain only hashes; raw IP addresses and emails are never stored.

| What | Limit | Counted per |
| --- | --- | --- |
| Wrong email or password | 30 per 15 min | network (IP) — failures only, so a whole class can sign in from one school IP |
| Wrong class code | 20 per 15 min | network |
| New student accounts via class code | 80 per hour | network |
| Invalid invitation / reset links | 20 per 15 min | network |
| First-administrator setup | 10 per hour | network |
| Practical and project evidence uploads | 30 per hour | learner |
| Component media uploads | 60 per hour | administrator |
| New AI Lab Coach plans | 20 per hour | learner |
| Offline sync requests | 60 per 5 min | learner (HTTP 429 with `Retry-After`) |

The existing per-account lockout (5 wrong passwords → 15 minutes) still applies on top. Limits are in `src/lib/rate-limit-policy.ts`.

If the counter table cannot be reached, requests are allowed and the error is logged (fail open), so a database hiccup never locks every learner out. Per-IP limits trust `x-forwarded-for`, which Vercel sets; a self-hosted deployment must sit behind a proxy that overwrites that header.

Expired counters are removed opportunistically; no cron job is needed.

## Audit log

`AuditLog` records sensitive changes in the same database transaction as the change itself, so a change cannot be saved without its entry. Administrators read it at **/dashboard/admin/audit**.

Recorded: account creation, enable/disable, teacher invitations and acceptance, reset-link issue and use, first-admin setup and the `admin:create` command, sign-in lockouts, class-code changes and adding students, practical and project rubric scores (re-scores keep the previous scores), course/lesson/project creation and status changes, board variants, rubrics, outcomes, hardware, kits, schools, and component media upload/verify/delete.

Entries never contain passwords, tokens or evidence files. Network addresses are stored only as a keyed hash (`IP_HASH_SECRET`). Entries keep their summary if the acting account is later deleted. There is no automatic deletion yet: set a retention period with the schools and delete older rows (`DELETE FROM "AuditLog" WHERE "createdAt" < now() - interval '…'`) on that schedule.
