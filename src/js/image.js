'use strict';

// MyOffice Imagem: editor de imagens com camadas, ajustes, filtros, pincel, texto e recorte.
// Cada camada é um <canvas>; os ajustes aplicam-se ao desenhar (ctx.filter) e só são
// "queimados" na imagem ao exportar, por isso podem ser mudados à vontade.
(function () {
  const MO = window.MO;
  const { h } = MO;
  const MAX_SIDE = 8000;
  const MAX_LAYERS = 40;
  const MAX_UNDO = 25;
  const ADJ = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 };
  const PRESETS = {
    none: ['Original', {}],
    bw: ['Preto e branco', { grayscale: 100, contrast: 110 }],
    sepia: ['Sépia', { sepia: 80, contrast: 105 }],
    vivid: ['Vivo', { saturate: 145, contrast: 112 }],
    warm: ['Quente', { sepia: 25, saturate: 120, hue: -8 }],
    cool: ['Frio', { hue: 12, saturate: 90, brightness: 104 }],
    fade: ['Desbotado', { contrast: 82, saturate: 75, brightness: 108 }],
    dramatic: ['Dramático', { contrast: 140, saturate: 85, brightness: 92 }]
  };

  let ctx, view, stage, statusEl, layersBox, adjBox, toolButtons = {}, zoomEl;
  let doc = null; // { w, h, layers: [{ id, name, kind, canvas, x, y, visible, opacity, blend, adj, text }] }
  let active = 0;
  let tool = 'move';
  let brush = { color: '#1d2622', size: 12 };
  let zoom = 1;
  let undoStack = [];
  let redoStack = [];
  let cropRect = null;
  let seq = 0;
  const uid = () => 'l' + Date.now().toString(36) + (seq++).toString(36);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isActive = () => document.body.dataset.current === 'image';

  // ---------- Camadas ----------

  function canvasOf(w, hh) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(hh));
    return c;
  }

  function layer(name, w, hh, extra = {}) {
    return { id: uid(), name, kind: 'raster', canvas: canvasOf(w, hh), x: 0, y: 0, visible: true, opacity: 1, blend: 'source-over', adj: { ...ADJ }, ...extra };
  }

  function filterOf(adj) {
    const a = { ...ADJ, ...adj };
    const parts = [];
    if (a.brightness !== 100) parts.push(`brightness(${a.brightness}%)`);
    if (a.contrast !== 100) parts.push(`contrast(${a.contrast}%)`);
    if (a.saturate !== 100) parts.push(`saturate(${a.saturate}%)`);
    if (a.hue) parts.push(`hue-rotate(${a.hue}deg)`);
    if (a.grayscale) parts.push(`grayscale(${a.grayscale}%)`);
    if (a.sepia) parts.push(`sepia(${a.sepia}%)`);
    if (a.invert) parts.push(`invert(${a.invert}%)`);
    if (a.blur) parts.push(`blur(${a.blur}px)`);
    return parts.join(' ') || 'none';
  }

  // Camada de texto: desenhada no seu canvas sempre que muda.
  function paintText(L) {
    const t = L.text;
    const probe = canvasOf(1, 1).getContext('2d');
    probe.font = `${t.bold ? 'bold ' : ''}${t.size}px ${t.font}`;
    const lines = String(t.value || ' ').split('\n');
    const width = Math.ceil(Math.max(...lines.map((ln) => probe.measureText(ln).width))) + 8;
    const height = Math.ceil(lines.length * t.size * 1.25) + 8;
    L.canvas = canvasOf(width, height);
    const g = L.canvas.getContext('2d');
    g.font = probe.font;
    g.fillStyle = t.color;
    g.textBaseline = 'top';
    if (t.shadow) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = Math.max(2, t.size / 10); g.shadowOffsetY = Math.max(1, t.size / 18); }
    lines.forEach((ln, i) => g.fillText(ln, 4, 4 + i * t.size * 1.25));
  }

  // ---------- Desenhar ----------

  function composite(target, scale = 1, withCrop = true) {
    const g = target.getContext('2d');
    g.clearRect(0, 0, target.width, target.height);
    for (const L of doc.layers) {
      if (!L.visible) continue;
      g.save();
      g.globalAlpha = L.opacity;
      g.globalCompositeOperation = L.blend;
      g.filter = filterOf(L.adj);
      g.drawImage(L.canvas, L.x * scale, L.y * scale, L.canvas.width * scale, L.canvas.height * scale);
      g.restore();
    }
    if (withCrop && cropRect) {
      g.save();
      g.fillStyle = 'rgba(0,0,0,.45)';
      const r = norm(cropRect);
      g.beginPath();
      g.rect(0, 0, target.width, target.height);
      g.rect(r.x * scale, r.y * scale, r.w * scale, r.h * scale);
      g.fill('evenodd');
      g.strokeStyle = '#fff';
      g.setLineDash([6, 4]);
      g.strokeRect(r.x * scale + 0.5, r.y * scale + 0.5, r.w * scale, r.h * scale);
      g.restore();
    }
  }
  const norm = (r) => ({ x: Math.min(r.x0, r.x1), y: Math.min(r.y0, r.y1), w: Math.abs(r.x1 - r.x0), h: Math.abs(r.y1 - r.y0) });

  function render() {
    if (!doc || !stage) return;
    active = clamp(active, 0, doc.layers.length - 1);
    const dpr = window.devicePixelRatio || 1;
    stage.width = Math.max(1, Math.round(doc.w * zoom * dpr));
    stage.height = Math.max(1, Math.round(doc.h * zoom * dpr));
    stage.style.width = Math.round(doc.w * zoom) + 'px';
    stage.style.height = Math.round(doc.h * zoom) + 'px';
    composite(stage, zoom * dpr);
    renderLayers();
    renderAdj();
    statusEl.textContent = `${doc.w} × ${doc.h} px · ${doc.layers.length} camada(s) · ${Math.round(zoom * 100)}%`;
  }

  function renderLayers() {
    if (!layersBox) return;
    layersBox.replaceChildren(...doc.layers.map((L, i) => {
      const thumb = canvasOf(44, 32);
      const tg = thumb.getContext('2d');
      const k = Math.min(44 / doc.w, 32 / doc.h);
      tg.drawImage(L.canvas, L.x * k, L.y * k, L.canvas.width * k, L.canvas.height * k);
      const eye = h('button', { type: 'button', class: 'img-eye' + (L.visible ? ' on' : ''), title: L.visible ? 'Esconder' : 'Mostrar', 'aria-label': (L.visible ? 'Esconder ' : 'Mostrar ') + L.name, onclick: (e) => { e.stopPropagation(); remember(); L.visible = !L.visible; changed(); } }, L.visible ? '👁' : '◌');
      return h('div', { class: 'img-layer' + (i === active ? ' on' : ''), onclick: () => { active = i; render(); }, ondblclick: () => renameLayer(i) }, eye, thumb, h('span', null, (L.kind === 'text' ? 'T · ' : '') + L.name));
    }).reverse());
  }

  function renderAdj() {
    if (!adjBox) return;
    const L = doc.layers[active];
    adjBox.querySelectorAll('[data-adj]').forEach((input) => { input.value = L.adj[input.dataset.adj]; });
    const op = adjBox.querySelector('[data-opacity]');
    if (op) op.value = Math.round(L.opacity * 100);
    const bl = adjBox.querySelector('[data-blend]');
    if (bl) bl.value = L.blend;
  }

  // ---------- Histórico ----------

  function snapshot() {
    return { w: doc.w, h: doc.h, active, layers: doc.layers.map((L) => ({ ...L, adj: { ...L.adj }, text: L.text ? { ...L.text } : undefined, canvas: copyCanvas(L.canvas) })) };
  }
  function copyCanvas(c) { const n = canvasOf(c.width, c.height); n.getContext('2d').drawImage(c, 0, 0); return n; }
  function remember() { undoStack.push(snapshot()); if (undoStack.length > MAX_UNDO) undoStack.shift(); redoStack = []; }
  function restore(st) { doc = { w: st.w, h: st.h, layers: st.layers }; active = Math.min(st.active, doc.layers.length - 1); render(); ctx.dirty(); }
  function undo() { if (undoStack.length) { redoStack.push(snapshot()); restore(undoStack.pop()); } }
  function redo() { if (redoStack.length) { undoStack.push(snapshot()); restore(redoStack.pop()); } }
  function changed() { ctx.dirty(); render(); }

  // ---------- Interação ----------

  function toDoc(e) {
    const r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) * doc.w / r.width, y: (e.clientY - r.top) * doc.h / r.height };
  }

  function onDown(e) {
    if (e.button !== 0 || !doc) return;
    const L = doc.layers[active];
    const p = toDoc(e);
    stage.setPointerCapture(e.pointerId);
    if (tool === 'picker') {
      const c = canvasOf(doc.w, doc.h);
      composite(c, 1, false);
      const d = c.getContext('2d').getImageData(clamp(Math.floor(p.x), 0, doc.w - 1), clamp(Math.floor(p.y), 0, doc.h - 1), 1, 1).data;
      brush.color = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
      colorInput.value = brush.color;
      MO.toast(`Cor ${brush.color} escolhida.`);
      return;
    }
    if (tool === 'text') return addText(p);
    if (tool === 'crop') {
      cropRect = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      const move = (ev) => { const q = toDoc(ev); cropRect.x1 = clamp(q.x, 0, doc.w); cropRect.y1 = clamp(q.y, 0, doc.h); render(); };
      const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); const r = norm(cropRect); if (r.w < 4 || r.h < 4) cropRect = null; render(); if (cropRect) MO.toast('Carregue em Enter ou em Aplicar recorte para recortar; Esc cancela.'); };
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
      return;
    }
    if (tool === 'move') {
      remember();
      const start = { ...p, x0: L.x, y0: L.y };
      const move = (ev) => { const q = toDoc(ev); L.x = Math.round(start.x0 + q.x - start.x); L.y = Math.round(start.y0 + q.y - start.y); render(); };
      const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); ctx.dirty(); };
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
      return;
    }
    if (tool === 'brush' || tool === 'eraser') {
      if (L.kind !== 'raster') return MO.toast('Escolha uma camada de imagem (não de texto) para pintar.');
      remember();
      const g = L.canvas.getContext('2d');
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.lineWidth = brush.size;
      g.strokeStyle = brush.color;
      g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
      let last = { x: p.x - L.x, y: p.y - L.y };
      g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(last.x + 0.01, last.y); g.stroke();
      render();
      const move = (ev) => {
        for (const ce of (ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev])) {
          const q = toDoc(ce);
          const cur = { x: q.x - L.x, y: q.y - L.y };
          g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(cur.x, cur.y); g.stroke();
          last = cur;
        }
        render();
      };
      const up = () => { g.globalCompositeOperation = 'source-over'; stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); ctx.dirty(); };
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
    }
  }

  function setTool(name) {
    tool = name;
    if (name !== 'crop') cropRect = null;
    for (const [k, b] of Object.entries(toolButtons)) b.classList.toggle('on', k === name);
    if (stage) stage.dataset.tool = name;
    render();
  }

  // ---------- Camadas: ações ----------

  function addLayer() {
    if (doc.layers.length >= MAX_LAYERS) return MO.toast('Chegou ao limite de camadas.');
    remember();
    doc.layers.splice(active + 1, 0, layer(`Camada ${doc.layers.length + 1}`, doc.w, doc.h));
    active++;
    changed();
  }
  function duplicateLayer() {
    if (doc.layers.length >= MAX_LAYERS) return MO.toast('Chegou ao limite de camadas.');
    remember();
    const L = doc.layers[active];
    doc.layers.splice(active + 1, 0, { ...L, id: uid(), name: L.name + ' (cópia)', adj: { ...L.adj }, text: L.text ? { ...L.text } : undefined, canvas: copyCanvas(L.canvas), x: L.x + 12, y: L.y + 12 });
    active++;
    changed();
  }
  function deleteLayer() {
    if (doc.layers.length < 2) return MO.toast('A imagem precisa de pelo menos uma camada.');
    remember();
    doc.layers.splice(active, 1);
    active = Math.max(0, active - 1);
    changed();
  }
  function moveLayer(d) {
    const j = active + d;
    if (j < 0 || j >= doc.layers.length) return;
    remember();
    [doc.layers[active], doc.layers[j]] = [doc.layers[j], doc.layers[active]];
    active = j;
    changed();
  }
  // Junta a camada ativa com a de baixo (com ajustes, opacidade e modo aplicados).
  function mergeDown() {
    if (active < 1) return MO.toast('Não há camada por baixo.');
    remember();
    const top = doc.layers[active], bottom = doc.layers[active - 1];
    const c = canvasOf(doc.w, doc.h);
    const g = c.getContext('2d');
    for (const L of [bottom, top]) {
      if (!L.visible) continue;
      g.save(); g.globalAlpha = L.opacity; g.globalCompositeOperation = L.blend; g.filter = filterOf(L.adj);
      g.drawImage(L.canvas, L.x, L.y); g.restore();
    }
    doc.layers.splice(active - 1, 2, { ...layer(bottom.name, doc.w, doc.h), canvas: c });
    active--;
    changed();
  }
  async function renameLayer(i) {
    const res = await MO.dialog({ title: 'Nome da camada', fields: [{ name: 'n', label: 'Nome', value: doc.layers[i].name }], okLabel: 'Guardar' });
    if (!res || !res.n.trim()) return;
    doc.layers[i].name = res.n.trim().slice(0, 40);
    changed();
  }

  async function addText(p) {
    const res = await textDialog({ value: '', size: Math.round(Math.max(24, doc.h / 14)), color: brush.color, font: 'Arial, sans-serif', bold: true, shadow: false });
    if (!res) return;
    remember();
    const L = { ...layer('Texto', 1, 1), kind: 'text', text: res, x: Math.round(p.x), y: Math.round(p.y) };
    paintText(L);
    doc.layers.splice(active + 1, 0, L);
    active++;
    setTool('move');
    changed();
  }

  async function editText() {
    const L = doc.layers[active];
    if (L.kind !== 'text') return MO.toast('Selecione uma camada de texto.');
    const res = await textDialog(L.text);
    if (!res) return;
    remember();
    L.text = res;
    paintText(L);
    changed();
  }

  function textDialog(t) {
    return new Promise((resolve) => {
      let out = null;
      const value = h('textarea', { rows: 3 }, t.value);
      const size = h('input', { type: 'number', min: 8, max: 600, value: t.size });
      const color = h('input', { type: 'color', value: t.color });
      const font = h('select', null, [['Arial, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'], ['"Courier New", monospace', 'Courier'], ['Impact, sans-serif', 'Impact'], ['"Segoe UI", sans-serif', 'Segoe UI']].map(([v, l]) => h('option', { value: v, selected: v === t.font || undefined }, l)));
      const bold = h('input', { type: 'checkbox', checked: t.bold || undefined });
      const shadow = h('input', { type: 'checkbox', checked: t.shadow || undefined });
      const dlg = h('dialog', { class: 'mo-dialog' }, h('form', { method: 'dialog' },
        h('h2', null, 'Texto'),
        h('label', null, h('span', null, 'Texto'), value),
        h('div', { class: 'img-row' }, h('label', null, h('span', null, 'Tamanho'), size), h('label', null, h('span', null, 'Cor'), color), h('label', null, h('span', null, 'Letra'), font)),
        h('label', { class: 'draw-check' }, bold, 'Negrito'), h('label', { class: 'draw-check' }, shadow, 'Sombra'),
        h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'), h('button', { type: 'submit', class: 'btn primary' }, 'OK'))));
      dlg.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        if (value.value.trim()) out = { value: value.value.slice(0, 500), size: clamp(Number(size.value) || 32, 8, 600), color: color.value, font: font.value, bold: bold.checked, shadow: shadow.checked };
        dlg.close();
      });
      dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
      document.body.append(dlg);
      dlg.showModal();
      value.focus();
    });
  }

  // ---------- Imagem: recortar, rodar, espelhar, redimensionar ----------

  function applyCrop() {
    if (!cropRect) return MO.toast('Escolha Recortar e arraste sobre a imagem.');
    const r = norm(cropRect);
    const x = Math.round(r.x), y = Math.round(r.y), w = Math.round(r.w), hh = Math.round(r.h);
    remember();
    doc.w = w; doc.h = hh;
    for (const L of doc.layers) { L.x -= x; L.y -= y; }
    cropRect = null;
    setTool('move');
    changed();
    fit();
  }

  function transformAll(fn, newW, newH) {
    remember();
    for (const L of doc.layers) {
      if (L.kind === 'text') { const p = fn.point(L.x + L.canvas.width / 2, L.y + L.canvas.height / 2); L.x = Math.round(p.x - L.canvas.width / 2); L.y = Math.round(p.y - L.canvas.height / 2); continue; }
      const full = canvasOf(doc.w, doc.h);
      full.getContext('2d').drawImage(L.canvas, L.x, L.y);
      const out = canvasOf(newW, newH);
      const g = out.getContext('2d');
      fn.draw(g, full);
      L.canvas = out; L.x = 0; L.y = 0;
    }
    doc.w = newW; doc.h = newH;
    changed();
  }
  const rotate = (dir) => { const W = doc.w, H = doc.h; transformAll({
    draw: (g, c) => { g.translate(dir > 0 ? H : 0, dir > 0 ? 0 : W); g.rotate(dir * Math.PI / 2); g.drawImage(c, 0, 0); },
    point: (x, y) => (dir > 0 ? { x: H - y, y: x } : { x: y, y: W - x })
  }, H, W); fit(); };
  const flip = (horizontal) => { const W = doc.w, H = doc.h; transformAll({
    draw: (g, c) => { g.translate(horizontal ? W : 0, horizontal ? 0 : H); g.scale(horizontal ? -1 : 1, horizontal ? 1 : -1); g.drawImage(c, 0, 0); },
    point: (x, y) => (horizontal ? { x: W - x, y } : { x, y: H - y })
  }, W, H); };

  async function resizeDialog() {
    const w = h('input', { type: 'number', min: 1, max: MAX_SIDE, value: doc.w });
    const hh = h('input', { type: 'number', min: 1, max: MAX_SIDE, value: doc.h });
    const keep = h('input', { type: 'checkbox', checked: true });
    const ratio = doc.w / doc.h;
    w.addEventListener('input', () => { if (keep.checked) hh.value = Math.max(1, Math.round(w.value / ratio)); });
    hh.addEventListener('input', () => { if (keep.checked) w.value = Math.max(1, Math.round(hh.value * ratio)); });
    const ok = await new Promise((resolve) => {
      let done = false;
      const dlg = h('dialog', { class: 'mo-dialog' }, h('form', { method: 'dialog' },
        h('h2', null, 'Tamanho da imagem'),
        h('div', { class: 'img-row' }, h('label', null, h('span', null, 'Largura (px)'), w), h('label', null, h('span', null, 'Altura (px)'), hh)),
        h('label', { class: 'draw-check' }, keep, 'Manter as proporções'),
        h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'), h('button', { type: 'submit', class: 'btn primary' }, 'Aplicar'))));
      dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done = true; dlg.close(); });
      dlg.addEventListener('close', () => { dlg.remove(); resolve(done); });
      document.body.append(dlg); dlg.showModal();
    });
    if (!ok) return;
    const nw = clamp(Math.round(w.value) || doc.w, 1, MAX_SIDE), nh = clamp(Math.round(hh.value) || doc.h, 1, MAX_SIDE);
    const kx = nw / doc.w, ky = nh / doc.h;
    remember();
    for (const L of doc.layers) {
      if (L.kind === 'text') { L.text.size = Math.max(8, Math.round(L.text.size * Math.min(kx, ky))); paintText(L); }
      else {
        const out = canvasOf(L.canvas.width * kx, L.canvas.height * ky);
        const g = out.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(L.canvas, 0, 0, out.width, out.height);
        L.canvas = out;
      }
      L.x = Math.round(L.x * kx); L.y = Math.round(L.y * ky);
    }
    doc.w = nw; doc.h = nh;
    changed();
    fit();
  }

  // Aplica os ajustes da camada nos píxeis (para depois continuar a editar a partir daí).
  function bakeAdjustments() {
    const L = doc.layers[active];
    if (L.kind !== 'raster') return MO.toast('Escolha uma camada de imagem.');
    if (filterOf(L.adj) === 'none') return MO.toast('Esta camada não tem ajustes.');
    remember();
    const out = canvasOf(L.canvas.width, L.canvas.height);
    const g = out.getContext('2d');
    g.filter = filterOf(L.adj);
    g.drawImage(L.canvas, 0, 0);
    L.canvas = out;
    L.adj = { ...ADJ };
    changed();
  }

  function fillLayer() {
    const L = doc.layers[active];
    if (L.kind !== 'raster') return MO.toast('Escolha uma camada de imagem.');
    remember();
    const g = L.canvas.getContext('2d');
    g.fillStyle = brush.color;
    g.fillRect(0, 0, L.canvas.width, L.canvas.height);
    changed();
  }

  // Remove um fundo de cor quase uniforme (por exemplo branco) a partir dos cantos.
  function removeBackground() {
    active = clamp(active, 0, doc.layers.length - 1);
    const L = doc.layers[active];
    if (L.kind !== 'raster') return MO.toast('Escolha uma camada de imagem.');
    remember();
    const c = L.canvas, g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data, w = c.width, hh = c.height;
    const corner = [0, (w - 1) * 4, (hh - 1) * w * 4, ((hh - 1) * w + w - 1) * 4].map((i) => [d[i], d[i + 1], d[i + 2]]);
    const ref = corner[0].map((_, k) => Math.round(corner.reduce((s, cc) => s + cc[k], 0) / 4));
    const tol = 42;
    const seen = new Uint8Array(w * hh);
    const stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (hh - 1) * w + x);
    for (let y = 0; y < hh; y++) stack.push(y * w, y * w + w - 1);
    let removed = 0;
    while (stack.length) {
      const p = stack.pop();
      if (seen[p]) continue;
      seen[p] = 1;
      const i = p * 4;
      if (Math.abs(d[i] - ref[0]) + Math.abs(d[i + 1] - ref[1]) + Math.abs(d[i + 2] - ref[2]) > tol * 3 || d[i + 3] === 0) continue;
      d[i + 3] = 0; removed++;
      const x = p % w, y = (p - x) / w;
      if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (y > 0) stack.push(p - w); if (y < hh - 1) stack.push(p + w);
    }
    g.putImageData(img, 0, 0);
    changed();
    MO.toast(removed ? 'Fundo removido. Exporte em PNG para manter a transparência.' : 'Não encontrei um fundo uniforme nos cantos.');
  }

  // ---------- Abrir e gravar ----------

  function fit() {
    if (!view || !doc) return;
    const k = Math.min((view.clientWidth - 48) / doc.w, (view.clientHeight - 48) / doc.h, 1);
    const pct = clamp(Math.floor(k * 10) * 10, 10, 200);
    if (zoomEl && zoomEl.setZoom) zoomEl.setZoom(Math.max(50, pct));
    zoom = Math.max(0.1, k);
    render();
  }

  const loadImage = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Não foi possível ler a imagem.')); i.src = src; });

  async function fromImage(img, name) {
    let w = img.naturalWidth, hh = img.naturalHeight;
    const k = Math.min(1, MAX_SIDE / Math.max(w, hh));
    w = Math.round(w * k); hh = Math.round(hh * k);
    const L = layer(name || 'Fundo', w, hh);
    L.canvas.getContext('2d').drawImage(img, 0, 0, w, hh);
    return { w, h: hh, layers: [L] };
  }

  async function importImage() {
    const picked = await MO.pickFile({ accept: 'image/png,image/jpeg,image/webp,image/gif', as: 'dataURL', maxBytes: 40 * 1024 * 1024 });
    if (!picked) return;
    const img = await loadImage(picked.content).catch((e) => { MO.toast(e.message); return null; });
    if (!img) return;
    remember();
    const k = Math.min(1, doc.w / img.naturalWidth, doc.h / img.naturalHeight);
    const L = layer(picked.name.replace(/\.[^.]+$/, '').slice(0, 30) || 'Imagem', img.naturalWidth * k, img.naturalHeight * k);
    L.canvas.getContext('2d').drawImage(img, 0, 0, L.canvas.width, L.canvas.height);
    L.x = Math.round((doc.w - L.canvas.width) / 2); L.y = Math.round((doc.h - L.canvas.height) / 2);
    doc.layers.splice(active + 1, 0, L);
    active++;
    changed();
  }

  async function exportBlob(type, quality) {
    const c = canvasOf(doc.w, doc.h);
    const g = c.getContext('2d');
    if (type !== 'image/png') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    const tmp = canvasOf(doc.w, doc.h);
    composite(tmp, 1, false);
    g.drawImage(tmp, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, type, quality));
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function newCanvasDialog() {
    const res = await MO.dialog({ title: 'Imagem nova', fields: [{ name: 'w', label: 'Largura (px)', type: 'number', value: 1920, min: 1, max: MAX_SIDE }, { name: 'h', label: 'Altura (px)', type: 'number', value: 1080, min: 1, max: MAX_SIDE }], okLabel: 'Criar' });
    if (!res) return;
    MO.modules.image.newDoc('custom', clamp(Number(res.w) || 1920, 1, MAX_SIDE), clamp(Number(res.h) || 1080, 1, MAX_SIDE));
    ctx.dirty();
  }

  // ---------- Friso ----------

  let colorInput;
  function buildRibbon() {
    const B = MO.bigButton;
    const I = MO.iconButton;
    const T = (key, icon, label, title) => (toolButtons[key] = B(icon, label, title, () => setTool(key)));
    colorInput = h('input', { type: 'color', value: brush.color, 'aria-label': 'Cor', title: 'Cor do pincel, do texto e do preenchimento' });
    colorInput.addEventListener('input', () => { brush.color = colorInput.value; });
    const size = h('input', { type: 'range', min: 1, max: 200, value: brush.size, 'aria-label': 'Tamanho do pincel', title: 'Tamanho do pincel' });
    size.addEventListener('input', () => { brush.size = Number(size.value); });
    const slider = (key, label, min, max) => {
      const input = h('input', { type: 'range', min, max, value: ADJ[key], 'data-adj': key, 'aria-label': label });
      // Guarda o estado no primeiro movimento de cada ajuste (rato ou teclado), para Ctrl+Z o anular.
      input.addEventListener('input', () => { if (!input.dataset.busy) { remember(); input.dataset.busy = '1'; } doc.layers[active].adj[key] = Number(input.value); render(); ctx.dirty(); });
      input.addEventListener('change', () => { delete input.dataset.busy; });
      input.addEventListener('dblclick', () => { remember(); doc.layers[active].adj[key] = ADJ[key]; changed(); });
      return h('label', { class: 'img-slider', title: 'Duplo clique para repor' }, h('span', null, label), input);
    };
    const opacity = h('input', { type: 'range', min: 0, max: 100, value: 100, 'data-opacity': '1', 'aria-label': 'Opacidade da camada' });
    opacity.addEventListener('input', () => { if (!opacity.dataset.busy) { remember(); opacity.dataset.busy = '1'; } doc.layers[active].opacity = Number(opacity.value) / 100; render(); ctx.dirty(); });
    opacity.addEventListener('change', () => { delete opacity.dataset.busy; });
    const blend = h('select', { 'data-blend': '1', 'aria-label': 'Modo de mistura', class: 'tool-select' }, [['source-over', 'Normal'], ['multiply', 'Multiplicar'], ['screen', 'Clarear'], ['overlay', 'Sobrepor'], ['darken', 'Escurecer'], ['lighten', 'Iluminar'], ['difference', 'Diferença'], ['color', 'Cor']].map(([v, l]) => h('option', { value: v }, l)));
    blend.addEventListener('change', () => { remember(); doc.layers[active].blend = blend.value; changed(); });
    const preset = h('select', { class: 'tool-select', 'aria-label': 'Filtro rápido' }, Object.entries(PRESETS).map(([k, [l]]) => h('option', { value: k }, l)));
    preset.addEventListener('change', () => { remember(); doc.layers[active].adj = { ...ADJ, ...PRESETS[preset.value][1] }; preset.value = 'none'; changed(); });
    adjBox = h('div', { class: 'img-adj' },
      h('label', { class: 'img-slider' }, h('span', null, 'Filtro rápido'), preset),
      slider('brightness', 'Brilho', 0, 200), slider('contrast', 'Contraste', 0, 200), slider('saturate', 'Saturação', 0, 250),
      slider('hue', 'Tom', -180, 180), slider('blur', 'Desfocar', 0, 30), slider('grayscale', 'Preto e branco', 0, 100), slider('sepia', 'Sépia', 0, 100), slider('invert', 'Inverter', 0, 100),
      h('label', { class: 'img-slider' }, h('span', null, 'Opacidade'), opacity),
      h('label', { class: 'img-slider' }, h('span', null, 'Mistura'), blend));
    layersBox = h('div', { class: 'img-layers', 'aria-label': 'Camadas' });
    return MO.ribbon([
      {
        label: 'Base',
        groups: [
          { label: 'Anular', rows: [[I('undo', 'Anular (Ctrl+Z)', undo), I('redo', 'Refazer (Ctrl+Y)', redo)]] },
          { label: 'Ferramentas', rows: [[T('move', 'cursor', 'Mover', 'Mover a camada ativa (V)'), T('brush', 'pen', 'Pincel', 'Pintar na camada (B)'), T('eraser', 'eraser', 'Borracha', 'Apagar na camada (E)')], [T('text', 'textBox', 'Texto', 'Clicar para escrever (T)'), T('crop', 'pageSetup', 'Recortar', 'Arrastar a área a manter (C)'), T('picker', 'fill', 'Conta-gotas', 'Escolher uma cor da imagem (I)')]] },
          { label: 'Cor e pincel', rows: [[colorInput, h('label', { class: 'img-slider' }, h('span', null, 'Tamanho'), size)], [MO.toolButton('Preencher camada', 'Pintar a camada inteira com a cor', fillLayer, 'wide')]] },
          { label: 'Camadas', rows: [[layersBox], [I('rowAdd', 'Nova camada', addLayer), I('duplicate', 'Duplicar camada', duplicateLayer), I('up', 'Subir camada', () => moveLayer(1)), I('down', 'Descer camada', () => moveLayer(-1)), I('merge', 'Juntar com a de baixo', mergeDown), I('trash', 'Eliminar camada', deleteLayer)], [MO.toolButton('Editar texto', 'Mudar o texto da camada de texto', editText, 'wide'), MO.toolButton('Inserir imagem', 'Acrescentar uma imagem como camada nova', importImage, 'wide')]] }
        ]
      },
      { label: 'Ajustes', groups: [{ label: 'Camada ativa', rows: [[adjBox], [MO.toolButton('Aplicar ajustes', 'Gravar os ajustes nos píxeis da camada', bakeAdjustments, 'wide')]] }] },
      {
        label: 'Imagem',
        groups: [
          { label: 'Recortar', rows: [[B('accept', 'Aplicar recorte', 'Recortar à área escolhida (Enter)', applyCrop)]] },
          { label: 'Rodar e espelhar', rows: [[B('rotateLeft', 'Rodar ←', 'Rodar 90° para a esquerda', () => rotate(-1)), B('rotateRight', 'Rodar →', 'Rodar 90° para a direita', () => rotate(1))], [MO.toolButton('Espelhar ↔', 'Espelhar na horizontal', () => flip(true), 'wide'), MO.toolButton('Espelhar ↕', 'Espelhar na vertical', () => flip(false), 'wide')]] },
          { label: 'Tamanho', rows: [[B('pageSetup', 'Redimensionar', 'Mudar a largura e a altura da imagem', resizeDialog), B('fileNew', 'Imagem nova', 'Criar uma imagem em branco com o tamanho que escolher', newCanvasDialog)]] },
          { label: 'Fundo', rows: [[B('sparkle', 'Remover fundo', 'Tornar transparente um fundo de cor uniforme (por exemplo branco)', removeBackground)]] }
        ]
      }
    ], () => ctx.file());
  }

  // ---------- Módulo ----------

  MO.modules.image = {
    id: 'image', label: 'Imagem', ext: 'moimg', filterName: 'Imagem MyOffice (com camadas)', defaultName: 'Imagem', noDrafts: true,

    init(container, context) {
      ctx = context;
      stage = h('canvas', { class: 'img-stage', 'data-tool': 'move' });
      view = h('div', { class: 'img-view' }, stage);
      statusEl = h('span', { class: 'status-text' });
      zoomEl = MO.zoomControl((k) => { zoom = k; render(); });
      container.append(buildRibbon(), view, h('div', { class: 'statusbar' }, statusEl, zoomEl));
      stage.addEventListener('pointerdown', onDown);
      view.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomEl.setZoom(clamp(Math.round(zoom * 10) * 10 + (e.deltaY < 0 ? 10 : -10), 10, 400)); }, { passive: false });
      // Colar uma imagem (Ctrl+V) cria uma camada nova.
      document.addEventListener('paste', async (e) => {
        if (!isActive() || !doc) return;
        const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((it) => it.kind === 'file' && it.type.startsWith('image/'));
        if (!item) return;
        e.preventDefault();
        const img = await loadImage(URL.createObjectURL(item.getAsFile())).catch(() => null);
        if (!img) return;
        remember();
        const L = layer('Colada', img.naturalWidth, img.naturalHeight);
        L.canvas.getContext('2d').drawImage(img, 0, 0);
        doc.layers.splice(active + 1, 0, L);
        active++;
        changed();
      });
      document.addEventListener('keydown', (e) => {
        // Nos campos de escrita os atalhos não se aplicam; nos deslizantes, caixas e cores sim.
        const typing = (e.target.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(e.target.type)) || ['TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
        if (!isActive() || typing || document.querySelector('dialog[open]')) return;
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
        else if (e.key === 'Enter' && cropRect) { e.preventDefault(); applyCrop(); }
        else if (e.key === 'Escape' && cropRect) { cropRect = null; render(); }
        else if (!mod && { v: 'move', b: 'brush', e: 'eraser', t: 'text', c: 'crop', i: 'picker' }[k]) setTool({ v: 'move', b: 'brush', e: 'eraser', t: 'text', c: 'crop', i: 'picker' }[k]);
        else if (e.key === '[') brush.size = Math.max(1, brush.size - 4);
        else if (e.key === ']') brush.size = Math.min(200, brush.size + 4);
      });
      setTool('move');
    },

    newDoc(template, w = 1600, hh = 1000) {
      if (template === 'social') { w = 1080; hh = 1080; }
      else if (template === 'banner') { w = 1500; hh = 500; }
      else if (template === 'a4') { w = 2480; hh = 3508; }
      const bg = layer('Fundo', w, hh);
      const g = bg.canvas.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, hh);
      doc = { w, h: hh, layers: [bg] };
      active = 0;
      undoStack = [];
      redoStack = [];
      cropRect = null;
      render();
      requestAnimationFrame(fit);
    },

    serialize() {
      return JSON.stringify({ format: 'myoffice-image', version: 1, w: doc.w, h: doc.h, layers: doc.layers.map((L) => ({ name: L.name, kind: L.kind, x: L.x, y: L.y, visible: L.visible, opacity: L.opacity, blend: L.blend, adj: L.adj, text: L.text, data: L.canvas.toDataURL('image/png') })) });
    },

    async load(content, ext) {
      if (ext && ext !== 'moimg') {
        const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
        const type = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[ext] || 'image/jpeg';
        const url = URL.createObjectURL(new Blob([bytes], { type }));
        try { doc = await fromImage(await loadImage(url), 'Fundo'); } finally { URL.revokeObjectURL(url); }
      } else {
        const data = JSON.parse(content);
        if (!data || data.format !== 'myoffice-image' || !Array.isArray(data.layers) || !data.layers.length) throw new Error('Formato inválido');
        const w = clamp(Math.round(Number(data.w)) || 1, 1, MAX_SIDE), hh = clamp(Math.round(Number(data.h)) || 1, 1, MAX_SIDE);
        const layers = [];
        for (const item of data.layers.slice(0, MAX_LAYERS)) {
          if (!item || typeof item.data !== 'string' || !/^data:image\/png;base64,/.test(item.data)) continue;
          const img = await loadImage(item.data).catch(() => null);
          if (!img) continue;
          const L = layer(String(item.name || 'Camada').slice(0, 40), img.naturalWidth, img.naturalHeight);
          L.canvas.getContext('2d').drawImage(img, 0, 0);
          L.x = Math.round(Number(item.x) || 0); L.y = Math.round(Number(item.y) || 0);
          L.visible = item.visible !== false;
          L.opacity = clamp(Number(item.opacity ?? 1), 0, 1);
          L.blend = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'difference', 'color'].includes(item.blend) ? item.blend : 'source-over';
          for (const k of Object.keys(ADJ)) if (Number.isFinite(item.adj && item.adj[k])) L.adj[k] = item.adj[k];
          if (item.kind === 'text' && item.text && typeof item.text.value === 'string') {
            L.kind = 'text';
            L.text = { value: item.text.value.slice(0, 500), size: clamp(Number(item.text.size) || 32, 8, 600), color: MO.HEX.test(item.text.color) ? item.text.color : '#000000', font: String(item.text.font || 'Arial, sans-serif').slice(0, 60), bold: Boolean(item.text.bold), shadow: Boolean(item.text.shadow) };
          }
          layers.push(L);
        }
        if (!layers.length) throw new Error('A imagem não tem camadas válidas.');
        doc = { w, h: hh, layers };
      }
      active = doc.layers.length - 1;
      undoStack = [];
      redoStack = [];
      cropRect = null;
      render();
      requestAnimationFrame(fit);
    },

    exports: [
      { label: 'Imagem PNG (com transparência)', ext: 'png', filterName: 'Imagem PNG', mime: 'image/png', get: () => exportBlob('image/png') },
      { label: 'Imagem JPEG (fotografias)', ext: 'jpg', filterName: 'Imagem JPEG', mime: 'image/jpeg', get: () => exportBlob('image/jpeg', 0.92) },
      { label: 'Imagem WebP (web, mais leve)', ext: 'webp', filterName: 'Imagem WebP', mime: 'image/webp', get: () => exportBlob('image/webp', 0.9) }
    ],

    print() {
      const c = canvasOf(doc.w, doc.h);
      composite(c, 1, false);
      const node = h('div', { class: 'img-print' }, h('img', { src: c.toDataURL('image/png'), alt: '' }));
      return { node, page: doc.w > doc.h ? 'A4 landscape' : 'A4 portrait', margin: '10mm' };
    },

    _debug: { doc: () => doc, active: () => active, setTool, crop: (r) => { cropRect = r; applyCrop(); }, rotate, flip, removeBackground, mergeDown, addText: (t, x, y, o = {}) => { const L = { ...layer('Texto', 1, 1), kind: 'text', text: { value: t, size: 40, color: '#000000', font: 'Arial, sans-serif', bold: true, shadow: false, ...o }, x, y }; paintText(L); doc.layers.push(L); active = doc.layers.length - 1; render(); }, pixel: (x, y) => { const c = canvasOf(doc.w, doc.h); composite(c, 1, false); return [...c.getContext('2d').getImageData(x, y, 1, 1).data]; } },

    show() { if (doc) requestAnimationFrame(fit); }
  };
})();
