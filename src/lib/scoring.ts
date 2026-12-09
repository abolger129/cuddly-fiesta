import type { Group, Guess, Ranking, Submission } from './types';

/**
 * Scoring rules live here so they are easy to change.
 *
 * Each voter ranks every song except their own, favourite first. With the
 * default rules a song in position p out of n ranked songs gets n - p + 1
 * points from that voter, so their favourite gets the most and their last
 * pick gets 1.
 *
 * The host can change this in three ways:
 * - Max points: the voter's favourite gets N points, the next N - 1, and so
 *   on down to 1. With fewer than N songs ranked, the favourite gets as many
 *   points as there are songs, as with the default rules.
 * - Below the max: songs ranked lower than the ones that score either get 0
 *   (the default), or keep counting down into the negatives (0, -1, -2...).
 * - Downvotes: the voter's last-place song loses a point instead of gaining
 *   one, and the songs above it score as if it weren't there. Needs at least
 *   two songs to rank. Ignored when songs below the max go negative, since the
 *   bottom songs already lose points then.
 *
 * Votes copied in from a league imported from another app keep that app's
 * exact points (imported_points), whatever their position.
 *
 * No vote, no points (groups.no_vote_no_points, on for leagues made from
 * December 2026): a player who picked a song but cast no votes in a round gets
 * 0 points for that song. Rounds imported from another app keep their points
 * as they were. Mirrors round_song_points in the database.
 *
 * Pandering calls (groups.pandering_calls, the calls each voter gets per
 * round, or null when off): a song called pandering by at least half of the
 * players who ranked it has its points halved, rounded down. Negative totals
 * stay as they are, so halving never helps. Pass the calls per song id (from
 * pandering_tallies) to scoreRound and leaderboard. Mirrors round_song_points.
 *
 * In groups with guessing turned on, each correct guess at who picked a song
 * earns the guesser GUESS_BONUS_POINTS (one point).
 */
export const GUESS_BONUS_POINTS = 1;

/** A league's ranking rules. */
export type ScoringRules = Pick<Group, 'points_cap' | 'downvotes' | 'negative_points'> &
  Partial<Pick<Group, 'no_vote_no_points'>>;

export const DEFAULT_RULES: ScoringRules = { points_cap: null, downvotes: false, negative_points: false };

/** Highest max points a host can pick. Matches the check in the database. */
export const MAX_POINTS_LIMIT = 20;

export function pointsForPosition(
  position: number,
  songsRanked: number,
  rules: ScoringRules = DEFAULT_RULES
): number {
  if (rules.negative_points) {
    const top = Math.min(rules.points_cap ?? songsRanked, songsRanked);
    return top - position + 1;
  }
  const downvote = rules.downvotes && songsRanked >= 2;
  if (downvote && position === songsRanked) return -1;
  const scoringSlots = downvote ? songsRanked - 1 : songsRanked;
  const top = Math.min(rules.points_cap ?? scoringSlots, scoringSlots);
  return position <= top ? top - position + 1 : 0;
}

/** Pandering calls per submission id, from voters who locked in their ranking. */
export type PanderingCalls = Map<string, number>;

/** Whether enough of a song's voters called it pandering to halve its points. */
export function isPandering(calls: number, voters: number): boolean {
  return calls > 0 && calls * 2 >= voters;
}

/** A pandering song's points: halved and rounded down. Negative totals are left alone. */
export function halvePoints(points: number): number {
  return points > 0 ? Math.floor(points / 2) : points;
}

/** A short description of the rules, for showing to players. */
export function describeRules(rules: ScoringRules): string {
  const cap = rules.points_cap;
  if (!cap) {
    const points = 'Every song you rank scores: your favourite gets the most points, your last pick gets 1.';
    return rules.downvotes ? `${points} Your last-place song loses a point.` : points;
  }
  const top = `Your favourite gets ${cap} ${cap === 1 ? 'point' : 'points'}${cap > 1 ? ', then it counts down by 1' : ''}.`;
  if (rules.negative_points) return `${top} Songs ranked lower keep counting down: 0, then -1, -2 and so on.`;
  const points = `${top} Songs ranked below your top ${cap === 1 ? 'pick' : cap} get 0.`;
  return rules.downvotes ? `${points} Your last-place song loses a point.` : points;
}

/** The points one voter gave one song. */
export type SongVote = { voter_id: string; points: number };

/**
 * Who gave each song how many points in one round, per submission id, most
 * points first. Only for finished rounds: before that nobody may see who voted
 * for what.
 */
export function votesBySong(rankings: Ranking[], rules: ScoringRules = DEFAULT_RULES): Map<string, SongVote[]> {
  const songsRankedByVoter = new Map<string, number>();
  for (const r of rankings) {
    songsRankedByVoter.set(r.voter_id, (songsRankedByVoter.get(r.voter_id) ?? 0) + 1);
  }

  const votes = new Map<string, SongVote[]>();
  for (const r of rankings) {
    const n = songsRankedByVoter.get(r.voter_id) ?? 0;
    const points = r.imported_points ?? pointsForPosition(r.position, n, rules);
    votes.set(r.submission_id, [...(votes.get(r.submission_id) ?? []), { voter_id: r.voter_id, points }]);
  }
  for (const list of votes.values()) list.sort((a, b) => b.points - a.points);
  return votes;
}

/**
 * The players who picked a song in a round but cast no votes in it, so their
 * song scores nothing. Pass one round's rankings; submissions from other
 * rounds are ignored. Empty for rounds imported from another app, and for
 * rounds nobody has voted in yet.
 */
export function nonVoters(
  rankings: Pick<Ranking, 'round_id' | 'voter_id' | 'imported_points'>[],
  submissions: Pick<Submission, 'round_id' | 'user_id'>[]
): Set<string> {
  if (rankings.length === 0 || rankings.some((r) => r.imported_points != null)) return new Set();
  const roundId = rankings[0].round_id;
  const voted = new Set(rankings.map((r) => r.voter_id));
  return new Set(submissions.filter((s) => s.round_id === roundId && !voted.has(s.user_id)).map((s) => s.user_id));
}

/**
 * Points per submission id for one round. When the league plays "no vote, no
 * points", pass the round's submissions so songs picked by players who didn't
 * vote get 0. Pass the round's pandering calls to halve pandering songs.
 */
export function scoreRound(
  rankings: Ranking[],
  rules: ScoringRules = DEFAULT_RULES,
  submissions: Pick<Submission, 'id' | 'round_id' | 'user_id'>[] = [],
  pandering: PanderingCalls = new Map()
): Map<string, number> {
  const skipped = rules.no_vote_no_points ? nonVoters(rankings, submissions) : new Set<string>();
  const skippedSongs = new Set(submissions.filter((s) => skipped.has(s.user_id)).map((s) => s.id));
  const points = new Map<string, number>();
  for (const [submissionId, votes] of votesBySong(rankings, rules)) {
    if (skippedSongs.has(submissionId)) {
      points.set(submissionId, 0);
      continue;
    }
    const total = votes.reduce((sum, v) => sum + v.points, 0);
    const halved = isPandering(pandering.get(submissionId) ?? 0, votes.length);
    points.set(submissionId, halved ? halvePoints(total) : total);
  }
  return points;
}

/** One song's place in one voter's ranking, with the voter left out. */
export type VoteSoFar = { submission_id: string; position: number; songs_ranked: number };

/** Points per submission id from the votes in so far, while a round is still being voted on. */
export function scoreVotesSoFar(votes: VoteSoFar[], rules: ScoringRules = DEFAULT_RULES): Map<string, number> {
  const points = new Map<string, number>();
  for (const v of votes) {
    points.set(v.submission_id, (points.get(v.submission_id) ?? 0) + pointsForPosition(v.position, v.songs_ranked, rules));
  }
  return points;
}

/** Bonus points per guesser for correct guesses. */
export function scoreGuesses(
  guesses: Guess[],
  submissions: Pick<Submission, 'id' | 'user_id'>[]
): Map<string, number> {
  const submissionOwner = new Map(submissions.map((s) => [s.id, s.user_id]));
  const points = new Map<string, number>();
  for (const g of guesses) {
    if (submissionOwner.get(g.submission_id) === g.guessed_user_id) {
      points.set(g.guesser_id, (points.get(g.guesser_id) ?? 0) + GUESS_BONUS_POINTS);
    }
  }
  return points;
}

export type Standing = {
  userId: string;
  points: number;
};

/**
 * Total points per player across rounds, highest first. Pass guesses only for
 * groups with guessing turned on, and the pandering calls of the rounds.
 */
export function leaderboard(
  submissions: Pick<Submission, 'id' | 'round_id' | 'user_id'>[],
  rankings: Ranking[],
  memberIds: string[],
  rules: ScoringRules = DEFAULT_RULES,
  guesses: Guess[] = [],
  pandering: PanderingCalls = new Map()
): Standing[] {
  const submissionOwner = new Map(submissions.map((s) => [s.id, s.user_id]));
  const totals = new Map<string, number>(memberIds.map((id) => [id, 0]));

  const rankingsByRound = new Map<string, Ranking[]>();
  for (const r of rankings) {
    rankingsByRound.set(r.round_id, [...(rankingsByRound.get(r.round_id) ?? []), r]);
  }
  for (const roundRankings of rankingsByRound.values()) {
    for (const [submissionId, points] of scoreRound(roundRankings, rules, submissions, pandering)) {
      const owner = submissionOwner.get(submissionId);
      if (owner) totals.set(owner, (totals.get(owner) ?? 0) + points);
    }
  }
  for (const [userId, points] of scoreGuesses(guesses, submissions)) {
    if (totals.has(userId)) totals.set(userId, (totals.get(userId) ?? 0) + points);
  }

  return [...totals]
    .map(([userId, points]) => ({ userId, points }))
    .sort((a, b) => b.points - a.points);
}
