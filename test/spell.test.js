'use strict';
// Corretor ortográfico: dicionários das 7 línguas, sugestões e dicionário pessoal.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-spell-'));
const spell = require('../spell.js').createManager(dir);

(async () => {
  const cases = {
    'pt-PT': [['ficheiro', 'atualização', 'facto', 'reunião', 'Lisboa', 'd’água'], ['casaa', 'acção']],
    'pt-BR': [['arquivo', 'ação', 'você', 'atualização'], ['casaa']],
    en: [['color', 'spelling', "don't"], ['helo']],
    es: [['canción', 'año'], ['cancion']],
    fr: [['été', 'français'], ['ete']],
    de: [['Straße', 'Haus'], ['strase']],
    it: [['città', 'perché'], ['citta']]
  };
  assert.equal(spell.languages().length, 7);
  for (const [lang, [good, bad]] of Object.entries(cases)) {
    assert.deepEqual(await spell.check(lang, [...good, ...bad]), bad, lang);
  }
  assert.ok((await spell.suggest('pt-PT', 'casaa')).includes('casas'));
  assert.ok((await spell.suggest('es', 'cancion')).includes('canción'));
  assert.ok((await spell.suggest('en', 'helo')).includes('hello'));
  assert.deepEqual(await spell.check('pt-PT', ['bem-vindo', 'guarda-chuva']), []);
  // Dicionário pessoal: guardado em ficheiro e válido em todas as línguas.
  assert.ok(spell.addWord('MyOffice'));
  assert.deepEqual(await spell.check('en', ['MyOffice']), []);
  assert.match(fs.readFileSync(path.join(dir, 'dicionario-pessoal.txt'), 'utf8'), /MyOffice/);
  assert.equal(spell.addWord('duas palavras'), false);
  await assert.rejects(spell.check('xx', ['a']));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('spell: todos os testes passaram');
})().catch((e) => { console.error(e); process.exit(1); });

// A versão em thread própria (a usada pela aplicação) dá os mesmos resultados.
(async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-spell-t-'));
  const t = require('../spell.js').createThreaded(dir2);
  assert.deepEqual(await t.check('pt-PT', ['ficheiro', 'casaa']), ['casaa']);
  assert.ok((await t.suggest('pt-PT', 'casaa')).includes('casas'));
  assert.equal(await t.addWord('MyOffice'), true);
  assert.deepEqual(await t.check('en', ['MyOffice', 'helo']), ['helo']);
  await assert.rejects(t.check('xx', ['a']));
  t.close();
  fs.rmSync(dir2, { recursive: true, force: true });
  console.log('spell (thread): todos os testes passaram');
})().catch((e) => { console.error(e); process.exit(1); });
