(() => {
  const STORAGE_KEY = 'ukolnicek.tasks';
  const PRIORITY_LABEL = { low: 'Nízká', normal: 'Normální', high: 'Vysoká' };
  const PRIORITY_ORDER = { high: 0, normal: 1, low: 2 };

  const $ = (sel) => document.querySelector(sel);
  const form = $('#new-task');
  const titleInput = $('#task-title');
  const dueInput = $('#task-due');
  const priorityInput = $('#task-priority');
  const list = $('#task-list');
  const template = $('#task-template');
  const emptyMsg = $('#empty');
  const counter = $('#counter');
  const summary = $('#summary');
  const clearDoneBtn = $('#clear-done');
  const searchInput = $('#search');

  let tasks = load();
  let filter = 'all';
  let query = '';

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  function todayISO() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }

  function formatDue(iso) {
    const today = todayISO();
    if (iso === today) return 'Dnes';
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    if (iso === tomorrow.toISOString().slice(0, 10)) return 'Zítra';
    const [y, m, d] = iso.split('-').map(Number);
    return `${d}. ${m}. ${y}`;
  }

  function sorted(items) {
    // Nedokončené nahoře, pak podle termínu (bez termínu na konec), pak podle priority, pak nejnovější.
    return [...items].sort((a, b) =>
      (a.done - b.done) ||
      ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0) ||
      (PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]) ||
      (b.created - a.created)
    );
  }

  function visible() {
    const q = query.trim().toLowerCase();
    return sorted(tasks).filter((t) =>
      (filter === 'all' || (filter === 'done') === t.done) &&
      (!q || t.title.toLowerCase().includes(q))
    );
  }

  function plural(n, one, few, many) {
    if (n === 1) return one;
    if (n >= 2 && n <= 4) return few;
    return many;
  }

  function render() {
    list.replaceChildren();
    const today = todayISO();

    for (const task of visible()) {
      const li = template.content.firstElementChild.cloneNode(true);
      li.dataset.id = task.id;
      li.dataset.priority = task.priority;
      li.classList.toggle('done', task.done);
      li.querySelector('.toggle').checked = task.done;
      li.querySelector('.title').textContent = task.title;
      li.querySelector('.priority').textContent = PRIORITY_LABEL[task.priority];
      const due = li.querySelector('.due');
      if (task.due) {
        due.textContent = '📅 ' + formatDue(task.due);
        due.classList.toggle('overdue', !task.done && task.due < today);
      }
      list.append(li);
    }

    const active = tasks.filter((t) => !t.done).length;
    const done = tasks.length - active;
    const overdue = tasks.filter((t) => !t.done && t.due && t.due < today).length;

    emptyMsg.hidden = list.children.length > 0;
    emptyMsg.textContent = tasks.length === 0
      ? 'Žádné úkoly. Přidej první nahoře.'
      : 'Nic neodpovídá filtru.';
    counter.textContent = `${active} ${plural(active, 'zbývající úkol', 'zbývající úkoly', 'zbývajících úkolů')}`;
    clearDoneBtn.disabled = done === 0;
    summary.textContent = tasks.length === 0
      ? 'Tvůj seznam je prázdný.'
      : `Hotovo ${done} z ${tasks.length}` + (overdue ? ` · ${overdue} po termínu` : '');
  }

  function update(id, changes) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    Object.assign(task, changes);
    save();
    render();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    tasks.push({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
      title,
      done: false,
      due: dueInput.value || null,
      priority: priorityInput.value,
      created: Date.now(),
    });
    save();
    form.reset();
    titleInput.focus();
    render();
  });

  list.addEventListener('change', (e) => {
    if (!e.target.classList.contains('toggle')) return;
    update(e.target.closest('.task').dataset.id, { done: e.target.checked });
  });

  list.addEventListener('click', (e) => {
    if (!e.target.classList.contains('delete')) return;
    const id = e.target.closest('.task').dataset.id;
    tasks = tasks.filter((t) => t.id !== id);
    save();
    render();
  });

  list.addEventListener('dblclick', (e) => {
    const titleEl = e.target.closest('.title');
    if (!titleEl) return;
    const id = titleEl.closest('.task').dataset.id;
    const task = tasks.find((t) => t.id === id);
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
      if (commit && value) update(id, { title: value });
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
    const count = tasks.filter((t) => t.done).length;
    if (!count || !confirm(`Smazat ${count} ${plural(count, 'hotový úkol', 'hotové úkoly', 'hotových úkolů')}?`)) return;
    tasks = tasks.filter((t) => !t.done);
    save();
    render();
  });

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      tasks = load();
      render();
    }
  });

  render();
})();
