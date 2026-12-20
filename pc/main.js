'use strict';
/* Lil Hub PC (Windows/Linux) - processo principal Electron.
   Conta/sync (Firebase), YouTube Music, downloads offline e
   proxy de midia vivem aqui; a interface (app.js) so conversa
   pela ponte do preload.js. Configuracao do projeto fica em
   firebase-config.json ao lado do app (fora do Git, igual ao
   assets/firebase-config.json do Android); sessao cifrada com
   safeStorage do sistema quando disponivel. */
const { app, BrowserWindow, Menu, shell, ipcMain, protocol,
  safeStorage, Notification, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { parseHttpUrl, GITHUB_HOSTS, cmpVer, isNewerPc } =
  require('./security');
const { Firebase } = require('./firebase');
const { Ytm, UA } = require('./ytm');

protocol.registerSchemesAsPrivileged([{
  scheme: 'lhmedia',
  privileges: { standard: true, secure: true, supportFetchAPI: true,
    stream: true, corsEnabled: true },
}]);

function loadConfig() {
  const candidates = [
    path.join(__dirname, 'firebase-config.json'),
    path.join(__dirname, '..', 'assets', 'firebase-config.json'),
    path.join(process.resourcesPath || '', 'firebase-config.json'),
  ];
  for (const p of candidates) {
    try {
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (cfg && cfg.apiKey && cfg.projectId) return cfg;
    } catch (e) {}
  }
  return {};
}

/* ---------- sessao cifrada ---------- */
const sessionFile = () => path.join(app.getPath('userData'),
  'session.bin');
const sessionStore = {
  get() {
    try {
      const raw = fs.readFileSync(sessionFile());
      const text = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(raw) : raw.toString('utf8');
      return JSON.parse(text);
    } catch (e) { return null; }
  },
  set(s) {
    try {
      if (!s) { fs.rmSync(sessionFile(), { force: true }); return; }
      const text = JSON.stringify(s);
      const data = safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(text) : Buffer.from(text);
      fs.writeFileSync(sessionFile(), data, { mode: 0o600 });
    } catch (e) {}
  },
};

let win = null;
const firebase = new Firebase(loadConfig(), sessionStore);
const netFetch = (...a) => session.defaultSession.fetch(...a);
const ytm = new Ytm(netFetch);

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/* Abrir fora do app: so https de verdade (URL parseada, sem
   credencial embutida). Vale pros 3 caminhos: window-open,
   URL do broker do Google e IPC open-external. */
function openExternalHttps(raw) {
  const u = parseHttpUrl(raw, { httpsOnly: true,
    allowPrivate: true });
  if (!u) return false;
  shell.openExternal(u.href);
  return true;
}

/* IPC so da janela principal no index.html local. */
function isMainSender(e) {
  if (!win || win.isDestroyed() || !e
      || e.sender !== win.webContents) return false;
  const frame = e.senderFrame;
  if (!frame || !frame.url) return true;
  try {
    const u = new URL(frame.url);
    return u.protocol === 'file:'
      && decodeURIComponent(u.pathname)
        .endsWith('/index.html');
  } catch (err) { return false; }
}
const strArg = (v, max) => typeof v === 'string'
  && v.length <= (max || 4096) ? v : null;
function jsonSize(v) {
  try { return JSON.stringify(v).length; } catch (e) { return -1; }
}

/* ---------- downloads offline ---------- */
const downloadsDir = () => {
  const d = path.join(app.getPath('userData'), 'downloads');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const safeName = s => String(s || 'arquivo')
  .replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'arquivo';
async function downloadOne(url, dest, minBytes, onProgress, opts) {
  const o = opts || {};
  const parsed = parseHttpUrl(url, { httpsOnly: !!o.httpsOnly,
    hosts: o.hosts || null });
  if (!parsed) throw new Error('endereco nao permitido');
  const maxBytes = o.maxBytes || 16 * 1024 * 1024 * 1024;
  const c = new AbortController();
  const r = await netFetch(parsed.href, {
    signal: c.signal, redirect: 'follow',
    headers: { 'User-Agent': UA, Accept: '*/*' },
  });
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const type = r.headers.get('content-type') || '';
  if (/text\/html|application\/json/.test(type))
    throw new Error('nao e arquivo');
  const total = Number(r.headers.get('content-length')) || 0;
  if (total > 0 && total < minBytes) throw new Error('pequeno demais');
  if (total > maxBytes) throw new Error('grande demais');
  if (o.expectedSize > 0 && total > 0
      && total !== o.expectedSize)
    throw new Error('tamanho nao confere');
  const part = dest + '.part';
  const out = fs.createWriteStream(part);
  let outError = null;
  out.on('error', e => { outError = e; });
  const reader = r.body.getReader();
  const hash = o.expectedDigest
    ? crypto.createHash('sha256') : null;
  let done = 0, lastPct = -1, head = Buffer.alloc(0);
  try {
    for (;;) {
      if (outError) throw outError;
      let stallTimer = 0;
      const chunk = await Promise.race([
        reader.read(),
        new Promise((_res, rej) => { stallTimer = setTimeout(
          () => rej(new Error('download travou')), 60000); }),
      ]).finally(() => clearTimeout(stallTimer));
      const { done: end, value } = chunk;
      if (end) break;
      const buf = Buffer.from(value);
      if (head.length < 16) head = Buffer.concat([head, buf]).subarray(0, 16);
      done += buf.length;
      if (done > maxBytes) throw new Error('grande demais');
      if (hash) hash.update(buf);
      if (!out.write(buf))
        await new Promise(res => out.once('drain', res));
      const pct = total ? Math.floor(done / total * 100) : 0;
      if (pct !== lastPct) { lastPct = pct; onProgress(pct, done, total); }
    }
  } catch (e) {
    c.abort();
    out.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  out.end();
  await new Promise((res, rej) => {
    if (outError) { rej(outError); return; }
    out.on('finish', res);
    out.on('error', rej);
  });
  if (head.toString('utf8').startsWith('#EXTM3U')
      || done < minBytes
      || (o.expectedSize > 0 && done !== o.expectedSize)
      || (hash && hash.digest('hex')
        !== String(o.expectedDigest).toLowerCase())) {
    fs.rmSync(part, { force: true });
    throw new Error('arquivo invalido');
  }
  fs.renameSync(part, dest);
  return done;
}
const activeDownloads = new Map();
async function startDownload(job) {
  /* job: {id, title, kind:'music'|'movie', urls:[{url,ua}]} */
  if (!job || typeof job !== 'object'
      || !strArg(String(job.id || ''), 300)
      || (job.kind !== 'music' && job.kind !== 'movie')
      || !Array.isArray(job.urls))
    return { ok: false, error: 'pedido invalido' };
  job = { id: String(job.id).slice(0, 300),
    title: String(job.title || '').slice(0, 300),
    kind: job.kind,
    urls: job.urls.slice(0, 12)
      .filter(cand => cand && strArg(cand.url, 8192)
        && parseHttpUrl(cand.url)) };
  if (!job.urls.length)
    return { ok: false, error: 'nenhuma fonte valida' };
  if (activeDownloads.has(job.id)) return { ok: false, busy: true };
  activeDownloads.set(job.id, true);
  const ext = job.kind === 'music' ? '.m4a' : '.mp4';
  const file = safeName(job.kind + '-' + job.id + '-' + job.title) + ext;
  const dest = path.join(downloadsDir(), file);
  const minBytes = job.kind === 'music' ? 100000 : 1000000;
  let lastErr = null;
  try {
    for (const cand of job.urls || []) {
      try {
        send('download-progress',
          { id: job.id, title: job.title, pct: 0 });
        const size = await downloadOne(cand.url, dest, minBytes,
          (pct, done, total) => send('download-progress',
            { id: job.id, title: job.title, pct, done, total }),
          { maxBytes: job.kind === 'music'
              ? 200 * 1024 * 1024
              : 16 * 1024 * 1024 * 1024 });
        send('download-done', { id: job.id, title: job.title, ok: true });
        if (Notification.isSupported())
          new Notification({ title: 'Baixado',
            body: job.title }).show();
        return { ok: true, file, size,
          url: 'file://' + dest.replace(/\\/g, '/') };
      } catch (e) { lastErr = e; }
    }
    send('download-done', { id: job.id, title: job.title, ok: false });
    if (Notification.isSupported())
      new Notification({ title: 'Download não concluído',
        body: job.title }).show();
    return { ok: false, error: String(lastErr && lastErr.message || '') };
  } finally { activeDownloads.delete(job.id); }
}


/* ---------- atualizacao do PC ----------
   Botao visivel em Ajustes > Atualizacao. Consulta a release
   publica mais recente, escolhe o instalador certo do sistema
   (Windows Setup, Arch .pkg.tar.zst no CachyOS/Arch, AppImage
   nos outros Linux), baixa com progresso, confere tamanho e
   sha256 da API do GitHub e so abre o instalador depois de
   confirmacao nativa. O manifesto lil-hub-pc-update.json diz
   a versao do PC: sem ele nao da pra provar que e mais nova
   que a instalada, entao nao oferece (anti-downgrade e
   anti-reinstalar a mesma versao a cada release do Android).
   A tag conhecida antiga (v2.37.29/PC 2.0.19) saiu: defasada,
   ela fazia qualquer release parecer atualizacao do PC. */
const UPDATE_REPO = 'robyy2k/lil-hub';
function isArchLinux() {
  if (process.platform !== 'linux') return false;
  try {
    const osr = fs.readFileSync('/etc/os-release', 'utf8');
    return /^(ID|ID_LIKE)=.*(arch|cachyos|manjaro|endeavouros)/mi
      .test(osr);
  } catch (e) { return false; }
}
const INSTALLER_RE =
  /\.(exe|zip|pkg\.tar\.zst|AppImage|deb|tar\.gz)$/i;
function validAsset(a) {
  if (!a || typeof a.name !== 'string'
      || a.name !== path.basename(a.name)
      || !INSTALLER_RE.test(a.name)) return null;
  const u = parseHttpUrl(a.browser_download_url,
    { httpsOnly: true, hosts: GITHUB_HOSTS });
  if (!u) return null;
  const digest = /^sha256:([0-9a-f]{64})$/i
    .exec(String(a.digest || ''));
  return { name: a.name, url: u.href,
    size: Number(a.size) || 0,
    digest: digest ? digest[1].toLowerCase() : '' };
}
function pickInstaller(assets) {
  const list = (assets || []).map(validAsset).filter(Boolean);
  const by = re => list.find(a => re.test(a.name));
  if (process.platform === 'win32')
    return by(/Setup\.exe$/i) || by(/Windows.*\.zip$/i);
  if (isArchLinux())
    return by(/\.pkg\.tar\.zst$/i) || by(/\.AppImage$/i)
      || by(/Linux.*\.tar\.gz$/i);
  return by(/\.AppImage$/i) || by(/\.deb$/i)
    || by(/Linux.*\.tar\.gz$/i);
}
let updateCache = null;
async function checkUpdate() {
  const current = app.getVersion();
  try {
    const r = await netFetch('https://api.github.com/repos/'
      + UPDATE_REPO + '/releases/latest', {
      headers: { 'User-Agent': UA,
        Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rel = await r.json();
    const asset = pickInstaller(rel.assets);
    let pcVersion = '';
    const manifest = (rel.assets || []).find(a =>
      a.name === 'lil-hub-pc-update.json');
    const manifestUrl = manifest && parseHttpUrl(
      manifest.browser_download_url,
      { httpsOnly: true, hosts: GITHUB_HOSTS });
    if (manifestUrl) {
      try {
        const mr = await netFetch(manifestUrl.href,
          { headers: { 'User-Agent': UA } });
        if (mr.ok) {
          const text = await mr.text();
          if (text.length <= 65536)
            pcVersion = String(
              JSON.parse(text).pcVersion || '');
        }
      } catch (e) {}
    }
    const newer = isNewerPc(pcVersion, current);
    updateCache = { tag: rel.tag_name, pcVersion,
      newer: !!(newer && asset), asset: asset || null };
    return { ok: true, current, tag: rel.tag_name, pcVersion,
      newer: updateCache.newer,
      unknown: !pcVersion,
      installer: asset ? asset.name : '',
      arch: isArchLinux() };
  } catch (e) {
    return { ok: false, current,
      error: 'Não consegui verificar agora. Confira a internet.' };
  }
}
let updateDownloading = false;
async function downloadUpdate() {
  if (updateDownloading) return { ok: false, busy: true };
  /* Reconfere na hora de baixar: cache velho nao baixa
     versao que ja nao e mais nova que a instalada. */
  const c = await checkUpdate();
  if (!c.ok) return { ok: false, error: c.error };
  if (!c.newer || !updateCache.asset)
    return { ok: false,
      error: 'Você já está na versão mais nova do PC.' };
  updateDownloading = true;
  try {
    const asset = updateCache.asset;
    const dir = app.getPath('downloads');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(asset.name));
    send('update-progress', { pct: 0 });
    await downloadOne(asset.url, dest, 1000000,
      pct => send('update-progress', { pct }),
      { httpsOnly: true, hosts: GITHUB_HOSTS,
        maxBytes: 1024 * 1024 * 1024,
        expectedSize: asset.size,
        expectedDigest: asset.digest });
    send('update-progress', { pct: 100 });
    const choice = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Abrir instalador', 'Agora não'],
      defaultId: 1, cancelId: 1,
      title: 'Atualização do Lil Hub',
      message: 'Abrir o instalador da versão '
        + updateCache.pcVersion + '?',
      detail: asset.name + ' foi baixado e conferido'
        + (asset.digest ? ' (tamanho e sha256).' : ' (tamanho).')
        + ' Ele fica em ' + dest,
    });
    if (choice.response !== 0)
      return { ok: true, file: dest, opened: false,
        cancelled: true, arch: isArchLinux() };
    const err = await shell.openPath(dest);
    return { ok: true, file: dest, opened: !err,
      arch: isArchLinux() };
  } catch (e) {
    return { ok: false,
      error: 'Download não concluído ou não conferiu. '
        + 'Tenta de novo.' };
  } finally { updateDownloading = false; }
}

function registerIpc() {
  /* Todo canal confere o remetente (janela principal no
     index.html local) e o tamanho/tipo dos argumentos. */
  const handle = (channel, fn) => ipcMain.handle(channel,
    (e, ...args) => {
      if (!isMainSender(e)) throw new Error('remetente invalido');
      return fn(...args);
    });
  handle('account-state', () => firebase.state());
  handle('account-login', async (email, pass, register) => {
    if (!strArg(email, 320) || !strArg(pass, 1024))
      return { ok: false, error: 'Preencha e-mail e senha.' };
    try { return { ok: true, state: await firebase.emailAuth(email, pass, !!register) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('account-reset', async email => {
    if (!strArg(email, 320))
      return { ok: false, error: 'Escreva seu e-mail primeiro.' };
    try { await firebase.resetPassword(email); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('account-google', async () => {
    try {
      const state = await firebase.googleAuth(code => {
        /* So o codigo vai pra tela; a URL do broker so abre
           se for https de verdade. */
        send('google-code', { userCode: String(
          (code && code.userCode) || '').slice(0, 64) });
        /* Navegador do sistema direto na aprovacao do Google,
           com a conta ja logada la (seletor de contas dele).
           Broker comprometido nao manda pra pagina falsa: so
           google.com/device em https abre. */
        let dest = 'https://www.google.com/device';
        try {
          const u = new URL(String((code && code.url) || ''));
          if (u.protocol === 'https:'
              && (u.hostname === 'google.com'
                || u.hostname === 'www.google.com')
              && u.pathname.startsWith('/device')) dest = u.href;
        } catch (e) {}
        openExternalHttps(dest);
      });
      return { ok: true, state };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  handle('account-google-cancel', () => {
    firebase.googleCancel = true; return true;
  });
  handle('account-logout', () => {
    firebase.logout(); return firebase.state();
  });
  handle('sync-download', async () => {
    try { return { ok: true, remote: await firebase.download() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('sync-upload', async data => {
    const size = jsonSize(data);
    if (!data || typeof data !== 'object' || Array.isArray(data)
        || size < 0 || size > 24 * 1024 * 1024)
      return { ok: false, error: 'dados grandes demais' };
    try { return { ok: true, updatedAt: await firebase.upload(data) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handle('music-now-get', async () => {
    try { return await firebase.musicNowGet(); }
    catch (e) { return null; }
  });
  handle('music-now-put', async (now, queue) => {
    if (jsonSize(now) < 0 || jsonSize(now) > 256 * 1024
        || jsonSize(queue) < 0 || jsonSize(queue) > 1024 * 1024)
      return false;
    try { return await firebase.musicNowPut(now, queue); }
    catch (e) { return false; }
  });
  const ytmArg = (v, max) => strArg(v, max || 500) || '';
  const ytmCount = n => Math.max(1,
    Math.min(100, Number(n) || 20));
  handle('ytm-search', (q, n) =>
    ytm.searchSongs(ytmArg(q), ytmCount(n)));
  handle('ytm-albums', (q, n) =>
    ytm.searchAlbums(ytmArg(q), ytmCount(n)));
  handle('ytm-suggest', q => ytm.suggestions(ytmArg(q, 200)));
  handle('ytm-radio', (id, artist) =>
    ytm.radio(ytmArg(id, 200), ytmArg(artist)));
  handle('ytm-artist', id => ytm.artistPage(ytmArg(id, 200)));
  handle('ytm-collection', id =>
    ytm.collectionPage(ytmArg(id, 200)));
  handle('ytm-discography', (id, params) =>
    ytm.discography(ytmArg(id, 200), ytmArg(params, 4096)));
  handle('ytm-resolve', id => ytm.resolve(ytmArg(id, 200)));
  handle('download-start', job =>
    jsonSize(job) > 256 * 1024
      ? { ok: false, error: 'pedido grande demais' }
      : startDownload(job));
  handle('download-delete', file => {
    try {
      const name = path.basename(strArg(file, 500) || '');
      if (!name) return false;
      const dest = path.join(downloadsDir(), name);
      fs.rmSync(dest, { force: true });
      return true;
    } catch (e) { return false; }
  });
  handle('download-clear', () => {
    try {
      fs.rmSync(downloadsDir(), { recursive: true, force: true });
      return true;
    } catch (e) { return false; }
  });
  handle('open-external', url =>
    openExternalHttps(strArg(url, 4096) || ''));
  handle('app-version', () => app.getVersion());
  handle('update-check', () => checkUpdate());
  handle('update-download', () => downloadUpdate());
}

/* Proxy de midia da musica/clipe: mesma origem pro WebAudio
   (equalizador/crossfade) e Range funcionando. */
function registerMediaProxy() {
  protocol.handle('lhmedia', async req => {
    try {
      const u = new URL(req.url);
      /* So http/https publico: nada de file:, loopback ou
         rede privada literal pelo proxy de midia. */
      const target = parseHttpUrl(u.searchParams.get('u') || '');
      if (!target) return new Response('bad', { status: 400 });
      const ua = String(u.searchParams.get('ua') || '')
        .replace(/[\r\n]/g, '').slice(0, 300);
      const headers = { 'User-Agent': ua || UA };
      const range = req.headers.get('range');
      if (range) headers.Range = range;
      /* Abort do cliente (troca de faixa/fonte) propaga pra
         rede; timeout de 20s so ate a resposta comecar. */
      const ctl = new AbortController();
      const onAbort = () => ctl.abort();
      if (req.signal) {
        if (req.signal.aborted) ctl.abort();
        else req.signal.addEventListener('abort', onAbort,
          { once: true });
      }
      const to = setTimeout(() => ctl.abort(), 20000);
      let r;
      try {
        r = await netFetch(target.href, { headers, redirect: 'follow',
          signal: ctl.signal });
      } finally { clearTimeout(to); }
      const out = new Headers();
      ['content-type', 'content-length', 'content-range',
       'accept-ranges'].forEach(h => {
        const v = r.headers.get(h);
        if (v) out.set(h, v);
      });
      if (!out.has('cache-control'))
        out.set('Cache-Control', 'private, max-age=3600');
      out.set('Access-Control-Allow-Origin', '*');
      return new Response(r.body, { status: r.status, headers: out });
    } catch (e) {
      return new Response('erro', { status: 502 });
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 620,
    backgroundColor: '#0b0b10', title: 'Lil Hub',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      /* Fontes de video/HLS de varios dominios, nem todas com
         CORS; igual a v1. Conta/sessao ficam no processo
         principal, fora da pagina. Ao redor: sandbox ligado
         (preload so usa contextBridge/ipcRenderer), CSP no
         index.html, navegacao presa no index.html local e
         permissoes negadas por padrao. */
      webSecurity: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  /* Permissao so o minimo que a interface usa (tela cheia do
     player e copiar texto); camera/mic/localizacao/etc: nao. */
  const ALLOWED_PERMISSIONS = new Set(['fullscreen',
    'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler(
    (wc, permission, cb) => cb(
      wc === win.webContents
        && ALLOWED_PERMISSIONS.has(permission)));
  session.defaultSession.setPermissionCheckHandler(
    (wc, permission) => !!wc && wc === win.webContents
      && ALLOWED_PERMISSIONS.has(permission));
  win.loadFile(path.join(__dirname, 'index.html'));
  const indexPath = path.join(__dirname, 'index.html');
  const isIndex = raw => {
    try {
      const u = new URL(raw);
      return u.protocol === 'file:'
        && path.resolve(decodeURIComponent(u.pathname))
          === path.resolve(indexPath);
    } catch (e) { return false; }
  };
  win.webContents.on('will-navigate', (e, url) => {
    if (!isIndex(url)) e.preventDefault();
  });
  win.webContents.on('will-redirect', (e, url) => {
    if (!isIndex(url)) e.preventDefault();
  });
  win.webContents.on('will-attach-webview', e =>
    e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalHttps(url);
    return { action: 'deny' };
  });
  /* Smoke (captura/JS por variavel de ambiente) so fora do
     pacote: no app instalado essas variaveis nao fazem nada. */
  if (process.env.LILHUB_SMOKE && !app.isPackaged) {
    win.webContents.on('console-message', (_e, level, message) => {
      console.log('[renderer]', level, message);
    });
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        try {
          if (process.env.LILHUB_SMOKE_JS)
            console.log('[smoke-js]', await win.webContents
              .executeJavaScript(process.env.LILHUB_SMOKE_JS));
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.LILHUB_SMOKE, img.toPNG());
          console.log('[smoke] captura salva');
        } catch (e) { console.log('[smoke] erro', e.message); }
        app.quit();
      }, Number(process.env.LILHUB_SMOKE_MS || 6000));
    });
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    registerMediaProxy();
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
