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
