-- Progress sharing: what a share link shows is chosen by the owner, and the
-- application journey needs to know which stages each application has been in.

-- Existing links keep showing OA prep only; the new sections are opt-in.
alter table public.prep_shares
  add column include_prep     boolean not null default true,
  add column include_journey  boolean not null default false,
  add column include_momentum boolean not null default false;

-- ─── Status history ──────────────────────────────────────────────────────────
-- Guarded like Step 3: a local CLI database may not have public.applications,
-- because the legacy migration that creates it has an unrecognised filename.
create or replace function public.record_application_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.application_status_history (application_id, user_id, status)
    values (new.id, new.user_id, new.status);
  end if;
  return null;
end;
$$;
revoke execute on function public.record_application_status() from public, anon, authenticated, service_role;

do $$
begin
  if to_regclass('public.applications') is null then
    raise notice 'public.applications not present — skipping status history';
    return;
  end if;

  execute 'create table public.application_status_history (
    id             bigint generated always as identity primary key,
    application_id uuid        not null references public.applications(id) on delete cascade,
    user_id        uuid        not null references auth.users(id) on delete cascade,
    status         text        not null
                   check (status in (''wishlist'', ''applied'', ''oa'', ''interview'', ''offer'', ''rejected'')),
    changed_at     timestamptz not null default now()
  )';
  execute 'create index idx_application_status_history_app on public.application_status_history (application_id)';
  execute 'create index idx_application_status_history_user on public.application_status_history (user_id)';
  execute 'alter table public.application_status_history enable row level security';
  -- Read-only to its owner. Rows are written by the trigger alone.
  execute 'create policy "status_history_select" on public.application_status_history
             for select using (auth.uid() = user_id)';
  execute 'revoke insert, update, delete, truncate on public.application_status_history from anon, authenticated';
  execute 'grant select on public.application_status_history to authenticated';

  -- Existing applications start with the one stage known about them.
  execute 'insert into public.application_status_history (application_id, user_id, status, changed_at)
           select id, user_id, status, updated_at from public.applications';

  execute 'create trigger applications_record_status
             after insert or update of status on public.applications
             for each row execute procedure public.record_application_status()';
end;
$$;

-- ─── Public read paths ───────────────────────────────────────────────────────
-- The original prep-only reader must now respect the owner's choice.
create or replace function public.get_public_prep_share(p_token text)
returns table (
  display_name text,
  completed_ids text[],
  solved_last_7d integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.display_name,
    coalesce(
      array_agg(p.task_id order by p.task_id) filter (where p.status = 'completed'),
      '{}'::text[]
    ),
    (count(*) filter (
      where p.status = 'completed' and p.completed_at >= now() - interval '7 days'
    ))::integer
  from public.prep_shares s
  left join public.study_task_progress p on p.user_id = s.user_id
  where s.token = p_token and s.include_prep
  group by s.user_id, s.display_name;
$$;

-- Counts only: never a company, role, note, application id, or user id.
-- Momentum is eight rolling 7-day windows, oldest first.
create or replace function public.get_public_progress_share(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.prep_shares%rowtype;
  v_journey jsonb;
  v_momentum jsonb;
  v_prep jsonb;
begin
  select * into s from public.prep_shares where token = p_token;
  if not found then
    return null;
  end if;

  if s.include_journey then
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) into v_journey
    from (
      select t.current_status, t.reached_oa, t.reached_interview, count(*)::int as count
      from (
        select
          a.status as current_status,
          (a.status = 'oa' or exists (
            select 1 from public.application_status_history h
            where h.application_id = a.id and h.status = 'oa')) as reached_oa,
          (a.status = 'interview' or exists (
            select 1 from public.application_status_history h
            where h.application_id = a.id and h.status = 'interview')) as reached_interview
        from public.applications a
        where a.user_id = s.user_id and a.status <> 'wishlist'
      ) t
      group by 1, 2, 3
    ) g;
  end if;

  if s.include_momentum then
    select jsonb_build_object(
      'applications', jsonb_agg(
        (select count(*) from public.applications a
          where a.user_id = s.user_id and a.status <> 'wishlist'
            and a.applied_date >  current_date - (w.n + 1) * 7
            and a.applied_date <= current_date - w.n * 7)
        order by w.n desc),
      'problems', jsonb_agg(
        (select count(*) from public.study_task_progress p
          where p.user_id = s.user_id and p.status = 'completed'
            and p.completed_at::date >  current_date - (w.n + 1) * 7
            and p.completed_at::date <= current_date - w.n * 7)
        order by w.n desc)
    ) into v_momentum
    from generate_series(0, 7) as w(n);
  end if;

  if s.include_prep then
    select jsonb_build_object(
      'completed_ids', coalesce(jsonb_agg(p.task_id order by p.task_id), '[]'::jsonb),
      'solved_last_7d', count(*) filter (where p.completed_at >= now() - interval '7 days')
    ) into v_prep
    from public.study_task_progress p
    where p.user_id = s.user_id and p.status = 'completed';
  end if;

  return jsonb_build_object(
    'display_name', s.display_name,
    'journey', v_journey,
    'momentum', v_momentum,
    'prep', v_prep
  );
end;
$$;

revoke all on function public.get_public_progress_share(text) from public;
grant execute on function public.get_public_progress_share(text) to anon, authenticated;
