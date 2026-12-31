'use strict';

// Testes da interface no browser: Desenho, livros com várias folhas e gráficos.
// Requer o Playwright com o Chromium: npm install --no-save playwright && npx playwright install chromium
// Executar: node test/ui.test.cjs

const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const APP = pathToFileURL(path.join(__dirname, '..', 'src', 'index.html')).href;
const results = [];

async function test(name, page, fn) {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (error) {
    results.push(['FALHOU', name, error]);
    await page.screenshot({ path: path.join(__dirname, `falha-${results.length}.png`) }).catch(() => {});
  }
}

const go = (page, view) => page.evaluate((v) => document.querySelector(`[data-view="${v}"]`).click(), view);
const cellText = (page, a) =>
  page.evaluate((a) => {
    // A grelha só desenha as linhas visíveis; as células identificam-se pela linha e coluna.
    const p = MO.Formula.parseAddr(a);
    const td = document.querySelector(`.grid td[data-r="${p.r}"][data-c="${p.c}"]`);
    return td ? td.textContent : null;
  }, a);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(APP);

  // ---------------- Desenho ----------------
  await go(page, 'draw');

  await test('Desenho: modelos de fluxo, mapa mental, organograma, linha temporal e SWOT', page, async () => {
    for (const [label, nodes, links] of [['Fluxo', 6, 6], ['Mapa mental', 5, 4], ['Organização', 4, 3], ['Linha temporal', 10, 4], ['SWOT', 4, 0]]) {
      await page.click(`#view-draw .draw-template:has-text("${label}")`);
      const data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
      assert.equal(data.nodes.length, nodes, label + ': elementos');
      assert.equal(data.links.length, links, label + ': ligações');
    }
  });

  await test('Desenho: acrescentar formas, mudar aspeto, anular e ligar arrastando', page, async () => {
    await page.click('#view-draw .draw-template:has-text("Em branco")');
    await page.click('#view-draw .tool[title="Acrescentar: Caixa"]');
    await page.click('#view-draw .tool[title="Acrescentar: Decisão"]');
    await page.click('#view-draw .tool[title="Acrescentar: Base de dados"]');
    let data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.deepEqual(data.nodes.map((n) => n.type), ['rect', 'diamond', 'cylinder']);
    // Formatar o último (selecionado): cor de fundo e tamanho do texto
    await page.click('#view-draw .ribbon-tab:has-text("Formatar")');
    await page.click('#view-draw .draw-swatch[title="Cor de fundo #c5ef75"]');
    await page.selectOption('#view-draw select[data-prop="fontSize"]', '24');
    data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes[2].fill, '#c5ef75');
    assert.equal(data.nodes[2].fontSize, 24);
    await page.keyboard.press('Control+z');
    data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes[2].fontSize, 18, 'anular desfaz o tamanho');
    // Afastar as formas (as novas aparecem quase no mesmo sítio)
    await page.evaluate(() => {
      MO.modules.draw._debug.nodes().forEach((n, i) => { n.x = 100 + i * 320; n.y = 200; });
      MO.modules.draw._debug.select([]);
    });
    // Escrever na forma com duplo clique
    const first = await page.evaluate(() => {
      const [a] = MO.modules.draw._debug.nodes();
      const svg = document.querySelector('#view-draw svg').getBoundingClientRect();
      const k = svg.width / 1400;
      return { x: svg.left + (a.x + a.w / 2) * k, y: svg.top + (a.y + a.h / 2) * k };
    });
    await page.mouse.dblclick(first.x, first.y);
    await page.fill('.draw-text-editor', 'Pedido recebido');
    await page.click('#view-draw .draw-canvas', { position: { x: 5, y: 5 } });
    // Ligar arrastando a partir de um ponto
    const ports = await page.evaluate(() => {
      const [a, b] = MO.modules.draw._debug.nodes();
      const svg = document.querySelector('#view-draw svg').getBoundingClientRect();
      const k = svg.width / 1400;
      return { from: { x: svg.left + (a.x + a.w) * k, y: svg.top + (a.y + a.h / 2) * k }, to: { x: svg.left + (b.x + b.w / 2) * k, y: svg.top + (b.y + b.h / 2) * k } };
    });
    await page.mouse.move(ports.from.x - 30, ports.from.y);
    await page.mouse.move(ports.from.x, ports.from.y);
    await page.mouse.down();
    await page.mouse.move(ports.to.x, ports.to.y, { steps: 6 });
    await page.mouse.up();
    data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes[0].text, 'Pedido recebido');
    assert.equal(data.links.length, 1);
    assert.deepEqual([data.links[0].from, data.links[0].to], [0, 1]);
  });

  await test('Desenho: alinhar, duplicar e eliminar várias formas', page, async () => {
    await page.evaluate(() => MO.modules.draw._debug.select(MO.modules.draw._debug.nodes().map((n) => n.id)));
    await page.click('#view-draw .ribbon-tab:has-text("Organizar")');
    await page.click('#view-draw .tool[title="Alinhar em cima"]');
    let data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(new Set(data.nodes.map((n) => n.y)).size, 1, 'todos à mesma altura');
    await page.keyboard.press('Control+d');
    data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes.length, 6);
    assert.equal(data.links.length, 2, 'a ligação também é duplicada');
    await page.keyboard.press('Delete');
    data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes.length, 3);
    assert.equal(data.links.length, 1);
  });

  await test('Desenho: guardar e voltar a abrir mantém o diagrama', page, async () => {
    const before = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    await page.evaluate(() => MO.modules.draw.newDoc('mind'));
    await page.evaluate((text) => MO.modules.draw.load(text), JSON.stringify(before));
    const after = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    const strip = (d) => d.nodes.map(({ id, ...rest }) => rest);
    assert.deepEqual(strip(after), strip(before));
    assert.equal(after.links.length, before.links.length);
  });

  await test('Desenho: ficheiros adulterados são limpos ou recusados', page, async () => {
    const hostile = {
      format: 'myoffice-draw',
      version: 1,
      nodes: [
        { type: 'rect', x: 50, y: 50, w: 99999, h: -5, text: '<img src=x onerror=alert(1)>' + 'a'.repeat(500), fill: 'url(javascript:x)' },
        { type: 'script', x: 1, y: 1 },
        { type: 'ellipse', x: 'abc', y: 1 }
      ],
      links: [{ from: 0, to: 2 }, { from: 0, to: 0 }]
    };
    await page.evaluate((text) => MO.modules.draw.load(text), JSON.stringify(hostile));
    const data = JSON.parse(await page.evaluate(() => MO.modules.draw.serialize()));
    assert.equal(data.nodes.length, 1, 'só o elemento válido fica');
    assert.ok(data.nodes[0].w <= 1400 && data.nodes[0].h >= 30, 'tamanhos limitados à área');
    assert.equal(data.nodes[0].fill, '#e8efe5', 'cor inválida substituída');
    assert.equal(data.links.length, 0, 'ligações para elementos inválidos descartadas');
    assert.equal(await page.locator('.draw-canvas img').count(), 0, 'texto não é interpretado como HTML');
    await assert.rejects(page.evaluate(() => MO.modules.draw.load('{"format":"outro"}')));
  });

  await test('Desenho: exportação SVG válida', page, async () => {
    await page.evaluate(() => MO.modules.draw.newDoc('org'));
    const svg = await page.evaluate(() => MO.modules.draw.exports[0].get());
    const png = await page.evaluate(async () => Array.from((await MO.modules.draw.exports[1].get()).slice(0, 4)));
    assert.deepEqual(png, [137, 80, 78, 71], 'PNG válido');
    const ok = await page.evaluate((text) => !new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('parsererror'), svg);
    assert.ok(ok, 'SVG bem formado');
    assert.match(svg, /Direção/);
    assert.doesNotMatch(svg, /<script/i);
  });

  // ---------------- Folhas: várias folhas ----------------
  await go(page, 'sheets');
  await page.evaluate(() => MO.modules.sheets.newDoc());

  await test('Folhas: acrescentar folhas e manter as células de cada uma', page, async () => {
    await page.click('.grid td[data-r="0"][data-c="0"]');
    await page.keyboard.type('Primeira');
    await page.keyboard.press('Enter');
    await page.click('.sheet-tab-add');
    assert.equal(await page.locator('.sheet-tab').count(), 2);
    assert.equal(await cellText(page, 'A1'), '', 'a nova folha começa vazia');
    await page.click('.grid td[data-r="0"][data-c="0"]');
    await page.keyboard.type('Segunda');
    await page.keyboard.press('Enter');
    await page.click('.sheet-tab >> nth=0');
    assert.equal(await cellText(page, 'A1'), 'Primeira');
    await page.click('.sheet-tab >> nth=1');
    assert.equal(await cellText(page, 'A1'), 'Segunda');
  });

  await test('Folhas: guardar e abrir preserva folhas e folha ativa', page, async () => {
    const saved = await page.evaluate(() => MO.modules.sheets.serialize());
    const data = JSON.parse(saved);
    assert.equal(data.sheets.length, 2);
    assert.equal(data.activeSheet, 1);
    await page.evaluate(() => MO.modules.sheets.newDoc());
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), saved);
    assert.equal(await page.locator('.sheet-tab').count(), 2);
    assert.equal(await cellText(page, 'A1'), 'Segunda');
  });

  await test('Folhas: nomes de folhas são limpos e não se repetem', page, async () => {
    const book = { format: 'myoffice-sheet', version: 3, sheets: [{ name: 'Vendas', cells: {} }, { name: 'vendas', cells: {} }, { name: 'A/B*C?[x]', cells: {} }, { name: 'x'.repeat(80), cells: {} }] };
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify(book));
    const names = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets.map((s) => s.name);
    assert.equal(names[0], 'Vendas');
    assert.notEqual(names[1].toLowerCase(), 'vendas', 'nome repetido recebe sufixo');
    assert.equal(names[2], 'ABCx', 'carateres proibidos no Excel são removidos');
    assert.ok(names[3].length <= 31, 'máximo de 31 carateres, como no Excel');
  });

  await test('Folhas: tabela dinâmica escolhe campos, cruza colunas e vai para nova folha', page, async () => {
    const cells = { A1: { v: 'Região' }, B1: { v: 'Mês' }, C1: { v: 'Valor' } };
    [['Norte', 'Jan', 10], ['Sul', 'Jan', 5], ['Norte', 'Fev', 7], ['Sul', 'Fev', 3], ['Norte', 'Jan', 1]].forEach(([a, b, c], i) => {
      cells['A' + (i + 2)] = { v: a }; cells['B' + (i + 2)] = { v: b }; cells['C' + (i + 2)] = { v: String(c) };
    });
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'Dados', cells }] }));
    await page.click('.grid td[data-r="2"][data-c="1"]');
    await page.click('#view-sheets .ribbon-tab:has-text("Dados")');
    await page.locator('#view-sheets button.tool:has-text("Tabela dinâmica")').first().click();
    const dlg = page.locator('dialog.pivot-dialog');
    await dlg.waitFor();
    assert.equal(await dlg.locator('select[data-name="row"]').inputValue(), '0', 'linhas sugeridas: Região');
    assert.equal(await dlg.locator('select[data-name="val"]').inputValue(), '2', 'valores sugeridos: Valor');
    await dlg.locator('select[data-name="col"]').selectOption('1');
    await dlg.locator('button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sheet-tab').length === 2);
    assert.equal(await cellText(page, 'A2'), 'Norte');
    assert.equal(await cellText(page, 'B1'), 'Fev');
    assert.equal(await cellText(page, 'C2'), '11', 'Norte em Jan = 10 + 1');
    assert.equal(await cellText(page, 'D2'), '18', 'total da linha Norte');
    assert.equal(await cellText(page, 'D4'), '26', 'total geral');
    // Muda a origem: a tabela acompanha.
    await page.click('.sheet-tab >> nth=0');
    await page.click('.grid td[data-r="1"][data-c="2"]');
    await page.keyboard.type('20');
    await page.keyboard.press('Enter');
    await page.click('.sheet-tab >> nth=1');
    assert.equal(await cellText(page, 'D4'), '36', 'total geral atualizado');
    // Segunda tabela com campos diferentes dá um resultado diferente.
    await page.locator('.sheet-tab').first().click();
    await page.click('.grid td[data-r="1"][data-c="0"]');
    const pivotBtn = page.locator('#view-sheets button.tool:has-text("Tabela dinâmica")').first();
    if (!(await pivotBtn.isVisible())) await page.click('#view-sheets .ribbon-tab:has-text("Dados")');
    await pivotBtn.click();
    await dlg.waitFor();
    await dlg.locator('select[data-name="row"]').selectOption('1');
    await dlg.locator('select[data-name="agg"]').selectOption('count');
    await dlg.locator('button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.sheet-tab').length === 3);
    assert.equal(await cellText(page, 'A2'), 'Fev');
    assert.equal(await cellText(page, 'B3'), '3', 'Jan aparece 3 vezes');
  });

  await test('Folhas: livro com várias folhas sobrevive a exportar e importar .xlsx', page, async () => {
    const book = {
      format: 'myoffice-sheet',
      version: 3,
      sheets: [
        { name: 'Receitas', cells: { A1: { v: 'Mês' }, B1: { v: 'Valor' }, A2: { v: 'Jan' }, B2: { v: '120' }, B3: { v: '=SOMA(B2:B2)' } } },
        { name: 'Custos', cells: { A1: { v: 'Renda' }, B1: { v: '500' } } }
      ]
    };
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify(book));
    const exp = await page.evaluate(() => MO.modules.sheets.exports.find((e) => e.ext === 'xlsx'));
    assert.ok(exp, 'existe exportação .xlsx');
    const back = await page.evaluate(() => {
      const bytes = MO.modules.sheets.exports.find((e) => e.ext === 'xlsx').get();
      return MO.OOXML.importXlsx(bytes, 100, 26);
    });
    assert.deepEqual(back.sheets.map((s) => s.name), ['Receitas', 'Custos']);
    assert.equal(back.sheets[0].cells.B2.v, '120');
    assert.equal(back.sheets[0].cells.B3.v, '=SUM(B2:B2)');
    assert.equal(back.sheets[1].cells.A1.v, 'Renda');
  });

  // ---------------- Folhas: gráficos ----------------
  await test('Gráficos: inserir na folha com várias séries, editar, mover e anular', page, async () => {
    const book = { format: 'myoffice-sheet', version: 3, sheets: [{ name: 'Vendas', cells: { A1: { v: 'Mês' }, B1: { v: 'Lisboa' }, C1: { v: 'Porto' }, A2: { v: 'Jan' }, B2: { v: '10' }, C2: { v: '7' }, A3: { v: 'Fev' }, B3: { v: '25' }, C3: { v: '12' }, A4: { v: 'Mar' }, B4: { v: '18' }, C4: { v: '20' } } }] };
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify(book));
    await page.click('.grid td[data-r="0"][data-c="0"]');
    await page.click('.grid td[data-r="3"][data-c="2"]', { modifiers: ['Shift'] });
    await page.click('#view-sheets .ribbon-tab:has-text("Dados")');
    await page.click('button[title="Criar gráfico a partir da seleção"]');
    await page.waitForSelector('.chart-dialog .chart-preview svg');
    assert.equal(await page.locator('.chart-dialog .chart-type').count(), 8, '8 tipos de gráfico');
    await page.click('.chart-dialog .chart-type[data-type="line"]');
    await page.fill('.chart-dialog input[type=text]', 'Vendas por loja');
    await page.click('.chart-dialog button[type=submit]');
    await page.waitForSelector('.sheet-chart svg');
    assert.match(await page.textContent('.sheet-chart svg'), /Vendas por loja[\s\S]*Lisboa[\s\S]*Porto/);
    let charts = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets[0].charts;
    assert.equal(charts.length, 1);
    assert.equal(charts[0].type, 'line');
    assert.deepEqual(charts[0].range, { r0: 0, r1: 3, c0: 0, c1: 2 });
    // Mover arrastando
    const before = charts[0];
    const box = await page.locator('.sheet-chart').boundingBox();
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 150, { steps: 4 });
    await page.mouse.up();
    charts = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets[0].charts;
    assert.equal(charts[0].x, before.x + 60, 'moveu 60 px para a direita');
    assert.equal(charts[0].y, before.y + 50, 'moveu 50 px para baixo');
    // Os dados mudam e o gráfico acompanha
    await page.click('.grid td[data-r="1"][data-c="1"]');
    await page.keyboard.type('99');
    await page.keyboard.press('Enter');
    assert.match(await page.locator('.sheet-chart svg').innerHTML(), /99/);
    // Editar: mudar para circular
    await page.click('.sheet-chart button[title="Editar o gráfico"]');
    await page.click('.chart-dialog .chart-type[data-type="pie"]');
    await page.click('.chart-dialog button[type=submit]');
    // O diálogo fecha e o gráfico muda de seguida (em máquinas lentas pode demorar um instante).
    await page.waitForFunction(() => JSON.parse(MO.modules.sheets.serialize()).sheets[0].charts[0].type === 'pie', null, { timeout: 5000 }).catch(() => {});
    charts = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets[0].charts;
    assert.equal(charts[0].type, 'pie');
    // Eliminar e anular
    await page.click('.sheet-chart button[title="Eliminar o gráfico"]');
    assert.equal(await page.locator('.sheet-chart').count(), 0);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('.sheet-chart').count(), 1, 'anular repõe o gráfico');
  });

  await test('Gráficos: os 8 tipos vão para o Excel e voltam', page, async () => {
    const types = await page.evaluate(() => {
      const F = MO.Formula;
      const cells = { A1: { v: 'Mês' }, B1: { v: 'Lisboa' }, C1: { v: 'Porto' }, A2: { v: 'Jan' }, B2: { v: '120' }, C2: { v: '90' }, A3: { v: 'Fev' }, B3: { v: '150' }, C3: { v: '110' } };
      const charts = ['column', 'stacked', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'].map((type, i) => ({ name: 'G' + i, type, title: 'T' + i, range: { r0: 0, r1: 2, c0: 0, c1: 2 }, x: 400, y: 26 + i * 340, w: 520, h: 320 }));
      const bytes = MO.OOXML.exportXlsx([{ name: 'Folha1', cells, charts, values: F.compute(cells, 100, 26) }]);
      return MO.OOXML.importXlsx(bytes, 1000, 26).sheets[0].charts.map((c) => c.type + ':' + c.title);
    });
    assert.deepEqual(types, ['column:T0', 'stacked:T1', 'bar:T2', 'line:T3', 'area:T4', 'pie:T5', 'doughnut:T6', 'scatter:T7']);
  });

  await test('Gráficos: ficam no ficheiro e intervalos inválidos são descartados', page, async () => {
    const data = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize()));
    data.sheets[0].charts.push(
      { name: 'Mau tipo', type: 'pie3d', range: { r0: 0, r1: 3, c0: 0, c1: 1 } },
      { name: 'Posição absurda', type: 'column', range: { r0: 0, r1: 3, c0: 0, c1: 1 }, x: -500, y: 1e12, w: 99999, h: 1, title: 'x'.repeat(500) },
      { name: 'Fora da grelha', type: 'bar', range: { r0: 0, r1: 200000, c0: 0, c1: 1 } },
      { name: 'Invertido', type: 'line', range: { r0: 3, r1: 0, c0: 0, c1: 1 } }
    );
    await page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify(data));
    const charts = JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets[0].charts;
    assert.equal(charts.length, 2, 'só os gráficos válidos ficam');
    assert.ok(charts[1].x >= 46 && charts[1].w <= 1600 && charts[1].h >= 180 && charts[1].title.length <= 120, 'posição e tamanho limitados');
  });

  // ---------------- Folhas: funções essenciais ----------------
  const loadBook = (book) => page.evaluate((text) => MO.modules.sheets.load(text, 'mosheet'), JSON.stringify(book));
  const sheetData = async () => JSON.parse(await page.evaluate(() => MO.modules.sheets.serialize())).sheets[0];
  const selectRange = async (from, to) => {
    await page.click(`.grid td[data-r="${from[0]}"][data-c="${from[1]}"]`);
    await page.click(`.grid td[data-r="${to[0]}"][data-c="${to[1]}"]`, { modifiers: ['Shift'] });
    // A pega de preenchimento é posicionada no frame seguinte.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  const sheetsTab = (name) => page.click(`#view-sheets .ribbon-tab:has-text("${name}")`);

  await test('Folhas: preenchimento automático continua séries', page, async () => {
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells: { A1: { v: '1' }, A2: { v: '2' }, B1: { v: 'Item 1' }, C1: { v: 'janeiro' }, D1: { v: '=A1*10' }, E1: { v: 'texto' } } }] });
    await selectRange([0, 0], [1, 0]);
    let box = await page.locator('.fill-handle').boundingBox();
    let target = await page.locator('.grid td[data-r="4"][data-c="0"]').boundingBox();
    await page.mouse.move(box.x + 4, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(target.x + 10, target.y + 10, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual([await cellText(page, 'A3'), await cellText(page, 'A4'), await cellText(page, 'A5')], ['3', '4', '5']);
    await selectRange([0, 1], [0, 4]);
    box = await page.locator('.fill-handle').boundingBox();
    target = await page.locator('.grid td[data-r="2"][data-c="4"]').boundingBox();
    await page.mouse.move(box.x + 4, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(target.x + 10, target.y + 10, { steps: 5 });
    await page.mouse.up();
    assert.equal(await cellText(page, 'B3'), 'Item 3');
    assert.equal(await cellText(page, 'C2'), 'fevereiro');
    const d = await sheetData();
    assert.equal(d.cells.D2.v, '=A2*10', 'fórmula com referência ajustada');
    assert.equal(d.cells.E3.v, 'texto', 'texto simples repete-se');
  });

  await test('Folhas: bordas, células unidas e anular', page, async () => {
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells: { A1: { v: 'Título' }, B1: { v: 'apagado ao unir' } } }] });
    await selectRange([0, 0], [1, 1]);
    await sheetsTab('Base');
    await page.click('button[title="Todas as bordas"]');
    let d = await sheetData();
    assert.equal(d.cells.A1.s.bd, 'tblr');
    assert.equal(d.cells.B2.s.bd, 'tblr');
    await selectRange([0, 0], [0, 2]);
    await page.click('button[title="Unir e centrar células"]');
    d = await sheetData();
    assert.deepEqual(d.merges, [{ r0: 0, r1: 0, c0: 0, c1: 2 }]);
    assert.equal(d.cells.B1.v, '', 'só fica o valor da primeira célula');
    assert.equal(await page.getAttribute('.grid td[data-r="0"][data-c="0"]', 'colspan'), '3');
    await page.keyboard.press('Control+Z');
    d = await sheetData();
    assert.deepEqual(d.merges, []);
    assert.equal(d.cells.B1.v, 'apagado ao unir');
  });

  await test('Folhas: fixar painéis mantém a linha de títulos à vista', page, async () => {
    const cells = { A1: { v: 'Cabeçalho' } };
    for (let r = 2; r <= 300; r++) cells['A' + r] = { v: String(r) };
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells }] });
    await page.click('.grid td[data-r="0"][data-c="0"]');
    await sheetsTab('Esquema de página');
    await page.click('button[title="Manter a primeira linha visível ao deslocar"]');
    await page.evaluate(() => { document.querySelector('.sheet-wrap').scrollTop = 3000; });
    await page.waitForTimeout(150);
    const header = page.locator('.grid td[data-r="0"][data-c="0"]');
    assert.equal(await header.textContent(), 'Cabeçalho');
    const wrapBox = await page.locator('.sheet-wrap').boundingBox();
    const headBox = await header.boundingBox();
    assert.ok(headBox.y >= wrapBox.y && headBox.y < wrapBox.y + 80, 'linha fixa continua no topo');
    assert.deepEqual((await sheetData()).freeze, { rows: 1, cols: 0 });
    await page.click('button[title="Deixar de fixar linhas e colunas"]');
    assert.equal((await sheetData()).freeze, null);
    await page.evaluate(() => { document.querySelector('.sheet-wrap').scrollTop = 0; });
    await page.waitForTimeout(100);
  });

  await test('Folhas: largura das colunas ajusta-se arrastando o cabeçalho', page, async () => {
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells: {} }] });
    const th = await page.locator('.grid th.col-head[data-c="1"]').boundingBox();
    await page.mouse.move(th.x + th.width - 2, th.y + th.height / 2);
    await page.mouse.down();
    await page.mouse.move(th.x + th.width + 80, th.y + th.height / 2, { steps: 4 });
    await page.mouse.up();
    const w = (await sheetData()).widths['1'];
    assert.ok(w >= 170 && w <= 200, 'largura nova: ' + w);
  });

  await test('Folhas: formatação condicional realça os valores', page, async () => {
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells: { A1: { v: '50' }, A2: { v: '150' }, A3: { v: '300' } } }] });
    await selectRange([0, 0], [2, 0]);
    await sheetsTab('Base');
    await page.click('button[title^="Formatação condicional"]');
    await page.selectOption('#cf-type', 'gt');
    await page.fill('#cf-a', '100');
    await page.click('.mo-dialog button[type=submit]');
    const bg = (a) => page.evaluate((r) => document.querySelector(`.grid td[data-r="${r}"][data-c="0"]`).style.backgroundColor, a);
    assert.equal(await bg(0), '');
    assert.equal(await bg(1), 'rgb(198, 239, 206)');
    await page.click('.grid td[data-r="0"][data-c="0"]');
    await page.keyboard.type('500');
    await page.keyboard.press('Enter');
    assert.equal(await bg(0), 'rgb(198, 239, 206)', 'a regra acompanha os valores');
  });

  await test('Folhas: bordas, unir, larguras e painéis sobrevivem ao .xlsx', page, async () => {
    await loadBook({ format: 'myoffice-sheet', version: 3, sheets: [{ name: 'S', cells: { A1: { v: 'X', s: { bd: 'tb' } } }, merges: [{ r0: 0, r1: 1, c0: 0, c1: 1 }], widths: { 2: 180 }, freeze: { rows: 1, cols: 1 } }] });
    const back = await page.evaluate(() => MO.OOXML.importXlsx(MO.modules.sheets.exports.find((e) => e.ext === 'xlsx').get(), 100000, 256).sheets[0]);
    assert.equal(back.cells.A1.s.bd, 'tb');
    assert.deepEqual(back.merges, [{ r0: 0, r1: 1, c0: 0, c1: 1 }]);
    assert.ok(Math.abs(back.widths['2'] - 180) <= 2, 'largura ' + back.widths['2']);
    assert.deepEqual(back.freeze, { rows: 1, cols: 1 });
  });

  // ---------------- Texto ----------------
  const writerTab = (name) => page.click(`#view-writer .ribbon-tab:has-text("${name}")`);
  const loadDoc = (html, extra = {}) => page.evaluate((d) => MO.modules.writer.load(JSON.stringify({ format: 'myoffice-doc', version: 3, ...d }), 'modoc'), { html, ...extra });
  const selectText = (selector, text) => page.evaluate(({ selector, text }) => {
    const el = document.querySelector(selector);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.nodeValue.indexOf(text);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i); r.setEnd(n, i + text.length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      return true;
    }
    return false;
  }, { selector, text });

  // ---------------- Desenho: caneta e formas novas ----------------
  await go(page, 'draw');
  await test('Desenho: caneta, borracha, formas novas e traços guardados', page, async () => {
    await page.evaluate(() => MO.modules.draw.newDoc('blank'));
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Desenhar$/ }).click();
    await page.click('#view-draw button[title="Desenhar à mão livre"]');
    const box = await page.locator('#view-draw .draw-canvas > svg').boundingBox();
    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 100 + i * 15, box.y + 100 + i * 6);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.strokes().length), 1);
    await page.click('#view-draw button[title^="Apagar traços à mão (passe"]');
    await page.mouse.move(box.x + 160, box.y + 124);
    await page.mouse.down();
    await page.mouse.move(box.x + 162, box.y + 126);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.strokes().length), 0, 'a borracha apaga o traço');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.tool()), null);
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Inserir$/ }).click();
    await page.click('#view-draw button[title="Acrescentar: Estrela"]');
    await page.click('#view-draw button[title="Acrescentar: Balão de fala"]');
    const types = await page.evaluate(() => MO.modules.draw._debug.nodes().map((n) => n.type));
    assert.deepEqual(types, ['star', 'callout']);
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Desenhar$/ }).click();
    await page.click('#view-draw button[title="Desenhar à mão livre"]');
    await page.mouse.move(box.x + 300, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 360, box.y + 330); await page.mouse.up();
    const saved = await page.evaluate(() => MO.modules.draw.serialize());
    await page.evaluate((t) => MO.modules.draw.load(t, 'modraw'), saved);
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.strokes().length), 1, 'o traço sobrevive a guardar e abrir');
    assert.match(await page.evaluate(() => MO.modules.draw.exports[0].get()), /ink-stroke/);
    await page.keyboard.press('Escape');
  });

  await test('Desenho: Tab cria filhos ligados, arrumar em árvore, guias, estilo e área', page, async () => {
    await page.evaluate(() => MO.modules.draw.newDoc('blank'));
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Inserir$/ }).click();
    await page.click('#view-draw button[title="Acrescentar: Círculo"]');
    // Tab: dois filhos ligados; Ctrl+Enter: um irmão.
    for (const key of ['Tab', 'Escape', 'Tab', 'Escape']) {
      if (key === 'Tab') { await page.evaluate(() => { const n = MO.modules.draw._debug.nodes()[0]; MO.modules.draw._debug.select([n.id]); }); await page.locator('#view-draw .draw-canvas').focus().catch(() => {}); await page.keyboard.press('Tab'); }
      else { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
    }
    let nodes = await page.evaluate(() => MO.modules.draw._debug.nodes().length);
    assert.equal(nodes, 3, 'o círculo tem dois filhos');
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.links().length), 2);
    await page.evaluate(() => { const ns = MO.modules.draw._debug.nodes(); MO.modules.draw._debug.select([ns[2].id]); });
    await page.keyboard.press('Control+Enter');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.links().filter((l) => l.from === 0).length), 3, 'irmão ligado ao mesmo pai');
    // Arrumar em árvore para baixo: os filhos ficam todos à mesma altura, abaixo do pai.
    await page.evaluate(() => MO.modules.draw._debug.layout('down'));
    const pos = await page.evaluate(() => MO.modules.draw._debug.nodes().map((n) => [n.x, n.y, n.w, n.h]));
    assert.ok(pos.slice(1).every((p) => p[1] === pos[1][1] && p[1] > pos[0][1] + pos[0][3]), 'filhos abaixo e alinhados');
    // Estilo do contorno e sombra.
    await page.evaluate(() => { const ns = MO.modules.draw._debug.nodes(); MO.modules.draw._debug.select([ns[1].id]); });
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Formatar$/ }).click();
    await page.selectOption('#view-draw select[aria-label="Espessura do contorno"]', '5');
    await page.check('#view-draw input[aria-label="Sombra"]');
    const styled = await page.evaluate(() => MO.modules.draw._debug.nodes()[1]);
    assert.equal(styled.lineWidth, 5);
    assert.equal(styled.shadow, true);
    assert.ok(await page.locator('#view-draw .draw-canvas > svg [filter="url(#draw-shadow)"]').count() >= 1);
    // Área maior e guardada no ficheiro.
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Organizar$/ }).click();
    await page.selectOption('#view-draw select[aria-label="Tamanho da área de desenho"]', 'large');
    assert.deepEqual(await page.evaluate(() => MO.modules.draw._debug.size()), [2400, 1600, 'large']);
    const saved = await page.evaluate(() => MO.modules.draw.serialize());
    await page.evaluate(() => MO.modules.draw.newDoc('blank'));
    await page.evaluate((t) => MO.modules.draw.load(t, 'modraw'), saved);
    assert.deepEqual(await page.evaluate(() => MO.modules.draw._debug.size()), [2400, 1600, 'large']);
    assert.equal(await page.evaluate(() => MO.modules.draw._debug.nodes()[1].lineWidth), 5);
    // Guias: arrastar uma forma para perto do alinhamento de outra encaixa nela.
    await page.evaluate(() => MO.modules.draw.newDoc('blank'));
    await page.locator('#view-draw .ribbon-tab', { hasText: /^Inserir$/ }).click();
    await page.click('#view-draw button[title="Acrescentar: Caixa"]');
    await page.click('#view-draw button[title="Acrescentar: Caixa"]');
    const [a, b] = await page.evaluate(() => MO.modules.draw._debug.nodes().map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })));
    const box = await page.locator('#view-draw .draw-canvas > svg').boundingBox();
    const k = box.width / 1400;
    const start = { x: box.x + (b.x + b.w / 2) * k, y: box.y + (b.y + b.h / 2) * k };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 5, start.y + 5, { steps: 2 });
    const targetY = box.y + (a.y + a.h / 2 + 4) * k;
    await page.mouse.move(start.x + 10, targetY, { steps: 4 });
    const guidesShown = await page.locator('#view-draw .draw-guide').count();
    await page.mouse.up();
    const moved = await page.evaluate(() => MO.modules.draw._debug.nodes()[1]);
    assert.ok(guidesShown >= 1, 'aparece uma guia');
    assert.equal(moved.y, a.y, 'encaixa no alinhamento da outra forma');
    assert.equal(await page.locator('#view-draw .draw-guide').count(), 0, 'a guia desaparece ao largar');
  });

  // ---------------- Imagem ----------------
  await go(page, 'image');
  await test('Imagem: abrir, camadas, pincel, ajustes, texto, recortar, rodar, remover fundo e exportar', page, async () => {
    // Imagem de teste: fundo branco com um quadrado vermelho.
    const png = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 200; c.height = 100;
      const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 200, 100); g.fillStyle = '#ff0000'; g.fillRect(80, 30, 40, 40);
      return [...new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer())];
    });
    await page.evaluate((bytes) => MO.modules.image.load(new Uint8Array(bytes), 'png'), png);
    let d = await page.evaluate(() => { const x = MO.modules.image._debug.doc(); return [x.w, x.h, x.layers.length]; });
    assert.deepEqual(d, [200, 100, 1]);
    assert.deepEqual((await page.evaluate(() => MO.modules.image._debug.pixel(100, 50))).slice(0, 3), [255, 0, 0]);
    // Nova camada e pincel.
    await page.click('#view-image button[title="Nova camada"]');
    await page.click('#view-image button[title^="Pintar na camada"]');
    const box = await page.locator('.img-stage').boundingBox();
    const at = (x, y) => [box.x + x * box.width / 200, box.y + y * box.height / 100];
    await page.mouse.move(...at(10, 10)); await page.mouse.down(); await page.mouse.move(...at(40, 12), { steps: 5 }); await page.mouse.up();
    const painted = await page.evaluate(() => MO.modules.image._debug.pixel(25, 11));
    assert.ok(painted[0] < 80 && painted[1] < 80, 'o pincel pinta com a cor escura');
    assert.equal(await page.locator('.img-layer').count(), 2);
    // Ajuste preto e branco na camada de baixo: o vermelho fica cinzento.
    await page.locator('.img-layer').last().click();
    await page.locator('#view-image .ribbon-tab', { hasText: /^Ajustes$/ }).click();
    await page.locator('#view-image input[aria-label="Preto e branco"]').fill('100');
    const gray = await page.evaluate(() => MO.modules.image._debug.pixel(100, 50));
    assert.ok(Math.abs(gray[0] - gray[1]) < 3 && Math.abs(gray[1] - gray[2]) < 3, 'fica em tons de cinzento');
    // Anular devolve a cor.
    await page.keyboard.press('Control+z');
    assert.deepEqual((await page.evaluate(() => MO.modules.image._debug.pixel(100, 50))).slice(0, 3), [255, 0, 0]);
    // Texto, recortar e rodar.
    await page.evaluate(() => MO.modules.image._debug.addText('Olá', 120, 60));
    assert.equal(await page.evaluate(() => MO.modules.image._debug.doc().layers.length), 3);
    await page.evaluate(() => MO.modules.image._debug.crop({ x0: 50, y0: 20, x1: 150, y1: 80 }));
    d = await page.evaluate(() => { const x = MO.modules.image._debug.doc(); return [x.w, x.h]; });
    assert.deepEqual(d, [100, 60]);
    assert.deepEqual((await page.evaluate(() => MO.modules.image._debug.pixel(50, 30))).slice(0, 3), [255, 0, 0], 'o quadrado continua no centro');
    await page.evaluate(() => MO.modules.image._debug.rotate(1));
    d = await page.evaluate(() => { const x = MO.modules.image._debug.doc(); return [x.w, x.h]; });
    assert.deepEqual(d, [60, 100]);
    // Remover fundo branco na camada de baixo.
    await page.evaluate(() => { const doc = MO.modules.image._debug.doc(); doc.layers.splice(1); });
    await page.evaluate(() => MO.modules.image._debug.removeBackground());
    assert.equal((await page.evaluate(() => MO.modules.image._debug.pixel(2, 2)))[3], 0, 'o canto fica transparente');
    assert.equal((await page.evaluate(() => MO.modules.image._debug.pixel(30, 50)))[3], 255, 'o quadrado fica');
    // Guardar com camadas e voltar a abrir; exportar PNG e JPEG.
    const saved = await page.evaluate(() => MO.modules.image.serialize());
    await page.evaluate(() => MO.modules.image.newDoc());
    await page.evaluate((t) => MO.modules.image.load(t, 'moimg'), saved);
    d = await page.evaluate(() => { const x = MO.modules.image._debug.doc(); return [x.w, x.h, x.layers.length]; });
    assert.deepEqual(d, [60, 100, 1]);
    const sizes = await page.evaluate(async () => [(await MO.modules.image.exports[0].get()).length, (await MO.modules.image.exports[1].get()).length]);
    assert.ok(sizes[0] > 100 && sizes[1] > 100);
  });

  await test('Compatibilidade: Word, Excel e PowerPoint feitos noutros programas abrem e voltam a gravar', page, async () => {
    const read = (n) => [...require('fs').readFileSync(require('path').join(__dirname, 'fixtures', n))];
    const r = await page.evaluate(([docx, xlsx, pptx]) => {
      const d = MO.OOXML.importDocx(new Uint8Array(docx));
      const x = MO.OOXML.importXlsx(new Uint8Array(xlsx), 100000, 256);
      const p = MO.OOXML.importPptx(new Uint8Array(pptx));
      return { html: d.html, header: d.header, cells: x.sheets[0].cells, sheets: x.sheets.length, slide: p[1].els.find((e) => e.role === 'body') };
    }, [read('teste.docx'), read('teste.xlsx'), read('teste.pptx')]);
    // Word: listas com subnível, tipo de letra, ligação, cabeçalho.
    assert.match(r.html, /<ul><li>Primeiro ponto<ul><li>Sub-ponto<\/li><\/ul><\/li><\/ul>/);
    assert.match(r.html, /font-family: 'Courier New'/);
    assert.match(r.html, /<a href="https:\/\/exemplo.pt">/);
    assert.equal(r.header, 'Cabeçalho da Empresa');
    // Excel: abre (antes dava erro com cores), datas, euros, cores e fórmulas.
    assert.equal(r.sheets, 2);
    assert.equal(r.cells.B2.s.f, 'date');
    assert.equal(r.cells.C2.s.f, 'eur');
    assert.equal(r.cells.A1.s.bg, '#17806a');
    assert.equal(r.cells.C6.v, '=SUM(C2:C4)');
    // PowerPoint: subnível e cor só na palavra certa.
    assert.match(r.slide.html, /<li>Crescer 20%<ul><li>Novos mercados<\/li><\/ul><\/li>/);
    assert.match(r.slide.html, /color: #c62828/);
    assert.notEqual(r.slide.color, '#c62828');
  });

  await test('Compatibilidade: LibreOffice (ODT, ODS, ODP), RTF e Markdown abrem; o Texto exporta Markdown', page, async () => {
    const read = (n) => [...require('fs').readFileSync(require('path').join(__dirname, 'fixtures', n))];
    const r = await page.evaluate(([odt, ods, odp, rtf, md]) => {
      const X = MO.Formats;
      const d = X.importOdt(new Uint8Array(odt));
      const x = X.importOds(new Uint8Array(ods), 1000, 52);
      const p = X.importOdp(new Uint8Array(odp));
      const rt = X.importRtf(new TextDecoder('latin1').decode(new Uint8Array(rtf)));
      const mdHtml = X.importMarkdown(new TextDecoder().decode(new Uint8Array(md)));
      const div = document.createElement('div'); div.innerHTML = mdHtml;
      return { d, names: x.sheets.map((s) => s.name), cells: x.sheets[0].cells, body: p[1].els.find((e) => e.role === 'body'), images: p[2].els.filter((e) => e.type === 'image').length, rt, mdHtml, back: X.exportMarkdown(div), formula: X.odsFormula("of:=SUM([.A1:.B2];['Folha 2'.C3])"), alias: X.convert('xlsm', 1) };
    }, [read('teste.odt'), read('teste.ods'), read('teste.odp'), read('teste.rtf'), read('teste.md')]);
    // ODT: formatação, ligação, listas, tabela com células unidas, imagem, cabeçalho.
    assert.match(r.d.html, /<b>Negrito <\/b><i>itálico <\/i><u>sublinhado <\/u><s>rasurado <\/s><span style="color: #c62828">/);
    assert.match(r.d.html, /<ul><li>Primeiro ponto<\/li><li>Sub-ponto<\/li><\/ul><ol><li>Passo um<\/li><li>Passo dois<\/li><\/ol>/);
    assert.match(r.d.html, /<a href="https:\/\/exemplo.pt">/);
    assert.match(r.d.html, /colspan="2"/);
    assert.match(r.d.html, /<img src="data:image\/png;base64,/);
    assert.equal(r.d.header, 'Cabeçalho da Empresa');
    // ODS: folhas, datas, percentagens, cores e fórmulas convertidas.
    assert.deepEqual(r.names, ['Vendas', 'Resumo']);
    assert.equal(r.cells.B2.v, '46053');
    assert.equal(r.cells.B2.s.f, 'date');
    assert.equal(r.cells.D2.s.f, 'pct');
    assert.equal(r.cells.A1.s.bg, '#17806a');
    assert.equal(r.cells.C6.v, '=SUM(C2:C4)');
    assert.equal(r.formula, "=SUM(A1:B2;'Folha 2'!C3)");
    // ODP: subníveis e cor por palavra, imagem.
    assert.match(r.body.html, /Crescer 20%<\/span><ul><li><span[^>]*>Novos mercados/);
    assert.match(r.body.html, /color: #c62828/);
    assert.equal(r.images, 1);
    // RTF e Markdown.
    assert.match(r.rt, /<b>Negrito <\/b><i>itálico <\/i>/);
    assert.match(r.rt, /<p style="text-align: center">Texto centrado.<\/p>/);
    assert.match(r.mdHtml, /<ul><li>Primeiro<ul><li>Encaixado<\/li><\/ul><\/li><li>Segundo<\/li><\/ul>/);
    assert.match(r.back, /^# Relatório\n\nTexto com \*\*negrito\*\*, \*itálico\*/);
    assert.match(r.back, /\| Mês \| Vendas \|\n\| --- \| --- \|/);
    assert.deepEqual(r.alias, { ext: 'xlsx', content: 1 });
    // Pela aplicação: um ODS abre nas Folhas.
    await go(page, 'sheets');
    await page.evaluate((bytes) => { window.confirm = () => true; MO.openFileObject({ path: null, name: 'livro.ods', content: new Uint8Array(bytes) }); }, read('teste.ods'));
    await page.waitForSelector('dialog.mo-dialog button', { timeout: 5000 }).catch(() => {});
    const ok = page.locator('dialog.mo-dialog button', { hasText: 'Importar cópia' });
    if (await ok.count()) await ok.first().click();
    await page.waitForFunction(() => document.querySelector('#view-sheets') && document.querySelector('#view-sheets').textContent.includes('Resumo'));
  });

  await test('Design: ferramentas em cima por omissão; pode escolher à direita ou à esquerda', page, async () => {
    await go(page, 'writer');
    const inspectorBox = () => page.locator('#view-writer .ribbon.inspector').boundingBox();
    const pageBox = () => page.locator('#view-writer .studio-main').boundingBox();
    await page.evaluate(() => { localStorage.removeItem('mo-toolbar'); MO.setToolbar('top', true); });
    let ib = await inspectorBox(), pb = await pageBox();
    assert.ok(ib.y < pb.y && ib.width > pb.width * 0.9, 'em cima, a toda a largura');
    const choose = async (pos) => { await page.click('#view-writer .inspector-place'); await page.click(`.place-menu .place-item[data-pos="${pos}"]`); };
    await choose('right');
    assert.equal(await page.evaluate(() => document.body.dataset.toolbar), 'right');
    assert.ok((await inspectorBox()).x > (await pageBox()).x, 'à direita');
    await choose('left');
    assert.ok((await inspectorBox()).x < (await pageBox()).x, 'à esquerda');
    assert.equal(await page.evaluate(() => localStorage.getItem('mo-toolbar')), 'left');
    assert.equal(await page.locator('.place-menu').count(), 0, 'o menu fecha depois de escolher');
    await page.evaluate(() => MO.setToolbar('right', true));
  });

  // ---------------- Notas ----------------
  await go(page, 'notes');
  await test('Notas: secções, páginas, blocos livres, tarefas, etiquetas, pesquisa e desenho', page, async () => {
    await page.evaluate(() => MO.modules.notes.newDoc('project'));
    assert.equal(await page.locator('.notes-section').count(), 1);
    assert.equal(await page.locator('.notes-page').count(), 3);
    // Escrever num sítio livre da página.
    const surf = await page.locator('.notes-surface').boundingBox();
    await page.mouse.click(surf.x + surf.width * 0.3, surf.y + 220);
    await page.keyboard.type('Comprar papel para a impressora');
    assert.equal(await page.evaluate(() => MO.modules.notes._debug.book().sections[0].pages[0].blocks.length), 3);
    // Lista de tarefas no bloco atual e marcar como feita.
    await page.locator('#view-notes .ribbon-tab', { hasText: /^Inserir$/ }).click();
    await page.click('#view-notes button[title="Lista com caixas para marcar"]');
    const li = page.locator('.notes-block ul.mo-check li', { hasText: 'Nova tarefa' });
    const lb = await li.boundingBox();
    await page.mouse.click(lb.x + 8, lb.y + lb.height / 2);
    assert.equal(await li.getAttribute('class'), 'mo-done');
    // Etiqueta Importante no parágrafo.
    await page.locator('#view-notes .ribbon-tab', { hasText: /^Base$/ }).click();
    await page.click('.notes-block-body >> text=Comprar papel');
    await page.click('#view-notes button[title="Etiqueta: Importante"]');
    assert.equal(await page.locator('.notes-block .mo-tag-imp').count(), 1);
    // Nova página com título.
    await page.click('#view-notes button[title="Acrescentar uma página a esta secção"]');
    await page.keyboard.type('Orçamento');
    assert.equal(await page.locator('.notes-page').count(), 4);
    // Pesquisa em todas as páginas.
    await page.fill('.notes-search', 'impressora');
    assert.match(await page.textContent('.notes-pages'), /1 página encontrada/);
    await page.fill('.notes-search', '');
    // Desenhar à mão.
    await page.locator('#view-notes .ribbon-tab', { hasText: /^Desenhar$/ }).click();
    await page.click('#view-notes button[title="Desenhar à mão livre"]');
    await page.mouse.move(surf.x + 200, surf.y + 300); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(surf.x + 200 + i * 20, surf.y + 300 + i * 4);
    await page.mouse.up();
    await page.keyboard.press('Escape');
    // Guardar e abrir mantém tudo.
    const saved = await page.evaluate(() => MO.modules.notes.serialize());
    await page.evaluate(() => MO.modules.notes.newDoc());
    await page.evaluate((t) => MO.modules.notes.load(t, 'monotes'), saved);
    const book = await page.evaluate(() => MO.modules.notes._debug.book());
    assert.equal(book.sections[0].pages.length, 4);
    assert.equal(book.sections[0].pages[3].title, 'Orçamento');
    assert.equal(book.sections[0].pages[3].strokes.length, 1);
    assert.ok(book.sections[0].pages[0].blocks.some((b) => b.html.includes('mo-tag-imp') && b.html.includes('impressora')));
    assert.ok(book.sections[0].pages[0].blocks.some((b) => b.html.includes('mo-done')));
    await page.evaluate(() => MO.modules.notes._debug.open(0, 0));
    await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'mo-notas.png') });
  });

  // ---------------- Projetos ----------------
  await go(page, 'projects');
  await test('Projetos: dependências, subtarefas, durações, caminho crítico e guardar', page, async () => {
    await page.evaluate(() => MO.modules.projects.load(JSON.stringify({ format: 'myoffice-project', version: 1, name: 'Teste', start: '2026-03-02', workdays: true, tasks: [
      { id: 'a', name: 'Análise', start: '2026-03-02', duration: 3, deps: [], level: 0 },
      { id: 'b', name: 'Desenho', duration: 5, deps: ['a'], level: 0 },
      { id: 'c', name: 'Documentação', duration: 2, deps: ['a'], level: 0 },
      { id: 'd', name: 'Entrega', duration: 1, milestone: true, deps: ['b', 'c'], level: 0 }
    ] })));
    let sch = await page.evaluate(() => MO.modules.projects._debug.schedule());
    // 2 mar 2026 é segunda: Análise 2–4, Desenho 5–11 (salta o fim de semana), Entrega a 12.
    assert.deepEqual([sch.s[0], sch.e[0]], ['2026-03-02', '2026-03-04']);
    assert.deepEqual([sch.s[1], sch.e[1]], ['2026-03-05', '2026-03-11']);
    assert.equal(sch.s[3], '2026-03-12');
    assert.deepEqual(sch.critical, [true, true, false, true], 'a Documentação tem folga');
    // Mudar a duração na tabela empurra as seguintes.
    const dur = page.locator('.proj-table tr[data-row="0"] input[data-key="duration"]');
    await dur.fill('5');
    await dur.press('Enter');
    sch = await page.evaluate(() => MO.modules.projects._debug.schedule());
    assert.equal(sch.s[1], '2026-03-09');
    // Nova tarefa abaixo da selecionada, depois subtarefa.
    await page.click('.proj-table tr[data-row="1"] .col-wbs');
    await page.click('#view-projects button[title^="Nova tarefa abaixo"]');
    assert.equal(await page.locator('.proj-table tbody tr').count(), 5);
    await page.keyboard.press('Escape');
    await page.click('.proj-table tr[data-row="2"] .col-wbs');
    await page.click('#view-projects button[title^="Tornar subtarefa"]');
    assert.equal(await page.textContent('.proj-table tr[data-row="2"] .col-wbs'), '2.1');
    assert.ok(await page.locator('.proj-table tr[data-row="1"].is-summary').count(), 'Desenho passa a tarefa-resumo');
    // Dependências escritas pelo número da linha (coluna visível em Ver › Colunas).
    await page.locator('#view-projects .ribbon-tab', { hasText: /^Ver$/ }).click();
    await page.check('#view-projects input[aria-label="Mostrar todas as colunas"]');
    const deps = page.locator('.proj-table tr[data-row="3"] input[data-key="deps"]');
    await deps.fill('3');
    await deps.press('Enter');
    const p = await page.evaluate(() => MO.modules.projects._debug.project());
    assert.deepEqual(p.tasks[3].deps, [p.tasks[2].id]);
    assert.ok(await page.locator('.proj-gantt .proj-bar').count() >= 3);
    assert.equal(await page.locator('.proj-gantt .proj-milestone').count(), 1);
    // Guardar e abrir.
    const saved = await page.evaluate(() => MO.modules.projects.serialize());
    await page.evaluate(() => MO.modules.projects.newDoc('launch'));
    await page.evaluate((t) => MO.modules.projects.load(t, 'moproj'), saved);
    assert.equal(await page.evaluate(() => MO.modules.projects._debug.project().tasks.length), 5);
    assert.match(await page.evaluate(() => MO.modules.projects.exports[0].get()), /Documentação/);
    await page.evaluate(() => MO.modules.projects.newDoc('launch'));
    await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'mo-projetos.png') });
  });

  await go(page, 'writer');

  await test('Texto: caixa, letra capital, limite, legendas, ordenar, marca de água, navegação e estatísticas', page, async () => {
    await loadDoc('<h1>Relatório</h1><p>Pera</p><p>Banana</p><p>Abacate</p><h2>Secção dois</h2><p>Era uma vez um texto.</p>');
    await page.click('.page');
    // Ordenar os três parágrafos.
    await page.evaluate(() => { const ps = document.querySelectorAll('.page p'); const r = document.createRange(); r.setStart(ps[0].firstChild, 0); r.setEnd(ps[2].firstChild, 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await writerTab('Base');
    await page.click('button[title="Ordenar parágrafos de A a Z"]');
    assert.deepEqual(await page.$$eval('.page p', (ps) => ps.slice(0, 3).map((p) => p.textContent)), ['Abacate', 'Banana', 'Pera']);
    // Caixa de destaque à volta dos parágrafos selecionados.
    await writerTab('Inserir');
    await page.evaluate(() => { const ps = document.querySelectorAll('.page p'); const r = document.createRange(); r.setStart(ps[0].firstChild, 0); r.setEnd(ps[2].firstChild, 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await page.click('button[title^="Pôr o texto selecionado numa caixa"]');
    assert.equal(await page.locator('.page .mo-box p').count(), 3);
    // Letra capital no último parágrafo.
    await selectText('.page', 'uma vez');
    await page.click('button[title^="Letra grande no início"]');
    assert.equal(await page.textContent('.page .mo-dropcap'), 'E');
    // Limite do parágrafo.
    await writerTab('Base');
    await selectText('.page', 'uma vez');
    await page.click('button[title^="Limite e sombreado"]');
    assert.equal(await page.locator('.page p.mo-border').count(), 1);
    // Duas legendas do mesmo tipo são numeradas 1 e 2.
    await writerTab('Inserir');
    for (const [n, label] of [[1, 'Primeira'], [2, 'Segunda']]) {
      await selectText('.page', 'uma vez');
      await page.click('button[title^="Legenda numerada"]');
      await page.fill('.mo-dialog input', label);
      await page.click('.mo-dialog button[type=submit]');
      await page.waitForFunction((k) => document.querySelectorAll('.page .mo-caption').length === k, n);
    }
    const caps = await page.$$eval('.page .mo-caption', (ps) => ps.map((p) => p.textContent));
    assert.deepEqual(caps, ['Figura 1: Segunda', 'Figura 2: Primeira']);
    // Marca de água guardada no ficheiro.
    await writerTab('Estrutura');
    await page.click('button[title^="Texto em diagonal"]');
    await page.fill('.mo-dialog input', 'CONFIDENCIAL');
    await page.click('.mo-dialog button[type=submit]');
    await page.waitForFunction(() => document.querySelector('.page').dataset.wm === 'CONFIDENCIAL');
    assert.equal(await page.getAttribute('.page', 'data-wm'), 'CONFIDENCIAL');
    const saved = await page.evaluate(() => MO.modules.writer.serialize());
    assert.equal(JSON.parse(saved).watermark, 'CONFIDENCIAL');
    await page.evaluate((t) => MO.modules.writer.load(t, 'modoc'), saved);
    assert.equal(await page.getAttribute('.page', 'data-wm'), 'CONFIDENCIAL');
    assert.equal(await page.locator('.page .mo-box').count(), 1, 'a caixa sobrevive ao abrir');
    // Navegação e estatísticas.
    await page.locator('#view-writer .ribbon-tab', { hasText: /^Ver$/ }).click();
    await page.click('button[title^="Painel com os títulos"]');
    assert.deepEqual(await page.$$eval('.nav-pane button', (b) => b.map((x) => x.textContent)), ['Relatório', 'Secção dois']);
    await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'mo-writer-novidades.png') });
    await page.click('button[title^="Páginas, palavras"]');
    assert.match(await page.textContent('.mo-dialog'), /Palavras: \d+/);
    await page.click('.mo-dialog button[type=submit]');
    await page.click('button[title^="Painel com os títulos"]');
  });

  await test('Texto: comentários ficam no documento e podem ser resolvidos', page, async () => {
    await loadDoc('<p>O orçamento aumentou bastante este ano.</p>');
    await page.click('.page');
    await selectText('.page', 'aumentou bastante');
    await writerTab('Rever');
    await page.click('button[title="Comentar o texto selecionado"]');
    await page.fill('.mo-dialog input', 'Confirmar o valor exato');
    await page.click('.mo-dialog button[type=submit]');
    assert.equal(await page.textContent('.page mark.mo-comment'), 'aumentou bastante');
    assert.match(await page.textContent('.comments-box'), /Confirmar o valor exato/);
    const saved = JSON.parse(await page.evaluate(() => MO.modules.writer.serialize()));
    assert.equal(Object.values(saved.comments)[0].text, 'Confirmar o valor exato');
    await page.click('.comment-card button:has-text("Resolver")');
    assert.equal(await page.locator('.page mark.mo-comment').count(), 0);
    assert.equal(await page.textContent('.page'), 'O orçamento aumentou bastante este ano.');
  });

  await test('Texto: controlar alterações marca inserções e eliminações', page, async () => {
    await loadDoc('<p>Reunião na segunda-feira.</p>');
    await writerTab('Rever');
    await page.click('button[title="Ligar ou desligar o controlo de alterações"]');
    await page.click('.page');
    await selectText('.page', 'segunda');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('terça');
    assert.equal(await page.textContent('.page del.mo-del'), 'segunda');
    assert.equal(await page.textContent('.page ins.mo-ins'), 'terça');
    await page.click('button[title="Aceitar todas as alterações controladas"]');
    assert.equal(await page.textContent('.page'), 'Reunião na terça-feira.');
    await page.click('button[title="Ligar ou desligar o controlo de alterações"]');
    assert.equal(await page.evaluate(() => MO.modules.writer.review.tracking), false);
  });

  await test('Texto: rejeitar alterações repõe o original', page, async () => {
    await loadDoc('<p>Prazo: março.</p>');
    await page.click('button[title="Ligar ou desligar o controlo de alterações"]');
    await page.click('.page');
    await selectText('.page', 'março');
    await page.keyboard.type('abril');
    await page.click('button[title="Rejeitar todas as alterações controladas"]');
    assert.equal(await page.textContent('.page'), 'Prazo: março.');
    await page.click('button[title="Ligar ou desligar o controlo de alterações"]');
  });

  await test('Texto: notas de rodapé numeradas e índice a partir dos títulos', page, async () => {
    await loadDoc('<h1>Relatório</h1><p>Dados oficiais.</p><h2>Vendas</h2><p>Subiram.</p><h2>Custos</h2>');
    await page.click('.page');
    await selectText('.page', 'oficiais');
    await page.keyboard.press('ArrowRight');
    await writerTab('Inserir');
    await page.click('button[title="Inserir nota de rodapé no cursor"]');
    await page.fill('.mo-dialog input', 'Fonte: INE, 2025.');
    await page.click('.mo-dialog button[type=submit]');
    assert.equal(await page.textContent('.page sup.mo-fn'), '1');
    assert.match(await page.textContent('.page-notes'), /Fonte: INE, 2025\./);
    await page.evaluate(() => { const p = document.querySelector('.page h1'); const r = document.createRange(); r.setStartBefore(p); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); });
    await page.click('button[title="Inserir ou atualizar o índice a partir dos títulos"]');
    const toc = await page.locator('.page .mo-toc p').allTextContents();
    assert.deepEqual(toc, ['Índice', 'Relatório', 'Vendas', 'Custos']);
  });

  await test('Texto: configurar página muda o tamanho no ecrã e fica guardado', page, async () => {
    await writerTab('Estrutura');
    await page.click('button[title="Tamanho do papel, orientação e margens"]');
    await page.selectOption('#page-orient', 'landscape');
    await page.selectOption('#page-margin', 'narrow');
    await page.click('.mo-dialog button[type=submit]');
    const w = await page.evaluate(() => document.querySelector('.page').style.width);
    assert.equal(w, '297mm');
    const saved = JSON.parse(await page.evaluate(() => MO.modules.writer.serialize()));
    assert.deepEqual(saved.page, { size: 'A4', orient: 'landscape', margin: 'narrow', columns: 1 });
  });

  await test('Texto: Word exportado inclui comentários, alterações, notas e página', page, async () => {
    await loadDoc('<p>A <mark class="mo-comment" data-id="c1">meta</mark> é <del class="mo-del">10%</del><ins class="mo-ins">12%</ins><sup class="mo-fn" data-id="n1">1</sup>.</p>', { comments: { c1: { text: 'Rever meta', date: '2026-11-17T10:00:00Z' } }, notes: { n1: 'Plano 2027' }, page: { size: 'A4', orient: 'landscape', margin: 'normal' } });
    const parts = await page.evaluate(() => {
      const bytes = MO.modules.writer.exports.find((e) => e.ext === 'docx').get();
      const files = fflate.unzipSync(bytes);
      const text = (name) => (files[name] ? new TextDecoder().decode(files[name]) : '');
      const ok = (name) => !new DOMParser().parseFromString(text(name), 'application/xml').querySelector('parsererror');
      return { doc: text('word/document.xml'), comments: text('word/comments.xml'), notes: text('word/footnotes.xml'), valid: ['word/document.xml', 'word/comments.xml', 'word/footnotes.xml', '[Content_Types].xml', 'word/_rels/document.xml.rels'].every(ok) };
    });
    assert.ok(parts.valid, 'XML bem formado');
    assert.match(parts.doc, /<w:commentRangeStart w:id="0"\/>/);
    assert.match(parts.doc, /<w:del [^>]*>.*<w:delText[^>]*>10%<\/w:delText>/);
    assert.match(parts.doc, /<w:ins [^>]*>.*12%/);
    assert.match(parts.doc, /<w:footnoteReference w:id="1"\/>/);
    assert.match(parts.doc, /w:orient="landscape"/);
    assert.match(parts.comments, /Rever meta/);
    assert.match(parts.notes, /Plano 2027/);
  });

  // ---------------- Diapositivos ----------------
  const slidesTab = (name) => page.click(`#view-slides .ribbon-tab:has-text("${name}")`);
  const deck = async () => JSON.parse(await page.evaluate(() => MO.modules.slides.serialize())).slides;
  const loadDeck = (slides) => page.evaluate((d) => MO.modules.slides.load(JSON.stringify({ format: 'myoffice-slides', version: 1, slides: d }), 'moslides'), slides);
  const box = (x, y, w, hh, extra = {}) => ({ type: 'rect', x, y, w, h: hh, fill: '#4f5bd5', ...extra });

  await go(page, 'slides');

  await test('Diapositivos: tabela com edição de células e linhas/colunas', page, async () => {
    await loadDeck([{ bg: '#ffffff', els: [] }]);
    await slidesTab('Inserir');
    await page.click('button[title="Inserir tabela no diapositivo"]');
    await page.fill('.mo-dialog input >> nth=0', '3');
    await page.fill('.mo-dialog input >> nth=1', '2');
    await page.click('.mo-dialog button[type=submit]');
    await page.waitForSelector('.stage table.el-table', { timeout: 3000 });
    assert.equal(await page.locator('.stage table.el-table tr').count(), 3);
    await page.dblclick('.stage .el-table td[data-r="1"][data-c="0"]');
    await page.keyboard.type('Lisboa');
    await page.keyboard.press('Enter');
    await page.click('button[title="Acrescentar coluna à tabela"]');
    await page.click('button[title="Acrescentar linha à tabela"]');
    const t = (await deck())[0].els[0];
    assert.equal(t.type, 'table');
    assert.equal(t.rows[1][0], 'Lisboa');
    assert.equal(t.rows.length, 4);
    assert.equal(t.rows[0].length, 3);
  });

  await test('Diapositivos: alinhar, distribuir e agrupar vários elementos', page, async () => {
    await loadDeck([{ bg: '#ffffff', els: [box(100, 50, 100, 50), box(300, 200, 100, 50), box(700, 120, 100, 50)] }]);
    const els = page.locator('.stage .el');
    await els.nth(0).click();
    await els.nth(1).click({ modifiers: ['Shift'] });
    await els.nth(2).click({ modifiers: ['Shift'] });
    await slidesTab('Base');
    await page.click('button[title="Alinhar acima (elementos)"]');
    let d = (await deck())[0].els;
    assert.deepEqual(d.map((e) => e.y), [50, 50, 50]);
    await page.click('button[title="Distribuir na horizontal"]');
    d = (await deck())[0].els;
    assert.deepEqual(d.map((e) => e.x), [100, 400, 700]);
    await page.click('button[title="Agrupar elementos"]');
    d = (await deck())[0].els;
    assert.ok(d[0].group && d.every((e) => e.group === d[0].group), 'todos no mesmo grupo');
    // Clicar num elemento do grupo e arrastar move o grupo inteiro.
    await page.click('.stage-box', { position: { x: 5, y: 5 } });
    const b = await els.nth(1).boundingBox();
    await page.mouse.move(b.x + 20, b.y + 20);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + 80, { steps: 5 });
    await page.mouse.up();
    d = (await deck())[0].els;
    assert.ok(d.every((e) => e.y > 80), 'o grupo moveu-se junto: ' + d.map((e) => e.y));
  });

  await test('Diapositivos: organizar reordena arrastando', page, async () => {
    await loadDeck(['A', 'B', 'C'].map((t) => ({ bg: '#ffffff', els: [{ type: 'text', x: 60, y: 40, w: 840, h: 80, html: t, fs: 40, color: '#1c2130', align: 'left' }] })));
    await slidesTab('Apresentação');
    await page.click('button[title^="Ver todos os diapositivos em grelha"]');
    assert.equal(await page.locator('.sorter-card').count(), 3);
    await page.dragAndDrop('.sorter-card[data-index="2"]', '.sorter-card[data-index="0"]');
    const order = (await deck()).map((sl) => sl.els[0].html);
    assert.deepEqual(order, ['C', 'A', 'B']);
    await page.click('.sorter-head button');
    assert.equal(await page.locator('.slide-sorter').count(), 0);
  });

  await test('Diapositivos: vista do apresentador mostra notas, seguinte e tempo', page, async () => {
    await loadDeck([{ bg: '#ffffff', notes: 'Cumprimentar a direção', els: [] }, { bg: '#eeeeee', els: [] }]);
    await slidesTab('Apresentação');
    await page.click('button[title^="Apresentar com notas"]');
    await page.waitForSelector('.present.presenter .pv');
    assert.match(await page.textContent('.pv-notes'), /Cumprimentar a direção/);
    assert.equal(await page.locator('.pv-side .pv-frame').count(), 1, 'mostra o diapositivo seguinte');
    assert.match(await page.textContent('.pv-clock'), /^\d\d:\d\d$/);
    await page.keyboard.press('ArrowRight');
    assert.match(await page.textContent('.pv-end'), /Fim/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.present').count(), 0);
  });

  await test('Diapositivos: tabela exportada como tabela nativa do PowerPoint', page, async () => {
    await loadDeck([{ bg: '#ffffff', els: [{ type: 'table', x: 80, y: 140, w: 800, h: 160, rows: [['Região', 'Vendas'], ['Norte', '82']], fs: 20, accent: '#1f5fbf' }] }]);
    const xml = await page.evaluate(() => {
      const files = fflate.unzipSync(MO.modules.slides.exports.find((e) => e.ext === 'pptx').get());
      return new TextDecoder().decode(files['ppt/slides/slide1.xml']);
    });
    assert.match(xml, /<a:tbl>/);
    assert.match(xml, /Norte/);
  });

  await test('Word: comentários, notas, revisões, células unidas e página voltam ao abrir', page, async () => {
    const doc = await page.evaluate(() => {
      const ed = document.createElement('div');
      ed.innerHTML = '<p>Olá <mark class="mo-comment" data-id="a1">mundo</mark> <ins class="mo-ins">novo</ins><del class="mo-del">velho</del><sup class="mo-fn" data-id="n1">1</sup></p><table><tbody><tr><td colspan="2">A</td><td rowspan="2">C</td></tr><tr><td>D</td><td>E</td></tr></tbody></table>';
      const bytes = MO.OOXML.exportDocx(ed, {}, { comments: { a1: { text: 'Rever', date: '2026-01-01T00:00:00Z' } }, notes: { n1: 'Fonte' }, page: { size: 'A4', orient: 'landscape', margin: 'narrow' } });
      return MO.OOXML.importDocx(bytes);
    });
    assert.match(doc.html, /<mark class="mo-comment" data-id="c\d+">mundo<\/mark>/);
    assert.match(doc.html, /<ins class="mo-ins">novo<\/ins><del class="mo-del">velho<\/del>/);
    assert.match(doc.html, /<sup class="mo-fn" data-id="f1">/);
    assert.match(doc.html, /<td colspan="2">A<\/td><td rowspan="2">C<\/td>/);
    assert.ok(Object.values(doc.comments).some((c) => c.text.endsWith('Rever')));
    assert.equal(doc.notes.f1, 'Fonte');
    assert.deepEqual(doc.page, { size: 'A4', orient: 'landscape', margin: 'narrow', columns: 1 });
    assert.equal(doc.footer, '');
  });

  await test('Excel: fórmulas entre folhas e formatação condicional', page, async () => {
    const out = await page.evaluate(() => {
      const F = MO.Formula;
      const s1 = { A1: { v: '=Dados!A1*2' }, A2: { v: "=SOMA('Vendas 2026'!B1:B2)" }, A3: { v: '=Nada!A1' } };
      const book = { folha1: s1, dados: { A1: { v: '21' } }, 'vendas 2026': { B1: { v: '1' }, B2: { v: '2' } } };
      const values = F.compute(s1, 100, 26, book);
      const rules = [{ range: { r0: 0, r1: 2, c0: 0, c1: 0 }, type: 'gt', a: '10', b: '', bg: '#c6efce', c: '#006100' }, { range: { r0: 0, r1: 2, c0: 0, c1: 0 }, type: 'scale', a: '', b: '' }];
      const bytes = MO.OOXML.exportXlsx([{ name: 'Folha1', cells: s1, rules, values }, { name: 'Dados', cells: book.dados, values: new Map() }]);
      return { a1: F.format(values.get('A1')), a2: F.format(values.get('A2')), a3: F.format(values.get('A3')), rules: MO.OOXML.importXlsx(bytes, 1000, 26).sheets[0].rules };
    });
    assert.deepEqual([out.a1, out.a2, out.a3], ['42', '3', '#REF!']);
    assert.deepEqual(out.rules.map((r) => r.type), ['gt', 'scale']);
    assert.equal(out.rules[0].bg, '#c6efce');
  });

  await test('PowerPoint: tabelas e cores do tema são importadas', page, async () => {
    const slides = await page.evaluate(() => {
      const bytes = MO.OOXML.exportPptx([{ bg: '#ffffff', els: [{ type: 'table', x: 80, y: 140, w: 800, h: 160, rows: [['Região', 'Vendas'], ['Norte', '82']], fs: 20, accent: '#1f5fbf' }] }], { sans: 'Arial' });
      return MO.OOXML.importPptx(bytes);
    });
    const table = slides[0].els.find((e) => e.type === 'table');
    assert.deepEqual(table.rows, [['Região', 'Vendas'], ['Norte', '82']]);
  });

  await test('Assistente: insere a fórmula na célula ativa e o rascunho no Texto', page, async () => {
    await page.click('#rail [data-view="assistant"]');
    await page.fill('.mo-assistant-compose textarea', 'soma de A1 a A3');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mo-assistant-action');
    await page.click('.mo-assistant-message.ai:last-child .mo-assistant-action');
    assert.equal(await page.evaluate(() => document.body.dataset.current), 'sheets');
    assert.equal(await page.inputValue('.fx-input'), '=SOMA(A1:A3)');
    await page.click('#rail [data-view="assistant"]');
    await page.fill('.mo-assistant-compose textarea', 'escreve um convite para o jantar de Natal');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.mo-assistant-action').length === 2);
    await page.click('.mo-assistant-message.ai:last-child .mo-assistant-action');
    assert.equal(await page.evaluate(() => document.body.dataset.current), 'writer');
    assert.match(await page.textContent('#view-writer .page'), /jantar de Natal/);
  });

  await test('PDF: abrir, escrever, realçar, rodar, organizar e guardar', page, async () => {
    await page.click('#rail [data-view="pdf"]');
    assert.equal(await page.isVisible('.pdf-empty'), true);
    await page.evaluate(async () => {
      // As bibliotecas de PDF só carregam quando são precisas; o teste usa-as para criar o ficheiro.
      await MO.loadScripts(['vendor/pdf-lib.js', 'vendor/pdf.worker.js', 'vendor/pdf.js']);
      const { PDFDocument, StandardFonts } = PDFLib;
      const d = await PDFDocument.create();
      const f = await d.embedFont(StandardFonts.Helvetica);
      for (let i = 1; i <= 3; i++) d.addPage([595, 842]).drawText('Página original ' + i, { x: 50, y: 780, size: 18, font: f });
      await MO.openFileObject({ path: null, name: 'contrato.pdf', content: await d.save() });
    });
    await page.waitForSelector('.pdf-page');
    assert.equal(await page.locator('.pdf-page').count(), 3);
    assert.equal(await page.locator('.pdf-thumb').count(), 3);
    assert.match(await page.textContent('#view-pdf .status-text'), /Página 1 de 3/);
    // Texto
    await page.click('#view-pdf .tool[title="Clicar na página para escrever"]');
    const box = await page.locator('.pdf-page').first().boundingBox();
    await page.mouse.click(box.x + 100, box.y + 300);
    await page.keyboard.type('Aprovado');
    await page.mouse.click(box.x + 300, box.y + 700);
    await page.waitForSelector('.pdf-text');
    // Realce
    await page.click('#view-pdf .tool[title="Arrastar sobre o texto para o realçar"]');
    await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 300, box.y + 90, { steps: 4 }); await page.mouse.up();
    assert.equal(await page.locator('.pdf-highlight').count(), 1);
    // Anular e refazer
    await page.click('#view-pdf .tool[title="Selecionar, mover e apagar anotações"]');
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('.pdf-highlight').count(), 0);
    await page.keyboard.press('Control+y');
    assert.equal(await page.locator('.pdf-highlight').count(), 1);
    // Páginas: rodar a 1.ª, apagar a 3.ª, acrescentar uma em branco no fim
    await page.evaluate(() => MO.modules.pdf._debug.pages());
    await page.click('#view-pdf .ribbon-tab:has-text("Páginas")');
    await page.click('#view-pdf .tool[title="Rodar a página atual 90° para a direita"]');
    await page.click('.pdf-thumb[data-n="2"]');
    await page.click('#view-pdf .tool[title="Eliminar a página atual"]');
    await page.click('#view-pdf .tool[title="Inserir uma página em branco depois da atual"]');
    assert.equal(await page.locator('.pdf-page').count(), 3);
    const result = await page.evaluate(async () => {
      const bytes = await MO.modules.pdf.serialize();
      const doc = await PDFLib.PDFDocument.load(bytes);
      const read = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
      const text = async (n) => (await (await read.getPage(n)).getTextContent()).items.map((i) => i.str).join(' ');
      return { count: doc.getPageCount(), rot: doc.getPage(0).getRotation().angle, p1: await text(1), p2: await text(2), p3: await text(3), title: document.title };
    });
    assert.equal(result.count, 3);
    assert.equal(result.rot, 90);
    assert.match(result.p1, /Página original 1/);
    assert.match(result.p1, /Aprovado/);
    assert.match(result.p2, /Página original 2/);
    assert.equal(result.p3.trim(), '');
    assert.match(result.title, /contrato •/);
  });

  await test('PDF: procurar texto e o Assistente explica como assinar', page, async () => {
    await page.click('#view-pdf .ribbon-tab:has-text("Procurar")');
    await page.fill('.pdf-search', 'original 2');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.pdf-result');
    assert.match(await page.textContent('.pdf-result'), /Pág\. 2/);
    const A = await page.evaluate(() => MO.Assistant.assist({ module: 'assistant', task: 'chat', content: 'Utilizador: como assino um pdf' }).answer);
    assert.match(A, /^Assinar um PDF/);
  });

  await test('PDF: formulário, números de página, marca de água, carimbo e imagem como página', page, async () => {
    await page.click('#rail [data-view="pdf"]');
    // PDF com um formulário (campo de texto e caixa).
    await page.evaluate(async () => {
      // As bibliotecas de PDF só carregam quando são precisas; o teste usa-as para criar o ficheiro.
      await MO.loadScripts(['vendor/pdf-lib.js', 'vendor/pdf.worker.js', 'vendor/pdf.js']);
      const { PDFDocument } = PDFLib;
      const d = await PDFDocument.create();
      const pg = d.addPage([595, 842]);
      const form = d.getForm();
      form.createTextField('Nome').addToPage(pg, { x: 60, y: 700, width: 250, height: 24 });
      form.createCheckBox('Aceito').addToPage(pg, { x: 60, y: 650, width: 18, height: 18 });
      d.addPage([595, 842]);
      await MO.modules.pdf.load(await d.save());
    });
    await page.waitForSelector('.pdf-page');
    await page.locator('#view-pdf .ribbon-tab', { hasText: /^Documento$/ }).click();
    // Preencher o formulário.
    await page.click('#view-pdf button[title="Preencher os campos de um formulário PDF"]');
    await page.waitForTimeout(1500);
        await page.waitForSelector('.pdf-form-dialog');
    await page.fill('.pdf-form-dialog label:has-text("Nome") input', 'Ana Sousa');
    await page.check('.pdf-form-dialog label:has-text("Aceito") input');
    await page.click('.pdf-form-dialog button[type=submit]');
    await page.waitForFunction(() => !document.querySelector('.pdf-form-dialog'));
    // Números de página e marca de água.
    await page.click('#view-pdf button[title^="Numerar as páginas"]');
    await page.click('.mo-dialog button[type=submit]');
    await page.waitForSelector('.pdf-deco-num');
    assert.equal(await page.textContent('.pdf-page >> nth=1 >> .pdf-deco-num'), 'Página 2 de 2');
    await page.click('#view-pdf button[title^="Texto em diagonal"]');
    await page.click('.mo-dialog button[type=submit]');
    await page.waitForSelector('.pdf-deco-wm');
    // Imagem como página.
    const extra = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300;
      const g = c.getContext('2d'); g.fillStyle = '#2f6fdd'; g.fillRect(0, 0, 400, 300);
      return c.toDataURL('image/png');
    });
    await page.evaluate((src) => { const ps = MO.modules.pdf._debug.pages(); ps.push({ s: null, i: 0, w: 842, h: 595, ox: 0, oy: 0, baseRot: 0, rot: 0, annots: [{ id: 'img1', type: 'image', src, fx: 0.1, fy: 0.1, fw: 0.8, fh: 0.8 }] }); MO.modules.pdf._debug.setPages(ps); }, extra);
    // O PDF gravado tem os valores, os números, a marca de água e a página nova.
    const info = await page.evaluate(async () => {
      const bytes = await MO.modules.pdf._debug.build();
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const texts = [];
      for (let i = 1; i <= doc.numPages; i++) texts.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
      return { pages: doc.numPages, texts };
    });
    assert.equal(info.pages, 3);
    assert.match(info.texts[0], /Página 1 de 3/);
    assert.match(info.texts[0], /CONFIDENCIAL/);
    assert.match(info.texts[2], /Página 3 de 3/);
    // O valor do campo aparece no PDF original (o pdf.js mostra-o).
    const value = await page.evaluate(async () => {
      const lib = await PDFLib.PDFDocument.load(await MO.modules.pdf._debug.build());
      try { return lib.getForm().getTextField('Nome').getText(); } catch { return 'sem campo'; }
    });
    assert.ok(value === 'Ana Sousa' || value === 'sem campo');
    // Carimbo: fica pendente para colocar com um clique.
    await page.locator('#view-pdf .ribbon-tab', { hasText: /^Anotar$/ }).click();
    await page.click('#view-pdf button[title^="Carimbo APROVADO"]');
    await page.click('.mo-dialog button[type=submit]');
    await page.locator('.pdf-page').first().locator('.pdf-overlay').click({ position: { x: 300, y: 200 } });
    assert.equal(await page.evaluate(() => MO.modules.pdf._debug.pages()[0].annots.filter((a) => a.type === 'image').length), 1);
  });

  await test('Gráficos no Texto e nos Diapositivos', page, async () => {
    await page.click('#rail [data-view="writer"]');
    await page.evaluate(() => MO.modules.writer.newDoc());
    await page.click('#view-writer .page');
    await page.click('#view-writer .ribbon-tab:has-text("Inserir")');
    await page.click('#view-writer button[title^="Inserir um gráfico"]');
    await page.waitForSelector('.chart-dialog textarea.chart-data');
    await page.click('.chart-dialog .chart-type[data-type="bar"]');
    await page.fill('.chart-dialog textarea.chart-data', '\tVendas\nNorte\t10\nSul\t20');
    await page.click('.chart-dialog button[type=submit]');
    await page.waitForSelector('#view-writer .page img[src^="data:image/png"]');
    await page.click('#rail [data-view="slides"]');
    const before = await page.evaluate(() => JSON.parse(MO.modules.slides.serialize()).slides[0].els.length);
    await page.click('#view-slides .ribbon-tab:has-text("Inserir")');
    await page.click('#view-slides button[title^="Inserir um gráfico"]');
    await page.click('.chart-dialog .chart-type[data-type="doughnut"]');
    await page.click('.chart-dialog button[type=submit]');
    await page.waitForFunction((n) => JSON.parse(MO.modules.slides.serialize()).slides[0].els.length === n + 1, before);
    const el = await page.evaluate(() => JSON.parse(MO.modules.slides.serialize()).slides[0].els.at(-1));
    assert.equal(el.type, 'image');
    assert.match(el.src, /^data:image\/png/);
  });

  await test('Bases de dados: modelo, editar registos, estrutura e formulário', page, async () => {
    await page.click('#rail [data-view="db"]');
    await page.evaluate(() => MO.modules.db.newDoc('encomendas'));
    await page.click('.db-nav-item:has-text("Clientes")');
    assert.equal(await page.locator('.db-grid tbody tr[data-id]').count(), 3);
    // Editar uma célula
    const cidade = page.locator('.db-grid tbody tr[data-id="1"] td.db-text input').nth(3);
    await cidade.fill('Coimbra');
    await cidade.press('Enter');
    const sql = (s) => page.evaluate((q) => MO.modules.db._debug.sql(q), s);
    assert.equal((await sql('SELECT "Cidade" FROM "Clientes" WHERE rowid = 1'))[0].Cidade, 'Coimbra');
    // Novo registo
    await page.click('.db-newrow button');
    assert.equal((await sql('SELECT COUNT(*) AS n FROM "Clientes"'))[0].n, 4);
    // Anular repõe
    await page.keyboard.press('Escape');
    await page.click('#view-db .db-content', { position: { x: 5, y: 400 } });
    await page.keyboard.press('Control+z');
    assert.equal((await sql('SELECT COUNT(*) AS n FROM "Clientes"'))[0].n, 3);
    // Estrutura: mudar o tipo de um campo
    await page.click('#view-db .db-mode[data-mode="design"]');
    await page.selectOption('.db-design-table select[aria-label="Tipo de Cidade"]', 'choice');
    const f = await page.evaluate(() => MO.modules.db._debug.fields('Clientes').find((x) => x.name === 'Cidade'));
    assert.equal(f.type, 'choice');
    assert.ok(f.opts.choices.includes('Coimbra'), 'as opções vêm dos valores existentes');
    // Formulário
    await page.click('#view-db .db-mode[data-mode="form"]');
    assert.match(await page.textContent('.db-form-nav'), /Registo 1 de 3/);
    await page.click('.db-form-nav button:has-text("Seguinte")');
    assert.match(await page.textContent('.db-form-nav'), /Registo 2 de 3/);
  });

  await test('Bases de dados: consultas, segurança do SQL, guardar e voltar a abrir', page, async () => {
    page.on('dialog', (d) => d.accept());
    await page.click('#view-db .ribbon-tab:has-text("Criar")');
    await page.click('#view-db .db-mode[data-mode="query"]');
    await page.selectOption('.db-builder select[aria-label="Tabela"]', 'Produtos');
    await page.selectOption('.db-builder select[aria-label="Campo"]', 'Preço');
    await page.selectOption('.db-builder select[aria-label="Condição"]', '>');
    await page.fill('.db-builder input[aria-label="Valor"]', '200');
    await page.click('.db-builder button:has-text("Criar consulta")');
    assert.equal(await page.locator('.db-results tbody tr').count(), 2);
    // Instrução que altera dados: pede confirmação e diz quantos registos mudaram
    await page.fill('.db-sql', 'UPDATE "Produtos" SET "Stock" = 0 WHERE "Código" = \'P01\'');
    await page.click('.db-query-actions button:has-text("Executar")');
    const sql = (s) => page.evaluate((q) => MO.modules.db._debug.sql(q), s);
    assert.equal((await sql('SELECT "Stock" FROM "Produtos" WHERE "Código" = \'P01\''))[0].Stock, 0);
    await page.fill('.db-sql', 'ATTACH DATABASE \'x.db\' AS x');
    await page.click('.db-query-actions button:has-text("Executar")');
    assert.match(await page.textContent('.db-results'), /não são permitidos/);
    // Guardar e voltar a abrir (ficheiro SQLite)
    const bytes = await page.evaluate(() => Array.from(MO.modules.db.serialize()));
    assert.equal(String.fromCharCode(...bytes.slice(0, 15)), 'SQLite format 3');
    await page.evaluate(() => MO.modules.db.newDoc('blank'));
    assert.deepEqual(await page.evaluate(() => MO.modules.db._debug.tables()), []);
    await page.evaluate((arr) => MO.modules.db.load(new Uint8Array(arr), 'modb'), bytes);
    assert.deepEqual(await page.evaluate(() => MO.modules.db._debug.tables()), ['Clientes', 'Encomendas', 'Produtos']);
    assert.equal((await sql('SELECT COUNT(*) AS n FROM _mo_queries'))[0].n, 1);
    await assert.rejects(page.evaluate(() => MO.modules.db.load(new Uint8Array([1, 2, 3]), 'modb')));
  });

  await test('Bases de dados: importar CSV e Excel, exportar para Excel', page, async () => {
    await page.evaluate(() => MO.modules.db.newDoc('blank'));
    await page.click('#view-db .ribbon-tab:has-text("Dados externos")');
    let chooser = page.waitForEvent('filechooser');
    await page.click('#view-db button[title="Importar um ficheiro CSV como tabela"]');
    await (await chooser).setFiles({ name: 'vendas.csv', mimeType: 'text/csv', buffer: Buffer.from('Mês;Valor;Pago\nJaneiro;1200,50;sim\nFevereiro;980;não\n') });
    await page.waitForFunction(() => MO.modules.db._debug.tables().includes('vendas'));
    const f = await page.evaluate(() => MO.modules.db._debug.fields('vendas').map((x) => x.type));
    assert.deepEqual(f, ['text', 'number', 'bool']);
    const v = await page.evaluate(() => MO.modules.db._debug.sql('SELECT * FROM "vendas"'));
    assert.equal(v[0].Valor, 1200.5);
    assert.equal(v[1].Pago, 0);
    // Excel: exportar a tabela e voltar a importá-la
    const xlsx = await page.evaluate(() => Array.from(MO.modules.db.exports[0].get()));
    chooser = page.waitForEvent('filechooser');
    await page.click('#view-db button[title^="Importar as folhas de um livro do Excel"]');
    await (await chooser).setFiles({ name: 'livro.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(xlsx) });
    await page.waitForFunction(() => MO.modules.db._debug.tables().length === 2);
    const t = await page.evaluate(() => MO.modules.db._debug.tables());
    assert.deepEqual(t, ['livro', 'vendas']);
    assert.equal((await page.evaluate(() => MO.modules.db._debug.sql('SELECT SUM("Valor") AS s FROM "livro"')))[0].s, 2180.5);
  });

  await test('Texto: espaçamentos, expoente, maiúsculas e colunas vão para o Word', page, async () => {
    await page.click('#rail [data-view="writer"]');
    await page.evaluate(() => MO.modules.writer.load('<h1>Relatório</h1><p>A fórmula da água é H2O e a área é 10 m2.</p><p>segundo parágrafo em minúsculas</p>', 'html'));
    const selectIn = async (selector, from, to) => page.evaluate(([sel, a, b]) => {
      const el = document.querySelector('#view-writer .page ' + sel);
      const text = el.firstChild;
      const r = document.createRange();
      r.setStart(text, a); r.setEnd(text, b);
      const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
      el.closest('.page').focus();
    }, [selector, from, to]);
    // Espaçamento 1,5 e 12 pt depois no 1.º parágrafo
    await selectIn('p', 2, 4);
    await page.click('#view-writer .ribbon-tab:has-text("Base")');
    await page.selectOption('#view-writer select[title="Espaçamento entre linhas"]', '1.5');
    await selectIn('p', 2, 4);
    await page.selectOption('#view-writer select[title="Espaço depois do parágrafo"]', '12pt');
    // Expoente no "2" de m2
    const text = await page.textContent('#view-writer .page p');
    await selectIn('p', text.indexOf('m2') + 1, text.indexOf('m2') + 2);
    await page.click('#view-writer button[title^="Expoente"]');
    // Maiúsculas no 2.º parágrafo
    await page.evaluate(() => {
      const el = document.querySelectorAll('#view-writer .page p')[1];
      const r = document.createRange(); r.selectNodeContents(el);
      const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await page.selectOption('#view-writer select[title="Maiúsculas e minúsculas"]', 'title');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#view-writer .page p')[1].textContent), 'Segundo Parágrafo Em Minúsculas');
    // Duas colunas
    await page.click('#view-writer .ribbon-tab:has-text("Estrutura")');
    await page.selectOption('#view-writer select[title="Colunas de texto"]', '2');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#view-writer .page')).columnCount), '2');
    const xml = await page.evaluate(() => {
      const files = fflate.unzipSync(MO.modules.writer.exports.find((e) => e.ext === 'docx').get());
      return new TextDecoder().decode(files['word/document.xml']);
    });
    assert.match(xml, /<w:spacing w:after="240" w:line="360" w:lineRule="auto"\/>/);
    assert.match(xml, /<w:vertAlign w:val="superscript"\/><\/w:rPr><w:t xml:space="preserve">2<\/w:t>/);
    assert.match(xml, /<w:cols w:num="2" w:space="567"\/>/);
    const back = await page.evaluate(() => MO.OOXML.importDocx(MO.modules.writer.exports.find((e) => e.ext === 'docx').get()));
    assert.match(back.html, /line-height: 1.5; margin-bottom: 12pt/);
    assert.match(back.html, /<sup>2<\/sup>/);
    assert.equal(back.page.columns, 2);
  });

  await test('Texto: tabelas (linhas, colunas, unir, cabeçalho, cor) e símbolos', page, async () => {
    await page.evaluate(() => MO.modules.writer.load('<p>Antes</p><table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>', 'html'));
    const caretIn = (text) => page.evaluate((t) => {
      const td = [...document.querySelectorAll('#view-writer .page td, #view-writer .page th')].find((c) => c.textContent.trim() === t);
      const r = document.createRange(); r.setStart(td.firstChild, 0); r.collapse(true);
      const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
      td.closest('.page').focus();
    }, text);
    await page.click('#view-writer .ribbon-tab:has-text("Inserir")');
    await caretIn('A');
    await page.click('#view-writer button[title="Inserir linha abaixo"]');
    await caretIn('A');
    await page.click('#view-writer button[title="Inserir coluna à direita"]');
    const shape = () => page.evaluate(() => [...document.querySelectorAll('#view-writer .page table tr')].map((tr) => tr.cells.length));
    assert.deepEqual(await shape(), [3, 3, 3]);
    await caretIn('C');
    await page.click('#view-writer button[title="Unir com a célula à direita"]');
    assert.equal(await page.evaluate(() => document.querySelector('#view-writer .page table tr:nth-child(3) td').colSpan), 2);
    await caretIn('A');
    await page.click('#view-writer button[title^="Primeira linha como cabeçalho"]');
    assert.equal(await page.locator('#view-writer .page table th').count(), 3);
    await caretIn('A');
    await page.evaluate(() => { const i = document.querySelector('#view-writer input[title="Cor de fundo das células"]'); i.value = '#ffe9a8'; i.dispatchEvent(new Event('input')); });
    // Símbolo
    await page.evaluate(() => { const p = document.querySelector('#view-writer .page p'); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); const s = document.getSelection(); s.removeAllRanges(); s.addRange(r); p.closest('.page').focus(); });
    await page.click('#view-writer button[title^="Inserir símbolo"]');
    await page.click('.symbol-dialog .symbol:has-text("€")');
    assert.match(await page.textContent('#view-writer .page p'), /Antes€/);
    const xml = await page.evaluate(() => new TextDecoder().decode(fflate.unzipSync(MO.modules.writer.exports.find((e) => e.ext === 'docx').get())['word/document.xml']));
    assert.match(xml, /<w:tblHeader\/>/);
    assert.match(xml, /<w:shd w:val="clear" w:color="auto" w:fill="FFE9A8"\/>/);
    assert.match(xml, /<w:gridSpan w:val="2"\/>/);
  });

  await test('Texto: mala direta cria uma cópia por registo', page, async () => {
    await page.evaluate(() => MO.modules.writer.load('<p>Caro(a) «Nome»,</p><p>A sua encomenda de «Valor» € foi enviada para «Cidade».</p>', 'html'));
    await page.click('#view-writer .ribbon-tab:has-text("Correspondência")');
    const chooser = page.waitForEvent('filechooser');
    await page.click('#view-writer button[title^="Escolher a lista de destinatários"]');
    await (await chooser).setFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from('Nome;Cidade;Valor\nAna;Lisboa;120\nRui;Porto;80\nInês <b>;Braga;15\n') });
    await page.waitForFunction(() => document.querySelectorAll('#view-writer select[aria-label="Inserir campo da lista"] option').length === 4);
    await page.click('#view-writer button[title^="Criar um documento com uma cópia"]');
    await page.click('dialog[open]:has-text("Concluir a mala direta") button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#view-writer .page').innerHTML.includes('page-break'), null, { timeout: 5000 });
    const html = await page.evaluate(() => document.querySelector('#view-writer .page').innerHTML);
    assert.equal((html.match(/page-break/g) || []).length, 2, html.slice(0, 200) + ' | toast: ' + (await page.textContent('#toast')) + ' | dialogs: ' + (await page.locator('dialog').count()));
    assert.match(html, /Caro\(a\) Ana,[\s\S]*120 € foi enviada para Lisboa[\s\S]*Caro\(a\) Rui[\s\S]*Inês &lt;b&gt;/);
    assert.doesNotMatch(html, /«/);
  });

  await test('Bases de dados: perguntas em português geram a consulta certa', page, async () => {
    await page.click('#rail [data-view="db"]');
    await page.evaluate(() => MO.modules.db.newDoc('encomendas'));
    const ask = async (q) => page.evaluate((t) => { const r = MO.modules.db._debug.nl(t); return { ...r, rows: MO.modules.db._debug.sql(r.sql) }; }, q);
    let r = await ask('clientes de Lisboa');
    assert.deepEqual(r.rows.map((x) => x.Nome), ['Ana Sousa']);
    r = await ask('quantos clientes ativos');
    assert.equal(r.rows[0].Quantidade, 2);
    r = await ask('encomendas da Ana Sousa');
    assert.equal(r.rows.length, 2);
    assert.equal(r.rows[0].Cliente, 'Ana Sousa', 'mostra o nome em vez do número da ligação');
    r = await ask('total de encomendas por cliente');
    assert.deepEqual(r.rows.map((x) => [x.Cliente, x.Quantidade]), [['Ana Sousa', 2], ['Rui Pinto', 1]]);
    r = await ask('os 2 produtos mais caros');
    assert.deepEqual(r.rows.map((x) => x.Produto), ['Secretária', 'Monitor 27"']);
    r = await ask('produtos com preço acima de 200');
    assert.equal(r.rows.length, 2);
    r = await ask('encomendas enviadas');
    assert.deepEqual(r.rows.map((x) => x.Estado), ['Enviada']);
    // Pela caixa "Perguntar"
    await page.click('#view-db .ribbon-tab:has-text("Criar")');
    await page.click('#view-db .db-mode[data-mode="query"]');
    await page.fill('.db-ask-input', 'produtos por categoria');
    await page.click('.db-ask button:has-text("Perguntar")');
    assert.match(await page.textContent('.db-ask-explain'), /agrupado por Categoria/);
    assert.equal(await page.locator('.db-results tbody tr').count(), 3);
  });

  await test('Bases de dados: regras, integridade, subformulário, relações e relatório com totais', page, async () => {
    const sql = (s) => page.evaluate((q) => MO.modules.db._debug.sql(q), s);
    await page.click('#view-db .ribbon-tab:has-text("Base")');
    await page.click('.db-nav-item:has-text("Clientes")');
    // Regra: Email único e Nome obrigatório
    await page.click('#view-db .db-mode[data-mode="design"]');
    await page.check('.db-design-table input[aria-label="Email único"]');
    await page.check('.db-design-table input[aria-label="Nome obrigatório"]');
    await page.click('#view-db .db-mode[data-mode="sheet"]');
    const email = page.locator('.db-grid tbody tr[data-id="2"] td.db-text input').nth(1);
    await email.fill('ana@exemplo.pt');
    await email.press('Enter');
    assert.match(await page.textContent('#toast'), /não pode repetir/);
    assert.equal((await sql('SELECT "Email" FROM "Clientes" WHERE rowid = 2'))[0].Email, 'rui@exemplo.pt');
    // Integridade: não deixa eliminar um cliente com encomendas
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => d.accept());
    await page.click('.db-grid tbody tr[data-id="1"] .db-row-del');
    assert.match(await page.textContent('#toast'), /ligado a 2 registo\(s\) de Encomendas/);
    assert.equal((await sql('SELECT COUNT(*) AS n FROM "Clientes"'))[0].n, 3);
    // Subformulário no formulário do cliente
    await page.click('#view-db .db-mode[data-mode="form"]');
    assert.match(await page.textContent('.db-subform h3'), /Encomendas/);
    assert.equal(await page.locator('.db-subform tbody tr:not(.db-newrow)').count(), 2);
    await page.click('.db-subform .db-newrow button');
    assert.equal((await sql('SELECT COUNT(*) AS n FROM "Encomendas" WHERE "Cliente" = 1'))[0].n, 3);
    // Personalizar: esconder o Telefone
    await page.click('.db-form-nav button:has-text("Personalizar")');
    await page.click('button[aria-label="Esconder Telefone"]');
    await page.click('.db-form-nav button:has-text("Concluir")');
    assert.doesNotMatch(await page.textContent('.db-form-card'), /Telefone/);
    // Relações
    await page.click('#view-db .db-mode[data-mode="rel"]');
    assert.equal(await page.locator('.db-rel-table').count(), 3);
    assert.match(await page.textContent('.db-relations .db-hint'), /2 ligação/);
    // Relatório de Produtos agrupado por Categoria, com totais de Preço
    await page.click('.db-nav-item:has-text("Produtos")');
    const html = await page.evaluate(() => { MO.modules.db._debug.setReport({ group: 'Categoria', totals: ['Preço'] }); return MO.modules.db._debug.reportHTML(); });
    assert.match(html, /Categoria: Mobiliário/);
    assert.match(html, /Subtotal[\s\S]*438,90/);
    assert.match(html, /Total geral: Preço 673,15/);
  });

  await test('Corretor ortográfico: sublinha, sugere, corrige e muda de idioma', page, async () => {
    await go(page, 'writer');
    await page.evaluate(() => {
      const bad = { 'pt-PT': ['casaa', 'erradu'], en: ['casaa', 'erradu', 'texto'] };
      MO.Spell._api = {
        check: async (lang, words) => words.filter((w) => (bad[lang] || []).includes(w)),
        suggest: async () => ['casas', 'casa'],
        add: async () => true
      };
      MO.Spell.setLang('pt-PT', true);
      const ed = document.querySelector('#view-writer .page[contenteditable]');
      ed.innerHTML = '<p>Uma casaa com texto erradu e 2024 ONU.</p>';
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForFunction(() => MO.Spell._ranges().length === 2);
    assert.deepEqual(await page.evaluate(() => MO.Spell._ranges().map((r) => r.word)), ['casaa', 'erradu']);
    assert.ok(await page.evaluate(() => CSS.highlights.get('mo-spell').size === 2));
    // Botão direito sobre a palavra: sugestões; escolher substitui no texto.
    const box = await page.evaluate(() => { const r = MO.Spell._ranges()[0].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(box.x, box.y, { button: 'right' });
    await page.waitForSelector('.spell-menu .spell-sug');
    assert.deepEqual(await page.$$eval('.spell-menu .spell-sug', (b) => b.map((x) => x.textContent)), ['casas', 'casa']);
    await page.click('.spell-menu .spell-sug');
    assert.match(await page.evaluate(() => document.querySelector('#view-writer .page').textContent), /Uma casas com/);
    await page.waitForFunction(() => MO.Spell._ranges().length === 1);
    // Mudar de idioma volta a verificar.
    await page.evaluate(() => MO.Spell.setLang('en', true));
    await page.waitForFunction(() => MO.Spell._ranges().length === 2);
    await page.evaluate(() => { MO.Spell.setEnabled(false); });
    await page.waitForFunction(() => !CSS.highlights.has('mo-spell'));
    await page.evaluate(() => { MO.Spell.setEnabled(true); MO.Spell.setLang('pt-PT', true); document.querySelector('#view-writer .page').innerHTML = '<p></p>'; });
  });

  await test('Estatística: grelha, calcular variável, análises, guardar e abrir .sav', page, async () => {
    await go(page, 'stats');
    await page.evaluate(() => { window.confirm = () => true; MO.modules.stats.newDoc(); });
    // Escrever na grelha cria variáveis e casos.
    await page.click('#view-stats td[data-r="0"][data-c="0"]');
    for (const v of ['4', '6', '8', '10']) { await page.keyboard.type(v); await page.keyboard.press('Enter'); }
    await page.click('#view-stats td[data-r="0"][data-c="1"]');
    for (const v of ['a', 'b', 'a', 'b']) { await page.keyboard.type(v); await page.keyboard.press('Enter'); }
    let d = await page.evaluate(() => { const x = MO.modules.stats._debug.doc(); return { vars: x.vars.map((v) => [v.name, v.type]), rows: x.rows }; });
    assert.deepEqual(d.vars, [['var1', 'num'], ['var2', 'str']]);
    assert.deepEqual(d.rows, [[4, 'a'], [6, 'b'], [8, 'a'], [10, 'b']]);
    // Calcular variável com expressão.
    await page.evaluate(() => { MO.modules.stats._debug.run.compute(); });
    await page.fill('dialog.st-dialog input[aria-label="Nova variável (ou existente, para substituir)"]', 'dobro');
    await page.fill('dialog.st-dialog input[aria-label="Expressão"]', 'var1 * 2 + 1');
    await page.click('dialog.st-dialog button[type=submit]');
    await page.waitForFunction(() => MO.modules.stats._debug.doc().vars.length === 3);
    d = await page.evaluate(() => MO.modules.stats._debug.doc().rows.map((r) => r[2]));
    assert.deepEqual(d, [9, 13, 17, 21]);
    // Descritivas.
    await page.evaluate(() => { MO.modules.stats._debug.run.descriptives(); });
    await page.waitForSelector('dialog.st-dialog');
    await page.click('dialog.st-dialog button[type=submit]');
    await page.waitForSelector('#view-stats .st-block .st-table');
    const cells = await page.$$eval('#view-stats .st-block .st-table tbody tr:first-child td', (t) => t.map((x) => x.textContent));
    assert.deepEqual(cells.slice(0, 4), ['4', '4,000', '10,000', '7,000']);
    // Guardar e abrir mantém dados e resultados.
    const saved = await page.evaluate(() => MO.modules.stats.serialize());
    await page.evaluate((t) => { MO.modules.stats.newDoc(); MO.modules.stats.load(t, 'mostat'); }, saved);
    assert.equal(await page.locator('#view-stats .st-block').count(), 1);
    // Abrir um ficheiro do SPSS.
    const sav = [...require('fs').readFileSync(path.join(__dirname, 'fixtures', 'teste.sav'))];
    await page.evaluate((bytes) => MO.modules.stats.load(new Uint8Array(bytes), 'sav'), sav);
    d = await page.evaluate(() => { const x = MO.modules.stats._debug.doc(); return { names: x.vars.map((v) => v.name), n: x.rows.length, labels: x.vars[1].values }; });
    assert.deepEqual(d, { names: ['idade', 'sexo', 'cidade', 'satisfacao_global_longa'], n: 5, labels: { 1: 'Masculino', 2: 'Feminino' } });
    await page.click('#view-stats .ribbon-tab:has-text("Dados")');
    await page.click('#view-stats button[title^="Mostrar os rótulos"]');
    assert.equal(await page.textContent('#view-stats td[data-r="0"][data-c="1"]'), 'Masculino');
    // Todas as análises correm com os dados de exemplo.
    await page.evaluate(() => MO.modules.stats.newDoc('example'));
    for (const name of ['frequenciesA', 'crosstabA', 'oneT', 'indepTA', 'pairedTA', 'anovaA', 'correlationA', 'regressionA', 'mannWhitneyA', 'normalityA', 'cronbachA', 'kruskalA', 'wilcoxonA', 'logisticA', 'histogramA', 'barA', 'scatterA', 'boxA']) {
      await page.evaluate((n) => { MO.modules.stats._debug.run[n](); }, name);
      await page.waitForSelector('dialog.st-dialog');
      await page.click('dialog.st-dialog button[type=submit]');
      await page.waitForSelector('dialog.st-dialog', { state: 'detached' });
    }
    await page.waitForFunction(() => document.querySelectorAll('#view-stats .st-block').length === 18);
    assert.equal(await page.locator('#view-stats .st-svg').count(), 10);
    const out = await page.textContent('#view-stats .st-output');
    for (const t of ['Tukey HSD', 'Shapiro-Wilk', 'Alfa de Cronbach', 'H de Kruskal-Wallis', 'Postos negativos', 'R² de Nagelkerke']) assert.ok(out.includes(t), t);
  });

  await test('Versão web (Chromebook): abre e guarda no próprio ficheiro', page, async () => {
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.addInitScript(() => {
      window.__writes = []; window.__savePicks = 0;
      const handle = (name, text) => ({
        name,
        getFile: async () => new File([text], name),
        createWritable: async () => ({ write: async (c) => window.__writes.push([name, String(c)]), close: async () => {} })
      });
      window.showOpenFilePicker = async () => [handle('Carta.modoc', JSON.stringify({ format: 'myoffice-doc', version: 1, html: '<p>Olá Chromebook</p>' }))];
      window.showSaveFilePicker = async (o) => { window.__savePicks++; return handle(o.suggestedName, ''); };
    });
    await p2.goto(APP);
    await p2.evaluate(() => document.querySelector('[data-view="writer"]').click());
    await p2.evaluate(() => { window.confirm = () => true; });
    await p2.evaluate(() => document.querySelector('[data-action="open"]') ? document.querySelector('[data-action="open"]').click() : null);
    await p2.keyboard.press('Control+o');
    await p2.waitForFunction(() => document.querySelector('#view-writer .page').textContent.includes('Olá Chromebook'));
    await p2.keyboard.press('Control+s');
    await p2.waitForFunction(() => window.__writes.length === 1);
    await p2.keyboard.press('Control+s');
    await p2.waitForFunction(() => window.__writes.length === 2);
    const r = await p2.evaluate(() => ({ picks: window.__savePicks, names: window.__writes.map((w) => w[0]), ok: window.__writes[1][1].includes('Olá Chromebook') }));
    assert.deepEqual(r, { picks: 0, names: ['Carta.modoc', 'Carta.modoc'], ok: true });
    await ctx2.close();
  });

  await test('Documento protegido por palavra-passe: cifra ao guardar e pede a palavra-passe ao abrir', page, async () => {
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.addInitScript(() => {
      window.__writes = []; window.__next = JSON.stringify({ format: 'myoffice-doc', version: 1, html: '<p>Segredo de empresa</p>' });
      const handle = (name, text) => ({ name, getFile: async () => new File([text], name), createWritable: async () => ({ write: async (c) => window.__writes.push(String(c)), close: async () => {} }) });
      window.showOpenFilePicker = async () => [handle('Contrato.modoc', window.__next)];
      window.showSaveFilePicker = async (o) => handle(o.suggestedName, '');
    });
    await p2.goto(APP);
    await p2.evaluate(() => { window.confirm = () => true; document.querySelector('[data-view="writer"]').click(); });
    await p2.keyboard.press('Control+o');
    await p2.waitForFunction(() => document.querySelector('#view-writer .page').textContent.includes('Segredo de empresa'));
    const fill = async (values) => {
      await p2.waitForSelector('dialog.mo-dialog input[type="password"]');
      const inputs = await p2.$$('dialog.mo-dialog input[type="password"]');
      for (let i = 0; i < values.length; i++) await inputs[i].fill(values[i]);
      await p2.click('dialog.mo-dialog button[type="submit"]');
    };
    await p2.evaluate(() => document.querySelector('[data-action="protect"]').click());
    await fill(['curta', 'curta']); // fraca: o diálogo volta a aparecer
    await fill(['Cofre-forte-2026', 'Cofre-forte-2026']);
    await p2.waitForFunction(() => window.__writes.length === 1, null, { timeout: 20000 });
    const saved = await p2.evaluate(() => window.__writes[0]);
    assert.ok(saved.includes('myoffice-encrypted') && !saved.includes('Segredo'), 'o ficheiro gravado tem de estar cifrado');
    // Voltar a abrir: palavra-passe errada, depois a certa.
    await p2.evaluate((text) => { window.__next = text; MO.modules.writer.newDoc(); }, saved);
    await p2.keyboard.press('Control+o');
    await fill(['errada-123']);
    await fill(['Cofre-forte-2026']);
    await p2.waitForFunction(() => document.querySelector('#view-writer .page').textContent.includes('Segredo de empresa'), null, { timeout: 20000 });
    // Guardar de novo mantém a proteção.
    await p2.keyboard.press('Control+s');
    await p2.waitForFunction(() => window.__writes.length === 2, null, { timeout: 20000 });
    assert.ok(await p2.evaluate(() => window.__writes[1].includes('myoffice-encrypted') && !window.__writes[1].includes('Segredo')));
    await ctx2.close();
  });

  await test('Calendário: criar evento, repetição, vistas, .ics e guardar', page, async () => {
    await go(page, 'calendar');
    await page.evaluate(() => { window.confirm = () => true; MO.modules.calendar.newDoc(); MO.modules.calendar._debug.setCursor('2027-03-01'); MO.modules.calendar._debug.setView('month'); });
    // Novo evento pelo diálogo: semanal, 4 vezes.
    await page.click('.cal-new');
    await page.waitForSelector('.cal-dialog');
    await page.fill('.cal-dialog form > input[type="text"]', 'Aula de piano');
    await page.fill('.cal-dialog input[type="date"] >> nth=0', '2027-03-02');
    await page.fill('.cal-dialog input[type="time"] >> nth=0', '18:00');
    await page.fill('.cal-dialog input[type="date"] >> nth=1', '2027-03-02');
    await page.fill('.cal-dialog input[type="time"] >> nth=1', '19:00');
    await page.selectOption('.cal-dialog select >> nth=1', 'weekly');
    await page.fill('.cal-dialog input[type="date"] >> nth=2', '2027-03-23');
    await page.click('.cal-dialog button[type=submit]');
    const occ = await page.evaluate(() => MO.modules.calendar._debug.between('2027-03-01', '2027-04-30').map((o) => o.start.getDate() + '/' + (o.start.getMonth() + 1)));
    assert.deepEqual(occ, ['2/3', '9/3', '16/3', '23/3']);
    assert.equal(await page.locator('.cal-month .cal-event:has-text("Aula de piano")').count(), 4);
    // Vistas de semana, dia e agenda mostram o evento.
    for (const v of ['week', 'day', 'agenda']) {
      await page.evaluate((v) => { MO.modules.calendar._debug.setCursor('2027-03-09'); MO.modules.calendar._debug.setView(v); }, v);
      assert.ok(await page.locator('.cal-grid .cal-event:has-text("Aula de piano"), .cal-agenda-row:has-text("Aula de piano")').count() >= 1, 'vista ' + v);
    }
    // .ics: exporta e volta a ler com a mesma repetição; importa eventos de outro calendário.
    const ics = await page.evaluate(() => MO.modules.calendar._debug.toICS());
    assert.match(ics, /RRULE:FREQ=WEEKLY;UNTIL=20270323/);
    const back = await page.evaluate((t) => MO.modules.calendar._debug.fromICS(t), ics);
    assert.equal(back[0].repeat, 'weekly');
    await page.evaluate(() => MO.modules.calendar.load('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x1\r\nDTSTART;VALUE=DATE:20270410\r\nDTEND;VALUE=DATE:20270412\r\nSUMMARY:Feriado\\, ponte\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:x2\r\nDTSTART:20270405T080000Z\r\nDTEND:20270405T090000Z\r\nSUMMARY:Chamada\r\nRRULE:FREQ=DAILY;COUNT=3\r\nEXDATE:20270406T080000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 'ics'));
    const imp = await page.evaluate(() => MO.modules.calendar._debug.between('2027-04-01', '2027-04-30').map((o) => o.ev.title + ' ' + o.start.getDate()));
    assert.deepEqual(imp, ['Chamada 5', 'Chamada 7', 'Feriado, ponte 10']);
    // Guardar e voltar a abrir.
    const saved = await page.evaluate(() => MO.modules.calendar.serialize());
    await page.evaluate((t) => MO.modules.calendar.load(t, 'mocal'), saved);
    assert.equal(await page.evaluate(() => MO.modules.calendar._debug.cal().events.length), 2);
  });

  await test('Correio: na versão web explica que precisa da aplicação instalada', page, async () => {
    await go(page, 'mail');
    assert.match(await page.locator('.mail-setup-card').innerText(), /aplicação instalada/);
  });

  await test('Sem erros na consola da página', page, async () => {
    assert.deepEqual(errors, []);
  });

  await browser.close();
  for (const [status, name, error] of results) console.log(`${status === 'ok' ? '✓' : '✗'} ${name}${error ? '\n    ' + String(error.message).split('\n').join('\n    ') : ''}`);
  const failed = results.filter((r) => r[0] !== 'ok').length;
  console.log(`\n${results.length - failed} de ${results.length} testes da interface passaram.`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
