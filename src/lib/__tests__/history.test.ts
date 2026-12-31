import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isLeagueOver, leagueAwards, placeChanges, placesFrom, playerStats, type LeagueRecord } from '../history.ts';
import { DEFAULT_RULES } from '../scoring.ts';
import type { Ranking, Submission } from '../types.ts';

const rank = (round_id: string, voter_id: string, order: string[]): Ranking[] =>
  order.map((submission_id, i) => ({ round_id, voter_id, submission_id, position: i + 1 }));

const song = (id: string, round_id: string, user_id: string, artist_name = 'Someone'): Submission => ({
  id,
  round_id,
  user_id,
  artist_name,
  track_name: id,
  spotify_track_id: null,
  youtube_url: null,
  album_art_url: null,
});

const members = ['anna', 'bob', 'cat', 'dan'].map((id) => ({ id, display_name: id }));

// One round, four players with guessing on. Anna and Bob rank the songs they share the same way.
const league: LeagueRecord = {
  group: { id: 'g1', name: 'Test', ...DEFAULT_RULES },
  members,
  rounds: [{ id: 'r1', status: 'finished' }],
  submissions: [
    song('a', 'r1', 'anna', 'Robyn'),
    song('b', 'r1', 'bob', 'Robyn, Kleerup'),
    song('c', 'r1', 'cat', 'ABBA'),
    song('d', 'r1', 'dan', 'Robyn'),
  ],
  rankings: [
    ...rank('r1', 'anna', ['c', 'd', 'b']),
    ...rank('r1', 'bob', ['c', 'd', 'a']),
    ...rank('r1', 'cat', ['a', 'b', 'd']),
    ...rank('r1', 'dan', ['b', 'c', 'a']),
  ],
  guesses: [
    { round_id: 'r1', guesser_id: 'bob', submission_id: 'a', guessed_user_id: 'anna' },
    { round_id: 'r1', guesser_id: 'bob', submission_id: 'c', guessed_user_id: 'cat' },
    { round_id: 'r1', guesser_id: 'cat', submission_id: 'a', guessed_user_id: 'bob' },
  ],
};

test('a league is over once every round is finished', () => {
  assert.equal(isLeagueOver([{ status: 'finished' }, { status: 'finished' }]), true);
  assert.equal(isLeagueOver([{ status: 'finished' }, { status: 'upcoming' }]), false);
  assert.equal(isLeagueOver([]), false);
});

test('players on the same score share a place', () => {
  const places = placesFrom([
    { userId: 'a', points: 5 },
    { userId: 'b', points: 5 },
    { userId: 'c', points: 2 },
  ]);
  assert.deepEqual([...places], [['a', 1], ['b', 1], ['c', 3]]);
});

test('awards pick the best song, the most divisive song, the best guesser and the closest pair', () => {
  const awards = leagueAwards(league);
  // c: 3 + 3 + 0 (cat) + 2 = 8 points.
  assert.equal(awards.bestSong?.submission.id, 'c');
  assert.equal(awards.bestSong?.points, 8);
  // a is last for Bob and Dan but first for Cat.
  assert.equal(awards.mostControversial?.id, 'a');
  assert.deepEqual(awards.bestGuesser, { userId: 'bob', correct: 2 });
  // Anna and Bob ranked c and d identically.
  assert.deepEqual(awards.tasteTwins, { userIds: ['anna', 'bob'], agreement: 1 });
});

test('player stats count wins, places and favourite artists', () => {
  const stats = playerStats([league]);
  const bob = stats.find((s) => s.userId === 'bob');
  // Bob (6 + 2 guess bonus) and Cat (8, wrong guess) tie on 8 and share the win.
  assert.deepEqual(stats.slice(0, 2).map((s) => [s.userId, s.wins, s.averagePlace]), [
    ['bob', 1, 1],
    ['cat', 1, 1],
  ]);
  assert.equal(stats.find((s) => s.userId === 'anna')?.averagePlace, 3);
  assert.equal(bob?.leaguesFinished, 1);
  assert.equal(bob?.songsPicked, 1);
  assert.deepEqual(bob?.topArtists, [
    { name: 'Kleerup', count: 1 },
    { name: 'Robyn', count: 1 },
  ]);
});

test('unfinished leagues count songs but not places', () => {
  const stats = playerStats([{ ...league, rounds: [...league.rounds, { id: 'r2', status: 'upcoming' }] }]);
  const anna = stats.find((s) => s.userId === 'anna');
  assert.equal(anna?.leaguesFinished, 0);
  assert.equal(anna?.averagePlace, null);
  assert.equal(anna?.songsPicked, 1);
});

test('place changes show who moved up and down in the latest round', () => {
  // Round 1: anna's song wins. Round 2: dan's song wins by a mile.
  const twoRounds: LeagueRecord = {
    group: { id: 'g2', name: 'Two rounds', ...DEFAULT_RULES },
    members,
    rounds: [
      { id: 'r1', status: 'finished' },
      { id: 'r2', status: 'finished' },
    ],
    submissions: [
      song('a1', 'r1', 'anna'),
      song('b1', 'r1', 'bob'),
      song('c1', 'r1', 'cat'),
      song('d1', 'r1', 'dan'),
      song('a2', 'r2', 'anna'),
      song('b2', 'r2', 'bob'),
      song('c2', 'r2', 'cat'),
      song('d2', 'r2', 'dan'),
    ],
    rankings: [
      ...rank('r1', 'anna', ['b1', 'c1', 'd1']),
      ...rank('r1', 'bob', ['a1', 'c1', 'd1']),
      ...rank('r1', 'cat', ['a1', 'b1', 'd1']),
      ...rank('r1', 'dan', ['a1', 'b1', 'c1']),
      ...rank('r2', 'anna', ['d2', 'b2', 'c2']),
      ...rank('r2', 'bob', ['d2', 'a2', 'c2']),
      ...rank('r2', 'cat', ['d2', 'a2', 'b2']),
      ...rank('r2', 'dan', ['a2', 'b2', 'c2']),
    ],
    guesses: [],
  };
  const changes = placeChanges(twoRounds, 'r2');
  assert.equal(changes.get('anna'), 0);
  assert.ok((changes.get('dan') ?? 0) > 0, 'dan moved up');
  assert.ok((changes.get('cat') ?? 0) < 0, 'cat moved down');
});

test('new awards: rollercoaster, tastemaker, contrarian, open book, undercover, opposite ears', () => {
  const rounds = ['r1', 'r2', 'r3'];
  const players = ['anna', 'bob', 'cat', 'dan'];
  const big: LeagueRecord = {
    group: { id: 'g3', name: 'Three rounds', ...DEFAULT_RULES },
    members,
    rounds: rounds.map((id) => ({ id, status: 'finished' })),
    submissions: rounds.flatMap((r) => players.map((p) => song(`${p[0]}${r}`, r, p))),
    rankings: rounds.flatMap((r, i) => {
      const s = (p: string) => `${p[0]}${r}`;
      // Bob's song flips from best to worst each round; Dan ranks against everyone.
      const bobTop = i % 2 === 0;
      const order = (voter: string) =>
        players.filter((p) => p !== voter).sort((x, y) => {
          const score = (p: string) => (p === 'bob' ? (bobTop ? 10 : -10) : p === 'anna' ? 1 : p === 'cat' ? 0 : -1);
          return score(y) - score(x);
        });
      return players.flatMap((v) => {
        const o = order(v).map(s);
        return rank(r, v, v === 'dan' ? [...o].reverse() : o);
      });
    }),
    guesses: rounds.flatMap((r) =>
      ['bob', 'cat', 'dan'].flatMap((g) => [
        // Everyone spots Anna's song; nobody spots Cat's.
        { round_id: r, guesser_id: g, submission_id: `a${r}`, guessed_user_id: 'anna' },
        ...(g === 'cat' ? [] : [{ round_id: r, guesser_id: g, submission_id: `c${r}`, guessed_user_id: 'bob' }]),
      ]).concat([{ round_id: r, guesser_id: 'anna', submission_id: `c${r}`, guessed_user_id: 'dan' }])
    ),
  };
  const awards = leagueAwards(big);
  assert.equal(awards.rollercoaster?.userId, 'bob');
  assert.equal(awards.contrarian?.userId, 'dan');
  assert.notEqual(awards.tastemaker?.userId, 'dan');
  assert.equal(awards.openBook?.userId, 'anna');
  assert.equal(awards.undercover?.userId, 'cat');
  assert.ok(awards.oppositeEars?.userIds.includes('dan'));
  assert.ok(awards.oppositeEars!.agreement < awards.tasteTwins!.agreement);
});
