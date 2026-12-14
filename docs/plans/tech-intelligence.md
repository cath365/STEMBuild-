# STEMBuild Tech Intelligence: assessment and plan (2026-12-14)

"Discover Technology. Understand Innovation. Build Real Solutions."

Status: assessed, not built. Each phase below is marked Done only after its tests pass.

## 1. The platform as it is

| Area | What exists |
| --- | --- |
| Framework | Next.js 16.3.8 App Router, React 19.3, TypeScript, server actions for almost every form. No Tailwind: plain CSS files with shared tokens. |
| Rendering | Every page is rendered on request, because the root layout reads the visitor's language (since 13 December). |
| Database | PostgreSQL through Prisma 7.10 and `@prisma/adapter-pg`. Migrations are committed SQL; the Vercel build runs `db:deploy`, so **a deployment applies migrations**. |
| Sign-in | Own sessions (hashed token in a cookie), roles STUDENT, TEACHER, ADMIN. An ADMIN with a school manages that school; an ADMIN without one manages the whole site (`requirePlatformAdmin`). |
| Administration | `/dashboard/admin/*`, with an audit log. `ContentStatus` is DRAFT, PUBLISHED, ARCHIVED: there is no review step. |
| Files | Private Vercel Blob (a local folder in development), read through our own routes. Hardware photos already use upload, then verify, then public. |
| AI | Vercel AI Gateway through `ai`. Two uses: the AI Lab Coach (signed in, checked output, logged) and Describe a part. `AI_COACH_DISABLE_MODEL` switches both off. |
| Offline | A hand-written service worker (`public/sw.js`), IndexedDB for lessons, drafts and a sync queue. Private pages and APIs are never cached. |
| Learning content | 12 component categories, guided builds, guides, a roadmap and the tools, all defined in code (`build-catalog.ts`, `lib/learn`). |
| SEO | Page titles and descriptions only. No sitemap, robots file, canonical addresses, Open Graph images or structured data anywhere on the site. |
| Languages | English, French and Portuguese for the header, footer and home page. A missing text fails the type check. |
| Tests | Node unit tests, Playwright browser tests, CI with a real PostgreSQL. Locally, `npm run dev:local` runs PGlite with every migration. |

## 2. What is reused

- `requirePlatformAdmin`, `audit`, and the rate limits for every admin action.
- The evidence storage and the upload checks for featured images.
- `buildProjects`, `componentCatalog` and the tools list for "Build this": an article can only link to things that exist.
- The service worker and IndexedDB for saved articles.
- `PublicHeader`, `PublicFooter`, `PageHeader`, the IBM Plex fonts and the brand tokens.
- The AI Gateway set-up, its off switch and its safety patterns.

## 3. Recommended design

**Addresses:** `/tech-intelligence` (front page, search, filters), `/tech-intelligence/[slug]` (article), `/tech-intelligence/saved` (bookmarks, history, offline copies). Filters are plain links (`?topic=robotics&q=…`), so they work without JavaScript and on old phones.

**Article structure:** fixed sections rather than one free text: what changed, why it matters, how it works (beginner and advanced), applications, project ideas, requirements, risks and limits. Each is optional except the first three. Text is a small safe subset (paragraphs, lists, links, bold, code), never raw HTML.

**Facts, predictions and opinions:** each source carries its own type (official announcement, datasheet, research paper, news report) and publication date. Predictions and STEMBuild's own recommendations go in separate, labelled sections.

**Editorial workflow:** Draft → Review → Approved → Published. Rules, enforced on the server:

- No approval without at least one source, a confirmation that the sources were opened and the facts checked, and (if there is a picture) its credit and licence.
- Changing an approved article sends it back to review. Changing a published one is a correction: it is logged, and readers see the date it was updated.
- Publishing with a future date schedules it. The page checks the date when it is read, so no background job is needed.
- AI-assisted drafts are marked, and the mark stays visible to readers.

**"Trending"** is shown as "Most covered lately": topics by number of published articles in the last 90 days. No invented reader numbers.

**AI help on an article:** answers only from the article's text and its sources, labelled as AI, signed-in users only, rate-limited, and off by default where no key is set. It must say when the article does not contain the answer.

## 4. Database changes

All additive: new tables and one new enum. No existing table or column is changed or removed.

- `Article`: slug, title, introduction, topic, tags, level, sections (JSON, validated), related project, component and tool references, image path with alt text, credit and licence, reading time, SEO title and description, featured, AI-assisted, status, author, reviewer, fact-check date, publish date, updated date.
- `ArticleSource`: article, title, publisher, HTTPS address, type, source publication date, date opened.
- `ArticleBookmark` and `ArticleRead`: one row per user and article, deleted with the account.
- `enum ArticleStatus { DRAFT REVIEW APPROVED PUBLISHED ARCHIVED }`.

## 5. Risks and compatibility

1. **Scope.** The product vision says new effort goes mainly into the 3D Workshop, and that a feature outside the idea-to-print journey is not a priority. Tech Intelligence earns its place by ending every article in something to build. It will take time from Workshop steps 4 and 6 to 8.
2. **Content is the real work.** The software cannot supply true news. Every article needs a person to open the sources and approve it. With nobody writing regularly, the section will look abandoned.
3. **Invented facts.** AI drafts are the main danger, which is why approval is enforced on the server and not just asked for in the form.
4. **Picture rights.** Press photos are usually not free to reuse. Credit and licence are required.
5. **Children's data.** Reading history of pupils is personal data: kept small, shown to nobody else, included in the account export, clearable by the reader, and described on the privacy page.
6. **Migration on deploy.** The next deployment would apply the migration to whichever database it is connected to. It is additive, but deploy to a preview first, and check which database the preview uses.
7. **Site address.** Canonical links, the sitemap and social pictures need the public address. None is configured today.
8. **Service worker.** Articles are kept only when a reader saves them; its caches and version must change with care, or existing offline labs break.
9. **Menu space.** The header already has seven items and three languages.

## 6. Phases

| Phase | Contents | Accepted when |
| --- | --- | --- |
| 1 | This assessment | Written |
| 2 | Database, validation, workflow rules | Migration runs on a database that already has data, with nothing lost; unit tests prove no article can skip review |
| 3 | Public front page, article page, search, filters, SEO | A draft, or an article scheduled for later, can never be seen by the public; works at 360 px wide |
| 4 | Admin: write, sources, picture, review, publish, schedule, feature | A browser test takes an article from draft to published, and a teacher or school administrator is refused |
| 5 | Links to projects, components and tools, both ways | Every link in an article opens a real page |
| 6 | Bookmarks, history, offline reading, then AI help | A saved article opens with the network off |
| 7 | Full tests, production build, documentation | All existing tests still pass |

Left out of the first release: automatic news collection, comments, email newsletters, reader counts, and translated articles.

## 8. First release: done (2026-12-14)

Phases 1 to 7 are built.

**Tested in a browser on a production build** (`tests/e2e/tech-intelligence.spec.ts`): a draft with mistakes explained and nothing typed lost; approval refused without a source, the picture's rights and the fact check; an edit after approval going back to review; draft and scheduled articles, and their pictures, hidden from the public and from the sitemap; teachers and signed-out visitors refused; search and topics; typed HTML staying plain text; canonical address and structured data; no sideways scrolling at 360 px; an article, its picture and the logo opening with the network off; bookmarks; a dated correction; archive and delete; the header on one line from 360 to 1366 px in three languages. The existing learner-to-teacher test (`mvp.spec.ts`) still passes.

**Unit tests:** `tests/unit/articles-content.test.ts`, `tests/unit/articles-ai-help.test.ts`.

**The migration** was run on a database that already held data: the existing 60 tables were unchanged.

**AI help:** four fixed questions for signed-in readers. The code refuses an answer holding a number, web address or project that is not in the article or the project catalogue. It cannot catch a false statement made only of words, so every answer is labelled as written by AI and unchecked.

Not proven yet:

- AI help with a real model: only the checks, the sign-in rule and the off switch were tested.
- Picture upload to Vercel Blob: the test stored pictures on disk.
- The limit of 15 AI questions an hour is counted by each server separately, so it can be exceeded when several run.
- Articles themselves are in English only; the header, footer and home page are translated.
- No articles are included. Each must be written from real sources and approved by a person.
