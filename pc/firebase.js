'use strict';
/* Firebase Auth + Firestore pelas APIs REST oficiais, igual ao
   Android (HubFeatures): mesma conta, mesmo caminho
   users/{uid}/state/lilhub + users/{uid}/chunks/{n}, pacote
   dividido em partes de 400 mil caracteres com generation.
   Roda no processo principal do Electron: a configuracao do
   projeto e a sessao nunca aparecem na interface. */
const CHUNK = 400000;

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
  return 'Não consegui entrar agora. Tente de novo em instantes.';
}

class Firebase {
  /* config: {apiKey, projectId, googleOAuthClientId,
     googleOAuthClientSecret}; store: {get(), set(session|null)}
     guarda {uid,email,provider,idToken,refreshToken,expiresAt};
     fetchFn injetavel pros testes. */
  constructor(config, store, fetchFn) {
    this.cfg = config || {};
    this.store = store;
    this.fetch = fetchFn || ((...a) => fetch(...a));
  }
  configured() {
    return !!(this.cfg.apiKey && this.cfg.projectId
      && !String(this.cfg.apiKey).startsWith('COLE_'));
  }
  googleConfigured() {
    return this.configured() && !!this.cfg.googleOAuthClientId
      && !!this.cfg.googleOAuthClientSecret;
  }
  session() { return this.store.get() || null; }
  logged() {
    const s = this.session();
    return !!(s && s.uid && s.refreshToken);
  }
  state() {
    const s = this.session();
    return { configured: this.configured(),
      google: this.googleConfigured(), logged: this.logged(),
      email: s ? s.email || '' : '',
      provider: s ? s.provider || '' : '' };
  }
  saveSession(o, provider) {
    const prev = this.session() || {};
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
    this.store.set(s);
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
    if (r.code === 200 && r.json && r.json.idToken) {
      this.saveSession(r.json, 'password');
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
  /* Google pelo fluxo de codigo pra TVs/dispositivos limitados,
     igual ao Android. onCode({userCode,url}) mostra o codigo;
     resolve quando a pessoa autoriza. cancel() interrompe. */
  async googleAuth(onCode) {
    if (!this.googleConfigured())
      throw new Error('Entrar com Google ainda não está liberado nesta versão.');
    this.googleCancel = false;
    const form = m => Object.entries(m)
      .map(([k, v]) => encodeURIComponent(k) + '='
        + encodeURIComponent(v)).join('&');
    const r = await this.req('https://oauth2.googleapis.com/device/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ client_id: this.cfg.googleOAuthClientId,
        scope: 'openid email profile' }),
    });
    const o = r.json || {};
    if (!o.device_code)
      throw new Error('Não consegui abrir o login do Google. Tente de novo.');
    const verify = o.verification_url || 'https://www.google.com/device';
    const complete = o.verification_url_complete
      || verify + (verify.includes('?') ? '&' : '?')
        + 'user_code=' + encodeURIComponent(o.user_code || '');
    if (onCode) onCode({ userCode: o.user_code || '', url: complete });
    const interval = Math.max(5, Number(o.interval) || 5);
    const deadline = Date.now()
      + Math.max(120, Number(o.expires_in) || 1800) * 1000;
    while (Date.now() < deadline) {
      for (let i = 0; i < interval && !this.googleCancel; i++)
        await new Promise(res => setTimeout(res, 1000));
      if (this.googleCancel) throw new Error('Login cancelado.');
      const tr = await this.req('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ client_id: this.cfg.googleOAuthClientId,
          client_secret: this.cfg.googleOAuthClientSecret,
          device_code: o.device_code,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
      });
      const to = tr.json || {};
      if (to.id_token) {
        const fr = await this.req(
          'https://identitytoolkit.googleapis.com/v1/'
          + 'accounts:signInWithIdp?key='
          + encodeURIComponent(this.cfg.apiKey), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postBody: 'id_token=' + encodeURIComponent(to.id_token)
                + '&providerId=google.com',
              requestUri: 'http://localhost',
              returnIdpCredential: true, returnSecureToken: true }),
          });
        if (fr.code === 200 && fr.json && fr.json.idToken) {
          this.saveSession(fr.json, 'google.com');
          return this.state();
        }
        throw new Error(friendlyError(fr.body, fr.code));
      }
      if (to.error !== 'authorization_pending'
          && to.error !== 'slow_down')
        throw new Error('Não consegui entrar com Google. Tente de novo.');
    }
    throw new Error('O código venceu. Tente entrar de novo.');
  }
  async idToken() {
    const s = this.session();
    if (!s) return '';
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
    if (r.code === 200 && r.json && r.json.id_token) {
      this.saveSession(r.json, '');
      return r.json.id_token;
    }
    if (r.code === 400 || r.code === 401) {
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
  async download() {
    const token = await this.idToken();
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const uid = this.session().uid;
    const base = 'users/' + encodeURIComponent(uid);
    const meta = await this.fsGet(base + '/state/lilhub', token);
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
  async upload(data) {
    const token = await this.idToken();
    if (!token) throw new Error('Sua sessão venceu. Entre de novo.');
    const uid = this.session().uid;
    const base = 'users/' + encodeURIComponent(uid);
    const json = JSON.stringify(data || {});
    const chunks = Math.max(1, Math.ceil(json.length / CHUNK));
    if (chunks > 50)
      throw new Error('Você tem muita coisa guardada. Não consegui atualizar tudo.');
    const generation = Date.now().toString(16)
      + Math.random().toString(16).slice(2);
    for (let i = 0; i < chunks; i++) {
      const part = json.slice(i * CHUNK, (i + 1) * CHUNK);
      const r = await this.fsPatch(base + '/chunks/' + i, {
        generation: { stringValue: generation },
        index: { integerValue: String(i) },
        data: { stringValue: part },
      }, token);
      if (r.code !== 200)
        throw new Error('Não consegui guardar tudo agora. Tente de novo.');
    }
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
  async musicNowGet() {
    const token = await this.idToken();
    if (!token) return null;
    const uid = this.session().uid;
    const r = await this.fsGet('users/' + encodeURIComponent(uid)
      + '/state/music_now', token);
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
  async musicNowPut(now, queue) {
    const token = await this.idToken();
    if (!token) return false;
    const uid = this.session().uid;
    const fields = { now: { stringValue: JSON.stringify(now) } };
    if (queue) fields.queue = { stringValue: JSON.stringify(queue) };
    const r = await this.fsPatch('users/' + encodeURIComponent(uid)
      + '/state/music_now', fields, token);
    return r.code === 200;
  }
  logout() { this.store.set(null); }
}

module.exports = { Firebase, friendlyError, CHUNK };
