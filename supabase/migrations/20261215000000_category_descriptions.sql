-- The Gauntlet: a description for each round's category
--
-- Anna (2026-12-15): "Can we add a voting criteria/guidelines or just a
-- description for the category so everyone is on the same page when voting".
-- Each round gets an optional description (up to 500 characters) that shows
-- under the category on the round screen, while picking and while ranking.
--
-- The host writes it when planning rounds (or on the round itself, any time
-- before it's finished, through the existing "Group creators can manage
-- rounds" policy). A round winner picking the next category can write one too.
-- Imported and older rounds just have none.
--
-- Safe to run more than once.

alter table public.rounds add column if not exists description text;
alter table public.rounds drop constraint if exists rounds_description_length;
alter table public.rounds add constraint rounds_description_length
  check (description is null or char_length(description) <= 500);

-- Planning rounds: descriptions[i] goes with categories[i]. Apps from before
-- descriptions send none, and then each upcoming category keeps the
-- description it had (matched by lowercase category, like banned artists).
drop function if exists public.set_upcoming_rounds(uuid, text[]);
create or replace function public.set_upcoming_rounds(gid uuid, categories text[], descriptions text[] default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  started int;
  n int := coalesce(array_length(categories, 1), 0);
  kept jsonb;
  kept_notes jsonb;
begin
  if not exists (select 1 from public.groups where id = gid and created_by = auth.uid()) then
    raise exception 'Only the host can change the rounds';
  end if;
  if exists (select 1 from unnest(categories) as c where char_length(trim(c)) not between 1 and 120) then
    raise exception 'Every round needs a category of up to 120 characters';
  end if;
  if descriptions is not null and exists (select 1 from unnest(descriptions) as d where char_length(trim(d)) > 500) then
    raise exception 'Keep each description to 500 characters';
  end if;

  perform 1 from public.rounds where group_id = gid for update;
  select coalesce(max(round_number), 0) into started
  from public.rounds where group_id = gid and status <> 'upcoming';
  if started + n = 0 then
    raise exception 'Add at least one round';
  end if;
  if started + n > 30 then
    raise exception 'A league can have up to 30 rounds';
  end if;

  -- Each upcoming category's bans and description, by lowercase category, before the rounds go.
  select coalesce(jsonb_object_agg(category, bans), '{}') into kept
  from (
    select distinct on (lower(category)) lower(category) as category, to_jsonb(banned_artists) as bans
    from public.rounds
    where group_id = gid and status = 'upcoming' and cardinality(banned_artists) > 0
    order by lower(category), round_number
  ) as b;
  select coalesce(jsonb_object_agg(category, note), '{}') into kept_notes
  from (
    select distinct on (lower(category)) lower(category) as category, description as note
    from public.rounds
    where group_id = gid and status = 'upcoming' and description is not null
    order by lower(category), round_number
  ) as d;

  delete from public.rounds where group_id = gid and status = 'upcoming';
  insert into public.rounds (group_id, round_number, category, banned_artists, description)
  select gid, started + i, trim(categories[i]),
         coalesce(
           array(select jsonb_array_elements_text(kept -> lower(trim(categories[i])))),
           '{}'
         ),
         case
           when descriptions is null then kept_notes ->> lower(trim(categories[i]))
           else nullif(trim(descriptions[i]), '')
         end
  from generate_subscripts(categories, 1) as i;
  update public.groups set total_rounds = started + n where id = gid;
end;
$$;
revoke execute on function public.set_upcoming_rounds(uuid, text[], text[]) from public, anon;
grant execute on function public.set_upcoming_rounds(uuid, text[], text[]) to authenticated;

-- A round winner can describe the category they pick. Keeping the planned
-- category keeps its description; a new category with no description clears it.
drop function if exists public.choose_next_category(uuid, text);
create or replace function public.choose_next_category(gid uuid, chosen text, chosen_description text default null)
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  g public.groups;
  nxt public.rounds;
  cat text := nullif(trim(coalesce(chosen, '')), '');
  note text := nullif(trim(coalesce(chosen_description, '')), '');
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
  if note is not null and char_length(note) > 500 then
    raise exception 'Keep the description to 500 characters';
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
    update public.rounds set category = cat, description = note where id = nxt.id;
  end if;
  perform public.open_next_round(gid);
  return nxt.id;
end;
$$;
revoke execute on function public.choose_next_category(uuid, text, text) from public, anon;
grant execute on function public.choose_next_category(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
