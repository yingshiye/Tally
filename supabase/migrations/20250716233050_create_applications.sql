-- applications + events: the original tracker tables.
--
-- Replaces `_create_applications.sql`, whose filename had no timestamp, so the
-- Supabase CLI skipped it and a fresh local database never got these tables.
-- The version sorts after moddatetime (needed by the triggers) and before the
-- resume builder, so the guarded `applications` sections in later migrations
-- apply on a fresh database.
--
-- A project that already has a table is left exactly as it is: everything for
-- that table (columns, RLS, policies, triggers, grants) is skipped.

do $$
begin
  if to_regclass('public.applications') is not null then
    raise notice 'public.applications already exists — leaving it unchanged';
    return;
  end if;

  create table public.applications (
    id           uuid        primary key default gen_random_uuid(),
    user_id      uuid        references auth.users(id) not null,
    company      text        not null,
    role         text        not null,
    status       text        not null default 'applied'
                             check (status in ('wishlist', 'applied', 'oa', 'interview', 'offer', 'rejected')),
    location     text,
    job_url      text,
    notes        text,
    applied_date date,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
  );

  alter table public.applications enable row level security;

  create policy "applications_select" on public.applications
    for select using (auth.uid() = user_id);
  create policy "applications_insert" on public.applications
    for insert with check (auth.uid() = user_id);
  create policy "applications_update" on public.applications
    for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  create policy "applications_delete" on public.applications
    for delete using (auth.uid() = user_id);

  create trigger handle_updated_at_applications
    before update on public.applications
    for each row execute procedure extensions.moddatetime(updated_at);

  -- Explicit, so the Data API works without relying on default privileges.
  -- RLS above is the access boundary.
  grant select, insert, update, delete on table public.applications
    to anon, authenticated, service_role;
end;
$$;

do $$
begin
  if to_regclass('public.events') is not null then
    raise notice 'public.events already exists — leaving it unchanged';
    return;
  end if;

  create table public.events (
    id             uuid        primary key default gen_random_uuid(),
    user_id        uuid        references auth.users(id) not null,
    application_id uuid        references public.applications(id) on delete cascade not null,
    title          text        not null,
    event_type     text,
    event_date     timestamptz not null,
    notes          text,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
  );

  alter table public.events enable row level security;

  create policy "events_select" on public.events
    for select using (auth.uid() = user_id);
  create policy "events_insert" on public.events
    for insert with check (auth.uid() = user_id);
  create policy "events_update" on public.events
    for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
  create policy "events_delete" on public.events
    for delete using (auth.uid() = user_id);

  create trigger handle_updated_at_events
    before update on public.events
    for each row execute procedure extensions.moddatetime(updated_at);

  grant select, insert, update, delete on table public.events
    to anon, authenticated, service_role;
end;
$$;
