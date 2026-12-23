'use strict';
/* Sessao da conta no PC.
   1) Com safeStorage real do sistema (DPAPI/Keychain/
      GNOME/KWallet), a sessao e cifrada por ele.
   2) Sem chaveiro real — caso comum no Linux/Hyprland, onde
      o Electron cai em basic_text — a sessao NAO fica so em
      memoria: vai cifrada com AES-256-GCM num arquivo 0600
      dentro do userData, com chave aleatoria separada tambem
      0600. Isso mantem o login ao fechar/reabrir e nunca
      grava refresh token em texto puro. Limite honesto: nao
      equivale a um chaveiro do sistema contra outro processo
      rodando como o mesmo usuario; protege o arquivo solto,
      backup/copia acidental e outros usuarios do PC.
   Arquivo legado em texto puro e apagado e recusado.
   Fechar janela/processo nunca apaga: so set(null), chamado
   por Sair da conta, exclusao ou revogacao confirmada. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WARNINGS = {
  'session-protected-file':
    'O cofre do sistema não está disponível neste PC, então '
    + 'sua sessão fica guardada cifrada só neste usuário. '
    + 'Fechar o app não desloga; use Sair da conta pra apagar.',
  'session-legacy-removed':
    'Uma sessão antiga salva sem proteção foi apagada deste '
    + 'PC por segurança. Entre de novo pra continuar.',
  'session-not-saved':
    'Não consegui guardar sua sessão neste PC, então ela '
    + 'fica só enquanto o app estiver aberto. Ao fechar, '
    + 'você entra de novo.',
};
const FILE_KIND = 'lilhub-session-file-v1';

function looksLikePlainSession(raw) {
  try {
    const text = Buffer.from(raw).toString('utf8').trim();
    if (!text.startsWith('{')) return false;
    const parsed = JSON.parse(text);
    return !!(parsed && typeof parsed === 'object'
      && !Array.isArray(parsed)
      && ('refreshToken' in parsed || 'idToken' in parsed
        || 'uid' in parsed || 'email' in parsed));
  } catch (e) { return false; }
}
function parseEnvelope(raw) {
  try {
    const parsed = JSON.parse(Buffer.from(raw).toString('utf8'));
    if (!parsed || parsed.kind !== FILE_KIND
        || parsed.alg !== 'AES-256-GCM'
        || typeof parsed.iv !== 'string'
        || typeof parsed.tag !== 'string'
        || typeof parsed.data !== 'string')
      return null;
    return parsed;
  } catch (e) { return null; }
}

function createSessionStore(opts) {
  const fileOf = () => (opts && typeof opts.file === 'function'
    ? opts.file() : opts && opts.file);
  const keyFileOf = () => fileOf() + '.key';
  const safeStorage = (opts && opts.safeStorage) || null;
  const fsys = (opts && opts.fs) || fs;
  const randomBytes = (opts && opts.randomBytes)
    || crypto.randomBytes;
  let memory = null;
  let legacyRemoved = false;
  let saveFailed = false;
  let lastStorage = '';

  function encryptionAvailable() {
    try {
      if (!safeStorage
          || typeof safeStorage.isEncryptionAvailable !== 'function'
          || !safeStorage.isEncryptionAvailable())
        return false;
      const platform = (opts && opts.platform)
        || process.platform;
      if (platform === 'linux') {
        if (typeof safeStorage.getSelectedStorageBackend
            !== 'function')
          return false;
        const backend =
          safeStorage.getSelectedStorageBackend();
        if (backend === 'basic_text' || backend === 'unknown'
            || !backend)
          return false;
      }
      return true;
    } catch (e) { return false; }
  }
  function ensureDir(file) {
    const dir = path.dirname(file);
    fsys.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { fsys.chmodSync(dir, 0o700); } catch (e) {}
  }
  function writeAtomic(file, data) {
    ensureDir(file);
    const tmp = file + '.tmp';
    fsys.writeFileSync(tmp, data, { mode: 0o600 });
    try { fsys.chmodSync(tmp, 0o600); } catch (e) {}
    fsys.renameSync(tmp, file);
    try { fsys.chmodSync(file, 0o600); } catch (e) {}
  }
  function removeFile() {
    for (const file of [fileOf(), fileOf() + '.tmp',
      keyFileOf(), keyFileOf() + '.tmp']) {
      try { fsys.rmSync(file, { force: true }); } catch (e) {}
    }
    lastStorage = '';
  }
  function readKey(create) {
    try {
      const raw = fsys.readFileSync(keyFileOf(), 'utf8').trim();
      const key = Buffer.from(raw, 'base64');
      if (key.length === 32
          && key.toString('base64') === raw) {
        try { fsys.chmodSync(keyFileOf(), 0o600); }
        catch (e) {}
        return key;
      }
      return null;
    } catch (e) {
      if (!create || (e && e.code !== 'ENOENT')) return null;
    }
    const key = Buffer.from(randomBytes(32));
    if (key.length !== 32) return null;
    writeAtomic(keyFileOf(), key.toString('base64') + '\n');
    return key;
  }
  function encryptFile(session) {
    const key = readKey(true);
    if (!key) throw new Error('session key unavailable');
    const iv = Buffer.from(randomBytes(12));
    const cipher = crypto.createCipheriv(
      'aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(FILE_KIND, 'utf8'));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(session), 'utf8'),
      cipher.final(),
    ]);
    return JSON.stringify({
      kind: FILE_KIND,
      alg: 'AES-256-GCM',
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    });
  }
  function decryptFile(envelope) {
    const key = readKey(false);
    if (!key) return null;
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');
    if (iv.length !== 12 || tag.length !== 16 || !data.length)
      return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(FILE_KIND, 'utf8'));
    decipher.setAuthTag(tag);
    const parsed = JSON.parse(Buffer.concat([
      decipher.update(data), decipher.final(),
    ]).toString('utf8'));
    return parsed && typeof parsed === 'object'
      && !Array.isArray(parsed) ? parsed : null;
  }
  function warning() {
    if (legacyRemoved)
      return { code: 'session-legacy-removed',
        message: WARNINGS['session-legacy-removed'] };
    if (saveFailed)
      return { code: 'session-not-saved',
        message: WARNINGS['session-not-saved'] };
    if (!encryptionAvailable())
      return { code: 'session-protected-file',
        message: WARNINGS['session-protected-file'] };
    return null;
  }
  function status() {
    const vault = encryptionAvailable();
    const warn = warning();
    const storage = saveFailed ? 'memory-only'
      : lastStorage || (vault ? 'encrypted'
        : 'encrypted-file');
    return {
      storage,
      persistent: !saveFailed,
      memoryOnly: saveFailed,
      vault,
      warningCode: warn ? warn.code : '',
      warning: warn ? warn.message : '',
    };
  }
  function get() {
    if (memory) return Object.assign({}, memory);
    let raw;
    try { raw = fsys.readFileSync(fileOf()); }
    catch (e) { return null; }
    if (!raw || !raw.length) return null;
    if (looksLikePlainSession(raw)) {
      removeFile();
      legacyRemoved = true;
      return null;
    }
    const envelope = parseEnvelope(raw);
    if (envelope) {
      try {
        const parsed = decryptFile(envelope);
        if (!parsed) return null;
        memory = parsed;
        lastStorage = 'encrypted-file';
        saveFailed = false;
        return Object.assign({}, memory);
      } catch (e) { return null; }
    }
    if (!encryptionAvailable()) return null;
    try {
      const parsed = JSON.parse(
        safeStorage.decryptString(raw));
      if (!parsed || typeof parsed !== 'object'
          || Array.isArray(parsed))
        return null;
      memory = parsed;
      lastStorage = 'encrypted';
      saveFailed = false;
      return Object.assign({}, memory);
    } catch (e) { return null; }
  }
  function set(session) {
    if (!session) {
      memory = null;
      saveFailed = false;
      legacyRemoved = false;
      removeFile();
      return true;
    }
    memory = Object.assign({}, session);
    legacyRemoved = false;
    try {
      if (encryptionAvailable()) {
        writeAtomic(fileOf(), safeStorage.encryptString(
          JSON.stringify(session)));
        try {
          fsys.rmSync(keyFileOf(), { force: true });
          fsys.rmSync(keyFileOf() + '.tmp',
            { force: true });
        } catch (e) {}
        lastStorage = 'encrypted';
      } else {
        writeAtomic(fileOf(), encryptFile(session));
        lastStorage = 'encrypted-file';
      }
      saveFailed = false;
      return true;
    } catch (e) {
      /* Falha de disco/cofre: sessao segue neste processo,
         com aviso honesto. Nao apaga uma sessao anterior
         valida por uma gravacao que falhou no meio. */
      saveFailed = true;
      return true;
    }
  }
  return { get, set, status, warning, encryptionAvailable };
}

module.exports = { createSessionStore, looksLikePlainSession,
  WARNINGS };
