'use strict';
/* E2E da nuvem (etapa 3B, PC): leitura v3, chave da conta,
   embrulhos sincronizaveis e caminho de escrita v3 pronto.
   ESCRITA v3 DESLIGADA por padrao (WRITE_V3=false): o PC
   continua gravando v2, nao sobe embrulho e, se a nuvem ja
   estiver em v3, le (com a chave) mas NAO grava por cima em
   texto legivel. Ligar a flag e etapa separada, depois das
   regras publicadas e dos aparelhos atualizados.
   A DEK (256 bits) vive so no processo principal: memoria
   + arquivo cifrado pelo safeStorage do sistema. Sem cofre
   de verdade (inclusive basic_text no Linux) a DEK fica so
   na memoria, nunca em texto puro no disco. A interface
   nunca recebe a DEK aberta; so status, o codigo de
   recuperacao UMA vez (criar/recomecar/trocar) e payloads
   com a DEK ja embrulhada. Nada aqui vai pra log.

   CONTRATO DE FORMATO (Android le/grava igual na etapa
   dele; campos sao string JSON nos documentos que ja
   existem, sem caminho novo):
   - Pacote sync v3: meta state/lilhub com version=3,
     generation e chunks como hoje; os chunks concatenados
     sao o texto JSON do envelope:
       {format:'lilhub-e2e', version:3, kind:'sync',
        keyId, iv, data}
     iv/data em base64 padrao canonico; data = AES-256-GCM
     (tag de 16 bytes no fim) do JSON UTF-8 do pacote
     {chave:{t,v}}; IV aleatorio de 12 bytes a cada envio.
     AAD UTF-8 exato:
       lilhub-e2e|3|sync|<uid>|<generation>|<keyId>
   - music_now v3: campos now/queue continuam string; cada
     campo vira o envelope JSON acima com kind:'music_now'
     e o texto puro e o JSON daquele campo (now v2 ou queue
     v2). AAD UTF-8 exato:
       lilhub-e2e|3|music_now|<uid>|<now|queue>|<keyId>
     Campo ausente continua ausente (queue so quando muda).
   - keyId: primeiros 16 hex do SHA-256 da DEK. E so
     identificador pra reconhecer chave errada; nao abre
     nada.
   - Embrulho da DEK por senha e por codigo de recuperacao:
       {format:'lilhub-e2e-wrap', version:1,
        kind:'password'|'recovery', kdf:'PBKDF2-HMAC-SHA256',
        iterations:600000, salt, iv, keyId, data}
     sal aleatorio de 16 bytes, IV de 12, chave derivada
     PBKDF2-HMAC-SHA256(segredo UTF-8, sal, iterations, 32
     bytes), data = AES-256-GCM da DEK crua (32 bytes).
     AAD UTF-8 exato:
       lilhub-e2e-wrap|1|<kind>|<uid>|<iterations>|<salt
       base64>|<iv base64>|<keyId>
     Senha da conta e so um embrulho: redefinir a senha do
     Firebase nao apaga a chave nem os dados locais; a
     nuvem v3 antiga abre com o codigo de recuperacao ou
     um aparelho ja autorizado.
   - Codigo de recuperacao: 128 bits aleatorios em base32
     Crockford (alfabeto sem I/L/O/U), 26 caracteres em
     grupos de 4 separados por '-'. O segredo do PBKDF2 e o
     codigo normalizado (maiusculas, sem separadores).
   - Aprovacao entre aparelhos: X25519 efemero dos dois
     lados + HKDF-SHA256 + AES-256-GCM sobre a DEK crua.
     Pedido (payload pronto pra QR, transportado hoje por
     copiar/colar; sem relay na nuvem nesta etapa):
       base64url(JSON {format:'lilhub-e2e-approve-req',
       version:1, uid, requestId, pub, nonce, expiresAt,
       shortCode})
     pub = chave publica X25519 em SPKI DER base64; nonce
     16 bytes base64; validade de 5 minutos; shortCode de 8
     caracteres derivado de SHA-256(uid|requestId|pub) pra
     conferir a olho nos dois aparelhos. Resposta:
       base64url(JSON {format:'lilhub-e2e-approve-res',
       version:1, uid, requestId, pub, iv, data, expiresAt})
     HKDF: salt=nonce, info UTF-8
       lilhub-e2e-approve|1|<uid>|<requestId>
     AAD do GCM: info + '|' + shortCode. Uso unico: o lado
     que pediu consome o pedido na primeira conclusao
     (certa ou errada), cancelar/trocar de conta/expirar
     mata o pedido, e a chave privada efemera nunca vai
     pro disco.
   Os embrulhos guardados neste PC (arquivo 0600) sao texto
   cifrado; a DEK aberta nunca vai pra esse arquivo nem pra
   nuvem. Etapa 3B: documento de embrulhos
   users/{uid}/security/e2e_keys (so o dono, pela regra que
   ainda precisa ser publicada no console; este codigo nao
   publica regra nenhuma; schema canonico igual ao Android
   e as regras):
     {format:'lilhub-e2e-keys', version:1, keyId,
      updatedAt:<ms>, passwordWrap:'<JSON do embrulho>'
      (opcional), recoveryWrap:'<JSON do embrulho>'
      (opcional)}
   Leitura aceita tambem o schema antigo deste PC
   ({version,keyId,updatedAt,password:{...embrulho,
   updatedAt},recovery:{...}}); escrita so canonica.
   Pelo menos um embrulho, nenhum campo extra, cada
   embrulho validado (formato/tipo/kdf/iteracoes/sal/IV/
   tamanho/keyId igual ao do documento) antes de importar
   ou subir. Baixar e leitura (permitido com a flag
   desligada; regra nao publicada devolve recusa limpa e
   nada muda). Subir embrulho e gravar pacote/music_now v3
   so com WRITE_V3 ligado; com a flag desligada a recusa
   acontece antes de qualquer pedido de escrita. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WRITE_V3 = false;
const FORMAT = 'lilhub-e2e';
const WRAP_FORMAT = 'lilhub-e2e-wrap';
const VERSION = 3;
const PBKDF2_ITERATIONS = 600000;
const MIN_ITERATIONS = 10000;
const MAX_ITERATIONS = 5000000;
const DEK_BYTES = 32;
const IV_BYTES = 12;
const SALT_BYTES = 16;
const RECOVERY_BYTES = 16;
const APPROVAL_TTL_MS = 5 * 60 * 1000;
const MAX_ENVELOPE_CHARS = 80 * 400000;
const KEYS_VERSION = 1;
const KEYS_FORMAT = 'lilhub-e2e-keys';
const MAX_WRAP_CHARS = 512;
/* Faixa estreita do embrulho na nuvem (igual Android e
   regras): piso contra embrulho fraco, teto contra
   derivacao demorada no aparelho que baixar. */
const CLOUD_MIN_ITERATIONS = 100000;
const CLOUD_MAX_ITERATIONS = 2000000;
const MAX_UID_CHARS = 200;
const MAX_GENERATION_CHARS = 128;
/* Regra nova (version=3 + security/e2e_keys) ainda nao
   confirmada publicada no console: a UI diz isso e a
   escrita de teste fica desligada (WRITE_V3=false). */
const RULES_PUBLISHED_CONFIRMED = false;

const ERRORS = {
  'e2e-key-missing':
    'Sua nuvem está cifrada e este PC ainda não tem a '
    + 'chave dela. Abra Ajustes, Segurança da nuvem, e '
    + 'desbloqueie com a senha da chave, o código de '
    + 'recuperação ou a aprovação de outro aparelho. '
    + 'Nada foi apagado nem gravado por cima.',
  'e2e-decrypt-failed':
    'Não consegui abrir sua nuvem cifrada neste PC. A '
    + 'chave pode ser de outra conta ou os dados podem '
    + 'estar danificados. Nada foi apagado nem gravado '
    + 'por cima.',
  'e2e-write-disabled':
    'Sua nuvem já está cifrada. Nesta versão o PC lê, mas '
    + 'ainda não grava cifrado, então não gravei nada em '
    + 'texto legível por cima. Suas coisas locais ficaram '
    + 'guardadas neste PC.',
  'e2e-keys-invalid':
    'Os embrulhos da chave vindos da nuvem não passaram '
    + 'na conferência de formato. Nada foi alterado neste '
    + 'PC nem na nuvem.',
  'e2e-keys-conflict':
    'A nuvem guarda embrulhos de uma chave diferente da '
    + 'deste PC. Nada foi alterado neste PC nem na nuvem; '
    + 'confira a conta ou aprove este aparelho em outro '
    + 'que já tenha a chave certa.',
  'e2e-rules-pending':
    'As regras novas da nuvem ainda não estão publicadas, '
    + 'então os embrulhos da chave não puderam ser lidos '
    + 'nem enviados. Nada foi alterado neste PC nem na '
    + 'nuvem.',
  'e2e-version-newer':
    'Sua nuvem foi guardada por uma versão mais nova do '
    + 'Lil Hub. Atualize este PC pra continuar. Nada foi '
    + 'apagado nem gravado por cima.',
};
function e2eError(code) {
  const e = new Error(ERRORS[code] || ERRORS['e2e-decrypt-failed']);
  e.code = code;
  return e;
}

const b64 = buf => Buffer.from(buf).toString('base64');
function b64Strict(text, maxChars) {
  if (typeof text !== 'string' || !text
      || text.length % 4 !== 0
      || text.length > (maxChars || MAX_ENVELOPE_CHARS)
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(text))
    throw e2eError('e2e-decrypt-failed');
  const out = Buffer.from(text, 'base64');
  if (out.toString('base64') !== text)
    throw e2eError('e2e-decrypt-failed');
  return out;
}
const b64url = buf => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function b64urlStrict(text) {
  if (typeof text !== 'string' || !text || text.length > 8192
      || !/^[A-Za-z0-9_-]+$/.test(text))
    throw e2eError('e2e-decrypt-failed');
  return Buffer.from(text.replace(/-/g, '+')
    .replace(/_/g, '/'), 'base64');
}
const keyIdOf = dek => crypto.createHash('sha256')
  .update(dek).digest('hex').slice(0, 16);
const aad = parts => Buffer.from(parts.join('|'), 'utf8');

function gcmEncrypt(key, iv, plain, aadBuf) {
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv,
    { authTagLength: 16 });
  cipher.setAAD(aadBuf);
  return Buffer.concat([cipher.update(plain), cipher.final(),
    cipher.getAuthTag()]);
}
function gcmDecrypt(key, iv, data, aadBuf) {
  if (!Buffer.isBuffer(data) || data.length <= 16)
    throw e2eError('e2e-decrypt-failed');
  const decipher = crypto.createDecipheriv('aes-256-gcm',
    key, iv, { authTagLength: 16 });
  decipher.setAAD(aadBuf);
  decipher.setAuthTag(data.subarray(data.length - 16));
  try {
    return Buffer.concat([
      decipher.update(data.subarray(0, data.length - 16)),
      decipher.final()]);
  } catch (e) { throw e2eError('e2e-decrypt-failed'); }
}
function checkDek(dek) {
  if (!Buffer.isBuffer(dek) || dek.length !== DEK_BYTES)
    throw e2eError('e2e-key-missing');
  return dek;
}

/* Envelope do pacote/music_now. kind: 'sync' (scope =
   generation) ou 'music_now' (scope = 'now'|'queue'). */
function checkScope(kind, scope) {
  if (kind === 'music_now')
    return scope === 'now' || scope === 'queue';
  if (kind === 'sync')
    return typeof scope === 'string' && scope.length > 0
      && scope.length <= MAX_GENERATION_CHARS
      && !scope.includes('|');
  return false;
}
function checkUid(uid) {
  return typeof uid === 'string' && uid.length > 0
    && uid.length <= MAX_UID_CHARS && !uid.includes('|');
}
function encryptEnvelope(dek, uid, kind, scope, plainText) {
  checkDek(dek);
  if (!checkUid(uid) || !checkScope(kind, scope)
      || typeof plainText !== 'string'
      || plainText.length > MAX_ENVELOPE_CHARS)
    throw e2eError('e2e-decrypt-failed');
  const keyId = keyIdOf(dek);
  const iv = crypto.randomBytes(IV_BYTES);
  const data = gcmEncrypt(dek, iv,
    Buffer.from(plainText, 'utf8'),
    aad([FORMAT, VERSION, kind, uid, scope, keyId]));
  return { format: FORMAT, version: VERSION, kind, keyId,
    iv: b64(iv), data: b64(data) };
}
/* Caminho de escrita pra nuvem (etapa 3B): so sela com a
   flag ligada explicitamente. Com WRITE_V3=false (padrao)
   recusa antes de qualquer escrita: nunca rebaixa pra
   texto legivel nem sobe envelope sem regra publicada. */
function sealEnvelopeForCloud(dek, uid, kind, scope,
    plainText, writeEnabled) {
  if (writeEnabled !== true)
    throw e2eError('e2e-write-disabled');
  return encryptEnvelope(dek, uid, kind, scope, plainText);
}
function isEnvelope(obj, kind) {
  return !!(obj && typeof obj === 'object'
    && !Array.isArray(obj) && obj.format === FORMAT
    && obj.version === VERSION
    && (!kind || obj.kind === kind));
}
/* Envelope de versao futura (mesmo formato): a leitura
   avisa pra atualizar em vez de tratar como lixo. */
function isFutureEnvelope(obj) {
  return !!(obj && typeof obj === 'object'
    && !Array.isArray(obj) && obj.format === FORMAT
    && Number.isInteger(obj.version)
    && obj.version > VERSION);
}
const ENVELOPE_KEYS = ['format', 'version', 'kind', 'keyId',
  'iv', 'data'];
/* Schema fechado do envelope: nenhum campo extra, IV de 12
   bytes, base64 canonico, keyId de 16 hex, limites de
   tamanho. Integridade de verdade e a tag GCM na abertura
   (AAD amarra formato/versao/tipo/conta/generation/campo/
   keyId). */
function validateEnvelope(envelope, kind) {
  const fail = () => { throw e2eError('e2e-decrypt-failed'); };
  if (!envelope || typeof envelope !== 'object'
      || Array.isArray(envelope)) fail();
  const keys = Object.keys(envelope);
  if (keys.length !== ENVELOPE_KEYS.length
      || !ENVELOPE_KEYS.every(k => keys.includes(k))) fail();
  if (envelope.format !== FORMAT
      || envelope.version !== VERSION
      || (kind && envelope.kind !== kind)
      || (envelope.kind !== 'sync'
        && envelope.kind !== 'music_now')
      || typeof envelope.keyId !== 'string'
      || !/^[0-9a-f]{16}$/.test(envelope.keyId)) fail();
  const iv = b64Strict(envelope.iv, 64);
  if (iv.length !== IV_BYTES) fail();
  const data = b64Strict(envelope.data);
  if (data.length <= 16) fail();
  return envelope;
}
function decryptEnvelope(dek, uid, kind, scope, envelope) {
  if (!dek) throw e2eError('e2e-key-missing');
  checkDek(dek);
  if (!checkUid(uid) || !checkScope(kind, scope))
    throw e2eError('e2e-decrypt-failed');
  validateEnvelope(envelope, kind);
  if (envelope.keyId !== keyIdOf(dek))
    throw e2eError('e2e-decrypt-failed');
  const iv = b64Strict(envelope.iv, 64);
  const data = b64Strict(envelope.data);
  const plain = gcmDecrypt(dek, iv, data,
    aad([FORMAT, VERSION, kind, uid, scope, envelope.keyId]));
  return plain.toString('utf8');
}

/* ---------- embrulho da DEK (senha / recuperacao) ---------- */
function deriveWrapKey(secret, salt, iterations) {
  return crypto.pbkdf2Sync(Buffer.from(String(secret), 'utf8'),
    salt, iterations, 32, 'sha256');
}
function wrapDek(dek, uid, kind, secret) {
  checkDek(dek);
  const keyId = keyIdOf(dek);
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = deriveWrapKey(secret, salt, PBKDF2_ITERATIONS);
  try {
    const data = gcmEncrypt(key, iv, dek, aad([WRAP_FORMAT, 1,
      kind, uid, PBKDF2_ITERATIONS, b64(salt), b64(iv), keyId]));
    return { format: WRAP_FORMAT, version: 1, kind,
      kdf: 'PBKDF2-HMAC-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: b64(salt), iv: b64(iv), keyId, data: b64(data) };
  } finally { key.fill(0); }
}
const WRAP_KEYS = ['format', 'version', 'kind', 'kdf',
  'iterations', 'salt', 'iv', 'keyId', 'data'];
/* Schema fechado do embrulho (senha/recuperacao): mesmo
   formato do Android etapa 3A. expectedKeyId amarra o
   embrulho ao documento e2e_keys; a integridade final e a
   tag GCM + keyId da DEK aberta, em unwrapDek. */
function validateWrap(wrap, kind, expectedKeyId, cloud) {
  const fail = () => { throw e2eError('e2e-keys-invalid'); };
  if (!wrap || typeof wrap !== 'object'
      || Array.isArray(wrap)) fail();
  const keys = Object.keys(wrap);
  /* Local: 9 campos do contrato. Na nuvem: + updatedAt do
     metodo (carimbo de sincronizacao, fora do AAD). */
  const allowed = cloud ? WRAP_KEYS.concat('updatedAt')
    : WRAP_KEYS;
  if (keys.length !== allowed.length
      || !allowed.every(k => keys.includes(k))) fail();
  if (cloud && (!Number.isInteger(wrap.updatedAt)
      || wrap.updatedAt <= 0
      || wrap.updatedAt >= 4102444800000)) fail();
  if (wrap.format !== WRAP_FORMAT || wrap.version !== 1
      || wrap.kind !== kind
      || wrap.kdf !== 'PBKDF2-HMAC-SHA256'
      || !Number.isInteger(wrap.iterations)
      || wrap.iterations < (cloud
        ? CLOUD_MIN_ITERATIONS : MIN_ITERATIONS)
      || wrap.iterations > (cloud
        ? CLOUD_MAX_ITERATIONS : MAX_ITERATIONS)
      || typeof wrap.keyId !== 'string'
      || !/^[0-9a-f]{16}$/.test(wrap.keyId)
      || (expectedKeyId && wrap.keyId !== expectedKeyId))
    fail();
  let salt, iv, data;
  try {
    salt = b64Strict(wrap.salt, 128);
    iv = b64Strict(wrap.iv, 64);
    data = b64Strict(wrap.data, 256);
  } catch (e) { fail(); }
  if ((cloud ? salt.length !== SALT_BYTES
        : salt.length < SALT_BYTES || salt.length > 64)
      || iv.length !== IV_BYTES
      || data.length !== DEK_BYTES + 16) fail();
  if (JSON.stringify(wrap).length > MAX_WRAP_CHARS) fail();
  return wrap;
}
function unwrapDek(wrap, uid, kind, secret) {
  if (!checkUid(uid)) throw e2eError('e2e-decrypt-failed');
  try { validateWrap(wrap, kind); }
  catch (e) { throw e2eError('e2e-decrypt-failed'); }
  const salt = b64Strict(wrap.salt, 128);
  const iv = b64Strict(wrap.iv, 64);
  const data = b64Strict(wrap.data, 256);
  const key = deriveWrapKey(secret, salt, wrap.iterations);
  try {
    const dek = gcmDecrypt(key, iv, data, aad([WRAP_FORMAT, 1,
      kind, uid, wrap.iterations, b64(salt), b64(iv),
      wrap.keyId]));
    if (dek.length !== DEK_BYTES || keyIdOf(dek) !== wrap.keyId)
      throw e2eError('e2e-decrypt-failed');
    return dek;
  } finally { key.fill(0); }
}

/* ---------- documento de embrulhos (security/e2e_keys) ----------
   Schema canonico unico (Android + regras + PC):
     {format:'lilhub-e2e-keys', version:1, keyId, updatedAt,
      passwordWrap?: '<JSON do embrulho>',
      recoveryWrap?: '<JSON do embrulho>'}
   Embrulho e string JSON de 9 campos (sem updatedAt dentro).
   Leitura compativel com o schema antigo do PC
   ({version,keyId,updatedAt,password:{...embrulho,
   updatedAt},recovery:{...}}): converte pro normalizado.
   Escrita (buildKeysDoc/keysDocToFields) so canonica.
   Normalizado interno: passwordWrap/recoveryWrap sao o
   objeto do embrulho + updatedAt do metodo (carimbo de
   merge; no canonico vale o updatedAt do documento). */
const KEYS_DOC_KEYS = ['format', 'version', 'keyId',
  'updatedAt', 'passwordWrap', 'recoveryWrap'];
const KEYS_LEGACY_KEYS = ['version', 'keyId', 'updatedAt',
  'password', 'recovery'];
/* JSON canonico do embrulho: mesma ordem do Android
   (E2eCore.WrapInfo.toJson), sem updatedAt. */
function canonicalWrapJson(wrap) {
  return JSON.stringify({
    format: wrap.format, version: wrap.version,
    kind: wrap.kind, kdf: wrap.kdf,
    iterations: wrap.iterations, salt: wrap.salt,
    iv: wrap.iv, keyId: wrap.keyId, data: wrap.data });
}
function canonicalKeysJson(normalized) {
  const doc = { format: KEYS_FORMAT, version: KEYS_VERSION,
    keyId: normalized.keyId,
    updatedAt: normalized.updatedAt };
  if (normalized.passwordWrap)
    doc.passwordWrap =
      canonicalWrapJson(normalized.passwordWrap);
  if (normalized.recoveryWrap)
    doc.recoveryWrap =
      canonicalWrapJson(normalized.recoveryWrap);
  return JSON.stringify(doc);
}
/* Embrulho canonico (string JSON, 9 campos) validado na
   faixa da nuvem; devolve objeto + updatedAt do documento. */
function parseCanonicalWrap(raw, kind, keyId, docAt, fail) {
  if (typeof raw !== 'string'
      || raw.length > MAX_WRAP_CHARS) fail();
  let wrap;
  try { wrap = JSON.parse(raw); } catch (e) { fail(); }
  if (!wrap || typeof wrap !== 'object'
      || Array.isArray(wrap)) fail();
  const keys = Object.keys(wrap);
  if (keys.length !== WRAP_KEYS.length
      || !WRAP_KEYS.every(k => keys.includes(k))) fail();
  try {
    validateWrap(Object.assign({}, wrap,
      { updatedAt: docAt }), kind, keyId, true);
  } catch (e) { fail(); }
  return Object.assign({}, wrap, { updatedAt: docAt });
}
function parseKeysDoc(doc) {
  const fail = () => { throw e2eError('e2e-keys-invalid'); };
  if (!doc || typeof doc !== 'object' || Array.isArray(doc))
    fail();
  const keys = Object.keys(doc)
    .filter(k => doc[k] !== undefined);
  const canonical = keys.includes('format')
    || keys.includes('passwordWrap')
    || keys.includes('recoveryWrap');
  const legacy = keys.includes('password')
    || keys.includes('recovery');
  if (canonical && legacy) fail(); // misto nao entra
  const allowed = canonical ? KEYS_DOC_KEYS : KEYS_LEGACY_KEYS;
  if (!keys.every(k => allowed.includes(k))
      || !['version', 'keyId', 'updatedAt']
        .every(k => keys.includes(k))) fail();
  if (canonical && doc.format !== KEYS_FORMAT) fail();
  if (doc.version !== KEYS_VERSION
      || typeof doc.keyId !== 'string'
      || !/^[0-9a-f]{16}$/.test(doc.keyId)
      || !Number.isInteger(doc.updatedAt)
      || doc.updatedAt <= 0
      || doc.updatedAt >= 4102444800000) fail();
  let passwordWrap = null, recoveryWrap = null;
  if (canonical) {
    if (doc.passwordWrap != null)
      passwordWrap = parseCanonicalWrap(doc.passwordWrap,
        'password', doc.keyId, doc.updatedAt, fail);
    if (doc.recoveryWrap != null)
      recoveryWrap = parseCanonicalWrap(doc.recoveryWrap,
        'recovery', doc.keyId, doc.updatedAt, fail);
  } else {
    passwordWrap = doc.password == null ? null
      : validateWrap(doc.password, 'password', doc.keyId,
          true);
    recoveryWrap = doc.recovery == null ? null
      : validateWrap(doc.recovery, 'recovery', doc.keyId,
          true);
  }
  if (!passwordWrap && !recoveryWrap) fail();
  return { format: KEYS_FORMAT, version: KEYS_VERSION,
    keyId: doc.keyId, updatedAt: doc.updatedAt,
    passwordWrap, recoveryWrap };
}
function buildKeysDoc(normalized) {
  /* Revalida montando o canonico e parseando de volta: o
     que sobe e exatamente o que a leitura aceita. Aceita
     normalizado interno, canonico ou legado na entrada. */
  if (!normalized || typeof normalized !== 'object')
    throw e2eError('e2e-keys-invalid');
  const norm = (normalized.passwordWrap
      && typeof normalized.passwordWrap === 'object')
      || (normalized.recoveryWrap
        && typeof normalized.recoveryWrap === 'object')
    ? normalized : parseKeysDoc(normalized);
  const doc = JSON.parse(canonicalKeysJson(norm));
  parseKeysDoc(doc);
  return doc;
}
function keysDocHash(normalized) {
  /* Hash do JSON canonico: igual ao KeysDoc.hash() do
     Android. Hash antigo (schema legado) nao casa uma vez
     e o estado vira pendente, sem apagar nada. */
  const norm = parseKeysDoc(buildKeysDoc(normalized));
  return crypto.createHash('sha256')
    .update(canonicalKeysJson(norm), 'utf8').digest('hex');
}
/* Campos tipados do Firestore REST, schema fechado: tipo
   errado ou campo extra recusa sem tocar em nada. Escrita
   so canonica; leitura aceita o legado (mapa por metodo). */
function keysDocToFields(doc) {
  const plain = buildKeysDoc(doc);
  const fields = {
    format: { stringValue: plain.format },
    version: { integerValue: String(plain.version) },
    keyId: { stringValue: plain.keyId },
    updatedAt: { integerValue: String(plain.updatedAt) },
  };
  if (plain.passwordWrap)
    fields.passwordWrap = { stringValue: plain.passwordWrap };
  if (plain.recoveryWrap)
    fields.recoveryWrap = { stringValue: plain.recoveryWrap };
  return fields;
}
function typedStr(fields, k, fail) {
  const f = fields[k];
  if (f == null) return undefined;
  if (typeof f !== 'object' || Array.isArray(f)
      || Object.keys(f).length !== 1
      || typeof f.stringValue !== 'string') fail();
  return f.stringValue;
}
function typedInt(fields, k, fail) {
  const f = fields[k];
  if (f == null) return undefined;
  if (typeof f !== 'object' || Array.isArray(f)
      || Object.keys(f).length !== 1
      || typeof f.integerValue !== 'string'
      || !/^-?\d+$/.test(f.integerValue)) fail();
  return Number(f.integerValue);
}
function wrapFromFields(field, fail) {
  if (!field || typeof field !== 'object'
      || Array.isArray(field)
      || Object.keys(field).length !== 1
      || !field.mapValue
      || typeof field.mapValue !== 'object'
      || !field.mapValue.fields
      || typeof field.mapValue.fields !== 'object')
    fail();
  const f = field.mapValue.fields;
  const allowed = WRAP_KEYS.concat('updatedAt');
  if (!Object.keys(f).every(k => allowed.includes(k)))
    fail();
  return {
    format: typedStr(f, 'format', fail),
    version: typedInt(f, 'version', fail),
    kind: typedStr(f, 'kind', fail),
    kdf: typedStr(f, 'kdf', fail),
    iterations: typedInt(f, 'iterations', fail),
    salt: typedStr(f, 'salt', fail),
    iv: typedStr(f, 'iv', fail),
    keyId: typedStr(f, 'keyId', fail),
    data: typedStr(f, 'data', fail),
    updatedAt: typedInt(f, 'updatedAt', fail),
  };
}
function keysDocFromFields(fields) {
  const fail = () => { throw e2eError('e2e-keys-invalid'); };
  if (!fields || typeof fields !== 'object'
      || Array.isArray(fields)) fail();
  const keys = Object.keys(fields);
  const canonical = keys.includes('format')
    || keys.includes('passwordWrap')
    || keys.includes('recoveryWrap');
  const legacy = keys.includes('password')
    || keys.includes('recovery');
  if (canonical && legacy) fail();
  const allowed = canonical ? KEYS_DOC_KEYS : KEYS_LEGACY_KEYS;
  if (!keys.every(k => allowed.includes(k))) fail();
  const doc = { version: typedInt(fields, 'version', fail),
    keyId: typedStr(fields, 'keyId', fail),
    updatedAt: typedInt(fields, 'updatedAt', fail) };
  if (canonical) {
    doc.format = typedStr(fields, 'format', fail);
    if (fields.passwordWrap !== undefined)
      doc.passwordWrap =
        typedStr(fields, 'passwordWrap', fail);
    if (fields.recoveryWrap !== undefined)
      doc.recoveryWrap =
        typedStr(fields, 'recoveryWrap', fail);
  } else {
    if (fields.password !== undefined)
      doc.password = wrapFromFields(fields.password, fail);
    if (fields.recovery !== undefined)
      doc.recovery = wrapFromFields(fields.recovery, fail);
  }
  return parseKeysDoc(doc);
}

/* ---------- codigo de recuperacao (128 bits) ---------- */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function recoveryCodeFromBytes(bytes) {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[(value >>> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out.replace(/(.{4})(?=.)/g, '$1-');
}
function normalizeRecoveryCode(code) {
  const clean = String(code || '').toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(clean) ? clean : '';
}

/* ---------- aprovacao entre aparelhos ---------- */
function shortCodeOf(uid, requestId, pubB64) {
  const digest = crypto.createHash('sha256')
    .update(uid + '|' + requestId + '|' + pubB64, 'utf8')
    .digest();
  let out = '';
  for (let i = 0; i < 8; i++)
    out += CROCKFORD[digest[i] & 31];
  return out.slice(0, 4) + '-' + out.slice(4);
}
const normalizeShortCode = code => String(code || '')
  .toUpperCase().replace(/[^0-9A-Z]/g, '');
function approvalInfo(uid, requestId) {
  return 'lilhub-e2e-approve|1|' + uid + '|' + requestId;
}
function approvalKey(privateKey, peerPubDer, uid, requestId,
    nonce) {
  const peer = crypto.createPublicKey({
    key: peerPubDer, format: 'der', type: 'spki' });
  const shared = crypto.diffieHellman(
    { privateKey, publicKey: peer });
  try {
    return Buffer.from(crypto.hkdfSync('sha256', shared, nonce,
      Buffer.from(approvalInfo(uid, requestId), 'utf8'), 32));
  } finally { shared.fill(0); }
}
function parseApprovalPayload(text, format) {
  let obj = null;
  try {
    obj = JSON.parse(b64urlStrict(String(text || '').trim())
      .toString('utf8'));
  } catch (e) { throw e2eError('e2e-decrypt-failed'); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)
      || obj.format !== format || obj.version !== 1
      || typeof obj.uid !== 'string' || !obj.uid
      || obj.uid.length > 200
      || typeof obj.requestId !== 'string'
      || !/^[0-9a-f]{32}$/.test(obj.requestId)
      || typeof obj.pub !== 'string' || obj.pub.length > 512
      || !Number.isFinite(obj.expiresAt))
    throw e2eError('e2e-decrypt-failed');
  /* Chave publica X25519 em SPKI DER: 44 bytes exatos,
     base64 canonico (mesmo payload do Android). */
  if (b64Strict(obj.pub, 128).length !== 44)
    throw e2eError('e2e-decrypt-failed');
  return obj;
}

/* ---------- cofre local da DEK + embrulhos ---------- */
/* Mesma regra da sessao (session-store.js): safeStorage de
   verdade ou nada sensivel no disco. */
function vaultAvailable(safeStorage, platform) {
  try {
    if (!safeStorage
        || typeof safeStorage.isEncryptionAvailable !== 'function'
        || !safeStorage.isEncryptionAvailable())
      return false;
    if ((platform || process.platform) === 'linux') {
      if (typeof safeStorage.getSelectedStorageBackend
          !== 'function') return false;
      const backend = safeStorage.getSelectedStorageBackend();
      if (!backend || backend === 'basic_text'
          || backend === 'unknown') return false;
    }
    return true;
  } catch (e) { return false; }
}

function createKeyStore(opts) {
  const o = opts || {};
  const dirOf = () => (typeof o.dir === 'function'
    ? o.dir() : o.dir);
  const safeStorage = o.safeStorage || null;
  const fsys = o.fs || fs;
  const now = o.now || (() => Date.now());
  let activeUid = '';
  let memoryDek = null;
  let memoryUid = '';
  let pendingApproval = null;

  const fileFor = (prefix, uid) => path.join(dirOf(),
    prefix + crypto.createHash('sha256').update(String(uid))
      .digest('hex').slice(0, 24) + '.bin');
  const dekFile = uid => fileFor('e2e-dek-', uid);
  const wrapFile = uid => fileFor('e2e-wrap-', uid);
  const vault = () => vaultAvailable(safeStorage, o.platform);

  function writeAtomic(file, data) {
    fsys.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fsys.writeFileSync(tmp, data, { mode: 0o600 });
    try { fsys.chmodSync(tmp, 0o600); } catch (e) {}
    fsys.renameSync(tmp, file);
  }
  function removeFile(file) {
    try { fsys.rmSync(file, { force: true }); } catch (e) {}
    try { fsys.rmSync(file + '.tmp', { force: true }); }
    catch (e) {}
  }
  function readRecord(uid) {
    try {
      const rec = JSON.parse(
        fsys.readFileSync(wrapFile(uid), 'utf8'));
      if (rec && typeof rec === 'object' && !Array.isArray(rec)
          && rec.uid === uid
          && typeof rec.keyId === 'string')
        return rec;
    } catch (e) {}
    return null;
  }
  function writeRecord(rec, preserveUpdatedAt) {
    if (!preserveUpdatedAt) rec.updatedAt = now();
    writeAtomic(wrapFile(rec.uid),
      Buffer.from(JSON.stringify(rec), 'utf8'));
  }
  /* Documento de embrulhos deste PC (validado), ou null se
     ainda nao ha embrulho nenhum pra subir/baixar. DEK
     presente precisa bater com o keyId do registro. */
  function exportKeysDoc(uid) {
    const rec = readRecord(uid);
    if (!rec || (!rec.passwordWrap && !rec.recoveryWrap))
      return null;
    const dek = loadDek(uid);
    if (dek) {
      const matches = keyIdOf(dek) === rec.keyId;
      dek.fill(0);
      if (!matches) throw e2eError('e2e-keys-conflict');
    }
    const fallbackAt = Number(rec.updatedAt)
      || Number(rec.createdAt) || now();
    const withAt = (wrap, at) => wrap
      ? Object.assign({}, wrap,
          { updatedAt: Number(at) || fallbackAt }) : null;
    const passwordWrap = withAt(rec.passwordWrap,
      rec.passwordUpdatedAt);
    const recoveryWrap = withAt(rec.recoveryWrap,
      rec.recoveryUpdatedAt);
    return buildKeysDoc({
      keyId: rec.keyId,
      updatedAt: Math.max(
        passwordWrap ? passwordWrap.updatedAt : 0,
        recoveryWrap ? recoveryWrap.updatedAt : 0),
      passwordWrap, recoveryWrap });
  }
  function wrapsSynced(uid) {
    const rec = readRecord(uid);
    if (!rec || !rec.syncedHash) return false;
    try {
      const doc = exportKeysDoc(uid);
      return !!doc
        && keysDocHash(parseKeysDoc(doc)) === rec.syncedHash;
    } catch (e) { return false; }
  }
  function storeDek(uid, dek) {
    if (memoryDek) memoryDek.fill(0);
    memoryDek = Buffer.from(dek);
    memoryUid = uid;
    if (!vault()) {
      /* Sem cofre: DEK so na memoria. Apaga arquivo antigo
         pra chave velha nao ressuscitar sem cofre. */
      removeFile(dekFile(uid));
      return false;
    }
    try {
      const data = safeStorage.encryptString(JSON.stringify({
        uid, keyId: keyIdOf(dek), dek: b64(dek) }));
      writeAtomic(dekFile(uid), data);
      return true;
    } catch (e) {
      removeFile(dekFile(uid));
      return false;
    }
  }
  function loadDek(uid) {
    if (memoryDek && memoryUid === uid)
      return Buffer.from(memoryDek);
    if (!vault()) return null;
    let raw;
    try { raw = fsys.readFileSync(dekFile(uid)); }
    catch (e) { return null; }
    try {
      const parsed = JSON.parse(safeStorage.decryptString(raw));
      if (!parsed || parsed.uid !== uid) return null;
      const dek = b64Strict(parsed.dek, 128);
      if (dek.length !== DEK_BYTES
          || keyIdOf(dek) !== parsed.keyId) return null;
      if (memoryDek) memoryDek.fill(0);
      memoryDek = Buffer.from(dek);
      memoryUid = uid;
      return dek;
    } catch (e) { return null; }
  }
  /* Troca de conta/logout: pedido de aprovacao morre e a
     DEK da conta anterior sai da memoria (o arquivo no
     cofre dela fica, pra quando ela voltar). */
  function setActiveUid(uid) {
    const next = String(uid || '');
    if (next === activeUid) return;
    activeUid = next;
    pendingApproval = null;
    if (memoryUid !== next) {
      if (memoryDek) memoryDek.fill(0);
      memoryDek = null;
      memoryUid = '';
    }
  }
  function status(uid) {
    const rec = uid ? readRecord(uid) : null;
    const dek = uid ? loadDek(uid) : null;
    const hasKey = !!dek;
    if (dek) dek.fill(0);
    return {
      logged: !!uid,
      hasKey,
      hasRecord: !!rec,
      passwordWrap: !!(rec && rec.passwordWrap),
      recoveryWrap: !!(rec && rec.recoveryWrap),
      keyId: rec ? rec.keyId : '',
      vaultAvailable: vault(),
      persistent: hasKey && vault(),
      writeV3: WRITE_V3,
      stage: '3B',
      rulesLocalSchema: true,
      rulesPublishedConfirmed: RULES_PUBLISHED_CONFIRMED,
      keysSync: !rec
          || (!rec.passwordWrap && !rec.recoveryWrap)
        ? 'none'
        : wrapsSynced(uid) ? 'synced' : 'pending',
      wrapsSynced: wrapsSynced(uid),
      approvalPending: !!(pendingApproval
        && pendingApproval.uid === uid
        && pendingApproval.expiresAt > now()),
      warning: hasKey && !vault()
        ? 'O cofre do sistema não está disponível neste PC, '
          + 'então a chave da nuvem fica só enquanto o app '
          + 'estiver aberto. Nada foi salvo em texto puro.'
        : '',
    };
  }
  function newKeyRecord(uid, dek, password) {
    const recovery = recoveryCodeFromBytes(
      crypto.randomBytes(RECOVERY_BYTES));
    const rec = {
      uid, keyId: keyIdOf(dek), createdAt: now(),
      updatedAt: now(), syncedHash: '', syncedAt: 0,
      passwordUpdatedAt: now(), recoveryUpdatedAt: now(),
      passwordWrap: password
        ? wrapDek(dek, uid, 'password', password) : null,
      recoveryWrap: wrapDek(dek, uid, 'recovery',
        normalizeRecoveryCode(recovery)),
    };
    writeRecord(rec);
    storeDek(uid, dek);
    return recovery;
  }
  function create(uid, password) {
    if (!uid) throw e2eError('e2e-key-missing');
    const existing = loadDek(uid);
    if (existing) existing.fill(0);
    if (readRecord(uid) || existing) {
      const e = new Error('Este PC já tem uma chave pra '
        + 'esta conta. Pra trocar, use Recomeçar a nuvem '
        + 'do zero em Segurança da nuvem.');
      e.code = 'e2e-key-exists';
      throw e;
    }
    const dek = crypto.randomBytes(DEK_BYTES);
    try {
      const recoveryCode = newKeyRecord(uid, dek, password);
      return { recoveryCode, status: status(uid) };
    } finally { dek.fill(0); }
  }
  /* Recomecar a nuvem do zero: chave nova, embrulhos novos.
     Nao toca em dado local nenhum (este modulo nem conhece
     as preferencias); a nuvem v3 antiga fica ilegivel. */
  function reset(uid, password) {
    if (!uid) throw e2eError('e2e-key-missing');
    pendingApproval = null;
    const dek = crypto.randomBytes(DEK_BYTES);
    try {
      const recoveryCode = newKeyRecord(uid, dek, password);
      return { recoveryCode, status: status(uid) };
    } finally { dek.fill(0); }
  }
  function unlockWithPassword(uid, password) {
    const rec = readRecord(uid);
    if (!rec || !rec.passwordWrap)
      throw e2eError('e2e-decrypt-failed');
    const dek = unwrapDek(rec.passwordWrap, uid, 'password',
      String(password || ''));
    try {
      if (keyIdOf(dek) !== rec.keyId)
        throw e2eError('e2e-decrypt-failed');
      storeDek(uid, dek);
      return status(uid);
    } finally { dek.fill(0); }
  }
  function unlockWithRecovery(uid, code) {
    const rec = readRecord(uid);
    const normalized = normalizeRecoveryCode(code);
    if (!rec || !rec.recoveryWrap || !normalized)
      throw e2eError('e2e-decrypt-failed');
    const dek = unwrapDek(rec.recoveryWrap, uid, 'recovery',
      normalized);
    try {
      if (keyIdOf(dek) !== rec.keyId)
        throw e2eError('e2e-decrypt-failed');
      storeDek(uid, dek);
      return status(uid);
    } finally { dek.fill(0); }
  }
  function requireDek(uid) {
    const dek = loadDek(uid);
    if (!dek) throw e2eError('e2e-key-missing');
    return dek;
  }
  function setPassword(uid, password) {
    const dek = requireDek(uid);
    try {
      const rec = readRecord(uid) || {
        uid, keyId: keyIdOf(dek), createdAt: now(),
        passwordWrap: null, recoveryWrap: null };
      if (rec.keyId !== keyIdOf(dek))
        throw e2eError('e2e-decrypt-failed');
      rec.passwordWrap = password
        ? wrapDek(dek, uid, 'password', password) : null;
      rec.passwordUpdatedAt = now();
      writeRecord(rec);
      return status(uid);
    } finally { dek.fill(0); }
  }
  function rotateRecovery(uid) {
    const dek = requireDek(uid);
    try {
      const rec = readRecord(uid) || {
        uid, keyId: keyIdOf(dek), createdAt: now(),
        passwordWrap: null, recoveryWrap: null };
      if (rec.keyId !== keyIdOf(dek))
        throw e2eError('e2e-decrypt-failed');
      const recoveryCode = recoveryCodeFromBytes(
        crypto.randomBytes(RECOVERY_BYTES));
      rec.recoveryWrap = wrapDek(dek, uid, 'recovery',
        normalizeRecoveryCode(recoveryCode));
      rec.recoveryUpdatedAt = now();
      writeRecord(rec);
      return { recoveryCode, status: status(uid) };
    } finally { dek.fill(0); }
  }
  /* Baixar embrulhos: valida tudo ANTES de tocar no
     registro local. Chave diferente da local (registro ou
     DEK presente) aborta sem alterar nada; registro local
     mais novo que o da nuvem fica (pendente de subir).
     Importar nao desbloqueia: senha/codigo/aprovacao abrem
     depois, com a tag GCM conferindo a integridade. */
  function importKeysDoc(uid, doc) {
    if (!uid) throw e2eError('e2e-key-missing');
    const remote = parseKeysDoc(doc);
    const rec = readRecord(uid);
    const dek = loadDek(uid);
    if (dek) {
      const matches = keyIdOf(dek) === remote.keyId;
      dek.fill(0);
      if (!matches) throw e2eError('e2e-keys-conflict');
    }
    if (rec && rec.keyId !== remote.keyId)
      throw e2eError('e2e-keys-conflict');
    /* Merge por metodo (igual Android): carimbo mais novo
       vence; igual com conteudo diferente e conflito e
       nada e sobrescrito; so local fica pendente de subir;
       so nuvem desce. */
    const stripAt = wrap => {
      if (!wrap) return null;
      const copy = Object.assign({}, wrap);
      delete copy.updatedAt;
      return copy;
    };
    const mergeMethod = (localWrap, localAt, remoteWrap) => {
      if (!remoteWrap)
        return { wrap: localWrap || null,
          at: Number(localAt) || 0, changed: false };
      if (!localWrap)
        return { wrap: stripAt(remoteWrap),
          at: remoteWrap.updatedAt, changed: true };
      const localJson = JSON.stringify(localWrap);
      const remoteJson = JSON.stringify(stripAt(remoteWrap));
      if (localJson === remoteJson)
        return { wrap: localWrap,
          at: Math.max(Number(localAt) || 0,
            remoteWrap.updatedAt), changed: false };
      if (remoteWrap.updatedAt > (Number(localAt) || 0))
        return { wrap: stripAt(remoteWrap),
          at: remoteWrap.updatedAt, changed: true };
      if ((Number(localAt) || 0) > remoteWrap.updatedAt)
        return { wrap: localWrap, at: Number(localAt),
          changed: false };
      throw e2eError('e2e-keys-conflict');
    };
    const pw = mergeMethod(rec && rec.passwordWrap,
      rec && rec.passwordUpdatedAt, remote.passwordWrap);
    const rw = mergeMethod(rec && rec.recoveryWrap,
      rec && rec.recoveryUpdatedAt, remote.recoveryWrap);
    const merged = {
      uid, keyId: remote.keyId,
      createdAt: rec && rec.createdAt
        ? rec.createdAt : remote.updatedAt,
      updatedAt: Math.max(pw.at, rw.at, remote.updatedAt),
      passwordWrap: pw.wrap, passwordUpdatedAt: pw.at,
      recoveryWrap: rw.wrap, recoveryUpdatedAt: rw.at,
      syncedHash: '', syncedAt: 0,
    };
    writeRecord(merged, true);
    /* Sincronizado so se o resultado e exatamente o
       documento da nuvem; senao fica pendente de subir. */
    let synced = false;
    try {
      synced = keysDocHash(parseKeysDoc(
        exportKeysDoc(uid))) === keysDocHash(remote);
    } catch (e) {}
    if (synced) {
      merged.syncedHash = keysDocHash(remote);
      merged.syncedAt = now();
      writeRecord(merged, true);
    }
    return { imported: pw.changed || rw.changed,
      reason: pw.changed || rw.changed ? 'imported'
        : synced ? 'same' : 'local-newer',
      status: status(uid) };
  }
  /* Depois de subir: marca sincronizado so se o documento
     enviado ainda e o registro atual deste PC. */
  function markKeysSynced(uid, doc) {
    const remote = parseKeysDoc(doc);
    const rec = readRecord(uid);
    if (!rec || rec.keyId !== remote.keyId)
      throw e2eError('e2e-keys-conflict');
    const current = exportKeysDoc(uid);
    if (!current
        || keysDocHash(parseKeysDoc(current))
          !== keysDocHash(remote))
      throw e2eError('e2e-keys-conflict');
    rec.syncedHash = keysDocHash(remote);
    rec.syncedAt = now();
    writeRecord(rec, true);
    return status(uid);
  }
  /* Bloquear neste PC: DEK sai da memoria e do cofre; os
     embrulhos ficam, entao senha/codigo/aprovacao abrem de
     novo. Nao apaga dado local nem nuvem. */
  function lock(uid) {
    pendingApproval = null;
    if (memoryUid === uid) {
      if (memoryDek) memoryDek.fill(0);
      memoryDek = null;
      memoryUid = '';
    }
    if (uid) removeFile(dekFile(uid));
    return status(uid);
  }

  /* Exclusao de conta: DEK e embrulhos locais desta conta
     somem deste PC (memoria + arquivos do cofre). Outra
     conta nao e tocada; WRITE_V3 nao muda. */
  function forget(uid) {
    if (!uid) return false;
    pendingApproval = null;
    if (memoryUid === uid) {
      if (memoryDek) memoryDek.fill(0);
      memoryDek = null;
      memoryUid = '';
    }
    if (activeUid === uid) activeUid = '';
    removeFile(dekFile(uid));
    removeFile(wrapFile(uid));
    return true;
  }

  /* ----- aprovacao: lado que pede ----- */
  function createApprovalRequest(uid) {
    if (!uid) throw e2eError('e2e-key-missing');
    const pair = crypto.generateKeyPairSync('x25519');
    const pub = b64(pair.publicKey.export(
      { format: 'der', type: 'spki' }));
    const requestId = crypto.randomBytes(16).toString('hex');
    const nonce = crypto.randomBytes(16);
    const expiresAt = now() + APPROVAL_TTL_MS;
    const shortCode = shortCodeOf(uid, requestId, pub);
    pendingApproval = { uid, requestId, nonce,
      privateKey: pair.privateKey, expiresAt, shortCode };
    const payload = b64url(Buffer.from(JSON.stringify({
      format: 'lilhub-e2e-approve-req', version: 1, uid,
      requestId, pub, nonce: b64(nonce), expiresAt,
      shortCode }), 'utf8'));
    return { payload, shortCode, expiresAt };
  }
  function cancelApproval() {
    pendingApproval = null;
    return true;
  }
  function completeApproval(uid, responseText) {
    const pending = pendingApproval;
    /* Uso unico: consome antes de conferir, certa ou
       errada, pra resposta nao ser reaproveitada. */
    pendingApproval = null;
    if (!pending || pending.uid !== uid
        || pending.expiresAt <= now())
      throw e2eError('e2e-decrypt-failed');
    const res = parseApprovalPayload(responseText,
      'lilhub-e2e-approve-res');
    if (res.uid !== uid || res.requestId !== pending.requestId
        || res.expiresAt <= now()
        || res.expiresAt > pending.expiresAt + 60000)
      throw e2eError('e2e-decrypt-failed');
    const iv = b64Strict(res.iv, 64);
    const data = b64Strict(res.data, 256);
    if (iv.length !== IV_BYTES || data.length !== DEK_BYTES + 16)
      throw e2eError('e2e-decrypt-failed');
    let key = null;
    try {
      key = approvalKey(pending.privateKey,
        b64Strict(res.pub, 512), uid, pending.requestId,
        pending.nonce);
      const dek = gcmDecrypt(key, iv, data, Buffer.from(
        approvalInfo(uid, pending.requestId) + '|'
        + pending.shortCode, 'utf8'));
      try {
        if (dek.length !== DEK_BYTES)
          throw e2eError('e2e-decrypt-failed');
        const rec = readRecord(uid);
        if (rec && rec.keyId !== keyIdOf(dek)) {
          const e = new Error('O outro aparelho aprovou uma '
            + 'chave diferente da registrada neste PC. '
            + 'Confira a conta ou use Recomeçar a nuvem do '
            + 'zero. Nada foi alterado.');
          e.code = 'e2e-key-mismatch';
          throw e;
        }
        storeDek(uid, dek);
        /* Aparelho aprovado sem registro local: cria o
           registro (sem embrulho ainda) pra senha/codigo
           poderem ser definidos e sincronizados depois. */
        if (!rec)
          writeRecord({ uid, keyId: keyIdOf(dek),
            createdAt: now(), updatedAt: now(),
            passwordWrap: null, recoveryWrap: null,
            syncedHash: '', syncedAt: 0 }, true);
        return status(uid);
      } finally { dek.fill(0); }
    } catch (e) {
      if (e && e.code) throw e;
      throw e2eError('e2e-decrypt-failed');
    } finally { if (key) key.fill(0); }
  }
  /* ----- aprovacao: lado que ja tem a chave ----- */
  function approveRequest(uid, requestText, shortCodeTyped) {
    const dek = requireDek(uid);
    try {
      const req = parseApprovalPayload(requestText,
        'lilhub-e2e-approve-req');
      if (req.uid !== uid || req.expiresAt <= now()
          || req.expiresAt > now() + APPROVAL_TTL_MS + 60000
          || typeof req.shortCode !== 'string'
          || normalizeShortCode(shortCodeTyped)
            !== normalizeShortCode(req.shortCode)
          || normalizeShortCode(
              shortCodeOf(req.uid, req.requestId, req.pub))
            !== normalizeShortCode(req.shortCode))
        throw e2eError('e2e-decrypt-failed');
      const nonce = b64Strict(req.nonce, 64);
      if (nonce.length !== 16)
        throw e2eError('e2e-decrypt-failed');
      const pair = crypto.generateKeyPairSync('x25519');
      const pub = b64(pair.publicKey.export(
        { format: 'der', type: 'spki' }));
      const iv = crypto.randomBytes(IV_BYTES);
      let key = null;
      try {
        key = approvalKey(pair.privateKey,
          b64Strict(req.pub, 512), uid, req.requestId, nonce);
        const data = gcmEncrypt(key, iv, dek, Buffer.from(
          approvalInfo(uid, req.requestId) + '|'
          + req.shortCode, 'utf8'));
        return { payload: b64url(Buffer.from(JSON.stringify({
          format: 'lilhub-e2e-approve-res', version: 1, uid,
          requestId: req.requestId, pub, iv: b64(iv),
          data: b64(data), expiresAt: req.expiresAt }),
          'utf8')) };
      } finally { if (key) key.fill(0); }
    } catch (e) {
      if (e && e.code) throw e;
      throw e2eError('e2e-decrypt-failed');
    } finally { dek.fill(0); }
  }

  return { status, create, reset, unlockWithPassword,
    unlockWithRecovery, setPassword, rotateRecovery, lock,
    forget,
    setActiveUid, dekFor: loadDek, createApprovalRequest,
    cancelApproval, completeApproval, approveRequest,
    exportKeysDoc, importKeysDoc, markKeysSynced };
}

module.exports = { WRITE_V3, FORMAT, WRAP_FORMAT, VERSION,
  KEYS_VERSION, KEYS_FORMAT, MAX_WRAP_CHARS,
  RULES_PUBLISHED_CONFIRMED,
  PBKDF2_ITERATIONS, APPROVAL_TTL_MS, ERRORS, e2eError,
  keyIdOf, encryptEnvelope, sealEnvelopeForCloud,
  decryptEnvelope, isEnvelope, isFutureEnvelope,
  validateEnvelope, wrapDek, unwrapDek, validateWrap,
  parseKeysDoc, buildKeysDoc, keysDocHash,
  keysDocToFields, keysDocFromFields,
  recoveryCodeFromBytes,
  normalizeRecoveryCode, shortCodeOf, createKeyStore,
  vaultAvailable };
