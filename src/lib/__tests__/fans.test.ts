import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fanLinks, fansOf, mergeLinks, unrequitedLove } from '../fans.ts';
import { DEFAULT_RULES } from '../scoring.ts';
import type { Ranking, Submission } from '../types.ts';

const rank = (round_id: string, voter_id: string, order: string[]): Ranking[] =>
  order.map((submission_id, i) => ({ round_id, voter_id, submission_id, position: i + 1 }));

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

// Two rounds, three players. Bob always ranks Anna first; Cat always ranks Anna last.
const submissions = ['r1', 'r2'].flatMap((r) => [song(`a${r}`, r, 'anna'), song(`b${r}`, r, 'bob'), song(`c${r}`, r, 'cat')]);
const rankings = ['r1', 'r2'].flatMap((r) => [
  ...rank(r, 'anna', [`b${r}`, `c${r}`]),
  ...rank(r, 'bob', [`a${r}`, `c${r}`]),
  ...rank(r, 'cat', [`b${r}`, `a${r}`]),
]);

test('fan links add up the points each voter gave each owner', () => {
  const links = fanLinks(rankings, submissions, DEFAULT_RULES);
  const bobToAnna = links.find((l) => l.voterId === 'bob' && l.ownerId === 'anna');
  const catToAnna = links.find((l) => l.voterId === 'cat' && l.ownerId === 'anna');
  assert.equal(bobToAnna?.rounds, 2);
  assert.ok(bobToAnna!.points > catToAnna!.points);
  assert.equal(links.some((l) => l.voterId === l.ownerId), false);
});

test('biggest fan, nemesis and who you are the biggest fan of', () => {
  const fans = fansOf(fanLinks(rankings, submissions, DEFAULT_RULES), 'anna');
  assert.equal(fans.biggestFan?.userId, 'bob');
  assert.equal(fans.nemesis?.userId, 'cat');
  assert.equal(fans.biggestFanOf?.userId, 'bob');
});

test('someone who barely played is not your biggest fan', () => {
  // Dan joined for one round and ranked Anna first.
  const extra = [song('dr2', 'r2', 'dan')];
  const more = [...rankings, ...rank('r2', 'dan', ['ar2', 'br2', 'cr2'])];
  const fans = fansOf(fanLinks(more, [...submissions, ...extra], DEFAULT_RULES), 'anna');
  assert.equal(fans.biggestFan?.userId, 'bob');
});

test('unrequited love is the most one-sided pair', () => {
  // Bob ranks Anna first; Anna ranks Bob first too, so it's Cat who loves Bob more than Bob loves Cat.
  const love = unrequitedLove(fanLinks(rankings, submissions, DEFAULT_RULES));
  assert.ok(love);
  assert.ok(love.given > love.gotBack);
});

test('links from two leagues add together', () => {
  const links = fanLinks(rankings, submissions, DEFAULT_RULES);
  const merged = mergeLinks([links, links]);
  const one = links.find((l) => l.voterId === 'bob' && l.ownerId === 'anna')!;
  const both = merged.find((l) => l.voterId === 'bob' && l.ownerId === 'anna')!;
  assert.deepEqual([both.points, both.rounds], [one.points * 2, one.rounds * 2]);
});
