-- The Gauntlet: remember who nudged whom
--
-- Until now a round only kept the time of its last nudge. This keeps one row
-- per nudge: who sent it, who it went to, and whether it was for picking or
-- ranking. Nobody can read it from the app (RLS on, no policies); it is for
-- the league owner's own stats, read with the secret key.

create table if not exists public.nudge_log (
  id bigint generated always as identity primary key,
  round_id uuid not null references public.rounds(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  recipient_ids uuid[] not null default '{}',
  stage text not null check (stage in ('pick', 'rank')),
  created_at timestamptz not null default now()
);
create index if not exists nudge_log_round_id_idx on public.nudge_log (round_id);
alter table public.nudge_log enable row level security;
revoke all on public.nudge_log from anon, authenticated;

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
  insert into public.nudge_log (round_id, sender_id, recipient_ids, stage)
  values (rid, auth.uid(), recipients, case when r.status = 'submitting' then 'pick' else 'rank' end);
  return array_length(recipients, 1);
end;
$$;

