// Upozornění v telefonu: registrace service workeru, odběr a odeslání přes Cloudflare Worker.

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

export function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function permission() {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

let regPromise = null;
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!regPromise) {
    // Když se po aktualizaci appky ujme nový service worker, načti stránku znovu,
    // ať běží nová verze (jen pokud zrovna není otevřený žádný formulář).
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || document.querySelector('dialog[open]')) return;
      reloaded = true;
      location.reload();
    });
    regPromise = navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
      return reg;
    }).catch((err) => {
      console.warn('Service worker se nepodařilo zaregistrovat', err);
      return null;
    });
  }
  return regPromise;
}

function keyBytes(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function workerBase(url) {
  return url.replace(/\/+$/, '');
}

export async function fetchPublicKey(workerUrl) {
  const res = await fetch(`${workerBase(workerUrl)}/key`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.publicKey) throw new Error(data.error || `Odesílač odpověděl chybou ${res.status}.`);
  return data.publicKey;
}

export async function currentSubscription() {
  const reg = await registerServiceWorker();
  return reg ? reg.pushManager.getSubscription() : null;
}

// Požádá o povolení a vytvoří odběr. Vrací JSON odběru pro uložení do databáze.
export async function subscribe(workerUrl) {
  if (!pushSupported()) throw new Error('Tento prohlížeč upozornění neumí.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Upozornění nejsou povolená.');
  const reg = await registerServiceWorker();
  if (!reg) throw new Error('Nepodařilo se připravit upozornění.');
  await navigator.serviceWorker.ready;
  const publicKey = await fetchPublicKey(workerUrl);
  let sub = await reg.pushManager.getSubscription();
  // Odběr se starým klíčem (např. po změně odesílače) je potřeba obnovit.
  const old = sub?.options?.applicationServerKey;
  if (sub && old && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  }
  return sub.toJSON();
}

export async function unsubscribe() {
  const sub = await currentSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  return endpoint;
}

// Odešle upozornění. Vrací endpointy, které už neplatí (k odstranění z databáze).
export async function sendNotification(workerUrl, subscriptions, message) {
  if (!workerUrl || !subscriptions?.length) return [];
  const res = await fetch(`${workerBase(workerUrl)}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...message, subscriptions }),
  });
  if (!res.ok) throw new Error(`Odesílač odpověděl chybou ${res.status}.`);
  const data = await res.json();
  return (data.results || []).filter((r) => r.status === 404 || r.status === 410).map((r) => r.endpoint);
}
