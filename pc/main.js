'use strict';
/* Droppi PC (Windows/Linux) - processo principal Electron.
   Conta/sync (Firebase), YouTube Music, downloads offline e
   proxy de midia vivem aqui; a interface (app.js) so conversa
   pela ponte do preload.js. Configuracao do projeto fica em
   firebase-config.json ao lado do app (fora do Git, igual ao
   assets/firebase-config.json do Android); sessao cifrada com
   safeStorage do sistema ou arquivo protegido no userData
   (session-store.js), nunca em texto puro no disco. Fechar
   o app nao desloga. */
const { app, BrowserWindow, Menu, shell, ipcMain, protocol,
  safeStorage, Notification, dialog, session, screen } =
  require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const dgram = require('dgram');
const http = require('http');
const { execFile } = require('child_process');
const { parseHttpUrl, isPrivateHost, GITHUB_HOSTS,
  cmpVer, isNewerPc } = require('./security');
const { Firebase } = require('./firebase');
const { createSessionStore } = require('./session-store');
const { createKeyStore, WRITE_V3: E2E_WRITE_V3 } =
  require('./e2e');
const { MprisService } = require('./mpris');
const { Ytm, UA } = require('./ytm');
const LilFeatures = require('./features');
const DebugRemote = require('./debug-remote');
/* Rebrand Droppi sem perder sessao/dados: a pasta de dados
   continua a antiga (era o productName anterior). */
try {
  /* Linux: pasta antiga era o name do package (lil-hub-pc);
     Windows: era o productName (Lil Hub). */
  app.setPath('userData', path.join(app.getPath('appData'),
    process.platform === 'linux' ? 'lil-hub-pc' : 'Lil Hub'));
} catch (e) {}

/* Linux: quem publica MPRIS e o servico proprio (mpris.js,
   estado local E seguidor); o MediaSession do Chromium
   publicaria um segundo player sem metadados no seguidor. */
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-features',
    'HardwareMediaKeyHandling,MediaSessionService');
}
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

/* ---------- sessao persistente ----------
   safeStorage real quando existe; sem chaveiro no Linux,
   arquivo AES-GCM 0600 no userData (nada de refresh token
   em texto puro). Legado em claro e apagado/recusado.
   Ver session-store.js. */
const sessionStore = createSessionStore({
  file: () => path.join(app.getPath('userData'),
    'session.bin'),
  safeStorage,
});

let win = null;
/* Etapa 3B E2E: DEK da conta so aqui (memoria + cofre do
   sistema); sem cofre, nada sensivel no disco. A interface
   so recebe status/codigo de recuperacao uma vez/payload
   embrulhado. Embrulhos sobem/baixam por
   users/{uid}/security/e2e_keys; subir e gravar v3 so com
   WRITE_V3 ligado (padrao desligado, e2e.js). */
const e2eKeys = createKeyStore({
  dir: () => app.getPath('userData'),
  safeStorage,
});
const firebase = new Firebase(loadConfig(), sessionStore, null, {
  dekFor: uid => e2eKeys.dekFor(uid),
});
function e2eUid() {
  const st = firebase.state();
  const uid = st.logged ? st.uid : '';
  e2eKeys.setActiveUid(uid);
  return uid;
}
function e2eCall(fn) {
  const uid = e2eUid();
  if (!uid) return { ok: false, code: 'e2e-key-missing',
    error: 'Entre na sua conta pra mexer na segurança '
      + 'da nuvem.' };
  try { return Object.assign({ ok: true }, fn(uid)); }
  catch (e) {
    return { ok: false, code: (e && e.code) || '',
      error: (e && e.message)
        || 'Não consegui concluir agora. Nada foi alterado.' };
  }
}
async function e2eCallAsync(fn) {
  const uid = e2eUid();
  if (!uid) return { ok: false, code: 'e2e-key-missing',
    error: 'Entre na sua conta pra mexer na segurança '
      + 'da nuvem.' };
  try { return Object.assign({ ok: true }, await fn(uid)); }
  catch (e) {
    return { ok: false, code: (e && e.code) || '',
      error: (e && e.message)
        || 'Não consegui concluir agora. Nada foi alterado.' };
  }
}
/* Subir embrulhos (so com a escrita v3 ligada): exporta
   validado, envia, marca sincronizado. Falha nao desfaz a
   acao local que chamou; vira aviso de pendencia. */
async function e2eUploadKeys(uid) {
  if (!E2E_WRITE_V3)
    return { keysSynced: false, code: 'e2e-write-disabled' };
  const doc = e2eKeys.exportKeysDoc(uid);
  if (!doc) return { keysSynced: false, code: 'e2e-keys-none' };
  await firebase.e2eKeysPut(doc, uid);
  e2eKeys.markKeysSynced(uid, doc);
  return { keysSynced: true };
}
async function e2eMaybeUploadKeys(result, uid) {
  try {
    return Object.assign({}, result,
      await e2eUploadKeys(uid));
  } catch (e) {
    return Object.assign({}, result, { keysSynced: false,
      keysError: (e && e.message) || '' });
  }
}
const netFetch = (...a) => session.defaultSession.fetch(...a);
const ytm = new Ytm(netFetch);

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/* Abrir fora do app: so https de verdade (URL parseada, sem
   credencial embutida). Vale pros 3 caminhos: window-open,
   URL do broker do Google e IPC open-external. */
async function openExternalHttps(raw) {
  const u = parseHttpUrl(raw, { httpsOnly: true,
    allowPrivate: true });
  if (!u) return false;
  try { await shell.openExternal(u.href); return true; }
  catch (e) { return false; }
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
/* Downloads num diretorio por identidade (hash do escopo
   uid/guest/anon): convidado e outra conta nao veem nem
   apagam os arquivos da conta anterior. Arquivo legado
   (sem escopo) fica na raiz e so sai no clear da conta. */
const downloadsBase = () => {
  const d = path.join(app.getPath('userData'), 'downloads');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const downloadsDir = scope => {
  const base = downloadsBase();
  const clean = typeof scope === 'string'
    ? scope.slice(0, 200) : '';
  if (!clean) return base;
  const sub = crypto.createHash('sha256').update(clean)
    .digest('hex').slice(0, 24);
  const d = path.join(base, sub);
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
  const part = dest + '.part';
  /* Pausa/retomada: .part fica no disco e a retomada pede
     Range; so anexa se o servidor aceitar (206), 200
     recomeca o arquivo do zero. Sem fingir progresso. */
  let have = 0;
  if (o.resume) {
    try { have = fs.statSync(part).size; } catch (e) {}
  }
  const c = new AbortController();
  const onExternalAbort = () => c.abort();
  if (o.signal) {
    if (o.signal.aborted) c.abort();
    else o.signal.addEventListener('abort',
      onExternalAbort, { once: true });
  }
  /* Headers pedidos pelo addon (Referer/Origin/UA) so
     aqui, revalidados no main: fonte que exige referrer
     baixa; Cookie/Authorization nunca entram. */
  const extra = LilFeatures.cleanStreamHeaders(o.headers);
  const headers = { 'User-Agent': UA, Accept: '*/*',
    ...(extra || {}) };
  if (have > 0) headers.Range = 'bytes=' + have + '-';
  let r;
  try {
    r = await netFetch(parsed.href, {
      signal: c.signal, redirect: 'follow', headers });
  } catch (e) {
    if (o.signal) o.signal.removeEventListener('abort',
      onExternalAbort);
    throw e;
  }
  if (have > 0 && r.status === 416 && have >= minBytes) {
    /* Parte ja tem o arquivo inteiro. */
    if (o.signal) o.signal.removeEventListener('abort',
      onExternalAbort);
    fs.renameSync(part, dest);
    return have;
  }
  if (!r.ok || !r.body) {
    if (o.signal) o.signal.removeEventListener('abort',
      onExternalAbort);
    throw new Error('HTTP ' + r.status);
  }
  const append = have > 0 && r.status === 206;
  if (!append) have = 0;
  const type = r.headers.get('content-type') || '';
  const bail = msg => {
    if (o.signal) o.signal.removeEventListener('abort',
      onExternalAbort);
    throw new Error(msg);
  };
  if (/text\/html|application\/json/.test(type))
    bail('nao e arquivo');
  const rangeTotal = Number(String(
    r.headers.get('content-range') || '')
    .split('/')[1]) || 0;
  const total = rangeTotal
    || ((Number(r.headers.get('content-length')) || 0)
      + have);
  if (total > 0 && total < minBytes) bail('pequeno demais');
  if (total > maxBytes) bail('grande demais');
  if (o.expectedSize > 0 && total > 0
      && total !== o.expectedSize)
    bail('tamanho nao confere');
  const out = fs.createWriteStream(part,
    append ? { flags: 'a' } : {});
  let outError = null;
  out.on('error', e => { outError = e; });
  const reader = r.body.getReader();
  const hash = o.expectedDigest && !append
    ? crypto.createHash('sha256') : null;
  let done = have, lastPct = -1, head = Buffer.alloc(0);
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
    /* Pausa/cancelamento com keepPart preserva o .part pra
       retomar; erro comum limpa como antes. */
    if (!o.keepPartOnAbort || !(o.signal && o.signal.aborted))
      fs.rmSync(part, { force: true });
    throw e;
  } finally {
    if (o.signal) o.signal.removeEventListener('abort',
      onExternalAbort);
  }
  out.end();
  await new Promise((res, rej) => {
    if (outError) { rej(outError); return; }
    out.on('finish', res);
    out.on('error', rej);
  });
  if ((!append && head.toString('utf8').startsWith('#EXTM3U'))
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
/* Job pausado fica SO na memoria do main (URLs de fonte
   nunca vao pro disco/prefs): fechar o app perde a sessao
   de retomada e a interface oferece baixar de novo. */
const pausedDownloads = new Map();
const downloadKey = (id, scope) =>
  String(scope || '') + '|' + String(id || '');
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
    scope: typeof job.scope === 'string'
      ? job.scope.slice(0, 200) : '',
    fromPause: !!job.fromPause,
    /* Download inteligente: silencioso de verdade, sem
       pill e sem notificacao do sistema. */
    silent: !!job.silent,
    candIndex: Math.max(0, Math.floor(Number(job.candIndex)
      || 0)),
    urls: job.urls.slice(0, 12)
      .filter(cand => cand && strArg(cand.url, 8192)
        && parseHttpUrl(cand.url))
      .map(cand => ({ url: cand.url,
        headers: LilFeatures.cleanStreamHeaders(
          cand.headers) })) };
  if (!job.urls.length)
    return { ok: false, error: 'nenhuma fonte valida' };
  const key = downloadKey(job.id, job.scope);
  if (activeDownloads.has(key)) return { ok: false, busy: true };
  pausedDownloads.delete(key);
  const ctl = new AbortController();
  const live = { job, controller: ctl, paused: false,
    cancelled: false };
  activeDownloads.set(key, live);
  const ext = job.kind === 'music' ? '.m4a' : '.mp4';
  const file = safeName(job.kind + '-' + job.id + '-' + job.title) + ext;
  const dest = path.join(downloadsDir(job.scope), file);
  const minBytes = job.kind === 'music' ? 100000 : 1000000;
  let lastErr = null;
  /* Download novo nao anexa em .part velho (pode ser de
     outra fonte/arquivo): so a retomada da pausa, na mesma
     candidata, reaproveita a parte. */
  if (!job.fromPause) fs.rmSync(dest + '.part',
    { force: true });
  try {
    const urls = job.urls || [];
    for (let ci = job.candIndex || 0; ci < urls.length; ci++) {
      const cand = urls[ci];
      try {
        /* Progresso vai sempre (indice/linha em Downloads);
           silencioso suprime pill, done e notificacao. */
        send('download-progress',
          { id: job.id, title: job.title, pct: 0 });
        const size = await downloadOne(cand.url, dest, minBytes,
          (pct, done, total) => send('download-progress',
            { id: job.id, title: job.title, pct, done, total }),
          { signal: ctl.signal, keepPartOnAbort: true,
            resume: true, headers: cand.headers,
            maxBytes: job.kind === 'music'
              ? 200 * 1024 * 1024
              : 16 * 1024 * 1024 * 1024 });
        if (!job.silent) send('download-done',
          { id: job.id, title: job.title, ok: true });
        if (!job.silent && Notification.isSupported())
          new Notification({ title: 'Baixado',
            body: job.title }).show();
        return { ok: true, file, size,
          url: 'file://' + dest.replace(/\\/g, '/') };
      } catch (e) {
        lastErr = e;
        if (live.paused || live.cancelled) {
          job.candIndex = ci;
          break;
        }
      }
    }
    if (live.paused && !live.cancelled) {
      pausedDownloads.set(key, job);
      if (!job.silent) send('download-done',
        { id: job.id, title: job.title, ok: false,
          paused: true });
      return { ok: false, paused: true };
    }
    if (live.cancelled) {
      fs.rmSync(dest + '.part', { force: true });
      return { ok: false, cancelled: true };
    }
    if (!job.silent) send('download-done',
      { id: job.id, title: job.title, ok: false });
    if (!job.silent && Notification.isSupported())
      new Notification({ title: 'Download não concluído',
        body: job.title }).show();
    return { ok: false, error: String(lastErr && lastErr.message || '') };
  } finally { activeDownloads.delete(key); }
}
function pauseDownload(id, scope) {
  const key = downloadKey(id, scope);
  if (pausedDownloads.has(key)) return { ok: true, paused: true };
  const live = activeDownloads.get(key);
  if (!live) return { ok: false, error: 'sem-sessao' };
  live.paused = true;
  live.controller.abort();
  return { ok: true, paused: true };
}
async function resumeDownload(id, scope) {
  const key = downloadKey(id, scope);
  const job = pausedDownloads.get(key);
  if (!job) return { ok: false, error: 'sem-sessao' };
  pausedDownloads.delete(key);
  job.fromPause = true;
  return startDownload(job);
}
function cancelDownload(id, scope) {
  const key = downloadKey(id, scope);
  const live = activeDownloads.get(key);
  if (live) {
    live.cancelled = true;
    live.controller.abort();
    return { ok: true };
  }
  const job = pausedDownloads.get(key);
  if (job) {
    pausedDownloads.delete(key);
    const ext = job.kind === 'music' ? '.m4a' : '.mp4';
    const file = safeName(job.kind + '-' + job.id + '-'
      + job.title) + ext;
    fs.rmSync(path.join(downloadsDir(job.scope),
      file + '.part'), { force: true });
    return { ok: true };
  }
  return { ok: false, error: 'sem-sessao' };
}


/* ---------- pré-cache silencioso de música ----------
   Atual + próximas em disco, um arquivo de cada vez, sem
   progresso, sem notificação e sem tocar nada: quem toca é
   o player, quando a faixa chega (ou o stream, se o cache
   falhar). Isolamento igual aos downloads, mais o perfil:
   precache/<hash da conta>/<hash do perfil>/. Teto por
   perfil com despejo do menos recente fora do conjunto
   protegido (atual + próximas). Índice sem título, sem
   URL de fonte e sem identidade legível. */
const precacheHash = value => crypto.createHash('sha256')
  .update(String(value || '')).digest('hex').slice(0, 24);
const precacheScopeDir = scope => path.join(
  app.getPath('userData'), 'precache',
  precacheHash(scope || 'anon'));
const precacheDir = (scope, profileId) => {
  const d = path.join(precacheScopeDir(scope),
    precacheHash(profileId || 'perfil1'));
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const precacheIdOk = id =>
  /^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''));
function precacheIndexRead(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(
      path.join(dir, 'index.json'), 'utf8'));
    const entries = {};
    Object.keys(raw && raw.entries || {}).forEach(id => {
      const e = raw.entries[id];
      if (precacheIdOk(id) && e
          && path.basename(String(e.file || '')) === e.file
          && Number(e.size) >= 100000)
        entries[id] = { file: e.file,
          size: Number(e.size), at: Number(e.at) || 0 };
    });
    return entries;
  } catch (e) { return {}; }
}
function precacheIndexWrite(dir, entries) {
  const tmp = path.join(dir, 'index.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, entries }));
  fs.renameSync(tmp, path.join(dir, 'index.json'));
}
function precacheLookup(id, scope, profileId, touch) {
  if (!precacheIdOk(id)) return null;
  const dir = precacheDir(scope, profileId);
  const entries = precacheIndexRead(dir);
  const entry = entries[id];
  if (!entry) return null;
  const dest = path.join(dir, entry.file);
  let size = 0;
  try { size = fs.statSync(dest).size; } catch (e) {}
  if (size < 100000) {
    delete entries[id];
    fs.rmSync(dest, { force: true });
    precacheIndexWrite(dir, entries);
    return null;
  }
  if (touch && Date.now() - entry.at > 3600000) {
    entry.at = Date.now();
    entry.size = size;
    precacheIndexWrite(dir, entries);
  }
  return { ok: true, id, size,
    url: 'file://' + dest.replace(/\\/g, '/') };
}
function precacheDrop(id, scope, profileId) {
  if (!precacheIdOk(id)) return false;
  try {
    const dir = precacheDir(scope, profileId);
    const entries = precacheIndexRead(dir);
    if (entries[id])
      fs.rmSync(path.join(dir, entries[id].file),
        { force: true });
    delete entries[id];
    precacheIndexWrite(dir, entries);
    return true;
  } catch (e) { return false; }
}
/* Download inteligente reaproveitando o pré-cache: a
   faixa já está em disco neste perfil/conta, então vira
   download automático por cópia local, sem rede de novo.
   Isolamento igual ao pré-cache (hash conta+perfil) e o
   destino é a pasta de downloads da mesma conta; sem
   notificação. Miss devolve ok:false e o app baixa. */
function downloadFromPrecache(job) {
  if (!job || typeof job !== 'object'
      || !precacheIdOk(job.id))
    return { ok: false, error: 'pedido invalido' };
  const id = String(job.id);
  const scope = typeof job.scope === 'string'
    ? job.scope.slice(0, 200) : '';
  const profileId = typeof job.profileId === 'string'
    ? job.profileId.slice(0, 200) : '';
  if (!scope || !profileId)
    return { ok: false, error: 'sem escopo' };
  if (activeDownloads.has(downloadKey(id, scope)))
    return { ok: false, busy: true };
  const hit = precacheLookup(id, scope, profileId, false);
  if (!hit) return { ok: false, error: 'sem pre-cache' };
  const srcDir = precacheDir(scope, profileId);
  const entries = precacheIndexRead(srcDir);
  const entry = entries[id];
  if (!entry) return { ok: false, error: 'sem pre-cache' };
  const src = path.join(srcDir, entry.file);
  const title = String(job.title || '').slice(0, 300);
  const file = safeName('music-' + id + '-' + title)
    + '.m4a';
  const dest = path.join(downloadsDir(scope), file);
  try {
    const size = fs.statSync(src).size;
    if (size < 100000)
      return { ok: false, error: 'pre-cache pequeno' };
    fs.copyFileSync(src, dest + '.part');
    if (fs.statSync(dest + '.part').size !== size)
      throw new Error('copia nao confere');
    fs.renameSync(dest + '.part', dest);
    return { ok: true, file, size, fromPrecache: true,
      url: 'file://' + dest.replace(/\\/g, '/') };
  } catch (e) {
    fs.rmSync(dest + '.part', { force: true });
    return { ok: false,
      error: String(e && e.message || '') };
  }
}
/* Disco livre leve (só statfs, sem varrer cache): o
   download inteligente consulta antes de baixar pra não
   apertar o disco. Sem dado, devolve null e não trava. */
function diskFree() {
  try {
    const st = fs.statfsSync(app.getPath('userData'));
    return { freeBytes: Number(st.bavail)
        * Number(st.bsize),
      totalBytes: Number(st.blocks) * Number(st.bsize) };
  } catch (e) { return null; }
}
const activePrecache = new Map();
async function precachePut(job) {
  if (!job || typeof job !== 'object'
      || !precacheIdOk(job.id) || !Array.isArray(job.urls))
    return { ok: false, error: 'pedido invalido' };
  const id = String(job.id);
  const scope = typeof job.scope === 'string'
    ? job.scope.slice(0, 200) : '';
  const profileId = typeof job.profileId === 'string'
    ? job.profileId.slice(0, 200) : '';
  if (!scope || !profileId)
    return { ok: false, error: 'sem escopo' };
  const keepIds = (Array.isArray(job.keepIds)
    ? job.keepIds : []).filter(precacheIdOk).slice(0, 8);
  if (!keepIds.includes(id)) keepIds.push(id);
  const urls = job.urls.slice(0, 6)
    .filter(cand => cand && strArg(cand.url, 8192)
      && parseHttpUrl(cand.url)
      && !String(cand.url).startsWith('file:'))
    .map(cand => ({ url: cand.url,
      headers: LilFeatures.cleanStreamHeaders(cand.headers) }));
  if (!urls.length) return { ok: false, error: 'sem fonte' };
  const key = precacheHash(scope) + '|'
    + precacheHash(profileId) + '|' + id;
  if (activePrecache.has(key)) return activePrecache.get(key);
  const run = (async () => {
    const hit = precacheLookup(id, scope, profileId, true);
    if (hit) return Object.assign({ cached: true }, hit);
    const dir = precacheDir(scope, profileId);
    const file = precacheHash(id) + '.m4a';
    const dest = path.join(dir, file);
    let size = 0;
    let lastErr = null;
    for (const cand of urls) {
      try {
        size = await downloadOne(cand.url, dest, 100000,
          () => {}, { headers: cand.headers,
            maxBytes: LilFeatures.PRECACHE_FILE_MAX_BYTES });
        break;
      } catch (e) { lastErr = e; }
    }
    if (!size) {
      fs.rmSync(dest, { force: true });
      return { ok: false,
        error: String(lastErr && lastErr.message || '') };
    }
    const entries = precacheIndexRead(dir);
    entries[id] = { file, size, at: Date.now() };
    const plan = LilFeatures.precacheEvict(
      Object.keys(entries).map(k => ({
        id: k, size: entries[k].size, at: entries[k].at })),
      keepIds, LilFeatures.PRECACHE_CAP_BYTES, 0);
    plan.evict.forEach(evictId => {
      if (entries[evictId])
        fs.rmSync(path.join(dir, entries[evictId].file),
          { force: true });
      delete entries[evictId];
    });
    if (!plan.fits) {
      /* Protegidos sozinhos estouram o teto: o novo sai e
         a faixa segue pelo stream, sem apagar a atual. */
      fs.rmSync(dest, { force: true });
      delete entries[id];
      precacheIndexWrite(dir, entries);
      return { ok: false, error: 'sem espaco no pre-cache' };
    }
    precacheIndexWrite(dir, entries);
    return { ok: true, id, size, cached: false,
      totalBytes: plan.totalBytes,
      url: 'file://' + dest.replace(/\\/g, '/') };
  })().finally(() => activePrecache.delete(key));
  activePrecache.set(key, run);
  return run;
}

/* ---------- atualizacao do PC ----------
   Botao visivel em Ajustes > Sobre e atualizacao. Consulta a release
   publica mais recente, escolhe o instalador certo do sistema
   (LilHub-PC-Windows.zip no Windows, LilHub-PC-Linux.tar.gz
   no Linux, nome exato e sem fallback), baixa com progresso,
   confere tamanho e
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
  /* Asset exato do sistema, sem fallback por semelhanca:
     sem exatamente um arquivo com esse nome, nada baixa
     (mesma regra do atualizador Android). */
  const names = process.platform === 'win32'
    ? ['droppi-pc-windows.zip', 'lilhub-pc-windows.zip']
    : ['droppi-pc-linux.tar.gz', 'lilhub-pc-linux.tar.gz'];
  const valid = (assets || []).map(validAsset).filter(Boolean);
  for (const exact of names) {
    const list = valid.filter(
      a => a.name.toLowerCase() === exact);
    if (list.length === 1) return list[0];
    if (list.length > 1) return null;
  }
  return null;
}
/* Instalador Linux: extrai o tar já conferido (tamanho e
   sha256) sem shell, valida os caminhos, troca a pasta em
   ~/.local/opt/lil-hub e cria/atualiza o atalho da gaveta
   em ~/.local/share/applications/lil-hub.desktop, com
   cache da gaveta e do ícone atualizados. Sem sudo e sem
   tocar em pasta de outra pessoa: tudo dentro do HOME. */
function execFileQuiet(file, args, timeoutMs) {
  return new Promise(resolve => {
    execFile(file, args,
      { timeout: timeoutMs || 30000,
        maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => resolve(
        { ok: !err, stdout: String(stdout || '') }));
  });
}
async function installLinuxUpdate(dest) {
  const home = os.homedir();
  const optDir = path.join(home, '.local', 'opt');
  const appsDir = path.join(home, '.local', 'share',
    'applications');
  const iconDir = path.join(home, '.local', 'share',
    'icons', 'hicolor', '512x512', 'apps');
  const stamp = process.pid + '-' + Date.now();
  const staging = path.join(optDir, 'lil-hub.new-' + stamp);
  const previous = path.join(optDir, 'lil-hub.old-' + stamp);
  const target = path.join(optDir, 'lil-hub');
  const list = await execFileQuiet('tar', ['-tzf', dest],
    60000);
  if (!list.ok) throw new Error('tar list');
  const entries = list.stdout.split('\n').filter(Boolean);
  if (!entries.length || entries.length > 5000
      || entries.some(name => name.startsWith('/')
        || name.split('/').includes('..')
        || !(name === 'Droppi-linux-x64'
          || name.startsWith('Droppi-linux-x64/')
          || name === 'LilHub-linux-x64'
          || name.startsWith('LilHub-linux-x64/'))))
    throw new Error('tar entries');
  const verbose = await execFileQuiet('tar',
    ['-tvzf', dest], 60000);
  if (!verbose.ok || verbose.stdout.split('\n')
      .some(line => /^[lh]/.test(line)))
    throw new Error('tar links');
  fs.mkdirSync(staging, { recursive: true });
  fs.mkdirSync(appsDir, { recursive: true });
  try {
    const extracted = await execFileQuiet('tar',
      ['--no-same-owner', '-xzf', dest, '-C', staging],
      180000);
    if (!extracted.ok) throw new Error('tar extract');
    const unpacked = fs.existsSync(
      path.join(staging, 'Droppi-linux-x64'))
      ? path.join(staging, 'Droppi-linux-x64')
      : path.join(staging, 'LilHub-linux-x64');
    const exe = fs.existsSync(path.join(unpacked, 'Droppi'))
      ? path.join(unpacked, 'Droppi')
      : path.join(unpacked, 'LilHub');
    if (!fs.statSync(exe).isFile())
      throw new Error('sem executavel');
    fs.chmodSync(exe, 0o755);
    let movedOld = false;
    try {
      if (fs.existsSync(target)) {
        fs.renameSync(target, previous);
        movedOld = true;
      }
      fs.renameSync(unpacked, target);
    } catch (e) {
      if (movedOld && !fs.existsSync(target)) {
        try { fs.renameSync(previous, target); } catch (err) {}
      }
      throw e;
    }
    fs.rmSync(previous, { recursive: true, force: true });
    let withIcon = false;
    try {
      fs.mkdirSync(iconDir, { recursive: true });
      fs.writeFileSync(path.join(iconDir, 'lil-hub.png'),
        fs.readFileSync(path.join(__dirname, 'icon.png')));
      withIcon = true;
    } catch (e) {}
    const desktop = LilFeatures.linuxDesktopEntry(
      home, withIcon);
    if (!desktop) throw new Error('desktop');
    const desktopFile = path.join(appsDir, 'lil-hub.desktop');
    fs.writeFileSync(desktopFile, desktop);
    fs.chmodSync(desktopFile, 0o755);
    await execFileQuiet('update-desktop-database',
      [appsDir], 15000);
    await execFileQuiet('gtk-update-icon-cache',
      ['-f', '-t', path.join(home, '.local', 'share',
        'icons', 'hicolor')], 15000);
    return { installed: true,
      desktop: '~/.local/share/applications/lil-hub.desktop' };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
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
      a.name === 'droppi-pc-update.json'
      || a.name === 'lil-hub-pc-update.json');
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
      platform: process.platform,
      arch: isArchLinux() };
  } catch (e) {
    return { ok: false, current,
      error: 'Não consegui verificar agora. Confira a internet.' };
  }
}
let updateDownloading = false;
let updateAbort = null;
/* O parcial da atualizacao NUNCA fica em Downloads: a barra
   do sistema (ex.: Prism no Hyprland) vigia essa pasta e um
   LilHub-PC-*.part orfao, deixado ao cancelar/fechar o app
   no meio, vira indicador de download eterno. Baixa pra
   pasta temporaria do app e so o arquivo final ja conferido
   (tamanho/sha256) e entregue em Downloads, que e onde o
   comando manual do Linux e o "Agora nao" esperam ele. */
function updateStagingDir() {
  return path.join(app.getPath('temp'), 'lil-hub-update');
}
function cleanStaleUpdateParts() {
  if (updateDownloading) return 0;
  let removed = 0;
  const sweep = (dir, stale) => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    for (const name of names) {
      if (!stale(name)) continue;
      const p = path.join(dir, name);
      try {
        if (fs.lstatSync(p).isFile()) {
          fs.rmSync(p, { force: true });
          removed++;
        }
      } catch (e) {}
    }
  };
  /* Legado em Downloads: so parcial do proprio Droppi,
     nunca .part de outro programa nem o arquivo final. */
  try {
    sweep(app.getPath('downloads'),
      name => LilFeatures.isStaleUpdatePart(name));
  } catch (e) {}
  /* Staging e so nosso: qualquer resto de tentativa morta
     (fechar/matar o app no meio) sai na proxima abertura. */
  try {
    sweep(updateStagingDir(),
      name => /^lilhub-pc-/i.test(name));
  } catch (e) {}
  return removed;
}
function moveVerifiedUpdate(staged, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(staged, dest);
    return;
  } catch (e) {
    if (!e || e.code !== 'EXDEV') throw e;
  }
  /* Temp em outro sistema de arquivos (tmpfs x home): copia
     pra nome temporario SEM sufixo .part dentro de Downloads
     e renomeia no mesmo diretorio, entao o arquivo final
     nunca aparece pela metade nem como download em curso. */
  const tmp = dest + '.lilhub-tmp-' + process.pid
    + '-' + Date.now();
  try {
    fs.copyFileSync(staged, tmp);
    fs.renameSync(tmp, dest);
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch (e) {}
    try { fs.rmSync(staged, { force: true }); } catch (e) {}
  }
}
function cancelUpdateDownload() {
  if (!updateAbort) return false;
  updateAbort.abort();
  return true;
}
async function downloadUpdate() {
  if (updateDownloading) return { ok: false, busy: true };
  /* Reconfere na hora de baixar: cache velho nao baixa
     versao que ja nao e mais nova que a instalada. */
  const c = await checkUpdate();
  if (!c.ok) return { ok: false, error: c.error };
  if (!c.newer || !updateCache.asset)
    return { ok: false,
      error: 'Você já está na versão mais nova do PC.' };
  /* Limpa legado antes de comecar (ainda sem download em
     andamento, entao nada vivo e apagado). */
  cleanStaleUpdateParts();
  updateDownloading = true;
  updateAbort = new AbortController();
  const asset = updateCache.asset;
  let dest = '';
  let staged = '';
  try {
    dest = path.join(app.getPath('downloads'),
      path.basename(asset.name));
    staged = path.join(updateStagingDir(),
      path.basename(asset.name));
    fs.mkdirSync(updateStagingDir(), { recursive: true });
    send('update-progress', { pct: 0 });
    await downloadOne(asset.url, staged, 1000000,
      pct => send('update-progress', { pct }),
      { httpsOnly: true, hosts: GITHUB_HOSTS,
        maxBytes: 1024 * 1024 * 1024,
        expectedSize: asset.size,
        expectedDigest: asset.digest,
        signal: updateAbort.signal });
    /* Conferido: so agora o arquivo final entra em
       Downloads. Cancelar/fechar antes disso nao deixa
       .part nenhum la. */
    moveVerifiedUpdate(staged, dest);
    updateAbort = null;
    send('update-progress', { pct: 100 });
    const linux = process.platform === 'linux';
    const choice = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: [linux ? 'Instalar agora' : 'Abrir instalador',
        'Agora não'],
      defaultId: 1, cancelId: 1,
      title: 'Atualização do Droppi',
      message: (linux ? 'Instalar a versão '
        : 'Abrir o instalador da versão ')
        + updateCache.pcVersion + '?',
      detail: asset.name + ' foi baixado e conferido'
        + (asset.digest ? ' (tamanho e sha256).' : ' (tamanho).')
        + (linux
          ? ' A instalação fica em ~/.local/opt/lil-hub, '
            + 'sem sudo, e o atalho da gaveta é criado ou '
            + 'atualizado em '
            + '~/.local/share/applications/lil-hub.desktop. '
            + 'Feche e abra o Droppi pra usar a versão nova.'
          : ' Ele fica em ' + dest),
    });
    if (choice.response !== 0)
      return { ok: true, file: dest, opened: false,
        cancelled: true, platform: process.platform,
        arch: isArchLinux() };
    if (linux) {
      try {
        const installed = await installLinuxUpdate(dest);
        return Object.assign({ ok: true, file: dest,
          platform: process.platform,
          arch: isArchLinux() }, installed);
      } catch (e) {
        return { ok: false, file: dest, manual: true,
          platform: process.platform,
          error: 'Baixei e conferi a atualização, mas não '
            + 'consegui instalar sozinho. Use o comando '
            + 'manual em Ajustes, Atualização.' };
      }
    }
    const err = await shell.openPath(dest);
    return { ok: true, file: dest, opened: !err,
      platform: process.platform, arch: isArchLinux() };
  } catch (e) {
    /* Cancelado/erro: o parcial vivia no temp e o
       downloadOne ja apaga o .part dele; varre o resto do
       staging pra nao acumular, sem tocar em Downloads. */
    const wasCancelled = !!(updateAbort
      && updateAbort.signal.aborted);
    try { fs.rmSync(staged, { force: true }); } catch (err) {}
    try {
      fs.rmSync(staged + '.part', { force: true });
    } catch (err) {}
    if (wasCancelled)
      return { ok: false, cancelledDownload: true,
        error: 'Download cancelado.' };
    return { ok: false,
      error: 'Download não concluído ou não conferiu. '
        + 'Tenta de novo.' };
  } finally {
    updateDownloading = false;
    updateAbort = null;
  }
}


/* Bloco 4: texto publico com teto (guia EPG declarado pela
   lista e embed/feed publico de playlist). Sem cookie de
   login, sem token, sem log de URL: so https publico ja
   validado por quem chama, tamanho e tempo limitados. */
async function fetchPublicTextResult(url, maxBytes, timeoutMs) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(),
    timeoutMs || 20000);
  try {
    const r = await netFetch(url, {
      signal: ctl.signal, redirect: 'follow',
      headers: { 'User-Agent': UA,
        Accept: 'text/html,application/xml,text/xml,'
          + 'application/json,text/plain;q=0.8' },
    });
    /* Status vira motivo fechado pra tela (privada x
       removida x rede); URL e corpo de erro nao saem
       daqui nem vao pra log. */
    if (!r.ok || !r.body)
      return { text: null, status: r.status || 0 };
    const type = String(r.headers.get('content-type') || '')
      .toLowerCase();
    if (type && !/(text|xml|json|html)/.test(type))
      return { text: null, status: r.status || 0 };
    const reader = r.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (e) {}
        return { text: null, status: r.status || 0 };
      }
      chunks.push(Buffer.from(value));
    }
    return { text: Buffer.concat(chunks).toString('utf8'),
      status: r.status || 200 };
  } catch (e) {
    return { text: null, status: 0 };
  } finally { clearTimeout(to); }
}
async function fetchPublicText(url, maxBytes, timeoutMs) {
  const r = await fetchPublicTextResult(url, maxBytes,
    timeoutMs);
  return r.text;
}

/* ---------- DLNA/UPnP: transmitir pra TV sem o app ----
   Descoberta SSDP na rede local, descricao do renderer,
   SOAP AVTransport/RenderingControl e proxy HTTP local
   efemero: a TV recebe so http://<este-PC>:<porta>/
   t/<token>/media, nunca a URL assinada nem os headers
   da fonte (ficam aqui). Proxy so responde pro IP do
   renderer escolhido, com token aleatorio por sessao;
   parar/trocar/fechar o app encerra servidor e token.
   Playlist HLS e reescrita pra ca (segmentos/chaves
   viram /r/<id> opaco); arquivo progressivo passa com
   Range. Limites: Chromecast/AirPlay nao implementados;
   formato que a TV nao aceita (MKV/HEVC/HLS em alguns
   modelos) falha na TV; legenda externa nao vai junto;
   fonte offline/privada nao sai deste PC. */
const dlnaRenderers = new Map();
let dlnaSession = null;
let dlnaDiscovering = null;
const DLNA_SESSION_MS = 4 * 60 * 60 * 1000;
const DLNA_RENDERER_FRESH_MS = 15 * 60 * 1000;

/* URL de descricao/controle: so http na rede local
   (IP privado literal ou .local), sem credencial. */
function dlnaLanUrl(raw) {
  const u = parseHttpUrl(raw, { allowPrivate: true });
  if (!u || u.protocol !== 'http:') return null;
  if (!isPrivateHost(u.hostname)
      && !u.hostname.endsWith('.local')) return null;
  return u;
}
/* GET/POST curto pra TV, redirect revalidado a cada
   salto (descricao nao aponta pra fora da rede local),
   corpo com teto. Erro nao carrega URL. */
async function dlnaLanFetch(raw, opts) {
  const o = opts || {};
  let url = dlnaLanUrl(raw);
  if (!url) throw new Error('endereco da TV invalido');
  for (let hop = 0; hop < 4; hop++) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(),
      o.timeoutMs || 6000);
    try {
      const r = await fetch(url.href, {
        method: o.method || 'GET', headers: o.headers || {},
        body: o.body, redirect: 'manual',
        signal: ctl.signal });
      if (r.status >= 300 && r.status < 400
          && r.headers.get('location')) {
        const next = dlnaLanUrl(new URL(
          r.headers.get('location'), url.href).href);
        if (!next) throw new Error('redirect fora da rede');
        url = next;
        continue;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 512 * 1024)
        throw new Error('resposta da TV grande demais');
      return { status: r.status,
        text: buf.toString('utf8') };
    } finally { clearTimeout(to); }
  }
  throw new Error('redirect demais na TV');
}
function dlnaRendererRow(r) {
  return { id: r.id, name: r.friendlyName,
    model: r.modelName || '', manufacturer:
      r.manufacturer || '', ip: r.ip,
    hasVolume: !!r.renderingControl, kind: 'dlna' };
}
async function dlnaDiscoverOnce() {
  const found = new Map(); // location -> IP de quem respondeu
  await new Promise(resolve => {
    let sock = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { if (sock) sock.close(); } catch (e) {}
      resolve();
    };
    try {
      sock = dgram.createSocket(
        { type: 'udp4', reuseAddr: true });
    } catch (e) { finish(); return; }
    sock.on('error', finish);
    sock.on('message', (msg, rinfo) => {
      const hint = LilFeatures.dlnaParseSsdp(
        msg.toString('utf8'));
      if (!hint || !LilFeatures.dlnaIsRendererHint(hint))
        return;
      const loc = dlnaLanUrl(hint.location);
      if (loc && found.size < 24)
        found.set(loc.href, rinfo.address);
    });
    sock.bind(0, () => {
      try { sock.setMulticastTTL(2); } catch (e) {}
      try { sock.setMulticastLoopback(true); } catch (e) {}
      const ifaces = Object.values(os.networkInterfaces())
        .flat().filter(i => i && i.family === 'IPv4'
          && !i.internal);
      const sendAll = () => {
        [LilFeatures.DLNA_RENDERER_TYPE,
         LilFeatures.DLNA_AVTRANSPORT].forEach(st => {
          const req = Buffer.from([
            'M-SEARCH * HTTP/1.1',
            'HOST: 239.255.255.250:1900',
            'MAN: "ssdp:discover"', 'MX: 2', 'ST: ' + st,
            '', ''].join('\r\n'));
          const send = () => {
            try {
              sock.send(req, 1900, '239.255.255.250');
            } catch (e) {}
          };
          send(); // rota padrao tambem
          ifaces.forEach(i => {
            try {
              sock.setMulticastInterface(i.address);
            } catch (e) {}
            send();
          });
        });
      };
      sendAll();
      setTimeout(sendAll, 700);
    });
    setTimeout(finish, 2800);
  });
  for (const [location, remoteIp] of found) {
    try {
      const desc = await dlnaLanFetch(location,
        { timeoutMs: 4000 });
      if (desc.status >= 400) continue;
      const parsed = LilFeatures.dlnaParseDescription(
        desc.text, location);
      if (!parsed) continue;
      const locHost = new URL(location).hostname;
      /* Controle tem que morar no mesmo host da descricao:
         descricao maliciosa nao manda SOAP pra outro
         aparelho da rede. */
      const sameHost = svc => svc
        && dlnaLanUrl(svc.controlUrl)
        && new URL(svc.controlUrl).hostname === locHost
        ? svc : null;
      const av = sameHost(parsed.avTransport);
      if (!av) continue;
      const ip = LilFeatures.dlnaNormalizeIp(
        isPrivateHost(locHost) && /\d+\.\d+\.\d+\.\d+$/
          .test(locHost) ? locHost : remoteIp);
      if (!ip) continue;
      const id = crypto.createHash('sha256')
        .update(parsed.udn || location).digest('hex')
        .slice(0, 24);
      dlnaRenderers.set(id, Object.assign({}, parsed, {
        id, ip, location, avTransport: av,
        renderingControl: sameHost(parsed.renderingControl),
        lastSeen: Date.now() }));
    } catch (e) { /* TV que nao responde sai da lista */ }
  }
  const now = Date.now();
  for (const [id, r] of dlnaRenderers) {
    if (now - r.lastSeen > DLNA_RENDERER_FRESH_MS
        && (!dlnaSession || dlnaSession.rendererId !== id))
      dlnaRenderers.delete(id);
  }
  return [...dlnaRenderers.values()]
    .sort((a, b) => a.friendlyName
      .localeCompare(b.friendlyName, 'pt-BR'))
    .map(dlnaRendererRow);
}
function dlnaDiscover() {
  if (!dlnaDiscovering)
    dlnaDiscovering = dlnaDiscoverOnce()
      .catch(() => [...dlnaRenderers.values()]
        .map(dlnaRendererRow))
      .finally(() => { dlnaDiscovering = null; });
  return dlnaDiscovering;
}
async function dlnaSoap(renderer, service, action, args) {
  if (!service || !service.controlUrl)
    throw new Error('A TV não oferece esse controle.');
  const res = await dlnaLanFetch(service.controlUrl, {
    method: 'POST', timeoutMs: 8000,
    headers: { 'Content-Type': 'text/xml; charset="utf-8"',
      SOAPACTION: '"' + service.serviceType + '#'
        + action + '"' },
    body: LilFeatures.dlnaSoapBody(
      service.serviceType, action, args) });
  const fault = LilFeatures.dlnaSoapFault(res.text);
  if (fault || res.status >= 400)
    throw new Error('A TV recusou o comando'
      + (fault && fault.description
        ? ': ' + fault.description : '.'));
  return res.text;
}

/* IP deste PC na mesma rede da TV (mesmo /24 primeiro):
   e esse endereco que vai na URL do proxy pra TV. */
function dlnaLocalHostFor(rendererIp) {
  const ifaces = Object.values(os.networkInterfaces())
    .flat().filter(i => i && i.family === 'IPv4'
      && !i.internal);
  const prefix = String(rendererIp || '')
    .split('.').slice(0, 3).join('.') + '.';
  const pick = ifaces.find(i => i.address.startsWith(prefix))
    || ifaces.find(i => isPrivateHost(i.address))
    || ifaces[0];
  return pick ? pick.address : '127.0.0.1';
}
function dlnaCloseProxy(session) {
  if (!session) return;
  if (session.timer) clearTimeout(session.timer);
  session.timer = 0;
  if (session.server) {
    try { session.server.close(); } catch (e) {}
    session.server = null;
  }
  session.children.clear();
  session.childByUrl.clear();
}
async function dlnaStopSession(sendStop) {
  const session = dlnaSession;
  dlnaSession = null;
  if (!session) return;
  if (sendStop) {
    const r = dlnaRenderers.get(session.rendererId);
    if (r) await dlnaSoap(r, r.avTransport, 'Stop',
      [['InstanceID', 0]]).catch(() => {});
  }
  dlnaCloseProxy(session);
}
function dlnaShutdown() {
  const session = dlnaSession;
  dlnaSession = null;
  dlnaCloseProxy(session);
}
/* Recurso filho de HLS (segmento/chave): id opaco, URL
   real so neste mapa. Teto estourado devolve id morto,
   nunca a URL original pra TV. */
function dlnaChildUrl(session, absUrl) {
  let id = session.childByUrl.get(absUrl);
  if (!id) {
    if (session.children.size >= 4000) id = 'gone';
    else {
      id = crypto.randomBytes(12).toString('hex');
      session.children.set(id, absUrl);
      session.childByUrl.set(absUrl, id);
    }
  }
  return 'http://' + session.host + ':' + session.port
    + '/t/' + session.token + '/r/' + id;
}
async function dlnaProxyFetch(session, targetUrl, req, res) {
  const headers = { 'User-Agent': UA, Accept: '*/*',
    ...(session.headers || {}) };
  const range = req.headers.range;
  if (range) headers.Range = String(range).slice(0, 120);
  const ctl = new AbortController();
  res.on('close', () => ctl.abort());
  /* Teto ate a resposta comecar; streaming depois disso
     so cai se a TV fechar (res close acima). */
  const to = setTimeout(() => ctl.abort(), 20000);
  let upstream;
  try {
    upstream = await fetch(targetUrl, {
      headers, redirect: 'follow', signal: ctl.signal });
  } finally { clearTimeout(to); }
  const type = String(
    upstream.headers.get('content-type') || '');
  let pathname = '';
  try {
    pathname = new URL(upstream.url || targetUrl).pathname;
  } catch (e) {}
  const declaredHls = /mpegurl/i.test(type)
    || /\.m3u8$/i.test(pathname)
    || /\/m3u8\//i.test(pathname);
  /* Playlist sem extensao e sem content-type: fareja se
     o corpo e pequeno/texto; segmento de video nao entra
     nesse caminho (tipo video/* ou tamanho grande). */
  const declaredLen = Number(
    upstream.headers.get('content-length')) || 0;
  const sniffHls = !declaredHls
    && !/^(?:video|audio|image)\//i.test(type)
    && declaredLen > 0 && declaredLen <= 4 * 1024 * 1024;
  const dlnaHeaders = {
    'transferMode.dlna.org': 'Streaming',
    'contentFeatures.dlna.org': 'DLNA.ORG_OP=01;'
      + 'DLNA.ORG_CI=0;DLNA.ORG_FLAGS='
      + '01700000000000000000000000000000',
    'Cache-Control': 'no-store' };
  if ((declaredHls || sniffHls) && upstream.ok) {
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) {
      res.writeHead(502, dlnaHeaders);
      res.end('playlist grande demais');
      return;
    }
    const text = buf.toString('utf8');
    if (!/^\ufeff?\s*#EXTM3U/.test(text)) {
      if (declaredHls) {
        res.writeHead(502, dlnaHeaders);
        res.end('nao e playlist HLS');
        return;
      }
      const out = Object.assign({}, dlnaHeaders, {
        'Content-Type': type || session.mime || 'video/mp4',
        'Content-Length': buf.length,
        'Accept-Ranges': 'bytes' });
      res.writeHead(upstream.status, out);
      res.end(req.method === 'HEAD' ? undefined : buf);
      return;
    }
    const body = LilFeatures.dlnaRewriteHls(
      text, upstream.url || targetUrl,
      abs => dlnaChildUrl(session, abs));
    res.writeHead(200, Object.assign({}, dlnaHeaders, {
      'Content-Type': 'application/vnd.apple.mpegurl',
      'Content-Length': Buffer.byteLength(body) }));
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  const out = Object.assign({}, dlnaHeaders, {
    'Content-Type': type || session.mime
      || 'video/mp4',
    'Accept-Ranges': 'bytes' });
  ['content-length', 'content-range'].forEach(h => {
    const v = upstream.headers.get(h);
    if (v) out[h] = v;
  });
  res.writeHead(upstream.status, out);
  if (req.method === 'HEAD' || !upstream.body) {
    try { await upstream.body?.cancel(); } catch (e) {}
    res.end();
    return;
  }
  const { Readable } = require('stream');
  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => {
    try { res.destroy(); } catch (e) {}
  });
  stream.pipe(res);
}
function dlnaStartProxy(session) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      /* So o renderer escolhido, so GET/HEAD, so com o
         token desta sessao. Outro aparelho da rede nao
         baixa nada daqui. */
      if (!LilFeatures.dlnaIpAllowed(
          req.socket.remoteAddress, session.ip)) {
        res.writeHead(403); res.end(); return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405); res.end(); return;
      }
      let parts = [];
      try {
        parts = new URL(req.url, 'http://proxy.local')
          .pathname.split('/');
      } catch (e) {}
      const tokenOk = parts[1] === 't' && parts[2]
        && parts[2].length === session.token.length
        && crypto.timingSafeEqual(
          Buffer.from(parts[2]), Buffer.from(session.token));
      if (!tokenOk) { res.writeHead(404); res.end(); return; }
      let target = '';
      if (parts[3] && parts[3].startsWith('media'))
        target = session.sourceUrl;
      else if (parts[3] === 'r' && parts[4])
        target = session.children.get(parts[4]) || '';
      if (!target) { res.writeHead(404); res.end(); return; }
      dlnaProxyFetch(session, target, req, res)
        .catch(() => {
          if (!res.headersSent) res.writeHead(502);
          try { res.end(); } catch (e) {}
        });
    });
    server.once('error', reject);
    server.listen(0, '0.0.0.0', () => {
      session.server = server;
      session.port = server.address().port;
      resolve();
    });
  });
}
async function dlnaCastStart(input) {
  const o = input || {};
  let renderer = dlnaRenderers.get(String(o.rendererId || ''));
  if (!renderer
      || Date.now() - renderer.lastSeen
        > DLNA_RENDERER_FRESH_MS) {
    await dlnaDiscover();
    renderer = dlnaRenderers.get(String(o.rendererId || ''));
  }
  if (!renderer)
    return { ok: false, error: 'TV não encontrada na rede '
      + 'agora. Confira se ela está ligada, na mesma rede '
      + 'e com o DLNA/UPnP ativo.' };
  /* Fonte publica http(s) sem credencial: download
     offline, arquivo local e endereco privado ficam
     neste PC (sem SSRF pelo proxy). */
  const source = parseHttpUrl(String(o.url || ''));
  if (!source)
    return { ok: false, error: 'A fonte atual não dá pra '
      + 'mandar pra TV sem o app.' };
  await dlnaStopSession(true);
  const mime = LilFeatures.dlnaMimeFor(source.href);
  const ext = { 'application/vnd.apple.mpegurl': '.m3u8',
    'video/x-matroska': '.mkv', 'video/mp4': '.mp4',
    'video/webm': '.webm', 'video/mp2t': '.ts',
    'video/mpeg': '.mpg', 'video/quicktime': '.mov',
    'video/x-msvideo': '.avi', 'audio/mpeg': '.mp3' }[mime]
    || '.mp4';
  const session = {
    rendererId: renderer.id, ip: renderer.ip,
    sourceUrl: source.href, mime,
    headers: LilFeatures.cleanStreamHeaders(o.headers),
    token: crypto.randomBytes(24).toString('hex'),
    children: new Map(), childByUrl: new Map(),
    server: null, port: 0, timer: 0,
    host: dlnaLocalHostFor(renderer.ip),
    createdAt: Date.now() };
  dlnaSession = session;
  session.timer = setTimeout(() => {
    if (dlnaSession === session) dlnaStopSession(true);
  }, DLNA_SESSION_MS);
  if (session.timer.unref) session.timer.unref();
  try {
    await dlnaStartProxy(session);
    const mediaUrl = 'http://' + session.host + ':'
      + session.port + '/t/' + session.token
      + '/media' + ext;
    const didl = LilFeatures.dlnaDidl({
      title: String(o.title || 'Droppi').slice(0, 200),
      url: mediaUrl, mime,
      durationSec: Number(o.durationSec) || 0,
      poster: String(o.poster || '').slice(0, 600) });
    await dlnaSoap(renderer, renderer.avTransport,
      'SetAVTransportURI', [['InstanceID', 0],
        ['CurrentURI', mediaUrl],
        ['CurrentURIMetaData', didl]]);
    await dlnaSoap(renderer, renderer.avTransport, 'Play',
      [['InstanceID', 0], ['Speed', 1]]);
    let seekOk = null;
    const posSec = Math.max(0, Number(o.posSec) || 0);
    if (posSec > 5) {
      try {
        await dlnaSoap(renderer, renderer.avTransport,
          'Seek', [['InstanceID', 0], ['Unit', 'REL_TIME'],
            ['Target', LilFeatures.dlnaTime(posSec)]]);
        seekOk = true;
      } catch (e) { seekOk = false; }
    }
    if (o.playing === false)
      await dlnaSoap(renderer, renderer.avTransport,
        'Pause', [['InstanceID', 0]]).catch(() => {});
    const volume = Number(o.volume);
    if (renderer.renderingControl
        && Number.isFinite(volume))
      await dlnaSoap(renderer, renderer.renderingControl,
        'SetVolume', [['InstanceID', 0],
          ['Channel', 'Master'],
          ['DesiredVolume', Math.max(0,
            Math.min(100, Math.round(volume)))]])
        .catch(() => {});
    return { ok: true, renderer: dlnaRendererRow(renderer),
      seekOk, hasVolume: !!renderer.renderingControl };
  } catch (e) {
    if (dlnaSession === session) await dlnaStopSession(false);
    return { ok: false, error: LilFeatures.sanitizeText(
      (e && e.message) || 'A TV não aceitou a transmissão.',
      240) + ' Ela pode não aceitar este formato '
      + '(MKV/HEVC/HLS em alguns modelos).' };
  }
}
async function dlnaControl(action, value) {
  const act = String(action || '');
  if (act === 'stop') {
    await dlnaStopSession(true);
    return { ok: true, stopped: true };
  }
  const session = dlnaSession;
  const renderer = session
    && dlnaRenderers.get(session.rendererId);
  if (!session || !renderer)
    return { ok: false, error: 'Nenhuma transmissão pra '
      + 'TV sem o app está ativa.' };
  try {
    if (act === 'play' || act === 'pause') {
      await dlnaSoap(renderer, renderer.avTransport,
        act === 'play' ? 'Play' : 'Pause',
        act === 'play'
          ? [['InstanceID', 0], ['Speed', 1]]
          : [['InstanceID', 0]]);
      return { ok: true, playing: act === 'play' };
    }
    if (act === 'seek') {
      const sec = Math.max(0,
        Math.min(86400, Number(value) || 0));
      await dlnaSoap(renderer, renderer.avTransport,
        'Seek', [['InstanceID', 0], ['Unit', 'REL_TIME'],
          ['Target', LilFeatures.dlnaTime(sec)]]);
      return { ok: true, positionSec: sec };
    }
    if (act === 'volume' || act === 'mute') {
      if (!renderer.renderingControl)
        return { ok: false, error: 'Esta TV não deixa '
          + 'controlar o volume por aqui.' };
      if (act === 'volume') {
        const vol = Math.max(0,
          Math.min(100, Math.round(Number(value) || 0)));
        await dlnaSoap(renderer, renderer.renderingControl,
          'SetVolume', [['InstanceID', 0],
            ['Channel', 'Master'], ['DesiredVolume', vol]]);
        return { ok: true, volume: vol };
      }
      await dlnaSoap(renderer, renderer.renderingControl,
        'SetMute', [['InstanceID', 0], ['Channel', 'Master'],
          ['DesiredMute', value ? 1 : 0]]);
      return { ok: true, muted: !!value };
    }
    if (act === 'status') {
      const info = await dlnaSoap(renderer,
        renderer.avTransport, 'GetTransportInfo',
        [['InstanceID', 0]]).catch(() => '');
      const pos = await dlnaSoap(renderer,
        renderer.avTransport, 'GetPositionInfo',
        [['InstanceID', 0]]).catch(() => '');
      let volume = null;
      if (renderer.renderingControl) {
        const vol = await dlnaSoap(renderer,
          renderer.renderingControl, 'GetVolume',
          [['InstanceID', 0], ['Channel', 'Master']])
          .catch(() => '');
        const n = Number(LilFeatures.dlnaSoapValue(
          vol, 'CurrentVolume'));
        if (Number.isFinite(n)) volume = n;
      }
      return { ok: true,
        renderer: dlnaRendererRow(renderer),
        state: LilFeatures.dlnaSoapValue(
          info, 'CurrentTransportState') || '',
        positionSec: LilFeatures.dlnaParseTime(
          LilFeatures.dlnaSoapValue(pos, 'RelTime')),
        durationSec: LilFeatures.dlnaParseTime(
          LilFeatures.dlnaSoapValue(pos, 'TrackDuration')),
        volume };
    }
    return { ok: false, error: 'Comando não reconhecido.' };
  } catch (e) {
    return { ok: false, error: LilFeatures.sanitizeText(
      (e && e.message) || 'A TV não respondeu.', 240) };
  }
}

function registerIpc() {
  /* Todo canal confere o remetente (janela principal no
     index.html local) e o tamanho/tipo dos argumentos. */
  const handle = (channel, fn) => ipcMain.handle(channel,
    (e, ...args) => {
      if (!isMainSender(e)) throw new Error('remetente invalido');
      return fn(...args);
    });
  handle('account-state', async () => {
    /* Restaura/renova antes da tela de login. Offline mantem
       a sessao local; revogacao confirmada limpa e avisa. */
    const state = await firebase.restoreSession();
    e2eUid();
    return state;
  });
  handle('account-login', async (email, pass, register) => {
    if (!strArg(email, 320) || !strArg(pass, 1024))
      return { ok: false, error: 'Preencha e-mail e senha.' };
    try {
      const state = await firebase.emailAuth(email, pass, !!register);
      ytm.resetSession();
      e2eUid();
      return { ok: true, state };
    }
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
        /* Fluxo de codigo do broker: so o codigo vai pra
           tela; a URL so abre se for google.com/device. */
        send('google-code', { userCode: String(
          (code && code.userCode) || '').slice(0, 64) });
        let dest = 'https://www.google.com/device';
        try {
          const u = new URL(String((code && code.url) || ''));
          if (u.protocol === 'https:'
              && (u.hostname === 'google.com'
                || u.hostname === 'www.google.com')
              && u.pathname.startsWith('/device')) dest = u.href;
        } catch (e) {}
        openExternalHttps(dest);
      }, {
        /* Loopback: navegador padrao so em accounts.google.com
           https; o retorno cai em 127.0.0.1 porta efemera. */
        openUrl: async raw => {
          try {
            const u = new URL(String(raw || ''));
            if (u.protocol !== 'https:'
                || u.hostname !== 'accounts.google.com')
              return false;
            await shell.openExternal(u.href);
            return true;
          } catch (e) { return false; }
        },
      });
      ytm.resetSession();
      e2eUid();
      return { ok: true, state };
    } catch (e) {
      return { ok: false, error: e.message,
        code: e.code || '' };
    }
  });
  handle('account-google-cancel', () => {
    firebase.googleCancelAuth(); return true;
  });
  handle('account-logout', () => {
    firebase.logout();
    ytm.resetSession();
    /* Troca de conta: aprovacao pendente morre e a DEK da
       conta anterior sai da memoria (cofre dela fica). */
    e2eKeys.setActiveUid('');
    return firebase.state();
  });
  /* Exclusao de conta: uid/sessao so daqui; senha entra e
     nao volta. Sucesso apaga chave local da conta e a
     sessao; falha nao apaga nada local. */
  handle('account-delete', async password => {
    if (password && !strArg(password, 1024))
      return { ok: false, error: 'Senha longa demais.' };
    const uid = e2eUid();
    if (!uid)
      return { ok: false,
        error: 'Entre na sua conta pra excluir.' };
    try {
      const result = await firebase.deleteAccount(
        password || '');
      e2eKeys.forget(uid);
      e2eKeys.setActiveUid('');
      ytm.resetSession();
      return { ok: true, deleted: true,
        cloudScrubbed: !!result.cloudScrubbed,
        state: firebase.state() };
    } catch (e) {
      return { ok: false, code: (e && e.code) || '',
        error: (e && e.message)
          || 'Não consegui excluir agora. Nada foi apagado '
            + 'neste PC.' };
    }
  });
  handle('sync-download', async uid => {
    try {
      e2eUid();
      return { ok: true,
        remote: await firebase.download(strArg(uid, 200) || '') };
    } catch (e) {
      return { ok: false, error: e.message,
        code: (e && e.code) || '' };
    }
  });
  handle('sync-upload', async (data, uid, remoteVersion) => {
    const size = jsonSize(data);
    if (!data || typeof data !== 'object' || Array.isArray(data)
        || size < 0 || size > 24 * 1024 * 1024)
      return { ok: false, error: 'dados grandes demais' };
    try {
      const activeUid = e2eUid();
      /* Escrita v3 ligada: embrulhos sobem antes do pacote
         cifrado; se falhar, o pacote nao sobe (nuvem v3 sem
         embrulho deixaria aparelho novo sem caminho). */
      if (E2E_WRITE_V3 && activeUid) {
        const sent = await e2eUploadKeys(activeUid);
        if (!sent.keysSynced)
          throw new Error('Defina a senha da chave ou gere '
            + 'um código de recuperação antes de gravar '
            + 'cifrado. Nada foi enviado.');
      }
      return { ok: true, updatedAt: await firebase.upload(
        data, strArg(uid, 200) || '',
        Number(remoteVersion) || 0) };
    } catch (e) {
      return { ok: false, error: e.message,
        code: (e && e.code) || '' };
    }
  });
  handle('music-now-get', async uid => {
    try { return await firebase.musicNowGet(strArg(uid, 200) || ''); }
    catch (e) { return null; }
  });
  handle('music-now-put', async (now, queue, uid) => {
    if (jsonSize(now) < 0 || jsonSize(now) > 256 * 1024
        || jsonSize(queue) < 0 || jsonSize(queue) > 1024 * 1024)
      return false;
    try { return await firebase.musicNowPut(now, queue, strArg(uid, 200) || ''); }
    catch (e) { return false; }
  });
  /* Seguranca da nuvem (etapa 3B): uid sempre da sessao do
     processo principal, nunca do renderer. Senha/codigo
     entram, DEK aberta nunca sai. */
  const e2eSecret = v => strArg(v, 1024);
  handle('e2e-status', () => e2eCall(uid =>
    ({ status: e2eKeys.status(uid) })));
  handle('e2e-create', password => {
    if (password && !e2eSecret(password))
      return { ok: false, error: 'Senha longa demais.' };
    return e2eCallAsync(async uid =>
      e2eMaybeUploadKeys(
        e2eKeys.create(uid, password || ''), uid));
  });
  handle('e2e-unlock-password', password =>
    e2eSecret(password)
      ? e2eCall(uid =>
          ({ status: e2eKeys.unlockWithPassword(uid, password) }))
      : { ok: false, error: 'Digite a senha da chave.' });
  handle('e2e-unlock-recovery', code =>
    strArg(code, 128)
      ? e2eCall(uid =>
          ({ status: e2eKeys.unlockWithRecovery(uid, code) }))
      : { ok: false, error: 'Digite o código de recuperação.' });
  handle('e2e-set-password', password => {
    if (password && !e2eSecret(password))
      return { ok: false, error: 'Senha longa demais.' };
    return e2eCallAsync(async uid =>
      e2eMaybeUploadKeys(
        { status: e2eKeys.setPassword(uid, password || '') },
        uid));
  });
  handle('e2e-rotate-recovery', () =>
    e2eCallAsync(async uid =>
      e2eMaybeUploadKeys(e2eKeys.rotateRecovery(uid), uid)));
  handle('e2e-reset', password => {
    if (password && !e2eSecret(password))
      return { ok: false, error: 'Senha longa demais.' };
    return e2eCallAsync(async uid =>
      e2eMaybeUploadKeys(
        e2eKeys.reset(uid, password || ''), uid));
  });
  /* Embrulhos na nuvem: baixar e leitura (vale com a flag
     desligada; importa validado, sem desbloquear); subir
     e escrita de teste, desligada com WRITE_V3=false. */
  handle('e2e-keys-down', () => e2eCallAsync(async uid => {
    const remote = await firebase.e2eKeysGet(uid);
    if (!remote.exists)
      return { imported: false, reason: 'none',
        status: e2eKeys.status(uid) };
    return e2eKeys.importKeysDoc(uid, remote.doc);
  }));
  handle('e2e-keys-up', () => e2eCallAsync(async uid => {
    const sent = await e2eUploadKeys(uid);
    if (!sent.keysSynced) {
      const e = new Error(sent.code === 'e2e-keys-none'
        ? 'Este PC ainda não tem embrulho pra enviar. '
          + 'Defina a senha da chave ou gere um código de '
          + 'recuperação primeiro.'
        : 'A escrita cifrada de teste ainda está desligada '
          + 'nesta versão, então nenhum embrulho foi enviado. '
          + 'Eles ficam guardados neste PC.');
      e.code = sent.code || 'e2e-write-disabled';
      throw e;
    }
    return { keysSynced: true, status: e2eKeys.status(uid) };
  }));
  handle('e2e-lock', () => e2eCall(uid =>
    ({ status: e2eKeys.lock(uid) })));
  handle('e2e-approval-request', () =>
    e2eCall(uid => e2eKeys.createApprovalRequest(uid)));
  handle('e2e-approval-cancel', () =>
    e2eCall(() => ({ cancelled: e2eKeys.cancelApproval() })));
  handle('e2e-approval-approve', (payload, shortCode) =>
    strArg(payload, 8192) && strArg(shortCode, 32)
      ? e2eCall(uid =>
          e2eKeys.approveRequest(uid, payload, shortCode))
      : { ok: false, error: 'Cole o pedido do outro '
          + 'aparelho e confira o código curto.' });
  handle('e2e-approval-complete', payload =>
    strArg(payload, 8192)
      ? e2eCall(uid =>
          ({ status: e2eKeys.completeApproval(uid, payload) }))
      : { ok: false, error: 'Cole a resposta do outro aparelho.' });
  const ytmArg = (v, max) => strArg(v, max || 500) || '';
  const ytmCount = n => Math.max(1,
    Math.min(100, Number(n) || 20));
  handle('ytm-search', (q, n) =>
    ytm.searchSongs(ytmArg(q), ytmCount(n)));
  handle('ytm-albums', (q, n) =>
    ytm.searchAlbums(ytmArg(q), ytmCount(n)));
  handle('ytm-playlists', (q, n) =>
    ytm.searchPlaylists(ytmArg(q), ytmCount(n)));
  handle('ytm-suggest', q => ytm.suggestions(ytmArg(q, 200)));
  handle('ytm-radio', (id, artist) =>
    ytm.radio(ytmArg(id, 200), ytmArg(artist)));
  handle('ytm-artist', id => ytm.artistPage(ytmArg(id, 200)));
  handle('ytm-collection', id =>
    ytm.collectionPage(ytmArg(id, 200)));
  handle('ytm-discography', (id, params) =>
    ytm.discography(ytmArg(id, 200), ytmArg(params, 4096)));
  /* Corrida de fontes: classe de rede em lista fechada,
     sem id de faixa/titulo/URL em metrica ou saude. */
  const ytmNet = net => ['weak', 'slow', 'normal', 'fast']
    .includes(net) ? net : 'normal';
  handle('ytm-resolve', (id, net, weak) =>
    ytm.resolve(ytmArg(id, 200),
      { net: ytmNet(net), weak: !!weak }));
  handle('ytm-resolve-early', (id, net, weak) =>
    ytm.resolveEarly(ytmArg(id, 200),
      { net: ytmNet(net), weak: !!weak }));
  handle('ytm-prewarm', net =>
    ytm.prewarm({ net: ytmNet(net) }));
  handle('ytm-report', ev => {
    if (!ev || typeof ev !== 'object'
        || jsonSize(ev) > 1024) return false;
    return ytm.recordOutcome({
      source: ytmArg(ev.source, 32), net: ytmNet(ev.net),
      ok: !!ev.ok, swap: !!ev.swap,
      ms: Math.max(0, Math.min(60000, Number(ev.ms) || 0)),
      kind: ytmArg(ev.kind, 32),
      qualityKbps: Math.max(0,
        Math.min(999, Number(ev.qualityKbps) || 0)),
    });
  });
  handle('download-start', job =>
    jsonSize(job) > 256 * 1024
      ? { ok: false, error: 'pedido grande demais' }
      : startDownload(job));
  handle('download-delete', (file, scope) => {
    try {
      const name = path.basename(strArg(file, 500) || '');
      if (!name) return false;
      fs.rmSync(path.join(
        downloadsDir(strArg(scope, 200) || ''), name),
        { force: true });
      fs.rmSync(path.join(
        downloadsDir(strArg(scope, 200) || ''),
        name + '.part'), { force: true });
      /* Legado sem escopo, mesmo nome. */
      fs.rmSync(path.join(downloadsBase(), name),
        { force: true });
      return true;
    } catch (e) { return false; }
  });
  handle('download-pause', (id, scope) =>
    pauseDownload(strArg(id, 300) || '',
      strArg(scope, 200) || ''));
  handle('download-resume', (id, scope) =>
    resumeDownload(strArg(id, 300) || '',
      strArg(scope, 200) || ''));
  handle('download-cancel', (id, scope) =>
    cancelDownload(strArg(id, 300) || '',
      strArg(scope, 200) || ''));
  handle('download-from-precache', job =>
    jsonSize(job) > 16 * 1024
      ? { ok: false, error: 'pedido grande demais' }
      : downloadFromPrecache(job));
  handle('disk-free', () => diskFree());
  handle('precache-get', (id, scope, profileId) =>
    precacheLookup(strArg(id, 64) || '',
      strArg(scope, 200) || '',
      strArg(profileId, 200) || '', true));
  handle('precache-put', job =>
    jsonSize(job) > 64 * 1024
      ? { ok: false, error: 'pedido grande demais' }
      : precachePut(job));
  handle('precache-drop', (id, scope, profileId) =>
    precacheDrop(strArg(id, 64) || '',
      strArg(scope, 200) || '',
      strArg(profileId, 200) || ''));
  handle('download-clear', scope => {
    try {
      const clean = strArg(scope, 200) || '';
      if (clean) {
        fs.rmSync(downloadsDir(clean),
          { recursive: true, force: true });
        fs.rmSync(precacheScopeDir(clean),
          { recursive: true, force: true });
        /* Clear da conta tambem tira arquivo legado da raiz,
           sem tocar nos diretorios de outras identidades. */
        if (clean.startsWith('uid:')) {
          fs.readdirSync(downloadsBase(),
            { withFileTypes: true }).forEach(e => {
            if (e.isFile())
              fs.rmSync(path.join(downloadsBase(), e.name),
                { force: true });
          });
        }
      } else {
        fs.rmSync(downloadsBase(),
          { recursive: true, force: true });
      }
      return true;
    } catch (e) { return false; }
  });

  /* Importar playlist: renderer manda so provedor/tipo/id
     ja validados; o endereco buscado e o plano fixo do
     features.js, nunca a URL colada pela pessoa. */
  handle('playlist-import-fetch', async (provider, kind, id) => {
    const prov = strArg(provider, 24) || '';
    const kd = strArg(kind, 24) || '';
    const pid = strArg(id, 80) || '';
    const valid = (prov === 'spotify'
        && ['playlist', 'album'].includes(kd)
        && /^[A-Za-z0-9]{16,30}$/.test(pid))
      || (prov === 'youtube' && kd === 'playlist'
        && /^[A-Za-z0-9_-]{10,64}$/.test(pid)
        && !['WL', 'LL', 'LM'].includes(pid));
    if (!valid) return { ok: false, reason: 'invalid' };
    const plan = LilFeatures.playlistFetchPlan(
      { ok: true, provider: prov, kind: kd, id: pid });
    if (!plan) return { ok: false, reason: 'invalid' };
    const r = await fetchPublicTextResult(plan.url,
      4 * 1024 * 1024, 20000);
    if (r.text) return { ok: true, text: r.text };
    const reason = r.status === 401 || r.status === 403
      ? 'youtube-private'
      : r.status === 404 || r.status === 410 ? 'not-found'
      : 'network';
    return { ok: false, reason };
  });
  /* Guia EPG (XMLTV) declarado pela lista de canais: https
     publico sem credencial/host privado, teto de 8 MB. */
  handle('epg-guide-fetch', async rawUrl => {
    const u = parseHttpUrl(strArg(rawUrl, 2048) || '',
      { httpsOnly: true });
    if (!u) return { ok: false };
    const text = await fetchPublicText(u.href,
      8 * 1024 * 1024, 25000);
    return text ? { ok: true, text } : { ok: false };
  });
  handle('open-external', url =>
    openExternalHttps(strArg(url, 4096) || ''));
  handle('app-version', () => app.getVersion());
  /* Hostname pro preload (sandbox nao deixa modulo os
     la; sem isso a ponte morre e o app abre preto). */
  ipcMain.on('device-name-sync', e => {
    e.returnValue = isMainSender(e)
      ? String(os.hostname() || '').slice(0, 48) : '';
  });
  /* Diagnostico (Ajustes): so estado e numeros. Nunca
     e-mail, UID, token, URL do broker ou caminho pessoal. */

/* Debug opt-in + correcoes rapidas (config allowlist).
   Estado local no userData; envio sem conta/token ao broker
   ja configurado. O servidor guarda no KV DEBUG_KV; sem
   esse binding responde 503 e a fila fica guardada aqui.
   Toque manual fura a espera entre tentativas e o ultimo
   codigo HTTP volta pra tela dizer o motivo. Patch nunca e
   codigo: asset da Latest conferido por SHA-256 da API. */
function debugRemoteFile() {
  return path.join(app.getPath('userData'), 'debug-remote.json');
}
function debugRemoteLoad() {
  try {
    const o = JSON.parse(fs.readFileSync(debugRemoteFile(), 'utf8'));
    return { optin: !!o.optin,
      queue: Array.isArray(o.queue) ? o.queue.slice(0, 20) : [],
      failures: Number(o.failures) || 0,
      lastStatus: Number(o.lastStatus) || 0,
      nextTry: Number(o.nextTry) || 0,
      patchAt: Number(o.patchAt) || 0,
      patchRaw: String(o.patchRaw || ''),
      patchDigest: String(o.patchDigest || '') };
  } catch (e) {
    return { optin: false, queue: [], failures: 0,
      lastStatus: 0, nextTry: 0,
      patchAt: 0, patchRaw: '', patchDigest: '' };
  }
}
function debugRemoteSave(st) {
  try { fs.writeFileSync(debugRemoteFile(), JSON.stringify(st),
    { mode: 0o600 }); } catch (e) {}
}
function debugRemotePatch(st) {
  try {
    if (st.patchRaw && crypto.createHash('sha256')
        .update(st.patchRaw).digest('hex') === st.patchDigest) {
      const c = DebugRemote.parsePatch(JSON.parse(st.patchRaw),
        app.getVersion(), Date.now());
      if (c) return c;
    }
  } catch (e) {}
  return { ...DebugRemote.DEFAULTS };
}
async function debugRemoteFlush(force) {
  const st = debugRemoteLoad();
  if (!st.optin || (!force && Date.now() < st.nextTry))
    return { sent: 0, status: st.lastStatus || 0,
      queued: st.queue.length };
  const cfg = loadConfig();
  const base = String(cfg.googleAuthBrokerUrl || '')
    .replace(/\/+$/, '');
  if (!/^https:\/\//.test(base))
    return { sent: 0, status: 0, queued: st.queue.length };
  let sent = 0;
  let status = 0;
  while (st.queue.length) {
    try {
      const r = await netFetch(base + '/debug/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
          'User-Agent': 'LilHub-Debug' },
        body: st.queue[st.queue.length - 1] });
      status = r.status;
      if (!r.ok) break;
      st.queue.pop(); sent++;
    } catch (e) { status = 0; break; }
  }
  st.failures = sent ? 0 : st.failures + 1;
  st.lastStatus = !st.queue.length && sent ? 202 : status;
  st.nextTry = st.queue.length
    ? Date.now() + Math.min(6 * 3600000,
        60000 << Math.min(8, st.failures)) : 0;
  debugRemoteSave(st);
  return { sent, status: st.lastStatus,
    queued: st.queue.length };
}
async function debugRemoteRefresh(force) {
  const st = debugRemoteLoad();
  if (!force && Date.now() - st.patchAt < 6 * 3600000)
    return debugRemotePatch(st);
  st.patchAt = Date.now(); debugRemoteSave(st);
  try {
    const r = await netFetch('https://api.github.com/repos/'
      + UPDATE_REPO + '/releases/latest', {
      headers: { 'User-Agent': UA,
        Accept: 'application/vnd.github+json' } });
    if (!r.ok) return debugRemotePatch(st);
    const rel = await r.json();
    if (rel.draft || rel.prerelease) return debugRemotePatch(st);
    const asset = (rel.assets || []).find(a =>
      a.name === 'droppi-remote-config.json'
      || a.name === 'lil-hub-remote-config.json');
    const url = asset && parseHttpUrl(asset.browser_download_url,
      { httpsOnly: true, hosts: GITHUB_HOSTS });
    if (!url || !(asset.size > 0) || asset.size > 65536
        || !/^sha256:[0-9a-f]{64}$/.test(String(asset.digest || '')))
      return debugRemotePatch(st);
    const ar = await netFetch(url.href,
      { headers: { 'User-Agent': UA } });
    if (!ar.ok) return debugRemotePatch(st);
    const raw = await ar.text();
    if (Buffer.byteLength(raw) !== asset.size
        || crypto.createHash('sha256').update(raw).digest('hex')
          !== asset.digest.slice(7))
      return debugRemotePatch(st);
    const candidate = DebugRemote.parsePatch(JSON.parse(raw),
      app.getVersion(), Date.now());
    const chosen = DebugRemote.choosePatch(candidate,
      debugRemotePatch(st), app.getVersion(), Date.now());
    if (!candidate || chosen !== candidate)
      return debugRemotePatch(st);
    st.patchRaw = raw;
    st.patchDigest = crypto.createHash('sha256')
      .update(raw).digest('hex');
    debugRemoteSave(st);
    return candidate;
  } catch (e) { return debugRemotePatch(st); }
}
  handle('debug-remote-state', async force => {
    const st = debugRemoteLoad();
    const patch = await debugRemoteRefresh(!!force);
    return { optin: st.optin, queued: st.queue.length,
      patchId: patch.patchId, notice: patch.notice,
      minSupportedVersion: patch.minSupportedVersion,
      sourceProbeTimeoutMs: patch.sourceProbeTimeoutMs };
  });
  handle('debug-remote-set', async on => {
    const st = debugRemoteLoad();
    st.optin = !!on;
    if (!st.optin) st.queue = [];
    debugRemoteSave(st);
    if (st.optin) debugRemoteFlush(true).catch(() => {});
    return { optin: st.optin, queued: st.queue.length };
  });
  handle('debug-remote-enqueue', async input => {
    const st = debugRemoteLoad();
    if (!st.optin || !input || typeof input !== 'object')
      return { queued: st.queue.length };
    const ev = DebugRemote.eventJson(String(input.kind || ''),
      String(input.code || ''), String(input.fingerprint || ''),
      app.getVersion(), Date.now());
    st.queue = DebugRemote.pushQueue(st.queue, ev);
    debugRemoteSave(st);
    debugRemoteFlush().catch(() => {});
    return { queued: st.queue.length };
  });
  /* Botao manual: force fura o backoff (antes caia na
     espera de ate 6h e parecia que nao enviava). */
  handle('debug-remote-flush', async () =>
    debugRemoteFlush(true));
  handle('diagnostics', async () => {
    const st = firebase.state();
    let disk = null;
    try {
      const s = fs.statfsSync(app.getPath('userData'));
      disk = { freeBytes: Number(s.bavail) * Number(s.bsize),
        totalBytes: Number(s.blocks) * Number(s.bsize) };
    } catch (e) {}
    let httpCacheBytes = null;
    try {
      httpCacheBytes = await session.defaultSession.getCacheSize();
    } catch (e) {}
    return { version: app.getVersion(),
      platform: process.platform, arch: process.arch,
      electron: process.versions.electron || '',
      chrome: process.versions.chrome || '',
      node: process.versions.node || '',
      account: { configured: !!st.configured,
        logged: !!st.logged,
        provider: st.provider === 'google' ? 'google'
          : st.provider ? 'email' : '' },
      /* So o modo de guarda da sessao, sem nenhum segredo. */
      session: { storage: st.sessionStorage || '',
        warningCode: st.sessionWarningCode || '' },
      broker: { configured: !!st.configured,
        googleReady: !!st.googleReady,
        pending: String(st.googlePending || '') },
      mpris: mpris.status(), disk, httpCacheBytes };
  });
  /* Limpeza segura: so o cache HTTP do Chromium. Nao toca
     em cookies, localStorage, sessao, downloads ou dados
     (clearStorageData nunca e chamado aqui). */
  handle('diag-clear-http-cache', async () => {
    try {
      await session.defaultSession.clearCache();
      return true;
    } catch (e) { return false; }
  });
  handle('update-check', () => checkUpdate());
  handle('update-download', () => downloadUpdate());
  handle('update-cancel', () => cancelUpdateDownload());
  /* MPRIS: renderer manda o estado efetivo (local/seguidor);
     comandos do widget voltam pra ele decidir local x remoto.
     Raise/Quit sao do processo principal. */
  /* DLNA: renderer so manda id da TV descoberta, fonte
     atual e posicao; URL assinada/headers ficam no main
     (proxy), controle da TV nunca volta pra tela. */
  handle('dlna-discover', async () => {
    try { return { ok: true, renderers: await dlnaDiscover() }; }
    catch (e) {
      return { ok: false, renderers: [],
        error: 'Não consegui procurar TVs na rede.' };
    }
  });
  handle('dlna-cast', async input => {
    if (!input || typeof input !== 'object'
        || Array.isArray(input) || jsonSize(input) > 16384
        || !strArg(String(input.rendererId || ''), 64)
        || !strArg(String(input.url || ''), 8192))
      return { ok: false,
        error: 'Não consegui transmitir agora.' };
    return dlnaCastStart(input);
  });
  handle('dlna-control', async (action, value) => {
    if (!strArg(String(action || ''), 20))
      return { ok: false, error: 'Comando não reconhecido.' };
    return dlnaControl(action,
      typeof value === 'number' || typeof value === 'boolean'
        ? value : 0);
  });
  handle('mpris-state', (state, seeked) => {
    if (state != null
        && (typeof state !== 'object' || Array.isArray(state)
          || jsonSize(state) > 8192))
      return false;
    const clean = state ? {
      songId: strArg(String(state.songId || ''), 200) || '',
      title: strArg(String(state.title || ''), 500) || '',
      artist: strArg(String(state.artist || ''), 500) || '',
      album: strArg(String(state.album || ''), 500) || '',
      artUrl: strArg(String(state.artUrl || ''), 2048) || '',
      durationMs: Math.max(0,
        Math.min(86400000, Number(state.durationMs) || 0)),
      positionMs: Math.max(0,
        Math.min(86400000, Number(state.positionMs) || 0)),
      playing: !!state.playing,
      canNext: state.canNext !== false,
      canPrevious: state.canPrevious !== false,
      volume: Math.max(0, Math.min(1,
        Number(state.volume) || 0)),
      loopStatus: ['None', 'Track', 'Playlist'].includes(
        state.loopStatus) ? state.loopStatus : 'None',
      shuffle: !!state.shuffle,
    } : null;
    mpris.setState(clean && clean.songId ? clean : null,
      { seeked: !!seeked });
    return true;
  });
}

const mpris = new MprisService(cmd => {
  if (cmd.type === 'raise') {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    return;
  }
  if (cmd.type === 'quit') { app.quit(); return; }
  send('mpris-command', cmd);
});

/* Proxy de midia (musica/clipe e video/TV): mesma origem
   pro WebAudio/hls.js, Range funcionando e os headers que
   a fonte pediu (Referer/Origin/UA/X-* limpos em
   features.js) aplicados aqui, porque a pagina nao
   consegue manda-los. Playlist HLS e reescrita: variante,
   segmento, chave e legenda (URI=) voltam pelo mesmo
   proxy com os mesmos headers, resolvidos contra a URL
   final (pos-redirect). Playlist ao vivo nunca cacheia.
   k=probe fareja o tipo (HLS sem extensao/DASH/arquivo)
   com Range curto (bytes=0-8191) e timeout total de 5s
   incluindo a leitura do corpo: mirror morto (timeout/
   403/HTML) vira X-Lil-Kind dead pro player pular na
   hora, sem baixar o arquivo inteiro no farejo.
   k=hls exige playlist de verdade e
   barra DRM SAMPLE-AES/FairPlay com 451 honesto.
   Servidor que ignora Range (200 com o arquivo inteiro)
   fazia o Chromium voltar pro comeco no seek e na
   retomada do Continuar: aqui o corpo e fatiado no plano
   de LilFeatures.rangeSlicePlan e a resposta vira 206. */
function sliceMediaStream(body, plan) {
  const reader = body.getReader();
  let skip = plan.start;
  let left = plan.end >= plan.start
    ? plan.end - plan.start + 1 : Infinity;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (left > 0) {
          const { done, value } = await reader.read();
          if (done) { controller.close(); return; }
          let chunk = value;
          if (skip > 0) {
            if (chunk.byteLength <= skip) {
              skip -= chunk.byteLength;
              continue;
            }
            chunk = chunk.subarray(skip);
            skip = 0;
          }
          if (chunk.byteLength > left)
            chunk = chunk.subarray(0, left);
          left -= chunk.byteLength;
          controller.enqueue(chunk);
          if (left <= 0) {
            try { await reader.cancel(); } catch (e) {}
            controller.close();
          }
          return;
        }
        controller.close();
      } catch (e) {
        try { controller.error(e); } catch (err) {}
      }
    },
    cancel() {
      return reader.cancel().catch(() => {});
    },
  });
}
/* ---------- MKV no PC: ffmpeg -> HLS local ----------
   O Chromium do Electron nao abre o conteiner Matroska
   no <video> (e o audio AC3/DTS e o video HEVC de muito
   MKV tambem nao tocam). Fonte .mkv nao vai mais direto
   pro elemento: o main roda o ffmpeg do sistema, remuxa
   o video (transcodifica so se nao for H.264), passa o
   audio pra AAC e serve HLS local pelo lhmedia. Sem
   ffmpeg no PC, responde 501 e o player pula pra outra
   fonte com aviso honesto. URL/headers da fonte nunca
   vao pra tela/log; sessao e hash opaco. */
const { spawn } = require('child_process');
const mkvSessions = new Map();
let ffmpegPathCache = null;
async function findFfmpeg() {
  if (ffmpegPathCache !== null) return ffmpegPathCache;
  const names = process.platform === 'win32'
    ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg'];
  for (const n of names) {
    const r = await execFileQuiet(n, ['-version'], 5000);
    if (r.ok) { ffmpegPathCache = n; return n; }
  }
  ffmpegPathCache = '';
  return '';
}
function mkvKill(sess) {
  if (sess && sess.proc && !sess.proc.killed) {
    try { sess.proc.kill('SIGKILL'); } catch (e) {}
  }
  if (sess && sess.dir) {
    try {
      fs.rmSync(sess.dir, { recursive: true, force: true });
    } catch (e) {}
  }
}
/* Opcoes de entrada HTTP do ffmpeg/ffprobe: a fonte RD+
   redireciona (Torrentio -> Real-Debrid) e a conexao pode
   cair no meio; reconnect + rw_timeout evitam a conversao
   morrer calada esperando rede pra sempre. */
const MKV_HTTP_INPUT = ['-reconnect', '1',
  '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
  '-rw_timeout', '15000000'];
async function mkvProbeCodecs(target, headers) {
  /* ffprobe decide copy x transcode; sem ffprobe, assume
     o pior (transcodifica video, audio AAC): toca igual,
     so usa mais CPU. Analise limitada (2s/2MiB) e timeout
     de 12s: no padrao o probe remoto comia ate 20s antes
     de o ffmpeg comecar e a playlist estourava o timeout
     do player. */
  const hdr = Object.entries(headers)
    .map(([k, v]) => k + ': '
      + String(v).replace(/[\r\n]/g, '')).join('\r\n');
  const args = ['-v', 'error', '-protocol_whitelist',
    'http,https,tcp,tls,crypto',
    '-analyzeduration', '2000000',
    '-probesize', '2097152', ...MKV_HTTP_INPUT];
  if (hdr) args.push('-headers', hdr + '\r\n');
  args.push('-show_entries',
    'stream=codec_type,codec_name,pix_fmt,profile',
    '-of', 'json=c=1', target);
  const r = await execFileQuiet(
    process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
    args, 12000);
  const out = { video: '', audio: '', pixFmt: '',
    profile: '' };
  if (!r.ok) return out;
  try {
    const streams = JSON.parse(r.stdout).streams || [];
    for (const s of streams) {
      if (s.codec_type === 'video' && !out.video) {
        out.video = String(s.codec_name || '');
        out.pixFmt = String(s.pix_fmt || '');
        out.profile = String(s.profile || '');
      } else if (s.codec_type === 'audio' && !out.audio) {
        out.audio = String(s.codec_name || '');
      }
    }
  } catch (e) {}
  return out;
}
/* Preflight da fonte MKV: GET de 1 byte seguindo o redirect
   (Torrentio -> RD) pra descobrir a URL final e se o que
   vem e video de verdade, antes de gastar probe+ffmpeg.
   Erro HTTP ou pagina de erro (texto/html/json) vira erro
   claro; arquivo de video minusculo e o placeholder de
   "ainda baixando" do debrid (409). Falha de rede no
   preflight nao quebra fonte que funcionava: cai pra URL
   original e o ffmpeg tenta do jeito antigo. URL/headers
   nunca vao pra log/tela. */
async function mkvPreflight(target, asked, ua) {
  const headers = { 'User-Agent': ua || UA, ...(asked || {}),
    Range: 'bytes=0-0' };
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 15000);
  let r;
  try {
    r = await netFetch(target, { headers,
      redirect: 'follow', signal: ctl.signal });
  } catch (e) {
    return { url: target, fallback: true };
  } finally { clearTimeout(to); }
  const type = String(r.headers.get('content-type') || '')
    .toLowerCase();
  /* Tamanho total: Content-Range no 206; Content-Length so
     vale no 200 (Range ignorado, arquivo inteiro). */
  let total = NaN;
  const cr = /\/(\d+)\s*$/
    .exec(String(r.headers.get('content-range') || ''));
  if (cr) total = Number(cr[1]);
  else if (r.status === 200)
    total = Number(r.headers.get('content-length'));
  try { await r.body?.cancel(); } catch (e) {}
  if (r.status === 202)
    return { status: 409, body: 'ainda baixando' };
  if (!r.ok) return { status: 502, body: 'fonte indisponivel' };
  if (/^(text\/|application\/json)/.test(type)
      && !/mpegurl/.test(type))
    return { status: 502, body: 'fonte nao e video' };
  /* Playlist HLS (HEVC) e pequena por natureza: nao e
     placeholder de debrid. */
  const looksPlaylist = /mpegurl/.test(type)
    || /\.m3u8?(?:$|[?#])/.test(
      String(r.url || target).toLowerCase());
  if (!looksPlaylist
      && Number.isFinite(total) && total < 8 * 1024 * 1024)
    return { status: 409, body: 'ainda baixando' };
  const finalUrl = r.url ? parseHttpUrl(r.url) : null;
  if (r.url && !finalUrl)
    return { status: 502, body: 'fonte invalida' };
  return { url: finalUrl ? finalUrl.href : target };
}
function mkvKey(target, asked) {
  return crypto.createHash('sha256')
    .update(target + '\n' + JSON.stringify(asked || {}))
    .digest('hex').slice(0, 24);
}
async function mkvSession(target, asked, ua, inputUrl, opts) {
  /* A chave e da URL pedida (estavel entre retries do
     player); a entrada do ffmpeg pode ser a URL final do
     redirect resolvida no preflight. */
  const key = mkvKey(target, asked);
  const old = mkvSessions.get(key);
  if (old && !old.dead && !(opts && opts.fresh)) {
    old.usedAt = Date.now(); return old;
  }
  if (old) { mkvKill(old); mkvSessions.delete(key); }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) return null;
  /* No maximo 2 conversoes vivas: a mais antiga morre. */
  while (mkvSessions.size >= 2) {
    const first = mkvSessions.entries().next().value;
    mkvKill(first[1]);
    mkvSessions.delete(first[0]);
  }
  const dir = path.join(app.getPath('userData'),
    'mkv-hls', key);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const headers = { 'User-Agent': ua || UA, ...(asked || {}) };
  const input = inputUrl || target;
  const codecs = await mkvProbeCodecs(input, headers);
  const hdr = Object.entries(headers)
    .map(([k, v]) => k + ': '
      + String(v).replace(/[\r\n]/g, '')).join('\r\n');
  const args = ['-hide_banner', '-loglevel', 'error',
    '-protocol_whitelist', 'http,https,tcp,tls,crypto',
    '-analyzeduration', '2000000',
    '-probesize', '2097152', ...MKV_HTTP_INPUT,
    '-headers', hdr + '\r\n', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?'];
  /* Copy so H.264 8-bit: Hi10P/10-bit (yuv420p10le) copia
     "com sucesso" mas o Chromium nao decodifica e a tela
     fica preta; esse transcodifica pra yuv420p. */
  if (codecs.video === 'h264'
      && codecs.pixFmt === 'yuv420p')
    args.push('-c:v', 'copy');
  else args.push('-c:v', 'libx264', '-preset', 'superfast',
    '-crf', '23', '-pix_fmt', 'yuv420p',
    /* Keyframe a cada 4s: sem isso o corte do HLS espera o
       GOP padrao (~10s) e o primeiro segmento demora. */
    '-force_key_frames', 'expr:gte(t,n_forced*4)');
  if (codecs.audio === 'aac') args.push('-c:a', 'copy');
  else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  args.push('-f', 'hls', '-hls_time', '4',
    '-hls_list_size', '0', '-hls_playlist_type', 'event',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'),
    path.join(dir, 'index.m3u8'));
  const proc = spawn(ffmpeg, args,
    { stdio: ['ignore', 'ignore', 'ignore'] });
  const sess = { key, dir, proc, dead: false,
    usedAt: Date.now() };
  proc.on('exit', () => { sess.dead = true; });
  proc.on('error', () => { sess.dead = true; });
  mkvSessions.set(key, sess);
  return sess;
}
async function mkvWaitPlaylist(sess, timeoutMs) {
  const file = path.join(sess.dir, 'index.m3u8');
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes('.ts')) return text;
    } catch (e) {}
    if (sess.dead) return '';
    await new Promise(r => setTimeout(r, 300));
  }
  return '';
}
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
      const sensitive = u.searchParams.get('s') === '1';
      const asked = LilFeatures.parseMediaProxyHeaders(
        u.searchParams.get('h') || '', sensitive);
      const kindHint = u.searchParams.get('k') || '';
      /* Segmento do MKV convertido: arquivo local da
         sessao (nome validado, sem sair da pasta). */
      if (kindHint === 'mkvseg') {
        const sess = mkvSessions.get(
          String(u.searchParams.get('sess') || ''));
        const file = String(u.searchParams.get('f') || '');
        if (!sess || !/^seg\d{5}\.ts$/.test(file))
          return new Response('bad', { status: 404 });
        sess.usedAt = Date.now();
        try {
          const buf = fs.readFileSync(
            path.join(sess.dir, file));
          return new Response(buf, { status: 200, headers: {
            'Content-Type': 'video/mp2t',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'private, max-age=3600' } });
        } catch (e) {
          return new Response('bad', { status: 404 });
        }
      }
      if (kindHint === 'mkv') {
        const mkvError = (status, body) => new Response(body,
          { status, headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store' } });
        /* Sessao viva reaproveita direto (retry do player
           nao refaz preflight nem conversao); senao resolve
           o redirect antes e so converte o que e video. */
        const cached = mkvSessions.get(
          mkvKey(target.href, asked));
        let sess = cached && !cached.dead ? cached : null;
        if (!sess) {
          const pre = await mkvPreflight(
            target.href, asked, ua);
          if (!pre.url) return mkvError(pre.status, pre.body);
          sess = await mkvSession(
            target.href, asked, ua, pre.url);
        }
        if (!sess) return mkvError(501, 'sem ffmpeg');
        sess.usedAt = Date.now();
        let text = await mkvWaitPlaylist(sess, 45000);
        if (!text && sess.dead) {
          /* Morreu antes da playlist (link expirou, rede
             caiu): um segundo resolve fresco antes de
             desistir da fonte. */
          const pre = await mkvPreflight(
            target.href, asked, ua);
          if (!pre.url) return mkvError(pre.status, pre.body);
          const retry = await mkvSession(target.href, asked,
            ua, pre.url, { fresh: true });
          if (retry) {
            sess = retry;
            text = await mkvWaitPlaylist(sess, 45000);
          }
        }
        if (!text) return mkvError(502, 'conversao falhou');
        const body = text.replace(/^(seg\d{5}\.ts)$/gm,
          'lhmedia://s/?k=mkvseg&sess=' + sess.key
            + '&f=$1');
        return new Response(body, { status: 200, headers: {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store' } });
      }
      const headers = { 'User-Agent': ua || UA,
        Accept: '*/*', ...(asked || {}) };
      const range = req.headers.get('range');
      const probe = kindHint === 'probe';
      /* Probe pede so o comeco: sem Range, mirror MP4 sem
         extensao fazia o main buscar o arquivo inteiro
         (e mirror morto segurava o farejo). Range do
         cliente vale pro resto (seek/retomada). */
      if (probe) headers.Range = 'bytes=0-8191';
      else if (range)
        headers.Range = String(range).slice(0, 120);
      /* Abort do cliente (troca de faixa/fonte) propaga pra
         rede. Probe: timeout TOTAL de 5s, headers + leitura
         do corpo. Resto: 20s so ate a resposta comecar,
         corpo de stream nao tem teto aqui. */
      const ctl = new AbortController();
      const onAbort = () => ctl.abort();
      if (req.signal) {
        if (req.signal.aborted) ctl.abort();
        else req.signal.addEventListener('abort', onAbort,
          { once: true });
      }
      const probeDeadline = Date.now() + 5000;
      const to = setTimeout(() => ctl.abort(),
        probe ? 5000 : 20000);
      let r;
      try {
        r = await netFetch(target.href, { headers, redirect: 'follow',
          signal: ctl.signal });
      } catch (e) {
        clearTimeout(to);
        if (!probe) throw e;
        /* Timeout/rede no probe = fonte morta provada:
           o player pula pro proximo mirror na hora. */
        return new Response('probe', { status: 504,
          headers: { 'Access-Control-Allow-Origin': '*',
            'X-Lil-Kind': 'dead',
            'X-Lil-Upstream-Status': '0',
            'Cache-Control': 'no-store' } });
      }
      if (!probe) clearTimeout(to);
      const finalUrl = r.url || target.href;
      const type = String(r.headers.get('content-type') || '');
      const out = new Headers();
      out.set('Access-Control-Allow-Origin', '*');
      out.set('X-Lil-Upstream-Status', String(r.status));
      if (!r.ok) {
        try { await r.body?.cancel(); } catch (e) {}
        clearTimeout(to);
        if (probe) {
          out.set('X-Lil-Kind', 'dead');
          if (r.status === 451) out.set('X-Lil-Drm', 'drm');
        }
        out.set('Cache-Control', 'no-store');
        return new Response('upstream', { status: r.status,
          headers: out });
      }
      /* Farejo: so o comeco (Range curto), com o mesmo
         prazo total na leitura: corpo que trava no meio
         nao segura o player. Assinatura provada (ftyp/
         EBML/HTML) encerra a leitura na hora; playlist
         coleta ate 8KiB pra conferir DRM. Servidor que
         ignora Range e manda chunk gigante e fatiado
         aqui e cancelado, nunca baixado inteiro. */
      if (probe) {
        let headBytes = new Uint8Array(0);
        let sawBody = false, readFailed = false;
        try {
          const reader = r.body && r.body.getReader();
          if (reader) {
            sawBody = true;
            while (headBytes.length < 8192) {
              const leftMs = probeDeadline - Date.now();
              if (leftMs <= 0) { readFailed = true; break; }
              let timer = 0;
              const chunk = await Promise.race([
                reader.read(),
                new Promise(res => {
                  timer = setTimeout(() => res(null), leftMs);
                })]);
              clearTimeout(timer);
              if (!chunk) { readFailed = true; break; }
              if (chunk.done) break;
              const value = chunk.value
                || new Uint8Array(0);
              const take = value.subarray(
                0, 8192 - headBytes.length);
              const merged = new Uint8Array(
                headBytes.length + take.length);
              merged.set(headBytes);
              merged.set(take, headBytes.length);
              headBytes = merged;
              const sig = LilFeatures
                .playlistKindFromContent('', headBytes);
              if (sig === 'file' || sig === 'mkv'
                  || sig === 'dead') break;
            }
            try { await reader.cancel(); } catch (e) {}
          }
        } catch (e) { readFailed = true; }
        finally { clearTimeout(to); }
        const head = new TextDecoder().decode(headBytes);
        let kind = LilFeatures
          .playlistKindFromContent(type, headBytes);
        if (readFailed || (sawBody && !headBytes.length))
          kind = 'dead';
        out.set('Content-Type', type || 'application/octet-stream');
        out.set('X-Lil-Kind', kind);
        if (kind === 'hls' && LilFeatures.hlsDrmKind(head))
          out.set('X-Lil-Drm', 'drm');
        if (kind === 'dash' && LilFeatures.dashDrmKind(head))
          out.set('X-Lil-Drm', 'drm');
        out.set('Cache-Control', 'no-store');
        return new Response('', { status: 200, headers: out });
      }
      let pathname = '';
      try { pathname = new URL(finalUrl).pathname; }
      catch (e) {}
      const looksHls = kindHint === 'hls'
        || /mpegurl/i.test(type)
        || /\.m3u8?$/i.test(pathname)
        || /\/m3u8\//i.test(pathname);
      if (looksHls) {
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 4 * 1024 * 1024) {
          out.set('Cache-Control', 'no-store');
          return new Response('playlist grande demais',
            { status: 502, headers: out });
        }
        const text = buf.toString('utf8');
        if (!/^\ufeff?\s*#EXTM3U/.test(text)) {
          /* Pediram HLS e veio outra coisa (erro em HTML,
             arquivo, DASH): nao finge playlist. Com dica
             k=hls vira erro pra fonte cair pra proxima;
             sem dica, devolve os bytes como vieram. */
          if (kindHint === 'hls') {
            const kind = LilFeatures
              .playlistKindFromContent(type, text.slice(0, 8192));
            out.set('X-Lil-Kind', kind);
            out.set('Cache-Control', 'no-store');
            return new Response('nao e playlist HLS',
              { status: 502, headers: out });
          }
          if (type) out.set('Content-Type', type);
          out.set('Content-Length', String(buf.length));
          out.set('Cache-Control', 'private, max-age=3600');
          return new Response(buf, { status: r.status,
            headers: out });
        }
        if (LilFeatures.hlsDrmKind(text)) {
          out.set('X-Lil-Drm', 'drm');
          out.set('Cache-Control', 'no-store');
          return new Response('protegido por DRM',
            { status: 451, headers: out });
        }
        const body = LilFeatures.rewriteHlsPlaylist(
          text, finalUrl, (abs, role) =>
            LilFeatures.mediaProxyUrl(abs, asked,
              role === 'playlist'
                || LilFeatures.streamKind(abs) === 'hls'
                ? 'hls' : '', sensitive));
        out.set('Content-Type',
          'application/vnd.apple.mpegurl');
        out.set('Content-Length',
          String(Buffer.byteLength(body)));
        /* Ao vivo muda toda hora: cache de 1h aqui
           congelava o canal no mesmo trecho. */
        out.set('Cache-Control', 'no-store');
        return new Response(body, { status: 200,
          headers: out });
      }
      const typeOut = r.headers.get('content-type');
      if (typeOut) out.set('content-type', typeOut);
      /* Range pedido e ignorado pelo servidor (200 inteiro):
         fatia aqui e responde 206, senao seek/retomada de
         arquivo voltam pro comeco no Chromium. */
      const plan = range && kindHint !== 'probe' && r.body
        ? LilFeatures.rangeSlicePlan(range, r.status,
            r.headers.get('content-length'))
        : null;
      if (plan && plan.action === 'unsatisfiable') {
        try { await r.body.cancel(); } catch (e) {}
        out.set('Content-Range', 'bytes */' + plan.total);
        out.set('Cache-Control', 'no-store');
        return new Response('range fora do arquivo',
          { status: 416, headers: out });
      }
      if (plan && plan.action === 'slice') {
        out.set('Accept-Ranges', 'bytes');
        out.set('Content-Range', 'bytes ' + plan.start
          + '-' + plan.end + '/' + (plan.total || '*'));
        if (plan.length > 0)
          out.set('Content-Length', String(plan.length));
        out.set('Cache-Control', 'private, max-age=3600');
        return new Response(sliceMediaStream(r.body, plan),
          { status: 206, headers: out });
      }
      ['content-length', 'content-range'].forEach(h => {
        const v = r.headers.get(h);
        if (v) out.set(h, v);
      });
      /* Da pra honrar Range sempre (fatiando quando o
         servidor ignora), entao anunciar bytes e verdade. */
      out.set('Accept-Ranges',
        r.headers.get('accept-ranges') || 'bytes');
      out.set('Cache-Control', 'private, max-age=3600');
      return new Response(r.body, { status: r.status, headers: out });
    } catch (e) {
      return new Response('erro', { status: 502 });
    }
  });
}

let frameRateApplied = 0;
function syncFrameRate() {
  if (!win || win.isDestroyed()) return;
  try {
    const display = screen.getDisplayMatching(win.getBounds());
    const hz = Math.round(display.displayFrequency || 60);
    const fps = Math.max(30, Math.min(240, hz || 60));
    if (fps !== frameRateApplied) {
      frameRateApplied = fps;
      /* Electron limita a 60fps por padrao: acompanha a
         taxa real da tela onde a janela esta. */
      win.webContents.setFrameRate(fps);
    }
  } catch (e) {}
}
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 620,
    backgroundColor: '#0b0b10', title: 'Droppi',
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
  syncFrameRate();
  win.on('move', syncFrameRate);
  screen.on('display-metrics-changed', syncFrameRate);
  screen.on('display-added', syncFrameRate);
  screen.on('display-removed', syncFrameRate);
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
    /* Comeca a restaurar ja; account-state aguarda a mesma
       tentativa antes de a interface decidir login. */
    firebase.restoreSession().catch(() => {});
    /* Resto de atualizacao cancelada/fechada na sessao
       anterior sai ja na abertura (so parcial do Droppi). */
    cleanStaleUpdateParts();
    mpris.start();
    registerMediaProxy();
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  /* Fechar janela/processo NAO limpa sessao nem cookies:
     so Sair da conta, exclusao ou revogacao apagam. */
  app.on('before-quit', () => {
    mkvSessions.forEach(mkvKill);
    mkvSessions.clear();
    cancelUpdateDownload();
    mpris.stop();
    dlnaShutdown();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
