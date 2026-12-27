'use strict';
/* Ponte minima e tipada entre interface e processo principal. */
const { contextBridge, ipcRenderer } = require('electron');

/* Preload roda com sandbox ligado: so pode usar electron
   (contextBridge/ipcRenderer). modulo os aqui derruba
   a ponte inteira e o app abre em tela preta, entao o
   hostname vem do processo principal por IPC sincrono. */
let deviceName = '';
try {
  deviceName = String(
    ipcRenderer.sendSync('device-name-sync') || '')
    .slice(0, 48);
} catch (_) { deviceName = ''; }

contextBridge.exposeInMainWorld('lilhub', {
  platform: process.platform,
  // Nome real do computador pra lista de Aparelhos nao
  // confundir varios PCs/TVs. So o hostname, limitado.
  deviceName,
  deviceModel: (process.platform === 'win32' ? 'Windows'
    : process.platform === 'darwin' ? 'macOS' : 'Linux')
    + ' · ' + process.arch,
  accountState: () => ipcRenderer.invoke('account-state'),
  login: (email, pass, register) =>
    ipcRenderer.invoke('account-login', email, pass, register),
  resetPassword: email => ipcRenderer.invoke('account-reset', email),
  googleLogin: () => ipcRenderer.invoke('account-google'),
  googleCancel: () => ipcRenderer.invoke('account-google-cancel'),
  logout: () => ipcRenderer.invoke('account-logout'),
  deleteAccount: password =>
    ipcRenderer.invoke('account-delete', password || ''),
  syncDownload: uid => ipcRenderer.invoke('sync-download', uid),
  syncUpload: (data, uid, remoteVersion) =>
    ipcRenderer.invoke('sync-upload', data, uid, remoteVersion),
  e2eStatus: () => ipcRenderer.invoke('e2e-status'),
  e2eCreate: password =>
    ipcRenderer.invoke('e2e-create', password),
  e2eUnlockPassword: password =>
    ipcRenderer.invoke('e2e-unlock-password', password),
  e2eUnlockRecovery: code =>
    ipcRenderer.invoke('e2e-unlock-recovery', code),
  e2eSetPassword: password =>
    ipcRenderer.invoke('e2e-set-password', password),
  e2eRotateRecovery: () =>
    ipcRenderer.invoke('e2e-rotate-recovery'),
  e2eReset: password => ipcRenderer.invoke('e2e-reset', password),
  e2eLock: () => ipcRenderer.invoke('e2e-lock'),
  e2eApprovalRequest: () =>
    ipcRenderer.invoke('e2e-approval-request'),
  e2eApprovalCancel: () =>
    ipcRenderer.invoke('e2e-approval-cancel'),
  e2eApprovalApprove: (payload, shortCode) =>
    ipcRenderer.invoke('e2e-approval-approve', payload, shortCode),
  e2eApprovalComplete: payload =>
    ipcRenderer.invoke('e2e-approval-complete', payload),
  e2eKeysDown: () => ipcRenderer.invoke('e2e-keys-down'),
  e2eKeysUp: () => ipcRenderer.invoke('e2e-keys-up'),
  musicNowGet: uid => ipcRenderer.invoke('music-now-get', uid),
  musicNowPut: (now, queue, uid) =>
    ipcRenderer.invoke('music-now-put', now, queue, uid),
  ytmSearch: (q, n) => ipcRenderer.invoke('ytm-search', q, n),
  ytmAlbums: (q, n) => ipcRenderer.invoke('ytm-albums', q, n),
  ytmPlaylists: (q, n) =>
    ipcRenderer.invoke('ytm-playlists', q, n),
  ytmSuggest: q => ipcRenderer.invoke('ytm-suggest', q),
  ytmRadio: (id, artist) => ipcRenderer.invoke('ytm-radio', id, artist),
  ytmArtist: id => ipcRenderer.invoke('ytm-artist', id),
  ytmCollection: id => ipcRenderer.invoke('ytm-collection', id),
  ytmDiscography: (id, params) =>
    ipcRenderer.invoke('ytm-discography', id, params),
  ytmResolve: (id, net, weak) =>
    ipcRenderer.invoke('ytm-resolve', id, net, weak),
  ytmResolveEarly: (id, net, weak) =>
    ipcRenderer.invoke('ytm-resolve-early', id, net, weak),
  ytmPrewarm: net => ipcRenderer.invoke('ytm-prewarm', net),
  ytmReport: ev => ipcRenderer.invoke('ytm-report', ev),
  downloadStart: job => ipcRenderer.invoke('download-start', job),
  downloadDelete: (file, scope) =>
    ipcRenderer.invoke('download-delete', file, scope),
  downloadClear: scope =>
    ipcRenderer.invoke('download-clear', scope),
  downloadPause: (id, scope) =>
    ipcRenderer.invoke('download-pause', id, scope),
  downloadResume: (id, scope) =>
    ipcRenderer.invoke('download-resume', id, scope),
  downloadCancel: (id, scope) =>
    ipcRenderer.invoke('download-cancel', id, scope),
  downloadFromPrecache: job =>
    ipcRenderer.invoke('download-from-precache', job),
  diskFree: () => ipcRenderer.invoke('disk-free'),
  precacheGet: (id, scope, profileId) =>
    ipcRenderer.invoke('precache-get', id, scope, profileId),
  precachePut: job => ipcRenderer.invoke('precache-put', job),
  precacheDrop: (id, scope, profileId) =>
    ipcRenderer.invoke('precache-drop', id, scope, profileId),
  openExternal: url => ipcRenderer.invoke('open-external', url),
  playlistImportFetch: (provider, kind, id) =>
    ipcRenderer.invoke('playlist-import-fetch',
      provider, kind, id),
  epgGuideFetch: url =>
    ipcRenderer.invoke('epg-guide-fetch', url),
  version: () => ipcRenderer.invoke('app-version'),
  diagnostics: () => ipcRenderer.invoke('diagnostics'),
  debugRemoteState: force => ipcRenderer.invoke('debug-remote-state', !!force),
  debugRemoteSet: on => ipcRenderer.invoke('debug-remote-set', !!on),
  debugRemoteEnqueue: input => ipcRenderer.invoke('debug-remote-enqueue', input),
  debugRemoteFlush: () => ipcRenderer.invoke('debug-remote-flush'),
  diagClearHttpCache: () =>
    ipcRenderer.invoke('diag-clear-http-cache'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateDownload: () => ipcRenderer.invoke('update-download'),
  updateCancel: () => ipcRenderer.invoke('update-cancel'),
  onUpdateProgress: cb => ipcRenderer.on('update-progress',
    (_e, p) => cb(p)),
  onGoogleCode: cb => ipcRenderer.on('google-code',
    (_e, code) => cb(code)),
  onDownloadProgress: cb => ipcRenderer.on('download-progress',
    (_e, p) => cb(p)),
  onDownloadDone: cb => ipcRenderer.on('download-done',
    (_e, p) => cb(p)),
  dlnaDiscover: () => ipcRenderer.invoke('dlna-discover'),
  dlnaCast: input => ipcRenderer.invoke('dlna-cast', input),
  dlnaControl: (action, value) =>
    ipcRenderer.invoke('dlna-control', action, value),
  mprisState: (state, seeked) =>
    ipcRenderer.invoke('mpris-state', state, !!seeked),
  onMprisCommand: cb => ipcRenderer.on('mpris-command',
    (_e, cmd) => cb(cmd)),
});
