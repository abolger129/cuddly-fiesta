import { votesBySong, type ScoringRules } from './scoring.ts';
import type { Ranking, Submission } from './types.ts';

/**
 * Who handed whose songs their points. One link per voter and song owner:
 * the points the voter gave the owner's songs, over the rounds where the
 * voter ranked one of the owner's songs. Raw points from the voter's own
 * ranking, before any "no vote, no points" or pandering rules.
 */
export type FanLink = { voterId: string; ownerId: string; points: number; rounds: number };

export type Fan = { userId: string; points: number; rounds: number };

export type Fans = {
  /** Gave this player's songs the most points per round. */
  biggestFan: Fan | null;
  /** The player whose songs this player gave the most points per round. */
  biggestFanOf: Fan | null;
  /** Gave this player's songs the fewest points per round. */
  nemesis: Fan | null;
};

/** Pass finished rounds' rankings and submissions only. */
export function fanLinks(rankings: Ranking[], submissions: Submission[], rules: ScoringRules): FanLink[] {
  const ownerOf = new Map(submissions.map((s) => [s.id, s.user_id]));
  const links = new Map<string, FanLink & { roundIds: Set<string> }>();
  for (const roundRankings of groupBy(rankings, (r) => r.round_id).values()) {
    const roundId = roundRankings[0].round_id;
    for (const [submissionId, votes] of votesBySong(roundRankings, rules)) {
      const ownerId = ownerOf.get(submissionId);
      if (!ownerId) continue;
      for (const { voter_id: voterId, points } of votes) {
        if (voterId === ownerId) continue;
        const key = `${voterId}|${ownerId}`;
        const link = links.get(key) ?? { voterId, ownerId, points: 0, rounds: 0, roundIds: new Set<string>() };
        link.points += points;
        link.roundIds.add(roundId);
        link.rounds = link.roundIds.size;
        links.set(key, link);
      }
    }
  }
  return [...links.values()].map(({ roundIds: _, ...link }) => link);
}

/** Links from several leagues, each scored by its own rules, added together. */
export function mergeLinks(perLeague: FanLink[][]): FanLink[] {
  const merged = new Map<string, FanLink>();
  for (const link of perLeague.flat()) {
    const key = `${link.voterId}|${link.ownerId}`;
    const m = merged.get(key);
    merged.set(key, m ? { ...m, points: m.points + link.points, rounds: m.rounds + link.rounds } : { ...link });
  }
  return [...merged.values()];
}

/** Points per round, the fair way to compare players who skipped different rounds. */
export const perRound = (l: { points: number; rounds: number }) => l.points / l.rounds;

/**
 * Pick the link with the most (or fewest) points per round. Links covering
 * fewer than half the most rounds anyone has (and at least two) are left out, so somebody who
 * played once can't be your biggest fan.
 */
function pick(links: FanLink[], userIdOf: (l: FanLink) => string, best: 'most' | 'fewest'): Fan | null {
  const mostRounds = Math.max(0, ...links.map((l) => l.rounds));
  const enough = links.filter((l) => l.rounds >= Math.min(mostRounds, Math.max(2, Math.ceil(mostRounds / 2))));
  if (enough.length < 2) return null;
  const sign = best === 'most' ? 1 : -1;
  const [top] = [...enough].sort(
    (a, b) => sign * (perRound(b) - perRound(a)) || sign * (b.points - a.points) || userIdOf(a).localeCompare(userIdOf(b))
  );
  return { userId: userIdOf(top), points: top.points, rounds: top.rounds };
}

export function fansOf(links: FanLink[], userId: string): Fans {
  const given = links.filter((l) => l.voterId === userId);
  const received = links.filter((l) => l.ownerId === userId);
  const biggestFan = pick(received, (l) => l.voterId, 'most');
  const nemesis = pick(received, (l) => l.voterId, 'fewest');
  return {
    biggestFan,
    biggestFanOf: pick(given, (l) => l.ownerId, 'most'),
    // With everyone on the same points there's no nemesis.
    nemesis: nemesis && biggestFan && nemesis.userId !== biggestFan.userId ? nemesis : null,
  };
}

/**
 * The most one-sided pair: one player gave the other's songs far more points
 * per round than they got back.
 */
export function unrequitedLove(
  links: FanLink[]
): { fromId: string; toId: string; given: number; gotBack: number } | null {
  const byKey = new Map(links.map((l) => [`${l.voterId}|${l.ownerId}`, l]));
  let best: { gap: number; from: FanLink; back: FanLink } | null = null;
  for (const from of links) {
    const back = byKey.get(`${from.ownerId}|${from.voterId}`);
    if (!back || from.rounds < 2 || back.rounds < 2) continue;
    const gap = perRound(from) - perRound(back);
    if (gap > 0 && (!best || gap > best.gap)) best = { gap, from, back };
  }
  return best
    ? { fromId: best.from.voterId, toId: best.from.ownerId, given: best.from.points, gotBack: best.back.points }
    : null;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return groups;
}
