import { createStore } from './store.js';
import { createMap } from './map.js';
import { searchPlaces } from './search.js';
import { resizeImage } from './photo.js';
import {
  isStandalone, isIos, pushSupported, permission, registerServiceWorker, currentSubscription,
  subscribe, unsubscribe, sendNotification,
} from './push.js';
import {
  MISSION_TYPES, PRESETS, RELATIONS, LEVELS, XP_BASE, XP_ON_TIME, XP_FAST, XP_SELF, missionXp, playerXp, levelFor, rankTitle,
  rewardStatus, rewardsFor, rewardGivenPatch,
  participants, isParticipant, confirmNeed, confirmedList, creditedPlayers, confirmPatch, acknowledgePatch, reopenPatch, typeOf, sortMissions, stats, navUrl, formatDue, todayISO,
  hasLocation, playersFrom, missionsFrom, fem, parseList, listKey, splitItems, missionList, CONFIG_ID, GIVER_ID, mergeSubscription, removeEndpoints,
} from './missions.js';

const ROLE_KEY = 'ukolnicek.role';
const VIEW_KEY = 'ukolnicek.view2';
const INSTALL_DISMISS_KEY = 'ukolnicek.installDismissed';

const $ = (sel) => document.querySelector(sel);

let store;
let map = null;
let allMissions = []; // včetně smazaných
let players = [];
let config = {}; // dokument _config (adresa odesílače upozornění)
let giverDoc = {}; // starý dokument _giver – jen kvůli úklidu odběrů
let installPrompt = null; // Android: událost beforeinstallprompt
let loaded = false;
// role: 'player:<id>' (kdo jsem na tomto telefonu) | null
let role = localStorage.getItem(ROLE_KEY);
let view = localStorage.getItem(VIEW_KEY) || 'mine'; // 'mine' | 'given' | 'all'
let openId = null;
let draft = null; // { lat, lng, place } pro rozpracovanou misi
let editingPlayerId = null; // null = nový hráč
let editingMissionId = null; // null = nová mise
let draftItems = []; // položky seznamu v rozpracované misi
const celebrated = new Set();

// ---------- pomocné ----------

function showError(message, err) {
  if (err) console.error(err);
  $('#error').textContent = message;
  $('#error').hidden = false;
}

function run(promise) {
  return promise.catch((err) => showError('Změnu se nepodařilo uložit. Zkontroluj připojení.', err));
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

function newPlayerId() {
  const rnd = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
  return `player_${rnd}`;
}

const myPlayerId = () => (role?.startsWith('player:') ? role.slice(7) : null);
const playerById = (id) => players.find((p) => p.id === id);
const activePlayers = () => players.filter((p) => !p.deleted);

function playerName(p) {
  return p?.name || 'Hráč';
}

function setAvatar(img, initial, photo, name) {
  img.hidden = !photo;
  if (photo) img.src = photo;
  initial.hidden = !!photo;
  initial.textContent = (name || '?').charAt(0).toUpperCase();
}

function avatarEl(p, cls = 'avatar small') {
  const wrap = document.createElement('span');
  wrap.className = cls;
  const img = document.createElement('img');
  img.alt = '';
  const ini = document.createElement('span');
  wrap.append(img, ini);
  setAvatar(img, ini, p?.photo, p?.name);
  return wrap;
}

function openDialog(d) {
  if (!d.open) d.showModal();
}

// Upravit/smazat misi smí ten, kdo ji zadal (mise bez známého zadavatele kdokoli).
function canManage(m) {
  return !m.createdBy || m.createdBy === myPlayerId() || !playerById(m.createdBy);
}

// Mise pro aktuální pohled (bez smazaných).
function visibleMissions() {
  const me = myPlayerId();
  const live = allMissions.filter((m) => !m.deleted);
  if (view === 'given') return live.filter((m) => m.createdBy === me);
  if (view === 'rewards') return [];
  if (view === 'all') {
    return live.filter((m) => participants(m).some((id) => !playerById(id)?.deleted));
  }
  return live.filter((m) => isParticipant(m, me));
}

// „Nikki“, „Nikki a Ondra“, „Nikki, Ondra a PaiMei“
function namesOf(ids) {
  const n = ids.map((id) => playerName(playerById(id)));
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} a ${n[n.length - 1]}` : (n[0] || '');
}

// ---------- role ----------

function renderRoleScreen() {
  const list = activePlayers();
  const box = $('#role-players');
  box.replaceChildren(...list.map((p) => {
    const b = document.createElement('button');
    b.className = 'role-btn player-btn';
    b.append(avatarEl(p));
    const t = document.createElement('span');
    t.className = 'player-btn-text';
    t.textContent = playerName(p);
    const sm = document.createElement('small');
    sm.textContent = RELATIONS[p.relation].label;
    t.append(sm);
    b.append(t);
    b.addEventListener('click', () => setRole(`player:${p.id}`));
    return b;
  }));
  $('#role-no-players').hidden = !!list.length || !loaded;
}

function setRole(r) {
  role = r;
  if (r) localStorage.setItem(ROLE_KEY, r);
  else localStorage.removeItem(ROLE_KEY);
  applyRole();
}

function applyRole() {
  // Zadavatel už neexistuje – telefon si vybere svůj profil.
  if (role === 'giver') {
    role = null;
    localStorage.removeItem(ROLE_KEY);
  }
  // Stará hodnota z verze pro jednoho hráče.
  if (role === 'player' && loaded) {
    const list = activePlayers();
    role = list.length === 1 ? `player:${list[0].id}` : null;
    if (role) localStorage.setItem(ROLE_KEY, role); else localStorage.removeItem(ROLE_KEY);
  }
  // Hráč, který mezitím zmizel.
  if (myPlayerId() && loaded && !activePlayers().some((p) => p.id === myPlayerId())) {
    role = null;
    localStorage.removeItem(ROLE_KEY);
  }
  const valid = !!myPlayerId();
  $('#role-screen').hidden = valid;
  $('#app').hidden = !valid;
  if (!valid) {
    renderRoleScreen();
    return;
  }
  if (!map) initMap();
  map?.invalidate();
  render();
  syncMySubscription();
}

$('#switch-role').addEventListener('click', () => setRole(null));
$('#role-new').addEventListener('click', () => openProfile(null, { pickAfter: true }));

document.querySelectorAll('#view-tabs [data-view]').forEach((b) => {
  b.addEventListener('click', () => {
    const wasRewards = view === 'rewards';
    view = b.dataset.view;
    localStorage.setItem(VIEW_KEY, view);
    render();
    if (wasRewards && view !== 'rewards') map?.invalidate(); // mapa byla skrytá
  });
});

// ---------- mapa ----------

function initMap() {
  map = createMap($('#map'));
  if (!map) {
    $('#map').hidden = true;
    $('#map-missing').hidden = false;
  }
}

// ---------- vykreslení ----------

function missionItem(m) {
  const t = typeOf(m.type);
  const li = $('#mission-template').content.firstElementChild.cloneNode(true);
  li.style.setProperty('--c', t.color);
  li.querySelector('.m-icon').textContent = t.icon;
  li.querySelector('.m-title').textContent = m.title;
  const meta = [];
  const metaEl = li.querySelector('.m-meta');
  const person = (id, prefix, missing) => {
    const p = playerById(id);
    if (typeof prefix === 'function') prefix = prefix(p);
    const who = document.createElement('span');
    who.className = 'm-player';
    if (p) {
      if (prefix) who.append(document.createTextNode(prefix));
      who.append(avatarEl(p, 'avatar micro'), document.createTextNode(playerName(p)));
    } else {
      who.textContent = missing;
      who.classList.add('none');
    }
    return who;
  };
  const sep = () => document.createTextNode(' · ');
  const who = participants(m);
  if (view === 'mine') {
    const others = who.filter((id) => id !== myPlayerId());
    others.forEach((id, i) => metaEl.append(...(i ? [document.createTextNode(' + ')] : [document.createTextNode('👥 ')]), person(id, '', '')));
    if (m.createdBy && !who.includes(m.createdBy)) {
      if (others.length) metaEl.append(sep());
      metaEl.append(person(m.createdBy, (p) => `${fem(p, 'zadal', 'zadala')} `, ''));
    }
  } else {
    if (!who.length) metaEl.append(person(null, '', '❓ Bez hráče'));
    who.forEach((id, i) => metaEl.append(...(i ? [document.createTextNode(' + ')] : []), person(id, '', '❓')));
    if (view === 'all' && m.createdBy && !who.includes(m.createdBy) && playerById(m.createdBy)) {
      metaEl.append(sep(), person(m.createdBy, (p) => `${fem(p, 'zadal', 'zadala')} `, ''));
    }
  }
  [...metaEl.querySelectorAll('.m-player.none')].forEach((x) => { if (!x.textContent) x.remove(); });
  meta.push(t.label);
  const due = formatDue(m.due, todayISO());
  if (due && !m.done) meta.push(`⏱ ${due}`);
  if (who.length > 1 && !m.done) meta.push(`👥 potvrzeno ${confirmedList(m).length}/${confirmNeed(m)}`);
  if (!hasLocation(m)) meta.push('bez místa');
  const list = missionList(m);
  if (list) {
    const checked = new Set(m.checked || []);
    meta.push(`☑ ${list.items.filter((it) => checked.has(listKey(it))).length}/${list.items.length}`);
  }
  metaEl.append(document.createTextNode((metaEl.childNodes.length ? ' · ' : '') + meta.join(' · ')));
  if (m.due && m.due < todayISO() && !m.done) li.classList.add('overdue');
  li.querySelector('.m-reward').textContent = m.reward ? `🎁 ${m.reward}` : '';
  li.addEventListener('click', () => openCard(m.id));
  return li;
}

function renderTabs() {
  document.querySelectorAll('#view-tabs [data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
}

function renderHud() {
  const me = myPlayerId();
  const p = playerById(me);
  const s2 = stats(allMissions.filter((m) => isParticipant(m, me)));
  $('#hud-name').textContent = playerName(p);
  $('#hud-relation').textContent = p ? RELATIONS[p.relation].label : '';
  setAvatar($('#hud-photo'), $('#hud-initial'), p?.photo, p?.name);
  $('#hud-done').textContent = s2.done;
  $('#hud-active').textContent = s2.active;
  $('#role-label').textContent = `🎮 ${playerName(p)}`;
  const lv = levelFor(playerXp(allMissions, me));
  $('#hud-lv').textContent = lv.level;
  $('#hud-rank').textContent = rankTitle(lv, p);
  $('#hud-xp').textContent = `${lv.into}/${lv.need} XP`;
  $('#hud-level').title = `${lv.xp} XP celkem – klepni pro přehled úrovní`;
  $('#hud-xp-fill').style.width = `${Math.round(lv.progress * 100)}%`;
  checkLevelUp(lv, p);
}

// ---------- úrovně ----------

const levelKey = (id) => `ukolnicek.level.${id}`;

// Postup na vyšší úroveň oslavíme jednou na každém telefonu (i když misi uznal někdo jiný).
function checkLevelUp(lv, p) {
  const key = levelKey(myPlayerId());
  const seen = Number(localStorage.getItem(key));
  localStorage.setItem(key, String(lv.level));
  if (!seen || lv.level <= seen || !$('#passed').hidden) return;
  showOverlay({
    small: 'nová úroveň',
    big: `ÚROVEŇ ${lv.level}`,
    title: '',
    rewardLabel: 'Hodnost',
    reward: rankTitle(lv, p),
  });
}

function renderLevels() {
  const me = myPlayerId();
  const p = playerById(me);
  const lv = levelFor(playerXp(allMissions, me));
  const left = lv.need - lv.into;
  $('#lv-now').innerHTML = '';
  $('#lv-now').append(
    'Máš ', Object.assign(document.createElement('b'), { textContent: `${lv.xp} XP` }),
    ` · úroveň ${lv.level} (${rankTitle(lv, p)}). Do další úrovně chybí ${left} XP.`,
  );
  $('#lv-rules').innerHTML = `
    <li><b>+${XP_BASE} XP</b> za každou splněnou misi</li>
    <li><b>+${XP_ON_TIME} XP</b> když ji splníš v termínu</li>
    <li><b>+${XP_FAST} XP</b> bleskovka – splněno do 2 hodin od zadání</li>
    <li><b>jen +${XP_SELF} XP</b> za misi, kterou si zadáš ${fem(p, 'sám', 'sama')} sobě</li>`;
  $('#lv-list').replaceChildren(...LEVELS.map((L, i) => {
    const li = document.createElement('li');
    const n = i + 1;
    li.className = (lv.level >= n ? 'got' : '') + (Math.min(lv.level, LEVELS.length) === n ? ' now' : '');
    const b = document.createElement('span');
    b.className = 'lv-badge';
    b.textContent = n;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = fem(p, L.m, L.f);
    const x = document.createElement('small');
    x.textContent = `${L.xp} XP`;
    li.append(b, t, x);
    return li;
  }));
}

$('#hud-level').addEventListener('click', () => { renderLevels(); openDialog($('#levels')); });
$('#levels-close').addEventListener('click', () => $('#levels').close());

function render() {
  if (!myPlayerId()) return;
  renderTabs();
  const visible = visibleMissions();
  const all = sortMissions(visible);
  const active = all.filter((m) => !m.done);
  const done = all.filter((m) => m.done);

  renderHud();

  $('#active-list').replaceChildren(...active.map(missionItem));
  $('#active-empty').hidden = active.length > 0;
  $('#app').classList.toggle('rewards-mode', view === 'rewards');
  renderRewards();
  $('#active-empty').textContent = {
    rewards: '',
    mine: 'Zatím pro tebe žádná mise. Čekej na zadání… nebo nějakou zadej ostatním!',
    given: 'Zatím jsi nikomu nic nezadal. Klepni na „＋ Nová mise“.',
    all: 'Žádná aktivní mise.',
  }[view];

  $('#done-list').replaceChildren(...done.map(missionItem));
  $('#done-count').textContent = done.length ? `(${done.length})` : '';
  $('#done-section').hidden = done.length === 0;
  $('#clear-done').hidden = !done.some((m) => m.createdBy === myPlayerId());

  const badge = view !== 'mine'
    ? (m) => participants(m).slice(0, 3).map((id) => playerName(playerById(id)).charAt(0).toUpperCase()).join('')
    : () => '';
  map?.setMissions(active, (m) => openCard(m.id), badge);

  if (openId) {
    const m = allMissions.find((x) => x.id === openId && !x.deleted);
    if (m) fillCard(m);
    else $('#card').close();
  }
  if ($('#players').open) renderPlayersList();
}

// ---------- odměny ----------

const shortDate = (ms) => new Date(ms).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });

function rewardItem(m, kind) {
  const t = typeOf(m.type);
  const li = document.createElement('li');
  li.className = `reward-item ${kind}${m.deleted ? ' gone' : ''}`;
  li.style.setProperty('--c', t.color);
  const icon = document.createElement('span');
  icon.className = 'ri-icon';
  icon.textContent = t.icon;
  const txt = document.createElement('span');
  txt.className = 'ri-text';
  const b = document.createElement('b');
  b.textContent = m.title;
  const rw = document.createElement('span');
  rw.className = 'ri-reward';
  rw.textContent = `🎁 ${m.reward}`;
  const sm = document.createElement('small');
  const creator = playerById(m.createdBy);
  const info = [];
  if (kind === 'give') info.push(`pro ${namesOf(participants(m))}`);
  else if (kind === 'get') info.push(`${fem(creator, 'zadal', 'zadala')} ${playerName(creator)}`);
  else info.push(m.createdBy === myPlayerId() ? `pro ${namesOf(participants(m))}` : `${fem(creator, 'zadal', 'zadala')} ${playerName(creator)}`);
  if (m.doneAt) info.push(`splněno ${shortDate(m.doneAt)}`);
  if (kind === 'given' && m.rewardGivenAt) info.push(`předáno ${shortDate(m.rewardGivenAt)}`);
  sm.textContent = info.join(' · ');
  txt.append(b, rw, sm);
  li.append(icon, txt);
  if (kind === 'give') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'small primary';
    btn.textContent = '🎁 Předáno';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      markRewardGiven(m);
    });
    li.append(btn);
  }
  if (!m.deleted) li.addEventListener('click', () => openCard(m.id));
  return li;
}

function renderRewards() {
  const r = rewardsFor(allMissions, myPlayerId());
  const waiting = r.toGive.length + r.toGet.length;
  $('#rewards-badge').textContent = waiting;
  $('#rewards-badge').hidden = !waiting;
  if (view !== 'rewards') return;
  $('#rw-give').replaceChildren(...r.toGive.map((m) => rewardItem(m, 'give')));
  $('#rw-give-empty').hidden = r.toGive.length > 0;
  $('#rw-get').replaceChildren(...r.toGet.map((m) => rewardItem(m, 'get')));
  $('#rw-get-empty').hidden = r.toGet.length > 0;
  $('#rw-given').replaceChildren(...r.given.map((m) => rewardItem(m, 'given')));
  $('#rw-given-count').textContent = r.given.length ? `(${r.given.length})` : '';
  $('#rw-given-section').hidden = !r.given.length;
}

function renderCardReward(m) {
  const st = rewardStatus(m);
  const box = $('#card-reward-state');
  box.hidden = !st;
  if (!st) return;
  const can = canManage(m);
  if (st === 'given') {
    const by = playerById(m.rewardGivenBy);
    $('#card-reward-text').textContent = `✅ Odměna předána ${shortDate(m.rewardGivenAt)}${by ? ` (${playerName(by)})` : ''}`;
  } else {
    $('#card-reward-text').textContent = '⏳ Odměna čeká na předání';
  }
  $('#card-reward-give').hidden = st !== 'pending' || !can;
  $('#card-reward-undo').hidden = st !== 'given' || !can;
}

function markRewardGiven(m) {
  const me = myPlayerId();
  const meP = playerById(me);
  run(store.update(m.id, rewardGivenPatch(me)));
  toast(`🎁 Odměna „${m.reward}“ předána`);
  participants(m).filter((id) => id !== me).forEach((id) => {
    const p = playerById(id);
    if (p) {
      notify(p.id, p.push, {
        title: `🎁 Odměna předána: ${m.reward}`,
        body: `${m.title} · ${fem(meP, 'předal', 'předala')} ${playerName(meP)}`,
        missionId: m.id,
      });
    }
  });
}

$('#card-reward-give').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (m) markRewardGiven(m);
});

$('#card-reward-undo').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (m && confirm('Vrátit odměnu mezi nepředané?')) run(store.update(m.id, { rewardGivenAt: null, rewardGivenBy: null }));
});

// ---------- karta mise ----------

function fillCard(m) {
  const t = typeOf(m.type);
  $('#card').style.setProperty('--c', t.color);
  $('#card-icon').textContent = t.icon;
  const me = myPlayerId();
  const creator = playerById(m.createdBy);
  const who = participants(m);
  const mine = who.includes(me);
  const typeLine = [t.label];
  if (!mine) typeLine.push(`pro ${namesOf(who) || '?'}`);
  else if (who.length > 1) typeLine.push(`👥 ${namesOf(who.filter((id) => id !== me))}`);
  if (creator && m.createdBy !== me) typeLine.push(`${fem(creator, 'zadal', 'zadala')} ${playerName(creator)}`);
  if (m.done) typeLine.push('splněno');
  $('#card-type').textContent = typeLine.join(' · ');
  $('#card-title').textContent = m.title;
  const list = missionList(m);
  const descText = list ? list.intro : (m.description || '');
  $('#card-desc').textContent = descText;
  $('#card-desc').hidden = !descText;
  renderChecklist(m, list);
  $('#card-due').textContent = formatDue(m.due, todayISO());
  $('#card-due-row').hidden = !m.due;
  $('#card-place').textContent = m.place || (hasLocation(m) ? 'Na mapě' : '');
  $('#card-place-row').hidden = !hasLocation(m);
  $('#card-reward').textContent = m.reward || '—';
  renderCardReward(m);
  const url = navUrl(m);
  $('#card-nav').hidden = !url || m.done;
  if (url) $('#card-nav').href = url;
  // Účastník potvrzuje své splnění; zadavatel může misi uznat za všechny.
  const confirmed = confirmedList(m);
  const iConfirmed = confirmed.includes(me);
  const btn = $('#card-complete');
  let label = '';
  if (mine && !iConfirmed) {
    if (m.done) label = `✓ ${fem(playerById(me), 'Byl', 'Byla')} jsem u toho`;
    else label = who.length > 1 ? '✓ Potvrdit splnění' : '✓ Splnit misi';
  } else if (!mine && !m.done && canManage(m)) {
    label = '✓ Uznat splnění';
  }
  btn.hidden = !label;
  btn.textContent = label;
  const status = $('#card-confirm');
  if (who.length > 1) {
    const waiting = who.filter((id) => !confirmed.includes(id));
    const parts = [];
    if (confirmed.length) parts.push(`✓ ${namesOf(confirmed)}`);
    if (!m.done) parts.push(`potvrzeno ${confirmed.length}/${confirmNeed(m)}`);
    else if (waiting.length) parts.push(`nepotvrdil${waiting.length > 1 ? 'i' : fem(playerById(waiting[0]), '', 'a')}: ${namesOf(waiting)}`);
    status.textContent = `👥 ${parts.join(' · ')}`;
    status.hidden = false;
  } else {
    status.hidden = true;
  }
  $('#card-reopen').hidden = !m.done || !canManage(m);
  $('#card-edit').hidden = !canManage(m);
  $('#card-delete').hidden = !canManage(m);
}

// Odškrtávací seznam z popisu mise. Odškrtnuté položky se ukládají k misi (pole checked).
function renderChecklist(m, list) {
  const box = $('#card-list');
  box.hidden = !list;
  if (!list) return;
  const checked = new Set(m.checked || []);
  const done = list.items.filter((it) => checked.has(listKey(it))).length;
  const left = list.items.length - done;
  $('#card-list-count').textContent = left && done ? `${done}/${list.items.length} · zbývá ${left}` : `${done}/${list.items.length}`;
  // Nejdřív to, co zbývá; odškrtnuté na konec (pořadí uvnitř skupin zůstává).
  const ordered = [
    ...list.items.filter((it) => !checked.has(listKey(it))),
    ...list.items.filter((it) => checked.has(listKey(it))),
  ];
  const ul = $('#card-list-items');
  ul.replaceChildren(...ordered.map((it) => {
    const key = listKey(it);
    const li = document.createElement('li');
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked.has(key);
    cb.disabled = !!m.done || (!isParticipant(m, myPlayerId()) && !canManage(m));
    cb.addEventListener('change', () => {
      const current = new Set(allMissions.find((x) => x.id === m.id)?.checked || []);
      if (cb.checked) current.add(key); else current.delete(key);
      label.classList.toggle('ticked', cb.checked);
      run(store.update(m.id, { checked: [...current] }));
    });
    const span = document.createElement('span');
    span.textContent = it.charAt(0).toUpperCase() + it.slice(1);
    label.classList.toggle('ticked', cb.checked);
    label.append(cb, span);
    li.append(label);
    return li;
  }));
  updateListFade();
}

// Ztmavený spodní okraj, dokud jsou pod seznamem další položky.
function updateListFade() {
  const ul = $('#card-list-items');
  ul.classList.toggle('more', ul.scrollHeight - ul.scrollTop - ul.clientHeight > 4);
}
$('#card-list-items').addEventListener('scroll', updateListFade, { passive: true });

function openCard(id) {
  const m = allMissions.find((x) => x.id === id);
  if (!m) return;
  openId = id;
  fillCard(m);
  if (hasLocation(m)) map?.focus(m.lat, m.lng);
  openDialog($('#card'));
  updateListFade(); // rozměry seznamu jsou známé až po otevření
}

$('#card').addEventListener('close', () => { openId = null; });
$('#card-close').addEventListener('click', () => $('#card').close());

// ---------- texty upozornění ----------

// „⏱ zítra · 📍 Fitness“ – co je u mise dobré vědět
function factsLine(m) {
  const f = [];
  const due = formatDue(m.due, todayISO());
  if (due && !m.done) f.push(`⏱ ${due}`);
  if (m.place) f.push(`📍 ${m.place}`);
  return f.join(' · ');
}

function rewardLine(m) {
  return m.reward ? `🎁 ${m.reward}` : '';
}

const lines = (...xs) => xs.filter(Boolean).join('\n');

function newMissionMessage(m, creator, recipientId) {
  const who = participants(m);
  const others = who.filter((id) => id !== recipientId);
  const head = [
    creator ? `${fem(creator, 'Zadal', 'Zadala')} ${playerName(creator)}` : '',
    others.length ? `👥 ${namesOf(others)}` : '',
    factsLine(m),
  ].filter(Boolean).join(' · ');
  return {
    title: `🎯 ${who.length > 1 ? 'Nová společná mise' : 'Nová mise'}: ${m.title}`,
    body: lines(head, rewardLine(m)),
    missionId: m.id,
  };
}

function sendNewMission(m, ids) {
  const creator = playerById(m.createdBy);
  ids.filter((id) => id !== myPlayerId()).forEach((id) => {
    const p = playerById(id);
    if (p) notify(p.id, p.push, newMissionMessage(m, creator, id));
  });
}

$('#card-complete').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (!m) return;
  $('#card').close();
  const me = myPlayerId();
  const meP = playerById(me);
  const now = Date.now();
  const who = participants(m);

  if (!who.includes(me)) {
    // Zadavatel uznal misi za účastníky – ti dostanou upozornění.
    const patch = acknowledgePatch(m, me, now);
    celebrated.add(m.id);
    run(store.update(m.id, patch));
    const after = { ...m, ...patch };
    toast(`✓ Mise uznána – ${who.map((id) => `${playerName(playerById(id))} +${missionXp(after, id).total} XP`).join(', ')}`);
    who.forEach((id) => {
      const p = playerById(id);
      if (p) {
        notify(p.id, p.push, {
          title: `★ Mise uznána: ${m.title}`,
          body: lines(`${fem(meP, 'Uznal', 'Uznala')} ${playerName(meP)} · +${missionXp(after, id).total} XP`, rewardLine(m)),
          missionId: m.id,
        });
      }
    });
    return;
  }

  const patch = confirmPatch(m, me, now);
  const after = { ...m, ...patch };
  if (after.done) {
    celebrated.add(m.id);
    showPassed(m, after); // dřív než uložení, ať sedí „úroveň před“
  }
  run(store.update(m.id, patch));
  const others = who.filter((id) => id !== me);
  if (!after.done) {
    // Společná mise čeká na další potvrzení.
    toast(`✓ Potvrzeno – čeká se na potvrzení: ${namesOf(others)}`);
    others.forEach((id) => {
      const p = playerById(id);
      if (p) {
        notify(p.id, p.push, {
          title: `⏳ Potvrď společnou misi: ${m.title}`,
          body: lines(`${playerName(meP)} ${fem(meP, 'potvrdil', 'potvrdila')} · chybí tvoje potvrzení`, rewardLine(m)),
          missionId: m.id,
        });
      }
    });
    return;
  }
  if (m.done) return; // pozdní potvrzení po splnění – jen body pro mě
  const waiting = others.filter((id) => !patch.confirmedBy.includes(id));
  waiting.forEach((id) => {
    const p = playerById(id);
    if (p) {
      notify(p.id, p.push, {
        title: `★ Společná mise splněna: ${m.title}`,
        body: lines(`Potvrdil${patch.confirmedBy.length > 1 ? 'i' : fem(meP, '', 'a')} ${namesOf(patch.confirmedBy)}`, `${fem(p, 'Byl', 'Byla')} jsi u toho? Potvrď a získej XP`),
        missionId: m.id,
      });
    }
  });
  others.filter((id) => patch.confirmedBy.includes(id)).forEach((id) => {
    const p = playerById(id);
    if (p) {
      notify(p.id, p.push, {
        title: `★ Společná mise splněna: ${m.title}`,
        body: lines(`${namesOf(patch.confirmedBy)} · +${missionXp(after, id).total} XP`, rewardLine(m)),
        missionId: m.id,
      });
    }
  });
  const creator = playerById(m.createdBy);
  if (creator && !who.includes(creator.id)) {
    const xp = patch.confirmedBy.length === 1 ? ` · +${missionXp(after, me).total} XP` : '';
    notify(creator.id, creator.push, {
      title: `★ Mise splněna: ${m.title}`,
      body: lines(`${namesOf(patch.confirmedBy)}${xp}`, rewardLine(m)),
      missionId: m.id,
    });
  }
});

$('#card-reopen').addEventListener('click', () => {
  const id = openId;
  $('#card').close();
  run(store.update(id, reopenPatch()));
});

// Mazání je „měkké“: mise zmizí z appky, ale zůstane v historii (admin.html).
$('#card-delete').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (!m || !confirm(`Smazat misi „${m.title}“? V historii zůstane.`)) return;
  $('#card').close();
  run(store.update(m.id, { deleted: true, deletedAt: Date.now() }));
});

$('#clear-done').addEventListener('click', () => {
  const ids = visibleMissions().filter((m) => m.done && m.createdBy === myPlayerId()).map((m) => m.id);
  if (!ids.length || !confirm(`Skrýt ${ids.length} splněných misí? V historii zůstanou.`)) return;
  const now = Date.now();
  ids.forEach((id) => run(store.update(id, { deleted: true, deletedAt: now })));
});

// ---------- mise splněna ----------

function showPassed(m, doneM = { ...m, done: true, doneAt: Date.now() }) {
  const me = myPlayerId();
  const p = playerById(me);
  const gain = missionXp(doneM, me);
  const before = levelFor(playerXp(allMissions.filter((x) => x.id !== m.id), me));
  const after = levelFor(before.xp + gain.total);
  localStorage.setItem(levelKey(me), String(after.level));
  showOverlay({
    small: 'mise',
    big: 'SPLNĚNA',
    title: m.title,
    rewardLabel: 'Odměna',
    reward: m.reward || 'Věčná sláva',
    xp: gain,
    levelUp: after.level > before.level ? `⬆ Úroveň ${after.level} · ${rankTitle(after, p)}` : '',
  });
}

function showOverlay({ small, big, title, rewardLabel, reward, xp, levelUp }) {
  $('#passed .passed-small').textContent = small;
  $('#passed .passed-big').textContent = big;
  $('#passed-title').textContent = title;
  $('#passed-title').hidden = !title;
  $('#passed .passed-reward-label').textContent = rewardLabel;
  $('#passed-reward').textContent = reward;
  const xpEl = $('#passed-xp');
  xpEl.hidden = !xp;
  if (xp) {
    xpEl.textContent = `⚡ +${xp.total} XP`;
    const sm = document.createElement('small');
    sm.textContent = xp.parts.map((x) => `${x.label} +${x.xp}`).join(' · ');
    xpEl.append(sm);
  }
  $('#passed-level').textContent = levelUp || '';
  $('#passed-level').hidden = !levelUp;
  const el = $('#passed');
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth; // restart animace
  el.classList.add('show');
}

$('#passed-close').addEventListener('click', () => { $('#passed').hidden = true; });

// ---------- nová mise ----------

const typeSelect = $('#m-type');
Object.entries(MISSION_TYPES).forEach(([key, t]) => {
  typeSelect.add(new Option(`${t.icon} ${t.label}`, key));
});

const presetGrid = $('#preset-grid');
PRESETS.forEach((p) => {
  const t = typeOf(p.type);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'preset';
  b.style.setProperty('--c', t.color);
  b.innerHTML = '<span class="preset-icon"></span><span class="preset-label"></span>';
  b.querySelector('.preset-icon').textContent = t.icon;
  b.querySelector('.preset-label').textContent = p.title || 'Vlastní';
  b.addEventListener('click', () => {
    presetGrid.querySelectorAll('.preset').forEach((x) => x.classList.toggle('active', x === b));
    $('#m-title').value = p.title;
    $('#m-desc').value = p.description;
    $('#m-reward').value = p.reward;
    typeSelect.value = p.type;
    map?.setPickType(p.type);
    if (p.list) $('#m-item').focus(); else $('#m-title').focus();
  });
  presetGrid.append(b);
});

typeSelect.addEventListener('change', () => map?.setPickType(typeSelect.value));

function updatePlaceInfo() {
  const el = $('#m-place');
  if (draft && hasLocation(draft)) {
    el.textContent = `📍 ${draft.place || `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`}`;
    el.classList.add('set');
  } else {
    el.textContent = 'Místo nevybráno';
    el.classList.remove('set');
  }
}

function setDraftPlace(lat, lng, place = '') {
  draft = { lat, lng, place };
  map?.setPick(lat, lng);
  updatePlaceInfo();
}

// ---------- seznam ve formuláři ----------

function renderDraftItems() {
  $('#m-items').replaceChildren(...draftItems.map((it, i) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = it;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.textContent = '✕';
    del.setAttribute('aria-label', `Odebrat ${it}`);
    del.addEventListener('click', () => {
      draftItems.splice(i, 1);
      renderDraftItems();
    });
    li.append(span, del);
    return li;
  }));
}

function addDraftItems() {
  const input = $('#m-item');
  const items = splitItems(input.value);
  if (!items.length) return;
  const have = new Set(draftItems.map(listKey));
  items.forEach((it) => {
    if (!have.has(listKey(it))) {
      draftItems.push(it);
      have.add(listKey(it));
    }
  });
  input.value = '';
  renderDraftItems();
  input.focus();
}

$('#m-item-add').addEventListener('click', addDraftItems);
$('#m-item').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addDraftItems();
  }
});

// Otevře formulář: bez parametru pro novou misi, s misí pro úpravu.
function openEditor(mission = null) {
  const list = activePlayers();
  if (!list.length && !mission) {
    toast('Nejdřív přidej hráče přes 👥.');
    openPlayers();
    return;
  }
  editingMissionId = mission?.id || null;
  $('#editor-title').textContent = mission ? 'Upravit misi' : 'Nová mise';
  $('#editor-submit').textContent = mission ? 'Uložit změny' : 'Zadat misi';
  $('#editor-form').reset();
  const options = [...list];
  // Mise smazaného hráče: nabídni i jeho, ať se přiřazení omylem nezmění.
  if (mission) {
    participants(mission).forEach((id) => {
      const gone = playerById(id);
      if (gone && !options.some((p) => p.id === id)) options.push(gone);
    });
  }
  const me = myPlayerId();
  options.sort((a, b) => (a.id === me) - (b.id === me)); // já až na konec
  const chosen = new Set(mission ? participants(mission) : []);
  if (!chosen.size || ![...chosen].some((id) => options.some((p) => p.id === id))) {
    chosen.clear();
    if (options[0]) chosen.add(options[0].id); // první je někdo jiný než já (pokud existuje)
  }
  $('#m-players').replaceChildren(...options.map((p) => {
    const label = document.createElement('label');
    label.className = 'pick-player';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = p.id;
    cb.checked = chosen.has(p.id);
    const name = document.createElement('span');
    name.textContent = playerName(p);
    label.append(cb, avatarEl(p, 'avatar tiny'), name);
    if (p.id === me) {
      const sm = document.createElement('small');
      sm.textContent = '(já)';
      label.append(sm);
    }
    return label;
  }));
  if (mission) {
    $('#m-title').value = mission.title || '';
    const list = missionList(mission);
    $('#m-desc').value = list ? list.intro : (mission.description || '');
    draftItems = list ? [...list.items] : [];
    typeSelect.value = MISSION_TYPES[mission.type] ? mission.type : 'custom';
    $('#m-reward').value = mission.reward || '';
    $('#m-due').value = mission.due || '';
  } else {
    typeSelect.value = 'custom';
    draftItems = [];
  }
  presetGrid.querySelectorAll('.preset').forEach((x) => x.classList.remove('active'));
  $('#m-results').replaceChildren();
  $('#m-item').value = '';
  renderDraftItems();
  draft = null;
  map?.enablePicking(null);
  map?.enablePicking((lat, lng) => setDraftPlace(lat, lng), typeSelect.value);
  if (mission && hasLocation(mission)) setDraftPlace(mission.lat, mission.lng, mission.place || '');
  updatePlaceInfo();
  openDialog($('#editor'));
}

function closeEditor() {
  editingMissionId = null;
  $('#editor').close();
  $('#pick-banner').hidden = true;
  map?.enablePicking(null);
}

$('#new-mission').addEventListener('click', () => openEditor());

$('#card-edit').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (!m) return;
  $('#card').close();
  openEditor(m);
});
$('#editor-cancel').addEventListener('click', closeEditor);
$('#editor').addEventListener('cancel', () => map?.enablePicking(null));

$('#m-pick').addEventListener('click', () => {
  if (!map) return showError('Mapa není k dispozici, použij hledání adresy.');
  $('#editor').close();
  $('#pick-banner').hidden = false;
  $('#map').scrollIntoView({ behavior: 'smooth', block: 'center' });
});

$('#pick-done').addEventListener('click', () => {
  $('#pick-banner').hidden = true;
  updatePlaceInfo();
  openDialog($('#editor'));
});

$('#m-locate').addEventListener('click', async () => {
  try {
    const p = await map.locate();
    setDraftPlace(p.lat, p.lng, 'Moje poloha');
    map.focus(p.lat, p.lng);
  } catch (err) {
    toast(err.message);
  }
});

$('#m-clear-place').addEventListener('click', () => {
  draft = null;
  map?.enablePicking(null); // odstraní špendlík
  map?.enablePicking((lat, lng) => setDraftPlace(lat, lng), typeSelect.value);
  updatePlaceInfo();
});

async function doSearch() {
  const q = $('#m-search').value.trim();
  if (!q) return;
  const list = $('#m-results');
  list.replaceChildren();
  try {
    const results = await searchPlaces(q, { googleKey: config.googleMapsKey, near: map?.center() });
    if (!results.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Nic jsem nenašel.';
      list.append(li);
      return;
    }
    results.forEach((r) => {
      const li = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = r.name;
      li.append(name);
      if (r.address) {
        const addr = document.createElement('small');
        addr.textContent = r.address;
        li.append(addr);
      }
      li.addEventListener('click', () => {
        const street = (r.address || '').split(',')[0].trim();
        const label = r.name && street && !r.name.includes(street) && !street.includes(r.name) ? `${r.name}, ${street}` : (r.name || r.address);
        setDraftPlace(r.lat, r.lng, label);
        map?.focus(r.lat, r.lng);
        list.replaceChildren();
      });
      list.append(li);
    });
  } catch (err) {
    toast('Hledání se nepovedlo. Zkus vybrat místo na mapě.');
  }
}

$('#m-search-btn').addEventListener('click', doSearch);
$('#m-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    doSearch();
  }
});

$('#editor-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('#m-title').value.trim();
  const playerIds = [...$('#m-players').querySelectorAll('input:checked')].map((cb) => cb.value);
  if (!playerIds.length) {
    toast('Vyber, pro koho mise je.');
    return;
  }
  if (!title) return;
  const playerId = playerIds[0];
  const fields = {
    title,
    playerId,
    playerIds,
    description: $('#m-desc').value.trim(),
    items: (() => {
      // Rozepsaná položka, kterou nikdo nepřidal tlačítkem, se taky počítá.
      const pending = splitItems($('#m-item').value).filter((it) => !draftItems.some((d) => listKey(d) === listKey(it)));
      return [...draftItems, ...pending];
    })(),
    type: typeSelect.value,
    reward: $('#m-reward').value.trim(),
    due: $('#m-due').value || null,
    lat: draft && hasLocation(draft) ? draft.lat : null,
    lng: draft && hasLocation(draft) ? draft.lng : null,
    place: draft?.place || '',
  };
  const editId = editingMissionId;
  closeEditor();


  if (editId) {
    const before = allMissions.find((x) => x.id === editId);
    const old = before ? participants(before) : [];
    const added = playerIds.filter((id) => !old.includes(id));
    const patch = { ...fields, editedAt: Date.now() };
    if (before?.done) {
      // Do splněné mise přidaní hráči se počítají jako účastníci (zadavatel za ně ručí).
      patch.confirmedBy = [...new Set([...confirmedList(before), ...added])].filter((id) => playerIds.includes(id));
    } else if (before) {
      patch.confirmedBy = confirmedList(before).filter((id) => playerIds.includes(id));
    }
    run(store.update(editId, patch));
    toast('✏️ Mise upravena');
    // Nově přidaní hráči dostanou aktivní misi jako novou.
    if (before && !before.done) sendNewMission({ ...before, ...patch, id: editId }, added);
    return;
  }

  const mission = { ...fields, createdBy: myPlayerId(), done: false, confirmedBy: [], createdAt: Date.now() };
  const added = store.add(mission);
  run(added);
  if (playerIds.length === 1 && playerId === myPlayerId()) {
    toast('📝 Připomínka uložena do tvých misí');
    return;
  }
  toast(`🎯 Mise zadána → ${namesOf(playerIds)}`);
  added.then((id) => sendNewMission({ ...mission, id: typeof id === 'string' ? id : '' }, playerIds)).catch(() => {});
});

// ---------- hráči ----------

const relationSelect = $('#p-relation');
Object.entries(RELATIONS).forEach(([key, r]) => relationSelect.add(new Option(r.label, key)));

function renderPlayersList() {
  const ul = $('#players-list');
  const list = activePlayers();
  if (!list.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'Zatím žádný hráč.';
    ul.replaceChildren(li);
    return;
  }
  ul.replaceChildren(...list.map((p) => {
    const li = document.createElement('li');
    li.className = 'player-row';
    li.append(avatarEl(p));
    const txt = document.createElement('span');
    txt.className = 'player-row-text';
    const s = stats(allMissions.filter((m) => isParticipant(m, p.id)));
    txt.textContent = p.id === myPlayerId() ? `${playerName(p)} (ty)` : playerName(p);
    const sm = document.createElement('small');
    const lv = levelFor(playerXp(allMissions, p.id));
    sm.textContent = `${RELATIONS[p.relation].label} · ⚡ úr. ${lv.level} ${rankTitle(lv, p)} · ★ ${s.done} · ${s.active} aktivní`;
    txt.append(sm);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Upravit';
    edit.addEventListener('click', () => openProfile(p.id));
    li.append(txt, edit);
    return li;
  }));
}

function openPlayers() {
  renderPlayersList();
  openDialog($('#players'));
}

$('#open-players').addEventListener('click', openPlayers);
$('#players-close').addEventListener('click', () => $('#players').close());
$('#player-add').addEventListener('click', () => openProfile(null));

let pendingPhoto;

let pickAfterSave = false; // nový profil z úvodní obrazovky se rovnou vybere

function openProfile(id, { pickAfter = false } = {}) {
  editingPlayerId = id;
  pickAfterSave = pickAfter;
  const p = id ? playerById(id) : null;
  pendingPhoto = p?.photo || null;
  $('#profile-title').textContent = p ? 'Upravit profil' : 'Nový profil';
  $('#p-name').value = p?.name || '';
  relationSelect.value = p?.relation || 'partnerka';
  $('#profile-delete').hidden = !p;
  setAvatar($('#p-preview'), $('#p-initial'), pendingPhoto, p?.name);
  $('#players').close();
  openDialog($('#profile'));
}

$('#p-photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    pendingPhoto = await resizeImage(file, 256);
    setAvatar($('#p-preview'), $('#p-initial'), pendingPhoto, $('#p-name').value);
  } catch (err) {
    toast('Tuhle fotku se nepodařilo načíst. Zkus jinou (JPG nebo PNG).');
  }
  e.target.value = '';
});

$('#p-name').addEventListener('input', () => {
  setAvatar($('#p-preview'), $('#p-initial'), pendingPhoto, $('#p-name').value);
});

function backToPlayers() {
  $('#profile').close();
  if (myPlayerId()) openPlayers();
}

$('#profile-cancel').addEventListener('click', backToPlayers);

$('#profile-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#p-name').value.trim();
  if (!name) return;
  const data = { kind: 'player', name, photo: pendingPhoto || null, relation: relationSelect.value };
  if (editingPlayerId) {
    run(store.set(editingPlayerId, data));
  } else {
    const id = newPlayerId();
    run(store.set(id, { ...data, createdAt: Date.now() }));
    if (pickAfterSave) {
      $('#profile').close();
      setRole(`player:${id}`);
      return;
    }
  }
  backToPlayers();
});

// Hráč se nemaže natrvalo, aby v historii zůstalo jeho jméno u misí.
$('#profile-delete').addEventListener('click', () => {
  const p = playerById(editingPlayerId);
  if (!p) return;
  // Skryjí se jen jeho vlastní aktivní mise; ze společných ho jen vyřadíme.
  const open = allMissions.filter((m) => !m.done && !m.deleted && participants(m).length === 1 && isParticipant(m, p.id));
  const sharedOpen = allMissions.filter((m) => !m.done && !m.deleted && participants(m).length > 1 && isParticipant(m, p.id));
  const extra = open.length ? ` Jeho ${open.length} aktivní mise se skryjí.` : '';
  const self = p.id === myPlayerId() ? ' Je to tvůj profil – telefon se pak zeptá, kdo jsi.' : '';
  if (!confirm(`Smazat profil ${playerName(p)}?${extra}${self} Historie zůstane.`)) return;
  const now = Date.now();
  run(store.set(p.id, { kind: 'player', deleted: true, deletedAt: now }));
  open.forEach((m) => run(store.update(m.id, { deleted: true, deletedAt: now })));
  sharedOpen.forEach((m) => {
    const ids = participants(m).filter((id) => id !== p.id);
    run(store.update(m.id, { playerIds: ids, playerId: ids[0], confirmedBy: confirmedList(m).filter((id) => id !== p.id) }));
  });
  backToPlayers();
});

// ---------- upozornění a aplikace na ploše ----------

const appUrl = () => new URL('./', location.href).href;

// Dokument, do kterého patří odběry tohoto telefonu.
function myPushDocId() {
  return myPlayerId();
}

function myPushList() {
  return playerById(myPlayerId())?.push;
}

// Pošle upozornění na všechna zařízení dokumentu docId a uklidí neplatné odběry.
async function notify(docId, subs, message) {
  if (!config.pushWorker || !docId || !subs?.length) return;
  const { missionId, ...msg } = message;
  const url = missionId ? `${appUrl()}?mise=${encodeURIComponent(missionId)}` : appUrl();
  try {
    const gone = await sendNotification(config.pushWorker, subs, { ...msg, url, tag: missionId || '' });
    if (gone.length) run(store.set(docId, { push: removeEndpoints(subs, gone) }));
  } catch (err) {
    console.warn('Upozornění se nepodařilo odeslat', err);
  }
}

let mySubEndpoint = null;
let syncing = false;

// Upozornění patří roli, která je na telefonu vybraná. Když se role změní (nebo byla
// upozornění zapnutá pod jinou rolí), přesune odběr tohoto telefonu k aktuální roli.
async function syncMySubscription() {
  if (syncing || !loaded || !config.pushWorker || permission() !== 'granted') return;
  const target = myPushDocId();
  if (!target) return;
  syncing = true;
  try {
    const sub = await currentSubscription().catch(() => null);
    if (!sub) return;
    const ep = sub.endpoint;
    const docs = [{ id: GIVER_ID, push: giverDoc.push }, ...players.map((p) => ({ id: p.id, push: p.push }))];
    const writes = [];
    docs.forEach((d) => {
      if (d.id !== target && (d.push || []).some((x) => x.endpoint === ep)) {
        writes.push(store.set(d.id, { push: removeEndpoints(d.push, [ep]) }));
      }
    });
    const current = target === GIVER_ID ? giverDoc.push : playerById(target)?.push;
    if (!(current || []).some((x) => x.endpoint === ep)) {
      const data = { push: mergeSubscription(current, sub.toJSON()) };
      if (target === GIVER_ID) data.kind = 'giver';
      writes.push(store.set(target, data));
    }
    if (writes.length) await Promise.all(writes);
  } catch (err) {
    console.warn('Upozornění se nepodařilo přesunout', err);
  } finally {
    syncing = false;
  }
}

async function renderPhone() {
  const standalone = isStandalone();
  const ios = isIos();
  $('#ph-install').hidden = false;
  $('#ph-installed').hidden = !standalone;
  $('#ph-install-ios').hidden = standalone || !ios;
  $('#ph-install-android').hidden = standalone || ios;
  $('#ph-install-btn').hidden = !installPrompt;
  $('#ph-install-android-steps').hidden = !!installPrompt;

  const text = $('#ph-notify-text');
  const status = $('#ph-notify-status');
  const show = (enable, test, disable) => {
    $('#ph-enable').hidden = !enable;
    $('#ph-test').hidden = !test;
    $('#ph-disable').hidden = !disable;
  };
  status.hidden = true;
  const me = playerById(myPlayerId());
  const who = `Upozornění pro 🎮 ${playerName(me)}: přijde ti, když ti někdo zadá misi nebo splní misi, kterou jsi zadal.`;

  if (!config.pushWorker) {
    text.textContent = 'Upozornění ještě nejsou nastavená. Nastavují se jednou na stránce 📜 Historie v části „Upozornění“.';
    return show(false, false, false);
  }
  if (ios && !standalone) {
    text.textContent = 'Na iPhonu fungují upozornění jen v aplikaci z plochy. Nejdřív si Mise přidej na plochu (bod 1) a otevři je z ikonky.';
    return show(false, false, false);
  }
  if (!pushSupported()) {
    text.textContent = 'Tento prohlížeč upozornění neumí. Zkus Chrome (Android) nebo Safari (iPhone).';
    return show(false, false, false);
  }
  if (permission() === 'denied') {
    text.textContent = 'Upozornění jsou pro Mise zakázaná v nastavení telefonu. Povol je v Nastavení → Oznámení → Mise (iPhone) nebo v nastavení webu v Chromu (Android).';
    return show(false, false, false);
  }
  const sub = await currentSubscription().catch(() => null);
  mySubEndpoint = sub?.endpoint || null;
  const saved = !!mySubEndpoint && (myPushList() || []).some((x) => x.endpoint === mySubEndpoint);
  if (saved && permission() === 'granted') {
    text.textContent = who;
    status.textContent = '✅ Upozornění jsou na tomto telefonu zapnutá.';
    status.hidden = false;
    return show(false, true, true);
  }
  text.textContent = who;
  return show(true, false, false);
}

function openPhone() {
  renderPhone();
  openDialog($('#phone'));
}

$('#open-phone').addEventListener('click', openPhone);
$('#install-open').addEventListener('click', openPhone);
$('#phone-close').addEventListener('click', () => $('#phone').close());

$('#ph-enable').addEventListener('click', async () => {
  const docId = myPushDocId();
  if (!docId) return;
  $('#ph-enable').disabled = true;
  try {
    const sub = await subscribe(config.pushWorker);
    const data = { push: mergeSubscription(myPushList(), sub) };
    if (docId === GIVER_ID) data.kind = 'giver';
    await store.set(docId, data);
    toast('🔔 Upozornění zapnutá');
  } catch (err) {
    toast(err.message || 'Upozornění se nepodařilo zapnout.');
  } finally {
    $('#ph-enable').disabled = false;
    renderPhone();
  }
});

$('#ph-test').addEventListener('click', async () => {
  const mine = (myPushList() || []).filter((x) => x.endpoint === mySubEndpoint);
  await notify(myPushDocId(), mine, { title: '🎯 Zkušební upozornění', body: 'Funguje to! Takhle ti přijde nová zpráva.' });
  toast('Odesláno, za chvilku by mělo cinknout.');
});

$('#ph-disable').addEventListener('click', async () => {
  const endpoint = await unsubscribe().catch(() => null);
  if (endpoint) run(store.set(myPushDocId(), { push: removeEndpoints(myPushList(), [endpoint]) }));
  toast('Upozornění na tomto telefonu vypnutá.');
  setTimeout(renderPhone, 300);
});

$('#ph-install-btn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  renderPhone();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  updateInstallBanner();
});

window.addEventListener('appinstalled', () => {
  installPrompt = null;
  updateInstallBanner();
});

function updateInstallBanner() {
  const dismissed = localStorage.getItem(INSTALL_DISMISS_KEY) === '1';
  $('#install-banner').hidden = dismissed || isStandalone();
}

$('#install-dismiss').addEventListener('click', () => {
  localStorage.setItem(INSTALL_DISMISS_KEY, '1');
  updateInstallBanner();
});

// ---------- start ----------

function onData(items) {
  config = items.find((x) => x.id === CONFIG_ID) || {};
  giverDoc = items.find((x) => x.id === GIVER_ID) || {};
  const nextPlayers = playersFrom(items);
  const next = missionsFrom(items);

  // Kdo misi zadal, uvidí hlášku, když ji mezitím někdo splnil.
  if (myPlayerId() && loaded) {
    next.forEach((m) => {
      const before = allMissions.find((x) => x.id === m.id);
      const me = myPlayerId();
      const nameOf = (id) => playerName(nextPlayers.find((x) => x.id === id));
      if (before && !before.done && m.done && !celebrated.has(m.id) && m.createdBy === me && !isParticipant(m, me)) {
        celebrated.add(m.id);
        toast(`★ Mise „${m.title}“ splněna (${creditedPlayers(m).map(nameOf).join(', ')})`);
      } else if (before && !before.done && m.done && !celebrated.has(m.id) && isParticipant(m, me) && m.doneBy !== me) {
        celebrated.add(m.id);
        const xp = missionXp(m, me).total;
        toast(xp
          ? `★ Mise „${m.title}“ splněna (${nameOf(m.doneBy)}) · +${xp} XP`
          : `★ Mise „${m.title}“ splněna – potvrď, že jsi u toho byl/a, a získej XP`);
      }
    });
  }
  players = nextPlayers;
  allMissions = next;
  const first = !loaded;
  loaded = true;
  if (first) applyRole();
  else if (!myPlayerId()) renderRoleScreen();
  else if (myPlayerId() && !activePlayers().some((p) => p.id === myPlayerId())) applyRole();
  else render();
  openPendingMission();
  updateInstallBanner();
  if ($('#phone').open) renderPhone();
}

// ---------- otevření mise z upozornění ----------

// Klepnutí na upozornění otevře appku s ?mise=<id> (nebo pošle zprávu už otevřené appce).
let pendingMissionId = new URLSearchParams(location.search).get('mise');
if (pendingMissionId) {
  const u = new URL(location.href);
  u.searchParams.delete('mise');
  history.replaceState(null, '', u);
}

function openPendingMission() {
  if (!pendingMissionId || !loaded || !myPlayerId()) return;
  const m = allMissions.find((x) => x.id === pendingMissionId && !x.deleted);
  pendingMissionId = null;
  if (!m) return;
  if (!visibleMissions().some((x) => x.id === m.id)) {
    view = 'all';
    localStorage.setItem(VIEW_KEY, view);
    render();
  }
  openCard(m.id);
}

navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type !== 'open-mission' || !e.data.id) return;
  pendingMissionId = e.data.id;
  $('#passed').hidden = true;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  openPendingMission();
});

async function start() {
  try {
    store = await createStore();
  } catch (err) {
    showError('Nepodařilo se připojit ke sdílenému úložišti.', err);
    return;
  }
  $('#mode').textContent = store.shared ? '🌐 Sdílené mise' : '💾 Jen v tomto prohlížeči';
  registerServiceWorker();
  store.subscribe(onData, (err) => showError('Mise se nepodařilo načíst. Zkontroluj pravidla Firestore (viz README).', err));
}

start();
