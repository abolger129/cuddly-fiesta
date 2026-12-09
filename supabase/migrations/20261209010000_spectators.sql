-- The Gauntlet: spectators
--
-- Friends who aren't playing can watch a league. They join with the league's
-- spectator code (groups.spectator_code) instead of its invite code, and land
-- in group_spectators, never in group_members. Every rule that counts players
-- (round completion, voters, nudges, pandering, no vote no points) reads
-- group_members, so spectators never count toward any of them.
--
-- What a spectator can see: the league, its players, its rounds (with each
-- round's playlist link and, once ranking starts, its anonymous song list),
-- and the results of a round once spectator_sees_results says so. They can't
-- pick, rank, guess, comment, nudge or suggest categories: those all check
-- is_group_member, which stays players only.
--
-- When results show is decided in one place, spectator_sees_results: right now
-- a round's results show once that round is finished, same as for players.
--
-- Needs 20261209000000_pandering_calls first. Safe to run more than once.

-- 1. The spectator list and code ----------------------------------------------

create table if not exists public.group_spectators (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists group_spectators_user_idx on public.group_spectators (user_id);

alter table public.groups add column if not exists spectator_code text
  default upper(substr(md5(gen_random_uuid()::text), 1, 6));
update public.groups set spectator_code = upper(substr(md5(gen_random_uuid()::text), 1, 6))
  where spectator_code is null;
alter table public.groups alter column spectator_code set not null;
do $$
begin
  alter table public.groups add constraint groups_spectator_code_key unique (spectator_code);
exception
  when duplicate_table or duplicate_object then null;
end
$$;

create or replace function public.is_group_spectator(gid uuid)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.group_spectators
    where group_id = gid and user_id = auth.uid()
  );
$$;
grant execute on function public.is_group_spectator(uuid) to authenticated;

-- Whether you're watching the league this round is in and may see its results.
create or replace function public.spectator_sees_results(rid uuid)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.rounds r
    where r.id = rid
      and r.status = 'finished'
      and public.is_group_spectator(r.group_id)
  );
$$;
grant execute on function public.spectator_sees_results(uuid) to authenticated;

alter table public.group_spectators enable row level security;

-- Players and spectators of a league see who's watching it.
drop policy if exists "League players and spectators see the spectators" on public.group_spectators;
create policy "League players and spectators see the spectators"
  on public.group_spectators for select to authenticated
  using (public.is_group_member(group_id) or public.is_group_spectator(group_id));

-- A spectator can stop watching; the host can remove a spectator.
drop policy if exists "Spectators leave, hosts remove spectators" on public.group_spectators;
create policy "Spectators leave, hosts remove spectators"
  on public.group_spectators for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.groups g where g.id = group_id and g.created_by = auth.uid())
  );

-- 2. Joining ---------------------------------------------------------------------

-- The invite code makes you a player (and stops you spectating); the
-- spectator code makes you a spectator, unless you're already playing.
create or replace function public.join_group(code text)
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  gid uuid;
  clean text := upper(trim(code));
begin
  select id into gid from public.groups where invite_code = clean;
  if gid is not null then
    insert into public.group_members (group_id, user_id)
    values (gid, auth.uid())
    on conflict do nothing;
    delete from public.group_spectators where group_id = gid and user_id = auth.uid();
    return gid;
  end if;

  select id into gid from public.groups where spectator_code = clean;
  if gid is null then
    raise exception 'No group found with that invite code';
  end if;
  if not public.is_group_member(gid) then
    insert into public.group_spectators (group_id, user_id)
    values (gid, auth.uid())
    on conflict do nothing;
  end if;
  return gid;
end;
$$;

-- 3. What spectators can read ------------------------------------------------------
-- Extra select policies: Postgres lets a row through if any policy allows it,
-- so the players' policies are untouched.

drop policy if exists "Spectators can see the leagues they watch" on public.groups;
create policy "Spectators can see the leagues they watch"
  on public.groups for select to authenticated
  using (public.is_group_spectator(id));

drop policy if exists "Spectators can see who is playing" on public.group_members;
create policy "Spectators can see who is playing"
  on public.group_members for select to authenticated
  using (public.is_group_spectator(group_id));

drop policy if exists "Spectators can see rounds" on public.rounds;
create policy "Spectators can see rounds"
  on public.rounds for select to authenticated
  using (public.is_group_spectator(group_id));

drop policy if exists "Spectators see finished rounds' songs" on public.submissions;
create policy "Spectators see finished rounds' songs"
  on public.submissions for select to authenticated
  using (public.spectator_sees_results(round_id));

drop policy if exists "Spectators see finished rounds' rankings" on public.rankings;
create policy "Spectators see finished rounds' rankings"
  on public.rankings for select to authenticated
  using (public.spectator_sees_results(round_id));

drop policy if exists "Spectators see finished rounds' guesses" on public.guesses;
create policy "Spectators see finished rounds' guesses"
  on public.guesses for select to authenticated
  using (public.spectator_sees_results(round_id));

drop policy if exists "Spectators see finished rounds' comments" on public.song_comments;
create policy "Spectators see finished rounds' comments"
  on public.song_comments for select to authenticated
  using (
    public.spectator_sees_results(round_id)
    and not public.is_blocked_between(auth.uid(), voter_id)
  );

-- The anonymous song list (the playlist) once ranking starts. Same as
-- 20261029060000_shuffled_song_order, plus spectators.
create or replace function public.round_songs(rid uuid)
returns table (
  id uuid,
  spotify_track_id text,
  youtube_url text,
  track_name text,
  artist_name text,
  album_art_url text,
  is_mine boolean
)
language sql
stable
security definer set search_path = ''
as $$
  select s.id, s.spotify_track_id, s.youtube_url, s.track_name, s.artist_name, s.album_art_url,
         s.user_id = auth.uid()
  from public.submissions s
  join public.rounds r on r.id = s.round_id
  where s.round_id = rid
    and r.status in ('voting', 'finished')
    and (public.is_group_member(r.group_id) or public.is_group_spectator(r.group_id))
  order by s.play_order nulls last, s.id;
$$;
grant execute on function public.round_songs(uuid) to authenticated;

-- Pandering counts for finished rounds, so spectators' scores match players'.
-- Same as 20261209000000_pandering_calls, plus spectators.
create or replace function public.pandering_tallies(rids uuid[])
returns table (round_id uuid, submission_id uuid, calls int)
language sql
stable
security definer set search_path = ''
as $$
  select pc.round_id, pc.submission_id, count(*)::int
  from public.pandering_calls pc
  join public.rounds r on r.id = pc.round_id
  where pc.round_id = any (rids)
    and r.status = 'finished'
    and (public.is_group_member(r.group_id) or public.spectator_sees_results(r.id))
    and exists (select 1 from public.rankings k where k.round_id = pc.round_id and k.voter_id = pc.voter_id)
  group by pc.round_id, pc.submission_id;
$$;
revoke execute on function public.pandering_tallies(uuid[]) from public, anon;
grant execute on function public.pandering_tallies(uuid[]) to authenticated;

notify pgrst, 'reload schema';
