'use strict';
/* YouTube Music sem login (cliente WEB_REMIX), igual ao Android:
   busca de musicas que entende termo parcial, radio RDAMVM da
   semente (a fila do autoplay) e sugestoes conforme digita.
   Resolucao de stream em corrida (stream-race.js): VISIONOS,
   Invidious e IOS/ANDROID largam juntos, o primeiro stream
   util toca e a busca por qualidade/confianca melhor continua
   em segundo plano. Roda no processo principal pra poder
   mandar Origin/Referer/User-Agent. Metrica/saude sem dado
   pessoal: so fonte, classe de rede, tempo e tipo de falha. */
const SR = require('./stream-race');
const F = require('./features');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 '
  + 'Safari/537.36';
const INVIDIOUS = ['https://yt.chocolatemoo53.com'];
const CLIENTS = {
  VISIONOS: ['VISIONOS', '1.02',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) '
    + 'AppleWebKit/605.1.15 (KHTML, like Gecko) '
    + 'Version/26.0 Safari/605.1.15', '101',
    { deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
      osName: 'visionOS', osVersion: '26.5.23O471',
      clientScreen: 'WATCH' }],
  IOS: ['IOS', '20.11.6',
    'com.google.ios.youtube/20.11.6 (iPhone16,2; U; CPU iPhone '
    + 'OS 18_3_2 like Mac OS X)', '5',
    { deviceMake: 'Apple', deviceModel: 'iPhone16,2',
      osName: 'iPhone', osVersion: '18.3.2.22D82' }],
  ANDROID: ['ANDROID', '20.11.6',
    'com.google.android.youtube/20.11.6 (Linux; U; '
    + 'Android 14) gzip', '3', { androidSdkVersion: 34 }],
};

function clean(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}
function parseClock(s) {
  const m = String(s || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
function runsText(o) {
  if (!o) return '';
  if (Array.isArray(o.runs))
    return clean(o.runs.map(r => r.text || '').join(''));
  return clean(o.simpleText || '');
}
function collect(node, key, rows, cont) {
  if (Array.isArray(node)) {
    node.forEach(n => collect(n, key, rows, cont));
  } else if (node && typeof node === 'object') {
    if (node[key]) rows.push(node[key]);
    if (cont && node.nextRadioContinuationData
        && node.nextRadioContinuationData.continuation)
      cont[0] = node.nextRadioContinuationData.continuation;
    Object.values(node).forEach(n => collect(n, key, rows, cont));
  }
}
function thumbOf(row) {
  const t = row.thumbnail || {};
  const list = (t.musicThumbnailRenderer
    && t.musicThumbnailRenderer.thumbnail
    && t.musicThumbnailRenderer.thumbnail.thumbnails)
    || (t.thumbnails) || [];
  /* Maior do metadado (nao a ultima) ja subida pra 544:
     lista/card nitidos sem decodificar maxres em tudo. */
  return F.coverFromThumbs(list, 544);
}
function parseSearchRow(row) {
  let id = (row.playlistItemData || {}).videoId || '';
  if (!id) {
    const nav = row.navigationEndpoint || {};
    id = (nav.watchEndpoint || {}).videoId || '';
  }
  if (!id || id.length !== 11) return null;
  const cols = row.flexColumns || [];
  if (!cols.length) return null;
  const colText = i => {
    const c = cols[i] || {};
    const r = c.musicResponsiveListItemFlexColumnRenderer || {};
    return runsText(r.text);
  };
  const song = { id, title: colText(0), artist: '', album: '',
    albumId: '', artistId: '', image: '', enc: '', duration: 0,
    source: 'yt' };
  if (!song.title) return null;
  colText(1).split('•').forEach(part => {
    const p = clean(part.replace(/\u00a0/g, ' '));
    if (!p) return;
    const dur = parseClock(p);
    if (dur > 0 && p.includes(':')) song.duration = dur;
    else if (!song.artist) song.artist = p;
    else if (!song.album) song.album = p;
  });
  if (song.duration <= 0 || song.duration > 900) return null;
  const col1 = (cols[1] || {}).musicResponsiveListItemFlexColumnRenderer;
  const runs = col1 && col1.text && col1.text.runs;
  if (Array.isArray(runs)) for (const r of runs) {
    const b = r.navigationEndpoint
      && r.navigationEndpoint.browseEndpoint;
    if (!b || !b.browseId) continue;
    if (b.browseId.startsWith('UC') && !song.artistId)
      song.artistId = b.browseId;
    else if (b.browseId.startsWith('MPRE') && !song.albumId)
      song.albumId = b.browseId;
  }
  song.image = thumbOf(row)
    || 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  return song;
}
function parseRadioRow(row, anchorTitle) {
  const id = row.videoId || '';
  if (!id || id.length !== 11) return null;
  const song = { id, title: runsText(row.title), artist: '',
    album: '', albumId: '', artistId: '', image: '', enc: '',
    duration: parseClock(runsText(row.lengthText)), source: 'yt',
    queueReason: anchorTitle ? 'Parecida com ' + anchorTitle : '' };
  if (!song.title) return null;
  const sb = row.shortBylineText || {};
  (sb.runs || []).forEach((r, i) => {
    const t = clean(r.text);
    if (!t) return;
    if (i === 0) song.artist = t;
    else if (/^\d{4}$/.test(t)) song.year = Number(t);
    else if (!song.album) song.album = t;
  });
  const lb = row.longBylineText || {};
  const lruns = lb.runs || [];
  if (lruns.length && !song.artist)
    song.artist = clean(lruns[0].text);
  /* Album clicavel tambem no radio/fila: MPRE pode vir no
     shortByline ou no longByline, com o nome no mesmo run.
     Sem isso a faixa chegava sem album e o player chamava
     de Single. */
  [...(sb.runs || []), ...lruns].forEach(r => {
    const b = r.navigationEndpoint
      && r.navigationEndpoint.browseEndpoint;
    if (!b || !b.browseId) return;
    if (b.browseId.startsWith('UC') && !song.artistId)
      song.artistId = b.browseId;
    else if (b.browseId.startsWith('MPRE')) {
      if (!song.albumId) song.albumId = b.browseId;
      const t = clean(r.text);
      if (t && !/^\d{4}$/.test(t)) song.album = t;
    }
  });
  song.image = thumbOf(row)
    || 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  return song;
}

/* Busca com filtro Album (params proprios): cada linha e um
   album/single/EP clicavel (browseId MPRE...), com artista e
   ano na segunda coluna. Sem isso pesquisar o nome do album
   so achava faixas soltas. */
function parseAlbumSearchRow(row) {
  const nav = row.navigationEndpoint || {};
  const browse = nav.browseEndpoint || {};
  const browseId = browse.browseId || '';
  if (!browseId.startsWith('MPRE')) return null;
  const cols = row.flexColumns || [];
  const col = i => {
    const r = (cols[i] || {})
      .musicResponsiveListItemFlexColumnRenderer || {};
    return { text: runsText(r.text),
      runs: (r.text && r.text.runs) || [] };
  };
  const title = col(0).text;
  if (!title) return null;
  let type = '', artist = '', artistId = '', year = '';
  col(1).runs.forEach(r => {
    const t = clean(r.text);
    if (!t || t === '•') return;
    const b = r.navigationEndpoint
      && r.navigationEndpoint.browseEndpoint;
    if (b && b.browseId && b.browseId.startsWith('UC')) {
      if (!artist) { artist = t; artistId = b.browseId; }
      else artist += ' e ' + t;
    } else if (/^\d{4}$/.test(t)) year = t;
    else if (!type) type = t;
    else if (artist) artist += ' ' + t;
  });
  const subtitle = [type || 'Álbum', artist, year]
    .filter(Boolean).join(' • ');
  return { title, subtitle, image: thumbOf(row), browseId,
    params: browse.params || '', videoId: '', kind: 'album',
    type: type || 'Álbum', artist, artistId, year };
}
/* Busca com filtro Playlist: linha responsiva (VLPL...) ou
   item de prateleira. Lista privada da conta (WL/LM) e radio
   (RD...) nao entram: sem login nao abrem e nao sao playlist
   publica pra recomendar/salvar. */
function playlistBrowseOk(browseId) {
  const id = String(browseId || '');
  return /^VL[A-Za-z0-9_-]{8,}$/.test(id)
    && !/^VL(WL|LM|RD)/.test(id);
}
function parsePlaylistSearchRow(row) {
  const nav = row.navigationEndpoint || {};
  const browse = nav.browseEndpoint || {};
  const browseId = browse.browseId || '';
  if (!playlistBrowseOk(browseId)) return null;
  const cols = row.flexColumns || [];
  const col = i => {
    const r = (cols[i] || {})
      .musicResponsiveListItemFlexColumnRenderer || {};
    return { text: runsText(r.text),
      runs: (r.text && r.text.runs) || [] };
  };
  const title = col(0).text;
  if (!title) return null;
  let author = '', count = '';
  col(1).text.split('\u2022').map(clean).forEach(part => {
    if (!part || /^playlist$/i.test(part)) return;
    if (/\d/.test(part)
        && /(musica|faixa|video|song|track)/i.test(
          normTitle(part))) count = part;
    else if (!author) author = part;
    else if (!count) count = part;
  });
  const subtitle = ['Playlist', author, count]
    .filter(Boolean).join(' \u2022 ');
  return { title, subtitle, image: thumbOf(row), browseId,
    params: browse.params || '', videoId: '',
    kind: 'playlist', type: 'Playlist', artist: author,
    artistId: '', year: '', count };
}
function parsePlaylistSearch(o, n) {
  if (!o) return [];
  const rows = [], two = [];
  collect(o, 'musicResponsiveListItemRenderer', rows, null);
  collect(o, 'musicTwoRowItemRenderer', two, null);
  const seen = new Set(), titles = new Set(), out = [];
  const push = item => {
    if (!item || out.length >= (n || 20)) return;
    const tk = normTitle(item.title);
    if (seen.has(item.browseId) || titles.has(tk)) return;
    seen.add(item.browseId); titles.add(tk); out.push(item);
  };
  rows.forEach(row => push(parsePlaylistSearchRow(row)));
  two.forEach(item => {
    const it = parseTwoRow(item);
    if (it && it.kind === 'playlist'
        && playlistBrowseOk(it.browseId))
      push(Object.assign({}, it, { type: 'Playlist',
        artist: '', artistId: '', year: '', count: '',
        subtitle: it.subtitle || 'Playlist' }));
  });
  return out;
}
function parseAlbumSearch(o, n) {
  if (!o) return [];
  const rows = [];
  collect(o, 'musicResponsiveListItemRenderer', rows, null);
  const seen = new Set(), out = [];
  for (const row of rows) {
    if (out.length >= (n || 20)) break;
    const a = parseAlbumSearchRow(row);
    if (a && !seen.has(a.browseId)) {
      seen.add(a.browseId); out.push(a);
    }
  }
  return out;
}

function searchContinuation(o) {
  let token = '';
  const walk = node => {
    if (token || !node || typeof node !== 'object') return;
    const next = node.nextContinuationData;
    if (next && next.continuation) {
      token = String(next.continuation); return;
    }
    Object.values(node).forEach(walk);
  };
  walk(o);
  return token;
}
function mergeAlbums(base, extra, n) {
  const seen = new Set(), out = [];
  (base || []).concat(extra || []).forEach(a => {
    if (!a || !a.browseId || seen.has(a.browseId)
        || out.length >= (n || 20)) return;
    seen.add(a.browseId); out.push(a);
  });
  return out;
}

/* ---------- pagina de artista / album / playlist (browse) ----
   Mesmo WEB_REMIX sem login. Artista: header imersivo + Top
   musicas (com "Tocou X vezes") + prateleiras de albuns,
   singles, playlists com participacao e artistas parecidos +
   Sobre (historia). Album/playlist: header responsivo + faixas.
   Discografia completa: MPAD<UC...> com params da prateleira. */
function normTitle(s) {
  return clean(s).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
function bigThumb(node) {
  const t = (node && node.thumbnail) || node || {};
  const list = (t.musicThumbnailRenderer
    && t.musicThumbnailRenderer.thumbnail
    && t.musicThumbnailRenderer.thumbnail.thumbnails)
    || t.thumbnails || [];
  return F.coverFromThumbs(list, 1200);
}
function sectionsOf(o) {
  const c = (o && o.contents) || {};
  const root = c.singleColumnBrowseResultsRenderer
    || c.twoColumnBrowseResultsRenderer || {};
  const tabs = root.tabs || [];
  const tab = tabs[0] && tabs[0].tabRenderer;
  const secs = tab && tab.content
    && tab.content.sectionListRenderer
    && tab.content.sectionListRenderer.contents;
  return Array.isArray(secs) ? secs : [];
}
/* Album: header na coluna principal, faixas e prateleira
   relacionada ("Outras versoes"/"Mais de X") na secundaria. */
function allSectionsOf(o) {
  const c = (o && o.contents) || {};
  const root = c.twoColumnBrowseResultsRenderer || {};
  const sec = root.secondaryContents
    && root.secondaryContents.sectionListRenderer
    && root.secondaryContents.sectionListRenderer.contents;
  return sectionsOf(o).concat(Array.isArray(sec) ? sec : []);
}
function parseBrowseRow(row, fallbackArtist) {
  let id = (row.playlistItemData || {}).videoId || '';
  if (!id) {
    const nav = row.navigationEndpoint || {};
    id = (nav.watchEndpoint || {}).videoId || '';
  }
  if (!id || id.length !== 11) return null;
  const cols = row.flexColumns || [];
  const col = i => {
    const r = (cols[i] || {})
      .musicResponsiveListItemFlexColumnRenderer || {};
    return { text: runsText(r.text),
      runs: (r.text && r.text.runs) || [] };
  };
  const song = { id, title: col(0).text, artist: '',
    album: '', albumId: '', artistId: '', image: '', enc: '',
    duration: 0, source: 'yt', plays: '' };
  if (!song.title) return null;
  for (let i = 1; i < cols.length; i++) {
    const { text, runs } = col(i);
    if (!text) continue;
    if (/^tocou\s/i.test(text) || /vezes$/i.test(text)) {
      song.plays = clean(text.replace(/^tocou\s+/i, '')
        .replace(/\s*vezes$/i, ''));
      continue;
    }
    if (!song.artist) {
      song.artist = text;
      for (const r of runs) {
        const b = r.navigationEndpoint
          && r.navigationEndpoint.browseEndpoint;
        if (b && b.browseId && b.browseId.startsWith('UC')) {
          song.artistId = b.browseId; break;
        }
      }
    } else if (!song.album) {
      song.album = text;
      for (const r of runs) {
        const b = r.navigationEndpoint
          && r.navigationEndpoint.browseEndpoint;
        if (b && b.browseId) { song.albumId = b.browseId; break; }
      }
    }
  }
  if (!song.artist && fallbackArtist) song.artist = fallbackArtist;
  (row.fixedColumns || []).forEach(f => {
    const r = f.musicResponsiveListItemFixedColumnRenderer || {};
    const dur = parseClock(runsText(r.text));
    if (dur > 0) song.duration = dur;
  });
  song.image = thumbOf(row)
    || 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
  return song;
}
function parseTwoRow(item) {
  if (!item) return null;
  const nav = item.navigationEndpoint || {};
  const browse = nav.browseEndpoint || {};
  const browseId = browse.browseId || '';
  const videoId = (nav.watchEndpoint || {}).videoId || '';
  const title = runsText(item.title);
  if (!title || (!browseId && !videoId)) return null;
  let kind = 'video';
  if (browseId.startsWith('MPRE')) kind = 'album';
  else if (browseId.startsWith('VL')) kind = 'playlist';
  else if (browseId.startsWith('UC')) kind = 'artist';
  else if (browseId) kind = 'browse';
  return { title, subtitle: runsText(item.subtitle),
    image: bigThumb(item.thumbnailRenderer), browseId,
    params: browse.params || '', videoId, kind };
}
function carouselItems(sec) {
  return ((sec && sec.contents) || [])
    .map(c => parseTwoRow(c.musicTwoRowItemRenderer))
    .filter(Boolean);
}
function carouselMore(sec) {
  const head = sec && sec.header
    && sec.header.musicCarouselShelfBasicHeaderRenderer;
  const btn = head && head.moreContentButton
    && head.moreContentButton.buttonRenderer;
  const b = btn && btn.navigationEndpoint
    && btn.navigationEndpoint.browseEndpoint;
  return b && b.browseId
    ? { browseId: b.browseId, params: b.params || '' } : null;
}
function parseArtistPage(o, browseId) {
  if (!o) return null;
  const head = (o.header || {}).musicImmersiveHeaderRenderer
    || (o.header || {}).musicHeaderRenderer || {};
  const sub = head.subscriptionButton
    && head.subscriptionButton.subscribeButtonRenderer;
  const page = { id: browseId || '', name: runsText(head.title),
    image: bigThumb(head.thumbnail),
    subs: sub ? runsText(sub.subscriberCountText) : '',
    views: '', about: clean(runsText(head.description)
      .replace(/\n?De Wikipedia[\s\S]*$/i, '')),
    top: [], albums: [], albumsMore: null,
    singles: [], singlesMore: null, playlists: [], related: [] };
  sectionsOf(o).forEach(s => {
    if (s.musicShelfRenderer) {
      const shelf = s.musicShelfRenderer;
      const songs = (shelf.contents || [])
        .map(c => parseBrowseRow(
          c.musicResponsiveListItemRenderer, page.name))
        .filter(Boolean);
      if (songs.length && !page.top.length) page.top = songs;
      return;
    }
    if (s.musicDescriptionShelfRenderer) {
      const d = s.musicDescriptionShelfRenderer;
      if (!page.about)
        page.about = clean(runsText(d.description)
          .replace(/\n?De Wikipedia[\s\S]*$/i, ''));
      const views = runsText(d.subheader);
      if (views) page.views = views;
      return;
    }
    const car = s.musicCarouselShelfRenderer;
    if (!car) return;
    const head2 = car.header
      && car.header.musicCarouselShelfBasicHeaderRenderer;
    const title = normTitle(head2 && runsText(head2.title));
    const items = carouselItems(car);
    if (!items.length) return;
    if (title.startsWith('albun') || title.startsWith('album')) {
      page.albums = items; page.albumsMore = carouselMore(car);
    } else if (title.startsWith('single')) {
      page.singles = items; page.singlesMore = carouselMore(car);
    } else if (title.startsWith('incluido')
        || title.startsWith('playlists de')) {
      const seen = new Set(page.playlists.map(p => p.browseId));
      items.forEach(it => {
        if (it.kind === 'playlist' && !seen.has(it.browseId))
          page.playlists.push(it);
      });
    } else if (title.includes('fas tambem')
        || title.includes('tambem podem gostar')
        || title.includes('parecidos')) {
      page.related = items.filter(it => it.kind === 'artist');
    }
    /* Videos / apresentacoes ao vivo ficam fora: a pagina e
       de musica (populares, albuns, playlists, parecidos). */
  });
  if (!page.name && !page.top.length) return null;
  return page;
}
function parseCollectionPage(o, browseId) {
  if (!o) return null;
  const page = { id: browseId || '', title: '', subtitle: '',
    detail: '', image: '', songs: [], artist: '', artistId: '',
    artistImage: '', year: '', type: '', description: '',
    related: [], totalDuration: 0 };
  allSectionsOf(o).forEach(s => {
    const h = s.musicResponsiveHeaderRenderer;
    if (h && !page.title) {
      page.title = runsText(h.title);
      page.subtitle = runsText(h.subtitle);
      page.detail = runsText(h.secondSubtitle);
      page.image = bigThumb(h.thumbnail);
      page.description = clean(runsText(h.description));
      /* Artista do album vem no strapline (com browseId UC...);
         o subtitulo e so "Album - ano". */
      const strap = h.straplineTextOne;
      page.artist = runsText(strap);
      ((strap && strap.runs) || []).forEach(r => {
        const b = r.navigationEndpoint
          && r.navigationEndpoint.browseEndpoint;
        if (b && b.browseId && b.browseId.startsWith('UC')
            && !page.artistId) page.artistId = b.browseId;
      });
      page.artistImage = bigThumb(h.straplineThumbnail);
      page.subtitle.split('•').map(clean).forEach(part => {
        if (/^\d{4}$/.test(part)) page.year = part;
        else if (part && !page.type) page.type = part;
        else if (part && !page.artist) page.artist = part;
      });
      return;
    }
    if (s.musicDescriptionShelfRenderer && !page.description) {
      page.description = clean(runsText(
        s.musicDescriptionShelfRenderer.description));
      return;
    }
    const car = s.musicCarouselShelfRenderer;
    if (car) {
      const head = car.header
        && car.header.musicCarouselShelfBasicHeaderRenderer;
      const items = carouselItems(car)
        .filter(it => it.browseId !== browseId);
      if (items.length)
        page.related.push({ title: runsText(head && head.title)
          || 'Relacionados', items });
      return;
    }
    const shelf = s.musicShelfRenderer;
    if (shelf) {
      const artist = page.artist || page.subtitle.split('•')
        .map(clean)
        .filter(p => p && !/^(album|single|ep|playlist|\d{4})$/i
          .test(normTitle(p)))[0] || '';
      (shelf.contents || []).forEach(c => {
        const song = parseBrowseRow(
          c.musicResponsiveListItemRenderer, artist);
        if (song && !page.songs.some(x => x.id === song.id))
          page.songs.push(song);
      });
    }
  });
  /* Album/playlist grande pode vir na coluna secundaria. */
  if (!page.songs.length) {
    const rows = [];
    collect(o, 'musicResponsiveListItemRenderer', rows, null);
    rows.forEach(r => {
      const song = parseBrowseRow(r, page.artist);
      if (song && !page.songs.some(x => x.id === song.id))
        page.songs.push(song);
    });
  }
  if (!page.title && !page.songs.length) return null;
  if (page.songs.length && !page.image)
    page.image = page.songs[0].image;
  const isAlbum = /^(album|single|ep)\b/
    .test(normTitle(page.subtitle))
    || String(browseId || '').startsWith('MPRE');
  /* Faixa de album nao traz capa nem artista proprios: usa os
     do album (melhor que miniatura do video / campo vazio). */
  page.songs.forEach(song => {
    if (isAlbum && page.image) song.image = page.image;
    if (!song.artist && page.artist) song.artist = page.artist;
    if (!song.artistId && page.artistId)
      song.artistId = page.artistId;
    if (isAlbum && page.title && !song.album)
      song.album = page.title;
    if (isAlbum && browseId && !song.albumId)
      song.albumId = browseId;
  });
  page.totalDuration = page.songs
    .reduce((sum, song) => sum + (song.duration || 0), 0);
  return page;
}
function parseDiscography(o) {
  const items = [];
  const walk = node => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      if (node.musicTwoRowItemRenderer) {
        const it = parseTwoRow(node.musicTwoRowItemRenderer);
        if (it && !items.some(x => x.browseId === it.browseId))
          items.push(it);
      }
      Object.values(node).forEach(walk);
    }
  };
  walk(o);
  return items;
}

class Ytm {
  constructor(fetchFn) {
    this.fetch = fetchFn || ((...a) => fetch(...a));
    this.radioContinuation = '';
    this.radioSeedId = '';
    this.health = SR.createHealth();
    this.metrics = SR.createMetrics();
    this.visitorData = '';
    this.visitorAt = 0;
    this.lastVideoId = '';
    this.prewarmAt = 0;
    this.raceJobs = new Map();
  }
  async post(path, body, ms) {
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), ms || 12000);
    try {
      const r = await this.fetch(
        'https://music.youtube.com/youtubei/v1/' + path
        + (path.includes('?') ? '&' : '?')
        + 'prettyPrint=false', {
          method: 'POST', signal: c.signal,
          headers: { 'Content-Type': 'application/json',
            'User-Agent': UA, Origin: 'https://music.youtube.com',
            Referer: 'https://music.youtube.com/',
            'X-YouTube-Client-Name': '67',
            'X-YouTube-Client-Version': '1.20251201.01.00' },
          body: JSON.stringify(body),
        });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; } finally { clearTimeout(to); }
  }
  context() {
    return { client: { clientName: 'WEB_REMIX',
      clientVersion: '1.20251201.01.00', hl: 'pt', gl: 'BR' } };
  }
  async searchSongs(q, n) {
    const o = await this.post('search', {
      context: this.context(), query: q,
      params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==',
    }, 8000);
    if (!o) return [];
    const rows = [];
    collect(o, 'musicResponsiveListItemRenderer', rows, null);
    const seen = new Set(), out = [];
    for (const row of rows) {
      if (out.length >= (n || 30)) break;
      const s = parseSearchRow(row);
      if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); }
    }
    return out;
  }
  async searchAlbums(q, n) {
    const want = Math.max(1, Math.min(60, Number(n) || 20));
    const params = 'EgWKAQIYAWoKEAkQBRAKEAMQBA==';
    let o = await this.post('search', {
      context: this.context(), query: q, params,
    }, 8000);
    let out = parseAlbumSearch(o, want);
    /* Nome de album: pagina seguinte traz os homonimos que
       a primeira corta. So quando quem chamou pediu lista
       maior (busca), nao nas fileiras da home. */
    let guard = 0;
    while (out.length < want && guard++ < 2) {
      const token = searchContinuation(o);
      if (!token) break;
      o = await this.post('search?continuation='
        + encodeURIComponent(token), {
          context: this.context(),
        }, 8000);
      if (!o) break;
      const before = out.length;
      out = mergeAlbums(out, parseAlbumSearch(o, want), want);
      if (out.length === before) break;
    }
    /* Sem titulo exato, "nome album" costuma revelar o
       album famoso que a busca generica enterrou. */
    const qk = F.albumTitleKey(q);
    const hasExact = out.some(a =>
      F.albumTitleKey(a.title) === qk);
    if (!hasExact && want >= 30
        && !/\balbum\b/i.test(String(q || ''))) {
      const extra = await this.post('search', {
        context: this.context(), query: q + ' album', params,
      }, 8000);
      out = mergeAlbums(out, parseAlbumSearch(extra, want),
        want);
    }
    return out;
  }
  async searchPlaylists(q, n) {
    const o = await this.post('search', {
      context: this.context(), query: q,
      params: 'EgWKAQIoAWoKEAkQBRAKEAMQBA==',
    }, 8000);
    return parsePlaylistSearch(o, n);
  }
  async browse(browseId, params) {
    if (!browseId) return null;
    const body = { context: this.context(), browseId };
    if (params) body.params = params;
    return this.post('browse', body, 14000);
  }
  async artistPage(browseId) {
    return parseArtistPage(await this.browse(browseId), browseId);
  }
  async collectionPage(browseId) {
    return parseCollectionPage(
      await this.browse(browseId), browseId);
  }
  async discography(browseId, params) {
    return parseDiscography(await this.browse(browseId, params));
  }
  async suggestions(q) {
    const o = await this.post('music/get_search_suggestions', {
      context: this.context(), input: q,
    }, 5000);
    const out = [];
    const walk = node => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object') {
        const s = node.searchSuggestionRenderer;
        if (s) {
          const t = runsText(s.suggestion);
          if (t) out.push(t);
        }
        Object.values(node).forEach(walk);
      }
    };
    if (o) walk(o);
    return [...new Set(out)].slice(0, 8);
  }
  /* Radio RDAMVM: mesma fila do autoplay do YouTube Music.
     Continuacao guardada aqui; semente nova zera a cadeia. */
  async radio(seedId, seedArtist) {
    if (!seedId || seedId.length !== 11) return [];
    let useCont = !!this.radioContinuation
      && this.radioSeedId === seedId;
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = { context: this.context(),
        enablePersistentPlaylistPanel: true, isAudioOnly: true,
        tunerSettingValue: 'AUTOMIX_SETTING_NORMAL' };
      if (useCont) body.continuation = this.radioContinuation;
      else {
        body.videoId = seedId;
        body.playlistId = 'RDAMVM' + seedId;
        body.params = 'wAEB';
      }
      const o = await this.post('next', body, 14000);
      if (!o) {
        if (useCont) {
          useCont = false; this.radioContinuation = ''; continue;
        }
        return [];
      }
      const rows = [], cont = [''];
      collect(o, 'playlistPanelVideoRenderer', rows, cont);
      const songs = rows.map(r => parseRadioRow(r, seedArtist))
        .filter(Boolean);
      if (songs.length >= 8) {
        this.radioContinuation = cont[0];
        this.radioSeedId = seedId;
        return songs;
      }
      if (useCont) {
        useCont = false; this.radioContinuation = ''; continue;
      }
      this.radioContinuation = ''; this.radioSeedId = '';
      return songs;
    }
    return [];
  }
  /* Candidatos de stream: audio (musica) e video com audio
     (videoclipe). Provado ao vivo 17/12: ANDROID_VR e
     ANDROID_MUSIC voltam LOGIN_REQUIRED; IOS/ANDROID entregam
     URL mas o googlevideo so serve o primeiro 1 MB (403 depois,
     com ou sem poToken na URL); VISIONOS com visitorData do IOS
     serve a faixa inteira — mas so pela rede do Chromium
     (session.fetch no processo principal; pelo fetch do Node a
     mesma URL corta em 1 MB). Por isso VISIONOS vai primeiro e
     o main injeta o fetch da sessao. Invidious fica de reserva
     (intermitente 403/502/503 sob carga). */
  async playerClientDetailed(client, videoId, visitorData,
      opts) {
    opts = opts || {};
    const [name, version, ua, cid, extra] = client;
    const c = new AbortController();
    let timedOut = false;
    const to = setTimeout(() => {
      timedOut = true;
      c.abort();
    }, Math.max(500, Number(opts.timeoutMs) || 8000));
    const onAbort = () => c.abort();
    if (opts.signal) {
      if (opts.signal.aborted) c.abort();
      else opts.signal.addEventListener('abort', onAbort,
        { once: true });
    }
    try {
      const headers = { 'Content-Type': 'application/json',
        'User-Agent': ua, 'X-YouTube-Client-Name': cid,
        'X-YouTube-Client-Version': version,
        Origin: 'https://www.youtube.com' };
      const clientObj = Object.assign({ clientName: name,
        clientVersion: version, hl: 'pt', gl: 'BR' }, extra);
      if (visitorData) {
        clientObj.visitorData = visitorData;
        headers['X-Goog-Visitor-Id'] = visitorData;
      }
      const r = await this.fetch(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST', signal: c.signal, headers,
          body: JSON.stringify({
            context: { client: clientObj }, videoId,
            playbackContext: { contentPlaybackContext: {
              html5Preference: 'HTML5_PREF_WANTS' } },
            racyCheckOk: true, contentCheckOk: true }),
        });
      if (!r.ok) return { data: null, status: r.status || 0,
        kind: r.status === 403 ? 'http-403' : 'http' };
      const data = await r.json();
      return { data, status: r.status || 200, kind: '' };
    } catch (e) {
      return { data: null, status: 0,
        kind: timedOut ? 'timeout'
          : (opts.signal && opts.signal.aborted)
            ? 'cancelled' : 'network' };
    } finally {
      clearTimeout(to);
      if (opts.signal)
        opts.signal.removeEventListener('abort', onAbort);
    }
  }
  async playerClient(client, videoId, visitorData) {
    const r = await this.playerClientDetailed(
      client, videoId, visitorData);
    return r.data;
  }
  /* Candidatos de um client, com qualidade real do formato
     (bitrate) pra corrida/troca progressiva decidirem sem
     validar URL no caminho critico: quem valida e o
     proprio player, no GET por faixa. */
  collectCandidates(name, data) {
    const sd = (data && data.streamingData) || {};
    const audio = [], video = [];
    (sd.adaptiveFormats || []).forEach(f => {
      if (!f || !f.url) return;
      /* Videoclipe no PC e mudo (audio toca separado):
         formato adaptativo so-video serve e e a unica
         fonte que os clients entregam -- progressive
         (formats) vem vazio e o latest_version do
         Invidious passou a responder 403/400, entao o
         clipe nao abria. */
      if (String(f.mimeType || '').startsWith('video/')) {
        video.push({ url: f.url, source: name,
          label: 'local/' + name + '/' + f.itag,
          ua: CLIENTS[name][2], itag: f.itag,
          height: f.height || 0,
          mime: String(f.mimeType || '') });
        return;
      }
      if (!String(f.mimeType || '').startsWith('audio/'))
        return;
      const kbps = Math.round(
        (Number(f.averageBitrate) || Number(f.bitrate) || 0)
        / 1000);
      audio.push({ url: f.url, source: name,
        label: 'local/' + name + '/' + f.itag,
        ua: CLIENTS[name][2], itag: f.itag,
        bitrateKbps: kbps || SR.ITAG_KBPS[f.itag] || 0 });
    });
    (sd.formats || []).forEach(f => {
      if (f && f.url
          && String(f.mimeType || '').startsWith('video/'))
        video.push({ url: f.url, source: name,
          label: 'local/' + name + '/' + f.itag,
          ua: CLIENTS[name][2], itag: f.itag,
          height: f.height || 0 });
    });
    return { audio, video };
  }
  async clientCandidates(name, videoId, opts) {
    opts = opts || {};
    const net = opts.net || 'normal';
    const key = name + '|' + net;
    const t0 = Date.now();
    const timeoutMs = this.health.timeoutFor(key,
      opts.weak ? 9000 : 7000);
    const r = await this.playerClientDetailed(
      CLIENTS[name], videoId, opts.visitorData || '',
      { signal: opts.signal, timeoutMs });
    const ms = Date.now() - t0;
    const vd = r.data && r.data.responseContext
      && r.data.responseContext.visitorData;
    if (vd) {
      this.visitorData = vd;
      this.visitorAt = Date.now();
    }
    const got = this.collectCandidates(name, r.data);
    const ok = got.audio.length > 0;
    const kind = ok ? '' : (r.kind || 'empty');
    /* Cancelado pela corrida (perdedor) nao e falha do
       client: nao entra na saude nem na metrica. Quem vai
       tentar de novo (VISIONOS) adia o registro pro final. */
    if (kind !== 'cancelled' && opts.record !== false) {
      this.health.record(key, { ok, ms, kind });
      if (!ok) this.metrics.push({ type: 'failure',
        source: name, net, ms, ok: false, kind });
    }
    return { audio: got.audio, video: got.video, ok, kind,
      ms, visitorData: vd || '' };
  }
  /* Resultado real da reproducao (primeiro audio, watchdog,
     troca) volta do renderer e alimenta a saude — inclusive
     do Invidious, que na resolucao e so URL montada. So
     fonte/classe/tempo/tipo: nada de faixa ou URL. */
  recordOutcome(ev) {
    ev = ev || {};
    const source = SR.SOURCES.includes(ev.source)
      ? ev.source : '';
    if (!source || source === 'OFFLINE') return false;
    const net = ['weak', 'slow', 'normal', 'fast']
      .includes(ev.net) ? ev.net : 'normal';
    const kind = SR.FAIL_KINDS.includes(ev.kind)
      ? ev.kind : 'error';
    const ms = Math.max(0,
      Math.min(60000, Number(ev.ms) || 0));
    this.health.record(source + '|' + net,
      { ok: !!ev.ok, ms, kind });
    this.metrics.push({ type: ev.swap ? 'swap'
        : 'first-audio',
      source, net, ms, ok: !!ev.ok,
      kind: ev.ok ? '' : kind,
      qualityKbps: Number(ev.qualityKbps) || 0 });
    return true;
  }
  /* Pre-aquecimento ao abrir Musica: DNS/TLS/keep-alive das
     origens e visitorData renovado fora do caminho do play
     (reusa a ultima faixa resolvida, so em memoria). Sem
     faixa nova, sem dado pessoal, com trava de 45s. */
  async prewarm(opts) {
    opts = opts || {};
    const net = ['weak', 'slow', 'normal', 'fast']
      .includes(opts.net) ? opts.net : 'normal';
    const now = Date.now();
    if (now - this.prewarmAt < 45000)
      return { warmed: false, throttled: true };
    this.prewarmAt = now;
    const t0 = Date.now();
    const warm = async url => {
      const c = new AbortController();
      const to = setTimeout(() => c.abort(), 3500);
      try {
        const r = await this.fetch(url,
          { signal: c.signal, headers: { 'User-Agent': UA } });
        if (r && r.body && typeof r.body.cancel === 'function')
          r.body.cancel().catch(() => {});
      } catch (e) {} finally { clearTimeout(to); }
    };
    const jobs = [warm('https://www.youtube.com/generate_204'),
      warm(INVIDIOUS[0] + '/favicon.ico')];
    const vdStale = !this.visitorData
      || now - this.visitorAt > 8 * 60 * 1000;
    if (vdStale && this.lastVideoId)
      jobs.push(this.clientCandidates('IOS', this.lastVideoId,
        { net, weak: net === 'weak' || net === 'slow' })
        .catch(() => null));
    await Promise.allSettled(jobs);
    this.metrics.push({ type: 'prewarm', source: 'UNKNOWN',
      net, ms: Date.now() - t0, ok: true });
    return { warmed: true, visitor: !!this.visitorData };
  }
  /* Troca de conta: nada da sessao anterior (visitorData,
     ultima faixa em memoria) atravessa pro proximo perfil.
     Saude/metrica ficam: sao agregadas por fonte/rede, sem
     conta, faixa ou URL. */
  resetSession() {
    this.visitorData = '';
    this.visitorAt = 0;
    this.lastVideoId = '';
    this.prewarmAt = 0;
  }
  resolve(videoId, opts) {
    return this.resolveRace(videoId, opts).full;
  }
  resolveEarly(videoId, opts) {
    return this.resolveRace(videoId, opts).early;
  }
  /* Corrida deduplicada por faixa: early = primeiro stream
     util (toca ja), full = lista completa/upgrade (cache,
     pre-carga, clipe e troca progressiva usam ela). */
  resolveRace(videoId, opts) {
    opts = opts || {};
    const running = this.raceJobs.get(videoId);
    if (running) return running;
    const net = ['weak', 'slow', 'normal', 'fast']
      .includes(opts.net) ? opts.net : 'normal';
    const weak = !!opts.weak || net === 'weak'
      || net === 'slow';
    this.lastVideoId = videoId;
    const job = this.buildRace(videoId, { net, weak, opts });
    this.raceJobs.set(videoId, job);
    job.full.finally(() => {
      if (this.raceJobs.get(videoId) === job)
        this.raceJobs.delete(videoId);
    });
    return job;
  }
  buildRace(videoId, cfg) {
    const { net, weak, opts } = cfg;
    const byClient = {};
    const invAudio = [], invVideo = [];
    INVIDIOUS.forEach(base => {
      [140, 251].forEach(itag => invAudio.push({
        url: base + '/latest_version?id='
          + encodeURIComponent(videoId) + '&itag=' + itag
          + '&local=true',
        source: 'INVIDIOUS',
        label: 'invidious-proxy/' + itag, ua: UA, itag,
        bitrateKbps: SR.ITAG_KBPS[itag] || 0 }));
      [18, 22].forEach(itag => invVideo.push({
        url: base + '/latest_version?id='
          + encodeURIComponent(videoId) + '&itag=' + itag
          + '&local=true',
        source: 'INVIDIOUS',
        label: 'invidious-proxy/' + itag, ua: UA, itag,
        height: itag === 22 ? 720 : 360 }));
    });
    /* IOS comeca ja (visitorData pro VISIONOS + emergencia);
       o signal da entrada dele cancela o fetch compartilhado
       quando a corrida termina e ele e perdedor. */
    const iosCtl = new AbortController();
    const iosJob = this.clientCandidates('IOS', videoId,
      { net, weak, signal: iosCtl.signal })
      .then(r => { byClient.IOS = r; return r; });
    const visionJob = async signal => {
      let vd = this.visitorData;
      if (!vd) {
        const ios = await iosJob.catch(() => null);
        vd = (ios && ios.visitorData) || this.visitorData;
      }
      if (signal.aborted) {
        const e = new Error('cancelled');
        e.kind = 'cancelled';
        throw e;
      }
      const visionT0 = Date.now();
      let recorded = false;
      let r = await this.clientCandidates('VISIONOS',
        videoId, { net, weak, signal, visitorData: vd,
          record: false });
      if (!r.ok && r.kind !== 'cancelled' && vd) {
        /* visitorData vencido: renova uma vez e tenta de
           novo, ainda dentro da mesma entrada da corrida. */
        const ios = await iosJob.catch(() => null);
        let fresh = (ios && ios.visitorData
          && ios.visitorData !== vd) ? ios.visitorData : '';
        if (!fresh) {
          const renew = await this.clientCandidates('IOS',
            videoId, { net, weak, signal })
            .catch(() => null);
          fresh = (renew && renew.visitorData) || '';
          if (renew) byClient.IOS = renew;
        }
        if (fresh && !signal.aborted) {
          r = await this.clientCandidates('VISIONOS',
            videoId, { net, weak, signal,
              visitorData: fresh });
          recorded = true;
        }
      }
      if (!recorded && r.kind !== 'cancelled') {
        const ms = Date.now() - visionT0;
        this.health.record('VISIONOS|' + net,
          { ok: r.ok, ms, kind: r.kind });
        if (!r.ok) this.metrics.push({ type: 'failure',
          source: 'VISIONOS', net, ms, ok: false,
          kind: r.kind || 'empty' });
      }
      byClient.VISIONOS = r;
      if (!r.ok) {
        const e = new Error(r.kind || 'empty');
        e.kind = r.kind || 'empty';
        throw e;
      }
      return r.audio;
    };
    const clientEntry = (name, bestTier, releaseMs) => ({
      key: name, bestTier, releaseMs,
      start: signal => {
        if (name === 'IOS') {
          if (signal.aborted) iosCtl.abort();
          else signal.addEventListener('abort',
            () => iosCtl.abort(), { once: true });
          return iosJob.then(r => {
            if (!r.ok) {
              const e = new Error(r.kind || 'empty');
              e.kind = r.kind || 'empty';
              throw e;
            }
            return r.audio;
          });
        }
        return this.clientCandidates(name, videoId,
          { net, weak, signal }).then(r => {
          byClient[name] = r;
          if (!r.ok) {
            const e = new Error(r.kind || 'empty');
            e.kind = r.kind || 'empty';
            throw e;
          }
          return r.audio;
        });
      },
    });
    /* Vantagem de largada do VISIONOS sobre o proxy: encolhe
       se o proxy anda saudavel e o VISIONOS falhando nesta
       rede, cresce no contrario (saude com decaimento). */
    const score = s => this.health.score(s + '|' + net);
    const headStartMs = Number(opts.headStartMs) > 0
      ? Number(opts.headStartMs)
      : Math.round(Math.max(250, Math.min(2200,
        (weak ? 700 : 1100)
        + (score('INVIDIOUS') - score('VISIONOS')) * 400)));
    const softMs = Number(opts.softDeadlineMs)
      || (weak ? 5000 : 3500);
    const raced = SR.race([
      { key: 'VISIONOS', bestTier: 1, releaseMs: 0,
        start: visionJob },
      { key: 'INVIDIOUS', bestTier: 2,
        releaseMs: headStartMs,
        start: async () => invAudio },
      clientEntry('IOS', 3, softMs),
      clientEntry('ANDROID', 3, softMs),
    ], {
      weak,
      softDeadlineMs: softMs,
      hardDeadlineMs: Number(opts.hardDeadlineMs)
        || (weak ? 11000 : 9000),
      upgradeWindowMs: Number(opts.upgradeWindowMs)
        || (weak ? 8000 : 6000),
      healthScore: score,
      /* Ninguem supera VISIONOS estavel; proxy/emergencia
         esperam o VISIONOS (upgrade) dentro da janela. */
      canBeat: (pending, winner) =>
        SR.tierOf(winner) > 1
        && pending.includes('VISIONOS')
        || SR.tierOf(winner) > 2 && pending.length > 0,
      onWinner: (cand, ms) => {
        this.metrics.push({ type: 'winner',
          source: SR.sourceOf(cand), net, ms, ok: true,
          qualityKbps: SR.qualityOf(cand) });
      },
    });
    const finish = (r, pending, isFull) => {
      const video = ((byClient.VISIONOS || {}).video || [])
        .concat(invVideo, (byClient.IOS || {}).video || [],
          (byClient.ANDROID || {}).video || []);
      video.sort((a, b) => (b.height || 0) - (a.height || 0));
      if (isFull)
        this.metrics.push({ type: 'full',
          source: r.winner ? SR.sourceOf(r.winner)
            : 'UNKNOWN',
          net, ms: r.totalMs, ok: r.audio.length > 0,
          qualityKbps: r.winner
            ? SR.qualityOf(r.winner) : 0 });
      return { audio: r.audio, video,
        meta: { winnerSource: r.winner
            ? SR.sourceOf(r.winner) : '',
          winnerMs: r.winnerMs, totalMs: r.totalMs,
          qualityKbps: r.winner
            ? SR.qualityOf(r.winner) : 0,
          pending: !!pending, net,
          failures: r.failures,
          health: this.health.snapshot() } };
    };
    return {
      early: raced.early.then(r => finish(r, r.pending)),
      full: raced.full.then(r => finish(r, false, true)),
    };
  }
}

module.exports = { Ytm, parseSearchRow, parseRadioRow, parseClock,
  parseAlbumSearchRow, parseAlbumSearch,
  searchContinuation, mergeAlbums,
  parsePlaylistSearchRow, parsePlaylistSearch,
  playlistBrowseOk,
  parseBrowseRow, parseTwoRow, parseArtistPage,
  parseCollectionPage, parseDiscography, INVIDIOUS, UA };
