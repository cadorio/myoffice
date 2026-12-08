'use strict';

// Mais formatos para além do Office: OpenDocument do LibreOffice (.odt, .ods, .odp), RTF e Markdown.
// Cada leitor devolve o mesmo que o leitor do Office correspondente, para o resto da aplicação
// não precisar de saber de onde veio o ficheiro. Também converte para Markdown.
(function () {
  const MO = (window.MO = window.MO || {});
  const F = MO.Formula;
  const MAX_ENTRY = 40 * 1024 * 1024;
  const MAX_TOTAL = 150 * 1024 * 1024;
  const decoder = new TextDecoder();
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Variantes dos formatos do Office com o mesmo conteúdo: modelos e ficheiros com macros (as macros são ignoradas).
  const ALIAS = { docm: 'docx', dotx: 'docx', dotm: 'docx', xlsm: 'xlsx', xltx: 'xlsx', xltm: 'xlsx', pptm: 'pptx', potx: 'pptx', potm: 'pptx', ppsx: 'pptx', ppsm: 'pptx', tsv: 'csv', tab: 'csv', markdown: 'md' };

  // ---------- ZIP e XML ----------

  function unzip(bytes) {
    let total = 0;
    return window.fflate.unzipSync(bytes, {
      filter(file) {
        if (file.originalSize > MAX_ENTRY) return false;
        total += file.originalSize;
        if (total > MAX_TOTAL) throw new Error('Arquivo demasiado grande');
        return true;
      }
    });
  }
  function xml(files, name) {
    if (!files[name]) return null;
    const doc = new DOMParser().parseFromString(decoder.decode(files[name]), 'application/xml');
    return doc.getElementsByTagName('parsererror').length ? null : doc;
  }
  const kids = (node, name) => (node ? [...node.children].filter((c) => !name || c.localName === name) : []);
  const kid = (node, name) => kids(node, name)[0] || null;
  const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
  // Atributos com prefixo (fo:font-weight, table:formula…): procura pelo nome local e prefixo.
  function at(node, qname) {
    if (!node || !node.attributes) return null;
    const [prefix, local] = qname.split(':');
    for (const a of node.attributes) if (a.localName === local && (a.prefix === prefix || !a.prefix)) return a.value;
    return null;
  }
  // Comprimentos do ODF (cm, mm, in, pt, px) em píxeis a 96 ppp.
  function px(value) {
    const m = /^(-?[\d.]+)(cm|mm|in|pt|px|pc)?$/.exec(String(value || '').trim());
    if (!m) return null;
    const n = Number(m[1]);
    return n * ({ cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] || 'px']);
  }
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null);

  function imageURL(files, href) {
    const bytes = href && files[href.replace(/^\.\//, '')];
    if (!bytes) return null;
    const ext = href.split('.').pop().toLowerCase();
    const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[ext];
    if (!type) return null;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
  }

  // Estilos automáticos e de documento: nome -> { css, bold, italic, … }, seguindo a herança.
  function readStyles(...docs) {
    const raw = {};
    for (const doc of docs) for (const st of all(doc, 'style')) {
      const name = at(st, 'style:name');
      if (!name) continue;
      const tp = kid(st, 'text-properties');
      const pp = kid(st, 'paragraph-properties');
      const cp = kid(st, 'table-cell-properties');
      const gp = kid(st, 'graphic-properties');
      const dp = kid(st, 'drawing-page-properties');
      const s = { parent: at(st, 'style:parent-style-name'), display: at(st, 'style:display-name') || name, dataStyle: at(st, 'style:data-style-name') };
      if (tp) {
        const w = at(tp, 'fo:font-weight'); if (w) s.bold = w === 'bold' || Number(w) >= 600;
        const i = at(tp, 'fo:font-style'); if (i) s.italic = i === 'italic' || i === 'oblique';
        const u = at(tp, 'style:text-underline-style'); if (u) s.underline = u !== 'none';
        const t = at(tp, 'style:text-line-through-style'); if (t) s.strike = t !== 'none';
        const c = hex(at(tp, 'fo:color')); if (c) s.color = c;
        const bg = hex(at(tp, 'fo:background-color')); if (bg) s.highlight = bg;
        const f = at(tp, 'style:font-name') || at(tp, 'fo:font-family'); if (f) s.font = f.replace(/['"]/g, '');
        const sz = at(tp, 'fo:font-size'); if (sz && /pt$/.test(sz)) s.size = parseFloat(sz);
        const pos = at(tp, 'style:text-position'); if (pos) s.pos = /^super|^\d/.test(pos) && !/^-/.test(pos) ? (pos.startsWith('0') ? null : 'sup') : 'sub';
      }
      if (pp) { const a = at(pp, 'fo:text-align'); if (a) s.align = { start: 'left', end: 'right', justify: 'justify', center: 'center', left: 'left', right: 'right' }[a]; }
      if (cp) { const bg = hex(at(cp, 'fo:background-color')); if (bg) s.cellBg = bg; }
      if (gp) { const fill = hex(at(gp, 'draw:fill-color')); if (fill && at(gp, 'draw:fill') !== 'none') s.fill = fill; }
      if (dp) { const fill = hex(at(dp, 'draw:fill-color')); if (fill && at(dp, 'draw:fill') === 'solid') s.pageBg = fill; }
      raw[name] = s;
    }
    const cache = {};
    const get = (name, depth = 0) => {
      if (!name || !raw[name] || depth > 10) return {};
      if (cache[name]) return cache[name];
      const s = raw[name];
      return (cache[name] = { ...get(s.parent, depth + 1), ...s });
    };
    return get;
  }

  // ---------- Texto (.odt) ----------

  function runCSS(s) {
    const css = [];
    if (s.color && s.color !== '#000000') css.push(`color: ${s.color}`);
    if (s.highlight) css.push(`background-color: ${s.highlight}`);
    if (s.font) css.push(`font-family: '${s.font}'`);
    return css.join('; ');
  }
  function wrapRun(html, s) {
    if (!html) return html;
    if (s.bold) html = `<b>${html}</b>`;
    if (s.italic) html = `<i>${html}</i>`;
    if (s.underline) html = `<u>${html}</u>`;
    if (s.strike) html = `<s>${html}</s>`;
    if (s.pos === 'sup') html = `<sup>${html}</sup>`;
    if (s.pos === 'sub') html = `<sub>${html}</sub>`;
    const css = runCSS(s);
    return css ? `<span style="${css}">${html}</span>` : html;
  }

  function odtInline(node, style, files) {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      switch (n.localName) {
        case 's': out += '&nbsp;'.repeat(Math.min(100, Number(at(n, 'text:c')) || 1)); break;
        case 'tab': out += '&emsp;'; break;
        case 'line-break': out += '<br>'; break;
        case 'span': out += wrapRun(odtInline(n, style, files), style(at(n, 'text:style-name'))); break;
        case 'a': {
          const href = at(n, 'xlink:href') || '';
          const inner = odtInline(n, style, files);
          out += /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}">${inner}</a>` : inner;
          break;
        }
        case 'frame': {
          const img = kid(n, 'image');
          const src = img && imageURL(files, at(img, 'xlink:href'));
          const w = Math.round(px(at(n, 'svg:width')) || 0);
          if (src) out += `<img src="${src}"${w ? ` width="${w}"` : ''} alt="">`;
          break;
        }
        case 'note': case 'annotation': case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'soft-page-break': break;
        default: out += odtInline(n, style, files);
      }
    }
    return out;
  }

  function odtBlocks(parent, style, files, depth = 0) {
    let html = '';
    for (const n of kids(parent)) {
      const st = style(at(n, 'text:style-name'));
      const align = st.align && st.align !== 'left' ? ` style="text-align: ${st.align}"` : '';
      if (n.localName === 'h') {
        const level = Math.max(1, Math.min(3, Number(at(n, 'text:outline-level')) || 1));
        html += `<h${level}${align}>${odtInline(n, style, files) || '<br>'}</h${level}>`;
      } else if (n.localName === 'p') {
        const inner = odtInline(n, style, files);
        const name = (st.display || '').toLowerCase();
        if (/^title|^título/.test(name)) html += `<h1${align}>${inner}</h1>`;
        else if (/heading|título/.test(name)) html += `<h2${align}>${inner}</h2>`;
        else html += `<p${align}>${wrapRun(inner, st) || '<br>'}</p>`;
      } else if (n.localName === 'list') {
        const listStyle = at(n, 'text:style-name') || '';
        const ordered = depth === 0 && listOrdered(n, listStyle);
        const tag = ordered ? 'ol' : 'ul';
        let items = '';
        for (const item of kids(n).filter((k) => k.localName === 'list-item' || k.localName === 'list-header')) {
          let li = '';
          for (const c of kids(item)) {
            if (c.localName === 'list') li += odtBlocks({ children: [c] }, style, files, depth + 1);
            else li += (li && !/<\/[uo]l>$/.test(li) ? '<br>' : '') + odtInline(c, style, files);
          }
          items += `<li>${li || '<br>'}</li>`;
        }
        html += `<${tag}>${items}</${tag}>`;
      } else if (n.localName === 'table') {
        let rows = '';
        const tr = [];
        const collect = (node) => { for (const c of kids(node)) { if (c.localName === 'table-row') tr.push(c); else if (/table-(header-)?rows/.test(c.localName)) collect(c); } };
        collect(n);
        tr.slice(0, 500).forEach((row, r) => {
          let cells = '';
          for (const cell of kids(row)) {
            if (cell.localName === 'covered-table-cell') continue;
            if (cell.localName !== 'table-cell') continue;
            const cs = Number(at(cell, 'table:number-columns-spanned')) || 1;
            const rs = Number(at(cell, 'table:number-rows-spanned')) || 1;
            const bg = style(at(cell, 'table:style-name')).cellBg;
            const tag = r === 0 && kid(n, 'table-header-rows') ? 'th' : 'td';
            const inner = kids(cell).map((p) => (p.localName === 'list' ? odtBlocks({ children: [p] }, style, files, depth + 1) : odtInline(p, style, files))).join('<br>');
            cells += `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}${bg ? ` style="background-color: ${bg}"` : ''}>${inner || '<br>'}</${tag}>`;
          }
          rows += `<tr>${cells}</tr>`;
        });
        html += `<table>${rows}</table>`;
      } else if (n.localName === 'section' || n.localName === 'table-of-content') {
        html += odtBlocks(n.localName === 'section' ? n : kid(n, 'index-body'), style, files, depth);
      }
    }
    return html;
  }
  // O LibreOffice parte as listas em vários blocos: junta listas seguidas do mesmo tipo e põe
  // as sublistas dentro do item anterior.
  function tidyLists(html) {
    const box = document.createElement('div');
    box.innerHTML = html;
    for (const list of [...box.querySelectorAll('ul, ol')]) {
      const prev = list.previousElementSibling;
      if (prev && prev.tagName === list.tagName && list.parentNode) { while (list.firstChild) prev.appendChild(list.firstChild); list.remove(); }
    }
    for (const li of [...box.querySelectorAll('li')]) {
      const only = li.children.length === 1 && /^(UL|OL)$/.test(li.firstElementChild.tagName) && !li.textContent.replace(li.firstElementChild.textContent, '').trim();
      const prev = li.previousElementSibling;
      if (only && prev && prev.tagName === 'LI') { prev.appendChild(li.firstElementChild); li.remove(); }
    }
    return box.innerHTML;
  }
  let listStyles = {};
  function listOrdered(list, name) { return Boolean(listStyles[name]); }

  function importOdt(bytes) {
    const files = unzip(bytes);
    const content = xml(files, 'content.xml');
    if (!content) throw new Error('Documento inválido');
    const stylesDoc = xml(files, 'styles.xml');
    const style = readStyles(stylesDoc, content);
    listStyles = {};
    for (const ls of [...all(content, 'list-style'), ...all(stylesDoc, 'list-style')]) {
      const lvl = kids(ls)[0];
      listStyles[at(ls, 'style:name')] = Boolean(lvl && lvl.localName === 'list-level-style-number');
    }
    const body = all(content, 'text')[0];
    if (!body) throw new Error('Documento vazio');
    const pagePart = (name) => { const node = all(stylesDoc, name)[0]; return node ? node.textContent.trim().slice(0, 180) : ''; };
    return { html: tidyLists(odtBlocks(body, style, files)) || '<p><br></p>', header: pagePart('header'), footer: pagePart('footer') };
  }

  // ---------- Folhas (.ods) ----------

  // Fórmula ODF (of:=SUM([.A1:.B2];[Folha2.C3])) para a notação das Folhas.
  function odsFormula(f) {
    let s = String(f || '').replace(/^(of|oooc|msoxl):/, '');
    if (!s.startsWith('=')) s = '=' + s;
    s = s.replace(/\[([^\]]+)\]/g, (_, ref) => ref.split(':').map((part) => {
      const m = /^\$?'?([^.']*)'?\.(\$?[A-Z]+\$?\d+)$/i.exec(part.trim());
      if (!m) return part.replace(/^\./, '');
      return m[1] ? (/[^\w]/.test(m[1]) ? `'${m[1]}'` : m[1]) + '!' + m[2] : m[2];
    }).join(':'));
    return s;
  }
  const DATE_EPOCH = Date.UTC(1899, 11, 30);

  function importOds(bytes, rows, cols) {
    const files = unzip(bytes);
    const content = xml(files, 'content.xml');
    if (!content) throw new Error('Livro inválido');
    const style = readStyles(xml(files, 'styles.xml'), content);
    const dataStyles = {};
    for (const node of all(content, 'automatic-styles')[0] ? kids(all(content, 'automatic-styles')[0]) : []) {
      const name = at(node, 'style:name');
      if (node.localName === 'currency-style') dataStyles[name] = 'eur';
      else if (node.localName === 'percentage-style') dataStyles[name] = 'pct';
      else if (node.localName === 'date-style') dataStyles[name] = kid(node, 'hours') ? 'datetime' : 'date';
    }
    const sheets = [];
    let clipped = false;
    const tables = all(content, 'table').filter((t) => t.parentNode && t.parentNode.localName === 'spreadsheet');
    if (!tables.length) throw new Error('O livro não contém folhas.');
    for (const table of tables.slice(0, 100)) {
      const cells = {};
      const merges = [];
      const widths = {};
      let r = 0;
      let col = 0;
      for (const c of all(table, 'table-column')) {
        const repeat = Math.min(Number(at(c, 'table:number-columns-repeated')) || 1, cols);
        col += repeat;
      }
      const rowNodes = [];
      const collect = (node) => { for (const c of kids(node)) { if (c.localName === 'table-row') rowNodes.push(c); else if (/table-(header-)?rows|table-row-group/.test(c.localName)) collect(c); } };
      collect(table);
      for (const row of rowNodes) {
        const repeatRows = Number(at(row, 'table:number-rows-repeated')) || 1;
        const hasContent = kids(row).some((c) => c.childNodes.length || at(c, 'office:value-type'));
        for (let rr = 0; rr < (hasContent ? Math.min(repeatRows, 1000) : 1); rr++) {
          if (r >= rows) { clipped = clipped || hasContent; break; }
          let c = 0;
          for (const cell of kids(row)) {
            const repeat = Number(at(cell, 'table:number-columns-repeated')) || 1;
            const type = at(cell, 'office:value-type');
            const formula = at(cell, 'table:formula');
            const text = kids(cell, 'p').map((p) => p.textContent).join('\n');
            if (!type && !formula && !text) { c += repeat; continue; }
            const st = style(at(cell, 'table:style-name'));
            for (let k = 0; k < Math.min(repeat, 256); k++, c++) {
              if (c >= cols) { clipped = true; break; }
              let v = '';
              if (formula) v = odsFormula(formula);
              else if (type === 'float' || type === 'currency' || type === 'percentage') v = at(cell, 'office:value') || text;
              else if (type === 'date') { const d = Date.parse((at(cell, 'office:date-value') || '') + (/(T|Z)/.test(at(cell, 'office:date-value') || '') ? '' : 'T00:00:00Z')); v = Number.isFinite(d) ? String(Math.round(((d - DATE_EPOCH) / 86400000) * 1e6) / 1e6) : text; }
              else if (type === 'boolean') v = at(cell, 'office:boolean-value') === 'true' ? 'VERDADEIRO' : 'FALSO';
              else { v = text; if (v && (v[0] === '=' || v[0] === "'" || F.parseNumber(v) !== null)) v = "'" + v; }
              const s = {};
              if (st.bold) s.b = 1;
              if (st.italic) s.i = 1;
              if (st.color && st.color !== '#000000') s.c = st.color;
              if (st.cellBg) s.bg = st.cellBg;
              if (['left', 'center', 'right'].includes(st.align)) s.a = st.align;
              const fmt = type === 'currency' ? 'eur' : type === 'percentage' ? 'pct' : type === 'date' ? (dataStyles[st.dataStyle] === 'datetime' ? 'datetime' : 'date') : null;
              if (fmt) s.f = fmt;
              const cellObj = { v };
              if (Object.keys(s).length) cellObj.s = s;
              cells[F.addr(r, c)] = cellObj;
              const cs = Number(at(cell, 'table:number-columns-spanned')) || 1;
              const rs = Number(at(cell, 'table:number-rows-spanned')) || 1;
              if ((cs > 1 || rs > 1) && merges.length < 500) merges.push({ r0: r, c0: c, r1: Math.min(rows - 1, r + rs - 1), c1: Math.min(cols - 1, c + cs - 1) });
            }
          }
          r++;
        }
        if (!hasContent && repeatRows > 1) r += repeatRows - 1;
      }
      sheets.push({ name: (at(table, 'table:name') || `Folha${sheets.length + 1}`).slice(0, 31), cells, merges, widths, charts: [], rules: [] });
    }
    return { sheets, clipped: clipped || tables.length > 100 };
  }

  // ---------- Apresentações (.odp) ----------

  const STAGE = { w: 960, h: 540 };
  function odpText(node, style, files, defaults) {
    let html = '';
    let size = null;
    let color = null;
    let align = null;
    const visit = (parent, depth) => {
      for (const n of kids(parent)) {
        if (n.localName === 'p' || n.localName === 'h') {
          const st = style(at(n, 'text:style-name'));
          align = align || st.align;
          const spans = all(n, 'span').map((s) => style(at(s, 'text:style-name')));
          for (const s of [st, ...spans]) { size = size || s.size; color = color || s.color; }
          html += (html && !/<\/[uo]l>$/.test(html) ? '<br>' : '') + odtInline(n, style, files);
        } else if (n.localName === 'list') {
          let items = '';
          for (const item of kids(n, 'list-item')) {
            let li = '';
            for (const c of kids(item)) {
              if (c.localName === 'list') { const saved = html; html = ''; visit({ children: [c] }, depth + 1); li += html; html = saved; }
              else { const st = style(at(c, 'text:style-name')); size = size || st.size; color = color || st.color; li += (li ? '<br>' : '') + odtInline(c, style, files); }
            }
            items += `<li>${li}</li>`;
          }
          html += `<ul>${items}</ul>`;
        }
      }
    };
    visit(node, 0);
    if (!html.replace(/<[^>]+>|&nbsp;/g, '').trim()) return null;
    return { html: tidyLists(html), fs: Math.max(8, Math.min(200, Math.round(size ? size * 96 / 72 * defaults.k : defaults.fs))), color, align };
  }

  function importOdp(bytes) {
    const files = unzip(bytes);
    const content = xml(files, 'content.xml');
    if (!content) throw new Error('Apresentação inválida');
    const stylesDoc = xml(files, 'styles.xml');
    const style = readStyles(stylesDoc, content);
    // Tamanho da página a partir do esquema de página do primeiro modelo.
    let pw = 28 * 96 / 2.54, ph = 15.75 * 96 / 2.54;
    const layout = all(stylesDoc, 'page-layout-properties')[0];
    if (layout) { pw = px(at(layout, 'fo:page-width')) || pw; ph = px(at(layout, 'fo:page-height')) || ph; }
    const k = Math.min(STAGE.w / pw, STAGE.h / ph);
    const dx = (STAGE.w - pw * k) / 2, dy = (STAGE.h - ph * k) / 2;
    const box = (n) => {
      const w = px(at(n, 'svg:width')), h = px(at(n, 'svg:height'));
      if (w == null || h == null) return null;
      return { x: Math.round((px(at(n, 'svg:x')) || 0) * k + dx), y: Math.round((px(at(n, 'svg:y')) || 0) * k + dy), w: Math.round(w * k), h: Math.round(h * k) };
    };
    const slides = [];
    for (const page of all(content, 'page').filter((p) => p.parentNode && p.parentNode.localName === 'presentation').slice(0, 500)) {
      const els = [];
      const visit = (parent) => {
        for (const n of kids(parent)) {
          if (n.localName === 'g') { visit(n); continue; }
          const b = box(n);
          const cls = at(n, 'presentation:class');
          if (n.localName === 'frame') {
            const img = kid(n, 'image');
            const tb = kid(n, 'text-box');
            const tbl = kid(n, 'table');
            if (img && b) { const src = imageURL(files, at(img, 'xlink:href')); if (src) els.push({ type: 'image', src, ...b }); }
            else if (tbl && b) {
              const rowsOut = all(tbl, 'table-row').slice(0, 20).map((tr) => kids(tr, 'table-cell').slice(0, 10).map((tc) => tc.textContent.trim().slice(0, 500)));
              if (rowsOut.length) els.push({ type: 'table', ...b, rows: rowsOut, fs: 18, accent: '#1f5fbf' });
            } else if (tb && b) {
              const isTitle = cls === 'title';
              const t = odpText(tb, style, files, { fs: isTitle ? 40 : 24, k });
              if (!t) continue;
              const el = { type: 'text', ...b, html: t.html, fs: t.fs, color: t.color || (isTitle ? '#1c2130' : '#3b4252'), align: t.align || 'left' };
              if (isTitle) Object.assign(el, { bold: true, role: 'title' });
              else if (cls === 'outline' || cls === 'subtitle') el.role = 'body';
              els.push(el);
            }
          } else if (['rect', 'ellipse', 'custom-shape'].includes(n.localName) && b) {
            const st = style(at(n, 'draw:style-name'));
            const geo = n.localName === 'ellipse' || (n.localName === 'custom-shape' && /ellipse/.test(at(kid(n, 'enhanced-geometry'), 'draw:type') || ''));
            if (st.fill) els.push({ type: geo ? 'ellipse' : 'rect', fill: st.fill, ...b });
            const t = odpText(n, style, files, { fs: 20, k });
            if (t) els.push({ type: 'text', ...b, html: t.html, fs: t.fs, color: t.color || '#3b4252', align: t.align || 'center' });
          }
        }
      };
      visit(page);
      const pageStyle = style(at(page, 'draw:style-name'));
      const notes = kid(page, 'notes');
      const noteText = notes ? all(notes, 'text-box').map((tb) => kids(tb).map((p) => p.textContent).join('\n')).join('\n').trim() : '';
      slides.push({ bg: pageStyle.pageBg || '#ffffff', els, notes: noteText.slice(0, 5000), transition: '' });
    }
    if (!slides.length) throw new Error('Sem diapositivos');
    return slides;
  }

  // ---------- RTF ----------

  const CP1252 = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x2c6, 0x89: 0x2030, 0x8a: 0x160, 0x8b: 0x2039, 0x8c: 0x152, 0x8e: 0x17d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x2dc, 0x99: 0x2122, 0x9a: 0x161, 0x9b: 0x203a, 0x9c: 0x153, 0x9e: 0x17e, 0x9f: 0x178 };
  const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'footnote', 'annotation', 'object', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'fldinst', 'pntext', 'pntxta', 'pntxtb', 'bkmkstart', 'bkmkend', 'shp', 'nonshppict', 'listtext']);

  function importRtf(text) {
    if (!/^\s*\{\\rtf/.test(text)) throw new Error('RTF inválido');
    const colors = [];
    const ct = /\{\\colortbl([^}]*)\}/.exec(text);
    if (ct) for (const part of ct[1].split(';')) { const m = /\\red(\d+)\\green(\d+)\\blue(\d+)/.exec(part); colors.push(m ? '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('') : null); }
    // colortbl começa com a cor automática (entrada vazia antes do primeiro ';').
    let state = { b: 0, i: 0, u: 0, s: 0, sup: 0, sub: 0, c: 0, skip: false, uc: 1 };
    const stack = [];
    const paras = [];
    let para = { align: '', runs: [], list: false };
    let run = '';
    const flush = () => { if (run) { para.runs.push({ text: run, ...state }); run = ''; } };
    const endPara = () => { flush(); paras.push(para); para = { align: para.align, runs: [], list: false }; };
    let skipChars = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') { flush(); stack.push({ ...state }); if (text[i + 1] === '\\' && text[i + 2] === '*') { state.skip = true; } continue; }
      if (ch === '}') { flush(); state = stack.pop() || state; continue; }
      if (ch === '\\') {
        const m = /^\\([a-z]{1,32})(-?\d{1,10})? ?|^\\'([0-9a-f]{2})|^\\(.)/is.exec(text.slice(i, i + 50));
        if (!m) continue;
        i += m[0].length - 1;
        if (m[3]) { if (skipChars > 0) { skipChars--; continue; } if (!state.skip) { const code = parseInt(m[3], 16); run += String.fromCharCode(CP1252[code] || code); } continue; }
        if (m[4]) { if (state.skip) continue; if (m[4] === '~') run += ' '; else if ('\\{}'.includes(m[4])) run += m[4]; else if (m[4] === '\n' || m[4] === '\r') endPara(); continue; }
        const word = m[1];
        const num = m[2] == null ? null : Number(m[2]);
        if (SKIP_DEST.has(word)) { state.skip = true; continue; }
        if (state.skip) continue;
        const on = num === null || num !== 0;
        switch (word) {
          case 'par': case 'sect': endPara(); break;
          case 'line': run += '\n'; break;
          case 'tab': run += '\t'; break;
          case 'pard': flush(); para.align = ''; para.list = false; break;
          case 'plain': flush(); state = { ...state, b: 0, i: 0, u: 0, s: 0, sup: 0, sub: 0, c: 0 }; break;
          case 'b': flush(); state.b = on ? 1 : 0; break;
          case 'i': flush(); state.i = on ? 1 : 0; break;
          case 'ul': flush(); state.u = on ? 1 : 0; break;
          case 'ulnone': flush(); state.u = 0; break;
          case 'strike': flush(); state.s = on ? 1 : 0; break;
          case 'super': flush(); state.sup = on ? 1 : 0; break;
          case 'sub': flush(); state.sub = on ? 1 : 0; break;
          case 'nosupersub': flush(); state.sup = 0; state.sub = 0; break;
          case 'cf': flush(); state.c = num || 0; break;
          case 'qc': para.align = 'center'; break;
          case 'qr': para.align = 'right'; break;
          case 'qj': para.align = 'justify'; break;
          case 'ql': para.align = ''; break;
          case 'pnlvlblt': case 'pnlvlbody': case 'ls': para.list = true; break;
          case 'uc': state.uc = num || 0; break;
          case 'u': { let code = num || 0; if (code < 0) code += 65536; run += String.fromCharCode(code); skipChars = state.uc; break; }
          case 'emdash': run += '—'; break;
          case 'endash': run += '–'; break;
          case 'bullet': run += '•'; break;
          case 'lquote': run += '‘'; break;
          case 'rquote': run += '’'; break;
          case 'ldblquote': run += '“'; break;
          case 'rdblquote': run += '”'; break;
          case 'cell': run += '\t'; break;
          case 'row': endPara(); break;
          default: break;
        }
        continue;
      }
      if (ch === '\r' || ch === '\n') continue;
      if (state.skip) continue;
      if (skipChars > 0) { skipChars--; continue; }
      run += ch;
    }
    endPara();
    while (paras.length && !paras[paras.length - 1].runs.some((r) => r.text.trim())) paras.pop();
    let html = '';
    let inList = false;
    for (const p of paras) {
      let inner = p.runs.map((r) => {
        let h = esc(r.text).replace(/\n/g, '<br>').replace(/\t/g, '&emsp;');
        if (r.b) h = `<b>${h}</b>`;
        if (r.i) h = `<i>${h}</i>`;
        if (r.u) h = `<u>${h}</u>`;
        if (r.s) h = `<s>${h}</s>`;
        if (r.sup) h = `<sup>${h}</sup>`;
        if (r.sub) h = `<sub>${h}</sub>`;
        const color = colors[r.c];
        if (color && color !== '#000000') h = `<span style="color: ${color}">${h}</span>`;
        return h;
      }).join('');
      const bullet = /^(•|·|&emsp;)+\s*/;
      if (p.list || /^•/.test(inner)) {
        inner = inner.replace(bullet, '');
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${inner || '<br>'}</li>`;
        continue;
      }
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p${p.align ? ` style="text-align: ${p.align}"` : ''}>${inner || '<br>'}</p>`;
    }
    if (inList) html += '</ul>';
    return html || '<p><br></p>';
  }

  // ---------- Markdown ----------

  function mdInline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = esc(s)
      .replace(/!\[([^\]]*)\]\((data:image\/[a-z+]+;base64,[^)\s]+)\)/gi, '<img src="$2" alt="$1">')
      .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/gi, '<a href="$2">$1</a>')
      .replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>')
      .replace(/(\*\*|__)(.+?)\1/g, '<b>$2</b>')
      .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>')
      .replace(/(^|[^\w])_(?!\s)(.+?)_(?!\w)/g, '$1<i>$2</i>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[Number(n)])}</code>`);
  }

  function importMarkdown(text) {
    const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
    let html = '';
    let para = [];
    const flushPara = () => { if (para.length) { html += `<p>${mdInline(para.join(' '))}</p>`; para = []; } };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m;
      if (!line.trim()) { flushPara(); continue; }
      if (/^```/.test(line)) {
        flushPara();
        const code = [];
        while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]);
        html += `<pre>${esc(code.join('\n'))}</pre>`;
        continue;
      }
      if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line))) { flushPara(); const l = Math.min(3, m[1].length); html += `<h${l}>${mdInline(m[2])}</h${l}>`; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flushPara(); html += '<hr>'; continue; }
      if (/^>/.test(line)) {
        flushPara();
        const q = [];
        while (i < lines.length && /^>/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''));
        i--;
        html += `<blockquote>${importMarkdown(q.join('\n'))}</blockquote>`;
        continue;
      }
      if (/^\|.*\|\s*$/.test(line) && /^\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
        flushPara();
        const cellsOf = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => mdInline(c.trim()));
        let t = `<table><tr>${cellsOf(line).map((c) => `<th>${c}</th>`).join('')}</tr>`;
        i += 2;
        while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) t += `<tr>${cellsOf(lines[i++]).map((c) => `<td>${c || '<br>'}</td>`).join('')}</tr>`;
        i--;
        html += t + '</table>';
        continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        flushPara();
        // Listas com níveis pela indentação.
        const items = [];
        while (i < lines.length && (m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]))) {
          items.push({ level: Math.floor(m[1].replace(/\t/g, '    ').length / 2), ordered: /\d/.test(m[2]), text: m[3] });
          i++;
        }
        i--;
        const build = (start, level) => {
          const tag = items[start].ordered ? 'ol' : 'ul';
          let out = `<${tag}>`;
          let j = start;
          while (j < items.length && items[j].level >= level) {
            if (items[j].level > level) { const [sub, next] = build(j, items[j].level); out = out.replace(/<\/li>$/, sub + '</li>'); j = next; continue; }
            let t = items[j].text;
            const task = /^\[( |x)\]\s+/i.exec(t);
            if (task) t = (task[1] === ' ' ? '☐ ' : '☑ ') + t.slice(task[0].length);
            out += `<li>${mdInline(t)}</li>`;
            j++;
          }
          return [out + `</${tag}>`, j];
        };
        html += build(0, items[0].level)[0];
        continue;
      }
      para.push(line.trim());
    }
    flushPara();
    return html || '<p><br></p>';
  }

  // HTML do Texto para Markdown.
  function exportMarkdown(root) {
    const inline = (node) => {
      let out = '';
      for (const n of node.childNodes) {
        if (n.nodeType === 3) { out += n.nodeValue.replace(/([*_`\\[\]])/g, '\\$1'); continue; }
        if (n.nodeType !== 1) continue;
        const inner = inline(n);
        const tag = n.tagName.toLowerCase();
        const style = n.getAttribute('style') || '';
        if (tag === 'b' || tag === 'strong' || /font-weight:\s*(bold|[6-9]00)/.test(style)) out += inner.trim() ? `**${inner}**` : inner;
        else if (tag === 'i' || tag === 'em') out += inner.trim() ? `*${inner}*` : inner;
        else if (tag === 's' || tag === 'strike' || tag === 'del') out += `~~${inner}~~`;
        else if (tag === 'code') out += '`' + n.textContent + '`';
        else if (tag === 'a') out += `[${inner}](${n.getAttribute('href') || ''})`;
        else if (tag === 'br') out += '  \n';
        else if (tag === 'img') out += `![${n.getAttribute('alt') || ''}](${n.getAttribute('src') || ''})`;
        else if (tag === 'sup' && n.classList.contains('note-ref')) out += '';
        else out += inner;
      }
      return out;
    };
    const blocks = [];
    const list = (el, depth) => {
      let i = 1;
      for (const li of el.children) {
        if (li.tagName !== 'LI') continue;
        const clone = li.cloneNode(true);
        clone.querySelectorAll('ul, ol').forEach((x) => x.remove());
        blocks.push('  '.repeat(depth) + (el.tagName === 'OL' ? `${i++}. ` : '- ') + inline(clone).trim());
        for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') list(sub, depth + 1);
      }
    };
    const walk = (parent) => {
      for (const el of parent.children) {
        const tag = el.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) blocks.push('', '#'.repeat(Number(tag[1])) + ' ' + inline(el).trim(), '');
        else if (tag === 'p' || tag === 'div' && !el.children.length) { const t = inline(el).trim(); blocks.push(t, ''); }
        else if (tag === 'ul' || tag === 'ol') { list(el, 0); blocks.push(''); }
        else if (tag === 'blockquote') { blocks.push(exportMarkdown(el).split('\n').map((l) => '> ' + l).join('\n'), ''); }
        else if (tag === 'pre') blocks.push('```', el.textContent, '```', '');
        else if (tag === 'hr') blocks.push('---', '');
        else if (tag === 'table') {
          const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => inline(c).trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')));
          if (!rows.length) continue;
          const n = Math.max(...rows.map((r) => r.length));
          const line = (r) => '| ' + Array.from({ length: n }, (_, k) => r[k] || '').join(' | ') + ' |';
          blocks.push(line(rows[0]), '|' + ' --- |'.repeat(n), ...rows.slice(1).map(line), '');
        } else if (tag === 'div' || tag === 'section' || tag === 'figure') walk(el);
        else if (tag === 'img') blocks.push(inline({ childNodes: [el] }), '');
      }
    };
    walk(root);
    return blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  // Converte o ficheiro aberto para algo que o programa já sabe ler. Devolve { ext, content } ou null.
  function convert(ext, content) {
    const base = ALIAS[ext] || ext;
    if (base === 'odt') return { ext: 'odt', content: importOdt(content) };
    if (base === 'rtf') return { ext: 'html', content: importRtf(content) };
    if (base === 'md') return { ext: 'html', content: importMarkdown(content) };
    return base !== ext ? { ext: base, content } : null;
  }

  MO.Formats = { ALIAS, importOdt, importOds, importOdp, importRtf, importMarkdown, exportMarkdown, odsFormula, convert };
})();
