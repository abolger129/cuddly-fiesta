import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanNudgeTiers, describeNudgeTier, nudgeCooldownFor } from '../deadlines.ts';

const tiers = [
  { left: 5, minutes: 15 },
  { left: 1, minutes: 1 },
];

test('the rule with the fewest players that still covers them wins', () => {
  assert.equal(nudgeCooldownFor(60, tiers, 1), 1);
  assert.equal(nudgeCooldownFor(60, tiers, 2), 15);
  assert.equal(nudgeCooldownFor(60, tiers, 5), 15);
  assert.equal(nudgeCooldownFor(60, tiers, 6), 60);
});

test('no rules keeps the normal limit, and off stays off', () => {
  assert.equal(nudgeCooldownFor(60, [], 1), 60);
  assert.equal(nudgeCooldownFor(360, undefined, 1), 360);
  assert.equal(nudgeCooldownFor(null, tiers, 1), null);
});

test('junk rules are ignored', () => {
  assert.deepEqual(cleanNudgeTiers([{ left: 0, minutes: 5 }, { left: 3 }, null, { left: 3, minutes: 0 }, { left: 2, minutes: 5 }]), [
    { left: 2, minutes: 5 },
  ]);
});

test('describes rules in plain words', () => {
  assert.equal(describeNudgeTier({ left: 1, minutes: 1 }), '1 player left: every minute');
  assert.equal(describeNudgeTier({ left: 5, minutes: 15 }), '5 or fewer left: every 15 minutes');
});
