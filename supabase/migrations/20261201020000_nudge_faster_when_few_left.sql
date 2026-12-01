-- The Gauntlet: nudge more often when only a few players are left
--
-- groups.nudge_tiers is a list of host rules like
--   [{"left": 1, "minutes": 1}, {"left": 5, "minutes": 15}]
-- meaning "when 1 player is left, nudges can go every minute; when 5 or fewer
-- are left, every 15 minutes". The rule with the smallest "left" that still
-- covers the players left wins. When no rule fits, the league's normal limit
-- (nudge_cooldown_minutes) applies. Turning nudges off still turns them off.
--
-- "Players left" is everyone who still has to act in that round: members who
-- haven't picked a song while picking is open, and song pickers who haven't
-- ranked while ranking is open (only pickers can rank).

alter table public.groups
  add column if not exists nudge_tiers jsonb not null default '[]'::jsonb;

alter table public.groups drop constraint if exists groups_nudge_tiers_is_list;
alter table public.groups
  add constraint groups_nudge_tiers_is_list check (jsonb_typeof(nudge_tiers) = 'array');

-- How many players still have to pick or rank in a round.
create or replace function public.round_players_left(rid uuid)
returns int
language sql
stable
security definer set search_path = ''
as $$
  select case r.status
    when 'submitting' then (
      select count(*)::int from public.group_members m
      where m.group_id = r.group_id
        and not exists (select 1 from public.submissions s where s.round_id = r.id and s.user_id = m.user_id))
    when 'voting' then (
      select count(*)::int from public.round_voters(r.id) v
      where not exists (select 1 from public.rankings k where k.round_id = r.id and k.voter_id = v))
    else 0
  end
  from public.rounds r where r.id = rid;
$$;

revoke execute on function public.round_players_left(uuid) from public, anon, authenticated;

-- The wait between nudges for a league with this many players left.
-- null when nudges are off.
create or replace function public.nudge_cooldown_for(gid uuid, players_left int)
returns int
language sql
stable
security definer set search_path = ''
as $$
  select case when g.nudge_cooldown_minutes is null then null else coalesce(
    (select (t->>'minutes')::int
     from jsonb_array_elements(g.nudge_tiers) t
     where jsonb_typeof(t->'left') = 'number' and jsonb_typeof(t->'minutes') = 'number'
       and (t->>'minutes')::int > 0
       and players_left <= (t->>'left')::int
     order by (t->>'left')::int, (t->>'minutes')::int
     limit 1),
    g.nudge_cooldown_minutes) end
  from public.groups g where g.id = gid;
$$;

revoke execute on function public.nudge_cooldown_for(uuid, int) from public, anon, authenticated;

-- What the Nudge button needs: how many are left and how long the wait is.
create or replace function public.round_nudge_status(rid uuid)
returns table (players_left int, cooldown_minutes int)
language plpgsql
stable
security definer set search_path = ''
as $$
declare
  r public.rounds;
  n int;
begin
  select * into r from public.rounds where id = rid;
  if r.id is null or not public.is_group_member(r.group_id) then
    raise exception 'You are not in this group';
  end if;
  n := public.round_players_left(rid);
  return query select n, public.nudge_cooldown_for(r.group_id, n);
end;
$$;

grant execute on function public.round_nudge_status(uuid) to authenticated;

create or replace function public.nudge_round(rid uuid)
returns int
language plpgsql
security definer set search_path = ''
as $$
declare
  r public.rounds;
  cooldown int;
  sender text;
  recipients uuid[];
  body text;
begin
  select * into r from public.rounds where id = rid for update;
  if r.id is null or not public.is_group_member(r.group_id) then
    raise exception 'You are not in this group';
  end if;
  if r.status not in ('submitting', 'voting') then
    raise exception 'This round is not in progress';
  end if;

  cooldown := public.nudge_cooldown_for(r.group_id, public.round_players_left(rid));
  if cooldown is null then
    raise exception 'The host has turned off nudges for this league';
  end if;
  if r.last_nudged_at > now() - make_interval(mins => cooldown) then
    raise exception 'Someone already sent a nudge recently. Give everyone a little longer.';
  end if;

  if r.status = 'submitting' then
    select array_agg(m.user_id) into recipients
    from public.group_members m
    where m.group_id = r.group_id
      and m.user_id <> auth.uid()
      and not exists (select 1 from public.submissions s where s.round_id = rid and s.user_id = m.user_id);
  else
    -- Only players who picked a song can rank.
    select array_agg(v) into recipients
    from public.round_voters(rid) v
    where v <> auth.uid()
      and not exists (select 1 from public.rankings k where k.round_id = rid and k.voter_id = v);
  end if;
  if recipients is null then
    raise exception 'Everyone else is already in';
  end if;

  select coalesce(nullif(display_name, ''), 'Someone') into sender
  from public.profiles where id = auth.uid();
  body := format('%s nudged you: %s for round %s, %s.',
    sender,
    case when r.status = 'submitting' then 'pick a song' else 'rank the songs' end,
    r.round_number, r.category);

  perform public.send_push(recipients, (select name from public.groups where id = r.group_id), body, '/round/' || rid);
  update public.rounds set last_nudged_at = now() where id = rid;
  return array_length(recipients, 1);
end;
$$;
