'use strict';
/* Firebase Auth + Firestore pelas APIs REST oficiais, igual ao
   Android (HubFeatures): mesma conta, mesmo caminho
   users/{uid}/state/lilhub + users/{uid}/chunks/{n}, pacote
   dividido em partes de 400 mil caracteres com generation.
   Roda no processo principal do Electron: a configuracao do
   projeto e a sessao nunca aparecem na interface. */
const CHUNK = 400000;
const http = require('http');
const crypto = require('crypto');

function friendlyError(body, code) {
  let msg = '';
  try {
    const o = JSON.parse(body || '{}');
    msg = (o.error && o.error.message) || o.error || '';
  } catch (e) {}
  msg = String(msg);
  if (msg.includes('EMAIL_EXISTS'))
    return 'Esse e-mail já tem conta. Use Entrar.';
  if (msg.includes('INVALID_LOGIN_CREDENTIALS')
      || msg.includes('INVALID_PASSWORD')
      || msg.includes('EMAIL_NOT_FOUND'))
    return 'E-mail ou senha não conferem.';
  if (msg.includes('WEAK_PASSWORD'))
    return 'Senha fraca: use pelo menos 6 caracteres.';
  if (msg.includes('OPERATION_NOT_ALLOWED'))
    return 'Esse jeito de entrar ainda não está liberado. Tente outro.';
  if (msg.includes('TOO_MANY_ATTEMPTS'))
    return 'Muitas tentativas. Espere um pouco.';
  if (msg.includes('INVALID_EMAIL')) return 'E-mail inválido.';
  if (msg.includes('INVALID_IDP_RESPONSE')
      || msg.includes('INVALID_CREDENTIAL')
      || msg.includes('MISSING_OR_INVALID_NONCE'))
    return 'O Google não confirmou este login no Lil Hub. '
      + 'Tente de novo; se repetir, entre com e-mail.';
  if (msg.includes('UNAUTHORIZED_DOMAIN'))
    return 'Este jeito de entrar ainda não está liberado. '
      + 'Entre com e-mail ou como convidado.';
  return 'Não consegui entrar agora. Tente de novo em instantes.';
}

class Firebase {
  /* config: {apiKey, projectId, googleOAuthClientId,
     googleAuthBrokerUrl}; store: {get(), set(session|null)}
     guarda {uid,email,provider,idToken,refreshToken,expiresAt};
     fetchFn injetavel pros testes. */
  constructor(config, store, fetchFn) {
    this.cfg = config || {};
    this.store = store;
    this.fetch = fetchFn || ((...a) => fetch(...a));
    /* Geracao da identidade: logout/troca de conta invalida
       qualquer resposta assincrona da conta anterior (login,
       refresh, download, upload, music_now, Google). */
    this.authGen = 0;
    this.googleCancel = false;
    this._loopbackCancel = null;
    this._googleInFlight = false;
  }
  configured() {
    return !!(this.cfg.apiKey && this.cfg.projectId
      && !String(this.cfg.apiKey).startsWith('COLE_'));
  }
  googleBrokerUrl() {
    const u = String(this.cfg.googleAuthBrokerUrl || '')
      .replace(/\/$/, '');
    return u.startsWith('https://') ? u : '';
  }
  /* Cliente OAuth Desktop (app instalado) publico, sem
     segredo: campo googleDesktopClientId da configuracao.
     Cliente "Lil Hub PC" criado no projeto lil-hub em
     21/12/2026 e ja nos Allowed client IDs do Firebase;
     auth-broker publicado e testado em 21/12/2026, ligado
     nas configs locais (googleAuthBrokerUrl +
     googleDesktopExchange). Login real ainda depende de
     recompilar com aprovacao e testar no PC. */
  googleDesktopClientId() {
    const id = String(this.cfg.googleDesktopClientId || '')
      .trim();
    if (!id || /^(COLE_|YOUR_|PLACEHOLDER)/i.test(id)) return '';
    return id;
  }
  /* Loopback so esta pronto com cliente Desktop E uma via
     de troca de verdade: auth-broker com o endpoint
     /desktop/exchange publicado (googleDesktopExchange,
     segredo so no servidor) ou PKCE direto liberado na
     configuracao. Broker so com /device/* nao serve pro
     loopback; o publicado em 21/12/2026 tem os dois
     fluxos e a flag liga o exchange do PC. */
  googleLoopbackReady() {
    return !!(this.configured()
      && this.googleDesktopClientId()
      && ((this.googleBrokerUrl()
            && this.cfg.googleDesktopExchange === true)
        || this.cfg.googleDesktopPkceOnly === true));
  }
  googleReady() {
    if (!this.configured()) return false;
    if (this.googleLoopbackReady()) return true;
    return !!this.googleBrokerUrl();
  }
  googleConfigured() { return this.googleReady(); }
  googlePendingReason() {
    if (this.googleReady()) return '';
    if (!this.configured()) return 'config';
    if (!this.googleDesktopClientId()) return 'desktop-client';
    return 'broker-exchange';
  }
  session() { return this.store.get() || null; }
  logged() {
    const s = this.session();
    return !!(s && s.uid && s.refreshToken);
  }
  state() {
    const s = this.session();
    /* Modo de guarda da sessao (cofre do sistema x so
       memoria) e aviso pra interface: nunca token/segredo. */
    let storeStatus = null;
    try {
      storeStatus = this.store && this.store.status
        ? this.store.status() : null;
    } catch (e) {}
    return { configured: this.configured(),
      google: this.configured(),
      googleReady: this.googleReady(),
      googlePending: this.googlePendingReason(),
      logged: this.logged(),
      uid: s ? s.uid || '' : '',
      email: s ? s.email || '' : '',
      provider: s ? s.provider || '' : '',
      sessionStorage: storeStatus
        ? storeStatus.storage || '' : '',
      sessionWarningCode: storeStatus
        ? storeStatus.warningCode || '' : '',
      sessionWarning: storeStatus
        ? storeStatus.warning || '' : '' };
  }
  /* Identidade capturada no inicio de uma operacao; qualquer
     await depois confere antes de aplicar/gravar. */
  identity(expectedUid) {
    const s = this.session();
    const uid = s ? s.uid || '' : '';
    if (!uid || (expectedUid && expectedUid !== uid))
      return null;
    return { uid, gen: this.authGen };
  }
  identityCurrent(id) {
    if (!id || id.gen !== this.authGen) return false;
    const s = this.session();
    return !!(s && s.uid === id.uid);
  }
  saveSession(o, provider, gen) {
    if (gen != null && gen !== this.authGen) return null;
    let prev = this.session() || {};
    const newUid = o.localId || o.user_id || '';
    /* Conta diferente nao herda e-mail/token da anterior. */
    if (newUid && prev.uid && newUid !== prev.uid) prev = {};
    const expires = Number(o.expiresIn || o.expires_in || 3600);
    const s = {
      uid: o.localId || o.user_id || prev.uid || '',
      email: o.email || prev.email || '',
      provider: provider || prev.provider || '',
      idToken: o.idToken || o.id_token || prev.idToken || '',
      refreshToken: o.refreshToken || o.refresh_token
        || prev.refreshToken || '',
      expiresAt: Date.now() + Math.max(60, expires - 120) * 1000,
    };
    if (this.store.set(s) === false) return null;
    return s;
  }
  async req(url, opts) {
    const r = await this.fetch(url, opts || {});
    const body = await r.text();
    let json = null;
    try { json = JSON.parse(body); } catch (e) {}
    return { code: r.status, body, json };
  }
  async emailAuth(email, pass, register) {
    const gen = this.authGen;
    if (!this.configured())
      throw new Error('O login ainda não está liberado nesta versão.');
    const endpoint = register ? 'accounts:signUp'
      : 'accounts:signInWithPassword';
    const r = await this.req(
      'https://identitytoolkit.googleapis.com/v1/' + endpoint
      + '?key=' + encodeURIComponent(this.cfg.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: pass,
          returnSecureToken: true }),
      });
    if (gen !== this.authGen) throw new Error('Login cancelado.');
    if (r.code === 200 && r.json && r.json.idToken) {
      if (!this.saveSession(r.json, 'password', gen))
        throw new Error('Login cancelado.');
      return this.state();
    }
    throw new Error(friendlyError(r.body, r.code));
  }
  async resetPassword(email) {
    if (!this.configured())
      throw new Error('O login ainda não está liberado nesta versão.');
    const r = await this.req(
      'https://identitytoolkit.googleapis.com/v1/'
      + 'accounts:sendOobCode?key='
      + encodeURIComponent(this.cfg.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
      });
    if (r.code !== 200) throw new Error(friendlyError(r.body, r.code));
    return true;
  }

  /* Google no PC: navegador padrao + loopback 127.0.0.1 em
     porta efemera (processo principal), PKCE S256, state e
     nonce aleatorios, timeout e fechamento seguro. A troca
     do codigo NUNCA usa segredo neste aparelho: ou vai pro
     auth-broker (POST /desktop/exchange, segredo so no
     servidor), ou PKCE direto se a configuracao liberar
     (googleDesktopPkceOnly). Sem broker configurado o fluxo
     fica pendente (googlePendingReason), honesto.
     Codigo/token/verifier/state nunca vao pra log. */
  async googleLoopbackAuth(opts) {
    opts = opts || {};
    const clientId = this.googleDesktopClientId();
    if (!clientId || !this.googleLoopbackReady()) {
      const e = new Error('Entrar com Google ainda está sendo '
        + 'liberado no PC. Use e-mail ou entre como convidado '
        + 'por enquanto.');
      e.code = 'google-pending-' + this.googlePendingReason();
      throw e;
    }
    if (typeof opts.openUrl !== 'function')
      throw new Error('Não consegui abrir o navegador.');
    const gen = this.authGen;
    this.googleCancel = false;
    const b64url = buf => buf.toString('base64')
      .replace(/\+/g, '-').replace(/\//g, '_')
      .replace(/=+$/, '');
    const state = b64url(crypto.randomBytes(32));
    const nonce = b64url(crypto.randomBytes(32));
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256')
      .update(verifier).digest());
    const timeoutMs = Math.max(1000,
      Number(opts.timeoutMs) || 180000);
    const sockets = new Set();
    let server = null, timer = 0, settled = false;
    let redirectUriCaptured = '';
    const closeServer = () => new Promise(res => {
      clearTimeout(timer);
      sockets.forEach(sock => {
        try { sock.destroy(); } catch (e) {}
      });
      sockets.clear();
      if (!server) { res(); return; }
      const srv = server; server = null;
      let done = false;
      const finish = () => { if (!done) { done = true; res(); } };
      try { srv.close(finish); } catch (e) { finish(); }
      setTimeout(finish, 1500);
    });
    const code = await new Promise((resolve, reject) => {
      const fail = err => {
        if (settled) return;
        settled = true;
        closeServer().then(() => reject(err));
      };
      const ok = value => {
        if (settled) return;
        settled = true;
        closeServer().then(() => resolve(value));
      };
      this._loopbackCancel = () =>
        fail(new Error('Login cancelado.'));
      server = http.createServer((req, res) => {
        const reply = (status, text) => {
          res.writeHead(status, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'",
          });
          res.end('<!DOCTYPE html><html lang="pt-BR"><head>'
            + '<meta charset="utf-8"><title>Lil Hub</title>'
            + '</head><body style="font-family:sans-serif;'
            + 'background:#0b0b10;color:#fff;text-align:center;'
            + 'padding:48px"><h1>Lil Hub</h1><p>' + text
            + '</p></body></html>');
        };
        try {
          const remote = String(req.socket.remoteAddress || '');
          if (req.method !== 'GET'
              || !(remote === '127.0.0.1' || remote === '::1'
                || remote === '::ffff:127.0.0.1')) {
            reply(403, 'Pedido recusado.'); return;
          }
          const u = new URL(req.url || '/',
            'http://127.0.0.1');
          if (u.pathname !== '/oauth2callback') {
            reply(404, 'Pagina nao encontrada.'); return;
          }
          const got = u.searchParams.get('state') || '';
          const a = Buffer.from(got), b = Buffer.from(state);
          if (a.length !== b.length
              || !crypto.timingSafeEqual(a, b)) {
            reply(400, 'Login nao confirmado. Volte ao Lil Hub '
              + 'e tente de novo.');
            fail(new Error('Login com Google não confirmado. '
              + 'Tente de novo.'));
            return;
          }
          if (u.searchParams.get('error')) {
            reply(200, 'Login cancelado. Pode fechar esta aba '
              + 'e voltar ao Lil Hub.');
            fail(new Error('Login cancelado.'));
            return;
          }
          const authCode = u.searchParams.get('code') || '';
          if (!authCode) {
            reply(400, 'Login nao concluido. Volte ao Lil Hub '
              + 'e tente de novo.');
            fail(new Error('Não consegui entrar com Google. '
              + 'Tente de novo.'));
            return;
          }
          reply(200, 'Pronto. Pode fechar esta aba e voltar '
            + 'ao Lil Hub.');
          ok(authCode);
        } catch (e) {
          reply(400, 'Login nao concluido.');
          fail(new Error('Não consegui entrar com Google. '
            + 'Tente de novo.'));
        }
      });
      server.on('connection', sock => {
        sockets.add(sock);
        sock.on('close', () => sockets.delete(sock));
      });
      server.on('error', () => fail(new Error(
        'Não consegui abrir o login do Google. Tente de novo.')));
      timer = setTimeout(() => fail(new Error(
        'O login do Google demorou demais. Tente de novo.')),
        timeoutMs);
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const redirectUri = 'http://127.0.0.1:' + port
          + '/oauth2callback';
        redirectUriCaptured = redirectUri;
        const authUrl = 'https://accounts.google.com'
          + '/o/oauth2/v2/auth'
          + '?client_id=' + encodeURIComponent(clientId)
          + '&redirect_uri=' + encodeURIComponent(redirectUri)
          + '&response_type=code'
          + '&scope=' + encodeURIComponent(
              'openid email profile')
          + '&state=' + encodeURIComponent(state)
          + '&nonce=' + encodeURIComponent(nonce)
          + '&code_challenge=' + encodeURIComponent(challenge)
          + '&code_challenge_method=S256'
          + '&prompt=select_account';
        Promise.resolve()
          .then(() => opts.openUrl(authUrl))
          .then(opened => {
            if (opened === false)
              fail(new Error('Não consegui abrir o navegador.'));
          })
          .catch(() => fail(new Error(
            'Não consegui abrir o navegador.')));
      });
    }).finally(() => { this._loopbackCancel = null; });
    if (this.googleCancel || gen !== this.authGen)
      throw new Error('Login cancelado.');
    const finalRedirect = redirectUriCaptured;
    let idToken = '';
    const broker = this.cfg.googleDesktopExchange === true
      ? this.googleBrokerUrl() : '';
    if (broker) {
      const r = await this.req(broker + '/desktop/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, codeVerifier: verifier,
          redirectUri: finalRedirect, clientId }),
      });
      idToken = (r.json && (r.json.idToken
        || r.json.id_token)) || '';
      if (r.code !== 200 || !idToken)
        throw new Error('Não consegui entrar com Google. '
          + 'Tente de novo.');
    } else {
      const form = 'client_id=' + encodeURIComponent(clientId)
        + '&code=' + encodeURIComponent(code)
        + '&code_verifier=' + encodeURIComponent(verifier)
        + '&redirect_uri=' + encodeURIComponent(finalRedirect)
        + '&grant_type=authorization_code';
      const r = await this.req(
        'https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type':
            'application/x-www-form-urlencoded' },
          body: form,
        });
      idToken = (r.json && r.json.id_token) || '';
      if (r.code !== 200 || !idToken)
        throw new Error('Não consegui entrar com Google. '
          + 'Tente de novo.');
    }
    if (this.googleCancel || gen !== this.authGen)
      throw new Error('Login cancelado.');
    /* Confere nonce/aud/exp do id_token (quem valida a
       assinatura e o Firebase, logo abaixo). */
    try {
      const part = String(idToken).split('.')[1] || '';
      const payload = JSON.parse(Buffer.from(
        part.replace(/-/g, '+').replace(/_/g, '/'),
        'base64').toString('utf8'));
      if (payload.nonce !== nonce
          || payload.aud !== clientId
          || (payload.iss !== 'accounts.google.com'
            && payload.iss !== 'https://accounts.google.com')
          || !payload.exp
          || payload.exp * 1000 < Date.now() - 60000)
        throw new Error('nonce');
    } catch (e) {
      throw new Error('Não consegui confirmar o login do '
        + 'Google. Tente de novo.');
    }
    const fr = await this.req(
      'https://identitytoolkit.googleapis.com/v1/'
      + 'accounts:signInWithIdp?key='
      + encodeURIComponent(this.cfg.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postBody: 'id_token=' + encodeURIComponent(idToken)
            + '&providerId=google.com'
            + '&nonce=' + encodeURIComponent(nonce),
          /* Manual credential: requestUri localhost (doc do
             Identity Platform); o loopback com porta/caminho
             nao e dominio autorizado do Firebase. */
          requestUri: 'http://localhost',
          returnIdpCredential: true, returnSecureToken: true }),
      });
    if (this.googleCancel || gen !== this.authGen)
      throw new Error('Login cancelado.');
    if (fr.code === 200 && fr.json && fr.json.idToken) {
      if (!this.saveSession(fr.json, 'google.com', gen))
        throw new Error('Login cancelado.');
      return this.state();
    }
    throw new Error(friendlyError(fr.body, fr.code));
  }
  /* Google pelo servidor de login (auth-broker/): o segredo do
     Google fica so no servidor, nunca neste aparelho. onCode
     mostra o codigo; resolve quando a pessoa autoriza. */
  async googleAuth(onCode, opts) {
    if (this._googleInFlight)
      throw new Error('O login com Google já está aberto. '
        + 'Conclua no navegador ou cancele pra tentar de novo.');
    this._googleInFlight = true;
    try {
      return await this._googleAuthInner(onCode, opts);
    } finally {
      this._googleInFlight = false;
    }
  }
  async _googleAuthInner(onCode, opts) {
    if (!this.googleReady()) {
      const e = new Error('Entrar com Google ainda está sendo '
        + 'liberado no PC. Use e-mail ou entre como convidado '
        + 'por enquanto.');
      e.code = 'google-pending-' + this.googlePendingReason();
      throw e;
    }
    if (this.googleLoopbackReady())
      return this.googleLoopbackAuth(opts || {});
    const gen = this.authGen;
    this.googleCancel = false;
    const base = this.googleBrokerUrl();
    const r = await this.req(base + '/device/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const o = r.json || {};
    if (!o.session || !o.userCode)
      throw new Error('Não consegui abrir o login do Google. Tente de novo.');
    if (onCode) onCode({ userCode: o.userCode,
      url: o.url || 'https://www.google.com/device' });
    const interval = Math.max(5, Number(o.interval) || 5);
    const deadline = Date.now()
      + Math.max(120, Number(o.expiresIn) || 1800) * 1000;
    while (Date.now() < deadline) {
      for (let i = 0; i < interval && !this.googleCancel; i++)
        await new Promise(res => setTimeout(res, 1000));
      if (this.googleCancel || gen !== this.authGen)
        throw new Error('Login cancelado.');
      const tr = await this.req(base + '/device/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session: o.session }),
      });
      const to = tr.json || {};
      if (to.status === 'ok' && to.idToken) {
        const fr = await this.req(
          'https://identitytoolkit.googleapis.com/v1/'
          + 'accounts:signInWithIdp?key='
          + encodeURIComponent(this.cfg.apiKey), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postBody: 'id_token=' + encodeURIComponent(to.idToken)
                + '&providerId=google.com',
              requestUri: 'http://localhost',
              returnIdpCredential: true, returnSecureToken: true }),
          });
        if (this.googleCancel || gen !== this.authGen)
          throw new Error('Login cancelado.');
        if (fr.code === 200 && fr.json && fr.json.idToken) {
          if (!this.saveSession(fr.json, 'google.com', gen))
            throw new Error('Login cancelado.');
          return this.state();
        }
        throw new Error(friendlyError(fr.body, fr.code));
      }
      if (to.status !== 'pending' && to.status !== 'slow_down')
        throw new Error('Não consegui entrar com Google. Tente de novo.');
    }
    throw new Error('O código venceu. Tente entrar de novo.');
  }
  async idToken(id) {
    const s = this.session();
    if (!s) return '';
    if (id && !this.identityCurrent(id)) return '';
    if (s.idToken && Date.now() < (s.expiresAt || 0)) return s.idToken;
    if (!s.refreshToken || !this.configured()) return '';
    const form = 'grant_type=refresh_token&refresh_token='
      + encodeURIComponent(s.refreshToken);
    const r = await this.req(
      'https://securetoken.googleapis.com/v1/token?key='
      + encodeURIComponent(this.cfg.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
    if (id && !this.identityCurrent(id)) return '';
    if (r.code === 200 && r.json && r.json.id_token) {
      this.saveSession(r.json, '', id ? id.gen : null);
      return r.json.id_token;
    }
    if ((r.code === 400 || r.code === 401)
        && (!id || this.identityCurrent(id))) {
      /* Sessao revogada/expirada de verdade (servidor recusou,
         nao e falta de rede): limpa pra voltar pra tela de
         entrar. Sem rede o fetch lanca e a sessao fica: entra
         offline e a sincronizacao espera. */
      this.store.set(null);
      this.sessionRevoked = true;
    }
    return '';
  }
  docUrl(path) {
    return 'https://firestore.googleapis.com/v1/projects/'
      + encodeURIComponent(this.cfg.projectId)
      + '/databases/(default)/documents/' + path;
  }
  async fsGet(path, token) {
    return this.req(this.docUrl(path), {
      headers: { Authorization: 'Bearer ' + token } });
  }
  async fsPatch(path, fields, token) {
    const mask = Object.keys(fields)
      .map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k))
      .join('&');
    return this.req(this.docUrl(path) + '?' + mask, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
  }
  /* Baixa o pacote da conta: {data, updatedAt} ou null se ainda
     nao existe. Lanca em erro de rede/permissao. */
  async download(expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) throw new Error('Sua sessão venceu. Entre de novo.');
    const token = await this.idToken(id);
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const uid = id.uid;
    const base = 'users/' + encodeURIComponent(uid);
    const meta = await this.fsGet(base + '/state/lilhub', token);
    if (!this.identityCurrent(id))
      throw new Error('Conta trocou durante a atualização.');
    if (meta.code === 404) return null;
    if (meta.code !== 200)
      throw new Error('Não consegui atualizar agora. Tente de novo.');
    const fields = (meta.json && meta.json.fields) || {};
    const updatedAt = Number(
      (fields.updatedAt && fields.updatedAt.integerValue) || 0);
    const direct = fields.dataJson && fields.dataJson.stringValue;
    if (direct) return { data: JSON.parse(direct), updatedAt };
    const generation = fields.generation
      && fields.generation.stringValue;
    const chunks = Number(
      (fields.chunks && fields.chunks.integerValue) || 0);
    if (chunks < 0 || chunks > 50) throw new Error('chunks');
    let sb = '';
    for (let i = 0; i < chunks; i++) {
      if (!this.identityCurrent(id))
        throw new Error('Conta trocou durante a atualização.');
      const cr = await this.fsGet(base + '/chunks/' + i, token);
      if (cr.code !== 200) throw new Error('chunk ' + i);
      const cf = (cr.json && cr.json.fields) || {};
      if (generation !== (cf.generation && cf.generation.stringValue))
        throw new Error('generation');
      sb += (cf.data && cf.data.stringValue) || '';
    }
    return { data: sb ? JSON.parse(sb) : null, updatedAt };
  }
  /* Sobe o pacote (chunks primeiro, meta por ultimo, igual
     Android). Devolve o updatedAt gravado. */
  async upload(data, expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) throw new Error('Sua sessão venceu. Entre de novo.');
    const token = await this.idToken(id);
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const uid = id.uid;
    const base = 'users/' + encodeURIComponent(uid);
    const json = JSON.stringify(data || {});
    const chunks = Math.max(1, Math.ceil(json.length / CHUNK));
    if (chunks > 50)
      throw new Error('Você tem muita coisa guardada. Não consegui atualizar tudo.');
    const generation = Date.now().toString(16)
      + Math.random().toString(16).slice(2);
    for (let i = 0; i < chunks; i++) {
      if (!this.identityCurrent(id))
        throw new Error('Conta trocou durante a atualização.');
      const part = json.slice(i * CHUNK, (i + 1) * CHUNK);
      const r = await this.fsPatch(base + '/chunks/' + i, {
        generation: { stringValue: generation },
        index: { integerValue: String(i) },
        data: { stringValue: part },
      }, token);
      if (r.code !== 200)
        throw new Error('Não consegui guardar tudo agora. Tente de novo.');
    }
    if (!this.identityCurrent(id))
      throw new Error('Conta trocou durante a atualização.');
    const now = Date.now();
    const mr = await this.fsPatch(base + '/state/lilhub', {
      generation: { stringValue: generation },
      chunks: { integerValue: String(chunks) },
      updatedAt: { integerValue: String(now) },
      version: { integerValue: '2' },
    }, token);
    if (mr.code !== 200)
      throw new Error('Não consegui concluir agora. Tente de novo.');
    return now;
  }
  /* Musica sincronizada em tempo real: documento pequeno
     users/{uid}/state/music_now, igual ao Android. now = JSON
     {device,song,posMs,playing,updatedAt,...}; queue = JSON da
     fila (so sobe quando muda). */
  async musicNowGet(expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) return null;
    const token = await this.idToken(id);
    if (!token || !this.identityCurrent(id)) return null;
    const uid = id.uid;
    const r = await this.fsGet('users/' + encodeURIComponent(uid)
      + '/state/music_now', token);
    if (!this.identityCurrent(id)) return null;
    if (r.code === 404) return { empty: true };
    if (r.code !== 200) return null;
    const f = (r.json && r.json.fields) || {};
    const parse = x => {
      try { return x && x.stringValue ? JSON.parse(x.stringValue) : null; }
      catch (e) { return null; }
    };
    const now = parse(f.now);
    if (!now) return { empty: true };
    return { now, queue: parse(f.queue) };
  }
  async musicNowPut(now, queue, expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) return false;
    const token = await this.idToken(id);
    if (!token || !this.identityCurrent(id)) return false;
    const uid = id.uid;
    const fields = { now: { stringValue: JSON.stringify(now) } };
    if (queue) fields.queue = { stringValue: JSON.stringify(queue) };
    const r = await this.fsPatch('users/' + encodeURIComponent(uid)
      + '/state/music_now', fields, token);
    return r.code === 200;
  }
  logout() {
    this.authGen++;
    this.googleCancel = true;
    if (this._loopbackCancel) this._loopbackCancel();
    this.store.set(null);
  }
  googleCancelAuth() {
    this.googleCancel = true;
    if (this._loopbackCancel) this._loopbackCancel();
  }
}

module.exports = { Firebase, friendlyError, CHUNK };
