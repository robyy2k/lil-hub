// Lil Hub — servidor de login Google (Cloudflare Worker, plano gratis).
//
// Por que existe: o fluxo de codigo pra TVs do Google exige o
// client_secret na troca do token, e segredo dentro de APK/PC
// distribuido e segredo exposto (qualquer pessoa abre o arquivo).
// Aqui o segredo fica SO no servidor, como secret do Worker:
//
//   wrangler secret put GOOGLE_CLIENT_ID
//   wrangler secret put GOOGLE_CLIENT_SECRET   (o NOVO, rotacionado)
//   wrangler secret put BROKER_KEY             (32+ caracteres aleatorios)
//
// O app chama /device/start, mostra o codigo pra pessoa autorizar
// em google.com/device e pergunta /device/poll ate receber o
// id_token pra entrar no Firebase. O device_code nunca vai pro
// aparelho: vai cifrado (AES-GCM com a BROKER_KEY) dentro do campo
// "session", que so este servidor consegue abrir.
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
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
async function seal(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, await key(env), enc.encode(plain));
  return b64url(iv) + '.' + b64url(new Uint8Array(ct));
}
async function open(env, sealed) {
  const [iv, ct] = String(sealed || '').split('.');
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64url(iv) }, await key(env), unb64url(ct));
  return dec.decode(pt);
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json',
      'Cache-Control': 'no-store' },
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET
        || !env.BROKER_KEY)
      return json({ error: 'not_configured' }, 503);

    if (url.pathname === '/device/start') {
      const r = await form('https://oauth2.googleapis.com/device/code', {
        client_id: env.GOOGLE_CLIENT_ID,
        scope: 'openid email profile',
      });
      if (!r.body.device_code) return json({ error: 'google' }, 502);
      const verify = r.body.verification_url
        || 'https://www.google.com/device';
      const complete = r.body.verification_url_complete
        || verify + (verify.includes('?') ? '&' : '?')
          + 'user_code=' + encodeURIComponent(r.body.user_code || '');
      return json({
        session: await seal(env, r.body.device_code),
        userCode: r.body.user_code || '',
        url: complete,
        interval: r.body.interval || 5,
        expiresIn: r.body.expires_in || 1800,
      });
    }

    if (url.pathname === '/device/poll') {
      let input = {};
      try { input = await req.json(); } catch (e) {}
      let deviceCode = '';
      try { deviceCode = await open(env, input.session); }
      catch (e) { return json({ status: 'error' }); }
      const r = await form('https://oauth2.googleapis.com/token', {
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      });
      if (r.body.id_token)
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
