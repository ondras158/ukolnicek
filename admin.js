// Historie všech misí pro zadavatele: souhrn podle hráčů a tabulka včetně smazaných.
import { createStore } from './store.js';
import {
  RELATIONS, typeOf, playersFrom, missionsFrom, missionStatus, durationMs, formatDuration, playerStats, fem,
} from './missions.js';

const $ = (sel) => document.querySelector(sel);
const STATUS_LABEL = { active: 'Aktivní', done: 'Splněno', deleted: 'Smazáno' };

let players = [];
let missions = [];

function formatTime(ts) {
  if (typeof ts !== 'number') return '—';
  return new Date(ts).toLocaleString('cs-CZ', {
    day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function playerLabel(id) {
  const p = players.find((x) => x.id === id);
  if (!p) return 'Neznámý hráč';
  return p.deleted ? `${p.name} (smazán${fem(p, '', 'a')})` : p.name;
}

function renderSummary() {
  const box = $('#summary');
  const cards = players.map((p) => {
    const s = playerStats(missions, p.id);
    const c = el('div', 'sum-card' + (p.deleted ? ' gone' : ''));
    const head = el('div', 'sum-head');
    const av = el('span', 'avatar small');
    if (p.photo) {
      const img = el('img');
      img.src = p.photo;
      img.alt = '';
      av.append(img);
    } else {
      av.textContent = (p.name || '?').charAt(0).toUpperCase();
    }
    const name = el('div', 'sum-name', playerLabel(p.id));
    name.append(el('small', null, RELATIONS[p.relation].label));
    head.append(av, name);
    const nums = el('div', 'sum-nums');
    const num = (n, label) => {
      const d = el('div', 'sum-num');
      d.append(el('b', null, n), el('span', null, label));
      return d;
    };
    nums.append(
      num(s.done, 'splněno'),
      num(s.active, 'aktivní'),
      num(s.deleted, 'smazáno'),
      num(formatDuration(s.avgMs), 'průměrná doba'),
    );
    c.append(head, nums);
    return c;
  });
  box.replaceChildren(...cards);
  box.hidden = !cards.length;
}

function renderFilters() {
  const sel = $('#f-player');
  const current = sel.value;
  sel.replaceChildren(new Option('Všichni', 'all'), ...players.map((p) => new Option(playerLabel(p.id), p.id)));
  sel.value = [...sel.options].some((o) => o.value === current) ? current : 'all';
}

function renderRows() {
  const fp = $('#f-player').value;
  const fs = $('#f-status').value;
  const list = missions
    .filter((m) => fp === 'all' || m.playerId === fp)
    .filter((m) => fs === 'all' || missionStatus(m) === fs)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  $('#rows').replaceChildren(...list.map((m) => {
    const t = typeOf(m.type);
    const st = missionStatus(m);
    const tr = el('tr', `st-${st}`);
    tr.style.setProperty('--c', t.color);
    const title = el('td', 'h-title');
    title.append(el('span', 'h-icon', t.icon));
    const tt = el('span', null, m.title);
    if (m.place) tt.append(el('small', null, `📍 ${m.place}`));
    title.append(tt);
    const cells = [
      title,
      el('td', null, playerLabel(m.playerId)),
      el('td', null, formatTime(m.createdAt)),
      el('td', null, m.doneAt ? formatTime(m.doneAt) : '—'),
      el('td', null, formatDuration(durationMs(m))),
      el('td', 'h-reward', m.reward || '—'),
    ];
    const status = el('td');
    status.append(el('span', `status ${st}`, STATUS_LABEL[st]));
    if (st === 'deleted' && m.deletedAt) status.append(el('small', null, formatTime(m.deletedAt)));
    cells.push(status);
    const labels = ['', 'Hráč', 'Zadáno', 'Splněno', 'Doba', 'Odměna', 'Stav'];
    cells.forEach((c, i) => { if (labels[i]) c.dataset.label = labels[i]; });
    tr.append(...cells);
    return tr;
  }));
  $('#empty').hidden = list.length > 0;
  $('#f-count').textContent = `${list.length} ${list.length === 1 ? 'mise' : list.length >= 2 && list.length <= 4 ? 'mise' : 'misí'}`;
}

function render() {
  renderSummary();
  renderFilters();
  renderRows();
}

$('#f-player').addEventListener('change', renderRows);
$('#f-status').addEventListener('change', renderRows);

async function start() {
  let store;
  try {
    store = await createStore();
  } catch (err) {
    console.error(err);
    $('#error').textContent = 'Nepodařilo se připojit ke sdílenému úložišti.';
    $('#error').hidden = false;
    return;
  }
  $('#mode').textContent = store.shared ? '🌐 Sdílené mise' : '💾 Jen v tomto prohlížeči';
  store.subscribe((items) => {
    players = playersFrom(items);
    missions = missionsFrom(items);
    render();
  }, (err) => {
    console.error(err);
    $('#error').textContent = 'Historii se nepodařilo načíst. Zkontroluj pravidla Firestore.';
    $('#error').hidden = false;
  });
}

start();
