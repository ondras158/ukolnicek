import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewardStatus, rewardsFor, rewardGivenPatch, reopenPatch } from '../missions.js';

const base = { done: true, reward: 'Pusa', playerId: 'n', createdBy: 'o', doneAt: 10 };

test('stav odměny', () => {
  assert.equal(rewardStatus(base), 'pending');
  assert.equal(rewardStatus({ ...base, rewardGivenAt: 5 }), 'given');
  assert.equal(rewardStatus({ ...base, done: false }), null);
  assert.equal(rewardStatus({ ...base, reward: '  ' }), null);
  assert.equal(rewardStatus({ ...base, createdBy: 'n' }), null); // připomínka sám sobě
  assert.equal(rewardStatus({ ...base, createdBy: 'n', playerIds: ['n', 'p'] }), 'pending'); // společná
});

test('rozdělení: mám dát / čeká na mě / předané', () => {
  const list = [
    { ...base, id: 'a' },
    { ...base, id: 'b', playerId: 'o', createdBy: 'n' },
    { ...base, id: 'c', rewardGivenAt: 50 },
    { ...base, id: 'd', deleted: true }, // skrytá splněná se pořád dluží
    { ...base, id: 'e', playerId: 'p', createdBy: 'n' }, // cizí
  ];
  const r = rewardsFor(list, 'o');
  assert.deepEqual(r.toGive.map((m) => m.id).sort(), ['a', 'd']);
  assert.deepEqual(r.toGet.map((m) => m.id), ['b']);
  assert.deepEqual(r.given.map((m) => m.id), ['c']);
  assert.deepEqual(rewardsFor(list, 'n').toGet.map((m) => m.id).sort(), ['a', 'd']);
});

test('předání a vrácení mise', () => {
  assert.deepEqual(rewardGivenPatch('o', 7), { rewardGivenAt: 7, rewardGivenBy: 'o' });
  const r = reopenPatch();
  assert.equal(r.rewardGivenAt, null);
});
