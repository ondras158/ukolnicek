import { createStore } from './store.js';

const SETTINGS_ID = '_household';
const ROTATE = '__rotate';
const ME_KEY = 'ukolnicek.me';

const PRIORITY_LABEL = { low: 'Nízká', normal: 'Normální', high: 'Vysoká' };
const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 };
const REPEAT_LABEL = {
  '1d': 'denně', '2d': 'každé 2 dny', '3d': 'každé 3 dny',
  '1w': 'týdně', '2w': 'každé 2 týdny', '1m': 'měsíčně',
};

const PRESETS = [
  { title: 'Umýt nádobí / vyndat myčku', repeat: '1d' },
  { title: 'Vynést koš', repeat: '2d' },
  { title: 'Zalít kytky', repeat: '3d' },
  { title: 'Vyprat prádlo', repeat: '3d' },
  { title: 'Vysát', repeat: '1w' },
  { title: 'Vytřít podlahy', repeat: '1w' },
  { title: 'Uklidit koupelnu a záchod', repeat: '1w' },
  { title: 'Utřít prach', repeat: '1w' },
  { title: 'Velký nákup', repeat: '1w' },
  { title: 'Vytřídit a vynést tříděný odpad', repeat: '1w' },
  { title: 'Převléct postele', repeat: '2w' },
  { title: 'Vyčistit lednici', repeat: '1m' },
  { title: 'Umýt okna', repeat: '1m' },
];

const $ = (sel) => document.querySelector(sel);
const form = $('#new-task');
const titleInput = $('#task-title');
const dueInput = $('#task-due');
const repeatInput = $('#task-repeat');
const assigneeInput = $('#task-assignee');
const priorityInput = $('#task-priority');
const list = $('#task-list');
const template = $('#task-template');
const emptyMsg = $('#empty');
const counter = $('#counter');
const summary = $('#summary');
const clearDoneBtn = $('#clear-done');
const searchInput = $('#search');
const modeEl = $('#mode');
const errorEl = $('#error');
const meSelect = $('#me');
const memberList = $('#member-list');
const memberCount = $('#member-count');
const presetList = $('#preset-list');
const suggestionEl = $('#suggestion');
const toastEl = $('#toast');

let store;
let tasks = [];
let members = [];
let me = localStorage.getItem(ME_KEY) || '';
let loaded = false;
let filter = 'all';
let query = '';
let suggestionQueue = [];
let suggestionId = null;
let assigneeTouched = false;

// ---------- pomocné funkce ----------

function showError(message, err) {
  if (err) console.error(err);
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function run(promise) {
  return promise.catch((err) => showError('Změnu se nepodařilo uložit. Zkontroluj připojení.', err));
}

function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function repeatDays(repeat) {
  const n = parseInt(repeat, 10) || 1;
  const unit = repeat.slice(-1);
  return unit === 'w' ? n * 7 : unit === 'm' ? n * 30 : n;
}

function nextDate(fromIso, repeat) {
  if (repeat.endsWith('m')) {
    const d = new Date(fromIso + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + (parseInt(repeat, 10) || 1));
    return d.toISOString().slice(0, 10);
  }
  return addDays(fromIso, repeatDays(repeat));
}

function formatDate(iso) {
  const today = todayISO();
  if (iso === today) return 'dnes';
  if (iso === addDays(today, 1)) return 'zítra';
  if (iso === addDays(today, -1)) return 'včera';
  const [y, m, d] = iso.split('-').map(Number);
  return y === Number(today.slice(0, 4)) ? `${d}. ${m}.` : `${d}. ${m}. ${y}`;
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return few;
  return many;
}

function isMine(task) {
  return !task.assignee || task.assignee === me;
}

// Počet nedokončených úkolů každého člena domácnosti.
function memberLoad() {
  const counts = Object.fromEntries(members.map((m) => [m, 0]));
  tasks.forEach((t) => {
    if (!t.done && t.assignee in counts) counts[t.assignee]++;
  });
  return counts;
}

// Člen s nejmenším počtem úkolů (pro spravedlivé rozdělení).
function leastLoaded(counts = memberLoad()) {
  if (!members.length) return null;
  return members.reduce((best, m) => (counts[m] < counts[best] ? m : best), members[0]);
}

function nextMember(current) {
  if (!members.length) return current || null;
  const i = members.indexOf(current);
  return members[(i + 1) % members.length];
}

// ---------- vykreslení ----------

function sorted(items) {
  // Nedokončené nahoře, pak podle priority (vysoká první), pak podle termínu (bez termínu na konec), pak nejnovější.
  const due = (t) => t.due || '9999';
  return [...items].sort((a, b) =>
    (!!a.done - !!b.done) ||
    ((PRIORITY_ORDER[a.priority] ?? 1) - (PRIORITY_ORDER[b.priority] ?? 1)) ||
    (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : 0) ||
    ((b.created || 0) - (a.created || 0))
  );
}

function visible() {
  const q = query.trim().toLowerCase();
  const today = todayISO();
  return sorted(tasks).filter((t) => {
    if (q && !String(t.title).toLowerCase().includes(q)) return false;
    switch (filter) {
      case 'today': return !t.done && t.due && t.due <= today;
      case 'mine': return !t.done && isMine(t);
      case 'done': return !!t.done;
      default: return true;
    }
  });
}

function describe(task) {
  const parts = [];
  if (task.due) parts.push('📅 ' + capitalize(formatDate(task.due)));
  if (task.assignee) parts.push('👤 ' + task.assignee);
  if (task.repeat) parts.push('🔁 ' + REPEAT_LABEL[task.repeat]);
  return parts.join(' · ');
}

function render() {
  list.replaceChildren();
  const today = todayISO();

  for (const task of visible()) {
    const li = template.content.firstElementChild.cloneNode(true);
    li.dataset.id = task.id;
    li.dataset.priority = task.priority || 'normal';
    li.classList.toggle('done', !!task.done);
    li.classList.toggle('mine', !!me && task.assignee === me);
    li.classList.toggle('highlight', task.id === suggestionId);
    li.querySelector('.toggle').checked = !!task.done;
    li.querySelector('.title').textContent = task.title;
    li.querySelector('.priority').textContent = PRIORITY_LABEL[task.priority] || PRIORITY_LABEL.normal;

    const due = li.querySelector('.due');
    if (task.due && !task.done) {
      due.textContent = '📅 ' + capitalize(formatDate(task.due));
      due.classList.toggle('overdue', task.due < today);
    }
    if (task.assignee) {
      li.querySelector('.assignee').textContent = '👤 ' + task.assignee + (task.rotate ? ' 🔄' : '');
    }
    if (task.repeat) li.querySelector('.repeat').textContent = '🔁 ' + REPEAT_LABEL[task.repeat];
    if (task.lastDone) {
      li.querySelector('.last').textContent =
        '✓ ' + formatDate(task.lastDone) + (task.lastDoneBy ? ' (' + task.lastDoneBy + ')' : '');
    }
    list.append(li);
  }

  const active = tasks.filter((t) => !t.done);
  const done = tasks.length - active.length;
  const dueToday = active.filter((t) => t.due && t.due <= today).length;
  const overdue = active.filter((t) => t.due && t.due < today).length;

  emptyMsg.hidden = list.children.length > 0;
  emptyMsg.textContent = !loaded
    ? 'Načítám…'
    : tasks.length === 0
      ? 'Žádné úkoly. Přidej první nahoře, nebo si vyber z běžných domácích prací.'
      : filter === 'today'
        ? 'Na dnes je hotovo 🎉'
        : 'Nic neodpovídá filtru.';
  counter.textContent = `${active.length} ${plural(active.length, 'aktivní úkol', 'aktivní úkoly', 'aktivních úkolů')}`;
  clearDoneBtn.disabled = done === 0;
  summary.textContent = !loaded
    ? ''
    : tasks.length === 0
      ? 'Seznam je prázdný.'
      : `Na dnes ${dueToday}` + (overdue ? ` · ${overdue} po termínu` : '') + ` · celkem ${active.length}`;
}

function renderMembers() {
  memberCount.textContent = members.length ? `(${members.length})` : '';
  memberList.replaceChildren(...members.map((name) => {
    const li = document.createElement('li');
    li.className = 'chip';
    li.textContent = name;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '✕';
    btn.setAttribute('aria-label', `Odebrat ${name}`);
    btn.addEventListener('click', () => {
      if (!confirm(`Odebrat ${name} z domácnosti? Jeho úkoly zůstanou.`)) return;
      run(store.set(SETTINGS_ID, { members: members.filter((m) => m !== name) }));
    });
    li.append(btn);
    return li;
  }));

  // Výběr "Já jsem"
  meSelect.replaceChildren(new Option('—', ''), ...members.map((m) => new Option(m, m)));
  if (me && !members.includes(me)) meSelect.append(new Option(me, me));
  meSelect.value = me;

  // Výběr "Kdo to udělá"
  const prev = assigneeInput.value;
  assigneeInput.replaceChildren(
    new Option('👥 Kdokoli', ''),
    ...(members.length >= 2 ? [new Option('🔄 Střídat se', ROTATE)] : []),
    ...members.map((m) => new Option('👤 ' + m, m)),
  );
  const keep = assigneeTouched && [...assigneeInput.options].some((o) => o.value === prev);
  assigneeInput.value = keep ? prev : members.length >= 2 ? ROTATE : '';
}

function renderPresets() {
  const existing = new Set(tasks.map((t) => String(t.title).toLowerCase()));
  presetList.replaceChildren(...PRESETS.map((p, i) => {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = i;
    const has = existing.has(p.title.toLowerCase());
    cb.disabled = has;
    label.append(cb, ' ' + p.title + ' ');
    const small = document.createElement('small');
    small.textContent = has ? 'už máš' : REPEAT_LABEL[p.repeat];
    label.append(small);
    li.append(label);
    return li;
  }));
}

// ---------- splnění úkolu ----------

let toastTimer;
function toast(text, undo) {
  $('#toast-text').textContent = text;
  const undoBtn = $('#toast-undo');
  undoBtn.hidden = !undo;
  undoBtn.onclick = () => {
    toastEl.hidden = true;
    if (undo) undo();
  };
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 6000);
}

function complete(task) {
  const today = todayISO();
  const prev = {
    done: !!task.done,
    due: task.due ?? null,
    assignee: task.assignee ?? null,
    lastDone: task.lastDone ?? null,
    lastDoneBy: task.lastDoneBy ?? null,
  };
  const restore = () => run(store.update(task.id, prev));

  if (task.repeat) {
    const changes = {
      due: nextDate(today, task.repeat),
      lastDone: today,
      lastDoneBy: me || null,
      assignee: task.rotate ? nextMember(task.assignee) : (task.assignee ?? null),
    };
    run(store.update(task.id, changes));
    toast(
      `Hotovo 👍 Příště ${formatDate(changes.due)}` + (changes.assignee ? ` – ${changes.assignee}` : ''),
      restore
    );
  } else {
    run(store.update(task.id, { done: true, lastDone: today, lastDoneBy: me || null }));
    toast('Hotovo 👍', restore);
  }
}

// ---------- návrh "Co mám udělat?" ----------

function buildSuggestions() {
  const today = todayISO();
  const pool = tasks.filter((t) => !t.done && (!me || isMine(t)));
  const byUrgency = (a, b) =>
    ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0) ||
    ((PRIORITY_ORDER[a.priority] ?? 1) - (PRIORITY_ORDER[b.priority] ?? 1)) ||
    (Math.random() - 0.5);
  const urgent = pool.filter((t) => t.due && t.due <= today).sort(byUrgency);
  const rest = pool.filter((t) => !(t.due && t.due <= today)).sort(byUrgency);
  // Úkoly přidělené přímo mně mají přednost před úkoly pro kohokoli.
  const mineFirst = (arr) => me ? [...arr.filter((t) => t.assignee === me), ...arr.filter((t) => t.assignee !== me)] : arr;
  return [...mineFirst(urgent), ...mineFirst(rest)].map((t) => t.id);
}

function showSuggestion() {
  const task = tasks.find((t) => t.id === suggestionQueue[0]);
  if (!task) {
    suggestionId = null;
    $('#suggestion-title').textContent = me ? `${me}, nic na tebe nečeká 🎉` : 'Nic nečeká, všechno je hotové 🎉';
    $('#suggestion-meta').textContent = '';
    $('#suggestion-done').hidden = true;
    $('#suggestion-next').hidden = true;
  } else {
    suggestionId = task.id;
    $('#suggestion-title').textContent = task.title;
    $('#suggestion-meta').textContent = describe(task);
    $('#suggestion-done').hidden = false;
    $('#suggestion-next').hidden = suggestionQueue.length < 2;
  }
  suggestionEl.hidden = false;
  render();
}

function closeSuggestion() {
  suggestionEl.hidden = true;
  suggestionId = null;
  render();
}

$('#suggest').addEventListener('click', () => {
  suggestionQueue = buildSuggestions();
  showSuggestion();
});
$('#suggestion-next').addEventListener('click', () => {
  suggestionQueue.push(suggestionQueue.shift());
  showSuggestion();
});
$('#suggestion-done').addEventListener('click', () => {
  const task = tasks.find((t) => t.id === suggestionId);
  if (task) complete(task);
  closeSuggestion();
});
$('#suggestion-close').addEventListener('click', closeSuggestion);

// ---------- události ----------

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const title = titleInput.value.trim();
  if (!title || !store) return;
  const repeat = repeatInput.value || null;
  const rotate = assigneeInput.value === ROTATE;
  run(store.add({
    title,
    done: false,
    due: dueInput.value || (repeat ? todayISO() : null),
    repeat,
    rotate,
    assignee: rotate ? leastLoaded() : (assigneeInput.value || null),
    priority: priorityInput.value,
    created: Date.now(),
  }));
  const keepAssignee = assigneeInput.value;
  form.reset();
  assigneeInput.value = keepAssignee;
  titleInput.focus();
});

list.addEventListener('change', (e) => {
  if (!e.target.classList.contains('toggle')) return;
  const task = tasks.find((t) => t.id === e.target.closest('.task').dataset.id);
  if (!task) return;
  if (e.target.checked) complete(task);
  else run(store.update(task.id, { done: false }));
});

list.addEventListener('click', (e) => {
  if (!e.target.classList.contains('delete')) return;
  const task = tasks.find((t) => t.id === e.target.closest('.task').dataset.id);
  if (!task) return;
  if (task.repeat && !confirm(`Smazat opakovaný úkol „${task.title}“? Už se nebude objevovat.`)) return;
  run(store.remove([task.id]));
});

list.addEventListener('dblclick', (e) => {
  const titleEl = e.target.closest('.title');
  if (!titleEl) return;
  const id = titleEl.closest('.task').dataset.id;
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'edit-input';
  input.value = task.title;
  input.maxLength = 200;
  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = (commit) => {
    if (finished) return;
    finished = true;
    const value = input.value.trim();
    if (commit && value && value !== task.title) run(store.update(id, { title: value }));
    else render();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') finish(true);
    if (ev.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
});

document.querySelectorAll('.filters button').forEach((btn) => {
  btn.addEventListener('click', () => {
    filter = btn.dataset.filter;
    document.querySelectorAll('.filters button').forEach((b) => b.classList.toggle('active', b === btn));
    render();
  });
});

searchInput.addEventListener('input', () => {
  query = searchInput.value;
  render();
});

clearDoneBtn.addEventListener('click', () => {
  const ids = tasks.filter((t) => t.done).map((t) => t.id);
  if (!ids.length || !confirm(`Smazat ${ids.length} ${plural(ids.length, 'hotový úkol', 'hotové úkoly', 'hotových úkolů')}?`)) return;
  run(store.remove(ids));
});

assigneeInput.addEventListener('change', () => { assigneeTouched = true; });

meSelect.addEventListener('change', () => {
  me = meSelect.value;
  localStorage.setItem(ME_KEY, me);
  render();
});

$('#new-member').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#member-name');
  const name = input.value.trim();
  if (!name || members.includes(name)) return;
  run(store.set(SETTINGS_ID, { members: [...members, name] }));
  if (!me) {
    me = name;
    localStorage.setItem(ME_KEY, me);
  }
  input.value = '';
  input.focus();
});

$('#preset-all').addEventListener('click', () => {
  presetList.querySelectorAll('input:not(:disabled)').forEach((cb) => { cb.checked = true; });
});

$('#preset-add').addEventListener('click', async () => {
  const chosen = [...presetList.querySelectorAll('input:checked')].map((cb) => PRESETS[cb.value]);
  if (!chosen.length) return;
  const today = todayISO();
  const rotate = members.length >= 2;
  const counts = memberLoad(); // spočítat jednou předem, nově přidané úkoly přičítáme ručně
  const now = Date.now();
  for (const [i, p] of chosen.entries()) {
    // Rozložit termíny v rámci opakování, aby nebylo všechno na jeden den.
    const offset = i % repeatDays(p.repeat);
    const assignee = leastLoaded(counts);
    if (assignee) counts[assignee]++;
    await run(store.add({
      title: p.title,
      done: false,
      due: addDays(today, offset),
      repeat: p.repeat,
      rotate,
      assignee,
      priority: 'normal',
      created: now - i,
    }));
  }
  $('#presets').open = false;
  toast(`Přidáno ${chosen.length} ${plural(chosen.length, 'úkol', 'úkoly', 'úkolů')}`);
});

// ---------- start ----------

renderMembers();
render();

try {
  store = await createStore();
  modeEl.textContent = store.shared
    ? '🌐 Sdílený seznam – změny vidí všichni s odkazem'
    : '💾 Uloženo jen v tomto prohlížeči';
  store.subscribe(
    (items) => {
      const settings = items.find((t) => t.id === SETTINGS_ID);
      members = Array.isArray(settings?.members) ? settings.members : [];
      tasks = items.filter((t) => t.id !== SETTINGS_ID);
      loaded = true;
      errorEl.hidden = true;
      if (suggestionId && !tasks.some((t) => t.id === suggestionId && !t.done)) closeSuggestion();
      renderMembers();
      renderPresets();
      render();
    },
    (err) => showError('Nepodařilo se načíst sdílený seznam. Zkontroluj pravidla databáze ve Firebase.', err)
  );
} catch (err) {
  showError('Nepodařilo se připojit k databázi. Zkontroluj soubor firebase-config.js.', err);
}
