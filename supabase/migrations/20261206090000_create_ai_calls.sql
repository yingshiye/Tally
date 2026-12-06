-- AI call trace: one row per model call, with timing, token counts and how it ended. Numbers and labels
-- only. Never the prompt, the model's answer, or anything a person wrote (Fill in sends someone else's
-- profile text, so storing content would store their data). Rows older than 90 days are pruned by the app
-- each time a new one is written (see src/lib/ai/server/ai-calls.ts).
create table public.ai_calls (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references auth.users(id) on delete cascade,
  feature         text        not null check (char_length(feature) between 1 and 60),
  model           text        not null check (char_length(model) between 1 and 100),
  outcome         text        not null check (outcome in ('ok','rate_limited','overloaded','timeout','network','bad_output','http_error')),
  http_status     integer     check (http_status is null or http_status between 100 and 599),
  latency_ms      integer     not null check (latency_ms >= 0),
  prompt_tokens   integer     check (prompt_tokens is null or prompt_tokens >= 0),
  output_tokens   integer     check (output_tokens is null or output_tokens >= 0),
  thinking_tokens integer     check (thinking_tokens is null or thinking_tokens >= 0),
  total_tokens    integer     check (total_tokens is null or total_tokens >= 0),
  prompt_chars    integer     not null check (prompt_chars >= 0),
  finish_reason   text        check (finish_reason is null or char_length(finish_reason) <= 40),
  -- Groups the calls made for one user action (one call today; several once an agent loop exists).
  request_id      uuid,
  created_at      timestamptz not null default now()
);
create index ai_calls_user_created_idx on public.ai_calls (user_id, created_at desc);

alter table public.ai_calls enable row level security;

-- You can read, write and clear your own trace. Rows are never edited.
create policy "ai_calls_select" on public.ai_calls for select using (auth.uid() = user_id);
create policy "ai_calls_insert" on public.ai_calls for insert with check (auth.uid() = user_id);
create policy "ai_calls_delete" on public.ai_calls for delete using (auth.uid() = user_id);

grant select, insert, delete on table public.ai_calls to authenticated, service_role;
