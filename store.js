// Úložiště misí. Pokud je vyplněná konfigurace Firebase, mise se sdílí
// přes Firestore (kolekce missions). Jinak zůstávají v localStorage.
import { firebaseConfig } from './firebase-config.js';

const FIREBASE_VERSION = '10.12.2';
const COLLECTION = 'missions';

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
}

function createLocalStore() {
  const KEY = 'ukolnicek.missions';
  let listener = () => {};

  const read = () => {
    try {
      const data = JSON.parse(localStorage.getItem(KEY));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };
  const write = (tasks) => {
    localStorage.setItem(KEY, JSON.stringify(tasks));
    listener(tasks);
  };

  window.addEventListener('storage', (e) => {
    if (e.key === KEY) listener(read());
  });

  return {
    shared: false,
    subscribe(cb) {
      listener = cb;
      cb(read());
    },
    async add(task) {
      const id = newId();
      write([...read(), { ...task, id }]);
      return id;
    },
    async update(id, changes) {
      write(read().map((t) => (t.id === id ? { ...t, ...changes } : t)));
    },
    async remove(ids) {
      const set = new Set(ids);
      write(read().filter((t) => !set.has(t.id)));
    },
    async set(id, data) {
      const items = read();
      const existing = items.find((t) => t.id === id);
      write(existing
        ? items.map((t) => (t.id === id ? { ...t, ...data } : t))
        : [...items, { ...data, id }]);
    },
  };
}

async function createFirebaseStore(config) {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const fs = await import(`${base}/firebase-firestore.js`);

  const db = fs.getFirestore(initializeApp(config));
  const col = fs.collection(db, COLLECTION);

  return {
    shared: true,
    subscribe(cb, onError) {
      fs.onSnapshot(
        col,
        (snap) => cb(snap.docs.map((d) => ({ ...d.data(), id: d.id }))),
        onError
      );
    },
    async add(task) {
      const ref = await fs.addDoc(col, task);
      return ref.id;
    },
    async update(id, changes) {
      await fs.updateDoc(fs.doc(db, COLLECTION, id), changes);
    },
    async remove(ids) {
      const batch = fs.writeBatch(db);
      ids.forEach((id) => batch.delete(fs.doc(db, COLLECTION, id)));
      await batch.commit();
    },
    async set(id, data) {
      await fs.setDoc(fs.doc(db, COLLECTION, id), data, { merge: true });
    },
  };
}

export async function createStore() {
  // ?local v adrese vynutí uložení jen v prohlížeči (hodí se na zkoušení).
  const forceLocal = new URLSearchParams(location.search).has('local');
  if (!firebaseConfig || forceLocal) return createLocalStore();
  return createFirebaseStore(firebaseConfig);
}
