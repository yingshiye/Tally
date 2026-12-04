# Strideward

A full-stack workspace for running an internship search: track every application, keep upcoming interviews and deadlines visible, tailor resumes for individual roles, and monitor career pages for changes.

![Strideward dashboard](public/marketing/dashboard.png)

## Features

- **Application pipeline** — track roles from wishlist through offer or rejection, with notes, links, dates, and stage filters.
- **Upcoming events** — attach interviews, assessments, follow-ups, and other dated events to an application.
- **Resume builder** — assemble tailored resumes from reusable entries and bullets, reorder content, tune layout settings, and preview the result live.
- **Versioned exports** — run preflight checks, save snapshots, compare or restore versions, attach the submitted version to an application, and export to PDF.
- **Career-page watchlist** — monitor job pages and surface content changes through a protected scheduled job.
- **Interview preparation** — work through the NeetCode 150 by pattern, track difficulty and review counts, keep notes per problem, and optionally share a read-only progress page.
- **Job-description autofill** — paste a posting and have the application form filled in (needs `GEMINI_API_KEY`).
- **DayPilot planner** — a Today screen with three priorities, a now/next card, a draggable day timeline, daily goals, Cmd+K capture to an inbox, and an optional token-protected capture endpoint. See `docs/daypilot/`.
- **Private user data** — Supabase Auth and PostgreSQL row-level security isolate each user's records.

## Stack

- Next.js 16 App Router and React 19
- TypeScript
- Supabase Auth and PostgreSQL
- Tailwind CSS 4 and shadcn/ui
- Playwright and the Node test runner
- Vercel Cron

## Local development

### Prerequisites

- Node.js 20.9 or newer
- npm
- A Supabase project, or Docker for the local Supabase stack

Install dependencies and create the local environment file:

```bash
npm install
cp .env.example .env.local
```

Set the following values in `.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
CRON_SECRET=
GEMINI_API_KEY=            # optional: job-description autofill
PLANNER_CAPTURE_TOKEN=     # optional: external capture endpoint
PLANNER_CAPTURE_USER_ID=   # optional: the one user that endpoint writes to
```

`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are required by the app. The service-role key is server-only and is required by the watchlist checker; never expose it to client code. `CRON_SECRET` protects the scheduled endpoint. The last three are optional and server-only; see `.env.example`.

Apply the SQL files in `supabase/migrations/` to the Supabase project, then start the app:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). New users can create an account at `/signup`.

### Local Supabase

Start the local stack and inspect its generated URL and keys:

```bash
npx supabase start
npx supabase status
```

Copy the local API URL, anon key, and service-role key into `.env.local`. The local services use these default addresses:

- API: `http://127.0.0.1:54321`
- Studio: `http://127.0.0.1:54323`
- Mail viewer: `http://127.0.0.1:54324`

Rebuild the local database from the migrations (this wipes local data):

```bash
npx supabase db reset
```

> **Hosted projects created before `20250716233050_create_applications.sql`:** that migration replaces the old, untimestamped `_create_applications.sql` and changes nothing where `applications` and `events` already exist. It sorts before already-applied versions, so `supabase db push` refuses to run until you either record it as applied (`npx supabase migration repair --remote --status applied 20250716233050`) or push with `npx supabase db push --remote --include-all`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm test` | Run the unit and integration-style TypeScript tests |
| `npm run test:e2e` | Run the Chromium end-to-end suite |
| `npm run seed:planner -- --email you@example.com [--reset]` | Fictional planner data; local Supabase only |

The Playwright suite requires a running local Supabase stack and deliberately refuses to run against a hosted Supabase URL. It provisions a temporary user and removes it during teardown when the local service-role key is available.

Database-level RLS and RPC checks live in `supabase/tests/`. Each test file documents its required environment variables and invocation at the top of the file.

## Routes

| Route | Description |
| --- | --- |
| `/` | Product landing page |
| `/login`, `/signup` | Email/password authentication |
| `/forgot-password`, `/reset-password` | Password recovery |
| `/today` | DayPilot: top 3, now/next, day timeline, goals, inbox |
| `/settings/[section]` | Settings: planner, calendar, capture, account |
| `/dashboard` | Application pipeline, statistics, and upcoming events |
| `/watchlist` | Career-page change monitor |
| `/prep` | NeetCode 150 progress tracker |
| `/p/[token]` | Public read-only prep progress share page |
| `/resumes` | Resume list |
| `/resumes/[resumeId]` | Resume editor, checks, versions, and export |
| `/resume-blocks` | Reusable resume-entry and bullet library |
| `POST /api/extract-job` | Job-description paste-to-autofill (signed-in users) |
| `GET /api/planner/today` | Planner JSON for one day (signed-in users) |
| `POST /api/planner/calendar-sync` | Token-protected Apple Calendar import; see `docs/daypilot/calendar-sync.md` |
| `POST /api/planner/capture` | Bearer-token write-only inbox capture; see `docs/daypilot/capture-endpoint.md` |

## Project structure

```text
src/
  app/                 App Router pages, layouts, and the cron route
  components/features/ Product components and resume editor
  components/ui/       Shared UI primitives
  lib/resume/          Resume domain logic and tests
  lib/planner/         DayPilot pure logic (time, free slots, parsing, rules) and server actions
  lib/supabase/        Browser, server, and service-role clients
  types/               Supabase database types
supabase/
  migrations/          PostgreSQL schema and RPC migrations
  tests/               Database-level security and behavior tests
e2e/                   Playwright browser tests
```

## Watchlist cron

Vercel is configured in `vercel.json` to call `GET /api/cron/check-jobs` daily at `09:00 UTC`. The route expects:

```http
Authorization: Bearer <CRON_SECRET>
```

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` in the Vercel project environment before deploying. The service-role credential is used only on the server to read shared URL snapshots and update change flags.

## Security notes

- User-owned tables use row-level security keyed by `auth.uid()`.
- Resume mutations that need ordering or revision guarantees are performed through PostgreSQL RPCs.
- The service-role client is isolated in server-only code.
- Secrets belong in `.env.local` and deployment environment settings; only the two `NEXT_PUBLIC_` values may be sent to the browser.
