-- The Gauntlet: no vote, no points
--
-- A player who picks a song in a round but casts no votes in it gets 0 points
-- for that song. This changes round_song_points (used to find the round
-- winner who picks the next category) to match src/lib/scoring.ts, where the
-- app works out the scores it shows.
--
-- It's a league setting, groups.no_vote_no_points: on for every league made
-- from now on, off for leagues that already exist so finished leagues keep
-- their results. Turn it on for one league with:
--   update public.groups set no_vote_no_points = true where id = '<league id>';
--
-- Rounds imported from another app (any vote with imported_points) keep their
-- points as they were. Safe to run more than once.

-- Added with default false so existing leagues stay as they are, then new
-- leagues default to true.
alter table public.groups add column if not exists no_vote_no_points boolean not null default false;
alter table public.groups alter column no_vote_no_points set default true;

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
  imported as (
    select exists (select 1 from public.rankings rk where rk.round_id = rid and rk.imported_points is not null) as yes
  )
  select s.user_id, sum(scored.points)::bigint
  from scored
  join public.submissions s on s.id = scored.submission_id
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
