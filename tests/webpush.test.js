import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, vapidAuth, vapidPublicKey, b64urlToBytes, bytesToB64url } from '../push-worker/webpush.js';

// Testovací vektor z RFC 8291, příloha A.
const V = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

function jwkFrom(publicB64, privateB64) {
  const pub = b64urlToBytes(publicB64);
  return {
    kty: 'EC', crv: 'P-256', ext: true,
    x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)),
    ...(privateB64 ? { d: privateB64 } : {}),
  };
}

test('šifrování odpovídá vektoru z RFC 8291', async () => {
  const jwk = jwkFrom(V.asPublic, V.asPrivate);
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publicKey = await crypto.subtle.importKey('raw', b64urlToBytes(V.asPublic), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const body = await encryptPayload(
    { endpoint: 'https://push.example.net/x', keys: { p256dh: V.uaPublic, auth: V.auth } },
    V.plaintext,
    { salt: b64urlToBytes(V.salt), localKeys: { privateKey, publicKey } },
  );
  assert.equal(bytesToB64url(body), V.body);
});

test('VAPID podpis jde ověřit veřejným klíčem a míří na origin endpointu', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const header = await vapidAuth('https://fcm.googleapis.com/fcm/send/abc', jwk, 'mailto:mise@example.com', 1000);
  const m = header.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  assert.ok(m, header);
  assert.equal(m[4], vapidPublicKey(jwk));
  const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(m[2])));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.exp, 1000 + 12 * 3600);
  const pub = await crypto.subtle.importKey('raw', b64urlToBytes(m[4]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64urlToBytes(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
  assert.ok(ok);
});
