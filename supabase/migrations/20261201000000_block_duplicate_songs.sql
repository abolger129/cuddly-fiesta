-- The Gauntlet: no two players can pick the exact same song in a round
--
-- Exact same song means the same Spotify track, or the same YouTube video for
-- songs that aren't on Spotify. Picking a song from the same album or by the
-- same artist (or a different Spotify version of the same song) is still only
-- a heads-up, as before.
--
-- The block only applies while a round is taking picks, so finished rounds,
-- including imported old rounds that had the same song twice, are left alone.
-- The message never says who picked it.
--
-- Safe to run more than once. Run after 20261029030000_who_submitted_and_duplicates.

-- The 11-character video id from a YouTube link, or null if there isn't one.
create or replace function public.youtube_video_id(url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    substring(url from '[?&]v=([A-Za-z0-9_-]{11})'),
    substring(url from '(?:youtu\.be/|/shorts/|/embed/|/live/|/v/)([A-Za-z0-9_-]{11})')
  );
$$;

-- Whether someone other than `me` already picked this exact song in the round.
create or replace function public.exact_song_taken(
  rid uuid,
  me uuid,
  track_id text,
  video_url text
)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.submissions s
    where s.round_id = rid
      and s.user_id is distinct from me
      and (
        (nullif(track_id, '') is not null and s.spotify_track_id = track_id)
        or (
          public.youtube_video_id(video_url) is not null
          and public.youtube_video_id(s.youtube_url) = public.youtube_video_id(video_url)
        )
      )
  );
$$;

revoke execute on function public.exact_song_taken(uuid, uuid, text, text) from public, anon, authenticated;

create or replace function public.check_duplicate_song()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.rounds r where r.id = new.round_id and r.status = 'submitting'
  ) then
    return new;
  end if;

  -- Two players picking the same song at the same moment: make the second wait
  -- for the first so it sees the first pick.
  perform pg_advisory_xact_lock(hashtext('pick:' || new.round_id::text));

  if public.exact_song_taken(new.round_id, new.user_id, new.spotify_track_id, new.youtube_url) then
    raise exception 'Someone already picked this exact song this round. Pick a different song.'
      using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists check_duplicate_song on public.submissions;
create trigger check_duplicate_song
  before insert or update of spotify_track_id, youtube_url, round_id on public.submissions
  for each row execute function public.check_duplicate_song();

-- similar_picks now also says whether it's the exact same song (which can't be
-- submitted), and takes the YouTube link for songs that aren't on Spotify.
-- same_song stays true for any version of the same song (same title and artist).
drop function if exists public.similar_picks(uuid, text, text, text, text);
drop function if exists public.similar_picks(uuid, text, text, text, text, text);

create function public.similar_picks(
  rid uuid,
  title text,
  artists text,
  track_id text default null,
  album_id text default null,
  youtube_url text default null
)
returns table (
  exact_song boolean,
  same_song boolean,
  same_album boolean,
  same_artists text[]
)
language plpgsql
stable
security definer set search_path = ''
as $$
declare
  my_title text := public.normalize_title(title);
  exact boolean;
begin
  if not exists (
    select 1 from public.rounds r
    where r.id = rid and r.status = 'submitting' and public.is_group_member(r.group_id)
  ) then
    return query select false, false, false, '{}'::text[];
    return;
  end if;

  exact := public.exact_song_taken(rid, auth.uid(), track_id, youtube_url);

  return query
  with others as (
    select s.*
    from public.submissions s
    where s.round_id = rid and s.user_id <> auth.uid()
  ),
  mine as (
    select * from public.credited_artists(artists)
  ),
  -- Your credited artists that someone else's song also credits, as you typed them.
  shared as (
    select distinct m.name
    from mine m
    where exists (
      select 1 from others o, public.credited_artists(o.artist_name) c
      where c.normalized = m.normalized
    )
  )
  select
    exact,
    exact or exists (
      select 1 from others o
      where (track_id is not null and o.spotify_track_id = track_id)
         or (
           my_title <> ''
           and public.normalize_title(o.track_name) = my_title
           and exists (
             select 1 from public.credited_artists(o.artist_name) c
             where c.normalized in (select normalized from mine)
           )
         )
    ),
    exists (
      select 1 from others o
      where album_id is not null and o.spotify_album_id = album_id
    ),
    coalesce((select array_agg(sh.name order by sh.name) from shared sh), '{}'::text[]);
end;
$$;

grant execute on function public.similar_picks(uuid, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
