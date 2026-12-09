// Spojí webpush.js a handler.js do jednoho souboru mise-push.js pro vložení do Cloudflare.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const lib = readFileSync(new URL('webpush.js', dir), 'utf8').replace(/^export (async function|function|const)/gm, '$1');
const handler = readFileSync(new URL('handler.js', dir), 'utf8');
writeFileSync(new URL('mise-push.js', dir), `// VYGENEROVÁNO z webpush.js a handler.js (node push-worker/build.mjs). Celé zkopíruj do Cloudflare Workeru.\n\n${lib}\n${handler}`);
console.log('push-worker/mise-push.js hotovo');
