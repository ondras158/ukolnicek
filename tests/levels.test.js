import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionXp, playerXp, levelFor, rankTitle, LEVELS } from '../missions.js';

const H = 3600000;
const at = (iso) => new Date(iso).getTime();

test('nesplněná mise nedává body', () => {
  assert.equal(missionXp({ done: false }).total, 0);
});

test('základ 10 XP', () => {
  const r = missionXp({ done: true, createdAt: at('2026-12-01T08:00'), doneAt: at('2026-12-03T08:00') });
  assert.equal(r.total, 10);
});

test('bonus za termín a za rychlost', () => {
  const m = { done: true, due: '2026-12-05', createdAt: at('2026-12-05T08:00'), doneAt: at('2026-12-05T09:00') };
  const r = missionXp(m);
  assert.equal(r.total, 20);
  assert.deepEqual(r.parts.map((p) => p.xp), [10, 5, 5]);
});

test('vlastní mise jen 2 XP bez bonusů', () => {
  const m = { done: true, playerId: 'a', createdBy: 'a', due: '2026-12-05', createdAt: at('2026-12-05T08:00'), doneAt: at('2026-12-05T09:00') };
  assert.equal(missionXp(m).total, 2);
  assert.equal(missionXp({ ...m, createdBy: 'b' }).total, 20);
});

test('ruční bonus má pevné body', () => {
  const m = { done: true, playerId: 'a', createdBy: 'a', bonusXp: 20, createdAt: 0, doneAt: 1 };
  assert.equal(missionXp(m).total, 20);
  assert.equal(playerXp([m], 'a'), 20);
});

test('po termínu bez bonusu', () => {
  const m = { done: true, due: '2026-12-04', createdAt: at('2026-12-01T08:00'), doneAt: at('2026-12-05T09:00') };
  assert.equal(missionXp(m).total, 10);
});

test('body hráče: jen jeho splněné, i když byly později skryté', () => {
  const list = [
    { playerId: 'a', done: true, deleted: true, createdAt: 0, doneAt: 10 * H },
    { playerId: 'a', done: false },
    { playerId: 'b', done: true, createdAt: 0, doneAt: 10 * H },
    { playerId: 'a', done: true, createdAt: 0, doneAt: 10 * H },
  ];
  assert.equal(playerXp(list, 'a'), 20);
});

test('úrovně', () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(LEVELS[1].xp - 1).level, 1);
  assert.equal(levelFor(LEVELS[1].xp).level, 2);
  const l = levelFor(LEVELS[1].xp + 5);
  assert.equal(l.into, 5);
  assert.equal(l.need, LEVELS[2].xp - LEVELS[1].xp);
  assert.ok(l.progress > 0 && l.progress < 1);
});

test('nad poslední úrovní se dál stoupá', () => {
  const last = LEVELS[LEVELS.length - 1];
  const l = levelFor(last.xp + 1000);
  assert.ok(l.level > LEVELS.length);
  assert.equal(rankTitle(l, { relation: 'kamarad' }), last.m);
});

test('hodnost podle rodu', () => {
  assert.equal(rankTitle(levelFor(LEVELS[1].xp), { relation: 'partnerka' }), LEVELS[1].f);
  assert.equal(rankTitle(levelFor(LEVELS[1].xp), { relation: 'partner' }), LEVELS[1].m);
});
