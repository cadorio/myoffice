// Gera a versão web instalável (PWA) para Chromebook e Chrome em web-dist/.
// Uso: node tools/build-web.cjs   (depois publique web-dist/ num servidor HTTPS, p. ex. GitHub Pages)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'web-dist');
const version = require(path.join(ROOT, 'package.json')).version;

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

// Todos os ficheiros ficam guardados no computador na primeira visita: depois funciona sem Internet.
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else files.push(path.relative(OUT, full).split(path.sep).join('/'));
  }
})(OUT);
files.sort();
const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f).update(fs.readFileSync(path.join(OUT, f)));
const cache = `myoffice-${version}-${hash.digest('hex').slice(0, 10)}`;

fs.writeFileSync(path.join(OUT, 'sw.js'), `'use strict';
// Gerado por tools/build-web.cjs. Guarda a aplicação no computador para funcionar sem Internet.
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(['./', ...files])};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('myoffice-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Páginas (com ?view=… ou ?app=…) usam sempre o index.html guardado.
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('index.html').then((r) => r || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
`);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log(`Versão web ${version} criada em web-dist/ (${files.length} ficheiros, cache ${cache}).`);
