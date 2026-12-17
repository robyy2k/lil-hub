'use strict';
/* Mesclagem de dados da conta — porta fiel do Android
   (HubFeatures.mergeData), pra PC/celular/projetor falarem o
   mesmo pacote: { chave: {t:'s'|'b'|'i'|'l'|'f'|'set', v} }.
   Unica diferenca proposital: jam_favorites no Android e uma
   lista de ids (strings) e a uniao de la so entende objetos,
   o que esvaziaria os favoritos; aqui strings fazem uniao. */
(function (root) {
  const UNION_KEYS = ['liked', 'history', 'jam_mylist', 'jam_favorites'];
  const SECRET_KEYS = new Set(['rd_token', 'jelly_key', 'plex_token',
    'sync_token', 'fb_api_key', 'fb_google_client_secret',
    'fb_id_token_enc', 'fb_refresh_token_enc', 'spotify_token',
    'spotify_refresh', 'yt_token', 'yt_refresh', 'yt_client_secret',
    'frost_manifest', 'fastcine_manifest', 'extra_manifests',
    'addons_v2', 'resolver_url', 'jelly_url', 'plex_url',
    'vod_m3u_url', 'tv_custom_m3u']);
  const NEVER_ACCOUNT_KEYS = new Set(['spotify_token',
    'spotify_refresh', 'yt_token', 'yt_refresh', 'yt_client_secret',
    'movie_downloads', 'music_downloads', 'backup_include_secrets']);
  function deviceKey(k) {
    return k.startsWith('sync_') || k.startsWith('fb_')
      || k.startsWith('remote_') || k.startsWith('oauth_')
      || k.startsWith('last_crash') || k.startsWith('proxy_')
      || k.startsWith('upd_') || k.startsWith('goodsrc_')
      || k.startsWith('addons_defaults_') || k.startsWith('pc_')
      || k.startsWith('skip_cache_')
      || k === 'taste_profile' || k === 'tv_dead_urls'
      || k === 'movie_downloads' || k === 'music_downloads'
      || k === 'pluto_client_id' || k === 'sc_client_id'
      || k === 'epg_cache_at' || k === 'sleep_deadline';
  }
  const strEntry = v => ({ t: 's', v: typeof v === 'string' ? v : JSON.stringify(v) });
  function entryJson(data, key, fallback) {
    try {
      const o = data && data[key];
      if (!o) return fallback;
      return JSON.parse(o.v);
    } catch (e) { return fallback; }
  }
  function stampLong(data, key) {
    const o = data && data[key];
    return o ? Number(o.v) || 0 : 0;
  }
  function mergeStampMap(local, remote, key) {
    const lo = entryJson(local, key, null);
    const ro = entryJson(remote, key, null);
    if (!lo && !ro) return null;
    const out = {};
    [lo, ro].forEach(src => {
      if (!src) return;
      Object.keys(src).forEach(k => {
        const inner = src[k];
        if (!inner || typeof inner !== 'object') return;
        out[k] = out[k] || {};
        Object.keys(inner).forEach(id => {
          if (Number(inner[id]) > (Number(out[k][id]) || 0))
            out[k][id] = Number(inner[id]);
        });
      });
    });
    return out;
  }
  function mergeFlatStamps(local, remote, key) {
    const lo = entryJson(local, key, null);
    const ro = entryJson(remote, key, null);
    if (!lo && !ro) return null;
    const out = {};
    [lo, ro].forEach(src => {
      if (!src) return;
      Object.keys(src).forEach(id => {
        if (Number(src[id]) > (Number(out[id]) || 0))
          out[id] = Number(src[id]);
      });
    });
    return out;
  }
  const itemKey = o => (typeof o === 'string' ? o
    : (o.id || '') + '|' + (o.title || ''));
  function filterTombstoned(arr, key, tomb, readded) {
    const tk = tomb && tomb[key];
    if (!tk) return arr;
    const rk = (readded && readded[key]) || {};
    return arr.filter(o => {
      const id = itemKey(o);
      return (Number(tk[id]) || 0) <= (Number(rk[id]) || 0);
    });
  }
  function unionArrays(local, remote, key) {
    const la = entryJson(local, key, null);
    const ra = entryJson(remote, key, null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    const seen = new Set(), out = [];
    [la, ra].forEach(arr => {
      (arr || []).forEach(o => {
        if (o == null) return;
        const id = itemKey(o);
        if (!seen.has(id)) { seen.add(id); out.push(o); }
      });
    });
    return out;
  }
  function mergePlaylists(local, remote) {
    const lo = entryJson(local, 'playlists', null);
    const ro = entryJson(remote, 'playlists', null);
    if (!lo && !ro) return null;
    const out = {};
    [lo, ro].forEach(src => {
      if (!src) return;
      Object.keys(src).forEach(name => {
        const add = Array.isArray(src[name]) ? src[name] : [];
        if (!out[name]) { out[name] = add.slice(); return; }
        const seen = new Set(out[name].map(itemKey));
        add.forEach(o => {
          if (o && !seen.has(itemKey(o))) {
            seen.add(itemKey(o)); out[name].push(o);
          }
        });
      });
    });
    return out;
  }
  function mergeProfiles(local, remote, remoteNewer) {
    const la = entryJson(local, 'taste_profiles_v2', null);
    const ra = entryJson(remote, 'taste_profiles_v2', null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    const tomb = mergeFlatStamps(local, remote,
      'taste_profiles_deleted') || {};
    const byId = new Map(), order = [];
    (remoteNewer ? [la, ra] : [ra, la]).forEach(arr => {
      (arr || []).forEach(o => {
        if (!o || !o.id) return;
        const cur = byId.get(o.id);
        if (!cur) { byId.set(o.id, o); order.push(o.id); }
        else if ((Number(o.updatedAt) || 0)
            >= (Number(cur.updatedAt) || 0)) byId.set(o.id, o);
      });
    });
    const out = [];
    let guest = null, real = 0;
    order.forEach(id => {
      const o = byId.get(id);
      if (id === 'convidado') { guest = o; return; }
      if ((Number(tomb[id]) || 0) > (Number(o.updatedAt) || 0)) return;
      out.push(o); real++;
    });
    if (real === 0) {
      let best = null;
      order.forEach(id => {
        if (id === 'convidado') return;
        const o = byId.get(id);
        if (!best || (Number(o.updatedAt) || 0)
            > (Number(best.updatedAt) || 0)) best = o;
      });
      if (best) out.push(best);
    }
    out.push(guest || { id: 'convidado', name: 'Convidado',
      color: 3, updatedAt: 0 });
    return out;
  }
  function mergeContinue(local, remote) {
    const la = entryJson(local, 'jam_continue', null);
    const ra = entryJson(remote, 'jam_continue', null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    const byKey = new Map();
    [la, ra].forEach(arr => {
      (arr || []).forEach(o => {
        if (!o) return;
        const k = [o.profile || '', o.id || '', o.title || '',
          o.season || 0, o.episode || 0].join('|');
        const old = byKey.get(k);
        if (!old || (Number(o.updatedAt) || 0)
              > (Number(old.updatedAt) || 0)
            || ((Number(o.updatedAt) || 0)
              === (Number(old.updatedAt) || 0)
              && (Number(o.pos) || 0) > (Number(old.pos) || 0)))
          byKey.set(k, o);
      });
    });
    return [...byKey.values()]
      .sort((a, b) => (Number(b.updatedAt) || 0)
        - (Number(a.updatedAt) || 0)).slice(0, 20);
  }
  function mergeData(local, remote, remoteNewer) {
    local = local || {}; remote = remote || {};
    const out = {};
    const base = remoteNewer ? local : remote;
    const top = remoteNewer ? remote : local;
    Object.keys(base).forEach(k => { out[k] = base[k]; });
    Object.keys(top).forEach(k => { out[k] = top[k]; });
    const tomb = mergeStampMap(local, remote, 'lilhub_tombstones');
    const readded = mergeStampMap(local, remote, 'lilhub_readded');
    if (tomb) out.lilhub_tombstones = strEntry(tomb);
    if (readded) out.lilhub_readded = strEntry(readded);
    UNION_KEYS.forEach(k => {
      const merged = unionArrays(local, remote, k);
      if (merged) out[k] = strEntry(
        filterTombstoned(merged, k, tomb, readded));
    });
    const pl = mergePlaylists(local, remote);
    if (pl) {
      const tk = tomb && tomb.playlists;
      const rk = (readded && readded.playlists) || {};
      if (tk) Object.keys(pl).forEach(name => {
        if ((Number(tk[name]) || 0) > (Number(rk[name]) || 0))
          delete pl[name];
      });
      out.playlists = strEntry(pl);
    }
    const profs = mergeProfiles(local, remote, remoteNewer);
    if (profs) out.taste_profiles_v2 = strEntry(profs);
    const profTomb = mergeFlatStamps(local, remote,
      'taste_profiles_deleted');
    if (profTomb) {
      out.taste_profiles_deleted = strEntry(profTomb);
      Object.keys(profTomb).forEach(id => { delete out['taste_' + id]; });
    }
    const lq = stampLong(local, 'queue_updated_at');
    const rq = stampLong(remote, 'queue_updated_at');
    const qsrc = rq > lq ? remote : local;
    ['queue_state', 'queue_index', 'queue_pos', 'queue_song_id',
     'queue_updated_at', 'queue_shuffle', 'queue_repeat']
      .forEach(qk => { if (qsrc[qk]) out[qk] = qsrc[qk]; });
    const cont = mergeContinue(local, remote);
    if (cont) out.jam_continue = strEntry(cont);
    // Aprendizado de abertura: amostras unem, correcao recente vence.
    const SS = root.SkipSegments
      || (typeof require !== 'undefined' ? require('./skip') : null);
    const skipL = entryJson(local, 'skip_segments_v2', null);
    const skipR = entryJson(remote, 'skip_segments_v2', null);
    if (SS && (skipL || skipR))
      out.skip_segments_v2 = strEntry(SS.mergeStores(skipL, skipR));
    return out;
  }
  /* Exporta o mapa de prefs do PC no mesmo formato do Android.
     account=true: addons/tokens da pessoa vao junto (so na conta
     dela), igual exportAccountData do Android. */
  function exportData(prefs, includeSecrets, account) {
    const data = {};
    Object.keys(prefs || {}).forEach(k => {
      if (deviceKey(k)) return;
      if (account && NEVER_ACCOUNT_KEYS.has(k)) return;
      if (!includeSecrets && SECRET_KEYS.has(k)) return;
      const e = prefs[k];
      if (e && typeof e === 'object' && 't' in e && 'v' in e)
        data[k] = e;
    });
    return data;
  }
  const api = { UNION_KEYS, SECRET_KEYS, NEVER_ACCOUNT_KEYS,
    deviceKey, mergeData, exportData, itemKey, entryJson };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
