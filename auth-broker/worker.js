// Lil Hub — servidor de login Google (Cloudflare Worker, plano gratis).
//
// Por que existe: o fluxo de codigo pra TVs do Google exige o
// client_secret na troca do token, e segredo dentro de APK/PC
// distribuido e segredo exposto (qualquer pessoa abre o arquivo).
// Aqui o segredo fica SO no servidor, como secret do Worker:
//
//   wrangler secret put GOOGLE_CLIENT_ID
//   wrangler secret put GOOGLE_CLIENT_SECRET   (o NOVO, rotacionado)
//   wrangler secret put BROKER_KEY             (32+ caracteres aleatorios;
//                                               menos que isso = 503)
//
// O app chama /device/start, mostra o codigo pra pessoa autorizar
// em google.com/device e pergunta /device/poll ate receber o
// id_token pra entrar no Firebase. O device_code nunca vai pro
// aparelho: vai cifrado (AES-GCM com a BROKER_KEY) dentro do campo
// "session", junto com a validade (exp) — sessao vencida ou adulterada
// e recusada sem chamar o Google. So este servidor consegue abrir.
//
// Rate limit por IP: contador em memoria do isolate (sem KV) como
// primeira barreira — ele zera quando o isolate recicla e nao e
// compartilhado entre datacenters, entao NAO substitui a regra de
// rate limiting do painel da Cloudflare (passo a passo exato no
// README.md). Se os bindings START_LIMITER/POLL_LIMITER existirem
// (ver wrangler.toml), eles sao consultados tambem.
const enc = new TextEncoder();
const dec = new TextDecoder();
const MAX_BODY = 4096;
const MAX_SESSION = 2048;

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('b64');
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function key(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(env.BROKER_KEY));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false,
    ['encrypt', 'decrypt']);
}
async function seal(env, deviceCode, expiresInSec) {
  const now = Date.now();
  const payload = JSON.stringify({
    d: deviceCode,
    iat: now,
    exp: now + Math.min(expiresInSec, 1800) * 1000,
  });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, await key(env), enc.encode(payload));
  return b64url(iv) + '.' + b64url(new Uint8Array(ct));
}
async function open(env, sealed) {
  if (typeof sealed !== 'string' || sealed.length < 20
      || sealed.length > MAX_SESSION)
    throw new Error('session');
  const parts = sealed.split('.');
  if (parts.length !== 2) throw new Error('session');
  const iv = unb64url(parts[0]);
  const ct = unb64url(parts[1]);
  // IV do AES-GCM tem 12 bytes; o texto cifrado carrega a tag de
  // 16 bytes, entao qualquer coisa menor/ilegivel e adulteracao.
  if (iv.length !== 12 || ct.length < 17 || ct.length > MAX_SESSION)
    throw new Error('session');
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv }, await key(env), ct);
  const payload = JSON.parse(dec.decode(pt));
  if (!payload || typeof payload.d !== 'string' || !payload.d
      || typeof payload.exp !== 'number'
      || payload.exp <= Date.now()
      || payload.exp > Date.now() + 1800 * 1000 + 60000)
    throw new Error('expired');
  return payload.d;
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff' },
  });
}
async function form(url, fields) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  let body = {};
  try { body = await r.json(); } catch (e) {}
  return { status: r.status, body };
}

// --- rate limit por IP (memoria do isolate, janela fixa de 1 min) ---
const buckets = new Map();
function rateLimited(bucket, ip, maxPerMinute) {
  const now = Date.now();
  if (buckets.size > 10000) { // limpa janelas vencidas p/ nao crescer
    for (const [k, v] of buckets)
      if (now - v.start >= 60000) buckets.delete(k);
  }
  const id = bucket + ':' + ip;
  let entry = buckets.get(id);
  if (!entry || now - entry.start >= 60000) {
    entry = { start: now, count: 0 };
    buckets.set(id, entry);
  }
  entry.count += 1;
  return entry.count > maxPerMinute;
}
async function overLimit(env, bindingName, bucket, ip, maxPerMinute) {
  // Binding oficial da Cloudflare, se configurado no wrangler.toml.
  const limiter = env[bindingName];
  if (limiter && typeof limiter.limit === 'function') {
    try {
      const r = await limiter.limit({ key: ip });
      if (r && r.success === false) return true;
    } catch (e) { /* binding falhou: vale o contador em memoria */ }
  }
  return rateLimited(bucket, ip, maxPerMinute);
}

// Corpo JSON pequeno e do tipo certo, ou null. Os clientes (Android
// e PC) mandam application/json com {} no start e {session} no poll.
async function readJson(req) {
  const type = (req.headers.get('content-type') || '').toLowerCase();
  if (!type.startsWith('application/json')) return null;
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_BODY) return null;
  const text = await req.text();
  if (text.length > MAX_BODY) return null;
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed : null;
  } catch (e) { return null; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET
        || !env.BROKER_KEY || String(env.BROKER_KEY).length < 32)
      return json({ error: 'not_configured' }, 503);
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';

    if (url.pathname === '/device/start') {
      // Comecar login e raro: 10/min por IP ja e folga pra casa toda.
      if (await overLimit(env, 'START_LIMITER', 'start', ip, 10))
        return json({ error: 'rate_limited' }, 429);
      if ((await readJson(req)) === null)
        return json({ error: 'bad_request' }, 400);
      const r = await form('https://oauth2.googleapis.com/device/code', {
        client_id: env.GOOGLE_CLIENT_ID,
        scope: 'openid email profile',
      });
      if (typeof r.body.device_code !== 'string' || !r.body.device_code
          || typeof r.body.user_code !== 'string' || !r.body.user_code)
        return json({ error: 'google' }, 502);
      const verify = typeof r.body.verification_url === 'string'
          && r.body.verification_url.startsWith('https://')
        ? r.body.verification_url : 'https://www.google.com/device';
      const complete = typeof r.body.verification_url_complete === 'string'
          && r.body.verification_url_complete.startsWith('https://')
        ? r.body.verification_url_complete
        : verify + (verify.includes('?') ? '&' : '?')
          + 'user_code=' + encodeURIComponent(r.body.user_code);
      const expiresIn = Number(r.body.expires_in) || 1800;
      return json({
        session: await seal(env, r.body.device_code, expiresIn),
        userCode: r.body.user_code,
        url: complete,
        interval: Math.max(5, Number(r.body.interval) || 5),
        expiresIn: Math.min(1800, Math.max(60, expiresIn)),
      });
    }

    if (url.pathname === '/device/poll') {
      // Poll legitimo e a cada ~5s por aparelho (12/min); 90/min
      // cobre varios aparelhos no mesmo IP sem virar martelo no
      // Google. Estourar devolve slow_down (o app espera e tenta
      // de novo) em vez de derrubar o login em andamento.
      if (await overLimit(env, 'POLL_LIMITER', 'poll', ip, 90))
        return json({ status: 'slow_down' }, 429);
      const input = await readJson(req);
      if (input === null) return json({ status: 'error' }, 400);
      let deviceCode = '';
      try { deviceCode = await open(env, input.session); }
      catch (e) { return json({ status: 'error' }); }
      const r = await form('https://oauth2.googleapis.com/token', {
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      });
      if (typeof r.body.id_token === 'string' && r.body.id_token)
        return json({ status: 'ok', idToken: r.body.id_token });
      if (r.body.error === 'authorization_pending')
        return json({ status: 'pending' });
      if (r.body.error === 'slow_down')
        return json({ status: 'slow_down' });
      return json({ status: 'error' });
    }

    return json({ error: 'not_found' }, 404);
  },
};
