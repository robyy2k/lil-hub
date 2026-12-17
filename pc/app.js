'use strict';
/* Lil Hub PC v2.0.7 - Windows/Linux, no nivel do Android.
   Mesma conta/perfis/curtidas/playlists/continuar/fila do
   celular e do projetor (sync.js + merge.js), titulo/sinopse
   PT-BR, fontes dubladas, musica com radio do YouTube Music,
   letra karaoke, crossfade/EQ, sleep timer, videoclipe,
   download offline e TV ao vivo. */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
const P = window.Prefs;
let toastTimer = 0;
window.toast = function (msg) {
  const t = $('#toast'); t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3400);
};
const toast = window.toast;
async function getJson(url, ms) {
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), ms || 15000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; } finally { clearTimeout(to); }
}
async function getText(url, ms) {
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), ms || 20000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) return '';
    return await r.text();
  } catch (e) { return ''; } finally { clearTimeout(to); }
}
const fmtT = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss
    : m + ':' + ss;
};

/* Icones desenhados, mesmo traco minimalista, sem emote. */
const ICONS = {
  play: '<path class="fill" d="M8 5v14l11-7z"/>',
  pause: '<rect class="fill" x="6" y="5" width="4" height="14" rx="1"/><rect class="fill" x="14" y="5" width="4" height="14" rx="1"/>',
  next: '<path class="fill" d="M6 6l8 6-8 6z"/><rect class="fill" x="16" y="6" width="2.6" height="12" rx="1"/>',
  prev: '<path class="fill" d="M18 6l-8 6 8 6z"/><rect class="fill" x="5.4" y="6" width="2.6" height="12" rx="1"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  heart: '<path d="M12 20s-7-4.3-9.3-9A5.2 5.2 0 0 1 12 6.4 5.2 5.2 0 0 1 21.3 11C19 15.7 12 20 12 20z"/>',
  heartFill: '<path class="fill" d="M12 20s-7-4.3-9.3-9A5.2 5.2 0 0 1 12 6.4 5.2 5.2 0 0 1 21.3 11C19 15.7 12 20 12 20z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  download: '<path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
  noDownload: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  queue: '<path d="M4 7h13M4 12h13M4 17h8"/><path class="fill" d="M17 15l5 3-5 3z"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  shuffle: '<path d="M4 7h4l8 10h4m0 0l-3-3m3 3l-3 3M4 17h4l2.5-3M13.5 10L16 7h4m0 0l-3-3m3 3l-3 3"/>',
  repeat: '<path d="M17 3l3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-1"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  sliders: '<path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="17" r="2.2"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14M3 10h5M3 14h5M16 10h5M16 14h5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  share: '<path d="M12 15V4m0 0L8 8m4-4l4 4"/><path d="M5 13v7h14v-7"/>',
  volume: '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="6.5" height="4.5" rx="1"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  panel: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24">'
  + (ICONS[name] || '') + '</svg>';
/* Busca sem barra fixa no topo: cada menu tem o icone num lugar
   proprio e ele abre o campo flutuante perto dali. */
const searchBtn = (pos, label) =>
  '<button class="search-open pos-' + pos + '" data-search-pos="'
  + pos + '" title="' + esc(label || 'Buscar') + '" aria-label="'
  + esc(label || 'Buscar') + '">' + icon('search') + '</button>';
const SEARCH_PLACEHOLDER = {
  cine: 'Buscar filme, série ou dorama…',
  music: 'Buscar música ou artista…',
  tv: 'Buscar canal…',
  library: 'Buscar na biblioteca e no Lil Hub…',
  downloads: 'Buscar filme, série ou música…',
  settings: 'Buscar filme, série, dorama, música ou canal…',
  search: 'Buscar de novo…' };
function openSearch(pos) {
  if (pos === 'cine' || view === 'cine' || view === 'cine-search') {
    if (typeof renderCineSearch === 'function') renderCineSearch();
    return;
  }
  if (view === 'music' && $('#music-q')) {
    $('#music-q').focus(); $('#music-q').select();
    return;
  }
  const pop = $('#search-pop'), input = $('#search');
  if (!pop || !input) return;
  pop.className = 'pos-' + (pos || view);
  input.placeholder = SEARCH_PLACEHOLDER[view]
    || SEARCH_PLACEHOLDER.settings;
  input.focus(); input.select();
}
function closeSearch() {
  const pop = $('#search-pop');
  if (pop) pop.className = 'hidden';
  hideSuggest();
}

/* ---------- dados curados + PT-BR (igual Android) ---------- */
let DATA = { known: {}, doramas: [], cdramas: [] };
const GENRE_PT = { Action: 'Ação', Adventure: 'Aventura',
  Animation: 'Animação', Comedy: 'Comédia', Crime: 'Crime',
  Documentary: 'Documentário', Drama: 'Drama', Family: 'Família',
  Fantasy: 'Fantasia', History: 'Histórico', Horror: 'Terror',
  Music: 'Música', Mystery: 'Mistério', Romance: 'Romance',
  'Science Fiction': 'Ficção científica', 'Sci-Fi': 'Ficção científica',
  Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste',
  Reality: 'Reality', Talk: 'Talk show', News: 'Notícias',
  Kids: 'Infantil', Biography: 'Biografia', Sport: 'Esporte' };
const genrePt = g => GENRE_PT[g] || g;
const TMDB_HOSTS = [
  'https://tmdb.elfhosted.com',
  'https://94c8cb9f702d-tmdb-addon.baby-beamup.club'];
const tmdbBase = h => h + '/' + encodeURIComponent(
  JSON.stringify({ language: 'pt-BR', provideImdbId: true }));
function looksPt(t) {
  const x = ' ' + norm(t) + ' ';
  if (x.trim().length < 25) return false;
  const pt = [' de ', ' da ', ' do ', ' das ', ' dos ', ' em ',
    ' uma ', ' um ', ' que ', ' para ', ' com ', ' sua ', ' seu ',
    ' ao ', ' na ', ' no ', ' nas ', ' nos ', ' por ', ' pelo ',
    ' pela ', ' quando ', ' depois ', ' sobre '];
  const en = [' the ', ' and ', ' of ', ' to ', ' in ', ' his ',
    ' her ', ' with ', ' when ', ' after ', ' from ', ' who ',
    ' their ', ' he ', ' she ', ' they ', ' is ', ' are '];
  let p = 0, e = 0;
  pt.forEach(w => { if (x.includes(w)) p++; });
  en.forEach(w => { if (x.includes(w)) e++; });
  const accent = /[áàâãéêíóôõúç]/i.test(t || '');
  return (p >= 3 && p >= e) || (accent && p >= 2 && p > e);
}
function fallbackSyn(it) {
  const series = it.type === 'series';
  const gs = (it.genres || []).slice(0, 3).map(genrePt)
    .filter((v, i, a) => a.indexOf(v) === i).join(', ');
  let s = (series ? 'Série' : 'Filme')
    + (gs ? ' de ' + gs.toLowerCase() : '')
    + (it.year ? ', de ' + it.year : '') + '. ';
  s += series
    ? 'Uma história pra acompanhar episódio a episódio, com '
      + 'personagens e reviravoltas que prendem do começo ao '
      + 'fim de cada temporada. '
    : 'Uma história completa pra assistir de uma vez, daquelas '
      + 'que prendem a atenção até o fim. ';
  if (it.rating > 0)
    s += 'Nota ' + it.rating.toFixed(1).replace('.', ',')
      + ' no catálogo. ';
  return s + 'Disponível dublado e legendado no Lil Cine.';
}
let ptCache = {};
try { ptCache = JSON.parse(localStorage.getItem('ptmeta') || '{}'); }
catch (e) {}
function ptPrepare(it) {
  it.origTitle = it.origTitle || it.title;
  const known = DATA.known[norm(it.origTitle)];
  if (known) it.title = known;
  if (!looksPt(it.syn)) it.syn = fallbackSyn(it);
  const c = ptCache[it.type + '|' + it.id];
  if (c) {
    if (c.title) it.title = c.title;
    if (c.syn) it.syn = c.syn;
    if (c.imdbId) it.imdbId = c.imdbId;
    it.ptDone = !!c.complete;
  }
  return it;
}
async function localize(it, refresh) {
  if (!it || it.ptDone || it.ptBusy) return;
  it.ptBusy = true;
  try {
    let info = null;
    const ids = [it.id, it.imdbId].filter(Boolean);
    for (const id of ids) {
      for (const host of TMDB_HOSTS) {
        const o = await getJson(tmdbBase(host) + '/meta/'
          + it.type + '/' + encodeURIComponent(id) + '.json', 12000);
        const m = o && o.meta;
        if (!m) continue;
        const syn = String(m.description || m.overview || '')
          .replace(/<[^>]+>/g, ' ').trim();
        info = { title: m.name || '', syn: looksPt(syn) ? syn : '',
          imdbId: m.imdb_id || (String(m.id).startsWith('tt')
            ? m.id : ''), videos: m.videos || null };
        if (info.syn || (info.title
            && norm(info.title) !== norm(it.origTitle))) break;
        info = null;
      }
      if (info) break;
    }
    if (info) {
      if (info.title) it.title = info.title;
      if (info.syn) it.syn = info.syn;
      if (info.imdbId) it.imdbId = info.imdbId;
      if (info.videos) it.ptVideos = info.videos;
      it.ptDone = !!info.syn;
      ptCache[it.type + '|' + it.id] = {
        title: it.title, syn: info.syn || '', imdbId: it.imdbId || '',
        complete: it.ptDone, at: Date.now() };
      const keys = Object.keys(ptCache);
      if (keys.length > 900) delete ptCache[keys[0]];
      try { localStorage.setItem('ptmeta', JSON.stringify(ptCache)); }
      catch (e) {}
      if (refresh) refresh(it);
    }
  } finally { it.ptBusy = false; }
}

/* ---------- catalogo ---------- */
function parseMeta(m, type) {
  if (!m || !m.id) return null;
  const yearM = String(m.releaseInfo || m.year || '')
    .match(/(19|20)\d\d/);
  const it = {
    id: m.id, type, title: m.name || '', origTitle: m.name || '',
    poster: m.poster || '', backdrop: m.background || m.poster || '',
    syn: m.description || '', genres: m.genres || m.genre || [],
    year: yearM ? yearM[0] : '',
    rating: parseFloat(m.imdbRating) || 0,
    imdbId: String(m.id).startsWith('tt') ? m.id : (m.imdb_id || ''),
  };
  if (!it.poster || !it.title) return null;
  return ptPrepare(it);
}
async function catalog(type, spec, skip) {
  const extra = [spec, skip ? 'skip=' + skip : '']
    .filter(Boolean).join('&');
  const o = await getJson('https://v3-cinemeta.strem.io/catalog/'
    + type + '/top' + (extra ? '/' + extra : '') + '.json', 15000);
  const out = [], seen = new Set();
  ((o && o.metas) || []).forEach(m => {
    const it = parseMeta(m, type);
    if (it && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
  });
  return out;
}
async function curatedRow(titles) {
  const found = await Promise.all(titles.slice(0, 24).map(async t => {
    const items = await catalog('series',
      'search=' + encodeURIComponent(t));
    return items.find(i => norm(i.origTitle) === norm(t))
      || items[0] || null;
  }));
  const seen = new Set();
  return found.filter(i => i && !seen.has(i.id) && seen.add(i.id));
}
const metaLine = it => [it.year,
  it.rating > 0 ? '★ ' + it.rating.toFixed(1).replace('.', ',') : '',
  (it.genres || []).slice(0, 3).map(genrePt).join(', ')]
  .filter(Boolean).join('  ·  ');
const itemByKey = {};
function cardHtml(it) {
  const cont = it.continueInfo;
  const pct = cont && cont.dur > 0
    ? Math.min(100, cont.pos / cont.dur * 100) : 0;
  return '<div class="card" data-id="' + esc(it.id)
    + '" data-type="' + it.type + '">'
    + '<div class="poster-wrap"><img loading="lazy" '
    + 'decoding="async" src="' + esc(it.poster) + '" alt="">'
    + (it.has4k ? '<span class="badge4k">4K</span>' : '')
    + '<span class="card-play">' + icon('play') + '</span>'
    + (pct ? '<div class="prog"><i style="width:' + pct
      + '%"></i></div>' : '') + '</div>'
    + '<div class="t">' + esc(it.title) + '</div>'
    + '<div class="s">' + esc(cont && it.type === 'series'
      ? 'T' + cont.season + ':E' + cont.episode + ' · faltam '
        + fmtT(Math.max(0, (cont.dur - cont.pos) / 1000))
      : metaLine(it)) + '</div></div>';
}
function rowHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<div class="row-wrap"><h2 class="sec">' + esc(title)
    + '</h2><div class="row-arrows">'
    + '<button data-dir="-1" title="Voltar">' + icon('back') + '</button>'
    + '<button data-dir="1" title="Avançar">' + icon('fwd')
    + '</button></div><div class="row">'
    + items.map(cardHtml).join('') + '</div></div>';
}
function gridHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<h2 class="sec">' + esc(title) + '</h2>'
    + '<div class="cine-grid">' + items.map(cardHtml).join('')
    + '</div>';
}
function bindCards(root) {
  // So liga o que ainda nao foi ligado: religar tudo a cada leva
  // da rolagem infinita (com localize por card) congelava a tela.
  root.querySelectorAll('.row-arrows button:not([data-bound])')
    .forEach(b => { b.dataset.bound = '1';
    b.onclick = () => {
      const row = b.closest('.row-wrap').querySelector('.row');
      row.scrollBy({ left: Number(b.dataset.dir) * 720,
        behavior: 'smooth' });
    };
  });
  root.querySelectorAll('.card:not([data-bound])').forEach(c => {
    c.dataset.bound = '1';
    const it = itemByKey[c.dataset.type + '|' + c.dataset.id];
    if (!it) return;
    c.onclick = () => openDetail(it);
    localize(it, () => {
      const t = c.querySelector('.t');
      if (t) t.textContent = it.title;
    });
  });
}

/* ---------- sugestoes + rolagem infinita (v2.0.1) ----------
   Gosto no mesmo formato do Android (taste_<perfil>): PC le e
   grava, entao aprender aqui melhora celular/projetor e vice-
   versa. feedSeen garante que nada repete na mesma tela, nem
   rolando pra sempre: cada leva pagina o catalogo (skip) e
   ranqueia por gosto/nota/ano com diversidade de genero. */
const R = window.LilReco;
let feedSeen = new Set(), feedToken = 0, feedLoading = false;
let feedTopics = [], feedTopicAt = 0;
function activeTaste() {
  return R.taste(P.getJson('taste_'
    + window.Profiles.active().id, null));
}
function saveTaste(o) {
  P.set('taste_' + window.Profiles.active().id, o);
}
function recordSongTaste(song, weight, event) {
  if (!P.get('taste_enabled', true)) return;
  saveTaste(R.recordSong(activeTaste(), song, weight, event));
}
function recordVideoTaste(it, weight) {
  if (!P.get('taste_enabled', true) || !it) return;
  saveTaste(R.recordVideo(activeTaste(), it, weight));
}
function markSeen(items) {
  (items || []).forEach(it => {
    feedSeen.add(R.itemKey(it)); feedSeen.add(it.id);
  });
  return items;
}
function rankedRow(title, items, limit) {
  const ranked = R.rankItems(items, activeTaste(),
    { seen: feedSeen, limit: limit || 24, explore: true,
      seed: feedToken });
  return rowHtml(title, ranked);
}
function ownRow(title, items) {
  markSeen(items);
  return rowHtml(title, items);
}
const FEED_GENRES = ['Action', 'Comedy', 'Drama', 'Horror',
  'Romance', 'Thriller', 'Science Fiction', 'Animation',
  'Crime', 'Fantasy', 'Adventure', 'Mystery', 'Family',
  'Documentary', 'War', 'Western', 'History', 'Music'];
function resetFeed(viewName) {
  feedSeen = new Set();
  feedToken++;
  feedLoading = false;
  const taste = activeTaste();
  const topGenres = R.topKeys(taste.videoGenres, 4)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  const genres = [...new Set(topGenres.concat(FEED_GENRES))];
  feedTopics = [];
  // Genero favorito entra mais vezes no ciclo (sem repetir titulo:
  // cada volta pagina mais fundo no catalogo).
  genres.forEach((g, i) => {
    feedTopics.push({ type: i % 2 ? 'series' : 'movie',
      spec: 'genre=' + encodeURIComponent(g), skip: 50,
      title: 'Mais de ' + genrePt(g).toLowerCase() });
    if (i < topGenres.length)
      feedTopics.push({ type: i % 2 ? 'movie' : 'series',
        spec: 'genre=' + encodeURIComponent(g), skip: 50,
        title: 'Do seu estilo: ' + genrePt(g).toLowerCase() });
  });
  feedTopics.push(
    { type: 'movie', spec: '', skip: 100, title: 'Filmes pra descobrir' },
    { type: 'series', spec: '', skip: 100, title: 'Séries pra descobrir' },
    { type: 'series', spec: 'genre=Animation', skip: 100,
      title: 'Animes e animações' });
  feedTopicAt = 0;
  return feedToken;
}
async function loadMoreFeed(el, token, viewName) {
  if (feedLoading || token !== feedToken || view !== viewName)
    return;
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  feedLoading = true;
  sentinel.textContent = 'Carregando mais pra você…';
  try {
    let added = 0, tries = 0;
    while (added < 2 && tries < 6 && token === feedToken
        && view === viewName) {
      tries++;
      const batch = [0, 1].map(() => {
        const t = feedTopics[feedTopicAt % feedTopics.length];
        feedTopicAt++;
        const job = { ...t };
        t.skip += 50;
        return job;
      });
      const rows = await Promise.all(batch.map(t =>
        catalog(t.type, t.spec, t.skip)));
      if (token !== feedToken || view !== viewName) return;
      rows.forEach((items, i) => {
        const html = rankedRow(batch[i].title, items, 18);
        if (html) {
          sentinel.insertAdjacentHTML('beforebegin', html);
          added++;
        }
      });
      if (added) bindCards(el);
    }
    if (token === feedToken && view === viewName)
      sentinel.textContent = added
        ? 'Continue rolando pra ver mais'
        : 'Você viu tudo por aqui por enquanto.';
  } finally { feedLoading = false; }
}
let feedIo = null;
function armInfiniteFeed(el, token, viewName) {
  el.insertAdjacentHTML('beforeend',
    '<div id="feed-more" class="loading">Continue rolando '
    + 'pra ver mais</div>');
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (token !== feedToken || view !== viewName || feedLoading)
      return;
    // Cooldown: sem isso, leva rapida + sentinela perto do fim
    // virava loop de carregamento e congelava a rolagem.
    const wait = 700 - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 700) {
      lastLoad = Date.now();
      loadMoreFeed(el, token, viewName);
    }
  };
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  if (feedIo) feedIo.disconnect();
  if (window.IntersectionObserver) {
    feedIo = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) check();
    }, { root: el, rootMargin: '700px' });
    feedIo.observe(sentinel);
  }
  el.onscroll = onScroll;
  check();
}
async function personalizedRows() {
  const taste = activeTaste();
  const cont = continueEntries();
  const jobs = [];
  const topGenres = R.topKeys(taste.videoGenres, 2)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  // Generos do que esta assistindo/minha lista tambem contam.
  const watchedGenres = [];
  cont.concat(P.getJson('jam_mylist', [])).forEach(o => {
    String(o.extra || '').split(',').forEach(g => {
      const en = R.GENRE_EN[R.parseGenres([g])[0]];
      if (en && !watchedGenres.includes(en)) watchedGenres.push(en);
    });
  });
  const genres = [...new Set(topGenres.concat(watchedGenres))]
    .slice(0, 3);
  genres.forEach((g, i) => {
    jobs.push(catalog(i % 2 ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g), 0));
    jobs.push(catalog(i % 2 ? 'movie' : 'series',
      'genre=' + encodeURIComponent(g), 50));
  });
  const rows = jobs.length ? await Promise.all(jobs) : [];
  const pool = rows.flat();
  let html = '';
  if (pool.length)
    html += rankedRow('Feito pra você', pool, 24);
  if (cont.length && genres.length) {
    const last = cont[0];
    const g = genres[0];
    const similar = await catalog(
      last.type === 'series' ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g), 100);
    html += rankedRow('Porque você assistiu ' + last.title,
      similar, 18);
  }
  return html;
}

/* ---------- dados da conta (formatos do Android) ---------- */
function myList() {
  return P.getJson('jam_mylist', []).map(o => ptPrepare({
    id: o.id, type: o.kind2 || 'movie', title: o.title,
    origTitle: o.origTitle || o.title, poster: o.image,
    backdrop: o.backdrop, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',').map(s => s.trim())
      .filter(Boolean), year: (String(o.sub || '')
      .match(/(19|20)\d\d/) || [''])[0], rating: o.rating || 0,
    imdbId: String(o.id).startsWith('tt') ? o.id : '',
  }));
}
function inList(it) {
  return P.getJson('jam_mylist', []).some(x => x.id === it.id);
}
function toggleList(it) {
  let list = P.getJson('jam_mylist', []);
  const had = list.some(x => x.id === it.id);
  list = list.filter(x => x.id !== it.id);
  if (!had) list.unshift(window.LilData.itemJson(Object.assign({},
    it, { kind2: it.type, image: it.poster,
      extra: (it.genres || []).join(', '), origSyn: it.syn })));
  P.set('jam_mylist', list.slice(0, 200));
  if (!had) recordVideoTaste(it, 0.7);
  toast(had ? 'Removido da Minha lista' : 'Adicionado à Minha lista');
  return !had;
}
function favorites() { return P.getJson('jam_favorites', []); }
function isFavorite(it) { return favorites().includes(it.id); }
function toggleFavorite(it) {
  let fav = favorites().filter(x => x !== it.id);
  const now = fav.length === favorites().length;
  if (now) fav.push(it.id);
  P.set('jam_favorites', fav);
  toast(now ? 'Favoritado ♥' : 'Removido dos favoritos');
  return now;
}
function continueEntries() {
  const prof = window.Profiles.active().id;
  return P.getJson('jam_continue', [])
    .filter(o => !o.profile || o.profile === prof)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
function continueItems() {
  return continueEntries().slice(0, 15).map(o => {
    const it = ptPrepare({
      id: o.id, type: o.type || 'movie', title: o.title,
      origTitle: o.origTitle || o.title, poster: o.image,
      backdrop: o.backdrop, syn: o.origSyn || '',
      genres: String(o.extra || '').split(',').map(s => s.trim())
        .filter(Boolean), year: '', rating: 0,
      imdbId: String(o.id).startsWith('tt') ? o.id : '',
      seasonHint: o.season, episodeHint: o.episode,
    });
    it.continueInfo = o;
    return it;
  });
}
function savedProgress(it, season, episode) {
  const prof = window.Profiles.active().id;
  const o = P.getJson('jam_continue', []).find(x =>
    (!x.profile || x.profile === prof) && x.id === it.id
    && (x.season || 0) === season && (x.episode || 0) === episode);
  return o ? o.pos / 1000 : 0;
}
function saveContinue(it, season, episode, posSec, durSec) {
  if (!it || durSec <= 0) return;
  const pos = Math.floor(posSec * 1000), dur = Math.floor(durSec * 1000);
  const finished = pos > dur * 0.95;
  const old = P.getJson('jam_continue', []);
  const out = [];
  if (pos > 60000 && !finished) out.push({
    id: it.id, type: it.type, title: it.title, image: it.poster,
    backdrop: it.backdrop || '', season, episode,
    profile: window.Profiles.active().id, pos, dur,
    updatedAt: Date.now(), extra: (it.genres || []).join(', '),
    extra2: '', origTitle: it.origTitle || it.title,
    origSyn: it.syn || '' });
  old.forEach(o => {
    if (out.length >= 20) return;
    if (o.id === it.id && (o.season || 0) === season
        && (o.episode || 0) === episode) {
      if (pos <= 5000 && !finished) out.push(o);
      return;
    }
    out.push(o);
  });
  P.set('jam_continue', out);
}
const likedSongs = () => P.getJson('liked', []);
const historySongs = () => P.getJson('history', []);
const playlists = () => P.getJson('playlists', {});
function isLiked(s) { return likedSongs().some(x => x.id === s.id); }
function toggleLike(s) {
  let list = likedSongs();
  const had = list.some(x => x.id === s.id);
  list = list.filter(x => x.id !== s.id);
  if (!had) list.unshift(window.LilData.songJson(s));
  P.set('liked', list.slice(0, 500));
  recordSongTaste(s, had ? -2 : 2, had ? 'unlike' : 'like');
  toast(had ? 'Removida das curtidas' : 'Adicionada às curtidas ♥');
  updateMusicUi();
}
function addHistory(s) {
  const h = historySongs().filter(x => x.id !== s.id);
  h.unshift(window.LilData.songJson(s));
  P.set('history', h.slice(0, 30));
}

/* ---------- telas ---------- */
let view = 'cine', heroTimer = 0, heroItems = [], heroIdx = 0;
function setView(v) {
  view = v;
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === v));
  clearInterval(heroTimer);
  if (typeof feedIo !== 'undefined' && feedIo) feedIo.disconnect();
  const el = $('#view');
  el.onscroll = null;
  el.scrollTop = 0;
  closeSearch();
  if (v === 'cine') renderCine(el);
  else if (v === 'music') renderMusic(el);
  else if (v === 'tv') renderTv(el);
  else if (v === 'library') renderLibrary(el);
  else if (v === 'downloads') renderDownloads(el);
  else renderSettings(el);
}
function drawHero() {
  const box = $('#hero');
  const it = heroItems[heroIdx];
  if (!box || !it) return;
  itemByKey[it.type + '|' + it.id] = it;
  box.innerHTML = '<img class="bg" src="' + esc(it.backdrop) + '" alt="">'
    + '<div class="shade"></div><div class="info">'
    + '<div class="tag">DESTAQUE</div><h1>' + esc(it.title) + '</h1>'
    + '<div class="meta">' + esc(metaLine(it)) + '</div>'
    + '<p>' + esc(it.syn) + '</p>'
    + '<button class="btn green" id="hero-play">▶ Assistir</button>'
    + '<button class="btn" id="hero-info">Detalhes</button></div>'
    + '<div class="hero-dots">' + heroItems.map((_, i) =>
      '<span data-i="' + i + '" class="' + (i === heroIdx ? 'on' : '')
      + '"></span>').join('') + '</div>';
  $('#hero-play').onclick = () => openDetail(it, true);
  $('#hero-info').onclick = () => openDetail(it);
  box.querySelectorAll('.hero-dots span').forEach(d =>
    d.onclick = () => { heroIdx = Number(d.dataset.i); drawHero(); });
  localize(it, () => { if (view === 'cine') drawHero(); });
}
const CINE_ROWS = [
  ['Filmes em alta', 'movie', ''],
  ['Séries em alta', 'series', ''],
  ['Terror', 'movie', 'genre=Horror'],
  ['Comédia', 'movie', 'genre=Comedy'],
  ['Ação', 'movie', 'genre=Action'],
  ['Romance', 'series', 'genre=Romance'],
  ['Animação', 'series', 'genre=Animation'],
  ['Suspense', 'movie', 'genre=Thriller'],
  ['Ficção científica', 'movie', 'genre=Science Fiction'],
  ['Drama', 'series', 'genre=Drama'],
];
async function renderCine(el) {
  const token = resetFeed('cine');
  el.innerHTML = '<h2 class="sec">Lil Cine</h2>'
    + '<div class="chips">'
    + ['4K', 'Dorama', 'Anime', 'Terror', 'Comédia', 'Ação',
       'Romance', 'Suspense', 'Drama', 'Animação']
      .map(c => '<button class="chip' + (c === '4K' ? ' chip4k' : '')
        + '">' + c + '</button>').join('')
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div><div class="hero" id="hero" style="min-height:300px"></div>'
    + '<div class="loading">Carregando…</div>';
  el.querySelectorAll('.chip').forEach(c =>
    c.onclick = () => {
      const label = c.textContent.trim();
      if (label === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(label)])
        renderCategory(el, CAT_LABEL_KEY[norm(label)]);
      else runSearch(label, true);
    });
  const rows = await Promise.all(CINE_ROWS.slice(0, 4)
    .map(r => catalog(r[1], r[2])));
  if (view !== 'cine' || token !== feedToken) return;
  heroItems = R.rankItems(rows.flat().filter(i => i.backdrop),
    activeTaste(), { seen: new Set(), limit: 6, explore: true,
      seed: token });
  markSeen(heroItems);
  drawHero();
  heroTimer = setInterval(() => {
    if (view !== 'cine' || !heroItems.length) return;
    heroIdx = (heroIdx + 1) % heroItems.length;
    drawHero();
  }, 12000);
  const loading = el.querySelector('.loading');
  if (loading) loading.remove();
  const cont = continueItems();
  const mine = myList();
  if (mine.length) markSeen(mine);
  el.insertAdjacentHTML('beforeend',
    (cont.length ? ownRow('Continuar assistindo', cont) : ''));
  bindCards(el);
  const [personal, dor, cdr, rest] = await Promise.all([
    personalizedRows(), curatedRow(DATA.doramas),
    curatedRow(DATA.cdramas),
    Promise.all(CINE_ROWS.slice(4).map(r => catalog(r[1], r[2])))]);
  if (view !== 'cine' || token !== feedToken) return;
  let more = personal;
  CINE_ROWS.slice(0, 4).forEach((r, i) => {
    more += rankedRow(r[0], rows[i], 24);
  });
  more += rankedRow('Doramas e K-dramas', dor, 24);
  more += rankedRow('C-dramas', cdr, 24);
  CINE_ROWS.slice(4).forEach((r, i) => {
    more += rankedRow(r[0], rest[i], 24);
  });
  if (mine.length) more += rowHtml('Minha lista', mine);
  el.insertAdjacentHTML('beforeend', more);
  bindCards(el);
  armInfiniteFeed(el, token, 'cine');
}
function renderLibrary(el) {
  const liked = likedSongs(), hist = historySongs();
  const pls = playlists(), mine = myList();
  const favIds = favorites();
  el.innerHTML = '<div class="view-head"><h2 class="sec">Biblioteca</h2>'
    + searchBtn('library', 'Buscar') + '</div>'
    + '<div class="lib-grid">'
    + '<button class="lib-card" data-go="liked" '
    + 'style="background:linear-gradient(135deg,#450af5,#8e8ee5)">'
    + '<b>Curtidas</b><span>' + liked.length + ' músicas</span></button>'
    + '<button class="lib-card" data-go="playlists" '
    + 'style="background:linear-gradient(135deg,#0e5c36,#1ed760)">'
    + '<b>Minhas playlists</b><span>' + Object.keys(pls).length
    + ' playlists</span></button>'
    + '<button class="lib-card" data-go="history" '
    + 'style="background:linear-gradient(135deg,#7a2c0e,#f59e0b)">'
    + '<b>Recentes</b><span>' + hist.length + ' músicas</span></button>'
    + '<button class="lib-card" data-go="mylist" '
    + 'style="background:linear-gradient(135deg,#123a6d,#3b82f6)">'
    + '<b>Minha lista</b><span>' + mine.length
    + ' filmes e séries</span></button></div>'
    + '<div id="lib-out"></div>';
  const out = $('#lib-out');
  const showSongs = (title, songs, empty) => {
    out.innerHTML = '<h2 class="sec">' + esc(title) + '</h2>'
      + (songs.length ? songs.map((s, i) => songRow(s, i)).join('')
        : '<p class="muted">' + esc(empty) + '</p>');
    bindSongs(out, songs);
  };
  const showPlaylists = () => {
    const names = Object.keys(pls);
    out.innerHTML = '<h2 class="sec">Minhas playlists</h2>'
      + '<button class="btn green" id="pl-new">+ Nova playlist</button>'
      + '<div style="height:16px"></div>'
      + (names.length ? names.map(n =>
        '<div class="dl-row" data-pl="' + esc(n) + '">'
        + '<div class="grow"><div class="t">' + esc(n) + '</div>'
        + '<div class="s">' + pls[n].length + ' músicas</div></div>'
        + '<button class="round-btn" data-act="play" title="Tocar">'
        + icon('play') + '</button>'
        + '<button class="round-btn" data-act="del" title="Apagar">'
        + icon('trash') + '</button></div>').join('')
        : '<p class="muted">Nenhuma playlist ainda.</p>');
    $('#pl-new').onclick = () => promptModal('Nova playlist',
      'Nome da playlist', name => {
        const all = playlists();
        if (all[name]) { toast('Já existe uma playlist com esse nome.'); return; }
        all[name] = [];
        P.set('playlists', all);
        renderLibrary(el);
      });
    out.querySelectorAll('[data-pl]').forEach(row => {
      const name = row.dataset.pl;
      row.querySelector('[data-act=play]').onclick = () => {
        const songs = playlists()[name] || [];
        if (songs.length) playQueue(songs, 0, 'ordered');
      };
      row.querySelector('[data-act=del]').onclick = () => {
        const all = playlists();
        delete all[name];
        P.set('playlists', all);
        renderLibrary(el);
      };
      row.onclick = e => {
        if (e.target.closest('button')) return;
        showSongs(name, playlists()[name] || [],
          'Playlist vazia. Adicione músicas pelo menu de cada uma.');
      };
    });
  };
  el.querySelectorAll('.lib-card').forEach(c => {
    c.onclick = () => {
      const go = c.dataset.go;
      if (go === 'liked') showSongs('Curtidas', likedSongs(),
        'Nada curtido ainda. Aperte o coração numa música.');
      else if (go === 'history') showSongs('Recentes', historySongs(),
        'Nada tocado ainda neste perfil.');
      else if (go === 'playlists') showPlaylists();
      else {
        const items = myList();
        out.innerHTML = '<h2 class="sec">Minha lista</h2>'
          + (items.length ? '<div class="grid">'
            + items.map(cardHtml).join('') + '</div>'
            : '<p class="muted">Nada por aqui ainda.</p>');
        items.forEach(it => {
          itemByKey[it.type + '|' + it.id] = it;
        });
        bindCards(out);
      }
    };
  });
  if (favIds.length) {
    out.innerHTML = '<p class="muted">' + favIds.length
      + ' título(s) favoritado(s) no Lil Cine.</p>';
  }
  showSongs('Curtidas', liked, 'Nada curtido ainda.');
}

/* ---------- downloads (so neste PC, igual Android) ---------- */
function downloadIndex(kind) {
  return P.getJson(kind === 'music' ? 'music_downloads'
    : 'movie_downloads', []);
}
function saveDownloadIndex(kind, list) {
  P.set(kind === 'music' ? 'music_downloads' : 'movie_downloads',
    list);
}
function upsertDownload(kind, entry) {
  const list = downloadIndex(kind)
    .filter(x => x.id !== entry.id);
  list.unshift(entry);
  saveDownloadIndex(kind, list.slice(0, 100));
}
function downloadedEntry(kind, id) {
  return downloadIndex(kind)
    .find(x => x.id === id && x.state === 'done' && x.file);
}
async function downloadSong(s) {
  if (downloadedEntry('music', s.id)) {
    toast('Já está baixada: ' + s.title); return;
  }
  toast('Baixando ' + s.title + '…');
  upsertDownload('music', Object.assign(
    window.LilData.songJson(s), { state: 'downloading', pct: 0 }));
  const res = await window.lilhub.ytmResolve(s.id);
  const r = await window.lilhub.downloadStart({
    id: s.id, title: s.title, kind: 'music', urls: res.audio });
  upsertDownload('music', Object.assign(
    window.LilData.songJson(s),
    r.ok ? { state: 'done', pct: 100, file: r.file, url: r.url,
        size: r.size }
      : { state: 'failed', pct: 0 }));
  if (view === 'downloads') renderDownloads($('#view'));
}
async function downloadTitle(it, season, episode) {
  const id = it.id + (it.type === 'series'
    ? ':' + season + ':' + episode : '');
  if (downloadedEntry('movie', id)) {
    toast('Já está baixado.'); return;
  }
  const title = it.title + (it.type === 'series'
    ? ' T' + season + ' E' + episode : '');
  toast('Buscando fonte pra baixar…');
  const sources = await fetchSources(it, season, episode, 'dubbed');
  const files = sources.filter(s => !/\.m3u8(\?|$)/i.test(s.url)
    && !s.url.includes('/m3u8/'));
  if (!files.length) {
    toast('Este título só tem fonte de streaming, não baixa como arquivo.');
    return;
  }
  upsertDownload('movie', { id, title, image: it.poster,
    type: it.type, season, episode, state: 'downloading', pct: 0,
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) });
  const r = await window.lilhub.downloadStart({
    id, title, kind: 'movie', urls: files });
  upsertDownload('movie', { id, title, image: it.poster,
    type: it.type, season, episode,
    state: r.ok ? 'done' : 'failed', pct: r.ok ? 100 : 0,
    file: r.file || '', url: r.url || '', size: r.size || 0,
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) });
  if (view === 'downloads') renderDownloads($('#view'));
}
const fmtSize = n => !n ? '' : n > 1073741824
  ? (n / 1073741824).toFixed(1).replace('.', ',') + ' GB'
  : Math.round(n / 1048576) + ' MB';
function renderDownloads(el) {
  const songs = downloadIndex('music');
  const movies = downloadIndex('movie');
  const row = (x, kind) => '<div class="dl-row" data-kind="' + kind
    + '" data-id="' + esc(x.id) + '">'
    + '<img src="' + esc(x.image || '') + '" alt="">'
    + '<div class="grow"><div class="t">' + esc(x.title) + '</div>'
    + '<div class="s">' + (x.state === 'done'
      ? 'Baixado · ' + fmtSize(x.size)
      : x.state === 'downloading' ? 'Baixando… ' + (x.pct || 0) + '%'
      : 'Não concluído') + '</div></div>'
    + (x.state === 'done'
      ? '<button class="round-btn" data-act="play" title="Tocar offline">'
        + icon('play') + '</button>' : '')
    + '<button class="round-btn" data-act="del" title="Apagar">'
    + icon('trash') + '</button></div>';
  el.innerHTML = '<div class="view-head"><h2 class="sec">Downloads</h2>'
    + searchBtn('downloads', 'Buscar') + '</div>'
    + '<p class="muted" style="margin-bottom:14px">Ficam só neste '
    + 'PC, pra ouvir e assistir sem internet. Não vão pra conta.</p>'
    + '<h2 class="sec">Músicas</h2>'
    + (songs.length ? songs.map(x => row(x, 'music')).join('')
      : '<p class="muted">Nenhuma música baixada. No player em tela '
        + 'cheia, aperte Baixar.</p>')
    + '<h2 class="sec">Filmes e episódios</h2>'
    + (movies.length ? movies.map(x => row(x, 'movie')).join('')
      : '<p class="muted">Nada baixado. Ao assistir, escolha Baixar.</p>');
  el.querySelectorAll('.dl-row').forEach(r => {
    const kind = r.dataset.kind, id = r.dataset.id;
    const entry = downloadIndex(kind).find(x => x.id === id);
    const play = r.querySelector('[data-act=play]');
    if (play) play.onclick = () => {
      if (kind === 'music') playQueue([entry], 0, 'ordered');
      else playOfflineMovie(entry);
    };
    r.querySelector('[data-act=del]').onclick = async () => {
      if (entry && entry.file)
        await window.lilhub.downloadDelete(entry.file);
      saveDownloadIndex(kind,
        downloadIndex(kind).filter(x => x.id !== id));
      renderDownloads(el);
      toast('Download apagado.');
    };
  });
}
function playOfflineMovie(entry) {
  const o = entry.item || {};
  const it = ptPrepare({ id: o.id || entry.id,
    type: entry.type || 'movie', title: entry.title,
    origTitle: o.origTitle || entry.title, poster: entry.image,
    backdrop: o.backdrop || entry.image, syn: o.origSyn || '',
    genres: [], year: '', rating: 0, imdbId: '' });
  playCtx = { it, season: entry.season || 0,
    episode: entry.episode || 0, title: entry.title,
    sources: [{ url: entry.url, origin: 'Download offline',
      label: entry.title }], at: 0,
    resume: savedProgress(it, entry.season || 0, entry.episode || 0),
    offline: true };
  openPlayerUi(entry.title);
  playSourceAt(0);
}

/* ---------- busca ---------- */
const GENRE_WORDS = { terror: 'Horror', horror: 'Horror',
  comedia: 'Comedy', acao: 'Action', romance: 'Romance',
  suspense: 'Thriller', drama: 'Drama', animacao: 'Animation',
  crime: 'Crime', aventura: 'Adventure', fantasia: 'Fantasy',
  misterio: 'Mystery', familia: 'Family', guerra: 'War',
  faroeste: 'Western', documentario: 'Documentary',
  ficcao: 'Science Fiction', fantasia: 'Fantasy',
  aventura: 'Adventure', familia: 'Family', misterio: 'Mystery',
  guerra: 'War', historico: 'History', biografia: 'Biography',
  infantil: 'Kids', musica: 'Music' };
async function tmdbSearch(q, type) {
  for (const host of TMDB_HOSTS) {
    const o = await getJson(tmdbBase(host) + '/catalog/' + type
      + '/tmdb.search/search=' + encodeURIComponent(q) + '.json',
      12000);
    const out = [];
    ((o && o.metas) || []).forEach(m => {
      const it = parseMeta(m, type);
      if (it) out.push(it);
    });
    if (out.length) return out;
  }
  return [];
}
const CINE_SEARCH_CATS = ['4K', 'Dorama', 'Anime', 'Terror',
  'Comédia', 'Ação', 'Romance', 'Suspense', 'Drama', 'Animação',
  'C-drama', 'Ficção científica'];
function cineSearchHead(q) {
  return '<div class="cine-search-head">'
    + '<button class="mback" id="cs-back">' + icon('back')
    + ' Lil Cine</button>'
    + '<h1 class="cs-title">Buscar</h1>'
    + '<div class="cs-box">' + icon('search')
    + '<input id="cs-q" type="text" autocomplete="off" value="'
    + esc(q || '') + '" placeholder="Filme, série ou dorama…">'
    + (q ? '<button class="cs-clear" id="cs-clear" title="Limpar">'
      + icon('x') + '</button>' : '')
    + '</div><div id="cs-suggest" class="hidden"></div></div>';
}
function bindCineSearchHead() {
  const back = $('#cs-back'), input = $('#cs-q'),
    box = $('#cs-suggest'), clear = $('#cs-clear');
  if (back) back.onclick = () => setView('cine');
  if (clear) clear.onclick = () => renderCineSearch();
  if (!input) return;
  const hide = () => { if (box) { box.classList.add('hidden');
    box.innerHTML = ''; } };
  input.oninput = () => {
    const q = input.value.trim();
    if (!box || q.length < 2) { hide(); return; }
    const all = CINE_SEARCH_CATS.concat(recentSearches())
      .filter(x => norm(x).startsWith(norm(q))
        && norm(x) !== norm(q)).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x =>
      '<div data-q="' + esc(x) + '">' + icon('search') + '<span>'
      + esc(x.slice(0, q.length)) + '<b>'
      + esc(x.slice(q.length)) + '</b></span></div>').join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => runSearch(d.dataset.q, true);
    });
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && input.value.trim())
      runSearch(input.value, true);
    else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function renderCineSearch() {
  view = 'cine-search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  const el = $('#view');
  el.onscroll = null; el.scrollTop = 0;
  const token = ++feedToken;
  const recent = recentSearches();
  el.innerHTML = cineSearchHead('')
    + (recent.length ? '<h2 class="sec">Buscas recentes</h2>'
      + '<div class="chips">' + recent.map(q =>
        '<button class="chip cs-recent">' + esc(q)
        + '</button>').join('') + '</div>' : '')
    + '<h2 class="sec">Explorar categorias</h2>'
    + '<div class="cs-cats">' + CINE_SEARCH_CATS.map((c, i) =>
      '<button class="cs-cat" data-cat="' + esc(c)
      + '" style="background:linear-gradient(135deg,'
      + ['#14532d','#7a1f3d','#1e3a5f','#4c1d95','#8a5a12',
         '#7c2d12'][i % 6] + ',#101017)"><span>' + esc(c)
      + '</span></button>').join('') + '</div>'
    + '<div id="cs-pop"><div class="loading">Carregando…</div></div>';
  bindCineSearchHead();
  el.querySelectorAll('.cs-recent').forEach(b =>
    b.onclick = () => runSearch(b.textContent, true));
  el.querySelectorAll('.cs-cat').forEach(b =>
    b.onclick = () => {
      if (b.dataset.cat === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(b.dataset.cat)])
        renderCategory(el, CAT_LABEL_KEY[norm(b.dataset.cat)]);
      else runSearch(b.dataset.cat, true);
    });
  const input = $('#cs-q');
  if (input) input.focus();
  try {
    const items = await catalog('movie', '');
    if (view !== 'cine-search' || token !== feedToken) return;
    const pop = $('#cs-pop');
    if (pop) {
      pop.innerHTML = gridHtml('Em alta agora', items.slice(0, 18));
      bindCards(pop);
    }
  } catch (e) {
    const pop = $('#cs-pop');
    if (pop) pop.innerHTML = '';
  }
}
async function runSearch(rawQ, cineOnly) {
  const q = String(rawQ || '').trim();
  if (!q) return;
  $('#suggest').style.display = 'none';
  view = cineOnly ? 'cine-search' : 'search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on',
      cineOnly && b.dataset.view === 'cine'));
  const el = $('#view');
  el.innerHTML = (cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>') + '<div class="loading">Buscando…</div>';
  if (cineOnly) bindCineSearchHead();
  const nq = norm(q);
  if (nq === '4k' || nq === 'filme 4k' || nq === 'filmes 4k') {
    render4k(el); return;
  }
  if (cineOnly && CAT_LABEL_KEY[nq]) {
    renderCategory(el, CAT_LABEL_KEY[nq]); return;
  }
  let special = '';
  if (/(^| )c ?drama/.test(nq) || nq.includes('drama chines')
      || nq.includes('serie chinesa')) special = 'cdrama';
  else if (nq.includes('dorama') || nq.includes('kdrama')
      || nq.includes('k drama')) special = 'dorama';
  else if (nq.includes('anime')) special = 'anime';
  const genres = Object.keys(GENRE_WORDS)
    .filter(w => new RegExp('(^| )' + w + '( |$)').test(nq))
    .map(w => GENRE_WORDS[w]);
  const wantMovie = /(^| )filme/.test(nq);
  const wantSeries = /(^| )(serie|series)/.test(nq);
  let sections = [];
  const songJob = cineOnly
    ? Promise.resolve(['Músicas', [], 'songs'])
    : musicSearch(q).then(songs => ['Músicas', songs, 'songs']);
  if (special === 'dorama' || special === 'cdrama') {
    let items = await curatedRow(
      special === 'cdrama' ? DATA.cdramas : DATA.doramas);
    if (genres.length) items = items.filter(i =>
      (i.genres || []).some(g => genres.includes(g)));
    sections.push([special === 'cdrama' ? 'C-dramas' : 'Doramas',
      items]);
  } else if (genres.length && nq.split(' ').length <= 4 && !special) {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    for (const t of types) {
      let items = await catalog(t, 'genre='
        + encodeURIComponent(genres[0]));
      if (genres.length > 1) items = items.filter(i =>
        genres.every(g => (i.genres || []).includes(g)));
      sections.push([(t === 'movie' ? 'Filmes' : 'Séries')
        + ' · ' + genres.map(genrePt).join(' + '), items]);
    }
  } else {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    const jobs = [];
    types.forEach(t => {
      jobs.push(catalog(t, 'search=' + encodeURIComponent(q))
        .then(items => [(t === 'movie' ? 'Filmes' : 'Séries'), items]));
      jobs.push(tmdbSearch(q, t).then(items =>
        ['Em português · ' + (t === 'movie' ? 'Filmes' : 'Séries'),
          items]));
    });
    if (special === 'anime')
      jobs.push(catalog('series', 'search=' + encodeURIComponent(q)
        + '&genre=Animation').then(items => ['Animes', items]));
    sections = await Promise.all(jobs);
  }
  sections.push(await songJob);
  if (view !== (cineOnly ? 'cine-search' : 'search')) return;
  const seen = new Set();
  let html = cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>';
  let any = false;
  const songSections = [];
  sections.forEach(([title, items, kind]) => {
    if (kind === 'songs') {
      if (items.length) {
        any = true;
        songSections.push(items);
        html += '<h2 class="sec">' + esc(title) + '</h2>'
          + '<div class="search-songs">'
          + items.map((s, i) => songRow(s, i)).join('') + '</div>';
      }
      return;
    }
    const fresh = items.filter(i => {
      const k = i.type + '|' + (i.imdbId || i.id);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 24);
    if (fresh.length) { any = true; html += cineOnly
      ? gridHtml(title, fresh) : rowHtml(title, fresh); }
  });
  if (!any) html += '<p class="muted">Nada encontrado pra “'
    + esc(q) + '”. Tenta o nome em português ou o original.</p>';
  el.innerHTML = html;
  if (cineOnly) bindCineSearchHead();
  bindCards(el);
  songSections.forEach(songs =>
    bindSongs(el.querySelector('.search-songs'), songs));
}


/* ---------- categorias pre-carregadas + 4K ----------
   Ao abrir o app, em segundo plano e sem mostrar nada, as
   categorias enchem o cache (centenas de titulos certos do
   genero, conferidos um a um) e a conferencia 4K roda junto.
   Apertar numa categoria abre de cara do cache e rola infinito
   paginando mais. Nas aberturas seguintes so as primeiras
   paginas sao conferidas de novo, pra entrar o que e novo. */
const CAT_DEFS = [
  { key: 'dorama', label: 'Dorama', sub: 'Séries coreanas pra maratonar',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Korean' },
      { kind: 'curated', titles: 'doramas' }] },
  { key: 'anime', label: 'Anime', sub: 'Animação japonesa, dublado e legendado',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Japanese',
        needAnim: true },
      { kind: 'tmdb-lang', type: 'movie', lang: 'Japanese',
        needAnim: true }] },
  { key: 'cdrama', label: 'C-drama', sub: 'Séries chinesas',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Chinese' },
      { kind: 'curated', titles: 'cdramas' }] },
  { key: 'terror', label: 'Terror', genre: 'Horror' },
  { key: 'comedia', label: 'Comédia', genre: 'Comedy' },
  { key: 'acao', label: 'Ação', genre: 'Action' },
  { key: 'romance', label: 'Romance', genre: 'Romance' },
  { key: 'suspense', label: 'Suspense', genre: 'Thriller' },
  { key: 'drama', label: 'Drama', genre: 'Drama' },
  { key: 'animacao', label: 'Animação', genre: 'Animation' },
  { key: 'ficcao', label: 'Ficção científica',
    genre: 'Science Fiction', alias: 'Sci-Fi' },
];
CAT_DEFS.forEach(d => {
  if (d.genre && !d.sources) {
    d.sub = 'Filmes e séries de ' + d.label.toLowerCase();
    d.sources = [{ kind: 'cinemeta', type: 'movie', genre: d.genre,
        alias: d.alias },
      { kind: 'cinemeta', type: 'series', genre: d.genre,
        alias: d.alias }];
  }
});
const catByKey = k => CAT_DEFS.find(d => d.key === k);
const CAT_LABEL_KEY = {};
CAT_DEFS.forEach(d => { CAT_LABEL_KEY[norm(d.label)] = d.key; });
CAT_LABEL_KEY['c drama'] = 'cdrama';
CAT_LABEL_KEY['k drama'] = 'dorama';
CAT_LABEL_KEY['kdrama'] = 'dorama';
CAT_LABEL_KEY['doramas'] = 'dorama';
CAT_LABEL_KEY['animes'] = 'anime';

let catCache = {};
try { catCache = JSON.parse(
  localStorage.getItem('pc_cat_cache_v1') || '{}'); } catch (e) {}
let catCacheSaveTimer = 0;
function saveCatCache() {
  clearTimeout(catCacheSaveTimer);
  catCacheSaveTimer = setTimeout(() => {
    try { localStorage.setItem('pc_cat_cache_v1',
      JSON.stringify(catCache)); } catch (e) {}
  }, 800);
}
function compactItem(it) {
  return { id: it.id, type: it.type, title: it.title,
    origTitle: it.origTitle || it.title, poster: it.poster,
    backdrop: it.backdrop, genres: (it.genres || []).slice(0, 4),
    year: it.year || '', rating: it.rating || 0,
    imdbId: it.imdbId || '',
    syn: String(it.syn || '').slice(0, 220),
    has4k: !!it.has4k };
}
function catEntry(key) {
  if (!catCache[key]) catCache[key] = { at: 0, skips: {},
    done: {}, items: [] };
  return catCache[key];
}
const itemDedupeKey = it => it.type + '|'
  + (it.imdbId || it.id);
function catAddItems(entry, items, front) {
  const seen = new Set(entry.items.map(itemDedupeKey));
  const fresh = [];
  items.forEach(it => {
    const k = itemDedupeKey(it);
    if (!seen.has(k) && it.poster && it.title) {
      seen.add(k); fresh.push(compactItem(it));
    }
  });
  if (front) entry.items = fresh.concat(entry.items);
  else entry.items = entry.items.concat(fresh);
  entry.items = entry.items.slice(0, 600);
  if (fresh.length) saveCatCache();
  return fresh.length;
}
async function catFetchPage(def, srcIdx, skip) {
  const src = def.sources[srcIdx];
  if (!src) return [];
  if (src.kind === 'curated') {
    if (skip > 0) return [];
    return curatedRow(DATA[src.titles] || []);
  }
  if (src.kind === 'cinemeta') {
    const items = await catalog(src.type,
      'genre=' + encodeURIComponent(src.genre), skip);
    /* Sem errar nenhum: so entra quem tem o genero na ficha. */
    return items.filter(it => (it.genres || [])
      .some(g => g === src.genre || g === src.alias));
  }
  if (src.kind === 'tmdb-lang') {
    for (const host of TMDB_HOSTS) {
      const o = await getJson(tmdbBase(host) + '/catalog/'
        + src.type + '/tmdb.language/genre='
        + encodeURIComponent(src.lang)
        + (skip ? '&skip=' + skip : '') + '.json', 9000);
      const out = [];
      ((o && o.metas) || []).forEach(m => {
        const it = parseMeta(m, src.type);
        if (!it) return;
        const gs = it.genres || [];
        if (gs.some(g => /reality|news|talk/i.test(g))) return;
        if (src.needAnim && !gs.some(g =>
            /anim/i.test(g))) return;
        out.push(it);
      });
      if (out.length) return out;
    }
    return [];
  }
  return [];
}
const catPageStep = src => src.kind === 'cinemeta' ? 50
  : src.kind === 'tmdb-lang' ? 20 : 1;
const idleWait = ms => new Promise(r =>
  setTimeout(r, ms || 0));
const mediaBusy = () => {
  const v = $('#video');
  return (v && !v.paused && !$('#player').classList
      .contains('hidden'))
    || (typeof audio === 'function' && currentSong()
      && !audio().paused);
};
/* Enche uma categoria ate o alvo, pagina a pagina, cedendo a
   vez pra interface entre paginas. */
const catFillLocks = {};
async function catFill(def, target, refreshNew) {
  if (catFillLocks[def.key]) {
    await catFillLocks[def.key].catch(() => {});
    if (catEntry(def.key).items.length >= target)
      return catEntry(def.key);
  }
  const job = (async () => {
    const entry = catEntry(def.key);
    if (refreshNew) {
      await Promise.all(def.sources.map(async (src, s) => {
        if (src.kind === 'curated') return;
        const items = await catFetchPage(def, s, 0)
          .catch(() => []);
        if (items.length) catAddItems(entry, items, true);
      }));
      entry.at = Date.now();
      saveCatCache();
    }
    const fillSource = async s => {
      let guard = 0;
      while (entry.items.length < target && guard++ < 40) {
        if (entry.done[s]) return;
        while (mediaBusy()) await idleWait(1500);
        const step = catPageStep(def.sources[s]);
        const base = entry.skips[s] || 0;
        const skips = def.sources[s].kind === 'curated'
          ? [0] : [base, base + step, base + step * 2];
        const pages = await Promise.all(skips.map(skip =>
          catFetchPage(def, s, skip).catch(() => [])));
        entry.skips[s] = base + step * skips.length;
        let added = 0;
        pages.forEach(items => {
          added += catAddItems(entry, items, false);
        });
        if (!added && base > 0) { entry.done[s] = true; return; }
        if (!added) await idleWait(600);
        saveCatCache();
        await idleWait(80);
      }
    };
    await Promise.all(def.sources.map((_, s) => fillSource(s)));
    entry.at = Date.now();
    saveCatCache();
    return entry;
  })();
  catFillLocks[def.key] = job;
  try { return await job; }
  finally {
    if (catFillLocks[def.key] === job)
      delete catFillLocks[def.key];
  }
}
let catPreloadStarted = false;
async function preloadCategories() {
  if (catPreloadStarted) return;
  catPreloadStarted = true;
  await idleWait(600);
  /* Tres categorias por vez, sem pesar: a tela abre normal e
     o cache enche por tras. Primeira passada deixa todas com
     centenas; a segunda aprofunda. */
  const pass = async target => {
    const queue = CAT_DEFS.slice();
    const worker = async () => {
      while (queue.length) {
        const def = queue.shift();
        const had = catEntry(def.key).items.length;
        try {
          await catFill(def, target, had > 0 && target <= 160);
        } catch (e) {}
        await idleWait(200);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  await pass(160);
  preload4k(72).catch(() => {});
  await pass(360);
}
function catHeadHtml(title, sub, count) {
  return '<div class="cat-head"><div class="cat-head-info">'
    + '<div class="cat-tag">Lil Cine</div>'
    + '<h1>' + esc(title) + '</h1>'
    + '<p>' + esc(sub || '') + '</p></div>'
    + '<div class="cat-count"><b>' + count + '</b><span>'
    + (count === 1 ? 'título' : 'títulos') + '</span></div>'
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div>';
}
async function renderCategory(el, key) {
  const def = catByKey(key);
  if (!def) return;
  const token = ++feedToken;
  view = 'cine';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  el.scrollTop = 0;
  const entry = catEntry(key);
  let shown = 0;
  el.innerHTML = catHeadHtml(def.label, def.sub,
      entry.items.length)
    + '<div class="cine-grid cat-grid" id="cat-grid"></div>'
    + (entry.items.length ? ''
      : '<div class="loading">Carregando ' + esc(def.label)
        + '…</div>');
  const grid = el.querySelector('#cat-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const slice = entry.items.slice(shown, shown + 60)
      .map(it => ptPrepare(Object.assign({}, it)));
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = entry.items.length;
    return slice.length;
  };
  drawMore();
  let filling = false;
  const ensure = async () => {
    if (filling) return;
    filling = true;
    try {
      const before = entry.items.length;
      await catFill(def, Math.max(320, shown + 180),
        before === 0 ? false : false);
      if (token !== feedToken || view !== 'cine') return;
      const loading = el.querySelector('.loading');
      if (loading && entry.items.length) loading.remove();
      drawMore();
    } catch (e) {} finally { filling = false; }
  };
  ensure();
  el.onscroll = () => {
    if (token !== feedToken) return;
    if (el.scrollTop + el.clientHeight
        > el.scrollHeight - 900) {
      if (!drawMore()) ensure();
      else if (shown > entry.items.length - 120) ensure();
    }
  };
}

/* ---------- categoria 4K ----------
   So entra filme com fonte 2160p/4K confirmada nos addons
   (rotulo da fonte). A conferencia comeca ao abrir o app, por
   tras, sem mostrar nada; apertar em 4K abre de cara com os
   confirmados (semente embutida + cache deste PC). */
const SEED_4K = [{"id":"tt4154796","type":"movie","title":"Avengers: Endgame","origTitle":"Avengers: Endgame","poster":"https://images.metahub.space/poster/small/tt4154796/img","backdrop":"https://images.metahub.space/background/medium/tt4154796/img","genres":["Action","Adventure","Sci-Fi"],"year":"2019","rating":8.4,"imdbId":"tt4154796","syn":"After the devastating events of Avengers: Infinity War (2018), the universe is in ruins. With the help of remaining allies, the Avengers assemble once more in order to reverse Thanos' actions and restore balance to the u","has4k":true},{"id":"tt26657236","type":"movie","title":"Backrooms","origTitle":"Backrooms","poster":"https://images.metahub.space/poster/small/tt26657236/img","backdrop":"https://images.metahub.space/background/medium/tt26657236/img","genres":["Horror","Sci-Fi","Thriller"],"year":"2026","rating":6.7,"imdbId":"tt26657236","syn":"Clark, an angry architect, chases the source of impossible power failures when a glowing gap opens in his basement, but the yellow maze beyond it threatens his sanity, his friends, and Mary.","has4k":true},{"id":"tt4481414","type":"movie","title":"Gifted","origTitle":"Gifted","poster":"https://images.metahub.space/poster/small/tt4481414/img","backdrop":"https://images.metahub.space/background/medium/tt4481414/img","genres":["Drama"],"year":"2017","rating":7.6,"imdbId":"tt4481414","syn":"Frank, a single man raising his child prodigy niece Mary, is drawn into a custody battle with his mother.","has4k":true},{"id":"tt32261958","type":"movie","title":"Verity","origTitle":"Verity","poster":"https://images.metahub.space/poster/small/tt32261958/img","backdrop":"https://images.metahub.space/background/medium/tt32261958/img","genres":["Crime","Drama","Mystery"],"year":"2026","rating":0,"imdbId":"tt32261958","syn":"Lowen Ashleigh gets hired by Jeremy Crawford to ghostwrite novels for his bestselling author wife Verity, who's unable to finish after an accident. Lowen uncovers Verity's disturbing truths while residing at the Crawford","has4k":true},{"id":"tt14413964","type":"movie","title":"Steps","origTitle":"Steps","poster":"https://images.metahub.space/poster/small/tt14413964/img","backdrop":"https://images.metahub.space/background/medium/tt14413964/img","genres":["Animation","Adventure","Comedy"],"year":"2026","rating":0,"imdbId":"tt14413964","syn":"Blamed for magical mischief at the Royal Ball, stepsister Lilith turns her sister into a frog. She must work with Cinderella and a troll to save the kingdom and prove villains deserve happy endings too.","has4k":true},{"id":"tt20969586","type":"movie","title":"Thunderbolts*","origTitle":"Thunderbolts*","poster":"https://images.metahub.space/poster/small/tt20969586/img","backdrop":"https://images.metahub.space/background/medium/tt20969586/img","genres":["Action","Adventure","Crime"],"year":"2025","rating":7.1,"imdbId":"tt20969586","syn":"After finding themselves ensnared in a death trap, an unconventional team of antiheroes must go on a dangerous mission that will force them to confront the darkest corners of their pasts.","has4k":true},{"id":"tt4729430","type":"movie","title":"Klaus","origTitle":"Klaus","poster":"https://images.metahub.space/poster/small/tt4729430/img","backdrop":"https://images.metahub.space/background/medium/tt4729430/img","genres":["Animation","Adventure","Comedy"],"year":"2019","rating":8.2,"imdbId":"tt4729430","syn":"A simple act of kindness always sparks another, even in a frozen, faraway place. When Smeerensburg's new postman, Jesper, befriends toymaker Klaus, their gifts melt an age-old feud and deliver a sleigh full of holiday tr","has4k":true},{"id":"tt0338348","type":"movie","title":"The Polar Express","origTitle":"The Polar Express","poster":"https://images.metahub.space/poster/small/tt0338348/img","backdrop":"https://images.metahub.space/background/medium/tt0338348/img","genres":["Animation","Adventure","Family"],"year":"2004","rating":6.6,"imdbId":"tt0338348","syn":"On Christmas Eve, a young boy embarks on a magical adventure to the North Pole on the Polar Express, while learning about friendship, bravery, and the spirit of Christmas.","has4k":true},{"id":"tt34379051","type":"movie","title":"By Any Means","origTitle":"By Any Means","poster":"https://images.metahub.space/poster/small/tt34379051/img","backdrop":"https://images.metahub.space/background/medium/tt34379051/img","genres":["Action","Crime","Thriller"],"year":"2026","rating":0,"imdbId":"tt34379051","syn":"A notorious mafia hitman and a young Black FBI agent team up to investigate the murders of civil rights leaders in 1966 Mississippi.","has4k":true},{"id":"tt0111161","type":"movie","title":"The Shawshank Redemption","origTitle":"The Shawshank Redemption","poster":"https://images.metahub.space/poster/small/tt0111161/img","backdrop":"https://images.metahub.space/background/medium/tt0111161/img","genres":["Drama"],"year":"1994","rating":9.3,"imdbId":"tt0111161","syn":"After a banker is sentenced to life in Shawshank Prison, he forms an unlikely friendship with a seasoned inmate and clings to hope amid cruelty and corruption.","has4k":true},{"id":"tt3850590","type":"movie","title":"Krampus","origTitle":"Krampus","poster":"https://images.metahub.space/poster/small/tt3850590/img","backdrop":"https://images.metahub.space/background/medium/tt3850590/img","genres":["Comedy","Fantasy","Horror"],"year":"2015","rating":6.2,"imdbId":"tt3850590","syn":"A boy who has a bad Christmas accidentally summons a festive demon to his family home.","has4k":true},{"id":"tt14849194","type":"movie","title":"The Holdovers","origTitle":"The Holdovers","poster":"https://images.metahub.space/poster/small/tt14849194/img","backdrop":"https://images.metahub.space/background/medium/tt14849194/img","genres":["Comedy","Drama"],"year":"2023","rating":7.9,"imdbId":"tt14849194","syn":"In 1970, a curmudgeonly history teacher at a New England boarding school remains on campus during Christmas break to supervise held over students, and ends up forming an unlikely bond with a brainy but damaged troublemak","has4k":true},{"id":"tt32547691","type":"movie","title":"Pressure","origTitle":"Pressure","poster":"https://images.metahub.space/poster/small/tt32547691/img","backdrop":"https://images.metahub.space/background/medium/tt32547691/img","genres":["Drama","History","Thriller"],"year":"2026","rating":7.3,"imdbId":"tt32547691","syn":"In the tense 72 hours before D-Day, General Dwight D. Eisenhower and Captain James Stagg face an impossible choice--launch the most dangerous seaborne invasion in history or risk losing the war altogether.","has4k":true},{"id":"tt1951264","type":"movie","title":"The Hunger Games: Catching Fire","origTitle":"The Hunger Games: Catching Fire","poster":"https://images.metahub.space/poster/small/tt1951264/img","backdrop":"https://images.metahub.space/background/medium/tt1951264/img","genres":["Action","Adventure","Romance"],"year":"2013","rating":7.5,"imdbId":"tt1951264","syn":"Katniss Everdeen and Peeta Mellark become targets of the Capitol after their victory in the 74th Hunger Games sparks a rebellion in the Districts of Panem.","has4k":true},{"id":"tt0241527","type":"movie","title":"Harry Potter and the Sorcerer's Stone","origTitle":"Harry Potter and the Sorcerer's Stone","poster":"https://images.metahub.space/poster/small/tt0241527/img","backdrop":"https://images.metahub.space/background/medium/tt0241527/img","genres":["Adventure","Family","Fantasy"],"year":"2001","rating":7.7,"imdbId":"tt0241527","syn":"An orphaned boy enrolls in a school of wizardry, where he learns the truth about himself, his family and the terrible evil that haunts the magical world.","has4k":true},{"id":"tt33071426","type":"movie","title":"The Drama","origTitle":"The Drama","poster":"https://images.metahub.space/poster/small/tt33071426/img","backdrop":"https://images.metahub.space/background/medium/tt33071426/img","genres":["Comedy","Drama","Romance"],"year":"2026","rating":7.1,"imdbId":"tt33071426","syn":"A happily-engaged couple is put to the test when an unexpected turn sends their wedding week off the rails.","has4k":true},{"id":"tt11378946","type":"movie","title":"Michael","origTitle":"Michael","poster":"https://images.metahub.space/poster/small/tt11378946/img","backdrop":"https://images.metahub.space/background/medium/tt11378946/img","genres":["Biography","Drama","History"],"year":"2026","rating":7.3,"imdbId":"tt11378946","syn":"The early life of musician Michael Jackson, from the discovery of his talent as the lead of the Jackson Five to the artist whose creative ambition fueled a pursuit to become the biggest entertainer in the world.","has4k":true},{"id":"tt27369017","type":"movie","title":"Hope","origTitle":"Hope","poster":"https://images.metahub.space/poster/small/tt27369017/img","backdrop":"https://images.metahub.space/background/medium/tt27369017/img","genres":["Action","Drama","Horror"],"year":"2026","rating":6.9,"imdbId":"tt27369017","syn":"A mysterious discovery is made on the outskirts of the remote harbor town. The residents find themselves in a desperate fight for survival against something they have never encountered before.","has4k":true},{"id":"tt34385689","type":"movie","title":"Paper Tiger","origTitle":"Paper Tiger","poster":"https://images.metahub.space/poster/small/tt34385689/img","backdrop":"https://images.metahub.space/background/medium/tt34385689/img","genres":["Crime","Drama","Thriller"],"year":"2026","rating":7,"imdbId":"tt34385689","syn":"Two brothers pursue the American Dream but get entangled in a dangerous Russian mafia scheme that terrorizes their family, testing their bond as betrayal becomes possible.","has4k":true},{"id":"tt0120737","type":"movie","title":"The Lord of the Rings: The Fellowship of the Ring","origTitle":"The Lord of the Rings: The Fellowship of the Ring","poster":"https://images.metahub.space/poster/small/tt0120737/img","backdrop":"https://images.metahub.space/background/medium/tt0120737/img","genres":["Adventure","Drama","Fantasy"],"year":"2001","rating":8.9,"imdbId":"tt0120737","syn":"A meek Hobbit from the Shire and eight companions set out on a journey to destroy the powerful One Ring and save Middle-earth from the Dark Lord Sauron.","has4k":true},{"id":"tt37267166","type":"movie","title":"The Hunchback, Soul of Paris","origTitle":"The Hunchback, Soul of Paris","poster":"https://images.metahub.space/poster/small/tt37267166/img","backdrop":"https://images.metahub.space/background/medium/tt37267166/img","genres":["Drama"],"year":"2026","rating":0,"imdbId":"tt37267166","syn":"As cholera threatens to ravage the city of Paris in 1830, a hunchback hunted for medical experiments is caught between political turmoil and impossible love.","has4k":true},{"id":"tt0816692","type":"movie","title":"Interstellar","origTitle":"Interstellar","poster":"https://images.metahub.space/poster/small/tt0816692/img","backdrop":"https://images.metahub.space/background/medium/tt0816692/img","genres":["Adventure","Sci-Fi"],"year":"2014","rating":8.7,"imdbId":"tt0816692","syn":"In a dystopian future where Earth has become near-uninhabitable, a team of astronauts embark on a mission to find a new home for humanity.","has4k":true},{"id":"tt37281055","type":"movie","title":"Buddy","origTitle":"Buddy","poster":"https://images.metahub.space/poster/small/tt37281055/img","backdrop":"https://images.metahub.space/background/medium/tt37281055/img","genres":["Fantasy","Horror","Thriller"],"year":"2026","rating":6.6,"imdbId":"tt37281055","syn":"A brave girl and her friends must escape a kids television show.","has4k":true},{"id":"tt33095251","type":"movie","title":"Tony","origTitle":"Tony","poster":"https://images.metahub.space/poster/small/tt33095251/img","backdrop":"https://images.metahub.space/background/medium/tt33095251/img","genres":["Biography","Comedy","Drama"],"year":"2026","rating":7.6,"imdbId":"tt33095251","syn":"A 19-year-old Anthony Bourdain travels to Provincetown and stumbles into the chaotic world of a restaurant kitchen, setting off a summer that will shape the course of his life.","has4k":true}];
let fourKCache = {};
try { fourKCache = JSON.parse(
  localStorage.getItem('pc_4k_cache') || '{}'); } catch (e) {}
let fourKItems = [];
try { fourKItems = JSON.parse(
  localStorage.getItem('pc_4k_items') || '[]'); } catch (e) {}
if (!Array.isArray(fourKItems)) fourKItems = [];
SEED_4K.forEach(it => {
  if (!fourKItems.some(x => itemDedupeKey(x)
      === itemDedupeKey(it))) fourKItems.push(it);
  fourKCache[it.imdbId || it.id] = { ok: true, at: Date.now() };
});
function save4kCache() {
  const keys = Object.keys(fourKCache);
  if (keys.length > 900) keys.slice(0, keys.length - 900)
    .forEach(k => delete fourKCache[k]);
  try {
    localStorage.setItem('pc_4k_cache',
      JSON.stringify(fourKCache));
    localStorage.setItem('pc_4k_items',
      JSON.stringify(fourKItems.slice(0, 240)));
  } catch (e) {}
}
async function has4k(it) {
  const id = it.imdbId || it.id;
  const hit = fourKCache[id];
  if (hit && Date.now() - hit.at
      < (hit.ok ? 7 : 1) * 24 * 3600 * 1000)
    return !!hit.ok;
  /* HdHub primeiro (rotula 4K de verdade) e corrida: o
     primeiro addon que confirmar encerra, sem esperar todos. */
  const addons = addonList()
    .filter(a => a.name !== 'AnimesFHD')
    .sort((a, b) => (b.name === 'HdHub') - (a.name === 'HdHub'));
  let answered = 0;
  const jobs = addons.map(async addon => {
    const o = await getJson(addon.base + '/stream/movie/'
      + encodeURIComponent(id) + '.json', 8000);
    if (o) answered++;
    const ok = ((o && o.streams) || []).some(st => st.url
      && /(2160p?|4k|uhd)/.test(norm((st.name || '') + ' '
        + (st.title || '') + ' ' + (st.description || ''))));
    if (ok) return true;
    throw new Error('sem 4k');
  });
  let ok = false;
  try { ok = await Promise.any(jobs); } catch (e) { ok = false; }
  if (ok || answered > 0) {
    fourKCache[id] = { ok, at: Date.now() };
    save4kCache();
  }
  return ok;
}
let fourKPreloadStarted = false, fourKSkip = 0;
async function preload4k(target) {
  target = target || 72;
  if (fourKItems.length >= target && fourKPreloadStarted)
    return;
  fourKPreloadStarted = true;
  const seen = new Set(fourKItems.map(itemDedupeKey));
  while (fourKItems.length < target && fourKSkip <= 600) {
    while (mediaBusy()) await idleWait(1500);
    const pool = (await catalog('movie', '', fourKSkip)
      .catch(() => []))
      .filter(it => !seen.has(itemDedupeKey(it)));
    fourKSkip += 50;
    if (!pool.length) break;
    /* Seis conferencias por vez, cedendo pra interface. */
    for (let i = 0; i < pool.length
        && fourKItems.length < target; i += 6) {
      const batch = pool.slice(i, i + 6);
      const oks = await Promise.all(batch.map(has4k));
      batch.forEach((it, j) => {
        if (!oks[j]) return;
        it.has4k = true;
        seen.add(itemDedupeKey(it));
        fourKItems.push(compactItem(it));
      });
      save4kCache();
      await idleWait(120);
    }
  }
}
async function render4k(el) {
  const token = ++feedToken;
  view = 'cine';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  el.scrollTop = 0;
  let shown = 0;
  el.innerHTML = catHeadHtml('Filmes em 4K',
      'Só filmes com fonte 4K (2160p) confirmada nas fontes',
      fourKItems.length)
    + '<div class="cine-grid cat-grid" id="k4-grid"></div>';
  const grid = el.querySelector('#k4-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const slice = fourKItems.slice(shown, shown + 60)
      .map(it => ptPrepare(Object.assign({}, it,
        { has4k: true })));
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = fourKItems.length;
    return slice.length;
  };
  drawMore();
  preload4k(120).then(() => {
    if (token === feedToken && view === 'cine') drawMore();
  }).catch(() => {});
  el.onscroll = () => {
    if (token !== feedToken) return;
    if (el.scrollTop + el.clientHeight
        > el.scrollHeight - 900) {
      if (!drawMore())
        preload4k(fourKItems.length + 48).then(() => {
          if (token === feedToken) drawMore();
        }).catch(() => {});
    }
  };
}

/* ---------- detalhe ---------- */
let detailItem = null, detailEps = [];
async function openDetail(it, autoplay) {
  detailItem = it;
  detailEps = [];
  const d = $('#detail');
  d.classList.remove('hidden');
  const draw = () => {
    const cont = continueEntries().find(o => o.id === it.id);
    const dlId = it.id + (it.type === 'series' && cont
      ? ':' + cont.season + ':' + cont.episode : '');
    const downloaded = !!downloadedEntry('movie', dlId)
      || !!downloadedEntry('movie', it.id);
    d.innerHTML = '<div class="detail-card">'
      + '<div class="detail-hero">'
      + '<img class="bg" src="' + esc(it.backdrop || it.poster)
      + '" alt=""><div class="shade"></div>'
      + '<button class="x" id="d-close">' + icon('x') + '</button>'
      + '<div class="info"><h1>' + esc(it.title) + '</h1>'
      + '<div class="meta muted">' + esc(metaLine(it))
      + (it.origTitle && norm(it.origTitle) !== norm(it.title)
        ? '  ·  ' + esc(it.origTitle) : '')
      + '<span class="dl-icon ' + (downloaded ? 'yes' : 'yes')
      + '" title="Baixável">' + icon(downloaded ? 'check' : 'download')
      + '</span></div></div></div>'
      + '<div class="detail-body"><p class="syn">' + esc(it.syn) + '</p>'
      + '<div class="detail-actions">'
      + '<button class="btn green" id="d-play">▶ '
      + (cont ? 'Continuar' : 'Assistir') + '</button>'
      + '<button class="round-btn' + (inList(it) ? ' on' : '')
      + '" id="d-list" title="Minha lista">'
      + icon(inList(it) ? 'check' : 'plus') + '</button>'
      + '<button class="round-btn' + (isFavorite(it) ? ' on' : '')
      + '" id="d-fav" title="Favoritar">'
      + icon(isFavorite(it) ? 'heartFill' : 'heart') + '</button>'
      + '<button class="round-btn" id="d-share" title="Compartilhar">'
      + icon('share') + '</button></div>'
      + '<div id="d-eps"></div></div></div>';
    $('#d-close').onclick = closeDetail;
    $('#d-list').onclick = () => { toggleList(it); draw(); };
    $('#d-fav').onclick = () => { toggleFavorite(it); draw(); };
    $('#d-share').onclick = () => {
      const text = it.title + ' — no Lil Hub';
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      toast('Copiado pra compartilhar.');
    };
    $('#d-play').onclick = () => {
      if (it.type === 'movie') watchChoice(it, 0, 0);
      else if (cont) watchChoice(it, cont.season, cont.episode);
      else if (detailEps.length)
        watchChoice(it, detailEps[0].season, detailEps[0].episode);
      else toast('Carregando episódios…');
    };
    if (it.type === 'series') drawEps();
  };
  const drawEps = () => {
    const box = $('#d-eps');
    if (!box) return;
    if (!detailEps.length) {
      box.innerHTML = '<div class="loading">Carregando episódios…</div>';
      return;
    }
    const seasons = [...new Set(detailEps.map(e => e.season))]
      .sort((a, b) => a - b);
    let cur = seasons.includes(it.seasonHint || 1)
      ? (it.seasonHint || 1) : seasons[0];
    const drawSeason = () => {
      box.innerHTML = '<h2 class="sec">Episódios</h2>'
        + '<div class="season-pick">' + seasons.map(s =>
          '<button data-s="' + s + '" class="'
          + (s === cur ? 'on' : '') + '">Temporada ' + s
          + '</button>').join('') + '</div>'
        + detailEps.filter(e => e.season === cur).map(e => {
          const dl = downloadedEntry('movie',
            it.id + ':' + e.season + ':' + e.episode);
          return '<div class="ep" data-s="' + e.season + '" data-e="'
            + e.episode + '"><img loading="lazy" src="'
            + esc(e.thumb || it.backdrop || it.poster) + '" alt="">'
            + '<div><div class="et">' + e.episode + '. '
            + esc(e.name || ('Episódio ' + e.episode)) + '</div>'
            + '<div class="es">' + esc(e.overview) + '</div></div>'
            + '<button class="round-btn ep-dl' + (dl ? ' on' : '')
            + '" data-dl="1" title="Baixar episódio">'
            + icon(dl ? 'check' : 'download') + '</button></div>';
        }).join('');
      box.querySelectorAll('.season-pick button').forEach(b =>
        b.onclick = () => { cur = Number(b.dataset.s); drawSeason(); });
      box.querySelectorAll('.ep').forEach(row => {
        row.onclick = e => {
          if (e.target.closest('[data-dl]')) {
            downloadTitle(it, Number(row.dataset.s),
              Number(row.dataset.e));
            return;
          }
          watchChoice(it, Number(row.dataset.s),
            Number(row.dataset.e));
        };
      });
    };
    drawSeason();
  };
  draw();
  localize(it, () => { if (detailItem === it) draw(); });
  if (it.type === 'series') {
    const metaId = it.imdbId || it.id;
    const metaUrl = String(it.id || '').startsWith('afhd:')
      ? 'https://animesfhd.net/stremio/meta/series/'
        + encodeURIComponent(it.id) + '.json'
      : 'https://v3-cinemeta.strem.io/meta/series/'
        + encodeURIComponent(metaId) + '.json';
    const o = await getJson(metaUrl, 15000);
    const vids = (o && o.meta && o.meta.videos) || [];
    detailEps = vids.map(v => ({
      season: v.season || 1, episode: v.episode || v.number,
      name: v.name || v.title || '', thumb: v.thumbnail || '',
      overview: looksPt(v.overview || v.description)
        ? (v.overview || v.description) : '',
    })).filter(e => e.season > 0 && e.episode > 0)
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const mergePt = () => {
      (it.ptVideos || []).forEach(v => {
        const ep = detailEps.find(e => e.season === v.season
          && e.episode === (v.episode || v.number));
        if (!ep) return;
        if (v.name) ep.name = v.name;
        const ov = v.overview || v.description || '';
        if (looksPt(ov)) ep.overview = ov;
      });
      detailEps.forEach(e => {
        if (!e.overview) e.overview = 'Episódio ' + e.episode
          + ' da temporada ' + e.season + ' de ' + it.title
          + '. A história continua com novos conflitos e reviravoltas.';
      });
    };
    mergePt();
    if (detailItem === it) drawEps();
    localize(it, () => {
      if (detailItem === it) { mergePt(); draw(); }
    });
  }
  if (autoplay) {
    const cont = continueEntries().find(o => o.id === it.id);
    if (it.type === 'movie') watchChoice(it, 0, 0);
    else if (cont) watchChoice(it, cont.season, cont.episode);
  }
}
function closeDetail() {
  detailItem = null;
  $('#detail').classList.add('hidden');
  $('#detail').innerHTML = '';
}
/* Assistir pergunta igual episodio de serie no Android:
   Dublado / Legendado / Personalizado / Baixar. */
function watchChoice(it, season, episode) {
  const label = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  openModal('<h1 style="text-align:left;font-size:23px">'
    + esc(label) + '</h1>'
    + '<p class="sub" style="text-align:left">Como você quer assistir?</p>'
    + '<div class="choice-list">'
    + '<button class="choice" data-m="dubbed">' + icon('play')
    + '<span>Dublado<small>Áudio em português, direto</small></span></button>'
    + '<button class="choice" data-m="subbed">' + icon('layers')
    + '<span>Legendado<small>Áudio original com legenda</small></span></button>'
    + '<button class="choice" data-m="custom">' + icon('sliders')
    + '<span>Personalizado<small>Escolher a fonte na lista</small></span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>Baixar<small>Guardar neste PC pra ver sem internet</small></span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      if (b.dataset.m === 'download')
        downloadTitle(it, season, episode);
      else playTitle(it, season, episode, b.dataset.m);
    };
  });
}

/* ---------- fontes (addons PT-BR + addons da conta) ---------- */
/* Fontes embutidas: entram sozinhas, ocultas nos Ajustes.
   AnimesFHD (17/12): manifest publico sem conta, anime dublado
   conferido; IDs proprios afhd:, casa por titulo em fetchSources. */
const BUILTIN_ADDONS = [
  { name: 'King Cine', base: 'https://king-cine.onrender.com' },
  { name: 'AnimesFHD', base: 'https://animesfhd.net/stremio' },
  { name: 'FenixFlix', base: 'https://fenixflix.fenixhub.online',
    dubbedOnly: true },
  { name: 'Kydra Web',
    base: 'https://kydra-web-addon-ljv0.onrender.com' },
  { name: 'Nika (anime dublado)',
    base: 'https://b4b91c1c2864-nika.baby-beamup.club',
    dubbedOnly: true },
  { name: 'HdHub', base: 'https://hdhub.thevolecitor.qzz.io' },
  { name: 'Brazuca',
    base: 'https://94c8cb9f702d-brazuca-torrents.baby-beamup.club' },
  { name: 'MediaFusion', base: 'https://mediafusion.elfhosted.com' },
];
/* Addons que exigem link pessoal: nao da pra embutir. */
const PERSONAL_ADDONS = [
  { name: 'FrostStream', desc: 'Filmes e séries dublados PT-BR',
    get: 'https://froststream.cc', dubbedOnly: true },
  { name: 'Sessão Fechada',
    desc: 'Filmes e séries dublados, acesso grátis',
    get: 'https://sessaofechada.duckdns.org', dubbedOnly: true },
  { name: 'BXStream', desc: 'Filmes e séries em português',
    get: 'https://bxstream.fun/configure' },
  { name: 'PenguPlay', desc: 'Reserva legendada/original',
    get: 'https://pengu.uk/configure' },
  { name: 'Flix-Streams', desc: 'Reserva legendada/original',
    get: 'https://flixnest.app/flix-streams/configure' },
  { name: 'NoirPlus', desc: 'Filme, série, anime e dorama' },
  { name: 'FastCine', desc: 'Filmes e séries dublados PT-BR',
    dubbedOnly: true },
];
function addonBase(u) {
  return String(u || '').replace(/\/manifest\.json$/, '')
    .replace(/\/+$/, '');
}
function addonList() {
  const out = [];
  const rd = String(P.get('rd_token', '') || '').trim();
  if (rd) out.push({ name: 'Torrentio/RD',
    base: 'https://torrentio.strem.fun/realdebrid=' + rd });
  const fromAccount = P.getJson('addons_v2', null);
  const account = Array.isArray(fromAccount) ? fromAccount : [];
  const disabledBases = new Set(account
    .filter(a => a && a.builtin && a.enabled === false)
    .map(a => addonBase(a.base)));
  BUILTIN_ADDONS.forEach(a => {
    if (!disabledBases.has(a.base)) out.push({ ...a });
  });
  account.filter(a => a && a.base && !a.builtin
      && a.enabled !== false)
    .forEach(a => out.push({ name: a.name || 'Addon',
      base: addonBase(a.base), dubbedOnly: !!a.dubbedOnly }));
  const extraRaw = String(P.get('extra_manifests', '')
    || P.get('pc_extra_addon', '') || '');
  extraRaw.split(/[\n,]/).map(x => x.trim()).filter(Boolean)
    .forEach((u, i) => out.push({
      name: 'Addon extra' + (i ? ' ' + (i + 1) : ''),
      base: addonBase(u) }));
  const seen = new Set();
  return out.filter(a => !seen.has(a.base) && seen.add(a.base));
}
/* Instala addon colado (generico ou de link pessoal), conferindo
   o manifest antes. Embutido nao instala de novo. */
async function installAddonLink(raw, forced) {
  const base = addonBase(String(raw || '').trim()
    .replace(/^stremio:\/\//, 'https://'));
  if (!/^https?:\/\//.test(base)) {
    toast('Cole o link inteiro do addon.'); return false;
  }
  toast('Conferindo addon…');
  const m = await getJson(base + '/manifest.json', 20000);
  if (!m || !m.name) {
    toast(forced ? 'Link do ' + forced.name
        + ' não respondeu. Gere de novo e cole inteiro.'
      : 'Esse link não respondeu. Confira e tente de novo.');
    return false;
  }
  if (m.behaviorHints && m.behaviorHints.configurationRequired) {
    toast(forced ? 'Esse é o link público do ' + forced.name
        + '. Gere seu link pessoal configurado e cole ele aqui.'
      : 'Esse addon pede configuração: gere o link configurado '
        + 'na página dele e cole aqui.');
    return false;
  }
  if (BUILTIN_ADDONS.some(a => a.base === base)) {
    toast('Esse já vem no app, não precisa instalar.');
    return false;
  }
  const list = P.getJson('addons_v2', []);
  const arr = Array.isArray(list) ? list : [];
  const name = forced ? forced.name : m.name;
  const entry = { name, base, enabled: true,
    updatedAt: Date.now(),
    dubbedOnly: !!(forced && forced.dubbedOnly),
    version: m.version || '',
    catalogs: (m.catalogs || []).length,
    types: (m.types || []).join(','),
    logo: m.logo || '' };
  const idx = arr.findIndex(a => a && !a.builtin
    && (addonBase(a.base) === base
      || (forced && a.name === forced.name)));
  if (idx >= 0) arr[idx] = entry; else arr.push(entry);
  P.set('addons_v2', arr);
  toast(name + (idx >= 0
    ? ' atualizado com seu novo link' : ' instalado'));
  return true;
}
function sourceInfo(st, addon) {
  const label = norm((st.name || '') + ' ' + (st.title || '')
    + ' ' + (st.description || ''));
  const spanish = /(espanol|castellano|latino|spanish)/.test(label)
    && !/(portugues|dublado|pt br|ptbr)/.test(label);
  const dubbed = /(dublado|portugues|pt br|ptbr|audio pt)/.test(label)
    || !!addon.dubbedOnly;
  const subbed = /(legendado|legenda|subtitled|subs)/.test(label)
    || (!dubbed && !spanish);
  let s = 0;
  if (dubbed) s += 100;
  const org = norm(addon.name || '');
  if (org.includes('king')) s += 30;
  else if (org.includes('animesfhd')) s += 28;
  if (/2160|4k/.test(label)) s += 12;
  else if (/1080/.test(label)) s += 16;
  else if (/720/.test(label)) s += 8;
  if (/hevc|x265|h265/.test(label)) s -= 25;
  if (/\.mkv/.test(label)) s -= 10;
  if (/\.mp4/.test(label)) s += 6;
  if (/\.m3u8|hls/.test(label)) s += 6;
  if (/cam|tsrip|hdcam/.test(label)) s -= 60;
  return { score: spanish ? -999 : s, dubbed, subbed };
}
/* AnimesFHD usa IDs proprios (afhd:): casa o titulo no catalogo
   dele (dublado primeiro), pega o episodio no meta e a fonte. */
async function animesFhdSources(it, season, episode, mode) {
  const base = 'https://animesfhd.net/stremio';
  const addon = { name: 'AnimesFHD' };
  const toSrc = o => ((o && o.streams) || [])
    .filter(st => st.url && /^https?:/.test(st.url))
    .map(st => {
      const info = sourceInfo(st, addon);
      return { url: st.url, origin: 'AnimesFHD',
        label: String(st.name || 'AnimesFHD').replace(/\n/g, ' ')
          + (st.title ? ' · ' + String(st.title).split('\n')[0] : ''),
        score: info.score, dubbed: info.dubbed,
        subbed: info.subbed };
    }).filter(x => x.score > -900);
  try {
    let metaId = String(it.id || '').startsWith('afhd:')
      ? it.id : null;
    if (!metaId) {
      const titles = [it.origTitle, it.title].filter(Boolean);
      const cat = it.type === 'series' ? 'afhd-populares'
        : 'afhd-filmes';
      for (const t of titles) {
        const o = await getJson(base + '/catalog/' + it.type + '/'
          + cat + '/search=' + encodeURIComponent(t) + '.json',
          15000);
        const metas = (o && o.metas) || [];
        const clean = x => norm(String(x || '')
          .replace(/\((dublado|legendado)\)/gi, ''));
        const want = clean(t);
        const matches = metas.filter(m => clean(m.name) === want);
        const pick = matches.find(m => mode === 'subbed'
            ? /legendado/i.test(m.name || '')
            : /dublado/i.test(m.name || ''))
          || matches[0];
        if (pick) { metaId = pick.id; break; }
      }
      if (!metaId) return [];
    }
    if (it.type !== 'series')
      return toSrc(await getJson(base + '/stream/movie/'
        + encodeURIComponent(metaId) + '.json', 20000));
    const meta = await getJson(base + '/meta/series/'
      + encodeURIComponent(metaId) + '.json', 20000);
    const vids = (meta && meta.meta && meta.meta.videos) || [];
    const ep = vids.find(v => (v.season || 1) === season
      && (v.episode || v.number) === episode)
      || vids.find(v => (v.episode || v.number) === episode);
    if (!ep || !ep.id) return [];
    return toSrc(await getJson(base + '/stream/series/'
      + encodeURIComponent(ep.id) + '.json', 20000));
  } catch (e) { return []; }
}
async function fetchSources(it, season, episode, mode) {
  await localize(it);
  const id = it.imdbId || it.id;
  const streamId = it.type === 'series'
    ? id + ':' + season + ':' + episode : id;
  const jobs = addonList().map(async addon => {
    const o = await getJson(addon.base + '/stream/' + it.type
      + '/' + encodeURIComponent(streamId) + '.json', 25000);
    return ((o && o.streams) || [])
      .filter(st => st.url && /^https?:/.test(st.url))
      .map(st => {
        const info = sourceInfo(st, addon);
        return { url: st.url, origin: addon.name,
          label: String(st.name || addon.name).replace(/\n/g, ' ')
            + (st.title ? ' · ' + String(st.title).split('\n')[0] : ''),
          score: info.score, dubbed: info.dubbed,
          subbed: info.subbed };
      }).filter(s => s.score > -900);
  });
  jobs.push(animesFhdSources(it, season, episode, mode));
  let all = (await Promise.all(jobs)).flat();
  if (mode === 'dubbed') {
    const d = all.filter(s => s.dubbed);
    if (d.length) all = d;
  } else if (mode === 'subbed') {
    const s2 = all.filter(s => s.subbed && !s.dubbed);
    if (s2.length) all = s2;
    all.forEach(s => { s.score += s.dubbed ? 0 : 50; });
  }
  all.sort((a, b) => b.score - a.score);
  const seen = new Set();
  return all.filter(s => !seen.has(s.url) && seen.add(s.url))
    .slice(0, 40);
}

/* ---------- player de video ---------- */
let hls = null, playCtx = null, saveTimer = 0, idleTimer = 0;
let nextEpTimer = 0, nextEpCancelled = '', skipShownFor = '';
let skipExternal = [], skipExternalLoaded = false,
  skipExternalNoIntro = false, skipExternalKey = '';
let lastSkipAt = 0, lastSkipTarget = -1, lastSkipKind = -1,
  lastSkipStart = -1, skipSeeking = false;
let burstFrom = -1, burstTarget = -1, burstAt = 0, burstKey = '',
  burstTimer = 0;
function openPlayerUi(title) {
  $('#player').classList.remove('hidden');
  $('#player-title').textContent = title;
  $('#player-msg').textContent = '';
  $('#skip-intro').classList.add('hidden');
  $('#next-ep').classList.add('hidden');
  drawPlayerControls();
  pokePlayerUi();
}
function pokePlayerUi() {
  const p = $('#player');
  p.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!$('#video').paused) p.classList.add('idle');
  }, 3200);
}
function stopVideo() {
  const v = $('#video');
  clearInterval(saveTimer);
  clearInterval(nextEpTimer);
  if (hls) { hls.destroy(); hls = null; }
  v.pause(); v.removeAttribute('src'); v.load();
}
function drawPlayerControls() {
  const v = $('#video');
  const c = $('#player-controls');
  c.innerHTML =
    '<button class="ctl" id="vc-back10" title="Voltar 10s">-10s</button>'
    + '<button class="ctl main" id="vc-play" title="Tocar/pausar">'
    + icon(v.paused ? 'play' : 'pause') + '</button>'
    + '<button class="ctl" id="vc-fwd10" title="Avançar 10s">+10s</button>'
    + '<button class="ctl" id="vc-vol" title="Volume">' + icon('volume')
    + '</button><input id="vc-volrange" type="range" min="0" max="100" '
    + 'value="' + Math.round(v.volume * 100) + '" style="width:84px;'
    + 'accent-color:var(--green)">'
    + '<span class="spacer"></span>'
    + (playCtx && playCtx.it && playCtx.it.type === 'series'
      ? '<button class="ctl" id="vc-next" title="Próximo episódio">'
        + icon('next') + '</button>' : '')
    + '<button class="ctl" id="vc-speed" title="Velocidade">'
    + (v.playbackRate || 1) + 'x</button>'
    + '<button class="ctl" id="vc-dl" title="Baixar">' + icon('download')
    + '</button>'
    + '<button class="ctl" id="vc-pip" title="Miniplayer">'
    + icon('pip') + '</button>'
    + '<button class="ctl" id="vc-full" title="Tela cheia">'
    + icon('expand') + '</button>';
  $('#vc-play').onclick = toggleVideoPlay;
  $('#vc-back10').onclick = () => videoSeekTo(v.currentTime - 10);
  $('#vc-fwd10').onclick = () => videoSeekTo(v.currentTime + 10);
  $('#vc-vol').onclick = () => { v.muted = !v.muted; };
  $('#vc-volrange').oninput = e => {
    v.volume = Number(e.target.value) / 100; v.muted = false;
  };
  const nx = $('#vc-next');
  if (nx) nx.onclick = () => playNextEpisode();
  $('#vc-speed').onclick = () => {
    const opts = [0.75, 1, 1.25, 1.5, 2];
    const i = opts.indexOf(v.playbackRate);
    v.playbackRate = opts[(i + 1) % opts.length];
    drawPlayerControls();
  };
  $('#vc-dl').onclick = () => {
    if (playCtx && playCtx.it)
      downloadTitle(playCtx.it, playCtx.season, playCtx.episode);
  };
  $('#vc-pip').onclick = async () => {
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch (e) { toast('Miniplayer não disponível nesta fonte.'); }
  };
  $('#vc-full').onclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
}
function toggleVideoPlay() {
  const v = $('#video');
  if (v.paused) v.play().catch(() => {});
  else v.pause();
  pokePlayerUi();
}
function playSourceAt(at) {
  if (!playCtx || !playCtx.sources[at]) return;
  playCtx.at = at;
  const s = playCtx.sources[at];
  const v = $('#video');
  const resume = playCtx.resume || 0;
  stopVideo();
  $('#player-src').value = String(at);
  $('#player-msg').textContent = 'Fonte: ' + s.origin
    + (s.dubbed ? ' · dublado' : '') + ' · se travar, troca a fonte acima.';
  const isHls = /\.m3u8(\?|$)/i.test(s.url) || s.url.includes('/m3u8/');
  if (isHls && window.Hls && Hls.isSupported()) {
    hls = new Hls({ enableWorker: true });
    hls.loadSource(s.url);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data && data.fatal) nextSource();
    });
  } else {
    v.src = s.url;
    v.play().catch(() => {});
  }
  v.onloadedmetadata = () => {
    if (resume > 30 && v.duration > resume + 60)
      v.currentTime = resume;
    drawPlayerControls();
  };
  v.onerror = () => nextSource();
  clearInterval(saveTimer);
  saveTimer = setInterval(() => {
    saveVideoProgress();
    videoTick();
  }, 1000);
}
function nextSource() {
  if (!playCtx || !playCtx.sources) return;
  const v = $('#video');
  if (v.currentTime > 30) playCtx.resume = v.currentTime;
  if (playCtx.at + 1 >= playCtx.sources.length) {
    $('#player-msg').textContent = 'Nenhuma fonte tocou aqui. '
      + 'Tenta outra na lista acima (fonte HEVC/MKV pode não '
      + 'tocar no PC).';
    return;
  }
  toast('Fonte falhou, tentando a próxima…');
  playSourceAt(playCtx.at + 1);
}
function saveVideoProgress() {
  if (!playCtx || !playCtx.it) return;
  const v = $('#video');
  if (!v.duration || v.currentTime < 5) return;
  saveContinue(playCtx.it, playCtx.season, playCtx.episode,
    v.currentTime, v.duration);
}
/* Pular abertura/resumo (v2.0.1), igual Android: correcao
   exata do episodio > timestamps IntroDB/TheIntroDB > janela
   aprendida da temporada (mediana, sincronizada em
   skip_segments_v2) > padrao curto. Antes era janela fixa
   8-93s e o aprendizado nem era gravado (pc_intro_ era chave
   so deste PC). Recap e abertura sao botoes separados. */
const SS = window.SkipSegments;
function skipEpisodeKey() {
  return playCtx && playCtx.it
    ? playCtx.it.id + ':' + playCtx.season + ':' + playCtx.episode : '';
}
async function fetchExternalSegs() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') return;
  const m = String(playCtx.it.id || '').match(/tt\d{5,}/);
  const season = Math.max(1, playCtx.season || 1);
  const episode = Math.max(1, playCtx.episode || 1);
  const key = (m ? m[0] : '') + '|' + season + '|' + episode;
  if (!m) { skipExternalLoaded = true; return; }
  if (key === skipExternalKey) return;
  skipExternalKey = key;
  skipExternal = []; skipExternalLoaded = false;
  skipExternalNoIntro = false;
  const cacheKey = 'skip_cache_' + m[0] + '_' + season + '_' + episode;
  const cached = P.getJson(cacheKey, null);
  if (cached && cached.at) {
    const age = Date.now() - cached.at;
    const positive = (cached.segs || []).length > 0;
    if (age < (positive ? 30 : 2) * 24 * 3600 * 1000) {
      skipExternal = SS.sorted((cached.segs || []).map(x =>
        SS.seg(x[0], x[1], x[2], 3, 0)).filter(Boolean));
      skipExternalNoIntro = !!cached.noIntro;
      skipExternalLoaded = true;
      return;
    }
  }
  const v = $('#video');
  const durMs = v && v.duration ? Math.floor(v.duration * 1000) : 0;
  const [a, b] = await Promise.all([
    getJson('https://api.introdb.app/segments?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode, 10000),
    getJson('https://api.theintrodb.org/v4/media?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode
      + (durMs ? '&duration_ms=' + durMs : ''), 10000),
  ]);
  if (key !== skipExternalKey) return;
  const merged = SS.mergeExternal(
    a ? SS.parseIntroDb(a, durMs) : [],
    b && !b.error ? SS.parseTheIntroDb(b, durMs) : [], durMs);
  skipExternal = merged;
  skipExternalNoIntro = !!(a && a.no_intro && a.no_recap
    && !merged.length);
  skipExternalLoaded = true;
  P.set(cacheKey, { at: Date.now(),
    segs: merged.map(x => [x.start, x.end, x.kind]),
    noIntro: skipExternalNoIntro });
}
function skipSegments() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return [];
  const v = $('#video');
  const durMs = v && v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return [];
  fetchExternalSegs();
  const learned = SS.learned(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, durMs);
  const out = [];
  const add = x => {
    if (x && !out.some(y => y.kind === x.kind)) out.push(x);
  };
  learned.filter(x => x.source === 4).forEach(add);
  skipExternal.forEach(add);
  learned.forEach(add);
  if (!out.length) {
    const old = P.getJson('pc_intro_' + playCtx.it.id, null);
    if (old && old.end > old.start)
      add(SS.seg(old.start * 1000, old.end * 1000, 0, 2, durMs));
  }
  if (!out.length && skipExternalLoaded && !skipExternalNoIntro)
    add({ start: 0, end: durMs ? Math.min(100000, durMs * 0.2) : 100000,
      kind: playCtx.episode > 1 ? 2 : 0, source: 0 });
  return SS.sorted(out);
}
function skipSegmentAt(posMs, upcoming) {
  let next = null;
  for (const seg of skipSegments()) {
    if (posMs >= seg.start - 2000 && posMs < seg.end - 3000)
      return seg;
    if (upcoming && posMs < seg.start && !next) next = seg;
  }
  return next;
}
function saveSkipLearn(kind, startMs, endMs, exact) {
  if (!playCtx || !playCtx.it) return;
  const store = SS.learn(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, kind,
    startMs, endMs, exact);
  P.set('skip_segments_v2', store);
}
function learnSkipFromSeek(targetSec) {
  if (skipSeeking || !playCtx || !playCtx.it
      || playCtx.it.type !== 'series') return;
  const v = $('#video');
  const from = v.currentTime * 1000, target = targetSec * 1000;
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return;
  if (lastSkipAt && Date.now() - lastSkipAt < 30000
      && Math.abs(target - lastSkipTarget) > 8000
      && target > 10000 && target < 25 * 60 * 1000) {
    if (target > lastSkipStart + 10000)
      saveSkipLearn(lastSkipKind >= 0 ? lastSkipKind : 0,
        lastSkipStart, target, true);
    lastSkipAt = 0;
    return;
  }
  if (target > from + 5000 && from < 15 * 60 * 1000
      && target < 25 * 60 * 1000) {
    const key = skipEpisodeKey();
    if (burstFrom < 0 || key !== burstKey
        || Date.now() - burstAt > 4000) burstFrom = from;
    burstKey = key; burstTarget = target; burstAt = Date.now();
    clearTimeout(burstTimer);
    burstTimer = setTimeout(finalizeBurst, 2500);
  } else if (target < from - 5000) {
    burstFrom = -1; clearTimeout(burstTimer);
  }
}
function finalizeBurst() {
  const from = burstFrom, target = burstTarget;
  burstFrom = -1;
  if (from < 0 || skipEpisodeKey() !== burstKey) return;
  const v = $('#video');
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (target - from < 20000 || target > 25 * 60 * 1000
      || (durMs && target > durMs * 0.45)) return;
  let kind = -1, start = -1;
  for (const seg of skipSegments()) {
    if (from <= seg.end - 5000 && target >= seg.end - 15000
        && from < seg.end) { kind = seg.kind; start = seg.start; break; }
  }
  if (kind < 0) {
    kind = playCtx.episode > 1 && from < 30000 && target <= 110000
      ? SS.COMBINED : SS.INTRO;
    start = from <= 20000 ? Math.max(0, from - 2000) : -1;
  }
  saveSkipLearn(kind, start, target, true);
}
function videoSeekTo(sec) {
  const v = $('#video');
  if (!v.duration) { v.currentTime = Math.max(0, sec); return; }
  const target = Math.max(0, Math.min(sec, v.duration - 5));
  learnSkipFromSeek(target);
  v.currentTime = target;
  pokePlayerUi();
}
function doSkipIntro() {
  const v = $('#video');
  const seg = skipSegmentAt(v.currentTime * 1000, true);
  if (!seg) { videoSeekTo(v.currentTime + 85); return; }
  skipSeeking = true;
  lastSkipAt = Date.now();
  lastSkipTarget = seg.end + 300;
  lastSkipKind = seg.kind; lastSkipStart = seg.start;
  skipShownFor = skipEpisodeKey() + '|' + seg.kind;
  $('#skip-intro').classList.add('hidden');
  v.currentTime = (seg.end + 300) / 1000;
  skipSeeking = false;
  pokePlayerUi();
}
function videoTick() {
  const v = $('#video');
  if (!playCtx || !v.duration) return;
  $('#v-cur').textContent = fmtT(v.currentTime);
  $('#v-dur').textContent = fmtT(v.duration);
  if (document.activeElement !== $('#v-seek'))
    $('#v-seek').value = Math.floor(v.currentTime / v.duration * 1000);
  const skip = $('#skip-intro');
  const seg = P.get('set_skip_intro', true)
    ? skipSegmentAt(v.currentTime * 1000, false) : null;
  const key = skipEpisodeKey();
  if (seg && skipShownFor !== key + '|' + seg.kind) {
    skip.textContent = SS.label(seg.kind);
    skip.classList.remove('hidden');
    skip.onclick = doSkipIntro;
  } else skip.classList.add('hidden');
  maybeNextEpisodeCard(v);
}
function nextEpisodeOf() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return null;
  const eps = detailEps.length && detailItem === playCtx.it
    ? detailEps : [];
  const i = eps.findIndex(e => e.season === playCtx.season
    && e.episode === playCtx.episode);
  if (i >= 0 && eps[i + 1]) return eps[i + 1];
  return { season: playCtx.season, episode: playCtx.episode + 1,
    name: '' };
}
function maybeNextEpisodeCard(v) {
  const card = $('#next-ep');
  if (!P.get('set_auto_episode', true) || !playCtx
      || !playCtx.it || playCtx.it.type !== 'series'
      || !v.duration) { card.classList.add('hidden'); return; }
  const left = v.duration - v.currentTime;
  const key = playCtx.it.id + ':' + playCtx.season + ':'
    + playCtx.episode;
  if (left > 30 || left <= 0 || nextEpCancelled === key
      || v.paused) {
    if (left > 30) card.classList.add('hidden');
    return;
  }
  const nx = nextEpisodeOf();
  if (!nx) { card.classList.add('hidden'); return; }
  if (card.dataset.key !== key) {
    card.dataset.key = key;
    card.innerHTML = '<div class="tag">A SEGUIR</div>'
      + '<h3>T' + nx.season + ' E' + nx.episode
      + (nx.name ? ' · ' + esc(nx.name) : '') + '</h3>'
      + '<div class="bar"><i></i></div>'
      + '<div class="row-btns"><button class="btn green" '
      + 'id="nx-now">Assistir agora</button>'
      + '<button class="btn" id="nx-cancel">Cancelar</button></div>';
    $('#nx-now').onclick = () => playNextEpisode();
    $('#nx-cancel').onclick = () => {
      nextEpCancelled = key;
      card.classList.add('hidden');
    };
    prefetchNextSources(nx);
  }
  card.classList.remove('hidden');
  const bar = card.querySelector('.bar i');
  if (bar) bar.style.width = Math.max(0, Math.min(100,
    left / 30 * 100)) + '%';
}
let prefetchedNext = null;
async function prefetchNextSources(nx) {
  if (!playCtx) return;
  const it = playCtx.it;
  const sources = await fetchSources(it, nx.season, nx.episode,
    playCtx.mode || 'dubbed');
  prefetchedNext = { key: it.id + ':' + nx.season + ':' + nx.episode,
    sources };
}
function playNextEpisode() {
  const nx = nextEpisodeOf();
  if (!nx || !playCtx) return;
  saveVideoProgress();
  const it = playCtx.it, mode = playCtx.mode || 'dubbed';
  const key = it.id + ':' + nx.season + ':' + nx.episode;
  const pre = prefetchedNext && prefetchedNext.key === key
    ? prefetchedNext.sources : null;
  prefetchedNext = null;
  playTitle(it, nx.season, nx.episode, mode, pre);
}
async function playTitle(it, season, episode, mode, preSources) {
  mode = mode || 'dubbed';
  const title = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  playCtx = { it, season, episode, title, sources: [], at: 0,
    mode, resume: savedProgress(it, season, episode) };
  recordVideoTaste(it, 1);
  nextEpCancelled = '';
  skipShownFor = '';
  skipExternalKey = ''; skipExternal = [];
  skipExternalLoaded = false; lastSkipAt = 0; burstFrom = -1;
  fetchExternalSegs();
  openPlayerUi(title);
  $('#player-src').innerHTML = '';
  $('#player-msg').textContent = 'Buscando fontes '
    + (mode === 'subbed' ? 'legendadas' : 'dubladas') + '…';
  stopVideo();
  pauseMusic();
  const sources = preSources && preSources.length ? preSources
    : await fetchSources(it, season, episode, mode);
  if (!playCtx || playCtx.it !== it
      || playCtx.season !== season || playCtx.episode !== episode)
    return;
  playCtx.sources = sources;
  if (!sources.length) {
    $('#player-msg').textContent = 'Nenhuma fonte encontrada '
      + 'agora. Tenta de novo em instantes.';
    return;
  }
  $('#player-src').innerHTML = sources.map((s, i) =>
    '<option value="' + i + '">' + esc(s.origin)
    + (s.dubbed ? ' · dublado' : '') + ' · '
    + esc(s.label.slice(0, 90)) + '</option>').join('');
  if (mode === 'custom') {
    $('#player-msg').textContent = 'Escolha a fonte na lista acima.';
    $('#player-src').focus();
    playSourceAt(0);
  } else playSourceAt(0);
}
function closePlayer() {
  saveVideoProgress();
  stopVideo();
  playCtx = null;
  $('#player').classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen();
  if (view === 'library' || view === 'cine')
    setView(view);
}

/* ---------- TV ao vivo (desktop) ----------
   Mesmas fontes do Android: Brasil, Portugues e Portugal
   (iptv-org), Samsung TV Plus Brasil, LG Channels Brasil (so
   os BR da lista mundial) e Pluto TV Brasil. Todos os canais
   aparecem: nada de corte em 300. Menu pensado pra desktop:
   categorias a esquerda com contagem, busca e ordenacao no
   topo, grade de canais a direita. */
const TV_LISTS = [
  { label: 'Brasil', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/br.m3u' },
  { label: 'Português', group: '',
    url: 'https://iptv-org.github.io/iptv/languages/por.m3u' },
  { label: 'Portugal', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/pt.m3u' },
  { label: 'Samsung TV Plus Brasil',
    group: 'Samsung TV Plus Brasil',
    url: 'https://apsattv.com/ssungbra.m3u' },
  { label: 'LG Channels Brasil', group: 'LG Channels Brasil',
    url: 'https://apsattv.com/lg.m3u', filterBr: true },
];
const TV_CAT_PT = { General: 'Geral', Undefined: 'Geral',
  Movies: 'Filmes', Entertainment: 'Variedades', News: 'Notícias',
  Series: 'Séries', Kids: 'Infantil', Religious: 'Religioso',
  Sports: 'Esportes', Education: 'Educação',
  Documentary: 'Documentários', Music: 'Música',
  Animation: 'Animação', Legislative: 'Legislativo',
  Outdoor: 'Natureza', Lifestyle: 'Estilo de vida',
  Comedy: 'Comédia', Business: 'Negócios', Cooking: 'Culinária',
  Culture: 'Cultura', Family: 'Família', Travel: 'Viagem',
  Weather: 'Tempo', Shop: 'Compras', Science: 'Ciência' };
const tvCatPt = g => TV_CAT_PT[g] || g || 'Geral';
function parseM3u(text, def) {
  const out = [];
  let name = '', logo = '', group = '';
  String(text || '').split('\n').forEach(raw => {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      name = line.slice(line.lastIndexOf(',') + 1).trim();
      logo = (line.match(/tvg-logo="([^"]*)"/) || [])[1] || '';
      group = (line.match(/group-title="([^"]*)"/) || [])[1] || '';
    } else if (/^https?:/.test(line) && name) {
      const isBr = name.includes('(BR)');
      if (!def.filterBr || isBr) {
        let clean = name.replace(/\s*\(\d+p\)/g, '')
          .replace(/\s*\[[^\]]*\]/g, '')
          .replace(/\s*\(BR\)\s*$/, '').trim();
        if (def.group.startsWith('Samsung'))
          clean = clean.replace(/^\d{3,5}\s+/, '');
        if (clean === 'TV Globo Brasilia') clean = 'Globo';
        out.push({ name: clean, logo,
          group: def.group || tvCatPt(group.split(';')[0].trim()),
          url: line.replace(
            'cdn.live.br1.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/chunklist.m3u8',
            'cdn.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/playlist.m3u8'),
          source: def.label });
      }
      name = ''; logo = ''; group = '';
    }
  });
  return out;
}
let plutoSess = null;
async function plutoSessionPc() {
  if (plutoSess && Date.now() < plutoSess.expiry - 300000)
    return plutoSess;
  const cid = P.get('pluto_client_id', '')
    || (crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()) + Math.random());
  P.set('pluto_client_id', cid);
  const q = new URLSearchParams({ appName: 'web',
    appVersion: '9.0.0', deviceVersion: 'unknown',
    deviceModel: 'web', deviceMake: 'chrome', deviceType: 'web',
    clientID: cid, clientModelNumber: '1.0.0',
    serverSideAds: 'false', constraints: '',
    drmCapabilities: 'widevine:L3', blockingMode: '',
    advertisingId: '',
    sessionID: crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()), userId: '' });
  const boot = await getJson('https://boot.pluto.tv/v4/start?' + q,
    20000);
  if (!boot || !boot.sessionToken) throw new Error('pluto');
  const srv = boot.servers || {};
  plutoSess = { token: boot.sessionToken,
    stitcher: srv.stitcher || '',
    params: boot.stitcherParams || '',
    channels: srv.channels
      || 'https://service-channels.clusters.pluto.tv',
    expiry: Date.now()
      + Math.min(28800, boot.refreshInSec || 28800) * 1000 };
  return plutoSess;
}
async function plutoChannelsPc() {
  const sess = await plutoSessionPc();
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(sess.channels + '/v2/guide/channels',
      { signal: c.signal,
        headers: { Authorization: 'Bearer ' + sess.token } });
    if (!r.ok) return [];
    const d = await r.json();
    return (d.data || []).filter(o => o.id && o.name).map(o => {
      let logo = '';
      (o.images || []).forEach(im => {
        if (im.url && !im.url.endsWith('.svg')
            && (im.type === 'colorLogoPNG' || im.type === 'logo'))
          logo = im.url;
      });
      return { name: o.name, logo, group: 'Pluto TV Brasil',
        url: 'pluto-tv:' + o.id, source: 'Pluto TV Brasil' };
    });
  } catch (e) { return []; } finally { clearTimeout(to); }
}
async function plutoChannelUrl(id) {
  const sess = await plutoSessionPc();
  return sess.stitcher + '/v2/stitch/hls/channel/'
    + encodeURIComponent(id) + '/master.m3u8?'
    + (sess.params ? sess.params + '&' : '')
    + 'jwt=' + encodeURIComponent(sess.token)
    + '&masterJWTPassthrough=true&includeExtendedEvents=true';
}
const TV_TOP = ['Globo', 'GloboNews', 'SBT', 'Record', 'Band',
  'TV Cultura', 'Cultura', 'TV Brasil', 'CNN', 'Jovem Pan',
  'RedeTV', 'Gazeta', 'Futura', 'Senado', 'Câmara'];
const tvRank = c => {
  const n = norm(c.name);
  for (let i = 0; i < TV_TOP.length; i++)
    if (n.includes(norm(TV_TOP[i]))) return i;
  return 100;
};
let tvChannels = null, tvCat = 'Todos', tvSort = 'destaque';
async function loadTvChannels() {
  if (tvChannels) return tvChannels;
  const lists = await Promise.all(TV_LISTS.map(async def =>
    parseM3u(await getText(def.url, 25000), def))
    .concat([plutoChannelsPc().catch(() => [])]));
  const seen = new Set();
  tvChannels = lists.flat().filter(c => {
    if (!c.name || seen.has(c.url)) return false;
    seen.add(c.url); return true;
  });
  return tvChannels;
}
async function renderTv(el) {
  el.innerHTML = '<div class="view-head"><h2 class="sec">TV ao vivo</h2>'
    + searchBtn('tv', 'Buscar canal') + '</div>'
    + '<div class="loading">Carregando canais…</div>';
  const all = await loadTvChannels();
  if (view !== 'tv') return;
  const draw = q => {
    const favs = P.getJson('tv_favorites', []);
    const cats = new Map();
    all.forEach(c => cats.set(c.group,
      (cats.get(c.group) || 0) + 1));
    const catNames = [...cats.keys()].sort((a, b) =>
      cats.get(b) - cats.get(a) || a.localeCompare(b, 'pt-BR'));
    let items = all.filter(c =>
      (tvCat === 'Todos' || (tvCat === 'Favoritos'
        ? favs.includes(c.name) : c.group === tvCat))
      && (!q || norm(c.name + ' ' + c.group + ' ' + c.source)
        .includes(norm(q))));
    items = items.slice().sort((a, b) => tvSort === 'az'
      ? a.name.localeCompare(b.name, 'pt-BR')
      : (favs.includes(b.name) ? 1 : 0)
        - (favs.includes(a.name) ? 1 : 0)
        || tvRank(a) - tvRank(b)
        || a.name.localeCompare(b.name, 'pt-BR'));
    const sideBtn = (name, count) =>
      '<button class="tv-cat' + (tvCat === name ? ' on' : '')
      + '" data-cat="' + esc(name) + '"><span>' + esc(name)
      + '</span><b>' + count + '</b></button>';
    el.innerHTML = '<div class="tv-head"><h2 class="sec">TV ao vivo'
      + '</h2><span class="muted">' + all.length
      + ' canais</span>' + searchBtn('tv', 'Buscar canal')
      + '<input id="tv-q" type="search" placeholder="Buscar canal…"'
      + ' value="' + esc(q || '') + '">'
      + '<select id="tv-sort"><option value="destaque"'
      + (tvSort === 'destaque' ? ' selected' : '')
      + '>Em destaque</option><option value="az"'
      + (tvSort === 'az' ? ' selected' : '')
      + '>A–Z</option></select></div>'
      + '<div class="tv-layout"><aside class="tv-side">'
      + sideBtn('Todos', all.length)
      + (favs.length ? sideBtn('Favoritos',
          all.filter(c => favs.includes(c.name)).length) : '')
      + catNames.map(n => sideBtn(n, cats.get(n))).join('')
      + '</aside><div class="tv-main">'
      + '<div class="muted tv-count">' + items.length
      + (items.length === 1 ? ' canal' : ' canais')
      + (tvCat !== 'Todos' ? ' em ' + esc(tvCat) : '') + '</div>'
      + '<div class="chan-grid">' + items.map((c, i) =>
        '<div class="chan" data-i="' + i + '">'
        + (c.logo ? '<img loading="lazy" decoding="async" src="'
          + esc(c.logo) + '" alt="" onerror="this.remove()">'
          : '<div class="chan-noimg">'
            + esc(c.name.slice(0, 1).toUpperCase()) + '</div>')
        + '<div class="chan-meta"><div class="ct">' + esc(c.name)
        + '</div><div class="cs">' + esc(c.group) + ' · '
        + esc(c.source) + '</div></div>'
        + '<button class="round-btn'
        + (favs.includes(c.name) ? ' on' : '')
        + '" data-fav="1" title="Favoritar">'
        + icon(favs.includes(c.name) ? 'heartFill' : 'heart')
        + '</button></div>').join('') + '</div>'
      + (items.length ? '' : '<p class="muted">Nenhum canal '
        + 'com esse nome.</p>')
      + '</div></div>';
    const input = el.querySelector('#tv-q');
    input.oninput = () => {
      const v = input.value, pos = input.selectionStart;
      draw(v);
      const n = el.querySelector('#tv-q');
      n.focus(); n.setSelectionRange(pos, pos);
    };
    el.querySelector('#tv-sort').onchange = e => {
      tvSort = e.target.value; draw(q);
    };
    el.querySelectorAll('.tv-cat').forEach(b =>
      b.onclick = () => { tvCat = b.dataset.cat; draw(q); });
    el.querySelectorAll('.chan').forEach(ch => {
      const c = items[Number(ch.dataset.i)];
      ch.onclick = async e => {
        if (e.target.closest('[data-fav]')) {
          let f = P.getJson('tv_favorites', []);
          f = f.includes(c.name) ? f.filter(x => x !== c.name)
            : f.concat(c.name);
          P.set('tv_favorites', f);
          draw(q);
          return;
        }
        let url = c.url;
        if (url.startsWith('pluto-tv:')) {
          try { url = await plutoChannelUrl(url.slice(9)); }
          catch (err) {
            toast('Pluto TV não respondeu agora. Tente de novo.');
            return;
          }
        }
        playCtx = { it: null, title: c.name, sources: [{
          url, origin: c.source, label: c.name }],
          at: 0, resume: 0, season: 0, episode: 0 };
        $('#player-src').innerHTML = '';
        openPlayerUi(c.name);
        pauseMusic();
        playSourceAt(0);
      };
    });
  };
  draw('');
  window.__tvDraw = draw;
}

/* ---------- musica ---------- */
const INV = 'https://yt.chocolatemoo53.com';
let queue = [], queueAt = -1, queueMode = 'radio';
let shuffleOn = false, repeatMode = 0;
let clipMode = false, onlyClips = false, clipUrl = '';
let sleepAtMs = 0, sleepEndOfTrack = false, sleepTimerUi = 0;
let crossfading = false, fadeNextAt = -1;
let musicWantPlay = false; // intencao, igual Android
const audios = () => [$('#audio-a'), $('#audio-b')];
let activeAudio = 0;
const audio = () => audios()[activeAudio];
const otherAudio = () => audios()[1 - activeAudio];
const currentSong = () => queue[queueAt] || null;
const songImage = s => s.image || s.cover
  || 'https://i.ytimg.com/vi/' + s.id + '/hqdefault.jpg';
function songRow(s, i) {
  const playing = currentSong() && currentSong().id === s.id;
  return '<div class="song' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '"><img loading="lazy" decoding="async" src="'
    + esc(songImage(s)) + '" alt=""><div><div class="st">'
    + esc(s.title) + '</div><div class="sa">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div></div>'
    + '<div class="acts">'
    + '<button data-act="like" class="' + (isLiked(s) ? 'on' : '')
    + '" title="Curtir">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '</button>'
    + '<button data-act="menu" title="Mais opções">'
    + icon('queue') + '</button></div>'
    + '<div class="dur">' + fmtT(s.duration || s.dur) + '</div></div>';
}
function bindSongs(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.song:not([data-bound])').forEach(row => {
    row.dataset.bound = '1';
    const s = songs[Number(row.dataset.i)];
    if (!s) return;
    row.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'like') {
        toggleLike(s);
        act.classList.toggle('on', isLiked(s));
        act.innerHTML = icon(isLiked(s) ? 'heartFill' : 'heart');
        return;
      }
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      playQueue(songs, Number(row.dataset.i), 'radio');
    };
  });
}
async function musicSearch(q) {
  try {
    const songs = await window.lilhub.ytmSearch(q, 30);
    if (songs && songs.length) return songs;
  } catch (e) {}
  const arr = await getJson(INV + '/api/v1/search?q='
    + encodeURIComponent(q) + '&type=video&region=BR'
    + '&sort_by=relevance', 15000);
  return (Array.isArray(arr) ? arr : [])
    .filter(v => v.videoId && v.lengthSeconds > 30
      && v.lengthSeconds < 900)
    .map(v => ({ id: v.videoId, title: v.title || '',
      artist: (v.author || '').replace(/ - Topic$/, ''),
      album: '', albumId: '', artistId: v.authorId || '',
      image: 'https://i.ytimg.com/vi/' + v.videoId
        + '/hqdefault.jpg', enc: '', duration: v.lengthSeconds || 0,
      source: 'yt' }));
}
let musicFeedSongs = [], musicFeedSeen = new Set(),
  musicFeedLoading = false, musicSeedAt = 0;
function musicSeeds() {
  const taste = activeTaste();
  const topArtists = R.topKeys(taste.artists, 5).map(norm);
  const pool = likedSongs().concat(historySongs(),
    Object.values(playlists()).flat());
  const seen = new Set(), seeds = [];
  pool.forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    seeds.push(s);
  });
  seeds.sort((a, b) =>
    (topArtists.includes(norm(R.cleanArtist(b.artist))) ? 1 : 0)
    - (topArtists.includes(norm(R.cleanArtist(a.artist))) ? 1 : 0));
  return seeds;
}
async function radioOf(seed) {
  try {
    const r = await window.lilhub.ytmRadio(seed.id, seed.artist);
    if (r && r.length) return r;
  } catch (e) {}
  return musicSearch((seed.artist || '') + ' '
    + (seed.title || ''));
}
async function musicForYou(limit, seenExtra) {
  const seeds = musicSeeds();
  const taste = activeTaste();
  const knownIds = new Set(likedSongs().map(s => s.id));
  const recentIds = new Set(historySongs().slice(0, 15)
    .map(s => s.id));
  let pool = [];
  if (seeds.length) {
    const picks = [seeds[0], seeds[3], seeds[7]]
      .filter(Boolean);
    pool = (await Promise.all(picks.map(radioOf))).flat();
  }
  if (pool.length < 8) {
    const terms = R.topKeys(taste.terms, 2);
    const artists = R.topKeys(taste.artists, 2);
    const q = artists[0] || terms[0] || 'hits brasil';
    pool = pool.concat(await musicSearch(q + ' oficial'));
  }
  const seen = new Set(seenExtra || []);
  recentIds.forEach(id => seen.add(id));
  // Conhecida em minoria: curtida antiga pode voltar, recente nao.
  const ranked = R.rankSongs(pool, taste,
    { seen, limit: limit || 20, knownIds });
  return ranked;
}
/* ---------- musica estilo Spotify (opcao 1) ---------- */
let musicTab = 'tudo', musicData = null, musicViewSeq = 0;
const MUSIC_TABS = [['tudo', 'Tudo'], ['musica', 'Música'],
  ['playlists', 'Playlists'], ['artistas', 'Artistas']];
const MUSIC_GENRES = [
  ['Hits Brasil', 'O que tá tocando agora', '#14532d'],
  ['Trap brasileiro', 'Só as pesadas', '#1e3a5f'],
  ['Funk', 'Pra agitar', '#7a1f3d'],
  ['Sertanejo', 'Modão e universitário', '#8a5a12'],
  ['Pagode', 'Roda de samba e pagode', '#7c2d12'],
  ['Rock clássico', 'Pra variar', '#4c1d95']];
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
const GRADS = ['#14532d', '#7a1f3d', '#1e3a5f', '#4c1d95',
  '#8a5a12', '#7c2d12', '#0e5c36', '#123a6d'];
function gradFor(name) {
  let n = 0;
  String(name || '').split('').forEach(c => { n += c.charCodeAt(0); });
  return GRADS[n % GRADS.length];
}
function coverHtml(songs, name, cls) {
  const imgs = [];
  (songs || []).forEach(s => {
    const u = songImage(s);
    if (u && !imgs.includes(u)) imgs.push(u);
  });
  if (imgs.length >= 4 && !(cls || '').includes('tile'))
    return '<div class="mcov collage ' + (cls || '') + '">'
      + imgs.slice(0, 4).map(u => '<img loading="lazy" '
        + 'decoding="async" src="' + esc(u) + '" alt="">').join('')
      + '</div>';
  if (imgs.length)
    return '<div class="mcov ' + (cls || '') + '"><img loading="lazy" '
      + 'decoding="async" src="' + esc(imgs[0]) + '" alt=""></div>';
  return '<div class="mcov grad ' + (cls || '')
    + '" style="background:linear-gradient(140deg,'
    + gradFor(name) + ',#0b0b10)"><span class="mcov-ico">'
    + esc(String(name || '?').split(' ').filter(Boolean)
      .slice(0, 2).map(w => w[0]).join('').toUpperCase())
    + '</span></div>';
}
function playBtnHtml() {
  return '<button class="mplay" data-act="play" title="Tocar" '
    + 'aria-label="Tocar">' + icon('play') + '</button>';
}
function songCard(s, i) {
  const cur = currentSong();
  const playing = cur && cur.id === s.id;
  return '<article class="mcard' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '">'
    + '<div class="mcov-wrap">' + coverHtml([s], s.title)
    + '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>'
    + playBtnHtml()
    + '<button class="mmenu" data-act="menu" title="Mais opções" '
    + 'aria-label="Mais opções">' + icon('queue') + '</button></div>'
    + '<div class="mt" title="' + esc(s.title) + '">' + esc(s.title)
    + '</div><div class="ma" title="' + esc(s.artist) + '">'
    + esc(s.artist) + '</div></article>';
}
function bindSongCards(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.mcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const s = songs[Number(card.dataset.i)];
    if (!s) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      const cur = currentSong();
      if (cur && cur.id === s.id) { toggleMusicPlay(); return; }
      playQueue(songs, Number(card.dataset.i), 'radio');
    };
  });
  updateMusicUi();
}
function collectionCard(c, i) {
  return '<article class="mcard pcard" data-ci="' + i
    + '" data-key="' + esc(c.key || '') + '">'
    + '<div class="mcov-wrap">' + coverHtml(c.songs, c.title)
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(c.title) + '">' + esc(c.title)
    + '</div><div class="ma">' + esc(c.desc || '') + '</div></article>';
}
function artistCard(a, i) {
  return '<article class="mcard acard2" data-ai="' + i + '">'
    + '<div class="mcov-wrap round">'
    + (a.image
      ? '<div class="mcov round"><img loading="lazy" decoding="async" '
        + 'src="' + esc(a.image) + '" alt=""></div>'
      : '<div class="mcov grad round" style="background:'
        + 'linear-gradient(140deg,' + gradFor(a.name)
        + ',#0b0b10)"><span class="mcov-ico">' + icon('mic')
        + '</span></div>')
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(a.name) + '">' + esc(a.name)
    + '</div><div class="ma">Artista</div></article>';
}
function musicSection(title, inner, moreIdx) {
  if (!inner) return '';
  return '<section class="msec"><div class="msec-head"><h2 class="sec">'
    + esc(title) + '</h2>'
    + (moreIdx != null
      ? '<button class="mmore" data-more="' + moreIdx
        + '">Mostrar tudo</button>' : '')
    + '</div>' + inner + '</section>';
}
const songRowCards = (songs, id) =>
  '<div class="mrow" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';
const songGridCards = (songs, id) =>
  '<div class="mgrid" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';

function musicArtists(data) {
  const map = new Map();
  const add = (s, w) => {
    if (!s || !s.artist) return;
    const name = R.cleanArtist(s.artist);
    const k = norm(name);
    if (!k || k.length < 2) return;
    const cur = map.get(k) || { name, image: songImage(s), n: 0 };
    cur.n += w;
    if (!cur.image) cur.image = songImage(s);
    map.set(k, cur);
  };
  data.liked.forEach(s => add(s, 3));
  data.recent.forEach(s => add(s, 2));
  Object.values(data.pls).flat().forEach(s => add(s, 2));
  data.forYou.forEach(s => add(s, 1));
  data.because.forEach(s => add(s, 1));
  R.topKeys(activeTaste().artists, 8).forEach(name => {
    const k = norm(name);
    if (!map.has(k)) map.set(k, { name, image: '', n: 2 });
  });
  return [...map.values()].sort((a, b) => b.n - a.n).slice(0, 24);
}
function musicCollections(data) {
  const cols = [];
  if (data.forYou.length) cols.push({ key: 'foryou',
    title: 'Feito pra você', songs: data.forYou,
    desc: 'Do seu gosto, pra agora' });
  if (data.because.length) cols.push({ key: 'because',
    title: 'Porque você ouve ' + data.topArtist,
    songs: data.because, desc: 'Na mesma vibe' });
  cols.push({ key: 'discover', title: 'Descobertas',
    songs: musicFeedSongs.slice(),
    desc: 'Rádio do seu gosto', fetch: 'discover' });
  if (data.liked.length) cols.push({ key: 'liked', title: 'Curtidas',
    songs: data.liked, desc: data.liked.length + ' músicas · Suas favoritas' });
  if (data.recent.length) cols.push({ key: 'recent',
    title: 'Tocadas recentemente', songs: data.recent,
    desc: data.recent.length + ' músicas' });
  Object.keys(data.pls).forEach(name => cols.push({
    key: 'pl:' + name, title: name, songs: data.pls[name] || [],
    desc: (data.pls[name] || []).length + ' músicas · Sua playlist',
    mine: true }));
  MUSIC_GENRES.forEach(g => cols.push({ key: 'genre:' + g[0],
    title: g[0], songs: [], desc: g[1] + ' · Coleção',
    fetch: g[0] }));
  return cols;
}
async function collectionSongs(c) {
  if (c.songs && c.songs.length) return c.songs;
  if (c.fetch === 'discover') {
    const songs = await musicForYou(24, new Set());
    c.songs = songs;
    return songs;
  }
  if (c.fetch) {
    const songs = R.rankSongs(await musicSearch(c.fetch),
      activeTaste(), { limit: 30 });
    c.songs = songs;
    return songs;
  }
  return [];
}
async function openCollection(c, play) {
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando “'
    + esc(c.title) + '”…</div>';
  let songs = [];
  try { songs = await collectionSongs(c); } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (play && songs.length) playQueue(songs, 0, 'radio');
  const out2 = $('#music-out');
  out2.innerHTML = '<button class="mback" id="m-back">'
    + icon('back') + ' Voltar</button>'
    + '<div class="mcoll-head">' + coverHtml(songs, c.title, 'big')
    + '<div class="mcoll-info"><div class="mcoll-kind">'
    + (c.mine ? 'Sua playlist' : 'Playlist') + '</div>'
    + '<h1>' + esc(c.title) + '</h1><p class="muted">'
    + esc(c.desc || '') + (songs.length
      ? ' · ' + songs.length + ' músicas' : '') + '</p>'
    + (songs.length
      ? '<button class="btn green mcoll-play" id="m-coll-play">'
        + icon('play') + ' Tocar</button>' : '')
    + '</div></div>'
    + (songs.length ? songGridCards(songs, 'm-coll-grid')
      : '<div class="mempty"><b>Nada por aqui ainda</b>'
        + '<p>Adicione músicas pelo menu de cada música e elas '
        + 'aparecem nesta playlist.</p></div>');
  $('#m-back').onclick = () => drawMusicTab();
  const pb = $('#m-coll-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'radio');
  bindSongCards($('#m-coll-grid'), songs);
  $('#view').scrollTop = 0;
}
function bindCollectionCards(root, cols) {
  if (!root) return;
  root.querySelectorAll('.pcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const c = cols[Number(card.dataset.ci)];
    if (!c) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      openCollection(c, !!(act && act.dataset.act === 'play')
        || !!(c.songs && c.songs.length) || !!c.fetch);
    };
  });
}
function bindArtistCards(root, artists) {
  if (!root) return;
  root.querySelectorAll('.acard2:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const a = artists[Number(card.dataset.ai)];
    if (!a) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      musicInto(a.name, !!(act && act.dataset.act === 'play'));
    };
  });
}
function dedupeSongs(songs, seen) {
  const out = [];
  (songs || []).forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(s);
  });
  return out;
}
function drawMusicTab() {
  const out = $('#music-out');
  if (!out || !musicData) return;
  const sug = $('#music-suggest');
  if (sug) { sug.classList.add('hidden'); sug.innerHTML = ''; }
  musicViewSeq++;
  document.querySelectorAll('.mtab').forEach(b =>
    b.classList.toggle('on', b.dataset.tab === musicTab));
  const d = musicData;
  const cols = musicCollections(d);
  const artists = musicArtists(d);
  const seen = new Set();
  const recent = dedupeSongs(d.recent.slice(0, 12), seen);
  const forYou = dedupeSongs(d.forYou, seen).slice(0, 12);
  const because = dedupeSongs(d.because, seen).slice(0, 12);
  const liked = dedupeSongs(d.liked.slice(0, 12), seen);
  let html = '';
  const binds = [];
  const feedHtml = musicSection('Descobertas pra você',
    '<div class="mgrid" id="music-feed">'
    + musicFeedSongs.map((s, i) => songCard(s, i)).join('')
    + '</div><div id="music-more" class="loading">Continue rolando '
    + 'pra descobrir mais</div>');
  const quick = cols.filter(c => c.songs && c.songs.length)
    .slice(0, 8);
  if (musicTab === 'tudo' || musicTab === 'musica') {
    if (musicTab === 'tudo' && quick.length) {
      html += '<div class="mquick">' + quick.map((c, i) =>
        '<button class="mquick-tile" data-qi="' + i + '">'
        + coverHtml(c.songs, c.title, 'tile')
        + '<span>' + esc(c.title) + '</span>'
        + '<span class="mquick-play">' + icon('play')
        + '</span></button>').join('') + '</div>';
      binds.push(() => {
        out.querySelectorAll('.mquick-tile').forEach(t => {
          t.onclick = () => {
            const c = quick[Number(t.dataset.qi)];
            if (c && c.songs.length) playQueue(c.songs, 0, 'radio');
          };
        });
      });
    }
    if (musicTab === 'tudo') {
      const feat = cols.slice(0, 12);
      html += musicSection('Feito pra você',
        '<div class="mrow" id="m-feat">'
        + feat.map((c, i) => collectionCard(c, i)).join('') + '</div>');
      binds.push(() => bindCollectionCards($('#m-feat'), feat));
    }
    if (recent.length) {
      html += musicSection('Tocadas recentemente',
        songRowCards(recent, 'm-recent'));
      binds.push(() => bindSongCards($('#m-recent'), recent));
    }
    if (forYou.length) {
      html += musicSection('Pra você agora',
        songRowCards(forYou, 'm-foryou'));
      binds.push(() => bindSongCards($('#m-foryou'), forYou));
    }
    if (because.length) {
      html += musicSection('Porque você ouve ' + d.topArtist,
        songRowCards(because, 'm-because'));
      binds.push(() => bindSongCards($('#m-because'), because));
    }
    if (musicTab === 'tudo' && artists.length) {
      const top = artists.slice(0, 12);
      html += musicSection('Artistas que você ouve',
        '<div class="mrow" id="m-artists">'
        + top.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), top));
    }
    if (liked.length && musicTab === 'musica') {
      html += musicSection('Curtidas',
        songRowCards(liked, 'm-liked'));
      binds.push(() => bindSongCards($('#m-liked'), liked));
    }
    if (!recent.length && !forYou.length && !because.length
        && !liked.length && musicTab === 'musica')
      html += '<div class="mempty"><b>Nenhuma música ainda</b>'
        + '<p>Busque uma música ou artista no topo, ou explore '
        + 'as descobertas aqui embaixo.</p></div>';
    html += feedHtml;
  } else if (musicTab === 'playlists') {
    const mine = cols.filter(c => c.mine);
    html += '<div class="msec-head"><h2 class="sec">Suas playlists</h2>'
      + '<button class="btn green" id="m-new-pl">+ Nova playlist</button>'
      + '</div>';
    if (!mine.length)
      html += '<div class="mempty"><b>Você ainda não criou playlists</b>'
        + '<p>Crie uma e adicione músicas pelo menu de cada música. '
        + 'Enquanto isso, as coleções abaixo já estão prontas.</p></div>';
    html += musicSection('Playlists e coleções',
      '<div class="mgrid" id="m-cols">'
      + cols.map((c, i) => collectionCard(c, i)).join('') + '</div>');
    binds.push(() => {
      bindCollectionCards($('#m-cols'), cols);
      const nb = $('#m-new-pl');
      if (nb) nb.onclick = () => promptModal('Nova playlist',
        'Nome da playlist', name => {
          const all = playlists();
          if (all[name]) {
            toast('Já existe uma playlist com esse nome.');
            return;
          }
          all[name] = [];
          P.set('playlists', all);
          renderMusic($('#view'));
        });
    });
  } else if (musicTab === 'artistas') {
    if (!artists.length) {
      html += '<div class="mempty"><b>Nenhum artista ainda</b>'
        + '<p>Ouça e curta algumas músicas que os artistas que '
        + 'você ouve aparecem aqui.</p></div>';
    } else {
      html += musicSection('Artistas que você ouve',
        '<div class="mgrid" id="m-artists">'
        + artists.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), artists));
    }
  }
  out.innerHTML = html;
  binds.forEach(f => f());
  bindSongCards($('#music-feed'), musicFeedSongs);
  hydrateGenreCovers(cols);
  armMusicFeed();
}
const musicGenreCache = {};
async function hydrateGenreCovers(cols) {
  const targets = (cols || []).filter(c =>
    c.fetch && c.fetch !== 'discover'
    && !(c.songs && c.songs.length));
  await Promise.all(targets.map(async c => {
    try {
      if (!musicGenreCache[c.fetch])
        musicGenreCache[c.fetch] = R.rankSongs(
          await musicSearch(c.fetch), activeTaste(), { limit: 12 });
      c.songs = musicGenreCache[c.fetch];
    } catch (e) { return; }
    if (view !== 'music' || !c.songs.length) return;
    document.querySelectorAll(
      '.pcard[data-key="' + CSS.escape(c.key) + '"] .mcov-wrap')
      .forEach(wrap => {
        const play = wrap.querySelector('.mplay');
        wrap.innerHTML = coverHtml(c.songs, c.title)
          + (play ? playBtnHtml() : '');
      });
  }));
}
let musicFeedCheck = null;
function armMusicFeed() {
  const el = $('#view');
  if (!el) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (view !== 'music' || musicFeedLoading) return;
    const sentinel = $('#music-more');
    if (!sentinel) return;
    const wait = 700 - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 700) {
      lastLoad = Date.now();
      loadMoreMusic(feedToken);
    }
  };
  musicFeedCheck = check;
  el.onscroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  check();
}
async function renderMusic(el) {
  const token = ++feedToken;
  musicFeedSongs = []; musicFeedSeen = new Set();
  musicSeedAt = 0;
  musicData = null;
  el.innerHTML =
    '<div class="msearch-wrap"><div class="msearch">'
    + icon('search')
    + '<input id="music-q" type="text" autocomplete="off" '
    + 'placeholder="Buscar música ou artista…">'
    + '<kbd>Ctrl K</kbd></div>'
    + '<div id="music-suggest" class="hidden"></div></div>'
    + '<h1 class="mgreet">' + greeting() + '</h1>'
    + '<div class="chips mtabs">'
    + MUSIC_TABS.map(t => '<button class="chip mtab'
      + (t[0] === musicTab ? ' on' : '') + '" data-tab="' + t[0]
      + '">' + t[1] + '</button>').join('')
    + '</div><div id="music-out">'
    + '<div class="mgrid mskel">'
    + '<div class="mskel-card"></div>'.repeat(12)
    + '</div><div class="loading">Carregando suas músicas…</div></div>';
  bindMusicSearch();
  el.querySelectorAll('.mtab').forEach(b => {
    b.onclick = () => { musicTab = b.dataset.tab; drawMusicTab(); };
  });
  const liked = likedSongs();
  const recent = historySongs().slice(0, 20);
  recent.forEach(s => musicFeedSeen.add(s.id));
  liked.slice(0, 24).forEach(s => musicFeedSeen.add(s.id));
  let forYou = [], because = [], topArtist = '';
  try {
    forYou = await musicForYou(20, musicFeedSeen);
    if (view !== 'music' || token !== feedToken) return;
    forYou.forEach(s => musicFeedSeen.add(s.id));
    topArtist = R.topKeys(activeTaste().artists, 1)[0] || '';
    if (!topArtist) {
      const counts = {};
      liked.concat(recent).forEach(x => {
        const n = R.cleanArtist(x.artist);
        if (n) counts[n] = (counts[n] || 0) + 1;
      });
      topArtist = Object.keys(counts)
        .sort((a, b) => counts[b] - counts[a])[0] || '';
    }
    if (topArtist) {
      const seed = musicSeeds().find(s =>
        norm(R.cleanArtist(s.artist)) === norm(topArtist));
      if (seed) {
        because = R.rankSongs(await radioOf(seed), activeTaste(),
          { seen: musicFeedSeen, limit: 14 });
        because.forEach(s => musicFeedSeen.add(s.id));
      }
    }
  } catch (e) {}
  if (view !== 'music' || token !== feedToken) return;
  musicData = { liked, recent, forYou, because, topArtist,
    pls: playlists() };
  if (!forYou.length && !recent.length && !liked.length
      && !Object.keys(musicData.pls).length) {
    const out = $('#music-out');
    if (out) {
      out.innerHTML = '<div class="mempty"><b>Não carregou agora</b>'
        + '<p>Confira a internet e tente de novo. Suas curtidas e '
        + 'playlists continuam salvas.</p>'
        + '<button class="btn green" id="m-retry">Tentar de novo</button>'
        + '</div>';
      $('#m-retry').onclick = () => renderMusic($('#view'));
    }
    return;
  }
  drawMusicTab();
}
function bindMusicSearch() {
  const input = $('#music-q'), box = $('#music-suggest');
  if (!input || !box) return;
  let timer = 0, seq = 0;
  const hide = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  const show = async q => {
    const my = ++seq;
    if (!q || q.length < 2) { hide(); return; }
    const local = MUSIC_GENRES.map(g => g[0])
      .concat(musicData ? musicArtists(musicData).map(a => a.name) : [],
        recentSearches())
      .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
    let remote = [];
    try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
    if (my !== seq || document.activeElement !== input) return;
    const seen = new Set();
    const all = local.concat(remote || []).filter(x => {
      const k = norm(x);
      if (!k || seen.has(k) || k === norm(q)) return false;
      seen.add(k); return true;
    }).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x => {
      const starts = norm(x).startsWith(norm(q));
      const label = starts
        ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
          + '</b>'
        : esc(x);
      return '<div data-q="' + esc(x) + '">' + icon('search')
        + '<span>' + label + '</span></div>';
    }).join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => {
        input.value = d.dataset.q;
        hide();
        saveRecentSearch(d.dataset.q);
        musicInto(d.dataset.q);
      };
    });
  };
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => show(input.value.trim()), 180);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      const q = input.value.trim();
      if (!q) return;
      hide();
      saveRecentSearch(q);
      musicInto(q);
    } else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function loadMoreMusic(token) {
  if (musicFeedLoading || view !== 'music'
      || token !== feedToken) return;
  const feed = $('#music-feed'), sentinel = $('#music-more');
  if (!feed || !sentinel) return;
  musicFeedLoading = true;
  sentinel.textContent = 'Buscando descobertas…';
  try {
    const seeds = musicSeeds();
    const taste = activeTaste();
    let pool = [];
    if (seeds.length) {
      const picks = [0, 1].map(i =>
        seeds[(musicSeedAt + i * 3) % seeds.length]);
      musicSeedAt += 2;
      pool = (await Promise.all(picks.map(radioOf))).flat();
    }
    if (pool.length < 10) {
      const terms = R.topKeys(taste.terms, 4);
      const q = terms[musicSeedAt % Math.max(1, terms.length)]
        || 'hits brasil';
      pool = pool.concat(await musicSearch(q + ' oficial'));
    }
    if (view !== 'music' || token !== feedToken) return;
    const ranked = R.rankSongs(pool, taste,
      { seen: musicFeedSeen, limit: 18 });
    if (!ranked.length) {
      sentinel.textContent = 'Continue rolando pra descobrir mais';
      return;
    }
    ranked.forEach(s => musicFeedSeen.add(s.id));
    const at = musicFeedSongs.length;
    musicFeedSongs = musicFeedSongs.concat(ranked);
    const liveFeed = $('#music-feed');
    if (liveFeed) {
      liveFeed.insertAdjacentHTML('beforeend',
        ranked.map((s, i) => songCard(s, at + i)).join(''));
      bindSongCards(liveFeed, musicFeedSongs);
    }
    const liveSentinel = $('#music-more');
    if (liveSentinel)
      liveSentinel.textContent = 'Continue rolando pra descobrir mais';
  } catch (e) {
    const s2 = $('#music-more');
    if (s2) s2.textContent = 'Não carregou agora. Continue rolando pra tentar de novo.';
  } finally {
    musicFeedLoading = false;
    if (musicFeedCheck) setTimeout(musicFeedCheck, 750);
  }
}
async function musicInto(q, autoplay) {
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  const input = $('#music-q');
  if (input && input.value !== q) input.value = q;
  out.innerHTML = '<div class="loading">Buscando “' + esc(q)
    + '”…</div>';
  let songs = [];
  try {
    songs = R.rankSongs(await musicSearch(q), activeTaste(),
      { limit: 30 });
  } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (autoplay && songs.length) playQueue(songs, 0, 'radio');
  const out2 = $('#music-out');
  out2.innerHTML = '<button class="mback" id="m-back">'
    + icon('back') + ' Voltar</button>'
    + '<div class="msec-head"><h2 class="sec">' + esc(q) + '</h2>'
    + (songs.length
      ? '<button class="btn green" id="m-search-play">'
        + icon('play') + ' Tocar</button>' : '')
    + '</div>'
    + (songs.length ? songGridCards(songs, 'm-search-grid')
      : '<div class="mempty"><b>Nada encontrado para “' + esc(q)
        + '”</b><p>Tente outro nome de música ou artista.</p>'
        + '<button class="btn green" id="m-search-retry">'
        + 'Tentar de novo</button></div>');
  $('#m-back').onclick = () => drawMusicTab();
  const pb = $('#m-search-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'radio');
  const rb = $('#m-search-retry');
  if (rb) rb.onclick = () => musicInto(q, autoplay);
  bindSongCards($('#m-search-grid'), songs);
  $('#view').scrollTop = 0;
}

function songMenu(s) {
  openModal('<h1 style="text-align:left;font-size:21px">'
    + esc(s.title) + '</h1><p class="sub" style="text-align:left">'
    + esc(s.artist) + '</p><div class="choice-list">'
    + '<button class="choice" data-m="next">' + icon('next')
    + '<span>Tocar a seguir</span></button>'
    + '<button class="choice" data-m="queue">' + icon('plus')
    + '<span>Adicionar à fila</span></button>'
    + '<button class="choice" data-m="like">'
    + icon(isLiked(s) ? 'heartFill' : 'heart') + '<span>'
    + (isLiked(s) ? 'Remover das curtidas' : 'Curtir')
    + '</span></button>'
    + '<button class="choice" data-m="playlist">' + icon('queue')
    + '<span>Adicionar a playlist</span></button>'
    + '<button class="choice" data-m="radio">' + icon('layers')
    + '<span>Rádio desta música</span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>' + (downloadedEntry('music', s.id)
      ? 'Baixada ✓' : 'Baixar para ouvir offline') + '</span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      const m = b.dataset.m;
      if (m === 'next') {
        queue.splice(queueAt + 1, 0, s);
        saveQueueState(); toast('Vai tocar a seguir.');
      } else if (m === 'queue') {
        queue.push(s); saveQueueState();
        toast('Adicionada à fila.');
      } else if (m === 'like') toggleLike(s);
      else if (m === 'playlist') addToPlaylistDialog(s);
      else if (m === 'radio') playQueue([s], 0, 'radio');
      else if (m === 'download') downloadSong(s);
    };
  });
}
function addToPlaylistDialog(s) {
  const pls = playlists();
  const names = Object.keys(pls);
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Adicionar a playlist</h1><div class="choice-list">'
    + names.map(n => '<button class="choice" data-pl="'
      + esc(n) + '">' + icon('queue') + '<span>' + esc(n)
      + '<small>' + pls[n].length + ' músicas</small></span></button>')
      .join('')
    + '<button class="choice" data-pl="__new">' + icon('plus')
    + '<span>Nova playlist</span></button></div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      const name = b.dataset.pl;
      closeModal();
      if (name === '__new') {
        promptModal('Nova playlist', 'Nome da playlist', n => {
          const all = playlists();
          all[n] = [window.LilData.songJson(s)];
          P.set('playlists', all);
          toast('Adicionada a ' + n + '.');
        });
        return;
      }
      const all = playlists();
      if (!all[name].some(x => x.id === s.id))
        all[name].push(window.LilData.songJson(s));
      P.set('playlists', all);
      toast('Adicionada a ' + name + '.');
    };
  });
}

/* Fila: radio do YouTube Music + conhecida em minoria,
   infinita, nunca volta ao inicio sozinha (igual Android). */
const sessionPlayed = [];
let queueBusy = false;
async function fillQueue() {
  if (musicFollowerFresh()) return; // lider enche a fila
  const seed = currentSong();
  if (!seed || queueBusy || queue.length - queueAt > 14) return;
  queueBusy = true;
  try {
    const taste = activeTaste();
    let radio = [];
    try {
      radio = await window.lilhub.ytmRadio(seed.id, seed.artist);
    } catch (e) {}
    if (!radio.length) {
      const o = await getJson(INV + '/api/v1/videos/' + seed.id, 12000);
      radio = ((o && o.recommendedVideos) || [])
        .filter(v => v.videoId && v.lengthSeconds > 30
          && v.lengthSeconds < 900)
        .map(v => ({ id: v.videoId, title: v.title || '',
          artist: (v.author || '').replace(/ - Topic$/, ''),
          album: '', albumId: '', artistId: '',
          image: 'https://i.ytimg.com/vi/' + v.videoId
            + '/hqdefault.jpg', enc: '',
          duration: v.lengthSeconds || 0, source: 'yt' }));
    }
    // Segunda semente do gosto: a fila nao fica presa num artista so.
    const seeds = musicSeeds().filter(s => s.id !== seed.id
      && norm(R.cleanArtist(s.artist))
        !== norm(R.cleanArtist(seed.artist)));
    if (seeds.length && radio.length < 25) {
      const extra = await radioOf(seeds[0]).catch(() => []);
      radio = radio.concat(extra.slice(0, 15));
    }
    // Conhecida em minoria: curtidas/playlists/historico que
    // combinam com a semente ou com o gosto, nao so mesmo artista.
    const knownPool = likedSongs().concat(
      Object.values(playlists()).flat(), historySongs());
    const knownSeen = new Set();
    const known = R.rankSongs(knownPool.filter(s =>
      s.id !== seed.id && !sessionPlayed.includes(s.id)
      && (norm(R.cleanArtist(s.artist))
          === norm(R.cleanArtist(seed.artist))
        || R.scoreSong(taste, s) > 0.25)),
      taste, { seen: knownSeen, limit: 8 });
    const inQueue = new Set(queue.map(s => s.id));
    sessionPlayed.forEach(id => inQueue.add(id));
    const rankedRadio = R.rankSongs(radio, taste,
      { seen: inQueue, limit: 30 });
    const out = [];
    rankedRadio.forEach((s, i) => {
      out.push(s);
      if (i % 5 === 4) {
        const k = known.find(x => !inQueue.has(x.id)
          && !out.some(y => y.id === x.id));
        if (k) out.push(k);
      }
    });
    let added = 0, lastArtist = '', sameRun = 0;
    const titleSeen = new Set(queue.map(s => R.songTitleKey(s)));
    out.forEach(s => {
      if (queue.some(x => x.id === s.id)
          || sessionPlayed.includes(s.id)
          || titleSeen.has(R.songTitleKey(s))) return;
      if (R.scoreSong(taste, s) < -1.2 && !isLiked(s)) return;
      if (norm(s.artist) === lastArtist) {
        sameRun++;
        if (sameRun > 2) return;
      } else { lastArtist = norm(s.artist); sameRun = 1; }
      titleSeen.add(R.songTitleKey(s));
      queue.push(s); added++;
    });
    if (added) { saveQueueState(); drawSidePanel(); }
  } finally { queueBusy = false; }
}
function saveQueueState() {
  const from = Math.max(0, queueAt - 5);
  const slice = queue.slice(from, from + 80)
    .map(s => window.LilData.songJson(s));
  const a = audio();
  const cur = currentSong();
  // Posicao so da faixa atual (v2.0.9): minuto guardado de outra
  // faixa ou currentTime da faixa anterior nao viram posicao
  // desta -- era a musica nova comecando no minuto da antiga.
  let posMs = 0;
  if (cur && loadedSongId === cur.id)
    posMs = Math.floor((a.currentTime || 0) * 1000);
  else if (cur && queueResumeSongId === cur.id)
    posMs = Math.floor((queueResumeSec || 0) * 1000);
  P.set('queue_state', slice);
  P.set('queue_index', queueAt - from);
  P.set('queue_pos', posMs, 'l');
  P.set('queue_song_id', cur ? cur.id : '');
  P.set('queue_updated_at', Date.now(), 'l');
  P.set('queue_shuffle', shuffleOn);
  P.set('queue_repeat', repeatMode);
}
function restoreQueueState() {
  const saved = P.getJson('queue_state', []);
  if (!saved.length || currentSong()) return;
  queue = saved;
  queueAt = Math.max(0, Math.min(P.get('queue_index', 0),
    queue.length - 1));
  shuffleOn = !!P.get('queue_shuffle', false);
  repeatMode = P.get('queue_repeat', 0);
  const s = currentSong();
  if (s && s.id === P.get('queue_song_id', '')) {
    queueResumeSec = (P.get('queue_pos', 0) || 0) / 1000;
    queueResumeSongId = s.id;
    showMusicBar(s);
  }
}
let queueResumeSec = 0;
let queueResumeSongId = '';
let loadedSongId = '';
function clearMusicResume() {
  queueResumeSec = 0; queueResumeSongId = '';
}
function setMusicResume(sec, songId) {
  queueResumeSec = Math.max(0, sec || 0);
  queueResumeSongId = songId || '';
}

/* ---------- musica sincronizada em tempo real ----------
   Mesma musica e mesmo minuto no PC, celular e TV, nos dois
   sentidos: documento pequeno da conta (state/music_now),
   lider publica play/pause/seek/troca na hora + heartbeat de
   8s; os outros consultam a cada 2,5s, extrapolam a posicao
   e corrigem deriva > 2,5s. Acao em qualquer aparelho vira
   lideranca. Fechar libera sem pausar os outros; abrir depois
   pega pausado no mesmo minuto. Filme tocando nao e
   interrompido. Igual ao Android (HubFeatures). */
let msLeader = '', msLastRemoteAt = 0, msLastPollAt = 0;
let msLastPublishAt = 0, msApplyingUntil = 0, msSeq = 0;
let msPolling = false, msPublishing = false, msPublishAgain = false;
let msPrevSongId = null, msPrevQueueSig = null, msPrevWant = false;
let msPrevPos = 0, msPrevPosAt = 0, msPublishedQueueSig = '';
let msPending = null, msFirstApply = true, msTimer = 0;
function msDeviceId() {
  let id = P.get('sync_device_id', '');
  if (!id) {
    id = 'pc-' + Math.random().toString(16).slice(2)
      + Date.now().toString(16);
    P.setQuiet('sync_device_id', id);
  }
  return id;
}
function musicLiveOn() {
  return window.Account.state().logged
    && P.get('fb_sync_auto', true)
    && P.get('sync_music_live', true);
}
function musicFollowerFresh() {
  return musicLiveOn() && msLeader && msLeader !== msDeviceId()
    && Date.now() - msLastRemoteAt < 20000;
}
function msQueueSig() {
  return queueAt + '|' + shuffleOn + '|' + repeatMode + '|'
    + queue.map(x => x.id).join('|');
}
function msUpcomingSig() {
  return shuffleOn + '|' + repeatMode + '|'
    + queue.slice(Math.max(0, queueAt)).map(x => x.id).join('|');
}
function msRemoteUpcomingSig(q) {
  if (!q || !Array.isArray(q.songs)) return '';
  return !!q.shuffle + '|' + (q.repeat || 0) + '|'
    + q.songs.slice(Math.max(0, q.index || 0))
      .map(x => x.id).join('|');
}
async function msPublish(released) {
  if (!musicLiveOn() || !currentSong()) return;
  if (msPublishing) { msPublishAgain = true; return; }
  const a = audio(), cur = currentSong();
  const sig = msQueueSig();
  const now = {
    v: 1, device: msDeviceId(), kind: 'pc',
    song: window.LilData.songJson(cur),
    posMs: Math.floor(((loadedSongId === cur.id
      ? a.currentTime : queueResumeSongId === cur.id
        ? queueResumeSec : 0) || 0) * 1000),
    durMs: Math.floor((a.duration || cur.duration || 0) * 1000),
    playing: musicWantPlay, released: !!released,
    profile: window.Profiles.active().id,
    updatedAt: Date.now(), seq: ++msSeq,
  };
  let queueJ = null;
  if (sig !== msPublishedQueueSig) {
    const from = Math.max(0, queueAt - 5);
    queueJ = {
      songs: queue.slice(from, from + 80)
        .map(x => window.LilData.songJson(x)),
      index: queueAt - from, shuffle: shuffleOn,
      repeat: repeatMode, at: Date.now(), device: msDeviceId(),
    };
  }
  msLeader = msDeviceId();
  msLastPublishAt = Date.now();
  msPublishing = true;
  let ok = false;
  try { ok = await window.lilhub.musicNowPut(now, queueJ); }
  catch (e) {}
  msPublishing = false;
  if (ok && queueJ) msPublishedQueueSig = sig;
  if (!ok) msLastPublishAt = Date.now() - 5000;
  if (msPublishAgain) { msPublishAgain = false; msPublish(false); }
}
async function msPoll() {
  if (msPolling || !musicLiveOn()) return;
  msPolling = true;
  msLastPollAt = Date.now();
  let r = null;
  try { r = await window.lilhub.musicNowGet(); } catch (e) {}
  msPolling = false;
  if (r && r.now) msApply(r.now, r.queue);
  else if (r && r.empty && currentSong() && musicWantPlay
      && !msLeader) msPublish(false);
}
function msVideoBusy() {
  const v = $('#video');
  return v && !$('#player').classList.contains('hidden')
    && !v.paused;
}
function msAdoptQueue(queueJ, song) {
  let list = (queueJ && Array.isArray(queueJ.songs))
    ? queueJ.songs.filter(x => x && x.id) : [];
  if (!list.length) list = [song];
  let idx = Math.max(0, Math.min((queueJ && queueJ.index) || 0,
    list.length - 1));
  if (list[idx].id !== song.id) {
    const found = list.findIndex(x => x.id === song.id);
    if (found >= 0) idx = found;
    else { list = [song]; idx = 0; }
  }
  queue = list; queueAt = idx;
  if (queueJ) {
    shuffleOn = !!queueJ.shuffle;
    repeatMode = queueJ.repeat || 0;
  }
  const from = Math.max(0, queueAt - 5);
  P.setQuiet('queue_state', queue.slice(from, from + 80)
    .map(x => window.LilData.songJson(x)));
  P.setQuiet('queue_index', queueAt - from);
  P.setQuiet('queue_song_id', song.id);
  P.setQuiet('queue_shuffle', shuffleOn);
  P.setQuiet('queue_repeat', repeatMode);
}
function msApply(nowJ, queueJ) {
  try {
    const device = nowJ.device || '';
    const updatedAt = Number(nowJ.updatedAt) || 0;
    if (!device || !updatedAt) return;
    const now = Date.now();
    if (device === msDeviceId()) {
      msLeader = device;
      msLastRemoteAt = Math.max(msLastRemoteAt, updatedAt);
      msFirstApply = false;
      return;
    }
    if (updatedAt <= msLastRemoteAt && device === msLeader) return;
    const age = now - updatedAt;
    if (msFirstApply && age > 45000
        && (P.get('queue_updated_at', 0) || 0) > updatedAt) {
      msFirstApply = false;
      return;
    }
    msFirstApply = false;
    const song = nowJ.song;
    if (!song || !song.id) return;
    const playing = !!nowJ.playing;
    const released = !!nowJ.released;
    msLeader = device; msLastRemoteAt = updatedAt;
    const cur = currentSong();
    const same = !!(cur && cur.id === song.id);
    if (released && playing && same && musicWantPlay) {
      msPublish(false); // assume sem pausar
      return;
    }
    if (msVideoBusy()) { msPending = { nowJ, queueJ }; return; }
    const effPlaying = playing && !released && age <= 45000;
    let target = (Number(nowJ.posMs) || 0)
      + (effPlaying ? Math.max(0, age) : 0);
    const dur = Number(nowJ.durMs) || 0;
    if (dur > 0) target = Math.min(target, Math.max(0, dur - 1000));
    target = Math.max(0, target);
    const targetSec = target / 1000;
    msApplyingUntil = now + 1800;
    const a = audio();
    if (!same) {
      msAdoptQueue(queueJ, song);
      setMusicResume(targetSec, song.id);
      P.setQuiet('queue_pos', target, 'l');
      showMusicBar(currentSong());
      if (effPlaying) {
        playSong();
      } else {
        musicWantPlay = false;
        loadedSongId = '';
        audios().forEach(x => {
          x.pause(); x.removeAttribute('src'); x.load();
        });
        updateMusicUi();
      }
    } else {
      if (queueJ && msUpcomingSig() !== msRemoteUpcomingSig(queueJ))
        msAdoptQueue(queueJ, song);
      if (effPlaying) {
        if (!musicWantPlay) {
          musicWantPlay = true;
          if (!a.src) { setMusicResume(targetSec, song.id); playSong(); }
          else {
            a.play().catch(() => {});
            if (a.readyState >= 2
                && Math.abs(a.currentTime - targetSec) > 2.5)
              a.currentTime = targetSec;
          }
        } else if (a.readyState >= 2 && !crossfading
            && Math.abs(a.currentTime - targetSec) > 2.5) {
          a.currentTime = targetSec;
        }
      } else {
        musicWantPlay = false;
        audios().forEach(x => x.pause());
        if (a.src && Math.abs(a.currentTime - targetSec) > 1.5)
          a.currentTime = targetSec;
        setMusicResume(targetSec, song.id);
        P.setQuiet('queue_pos', target, 'l');
      }
      showMusicBar(currentSong());
      updateMusicUi();
    }
    drawSidePanel();
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
    msPrevSongId = song.id; msPrevWant = effPlaying;
    msPrevPos = target; msPrevPosAt = now;
    msPrevQueueSig = msQueueSig();
  } catch (e) {}
}
function msTick() {
  if (!musicLiveOn()) return;
  const now = Date.now();
  if (msPending && !msVideoBusy()) {
    const p = msPending; msPending = null;
    msApply(p.nowJ, p.queueJ);
  }
  if (now - msLastPollAt >= 2500) msPoll();
  const cur = currentSong();
  if (!cur) { msPrevSongId = null; msPrevQueueSig = null; return; }
  const a = audio();
  const want = musicWantPlay;
  const pos = Math.floor(((loadedSongId === cur.id
    ? a.currentTime : queueResumeSongId === cur.id
      ? queueResumeSec : 0) || 0) * 1000);
  const sig = msQueueSig();
  let changed = false;
  if (msPrevSongId !== null
      && (cur.id !== msPrevSongId || want !== msPrevWant))
    changed = true;
  if (!changed && msPrevSongId !== null
      && cur.id === msPrevSongId && want === msPrevWant
      && a.readyState >= 2 && !crossfading) {
    const expected = msPrevPos + (msPrevWant ? now - msPrevPosAt : 0);
    if (Math.abs(pos - expected) > 3500) changed = true;
  }
  const queueChanged = msPrevQueueSig !== null
    && sig !== msPrevQueueSig;
  msPrevSongId = cur.id; msPrevWant = want;
  msPrevPos = pos; msPrevPosAt = now; msPrevQueueSig = sig;
  if ((changed || queueChanged) && now > msApplyingUntil) {
    msPublish(false);
    return;
  }
  if (want && msLeader === msDeviceId()
      && now - msLastPublishAt >= 8000) {
    msPublish(false);
    return;
  }
  if (want && msLeader && msLeader !== msDeviceId()
      && msLastRemoteAt > 0 && now - msLastRemoteAt > 20000)
    msPublish(false);
}
function msStart() {
  if (msTimer) return;
  msTimer = setInterval(msTick, 1000);
  msPoll();
}

function playQueue(songs, at, mode) {
  queue = songs.slice();
  queueAt = at;
  queueMode = mode || 'radio';
  npSideWanted = true;
  // Clicou numa musica: do comeco, sem minuto guardado.
  playSong({ fresh: true });
}
const proxyUrl = cand => 'lhmedia://s/?u='
  + encodeURIComponent(cand.url)
  + (cand.ua ? '&ua=' + encodeURIComponent(cand.ua) : '');
let resolveCache = {};
async function resolveSong(s, fresh) {
  if (!fresh && resolveCache[s.id]) return resolveCache[s.id];
  const dl = downloadedEntry('music', s.id);
  const res = await window.lilhub.ytmResolve(s.id);
  if (dl) res.audio.unshift({ url: dl.url, label: 'offline',
    direct: true });
  resolveCache[s.id] = res;
  setTimeout(() => { delete resolveCache[s.id]; }, 30 * 60 * 1000);
  return res;
}
/* Pre-busca a proxima da fila enquanto a atual toca: apertar
   proxima (ou acabar) nao espera resolver do zero. */
function prefetchNextSong() {
  const next = queue[queueAt + 1];
  if (next && !resolveCache[next.id])
    resolveSong(next).catch(() => {});
}
let playGen = 0;
async function playSong(opts) {
  opts = opts || {};
  const s = currentSong();
  if (!s) return;
  if (opts.fresh) clearMusicResume();
  else if (queueResumeSongId !== s.id) clearMusicResume();
  musicWantPlay = true;
  const gen = ++playGen;
  crossfading = false;
  clipMode = false; clipUrl = '';
  showMusicBar(s);
  addHistory(s);
  recordSongTaste(s, 0.5, 'play');
  if (!sessionPlayed.includes(s.id)) sessionPlayed.unshift(s.id);
  sessionPlayed.length = Math.min(sessionPlayed.length, 60);
  fetchLyrics(s);
  detectClip(s);
  const a = opts.intoOther ? otherAudio() : audio();
  if (opts.intoOther) activeAudio = 1 - activeAudio;
  let res = await resolveSong(s);
  if (gen !== playGen) return;
  let tried = 0, freshTried = false, candSeq = 0;
  const tryCand = async () => {
    if (gen !== playGen) return;
    const cand = res.audio[tried++];
    if (!cand) {
      // Todas falharam: re-resolve do zero uma vez (URL vencida/
      // fonte intermitente) antes de pular a musica.
      if (!freshTried) {
        freshTried = true;
        delete resolveCache[s.id];
        res = await resolveSong(s, true).catch(() => res);
        if (gen !== playGen) return;
        tried = 0;
        if (res.audio.length) { tryCand(); return; }
      }
      toast('Não tocou agora, pulando…');
      setTimeout(() => { if (gen === playGen) nextSong(true); },
        500);
      return;
    }
    const mySeq = ++candSeq;
    let advanced = false;
    const fail = () => {
      // onerror + play() rejeitado disparam juntos: avancar uma
      // vez so (antes pulava o candidato bom seguinte).
      if (advanced || gen !== playGen || mySeq !== candSeq) return;
      advanced = true;
      tryCand();
    };
    loadedSongId = s.id;
    a.src = cand.direct ? cand.url : proxyUrl(cand);
    a.volume = volumeLevel;
    const onMeta = () => {
      a.removeEventListener('loadedmetadata', onMeta);
      if (queueResumeSongId === s.id && queueResumeSec > 0.7
          && a.duration > queueResumeSec + 2)
        a.currentTime = queueResumeSec;
      clearMusicResume();
    };
    a.addEventListener('loadedmetadata', onMeta);
    // Watchdog: fonte que nao comeca em 12s cai pra proxima.
    setTimeout(() => {
      if (gen === playGen && mySeq === candSeq && !advanced
          && a.paused && a.currentTime < 0.5
          && a.readyState < 3) fail();
    }, 12000);
    a.onerror = fail;
    a.play().then(() => {
      if (gen === playGen && mySeq === candSeq) {
        advanced = true; // tocando: erro tardio nao troca a fonte
        a.onerror = () => {
          // Cortou no meio (fonte morreu): tenta a proxima
          // retomando na posicao, sem recomecar a musica.
          if (gen !== playGen || a.currentTime < 3) return;
          setMusicResume(a.currentTime, s.id);
          advanced = false;
          fail();
        };
        prefetchNextSong();
      }
    }).catch(fail);
  };
  tryCand();
  saveQueueState();
  fillQueue();
  updateMusicUi();
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function showMusicBar(s) {
  $('#musicbar').classList.remove('hidden');
  $('#mb-cover').src = songImage(s);
  $('#mb-title').textContent = s.title;
  $('#mb-artist').textContent = s.artist;
  $('#mb-dur').textContent = fmtT(s.duration || s.dur);
}
let volumeLevel = 0.9;
function pauseMusic() {
  musicWantPlay = false;
  audios().forEach(a => a.pause());
  updateMusicUi();
}
function toggleMusicPlay() {
  const a = audio();
  if (!currentSong()) return;
  ensureEq();
  if (a.paused) {
    musicWantPlay = true;
    if (!a.src) playSong();
    else a.play().catch(() => {});
  } else { musicWantPlay = false; a.pause(); }
  updateMusicUi();
}
async function nextSong(auto) {
  if (sleepEndOfTrack && auto) { sleepFire(); return; }
  const cur = currentSong();
  if (!auto && cur && audio().currentTime > 3
      && audio().currentTime < 30)
    recordSongTaste(cur, -0.5, 'skip');
  if (auto && cur) recordSongTaste(cur, 1, 'complete');
  if (repeatMode === 2 && auto) {
    audio().currentTime = 0;
    audio().play().catch(() => {});
    return;
  }
  let at = queueAt + 1;
  if (shuffleOn && queue.length > 2) {
    do { at = Math.floor(Math.random() * queue.length); }
    while (at === queueAt);
  }
  if (onlyClips) {
    for (let i = at; i < Math.min(queue.length, at + 12); i++) {
      if (await hasClip(queue[i])) { at = i; break; }
    }
  }
  if (at >= queue.length) {
    await fillQueue();
    if (queueAt + 1 >= queue.length) {
      if (repeatMode === 1) at = 0;
      else { pauseMusic(); return; }
    } else at = queueAt + 1;
  }
  queueAt = at;
  playSong({ fresh: true });
  if (onlyClips) setTimeout(() => setClipMode(true), 600);
}
function prevSong() {
  const a = audio();
  if (a.currentTime > 4) { a.currentTime = 0; return; }
  if (queueAt > 0) { queueAt--; playSong({ fresh: true }); }
}
function updateMusicUi() {
  const s = currentSong();
  const a = audio();
  $('#mb-play').innerHTML = icon(a.paused ? 'play' : 'pause');
  $('#mb-like').innerHTML = icon(s && isLiked(s)
    ? 'heartFill' : 'heart');
  $('#mb-like').classList.toggle('on', !!(s && isLiked(s)));
  const sideBtn = $('#mb-side');
  if (sideBtn) sideBtn.classList.toggle('on', npSideWanted && !!s);
  document.querySelectorAll('.song[data-song-id], '
    + '.mcard[data-song-id]').forEach(row => {
    const isCur = !!(s && row.dataset.songId === s.id);
    row.classList.toggle('playing', isCur);
    row.classList.toggle('paused', isCur && a.paused);
    const pb = row.querySelector('.mplay');
    if (pb) pb.innerHTML = icon(isCur && !a.paused
      ? 'pause' : 'play');
  });
  const npPlay = $('#np-play');
  if (npPlay) npPlay.innerHTML = icon(a.paused ? 'play' : 'pause');
  if (npSideWanted) {
    const like = $('#side-like');
    if (s && like) {
      like.classList.toggle('on', isLiked(s));
      like.innerHTML = icon(isLiked(s) ? 'heartFill' : 'heart')
        + (isLiked(s) ? 'Curtida' : 'Curtir');
    }
  }
}

/* ---------- letra karaoke (LRCLIB, igual Android) ---------- */
let lyricLines = [], lyricTimes = [], plainLines = [], lyricFor = '';
function cleanTrackTitle(t) {
  return String(t || '')
    .replace(/\([^)]*(official|video|audio|lyrics|visualizer)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '').trim();
}
async function fetchLyrics(s) {
  lyricLines = []; lyricTimes = []; plainLines = [];
  lyricFor = s.id;
  const artist = String(s.artist || '').split(',')[0].trim();
  const title = cleanTrackTitle(s.title);
  const parse = synced => {
    (synced || '').split('\n').forEach(line => {
      const m = line.match(/\[(\d+):(\d+)(?:\.(\d+))?\]\s*(.*)/);
      if (!m) return;
      const t = Number(m[1]) * 60 + Number(m[2])
        + (m[3] ? Number((m[3] + '00').slice(0, 3)) / 1000 : 0);
      lyricTimes.push(t);
      lyricLines.push(m[4].trim() || '♪');
    });
  };
  let o = await getJson('https://lrclib.net/api/get?artist_name='
    + encodeURIComponent(artist) + '&track_name='
    + encodeURIComponent(title)
    + (s.album ? '&album_name=' + encodeURIComponent(s.album) : ''),
    10000);
  if (lyricFor !== s.id) return;
  if (o && o.syncedLyrics) parse(o.syncedLyrics);
  if (!lyricLines.length) {
    const arr = await getJson('https://lrclib.net/api/search'
      + '?artist_name=' + encodeURIComponent(artist)
      + '&track_name=' + encodeURIComponent(title), 10000);
    if (lyricFor !== s.id) return;
    let best = null, bestDiff = Infinity;
    (Array.isArray(arr) ? arr : []).forEach(x => {
      if (!x.syncedLyrics) return;
      const d = Math.abs((x.duration || 0) - (s.duration || 0));
      if (d < bestDiff) { bestDiff = d; best = x; }
    });
    if (best) parse(best.syncedLyrics);
    else if (o && o.plainLyrics)
      plainLines = o.plainLyrics.split('\n')
        .map(x => x.trim()).filter(Boolean);
  }
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function karaokeHtml(pos) {
  if (!P.get('set_karaoke', true)) return '';
  if (!lyricLines.length) {
    if (plainLines.length)
      return '<div id="lyr-prev"></div><div id="lyr-now">'
        + esc(plainLines[0]) + '</div><div id="lyr-next">'
        + esc(plainLines[1] || '') + '</div>';
    return '<div id="lyr-prev"></div><div id="lyr-now" '
      + 'style="font-size:22px;color:var(--mut)">Letra não encontrada'
      + '</div><div id="lyr-next">para esta música</div>';
  }
  let i = -1;
  for (let k = 0; k < lyricTimes.length; k++)
    if (pos >= lyricTimes[k]) i = k;
  const cur = i >= 0 ? lyricLines[i] : '♪';
  const start = i >= 0 ? lyricTimes[i] : 0;
  const end = i + 1 < lyricTimes.length ? lyricTimes[i + 1]
    : start + 4;
  const frac = Math.max(0, Math.min(1,
    (pos - start) / Math.max(0.5, end - start)));
  const cut = Math.floor(cur.length * frac);
  return '<div id="lyr-prev">' + esc(i > 0 ? lyricLines[i - 1] : '')
    + '</div><div id="lyr-now"><span class="sung">'
    + esc(cur.slice(0, cut)) + '</span>' + esc(cur.slice(cut))
    + '</div><div id="lyr-next">'
    + esc(lyricLines[i + 1] || '')
    + (lyricLines[i + 2] ? '<br>' + esc(lyricLines[i + 2]) : '')
    + '</div>';
}

/* ---------- videoclipe / So Clipe ---------- */
const clipCache = {};
function looksAudioOnly(s) {
  const t = norm(s.title + ' ' + s.artist);
  return /(official audio|audio oficial|lyric|letra|topic|visualizer)/
    .test(t);
}
async function hasClip(s) {
  if (!s) return false;
  if (s.id in clipCache) return !!clipCache[s.id];
  if (looksAudioOnly(s)) { clipCache[s.id] = ''; return false; }
  const res = await resolveSong(s);
  const v = res.video.find(x => !x.label.startsWith('invidious'))
    || res.video[0];
  clipCache[s.id] = v ? v : '';
  return !!v;
}
async function detectClip(s) {
  const had = await hasClip(s);
  if (currentSong() === s
      && !$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  return had;
}
async function setClipMode(on) {
  const s = currentSong();
  if (!s) return;
  if (!on) {
    clipMode = false;
    const clip = $('#np-clip');
    if (clip) { clip.pause(); clip.remove(); }
    drawNowPlaying();
    return;
  }
  if (!(await hasClip(s))) {
    toast('Esta música não tem videoclipe confirmado.');
    return;
  }
  clipMode = true;
  drawNowPlaying();
  const cand = clipCache[s.id];
  const np = $('#nowplaying');
  let clip = $('#np-clip');
  if (!clip) {
    clip = document.createElement('video');
    clip.id = 'np-clip';
    np.insertBefore(clip, np.firstChild.nextSibling);
  }
  const a = audio();
  clip.src = cand.direct ? cand.url : proxyUrl(cand);
  clip.muted = true;
  clip.currentTime = a.currentTime || 0;
  clip.play().catch(() => {});
  clip.onended = () => nextSong(true);
}

/* ---------- equalizador + crossfade (WebAudio) ---------- */
let actx = null, eqFilters = [], gainNodes = [];
const EQ_PRESETS = ['Normal', 'Grave forte', 'Voz', 'Agudo',
  'Rock', 'Pop', 'Eletrônica', 'Personalizado'];
const EQ_CURVES = [
  [0, 0, 0, 0, 0], [1, 0.75, 0.1, 0, 0.15],
  [-0.35, -0.1, 0.7, 0.85, 0.25], [-0.2, -0.25, 0, 0.65, 1],
  [0.75, 0.35, -0.25, 0.45, 0.85], [0.45, 0.65, 0.15, 0.55, 0.65],
  [0.9, 0.45, -0.35, 0.35, 0.9], [0, 0, 0, 0, 0]];
const EQ_FREQS = [60, 230, 910, 3600, 14000];
function ensureEq() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    eqFilters = EQ_FREQS.map((f, i) => {
      const b = actx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf'
        : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1;
      return b;
    });
    let head = eqFilters[0];
    for (let i = 1; i < eqFilters.length; i++) {
      eqFilters[i - 1].connect(eqFilters[i]);
    }
    eqFilters[eqFilters.length - 1].connect(actx.destination);
    gainNodes = audios().map(a => {
      const src = actx.createMediaElementSource(a);
      const g = actx.createGain();
      src.connect(g);
      g.connect(head);
      return g;
    });
    applyEq();
  } catch (e) { actx = null; }
}
function applyEq() {
  if (!actx) return;
  const preset = Math.min(EQ_PRESETS.length - 1,
    Math.max(0, P.get('set_eq_preset', 0)));
  eqFilters.forEach((f, i) => {
    const level = preset === EQ_PRESETS.length - 1
      ? (P.get('eq_custom_' + i, 0) / 100)
      : EQ_CURVES[preset][i];
    f.gain.value = level * 12;
  });
}
function setGain(which, value) {
  if (gainNodes[which]) gainNodes[which].gain.value = value;
  else audios()[which].volume = volumeLevel * value;
}
async function maybeCrossfade() {
  const secs = P.get('set_crossfade_sec', 5);
  const a = audio(), s = currentSong();
  if (!secs || crossfading || !s || a.paused || !a.duration
      || clipMode || onlyClips || repeatMode === 2
      || sleepEndOfTrack) return;
  const left = a.duration - a.currentTime;
  if (left > secs || left <= 0.4) return;
  let at = queueAt + 1;
  if (at >= queue.length) {
    await fillQueue();
    at = queueAt + 1;
    if (at >= queue.length) return;
  }
  crossfading = true;
  clearMusicResume();
  fadeNextAt = at;
  ensureEq();
  const from = activeAudio;
  queueAt = at;
  const next = currentSong();
  showMusicBar(next);
  addHistory(next);
  fetchLyrics(next);
  detectClip(next);
  const res = await resolveSong(next);
  const b = otherAudio();
  let tried = 0, candSeq = 0;
  const startNext = () => {
    const cand = res.audio[tried++];
    if (!cand) { crossfading = false; return; }
    const mySeq = ++candSeq;
    let advanced = false;
    const failNext = () => {
      if (advanced || mySeq !== candSeq) return;
      advanced = true;
      startNext();
    };
    b.onerror = failNext;
    loadedSongId = next.id;
    b.src = cand.direct ? cand.url : proxyUrl(cand);
    b.volume = volumeLevel;
    setGain(1 - from, 0);
    b.play().then(() => {
      const t0 = performance.now();
      const step = () => {
        const f = Math.min(1, (performance.now() - t0)
          / (secs * 1000));
        setGain(from, 1 - f);
        setGain(1 - from, f);
        if (f < 1 && crossfading) requestAnimationFrame(step);
        else {
          audios()[from].pause();
          setGain(from, 1);
          activeAudio = 1 - from;
          crossfading = false;
          saveQueueState();
          fillQueue();
          updateMusicUi();
          if (!$('#nowplaying').classList.contains('hidden'))
            drawNowPlaying();
        }
      };
      step();
    }).catch(failNext);
  };
  startNext();
}

/* ---------- sleep timer ---------- */
function sleepLabel() {
  if (sleepEndOfTrack) return 'Dormir: fim da música';
  if (!sleepAtMs) return 'Dormir';
  const left = Math.max(0, sleepAtMs - Date.now());
  return 'Dormir: ' + fmtT(left / 1000);
}
function setSleep(minutes) {
  if (minutes === -1) {
    sleepEndOfTrack = true; sleepAtMs = 0;
    toast('Sleep timer: para no fim desta música.');
  } else if (!minutes) {
    sleepEndOfTrack = false; sleepAtMs = 0;
    toast('Sleep timer desligado.');
  } else {
    sleepEndOfTrack = false;
    sleepAtMs = Date.now() + minutes * 60000;
    toast('Sleep timer: para em ' + minutes + ' min.');
  }
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function sleepFire() {
  sleepAtMs = 0; sleepEndOfTrack = false;
  pauseMusic();
  const v = $('#video');
  if (!v.paused) v.pause();
  toast('Sleep timer: reprodução pausada. Boa noite');
}
function sleepTick() {
  if (!sleepAtMs) return;
  const left = sleepAtMs - Date.now();
  if (left <= 0) { sleepFire(); return; }
  if (left < 30000) {
    const f = Math.max(0, left / 30000);
    setGain(activeAudio, f);
  }
  const btn = $('#np-sleep');
  if (btn) btn.innerHTML = icon('moon') + esc(sleepLabel());
}

/* ---------- modais ---------- */
function openModal(html, wide) {
  const m = $('#modal');
  m.innerHTML = '<div class="modal-card' + (wide ? ' wide' : '')
    + '">' + html + '</div>';
  m.classList.remove('hidden');
}
function closeModal() {
  const m = $('#modal');
  m.classList.add('hidden');
  m.innerHTML = '';
}
function promptModal(title, placeholder, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><label>' + esc(placeholder) + '</label>'
    + '<input type="text" id="pm-input" placeholder="'
    + esc(placeholder) + '">'
    + '<button class="btn green" id="pm-ok">Salvar</button>'
    + '<button class="link" id="pm-cancel">Cancelar</button>');
  const input = $('#pm-input');
  input.focus();
  const done = () => {
    const v = input.value.trim();
    if (!v) { input.focus(); return; }
    closeModal(); cb(v);
  };
  $('#pm-ok').onclick = done;
  $('#pm-cancel').onclick = closeModal;
  input.onkeydown = e => { if (e.key === 'Enter') done(); };
}
function confirmModal(title, text, label, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><p class="sub" style="text-align:left">' + esc(text)
    + '</p><button class="btn green" id="cf-ok">' + esc(label)
    + '</button><button class="link" id="cf-cancel">Voltar</button>');
  $('#cf-ok').onclick = () => { closeModal(); cb(); };
  $('#cf-cancel').onclick = closeModal;
}

/* ---------- perfil + conta (sidebar) ---------- */
const avatarHtml = p => '<span class="avatar" style="background:'
  + window.Profiles.COLORS[p.color % window.Profiles.COLORS.length]
  + '">' + esc((p.name || '?').trim().charAt(0).toUpperCase())
  + '</span>';
function drawProfileChip() {
  const p = window.Profiles.active();
  $('#profile-chip').innerHTML = avatarHtml(p)
    + '<span><span class="pn">' + esc(p.name) + '</span><br>'
    + '<span class="ps">Trocar de perfil</span></span>';
}
function drawAccountChip(account, phase) {
  const chip = $('#account-chip'), st = $('#sync-state');
  if (!account || !account.configured) {
    chip.innerHTML = '<span class="dot"></span>Conta indisponível '
      + 'nesta cópia';
    st.textContent = '';
    return;
  }
  if (account.logged) {
    chip.innerHTML = '<span class="dot on"></span>' + esc(account.email);
    st.className = phase === 'ok' ? 'ok' : '';
    st.textContent = phase === 'syncing' ? 'Atualizando…'
      : phase === 'error' ? 'Não atualizou agora'
      : 'Conta sincronizada ✓';
  } else {
    chip.innerHTML = '<span class="dot"></span>Entrar na sua conta';
    st.className = '';
    st.textContent = 'Entre pra sincronizar com celular e projetor';
  }
}
function onSyncUi(account, phase) {
  drawAccountChip(account || window.Account.state(), phase);
}
function profilesModal() {
  const list = window.Profiles.list();
  const active = window.Profiles.active();
  openModal('<h1>Quem está usando?</h1>'
    + '<p class="sub">Cada perfil tem seu gosto e seu continuar '
    + 'assistindo. Os perfis sincronizam com celular e projetor; '
    + 'o perfil escolhido fica só neste PC.</p>'
    + '<div class="profile-grid">'
    + list.map(p => '<div class="profile-pick'
      + (p.id === active.id ? ' on' : '') + '" data-id="' + esc(p.id)
      + '">' + avatarHtml(p) + '<div>' + esc(p.name) + '</div>'
      + (p.id !== 'convidado'
        ? '<button class="link" data-edit="' + esc(p.id)
          + '" style="margin-top:4px">Editar</button>' : '')
      + '</div>').join('')
    + '<button class="profile-pick" id="pf-new">'
    + '<span class="avatar" style="background:var(--card2)">+</span>'
    + '<div>Novo perfil</div></button></div>', true);
  document.querySelectorAll('#modal .profile-pick[data-id]')
    .forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-edit]')) return;
        window.Profiles.setActive(el.dataset.id);
        drawProfileChip();
        closeModal();
        setView(view);
        toast('Perfil: ' + window.Profiles.active().name);
      };
    });
  document.querySelectorAll('#modal [data-edit]').forEach(b => {
    b.onclick = () => editProfileModal(b.dataset.edit);
  });
  $('#pf-new').onclick = () => promptModal('Novo perfil',
    'Nome do perfil', name => {
      window.Profiles.create(name);
      drawProfileChip();
      setView(view);
      toast('Perfil criado: ' + name);
    });
}
function editProfileModal(id) {
  const p = window.Profiles.list().find(x => x.id === id);
  if (!p) return;
  let color = p.color;
  openModal('<h1 style="text-align:left;font-size:22px">Editar perfil'
    + '</h1><label>Nome</label>'
    + '<input type="text" id="pf-name" value="' + esc(p.name) + '">'
    + '<label>Cor</label><div class="color-row">'
    + window.Profiles.COLORS.map((c, i) =>
      '<button class="color-dot' + (i === color ? ' on' : '')
      + '" data-c="' + i + '" style="background:' + c
      + '"></button>').join('') + '</div>'
    + '<button class="btn green" id="pf-save">Salvar</button>'
    + '<button class="link" id="pf-del">Apagar este perfil</button>'
    + '<button class="link" id="pf-back">Voltar</button>');
  document.querySelectorAll('#modal .color-dot').forEach(b => {
    b.onclick = () => {
      color = Number(b.dataset.c);
      document.querySelectorAll('#modal .color-dot').forEach(x =>
        x.classList.toggle('on', Number(x.dataset.c) === color));
    };
  });
  $('#pf-save').onclick = () => {
    const name = $('#pf-name').value.trim();
    if (name) window.Profiles.rename(id, name);
    window.Profiles.color(id, color);
    drawProfileChip();
    profilesModal();
  };
  $('#pf-del').onclick = () => confirmModal('Apagar perfil?',
    'O perfil "' + p.name + '" some de todos os aparelhos. '
    + 'Curtidas e playlists da conta continuam.',
    'Apagar perfil', () => {
      if (window.Profiles.remove(id)) {
        drawProfileChip();
        setView(view);
        toast('Perfil apagado.');
      } else toast('Precisa ficar pelo menos um perfil além '
        + 'do Convidado.');
    });
  $('#pf-back').onclick = profilesModal;
}

/* ---------- login / conta ---------- */
let googleCode = '', googleWaiting = false;
function accountModal() {
  const account = window.Account.state();
  if (!account.configured) {
    openModal('<h1>Sua conta</h1><p class="sub">O login não veio '
      + 'configurado nesta cópia do app. Suas coisas ficam salvas '
      + 'só neste PC.</p>'
      + '<button class="btn green" onclick="closeModal()">'
      + 'Entendi</button>');
    return;
  }
  if (account.logged) {
    const auto = P.get('fb_sync_auto', true);
    openModal('<h1>Sua conta</h1>'
      + '<p class="sub">' + esc(account.email) + '<br>'
      + 'Perfis, curtidas, playlists, continuar assistindo e fila '
      + 'iguais no PC, celular e projetor.</p>'
      + '<button class="btn green" id="ac-sync">Atualizar agora'
      + '</button>'
      + '<div class="set-line" style="margin-top:14px">'
      + '<div class="grow"><b>Atualizar sozinho</b>'
      + '<p>Guarda e busca suas coisas automaticamente.</p></div>'
      + '<button class="switch' + (auto ? ' on' : '')
      + '" id="ac-auto"></button></div>'
      + '<div class="set-line">'
      + '<div class="grow"><b>Música sincronizada entre aparelhos</b>'
      + '<p>Mesma música e mesmo minuto no PC, celular e '
      + 'projetor, em tempo real.</p></div>'
      + '<button class="switch'
      + (P.get('sync_music_live', true) ? ' on' : '')
      + '" id="ac-music-live"></button></div>'
      + '<button class="link" id="ac-logout">Sair da conta</button>'
      + '<button class="link" onclick="closeModal()">Fechar</button>');
    $('#ac-sync').onclick = async () => {
      closeModal();
      await window.Account.syncNow(true);
    };
    $('#ac-auto').onclick = e => {
      const on = !P.get('fb_sync_auto', true);
      P.set('fb_sync_auto', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) window.Account.syncNow(false);
    };
    $('#ac-music-live').onclick = e => {
      const on = !P.get('sync_music_live', true);
      P.setQuiet('sync_music_live', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) { msLastPollAt = 0; msPoll(); }
    };
    $('#ac-logout').onclick = () => confirmModal('Sair da conta?',
      'Antes de sair, o app guarda tudo na sua conta. Depois, '
      + 'limpa este PC (downloads inclusive). Ao entrar de novo, '
      + 'suas coisas voltam.', 'Guardar e sair', async () => {
        pauseMusic();
        closePlayer();
        if (await window.Account.logout()) {
          drawProfileChip();
          setView('cine');
        }
      });
    return;
  }
  let register = false;
  const draw = () => {
    openModal('<h1>' + (register ? 'Criar sua conta'
      : 'Entrar na sua conta') + '</h1>'
      + '<p class="sub">Mesma conta do celular e do projetor: '
      + 'perfis, curtidas, playlists e continuar assistindo '
      + 'em todos os aparelhos.</p>'
      + '<label>E-mail</label>'
      + '<input type="email" id="ac-email" autocomplete="username" '
      + 'placeholder="seu@email.com">'
      + '<label>Senha'
      + (register ? '' : '<button class="forgot" id="ac-forgot">'
        + 'Esqueci a senha</button>') + '</label>'
      + '<input type="password" id="ac-pass" '
      + 'autocomplete="' + (register ? 'new-password'
        : 'current-password') + '" placeholder="Sua senha">'
      + '<button class="btn green" id="ac-go">'
      + (register ? 'Criar conta' : 'Entrar') + '</button>'
      + '<button class="link" id="ac-toggle">'
      + (register ? 'Já tenho conta, quero entrar'
        : 'Ainda não tenho conta, quero criar') + '</button>'
      + (account.google
        ? '<div class="divider">ou</div>'
          + '<button class="google-btn" id="ac-google">'
          + '<span class="g">G</span>Entrar com Google</button>'
          + '<div id="ac-google-box"></div>' : ''));
    $('#ac-toggle').onclick = () => { register = !register; draw(); };
    const forgot = $('#ac-forgot');
    if (forgot) forgot.onclick = async () => {
      const email = $('#ac-email').value.trim();
      if (!email) { toast('Escreva seu e-mail primeiro.'); return; }
      const r = await window.lilhub.resetPassword(email);
      toast(r.ok ? 'Enviamos um e-mail pra você trocar a senha.'
        : (r.error || 'Não consegui enviar agora.'));
    };
    const go = async () => {
      const email = $('#ac-email').value.trim();
      const pass = $('#ac-pass').value;
      if (!email || !pass) {
        toast('Preencha e-mail e senha.'); return;
      }
      $('#ac-go').textContent = 'Um instante…';
      const r = await window.lilhub.login(email, pass, register);
      if (!r.ok) {
        toast(r.error || 'Não consegui entrar agora.');
        draw();
        $('#ac-email').value = email;
        return;
      }
      closeModal();
      toast(register ? 'Conta criada. Bem-vindo ao Lil Hub!'
        : 'Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      drawProfileChip();
      setView(view);
    };
    $('#ac-go').onclick = go;
    $('#ac-pass').onkeydown = e => { if (e.key === 'Enter') go(); };
    const gbtn = $('#ac-google');
    if (gbtn) gbtn.onclick = async () => {
      googleWaiting = true; googleCode = '';
      const box = $('#ac-google-box');
      box.innerHTML = '<p class="sub" style="margin-top:16px">'
        + 'Abrimos o navegador. Digite este código lá:</p>'
        + '<div class="code-box" id="google-code">…</div>'
        + '<button class="link" id="ac-google-cancel">Cancelar'
        + '</button>';
      $('#ac-google-cancel').onclick = () => {
        window.lilhub.googleCancel();
      };
      const r = await window.lilhub.googleLogin();
      googleWaiting = false;
      if (!r.ok) {
        toast(r.error || 'Login com Google não concluído.');
        if (!$('#modal').classList.contains('hidden')) draw();
        return;
      }
      closeModal();
      toast('Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      drawProfileChip();
      setView(view);
    };
  };
  draw();
}

/* ---------- player de musica em tela cheia ---------- */
let queueDrawerOpen = false;
function openNowPlaying() {
  if (!currentSong()) return;
  $('#nowplaying').classList.remove('hidden');
  drawNowPlaying();
}
function closeNowPlaying() {
  const clip = $('#np-clip');
  if (clip) { clip.pause(); clip.remove(); }
  clipMode = false;
  queueDrawerOpen = false;
  $('#nowplaying').classList.add('hidden');
  $('#nowplaying').innerHTML = '';
}
function mountClip() {
  const s = currentSong();
  if (!s || !clipCache[s.id]) return;
  const np = $('#nowplaying');
  let clip = $('#np-clip');
  if (!clip) {
    clip = document.createElement('video');
    clip.id = 'np-clip';
    np.insertBefore(clip, $('#np-shade'));
  }
  const cand = clipCache[s.id];
  const url = cand.direct ? cand.url : proxyUrl(cand);
  if (clip.dataset.url !== url) {
    clip.dataset.url = url;
    clip.src = url;
  }
  clip.muted = true;
  const a = audio();
  if (Math.abs((clip.currentTime || 0) - (a.currentTime || 0)) > 1.5)
    clip.currentTime = a.currentTime || 0;
  if (a.paused) clip.pause(); else clip.play().catch(() => {});
  clip.onended = () => nextSong(true);
}
function drawNowPlaying() {
  const s = currentSong();
  const np = $('#nowplaying');
  if (!s || np.classList.contains('hidden')) return;
  const a = audio();
  const hasClipNow = !!clipCache[s.id];
  const next = queue[queueAt + 1];
  const dl = downloadedEntry('music', s.id);
  np.innerHTML =
    '<div id="np-bg" style="background-image:url('
    + esc(songImage(s)) + ')"></div><div id="np-shade"></div>'
    + '<div id="np-ui"><div id="np-head">'
    + '<button class="ctl" id="np-close" title="Voltar">'
    + icon('shrink') + '</button>'
    + '<span class="brand">LIL <i>HUB</i></span>'
    + (hasClipNow
      ? '<div id="np-mode"><button id="np-mode-music" class="'
        + (clipMode ? '' : 'on') + '">Música</button>'
        + '<button id="np-mode-clip" class="' + (clipMode ? 'on' : '')
        + '">Videoclipe</button></div>' : '')
    + '</div><div id="np-main">'
    + (clipMode ? '' : '<img id="np-cover" src="'
      + esc(songImage(s)) + '" alt="">')
    + '<div id="np-info"><div id="np-title">' + esc(s.title)
    + '</div><div id="np-artist">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div>'
    + '<div id="np-tools">'
    + '<button class="tool' + (isLiked(s) ? ' on' : '')
    + '" id="np-like">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + (isLiked(s) ? 'Curtida' : 'Curtir') + '</button>'
    + '<button class="tool" id="np-queue">' + icon('queue')
    + 'Fila</button>'
    + '<button class="tool" id="np-playlist">' + icon('plus')
    + 'Playlist</button>'
    + '<button class="tool' + (onlyClips ? ' on' : '')
    + '" id="np-onlyclips">' + icon('film') + 'Só clipes</button>'
    + '<button class="tool' + (dl ? ' on' : '') + '" id="np-dl">'
    + icon(dl ? 'check' : 'download')
    + (dl ? 'Baixada' : 'Baixar') + '</button>'
    + '<button class="tool' + (P.get('set_karaoke', true) ? ' on' : '')
    + '" id="np-lyric">' + icon('mic') + 'Letra</button>'
    + '<button class="tool" id="np-sound">' + icon('sliders')
    + 'Som</button>'
    + '<button class="tool" id="np-sleep">' + icon('moon')
    + esc(sleepLabel()) + '</button>'
    + '</div></div>'
    + (P.get('set_karaoke', true) && !clipMode
      ? '<div id="np-lyrics">' + karaokeHtml(a.currentTime || 0)
        + '</div>' : '')
    + '</div>'
    + (next ? '<div id="np-nextline">A seguir: <b>'
      + esc(next.title) + '</b> · ' + esc(next.artist) + '</div>' : '')
    + '<div id="np-seekwrap"><span id="np-cur">'
    + fmtT(a.currentTime) + '</span>'
    + '<input id="np-seek" type="range" min="0" max="1000" value="'
    + (a.duration ? Math.floor(a.currentTime / a.duration * 1000) : 0)
    + '"><span id="np-dur">' + fmtT(a.duration || s.duration)
    + '</span></div>'
    + '<div id="np-controls">'
    + '<button class="ctl' + (shuffleOn ? ' on' : '')
    + '" id="np-shuffle" title="Aleatório">' + icon('shuffle')
    + '</button>'
    + '<button class="ctl" id="np-prev" title="Anterior">'
    + icon('prev') + '</button>'
    + '<button class="ctl main" id="np-play" title="Tocar/pausar">'
    + icon(a.paused ? 'play' : 'pause') + '</button>'
    + '<button class="ctl" id="np-next" title="Próxima">'
    + icon('next') + '</button>'
    + '<button class="ctl' + (repeatMode ? ' on' : '')
    + '" id="np-repeat" title="Repetir">' + icon('repeat')
    + (repeatMode === 2 ? '<small>1</small>' : '') + '</button>'
    + '</div></div>'
    + (queueDrawerOpen ? queueDrawerHtml() : '');
  if (clipMode) mountClip();
  $('#np-close').onclick = closeNowPlaying;
  const mm = $('#np-mode-music'), mc = $('#np-mode-clip');
  if (mm) mm.onclick = () => setClipMode(false);
  if (mc) mc.onclick = () => setClipMode(true);
  $('#np-like').onclick = () => { toggleLike(s); drawNowPlaying(); updateMusicUi(); };
  $('#np-queue').onclick = () => {
    queueDrawerOpen = !queueDrawerOpen; drawNowPlaying();
  };
  $('#np-playlist').onclick = () => addToPlaylistDialog(s);
  $('#np-onlyclips').onclick = async () => {
    onlyClips = !onlyClips;
    toast(onlyClips
      ? 'Modo Só Clipe: a fila procura músicas com videoclipe.'
      : 'Modo Só Clipe desligado.');
    if (onlyClips && !(await hasClip(s))) nextSong(false);
    else if (onlyClips) setClipMode(true);
    drawNowPlaying();
  };
  $('#np-dl').onclick = () => downloadSong(s);
  $('#np-lyric').onclick = () => {
    P.set('set_karaoke', !P.get('set_karaoke', true));
    drawNowPlaying();
  };
  $('#np-sound').onclick = soundModal;
  $('#np-sleep').onclick = sleepModal;
  $('#np-shuffle').onclick = () => {
    shuffleOn = !shuffleOn; saveQueueState(); drawNowPlaying();
  };
  $('#np-repeat').onclick = () => {
    repeatMode = (repeatMode + 1) % 3;
    saveQueueState(); drawNowPlaying();
    toast(repeatMode === 1 ? 'Repetir a fila.'
      : repeatMode === 2 ? 'Repetir esta música.' : 'Repetir desligado.');
  };
  $('#np-prev').onclick = prevSong;
  $('#np-next').onclick = () => nextSong(false);
  $('#np-play').onclick = () => { toggleMusicPlay(); };
  $('#np-seek').oninput = e => {
    const au = audio();
    if (au.duration)
      au.currentTime = Number(e.target.value) / 1000 * au.duration;
    const clip = $('#np-clip');
    if (clip) clip.currentTime = au.currentTime;
  };
  bindQueueDrawer();
}
function queueDrawerHtml() {
  const items = queue.slice(Math.max(0, queueAt - 2), queueAt + 30);
  const base = Math.max(0, queueAt - 2);
  return '<div id="queue-drawer"><h2>Fila</h2>'
    + '<button class="btn" id="qd-clear" style="margin-bottom:14px">'
    + 'Limpar próximas</button>'
    + items.map((s, i) => {
      const at = base + i;
      return '<div class="song' + (at === queueAt ? ' playing' : '')
        + '" data-at="' + at + '"><img src="' + esc(songImage(s))
        + '" alt=""><div><div class="st">' + esc(s.title)
        + '</div><div class="sa">' + esc(s.artist) + '</div></div>'
        + (at > queueAt
          ? '<div class="acts" style="display:flex">'
            + '<button data-rm="' + at + '" title="Tirar da fila">'
            + icon('x') + '</button></div>' : '')
        + '</div>';
    }).join('') + '</div>';
}
function bindQueueDrawer() {
  const clear = $('#qd-clear');
  if (!clear) return;
  clear.onclick = () => {
    queue = queue.slice(0, queueAt + 1);
    saveQueueState(); drawNowPlaying();
  };
  document.querySelectorAll('#queue-drawer .song').forEach(row => {
    row.onclick = e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) {
        queue.splice(Number(rm.dataset.rm), 1);
        saveQueueState(); drawNowPlaying();
        return;
      }
      queueAt = Number(row.dataset.at);
      playSong({ fresh: true });
    };
  });
}

/* ---------- painel Tocando agora (lado direito) ---------- */
let npSideWanted = false;
function sideLyricHtml() {
  const a = audio();
  const pos = a.currentTime || 0;
  if (lyricLines.length) {
    let i = -1;
    for (let k = 0; k < lyricTimes.length; k++)
      if (pos >= lyricTimes[k]) i = k;
    const lines = [i > 0 ? lyricLines[i - 1] : '',
      i >= 0 ? lyricLines[i] : '♪',
      lyricLines[i + 1] || '', lyricLines[i + 2] || ''];
    return lines.map((l, idx) => '<div class="side-lyr'
      + (idx === 1 ? ' now' : '') + '">' + esc(l) + '</div>')
      .join('');
  }
  if (plainLines.length)
    return plainLines.slice(0, 6).map(l =>
      '<div class="side-lyr">' + esc(l) + '</div>').join('');
  return '<div class="side-lyr mut">Letra não encontrada '
    + 'para esta música.</div>';
}
function drawSidePanel() {
  const panel = $('#np-side');
  if (!panel) return;
  const s = currentSong();
  if (!s || !npSideWanted) {
    panel.classList.add('hidden');
    return;
  }
  const wasHidden = panel.classList.contains('hidden');
  const body = panel.querySelector('.side-body');
  const scroll = body ? body.scrollTop : 0;
  panel.classList.remove('hidden');
  const next = queue.slice(queueAt + 1, queueAt + 13);
  panel.innerHTML =
    '<div class="side-head"><b>Tocando agora</b>'
    + '<button class="side-x" id="side-close" title="Fechar painel" '
    + 'aria-label="Fechar painel">' + icon('x') + '</button></div>'
    + '<div class="side-body">'
    + '<img class="side-cover" src="' + esc(songImage(s)) + '" alt="">'
    + '<div class="side-meta"><div class="side-title">'
    + esc(s.title) + '</div><div class="side-artist">'
    + esc(s.artist) + (s.album ? ' · ' + esc(s.album) : '')
    + '</div></div>'
    + '<div class="side-actions">'
    + '<button class="tool' + (isLiked(s) ? ' on' : '')
    + '" id="side-like">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + (isLiked(s) ? 'Curtida' : 'Curtir') + '</button>'
    + '<button class="tool" id="side-menu">' + icon('queue')
    + 'Mais opções</button>'
    + '<button class="tool" id="side-expand">' + icon('expand')
    + 'Tela cheia</button></div>'
    + '<div class="side-box"><h3>Letra</h3>'
    + '<div id="side-lyric">' + sideLyricHtml() + '</div></div>'
    + '<div class="side-box"><h3>A seguir</h3>'
    + (next.length
      ? next.map((n, i) => '<div class="side-next" data-at="'
        + (queueAt + 1 + i) + '"><img loading="lazy" src="'
        + esc(songImage(n)) + '" alt=""><div><div class="st">'
        + esc(n.title) + '</div><div class="sa">' + esc(n.artist)
        + '</div></div><span class="dur">'
        + fmtT(n.duration || n.dur) + '</span></div>').join('')
      : '<p class="muted side-empty">A fila continua com o rádio '
        + 'do seu gosto.</p>')
    + '</div></div>';
  const newBody = panel.querySelector('.side-body');
  if (newBody && !wasHidden) newBody.scrollTop = scroll;
  $('#side-close').onclick = () => {
    npSideWanted = false;
    drawSidePanel();
    updateMusicUi();
  };
  $('#side-like').onclick = () => { toggleLike(s); };
  $('#side-menu').onclick = () => songMenu(s);
  $('#side-expand').onclick = openNowPlaying;
  panel.querySelectorAll('.side-next').forEach(row => {
    row.onclick = () => {
      queueAt = Number(row.dataset.at);
      playSong({ fresh: true });
    };
  });
}

function soundModal() {
  ensureEq();
  const preset = P.get('set_eq_preset', 0);
  const fade = P.get('set_crossfade_sec', 5);
  const bandVal = i => preset === EQ_PRESETS.length - 1
    ? P.get('eq_custom_' + i, 0) : Math.round(EQ_CURVES[preset][i] * 100);
  openModal('<h1 style="text-align:left;font-size:22px">Som</h1>'
    + '<label>Crossfade (misturar o fim de uma música com o '
    + 'começo da próxima)</label>'
    + '<div class="chips" id="sm-fade">'
    + [0, 3, 5, 8, 12].map(v => '<button class="chip'
      + (v === fade ? ' on' : '') + '" data-v="' + v + '"'
      + (v === fade ? ' style="border-color:var(--green);color:var(--green)"' : '')
      + '>' + (v ? v + 's' : 'Desligado') + '</button>').join('')
    + '</div><label>Equalizador</label>'
    + '<div class="chips" id="sm-eq">'
    + EQ_PRESETS.map((n, i) => '<button class="chip" data-v="' + i
      + '"' + (i === preset
        ? ' style="border-color:var(--green);color:var(--green)"' : '')
      + '>' + n + '</button>').join('') + '</div>'
    + '<div class="eq-bands">'
    + EQ_FREQS.map((f, i) => '<div class="eq-band">'
      + '<input type="range" min="-100" max="100" value="'
      + bandVal(i) + '" data-band="' + i + '"><span>'
      + (f >= 1000 ? (f / 1000) + 'k' : f) + ' Hz</span></div>').join('')
    + '</div><button class="btn green" onclick="closeModal()">'
    + 'Pronto</button>', true);
  document.querySelectorAll('#sm-fade .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_crossfade_sec', Number(b.dataset.v));
      soundModal();
    };
  });
  document.querySelectorAll('#sm-eq .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_eq_preset', Number(b.dataset.v));
      applyEq(); soundModal();
    };
  });
  document.querySelectorAll('#modal [data-band]').forEach(r => {
    r.oninput = () => {
      P.set('set_eq_preset', EQ_PRESETS.length - 1);
      P.set('eq_custom_' + r.dataset.band, Number(r.value));
      applyEq();
    };
  });
}
function sleepModal() {
  const opts = [[0, 'Desligado'], [-1, 'No fim desta música'],
    [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'],
    [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora'],
    [90, '1 hora e meia']];
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Sleep timer</h1><p class="sub" style="text-align:left">'
    + 'Pausa a música (e o vídeo) sozinho, com o som abaixando '
    + 'no fim. Agora: ' + esc(sleepLabel()) + '.</p>'
    + '<div class="choice-list">'
    + opts.map(o => '<button class="choice" data-v="' + o[0] + '">'
      + icon('moon') + '<span>' + o[1] + '</span></button>').join('')
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => { closeModal(); setSleep(Number(b.dataset.v)); };
  });
}

/* ---------- ajustes ---------- */
function switchRow(key, def, title, desc) {
  const on = P.get(key, def);
  return '<div class="set-line"><div class="grow"><b>' + esc(title)
    + '</b><p>' + esc(desc) + '</p></div>'
    + '<button class="switch' + (on ? ' on' : '')
    + '" data-switch="' + esc(key) + '" data-def="'
    + (def ? '1' : '0') + '"></button></div>';
}
function bindSwitches(root, after) {
  root.querySelectorAll('[data-switch]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.switch;
      const on = !P.get(key, b.dataset.def === '1');
      P.set(key, on);
      b.classList.toggle('on', on);
      if (after) after(key, on);
    };
  });
}
function renderSettings(el) {
  const account = window.Account.state();
  const accountRaw = P.getJson('addons_v2', null);
  const accountAddons = (Array.isArray(accountRaw)
    ? accountRaw : []).map((a, i) => ({ a, i }))
    .filter(x => x.a && !x.a.builtin);
  const dlSongs = downloadIndex('music').length;
  const dlMovies = downloadIndex('movie').length;
  el.innerHTML = '<div class="view-head"><h2 class="sec">Ajustes</h2>'
    + searchBtn('settings', 'Buscar') + '</div>'
    + '<div class="set-row"><h3>Sua conta</h3><p>'
    + (account.logged
      ? 'Você está dentro como ' + esc(account.email)
        + '. Perfis, curtidas, playlists, continuar assistindo e '
        + 'fila sincronizam com celular e projetor.'
      : 'Entre com a mesma conta do celular e do projetor pra '
        + 'ter perfis, curtidas, playlists e continuar assistindo '
        + 'iguais em tudo.')
    + '</p><button class="btn green" id="set-account">'
    + (account.logged ? 'Ver conta' : 'Entrar') + '</button></div>'
    + '<div class="set-row"><h3>Música</h3>'
    + switchRow('set_karaoke', true, 'Letra karaokê',
      'Mostra a letra acompanhando a música no player em tela cheia.')
    + '<div class="set-line"><div class="grow"><b>Som</b>'
    + '<p>Crossfade de ' + P.get('set_crossfade_sec', 5)
    + 's · equalizador ' + EQ_PRESETS[P.get('set_eq_preset', 0)]
    + '.</p></div><button class="btn" id="set-sound">Abrir</button>'
    + '</div>'
    + '<div class="set-line"><div class="grow"><b>Sleep timer</b>'
    + '<p>' + esc(sleepLabel()) + '.</p></div>'
    + '<button class="btn" id="set-sleep">Abrir</button></div></div>'
    + '<div class="set-row"><h3>Player de vídeo</h3>'
    + switchRow('set_skip_intro', true, 'Pular abertura/resumo',
      'Mostra o botão pra pular a abertura das séries.')
    + switchRow('set_auto_episode', true,
      'Próximo episódio automático',
      'Perto do fim, mostra o cartão do próximo episódio com '
      + 'contagem e emenda sozinho.')
    + '</div>'
    + '<div class="set-row"><h3>Addons e fontes</h3><p>As fontes '
    + 'que já vêm no app entram sozinhas, com dublado PT-BR '
    + 'primeiro, e não aparecem aqui. Espanhol é recusado sempre. '
    + 'Seu link pessoal, quando você está logado, fica guardado '
    + 'só na sua conta, igual no Android.</p>'
    + '<button class="btn" id="set-addon-add">+ Instalar addon'
    + '</button></div>'
    + '<div class="set-row"><h3>Addons de link pessoal</h3><p>'
    + 'Esses precisam do seu link pessoal: pegue no site, cole '
    + 'aqui e pronto.</p>'
    + PERSONAL_ADDONS.map((pa, i) => {
        const installed = accountAddons.some(x => x.a.name === pa.name);
        return '<div class="set-line"><div class="grow"><b>'
          + esc(pa.name) + (installed ? ' · instalado' : '')
          + '</b><p>' + esc(pa.desc) + '</p></div>'
          + (pa.get ? '<button class="btn" data-pa-get="' + i
            + '">Pegar meu link</button> ' : '')
          + '<button class="btn" data-pa-add="' + i + '">'
          + (installed ? 'Trocar meu link' : 'Colar meu link')
          + '</button></div>';
      }).join('')
    + '</div>'
    + '<div class="set-row"><h3>Seus addons · '
    + accountAddons.length + '</h3><p>Só os que você adicionou.</p>'
    + (accountAddons.length
      ? accountAddons.map(({ a, i }) =>
        '<div class="set-line"><div class="grow"><b>'
        + esc(a.name || 'Addon') + '</b><p>' + esc(a.base || '')
        + '</p></div><button class="switch'
        + (a.enabled !== false ? ' on' : '')
        + '" data-addon="' + i + '"></button> '
        + '<button class="btn" data-addon-rm="' + i
        + '">Remover</button></div>').join('')
      : '<p>Nenhum addon seu ainda. Cole um link pessoal acima '
        + 'ou instale um addon pelo link.</p>')
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Real-Debrid (token)</label>'
    + '<input type="text" id="set-rd" placeholder="Cole seu token" '
    + 'value="' + esc(P.get('rd_token', '')) + '">'
    + '<button class="btn green" id="set-sources">Salvar fontes'
    + '</button></div>'
    + '<div class="set-row"><h3>Backup e downloads</h3><p>'
    + dlSongs + ' música(s) e ' + dlMovies
    + ' filme(s)/episódio(s) baixados neste PC. Downloads ficam '
    + 'só neste aparelho e não vão pra conta. O backup não leva '
    + 'senhas nem tokens.</p>'
    + '<button class="btn" id="set-export">Exportar backup</button> '
    + '<button class="btn" id="set-import">Importar backup</button>'
    + '<input type="file" id="set-file" accept=".json,application/json" '
    + 'style="display:none">'
    + '<div style="height:12px"></div>'
    + '<button class="btn" id="set-clear">Limpar dados deste PC'
    + '</button></div>'
    + '<div class="set-row"><h3>Sobre</h3><p>Lil Hub PC v'
    + '<span id="set-ver">2.0.0</span> · Windows e Linux.<br>'
    + 'Mesma conta do Android. Limitação honesta: fonte só em '
    + 'HEVC/MKV pode não tocar no navegador do app; nesse caso '
    + 'troque a fonte na lista do player ou baixe o título.</p>'
    + '</div>';
  bindSwitches(el);
  $('#set-account').onclick = accountModal;
  $('#set-sound').onclick = soundModal;
  $('#set-sleep').onclick = sleepModal;
  el.querySelectorAll('[data-addon]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addon)];
      if (!a) return;
      a.enabled = a.enabled === false;
      a.updatedAt = Date.now();
      P.set('addons_v2', list);
      b.classList.toggle('on', a.enabled);
    };
  });
  $('#set-sources').onclick = () => {
    P.set('rd_token', $('#set-rd').value.trim());
    toast('Fontes salvas.');
  };
  $('#set-addon-add').onclick = () => promptModal(
    'Link do addon', 'Cole o link do addon', async v => {
      if (await installAddonLink(v, null)) renderSettings(el);
    });
  el.querySelectorAll('[data-pa-get]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paGet)];
      if (pa && pa.get && window.lilhub && window.lilhub.openExternal)
        window.lilhub.openExternal(pa.get);
    };
  });
  el.querySelectorAll('[data-pa-add]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paAdd)];
      promptModal('Seu link do ' + pa.name,
        'Cole seu link pessoal do ' + pa.name, async v => {
          if (await installAddonLink(v, pa)) renderSettings(el);
        });
    };
  });
  el.querySelectorAll('[data-addon-rm]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addonRm)];
      confirmModal('Remover ' + ((a && a.name) || 'addon') + '?',
        'Ele sai da lista. Dá pra instalar de novo pelo link.',
        'Remover', () => {
          const removed = list[Number(b.dataset.addonRm)];
          list.splice(Number(b.dataset.addonRm), 1);
          if (removed) {
            const tomb = P.getJson('addons_deleted', {});
            tomb[window.LilMerge.addonKey(removed)] = Date.now();
            P.set('addons_deleted', tomb);
          }
          P.set('addons_v2', list);
          renderSettings(el);
        });
    };
  });
  $('#set-export').onclick = () => {
    const data = window.LilMerge.exportData(P.all(), false, false);
    const blob = new Blob([JSON.stringify(
      { app: 'lilhub', version: 2, data }, null, 2)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lilhub-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Backup exportado (sem senhas e sem tokens).');
  };
  $('#set-import').onclick = () => $('#set-file').click();
  $('#set-file').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const incoming = parsed.data || parsed;
      const local = window.LilMerge.exportData(P.all(), true, false);
      const merged = window.LilMerge.mergeData(local, incoming, true);
      Object.keys(merged).forEach(k => {
        if (!window.LilMerge.deviceKey(k))
          P.set(k, merged[k].v, merged[k].t);
      });
      drawProfileChip();
      toast('Backup importado e mesclado.');
      renderSettings(el);
    } catch (err) { toast('Esse arquivo não é um backup do Lil Hub.'); }
  };
  $('#set-clear').onclick = () => {
    if (window.Account.state().logged) {
      toast('Pra limpar logado, saia pela conta: guarda tudo '
        + 'antes e limpa este PC.');
      accountModal();
      return;
    }
    confirmModal('Limpar dados deste PC?',
      'Apaga perfis, curtidas, playlists, continuar assistindo e '
      + 'downloads deste PC. Não tem volta sem backup ou conta.',
      'Limpar tudo', async () => {
        pauseMusic(); closePlayer(); closeNowPlaying();
        try { await window.lilhub.downloadClear(); } catch (e) {}
        Object.keys(P.all()).forEach(k => { delete P.all()[k]; });
        P.set('fb_sync_auto', true);
        location.reload();
      });
  };
  window.lilhub.version().then(v => {
    const s = $('#set-ver');
    if (s && v) s.textContent = v;
  }).catch(() => {});
}

/* ---------- busca global + sugestoes (max 4) ---------- */
let suggestTimer = 0, suggestSeq = 0;
function recentSearches() {
  return P.getJson('pc_recent_searches', []);
}
function saveRecentSearch(q) {
  const list = [q].concat(recentSearches()
    .filter(x => norm(x) !== norm(q))).slice(0, 8);
  P.set('pc_recent_searches', list);
}
function hideSuggest() {
  $('#suggest').innerHTML = '';
  $('#suggest').style.display = 'none';
}
function submitSearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  closeSearch();
  saveRecentSearch(q);
  if (view === 'music') musicInto(q);
  else if (view === 'tv' && window.__tvDraw) window.__tvDraw(q);
  else runSearch(q);
}
async function showSuggest(q) {
  const box = $('#suggest');
  const seq = ++suggestSeq;
  if (!q || q.length < 2) { hideSuggest(); return; }
  const local = ['Dorama', 'C-drama', 'Anime', 'Comédia romântica',
    'Terror', 'Filme de ação', 'Romance', 'Suspense']
    .concat(recentSearches())
    .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
  let remote = [];
  try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
  if (seq !== suggestSeq) return;
  const seen = new Set();
  const all = local.concat(remote || []).filter(x => {
    const k = norm(x);
    if (!k || seen.has(k) || k === norm(q)) return false;
    seen.add(k); return true;
  }).slice(0, 4);
  if (!all.length) { hideSuggest(); return; }
  box.innerHTML = all.map(x => {
    const starts = norm(x).startsWith(norm(q));
    const label = starts
      ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
        + '</b>'
      : esc(x);
    return '<div data-q="' + esc(x) + '">' + label + '</div>';
  }).join('');
  box.style.display = 'block';
  box.querySelectorAll('div').forEach(d => {
    d.onclick = () => {
      $('#search').value = d.dataset.q;
      submitSearch(d.dataset.q);
    };
  });
}

/* ---------- eventos + inicio ---------- */
let lastQueueSave = 0, lastLyricTick = -1;
function onAudioTick(e) {
  if (e.target !== audio()) return;
  const a = audio(), s = currentSong();
  if (!s) return;
  $('#mb-cur').textContent = fmtT(a.currentTime);
  if (a.duration) {
    $('#mb-dur').textContent = fmtT(a.duration);
    if (document.activeElement !== $('#mb-seek'))
      $('#mb-seek').value = Math.floor(a.currentTime / a.duration * 1000);
  }
  const npSeek = $('#np-seek');
  if (npSeek && a.duration
      && document.activeElement !== npSeek) {
    npSeek.value = Math.floor(a.currentTime / a.duration * 1000);
    $('#np-cur').textContent = fmtT(a.currentTime);
    $('#np-dur').textContent = fmtT(a.duration);
  }
  const lyr = $('#np-lyrics');
  const tick = Math.floor((a.currentTime || 0) * 2);
  const sideLyr = $('#side-lyric');
  if (sideLyr && tick !== lastLyricTick)
    sideLyr.innerHTML = sideLyricHtml();
  if (lyr && tick !== lastLyricTick) {
    lastLyricTick = tick;
    lyr.innerHTML = karaokeHtml(a.currentTime || 0);
  }
  const clip = $('#np-clip');
  if (clip && !a.paused && clip.paused) clip.play().catch(() => {});
  if (clip && Math.abs((clip.currentTime || 0)
      - (a.currentTime || 0)) > 2)
    clip.currentTime = a.currentTime || 0;
  maybeCrossfade();
  sleepTick();
  if (Date.now() - lastQueueSave > 10000 && !a.paused) {
    lastQueueSave = Date.now();
    saveQueueState();
  }
}
function bindEvents() {
  document.querySelectorAll('.nav').forEach(b => {
    b.onclick = () => setView(b.dataset.view);
  });
  $('#profile-chip').onclick = profilesModal;
  $('#account-chip').onclick = accountModal;
  $('#sync-state').onclick = accountModal;
  $('#sync-state').style.cursor = 'pointer';
  $('#detail').onclick = e => {
    if (e.target === $('#detail')) closeDetail();
  };
  $('#modal').onclick = e => {
    if (e.target !== $('#modal')) return;
    if (googleWaiting) window.lilhub.googleCancel();
    closeModal();
  };
  document.addEventListener('click', e => {
    const btn = e.target.closest('.search-open');
    if (btn) {
      if (btn.dataset.searchPos === 'tv' && $('#tv-q')) {
        $('#tv-q').focus(); $('#tv-q').select();
      } else openSearch(btn.dataset.searchPos);
      return;
    }
    const pop = $('#search-pop');
    if (pop && !pop.classList.contains('hidden')
        && !e.target.closest('#search-pop')) closeSearch();
  });
  const search = $('#search');
  search.oninput = () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => showSuggest(search.value.trim()),
      180);
  };
  search.onkeydown = e => {
    if (e.key === 'Enter') submitSearch(search.value);
    else if (e.key === 'Escape') { closeSearch(); search.blur(); }
  };
  search.onblur = () => setTimeout(hideSuggest, 180);
  /* player de video */
  $('#player-close').innerHTML = icon('back');
  $('#player-close').onclick = closePlayer;
  $('#player-src').onchange = e => playSourceAt(Number(e.target.value));
  const v = $('#video');
  v.onclick = toggleVideoPlay;
  v.ondblclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
  $('#player').onmousemove = pokePlayerUi;
  v.onplay = () => { drawPlayerControls(); pokePlayerUi(); };
  v.onpause = () => { drawPlayerControls(); pokePlayerUi(); };
  let lastVideoSec = -1;
  v.ontimeupdate = () => {
    const sec = Math.floor(v.currentTime);
    if (sec !== lastVideoSec) { lastVideoSec = sec; videoTick(); }
  };
  v.onended = () => {
    if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') {
      closePlayer(); return;
    }
    const key = playCtx.it.id + ':' + playCtx.season + ':'
      + playCtx.episode;
    if (P.get('set_auto_episode', true)
        && nextEpCancelled !== key) playNextEpisode();
    else closePlayer();
  };
  $('#v-seek').oninput = e => {
    if (v.duration)
      videoSeekTo(Number(e.target.value) / 1000 * v.duration);
  };
  /* barra de musica */
  $('#mb-prev').innerHTML = icon('prev');
  $('#mb-next').innerHTML = icon('next');
  $('#mb-play').innerHTML = icon('play');
  $('#mb-like').innerHTML = icon('heart');
  $('#mb-queue').innerHTML = icon('queue');
  $('#mb-expand').innerHTML = icon('expand');
  $('#mb-side').innerHTML = icon('panel');
  $('#mb-play').onclick = toggleMusicPlay;
  $('#mb-prev').onclick = prevSong;
  $('#mb-next').onclick = () => nextSong(false);
  $('#mb-like').onclick = () => {
    const s = currentSong();
    if (s) { toggleLike(s); updateMusicUi(); }
  };
  $('#mb-queue').onclick = () => {
    queueDrawerOpen = true; openNowPlaying();
  };
  $('#mb-expand').onclick = openNowPlaying;
  $('#mb-side').onclick = () => {
    if (!currentSong()) return;
    npSideWanted = !npSideWanted;
    drawSidePanel();
    updateMusicUi();
  };
  $('#mb-cover').onclick = openNowPlaying;
  $('#mb-meta').onclick = openNowPlaying;
  $('#mb-seek').oninput = e => {
    const a = audio();
    if (a.duration)
      a.currentTime = Number(e.target.value) / 1000 * a.duration;
  };
  $('#mb-vol').oninput = e => {
    volumeLevel = Number(e.target.value) / 100;
    if (!crossfading) audios().forEach(a => { a.volume = volumeLevel; });
  };
  audios().forEach(a => {
    a.ontimeupdate = onAudioTick;
    a.onplay = updateMusicUi;
    a.onpause = updateMusicUi;
    a.onended = () => {
      if (a === audio() && !crossfading) nextSong(true);
    };
  });
  /* downloads: pill com progresso */
  let pillTimer = 0;
  window.lilhub.onDownloadProgress(p => {
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">' + icon('download')
      + '</span><span>' + esc(p.title) + '</span>'
      + '<span class="bar"><i style="width:' + (p.pct || 0)
      + '%"></i></span><span>' + (p.pct || 0) + '%</span>';
    clearTimeout(pillTimer);
  });
  window.lilhub.onDownloadDone(p => {
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">'
      + icon(p.ok ? 'check' : 'x') + '</span><span>'
      + esc(p.ok ? 'Baixado ✓ ' + p.title
        : 'Download não concluído: ' + p.title) + '</span>';
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => pill.classList.add('hidden'), 4200);
    if (view === 'downloads') renderDownloads($('#view'));
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
  });
  window.lilhub.onGoogleCode(code => {
    googleCode = code;
    const el = $('#google-code');
    if (el) el.textContent = code;
  });
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea'
      || tag === 'select';
    if (e.key === 'Escape') {
      if (!$('#search-pop').classList.contains('hidden'))
        closeSearch();
      else if (!$('#modal').classList.contains('hidden')) {
        if (googleWaiting) window.lilhub.googleCancel();
        closeModal();
      } else if (!$('#detail').classList.contains('hidden'))
        closeDetail();
      else if (!$('#nowplaying').classList.contains('hidden'))
        closeNowPlaying();
      else if (!$('#player').classList.contains('hidden'))
        closePlayer();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault(); openSearch(view); return;
    }
    if (typing) return;
    const playerOpen = !$('#player').classList.contains('hidden');
    if (e.key === ' ') {
      e.preventDefault();
      if (playerOpen) toggleVideoPlay();
      else toggleMusicPlay();
    } else if (e.key === 'ArrowRight') {
      if (playerOpen) videoSeekTo(v.currentTime + 10);
      else if (currentSong()) audio().currentTime += 10;
    } else if (e.key === 'ArrowLeft') {
      if (playerOpen) videoSeekTo(v.currentTime - 10);
      else if (currentSong()) audio().currentTime -= 10;
    } else if ((e.key === 'f' || e.key === 'F') && playerOpen) {
      const p = $('#player');
      if (document.fullscreenElement) document.exitFullscreen();
      else if (p.requestFullscreen) p.requestFullscreen();
    } else if ((e.key === 'm' || e.key === 'M') && playerOpen) {
      v.muted = !v.muted;
    }
  });
  window.addEventListener('beforeunload', () => {
    saveVideoProgress();
    if (queue.length) saveQueueState();
    if (msLeader === msDeviceId() && currentSong())
      msPublish(true);
  });
}
function onRemoteApplied() {
  msLastPollAt = 0;
  drawProfileChip();
  drawAccountChip(window.Account.state());
  if (!currentSong()) restoreQueueState();
  updateMusicUi();
  if (['cine', 'library', 'downloads', 'settings']
      .includes(view))
    setView(view);
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
async function init() {
  DATA = window.LILHUB_DATA || DATA;
  bindEvents();
  drawProfileChip();
  await window.Account.init({ onSyncUi, onRemoteApplied });
  drawProfileChip();
  drawAccountChip(window.Account.state());
  restoreQueueState();
  updateMusicUi();
  msStart();
  setView('cine');
  /* Categorias + 4K enchendo por tras, sem mostrar nada e
     sem pesar na abertura: apertar depois abre de cara. */
  setTimeout(() => {
    preloadCategories().catch(() => {});
  }, 1200);
  window.lilhub.version().then(v => {
    if (v) $('#ver').textContent = 'v' + v;
  }).catch(() => {});
  const account = window.Account.state();
  const opens = P.get('fb_login_opens', 0) + 1;
  P.set('fb_login_opens', opens);
  if (account.configured && !account.logged
      && !P.get('fb_login_reminder_off', false) && opens >= 2
      && Date.now() - P.get('fb_login_reminder_at', 0)
        > 3 * 24 * 3600 * 1000) {
    P.set('fb_login_reminder_at', Date.now());
    setTimeout(() => toast('Entre na sua conta pra ter curtidas, '
      + 'playlists e continuar assistindo iguais no celular '
      + 'e no projetor.'), 2500);
  }
}
init();
