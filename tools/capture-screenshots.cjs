const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('console', (message) => console.log('BROWSER:', message.text()));
  const pageErrors = [];
  page.on('pageerror', (error) => { pageErrors.push(error.message); console.error('PAGE ERROR:', error.message); });

  console.log('A abrir o MyOffice...');
  await page.goto(pathToFileURL(path.resolve('src/index.html')).href, { waitUntil: 'load', timeout: 60000 });
  // Os programas só são preparados quando abertos; as capturas preparam-nos todos antes de os encher.
  await page.evaluate(() => ['writer', 'sheets', 'slides', 'draw', 'notes', 'projects', 'image', 'pdf', 'db', 'stats'].forEach((id) => MO.ensureModule(id)));
  // As fotos mostram cada programa como na aplicação instalada: sem a barra com os outros programas.
  await page.addStyleTag({ content: '#rail, #launcher, #launcher-menu { display: none !important; }' });
  await page.waitForTimeout(1200);
  const out = path.resolve('docs/screenshots');
  fs.mkdirSync(out, { recursive: true });

  async function capture(view, filename) {
    console.log('A capturar:', view);
    await page.evaluate((id) => {
      const button = document.querySelector('.rail-btn[data-view="' + id + '"]');
      if (!button) throw new Error('Navegação não encontrada: ' + id);
      button.click();
    }, view);
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; });
    const visible = await page.locator('#view-' + view).evaluate((el) => !el.hidden);
    if (!visible) throw new Error('A vista não ficou visível: ' + view);
    await page.screenshot({ path: path.join(out, filename), fullPage: false });
  }

  await capture('home', 'inicio.png');

  // Testa os três fluxos de criação a partir de modelos editáveis.
  console.log('A validar modelos de arranque...');
  await page.locator('[data-template-module="writer"][data-template="report"]').click();
  await page.locator('#view-writer').waitFor({ state: 'visible' });
  if (!(await page.locator('#view-writer .page').innerText()).includes('Relatório de projeto')) {
    throw new Error('O modelo de relatório não foi aplicado.');
  }
  await page.evaluate(() => document.querySelector('.rail-btn[data-view="home"]').click());
  await page.locator('[data-template-module="sheets"][data-template="budget"]').click();
  await page.locator('#view-sheets').waitFor({ state: 'visible' });
  if (!(await page.locator('#view-sheets').innerText()).includes('Habitação')) {
    throw new Error('O modelo de orçamento não foi aplicado.');
  }
  await page.evaluate(() => document.querySelector('.rail-btn[data-view="home"]').click());
  await page.locator('[data-template-module="slides"][data-template="pitch"]').click();
  await page.locator('#view-slides').waitFor({ state: 'visible' });
  if (!(await page.locator('#view-slides').innerText()).includes('A nossa proposta')) {
    throw new Error('O modelo de apresentação não foi aplicado.');
  }

  await capture('writer', 'texto.png');
  // Folhas com um gráfico do orçamento, criado como um utilizador o faria.
  await capture('sheets', 'folhas.png');
  await page.locator('#view-sheets td[data-r="0"][data-c="0"]').click();
  await page.locator('#view-sheets td[data-r="6"][data-c="2"]').click({ modifiers: ['Shift'] });
  await page.locator('#view-sheets .ribbon-tabs .ribbon-tab').filter({ hasText: 'Dados' }).click();
  await page.locator('#view-sheets button[aria-label*="Criar gráfico"]').click();
  await page.locator('.chart-dialog .chart-preview svg').waitFor({ state: 'visible' });
  await page.locator('.chart-dialog input[type=text]').fill('Orçamento e gasto real');
  await page.locator('.chart-dialog button[type=submit]').click();
  await page.locator('#view-sheets .sheet-chart svg').waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; });
  await page.screenshot({ path: path.join(out, 'folhas.png'), fullPage: false });
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.visibility = ''; });
  if (!(await page.locator('#view-sheets button').filter({ hasText: 'Analisar com IA' }).count())) {
    throw new Error('O assistente IA de Folhas não está disponível na faixa.');
  }
  await capture('slides', 'diapositivos.png');
  // Desenho com formas novas e anotação à mão.
  await page.evaluate(() => {
    const d = MO.modules.draw;
    d.newDoc('flow');
    const data = JSON.parse(d.serialize());
    data.nodes.push({ type: 'star', x: 1180, y: 80, w: 120, h: 110, text: '', fill: '#ffe9a8', stroke: '#c9a227', color: '#202a27', fontSize: 16, bold: true });
    data.nodes.push({ type: 'callout', x: 1040, y: 640, w: 240, h: 130, text: 'Rever com a equipa', fill: '#eee8f6', stroke: '#9b8bc4', color: '#202a27', fontSize: 18, bold: true });
    const wave = []; for (let i = 0; i <= 40; i++) wave.push([980 + i * 6, 560 + Math.sin(i / 4) * 14]);
    data.strokes = [{ pts: wave, color: '#c62828', width: 4, alpha: 1 }, { pts: [[940, 470], [1300, 470]], color: '#ffe14d', width: 18, alpha: 0.35 }];
    d.load(JSON.stringify(data));
  });
  await capture('draw', 'desenho.png');
  // Caderno de exemplo nas Notas.
  await page.evaluate(() => {
    const n = MO.modules.notes;
    n.newDoc('project');
    const data = JSON.parse(n.serialize());
    const p = data.sections[0].pages[0];
    p.title = 'Lançamento da loja online';
    p.blocks = [
      { x: 30, y: 20, w: 380, html: '<h3>Objetivo</h3><p>Abrir a loja online até <b>1 de março</b>, com pagamentos por MB WAY e cartão.</p><p class="mo-tag-imp">Orçamento máximo: 12 000 €</p>' },
      { x: 440, y: 20, w: 380, html: '<h3>Tarefas</h3><ul class="mo-check"><li class="mo-done">Escolher a plataforma</li><li class="mo-done">Fotografar os produtos</li><li>Escrever as descrições</li><li>Configurar os portes</li></ul>' },
      { x: 30, y: 250, w: 380, html: '<h3>Dúvidas</h3><p class="mo-tag-q">Fazemos entregas para as ilhas?</p><p class="mo-tag-idea">Oferecer portes acima de 50 €</p>' }
    ];
    const ring = []; for (let i = 0; i <= 48; i++) ring.push([620 + Math.cos(i / 7.6) * 150, 330 + Math.sin(i / 7.6) * 60]);
    p.strokes = [{ pts: ring, color: '#2f6fdd', width: 3, alpha: 1 }, { pts: [[470, 450], [520, 420], [560, 440]], color: '#2f6fdd', width: 3, alpha: 1 }];
    data.sections.push({ name: 'Reuniões', color: '#17806a', pages: [{ title: 'Kick-off', date: new Date().toISOString(), blocks: [], strokes: [] }] });
    n.load(JSON.stringify(data));
  });
  await capture('notes', 'notas.png');
  // Plano de lançamento nos Projetos, com progresso e caminho crítico.
  await page.evaluate(() => {
    const p = MO.modules.projects;
    p.newDoc('launch');
    const data = JSON.parse(p.serialize());
    data.name = 'Lançamento da loja online';
    data.showCritical = true;
    data.scale = 'weeks';
    const who = ['', 'Ana', 'Rui', '', 'Equipa TI', 'Marta', '', 'Agência', 'Rui', ''];
    const done = [0, 100, 60, 0, 25, 0, 0, 10, 0, 0];
    data.tasks.forEach((t, i) => { t.who = who[i]; t.progress = done[i]; });
    p.load(JSON.stringify(data));
  });
  await capture('projects', 'projetos.png');
  // Imagem: paisagem desenhada aqui, com uma camada de texto e um ajuste.
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1000;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 640); sky.addColorStop(0, '#5b8fd6'); sky.addColorStop(1, '#f4c27a');
    g.fillStyle = sky; g.fillRect(0, 0, 1600, 1000);
    g.fillStyle = '#ffe7a3'; g.beginPath(); g.arc(1180, 420, 90, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3f6b55'; g.beginPath(); g.moveTo(0, 700); g.lineTo(380, 360); g.lineTo(760, 700); g.closePath(); g.fill();
    g.fillStyle = '#2f5545'; g.beginPath(); g.moveTo(520, 720); g.lineTo(980, 300); g.lineTo(1500, 720); g.closePath(); g.fill();
    const sea = g.createLinearGradient(0, 640, 0, 1000); sea.addColorStop(0, '#2f7fa0'); sea.addColorStop(1, '#1b4f68');
    g.fillStyle = sea; g.fillRect(0, 680, 1600, 320);
    const bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
    await MO.modules.image.load(bytes, 'png');
    const doc = MO.modules.image._debug.doc();
    doc.layers[0].adj.saturate = 125; doc.layers[0].adj.contrast = 108;
    MO.modules.image._debug.addText('Férias 2026', 90, 90, { size: 110, color: '#ffffff', shadow: true });
  });
  await capture('image', 'imagem.png');
  // PDF de exemplo, com uma anotação e um realce.
  await page.evaluate(async () => {
    await MO.loadScripts(['vendor/pdf-lib.js', 'vendor/pdf.worker.js', 'vendor/pdf.js']);
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const d = await PDFDocument.create();
    const bold = await d.embedFont(StandardFonts.HelveticaBold);
    const f = await d.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= 3; i++) {
      const pg = d.addPage([595, 842]);
      pg.drawText('Proposta de prestação de serviços', { x: 60, y: 760, size: 22, font: bold, color: rgb(0.1, 0.16, 0.14) });
      pg.drawText(`Página ${i} de 3 · Referência 2026/041`, { x: 60, y: 735, size: 11, font: f, color: rgb(0.4, 0.45, 0.42) });
      ['1. Âmbito: apoio à transformação digital da equipa comercial.', '2. Prazo: 12 semanas a contar da data de adjudicação.', '3. Valor total: 18 400 € (IVA não incluído).', '4. Pagamento: 30% na adjudicação e 70% na entrega.'].forEach((t, k) => pg.drawText(t, { x: 60, y: 680 - k * 26, size: 12, font: f }));
      pg.drawText('Assinatura do cliente', { x: 60, y: 200, size: 11, font: f, color: rgb(0.4, 0.45, 0.42) });
      pg.drawLine({ start: { x: 60, y: 215 }, end: { x: 300, y: 215 }, thickness: 0.8 });
    }
    await MO.openFileObject({ path: null, name: 'Proposta.pdf', content: await d.save() });
    const st = MO.modules.pdf._debug.pages();
    st[0].annots = [
      { id: 'h1', type: 'highlight', fx: 0.09, fy: 0.231, fw: 0.47, fh: 0.024, color: '#ffe066' },
      { id: 't1', type: 'text', fx: 0.62, fy: 0.22, text: 'Confirmar valor', size: 12, color: '#c8463d' }
    ];
    MO.modules.pdf._debug.setPages(st);
  });
  await capture('pdf', 'pdf.png');
  // Bases de dados: o modelo de encomendas, com tabelas ligadas.
  await page.evaluate(() => MO.modules.db.newDoc('encomendas'));
  await capture('db', 'bases-de-dados.png');
  // Estatística: inquérito de exemplo com fiabilidade (alfa de Cronbach) e ANOVA com Tukey.
  await page.evaluate(() => { window.confirm = () => true; document.querySelector('.rail-btn[data-view="stats"]').click(); MO.modules.stats.newDoc('example'); });
  for (const name of ['cronbachA', 'anovaA']) {
    await page.evaluate((n) => { MO.modules.stats._debug.run[n](); }, name);
    // Na fiabilidade fica de fora o item invertido (como depois de ler o aviso), para mostrar um alfa típico.
    if (name === 'cronbachA') await page.evaluate(() => { for (const l of document.querySelectorAll('dialog.st-dialog .st-varitem')) if (/invertido/.test(l.textContent)) l.querySelector('input').checked = false; });
    await page.click('dialog.st-dialog button[type=submit]');
    await page.waitForSelector('dialog.st-dialog', { state: 'detached' });
  }
  await page.waitForTimeout(600);
  await page.evaluate(() => { document.querySelector('.st-outpane').scrollTop = 0; });
  await capture('stats', 'estatistica.png');
  await capture('assistant', 'assistente-ia.png');
  if (!(await page.locator('#view-assistant textarea[aria-label="Mensagem para o Assistente"]').count())) {
    throw new Error('A aplicação Assistente IA não foi inicializada.');
  }
  if (!(await page.locator('#view-assistant .mo-assistant-shortcuts button').count())) {
    throw new Error('Os atalhos do Assistente IA não foram apresentados.');
  }
  if (pageErrors.length) throw new Error('Erros na interface: ' + pageErrors.join(' | '));

  await capture('sheets', 'comandos.png');
  await page.click('#palette-btn');
  await page.fill('.palette-input', 'borda');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'comandos.png'), fullPage: false });
  await page.keyboard.press('Escape');

  await capture('home', 'modo-escuro.png');
  await page.evaluate(() => {
    const button = document.querySelector('#mode-toggle');
    if (document.documentElement.dataset.mode !== 'dark') button.click();
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; });
  await page.screenshot({ path: path.join(out, 'modo-escuro.png'), fullPage: false });

  await browser.close();
  console.log('Capturas concluídas.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
