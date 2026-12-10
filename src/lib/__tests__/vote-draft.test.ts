import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  clearVotingDraft,
  isVotingDraft,
  keepKnown,
  loadPickNoteDraft,
  loadVotingDraft,
  loadVotingDraftCopy,
  pickNewerDraft,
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

test('a draft keeps when it was saved and when it last reached your account', () => {
  const store = memoryStore();
  saveVotingDraft('u1', 'r1', draft, store, 1234);
  const copy = loadVotingDraftCopy('u1', 'r1', store);
  assert.deepEqual(copy?.draft, draft);
  assert.equal(copy?.syncedAt, 1234);
  assert.equal(typeof copy?.savedAt, 'number');
});

test('the newer of the phone and account drafts wins', () => {
  const phone = { draft: { ...draft, order: ['phone'] }, savedAt: 2000, syncedAt: 1500 };
  const account = { draft: { ...draft, order: ['account'] }, savedAt: 1500 };
  // The account still has what this phone sent: the phone has the later edits.
  assert.equal(pickNewerDraft(phone, account), phone);
  // Saved from another phone since: the later one wins.
  assert.equal(pickNewerDraft(phone, { ...account, savedAt: 3000 })?.draft.order[0], 'account');
  assert.equal(pickNewerDraft({ ...phone, syncedAt: undefined }, account)?.draft.order[0], 'phone');
  assert.equal(pickNewerDraft(null, account), account);
  assert.equal(pickNewerDraft(phone, null), phone);
  assert.equal(pickNewerDraft(null, null), null);
});

test('only well-formed drafts are used', () => {
  assert.equal(isVotingDraft(draft), true);
  assert.equal(isVotingDraft({ ...draft, pandering: ['a'] }), true);
  assert.equal(isVotingDraft({ order: 'a' }), false);
  assert.equal(isVotingDraft(null), false);
});
