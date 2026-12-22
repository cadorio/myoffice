'use strict';

// Documentos protegidos por palavra-passe (src/js/protect.js): AES-256-GCM com PBKDF2.
const assert = require('node:assert/strict');
const P = require('../src/js/protect.js');

(async () => {
  const doc = JSON.stringify({ format: 'myoffice-doc', version: 1, html: '<p>Olá, contas de 2026</p>' });
  const box = await P.encrypt(doc, 'Cofre-forte-2026', 'modoc');
  assert.ok(P.isEncrypted(box));
  assert.ok(!box.includes('contas'), 'o texto não pode ficar legível');
  assert.equal(await P.decrypt(box, 'Cofre-forte-2026'), doc);
  // Duas cifragens do mesmo texto são diferentes (sal e IV aleatórios).
  assert.notEqual(JSON.parse(await P.encrypt(doc, 'Cofre-forte-2026', 'modoc')).data, JSON.parse(box).data);
  // Palavra-passe errada, dados ou extensão adulterados: o mesmo erro.
  await assert.rejects(P.decrypt(box, 'cofre-forte-2026'), /incorreta/);
  const t = JSON.parse(box);
  const flip = Buffer.from(t.data, 'base64'); flip[0] ^= 1;
  await assert.rejects(P.decrypt(JSON.stringify({ ...t, data: flip.toString('base64') }), 'Cofre-forte-2026'), /alterado/);
  await assert.rejects(P.decrypt(JSON.stringify({ ...t, ext: 'mosheet' }), 'Cofre-forte-2026'), /alterado/);
  await assert.rejects(P.decrypt(JSON.stringify({ ...t, iterations: 1 }), 'Cofre-forte-2026'), /danificado/);
  assert.equal(P.isEncrypted(doc), false);
  // Força mínima da palavra-passe.
  assert.ok(P.weakness('curta'));
  assert.ok(P.weakness('aaaaaaaa'));
  assert.ok(P.weakness('12345678'));
  assert.equal(P.weakness('Cofre-forte-2026'), null);
  console.log('Testes dos documentos protegidos passaram.');
})().catch((e) => { console.error(e); process.exit(1); });
