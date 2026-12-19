'use strict';
/* YouTube Music sem login (cliente WEB_REMIX), igual ao Android:
   busca de musicas que entende termo parcial, radio RDAMVM da
   semente (a fila do autoplay) e sugestoes conforme digita.
   Resolucao de stream: Invidious proxy primeiro (provado no
   Android) + InnerTube local como reserva. Roda no processo
   principal pra poder mandar Origin/Referer/User-Agent. */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 '
  + 'Safari/537.36';
const INVIDIOUS = ['https://yt.chocolatemoo53.com'];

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
  return list.length ? list[list.length - 1].url || '' : '';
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
  if (lruns.length) {
    if (!song.artist) song.artist = clean(lruns[0].text);
    const nav = lruns[0].navigationEndpoint || {};
    const b = nav.browseEndpoint || {};
    if (b.browseId) song.artistId = b.browseId;
  }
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
  if (!list.length) return '';
  return list.slice().sort((a, b) =>
    (b.width || 0) - (a.width || 0))[0].url || '';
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
  }
  async post(path, body, ms) {
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), ms || 12000);
    try {
      const r = await this.fetch(
        'https://music.youtube.com/youtubei/v1/' + path
        + '?prettyPrint=false', {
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
    const o = await this.post('search', {
      context: this.context(), query: q,
      params: 'EgWKAQIYAWoKEAkQBRAKEAMQBA==',
    }, 8000);
    return parseAlbumSearch(o, n);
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
  async playerClient(client, videoId, visitorData) {
    const [name, version, ua, cid, extra] = client;
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), 8000);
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
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; } finally { clearTimeout(to); }
  }
  resolve(videoId) {
    if (!this.resolveJobs) this.resolveJobs = new Map();
    if (this.resolveJobs.has(videoId))
      return this.resolveJobs.get(videoId);
    const job = this.resolveOnce(videoId).finally(() => {
      if (this.resolveJobs.get(videoId) === job)
        this.resolveJobs.delete(videoId);
    });
    this.resolveJobs.set(videoId, job);
    return job;
  }
  async resolveOnce(videoId) {
    const invAudio = [], invVideo = [];
    INVIDIOUS.forEach(base => {
      [140, 251].forEach(itag => invAudio.push({
        url: base + '/latest_version?id='
          + encodeURIComponent(videoId) + '&itag=' + itag
          + '&local=true',
        label: 'invidious-proxy/' + itag, ua: UA }));
      [18, 22].forEach(itag => invVideo.push({
        url: base + '/latest_version?id='
          + encodeURIComponent(videoId) + '&itag=' + itag
          + '&local=true',
        label: 'invidious-proxy/' + itag, ua: UA }));
    });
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
    const byClient = {};
    const collect = (name, o) => {
      const sd = (o && o.streamingData) || {};
      const audio = [], video = [];
      [140, 251, 139, 250, 249].forEach(itag => {
        const f = (sd.adaptiveFormats || []).find(x =>
          x.itag === itag && x.url
          && String(x.mimeType || '').startsWith('audio/'));
        if (f) audio.push({ url: f.url,
          label: 'local/' + name + '/' + itag,
          ua: CLIENTS[name][2], itag });
      });
      (sd.formats || []).forEach(f => {
        if (f.url && String(f.mimeType || '').startsWith('video/'))
          video.push({ url: f.url,
            label: 'local/' + name + '/' + f.itag,
            ua: CLIENTS[name][2], height: f.height || 0 });
      });
      byClient[name] = { audio, video };
    };
    // IOS primeiro so pra pegar o visitorData (cacheado); sem ele
    // o VISIONOS volta LOGIN_REQUIRED.
    const iosJob = this.playerClient(CLIENTS.IOS, videoId)
      .then(o => {
        collect('IOS', o);
        const vd = o && o.responseContext
          && o.responseContext.visitorData;
        if (vd) this.visitorData = vd;
        return o;
      });
    const androidJob = this.playerClient(CLIENTS.ANDROID, videoId)
      .then(o => collect('ANDROID', o));
    const visionJob = (async () => {
      if (!this.visitorData) await iosJob;
      let o = await this.playerClient(CLIENTS.VISIONOS, videoId,
        this.visitorData);
      if (!o || !o.streamingData) {
        // visitorData vencido: renova uma vez e tenta de novo.
        this.visitorData = '';
        await this.playerClient(CLIENTS.IOS, videoId).then(x => {
          const vd = x && x.responseContext
            && x.responseContext.visitorData;
          if (vd) this.visitorData = vd;
        });
        o = await this.playerClient(CLIENTS.VISIONOS, videoId,
          this.visitorData);
      }
      collect('VISIONOS', o);
    })();
    /* VISIONOS pronto com audio = retorna ja, sem esperar o
       ANDROID de emergencia (que pode levar 8s). IOS/ANDROID
       so sao aguardados se o VISIONOS nao entregar nada. */
    await visionJob;
    const visionAudio = (byClient.VISIONOS || {}).audio || [];
    if (!visionAudio.length)
      await Promise.allSettled([iosJob, androidJob]);
    // Ordem deterministica: VISIONOS (inteira) > Invidious >
    // IOS/ANDROID (cortam em 1 MB, so emergencia), por itag.
    const audio = [];
    const pick = (list, itag) =>
      (list || []).find(c => c.itag === itag);
    [140, 251].forEach(itag => {
      const v = pick(byClient.VISIONOS && byClient.VISIONOS.audio,
        itag);
      if (v) audio.push(v);
      const inv = invAudio.find(c =>
        c.label.endsWith('/' + itag));
      if (inv) audio.push(inv);
    });
    ['IOS', 'ANDROID'].forEach(name => {
      ((byClient[name] || {}).audio || []).forEach(c => {
        if (!audio.some(x => x.label === c.label)) audio.push(c);
      });
    });
    ((byClient.VISIONOS || {}).audio || []).forEach(c => {
      if (!audio.some(x => x.label === c.label)) audio.push(c);
    });
    const video = ((byClient.VISIONOS || {}).video || [])
      .concat(invVideo,
        (byClient.IOS || {}).video || [],
        (byClient.ANDROID || {}).video || []);
    video.sort((a, b) => (b.height || 0) - (a.height || 0));
    return { audio, video };
  }
}

module.exports = { Ytm, parseSearchRow, parseRadioRow, parseClock,
  parseAlbumSearchRow, parseAlbumSearch,
  parseBrowseRow, parseTwoRow, parseArtistPage,
  parseCollectionPage, parseDiscography, INVIDIOUS, UA };
