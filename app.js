import { createStore } from './store.js';
import { createMap, searchAddress } from './map.js';
import { resizeImage } from './photo.js';
import {
  MISSION_TYPES, PRESETS, typeOf, sortMissions, stats, navUrl, formatDue, todayISO, hasLocation,
} from './missions.js';

const PROFILE_ID = '_profile';
const ROLE_KEY = 'ukolnicek.role';

const $ = (sel) => document.querySelector(sel);

let store;
let map = null;
let missions = [];
let profile = {};
let role = localStorage.getItem(ROLE_KEY);
let openId = null;
let draft = null; // { lat, lng, place } pro rozpracovanou misi
let celebrated = new Set(); // mise, u kterých už hráčka viděla „splněna“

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
  toastTimer = setTimeout(() => { el.hidden = true; }, 2500);
}

function playerName() {
  return profile.name || 'Hráčka';
}

function setAvatar(img, initial, photo, name) {
  img.hidden = !photo;
  if (photo) img.src = photo;
  initial.hidden = !!photo;
  initial.textContent = (name || '?').charAt(0).toUpperCase();
}

function openDialog(d) {
  if (!d.open) d.showModal();
}

// ---------- role ----------

function applyRole() {
  const isGiver = role === 'giver';
  document.body.classList.toggle('giver', isGiver);
  document.body.classList.toggle('player', !isGiver);
  $('#role-screen').hidden = !!role;
  $('#app').hidden = !role;
  $('#role-label').textContent = isGiver ? '📋 Zadavatel' : `🎮 ${playerName()}`;
  if (role && !map) initMap();
  map?.invalidate();
  render();
}

document.querySelectorAll('.role-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    role = btn.dataset.role;
    localStorage.setItem(ROLE_KEY, role);
    applyRole();
  });
});

$('#switch-role').addEventListener('click', () => {
  role = null;
  localStorage.removeItem(ROLE_KEY);
  applyRole();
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
  const meta = [t.label];
  const due = formatDue(m.due, todayISO());
  if (due && !m.done) meta.push(`⏱ ${due}`);
  if (!hasLocation(m)) meta.push('bez místa');
  li.querySelector('.m-meta').textContent = meta.join(' · ');
  if (m.due && m.due < todayISO() && !m.done) li.classList.add('overdue');
  li.querySelector('.m-reward').textContent = m.reward ? `🎁 ${m.reward}` : '';
  li.addEventListener('click', () => openCard(m.id));
  return li;
}

function render() {
  const all = sortMissions(missions);
  const active = all.filter((m) => !m.done);
  const done = all.filter((m) => m.done);
  const s = stats(missions);

  $('#hud-name').textContent = playerName();
  $('#hud-done').textContent = s.done;
  $('#hud-active').textContent = s.active;
  setAvatar($('#hud-photo'), $('#hud-initial'), profile.photo, profile.name);
  if (role === 'player') $('#role-label').textContent = `🎮 ${playerName()}`;

  $('#active-list').replaceChildren(...active.map(missionItem));
  $('#active-empty').hidden = active.length > 0;
  $('#active-empty').textContent = role === 'giver'
    ? 'Žádná aktivní mise. Zadej novou!'
    : 'Zatím žádná mise. Čekej na zadání…';

  $('#done-list').replaceChildren(...done.map(missionItem));
  $('#done-count').textContent = done.length ? `(${done.length})` : '';
  $('#done-section').hidden = done.length === 0;

  map?.setMissions(active, (m) => openCard(m.id));

  if (openId) {
    const m = missions.find((x) => x.id === openId);
    if (m) fillCard(m);
    else $('#card').close();
  }
}

// ---------- karta mise ----------

function fillCard(m) {
  const t = typeOf(m.type);
  $('#card').style.setProperty('--c', t.color);
  $('#card-icon').textContent = t.icon;
  $('#card-type').textContent = m.done ? `${t.label} · splněno` : t.label;
  $('#card-title').textContent = m.title;
  $('#card-desc').textContent = m.description || '';
  $('#card-desc').hidden = !m.description;
  $('#card-due').textContent = formatDue(m.due, todayISO());
  $('#card-due-row').hidden = !m.due;
  $('#card-place').textContent = m.place || (hasLocation(m) ? 'Na mapě' : '');
  $('#card-place-row').hidden = !hasLocation(m);
  $('#card-reward').textContent = m.reward || '—';
  const url = navUrl(m);
  $('#card-nav').hidden = !url || m.done;
  if (url) $('#card-nav').href = url;
  $('#card-complete').hidden = !!m.done;
  $('#card-reopen').hidden = !m.done || role !== 'giver';
}

function openCard(id) {
  const m = missions.find((x) => x.id === id);
  if (!m) return;
  openId = id;
  fillCard(m);
  if (hasLocation(m)) map?.focus(m.lat, m.lng);
  openDialog($('#card'));
}

$('#card').addEventListener('close', () => { openId = null; });
$('#card-close').addEventListener('click', () => $('#card').close());

$('#card-complete').addEventListener('click', () => {
  const m = missions.find((x) => x.id === openId);
  if (!m) return;
  $('#card').close();
  celebrated.add(m.id);
  showPassed(m);
  run(store.update(m.id, { done: true, doneAt: Date.now() }));
});

$('#card-reopen').addEventListener('click', () => {
  const id = openId;
  $('#card').close();
  run(store.update(id, { done: false, doneAt: null }));
});

$('#card-delete').addEventListener('click', () => {
  const m = missions.find((x) => x.id === openId);
  if (!m || !confirm(`Smazat misi „${m.title}“?`)) return;
  $('#card').close();
  run(store.remove([m.id]));
});

$('#clear-done').addEventListener('click', () => {
  const ids = missions.filter((m) => m.done).map((m) => m.id);
  if (ids.length && confirm(`Smazat ${ids.length} splněných misí?`)) run(store.remove(ids));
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

function openEditor() {
  $('#editor-form').reset();
  presetGrid.querySelectorAll('.preset').forEach((x) => x.classList.remove('active'));
  $('#m-results').replaceChildren();
  draft = null;
  map?.enablePicking(null);
  map?.enablePicking((lat, lng) => setDraftPlace(lat, lng), typeSelect.value);
  updatePlaceInfo();
  openDialog($('#editor'));
}

function closeEditor() {
  $('#editor').close();
  $('#pick-banner').hidden = true;
  map?.enablePicking(null);
}

$('#new-mission').addEventListener('click', openEditor);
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
  if (!title) return;
  const mission = {
    title,
    description: $('#m-desc').value.trim(),
    type: typeSelect.value,
    reward: $('#m-reward').value.trim(),
    due: $('#m-due').value || null,
    lat: draft && hasLocation(draft) ? draft.lat : null,
    lng: draft && hasLocation(draft) ? draft.lng : null,
    place: draft?.place || '',
    done: false,
    createdAt: Date.now(),
  };
  closeEditor();
  run(store.add(mission));
  toast('Mise zadána 🎯');
});

// ---------- profil hráčky ----------

let pendingPhoto;

$('#open-profile').addEventListener('click', () => {
  pendingPhoto = profile.photo || null;
  $('#p-name').value = profile.name || '';
  setAvatar($('#p-preview'), $('#p-initial'), pendingPhoto, profile.name);
  openDialog($('#profile'));
});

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

$('#profile-cancel').addEventListener('click', () => $('#profile').close());

$('#profile-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#p-name').value.trim();
  if (!name) return;
  $('#profile').close();
  run(store.set(PROFILE_ID, { name, photo: pendingPhoto || null }));
});

// ---------- start ----------

function onData(items) {
  const prof = items.find((x) => x.id === PROFILE_ID);
  profile = prof || {};
  const fresh = items.filter((x) => x.id !== PROFILE_ID && x.title);

  // Zadavatel uvidí oslavu, když hráčka mezitím misi splnila.
  if (role === 'giver' && missions.length) {
    fresh.forEach((m) => {
      const before = missions.find((x) => x.id === m.id);
      if (before && !before.done && m.done && !celebrated.has(m.id)) {
        celebrated.add(m.id);
        toast(`★ ${playerName()} splnila misi „${m.title}“`);
      }
    });
  }
  missions = fresh;
  render();
}

async function start() {
  try {
    store = await createStore();
  } catch (err) {
    showError('Nepodařilo se připojit ke sdílenému úložišti.', err);
    return;
  }
  $('#mode').textContent = store.shared ? '🌐 Sdílené mise' : '💾 Jen v tomto prohlížeči';
  applyRole();
  store.subscribe(onData, (err) => showError('Mise se nepodařilo načíst. Zkontroluj pravidla Firestore (viz README).', err));
}

start();
