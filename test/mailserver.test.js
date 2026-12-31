'use strict';

// Correio (mailserver.js): validação das contas e dos destinatários, TLS obrigatório e políticas,
// sem precisar de um servidor real.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-correio-'));
const realExec = process.execPath;
process.execPath = path.join(dir, 'MyOffice');
const { createManager } = require('../mailserver.js');
const policies = require('../policies.js');

(async () => {
  const handlers = {};
  const m = createManager({ getPath: () => dir }, { isEncryptionAvailable: () => false }, {});
  m.register({ handle: (n, f) => (handlers[n] = f) }, (e) => e.trusted === true, () => null);
  const call = (n, ...a) => handlers['mail:' + n]({ trusted: true }, ...a);
  const { cleanConfig, recipients } = m._test;

  // Só a janela do Correio pode usar as ligações.
  assert.equal((await handlers['mail:saved']({ trusted: false })).ok, false);
  // Fornecedores conhecidos: servidores e segurança preenchidos sozinhos.
  assert.deepEqual(cleanConfig({ email: 'Ana@Gmail.com' }).imap, { host: 'imap.gmail.com', port: 993, security: 'ssl' });
  assert.deepEqual(cleanConfig({ email: 'rui@outlook.com' }).smtp, { host: 'smtp.office365.com', port: 587, security: 'starttls' });
  // Servidor próprio: a porta 143 usa STARTTLS (nunca texto simples).
  assert.equal(cleanConfig({ email: 'a@empresa.pt', imap: { host: 'mail.empresa.pt', port: 143 }, smtp: { host: 'mail.empresa.pt', port: 25 } }).imap.security, 'starttls');
  assert.throws(() => cleanConfig({ email: 'não é endereço' }), /Endereço de correio/);
  assert.throws(() => cleanConfig({ email: 'a@b.pt', imap: { host: 'x; rm -rf /', port: 993 } }), /servidor inválido/);
  assert.throws(() => cleanConfig({ email: 'a@b.pt', imap: { host: 'x.pt', port: 70000 } }), /Porta/);
  // Destinatários: vários formatos aceites; quebras de linha (injeção de cabeçalhos) recusadas.
  assert.deepEqual(recipients('Ana <ana@ex.pt>; b@ex.com,c@ex.org'), ['Ana <ana@ex.pt>', 'b@ex.com', 'c@ex.org']);
  assert.throws(() => recipients('a@ex.pt\r\nBcc: espiao@ex.pt'));
  assert.throws(() => recipients('sem-arroba'));
  // Sem cofre seguro, a palavra-passe não é guardada.
  assert.match((await call('save', { email: 'a@gmail.com' }, 'segredo', true)).error, /não permite guardar/);
  // Sem ligação aberta, as operações falham com clareza.
  assert.match((await call('list', 'c99', 'INBOX', 0)).error, /ligação foi fechada/);
  // Servidor que não está a correr: mensagem compreensível.
  const refused = await call('connect', null, { email: 'a@exemplo.pt', imap: { host: '127.0.0.1', port: 1, security: 'ssl' }, smtp: { host: '127.0.0.1', port: 2 } }, 'x');
  assert.equal(refused.ok, false);
  assert.match(refused.error, /recusou|não respondeu/);
  // Política da empresa: correio desligado.
  fs.writeFileSync(path.join(dir, 'politicas.json'), JSON.stringify({ correio: false }));
  policies._reset();
  assert.match((await call('connect', null, { email: 'a@gmail.com' }, 'x')).error, /política da empresa/);
  await m.closeAll();
  process.execPath = realExec;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('Testes do correio passaram.');
})().catch((e) => { console.error(e); process.exit(1); });
