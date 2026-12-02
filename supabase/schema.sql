-- =============================================================================
-- Recall – database schema
-- Run this whole file once in the Supabase SQL editor.
-- It is idempotent: running it again does not destroy data.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table if not exists public.decks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  parent_id   uuid null,
  created_at  timestamptz not null default now(),
  -- Allows composite FKs that guarantee children belong to the same user.
  unique (id, user_id),
  check (parent_id is null or parent_id <> id),
  foreign key (parent_id, user_id) references public.decks (id, user_id) on delete cascade
);

create table if not exists public.cards (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  deck_id           uuid not null,
  front             text not null default '',
  back              text not null default '',
  content_format    text not null default 'markdown' check (content_format in ('markdown', 'html')),
  tags              text[] not null default '{}',
  status_level      text null,          -- null = "new"
  status_score      smallint null check (status_score between 0 and 100),
  top_streak        int not null default 0,   -- consecutive ratings with the top level
  review_count      int not null default 0,
  last_reviewed_at  timestamptz null,
  note              text null,           -- "Why was I wrong?"
  anki_note_id      bigint null,
  anki_card_ord     int null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, user_id),
  foreign key (deck_id, user_id) references public.decks (id, user_id) on delete cascade,
  -- Prevents importing the same Anki card twice (NULLs are distinct, so
  -- hand-made cards are unaffected). Usable as on_conflict target.
  constraint cards_anki_unique unique (user_id, anki_note_id, anki_card_ord)
);

create table if not exists public.study_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  filter      jsonb not null default '{}',
  started_at  timestamptz not null default now(),
  ended_at    timestamptz null,
  card_count  int not null default 0
);

create table if not exists public.reviews (
  id                     bigint generated always as identity primary key,
  user_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id                uuid not null,
  -- No FK on purpose: offline reviews may be synced before/without their session.
  session_id             uuid null,
  level_id               text not null,
  score                  smallint not null check (score between 0 and 100),
  duration_ms            int null check (duration_ms is null or duration_ms >= 0),
  reviewed_at            timestamptz not null default now(),
  -- Card state before this review: enables exact undo and before/after stats.
  prev_level_id          text null,
  prev_score             smallint null,
  prev_top_streak        int not null default 0,
  prev_last_reviewed_at  timestamptz null,
  -- Client-generated id: makes offline sync idempotent.
  client_id              uuid null unique,
  foreign key (card_id, user_id) references public.cards (id, user_id) on delete cascade
);

create table if not exists public.user_settings (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  settings    jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Indexes
-- -----------------------------------------------------------------------------

create index if not exists decks_user_parent_idx     on public.decks (user_id, parent_id);
create index if not exists cards_user_deck_idx       on public.cards (user_id, deck_id);
create index if not exists cards_tags_gin_idx        on public.cards using gin (tags);
create index if not exists cards_front_trgm_idx      on public.cards using gin (front extensions.gin_trgm_ops);
create index if not exists cards_back_trgm_idx       on public.cards using gin (back extensions.gin_trgm_ops);
create index if not exists reviews_card_time_idx     on public.reviews (card_id, reviewed_at);
create index if not exists reviews_user_time_idx     on public.reviews (user_id, reviewed_at);
create index if not exists sessions_user_time_idx    on public.study_sessions (user_id, started_at);

-- -----------------------------------------------------------------------------
-- updated_at trigger
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists cards_set_updated_at on public.cards;
create trigger cards_set_updated_at
  before update on public.cards
  for each row execute function public.set_updated_at();

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Row level security: every user only sees their own rows
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['decks', 'cards', 'reviews', 'study_sessions', 'user_settings'] loop
    execute format('alter table public.%I enable row level security', t);

    execute format('drop policy if exists "own rows: select" on public.%I', t);
    execute format('drop policy if exists "own rows: insert" on public.%I', t);
    execute format('drop policy if exists "own rows: update" on public.%I', t);
    execute format('drop policy if exists "own rows: delete" on public.%I', t);

    execute format($p$create policy "own rows: select" on public.%I for select to authenticated
                     using (user_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "own rows: insert" on public.%I for insert to authenticated
                     with check (user_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "own rows: update" on public.%I for update to authenticated
                     using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))$p$, t);
    execute format($p$create policy "own rows: delete" on public.%I for delete to authenticated
                     using (user_id = (select auth.uid()))$p$, t);

    -- Explicit grants (newer Supabase projects no longer grant these automatically).
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- rate_card: write a review and update the card status in ONE transaction
-- -----------------------------------------------------------------------------
-- p_is_top:      whether p_level_id is the highest level of the user's scale
--                (the scale is configurable, so the client decides).
-- p_reviewed_at: optional, for reviews recorded offline.
-- p_client_id:   optional, makes retries/offline sync idempotent.
-- Returns: { review_id, duplicate, card: {...} }

create or replace function public.rate_card(
  p_card_id      uuid,
  p_level_id     text,
  p_score        smallint,
  p_duration_ms  int default null,
  p_session_id   uuid default null,
  p_is_top       boolean default null,
  p_reviewed_at  timestamptz default null,
  p_client_id    uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_card       public.cards;
  v_review_id  bigint;
  v_at         timestamptz := coalesce(p_reviewed_at, now());
  v_is_top     boolean := coalesce(p_is_top, p_score >= 100);
  v_is_latest  boolean;
begin
  -- Idempotency: the same client review was already stored.
  if p_client_id is not null then
    select r.id into v_review_id from public.reviews r where r.client_id = p_client_id;
    if found then
      select * into v_card from public.cards c where c.id = p_card_id;
      return jsonb_build_object('review_id', v_review_id, 'duplicate', true, 'card', to_jsonb(v_card));
    end if;
  end if;

  -- Lock the card row (RLS makes other users' cards invisible).
  select * into v_card from public.cards c where c.id = p_card_id for update;
  if not found then
    raise exception 'card not found' using errcode = 'P0002';
  end if;

  insert into public.reviews (
    card_id, session_id, level_id, score, duration_ms, reviewed_at,
    prev_level_id, prev_score, prev_top_streak, prev_last_reviewed_at, client_id
  ) values (
    p_card_id, p_session_id, p_level_id, p_score, p_duration_ms, v_at,
    v_card.status_level, v_card.status_score, v_card.top_streak, v_card.last_reviewed_at, p_client_id
  )
  returning id into v_review_id;

  -- A late-synced offline review must not overwrite a newer status.
  v_is_latest := v_card.last_reviewed_at is null or v_at >= v_card.last_reviewed_at;

  update public.cards c set
    review_count     = c.review_count + 1,
    status_level     = case when v_is_latest then p_level_id else c.status_level end,
    status_score     = case when v_is_latest then p_score else c.status_score end,
    top_streak       = case when not v_is_latest then c.top_streak
                            when v_is_top then c.top_streak + 1
                            else 0 end,
    last_reviewed_at = case when v_is_latest then v_at else c.last_reviewed_at end
  where c.id = p_card_id
  returning * into v_card;

  return jsonb_build_object('review_id', v_review_id, 'duplicate', false, 'card', to_jsonb(v_card));
end;
$$;

-- -----------------------------------------------------------------------------
-- undo_review: delete a review and restore the card to its previous state.
-- Only the most recent review of a card can be undone.
-- -----------------------------------------------------------------------------

create or replace function public.undo_review(p_review_id bigint)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_review  public.reviews;
  v_card    public.cards;
begin
  select * into v_review from public.reviews r where r.id = p_review_id;
  if not found then
    raise exception 'review not found' using errcode = 'P0002';
  end if;

  select * into v_card from public.cards c where c.id = v_review.card_id for update;

  if exists (
    select 1 from public.reviews r
    where r.card_id = v_review.card_id
      and (r.reviewed_at > v_review.reviewed_at
           or (r.reviewed_at = v_review.reviewed_at and r.id > v_review.id))
  ) then
    raise exception 'only the latest review of a card can be undone' using errcode = 'P0001';
  end if;

  delete from public.reviews r where r.id = p_review_id;

  update public.cards c set
    review_count     = greatest(c.review_count - 1, 0),
    status_level     = v_review.prev_level_id,
    status_score     = v_review.prev_score,
    top_streak       = v_review.prev_top_streak,
    last_reviewed_at = v_review.prev_last_reviewed_at
  where c.id = v_review.card_id
  returning * into v_card;

  return jsonb_build_object('card', to_jsonb(v_card));
end;
$$;

revoke all on function public.rate_card(uuid, text, smallint, int, uuid, boolean, timestamptz, uuid) from public, anon;
grant execute on function public.rate_card(uuid, text, smallint, int, uuid, boolean, timestamptz, uuid) to authenticated;
revoke all on function public.undo_review(bigint) from public, anon;
grant execute on function public.undo_review(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- Storage: private bucket "media", path {user_id}/{deck_id}/{filename}
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "media: own folder select" on storage.objects;
drop policy if exists "media: own folder insert" on storage.objects;
drop policy if exists "media: own folder update" on storage.objects;
drop policy if exists "media: own folder delete" on storage.objects;

create policy "media: own folder select" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: own folder insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "media: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- Read-only aggregates for the UI (PostgREST cannot GROUP BY by itself).
-- security invoker + explicit user filter: RLS applies, and the planner can use
-- the (user_id, ...) indexes.
-- -----------------------------------------------------------------------------

-- Card counts per deck and status. p_mastered_streak is the user's
-- "mastered after N top ratings in a row" setting.
create or replace function public.card_status_counts(p_mastered_streak int default 3)
returns table (deck_id uuid, status_level text, mastered boolean, card_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.deck_id, c.status_level, c.top_streak >= p_mastered_streak, count(*)
  from public.cards c
  where c.user_id = (select auth.uid())
  group by 1, 2, 3;
$$;

-- Daily review activity since p_since, bucketed by the user's time zone.
create or replace function public.review_daily_stats(p_since timestamptz, p_tz text default 'UTC')
returns table (
  day          date,
  review_count bigint,
  card_count   bigint,
  duration_ms  bigint,
  improved     bigint,
  worsened     bigint,
  first_time   bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select (r.reviewed_at at time zone p_tz)::date,
         count(*),
         count(distinct r.card_id),
         coalesce(sum(r.duration_ms), 0)::bigint,
         count(*) filter (where r.prev_score is not null and r.score > r.prev_score),
         count(*) filter (where r.prev_score is not null and r.score < r.prev_score),
         count(*) filter (where r.prev_level_id is null)
  from public.reviews r
  where r.user_id = (select auth.uid())
    and r.reviewed_at >= p_since
  group by 1
  order by 1;
$$;

-- All tags with the number of cards carrying them.
create or replace function public.card_tags()
returns table (tag text, card_count bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.tag, count(*)
  from public.cards c
  cross join lateral unnest(c.tags) as t(tag)
  where c.user_id = (select auth.uid())
  group by 1
  order by 1;
$$;

revoke all on function public.card_status_counts(int) from public, anon;
grant execute on function public.card_status_counts(int) to authenticated;
revoke all on function public.review_daily_stats(timestamptz, text) from public, anon;
grant execute on function public.review_daily_stats(timestamptz, text) to authenticated;
revoke all on function public.card_tags() from public, anon;
grant execute on function public.card_tags() to authenticated;

-- Make the Data API (PostgREST) pick up new functions immediately.
notify pgrst, 'reload schema';
