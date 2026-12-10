-- The Gauntlet: reveal who called pandering
--
-- Anna (2026-12-10): once a round is finished, its results name who called
-- each song pandering, like votes and guesses. While the round is open calls
-- stay private: you still only see your own.
--
-- pandering_callers gives each call (song, caller) for a finished round, to
-- its players, and to spectators once spectator_sees_results says so. Only
-- calls from players who locked in a ranking, the ones that count.
--
-- Needs 20261209000000_pandering_calls and 20261209010000_spectators first.
-- Safe to run more than once.

create or replace function public.pandering_callers(rid uuid)
returns table (submission_id uuid, voter_id uuid)
language sql
stable
security definer set search_path = ''
as $$
  select pc.submission_id, pc.voter_id
  from public.pandering_calls pc
  join public.rounds r on r.id = pc.round_id
  where pc.round_id = rid
    and r.status = 'finished'
    and (public.is_group_member(r.group_id) or public.spectator_sees_results(r.id))
    and exists (select 1 from public.rankings k where k.round_id = pc.round_id and k.voter_id = pc.voter_id);
$$;
revoke execute on function public.pandering_callers(uuid) from public, anon;
grant execute on function public.pandering_callers(uuid) to authenticated;

notify pgrst, 'reload schema';
