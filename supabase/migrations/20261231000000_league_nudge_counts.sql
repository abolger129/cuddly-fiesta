-- The Gauntlet: "Chief nagger" end-of-league award
--
-- nudge_log stays closed to the app. This reads only how many nudges each
-- player sent in a league, and only once every round of it is finished, for
-- the league's players and spectators.

create or replace function public.league_nudge_counts(gid uuid)
returns table (sender_id uuid, nudges int)
language sql
stable
security definer set search_path = ''
as $$
  select n.sender_id, count(*)::int
  from public.nudge_log n
  join public.rounds r on r.id = n.round_id
  where r.group_id = gid
    and n.sender_id is not null
    and (public.is_group_member(gid) or public.is_group_spectator(gid))
    and not exists (select 1 from public.rounds o where o.group_id = gid and o.status <> 'finished')
  group by n.sender_id;
$$;
revoke all on function public.league_nudge_counts(uuid) from public, anon;
grant execute on function public.league_nudge_counts(uuid) to authenticated;
