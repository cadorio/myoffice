'use strict';

// Testes do servidor de IA (créditos, limites) e da camada de precisão (validação e recurso ao local).
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGateway } = require('../server/gateway');
const { createOnline, toPtPt, checkFormula } = require('../ai-online');

const SHEET = 'Mês | Vendas\nJan | 100\nFev | 250\nMar | 150';

// Fornecedor de IA a fingir: devolve as respostas por ordem.
function scripted(replies) {
  const calls = [];
  const call = async (messages) => {
    calls.push(messages);
    const text = replies[Math.min(calls.length - 1, replies.length - 1)];
    return { text: typeof text === 'string' ? text : JSON.stringify(text), credits: 1, left: 99, provider: 'xiaomi', mode: 'flash' };
  };
  return { call, calls };
}

(async () => {
  // ---------- Camada de precisão ----------

  assert.equal(toPtPt('Salve o arquivo e clique com o mouse.'), 'Guarde o ficheiro e clique com o rato.');
  assert.equal(checkFormula('=SOMA(B2:B4)', SHEET).value, '500');
  assert.match(checkFormula('=SUMX(B2:B4)', SHEET), /#NOME\?/);

  // Contas: o motor local responde, sem gastar créditos.
  {
    const p = scripted([{ answer: 'não devia ser chamado' }]);
    const r = await createOnline({ call: p.call }).assist({ module: 'assistant', task: 'chat', content: 'Utilizador: quanto é 15% de 230' });
    assert.equal(p.calls.length, 0);
    assert.equal(r.source, 'local');
    assert.match(r.answer, /34,5/);
  }

  // Fórmula inválida na 1.ª resposta: a IA recebe o erro e corrige; o resultado é calculado com a folha.
  {
    const p = scripted([{ answer: 'Use isto.', formula: '=SUMX(B2:B4)' }, { answer: 'Soma as vendas.', formula: '=SOMA(B2:B4)' }]);
    const r = await createOnline({ call: p.call }).assist({ module: 'assistant', task: 'chat', content: 'Utilizador: diferença entre o melhor e o pior mês', sheet: SHEET });
    assert.equal(p.calls.length, 2);
    assert.match(p.calls[1][p.calls[1].length - 1].content, /#NOME\?/);
    assert.deepEqual(r.action, { kind: 'formula', label: 'Inserir na célula ativa', value: '=SOMA(B2:B4)' });
    assert.match(r.answer, /Resultado com os dados da folha: 500/);
    assert.equal(r.credits, 2);
  }

  // Duas respostas inválidas: responde o assistente local, com aviso.
  {
    const p = scripted(['isto não é JSON', 'nem isto']);
    const r = await createOnline({ call: p.call }).assist({ module: 'assistant', task: 'chat', content: 'Utilizador: soma de B2 a B10' });
    assert.equal(r.source, 'local');
    assert.match(r.note, /assistente local/);
    assert.match(r.answer, /=SOMA\(B2:B10\)/);
  }

  // A folha aberta segue para a IA com os endereços reais.
  {
    const p = scripted([{ answer: 'ok' }]);
    await createOnline({ call: p.call }).assist({ module: 'assistant', task: 'chat', content: 'Utilizador: variação de janeiro para março', sheet: SHEET });
    assert.match(p.calls[0][1].content, /Linha \| A \| B/);
    assert.match(p.calls[0][1].content, /3 \| Fev \| 250/);
  }

  // Revisão: citações que não existem no documento são descartadas.
  {
    const text = 'O relatorio foi entregue ontem. A equipa trabalhou bem.';
    const p = scripted([{ summary: ['Entrega do relatório.'], issues: [
      { quote: 'O relatorio foi entregue', problem: 'Falta acento.', suggestion: 'O relatório foi entregue' },
      { quote: 'frase inventada pela IA', problem: 'x', suggestion: 'y' }
    ] }]);
    const r = await createOnline({ call: p.call }).assist({ module: 'writer', task: 'review', content: text });
    assert.match(r.answer, /O relatório foi entregue/);
    assert.doesNotMatch(r.answer, /inventada/);
    assert.match(r.answer, /1 sugestão\(ões\) da IA foram descartadas/);
  }

  // Análise: conclusões com números que não estão nos dados são descartadas.
  {
    const p = scripted([{ insights: ['Fevereiro foi o melhor mês, com 250.', 'As vendas vão chegar a 900 no próximo trimestre.'], next: 'Reforçar março.' }]);
    const r = await createOnline({ call: p.call }).assist({ module: 'sheets', task: 'analyse', content: SHEET });
    assert.match(r.answer, /total 500/);
    assert.match(r.answer, /Fevereiro foi o melhor mês, com 250/);
    assert.doesNotMatch(r.answer, /900/);
    assert.match(r.answer, /1 conclusão\(ões\) da IA foram descartadas/);
  }
  // Pedido simples sobre uma coluna: fórmula exata do MyOffice, sem chamar a IA.
  {
    const p = scripted([{ answer: 'não devia ser chamado' }]);
    const r = await createOnline({ call: p.call }).assist({ module: 'assistant', task: 'chat', content: 'Utilizador: qual é o total das vendas?', sheet: SHEET });
    assert.equal(p.calls.length, 0);
    assert.equal(r.action.value, '=SOMA(B2:B4)');
    assert.match(r.answer, /Resultado com os dados da folha: 500/);
  }
  console.log('Testes da precisão da IA online passaram.');

  // ---------- Servidor de créditos ----------

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-gw-'));
  let fail = false;
  const g = createGateway({
    env: { DATA_DIR: dir, ADMIN_TOKEN: 'admin-token-de-teste-123', PROVIDER_PERSONAL: 'mock', PROVIDER_BUSINESS: 'mock', MONTHLY_SPEND_CAP_USD: '5', RATE_LIMIT_RPM: '1000' },
    mockProvider: async ({ messages }) => {
      if (fail) throw Object.assign(new Error('falhou'), { status: 502 });
      return { text: JSON.stringify({ answer: 'olá ' + messages.length }), usage: { input: 3000, cached: 0, output: 200 } };
    }
  });
  const port = await g.listen(0);
  const base = `http://127.0.0.1:${port}`;
  const req = async (p, { token, body } = {}) => {
    const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json() };
  };
  try {
    assert.equal((await req('/admin/accounts', { token: 'errado', body: { plan: 'free' } })).status, 401);
    const acc = (await req('/admin/accounts', { token: 'admin-token-de-teste-123', body: { plan: 'free', name: 'Teste' } })).data;
    assert.match(acc.key, /^mo_/);
    assert.equal((await req('/v1/me', { token: 'mo_chave_que_nao_existe_000000' })).status, 401);
    let me = (await req('/v1/me', { token: acc.key })).data;
    assert.equal(me.left, 50);

    const msg = [{ role: 'user', content: 'olá' }];
    const ok = await req('/v1/chat', { token: acc.key, body: { messages: msg, json: true } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.credits, 1);
    assert.equal(ok.data.left, 49);
    // O modo Pro gasta 3 créditos.
    assert.equal((await req('/v1/chat', { token: acc.key, body: { messages: msg, mode: 'pro' } })).data.left, 46);
    // Falha do fornecedor: os créditos reservados voltam.
    fail = true;
    assert.equal((await req('/v1/chat', { token: acc.key, body: { messages: msg } })).status, 502);
    fail = false;
    assert.equal((await req('/v1/me', { token: acc.key })).data.left, 46);
    // Sem créditos: 402.
    const id = acc.id;
    for (let i = 0; i < 46; i++) await req('/v1/chat', { token: acc.key, body: { messages: msg } });
    const empty = await req('/v1/chat', { token: acc.key, body: { messages: msg } });
    assert.equal(empty.status, 402);
    // Créditos extra pelo administrador.
    assert.equal((await req('/admin/credits', { token: 'admin-token-de-teste-123', body: { id, credits: 10 } })).data.left, 10);
    // Mensagens inválidas são recusadas.
    assert.equal((await req('/v1/chat', { token: acc.key, body: { messages: [{ role: 'hacker', content: 'x' }] } })).status, 400);
    // O servidor não guarda o texto dos pedidos.
    const stored = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8') + fs.readFileSync(path.join(dir, 'usage.json'), 'utf8');
    assert.doesNotMatch(stored, /olá/);
    assert.doesNotMatch(stored, new RegExp(acc.key));

    // De ponta a ponta: camada de precisão → servidor → fornecedor.
    const online = createOnline({ call: async (messages, o) => (await req('/v1/chat', { token: acc.key, body: { messages, mode: o.mode, json: o.json } })).data });
    const r = await online.assist({ module: 'assistant', task: 'chat', content: 'Utilizador: olá, como estás?' });
    assert.equal(r.source, 'online');
    assert.match(r.answer, /^olá/);

    // Teto de gastos do mês.
    const usage = JSON.parse(fs.readFileSync(path.join(dir, 'usage.json'), 'utf8'));
    assert.ok(usage.spendUsd > 0 && usage.requests === 49, `pedidos: ${usage.requests}`);
  } finally {
    await g.close();
  }
  console.log('Testes do servidor de créditos passaram.');
})().catch((e) => { console.error(e); process.exit(1); });
