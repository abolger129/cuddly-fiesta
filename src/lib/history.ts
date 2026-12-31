import {
  GUESS_BONUS_POINTS,
  leaderboard,
  scoreGuesses,
  scoreRound,
  votesBySong,
  type PanderingCalls,
  type ScoringRules,
  type Standing,
} from './scoring.ts';
import { fanLinks, unrequitedLove } from './fans.ts';
import type { Guess, Profile, Ranking, Round, Submission } from './types';

/**
 * Looking back at leagues: awards for a finished league, and each player's
 * record across every league you've shared. All worked out from the same
 * finished-round data the leaderboard uses, so the scoring rules apply.
 */

export type LeagueRecord = {
  group: ScoringRules & { id: string; name: string };
  members: Profile[];
  rounds: Pick<Round, 'id' | 'status'>[];
  /** Finished rounds only. */
  submissions: Submission[];
  rankings: Ranking[];
  guesses: Guess[];
  /** Pandering calls per song in finished rounds. Missing or empty: none. */
  pandering?: PanderingCalls;
};

export function isLeagueOver(rounds: Pick<Round, 'status'>[]): boolean {
  return rounds.length > 0 && rounds.every((r) => r.status === 'finished');
}

export function standingsFor(league: LeagueRecord): Standing[] {
  return leaderboard(
    league.submissions,
    league.rankings,
    league.members.map((m) => m.id),
    league.group,
    league.guesses,
    league.pandering
  );
}

/** Place for each player: 1 for the top score, players on the same score share a place. */
export function placesFrom(standings: Standing[]): Map<string, number> {
  return new Map(
    standings.map((s) => [s.userId, 1 + standings.filter((o) => o.points > s.points).length])
  );
}

/**
 * How many places each player moved in the given round, the latest finished one:
 * 2 means up two places, -1 down one. Players on the same score share a place.
 */
export function placeChanges(league: LeagueRecord, latestRoundId: string): Map<string, number> {
  const before = standingsFor({
    ...league,
    submissions: league.submissions.filter((s) => s.round_id !== latestRoundId),
    rankings: league.rankings.filter((r) => r.round_id !== latestRoundId),
    guesses: league.guesses.filter((g) => g.round_id !== latestRoundId),
  });
  const placesBefore = placesFrom(before);
  const placesNow = placesFrom(standingsFor(league));
  return new Map(
    [...placesNow].map(([userId, place]) => [userId, (placesBefore.get(userId) ?? place) - place])
  );
}

export type SongScore = { submission: Submission; points: number };

/** Every song's points in its round, best first. */
export function songScores(league: LeagueRecord): SongScore[] {
  const points = new Map<string, number>();
  for (const roundRankings of groupBy(league.rankings, (r) => r.round_id).values()) {
    for (const [id, p] of scoreRound(roundRankings, league.group, league.submissions, league.pandering)) points.set(id, p);
  }
  return league.submissions
    .map((submission) => ({ submission, points: points.get(submission.id) ?? 0 }))
    .sort((a, b) => b.points - a.points);
}

export type Awards = {
  /** The song that scored the most in its round. */
  bestSong: SongScore | null;
  /** The song voters disagreed on most: loved by some, ranked low by others. */
  mostControversial: Submission | null;
  /** Most right guesses at who picked a song. Only in leagues with guessing. */
  bestGuesser: { userId: string; correct: number } | null;
  /** The two players whose rankings lined up best. agreement is 0 to 1. */
  tasteTwins: { userIds: [string, string]; agreement: number } | null;
  /** The two players whose rankings lined up worst. agreement is 0 to 1. */
  oppositeEars: { userIds: [string, string]; agreement: number } | null;
  /** One player gave the other's songs far more points than they got back. */
  unrequitedLove: { fromId: string; toId: string; given: number; gotBack: number } | null;
  /** Biggest average swing in a player's song points from one round to the next. */
  rollercoaster: { userId: string; averageSwing: number; low: number; high: number } | null;
  /** Rankings closest to how everyone else ranked the songs. agreement is 0 to 1. */
  tastemaker: { userId: string; agreement: number } | null;
  /** Rankings furthest from how everyone else ranked the songs. agreement is 0 to 1. */
  contrarian: { userId: string; agreement: number } | null;
  /** Songs most often guessed right. Only in leagues with guessing. */
  openBook: GuessedRate | null;
  /** Songs least often guessed right. Only in leagues with guessing. */
  undercover: GuessedRate | null;
};

export type GuessedRate = { userId: string; correct: number; guesses: number };

export function leagueAwards(league: LeagueRecord): Awards {
  const scores = songScores(league);
  const bestSong = scores.length && scores[0].points > 0 ? scores[0] : null;

  // How highly each voter rated each song, from 1 (their favourite) to 0 (their last pick).
  const ratings = voterRatings(league.rankings);

  let mostControversial: Submission | null = null;
  let widestSpread = 0;
  for (const s of league.submissions) {
    const values = ratings.filter((r) => r.submissionId === s.id).map((r) => r.rating);
    if (values.length < 2) continue;
    const spread = standardDeviation(values);
    if (spread > widestSpread) {
      widestSpread = spread;
      mostControversial = s;
    }
  }

  let bestGuesser: Awards['bestGuesser'] = null;
  for (const [userId, points] of scoreGuesses(league.guesses, league.submissions)) {
    const correct = points / GUESS_BONUS_POINTS;
    if (!bestGuesser || correct > bestGuesser.correct) bestGuesser = { userId, correct };
  }

  const pairs = pairAgreements(ratings);
  const [tastemaker, contrarian] = bestAndWorst(crowdAgreement(league));
  const [openBook, undercover] = bestAndWorst(guessedRates(league));
  return {
    bestSong,
    mostControversial,
    bestGuesser,
    tasteTwins: pairs.at(0) ?? null,
    oppositeEars: pairs.length > 1 ? pairs.at(-1)! : null,
    unrequitedLove: unrequitedLove(fanLinks(league.rankings, league.submissions, league.group)),
    rollercoaster: rollercoaster(league),
    tastemaker,
    contrarian,
    openBook: openBook && { userId: openBook.userId, correct: openBook.correct, guesses: openBook.guesses },
    undercover: undercover && { userId: undercover.userId, correct: undercover.correct, guesses: undercover.guesses },
  };
}

/** The first and last of a best-first list, or nulls when there aren't two to compare. */
function bestAndWorst<T>(sorted: T[]): [T | null, T | null] {
  return sorted.length < 2 ? [null, null] : [sorted[0], sorted.at(-1)!];
}

/** Only players who took part in at least half as many rounds as the keenest one. */
function enoughRounds<T extends { rounds: number }>(items: T[]): T[] {
  const most = Math.max(0, ...items.map((i) => i.rounds));
  return items.filter((i) => i.rounds >= Math.max(2, Math.ceil(most / 2)));
}

/**
 * How closely each voter's rankings matched everyone else's, averaged over
 * rounds, best first. Each round compares the voter's order with the order
 * the other voters' points put the same songs in.
 */
function crowdAgreement(league: LeagueRecord): { userId: string; agreement: number; rounds: number }[] {
  const totals = new Map<string, { sum: number; rounds: number }>();
  for (const roundRankings of groupBy(league.rankings, (r) => r.round_id).values()) {
    const votes = votesBySong(roundRankings, league.group);
    for (const mine of groupBy(roundRankings, (r) => r.voter_id).values()) {
      if (mine.length < 2) continue;
      const voterId = mine[0].voter_id;
      const others = (id: string) =>
        (votes.get(id) ?? []).filter((v) => v.voter_id !== voterId).reduce((sum, v) => sum + v.points, 0);
      const crowd = rankOrder(mine.map((r) => ({ id: r.submission_id, score: others(r.submission_id) })));
      // Spearman's rank correlation, moved from -1..1 onto 0..1.
      const n = mine.length;
      const squares = mine.reduce((sum, r) => sum + (r.position - crowd.get(r.submission_id)!) ** 2, 0);
      const agreement = Math.min(1, Math.max(0, (1 - (6 * squares) / (n * (n * n - 1)) + 1) / 2));
      const t = totals.get(voterId) ?? { sum: 0, rounds: 0 };
      t.sum += agreement;
      t.rounds += 1;
      totals.set(voterId, t);
    }
  }
  return enoughRounds([...totals].map(([userId, t]) => ({ userId, agreement: t.sum / t.rounds, rounds: t.rounds })))
    .sort((a, b) => b.agreement - a.agreement || a.userId.localeCompare(b.userId));
}

/** 1 for the highest score; tied scores share the average of their places. */
function rankOrder(items: { id: string; score: number }[]): Map<string, number> {
  const places = new Map<string, number>();
  for (const item of items) {
    const above = items.filter((o) => o.score > item.score).length;
    const level = items.filter((o) => o.score === item.score).length;
    places.set(item.id, above + (level + 1) / 2);
  }
  return places;
}

/** How often guesses at each player's songs were right, most often first. */
function guessedRates(league: LeagueRecord): (GuessedRate & { rounds: number })[] {
  const ownerOf = new Map(league.submissions.map((s) => [s.id, s]));
  const rates = new Map<string, GuessedRate & { roundIds: Set<string> }>();
  for (const g of league.guesses) {
    const song = ownerOf.get(g.submission_id);
    if (!song || g.guesser_id === song.user_id) continue;
    const r = rates.get(song.user_id) ?? { userId: song.user_id, correct: 0, guesses: 0, roundIds: new Set<string>() };
    r.guesses += 1;
    if (g.guessed_user_id === song.user_id) r.correct += 1;
    r.roundIds.add(song.round_id);
    rates.set(song.user_id, r);
  }
  return enoughRounds(
    [...rates.values()]
      .filter((r) => r.guesses >= 3)
      .map(({ roundIds, ...r }) => ({ ...r, rounds: roundIds.size }))
  ).sort((a, b) => b.correct / b.guesses - a.correct / a.guesses || b.guesses - a.guesses || a.userId.localeCompare(b.userId));
}

/** The player whose song points jumped around most from round to round, in round order. */
function rollercoaster(league: LeagueRecord): Awards['rollercoaster'] {
  const points = new Map(songScores(league).map((s) => [s.submission.id, s.points]));
  const order = new Map(league.rounds.map((r, i) => [r.id, i]));
  let best: Awards['rollercoaster'] = null;
  for (const songs of groupBy(league.submissions, (s) => s.user_id).values()) {
    const series = songs
      .filter((s) => order.has(s.round_id))
      .sort((a, b) => order.get(a.round_id)! - order.get(b.round_id)!)
      .map((s) => points.get(s.id) ?? 0);
    if (series.length < 3) continue;
    const swings = series.slice(1).map((p, i) => Math.abs(p - series[i]));
    const averageSwing = swings.reduce((a, b) => a + b, 0) / swings.length;
    if (!best || averageSwing > best.averageSwing) {
      best = { userId: songs[0].user_id, averageSwing, low: Math.min(...series), high: Math.max(...series) };
    }
  }
  return best;
}

type Rating = { roundId: string; voterId: string; submissionId: string; rating: number };

function voterRatings(rankings: Ranking[]): Rating[] {
  const counts = new Map<string, number>();
  for (const r of rankings) {
    const key = `${r.round_id}:${r.voter_id}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rankings.flatMap((r) => {
    const n = counts.get(`${r.round_id}:${r.voter_id}`) ?? 0;
    if (n < 2) return [];
    return [{ roundId: r.round_id, voterId: r.voter_id, submissionId: r.submission_id, rating: (n - r.position) / (n - 1) }];
  });
}

type PairAgreement = { userIds: [string, string]; agreement: number };

/** Every pair of voters with how well their rankings lined up, best first. */
function pairAgreements(ratings: Rating[]): PairAgreement[] {
  // Total difference and number of songs compared, per pair of voters.
  const pairs = new Map<string, { diff: number; count: number }>();
  for (const round of groupBy(ratings, (r) => r.roundId).values()) {
    const bySong = groupBy(round, (r) => r.submissionId);
    for (const songRatings of bySong.values()) {
      for (let i = 0; i < songRatings.length; i++) {
        for (let j = i + 1; j < songRatings.length; j++) {
          const [a, b] = [songRatings[i], songRatings[j]].sort((x, y) => x.voterId.localeCompare(y.voterId));
          const key = `${a.voterId}|${b.voterId}`;
          const pair = pairs.get(key) ?? { diff: 0, count: 0 };
          pair.diff += Math.abs(a.rating - b.rating);
          pair.count += 1;
          pairs.set(key, pair);
        }
      }
    }
  }

  const result: PairAgreement[] = [];
  for (const [key, { diff, count }] of pairs) {
    // One song in common says too little.
    if (count < 2) continue;
    const [a, b] = key.split('|');
    result.push({ userIds: [a, b], agreement: 1 - diff / count });
  }
  const mostShared = Math.max(0, ...[...pairs.values()].map((p) => p.count));
  // Pairs who barely overlapped can't be opposites or twins.
  return result
    .filter((p) => pairs.get(p.userIds.join('|'))!.count >= Math.min(mostShared, Math.max(2, Math.ceil(mostShared / 2))))
    .sort((x, y) => y.agreement - x.agreement || x.userIds.join().localeCompare(y.userIds.join()));
}

export type PlayerStats = {
  userId: string;
  name: string;
  /** Leagues with every round finished. */
  leaguesFinished: number;
  wins: number;
  /** Average place across finished leagues. null until one has finished. */
  averagePlace: number | null;
  songsPicked: number;
  /** The artists they've picked most, most first. */
  topArtists: { name: string; count: number }[];
};

/** Each player's record across the given leagues, most wins first. */
export function playerStats(leagues: LeagueRecord[]): PlayerStats[] {
  const stats = new Map<string, PlayerStats & { placeTotal: number; artists: Map<string, number> }>();
  const statsFor = (p: Profile) => {
    let s = stats.get(p.id);
    if (!s) {
      s = {
        userId: p.id,
        name: p.display_name || 'Someone',
        leaguesFinished: 0,
        wins: 0,
        averagePlace: null,
        songsPicked: 0,
        topArtists: [],
        placeTotal: 0,
        artists: new Map(),
      };
      stats.set(p.id, s);
    }
    return s;
  };

  for (const league of leagues) {
    const memberById = new Map(league.members.map((m) => [m.id, m]));
    for (const sub of league.submissions) {
      const member = memberById.get(sub.user_id);
      if (!member) continue;
      const s = statsFor(member);
      s.songsPicked += 1;
      // Spotify joins several artists with commas; count each one.
      for (const artist of sub.artist_name.split(', ').map((a) => a.trim()).filter(Boolean)) {
        s.artists.set(artist, (s.artists.get(artist) ?? 0) + 1);
      }
    }
    if (!isLeagueOver(league.rounds)) continue;
    for (const [userId, place] of placesFrom(standingsFor(league))) {
      const member = memberById.get(userId);
      if (!member) continue;
      const s = statsFor(member);
      s.leaguesFinished += 1;
      s.placeTotal += place;
      if (place === 1) s.wins += 1;
    }
  }

  return [...stats.values()]
    .map(({ placeTotal, artists, ...s }) => ({
      ...s,
      averagePlace: s.leaguesFinished ? placeTotal / s.leaguesFinished : null,
      topArtists: [...artists]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, 3),
    }))
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        (a.averagePlace ?? Infinity) - (b.averagePlace ?? Infinity) ||
        a.name.localeCompare(b.name)
    );
}

function standardDeviation(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  return groups;
}
