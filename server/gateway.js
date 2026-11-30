'use strict';

// Servidor de IA do MyOffice: contas, créditos, limites e ligação aos fornecedores de modelos.
// Sem dependências externas. Não guarda o texto dos pedidos, só a contagem de consumo.
//
// Configuração (variáveis de ambiente):
//   PORT                       porta (predefinição 8787)
//   DATA_DIR                   pasta onde ficam accounts.json e usage.json (predefinição ./data)
//   ADMIN_TOKEN                obrigatório para /admin/*
//   XIAOMI_BASE_URL            URL da API compatível com OpenAI (ex.: https://…/v1)
//   XIAOMI_API_KEY             chave da Xiaomi (nunca no código)
//   XIAOMI_MODEL_FLASH / _PRO  nomes dos modelos (predefinição mimo-v2.6-flash / mimo-v2.6-pro)
//   EU_BASE_URL, EU_API_KEY, EU_MODEL_FLASH, EU_MODEL_PRO   fornecedor europeu (plano Empresa)
//   PROVIDER_PERSONAL / PROVIDER_BUSINESS   'xiaomi' | 'eu' | 'mock' (predefinição xiaomi / eu)
//   RATE_LIMIT_RPM             pedidos por minuto ao fornecedor (predefinição 100)
//   MONTHLY_SPEND_CAP_USD      teto de gastos do mês; acima dele recusa pedidos (predefinição 30)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PLANS = {
  free: { label: 'Grátis', credits: 50 },
  personal: { label: 'Pessoal', credits: 1000 },
  business: { label: 'Empresa', credits: 2000 }
};
// Preço por milhão de tokens (USD), para o teto de gastos. Atualizar com a tabela do fornecedor.
const PRICES = {
  flash: { input: 0.14, cached: 0.0028, output: 0.28 },
  pro: { input: 0.435, cached: 0.0036, output: 0.87 }
};
const MODE_CREDITS = { flash: 1, pro: 3 };
const TOKENS_PER_CREDIT = 4000; // pedidos grandes gastam mais créditos
const MAX_BODY = 600 * 1024;
const MAX_OUTPUT_TOKENS = 2000;

function createGateway(options = {}) {
  const env = { ...process.env, ...options.env };
  const dataDir = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
  fs.mkdirSync(dataDir, { recursive: true });
  const accountsFile = path.join(dataDir, 'accounts.json');
  const usageFile = path.join(dataDir, 'usage.json');
  const now = options.now || (() => new Date());
  const month = () => now().toISOString().slice(0, 7);

  const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
  const writeJson = (file, data) => { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data, null, 2)); fs.renameSync(tmp, file); };
  let accounts = readJson(accountsFile, {});
  let usage = readJson(usageFile, { month: month(), spendUsd: 0, requests: 0 });
  const saveAccounts = () => writeJson(accountsFile, accounts);
  const saveUsage = () => writeJson(usageFile, usage);
  const hash = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

  // ---------- Fornecedores (formato compatível com OpenAI) ----------

  function provider(name) {
    if (name === 'mock') return options.mockProvider || mockProvider;
    const prefix = name === 'eu' ? 'EU' : 'XIAOMI';
    const base = env[prefix + '_BASE_URL'];
    const key = env[prefix + '_API_KEY'];
    const models = { flash: env[prefix + '_MODEL_FLASH'] || (name === 'eu' ? '' : 'mimo-v2.6-flash'), pro: env[prefix + '_MODEL_PRO'] || (name === 'eu' ? '' : 'mimo-v2.6-pro') };
    return async ({ mode, messages, json }) => {
      if (!base || !key || !models[mode]) throw Object.assign(new Error('Fornecedor de IA não configurado.'), { status: 503 });
      const res = await fetch(base.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: models[mode], messages, temperature: 0.2, max_tokens: MAX_OUTPUT_TOKENS, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
        signal: AbortSignal.timeout(60000)
      });
      if (!res.ok) throw Object.assign(new Error(`O fornecedor de IA respondeu ${res.status}.`), { status: 502 });
      const data = await res.json();
      const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (typeof text !== 'string') throw Object.assign(new Error('Resposta inválida do fornecedor.'), { status: 502 });
      const u = data.usage || {};
      return { text, usage: { input: u.prompt_tokens || 0, cached: (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0, output: u.completion_tokens || 0 } };
    };
  }

  async function mockProvider({ messages }) {
    const last = messages[messages.length - 1].content;
    return { text: JSON.stringify({ answer: 'Resposta de teste: ' + String(last).slice(0, 60) }), usage: { input: Math.ceil(JSON.stringify(messages).length / 4), cached: 0, output: 20 } };
  }

  // ---------- Fila: respeita o limite de pedidos por minuto ----------

  const rpm = Math.max(1, Number(env.RATE_LIMIT_RPM) || 100);
  const recent = [];
  const queue = [];
  function slot() {
    return new Promise((resolve) => { queue.push(resolve); pump(); });
  }
  function pump() {
    const t = Date.now();
    while (recent.length && t - recent[0] >= 60000) recent.shift();
    while (queue.length && recent.length < rpm) { recent.push(Date.now()); queue.shift()(); }
    if (queue.length) setTimeout(pump, Math.max(50, 60000 - (t - recent[0])));
  }

  // ---------- Contas e créditos ----------

  function refresh(acc) {
    if (acc.period !== month()) { acc.period = month(); acc.used = 0; }
    return acc;
  }
  const left = (acc) => Math.max(0, PLANS[acc.plan].credits + (acc.extra || 0) - acc.used);
  function accountFrom(req) {
    const m = /^Bearer\s+(\S{20,200})$/.exec(req.headers.authorization || '');
    return m ? accounts[hash(m[1])] || null : null;
  }
  const estimateTokens = (messages) => Math.ceil(JSON.stringify(messages).length / 4);
  const creditsFor = (mode, tokens) => MODE_CREDITS[mode] * Math.max(1, Math.ceil(tokens / TOKENS_PER_CREDIT));
  function costUsd(mode, u) {
    const p = PRICES[mode];
    return ((u.input - u.cached) * p.input + u.cached * p.cached + u.output * p.output) / 1e6;
  }

  // ---------- HTTP ----------

  function send(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const parts = [];
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Pedido demasiado grande.'), { status: 413 })); req.destroy(); } else parts.push(c); });
      req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); } });
      req.on('error', reject);
    });
  }
  const isAdmin = (req) => env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 16 && (req.headers.authorization || '') === 'Bearer ' + env.ADMIN_TOKEN;

  function validMessages(list) {
    return Array.isArray(list) && list.length >= 1 && list.length <= 20 &&
      list.every((m) => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.length <= 200000);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/v1/health') return send(res, 200, { ok: true });

      if (url.pathname.startsWith('/admin/')) {
        if (!isAdmin(req)) return send(res, 401, { error: 'Não autorizado.' });
        const body = req.method === 'POST' ? await readBody(req) : {};
        if (req.method === 'POST' && url.pathname === '/admin/accounts') {
          if (!PLANS[body.plan]) return send(res, 400, { error: 'Plano inválido.' });
          const key = 'mo_' + crypto.randomBytes(24).toString('base64url');
          const id = crypto.randomBytes(6).toString('hex');
          accounts[hash(key)] = { id, name: String(body.name || '').slice(0, 80), plan: body.plan, used: 0, extra: 0, period: month(), created: now().toISOString() };
          saveAccounts();
          return send(res, 201, { id, key, plan: body.plan }); // a chave só aparece aqui, uma vez
        }
        if (req.method === 'POST' && url.pathname === '/admin/credits') {
          const acc = Object.values(accounts).find((a) => a.id === body.id);
          const n = Math.round(Number(body.credits));
          if (!acc || !Number.isFinite(n) || n < 1 || n > 1e6) return send(res, 400, { error: 'Conta ou créditos inválidos.' });
          acc.extra = (acc.extra || 0) + n;
          saveAccounts();
          return send(res, 200, { id: acc.id, left: left(refresh(acc)) });
        }
        if (req.method === 'GET' && url.pathname === '/admin/usage') {
          return send(res, 200, { ...usage, accounts: Object.values(accounts).map((a) => ({ id: a.id, name: a.name, plan: a.plan, used: refresh(a).used, left: left(a) })) });
        }
        return send(res, 404, { error: 'Não encontrado.' });
      }

      const acc = accountFrom(req);
      if (!acc) return send(res, 401, { error: 'Chave de conta inválida.' });
      refresh(acc);

      if (req.method === 'GET' && url.pathname === '/v1/me') {
        return send(res, 200, { plan: acc.plan, planLabel: PLANS[acc.plan].label, left: left(acc), monthly: PLANS[acc.plan].credits, provider: acc.plan === 'business' ? 'eu' : 'xiaomi' });
      }

      if (req.method === 'POST' && url.pathname === '/v1/chat') {
        const body = await readBody(req);
        const mode = body.mode === 'pro' ? 'pro' : 'flash';
        if (!validMessages(body.messages)) return send(res, 400, { error: 'Mensagens inválidas.' });
        if (usage.month !== month()) usage = { month: month(), spendUsd: 0, requests: 0 };
        if (usage.spendUsd >= (Number(env.MONTHLY_SPEND_CAP_USD) || 30)) return send(res, 503, { error: 'A IA online atingiu o limite deste mês. Tente mais tarde.' });
        // Reserva os créditos antes de chamar o fornecedor; devolve-os se falhar.
        const reserve = creditsFor(mode, estimateTokens(body.messages));
        if (left(acc) < reserve) return send(res, 402, { error: 'Sem créditos suficientes.', left: left(acc), needed: reserve });
        acc.used += reserve;
        saveAccounts();
        const name = acc.plan === 'business' ? (env.PROVIDER_BUSINESS || 'eu') : (env.PROVIDER_PERSONAL || 'xiaomi');
        try {
          await slot();
          const out = await provider(name)({ mode, messages: body.messages, json: Boolean(body.json) });
          // Acerta os créditos pelo consumo real.
          const real = creditsFor(mode, out.usage.input);
          acc.used += real - reserve;
          usage.spendUsd += costUsd(mode, out.usage);
          usage.requests++;
          saveAccounts();
          saveUsage();
          return send(res, 200, { text: out.text, credits: real, left: left(acc), provider: name, mode });
        } catch (err) {
          acc.used -= reserve;
          saveAccounts();
          return send(res, err.status || 502, { error: err.message || 'Falha na IA online.' });
        }
      }
      return send(res, 404, { error: 'Não encontrado.' });
    } catch (err) {
      return send(res, err.status || 500, { error: err.status ? err.message : 'Erro interno.' });
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  return { server, listen: (port = Number(env.PORT) || 8787, host = '127.0.0.1') => new Promise((r) => server.listen(port, host, () => r(server.address().port))), close: () => new Promise((r) => server.close(r)) };
}

module.exports = { createGateway, PLANS, PRICES };

if (require.main === module) {
  const g = createGateway();
  g.listen(undefined, process.env.HOST || '0.0.0.0').then((port) => console.log(`Servidor de IA do MyOffice na porta ${port}`));
}
