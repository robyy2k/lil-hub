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
const E2E = require('./e2e');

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
  if (msg.includes('CREDENTIAL_TOO_OLD')
      || msg.includes('REQUIRES_RECENT_LOGIN'))
    return 'Por segurança, entre de novo na conta e tente '
      + 'excluir logo em seguida.';
  if (msg.includes('USER_NOT_FOUND'))
    return 'Esta conta não existe mais.';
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
  constructor(config, store, fetchFn, opts) {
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
    /* Etapa 3B E2E: DEK so via provedor do processo
       principal (e2e.js); leitura v1/v2/v3, embrulhos em
       users/{uid}/security/e2e_keys e caminho de escrita
       v3 pronto, mas DESLIGADO por padrao (E2E.WRITE_V3;
       opts.writeV3 so existe pro harness provar o caminho
       sem ligar a flag de producao). Ultima versao/keyId
       vistos por conta: nuvem v3 nunca recebe gravacao
       legivel nem envelope de outra chave por cima. */
    this._dekFor = (opts && opts.dekFor) || (() => null);
    this.writeV3 = !!(opts && opts.writeV3 === true)
      || E2E.WRITE_V3 === true;
    this._remoteVersion = {};
    this._remoteKeyId = {};
    this._musicVersion = {};
    this._musicQueue = {};
    this._musicEmpty = {};
    this._refreshPromise = null;
    this._restorePromise = null;
    this._restoreKey = '';
    this.sessionNoticeCode = '';
    this.sessionNotice = '';
  }
  dekFor(uid) {
    try { return this._dekFor(uid) || null; }
    catch (e) { return null; }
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
        ? storeStatus.warning || '' : '',
      sessionNoticeCode: this.sessionNoticeCode || '',
      sessionNotice: this.sessionNotice || '' };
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
    this.sessionNoticeCode = '';
    this.sessionNotice = '';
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
  async idToken(id, opts) {
    const s = this.session();
    if (!s) return '';
    if (id && !this.identityCurrent(id)) return '';
    if (s.idToken && Date.now() < (s.expiresAt || 0))
      return s.idToken;
    if (!s.refreshToken || !this.configured()) return '';
    if (this._refreshPromise) return this._refreshPromise;
    const gen = this.authGen;
    const uid = s.uid || '';
    const refreshToken = s.refreshToken;
    const run = (async () => {
      const form = 'grant_type=refresh_token&refresh_token='
        + encodeURIComponent(refreshToken);
      let r;
      try {
        r = await this.req(
          'https://securetoken.googleapis.com/v1/token?key='
          + encodeURIComponent(this.cfg.apiKey), {
            method: 'POST',
            headers: { 'Content-Type':
              'application/x-www-form-urlencoded' },
            body: form,
            signal: opts && opts.signal,
          });
      } catch (e) {
        /* Offline/timeout nao desloga: sessao local continua
           e a proxima abertura/volta da rede tenta de novo. */
        this.sessionNoticeCode = 'session-offline';
        this.sessionNotice = 'Sem internet agora. Sua conta '
          + 'continua conectada neste PC e atualiza quando '
          + 'a rede voltar.';
        throw e;
      }
      if (gen !== this.authGen
          || (id && !this.identityCurrent(id))) return '';
      const current = this.session();
      if (!current || current.uid !== uid
          || current.refreshToken !== refreshToken) return '';
      if (r.code === 200 && r.json && r.json.id_token) {
        this.saveSession(r.json, '', gen);
        return r.json.id_token;
      }
      const message = String((r.json && r.json.error
        && (r.json.error.message || r.json.error)) || '');
      const revoked = (r.code === 400 || r.code === 401)
        && /(TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_DISABLED|USER_NOT_FOUND|INVALID_GRANT)/i
          .test(message);
      if (revoked) {
        /* So revogacao/expiracao confirmada pelo servidor
           apaga a credencial. Erro de configuracao, limite
           ou rede nao viram logout. */
        this.authGen++;
        this.store.set(null);
        this.sessionNoticeCode = 'session-revoked';
        this.sessionNotice = 'Sua sessão venceu ou foi '
          + 'revogada. Entre de novo pra continuar.';
      }
      return '';
    })();
    this._refreshPromise = run;
    try { return await run; }
    finally {
      if (this._refreshPromise === run)
        this._refreshPromise = null;
    }
  }
  /* Abertura do app: restaura a sessao guardada e renova o
     idToken antes da interface decidir login. Offline mantem
     a conta local; revogado limpa e avisa. Uma tentativa por
     credencial/processo, salvo force (volta da rede). */
  async restoreSession(opts) {
    const s = this.session();
    if (!s || !s.uid || !s.refreshToken) return this.state();
    if (s.idToken && Date.now() < (s.expiresAt || 0)) {
      this.sessionNoticeCode = '';
      this.sessionNotice = '';
      return this.state();
    }
    const key = crypto.createHash('sha256')
      .update(String(s.uid) + '\0' + String(s.refreshToken))
      .digest('hex');
    if (this._restorePromise) return this._restorePromise;
    if (!opts || !opts.force) {
      if (this._restoreKey === key) return this.state();
    }
    this._restoreKey = key;
    const timeoutMs = Math.max(500,
      Math.min(15000, Number(opts && opts.timeoutMs) || 4500));
    const ctl = typeof AbortController === 'function'
      ? new AbortController() : null;
    const timer = ctl
      ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    const run = (async () => {
      try {
        await this.idToken(this.identity(),
          { signal: ctl ? ctl.signal : undefined });
      } catch (e) {
        /* idToken ja classificou offline sem apagar sessao. */
      } finally {
        if (timer) clearTimeout(timer);
      }
      return this.state();
    })();
    this._restorePromise = run;
    try { return await run; }
    finally {
      if (this._restorePromise === run)
        this._restorePromise = null;
    }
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
    return this.fsPatchMask(path, fields,
      Object.keys(fields), token);
  }
  /* Mascara explicita: campo na mascara e ausente do corpo
     e apagado no documento (embrulho removido nao fica
     orfao na nuvem). */
  async fsPatchMask(path, fields, maskKeys, token) {
    const mask = maskKeys
      .map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k))
      .join('&');
    return this.req(this.docUrl(path) + '?' + mask, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
  }
  async fsDelete(path, token) {
    return this.req(this.docUrl(path), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token } });
  }
  /* Baixa o pacote da conta: {data, updatedAt, version} ou
     null se ainda nao existe. v1/v2 legivel como sempre;
     v3 cifrado abre com a DEK local (e2e.js). Sem chave,
     chave errada ou versao mais nova: erro limpo em PT-BR
     e NADA e aplicado/gravado por quem chama. */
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
    const version = Number(
      (fields.version && fields.version.integerValue) || 1);
    if (!Number.isInteger(version) || version < 1)
      throw E2E.e2eError('e2e-decrypt-failed');
    if (version > 3) throw E2E.e2eError('e2e-version-newer');
    const generation = fields.generation
      && fields.generation.stringValue;
    let text = fields.dataJson && fields.dataJson.stringValue;
    if (!text) {
      const chunks = Number(
        (fields.chunks && fields.chunks.integerValue) || 0);
      if (!Number.isInteger(chunks) || chunks < 0
          || chunks > 80)
        throw E2E.e2eError('e2e-decrypt-failed');
      let sb = '';
      for (let i = 0; i < chunks; i++) {
        if (!this.identityCurrent(id))
          throw new Error('Conta trocou durante a atualização.');
        const cr = await this.fsGet(base + '/chunks/' + i, token);
        if (cr.code !== 200) throw new Error('chunk ' + i);
        const cf = (cr.json && cr.json.fields) || {};
        if (generation !== (cf.generation && cf.generation.stringValue))
          throw new Error('generation');
        if (cf.index
            && Number(cf.index.integerValue) !== i)
          throw E2E.e2eError('e2e-decrypt-failed');
        const part = cf.data && cf.data.stringValue;
        if (typeof part !== 'string'
            || part.length > CHUNK)
          throw E2E.e2eError('e2e-decrypt-failed');
        sb += part;
        if (sb.length > 80 * CHUNK)
          throw E2E.e2eError('e2e-decrypt-failed');
      }
      text = sb;
    }
    if (!text) {
      this._remoteVersion[uid] = version;
      return { data: null, updatedAt, version,
        writeV3: this.writeV3 };
    }
    /* Envelope dentro de meta v1/v2 (rebaixado) continua
       v3: nunca cai pro caminho legivel. */
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) {}
    if (E2E.isFutureEnvelope(parsed))
      throw E2E.e2eError('e2e-version-newer');
    if (version === 3 || E2E.isEnvelope(parsed, 'sync')
        || (parsed && parsed.format === E2E.FORMAT)) {
      this._remoteVersion[uid] = 3;
      E2E.validateEnvelope(parsed, 'sync');
      this._remoteKeyId[uid] = parsed.keyId;
      const dek = this.dekFor(uid);
      if (!dek) throw E2E.e2eError('e2e-key-missing');
      try {
        const plain = E2E.decryptEnvelope(dek, uid, 'sync',
          String(generation || ''), parsed);
        return { data: JSON.parse(plain), updatedAt,
          version: 3, writeV3: this.writeV3 };
      } catch (e) {
        if (e && e.code) throw e;
        throw E2E.e2eError('e2e-decrypt-failed');
      } finally { dek.fill(0); }
    }
    this._remoteVersion[uid] = version;
    return { data: JSON.parse(text), updatedAt, version,
      writeV3: this.writeV3 };
  }
  /* Sobe o pacote (chunks primeiro, meta por ultimo, igual
     Android). Devolve o updatedAt gravado.
     Etapa 3B: com a escrita v3 LIGADA, o pacote sobe como
     envelope AES-256-GCM (IV aleatorio de 12 bytes, AAD
     formato|versao|tipo|conta|generation|keyId) e o meta
     vai version=3. Sem DEK, com DEK de outra chave que a
     nuvem v3 vista, ou pacote grande demais pros 50
     chunks: aborta ANTES do primeiro PATCH, sem gravar
     legivel, sem apagar a nuvem e sem tocar no local.
     Com a flag DESLIGADA (padrao): v2 como sempre, e
     nuvem ja v3 recusa qualquer gravacao por cima. */
  async upload(data, expectedUid, remoteVersion) {
    const id = this.identity(expectedUid);
    if (!id) throw new Error('Sua sessão venceu. Entre de novo.');
    const remote = Math.max(Number(remoteVersion) || 0,
      this._remoteVersion[id.uid] || 0);
    if (remote > 3) throw E2E.e2eError('e2e-version-newer');
    if (!this.writeV3 && remote >= 3)
      throw E2E.e2eError('e2e-write-disabled');
    const token = await this.idToken(id);
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const uid = id.uid;
    /* Versao remota desconhecida (app recem-aberto, sem
       download ainda): confere o meta antes de gravar,
       pra nunca rebaixar nuvem v3 por desconhecimento. */
    if (this._remoteVersion[uid] === undefined
        && !(Number(remoteVersion) > 0)) {
      const meta = await this.fsGet('users/'
        + encodeURIComponent(uid) + '/state/lilhub', token);
      if (!this.identityCurrent(id))
        throw new Error('Conta trocou durante a atualização.');
      if (meta.code === 200) {
        const f = (meta.json && meta.json.fields) || {};
        const v = Number(
          (f.version && f.version.integerValue) || 1);
        if (v > 3) throw E2E.e2eError('e2e-version-newer');
        this._remoteVersion[uid] = v;
        if (!this.writeV3 && v >= 3)
          throw E2E.e2eError('e2e-write-disabled');
        if (this.writeV3 && v >= 3
            && !this._remoteKeyId[uid])
          await this.download(uid);
      } else if (meta.code === 404) {
        this._remoteVersion[uid] = 0;
      }
    }
    const base = 'users/' + encodeURIComponent(uid);
    const json = JSON.stringify(data || {});
    const generation = Date.now().toString(16)
      + Math.random().toString(16).slice(2);
    let text = json;
    let version = 2;
    if (this.writeV3) {
      const dek = this.dekFor(uid);
      if (!dek) throw E2E.e2eError('e2e-key-missing');
      try {
        if (remote >= 3 && this._remoteKeyId[uid]
            && this._remoteKeyId[uid] !== E2E.keyIdOf(dek))
          throw E2E.e2eError('e2e-keys-conflict');
        text = JSON.stringify(E2E.sealEnvelopeForCloud(
          dek, uid, 'sync', generation, json, true));
        version = 3;
      } finally { dek.fill(0); }
    }
    const chunks = Math.max(1, Math.ceil(text.length / CHUNK));
    /* Legivel ate 50 partes; envelope v3 ate 80 (base64
       cresce ~33%), igual Android e regras locais. */
    if (chunks > (version === 3 ? 80 : 50))
      throw new Error('Você tem muita coisa guardada. Não consegui atualizar tudo.');
    for (let i = 0; i < chunks; i++) {
      if (!this.identityCurrent(id))
        throw new Error('Conta trocou durante a atualização.');
      const part = text.slice(i * CHUNK, (i + 1) * CHUNK);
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
      version: { integerValue: String(version) },
    }, token);
    if (mr.code !== 200)
      throw new Error('Não consegui concluir agora. Tente de novo.');
    this._remoteVersion[uid] = version;
    if (version === 3) {
      try {
        this._remoteKeyId[uid] = JSON.parse(text).keyId;
      } catch (e) {}
    }
    return now;
  }
  /* Embrulhos da chave: users/{uid}/security/e2e_keys.
     Baixar e leitura: vale com a flag desligada (regra
     ainda nao publicada devolve recusa limpa, nada muda).
     Subir e escrita: so com WRITE_V3 ligado; desligado,
     recusa antes de qualquer pedido. Documento invalido
     ou de outra chave aborta sem tocar local/nuvem (a
     conferencia de chave fica no keystore, na importacao;
     aqui o schema fechado ja e validado). */
  async e2eKeysGet(expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) throw new Error('Sua sessão venceu. Entre de novo.');
    const token = await this.idToken(id);
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const r = await this.fsGet('users/'
      + encodeURIComponent(id.uid) + '/security/e2e_keys',
      token);
    if (!this.identityCurrent(id))
      throw new Error('Conta trocou durante a atualização.');
    if (r.code === 404) return { exists: false, doc: null };
    if (r.code === 401 || r.code === 403)
      throw E2E.e2eError('e2e-rules-pending');
    if (r.code !== 200)
      throw new Error('Não consegui conferir os embrulhos da chave agora. Nada foi alterado.');
    const doc = E2E.keysDocFromFields(
      (r.json && r.json.fields) || {});
    return { exists: true,
      doc: E2E.buildKeysDoc(doc) };
  }
  async e2eKeysPut(doc, expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) throw new Error('Sua sessão venceu. Entre de novo.');
    if (!this.writeV3)
      throw E2E.e2eError('e2e-write-disabled');
    /* Valida antes de qualquer pedido de escrita. */
    const fields = E2E.keysDocToFields(doc);
    const token = await this.idToken(id);
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const r = await this.fsPatchMask('users/'
      + encodeURIComponent(id.uid) + '/security/e2e_keys',
      fields,
      /* Mascara canonica + campos legados: a primeira
         escrita canonica apaga password/recovery antigos
         do documento (updateMask sem campo = delete). */
      ['format', 'version', 'keyId', 'updatedAt',
        'passwordWrap', 'recoveryWrap',
        'password', 'recovery'],
      token);
    if (!this.identityCurrent(id))
      throw new Error('Conta trocou durante a atualização.');
    if (r.code === 401 || r.code === 403)
      throw E2E.e2eError('e2e-rules-pending');
    if (r.code !== 200)
      throw new Error('Não consegui enviar os embrulhos da chave agora. Nada foi apagado.');
    return true;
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
    if (r.code === 404) {
      this._musicEmpty[uid] = true;
      return { empty: true };
    }
    if (r.code !== 200) return null;
    this._musicEmpty[uid] = false;
    const f = (r.json && r.json.fields) || {};
    /* Campo v3 = envelope JSON cifrado; campo legado =
       JSON legivel v1/v2. Mistura (now v3 + queue antiga)
       abre cada campo do seu jeito. Sem DEK ou tag
       invalida: locked, sem aplicar nada e sem gravar
       legivel por cima (musicNowPut bloqueia). */
    const openField = (field, name) => {
      const raw = field && field.stringValue;
      if (!raw) return { value: null, version: 0 };
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (e) {
        return { value: null, version: 0 };
      }
      if (E2E.isEnvelope(parsed, 'music_now')) {
        const dek = this.dekFor(uid);
        if (!dek) throw E2E.e2eError('e2e-key-missing');
        try {
          const plain = E2E.decryptEnvelope(dek, uid,
            'music_now', name, parsed);
          return { value: JSON.parse(plain), version: 3 };
        } catch (e) {
          if (e && e.code) throw e;
          throw E2E.e2eError('e2e-decrypt-failed');
        } finally { dek.fill(0); }
      }
      if (E2E.isFutureEnvelope(parsed))
        throw E2E.e2eError('e2e-version-newer');
      if (parsed && parsed.format === E2E.FORMAT)
        throw E2E.e2eError('e2e-decrypt-failed');
      return { value: parsed, version: 2 };
    };
    try {
      const nowPart = openField(f.now, 'now');
      const queuePart = openField(f.queue, 'queue');
      this._musicVersion[uid] = Math.max(nowPart.version,
        queuePart.version);
      /* Fila lida fica em memoria pra primeira escrita v3
         nao deixar queue legivel orfa no documento. */
      if (queuePart.value)
        this._musicQueue[uid] = queuePart.value;
      if (!nowPart.value) return { empty: true };
      return { now: nowPart.value, queue: queuePart.value,
        version: this._musicVersion[uid] };
    } catch (e) {
      this._musicVersion[uid] = 3;
      return { locked: true,
        code: (e && e.code) || 'e2e-decrypt-failed',
        error: (e && e.message)
          || E2E.ERRORS['e2e-decrypt-failed'] };
    }
  }
  async musicNowPut(now, queue, expectedUid) {
    const id = this.identity(expectedUid);
    if (!id) return false;
    /* Escrita v3 desligada: music_now ja cifrado nao recebe
       now/queue legivel por cima (Connect fica so local
       ate a etapa da escrita). */
    if (!this.writeV3 && this._musicVersion[id.uid] >= 3)
      return false;
    const uid = id.uid;
    /* Versao desconhecida: le antes de gravar, pra nao
       rebaixar music_now v3 nem deixar queue legivel. */
    if (this._musicVersion[uid] === undefined) {
      const seen = await this.musicNowGet(uid);
      if (seen && seen.locked) return false;
      if (!this.writeV3 && this._musicVersion[uid] >= 3)
        return false;
    }
    let fields = null;
    if (this.writeV3) {
      /* Caminho v3: sem DEK nao grava nada (nem legivel).
         Queue ausente na chamada mas legivel na nuvem:
         sela a fila lida; sem fila conhecida, nao grava
         pra nao deixar queue legivel orfa. */
      const effectiveQueue = queue
        || this._musicQueue[uid] || null;
      if (!effectiveQueue && !this._musicEmpty[uid]
          && this._musicVersion[uid] !== 3)
        return false;
      const dek = this.dekFor(uid);
      if (!dek) return false;
      try {
        fields = { now: { stringValue: JSON.stringify(
          E2E.sealEnvelopeForCloud(dek, uid, 'music_now',
            'now', JSON.stringify(now), true)) } };
        if (effectiveQueue)
          fields.queue = { stringValue: JSON.stringify(
            E2E.sealEnvelopeForCloud(dek, uid, 'music_now',
              'queue', JSON.stringify(effectiveQueue),
              true)) };
      } catch (e) { return false; }
      finally { dek.fill(0); }
      if (effectiveQueue) this._musicQueue[uid] = effectiveQueue;
    } else {
      fields = { now: { stringValue: JSON.stringify(now) } };
      if (queue)
        fields.queue = { stringValue: JSON.stringify(queue) };
      if (queue) this._musicQueue[uid] = queue;
    }
    /* Tetos das regras locais: estourar aborta sem gravar. */
    if (fields.now.stringValue.length > 262144
        || (fields.queue
          && fields.queue.stringValue.length > 786432))
      return false;
    const token = await this.idToken(id);
    if (!token || !this.identityCurrent(id)) return false;
    const r = await this.fsPatch('users/' + encodeURIComponent(uid)
      + '/state/music_now', fields, token);
    if (r.code === 200) {
      this._musicVersion[uid] = this.writeV3 ? 3 : 2;
      this._musicEmpty[uid] = false;
    }
    return r.code === 200;
  }
/* Exclusao real da conta (Ajustes/Conta), so processo
     principal: reautentica (senha da conta de e-mail, ou
     login recente do Google), limpa os documentos da
     nuvem que as regras atuais permitem e so entao apaga
     a conta no Firebase Auth. Regras locais nao permitem
     DELETE em documento nenhum: quando o DELETE e
     recusado, o documento e sobrescrito vazio pelo PATCH
     permitido (meta/chunks/music_now) e o retorno diz
     cloudScrubbed, sem fingir que o documento sumiu.
     Embrulhos E2E existentes sem DELETE bloqueiam ANTES
     de qualquer limpeza (a escrita v3 desligada tambem
     nao substitui embrulho): erro honesto, nada apagado.
     Senha/e-mail/UID/token nunca voltam pra interface. */
  async deleteAccount(password) {
    const id = this.identity();
    if (!id || !this.configured())
      throw new Error('Entre na sua conta pra excluir.');
    const session = this.session() || {};
    const provider = String(session.provider || '');
    const fail = (code, message) => {
      const e = new Error(message); e.code = code; throw e;
    };
    /* 1) Reautenticacao fresca, mesma conta. */
    if (provider === 'password' || password) {
      if (!password)
        fail('reauth-password',
          'Digite a senha da conta pra confirmar a exclusão.');
      if (!session.email)
        fail('reauth-login',
          'Por segurança, saia, entre de novo e tente '
          + 'excluir logo em seguida.');
      const r = await this.req(
        'https://identitytoolkit.googleapis.com/v1/'
        + 'accounts:signInWithPassword?key='
        + encodeURIComponent(this.cfg.apiKey), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: session.email,
            password, returnSecureToken: true }),
        });
      if (!this.identityCurrent(id))
        fail('account-changed',
          'A conta mudou. Nada foi excluído.');
      if (r.code !== 200 || !r.json
          || r.json.localId !== id.uid)
        fail('reauth-password',
          'Senha não confere. Nada foi excluído.');
      if (!this.saveSession(r.json, 'password', id.gen))
        fail('account-changed',
          'A conta mudou. Nada foi excluído.');
    }
    const token = await this.idToken(id);
    if (!token || !this.identityCurrent(id))
      fail('reauth-login',
        'Sua sessão venceu. Entre de novo e tente excluir '
        + 'logo em seguida. Nada foi excluído.');
    if (provider !== 'password' && !password) {
      /* Google/outro: sem senha pra pedir aqui, o Auth so
         apaga com login recente. Confere auth_time antes
         de limpar qualquer dado. */
      let authTime = 0;
      try {
        const part = String(token).split('.')[1] || '';
        const payload = JSON.parse(Buffer.from(
          part.replace(/-/g, '+').replace(/_/g, '/'),
          'base64').toString('utf8'));
        authTime = Number(payload.auth_time) || 0;
      } catch (e) {}
      if (!authTime
          || Date.now() - authTime * 1000 > 5 * 60 * 1000)
        fail('reauth-google',
          'Por segurança, saia, entre de novo '
          + 'e tente excluir logo em seguida. '
          + 'Nada foi excluído.');
    }
    const uid = id.uid;
    const base = 'users/' + encodeURIComponent(uid);
    const check = () => {
      if (!this.identityCurrent(id))
        fail('account-changed',
          'A conta mudou durante a exclusão. '
          + 'Confira o estado antes de tentar de novo.');
    };
    /* 2) Embrulhos E2E primeiro: se existem e nao da pra
       apagar, para sem tocar nos outros dados. */
    const keysPath = base + '/security/e2e_keys';
    const keysGet = await this.fsGet(keysPath, token);
    check();
    if (keysGet.code === 200 || keysGet.code === 401
        || keysGet.code === 403) {
      const del = await this.fsDelete(keysPath, token);
      check();
      if (del.code !== 200 && del.code !== 204
          && del.code !== 404)
        fail('cloud-e2e-keys',
          'Não consegui excluir agora: os embrulhos da '
          + 'chave da nuvem existem e as regras atuais não '
          + 'permitem apagá-los por aqui. Nada foi excluído; '
          + 'tente de novo depois que as regras forem '
          + 'atualizadas.');
    } else if (keysGet.code !== 404) {
      fail('cloud-unavailable',
        'Não consegui conferir sua nuvem agora. '
        + 'Nada foi excluído.');
    }
    /* 3) Documentos do pacote/Connect: DELETE real quando
       permitido; senao sobrescreve vazio (scrub). Chunks
       0..79 todos, inclusive resto de pacote maior antigo. */
    let scrubbed = false;
    const generation = 'excluido-' + Date.now().toString(16)
      + Math.random().toString(16).slice(2, 10);
    const metaGet = await this.fsGet(
      base + '/state/lilhub', token);
    check();
    const metaFields = (metaGet.json
      && metaGet.json.fields) || {};
    const metaVersion = Math.max(1, Math.min(3, Number(
      (metaFields.version
        && metaFields.version.integerValue) || 2) || 2));
    const musicGet = await this.fsGet(
      base + '/state/music_now', token);
    check();
    const musicFields = (musicGet.json
      && musicGet.json.fields) || {};
    const musicEnvelope = ['now', 'queue'].some(k => {
      const v = musicFields[k]
        && musicFields[k].stringValue;
      return typeof v === 'string'
        && v.startsWith('{"format":"lilhub-e2e"');
    });
    const wipeDoc = async (path, scrub) => {
      const del = await this.fsDelete(path, token);
      check();
      if (del.code === 200 || del.code === 204
          || del.code === 404) return;
      const r = await scrub();
      check();
      if (r.code !== 200)
        fail('cloud-partial',
          'A limpeza da nuvem parou no meio e a conta '
          + 'NÃO foi excluída. Confira a internet e tente '
          + 'excluir de novo.');
      scrubbed = true;
    };
    for (let from = 0; from < 80; from += 8) {
      const batch = [];
      for (let i = from; i < Math.min(80, from + 8); i++) {
        const at = i;
        batch.push(wipeDoc(base + '/chunks/' + at, () =>
          this.fsPatch(base + '/chunks/' + at, {
            generation: { stringValue: generation },
            index: { integerValue: String(at) },
            data: { stringValue: '' },
          }, token)));
      }
      await Promise.all(batch);
      check();
    }
    await wipeDoc(base + '/state/music_now', () =>
      this.fsPatchMask(base + '/state/music_now', {
        now: { stringValue: musicEnvelope
          ? '{"format":"lilhub-e2e"}' : '{}' },
      }, ['now', 'queue'], token));
    await wipeDoc(base + '/state/lilhub', () =>
      this.fsPatchMask(base + '/state/lilhub', {
        generation: { stringValue: generation },
        chunks: { integerValue: '1' },
        updatedAt: { integerValue: String(Date.now()) },
        version: { integerValue: String(metaVersion) },
      }, ['generation', 'chunks', 'updatedAt', 'version',
        'dataJson'], token));
    /* 4) Conta no Auth por ultimo, com token fresco. */
    const fresh = await this.idToken(id);
    check();
    const r = await this.req(
      'https://identitytoolkit.googleapis.com/v1/'
      + 'accounts:delete?key='
      + encodeURIComponent(this.cfg.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: fresh || token }),
      });
    if (r.code !== 200)
      fail('auth-delete-failed',
        'Os dados da nuvem foram limpos, mas a conta não '
        + 'foi excluída agora. Entre de novo e tente '
        + 'excluir outra vez.');
    this.authGen++;
    this.googleCancel = true;
    if (this._loopbackCancel) this._loopbackCancel();
    this._restoreKey = '';
    this.sessionNoticeCode = '';
    this.sessionNotice = '';
    this.store.set(null);
    delete this._remoteVersion[uid];
    delete this._remoteKeyId[uid];
    delete this._musicVersion[uid];
    delete this._musicQueue[uid];
    delete this._musicEmpty[uid];
    return { deleted: true, cloudScrubbed: scrubbed };
  }
  logout() {
    this.authGen++;
    this.googleCancel = true;
    if (this._loopbackCancel) this._loopbackCancel();
    this._restoreKey = '';
    this.sessionNoticeCode = '';
    this.sessionNotice = '';
    this.store.set(null);
  }
  googleCancelAuth() {
    this.googleCancel = true;
    if (this._loopbackCancel) this._loopbackCancel();
  }
}

module.exports = { Firebase, friendlyError, CHUNK, E2E };
