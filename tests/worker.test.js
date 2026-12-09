import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../push-worker/mise-push.js';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const env = { VAPID_KEY: JSON.stringify(jwk), ALLOWED_ORIGIN: 'https://app.example' };

// Odběr s platnými klíči prohlížeče.
const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaRaw = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
const b64 = (b) => Buffer.from(b).toString('base64url');
const sub = (endpoint) => ({ endpoint, keys: { p256dh: b64(uaRaw), auth: b64(crypto.getRandomValues(new Uint8Array(16))) } });

const req = (path, init = {}) => new Request(`https://mise-push.test${path}`, {
  ...init,
  headers: { Origin: 'https://app.example', 'Content-Type': 'application/json', ...(init.headers || {}) },
});

test('GET /key vrací veřejný klíč', async () => {
  const res = await worker.fetch(req('/key'), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://app.example');
  const data = await res.json();
  assert.equal(Buffer.from(data.publicKey, 'base64url').length, 65);
});

test('cizí origin je odmítnut', async () => {
  const res = await worker.fetch(req('/key', { headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(res.status, 403);
});

test('chybějící klíč → 500', async () => {
  const res = await worker.fetch(req('/key'), {});
  assert.equal(res.status, 500);
});

test('POST /send pošle šifrovanou zprávu jen na push služby', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 201 });
  };
  try {
    const res = await worker.fetch(req('/send', {
      method: 'POST',
      body: JSON.stringify({
        title: '🎯 Nová mise', body: 'Kup kytku', url: 'https://app.example/',
        subscriptions: [sub('https://fcm.googleapis.com/fcm/send/abc'), sub('https://evil.example/hook')],
      }),
    }), env);
    const data = await res.json();
    assert.deepEqual(data.results.map((r) => r.status), [201, 400]);
    assert.equal(calls.length, 1);
    const h = calls[0].init.headers;
    assert.equal(h['Content-Encoding'], 'aes128gcm');
    assert.match(h.Authorization, /^vapid t=.+, k=.+$/);
    assert.ok(calls[0].init.body.length > 86);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('OPTIONS preflight', async () => {
  const res = await worker.fetch(req('/send', { method: 'OPTIONS' }), env);
  assert.equal(res.status, 204);
});
