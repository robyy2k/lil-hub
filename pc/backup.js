'use strict';
/* Backup cifrado do Lil Hub: PC e Android falam o MESMO
   formato (BackupCryptoCore.java + bundle v2 do
   UpdateCore.parseBackup / HubFeatures.exportBundle).
   Envelope: JSON {format, version, kdf, iterations, salt,
   iv, cipher, data}, tudo base64 padrao. Chave:
   PBKDF2-HMAC-SHA256(senha em UTF-8, sal aleatorio de 16
   bytes, 600 mil iteracoes, 32 bytes). Conteudo:
   AES-256-GCM, IV aleatorio de 12 bytes, tag de 16 bytes
   anexada ao fim do texto cifrado (WebCrypto e Cipher
   AES/GCM/NoPadding do Android fazem igual).
   AAD do GCM (autentica os metadados), bytes UTF-8 exatos:
   "lilhub-backup-encrypted|1|PBKDF2-HMAC-SHA256|<iterations>|
   <salt base64>|<iv base64>|AES-256-GCM", com salt/iv na
   forma canonica (re-codificados dos bytes decodificados).
   Dentro vai o bundle v2 de sempre: {app, version:2,
   exportedAt, appVersion, edition, includesSecrets, counts,
   sha256, data}, com sha256 = hex do SHA-256 do JSON
   canonico de "data" (chaves ordenadas, regra do
   UpdateCore.canonicalJson). No PC includesSecrets e sempre
   false: segredo nao entra no backup (exportData sem
   segredos), igual ao Android sem o consentimento.
   Importacao: envelope Android (com AAD) abre direto.
   Fallback documentado: backup gerado pelo PC nesta etapa
   ainda nao lancada, antes do AAD existir, abre sem AAD
   somente se a tag GCM validar sem ele; envelope com AAD
   adulterado nao valida em nenhum dos dois caminhos e e
   recusado. Bundle interno Android e bundle PC antigo
   ({app, version:2, data}, sem sha256) sao aceitos pela
   mesma regra do parseBackup; sha256 presente e errado
   recusa. A barreira de merge (dropSecrets/isolamento)
   continua valendo depois da abertura, cifrado ou legado.
   Senha errada e arquivo corrompido dao o mesmo erro
   generico e nada e aplicado. Sem WebCrypto, exportar
   falha fechado: nunca cai pra backup legivel em silencio. */
(function (root) {
  const FORMAT = 'lilhub-backup-encrypted';
  const VERSION = 1;
  const KDF = 'PBKDF2-HMAC-SHA256';
  const CIPHER = 'AES-256-GCM';
  const ITERATIONS = 600000;
  /* Piso/teto e tamanhos iguais aos do BackupCryptoCore:
     piso baixo de proposito (quem protege e a tag + AAD;
     rebaixar o numero no arquivo quebra a abertura) e teto
     pra arquivo hostil nao travar a importacao. */
  const MIN_ITERATIONS = 10000;
  const MAX_ITERATIONS = 5000000;
  const SALT_BYTES = 16;
  const IV_BYTES = 12;
  const MAX_DATA_B64 = 24 * 1024 * 1024;
  const GENERIC_ERROR =
    'Senha incorreta ou arquivo danificado. Nada foi importado.';

  function subtle() {
    const c = root.crypto
      || (typeof crypto !== 'undefined' ? crypto : null);
    return c && c.subtle && c.getRandomValues ? c : null;
  }
  function bytesToB64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk)
      bin += String.fromCharCode.apply(null,
        bytes.subarray(i, i + chunk));
    return btoa(bin);
  }
  function b64ToBytes(text) {
    if (typeof text !== 'string' || !text
        || text.length % 4 !== 0
        || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
      throw new Error(GENERIC_ERROR);
    let bin;
    try { bin = atob(text); }
    catch (e) { throw new Error(GENERIC_ERROR); }
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)
      out[i] = bin.charCodeAt(i);
    /* Canonico: rejeita base64 com bits sobrando/adulterado
       que o atob aceitaria calado. */
    if (bytesToB64(out) !== text)
      throw new Error(GENERIC_ERROR);
    return out;
  }
  /* AAD exato do BackupCryptoCore.aad(): salt/iv canonicos. */
  function aadBytes(iterations, salt, iv) {
    return new TextEncoder().encode(
      FORMAT + '|' + VERSION + '|' + KDF + '|' + iterations
      + '|' + bytesToB64(salt) + '|' + bytesToB64(iv)
      + '|' + CIPHER);
  }
  function isEncryptedBackup(obj) {
    return !!(obj && typeof obj === 'object'
      && !Array.isArray(obj) && obj.format === FORMAT);
  }
  /* Envelope bem formado ou erro generico (mesmos limites
     do decrypt() Android: sal 16..64, IV exato de 12,
     dados maiores que a tag). */
  function validateEnvelope(obj) {
    if (!isEncryptedBackup(obj)
        || obj.version !== VERSION
        || obj.kdf !== KDF
        || obj.cipher !== CIPHER
        || !Number.isInteger(obj.iterations)
        || obj.iterations < MIN_ITERATIONS
        || obj.iterations > MAX_ITERATIONS
        || typeof obj.data !== 'string'
        || obj.data.length > MAX_DATA_B64)
      throw new Error(GENERIC_ERROR);
    const salt = b64ToBytes(obj.salt);
    const iv = b64ToBytes(obj.iv);
    const data = b64ToBytes(obj.data);
    if (salt.length < SALT_BYTES || salt.length > 64
        || iv.length !== IV_BYTES
        || data.length <= 16)
      throw new Error(GENERIC_ERROR);
    return { salt, iv, data,
      iterations: obj.iterations };
  }
  async function deriveKey(c, password, salt, iterations) {
    const material = await c.subtle.importKey('raw',
      new TextEncoder().encode(password), 'PBKDF2', false,
      ['deriveKey']);
    return c.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 }, false,
      ['encrypt', 'decrypt']);
  }
  function checkPassword(password) {
    if (typeof password !== 'string' || !password
        || password.length > 1024)
      throw new Error(GENERIC_ERROR);
  }
  /* plaintext: bundle v2 (objeto) ou texto JSON dele.
     Devolve o envelope pronto pra gravar como JSON, sempre
     com AAD (formato Android). */
  async function encryptBackup(plaintext, password) {
    checkPassword(password);
    const c = subtle();
    if (!c)
      throw new Error('Este aparelho não conseguiu cifrar '
        + 'o backup agora. Nada foi exportado.');
    const text = typeof plaintext === 'string'
      ? plaintext : JSON.stringify(plaintext);
    const salt = c.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = c.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await deriveKey(c, password, salt, ITERATIONS);
    const cipher = await c.subtle.encrypt(
      { name: 'AES-GCM', iv,
        additionalData: aadBytes(ITERATIONS, salt, iv) },
      key, new TextEncoder().encode(text));
    return {
      format: FORMAT,
      version: VERSION,
      kdf: KDF,
      iterations: ITERATIONS,
      salt: bytesToB64(salt),
      iv: bytesToB64(iv),
      cipher: CIPHER,
      data: bytesToB64(new Uint8Array(cipher)),
    };
  }
  /* Devolve o texto puro (JSON do bundle). Tenta com AAD
     (Android e PC atual); se a tag nao validar, tenta sem
     AAD so pro backup PC pre-lancamento gerado antes do
     AAD -- e so abre se a tag validar assim. Senha errada,
     corrupcao, AAD adulterado e envelope invalido: mesmo
     erro generico, nada aplicado. */
  async function decryptBackup(envelope, password) {
    checkPassword(password);
    const c = subtle();
    if (!c) throw new Error(GENERIC_ERROR);
    const parts = validateEnvelope(envelope);
    const key = await deriveKey(c, password, parts.salt,
      parts.iterations).catch(() => null);
    if (!key) throw new Error(GENERIC_ERROR);
    const attempts = [
      { name: 'AES-GCM', iv: parts.iv,
        additionalData: aadBytes(parts.iterations,
          parts.salt, parts.iv) },
      { name: 'AES-GCM', iv: parts.iv },
    ];
    for (const params of attempts) {
      try {
        const plain = await c.subtle.decrypt(params, key,
          parts.data);
        return new TextDecoder().decode(plain);
      } catch (e) { /* tenta o fallback / erro generico */ }
    }
    throw new Error(GENERIC_ERROR);
  }

  /* ---------- bundle v2 (UpdateCore/HubFeatures) ---------- */
  /* JSON canonico identico ao UpdateCore.canonicalJson:
     chaves ordenadas (ordem UTF-16, igual String.compareTo),
     texto escapando so " \ \n \r \t e controle <0x20 como
     \u00xx, inteiro sem casa decimal, resto no formato do
     Double.toString do Java. Mesmo conteudo, mesmo texto,
     em qualquer aparelho: e sobre isto que o sha256 bate. */
  function javaDouble(d) {
    if (Number.isNaN(d)) return 'NaN';
    if (!Number.isFinite(d)) return d > 0 ? 'Infinity'
      : '-Infinity';
    const sign = d < 0 ? '-' : '';
    const expForm = Math.abs(d).toExponential();
    const eAt = expForm.indexOf('e');
    const exp = parseInt(expForm.slice(eAt + 1), 10);
    let digits = expForm.slice(0, eAt).replace('.', '')
      .replace(/0+$/, '');
    if (!digits) digits = '0';
    if (exp >= -3 && exp < 7) {
      /* Decimal comum (10^-3 <= |d| < 10^7), sempre com
         pelo menos uma casa depois do ponto. */
      let out;
      if (exp >= digits.length - 1)
        out = digits + '0'.repeat(exp - digits.length + 1)
          + '.0';
      else if (exp >= 0)
        out = digits.slice(0, exp + 1) + '.'
          + digits.slice(exp + 1);
      else
        out = '0.' + '0'.repeat(-exp - 1) + digits;
      return sign + out;
    }
    return sign + digits.charAt(0) + '.'
      + (digits.slice(1) || '0') + 'E' + exp;
  }
  function canonicalInto(v, out) {
    if (v === null || v === undefined) {
      out.push('null'); return;
    }
    if (typeof v === 'string') {
      let s = '"';
      for (let i = 0; i < v.length; i++) {
        const ch = v.charAt(i);
        const code = v.charCodeAt(i);
        if (ch === '"' || ch === '\\') s += '\\' + ch;
        else if (ch === '\n') s += '\\n';
        else if (ch === '\r') s += '\\r';
        else if (ch === '\t') s += '\\t';
        else if (code < 0x20)
          s += '\\u' + code.toString(16).padStart(4, '0');
        else s += ch;
      }
      out.push(s + '"');
      return;
    }
    if (typeof v === 'boolean') {
      out.push(String(v)); return;
    }
    if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 9.0e15)
        out.push(String(v === 0 ? 0 : v));
      else out.push(javaDouble(v));
      return;
    }
    if (Array.isArray(v)) {
      out.push('[');
      v.forEach((item, i) => {
        if (i) out.push(',');
        canonicalInto(item, out);
      });
      out.push(']');
      return;
    }
    if (typeof v === 'object') {
      const keys = Object.keys(v).sort();
      out.push('{');
      keys.forEach((k, i) => {
        if (i) out.push(',');
        canonicalInto(k, out);
        out.push(':');
        canonicalInto(v[k], out);
      });
      out.push('}');
      return;
    }
    canonicalInto(String(v), out);
  }
  function canonicalJson(v) {
    const out = [];
    canonicalInto(v, out);
    return out.join('');
  }
  async function sha256Hex(text) {
    const c = subtle();
    if (!c) return '';
    const digest = await c.subtle.digest('SHA-256',
      new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest),
      b => b.toString(16).padStart(2, '0')).join('');
  }
  /* Contagem igual HubFeatures.jsonArrayLen/jsonObjectLen:
     o valor da entrada {t:'s', v:'<json>'} parseado; erro
     ou tipo errado conta 0. */
  function entryParsed(data, key) {
    try {
      const e = data && data[key];
      if (!e || typeof e !== 'object') return null;
      return typeof e.v === 'string' ? JSON.parse(e.v) : e.v;
    } catch (err) { return null; }
  }
  function entryArrayLen(data, key) {
    const v = entryParsed(data, key);
    return Array.isArray(v) ? v.length : 0;
  }
  function entryObjectLen(data, key) {
    const v = entryParsed(data, key);
    return v && typeof v === 'object' && !Array.isArray(v)
      ? Object.keys(v).length : 0;
  }
  /* Bundle v2 do PC, campos e ordem do exportBundle Android.
     includesSecrets sempre false (segredo excluido antes,
     no exportData) e counts.addons 0 pelo mesmo motivo.
     opts: {appVersion, edition, exportedAt,
     downloadsNotIncludedMovies, downloadsNotIncludedSongs}.
     Sem WebCrypto pro sha256, falha fechado. */
  async function buildBundle(data, opts) {
    const o = opts || {};
    const counts = {
      keys: data && typeof data === 'object'
        ? Object.keys(data).length : 0,
      profiles: entryArrayLen(data, 'taste_profiles_v2'),
      liked: entryArrayLen(data, 'liked'),
      playlists: entryObjectLen(data, 'playlists'),
      continue: entryArrayLen(data, 'jam_continue'),
      addons: 0,
      downloadsNotIncludedMovies:
        Number(o.downloadsNotIncludedMovies) || 0,
      downloadsNotIncludedSongs:
        Number(o.downloadsNotIncludedSongs) || 0,
    };
    const sha256 = await sha256Hex(canonicalJson(data));
    if (!sha256)
      throw new Error('Este aparelho não conseguiu cifrar '
        + 'o backup agora. Nada foi exportado.');
    return {
      app: 'lilhub',
      version: 2,
      exportedAt: Number(o.exportedAt) || Date.now(),
      appVersion: typeof o.appVersion === 'string'
        ? o.appVersion : '',
      edition: typeof o.edition === 'string' && o.edition
        ? o.edition : 'pc',
      includesSecrets: false,
      counts,
      sha256,
      data,
    };
  }
  /* Espelho do UpdateCore.parseBackup: app lilhub, version
     1..2, data objeto; metadados lidos sem exigir; sha256
     presente confere com o canonico de data ou recusa
     (sem sha256 = backup antigo, aceito sem conferencia).
     Nao aplica nada: quem chama passa data pela barreira
     dropSecrets/isolamento de sempre. */
  async function parseBundle(obj) {
    const info = { valid: false, error: '', version: 0,
      appVersion: '', edition: '', includesSecrets: false,
      checksumPresent: false, checksumOk: false,
      counts: {}, data: null };
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      info.error = 'json'; return info;
    }
    if (obj.app !== 'lilhub') { info.error = 'app'; return info; }
    info.version = typeof obj.version === 'number'
      ? Math.trunc(obj.version) : 0;
    if (info.version < 1 || info.version > 2) {
      info.error = 'version'; return info;
    }
    if (!obj.data || typeof obj.data !== 'object'
        || Array.isArray(obj.data)) {
      info.error = 'data'; return info;
    }
    info.data = obj.data;
    info.appVersion = typeof obj.appVersion === 'string'
      ? obj.appVersion : '';
    info.edition = typeof obj.edition === 'string'
      ? obj.edition : '';
    info.includesSecrets = obj.includesSecrets === true;
    if (obj.counts && typeof obj.counts === 'object'
        && !Array.isArray(obj.counts))
      Object.keys(obj.counts).forEach(k => {
        if (typeof obj.counts[k] === 'number'
            && Number.isFinite(obj.counts[k]))
          info.counts[k] = Math.trunc(obj.counts[k]);
      });
    const sha = typeof obj.sha256 === 'string'
      ? obj.sha256.trim().toLowerCase() : '';
    info.checksumPresent = !!sha;
    if (info.checksumPresent) {
      info.checksumOk = sha === await sha256Hex(
        canonicalJson(info.data));
      if (!info.checksumOk) {
        info.error = 'checksum'; return info;
      }
    }
    info.valid = true;
    return info;
  }

  const api = { FORMAT, VERSION, KDF, CIPHER, ITERATIONS,
    MIN_ITERATIONS, MAX_ITERATIONS, SALT_BYTES, IV_BYTES,
    GENERIC_ERROR, isEncryptedBackup, validateEnvelope,
    encryptBackup, decryptBackup, canonicalJson, sha256Hex,
    buildBundle, parseBundle };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilBackup = api;
})(typeof window !== 'undefined' ? window : globalThis);
