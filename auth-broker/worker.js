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
//   wrangler secret put GOOGLE_DESKTOP_CLIENT_SECRET
//     (segredo do cliente Desktop "Lil Hub PC", capturado do
//      console direto pro prompt do wrangler; so o endpoint
//      POST /desktop/exchange usa. O Client ID Desktop e
//      publico e fica em [vars] no wrangler.toml.)
//
// O app chama /device/start, mostra o codigo pra pessoa autorizar
// em google.com/device e pergunta /device/poll ate receber o
// id_token pra entrar no Firebase. O device_code nunca vai pro
// aparelho: vai cifrado (AES-GCM com a BROKER_KEY) dentro do campo
// "session", junto com a validade (exp) — sessao vencida ou adulterada
// e recusada sem chamar o Google. So este servidor consegue abrir.
//
// Rate limit por IP em duas camadas com os mesmos limites
// (start 10/min, poll 90/min, desktop 10/min): os bindings
// oficiais START_LIMITER/POLL_LIMITER/DESKTOP_LIMITER da
// Cloudflare (configurados no wrangler.toml; so valem em
// producao depois de um `wrangler deploy` aprovado) e, como
// reserva, o contador em memoria do isolate — ele zera quando
// o isolate recicla e nao e compartilhado entre datacenters,
// mas segura o abuso se o binding faltar ou falhar. O limite
// oficial e aproximado e por localidade da Cloudflare.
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
function json(obj, status, extraHeaders) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}) },
  });
}
async function form(url, fields) {
  // Timeout curto: login nao pode pendurar esperando o Google.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal: ctrl.signal,
    });
    let body = {};
    try { body = await r.json(); } catch (e) {}
    return { status: r.status, body };
  } catch (e) {
    return { status: 0, body: {} };
  } finally {
    clearTimeout(timer);
  }
}

// --- POST /desktop/exchange (login Google no PC) ---
// O PC faz loopback + PKCE e manda {code, codeVerifier,
// redirectUri, clientId}; a troca exige o segredo do cliente
// Desktop, que so vive aqui como secret do Worker. Devolve
// so {idToken}. Codigo, verifier, token e segredo nunca vao
// pra log nem pra resposta de erro.
function desktopClientId(env) {
  return String(env.GOOGLE_DESKTOP_CLIENT_ID || '').trim();
}
function loopbackRedirect(value) {
  if (typeof value !== 'string' || value.length > 512) return '';
  let u;
  try { u = new URL(value); } catch (e) { return ''; }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (u.protocol !== 'http:'
      || (host !== '127.0.0.1' && host !== 'localhost'
        && host !== '::1')
      || u.pathname !== '/oauth2callback'
      || u.username || u.password || u.search || u.hash)
    return '';
  const port = Number(u.port);
  if (!port || port < 1 || port > 65535) return '';
  return u.toString();
}
// CORS restrito: o cliente legitimo e o processo principal do
// Electron (sem Origin) ou origem loopback. Site qualquer no
// navegador nao usa este endpoint como oraculo de troca.
function desktopCors(req) {
  const origin = req.headers.get('origin');
  if (!origin) return { ok: true, headers: {} };
  let allowed = origin === 'null';
  if (!allowed) {
    try {
      const u = new URL(origin);
      const host = u.hostname.replace(/^\[|\]$/g, '');
      allowed = (u.protocol === 'http:' || u.protocol === 'https:')
        && (host === '127.0.0.1' || host === 'localhost'
          || host === '::1');
    } catch (e) { allowed = false; }
  }
  if (!allowed) return { ok: false, headers: {} };
  return { ok: true, headers: {
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
  } };
}
function jwtPayload(token) {
  try {
    const part = String(token).split('.')[1] || '';
    return JSON.parse(dec.decode(unb64url(part)));
  } catch (e) { return null; }
}
async function desktopExchange(req, env, ip) {
  const cors = desktopCors(req);
  if (!cors.ok) return json({ error: 'origin' }, 403);
  const head = cors.headers;
  if (!desktopClientId(env) || !env.GOOGLE_DESKTOP_CLIENT_SECRET)
    return json({ error: 'not_configured' }, 503, head);
  // Trocar codigo e raro (1 por login): 10/min por IP sobra.
  if (await overLimit(env, 'DESKTOP_LIMITER', 'desktop', ip, 10))
    return json({ error: 'rate_limited' }, 429, head);
  const input = await readJson(req);
  if (input === null)
    return json({ error: 'bad_request' }, 400, head);
  const code = typeof input.code === 'string' ? input.code : '';
  const verifier = typeof input.codeVerifier === 'string'
    ? input.codeVerifier : '';
  const redirectUri = loopbackRedirect(input.redirectUri);
  // So o cliente Desktop cadastrado; outro clientId nao troca
  // codigo usando o segredo deste servidor.
  if (!code || code.length > 1024 || /\s/.test(code)
      || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)
      || !redirectUri
      || input.clientId !== desktopClientId(env)) {
    console.log('desktop exchange recusado');
    return json({ error: 'bad_request' }, 400, head);
  }
  const r = await form('https://oauth2.googleapis.com/token', {
    client_id: desktopClientId(env),
    client_secret: env.GOOGLE_DESKTOP_CLIENT_SECRET,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const idToken = typeof r.body.id_token === 'string'
    ? r.body.id_token : '';
  const payload = idToken ? jwtPayload(idToken) : null;
  if (r.status !== 200 || !idToken || !payload
      || payload.aud !== desktopClientId(env)
      || (payload.iss !== 'accounts.google.com'
        && payload.iss !== 'https://accounts.google.com')
      || !payload.exp || payload.exp * 1000 < Date.now() - 60000) {
    console.log('desktop exchange google recusou');
    return json({ error: 'google' }, 502, head);
  }
  console.log('desktop exchange ok');
  return json({ idToken }, 200, head);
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
  // Binding oficial da Cloudflare, se presente no ambiente
  // (wrangler.toml ja configura os tres; producao so depois
  // do deploy aprovado). A chave leva o nome da rota: mesmo
  // se um namespace_id for reusado por engano, start/poll/
  // desktop nao dividem o mesmo contador.
  const limiter = env[bindingName];
  if (limiter && typeof limiter.limit === 'function') {
    try {
      const r = await limiter.limit({ key: bucket + ':' + ip });
      if (r && r.success === false) return true;
    } catch (e) { /* binding falhou: vale o contador em memoria */ }
  }
  // Reserva (e segunda barreira): contador em memoria.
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
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    if (url.pathname === '/desktop/exchange') {
      if (req.method === 'OPTIONS') {
        const cors = desktopCors(req);
        if (!cors.ok) return json({ error: 'origin' }, 403);
        return new Response(null, { status: 204, headers: {
          ...cors.headers,
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
          'Cache-Control': 'no-store',
        } });
      }
      if (req.method !== 'POST')
        return json({ error: 'method' }, 405);
      return desktopExchange(req, env, ip);
    }
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET
        || !env.BROKER_KEY || String(env.BROKER_KEY).length < 32)
      return json({ error: 'not_configured' }, 503);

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
