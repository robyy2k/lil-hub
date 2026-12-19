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

/* ---------- downloads offline ---------- */
const downloadsDir = () => {
  const d = path.join(app.getPath('userData'), 'downloads');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const safeName = s => String(s || 'arquivo')
  .replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'arquivo';
async function downloadOne(url, dest, minBytes, onProgress) {
  const c = new AbortController();
  const r = await netFetch(url, {
    signal: c.signal, redirect: 'follow',
    headers: { 'User-Agent': UA, Accept: '*/*' },
  });
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
  const type = r.headers.get('content-type') || '';
  if (/text\/html|application\/json/.test(type))
    throw new Error('nao e arquivo');
  const total = Number(r.headers.get('content-length')) || 0;
  if (total > 0 && total < minBytes) throw new Error('pequeno demais');
  const part = dest + '.part';
  const out = fs.createWriteStream(part);
  let outError = null;
  out.on('error', e => { outError = e; });
  const reader = r.body.getReader();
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
      || done < minBytes) {
    fs.rmSync(part, { force: true });
    throw new Error('arquivo invalido');
  }
  fs.renameSync(part, dest);
  return done;
}
const activeDownloads = new Map();
async function startDownload(job) {
  /* job: {id, title, kind:'music'|'movie', urls:[{url,ua}]} */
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
            { id: job.id, title: job.title, pct, done, total }));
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
   nos outros Linux), baixa em segundo plano com progresso e
   abre o instalador. Manifesto lil-hub-pc-update.json na
   release diz a versao do PC; sem ele, compara a tag com a
   release conhecida desta versao. */
const UPDATE_REPO = 'robyy2k/lil-hub';
const KNOWN_RELEASE_TAG = 'v2.37.29'; // PC 2.0.19
function isArchLinux() {
  if (process.platform !== 'linux') return false;
  try {
    const osr = fs.readFileSync('/etc/os-release', 'utf8');
    return /^(ID|ID_LIKE)=.*(arch|cachyos|manjaro|endeavouros)/mi
      .test(osr);
  } catch (e) { return false; }
}
function pickInstaller(assets) {
  const by = re => (assets || []).find(a => re.test(a.name || ''));
  if (process.platform === 'win32')
    return by(/Setup\.exe$/i) || by(/Windows.*\.zip$/i);
  if (isArchLinux())
    return by(/\.pkg\.tar\.zst$/i) || by(/\.AppImage$/i);
  return by(/\.AppImage$/i) || by(/\.deb$/i);
}
const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0))
      return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
};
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
    if (manifest) {
      try {
        const m = await (await netFetch(
          manifest.browser_download_url,
          { headers: { 'User-Agent': UA } })).json();
        pcVersion = String(m.pcVersion || '');
      } catch (e) {}
    }
    const newer = pcVersion
      ? cmpVer(pcVersion, current) > 0
      : rel.tag_name !== KNOWN_RELEASE_TAG;
    updateCache = { tag: rel.tag_name, pcVersion,
      asset: asset ? { name: asset.name,
        url: asset.browser_download_url,
        size: asset.size } : null };
    return { ok: true, current, tag: rel.tag_name, pcVersion,
      newer: !!(newer && asset),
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
  if (!updateCache || !updateCache.asset) {
    const c = await checkUpdate();
    if (!c.ok || !updateCache || !updateCache.asset)
      return { ok: false, error: c.error
        || 'Nenhum instalador encontrado pra este sistema.' };
  }
  updateDownloading = true;
  try {
    const dir = app.getPath('downloads');
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir,
      path.basename(updateCache.asset.name));
    send('update-progress', { pct: 0 });
    await downloadOne(updateCache.asset.url, dest, 1000000,
      pct => send('update-progress', { pct }));
    send('update-progress', { pct: 100 });
    const err = await shell.openPath(dest);
    return { ok: true, file: dest, opened: !err,
      arch: isArchLinux() };
  } catch (e) {
    return { ok: false,
      error: 'Download não concluído. Tenta de novo.' };
  } finally { updateDownloading = false; }
}

function registerIpc() {
  ipcMain.handle('account-state', () => firebase.state());
  ipcMain.handle('account-login', async (_e, email, pass, register) => {
    try { return { ok: true, state: await firebase.emailAuth(email, pass, register) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('account-reset', async (_e, email) => {
    try { await firebase.resetPassword(email); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('account-google', async () => {
    try {
      const state = await firebase.googleAuth(code => {
        send('google-code', code);
        shell.openExternal(code.url);
      });
      return { ok: true, state };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('account-google-cancel', () => {
    firebase.googleCancel = true; return true;
  });
  ipcMain.handle('account-logout', () => {
    firebase.logout(); return firebase.state();
  });
  ipcMain.handle('sync-download', async () => {
    try { return { ok: true, remote: await firebase.download() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('sync-upload', async (_e, data) => {
    try { return { ok: true, updatedAt: await firebase.upload(data) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('music-now-get', async () => {
    try { return await firebase.musicNowGet(); }
    catch (e) { return null; }
  });
  ipcMain.handle('music-now-put', async (_e, now, queue) => {
    try { return await firebase.musicNowPut(now, queue); }
    catch (e) { return false; }
  });
  ipcMain.handle('ytm-search', (_e, q, n) => ytm.searchSongs(q, n));
  ipcMain.handle('ytm-albums', (_e, q, n) => ytm.searchAlbums(q, n));
  ipcMain.handle('ytm-suggest', (_e, q) => ytm.suggestions(q));
  ipcMain.handle('ytm-radio', (_e, id, artist) => ytm.radio(id, artist));
  ipcMain.handle('ytm-artist', (_e, id) => ytm.artistPage(id));
  ipcMain.handle('ytm-collection', (_e, id) =>
    ytm.collectionPage(id));
  ipcMain.handle('ytm-discography', (_e, id, params) =>
    ytm.discography(id, params));
  ipcMain.handle('ytm-resolve', (_e, id) => ytm.resolve(id));
  ipcMain.handle('download-start', (_e, job) => startDownload(job));
  ipcMain.handle('download-delete', (_e, file) => {
    try {
      const dest = path.join(downloadsDir(), path.basename(file || ''));
      fs.rmSync(dest, { force: true });
      return true;
    } catch (e) { return false; }
  });
  ipcMain.handle('download-clear', () => {
    try {
      fs.rmSync(downloadsDir(), { recursive: true, force: true });
      return true;
    } catch (e) { return false; }
  });
  ipcMain.handle('open-external', (_e, url) => {
    if (/^https:\/\//.test(url || '')) shell.openExternal(url);
    return true;
  });
  ipcMain.handle('app-version', () => app.getVersion());
  ipcMain.handle('update-check', () => checkUpdate());
  ipcMain.handle('update-download', () => downloadUpdate());
}

/* Proxy de midia da musica/clipe: mesma origem pro WebAudio
   (equalizador/crossfade) e Range funcionando. */
function registerMediaProxy() {
  protocol.handle('lhmedia', async req => {
    try {
      const u = new URL(req.url);
      const target = u.searchParams.get('u') || '';
      if (!/^https:\/\//.test(target))
        return new Response('bad', { status: 400 });
      const headers = { 'User-Agent': u.searchParams.get('ua') || UA };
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
        r = await netFetch(target, { headers, redirect: 'follow',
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
         principal, fora da pagina. */
      webSecurity: false,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.LILHUB_SMOKE) {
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
