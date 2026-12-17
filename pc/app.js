'use strict';
/* Lil Hub PC v2.0.1 - Windows/Linux, no nivel do Android.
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
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24">'
  + (ICONS[name] || '') + '</svg>';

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
  'https://94c8cb9f702d-tmdb-addon.baby-beamup.club',
  'https://tmdb.elfhosted.com'];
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
    + '<img loading="lazy" src="' + esc(it.poster) + '" alt="">'
    + (pct ? '<div class="prog"><i style="width:' + pct
      + '%"></i></div>' : '')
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
function bindCards(root) {
  root.querySelectorAll('.row-arrows button').forEach(b => {
    b.onclick = () => {
      const row = b.closest('.row-wrap').querySelector('.row');
      row.scrollBy({ left: Number(b.dataset.dir) * 720,
        behavior: 'smooth' });
    };
  });
  root.querySelectorAll('.card').forEach(c => {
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
function armInfiniteFeed(el, token, viewName) {
  el.insertAdjacentHTML('beforeend',
    '<div id="feed-more" class="loading">Continue rolando '
    + 'pra ver mais</div>');
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  const check = () => {
    if (token !== feedToken || view !== viewName) return;
    const rect = sentinel.getBoundingClientRect();
    if (rect.top < window.innerHeight + 900)
      loadMoreFeed(el, token, viewName).then(check);
  };
  if (window.IntersectionObserver) {
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) check();
    }, { root: el, rootMargin: '900px' });
    io.observe(sentinel);
  }
  el.onscroll = check;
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
let view = 'home', heroTimer = 0, heroItems = [], heroIdx = 0;
function setView(v) {
  view = v;
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === v));
  clearInterval(heroTimer);
  const el = $('#view');
  el.scrollTop = 0;
  if (v === 'home') renderHome(el);
  else if (v === 'cine') renderCine(el);
  else if (v === 'music') renderMusic(el);
  else if (v === 'tv') renderTv(el);
  else if (v === 'library') renderLibrary(el);
  else if (v === 'downloads') renderDownloads(el);
  else renderSettings(el);
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
async function renderHome(el) {
  const token = resetFeed('home');
  el.innerHTML = '<div class="loading">Carregando…</div>';
  const [movies, series] = await Promise.all([
    catalog('movie', ''), catalog('series', '')]);
  if (view !== 'home' || token !== feedToken) return;
  heroItems = R.rankItems(movies.concat(series)
    .filter(i => i.backdrop), activeTaste(),
    { seen: new Set(), limit: 6, explore: true, seed: token });
  markSeen(heroItems);
  heroIdx = Math.min(heroIdx, Math.max(0, heroItems.length - 1));
  let html = '<h2 class="sec">' + greeting() + ', '
    + esc(window.Profiles.active().name) + '</h2>'
    + '<div class="hero" id="hero"></div>';
  const cont = continueItems();
  if (cont.length) html += ownRow('Continuar assistindo', cont);
  const mine = myList();
  if (mine.length) markSeen(mine);
  el.innerHTML = html;
  bindCards(el);
  drawHero();
  heroTimer = setInterval(() => {
    if (view !== 'home' || !heroItems.length) return;
    heroIdx = (heroIdx + 1) % heroItems.length;
    drawHero();
  }, 9000);
  const liked = likedSongs();
  const [personal, dor, cdr] = await Promise.all([
    personalizedRows(), curatedRow(DATA.doramas),
    curatedRow(DATA.cdramas)]);
  if (view !== 'home' || token !== feedToken) return;
  let more = personal;
  if (liked.length) {
    const songs = await musicForYou(12);
    window._homeSongs = songs;
    if (view !== 'home' || token !== feedToken) return;
    if (songs.length) more += '<h2 class="sec">Músicas pra você</h2>'
      + '<div id="home-foryou">' + songs
        .map((x, i) => songRow(x, i)).join('') + '</div>';
  }
  more += rankedRow('Filmes em alta', movies, 24);
  more += rankedRow('Séries em alta', series, 24);
  if (mine.length) more += rowHtml('Minha lista', mine);
  more += rankedRow('Doramas e K-dramas', dor, 24);
  more += rankedRow('C-dramas', cdr, 24);
  el.insertAdjacentHTML('beforeend', more);
  bindCards(el);
  const fy = $('#home-foryou');
  if (fy && window._homeSongs) bindSongs(fy, window._homeSongs);
  armInfiniteFeed(el, token, 'home');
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
  localize(it, () => { if (view === 'home') drawHero(); });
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
  el.innerHTML = '<h2 class="sec">Lil Cine</h2><div class="chips">'
    + ['Dorama', 'C-drama', 'Terror', 'Comédia romântica',
       'Filme de ação', 'Anime', 'Romance', 'Suspense']
      .map(c => '<button class="chip">' + c + '</button>').join('')
    + '</div><div class="hero" id="hero" style="min-height:300px"></div>'
    + '<div class="loading">Carregando…</div>';
  el.querySelectorAll('.chip').forEach(c =>
    c.onclick = () => runSearch(c.textContent));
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
  }, 9000);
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
  el.innerHTML = '<h2 class="sec">Biblioteca</h2>'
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
  el.innerHTML = '<h2 class="sec">Downloads</h2>'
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
  faroeste: 'Western', documentario: 'Documentary' };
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
async function runSearch(rawQ) {
  const q = String(rawQ || '').trim();
  if (!q) return;
  $('#suggest').style.display = 'none';
  view = 'search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.remove('on'));
  const el = $('#view');
  el.innerHTML = '<h2 class="sec">Busca: ' + esc(q) + '</h2>'
    + '<div class="loading">Buscando…</div>';
  const nq = norm(q);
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
  const songJob = musicSearch(q).then(songs =>
    ['Músicas', songs, 'songs']);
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
  if (view !== 'search') return;
  const seen = new Set();
  let html = '<h2 class="sec">Busca: ' + esc(q) + '</h2>';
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
    if (fresh.length) { any = true; html += rowHtml(title, fresh); }
  });
  if (!any) html += '<p class="muted">Nada encontrado pra “'
    + esc(q) + '”. Tenta o nome em português ou o original.</p>';
  el.innerHTML = html;
  bindCards(el);
  songSections.forEach(songs =>
    bindSongs(el.querySelector('.search-songs'), songs));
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
    const o = await getJson(
      'https://v3-cinemeta.strem.io/meta/series/'
      + encodeURIComponent(metaId) + '.json', 15000);
    const vids = (o && o.meta && o.meta.videos) || [];
    detailEps = vids.map(v => ({
      season: v.season, episode: v.episode || v.number,
      name: v.name || '', thumb: v.thumbnail || '',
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
function addonList() {
  const out = [];
  const rd = String(P.get('rd_token', '') || '').trim();
  if (rd) out.push({ name: 'Torrentio/RD',
    base: 'https://torrentio.strem.fun/realdebrid=' + rd });
  const fromAccount = P.getJson('addons_v2', null);
  if (Array.isArray(fromAccount) && fromAccount.length) {
    fromAccount.filter(a => a && a.base && a.enabled !== false)
      .forEach(a => out.push({ name: a.name || 'Addon',
        base: String(a.base).replace(/\/manifest\.json$/, '')
          .replace(/\/+$/, ''),
        dubbedOnly: !!a.dubbedOnly }));
  } else {
    out.push(
      { name: 'King Cine', base: 'https://king-cine.onrender.com' },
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
      { name: 'MediaFusion',
        base: 'https://mediafusion.elfhosted.com' });
  }
  const extraRaw = String(P.get('extra_manifests', '')
    || P.get('pc_extra_addon', '') || '');
  extraRaw.split(/[\n,]/).map(s => s.trim()).filter(Boolean)
    .forEach((u, i) => out.push({ name: 'Addon extra' + (i ? ' ' + (i + 1) : ''),
      base: u.replace(/\/manifest\.json$/, '').replace(/\/+$/, '') }));
  const seen = new Set();
  return out.filter(a => !seen.has(a.base) && seen.add(a.base));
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
  if (view === 'home' || view === 'library' || view === 'cine')
    setView(view);
}

/* ---------- TV ao vivo ---------- */
const TV_LISTS = [
  ['Brasil', 'https://iptv-org.github.io/iptv/countries/br.m3u'],
  ['Samsung TV Plus Brasil', 'https://apsattv.com/ssungbra.m3u'],
  ['LG Channels', 'https://apsattv.com/lg.m3u'],
  ['Português', 'https://iptv-org.github.io/iptv/languages/por.m3u'],
];
let tvChannels = null;
function parseM3u(text, source) {
  const out = [];
  let name = '', logo = '', group = '';
  text.split('\n').forEach(line => {
    line = line.trim();
    if (line.startsWith('#EXTINF')) {
      name = line.slice(line.lastIndexOf(',') + 1).trim();
      logo = (line.match(/tvg-logo="([^"]*)"/) || [])[1] || '';
      group = (line.match(/group-title="([^"]*)"/) || [])[1] || '';
    } else if (/^https?:/.test(line) && name) {
      out.push({ name, logo, group, url: line, source });
      name = ''; logo = ''; group = '';
    }
  });
  return out;
}
async function renderTv(el) {
  el.innerHTML = '<h2 class="sec">TV ao vivo</h2>'
    + '<div class="loading">Carregando canais…</div>';
  if (!tvChannels) {
    const lists = await Promise.all(TV_LISTS.map(async ([label, url]) =>
      parseM3u(await getText(url, 25000), label)));
    const seen = new Set();
    tvChannels = lists.flat().filter(c => {
      const k = norm(c.name) + '|' + c.url;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
  }
  if (view !== 'tv') return;
  const favs = P.getJson('tv_favorites', []);
  const draw = q => {
    let items = tvChannels.filter(c =>
      !q || norm(c.name + ' ' + c.group).includes(norm(q)));
    items.sort((a, b) => (favs.includes(b.name) ? 1 : 0)
      - (favs.includes(a.name) ? 1 : 0));
    items = items.slice(0, 300);
    el.innerHTML = '<h2 class="sec">TV ao vivo · '
      + tvChannels.length + ' canais</h2>'
      + '<div class="chan-grid">' + items.map(c =>
        '<div class="chan" data-name="' + esc(c.name) + '">'
        + (c.logo ? '<img loading="lazy" src="' + esc(c.logo)
          + '" alt="" onerror="this.remove()">' : '')
        + '<div><div class="ct">' + esc(c.name) + '</div>'
        + '<div class="cs">' + esc(c.group || c.source)
        + '</div></div>'
        + '<button class="round-btn' + (favs.includes(c.name) ? ' on' : '')
        + '" data-fav="1" title="Favoritar" style="margin-left:auto">'
        + icon(favs.includes(c.name) ? 'heartFill' : 'heart')
        + '</button></div>').join('') + '</div>'
      + (items.length ? '' : '<p class="muted">Nenhum canal '
        + 'com esse nome.</p>');
    el.querySelectorAll('.chan').forEach(ch => {
      const c = tvChannels.find(x => x.name === ch.dataset.name);
      ch.onclick = e => {
        if (e.target.closest('[data-fav]')) {
          let f = P.getJson('tv_favorites', []);
          f = f.includes(c.name) ? f.filter(x => x !== c.name)
            : f.concat(c.name);
          P.set('tv_favorites', f);
          renderTv(el);
          return;
        }
        playCtx = { it: null, title: c.name, sources: [{
          url: c.url, origin: c.source, label: c.name }],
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
    + '" data-i="' + i + '"><img loading="lazy" src="'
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
  root.querySelectorAll('.song').forEach(row => {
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
async function renderMusic(el) {
  const token = ++feedToken;
  musicFeedSongs = []; musicFeedSeen = new Set();
  musicSeedAt = 0;
  const taste = activeTaste();
  const chips = [...new Set(R.topKeys(taste.artists, 3)
    .concat(R.topKeys(taste.terms, 3),
      ['Hits Brasil', 'Trap brasileiro', 'Funk', 'Sertanejo',
       'Pop internacional', 'Pagode', 'Rock clássico']))]
    .slice(0, 10);
  el.innerHTML = '<h2 class="sec">Música</h2><div class="chips">'
    + chips.map(c => '<button class="chip">' + esc(c)
      + '</button>').join('')
    + '</div><div id="music-out"><div class="loading">'
    + 'Carregando…</div></div>';
  el.querySelectorAll('.chip').forEach(c =>
    c.onclick = () => musicInto(c.textContent));
  const liked = likedSongs();
  const forYou = await musicForYou(20, musicFeedSeen);
  if (view !== 'music' || token !== feedToken) return;
  forYou.forEach(s => musicFeedSeen.add(s.id));
  let html = '';
  if (forYou.length) {
    html += '<h2 class="sec">Feito pra você</h2>'
      + '<div id="music-foryou">' + forYou
        .map((s, i) => songRow(s, i)).join('') + '</div>';
  }
  const topArtist = R.topKeys(taste.artists, 1)[0];
  if (topArtist) {
    const seed = musicSeeds().find(s =>
      norm(R.cleanArtist(s.artist)) === norm(topArtist));
    if (seed) {
      const more = R.rankSongs(await radioOf(seed), taste,
        { seen: musicFeedSeen, limit: 12 });
      if (view !== 'music' || token !== feedToken) return;
      if (more.length) {
        html += '<h2 class="sec">Porque você ouve '
          + esc(topArtist) + '</h2><div id="music-because">'
          + more.map((s, i) => songRow(s, i)).join('') + '</div>';
        window._musicBecause = more;
      }
    }
  }
  if (liked.length)
    html += '<h2 class="sec">Curtidas</h2><div id="music-liked">'
      + liked.slice(0, 20).map((s, i) => songRow(s, i)).join('')
      + '</div>';
  html += '<h2 class="sec">Descobertas pra você</h2>'
    + '<div id="music-feed"></div>'
    + '<div id="music-more" class="loading">Continue rolando '
    + 'pra descobrir mais</div>';
  $('#music-out').innerHTML = html;
  bindSongs($('#music-foryou'), forYou);
  if (window._musicBecause)
    bindSongs($('#music-because'), window._musicBecause);
  bindSongs($('#music-liked'), liked.slice(0, 20));
  const check = () => {
    if (view !== 'music' || token !== feedToken) return;
    const sentinel = $('#music-more');
    if (!sentinel) return;
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 900)
      loadMoreMusic(token).then(check);
  };
  el.onscroll = check;
  check();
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
    const at = musicFeedSongs.length;
    musicFeedSongs = musicFeedSongs.concat(ranked);
    feed.insertAdjacentHTML('beforeend',
      ranked.map((s, i) => songRow(s, at + i)).join(''));
    bindSongs(feed, musicFeedSongs);
    sentinel.textContent = 'Continue rolando pra descobrir mais';
  } finally { musicFeedLoading = false; }
}
async function musicInto(q) {
  const out = $('#music-out');
  if (!out) return;
  out.innerHTML = '<div class="loading">Buscando “' + esc(q)
    + '”…</div>';
  const songs = R.rankSongs(await musicSearch(q), activeTaste(),
    { limit: 30 });
  if (!$('#music-out')) return;
  out.innerHTML = '<h2 class="sec">' + esc(q) + '</h2>'
    + (songs.length ? songs.map((s, i) => songRow(s, i)).join('')
      : '<p class="muted">Nada encontrado.</p>');
  bindSongs(out, songs);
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
    if (added) saveQueueState();
  } finally { queueBusy = false; }
}
function saveQueueState() {
  const from = Math.max(0, queueAt - 5);
  const slice = queue.slice(from, from + 80)
    .map(s => window.LilData.songJson(s));
  const a = audio();
  P.set('queue_state', slice);
  P.set('queue_index', queueAt - from);
  P.set('queue_pos', Math.floor((a.currentTime || 0) * 1000), 'l');
  P.set('queue_song_id', currentSong() ? currentSong().id : '');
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
    showMusicBar(s);
  }
}
let queueResumeSec = 0;
function playQueue(songs, at, mode) {
  queue = songs.slice();
  queueAt = at;
  queueMode = mode || 'radio';
  playSong();
}
const proxyUrl = cand => 'lhmedia://s/?u='
  + encodeURIComponent(cand.url)
  + (cand.ua ? '&ua=' + encodeURIComponent(cand.ua) : '');
let resolveCache = {};
async function resolveSong(s) {
  if (resolveCache[s.id]) return resolveCache[s.id];
  const dl = downloadedEntry('music', s.id);
  const res = await window.lilhub.ytmResolve(s.id);
  if (dl) res.audio.unshift({ url: dl.url, label: 'offline',
    direct: true });
  resolveCache[s.id] = res;
  setTimeout(() => { delete resolveCache[s.id]; }, 30 * 60 * 1000);
  return res;
}
let playGen = 0;
async function playSong(opts) {
  opts = opts || {};
  const s = currentSong();
  if (!s) return;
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
  const res = await resolveSong(s);
  if (gen !== playGen) return;
  let tried = 0;
  const tryCand = () => {
    if (gen !== playGen) return;
    const cand = res.audio[tried++];
    if (!cand) {
      toast('Não tocou agora, pulando…');
      setTimeout(() => nextSong(true), 500);
      return;
    }
    a.src = cand.direct ? cand.url : proxyUrl(cand);
    a.volume = volumeLevel;
    const onMeta = () => {
      a.removeEventListener('loadedmetadata', onMeta);
      if (queueResumeSec > 5 && a.duration > queueResumeSec + 10)
        a.currentTime = queueResumeSec;
      queueResumeSec = 0;
    };
    a.addEventListener('loadedmetadata', onMeta);
    a.play().catch(() => tryCand());
  };
  a.onerror = () => { if (gen === playGen) tryCand(); };
  tryCand();
  saveQueueState();
  fillQueue();
  updateMusicUi();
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
  audios().forEach(a => a.pause());
  updateMusicUi();
}
function toggleMusicPlay() {
  const a = audio();
  if (!currentSong()) return;
  ensureEq();
  if (a.paused) {
    if (!a.src) playSong();
    else a.play().catch(() => {});
  } else a.pause();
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
  playSong();
  if (onlyClips) setTimeout(() => setClipMode(true), 600);
}
function prevSong() {
  const a = audio();
  if (a.currentTime > 4) { a.currentTime = 0; return; }
  if (queueAt > 0) { queueAt--; playSong(); }
}
function updateMusicUi() {
  const s = currentSong();
  const a = audio();
  $('#mb-play').innerHTML = icon(a.paused ? 'play' : 'pause');
  $('#mb-like').innerHTML = icon(s && isLiked(s)
    ? 'heartFill' : 'heart');
  $('#mb-like').classList.toggle('on', !!(s && isLiked(s)));
  document.querySelectorAll('.song').forEach(row => {
    const st = row.querySelector('.st');
    row.classList.toggle('playing',
      !!(s && st && st.textContent === s.title));
  });
  const npPlay = $('#np-play');
  if (npPlay) npPlay.innerHTML = icon(a.paused ? 'play' : 'pause');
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
  let tried = 0;
  const startNext = () => {
    const cand = res.audio[tried++];
    if (!cand) { crossfading = false; return; }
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
    }).catch(() => startNext());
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
    $('#ac-logout').onclick = () => confirmModal('Sair da conta?',
      'Antes de sair, o app guarda tudo na sua conta. Depois, '
      + 'limpa este PC (downloads inclusive). Ao entrar de novo, '
      + 'suas coisas voltam.', 'Guardar e sair', async () => {
        pauseMusic();
        closePlayer();
        if (await window.Account.logout()) {
          drawProfileChip();
          setView('home');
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
      playSong();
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
  const addons = addonList();
  const accountAddons = P.getJson('addons_v2', null);
  const dlSongs = downloadIndex('music').length;
  const dlMovies = downloadIndex('movie').length;
  el.innerHTML = '<h2 class="sec">Ajustes</h2>'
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
    + '<div class="set-row"><h3>Addons e fontes</h3><p>Fontes '
    + 'dubladas PT-BR vêm embutidas. Espanhol é recusado sempre. '
    + 'Token e addon pessoal, quando você está logado, ficam '
    + 'guardados só na sua conta, igual no Android.</p>'
    + (Array.isArray(accountAddons) && accountAddons.length
      ? accountAddons.map((a, i) =>
        '<div class="set-line"><div class="grow"><b>'
        + esc(a.name || 'Addon') + '</b><p>' + esc(a.base || '')
        + '</p></div><button class="switch'
        + (a.enabled !== false ? ' on' : '')
        + '" data-addon="' + i + '"></button></div>').join('')
      : addons.map(a => '<div class="set-line"><div class="grow"><b>'
        + esc(a.name) + '</b><p>Embutido</p></div></div>').join(''))
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Real-Debrid (token)</label>'
    + '<input type="text" id="set-rd" placeholder="Cole seu token" '
    + 'value="' + esc(P.get('rd_token', '')) + '">'
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Addon extra (link do manifest)</label>'
    + '<input type="text" id="set-extra" '
    + 'placeholder="https://…/manifest.json" value="'
    + esc(P.get('pc_extra_addon', '')) + '">'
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
      P.set('addons_v2', list);
      b.classList.toggle('on', a.enabled);
    };
  });
  $('#set-sources').onclick = () => {
    P.set('rd_token', $('#set-rd').value.trim());
    P.set('pc_extra_addon', $('#set-extra').value.trim());
    toast('Fontes salvas.');
  };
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
  hideSuggest();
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
  const search = $('#search');
  search.oninput = () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => showSuggest(search.value.trim()),
      180);
  };
  search.onkeydown = e => {
    if (e.key === 'Enter') submitSearch(search.value);
    else if (e.key === 'Escape') { hideSuggest(); search.blur(); }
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
      if (!$('#modal').classList.contains('hidden')) {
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
  });
}
function onRemoteApplied() {
  drawProfileChip();
  drawAccountChip(window.Account.state());
  if (!currentSong()) restoreQueueState();
  updateMusicUi();
  if (['home', 'cine', 'library', 'downloads', 'settings']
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
  setView('home');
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
