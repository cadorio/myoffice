'use strict';

// Correio eletrónico (IMAP para receber, SMTP para enviar) para o programa Correio.
// Corre só no processo principal: a página nunca abre ligações de rede nem vê caminhos de ficheiros.
// - Liga só aos servidores que o utilizador indica, sempre com TLS (SSL direto ou STARTTLS obrigatório).
// - A palavra-passe guardada é encriptada pelo sistema operativo (safeStorage).
// - As mensagens são lidas e decompostas aqui (mailparser); a página recebe HTML que ainda é limpo
//   antes de ser mostrado, e as imagens remotas nunca são carregadas (a CSP da página bloqueia-as).
// - Os anexos a enviar são escolhidos num diálogo do sistema: a página só recebe um identificador.
const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const policies = require('./policies');

const PAGE = 50;
const MAX_MESSAGE = 30 * 1024 * 1024;
const MAX_ATTACH_TOTAL = 25 * 1024 * 1024;
const TIMEOUT = 20000;

// Fornecedores conhecidos: o utilizador só escreve o endereço e a palavra-passe.
const PRESETS = {
  'gmail.com': { imap: ['imap.gmail.com', 993], smtp: ['smtp.gmail.com', 465] },
  'googlemail.com': { imap: ['imap.gmail.com', 993], smtp: ['smtp.gmail.com', 465] },
  'outlook.com': { imap: ['outlook.office365.com', 993], smtp: ['smtp.office365.com', 587] },
  'hotmail.com': { imap: ['outlook.office365.com', 993], smtp: ['smtp.office365.com', 587] },
  'live.com': { imap: ['outlook.office365.com', 993], smtp: ['smtp.office365.com', 587] },
  'icloud.com': { imap: ['imap.mail.me.com', 993], smtp: ['smtp.mail.me.com', 587] },
  'me.com': { imap: ['imap.mail.me.com', 993], smtp: ['smtp.mail.me.com', 587] },
  'yahoo.com': { imap: ['imap.mail.yahoo.com', 993], smtp: ['smtp.mail.yahoo.com', 465] },
  'sapo.pt': { imap: ['imap.sapo.pt', 993], smtp: ['smtp.sapo.pt', 465] },
  'gmx.com': { imap: ['imap.gmx.com', 993], smtp: ['mail.gmx.com', 465] },
  'proton.me': { imap: ['127.0.0.1', 1143], smtp: ['127.0.0.1', 1025] }
};

function createManager(app, safeStorage, dialog) {
  const live = new Map(); // id -> { cfg, password, client, lock }
  const picked = new Map(); // token -> { path, name, size } (anexos escolhidos para enviar)
  const lastRead = new Map(); // `${id}|${folder}|${uid}` -> anexos decompostos
  let seq = 1;
  const savedFile = () => path.join(app.getPath('userData'), 'correio.json');

  // ---------- Validação ----------

  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const HOST = /^[A-Za-z0-9.-]{1,253}$|^\[[0-9a-fA-F:]+\]$/;
  const EMAIL = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/;
  function server(raw, fallbackPort) {
    const host = str(raw && raw.host, 253);
    if (!HOST.test(host)) throw new Error('Endereço do servidor inválido.');
    const port = Number(raw && raw.port) || fallbackPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta inválida.');
    // ssl: TLS desde o início (993, 465); starttls: começa simples e passa a TLS antes da palavra-passe.
    const security = raw && (raw.security === 'ssl' || raw.security === 'starttls') ? raw.security : port === 993 || port === 465 ? 'ssl' : 'starttls';
    return { host, port, security };
  }
  function cleanConfig(c) {
    if (!c || typeof c !== 'object') throw new Error('Conta inválida.');
    const email = str(c.email, 254).toLowerCase();
    if (!EMAIL.test(email)) throw new Error('Endereço de correio inválido.');
    const preset = PRESETS[email.split('@')[1]];
    const imap = server(c.imap && c.imap.host ? c.imap : preset && { host: preset.imap[0], port: preset.imap[1] }, 993);
    const smtp = server(c.smtp && c.smtp.host ? c.smtp : preset && { host: preset.smtp[0], port: preset.smtp[1] }, 465);
    return { email, name: str(c.name, 80) || email, user: str(c.user, 254) || email, imap, smtp, trustCert: c.trustCert === true };
  }
  function allowed() {
    if (!policies.allows('correio')) throw new Error('O correio eletrónico foi desativado pela política da empresa.');
  }

  // ---------- Contas guardadas ----------

  async function readSaved() {
    try {
      const list = JSON.parse(await fs.readFile(savedFile(), 'utf8'));
      return Array.isArray(list) ? list.filter((a) => a && typeof a.id === 'string') : [];
    } catch { return []; }
  }
  async function writeSaved(list) {
    const tmp = savedFile() + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
    await fs.rename(tmp, savedFile());
  }
  async function saved() {
    return (await readSaved()).map(({ secret, ...a }) => ({ ...a, hasPassword: Boolean(secret) }));
  }
  async function save(raw, password, remember) {
    allowed();
    const cfg = cleanConfig(raw);
    const list = await readSaved();
    const old = list.find((a) => a.email === cfg.email);
    let secret = old && old.secret;
    if (remember && password) {
      if (!policies.allows('guardarPalavrasPasse')) throw new Error('A política da empresa não permite guardar palavras-passe.');
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Este sistema não permite guardar palavras-passe de forma segura.');
      secret = safeStorage.encryptString(String(password)).toString('base64');
    } else if (!remember) secret = undefined;
    const id = old ? old.id : 'm' + crypto.randomBytes(6).toString('hex');
    await writeSaved([...list.filter((a) => a.id !== id), { id, ...cfg, ...(secret ? { secret } : {}) }]);
    return { id };
  }
  async function forget(id) {
    await disconnect(id);
    await writeSaved((await readSaved()).filter((a) => a.id !== id));
    return true;
  }

  // ---------- Ligação ----------

  function tls(cfg) {
    return { rejectUnauthorized: !cfg.trustCert, minVersion: 'TLSv1.2' };
  }
  async function openImap(cfg, password) {
    const { ImapFlow } = require('imapflow');
    const client = new ImapFlow({
      host: cfg.imap.host,
      port: cfg.imap.port,
      secure: cfg.imap.security === 'ssl',
      doSTARTTLS: cfg.imap.security === 'ssl' ? undefined : true, // sem TLS não há ligação
      auth: { user: cfg.user, pass: password },
      tls: tls(cfg),
      logger: false,
      connectionTimeout: TIMEOUT,
      greetingTimeout: TIMEOUT,
      socketTimeout: 5 * 60 * 1000,
      disableAutoIdle: true
    });
    client.on('error', () => {});
    await client.connect();
    return client;
  }

  // Liga a uma conta guardada (savedId) ou a uma conta nova (cfg + palavra-passe).
  async function connect(savedId, raw, password) {
    allowed();
    let cfg;
    let pass = password;
    if (savedId) {
      const entry = (await readSaved()).find((a) => a.id === savedId);
      if (!entry) throw new Error('A conta já não existe.');
      cfg = cleanConfig(entry);
      if (!pass && entry.secret) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Não foi possível ler a palavra-passe guardada.');
        pass = safeStorage.decryptString(Buffer.from(entry.secret, 'base64'));
      }
    } else cfg = cleanConfig(raw);
    if (typeof pass !== 'string' || !pass) throw new Error('Escreva a palavra-passe.');
    const client = await openImap(cfg, pass);
    const id = 'c' + seq++;
    live.set(id, { cfg, savedId: savedId || null, password: pass, client, busy: Promise.resolve() });
    return { id, email: cfg.email, name: cfg.name, folders: await folders(id) };
  }

  function get(id) {
    const conn = live.get(id);
    if (!conn) throw new Error('A ligação foi fechada. Volte a ligar à conta.');
    return conn;
  }

  // Um pedido de cada vez por ligação; se a ligação caiu, volta a ligar uma vez.
  function run(id, fn) {
    const conn = get(id);
    const next = conn.busy.then(async () => {
      if (!conn.client.usable) conn.client = await openImap(conn.cfg, conn.password);
      return fn(conn.client, conn);
    });
    conn.busy = next.catch(() => {});
    return next;
  }

  const SPECIAL = { '\\Inbox': 'inbox', '\\Sent': 'sent', '\\Drafts': 'drafts', '\\Trash': 'trash', '\\Junk': 'junk', '\\Archive': 'archive', '\\Flagged': 'flagged', '\\All': 'all' };
  const NAMES = { inbox: 'Caixa de entrada', sent: 'Enviados', drafts: 'Rascunhos', trash: 'Lixo', junk: 'Spam', archive: 'Arquivo', flagged: 'Com estrela', all: 'Todo o correio' };
  async function folders(id) {
    return run(id, async (client) => {
      const list = await client.list();
      return list
        .filter((m) => !(m.flags && m.flags.has('\\Noselect')))
        .map((m) => {
          const special = m.path.toUpperCase() === 'INBOX' ? 'inbox' : SPECIAL[m.specialUse] || null;
          return { path: m.path, name: special ? NAMES[special] : m.name, special };
        })
        .sort((a, b) => (a.special === 'inbox' ? -1 : b.special === 'inbox' ? 1 : 0));
    });
  }

  const addr = (list) => (list || []).slice(0, 50).map((a) => ({ name: String(a.name || '').slice(0, 200), address: String(a.address || '').slice(0, 254) }));
  const folderArg = (f) => { if (typeof f !== 'string' || !f || f.length > 500) throw new Error('Pasta inválida.'); return f; };
  const uidArg = (u) => { const n = Number(u); if (!Number.isInteger(n) || n < 1) throw new Error('Mensagem inválida.'); return n; };

  // Mensagens mais recentes primeiro, em páginas de 50. search: procura no servidor (assunto, remetente, texto).
  async function list(id, rawFolder, page = 0, search = '') {
    const folder = folderArg(rawFolder);
    const p = Math.max(0, Math.min(10000, Number(page) || 0));
    return run(id, async (client) => {
      const lock = await client.getMailboxLock(folder, { readOnly: true });
      try {
        const total = client.mailbox.exists || 0;
        let range;
        let uids = null;
        const q = str(search, 200);
        if (q) {
          uids = (await client.search({ or: [{ subject: q }, { from: q }, { body: q }] }, { uid: true })) || [];
          uids = uids.sort((a, b) => b - a).slice(p * PAGE, p * PAGE + PAGE);
          if (!uids.length) return { total: 0, items: [] };
          range = uids.join(',');
        } else {
          if (!total) return { total: 0, items: [] };
          const end = total - p * PAGE;
          if (end < 1) return { total, items: [] };
          range = `${Math.max(1, end - PAGE + 1)}:${end}`;
        }
        const items = [];
        for await (const m of client.fetch(range, { uid: true, flags: true, envelope: true, size: true, bodyStructure: true }, uids ? { uid: true } : undefined)) {
          const e = m.envelope || {};
          items.push({
            uid: m.uid,
            from: addr(e.from)[0] || null,
            to: addr(e.to),
            subject: String(e.subject || '').slice(0, 500),
            date: e.date ? new Date(e.date).toISOString() : null,
            seen: m.flags ? m.flags.has('\\Seen') : false,
            flagged: m.flags ? m.flags.has('\\Flagged') : false,
            size: m.size || 0,
            attachments: hasAttachment(m.bodyStructure)
          });
        }
        items.sort((a, b) => b.uid - a.uid);
        return { total: uids ? items.length : total, items };
      } finally { lock.release(); }
    });
  }
  function hasAttachment(node) {
    if (!node) return false;
    if (node.disposition === 'attachment') return true;
    return Array.isArray(node.childNodes) && node.childNodes.some(hasAttachment);
  }

  // Lê uma mensagem: cabeçalhos, HTML (com as imagens embutidas como data:), texto e anexos.
  async function read(id, rawFolder, rawUid) {
    const folder = folderArg(rawFolder);
    const uid = uidArg(rawUid);
    const source = await run(id, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        const msg = await client.fetchOne(String(uid), { source: true, size: true }, { uid: true });
        if (!msg || !msg.source) throw new Error('A mensagem já não existe.');
        if (msg.source.length > MAX_MESSAGE) throw new Error('A mensagem é demasiado grande para ser mostrada.');
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }).catch(() => {});
        return msg.source;
      } finally { lock.release(); }
    });
    const { simpleParser } = require('mailparser');
    const parsed = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: false, maxHtmlLengthToParse: 2 * 1024 * 1024 });
    const atts = (parsed.attachments || []).slice(0, 100);
    let html = typeof parsed.html === 'string' ? parsed.html : '';
    // Imagens embutidas (cid:) passam a data: URIs; nada é pedido à rede.
    for (const a of atts) {
      if (a.contentId && a.content && a.content.length < 3 * 1024 * 1024 && /^image\/(png|jpe?g|gif|webp)$/i.test(a.contentType)) {
        const cid = a.contentId.replace(/^<|>$/g, '');
        html = html.split('cid:' + cid).join(`data:${a.contentType};base64,${a.content.toString('base64')}`);
      }
    }
    lastRead.set(`${id}|${folder}|${uid}`, atts);
    if (lastRead.size > 20) lastRead.delete(lastRead.keys().next().value);
    return {
      uid,
      from: addr(parsed.from && parsed.from.value)[0] || null,
      to: addr(parsed.to && parsed.to.value),
      cc: addr(parsed.cc && parsed.cc.value),
      replyTo: addr(parsed.replyTo && parsed.replyTo.value),
      subject: String(parsed.subject || '').slice(0, 1000),
      date: parsed.date ? parsed.date.toISOString() : null,
      messageId: String(parsed.messageId || '').slice(0, 500),
      references: [].concat(parsed.references || []).slice(-20).map((r) => String(r).slice(0, 500)),
      html: html.slice(0, 4 * 1024 * 1024),
      text: String(parsed.text || '').slice(0, 2 * 1024 * 1024),
      attachments: atts.map((a, i) => ({ index: i, filename: safeName(a.filename || `anexo-${i + 1}`), contentType: String(a.contentType || ''), size: a.size || (a.content ? a.content.length : 0), inline: Boolean(a.contentId && a.related) }))
    };
  }
  const safeName = (n) => String(n).replace(/[\\/:*?"<>|\0-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 180) || 'anexo';

  // Guarda um anexo da última mensagem lida, num diálogo do sistema.
  async function saveAttachment(id, rawFolder, rawUid, index, win) {
    const atts = lastRead.get(`${id}|${folderArg(rawFolder)}|${uidArg(rawUid)}`);
    const a = atts && atts[Number(index)];
    if (!a || !a.content) throw new Error('O anexo já não está disponível. Abra a mensagem outra vez.');
    const res = await dialog.showSaveDialog(win, { title: 'Guardar anexo', defaultPath: path.join(app.getPath('downloads'), safeName(a.filename || 'anexo')) });
    if (res.canceled || !res.filePath) return null;
    await fs.writeFile(res.filePath, a.content);
    return { name: path.basename(res.filePath) };
  }

  async function flag(id, rawFolder, rawUid, flags) {
    const folder = folderArg(rawFolder);
    const uid = String(uidArg(rawUid));
    return run(id, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        for (const [key, name] of [['seen', '\\Seen'], ['flagged', '\\Flagged']]) {
          if (flags && typeof flags[key] === 'boolean') await (flags[key] ? client.messageFlagsAdd(uid, [name], { uid: true }) : client.messageFlagsRemove(uid, [name], { uid: true }));
        }
        return true;
      } finally { lock.release(); }
    });
  }

  // Elimina: move para o Lixo; se já estiver no Lixo (ou não houver), apaga de vez.
  async function remove(id, rawFolder, rawUid) {
    const folder = folderArg(rawFolder);
    const uid = String(uidArg(rawUid));
    const trash = ((await folders(id)).find((f) => f.special === 'trash') || {}).path;
    return run(id, async (client) => {
      const lock = await client.getMailboxLock(folder);
      try {
        if (trash && trash !== folder) await client.messageMove(uid, trash, { uid: true });
        else await client.messageDelete(uid, { uid: true });
        return true;
      } finally { lock.release(); }
    });
  }

  // ---------- Enviar ----------

  async function pickAttachments(win) {
    const res = await dialog.showOpenDialog(win, { title: 'Anexar ficheiros', properties: ['openFile', 'multiSelections'] });
    if (res.canceled) return [];
    const out = [];
    for (const p of res.filePaths.slice(0, 20)) {
      const st = await fs.stat(p).catch(() => null);
      if (!st || !st.isFile()) continue;
      const token = 'a' + crypto.randomBytes(8).toString('hex');
      picked.set(token, { path: p, name: path.basename(p), size: st.size });
      out.push({ token, name: path.basename(p), size: st.size });
    }
    return out;
  }

  function recipients(v) {
    const list = (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean);
    if (list.length > 100) throw new Error('Demasiados destinatários.');
    for (const r of list) {
      const m = /<([^>]+)>\s*$/.exec(r);
      if (!EMAIL.test(m ? m[1] : r)) throw new Error(`Endereço inválido: ${r.slice(0, 80)}`);
      if (/[\r\n]/.test(r)) throw new Error('Endereço inválido.');
    }
    return list;
  }

  async function send(id, msg) {
    allowed();
    const conn = get(id);
    const to = recipients(msg && msg.to);
    const cc = recipients(msg && msg.cc);
    const bcc = recipients(msg && msg.bcc);
    if (!to.length && !cc.length && !bcc.length) throw new Error('Indique pelo menos um destinatário.');
    const subject = str(msg.subject, 500).replace(/[\r\n]+/g, ' ');
    const attachments = [];
    let total = 0;
    for (const t of (Array.isArray(msg.attachments) ? msg.attachments : []).slice(0, 20)) {
      const a = picked.get(t);
      if (!a) throw new Error('Um anexo já não está disponível. Volte a anexá-lo.');
      total += a.size;
      if (total > MAX_ATTACH_TOTAL) throw new Error('Os anexos ultrapassam 25 MB.');
      attachments.push({ filename: a.name, path: a.path });
    }
    const headers = {};
    const ref = (v) => (typeof v === 'string' && /^<[^<>\s]{1,400}>$/.test(v) ? v : null);
    const inReplyTo = ref(msg.inReplyTo);
    const references = (Array.isArray(msg.references) ? msg.references : []).map(ref).filter(Boolean).slice(-20);
    const mail = {
      from: { name: conn.cfg.name, address: conn.cfg.email },
      to, cc, bcc, subject,
      text: String(msg.text || '').slice(0, 2 * 1024 * 1024),
      html: typeof msg.html === 'string' && msg.html ? msg.html.slice(0, 4 * 1024 * 1024) : undefined,
      attachments,
      headers,
      ...(inReplyTo ? { inReplyTo, references: [...references, inReplyTo].join(' ') } : {})
    };
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport({
      host: conn.cfg.smtp.host,
      port: conn.cfg.smtp.port,
      secure: conn.cfg.smtp.security === 'ssl',
      requireTLS: conn.cfg.smtp.security !== 'ssl', // STARTTLS obrigatório
      auth: { user: conn.cfg.user, pass: conn.password },
      tls: tls(conn.cfg),
      connectionTimeout: TIMEOUT,
      greetingTimeout: TIMEOUT,
      socketTimeout: 60000
    });
    try {
      const info = await transport.sendMail(mail);
      // Guarda uma cópia em Enviados (o Gmail e o Outlook já o fazem sozinhos).
      if (!/gmail\.com$|office365\.com$|outlook\.com$/i.test(conn.cfg.smtp.host)) {
        const sent = ((await folders(id)).find((f) => f.special === 'sent') || {}).path;
        if (sent) {
          const MailComposer = require('nodemailer/lib/mail-composer');
          const raw = await new MailComposer({ ...mail, messageId: info.messageId, bcc: undefined }).compile().build();
          await run(id, (client) => client.append(sent, raw, ['\\Seen'])).catch(() => {});
        }
      }
      for (const t of msg.attachments || []) picked.delete(t);
      return { ok: true };
    } finally { transport.close(); }
  }

  async function disconnect(id) {
    for (const [cid, conn] of live) {
      if (cid === id || (id && conn.savedId === id)) {
        live.delete(cid);
        await conn.client.logout().catch(() => {});
      }
    }
    return true;
  }

  function friendly(e) {
    const msg = String((e && (e.responseText || e.message)) || e || 'Erro desconhecido');
    if (e && e.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|535|authentication failed/i.test(msg)) return 'Endereço ou palavra-passe incorretos. No Gmail, no Outlook e no iCloud use uma «palavra-passe de aplicação», criada nas definições de segurança da conta.';
    if (/ECONNREFUSED/i.test(msg)) return 'O servidor recusou a ligação. Confirme o endereço e a porta.';
    if (/ENOTFOUND|getaddrinfo/i.test(msg)) return 'Não foi possível encontrar o servidor. Confirme o endereço e a ligação à Internet.';
    if (/ETIMEDOUT|timeout/i.test(msg)) return 'O servidor não respondeu a tempo.';
    if (/self.signed|certificate/i.test(msg)) return 'O certificado do servidor não é de confiança.';
    if (/STARTTLS|TLS/i.test(msg)) return 'O servidor não aceita ligações seguras (TLS). Por segurança, o MyOffice não envia a palavra-passe sem TLS.';
    return msg.slice(0, 400);
  }

  const wrap = (fn) => async (...args) => {
    try { return { ok: true, result: await fn(...args) }; } catch (e) { return { ok: false, error: friendly(e) }; }
  };

  function register(ipcMain, isTrusted, winOf) {
    const ops = { saved, save, forget, connect, folders, list, read, flag, remove, send, disconnect, presets: async () => PRESETS };
    for (const [name, fn] of Object.entries(ops)) {
      const runOp = wrap(fn);
      ipcMain.handle('mail:' + name, (event, ...args) => (isTrusted(event) ? runOp(...args) : { ok: false, error: 'Pedido não autorizado.' }));
    }
    // Estes precisam da janela para o diálogo do sistema.
    const saveAtt = wrap(saveAttachment);
    const pick = wrap(pickAttachments);
    ipcMain.handle('mail:saveAttachment', (event, id, folder, uid, index) => (isTrusted(event) ? saveAtt(id, folder, uid, index, winOf(event)) : { ok: false, error: 'Pedido não autorizado.' }));
    ipcMain.handle('mail:pickAttachments', (event) => (isTrusted(event) ? pick(winOf(event)) : { ok: false, error: 'Pedido não autorizado.' }));
  }

  async function closeAll() {
    await Promise.all([...live.keys()].map(disconnect));
  }

  return { register, closeAll, _test: { cleanConfig, recipients, friendly } };
}

module.exports = { createManager, PRESETS };
