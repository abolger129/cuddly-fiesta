import { maskBlocked } from '@/lib/blocking';
import { check } from '@/lib/db';
import { isPastDeadline } from '@/lib/deadlines';
import { closeExpiredRounds, loadPanderingCalls, profilesOf, withGroupDefaults, withRoundDefaults } from '@/lib/group-data';
import { loadBlockedIds } from '@/lib/safety';
import type { PanderingCalls, VoteSoFar } from '@/lib/scoring';
import type { PickedSong } from '@/lib/similar-picks';
import { supabase } from '@/lib/supabase';
import { PROFILE_FIELDS } from '@/lib/types';
import type { DraftCopy } from '@/lib/vote-draft';
import { loadServerVotingDraft } from '@/lib/vote-draft-sync';
import type {
  Group,
  Guess,
  Profile,
  Ranking,
  Round,
  RoundProgress,
  RoundSong,
  SimilarPicks,
  SongComment,
  Submission,
} from '@/lib/types';

export type RoundDetails = {
  round: Round;
  group: Group;
  progress: RoundProgress;
  mySubmission: Submission | null;
  /** Every song in the round, once voting has started. Who picked them is hidden. */
  songs: RoundSong[];
  /** Your saved ranking (while voting) or everyone's (once finished). */
  rankings: Ranking[];
  /** Who picked what, once the round is finished. */
  submissions: Submission[];
  /** Your saved guesses (while voting) or everyone's (once finished). */
  guesses: Guess[];
  members: Profile[];
  /** Your own comments (while voting) or everyone's (once finished). */
  comments: SongComment[];
  /** Players you blocked. Their names and avatars are already hidden in members. */
  blockedIds: Set<string>;
  /** Who has picked a song so far, while songs are being picked. Null if that can't be loaded. */
  submittedIds: Set<string> | null;
  /**
   * The votes in so far while ranking is open, without who cast them. Only for
   * players who have ranked or who are sitting the round out; empty otherwise.
   */
  votesSoFar: VoteSoFar[];
  /**
   * While ranking is open: each player who picked a song, and whether they've
   * ranked yet (never how). Null if that can't be loaded.
   */
  voterStatus: Map<string, boolean> | null;
  /** While voting: the songs you called pandering. */
  myPanderingCalls: string[];
  /** Once finished: how many players called each song pandering. */
  pandering: PanderingCalls;
  /** Once finished: who called each song pandering, by song id. Empty before that migration runs. */
  panderingCallers: Map<string, string[]>;
  /** You're watching this league, not playing in it: the screen is read only. */
  spectating: boolean;
  /** While voting, before you lock in: your draft saved to your account, if any. */
  serverDraft: DraftCopy | null;
};

const NO_PROGRESS: RoundProgress = {
  member_count: 0,
  submitted_count: 0,
  voter_count: 0,
  ranked_count: 0,
  has_submitted: false,
  has_ranked: false,
};

/** Whether you play in this league (rather than watch it). */
async function isPlayerIn(groupId: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('group_members')
    .select('user_id')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .maybeSingle();
  return !!data;
}

export async function loadRoundDetails(roundId: string, userId: string): Promise<RoundDetails> {
  const fetchRound = () =>
    supabase.from('rounds').select('*').eq('id', roundId).single().then(check<Round>).then(withRoundDefaults);
  let round = await fetchRound();
  // Time is up: move the round on now rather than waiting for the scheduled job.
  // Only players can do this; spectators wait for the scheduled job.
  if (
    isPastDeadline(round, new Date()) &&
    (await isPlayerIn(round.group_id, userId)) &&
    (await closeExpiredRounds(round.group_id))
  ) {
    round = await fetchRound();
  }

  const [
    group,
    progressRows,
    mySubmission,
    songs,
    rankings,
    submissions,
    memberRows,
    guesses,
    comments,
    blockedIds,
    submitters,
    votesSoFar,
    voterStatus,
    myPanderingCalls,
    pandering,
    panderingCallers,
    serverDraft,
  ] = await Promise.all([
      supabase.from('groups').select('*').eq('id', round.group_id).single().then(check<Group>).then(withGroupDefaults),
      supabase.rpc('round_progress', { rid: roundId }).then(check<RoundProgress[]>),
      supabase
        .from('submissions')
        .select('*')
        .eq('round_id', roundId)
        .eq('user_id', userId)
        .maybeSingle()
        .then(check<Submission | null>),
      supabase.rpc('round_songs', { rid: roundId }).then(check<RoundSong[]>),
      supabase.from('rankings').select('*').eq('round_id', roundId).then(check<Ranking[]>),
      round.status === 'finished'
        ? supabase.from('submissions').select('*').eq('round_id', roundId).then(check<Submission[]>)
        : Promise.resolve([]),
      supabase
        .from('group_members')
        .select(`profiles (${PROFILE_FIELDS})`)
        .eq('group_id', round.group_id)
        .then(check<{ profiles: Profile | null }[]>),
      supabase.from('guesses').select('*').eq('round_id', roundId).then(check<Guess[]>),
      supabase
        .from('song_comments')
        .select('round_id, submission_id, voter_id, body')
        .eq('round_id', roundId)
        .order('created_at')
        .then(check<SongComment[]>),
      loadBlockedIds(),
      // Shown as a nice-to-have: if this fails the screen falls back to a count.
      round.status === 'submitting'
        ? supabase.rpc('round_submitters', { rid: roundId }).then(({ data, error }) =>
            error ? null : (data as { user_id: string }[])
          )
        : Promise.resolve(null),
      round.status === 'voting'
        ? // Also a nice-to-have: without it the screen just leaves out the points so far.
          supabase.rpc('round_votes_so_far', { rid: roundId }).then(({ data, error }) =>
            error ? [] : (data as VoteSoFar[])
          )
        : Promise.resolve([]),
      // Nice-to-have too: without it the screen just shows the count.
      round.status === 'voting'
        ? supabase.rpc('round_voter_status', { rid: roundId }).then(({ data, error }) =>
            error ? null : (data as { user_id: string; has_ranked: boolean }[])
          )
        : Promise.resolve(null),
      // Best effort: before the pandering migration runs there are no calls.
      round.status === 'voting'
        ? supabase
            .from('pandering_calls')
            .select('submission_id')
            .eq('round_id', roundId)
            .eq('voter_id', userId)
            .then(({ data, error }) => (error || !data ? [] : (data as { submission_id: string }[]).map((c) => c.submission_id)))
        : Promise.resolve([] as string[]),
      round.status === 'finished' ? loadPanderingCalls([roundId]) : Promise.resolve(new Map<string, number>()),
      round.status === 'finished' ? loadPanderingCallers(roundId) : Promise.resolve(new Map<string, string[]>()),
      round.status === 'voting' ? loadServerVotingDraft(roundId, userId) : Promise.resolve(null),
    ]);

  const members = profilesOf(memberRows);
  // Spectators can see the round but aren't in the players list.
  const spectating = !members.some((m) => m.id === userId);

  return {
    round,
    group,
    progress: progressRows[0] ?? NO_PROGRESS,
    mySubmission,
    songs,
    rankings,
    submissions,
    guesses,
    members: maskBlocked(members, blockedIds),
    comments,
    blockedIds,
    submittedIds: submitters ? new Set(submitters.map((s) => s.user_id)) : null,
    votesSoFar,
    voterStatus: voterStatus ? new Map(voterStatus.map((v) => [v.user_id, v.has_ranked])) : null,
    myPanderingCalls,
    pandering,
    panderingCallers,
    spectating,
    serverDraft,
  };
}

/**
 * Asks the database whether someone else this round already picked this exact
 * song, another version of it, a song from its album, or a song by one of its
 * artists. Only what matched
 * comes back, never who picked it. If the check can't run, it says nothing
 * matched so the pick still goes through.
 */
export async function findSimilarPicks(roundId: string, song: PickedSong): Promise<SimilarPicks | null> {
  const { data, error } = await supabase.rpc('similar_picks', {
    rid: roundId,
    title: song.track_name,
    artists: song.artist_name,
    track_id: song.spotify_track_id ?? null,
    album_id: song.spotify_album_id ?? null,
    youtube_url: song.youtube_url ?? null,
  });
  if (error || !Array.isArray(data)) return null;
  return (data[0] as SimilarPicks | undefined) ?? null;
}

/**
 * Who called each song pandering in a finished round. Best effort: before the
 * migration that reveals callers runs, this is empty and results show counts only.
 */
async function loadPanderingCallers(roundId: string): Promise<Map<string, string[]>> {
  const { data, error } = await supabase.rpc('pandering_callers', { rid: roundId });
  const callers = new Map<string, string[]>();
  if (error || !Array.isArray(data)) return callers;
  for (const c of data as { submission_id: string; voter_id: string }[]) {
    callers.set(c.submission_id, [...(callers.get(c.submission_id) ?? []), c.voter_id]);
  }
  return callers;
}
