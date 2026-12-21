import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  participants, isParticipant, confirmNeed, creditedPlayers, confirmPatch, acknowledgePatch, reopenPatch,
  missionXp, playerXp, playerStats, missionsFrom,
} from '../missions.js';

const H = 3600000;

test('účastníci: nové playerIds, staré playerId', () => {
  assert.deepEqual(participants({ playerId: 'a' }), ['a']);
  assert.deepEqual(participants({ playerId: 'a', playerIds: ['a', 'b'] }), ['a', 'b']);
  assert.deepEqual(participants({}), []);
  assert.ok(isParticipant({ playerIds: ['a', 'b'] }, 'b'));
  assert.ok(!isParticipant({ playerIds: ['a', 'b'] }, 'c'));
});

test('missionsFrom doplní playerId z playerIds', () => {
  const [m] = missionsFrom([{ id: 'x', title: 'T', playerIds: ['b', 'c'] }]);
  assert.equal(m.playerId, 'b');
});

test('potřeba potvrzení: 1 pro jednoho, 2 pro víc', () => {
  assert.equal(confirmNeed({ playerId: 'a' }), 1);
  assert.equal(confirmNeed({ playerIds: ['a', 'b'] }), 2);
  assert.equal(confirmNeed({ playerIds: ['a', 'b', 'c'] }), 2);
});

test('jeden hráč: potvrzení misi rovnou splní', () => {
  const p = confirmPatch({ playerId: 'a', done: false }, 'a', 100);
  assert.equal(p.done, true);
  assert.equal(p.doneAt, 100);
  assert.deepEqual(p.confirmedBy, ['a']);
});

test('dva hráči: první potvrzení čeká, druhé splní', () => {
  const m = { playerIds: ['a', 'b'], done: false };
  const p1 = confirmPatch(m, 'a', 100);
  assert.equal(p1.done, undefined);
  assert.deepEqual(p1.confirmedBy, ['a']);
  const p2 = confirmPatch({ ...m, ...p1 }, 'b', 200);
  assert.equal(p2.done, true);
  assert.equal(p2.doneBy, 'b');
  assert.deepEqual(p2.confirmedBy, ['a', 'b']);
});

test('tři hráči: stačí dva, třetí se může přidat i potom', () => {
  let m = { playerIds: ['a', 'b', 'c'], done: false, createdBy: 'z', createdAt: 0 };
  m = { ...m, ...confirmPatch(m, 'a', 10 * H) };
  m = { ...m, ...confirmPatch(m, 'b', 10 * H) };
  assert.equal(m.done, true);
  assert.deepEqual(creditedPlayers(m), ['a', 'b']);
  assert.equal(missionXp(m, 'c').total, 0);
  const late = confirmPatch(m, 'c', 20 * H);
  assert.equal(late.doneAt, undefined); // splnění se neposouvá
  m = { ...m, ...late };
  assert.equal(missionXp(m, 'c').total, 10);
});

test('nepotvrzená společná mise nedává body nikomu', () => {
  const m = { playerIds: ['a', 'b'], done: false, confirmedBy: ['a'] };
  assert.equal(missionXp(m, 'a').total, 0);
});

test('uznání zadavatelem připíše všem', () => {
  const m = { playerIds: ['a', 'b'], done: false, createdBy: 'z', confirmedBy: ['a'] };
  const p = acknowledgePatch(m, 'z', 100);
  assert.equal(p.done, true);
  assert.deepEqual(p.confirmedBy, ['a', 'b']);
  assert.equal(p.doneBy, 'z');
});

test('stará splněná mise bez confirmedBy se připíše hráči', () => {
  const m = { playerId: 'a', done: true, createdAt: 0, doneAt: 10 * H };
  assert.deepEqual(creditedPlayers(m), ['a']);
  assert.equal(missionXp(m, 'a').total, 10);
});

test('společná mise zadaná i sobě: plné body všem', () => {
  const m = { playerIds: ['a', 'b'], createdBy: 'a', done: true, confirmedBy: ['a', 'b'], createdAt: 0, doneAt: 10 * H };
  assert.equal(missionXp(m, 'a').total, 10);
  assert.equal(missionXp(m, 'b').total, 10);
});

test('body a statistiky hráče počítají společné mise', () => {
  const list = [
    { playerIds: ['a', 'b'], done: true, confirmedBy: ['a', 'b'], createdBy: 'z', createdAt: 0, doneAt: 10 * H },
    { playerId: 'b', done: false },
  ];
  assert.equal(playerXp(list, 'a'), 10);
  assert.equal(playerXp(list, 'b'), 10);
  assert.equal(playerStats(list, 'b').done, 1);
  assert.equal(playerStats(list, 'b').active, 1);
});

test('vrácení mise smaže potvrzení', () => {
  assert.deepEqual(reopenPatch(), { done: false, doneAt: null, doneBy: null, confirmedBy: [], rewardGivenAt: null, rewardGivenBy: null });
});
