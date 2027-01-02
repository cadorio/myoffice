// Prepara a interface para a app Android (Capacitor) em mobile/www: é a mesma da versão web,
// sem o service worker (a app já traz tudo). Uso: node tools/build-mobile.cjs
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'mobile', 'www');
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'src'), OUT, { recursive: true });
// O índice do Assistente e as bibliotecas vão todos; o manifesto da PWA não é preciso.
fs.rmSync(path.join(OUT, 'manifest.webmanifest'), { force: true });
const version = require(path.join(ROOT, 'package.json')).version;
console.log(`Interface ${version} copiada para mobile/www.`);
