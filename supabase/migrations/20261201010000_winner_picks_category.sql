-- Music League: the round winner picks the next category
--
-- A host setting, off by default. When it's on and a round finishes, the next
-- round doesn't open straight away. Instead whoever's song scored the most
-- points in that round gets 24 hours to pick its category (or keep the one the
-- host planned). Ties: every tied winner may pick, and the first to pick wins.
--
-- The round opens as soon as a winner picks. If nobody picks in time, or no
-- winner is still in the league, it opens with the host's planned category
-- (checked by the round timer job every five minutes, and whenever someone
-- opens the league). The host can also start it at any time, as before.

alter table public.groups
  add column if not exists winner_picks_category boolean not null default false,
  -- Who may pick the next round's category right now. Empty: nobody is picking.
  add column if not exists category_choosers uuid[] not null default '{}',
  -- When the pick runs out and the round opens with the planned category.
  add column if not exists category_choose_by timestamptz;

-- How long a winner has to pick.
create or replace function public.category_pick_window()
returns interval
language sql
immutable
as $$ select interval '24 hours' $$;

-- Points per player for one round's songs, using the league's scoring rules.
-- Mirrors pointsForPosition in src/lib/scoring.ts.
create or replace function public.round_song_points(rid uuid)
returns table (user_id uuid, points bigint)
language sql
stable
security definer set search_path = ''
as $$
  with g as (
    select gr.points_cap, gr.downvotes, gr.negative_points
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
  )
  select s.user_id, sum(scored.points)::bigint
  from scored join public.submissions s on s.id = scored.submission_id
  group by s.user_id;
$$;

-- The players whose songs scored the most in a round (more than one on a tie),
-- leaving out anyone no longer in the league. Empty if nobody scored.
create or replace function public.round_winners(rid uuid)
returns uuid[]
language sql
stable
security definer set search_path = ''
as $$
  with p as (
    select sp.user_id, sp.points
    from public.round_song_points(rid) sp
    join public.rounds r on r.id = rid
    join public.group_members m on m.group_id = r.group_id and m.user_id = sp.user_id
  )
  select coalesce(array_agg(p.user_id order by p.user_id), '{}')
  from p
  where p.points = (select max(points) from p) and p.points > 0;
$$;

-- Open a league's next round, if every earlier round is finished.
create or replace function public.open_next_round(gid uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  update public.groups
  set category_choosers = '{}', category_choose_by = null
  where id = gid and category_choose_by is not null;

  update public.rounds r set status = 'submitting'
  where r.id = (
      select n.id from public.rounds n
      where n.group_id = gid and n.status = 'upcoming'
      order by n.round_number
      limit 1
    )
    -- Rounds are played in order, one at a time.
    and not exists (
      select 1 from public.rounds e
      where e.group_id = gid
        and e.round_number < r.round_number
        and e.status <> 'finished'
    );
end;
$$;

-- When a round finishes: open the next one, or first let the winner pick its category.
create or replace function public.start_next_round()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  g public.groups;
  nxt public.rounds;
  winners uuid[];
begin
  select * into g from public.groups where id = new.group_id;
  select * into nxt from public.rounds
  where group_id = new.group_id and status = 'upcoming'
  order by round_number
  limit 1;

  if g.winner_picks_category and nxt.id is not null then
    winners := public.round_winners(new.id);
    if cardinality(winners) > 0 then
      update public.groups
      set category_choosers = winners,
          category_choose_by = now() + public.category_pick_window()
      where id = new.group_id;
      perform public.send_push(
        winners,
        g.name,
        format('You won round %s! Pick the category for round %s in the next 24 hours.',
          new.round_number, nxt.round_number),
        '/group/' || new.group_id
      );
      return new;
    end if;
  end if;

  perform public.open_next_round(new.group_id);
  return new;
end;
$$;

-- A round winner picks the next round's category, which opens it. Pass null
-- (or the planned category) to keep the host's plan.
create or replace function public.choose_next_category(gid uuid, chosen text)
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  g public.groups;
  nxt public.rounds;
  cat text := nullif(trim(coalesce(chosen, '')), '');
begin
  select * into g from public.groups where id = gid for update;
  if g.id is null or not public.is_group_member(gid) then
    raise exception 'You are not in this league';
  end if;
  if not (auth.uid() = any (g.category_choosers)) then
    raise exception 'It''s not your turn to pick the category';
  end if;
  if cat is not null and char_length(cat) > 120 then
    raise exception 'Keep the category to 120 characters';
  end if;

  select * into nxt from public.rounds
  where group_id = gid and status = 'upcoming'
  order by round_number
  limit 1
  for update;
  if nxt.id is null then
    update public.groups set category_choosers = '{}', category_choose_by = null where id = gid;
    raise exception 'There are no rounds left to pick a category for';
  end if;

  if cat is not null then
    update public.rounds set category = cat where id = nxt.id;
  end if;
  perform public.open_next_round(gid);
  return nxt.id;
end;
$$;

-- Whenever a round opens (a winner picked, the host started it, or time ran
-- out), nobody is picking any more.
create or replace function public.clear_category_pick()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  update public.groups
  set category_choosers = '{}', category_choose_by = null
  where id = new.group_id and category_choose_by is not null;
  return new;
end;
$$;

create or replace trigger on_round_opened_clear_category_pick
  after update of status on public.rounds
  for each row
  when (new.status = 'submitting' and old.status is distinct from 'submitting')
  execute function public.clear_category_pick();

-- The timers also open rounds whose winner ran out of time or left the league.
create or replace function public.move_rounds_past_deadline(gid uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  waiting uuid;
begin
  update public.rounds r set status = 'voting'
  where (gid is null or r.group_id = gid)
    and r.status = 'submitting'
    and r.submit_deadline <= now()
    and (select count(*) from public.submissions s where s.round_id = r.id) >= 2;

  update public.rounds r set status = 'finished'
  where (gid is null or r.group_id = gid)
    and r.status = 'voting'
    and r.vote_deadline <= now();

  for waiting in
    select g.id from public.groups g
    where (gid is null or g.id = gid)
      and g.category_choose_by is not null
      and (
        g.category_choose_by <= now()
        or not exists (
          select 1 from public.group_members m
          where m.group_id = g.id and m.user_id = any (g.category_choosers)
        )
      )
  loop
    perform public.open_next_round(waiting);
  end loop;
end;
$$;

revoke execute on function public.round_song_points(uuid) from public, anon, authenticated;
revoke execute on function public.round_winners(uuid) from public, anon, authenticated;
revoke execute on function public.open_next_round(uuid) from public, anon, authenticated;
revoke execute on function public.start_next_round() from public, anon, authenticated;
revoke execute on function public.clear_category_pick() from public, anon, authenticated;
revoke execute on function public.move_rounds_past_deadline(uuid) from public, anon, authenticated;
revoke execute on function public.choose_next_category(uuid, text) from public, anon;
grant execute on function public.choose_next_category(uuid, text) to authenticated;
