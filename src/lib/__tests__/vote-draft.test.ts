import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  clearVotingDraft,
  keepKnown,
  loadPickNoteDraft,
  loadVotingDraft,
  pruneDrafts,
  restoreOrder,
  savePickNoteDraft,
  saveVotingDraft,
} from '../vote-draft.ts';

function memoryStore() {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const draft = { order: ['b', 'a'], comments: { a: 'nice' }, guesses: { b: 'p1' }, myAddition: 'more' };

test('a voting draft is saved, read back and cleared per player and round', () => {
  const store = memoryStore();
  saveVotingDraft('u1', 'r1', draft, store);
  assert.deepEqual(loadVotingDraft('u1', 'r1', store), draft);
  assert.equal(loadVotingDraft('u2', 'r1', store), null);
  assert.equal(loadVotingDraft('u1', 'r2', store), null);
  clearVotingDraft('u1', 'r1', store);
  assert.equal(loadVotingDraft('u1', 'r1', store), null);
});

test('a note typed while picking is kept until cleared', () => {
  const store = memoryStore();
  savePickNoteDraft('u1', 'r1', 'banger', store);
  assert.equal(loadPickNoteDraft('u1', 'r1', store), 'banger');
});

test('old or broken drafts are dropped', () => {
  const store = memoryStore();
  store.setItem(
    'gauntlet.draft.voting.u1.old',
    JSON.stringify({ savedAt: Date.now() - 40 * 24 * 60 * 60 * 1000, draft })
  );
  store.setItem('gauntlet.draft.voting.u1.bad', '{not json');
  saveVotingDraft('u1', 'new', draft, store);
  store.setItem('gauntlet.error-log', '[]');
  pruneDrafts(store);
  assert.equal(store.map.has('gauntlet.draft.voting.u1.old'), false);
  assert.equal(loadVotingDraft('u1', 'bad', store), null);
  assert.deepEqual(loadVotingDraft('u1', 'new', store), draft);
  assert.equal(store.map.has('gauntlet.error-log'), true);
});

test('a missing store means no draft, not a crash', () => {
  assert.equal(loadVotingDraft('u1', 'r1', undefined), null);
  saveVotingDraft('u1', 'r1', draft, undefined);
});

test('restoring the order drops songs that left and adds new ones at the bottom', () => {
  const songs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(
    restoreOrder(songs, ['c', 'gone', 'a']).map((s) => s.id),
    ['c', 'a', 'b', 'd']
  );
  assert.equal(restoreOrder(songs, undefined), songs);
});

test('only comments and guesses for songs and players still in the round are kept', () => {
  assert.deepEqual(keepKnown({ a: 'x', gone: 'y' }, new Set(['a'])), { a: 'x' });
  assert.deepEqual(keepKnown({ a: 'p1', b: 'left' }, new Set(['a', 'b']), new Set(['p1'])), { a: 'p1' });
});
