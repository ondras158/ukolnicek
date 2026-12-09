import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSION_TYPES, PRESETS, typeOf, sortMissions, stats, navUrl, formatDue } from '../missions.js';

test('typeOf vrací custom pro neznámý typ', () => {
  assert.equal(typeOf('xyz'), MISSION_TYPES.custom);
  assert.equal(typeOf('coffee'), MISSION_TYPES.coffee);
});

test('každá šablona má známý typ', () => {
  for (const p of PRESETS) assert.ok(MISSION_TYPES[p.type], p.type);
  for (const t of ['flowers', 'shopping', 'coffee', 'date', 'gym']) assert.ok(PRESETS.some((p) => p.type === t));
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

import {
  RELATIONS, playersFrom, missionsFrom, fem, missionStatus, durationMs, formatDuration, playerStats,
} from '../missions.js';

test('playersFrom: starý _profile je hráč (partnerka), seřazeno podle vzniku', () => {
  const items = [
    { id: 'player_b', kind: 'player', name: 'Eva', relation: 'kamaradka', createdAt: 10 },
    { id: '_profile', name: 'Kačka', photo: 'x' },
    { id: 'm1', title: 'Kafe' },
    { id: '_profile_empty' },
  ];
  const players = playersFrom(items);
  assert.deepEqual(players.map((p) => p.id), ['_profile', 'player_b']);
  assert.equal(players[0].relation, 'partnerka');
  assert.equal(players[1].relation, 'kamaradka');
});

test('playersFrom ignoruje _profile bez jména', () => {
  assert.equal(playersFrom([{ id: '_profile' }]).length, 0);
});

test('missionsFrom: jen mise, starým chybí playerId → _profile', () => {
  const items = [
    { id: '_profile', name: 'Kačka' },
    { id: 'player_b', kind: 'player', name: 'Eva' },
    { id: 'm1', title: 'Kafe' },
    { id: 'm2', title: 'Kytka', playerId: 'player_b' },
  ];
  const ms = missionsFrom(items);
  assert.deepEqual(ms.map((m) => [m.id, m.playerId]), [['m1', '_profile'], ['m2', 'player_b']]);
});

test('fem podle vztahu', () => {
  assert.equal(fem({ relation: 'kamaradka' }, 'splnil', 'splnila'), 'splnila');
  assert.equal(fem({ relation: 'partner' }, 'splnil', 'splnila'), 'splnil');
  assert.equal(fem(undefined, 'hráč', 'hráčka'), 'hráčka');
  for (const r of Object.values(RELATIONS)) assert.equal(typeof r.female, 'boolean');
});

test('missionStatus', () => {
  assert.equal(missionStatus({ done: true, deleted: true }), 'deleted');
  assert.equal(missionStatus({ done: true }), 'done');
  assert.equal(missionStatus({}), 'active');
});

test('durationMs a formatDuration', () => {
  assert.equal(durationMs({ createdAt: 1000, doneAt: 61000 }), 60000);
  assert.equal(durationMs({ createdAt: 1000 }), null);
  assert.equal(durationMs({ doneAt: 5 }), null);
  assert.equal(formatDuration(null), '—');
  assert.equal(formatDuration(30 * 1000), 'pár vteřin');
  assert.equal(formatDuration(5 * 60000), '5 min');
  assert.equal(formatDuration(135 * 60000), '2 h 15 min');
  assert.equal(formatDuration(26 * 3600000), '1 den 2 h');
  assert.equal(formatDuration(3 * 86400000), '3 dny');
  assert.equal(formatDuration(6 * 86400000), '6 dní');
});

test('playerStats', () => {
  const ms = [
    { playerId: 'a', done: true, createdAt: 0, doneAt: 60000 },
    { playerId: 'a', done: true, createdAt: 0, doneAt: 180000 },
    { playerId: 'a', done: false },
    { playerId: 'a', done: false, deleted: true },
    { playerId: 'b', done: true, createdAt: 0, doneAt: 1 },
  ];
  assert.deepEqual(playerStats(ms, 'a'), { active: 1, done: 2, deleted: 1, avgMs: 120000 });
  assert.deepEqual(playerStats([], 'a'), { active: 0, done: 0, deleted: 0, avgMs: null });
});

import { mergeSubscription, removeEndpoints, CONFIG_ID, GIVER_ID } from '../missions.js';

test('mergeSubscription: bez duplicit, nejnovější na konci, max 5', () => {
  const s = (e) => ({ endpoint: e, keys: { p256dh: 'p', auth: 'a' } });
  assert.deepEqual(mergeSubscription(undefined, s('a')).map((x) => x.endpoint), ['a']);
  assert.deepEqual(mergeSubscription([s('a'), s('b')], s('a')).map((x) => x.endpoint), ['b', 'a']);
  const many = ['1', '2', '3', '4', '5'].map(s);
  assert.deepEqual(mergeSubscription(many, s('6')).map((x) => x.endpoint), ['2', '3', '4', '5', '6']);
});

test('removeEndpoints', () => {
  const list = [{ endpoint: 'a' }, { endpoint: 'b' }];
  assert.deepEqual(removeEndpoints(list, ['a']), [{ endpoint: 'b' }]);
  assert.deepEqual(removeEndpoints(undefined, ['a']), []);
});

test('konfigurace a zadavatel nejsou hráči ani mise', () => {
  const items = [
    { id: CONFIG_ID, kind: 'config', pushWorker: 'https://x' },
    { id: GIVER_ID, kind: 'giver', push: [] },
    { id: 'm', title: 'Kafe' },
  ];
  assert.equal(playersFrom(items).length, 0);
  assert.deepEqual(missionsFrom(items).map((m) => m.id), ['m']);
});

import { parseList, listKey } from '../missions.js';

test('parseList: čárky bez mezer z telefonu', () => {
  const r = parseList('Plienky,ovocie,zelenina,chleba,jogurt,sunka,parky,mm');
  assert.equal(r.items.length, 8);
  assert.equal(r.items[0], 'Plienky');
  assert.equal(r.items[1], 'ovocie');
  assert.equal(r.intro, '');
});

test('parseList: řádky, odrážky a prázdné řádky', () => {
  const r = parseList('Nákup na víkend:\n- mléko\n• rohlíky 10 ks\n\n* máslo');
  assert.equal(r.intro, 'Nákup na víkend:');
  assert.deepEqual(r.items, ['mléko', 'rohlíky 10 ks', 'máslo']);
});

test('parseList: středníky', () => {
  assert.deepEqual(parseList('mléko; chleba; máslo').items, ['mléko', 'chleba', 'máslo']);
});

test('parseList: obyčejná věta není seznam', () => {
  assert.equal(parseList('Zastav se v květinářství a vyber kytku, která se ti líbí.'), null);
  assert.equal(parseList('Vyzvedni kafe a dones ho do cíle. Nesmí vychladnout!'), null);
  assert.equal(parseList('Přijď v sedm, vezmi si bundu, bude zima a půjdeme pěšky přes celé město'), null);
  assert.equal(parseList(''), null);
  assert.equal(parseList('jen jedna věc'), null);
});

test('parseList: dva řádky jsou seznam, dvě čárky ne', () => {
  assert.deepEqual(parseList('mléko\nchleba').items, ['mléko', 'chleba']);
  assert.equal(parseList('mléko, chleba'), null);
});

test('listKey ignoruje velikost písmen a mezery', () => {
  assert.equal(listKey('  Chleba '), listKey('chleba'));
});

test('missionsFrom: createdBy, staré mise dostanou legacyCreator z _config', () => {
  const items = [
    { id: CONFIG_ID, kind: 'config', legacyCreator: 'player_ondra' },
    { id: 'a', title: 'Stará', playerId: 'player_n' },
    { id: 'b', title: 'Nová', playerId: 'player_n', createdBy: 'player_x' },
  ];
  const ms = missionsFrom(items);
  assert.deepEqual(ms.map((m) => m.createdBy), ['player_ondra', 'player_x']);
  assert.equal(missionsFrom([{ id: 'c', title: 'X' }])[0].createdBy, null);
});

import { splitItems, missionList } from '../missions.js';

test('splitItems: čárky, středníky, řádky, odrážky', () => {
  assert.deepEqual(splitItems('mléko, chleba;máslo\n- vejce\n\n'), ['mléko', 'chleba', 'máslo', 'vejce']);
  assert.deepEqual(splitItems('  rohlíky 10 ks  '), ['rohlíky 10 ks']);
  assert.deepEqual(splitItems(''), []);
});

test('missionList: pole items má přednost, jinak seznam z popisu', () => {
  assert.deepEqual(missionList({ description: 'Dojdi na nákup.', items: ['mléko', 'chleba'] }), { intro: 'Dojdi na nákup.', items: ['mléko', 'chleba'] });
  assert.deepEqual(missionList({ description: 'a,b,c' }).items, ['a', 'b', 'c']);
  assert.equal(missionList({ description: 'Jen text.', items: [] }), null);
  assert.equal(missionList({}), null);
});
