'use strict';
/* Sessao da conta no PC: cifrada com o safeStorage do sistema
   ou so na memoria do processo principal. NUNCA em texto puro
   no disco (refresh token legivel no arquivo era a reserva
   antiga). Sem cofre disponivel — inclusive Linux com backend
   "basic_text", que e texto puro disfarcado — a sessao vive so
   enquanto o app estiver aberto e a interface avisa que ao
   fechar entra de novo. Arquivo legado em texto puro e
   apagado e recusado (nunca aceito nem migrado em silencio);
   arquivo cifrado com o cofre temporariamente fora do ar e
   recusado sem apagar, pra sessao voltar quando o cofre
   voltar. Logica pura com fs/safeStorage injetaveis: main.js
   liga no Electron e o test-pc.js confere sem Electron. */
const fs = require('fs');

const WARNINGS = {
  'session-memory-only':
    'O cofre do sistema não está disponível neste PC, então '
    + 'sua sessão fica só enquanto o app estiver aberto. '
    + 'Ao fechar, você entra de novo. Nada foi salvo em '
    + 'texto puro.',
  'session-legacy-removed':
    'Uma sessão antiga salva sem proteção foi apagada deste '
    + 'PC por segurança. Entre de novo pra continuar.',
  'session-not-saved':
    'Não consegui guardar sua sessão no cofre do sistema, '
    + 'então ela fica só enquanto o app estiver aberto. '
    + 'Ao fechar, você entra de novo.',
};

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

function createSessionStore(opts) {
  /* file pode ser funcao: main.js so resolve o caminho do
     userData quando o Electron ja esta pronto. */
  const fileOf = () => (opts && typeof opts.file === 'function'
    ? opts.file() : opts && opts.file);
  const safeStorage = (opts && opts.safeStorage) || null;
  const fsys = (opts && opts.fs) || fs;
  let memory = null;
  let legacyRemoved = false;
  let saveFailed = false;

  function encryptionAvailable() {
    try {
      if (!safeStorage
          || typeof safeStorage.isEncryptionAvailable !== 'function'
          || !safeStorage.isEncryptionAvailable())
        return false;
      /* Linux sem chaveiro (GNOME/KWallet): o Electron cai
         pro backend basic_text, que nao cifra de verdade
         (senha fixa no codigo). A funcao e so do Linux;
         Windows/macOS usam DPAPI/Keychain e nao sao
         consultados aqui. 'unknown' (antes do ready ou
         ambiente nao reconhecido) tambem nao e cofre. */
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
  function removeFile() {
    try { fsys.rmSync(fileOf(), { force: true }); } catch (e) {}
    try { fsys.rmSync(fileOf() + '.tmp', { force: true }); }
    catch (e) {}
  }
  function warning() {
    if (legacyRemoved)
      return { code: 'session-legacy-removed',
        message: WARNINGS['session-legacy-removed'] };
    if (!encryptionAvailable())
      return { code: 'session-memory-only',
        message: WARNINGS['session-memory-only'] };
    if (saveFailed)
      return { code: 'session-not-saved',
        message: WARNINGS['session-not-saved'] };
    return null;
  }
  function status() {
    const persistent = encryptionAvailable();
    const warn = warning();
    return {
      /* 'encrypted' = cofre do sistema; 'memory-only' =
         sessao so neste processo, nada sensivel no disco. */
      storage: persistent && !saveFailed
        ? 'encrypted' : 'memory-only',
      persistent: persistent && !saveFailed,
      memoryOnly: !persistent || saveFailed,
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
    if (!encryptionAvailable()) {
      /* Sem cofre nao da pra abrir o arquivo: se ele parece
         sessao em texto puro (legado), apaga e recusa; se
         parece cifrado, recusa sem apagar. Nunca devolve
         sessao lida em claro. */
      if (looksLikePlainSession(raw)) {
        removeFile();
        legacyRemoved = true;
      }
      return null;
    }
    try {
      const parsed = JSON.parse(
        safeStorage.decryptString(raw));
      if (!parsed || typeof parsed !== 'object'
          || Array.isArray(parsed))
        return null;
      memory = parsed;
      return Object.assign({}, memory);
    } catch (e) {
      /* Cofre disponivel mas nao abriu: legado em texto puro
         e apagado/recusado; cifrado de outra chave/conta do
         sistema tambem nao e aceito nem exposto. */
      if (looksLikePlainSession(raw)) {
        removeFile();
        legacyRemoved = true;
      }
      return null;
    }
  }
  function set(session) {
    if (!session) {
      memory = null;
      saveFailed = false;
      removeFile();
      return true;
    }
    /* A sessao vale neste processo mesmo sem cofre: login,
       refresh e sync funcionam; so nao sobrevive ao fechar. */
    memory = Object.assign({}, session);
    legacyRemoved = false;
    if (!encryptionAvailable()) {
      /* Nada sensivel no disco: inclusive apaga um arquivo
         antigo (legado em claro ou cifrado de outra conta),
         pra sessao velha nao ressuscitar no proximo abrir. */
      removeFile();
      return true;
    }
    try {
      const data = safeStorage.encryptString(
        JSON.stringify(session));
      /* Escrita atomica + 600 sempre (mode so vale na
         criacao; arquivo antigo com permissao larga e
         corrigido). */
      const tmp = fileOf() + '.tmp';
      fsys.writeFileSync(tmp, data, { mode: 0o600 });
      try { fsys.chmodSync(tmp, 0o600); } catch (e) {}
      fsys.renameSync(tmp, fileOf());
      saveFailed = false;
      return true;
    } catch (e) {
      /* Cofre falhou na hora de gravar: sessao so em memoria
         com aviso, nunca reserva em texto puro. */
      saveFailed = true;
      removeFile();
      return true;
    }
  }
  return { get, set, status, warning, encryptionAvailable };
}

module.exports = { createSessionStore, looksLikePlainSession,
  WARNINGS };
