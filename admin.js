// Historie všech misí pro zadavatele: souhrn podle hráčů a tabulka včetně smazaných.
import { createStore } from './store.js';
import {
  RELATIONS, typeOf, playersFrom, missionsFrom, missionStatus, durationMs, formatDuration, playerStats, fem, playerXp, levelFor, rankTitle, participants, isParticipant, confirmedList, confirmNeed, rewardStatus,
  CONFIG_ID, GIVER_ID,
} from './missions.js';
import { fetchPublicKey } from './push.js';
import { searchPlaces } from './search.js';

const $ = (sel) => document.querySelector(sel);
const STATUS_LABEL = { active: 'Aktivní', done: 'Splněno', deleted: 'Smazáno' };

let players = [];
let missions = [];
let config = {};
let giverDoc = {};
let store;
let legacyCount = 0; // mise bez createdBy (z doby jednoho zadavatele)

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

function playersCell(ids, missing = '❓ Bez hráče') {
  if (ids.length <= 1) return playerCell(ids[0], missing);
  const td = el('td');
  const box = el('div', 'multi');
  ids.forEach((id) => box.append(playerCell(id).firstChild));
  td.append(box);
  return td;
}

function playerCell(id, missing = '❓ Bez hráče') {
  const td = el('td');
  const p = players.find((x) => x.id === id);
  const wrap = el('span', 'm-player');
  if (p) {
    const av = el('span', 'avatar micro');
    if (p.photo) {
      const img = el('img');
      img.src = p.photo;
      img.alt = '';
      av.append(img);
    } else {
      av.textContent = (p.name || '?').charAt(0).toUpperCase();
    }
    wrap.append(av, document.createTextNode(playerLabel(id)));
  } else {
    wrap.textContent = missing;
  }
  td.append(wrap);
  return td;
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
    const lv = levelFor(playerXp(missions, p.id));
    nums.append(
      num(`⚡ ${lv.level}`, `${rankTitle(lv, p)} · ${lv.xp} XP`),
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
    .filter((m) => fp === 'all' || isParticipant(m, fp))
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
      playersCell(participants(m)),
      playerCell(m.createdBy, '—'),
      el('td', null, formatTime(m.createdAt)),
      el('td', null, m.doneAt ? formatTime(m.doneAt) : '—'),
      el('td', null, formatDuration(durationMs(m))),
      (() => {
        const td = el('td', 'h-reward', m.reward || '—');
        const rs = rewardStatus(m);
        if (rs === 'given') td.append(el('small', null, `✅ předáno ${formatTime(m.rewardGivenAt)}`));
        if (rs === 'pending') td.append(el('small', null, '⏳ čeká na předání'));
        return td;
      })(),
    ];
    const status = el('td');
    status.append(el('span', `status ${st}`, STATUS_LABEL[st]));
    if (st === 'deleted' && m.deletedAt) status.append(el('small', null, formatTime(m.deletedAt)));
    const who = participants(m);
    if (st === 'done' && m.doneBy && !who.includes(m.doneBy)) {
      const by = players.find((x) => x.id === m.doneBy);
      if (by) status.append(el('small', null, `${fem(by, 'uznal', 'uznala')} ${by.name}`));
    }
    if (who.length > 1 && st !== 'deleted') {
      const ok = confirmedList(m).map((id) => players.find((x) => x.id === id)?.name || '?');
      status.append(el('small', null, st === 'done' ? `potvrdili: ${ok.join(', ')}` : `potvrzeno ${ok.length}/${confirmNeed(m)}`));
    }
    cells.push(status);
    const labels = ['', 'Pro koho', 'Zadal', 'Zadáno', 'Splněno', 'Doba', 'Odměna', 'Stav'];
    cells.forEach((c, i) => { if (labels[i]) c.dataset.label = labels[i]; });
    tr.append(...cells);
    return tr;
  }));
  $('#empty').hidden = list.length > 0;
  $('#f-count').textContent = `${list.length} ${list.length === 1 ? 'mise' : list.length >= 2 && list.length <= 4 ? 'mise' : 'misí'}`;
}

function devicesLabel(n) {
  if (!n) return 'zatím žádný telefon';
  return `${n} ${n === 1 ? 'telefon' : n <= 4 ? 'telefony' : 'telefonů'}`;
}

function renderNotify() {
  $('#ns-state').textContent = config.pushWorker ? '· zapnuto ✅' : '· nenastaveno';
  if (config.pushWorker && !$('#ns-url').value) $('#ns-url').value = config.pushWorker;
  const rows = players.filter((p) => !p.deleted).map((p) => [`🎮 ${p.name}`, (p.push || []).length]);
  $('#ns-devices').replaceChildren(...rows.map(([name, n]) => el('li', null, `${name}: ${devicesLabel(n)}`)));
}

function renderLegacy() {
  $('#legacy-box').hidden = !legacyCount;
  if (!legacyCount) return;
  const sel = $('#legacy-creator');
  sel.replaceChildren(new Option('— nikdo —', ''), ...players.filter((p) => !p.deleted).map((p) => new Option(p.name, p.id)));
  sel.value = config.legacyCreator || '';
  $('#legacy-info').textContent = `(${legacyCount} ${legacyCount === 1 ? 'mise' : legacyCount <= 4 ? 'mise' : 'misí'}) – tomu půjdou upozornění na jejich splnění a bude je moct upravovat.`;
}

$('#legacy-creator').addEventListener('change', (e) => {
  run(store.set(CONFIG_ID, { kind: 'config', legacyCreator: e.target.value || null }));
});

function run(promise) {
  return promise.catch((err) => {
    console.error(err);
    $('#error').textContent = 'Změnu se nepodařilo uložit.';
    $('#error').hidden = false;
  });
}

function renderGoogle() {
  const has = !!config.googleMapsKey;
  $('#gs-state').textContent = has ? '· zapnuto ✅' : '· nenastaveno';
  $('#gs-remove').hidden = !has;
  if (has && !$('#gs-key').value) $('#gs-key').value = config.googleMapsKey;
}

// Prohlížeč posílá Googlu u hledání jen doménu (bez cesty), proto omezení na celou doménu.
$('#gs-referrer').textContent = `${location.origin}/*`;

$('#gs-save').addEventListener('click', async () => {
  const key = $('#gs-key').value.trim();
  const out = $('#gs-result');
  if (!/^AIza[\w-]{20,}$/.test(key)) {
    out.textContent = 'Tohle nevypadá jako Google klíč – má začínat „AIza“.';
    return;
  }
  out.textContent = 'Zkouším hledat „Václavské náměstí“…';
  try {
    const res = await searchPlaces('Václavské náměstí Praha', { googleKey: key, strict: true });
    if (!res.length) throw new Error('Google nic nevrátil.');
    await store.set(CONFIG_ID, { kind: 'config', googleMapsKey: key });
    out.textContent = `✅ Funguje (našel: ${res[0].name}). Klíč je uložený – hledání v appce teď jde přes Google.`;
  } catch (err) {
    console.error(err);
    out.textContent = `❌ ${err.message || 'Nefunguje.'} Zkontroluj, že máš zapnuté obě služby (krok 3), propojenou fakturaci (krok 2) a v omezení webu adresu z kroku 4. Po změně v Googlu to může pár minut trvat – pak obnov tuhle stránku a zkus to znovu.`;
  }
});

$('#gs-remove').addEventListener('click', async () => {
  if (!confirm('Odebrat Google klíč? Hledání pojede zase přes OpenStreetMap.')) return;
  await run(store.set(CONFIG_ID, { kind: 'config', googleMapsKey: null }));
  $('#gs-key').value = '';
  $('#gs-result').textContent = 'Klíč odebrán.';
});

function render() {
  renderGoogle();
  renderLegacy();
  renderSummary();
  renderFilters();
  renderRows();
  renderNotify();
}

// ---------- nastavení upozornění ----------

$('#ns-origin').textContent = location.origin;

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    $('#ns-result').textContent = okMsg;
  } catch {
    $('#ns-result').textContent = 'Kopírování se nepovedlo – označ text ručně a zkopíruj ho.';
  }
}

$('#ns-gen').addEventListener('click', async () => {
  if (config.pushWorker && !confirm('Upozornění už běží. Nový klíč znamená, že se v Cloudflare musí vyměnit a všechny telefony znovu zapnout upozornění. Pokračovat?')) return;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const ta = $('#ns-key');
  ta.value = JSON.stringify({ kty, crv, x, y, d });
  ta.hidden = false;
  $('#ns-copy-key').hidden = false;
  ta.select();
});

$('#ns-copy-key').addEventListener('click', () => copyText($('#ns-key').value, '🔑 Klíč zkopírován. Vlož ho v Cloudflare jako Secret VAPID_KEY.'));

$('#ns-copy-code').addEventListener('click', async () => {
  try {
    const res = await fetch('push-worker/mise-push.js', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    await copyText(await res.text(), '📋 Kód odesílače zkopírován. Vlož ho v Cloudflare místo obsahu worker.js.');
  } catch {
    window.open('push-worker/mise-push.js', '_blank');
  }
});

$('#ns-save').addEventListener('click', async () => {
  const url = $('#ns-url').value.trim().replace(/\/+$/, '');
  const out = $('#ns-result');
  if (!/^https:\/\/[^\s/]+/.test(url)) {
    out.textContent = 'Zadej celou adresu začínající https://';
    return;
  }
  out.textContent = 'Zkouším spojení…';
  try {
    await fetchPublicKey(url);
  } catch (err) {
    out.textContent = err instanceof TypeError
      ? '❌ Odesílač neodpovídá. Zkontroluj adresu a hodnotu ALLOWED_ORIGIN.'
      : `❌ ${err.message} Zkontroluj, že je nastavený Secret VAPID_KEY a že jsi dal Deploy.`;
    return;
  }
  try {
    await store.set(CONFIG_ID, { kind: 'config', pushWorker: url });
    out.textContent = '✅ Odesílač funguje a je uložený. Teď zapni upozornění na telefonech (krok 4).';
  } catch (err) {
    console.error(err);
    out.textContent = '❌ Adresu se nepodařilo uložit. Zkontroluj připojení.';
  }
});

$('#f-player').addEventListener('change', renderRows);
$('#f-status').addEventListener('change', renderRows);

async function start() {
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
    config = items.find((x) => x.id === CONFIG_ID) || {};
    giverDoc = items.find((x) => x.id === GIVER_ID) || {};
    players = playersFrom(items);
    missions = missionsFrom(items);
    legacyCount = items.filter((d) => d.title && !d.kind && !d.createdBy).length;
    render();
  }, (err) => {
    console.error(err);
    $('#error').textContent = 'Historii se nepodařilo načíst. Zkontroluj pravidla Firestore.';
    $('#error').hidden = false;
  });
}

start();
