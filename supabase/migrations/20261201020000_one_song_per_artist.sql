-- The Gauntlet: host setting to allow only one song per artist each round
--
-- Off by default. When the host turns it on, a player can't pick a song by an
-- artist someone else already picked this round. Artists are matched the same
-- way as the "Heads up" warning and banned artists: every credited artist
-- counts, so "A feat. B" shares an artist with a song by B.
--
-- Like the exact-song block, it only applies while a round is taking picks,
-- so finished and imported rounds are left alone, and it never says who
-- picked the artist. Turning it on mid-round doesn't remove picks already in.
--
-- Safe to run more than once. Run after 20261201000000_block_duplicate_songs.

alter table public.groups
  add column if not exists one_song_per_artist boolean not null default false;

-- Whether someone other than `me` already picked a song by one of these
-- artists this round.
create or replace function public.artist_taken(rid uuid, me uuid, artists text)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.submissions s,
         public.credited_artists(s.artist_name) theirs,
         public.credited_artists(artists) mine
    where s.round_id = rid
      and s.user_id is distinct from me
      and theirs.normalized = mine.normalized
  );
$$;

revoke execute on function public.artist_taken(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.check_duplicate_song()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  per_artist boolean;
begin
  select g.one_song_per_artist into per_artist
  from public.rounds r join public.groups g on g.id = r.group_id
  where r.id = new.round_id and r.status = 'submitting';

  if not found then
    return new;
  end if;

  -- Two players picking at the same moment: make the second wait for the
  -- first so it sees the first pick.
  perform pg_advisory_xact_lock(hashtext('pick:' || new.round_id::text));

  if public.exact_song_taken(new.round_id, new.user_id, new.spotify_track_id, new.youtube_url) then
    raise exception 'Someone already picked this exact song this round. Pick a different song.'
      using errcode = 'unique_violation';
  end if;

  if per_artist and public.artist_taken(new.round_id, new.user_id, new.artist_name) then
    raise exception 'Someone already picked a song by this artist this round, and this league allows one song per artist. Pick a different artist.'
      using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

-- Also check when a pick's artist changes.
drop trigger if exists check_duplicate_song on public.submissions;
create trigger check_duplicate_song
  before insert or update of spotify_track_id, youtube_url, artist_name, round_id on public.submissions
  for each row execute function public.check_duplicate_song();

notify pgrst, 'reload schema';
