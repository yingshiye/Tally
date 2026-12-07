-- Embeddings: one vector per piece of text you wrote, so the assistant can find what fits a job description by
-- meaning instead of by shared words. Only vectors and labels live here; the text stays in its own table and is
-- read through the source id. A vector can be turned back into a rough idea of its text, so treat rows as
-- personal data: they are yours alone (RLS) and are deleted with their source.
--
-- The vector size (768) is a property of the model that makes the vectors. Changing model or size means a new
-- column or table and a re-index, so it is decided once, before this is pushed anywhere.
create extension if not exists vector with schema extensions;

create table public.embeddings (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  -- What was embedded. There is no foreign key (two different tables); the triggers below remove a row when its source goes.
  source_type  text        not null check (source_type in ('resume_bullet', 'sent_message')),
  source_id    uuid        not null,
  -- Which model made the vector. Vectors from different models are not comparable, so searches filter on it.
  model        text        not null check (char_length(model) between 1 and 100),
  -- SHA-256 (hex) of the exact text that was embedded; if the text changes, the hash differs and the row is stale.
  content_hash text        not null check (char_length(content_hash) = 64),
  embedding    extensions.vector(768) not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (user_id, source_type, source_id, model)
);
create index embeddings_user_idx on public.embeddings (user_id, source_type);
-- Cosine distance, the usual choice for text embeddings. The index is approximate: with a user filter it can return
-- fewer rows than asked for, which is harmless at this size and is why the search function asks for a few extra.
create index embeddings_vector_idx on public.embeddings using hnsw (embedding extensions.vector_cosine_ops);

create trigger embeddings_set_updated_at before update on public.embeddings
  for each row execute procedure extensions.moddatetime(updated_at);

alter table public.embeddings enable row level security;
create policy "embeddings_select" on public.embeddings for select using (auth.uid() = user_id);
create policy "embeddings_insert" on public.embeddings for insert with check (auth.uid() = user_id);
create policy "embeddings_update" on public.embeddings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "embeddings_delete" on public.embeddings for delete using (auth.uid() = user_id);
grant select, insert, update, delete on table public.embeddings to authenticated, service_role;

-- Remove a vector when the text it describes is deleted. SECURITY DEFINER because the delete can come from the
-- auth service when an account is deleted (cascading through the library tables), and that role has no access to
-- this table. It can only remove rows for the deleted row's own id and owner.
create function public.delete_embeddings_for_source() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.embeddings where source_type = tg_argv[0] and source_id = old.id and user_id = old.user_id;
  return old;
end;
$$;
revoke all on function public.delete_embeddings_for_source() from public, anon, authenticated;
create trigger resume_library_bullets_delete_embeddings after delete on public.resume_library_bullets
  for each row execute procedure public.delete_embeddings_for_source('resume_bullet');
create trigger referral_messages_delete_embeddings after delete on public.referral_messages
  for each row execute procedure public.delete_embeddings_for_source('sent_message');

-- The closest vectors to a query vector, for the signed-in user only. `security invoker` means RLS applies; the
-- explicit user filter is a second check. Similarity is 1 for identical direction and falls toward 0 and below.
create function public.match_embeddings(
  query_embedding extensions.vector(768),
  in_model        text,
  in_source_types text[],
  match_count     integer default 5
) returns table (source_type text, source_id uuid, similarity real)
language sql stable security invoker set search_path = '' as $$
  select e.source_type, e.source_id, (1 - (e.embedding operator(extensions.<=>) query_embedding))::real as similarity
  from public.embeddings e
  where e.user_id = auth.uid() and e.model = in_model and e.source_type = any (in_source_types)
  order by e.embedding operator(extensions.<=>) query_embedding
  limit greatest(1, least(match_count, 50));
$$;
revoke all on function public.match_embeddings(extensions.vector, text, text[], integer) from public, anon;
grant execute on function public.match_embeddings(extensions.vector, text, text[], integer) to authenticated;
