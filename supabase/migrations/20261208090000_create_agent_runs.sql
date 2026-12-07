-- Referral agent runs. One row per "Prepare drafts" click: it lets the run finish after the browser goes away,
-- lets the page ask how it is going, and is what the rate limit counts. `result` holds the same view the page
-- shows (tool names and outcomes, saved drafts, counts), never prompts, tool arguments or raw model errors.
create table public.agent_runs (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users(id) on delete cascade,
  status      text        not null default 'running' check (status in ('running','done','failed')),
  use_style   boolean     not null default false,
  use_search  boolean     not null default false,
  result      jsonb,
  -- A short code for a failed run, e.g. 'ai_failed', 'server_error', 'stale'. Never an error message.
  error_code  text        check (error_code is null or char_length(error_code) <= 40),
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  -- A finished run has a finish time; a running one has neither result nor error.
  constraint agent_runs_state check (
    (status = 'running' and finished_at is null and result is null and error_code is null)
    or (status = 'done' and finished_at is not null and result is not null and error_code is null)
    or (status = 'failed' and finished_at is not null and error_code is not null)
  )
);
create index agent_runs_user_created_idx on public.agent_runs (user_id, created_at desc);
-- At most one running run per user, enforced by the database so two clicks can never start two runs.
create unique index agent_runs_one_running_idx on public.agent_runs (user_id) where status = 'running';

alter table public.agent_runs enable row level security;

create policy "agent_runs_select" on public.agent_runs for select using (auth.uid() = user_id);
create policy "agent_runs_insert" on public.agent_runs for insert with check (auth.uid() = user_id and status = 'running');
-- A run can be finished (or marked failed) by its owner; it can't be moved to another user.
create policy "agent_runs_update" on public.agent_runs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "agent_runs_delete" on public.agent_runs for delete using (auth.uid() = user_id);

grant select, insert, update, delete on table public.agent_runs to authenticated, service_role;
