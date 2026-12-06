-- Referrals: people you ask for an employee referral, one ask per person per role, the messages you
-- drafted or sent, and your own message templates. Sending happens on LinkedIn by hand; nothing here
-- talks to LinkedIn.

-- ─── Target role details on applications ────────────────────────────────────
-- A role you want a referral for stays a Wishlist application; the JD is what the AI drafts from.
alter table public.applications
  add column job_description text check (job_description is null or char_length(job_description) <= 20000),
  add column job_ref         text check (job_ref is null or char_length(job_ref) <= 100);

-- ─── People ─────────────────────────────────────────────────────────────────
create table public.referral_contacts (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  full_name    text        not null check (char_length(btrim(full_name)) between 1 and 120),
  company      text        check (company is null or char_length(company) <= 120),
  title        text        check (title is null or char_length(title) <= 120),
  linkedin_url text        check (linkedin_url is null or (char_length(linkedin_url) <= 300
                             and linkedin_url ~ '^https://([a-z]+\.)?linkedin\.com/in/')),
  relationship text        not null default 'cold'
                           check (relationship in ('alumni','coworker','friend','recruiter','hiring_manager','cold')),
  hook         text        check (hook is null or char_length(hook) <= 300),
  notes        text        check (notes is null or char_length(notes) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (user_id, linkedin_url)
);
create index referral_contacts_user_idx on public.referral_contacts (user_id);

-- ─── One ask: one person, one role ──────────────────────────────────────────
create table public.referral_asks (
  id                uuid        primary key default gen_random_uuid(),
  user_id           uuid        not null references auth.users(id) on delete cascade,
  contact_id        uuid        not null references public.referral_contacts(id) on delete cascade,
  application_id    uuid        not null references public.applications(id) on delete cascade,
  stage             text        not null default 'planned'
                    check (stage in ('planned','request_sent','connected','asked','replied',
                                     'referred','declined','no_reply','closed')),
  referral_method   text        check (referral_method is null or referral_method in ('portal','link','name_on_form')),
  follow_up_count   integer     not null default 0 check (follow_up_count >= 0),
  next_action_at    timestamptz,
  next_action_kind  text        check (next_action_kind is null
                                       or next_action_kind in ('check_accept','follow_up','suggest_no_reply','thank_you')),
  last_contacted_at timestamptz,
  referred_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (contact_id, application_id),
  check ((next_action_at is null) = (next_action_kind is null))
);
create index referral_asks_user_next_idx on public.referral_asks (user_id, next_action_at);
create index referral_asks_application_idx on public.referral_asks (application_id);

-- ─── Drafted and sent messages ──────────────────────────────────────────────
create table public.referral_messages (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  ask_id     uuid        not null references public.referral_asks(id) on delete cascade,
  kind       text        not null check (kind in ('connection_note','ask','follow_up','thank_you')),
  channel    text        not null check (channel in ('connection_note','message','inmail','email')),
  body       text        not null check (char_length(body) between 1 and 2000),
  source     text        not null default 'manual' check (source in ('template','ai','manual')),
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create index referral_messages_ask_idx on public.referral_messages (ask_id, created_at desc);
-- AI rate limiting counts this user's recent AI drafts.
create index referral_messages_ai_idx on public.referral_messages (user_id, created_at) where source = 'ai';

-- ─── Your own templates (built-in ones live in code) ────────────────────────
create table public.referral_templates (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references auth.users(id) on delete cascade,
  name       text        not null check (char_length(btrim(name)) between 1 and 60),
  kind       text        not null check (kind in ('connection_note','ask','follow_up','thank_you')),
  body       text        not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index referral_templates_user_idx on public.referral_templates (user_id);

-- ─── Row-level security ─────────────────────────────────────────────────────
alter table public.referral_contacts  enable row level security;
alter table public.referral_asks      enable row level security;
alter table public.referral_messages  enable row level security;
alter table public.referral_templates enable row level security;

create policy "referral_contacts_select" on public.referral_contacts for select using (auth.uid() = user_id);
create policy "referral_contacts_insert" on public.referral_contacts for insert with check (auth.uid() = user_id);
create policy "referral_contacts_update" on public.referral_contacts for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "referral_contacts_delete" on public.referral_contacts for delete using (auth.uid() = user_id);

-- An ask may only join your own person to your own application.
create policy "referral_asks_select" on public.referral_asks for select using (auth.uid() = user_id);
create policy "referral_asks_insert" on public.referral_asks for insert with check (
  auth.uid() = user_id
  and exists (select 1 from public.referral_contacts c where c.id = contact_id and c.user_id = auth.uid())
  and exists (select 1 from public.applications a where a.id = application_id and a.user_id = auth.uid())
);
create policy "referral_asks_update" on public.referral_asks for update using (auth.uid() = user_id) with check (
  auth.uid() = user_id
  and exists (select 1 from public.referral_contacts c where c.id = contact_id and c.user_id = auth.uid())
  and exists (select 1 from public.applications a where a.id = application_id and a.user_id = auth.uid())
);
create policy "referral_asks_delete" on public.referral_asks for delete using (auth.uid() = user_id);

create policy "referral_messages_select" on public.referral_messages for select using (auth.uid() = user_id);
create policy "referral_messages_insert" on public.referral_messages for insert with check (
  auth.uid() = user_id
  and exists (select 1 from public.referral_asks r where r.id = ask_id and r.user_id = auth.uid())
);
create policy "referral_messages_update" on public.referral_messages for update using (auth.uid() = user_id) with check (
  auth.uid() = user_id
  and exists (select 1 from public.referral_asks r where r.id = ask_id and r.user_id = auth.uid())
);
create policy "referral_messages_delete" on public.referral_messages for delete using (auth.uid() = user_id);

create policy "referral_templates_select" on public.referral_templates for select using (auth.uid() = user_id);
create policy "referral_templates_insert" on public.referral_templates for insert with check (auth.uid() = user_id);
create policy "referral_templates_update" on public.referral_templates for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "referral_templates_delete" on public.referral_templates for delete using (auth.uid() = user_id);

-- ─── updated_at triggers ────────────────────────────────────────────────────
create trigger handle_updated_at_referral_contacts before update on public.referral_contacts
  for each row execute procedure extensions.moddatetime(updated_at);
create trigger handle_updated_at_referral_asks before update on public.referral_asks
  for each row execute procedure extensions.moddatetime(updated_at);
create trigger handle_updated_at_referral_templates before update on public.referral_templates
  for each row execute procedure extensions.moddatetime(updated_at);

grant select, insert, update, delete on table
  public.referral_contacts, public.referral_asks, public.referral_messages, public.referral_templates
  to authenticated, service_role;
