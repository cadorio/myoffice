'use strict';

// Corretor ortográfico: Hunspell (WebAssembly) com dicionários livres, sem acesso à Internet.
const path = require('path');
const fs = require('fs');

const LANGS = {
  'pt-PT': { name: 'Português (Portugal)', pkg: 'dictionary-pt' },
  'pt-BR': { name: 'Português (Brasil)', pkg: 'dictionary-pt-br' },
  'en': { name: 'English', pkg: 'dictionary-en' },
  'es': { name: 'Español', pkg: 'dictionary-es' },
  'fr': { name: 'Français', pkg: 'dictionary-fr' },
  'de': { name: 'Deutsch', pkg: 'dictionary-de' },
  'it': { name: 'Italiano', pkg: 'dictionary-it' }
};
const MAX_WORDS = 5000;
const MAX_LEN = 60;

function createManager(userDir) {
  let factory = null;
  const checkers = new Map();
  const personalFile = userDir ? path.join(userDir, 'dicionario-pessoal.txt') : null;
  let personal = null;

  function personalWords() {
    if (personal) return personal;
    personal = new Set();
    try {
      for (const w of fs.readFileSync(personalFile, 'utf8').split(/\r?\n/)) if (w.trim()) personal.add(w.trim());
    } catch { /* ainda não existe */ }
    return personal;
  }

  async function checker(lang) {
    if (!Object.hasOwn(LANGS, lang)) throw new Error('Idioma desconhecido');
    if (checkers.has(lang)) return checkers.get(lang);
    const p = (async () => {
      if (!factory) factory = await require('hunspell-asm').loadModule();
      const dir = path.join(__dirname, 'node_modules', LANGS[lang].pkg);
      let aff = fs.readFileSync(path.join(dir, 'index.aff'), 'utf8');
      // O dicionário do Brasil usa marcas em UTF-8 sem o declarar.
      if (!/^FLAG /m.test(aff) && /^SET UTF-8/m.test(aff) && lang === 'pt-BR') aff = aff.replace(/^SET UTF-8\r?\n/m, 'SET UTF-8\nFLAG UTF-8\n');
      const affPath = factory.mountBuffer(Buffer.from(aff, 'utf8'), lang + '.aff');
      const dicPath = factory.mountBuffer(fs.readFileSync(path.join(dir, 'index.dic')), lang + '.dic');
      return factory.create(affPath, dicPath);
    })();
    checkers.set(lang, p);
    p.catch(() => checkers.delete(lang));
    return p;
  }

  const clean = (w) => (typeof w === 'string' ? w.normalize('NFC').slice(0, MAX_LEN) : '');

  function known(h, w) {
    if (personalWords().has(w) || personalWords().has(w.toLowerCase())) return true;
    if (h.spell(w)) return true;
    // Apóstrofo tipográfico (d’água) e palavras com hífen.
    const plain = w.replace(/’/g, "'");
    if (plain !== w && h.spell(plain)) return true;
    if (w.includes('-')) return w.split('-').every((p) => !p || h.spell(p) || personalWords().has(p));
    return false;
  }

  return {
    languages: () => Object.entries(LANGS).map(([id, l]) => ({ id, name: l.name })),
    // Devolve as palavras desconhecidas.
    async check(lang, words) {
      if (!Array.isArray(words)) return [];
      const h = await checker(lang);
      const out = [];
      for (const raw of words.slice(0, MAX_WORDS)) {
        const w = clean(raw);
        if (w && !known(h, w)) out.push(raw);
      }
      return out;
    },
    async suggest(lang, word) {
      const w = clean(word);
      if (!w) return [];
      const h = await checker(lang);
      return h.suggest(w).slice(0, 6);
    },
    addWord(word) {
      const w = clean(word).trim();
      if (!w || /\s/.test(w)) return false;
      personalWords().add(w);
      if (personalFile) {
        try {
          fs.mkdirSync(path.dirname(personalFile), { recursive: true });
          fs.writeFileSync(personalFile, [...personalWords()].sort().join('\n') + '\n', 'utf8');
        } catch { return false; }
      }
      return true;
    }
  };
}

// O Hunspell corre numa thread própria: carregar um dicionário (≈0,5 s) e procurar sugestões
// nunca bloqueia as janelas.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

function createThreaded(userDir) {
  let worker = null;
  let seq = 0;
  const waiting = new Map();
  function call(method, args) {
    if (!worker) {
      worker = new Worker(__filename, { workerData: { userDir } });
      worker.unref();
      worker.on('message', ({ id, ok, value, error }) => {
        const w = waiting.get(id); if (!w) return;
        waiting.delete(id);
        if (ok) w.resolve(value); else w.reject(new Error(error));
      });
      const fail = (e) => { for (const w of waiting.values()) w.reject(e instanceof Error ? e : new Error('Corretor indisponível')); waiting.clear(); worker = null; };
      worker.on('error', fail);
      worker.on('exit', () => fail(new Error('Corretor indisponível')));
    }
    return new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); worker.postMessage({ id, method, args }); });
  }
  return {
    languages: () => Object.entries(LANGS).map(([id, l]) => ({ id, name: l.name })),
    check: (lang, words) => call('check', [lang, words]),
    suggest: (lang, word) => call('suggest', [lang, word]),
    addWord: (word) => call('addWord', [word]),
    close: () => { if (worker) worker.terminate(); }
  };
}

if (!isMainThread && workerData && 'userDir' in workerData) {
  const m = createManager(workerData.userDir);
  parentPort.on('message', async ({ id, method, args }) => {
    try { parentPort.postMessage({ id, ok: true, value: await m[method](...args) }); }
    catch (e) { parentPort.postMessage({ id, ok: false, error: e && e.message ? e.message : String(e) }); }
  });
}

module.exports = { createManager, createThreaded, LANGS };
