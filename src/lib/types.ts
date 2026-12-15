export type RoundStatus = 'upcoming' | 'submitting' | 'voting' | 'finished';

export type Profile = {
  id: string;
  display_name: string;
  /** The player's hand-drawn avatar, as SVG path data on a 100 by 100 canvas. */
  avatar_doodle?: string | null;
  /** The circle behind the doodle, as #RRGGBB. Null means the player's name color. */
  avatar_bg?: string | null;
  /** The doodle's line color, as #RRGGBB. Null means white. */
  avatar_ink?: string | null;
  /** A sticker on the doodle, such as sunglasses, and where it sits on the 100 unit canvas. */
  avatar_sticker?: string | null;
  avatar_sticker_x?: number | null;
  avatar_sticker_y?: number | null;
};

/** The profile columns screens load for names and avatars. */
export const PROFILE_FIELDS =
  'id, display_name, avatar_doodle, avatar_bg, avatar_ink, avatar_sticker, avatar_sticker_x, avatar_sticker_y';

export type Group = {
  id: string;
  name: string;
  invite_code: string;
  /** Code friends enter to watch the league as spectators. Missing until the migration runs. */
  spectator_code?: string;
  created_by: string;
  total_rounds: number;
  /** Max points: each voter's favourite gets N, counting down. null: every ranked song scores. */
  points_cap: number | null;
  /** Each voter's last-place song loses a point. */
  downvotes: boolean;
  /** Songs ranked below the max keep counting down into the negatives instead of getting 0. */
  negative_points: boolean;
  /** A player who picks a song but doesn't vote gets 0 points for that round. Missing until the migration runs. */
  no_vote_no_points?: boolean;
  /** Hours to pick a song once a round opens. null means no timer. */
  submit_hours: number | null;
  /** Hours to rank once ranking starts. null means no timer. */
  vote_hours: number | null;
  /** Players can guess who picked each song for bonus points. */
  guessing_enabled: boolean;
  created_at: string;
  playlist_url: string | null;
  /** Artists nobody can pick in any round of this league. */
  banned_artists: string[];
  /** Minutes a round waits after a nudge before it can be nudged again. null: nudges are off. */
  nudge_cooldown_minutes: number | null;
  /** Faster nudges when few players are left: [{ left: 1, minutes: 1 }, { left: 5, minutes: 15 }]. */
  nudge_tiers: { left: number; minutes: number }[];
  /** When a round finishes, its winner picks the next round's category. */
  winner_picks_category: boolean;
  /** Only one song per artist each round: nobody can pick an artist someone else already picked. */
  one_song_per_artist: boolean;
  /** Pandering calls each voter gets per round (1 to 5). null: pandering calls are off. */
  pandering_calls: number | null;
  /** Who may pick the next round's category right now (more than one on a tie). Empty: nobody is picking. */
  category_choosers: string[];
  /** When the winner's pick runs out and the next round opens with the planned category. */
  category_choose_by: string | null;
};

export type Round = {
  id: string;
  group_id: string;
  round_number: number;
  category: string;
  /** What the category means and how to judge it. Optional. */
  description?: string | null;
  status: RoundStatus;
  playlist_url: string | null;
  submit_deadline: string | null;
  vote_deadline: string | null;
  last_nudged_at: string | null;
  /** Artists nobody can pick in this round, on top of the league's. */
  banned_artists: string[];
};

export type Submission = {
  id: string;
  round_id: string;
  user_id: string;
  spotify_track_id: string | null;
  /** Set only for songs that aren't on Spotify. */
  youtube_url: string | null;
  track_name: string;
  artist_name: string;
  album_art_url: string | null;
  /** Spotify picks only, so a second song from the same album can be spotted. */
  spotify_album_id?: string | null;
  album_name?: string | null;
  /** The song's place in the round, shuffled once when ranking opens. */
  play_order?: number | null;
};

/** A song as shown for ranking: who picked it is hidden. */
export type RoundSong = Omit<Submission, 'round_id' | 'user_id'> & {
  is_mine: boolean;
};

export type Ranking = {
  round_id: string;
  voter_id: string;
  submission_id: string;
  position: number;
  /** Exact points from a league imported from another app; used instead of the position's points. */
  imported_points?: number | null;
};

/** A guess at who picked a song. */
export type Guess = {
  round_id: string;
  guesser_id: string;
  submission_id: string;
  guessed_user_id: string;
};

/** A voter's comment on a song. Only your own are visible until the round is finished. */
export type SongComment = {
  round_id: string;
  submission_id: string;
  voter_id: string;
  body: string;
};

/** A player's idea for a future round's category. */
export type CategorySuggestion = {
  id: string;
  group_id: string;
  user_id: string;
  category: string;
  created_at: string;
};

export type RoundProgress = {
  member_count: number;
  submitted_count: number;
  /** Players who picked a song this round. Only they can rank. */
  voter_count: number;
  ranked_count: number;
  has_submitted: boolean;
  has_ranked: boolean;
};

/** What a song you're about to submit has in common with other players' picks. Never who picked them. */
export type SimilarPicks = {
  /** The exact same Spotify track or YouTube video: this can't be submitted. Missing from older databases. */
  exact_song?: boolean;
  /** The same song in any version (same title and artist). */
  same_song: boolean;
  same_album: boolean;
  /** Artists on your song that someone else's song also credits, as your song names them. */
  same_artists: string[];
};
