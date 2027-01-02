'use strict';

// MyOffice Correio: ler e enviar correio eletrónico de qualquer conta IMAP/SMTP (Gmail, Outlook,
// iCloud, SAPO, o servidor da empresa…). As ligações são feitas pelo processo principal
// (mailserver.js); esta página só mostra e escreve as mensagens.
// Proteções: HTML das mensagens limpo e isolado (shadow DOM), imagens remotas nunca carregadas
// (evitam o rastreio de leitura), endereço real das ligações sempre visível, sem scripts.
(function () {
  const MO = window.MO;
  const { h } = MO;
  const api = () => window.api && window.api.mail;

  let ctx, root, side, listEl, readEl, searchInput, statusEl, setupEl;
  let conn = null; // { id, email, name, folders }
  let folder = 'INBOX';
  let page = 0;
  let total = 0;
  let items = [];
  let current = null; // mensagem aberta
  let pollTimer = 0;

  async function call(name, ...args) {
    const res = await api()[name](...args);
    if (!res || !res.ok) throw new Error((res && res.error) || 'Erro desconhecido.');
    return res.result;
  }

  const fmtAddr = (a) => (a ? (a.name ? `${a.name} <${a.address}>` : a.address) : '');
  const shortAddr = (a) => (a ? a.name || a.address : '(sem remetente)');
  function fmtDate(iso, long) {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    if (long) return d.toLocaleString('pt-PT', { dateStyle: 'full', timeStyle: 'short' });
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
    return d.toLocaleDateString('pt-PT');
  }
  const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

  // ---------- Contas ----------

  async function renderSetup(message) {
    conn = null;
    clearInterval(pollTimer);
    root.hidden = true;
    setupEl.hidden = false;
    if (!api()) {
      setupEl.replaceChildren(h('div', { class: 'mail-setup-card' }, h('h2', null, 'Correio'), h('p', null, 'O Correio liga-se ao seu servidor de correio e só funciona na aplicação instalada (Windows, macOS e Linux). Na versão web, por segurança, a página não abre ligações de rede.')));
      return;
    }
    let saved = [];
    try { saved = await call('saved'); } catch (e) { message = e.message; }
    const accounts = saved.map((a) => h('div', { class: 'mail-account' },
      h('span', { class: 'mail-avatar' }, (a.name || a.email)[0].toUpperCase()),
      h('div', { class: 'mail-account-text' }, h('strong', null, a.name), h('small', null, a.email)),
      h('button', { type: 'button', class: 'btn primary', onclick: () => connectSaved(a) }, 'Abrir'),
      h('button', { type: 'button', class: 'btn', title: 'Esquecer esta conta neste computador', onclick: async () => { if (window.confirm(`Esquecer a conta ${a.email} neste computador?`)) { await call('forget', a.id).catch(() => {}); renderSetup(); } } }, 'Esquecer')));
    setupEl.replaceChildren(h('div', { class: 'mail-setup-card' },
      h('h2', null, 'Correio'),
      message ? h('p', { class: 'db-error' }, message) : null,
      accounts.length ? h('div', { class: 'mail-accounts' }, accounts) : h('p', null, 'Ligue a sua conta de correio. Funciona com Gmail, Outlook, iCloud, Yahoo, SAPO e qualquer servidor IMAP/SMTP.'),
      h('button', { type: 'button', class: 'btn' + (accounts.length ? '' : ' primary'), onclick: accountDialog }, '+ Adicionar conta'),
      h('p', { class: 'mail-hint' }, 'A ligação é sempre cifrada (TLS) e a palavra-passe fica guardada no cofre do sistema. No Gmail, no Outlook e no iCloud use uma «palavra-passe de aplicação», criada nas definições de segurança da conta.')));
  }

  async function connectSaved(a) {
    let password = null;
    if (!a.hasPassword) {
      const res = await MO.dialog({ title: a.email, fields: [{ name: 'pw', label: 'Palavra-passe', type: 'password' }], okLabel: 'Entrar' });
      if (!res) return;
      password = res.pw;
    }
    status('A ligar…');
    try { opened(await call('connect', a.id, null, password)); } catch (e) { renderSetup(e.message); }
  }

  function accountDialog() {
    const f = {
      name: h('input', { type: 'text', placeholder: 'O seu nome (aparece nas mensagens)', maxlength: 80 }),
      email: h('input', { type: 'email', placeholder: 'nome@exemplo.pt', required: true, maxlength: 254 }),
      pw: h('input', { type: 'password', placeholder: 'Palavra-passe (ou palavra-passe de aplicação)', required: true }),
      remember: h('input', { type: 'checkbox', checked: true }),
      imapHost: h('input', { type: 'text', placeholder: 'imap.exemplo.pt' }),
      imapPort: h('input', { type: 'number', value: 993, min: 1, max: 65535 }),
      smtpHost: h('input', { type: 'text', placeholder: 'smtp.exemplo.pt' }),
      smtpPort: h('input', { type: 'number', value: 465, min: 1, max: 65535 }),
      imapSec: h('select', { 'aria-label': 'Segurança IMAP' }, h('option', { value: 'ssl' }, 'SSL/TLS'), h('option', { value: 'starttls' }, 'STARTTLS')),
      smtpSec: h('select', { 'aria-label': 'Segurança SMTP' }, h('option', { value: 'ssl' }, 'SSL/TLS'), h('option', { value: 'starttls' }, 'STARTTLS')),
      trust: h('input', { type: 'checkbox' })
    };
    // A porta sugere a segurança: 993/465 SSL, 143/587 STARTTLS.
    f.imapPort.addEventListener('change', () => { f.imapSec.value = Number(f.imapPort.value) === 993 ? 'ssl' : Number(f.imapPort.value) === 143 ? 'starttls' : f.imapSec.value; });
    f.smtpPort.addEventListener('change', () => { f.smtpSec.value = Number(f.smtpPort.value) === 465 ? 'ssl' : Number(f.smtpPort.value) === 587 ? 'starttls' : f.smtpSec.value; });
    const adv = h('details', { class: 'mail-adv' }, h('summary', null, 'Servidores (só se o fornecedor não for reconhecido)'),
      h('label', null, h('span', null, 'IMAP (receber)'), h('div', { class: 'mail-host' }, f.imapHost, f.imapPort, f.imapSec)),
      h('label', null, h('span', null, 'SMTP (enviar)'), h('div', { class: 'mail-host' }, f.smtpHost, f.smtpPort, f.smtpSec)),
      h('label', { class: 'cal-check' }, f.trust, ' Confiar no certificado do servidor (servidores internos)'));
    const err = h('p', { class: 'db-error', hidden: true });
    const dlg = h('dialog', { class: 'mo-dialog mail-dialog' });
    const form = h('form', { method: 'dialog' }, h('h2', null, 'Adicionar conta de correio'),
      h('label', null, h('span', null, 'Nome'), f.name), h('label', null, h('span', null, 'Endereço'), f.email), h('label', null, h('span', null, 'Palavra-passe'), f.pw),
      h('label', { class: 'cal-check' }, f.remember, ' Lembrar a palavra-passe neste computador'), adv, err,
      h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'), h('button', { type: 'submit', class: 'btn primary' }, 'Ligar')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      const cfg = { name: f.name.value, email: f.email.value, imap: f.imapHost.value ? { host: f.imapHost.value, port: Number(f.imapPort.value), security: f.imapSec.value } : null, smtp: f.smtpHost.value ? { host: f.smtpHost.value, port: Number(f.smtpPort.value), security: f.smtpSec.value } : null, trustCert: f.trust.checked };
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = 'A ligar…';
      try {
        const opened_ = await call('connect', null, cfg, f.pw.value);
        await call('save', cfg, f.pw.value, f.remember.checked).catch((x) => MO.toast(x.message));
        dlg.close();
        opened(opened_);
      } catch (x) {
        err.textContent = x.message;
        err.hidden = false;
      } finally { btn.disabled = false; btn.textContent = 'Ligar'; }
    });
    dlg.append(form);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    f.email.focus();
  }

  function opened(c) {
    conn = c;
    folder = (c.folders.find((x) => x.special === 'inbox') || c.folders[0] || { path: 'INBOX' }).path;
    setupEl.hidden = true;
    root.hidden = false;
    current = null;
    renderSide();
    renderRead();
    load(0);
    clearInterval(pollTimer);
    // Correio novo: verifica a cada 2 minutos enquanto o programa está aberto.
    pollTimer = setInterval(() => { if (conn && page === 0 && !searchInput.value && !document.hidden) load(0, true); }, 120000);
    ctx.refreshTitle && ctx.refreshTitle();
  }

  // ---------- Pastas e lista ----------

  const FOLDER_ICON = { inbox: 'mail', sent: 'send', drafts: 'fileNew', trash: 'trash', junk: 'filter', archive: 'folder', flagged: 'star', all: 'folder' };
  function renderSide() {
    side.replaceChildren(
      h('button', { type: 'button', class: 'btn primary mail-compose', onclick: () => compose() }, MO.icon('send'), ' Escrever'),
      h('nav', { class: 'mail-folders', 'aria-label': 'Pastas' }, conn.folders.map((f) => h('button', { type: 'button', class: 'mail-folder' + (f.path === folder ? ' on' : ''), onclick: () => { folder = f.path; current = null; searchInput.value = ''; renderSide(); renderRead(); load(0); } }, MO.icon(FOLDER_ICON[f.special] || 'folder'), h('span', null, f.name)))),
      h('div', { class: 'mail-me' }, h('span', { class: 'mail-avatar' }, (conn.name || conn.email)[0].toUpperCase()), h('div', null, h('strong', null, conn.name), h('small', null, conn.email)),
        h('button', { type: 'button', class: 'inspector-toggle', title: 'Mudar de conta', onclick: async () => { await call('disconnect', conn.id).catch(() => {}); renderSetup(); } }, MO.icon('user'))));
  }

  async function load(p, quiet) {
    if (!conn) return;
    page = p;
    if (!quiet) { listEl.replaceChildren(h('p', { class: 'mail-empty' }, 'A carregar…')); }
    try {
      const res = await call('list', conn.id, folder, page, searchInput.value.trim());
      total = res.total;
      items = res.items;
      renderList();
    } catch (e) {
      if (!quiet) listEl.replaceChildren(h('p', { class: 'db-error' }, e.message));
    }
  }

  function renderList() {
    const pages = Math.max(1, Math.ceil(total / 50));
    if (!items.length) listEl.replaceChildren(h('p', { class: 'mail-empty' }, searchInput.value ? 'Nenhuma mensagem encontrada.' : 'Esta pasta está vazia.'));
    else listEl.replaceChildren(...[...items.map((m) => {
      const row = h('button', { type: 'button', class: 'mail-row' + (m.seen ? '' : ' unread') + (current && current.uid === m.uid ? ' on' : ''), 'data-uid': m.uid },
        h('span', { class: 'mail-row-from' }, shortAddr(m.from)),
        h('span', { class: 'mail-row-date' }, fmtDate(m.date)),
        h('span', { class: 'mail-row-subject' }, m.flagged ? h('span', { class: 'mail-star', title: 'Com estrela' }, '★ ') : null, m.attachments ? h('span', { class: 'mail-clip', title: 'Tem anexos' }, '📎 ') : null, m.subject || '(sem assunto)'));
      row.addEventListener('click', () => open(m));
      return row;
    }), total > 50 ? h('div', { class: 'mail-pager' },
      h('button', { type: 'button', class: 'btn', disabled: page === 0, onclick: () => load(page - 1) }, '‹ Mais recentes'),
      h('span', null, `${page + 1} / ${pages}`),
      h('button', { type: 'button', class: 'btn', disabled: page + 1 >= pages, onclick: () => load(page + 1) }, 'Mais antigas ›')) : null].filter(Boolean));
    const unread = items.filter((m) => !m.seen).length;
    status(`${total} mensage${total === 1 ? 'm' : 'ns'}${unread ? ` · ${unread} por ler nesta página` : ''}`);
  }

  // ---------- Ler ----------

  async function open(m) {
    readEl.replaceChildren(h('p', { class: 'mail-empty' }, 'A abrir…'));
    try {
      current = await call('read', conn.id, folder, m.uid);
      current.flagged = m.flagged;
      m.seen = true;
      renderList();
      renderRead();
    } catch (e) { readEl.replaceChildren(h('p', { class: 'db-error' }, e.message)); }
  }

  function bodyNode(msg) {
    const host = h('div', { class: 'mail-body' });
    const shadow = host.attachShadow({ mode: 'open' });
    let html = msg.html;
    let blocked = 0;
    if (html) {
      blocked = (html.match(/<img[^>]+src\s*=\s*["']?\s*https?:/gi) || []).length;
      html = MO.sanitizeHTML(html);
    } else {
      html = '<pre class="plain">' + MO.escapeHTML(msg.text || '') + '</pre>';
    }
    shadow.innerHTML = `<style>:host{all:initial;display:block;font:14px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1c2130}
      .wrap{padding:4px 2px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}a{color:#1f5fbf}
      pre.plain{white-space:pre-wrap;font:inherit;margin:0}blockquote{margin:8px 0;padding-left:12px;border-left:3px solid #ccd}</style><div class="wrap">${html}</div>`;
    // Ligações: nunca abrem sozinhas. Mostra o endereço verdadeiro e oferece copiá-lo.
    shadow.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      if (/^mailto:/i.test(href)) { compose({ to: decodeURIComponent(href.slice(7).split('?')[0]) }); return; }
      let host_ = href;
      try { host_ = new URL(href).host; } catch { /* endereço relativo */ }
      const shown = a.textContent.trim();
      const mismatch = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}/i.test(shown) && !shown.toLowerCase().includes(host_.toLowerCase());
      if (navigator.clipboard) navigator.clipboard.writeText(href).catch(() => {});
      MO.toast((mismatch ? '⚠ Atenção: o texto da ligação não corresponde ao destino. ' : '') + `Ligação copiada: ${href.slice(0, 200)} — cole-a no navegador se confiar no remetente.`);
    });
    shadow.querySelectorAll('a[href]').forEach((a) => a.setAttribute('title', a.getAttribute('href')));
    return { host, blocked };
  }

  function renderRead() {
    root.classList.toggle('reading', Boolean(current));
    if (!current) {
      readEl.replaceChildren(h('div', { class: 'mail-read-empty' }, MO.icon('mail'), h('p', null, 'Escolha uma mensagem para a ler.')));
      return;
    }
    const m = current;
    const { host, blocked } = bodyNode(m);
    const B = (icon, label, title, fn) => h('button', { type: 'button', class: 'tool mail-action', title, onclick: fn }, MO.icon(icon), h('span', null, label));
    const atts = m.attachments.filter((a) => !a.inline);
    readEl.replaceChildren(
      h('div', { class: 'mail-actions' },
        h('button', { type: 'button', class: 'tool mail-action mail-back', title: 'Voltar à lista', onclick: () => { current = null; renderList(); renderRead(); } }, MO.icon('arrowLeftSmall'), h('span', null, 'Voltar')),
        B('reply', 'Responder', 'Responder ao remetente', () => reply(false)),
        B('replyAll', 'Responder a todos', 'Responder a todos os destinatários', () => reply(true)),
        B('forward', 'Reencaminhar', 'Reencaminhar a mensagem', forward),
        h('span', { style: 'flex:1' }),
        B('star', m.flagged ? 'Tirar estrela' : 'Estrela', 'Marcar com estrela', () => setFlags({ flagged: !m.flagged })),
        B('mail', 'Não lida', 'Marcar como não lida', () => setFlags({ seen: false })),
        B('trash', 'Eliminar', 'Mover para o lixo', removeCurrent)),
      h('h2', { class: 'mail-subject' }, m.subject || '(sem assunto)'),
      h('div', { class: 'mail-meta' },
        h('span', { class: 'mail-avatar' }, shortAddr(m.from)[0].toUpperCase()),
        h('div', null,
          h('div', null, h('strong', null, m.from ? m.from.name || m.from.address : '(sem remetente)'), m.from && m.from.name ? h('span', { class: 'mail-addr' }, ` <${m.from.address}>`) : null),
          h('div', { class: 'mail-to' }, 'Para: ', m.to.map(fmtAddr).join(', ') || '—', m.cc.length ? ' · Cc: ' + m.cc.map(fmtAddr).join(', ') : '')),
        h('span', { class: 'mail-date' }, fmtDate(m.date, true))),
      blocked ? h('div', { class: 'mail-notice' }, `🛡 ${blocked} imagem(ns) externa(s) bloqueada(s): evitam que o remetente saiba quando e onde abriu a mensagem.`) : null,
      atts.length ? h('div', { class: 'mail-atts' }, atts.map((a) => h('button', { type: 'button', class: 'mail-att', title: 'Guardar o anexo', onclick: () => saveAtt(a) }, MO.icon('attach'), h('span', null, a.filename), h('small', null, size(a.size))))) : null,
      host);
  }

  async function saveAtt(a) {
    try {
      const res = await call('saveAttachment', conn.id, folder, current.uid, a.index);
      if (res) MO.toast(`Anexo guardado: ${res.name}`);
    } catch (e) { MO.toast(e.message); }
  }

  async function setFlags(flags) {
    try {
      await call('flag', conn.id, folder, current.uid, flags);
      const it = items.find((x) => x.uid === current.uid);
      if (it) Object.assign(it, flags);
      if ('flagged' in flags) current.flagged = flags.flagged;
      if (flags.seen === false) current = null;
      renderList();
      renderRead();
    } catch (e) { MO.toast(e.message); }
  }

  async function removeCurrent() {
    try {
      await call('remove', conn.id, folder, current.uid);
      items = items.filter((x) => x.uid !== current.uid);
      total = Math.max(0, total - 1);
      current = null;
      renderList();
      renderRead();
      MO.toast('Mensagem movida para o lixo.');
    } catch (e) { MO.toast(e.message); }
  }

  // ---------- Escrever ----------

  const quote = (m) => `\n\n${m.date ? fmtDate(m.date, true) : ''}, ${fmtAddr(m.from)} escreveu:\n` + String(m.text || '').split('\n').slice(0, 400).map((l) => '> ' + l).join('\n');

  function reply(all) {
    const m = current;
    const me = conn.email.toLowerCase();
    const to = (m.replyTo.length ? m.replyTo : m.from ? [m.from] : []).map(fmtAddr);
    const cc = all ? [...m.to, ...m.cc].filter((a) => a.address.toLowerCase() !== me && !to.some((t) => t.includes(a.address))).map(fmtAddr) : [];
    compose({ to: to.join(', '), cc: cc.join(', '), subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject, text: quote(m), inReplyTo: m.messageId, references: m.references });
  }

  function forward() {
    const m = current;
    compose({ subject: /^(fw|fwd|enc):/i.test(m.subject) ? m.subject : 'Enc: ' + m.subject, text: `\n\n---------- Mensagem reencaminhada ----------\nDe: ${fmtAddr(m.from)}\nData: ${fmtDate(m.date, true)}\nAssunto: ${m.subject}\nPara: ${m.to.map(fmtAddr).join(', ')}\n\n${m.text || ''}` });
  }

  function compose(pre = {}) {
    if (!conn) return MO.toast('Ligue primeiro uma conta de correio.');
    const f = {
      to: h('input', { type: 'text', value: pre.to || '', placeholder: 'Para (separe vários com vírgulas)' }),
      cc: h('input', { type: 'text', value: pre.cc || '', placeholder: 'Cc' }),
      bcc: h('input', { type: 'text', value: '', placeholder: 'Bcc (ninguém vê estes destinatários)' }),
      subject: h('input', { type: 'text', value: pre.subject || '', placeholder: 'Assunto', maxlength: 500 }),
      body: h('textarea', { rows: 14, placeholder: 'Escreva a mensagem…' })
    };
    f.body.value = pre.text || '';
    let attachments = [];
    const attList = h('div', { class: 'mail-atts' });
    const showAtts = () => attList.replaceChildren(...attachments.map((a) => h('span', { class: 'mail-att' }, MO.icon('attach'), h('span', null, a.name), h('small', null, size(a.size)),
      h('button', { type: 'button', class: 'mail-att-x', title: 'Retirar', onclick: () => { attachments = attachments.filter((x) => x !== a); showAtts(); } }, '×'))));
    const dlg = h('dialog', { class: 'mo-dialog mail-compose-dialog' });
    const sendBtn = h('button', { type: 'submit', class: 'btn primary' }, MO.icon('send'), ' Enviar');
    const form = h('form', { method: 'dialog' },
      h('h2', null, pre.subject ? pre.subject : 'Nova mensagem'),
      h('div', { class: 'mail-from' }, 'De: ', fmtAddr({ name: conn.name, address: conn.email })),
      f.to, f.cc, f.bcc, f.subject, f.body, attList,
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn', onclick: async () => { try { attachments.push(...await call('pickAttachments')); showAtts(); } catch (e) { MO.toast(e.message); } } }, MO.icon('attach'), ' Anexar'),
        h('span', { style: 'flex:1' }),
        h('button', { type: 'button', class: 'btn', onclick: () => { if (!f.body.value.trim() || window.confirm('Descartar esta mensagem?')) dlg.close(); } }, 'Descartar'),
        sendBtn));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!f.subject.value.trim() && !window.confirm('Enviar sem assunto?')) return;
      sendBtn.disabled = true;
      sendBtn.lastChild.textContent = ' A enviar…';
      try {
        const text = f.body.value;
        const html = '<div style="font-family:Arial,sans-serif;font-size:14px">' + MO.escapeHTML(text).replace(/\n/g, '<br>') + '</div>';
        await call('send', conn.id, { to: f.to.value, cc: f.cc.value, bcc: f.bcc.value, subject: f.subject.value, text, html, attachments: attachments.map((a) => a.token), inReplyTo: pre.inReplyTo, references: pre.references });
        dlg.close();
        MO.toast('Mensagem enviada.');
        const sent = conn.folders.find((x) => x.special === 'sent');
        if (sent && sent.path === folder) load(0, true);
      } catch (x) {
        MO.toast(x.message);
      } finally { sendBtn.disabled = false; sendBtn.lastChild.textContent = ' Enviar'; }
    });
    dlg.append(form);
    dlg.addEventListener('cancel', (e) => { if (f.body.value.trim() && !window.confirm('Descartar esta mensagem?')) e.preventDefault(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    (pre.to ? f.body : f.to).focus();
    if (pre.text && pre.to) f.body.setSelectionRange(0, 0);
  }

  function status(t) { if (statusEl) statusEl.textContent = t; }

  function buildRibbon() {
    const B = MO.bigButton;
    const need = (fn) => () => (current ? fn() : MO.toast('Abra primeiro uma mensagem.'));
    return MO.ribbon([
      {
        label: 'Base',
        groups: [
          { label: 'Novo', rows: [[B('send', 'Nova mensagem', 'Escrever uma mensagem (Ctrl+N)', () => compose()), B('refresh', 'Atualizar', 'Procurar correio novo', () => load(page))]] },
          { label: 'Responder', rows: [[B('reply', 'Responder', 'Responder ao remetente', need(() => reply(false))), B('replyAll', 'Responder a todos', 'Responder a todos', need(() => reply(true))), B('forward', 'Reencaminhar', 'Reencaminhar', need(forward))]] },
          { label: 'Organizar', rows: [[B('star', 'Estrela', 'Marcar com estrela', need(() => setFlags({ flagged: !current.flagged }))), B('trash', 'Eliminar', 'Mover para o lixo', need(removeCurrent))]] }
        ]
      },
      {
        label: 'Conta',
        groups: [
          { label: 'Contas', rows: [[B('user', 'Mudar de conta', 'Ver as contas guardadas', async () => { if (conn) await call('disconnect', conn.id).catch(() => {}); renderSetup(); }), B('key', 'Adicionar conta', 'Ligar outra conta de correio', accountDialog)]] }
        ]
      }
    ], () => ctx.file());
  }

  MO.modules.mail = {
    id: 'mail', label: 'Correio', ext: 'eml', filterName: 'Correio', defaultName: 'Correio', noDocument: true, noDrafts: true,
    docTitle: () => (conn ? conn.email : 'Correio'),
    onNew: () => compose(),

    init(container, context) {
      ctx = context;
      searchInput = h('input', { type: 'search', class: 'mail-search', placeholder: 'Procurar no correio', 'aria-label': 'Procurar no correio' });
      let t = 0;
      searchInput.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load(0), 400); });
      side = h('aside', { class: 'mail-side' });
      listEl = h('div', { class: 'mail-list', role: 'list' });
      readEl = h('article', { class: 'mail-read' });
      root = h('div', { class: 'mail-layout' }, side, h('section', { class: 'mail-list-col' }, searchInput, listEl), readEl);
      setupEl = h('div', { class: 'mail-setup' });
      statusEl = h('span', { class: 'status-text' });
      container.append(buildRibbon(), h('div', { class: 'mail-body-wrap' }, setupEl, root), h('div', { class: 'statusbar' }, statusEl));
      renderSetup();
    },

    newDoc() { /* sem documento */ },
    serialize() { throw new Error('O Correio não tem documento para guardar.'); },
    load() { throw new Error('O Correio não abre ficheiros.'); },
    exports: [],
    print() {
      if (!current) return null;
      const node = h('div', { class: 'mail-print' }, h('h1', null, current.subject || '(sem assunto)'), h('p', null, `De: ${fmtAddr(current.from)} · ${fmtDate(current.date, true)}`), h('p', null, 'Para: ' + current.to.map(fmtAddr).join(', ')), h('pre', { style: 'white-space:pre-wrap;font:inherit' }, current.text || ''));
      return { node, page: 'A4 portrait', margin: '15mm' };
    },
    _debug: { opened, state: () => ({ conn, folder, items, current, total }) },
    show() {}
  };
})();
