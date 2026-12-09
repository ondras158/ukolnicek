import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSION_TYPES, PRESETS, typeOf, sortMissions, stats, navUrl, formatDue } from '../missions.js';

test('typeOf vrací custom pro neznámý typ', () => {
  assert.equal(typeOf('xyz'), MISSION_TYPES.custom);
  assert.equal(typeOf('coffee'), MISSION_TYPES.coffee);
});

test('každá šablona má známý typ', () => {
  for (const p of PRESETS) assert.ok(MISSION_TYPES[p.type], p.type);
  for (const t of ['flowers', 'shopping', 'coffee', 'date']) assert.ok(PRESETS.some((p) => p.type === t));
});

test('sortMissions: aktivní dřív, pak termín, bez termínu na konec', () => {
  const list = [
    { id: 'done', done: true, due: '2026-01-01' },
    { id: 'nodue', done: false, createdAt: 5 },
    { id: 'late', done: false, due: '2026-12-20' },
    { id: 'early', done: false, due: '2026-12-10' },
  ];
  assert.deepEqual(sortMissions(list).map((m) => m.id), ['early', 'late', 'nodue', 'done']);
});

test('stats', () => {
  assert.deepEqual(stats([{ done: true }, { done: false }, { done: false }]), { active: 2, done: 1 });
});

test('navUrl', () => {
  assert.equal(navUrl({ lat: null, lng: null }), null);
  assert.equal(navUrl({}), null);
  assert.match(navUrl({ lat: 50.08, lng: 14.42 }), /50\.08,14\.42/);
});

test('formatDue', () => {
  assert.equal(formatDue('2026-12-09', '2026-12-09'), 'dnes');
  assert.equal(formatDue('2026-12-10', '2026-12-09'), 'zítra');
  assert.equal(formatDue('2026-12-01', '2026-12-09'), 'po termínu (1. 12.)');
  assert.equal(formatDue('2026-12-24', '2026-12-09'), '24. 12.');
  assert.equal(formatDue('', '2026-12-09'), '');
});
