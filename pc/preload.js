'use strict';
/* Ponte minima e tipada entre interface e processo principal. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lilhub', {
  accountState: () => ipcRenderer.invoke('account-state'),
  login: (email, pass, register) =>
    ipcRenderer.invoke('account-login', email, pass, register),
  resetPassword: email => ipcRenderer.invoke('account-reset', email),
  googleLogin: () => ipcRenderer.invoke('account-google'),
  googleCancel: () => ipcRenderer.invoke('account-google-cancel'),
  logout: () => ipcRenderer.invoke('account-logout'),
  syncDownload: uid => ipcRenderer.invoke('sync-download', uid),
  syncUpload: (data, uid) =>
    ipcRenderer.invoke('sync-upload', data, uid),
  musicNowGet: uid => ipcRenderer.invoke('music-now-get', uid),
  musicNowPut: (now, queue, uid) =>
    ipcRenderer.invoke('music-now-put', now, queue, uid),
  ytmSearch: (q, n) => ipcRenderer.invoke('ytm-search', q, n),
  ytmAlbums: (q, n) => ipcRenderer.invoke('ytm-albums', q, n),
  ytmSuggest: q => ipcRenderer.invoke('ytm-suggest', q),
  ytmRadio: (id, artist) => ipcRenderer.invoke('ytm-radio', id, artist),
  ytmArtist: id => ipcRenderer.invoke('ytm-artist', id),
  ytmCollection: id => ipcRenderer.invoke('ytm-collection', id),
  ytmDiscography: (id, params) =>
    ipcRenderer.invoke('ytm-discography', id, params),
  ytmResolve: id => ipcRenderer.invoke('ytm-resolve', id),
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
  openExternal: url => ipcRenderer.invoke('open-external', url),
  playlistImportFetch: (provider, kind, id) =>
    ipcRenderer.invoke('playlist-import-fetch',
      provider, kind, id),
  epgGuideFetch: url =>
    ipcRenderer.invoke('epg-guide-fetch', url),
  version: () => ipcRenderer.invoke('app-version'),
  diagnostics: () => ipcRenderer.invoke('diagnostics'),
  diagClearHttpCache: () =>
    ipcRenderer.invoke('diag-clear-http-cache'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateDownload: () => ipcRenderer.invoke('update-download'),
  onUpdateProgress: cb => ipcRenderer.on('update-progress',
    (_e, p) => cb(p)),
  onGoogleCode: cb => ipcRenderer.on('google-code',
    (_e, code) => cb(code)),
  onDownloadProgress: cb => ipcRenderer.on('download-progress',
    (_e, p) => cb(p)),
  onDownloadDone: cb => ipcRenderer.on('download-done',
    (_e, p) => cb(p)),
  mprisState: (state, seeked) =>
    ipcRenderer.invoke('mpris-state', state, !!seeked),
  onMprisCommand: cb => ipcRenderer.on('mpris-command',
    (_e, cmd) => cb(cmd)),
});
