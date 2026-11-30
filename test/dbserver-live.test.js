'use strict';

// Testes contra servidores reais (opcionais): criar, alterar e eliminar tabelas, estrutura e valores.
// Corre só se as variáveis estiverem definidas, por exemplo:
//   MO_TEST_MYSQL=mo:segredo1@127.0.0.1:3306/loja MO_TEST_PG=mo:segredo1@127.0.0.1:5432/loja node test/dbserver-live.test.js
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createManager } = require('../dbserver');

const targets = [['mysql', process.env.MO_TEST_MYSQL], ['postgres', process.env.MO_TEST_PG]].filter(([, v]) => v);
if (!targets.length) { console.log('Testes com servidores reais ignorados (defina MO_TEST_MYSQL e/ou MO_TEST_PG).'); process.exit(0); }

const app = { getPath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'mo-live-')) };
const safeStorage = { isEncryptionAvailable: () => false };
const handlers = {};
const mgr = createManager(app, safeStorage);
mgr.register({ handle: (name, fn) => { handlers[name.replace('dbs:', '')] = (...a) => fn({}, ...a); } }, () => true);
const call = async (name, ...args) => { const r = await handlers[name](...args); if (!r.ok) throw new Error(r.error); return r.result; };

(async () => {
  for (const [kind, spec] of targets) {
    const m = /^([^:]+):([^@]+)@([^:/]+):(\d+)\/(.+)$/.exec(spec);
    const { id } = await call('connect', { kind, user: m[1], password: m[2], host: m[3], port: Number(m[4]), database: m[5] });
    const t = { schema: '', name: 'Teste Clientes' };
    await call('dropTable', id, t).catch(() => {});
    // Criar com campos de vários tipos.
    await call('createTable', id, t.name, [{ name: 'Nome', type: 'text', required: true }, { name: 'Cidade', type: 'text' }, { name: 'Saldo', type: 'money' }, { name: 'Ativo', type: 'bool' }, { name: 'Desde', type: 'date' }]);
    let st = await call('structure', id, t);
    assert.deepEqual(st.map((c) => c.name), ['id', 'Nome', 'Cidade', 'Saldo', 'Ativo', 'Desde'], kind);
    assert.ok(st[0].pk && st[0].auto, kind + ': chave automática');
    assert.equal(st.find((c) => c.name === 'Nome').nullable, false, kind + ': obrigatório');
    // Registos e valores diferentes.
    await call('query', id, kind === 'mysql'
      ? "INSERT INTO `Teste Clientes` (Nome, Cidade, Saldo, Ativo, Desde) VALUES ('Ana','Lisboa',120.5,1,'2026-01-10'),('Rui','Porto',80,0,'2025-06-01'),('Eva','Lisboa',300,1,'2026-03-02')"
      : 'INSERT INTO "Teste Clientes" ("Nome", "Cidade", "Saldo", "Ativo", "Desde") VALUES (\'Ana\',\'Lisboa\',120.5,true,\'2026-01-10\'),(\'Rui\',\'Porto\',80,false,\'2025-06-01\'),(\'Eva\',\'Lisboa\',300,true,\'2026-03-02\')');
    assert.deepEqual((await call('distinct', id, t, 'Cidade')).sort(), ['Lisboa', 'Porto']);
    // Alterar: acrescentar, mudar o nome (os dados ficam), mudar o tipo, eliminar.
    await call('alterTable', id, t, { action: 'add', name: 'Telefone', type: 'text' });
    await call('alterTable', id, t, { action: 'rename', name: 'Cidade', to: 'Localidade' });
    st = await call('alterTable', id, t, { action: 'type', name: 'Saldo', type: 'number' });
    assert.ok(st.some((c) => c.name === 'Localidade') && !st.some((c) => c.name === 'Cidade'), kind + ': mudar o nome');
    assert.equal(st.find((c) => c.name === 'Nome').nullable, false, kind + ': continua obrigatório depois de outras alterações');
    const rows = await call('rows', id, t, { orderBy: 'id' });
    assert.equal(rows.rows[0][rows.columns.indexOf('Localidade')], 'Lisboa', kind + ': os dados ficam ao mudar o nome');
    st = await call('alterTable', id, t, { action: 'drop', name: 'Telefone' });
    assert.ok(!st.some((c) => c.name === 'Telefone'));
    // Proteções.
    await assert.rejects(call('alterTable', id, t, { action: 'drop', name: 'id' }), /chave primária/);
    await assert.rejects(call('alterTable', id, t, { action: 'add', name: 'x; DROP TABLE y', type: 'text' }), /inválido/);
    await assert.rejects(call('alterTable', id, t, { action: 'add', name: 'Novo', type: 'VARCHAR(10); DROP' }), /Tipo de campo inválido/);
    await assert.rejects(call('createTable', id, 'Dupla', [{ name: 'A', type: 'text' }, { name: 'a', type: 'text' }]), /mesmo nome/);
    await call('dropTable', id, t);
    assert.ok(!(await call('tables', id)).some((x) => x.name === t.name));
    await call('disconnect', id);
    console.log(`Testes reais em ${kind} passaram.`);
  }
  await mgr.closeAll();
})().catch((e) => { console.error(e); process.exit(1); });
