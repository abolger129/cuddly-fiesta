import type { SimilarPicks, Submission } from '@/lib/types';

export type PickedSong = Pick<
  Submission,
  'track_name' | 'artist_name' | 'spotify_track_id' | 'spotify_album_id' | 'album_name' | 'youtube_url'
>;

/** Shown when someone else already picked this exact song: it can't be submitted. Never says who. */
export const EXACT_SONG_TAKEN = 'Someone already picked this exact song this round. Pick a different song.';

/** Whether someone else already picked this exact song (same Spotify track or YouTube video). */
export function isExactSongTaken(similar: SimilarPicks | null): boolean {
  return similar?.exact_song === true;
}

/**
 * Shown when the league allows one song per artist and someone else already
 * picked one of this song's artists: it can't be submitted. Never says who.
 */
export function artistTakenMessage(similar: SimilarPicks | null, oneSongPerArtist: boolean): string | null {
  if (!oneSongPerArtist || !similar?.same_artists.length) return null;
  return `Someone already picked a song by ${joinNames(similar.same_artists)} this round, and this league allows one song per artist. Pick a different artist.`;
}

/** The heads-up shown before submitting, or null if nothing matched. */
export function describeSimilarPicks(similar: SimilarPicks | null, song: Pick<PickedSong, 'album_name'>): string | null {
  if (!similar) return null;
  if (similar.exact_song) return EXACT_SONG_TAKEN;
  if (similar.same_song) return 'Someone already picked another version of this song this round.';
  const lines: string[] = [];
  if (similar.same_album) {
    lines.push(`Someone already picked a song from ${song.album_name ? song.album_name : 'this album'}.`);
  }
  if (similar.same_artists.length) {
    lines.push(`Someone already picked a song by ${joinNames(similar.same_artists)}.`);
  }
  return lines.length ? lines.join(' ') : null;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
