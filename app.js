import { createStore } from './store.js';
import { createMap, searchAddress } from './map.js';
import { resizeImage } from './photo.js';
import {
  isStandalone, isIos, pushSupported, permission, registerServiceWorker, currentSubscription,
  subscribe, unsubscribe, sendNotification,
} from './push.js';
import {
  MISSION_TYPES, PRESETS, RELATIONS, typeOf, sortMissions, stats, navUrl, formatDue, todayISO,
  hasLocation, playersFrom, missionsFrom, fem, parseList, listKey, CONFIG_ID, GIVER_ID, mergeSubscription, removeEndpoints,
} from './missions.js';

const ROLE_KEY = 'ukolnicek.role';
const FILTER_KEY = 'ukolnicek.filter';
const INSTALL_DISMISS_KEY = 'ukolnicek.installDismissed';

const $ = (sel) => document.querySelector(sel);

let store;
let map = null;
let allMissions = []; // včetně smazaných
let players = [];
let config = {}; // dokument _config (adresa odesílače upozornění)
let giverDoc = {}; // dokument _giver (odběry zadavatele)
let installPrompt = null; // Android: událost beforeinstallprompt
let loaded = false;
// role: 'giver' | 'player:<id>' | null
let role = localStorage.getItem(ROLE_KEY);
let filter = localStorage.getItem(FILTER_KEY) || 'all'; // zadavatel: 'all' | id hráče
let openId = null;
let draft = null; // { lat, lng, place } pro rozpracovanou misi
let editingPlayerId = null; // null = nový hráč
let editingMissionId = null; // null = nová mise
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

const isGiver = () => role === 'giver';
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

// Mise, které má aktuální obrazovka ukazovat (bez smazaných).
function visibleMissions() {
  const live = allMissions.filter((m) => !m.deleted);
  if (isGiver()) {
    const alive = new Set(activePlayers().map((p) => p.id));
    const own = live.filter((m) => alive.has(m.playerId) || !playerById(m.playerId));
    return filter === 'all' ? own : own.filter((m) => m.playerId === filter);
  }
  const me = myPlayerId();
  return live.filter((m) => m.playerId === me);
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
    t.textContent = `🎮 ${playerName(p)}`;
    const sm = document.createElement('small');
    sm.textContent = RELATIONS[p.relation].label;
    t.append(sm);
    b.append(t);
    b.addEventListener('click', () => setRole(`player:${p.id}`));
    return b;
  }));
  $('#role-players-label').hidden = !list.length;
  $('#role-no-players').hidden = !!list.length || !loaded;
}

function setRole(r) {
  role = r;
  if (r) localStorage.setItem(ROLE_KEY, r);
  else localStorage.removeItem(ROLE_KEY);
  applyRole();
}

function applyRole() {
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
  const valid = isGiver() || !!myPlayerId();
  document.body.classList.toggle('giver', isGiver());
  document.body.classList.toggle('player', !isGiver());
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

document.querySelector('.role-btn[data-role="giver"]').addEventListener('click', () => setRole('giver'));
$('#switch-role').addEventListener('click', () => setRole(null));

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
  if (isGiver() && filter === 'all') {
    const p = playerById(m.playerId);
    const who = document.createElement('span');
    who.className = 'm-player';
    if (p) {
      who.append(avatarEl(p, 'avatar micro'), document.createTextNode(playerName(p)));
    } else {
      who.textContent = '❓ Bez hráče';
      who.classList.add('none');
    }
    metaEl.append(who);
  }
  meta.push(t.label);
  const due = formatDue(m.due, todayISO());
  if (due && !m.done) meta.push(`⏱ ${due}`);
  if (!hasLocation(m)) meta.push('bez místa');
  const list = parseList(m.description);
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

function renderFilter() {
  const nav = $('#player-filter');
  const list = activePlayers();
  if (filter !== 'all' && !list.some((p) => p.id === filter)) filter = 'all';
  const chip = (id, label, p) => {
    const b = document.createElement('button');
    b.className = 'chip' + (filter === id ? ' active' : '');
    if (p) b.append(avatarEl(p, 'avatar tiny'));
    b.append(document.createTextNode(label));
    b.addEventListener('click', () => {
      filter = id;
      localStorage.setItem(FILTER_KEY, id);
      render();
    });
    return b;
  };
  nav.replaceChildren(chip('all', 'Všichni'), ...list.map((p) => chip(p.id, playerName(p), p)));
  nav.hidden = list.length < 2;
}

function renderHud(visible) {
  const s = stats(visible);
  let p = null;
  if (isGiver()) {
    if (filter !== 'all') p = playerById(filter);
    else if (activePlayers().length === 1) p = activePlayers()[0];
  } else {
    p = playerById(myPlayerId());
  }
  if (p) {
    $('#hud-name').textContent = playerName(p);
    $('#hud-relation').textContent = RELATIONS[p.relation].label;
    setAvatar($('#hud-photo'), $('#hud-initial'), p.photo, p.name);
  } else {
    $('#hud-name').textContent = activePlayers().length ? 'Všichni hráči' : 'Žádný hráč';
    $('#hud-relation').textContent = activePlayers().length ? '' : 'Přidej hráče přes 👥';
    $('#hud-photo').hidden = true;
    $('#hud-initial').hidden = false;
    $('#hud-initial').textContent = '★';
  }
  $('#hud-done').textContent = s.done;
  $('#hud-active').textContent = s.active;
  $('#role-label').textContent = isGiver() ? '📋 Zadavatel' : `🎮 ${playerName(p)}`;
}

function render() {
  if (!isGiver() && !myPlayerId()) return;
  if (isGiver()) renderFilter();
  const visible = visibleMissions();
  const all = sortMissions(visible);
  const active = all.filter((m) => !m.done);
  const done = all.filter((m) => m.done);

  renderHud(visible);

  $('#active-list').replaceChildren(...active.map(missionItem));
  $('#active-empty').hidden = active.length > 0;
  $('#active-empty').textContent = isGiver()
    ? (activePlayers().length ? 'Žádná aktivní mise. Zadej novou!' : 'Nejdřív přidej hráče přes 👥.')
    : 'Zatím žádná mise. Čekej na zadání…';

  $('#done-list').replaceChildren(...done.map(missionItem));
  $('#done-count').textContent = done.length ? `(${done.length})` : '';
  $('#done-section').hidden = done.length === 0;

  const badge = isGiver() && filter === 'all' && activePlayers().length > 1
    ? (m) => playerName(playerById(m.playerId)).charAt(0).toUpperCase()
    : () => '';
  map?.setMissions(active, (m) => openCard(m.id), badge);

  if (openId) {
    const m = allMissions.find((x) => x.id === openId && !x.deleted);
    if (m) fillCard(m);
    else $('#card').close();
  }
  if ($('#players').open) renderPlayersList();
}

// ---------- karta mise ----------

function fillCard(m) {
  const t = typeOf(m.type);
  const p = playerById(m.playerId);
  $('#card').style.setProperty('--c', t.color);
  $('#card-icon').textContent = t.icon;
  const typeLine = [t.label];
  if (isGiver()) typeLine.push(playerName(p));
  if (m.done) typeLine.push(fem(p, 'splnil', 'splnila'));
  $('#card-type').textContent = typeLine.join(' · ');
  $('#card-title').textContent = m.title;
  const list = parseList(m.description);
  const descText = list ? list.intro : (m.description || '');
  $('#card-desc').textContent = descText;
  $('#card-desc').hidden = !descText;
  renderChecklist(m, list);
  $('#card-due').textContent = formatDue(m.due, todayISO());
  $('#card-due-row').hidden = !m.due;
  $('#card-place').textContent = m.place || (hasLocation(m) ? 'Na mapě' : '');
  $('#card-place-row').hidden = !hasLocation(m);
  $('#card-reward').textContent = m.reward || '—';
  const url = navUrl(m);
  $('#card-nav').hidden = !url || m.done;
  if (url) $('#card-nav').href = url;
  $('#card-complete').hidden = !!m.done;
  $('#card-reopen').hidden = !m.done || !isGiver();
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
    cb.disabled = !!m.done;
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

$('#card-complete').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (!m) return;
  $('#card').close();
  celebrated.add(m.id);
  showPassed(m);
  run(store.update(m.id, { done: true, doneAt: Date.now() }));
  const p = playerById(m.playerId);
  notify(GIVER_ID, giverDoc.push, {
    title: `★ ${playerName(p)} ${fem(p, 'splnil', 'splnila')} misi`,
    body: m.reward ? `${m.title} · odměna: ${m.reward}` : m.title,
  });
});

$('#card-reopen').addEventListener('click', () => {
  const id = openId;
  $('#card').close();
  run(store.update(id, { done: false, doneAt: null }));
});

// Mazání je „měkké“: mise zmizí z appky, ale zůstane v historii (admin.html).
$('#card-delete').addEventListener('click', () => {
  const m = allMissions.find((x) => x.id === openId);
  if (!m || !confirm(`Smazat misi „${m.title}“? V historii zůstane.`)) return;
  $('#card').close();
  run(store.update(m.id, { deleted: true, deletedAt: Date.now() }));
});

$('#clear-done').addEventListener('click', () => {
  const ids = visibleMissions().filter((m) => m.done).map((m) => m.id);
  if (!ids.length || !confirm(`Skrýt ${ids.length} splněných misí? V historii zůstanou.`)) return;
  const now = Date.now();
  ids.forEach((id) => run(store.update(id, { deleted: true, deletedAt: now })));
});

// ---------- mise splněna ----------

function showPassed(m) {
  $('#passed-title').textContent = m.title;
  $('#passed-reward').textContent = m.reward || 'Věčná sláva';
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
    $('#m-title').focus();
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
  if (mission && !options.some((p) => p.id === mission.playerId)) {
    const gone = playerById(mission.playerId);
    if (gone) options.push(gone);
  }
  const sel = $('#m-player');
  sel.replaceChildren(...options.map((p) => new Option(`${playerName(p)} (${RELATIONS[p.relation].label.toLowerCase()})`, p.id)));
  if (mission) {
    sel.value = mission.playerId;
    if (sel.selectedIndex < 0 && sel.options.length) sel.selectedIndex = 0; // mise bez hráče
    $('#m-title').value = mission.title || '';
    $('#m-desc').value = mission.description || '';
    typeSelect.value = MISSION_TYPES[mission.type] ? mission.type : 'custom';
    $('#m-reward').value = mission.reward || '';
    $('#m-due').value = mission.due || '';
  } else {
    sel.value = filter !== 'all' && list.some((p) => p.id === filter) ? filter : list[0].id;
  }
  presetGrid.querySelectorAll('.preset').forEach((x) => x.classList.remove('active'));
  $('#m-results').replaceChildren();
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
    const results = await searchAddress(q);
    if (!results.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Nic jsem nenašel.';
      list.append(li);
      return;
    }
    results.forEach((r) => {
      const li = document.createElement('li');
      li.textContent = r.label;
      li.addEventListener('click', () => {
        const short = r.label.split(',').slice(0, 2).join(',');
        setDraftPlace(r.lat, r.lng, short);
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
  const playerId = $('#m-player').value;
  if (!title || !playerId) return;
  const fields = {
    title,
    playerId,
    description: $('#m-desc').value.trim(),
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
    run(store.update(editId, { ...fields, editedAt: Date.now() }));
    toast('✏️ Mise upravena');
    // Přehozená aktivní mise přijde novému hráči jako nová.
    if (before && before.playerId !== playerId && !before.done) {
      const np = playerById(playerId);
      notify(np?.id, np?.push, {
        title: '🎯 Nová mise',
        body: fields.reward ? `${fields.title} · odměna: ${fields.reward}` : fields.title,
      });
    }
    return;
  }

  const mission = { ...fields, done: false, createdAt: Date.now() };
  run(store.add(mission));
  toast(`🎯 Mise zadána → ${playerName(playerById(playerId))}`);
  const p = playerById(playerId);
  notify(p?.id, p?.push, {
    title: '🎯 Nová mise',
    body: mission.reward ? `${mission.title} · odměna: ${mission.reward}` : mission.title,
  });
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
    const s = stats(allMissions.filter((m) => m.playerId === p.id));
    txt.textContent = playerName(p);
    const sm = document.createElement('small');
    sm.textContent = `${RELATIONS[p.relation].label} · ★ ${s.done} · ${s.active} aktivní`;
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

function openProfile(id) {
  editingPlayerId = id;
  const p = id ? playerById(id) : null;
  pendingPhoto = p?.photo || null;
  $('#profile-title').textContent = p ? 'Upravit hráče' : 'Nový hráč';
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
  openPlayers();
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
    run(store.set(newPlayerId(), { ...data, createdAt: Date.now() }));
  }
  backToPlayers();
});

// Hráč se nemaže natrvalo, aby v historii zůstalo jeho jméno u misí.
$('#profile-delete').addEventListener('click', () => {
  const p = playerById(editingPlayerId);
  if (!p) return;
  const open = allMissions.filter((m) => m.playerId === p.id && !m.done && !m.deleted);
  const extra = open.length ? ` Jeho ${open.length} aktivní mise se skryjí.` : '';
  if (!confirm(`Smazat hráče ${playerName(p)}?${extra} Historie zůstane.`)) return;
  const now = Date.now();
  run(store.set(p.id, { kind: 'player', deleted: true, deletedAt: now }));
  open.forEach((m) => run(store.update(m.id, { deleted: true, deletedAt: now })));
  backToPlayers();
});

// ---------- upozornění a aplikace na ploše ----------

const appUrl = () => new URL('./', location.href).href;

// Dokument, do kterého patří odběry tohoto telefonu.
function myPushDocId() {
  return isGiver() ? GIVER_ID : myPlayerId();
}

function myPushList() {
  return isGiver() ? giverDoc.push : playerById(myPlayerId())?.push;
}

// Pošle upozornění na všechna zařízení dokumentu docId a uklidí neplatné odběry.
async function notify(docId, subs, message) {
  if (!config.pushWorker || !docId || !subs?.length) return;
  try {
    const gone = await sendNotification(config.pushWorker, subs, { ...message, url: appUrl() });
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
  const who = isGiver()
    ? 'Upozornění pro 📋 zadavatele: přijde ti, když někdo splní misi.'
    : `Upozornění pro 🎮 ${playerName(me)}: přijde ti, když dostaneš novou misi.`;

  if (!config.pushWorker) {
    text.textContent = isGiver()
      ? 'Upozornění ještě nejsou nastavená. Nastavíš je na stránce 📜 Historie v části „Upozornění“.'
      : 'Upozornění ještě nejsou nastavená. Až je zadavatel zapne, vrať se sem.';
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

  // Zadavatel uvidí upozornění, když hráč mezitím misi splnil.
  if (isGiver() && loaded) {
    next.forEach((m) => {
      const before = allMissions.find((x) => x.id === m.id);
      if (before && !before.done && m.done && !celebrated.has(m.id)) {
        celebrated.add(m.id);
        const p = nextPlayers.find((x) => x.id === m.playerId);
        toast(`★ ${playerName(p)} ${fem(p, 'splnil', 'splnila')} misi „${m.title}“`);
      }
    });
  }
  players = nextPlayers;
  allMissions = next;
  const first = !loaded;
  loaded = true;
  if (first) applyRole();
  else if (!isGiver() && !myPlayerId()) renderRoleScreen();
  else if (myPlayerId() && !activePlayers().some((p) => p.id === myPlayerId())) applyRole();
  else render();
  updateInstallBanner();
  if ($('#phone').open) renderPhone();
}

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
