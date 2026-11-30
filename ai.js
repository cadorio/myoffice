'use strict';

// Motor de consulta documental próprio, treinado sobre a documentação do MyOffice.
// Usa BM25 e regras locais; não carrega pesos pré-treinados nem liga à rede.
const Assistant = require('./src/js/assistant');
const model = require('./src/ai-model.json');

const STOP_WORDS = new Set('a ao aos as com como da das de do dos e em entre esta este foi na nas no nos o os ou para pela pelo por que se sem um uma'.split(' '));
const SYNONYMS = {
  apresentacao: ['diapositivos', 'slides'],
  diapositivo: ['apresentacao', 'slides'],
  folha: ['folhas', 'calculo', 'celulas'],
  celula: ['folha', 'celulas'],
  documento: ['texto', 'ficheiro'],
  gravar: ['guardar', 'exportar'],
  guardar: ['gravar', 'exportar'],
  instalar: ['instalacao', 'instalador'],
  formula: ['formulas', 'soma', 'media', 'procv'],
  importar: ['abrir', 'docx', 'xlsx', 'pptx'],
  exportar: ['guardar', 'pdf', 'docx', 'xlsx', 'pptx'],
  escuro: ['tema', 'aparencia'],
  noite: ['tema', 'aparencia']
};
const terms = (text) => String(text || '').toLocaleLowerCase('pt-PT').normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]{2,}/gu) || [];

function latestQuestion(content) {
  const messages = [...String(content || '').matchAll(/(?:^|\n\n)Utilizador:\s*([\s\S]*?)(?=\n\n(?:Assistente|Utilizador):|$)/g)];
  return (messages.length ? messages[messages.length - 1][1] : content).trim();
}

function search(question) {
  const query = new Set();
  for (const term of terms(question)) {
    if (STOP_WORDS.has(term)) continue;
    query.add(term);
    for (const synonym of SYNONYMS[term] || []) query.add(synonym);
  }
  if (!query.size || !model.averageLength) return [];
  const k1 = 1.2;
  const b = 0.75;
  return model.documents
    .map((document) => {
      let score = 0;
      for (const term of query) {
        const frequency = document.termFrequency[term] || 0;
        if (!frequency) continue;
        const idf = model.idf[term] || 0;
        score += idf * (frequency * (k1 + 1)) / (frequency + k1 * (1 - b + b * document.length / model.averageLength));
      }
      return { ...document, score };
    })
    .filter((document) => document.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

// Resposta curta a partir da documentação: as frases mais relevantes do melhor trecho.
function docAnswer(question) {
  const hits = search(question);
  if (!hits.length || hits[0].score < 2) return null;
  const query = new Set(terms(question).filter((t) => !STOP_WORDS.has(t)));
  const best = hits[0];
  const sentences = best.text.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý"«(])/u).map((x) => x.trim()).filter(Boolean);
  const ranked = sentences
    .map((sentence, index) => ({ sentence, index, score: terms(sentence).filter((t) => query.has(t)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 2)
    .sort((a, b) => a.index - b.index)
    .map((x) => x.sentence);
  const more = hits.slice(1).filter((h) => h.section !== best.section).map((h) => h.section);
  return `${ranked.join(' ')}\n\n(Da secção «${best.section}» da documentação${more.length ? `; veja também «${[...new Set(more)].join('», «')}»` : ''}.)`;
}

function answerFromDocs(input) {
  return Assistant.assist({ ...input, searchDocs: docAnswer });
}

const localAssist = (input) => (input && input.module === 'assistant' && input.task === 'chat' ? answerFromDocs(input) : Assistant.assist(input));

// ---------- IA online (opcional) ----------
// Desligada por omissão. A chave da conta fica encriptada pelo sistema (safeStorage); uma empresa
// pode proibir a IA online com politicas.json ao lado do executável: { "iaOnline": false }.
const fs = require('fs');
const path = require('path');
const { createOnline } = require('./ai-online');

function onlineStore(app, safeStorage) {
  const file = () => path.join(app.getPath('userData'), 'ia-online.json');
  const policyBlocked = () => {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(path.dirname(process.execPath), 'politicas.json'), 'utf8'));
      return p && p.iaOnline === false;
    } catch { return false; }
  };
  const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
  // Só em desenvolvimento (sem cofre do sistema, ex.: Linux sem chaveiro) a chave pode ficar sem encriptação.
  const plainAllowed = () => !app.isPackaged && !safeStorage.isEncryptionAvailable();
  const key = (s) => {
    if (!s.key) return '';
    if (s.key.startsWith('plain:')) return plainAllowed() ? s.key.slice(6) : '';
    try { return safeStorage.decryptString(Buffer.from(s.key, 'base64')); } catch { return ''; }
  };
  return {
    policyBlocked,
    get() { const s = read(); return { enabled: Boolean(s.enabled) && !policyBlocked(), url: s.url || '', hasKey: Boolean(s.key), mode: s.mode === 'pro' ? 'pro' : 'flash', policyBlocked: policyBlocked(), canEncrypt: safeStorage.isEncryptionAvailable() }; },
    set(input) {
      const s = read();
      if (typeof input.url === 'string') {
        const url = input.url.trim().replace(/\/+$/, '');
        if (url && !/^https:\/\/[^\s/]+/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) return { error: 'O endereço tem de começar por https://.' };
        s.url = url;
      }
      if (typeof input.key === 'string' && input.key.trim()) {
        if (safeStorage.isEncryptionAvailable()) s.key = safeStorage.encryptString(input.key.trim()).toString('base64');
        else if (plainAllowed()) s.key = 'plain:' + input.key.trim();
        else return { error: 'Este computador não permite guardar a chave de forma segura.' };
      }
      if (input.forgetKey) delete s.key;
      if (typeof input.enabled === 'boolean') s.enabled = input.enabled;
      if (input.mode === 'pro' || input.mode === 'flash') s.mode = input.mode;
      fs.writeFileSync(file(), JSON.stringify(s));
      return this.get();
    },
    active() { const s = read(); return Boolean(s.enabled && s.url && s.key) && !policyBlocked(); },
    async request(pathname, body) {
      const s = read();
      if (!s.url || !key(s)) throw new Error('Configure o servidor e a chave da conta em Assistente › IA online.');
      const res = await fetch(s.url + pathname, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: 'Bearer ' + key(s), ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(90000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `O servidor de IA respondeu ${res.status}.`);
      return data;
    },
    mode() { return read().mode === 'pro' ? 'pro' : 'flash'; }
  };
}

let store = null;
let online = null;

const { formulaFromSheet, lastQuestion } = require('./ai-online');

async function assistAny(input) {
  if (!store || !store.active() || !input || !['writer', 'sheets', 'assistant'].includes(input.module)) {
    // Sem IA online: com a folha aberta, "total das vendas" dá a fórmula da coluna certa.
    if (input && input.module === 'assistant' && input.task === 'chat' && input.sheet && !Assistant.calculate(lastQuestion(input.content))) {
      const direct = formulaFromSheet(lastQuestion(input.content), String(input.sheet).slice(0, 6000));
      if (direct) return direct;
    }
    return localAssist(input);
  }
  try {
    const res = await online.assist({ ...input, mode: input.mode || store.mode() });
    return res;
  } catch (err) {
    const local = localAssist(input);
    return { ...local, source: 'local', note: `IA online indisponível (${err.message}); respondeu o assistente local.` };
  }
}

const operations = {
  generate: (input) => Assistant.generateDeck(input),
  suggest: (input) => Assistant.suggest(input),
  assist: (input) => assistAny(input)
};

function register(ipcMain, isTrusted, deps = {}) {
  if (deps.app && deps.safeStorage) {
    store = onlineStore(deps.app, deps.safeStorage);
    online = createOnline({ call: (messages, opts) => store.request('/v1/chat', { messages, mode: opts.mode, json: opts.json }), docs: docAnswer });
    ipcMain.handle('ai:online:get', (event) => (isTrusted(event) ? store.get() : null));
    ipcMain.handle('ai:online:set', (event, input) => (isTrusted(event) && input && typeof input === 'object' ? store.set(input) : null));
    ipcMain.handle('ai:online:me', async (event) => {
      if (!isTrusted(event)) return null;
      try { return await store.request('/v1/me'); } catch (err) { return { error: err.message }; }
    });
  }
  for (const [name, operation] of Object.entries(operations)) {
    ipcMain.handle(`ai:${name}`, async (event, input) => {
      if (!isTrusted(event)) return { error: 'Pedido não autorizado.' };
      try {
        return await operation(input || {});
      } catch {
        return { error: 'O Assistente MyOffice não conseguiu analisar este conteúdo.' };
      }
    });
  }
}

module.exports = { register };
