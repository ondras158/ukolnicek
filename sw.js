// Service worker: příjem upozornění a rychlejší start appky (vždy nejdřív síť, cache jen záloha).
const CACHE = 'mise-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // smazat cache starších verzí
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // cache: 'no-cache' = vždy se zeptat serveru, jestli není novější verze (GitHub Pages jinak
  // dovolí prohlížeči držet starý soubor až 10 minut).
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(data.title || 'Mise', {
    body: data.body || '',
    icon: 'icons/icon-192.png',
    tag: data.tag || undefined,
    data: { url: data.url || self.registration.scope },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = all.find((c) => c.url.startsWith(self.registration.scope));
    const id = new URL(url, self.registration.scope).searchParams.get('mise');
    if (existing) {
      // Už otevřená appka: jen ji přepni na kartu mise.
      if (id) existing.postMessage({ type: 'open-mission', id });
      return existing.focus();
    }
    return self.clients.openWindow(url);
  })());
});
