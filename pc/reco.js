// Sugestoes do Lil Hub PC (v2.0.1) no mesmo formato de gosto do
// Android (Taste.java, chave taste_<perfil>): o PC le o que o
// celular/projetor aprenderam e grava de volta igual, entao a
// recomendacao melhora nos tres. Ranking de filmes/series junta
// gosto + nota + ano + posicao no catalogo + diversidade, com
// deduplicacao global (nada repete na mesma tela/rolagem).
(function (root) {
  "use strict";
  const norm = s => String(s || "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ").replace(/ +/g, " ").trim();
  const GENRE_ALIAS = {
    action: "Ação", acao: "Ação", adventure: "Aventura",
    aventura: "Aventura", animation: "Animação", animacao: "Animação",
    anime: "Anime", comedy: "Comédia", comedia: "Comédia",
    crime: "Crime", documentary: "Documentário",
    documentario: "Documentário", drama: "Drama", family: "Família",
    familia: "Família", fantasy: "Fantasia", fantasia: "Fantasia",
    history: "História", historia: "História", horror: "Terror",
    terror: "Terror", music: "Musical", musical: "Musical",
    mystery: "Mistério", misterio: "Mistério", romance: "Romance",
    "science fiction": "Ficção científica",
    "sci fi": "Ficção científica",
    "ficcao cientifica": "Ficção científica",
    ficcao: "Ficção científica", thriller: "Suspense",
    suspense: "Suspense", war: "Guerra", guerra: "Guerra",
    western: "Faroeste", faroeste: "Faroeste", kids: "Infantil",
    infantil: "Infantil", sport: "Esporte", esporte: "Esporte",
    reality: "Reality", news: "Notícias", noticias: "Notícias",
  };
  const GENRE_EN = { "Ação": "Action", "Aventura": "Adventure",
    "Animação": "Animation", "Anime": "Animation",
    "Comédia": "Comedy", "Crime": "Crime",
    "Documentário": "Documentary", "Drama": "Drama",
    "Família": "Family", "Fantasia": "Fantasy",
    "História": "History", "Terror": "Horror",
    "Musical": "Music", "Mistério": "Mystery",
    "Romance": "Romance", "Ficção científica": "Science Fiction",
    "Suspense": "Thriller", "Guerra": "War",
    "Faroeste": "Western", "Infantil": "Kids",
    "Esporte": "Sport" };
  const TERMS = [["trap", ["trap"]], ["hip-hop", ["hip hop", "rap"]],
    ["drill", ["drill"]], ["phonk", ["phonk"]],
    ["funk", ["funk", "mandelao"]], ["sertanejo", ["sertanejo", "modao"]],
    ["pagode", ["pagode"]], ["samba", ["samba"]],
    ["forró", ["forro", "piseiro"]], ["arrocha", ["arrocha"]],
    ["pop", ["pop"]], ["K-pop", ["kpop", "k pop"]],
    ["rock", ["rock"]], ["indie", ["indie"]], ["metal", ["metal"]],
    ["chill", ["chill", "lofi", "lo fi", "acustico"]],
    ["gospel", ["gospel", "louvor"]], ["MPB", ["mpb", "bossa nova"]],
    ["eletrônica", ["eletronica", "edm", "house", "dj"]],
    ["R&B", ["r b", "rnb"]], ["jazz", ["jazz"]],
    ["reggae", ["reggae"]], ["latino", ["reggaeton", "latino"]],
    ["anime", ["anime", "opening"]]];
  function parseGenres(genres) {
    const list = Array.isArray(genres) ? genres
      : String(genres || "").split(/[,;|]/);
    const out = [];
    for (const g of list) {
      const name = GENRE_ALIAS[norm(g)] || String(g || "").trim();
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  }
  function cleanArtist(a) {
    return String(a || "").replace(/ - Topic$/i, "")
      .split(/\s+(?:feat\.?|ft\.?|with)\s+/i)[0].trim();
  }
  function inferTerms(text) {
    const hay = " " + norm(text) + " ";
    return TERMS.filter(([, kws]) => kws.some(k =>
      hay.includes(" " + k + " ") || hay.includes(" " + k)))
      .map(([name]) => name);
  }
  function taste(raw) {
    let o = {};
    try { o = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}); }
    catch (e) { o = {}; }
    for (const k of ["artists", "terms", "videoGenres", "channels",
        "channelCats", "videoTypes", "bucketCounts", "bucketArtists",
        "bucketTerms", "bucketGenres"])
      if (!o[k] || typeof o[k] !== "object") o[k] = {};
    for (const k of ["events", "plays", "likes", "skips", "completes",
        "repeats"]) o[k] = Number(o[k]) || 0;
    return o;
  }
  const squash = w => {
    const x = Number(w) || 0;
    return x / (1 + Math.abs(x));
  };
  function weightIgnoreCase(map, key) {
    const n = norm(key);
    for (const k of Object.keys(map || {}))
      if (norm(k) === n) return Number(map[k]) || 0;
    return 0;
  }
  function bump(map, key, w) {
    if (!key) return;
    const existing = Object.keys(map).find(k => norm(k) === norm(key));
    const k = existing || key;
    map[k] = (Number(map[k]) || 0) + w;
    const keys = Object.keys(map);
    if (keys.length > 120) {
      keys.sort((a, b) => Math.abs(map[a]) - Math.abs(map[b]));
      delete map[keys[0]];
    }
  }
  function decay(o) {
    const now = Date.now();
    const days = Math.max(0, (now - (Number(o.updatedAt) || now))
      / 86400000);
    if (days > 0.01) {
      const f = Math.pow(0.5, days / 30);
      for (const k of ["artists", "terms", "videoGenres", "channels",
          "channelCats", "videoTypes", "bucketArtists",
          "bucketTerms", "bucketGenres"])
        for (const key of Object.keys(o[k])) {
          o[k][key] *= f;
          if (Math.abs(o[k][key]) < 0.02) delete o[k][key];
        }
    }
    o.updatedAt = now;
    return o;
  }
  function bucket() {
    const h = new Date().getHours();
    return h < 6 ? "madrugada" : h < 12 ? "manha"
      : h < 18 ? "tarde" : "noite";
  }
  function recordSong(raw, song, weight, event) {
    const o = decay(taste(raw));
    let w = Math.max(-5, Math.min(5, Number(weight) || 0));
    const ev = String(event || "play").toLowerCase();
    if (ev === "skip") { w = w === 0 ? -0.5 : -Math.abs(w); o.skips++; }
    else if (ev === "unlike") { w = w === 0 ? -2 : -Math.abs(w); o.likes = Math.max(0, o.likes - 1); }
    else if (ev === "like") { w = w === 0 ? 2 : Math.abs(w); o.likes++; }
    else if (ev === "complete") { w = w === 0 ? 1 : Math.abs(w); o.completes++; }
    else { if (w === 0) w = 0.5; o.plays++; }
    const artist = cleanArtist(song && song.artist);
    const b = bucket();
    bump(o.bucketCounts, b, 1);
    if (artist) {
      bump(o.artists, artist, w);
      bump(o.bucketArtists, b + "|" + norm(artist), w * 0.5);
    }
    const found = inferTerms([song && song.title, artist,
      song && song.album].join(" "));
    const tw = found.length ? (w * 0.7) / (1 + 0.3 * (found.length - 1)) : 0;
    for (const t of found) {
      bump(o.terms, t, tw);
      bump(o.bucketTerms, b + "|" + t, tw * 0.5);
    }
    if (w > 0 && song && song.title) {
      o.lastSongTitle = String(song.title).trim();
      o.lastSongArtist = artist;
    }
    o.events++;
    return o;
  }
  function recordVideo(raw, item, weight) {
    const o = decay(taste(raw));
    let w = Math.max(-5, Math.min(5, Number(weight) || 0));
    if (w === 0) w = 1;
    const b = bucket();
    bump(o.bucketCounts, b, 1);
    const found = parseGenres(item && item.genres);
    const gw = found.length ? (w * 0.9) / Math.sqrt(found.length) : 0;
    for (const g of found) {
      bump(o.videoGenres, g, gw);
      bump(o.bucketGenres, b + "|" + g, gw * 0.5);
    }
    if (item && item.type) bump(o.videoTypes, item.type, w);
    if (w > 0 && item && item.title) o.lastVideoTitle = item.title;
    o.events++;
    return o;
  }
  function topKeys(map, n) {
    return Object.entries(map || {})
      .filter(([, v]) => Number(v) > 0)
      .sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  }
  function hasTaste(o) {
    o = taste(o);
    return o.events > 0 && (topKeys(o.artists, 1).length
      || topKeys(o.terms, 1).length
      || topKeys(o.videoGenres, 1).length);
  }
  function scoreSong(raw, song) {
    const o = taste(raw);
    let score = 0;
    const artist = cleanArtist(song && song.artist);
    if (artist) {
      score += 2 * squash(weightIgnoreCase(o.artists, artist));
      score += 0.3 * squash(o.bucketArtists[
        bucket() + "|" + norm(artist)] || 0);
    }
    const found = inferTerms([song && song.title, artist].join(" "));
    if (found.length) {
      let sum = 0;
      for (const t of found) {
        sum += squash(o.terms[t] || 0);
        sum += 0.25 * squash(o.bucketTerms[bucket() + "|" + t] || 0);
      }
      score += 1.2 * (sum / Math.sqrt(found.length));
    }
    return score;
  }
  function scoreVideo(raw, item) {
    const o = taste(raw);
    const found = parseGenres(item && item.genres);
    if (!found.length) return 0;
    let sum = 0, best = -1;
    for (const g of found) {
      let s = squash(o.videoGenres[g] || 0);
      s += 0.25 * squash(o.bucketGenres[bucket() + "|" + g] || 0);
      sum += s; best = Math.max(best, s);
    }
    return 1.6 * (sum / found.length) + 0.6 * best;
  }
  const itemKey = it => it ? (it.type || "") + "|" + (it.imdbId || it.id || "") : "";
  const songKey = s => s ? (s.id || norm(s.title) + "|" + norm(s.artist)) : "";
  const songTitleKey = s => norm(String(s && s.title || "")
    .replace(/\(.*?\)|\[.*?\]/g, "")) + "|" + norm(cleanArtist(s && s.artist));
  /** Ranking com diversidade: gosto manda, nota/ano/posicao
   *  ajudam, genero repetido perde forca a cada escolha. */
  function rankItems(items, rawTaste, opts) {
    opts = opts || {};
    const seen = opts.seen || new Set();
    const pool = [], poolSeen = new Set();
    (items || []).forEach((it, i) => {
      if (!it || !it.id) return;
      const key = itemKey(it);
      if (seen.has(key) || seen.has(it.id) || poolSeen.has(key)
          || poolSeen.has(it.id)) return;
      poolSeen.add(key); poolSeen.add(it.id);
      const year = parseInt(it.year, 10) || 0;
      const nowYear = new Date().getFullYear();
      let score = 2.4 * scoreVideo(rawTaste, it);
      if (it.rating > 0) score += (it.rating - 6.5) * 0.35;
      if (year) score += Math.max(-0.5,
        0.7 - Math.max(0, nowYear - year) * 0.05);
      score += Math.max(0, 0.8 - i * 0.02); // posicao no catalogo
      if (opts.explore) {
        let h = 0;
        const str = key + "|" + (opts.seed || 0);
        for (let j = 0; j < str.length; j++)
          h = (h * 31 + str.charCodeAt(j)) >>> 0;
        score += ((h % 1000) / 1000 - 0.5) * 0.5;
      }
      pool.push({ it, score, genres: parseGenres(it.genres) });
    });
    const out = [], genreCount = {};
    while (pool.length && out.length < (opts.limit || 24)) {
      let pick = 0, best = -Infinity;
      pool.forEach((p, i) => {
        let v = p.score;
        for (const g of p.genres) v -= (genreCount[g] || 0) * 0.18;
        if (v > best) { best = v; pick = i; }
      });
      const [chosen] = pool.splice(pick, 1);
      out.push(chosen.it);
      seen.add(itemKey(chosen.it)); seen.add(chosen.it.id);
      for (const g of chosen.genres)
        genreCount[g] = (genreCount[g] || 0) + 1;
    }
    return out;
  }
  function dedupeSongs(songs, seen) {
    const ids = seen || new Set();
    const titles = new Set();
    return (songs || []).filter(s => {
      if (!s || !s.id) return false;
      const tk = songTitleKey(s);
      if (ids.has(s.id) || titles.has(tk)) return false;
      ids.add(s.id); titles.add(tk);
      return true;
    });
  }
  /* Fila (autoplay): a ordem do radio do YTM ja e a
     similaridade com a musica-semente. Gosto/curtida so
     desempata entre parecidas -- ajuste limitado a poucas
     posicoes, nunca traz musica de outro estilo pra frente
     das primeiras similares. Homes usam o ranking normal
     (gosto manda), sem preserveOrder. */
  function rankSongs(songs, rawTaste, opts) {
    opts = opts || {};
    const seen = opts.seen || new Set();
    const preserve = !!opts.preserveOrder;
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const pool = dedupeSongs(songs, new Set(seen)).map((s, i) => ({
      s, i, score: preserve
        ? -i + clamp(scoreSong(rawTaste, s), -2, 2) * 0.75
          + (opts.knownIds && opts.knownIds.has(s.id) ? 0.4 : 0)
        : 2.2 * scoreSong(rawTaste, s)
          + Math.max(0, 0.9 - i * 0.03)
          + (opts.knownIds && opts.knownIds.has(s.id) ? 0.4 : 0),
    }));
    const out = [], perArtist = {};
    let lastArtist = "";
    const cap = preserve ? 6 : 3;
    const artistPenalty = preserve ? 0.3 : 0.7;
    const repeatPenalty = preserve ? 0.35 : 0.8;
    while (pool.length && out.length < (opts.limit || 30)) {
      let pick = -1, best = -Infinity;
      pool.forEach((p, i) => {
        const ak = norm(cleanArtist(p.s.artist));
        if ((perArtist[ak] || 0) >= cap) return;
        let v = p.score - (perArtist[ak] || 0) * artistPenalty;
        if (ak && ak === lastArtist) v -= repeatPenalty;
        if (v > best || (preserve && v === best && pick >= 0
            && p.i < pool[pick].i)) { best = v; pick = i; }
      });
      if (pick < 0) break;
      const [chosen] = pool.splice(pick, 1);
      out.push(chosen.s);
      seen.add(chosen.s.id);
      const ak = norm(cleanArtist(chosen.s.artist));
      perArtist[ak] = (perArtist[ak] || 0) + 1;
      lastArtist = ak;
    }
    return out;
  }
  /* Conhecida (curtida/playlist/historico) so entra na fila
     se for parecida de verdade com a semente: mesmo album,
     mesmo artista, ou artista que o proprio radio da
     semente trouxe (similaridade real do YTM). Gosto alto
     sozinho nao abre a porta -- era isso que misturava
     outro estilo na fila dizendo que era pelo gosto.
     Devolve o motivo honesto, ou null se nao entra. */
  function queueKnownReason(song, seed, radioSongs) {
    if (!song || !seed || song.id === seed.id) return null;
    const artistKey = s => norm(cleanArtist(s && s.artist));
    const sameArtist = (song.artistId && seed.artistId
        && song.artistId === seed.artistId)
      || (artistKey(song) && artistKey(song) === artistKey(seed));
    const sameAlbum = (song.albumId && seed.albumId
        && song.albumId === seed.albumId)
      || (sameArtist && norm(song.album)
        && norm(song.album) === norm(seed.album));
    if (sameAlbum) return "Do mesmo álbum";
    if (sameArtist)
      return "Mais de " + cleanArtist(seed.artist);
    const radioArtists = new Set(), radioArtistIds = new Set();
    (radioSongs || []).forEach(s => {
      if (!s) return;
      if (artistKey(s)) radioArtists.add(artistKey(s));
      if (s.artistId) radioArtistIds.add(s.artistId);
    });
    if ((song.artistId && radioArtistIds.has(song.artistId))
        || (artistKey(song) && radioArtists.has(artistKey(song))))
      return "Parecida com " + String(seed.title || "").trim();
    return null;
  }
  const AUTOPLAY_REASONS = ["parecida com", "das suas",
    "voce ja ouve", "voce ouve muito", "na sua vibe",
    "em alta", "lancamento recente", "mais de"];
  function isAutoplayQueueReason(reason) {
    const r = norm(reason);
    return !!r && AUTOPLAY_REASONS.some(p =>
      r === p || r.startsWith(p + " "));
  }
  /* Fila salva antiga: as proximas automaticas (autoplay de
     outra sessao, possivelmente misturadas pelo gosto geral)
     nao continuam; a atual, as manuais, as de contexto
     (album/playlist) e as sem motivo ficam. So mexe depois
     da atual, entao o indice nao muda. */
  function pruneAutoplayQueue(songs, at) {
    const list = Array.isArray(songs) ? songs : [];
    const idx = Math.max(0, Math.min(Number(at) || 0,
      Math.max(0, list.length - 1)));
    return list.filter((s, i) => i <= idx || !s
      || s.manualQueue || s.contextQueue
      || !isAutoplayQueueReason(s.queueReason));
  }
  const api = { norm, GENRE_EN, parseGenres, cleanArtist, taste,
    recordSong, recordVideo, topKeys, hasTaste, scoreSong,
    scoreVideo, itemKey, songKey, songTitleKey, rankItems,
    dedupeSongs, rankSongs, queueKnownReason,
    isAutoplayQueueReason, pruneAutoplayQueue };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.LilReco = api;
})(typeof window !== "undefined" ? window : globalThis);
