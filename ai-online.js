'use strict';

// IA online do MyOffice, com foco na precisão.
// 1. Os números e as fórmulas são calculados pelo MyOffice; o modelo só os explica.
// 2. O modelo responde sempre em JSON com um formato fixo.
// 3. Cada resposta é validada (fórmulas pelo motor das Folhas, citações contra o texto original,
//    números contra os factos). Se falhar, tenta uma vez com o erro; depois usa o motor local.
// 4. O texto final passa para português de Portugal.
const Assistant = require('./src/js/assistant');
const Formula = require('./src/js/formula');

const SYSTEM = [
  'És o assistente do MyOffice, uma suite de escritório portuguesa (Texto, Folhas, Diapositivos, Desenho, Notas, Projetos, PDF, Bases de dados).',
  'Escreve sempre em português de Portugal (ficheiro, ecrã, utilizador, guardar, rato, telemóvel, equipa), com frases curtas e diretas.',
  'Usa APENAS a informação dada em CONTEXTO e FACTOS. Nunca inventes números, nomes de botões, funções ou factos.',
  'Se a informação não chegar para responder com certeza, diz exatamente o que falta, numa frase.',
  'As fórmulas usam nomes em português e ponto e vírgula entre argumentos (ex.: =SOMA(B2:B10), =SE(A2>=10;"Sim";"Não"), =PROCV(A2;D2:E20;2;FALSO)).',
  'Funções disponíveis nas Folhas: SOMA, MÉDIA, MÍNIMO, MÁXIMO, CONTAR, CONTAR.VAL, CONTAR.VAZIO, CONTAR.SE(S), SOMA.SE(S), MÉDIA.SE, SOMARPRODUTO, SE, SE.ERRO, E, OU, NÃO, PROCV, PROCX, ÍNDICE, CORRESP, ORDEM, ARRED, ARRED.PARA.CIMA, ARRED.PARA.BAIXO, INT, ABS, RAIZQ, POTÊNCIA, RESTO, PRODUTO, MEDIANA, MODA, DESVPAD, VAR, CONCATENAR, NÚM.CARACT, MAIÚSCULAS, MINÚSCULAS, COMPACTAR, ESQUERDA, DIREITA, SEG.TEXTO, SUBSTITUIR, HOJE, AGORA, DATA, ANO, MÊS, DIA, DIA.SEMANA, DATADIF, DIATRABALHOTOTAL, PGTO. Não use outras.',
  'Responde só com um objeto JSON válido, sem texto antes ou depois.'
].join('\n');

// ---------- Português de Portugal ----------

const PT_PT = [
  [/\barquivos?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'ficheiros' : 'ficheiro')],
  [/\bplanilhas?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'folhas de cálculo' : 'folha de cálculo')],
  [/\busuári(o|os|a|as)\b/gi, (m, e) => keepCase(m, 'utilizador' + (e.endsWith('s') ? 'es' : ''))],
  [/\btelas?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'ecrãs' : 'ecrã')],
  [/\bcelular(es)?\b/gi, (m, e) => keepCase(m, e ? 'telemóveis' : 'telemóvel')],
  [/\bsalv(ar|e|o|ou|ando)\b/gi, (m, e) => keepCase(m, { ar: 'guardar', e: 'guarde', o: 'guardo', ou: 'guardou', ando: 'a guardar' }[e.toLowerCase()])],
  [/\bdelet(ar|e|ou)\b/gi, (m, e) => keepCase(m, { ar: 'eliminar', e: 'elimine', ou: 'eliminou' }[e.toLowerCase()])],
  [/\bmouse\b/gi, (m) => keepCase(m, 'rato')],
  [/\bregistros?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'registos' : 'registo')],
  [/\bcontatos?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'contactos' : 'contacto')],
  [/\bde fato\b/gi, (m) => keepCase(m, 'de facto')],
  [/\baplicativos?\b/gi, (m) => keepCase(m, m.toLowerCase().endsWith('s') ? 'aplicações' : 'aplicação')],
  [/\bcadastr(o|os|ar)\b/gi, (m, e) => keepCase(m, { o: 'registo', os: 'registos', ar: 'registar' }[e.toLowerCase()])]
];
function keepCase(original, word) {
  return original[0] === original[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
}
function toPtPt(text) {
  let out = String(text || '');
  for (const [re, fn] of PT_PT) out = out.replace(re, fn);
  return out;
}

// ---------- Utilitários ----------

function parseJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(raw); } catch { /* tenta extrair o primeiro objeto */ }
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* inválido */ } }
  return null;
}

// Converte o texto da folha (linha N = linha N da folha, colunas separadas por |) em células.
function gridCells(table) {
  const cells = {};
  String(table || '').split(/\r?\n/).forEach((line, r) => {
    if (!line.trim()) return;
    line.split(/\s*\|\s*/).forEach((v, c) => { if (v !== '') cells[Formula.addr(r, c)] = { v }; });
  });
  return cells;
}

function gridForPrompt(table) {
  const lines = String(table || '').split(/\r?\n/);
  const width = Math.max(0, ...lines.map((l) => (l ? l.split('|').length : 0)));
  if (!width) return '';
  const head = 'Linha | ' + Array.from({ length: width }, (_v, c) => Formula.colName(c)).join(' | ');
  return [head, ...lines.map((l, r) => (l.trim() ? `${r + 1} | ${l}` : null)).filter(Boolean)].slice(0, 120).join('\n');
}

// Valida uma fórmula: tem de começar por =, ser entendida pelo motor e não dar #NOME? nem erro de sintaxe.
function checkFormula(formula, table) {
  if (typeof formula !== 'string' || !/^=/.test(formula.trim()) || formula.length > 500) return 'A fórmula tem de começar por =.';
  const cells = table ? gridCells(table) : {};
  const target = 'ZZ999';
  cells[target] = { v: formula.trim() };
  let value;
  try {
    value = Formula.compute(cells, 1000, 800).get(target);
  } catch (e) {
    return 'O motor não conseguiu calcular a fórmula.';
  }
  if (value instanceof Formula.FError) {
    if (['#NOME?', '#ERRO!', '#REF!'].includes(value.code)) return `A fórmula dá ${value.code} no MyOffice.`;
    if (table && ['#VALOR!', '#DIV/0!', '#N/D'].includes(value.code)) return `Com os dados desta folha, a fórmula dá ${value.code}.`;
  }
  return { value: value instanceof Formula.FError ? value.code : Formula.format(value) };
}

// Números (com 2 ou mais algarismos) que aparecem num texto, normalizados.
function numbersIn(text) {
  return (String(text).match(/-?\d[\d.\s]*(?:,\d+)?%?/g) || [])
    .map((t) => t.replace(/[\s%]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
    .map(Number)
    .filter((n) => Number.isFinite(n) && Math.abs(n) >= 10);
}
function supported(n, known) {
  return known.some((k) => Math.abs(k - n) <= Math.max(0.01, Math.abs(k) * 0.005));
}

// Fórmula a partir dos cabeçalhos da folha aberta ("total das vendas" → =SOMA(B2:B13)).
// Exata e sem IA: usada pelo assistente local e como atalho antes de gastar créditos.
const plainText = (t) => String(t || '').toLocaleLowerCase('pt-PT').normalize('NFD').replace(/\p{M}/gu, '');
const OPS = [
  [/\b(total|soma|somar|quanto (?:da|deu|foi|e) (?:o|a)? ?total)\b/, 'SOMA', 'soma'],
  [/\b(media|medio)\b/, 'MÉDIA', 'média'],
  [/\b(maximo|maior|mais alto)\b/, 'MÁXIMO', 'maior valor'],
  [/\b(minimo|menor|mais baixo)\b/, 'MÍNIMO', 'menor valor'],
  [/\b(quantos|quantas|contar|numero de)\b/, 'CONTAR.VAL', 'número de valores']
];
function formulaFromSheet(question, table) {
  if (!table) return null;
  const q = plainText(question);
  const op = OPS.find(([re]) => re.test(q));
  if (!op) return null;
  const lines = String(table).split(/\r?\n/);
  const headerRow = lines.findIndex((l) => l.trim());
  if (headerRow < 0) return null;
  const headers = lines[headerRow].split(/\s*\|\s*/);
  // A coluna cujo cabeçalho aparece na pergunta (o nome mais comprido ganha).
  let col = -1;
  headers.forEach((hd, c) => { const k = plainText(hd).trim(); if (k.length >= 3 && q.includes(k) && (col < 0 || k.length > plainText(headers[col]).length)) col = c; });
  if (col < 0) return null;
  let last = headerRow;
  lines.forEach((l, r) => { if (r > headerRow && l.split(/\s*\|\s*/)[col]) last = r; });
  if (last === headerRow) return null;
  const letter = Formula.colName(col);
  const formula = `=${op[1]}(${letter}${headerRow + 2}:${letter}${last + 1})`;
  const ok = checkFormula(formula, table);
  if (typeof ok === 'string') return null;
  const n = Number(String(ok.value).replace(/\s/g, '').replace(',', '.'));
  const shown = Number.isFinite(n) ? n.toLocaleString('pt-PT', { maximumFractionDigits: 2 }) : ok.value;
  return {
    answer: `Fórmula: ${formula}\n\nO que faz: ${op[2]} da coluna «${headers[col]}» (${letter}${headerRow + 2} a ${letter}${last + 1}).\n\nResultado com os dados da folha: ${shown}`,
    action: { kind: 'formula', label: 'Inserir na célula ativa', value: formula }
  };
}

// ---------- Tarefas ----------

function lastQuestion(content) {
  const msgs = [...String(content || '').matchAll(/(?:^|\n\n)Utilizador:\s*([\s\S]*?)(?=\n\n(?:Assistente|Utilizador):|$)/g)];
  return (msgs.length ? msgs[msgs.length - 1][1] : content).trim();
}

function chatPrompt(input, docs) {
  const question = lastQuestion(input.content);
  const ctx = [];
  const guide = Assistant.findGuide(question);
  if (guide) ctx.push(`Guia do MyOffice — ${guide.title}:\n${guide.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  const doc = docs ? docs(question) : null;
  if (doc) ctx.push('Documentação do MyOffice:\n' + doc);
  if (input.sheet) ctx.push('Folha aberta (endereços reais):\n' + gridForPrompt(input.sheet));
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: [
      'CONVERSA:\n' + String(input.content).slice(-4000),
      ctx.length ? 'CONTEXTO:\n' + ctx.join('\n\n') : 'CONTEXTO: (nenhum)',
      'Responde em JSON: {"answer": "texto para o utilizador", "formula": "=… só se pedirem uma fórmula, senão null", "draft": "texto de uma carta/email/documento só se pedirem para escrever, senão null"}.',
      'Se usares um guia do contexto, mantém os nomes dos botões exatamente como estão.'
    ].join('\n\n') }
  ];
}

function reviewPrompt(text, local) {
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: [
      'DOCUMENTO:\n' + text.slice(0, 12000),
      'FACTOS (calculados pelo MyOffice):\n' + local,
      'Revê o documento. Responde em JSON: {"summary": ["até 3 frases que resumem o documento"], "issues": [{"quote": "excerto EXATO copiado do documento", "problem": "o que está mal", "suggestion": "versão corrigida"}]}.',
      'Cada "quote" tem de existir palavra por palavra no DOCUMENTO. No máximo 6 problemas: erros, frases confusas, repetições, tom.'
    ].join('\n\n') }
  ];
}

function analysePrompt(table, facts) {
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: [
      'TABELA:\n' + table.slice(0, 6000),
      'FACTOS (calculados pelo MyOffice, estão certos):\n' + facts,
      'Escreve 3 a 5 conclusões úteis para quem gere este negócio. Usa só números que estejam nos FACTOS ou na TABELA; não calcules números novos.',
      'Responde em JSON: {"insights": ["…"], "next": "uma ação recomendada"}.'
    ].join('\n\n') }
  ];
}

// ---------- Execução ----------

function createOnline({ call, docs }) {
  // call(messages, { mode, json }) → { text, credits, left, provider }
  async function ask(messages, check, mode) {
    let meta = { credits: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await call(messages, { mode, json: true });
      meta = { credits: meta.credits + (res.credits || 0), left: res.left, provider: res.provider, mode: res.mode || mode };
      const data = parseJson(res.text);
      const problem = data ? check(data) : 'A resposta não era JSON válido.';
      if (problem === true) return { data, meta };
      // Segunda tentativa: mostra ao modelo o que falhou.
      messages = [...messages, { role: 'assistant', content: String(res.text).slice(0, 4000) }, { role: 'user', content: `Corrige: ${problem} Responde de novo só com o JSON pedido.` }];
    }
    return { data: null, meta };
  }

  async function chat(input) {
    const question = lastQuestion(input.content);
    // Contas: o motor local é exato e não gasta créditos.
    const calc = Assistant.calculate(question);
    if (calc) return { answer: calc, source: 'local' };
    // Pedido simples sobre uma coluna da folha: a fórmula exata sai do MyOffice, sem gastar créditos.
    const direct = formulaFromSheet(question, input.sheet);
    if (direct) return { ...direct, source: 'local' };
    const messages = chatPrompt(input, docs);
    let formulaInfo = null;
    const { data, meta } = await ask(messages, (d) => {
      if (typeof d.answer !== 'string' || !d.answer.trim()) return 'Falta o campo "answer".';
      if (d.formula) {
        const ok = checkFormula(d.formula, input.sheet);
        if (typeof ok === 'string') return ok + ' Escreve uma fórmula válida do MyOffice.';
        formulaInfo = ok;
      }
      return true;
    }, input.mode);
    if (!data) return { ...Assistant.assist({ module: 'assistant', task: 'chat', content: input.content, searchDocs: docs }), source: 'local', note: 'A IA online não deu uma resposta válida; respondeu o assistente local.', ...meta };
    let answer = toPtPt(data.answer.trim());
    const out = { answer, source: 'online', ...meta };
    if (data.formula) {
      const f = data.formula.trim();
      if (formulaInfo && formulaInfo.value !== undefined && input.sheet) answer += `\n\nResultado com os dados da folha: ${formulaInfo.value}`;
      out.answer = answer.includes(f) ? answer : `Fórmula: ${f}\n\n${answer}`;
      out.action = { kind: 'formula', label: 'Inserir na célula ativa', value: f };
    } else if (data.draft && typeof data.draft === 'string') {
      const draft = toPtPt(data.draft.trim()).slice(0, 20000);
      const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      out.answer = `${answer}\n\n${draft}`;
      out.action = { kind: 'draft', label: 'Inserir no Texto', html: draft.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') };
    }
    return out;
  }

  async function review(text) {
    const local = Assistant.assist({ module: 'writer', task: 'review', content: text });
    const { data, meta } = await ask(reviewPrompt(text, local.answer || ''), (d) => {
      if (!Array.isArray(d.summary) || !Array.isArray(d.issues)) return 'Faltam "summary" ou "issues".';
      return true;
    });
    if (!data) return { ...local, source: 'local', note: 'A IA online não deu uma resposta válida; usei a revisão local.', ...meta };
    // Só ficam os problemas cuja citação existe mesmo no documento.
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const body = norm(text);
    const issues = data.issues.filter((i) => i && i.quote && body.includes(norm(i.quote)) && i.suggestion).slice(0, 6);
    const dropped = data.issues.length - issues.length;
    const parts = [];
    if (data.summary.length) parts.push('Resumo:\n' + data.summary.slice(0, 3).map((s) => '• ' + toPtPt(s)).join('\n'));
    if (issues.length) parts.push('A rever:\n' + issues.map((i) => `• «${norm(i.quote)}»\n  ${toPtPt(i.problem || '')}\n  → ${toPtPt(i.suggestion)}`).join('\n'));
    else parts.push('Não encontrei problemas que precisem de correção.');
    if (dropped > 0) parts.push(`(${dropped} sugestão(ões) da IA foram descartadas porque citavam texto que não está no documento.)`);
    return { answer: parts.join('\n\n'), source: 'online', ...meta };
  }

  async function analyse(table) {
    const local = Assistant.assist({ module: 'sheets', task: 'analyse', content: table });
    if (local.error) return local;
    const known = [...numbersIn(local.answer), ...numbersIn(table)];
    const { data, meta } = await ask(analysePrompt(table, local.answer), (d) => (Array.isArray(d.insights) && d.insights.length ? true : 'Falta "insights".'));
    if (!data) return { ...local, source: 'local', note: 'A IA online não deu uma resposta válida; usei a análise local.', ...meta };
    // Frases com números que não estão nos factos nem na tabela são descartadas.
    const keep = data.insights.filter((s) => typeof s === 'string' && numbersIn(s).every((n) => supported(n, known)));
    const dropped = data.insights.length - keep.length;
    const parts = [local.answer, 'Conclusões:\n' + (keep.length ? keep.map((s) => '• ' + toPtPt(s)).join('\n') : '• (sem conclusões verificáveis)')];
    if (data.next && numbersIn(data.next).every((n) => supported(n, known))) parts.push('Próximo passo: ' + toPtPt(data.next));
    if (dropped > 0) parts.push(`(${dropped} conclusão(ões) da IA foram descartadas por usarem números que não estão nos dados.)`);
    return { answer: parts.join('\n\n'), source: 'online', ...meta };
  }

  async function assist(input) {
    if (input.module === 'writer' && input.task === 'review') return review(input.content);
    if (input.module === 'sheets' && input.task === 'analyse') return analyse(input.content);
    if (input.module === 'assistant' && input.task === 'chat') return chat(input);
    return Assistant.assist(input);
  }

  return { assist };
}

module.exports = { createOnline, toPtPt, checkFormula, parseJson, numbersIn, gridForPrompt, formulaFromSheet, lastQuestion };
