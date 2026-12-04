import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shortNames } from '../short-names.ts';

test('players show by first name', () => {
  const names = shortNames([
    { id: '1', display_name: 'Anna Bolger' },
    { id: '2', display_name: 'Mel' },
  ]);
  assert.equal(names.get('1'), 'Anna');
  assert.equal(names.get('2'), 'Mel');
});

test('a shared first name gets the last initial', () => {
  const names = shortNames([
    { id: '1', display_name: 'Nick Buono' },
    { id: '2', display_name: 'nick Smith' },
    { id: '3', display_name: 'Zac' },
  ]);
  assert.equal(names.get('1'), 'Nick B.');
  assert.equal(names.get('2'), 'nick S.');
  assert.equal(names.get('3'), 'Zac');
});

test('a blank name still shows something', () => {
  assert.equal(shortNames([{ id: '1', display_name: '' }]).get('1'), 'Someone');
});
