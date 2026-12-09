/* Corretor ortográfico: sublinha palavras desconhecidas e sugere correções (clique com o botão direito). */
(function () {
  'use strict';
  const MO = (window.MO = window.MO || {});
  const svc = () => MO.Spell._api || (window.api && window.api.spell);
  const LANGS = [
    ['pt-PT', 'Português (Portugal)'], ['pt-BR', 'Português (Brasil)'], ['en', 'English'],
    ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano']
  ];
  const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’-]*[\p{L}\p{M}]|[\p{L}]/gu;
  const EDITABLE = '[contenteditable="true"]:not([spellcheck="false"]), [contenteditable=""]:not([spellcheck="false"])';
  const cache = new Map(); // idioma -> Map(palavra -> certa?)
  const ignored = new Set();
  let ranges = [];
  let timer = 0;
  let running = false;
  let again = false;

  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* só nesta sessão */ } return null; };
  function lang() {
    const v = store('mo-spell-lang');
    if (LANGS.some(([id]) => id === v)) return v;
    const nav = (navigator.language || 'pt-PT').toLowerCase();
    if (nav === 'pt-br') return 'pt-BR';
    const short = nav.slice(0, 2);
    return LANGS.some(([id]) => id === short) ? short : 'pt-PT';
  }
  const enabled = () => store('mo-spell') !== '0';
  const supported = () => Boolean(svc() && window.CSS && CSS.highlights && window.Highlight);

  // Palavras que não se verificam: números, siglas em maiúsculas, endereços.
  const skip = (w) => w.length < 2 || /\d/.test(w) || (w.length <= 6 && w === w.toUpperCase() && w !== w.toLowerCase());

  function hosts() {
    return [...document.querySelectorAll(EDITABLE)].filter((el) => {
      if (el.parentElement && el.parentElement.closest('[contenteditable="true"], [contenteditable=""]')) return false;
      return el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null;
    });
  }

  function collect() {
    const found = [];
    for (const host of hosts()) {
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement && n.parentElement.closest('[spellcheck="false"], code, pre, .formula, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
      });
      let node;
      while ((node = walker.nextNode())) {
        const text = node.data;
        if (!text.trim()) continue;
        WORD.lastIndex = 0;
        let m;
        while ((m = WORD.exec(text))) {
          // Não verificar palavras de endereços (www.x.pt, a@b.pt).
          const before = text[m.index - 1];
          const after = text[m.index + m[0].length];
          if (before === '@' || before === '.' && /\w/.test(text[m.index - 2] || '') || after === '@') continue;
          found.push({ node, start: m.index, end: m.index + m[0].length, word: m[0] });
        }
      }
    }
    return found;
  }

  function paint(bad) {
    ranges = [];
    for (const f of bad) {
      const r = new Range();
      r.setStart(f.node, f.start);
      r.setEnd(f.node, f.end);
      r.word = f.word;
      ranges.push(r);
    }
    if (supported()) CSS.highlights.set('mo-spell', new Highlight(...ranges));
  }

  async function run() {
    if (!supported()) return;
    if (!enabled()) { CSS.highlights.delete('mo-spell'); ranges = []; return; }
    if (running) { again = true; return; }
    running = true;
    try {
      const l = lang();
      if (!cache.has(l)) cache.set(l, new Map());
      const known = cache.get(l);
      const words = collect();
      const todo = [...new Set(words.map((f) => f.word).filter((w) => !skip(w) && !known.has(w)))];
      for (let i = 0; i < todo.length; i += 2000) {
        const part = todo.slice(i, i + 2000);
        const wrong = new Set(await svc().check(l, part));
        for (const w of part) known.set(w, !wrong.has(w));
      }
      if (l !== lang()) return;
      paint(words.filter((f) => !skip(f.word) && !ignored.has(f.word) && known.get(f.word) === false && f.node.isConnected));
    } catch {
      /* dicionário indisponível: fica sem sublinhados */
    } finally {
      running = false;
      if (again) { again = false; schedule(); }
    }
  }

  function schedule(delay = 450) {
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  function rangeAt(x, y) {
    const pos = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : null;
    const node = pos ? pos.offsetNode : (document.caretRangeFromPoint && document.caretRangeFromPoint(x, y) || {}).startContainer;
    const offset = pos ? pos.offset : (document.caretRangeFromPoint && document.caretRangeFromPoint(x, y) || {}).startOffset;
    if (!node) return null;
    return ranges.find((r) => r.startContainer === node && offset >= r.startOffset && offset <= r.endOffset) || null;
  }

  function replace(r, text) {
    const host = r.startContainer.parentElement && r.startContainer.parentElement.closest('[contenteditable]');
    if (host) host.focus();
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    // execCommand mantém o desfazer (Ctrl+Z) e avisa o programa de que o documento mudou.
    if (!document.execCommand('insertText', false, text)) {
      r.deleteContents();
      r.insertNode(document.createTextNode(text));
      if (host) host.dispatchEvent(new Event('input', { bubbles: true }));
    }
    schedule(50);
  }

  function setLang(id, quiet) {
    store('mo-spell-lang', id);
    if (!quiet) MO.toast && MO.toast('Corretor: ' + LANGS.find(([l]) => l === id)[1] + '.');
    schedule(0);
  }

  function setEnabled(on) {
    store('mo-spell', on ? '1' : '0');
    MO.toast && MO.toast(on ? 'Corretor ortográfico ligado.' : 'Corretor ortográfico desligado.');
    schedule(0);
  }

  function closeMenu() {
    const old = document.querySelector('.spell-menu');
    if (old) old.remove();
  }

  async function openMenu(x, y, r) {
    closeMenu();
    const h = MO.h;
    const menu = h('div', { class: 'place-menu spell-menu', role: 'menu' });
    const item = (label, fn, cls) => {
      const b = h('button', { type: 'button', role: 'menuitem', class: 'place-item' + (cls ? ' ' + cls : '') }, label);
      b.addEventListener('click', () => { closeMenu(); fn(); });
      menu.append(b);
      return b;
    };
    if (r) {
      menu.append(h('div', { class: 'place-menu-title' }, '«' + r.word + '»'));
      let sug = [];
      try { sug = await svc().suggest(lang(), r.word); } catch { sug = []; }
      if (!sug.length) menu.append(h('div', { class: 'spell-none' }, 'Sem sugestões'));
      for (const s of sug) item(s, () => replace(r, s), 'spell-sug');
      menu.append(h('hr'));
      item('Adicionar ao dicionário', async () => {
        await svc().add(r.word);
        for (const m of cache.values()) m.set(r.word, true);
        schedule(0);
      });
      item('Ignorar', () => { ignored.add(r.word); schedule(0); });
      menu.append(h('hr'));
    }
    menu.append(h('div', { class: 'place-menu-title' }, 'Idioma do corretor'));
    const cur = lang();
    for (const [id, name] of LANGS) {
      const b = item(name, () => setLang(id), id === cur ? 'on' : '');
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(id === cur));
    }
    menu.append(h('hr'));
    item(enabled() ? 'Desligar o corretor' : 'Ligar o corretor', () => setEnabled(!enabled()));
    document.body.append(menu);
    menu.style.top = Math.max(8, Math.min(window.innerHeight - menu.offsetHeight - 8, y)) + 'px';
    menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, x)) + 'px';
    const close = (ev) => { if (!menu.contains(ev.target)) done(); };
    const esc = (ev) => { if (ev.key === 'Escape') done(); };
    function done() { menu.remove(); document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', esc, true); }
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', esc, true);
    const first = menu.querySelector('.spell-sug, .on');
    if (first) first.focus();
  }

  function init() {
    if (!window.CSS || !CSS.highlights) return;
    document.addEventListener('input', () => schedule(), true);
    document.addEventListener('focusin', (e) => { if (e.target.isContentEditable) schedule(100); }, true);
    new MutationObserver((list) => {
      if (list.some((m) => !(m.target.closest && m.target.closest('.spell-menu')))) schedule(800);
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'contenteditable'] });
    document.addEventListener('contextmenu', (e) => {
      if (!e.target.isContentEditable || e.target.closest('[spellcheck="false"]')) return;
      const r = enabled() ? rangeAt(e.clientX, e.clientY) : null;
      // Só substitui o menu quando há uma palavra errada; noutros sítios fica o comportamento normal.
      if (!r && !e.altKey) return;
      e.preventDefault();
      openMenu(e.clientX, e.clientY, r);
    });
    window.addEventListener('storage', (e) => { if (e.key === 'mo-spell' || e.key === 'mo-spell-lang') schedule(0); });
    schedule(300);
  }

  MO.Spell = { _api: null, LANGS, lang, setLang, enabled, setEnabled, openMenu: (x, y) => openMenu(x, y, null), refresh: () => schedule(0), _run: run, _ranges: () => ranges };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
