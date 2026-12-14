import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchAll, PAGE_SIZE } from '../paging.ts';

function fakeTable(count: number) {
  const rows = Array.from({ length: count }, (_, i) => i);
  const calls: [number, number][] = [];
  const page = async (from: number, to: number) => {
    calls.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + PAGE_SIZE)), error: null };
  };
  return { rows, calls, page };
}

test('reads past the 1,000-row cap', async () => {
  const t = fakeTable(1281);
  assert.deepEqual(await fetchAll<number>(t.page), t.rows);
  assert.deepEqual(t.calls, [
    [0, 999],
    [1000, 1999],
  ]);
});

test('one request when everything fits', async () => {
  const t = fakeTable(272);
  assert.equal((await fetchAll<number>(t.page)).length, 272);
  assert.equal(t.calls.length, 1);
});

test('exactly one full page asks once more and stops', async () => {
  const t = fakeTable(PAGE_SIZE);
  assert.equal((await fetchAll<number>(t.page)).length, PAGE_SIZE);
  assert.equal(t.calls.length, 2);
});

test('empty and errors', async () => {
  assert.deepEqual(await fetchAll(async () => ({ data: null, error: null })), []);
  await assert.rejects(fetchAll(async () => ({ data: null, error: { message: 'boom' } })), /boom/);
});
