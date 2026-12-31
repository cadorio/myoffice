'use strict';

// Políticas da empresa (policies.js): politicas.json ao lado do executável.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-politicas-'));
const realExec = process.execPath;
process.execPath = path.join(dir, 'MyOffice.exe');
const P = require('../policies.js');

(async () => {
  // Sem ficheiro: nada restringido.
  assert.equal(P.edition(), null);
  assert.ok(P.allowsProgram('image') && P.allows('iaOnline'));

  // Edição Empresa com programas escolhidos e regras.
  fs.writeFileSync(path.join(dir, 'politicas.json'), JSON.stringify({ edicao: 'empresa', programas: ['writer', 'sheets', 'inexistente'], iaOnline: false, servidoresBaseDados: false, guardarPalavrasPasse: 'talvez' }));
  P._reset();
  assert.equal(P.edition(), 'empresa');
  assert.ok(P.allowsProgram('writer'));
  assert.ok(!P.allowsProgram('image'));
  assert.deepEqual(P.read().programas, ['writer', 'sheets']);
  assert.equal(P.allows('iaOnline'), false);
  assert.equal(P.allows('guardarPalavrasPasse'), true); // só "false" proíbe

  // As ligações a servidores respeitam a política.
  const { createManager } = require('../dbserver.js');
  const handlers = {};
  createManager({ getPath: () => dir }, { isEncryptionAvailable: () => true }).register({ handle: (n, f) => (handlers[n] = f) }, () => true);
  const res = await handlers['dbs:connect']({}, { kind: 'postgres', host: '127.0.0.1', port: 1, user: 'a', password: 'b' });
  assert.match(res.error, /política da empresa/);

  // Ficheiro inválido: ignorado, nada restringido.
  fs.writeFileSync(path.join(dir, 'politicas.json'), '{ isto não é JSON');
  P._reset();
  assert.ok(P.allowsProgram('image') && P.allows('servidoresBaseDados'));

  // O ficheiro distribuído com a edição Empresa é válido.
  const shipped = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build', 'empresa', 'politicas.json'), 'utf8'));
  assert.equal(shipped.edicao, 'empresa');
  assert.ok(!shipped.programas.includes('image') && shipped.programas.includes('db'));

  process.execPath = realExec;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('Testes das políticas da empresa passaram.');
})().catch((e) => { console.error(e); process.exit(1); });
