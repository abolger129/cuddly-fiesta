-- The Gauntlet: save voting progress to your account
--
-- Anna (2026-12-10): players said their song order went back to the start
-- when they left the voting screen and came back. Drafts were only kept on
-- the phone, so a reinstall, a second phone, the web app or an app version
-- from before drafts lost them. Now the voting screen also saves your draft
-- (order, comments, guesses, pandering calls, note on your own song) here,
-- every few seconds and when you tap Save progress.
--
-- Drafts are private: only you can read your own. Nothing in them counts
-- until you lock in; locking in (your first rankings row) deletes the draft.
--
-- Safe to run more than once.

create table if not exists public.vote_drafts (
  round_id uuid not null references public.rounds (id) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  draft jsonb not null,
  saved_at timestamptz not null default now(),
  primary key (round_id, voter_id)
);

alter table public.vote_drafts enable row level security;

drop policy if exists "Players see their own vote drafts" on public.vote_drafts;
create policy "Players see their own vote drafts"
  on public.vote_drafts for select to authenticated
  using (voter_id = auth.uid());

drop policy if exists "Players delete their own vote drafts" on public.vote_drafts;
create policy "Players delete their own vote drafts"
  on public.vote_drafts for delete to authenticated
  using (voter_id = auth.uid());

-- Writes go through save_vote_draft, which checks the round is still open
-- and you're in it. Returns when it was saved.
create or replace function public.save_vote_draft(rid uuid, body jsonb)
returns timestamptz
language plpgsql
security definer set search_path = ''
as $$
declare
  saved timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if not exists (
    select 1 from public.rounds r
    where r.id = rid and r.status = 'voting' and public.is_group_member(r.group_id)
  ) then
    raise exception 'This round isn''t open for voting';
  end if;
  if exists (select 1 from public.rankings k where k.round_id = rid and k.voter_id = auth.uid()) then
    raise exception 'Your ranking is already locked in';
  end if;
  if jsonb_typeof(body) <> 'object' or octet_length(body::text) > 100000 then
    raise exception 'That draft is too big to save';
  end if;

  insert into public.vote_drafts (round_id, voter_id, draft, saved_at)
  values (rid, auth.uid(), body, saved)
  on conflict (round_id, voter_id) do update set draft = excluded.draft, saved_at = excluded.saved_at;
  return saved;
end;
$$;
revoke execute on function public.save_vote_draft(uuid, jsonb) from public, anon;
grant execute on function public.save_vote_draft(uuid, jsonb) to authenticated;

-- Locking in clears the draft.
create or replace function public.clear_vote_draft_on_rank()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  delete from public.vote_drafts where round_id = new.round_id and voter_id = new.voter_id;
  return new;
end;
$$;

drop trigger if exists clear_vote_draft_on_rank on public.rankings;
create trigger clear_vote_draft_on_rank
  after insert on public.rankings
  for each row execute function public.clear_vote_draft_on_rank();

notify pgrst, 'reload schema';
