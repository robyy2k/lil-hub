'use strict';
/* Testes sem rede: mesclagem igual Android, transporte Firebase
   (chunks/generation/erros) e parsers do YouTube Music. */
const assert = require('assert');
const { mergeData, exportData, deviceKey,
  sanitizeEntries } = require('./merge');
const { isPrivateHost, parseHttpUrl, GITHUB_HOSTS,
  cmpVer, isNewerPc } = require('./security');
const { Firebase, CHUNK } = require('./firebase');
const { Ytm, parseSearchRow, parseRadioRow, parseClock,
  parseAlbumSearch, parseAlbumSearchRow,
  parseArtistPage, parseCollectionPage, parseDiscography } =
  require('./ytm');
const SS = require('./skip');
const R = require('./reco');

const S = v => ({ t: 's', v: typeof v === 'string' ? v : JSON.stringify(v) });
const L = v => ({ t: 'l', v });

// curtidas: uniao + lapide de exclusao vence
let local = { liked: S([{ id: 'a', title: 'A' }]),
  lilhub_tombstones: S({ liked: { 'b|B': 200 } }) };
let remote = { liked: S([{ id: 'b', title: 'B' },
  { id: 'c', title: 'C' }]) };
let m = mergeData(local, remote, true);
assert.deepStrictEqual(JSON.parse(m.liked.v).map(x => x.id), ['a', 'c']);
// readicionado depois da lapide volta
local.lilhub_readded = S({ liked: { 'b|B': 300 } });
m = mergeData(local, remote, true);
assert.ok(JSON.parse(m.liked.v).some(x => x.id === 'b'));
// favoritos sao ids (strings): uniao, nao esvazia
m = mergeData({ jam_favorites: S(['tt1']) },
  { jam_favorites: S(['tt2', 'tt1']) }, false);
assert.deepStrictEqual(JSON.parse(m.jam_favorites.v), ['tt1', 'tt2']);
// perfis: uniao por id, exclusao vence edicao antiga, sem
// perfil Convidado pronto (19/12: extra so se a pessoa criar)
m = mergeData(
  { taste_profiles_v2: S([{ id: 'p1', name: 'Um', color: 0, updatedAt: 10 },
      { id: 'convidado', name: 'Convidado', color: 3, updatedAt: 0 }]),
    taste_profiles_deleted: S({ p2: 100 }) },
  { taste_profiles_v2: S([{ id: 'p2', name: 'Dois', color: 1, updatedAt: 50 },
      { id: 'p3', name: 'Tres', color: 2, updatedAt: 5 }]) }, true);
assert.deepStrictEqual(JSON.parse(m.taste_profiles_v2.v)
  .map(p => p.id), ['p1', 'p3']);
// perfil da conta adota sozinho: aparelho so com "Perfil 1"
// generico (mesmo carimbado depois) entra no personalizado
m = mergeData(
  { taste_profiles_v2: S([{ id: 'perfil1', name: 'Perfil 1',
        color: 0, updatedAt: 9999 },
      { id: 'convidado', name: 'Convidado', color: 3,
        updatedAt: 0 }]),
    taste_profile: S('perfil1') },
  { taste_profiles_v2: S([{ id: 'perfil1', name: 'Robyy',
        color: 1, updatedAt: 100, avatar: 'preset:goat' }]),
    taste_profile: S('perfil1') }, false);
assert.strictEqual(JSON.parse(m.taste_profiles_v2.v)[0].name,
  'Robyy');
assert.strictEqual(JSON.parse(m.taste_profiles_v2.v).length, 1);
m = mergeData(
  { taste_profiles_v2: S([{ id: 'perfil1', name: 'Perfil 1',
        color: 0, updatedAt: 9999 }]),
    taste_profile: S('perfil1') },
  { taste_profiles_v2: S([{ id: 'p9', name: 'Robyy', color: 1,
        updatedAt: 100, avatar: 'preset:goat' }]),
    taste_profile: S('p9') }, false);
assert.strictEqual(m.taste_profile.v, 'p9');
// conta nova: um perfil so, nenhum segundo pronto
m = mergeData({}, { taste_profiles_v2: S([{ id: 'perfil1',
  name: 'Perfil 1', color: 0, updatedAt: 0 }]) }, true);
assert.strictEqual(JSON.parse(m.taste_profiles_v2.v).length, 1);
// fila: lado mais recente vence inteiro
m = mergeData(
  { queue_state: S([{ id: 'x' }]), queue_updated_at: L(100),
    queue_pos: L(5000) },
  { queue_state: S([{ id: 'y' }]), queue_updated_at: L(200),
    queue_pos: L(9000) }, false);
assert.strictEqual(JSON.parse(m.queue_state.v)[0].id, 'y');
assert.strictEqual(m.queue_pos.v, 9000);
// continuar: edicao mais recente vence (voltar atras vale)
m = mergeData(
  { jam_continue: S([{ id: 'tt1', title: 'F', season: 0, episode: 0,
      profile: 'p1', pos: 1000, updatedAt: 300 }]) },
  { jam_continue: S([{ id: 'tt1', title: 'F', season: 0, episode: 0,
      profile: 'p1', pos: 9000, updatedAt: 200 }]) }, true);
assert.strictEqual(JSON.parse(m.jam_continue.v)[0].pos, 1000);
// playlists: uniao de musicas + playlist apagada nao volta
m = mergeData(
  { playlists: S({ Minha: [{ id: 'a', title: 'A' }] }),
    lilhub_tombstones: S({ playlists: { Velha: 500 } }) },
  { playlists: S({ Minha: [{ id: 'b', title: 'B' }],
      Velha: [{ id: 'c', title: 'C' }] }) }, true);
const pl = JSON.parse(m.playlists.v);
assert.deepStrictEqual(pl.Minha.map(x => x.id), ['a', 'b']);
assert.ok(!pl.Velha);
// export: device/never fora, segredo da conta dentro
const prefs = { liked: S([]), fb_uid: S('u'), taste_profile: S('p1'),
  movie_downloads: S([]), spotify_token: S('x'), rd_token: S('r'),
  addons_v2: S([]), queue_state: S([]) };
const exp = exportData(prefs, true, true);
assert.ok(exp.liked && exp.rd_token && exp.addons_v2 && exp.queue_state);
assert.ok(exp.taste_profile);
assert.ok(!exp.fb_uid && !exp.movie_downloads
  && !exp.spotify_token);
assert.ok(deviceKey('pc_volume') && !deviceKey('set_karaoke'));
assert.ok(!deviceKey('taste_profile'));
// addons: uniao entre aparelhos, recente vence, lapide remove,
// reinstalar depois da lapide volta
m = mergeData(
  { addons_v2: S([{ name: 'A', base: 'https://a', enabled: true,
        updatedAt: 100 },
      { name: 'B', base: 'https://b', enabled: false,
        updatedAt: 300 }]),
    addons_deleted: S({ 'https://c': 500 }) },
  { addons_v2: S([{ name: 'A', base: 'https://a/manifest.json',
        enabled: false, updatedAt: 200 },
      { name: 'C', base: 'https://c', enabled: true,
        updatedAt: 100 },
      { name: 'D', base: 'https://d', enabled: true,
        updatedAt: 600 }]) }, true);
let adds = JSON.parse(m.addons_v2.v);
assert.deepStrictEqual(adds.map(a => a.name).sort(),
  ['A', 'B', 'D']);
assert.strictEqual(adds.find(a => a.name === 'A').enabled, false);
m = mergeData(
  { addons_v2: S([{ name: 'C', base: 'https://c', enabled: true,
      updatedAt: 900 }]),
    addons_deleted: S({ 'https://c': 500 }) },
  { addons_v2: S([]) }, false);
assert.strictEqual(JSON.parse(m.addons_v2.v).length, 1);
// timestamp por chave: mexer numa chave nao apaga a outra
m = mergeData(
  { rd_token: S('novo'), set_karaoke: { t: 'b', v: true },
    lilhub_key_at: S({ rd_token: 900, set_karaoke: 100 }) },
  { rd_token: S('velho'), set_karaoke: { t: 'b', v: false },
    lilhub_key_at: S({ rd_token: 100, set_karaoke: 800 }) },
  true);
assert.strictEqual(m.rd_token.v, 'novo');
assert.strictEqual(m.set_karaoke.v, false);
assert.deepStrictEqual(JSON.parse(m.lilhub_key_at.v),
  { rd_token: 900, set_karaoke: 800 });

// barreira de entrada: backup nao injeta segredo nem proto,
// formato de entrada e conferido, sync mantem segredo da conta
{
  const evil = JSON.parse('{"__proto__":{"t":"s","v":"x"},'
    + '"constructor":{"t":"s","v":"x"},'
    + '"rd_token":{"t":"s","v":"segredo"},'
    + '"addons_v2":{"t":"s","v":"[]"},'
    + '"liked":{"t":"s","v":"[{\\"__proto__\\":'
    + '{\\"polluted\\":1},\\"id\\":\\"a\\"}]"},'
    + '"formato":{"t":"x","v":1},"numero":{"t":"i","v":"3"},'
    + '"ok":{"t":"b","v":true},"chave ruim!":{"t":"s","v":"x"}}');
  const clean = sanitizeEntries(evil, { dropSecrets: true });
  assert.ok(!clean.rd_token && !clean.addons_v2);
  assert.ok(!clean.formato && !clean.numero && clean.ok);
  assert.ok(!Object.keys(clean).some(k => k.includes(' ')));
  assert.strictEqual(JSON.parse(clean.liked.v)[0].id, 'a');
  assert.ok(!JSON.parse(clean.liked.v)[0].__proto__.polluted
    || JSON.parse(clean.liked.v)[0].__proto__
      === Object.prototype);
  assert.strictEqual({}.polluted, undefined);
  const syncClean = sanitizeEntries(evil);
  assert.strictEqual(syncClean.rd_token.v, 'segredo');
  const plEvil = mergeData(
    { playlists: S(JSON.parse(
      '{"__proto__":[{"id":"x"}],"Boa":[{"id":"y"}]}')) },
    {}, true);
  assert.deepStrictEqual(
    Object.keys(JSON.parse(plEvil.playlists.v)), ['Boa']);
  assert.strictEqual({}.polluted, undefined);
}
// URLs do main: privado/loopback literal fora, https-only e
// hosts do atualizador; anti-downgrade do PC
assert.ok(isPrivateHost('127.0.0.1') && isPrivateHost('10.0.0.5')
  && isPrivateHost('192.168.1.14') && isPrivateHost('172.16.0.1')
  && isPrivateHost('169.254.1.1') && isPrivateHost('localhost')
  && isPrivateHost('::1') && isPrivateHost('fe80::1')
  && isPrivateHost('fd00::1') && isPrivateHost('::ffff:127.0.0.1'));
assert.ok(!isPrivateHost('8.8.8.8')
  && !isPrivateHost('github.com') && !isPrivateHost('172.32.0.1'));
assert.strictEqual(parseHttpUrl('file:///etc/passwd'), null);
assert.strictEqual(parseHttpUrl('http://127.0.0.1:8096/x'), null);
assert.strictEqual(
  parseHttpUrl('https://user:pass@github.com/x'), null);
assert.ok(parseHttpUrl('https://github.com/a/b',
  { httpsOnly: true, hosts: GITHUB_HOSTS }));
assert.strictEqual(parseHttpUrl('https://evil.example/a',
  { httpsOnly: true, hosts: GITHUB_HOSTS }), null);
assert.strictEqual(parseHttpUrl('http://github.com/a',
  { httpsOnly: true }), null);
assert.ok(cmpVer('2.0.29', '2.0.28') > 0
  && cmpVer('v2.0.28', '2.0.28') === 0);
assert.ok(isNewerPc('2.0.29', '2.0.28'));
assert.ok(!isNewerPc('2.0.28', '2.0.28'));
assert.ok(!isNewerPc('2.0.19', '2.0.28'));
assert.ok(!isNewerPc('', '2.0.28'));

// pular abertura: bases exatas, aprendizado e merge entre aparelhos
let segs = SS.parseIntroDb({ intro: { start_sec: 274.5, end_sec: 324 },
  recap: { start_sec: 0, end_sec: 84 } }, 3300000);
assert.deepStrictEqual(segs.map(x => [x.kind, x.start, x.end]),
  [[1, 0, 84000], [0, 274500, 324000]]);
segs = SS.parseTheIntroDb({ intro: [{ start_ms: null, end_ms: 58000 }] },
  2700000);
assert.strictEqual(segs[0].start, 0);
assert.strictEqual(segs[0].end, 58000);
// bases concordando = media; discordando = duracao mais tipica
segs = SS.mergeExternal(
  SS.parseIntroDb({ intro: { start_sec: 80, end_sec: 170 } }, 2700000),
  SS.parseTheIntroDb({ intro: [{ start_ms: 82000, end_ms: 172000 }] },
    2700000), 2700000);
assert.strictEqual(segs[0].end, 171000);
let store = SS.learn(null, 'tt1', 1, 2, 0, 80000, 170000, true);
store = SS.learn(store, 'tt1', 1, 3, 0, 82000, 174000, false);
assert.strictEqual(SS.learned(store, 'tt1', 1, 4, 2700000)[0].end, 172000);
assert.strictEqual(SS.learned(store, 'tt1', 1, 2, 2700000)[0].source, 4);
const mergedSkip = SS.mergeStores(store,
  SS.learn(null, 'tt1', 1, 5, 1, 0, 40000, false));
assert.ok(SS.learned(mergedSkip, 'tt1', 1, 9, 2700000)
  .some(x => x.kind === 1));
m = mergeData({ skip_segments_v2: S(store) },
  { skip_segments_v2: S(SS.learn(null, 'tt2', 2, 1, 0, 0, 90000, false)) },
  true);
assert.ok(JSON.parse(m.skip_segments_v2.v).series['tt1|S1']);
assert.ok(JSON.parse(m.skip_segments_v2.v).series['tt2|S2']);
assert.ok(deviceKey('skip_cache_tt1_1_2'));
assert.ok(!deviceKey('skip_segments_v2'));

// sugestoes: gosto no formato Android, ranking sem repetir
let taste = R.recordVideo(null,
  { title: 'Filme', type: 'movie', genres: ['Horror'] }, 2);
taste = R.recordSong(taste,
  { title: 'Nonstop', artist: 'Drake', album: '' }, 2, 'like');
assert.ok(taste.videoGenres['Terror'] > 0);
assert.ok(R.scoreVideo(taste, { genres: ['Horror'] })
  > R.scoreVideo(taste, { genres: ['Comedy'] }));
assert.ok(R.scoreSong(taste, { title: 'Energy', artist: 'Drake' }) > 0);
const seen = new Set();
const items = [
  { id: 'tt1', type: 'movie', title: 'A', genres: ['Comedy'],
    rating: 9, year: '2025' },
  { id: 'tt2', type: 'movie', title: 'B', genres: ['Horror'],
    rating: 7, year: '2024' },
  { id: 'tt2', type: 'movie', title: 'B de novo', genres: ['Horror'],
    rating: 7, year: '2024' },
];
const ranked = R.rankItems(items, taste, { seen, limit: 10 });
assert.strictEqual(ranked.length, 2);
assert.strictEqual(R.rankItems(items, taste, { seen, limit: 10 }).length, 0);
const songs = R.rankSongs([
  { id: 'a', title: 'Song (Official Video)', artist: 'Drake' },
  { id: 'b', title: 'Song', artist: 'Drake' },
  { id: 'c', title: 'Outra', artist: 'Travis Scott' },
], taste, { limit: 10 });
assert.strictEqual(songs.length, 2);

// fila/autoplay: conhecida so entra se parecida com a semente;
// gosto alto de outro estilo nao abre a porta
const seedSong = { id: 'seed', title: 'Faixa Trap',
  artist: 'Artista Trap', artistId: 'UCtrap',
  album: 'Album Trap', albumId: 'MPREtrap' };
const radioPool = [
  { id: 'r1', title: 'Parecida 1', artist: 'Artista Parecido',
    artistId: 'UCparecido', album: '', albumId: '' },
  { id: 'r2', title: 'Parecida 2', artist: 'Outro Parecido',
    artistId: 'UCoutro', album: '', albumId: '' },
];
const highTaste = { artists: { 'Artista Sertanejo': 30,
  'Artista Parecido': 1 } };
const knownOtherStyle = { id: 'k1', title: 'Modao Curtido',
  artist: 'Artista Sertanejo', artistId: 'UCsertanejo',
  album: 'Album Sertanejo', albumId: 'MPREsertanejo' };
assert.ok(R.scoreSong(highTaste, knownOtherStyle) > 1.5);
assert.strictEqual(
  R.queueKnownReason(knownOtherStyle, seedSong, radioPool), null);
// conhecida de artista que o radio da semente trouxe entra
assert.strictEqual(R.queueKnownReason(
  { id: 'k2', title: 'Curtida Parecida',
    artist: 'Artista Parecido', artistId: 'UCparecido',
    album: '', albumId: '' }, seedSong, radioPool),
  'Parecida com Faixa Trap');
// mesmo artista / mesmo album: motivo honesto, sem "pelo gosto"
assert.strictEqual(R.queueKnownReason(
  { id: 'k3', title: 'Outra do Trap', artist: 'Artista Trap',
    artistId: 'UCtrap', album: 'Outro Album',
    albumId: 'MPREoutro' }, seedSong, radioPool),
  'Mais de Artista Trap');
assert.strictEqual(R.queueKnownReason(
  { id: 'k4', title: 'Do Album', artist: 'Artista Trap',
    artistId: 'UCtrap', album: 'Album Trap',
    albumId: 'MPREtrap' }, seedSong, radioPool),
  'Do mesmo álbum');
// ranking da fila preserva a ordem de similaridade do radio:
// taste alto de candidato distante nao passa os primeiros
const radioOrder = Array.from({ length: 12 }, (_, i) => ({
  id: 'sim' + i, title: 'Similar ' + i,
  artist: i === 11 ? 'Artista Sertanejo' : 'Similar ' + i,
}));
const queueRanked = R.rankSongs(radioOrder, highTaste,
  { limit: 12, preserveOrder: true,
    knownIds: new Set(['sim11']) });
assert.strictEqual(queueRanked[0].id, 'sim0');
assert.ok(queueRanked.findIndex(s => s.id === 'sim11') >= 8,
  'taste alto distante furou a fila: '
  + queueRanked.map(s => s.id).join(','));
// nas homes (sem preserveOrder) o gosto continua mandando
assert.strictEqual(R.rankSongs(radioOrder, highTaste,
  { limit: 12 })[0].id, 'sim11');
// restaurar fila antiga: proximas automaticas caem, atual/
// manual/contexto/sem motivo ficam
const restored = R.pruneAutoplayQueue([
  { id: 'antes', queueReason: 'Parecida com X' },
  { id: 'atual', queueReason: 'Parecida com X' },
  { id: 'auto1', queueReason: 'Parecida com X' },
  { id: 'auto2', queueReason: 'Das suas curtidas' },
  { id: 'auto3', queueReason: 'Você já ouve' },
  { id: 'auto4', queueReason: 'Você ouve muito' },
  { id: 'auto5', queueReason: 'Na sua vibe' },
  { id: 'auto6', queueReason: 'Em alta' },
  { id: 'auto7', queueReason: 'Lançamento recente' },
  { id: 'auto8', queueReason: 'Mais de Alguém' },
  { id: 'manual', manualQueue: true,
    queueReason: 'Parecida com X' },
  { id: 'contexto', contextQueue: true,
    queueReason: 'Parecida com X' },
  { id: 'sem-motivo' },
], 1);
assert.deepStrictEqual(restored.map(s => s.id),
  ['antes', 'atual', 'manual', 'contexto', 'sem-motivo']);

// Firebase: login, upload em chunks, download com generation
(async () => {
  const docs = {};
  let session = null;
  const fakeFetch = async (url, opts) => {
    const reply = (code, obj) => ({ status: code,
      text: async () => JSON.stringify(obj) });
    if (url.includes('accounts:signInWithPassword')) {
      const body = JSON.parse(opts.body);
      if (body.password !== 'certa123')
        return reply(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
      return reply(200, { idToken: 'id1', refreshToken: 'ref1',
        localId: 'uid9', email: body.email, expiresIn: '3600' });
    }
    if (url.includes('firestore.googleapis.com')) {
      assert.ok(opts.headers.Authorization === 'Bearer id1');
      const path = url.split('/documents/')[1].split('?')[0];
      if ((opts.method || 'GET') === 'PATCH') {
        docs[path] = JSON.parse(opts.body).fields;
        return reply(200, {});
      }
      if (!docs[path]) return reply(404, {});
      return reply(200, { fields: docs[path] });
    }
    throw new Error('url inesperada ' + url);
  };
  const fb = new Firebase(
    { apiKey: 'k', projectId: 'proj', googleOAuthClientId: 'g',
      googleAuthBrokerUrl: 'https://login.exemplo.com' },
    { get: () => session, set: s => { session = s; } }, fakeFetch);
  await assert.rejects(() => fb.emailAuth('a@b.c', 'errada', false),
    /não conferem/);
  const st = await fb.emailAuth('a@b.c', 'certa123', false);
  assert.ok(st.logged && st.email === 'a@b.c');
  const big = { liked: S('x'.repeat(CHUNK + 10)) };
  const at = await fb.upload(big);
  assert.ok(at > 0);
  assert.ok(docs['users/uid9/chunks/0'] && docs['users/uid9/chunks/1']);
  const down = await fb.download();
  assert.strictEqual(down.data.liked.v.length, CHUNK + 10);
  assert.strictEqual(down.updatedAt, at);
  // musica sincronizada: documento pequeno state/music_now
  assert.deepStrictEqual(await fb.musicNowGet(), { empty: true });
  const nowJ = { v: 1, device: 'pc-1', kind: 'pc',
    song: { id: 'abc', title: 'Nonstop', artist: 'Drake' },
    posMs: 61000, durMs: 238000, playing: true,
    updatedAt: 123456, seq: 3 };
  const queueJ = { songs: [nowJ.song], index: 0,
    shuffle: false, repeat: 0, at: 123456, device: 'pc-1' };
  assert.strictEqual(await fb.musicNowPut(nowJ, queueJ), true);
  assert.ok(docs['users/uid9/state/music_now']);
  const mn = await fb.musicNowGet();
  assert.strictEqual(mn.now.song.id, 'abc');
  assert.strictEqual(mn.now.posMs, 61000);
  assert.strictEqual(mn.queue.songs[0].id, 'abc');
  fb.logout();
  assert.ok(!fb.logged());

  // parsers YTM
  assert.strictEqual(parseClock('3:24'), 204);
  assert.strictEqual(parseClock('1:02:03'), 3723);
  const song = parseSearchRow({
    playlistItemData: { videoId: 'abcdefghijk' },
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: {
        runs: [{ text: 'Metamorfose Ambulante' }] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: {
        runs: [{ text: 'Raul Seixas' }, { text: ' • ' },
          { text: 'Krig-ha, Bandolo!' }, { text: ' • ' },
          { text: '3:52' }] } } },
    ],
    thumbnail: { musicThumbnailRenderer: { thumbnail: {
      thumbnails: [{ url: 'http://img/1' }] } } },
  });
  assert.strictEqual(song.artist, 'Raul Seixas');
  assert.strictEqual(song.duration, 232);
  const radio = parseRadioRow({
    videoId: 'abcdefghijk',
    title: { runs: [{ text: 'Energy' }] },
    shortBylineText: { runs: [{ text: 'Drake' }, { text: ' • ' },
      { text: 'If Youre Reading This' }] },
    lengthText: { runs: [{ text: '3:02' }] },
  }, 'Drake');
  assert.strictEqual(radio.artist, 'Drake');
  assert.strictEqual(radio.duration, 182);
  // resolver: VISIONOS pronto nao espera o ANDROID lento,
  // e chamadas simultaneas da mesma faixa sao uma so
  let visionCalls = 0;
  const ytmFetch = async (url, opts) => {
    const cid = opts.headers['X-YouTube-Client-Name'];
    const reply = obj => ({ ok: true, json: async () => obj });
    const sd = { streamingData: { adaptiveFormats: [
      { itag: 140, url: 'https://x/' + cid, mimeType: 'audio/mp4' }],
      formats: [] } };
    if (cid === '5')
      return reply({ ...sd, responseContext: { visitorData: 'vd' } });
    if (cid === '101') { visionCalls++; return reply(sd); }
    await new Promise(r => setTimeout(r, 3000)); // ANDROID lento
    return reply(sd);
  };
  const ytm = new Ytm(ytmFetch);
  const t0 = Date.now();
  const [r1, r2] = await Promise.all(
    [ytm.resolve('abcdefghijk'), ytm.resolve('abcdefghijk')]);
  assert.ok(Date.now() - t0 < 1500, 'resolve esperou o ANDROID');
  assert.strictEqual(visionCalls, 1);
  assert.ok(r1.audio[0].label.includes('VISIONOS'));
  assert.strictEqual(r1, r2);
  // pagina de artista: header, populares com plays, prateleiras
  const flexCol = (text, browseId) => ({
    musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{
      text, ...(browseId ? { navigationEndpoint: {
        browseEndpoint: { browseId } } } : {}) }] } } });
  const twoRow = (title, subtitle, browseId) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: subtitle }] },
      navigationEndpoint: { browseEndpoint: { browseId } },
      thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: {
        thumbnails: [{ url: 'http://img/' + browseId, width: 226 }] } } },
    } });
  const carousel = (title, items, more) => ({
    musicCarouselShelfRenderer: {
      header: { musicCarouselShelfBasicHeaderRenderer: {
        title: { runs: [{ text: title }] },
        ...(more ? { moreContentButton: { buttonRenderer: {
          navigationEndpoint: { browseEndpoint: more } } } } : {}),
      } },
      contents: items } });
  const artistJson = {
    header: { musicImmersiveHeaderRenderer: {
      title: { runs: [{ text: 'Drake' }] },
      description: { runs: [{ text: 'Historia dele.\nDe Wikipedia (x)' }] },
      thumbnail: { musicThumbnailRenderer: { thumbnail: {
        thumbnails: [{ url: 'http://img/hero', width: 816 }] } } },
      subscriptionButton: { subscribeButtonRenderer: {
        subscriberCountText: { runs: [{ text: '33,4 mi' }] } } },
    } },
    contents: { singleColumnBrowseResultsRenderer: { tabs: [{
      tabRenderer: { content: { sectionListRenderer: { contents: [
        { musicShelfRenderer: { contents: [{
          musicResponsiveListItemRenderer: {
            playlistItemData: { videoId: 'abcdefghijk' },
            flexColumns: [flexCol("God's Plan"),
              flexCol('Drake', 'UCxxx'), flexCol('Tocou 2,5 bi vezes'),
              flexCol('Scorpion')],
          } }] } },
        carousel('Álbuns', [twoRow('Scorpion', '2025', 'MPREb_1')],
          { browseId: 'MPADUCxxx', params: 'ggMI' }),
        carousel('Singles e EPs',
          [twoRow('Single X', 'Single • 2025', 'MPREb_2')]),
        carousel('Incluído em',
          [twoRow('Presenting Drake', 'Playlist', 'VLPL1')]),
        carousel('Playlists de Drake',
          [twoRow('Featuring Drake', 'Playlist', 'VLPL2')]),
        carousel('Vídeos', [twoRow('Clipe', 'Drake', 'MPREb_9')]),
        carousel('Os fãs também podem gostar de...',
          [twoRow('Don Toliver', '103 mi ouvintes mensais', 'UCyyy')]),
        { musicDescriptionShelfRenderer: {
          description: { runs: [{ text: 'Historia dele.' }] },
          subheader: { runs: [{ text: '25 bi visualizações' }] } } },
      ] } } } }] } },
  };
  const ap = parseArtistPage(artistJson, 'UCxxx');
  assert.strictEqual(ap.name, 'Drake');
  assert.strictEqual(ap.subs, '33,4 mi');
  assert.strictEqual(ap.views, '25 bi visualizações');
  assert.strictEqual(ap.about, 'Historia dele.');
  assert.strictEqual(ap.top.length, 1);
  assert.strictEqual(ap.top[0].plays, '2,5 bi');
  assert.strictEqual(ap.top[0].album, 'Scorpion');
  assert.strictEqual(ap.top[0].artistId, 'UCxxx');
  assert.strictEqual(ap.albums[0].browseId, 'MPREb_1');
  assert.strictEqual(ap.albumsMore.browseId, 'MPADUCxxx');
  assert.strictEqual(ap.singles.length, 1);
  assert.deepStrictEqual(ap.playlists.map(p => p.browseId),
    ['VLPL1', 'VLPL2']);
  assert.strictEqual(ap.related[0].title, 'Don Toliver');
  // album: header + faixas com duracao e capa do album
  const albumJson = { contents: { twoColumnBrowseResultsRenderer: {
    tabs: [{ tabRenderer: { content: { sectionListRenderer: {
      contents: [
        { musicResponsiveHeaderRenderer: {
          title: { runs: [{ text: 'Scorpion' }] },
          subtitle: { runs: [{ text: 'Álbum • 2018' }] },
          secondSubtitle: { runs: [{ text: '25 músicas' }] },
          thumbnail: { musicThumbnailRenderer: { thumbnail: {
            thumbnails: [{ url: 'http://img/capa', width: 544 }] } } },
        } },
      ] } } } }],
    secondaryContents: { sectionListRenderer: { contents: [
      { musicShelfRenderer: { contents: [{
        musicResponsiveListItemRenderer: {
          playlistItemData: { videoId: 'abcdefghijk' },
          flexColumns: [flexCol("God's Plan"), flexCol('Drake', 'UCxxx'),
            flexCol('Tocou 2,5 bi vezes')],
          fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: {
            text: { runs: [{ text: '3:19' }] } } }],
        } }] } },
    ] } },
  } } };
  const alb = parseCollectionPage(albumJson, 'MPREb_1');
  assert.strictEqual(alb.title, 'Scorpion');
  assert.strictEqual(alb.songs.length, 1);
  assert.strictEqual(alb.songs[0].duration, 199);
  assert.strictEqual(alb.songs[0].image, 'http://img/capa');
  assert.strictEqual(alb.year, '2018');
  assert.strictEqual(alb.type, 'Álbum');
  assert.strictEqual(alb.totalDuration, 199);
  assert.strictEqual(alb.songs[0].album, 'Scorpion');
  assert.strictEqual(alb.songs[0].albumId, 'MPREb_1');
  // album real (formato NITROUS): artista no strapline, faixa sem
  // artista proprio, prateleira relacionada na coluna secundaria
  const nitrousJson = { contents: { twoColumnBrowseResultsRenderer: {
    tabs: [{ tabRenderer: { content: { sectionListRenderer: {
      contents: [{ musicResponsiveHeaderRenderer: {
        title: { runs: [{ text: 'NITROUS' }] },
        subtitle: { runs: [{ text: 'Álbum' }, { text: ' • ' },
          { text: '2026' }] },
        secondSubtitle: { runs: [{ text: '16 músicas • 43 minutos' }] },
        straplineTextOne: { runs: [{ text: 'Don Toliver',
          navigationEndpoint: { browseEndpoint: {
            browseId: 'UCSzWQmDsKG37iKN2vw1G-2Q' } } }] },
        thumbnail: { musicThumbnailRenderer: { thumbnail: {
          thumbnails: [{ url: 'http://img/nitrous', width: 544 }] } } },
      } }] } } } }],
    secondaryContents: { sectionListRenderer: { contents: [
      { musicShelfRenderer: { contents: [{
        musicResponsiveListItemRenderer: {
          playlistItemData: { videoId: 'abcdefghijk' },
          flexColumns: [flexCol('CENTERSTAGE')],
          fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: {
            text: { runs: [{ text: '2:16' }] } } }],
        } }] } },
      carousel('Outras versões',
        [twoRow('NITROUS', 'Álbum • Don Toliver • 2026', 'MPREb_outra')]),
    ] } },
  } } };
  const nit = parseCollectionPage(nitrousJson, 'MPREb_guBwKxyD5gR');
  assert.strictEqual(nit.artist, 'Don Toliver');
  assert.strictEqual(nit.artistId, 'UCSzWQmDsKG37iKN2vw1G-2Q');
  assert.strictEqual(nit.year, '2026');
  assert.strictEqual(nit.songs[0].artist, 'Don Toliver');
  assert.strictEqual(nit.songs[0].album, 'NITROUS');
  assert.strictEqual(nit.related[0].title, 'Outras versões');
  assert.strictEqual(nit.related[0].items[0].browseId, 'MPREb_outra');
  // busca de albuns: linha MPRE com artista/ano, dedupe, ignora faixa
  const albumRow = (title, browseId) => ({
    musicResponsiveListItemRenderer: {
      navigationEndpoint: { browseEndpoint: { browseId } },
      flexColumns: [flexCol(title),
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
          { text: 'Álbum' }, { text: ' • ' },
          { text: 'Don Toliver', navigationEndpoint: {
            browseEndpoint: { browseId: 'UCSzWQmDsKG37iKN2vw1G-2Q' } } },
          { text: ' • ' }, { text: '2026' }] } } }],
      thumbnail: { musicThumbnailRenderer: { thumbnail: {
        thumbnails: [{ url: 'http://img/' + browseId }] } } },
    } });
  const foundAlbums = parseAlbumSearch({ contents: [
    albumRow('NITROUS', 'MPREb_guBwKxyD5gR'),
    albumRow('NITROUS', 'MPREb_guBwKxyD5gR'),
    albumRow('Faixa solta', 'UCnaoealbum')] });
  assert.strictEqual(foundAlbums.length, 1);
  assert.strictEqual(foundAlbums[0].title, 'NITROUS');
  assert.strictEqual(foundAlbums[0].artist, 'Don Toliver');
  assert.strictEqual(foundAlbums[0].year, '2026');
  assert.strictEqual(foundAlbums[0].subtitle,
    'Álbum • Don Toliver • 2026');
  assert.strictEqual(parseAlbumSearchRow(
    albumRow('X', 'VLPL1').musicResponsiveListItemRenderer), null);
  // discografia: grade de twoRow sem duplicar
  const disco = parseDiscography({ contents: [
    twoRow('A', 'Álbum • 2020', 'MPREb_a'),
    twoRow('A', 'Álbum • 2020', 'MPREb_a'),
    twoRow('B', 'Álbum • 2019', 'MPREb_b')] });
  assert.deepStrictEqual(disco.map(d => d.title), ['A', 'B']);
  // avatar do perfil sobrevive ao merge (objeto inteiro por updatedAt)
  const mAvatar = mergeData(
    { taste_profiles_v2: S([{ id: 'p1', name: 'Um', color: 0,
        avatar: 'preset:goat', updatedAt: 200 }]) },
    { taste_profiles_v2: S([{ id: 'p1', name: 'Um', color: 0,
        updatedAt: 100 }]) }, true);
  assert.strictEqual(
    JSON.parse(mAvatar.taste_profiles_v2.v)[0].avatar, 'preset:goat');
  console.log('test-pc: tudo certo');
})().catch(e => { console.error(e); process.exit(1); });
