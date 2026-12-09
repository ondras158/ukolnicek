// VYGENEROVÁNO z webpush.js a handler.js (node push-worker/build.mjs). Celé zkopíruj do Cloudflare Workeru.

// Web Push bez knihoven: šifrování zprávy (RFC 8291, aes128gcm) a VAPID podpis (RFC 8292).
// Používá jen WebCrypto, takže běží v Cloudflare Workers, prohlížeči i v Node 20+.

const enc = new TextEncoder();

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function bytesToB64url(bytes) {
  let bin = '';
  new Uint8Array(bytes).forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
}

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// HKDF s jedním blokem výstupu (stačí do 32 bajtů).
async function hkdf(salt, ikm, info, length) {
  const prk = await hmac(salt, ikm);
  const okm = await hmac(prk, concat(info, new Uint8Array([1])));
  return okm.slice(0, length);
}

// Veřejný klíč VAPID v syrovém tvaru (65 bajtů) z JWK.
function vapidPublicKey(jwk) {
  return bytesToB64url(concat(new Uint8Array([4]), b64urlToBytes(jwk.x), b64urlToBytes(jwk.y)));
}

// Zašifruje payload pro odběr {endpoint, keys:{p256dh, auth}}. Vrací tělo požadavku.
async function encryptPayload(subscription, payload, { salt, localKeys } = {}) {
  const uaPublic = b64urlToBytes(subscription.keys.p256dh);
  const authSecret = b64urlToBytes(subscription.keys.auth);
  salt = salt || crypto.getRandomValues(new Uint8Array(16));
  localKeys = localKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', localKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, localKeys.privateKey, 256));

  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const plain = concat(enc.encode(payload), new Uint8Array([2])); // 0x02 = poslední záznam
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain));

  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

// VAPID hlavička Authorization pro daný endpoint.
async function vapidAuth(endpoint, jwk, subject, nowSec = Math.floor(Date.now() / 1000)) {
  const header = bytesToB64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = bytesToB64url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: nowSec + 12 * 3600,
    sub: subject,
  })));
  const key = await crypto.subtle.importKey(
    'jwk', { kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${bytesToB64url(sig)}, k=${vapidPublicKey(jwk)}`;
}

// Odešle jedno upozornění. Vrací HTTP status push služby.
async function sendPush(subscription, payload, jwk, subject) {
  const body = await encryptPayload(subscription, payload);
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuth(subscription.endpoint, jwk, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  return res.status;
}

// ---------- Cloudflare Worker: odesílač upozornění pro Mise ----------
// Proměnné (Settings → Variables and Secrets):
//   VAPID_KEY       (Secret) – klíč vygenerovaný na stránce admin.html
//   ALLOWED_ORIGIN  (volitelné) – např. https://uzivatel.github.io ; bez ní smí kdokoli

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}

function allowedEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (env.ALLOWED_ORIGIN && origin && origin !== env.ALLOWED_ORIGIN) {
      return json({ error: 'origin not allowed' }, 403, '');
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    let jwk;
    try {
      jwk = JSON.parse(env.VAPID_KEY || '');
      if (!jwk.d || !jwk.x || !jwk.y) throw new Error();
    } catch {
      return json({ error: 'VAPID_KEY chybí nebo je neplatný' }, 500, origin);
    }

    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && (path === '/' || path === '/key')) {
      return json({ ok: true, publicKey: vapidPublicKey(jwk) }, 200, origin);
    }
    if (request.method === 'POST' && path === '/send') {
      let data;
      try {
        data = await request.json();
      } catch {
        return json({ error: 'neplatný JSON' }, 400, origin);
      }
      const subs = Array.isArray(data.subscriptions) ? data.subscriptions.slice(0, 20) : [];
      const payload = JSON.stringify({
        title: String(data.title || 'Mise').slice(0, 120),
        body: String(data.body || '').slice(0, 400),
        url: String(data.url || '').slice(0, 300),
        tag: String(data.tag || '').slice(0, 60),
      });
      const subject = origin ? `${origin}/` : 'mailto:mise@example.com';
      const results = await Promise.all(subs.map(async (s) => {
        if (!s?.endpoint || !s.keys?.p256dh || !s.keys?.auth || !allowedEndpoint(s.endpoint)) {
          return { endpoint: s?.endpoint || '', status: 400 };
        }
        try {
          return { endpoint: s.endpoint, status: await sendPush(s, payload, jwk, subject) };
        } catch (err) {
          return { endpoint: s.endpoint, status: 0, error: String(err) };
        }
      }));
      return json({ results }, 200, origin);
    }
    return json({ error: 'not found' }, 404, origin);
  },
};
