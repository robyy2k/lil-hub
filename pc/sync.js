'use strict';
/* Dados + conta no PC, no mesmo formato do Android:
   prefs = { chave: {t, v} } em localStorage, num namespace
   por identidade (lilhub_prefs_v2:uid:<uid>,
   lilhub_prefs_v2:guest:<guestId> ou :anon). Logout/troca
   de conta nunca mostra perfil/addons/historico/Continuar
   da conta anterior: o convidado nasce zerado e outra
   conta so ve os dados dela. Sincroniza com celular/
   projetor pela mesma conta (merge.js). */
(function () {
  const M = window.LilMerge;
  const KEY = 'lilhub_prefs_v2';
  const ID_KEY = 'lilhub_identity_v1';
  /* Comeca anonimo e vazio: nada da identidade anterior e
     lido/renderizado antes do Account.init conferir a
     sessao no processo principal. */
  let identity = { kind: 'anon' };
  let identityGen = 0;
  let prefs = {};
  const listeners = [];
  let applyingRemote = false;
  let lastKnownLists = {};
  let account = { configured: false, google: false,
    googleReady: false, googlePending: '', logged: false,
    uid: '', email: '', provider: '',
    sessionStorage: '', sessionWarningCode: '',
    sessionWarning: '', sessionNoticeCode: '',
    sessionNotice: '' };
  let syncingGen = 0, syncTimer = 0, autoTimer = 0;
  let deletingAccount = false;
  /* Etapa 3B E2E: ultimo estado da nuvem cifrada pra UI
     (Seguranca da nuvem). Sem chave/erro de abertura, o
     sync para antes de gravar: nada legivel por cima de
     nuvem v3 e nenhum lixo aplicado local. */
  let e2eState = { remoteVersion: 0, code: '', error: '' };
  let onSyncUi = () => {};
  let onRemoteApplied = () => {};
  let onIdentitySwitch = () => {};
  let onProfileChange = () => {};
  const scopeOf = id => !id || id.kind === 'anon' ? 'anon'
    : id.kind === 'uid' ? 'uid:' + id.uid
    : 'guest:' + id.guestId;
  const scopeKey = id => KEY + ':' + scopeOf(id || identity);
  function readPointer() {
    try {
      const p = JSON.parse(localStorage.getItem(ID_KEY) || 'null');
      if (p && p.kind === 'uid' && p.uid)
        return { kind: 'uid', uid: String(p.uid) };
      if (p && p.kind === 'guest' && p.guestId)
        return { kind: 'guest', guestId: String(p.guestId) };
      if (p && p.kind === 'anon')
        return { kind: 'anon',
          guestId: p.guestId ? String(p.guestId) : '' };
    } catch (e) {}
    return null;
  }
  function loadScope(id) {
    prefs = {};
    try {
      const raw = JSON.parse(
        localStorage.getItem(scopeKey(id)) || '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw))
        prefs = raw;
    } catch (e) { prefs = {}; }
  }
  function newGuestId() {
    const c = window.crypto;
    return 'convidado-' + (c && c.randomUUID
      ? c.randomUUID()
      : Date.now().toString(36)
        + Math.random().toString(36).slice(2));
  }
  /* Troca de identidade: geracao nova cancela sync/poll/
     resposta atrasada, timers param, namespace troca e o
     app limpa a memoria (onIdentitySwitch). A nuvem e o
     namespace local da conta anterior ficam intactos. */
  function switchIdentity(next) {
    if (scopeOf(next) === scopeOf(identity)
        && identityGen > 0) return false;
    const prev = identity;
    identityGen++;
    e2eState = { remoteVersion: 0, code: '', error: '' };
    clearTimeout(syncTimer);
    identity = next;
    loadScope(next);
    try {
      localStorage.setItem(ID_KEY, JSON.stringify(next));
    } catch (e) {}
    snapshotLists();
    try { onIdentitySwitch(next, prev); } catch (e) {}
    onSyncUi(account);
    return true;
  }
  function enterGuest(fresh) {
    const pointer = readPointer();
    const guestId = !fresh && pointer && pointer.guestId
        ? pointer.guestId
      : identity.kind === 'guest' && !fresh
        ? identity.guestId : newGuestId();
    switchIdentity({ kind: 'guest', guestId });
    return identity;
  }
  function exitGuest() {
    switchIdentity({ kind: 'anon',
      guestId: identity.kind === 'guest'
        ? identity.guestId : '' });
    return identity;
  }

  const typeOf = v => typeof v === 'boolean' ? 'b'
    : typeof v === 'number'
      ? (Number.isInteger(v) && Math.abs(v) > 2147483647 ? 'l' : 'i')
      : 's';
  function persist() {
    try {
      localStorage.setItem(scopeKey(), JSON.stringify(prefs));
    } catch (e) {}
  }
  function get(key, def) {
    const e = prefs[key];
    return e ? e.v : def;
  }
  function getJson(key, def) {
    const v = get(key, null);
    if (v == null) return def;
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch (e) { return def; }
  }
  function set(key, value, forceType) {
    const t = forceType || typeOf(value);
    const v = t === 's' && typeof value !== 'string'
      ? JSON.stringify(value) : value;
    const prev = prefs[key];
    if (prev && prev.t === t && prev.v === v) return;
    prefs[key] = { t, v };
    persist();
    changed(key);
  }
  function del(key) {
    if (!(key in prefs)) return;
    delete prefs[key];
    persist();
    changed(key);
  }
  function snapshotLists() {
    M.UNION_KEYS.forEach(k => {
      lastKnownLists[k] = get(k, '[]');
    });
    lastKnownLists.playlists = get('playlists', '{}');
  }
  function itemIds(json, playlists) {
    const out = new Set();
    try {
      const o = JSON.parse(json || (playlists ? '{}' : '[]'));
      if (playlists) Object.keys(o).forEach(k => out.add(k));
      else (o || []).forEach(x => out.add(M.itemKey(x)));
    } catch (e) {}
    return out;
  }
  /* Exclusao em lista vira lapide, senao a uniao traz de volta. */
  function recordListDiff(key) {
    const pl = key === 'playlists';
    const nowJson = get(key, pl ? '{}' : '[]');
    const before = itemIds(lastKnownLists[key], pl);
    const after = itemIds(nowJson, pl);
    lastKnownLists[key] = nowJson;
    const tomb = getJson('lilhub_tombstones', {});
    const readded = getJson('lilhub_readded', {});
    tomb[key] = tomb[key] || {}; readded[key] = readded[key] || {};
    const now = Date.now();
    let dirty = false;
    before.forEach(id => {
      if (!after.has(id)) { tomb[key][id] = now; dirty = true; }
    });
    after.forEach(id => {
      if (!before.has(id)) { readded[key][id] = now; dirty = true; }
    });
    if (dirty) {
      prefs.lilhub_tombstones = { t: 's', v: JSON.stringify(tomb) };
      prefs.lilhub_readded = { t: 's', v: JSON.stringify(readded) };
      persist();
    }
  }
  function changed(key) {
    listeners.forEach(fn => { try { fn(key); } catch (e) {} });
    if (applyingRemote) return;
    if (key === 'lilhub_tombstones' || key === 'lilhub_readded'
        || key === 'taste_profiles_deleted'
        || key === 'addons_deleted' || key === 'lilhub_key_at')
      return;
    if (M.UNION_KEYS.includes(key) || key === 'playlists')
      recordListDiff(key);
    if (M.deviceKey(key)) return;
    /* Timestamp por chave: no merge vence quem mexeu por
       ultimo naquela chave, nao o pacote inteiro. */
    const keyAt = getJson('lilhub_key_at', {});
    keyAt[key] = Date.now();
    prefs.lilhub_key_at = { t: 's', v: JSON.stringify(keyAt) };
    prefs.fb_data_changed_at = { t: 'l', v: Date.now() };
    persist();
    if (!deletingAccount && identity.kind === 'uid'
        && account.logged && account.uid === identity.uid
        && get('fb_sync_auto', true)) {
      clearTimeout(syncTimer);
      const gen = identityGen;
      syncTimer = setTimeout(() => {
        if (gen === identityGen) syncNow(false);
      }, 6000);
    }
  }

  /* Migracao da v1 do PC (chaves soltas): so na identidade
     confirmada na abertura (sessao/convidado legado), nunca
     adotando dado sem dono numa conta nova. */
  function migrateV1(allow) {
    if (!allow || Object.keys(prefs).length) return;
    const old = k => {
      try { return JSON.parse(localStorage.getItem(k)); }
      catch (e) { return null; }
    };
    const liked = old('liked');
    if (Array.isArray(liked) && liked.length)
      prefs.liked = { t: 's', v: JSON.stringify(liked.map(songJson)) };
    const mylist = old('mylist');
    if (Array.isArray(mylist) && mylist.length)
      prefs.jam_mylist = { t: 's',
        v: JSON.stringify(mylist.map(itemJson)) };
    const cont = old('continue');
    if (cont && typeof cont === 'object') {
      const arr = Object.values(cont).map(x => ({
        id: x.item.id, type: x.item.type, title: x.item.title,
        image: x.item.poster || '', backdrop: x.item.backdrop || '',
        season: x.season || 0, episode: x.episode || 0, profile: '',
        pos: Math.floor((x.pos || 0) * 1000),
        dur: Math.floor((x.dur || 0) * 1000), updatedAt: x.at || 0,
        extra: (x.item.genres || []).join(', '), extra2: '',
        origTitle: x.item.origTitle || x.item.title, origSyn: '',
      }));
      if (arr.length)
        prefs.jam_continue = { t: 's', v: JSON.stringify(arr) };
    }
    const rd = old('rd_token');
    if (rd) prefs.rd_token = { t: 's', v: String(rd) };
    const extra = old('extra_addon');
    if (extra) prefs.pc_extra_addon = { t: 's', v: String(extra) };
    persist();
    ['liked', 'mylist', 'continue', 'rd_token', 'extra_addon']
      .forEach(k => {
        try { localStorage.removeItem(k); } catch (e) {}
      });
  }
  function dropLegacy() {
    [KEY, 'liked', 'mylist', 'continue', 'rd_token',
      'extra_addon'].forEach(k => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
  }
  function songJson(s) {
    return { id: s.id || '', title: s.title || '',
      artist: s.artist || '', album: s.album || '',
      albumId: s.albumId || '', artistId: s.artistId || '',
      image: s.image || s.cover || '', enc: s.enc || '',
      duration: s.duration || s.dur || 0, source: s.source || 'yt',
      manualQueue: !!s.manualQueue,
      contextQueue: !!s.contextQueue,
      queueReason: s.queueReason || '',
      viewCount: s.viewCount || 0, year: s.year || 0 };
  }
  function itemJson(it) {
    return { id: it.id || '', title: it.title || '',
      sub: it.sub || [it.year, (it.genres || []).join(', ')]
        .filter(Boolean).join(' · '),
      image: it.image || it.poster || '',
      backdrop: it.backdrop || '',
      extra: it.extra || (it.genres || []).join(', '),
      extra2: it.extra2 || '', kind2: it.kind2 || it.type || '',
      rating: it.rating || 0,
      origTitle: it.origTitle || it.title || '',
      origSyn: it.origSyn || '' };
  }

  /* ---------- perfis (mesmos do Android) ---------- */
  const PROFILE_COLORS = ['#1DB954', '#E50914', '#EC4899', '#3B82F6',
    '#F59E0B', '#8B5CF6', '#06B6D4', '#F97316'];
  function profiles() {
    let list = getJson('taste_profiles_v2', null);
    if (!Array.isArray(list) || !list.length) {
      /* Nasce UM perfil so; extra so se a pessoa criar. */
      list = [{ id: 'perfil1', name: 'Perfil 1', color: 0,
        updatedAt: 0 }];
      prefs.taste_profiles_v2 = { t: 's', v: JSON.stringify(list) };
      persist();
      return list;
    }
    /* Tira o "Convidado" que versoes antigas criavam sozinhas
       (segundo perfil pronto, removido a pedido dele). */
    if (list.some(p => p.id === 'convidado')) {
      list = list.filter(p => p.id !== 'convidado');
      if (!list.length) list = [{ id: 'perfil1', name: 'Perfil 1',
        color: 0, updatedAt: 0 }];
      prefs.taste_profiles_v2 = { t: 's', v: JSON.stringify(list) };
      if (get('taste_profile', '') === 'convidado')
        prefs.taste_profile = { t: 's', v: list[0].id };
      persist();
    }
    return list;
  }
  function activeProfile() {
    const list = profiles();
    const saved = get('taste_profile', '');
    return list.find(p => p.id === saved) || list[0];
  }
  function notifyProfileChange(prev, next) {
    if (prev && next && prev !== next) {
      try { onProfileChange(prev, next); } catch (e) {}
    }
  }
  function setActiveProfile(id) {
    if (profiles().some(p => p.id === id)) {
      const prev = get('taste_profile', '');
      set('taste_profile', id);
      /* Sincrono: Connect isola o perfil anterior antes de
         qualquer clique/tick publicar no perfil novo. */
      notifyProfileChange(prev || activeProfile().id, id);
    }
  }
  function saveProfiles(list) { set('taste_profiles_v2', list); }
  function createProfile(name, color, opts) {
    const list = profiles().slice();
    const clean = String(name || '').trim().slice(0, 24)
      || 'Perfil ' + (list.length + 1);
    const p = { id: 'p' + Date.now(), name: clean,
      color: color == null ? list.length % PROFILE_COLORS.length
        : color, updatedAt: Date.now() };
    list.push(p);
    saveProfiles(list);
    /* Criar perfil nao troca quem esta usando (Bloco 1):
       so ativa se quem chamou pedir explicitamente. */
    if (!opts || opts.activate !== false) setActiveProfile(p.id);
    return p;
  }
  /* Patch generico do perfil (ex.: flag infantil/kidsMaxAge)
     sem trocar o perfil ativo e sem tocar nos outros. O PIN
     infantil NAO entra aqui: ele e local (pc_*, fora do
     sync), nunca no objeto sincronizado do perfil. */
  function updateProfile(id, patch) {
    if (!patch || typeof patch !== 'object') return false;
    let found = false;
    const list = profiles().map(p => {
      if (p.id !== id) return p;
      found = true;
      const next = Object.assign({}, p, patch,
        { id: p.id, updatedAt: Date.now() });
      delete next.pin; delete next.pinHash; delete next.pinSalt;
      return next;
    });
    if (found) saveProfiles(list);
    return found;
  }
  function renameProfile(id, name) {
    if (id === 'convidado') return false;
    const list = profiles().map(p => p.id === id
      ? Object.assign({}, p, { name: String(name).trim().slice(0, 24),
          updatedAt: Date.now() }) : p);
    saveProfiles(list); return true;
  }
  function colorProfile(id, color) {
    const list = profiles().map(p => p.id === id
      ? Object.assign({}, p, { color, updatedAt: Date.now() }) : p);
    saveProfiles(list);
  }
  /* Foto do perfil: "" (inicial), "preset:goat" etc. (foto
     pronta do app) ou data URI jpeg 256px (foto da pessoa).
     Vai dentro do objeto do perfil: o merge preserva o objeto
     inteiro por updatedAt, entao sincroniza com Android/TV. */
  function avatarProfile(id, avatar) {
    const list = profiles().map(p => p.id === id
      ? Object.assign({}, p, { avatar: String(avatar || ''),
          updatedAt: Date.now() }) : p);
    saveProfiles(list);
  }
  function deleteProfile(id) {
    const list = profiles();
    if (id === 'convidado' || list.length <= 1) return false;
    const tomb = getJson('taste_profiles_deleted', {});
    tomb[id] = Date.now();
    prefs.taste_profiles_deleted = { t: 's', v: JSON.stringify(tomb) };
    delete prefs['taste_' + id];
    /* PIN infantil e estilo de legenda sao locais por perfil:
       perfil apagado nao deixa PIN/estilo orfao neste PC. */
    delete prefs['pc_kids_pin_' + id];
    delete prefs['pc_subs_' + id];
    delete prefs['pc_stats_' + id];
    delete prefs['pc_collections_' + id];
    delete prefs['pc_home_layout_' + id];
    delete prefs['pc_weak_net_' + id];
    delete prefs['pc_cover_style_' + id];
    delete prefs['pc_tv_history_' + id];
    /* Ultima fonte do perfil apagado sai junto (o merge
       tambem poda pela lapide nos outros aparelhos). */
    const lastSrc = getJson('cine_last_source_v2', []);
    if (Array.isArray(lastSrc))
      prefs.cine_last_source_v2 = { t: 's', v: JSON.stringify(
        lastSrc.filter(e => e && e.profile !== id)) };
    persist();
    saveProfiles(list.filter(p => p.id !== id));
    if (get('taste_profile', '') === id)
      setActiveProfile(profiles()[0].id);
    changed('taste_profiles_v2');
    return true;
  }

  /* ---------- conta / sincronizacao ---------- */
  async function refreshAccount() {
    try { account = await window.lilhub.accountState(); }
    catch (e) {}
    onSyncUi(account);
    return account;
  }
  function exportAccount() { return M.exportData(prefs, true, true); }
  function applyMerged(rawMerged) {
    /* Mesma barreira do import de backup (formato das entradas
       e __proto__/constructor/prototype em qualquer nivel). Os
       segredos da conta (token/addons) passam: sao da propria
       pessoa e o sync entre aparelhos depende deles. */
    const merged = M.sanitizeEntries(rawMerged);
    const beforeList = profiles();
    const generic = p => !p || (!String(p.avatar || '').trim()
      && (!String(p.name || '').trim()
        || /^Perfil \d+$/.test(String(p.name).trim())));
    const localOnlyDefaults = beforeList.every(generic);
    const prevActive = get('taste_profile', '');
    applyingRemote = true;
    try {
      Object.keys(merged).forEach(k => {
        if (!M.deviceKey(k)) prefs[k] = merged[k];
      });
      /* Perfil ativo sincroniza: se o da conta nao existe aqui,
         cai pro primeiro perfil real. PC recem-logado (so o
         Perfil 1 padrao) adota o perfil da conta de cara. */
      const list = profiles();
      const active = get('taste_profile', '');
      const activeProf = list.find(p => p.id === active);
      if (!activeProf && list.length)
        prefs.taste_profile = { t: 's', v: list[0].id };
      else if ((localOnlyDefaults || generic(activeProf))
          && list.some(p => !generic(p))) {
        /* Adota o perfil personalizado da conta sozinho, sem
           a pessoa trocar na mao. */
        const adopted = list.find(p => !generic(p)).id;
        if (generic(activeProf))
          prefs.taste_profile = { t: 's', v: adopted };
      }
      persist();
    } finally { applyingRemote = false; }
    snapshotLists();
    notifyProfileChange(prevActive, get('taste_profile', ''));
    onRemoteApplied();
  }
  async function syncNow(announce, localWins) {
    if (deletingAccount || identity.kind !== 'uid'
        || !account.logged || account.uid !== identity.uid
        || syncingGen === identityGen) return false;
    const gen = identityGen, uid = identity.uid;
    syncingGen = gen;
    onSyncUi(account, 'syncing');
    try {
      const down = await window.lilhub.syncDownload(uid);
      if (gen !== identityGen) return false;
      if (!down.ok) {
        const err = new Error(down.error);
        err.code = down.code || '';
        throw err;
      }
      const remote = down.remote;
      e2eState = { remoteVersion: remote
          ? Number(remote.version) || 0 : 0,
        writeV3: !!(remote && remote.writeV3),
        code: '', error: '' };
      const local = exportAccount();
      const localAt = get('fb_data_changed_at', 0);
      const merged = !remote || !remote.data ? local
        : M.mergeData(local, M.sanitizeEntries(remote.data),
            !localWins && remote.updatedAt > localAt);
      if (gen !== identityGen) return false;
      if (!localWins) applyMerged(merged);
      if (gen !== identityGen) return false;
      /* Nuvem v3 + escrita cifrada desligada: leu e aplicou
         local, mas nao grava legivel por cima. Logout com
         localWins tambem nao sobrescreve a nuvem cifrada:
         avisa e a pessoa decide (dados locais intactos). */
      if (remote && Number(remote.version) >= 3
          && !remote.writeV3) {
        e2eState = { remoteVersion: 3, writeV3: false,
          code: 'e2e-write-disabled',
          error: 'Sua nuvem já está cifrada. Nesta versão '
            + 'o PC lê, mas ainda não grava cifrado, então '
            + 'não gravei nada em texto legível por cima. '
            + 'Suas coisas locais ficaram guardadas neste PC.' };
        onSyncUi(account, 'error');
        if (announce && window.toast)
          window.toast(e2eState.error);
        return !localWins;
      }
      const up = await window.lilhub.syncUpload(merged, uid,
        remote ? Number(remote.version) || 0 : 0);
      if (gen !== identityGen) return false;
      if (!up.ok) {
        const err = new Error(up.error);
        err.code = up.code || '';
        throw err;
      }
      prefs.fb_sync_updated_at = { t: 'l', v: up.updatedAt };
      persist();
      onSyncUi(account, 'ok');
      if (announce && window.toast) window.toast('Tudo atualizado');
      return true;
    } catch (e) {
      if (gen !== identityGen) return false;
      if (e && e.code && String(e.code).startsWith('e2e-'))
        e2eState = { remoteVersion: 3, code: e.code,
          error: e.message || '' };
      await refreshAccount();
      if (gen !== identityGen) return false;
      /* Sessao revogada: sai do namespace da conta na hora
         (anonimo zerado atras da tela de entrar), sem apagar
         o namespace local nem a nuvem dela. */
      if (!account.logged && identity.kind === 'uid')
        switchIdentity({ kind: 'anon' });
      onSyncUi(account, 'error');
      if (announce && window.toast)
        window.toast(e.message
          || 'Não consegui atualizar. Confira a internet.');
      return false;
    } finally {
      if (syncingGen === gen) syncingGen = 0;
    }
  }
  async function afterLogin() {
    await refreshAccount();
    if (account.logged && account.uid) {
      /* Dado legado sem dono nunca entra numa conta nova. */
      dropLegacy();
      switchIdentity({ kind: 'uid', uid: account.uid });
      profiles();
      snapshotLists();
      await syncNow(true);
    }
    return account;
  }
  /* Deslogar: guarda na conta primeiro (uid conferido);
     depois convidado NOVO e zerado, downloads da conta
     limpos neste PC, nuvem intacta. Sem guardar, nao sai. */
  async function logout() {
    const wasUid = identity.kind === 'uid' ? identity.uid : '';
    if (account.logged && wasUid) {
      const ok = await syncNow(false, true);
      if (!ok) {
        if (window.toast) window.toast(
          e2eState.code === 'e2e-write-disabled'
            ? 'Sua nuvem está cifrada e esta versão ainda '
              + 'não grava cifrado: sair agora não guardaria '
              + 'as mudanças locais na conta. Nada foi '
              + 'apagado; suas coisas seguem neste PC.'
            : 'Não consegui guardar na conta. Confira a '
              + 'internet e tente sair de novo.');
        return false;
      }
    }
    clearTimeout(syncTimer);
    const oldScope = scopeOf(identity);
    enterGuest(true);
    profiles();
    snapshotLists();
    try { await window.lilhub.downloadClear(oldScope); }
    catch (e) {}
    try { account = await window.lilhub.logout(); } catch (e) {}
    onSyncUi(account);
    onRemoteApplied();
    if (window.toast) window.toast(
      'Você saiu. Suas coisas ficaram guardadas na conta.');
    return true;
  }
/* Exclusao de conta: processo principal reautentica,
     limpa a nuvem permitida e apaga a conta; so com o
     sucesso confirmado o namespace local DESTA conta,
     downloads/pre-cache dela e o legado sem dono somem, e
     nasce um convidado novo zerado. Falha (inclusive
     limpeza parcial na nuvem) nao apaga nada local e nao
     troca de identidade. Outro namespace (convidado ou
     outra conta) nunca e tocado. */
  async function deleteAccount(password) {
    if (deletingAccount)
      return { ok: false, error: 'A exclusão já está '
        + 'em andamento.' };
    if (identity.kind !== 'uid' || !account.logged
        || account.uid !== identity.uid)
      return { ok: false, error: 'Entre na sua conta '
        + 'pra excluir.' };
    deletingAccount = true;
    clearTimeout(syncTimer);
    try {
      /* Upload em andamento poderia recriar dado depois da
         limpeza: espera terminar ou desiste honesto. */
      const deadline = Date.now() + 15000;
      while (syncingGen && Date.now() < deadline)
        await new Promise(r => setTimeout(r, 100));
      if (syncingGen)
        return { ok: false, error: 'Uma atualização da '
          + 'conta ainda está em andamento. Espere um '
          + 'pouco e tente excluir de novo. '
          + 'Nada foi excluído.' };
      const oldIdentity = identity;
      const oldScope = scopeOf(oldIdentity);
      const result = await window.lilhub.deleteAccount(
        password || '');
      if (!result || !result.ok) return result
        || { ok: false, error: 'Não consegui excluir '
          + 'agora. Nada foi apagado neste PC.' };
      let localClearFailed = false;
      try {
        localClearFailed = !(await window.lilhub
          .downloadClear(oldScope));
      } catch (e) { localClearFailed = true; }
      enterGuest(true);
      profiles();
      snapshotLists();
      try {
        localStorage.removeItem(scopeKey(oldIdentity));
      } catch (e) {}
      dropLegacy();
      await refreshAccount();
      onSyncUi(account);
      onRemoteApplied();
      return Object.assign({}, result, { localClearFailed });
    } finally { deletingAccount = false; }
  }
  async function init(opts) {
    onSyncUi = (opts && opts.onSyncUi) || onSyncUi;
    onRemoteApplied = (opts && opts.onRemoteApplied)
      || onRemoteApplied;
    onIdentitySwitch = (opts && opts.onIdentitySwitch)
      || onIdentitySwitch;
    onProfileChange = (opts && opts.onProfileChange)
      || onProfileChange;
    const pointer = readPointer();
    await refreshAccount();
    let allowLegacy = false;
    if (account.logged && account.uid) {
      const target = { kind: 'uid', uid: account.uid };
      /* Upgrade: sessao ja existia na abertura e ainda nao
         havia namespace/ponteiro: o dado legado e desta
         conta. Login novo depois da abertura nunca adota. */
      if (!pointer
          && !localStorage.getItem(scopeKey(target))
          && localStorage.getItem(KEY)) {
        try {
          localStorage.setItem(scopeKey(target),
            localStorage.getItem(KEY));
        } catch (e) {}
        allowLegacy = true;
      }
      if (allowLegacy) dropLegacy();
      switchIdentity(target);
    } else if (pointer && pointer.kind === 'guest') {
      switchIdentity(pointer);
    } else if (!pointer && localStorage.getItem(KEY)) {
      /* Convidado legado (flag dentro do dado antigo) volta
         como o mesmo convidado; qualquer outro legado fica
         em quarentena, invisivel, ate um login novo apaga-lo
         sem adotar (afterLogin). */
      let legacyGuest = null;
      try {
        const legacy = JSON.parse(
          localStorage.getItem(KEY) || '{}');
        const active = legacy.guest_active
          && legacy.guest_active.v;
        const gid = legacy.guest_id && legacy.guest_id.v;
        if (active && gid)
          legacyGuest = { kind: 'guest',
            guestId: String(gid) };
      } catch (e) {}
      if (legacyGuest
          && !localStorage.getItem(scopeKey(legacyGuest))) {
        try {
          localStorage.setItem(scopeKey(legacyGuest),
            localStorage.getItem(KEY));
        } catch (e) {}
        allowLegacy = true;
        dropLegacy();
        switchIdentity(legacyGuest);
      } else {
        switchIdentity({ kind: 'anon' });
      }
    } else {
      switchIdentity({ kind: 'anon' });
    }
    migrateV1(allowLegacy);
    profiles();
    snapshotLists();
    if (identity.kind === 'uid'
        && get('fb_sync_auto', true)) syncNow(false);
    if (!init._onlineBound && window.addEventListener) {
      init._onlineBound = true;
      window.addEventListener('online', async () => {
        await refreshAccount();
        if (identity.kind === 'uid' && account.logged
            && account.uid === identity.uid
            && get('fb_sync_auto', true)) syncNow(false);
      });
    }
    clearInterval(autoTimer);
    autoTimer = setInterval(() => {
      if (identity.kind === 'uid'
          && get('fb_sync_auto', true)) syncNow(false);
    }, 2 * 60 * 1000);
  }
  function stopTimers() {
    clearTimeout(syncTimer);
    clearInterval(autoTimer);
    autoTimer = 0;
  }
  /* Grava sem carimbar nem agendar sync: estado que veio de
     outro aparelho (fila da musica sincronizada) nao precisa
     subir de volta no pacote inteiro. */
  function setQuiet(key, value, forceType) {
    const t = forceType || typeOf(value);
    const v = t === 's' && typeof value !== 'string'
      ? JSON.stringify(value) : value;
    prefs[key] = { t, v };
    persist();
  }
  window.Prefs = { get, getJson, set, setQuiet, del,
    all: () => prefs, onChange: fn => listeners.push(fn) };
  window.Account = { init, state: () => account, refreshAccount,
    syncNow, afterLogin, logout, deleteAccount,
    exportAccount,
    identity: () => Object.assign({}, identity),
    generation: () => identityGen,
    scope: () => scopeOf(identity),
    isGuest: () => identity.kind === 'guest',
    e2eState: () => Object.assign({}, e2eState),
    enterGuest, exitGuest, stopTimers,
    switchToAnon: () => switchIdentity({ kind: 'anon' }) };
  window.Profiles = { list: profiles, active: activeProfile,
    setActive: setActiveProfile, create: createProfile,
    rename: renameProfile, color: colorProfile,
    avatar: avatarProfile, update: updateProfile,
    remove: deleteProfile, COLORS: PROFILE_COLORS };
  window.LilData = { songJson, itemJson };
})();
