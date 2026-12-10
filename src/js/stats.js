/* MyOffice Estatística: análise de dados ao estilo do SPSS (vista de dados, vista de variáveis,
   análises e visualizador de resultados). Os cálculos estão em statlib.js. */
(function () {
  'use strict';
  const MO = window.MO;
  const h = MO.h;
  const S = MO.Stat;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MAX_ROWS_SHOWN = 1500;
  const MEASURES = { scale: 'Escala', ordinal: 'Ordinal', nominal: 'Nominal' };

  let ctx = null;
  let doc = null;
  let view = 'data';
  let showLabels = false;
  let sel = { r: 0, c: 0 };
  let gridWrap; let varsWrap; let outEl; let statusEl; let tabData; let tabVars; let labelsBtn;
  let undoStack = [];

  // ---------- Modelo ----------
  function blank() { return { vars: [], rows: [], output: [] }; }
  function cleanVar(v, i) {
    const name = String((v && v.name) || 'var' + (i + 1)).slice(0, 64);
    const values = {};
    if (v && v.values && typeof v.values === 'object') for (const [k, l] of Object.entries(v.values).slice(0, 500)) values[String(k).slice(0, 120)] = String(l).slice(0, 120);
    return {
      name,
      label: String((v && v.label) || '').slice(0, 256),
      type: v && v.type === 'str' ? 'str' : 'num',
      decimals: Math.max(0, Math.min(6, Number.isFinite(v && v.decimals) ? v.decimals : 2)),
      measure: v && MEASURES[v.measure] ? v.measure : (v && v.type === 'str' ? 'nominal' : 'scale'),
      values,
      missing: Array.isArray(v && v.missing) ? v.missing.slice(0, 10).filter((x) => typeof x === 'number' || typeof x === 'string') : []
    };
  }
  function cleanDoc(d) {
    const vars = (Array.isArray(d.vars) ? d.vars : []).slice(0, 2000).map(cleanVar);
    const rows = (Array.isArray(d.rows) ? d.rows : []).slice(0, 200000).map((r) => vars.map((v, i) => {
      const x = Array.isArray(r) ? r[i] : null;
      if (v.type === 'num') return typeof x === 'number' && Number.isFinite(x) ? x : null;
      return x == null ? '' : String(x).slice(0, 4000);
    }));
    const output = (Array.isArray(d.output) ? d.output : []).slice(0, 500).filter((o) => o && typeof o.title === 'string' && Array.isArray(o.items));
    return { vars, rows, output };
  }
  function uniqueName(base) {
    const names = new Set(doc.vars.map((v) => v.name.toLowerCase()));
    let i = 1; let n = base;
    while (names.has(n.toLowerCase())) n = base + ++i;
    return n;
  }
  function addVar(props = {}) {
    const v = cleanVar({ ...props, name: uniqueName(props.name || 'var' + (doc.vars.length + 1)) }, doc.vars.length);
    doc.vars.push(v);
    for (const r of doc.rows) r.push(v.type === 'num' ? null : '');
    return doc.vars.length - 1;
  }
  function isMissing(v, x) {
    if (x == null || x === '' || (typeof x === 'number' && !Number.isFinite(x))) return true;
    return v.missing.some((m) => m === x || String(m) === String(x));
  }
  // Coluna com os valores ausentes (do sistema e definidos pelo utilizador) como null.
  function col(i) { const v = doc.vars[i]; return doc.rows.map((r) => (isMissing(v, r[i]) ? null : r[i])); }
  const varIndex = (name) => doc.vars.findIndex((v) => v.name === name);
  const varTitle = (v) => v.label || v.name;
  function valueLabel(v, x) {
    if (x == null || x === '') return '';
    const l = v.values[String(x)];
    return l != null ? l : fmtVal(v, x);
  }
  function fmtVal(v, x) {
    if (x == null) return '';
    if (v.type === 'str') return String(x);
    return Number.isInteger(x) ? String(x) : x.toLocaleString('pt-PT', { minimumFractionDigits: 0, maximumFractionDigits: Math.max(v.decimals, 2), useGrouping: false });
  }
  function parseNum(s) {
    const t = String(s).trim().replace(/\s/g, '');
    if (!t) return null;
    const norm = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.');
    const n = Number(norm);
    return Number.isFinite(n) && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(norm) ? n : NaN;
  }

  function snapshot() {
    undoStack.push(JSON.stringify({ vars: doc.vars, rows: doc.rows }));
    if (undoStack.length > 50) undoStack.shift();
  }
  function undo() {
    const s = undoStack.pop();
    if (!s) return MO.toast('Nada para anular.');
    const d = JSON.parse(s);
    doc.vars = d.vars; doc.rows = d.rows;
    changed(true);
  }
  function changed(redraw) {
    if (ctx) ctx.dirty();
    if (redraw) render(); else updateStatus();
  }

  // ---------- Formatação de resultados ----------
  const fmt = (x, d = 3) => (typeof x !== 'number' || !Number.isFinite(x) ? '—' : x.toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtP = (p) => (!Number.isFinite(p) ? '—' : p < 0.001 ? '< 0,001' : fmt(p, 3));
  const fmtN = (n) => (Number.isFinite(n) ? n.toLocaleString('pt-PT') : '—');
  const sig = (p) => (p < 0.05 ? 'diferença estatisticamente significativa (p < 0,05)' : 'sem diferença estatisticamente significativa (p ≥ 0,05)');

  // ---------- Grelha de dados ----------
  function renderGrid() {
    const nVars = doc.vars.length;
    const cols = nVars + 3;
    const nRows = Math.min(MAX_ROWS_SHOWN, doc.rows.length + 15);
    const head = h('tr', null, h('th', { class: 'st-corner' }, ''), ...Array.from({ length: cols }, (_, c) => {
      const v = doc.vars[c];
      return h('th', { class: v ? 'st-vh is-' + v.type : 'st-vh is-empty', title: v ? `${v.name}${v.label ? ' — ' + v.label : ''} (${v.type === 'num' ? 'numérica' : 'texto'}, ${MEASURES[v.measure].toLowerCase()})` : 'Escreva um valor nesta coluna para criar uma variável', 'data-c': c }, v ? v.name : 'var');
    }));
    const body = h('tbody');
    const frag = document.createDocumentFragment();
    for (let r = 0; r < nRows; r++) {
      const row = doc.rows[r];
      const tr = h('tr', { class: row ? '' : 'is-empty' }, h('th', { class: 'st-rh' }, String(r + 1)));
      for (let c = 0; c < cols; c++) {
        const v = doc.vars[c];
        const x = row && v ? row[c] : null;
        const shown = v ? (showLabels ? valueLabel(v, x) : fmtVal(v, x)) : '';
        const td = h('td', { 'data-r': r, 'data-c': c, class: (v && v.type === 'num' ? 'num' : '') + (v && isMissing(v, x) && x != null && x !== '' ? ' is-missing' : '') }, shown);
        tr.append(td);
      }
      frag.append(tr);
    }
    body.append(frag);
    const table = h('table', { class: 'st-grid' }, h('thead', null, head), body);
    const note = doc.rows.length > MAX_ROWS_SHOWN ? h('p', { class: 'st-note' }, `Mostram-se os primeiros ${fmtN(MAX_ROWS_SHOWN)} de ${fmtN(doc.rows.length)} casos. As análises usam todos.`) : null;
    gridWrap.replaceChildren(table, note || '');
    markSel();
  }
  function cellEl(r, c) { return gridWrap.querySelector(`td[data-r="${r}"][data-c="${c}"]`); }
  function markSel() {
    gridWrap.querySelectorAll('.is-sel').forEach((e) => e.classList.remove('is-sel'));
    const td = cellEl(sel.r, sel.c);
    if (td) { td.classList.add('is-sel'); td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    updateStatus();
  }
  let editor = null;
  function startEdit(r, c, initial) {
    const td = cellEl(r, c);
    if (!td) return;
    endEdit(false);
    const v = doc.vars[c];
    const x = doc.rows[r] && v ? doc.rows[r][c] : null;
    editor = h('input', { class: 'st-edit', type: 'text', spellcheck: 'false', 'aria-label': 'Valor da célula' });
    editor.value = initial != null ? initial : v ? fmtVal(v, x) : '';
    editor.dataset.r = r; editor.dataset.c = c;
    td.replaceChildren(editor);
    editor.focus();
    if (initial == null) editor.select();
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); endEdit(true); move(e.key === 'Tab' ? 0 : e.shiftKey ? -1 : 1, e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0); }
      else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); gridWrap.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); endEdit(true); move(e.key === 'ArrowDown' ? 1 : -1, 0); }
    });
    editor.addEventListener('blur', () => endEdit(true));
  }
  function endEdit(commit) {
    if (!editor) return;
    const ed = editor; editor = null;
    const r = Number(ed.dataset.r); const c = Number(ed.dataset.c);
    if (commit) setCell(r, c, ed.value);
    const td = ed.parentElement;
    if (td) {
      const v = doc.vars[c]; const x = doc.rows[r] && v ? doc.rows[r][c] : null;
      td.textContent = v ? (showLabels ? valueLabel(v, x) : fmtVal(v, x)) : '';
    }
    gridWrap.focus({ preventScroll: true });
  }
  function setCell(r, c, text) {
    const raw = String(text);
    let v = doc.vars[c];
    const old = doc.rows[r] && v ? doc.rows[r][c] : null;
    if (!v && raw.trim() === '') return;
    let val;
    if (!v || v.type === 'num') {
      const n = parseNum(raw);
      if (Number.isNaN(n)) {
        // Texto numa variável numérica: só muda o tipo se a coluna ainda não tiver números.
        if (v && doc.rows.some((row) => typeof row[c] === 'number')) {
          // Aceita o rótulo de um valor (p. ex. "Feminino" em vez de 2).
          const code = Object.entries(v.values).find(([, l]) => l.toLowerCase() === raw.trim().toLowerCase());
          if (!code) return MO.toast(`"${v.name}" é numérica: escreva um número (ou mude o tipo na vista de variáveis).`);
          val = Number(code[0]);
        } else val = raw;
      } else val = n;
    } else val = raw;
    if (val === old || (val === '' && old == null)) return;
    snapshot();
    let structural = false;
    while (doc.vars.length <= c) { addVar({ type: typeof val === 'string' ? 'str' : 'num' }); structural = true; }
    v = doc.vars[c];
    if (typeof val === 'string' && v.type === 'num') { v.type = 'str'; v.measure = 'nominal'; for (const row of doc.rows) row[c] = row[c] == null ? '' : String(row[c]); structural = true; }
    while (doc.rows.length <= r) { doc.rows.push(doc.vars.map((x) => (x.type === 'num' ? null : ''))); structural = true; }
    doc.rows[r][c] = v.type === 'num' ? (val === '' ? null : val) : String(val);
    changed(structural);
  }
  function move(dr, dc) {
    const cols = doc.vars.length + 3;
    sel = { r: Math.max(0, Math.min(Math.min(MAX_ROWS_SHOWN, doc.rows.length + 15) - 1, sel.r + dr)), c: Math.max(0, Math.min(cols - 1, sel.c + dc)) };
    markSel();
  }
  function gridKeys(e) {
    if (editor || document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (mod && k.toLowerCase() === 'c') { e.preventDefault(); copySel(); return; }
    if (mod) return;
    if (k === 'ArrowDown') { e.preventDefault(); move(1, 0); }
    else if (k === 'ArrowUp') { e.preventDefault(); move(-1, 0); }
    else if (k === 'ArrowRight' || k === 'Tab') { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
    else if (k === 'ArrowLeft') { e.preventDefault(); move(0, -1); }
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); startEdit(sel.r, sel.c); }
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (doc.vars[sel.c] && doc.rows[sel.r]) setCell(sel.r, sel.c, ''); }
    else if (k.length === 1 && !e.altKey) { e.preventDefault(); startEdit(sel.r, sel.c, k); }
  }
  function copySel() {
    const v = doc.vars[sel.c]; const row = doc.rows[sel.r];
    if (v && row && navigator.clipboard) navigator.clipboard.writeText(fmtVal(v, row[sel.c])).catch(() => {});
  }
  // Colar um bloco de células (do Excel, das Folhas ou de um CSV).
  function paste(e) {
    if (editor || view !== 'data') return;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    snapshot();
    const keep = undoStack.length;
    lines.forEach((cells, i) => cells.forEach((t, j) => setCell(sel.r + i, sel.c + j, t)));
    undoStack.length = keep;
    render();
  }

  // ---------- Vista de variáveis ----------
  function renderVars() {
    const head = h('tr', null, ['', 'Nome', 'Tipo', 'Decimais', 'Rótulo', 'Valores', 'Ausentes', 'Medida', ''].map((t) => h('th', null, t)));
    const body = h('tbody');
    doc.vars.forEach((v, i) => {
      const name = h('input', { type: 'text', value: v.name, 'aria-label': 'Nome da variável', spellcheck: 'false' });
      name.addEventListener('change', () => {
        const n = name.value.trim().replace(/\s+/g, '_');
        if (!n || doc.vars.some((o, j) => j !== i && o.name.toLowerCase() === n.toLowerCase())) { name.value = v.name; return MO.toast('Esse nome já existe ou está vazio.'); }
        snapshot(); v.name = n.slice(0, 64); changed(false);
      });
      const type = h('select', { 'aria-label': 'Tipo' }, h('option', { value: 'num' }, 'Numérica'), h('option', { value: 'str' }, 'Texto'));
      type.value = v.type;
      type.addEventListener('change', () => { snapshot(); convertType(i, type.value); changed(true); });
      const dec = h('input', { type: 'number', min: '0', max: '6', value: String(v.decimals), 'aria-label': 'Casas decimais' });
      dec.addEventListener('change', () => { snapshot(); v.decimals = Math.max(0, Math.min(6, Number(dec.value) || 0)); changed(false); });
      const label = h('input', { type: 'text', value: v.label, 'aria-label': 'Rótulo', placeholder: 'Descrição da variável' });
      label.addEventListener('change', () => { snapshot(); v.label = label.value.slice(0, 256); changed(false); });
      const nLabels = Object.keys(v.values).length;
      const values = h('button', { type: 'button', class: 'st-cellbtn', title: 'Rótulos dos valores (p. ex. 1 = Masculino)' }, nLabels ? Object.entries(v.values).slice(0, 2).map(([k, l]) => `${k} = ${l}`).join('; ') + (nLabels > 2 ? '…' : '') : 'Nenhum');
      values.addEventListener('click', () => editValueLabels(i));
      const miss = h('input', { type: 'text', value: v.missing.map(String).join('; '), 'aria-label': 'Valores ausentes', placeholder: 'p. ex. 9; 99' });
      miss.addEventListener('change', () => {
        snapshot();
        v.missing = miss.value.split(/[;]/).map((s) => s.trim()).filter(Boolean).slice(0, 10).map((s) => (v.type === 'num' ? parseNum(s) : s)).filter((x) => !(typeof x === 'number' && Number.isNaN(x)));
        changed(false);
      });
      const measure = h('select', { 'aria-label': 'Medida' }, Object.entries(MEASURES).map(([k, l]) => h('option', { value: k }, l)));
      measure.value = v.measure;
      measure.addEventListener('change', () => { snapshot(); v.measure = measure.value; changed(false); });
      const del = h('button', { type: 'button', class: 'st-cellbtn st-del', title: 'Eliminar a variável', 'aria-label': 'Eliminar ' + v.name }, '×');
      del.addEventListener('click', () => deleteVar(i));
      body.append(h('tr', null, h('th', null, String(i + 1)), ...[name, type, dec, label, values, miss, measure, del].map((x) => h('td', null, x))));
    });
    const add = h('button', { type: 'button', class: 'btn', onclick: () => { snapshot(); addVar(); changed(true); } }, '+ Nova variável');
    varsWrap.replaceChildren(h('table', { class: 'st-vars' }, h('thead', null, head), body), h('p', { class: 'st-note' }, add));
  }
  function convertType(i, type) {
    const v = doc.vars[i];
    if (v.type === type) return;
    v.type = type;
    if (type === 'str') { v.measure = 'nominal'; for (const r of doc.rows) r[i] = r[i] == null ? '' : fmtVal({ type: 'num', decimals: 6 }, r[i]); }
    else {
      let lost = 0;
      for (const r of doc.rows) { const n = parseNum(r[i]); if (Number.isNaN(n)) lost++; r[i] = n == null || Number.isNaN(n) ? null : n; }
      if (v.measure === 'nominal' && !Object.keys(v.values).length) v.measure = 'scale';
      if (lost) MO.toast(`${lost} ${lost === 1 ? 'valor não era número e ficou' : 'valores não eram números e ficaram'} em branco.`);
    }
  }
  async function editValueLabels(i) {
    const v = doc.vars[i];
    const ta = h('textarea', { rows: 8, class: 'st-textarea', spellcheck: 'false', 'aria-label': 'Rótulos dos valores' }, Object.entries(v.values).map(([k, l]) => `${k} = ${l}`).join('\n'));
    const ok = await formDialog(`Rótulos dos valores — ${v.name}`, [h('p', null, 'Um por linha, no formato valor = rótulo. Por exemplo: 1 = Masculino'), ta]);
    if (!ok) return;
    snapshot();
    const values = {};
    for (const line of ta.value.split('\n')) {
      const m = line.match(/^\s*([^=]+?)\s*=\s*(.+?)\s*$/);
      if (!m) continue;
      const key = v.type === 'num' ? parseNum(m[1]) : m[1];
      if (v.type === 'num' && (key == null || Number.isNaN(key))) continue;
      values[String(key)] = m[2].slice(0, 120);
    }
    v.values = values;
    if (Object.keys(values).length && v.type === 'num' && v.measure === 'scale') v.measure = 'nominal';
    changed(true);
  }
  function deleteVar(i) {
    if (!doc.vars[i]) return;
    snapshot();
    doc.vars.splice(i, 1);
    for (const r of doc.rows) r.splice(i, 1);
    sel.c = Math.min(sel.c, Math.max(0, doc.vars.length - 1));
    changed(true);
  }

  function render() {
    tabData.classList.toggle('on', view === 'data');
    tabVars.classList.toggle('on', view === 'vars');
    tabData.setAttribute('aria-selected', String(view === 'data'));
    tabVars.setAttribute('aria-selected', String(view === 'vars'));
    gridWrap.hidden = view !== 'data';
    varsWrap.hidden = view !== 'vars';
    labelsBtn.classList.toggle('active', showLabels);
    if (view === 'data') renderGrid(); else renderVars();
    renderOutput();
    updateStatus();
  }
  function updateStatus() {
    if (!statusEl) return;
    const v = doc.vars[sel.c];
    statusEl.textContent = `${fmtN(doc.rows.length)} ${doc.rows.length === 1 ? 'caso' : 'casos'} · ${doc.vars.length} ${doc.vars.length === 1 ? 'variável' : 'variáveis'}` + (view === 'data' && v ? ` · ${sel.r + 1}: ${v.name}` : '');
  }

  // ---------- Diálogos ----------
  function formDialog(title, content, okLabel = 'OK') {
    return new Promise((resolve) => {
      let ok = false;
      const form = h('form', { method: 'dialog' }, h('h2', null, title), content,
        h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'), h('button', { type: 'submit', class: 'btn primary' }, okLabel)));
      const dlg = h('dialog', { class: 'mo-dialog st-dialog' }, form);
      form.addEventListener('submit', (e) => { e.preventDefault(); ok = true; dlg.close(); });
      dlg.addEventListener('close', () => { dlg.remove(); resolve(ok); });
      document.body.append(dlg);
      dlg.showModal();
    });
  }
  const numVars = () => doc.vars.map((v, i) => [v, i]).filter(([v]) => v.type === 'num');
  const allVars = () => doc.vars.map((v, i) => [v, i]);
  // Variáveis contínuas (escala) e categóricas (poucas categorias), para as sugestões dos diálogos.
  const scaleVars = () => { const s = numVars().filter(([v]) => v.measure === 'scale'); return s.length ? s : numVars(); };
  function nDistinct(i) { const set = new Set(); for (const r of doc.rows) { const x = r[i]; if (x != null && x !== '') set.add(x); if (set.size > 30) break; } return set.size; }
  const catVars = () => { const c = allVars().filter(([v, i]) => (v.measure !== 'scale' || v.type === 'str') && nDistinct(i) >= 2 && nDistinct(i) <= 30); return c.length ? c : allVars(); };
  // Pede as variáveis e opções de uma análise. fields: {key, label, kind: multi|single|number|choice|check, list, value, options}
  async function ask(title, fields, intro) {
    if (!doc.vars.length) { MO.toast('Ainda não há dados. Escreva-os na grelha, importe um ficheiro ou abra o exemplo.'); return null; }
    const getters = {};
    const els = fields.map((f) => {
      const list = f.list ? f.list() : numVars();
      if (f.kind === 'multi') {
        const box = h('div', { class: 'st-varlist', role: 'group', 'aria-label': f.label },
          list.length ? list.map(([v, i]) => h('label', { class: 'st-varitem' }, h('input', { type: 'checkbox', value: String(i), checked: f.value && f.value.includes(i) ? true : null }), h('span', { class: 'st-vtype is-' + v.type }, v.type === 'num' ? '#' : 'A'), ' ', varTitle(v), v.label ? h('small', null, ' ' + v.name) : null))
            : h('p', { class: 'st-note' }, 'Não há variáveis adequadas.'));
        getters[f.key] = () => [...box.querySelectorAll('input:checked')].map((x) => Number(x.value));
        return h('div', { class: 'st-field' }, h('span', { class: 'st-flabel' }, f.label), box);
      }
      if (f.kind === 'single') {
        const s = h('select', { 'aria-label': f.label }, f.optional ? h('option', { value: '' }, '(nenhuma)') : null, list.map(([v, i]) => h('option', { value: String(i) }, `${varTitle(v)}${v.label ? ' (' + v.name + ')' : ''}`)));
        if (f.value != null && list.some(([, i]) => i === f.value)) s.value = String(f.value);
        getters[f.key] = () => (s.value === '' ? null : Number(s.value));
        if (f.onChange) s.addEventListener('change', () => f.onChange(getters[f.key]()));
        return h('label', { class: 'st-field' }, h('span', { class: 'st-flabel' }, f.label), s);
      }
      if (f.kind === 'choice') {
        const s = h('select', { 'aria-label': f.label }, f.options.map(([k, l]) => h('option', { value: k }, l)));
        if (f.value) s.value = f.value;
        getters[f.key] = () => s.value;
        return h('label', { class: 'st-field' }, h('span', { class: 'st-flabel' }, f.label), s);
      }
      if (f.kind === 'check') {
        const c = h('input', { type: 'checkbox', checked: f.value ? true : null });
        getters[f.key] = () => c.checked;
        return h('label', { class: 'st-field st-check' }, c, h('span', null, f.label));
      }
      const inp = h('input', { type: 'text', value: f.value == null ? '' : String(f.value), 'aria-label': f.label, placeholder: f.placeholder || '' });
      getters[f.key] = () => inp.value;
      if (f.ref) f.ref(inp);
      return h('label', { class: 'st-field' }, h('span', { class: 'st-flabel' }, f.label), inp);
    });
    const ok = await formDialog(title, [intro ? h('p', { class: 'st-intro' }, intro) : null, ...els], 'Executar');
    if (!ok) return null;
    return Object.fromEntries(Object.entries(getters).map(([k, g]) => [k, g()]));
  }

  // ---------- Resultados ----------
  function addOutput(title, items, sub) {
    doc.output.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title, sub: sub || '', time: new Date().toISOString(), items });
    changed(false);
    renderOutput(true);
  }
  function table(title, head, rows, foot) { return { type: 'table', title, head, rows, foot }; }
  function text(t) { return { type: 'text', text: t }; }
  function renderOutput(scrollEnd) {
    if (!outEl) return;
    if (!doc.output.length) {
      outEl.replaceChildren(h('div', { class: 'st-empty' },
        h('h3', null, 'Resultados'),
        h('p', null, 'As tabelas e os gráficos das análises aparecem aqui.'),
        h('p', null, 'Comece por escrever os dados na grelha (uma linha por caso, uma coluna por variável), colar do Excel, importar um ficheiro CSV ou SPSS (.sav), ou abrir os dados de exemplo.'),
        h('button', { type: 'button', class: 'btn primary', onclick: loadExample }, 'Abrir dados de exemplo')));
      return;
    }
    outEl.replaceChildren(...doc.output.map(renderBlock));
    if (scrollEnd) outEl.lastElementChild.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function cellText(x) { return typeof x === 'number' ? fmt(x) : x == null ? '' : String(x); }
  function renderBlock(o) {
    const del = h('button', { type: 'button', class: 'st-out-del', title: 'Remover este resultado', 'aria-label': 'Remover ' + o.title }, '×');
    del.addEventListener('click', () => { doc.output = doc.output.filter((x) => x !== o); changed(false); renderOutput(); });
    return h('section', { class: 'st-block' },
      h('header', null, h('h3', null, o.title), o.sub ? h('p', { class: 'st-sub' }, o.sub) : null, del),
      o.items.map((it) => {
        if (it.type === 'table') {
          return h('figure', { class: 'st-table' },
            it.title ? h('figcaption', null, it.title) : null,
            h('table', null,
              h('thead', null, h('tr', null, it.head.map((c) => h('th', null, String(c))))),
              h('tbody', null, it.rows.map((r) => h('tr', { class: r.total ? 'is-total' : '' }, (r.cells || r).map((c, j) => h(j ? 'td' : 'th', { class: typeof c === 'number' || /^[<–—-]?\s?[\d,.\s%]+$/.test(String(c)) ? 'num' : '' }, cellText(c))))))),
            it.foot ? h('p', { class: 'st-foot' }, it.foot) : null);
        }
        if (it.type === 'chart') return h('figure', { class: 'st-chart' }, chartSvg(it.spec));
        return h('p', { class: 'st-text' }, String(it.text));
      }));
  }

  // ---------- Gráficos (SVG) ----------
  function sv(tag, attrs, ...kids) {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v));
    for (const k of kids.flat()) if (k != null) e.append(typeof k === 'string' ? document.createTextNode(k) : k);
    return e;
  }
  function niceTicks(lo, hi, n = 5) {
    if (!(hi > lo)) { hi = lo + 1; }
    const raw = (hi - lo) / n; const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw);
    const out = [];
    for (let t = Math.ceil(lo / step - 1e-9) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(10));
    return out;
  }
  const short = (x) => (Math.abs(x) >= 1e4 ? x.toLocaleString('pt-PT', { maximumFractionDigits: 0 }) : x.toLocaleString('pt-PT', { maximumFractionDigits: 2 }));
  function chartSvg(spec) {
    const W = 560; const H = 330; const L = 56; const R = 18; const T = 34; const B = 58;
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'st-svg', role: 'img', 'aria-label': String(spec.title || 'Gráfico') });
    svg.append(sv('text', { x: W / 2, y: 20, class: 'st-ctitle', 'text-anchor': 'middle' }, String(spec.title || '')));
    const pw = W - L - R; const ph = H - T - B;
    const axes = (xLabel, yLabel) => {
      svg.append(sv('line', { x1: L, y1: T + ph, x2: L + pw, y2: T + ph, class: 'st-axis' }), sv('line', { x1: L, y1: T, x2: L, y2: T + ph, class: 'st-axis' }));
      if (xLabel) svg.append(sv('text', { x: L + pw / 2, y: H - 8, 'text-anchor': 'middle', class: 'st-alabel' }, String(xLabel)));
      if (yLabel) svg.append(sv('text', { x: 14, y: T + ph / 2, 'text-anchor': 'middle', class: 'st-alabel', transform: `rotate(-90 14 ${T + ph / 2})` }, String(yLabel)));
    };
    const yAxis = (lo, hi) => {
      const ticks = niceTicks(lo, hi); const top = Math.max(hi, ticks[ticks.length - 1]); const bot = Math.min(lo, ticks[0]);
      const y = (v) => T + ph - ((v - bot) / (top - bot || 1)) * ph;
      for (const t of ticks) svg.append(sv('line', { x1: L, x2: L + pw, y1: y(t), y2: y(t), class: 'st-gridline' }), sv('text', { x: L - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'st-tick' }, short(t)));
      return y;
    };
    if (spec.kind === 'bar') {
      const max = Math.max(1, ...spec.values);
      const y = yAxis(0, max);
      const bw = pw / spec.labels.length;
      spec.labels.forEach((lab, i) => {
        const x = L + i * bw + bw * 0.15; const yy = y(spec.values[i]);
        svg.append(sv('rect', { x, y: yy, width: bw * 0.7, height: T + ph - yy, class: 'st-bar', rx: 2 }, sv('title', null, `${lab}: ${spec.values[i]}`)));
        const lt = String(lab); svg.append(sv('text', { x: x + bw * 0.35, y: T + ph + 16, 'text-anchor': 'middle', class: 'st-tick' }, lt.length > 14 ? lt.slice(0, 13) + '…' : lt));
      });
      axes(spec.xLabel, spec.yLabel || 'Frequência');
    } else if (spec.kind === 'hist') {
      const max = Math.max(1, ...spec.bins.map((b) => b.n));
      const lo = spec.bins[0].from; const hi = spec.bins[spec.bins.length - 1].to;
      let top = max;
      const dens = (v) => (spec.n * (spec.bins[0].to - spec.bins[0].from) * Math.exp(-0.5 * ((v - spec.mean) / spec.sd) ** 2)) / (spec.sd * Math.sqrt(2 * Math.PI));
      if (spec.sd > 0) top = Math.max(top, dens(spec.mean));
      const y = yAxis(0, top);
      const x = (v) => L + ((v - lo) / (hi - lo)) * pw;
      for (const b of spec.bins) svg.append(sv('rect', { x: x(b.from) + 0.5, y: y(b.n), width: Math.max(0, x(b.to) - x(b.from) - 1), height: T + ph - y(b.n), class: 'st-bar' }, sv('title', null, `${short(b.from)} – ${short(b.to)}: ${b.n}`)));
      for (const t of niceTicks(lo, hi)) if (t >= lo && t <= hi) svg.append(sv('text', { x: x(t), y: T + ph + 16, 'text-anchor': 'middle', class: 'st-tick' }, short(t)));
      if (spec.sd > 0) {
        let d = '';
        for (let i = 0; i <= 80; i++) { const v = lo + ((hi - lo) * i) / 80; d += (i ? 'L' : 'M') + x(v).toFixed(1) + ' ' + y(dens(v)).toFixed(1); }
        svg.append(sv('path', { d, class: 'st-curve' }));
      }
      svg.append(sv('text', { x: L + pw, y: T - 6, 'text-anchor': 'end', class: 'st-tick' }, `Média = ${short(spec.mean)} · DP = ${short(spec.sd)} · N = ${spec.n}`));
      axes(spec.xLabel, 'Frequência');
    } else if (spec.kind === 'scatter') {
      const xs = spec.points.map((p) => p[0]); const ys = spec.points.map((p) => p[1]);
      const xt = niceTicks(Math.min(...xs), Math.max(...xs)); const lo = Math.min(xt[0], ...xs); const hi = Math.max(xt[xt.length - 1], ...xs);
      const y = yAxis(Math.min(...ys), Math.max(...ys));
      const x = (v) => L + ((v - lo) / (hi - lo || 1)) * pw;
      for (const t of xt) svg.append(sv('text', { x: x(t), y: T + ph + 16, 'text-anchor': 'middle', class: 'st-tick' }, short(t)));
      for (const [a, b] of spec.points.slice(0, 5000)) svg.append(sv('circle', { cx: x(a), cy: y(b), r: 3.2, class: 'st-dot' }));
      if (spec.line) svg.append(sv('line', { x1: x(lo), y1: y(spec.line.a + spec.line.b * lo), x2: x(hi), y2: y(spec.line.a + spec.line.b * hi), class: 'st-fit' }), sv('text', { x: L + pw, y: T - 6, 'text-anchor': 'end', class: 'st-tick' }, `R² = ${fmt(spec.line.r2)}`));
      axes(spec.xLabel, spec.yLabel);
    } else if (spec.kind === 'box') {
      const all = spec.groups.flatMap((g) => [g.min, g.max, ...g.out]);
      const y = yAxis(Math.min(...all), Math.max(...all));
      const bw = pw / spec.groups.length;
      spec.groups.forEach((g, i) => {
        const cx = L + bw * (i + 0.5); const w = Math.min(60, bw * 0.5);
        svg.append(
          sv('line', { x1: cx, x2: cx, y1: y(g.lo), y2: y(g.q1), class: 'st-whisk' }), sv('line', { x1: cx, x2: cx, y1: y(g.q3), y2: y(g.hi), class: 'st-whisk' }),
          sv('line', { x1: cx - w / 4, x2: cx + w / 4, y1: y(g.lo), y2: y(g.lo), class: 'st-whisk' }), sv('line', { x1: cx - w / 4, x2: cx + w / 4, y1: y(g.hi), y2: y(g.hi), class: 'st-whisk' }),
          sv('rect', { x: cx - w / 2, y: y(g.q3), width: w, height: Math.max(1, y(g.q1) - y(g.q3)), class: 'st-box' }, sv('title', null, `${g.label}: mediana ${short(g.median)}, Q1 ${short(g.q1)}, Q3 ${short(g.q3)}`)),
          sv('line', { x1: cx - w / 2, x2: cx + w / 2, y1: y(g.median), y2: y(g.median), class: 'st-median' }),
          ...g.out.map((v) => sv('circle', { cx, cy: y(v), r: 3, class: 'st-outlier' })),
          sv('text', { x: cx, y: T + ph + 16, 'text-anchor': 'middle', class: 'st-tick' }, String(g.label).slice(0, 18)));
      });
      axes(spec.xLabel, spec.yLabel);
    }
    return svg;
  }

  // ---------- Análises ----------
  const groupLabel = (v, x) => (v ? valueLabel(v, x) : String(x));
  function distinct(i) {
    const v = doc.vars[i]; const out = [];
    for (const x of col(i)) if (x != null && x !== '' && !out.includes(x)) out.push(x);
    return out.sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'pt'))).map((x) => ({ x, label: valueLabel(v, x) }));
  }

  async function descriptives() {
    const r = await ask('Estatísticas descritivas', [{ key: 'vars', label: 'Variáveis', kind: 'multi', value: scaleVars().slice(0, 3).map(([, i]) => i) }, { key: 'more', label: 'Incluir mediana, quartis, assimetria e curtose', kind: 'check', value: true }]);
    if (!r || !r.vars.length) return;
    const ds = r.vars.map((i) => [doc.vars[i], S.describe(col(i))]);
    const items = [table('Estatísticas descritivas', ['', 'N', 'Mínimo', 'Máximo', 'Média', 'Desvio padrão'], ds.map(([v, d]) => [varTitle(v), fmtN(d.n), d.min, d.max, d.mean, d.sd]), ds.some(([, d]) => d.missing) ? 'Os valores ausentes foram excluídos de cada variável.' : null)];
    if (r.more) items.push(table('Mais estatísticas', ['', 'Mediana', 'Q1 (25%)', 'Q3 (75%)', 'Variância', 'Assimetria', 'Curtose', 'Erro padrão da média'], ds.map(([v, d]) => [varTitle(v), d.median, d.q1, d.q3, d.variance, d.skew.value, d.kurt.value, d.se])));
    addOutput('Descritivas', items);
  }

  async function frequenciesA() {
    const r = await ask('Frequências', [{ key: 'vars', label: 'Variáveis', kind: 'multi', list: allVars, value: catVars().slice(0, 2).map(([, i]) => i) }, { key: 'chart', label: 'Gráfico de barras', kind: 'check', value: true }]);
    if (!r || !r.vars.length) return;
    const items = [];
    for (const i of r.vars) {
      const v = doc.vars[i]; const f = S.frequencies(col(i));
      if (f.rows.length > 200) { items.push(text(`${varTitle(v)}: tem ${f.rows.length} valores diferentes; use as Descritivas ou um Histograma.`)); continue; }
      const rows = f.rows.map((x) => [valueLabel(v, x.value), fmtN(x.n), fmt(x.pct, 1), fmt(x.valid, 1), fmt(x.cum, 1)]);
      if (f.missing) rows.push(['Ausentes', fmtN(f.missing), fmt((100 * f.missing) / f.total, 1), '', '']);
      rows.push({ total: true, cells: ['Total', fmtN(f.total), '100,0', '', ''] });
      items.push(table(varTitle(v), ['', 'Frequência', 'Percentagem', '% válida', '% acumulada'], rows));
      if (r.chart && f.rows.length <= 30) items.push({ type: 'chart', spec: { kind: 'bar', title: varTitle(v), labels: f.rows.map((x) => valueLabel(v, x.value)), values: f.rows.map((x) => x.n), xLabel: varTitle(v) } });
    }
    addOutput('Frequências', items);
  }

  async function crosstabA() {
    const list = catVars().length >= 2 ? catVars : allVars;
    const r = await ask('Tabelas cruzadas e qui-quadrado', [{ key: 'row', label: 'Linhas', kind: 'single', list, value: list()[0] && list()[0][1] }, { key: 'col', label: 'Colunas', kind: 'single', list, value: list()[1] && list()[1][1] }, { key: 'pct', label: 'Percentagens por linha', kind: 'check', value: true }],
      'Verifica se duas variáveis categóricas estão relacionadas (teste do qui-quadrado de Pearson).');
    if (!r || r.row == null || r.col == null || r.row === r.col) return;
    const vr = doc.vars[r.row]; const vc = doc.vars[r.col];
    const ct = S.crosstab(col(r.row), col(r.col));
    if (ct.rows.length < 2 || ct.cols.length < 2) return MO.toast('Cada variável precisa de pelo menos duas categorias.');
    const rows = ct.rows.map((x, i) => [valueLabel(vr, x), ...ct.counts[i].map((n) => (r.pct ? `${fmtN(n)} (${fmt((100 * n) / ct.rowT[i], 1)}%)` : fmtN(n))), fmtN(ct.rowT[i])]);
    rows.push({ total: true, cells: ['Total', ...ct.colT.map((n) => (r.pct ? `${fmtN(n)} (${fmt((100 * n) / ct.N, 1)}%)` : fmtN(n))), fmtN(ct.N)] });
    addOutput('Tabelas cruzadas', [
      table(`${varTitle(vr)} × ${varTitle(vc)}`, [varTitle(vr) + ' \\ ' + varTitle(vc), ...ct.cols.map((x) => valueLabel(vc, x)), 'Total'], rows),
      table('Testes do qui-quadrado', ['', 'Valor', 'gl', 'Sig. (bilateral)'], [['Qui-quadrado de Pearson', ct.chi2, String(ct.df), fmtP(ct.p)], ['V de Cramér', ct.cramerV, '', ''], ['N de casos válidos', fmtN(ct.N), '', '']],
        `${ct.lowExpected} de ${ct.cells} células (${fmt((100 * ct.lowExpected) / ct.cells, 1)}%) têm contagem esperada inferior a 5.` + (ct.lowExpected / ct.cells > 0.2 ? ' Mais de 20%: o resultado do qui-quadrado pode não ser fiável.' : '')),
      text(ct.p < 0.05 ? `Há associação estatisticamente significativa entre ${varTitle(vr)} e ${varTitle(vc)} (χ²(${ct.df}) = ${fmt(ct.chi2, 2)}, p ${ct.p < 0.001 ? '< 0,001' : '= ' + fmt(ct.p)}).` : `Não há associação estatisticamente significativa entre ${varTitle(vr)} e ${varTitle(vc)} (χ²(${ct.df}) = ${fmt(ct.chi2, 2)}, p = ${fmt(ct.p)}).`)
    ]);
  }

  async function oneT() {
    const r = await ask('Teste t para uma amostra', [{ key: 'vars', label: 'Variáveis de teste', kind: 'multi', value: scaleVars().slice(0, 1).map(([, i]) => i) }, { key: 'mu', label: 'Valor de teste', kind: 'text', value: '0' }],
      'Compara a média de uma variável com um valor de referência.');
    if (!r || !r.vars.length) return;
    const mu = parseNum(r.mu) || 0;
    const res = r.vars.map((i) => [doc.vars[i], S.oneSampleT(col(i), mu)]);
    addOutput('Teste t para uma amostra', [
      table('Estatísticas', ['', 'N', 'Média', 'Desvio padrão', 'Erro padrão'], res.map(([v, t]) => [varTitle(v), fmtN(t.n), t.mean, t.sd, t.se])),
      table(`Teste (valor de teste = ${short(mu)})`, ['', 't', 'gl', 'Sig. (bilateral)', 'Diferença média', 'IC 95% inferior', 'IC 95% superior'], res.map(([v, t]) => [varTitle(v), t.t, String(t.df), fmtP(t.p), t.diff, t.lo, t.hi])),
      ...res.map(([v, t]) => text(`${varTitle(v)}: média ${fmt(t.mean, 2)} face a ${short(mu)} — ${sig(t.p)}.`))
    ]);
  }

  function groupFields(test) {
    let g1; let g2;
    const fill = (gi) => {
      if (gi == null || !g1) return;
      const d = distinct(gi);
      g1.value = d[0] ? String(d[0].x) : ''; g2.value = d[1] ? String(d[1].x) : '';
    };
    const gl = catVars;
    const two = gl().find(([, i]) => nDistinct(i) === 2);
    const first = test === 'anova' ? (gl().find(([, i]) => nDistinct(i) >= 3) || gl()[0] || [])[1] : (two || gl()[0] || [])[1];
    const d = first != null ? distinct(first) : [];
    return [
      { key: 'vars', label: 'Variáveis de teste', kind: test ? 'multi' : 'single', value: test ? scaleVars().filter(([, i]) => i !== first).slice(0, 1).map(([, i]) => i) : null },
      { key: 'group', label: 'Variável de agrupamento', kind: 'single', list: gl, value: first, onChange: fill },
      { key: 'g1', label: 'Grupo 1 (valor)', kind: 'text', value: d[0] ? String(d[0].x) : '', ref: (e) => { g1 = e; } },
      { key: 'g2', label: 'Grupo 2 (valor)', kind: 'text', value: d[1] ? String(d[1].x) : '', ref: (e) => { g2 = e; } }
    ];
  }
  function splitGroups(gi, a, b, yi) {
    const gv = doc.vars[gi]; const g = col(gi); const y = col(yi);
    const parse = (s) => (gv.type === 'num' ? parseNum(s) : String(s));
    const A = parse(a); const B = parse(b);
    return [y.filter((_, k) => g[k] === A), y.filter((_, k) => g[k] === B), valueLabel(gv, A), valueLabel(gv, B)];
  }
  async function indepTA() {
    const r = await ask('Teste t para amostras independentes', groupFields(true), 'Compara as médias de dois grupos (por exemplo, homens e mulheres).');
    if (!r || !r.vars.length || r.group == null) return;
    const items = []; const statRows = []; const testRows = [];
    for (const i of r.vars) {
      const v = doc.vars[i];
      const [a, b, la, lb] = splitGroups(r.group, r.g1, r.g2, i);
      const t = S.indepT(a, b);
      if (t.groups[0].n < 2 || t.groups[1].n < 2) { items.push(text(`${varTitle(v)}: cada grupo precisa de pelo menos 2 casos.`)); continue; }
      statRows.push([varTitle(v) + ' — ' + la, fmtN(t.groups[0].n), t.groups[0].mean, t.groups[0].sd, t.groups[0].se], [varTitle(v) + ' — ' + lb, fmtN(t.groups[1].n), t.groups[1].mean, t.groups[1].sd, t.groups[1].se]);
      testRows.push([varTitle(v) + ' — variâncias iguais', t.levene.F, fmtP(t.levene.p), t.pooled.t, fmt(t.pooled.df, 0), fmtP(t.pooled.p), t.pooled.diff, t.pooled.lo, t.pooled.hi],
        [varTitle(v) + ' — variâncias diferentes (Welch)', '', '', t.welch.t, fmt(t.welch.df, 2), fmtP(t.welch.p), t.welch.diff, t.welch.lo, t.welch.hi]);
      const use = t.levene.p < 0.05 ? t.welch : t.pooled;
      items.push(text(`${varTitle(v)}: ${la} ${fmt(t.groups[0].mean, 2)} vs. ${lb} ${fmt(t.groups[1].mean, 2)} — ${sig(use.p)}${t.levene.p < 0.05 ? ' (usada a linha de Welch, porque o teste de Levene indica variâncias diferentes)' : ''}. d de Cohen = ${fmt(t.d, 2)}.`));
    }
    if (!statRows.length) return addOutput('Teste t para amostras independentes', items);
    addOutput('Teste t para amostras independentes', [
      table('Estatísticas de grupo', ['', 'N', 'Média', 'Desvio padrão', 'Erro padrão'], statRows),
      table('Teste de amostras independentes', ['', 'Levene F', 'Levene Sig.', 't', 'gl', 'Sig. (bilateral)', 'Diferença média', 'IC 95% inf.', 'IC 95% sup.'], testRows),
      ...items
    ], `Grupos definidos por ${varTitle(doc.vars[r.group])}`);
  }
  async function pairedTA() {
    const nv = scaleVars();
    // Sugere o par de variáveis com médias mais parecidas (medições antes/depois na mesma escala).
    let best = [nv[0], nv[1]]; let bestD = Infinity;
    for (let x = 0; x < nv.length; x++) for (let y = x + 1; y < nv.length; y++) {
      const A = S.describe(col(nv[x][1])); const B = S.describe(col(nv[y][1]));
      const dd = Math.abs(A.mean - B.mean) / (Math.max(A.sd, B.sd) || 1);
      if (dd < bestD) { bestD = dd; best = [nv[x], nv[y]]; }
    }
    const r = await ask('Teste t para amostras emparelhadas', [{ key: 'a', label: 'Variável 1 (p. ex. antes)', kind: 'single', value: best[0] && best[0][1] }, { key: 'b', label: 'Variável 2 (p. ex. depois)', kind: 'single', value: best[1] && best[1][1] }],
      'Compara duas medições nos mesmos casos (antes e depois, por exemplo).');
    if (!r || r.a == null || r.b == null || r.a === r.b) return;
    const va = doc.vars[r.a]; const vb = doc.vars[r.b];
    const t = S.pairedT(col(r.a), col(r.b));
    addOutput('Teste t para amostras emparelhadas', [
      table('Estatísticas', ['', 'Média', 'N', 'Desvio padrão'], [[varTitle(va), t.meanA, fmtN(t.n), t.sdA], [varTitle(vb), t.meanB, fmtN(t.n), t.sdB]]),
      table('Teste', ['', 'Diferença média', 'Desvio padrão', 'Erro padrão', 'IC 95% inf.', 'IC 95% sup.', 't', 'gl', 'Sig. (bilateral)'], [[`${varTitle(va)} − ${varTitle(vb)}`, t.mean, t.sd, t.se, t.lo, t.hi, t.t, String(t.df), fmtP(t.p)]], `Correlação entre as duas medições: r = ${fmt(t.r)}.`),
      text(`${varTitle(va)} − ${varTitle(vb)}: ${sig(t.p)}.`)
    ]);
  }
  async function anovaA() {
    const f = groupFields('anova').slice(0, 2);
    f[0].label = 'Variáveis dependentes'; f[1].label = 'Fator (grupos)'; delete f[1].onChange;
    f.push({ key: 'post', label: 'Comparações múltiplas (post hoc)', kind: 'choice', options: [['tukey', 'Tukey HSD'], ['bonferroni', 'Bonferroni'], ['', 'Nenhuma']], value: 'tukey' });
    const r = await ask('ANOVA a um fator', f, 'Compara as médias de três ou mais grupos.');
    if (!r || !r.vars.length || r.group == null) return;
    const gv = doc.vars[r.group]; const g = col(r.group); const levels = distinct(r.group);
    if (levels.length < 2) return MO.toast('O fator precisa de pelo menos dois grupos.');
    if (levels.length > 50) return MO.toast('O fator tem demasiados grupos (máximo 50).');
    const items = [];
    for (const i of r.vars) {
      const v = doc.vars[i]; const y = col(i);
      const groups = levels.map((l) => y.filter((_, k) => g[k] === l.x));
      const a = S.anova1(groups);
      const lev = S.levene(groups.filter((x) => S.nums(x).length));
      items.push(
        table(`${varTitle(v)} — descritivas por grupo`, ['', 'N', 'Média', 'Desvio padrão'], levels.map((l, k) => { const d = S.describe(groups[k]); return [l.label, fmtN(d.n), d.mean, d.sd]; })),
        table(`${varTitle(v)} — ANOVA`, ['', 'Soma dos quadrados', 'gl', 'Quadrado médio', 'F', 'Sig.'], [['Entre grupos', a.ssb, String(a.dfb), a.msb, a.F, fmtP(a.p)], ['Dentro dos grupos', a.ssw, String(a.dfw), a.msw, '', ''], { total: true, cells: ['Total', a.sst, String(a.dfb + a.dfw), '', '', ''] }],
          `Teste de Levene: F(${lev.df1}, ${lev.df2}) = ${fmt(lev.F)}, p = ${fmtP(lev.p)}. Eta ao quadrado = ${fmt(a.eta2)}.`),
        text(`${varTitle(v)}: ${a.p < 0.05 ? 'as médias diferem entre' : 'não há diferenças estatisticamente significativas entre'} os grupos de ${varTitle(gv)} (F(${a.dfb}, ${a.dfw}) = ${fmt(a.F, 2)}, p ${a.p < 0.001 ? '< 0,001' : '= ' + fmt(a.p)}).`)
      );
      const ok = groups.map((x) => S.nums(x).length >= 2);
      if (r.post && levels.length >= 3 && ok.every(Boolean)) {
        const ph = S.postHoc(groups, r.post);
        const name = r.post === 'tukey' ? 'Tukey HSD' : 'Bonferroni';
        items.push(table(`${varTitle(v)} — comparações múltiplas (${name})`, ['(I) ' + varTitle(gv), '(J) ' + varTitle(gv), 'Diferença de médias (I−J)', 'Erro padrão', 'Sig.', 'IC 95% inf.', 'IC 95% sup.'],
          ph.map((c) => [levels[c.i].label, levels[c.j].label, fmt(c.diff) + (c.p < 0.05 ? '*' : ''), c.se, fmtP(c.p), c.lo, c.hi]), '* A diferença de médias é significativa a 0,05.'));
        const sigs = ph.filter((c) => c.i < c.j && c.p < 0.05).map((c) => `${levels[c.i].label} e ${levels[c.j].label}`);
        items.push(text(sigs.length ? `${name}: diferem significativamente ${sigs.join('; ')}.` : `${name}: nenhum par de grupos difere significativamente.`));
      }
    }
    addOutput('ANOVA a um fator', items, `Fator: ${varTitle(gv)}`);
  }
  async function correlationA() {
    const r = await ask('Correlações', [{ key: 'vars', label: 'Variáveis (duas ou mais)', kind: 'multi', value: scaleVars().slice(0, 3).map(([, i]) => i) }, { key: 'method', label: 'Coeficiente', kind: 'choice', options: [['pearson', 'Pearson (relação linear)'], ['spearman', 'Spearman (ordens)']], value: 'pearson' }]);
    if (!r || r.vars.length < 2) return;
    const vs = r.vars; const fn = r.method === 'spearman' ? S.spearman : S.pearson;
    const rows = [];
    for (const i of vs) {
      const cells = vs.map((j) => (i === j ? null : fn(col(i), col(j))));
      rows.push([varTitle(doc.vars[i]) + ' — r', ...cells.map((c) => (c ? fmt(c.r) + (c.p < 0.01 ? '**' : c.p < 0.05 ? '*' : '') : '1'))]);
      rows.push(['   Sig. (bilateral)', ...cells.map((c) => (c ? fmtP(c.p) : ''))]);
      rows.push(['   N', ...cells.map((c, k) => (c ? fmtN(c.n) : fmtN(S.nums(col(vs[k])).length)))]);
    }
    addOutput(r.method === 'spearman' ? 'Correlações de Spearman' : 'Correlações de Pearson', [table('Correlações', ['', ...vs.map((i) => varTitle(doc.vars[i]))], rows, '** significativa a 0,01 · * significativa a 0,05 (bilateral).')]);
  }
  async function regressionA() {
    const nv = scaleVars();
    const r = await ask('Regressão linear', [{ key: 'y', label: 'Variável dependente', kind: 'single', value: nv[nv.length - 1] && nv[nv.length - 1][1] }, { key: 'xs', label: 'Variáveis independentes', kind: 'multi', value: nv.length > 1 ? [nv[nv.length - 2][1]] : [] }, { key: 'chart', label: 'Diagrama de dispersão (com uma variável independente)', kind: 'check', value: true }]);
    if (!r || r.y == null || !r.xs.length) return;
    const xs = r.xs.filter((i) => i !== r.y);
    if (!xs.length) return;
    const m = S.regression(col(r.y), xs.map(col));
    if (!m) return MO.toast('Não foi possível estimar o modelo: há poucos casos ou variáveis repetidas.');
    const yv = doc.vars[r.y];
    const items = [
      table('Resumo do modelo', ['R', 'R²', 'R² ajustado', 'Erro padrão da estimativa', 'N'], [[fmt(m.r), m.r2, m.adjR2, m.seEst, fmtN(m.n)]]),
      table('ANOVA', ['', 'Soma dos quadrados', 'gl', 'Quadrado médio', 'F', 'Sig.'], [['Regressão', m.ssr, String(m.dfr), m.ssr / m.dfr, m.F, fmtP(m.p)], ['Resíduos', m.sse, String(m.dfe), m.sse / m.dfe, '', ''], { total: true, cells: ['Total', m.sst, String(m.dfr + m.dfe), '', '', ''] }]),
      table('Coeficientes', ['', 'B', 'Erro padrão', 'Beta', 't', 'Sig.'], m.coef.map((c, k) => [k ? varTitle(doc.vars[xs[k - 1]]) : '(Constante)', c.b, c.se, c.beta == null ? '' : c.beta, c.t, fmtP(c.p)]), `Variável dependente: ${varTitle(yv)}.`),
      text(`O modelo explica ${fmt(100 * m.r2, 1)}% da variação de ${varTitle(yv)} (F(${m.dfr}, ${m.dfe}) = ${fmt(m.F, 2)}, p ${m.p < 0.001 ? '< 0,001' : '= ' + fmt(m.p)}).`)
    ];
    if (r.chart && xs.length === 1) {
      const [a, b] = [col(xs[0]), col(r.y)];
      const pts = a.map((x, k) => [x, b[k]]).filter(([p, q]) => typeof p === 'number' && typeof q === 'number');
      items.push({ type: 'chart', spec: { kind: 'scatter', title: `${varTitle(yv)} por ${varTitle(doc.vars[xs[0]])}`, points: pts, xLabel: varTitle(doc.vars[xs[0]]), yLabel: varTitle(yv), line: { a: m.coef[0].b, b: m.coef[1].b, r2: m.r2 } } });
    }
    addOutput('Regressão linear', items);
  }
  async function mannWhitneyA() {
    const r = await ask('Mann-Whitney U (não paramétrico)', groupFields(true), 'Alternativa ao teste t quando os dados não seguem a distribuição normal ou são ordinais.');
    if (!r || !r.vars.length || r.group == null) return;
    const rows = []; const tests = [];
    for (const i of r.vars) {
      const [a, b, la, lb] = splitGroups(r.group, r.g1, r.g2, i);
      const m = S.mannWhitney(a, b);
      if (!m.n1 || !m.n2) continue;
      rows.push([varTitle(doc.vars[i]) + ' — ' + la, fmtN(m.n1), m.meanRank1, m.sumRank1], [varTitle(doc.vars[i]) + ' — ' + lb, fmtN(m.n2), m.meanRank2, m.sumRank2]);
      tests.push([varTitle(doc.vars[i]), m.U, m.W, m.z, fmtP(m.p)]);
    }
    if (!tests.length) return MO.toast('Os grupos indicados não têm casos.');
    addOutput('Teste de Mann-Whitney', [table('Postos', ['', 'N', 'Posto médio', 'Soma dos postos'], rows), table('Estatísticas de teste', ['', 'U de Mann-Whitney', 'W de Wilcoxon', 'Z', 'Sig. assint. (bilateral)'], tests)], `Grupos definidos por ${varTitle(doc.vars[r.group])}`);
  }

  async function normalityA() {
    const r = await ask('Teste de normalidade', [{ key: 'vars', label: 'Variáveis', kind: 'multi', value: scaleVars().slice(0, 3).map(([, i]) => i) }, { key: 'hist', label: 'Histograma com curva normal', kind: 'check', value: true }],
      'Verifica se os dados seguem a distribuição normal (Shapiro-Wilk), condição de testes como o t e a ANOVA.');
    if (!r || !r.vars.length) return;
    const rows = []; const items = [];
    for (const i of r.vars) {
      const v = doc.vars[i]; const d = S.describe(col(i)); const sw = S.shapiroWilk(col(i));
      if (sw.n < 3 || sw.n > 5000 || !Number.isFinite(sw.W)) { items.push(text(`${varTitle(v)}: o Shapiro-Wilk precisa de 3 a 5000 casos com valores diferentes.`)); continue; }
      rows.push([varTitle(v), sw.W, String(sw.n), fmtP(sw.p), d.skew.value, d.skew.se, d.kurt.value, d.kurt.se]);
      items.push(text(`${varTitle(v)}: ${sw.p < 0.05 ? 'os dados afastam-se da distribuição normal' : 'não há evidência contra a normalidade'} (W = ${fmt(sw.W)}, p ${sw.p < 0.001 ? '< 0,001' : '= ' + fmt(sw.p)}).`));
      if (r.hist) { items.push({ type: 'chart', spec: { kind: 'hist', title: varTitle(v), bins: S.bins(col(i)), mean: d.mean, sd: d.sd, n: d.n, xLabel: varTitle(v) } }); }
    }
    if (!rows.length) return addOutput('Teste de normalidade', items);
    addOutput('Teste de normalidade', [table('Shapiro-Wilk', ['', 'W', 'gl', 'Sig.', 'Assimetria', 'EP assim.', 'Curtose', 'EP curt.'], rows, 'p < 0,05 indica que os dados não seguem a distribuição normal. Com amostras grandes, pequenos desvios já dão significância: veja também o histograma.'), ...items]);
  }

  async function cronbachA() {
    const fam = {};
    numVars().forEach(([v, i]) => { const m = /^(.*?)_?\d+$/.exec(v.name); if (m) (fam[m[1]] = fam[m[1]] || []).push(i); });
    const best = Object.values(fam).sort((a, b) => b.length - a.length)[0];
    const r = await ask('Fiabilidade (alfa de Cronbach)', [{ key: 'vars', label: 'Itens da escala (dois ou mais)', kind: 'multi', value: best && best.length >= 2 ? best : scaleVars().slice(0, 4).map(([, i]) => i) }],
      'Mede a consistência interna de uma escala (por exemplo, as perguntas de um questionário). Itens invertidos devem ser recodificados antes.');
    if (!r || r.vars.length < 2) return r && MO.toast('Escolha pelo menos dois itens.');
    const c = S.cronbach(r.vars.map(col));
    if (c.n < 2) return MO.toast('Há poucos casos com todos os itens preenchidos.');
    const qual = c.alpha >= 0.9 ? 'excelente' : c.alpha >= 0.8 ? 'boa' : c.alpha >= 0.7 ? 'aceitável' : c.alpha >= 0.6 ? 'questionável' : c.alpha >= 0.5 ? 'fraca' : 'inaceitável';
    const better = c.items.map((it, k) => [it, k]).filter(([it]) => it.alphaIfDeleted > c.alpha + 0.01);
    addOutput('Fiabilidade', [
      table('Estatísticas de fiabilidade', ['Alfa de Cronbach', 'Alfa com itens padronizados', 'N de itens', 'N de casos'], [[c.alpha, c.standardized, String(c.k), fmtN(c.n)]], `Correlação média entre itens: ${fmt(c.meanInterItemR)}. Só entram os casos com todos os itens preenchidos.`),
      table('Estatísticas item-total', ['', 'Média', 'Desvio padrão', 'Média da escala sem o item', 'Variância da escala sem o item', 'Correlação item-total corrigida', 'Alfa sem o item'],
        c.items.map((it, k) => [varTitle(doc.vars[r.vars[k]]), it.mean, it.sd, it.scaleMeanIfDeleted, it.scaleVarIfDeleted, it.itemTotal, it.alphaIfDeleted])),
      text(`Consistência interna ${qual} (α = ${fmt(c.alpha)}).` + (better.length ? ` Retirar ${better.map(([, k]) => varTitle(doc.vars[r.vars[k]])).join(', ')} aumentaria o alfa; confirme se ${better.length > 1 ? 'esses itens estão' : 'esse item está'} bem formulado${better.length > 1 ? 's' : ''} ou invertido${better.length > 1 ? 's' : ''}.` : '') + (c.items.some((it) => it.itemTotal < 0) ? ' Há itens com correlação negativa: provavelmente estão invertidos.' : ''))
    ]);
  }

  async function kruskalA() {
    const f = groupFields('anova').slice(0, 2);
    f[0].label = 'Variáveis de teste'; f[1].label = 'Variável de agrupamento'; delete f[1].onChange;
    const r = await ask('Kruskal-Wallis (não paramétrico)', f, 'Alternativa à ANOVA para três ou mais grupos, quando os dados não são normais ou são ordinais.');
    if (!r || !r.vars.length || r.group == null) return;
    const g = col(r.group); const levels = distinct(r.group);
    if (levels.length < 2) return MO.toast('A variável de agrupamento precisa de pelo menos dois grupos.');
    if (levels.length > 50) return MO.toast('A variável de agrupamento tem demasiados grupos (máximo 50).');
    const rankRows = []; const tests = []; const items = [];
    for (const i of r.vars) {
      const y = col(i); const groups = levels.map((l) => y.filter((_, k) => g[k] === l.x));
      const used = levels.filter((_, k) => S.nums(groups[k]).length);
      const kw = S.kruskalWallis(groups);
      if (kw.groups.length < 2) continue;
      kw.groups.forEach((x, k) => rankRows.push([`${varTitle(doc.vars[i])} — ${used[k].label}`, fmtN(x.n), x.meanRank]));
      tests.push([varTitle(doc.vars[i]), kw.H, String(kw.df), fmtP(kw.p), kw.epsilon2]);
      items.push(text(`${varTitle(doc.vars[i])}: ${kw.p < 0.05 ? 'há diferenças' : 'não há diferenças estatisticamente significativas'} entre os grupos (H(${kw.df}) = ${fmt(kw.H, 2)}, p ${kw.p < 0.001 ? '< 0,001' : '= ' + fmt(kw.p)}).` + (kw.p < 0.05 && kw.groups.length > 2 ? ' Para saber que grupos diferem, compare-os dois a dois com o Mann-Whitney (corrija o nível de significância, p. ex. com Bonferroni).' : '')));
    }
    if (!tests.length) return MO.toast('Os grupos não têm casos.');
    addOutput('Teste de Kruskal-Wallis', [table('Postos', ['', 'N', 'Posto médio'], rankRows), table('Estatísticas de teste', ['', 'H de Kruskal-Wallis', 'gl', 'Sig. assint.', 'Épsilon²'], tests, 'Com correção para empates.'), ...items], `Grupos definidos por ${varTitle(doc.vars[r.group])}`);
  }

  async function wilcoxonA() {
    const nv = scaleVars();
    const r = await ask('Wilcoxon (amostras emparelhadas)', [{ key: 'a', label: 'Variável 1 (p. ex. antes)', kind: 'single', value: nv[0] && nv[0][1] }, { key: 'b', label: 'Variável 2 (p. ex. depois)', kind: 'single', value: nv[1] && nv[1][1] }],
      'Alternativa ao teste t emparelhado: compara duas medições nos mesmos casos sem exigir normalidade.');
    if (!r || r.a == null || r.b == null || r.a === r.b) return;
    const va = doc.vars[r.a]; const vb = doc.vars[r.b];
    const w = S.wilcoxon(col(r.a), col(r.b));
    if (!w.nonZero) return MO.toast('As duas variáveis são iguais em todos os casos.');
    const lbl = `${varTitle(vb)} − ${varTitle(va)}`;
    addOutput('Teste de Wilcoxon', [
      table('Postos', [lbl, 'N', 'Posto médio', 'Soma dos postos'], [['Postos negativos', fmtN(w.nNeg), w.meanNeg, w.sumNeg], ['Postos positivos', fmtN(w.nPos), w.meanPos, w.sumPos], ['Empates', fmtN(w.ties), '', ''], { total: true, cells: ['Total', fmtN(w.n), '', ''] }]),
      table('Estatísticas de teste', ['', 'Z', 'Sig. assint. (bilateral)', 'r (tamanho do efeito)'], [[lbl, w.z, fmtP(w.p), w.r]], 'Baseado nos postos (aproximação normal, com correção para empates).'),
      text(`${lbl}: ${sig(w.p)} (Z = ${fmt(w.z, 2)}).`)
    ]);
  }

  async function logisticA() {
    const bin = allVars().filter(([, i]) => nDistinct(i) === 2);
    if (!bin.length) return MO.toast('A regressão logística precisa de uma variável dependente com dois valores (p. ex. sim/não).');
    const r = await ask('Regressão logística binária', [{ key: 'y', label: 'Variável dependente (dois valores)', kind: 'single', list: () => bin, value: bin[0][1] }, { key: 'xs', label: 'Covariáveis (independentes)', kind: 'multi', value: scaleVars().filter(([, i]) => i !== bin[0][1]).slice(0, 2).map(([, i]) => i) }],
      'Prevê a probabilidade de um acontecimento (sim/não) a partir de outras variáveis. Variáveis categóricas com mais de dois valores devem ser recodificadas em variáveis 0/1.');
    if (!r || r.y == null || !r.xs.length) return;
    const xs = r.xs.filter((i) => i !== r.y);
    if (!xs.length) return;
    const yv = doc.vars[r.y]; const lv = distinct(r.y);
    const y = col(r.y).map((x) => (x == null || x === '' ? null : x === lv[1].x ? 1 : 0));
    let m;
    try { m = S.logistic(y, xs.map((i) => col(i).map((x) => (typeof x === 'number' ? x : null)))); } catch (e) { return MO.toast(e.message); }
    const names = ['(Constante)', ...xs.map((i) => varTitle(doc.vars[i]))];
    const sigX = m.coef.slice(1).map((c, k) => [c, names[k + 1]]).filter(([c]) => c.p < 0.05);
    addOutput('Regressão logística', [
      table('Codificação da variável dependente', ['Valor original', 'Valor interno'], [[lv[0].label, '0'], [lv[1].label, '1']], `O modelo prevê a probabilidade de "${lv[1].label}". Casos usados: ${fmtN(m.n)}.`),
      table('Testes omnibus do modelo', ['', 'Qui-quadrado', 'gl', 'Sig.'], [['Modelo', m.chi2, String(m.df), fmtP(m.p)]]),
      table('Resumo do modelo', ['−2 log verosimilhança', 'R² de Cox e Snell', 'R² de Nagelkerke'], [[m.m2LL, m.coxSnell, m.nagelkerke]], `Estimação terminada na iteração ${m.iterations}.`),
      table('Tabela de classificação', ['Observado \\ Previsto', lv[0].label, lv[1].label, '% correta'], [[lv[0].label, fmtN(m.table[0][0]), fmtN(m.table[0][1]), fmt((100 * m.table[0][0]) / ((m.table[0][0] + m.table[0][1]) || 1), 1)], [lv[1].label, fmtN(m.table[1][0]), fmtN(m.table[1][1]), fmt((100 * m.table[1][1]) / ((m.table[1][0] + m.table[1][1]) || 1), 1)], { total: true, cells: ['Percentagem global', '', '', fmt(100 * m.accuracy, 1)] }], 'O valor de corte é 0,5.'),
      table('Variáveis na equação', ['', 'B', 'Erro padrão', 'Wald', 'gl', 'Sig.', 'Exp(B)', 'IC 95% Exp(B) inf.', 'IC 95% Exp(B) sup.'], m.coef.map((c, k) => [names[k], c.b, c.se, c.wald, '1', fmtP(c.p), c.expB, k ? c.lo : '', k ? c.hi : ''])),
      text(`O modelo é ${m.p < 0.05 ? 'estatisticamente significativo' : 'não significativo'} (χ²(${m.df}) = ${fmt(m.chi2, 2)}, p ${m.p < 0.001 ? '< 0,001' : '= ' + fmt(m.p)}; R² de Nagelkerke = ${fmt(m.nagelkerke)}) e classifica corretamente ${fmt(100 * m.accuracy, 1)}% dos casos.` +
        sigX.map(([c, n]) => ` Por cada unidade a mais em ${n}, a chance de "${lv[1].label}" multiplica-se por ${fmt(c.expB, 2)} (${c.expB >= 1 ? '+' : ''}${fmt(100 * (c.expB - 1), 0)}%).`).join(''))
    ], `Variável dependente: ${varTitle(yv)}`);
  }

  // ---------- Gráficos ----------
  async function histogramA() {
    const nv = scaleVars();
    const r = await ask('Histograma', [{ key: 'v', label: 'Variável', kind: 'single', value: nv[0] && nv[0][1] }]);
    if (!r || r.v == null) return;
    const v = doc.vars[r.v]; const d = S.describe(col(r.v));
    if (!d.n) return MO.toast('A variável não tem valores.');
    addOutput('Histograma', [{ type: 'chart', spec: { kind: 'hist', title: varTitle(v), bins: S.bins(col(r.v)), mean: d.mean, sd: d.sd, n: d.n, xLabel: varTitle(v) } }]);
  }
  async function barA() {
    const r = await ask('Gráfico de barras', [{ key: 'v', label: 'Categorias', kind: 'single', list: allVars, value: (catVars()[0] || allVars()[0])[1] }, { key: 'y', label: 'Média de (opcional; vazio = contagem)', kind: 'single', optional: true, list: numVars }]);
    if (!r || r.v == null) return;
    const v = doc.vars[r.v]; const lv = distinct(r.v).slice(0, 40); const g = col(r.v);
    if (r.y == null) {
      const f = S.frequencies(g);
      return addOutput('Gráfico de barras', [{ type: 'chart', spec: { kind: 'bar', title: varTitle(v), labels: f.rows.slice(0, 40).map((x) => valueLabel(v, x.value)), values: f.rows.slice(0, 40).map((x) => x.n), xLabel: varTitle(v) } }]);
    }
    const y = col(r.y); const yv = doc.vars[r.y];
    addOutput('Gráfico de barras', [{ type: 'chart', spec: { kind: 'bar', title: `Média de ${varTitle(yv)} por ${varTitle(v)}`, labels: lv.map((l) => l.label), values: lv.map((l) => S.mean(S.nums(y.filter((_, k) => g[k] === l.x))) || 0), xLabel: varTitle(v), yLabel: 'Média de ' + varTitle(yv) } }]);
  }
  async function scatterA() {
    const nv = scaleVars();
    const r = await ask('Diagrama de dispersão', [{ key: 'x', label: 'Eixo X', kind: 'single', value: nv[0] && nv[0][1] }, { key: 'y', label: 'Eixo Y', kind: 'single', value: nv[1] && nv[1][1] }, { key: 'line', label: 'Reta de regressão', kind: 'check', value: true }]);
    if (!r || r.x == null || r.y == null) return;
    const a = col(r.x); const b = col(r.y);
    const pts = a.map((x, k) => [x, b[k]]).filter(([p, q]) => typeof p === 'number' && typeof q === 'number');
    if (pts.length < 2) return MO.toast('São precisos pelo menos dois casos com as duas variáveis.');
    const m = r.line ? S.regression(b, [a]) : null;
    addOutput('Diagrama de dispersão', [{ type: 'chart', spec: { kind: 'scatter', title: `${varTitle(doc.vars[r.y])} por ${varTitle(doc.vars[r.x])}`, points: pts, xLabel: varTitle(doc.vars[r.x]), yLabel: varTitle(doc.vars[r.y]), line: m ? { a: m.coef[0].b, b: m.coef[1].b, r2: m.r2 } : null } }]);
  }
  function boxStats(a, label) {
    const d = S.describe(a); const iqr = d.q3 - d.q1; const lo = d.q1 - 1.5 * iqr; const hi = d.q3 + 1.5 * iqr;
    const inside = S.nums(a).filter((v) => v >= lo && v <= hi);
    return { label, median: d.median, q1: d.q1, q3: d.q3, min: d.min, max: d.max, lo: Math.min(...inside), hi: Math.max(...inside), out: S.nums(a).filter((v) => v < lo || v > hi) };
  }
  async function boxA() {
    const nv = scaleVars();
    const r = await ask('Diagrama de caixa', [{ key: 'v', label: 'Variável', kind: 'single', value: nv[0] && nv[0][1] }, { key: 'g', label: 'Por grupos de (opcional)', kind: 'single', optional: true, list: allVars }]);
    if (!r || r.v == null) return;
    const v = doc.vars[r.v]; const y = col(r.v);
    let groups;
    if (r.g == null) groups = [boxStats(y, varTitle(v))];
    else { const g = col(r.g); groups = distinct(r.g).slice(0, 20).map((l) => boxStats(y.filter((_, k) => g[k] === l.x), l.label)); }
    groups = groups.filter((x) => Number.isFinite(x.median));
    if (!groups.length) return MO.toast('A variável não tem valores.');
    addOutput('Diagrama de caixa', [{ type: 'chart', spec: { kind: 'box', title: varTitle(v) + (r.g != null ? ' por ' + varTitle(doc.vars[r.g]) : ''), groups, xLabel: r.g != null ? varTitle(doc.vars[r.g]) : '', yLabel: varTitle(v) } }], 'Caixa: 1.º a 3.º quartil; linha: mediana; pontos: valores atípicos (a mais de 1,5 × AIQ).');
  }

  // ---------- Transformar ----------
  // Avaliador de expressões (+ − × ÷ ^, parênteses, funções) sem eval.
  function compileExpr(src) {
    const toks = src.match(/\s*(\d+(?:[.,]\d+)?(?:e[-+]?\d+)?|[A-Za-z_À-ɏ][\w.À-ɏ]*|[-+*/^(),;<>=!]=?)\s*/gy);
    if (!toks || toks.join('').replace(/\s/g, '') !== src.replace(/\s/g, '')) throw new Error('Expressão inválida');
    const t = toks.map((s) => s.trim()); let p = 0;
    const FN = { RAIZ: Math.sqrt, SQRT: Math.sqrt, LN: Math.log, LOG10: Math.log10, ABS: Math.abs, ARRED: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, ROUND: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, EXP: Math.exp, MEDIA: (...a) => S.mean(S.nums(a)), MEAN: (...a) => S.mean(S.nums(a)), SOMA: (...a) => S.sum(S.nums(a)), SUM: (...a) => S.sum(S.nums(a)), MIN: (...a) => Math.min(...S.nums(a)), MAX: (...a) => Math.max(...S.nums(a)) };
    const peek = () => t[p]; const eat = (x) => { if (t[p] !== x) throw new Error('Esperava ' + x); p++; };
    function primary() {
      const k = t[p++];
      if (k == null) throw new Error('Expressão incompleta');
      if (k === '(') { const e = cmp(); eat(')'); return e; }
      if (k === '-') { const e = power(); return (r) => -e(r); }
      if (k === '+') return power();
      if (/^\d/.test(k)) { const n = Number(k.replace(',', '.')); return () => n; }
      if (peek() === '(') {
        const f = FN[k.toUpperCase()]; if (!f) throw new Error('Função desconhecida: ' + k);
        p++; const args = [];
        if (peek() !== ')') { args.push(cmp()); while (peek() === ';' || peek() === ',') { p++; args.push(cmp()); } }
        eat(')');
        return (r) => { const v = args.map((a) => a(r)); return v.some((x) => x == null) && !/MEDIA|MEAN|SOMA|SUM|MIN|MAX/i.test(k) ? null : f(...v); };
      }
      const i = doc.vars.findIndex((v) => v.name.toLowerCase() === k.toLowerCase());
      if (i < 0) throw new Error('Variável desconhecida: ' + k);
      if (doc.vars[i].type !== 'num') throw new Error(`"${k}" não é numérica`);
      return (r) => (isMissing(doc.vars[i], r[i]) ? null : r[i]);
    }
    function power() { const b = primary(); if (peek() === '^') { p++; const e = power(); return (r) => { const x = b(r); const y = e(r); return x == null || y == null ? null : x ** y; }; } return b; }
    function bin(next, ops) {
      return () => {
        let left = next();
        while (ops[peek()]) { const op = ops[t[p++]]; const l = left; const rr = next(); left = (r) => { const x = l(r); const y = rr(r); return x == null || y == null ? null : op(x, y); }; }
        return left;
      };
    }
    const mul = bin(power, { '*': (a, b) => a * b, '/': (a, b) => (b === 0 ? null : a / b) });
    const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b });
    const cmp = bin(add, { '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '=': (a, b) => +(a === b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) });
    const e = cmp();
    if (p !== t.length) throw new Error('Expressão inválida perto de "' + t[p] + '"');
    return (r) => { const v = e(r); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
  }
  async function compute() {
    let r;
    const names = numVars().map(([v]) => v.name).slice(0, 8).join(', ');
    r = await ask('Calcular variável', [{ key: 'name', label: 'Nova variável (ou existente, para substituir)', kind: 'text', value: uniqueName('total') }, { key: 'expr', label: 'Expressão', kind: 'text', placeholder: 'p. ex. (p1 + p2 + p3) / 3' }],
      `Use os nomes das variáveis${names ? ' (' + names + ')' : ''}, números, + − * / ^, parênteses e funções: MEDIA, SOMA, MIN, MAX, RAIZ, LN, ABS, ARRED.`);
    if (!r || !r.expr.trim()) return;
    let fn;
    try { fn = compileExpr(r.expr.trim()); } catch (e) { return MO.toast(e.message); }
    const name = r.name.trim().replace(/\s+/g, '_') || uniqueName('calc');
    snapshot();
    let i = varIndex(name);
    if (i >= 0 && doc.vars[i].type !== 'num') convertType(i, 'num');
    if (i < 0) i = addVar({ name, label: r.expr.trim().slice(0, 120) });
    for (const row of doc.rows) row[i] = fn(row);
    view = 'data'; sel.c = i;
    changed(true);
    MO.toast(`Variável "${doc.vars[i].name}" calculada para ${fmtN(doc.rows.length)} casos.`);
  }
  async function recode() {
    const r = await ask('Recodificar em nova variável', [{ key: 'v', label: 'Variável de origem', kind: 'single', list: allVars, value: (numVars()[0] || allVars()[0])[1] }, { key: 'name', label: 'Nova variável', kind: 'text', value: uniqueName('grupo') }, { key: 'rules', label: 'Regras (separadas por ;)', kind: 'text', placeholder: '0-17 = 1; 18-64 = 2; 65-120 = 3' }],
      'Cada regra é «valor = novo» ou «mínimo-máximo = novo». Os valores sem regra ficam em branco.');
    if (!r || r.v == null || !r.rules.trim()) return;
    const src = doc.vars[r.v];
    const rules = [];
    for (const part of r.rules.split(';')) {
      const m = part.match(/^\s*(.+?)\s*=\s*(.+?)\s*$/); if (!m) continue;
      const rng = m[1].match(/^(-?[\d.,]+)\s*-\s*(-?[\d.,]+)$/);
      const to = parseNum(m[2]); const target = Number.isNaN(to) || to == null ? m[2] : to;
      if (rng) rules.push({ lo: parseNum(rng[1]), hi: parseNum(rng[2]), to: target });
      else rules.push({ eq: src.type === 'num' ? parseNum(m[1]) : m[1], to: target });
    }
    if (!rules.length) return MO.toast('Não percebi as regras. Exemplo: 0-17 = 1; 18-64 = 2');
    snapshot();
    const isStr = rules.some((x) => typeof x.to === 'string');
    const i = addVar({ name: r.name.trim().replace(/\s+/g, '_') || 'grupo', type: isStr ? 'str' : 'num', label: `${src.name} recodificada`, measure: 'ordinal' });
    for (const row of doc.rows) {
      const x = isMissing(src, row[r.v]) ? null : row[r.v];
      const hit = x == null ? null : rules.find((q) => (q.eq !== undefined ? q.eq === x || String(q.eq) === String(x) : typeof x === 'number' && x >= q.lo && x <= q.hi));
      row[i] = hit ? hit.to : isStr ? '' : null;
    }
    view = 'data'; sel.c = i;
    changed(true);
  }
  async function sortCases() {
    const r = await ask('Ordenar casos', [{ key: 'v', label: 'Ordenar por', kind: 'single', list: allVars, value: doc.vars[sel.c] ? sel.c : 0 }, { key: 'dir', label: 'Ordem', kind: 'choice', options: [['asc', 'Crescente'], ['desc', 'Decrescente']] }]);
    if (!r || r.v == null) return;
    snapshot();
    const k = r.dir === 'desc' ? -1 : 1;
    doc.rows.sort((a, b) => {
      const x = a[r.v]; const y = b[r.v];
      if (x == null || x === '') return 1; if (y == null || y === '') return -1;
      return k * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt'));
    });
    changed(true);
  }
  function insertCase() {
    snapshot();
    const at = Math.min(sel.r, doc.rows.length);
    doc.rows.splice(at, 0, doc.vars.map((v) => (v.type === 'num' ? null : '')));
    changed(true);
  }
  function deleteCase() {
    if (!doc.rows[sel.r]) return;
    snapshot();
    doc.rows.splice(sel.r, 1);
    changed(true);
  }

  // ---------- Importar e exportar ----------
  function parseDelimited(text) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0];
    const sep = [';', ',', '\t'].map((s) => [s, firstLine.split(s).length]).sort((x, y) => y[1] - x[1])[0][0];
    const rows = []; let row = []; let field = ''; let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch; }
      else if (ch === '"' && field === '') quoted = true;
      else if (ch === sep) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }
  // Tabela de texto (primeira linha = nomes) para o modelo de dados: deteta números e texto.
  function fromTable(rows) {
    const head = rows[0] || []; const body = rows.slice(1);
    const d = blank();
    const width = Math.max(head.length, ...body.map((r) => r.length));
    for (let c = 0; c < width; c++) {
      const vals = body.map((r) => (r[c] == null ? '' : String(r[c]).trim()));
      const numeric = vals.every((x) => x === '' || !Number.isNaN(parseNum(x)));
      const name = String(head[c] || 'var' + (c + 1)).trim().replace(/\s+/g, '_').slice(0, 64) || 'var' + (c + 1);
      const distinctN = new Set(vals.filter(Boolean)).size;
      d.vars.push(cleanVar({ name, type: numeric ? 'num' : 'str', measure: numeric ? (distinctN <= 7 && vals.every((x) => x === '' || Number.isInteger(parseNum(x))) ? 'nominal' : 'scale') : 'nominal', decimals: numeric && vals.some((x) => /[.,]\d/.test(x)) ? 2 : 0 }, c));
    }
    const seen = new Set();
    for (const v of d.vars) { let n = v.name; let k = 2; while (seen.has(n.toLowerCase())) n = v.name + '_' + k++; v.name = n; seen.add(n.toLowerCase()); }
    d.rows = body.map((r) => d.vars.map((v, c) => { const x = r[c] == null ? '' : String(r[c]).trim(); return v.type === 'num' ? parseNum(x) : x; }));
    return d;
  }
  function loadData(d, keepOutput) {
    const out = keepOutput && doc ? doc.output : [];
    doc = cleanDoc(d);
    doc.output = d.output && !keepOutput ? doc.output : out;
    sel = { r: 0, c: 0 }; undoStack = [];
    render();
  }
  async function importFile() {
    const picked = await MO.pickFile({ accept: '.csv,.tsv,.txt,.sav', as: 'auto', binaryExt: ['sav'] });
    if (!picked) return;
    try {
      const d = picked.name.toLowerCase().endsWith('.sav') ? fromSav(picked.content) : fromTable(parseDelimited(String(picked.content)));
      if (!d.vars.length) return MO.toast('O ficheiro não tem dados.');
      snapshot();
      const u = undoStack.slice();
      loadData(d, true);
      undoStack = u;
      ctx.dirty();
      MO.toast(`Importados ${fmtN(d.rows.length)} casos e ${d.vars.length} variáveis.`);
    } catch (e) {
      MO.toast(e && e.message ? e.message : 'Não foi possível ler o ficheiro.');
    }
  }
  function fromSav(bytes) {
    const r = S.readSav(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    return { vars: r.variables.map((v) => ({ ...v, measure: v.type === 'str' || Object.keys(v.values).length ? 'nominal' : 'scale', decimals: r.rows.some((row, k) => k < 500 && typeof row[r.variables.indexOf(v)] === 'number' && !Number.isInteger(row[r.variables.indexOf(v)])) ? 2 : 0 })), rows: r.rows, output: [] };
  }
  function toCSV() {
    const q = (s) => (/[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
    return '﻿' + [doc.vars.map((v) => q(v.name)).join(';'), ...doc.rows.map((r) => doc.vars.map((v, i) => q(v.type === 'num' ? (r[i] == null ? '' : String(r[i]).replace('.', ',')) : String(r[i] ?? ''))).join(';'))].join('\r\n');
  }
  const OUT_CSS = `body{font-family:Segoe UI,Arial,sans-serif;color:#222;max-width:900px;margin:24px auto;padding:0 16px}h1{font-size:22px}h3{font-size:17px;margin:28px 0 4px;border-bottom:2px solid #9b6a12;padding-bottom:4px}.st-sub{color:#666;margin:0 0 8px}figure{margin:12px 0}figcaption{font-weight:600;margin-bottom:4px}table{border-collapse:collapse;font-size:13px}th,td{padding:4px 10px;border-bottom:1px solid #ddd;text-align:left}thead th{border-bottom:2px solid #555}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}.is-total th,.is-total td{border-top:1.5px solid #555;font-weight:600}.st-foot{font-size:12px;color:#555;margin:4px 0}.st-text{background:#f6f2e8;border-left:3px solid #9b6a12;padding:8px 12px}svg{max-width:560px;width:100%}.st-out-del{display:none}` + `.st-ctitle{font:600 14px sans-serif;fill:#222}.st-axis{stroke:#555}.st-gridline{stroke:#e3e3e3}.st-tick{font:11px sans-serif;fill:#555}.st-alabel{font:12px sans-serif;fill:#333}.st-bar{fill:#c99a3b}.st-curve{fill:none;stroke:#7a2f12;stroke-width:2}.st-dot{fill:#9b6a12;fill-opacity:.7}.st-fit{stroke:#7a2f12;stroke-width:2}.st-box{fill:#e8d3a6;stroke:#555}.st-whisk{stroke:#555}.st-median{stroke:#222;stroke-width:2.5}.st-outlier{fill:none;stroke:#7a2f12}`;
  function outputHTML(title) {
    const node = h('div', null, h('h1', null, title || 'Resultados'), doc.output.map(renderBlock));
    return `<!DOCTYPE html><html lang="pt"><head><meta charset="utf-8"><title>${MO.escapeHTML(title || 'Resultados')}</title><style>${OUT_CSS}</style></head><body>${node.innerHTML}</body></html>`;
  }

  // ---------- Exemplo ----------
  const LIKERT = { 1: 'Discordo totalmente', 2: 'Discordo', 3: 'Nem concordo nem discordo', 4: 'Concordo', 5: 'Concordo totalmente' };
  function exampleData() {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const norm = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const regions = ['Norte', 'Centro', 'Lisboa', 'Alentejo', 'Algarve'];
    const rows = [];
    // Itens de uma escala de confiança (1 a 5), com gerador próprio para não alterar as outras colunas.
    let seed2 = 11;
    const rnd2 = () => { seed2 = (seed2 * 16807) % 2147483647; return seed2 / 2147483647; };
    const likert = (base) => Math.max(1, Math.min(5, Math.round(base + (rnd2() - 0.5) * 2.2)));
    for (let i = 0; i < 60; i++) {
      const sexo = rnd() < 0.52 ? 2 : 1;
      const idade = Math.round(Math.min(78, Math.max(18, 42 + norm() * 13)));
      const esc = idade > 60 ? (rnd() < 0.6 ? 1 : 2) : rnd() < 0.25 ? 1 : rnd() < 0.55 ? 2 : 3;
      const rend = Math.round((780 + esc * 420 + idade * 6 + norm() * 260) / 10) * 10;
      const antes = Math.round((5.5 + norm() * 1.4) * 10) / 10;
      const depois = Math.round(Math.min(10, antes + 0.6 + norm() * 0.8) * 10) / 10;
      const sat = Math.max(1, Math.min(5, Math.round(2.4 + esc * 0.45 + norm() * 0.9)));
      const row = [i + 1, sexo, idade, esc, regions[Math.floor(rnd() * regions.length)], rend, sat, antes, depois];
      const trait = 3 + (rnd2() - 0.5) * 3;
      row.push(likert(trait), likert(trait), likert(trait), likert(6 - trait));
      rows.push(row);
    }
    return {
      vars: [
        { name: 'id', label: 'Número do inquérito', type: 'num', measure: 'nominal', decimals: 0 },
        { name: 'sexo', label: 'Sexo', type: 'num', measure: 'nominal', decimals: 0, values: { 1: 'Masculino', 2: 'Feminino' } },
        { name: 'idade', label: 'Idade (anos)', type: 'num', measure: 'scale', decimals: 0 },
        { name: 'escolaridade', label: 'Escolaridade', type: 'num', measure: 'ordinal', decimals: 0, values: { 1: 'Básico', 2: 'Secundário', 3: 'Superior' } },
        { name: 'regiao', label: 'Região', type: 'str', measure: 'nominal' },
        { name: 'rendimento', label: 'Rendimento mensal (€)', type: 'num', measure: 'scale', decimals: 0 },
        { name: 'satisfacao', label: 'Satisfação com o serviço', type: 'num', measure: 'ordinal', decimals: 0, values: { 1: 'Muito insatisfeito', 2: 'Insatisfeito', 3: 'Neutro', 4: 'Satisfeito', 5: 'Muito satisfeito' } },
        { name: 'nota_antes', label: 'Nota antes da formação', type: 'num', measure: 'scale', decimals: 1 },
        { name: 'nota_depois', label: 'Nota depois da formação', type: 'num', measure: 'scale', decimals: 1 },
        ...['Confio nas informações que recebo', 'Os técnicos são competentes', 'Recomendaria o serviço', 'Sinto que me escondem informação (invertido)'].map((label, k) => ({ name: 'conf' + (k + 1), label, type: 'num', measure: 'ordinal', decimals: 0, values: LIKERT }))
      ],
      rows,
      output: []
    };
  }
  function loadExample() {
    if (doc.rows.length && !confirm('Substituir os dados atuais pelos dados de exemplo?')) return;
    loadData(exampleData());
    ctx.dirty();
    MO.toast('Dados de exemplo: inquérito a 60 pessoas. Experimente Analisar › Descritivas.');
  }

  // ---------- Fita ----------
  function buildRibbon() {
    const B = MO.bigButton; const I = MO.iconButton;
    labelsBtn = I('key', 'Mostrar os rótulos dos valores em vez dos códigos (p. ex. «Feminino» em vez de 2)', () => { showLabels = !showLabels; render(); }, 'Rótulos');
    return MO.ribbon([
      {
        label: 'Dados',
        groups: [
          { label: 'Anular', rows: [[I('undo', 'Anular (Ctrl+Z)', undo)]] },
          { label: 'Casos', rows: [[B('rowAdd', 'Inserir caso', 'Inserir uma linha acima da selecionada', insertCase), B('rowDel', 'Eliminar caso', 'Eliminar a linha selecionada', deleteCase)]] },
          { label: 'Variáveis', rows: [[B('colAdd', 'Nova variável', 'Acrescentar uma variável (coluna)', () => { snapshot(); addVar(); view = 'vars'; changed(true); }), B('colDel', 'Eliminar variável', 'Eliminar a variável da coluna selecionada', () => deleteVar(sel.c))], [labelsBtn]] },
          { label: 'Ordenar', rows: [[B('sortAsc', 'Ordenar casos', 'Ordenar as linhas por uma variável', sortCases)]] },
          { label: 'Importar', rows: [[B('folder', 'Importar', 'Importar dados de CSV, TSV ou SPSS (.sav). Também pode colar da folha de cálculo (Ctrl+V).', importFile), B('sparkle', 'Exemplo', 'Abrir dados de exemplo (inquérito a 60 pessoas)', loadExample)]] }
        ]
      },
      {
        label: 'Transformar',
        groups: [
          { label: 'Criar', rows: [[B('sum', 'Calcular variável', 'Criar uma variável a partir de uma expressão, p. ex. (p1 + p2) / 2', compute), B('branch', 'Recodificar', 'Agrupar valores numa nova variável, p. ex. idades em escalões', recode)]] }
        ]
      },
      {
        label: 'Analisar',
        groups: [
          { label: 'Descrever', rows: [[B('average', 'Descritivas', 'Média, desvio padrão, mínimo, máximo, mediana, assimetria e curtose', descriptives), B('count', 'Frequências', 'Tabela de frequências e percentagens, com gráfico de barras', frequenciesA), B('table', 'Tabelas cruzadas', 'Tabela de contingência e teste do qui-quadrado', crosstabA)]] },
          { label: 'Comparar médias', rows: [[B('max', 'Teste t (uma amostra)', 'Comparar uma média com um valor', oneT), B('distH', 'Teste t (independentes)', 'Comparar as médias de dois grupos', indepTA), B('duplicate', 'Teste t (emparelhadas)', 'Comparar duas medições nos mesmos casos', pairedTA), B('grid', 'ANOVA', 'ANOVA a um fator: comparar três ou mais grupos', anovaA)]] },
          { label: 'Relacionar', rows: [[B('line', 'Correlação', 'Correlações de Pearson ou Spearman', correlationA), B('chart', 'Regressão linear', 'Regressão linear simples ou múltipla', regressionA), B('branch', 'Regressão logística', 'Regressão logística binária: prever um resultado sim/não', logisticA)]] },
          { label: 'Pressupostos e escalas', rows: [[B('distH', 'Normalidade', 'Teste de Shapiro-Wilk, assimetria e curtose', normalityA), B('count', 'Fiabilidade', 'Alfa de Cronbach para escalas e questionários', cronbachA)]] },
          { label: 'Não paramétricos', rows: [[B('sortDesc', 'Mann-Whitney', 'Teste U de Mann-Whitney para dois grupos', mannWhitneyA), B('grid', 'Kruskal-Wallis', 'Teste H de Kruskal-Wallis para três ou mais grupos', kruskalA), B('duplicate', 'Wilcoxon', 'Teste de Wilcoxon para duas medições nos mesmos casos', wilcoxonA)]] }
        ]
      },
      {
        label: 'Gráficos',
        groups: [
          { label: 'Gráficos', rows: [[B('chart', 'Histograma', 'Histograma com a curva normal', histogramA), B('count', 'Barras', 'Contagens ou médias por categoria', barA), B('ellipse', 'Dispersão', 'Diagrama de dispersão com reta de regressão', scatterA), B('rect', 'Caixa', 'Diagrama de caixa e bigodes, por grupos', boxA)]] }
        ]
      },
      {
        label: 'Resultados',
        groups: [
          { label: 'Resultados', rows: [[B('trash', 'Limpar resultados', 'Remover todas as tabelas e gráficos dos resultados', () => { if (doc.output.length && confirm('Remover todos os resultados?')) { doc.output = []; changed(false); renderOutput(); } })]] }
        ]
      }
    ], ctx.file);
  }

  // ---------- Módulo ----------
  MO.modules.stats = {
    id: 'stats', label: 'Estatística', ext: 'mostat', filterName: 'Dados de estatística MyOffice', defaultName: 'Análise',

    init(container, context) {
      ctx = context;
      doc = blank();
      gridWrap = h('div', { class: 'st-gridwrap', tabindex: '0', 'aria-label': 'Vista de dados' });
      varsWrap = h('div', { class: 'st-varswrap', hidden: true });
      tabData = h('button', { type: 'button', class: 'st-tab on', role: 'tab', onclick: () => { view = 'data'; render(); } }, 'Vista de dados');
      tabVars = h('button', { type: 'button', class: 'st-tab', role: 'tab', onclick: () => { view = 'vars'; render(); } }, 'Vista de variáveis');
      outEl = h('div', { class: 'st-output', 'aria-label': 'Resultados', 'aria-live': 'polite' });
      const dataPane = h('div', { class: 'st-datapane' }, gridWrap, varsWrap, h('div', { class: 'st-tabs', role: 'tablist' }, tabData, tabVars));
      statusEl = h('span', { class: 'status-text' });
      container.append(buildRibbon(), h('div', { class: 'st-body' }, dataPane, h('div', { class: 'st-outpane' }, outEl)), h('div', { class: 'statusbar' }, statusEl));
      gridWrap.addEventListener('mousedown', (e) => {
        const td = e.target.closest('td[data-r]');
        if (!td || e.target === editor) return;
        sel = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
        if (editor) endEdit(true);
        markSel();
      });
      gridWrap.addEventListener('dblclick', (e) => { const td = e.target.closest('td[data-r]'); if (td) startEdit(Number(td.dataset.r), Number(td.dataset.c)); });
      gridWrap.addEventListener('click', (e) => {
        const th = e.target.closest('th.st-vh');
        if (th && doc.vars[Number(th.dataset.c)]) { sel.c = Number(th.dataset.c); view = 'vars'; render(); const inp = varsWrap.querySelectorAll('tbody tr')[sel.c]; if (inp) inp.querySelector('input').focus(); }
      });
      gridWrap.addEventListener('keydown', gridKeys);
      gridWrap.addEventListener('paste', paste);
    },

    newDoc(template) {
      doc = template === 'example' ? cleanDoc(exampleData()) : blank();
      view = 'data'; sel = { r: 0, c: 0 }; undoStack = []; showLabels = false;
      render();
    },

    serialize() {
      return JSON.stringify({ format: 'myoffice-stats', version: 1, vars: doc.vars, rows: doc.rows, output: doc.output });
    },

    load(content, ext) {
      let d;
      if (ext === 'sav') d = fromSav(content);
      else if (ext === 'csv' || ext === 'tsv' || ext === 'txt') d = fromTable(parseDelimited(String(content)));
      else {
        const j = JSON.parse(content);
        if (j.format !== 'myoffice-stats') throw new Error('Formato desconhecido');
        d = j;
      }
      loadData(d);
    },

    exports: [
      { label: 'Resultados (.html)', ext: 'html', filterName: 'Página Web', mime: 'text/html', get: (title) => outputHTML(title) },
      { label: 'Dados para o Excel (.csv)', ext: 'csv', filterName: 'CSV', mime: 'text/csv', get: () => toCSV() },
      { label: 'Dados para o SPSS (.sav)', ext: 'sav', filterName: 'Dados SPSS', mime: 'application/x-spss-sav', get: () => S.writeSav(doc.vars, doc.rows) }
    ],

    print() {
      const node = h('div', { class: 'st-print' }, h('h1', null, 'Resultados'), doc.output.length ? doc.output.map(renderBlock) : h('p', null, 'Ainda não há resultados.'));
      return { node, page: 'A4', margin: '14mm' };
    },

    _debug: { doc: () => doc, run: { descriptives, frequenciesA, crosstabA, oneT, indepTA, pairedTA, anovaA, correlationA, regressionA, mannWhitneyA, normalityA, cronbachA, kruskalA, wilcoxonA, logisticA, histogramA, barA, scatterA, boxA, compute, recode }, setCell: (r, c, t) => setCell(r, c, t), compileExpr, fromTable, parseDelimited },

    show() { if (view === 'data') gridWrap.focus({ preventScroll: true }); }
  };
})();
