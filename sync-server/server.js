'use strict';

/**
 * Lil Hub — servidor de sincronização self-hosted.
 *
 * Zero dependências: só módulos nativos do Node.js (http, fs, path, crypto).
 *
 * API:
 *   GET  /health          -> { ok, service, version, time }
 *   POST /auth/register   { email, password } -> { token }
 *   POST /auth/login      { email, password } -> { token }
 *   GET  /sync            (Authorization: Bearer <token>) -> { data, updatedAt }
 *   PUT  /sync            (Authorization: Bearer <token>) { data } -> { updatedAt }
 *
 * Segurança:
 *   - Senha nunca é guardada: só hash scrypt com salt aleatório por usuário.
 *   - Token nunca é guardado: só o hash SHA-256 dele. Vários tokens por
 *     usuário podem coexistir (ex.: celular e projetor logados ao mesmo
 *     tempo), com teto por usuário e validade longa renovada no uso.
 *   - Limite de tamanho do corpo da requisição (padrão 5 MiB).
 *   - Limite de tentativas de autenticação e de PUT /sync por IP.
 *   - CORS fechado por padrão: só origens listadas em SYNC_CORS_ORIGINS
 *     recebem Access-Control-Allow-Origin (app nativo não precisa).
 *   - HTTP PURO: sem HTTPS na frente ou túnel cifrado (Tailscale/
 *     WireGuard), senha e token trafegam legíveis. Nunca exponha a
 *     porta direto na internet.
 *
 * Configuração por variáveis de ambiente:
 *   PORT                porta HTTP (padrão 8798)
 *   HOST                endereço de bind (padrão 0.0.0.0)
 *   SYNC_DATA_FILE      arquivo JSON de dados (padrão ./data.json)
 *   SYNC_MAX_BODY       limite do corpo em bytes (padrão 5242880)
 *   SYNC_CORS_ORIGINS   origens CORS separadas por vírgula (padrão:
 *                       nenhuma; "*" libera geral, com aviso alto)
 *   SYNC_MAX_TOKENS     tokens vivos por usuário (padrão 10)
 *   SYNC_TOKEN_TTL_DAYS validade do token em dias (padrão 180,
 *                       renovada automaticamente no uso)
 *   SYNC_PUT_PER_MINUTE teto de PUT /sync por IP/min (padrão 60)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parsePositiveInt(process.env.PORT, 8798);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = process.env.SYNC_DATA_FILE
  ? path.resolve(process.env.SYNC_DATA_FILE)
  : path.join(__dirname, 'data.json');
const MAX_BODY = parsePositiveInt(process.env.SYNC_MAX_BODY, 5 * 1024 * 1024);
const CORS_ORIGINS = (process.env.SYNC_CORS_ORIGINS || '')
  .split(',').map((o) => o.trim()).filter(Boolean);
const MAX_TOKENS = parsePositiveInt(process.env.SYNC_MAX_TOKENS, 10);
const TOKEN_TTL_MS = parsePositiveInt(process.env.SYNC_TOKEN_TTL_DAYS, 180)
  * 24 * 60 * 60 * 1000;
const PUT_LIMIT = {
  max: parsePositiveInt(process.env.SYNC_PUT_PER_MINUTE, 60),
  windowMs: 60 * 1000,
};

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const AUTH_LIMIT = { max: 30, windowMs: 15 * 60 * 1000 };

function parsePositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// ---------------------------------------------------------------------------
// Armazenamento (arquivo JSON local, escrita atômica via tmp + rename)
// ---------------------------------------------------------------------------

let store = { users: {} };

function loadStore() {
  let raw;
  try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return; // primeira execução: começa vazio
    throw err;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.users !== 'object' || parsed.users === null) {
      throw new Error('formato inesperado');
    }
    store = parsed;
  } catch (err) {
    // Não apaga nada em silêncio: preserva o arquivo corrompido ao lado.
    const backup = DATA_FILE + '.corrompido-' + Date.now();
    fs.renameSync(DATA_FILE, backup);
    console.error(`[sync] arquivo de dados ilegível (${err.message}); preservado em ${backup} e recomeçando vazio.`);
    store = { users: {} };
  }
}

function saveStore() {
  const dir = path.dirname(DATA_FILE);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = DATA_FILE + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(store), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}

// ---------------------------------------------------------------------------
// Senha (scrypt + salt) e token (aleatório, guardado só como hash)
// ---------------------------------------------------------------------------

function hashPassword(password, saltHex) {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), SCRYPT.keylen, SCRYPT).toString('hex');
}

function verifyPassword(password, user) {
  const candidate = Buffer.from(hashPassword(password, user.salt), 'hex');
  const expected = Buffer.from(user.passwordHash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function pruneTokens(user, now) {
  // Tira vencidos e, acima do teto, os mais antigos. Token antigo
  // sem expiresAt (versões anteriores) ganha validade a partir de
  // agora em vez de vencer na hora da atualização.
  if (!Array.isArray(user.tokens)) user.tokens = [];
  let changed = false;
  for (const t of user.tokens) {
    if (!t.expiresAt) {
      t.expiresAt = new Date(now + TOKEN_TTL_MS).toISOString();
      changed = true;
    }
  }
  const alive = user.tokens.filter(
    (t) => Date.parse(t.expiresAt) > now);
  if (alive.length !== user.tokens.length) changed = true;
  alive.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  while (alive.length > MAX_TOKENS) {
    alive.shift();
    changed = true;
  }
  user.tokens = alive;
  return changed;
}

function issueToken(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  pruneTokens(user, now);
  user.tokens.push({
    hash: hashToken(token),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TOKEN_TTL_MS).toISOString(),
  });
  pruneTokens(user, now); // teto vale já contando o token novo
  return token;
}

function userFromToken(token) {
  if (!token) return null;
  const hash = hashToken(token);
  const now = Date.now();
  for (const email of Object.keys(store.users)) {
    const user = store.users[email];
    if (!Array.isArray(user.tokens)) continue;
    const entry = user.tokens.find((t) => t.hash === hash);
    if (!entry) continue;
    let changed = pruneTokens(user, now);
    // O token usado pode ter sido podado (vencido ou acima do teto).
    if (!user.tokens.some((t) => t.hash === hash)) {
      if (changed) saveStore();
      return null;
    }
    // Renovação deslizante: passou da metade da validade, estende.
    // Grava no máximo uma vez por metade de período, não a cada uso.
    if (Date.parse(entry.expiresAt) - now < TOKEN_TTL_MS / 2) {
      entry.expiresAt = new Date(now + TOKEN_TTL_MS).toISOString();
      changed = true;
    }
    if (changed) saveStore();
    return user;
  }
  return null;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function corsOriginFor(req) {
  // Fechado por padrão: sem SYNC_CORS_ORIGINS nenhuma origem de
  // navegador recebe liberação (o app nativo não usa CORS). "*"
  // só se o dono pedir explicitamente na variável de ambiente.
  const origin = req && req.headers ? req.headers.origin : null;
  if (!origin || CORS_ORIGINS.length === 0) return null;
  if (CORS_ORIGINS.includes('*')) return '*';
  return CORS_ORIGINS.includes(origin) ? origin : null;
}

function sendJson(res, status, obj) {
  const body = status === 204 ? '' : JSON.stringify(obj);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (res.corsOrigin) {
    headers['Access-Control-Allow-Origin'] = res.corsOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, PUT, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Max-Age'] = '86400';
    if (res.corsOrigin !== '*') headers.Vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        return; // continua drenando sem guardar
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        const err = new Error('corpo muito grande');
        err.status = 413;
        reject(err);
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON deve ser um objeto');
          err.status = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch (e) {
        if (e.status) reject(e);
        else {
          const err = new Error('JSON inválido');
          err.status = 400;
          reject(err);
        }
      }
    });
    req.on('error', reject);
  });
}

function bearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

// Limites simples por IP (memória, janela fixa): autenticação e
// PUT /sync. Mapas são limpos periodicamente para não crescerem
// para sempre com IPs que nunca mais voltam.
const authAttempts = new Map();
const putAttempts = new Map();
function rateLimited(map, ip, limit) {
  const now = Date.now();
  let entry = map.get(ip);
  if (!entry || now - entry.start >= limit.windowMs) {
    entry = { start: now, count: 0 };
    map.set(ip, entry);
  }
  entry.count += 1;
  return entry.count > limit.max;
}
function authRateLimited(ip) {
  return rateLimited(authAttempts, ip, AUTH_LIMIT);
}
function sweepRateLimits() {
  const now = Date.now();
  for (const [ip, entry] of authAttempts) {
    if (now - entry.start >= AUTH_LIMIT.windowMs) authAttempts.delete(ip);
  }
  for (const [ip, entry] of putAttempts) {
    if (now - entry.start >= PUT_LIMIT.windowMs) putAttempts.delete(ip);
  }
}
setInterval(sweepRateLimits, 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 256;
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

async function handleAuth(req, res, mode) {
  const ip = req.socket.remoteAddress || 'desconhecido';
  if (authRateLimited(ip)) {
    sendError(res, 429, 'muitas tentativas, tente de novo mais tarde');
    return;
  }
  const body = await readJsonBody(req);
  const email = normalizeEmail(body.email);
  if (!email) {
    sendError(res, 400, 'e-mail inválido');
    return;
  }
  if (!validPassword(body.password)) {
    sendError(res, 400, 'senha deve ter entre 8 e 256 caracteres');
    return;
  }

  if (mode === 'register') {
    if (store.users[email]) {
      sendError(res, 409, 'e-mail já cadastrado');
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      email,
      salt,
      passwordHash: hashPassword(body.password, salt),
      createdAt: new Date().toISOString(),
      tokens: [],
      data: null,
      updatedAt: null,
    };
    const token = issueToken(user);
    store.users[email] = user;
    saveStore();
    sendJson(res, 201, { token });
    return;
  }

  // login: mesma resposta para e-mail inexistente e senha errada.
  const user = store.users[email];
  if (!user) {
    // scrypt descartável para o tempo de resposta não denunciar o cadastro.
    hashPassword(body.password, '00'.repeat(16));
    sendError(res, 401, 'e-mail ou senha incorretos');
    return;
  }
  if (!verifyPassword(body.password, user)) {
    sendError(res, 401, 'e-mail ou senha incorretos');
    return;
  }
  const token = issueToken(user);
  saveStore();
  sendJson(res, 200, { token });
}

async function handle(req, res) {
  res.corsOrigin = corsOriginFor(req);
  const url = new URL(req.url, 'http://localhost');
  const route = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (route === '/health') {
    if (req.method !== 'GET') return sendError(res, 405, 'método não permitido');
    return sendJson(res, 200, {
      ok: true,
      service: 'lil-hub-sync',
      version: 1,
      time: new Date().toISOString(),
    });
  }

  if (route === '/auth/register' || route === '/auth/login') {
    if (req.method !== 'POST') return sendError(res, 405, 'método não permitido');
    return handleAuth(req, res, route.endsWith('register') ? 'register' : 'login');
  }

  if (route === '/sync') {
    if (req.method !== 'GET' && req.method !== 'PUT') {
      return sendError(res, 405, 'método não permitido');
    }
    const user = userFromToken(bearerToken(req));
    if (!user) return sendError(res, 401, 'token ausente ou inválido');

    if (req.method === 'GET') {
      return sendJson(res, 200, {
        data: user.data === undefined ? null : user.data,
        updatedAt: user.updatedAt || null,
      });
    }
    const ip = req.socket.remoteAddress || 'desconhecido';
    if (rateLimited(putAttempts, ip, PUT_LIMIT)) {
      return sendError(res, 429, 'muitas gravações, tente de novo em instantes');
    }
    const body = await readJsonBody(req);
    if (!Object.prototype.hasOwnProperty.call(body, 'data')) {
      return sendError(res, 400, 'campo "data" é obrigatório');
    }
    user.data = body.data;
    user.updatedAt = new Date().toISOString();
    saveStore();
    return sendJson(res, 200, { updatedAt: user.updatedAt });
  }

  return sendError(res, 404, 'rota não encontrada');
}

loadStore();

const server = http.createServer((req, res) => {
  const started = Date.now();
  res.on('finish', () => {
    // Log sem e-mail, senha, token ou conteúdo sincronizado.
    console.log(`[sync] ${req.method} ${req.url.split('?')[0]} -> ${res.statusCode} (${Date.now() - started}ms)`);
  });
  handle(req, res).catch((err) => {
    if (err && err.status) {
      sendError(res, err.status, err.message);
    } else {
      console.error('[sync] erro interno:', err);
      if (!res.headersSent) sendError(res, 500, 'erro interno');
      else res.end();
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[sync] Lil Hub sync ouvindo em http://${HOST}:${PORT}`);
  console.log(`[sync] dados em ${DATA_FILE} (limite de corpo: ${MAX_BODY} bytes)`);
  console.warn('[sync] AVISO: servidor HTTP PURO, sem criptografia. '
    + 'Senha e token trafegam legíveis fora de rede local/túnel '
    + 'cifrado (Tailscale/WireGuard) ou proxy HTTPS. '
    + 'NUNCA abra esta porta direto para a internet.');
  if (HOST === '0.0.0.0' || HOST === '::') {
    console.warn(`[sync] AVISO: ouvindo em TODAS as interfaces (${HOST}). `
      + 'Qualquer aparelho da rede alcança o servidor; para limitar, '
      + 'rode com HOST=<IP do Tailscale/LAN>.');
  }
  if (CORS_ORIGINS.includes('*')) {
    console.warn('[sync] AVISO: SYNC_CORS_ORIGINS=* libera qualquer '
      + 'site a chamar esta API do navegador. Prefira listar as '
      + 'origens exatas.');
  } else if (CORS_ORIGINS.length === 0) {
    console.log('[sync] CORS fechado (nenhuma origem de navegador '
      + 'liberada; defina SYNC_CORS_ORIGINS se precisar).');
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`[sync] ${signal}: encerrando.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
