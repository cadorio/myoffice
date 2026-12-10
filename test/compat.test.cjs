'use strict';
// Compatibilidade com ficheiros do Microsoft Office: estruturas que o Word, o Excel e o PowerPoint
// gravam (ver tools/make-compat-fixtures.py). Os valores esperados das fórmulas foram calculados pelo LibreOffice.
// Requer o Playwright com o Chromium.
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const APP = pathToFileURL(path.join(__dirname, '..', 'src', 'index.html')).href;
const fixture = (name) => [...fs.readFileSync(path.join(__dirname, 'fixtures', 'compat', name))];
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (e) { results.push(['FALHOU', name, e]); }
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP);

  await test('Excel: fórmulas partilhadas, tabelas, nomes definidos e funções recentes', async () => {
    const out = await page.evaluate((bytes) => {
      const book = MO.OOXML.importXlsx(new Uint8Array(bytes), 100000, 256);
      const byName = {};
      for (const s of book.sheets) byName[s.name.toLowerCase()] = s.cells;
      const sh = book.sheets[0];
      const vals = MO.Formula.compute(sh.cells, 100000, 256, byName);
      const v = (a) => { const x = vals.get(a); return x && x.code ? x.code : x; };
      const f = (a) => (sh.cells[a] || {}).v;
      return { names: book.sheets.map((s) => s.name), D2: v('D2'), D6: v('D6'), fD4: f('D4'), F8: v('F8'), G8: v('G8'), H8: v('H8'), I8: v('I8'), J8: v('J8'), K8: v('K8'), L8: v('L8'), fI8: f('I8'), B13: v('B13'), C13: v('C13'), fC13: f('C13') };
    }, fixture('excel.xlsx'));
    assert.deepEqual(out.names, ['Vendas 2026', 'Outra folha']);
    assert.equal(out.D2, 15);
    assert.equal(out.D6, 10);
    assert.equal(out.fD4, '=B4*C4');
    assert.equal(out.F8, 59.5);
    assert.equal(out.G8, 59.5);
    assert.ok(Math.abs(out.H8 - 13.685) < 1e-9, String(out.H8));
    assert.equal(out.I8, 'alto');
    assert.equal(out.fI8, '=IFS(F8>50,"alto",TRUE,"baixo")');
    assert.equal(out.J8, 6.5);
    assert.equal(out.K8, 60);
    assert.equal(out.L8, 20);
    assert.equal(out.B13, 8);
    assert.equal(out.C13, 5);
    assert.equal(out.fC13, '=$A$10+A13');
  });

  await test('Word: caixas de texto, equações, notas de fim, campos, tabelas encaixadas e cabeçalhos', async () => {
    const r = await page.evaluate((bytes) => MO.OOXML.importDocx(new Uint8Array(bytes)), fixture('word.docx'));
    const text = r.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(r.html, /<h1>Capítulo 1 — Introdução<\/h1>/);
    assert.equal((text.match(/Texto dentro da caixa/g) || []).length, 1, 'a caixa de texto aparece uma só vez');
    assert.match(r.html, /<div class="mo-box"><p>Texto dentro da caixa<\/p><\/div>/);
    assert.match(text, /x=\(-b±√\(b²-4ac\)\)\/\(2a\)/);
    assert.match(r.html, /<a href="https:\/\/www\.ine\.pt\/">o site do INE<\/a>/);
    assert.equal(r.notes.e1, 'Fonte: inquérito de 2025.');
    assert.match(r.html, /data-id="e1"/);
    for (const t of ['Introdução ao estudo', 'Interior 1', 'Interior 2', 'Depois', 'Linha protegida', 'Célula protegida']) assert.ok(text.includes(t), t);
    assert.match(r.html, /<td>Antes<table>/);
    assert.match(r.html, /<b>Importante<\/b> e α = 0,05/);
    assert.equal(r.header, 'Cabeçalho normal');
    // Abre no Texto, exporta para DOCX e volta a abrir: o texto mantém-se.
    const back = await page.evaluate(async (bytes) => {
      MO.ensureModule('writer');
      MO.modules.writer.load(new Uint8Array(bytes), 'docx');
      const out = MO.modules.writer.exports.find((e) => e.ext === 'docx').get();
      const again = MO.OOXML.importDocx(out);
      return { html: again.html, notes: again.notes };
    }, fixture('word.docx'));
    const t2 = back.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const t of ['Capítulo 1', 'Texto dentro da caixa', 'b²-4ac', 'o site do INE', 'Interior 2', 'Célula protegida', 'α = 0,05']) assert.ok(t2.includes(t), 'depois de exportar: ' + t);
    assert.ok(Object.values(back.notes).includes('Fonte: inquérito de 2025.'));
  });

  await test('PowerPoint: grupos, SmartArt, gráficos nativos e AlternateContent', async () => {
    const r = await page.evaluate(async (bytes) => {
      const slides = MO.OOXML.importPptx(new Uint8Array(bytes));
      const els = slides[0].els.map((e) => ({ type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, text: (e.html || '').replace(/<[^>]+>/g, ''), fill: e.fill, color: e.color, chart: e.chart }));
      // Nos Diapositivos, o gráfico passa a imagem.
      MO.ensureModule('slides');
      MO.modules.slides.load(new Uint8Array(bytes), 'pptx');
      await MO.modules.slides.chartsReady();
      const saved = JSON.parse(MO.modules.slides.serialize());
      const img = saved.slides[0].els.find((e) => e.type === 'image');
      return { els, imgLen: img ? img.src.length : 0, hasChartProp: saved.slides[0].els.some((e) => 'chart' in e) };
    }, fixture('powerpoint.pptx'));
    const find = (t) => r.els.find((e) => e.text === t);
    // Grupo à escala: a caixa (1000, 1000) no espaço do grupo fica em 72 × 264 px no diapositivo.
    const g = find('Dentro do grupo');
    assert.ok(g, 'texto do grupo');
    assert.deepEqual([g.x, g.y, g.w, g.h], [72, 264, 48, 24]);
    // SmartArt: as três etapas, com a posição relativa ao quadro do diagrama.
    const steps = ['Recolher dados', 'Analisar', 'Concluir'].map(find);
    assert.ok(steps.every(Boolean), 'texto do SmartArt');
    assert.deepEqual(steps.map((e) => [e.x, e.y]), [[48, 372], [178, 372], [307, 372]]);
    // Cor do preenchimento e do texto vindas do estilo da forma (accent1 e lt1 do tema).
    assert.equal(r.els.filter((e) => e.type === 'rect' && e.fill === '#4f81bd').length, 3);
    assert.ok(steps.every((e) => e.color === '#ffffff'), steps.map((e) => e.color).join());
    // Forma em AlternateContent: uma só vez.
    assert.equal(r.els.filter((e) => e.text === 'Forma em AlternateContent').length, 1);
    // Gráfico nativo: dados lidos da cache do próprio gráfico.
    const chart = r.els.find((e) => e.chart);
    assert.ok(chart, 'gráfico');
    assert.equal(chart.chart.type, 'column');
    assert.equal(chart.chart.title, 'Vendas por região');
    assert.deepEqual(chart.chart.categories, ['Norte', 'Centro', 'Sul']);
    assert.deepEqual(chart.chart.series.map((x) => [x.name, ...x.values]), [['2025', 12, 30, 18], ['2026', 15, 28, 25]]);
    assert.ok(r.imgLen > 5000, 'o gráfico foi desenhado (' + r.imgLen + ')');
    assert.equal(r.hasChartProp, false);
  });

  await browser.close();
  if (errors.length) results.push(['FALHOU', 'Sem erros na página', new Error(errors.join('\n'))]);
  for (const [s, n, e] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${e ? '\n  ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n  ') : ''}`);
  const bad = results.filter((r) => r[0] !== 'ok').length;
  console.log(bad ? `${bad} de ${results.length} testes de compatibilidade falharam.` : `${results.length} de ${results.length} testes de compatibilidade passaram.`);
  process.exit(bad ? 1 : 0);
})();
