# DayPilot phase 1: summary

Status: phase 1 is committed (planner migrations, `src/lib/planner/`, `/today`, settings pages), and read-only Apple Calendar sync (phase 2, step 2) has since been added; see `calendar-sync.md`. Whether the planner migrations have been pushed to the remote Supabase project is not recorded here; check before relying on it. The suggest-only scheduler in `engine-spec.md` is not built.

The test counts below are from the original phase 1 wrap-up and are no longer current; run `npm test` for the real number.

Checks at wrap-up: `npx tsc --noEmit` clean, `npm test` 350 pass / 0 fail, eslint clean on all touched files.

## What exists

- **Today screen** at `/today`: Top 3, now/next card, day timeline (draggable, 15-minute snap, keyboard moves), daily goals, capacity bar with an overloaded chip. Narrow screens switch to a list.
- **Capture**: Cmd/Ctrl+K overlay from any page, short syntax (`30m`, `!!`, `#project`, `@fri`), inbox drawer to turn items into tasks.
- **Big-task rules**: over 120 min with no first step cannot be pinned; "Schedule 15-min starter"; third postpone opens a Shrink / Split / New time / Drop dialog.
- **Database**: 8 `planner_*` tables with RLS; `planner_changes` is append-only.
- **Pure library** `src/lib/planner/` with DST-tested time handling (2026-03-08 and 2026-11-01).
- **Server layer**: Zod-validated actions, `GET /api/planner/today`, block rules enforced server-side.
- **External capture**: `POST /api/planner/capture` (bearer token, constant-time compare, rate limit). Off until `PLANNER_CAPTURE_TOKEN` and `PLANNER_CAPTURE_USER_ID` are set.
- **Seed script** `npm run seed:planner` (local DB only; refuses production).
- **PWA**: manifest and icons for the iPhone home screen.
- **Cron fix**: `/api/cron/check-jobs` now compares its secret in constant time.

## Check by hand

1. Push the migration to the remote project (needs your explicit go), then open `/today`.
2. Press Cmd+K on another page, type `Email prof @fri 15m !!`, check the inbox item and the created task fields.
3. Drag a block: it snaps to 15 minutes and refuses to overlap an event or block.
4. Try pinning a 3 h task with no first step (blocked), then add one (allowed).
5. Postpone the same task three times: the choice dialog appears and the log has rows.
6. Compare the Applications goal with the real `applications` table.
7. View at 390px width and in dark mode; check `/dashboard` and `/watchlist` still work.
8. Add to iPhone home screen.

## Five concepts

- **RLS (row-level security)**: the database itself refuses rows where `user_id` is not your `auth.uid()`. Even buggy app code cannot read another user's data.
- **timestamptz and time zones**: store instants in UTC; derive "today" and day boundaries from your time zone. A day can be 23 or 25 hours long.
- **Server vs client code**: the browser can be tampered with, so validation, secrets and the service-role key live only on the server.
- **Pure functions**: same inputs, same output, no clock or database. That is why the planner logic is easy to test.
- **Append-only logs**: `planner_changes` is only ever added to, so history (like postpone counts) is derived, never overwritten.

## Phase 2 recommendation

Do not start with the full scheduling engine. Use the app for about a week first, then in order: (1) push the migration and live with phase 1; (2) calendar sync (read-only) so events stop being typed by hand (done); (3) a suggest-only auto-scheduler per `engine-spec.md`, where you accept or reject each proposal, keeping "nothing moves without me"; (4) recurring routines; (5) any LLM features last. What you actually postpone in week one should decide the order.
