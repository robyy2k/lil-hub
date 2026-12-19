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
  syncDownload: () => ipcRenderer.invoke('sync-download'),
  syncUpload: data => ipcRenderer.invoke('sync-upload', data),
  musicNowGet: () => ipcRenderer.invoke('music-now-get'),
  musicNowPut: (now, queue) =>
    ipcRenderer.invoke('music-now-put', now, queue),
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
  downloadDelete: file => ipcRenderer.invoke('download-delete', file),
  downloadClear: () => ipcRenderer.invoke('download-clear'),
  openExternal: url => ipcRenderer.invoke('open-external', url),
  version: () => ipcRenderer.invoke('app-version'),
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
});
