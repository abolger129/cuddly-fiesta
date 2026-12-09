import { scoreRound, type ScoringRules } from './scoring.ts';
import type { Ranking, Round, Submission } from './types.ts';

export type PickRound = Pick<Round, 'id' | 'group_id' | 'round_number' | 'category' | 'status'>;
export type PickLeague = ScoringRules & { id: string; name: string; created_at: string };

/** One song a player picked, with how it did in its round. */
export type PastPick = {
  submission: Submission;
  round: PickRound;
  points: number;
  /** 1 for the round's top song. Ties share a place. */
  place: number;
  songsInRound: number;
};

export type LeaguePicks = { league: PickLeague; picks: PastPick[] };

export type PlayerPicks = {
  leagues: LeaguePicks[];
  songs: number;
  points: number;
  /** Rounds where this player's song scored the most (ties count). */
  roundWins: number;
};

/**
 * Every song a player picked in finished rounds, grouped by league (newest
 * league first, latest round first). Rounds still being picked or ranked are
 * always left out, so nobody learns who picked what before the reveal.
 */
export function pastPicks(
  playerId: string,
  leagues: PickLeague[],
  rounds: PickRound[],
  submissions: Submission[],
  rankings: Ranking[]
): PlayerPicks {
  const finished = new Map(rounds.filter((r) => r.status === 'finished').map((r) => [r.id, r]));
  const byLeague = new Map<string, PastPick[]>();

  for (const round of finished.values()) {
    const mine = submissions.filter((s) => s.round_id === round.id && s.user_id === playerId);
    if (mine.length === 0) continue;
    const league = leagues.find((l) => l.id === round.group_id);
    if (!league) continue;
    const roundSongs = submissions.filter((s) => s.round_id === round.id);
    const scores = scoreRound(
      rankings.filter((r) => r.round_id === round.id),
      league,
      roundSongs
    );
    const pointsOf = (id: string) => scores.get(id) ?? 0;
    for (const submission of mine) {
      const points = pointsOf(submission.id);
      const place = 1 + roundSongs.filter((s) => pointsOf(s.id) > points).length;
      const picks = byLeague.get(league.id) ?? [];
      picks.push({ submission, round, points, place, songsInRound: roundSongs.length });
      byLeague.set(league.id, picks);
    }
  }

  const result = [...byLeague.entries()]
    .map(([id, picks]) => ({
      league: leagues.find((l) => l.id === id)!,
      picks: picks.sort((a, b) => b.round.round_number - a.round.round_number),
    }))
    .sort((a, b) => b.league.created_at.localeCompare(a.league.created_at));
  const all = result.flatMap((l) => l.picks);
  return {
    leagues: result,
    songs: all.length,
    points: all.reduce((sum, p) => sum + p.points, 0),
    roundWins: all.filter((p) => p.place === 1 && p.songsInRound > 1).length,
  };
}

/** "1st", "2nd", "3rd", "11th" and so on. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}
