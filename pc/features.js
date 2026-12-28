'use strict';
/* Bloco 1+2 (PC): logica pura de diagnostico sanitizado,
   Watch Next, perfil infantil/PIN e estilo de legenda.
   Sem DOM, sem rede e sem segredo: o app.js liga isto na
   interface e o test-pc.js/harness conferem em Node.
   Nenhuma funcao aqui le token, e-mail, UID ou URL assinada;
   texto de erro passa por sanitizeText antes de guardar. */
(function (root) {
  /* ---------- sanitizacao ---------- */
  /* Mascara o que nunca pode ir pra tela de diagnostico,
     resumo copiado/exportado ou registro de erro: e-mail,
     URL inteira (assinada ou nao), caminho local, bearer/
     token/chave em query, sequencia longa tipo token/UID. */
  function sanitizeText(input, max) {
    let s = String(input == null ? '' : input);
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
      '[e-mail]');
    s = s.replace(/\b(?:https?|file|lhmedia):\/\/[^\s"'<>]+/gi,
      '[url]');
    s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
      'Bearer [mascarado]');
    s = s.replace(/\b(token|key|secret|password|senha|auth|api[_-]?key|access[_-]?token|refresh[_-]?token|uid)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[mascarado]');
    s = s.replace(/(?:[A-Za-z]:\\|\/home\/|\/Users\/)[^\s"'<>]+/g,
      '[caminho]');
    s = s.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[mascarado]');
    s = s.replace(/\s+/g, ' ').trim();
    const cap = Math.max(40, Number(max) || 240);
    return s.length > cap ? s.slice(0, cap - 1) + '…' : s;
  }
  /* Resumo copiavel/exportavel: so secoes e linhas ja
     montadas pelo app, tudo sanitizado de novo na saida. */
  function diagText(sections) {
    const out = ['Droppi PC - diagnostico sanitizado'];
    (Array.isArray(sections) ? sections : []).forEach(sec => {
      if (!sec || !sec.title) return;
      out.push('', sanitizeText(sec.title, 80));
      (Array.isArray(sec.lines) ? sec.lines : []).forEach(line => {
        const clean = sanitizeText(line, 300);
        if (clean) out.push('- ' + clean);
      });
    });
    return out.join('\n');
  }

  /* ---------- Watch Next ---------- */
  /* Regra conceitual (mesma do Android): episodio concluido
     ou perto do fim sugere o proximo; episodio em andamento
     retoma; filme retoma; serie sem proximo conhecido sai
     (concluida) sem inventar episodio. Sem a lista de
     episodios da obra, nao inventa o proximo: mantem a
     retomada do atual com reason 'next-unknown'. */
  const FINISH_RATIO = 0.95;
  const NEAR_RATIO = 0.93;
  const NEAR_LEFT_MS = 90000;
  const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
  function nextEpisode(episodes, season, episode) {
    const list = (Array.isArray(episodes) ? episodes : [])
      .map(e => ({ season: num(e && e.season),
        episode: num(e && (e.episode || e.number)) }))
      .filter(e => e.season > 0 && e.episode > 0)
      .sort((a, b) => a.season - b.season
        || a.episode - b.episode);
    const i = list.findIndex(e => e.season === season
      && e.episode === episode);
    if (i >= 0) return list[i + 1] || null;
    /* Atual fora da lista conhecida (ex.: lista parcial):
       proximo e o primeiro estritamente depois dele. */
    return list.find(e => e.season > season
      || (e.season === season && e.episode > episode)) || null;
  }
  function watchNext(entries, opts) {
    const o = opts || {};
    const profileId = String(o.profileId || '');
    const firstProfileId = String(o.firstProfileId || '');
    const byId = o.episodesById || {};
    const out = [];
    (Array.isArray(entries) ? entries : []).forEach(entry => {
      if (!entry || typeof entry !== 'object') return;
      /* Isolamento estrito: so o perfil ativo; entrada sem
         perfil (legado) so vale no primeiro perfil, igual
         ao continueEntries que ja existia. */
      const owner = entry.profile ? String(entry.profile) : '';
      if (owner && owner !== profileId) return;
      if (!owner && profileId !== firstProfileId) return;
      const type = entry.type === 'series' ? 'series' : 'movie';
      const season = num(entry.season), episode = num(entry.episode);
      const pos = Math.max(0, num(entry.pos));
      const dur = Math.max(0, num(entry.dur));
      const ratio = dur > 0 ? pos / dur : 0;
      const left = dur > 0 ? dur - pos : 0;
      const finished = dur > 0 && ratio >= FINISH_RATIO;
      if (type === 'movie') {
        if (finished) return; /* filme concluido sai */
        out.push({ entry, action: 'resume', season: 0,
          episode: 0, pos, dur, reason: 'movie-resume' });
        return;
      }
      const nearEnd = dur > 0 && !finished
        && (ratio >= NEAR_RATIO || left <= NEAR_LEFT_MS);
      /* pos 0 num episodio = proximo ja apontado (gravado
         ao concluir o anterior): sugere ele mesmo. */
      if (pos <= 0 && season > 0 && episode > 0) {
        out.push({ entry, action: 'next', season, episode,
          pos: 0, dur: 0, reason: 'next-queued' });
        return;
      }
      if (!finished && !nearEnd) {
        out.push({ entry, action: 'resume', season, episode,
          pos, dur, reason: 'episode-resume' });
        return;
      }
      const known = Object.prototype.hasOwnProperty.call(
        byId, entry.id) ? byId[entry.id] : null;
      if (!Array.isArray(known) || !known.length) {
        out.push({ entry, action: 'resume', season, episode,
          pos, dur, reason: 'next-unknown' });
        return;
      }
      const nx = nextEpisode(known, season, episode);
      if (!nx) return; /* sem proximo: concluida, sai */
      out.push({ entry, action: 'next', season: nx.season,
        episode: nx.episode, pos: 0, dur: 0,
        reason: finished ? 'episode-finished' : 'episode-near-end' });
    });
    const limit = Math.max(1, Number(o.limit) || 15);
    return out.slice(0, limit);
  }

  /* ---------- perfil infantil ---------- */
  /* Classificacao disponivel no catalogo do PC e esparsa:
     parseMeta guarda ageRating/certification/contentRating/
     rated quando a fonte manda; na maioria so ha genero.
     Regra segura e documentada na tela: classificacao
     conhecida manda; sem classificacao, so entra genero
     Infantil/Familia sem genero bloqueado junto. Animacao
     sozinha nao basta (anime adulto) e titulo sem genero
     conhecido fica fora. */
  const KIDS_SAFE_GENRES = new Set(['kids', 'infantil',
    'family', 'familia']);
  const KIDS_BLOCKED_GENRES = new Set(['horror', 'terror',
    'thriller', 'suspense', 'crime', 'war', 'guerra',
    'romance', 'mystery', 'misterio']);
  const normWord = s => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  function parseAgeRating(value) {
    if (value && typeof value === 'object') {
      const fields = ['ageRating', 'certification',
        'contentRating', 'classification', 'rated'];
      for (const f of fields) {
        const parsed = parseAgeRating(value[f]);
        if (parsed != null) return parsed;
      }
      return null;
    }
    if (typeof value === 'number' && Number.isFinite(value)
        && value >= 0 && value <= 21)
      return Math.round(value);
    const s = normWord(value).replace(/\s+/g, ' ');
    if (!s) return null;
    if (['l', 'livre', 'g', 'tv-g', 'tv-y', 'tv-y7',
      'all ages'].includes(s)) return 0;
    if (s === 'pg' || s === 'tv-pg') return 10;
    if (s === 'pg-13') return 13;
    if (s === 'tv-14') return 14;
    if (s === 'r' || s === 'tv-ma' || s === 'nc-17') return 18;
    const m = s.match(/^(?:a|age|idade)?\s*(0|6|7|10|12|13|14|16|18)(?:\s*anos?|\+)?$/);
    return m ? Number(m[1]) : null;
  }
  function kidsMaxAge(profile) {
    const n = Number(profile && profile.kidsMaxAge);
    return [6, 10, 12, 14].includes(n) ? n : 12;
  }
  function kidsAllowed(item, maxAge) {
    if (!item || typeof item !== 'object') return false;
    const cap = [6, 10, 12, 14].includes(Number(maxAge))
      ? Number(maxAge) : 12;
    const age = parseAgeRating(item);
    if (age != null) return age <= cap;
    const genres = (Array.isArray(item.genres)
      ? item.genres : String(item.genres || item.extra || '')
        .split(','))
      .map(normWord).filter(Boolean);
    if (!genres.length) return false;
    if (genres.some(g => KIDS_BLOCKED_GENRES.has(g)))
      return false;
    return genres.some(g => KIDS_SAFE_GENRES.has(g));
  }
  function kidsFilter(items, profile) {
    const list = Array.isArray(items) ? items : [];
    if (!profile || !profile.kids) return list.slice();
    const cap = kidsMaxAge(profile);
    return list.filter(it => kidsAllowed(it, cap));
  }

  /* ---------- PIN local ---------- */
  /* O PIN nunca e guardado em texto puro: o app guarda
     sal + hash SHA-256(sal:pin) numa chave so deste PC
     (pc_*, fora do sync/backup). Aqui ficam so o formato
     e a trava de tentativas. */
  const PIN_MAX_FAILS = 5;
  const PIN_LOCK_MS = 5 * 60 * 1000;
  const validPin = pin => /^[0-9]{4,6}$/.test(String(pin || ''));
  function pinAttempt(state, ok, nowMs) {
    const prev = state && typeof state === 'object' ? state : {};
    const now = Number(nowMs) || Date.now();
    const lockedUntil = Number(prev.lockedUntil) || 0;
    if (lockedUntil > now)
      return { fails: Number(prev.fails) || 0, lockedUntil,
        locked: true, remainingMs: lockedUntil - now };
    if (ok) return { fails: 0, lockedUntil: 0, locked: false,
      remainingMs: 0 };
    const fails = (Number(prev.fails) || 0) + 1;
    if (fails >= PIN_MAX_FAILS)
      return { fails: 0, lockedUntil: now + PIN_LOCK_MS,
        locked: true, remainingMs: PIN_LOCK_MS };
    return { fails, lockedUntil: 0, locked: false,
      remainingMs: 0 };
  }

  /* ---------- legenda (estilo) ---------- */
  /* Padrao seguro e leve: sem blur, so cor/fundo/tamanho/
     linha via CSS ::cue e VTTCue.line. Valores fora da
     faixa caem no padrao (pref antiga/adulterada nao
     quebra o player). */
  const SUB_DEFAULT = { size: 100, color: '#ffffff',
    bg: 55, line: 92, offset: 0 };
  const SUB_COLORS = ['#ffffff', '#ffe45e', '#7ee7ff'];
  function subStyle(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const clamp = (v, lo, hi, def) => {
      const n = Number(v);
      return Number.isFinite(n)
        ? Math.max(lo, Math.min(hi, Math.round(n))) : def;
    };
    return {
      size: clamp(o.size, 70, 170, SUB_DEFAULT.size),
      color: SUB_COLORS.includes(String(o.color || '')
        .toLowerCase())
        ? String(o.color).toLowerCase() : SUB_DEFAULT.color,
      bg: clamp(o.bg, 0, 90, SUB_DEFAULT.bg),
      line: clamp(o.line, 55, 96, SUB_DEFAULT.line),
      offset: Math.round(clamp(o.offset, -10000, 10000, 0)
        / 500) * 500,
    };
  }

  /* ---------- fontes do filme no detalhe (PC) ---------- */
  /* So filme lista fonte clicavel no detalhe; serie mantem
     temporadas/episodios e nunca recebe linha aqui. A lista
     vem da mesma busca do Assistir (fetchSources 'dubbed' no
     app.js): espanhol ja sai la (score -999 em sourceInfo) e
     aqui sai de novo por defesa, pra nunca aparecer como
     dublagem. Linha mostra origem/qualidade/idioma e rotulo
     sanitizado: URL (assinada ou nao) nunca vai pra tela. */
  function sourceQuality(text) {
    const s = normWord(text);
    let q = '';
    if (/\b(2160p?|4k|uhd)\b/.test(s)) q = '4K';
    else if (/\b1080p?\b/.test(s)) q = '1080p';
    else if (/\b720p?\b/.test(s)) q = '720p';
    else if (/\b480p?\b/.test(s)) q = '480p';
    else if (/\bsd\b/.test(s)) q = 'SD';
    else if (/\b360p?\b/.test(s)) q = '360p';
    if (q && /\bhdr\b/.test(s)) q += ' HDR';
    return q;
  }
  /* Idioma da fonte pelo rotulo do addon. Espanhol NUNCA e
     dublagem: "Espanol Latino + Legenda Portugues" e audio
     espanhol com legenda, nao dublado PT-BR (a regra antiga
     via "portugues" e deixava passar como dublado). So
     escapa da recusa quem declara audio PT de verdade
     (dual com portugues/pt-br) sem declarar dublagem
     espanhola. "espanhol/castelhano" (grafia PT) tambem
     contam; antes so "espanol/castellano" casavam. */
  function sourceLang(text, dubbedOnly) {
    const label = ' ' + normWord(text)
      .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ') + ' ';
    const esDub = /\b(dublado|audio|dub|voz) (em )?(espanol|espanhol|castellano|castelhano|latino|spanish)\b/
      .test(label)
      || /\b(espanol|espanhol|castellano|castelhano) (latino )?(dublado|audio)\b/
        .test(label);
    const esMark = /\b(espanol|espanhol|castellano|castelhano|latino|spanish|pelicula)\b/
      .test(label);
    /* Legenda em portugues nao e audio: tira do caminho
       antes de procurar audio PT. */
    const audioLabel = label
      .replace(/\b(legenda|legendas|legendado|subs?|subtitled) (em )?(portugues|pt br|ptbr)\b/g, ' ')
      .replace(/\b(portugues|pt br|ptbr) (legenda|legendas|legendado|subs?)\b/g, ' ');
    const ptAudio = /\b(dublado|audio|dub|voz) (em )?(portugues|pt br|ptbr|brasileiro)\b/
        .test(audioLabel)
      || /\b(portugues|pt br|ptbr) (dublado|audio)\b/
        .test(audioLabel)
      || /\bdual\b[^.]{0,24}\b(portugues|pt br|ptbr)\b/
        .test(audioLabel);
    const ptFlag = String(text || '').includes('\u{1F1F5}\u{1F1F9}');
    const brFlag = String(text || '').includes('\u{1F1E7}\u{1F1F7}');
    const ptMark = ptFlag || brFlag
      || /\b(portugues|pt br|ptbr|pt pt|portugal|por|pt)\b/.test(audioLabel);
    const spanish = esDub || (esMark && !ptAudio);
    const confirmed = brFlag
      || /\b(pt br|ptbr|brasileiro|brasileira|pob)\b/.test(audioLabel);
    const dubbed = !spanish && (ptAudio
      || (/\bdublado\b/.test(label) && !esMark)
      || (ptMark && !esMark)
      || !!dubbedOnly);
    const dubProbable = dubbed && !confirmed && !dubbedOnly;
    const subbed = /\b(legendado|legenda|legendas|subtitled|subs)\b/
        .test(label)
      || (!dubbed && !spanish);
    return { spanish, dubbed, subbed, dubProbable,
      dubConfirmed: dubbed && !dubProbable };
  }
  function spanishOnlySource(s) {
    if (s && s.spanish) return true;
    return sourceLang(((s && s.origin) || '') + ' '
      + ((s && s.label) || ''), false).spanish
      && !(s && s.dubbed && !s.spanish
        && /\b(portugues|pt br|ptbr)\b/.test(normWord(
          ((s && s.origin) || '') + ' ' + ((s && s.label) || '')))
        && !/\b(espanol|espanhol|castellano|castelhano|latino)\b/
          .test(normWord(((s && s.label) || ''))));
  }
  /* Base de addon normalizada: aceita stremio://, tira
     /manifest.json (com ou sem barra/query/hash) e a query
     solta, que quebrava o caminho /stream/... montado por
     cima. Configuracao de addon pessoal vive no caminho,
     nao na query, entao nada legitimo se perde. */
  function cleanAddonBase(raw) {
    let s = String(raw || '').trim()
      .replace(/^stremio:\/\//i, 'https://');
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:')
        return s.replace(/\/+$/, '');
      u.hash = ''; u.search = '';
      u.pathname = u.pathname
        .replace(/\/manifest\.json\/?$/i, '')
        .replace(/\/+$/, '');
      return u.href.replace(/\/+$/, '');
    } catch (e) {
      return s.replace(/[?#].*$/, '')
        .replace(/\/manifest\.json\/?$/i, '')
        .replace(/\/+$/, '');
    }
  }
  /* Headers que um addon pode pedir pra fonte
     (behaviorHints.proxyHeaders do protocolo Stremio):
     Referer/Origin/User-Agent/Accept/Accept-Language e
     X-* inofensivo (algum CDN de TV exige X-... proprio),
     sem quebra de linha/controle, teto de tamanho e de
     quantidade, Referer/Origin http(s) sem credencial. O
     resto (Cookie/Authorization/Host/X-Forwarded-* etc.)
     nunca entra: addon nao injeta credencial nem forja
     origem no download nem no player. Quem aplica e o
     proxy lhmedia do processo principal (a pagina nao
     consegue mandar Referer/Origin/UA sozinha). */
  const STREAM_HEADER_DENY = /^(?:host|connection|content-length|transfer-encoding|range|if-range|x-forwarded(?:-.*)?|x-real-ip|x-original-url|x-rewrite-url|x-host|x-forwarded-host)$/i;
  function cleanStreamHeaders(raw, allowSensitive) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const req = src.request && typeof src.request === 'object'
      ? src.request : src;
    const out = {};
    Object.keys(req).forEach(k => {
      if (Object.keys(out).length >= 8) return;
      const lk = String(k).trim().toLowerCase();
      if (!lk || STREAM_HEADER_DENY.test(lk)) return;
      let name = { referer: 'Referer', referrer: 'Referer',
        origin: 'Origin', 'user-agent': 'User-Agent',
        accept: 'Accept',
        'accept-language': 'Accept-Language',
        ...(allowSensitive ? { cookie: 'Cookie',
          authorization: 'Authorization' } : {}) }[lk];
      if (!name && /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lk))
        name = lk.split('-').map(p =>
          p.charAt(0).toUpperCase() + p.slice(1)).join('-');
      if (!name || out[name]) return;
      const rawV = Array.isArray(req[k])
        ? req[k].map(x => String(x || '').trim())
            .filter(Boolean).join('; ')
        : String(req[k] || '');
      const v = rawV
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim().slice(0, allowSensitive ? 4096 : 512);
      if (!v) return;
      if (name === 'Referer' || name === 'Origin') {
        try {
          const u = new URL(v);
          if ((u.protocol !== 'http:' && u.protocol !== 'https:')
              || u.username || u.password) return;
        } catch (e) { return; }
      }
      out[name] = v;
    });
    return Object.keys(out).length ? out : null;
  }
  /* Headers de uma stream Stremio, de onde o addon os
     tiver posto: behaviorHints.proxyHeaders (protocolo),
     headers/requestHeaders (variantes de addon de TV) e
     behaviorHints.headers. Primeiro que limpar vence por
     nome; o resto completa. */
  function streamHeadersOf(st, allowSensitive) {
    if (!st || typeof st !== 'object') return null;
    const bh = st.behaviorHints || {};
    const out = {};
    [bh.proxyHeaders, st.headers, st.requestHeaders,
      bh.headers].forEach(raw => {
      const clean = cleanStreamHeaders(raw, allowSensitive);
      if (!clean) return;
      Object.keys(clean).forEach(k => {
        if (!out[k] && Object.keys(out).length < 8)
          out[k] = clean[k];
      });
    });
    return Object.keys(out).length ? out : null;
  }
  /* URL de stream do addon: absoluta http(s), relativa ao
     addon ("/stream/x" ou "stream/x", com a configuracao
     pessoal no caminho da base) ou protocol-relative
     ("//cdn/..."). Credencial embutida e esquema estranho
     (magnet/data/file/javascript) ficam fora. */
  function resolveStreamUrl(raw, base) {
    const s = String(raw || '').trim();
    if (!s || /^(?:magnet|data|file|javascript|blob):/i
        .test(s)) return '';
    try {
      let b = cleanAddonBase(base || '');
      /* Base de addon e diretorio (configuracao no
         caminho); base de lista M3U e arquivo. */
      if (b && !/\/$/.test(b)
          && !/\.(?:m3u8?|json|txt)$/i.test(
            new URL(b).pathname)) b += '/';
      const u = b ? new URL(s, b) : new URL(s);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:')
          || u.username || u.password) return '';
      return u.href;
    } catch (e) { return ''; }
  }
  /* Tipo tocavel da fonte pelo endereco/rotulo. HLS sem
     extensao (proxy de addon de TV) cai em 'unknown' e o
     player fareja pelo proxy antes de desistir; DASH e
     detectado pra pular com aviso honesto (PC nao tem
     player DASH nem CDM de DRM). */
  /* ID que addon entende: interno tmdb:movie:671 vira
     tmdb:671 (FenixFlix devolve vazio pro formato interno;
     era o Harry Potter sem fonte com fonte no Nuvio). */
  function normalizeStreamId(id) {
    const x = String(id || '').trim();
    if (x.startsWith('tmdb:movie:'))
      return 'tmdb:' + x.slice('tmdb:movie:'.length);
    if (x.startsWith('tmdb:series:'))
      return 'tmdb:' + x.slice('tmdb:series:'.length);
    return x;
  }
  function streamKind(url, label, filename) {
    const text = (String(label || '') + ' '
      + String(filename || '')).toLowerCase();
    let path = '', query = '';
    try {
      const u = new URL(String(url || ''));
      path = u.pathname.toLowerCase();
      query = u.search.toLowerCase();
    } catch (e) {
      path = String(url || '').toLowerCase();
    }
    /* HEVC/H.265 (qualquer conteiner: MP4, HLS, sem
       extensao): o Chromium do Electron no Linux nao
       decodifica HEVC no <video>, entao vai pro mesmo
       caminho de conversao do MKV (ffmpeg -> H.264/AAC
       HLS no main) em vez de ir direto e ficar preto.
       DASH fica fora: sem player DASH/DRM no PC. */
    if (!/\.mpd(?:$|[/?#])/.test(path)
        && /(?:^|[^a-z0-9])(?:hevc|h\.?265|x265|hev1|hvc1)(?:[^a-z0-9]|$)/
          .test(text + ' ' + path))
      return 'mkv';
    if (/\.m3u8?(?:$|[/?#])/.test(path) || /\/m3u8\//.test(path)
        || /[?&](?:format|type|output|ext)=(?:m3u8?|hls)\b/
          .test(query)
        || /\.m3u8?\b/.test(text) || /\bhls\b/.test(text))
      return 'hls';
    if (/\.mpd(?:$|[/?#])/.test(path) || /\/dash\//.test(path)
        || /[?&](?:format|type|output|ext)=(?:mpd|dash)\b/
          .test(query)
        || /\.mpd\b/.test(text) || /\bdash\b/.test(text))
      return 'dash';
    /* MKV: Chromium/Electron nao abre o conteiner
       Matroska no <video> (e muito MKV vem HEVC/AC3/DTS).
       Tipo proprio: o player manda pro proxy do main,
       que remuxa/transcodifica pra HLS com ffmpeg. */
    if (/\.mkv(?:$|[/?#])/.test(path)
        || /\.mkv\b/.test(text)
        || /matroska/.test(text))
      return 'mkv';
    if (/\.(?:mp4|webm|mov|m4v|ts|avi|mp3|m4a|aac|ogg|opus|flac|wav)(?:$|[/?#])/
        .test(path)
        || /\.(?:mp4|webm|mov|m4v)\b/.test(text))
      return 'file';
    return 'unknown';
  }
  /* Farejo pelo conteudo (proxy): playlist HLS, manifesto
     DASH ou arquivo, pelo content-type e/ou primeiros
     bytes. Mirror sem extensao (FenixFlix) responde MP4
     H264/AAC com filename so "1080p": quem prova e a
     assinatura ftyp nos bytes, nao o rotulo. Pagina de
     erro (HTML/texto/JSON) e 'dead', nunca arquivo: tocar
     isso no <video> so prendia no watchdog/conversao.
     Sem prova nenhuma, 'unknown' (quem chama o probe
     decide; ver probeDecision). head pode ser texto ou
     bytes (Uint8Array/Array): byte vira caractere de
     mesmo codigo, assinatura ASCII sobrevive intacta. */
  function playlistKindFromContent(contentType, head) {
    const ct = String(contentType || '').toLowerCase();
    let raw = '';
    if (head && typeof head !== 'string'
        && typeof head.length === 'number') {
      const n = Math.min(head.length, 8192);
      for (let i = 0; i < n; i++)
        raw += String.fromCharCode(head[i] & 0xff);
    } else raw = String(head || '');
    const text = raw.replace(/^\ufeff/, '').trimStart();
    if (text.startsWith('#EXTM3U')) return 'hls';
    if (/^<\?xml[\s\S]{0,512}?<MPD[\s>]/.test(text)
        || text.startsWith('<MPD'))
      return 'dash';
    /* Erro em HTML nao vira video nem com content-type
       de video/playlist mentindo por cima. */
    if (/^(?:<!doctype\s+html|<html[\s>])/i.test(text)
        || ct.includes('text/html')
        || ct.includes('application/xhtml'))
      return 'dead';
    /* Assinaturas de conteiner: EBML (MKV/WebM converte),
       ftyp/styp (MP4/MOV/M4V direto), RIFF/Ogg/ID3 e
       MPEG-TS (sync 0x47 repetido a cada 188 bytes). */
    if (raw.length >= 4 && raw.charCodeAt(0) === 0x1a
        && raw.charCodeAt(1) === 0x45
        && raw.charCodeAt(2) === 0xdf
        && raw.charCodeAt(3) === 0xa3)
      return 'mkv';
    if (raw.slice(4, 8) === 'ftyp'
        || raw.slice(4, 8) === 'styp')
      return 'file';
    if (raw.startsWith('RIFF') || raw.startsWith('OggS')
        || raw.startsWith('ID3'))
      return 'file';
    if (raw.length > 188 && raw.charCodeAt(0) === 0x47
        && raw.charCodeAt(188) === 0x47)
      return 'file';
    if (ct.includes('mpegurl')) return 'hls';
    if (ct.includes('dash+xml')) return 'dash';
    if (ct.includes('matroska') || ct.includes('x-mkv'))
      return 'mkv';
    if (/^(?:video|audio)\//.test(ct)) return 'file';
    /* Texto/JSON/XML que nao e playlist nem manifesto e
       pagina de erro da fonte, nao midia. */
    if (/^(?:text\/|application\/(?:json|xml))/.test(ct)
        || /^[\[{]/.test(text))
      return 'dead';
    return 'unknown';
  }
  /* Decisao do probe de fonte sem extensao: so toca com
     prova (kind tocavel + HTTP 2xx). 403/404/5xx, timeout
     (status 0), HTML e inconclusivo sao fonte morta e o
     player pula na hora pro proximo mirror, em vez de
     abrir o arquivo ruim e esperar watchdog/conversao.
     RD baixando (409/202), DRM (flag/451) e DASH mantem
     motivo proprio e a mensagem honesta de sempre. */
  function probeDecision(probe) {
    const p = probe || {};
    const status = Number(p.status) || 0;
    const kind = String(p.kind || '');
    if (status === 409 || status === 202)
      return { action: 'rd-downloading' };
    if (p.drm || status === 451) return { action: 'drm' };
    if (kind === 'dash' && status >= 200 && status < 300)
      return { action: 'dash' };
    if ((kind === 'hls' || kind === 'file' || kind === 'mkv')
        && status >= 200 && status < 300)
      return { action: 'play', kind };
    return { action: 'dead' };
  }
  /* DRM que o PC nao toca: HLS SAMPLE-AES/FairPlay (AES-128
     comum o hls.js abre com a chave) e DASH com
     ContentProtection Widevine/PlayReady/FairPlay/pssh. */
  function hlsDrmKind(text) {
    const s = String(text || '');
    const keys = s.match(/#EXT-X-(?:SESSION-)?KEY:[^\n]*/gi)
      || [];
    for (const line of keys) {
      if (/METHOD=(?:SAMPLE-AES(?:-CTR)?|FAIRPLAY)/i.test(line)
          || /KEYFORMAT="urn:uuid:[^"]*(?:edef8ba9|9a04f079|94ce86fb)/i
            .test(line)
          || /com\.apple\.streamingkeydelivery/i.test(line))
        return 'drm';
    }
    return '';
  }
  function dashDrmKind(text) {
    const s = String(text || '');
    if (!/<ContentProtection[\s>]/i.test(s)) return '';
    return /(?:edef8ba9|9a04f079|94ce86fb|widevine|playready|fairplay|cenc:pssh|<pssh)/i
      .test(s) ? 'drm' : '';
  }
  /* URL do proxy de midia do main (lhmedia): aplica os
     headers pedidos e, em playlist, reescreve os filhos
     pra passarem pelo mesmo proxy. kind: 'hls'|'probe'|
     '' (arquivo/segmento). Header nunca vai pra tela/log:
     sanitizeText mascara lhmedia:// inteiro. */
  function mediaProxyUrl(url, headers, kind, allowSensitive) {
    const clean = cleanStreamHeaders(headers, allowSensitive);
    let out = 'lhmedia://s/?u='
      + encodeURIComponent(String(url || ''));
    if (clean)
      out += '&h=' + encodeURIComponent(JSON.stringify(clean));
    if (kind === 'hls' || kind === 'probe' || kind === 'mkv')
      out += '&k=' + kind;
    if (allowSensitive && clean
        && (clean.Cookie || clean.Authorization))
      out += '&s=1';
    return out;
  }
  /* Le o parametro h de volta (main): JSON com teto,
     limpo de novo aqui (renderer nao e fonte confiavel). */
  function parseMediaProxyHeaders(raw, allowSensitive) {
    const s = String(raw || '');
    if (!s || s.length > 8192) return null;
    try {
      return cleanStreamHeaders(JSON.parse(s), allowSensitive);
    } catch (e) { return null; }
  }
  /* Linha #EXTINF de lista M3U: o nome vem depois da
     primeira virgula FORA de aspas (a antiga usava a
     ultima, cortando canal com virgula no nome e lendo
     atributo com virgula como nome). Atributos com
     aspas simples ou sem aspas tambem entram. */
  function parseExtinf(line) {
    const s = String(line || '');
    let inQuote = false, cut = -1;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') inQuote = !inQuote;
      else if (s[i] === ',' && !inQuote) { cut = i; break; }
    }
    const head = cut >= 0 ? s.slice(0, cut) : s;
    const name = cut >= 0 ? s.slice(cut + 1).trim() : '';
    const attr = key => {
      const m = head.match(new RegExp(key
        + '=(?:"([^"]*)"|\'([^\']*)\'|([^\\s]+))', 'i'));
      return m ? String(m[1] || m[2] || m[3] || '').trim() : '';
    };
    return { name, logo: attr('tvg-logo'),
      group: attr('group-title'), tvgId: attr('tvg-id') };
  }
  /* ---------- acervo livre (Wikimedia Commons) ---------- */
  /* Fonte legal nova do PC: API publica do Wikimedia
     Commons (sem chave, sem link pessoal). So entra
     arquivo de video com licenca livre declarada nos
     metadados (dominio publico, CC0, CC BY ou CC BY-SA;
     NC/ND e restricao declarada ficam fora), hospedado
     no upload.wikimedia.org em https e com titulo
     casando com a obra pedida (ano divergente no nome do
     arquivo recusa). Nao promete catalogo comercial:
     cobre classico em dominio publico e obra livre,
     audio original (nunca rotulado dublado sem prova) e
     credito da licenca no rotulo da fonte. */
  const COMMONS_LICENSES = /^(public domain|cc0|cc by( \d\.\d)?|cc by-sa( \d\.\d)?)$/i;
  function commonsSources(payload, want) {
    const w = want || {};
    const titles = [w.origTitle, w.title]
      .map(t => normWord(t).replace(/[^a-z0-9]+/g, ' ')
        .replace(/ +/g, ' ').trim())
      .filter(t => t.length >= 3);
    if (!titles.length) return [];
    const year = Number(w.year) || 0;
    const pages = payload && payload.query
      && Array.isArray(payload.query.pages)
      ? payload.query.pages : [];
    const out = [];
    pages.forEach(page => {
      const info = page && Array.isArray(page.imageinfo)
        ? page.imageinfo[0] : null;
      if (!info || !info.url) return;
      let u;
      try { u = new URL(String(info.url)); } catch (e) { return; }
      if (u.protocol !== 'https:'
          || u.hostname !== 'upload.wikimedia.org'
          || u.username || u.password) return;
      const mime = String(info.mime || '').toLowerCase();
      if (mime && !mime.startsWith('video/')) return;
      if (!/\.(webm|ogv|mp4|mov)$/i.test(u.pathname)) return;
      const meta = info.extmetadata || {};
      const metaVal = k => String(
        (meta[k] && meta[k].value) || '')
        .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const license = metaVal('LicenseShortName');
      if (!COMMONS_LICENSES.test(license)) return;
      if (metaVal('Restrictions')) return;
      const fileTitle = normWord(String(page.title || '')
        .replace(/^file:/i, '')
        .replace(/\.(webm|ogv|mp4|mov)$/i, ''))
        .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();
      const fileYear = Number(
        (fileTitle.match(/\b(18|19|20)\d{2}\b/) || [])[0]) || 0;
      if (year && fileYear && Math.abs(fileYear - year) > 1)
        return;
      const bare = fileTitle.replace(/\b(18|19|20)\d{2}\b/g, ' ')
        .replace(/ +/g, ' ').trim();
      const match = titles.some(t => bare === t
        || bare.startsWith(t + ' ')
        || (' ' + bare + ' ').includes(' ' + t + ' '));
      if (!match) return;
      /* Clipe/trailer conhecido nao vira filme: duracao
         declarada curta recusa; sem duracao, entra com
         nota baixa e a pessoa ve a origem no rotulo. */
      const vinfo = page && Array.isArray(page.videoinfo)
        ? page.videoinfo[0] : null;
      const dur = Number(info.duration
        || (vinfo && vinfo.duration)) || 0;
      if (dur && dur < 1200) return;
      /* Transcode WebM leve primeiro quando a API lista
         derivados (prop=videoinfo); original depois.
         .mov/.ogv so se for o unico caminho (Chromium
         nem sempre toca). */
      const derivs = vinfo && Array.isArray(vinfo.derivatives)
        ? vinfo.derivatives
        : (Array.isArray(info.derivatives)
          ? info.derivatives : []);
      const webm = derivs
        .filter(d => d && d.src
          && /^https:\/\/upload\.wikimedia\.org\//.test(d.src)
          && /\.webm($|\?)/i.test(d.src))
        .sort((a, b) => (Number(a.height) || 0)
          - (Number(b.height) || 0));
      const pick = webm.find(d => (Number(d.height) || 0) >= 360)
        || webm[webm.length - 1] || null;
      const artist = sanitizeText(metaVal('Artist'), 60);
      const credit = artist && !/unknown|desconhecid/i.test(artist)
        ? ' · ' + artist : '';
      out.push({
        url: pick ? pick.src : u.href,
        origin: 'Wikimedia Commons',
        label: 'Acervo livre · ' + license + credit
          + (pick && pick.height ? ' · ' + pick.height + 'p' : ''),
        score: 5, dubbed: false, subbed: true,
        spanish: false, legal: true,
      });
    });
    return out.slice(0, 4);
  }
  /* ---------- Archive.org (paridade com o Android) ---------- */
  /* API publica sem chave e sem link pessoal. Mesmo crivo
     do Android: titulo casa, trailer/sample fora, arquivo
     de video com tamanho de filme; dublado SO com idioma
     portugues no metadado ou rotulo explicito de dublagem
     em portugues ("dublado" sozinho nao prova idioma) e
     espanhol veta. Sem sinal de classificacao etaria, o
     app.js nao chama isto no perfil infantil. Nao promete
     licenca: rotulo mostra a origem, sem selo de acervo
     livre (isso e do Commons, com licenca declarada). */
  function archiveLangText(v) {
    return (Array.isArray(v) ? v.join(' ') : String(v || ''))
      .toLowerCase();
  }
  function archiveDubbedPt(language, label) {
    const lang = ' ' + normWord(archiveLangText(language))
      .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ') + ' ';
    const x = ' ' + normWord(label)
      .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ') + ' ';
    if (sourceLang(label, false).spanish) return false;
    if (/ (por|pt|portuguese|portugues|pt br|ptbr) /.test(lang))
      return true;
    const ptMark = / (pt br|ptbr|portugues|portuguese|brasileiro|brasileira|pob) /
      .test(x);
    const dubbedWord = / (dublado|dublada|dublagem) /.test(x)
      || / audio (portugues|pt br|pt) /.test(x);
    return ptMark && (dubbedWord || / (pt br|ptbr) /.test(x));
  }
  function archiveTitleMatch(candidate, want) {
    const titles = [want && want.origTitle, want && want.title]
      .map(t => normWord(t).replace(/[^a-z0-9]+/g, ' ')
        .replace(/ +/g, ' ').trim())
      .filter(t => t.length >= 3);
    const c = ' ' + normWord(candidate)
      .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ') + ' ';
    return titles.some(t => {
      const words = t.split(' ').filter(w => w.length >= 3);
      if (!words.length) return false;
      const hit = words.filter(w => c.includes(' ' + w)).length;
      return hit >= Math.max(1, Math.ceil(words.length * 2 / 3));
    });
  }
  function archiveCandidates(payload, want) {
    const docs = payload && payload.response
      && Array.isArray(payload.response.docs)
      ? payload.response.docs : [];
    const year = Number(want && want.year) || 0;
    const out = [];
    docs.forEach(d => {
      if (!d || out.length >= 4) return;
      const identifier = String(d.identifier || '');
      const title = String(d.title || '');
      const low = (identifier + ' ' + title).toLowerCase();
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(identifier)
          || identifier.includes('..')
          || /trailer|sample|featurette/.test(low)
          || !archiveTitleMatch(title + ' ' + identifier, want))
        return;
      const docYear = Number(d.year) || 0;
      if (year && docYear && Math.abs(docYear - year) > 1) return;
      out.push({ identifier, title, year: docYear,
        language: d.language || '' });
    });
    return out;
  }
  function archiveSource(candidate, meta, want, season, episode) {
    if (!candidate || !candidate.identifier
        || !meta || !Array.isArray(meta.files)) return null;
    const isSeries = want && want.type === 'series';
    const pat1 = 's' + String(season || 0).padStart(2, '0')
      + 'e' + String(episode || 0).padStart(2, '0');
    const pat2 = (season || 0) + 'x' + (episode || 0);
    const extRank = name => name.endsWith('.mp4') ? 0
      : name.endsWith('.webm') ? 1 : 2;
    const files = meta.files.filter(f => {
      if (!f || !f.name) return false;
      const nl = String(f.name).toLowerCase();
      if (!/\.(mp4|webm|mkv)$/.test(nl)
          || /trailer|sample/.test(nl)) return false;
      if (isSeries && !nl.includes(pat1) && !nl.includes(pat2))
        return false;
      const size = Number(f.size) || 0;
      return !(size > 0 && size < 30 * 1024 * 1024);
    }).sort((a, b) => {
      const over = f => (Number(f.size) || 0)
        > 4 * 1024 * 1024 * 1024 ? 1 : 0;
      return over(a) - over(b)
        || extRank(String(a.name).toLowerCase())
          - extRank(String(b.name).toLowerCase())
        || (Number(b.size) || 0) - (Number(a.size) || 0);
    });
    if (!files.length) return null;
    const best = String(files[0].name);
    const metaLang = meta.metadata && meta.metadata.language;
    const label = candidate.identifier + ' ' + candidate.title
      + ' ' + best;
    if (sourceLang(label, false).spanish) return null;
    const dubbed = archiveDubbedPt(
      archiveLangText(candidate.language) + ' '
        + archiveLangText(metaLang), label);
    const url = 'https://archive.org/download/'
      + encodeURIComponent(candidate.identifier) + '/'
      + best.split('/').map(encodeURIComponent).join('/');
    return {
      url, origin: 'Archive.org',
      label: (sanitizeText(candidate.title, 70)
          || 'Archive.org')
        + (dubbed ? ' · dublado PT (metadado)'
          : ' · áudio original'),
      score: dubbed ? 45 : 10,
      dubbed, subbed: !dubbed, spanish: false, legal: false,
    };
  }

  /* Archive/Prelinger hardened (paridade ArchiveCore.java):
     HLS master > HLS > MP4<2GB > MP4>=2GB; metadados e
     imagens fora; size invalido nao quebra; filename com
     encode por segmento; audio_status honesto. */
  const ARCHIVE_UA = 'LilHub-Stream/1.0';
  const ARCHIVE_CLASSICS_QUERY =
    'collection:feature_films AND mediatype:movies';
  const ARCHIVE_CARTOONS_QUERY = 'collection:prelinger AND '
    + 'mediatype:movies AND subject:(cartoon OR animation)';
  function archiveSize(v) {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : -1;
  }
  function archiveFilePriority(f) {
    if (!f || !f.name) return 99;
    const n = String(f.name).toLowerCase();
    const fmt = String(f.format || '').toLowerCase();
    if (/\.(jpg|jpeg|png|gif|pdf|txt|xml|json|srt|vtt|mp3|ogg|wav)$/.test(n))
      return 99;
    if (n.endsWith('.m3u8') || fmt.includes('hls'))
      return (n.includes('master') || n.includes('index')) ? 0 : 1;
    if (n.endsWith('.mp4')
        && (fmt.includes('mpeg4') || fmt.includes('h.264')
          || fmt.includes('mp4') || !fmt)) {
      const size = archiveSize(f.size);
      return size >= 0 && size < 2000000000 ? 2 : 3;
    }
    return 99;
  }
  function archiveCollectLang(v, out) {
    if (v == null) return;
    if (Array.isArray(v)) { v.forEach(x => archiveCollectLang(x, out)); return; }
    if (typeof v === 'object') {
      archiveCollectLang(v.language, out);
      archiveCollectLang(v.lang, out); return;
    }
    String(v).toLowerCase().split(/[,;/| ]+/)
      .forEach(x => { if (x) out.add(x); });
  }
  function archiveAudioStatus(language, audio, collection) {
    const langs = new Set();
    archiveCollectLang(language, langs);
    archiveCollectLang(audio, langs);
    const pt = new Set(['por','pt','pt-br','portuguese',
      'português','portugues','pob']);
    for (const l of langs) if (pt.has(l)) return 'pt-BR';
    const coll = new Set(); archiveCollectLang(collection, coll);
    const pre = [...coll].some(x => x.includes('prelinger'))
      || String(collection || '').toLowerCase().includes('prelinger');
    return pre ? 'original' : 'unconfirmed';
  }
  const archiveAudioLabel = st => st === 'pt-BR'
    ? 'Áudio PT-BR confirmado' : st === 'original'
      ? 'Áudio original' : 'Áudio não confirmado';
  function archivePick(identifier, meta) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(identifier || ''))
        || String(identifier).includes('..')
        || !meta || !Array.isArray(meta.files)) return null;
    let best = null;
    meta.files.forEach(f => {
      const pr = archiveFilePriority(f);
      if (pr >= 99) return;
      const size = archiveSize(f.size);
      if (!best || pr < best.priority
          || (pr === best.priority && size >= 0
            && (best.size < 0 || size < best.size))) {
        const name = String(f.name);
        if (name.split('/').some(x => !x || x === '.' || x === '..')) return;
        best = { name, size, priority: pr,
          kind: pr <= 1 ? 'hls' : 'mp4',
          url: 'https://archive.org/download/'
            + encodeURIComponent(identifier) + '/'
            + name.split('/').map(encodeURIComponent).join('/') };
      }
    });
    if (!best) return null;
    const md = meta.metadata || {};
    best.audioStatus = archiveAudioStatus(
      md.language, md.audio, md.collection);
    return best;
  }
  function archiveSearchUrl(query, rows) {
    const q = new URLSearchParams();
    q.set('q', query);
    ['identifier','title','year','language','collection']
      .forEach(f => q.append('fl[]', f));
    q.append('sort[]', 'downloads desc');
    q.set('rows', String(Math.max(1, Math.min(50, rows || 15))));
    q.set('output', 'json');
    return 'https://archive.org/advancedsearch.php?' + q;
  }
  function archiveRowItems(payload, label) {
    const docs = payload && payload.response
      && Array.isArray(payload.response.docs)
      ? payload.response.docs : [];
    return docs.filter(d => d
      && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(d.identifier || ''))
      && !String(d.identifier).includes('..') && d.title)
      .map(d => {
        const st = archiveAudioStatus(d.language, null, d.collection);
        return { id: String(d.identifier), type: 'archive',
          kind2: 'archive', title: String(d.title),
          poster: 'https://archive.org/services/img/' + d.identifier,
          image: 'https://archive.org/services/img/' + d.identifier,
          backdrop: 'https://archive.org/services/img/' + d.identifier,
          year: String(d.year || ''),
          subtitle: [d.year, 'grátis', archiveAudioLabel(st)]
            .filter(Boolean).join(' · '),
          genres: [label || 'Clássico'],
          syn: (label || 'Clássico')
            + ' em acervo público do Archive.org. '
            + archiveAudioLabel(st) + '.',
          audioStatus: st };
      });
  }
  /* Addon Pack do usuario: so HTTPS publico, sem credencial,
     sem IP privado, preview antes de importar. */
  function packUrlError(raw) {
    const u = String(raw || '').trim();
    if (!u) return 'URL vazia';
    if (/^(javascript|data|file):/i.test(u))
      return 'protocolo bloqueado';
    let url;
    try { url = new URL(u); } catch (e) { return 'URL inválida'; }
    if (url.protocol !== 'https:') return 'só HTTPS';
    if (url.username || url.password)
      return 'URL com credencial bloqueada';
    const h = url.hostname.toLowerCase();
    if (!h || h === 'localhost' || h.endsWith('.local')
        || h.endsWith('.lan') || h.includes(':')) return 'host privado/bloqueado';
    const p = h.split('.');
    if (p.length === 4 && p.every(x => /^\d+$/.test(x))) {
      const a = Number(p[0]), b = Number(p[1]);
      if (a === 10 || a === 127 || a === 0
          || (a === 192 && b === 168)
          || (a === 172 && b >= 16 && b <= 31)
          || (a === 169 && b === 254)) return 'host privado/bloqueado';
    }
    return '';
  }
  function validateAddonPack(pack) {
    const errors = [];
    const items = pack && Array.isArray(pack.items) ? pack.items : null;
    if (!items || !items.length)
      return { ok: false, errors: ['pacote sem itens'], preview: '' };
    if (items.length > 200) errors.push('pacote com itens demais (máx. 200)');
    const lines = [String(pack.title || 'Meu pacote')];
    items.forEach((it, i) => {
      const title = String((it && it.title) || '').trim();
      if (!title) errors.push('item ' + (i + 1) + ': falta title');
      const vids = it && Array.isArray(it.video) ? it.video : [];
      if (!vids.length) errors.push('item ' + (i + 1) + ': falta video');
      vids.forEach(v => {
        const e = packUrlError(v && typeof v === 'object' ? v.url : v);
        if (e) errors.push('item ' + (i + 1) + ' video: ' + e);
      });
      (it && Array.isArray(it.subtitles) ? it.subtitles : [])
        .forEach(v => {
          const e = packUrlError(v && typeof v === 'object' ? v.url : v);
          if (e) errors.push('item ' + (i + 1) + ' legenda: ' + e);
        });
      if (lines.length < 6 && title)
        lines.push('• ' + title + (it.year ? ' (' + it.year + ')' : ''));
    });
    return { ok: !errors.length, errors, preview: lines.join('\n') };
  }
  const SUB_MAX_BYTES = 5 * 1024 * 1024;
  const subtitleState = key => String(key || '').trim()
    ? 'Chave do OpenSubtitles configurada neste aparelho.'
    : 'Sem chave do OpenSubtitles: legenda PT-BR indisponível. Cole sua chave em Ajustes > Biblioteca e fontes.';
  function subtitleBytesOk(bytes) {
    if (!bytes || !bytes.length || bytes.length > SUB_MAX_BYTES)
      return false;
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return true;
    } catch (e) { return false; }
  }
  /* ---------- Real-Debrid: pendente e link vencido ----------
     Fonte so com infoHash que o RD ainda esta baixando nao
     some da lista: entra pendente (sem url, rdPending) e o
     clique resolve de novo. Link ja resolvido via RD vence
     rapido (o cache de fontes guarda 20 min): depois de
     RD_FRESH_MS o clique resolve fresco em vez de tocar a
     URL velha. Fonte direta com infoHash mas sem marcador
     RD nao e sequestrada: so pendente ou rdResolvedAt
     vencido pedem resolucao nova. */
  const RD_FRESH_MS = 120000;
  function rdPendingSource(s) {
    return !!(s && !s.url && s.rdPending
      && validInfoHash(s.infoHash));
  }
  /* Entra na lista (detalhe, Personalizado, dropdown):
     tem URL ou e pendente do RD resolvivel no clique. */
  function sourceListed(s) {
    return !!(s && (s.url || rdPendingSource(s)));
  }
  function rdNeedsResolve(s, nowMs) {
    if (!s || !validInfoHash(s.infoHash)) return false;
    if (rdPendingSource(s)) return true;
    const at = Number(s.rdResolvedAt) || 0;
    if (!(at > 0)) return false;
    const now = Number(nowMs) || Date.now();
    return now - at > RD_FRESH_MS;
  }
  /* Rotulo/origem com cara de RD (Torrentio/RD, RD+,
     Real-Debrid): com infoHash, o link veio do RD na hora
     da busca e merece rdResolvedAt pra vencer no clique. */
  function rdOriginLike(s) {
    if (!s) return false;
    const text = String(s.origin || '') + ' '
      + String(s.name || '') + ' ' + String(s.label || '');
    return /(?:^|[\s\[\(])rd\+|real[-\s]?debrid|torrentio\/rd/i
      .test(text);
  }
  /* Chave de dedupe das fontes: mesma URL com headers
     diferentes e fonte diferente; pendente do RD nao tem
     URL, entao a identidade e infoHash+arquivo -- duas
     pendentes distintas nunca colapsam numa so. */
  function sourceDedupKey(s) {
    if (s && s.url)
      return s.url + '|' + JSON.stringify(s.headers || {});
    if (rdPendingSource(s))
      return 'rd:' + String(s.infoHash).trim().toLowerCase()
        + '|' + (Number.isInteger(s.fileIdx) ? s.fileIdx : -1);
    return 'sem-url:' + String((s && s.origin) || '')
      + '|' + String((s && s.label) || '');
  }
  /* MKV convertido no main demora pra virar playlist (a
     conversao segura a resposta do manifesto): timeout de
     manifesto/nivel bem maior que o normal, com retries, e
     fragmento com folga. Outra fonte usa o perfil como veio
     (internet fraca continua valendo por baixo). */
  function hlsConfigForKind(kind, base) {
    const cfg = Object.assign({}, base || {});
    if (kind !== 'mkv') return cfg;
    const atLeast = (v, min) => Math.max(Number(v) || 0, min);
    cfg.manifestLoadingTimeOut =
      atLeast(cfg.manifestLoadingTimeOut, 90000);
    cfg.levelLoadingTimeOut =
      atLeast(cfg.levelLoadingTimeOut, 90000);
    cfg.fragLoadingTimeOut =
      atLeast(cfg.fragLoadingTimeOut, 60000);
    cfg.manifestLoadingMaxRetry =
      atLeast(cfg.manifestLoadingMaxRetry, 3);
    cfg.levelLoadingMaxRetry =
      atLeast(cfg.levelLoadingMaxRetry, 4);
    cfg.fragLoadingMaxRetry =
      atLeast(cfg.fragLoadingMaxRetry, 6);
    cfg.manifestLoadingRetryDelay =
      atLeast(cfg.manifestLoadingRetryDelay, 2000);
    cfg.levelLoadingRetryDelay =
      atLeast(cfg.levelLoadingRetryDelay, 2000);
    return cfg;
  }
  /* Stall do comeco: MKV convertendo nao e fonte morta.
     O limite passa do timeout do manifesto (90s) pra quem
     decidir ser o erro do hls.js, nao o watchdog no meio
     da conversao. */
  function stallStartMsFor(kind, baseMs) {
    const base = Number(baseMs) || 12000;
    return kind === 'mkv' ? Math.max(base, 95000) : base;
  }
  function movieSourceRows(type, sources) {
    if (type !== 'movie') return [];
    return (Array.isArray(sources) ? sources : [])
      .map((s, index) => ({ s, index }))
      .filter(({ s }) => sourceListed(s)
        && !spanishOnlySource(s))
      .map(({ s, index }) => ({
        index,
        origin: sanitizeText(s.origin || 'Fonte', 60)
          || 'Fonte',
        quality: sourceQuality((s.label || '') + ' '
          + (s.origin || '')),
        lang: s.dubbed ? (s.dubProbable
          ? 'Português (provável)' : 'Dublado PT-BR')
          : (s.legal ? 'Áudio original · acervo livre'
            : (s.origin === 'Archive.org'
              ? 'Áudio original · Archive.org'
              : (s.subbed ? 'Legendado' : 'Áudio original'))),
        label: sanitizeText(s.label || '', 90),
        pending: rdPendingSource(s),
      }));
  }

  /* ---------- Personalizado por qualidade (PC) ----------
     Grupos fechados: 4K, 1080p, 720p, 480p (inclui 360p/SD,
     que sao "480p ou menos") e Outras/nao informada. Dublado
     PT-BR e Legendado nunca se misturam; espanhol sai fora
     (sourceLang/spanishOnlySource ja barram, aqui de novo).
     Failover do Personalizado fica DENTRO do grupo lingua+
     qualidade escolhido: nunca cai pra outra qualidade nem
     pra outra lingua sozinho. */
  const QUALITY_BUCKETS = ['4K', '1080p', '720p', '480p',
    'other'];
  const QUALITY_LABELS = { '4K': '4K', '1080p': '1080p',
    '720p': '720p', '480p': '480p',
    other: 'Outras / não informada' };
  function qualityBucket(label, origin) {
    const text = label && typeof label === 'object'
      ? ((label.label || '') + ' ' + (label.origin || ''))
      : (String(label || '') + ' ' + String(origin || ''));
    const s = ' ' + normWord(text)
      .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ') + ' ';
    if (/\b(2160p?|4k|uhd|3840)\b/.test(s)) return '4K';
    if (/\b(1080p?|fhd|1920)\b/.test(s)
        || /\bfull hd\b/.test(s)) return '1080p';
    if (/\b(720p?|1280)\b/.test(s)) return '720p';
    if (/\b(480p?|360p?|240p?|sd)\b/.test(s))
      return '480p';
    return 'other';
  }
  const sourceLangBucket = s =>
    (s && s.dubbed) ? 'dubbed' : 'subbed';
  /* Agrupa pra tela do Personalizado: duas secoes (dublado
     primeiro), cada uma com os grupos de qualidade na ordem
     fixa e so os que tem fonte. index = posicao na lista
     completa, pra clicar e montar o failover do grupo. */
  function groupCustomSources(sources) {
    const list = Array.isArray(sources) ? sources : [];
    const sections = [
      { lang: 'dubbed', label: 'Dublado / português', total: 0,
        qualities: [] },
      { lang: 'subbed', label: 'Legendado', total: 0,
        qualities: [] },
    ];
    const byKey = {};
    list.forEach((source, index) => {
      if (!sourceListed(source)
          || spanishOnlySource(source)) return;
      const lang = sourceLangBucket(source);
      const quality = qualityBucket(source);
      const key = lang + '|' + quality;
      if (!byKey[key]) {
        byKey[key] = { quality,
          label: QUALITY_LABELS[quality], count: 0,
          sources: [] };
        sections[lang === 'dubbed' ? 0 : 1]
          .qualities.push(byKey[key]);
      }
      byKey[key].sources.push({ source, index });
      byKey[key].count = byKey[key].sources.length;
      sections[lang === 'dubbed' ? 0 : 1].total++;
    });
    sections.forEach(sec => sec.qualities.sort((a, b) =>
      QUALITY_BUCKETS.indexOf(a.quality)
      - QUALITY_BUCKETS.indexOf(b.quality)));
    return sections;
  }
  /* Failover do grupo: so mesma lingua+qualidade, clicada
     primeiro (first = index na lista completa ou a fonte). */
  function customGroupSources(sources, lang, quality, first) {
    const list = Array.isArray(sources) ? sources : [];
    const picked = typeof first === 'number'
      ? list[first] : first;
    const group = list.filter(s => sourceListed(s)
      && !spanishOnlySource(s)
      && sourceLangBucket(s) === lang
      && qualityBucket(s) === quality);
    if (!picked || !group.includes(picked)) return group;
    return [picked].concat(group.filter(s => s !== picked));
  }
  /* ---------- ultima fonte que tocou (sincronizada) ----------
     Descritor SEM url e SEM headers (cine_last_source_v2):
     o link expira/pode carregar credencial e fica no
     aparelho; viaja a identidade da fonte (origem do addon
     + nome/titulo do rotulo + infoHash) pra o outro
     aparelho reconhecer a mesma fonte na lista fresca dele
     e tentar ela primeiro. Mesma regra do Android
     (CineSourceCore). Campo com cara de URL/credencial sai. */
  function scrubSourceField(v, cap) {
    const x = String(v == null ? '' : v)
      .replace(/\s+/g, ' ').trim();
    const low = x.toLowerCase();
    if (low.includes('http://') || low.includes('https://')
        || low.includes('stremio://') || low.includes('magnet:')
        || low.includes('token=') || low.includes('api_key')
        || low.includes('password') || low.includes('bearer '))
      return '';
    const c = Math.max(10, Number(cap) || 160);
    return x.length > c ? x.slice(0, c).trim() : x;
  }
  const normOrigin = origin => {
    let x = normWord(origin).replace(/[^a-z0-9]+/g, ' ')
      .replace(/ +/g, ' ').trim();
    if (x.endsWith(' rd')) x = x.slice(0, -3).trim();
    return x;
  };
  function bareSourceName(origin, name) {
    let n = String(name == null ? '' : name).trim();
    const o = String(origin == null ? '' : origin).trim();
    if (o && n.toLowerCase().startsWith(o.toLowerCase()))
      n = n.slice(o.length).replace(/^\s*[·\-:]\s*/, '');
    return n.replace(/\s*·\s*português \(provável\)\s*$/i, '')
      .replace(/\s*·\s*portugues \(provavel\)\s*$/i, '')
      .trim();
  }
  const normSourceText = v => normWord(v)
    .replace(/[^a-z0-9]+/g, ' ').replace(/ +/g, ' ').trim();
  const validInfoHash = h =>
    /^(?:[0-9a-f]{40}|[a-z2-7]{32})$/i.test(String(h || '').trim());
  /* 3=mesmo infoHash, 2=origem+nome+titulo, 1=origem+nome,
     0=so mesma origem (addon), -1=outra origem. */
  function sourceMatchRank(saved, cand) {
    if (!saved || !cand) return -1;
    const sh = String(saved.infoHash || '').trim().toLowerCase();
    const ch = String(cand.infoHash || '').trim().toLowerCase();
    if (validInfoHash(sh) && sh === ch) return 3;
    const so = normOrigin(saved.origin);
    if (!so || so !== normOrigin(cand.origin)) return -1;
    const sn = normSourceText(
      bareSourceName(saved.origin, saved.name));
    const cn = normSourceText(
      bareSourceName(cand.origin, cand.name));
    if (!sn || sn !== cn) return 0;
    const st = normSourceText(saved.title);
    const ct = normSourceText(cand.title);
    return st && st === ct ? 2 : 1;
  }
  /* Entrada do descritor (episodio exato ou, com season=-1,
     a origem do titulo inteiro pro proximo episodio). */
  function lastSourceEntry(input) {
    if (!input || !input.id || !input.profile) return null;
    const origin = scrubSourceField(input.origin, 80);
    if (!origin) return null;
    const titleScope = Number(input.season) < 0;
    return {
      profile: String(input.profile),
      id: String(input.id).slice(0, 120),
      type: input.type === 'series' ? 'series' : 'movie',
      season: titleScope ? -1 : Math.max(0, num(input.season)),
      episode: titleScope ? -1 : Math.max(0, num(input.episode)),
      mode: input.mode === 'leg' ? 'leg' : 'dub',
      origin,
      name: titleScope ? ''
        : scrubSourceField(input.name, 160),
      title: titleScope ? ''
        : scrubSourceField(input.title, 240),
      infoHash: !titleScope && validInfoHash(input.infoHash)
        ? String(input.infoHash).trim().toLowerCase() : '',
      fileIdx: !titleScope && Number.isInteger(input.fileIdx)
        ? input.fileIdx : -1,
      quality: ['4K', '1080p', '720p', '480p'].includes(
        input.quality) ? input.quality : 'other',
      updatedAt: Math.max(0, num(input.updatedAt)) || Date.now(),
    };
  }
  const lastSourceKey = e => [e.profile, e.id, e.season,
    e.episode, e.mode].join('|');
  /* Grava episodio + titulo, teto por perfil e no total,
     sem mexer nas entradas dos outros perfis. Devolve a
     lista nova (quem chama compara e so grava se mudou). */
  function upsertLastSource(list, entries) {
    const byKey = new Map();
    (Array.isArray(list) ? list : []).forEach(raw => {
      const e = lastSourceEntry(raw);
      if (e) byKey.set(lastSourceKey(e), e);
    });
    (Array.isArray(entries) ? entries : [entries])
      .forEach(raw => {
        const e = lastSourceEntry(raw);
        if (e) byKey.set(lastSourceKey(e), e);
      });
    const all = [...byKey.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const perProfile = {};
    return all.filter(e => {
      perProfile[e.profile] = (perProfile[e.profile] || 0) + 1;
      return perProfile[e.profile] <= 80;
    }).slice(0, 240);
  }
  /* Poe a ultima fonte na frente: episodio exato primeiro
     (rank maior, qualidade salva desempata), senao a
     primeira da mesma origem do titulo (qualidade salva
     primeiro dentro da origem). Lista/modo ja filtrados
     por quem chama; devolve copia, sem mutar a original. */
  function preferLastSource(sources, entries, want) {
    const list = (Array.isArray(sources) ? sources : []).slice();
    if (list.length < 2 || !want) return list;
    const mine = (Array.isArray(entries) ? entries : [])
      .map(lastSourceEntry).filter(e => e
        && e.profile === String(want.profile)
        && e.id === String(want.id)
        && e.mode === (want.mode === 'leg' ? 'leg' : 'dub'));
    const exact = mine.find(e => e.season === num(want.season)
      && e.episode === num(want.episode));
    const titleEntry = mine.find(e => e.season < 0);
    const pickFrom = (entry, minRank) => {
      if (!entry) return -1;
      let best = -1, bestScore = -1;
      list.forEach((s, i) => {
        const rank = sourceMatchRank(entry, s);
        if (rank < minRank) return;
        const score = rank * 10
          + (entry.quality !== 'other'
            && qualityBucket(s) === entry.quality ? 1 : 0);
        if (score > bestScore) { bestScore = score; best = i; }
      });
      return best;
    };
    let at = pickFrom(exact, 1);
    if (at < 0) at = pickFrom(titleEntry, 0);
    if (at <= 0) return list;
    const [hit] = list.splice(at, 1);
    return [hit].concat(list);
  }
  function customFailMessage(lang, quality) {
    const q = QUALITY_LABELS[quality] || 'escolhida';
    const l = lang === 'dubbed'
      ? 'dubladas PT-BR' : 'legendadas';
    return 'As fontes ' + l + ' em ' + q
      + ' não funcionaram. Testa outra qualidade '
      + 'na lista — não troquei sozinho pra não mudar '
      + 'a qualidade nem o idioma que você escolheu.';
  }
  /* Probe provou fonte morta (403/HTML/timeout): proxima
     tentativa e outro mirror da MESMA origem, qualidade
     e idioma, mesmo que o clique explicito tenha sido
     num mirror do meio/fim da lista (busca pra frente e
     depois volta pro comeco). Fonte ja tentada/morta/
     DASH/DRM/RD-baixando nao repete. Sem mirror, segue
     pra frente como o failover normal; voltar pra uma
     fonte qualquer anterior so quando allowWrapAny (ja
     houve salto pra mirror pulando fonte nao tentada, e
     ela nao pode ficar esquecida no fim da lista).
     -1 = nada utilizavel, quem chama mostra o aviso. */
  function deadProbeNextIndex(sources, at, opts) {
    const list = Array.isArray(sources) ? sources : [];
    const cur = list[at];
    if (!cur) return -1;
    const usable = s => !!(s && s !== cur
      && sourceListed(s) && !spanishOnlySource(s)
      && !s.probeDead && !s.sourceTried
      && !['dead', 'dash', 'drm', 'rd-downloading', 'mkv']
        .includes(s.failReason || ''));
    const origin = normOrigin(cur.origin);
    const mirror = s => usable(s) && !!origin
      && normOrigin(s.origin) === origin
      && qualityBucket(s) === qualityBucket(cur)
      && sourceLangBucket(s) === sourceLangBucket(cur);
    const fwd = [], back = [];
    list.forEach((s, i) => {
      if (i > at) fwd.push(i);
      else if (i < at) back.push(i);
    });
    const pick = (idxs, test) => {
      const hit = idxs.find(i => test(list[i]));
      return hit === undefined ? -1 : hit;
    };
    let next = pick(fwd, mirror);
    if (next < 0) next = pick(back, mirror);
    if (next < 0) next = pick(fwd, usable);
    if (next < 0 && opts && opts.allowWrapAny)
      next = pick(back, usable);
    return next;
  }

  /* ---------- patch notes / aviso de atualizacao ----------
     Notas so na primeira abertura DEPOIS de atualizar pra
     versao das notas: instalada == notas e vista != notas.
     Nota de versao futura (ainda nao instalada) nao mostra;
     versao ja vista nao repete. */
  const cleanVersion = v => String(v || '').trim()
    .replace(/^v/i, '');
  function shouldShowPatchNotes(installed, seen,
      notesVersion) {
    const inst = cleanVersion(installed);
    const notes = cleanVersion(notesVersion);
    if (!inst || !notes) return false;
    return inst === notes
      && cleanVersion(seen) !== notes;
  }
  /* Aviso de atualizacao curto: no maximo 3 itens, cada um
     enxuto. Aceita itens {title} ou texto solto/linhas. */
  function shortUpdateSummary(items, maxItems) {
    const cap = Math.min(3,
      Math.max(0, Number(maxItems) || 3));
    const raw = Array.isArray(items) ? items
      : String(items || '').split(/\r?\n/);
    return raw.map(it => {
      const text = it && typeof it === 'object'
        ? String(it.title || it.text || '')
        : String(it || '');
      return sanitizeText(
        text.replace(/^[-•*\s]+/, ''), 64);
    }).filter(Boolean).slice(0, cap);
  }

  /* ---------- tolerancia de seek (player de filme) ---------- */
  /* Buffering/reconexao logo depois de um seek nao troca de
     fonte na hora: dentro da tolerancia tenta recuperar na
     mesma fonte (ate SEEK_MAX_RECOVERIES vezes); so depois
     da tolerancia, ou com as recuperacoes esgotadas, cai pra
     proxima fonte preservando a posicao do seek. Fora de
     seek o comportamento antigo fica: erro troca de fonte. */
  const SEEK_TOLERANCE_MS = 15000;
  const SEEK_MAX_RECOVERIES = 2;
  function seekErrorDecision(opts) {
    const o = opts || {};
    const ms = Number(o.msSinceSeek);
    /* Internet fraca pode alargar a tolerancia/recuperacoes
       sem mudar a regra: fora dela continua failover. */
    const tol = Number(o.toleranceMs) > 0
      ? Number(o.toleranceMs) : SEEK_TOLERANCE_MS;
    const maxRec = Number(o.maxRecoveries) > 0
      ? Number(o.maxRecoveries) : SEEK_MAX_RECOVERIES;
    if (!o.seekActive || !Number.isFinite(ms) || ms > tol)
      return { action: 'failover', reason: 'outside-seek' };
    if ((Number(o.recoveries) || 0) >= maxRec)
      return { action: 'failover',
        reason: 'recoveries-exhausted' };
    return { action: 'recover', reason: 'seek-tolerance' };
  }
  /* Stall sem erro (waiting eterno pos-seek): espera a
     tolerancia inteira; pausado/concluido/voltou a andar
     limpa a guarda sem trocar de fonte. */
  function seekStallDecision(opts) {
    const o = opts || {};
    if (o.paused || o.ended || o.advanced)
      return { action: 'clear', reason: 'settled' };
    if (!o.seekActive)
      return { action: 'watchdog', reason: 'outside-seek' };
    const ms = Number(o.msSinceSeek);
    const tol = Number(o.toleranceMs) > 0
      ? Number(o.toleranceMs) : SEEK_TOLERANCE_MS;
    if (Number.isFinite(ms) && ms < tol)
      return { action: 'wait', reason: 'seek-tolerance' };
    return { action: 'failover', reason: 'tolerance-expired' };
  }

  /* ---------- recuperacao da fonte que ja tocou ----------
     Fonte que ja avancou de verdade nesta tentativa nao
     cai pra outra no primeiro erro fatal/stall: recupera
     a MESMA fonte na mesma posicao, com backoff, ate
     PLAYBACK_MAX_RECOVERIES vezes (a ultima e recarregar
     a fonte inteira -- MKV religa na sessao ffmpeg viva
     ou recomeca a conversao morta no main). So com as
     recuperacoes esgotadas procura outra fonte. Antes de
     tocar (espelho morto, probe, manifesto) nada muda:
     failover rapido como sempre. Avancar de verdade depois
     de uma recuperacao devolve o orcamento: filme longo
     com quedas transitorias espacadas nao acumula ate
     trocar de fonte sozinho. */
  const PLAYED_MIN_ADVANCE_SEC = 3;
  const PLAYBACK_MAX_RECOVERIES = 3;
  const PLAYBACK_RECOVERY_RESET_SEC = 15;
  function playbackRecoveryDecision(opts) {
    const o = opts || {};
    if (!o.hasPlayed)
      return { action: 'failover', reason: 'not-played' };
    if (o.recovering)
      return { action: 'wait', reason: 'recovery-pending' };
    const maxRec = Number(o.maxRecoveries) > 0
      ? Number(o.maxRecoveries) : PLAYBACK_MAX_RECOVERIES;
    let rec = Math.max(0, Number(o.recoveries) || 0);
    if (rec > 0
        && (Number(o.advancedSinceRecoverySec) || 0)
          >= PLAYBACK_RECOVERY_RESET_SEC)
      rec = 0;
    if (rec >= maxRec)
      return { action: 'failover',
        reason: 'recoveries-exhausted', recoveries: rec };
    const attempt = rec + 1;
    return { action: 'recover', reason: 'played-source',
      attempt, recoveries: attempt,
      delayMs: [800, 2000, 4000][Math.min(attempt - 1, 2)],
      reload: attempt >= maxRec,
      /* Janela pos-recuperacao passa do timeout de
         fragmento (20s no perfil normal, com retry interno
         do hls.js) e da espera da playlist convertida no
         main (45s): watchdog nao queima a proxima
         tentativa enquanto a atual ainda pode voltar. */
      graceMs: o.kind === 'mkv' ? 45000 : 15000 };
  }
  /* Limite do watchdog de stall: antes de tocar vale o
     limite de comeco (MKV convertendo passa do timeout do
     manifesto) MESMO com retomada em posicao alta -- antes
     currentTime>=1 caia no limite do meio (10s) e matava
     conversao/retomada que ainda nao tinha tocado. Depois
     que tocou, stall transitorio ganha tolerancia maior
     (fragmento lento, cabeca da conversao ffmpeg) antes
     de qualquer recuperacao/troca. */
  function stallLimitMs(opts) {
    const o = opts || {};
    const start = Number(o.stallStartMs) || 12000;
    const mid = Number(o.stallMidMs) || 10000;
    if (!o.hasPlayed) return stallStartMsFor(o.kind, start);
    if (o.kind === 'mkv') return Math.max(30000, mid + 12000);
    return Math.max(18000, mid + 8000);
  }

  /* ---------- retomada de filme/serie (Continuar) ----------
     Um limiar so pra salvar e pra retomar: progresso acima
     de RESUME_MIN_SEC cria card e volta na posicao; abaixo
     disso so vale posicao exata pedida (seek/Cast/troca de
     fonte), nunca um resto velho. Antes salvava so acima
     de 60s e retomava acima de 30s: sair aos 45s perdia a
     posicao, e a retomada que falhava e tocava do comeco
     sobrescrevia o progresso guardado ao passar de 60s. */
  const RESUME_MIN_SEC = 30;
  function resumeTargetSec(resume, exact) {
    const r = Number(resume) || 0;
    return r > RESUME_MIN_SEC || (exact && r > 0) ? r : 0;
  }
  /* Retomada pendente numa fonte que acabou de abrir:
     'seek' = elemento esta longe atras do alvo (startPosition
     do HLS ignorado, HLS nativo/arquivo sem seek aplicado),
     manda buscar; 'done' = ja esta no alvo ou alem dele;
     'wait' = duracao ainda desconhecida; 'giveup' = fonte
     curta demais pra posicao (outro corte/trailer) ou alvo
     colado no fim (creditos), nao busca. */
  function pendingResumeDecision(opts) {
    const o = opts || {};
    const target = Number(o.target) || 0;
    const cur = Number(o.currentTime) || 0;
    const dur = Number(o.duration);
    if (!(target > 0))
      return { action: 'done', reason: 'no-target' };
    if (cur >= target - 10)
      return { action: 'done', reason: 'landed' };
    if (dur === Infinity)
      return { action: 'seek', reason: 'open-duration' };
    if (!Number.isFinite(dur) || dur <= 0)
      return { action: 'wait', reason: 'no-duration' };
    if (dur <= target + 60)
      return { action: 'giveup', reason: 'short-source' };
    return { action: 'seek', reason: 'behind-target' };
  }
  /* Salvar progresso nao pode destruir a posicao guardada:
     com retomada/seek pendente e o elemento ainda longe
     atras do alvo (fonte recomecou do zero), nao salva --
     o card continua apontando pra onde a pessoa estava.
     Pendencia vencida (a pessoa ficou assistindo do comeco
     mesmo) libera o salvamento normal. Duracao infinita/
     desconhecida nunca salva (virava dur=null no JSON). */
  function progressSaveAllowed(opts) {
    const o = opts || {};
    const cur = Number(o.currentTime);
    const dur = Number(o.duration);
    if (!Number.isFinite(cur) || cur < 5) return false;
    if (!Number.isFinite(dur) || dur <= 0) return false;
    const pending = Number(o.pendingTarget) || 0;
    if (pending > 0 && !o.pendingExpired
        && cur < pending - 30) return false;
    return true;
  }
  /* Posicao que uma troca de fonte (manual, failover, retry
     pelo proxy, grupo personalizado) tem que preservar:
     alvo pendente ainda nao alcancado manda mais que o
     relogio do elemento; senao vale onde esta tocando,
     exato mesmo abaixo do limiar; sem nada tocando, fica a
     retomada que ja estava guardada. */
  function capturedResume(opts) {
    const o = opts || {};
    const cur = Number(o.currentTime) || 0;
    const pending = Number(o.pendingTarget) || 0;
    if (pending > 0 && cur < pending - 30)
      return { resume: pending, exact: true };
    if (cur > 0) return { resume: cur, exact: true };
    return { resume: Number(o.resume) || 0,
      exact: !!o.exact };
  }
  /* Proxy de midia: servidor que ignora Range responde 200
     com o arquivo inteiro e o Chromium volta pro comeco no
     seek/retomada. Com o plano daqui o main fatia o corpo e
     responde 206 de verdade. So range simples; multiplo ou
     ilegivel devolve null (passa como veio). total=0 quando
     o tamanho e desconhecido (so da pra pular/truncar). */
  function rangeSlicePlan(rangeHeader, status, contentLength) {
    if (Number(status) !== 200) return null;
    const m = /^bytes=(\d*)-(\d*)$/
      .exec(String(rangeHeader || '').trim());
    if (!m || (m[1] === '' && m[2] === '')) return null;
    const total = Number(contentLength) > 0
      ? Math.floor(Number(contentLength)) : 0;
    let start, end;
    if (m[1] === '') {
      const suffix = Number(m[2]);
      if (!total || !(suffix > 0)) return null;
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(m[1]);
      /* Aberto sem tamanho conhecido nao tem ultimo byte
         pra declarar no Content-Range: nao fatia. */
      if (m[2] === '' && !total) return null;
      end = m[2] === '' ? total - 1 : Number(m[2]);
      if (total) {
        if (start >= total)
          return { action: 'unsatisfiable', total };
        end = Math.min(end, total - 1);
      }
      if (end >= 0 && end < start) return null;
    }
    return { action: 'slice', start, end, total,
      length: end >= start ? end - start + 1 : 0 };
  }

  /* ---------- Bloco 2: home personalizavel ---------- */
  /* Layout guardado por perfil neste PC (pc_home_layout_<id>,
     dentro do namespace da conta/convidado): ordem das
     secoes/fileiras, ocultas e atalhos fixados. A lista de
     secoes disponiveis muda adulto/infantil; resolver nunca
     inventa secao, descarta id desconhecido da tela atual e
     anexa secao nova visivel no fim. Editar num modo nao
     apaga o que o outro modo guardou (mergeHomeLayout). */
  const HOME_SHORTCUT_IDS = ['music', 'tv', 'library',
    'downloads', 'history', 'search', 'settings',
    'cat:4k', 'cat:dorama', 'cat:anime', 'cat:terror',
    'cat:comedia', 'cat:acao', 'cat:romance',
    'cat:animacao', 'cat:drama'];
  /* Sem Musica/Biblioteca: la nao ha classificacao por
     faixa, entao nao e atalho seguro pro infantil. */
  const HOME_SHORTCUTS_KIDS = ['tv', 'history', 'search',
    'cat:4k', 'cat:comedia', 'cat:animacao'];
  const HOME_DEFAULT_PINNED = ['music', 'tv', 'history',
    'search'];
  const cleanIds = (list, allowed) => {
    const seen = new Set(), out = [];
    (Array.isArray(list) ? list : []).forEach(x => {
      const id = String(x || '');
      if (!id || seen.has(id)) return;
      if (allowed && !allowed.has(id)) return;
      seen.add(id); out.push(id);
    });
    return out;
  };
  function resolveHomeLayout(stored, availableIds, opts) {
    const o = opts || {};
    const available = cleanIds(availableIds);
    const availSet = new Set(available);
    const raw = stored && typeof stored === 'object'
      ? stored : null;
    const order = cleanIds(raw && raw.order, availSet);
    available.forEach(id => {
      if (!order.includes(id)) order.push(id);
    });
    const hidden = cleanIds(raw && raw.hidden, availSet);
    const shortcutAllowed = new Set(o.kids
      ? HOME_SHORTCUTS_KIDS : HOME_SHORTCUT_IDS);
    const pinned = raw && Array.isArray(raw.pinned)
      ? cleanIds(raw.pinned, shortcutAllowed)
      : HOME_DEFAULT_PINNED.filter(id =>
          shortcutAllowed.has(id));
    return { order, hidden, pinned,
      visible: order.filter(id => !hidden.includes(id)) };
  }
  function moveHomeItem(list, id, dir) {
    const out = cleanIds(list);
    const i = out.indexOf(String(id || ''));
    const j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= out.length) return out;
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  }
  function toggleHomeHidden(hidden, id) {
    const out = cleanIds(hidden);
    const key = String(id || '');
    return out.includes(key)
      ? out.filter(x => x !== key) : out.concat(key);
  }
  function toggleHomePinned(pinned, id, kids) {
    const allowed = new Set(kids ? HOME_SHORTCUTS_KIDS
      : HOME_SHORTCUT_IDS);
    const out = cleanIds(pinned, allowed);
    const key = String(id || '');
    if (!allowed.has(key)) return out;
    return out.includes(key)
      ? out.filter(x => x !== key) : out.concat(key);
  }
  /* Salva a edicao da tela atual preservando ids que ela
     nao mostra (ex.: fileiras de adulto editando no
     infantil): eles vao pro fim da ordem e o estado
     oculto deles fica como estava. */
  function mergeHomeLayout(stored, edited, availableIds) {
    const availSet = new Set(cleanIds(availableIds));
    const raw = stored && typeof stored === 'object'
      ? stored : {};
    const order = cleanIds(edited && edited.order, availSet)
      .concat(cleanIds(raw.order)
        .filter(id => !availSet.has(id)));
    const hidden = cleanIds(edited && edited.hidden,
        availSet)
      .concat(cleanIds(raw.hidden)
        .filter(id => !availSet.has(id)));
    return { v: 1, order, hidden,
      pinned: cleanIds(edited && edited.pinned,
        new Set(HOME_SHORTCUT_IDS)) };
  }

  /* ---------- Bloco 2: historico unificado ---------- */
  /* Junta o que ja existe sem criar formato novo de sync:
     jam_continue (filme/serie, com perfil), history
     (musica, carimbada com perfil no PC daqui pra frente;
     legada sem perfil so vale no primeiro perfil, igual
     ao Continuar) e TV ao vivo guardada so neste PC por
     perfil, sem URL de canal. Infantil: video pela regra
     kidsAllowed, TV so Infantil/Familia e musica fora
     (sem classificacao conhecida por faixa, nao entra). */
  const HISTORY_KINDS = ['movie', 'series', 'music', 'tv'];
  const normText = s => normWord(s)
    .replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
  function historyOwnerOk(entry, profileId, firstProfileId) {
    const owner = entry && entry.profile
      ? String(entry.profile) : '';
    if (owner) return owner === String(profileId || '');
    return String(profileId || '')
      === String(firstProfileId || '');
  }
  function unifiedHistory(sources, opts) {
    const src = sources || {}, o = opts || {};
    const profile = o.profile || null;
    const kids = !!(profile && profile.kids);
    const cap = kidsMaxAge(profile);
    const out = [];
    (Array.isArray(src.video) ? src.video : [])
      .forEach((e, i) => {
        if (!e || !e.id || !e.title) return;
        if (!historyOwnerOk(e, o.profileId,
            o.firstProfileId)) return;
        const kind = e.type === 'series' ? 'series' : 'movie';
        const genres = Array.isArray(e.genres) ? e.genres
          : String(e.extra || '').split(',')
            .map(x => x.trim()).filter(Boolean);
        if (kids && !kidsAllowed(
            Object.assign({}, e, { genres }), cap)) return;
        out.push({ kind, key: kind + '|' + e.id,
          title: String(e.title),
          subtitle: kind === 'series'
            ? 'Série' + (num(e.season) && num(e.episode)
                ? ' · T' + num(e.season)
                  + ' E' + num(e.episode) : '')
            : 'Filme',
          image: e.image || e.poster || '',
          at: num(e.updatedAt), seq: i, ref: e });
      });
    (Array.isArray(src.music) ? src.music : [])
      .forEach((e, i) => {
        if (!e || !e.id || !e.title) return;
        if (kids) return;
        if (!historyOwnerOk(e, o.profileId,
            o.firstProfileId)) return;
        out.push({ kind: 'music', key: 'music|' + e.id,
          title: String(e.title),
          subtitle: 'Música'
            + (e.artist ? ' · ' + e.artist : ''),
          image: e.image || e.cover || '',
          at: num(e.at), seq: i, ref: e });
      });
    (Array.isArray(src.tv) ? src.tv : []).forEach((e, i) => {
      if (!e || !e.name) return;
      if (e.profile
          && String(e.profile) !== String(o.profileId || ''))
        return;
      const group = String(e.group || '');
      if (kids && !['infantil', 'familia']
          .includes(normWord(group))) return;
      out.push({ kind: 'tv',
        key: 'tv|' + normText(e.name) + '|'
          + normText(e.source || ''),
        title: String(e.name),
        subtitle: 'TV ao vivo'
          + (group ? ' · ' + group : ''),
        image: e.logo || '', at: num(e.at), seq: i, ref: e });
    });
    const seen = new Set();
    const deduped = out.filter(e => {
      if (seen.has(e.key)) return false;
      seen.add(e.key); return true;
    });
    deduped.sort((a, b) => b.at - a.at || a.seq - b.seq);
    const filter = HISTORY_KINDS.includes(o.filter)
      ? o.filter : 'all';
    const q = normText(o.query || '');
    return deduped.filter(e =>
      (filter === 'all' || e.kind === filter)
      && (!q || normText(e.title + ' ' + e.subtitle)
          .includes(q)));
  }
  /* Registro de TV: nome/grupo/fonte/logo e hora, nunca a
     URL do canal (pode ser assinada). Um por canal+fonte. */
  function recordTvHistory(list, channel, nowMs) {
    if (!channel || !channel.name) return cleanIds([]);
    const key = normText(channel.name) + '|'
      + normText(channel.source || '');
    const rest = (Array.isArray(list) ? list : [])
      .filter(e => e && e.name
        && normText(e.name) + '|'
          + normText(e.source || '') !== key);
    return [{ name: String(channel.name).slice(0, 120),
      group: String(channel.group || '').slice(0, 60),
      source: String(channel.source || '').slice(0, 60),
      logo: /^https:\/\//.test(String(channel.logo || ''))
        ? String(channel.logo) : '',
      at: Number(nowMs) || Date.now() }].concat(rest)
      .slice(0, 30);
  }

  /* ---------- Bloco 2: busca universal ---------- */
  /* Agrupa o que as buscas existentes ja trazem, sem rede
     nova aqui: filme/serie deduplicados entre catalogo e
     TMDB, musica fora no infantil (sem classificacao
     conhecida nao entra, igual titulo sem genero), TV so
     Infantil/Familia no infantil. */
  function groupUniversalResults(parts, opts) {
    const p = parts || {}, o = opts || {};
    const profile = o.profile || null;
    const kids = !!(profile && profile.kids);
    const dedupeTitles = list => {
      const seen = new Set(), out = [];
      kidsFilter(list, profile).forEach(it => {
        if (!it || !it.id) return;
        const k = (it.type || '') + '|'
          + (it.imdbId || it.id);
        if (seen.has(k)) return;
        seen.add(k); out.push(it);
      });
      return out.slice(0, 24);
    };
    const tv = (Array.isArray(p.tv) ? p.tv : [])
      .filter(c => c && c.name && (!kids
        || ['infantil', 'familia']
          .includes(normWord(c.group || ''))))
      .slice(0, 18);
    return {
      movie: dedupeTitles(p.movie),
      series: dedupeTitles(p.series),
      music: kids ? [] : (Array.isArray(p.music)
        ? p.music.slice(0, 30) : []),
      albums: kids ? [] : (Array.isArray(p.albums)
        ? p.albums.slice(0, 24) : []),
      playlists: kids ? []
        : dedupeYtmPlaylists(p.playlists, [], 12),
      tv,
      musicBlockedKids: kids,
    };
  }
  /* ---------- playlists do YouTube Music ----------
     Logica pura: validar/limpar item (imagem castSafe, sem
     URL assinada atravessando pra salvar/sincronizar),
     dedupe por browseId+titulo, guarda infantil e as
     sementes/cache da fileira "Playlists para voce". */
  const PLAYLIST_FOR_YOU_TTL_MS = 6 * 60 * 60 * 1000;
  /* Home equilibrada: faixas mandam (12/fileira), playlists
     e colecoes sao uma fileira curta (8) depois das faixas.
     A aba Playlists continua com a lista maior. */
  const HOME_PLAYLIST_MAX = 8;
  const HOME_COLLECTION_MAX = 8;
  const HOME_SONG_ROW_MAX = 12;
  const HOME_PLAYLIST_AFTER_SONG_ROWS = 2;
  function cleanYtmPlaylist(item) {
    if (!item || typeof item !== 'object') return null;
    const browseId = String(item.browseId || '').trim();
    if (!/^VL[A-Za-z0-9_-]{8,}$/.test(browseId)
        || /^VL(WL|LM|RD)/.test(browseId)) return null;
    const title = String(item.title || '')
      .replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!title) return null;
    return { title,
      subtitle: String(item.subtitle || 'Playlist')
        .replace(/\s+/g, ' ').trim().slice(0, 200),
      image: castSafeImage(item.image || ''),
      browseId, params: '', videoId: '', kind: 'playlist',
      type: 'Playlist',
      artist: String(item.artist || '').trim().slice(0, 120),
      artistId: '', year: '',
      count: String(item.count || '').trim().slice(0, 60) };
  }
  function dedupeYtmPlaylists(list, exclude, limit) {
    const seen = new Set(), titles = new Set(), out = [];
    (Array.isArray(exclude) ? exclude : []).forEach(x => {
      const id = typeof x === 'string' ? x
        : x && x.browseId;
      if (id) seen.add(String(id));
    });
    (Array.isArray(list) ? list : []).forEach(raw => {
      if (out.length >= (limit || 24)) return;
      const item = cleanYtmPlaylist(raw);
      if (!item) return;
      const tk = normWord(item.title).replace(/\s+/g, ' ');
      if (seen.has(item.browseId) || titles.has(tk)) return;
      seen.add(item.browseId); titles.add(tk); out.push(item);
    });
    return out;
  }
  /* Infantil: playlist so entra com sinal infantil/familia
     no titulo/subtitulo e sem termo adulto/explicito; a
     abertura ainda filtra faixa a faixa (kidsMusicAllowed).
     Sem sinal, fora -- igual musica sem classificacao. */
  function kidsPlaylistAllowed(item, profile) {
    if (!profile || !profile.kids) return true;
    const clean = cleanYtmPlaylist(item);
    if (!clean) return false;
    const hay = ' ' + normWord(clean.title + ' '
      + clean.subtitle + ' ' + clean.artist) + ' ';
    if (/(explicit|explicito|adulto|18\+|funk|trap|drill|phonk|sertanejo|pagode|rock|metal)/.test(hay))
      return false;
    return /(infant|crianc|kids|familia|family|desenho|animacao|galinha|mundo bita|patati)/.test(hay);
  }
  /* Sementes da fileira: artistas/termos do gosto do perfil
     girando pelo dia (seed), comeco frio cai no Brasil em
     alta e infantil so busca infantil. Maximo 3 buscas. */
  function playlistForYouQueries(input) {
    const o = input || {};
    const cleanList = list => {
      const seen = new Set(), out = [];
      (Array.isArray(list) ? list : []).forEach(x => {
        const v = String(x || '').replace(/\s+/g, ' ').trim();
        const k = normWord(v);
        if (v && k && !seen.has(k)) { seen.add(k); out.push(v); }
      });
      return out;
    };
    if (o.kids) return ['musicas infantis playlist',
      'desenhos infantis playlist',
      'familia musicas infantis playlist'];
    const artists = cleanList(o.artists).slice(0, 5);
    const terms = cleanList(o.terms).slice(0, 4);
    if (!artists.length && !terms.length)
      return ['hits brasil playlist',
        'top brasil playlist', 'musicas em alta playlist'];
    const seed = Math.abs(Math.floor(Number(o.seed) || 0));
    const rotate = list => list.length
      ? list.slice(seed % list.length)
          .concat(list.slice(0, seed % list.length)) : [];
    const queries = [];
    rotate(artists).slice(0, 2)
      .forEach(a => queries.push(a + ' playlist'));
    rotate(terms).slice(0, 1)
      .forEach(t => queries.push(t + ' playlist'));
    if (queries.length < 3)
      queries.push('hits brasil playlist');
    return queries.slice(0, 3);
  }
  function playlistCacheFresh(entry, nowMs, ttlMs) {
    if (!entry || !Array.isArray(entry.items)
        || !entry.items.length) return false;
    const at = Number(entry.at) || 0;
    const now = Number(nowMs) || Date.now();
    return at > 0 && now >= at
      && now - at < (Number(ttlMs)
        || PLAYLIST_FOR_YOU_TTL_MS);
  }
  function universalHasAny(groups) {
    const g = groups || {};
    return ['movie', 'series', 'music', 'albums',
      'playlists', 'tv']
      .some(k => Array.isArray(g[k]) && g[k].length);
  }

  /* ---------- busca de album pelo nome ---------- */
  /* Apostrofo nao separa palavra: Man's/Man’s/Mans sao o
     mesmo titulo. Sem isso single obscuro "Mans..." ganhava
     casamento exato e empurrava o album famoso pra fora. */
  function albumTitleKey(value) {
    return String(value || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['’ʼ`]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/ +/g, ' ').trim();
  }
  function albumArtistOf(album) {
    const a = album || {};
    if (a.artist) return String(a.artist).trim();
    const parts = String(a.subtitle || a.sub || '')
      .split(/[·•]/).map(x => x.trim()).filter(Boolean);
    const type = /^(album|álbum|single|ep)$/i;
    return parts.find(x => !type.test(x)
      && !/^\d{4}$/.test(x)) || '';
  }
  function albumTypeOf(album) {
    const a = album || {};
    const raw = albumTitleKey(a.type
      || String(a.subtitle || a.sub || '').split(/[·•]/)[0]);
    if (raw.includes('single')) return 'single';
    if (raw === 'ep' || raw.includes(' ep')) return 'ep';
    return 'album';
  }
  /* Relevancia: titulo exato manda; entre homonimos, album
     antes de single, ordem da fonte (popularidade do YTM),
     artista/faixas do album presentes nas musicas achadas e
     ano recente como desempate leve. Homonimo nunca some
     por dedupe de titulo: so browseId repetido sai. */
  function albumSearchScore(album, query, index, songs) {
    const a = album || {};
    const q = albumTitleKey(query);
    const title = albumTitleKey(a.title);
    const artist = albumArtistOf(a);
    const artistKey = albumTitleKey(artist);
    let score = 0;
    if (title && title === q) score += 1000;
    else if (title && q && title.startsWith(q + ' '))
      score += 720;
    else if (title && q && q.startsWith(title + ' '))
      score += 680;
    else if (title && q && title.includes(q)) score += 560;
    else {
      const words = q.split(' ').filter(w => w.length > 2);
      const hits = words.filter(w => title.includes(w)).length;
      score += words.length ? hits / words.length * 240 : 0;
    }
    if (artistKey && (title + ' ' + artistKey === q
        || artistKey + ' ' + title === q)) score += 220;
    else if (artistKey && artistKey === q) score += 120;
    if (score >= 560) {
      const type = albumTypeOf(a);
      score += type === 'album' ? 90 : type === 'ep' ? 45 : 0;
    }
    score += Math.max(0, 140 - (Number(index) || 0) * 7);
    const year = Number(a.year
      || (String(a.subtitle || a.sub || '')
        .match(/\b(19|20)\d{2}\b/) || [])[0]) || 0;
    if (year >= 2000) score += Math.min(30, year - 2000);
    let artistSongs = 0, albumSongs = 0, plays = 0;
    (Array.isArray(songs) ? songs : []).forEach(song => {
      if (!song) return;
      if (artistKey
          && albumTitleKey(song.artist) === artistKey)
        artistSongs++;
      if ((a.browseId && song.albumId === a.browseId)
          || (title && albumTitleKey(song.album) === title
            && artistKey
            && albumTitleKey(song.artist) === artistKey))
        albumSongs++;
      const raw = String(song.plays || song.viewCount || '')
        .replace(/[^\d]/g, '');
      if (artistKey
          && albumTitleKey(song.artist) === artistKey && raw)
        plays += Number(raw) || 0;
    });
    score += Math.min(90, artistSongs * 18);
    score += Math.min(120, albumSongs * 40);
    if (plays > 0) score += Math.min(60, Math.log10(plays + 1) * 10);
    return score;
  }
  function sortAlbumsForSearch(albums, query, songs) {
    const seen = new Set(), out = [];
    (Array.isArray(albums) ? albums : []).forEach((a, i) => {
      if (!a || !(a.browseId || a.id)) return;
      const id = String(a.browseId || a.id);
      if (seen.has(id)) return;
      seen.add(id);
      out.push({ a, i,
        score: albumSearchScore(a, query, i, songs) });
    });
    return out.sort((x, y) => y.score - x.score || x.i - y.i)
      .map(x => x.a);
  }
  function exactAlbumForSearch(albums, query, songs) {
    const sorted = sortAlbumsForSearch(albums, query, songs);
    const top = sorted[0];
    if (!top) return null;
    const q = albumTitleKey(query);
    const title = albumTitleKey(top.title);
    const artist = albumTitleKey(albumArtistOf(top));
    return title === q || title + ' ' + artist === q
      || artist + ' ' + title === q ? top : null;
  }

  /* ---------- Bloco 2: internet fraca ---------- */
  /* Um perfil de parametros so, usado pelo app inteiro:
     menos rede em paralelo/pre-busca, espera maior antes
     de trocar de fonte (sem furar a guarda de seek, que
     so ganha tolerancia maior) e qualidade leve quando a
     fonte oferece opcao conhecida. Nada aqui inventa
     qualidade: fonte sem rotulo fica no meio da fila. */
  function weakNetProfile(on) {
    return on ? {
      on: true, concurrency: 2, searchConcurrency: 2,
      imageRootMargin: '200px', feedRootMargin: '300px',
      feedCooldownMs: 1600, feedRowsPerLoad: 1,
      preloadSongs: 1, preloadCategories: false,
      prefetchNext: false, suggestPrefetch: false,
      seekToleranceMs: 30000, seekRecoveries: 3,
      stallStartMs: 20000, stallMidMs: 18000,
      audioWatchdogMs: 20000, sourceDeadlineMs: 12000,
      fetchTimeoutScale: 1.5, maxVideoHeight: 720,
      clipTargetHeight: 360,
      hls: { maxBufferLength: 30, maxMaxBufferLength: 60,
        startFragPrefetch: false,
        manifestLoadingTimeOut: 15000,
        levelLoadingTimeOut: 15000,
        fragLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 6,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4 },
    } : {
      on: false, concurrency: Infinity,
      searchConcurrency: Infinity,
      imageRootMargin: '700px', feedRootMargin: '700px',
      feedCooldownMs: 700, feedRowsPerLoad: 2,
      preloadSongs: 3, preloadCategories: true,
      prefetchNext: true, suggestPrefetch: true,
      seekToleranceMs: SEEK_TOLERANCE_MS,
      seekRecoveries: SEEK_MAX_RECOVERIES,
      stallStartMs: 12000, stallMidMs: 10000,
      audioWatchdogMs: 12000, sourceDeadlineMs: 8000,
      fetchTimeoutScale: 1, maxVideoHeight: 0,
      clipTargetHeight: 0,
      hls: { maxBufferLength: 60, maxMaxBufferLength: 120,
        startFragPrefetch: true,
        manifestLoadingTimeOut: 10000,
        levelLoadingTimeOut: 10000,
        fragLoadingTimeOut: 20000 },
    };
  }
  function sourceHeight(source) {
    const q = sourceQuality(((source && source.label) || '')
      + ' ' + ((source && source.origin) || ''));
    if (q.startsWith('4K')) return 2160;
    const m = q.match(/^(1080|720|480|360)p/);
    if (m) return Number(m[1]);
    if (q === 'SD') return 480;
    return 0;
  }
  /* Dublado continua primeiro; dentro disso, leve
     conhecida (<=720p) na frente, desconhecida no meio,
     pesada (1080p/4K) por ultimo, score original desempata. */
  function weakSourceOrder(sources) {
    const bucket = s => {
      const h = sourceHeight(s);
      return h && h <= 720 ? 0 : h ? 2 : 1;
    };
    return (Array.isArray(sources) ? sources : [])
      .map((s, i) => ({ s, i }))
      .sort((a, b) =>
        (b.s.dubbed ? 1 : 0) - (a.s.dubbed ? 1 : 0)
        || bucket(a.s) - bucket(b.s)
        || (Number(b.s.score) || 0)
          - (Number(a.s.score) || 0)
        || a.i - b.i)
      .map(x => x.s);
  }
  /* Audio: itags leves conhecidos primeiro DENTRO da mesma
     origem/confianca (offline > local/VISIONOS > proxy >
     emergencia que corta); itag desconhecido nao fura fila. */
  const AUDIO_ITAG_WEIGHT = { 249: 0, 250: 1, 139: 2,
    140: 3, 251: 4 };
  function weakAudioOrder(candidates) {
    const tier = c => {
      if (!c) return 9;
      if (c.direct || c.label === 'offline') return 0;
      const label = String(c.label || '');
      if (label.startsWith('local/VISIONOS')) return 1;
      if (label.startsWith('invidious')) return 2;
      if (label.startsWith('local/')) return 3;
      return 4;
    };
    const weight = c => {
      const itag = Number(c && (c.itag
        || String(c.label || '').split('/').pop()));
      return Object.prototype.hasOwnProperty.call(
        AUDIO_ITAG_WEIGHT, itag)
        ? AUDIO_ITAG_WEIGHT[itag] : 5;
    };
    return (Array.isArray(candidates) ? candidates : [])
      .map((c, i) => ({ c, i }))
      .sort((a, b) => tier(a.c) - tier(b.c)
        || weight(a.c) - weight(b.c) || a.i - b.i)
      .map(x => x.c);
  }
  /* Teto de nivel HLS: maior nivel ate a altura alvo; se
     todos passam, o menor deles (o mais leve que existe). */
  function hlsCapLevel(levels, maxHeight) {
    const list = Array.isArray(levels) ? levels : [];
    if (!list.length || !(maxHeight > 0)) return -1;
    let best = -1, bestH = -1, lowest = -1, lowestH = Infinity;
    list.forEach((lv, i) => {
      const h = Number(lv && lv.height) || 0;
      if (h > 0 && h < lowestH) { lowestH = h; lowest = i; }
      if (h > 0 && h <= maxHeight && h > bestH) {
        bestH = h; best = i;
      }
    });
    return best >= 0 ? best : lowest;
  }


  /* ---------- Bloco 3 + paridade infantil (PC) ----------
     Logica pura: chrome do perfil (selo/tema), placeholder
     da busca, catalogo infantil denso, estatisticas locais,
     compartilhamento sanitizado, colecoes por perfil e
     downloads por perfil. Nada aqui le token/e-mail/UID/URL
     de fonte/addon; chaves pc_* do app.js ficam no namespace
     da identidade (conta/convidado) e fora do sync. */

  /* Selo/tema derivam SO do perfil ativo: adulto nunca
     mostra selo Infantil e infantil sempre mostra, na mesma
     troca (o app aplica sincrono, sem esperar rede). */
  function profileChrome(profile) {
    const kids = !!(profile && profile.kids);
    return { kids, badge: kids ? 'Infantil' : '',
      theme: kids ? 'kids' : '',
      maxAge: kids ? kidsMaxAge(profile) : 0 };
  }
  /* Placeholder da busca universal e texto fixo de tela:
     nunca template com token literal de busca. */
  const SEARCH_PLACEHOLDERS = {
    cine: 'Buscar filme, série ou dorama…',
    music: 'Buscar música, artista ou álbum…',
    tv: 'Buscar canal…',
    library: 'Buscar na biblioteca e no Droppi…',
    downloads: 'Buscar filme, série ou música…',
    settings: 'Buscar filme, série, dorama, música ou canal…',
    search: 'Buscar de novo…',
    history: 'Buscar filme, série, música ou canal…',
    universal: 'Filme, série, música ou canal…',
  };
  function searchPlaceholder(view) {
    return SEARCH_PLACEHOLDERS[view]
      || SEARCH_PLACEHOLDERS.settings;
  }

  /* Catalogo infantil denso: uma pagina so de Animacao/
     Comedia/top passa pelo filtro e sobra 1 titulo (sem
     genero Familia/Infantil nem classificacao, fica fora).
     O plano pagina a mesma fileira e cai pra Familia/Kids/
     Animacao do mesmo tipo; o filtro infantil e a denylist
     de generos continuam mandando em cada item entregue. */
  function kidsCatalogPlan(type, spec, skip) {
    const t = type === 'series' ? 'series' : 'movie';
    const base = String(spec || '');
    const start = Math.max(0, Math.floor(num(skip) / 50) * 50);
    const plan = [], seen = new Set();
    const add = (s, k) => {
      const key = t + '|' + s + '|' + k;
      if (seen.has(key)) return;
      seen.add(key);
      plan.push({ type: t, spec: s, skip: k });
    };
    [0, 50, 100, 150].forEach(d => add(base, start + d));
    ['genre=Family', 'genre=Kids', 'genre=Animation']
      .forEach(s => {
        if (s === base) return;
        [0, 50, 100].forEach(k => add(s, k));
      });
    return plan;
  }
  function denseKidsItems(pages, profile, target) {
    const cap = Math.max(1, Math.min(60,
      Number(target) || 18));
    const seen = new Set(), out = [];
    (Array.isArray(pages) ? pages : []).forEach(page => {
      kidsFilter(Array.isArray(page) ? page : [], profile)
        .forEach(it => {
          if (!it || !it.id || out.length >= cap) return;
          const key = (it.type || '') + '|' + it.id;
          if (seen.has(key)) return;
          seen.add(key); out.push(it);
        });
    });
    return out;
  }

  /* ---------- estatisticas de uso por perfil ---------- */
  const STATS_KINDS = ['movie', 'series', 'music', 'tv'];
  function emptyStats(nowMs) {
    return { v: 1, since: Number(nowMs) || 0, lastAt: 0,
      totalSec: 0, plays: 0, byKind: {}, categories: {} };
  }
  function cleanStats(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const out = emptyStats(num(o.since));
    out.lastAt = num(o.lastAt);
    STATS_KINDS.forEach(k => {
      const b = o.byKind && o.byKind[k];
      if (b && typeof b === 'object')
        out.byKind[k] = { sec: Math.max(0, num(b.sec)),
          plays: Math.max(0, Math.floor(num(b.plays))) };
    });
    const cats = o.categories && typeof o.categories
      === 'object' ? o.categories : {};
    Object.keys(cats).slice(0, 80).forEach(name => {
      const c = cats[name];
      if (!c || typeof c !== 'object') return;
      const clean = sanitizeText(name, 48);
      if (!clean) return;
      out.categories[clean] = {
        sec: Math.max(0, num(c.sec)),
        plays: Math.max(0, Math.floor(num(c.plays))),
        kind: STATS_KINDS.includes(c.kind) ? c.kind : '' };
    });
    out.totalSec = STATS_KINDS.reduce((sum, k) =>
      sum + (out.byKind[k] ? out.byKind[k].sec : 0), 0);
    out.plays = STATS_KINDS.reduce((sum, k) =>
      sum + (out.byKind[k] ? out.byKind[k].plays : 0), 0);
    return out;
  }
  /* Evento: {kind, seconds, play, categories[], at, kids}.
     Infantil: musica nunca entra (sem classificacao por
     faixa); o app so chama com titulo/canal permitido. */
  function statsRecord(raw, event) {
    const out = cleanStats(raw);
    const e = event || {};
    const kind = STATS_KINDS.includes(e.kind) ? e.kind : '';
    if (!kind || (e.kids && kind === 'music')) return out;
    const sec = Math.max(0, Math.min(3600, num(e.seconds)));
    const play = e.play ? 1 : 0;
    if (!sec && !play) return out;
    if (!out.since) out.since = num(e.at) || Date.now();
    out.lastAt = num(e.at) || Date.now();
    const bucket = out.byKind[kind]
      || (out.byKind[kind] = { sec: 0, plays: 0 });
    bucket.sec += sec; bucket.plays += play;
    (Array.isArray(e.categories) ? e.categories : [])
      .slice(0, 4).forEach(name => {
        const clean = sanitizeText(name, 48);
        if (!clean) return;
        const cat = out.categories[clean]
          || (out.categories[clean]
            = { sec: 0, plays: 0, kind });
        cat.sec += sec; cat.plays += play; cat.kind = kind;
      });
    /* Teto de categorias: fica as mais usadas. */
    const names = Object.keys(out.categories);
    if (names.length > 60) {
      names.sort((a, b) =>
        out.categories[b].sec - out.categories[a].sec
        || out.categories[b].plays
          - out.categories[a].plays);
      names.slice(60).forEach(n => delete out.categories[n]);
    }
    return cleanStats(out);
  }
  function statsSummary(raw, profile) {
    const stats = cleanStats(raw);
    const kids = !!(profile && profile.kids);
    const kinds = STATS_KINDS.filter(k =>
      !(kids && k === 'music')).map(k => ({
      kind: k,
      sec: stats.byKind[k] ? stats.byKind[k].sec : 0,
      plays: stats.byKind[k] ? stats.byKind[k].plays : 0,
    }));
    const categories = Object.keys(stats.categories)
      .map(name => Object.assign({ name },
        stats.categories[name]))
      .filter(c => !(kids && c.kind === 'music'))
      .sort((a, b) => b.sec - a.sec || b.plays - a.plays
        || a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, 6);
    return { since: stats.since, lastAt: stats.lastAt,
      totalSec: kinds.reduce((s, k) => s + k.sec, 0),
      plays: kinds.reduce((s, k) => s + k.plays, 0),
      kinds, categories, kids };
  }

  /* ---------- compartilhamento sanitizado ---------- */
  /* Texto copiado nunca leva URL de fonte/addon, token,
     e-mail ou caminho: qualquer URL do payload sai, exceto
     o link publico do IMDb montado so de um id tt valido. */
  function cleanShareText(value, max) {
    let s = String(value == null ? '' : value);
    s = s.replace(/\b(?:https?|file|lhmedia):\/\/[^\s"'<>]+/gi,
      '');
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
      '');
    s = s.replace(/\b(token|key|secret|password|senha|auth|api[_-]?key|access[_-]?token|refresh[_-]?token|uid)\s*[:=]\s*[^\s,;]+/gi,
      '');
    s = s.replace(/(?:[A-Za-z]:\\|\/home\/|\/Users\/)[^\s"'<>]+/g,
      '');
    s = s.replace(/\s+/g, ' ').trim();
    const cap = Math.max(20, Number(max) || 160);
    return s.length > cap ? s.slice(0, cap - 1) + '…' : s;
  }
  function shareText(payload) {
    const p = payload || {};
    if (p.kind === 'collection') {
      const name = cleanShareText(p.name, 80)
        || 'Coleção';
      const items = (Array.isArray(p.items) ? p.items : [])
        .map(it => cleanShareText(it && it.title, 90))
        .filter(Boolean).slice(0, 10);
      const more = Math.max(0,
        (Array.isArray(p.items) ? p.items.length : 0)
          - items.length);
      return 'Coleção "' + name + '" no Droppi'
        + (items.length ? ':\n- ' + items.join('\n- ') : '')
        + (more ? '\n- e mais ' + more : '');
    }
    if (p.kind === 'music') {
      const title = cleanShareText(p.title, 120);
      if (!title) return '';
      const artist = cleanShareText(p.artist, 90);
      const album = cleanShareText(p.album, 90);
      return title + (artist ? ' — ' + artist : '')
        + (album ? ' (álbum ' + album + ')' : '')
        + ' · no Droppi';
    }
    const title = cleanShareText(p.title, 140);
    if (!title) return '';
    const year = /^(19|20)\d\d$/.test(String(p.year || ''))
      ? String(p.year) : '';
    const genres = (Array.isArray(p.genres) ? p.genres : [])
      .map(g => cleanShareText(g, 32)).filter(Boolean)
      .slice(0, 3);
    const imdb = /^tt\d{5,}$/.test(String(p.imdbId || ''))
      ? 'https://www.imdb.com/title/' + p.imdbId + '/' : '';
    return title + (year ? ' (' + year + ')' : '')
      + (genres.length ? ' · ' + genres.join(', ') : '')
      + ' · no Droppi' + (imdb ? '\n' + imdb : '');
  }

  /* ---------- colecoes por perfil ---------- */
  const COLLECTION_KINDS = ['movie', 'series', 'music'];
  function cleanCollectionItem(raw, profile) {
    const o = raw && typeof raw === 'object' ? raw : null;
    if (!o || !o.id || !o.title) return null;
    const kind = COLLECTION_KINDS.includes(o.kind)
      ? o.kind : (o.kind2 === 'series' ? 'series' : 'movie');
    const kids = !!(profile && profile.kids);
    if (kids && kind === 'music') return null;
    const genres = (Array.isArray(o.genres) ? o.genres
      : String(o.extra || '').split(','))
      .map(g => cleanShareText(g, 32)).filter(Boolean)
      .slice(0, 6);
    const item = {
      kind, id: String(o.id).slice(0, 160),
      title: cleanShareText(o.title, 140),
      subtitle: cleanShareText(o.subtitle || o.artist
        || '', 120),
      image: /^https:\/\//.test(String(o.image || o.poster
        || o.cover || ''))
        ? String(o.image || o.poster || o.cover) : '',
      genres,
      year: /^(19|20)\d\d$/.test(String(o.year || ''))
        ? String(o.year) : '',
      artist: cleanShareText(o.artist, 90),
      album: cleanShareText(o.album, 90),
      ageRating: o.ageRating || o.certification || '',
      imdbId: /^tt\d{5,}$/.test(String(o.imdbId || o.id))
        ? String(o.imdbId || o.id) : '',
    };
    if (!item.title) return null;
    if (kids && !kidsAllowed(item, kidsMaxAge(profile)))
      return null;
    return item;
  }
  function cleanCollections(raw, profile) {
    const seenIds = new Set(), out = [];
    (Array.isArray(raw) ? raw : []).forEach(c => {
      if (!c || typeof c !== 'object' || !c.id) return;
      const id = String(c.id).slice(0, 80);
      if (seenIds.has(id)) return;
      seenIds.add(id);
      const seenItems = new Set(), items = [];
      (Array.isArray(c.items) ? c.items : []).forEach(x => {
        const item = cleanCollectionItem(x, profile);
        if (!item) return;
        const key = item.kind + '|' + item.id;
        if (seenItems.has(key)) return;
        seenItems.add(key); items.push(item);
      });
      out.push({ id,
        name: cleanShareText(c.name, 60) || 'Coleção',
        createdAt: num(c.createdAt),
        updatedAt: num(c.updatedAt),
        items: items.slice(0, 200) });
    });
    return out.slice(0, 60);
  }
  function collectionNameTaken(list, name, exceptId) {
    const want = normWord(name);
    return list.some(c => c.id !== exceptId
      && normWord(c.name) === want);
  }
  function collectionCreate(raw, name, opts) {
    const o = opts || {};
    const list = cleanCollections(raw, o.profile);
    const clean = cleanShareText(name, 60);
    if (!clean) return { ok: false, error: 'empty', list };
    if (collectionNameTaken(list, clean, ''))
      return { ok: false, error: 'duplicate', list };
    const now = num(o.now) || Date.now();
    const collection = { id: String(o.id
        || ('col-' + now)).slice(0, 80),
      name: clean, createdAt: now, updatedAt: now,
      items: [] };
    if (list.some(c => c.id === collection.id))
      collection.id = collection.id + '-' + list.length;
    return { ok: true, collection,
      list: [collection].concat(list) };
  }
  function collectionRename(raw, id, name, opts) {
    const o = opts || {};
    const list = cleanCollections(raw, o.profile);
    const clean = cleanShareText(name, 60);
    if (!clean) return { ok: false, error: 'empty', list };
    if (!list.some(c => c.id === id))
      return { ok: false, error: 'missing', list };
    if (collectionNameTaken(list, clean, id))
      return { ok: false, error: 'duplicate', list };
    const now = num(o.now) || Date.now();
    return { ok: true, list: list.map(c => c.id === id
      ? Object.assign({}, c, { name: clean, updatedAt: now })
      : c) };
  }
  function collectionDelete(raw, id, opts) {
    const list = cleanCollections(raw,
      (opts || {}).profile);
    return { ok: list.some(c => c.id === id),
      list: list.filter(c => c.id !== id) };
  }
  function collectionAddItem(raw, id, itemRaw, opts) {
    const o = opts || {};
    /* Sem filtrar a colecao inteira pelo perfil aqui: item
       adulto guardado continua guardado, so nao aparece no
       infantil (cleanCollections na leitura). O item novo
       passa pelo filtro do perfil ativo. */
    const list = cleanCollections(raw, null);
    const item = cleanCollectionItem(itemRaw, o.profile);
    if (!item) return { ok: false, error: 'blocked', list };
    const target = list.find(c => c.id === id);
    if (!target) return { ok: false, error: 'missing', list };
    const key = item.kind + '|' + item.id;
    if (target.items.some(x => x.kind + '|' + x.id === key))
      return { ok: false, error: 'duplicate', list };
    const now = num(o.now) || Date.now();
    return { ok: true, item, list: list.map(c =>
      c.id === id ? Object.assign({}, c, {
        items: c.items.concat(item).slice(0, 200),
        updatedAt: now }) : c) };
  }
  function collectionRemoveItem(raw, id, kind, itemId, opts) {
    const list = cleanCollections(raw, null);
    const now = num((opts || {}).now) || Date.now();
    let removed = false;
    const next = list.map(c => {
      if (c.id !== id) return c;
      const items = c.items.filter(x => {
        const hit = x.kind === kind
          && x.id === String(itemId);
        if (hit) removed = true;
        return !hit;
      });
      return Object.assign({}, c, { items,
        updatedAt: removed ? now : c.updatedAt });
    });
    return { ok: removed, list: next };
  }

  /* ---------- downloads por perfil ---------- */
  /* Entrada nova carimba profile; legada sem dono so vale
     no primeiro perfil (igual Continuar/Historico).
     Infantil: filme/serie so pelo filtro kids e musica
     so a do PROPRIO perfil infantil com sinal positivo
     seguro (kidsMusicAllowed sobre os metadados guardados
     na entrada: generos/explicita/kidsSafe/classificacao).
     Musica de outro perfil, legada sem dono ou sem sinal
     seguro nunca entra no infantil. */
  function downloadVisible(entry, kind, profile,
      firstProfileId) {
    if (!entry || typeof entry !== 'object' || !entry.id)
      return false;
    const profileId = profile && profile.id
      ? String(profile.id) : '';
    const owner = entry.profile ? String(entry.profile) : '';
    if (owner && owner !== profileId) return false;
    if (!owner && profileId
        && profileId !== String(firstProfileId || ''))
      return false;
    if (profile && profile.kids) {
      if (kind === 'music') {
        if (!owner || owner !== profileId) return false;
        return kidsMusicAllowed({
          genres: entry.genres || entry.genre || '',
          explicit: entry.explicit === true,
          isExplicit: entry.isExplicit === true,
          kidsSafe: entry.kidsSafe === true,
          ageRating: entry.ageRating || '',
        }, profile);
      }
      const item = entry.item || {};
      return kidsAllowed({
        genres: item.genres || String(item.extra || '')
          .split(',').map(s => s.trim()).filter(Boolean),
        ageRating: item.ageRating || entry.ageRating || '',
      }, kidsMaxAge(profile));
    }
    return true;
  }
  function downloadsSummary(byKind, profile,
      firstProfileId) {
    const src = byKind || {};
    const out = { total: 0, totalBytes: 0,
      music: { count: 0, bytes: 0 },
      smart: { count: 0, bytes: 0 },
      movie: { count: 0, bytes: 0 },
      series: { count: 0, bytes: 0 },
      states: {} };
    ['music', 'movie'].forEach(kind => {
      (Array.isArray(src[kind]) ? src[kind] : [])
        .forEach(entry => {
          if (!downloadVisible(entry, kind, profile,
              firstProfileId)) return;
          const bucket = kind === 'music' ? out.music
            : entry.type === 'series' ? out.series
              : out.movie;
          const bytes = Math.max(0, num(entry.size));
          bucket.count++; bucket.bytes += bytes;
          /* Selo Automático: só música smart visível
             neste perfil entra na conta dos automáticos. */
          if (kind === 'music' && entry.smart === true) {
            out.smart.count++; out.smart.bytes += bytes;
          }
          out.total++; out.totalBytes += bytes;
          const state = String(entry.state || 'failed');
          out.states[state] = (out.states[state] || 0) + 1;
        });
    });
    return out;
  }
  /* Retomada honesta: so anexa no .part se o servidor
     aceitou Range (206); 200 recomeca o arquivo; parte ja
     completa nao baixa de novo. */
  function downloadResumePlan(haveBytes, totalBytes, status) {
    const have = Math.max(0, num(haveBytes));
    const total = Math.max(0, num(totalBytes));
    if (have > 0 && total > 0 && have >= total)
      return 'done';
    if (have > 0 && Number(status) === 206) return 'append';
    return 'restart';
  }

  /* ---------- download inteligente + audio primeiro ----
     Logica pura (sem DOM/rede/URL): o app.js liga ranking,
     fila silenciosa e pre-carga do clipe. Ranking por
     perfil = contagem de plays + recencia com decaimento;
     teto proprio despeja so entrada inteligente (manual
     nunca), da menos ouvida/menos recente pra cima. */
  const SMART_DL_MAX_COUNT = 50;
  const SMART_DL_CAP_BYTES = 512 * 1024 * 1024;
  const SMART_DL_RANK_MAX = 200;
  /* Gatilho de repetição: só baixa sozinha a faixa ouvida
     mais de 4 vezes neste perfil (5ª ouvida em diante).
     O ranking ordena quem já passou do gatilho; faixa com
     1-4 plays nunca entra na fila nova (leveza de rede e
     disco, estilo cache do Spotify). */
  const SMART_DL_REPEAT_MIN = 5;
  /* Qualidade eficiente do automático: alvo ~128 kbps
     (boa sem pesar); 160 só se não houver faixa ideal na
     mesma fonte confiável, leve (<=70) só como reserva. */
  const SMART_DL_TARGET_KBPS = 128;
  /* Reserva de disco: automático nunca encosta no fim do
     disco; teto encolhe antes de apertar o sistema. */
  const SMART_DL_DISK_RESERVE_BYTES = 512 * 1024 * 1024;
  function smartRepeatEligible(stat) {
    return Math.max(0, num(stat && stat.c))
      >= SMART_DL_REPEAT_MIN;
  }
  /* Contagem anti skip-spam: repetir o início da mesma
     faixa em menos de 30s não infla o contador (ouvir de
     verdade, ou loop inteiro, conta). Legado sem
     countedAt conta na próxima ouvida. */
  function smartPlayCounted(stat, nowMs) {
    const st = stat && typeof stat === 'object' ? stat : {};
    const countedAt = num(st.countedAt);
    if (!countedAt || !(num(st.c) > 0)) return true;
    return (num(nowMs) || Date.now()) - countedAt >= 30000;
  }
  /* Teto efetivo com pressão de disco: min(teto próprio,
     o que cabe deixando a reserva livre). Sem dado de
     disco (freeBytes<=0) vale o teto próprio; manual
     nunca entra nesta conta nem é despejado. */
  function smartCapBytes(opts) {
    const o = opts || {};
    const cap = Math.max(0,
      num(o.capBytes) || SMART_DL_CAP_BYTES);
    const free = num(o.freeBytes);
    if (!(free > 0)) return cap;
    const total = num(o.totalBytes);
    const reserve = Math.max(SMART_DL_DISK_RESERVE_BYTES,
      Math.min(2 * 1024 * 1024 * 1024,
        total > 0 ? total * 0.02 : 0));
    const room = Math.max(0, num(o.smartBytes)) + free
      - reserve;
    return Math.max(0, Math.min(cap, room));
  }
  function smartDiskTight(opts) {
    const o = opts || {};
    const free = num(o.freeBytes);
    if (!(free > 0)) return false;
    const total = num(o.totalBytes);
    const reserve = Math.max(SMART_DL_DISK_RESERVE_BYTES,
      Math.min(2 * 1024 * 1024 * 1024,
        total > 0 ? total * 0.02 : 0));
    return free < reserve;
  }
  /* Ordem eficiente das candidatas do automático: fonte
     confiável primeiro (VISIONOS > proxy > emergência que
     corta), dentro dela qualidade ideal 96-128, depois
     mais pesada, depois leve, desconhecida por último.
     Offline/pré-cache não são fonte de download; repetida
     (mesma fonte+itag) sai e a lista corta em 4 tentativas
     pra não gastar rede à toa. */
  const SMART_ITAG_KBPS = { 139: 48, 249: 50, 250: 70,
    140: 128, 251: 160, 18: 96, 22: 128 };
  function smartAudioKbps(cand) {
    if (!cand) return 0;
    const kbps = num(cand.bitrateKbps);
    if (kbps > 0) return Math.round(kbps);
    const br = num(cand.bitrate);
    if (br > 1000) return Math.round(br / 1000);
    if (br > 0) return Math.round(br);
    const itag = Number(cand.itag
      || String(cand.label || '').split('/').pop());
    return SMART_ITAG_KBPS[itag] || 0;
  }
  function smartAudioOrder(candidates) {
    const tier = c => {
      const src = String((c && c.source) || '')
        .toUpperCase();
      const label = String((c && c.label) || '');
      if (src === 'VISIONOS'
          || label.startsWith('local/VISIONOS')) return 1;
      if (src === 'INVIDIOUS'
          || label.startsWith('invidious')) return 2;
      if (src === 'IOS' || src === 'ANDROID'
          || label.startsWith('local/')) return 3;
      return 4;
    };
    const bucket = c => {
      const q = smartAudioKbps(c);
      if (q >= 96 && q <= SMART_DL_TARGET_KBPS) return 0;
      if (q > SMART_DL_TARGET_KBPS) return 1;
      if (q >= 70) return 2;
      if (q >= 40) return 3;
      return 4;
    };
    const seen = new Set();
    return (Array.isArray(candidates) ? candidates : [])
      .filter(c => c && c.url && !c.precache && !c.direct
        && c.label !== 'offline'
        && !String(c.url).startsWith('file:'))
      .map((c, i) => ({ c, i }))
      .sort((a, b) => tier(a.c) - tier(b.c)
        || bucket(a.c) - bucket(b.c)
        || Math.abs(smartAudioKbps(a.c)
            - SMART_DL_TARGET_KBPS)
          - Math.abs(smartAudioKbps(b.c)
            - SMART_DL_TARGET_KBPS)
        || a.i - b.i)
      .map(x => x.c)
      .filter(c => {
        const key = tier(c) + '|' + (c.itag
          || String(c.label || '').split('/').pop()
          || smartAudioKbps(c));
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 4);
  }
  function smartScore(stat, nowMs) {
    const st = stat && typeof stat === 'object' ? stat : {};
    const count = Math.max(0, num(st.c));
    const at = num(st.at);
    const now = num(nowMs) || Date.now();
    const ageDays = at > 0
      ? Math.max(0, (now - at) / 86400000) : 365;
    return Math.log1p(count) * 6
      + 14 * Math.exp(-ageDays / 14);
  }
  /* stat: {c, at, song, failAt, fails, optOut}. Devolve
     lista ordenada [{id, score, stat}] sem mutar a entrada. */
  function smartRank(stats, nowMs) {
    const src = stats && typeof stats === 'object'
      ? stats : {};
    return Object.keys(src)
      .filter(id => id && src[id]
        && typeof src[id] === 'object')
      .map(id => ({ id: String(id),
        score: smartScore(src[id], nowMs),
        stat: src[id] }))
      .sort((a, b) => b.score - a.score
        || num(b.stat.at) - num(a.stat.at)
        || (a.id < b.id ? -1 : 1));
  }
  /* Falha nao vira loop: cooldown cresce com as falhas
     seguidas (6h, 12h, 24h... teto 7 dias). Download
     manual do usuario sempre ignora o cooldown. */
  function smartCooldownMs(fails) {
    const n = Math.max(1, Math.floor(num(fails)) || 1);
    return Math.min(7 * 86400000,
      6 * 3600000 * Math.pow(2, n - 1));
  }
  function smartInCooldown(stat, nowMs) {
    const st = stat && typeof stat === 'object' ? stat : {};
    const failAt = num(st.failAt);
    if (!failAt) return false;
    return (num(nowMs) || Date.now()) - failAt
      < smartCooldownMs(st.fails);
  }
  /* Proxima faixa da fila silenciosa: pausada inteligente
     (sem pausa do usuario) retoma primeiro; depois o topo
     do ranking sem entrada do perfil, sem opt-out (apagou
     na mao), fora do cooldown e permitida no infantil.
     Entrada manual em qualquer estado bloqueia: o download
     inteligente nunca sobrescreve escolha manual. */
  function smartPick(ranked, entries, opts) {
    const o = opts || {};
    const profileId = String(o.profileId || '');
    const now = num(o.now) || Date.now();
    /* Só quem ouviu 5+ vezes disputa o topo: 50 faixas
       recentes de 1 play não bloqueiam a repetida. */
    const top = (Array.isArray(ranked) ? ranked : [])
      .filter(r => r && smartRepeatEligible(r.stat))
      .slice(0, Math.max(1,
        num(o.maxCount) || SMART_DL_MAX_COUNT));
    const mine = (Array.isArray(entries) ? entries : [])
      .filter(e => e && e.id
        && String(e.profile || '') === profileId);
    const byId = new Map(mine.map(e => [String(e.id), e]));
    const statOf = id => {
      const hit = top.find(r => r.id === id);
      return hit ? hit.stat : null;
    };
    const allowed = song => !o.profile
      || !o.profile.kids
      || kidsMusicAllowed(song || {}, o.profile);
    const excludeId = String(o.excludeId || '');
    const paused = mine.find(e => e.smart === true
      && String(e.id) !== excludeId
      && e.state === 'paused' && !e.userPaused
      && !(statOf(String(e.id)) || {}).optOut
      && allowed(e));
    if (paused)
      return { id: String(paused.id), resume: true,
        song: paused };
    for (const r of top) {
      /* Tocando agora não baixa em paralelo consigo mesma:
         espera a troca de faixa (pré-cache já cobre). */
      if (excludeId && r.id === excludeId) continue;
      const st = r.stat || {};
      if (st.optOut || smartInCooldown(st, now)) continue;
      if (!st.song || !st.song.id) continue;
      if (!allowed(st.song)) continue;
      const entry = byId.get(r.id);
      if (entry) {
        /* Inteligente que falhou e saiu do cooldown pode
           tentar de novo; qualquer outro estado (manual,
           baixando, pausada pelo usuario, pronta) nao. */
        if (!(entry.smart === true
            && entry.state === 'failed')) continue;
      }
      return { id: r.id, resume: false, song: st.song };
    }
    return null;
  }
  /* Despejo do teto proprio: so inteligente pronta do
     perfil, menos ouvida/menos recente primeiro, ate
     caber em contagem/bytes e sair quem caiu do topo do
     ranking. Manual, baixando, pausada, de outro perfil
     e a protegida (tocando/recem-baixada) nunca saem. */
  function smartEvictPlan(entries, ranked, opts) {
    const o = opts || {};
    const profileId = String(o.profileId || '');
    const capCount = Math.max(1,
      num(o.maxCount) || SMART_DL_MAX_COUNT);
    /* capBytes 0 explícito é pressão de disco: despeja
       automático até zerar (protegida/manual ficam). */
    const capBytes = o.capBytes == null
      ? SMART_DL_CAP_BYTES
      : Math.max(0, num(o.capBytes));
    const protect = new Set((o.protectIds || [])
      .map(String));
    const topIds = new Set((Array.isArray(ranked)
      ? ranked : [])
      .filter(r => r && smartRepeatEligible(r.stat))
      .slice(0, capCount)
      .map(r => String(r.id)));
    const scoreOf = new Map((Array.isArray(ranked)
      ? ranked : []).map(r => [String(r.id), num(r.score)]));
    const smart = (Array.isArray(entries) ? entries : [])
      .filter(e => e && e.id && e.smart === true
        && e.state === 'done'
        && String(e.profile || '') === profileId);
    let count = smart.length;
    let bytes = smart.reduce((sum, e) =>
      sum + Math.max(0, num(e.size)), 0);
    const candidates = smart
      .filter(e => !protect.has(String(e.id)))
      .sort((a, b) =>
        (scoreOf.has(String(a.id))
          ? scoreOf.get(String(a.id)) : -1)
        - (scoreOf.has(String(b.id))
          ? scoreOf.get(String(b.id)) : -1)
        || num(a.smartAt || a.at) - num(b.smartAt || b.at)
        || (String(a.id) < String(b.id) ? -1 : 1));
    const evict = [];
    for (const e of candidates) {
      const over = count > capCount || bytes > capBytes;
      const outOfTop = topIds.size > 0
        && !topIds.has(String(e.id));
      if (!over && !outOfTop) continue;
      evict.push(e);
      count--;
      bytes -= Math.max(0, num(e.size));
    }
    return { evict, count, bytes,
      capCount, capBytes };
  }
  /* Portao da fila silenciosa: qualquer motivo fecha e o
     app reagenda (nunca avisa). Economia = saveData ou
     bateria baixa detectavel; stream/video carregando =
     o usuario esta esperando midia, download espera. */
  function smartGate(ctx) {
    const c = ctx || {};
    const reason = !c.enabled ? 'off'
      : c.anon ? 'anon'
      : c.hidden ? 'hidden'
      : c.offline ? 'offline'
      : c.weak ? 'weak'
      : c.slowNet ? 'slow-net'
      : c.saveData ? 'save-data'
      : c.metered ? 'metered'
      : c.lowDisk ? 'low-disk'
      : c.batteryLow ? 'battery'
      : c.streamLoading ? 'stream-loading'
      : c.videoLoading ? 'video-loading'
      : c.manualBusy ? 'manual-busy'
      : c.precacheBusy ? 'precache-busy'
      : '';
    return { ok: !reason, reason };
  }
  /* Audio estavel = tocando com buffer confortavel (ou
     local, ou pausado ja carregado sem intencao de tocar):
     so entao detectar/pre-aquecer o videoclipe. */
  function audioStable(ctx) {
    const c = ctx || {};
    if (c.pausedLoaded) return true;
    if (!c.playing) return false;
    if (num(c.readyState) < 3) return false;
    return !!c.local || num(c.readyState) >= 4
      || num(c.bufferedAhead) >= 4;
  }
  /* Pre-carga do clipe: janela oculta, player minimizado,
     seguidor e sem rede bloqueiam sempre; internet fraca,
     economia e pressao de memoria bloqueiam a pre-carga
     automatica (clipe pedido explicitamente passa, com a
     qualidade ja limitada pelo modo internet fraca). */
  function clipPreloadGate(ctx) {
    const c = ctx || {};
    const hard = c.hidden ? 'hidden'
      : c.minimized ? 'minimized'
      : c.follower ? 'follower'
      : c.offline ? 'offline' : '';
    if (hard) return { ok: false, reason: hard };
    if (!c.explicit) {
      const soft = c.weak ? 'weak'
        : c.saveData ? 'save-data'
        : c.memoryLow ? 'memory' : '';
      if (soft) return { ok: false, reason: soft };
    }
    return { ok: true, reason: '' };
  }


  /* ---------- TV ao vivo de addons Stremio ----------
     Catalogo tv/channel de qualquer addon instalado (inclusive
     filme/serie com TV, ex.: FrostStream). Extras do protocolo:
     skip/search/genre/date. Puro e testavel; rede fica no app. */
  const addonTvType = type => ['tv', 'channel', 'channels',
    'live', 'livetv', 'tvchannels', 'television'].includes(
    String(type || '').trim().toLowerCase()
      .replace(/[\s_-]+/g, ''));
  /* Id no caminho: ':' literal (addon casa a rota assim;
     %3A quebrava), id ja codificado nao dobra. */
  function addonEncId(value) {
    let id = String(value == null ? '' : value).trim();
    try { id = decodeURIComponent(id); } catch (e) {}
    return id.split(':').map(encodeURIComponent).join(':');
  }
  function addonTvCatalogUrl(base, type, id, extras) {
    const clean = cleanAddonBase(base);
    let out = clean + '/catalog/' + addonEncId(type || '')
      + '/' + addonEncId(id || '');
    const pairs = Object.entries(extras || {})
      .filter(([k, v]) => k && v != null && String(v) !== '');
    if (pairs.length) out += '/' + pairs.map(([k, v]) =>
      encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
      .join('&');
    return out + '.json';
  }
  function addonTvExtraDefs(catalog) {
    const defs = new Map();
    const optVal = o => {
      if (o && typeof o === 'object')
        return String(o.value || o.id || o.name || '');
      return String(o == null ? '' : o);
    };
    const add = raw => {
      const name = typeof raw === 'string' ? raw
        : raw && raw.name;
      if (!name) return;
      const prev = defs.get(String(name));
      const options = raw && Array.isArray(raw.options)
        ? raw.options.map(optVal).filter(Boolean) : [];
      defs.set(String(name), {
        name: String(name),
        required: !!((raw && raw.isRequired)
          || (prev && prev.required)),
        options: options.length ? options
          : (prev ? prev.options : []),
      });
    };
    ((catalog && catalog.extra) || []).forEach(add);
    ((catalog && catalog.extraSupported) || []).forEach(add);
    const genres = catalog && Array.isArray(catalog.genres)
      ? catalog.genres.map(optVal).filter(Boolean) : [];
    if (genres.length) {
      const prev = defs.get('genre');
      defs.set('genre', { name: 'genre',
        required: !!(prev && prev.required),
        options: prev && prev.options.length
          ? prev.options : genres });
    }
    return defs;
  }
  /* Metas do catalogo em qualquer formato conhecido. */
  function addonTvMetas(data) {
    const pick = o => o && (o.metasDetailed || o.metas
      || o.channels || o.items || o.results);
    const metas = pick(data) || pick(data && data.data);
    return Array.isArray(metas) ? metas : [];
  }
  /* Streams da resposta em qualquer formato conhecido:
     {streams}, {stream}, {data:{...}}, lista crua ou
     objeto com url/externalUrl. */
  function addonStreamsOf(data) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    if (Array.isArray(data.streams)) return data.streams;
    if (data.stream && typeof data.stream === 'object')
      return [data.stream];
    if (data.data) return addonStreamsOf(data.data);
    if (data.url || data.externalUrl) return [data];
    return [];
  }
  function addonTvNextSkip(skip, pageSize, added, supportsSkip,
      maxItems) {
    if (!supportsSkip || !(pageSize > 0)) return -1;
    const next = Math.max(0, Number(skip) || 0) + pageSize;
    return next >= Math.max(1, Number(maxItems) || 1) ? -1 : next;
  }
  /* Ordem de tentativa pra stream/meta de canal: o tipo
     do catalogo primeiro, depois tv/channel (addon nem
     sempre declara o mesmo tipo no catalogo e no stream;
     ex.: catalogo channel, stream tv). Sem repetir. */
  function addonStreamAttempts(type, id, extraTypes) {
    const out = [], seen = new Set();
    [type].concat(Array.isArray(extraTypes) ? extraTypes : [])
      .concat(['tv', 'channel']).forEach(t => {
      const tt = String(t || '').trim();
      if (!tt || seen.has(tt)) return;
      seen.add(tt);
      out.push({ type: tt, id: String(id || '') });
    });
    return out;
  }
  /* Streams embutidas no meta (ou na previa do catalogo):
     meta.streams e meta.videos[].streams/url, mais os ids
     de videos que nao sao grade de programacao (sem
     horario) pra tentar /stream com eles. Video com
     start/end e EPG, nao fonte: nao vira tentativa. */
  function addonMetaStreams(payload) {
    const meta = payload && typeof payload === 'object'
      ? (payload.meta && typeof payload.meta === 'object'
        ? payload.meta : payload) : {};
    const streams = [], videoIds = [];
    const pushStream = st => {
      if (st && typeof st === 'object'
          && (st.url || st.externalUrl)) streams.push(st);
    };
    (Array.isArray(meta.streams) ? meta.streams : [])
      .forEach(pushStream);
    (Array.isArray(meta.videos) ? meta.videos : [])
      .forEach(v => {
        if (!v || typeof v !== 'object') return;
        (Array.isArray(v.streams) ? v.streams : [])
          .forEach(pushStream);
        if (v.stream && typeof v.stream === 'object')
          pushStream(v.stream);
        if (v.url || v.externalUrl) pushStream(v);
        const timed = v.startTime || v.endTime || v.start
          || v.end || v.startsAt || v.endsAt;
        if (!timed && v.id && videoIds.length < 3
            && !videoIds.includes(String(v.id)))
          videoIds.push(String(v.id));
      });
    return { streams, videoIds };
  }
  function addonTvStreamRank(url, label) {
    const u = String(url || '').toLowerCase();
    const x = String(label || '').toLowerCase();
    if (!/^https?:\/\//.test(u)) return 99;
    /* HLS primeiro; sem extensao logo depois (proxy de
       addon costuma esconder o .m3u8 e o player fareja);
       arquivo em seguida; DASH por ultimo (PC nao toca,
       so entra se nao houver outra fonte). */
    const kind = streamKind(u, x);
    let rank = kind === 'hls' ? 0 : kind === 'unknown' ? 2
      : kind === 'file' ? 4 : kind === 'mkv' ? 6 : 10;
    if (/4k|2160|1080|fhd/.test(x)) rank -= 1;
    if (/backup|reserva/.test(x)) rank += 2;
    return rank;
  }
  /* Aviso final honesto quando nenhuma fonte tocou: DASH
     e DRM nao sao "tenta de novo", sao limite do PC. */
  function sourceFailMessage(sources) {
    const list = Array.isArray(sources) ? sources : [];
    const reasons = list.map(s => (s && s.failReason) || '');
    if (list.length && reasons.every(r => r === 'drm'))
      return 'Este canal é protegido por DRM e o PC não '
        + 'consegue abrir esse tipo de proteção. '
        + 'Tenta outro canal ou outra fonte.';
    if (list.length
        && reasons.every(r => r === 'dash' || r === 'drm'))
      return 'Este canal só veio em formato DASH/protegido, '
        + 'que o PC ainda não toca. Tenta outro canal '
        + 'ou outra fonte.';
    if (reasons.includes('rd-downloading'))
      return 'Ainda baixando no Real-Debrid: o arquivo '
        + 'não terminou de baixar lá. Espera um pouco e '
        + 'tenta de novo, ou escolhe outra fonte na lista '
        + 'acima.';
    if (reasons.includes('drm') || reasons.includes('dash'))
      return 'Nenhuma fonte tocou aqui (alguma era '
        + 'DASH/protegida, que o PC não abre). '
        + 'Tenta outra na lista acima.';
    if (reasons.includes('mkv'))
      return 'Nenhuma fonte tocou aqui. A fonte MKV/HEVC '
        + 'precisa do ffmpeg instalado no PC pra converter '
        + 'na hora; sem ele, escolhe uma fonte MP4/HLS '
        + 'na lista acima.';
    return 'Nenhuma fonte tocou aqui. Tenta outra na lista '
      + 'acima.';
  }
  function addonTvPrograms(meta, nowMs) {
    if (!meta || typeof meta !== 'object') return [];
    const raw = meta.videos || meta.programs || meta.programmes
      || meta.epg || meta.timeline || meta.timelines || [];
    return cleanPrograms(Array.isArray(raw) ? raw : [], nowMs);
  }

  /* ---------- TV ao vivo: um canal, varias fontes ----------
     Mesmo canal de fontes diferentes aparece uma vez; as
     copias viram reservas testadas em ordem ao apertar.
     Destaque mistura emissoras, noticias, esportes, filmes,
     infantil, musica e variedades sem repetir card. */
  const TV_ALIAS = { 'tv globo brasilia': 'globo',
    'globo hd': 'globo', 'rede globo': 'globo',
    'record tv': 'record', 'tv record': 'record',
    'rede record': 'record', 'sbt tv': 'sbt',
    'rede sbt': 'sbt', 'band tv': 'band',
    'rede bandeirantes': 'band', 'tv bandeirantes': 'band',
    'rede tv': 'redetv', 'tv cultura': 'cultura',
    'cnn brazil': 'cnn brasil', 'band news': 'bandnews',
    'band sports': 'bandsports', 'sport tv': 'sportv' };
  function tvChannelKey(title) {
    let x = normWord(title || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\((br|brasil|brazil|\d{3,4}p|hd|fhd|uhd|4k|sd)\)/g, ' ')
      .replace(/\(substituto[^)]*\)/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ').trim()
      .replace(/^\d{3,5} /, '');
    let changed = true;
    while (changed) {
      changed = false;
      for (const suf of [' hd', ' fhd', ' uhd', ' 4k', ' sd',
          ' ao vivo', ' live', ' brasil', ' brazil', ' br']) {
        if (x.endsWith(suf) && x.length > suf.length + 2) {
          if ((suf === ' brasil' || suf === ' brazil')
              && ['tv brasil', 'cnn brasil', 'cnn brazil']
                .includes(x)) continue;
          x = x.slice(0, -suf.length).trim();
          changed = true;
        }
      }
    }
    return TV_ALIAS[x] || x;
  }
  function tvSourceRank(chan, dead) {
    const s = normWord((chan && chan.source) || '');
    let rank = s.startsWith('samsung') ? 0
      : s.startsWith('lg channels') ? 10
      : s.startsWith('pluto') ? 20
      : s.startsWith('minha lista') ? 30
      : (chan && chan.addonBase) ? 40
      : s.startsWith('mais canais') ? 50
      : s.includes('iptv org') || s === 'brasil'
        || s === 'portugues' || s === 'portugal' ? 60 : 70;
    const u = String((chan && chan.url) || '').toLowerCase();
    if (u.startsWith('http://')) rank += 5;
    if (!u.includes('.m3u8') && u.startsWith('http')) rank += 2;
    if (dead) rank += 1000;
    return rank;
  }
  function tvHealthRank(result) {
    if (result === 'ok' || result === 'ok-direct') return 0;
    if (['http-404', 'http-410', 'empty', 'not-hls']
        .includes(result)) return 3;
    if (result === 'http-403' || result === 'http-400') return 2;
    return 1;
  }
  const tvConfirmedDead = (a, b) =>
    tvHealthRank(a) === 3 && tvHealthRank(b) === 3;
  /* Agrupa copias; opts: deadUrls (Set), favKeys (Set de
     channelKey). Canal so sai se todas as fontes mortas e
     nao for favorito. Representante completa logo/EPG/grupo
     com o que outra copia tiver. */
  function groupTvChannels(chans, opts) {
    const o = opts || {};
    const deadUrls = o.deadUrls || new Set();
    const favKeys = o.favKeys || new Set();
    const groups = new Map(), seenUrls = new Set();
    (chans || []).forEach(it => {
      if (!it || !it.name || !it.url) return;
      [it].concat(it.alts || []).forEach(c => {
        if (!c || !c.url || seenUrls.has(c.url)) return;
        seenUrls.add(c.url);
        const key = tvChannelKey(c.name) || normWord(c.name);
        if (!groups.has(key)) groups.set(key, []);
        const copy = Object.assign({}, c);
        delete copy.alts;
        copy.source = String(copy.source || '')
          .replace(/ · \d+ fontes/g, '')
          .replace(' · offline?', '');
        groups.get(key).push(copy);
      });
    });
    const out = [];
    groups.forEach((g, key) => {
      const fav = favKeys.has(key);
      g.sort((a, b) => tvSourceRank(a, deadUrls.has(a.url))
        - tvSourceRank(b, deadUrls.has(b.url)));
      const hasAlive = g.some(c => !deadUrls.has(c.url));
      let usable = g.filter(c =>
        !(deadUrls.has(c.url) && (g.length > 1 && hasAlive)));
      if (!usable.length) usable = [g[0]];
      const allDead = usable.every(c => deadUrls.has(c.url));
      if (allDead && !fav && o.hideDead !== false) return;
      const rep = Object.assign({}, usable[0]);
      usable.forEach(c => {
        if (!rep.logo && c.logo) rep.logo = c.logo;
        if (!rep.tvgId && c.tvgId) rep.tvgId = c.tvgId;
        if ((!rep.programs || !rep.programs.length)
            && c.programs && c.programs.length)
          rep.programs = c.programs;
        if (!rep.ageRating && c.ageRating)
          rep.ageRating = c.ageRating;
        if ((!rep.group || rep.group === rep.source)
            && c.group && c.group !== c.source)
          rep.group = c.group;
      });
      if (usable.length > 1) {
        rep.alts = usable.slice(1);
        rep.source = rep.source + ' · ' + usable.length
          + ' fontes';
      } else delete rep.alts;
      if (allDead) rep.source += ' · offline?';
      out.push(rep);
    });
    return out;
  }
  const TV_DESTAQUE_BUCKETS = [
    ['emissoras', 'globo', 'sbt', 'record', 'band', 'redetv',
      'cultura', 'tv brasil', 'gazeta'],
    ['noticias', 'globonews', 'cnn brasil', 'bandnews',
      'jovem pan news', 'record news', 'jovem pan', 'cnn'],
    ['esportes', 'sportv', 'espn', 'bandsports', 'cazetv',
      'premiere', 'sportv 2', 'espn 2', 'fox sports'],
    ['filmes', 'telecine premium', 'megapix', 'tnt', 'space',
      'studio universal', 'sony movies', 'warner channel',
      'axn', 'telecine fun', 'cinemax', 'hbo'],
    ['infantil', 'cartoon network', 'discovery kids',
      'disney channel', 'nickelodeon', 'gloob',
      'tv ra tim bum', 'boomerang', 'disney jr'],
    ['musica', 'mtv', 'music box brazil', 'mix tv', 'vh1',
      'bis', 'mtv live'],
    ['variedades', 'gnt', 'multishow', 'discovery channel',
      'history', 'national geographic', 'animal planet',
      'hgtv', 'food network', 'discovery'],
  ];
  function tvBucketOf(chan) {
    const g = normWord((chan && chan.group) || '');
    if (/infantil|kids|animac|familia/.test(g)) return 'infantil';
    if (/esport|sport/.test(g)) return 'esportes';
    if (/notic|news/.test(g)) return 'noticias';
    if (/music/.test(g)) return 'musica';
    if (/filme|movie|serie/.test(g)) return 'filmes';
    const key = tvChannelKey(chan && chan.name);
    for (const bucket of TV_DESTAQUE_BUCKETS)
      for (let i = 1; i < bucket.length; i++)
        if (key === bucket[i] || key.startsWith(bucket[i] + ' '))
          return bucket[0];
    if (/geral|general/.test(g)) return 'emissoras';
    return 'variedades';
  }
  function tvDestaque(chans, cap, excludeKeys) {
    const excluded = excludeKeys || new Set();
    const byBucket = new Map(
      TV_DESTAQUE_BUCKETS.map(b => [b[0], []]));
    const seen = new Set();
    (chans || []).forEach((c, i) => {
      const key = tvChannelKey(c && c.name);
      if (!key || excluded.has(key) || seen.has(key)) return;
      seen.add(key);
      byBucket.get(tvBucketOf(c)).push({ c, i, key });
    });
    byBucket.forEach((list, bucket) => {
      const prefs = TV_DESTAQUE_BUCKETS
        .find(b => b[0] === bucket).slice(1);
      const rank = key => {
        const exact = prefs.indexOf(key);
        if (exact >= 0) return exact;
        const at = prefs.findIndex(p =>
          key.startsWith(p + ' '));
        return at < 0 ? 100 : 50 + at;
      };
      list.sort((a, b) => rank(a.key) - rank(b.key)
        || a.i - b.i);
    });
    const out = [];
    let progressed = true;
    while (out.length < cap && progressed) {
      progressed = false;
      for (const list of byBucket.values()) {
        if (out.length >= cap) break;
        if (list.length) {
          out.push(list.shift().c);
          progressed = true;
        }
      }
    }
    return out;
  }

  /* ---------- legenda externa (SRT/VTT/ASS) ----------
     Parser linear com teto: fracao escala pra ms, VTT sem
     hora e com configuracao casa, NOTE/STYLE fora, tags
     fora. Antes o PC nem buscava legenda externa. */
  const SUB_MAX_CUES = 20000;
  function subtitleTime(raw) {
    const m = String(raw || '').trim()
      .match(/^(?:(\d+):)?(\d{1,3}):(\d{2})(?:[,.](\d{1,3}))?$/);
    if (!m) return -1;
    const h = Number(m[1] || 0), min = Number(m[2]),
      sec = Number(m[3]);
    if (min > 599 || sec > 59) return -1;
    const ms = Number(((m[4] || '0') + '000').slice(0, 3));
    return ((h * 60 + min) * 60 + sec) * 1000 + ms;
  }
  function subtitleCleanText(raw) {
    const x = String(raw || '')
      .replace(/\\N/g, '\n').replace(/\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .replace(/\{[^}]*\}/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    return x.split('\n').map(l => l.trim().replace(/\s+/g, ' '))
      .filter(Boolean).slice(0, 4).join('\n').slice(0, 500);
  }
  function parseSubtitles(raw) {
    const out = [];
    if (!raw) return out;
    const text = String(raw).replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n').replace(/^\uFEFF/, '');
    const add = (start, end, body) => {
      if (out.length >= SUB_MAX_CUES || start < 0) return;
      const clean = subtitleCleanText(body);
      if (!clean) return;
      if (end <= start) end = start + 2000;
      if (end - start > 30000) end = start + 30000;
      out.push({ start, end, text: clean });
    };
    if (/\[Events\]/i.test(text) || /dialogue:/i.test(text)) {
      text.split('\n').forEach(line => {
        const t = line.trim();
        if (!/^dialogue:/i.test(t)) return;
        const parts = t.slice(9).split(',');
        if (parts.length < 10) return;
        add(subtitleTime(parts[1]), subtitleTime(parts[2]),
          parts.slice(9).join(','));
      });
    } else {
      let start = -1, end = -1, body = [], skipping = false;
      const flush = () => {
        if (start >= 0) add(start, end, body.join('\n'));
        start = -1; end = -1; body = []; skipping = false;
      };
      text.split('\n').concat(['']).forEach(line => {
        const t = line.trim();
        const arrow = t.indexOf('-->');
        if (arrow > 0) {
          flush();
          const sides = t.split('-->');
          start = subtitleTime(sides[0]);
          end = subtitleTime(
            (sides[1] || '').trim().split(/\s+/)[0]);
          if (start < 0) { start = -1; end = -1; }
          return;
        }
        if (!t) { flush(); return; }
        if (start < 0) {
          if (/^(WEBVTT|NOTE\b|STYLE|REGION)/i.test(t))
            skipping = true;
          return;
        }
        if (!skipping) body.push(line);
      });
    }
    out.sort((a, b) => a.start - b.start);
    return out.filter((c, i) => i === 0
      || c.start !== out[i - 1].start
      || c.text !== out[i - 1].text);
  }
  function subtitleCueAt(cues, posMs) {
    if (!cues || !cues.length || posMs < 0) return '';
    let lo = 0, hi = cues.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= posMs) { idx = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (idx < 0) return '';
    const lines = [];
    for (let i = Math.max(0, idx - 3); i <= idx; i++) {
      const c = cues[i];
      if (posMs >= c.start && posMs <= c.end
          && !lines.includes(c.text)) lines.push(c.text);
    }
    return lines.join('\n');
  }
  function subtitleLangGroup(lang) {
    const x = String(lang || '').trim().toLowerCase();
    if (['pob', 'pt-br', 'pb', 'por-br'].includes(x)) return 'pob';
    if (['por', 'pt', 'pt-pt'].includes(x)) return 'por';
    if (['eng', 'en'].includes(x)) return 'eng';
    return '';
  }
  /* Bytes -> texto com BOM/charset declarado; TextDecoder
     existe no Electron e no Node dos testes. */
  function decodeSubtitleBytes(bytes, declared) {
    if (!bytes || !bytes.length) return '';
    const b = bytes instanceof Uint8Array
      ? bytes : new Uint8Array(bytes);
    const dec = label => {
      try { return new TextDecoder(label).decode(b); }
      catch (e) { return null; }
    };
    if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB
        && b[2] === 0xBF)
      return dec('utf-8').replace(/^\uFEFF/, '');
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE)
      return dec('utf-16le') || '';
    if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF)
      return dec('utf-16be') || '';
    const want = String(declared || '').toUpperCase();
    let label = 'utf-8';
    if (/1252|8859|LATIN|ANSI/.test(want)) label = 'windows-1252';
    else if (/1250/.test(want)) label = 'windows-1250';
    else if (/1251/.test(want)) label = 'windows-1251';
    else if (/UTF-16/.test(want)) label = 'utf-16le';
    const s = dec(label) || '';
    if (label === 'utf-8' && s.length) {
      const bad = (s.match(/\uFFFD/g) || []).length / s.length;
      if (bad > 0.01) {
        const alt = dec('windows-1252') || '';
        const altBad = alt.length
          ? (alt.match(/\uFFFD/g) || []).length / alt.length : 1;
        if (altBad < bad) return alt;
      }
    }
    return s;
  }

  /* ---------- Bloco 4: EPG da TV ao vivo ----------
     Programacao so quando a fonte entrega: timeline da
     Pluto, campos epg/programs/guide no canal ou guia
     XMLTV declarado pela lista (url-tvg/x-tvg-url, buscado
     pelo app). Sem fonte, fallback limpo e honesto: nunca
     inventa horario nem titulo. Infantil: canal so
     Infantil/Familia e programa fora da idade/genero nao
     mostra titulo. Nada aqui guarda URL de canal/guia. */
  const EPG_KIDS_GROUPS = ['infantil', 'familia'];
  function epgChannelAllowed(channel, profile) {
    if (!channel || !channel.name) return false;
    if (!profile || !profile.kids) return true;
    return EPG_KIDS_GROUPS.includes(
      normWord(channel.group || ''));
  }
  function parseEpgTime(value) {
    if (value == null || value === '') return 0;
    if (typeof value === 'number' && Number.isFinite(value))
      return value > 1e11 ? Math.round(value)
        : Math.round(value * 1000);
    const s = String(value).trim();
    if (/^\d{10,13}$/.test(s)) return parseEpgTime(Number(s));
    /* XMLTV: 20261221193000 -0300 (segundos opcionais). */
    const x = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{2}:?\d{2}|Z)?$/);
    if (x) {
      const base = Date.UTC(Number(x[1]), Number(x[2]) - 1,
        Number(x[3]), Number(x[4]), Number(x[5]),
        Number(x[6] || 0));
      if (!x[7] || x[7] === 'Z') return base;
      const off = x[7].replace(':', '');
      const sign = off[0] === '-' ? -1 : 1;
      const mins = sign * (Number(off.slice(1, 3)) * 60
        + Number(off.slice(3, 5)));
      return base - mins * 60000;
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  function epgGenres(raw) {
    const list = Array.isArray(raw) ? raw
      : String(raw || '').split(/[,;/]/);
    return list.map(g => cleanShareText(g, 40))
      .filter(Boolean).slice(0, 6);
  }
  function normalizeProgram(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const ep = raw.episode && typeof raw.episode === 'object'
      ? raw.episode : {};
    const title = cleanShareText(raw.title || raw.name
      || ep.title || ep.name || '', 140);
    const start = parseEpgTime(raw.start != null ? raw.start
      : raw.startTime != null ? raw.startTime
        : raw.begin != null ? raw.begin : raw.from);
    if (!title || !start) return null;
    let stop = parseEpgTime(raw.stop != null ? raw.stop
      : raw.end != null ? raw.end
        : raw.stopTime != null ? raw.stopTime
          : raw.endTime != null ? raw.endTime : raw.to);
    if (stop && stop <= start) stop = 0;
    const rating = raw.rating != null ? raw.rating
      : raw.ageRating != null ? raw.ageRating
        : ep.rating != null ? ep.rating : '';
    return { title,
      subtitle: cleanShareText(raw.subtitle
        || raw.subTitle || ep.subtitle || '', 140),
      desc: cleanShareText(raw.desc || raw.description
        || ep.description || '', 280),
      start, stop,
      rating: cleanShareText(rating, 24),
      genres: epgGenres(raw.genres || raw.genre
        || raw.category || raw.categories
        || ep.genre || ep.genres) };
  }
  function cleanPrograms(list, nowMs) {
    const now = Number(nowMs) || 0;
    const seen = new Set(), out = [];
    (Array.isArray(list) ? list : []).forEach(raw => {
      const p = normalizeProgram(raw);
      if (!p) return;
      /* Janela util: ontem nao interessa, semana que vem
         nao cabe na grade de agora. */
      if (now && ((p.stop && p.stop < now - 3600000)
          || p.start > now + 48 * 3600000)) return;
      const key = p.start + '|' + normText(p.title);
      if (seen.has(key)) return;
      seen.add(key); out.push(p);
    });
    out.sort((a, b) => a.start - b.start);
    /* Sem stop conhecido: vale ate o proximo comecar. */
    out.forEach((p, i) => {
      if (!p.stop && out[i + 1]) p.stop = out[i + 1].start;
    });
    return out.slice(0, 120);
  }
  function programsFromChannel(channel) {
    if (!channel || typeof channel !== 'object') return [];
    const raw = channel.epg || channel.programs
      || channel.programmes || channel.timelines
      || channel.timeline || channel.guide || [];
    return cleanPrograms(Array.isArray(raw) ? raw : []);
  }
  const xmlDecode = s => String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) =>
      String.fromCharCode(Number(n) || 32))
    .replace(/&amp;/g, '&').trim();
  const xmlAttr = (attrs, name) => {
    const m = String(attrs || '').match(
      new RegExp(name + '\\s*=\\s*"([^"]*)"'));
    return m ? xmlDecode(m[1]) : '';
  };
  const xmlChild = (body, name) => {
    const m = String(body || '').match(new RegExp(
      '<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>'));
    return m ? xmlDecode(m[1].replace(/<[^>]+>/g, ' ')) : '';
  };
  /* XMLTV declarado pela lista: so os canais pedidos (ou
     todos, com teto), janela de 48h, texto com teto de
     tamanho. Devolve mapa idDoGuia -> programas limpos. */
  function parseXmltv(text, opts) {
    const o = opts || {};
    const now = Number(o.nowMs) || Date.now();
    const wanted = Array.isArray(o.channelIds)
      && o.channelIds.length
      ? new Set(o.channelIds.map(String)) : null;
    const src = String(text || '').slice(0, 8 * 1024 * 1024);
    const byId = {};
    const re = /<programme\s+([^>]*)>([\s\S]*?)<\/programme>/g;
    let m, total = 0;
    while ((m = re.exec(src)) && total < 4000) {
      const channelId = xmlAttr(m[1], 'channel');
      if (!channelId || (wanted && !wanted.has(channelId)))
        continue;
      const ratingBody = (m[2].match(
        /<rating(?:\s[^>]*)?>([\s\S]*?)<\/rating>/) || [])[1]
        || '';
      const p = normalizeProgram({
        title: xmlChild(m[2], 'title'),
        subtitle: xmlChild(m[2], 'sub-title'),
        desc: xmlChild(m[2], 'desc'),
        start: xmlAttr(m[1], 'start'),
        stop: xmlAttr(m[1], 'stop'),
        rating: xmlChild(ratingBody, 'value')
          || xmlDecode(ratingBody.replace(/<[^>]+>/g, ' ')),
        genres: [...m[2].matchAll(
          /<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/g)]
          .map(x => xmlDecode(x[1])),
      });
      if (!p) continue;
      if ((p.stop && p.stop < now - 3600000)
          || p.start > now + 48 * 3600000) continue;
      (byId[channelId] = byId[channelId] || []).push(p);
      total++;
    }
    Object.keys(byId).forEach(id => {
      byId[id] = cleanPrograms(byId[id], now);
    });
    return byId;
  }
  function epgProgramAllowed(program, channel, profile) {
    if (!profile || !profile.kids) return true;
    if (!epgChannelAllowed(channel, profile)) return false;
    if (!program) return false;
    const cap = kidsMaxAge(profile);
    const age = parseAgeRating(program.rating || program);
    if (age != null) return age <= cap;
    const genres = (program.genres || []).map(normWord);
    if (genres.some(g => KIDS_BLOCKED_GENRES.has(g)))
      return false;
    if (genres.some(g => KIDS_SAFE_GENRES.has(g)))
      return true;
    /* Sem classificacao nem genero: vale o grupo do canal
       (Infantil/Familia ja conferido acima), nao inventa
       liberacao pra canal de outro grupo. */
    return true;
  }
  const epgClock = ms => {
    const d = new Date(Number(ms) || 0);
    return String(d.getHours()).padStart(2, '0') + ':'
      + String(d.getMinutes()).padStart(2, '0');
  };
  /* Grade de um canal: agora/proximos ou fallback. source
     pode ser lista de programas, mapa do XMLTV ou o proprio
     canal com programas embutidos. */
  function epgForChannel(channel, source, nowMs, profile) {
    const now = Number(nowMs) || Date.now();
    const fallback = { state: 'none', now: null, next: null,
      upcoming: [], progress: null,
      label: 'Sem programação desta fonte' };
    if (!channel || !channel.name) return fallback;
    if (!epgChannelAllowed(channel, profile))
      return Object.assign({}, fallback,
        { state: 'blocked',
          label: 'Fora do perfil infantil' });
    let list = [];
    if (Array.isArray(source)) list = source;
    else if (source && typeof source === 'object') {
      const keys = [channel.tvgId, channel.epgId,
        channel.id, channel.name].filter(Boolean)
        .map(String);
      for (const k of keys)
        if (Array.isArray(source[k])) { list = source[k]; break; }
    }
    if (!list.length) list = programsFromChannel(channel);
    const programs = cleanPrograms(list, now)
      .filter(p => !p.stop || p.stop > now);
    if (!programs.length) return fallback;
    const visible = programs.filter(p =>
      epgProgramAllowed(p, channel, profile));
    if (!visible.length)
      return Object.assign({}, fallback,
        { state: 'blocked',
          label: 'Programação fora do perfil infantil' });
    const current = visible.find(p => p.start <= now
      && (!p.stop || p.stop > now)) || null;
    const upcoming = visible.filter(p => p.start > now)
      .slice(0, 4);
    const progress = current && current.stop > current.start
      ? Math.max(0, Math.min(1,
          (now - current.start)
            / (current.stop - current.start)))
      : null;
    const withClock = p => p ? Object.assign({}, p, {
      startLabel: epgClock(p.start),
      stopLabel: p.stop ? epgClock(p.stop) : '' }) : null;
    return {
      state: current ? 'now' : 'upcoming',
      now: withClock(current),
      next: withClock(upcoming[0] || null),
      upcoming: upcoming.map(withClock),
      progress,
      label: current
        ? 'Agora: ' + current.title
        : 'A seguir às ' + epgClock(upcoming[0].start)
          + ': ' + upcoming[0].title,
    };
  }

  /* ---------- Bloco 4: temas por perfil ----------
     Skin/cor/densidade/texto guardados por perfil neste PC
     (pc_theme_<perfil>, namespace da conta). Sem escolha do
     perfil, vale a skin sincronizada antiga como ponto de
     partida. Infantil manda por cima de tudo enquanto ativo
     e nao apaga a escolha guardada do perfil. So variaveis
     CSS: sem blur/backdrop, sem custo por frame. */
  const THEME_DENSITIES = ['comfortable', 'compact'];
  const THEME_TEXTS = ['normal', 'large'];
  function cleanTheme(raw, legacy) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const old = legacy && typeof legacy === 'object'
      ? legacy : {};
    const pick = (v, fallback, max) => {
      const n = Number(v);
      return Number.isFinite(n) && v !== '' && v != null
        ? Math.max(0, Math.min(max, Math.round(n)))
        : Math.max(0, Math.min(max,
            Math.round(Number(fallback) || 0)));
    };
    return {
      skin: pick(o.skin, old.skin, 3),
      accent: pick(o.accent, old.accent, 5),
      density: THEME_DENSITIES.includes(o.density)
        ? o.density : 'comfortable',
      text: THEME_TEXTS.includes(o.text) ? o.text : 'normal',
    };
  }
  function resolveTheme(stored, legacy, profile) {
    const theme = cleanTheme(stored, legacy);
    const kids = !!(profile && profile.kids);
    return Object.assign({}, theme, {
      kids,
      effectiveSkin: kids ? 'kids' : String(theme.skin),
      effectiveAccent: kids ? 'kids' : theme.accent,
      effectiveDensity: kids ? 'comfortable' : theme.density,
      effectiveText: kids ? 'large' : theme.text,
    });
  }

  /* ---------- Bloco 4: musica no infantil + controle ----
     Faixa so entra no infantil com sinal positivo seguro
     (classificacao dentro da idade, genero Infantil/
     Familia ou kidsSafe da fonte) e nunca explicita: sem
     sinal, fica fora, igual titulo sem genero conhecido. */
  const KIDS_MUSIC_GENRES = new Set(['kids', 'infantil',
    'family', 'familia', 'children', 'criancas']);
  function kidsMusicAllowed(track, profile) {
    if (!profile || !profile.kids) return true;
    if (!track || typeof track !== 'object') return false;
    if (track.explicit === true || track.isExplicit === true)
      return false;
    const age = parseAgeRating(track);
    if (age != null) return age <= kidsMaxAge(profile);
    if (track.kidsSafe === true) return true;
    const genres = (Array.isArray(track.genres)
      ? track.genres
      : String(track.genre || track.genres || '')
          .split(',')).map(normWord).filter(Boolean);
    if (genres.some(g => KIDS_BLOCKED_GENRES.has(g)))
      return false;
    return genres.some(g => KIDS_MUSIC_GENRES.has(g));
  }
  const REMOTE_COMMAND_TYPES = ['play', 'pause', 'toggle',
    'next', 'prev', 'seek', 'shuffle', 'repeat', 'infinity',
    'select', 'playSong', 'queue', 'queueAdd',
    'queueRemove', 'queueMove', 'queueClearUpcoming',
    'queueShuffle', 'volume', 'castVideo'];
  function remotePayloadSongs(cmd) {
    const p = (cmd && cmd.payload) || {};
    const out = [];
    const add = s => { if (s && typeof s === 'object') out.push(s); };
    add(p.song);
    (Array.isArray(p.songs) ? p.songs : []).forEach(add);
    (Array.isArray(p.queue) ? p.queue : []).forEach(add);
    if (p.queue && Array.isArray(p.queue.songs))
      p.queue.songs.forEach(add);
    return out;
  }
  /* Decisao pura de comando remoto (receber do celular ou
     mandar do PC), sem schema novo: perfil do comando tem
     que ser o ativo e, no infantil, comando que toca/troca
     pra faixa sem sinal seguro e bloqueado (com ack, sem
     aplicar). Pausar/volume/remover da fila sempre pode:
     nao introduzem conteudo novo. */
  function remoteCommandDecision(cmd, ctx) {
    const c = ctx || {};
    const profile = c.profile || null;
    const type = String((cmd && cmd.type) || '');
    if (!REMOTE_COMMAND_TYPES.includes(type))
      return { ok: false, reason: 'unknown', ack: true };
    if (cmd && cmd.profileId && c.profileId
        && String(cmd.profileId) !== String(c.profileId))
      return { ok: false, reason: 'profile', ack: true };
    if (!profile || !profile.kids)
      return { ok: true, reason: 'adult', ack: false };
    const queue = Array.isArray(c.queue) ? c.queue : [];
    const index = Number.isFinite(Number(c.index))
      ? Number(c.index) : -1;
    const currentOk = kidsMusicAllowed(c.current, profile);
    const allOk = list => list.length > 0
      && list.every(s => kidsMusicAllowed(s, profile));
    const p = (cmd && cmd.payload) || {};
    let ok = false;
    if (['pause', 'volume', 'queueRemove', 'queueMove',
      'queueClearUpcoming'].includes(type)) ok = true;
    else if (type === 'seek' || type === 'play'
        || type === 'toggle') ok = currentOk;
    else if (type === 'next' || type === 'prev') {
      const count = Math.max(1, Math.min(20,
        Number(p.count) || 1));
      const target = queue[index
        + (type === 'next' ? count : -count)];
      ok = kidsMusicAllowed(target, profile);
    } else if (['select', 'playSong', 'queue',
        'queueAdd'].includes(type))
      ok = allOk(remotePayloadSongs(cmd));
    else if (type === 'queueShuffle') ok = allOk(queue);
    else if (type === 'shuffle')
      ok = p.shuffle === false || allOk(queue);
    else if (type === 'repeat')
      ok = Number(p.repeat) === 0 || currentOk;
    else if (type === 'infinity') ok = p.enabled === false;
    else if (type === 'castVideo')
      /* Titulo recebido: mesma regra do player infantil
         (idade/genero do item do payload allowlist). */
      ok = castPayloadClean(p)
        && kidsAllowed(p.item, kidsMaxAge(profile));
    return { ok, reason: ok ? 'kids-ok' : 'kids-blocked',
      ack: !ok };
  }

  /* ---------- Bloco 4: importar playlist por link -------
     So link publico https de Spotify (playlist/album) e
     YouTube/YouTube Music (playlist?list=). Sem token de
     terceiro, sem login, sem URL arbitraria: o app busca
     so o endereco publico fixo do plano (embed do Spotify,
     feed/colecao do YouTube) e, se a fonte nao entregar,
     o caminho manual CSV/JSON/M3U colado resolve. Link
     local/privado/com credencial/malformado e recusado
     aqui, antes de qualquer rede. */
  const IMPORT_MAX_TRACKS = 300;
  function importHostPrivate(host) {
    const h = String(host || '').toLowerCase()
      .replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h.endsWith('.localhost')
        || h.endsWith('.local') || h.endsWith('.internal'))
      return true;
    const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (v4) {
      const a = Number(v4[1]), b = Number(v4[2]);
      return a === 0 || a === 10 || a === 127
        || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168)
        || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    if (h.includes(':'))
      return h === '::' || h === '::1'
        || /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
    return false;
  }
  function parsePlaylistLink(raw) {
    const fail = reason => ({ ok: false, reason });
    const text = String(raw || '').trim();
    if (!text || text.length > 2048) return fail('empty');
    let u;
    try { u = new URL(text); } catch (e) {
      return fail('malformed');
    }
    if (u.protocol !== 'https:') return fail('not-https');
    if (u.username || u.password) return fail('credentials');
    if (u.port && u.port !== '443') return fail('port');
    const host = u.hostname.toLowerCase();
    if (importHostPrivate(host)) return fail('private');
    const parts = u.pathname.split('/').filter(Boolean)
      .map(x => { try { return decodeURIComponent(x); }
        catch (e) { return x; } });
    if (host === 'open.spotify.com'
        || host === 'play.spotify.com') {
      const clean = parts.filter(p => !/^intl-[a-z-]+$/i.test(p));
      let kind = '', id = '';
      if (clean.length === 2
          && ['playlist', 'album'].includes(clean[0])) {
        kind = clean[0]; id = clean[1];
      } else if (clean.length === 4 && clean[0] === 'user'
          && clean[2] === 'playlist') {
        kind = 'playlist'; id = clean[3];
      } else return fail('spotify-kind');
      if (!/^[A-Za-z0-9]{16,30}$/.test(id))
        return fail('spotify-id');
      return { ok: true, provider: 'spotify', kind, id,
        canonicalUrl: 'https://open.spotify.com/'
          + kind + '/' + id };
    }
    const ytHosts = ['youtube.com', 'www.youtube.com',
      'm.youtube.com', 'music.youtube.com',
      'www.youtube-nocookie.com'];
    if (ytHosts.includes(host) || host === 'youtu.be') {
      const list = u.searchParams.get('list') || '';
      const pathOk = host === 'youtu.be'
        ? parts.length === 1
        : ['playlist', 'watch'].includes(parts[0])
          && parts.length === 1;
      if (!pathOk || !list) return fail('youtube-kind');
      /* WL/LL sao listas privadas da conta, nao publicas. */
      if (['WL', 'LL', 'LM'].includes(list))
        return fail('youtube-private');
      if (!/^[A-Za-z0-9_-]{10,64}$/.test(list))
        return fail('youtube-id');
      return { ok: true, provider: 'youtube',
        kind: 'playlist', id: list,
        canonicalUrl: 'https://music.youtube.com/playlist?list='
          + list };
    }
    return fail('host');
  }
  /* Endereco publico fixo por provedor: o processo
     principal monta a busca so daqui, nunca da URL colada. */
  function playlistFetchPlan(parsed) {
    if (!parsed || !parsed.ok) return null;
    if (parsed.provider === 'spotify')
      return { provider: 'spotify', kind: parsed.kind,
        id: parsed.id,
        url: 'https://open.spotify.com/embed/'
          + parsed.kind + '/' + parsed.id };
    return { provider: 'youtube', kind: 'playlist',
      id: parsed.id,
      url: 'https://www.youtube.com/feeds/videos.xml'
        + '?playlist_id=' + encodeURIComponent(parsed.id) };
  }
  function cleanImportTrack(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const t = raw.track && typeof raw.track === 'object'
      ? raw.track : raw;
    const artists = Array.isArray(t.artists)
      ? t.artists.map(a => typeof a === 'string' ? a
          : (a && a.name) || '').filter(Boolean).join(', ')
      : '';
    const title = cleanShareText(t.title || t.name
      || t.trackName || '', 180);
    const artist = cleanShareText(t.artist || artists
      || t.artistName || t.author || t.subtitle || '', 180);
    if (!title) return null;
    const dur = Number(t.durationSec || t.duration
      || (t.duration_ms ? t.duration_ms / 1000 : 0)
      || (t.durationMs ? t.durationMs / 1000 : 0)) || 0;
    const videoId = /^[A-Za-z0-9_-]{11}$/.test(
      String(t.videoId || '')) ? String(t.videoId) : '';
    return { title, artist,
      album: cleanShareText(
        (t.album && typeof t.album === 'object'
          ? t.album.name : t.album) || '', 180),
      durationSec: dur > 0 && dur < 3600
        ? Math.round(dur) : 0,
      explicit: t.explicit === true || t.isExplicit === true
        ? true
        : t.explicit === false || t.isExplicit === false
          ? false : null,
      genres: epgGenres(t.genres || t.genre),
      kidsSafe: t.kidsSafe === true,
      ageRating: cleanShareText(t.ageRating || t.rating
        || '', 24),
      videoId };
  }
  const importTrackKey = t => normText(
    (t && t.artist) || '') + '|' + normText((t && t.title) || '');
  function dedupeImportTracks(tracks) {
    const seen = new Set(), out = [];
    let duplicates = 0;
    (Array.isArray(tracks) ? tracks : []).forEach(raw => {
      const t = cleanImportTrack(raw);
      if (!t) return;
      const key = t.videoId ? 'id|' + t.videoId
        : importTrackKey(t);
      if (seen.has(key)) { duplicates++; return; }
      seen.add(key); out.push(t);
    });
    return { tracks: out.slice(0, IMPORT_MAX_TRACKS),
      duplicates,
      truncated: Math.max(0, out.length - IMPORT_MAX_TRACKS) };
  }
  /* Embed publico do Spotify: le o JSON da pagina publica
     (sem login/token) e fica so com nome + faixas. Qualquer
     campo de sessao/token da pagina e ignorado. */
  function parseSpotifyEmbed(html) {
    const src = String(html || '').slice(0, 4 * 1024 * 1024);
    const m = src.match(
      /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return { name: '', tracks: [] };
    let data;
    try { data = JSON.parse(m[1]); } catch (e) {
      return { name: '', tracks: [] };
    }
    let name = '', best = [];
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 14)
        return;
      if (!name && typeof node.name === 'string'
          && (node.trackList || node.type === 'playlist'
            || node.type === 'album'))
        name = cleanShareText(node.name, 120);
      if (Array.isArray(node.trackList)
          && node.trackList.length > best.length)
        best = node.trackList;
      Object.values(node).forEach(v => walk(v, depth + 1));
    };
    walk(data, 0);
    const tracks = best.map(item => cleanImportTrack({
      title: item && item.title,
      artist: item && (item.subtitle || item.artist),
      durationMs: item && item.duration,
      isExplicit: item && item.isExplicit,
    })).filter(Boolean);
    return { name, tracks };
  }
  /* Feed publico da playlist do YouTube (sem chave/login).
     O feed entrega so as primeiras faixas: limite honesto
     mostrado na tela; a colecao do YouTube Music, quando
     responde, vem antes no app. */
  function parseYoutubeFeed(xml) {
    const src = String(xml || '').slice(0, 2 * 1024 * 1024);
    const head = src.split('<entry>')[0] || '';
    const name = xmlChild(head, 'title');
    const tracks = [];
    [...src.matchAll(/<entry>([\s\S]*?)<\/entry>/g)]
      .forEach(m => {
        const body = m[1];
        const t = cleanImportTrack({
          title: xmlChild(body, 'title'),
          artist: xmlChild(body, 'name')
            .replace(/ - Topic$/, ''),
          videoId: xmlChild(body, 'yt:videoId'),
        });
        if (t) tracks.push(t);
      });
    return { name: cleanShareText(name, 120), tracks };
  }
  function splitCsvLine(line, delim) {
    const out = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"'; i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(x => x.trim());
  }
  const IMPORT_HEADER = {
    title: ['title', 'titulo', 'track', 'track name', 'name',
      'musica', 'song', 'faixa'],
    artist: ['artist', 'artista', 'artist name',
      'artist name(s)', 'artists', 'autor', 'author'],
    album: ['album', 'álbum'],
    explicit: ['explicit', 'explicita', 'explícita'],
    genre: ['genre', 'genero', 'gênero'],
    duration: ['duration', 'duracao', 'duração',
      'track duration (ms)'],
  };
  function parseManualTracks(text) {
    const src = String(text || '').slice(0, 1024 * 1024);
    const trimmed = src.trim();
    if (!trimmed) return { format: 'empty', name: '',
      tracks: [], duplicates: 0, truncated: 0 };
    let format = 'lines', name = '', rawTracks = [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      format = 'json';
      let data;
      try { data = JSON.parse(trimmed); } catch (e) {
        return { format: 'json-invalid', name: '',
          tracks: [], duplicates: 0, truncated: 0 };
      }
      const root = Array.isArray(data) ? { tracks: data }
        : data;
      name = cleanShareText(root.name || root.title || '', 120);
      rawTracks = root.tracks || root.items || root.songs
        || (root.playlist && root.playlist.tracks) || [];
      if (!Array.isArray(rawTracks)) rawTracks = [];
    } else if (/#EXTM3U|#EXTINF/i.test(trimmed)) {
      format = 'm3u';
      let pending = null;
      trimmed.split(/\r?\n/).forEach(lineRaw => {
        const line = lineRaw.trim();
        if (line.startsWith('#EXTINF')) {
          const rest = line.slice(line.indexOf(',') + 1).trim();
          const dash = rest.indexOf(' - ');
          pending = dash > 0
            ? { artist: rest.slice(0, dash),
                title: rest.slice(dash + 3) }
            : { title: rest, artist: '' };
          const dur = Number(
            (line.match(/#EXTINF:\s*(-?\d+)/) || [])[1]);
          if (dur > 0) pending.durationSec = dur;
        } else if (pending && line && !line.startsWith('#')) {
          /* URL da lista nao e guardada: so o id publico do
             YouTube, quando a linha e um video dele. */
          const vid = line.match(
            /(?:youtube\.com\/watch\?[^#]*v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
          if (vid) pending.videoId = vid[1];
          rawTracks.push(pending);
          pending = null;
        }
      });
      if (pending) rawTracks.push(pending);
    } else {
      const lines = trimmed.split(/\r?\n/)
        .map(x => x.trim()).filter(Boolean);
      const delim = ['\t', ';', ','].find(d =>
        lines[0] && lines[0].includes(d));
      const first = delim ? splitCsvLine(lines[0], delim)
        .map(x => normWord(x)) : [];
      const colOf = kind => first.findIndex(h =>
        IMPORT_HEADER[kind].some(x => normWord(x) === h));
      if (delim && colOf('title') >= 0) {
        format = 'csv';
        const cols = { title: colOf('title'),
          artist: colOf('artist'), album: colOf('album'),
          explicit: colOf('explicit'), genre: colOf('genre'),
          duration: colOf('duration') };
        lines.slice(1).forEach(line => {
          const cells = splitCsvLine(line, delim);
          const get = i => i >= 0 ? cells[i] || '' : '';
          const durRaw = Number(get(cols.duration)) || 0;
          rawTracks.push({
            title: get(cols.title), artist: get(cols.artist),
            album: get(cols.album), genre: get(cols.genre),
            explicit: /^(true|sim|yes|1|explicit)$/i
              .test(get(cols.explicit)) ? true
              : /^(false|nao|não|no|0)$/i
                  .test(get(cols.explicit)) ? false : null,
            durationSec: durRaw > 3600
              ? Math.round(durRaw / 1000) : durRaw });
        });
      } else {
        lines.forEach(line => {
          if (delim) {
            const cells = splitCsvLine(line, delim);
            if (cells.length >= 2) {
              rawTracks.push({ artist: cells[0],
                title: cells[1], album: cells[2] || '' });
              return;
            }
          }
          const dash = line.indexOf(' - ');
          rawTracks.push(dash > 0
            ? { artist: line.slice(0, dash),
                title: line.slice(dash + 3) }
            : { title: line, artist: '' });
        });
      }
    }
    const deduped = dedupeImportTracks(rawTracks);
    return { format, name, tracks: deduped.tracks,
      duplicates: deduped.duplicates,
      truncated: deduped.truncated };
  }
  /* Casamento com as fontes que ja existem (busca do
     YouTube Music): titulo manda, artista confirma,
     duracao proxima desempata. Abaixo do corte vira
     pendente, nunca entra faixa errada calada. */
  const matchTitleNorm = s => normText(s)
    .replace(/\b(official|oficial|video|audio|lyrics|letra|visualizer|hd|4k)\b/g, ' ')
    .replace(/ +/g, ' ').trim();
  const matchArtistNorm = s => normText(
    String(s || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0])
    .replace(/ topic$/, '').trim();
  function matchImportTrack(track, candidates) {
    const t = cleanImportTrack(track);
    if (!t) return null;
    let best = null, bestScore = 0;
    (Array.isArray(candidates) ? candidates : [])
      .forEach(song => {
        if (!song || !song.id || !song.title) return;
        if (t.videoId && song.id === t.videoId) {
          best = song; bestScore = 100; return;
        }
        const titleA = matchTitleNorm(t.title);
        const titleB = matchTitleNorm(song.title);
        let score = 0;
        if (titleA && titleA === titleB) score += 60;
        else if (titleA && titleB
            && (titleB.includes(titleA)
              || titleA.includes(titleB))) score += 38;
        const artistA = matchArtistNorm(t.artist);
        const artistB = matchArtistNorm(song.artist);
        if (artistA && artistB && artistA === artistB)
          score += 35;
        else if (artistA && artistB
            && (artistB.includes(artistA)
              || artistA.includes(artistB))) score += 22;
        else if (artistA && normText(song.title)
            .includes(artistA)) score += 8;
        const dur = Number(song.duration || song.dur) || 0;
        if (t.durationSec && dur
            && Math.abs(t.durationSec - dur) <= 4) score += 8;
        else if (t.durationSec && dur
            && Math.abs(t.durationSec - dur) > 45) score -= 18;
        if (score > bestScore) {
          bestScore = score; best = song;
        }
      });
    return bestScore >= 70
      ? { song: best, score: bestScore } : null;
  }
  function cleanImportedSong(raw) {
    if (!raw || typeof raw !== 'object' || !raw.id
        || !raw.title) return null;
    const image = coverPick(
      /^https:\/\//.test(String(raw.image || ''))
        ? String(raw.image) : '', 544);
    return { id: String(raw.id).slice(0, 80),
      title: cleanShareText(raw.title, 180),
      artist: cleanShareText(raw.artist, 180),
      album: cleanShareText(raw.album, 180),
      albumId: String(raw.albumId || '').slice(0, 120),
      artistId: String(raw.artistId || '').slice(0, 120),
      image, enc: '',
      duration: Math.max(0, Math.min(3600,
        Math.round(Number(raw.duration || raw.dur) || 0))),
      source: 'yt',
      explicit: raw.explicit === true ? true
        : raw.explicit === false ? false : null,
      genres: epgGenres(raw.genres || raw.genre),
      kidsSafe: raw.kidsSafe === true,
      ageRating: cleanShareText(raw.ageRating || '', 24) };
  }
  /* Monta a playlist importada ja filtrada: no infantil,
     faixa bloqueada nao guarda nem o titulo (so conta no
     resumo); pendente guarda artista+titulo pra tentar de
     novo depois, sem URL nenhuma. */
  function buildImportedPlaylist(opts) {
    const o = opts || {};
    const profile = o.profile || null;
    const entries = Array.isArray(o.entries) ? o.entries : [];
    const songs = [], pending = [];
    let blocked = 0;
    const seenSongs = new Set();
    entries.slice(0, IMPORT_MAX_TRACKS).forEach(entry => {
      const track = cleanImportTrack(entry && entry.track);
      if (!track) return;
      const songRaw = entry.song || null;
      const probe = Object.assign({}, track,
        songRaw ? { explicit: track.explicit != null
            ? track.explicit : songRaw.explicit,
          genres: track.genres.length ? track.genres
            : songRaw.genres,
          kidsSafe: track.kidsSafe || songRaw.kidsSafe,
          ageRating: track.ageRating || songRaw.ageRating }
          : {});
      if (!kidsMusicAllowed(probe, profile)) {
        blocked++; return;
      }
      const song = songRaw
        ? cleanImportedSong(Object.assign({}, songRaw, {
            explicit: probe.explicit, genres: probe.genres,
            kidsSafe: probe.kidsSafe,
            ageRating: probe.ageRating }))
        : null;
      if (song && !seenSongs.has(song.id)) {
        seenSongs.add(song.id); songs.push(song);
      } else if (!song) {
        pending.push({ title: track.title,
          artist: track.artist, album: track.album,
          durationSec: track.durationSec,
          explicit: track.explicit, genres: track.genres,
          kidsSafe: track.kidsSafe,
          ageRating: track.ageRating,
          videoId: track.videoId });
      }
    });
    const now = Number(o.nowMs) || Date.now();
    const source = o.source && typeof o.source === 'object'
      ? { provider: cleanShareText(o.source.provider, 24),
          kind: cleanShareText(o.source.kind, 24),
          id: String(o.source.id || '').slice(0, 80) }
      : { provider: 'manual', kind: 'text', id: '' };
    return {
      playlist: {
        id: String(o.id || ('imp-' + now)).slice(0, 80),
        name: cleanShareText(o.name, 80)
          || 'Playlist importada',
        source, createdAt: now, updatedAt: now,
        songs, pending: pending.slice(0, IMPORT_MAX_TRACKS),
      },
      summary: { total: entries.length,
        imported: songs.length, pending: pending.length,
        blocked,
        duplicates: Math.max(0,
          Number(o.duplicates) || 0) },
    };
  }
  function cleanImportedPlaylists(raw, profile) {
    const out = [], seen = new Set();
    (Array.isArray(raw) ? raw : []).forEach(p => {
      if (!p || typeof p !== 'object' || !p.id) return;
      const id = String(p.id).slice(0, 80);
      if (seen.has(id)) return;
      seen.add(id);
      const songs = (Array.isArray(p.songs) ? p.songs : [])
        .map(cleanImportedSong).filter(Boolean)
        .filter(s => kidsMusicAllowed(s, profile))
        .slice(0, IMPORT_MAX_TRACKS);
      const pending = (Array.isArray(p.pending)
        ? p.pending : []).map(cleanImportTrack)
        .filter(t => t && kidsMusicAllowed(t, profile))
        .slice(0, IMPORT_MAX_TRACKS);
      out.push({ id,
        name: cleanShareText(p.name, 80)
          || 'Playlist importada',
        source: p.source && typeof p.source === 'object'
          ? { provider: cleanShareText(p.source.provider, 24),
              kind: cleanShareText(p.source.kind, 24),
              id: String(p.source.id || '').slice(0, 80) }
          : { provider: 'manual', kind: 'text', id: '' },
        createdAt: num(p.createdAt),
        updatedAt: num(p.updatedAt), songs, pending });
    });
    return out.slice(0, 30);
  }
  /* Reimportar o mesmo link MESCLA na mesma playlist em
     vez de duplicar ou apagar: uniao por videoId (faixa
     pronta) e por videoId/artista+titulo (pendente), com
     o nome novo da previa editavel. Manual sempre entra
     como nova. Playlist vazia nunca substitui a existente
     nem entra na lista (nunca cria vazia). */
  function mergeImportedPlaylist(list, playlist, profile) {
    /* Com perfil infantil, a uniao tambem filtra: faixa
       bloqueada guardada de antes nao ressuscita. */
    const current = cleanImportedPlaylists(
      list, profile || null);
    if (!playlist || !playlist.id) return current;
    const cleanNew = cleanImportedPlaylists(
      [playlist], profile || null)[0];
    if (!cleanNew
        || (!cleanNew.songs.length && !cleanNew.pending.length))
      return current;
    const src = cleanNew.source || {};
    const sameSource = p => src.provider
      && src.provider !== 'manual' && src.id
      && p.source && p.source.provider === src.provider
      && p.source.kind === src.kind
      && p.source.id === src.id;
    const kept = current.filter(p =>
      p.id !== cleanNew.id && !sameSource(p));
    const previous = current.find(sameSource);
    if (!previous)
      return [cleanNew].concat(kept).slice(0, 30);
    const seenSongs = new Set();
    const songs = cleanNew.songs.concat(previous.songs)
      .filter(s => {
        if (seenSongs.has(s.id)) return false;
        seenSongs.add(s.id); return true;
      }).slice(0, IMPORT_MAX_TRACKS);
    const seenPending = new Set();
    const pending = cleanNew.pending.concat(previous.pending)
      .filter(t => {
        const key = t.videoId ? 'id|' + t.videoId
          : importTrackKey(t);
        if (seenPending.has(key)
            || (t.videoId && seenSongs.has(t.videoId)))
          return false;
        seenPending.add(key); return true;
      }).slice(0, IMPORT_MAX_TRACKS);
    const merged = Object.assign({}, cleanNew, {
      id: previous.id,
      createdAt: previous.createdAt || cleanNew.createdAt,
      songs, pending });
    return [merged].concat(kept).slice(0, 30);
  }

  /* ---------- Importar do YouTube (explicito) ----------
     Aceita URL publica/nao listada do YouTube/YouTube
     Music (playlist?list=, watch?list=, youtu.be?list=,
     browse/VL...) ou o ID puro da playlist (PL..., UU...,
     OLAK5uy_..., RD...). Sem login, sem cookie e sem
     token: WL/LL/LM sao listas privadas da conta e sao
     recusadas antes de qualquer rede. A busca continua
     no endereco publico fixo de playlistFetchPlan. */
  const YT_PRIVATE_LISTS = ['WL', 'LL', 'LM'];
  function youtubePlaylistIdOk(id) {
    const s = String(id || '');
    if (YT_PRIVATE_LISTS.includes(s)) return false;
    if (!/^[A-Za-z0-9_-]+$/.test(s)) return false;
    /* Prefixos conhecidos de playlist/album/radio. */
    if (/^(PL|UU|OL|RD|FL|LP|EC|PU|LLAK|OLAK5uy_)/.test(s))
      return s.length >= 10 && s.length <= 64;
    /* ID puro generico: longo o bastante pra nao ser um
       videoId solto (11) nem palavra qualquer. */
    return s.length >= 13 && s.length <= 64;
  }
  function parseYoutubePlaylistInput(raw) {
    const fail = reason => ({ ok: false, reason });
    const text = String(raw || '').trim();
    if (!text || text.length > 2048) return fail('empty');
    /* ID puro (com ou sem o VL do browseId do YTM). */
    if (!/[\s/:?#]/.test(text)) {
      const id = text.startsWith('VL') ? text.slice(2) : text;
      if (YT_PRIVATE_LISTS.includes(id))
        return fail('youtube-private');
      if (youtubePlaylistIdOk(id))
        return { ok: true, provider: 'youtube',
          kind: 'playlist', id, fromId: true,
          canonicalUrl: 'https://music.youtube.com/playlist?list='
            + id };
      return fail('youtube-id');
    }
    const parsed = parsePlaylistLink(text);
    if (!parsed.ok) return parsed;
    if (parsed.provider !== 'youtube')
      return fail('youtube-kind');
    if (!youtubePlaylistIdOk(parsed.id)
        && !/^[A-Za-z0-9_-]{10,64}$/.test(parsed.id))
      return fail('youtube-id');
    return Object.assign({}, parsed, { fromId: false });
  }
  /* Erro da importacao em PT-BR, sem URL/token na tela.
     Privada/removida/vazia/rede sao casos distintos e
     nenhum deles cria playlist vazia. */
  function youtubeImportFailure(reason) {
    const map = {
      empty: 'Cole o link ou o ID da playlist do YouTube.',
      malformed: 'Isso não parece um link ou ID válido.',
      'not-https': 'Só link https público entra.',
      credentials: 'Link com usuário/senha embutido não entra.',
      port: 'Link com porta estranha não entra.',
      private: 'Link local ou de rede privada não entra.',
      host: 'Isso não é um link do YouTube ou YouTube Music.',
      'youtube-kind': 'Cole o link de uma playlist do '
        + 'YouTube (com list=) ou o ID puro dela.',
      'youtube-id': 'Esse ID de playlist não parece completo. '
        + 'Confira e cole de novo.',
      'youtube-private': 'Essa é uma lista privada da conta '
        + 'do YouTube. Use uma playlist pública ou não '
        + 'listada, ou cole a lista em texto.',
      'not-found': 'Não achei essa playlist: ela pode ter '
        + 'sido removida ou estar privada. Confira o link '
        + 'ou cole a lista em texto.',
      'empty-playlist': 'Essa playlist abriu, mas está vazia '
        + 'ou só tem vídeos removidos. Nada foi importado.',
      network: 'Sem conexão pra ler a playlist agora. '
        + 'Confira a internet e tente de novo; nada foi '
        + 'importado.',
      'kids-blocked': 'Nenhuma faixa dessa playlist entra '
        + 'no perfil infantil. Nada foi importado neste '
        + 'perfil.',
    };
    return map[reason] || map['not-found'];
  }
  /* Previa antes de importar: nome editavel na tela,
     quantidades honestas (total, unicas por videoId,
     duplicadas, bloqueadas no infantil, prontas e
     pendentes) e nova x mesclar com a playlist que ja
     existe da mesma origem neste perfil. Amostra so com
     faixa permitida: bloqueada no infantil nao mostra
     nem o titulo. canImport=false nunca cria vazia. */
  function importPreviewPlan(opts) {
    const o = opts || {};
    const profile = o.profile || null;
    const source = o.source || {};
    const existing = cleanImportedPlaylists(
      o.existing || [], null).find(p => source.provider
        && source.provider !== 'manual' && source.id
        && p.source && p.source.provider === source.provider
        && p.source.kind === source.kind
        && p.source.id === source.id) || null;
    const existingKeys = new Set();
    if (existing) {
      existing.songs.forEach(s => existingKeys.add('id|' + s.id));
      existing.pending.forEach(t => existingKeys.add(
        t.videoId ? 'id|' + t.videoId : importTrackKey(t)));
    }
    const seen = new Set(), sample = [];
    let total = 0, duplicates = 0, blocked = 0;
    let ready = 0, pending = 0, newCount = 0, already = 0;
    (Array.isArray(o.entries) ? o.entries : [])
      .forEach(entry => {
        const track = cleanImportTrack(entry && entry.track);
        if (!track) return;
        total++;
        const songId = entry.song && entry.song.id
          ? String(entry.song.id) : '';
        const key = track.videoId ? 'id|' + track.videoId
          : songId ? 'id|' + songId : importTrackKey(track);
        if (seen.has(key)) { duplicates++; return; }
        seen.add(key);
        const probe = Object.assign({}, track,
          entry.song ? {
            explicit: track.explicit != null
              ? track.explicit : entry.song.explicit,
            genres: track.genres.length ? track.genres
              : entry.song.genres,
            kidsSafe: track.kidsSafe || entry.song.kidsSafe,
            ageRating: track.ageRating
              || entry.song.ageRating } : {});
        if (!kidsMusicAllowed(probe, profile)) {
          blocked++; return;
        }
        if (songId || track.videoId) ready++;
        else pending++;
        if (existingKeys.has(key)
            || (track.videoId
              && existingKeys.has('id|' + track.videoId)))
          already++;
        else newCount++;
        if (sample.length < 8)
          sample.push({ title: track.title,
            artist: track.artist });
      });
    const allowed = ready + pending;
    return {
      mode: existing ? 'merge' : 'new',
      existingId: existing ? existing.id : '',
      existingName: existing ? existing.name : '',
      keptCount: existing
        ? existing.songs.length + existing.pending.length : 0,
      total, unique: seen.size, duplicates, blocked,
      ready, pending, allowed, newCount, alreadyCount: already,
      sample,
      canImport: allowed > 0,
      reason: allowed > 0 ? ''
        : blocked > 0 && total > 0 ? 'kids-blocked'
        : 'empty-playlist',
    };
  }

  /* ---------- Trakt (opcional, por perfil) ----------
     Sem segredo embutido: client ID e token pessoal sao
     colados pela pessoa e ficam so no armazenamento
     deste perfil neste PC (chave pc_* do app, fora do
     sync, do backup e do music_now). Padrao desligado.
     Aqui so logica pura: plano de requisicao com host
     fixo https, normalizacao, cache limpo sem token e
     payload de assistido/progresso. */
  const TRAKT_API_BASE = 'https://api.trakt.tv';
  function cleanTraktConfig(raw, profileId) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const clientId = /^[A-Za-z0-9_-]{8,128}$/
      .test(String(r.clientId || '').trim())
      ? String(r.clientId).trim() : '';
    const tokenRaw = String(r.accessToken || '').trim();
    const accessToken = tokenRaw.length >= 8
      && tokenRaw.length <= 512 && !/\s/.test(tokenRaw)
      ? tokenRaw : '';
    const refreshRaw = String(r.refreshToken || '').trim();
    const refreshToken = refreshRaw.length >= 8
      && refreshRaw.length <= 512 && !/\s/.test(refreshRaw)
      ? refreshRaw : '';
    return {
      enabled: r.enabled === true,
      clientId, accessToken, refreshToken,
      expiresAt: num(r.expiresAt),
      profileId: cleanShareText(r.profileId || profileId
        || '', 80),
      username: cleanShareText(r.username || '', 60),
      connectedAt: num(r.connectedAt),
      lastSyncAt: num(r.lastSyncAt),
      lastError: cleanShareText(r.lastError || '', 40),
    };
  }
  /* Pronto = ligado + credenciais deste perfil. Config
     copiada de outro perfil (backup/import) nao liga
     aqui: isolamento adulto x infantil. */
  function traktReady(config, profile) {
    const cfg = cleanTraktConfig(config,
      profile && profile.id);
    if (!cfg.enabled || !cfg.clientId || !cfg.accessToken)
      return false;
    if (profile && cfg.profileId
        && cfg.profileId !== String(profile.id || ''))
      return false;
    return true;
  }
  function maskSecret(value) {
    const s = String(value || '');
    if (!s) return '';
    return '••••' + s.slice(-4);
  }
  const TRAKT_ACTIONS = {
    me: ['GET', '/users/me'],
    watchlistMovies: ['GET', '/sync/watchlist/movies'],
    watchlistShows: ['GET', '/sync/watchlist/shows'],
    historyMovies: ['GET', '/sync/history/movies'],
    historyShows: ['GET', '/sync/history/shows'],
    playbackMovies: ['GET', '/sync/playback/movies'],
    playbackShows: ['GET', '/sync/playback/shows'],
    lists: ['GET', '/users/me/lists'],
    recMovies: ['GET', '/recommendations/movies'],
    recShows: ['GET', '/recommendations/shows'],
    trendMovies: ['GET', '/movies/trending'],
    trendShows: ['GET', '/shows/trending'],
    scrobblePause: ['POST', '/scrobble/pause'],
    scrobbleStop: ['POST', '/scrobble/stop'],
    historyAdd: ['POST', '/sync/history'],
    watchlistRemove: ['POST', '/sync/watchlist/remove'],
    watchlistAdd: ['POST', '/sync/watchlist'],
  };
  function traktRequestPlan(action, opts) {
    const o = opts || {};
    if (action === 'listItems') {
      const id = String(o.listId || '');
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
      return { method: 'GET',
        url: TRAKT_API_BASE + '/users/me/lists/'
          + encodeURIComponent(id)
          + '/items?extended=full&limit=100' };
    }
    const found = TRAKT_ACTIONS[action];
    if (!found) return null;
    const isList = found[0] === 'GET' && action !== 'me'
      && action !== 'lists';
    const limit = Math.max(1, Math.min(100,
      num(o.limit) || 50));
    return { method: found[0],
      url: TRAKT_API_BASE + found[1]
        + (isList ? '?extended=full&limit=' + limit : '') };
  }
  function traktIds(raw) {
    const ids = raw && typeof raw === 'object' ? raw : {};
    const imdb = /^tt\d{5,10}$/.test(String(ids.imdb || ''))
      ? String(ids.imdb) : '';
    const tmdb = num(ids.tmdb) > 0
      ? Math.round(num(ids.tmdb)) : 0;
    const trakt = num(ids.trakt) > 0
      ? Math.round(num(ids.trakt)) : 0;
    return { imdb, tmdb, trakt };
  }
  /* Item do Trakt (watchlist/historico/playback/lista)
     no formato de titulo do app. Sem poster do Trakt:
     capa pelo IMDb no metahub, igual ao catalogo. */
  function traktItem(raw, kindHint) {
    if (!raw || typeof raw !== 'object') return null;
    let kind = kindHint || '';
    let media = null;
    if (raw.movie) { kind = 'movie'; media = raw.movie; }
    else if (raw.show) { kind = 'series'; media = raw.show; }
    else if (raw.type === 'movie' || raw.type === 'show') {
      kind = raw.type === 'show' ? 'series' : 'movie';
      media = raw;
    } else if (raw.title && raw.ids) {
      media = raw;
      kind = kind === 'series' ? 'series' : 'movie';
    }
    if (!media || !media.title) return null;
    const ids = traktIds(media.ids);
    if (!ids.imdb && !ids.tmdb) return null;
    const ep = raw.episode && typeof raw.episode === 'object'
      ? raw.episode : null;
    const progress = num(raw.progress);
    return {
      id: ids.imdb || ('tmdb:' + ids.tmdb),
      type: kind === 'series' ? 'series' : 'movie',
      title: cleanShareText(media.title, 180),
      origTitle: cleanShareText(media.title, 180),
      year: num(media.year) > 0
        ? String(Math.round(num(media.year))) : '',
      poster: ids.imdb
        ? 'https://images.metahub.space/poster/medium/'
          + ids.imdb + '/img' : '',
      backdrop: '',
      syn: cleanShareText(media.overview || '', 600),
      genres: epgGenres(media.genres),
      rating: Math.max(0, Math.min(10, num(media.rating))),
      ageRating: cleanShareText(media.certification || '', 24),
      imdbId: ids.imdb, tmdbId: ids.tmdb,
      traktId: ids.trakt,
      season: ep ? Math.round(num(ep.season)) : 0,
      episode: ep ? Math.round(num(ep.number)) : 0,
      progressPct: progress > 0
        ? Math.max(0, Math.min(100, progress)) : 0,
      at: Date.parse(raw.watched_at || raw.listed_at
        || raw.paused_at || '') || 0,
      runtimeMin: Math.max(0, Math.round(num(media.runtime))),
    };
  }
  function traktDedupe(items) {
    const byKey = new Map();
    (Array.isArray(items) ? items : []).forEach(raw => {
      const it = raw && raw.id && raw.title && raw.type
        ? raw : traktItem(raw);
      if (!it) return;
      const key = it.type + '|' + (it.imdbId || it.id)
        + (it.season || it.episode
          ? '|' + it.season + ':' + it.episode : '');
      const prev = byKey.get(key);
      if (!prev || num(it.at) >= num(prev.at)) byKey.set(key, it);
    });
    return [...byKey.values()]
      .sort((a, b) => num(b.at) - num(a.at));
  }
  /* Cache local limpo: so titulos normalizados e listas,
     nenhum campo de credencial atravessa, infantil
     filtra na leitura e tetos por secao. */
  /* Item ja normalizado relido do cache: so campos
     conhecidos atravessam (token/cookie/URL de fonte
     injetados no cache morrem aqui). */
  function traktCachedItem(x, kindHint) {
    if (!x || typeof x !== 'object') return null;
    const fromApi = traktItem(x, kindHint
      || (x.type === 'series' ? 'series' : 'movie'));
    if (fromApi) return fromApi;
    const ids = traktMediaIds(x);
    if (!ids || !x.title) return null;
    const imdb = ids.imdb || '';
    return {
      id: imdb || ('tmdb:' + ids.tmdb),
      type: (kindHint || x.type) === 'series'
        ? 'series' : 'movie',
      title: cleanShareText(x.title, 180),
      origTitle: cleanShareText(x.origTitle || x.title, 180),
      year: /^(19|20)\d\d$/.test(String(x.year || ''))
        ? String(x.year) : '',
      poster: imdb
        ? 'https://images.metahub.space/poster/medium/'
          + imdb + '/img' : '',
      backdrop: '',
      syn: cleanShareText(x.syn || '', 600),
      genres: epgGenres(x.genres),
      rating: Math.max(0, Math.min(10, num(x.rating))),
      ageRating: cleanShareText(x.ageRating || '', 24),
      imdbId: imdb, tmdbId: ids.tmdb || 0,
      traktId: Math.max(0, Math.round(num(x.traktId))),
      season: Math.max(0, Math.round(num(x.season))),
      episode: Math.max(0, Math.round(num(x.episode))),
      progressPct: Math.max(0, Math.min(100,
        num(x.progressPct))),
      at: num(x.at),
      runtimeMin: Math.max(0, Math.round(num(x.runtimeMin))),
    };
  }
  function traktCacheClean(raw, profile) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const section = (list, kind) => traktDedupe(
      (Array.isArray(list) ? list : [])
        .map(x => traktCachedItem(x, kind))
        .filter(Boolean))
      .filter(it => it && it.id && it.title)
      .filter(it => !profile || !profile.kids
        || kidsAllowed(it, kidsMaxAge(profile)))
      .slice(0, 100);
    const lists = (Array.isArray(r.lists) ? r.lists : [])
      .filter(l => l && /^[A-Za-z0-9_-]{1,80}$/
        .test(String(l.id || '')))
      .slice(0, 12)
      .map(l => ({ id: String(l.id),
        name: cleanShareText(l.name || 'Lista', 80),
        items: section(l.items) }));
    return { at: num(r.at),
      watchlist: section(r.watchlist),
      continue: section(r.continue),
      history: section(r.history),
      recMovies: section(r.recMovies, 'movie'),
      recShows: section(r.recShows, 'series'),
      trendMovies: section(r.trendMovies, 'movie'),
      trendShows: section(r.trendShows, 'series'),
      lists };
  }
  function traktMediaIds(item) {
    if (!item || typeof item !== 'object') return null;
    const imdb = /^tt\d{5,10}$/.test(String(
      item.imdbId || (String(item.id || '').startsWith('tt')
        ? item.id : '')))
      ? String(item.imdbId || item.id) : '';
    const tmdbFromId = String(item.id || '')
      .startsWith('tmdb:') ? num(String(item.id).slice(5)) : 0;
    const tmdb = num(item.tmdbId) > 0
      ? Math.round(num(item.tmdbId))
      : tmdbFromId > 0 ? Math.round(tmdbFromId) : 0;
    if (!imdb && !tmdb) return null;
    const ids = {};
    if (imdb) ids.imdb = imdb;
    if (tmdb) ids.tmdb = tmdb;
    return ids;
  }
  /* Progresso/assistido pro Trakt: so ids da obra,
     temporada/episodio e percentual. Nunca URL de
     fonte, cookie ou token no corpo. */
  function traktScrobblePayload(item, season, episode, pct) {
    const ids = traktMediaIds(item);
    const progress = Math.max(0, Math.min(100, num(pct)));
    if (!ids || !(progress > 0)) return null;
    const rounded = Math.round(progress * 100) / 100;
    if (item.type === 'series') {
      const s = Math.round(num(season));
      const e = Math.round(num(episode));
      if (s < 1 || e < 1) return null;
      return { show: { ids },
        episode: { season: s, number: e },
        progress: rounded };
    }
    return { movie: { ids }, progress: rounded };
  }
  function traktSyncPayload(item) {
    const ids = traktMediaIds(item);
    if (!ids) return null;
    return item.type === 'series'
      ? { shows: [{ ids }] } : { movies: [{ ids }] };
  }
  /* Item local no formato do cache da Watchlist: o card
     aparece na hora, antes da resposta do Trakt. So ids
     mapeaveis (IMDb/TMDB) entram; sem id, nao inventa. */
  function traktWatchlistItem(item, at) {
    if (!item || !item.title) return null;
    const ids = traktMediaIds(item);
    if (!ids) return null;
    return traktCachedItem({
      id: ids.imdb || ('tmdb:' + ids.tmdb),
      type: item.type === 'series' ? 'series' : 'movie',
      title: item.title,
      origTitle: item.origTitle || item.title,
      year: item.year || '', syn: item.syn || '',
      genres: item.genres || [], rating: item.rating || 0,
      ageRating: item.ageRating || '',
      imdbId: ids.imdb || '', tmdbId: ids.tmdb || 0,
      traktId: item.traktId || 0,
      at: num(at) || Date.now(),
      runtimeMin: item.runtimeMin || 0,
    });
  }
  /* Fila de pendencias: so acoes conhecidas e corpo
     canonico reconstruido dos ids (nada de URL/token/
     campo estranho atravessa). Adicionar e remover o
     mesmo titulo se substituem: vale a ultima vontade. */
  const TRAKT_PENDING_ACTIONS = [
    'watchlistAdd', 'watchlistRemove', 'historyAdd',
    'scrobblePause', 'scrobbleStop'];
  function traktPendingPayload(action, payload) {
    const p = payload && typeof payload === 'object'
      ? payload : null;
    if (!p) return null;
    if (action === 'watchlistAdd'
        || action === 'watchlistRemove'
        || action === 'historyAdd') {
      const series = Array.isArray(p.shows);
      const list = series ? p.shows : p.movies;
      const first = Array.isArray(list) ? list[0] : null;
      const ids = first ? traktMediaIds({
        imdbId: first.ids && first.ids.imdb,
        tmdbId: first.ids && first.ids.tmdb }) : null;
      if (!ids) return null;
      const entry = { ids };
      const seasons = first && Array.isArray(first.seasons)
        ? first.seasons : [];
      const season = seasons[0];
      const episodes = season
        && Array.isArray(season.episodes)
        ? season.episodes : [];
      const ep = episodes[0];
      if (series && season && ep
          && num(season.number) >= 1
          && num(ep.number) >= 1)
        entry.seasons = [{ number: Math.round(
          num(season.number)), episodes: [{ number:
          Math.round(num(ep.number)) }] }];
      return series ? { shows: [entry] }
        : { movies: [entry] };
    }
    if (action === 'scrobblePause'
        || action === 'scrobbleStop') {
      const series = !!(p.show && typeof p.show === 'object');
      const media = series ? p.show : p.movie;
      const ids = media ? traktMediaIds({
        imdbId: media.ids && media.ids.imdb,
        tmdbId: media.ids && media.ids.tmdb }) : null;
      const progress = Math.max(0, Math.min(100,
        num(p.progress)));
      if (!ids || !(progress > 0)) return null;
      const out = series ? { show: { ids } }
        : { movie: { ids } };
      if (series && p.episode
          && num(p.episode.season) >= 1
          && num(p.episode.number) >= 1)
        out.episode = { season: Math.round(
          num(p.episode.season)), number: Math.round(
          num(p.episode.number)) };
      out.progress = Math.round(progress * 100) / 100;
      return out;
    }
    return null;
  }
  function traktPendingClean(raw) {
    const out = [];
    (Array.isArray(raw) ? raw : []).forEach(x => {
      if (!x || !TRAKT_PENDING_ACTIONS.includes(x.action))
        return;
      const payload = traktPendingPayload(
        x.action, x.payload);
      if (!payload) return;
      out.push({ action: x.action, payload,
        at: num(x.at) || 0 });
    });
    return out.slice(-50);
  }
  function traktPendingMerge(raw, action, payload, at) {
    const cleanPayload = traktPendingPayload(action, payload);
    if (!cleanPayload) return traktPendingClean(raw);
    const key = JSON.stringify(cleanPayload);
    const watchlist = action === 'watchlistAdd'
      || action === 'watchlistRemove';
    const scrobble = action === 'scrobblePause'
      || action === 'scrobbleStop';
    const scrobbleKey = p => {
      const media = p.show || p.movie || {};
      return JSON.stringify({ ids: media.ids || {},
        episode: p.episode || null,
        series: !!p.show });
    };
    const list = traktPendingClean(raw).filter(x => {
      if (JSON.stringify(x.payload) === key
          && (x.action === action || watchlist
            && (x.action === 'watchlistAdd'
              || x.action === 'watchlistRemove')))
        return false;
      if (scrobble
          && (x.action === 'scrobblePause'
            || x.action === 'scrobbleStop')
          && scrobbleKey(x.payload)
            === scrobbleKey(cleanPayload))
        return false;
      return true;
    });
    list.push({ action, payload: cleanPayload,
      at: num(at) || Date.now() });
    return list.slice(-50);
  }
  function traktErrorMessage(status) {
    if (status === 401 || status === 403)
      return 'O Trakt recusou a conexão: o token pode ter '
        + 'expirado. Cole um token novo em Ajustes > '
        + 'Biblioteca e fontes.';
    if (status === 404)
      return 'O Trakt não achou esse conteúdo agora.';
    if (status === 429)
      return 'O Trakt pediu pra esperar um pouco. Tente '
        + 'de novo em alguns minutos.';
    if (status === 'network' || !status)
      return 'Sem conexão com o Trakt agora.';
    return 'O Trakt respondeu com erro agora. Tente de '
      + 'novo daqui a pouco.';
  }
  function traktFallbackNotice(hasCache) {
    return hasCache
      ? 'Sem conexão com o Trakt agora: mostrando o que já '
        + 'estava salvo neste perfil neste PC. Sua '
        + 'biblioteca local continua normal.'
      : 'Sem conexão com o Trakt agora e ainda não há nada '
        + 'salvo dele neste perfil. Sua biblioteca local '
        + 'continua normal.';
  }

  /* ---------- consolidação PC: avatar, Linux, pré-cache --
     Lógica pura, sem DOM/rede/segredo. O comando Linux é
     fixo e revisado: sem sudo, sem baixar nada da rede, só
     extrai o tar já conferido em Downloads para pastas do
     próprio usuário e atualiza o cache da gaveta. */
  function profileInitials(name) {
    const parts = String(name || '').trim().split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return '?';
    const first = parts[0].charAt(0).toUpperCase();
    const second = parts.length > 1
      ? parts[parts.length - 1].charAt(0).toUpperCase() : '';
    return first + second;
  }
  function linuxDesktopEntry(home, withIcon) {
    const h = String(home || '');
    if (!h.startsWith('/') || /[\r\n"]/.test(h)) return '';
    return '[Desktop Entry]\n'
      + 'Type=Application\n'
      + 'Name=Droppi\n'
      + 'Comment=Filmes, séries, música e TV ao vivo\n'
      + 'Exec="' + h + '/.local/opt/lil-hub/Droppi"\n'
      + 'Icon=' + (withIcon ? 'lil-hub'
        : 'applications-multimedia') + '\n'
      + 'Terminal=false\n'
      + 'Categories=AudioVideo;Player;\n'
      + 'StartupWMClass=Droppi\n';
  }
  function linuxInstallCommand() {
    return 'mkdir -p "$HOME/.local/opt" '
      + '"$HOME/.local/share/applications" '
      + '&& rm -rf "$HOME/.local/opt/lil-hub.new" '
      + '"$HOME/.local/opt/lil-hub.old" '
      + '&& mkdir -p "$HOME/.local/opt/lil-hub.new" '
      + '&& tar --no-same-owner '
      + '-xzf "$HOME/Downloads/Droppi-PC-Linux.tar.gz" '
      + '-C "$HOME/.local/opt/lil-hub.new" '
      + '&& test -x '
      + '"$HOME/.local/opt/lil-hub.new/Droppi-linux-x64/Droppi" '
      + '&& { [ ! -d "$HOME/.local/opt/lil-hub" ] '
      + '|| mv "$HOME/.local/opt/lil-hub" '
      + '"$HOME/.local/opt/lil-hub.old"; } '
      + '&& mv "$HOME/.local/opt/lil-hub.new/Droppi-linux-x64" '
      + '"$HOME/.local/opt/lil-hub" '
      + '&& rm -rf "$HOME/.local/opt/lil-hub.new" '
      + '"$HOME/.local/opt/lil-hub.old" '
      + '&& printf \'%s\\n\' \'[Desktop Entry]\' '
      + '\'Type=Application\' \'Name=Droppi\' '
      + '\'Comment=Filmes, séries, música e TV ao vivo\' '
      + '"Exec=\\"$HOME/.local/opt/lil-hub/Droppi\\"" '
      + '\'Icon=applications-multimedia\' \'Terminal=false\' '
      + '\'Categories=AudioVideo;Player;\' '
      + '\'StartupWMClass=Droppi\' '
      + '> "$HOME/.local/share/applications/lil-hub.desktop" '
      + '&& chmod +x '
      + '"$HOME/.local/share/applications/lil-hub.desktop" '
      + '"$HOME/.local/opt/lil-hub/Droppi" '
      + '&& { update-desktop-database '
      + '"$HOME/.local/share/applications" 2>/dev/null || true; }';
  }
  /* Resto de download da atualizacao do PC: so o parcial
     do proprio Droppi (LilHub-PC-*.part) e o temporario da
     entrega final conferida (.lilhub-tmp-*). O arquivo final
     em Downloads e .part de outro programa nunca entram:
     e esse parcial orfao em Downloads que fazia a barra do
     sistema mostrar download eterno apos cancelar/fechar. */
  function isStaleUpdatePart(name) {
    return /^(droppi|lilhub)-pc-[^/\\]*\.(part|lilhub-tmp-[^/\\]*)$/i
      .test(String(name || ''));
  }
  /* Pré-cache silencioso: atual primeiro, depois as
     próximas em ordem, uma de cada vez. Internet fraca
     reduz as próximas; repetida não entra duas vezes. */
  const PRECACHE_CAP_BYTES = 512 * 1024 * 1024;
  const PRECACHE_FILE_MAX_BYTES = 32 * 1024 * 1024;
  function precachePlan(opts) {
    const o = opts || {};
    const limit = o.weak ? 1 : 3;
    const seen = new Set();
    const out = [];
    const push = id => {
      const clean = String(id || '');
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    };
    push(o.currentId);
    (Array.isArray(o.upcomingIds) ? o.upcomingIds : [])
      .slice(0, limit).forEach(push);
    return out;
  }
  /* Teto de disco por perfil: despeja o menos recente que
     não está no conjunto protegido (atual + próximas) até
     caber o arquivo novo. Protegido nunca é despejado. */
  function precacheEvict(entries, keepIds, capBytes,
      incomingBytes) {
    const cap = Math.max(0, num(capBytes)
      || PRECACHE_CAP_BYTES);
    const keep = new Set((keepIds || []).map(String));
    const list = (Array.isArray(entries) ? entries : [])
      .filter(e => e && e.id)
      .map(e => ({ id: String(e.id),
        size: Math.max(0, num(e.size)),
        at: num(e.at) }));
    let total = list.reduce((sum, e) => sum + e.size, 0)
      + Math.max(0, num(incomingBytes));
    const evict = [];
    list.filter(e => !keep.has(e.id))
      .sort((a, b) => a.at - b.at)
      .forEach(e => {
        if (total <= cap) return;
        evict.push(e.id);
        total -= e.size;
      });
    return { evict, fits: total <= cap, totalBytes: total,
      capBytes: cap };
  }

  /* ---------- Cast pra TV + conta/privacidade ----------
     Mesmo comando castVideo do Android, dentro de
     sessions[perfil].command do documento music_now (sem
     campo novo): payload allowlist so com identidade do
     titulo, temporada, episodio, posicao e playing --
     nunca URL/token/cabecalho; quem recebe resolve a
     fonte dele. Ack da TV (lastCommandId) confirma em
     ate 20s; timeout/falha cai pro Continuar assistindo
     sincronizado. Musica transfere a sessao existente;
     TV ao vivo nao transmite (sem canal no payload).
     Alvo so TV/projetor (platform tv/androidtv) online na
     presenca do MESMO perfil; outro perfil/conta e
     convidado nunca entram. Infantil: conteudo fora da
     restricao nao sai daqui nem entra aqui. */
  const CAST_TV_PLATFORMS = ['tv', 'androidtv'];
  function castTargets(devices, opts) {
    const o = opts || {};
    const nowMs = num(o.nowMs) || Date.now();
    const onlineMs = num(o.onlineMs) || 35000;
    return (Array.isArray(devices) ? devices : [])
      .filter(d => d && d.deviceId
        && String(d.deviceId) !== String(o.myDeviceId || '')
        && String(d.profileId || '') === String(o.profileId || '')
        && CAST_TV_PLATFORMS.includes(
          String(d.platform || '').toLowerCase())
        && num(d.lastSeen) > 0
        && nowMs - num(d.lastSeen) <= onlineMs
        /* Relogio da TV adiantado nao vira presenca eterna:
           futuro alem da janela online nao conta. */
        && num(d.lastSeen) - nowMs <= onlineMs)
      .map(d => ({ deviceId: String(d.deviceId),
        deviceName: sanitizeText(d.deviceName || 'TV', 60)
          || 'TV',
        platform: String(d.platform).toLowerCase(),
        lastSeen: num(d.lastSeen),
        isPlaying: !!d.isPlaying }))
      .sort((a, b) => b.lastSeen - a.lastSeen)
      .filter((d, i, list) => list.findIndex(
        x => x.deviceId === d.deviceId) === i);
  }
  function castDecision(opts) {
    const o = opts || {};
    const targets = Array.isArray(o.targets) ? o.targets : [];
    const kind = String(o.mediaKind || '');
    if (o.guest || !o.enabled)
      return { ok: false, action: 'none', reason: 'no-account',
        message: o.guest
          ? 'Como convidado, a reprodução fica só neste PC. '
            + 'Entre na sua conta pra transmitir pra TV.'
          : 'Entre na sua conta e ligue a sincronização pra '
            + 'transmitir pra TV. Neste PC toca só aqui.' };
    if (o.profile && o.profile.kids && o.contentAllowed !== true)
      return { ok: false, action: 'none', reason: 'kids',
        message: 'Este título não entra no perfil infantil, '
          + 'então também não vai pra TV.' };
    if (kind !== 'music' && kind !== 'cine')
      return { ok: false, action: 'none', reason: 'live-tv',
        message: 'Canal ao vivo ainda não transmite pra TV '
          + 'pelo Droppi. Abra o mesmo canal na TV, no '
          + 'mesmo perfil.' };
    if (!targets.length)
      return { ok: false, action: 'none', reason: 'no-tv',
        message: 'Nenhuma TV ou projetor online neste perfil '
          + 'agora. Abra o Droppi na TV com o mesmo perfil '
          + 'e tente de novo.' };
    if (kind === 'music')
      return { ok: true, action: 'transfer-music',
        reason: 'music', message: '' };
    if (kind === 'cine')
      return { ok: true, action: 'cast-video',
        reason: 'cast-video',
        message: 'O vídeo continua na TV do mesmo minuto. '
          + 'Este PC fica livre.' };
    return { ok: false, action: 'none', reason: 'live-tv',
      message: 'Canal ao vivo ainda não transmite pra TV '
        + 'pelo Droppi. Abra o mesmo canal na TV, no '
        + 'mesmo perfil.' };
  }
  const CAST_TIMEOUT_MS = 20000;
  /* Conteudo que pode ir pra TV sem URL assinada/token no
     payload (igual Android): so identidade do titulo. */
  function castKindOk(kind) {
    return kind === 'movie' || kind === 'series'
      || kind === 'archive';
  }
  /* Payload limpo: nenhum campo de URL/token/cabecalho
     atravessa, mesmo se quem monta errar. */
  const CAST_SIGNED_RE = /[?&](token|sig|signature|expires|expiry|key-pair-id|policy|auth|credential|x-amz-[^=&]*|x-goog-[^=&]*)=/i;
  /* Poster/backdrop do Cast: so http(s) publico. URL
     assinada perde query/fragmento e credencial embutida;
     data/blob/file (foto local) nao atravessa. */
  function castSafeImage(raw) {
    const s = String(raw || '').trim();
    if (!s || /^(data|blob|file):/i.test(s)) return '';
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:')
        return '';
      if (u.username || u.password
          || CAST_SIGNED_RE.test(u.search)) {
        u.username = ''; u.password = '';
        u.search = ''; u.hash = '';
      }
      return u.href.slice(0, 600);
    } catch (e) {
      return CAST_SIGNED_RE.test(s) ? '' : s.slice(0, 600);
    }
  }
  function castPayloadClean(payload) {
    if (!payload || typeof payload !== 'object'
        || Array.isArray(payload)) return false;
    const banned = ['url', 'stream', 'token', 'headers',
      'authorization', 'cookie', 'password', 'dek'];
    const dirty = (obj, depth) => {
      if (!obj || typeof obj !== 'object' || depth > 4)
        return !!obj && typeof obj === 'object';
      return Object.keys(obj).some(k =>
        banned.some(b => k.toLowerCase().includes(b))
        || (typeof obj[k] === 'string'
          && (CAST_SIGNED_RE.test(obj[k])
            || /^https?:\/\/[^/@\s]+@/i.test(obj[k])))
        || dirty(obj[k], depth + 1));
    };
    if (dirty(payload, 0)) return false;
    const item = payload.item;
    if (!item || typeof item !== 'object'
        || Array.isArray(item)) return false;
    return castKindOk(String(item.kind2 || ''))
      && !!String(item.id || '');
  }
  /* Confirmacao: ack do alvo confirma; silencio vira
     timeout honesto (recusa nao tem campo no schema). */
  function castState(commandId, ackedId, sentAt, nowMs,
      timeoutMs) {
    if (commandId && commandId === ackedId)
      return 'confirmed';
    if (nowMs - sentAt >= Math.max(1000, timeoutMs || 0))
      return 'timeout';
    return 'waiting';
  }
  /* ---------- DLNA/UPnP: TV sem o app (rede local) ----------
     Helpers puros do cast DLNA do PC: descoberta SSDP,
     descricao do renderer, SOAP AVTransport/
     RenderingControl, DIDL-Lite e reescrita de playlist
     HLS pro proxy local efemero (main.js). A URL assinada
     e os headers da fonte NUNCA vao pra TV: ela recebe
     so a URL do proxy neste PC, restrita ao IP dela.
     Limites honestos: Chromecast e AirPlay NAO sao
     implementados (protocolos fechados, sem SDK aqui);
     DLNA depende do formato que a TV aceita (MKV/HEVC/
     HLS podem ser recusados), legenda externa nao vai
     junto e seek/volume variam por modelo. Infantil:
     mesma regra do Cast Connect -- conteudo fora da
     restricao nao sai daqui (dlnaDecision); PIN de saida
     do perfil continua valendo onde ja valia. */
  const DLNA_AVTRANSPORT =
    'urn:schemas-upnp-org:service:AVTransport:1';
  const DLNA_RENDERING =
    'urn:schemas-upnp-org:service:RenderingControl:1';
  const DLNA_RENDERER_TYPE =
    'urn:schemas-upnp-org:device:MediaRenderer:1';
  function xmlEscape(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
  function xmlUnescape(v) {
    return String(v == null ? '' : v)
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) =>
        String.fromCodePoint(parseInt(h, 16) || 0))
      .replace(/&#(\d+);/g, (_m, d) =>
        String.fromCodePoint(parseInt(d, 10) || 0))
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }
  /* Texto de uma tag XML com ou sem prefixo de namespace
     (descricao/SOAP de TV varia muito de fabricante). */
  function dlnaTag(xml, tag) {
    const m = new RegExp('<(?:[A-Za-z0-9_-]+:)?' + tag
      + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?'
      + tag + '>', 'i').exec(String(xml || ''));
    return m ? xmlUnescape(m[1]).trim() : '';
  }
  /* Resposta SSDP (M-SEARCH): cabecalhos case-insensitive;
     sem LOCATION nao ha descricao pra buscar. */
  function dlnaParseSsdp(text) {
    const head = {};
    String(text || '').split(/\r?\n/).forEach(line => {
      const i = line.indexOf(':');
      if (i > 0) head[line.slice(0, i).trim().toLowerCase()]
        = line.slice(i + 1).trim();
    });
    if (!head.location) return null;
    return { location: head.location,
      st: head.st || head.nt || '', usn: head.usn || '',
      server: head.server || '' };
  }
  function dlnaIsRendererHint(hint) {
    const s = String((hint && hint.st) || '') + ' '
      + String((hint && hint.usn) || '');
    return /MediaRenderer|AVTransport/i.test(s);
  }
  function dlnaResolveUrl(raw, base) {
    if (!String(raw || '').trim()) return '';
    try {
      const u = new URL(String(raw || ''), base || undefined);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:')
          || u.username || u.password) return '';
      return u.href;
    } catch (e) { return ''; }
  }
  /* Descricao UPnP -> renderer utilizavel. Sem servico
     AVTransport com controlURL nao da pra transmitir:
     devolve null (TV que so anuncia MediaServer, por
     exemplo, nao entra na lista). URLBase manda nas
     URLs relativas quando presente. */
  function dlnaParseDescription(xml, location) {
    const text = String(xml || '');
    if (!text || text.length > 512 * 1024) return null;
    const base = dlnaResolveUrl(dlnaTag(text, 'URLBase'),
      location) || dlnaResolveUrl(location) || '';
    if (!base) return null;
    const services = [];
    const re = new RegExp('<(?:[A-Za-z0-9_-]+:)?service'
      + '(?:\\s[^>]*)?>([\\s\\S]*?)'
      + '</(?:[A-Za-z0-9_-]+:)?service>', 'gi');
    let m;
    while ((m = re.exec(text)) && services.length < 32) {
      const block = m[1];
      const type = dlnaTag(block, 'serviceType');
      const controlUrl = dlnaResolveUrl(
        dlnaTag(block, 'controlURL'), base);
      if (type && controlUrl) services.push({
        serviceType: type.slice(0, 160), controlUrl,
        eventUrl: dlnaResolveUrl(
          dlnaTag(block, 'eventSubURL'), base) });
    }
    const av = services.find(s =>
      /:AVTransport:\d+$/i.test(s.serviceType)) || null;
    if (!av) return null;
    const rc = services.find(s =>
      /:RenderingControl:\d+$/i.test(s.serviceType)) || null;
    return {
      friendlyName: sanitizeText(
        dlnaTag(text, 'friendlyName'), 60) || 'TV',
      manufacturer: sanitizeText(
        dlnaTag(text, 'manufacturer'), 60),
      modelName: sanitizeText(dlnaTag(text, 'modelName'), 60),
      udn: dlnaTag(text, 'UDN').slice(0, 120),
      deviceType: dlnaTag(text, 'deviceType').slice(0, 160),
      avTransport: av, renderingControl: rc,
    };
  }
  /* Corpo SOAP 1.1; args = [[nome, valor], ...] na ordem
     do servico (InstanceID primeiro nas acoes AV). */
  function dlnaSoapBody(serviceType, action, args) {
    const inner = (Array.isArray(args) ? args : [])
      .map(pair => '<' + pair[0] + '>'
        + xmlEscape(pair[1]) + '</' + pair[0] + '>')
      .join('');
    return '<?xml version="1.0" encoding="utf-8"?>'
      + '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/'
      + 'soap/envelope/" s:encodingStyle="http://schemas.'
      + 'xmlsoap.org/soap/encoding/"><s:Body>'
      + '<u:' + action + ' xmlns:u="'
      + xmlEscape(serviceType) + '">' + inner
      + '</u:' + action + '></s:Body></s:Envelope>';
  }
  function dlnaSoapFault(xml) {
    const text = String(xml || '');
    if (!/<(?:[A-Za-z0-9_-]+:)?Fault[\s>]/i.test(text))
      return null;
    return { code: dlnaTag(text, 'errorCode').slice(0, 20),
      description: sanitizeText(
        dlnaTag(text, 'errorDescription')
        || dlnaTag(text, 'faultstring'), 160) };
  }
  const dlnaSoapValue = (xml, tag) => dlnaTag(xml, tag);
  function dlnaTime(sec) {
    const t = Math.max(0, Math.floor(num(sec)));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    return h + ':' + String(m).padStart(2, '0') + ':'
      + String(s).padStart(2, '0');
  }
  function dlnaParseTime(raw) {
    const m = /^(\d+):(\d{1,2}):(\d{1,2})(?:\.\d+)?$/
      .exec(String(raw || '').trim())
      || /^(\d{1,2}):(\d{1,2})(?:\.\d+)?$/
        .exec(String(raw || '').trim());
    if (!m) return 0;
    return m.length === 4
      ? Number(m[1]) * 3600 + Number(m[2]) * 60
        + Number(m[3])
      : Number(m[1]) * 60 + Number(m[2]);
  }
  function dlnaMimeFor(url, contentType) {
    const ct = String(contentType || '').split(';')[0]
      .trim().toLowerCase();
    if (/^(video|audio)\/[a-z0-9.+-]+$/.test(ct)
        && ct !== 'video/x-matroska') return ct;
    if (ct === 'application/vnd.apple.mpegurl'
        || ct === 'application/x-mpegurl') return ct;
    let path = '';
    try { path = new URL(String(url || '')).pathname; }
    catch (e) { path = String(url || ''); }
    const ext = (path.match(/\.([a-z0-9]{2,5})$/i) || [])
      [1];
    const map = { mp4: 'video/mp4', m4v: 'video/mp4',
      mkv: 'video/x-matroska', webm: 'video/webm',
      avi: 'video/x-msvideo', mov: 'video/quicktime',
      ts: 'video/mp2t', m2ts: 'video/mp2t',
      mpg: 'video/mpeg', mpeg: 'video/mpeg',
      m3u8: 'application/vnd.apple.mpegurl',
      mp3: 'audio/mpeg', m4a: 'audio/mp4',
      aac: 'audio/aac', flac: 'audio/flac',
      ogg: 'audio/ogg', wav: 'audio/wav' };
    if (ext && map[ext.toLowerCase()])
      return map[ext.toLowerCase()];
    if (/\/m3u8\//i.test(path))
      return 'application/vnd.apple.mpegurl';
    return ct === 'video/x-matroska' ? ct : 'video/mp4';
  }
  /* DIDL-Lite do SetAVTransportURI: so titulo, URL do
     proxy local, mime/duracao e poster publico limpo
     (castSafeImage; assinado/local nunca atravessa). */
  function dlnaDidl(opts) {
    const o = opts || {};
    const mime = dlnaMimeFor(o.url, o.mime);
    const poster = castSafeImage(o.poster || '');
    const dur = num(o.durationSec) > 0
      ? ' duration="' + dlnaTime(o.durationSec) + '"' : '';
    const flags = 'DLNA.ORG_OP=01;DLNA.ORG_CI=0;'
      + 'DLNA.ORG_FLAGS=01700000000000000000000000000000';
    return '<DIDL-Lite xmlns="urn:schemas-upnp-org:'
      + 'metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.'
      + 'org/dc/elements/1.1/" xmlns:upnp="urn:schemas-'
      + 'upnp-org:metadata-1-0/upnp/">'
      + '<item id="0" parentID="-1" restricted="1">'
      + '<dc:title>' + xmlEscape(
        String(o.title || 'Droppi').slice(0, 200))
      + '</dc:title>'
      + '<upnp:class>object.item.videoItem.movie'
      + '</upnp:class>'
      + (poster ? '<upnp:albumArtURI>' + xmlEscape(poster)
        + '</upnp:albumArtURI>' : '')
      + '<res protocolInfo="http-get:*:' + mime + ':'
      + flags + '"' + dur + '>' + xmlEscape(o.url || '')
      + '</res></item></DIDL-Lite>';
  }
  /* Playlist HLS reescrita pro proxy: segmentos e URI=
     (chave/mapa/audio) viram URLs do proxy via mapUrl;
     a URL real (assinada) fica so neste PC. data: e
     linhas # sem URI passam intactas. mapUrl recebe o
     papel do filho ('playlist' variante/audio/iframe,
     'key' chave/mapa, 'segment' o resto) pra variante
     sem extensao tambem ser tratada como playlist. */
  function dlnaRewriteHls(text, baseUrl, mapUrl) {
    const map = (raw, role) => {
      const abs = dlnaResolveUrl(raw, baseUrl);
      if (!abs) return raw;
      const mapped = mapUrl(abs, role);
      return mapped || raw;
    };
    let nextRole = 'segment';
    return String(text || '').split(/\r?\n/).map(line => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        const tag = trimmed.toUpperCase();
        if (tag.startsWith('#EXT-X-STREAM-INF'))
          nextRole = 'playlist';
        else if (tag.startsWith('#EXTINF'))
          nextRole = 'segment';
        const role = /^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF)/
          .test(tag) ? 'playlist'
          : /^#EXT-X-(?:KEY|SESSION-KEY|MAP)/.test(tag)
            ? 'key' : 'segment';
        return line.replace(/URI="([^"]*)"/gi,
          (_m, uri) => 'URI="' + map(uri, role) + '"')
          .replace(/URI='([^']*)'/gi,
            (_m, uri) => "URI='" + map(uri, role) + "'")
          .replace(/URI=([^"',\s]+)/gi,
            (_m, uri) => 'URI=' + map(uri, role));
      }
      const role = nextRole;
      nextRole = 'segment';
      return map(trimmed, role);
    }).join('\n');
  }
  const dlnaNormalizeIp = ip => String(ip || '').trim()
    .toLowerCase().replace(/^\[|\]$/g, '')
    .replace(/^::ffff:/, '');
  /* Proxy so responde pro IP do renderer escolhido. */
  function dlnaIpAllowed(remoteIp, allowedIp) {
    const a = dlnaNormalizeIp(remoteIp);
    const b = dlnaNormalizeIp(allowedIp);
    return !!a && !!b && a === b;
  }
  /* Quem pode mandar pra TV DLNA: sem conta (rede local,
     convidado incluido), mas infantil so com conteudo
     permitido e so com fonte http(s) tocando -- download
     offline/local nao sai deste PC por aqui. */
  function dlnaDecision(opts) {
    const o = opts || {};
    if (o.profile && o.profile.kids
        && o.contentAllowed !== true)
      return { ok: false, action: 'none', reason: 'kids',
        message: 'Este título não entra no perfil '
          + 'infantil, então também não vai pra TV.' };
    if (o.mediaKind !== 'cine' && o.mediaKind !== 'tv')
      return { ok: false, action: 'none',
        reason: 'unsupported',
        message: 'Isso não transmite pra TV sem o app.' };
    if (!o.hasSource)
      return { ok: false, action: 'none',
        reason: 'no-source',
        message: 'A fonte atual não dá pra mandar pra TV '
          + 'sem o app (download offline fica neste PC).' };
    return { ok: true, action: 'cast-dlna',
      reason: 'dlna',
      message: 'TV na mesma rede, sem precisar do Droppi '
        + 'nela. O PC precisa ficar ligado tocando o '
        + 'proxy local.' };
  }
  /* Espelhar tela x Enviar pra TV (escolha do icone cast):
     "Enviar" e o que o Droppi faz (Connect/DLNA, so o
     filme vai). "Espelhar" quem faz e o sistema do PC
     (Miracast/AirPlay/Chromecast sao protocolos fechados
     sem SDK aqui): o app so explica o caminho honesto,
     sem fingir que espelha por conta propria. */
  function castMirrorGuide(platform) {
    const p = String(platform || '').toLowerCase();
    const honest = 'O Droppi não espelha a tela por '
      + 'conta própria: quem espelha é o sistema do PC. '
      + 'Se a TV não aparecer na lista do sistema, ela '
      + 'pode não ter esse recurso ou estar em outra rede '
      + 'Wi-Fi. Nesse caso, use Enviar para TV.';
    if (p === 'win32' || p === 'windows')
      return { platform: 'win32',
        title: 'Espelhar pelo Windows (Win+K)',
        steps: [
          'Aperte as teclas Win + K juntas no teclado.',
          'Escolha sua TV na lista que o Windows mostrar '
            + 'e aguarde conectar.',
          'A TV vira um monitor: tudo que aparece neste '
            + 'PC aparece nela, e o filme continua '
            + 'tocando aqui. Pra parar, Win + K de novo '
            + 'e Desconectar.',
        ],
        note: 'Isso usa o Miracast do Windows. '
          + 'Chromecast não aparece no Win+K e AirPlay '
          + 'não existe no Windows: pra Chromecast, o '
          + 'caminho é o botão Transmitir do Chrome, fora '
          + 'do Droppi. ' + honest };
    if (p === 'darwin' || p === 'macos')
      return { platform: 'darwin',
        title: 'Espelhar pelo Mac (AirPlay)',
        steps: [
          'Abra a Central de Controle do macOS.',
          'Toque em Espelhamento de Tela e escolha sua '
            + 'TV na lista.',
          'A TV mostra tudo que aparece neste Mac. Pra '
            + 'parar, volte na Central de Controle e '
            + 'desconecte.',
        ],
        note: 'Isso usa o AirPlay da Apple e só funciona '
          + 'em TV com AirPlay. ' + honest };
    return { platform: 'linux',
      title: 'Espelhar pelo Linux',
      steps: [
        'O Linux não tem um botão único de espelhar que '
          + 'funcione em toda TV.',
        'TV com Miracast: se o app GNOME Network '
          + 'Displays estiver instalado, abra ele e '
          + 'escolha sua TV.',
        'Chromecast: abra o Chrome, menu de três pontos '
          + '> Transmitir, e escolha o Chromecast '
          + '(espelha a aba ou a tela, fora do Droppi).',
        'A TV mostra tudo que aparece neste PC, e o '
          + 'filme continua tocando aqui.',
      ],
      note: 'AirPlay não tem suporte oficial no Linux. '
        + honest };
  }
  /* Aviso curto de privacidade (Ajustes/Conta): o que fica
     neste PC, o que sincroniza e o limite honesto da
     escrita cifrada desligada. Sem e-mail/UID/token. */
  function privacyNoticeLines() {
    return [
      'Neste PC: downloads, pré-cache, PIN infantil, tema '
        + 'e legendas ficam só aqui, separados por conta e '
        + 'perfil. Convidado não sincroniza.',
      'Na nuvem da sua conta: perfis, curtidas, playlists, '
        + 'continuar assistindo, fila e a música entre '
        + 'aparelhos sincronizam entre PC, celular e '
        + 'projetor.',
      'Limite atual: a escrita cifrada E2E v3 ainda está '
        + 'desligada nesta versão. Não trate a nuvem como '
        + 'cifrada de ponta a ponta até ela ser ligada e '
        + 'confirmada nos seus aparelhos.',
    ];
  }
  const deletionConfirmationOk = text =>
    String(text || '').trim().toUpperCase() === 'EXCLUIR';
  function deletionReauthKind(provider) {
    const p = String(provider || '').toLowerCase();
    if (p === 'password') return 'password';
    if (p.includes('google')) return 'google-recent';
    return 'recent-login';
  }

  /* Capas de musica em alta qualidade (paridade Android):
     a URL guardada costuma ser pequena (=w120 do YTM,
     hqdefault 480, 150x150 do Saavn) e esticada no player
     virava borrao. coverCandidates devolve a maior versao
     publica que cabe no alvo da superficie (lista 226,
     card 544, player 1200) e os fallbacks em ordem, sem
     distorcer proporcao. URL assinada/credencial nunca
     atravessa: perde query/fragmento como no castSafeImage.
     So https (http de host publico conhecido sobe pra
     https); data/blob local fica como esta. */
  const COVER_KNOWN_HOSTS = /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com|jiosaavn\.com|saavncdn\.com|mzstatic\.com|scdn\.co|dzcdn\.net|wikimedia\.org)$/i;
  function coverBase(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(data|blob):/i.test(s)) return s.slice(0, 600);
    let u;
    try { u = new URL(s); } catch (e) { return ''; }
    if (u.protocol === 'http:'
        && COVER_KNOWN_HOSTS.test(u.hostname))
      u.protocol = 'https:';
    if (u.protocol !== 'https:' && u.protocol !== 'http:')
      return '';
    if (u.username || u.password
        || CAST_SIGNED_RE.test(u.search)) {
      u.username = ''; u.password = '';
      u.search = ''; u.hash = '';
    }
    return u.href.slice(0, 600);
  }
  function coverCandidates(raw, targetPx) {
    const base = coverBase(raw);
    if (!base) return [];
    if (/^(data|blob):/i.test(base)) return [base];
    if (base.startsWith('http://')) {
      const secure = 'https://' + base.slice(7);
      return [secure, base];
    }
    const target = Math.max(64,
      Math.min(1600, Math.round(num(targetPx)) || 544));
    const out = [];
    const push = u => {
      if (u && !out.includes(u)) out.push(u.slice(0, 600));
    };
    let host = '';
    try { host = new URL(base).hostname; } catch (e) {}
    const yt = base.match(
      /^(https:\/\/i\.ytimg\.com\/vi\/[^/]+\/)(?:default|mqdefault|hqdefault|sddefault|maxresdefault)(\.jpg.*)$/i);
    if (yt) {
      const tiers = target > 640
        ? ['maxresdefault', 'sddefault', 'hqdefault']
        : target > 480 ? ['sddefault', 'hqdefault']
        : target > 320 ? ['hqdefault', 'mqdefault']
        : ['mqdefault', 'hqdefault'];
      tiers.forEach(t => push(yt[1] + t + '.jpg'));
      push(base);
      return out;
    }
    if (/(^|\.)(googleusercontent\.com|ggpht\.com)$/i
        .test(host)) {
      const wh = base.match(/=w(\d+)-h(\d+)/);
      if (wh) {
        const ow = Number(wh[1]), oh = Number(wh[2]);
        if (ow > 0 && oh > 0
            && Math.max(ow, oh) < target) {
          const k = target / Math.max(ow, oh);
          push(base.replace(/=w\d+-h\d+[^&]*/,
            '=w' + Math.max(1, Math.round(ow * k))
            + '-h' + Math.max(1, Math.round(oh * k))
            + '-l90-rj'));
        }
      } else {
        const sq = base.match(/=s(\d+)/);
        if (sq && Number(sq[1]) < target)
          push(base.replace(/=s\d+[^&]*/, '=s' + target));
        else if (!sq && !base.includes('='))
          push(base + '=s' + target);
      }
      push(base);
      return out;
    }
    if (/(^|\.)(jiosaavn\.com|saavncdn\.com)$/i.test(host)
        || /(?:^|\/)(?:50x50|150x150)(?:\/|\.)/.test(base)) {
      if (target > 150)
        push(base.replace(/150x150/g, '500x500')
          .replace(/50x50/g, '500x500'));
      push(base);
      return out;
    }
    if (/(^|\.)mzstatic\.com$/i.test(host)) {
      const m = base.match(/\/(\d+)x(\d+)(bb)?\.(jpg|png|webp)/i);
      if (m && Number(m[1]) < target)
        push(base.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)/i,
          '/' + target + 'x' + target + 'bb.$2'));
      push(base);
      return out;
    }
    if (/(^|\.)dzcdn\.net$/i.test(host)) {
      const m = base.match(/\/(\d+)x(\d+)-/);
      if (m && Number(m[1]) < target)
        push(base.replace(/\/\d+x\d+-/,
          '/' + Math.min(1000, target) + 'x'
          + Math.min(1000, target) + '-'));
      push(base);
      return out;
    }
    /* Generico com parametro de largura conhecido: sobe so
       o numero, sem inventar caminho novo. */
    try {
      const u = new URL(base);
      let changed = false;
      ['w', 'width'].forEach(k => {
        const v = Number(u.searchParams.get(k));
        if (v > 0 && v < target) {
          u.searchParams.set(k, String(target));
          changed = true;
        }
      });
      if (changed) push(u.href);
    } catch (e) {}
    push(base);
    return out;
  }
  const coverPick = (raw, targetPx) =>
    coverCandidates(raw, targetPx)[0] || '';
  /* Maior thumbnail do metadado (nao a ultima da lista):
     ordena por largura/area e ja devolve no alvo. */
  function coverFromThumbs(list, targetPx) {
    const arr = (Array.isArray(list) ? list : [])
      .filter(t => t && (t.url || t.src));
    if (!arr.length) return '';
    const best = arr.slice().sort((a, b) =>
      ((Number(b.width) || 0) * (Number(b.height) || 1))
      - ((Number(a.width) || 0)
        * (Number(a.height) || 1)))[0];
    return coverPick(best.url || best.src, targetPx);
  }

  /* ---------- descanso de tela (estilo Netflix) ----------
     Espelho do ScreensaverCore.java: pausado por mais de
     1 min sem interacao mostra o cartao da obra sobre o
     quadro escurecido; qualquer tecla/mouse/clique acorda
     sem executar a acao. Nunca em PiP, aba oculta, modal
     ou painel aberto. */
  const SAVER_IDLE_MS = 60000;
  function saverEligible(o) {
    o = o || {};
    return !!(o.playerOpen && o.paused && o.started
      && !o.ended && !o.blocked);
  }
  /* 'show' | 'hide' | 'none' */
  function saverDecide(now, pausedSince, eligible, shown) {
    if (!eligible) return shown ? 'hide' : 'none';
    if (shown || !pausedSince) return 'none';
    return now - pausedSince >= SAVER_IDLE_MS
      ? 'show' : 'none';
  }
  function saverEpisodeLine(series, season, episode, epName) {
    if (!series || !(season > 0) || !(episode > 0)) return '';
    const name = String(epName || '').trim();
    return name
      ? 'T' + season + ':E' + episode + '  ·  ' + name
      : 'Temporada ' + season + '  ·  Episódio ' + episode;
  }
  function saverRemainingLabel(posSec, durSec) {
    if (!(durSec > 0)) return '';
    const left = Math.max(0, durSec - Math.max(0, posSec));
    if (left < 60) return 'Falta menos de 1 min';
    const min = Math.round(left / 60);
    if (min < 60) return 'Faltam ' + min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return 'Faltam ' + h + 'h'
      + (m ? ' ' + (m < 10 ? '0' : '') + m + 'min' : '');
  }
  function saverProgressFrac(posSec, durSec) {
    if (!(durSec > 0)) return 0;
    return Math.max(0, Math.min(1,
      Math.max(0, posSec) / durSec));
  }

  const api = { sanitizeText, diagText, watchNext,
    SAVER_IDLE_MS, saverEligible, saverDecide,
    saverEpisodeLine, saverRemainingLabel,
    saverProgressFrac,
    profileInitials, linuxDesktopEntry, linuxInstallCommand,
    isStaleUpdatePart,
    PRECACHE_CAP_BYTES, PRECACHE_FILE_MAX_BYTES,
    precachePlan, precacheEvict,
    CAST_TV_PLATFORMS, CAST_TIMEOUT_MS, castTargets,
    castDecision, castKindOk, castPayloadClean, castSafeImage,
    castState, DLNA_AVTRANSPORT, DLNA_RENDERING,
    DLNA_RENDERER_TYPE, xmlEscape, xmlUnescape, dlnaTag,
    dlnaParseSsdp, dlnaIsRendererHint, dlnaResolveUrl,
    dlnaParseDescription, dlnaSoapBody, dlnaSoapFault,
    dlnaSoapValue, dlnaTime, dlnaParseTime, dlnaMimeFor,
    dlnaDidl, dlnaRewriteHls, dlnaNormalizeIp,
    dlnaIpAllowed, dlnaDecision, castMirrorGuide,
    coverBase, coverCandidates, coverPick,
    coverFromThumbs,
    privacyNoticeLines, deletionConfirmationOk,
    deletionReauthKind,
    sourceQuality, spanishOnlySource, movieSourceRows,
    QUALITY_BUCKETS, QUALITY_LABELS, qualityBucket,
    sourceLangBucket, groupCustomSources,
    customGroupSources, customFailMessage,
    deadProbeNextIndex,
    scrubSourceField, normOrigin, bareSourceName,
    sourceMatchRank, lastSourceEntry, upsertLastSource,
    preferLastSource,
    shouldShowPatchNotes, shortUpdateSummary,
    sourceLang, cleanAddonBase, cleanStreamHeaders,
    streamHeadersOf, resolveStreamUrl, streamKind,
    normalizeStreamId,
    playlistKindFromContent, probeDecision,
    hlsDrmKind, dashDrmKind,
    mediaProxyUrl, parseMediaProxyHeaders,
    rewriteHlsPlaylist: dlnaRewriteHls, sourceFailMessage,
    RD_FRESH_MS, rdPendingSource, sourceListed,
    rdNeedsResolve, rdOriginLike, sourceDedupKey,
    hlsConfigForKind, stallStartMsFor,
    parseExtinf, commonsSources,
    archiveCandidates, archiveSource, ARCHIVE_UA,
    ARCHIVE_CLASSICS_QUERY, ARCHIVE_CARTOONS_QUERY,
    archiveAudioStatus, archiveAudioLabel, archivePick,
    archiveSearchUrl, archiveRowItems, validateAddonPack,
    packUrlError, subtitleState, subtitleBytesOk, SUB_MAX_BYTES,
    seekErrorDecision, seekStallDecision,
    SEEK_TOLERANCE_MS, SEEK_MAX_RECOVERIES,
    playbackRecoveryDecision, stallLimitMs,
    PLAYED_MIN_ADVANCE_SEC, PLAYBACK_MAX_RECOVERIES,
    PLAYBACK_RECOVERY_RESET_SEC,
    RESUME_MIN_SEC, resumeTargetSec, pendingResumeDecision,
    progressSaveAllowed, capturedResume, rangeSlicePlan,
    nextEpisode, FINISH_RATIO, NEAR_RATIO, NEAR_LEFT_MS,
    parseAgeRating, kidsAllowed, kidsFilter, kidsMaxAge,
    validPin, pinAttempt, PIN_MAX_FAILS, PIN_LOCK_MS,
    subStyle, SUB_DEFAULT, SUB_COLORS,
    HOME_SHORTCUT_IDS, HOME_SHORTCUTS_KIDS,
    HOME_DEFAULT_PINNED, resolveHomeLayout, moveHomeItem,
    toggleHomeHidden, toggleHomePinned, mergeHomeLayout,
    HISTORY_KINDS, unifiedHistory, recordTvHistory,
    groupUniversalResults, universalHasAny,
    PLAYLIST_FOR_YOU_TTL_MS, HOME_PLAYLIST_MAX,
    HOME_COLLECTION_MAX, HOME_SONG_ROW_MAX,
    HOME_PLAYLIST_AFTER_SONG_ROWS, cleanYtmPlaylist,
    dedupeYtmPlaylists, kidsPlaylistAllowed,
    playlistForYouQueries, playlistCacheFresh,
    albumTitleKey, albumArtistOf, albumTypeOf,
    albumSearchScore, sortAlbumsForSearch,
    exactAlbumForSearch,
    weakNetProfile, sourceHeight, weakSourceOrder,
    weakAudioOrder, hlsCapLevel,
    profileChrome, SEARCH_PLACEHOLDERS, searchPlaceholder,
    kidsCatalogPlan, denseKidsItems,
    STATS_KINDS, emptyStats, cleanStats, statsRecord,
    statsSummary, cleanShareText, shareText,
    COLLECTION_KINDS, cleanCollectionItem,
    cleanCollections, collectionCreate, collectionRename,
    collectionDelete, collectionAddItem,
    collectionRemoveItem, downloadVisible,
    downloadsSummary, downloadResumePlan,
    SMART_DL_MAX_COUNT, SMART_DL_CAP_BYTES,
    SMART_DL_RANK_MAX, SMART_DL_REPEAT_MIN,
    SMART_DL_TARGET_KBPS, SMART_DL_DISK_RESERVE_BYTES,
    smartRepeatEligible, smartPlayCounted,
    smartCapBytes, smartDiskTight,
    smartAudioKbps, smartAudioOrder,
    smartScore, smartRank,
    smartCooldownMs, smartInCooldown, smartPick,
    smartEvictPlan, smartGate, audioStable,
    clipPreloadGate,
    addonTvType, addonEncId, addonTvCatalogUrl,
    addonTvExtraDefs, addonTvMetas, addonStreamsOf,
    addonTvNextSkip, addonTvStreamRank, addonTvPrograms,
    addonStreamAttempts, addonMetaStreams,
    tvChannelKey, tvSourceRank, tvHealthRank, tvConfirmedDead,
    groupTvChannels, tvBucketOf, tvDestaque,
    parseSubtitles, subtitleCueAt, subtitleLangGroup,
    decodeSubtitleBytes, subtitleTime,
    epgChannelAllowed, parseEpgTime, normalizeProgram,
    cleanPrograms, programsFromChannel, parseXmltv,
    epgProgramAllowed, epgClock, epgForChannel,
    THEME_DENSITIES, THEME_TEXTS, cleanTheme, resolveTheme,
    kidsMusicAllowed, REMOTE_COMMAND_TYPES,
    remotePayloadSongs, remoteCommandDecision,
    IMPORT_MAX_TRACKS, parsePlaylistLink, playlistFetchPlan,
    cleanImportTrack, dedupeImportTracks, parseSpotifyEmbed,
    parseYoutubeFeed, parseManualTracks, matchImportTrack,
    cleanImportedSong, buildImportedPlaylist,
    cleanImportedPlaylists, mergeImportedPlaylist,
    parseYoutubePlaylistInput, youtubePlaylistIdOk,
    youtubeImportFailure, importPreviewPlan,
    TRAKT_API_BASE, cleanTraktConfig, traktReady,
    maskSecret, traktRequestPlan, traktItem, traktDedupe, traktSyncPayload,
    traktCachedItem, traktCacheClean, traktMediaIds,
    traktWatchlistItem, traktPendingClean,
    traktPendingMerge,
    traktScrobblePayload, traktErrorMessage,
    traktFallbackNotice };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilFeatures = api;
})(typeof window !== 'undefined' ? window : globalThis);
