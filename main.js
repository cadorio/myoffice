'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, session, safeStorage } = require('electron');
const policies = require('./policies');
const { fileURLToPath } = require('url');
const license = require('./license.js').createManager(app);
const ai = require('./ai');
const dbServers = require('./dbserver.js').createManager(app, safeStorage);
const mailServers = require('./mailserver.js').createManager(app, safeStorage, dialog);
const spell = require('./spell.js').createThreaded(app.getPath('userData'));
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');

const NATIVE_EXT = ['modoc', 'mosheet', 'moslides', 'modraw', 'monotes', 'moproj', 'moimg', 'pdf', 'modb', 'mostat', 'mocal'];
// Formatos do Word, Excel e PowerPoint: são binários (ZIP) e convertidos na interface.
const BINARY_EXT = ['docx', 'xlsx', 'pptx', 'pdf', 'modb', 'accdb', 'mdb', 'png', 'jpg', 'jpeg', 'webp', 'sav'];
// Só para abrir: OpenDocument, modelos e ficheiros com macros do Office, GIF e BMP.
const BINARY_OPEN = [...BINARY_EXT, 'docm', 'dotx', 'dotm', 'xlsm', 'xltx', 'xltm', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm', 'odt', 'ods', 'odp', 'gif', 'bmp'];
const OPEN_EXT = [...NATIVE_EXT, ...BINARY_OPEN, 'html', 'htm', 'txt', 'csv', 'tsv', 'tab', 'rtf', 'md', 'markdown', 'ics'];
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_RECENT = 8;
const APP_ROOT = path.join(__dirname, 'src') + path.sep;

// Cada programa tem a sua janela, independente das outras (como o Word e o Excel):
// 'home' é o ecrã inicial; os restantes são os programas.
const APPS = ['home', 'writer', 'sheets', 'slides', 'draw', 'notes', 'projects', 'image', 'pdf', 'db', 'stats', 'assistant', 'mail', 'calendar'];
const APP_TITLE = { home: 'MyOffice', writer: 'MyOffice Texto', sheets: 'MyOffice Folhas', slides: 'MyOffice Diapositivos', draw: 'MyOffice Desenho', notes: 'MyOffice Notas', projects: 'MyOffice Projetos', image: 'MyOffice Imagem', pdf: 'MyOffice PDF', db: 'MyOffice Bases de dados', stats: 'MyOffice Estatística', assistant: 'MyOffice Assistente', mail: 'MyOffice Correio e Calendário', calendar: 'MyOffice Correio e Calendário' };
const EXT_APP = { mocal: 'mail', ics: 'mail', modoc: 'writer', docx: 'writer', docm: 'writer', dotx: 'writer', dotm: 'writer', odt: 'writer', rtf: 'writer', md: 'writer', markdown: 'writer', xlsm: 'sheets', xltx: 'sheets', xltm: 'sheets', ods: 'sheets', tsv: 'sheets', tab: 'sheets', pptm: 'slides', potx: 'slides', potm: 'slides', ppsx: 'slides', ppsm: 'slides', odp: 'slides', gif: 'image', bmp: 'image', html: 'writer', htm: 'writer', txt: 'writer', mosheet: 'sheets', xlsx: 'sheets', csv: 'sheets', moslides: 'slides', pptx: 'slides', modraw: 'draw', monotes: 'notes', moproj: 'projects', moimg: 'image', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', pdf: 'pdf', modb: 'db', accdb: 'db', mdb: 'db', mostat: 'stats', sav: 'stats' };
const windows = new Map(); // app -> { win, dirty, ready, queue }
let pendingFile = null;
let pendingView = null;
let recent = [];
// Caminhos escolhidos pelo utilizador num diálogo; só estes podem ser reescritos sem perguntar.
const approvedPaths = new Set();

const extOf = (p) => path.extname(p).slice(1).toLowerCase();
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');

// Ícone próprio de cada programa (resources/icons/<id>.ico no Windows instalado).
function windowIcon(appId) {
  if (process.platform === 'linux') {
    const png = path.join(app.isPackaged ? path.join(process.resourcesPath, 'icons') : path.join(__dirname, 'build', 'icons'), appId + '.png');
    return fsSync.existsSync(png) ? png : path.join(__dirname, 'build', 'icon.png');
  }
  if (process.platform !== 'win32' || appId === 'home') return undefined;
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'icons') : path.join(__dirname, 'build', 'icons');
  const file = path.join(dir, appId + '.ico');
  return fsSync.existsSync(file) ? file : undefined;
}

// Sem menu inicial: sem programa indicado, abre o último usado (ou o Texto).
function lastAppFile() { return path.join(app.getPath('userData'), 'last-app.txt'); }
function lastApp() {
  try {
    const id = fsSync.readFileSync(lastAppFile(), 'utf8').trim();
    if (APPS.includes(id) && id !== 'home' && isInstalled(id)) return id;
  } catch (_) { /* primeira execução */ }
  const chosen = installedApps();
  return chosen ? [...chosen][0] : 'writer';
}
function rememberApp(appId) {
  if (appId === 'home') return;
  try { fsSync.writeFileSync(lastAppFile(), appId); } catch (_) { /* não é essencial */ }
}

function viewFromArgv(argv) {
  const args = new Set(argv);
  for (const id of ['writer', 'sheets', 'slides', 'draw', 'notes', 'projects', 'image', 'pdf', 'db', 'stats', 'assistant', 'mail', 'calendar']) {
    if (args.has('--' + id)) return id;
  }
  return null;
}

function fileFromArgv(argv) {
  for (const arg of argv.slice(1).reverse()) {
    if (arg.startsWith('-')) continue;
    if (!OPEN_EXT.includes(extOf(arg))) continue;
    const full = path.resolve(arg);
    if (fsSync.existsSync(full)) return full;
  }
  return null;
}

async function loadRecent() {
  try {
    const list = JSON.parse(await fs.readFile(recentFile(), 'utf8'));
    // O ficheiro pode ter sido alterado fora da aplicação: só entram caminhos absolutos de documentos próprios.
    if (Array.isArray(list)) {
      recent = list.filter((p) => typeof p === 'string' && path.isAbsolute(p) && NATIVE_EXT.includes(extOf(p))).slice(0, MAX_RECENT);
    }
  } catch {
    recent = [];
  }
}

async function addRecent(p) {
  if (!NATIVE_EXT.includes(extOf(p))) return;
  recent = [p, ...recent.filter((x) => x !== p)].slice(0, MAX_RECENT);
  app.addRecentDocument(p);
  try {
    await writeAtomic(recentFile(), JSON.stringify(recent));
  } catch {
    /* a lista de recentes é apenas uma conveniência */
  }
}

// Escreve primeiro num ficheiro temporário e só depois substitui o destino, para que uma falha
// a meio (disco cheio, corte de energia) não deixe o documento do utilizador truncado.
async function writeAtomic(target, data) {
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmp, data, typeof data === 'string' ? { encoding: 'utf8', mode: 0o600 } : { mode: 0o600 });
    await fs.rename(tmp, target);
  } catch (error) {
    await fs.rm(tmp, { force: true });
    throw error;
  }
}

async function readDocument(p) {
  if (!OPEN_EXT.includes(extOf(p))) return { error: 'Tipo de ficheiro não suportado.' };
  try {
    const stat = await fs.stat(p);
    if (stat.size > MAX_FILE_BYTES) return { error: 'O ficheiro é demasiado grande.' };
    const content = BINARY_OPEN.includes(extOf(p)) ? new Uint8Array(await fs.readFile(p)) : await fs.readFile(p, 'utf8');
    approvedPaths.add(p);
    await addRecent(p);
    return { path: p, name: path.basename(p), content };
  } catch {
    return { error: 'Não foi possível ler o ficheiro.' };
  }
}

// Envia uma mensagem à janela de um programa, esperando que a página esteja pronta.
function sendTo(appId, channel, ...args) {
  const entry = windows.get(appId);
  if (!entry) return;
  if (entry.ready) entry.win.webContents.send(channel, ...args);
  else entry.queue.push([channel, args]);
}

// Abre (ou traz para a frente) a janela de um programa.
// Programas escolhidos no instalador (programas.txt ao lado do executável). Sem ficheiro: todos.
let installedCache;
function installedApps() {
  if (installedCache !== undefined) return installedCache;
  installedCache = null;
  try {
    if (app.isPackaged) {
      const list = fsSync.readFileSync(policies.locate('programas.txt'), 'utf8')
        .split(/\r?\n/).map((x) => x.trim()).filter((x) => APPS.includes(x) && x !== 'home');
      if (list.length) installedCache = new Set(list);
    }
  } catch (_) { /* ZIP portátil, MSI ou desenvolvimento: todos os programas */ }
  return installedCache;
}
const isInstalled = (appId) => appId === 'home' || ((!installedApps() || installedApps().has(appId)) && policies.allowsProgram(appId));

// O Calendário vive na janela do Correio (um só programa, como no Outlook).
const WINDOW_OF = { calendar: 'mail' };

function openApp(appId) {
  if (!APPS.includes(appId)) return null;
  if (WINDOW_OF[appId]) {
    const entry = openApp(WINDOW_OF[appId]);
    if (entry) sendTo(WINDOW_OF[appId], 'open-view', appId);
    return entry;
  }
  if (!isInstalled(appId)) {
    dialog.showMessageBox({ type: 'info', title: 'MyOffice', message: `O ${APP_TITLE[appId]} não foi instalado.`, detail: 'Para o acrescentar, volte a executar o instalador do MyOffice e escolha este programa.' });
    return null;
  }
  let entry = windows.get(appId);
  if (!entry) entry = createWindow(appId);
  else {
    if (entry.win.isMinimized()) entry.win.restore();
    entry.win.focus();
  }
  return entry;
}

async function openInRenderer(p) {
  const appId = EXT_APP[extOf(p)];
  if (!appId) return;
  openApp(appId);
  sendTo(appId, 'open-file', await readDocument(p));
}

function sendMenu(action) {
  const focused = BrowserWindow.getFocusedWindow();
  const entry = [...windows.values()].find((e) => e.win === focused) || [...windows.values()][0];
  if (entry) entry.win.webContents.send('menu', action);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const item = (label, action, accelerator) => ({ label, accelerator, click: () => sendMenu(action) });
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Ficheiro',
      submenu: [
        item('Novo', 'new', 'CmdOrCtrl+N'),
        item('Abrir…', 'open', 'CmdOrCtrl+O'),
        { type: 'separator' },
        item('Guardar', 'save', 'CmdOrCtrl+S'),
        item('Guardar como…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        item('Exportar como PDF…', 'exportPdf', 'CmdOrCtrl+Shift+E'),
        item('Pré-visualizar impressão', 'printPreview', 'CmdOrCtrl+Shift+P'),
        item('Imprimir…', 'print', 'CmdOrCtrl+P'),
        { type: 'separator' },
        isMac ? { role: 'close', label: 'Fechar' } : { role: 'quit', label: 'Sair' }
      ]
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'cut', label: 'Cortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' }
      ]
    },
    {
      label: 'Ver',
      submenu: [
        // Cada programa é independente: o menu Ver não abre os outros programas (abrem-se pelos
        // seus próprios atalhos, no menu Iniciar, no Launchpad ou no menu de aplicações).
        { role: 'zoomIn', label: 'Aumentar zoom' },
        { role: 'zoomOut', label: 'Diminuir zoom' },
        { role: 'resetZoom', label: 'Zoom normal', accelerator: 'CmdOrCtrl+Alt+0' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Ecrã inteiro' },
        // As ferramentas de programador só existem em desenvolvimento, nunca na aplicação instalada.
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: 'Ferramentas de programador' }])
      ]
    },
    {
      label: 'Ajuda',
      submenu: [item('Acerca do MyOffice', 'about')]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(appId) {
  const offset = 28 * (windows.size % 6);
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    x: windows.size ? 80 + offset : undefined,
    y: windows.size ? 60 + offset : undefined,
    // Branco: esta cor também preenche as margens das páginas exportadas para PDF.
    backgroundColor: '#ffffff',
    // A janela só aparece quando o programa está pronto: sem o quadro escuro e depois branco
    // que o Windows mostrava enquanto a página carregava.
    show: false,
    title: policies.edition() ? APP_TITLE[appId].replace('MyOffice', 'MyOffice Empresa') : APP_TITLE[appId],
    icon: windowIcon(appId),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      // O corretor próprio (spell.js) funciona igual em todos os sistemas e sem Internet.
      spellcheck: false,
      // Guarda o código já compilado dos scripts: a partir da segunda vez, os programas abrem mais depressa.
      v8CacheOptions: 'bypassHeatCheck'
    }
  });
  const entry = { win, appId, dirty: false, ready: false, queue: [] };
  rememberApp(appId);
  windows.set(appId, entry);
  // Mostra quando a página avisa que está pronta (app:ready); por segurança, mostra na mesma
  // pouco depois do primeiro desenho, se esse aviso não chegar.
  entry.reveal = () => { if (!win.isDestroyed() && !win.isVisible()) { win.show(); win.focus(); } };
  win.once('ready-to-show', () => setTimeout(entry.reveal, 1500));
  setTimeout(entry.reveal, 6000);

  // Windows: cada programa é um grupo próprio na barra de tarefas.
  if (process.platform === 'win32') {
    win.setAppDetails({
      appId: 'pt.myoffice.' + appId,
      appIconPath: windowIcon(appId) || process.execPath,
      relaunchCommand: `"${process.execPath}"${appId === 'home' ? '' : ' --' + appId}`,
      relaunchDisplayName: APP_TITLE[appId]
    });
  }

  win.loadFile(path.join(__dirname, 'src', 'index.html'), { query: { app: appId, versao: app.getVersion(), pasta: app.isPackaged ? path.dirname(process.execPath) : '', ...(policies.edition() ? { edicao: policies.edition() } : {}) } });

  // A aplicação é uma página local: nunca navega nem abre janelas.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.on('close', (e) => {
    if (!entry.dirty) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Cancelar', 'Fechar sem guardar'],
      defaultId: 0,
      cancelId: 0,
      message: 'Existem alterações por guardar.',
      detail: 'Se fechar agora, essas alterações serão perdidas.'
    });
    if (choice === 0) e.preventDefault();
    // O utilizador escolheu descartar as alterações deste programa.
    else for (const id of [appId, ...Object.keys(WINDOW_OF).filter((k) => WINDOW_OF[k] === appId)]) if (DRAFT_MODULES.includes(id)) fsSync.rmSync(draftFile(id), { force: true });
  });

  // Se a página deixar de responder, o utilizador pode esperar ou recarregar; os rascunhos de
  // recuperação automática permitem retomar o trabalho depois de recarregar.
  win.on('unresponsive', () => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Esperar', 'Recarregar'],
      defaultId: 0,
      cancelId: 0,
      message: `${APP_TITLE[appId]} não está a responder.`,
      detail: 'Pode esperar que termine ou recarregar. Ao recarregar, as alterações desde a última recuperação automática (até 30 segundos) perdem-se. Os outros programas não são afetados.'
    });
    if (choice === 1 && !win.isDestroyed()) {
      entry.dirty = false;
      entry.ready = false;
      win.webContents.forcefullyCrashRenderer();
      win.reload();
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return;
    entry.dirty = false;
    entry.ready = false;
    win.reload();
  });

  win.on('closed', () => {
    if (windows.get(appId) === entry) windows.delete(appId);
  });
  return entry;
}

// Só a página principal da nossa janela pode usar o IPC (nunca um iframe ou outra origem).
function entryOf(event) {
  for (const entry of windows.values()) if (!entry.win.isDestroyed() && event.sender === entry.win.webContents) return entry;
  return null;
}
function fromOurWindow(event) {
  const entry = entryOf(event);
  return Boolean(entry) && event.senderFrame === entry.win.webContents.mainFrame;
}
const winOf = (event) => entryOf(event).win;

// ---------- Recuperação automática ----------
// A interface envia de 30 em 30 segundos uma cópia dos documentos com alterações por guardar.
const DRAFT_MODULES = ['writer', 'sheets', 'slides', 'draw', 'notes', 'projects', 'stats', 'calendar'];
const draftFile = (id) => path.join(app.getPath('userData'), 'drafts', id + '.json');

async function saveDraft(draft) {
  if (!draft || !DRAFT_MODULES.includes(draft.module) || typeof draft.content !== 'string' || draft.content.length > MAX_FILE_BYTES) return false;
  try {
    await fs.mkdir(path.dirname(draftFile(draft.module)), { recursive: true });
    const name = typeof draft.name === 'string' ? draft.name.slice(0, 255) : null;
    const origin = typeof draft.path === 'string' && approvedPaths.has(draft.path) ? draft.path : null;
    await writeAtomic(draftFile(draft.module), JSON.stringify({ name, path: origin, saved: Date.now(), content: draft.content }));
    return true;
  } catch {
    return false;
  }
}

async function listDrafts() {
  const out = [];
  for (const id of DRAFT_MODULES) {
    try {
      const draft = JSON.parse(await fs.readFile(draftFile(id), 'utf8'));
      if (typeof draft.content !== 'string') continue;
      // O caminho original só é devolvido se ainda existir; volta a ficar autorizado para gravação.
      let origin = null;
      if (typeof draft.path === 'string' && NATIVE_EXT.includes(extOf(draft.path)) && fsSync.existsSync(draft.path)) {
        origin = draft.path;
        approvedPaths.add(origin);
      }
      out.push({ module: id, name: typeof draft.name === 'string' ? draft.name : null, path: origin, saved: Number(draft.saved) || 0, content: draft.content });
    } catch {
      /* sem rascunho para este módulo */
    }
  }
  return out;
}

async function clearDrafts(id) {
  for (const module of id ? [id] : DRAFT_MODULES) {
    if (DRAFT_MODULES.includes(module)) await fs.rm(draftFile(module), { force: true }).catch(() => {});
  }
}

const SAVE_EXT = [...NATIVE_EXT, ...BINARY_EXT, 'html', 'txt', 'csv', 'svg', 'md', 'ics'];
// Formatos gravados como bytes (os restantes são texto).
const BINARY_SAVE = [...BINARY_EXT];
function cleanExt(filters) {
  const ext = Array.isArray(filters) && filters[0] && Array.isArray(filters[0].extensions) ? String(filters[0].extensions[0]).toLowerCase() : '';
  return SAVE_EXT.includes(ext) ? ext : null;
}

// A aplicação é só uma página local. Bloqueia todos os pedidos de rede e a leitura de ficheiros
// fora da pasta da interface, mesmo que algum conteúdo malicioso chegasse a ser carregado.
function lockDownSession() {
  const ses = session.defaultSession;
  // O corretor do Chromium descarregaria dicionários da Google; o MyOffice usa o seu (spell.js).
  ses.setSpellCheckerEnabled(false);
  if (process.platform !== 'darwin') ses.setSpellCheckerDictionaryDownloadURL('https://localhost.invalid/');
  ses.webRequest.onBeforeRequest((details, callback) => {
    let allowed = /^(data|blob|devtools|chrome-devtools):/i.test(details.url);
    if (!allowed && details.url.startsWith('file:')) {
      try {
        allowed = fileURLToPath(details.url).startsWith(APP_ROOT);
      } catch {
        allowed = false;
      }
    }
    callback({ cancel: !allowed });
  });
  denyDevices(ses);
}

// Câmara, microfone, ecrã, USB, HID, série, Bluetooth, localização, notificações…: tudo recusado.
// Só o ecrã inteiro é permitido.
function denyDevices(ses) {
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'fullscreen'));
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen');
  ses.setDevicePermissionHandler(() => false);
  if (ses.setDisplayMediaRequestHandler) ses.setDisplayMediaRequestHandler((_req, callback) => callback({}));
  ses.on('select-hid-device', (event, _details, callback) => { event.preventDefault(); callback(); });
  ses.on('select-serial-port', (event, _ports, _wc, callback) => { event.preventDefault(); callback(''); });
  ses.on('select-usb-device', (event, _details, callback) => { event.preventDefault(); callback(); });
  ses.on('will-download', (event) => event.preventDefault());
}

// Pré-visualização de impressão: sessão própria, também sem rede. Só o PDF temporário (na pasta
// temporária) e o leitor de PDF do Chromium podem ser carregados.
let previewLocked = false;
function lockDownPreview() {
  const ses = session.fromPartition('myoffice-preview');
  if (previewLocked) return ses;
  previewLocked = true;
  const tmp = path.resolve(app.getPath('temp'));
  ses.webRequest.onBeforeRequest((details, callback) => {
    let allowed = /^(data|blob|chrome-extension|chrome|devtools):/i.test(details.url);
    if (!allowed && details.url.startsWith('file:')) {
      try {
        const p = fileURLToPath(details.url);
        allowed = path.dirname(p) === tmp && /^myoffice-pre-visualizacao-\d+-\d+\.pdf$/.test(path.basename(p));
      } catch { allowed = false; }
    }
    callback({ cancel: !allowed });
  });
  denyDevices(ses);
  return ses;
}

const LICENSE_BLOCK = 'O período experimental terminou. Ative uma licença em Ficheiro › Licença para guardar e exportar.';

function registerIpc() {
  ai.register(ipcMain, fromOurWindow, { app, safeStorage });
  // Ligações a servidores de bases de dados: só a janela do programa Bases de dados as pode usar.
  dbServers.register(ipcMain, (event) => fromOurWindow(event) && entryOf(event).appId === 'db');
  // Correio: só a janela do programa Correio fala com os servidores de correio.
  mailServers.register(ipcMain, (event) => fromOurWindow(event) && entryOf(event).appId === 'mail', winOf);
  ipcMain.handle('spell:languages', (event) => (fromOurWindow(event) ? spell.languages() : []));
  ipcMain.handle('spell:check', (event, lang, words) => (fromOurWindow(event) ? spell.check(lang, words) : []));
  ipcMain.handle('spell:suggest', (event, lang, word) => (fromOurWindow(event) ? spell.suggest(lang, word) : []));
  ipcMain.handle('spell:add', (event, word) => (fromOurWindow(event) ? spell.addWord(word) : false));
  ipcMain.handle('license:status', (event) => (fromOurWindow(event) ? license.status() : null));
  ipcMain.handle('license:activate', (event, key) => (fromOurWindow(event) ? license.activate(key) : null));

  ipcMain.on('app:ready', (event) => {
    if (!fromOurWindow(event)) return;
    const entry = entryOf(event);
    entry.ready = true;
    for (const [channel, args] of entry.queue.splice(0)) entry.win.webContents.send(channel, ...args);
  });

  // O programa já desenhou o primeiro ecrã: mostra a janela.
  ipcMain.on('app:painted', (event) => {
    if (!fromOurWindow(event)) return;
    const entry = entryOf(event);
    if (entry.reveal) entry.reveal();
  });

  // Abrir outro programa na sua janela; opcionalmente com um modelo para começar.
  ipcMain.on('app:open', (event, appId, template) => {
    if (!fromOurWindow(event) || !APPS.includes(appId)) return;
    openApp(appId);
    if (typeof template === 'string' && /^[a-z0-9-]{1,40}$/.test(template)) sendTo(appId, 'open-template', template);
  });

  // Um ficheiro aberto na janela errada passa para a janela do programa certo.
  ipcMain.on('app:openPath', (event, p) => {
    if (!fromOurWindow(event) || typeof p !== 'string' || !approvedPaths.has(p)) return;
    openInRenderer(p);
  });

  // O Assistente entrega fórmulas e rascunhos às Folhas e ao Texto.
  ipcMain.on('app:deliver', (event, appId, action) => {
    if (!fromOurWindow(event) || !['writer', 'sheets'].includes(appId) || !action || typeof action !== 'object') return;
    const kind = appId === 'sheets' ? 'formula' : 'draft';
    // Rascunhos podem levar uma imagem (por exemplo um diagrama do Desenho): até 6 MB.
    const value = String(kind === 'formula' ? action.value : action.html || '').slice(0, kind === 'formula' ? 2000 : 6000000);
    if (action.kind !== kind || !value) return;
    openApp(appId);
    sendTo(appId, 'deliver', { kind, value });
  });

  // O Assistente lê o conteúdo do documento ou da folha abertos noutra janela.
  let nextRequest = 1;
  const waiting = new Map();
  ipcMain.handle('app:content', (event, appId) => {
    if (!fromOurWindow(event) || !['writer', 'sheets'].includes(appId)) return '';
    const target = windows.get(appId);
    if (!target || !target.ready) return '';
    const id = nextRequest++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { waiting.delete(id); resolve(''); }, 3000);
      waiting.set(id, (text) => { clearTimeout(timer); resolve(text); });
      target.win.webContents.send('content-request', id);
    });
  });
  ipcMain.on('app:contentReply', (event, id, text) => {
    if (!fromOurWindow(event)) return;
    const done = waiting.get(id);
    if (!done) return;
    waiting.delete(id);
    done(typeof text === 'string' ? text.slice(0, 6000) : '');
  });

  ipcMain.handle('draft:save', (event, draft) => (fromOurWindow(event) ? saveDraft(draft) : false));
  ipcMain.handle('draft:list', (event) => (fromOurWindow(event) ? listDrafts() : []));
  ipcMain.handle('draft:clear', (event, id) => (fromOurWindow(event) ? clearDrafts(typeof id === 'string' ? id : null) : null));

  ipcMain.on('app:dirty', (event, value) => {
    if (fromOurWindow(event)) entryOf(event).dirty = Boolean(value);
  });

  ipcMain.handle('recent:get', async (event) => {
    if (!fromOurWindow(event)) return [];
    const alive = [];
    for (const p of recent) {
      try {
        await fs.access(p);
        alive.push({ path: p, name: path.basename(p) });
      } catch {
        /* o ficheiro já não existe */
      }
    }
    return alive;
  });

  ipcMain.handle('file:open', async (event) => {
    if (!fromOurWindow(event)) return null;
    const res = await dialog.showOpenDialog(winOf(event), {
      title: 'Abrir',
      properties: ['openFile'],
      filters: [
        { name: 'Ficheiros suportados', extensions: OPEN_EXT },
        { name: 'Documentos MyOffice', extensions: NATIVE_EXT },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'Bases de dados (MyOffice, Access)', extensions: ['modb', 'accdb', 'mdb'] },
        { name: 'Word, Excel e PowerPoint', extensions: ['docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'xltx', 'pptx', 'pptm', 'potx', 'ppsx'] },
        { name: 'LibreOffice (OpenDocument)', extensions: ['odt', 'ods', 'odp'] },
        { name: 'Outros documentos (RTF, Markdown)', extensions: ['rtf', 'md', 'markdown'] }
      ]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return readDocument(res.filePaths[0]);
  });

  ipcMain.handle('file:openRecent', async (event, p) => {
    if (!fromOurWindow(event)) return null;
    if (typeof p !== 'string' || !recent.includes(p)) return { error: 'Ficheiro desconhecido.' };
    return readDocument(p);
  });

  ipcMain.handle('file:save', async (event, opts) => {
    if (!fromOurWindow(event) || !opts) return null;
    if (!(await license.status()).canSave) return { error: LICENSE_BLOCK };
    const binary = opts.content instanceof Uint8Array;
    if (!binary && typeof opts.content !== 'string') return null;
    if (opts.content.length > MAX_FILE_BYTES) return { error: 'O documento é demasiado grande para ser guardado.' };
    const ext = cleanExt(opts.filters);
    if (!ext) return null;
    // O conteúdo tem de corresponder ao tipo: binário só nos formatos ZIP, texto nos restantes.
    if (binary !== BINARY_SAVE.includes(ext)) return null;
    const filters = [{ name: String(opts.filters[0].name || ext).slice(0, 60), extensions: [ext] }];
    // Escrita direta só em documentos próprios que o utilizador já abriu ou guardou; tudo o resto passa pelo diálogo.
    const direct = typeof opts.path === 'string' && approvedPaths.has(opts.path) && NATIVE_EXT.includes(extOf(opts.path));
    let target = direct ? opts.path : null;

    if (!target) {
      const res = await dialog.showSaveDialog(winOf(event), {
        title: 'Guardar',
        defaultPath: path.basename(String(opts.defaultName || 'Sem título')),
        filters
      });
      if (res.canceled || !res.filePath) return null;
      target = res.filePath;
      const chosenExt = path.extname(target).toLowerCase();
      if (chosenExt !== '.' + ext) {
        target = chosenExt ? target.slice(0, -chosenExt.length) + '.' + ext : target + '.' + ext;
      }
    }

    try {
      await writeAtomic(target, binary ? Buffer.from(opts.content.buffer, opts.content.byteOffset, opts.content.byteLength) : opts.content);
    } catch {
      return { error: 'Não foi possível guardar o ficheiro.' };
    }
    if (opts.remember) {
      approvedPaths.add(target);
      await addRecent(target);
    }
    return { path: target, name: path.basename(target) };
  });

  ipcMain.handle('file:exportPdf', async (event, opts) => {
    if (!fromOurWindow(event)) return null;
    if (!(await license.status()).canSave) return { error: LICENSE_BLOCK };
    const res = await dialog.showSaveDialog(winOf(event), {
      title: 'Exportar como PDF',
      defaultPath: path.basename(String((opts && opts.defaultName) || 'Documento.pdf')),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePath) return null;
    const target = path.extname(res.filePath) ? res.filePath : res.filePath + '.pdf';
    try {
      // O tamanho e as margens da página vêm da regra @page definida pela aplicação.
      const data = await winOf(event).webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 }
      });
      await writeAtomic(target, data);
    } catch {
      return { error: 'Não foi possível criar o PDF.' };
    }
    return { path: target, name: path.basename(target) };
  });

  // Pré-visualização: o documento é convertido em PDF e mostrado numa janela com o leitor de PDF
  // do Chromium, que permite ver as páginas, ampliar e imprimir.
  ipcMain.handle('file:printPreview', async (event, opts) => {
    if (!fromOurWindow(event)) return null;
    const file = path.join(app.getPath('temp'), `myoffice-pre-visualizacao-${process.pid}-${Date.now()}.pdf`);
    try {
      const data = await winOf(event).webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      await fs.writeFile(file, data, { mode: 0o600 });
    } catch {
      return { error: 'Não foi possível preparar a pré-visualização.' };
    }
    lockDownPreview();
    const preview = new BrowserWindow({
      parent: winOf(event),
      width: 980,
      height: 860,
      title: `Pré-visualização — ${String((opts && opts.title) || 'Documento').slice(0, 120)}`,
      autoHideMenuBar: true,
      backgroundColor: '#525659',
      // Sessão própria: o bloqueio de ficheiros da janela principal não se aplica ao PDF temporário.
      webPreferences: { partition: 'myoffice-preview', plugins: true, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged }
    });
    preview.on('closed', () => fs.rm(file, { force: true }).catch(() => {}));
    await preview.loadFile(file).catch(() => {});
    return { ok: true };
  });

  // Imprimir diretamente: abre o diálogo de impressão do sistema.
  ipcMain.handle('file:print', async (event) => {
    if (!fromOurWindow(event)) return null;
    return new Promise((resolve) => {
      winOf(event).webContents.print({ silent: false, printBackground: true }, (ok, reason) => resolve(ok ? { ok: true } : reason === 'cancelled' ? null : { error: 'Não foi possível imprimir.' }));
    });
  });
}

// Nenhum conteúdo pode criar webviews, navegar ou abrir janelas.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-frame-navigate', (event) => { if (!event.isMainFrame) event.preventDefault(); });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// macOS e Linux: cada programa abre-se do menu da Dock (macOS) ou tem o seu próprio atalho
// no menu de aplicações (Linux, ~/.local/share/applications), como os atalhos do Windows.
const DESKTOP_NAME = { writer: 'Texto', sheets: 'Folhas', slides: 'Diapositivos', draw: 'Desenho', notes: 'Notas', projects: 'Projetos', image: 'Imagem', pdf: 'PDF', db: 'Bases de dados', stats: 'Estatística', assistant: 'Assistente', mail: 'Correio e Calendário' };
const DESKTOP_MIME = { writer: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document;application/vnd.oasis.opendocument.text;application/rtf;text/markdown;', sheets: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;application/vnd.oasis.opendocument.spreadsheet;text/csv;', slides: 'application/vnd.openxmlformats-officedocument.presentationml.presentation;application/vnd.oasis.opendocument.presentation;', image: 'image/png;image/jpeg;image/webp;image/gif;image/bmp;', pdf: 'application/pdf;' };
function setupLaunchers() {
  const ids = Object.keys(DESKTOP_NAME).filter((id) => isInstalled(id));
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setMenu(Menu.buildFromTemplate(ids.map((id) => ({ label: APP_TITLE[id], click: () => openApp(id) }))));
  }
  if (process.platform === 'darwin' && app.isPackaged) setupMacLaunchers(ids);
  if (process.platform !== 'linux' || !app.isPackaged) return;
  try {
    // AppImage: o executável real é o próprio ficheiro .AppImage.
    const exec = process.env.APPIMAGE || process.execPath;
    const dir = path.join(app.getPath('home'), '.local', 'share', 'applications');
    fsSync.mkdirSync(dir, { recursive: true });
    const quote = (p) => '"' + p.replace(/(["`$\\])/g, '\\$1') + '"';
    // O Calendário passou a fazer parte do Correio (1.43): o atalho próprio sai.
    fsSync.rmSync(path.join(dir, 'myoffice-calendar.desktop'), { force: true });
    for (const id of Object.keys(DESKTOP_NAME)) {
      const file = path.join(dir, `myoffice-${id}.desktop`);
      if (!ids.includes(id)) { fsSync.rmSync(file, { force: true }); continue; }
      // Os ícones vão para a pasta de ícones do utilizador (no AppImage, resources muda a cada arranque).
      const iconDir = path.join(app.getPath('home'), '.local', 'share', 'icons', 'hicolor', '256x256', 'apps');
      fsSync.mkdirSync(iconDir, { recursive: true });
      const src = path.join(process.resourcesPath, 'icons', id + '.png');
      const icon = 'myoffice-' + id;
      if (fsSync.existsSync(src)) fsSync.copyFileSync(src, path.join(iconDir, icon + '.png'));
      const body = ['[Desktop Entry]', 'Type=Application', `Name=MyOffice ${DESKTOP_NAME[id]}`, `Comment=${APP_TITLE[id]}`, `Exec=${quote(exec)} --${id} %F`, `Icon=${icon}`, 'Terminal=false', 'Categories=Office;', `StartupWMClass=MyOffice`, DESKTOP_MIME[id] ? `MimeType=${DESKTOP_MIME[id]}` : null, ''].filter((l) => l !== null).join('\n');
      if (!fsSync.existsSync(file) || fsSync.readFileSync(file, 'utf8') !== body) fsSync.writeFileSync(file, body, { mode: 0o644 });
    }
  } catch { /* sem atalhos: a aplicação continua a funcionar */ }
}

// macOS: uma pequena aplicação por programa em ~/Applications/MyOffice («MyOffice Folhas.app»…),
// com o seu ícone, para aparecer no Launchpad, no Spotlight e poder ser posta na Dock. Cada uma
// arranca o MyOffice com --<programa>; se já estiver aberto, o pedido passa para a janela existente.
function macIcns(png) {
  // Formato ICNS mínimo: um único ícone PNG de 256×256 (tipo 'ic08').
  const head = Buffer.alloc(8);
  head.write('ic08', 0, 'ascii');
  head.writeUInt32BE(png.length + 8, 4);
  const top = Buffer.alloc(8);
  top.write('icns', 0, 'ascii');
  top.writeUInt32BE(png.length + 16, 4);
  return Buffer.concat([top, head, png]);
}

function setupMacLaunchers(ids) {
  try {
    const root = path.join(app.getPath('home'), 'Applications', 'MyOffice');
    const appBundle = path.resolve(process.execPath, '..', '..', '..'); // …/MyOffice.app
    const xml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sh = (t) => "'" + t.replace(/'/g, "'\\''") + "'";
    fsSync.rmSync(path.join(root, 'MyOffice Calendário.app'), { recursive: true, force: true });
    for (const id of Object.keys(DESKTOP_NAME)) {
      const name = `MyOffice ${DESKTOP_NAME[id]}`;
      const bundle = path.join(root, name + '.app');
      if (!ids.includes(id)) { fsSync.rmSync(bundle, { recursive: true, force: true }); continue; }
      const contents = path.join(bundle, 'Contents');
      // «open -n» arranca uma nova instância do MyOffice.app (com a sua própria Dock); se já houver
      // uma aberta, essa nova instância passa o pedido à existente e fecha-se logo.
      const script = `#!/bin/sh\nexec /usr/bin/open -n -a ${sh(appBundle)} --args --${id} "$@"\n`;
      const scriptFile = path.join(contents, 'MacOS', 'launcher');
      // Só se reescreve quando muda (por exemplo, a aplicação foi movida para outra pasta).
      if (fsSync.existsSync(scriptFile) && fsSync.readFileSync(scriptFile, 'utf8') === script) continue;
      fsSync.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
      fsSync.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
      const plist = ['<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
        '<plist version="1.0"><dict>',
        `<key>CFBundleName</key><string>${xml(name)}</string>`,
        `<key>CFBundleDisplayName</key><string>${xml(name)}</string>`,
        `<key>CFBundleIdentifier</key><string>com.github.cadorio.myoffice.${id}</string>`,
        '<key>CFBundleExecutable</key><string>launcher</string>',
        '<key>CFBundleIconFile</key><string>icon</string>',
        '<key>CFBundlePackageType</key><string>APPL</string>',
        `<key>CFBundleShortVersionString</key><string>${xml(app.getVersion())}</string>`,
        '<key>LSUIElement</key><true/>',
        '</dict></plist>', ''].join('\n');
      fsSync.writeFileSync(path.join(contents, 'Info.plist'), plist);
      const png = path.join(process.resourcesPath, 'icons', id + '.png');
      if (fsSync.existsSync(png)) fsSync.writeFileSync(path.join(contents, 'Resources', 'icon.icns'), macIcns(fsSync.readFileSync(png)));
      fsSync.writeFileSync(scriptFile, script, { mode: 0o755 });
    }
  } catch { /* sem atalhos: a aplicação continua a funcionar */ }
}


if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pendingFile = fileFromArgv(process.argv);
  pendingView = pendingFile ? null : viewFromArgv(process.argv);

  // Uma segunda execução (atalho, ficheiro aberto no Explorador) abre o programa certo.
  app.on('second-instance', (_event, argv) => {
    const p = fileFromArgv(argv);
    if (p) openInRenderer(p);
    else openApp(viewFromArgv(argv) || lastApp());
  });

  // macOS: ficheiro aberto a partir do Finder.
  app.on('open-file', (event, p) => {
    event.preventDefault();
    if (app.isReady()) openInRenderer(p);
    else pendingFile = p;
  });

  app.whenReady().then(async () => {
    lockDownSession();
    await loadRecent();
    registerIpc();
    buildMenu();
    setupLaunchers();
    if (pendingFile) openInRenderer(pendingFile);
    else openApp(pendingView || lastApp());
    pendingFile = null;
    pendingView = null;

    app.on('activate', () => {
      if (!windows.size) openApp(lastApp());
    });
  });

  app.on('before-quit', () => { dbServers.closeAll(); mailServers.closeAll(); });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
