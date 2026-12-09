-- The Gauntlet: pandering calls
--
-- While ranking, each voter can call up to N songs "pandering" (picked just to
-- please the crowd). When the round ends, a song called pandering by at least
-- half of the players who ranked it has its points halved, rounded down.
-- Negative totals are left alone, so halving never helps a song. Guess bonuses
-- are not touched.
--
-- It's a league setting, groups.pandering_calls: how many calls each voter
-- gets per round (1 to 5), or null when pandering calls are off. On (3) for
-- every league made from now on, off for leagues that already exist so their
-- finished rounds keep their scores. The host turns it on in Host settings.
--
-- Calls are anonymous: you only ever see your own, and once a round ends
-- pandering_tallies gives the number of calls per song, never who made them.
-- Only calls from players who locked in their ranking count.
--
-- round_song_points (the round winner, who may pick the next category) applies
-- the same rule as src/lib/scoring.ts. Safe to run more than once.

alter table public.groups add column if not exists pandering_calls int default null
  check (pandering_calls is null or pandering_calls between 1 and 5);
alter table public.groups alter column pandering_calls set default 3;

create table if not exists public.pandering_calls (
  round_id uuid not null references public.rounds (id) on delete cascade,
  submission_id uuid not null references public.submissions (id) on delete cascade,
  voter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (submission_id, voter_id)
);

create index if not exists pandering_calls_round_idx on public.pandering_calls (round_id);

alter table public.pandering_calls enable row level security;

-- You only ever see your own calls. Written through save_pandering_calls.
drop policy if exists "Voters see their own pandering calls" on public.pandering_calls;
create policy "Voters see their own pandering calls"
  on public.pandering_calls for select to authenticated
  using (voter_id = auth.uid());

-- Save your pandering calls for a round, replacing any you saved before. Saved
-- just before your ranking, so they lock in with it.
create or replace function public.save_pandering_calls(rid uuid, submission_ids uuid[])
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  r public.rounds;
  calls_allowed int;
begin
  select * into r from public.rounds where id = rid;
  if r.id is null or not public.is_group_member(r.group_id) then
    raise exception 'You are not in this group';
  end if;
  select g.pandering_calls into calls_allowed from public.groups g where g.id = r.group_id;
  if calls_allowed is null then
    raise exception 'Pandering calls are turned off for this league';
  end if;
  if r.status <> 'voting' then
    raise exception 'Voting is not open for this round';
  end if;
  if not exists (select 1 from public.submissions where round_id = rid and user_id = auth.uid()) then
    raise exception 'Only players who picked a song this round can call pandering';
  end if;
  if exists (select 1 from public.rankings where round_id = rid and voter_id = auth.uid()) then
    raise exception 'Your pandering calls are already locked in';
  end if;
  if (select count(distinct sid) from unnest(coalesce(submission_ids, '{}')) as sid) > calls_allowed then
    raise exception 'You can call pandering on % songs per round', calls_allowed;
  end if;
  if exists (
    select 1 from unnest(coalesce(submission_ids, '{}')) as sid
    where not exists (
      select 1 from public.submissions s
      where s.id = sid and s.round_id = rid and s.user_id <> auth.uid()
    )
  ) then
    raise exception 'You can only call pandering on other players'' songs in this round';
  end if;

  delete from public.pandering_calls where round_id = rid and voter_id = auth.uid();
  insert into public.pandering_calls (round_id, submission_id, voter_id)
  select distinct rid, sid, auth.uid()
  from unnest(coalesce(submission_ids, '{}')) as sid;
end;
$$;

revoke execute on function public.save_pandering_calls(uuid, uuid[]) from public, anon;
grant execute on function public.save_pandering_calls(uuid, uuid[]) to authenticated;

-- How many players called each song pandering, for finished rounds you can
-- see. Counts only calls from players who locked in a ranking. Never says who.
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
    and public.is_group_member(r.group_id)
    and exists (select 1 from public.rankings k where k.round_id = pc.round_id and k.voter_id = pc.voter_id)
  group by pc.round_id, pc.submission_id;
$$;

revoke execute on function public.pandering_tallies(uuid[]) from public, anon;
grant execute on function public.pandering_tallies(uuid[]) to authenticated;

-- The round winner check, now with pandering. Same as 20261204000000 plus the
-- halving step, worked out per song before adding up per player.
create or replace function public.round_song_points(rid uuid)
returns table (user_id uuid, points bigint)
language sql
stable
security definer set search_path = ''
as $$
  with g as (
    select gr.points_cap, gr.downvotes, gr.negative_points, gr.no_vote_no_points
    from public.rounds r join public.groups gr on gr.id = r.group_id
    where r.id = rid
  ),
  ranked as (
    select rk.submission_id, rk.position, rk.imported_points,
           count(*) over (partition by rk.voter_id) as n
    from public.rankings rk
    where rk.round_id = rid
  ),
  scored as (
    select ranked.submission_id,
      case
        when ranked.imported_points is not null then ranked.imported_points
        when g.negative_points then least(coalesce(g.points_cap, ranked.n), ranked.n) - ranked.position + 1
        when g.downvotes and ranked.n >= 2 and ranked.position = ranked.n then -1
        else greatest(
          least(coalesce(g.points_cap, ranked.n - (g.downvotes and ranked.n >= 2)::int),
                ranked.n - (g.downvotes and ranked.n >= 2)::int)
            - ranked.position + 1,
          0)
      end as points
    from ranked cross join g
  ),
  per_song as (
    select scored.submission_id, sum(scored.points)::bigint as points, count(*) as voters
    from scored
    group by scored.submission_id
  ),
  -- Pandering: calls from players who ranked; at least half of the song's voters halves it.
  calls as (
    select pc.submission_id, count(*) as calls
    from public.pandering_calls pc
    where pc.round_id = rid
      and exists (select 1 from public.rankings k where k.round_id = rid and k.voter_id = pc.voter_id)
    group by pc.submission_id
  ),
  imported as (
    select exists (select 1 from public.rankings rk where rk.round_id = rid and rk.imported_points is not null) as yes
  )
  select s.user_id,
    sum(
      case
        when coalesce(c.calls, 0) > 0 and c.calls * 2 >= ps.voters and ps.points > 0
          then floor(ps.points / 2.0)::bigint
        else ps.points
      end
    )::bigint
  from per_song ps
  join public.submissions s on s.id = ps.submission_id
  left join calls c on c.submission_id = ps.submission_id
  cross join imported
  cross join g
  -- No vote, no points (only in leagues that play it, never in imported rounds).
  where not g.no_vote_no_points
     or imported.yes
     or exists (select 1 from public.rankings v where v.round_id = rid and v.voter_id = s.user_id)
  group by s.user_id;
$$;

revoke execute on function public.round_song_points(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
