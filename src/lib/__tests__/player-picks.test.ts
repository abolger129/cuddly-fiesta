import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ordinal, pastPicks, type PickLeague, type PickRound } from '../player-picks.ts';
import { DEFAULT_RULES } from '../scoring.ts';
import type { Ranking, Submission } from '../types.ts';

const song = (id: string, round_id: string, user_id: string): Submission => ({
  id,
  round_id,
  user_id,
  artist_name: 'Someone',
  track_name: id,
  spotify_track_id: null,
  youtube_url: null,
  album_art_url: null,
});
const rank = (round_id: string, voter_id: string, order: string[]): Ranking[] =>
  order.map((submission_id, i) => ({ round_id, voter_id, submission_id, position: i + 1 }));

const leagues: PickLeague[] = [
  { id: 'old', name: 'Old league', created_at: '2026-10-01', ...DEFAULT_RULES },
  { id: 'new', name: 'New league', created_at: '2026-12-01', ...DEFAULT_RULES },
];
const rounds: PickRound[] = [
  { id: 'o1', group_id: 'old', round_number: 1, category: 'Covers', status: 'finished' },
  { id: 'o2', group_id: 'old', round_number: 2, category: 'Duets', status: 'finished' },
  { id: 'n1', group_id: 'new', round_number: 1, category: 'Openers', status: 'finished' },
  { id: 'n2', group_id: 'new', round_number: 2, category: 'Secret', status: 'voting' },
];
const submissions = [
  song('a-o1', 'o1', 'anna'),
  song('b-o1', 'o1', 'bob'),
  song('a-o2', 'o2', 'anna'),
  song('b-o2', 'o2', 'bob'),
  song('a-n1', 'n1', 'anna'),
  song('b-n1', 'n1', 'bob'),
  song('a-n2', 'n2', 'anna'),
];
const rankings = [
  ...rank('o1', 'bob', ['a-o1']),
  ...rank('o1', 'anna', ['b-o1']),
  ...rank('o2', 'bob', ['a-o2']),
  ...rank('o2', 'anna', ['b-o2']),
  ...rank('n1', 'bob', ['b-n1', 'a-n1']),
  ...rank('n1', 'anna', ['b-n1']),
];

test('lists finished picks by league, newest league and latest round first', () => {
  const result = pastPicks('anna', leagues, rounds, submissions, rankings);
  assert.deepEqual(
    result.leagues.map((l) => [l.league.id, l.picks.map((p) => p.submission.id)]),
    [
      ['new', ['a-n1']],
      ['old', ['a-o2', 'a-o1']],
    ]
  );
});

test('never shows a song from a round that is still open', () => {
  const result = pastPicks('anna', leagues, rounds, submissions, rankings);
  assert.ok(!result.leagues.some((l) => l.picks.some((p) => p.round.status !== 'finished')));
  assert.equal(result.songs, 3);
});

test('scores each pick and its place in the round, ties sharing a place', () => {
  const result = pastPicks('anna', leagues, rounds, submissions, rankings);
  const n1 = result.leagues[0].picks[0];
  assert.equal(n1.points, 1);
  assert.equal(n1.place, 2);
  const o1 = result.leagues[1].picks[1];
  assert.equal(o1.points, 1);
  assert.equal(o1.place, 1);
  assert.equal(result.points, 3);
  assert.equal(result.roundWins, 2);
});

test('ordinal', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), [
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st',
  ]);
});
