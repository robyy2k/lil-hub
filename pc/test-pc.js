'use strict';
/* Testes sem rede: mesclagem igual Android, transporte Firebase
   (chunks/generation/erros) e parsers do YouTube Music. */
const assert = require('assert');
const { mergeData, exportData, deviceKey } = require('./merge');
const { Firebase, CHUNK } = require('./firebase');
const { parseSearchRow, parseRadioRow, parseClock } = require('./ytm');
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
// perfis: uniao por id, exclusao vence edicao antiga, convidado fica
m = mergeData(
  { taste_profiles_v2: S([{ id: 'p1', name: 'Um', color: 0, updatedAt: 10 },
      { id: 'convidado', name: 'Convidado', color: 3, updatedAt: 0 }]),
    taste_profiles_deleted: S({ p2: 100 }) },
  { taste_profiles_v2: S([{ id: 'p2', name: 'Dois', color: 1, updatedAt: 50 },
      { id: 'p3', name: 'Tres', color: 2, updatedAt: 5 }]) }, true);
assert.deepStrictEqual(JSON.parse(m.taste_profiles_v2.v)
  .map(p => p.id), ['p1', 'p3', 'convidado']);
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
      googleOAuthClientSecret: 's' },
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
  console.log('test-pc: tudo certo');
})().catch(e => { console.error(e); process.exit(1); });
