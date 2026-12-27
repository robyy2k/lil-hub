'use strict';
/* Mesclagem de dados da conta — porta fiel do Android
   (HubFeatures.mergeData), pra PC/celular/projetor falarem o
   mesmo pacote: { chave: {t:'s'|'b'|'i'|'l'|'f'|'set', v} }.
   Unica diferenca proposital: jam_favorites no Android e uma
   lista de ids (strings) e a uniao de la so entende objetos,
   o que esvaziaria os favoritos; aqui strings fazem uniao. */
(function (root) {
  const UNION_KEYS = ['liked', 'history', 'jam_mylist', 'jam_favorites', 'tv_favorites'];
  const SECRET_KEYS = new Set(['rd_token', 'jelly_key', 'plex_token',
    'sync_token', 'fb_api_key', 'fb_google_client_secret',
    'fb_id_token_enc', 'fb_refresh_token_enc', 'spotify_token',
    'spotify_refresh', 'yt_token', 'yt_refresh', 'yt_client_secret',
    'frost_manifest', 'fastcine_manifest', 'extra_manifests',
    'addons_v2', 'addons_deleted', 'resolver_url', 'jelly_url', 'plex_url',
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
      || k.startsWith('trakt_cache_')
      || k === 'tv_dead_urls'
      || k === 'movie_downloads' || k === 'music_downloads'
      || k === 'pluto_client_id' || k === 'sc_client_id'
      || k === 'epg_cache_at' || k === 'sleep_deadline';
  }
  /* Trakt por perfil: client/token/refresh sao segredo
     (fora de backup sem segredos, igual Android); cache da
     biblioteca e local deste aparelho. A config em si
     sincroniza na conta (trakt_*_<perfil>), pra conexao
     feita num aparelho aparecer nos outros. */
  function isTraktSecretKey(k) {
    return (k.startsWith('trakt_client_id_')
      || k.startsWith('trakt_token_')
      || k.startsWith('trakt_refresh_')) && k.length <= 90;
  }
  const BAD_KEYS = new Set(['__proto__', 'constructor',
    'prototype']);
  const ENTRY_TYPES = new Set(['s', 'b', 'i', 'l', 'f', 'set']);
  /* Remove __proto__/constructor/prototype de qualquer nivel
     de um JSON ja parseado (backup/sync sao entrada externa). */
  function cleanDeep(v, depth) {
    if (!v || typeof v !== 'object' || depth > 12) return v;
    if (Array.isArray(v))
      return v.map(x => cleanDeep(x, depth + 1));
    const out = {};
    Object.keys(v).forEach(k => {
      if (!BAD_KEYS.has(k)) out[k] = cleanDeep(v[k], depth + 1);
    });
    return out;
  }
  function hasBadDeep(v, depth) {
    if (!v || typeof v !== 'object' || depth > 12) return false;
    if (Array.isArray(v))
      return v.some(x => hasBadDeep(x, depth + 1));
    return Object.keys(v).some(k => BAD_KEYS.has(k)
      || hasBadDeep(v[k], depth + 1));
  }
  /* Barreira de entrada (import de backup e applyMerged do
     sync): so entradas {t,v} bem formadas, chave saneada e
     tamanho por entrada limitado. dropSecrets=true no backup
     (arquivo de fora nao injeta token/addon); no sync da conta
     os segredos sao da propria pessoa e precisam passar. */
  function sanitizeEntries(data, opts) {
    const dropSecrets = !!(opts && opts.dropSecrets);
    const out = {};
    if (!data || typeof data !== 'object' || Array.isArray(data))
      return out;
    Object.keys(data).slice(0, 2000).forEach(k => {
      if (BAD_KEYS.has(k) || !k || k.length > 256
          || /[\s\u0000-\u001f\u007f]/.test(k)) return;
      if (dropSecrets && (SECRET_KEYS.has(k)
          || isTraktSecretKey(k))) return;
      const e = data[k];
      if (!e || typeof e !== 'object' || Array.isArray(e)
          || !ENTRY_TYPES.has(e.t)) return;
      let v = e.v;
      if (e.t === 's') {
        if (typeof v !== 'string' || v.length > 16 * 1024 * 1024)
          return;
        const head = v.trimStart().charAt(0);
        if (head === '{' || head === '[') {
          try {
            const parsed = JSON.parse(v);
            if (hasBadDeep(parsed, 0))
              v = JSON.stringify(cleanDeep(parsed, 0));
          } catch (err) { /* string comum, segue */ }
        }
      } else if (e.t === 'b') {
        if (typeof v !== 'boolean') return;
      } else if (e.t === 'set') {
        if (!Array.isArray(v) || v.length > 10000
            || v.some(x => typeof x !== 'string'
              && typeof x !== 'number')) return;
        v = v.slice();
      } else if (typeof v !== 'number' || !Number.isFinite(v)) {
        return;
      }
      out[k] = { t: e.t, v };
    });
    return out;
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
        if (BAD_KEYS.has(k)) return;
        const inner = src[k];
        if (!inner || typeof inner !== 'object') return;
        out[k] = out[k] || {};
        Object.keys(inner).forEach(id => {
          if (BAD_KEYS.has(id)) return;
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
        if (BAD_KEYS.has(id)) return;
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
        if (BAD_KEYS.has(name)) return;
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
  /* Perfil generico de fabrica ("Perfil 1" sem foto) nunca
     vence o personalizado da conta, mesmo carimbado depois. */
  function profileGeneric(o) {
    if (!o) return true;
    const name = String(o.name || '').trim();
    return !String(o.avatar || '').trim()
      && (!name || /^Perfil \d+$/.test(name));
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
        else if (profileGeneric(cur) && !profileGeneric(o))
          byId.set(o.id, o);
        else if (!profileGeneric(o) || profileGeneric(cur)) {
          if ((Number(o.updatedAt) || 0)
              >= (Number(cur.updatedAt) || 0)) byId.set(o.id, o);
        }
      });
    });
    const out = [];
    let real = 0;
    order.forEach(id => {
      const o = byId.get(id);
      /* Sem perfil "Convidado" pronto (19/12): some da lista;
         entrar como convidado e sessao, nao perfil. */
      if (id === 'convidado') return;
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
    return out;
  }

  const addonKey = a => String((a && a.base) || '')
    .replace(/\/manifest\.json$/, '').replace(/\/+$/, '')
    || ('name:' + ((a && a.name) || ''));
  /* Addons: uniao entre aparelhos (adicionar no PC aparece na
     TV/Android e vice-versa), entrada mais recente vence,
     remocao vira lapide addons_deleted {base: ts}. */
  function mergeAddons(local, remote, remoteNewer) {
    const la = entryJson(local, 'addons_v2', null);
    const ra = entryJson(remote, 'addons_v2', null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    const tomb = mergeFlatStamps(local, remote,
      'addons_deleted') || {};
    const byKey = new Map();
    (remoteNewer ? [la, ra] : [ra, la]).forEach(arr => {
      (arr || []).forEach(o => {
        if (!o || (!o.base && !o.name)) return;
        const k = addonKey(o);
        const cur = byKey.get(k);
        if (!cur || (Number(o.updatedAt) || 0)
            >= (Number(cur.updatedAt) || 0)) byKey.set(k, o);
      });
    });
    const order = [];
    const first = remoteNewer ? ra : la;
    const second = remoteNewer ? la : ra;
    [first, second].forEach(arr => (arr || []).forEach(o => {
      const k = addonKey(o || {});
      if (byKey.has(k) && !order.includes(k)) order.push(k);
    }));
    return order.map(k => byKey.get(k)).filter(o =>
      (Number(tomb[addonKey(o)]) || 0)
        <= (Number(o.updatedAt) || 0));
  }
  function mergeKeyAt(local, remote) {
    return mergeFlatStamps(local, remote, 'lilhub_key_at');
  }
  /* Continuar: UMA entrada por obra e perfil, a mais recente.
     A chave antiga incluia titulo+temporada+episodio: a mesma
     obra salva como "Kusuriya no Hitorigoto" num aparelho e
     "Diarios de uma Apotecaria" noutro (mesmo id, T1:E1) virava
     dois cards, e perfil vazio (legado) duplicava o perfil1.
     Identidade da obra: id canonico OU titulo/origTitle
     normalizado cruzado (canonTitle opcional mapeia alias
     conhecido pra o nome oficial antes de comparar). */
  const normTitleKey = t => String(t || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
  function continueIdKey(id) {
    let s = String(id || '').trim().toLowerCase();
    s = s.replace(/^imdb:/, '');
    return s;
  }
  const continueProfileKey = o =>
    String((o && o.profile) || 'perfil1');
  const continueTypeKey = o => {
    const t = String((o && (o.type || o.kind2)) || '');
    if (t === 'series' || t === 'movie') return t;
    return (Number(o && o.episode) || 0) > 0 ? 'series' : 'movie';
  };
  function continueTitleKeys(o, canonTitle) {
    const out = new Set();
    [o && o.title, o && o.origTitle].forEach(t => {
      if (!t) return;
      const c = canonTitle ? canonTitle(t) : '';
      const k = normTitleKey(c || t);
      if (k) out.add(k);
      const raw = normTitleKey(t);
      if (raw) out.add(raw);
    });
    return out;
  }
  function sameContinueWork(a, b, canonTitle) {
    if (!a || !b) return false;
    if (continueProfileKey(a) !== continueProfileKey(b))
      return false;
    if (continueTypeKey(a) !== continueTypeKey(b)) return false;
    const ia = continueIdKey(a.id), ib = continueIdKey(b.id);
    if (ia && ib && ia === ib) return true;
    const ta = continueTitleKeys(a, canonTitle);
    const tb = continueTitleKeys(b, canonTitle);
    for (const k of ta) if (tb.has(k)) return true;
    return false;
  }
  function dedupeContinue(list, canonTitle, cap) {
    const groups = [];
    (Array.isArray(list) ? list : []).forEach(o => {
      if (!o || typeof o !== 'object' || !o.id) return;
      const g = groups.find(x =>
        sameContinueWork(x.best, o, canonTitle)
        || x.members.some(m =>
          sameContinueWork(m, o, canonTitle)));
      if (!g) { groups.push({ best: o, members: [o] }); return; }
      g.members.push(o);
      const cur = g.best;
      if ((Number(o.updatedAt) || 0)
            > (Number(cur.updatedAt) || 0)
          || ((Number(o.updatedAt) || 0)
              === (Number(cur.updatedAt) || 0)
            && (Number(o.pos) || 0) > (Number(cur.pos) || 0)))
        g.best = o;
    });
    return groups.map(g => g.best)
      .sort((a, b) => (Number(b.updatedAt) || 0)
        - (Number(a.updatedAt) || 0))
      .slice(0, cap || 20);
  }
  function mergeContinue(local, remote) {
    const la = entryJson(local, 'jam_continue', null);
    const ra = entryJson(remote, 'jam_continue', null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    return dedupeContinue([].concat(la || [], ra || []));
  }
  /* FNV-1a 32-bit, mesma conta do Android (HubFeatures.fnv1a)
     e do hashStr do app.js: desempate igual nos aparelhos. */
  function fnv1a(str) {
    let h = 2166136261;
    const t = String(str || '');
    for (let i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  const heroPicksKey = picks => (Array.isArray(picks) ? picks : [])
    .map(o => (o && o.id) || '').join('|');
  const heroValidPicks = picks => (Array.isArray(picks) ? picks : [])
    .filter(o => o && o.id && o.backdrop).length;
  /* hero_seen {profiles:{<perfil>:{day,picks,seen{id:ms}}}}:
     seen une por id com o maior timestamp (historico de 30 dias
     nunca regride); picks vencem pelo dia mais recente e, no
     mesmo dia, pelo menor hash dos ids — convergencia sem o
     destaque trocar no meio do dia a cada sync. Porta fiel do
     mergeHeroSeen do Android. */
  function mergeHeroSeen(local, remote) {
    const lo = entryJson(local, 'hero_seen', null);
    const ro = entryJson(remote, 'hero_seen', null);
    if (!lo && !ro) return null;
    const out = {};
    [lo, ro].forEach(src => {
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach(k => {
        if (!BAD_KEYS.has(k) && k !== 'profiles'
            && !(k in out)) out[k] = src[k];
      });
    });
    const lProf = (lo && lo.profiles) || {};
    const rProf = (ro && ro.profiles) || {};
    const cutoff = Date.now() - 30 * 86400000;
    const profiles = {};
    new Set([...Object.keys(lProf), ...Object.keys(rProf)])
      .forEach(pid => {
        if (BAD_KEYS.has(pid)) return;
        const lp = lProf[pid] || null;
        const rp = rProf[pid] || null;
        const seenMap = {};
        [lp, rp].forEach(pr => {
          const seen = pr && pr.seen;
          if (!seen || typeof seen !== 'object') return;
          Object.keys(seen).forEach(id => {
            if (BAD_KEYS.has(id)) return;
            const ts = Number(seen[id]) || 0;
            if (ts > (seenMap[id] || 0)) seenMap[id] = ts;
          });
        });
        const seenOut = {};
        Object.keys(seenMap)
          .filter(id => seenMap[id] >= cutoff)
          .sort((a, b) => seenMap[b] - seenMap[a])
          .slice(0, 400)
          .forEach(id => { seenOut[id] = seenMap[id]; });
        let winner = lp;
        if (!lp) winner = rp;
        else if (rp) {
          const ld = lp.day || '', rd = rp.day || '';
          const lOk = heroValidPicks(lp.picks) >= 3;
          const rOk = heroValidPicks(rp.picks) >= 3;
          if (lOk !== rOk) winner = lOk ? lp : rp;
          else if (ld !== rd) winner = ld > rd ? lp : rp;
          else winner = fnv1a(heroPicksKey(lp.picks))
              <= fnv1a(heroPicksKey(rp.picks)) ? lp : rp;
        }
        const profOut = {};
        [lp, rp].forEach(pr => {
          if (!pr) return;
          Object.keys(pr).forEach(k => {
            if (!BAD_KEYS.has(k) && k !== 'seen'
                && !(k in profOut))
              profOut[k] = pr[k];
          });
        });
        if (winner) {
          profOut.day = winner.day || '';
          profOut.picks = Array.isArray(winner.picks)
            ? winner.picks : [];
        }
        profOut.seen = seenOut;
        profiles[pid] = profOut;
      });
    out.profiles = profiles;
    return out;
  }
  /* Ultima fonte que tocou (cine_last_source_v2): lista de
     descritores por perfil/obra/episodio/modo, SEM url nem
     headers -- whitelist na entrada, entao pacote de fora
     nao injeta link/credencial aqui. Uniao entrada a
     entrada (mais recente vence), perfil apagado sai pela
     lapide, teto por perfil/total igual Android/features. */
  function cleanLastSourceEntry(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e))
      return null;
    const field = (v, cap) => {
      const x = String(v == null ? '' : v)
        .replace(/\s+/g, ' ').trim();
      const low = x.toLowerCase();
      if (!x || low.includes('http://')
          || low.includes('https://')
          || low.includes('stremio://')
          || low.includes('magnet:')
          || low.includes('token=') || low.includes('api_key')
          || low.includes('password')
          || low.includes('bearer ')) return '';
      return x.length > cap ? x.slice(0, cap).trim() : x;
    };
    const profile = field(e.profile, 80);
    const id = field(e.id, 120);
    const origin = field(e.origin, 80);
    if (!profile || !id || !origin
        || BAD_KEYS.has(profile)) return null;
    const season = Number(e.season);
    const titleScope = season < 0;
    const hash = String(e.infoHash || '').trim().toLowerCase();
    return {
      profile, id,
      type: e.type === 'series' ? 'series' : 'movie',
      season: titleScope ? -1
        : Math.max(0, Number.isFinite(season) ? season : 0),
      episode: titleScope ? -1
        : Math.max(0, Number(e.episode) || 0),
      mode: e.mode === 'leg' ? 'leg' : 'dub',
      origin,
      name: titleScope ? '' : field(e.name, 160),
      title: titleScope ? '' : field(e.title, 240),
      infoHash: !titleScope
        && /^(?:[0-9a-f]{40}|[a-z2-7]{32})$/.test(hash)
        ? hash : '',
      fileIdx: !titleScope && Number.isInteger(e.fileIdx)
        ? e.fileIdx : -1,
      quality: ['4K', '1080p', '720p', '480p'].includes(e.quality)
        ? e.quality : 'other',
      updatedAt: Math.max(0, Number(e.updatedAt) || 0),
    };
  }
  function mergeCineLastSource(local, remote, profTomb) {
    const la = entryJson(local, 'cine_last_source_v2', null);
    const ra = entryJson(remote, 'cine_last_source_v2', null);
    if (!Array.isArray(la) && !Array.isArray(ra)) return null;
    const byKey = new Map();
    [la, ra].forEach(arr => (arr || []).forEach(raw => {
      const e = cleanLastSourceEntry(raw);
      if (!e) return;
      if (profTomb
          && (Number(profTomb[e.profile]) || 0) > e.updatedAt)
        return;
      const k = [e.profile, e.id, e.season, e.episode,
        e.mode].join('|');
      const cur = byKey.get(k);
      if (!cur || e.updatedAt >= cur.updatedAt)
        byKey.set(k, e);
    }));
    const all = [...byKey.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const perProfile = {};
    return all.filter(e => {
      perProfile[e.profile] = (perProfile[e.profile] || 0) + 1;
      return perProfile[e.profile] <= 80;
    }).slice(0, 240);
  }
  function mergeData(local, remote, remoteNewer) {
    local = local || {}; remote = remote || {};
    const out = {};
    const base = remoteNewer ? local : remote;
    const top = remoteNewer ? remote : local;
    Object.keys(base).forEach(k => {
      if (!BAD_KEYS.has(k)) out[k] = base[k];
    });
    Object.keys(top).forEach(k => {
      if (!BAD_KEYS.has(k)) out[k] = top[k];
    });
    /* Chave generica vence quem mexeu por ultimo NAQUELA chave
       (lilhub_key_at), nao o pacote inteiro: mexer num addon no
       PC nao apaga token/config mexido no celular. */
    const keyAtL = entryJson(local, 'lilhub_key_at', null) || {};
    const keyAtR = entryJson(remote, 'lilhub_key_at', null) || {};
    new Set([...Object.keys(local), ...Object.keys(remote)])
      .forEach(k => {
        if (k === 'lilhub_key_at' || BAD_KEYS.has(k)) return;
        const lt = Number(keyAtL[k]) || 0;
        const rt = Number(keyAtR[k]) || 0;
        if (lt === rt) return;
        const winner = lt > rt ? local : remote;
        if (winner[k]) out[k] = winner[k];
        else delete out[k];
      });
    /* Trakt vinculado e na conta: credencial vazia NAO apaga
       token guardado so por ter carimbo mais novo. Aparelho
       recem-atualizado/instalado (namespace local zerado,
       download da conta ainda nao chegou) que publica
       client/token vazios nao desconecta a conta inteira.
       Desconectar de verdade escreve vazio + trakt_use=false
       com carimbo >= o do token: so esse vazio vence. */
    {
      const credPrefixes = ['trakt_client_id_', 'trakt_token_',
        'trakt_refresh_'];
      const pids = new Set();
      [local, remote].forEach(side => Object.keys(side)
        .forEach(k => credPrefixes.forEach(p => {
          if (k.startsWith(p) && k.length > p.length)
            pids.add(k.slice(p.length));
        })));
      const strVal = (side, k) => {
        const e = side && side[k];
        return e && typeof e.v === 'string' ? e.v : null;
      };
      pids.forEach(pid => {
        const tokenKey = 'trakt_token_' + pid;
        const lt = strVal(local, tokenKey);
        const rt = strVal(remote, tokenKey);
        if (!lt === !rt) return; /* ambos cheios ou vazios */
        const full = lt ? local : remote;
        const empty = lt ? remote : local;
        const emptyKeyAt = lt ? keyAtR : keyAtL;
        const fullKeyAt = lt ? keyAtL : keyAtR;
        const useEntry = empty['trakt_use_' + pid];
        const disconnectIntent = useEntry
          && useEntry.v === false
          && (Number(emptyKeyAt['trakt_use_' + pid]) || 0)
            >= (Number(fullKeyAt[tokenKey]) || 0);
        if (disconnectIntent) return;
        credPrefixes.concat('trakt_expires_').forEach(p => {
          const k = p + pid;
          if (full[k]) out[k] = full[k];
          else delete out[k];
        });
      });
    }
    const keyAt = mergeKeyAt(local, remote);
    if (keyAt) out.lilhub_key_at = strEntry(keyAt);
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
    /* Perfil ATIVO sincroniza igual Android: aparelho so com
       perfil generico adota o personalizado da conta sozinho
       (entrou na conta e ficou "Perfil 1" era o bug). */
    {
      const la = entryJson(local, 'taste_profiles_v2', null) || [];
      const ra = entryJson(remote, 'taste_profiles_v2', null) || [];
      const lAct = (local.taste_profile || {}).v || '';
      const rAct = (remote.taste_profile || {}).v || '';
      const lGen = profileGeneric(la.find(p => p.id === lAct));
      const rGen = profileGeneric(ra.find(p => p.id === rAct));
      const lDef = la.every(p => p.id === 'convidado'
        || profileGeneric(p));
      const rDef = ra.every(p => p.id === 'convidado'
        || profileGeneric(p));
      let pick = null;
      if (lDef && !rDef && rAct) pick = rAct;
      else if (rDef && !lDef && lAct) pick = lAct;
      else if (lGen && !rGen && rAct && rAct !== 'convidado')
        pick = rAct;
      else if (rGen && !lGen && lAct && lAct !== 'convidado')
        pick = lAct;
      else {
        const lt = Number(keyAtL.taste_profile) || 0;
        const rt = Number(keyAtR.taste_profile) || 0;
        if (lt !== rt) pick = lt > rt ? lAct : rAct;
        else pick = remoteNewer ? (rAct || lAct) : (lAct || rAct);
      }
      const ids = (profs || []).map(p => p.id);
      if (pick && ids.length && !ids.includes(pick))
        pick = ids[0];
      if (pick) out.taste_profile = strEntry(pick);
    }
    const addons = mergeAddons(local, remote, remoteNewer);
    if (addons) out.addons_v2 = strEntry(addons);
    const addonTomb = mergeFlatStamps(local, remote,
      'addons_deleted');
    if (addonTomb) out.addons_deleted = strEntry(addonTomb);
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
    const hero = mergeHeroSeen(local, remote);
    if (hero) out.hero_seen = strEntry(hero);
    const lastSrc = mergeCineLastSource(local, remote,
      profTomb);
    if (lastSrc) out.cine_last_source_v2 = strEntry(lastSrc);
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
      if (BAD_KEYS.has(k) || deviceKey(k)) return;
      if (account && NEVER_ACCOUNT_KEYS.has(k)) return;
      if (!includeSecrets && (SECRET_KEYS.has(k)
          || isTraktSecretKey(k))) return;
      const e = prefs[k];
      if (e && typeof e === 'object' && 't' in e && 'v' in e)
        data[k] = e;
    });
    return data;
  }
  const api = { UNION_KEYS, SECRET_KEYS, NEVER_ACCOUNT_KEYS,
    deviceKey, mergeData, exportData, itemKey, entryJson,
    addonKey, mergeHeroSeen, fnv1a, sanitizeEntries,
    dedupeContinue, sameContinueWork, continueIdKey,
    normTitleKey, mergeCineLastSource,
    cleanLastSourceEntry };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilMerge = api;
})(typeof window !== 'undefined' ? window : globalThis);
