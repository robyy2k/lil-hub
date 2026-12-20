'use strict';
/* Dados + conta no PC, no mesmo formato do Android:
   prefs = { chave: {t, v} } em localStorage; sincroniza com
   celular/projetor pela mesma conta (merge.js), inclusive
   perfil ativo e addons. Downloads sao so deste PC. */
(function () {
  const M = window.LilMerge;
  const KEY = 'lilhub_prefs_v2';
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(KEY) || '{}'); }
  catch (e) { prefs = {}; }
  const listeners = [];
  let applyingRemote = false;
  let lastKnownLists = {};
  let account = { configured: false, google: false, logged: false,
    email: '', provider: '' };
  let syncing = false, syncTimer = 0, autoTimer = 0;
  let onSyncUi = () => {};
  let onRemoteApplied = () => {};

  const typeOf = v => typeof v === 'boolean' ? 'b'
    : typeof v === 'number'
      ? (Number.isInteger(v) && Math.abs(v) > 2147483647 ? 'l' : 'i')
      : 's';
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); }
    catch (e) {}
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
    if (account.logged && get('fb_sync_auto', true)) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => syncNow(false), 6000);
    }
  }

  /* Migracao da v1 do PC (chaves soltas) pro formato da conta. */
  function migrateV1() {
    if (localStorage.getItem(KEY)) return;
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
  function setActiveProfile(id) {
    if (profiles().some(p => p.id === id))
      set('taste_profile', id);
  }
  function saveProfiles(list) { set('taste_profiles_v2', list); }
  function createProfile(name, color) {
    const list = profiles().slice();
    const clean = String(name || '').trim().slice(0, 24)
      || 'Perfil ' + (list.length + 1);
    const p = { id: 'p' + Date.now(), name: clean,
      color: color == null ? list.length % PROFILE_COLORS.length
        : color, updatedAt: Date.now() };
    list.push(p);
    saveProfiles(list);
    setActiveProfile(p.id);
    return p;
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
    persist();
    saveProfiles(list.filter(p => p.id !== id));
    if (activeProfile().id === id)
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
    onRemoteApplied();
  }
  async function syncNow(announce, localWins) {
    if (!account.logged || syncing) return false;
    syncing = true;
    onSyncUi(account, 'syncing');
    try {
      const down = await window.lilhub.syncDownload();
      if (!down.ok) throw new Error(down.error);
      const remote = down.remote;
      const local = exportAccount();
      const localAt = get('fb_data_changed_at', 0);
      const merged = !remote || !remote.data ? local
        : M.mergeData(local, M.sanitizeEntries(remote.data),
            !localWins && remote.updatedAt > localAt);
      if (!localWins) applyMerged(merged);
      const up = await window.lilhub.syncUpload(merged);
      if (!up.ok) throw new Error(up.error);
      prefs.fb_sync_updated_at = { t: 'l', v: up.updatedAt };
      persist();
      onSyncUi(account, 'ok');
      if (announce && window.toast) window.toast('Tudo atualizado');
      return true;
    } catch (e) {
      await refreshAccount();
      onSyncUi(account, 'error');
      if (announce && window.toast)
        window.toast(e.message
          || 'Não consegui atualizar. Confira a internet.');
      return false;
    } finally { syncing = false; }
  }
  async function afterLogin() {
    await refreshAccount();
    await syncNow(true);
  }
  /* Deslogar igual Android: guarda na conta primeiro; so depois
     limpa este PC (downloads inclusive). Sem guardar, nao sai. */
  async function logout() {
    if (account.logged) {
      const ok = await syncNow(false, true);
      if (!ok) {
        if (window.toast) window.toast(
          'Não consegui guardar na conta. Confira a internet '
          + 'e tente sair de novo.');
        return false;
      }
    }
    const keep = ['fb_login_opens', 'fb_login_reminder_at',
      'fb_login_reminder_off', 'fb_sync_auto'];
    Object.keys(prefs).forEach(k => {
      if (!keep.includes(k)) delete prefs[k];
    });
    persist();
    snapshotLists();
    try { await window.lilhub.downloadClear(); } catch (e) {}
    try { account = await window.lilhub.logout(); } catch (e) {}
    onSyncUi(account);
    onRemoteApplied();
    if (window.toast) window.toast(
      'Você saiu. Suas coisas ficaram guardadas na conta.');
    return true;
  }
  async function init(opts) {
    onSyncUi = (opts && opts.onSyncUi) || onSyncUi;
    onRemoteApplied = (opts && opts.onRemoteApplied) || onRemoteApplied;
    migrateV1();
    profiles();
    snapshotLists();
    await refreshAccount();
    if (account.logged && get('fb_sync_auto', true)) syncNow(false);
    clearInterval(autoTimer);
    autoTimer = setInterval(() => {
      if (account.logged && get('fb_sync_auto', true)) syncNow(false);
    }, 2 * 60 * 1000);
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
    syncNow, afterLogin, logout, exportAccount };
  window.Profiles = { list: profiles, active: activeProfile,
    setActive: setActiveProfile, create: createProfile,
    rename: renameProfile, color: colorProfile,
    avatar: avatarProfile,
    remove: deleteProfile, COLORS: PROFILE_COLORS };
  window.LilData = { songJson, itemJson };
})();
