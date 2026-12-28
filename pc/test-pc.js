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
  parsePlaylistSearch, parsePlaylistSearchRow,
  parseArtistPage, parseCollectionPage, parseDiscography } =
  require('./ytm');
const { createSessionStore } = require('./session-store');
const LilBackup = require('./backup');
const SS = require('./skip');
const R = require('./reco');
const F = require('./features');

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
// Trakt vinculado e na conta/perfil: chaves sincronizam,
// cache e copia local pc_* ficam neste aparelho
{
  const tp = { trakt_client_id_perfil1: S('cid'),
    trakt_token_perfil1: S('tok'),
    trakt_refresh_perfil1: S('ref'),
    trakt_expires_perfil1: L(123),
    trakt_use_perfil1: { t: 'b', v: true },
    trakt_cache_perfil1: S('{}'),
    pc_trakt_perfil1: S('{}') };
  const texp = exportData(tp, true, true);
  assert.ok(texp.trakt_token_perfil1
    && texp.trakt_refresh_perfil1
    && texp.trakt_use_perfil1);
  assert.ok(!texp.trakt_cache_perfil1
    && !texp.pc_trakt_perfil1);
  assert.ok(!deviceKey('trakt_token_perfil1')
    && deviceKey('trakt_cache_perfil1'));
  const noSecrets = exportData(tp, false, false);
  assert.ok(!noSecrets.trakt_token_perfil1
    && noSecrets.trakt_use_perfil1);
  // PC recem-atualizado publica vazio com carimbo novo
  // (toggle ligado sem credencial): token da conta fica
  m = mergeData(
    { trakt_client_id_perfil1: S(''),
      trakt_token_perfil1: S(''),
      trakt_refresh_perfil1: S(''),
      trakt_use_perfil1: { t: 'b', v: true },
      lilhub_key_at: S({ trakt_token_perfil1: 900,
        trakt_use_perfil1: 900 }) },
    Object.assign({}, tp,
      { lilhub_key_at: S({ trakt_token_perfil1: 100,
          trakt_use_perfil1: 100 }) }),
    false);
  assert.strictEqual(m.trakt_token_perfil1.v, 'tok');
  assert.strictEqual(m.trakt_client_id_perfil1.v, 'cid');
  assert.strictEqual(m.trakt_refresh_perfil1.v, 'ref');
  assert.strictEqual(m.trakt_use_perfil1.v, true);
  // desconectar de verdade (vazio + use=false, carimbo
  // novo) continua propagando pros outros aparelhos
  m = mergeData(
    { trakt_client_id_perfil1: S(''),
      trakt_token_perfil1: S(''),
      trakt_refresh_perfil1: S(''),
      trakt_expires_perfil1: L(0),
      trakt_use_perfil1: { t: 'b', v: false },
      lilhub_key_at: S({ trakt_token_perfil1: 900,
        trakt_use_perfil1: 900 }) },
    Object.assign({}, tp,
      { lilhub_key_at: S({ trakt_token_perfil1: 100,
          trakt_use_perfil1: 100 }) }),
    false);
  assert.strictEqual(m.trakt_token_perfil1.v, '');
  assert.strictEqual(m.trakt_use_perfil1.v, false);
  // e o inverso: desconexao na conta apaga o token local
  m = mergeData(
    Object.assign({}, tp,
      { lilhub_key_at: S({ trakt_token_perfil1: 100,
          trakt_use_perfil1: 100 }) }),
    { trakt_token_perfil1: S(''),
      trakt_use_perfil1: { t: 'b', v: false },
      lilhub_key_at: S({ trakt_token_perfil1: 900,
        trakt_use_perfil1: 900 }) },
    true);
  assert.strictEqual(m.trakt_token_perfil1.v, '');
  assert.strictEqual(m.trakt_use_perfil1.v, false);
  // reconectar depois da desconexao: token novo vence
  m = mergeData(
    Object.assign({}, tp,
      { lilhub_key_at: S({ trakt_token_perfil1: 1000,
          trakt_use_perfil1: 1000 }) }),
    { trakt_token_perfil1: S(''),
      trakt_use_perfil1: { t: 'b', v: false },
      lilhub_key_at: S({ trakt_token_perfil1: 900,
        trakt_use_perfil1: 900 }) },
    true);
  assert.strictEqual(m.trakt_token_perfil1.v, 'tok');
  assert.strictEqual(m.trakt_use_perfil1.v, true);
  // fiacao no app: vazio so no desconectar explicito e
  // restauracao ao abrir/quando o pacote da conta pousa
  const appTraktSync = require('fs')
    .readFileSync(__dirname + '/app.js', 'utf8');
  assert.ok(appTraktSync.includes(
    'opts && opts.explicitDisconnect'));
  assert.ok(appTraktSync.includes(
    '{ explicitDisconnect: true }'));
  assert.ok(appTraktSync.includes(
    'function traktRestoreFromAccount()'));
  assert.ok((appTraktSync.match(
    /traktRestoreFromAccount\(\)/g) || []).length >= 4);
}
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
  && isPrivateHost('192.168.1.50') && isPrivateHost('172.16.0.1')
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

// ultima fonte sincronizada: uniao por entrada, recente
// vence, url/headers de fora nunca entram, perfil apagado
// sai pela lapide, chave nao e deviceKey (sincroniza)
assert.ok(!deviceKey('cine_last_source_v2'));
{
  const entry = (over) => Object.assign({
    profile: 'p1', id: 'tt9', type: 'series', season: 1,
    episode: 2, mode: 'dub', origin: 'King Cine',
    name: 'King Cine · 1080p Dublado',
    title: 'Black Clover S01E02\narquivo.mkv',
    infoHash: '', fileIdx: -1, quality: '1080p',
    updatedAt: 100 }, over || {});
  m = mergeData(
    { cine_last_source_v2: S([entry(),
        entry({ episode: 3, updatedAt: 300 })]) },
    { cine_last_source_v2: S([
        entry({ origin: 'Outro', updatedAt: 200,
          url: 'https://exemplo.invalid/x?token=segredo',
          headers: { Authorization: 'Bearer segredo' } }),
        entry({ profile: 'p2', updatedAt: 400 })]),
      taste_profiles_deleted: S({ p2: 500 }) }, true);
  const merged = JSON.parse(m.cine_last_source_v2.v);
  assert.strictEqual(merged.length, 2);
  assert.strictEqual(merged.find(e => e.episode === 2).origin,
    'Outro');
  assert.ok(!JSON.stringify(merged).includes('segredo'));
  assert.ok(!JSON.stringify(merged).includes('http'));
  // preferencia: episodio exato (origem+nome+titulo) na
  // frente; proximo episodio usa a origem do titulo
  const sources = [
    { origin: 'Rapido', name: '1080p', title: 'x',
      label: '1080p', url: 'u1', dubbed: true },
    { origin: 'King Cine', name: '720p Dublado',
      title: 'y', label: '720p', url: 'u2', dubbed: true },
    { origin: 'King Cine', name: '1080p Dublado',
      title: 'Black Clover S01E02\narquivo.mkv',
      label: '1080p', url: 'u3', dubbed: true },
  ];
  const entries = F.upsertLastSource([], [
    entry({ updatedAt: 100 }),
    entry({ season: -1, episode: -1, name: '', title: '',
      updatedAt: 100 })]);
  let ordered = F.preferLastSource(sources, entries, {
    profile: 'p1', id: 'tt9', season: 1, episode: 2,
    mode: 'dub' });
  assert.strictEqual(ordered[0].url, 'u3');
  ordered = F.preferLastSource(sources, entries, {
    profile: 'p1', id: 'tt9', season: 1, episode: 3,
    mode: 'dub' });
  assert.strictEqual(ordered[0].origin, 'King Cine');
  assert.strictEqual(ordered[0].url, 'u3');
  // outro perfil/modo nao herda a preferencia
  ordered = F.preferLastSource(sources, entries, {
    profile: 'p2', id: 'tt9', season: 1, episode: 2,
    mode: 'dub' });
  assert.strictEqual(ordered[0].url, 'u1');
  ordered = F.preferLastSource(sources, entries, {
    profile: 'p1', id: 'tt9', season: 1, episode: 2,
    mode: 'leg' });
  assert.strictEqual(ordered[0].url, 'u1');
  // infoHash casa mesmo com rotulo diferente; Torrentio/RD
  // (PC) e Torrentio (Android) sao a mesma origem
  assert.strictEqual(F.sourceMatchRank(
    { origin: 'Torrentio', name: 'a', title: 'b',
      infoHash: 'a'.repeat(40) },
    { origin: 'Torrentio/RD', name: 'c', title: 'd',
      infoHash: 'A'.repeat(40) }), 3);
  assert.strictEqual(F.scrubSourceField(
    'veja https://exemplo.invalid/?token=x', 160), '');
}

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

  /* Persistencia Google/PC: reabrir renova idToken pelo
     refresh guardado; offline mantem; revogado limpa com
     aviso; logout explicito limpa. */
  {
    let stored = { uid: 'uid-google', email: 'g@b.c',
      provider: 'google.com', idToken: 'velho',
      refreshToken: 'refresh-google', expiresAt: 1 };
    const store = { get: () => stored,
      set: value => { stored = value; },
      status: () => ({ storage: 'encrypted-file',
        warningCode: '', warning: '' }) };
    let mode = 'ok';
    const fetchRestore = async (url, opts) => {
      assert.ok(url.includes('securetoken.googleapis.com'));
      assert.ok(String(opts.body)
        .includes('grant_type=refresh_token'));
      if (mode === 'offline') throw new Error('offline');
      if (mode === 'revoked') return { status: 400,
        text: async () => JSON.stringify({ error: {
          message: 'TOKEN_EXPIRED' } }) };
      return { status: 200, text: async () =>
        JSON.stringify({ id_token: 'novo',
          refresh_token: 'refresh-google-2',
          expires_in: '3600', user_id: 'uid-google' }) };
    };
    const reopenedFb = new Firebase(
      { apiKey: 'k', projectId: 'proj' }, store,
      fetchRestore);
    let restored = await reopenedFb.restoreSession();
    assert.ok(restored.logged
      && restored.provider === 'google.com');
    assert.strictEqual(stored.idToken, 'novo');
    assert.strictEqual(stored.refreshToken,
      'refresh-google-2');
    stored.expiresAt = 1;
    mode = 'offline';
    restored = await reopenedFb.restoreSession(
      { force: true });
    assert.ok(restored.logged,
      'offline nao desloga');
    assert.strictEqual(restored.sessionNoticeCode,
      'session-offline');
    assert.ok(stored && stored.refreshToken);
    mode = 'revoked';
    restored = await reopenedFb.restoreSession(
      { force: true });
    assert.ok(!restored.logged && stored === null,
      'revogado limpa credencial');
    assert.strictEqual(restored.sessionNoticeCode,
      'session-revoked');
    assert.ok(restored.sessionNotice.includes('Entre de novo'));
    stored = { uid: 'uid-google', provider: 'google.com',
      idToken: 'novo', refreshToken: 'refresh-google-2',
      expiresAt: Date.now() + 3600000 };
    reopenedFb.logout();
    assert.ok(stored === null && !reopenedFb.logged(),
      'logout explicito limpa');
  }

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
  assert.strictEqual(alb.songs[0].image, 'https://img/capa');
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
  // busca de playlists: linha VL, dedupe, privada/radio fora
  const playlistRow = (title, browseId, author) => ({
    musicResponsiveListItemRenderer: {
      navigationEndpoint: { browseEndpoint: { browseId } },
      flexColumns: [flexCol(title),
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
          { text: 'Playlist' }, { text: ' \u2022 ' },
          { text: author }, { text: ' \u2022 ' },
          { text: '42 musicas' }] } } }],
      thumbnail: { musicThumbnailRenderer: { thumbnail: {
        thumbnails: [{ url: 'http://img/' + browseId }] } } },
    } });
  const foundPlaylists = parsePlaylistSearch({ contents: [
    playlistRow('Trap Pesado', 'VLPL12345678', 'YouTube Music'),
    playlistRow('Trap Pesado', 'VLPL12345678', 'YouTube Music'),
    playlistRow('Assistir depois', 'VLWL12345678', 'Voce'),
    playlistRow('Radio', 'VLRD12345678', 'Voce'),
    twoRow('Funk Hits', 'Playlist', 'VLPL87654321'),
    twoRow('Album solto', 'Album', 'MPREb_x')] });
  assert.deepStrictEqual(
    foundPlaylists.map(x => x.browseId),
    ['VLPL12345678', 'VLPL87654321']);
  assert.strictEqual(foundPlaylists[0].kind, 'playlist');
  assert.strictEqual(foundPlaylists[0].artist, 'YouTube Music');
  assert.ok(foundPlaylists[0].subtitle.includes('42'));
  assert.strictEqual(parsePlaylistSearchRow(
    playlistRow('X', 'MPREb_x', 'A')
      .musicResponsiveListItemRenderer), null);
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
  // rolagem do Droppi Cine (20/12): nunca voltar pro inicio sozinho
  // e categorias/fileiras sem pilula pra arrastar embaixo
  {
    const fs = require('fs');
    const appJs = fs.readFileSync(__dirname + '/app.js', 'utf8');
    const css = fs.readFileSync(__dirname + '/style.css', 'utf8');
    const extract = name => {
      const m = appJs.match(new RegExp(
        'function ' + name + '\\([\\s\\S]*?\\n}\\n'));
      assert.ok(m, 'funcao ' + name + ' existe');
      return eval('(' + m[0] + ')');
    };
    const involuntary = extract('scrollJumpIsInvoluntary');
    // salto brusco pro topo sem a pessoa rolar: involuntario
    assert.strictEqual(
      involuntary(3000, 0, 100000, 0, false), true);
    // pessoa rolando pra cima agora: nunca barrar
    assert.strictEqual(
      involuntary(3000, 0, 100000, 99500, false), false);
    // troca de tela pedida: topo e o certo
    assert.strictEqual(
      involuntary(3000, 0, 100000, 0, true), false);
    // posicao rasa ou destino que nao e o topo: nao e salto
    assert.strictEqual(involuntary(300, 0, 100000, 0, false), false);
    assert.strictEqual(
      involuntary(3000, 1200, 100000, 0, false), false);
    const can = extract('hscrollCan');
    assert.deepStrictEqual(can(0, 918, 557),
      { left: false, right: true });
    assert.deepStrictEqual(can(361, 918, 557),
      { left: true, right: false });
    assert.deepStrictEqual(can(0, 500, 557),
      { left: false, right: false });
    // destaque de altura fixa, sem min-height inline variavel
    assert.ok(/\.hero \{[^}]*height: 352px/.test(css));
    assert.ok(!appJs.includes('style="min-height:300px"'));
    // destaque nao redesenha fora da vista nem com foco dentro
    assert.ok(appJs.includes('box.offsetTop + box.offsetHeight'));
    assert.ok(appJs.includes('box.contains(document.activeElement)'));
    // refresh interno preserva; menu novo vai pro topo
    assert.ok(appJs.includes("setView(view, { preserve: true })"));
    assert.ok(appJs.includes('rerenderPreservingScroll'));
    assert.ok(appJs.includes('bindViewScrollGuard'));
    // sem pilula: barra lateral some, setas/roda/arrastar/teclado
    assert.ok(css.includes('.hscroll::-webkit-scrollbar'));
    assert.ok(/\.hscroll::-webkit-scrollbar \{ display: none/.test(css));
    assert.ok(!css.includes('.row-arrows'));
    assert.ok(appJs.includes('hscrollArrowsHtml'));
    // rodinha NAO rola fileira pro lado (21/12): wheel so no
    // guarda de rolagem vertical da pagina
    const bindH = appJs.slice(
      appJs.indexOf('function bindHScroll'),
      appJs.indexOf('function bindViewScrollGuard'));
    assert.ok(!bindH.includes("'wheel'"),
      'bindHScroll sem wheel lateral');
    assert.ok(bindH.includes('ArrowLeft'));
    assert.ok(appJs.includes("addEventListener('wheel'"),
      'guarda vertical mantem wheel passivo');
    assert.ok(appJs.includes("addEventListener('pointermove'"));
    assert.ok(appJs.includes("'ArrowLeft'"));
    // categorias intactas, lupa no canto fora da fileira
    ['4K', 'Dorama', 'Anime', 'Terror', 'Comédia', 'Ação',
     'Romance', 'Suspense', 'Drama', 'Animação'].forEach(c =>
      assert.ok(appJs.includes("'" + c + "'"), 'categoria ' + c));
    assert.ok(appJs.includes('chips cine-cats hscroll'));
    // regressao 25/12: cardHtml nao pode referenciar variavel
    // inexistente (actions) — quebrava a grade de TODAS as
    // categorias (402 titulos, nenhum card). So traktCardHtml,
    // que recebe actions por parametro, usa wl-actions.
    const cardFn = appJs.slice(appJs.indexOf('function cardHtml'),
      appJs.indexOf('function rowHtml'));
    assert.ok(!cardFn.includes('actions'),
      'cardHtml sem actions indefinido');
    assert.ok(!cardFn.includes('wl-actions'),
      'cardHtml sem botoes da Watchlist');
  }

  // Connect v2: v1 vira sessao/fila do perfil, gate, corrida,
  // merge preservando outro perfil, heartbeat nao volta claim
  const CN = require('./connect');
  const CT = 1000000;
  const csong = { id: 'x1', title: 'X', artist: 'A' };
  const cdoc = CN.parseDoc(
    { v: 1, device: 'cel-1', kind: 'android', song: csong,
      posMs: 30000, durMs: 200000, playing: true,
      profile: 'perfil1', updatedAt: CT, seq: 3 },
    { songs: [csong], index: 0, at: CT, device: 'cel-1' });
  assert.strictEqual(
    cdoc.now.sessions.perfil1.activeDeviceId, 'cel-1');
  assert.strictEqual(cdoc.queue.byProfile.perfil1.songs.length, 1);
  assert.strictEqual(CN.gateDecision({ nowDoc: cdoc.now,
    profileId: 'perfil1', myDeviceId: 'pc-1',
    nowMs: CT + 5000 }).action, 'dialog');
  assert.strictEqual(CN.gateDecision({ nowDoc: cdoc.now,
    profileId: 'perfil2', myDeviceId: 'pc-1',
    nowMs: CT + 5000 }).action, 'play');
  assert.strictEqual(CN.gateDecision({ nowDoc: cdoc.now,
    profileId: 'perfil1', myDeviceId: 'pc-1',
    nowMs: CT + 21000 }).action, 'play');
  const cclaim = CN.claimSession(cdoc.now.sessions.perfil1, {
    profileId: 'perfil1', deviceId: 'pc-1', deviceName: 'PC',
    platform: 'pc', nowMs: CT + 5000, seq: 1 });
  assert.strictEqual(cclaim.posMs, 35000);
  const cmerged = CN.mergeWrite(cdoc, {
    device: { deviceId: 'pc-1', deviceName: 'PC',
      platform: 'pc', profileId: 'perfil1',
      lastSeen: CT + 5000, isPlaying: true },
    session: cclaim,
  }, CT + 5000);
  const chb = CN.mergeWrite(cmerged, {
    session: Object.assign({}, cdoc.now.sessions.perfil1,
      { updatedAt: CT + 6000 }),
    heartbeat: true,
  }, CT + 6000);
  assert.strictEqual(chb.skippedSession, true);
  assert.strictEqual(
    chb.now.sessions.perfil1.activeDeviceId, 'pc-1');
  // fonte unica: next pre-carregado faz teardown do anterior
  const mkEl = () => ({ paused: true, src: '', dataset: {},
    pause() { this.paused = true; },
    removeAttribute() { this.src = ''; }, load() {} });
  const els = [mkEl(), mkEl()];
  const pb = CN.createPlayback({ elements: els, log: () => {} });
  let begun = pb.begin(false);
  begun.el.src = 'a'; begun.el.paused = false;
  els[1].dataset.preloadedFor = 's2'; els[1].src = 'b';
  begun = pb.begin(true);
  assert.strictEqual(els[0].paused, true);
  assert.strictEqual(els[0].src, '');
  assert.strictEqual(begun.el, els[1]);
  assert.strictEqual(
    pb.tryAdvance('manual', null, 1000), true);
  assert.strictEqual(
    pb.tryAdvance('ended', begun.seq, 1200), false);


  // Continuar: 1 card por obra, updatedAt mais recente vence,
  // titulo romaji x pt-BR da mesma obra nao duplica
  const MG = require('./merge');
  const canon = t => /kusuriya/i.test(t || '')
    ? 'Diários de uma Apotecária' : t;
  const cont = MG.dedupeContinue([
    { id: 'ttK', title: 'Kusuriya no Hitorigoto',
      season: 1, episode: 1, pos: 960, dur: 1440,
      profile: 'perfil1', updatedAt: 1000 },
    { id: 'ttK', title: 'Diários de uma Apotecária',
      season: 1, episode: 1, pos: 1020, dur: 1440,
      profile: 'perfil1', updatedAt: 2000 },
    { id: 'ttK', title: 'Diários de uma Apotecária',
      season: 1, episode: 1, pos: 500, dur: 1440,
      profile: 'perfil2', updatedAt: 3000 },
  ], canon);
  assert.strictEqual(cont.length, 2, 'obra+perfil unicos');
  assert.strictEqual(cont[0].profile, 'perfil2');
  assert.strictEqual(cont[1].pos, 1020, 'mais recente vence');
  const contMerged = MG.mergeData(
    { cine_continue: S([{ id: 'a1', title: 'Kusuriya',
        season: 1, episode: 1, pos: 960, updatedAt: 1000 }]) },
    { cine_continue: S([{ id: 'a1',
        title: 'Diários de uma Apotecária', season: 1,
        episode: 1, pos: 1020, updatedAt: 2000 }]) }, true);
  assert.strictEqual(
    JSON.parse(contMerged.cine_continue.v).length, 1);

  // Connect comandos: schema, dedupe, expiracao, volume, fila,
  // heartbeat do ativo nao apaga comando pendente
  const cmd = CN.buildCommand({
    originDeviceId: 'pc-1', targetDeviceId: 'cel-1',
    profileId: 'perfil1', type: 'seek',
    payload: { posMs: 45000 }, nowMs: CT });
  assert.ok(cmd.commandId && cmd.expiresAt > cmd.createdAt);
  const vOpts = { profileId: 'perfil1',
    myDeviceId: 'cel-1', nowMs: CT + 1000,
    seen: new Set(), lastCommandId: '' };
  assert.strictEqual(
    CN.validateCommand(cmd, vOpts).ok, true);
  assert.strictEqual(CN.validateCommand(cmd,
    Object.assign({}, vOpts,
      { seen: new Set([cmd.commandId]) })).reason,
    'duplicate');
  assert.strictEqual(CN.validateCommand(cmd,
    Object.assign({}, vOpts,
      { lastCommandId: cmd.commandId })).reason,
    'duplicate');
  assert.strictEqual(CN.validateCommand(cmd,
    Object.assign({}, vOpts, { profileId: 'perfil2' }))
    .reason, 'profile');
  assert.strictEqual(CN.validateCommand(cmd,
    Object.assign({}, vOpts, { myDeviceId: 'outro' }))
    .reason, 'target');
  assert.strictEqual(CN.validateCommand(cmd,
    Object.assign({}, vOpts,
      { nowMs: CT + CN.COMMAND_TTL_MS + 1 })).reason,
    'expired');
  assert.strictEqual(CN.volumeAfter(40, { delta: 15 }), 55);
  assert.strictEqual(CN.volumeAfter(40, { level: 130 }), 100);
  assert.strictEqual(CN.volumeAfter(40, { delta: -90 }), 0);
  const qCmd = CN.applyQueueCommand(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }], 0,
    CN.buildCommand({ originDeviceId: 'pc-1',
      targetDeviceId: 'cel-1', profileId: 'perfil1',
      type: 'queueAdd',
      payload: { song: { id: 'd' }, position: 'next' },
      nowMs: CT }));
  assert.deepStrictEqual(qCmd.queue.map(x => x.id),
    ['a', 'd', 'b', 'c']);
  const qRm = CN.applyQueueCommand(qCmd.queue, qCmd.index,
    CN.buildCommand({ originDeviceId: 'pc-1',
      targetDeviceId: 'cel-1', profileId: 'perfil1',
      type: 'queueRemove',
      payload: { index: 0, songId: 'a' }, nowMs: CT }));
  assert.strictEqual(qRm.changed, false,
    'nao remove a faixa atual');
  // patch de comando sobre snapshot novo + heartbeat preserva
  const cmdPc = CN.buildCommand({
    originDeviceId: 'cel-1', targetDeviceId: 'pc-1',
    profileId: 'perfil1', type: 'pause', payload: {},
    nowMs: CT + 7000 });
  const docCmd = CN.mergeWrite(cmerged,
    { command: cmdPc }, CT + 7000);
  assert.strictEqual(
    docCmd.now.sessions.perfil1.command.commandId,
    cmdPc.commandId);
  assert.strictEqual(
    docCmd.now.sessions.perfil1.activeDeviceId, 'pc-1',
    'comando nao troca o ativo');
  const docHb = CN.mergeWrite(docCmd, {
    session: Object.assign({},
      docCmd.now.sessions.perfil1,
      { command: null, updatedAt: CT + 8000 }),
    heartbeat: true,
  }, CT + 8000);
  assert.strictEqual(
    docHb.now.sessions.perfil1.command.commandId,
    cmdPc.commandId, 'heartbeat nao apaga comando pendente');
  const docAck = CN.mergeWrite(docCmd, {
    session: Object.assign({},
      docCmd.now.sessions.perfil1,
      { command: null, lastCommandId: cmdPc.commandId,
        updatedAt: CT + 9000 }),
    heartbeat: true,
  }, CT + 9000);
  assert.strictEqual(
    docAck.now.sessions.perfil1.command, null,
    'ack limpa o comando');
  // Connect canonico unico + leitura legada das duas
  // frentes: comando so em sessions[pid].command, volume
  // 0..100, aliases/payloads antigos normalizados, dedupe
  // dual-location, heartbeat preserva, ack limpa, expirado
  // poda, escrita nunca volta pro commands[pid] legado.
  const CT2 = CT + 100000;
  const sessAndroid = {
    profileId: 'perfil1', activeDeviceId: 'cel-1',
    deviceName: 'Celular', platform: 'phone',
    song: csong, posMs: 1000, durMs: 200000, playing: true,
    released: false, updatedAt: CT2,
    sessionUpdatedAt: CT2, seq: 1, commandId: 'claim-1',
    volume: 0.65, lastCommandId: '', commandAckAt: 0,
    command: null,
  };
  // sessao legada Android volume 0..1 vira 65; canonico 1%
  // com volumeScale nao vira 100%
  let docLeg = CN.parseDoc(
    { v: 2, updatedAt: CT2,
      sessions: { perfil1: sessAndroid }, devices: {} },
    null);
  assert.strictEqual(docLeg.now.sessions.perfil1.volume, 65);
  assert.strictEqual(
    docLeg.now.sessions.perfil1.volumeScale, 100);
  docLeg = CN.parseDoc(
    { v: 2, updatedAt: CT2, sessions: { perfil1:
      Object.assign({}, sessAndroid,
        { volume: 1, volumeScale: 100 }) }, devices: {} },
    null);
  assert.strictEqual(docLeg.now.sessions.perfil1.volume, 1);
  // comando legado em now.commands[pid]: queuePlayNext +
  // volume fracionario dobram pro canonico na sessao
  const legacyCmd = {
    commandId: 'leg-1', targetDeviceId: 'cel-1',
    originDeviceId: 'pc-1', profileId: 'perfil1',
    type: 'queuePlayNext',
    payload: { song: { id: 'd', title: 'D' } },
    createdAt: CT2 + 1000,
  };
  docLeg = CN.parseDoc(
    { v: 2, updatedAt: CT2,
      sessions: { perfil1: sessAndroid }, devices: {},
      commands: { perfil1: legacyCmd } }, null);
  assert.strictEqual(
    docLeg.now.sessions.perfil1.command.type, 'queueAdd');
  assert.strictEqual(
    docLeg.now.sessions.perfil1.command.payload.position,
    'next');
  assert.strictEqual(
    docLeg.now.sessions.perfil1.command.expiresAt,
    CT2 + 1000 + CN.COMMAND_TTL_MS);
  assert.ok(!docLeg.now.commands);
  // dual-location mesmo commandId = um so; ackado some
  const canonSame = CN.buildCommand({
    commandId: 'leg-1', originDeviceId: 'pc-1',
    targetDeviceId: 'cel-1', profileId: 'perfil1',
    type: 'queueAdd',
    payload: { song: { id: 'd' }, position: 'next' },
    nowMs: CT2 + 1000 });
  docLeg = CN.parseDoc(
    { v: 2, updatedAt: CT2, sessions: { perfil1:
        Object.assign({}, sessAndroid,
          { command: canonSame }) },
      devices: {}, commands: { perfil1: legacyCmd } },
    null);
  assert.strictEqual(
    docLeg.now.sessions.perfil1.command.commandId, 'leg-1');
  docLeg = CN.parseDoc(
    { v: 2, updatedAt: CT2, sessions: { perfil1:
        Object.assign({}, sessAndroid,
          { command: canonSame, lastCommandId: 'leg-1',
            commandAckAt: CT2 + 2000 }) },
      devices: {}, commands: { perfil1: legacyCmd } },
    null);
  assert.strictEqual(docLeg.now.sessions.perfil1.command,
    null, 'ackado nao ressuscita do legado');
  // aliases/payloads Android -> canonico
  const aliasCases = [
    ['toggle', {}, 'toggle'],
    ['infinity', { infinity: false }, 'infinity'],
    ['queueClear', {}, 'queueClearUpcoming'],
    ['queueShuffle', {}, 'queueShuffle'],
    ['queue', { queue: { songs: [{ id: 'a' }], index: 0,
      shuffle: true, repeat: 1 } }, 'queue'],
    ['select', { songs: [{ id: 'a' }, { id: 'b' }],
      index: 1 }, 'select'],
    ['seek', { positionMs: 42000 }, 'seek'],
    ['volume', { level: 0.65 }, 'volume'],
    ['volume', { delta: 0.1 }, 'volume'],
    ['previous', {}, 'prev'],
  ];
  aliasCases.forEach(([type, payload, want], i) => {
    const c = CN.buildCommand({
      originDeviceId: 'cel-1', targetDeviceId: 'pc-1',
      profileId: 'perfil1', type, payload,
      nowMs: CT2 + 3000 + i });
    assert.ok(c, 'build ' + type);
    assert.strictEqual(c.type, want, type);
    assert.ok(c.expiresAt > c.createdAt);
  });
  assert.strictEqual(CN.buildCommand({
    originDeviceId: 'cel-1', targetDeviceId: 'pc-1',
    profileId: 'perfil1', type: 'infinity',
    payload: { infinity: false }, nowMs: CT2,
  }).payload.enabled, false);
  assert.strictEqual(CN.buildCommand({
    originDeviceId: 'cel-1', targetDeviceId: 'pc-1',
    profileId: 'perfil1', type: 'seek',
    payload: { positionMs: 42000 }, nowMs: CT2,
  }).payload.posMs, 42000);
  assert.strictEqual(CN.volumeAfter(40, { level: 0.65 }), 65);
  assert.strictEqual(CN.volumeAfter(40, { level: 65 }), 65);
  assert.strictEqual(CN.volumeAfter(40,
    { level: 1, levelScale: 100 }), 1);
  assert.strictEqual(CN.volumeAfter(40, { delta: 0.1 }), 50);
  assert.strictEqual(CN.volumeAfter(40, { delta: 10 }), 50);
  // fila: queue inteiro, select songs, playSong, shuffle,
  // clearUpcoming e move index/to legado
  const qWhole = CN.applyQueueCommand(
    [{ id: 'a' }, { id: 'b' }], 0,
    CN.buildCommand({ originDeviceId: 'cel-1',
      targetDeviceId: 'pc-1', profileId: 'perfil1',
      type: 'queue',
      payload: { queue: { songs: [{ id: 'a' }, { id: 'c' },
        { id: 'd' }], index: 0, shuffle: true,
        repeat: 2 } }, nowMs: CT2 }));
  assert.deepStrictEqual(qWhole.queue.map(x => x.id),
    ['a', 'c', 'd']);
  assert.strictEqual(qWhole.shuffle, true);
  assert.strictEqual(qWhole.repeat, 2);
  const qSelect = CN.applyQueueCommand(
    [{ id: 'a' }], 0,
    CN.buildCommand({ originDeviceId: 'cel-1',
      targetDeviceId: 'pc-1', profileId: 'perfil1',
      type: 'select',
      payload: { songs: [{ id: 'x' }, { id: 'y' }],
        index: 1, songId: 'y' }, nowMs: CT2 }));
  assert.deepStrictEqual(qSelect.queue.map(x => x.id),
    ['x', 'y']);
  assert.strictEqual(qSelect.index, 1);
  const qMoveLeg = CN.applyQueueCommand(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }], 0,
    { type: 'queueMove',
      payload: { index: 2, to: 1, songId: 'c' } });
  assert.deepStrictEqual(qMoveLeg.queue.map(x => x.id),
    ['a', 'c', 'b']);
  const qShuf = CN.applyQueueCommand(
    [{ id: 'a' }, { id: 'm', manualQueue: true },
     { id: 'b' }, { id: 'c' }], 0,
    CN.buildCommand({ originDeviceId: 'cel-1',
      targetDeviceId: 'pc-1', profileId: 'perfil1',
      type: 'queueShuffle', payload: {}, nowMs: CT2 }));
  assert.strictEqual(qShuf.queue[0].id, 'a');
  assert.strictEqual(qShuf.queue[1].id, 'm');
  assert.deepStrictEqual(
    qShuf.queue.map(x => x.id).sort(), ['a', 'b', 'c', 'm']);
  // heartbeat de outro perfil nao apaga pendente/ack/volume;
  // ack limpa; expirado poda; escrita sem commands legado
  const pendCmd = CN.buildCommand({
    originDeviceId: 'pc-1', targetDeviceId: 'cel-1',
    profileId: 'perfil1', type: 'volume',
    payload: { level: 65 }, nowMs: CT2 + 5000 });
  let docPend = CN.parseDoc(
    { v: 2, updatedAt: CT2, sessions: {
        perfil1: Object.assign({}, sessAndroid,
          { volume: 65, volumeScale: 100,
            command: pendCmd }),
        perfil2: Object.assign({}, sessAndroid,
          { profileId: 'perfil2', activeDeviceId: 'pc-9',
            volume: 30, volumeScale: 100 }) },
      devices: {}, commands: { perfil1: legacyCmd } },
    null);
  // legado mais velho nao sobrescreve canonico mais novo
  assert.strictEqual(
    docPend.now.sessions.perfil1.command.commandId,
    pendCmd.commandId);
  let mergedPend = CN.mergeWrite(docPend, {
    device: { deviceId: 'pc-9', deviceName: 'PC',
      platform: 'pc', profileId: 'perfil2',
      lastSeen: CT2 + 6000, isPlaying: false },
    session: Object.assign({},
      docPend.now.sessions.perfil2,
      { updatedAt: CT2 + 6000 }),
    heartbeat: true,
  }, CT2 + 6000);
  assert.strictEqual(
    mergedPend.now.sessions.perfil1.command.commandId,
    pendCmd.commandId, 'heartbeat outro perfil preserva');
  assert.strictEqual(mergedPend.now.sessions.perfil1.volume,
    65);
  assert.ok(!mergedPend.now.commands,
    'escrita so canonica');
  // heartbeat do ativo sem ack preserva pendente
  mergedPend = CN.mergeWrite(mergedPend, {
    session: Object.assign({},
      mergedPend.now.sessions.perfil1,
      { command: null, updatedAt: CT2 + 7000 }),
    heartbeat: true,
  }, CT2 + 7000);
  assert.strictEqual(
    mergedPend.now.sessions.perfil1.command.commandId,
    pendCmd.commandId);
  // ack limpa e fica
  mergedPend = CN.mergeWrite(mergedPend, {
    session: Object.assign({},
      mergedPend.now.sessions.perfil1,
      { command: null, lastCommandId: pendCmd.commandId,
        commandAckAt: CT2 + 8000, updatedAt: CT2 + 8000 }),
    heartbeat: true,
  }, CT2 + 8000);
  assert.strictEqual(mergedPend.now.sessions.perfil1.command,
    null);
  assert.strictEqual(
    mergedPend.now.sessions.perfil1.lastCommandId,
    pendCmd.commandId);
  // expirado poda no merge
  const expCmd = CN.buildCommand({
    originDeviceId: 'pc-1', targetDeviceId: 'cel-1',
    profileId: 'perfil1', type: 'pause', payload: {},
    nowMs: CT2 + 9000 });
  const docExp = CN.parseDoc(
    { v: 2, updatedAt: CT2, sessions: { perfil1:
        Object.assign({}, sessAndroid, { command: expCmd }) },
      devices: {} }, null);
  const mergedExp = CN.mergeWrite(docExp, {
    device: { deviceId: 'pc-1', deviceName: 'PC',
      platform: 'pc', profileId: 'perfil1',
      lastSeen: CT2 + 9000 + CN.COMMAND_TTL_MS + 1,
      isPlaying: false },
  }, CT2 + 9000 + CN.COMMAND_TTL_MS + 1);
  assert.strictEqual(mergedExp.now.sessions.perfil1.command,
    null, 'expirado podado');

  // invalidate troca de identidade mata os dois elementos
  begun.el.src = 'z'; begun.el.paused = false;
  pb.invalidate();
  assert.strictEqual(begun.el.paused, true);
  assert.strictEqual(begun.el.src, '');

  // Foco de teclado: anel consistente, respiro nos containers
  // com overflow, botoes de hover aparecem no foco
  {
    const fs2 = require('fs');
    const css2 = fs2.readFileSync(
      __dirname + '/style.css', 'utf8');
    assert.ok(css2.includes('button:focus-visible'));
    assert.ok(css2.includes('outline-offset: 2px'));
    assert.ok(/\.chips\.cine-cats \{ padding: 6px/.test(css2));
    assert.ok(css2.includes('.card-play:focus-visible'));
    assert.ok(css2.includes('.mplay:focus-visible'));
    assert.ok(css2.includes('.devices-btn.on'));
  }

  // Tela cheia minimalista + botoes vivos, seguidor, volume,
  // saudacao e fluidez (frente PC): checagem estatica do
  // renderer + logica pura extraida.
  {
    const fs3 = require('fs');
    const app3 = fs3.readFileSync(
      __dirname + '/app.js', 'utf8');
    const css3 = fs3.readFileSync(
      __dirname + '/style.css', 'utf8');
    const html3 = fs3.readFileSync(
      __dirname + '/index.html', 'utf8');
    // modal acima da tela cheia (antes: mesmo z, atras no DOM)
    assert.ok(/#modal \{ z-index: 80; \}/.test(css3));
    assert.ok(html3.indexOf('id="modal"')
      < html3.indexOf('id="nowplaying"'));
    // fundo sem blur de tela cheia; camadas sem clique
    assert.ok(!/#np-bg \{[^}]*blur/.test(css3));
    assert.ok(/#np-shade \{[^}]*pointer-events: none/.test(css3));
    assert.ok(/#np-bg \{[^}]*pointer-events: none/.test(css3));
    // todos os controles da tela cheia religados
    ['np-close', 'np-like', 'np-queue', 'np-playlist',
     'np-onlyclips', 'np-dl', 'np-lyric', 'np-sound',
     'np-sleep', 'np-shuffle', 'np-repeat', 'np-prev',
     'np-next', 'np-play', 'np-devices'].forEach(id => {
      assert.ok(app3.includes("$('#" + id + "').onclick"),
        id + ' sem onclick');
    });
    assert.ok(app3.includes("$('#np-seek').oninput"));
    assert.ok(app3.includes("mm.onclick")
      && app3.includes("mc.onclick"), 'modo musica/clipe');
    // duas colunas: esquerda capa/titulo/curtir, secundarias,
    // seek, controles; letra protagonista a direita no DOM
    // (ordem visual do seek/controles/tools via CSS order)
    const npAll = app3.slice(app3.indexOf(
      'function drawNowPlaying()'),
      app3.indexOf('function setShuffleTo('));
    const npFn = npAll.slice(npAll.indexOf('np.innerHTML'));
    const order = ['np-left', 'np-cover', 'np-title', 'np-like',
      'np-tools', 'np-devices', 'np-seekwrap', 'np-controls',
      'np-lyrics']
      .map(x => npFn.indexOf(x));
    assert.ok(order.every((v, i) => v >= 0
      && (i === 0 || v > order[i - 1])), 'ordem NP');
    assert.ok(npAll.includes('npDrawnSig'),
      'guarda anti-rebuild NP');
    // seguidor: playing remoto + otimista nas 3 superficies
    assert.ok(app3.includes("setPlayIcon($('#mb-play')"));
    assert.ok(app3.includes("setPlayIcon($('#np-play')"));
    assert.ok(app3.includes("setPlayIcon($('#side-play')"));
    assert.ok(app3.includes("$('#side-play').onclick"));
    assert.ok(app3.includes("'Pausado em '"));
    const eff = app3.slice(app3.indexOf(
      'function cnEffectivePlaying()'),
      app3.indexOf('function cnFollowerPosMs()'));
    assert.ok(eff.includes('cnOptimistic.playing')
      && eff.includes('session.playing'));
    // volume: coalescencia/envio/aplicado + heartbeat seguro
    assert.ok(app3.includes('volume coalescido'));
    assert.ok(app3.includes('volume enviado'));
    assert.ok(app3.includes('volume aplicado'));
    assert.ok(app3.includes('comando descartado'));
    assert.ok(app3.includes('presenceOnly: !active, '
      + 'heartbeat: true,'));
    assert.ok(app3.includes('opts.presenceOnly '
      + '|| opts.heartbeat'));
    const volCmd = app3.slice(app3.indexOf(
      "cmd.type === 'volume'"),
      app3.indexOf("cmd.type === 'select'"));
    assert.ok(!volCmd.includes('publish: true'),
      'volume sem publish duplo');
    // saudacao: faixas, isolamento e onde aparece
    const greetFn = app3.slice(app3.indexOf(
      'function greetingAt(hour)'),
      app3.indexOf('function greeting()'));
    const greetingAt = eval('(' + greetFn.replace(
      'function greetingAt', 'function') + ')');
    assert.strictEqual(greetingAt(4), 'Boa noite');
    assert.strictEqual(greetingAt(5), 'Bom dia');
    assert.strictEqual(greetingAt(11), 'Bom dia');
    assert.strictEqual(greetingAt(12), 'Boa tarde');
    assert.strictEqual(greetingAt(17), 'Boa tarde');
    assert.strictEqual(greetingAt(18), 'Boa noite');
    assert.strictEqual(greetingAt(23), 'Boa noite');
    assert.ok(app3.includes("id.kind !== 'uid'"),
      'convidado sem nome na saudacao');
    assert.ok(app3.includes(
      "homeGreetingHtml('O que vamos assistir hoje?')"));
    assert.ok(app3.includes('O que vamos ouvir hoje?'));
    // fluidez: throttle, tick sem reescrita, imgs
    assert.ok(app3.includes('hscrollRaf'));
    assert.ok(app3.includes('setTextIfChanged'));
    assert.ok(app3.includes('setSeekIfChanged'));
    assert.ok((app3.match(/decoding="async"/g) || []).length
      >= 18, 'decoding async nas imgs');
    assert.ok(css3.includes('.ep, .dl-row '
      + '{ content-visibility: auto;'));
  }


  // Frentes 1-5 PC: Google loopback/pendencia, letra LRC,
  // MPRIS payload e isolamento estrito de perfil.
  {
    const { Firebase } = require('./firebase');
    const store = { v: null, get() { return this.v; },
      set(x) { this.v = x; return true; } };
    // Sem cliente Desktop/broker: pendente honesto.
    let fb = new Firebase(
      { apiKey: 'k', projectId: 'p' }, store);
    assert.strictEqual(fb.googleReady(), false);
    assert.strictEqual(fb.googlePendingReason(),
      'desktop-client');
    // Desktop + broker so de device: loopback NAO pronto,
    // device flow continua pronto (nao quebra ao plugar ID).
    fb = new Firebase({ apiKey: 'k', projectId: 'p',
      googleDesktopClientId: 'd.apps.googleusercontent.com',
      googleAuthBrokerUrl: 'https://login.exemplo.com' },
      store);
    assert.strictEqual(fb.googleLoopbackReady(), false);
    assert.strictEqual(fb.googleReady(), true);
    // Desktop + exchange publicado: loopback pronto.
    fb = new Firebase({ apiKey: 'k', projectId: 'p',
      googleDesktopClientId: 'd.apps.googleusercontent.com',
      googleAuthBrokerUrl: 'https://login.exemplo.com',
      googleDesktopExchange: true }, store);
    assert.strictEqual(fb.googleLoopbackReady(), true);
    // Letra: parser LRC extraido do renderer.
    const fs4 = require('fs');
    const app4 = fs4.readFileSync(
      __dirname + '/app.js', 'utf8');
    const parseFn = app4.slice(
      app4.indexOf('function parseLrc('),
      app4.indexOf('function lyricCandidateScore('));
    const parseLrc = eval('(' + parseFn.replace(
      'function parseLrc', 'function') + ')');
    const lrc = parseLrc('[offset:+500]\n'
      + '[00:10.00][00:20.50]Refrão <00:10.20>um\n'
      + '[00:05.25]Primeira\n[00:10.00]Refrão um\n'
      + '[ti:Titulo]\n[00:30]   \n');
    assert.deepStrictEqual(lrc.times, [4.75, 9.5, 20, 29.5]);
    assert.deepStrictEqual(lrc.lines,
      ['Primeira', 'Refrão um', 'Refrão um', '']);
    assert.ok(app4.includes("'plain' : 'none'"));
    assert.ok(app4.includes('Letra sem sincronia'));
    assert.ok(app4.includes('data-lyr-t'));
    assert.ok(app4.includes('effectivePosSec()'));
    // MPRIS: payload puro + roundtrip D-Bus.
    const MP = require('./mpris');
    const md = MP.buildMetadata({ songId: 'abc',
      title: 'T', artist: 'A', album: 'AL',
      artUrl: 'https://i.ytimg.com/vi/abc/hq.jpg',
      durationMs: 200000 });
    assert.strictEqual(md['xesam:title'].value, 'T');
    assert.deepStrictEqual(md['xesam:artist'].value, ['A']);
    assert.strictEqual(md['xesam:album'].value, 'AL');
    assert.strictEqual(md['mpris:length'].value, 200000000);
    assert.ok(md['mpris:artUrl'].value.startsWith('https://'));
    assert.strictEqual(MP.playbackStatus(
      { songId: 'x', playing: true }), 'Playing');
    assert.strictEqual(MP.playbackStatus(null), 'Stopped');
    const props = MP.playerProperties({ songId: 'x',
      title: 'T', artist: 'A', playing: false,
      volume: 0.5 }, 61000000);
    assert.strictEqual(props.Position.value, 61000000);
    assert.strictEqual(props.CanPlay.value, true);
    const wire = MP.encodeMessage(1, 7,
      { path: MP.OBJECT_PATH,
        interface: 'org.mpris.MediaPlayer2.Player',
        member: 'Seek', destination: MP.BUS_NAME },
      'x', [5000000]);
    const back = MP.decodeMessage(wire);
    assert.strictEqual(back.values[0], 5000000);
    assert.strictEqual(back.fields.member, 'Seek');
    const rt = MP.unmarshal('sa{sv}as', MP.marshal(
      'sa{sv}as', ['org.mpris.MediaPlayer2.Player',
        { PlaybackStatus: { sig: 's', value: 'Paused' },
          Metadata: { sig: 'a{sv}', value: md } }, []]));
    assert.strictEqual(rt[1].PlaybackStatus.value, 'Paused');
    assert.strictEqual(
      rt[1].Metadata.value['xesam:title'].value, 'T');
    // Isolamento: sessao/comando/fila de B sob chave A nao
    // viram B; gate ignora presenca de outro perfil.
    const iso = CN.parseDoc({ v: 2, updatedAt: CT2,
      sessions: { perfilA: Object.assign({}, sessAndroid,
        { profileId: 'perfilB',
          command: CN.buildCommand({
            originDeviceId: 'pc-1', targetDeviceId: 'cel-1',
            profileId: 'perfilB', type: 'pause',
            payload: {}, nowMs: CT2 }) }) },
      devices: { 'cel-1': { deviceId: 'cel-1',
        deviceName: 'Celular', platform: 'phone',
        profileId: 'perfilB', lastSeen: CT2,
        isPlaying: true } } },
      { v: 2, byProfile: { perfilA: {
        songs: [{ id: 'a' }], index: 0,
        profileId: 'perfilB', at: CT2 } } });
    assert.strictEqual(
      iso.now.sessions.perfilA.profileId, 'perfilA');
    assert.strictEqual(iso.now.sessions.perfilA.command, null,
      'comando de B nao entra na sessao A');
    assert.strictEqual(iso.queue.byProfile.perfilA.profileId,
      'perfilA');
    assert.strictEqual(CN.gateDecision({ nowDoc: iso.now,
      profileId: 'perfilA', myDeviceId: 'pc-1',
      nowMs: CT2 }).action, 'play',
      'presenca do perfil B nao bloqueia o A');
    assert.ok(app4.includes('cnOnProfileSwitch'));
    assert.ok(app4.includes('localState: true'));
    assert.ok(app4.includes('cnReleaseProfile(prev)'));
    assert.ok(app4.includes('cnOptimisticHere()'));
  }

  /* Bloco 1: diagnostico sanitizado, Watch Next, infantil/
     PIN e legenda (logica pura de features.js). */
  {
    const dirty = 'falhou https://fonte.exemplo/x?token=abc '
      + 'mail pessoa@exemplo.com Bearer segredo123 '
      + 'token=outro /home/pessoa/arquivo';
    const clean = F.sanitizeText(dirty);
    assert.ok(!clean.includes('fonte.exemplo')
      && !clean.includes('pessoa@')
      && !clean.includes('segredo123')
      && !clean.includes('outro')
      && !clean.includes('/home/'), 'diagnostico mascara tudo');
    const summary = F.diagText([{ title: 'Rede',
      lines: ['Online: sim', dirty] }]);
    assert.ok(summary.includes('Online: sim')
      && !summary.includes('segredo123'));
    const eps = { s1: [{ season: 1, episode: 1 },
      { season: 1, episode: 2 }, { season: 2, episode: 1 }] };
    const wn = (entry, extra) => F.watchNext([entry],
      Object.assign({ profileId: 'p1', firstProfileId: 'p1',
        episodesById: eps }, extra || {}))[0];
    assert.strictEqual(wn({ id: 's1', type: 'series',
      season: 1, episode: 1, pos: 960000, dur: 1000000,
      profile: 'p1' }).episode, 2, 'concluido sugere proximo');
    assert.strictEqual(wn({ id: 's1', type: 'series',
      season: 1, episode: 2, pos: 940000, dur: 1000000,
      profile: 'p1' }).season, 2, 'perto do fim sugere proximo');
    assert.strictEqual(wn({ id: 's1', type: 'series',
      season: 1, episode: 1, pos: 300000, dur: 1000000,
      profile: 'p1' }).action, 'resume');
    assert.strictEqual(wn({ id: 'm1', type: 'movie',
      pos: 300000, dur: 1000000, profile: 'p1' }).action,
      'resume', 'filme retoma');
    assert.strictEqual(F.watchNext([{ id: 'm1', type: 'movie',
      pos: 990000, dur: 1000000, profile: 'p1' }],
      { profileId: 'p1', firstProfileId: 'p1' }).length, 0,
      'filme concluido sai');
    assert.strictEqual(F.watchNext([{ id: 's1', type: 'series',
      season: 2, episode: 1, pos: 990000, dur: 1000000,
      profile: 'p1' }], { profileId: 'p1',
      firstProfileId: 'p1', episodesById: eps }).length, 0,
      'serie sem proximo sai sem inventar');
    assert.strictEqual(wn({ id: 'sX', type: 'series',
      season: 1, episode: 1, pos: 990000, dur: 1000000,
      profile: 'p1' }).reason, 'next-unknown',
      'sem lista conhecida nao inventa proximo');
    assert.strictEqual(F.watchNext([{ id: 's1', type: 'series',
      season: 1, episode: 1, pos: 300000, dur: 1000000,
      profile: 'outro' }], { profileId: 'p1',
      firstProfileId: 'p1', episodesById: eps }).length, 0,
      'outro perfil nao mistura');
    assert.strictEqual(F.parseAgeRating('12 anos'), 12);
    assert.strictEqual(F.parseAgeRating('Livre'), 0);
    assert.strictEqual(F.parseAgeRating({ rated: 'TV-14' }), 14);
    assert.ok(F.kidsAllowed({ genres: ['Animation', 'Family'] }, 12));
    assert.ok(!F.kidsAllowed({ genres: ['Animation'] }, 12),
      'animacao sozinha nao basta');
    assert.ok(!F.kidsAllowed({ genres: ['Family', 'Horror'] }, 12));
    assert.ok(!F.kidsAllowed({ ageRating: '16',
      genres: ['Family'] }, 12), 'classificacao manda');
    assert.ok(F.kidsAllowed({ ageRating: '10',
      genres: ['Drama'] }, 12));
    assert.ok(!F.kidsAllowed({ genres: [] }, 12),
      'sem genero conhecido fica fora');
    assert.strictEqual(F.kidsFilter(
      [{ genres: ['Family'] }, { genres: ['Horror'] }],
      { kids: true, kidsMaxAge: 12 }).length, 1);
    assert.strictEqual(F.kidsFilter(
      [{ genres: ['Horror'] }], { kids: false }).length, 1,
      'adulto nao filtra');
    assert.ok(F.validPin('1234') && F.validPin('123456'));
    assert.ok(!F.validPin('123') && !F.validPin('12a4')
      && !F.validPin('1234567'));
    let pinState = { fails: 0, lockedUntil: 0 };
    for (let i = 0; i < F.PIN_MAX_FAILS; i++)
      pinState = F.pinAttempt(pinState, false, 1000);
    assert.ok(pinState.locked
      && pinState.lockedUntil === 1000 + F.PIN_LOCK_MS,
      'PIN trava apos tentativas');
    assert.ok(F.pinAttempt(pinState, true, 2000).locked,
      'travado nao aceita nem PIN certo');
    assert.deepStrictEqual(
      F.pinAttempt({ fails: 3, lockedUntil: 0 }, true, 5000),
      { fails: 0, lockedUntil: 0, locked: false,
        remainingMs: 0 });
    assert.deepStrictEqual(F.subStyle(null), F.SUB_DEFAULT);
    assert.deepStrictEqual(F.subStyle(
      { size: 999, color: 'red', bg: -5, line: 10 }),
      { size: 170, color: '#ffffff', bg: 0, line: 55,
        offset: 0 },
      'legenda fora da faixa cai no seguro');
    /* fontes clicaveis so no detalhe de filme: serie nao
       lista, espanhol nunca vira dublagem, URL nao aparece */
    const srcs = [
      { url: 'https://x.invalid/a?token=segredo', origin: 'King Cine',
        label: 'Filme 1080p Dublado https://x.invalid/a?token=segredo',
        dubbed: true, subbed: false },
      { url: 'https://x.invalid/b', origin: 'LatinoFlix',
        label: 'Pelicula Espanol Latino 720p',
        dubbed: true, subbed: false },
      { url: 'https://x.invalid/c', origin: 'Reserva',
        label: 'Movie 2160p HDR Legendado',
        dubbed: false, subbed: true },
    ];
    const rows = F.movieSourceRows('movie', srcs);
    assert.deepStrictEqual(rows.map(r => r.index), [0, 2],
      'espanhol fora da lista do filme');
    assert.strictEqual(rows[0].lang, 'Dublado PT-BR');
    assert.strictEqual(rows[0].quality, '1080p');
    assert.strictEqual(rows[1].quality, '4K HDR');
    assert.ok(!JSON.stringify(rows).includes('x.invalid')
      && !JSON.stringify(rows).includes('segredo'),
      'linha de fonte sem URL crua');
    assert.deepStrictEqual(F.movieSourceRows('series', srcs), [],
      'serie nao mostra fontes no detalhe');
    assert.deepStrictEqual(F.movieSourceRows('movie', []), []);
    /* idioma da fonte: espanhol nunca e dublagem, nem com
       legenda PT; dual com audio PT entra; grafia PT
       (espanhol/castelhano) tambem recusa */
    assert.strictEqual(F.sourceLang(
      'Filme 1080p Espanol Latino Legenda Portugues').spanish,
      true, 'espanhol com legenda PT nao vira dublado');
    assert.strictEqual(F.sourceLang(
      'Filme Dublado Espanhol').spanish, true);
    assert.strictEqual(F.sourceLang(
      'Filme Audio Castelhano').spanish, true);
    assert.strictEqual(F.sourceLang(
      'Filme Dual Audio Portugues Espanol').spanish, false,
      'dual com audio PT nao e recusado');
    assert.strictEqual(F.sourceLang(
      'Filme Dual Audio Portugues Espanol').dubbed, true);
    assert.strictEqual(F.sourceLang(
      'Filme 720p Dublado').dubbed, true);
    assert.strictEqual(F.sourceLang(
      'Movie 720p Legendado').dubbed, false);
    const ptFlag = F.sourceLang(
      'Torrentio 1080p \u{1F1F5}\u{1F1F9} Português');
    assert.strictEqual(ptFlag.dubbed, true,
      'bandeira PT entra como portugues provavel');
    assert.strictEqual(ptFlag.dubProbable, true);
    assert.strictEqual(F.sourceLang(
      'Filme PT-PT Dublado').dubProbable, true);
    assert.strictEqual(F.sourceLang(
      'Filme \u{1F1E7}\u{1F1F7} Português').dubProbable, false);
    assert.strictEqual(F.sourceLang(
      'Pelicula Espanol Latino').dubbed, false);
    assert.strictEqual(F.sourceLang(
      'Pelicula 720p', true).spanish, true,
      'addon dubbedOnly nao salva rotulo espanhol');
    assert.ok(F.spanishOnlySource({ origin: 'Reserva',
      label: 'Espanol Latino, legenda portugues',
      dubbed: true }), 'defesa da lista recusa espanhol');
    /* base de addon: manifest/query/hash/stremio normalizam */
    assert.strictEqual(F.cleanAddonBase(
      'stremio://exemplo.invalid/cfg/manifest.json?x=1#y'),
      'https://exemplo.invalid/cfg');
    assert.strictEqual(F.cleanAddonBase(
      'https://exemplo.invalid/cfg/'),
      'https://exemplo.invalid/cfg');
    assert.strictEqual(F.cleanAddonBase(
      'https://exemplo.invalid/manifest.json/'),
      'https://exemplo.invalid');
    /* headers de addon: so Referer/Origin/UA limpos */
    assert.deepStrictEqual(F.cleanStreamHeaders({ request: {
      Referer: 'https://exemplo.invalid/pagina',
      'User-Agent': 'Agente\r\nX-Inject: 1',
      Cookie: 'segredo', Authorization: 'Bearer segredo',
      Origin: 'javascript:alert(1)' } }),
      { Referer: 'https://exemplo.invalid/pagina',
        'User-Agent': 'Agente X-Inject: 1' },
      'cookie/auth/origin invalido fora, CRLF limpo');
    assert.strictEqual(F.cleanStreamHeaders(null), null);
    /* EXTINF: virgula em atributo e no nome */
    const ext = F.parseExtinf('#EXTINF:-1 tvg-id="a.br" '
      + 'group-title="Filmes, Series" tvg-logo="https://x.invalid/l.png",'
      + 'Canal, Ao Vivo');
    assert.strictEqual(ext.name, 'Canal, Ao Vivo');
    assert.strictEqual(ext.group, 'Filmes, Series');
    assert.strictEqual(ext.tvgId, 'a.br');
    /* acervo livre Commons: licenca livre + titulo + ano;
       NC/ano divergente/clipe/host estranho fora */
    const commonsPage = (title, license, extra) => ({
      title,
      videoinfo: [{ duration: 3600,
        derivatives: [{ src: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/ab/Filme.webm/Filme.webm.360p.vp9.webm',
          height: 360 }] }],
      imageinfo: [Object.assign({
        url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Filme.webm',
        mime: 'video/webm', duration: 3600,
        extmetadata: {
          LicenseShortName: { value: license },
          Artist: { value: '<a href="#">Humberto Mauro</a>' },
          Restrictions: { value: '' } } }, extra || {})] });
    const commonsOk = F.commonsSources({ query: { pages: [
      commonsPage('File:O Descobrimento do Brasil (1937).webm',
        'Public domain')] } },
      { title: 'O Descobrimento do Brasil', year: 1937 });
    assert.strictEqual(commonsOk.length, 1,
      'classico PD brasileiro entra');
    assert.strictEqual(commonsOk[0].origin,
      'Wikimedia Commons');
    assert.strictEqual(commonsOk[0].dubbed, false,
      'acervo livre nunca rotulado dublado sem prova');
    assert.ok(commonsOk[0].label.includes('Public domain')
      && commonsOk[0].label.includes('Humberto Mauro'),
      'credito da licenca no rotulo');
    assert.ok(commonsOk[0].url.endsWith('.360p.vp9.webm'),
      'transcode webm leve primeiro');
    assert.deepStrictEqual(F.commonsSources({ query: { pages: [
      commonsPage('File:O Descobrimento do Brasil (1937).webm',
        'CC BY-NC 4.0')] } },
      { title: 'O Descobrimento do Brasil', year: 1937 }), [],
      'licenca NC fora');
    assert.deepStrictEqual(F.commonsSources({ query: { pages: [
      commonsPage('File:O Descobrimento do Brasil (1980).webm',
        'Public domain')] } },
      { title: 'O Descobrimento do Brasil', year: 1937 }), [],
      'ano divergente fora');
    assert.deepStrictEqual(F.commonsSources({ query: { pages: [
      commonsPage('File:O Descobrimento do Brasil (1937).webm',
        'Public domain', { duration: 90 })] } },
      { title: 'O Descobrimento do Brasil', year: 1937 }), [],
      'clipe curto nao vira filme');
    assert.deepStrictEqual(F.commonsSources(null,
      { title: 'X' }), []);
    assert.deepStrictEqual(F.commonsSources(
      { query: { pages: 'lixo' } }, { title: 'X' }), [],
      'JSON invalido do Commons nao quebra');
    /* Archive.org no PC: mesmo crivo do Android; dublado
       so com PT no metadado/rotulo, espanhol fora, arquivo
       de filme e JSON invalido vira lista vazia */
    const archWant = { type: 'movie',
      origTitle: 'O Descobrimento do Brasil',
      title: 'O Descobrimento do Brasil', year: 1937 };
    const archSearch = docs => ({ response: { docs } });
    const archMeta = files => ({ files,
      metadata: { language: 'por' } });
    const archFiles = [
      { name: 'filme_512kb.mp4', size: '400000000' },
      { name: 'filme.mkv', size: '900000000' },
      { name: 'trailer.mp4', size: '900000000' },
      { name: 'amostra.mp4', size: '1000000' }];
    const archCands = F.archiveCandidates(archSearch([
      { identifier: 'descobrimento_1937',
        title: 'O Descobrimento do Brasil', year: 1937,
        language: 'por' },
      { identifier: 'descobrimento_trailer',
        title: 'O Descobrimento do Brasil trailer',
        year: 1937, language: 'por' },
      { identifier: '../descobrimento',
        title: 'O Descobrimento do Brasil', year: 1937 },
      { identifier: 'outro_1980',
        title: 'O Descobrimento do Brasil', year: 1980 }]),
      archWant);
    assert.strictEqual(archCands.length, 1,
      'archive: trailer/identificador/ano divergente fora');
    const archDub = F.archiveSource(archCands[0],
      archMeta(archFiles), archWant, 0, 0);
    assert.strictEqual(archDub.dubbed, true,
      'archive: metadado por vira dublado');
    assert.ok(archDub.url.startsWith(
      'https://archive.org/download/descobrimento_1937/')
      && archDub.url.endsWith('filme_512kb.mp4'),
      'archive: mp4 primeiro, host archive.org https');
    assert.ok(archDub.score < 100,
      'archive: nota abaixo de dublado de addon');
    const archOrig = F.archiveSource(
      { identifier: 'descobrimento_1937',
        title: 'O Descobrimento do Brasil Dublado',
        language: 'eng' },
      { files: archFiles, metadata: { language: 'eng' } },
      archWant, 0, 0);
    assert.strictEqual(archOrig.dubbed, false,
      'archive: dublado sem PT nao vira dublado');
    assert.strictEqual(F.movieSourceRows('movie',
      [archOrig])[0].lang, 'Áudio original · Archive.org',
      'archive original nao finge legendado/acervo livre');
    assert.strictEqual(F.archiveSource(
      { identifier: 'descobrimento_1937',
        title: 'O Descobrimento do Brasil Espanol Latino',
        language: 'spa' },
      archMeta(archFiles), archWant, 0, 0), null,
      'archive espanhol fora, sem fallback');
    assert.deepStrictEqual(F.archiveCandidates(null,
      archWant), [], 'JSON invalido do Archive nao quebra');
    assert.strictEqual(F.archiveSource(archCands[0], null,
      archWant, 0, 0), null, 'metadata 404 vira sem fonte');
    const archEp = F.archiveSource(
      { identifier: 'serie_classica', title: 'Serie Classica',
        language: 'por' },
      { files: [
        { name: 'Serie.Classica.S01E02.mp4',
          size: '300000000' },
        { name: 'Serie.Classica.S01E03.mp4',
          size: '300000000' }],
        metadata: {} },
      { type: 'series', origTitle: 'Serie Classica',
        title: 'Serie Classica', year: 1960 }, 1, 2);
    assert.ok(archEp.url.includes('S01E02'),
      'archive serie: episodio certo pelo padrao');
    /* tolerancia de seek: erro/stall pos-seek recupera na
       mesma fonte; fora do seek ou esgotado, troca */
    assert.strictEqual(F.seekErrorDecision(
      { seekActive: false, msSinceSeek: 0, recoveries: 0 })
      .action, 'failover');
    assert.strictEqual(F.seekErrorDecision(
      { seekActive: true, msSinceSeek: 1000, recoveries: 0 })
      .action, 'recover');
    assert.strictEqual(F.seekErrorDecision(
      { seekActive: true, msSinceSeek: 1000,
        recoveries: F.SEEK_MAX_RECOVERIES }).action, 'failover');
    assert.strictEqual(F.seekErrorDecision(
      { seekActive: true,
        msSinceSeek: F.SEEK_TOLERANCE_MS + 1, recoveries: 0 })
      .action, 'failover');
    assert.strictEqual(F.seekStallDecision(
      { seekActive: true, msSinceSeek: 1000 }).action, 'wait');
    assert.strictEqual(F.seekStallDecision(
      { seekActive: true,
        msSinceSeek: F.SEEK_TOLERANCE_MS }).action, 'failover');
    assert.strictEqual(F.seekStallDecision(
      { seekActive: true, msSinceSeek: 99999, paused: true })
      .action, 'clear');
    assert.strictEqual(F.seekStallDecision(
      { seekActive: false, msSinceSeek: 99999 }).action,
      'watchdog');
    /* fonte que ja tocou: erro/stall recupera a mesma na
       posicao com backoff e teto; antes de tocar, failover
       rapido (espelho morto nao espera recuperacao) */
    assert.strictEqual(F.playbackRecoveryDecision(
      { hasPlayed: false, recoveries: 0 }).action,
      'failover', 'antes de tocar troca na hora');
    const rec1 = F.playbackRecoveryDecision(
      { hasPlayed: true, recoveries: 0, kind: 'file' });
    assert.strictEqual(rec1.action, 'recover');
    assert.strictEqual(rec1.attempt, 1);
    assert.strictEqual(rec1.reload, false);
    const rec2 = F.playbackRecoveryDecision(
      { hasPlayed: true, recoveries: 1, kind: 'hls' });
    assert.strictEqual(rec2.action, 'recover');
    assert.ok(rec2.delayMs > rec1.delayMs,
      'backoff cresce entre recuperacoes');
    const rec3 = F.playbackRecoveryDecision(
      { hasPlayed: true, recoveries: 2, kind: 'mkv' });
    assert.strictEqual(rec3.action, 'recover');
    assert.strictEqual(rec3.reload, true,
      'ultima tentativa recarrega a mesma fonte');
    assert.ok(rec3.graceMs > rec1.graceMs,
      'MKV convertendo ganha janela maior');
    assert.strictEqual(F.playbackRecoveryDecision(
      { hasPlayed: true,
        recoveries: F.PLAYBACK_MAX_RECOVERIES }).action,
      'failover', 'esgotado procura outra fonte, sem loop');
    assert.strictEqual(F.playbackRecoveryDecision(
      { hasPlayed: true, recoveries: 0,
        recovering: true }).action, 'wait',
      'erro repetido durante recuperacao nao gasta orcamento');
    assert.strictEqual(F.playbackRecoveryDecision(
      { hasPlayed: true, recoveries: 3,
        advancedSinceRecoverySec:
          F.PLAYBACK_RECOVERY_RESET_SEC }).attempt, 1,
      'tocar bem depois de recuperar devolve o orcamento');
    /* watchdog: antes de tocar vale o limite de comeco
       (MKV/retomada alta inclusos); depois de tocar, stall
       transitorio ganha tolerancia maior que o meio antigo */
    assert.strictEqual(F.stallLimitMs({ kind: 'file',
      hasPlayed: false, stallStartMs: 12000,
      stallMidMs: 10000 }), 12000);
    assert.ok(F.stallLimitMs({ kind: 'mkv',
      hasPlayed: false, stallStartMs: 12000,
      stallMidMs: 10000 }) >= 95000,
      'MKV retomando alto nao morre no limite do meio');
    assert.ok(F.stallLimitMs({ kind: 'file',
      hasPlayed: true, stallStartMs: 12000,
      stallMidMs: 10000 }) > 10000,
      'ja tocou: stall do meio tolerante');
    assert.ok(F.stallLimitMs({ kind: 'mkv',
      hasPlayed: true, stallStartMs: 12000,
      stallMidMs: 10000 })
      > F.stallLimitMs({ kind: 'file', hasPlayed: true,
        stallStartMs: 12000, stallMidMs: 10000 }),
      'cabeca da conversao MKV mais tolerante ainda');
    assert.ok(F.stallLimitMs({ kind: 'hls',
      hasPlayed: true, stallStartMs: 20000,
      stallMidMs: 18000 })
      > F.stallLimitMs({ kind: 'hls', hasPlayed: true,
        stallStartMs: 12000, stallMidMs: 10000 }),
      'internet fraca continua mais tolerante');

    /* Retomada Continuar/seek: limiar unico salvar/retomar,
       alvo pendente nao e sobrescrito pelo comeco da fonte,
       troca de fonte preserva posicao e Range ignorado pelo
       servidor vira fatia 206 no proxy. */
    assert.strictEqual(F.resumeTargetSec(45, false), 45,
      'saiu aos 45s retoma (limiar nao e mais 60s)');
    assert.strictEqual(F.resumeTargetSec(20, false), 0,
      'comecinho guardado nao retoma');
    assert.strictEqual(F.resumeTargetSec(20, true), 20,
      'seek/troca exato abaixo do limiar vale');
    assert.strictEqual(F.resumeTargetSec(0, true), 0);
    assert.strictEqual(F.pendingResumeDecision(
      { target: 2400, currentTime: 3, duration: 7200 })
      .action, 'seek', 'fonte comecou do zero: busca o alvo');
    assert.strictEqual(F.pendingResumeDecision(
      { target: 2400, currentTime: 2395, duration: 7200 })
      .action, 'done', 'startPosition assentou');
    assert.strictEqual(F.pendingResumeDecision(
      { target: 2400, currentTime: 0, duration: NaN })
      .action, 'wait', 'sem duracao espera');
    assert.strictEqual(F.pendingResumeDecision(
      { target: 2400, currentTime: 0, duration: 120 })
      .action, 'giveup', 'trailer nao recebe seek de 40min');
    assert.strictEqual(F.pendingResumeDecision(
      { target: 2400, currentTime: 0, duration: Infinity })
      .action, 'seek', 'duracao aberta ainda busca');
    assert.strictEqual(F.progressSaveAllowed(
      { currentTime: 61, duration: 7200, pendingTarget: 2400 }),
      false, 'comeco nao sobrescreve posicao guardada');
    assert.strictEqual(F.progressSaveAllowed(
      { currentTime: 2405, duration: 7200,
        pendingTarget: 2400 }), true, 'no alvo salva');
    assert.strictEqual(F.progressSaveAllowed(
      { currentTime: 61, duration: 7200, pendingTarget: 2400,
        pendingExpired: true }), true,
      'pendencia vencida libera salvar do comeco');
    assert.strictEqual(F.progressSaveAllowed(
      { currentTime: 600, duration: Infinity }), false,
      'duracao infinita nunca grava dur=null');
    assert.deepStrictEqual(F.capturedResume(
      { currentTime: 2, resume: 0, exact: false,
        pendingTarget: 2400 }),
      { resume: 2400, exact: true },
      'troca com alvo pendente preserva o alvo');
    assert.deepStrictEqual(F.capturedResume(
      { currentTime: 1234, resume: 0, exact: false }),
      { resume: 1234, exact: true },
      'troca manual preserva onde estava tocando');
    assert.deepStrictEqual(F.capturedResume(
      { currentTime: 0, resume: 900, exact: false }),
      { resume: 900, exact: false },
      'sem tocar ainda, fica a retomada guardada');
    assert.deepStrictEqual(F.rangeSlicePlan(
      'bytes=1000-', 200, 5000),
      { action: 'slice', start: 1000, end: 4999,
        total: 5000, length: 4000 },
      'servidor ignorou Range: fatia 206');
    assert.deepStrictEqual(F.rangeSlicePlan(
      'bytes=-500', 200, 5000),
      { action: 'slice', start: 4500, end: 4999,
        total: 5000, length: 500 }, 'range sufixo fatia');
    assert.deepStrictEqual(F.rangeSlicePlan(
      'bytes=6000-', 200, 5000),
      { action: 'unsatisfiable', total: 5000 },
      'range alem do arquivo e 416');
    assert.strictEqual(F.rangeSlicePlan(
      'bytes=1000-', 206, 4000), null,
      '206 do servidor passa como veio');
    assert.strictEqual(F.rangeSlicePlan(
      'bytes=1000-', 200, 0), null,
      'aberto sem tamanho nao fatia');
    assert.strictEqual(F.rangeSlicePlan(
      'bytes=0-99,200-299', 200, 5000), null,
      'multi-range passa como veio');
    /* Fiacao: Continuar passa a posicao do card, troca de
       fonte captura, pause salva e convidado usa o mesmo
       jam_continue local (namespace guest do sync.js). */
    const fsR = require('fs');
    const appR = fsR.readFileSync(
      __dirname + '/app.js', 'utf8');
    const mainR = fsR.readFileSync(
      __dirname + '/main.js', 'utf8');
    const syncR = fsR.readFileSync(
      __dirname + '/sync.js', 'utf8');
    assert.ok(appR.includes('continueResumeSec(cont,'),
      'Continuar carrega a posicao salva');
    assert.ok(appR.includes('capturePlayPosition();\n'
      + '    playSourceAt(Number(e.target.value),'
      + ' { explicit: true });'),
      'troca manual de fonte preserva posicao e e explicita');
    assert.ok(appR.includes('playCtx.pendingResume = target > 0'),
      'seek manual vira alvo pendente');
    assert.ok(appR.includes('F.progressSaveAllowed({'),
      'salvar nao sobrescreve retomada pendente');
    assert.ok(appR.includes('applyPendingResume();'),
      'retomada aplicada/conferida na fonte');
    const pauseAt = appR.indexOf('v.onpause = () => {');
    assert.ok(appR.slice(pauseAt, pauseAt + 700)
      .includes('saveVideoProgress();'),
      'pausar guarda a posicao');
    assert.ok(mainR.includes('rangeSlicePlan(range, r.status')
      && mainR.includes('sliceMediaStream(r.body, plan)'),
      'proxy fatia Range ignorado');
    assert.ok(syncR.includes("'guest:' + id.guestId"),
      'convidado tem namespace local proprio');
    assert.ok(!/guestActive\(\)[^\n]*jam_continue/.test(appR),
      'convidado nao e barrado do Continuar');
  }

  /* Bloco 2: home por perfil, historico unificado, busca
     universal e internet fraca (logica pura). */
  {
    const avail = ['hero', 'continue', 'shortcuts',
      'personal', 'row:terror', 'mylist', 'discover'];
    const def = F.resolveHomeLayout(null, avail, {});
    assert.deepStrictEqual(def.order, avail,
      'home padrao segue a ordem atual');
    assert.deepStrictEqual(def.pinned,
      ['music', 'tv', 'history', 'search']);
    const custom = F.resolveHomeLayout(
      { order: ['mylist', 'hero', 'row:terror', 'sumiu'],
        hidden: ['personal', 'sumiu'],
        pinned: ['tv', 'tv', 'settings', 'invalido'] },
      avail, {});
    assert.deepStrictEqual(custom.order.slice(0, 3),
      ['mylist', 'hero', 'row:terror'],
      'ordem guardada manda, desconhecido sai');
    assert.ok(custom.order.includes('discover'),
      'secao nova entra visivel no fim');
    assert.deepStrictEqual(custom.hidden, ['personal']);
    assert.ok(!custom.visible.includes('personal'));
    assert.deepStrictEqual(custom.pinned, ['tv', 'settings']);
    assert.deepStrictEqual(
      F.moveHomeItem(['a', 'b', 'c'], 'b', -1),
      ['b', 'a', 'c'], 'subir troca com o anterior');
    assert.deepStrictEqual(
      F.moveHomeItem(['a', 'b'], 'a', -1), ['a', 'b'],
      'primeiro nao sobe alem do topo');
    assert.deepStrictEqual(
      F.toggleHomeHidden(['x'], 'x'), []);
    assert.deepStrictEqual(
      F.toggleHomePinned(['music'], 'tv', false),
      ['music', 'tv']);
    assert.deepStrictEqual(
      F.toggleHomePinned([], 'settings', true), [],
      'atalho de adulto nao fixa no infantil');
    const kidsLayout = F.resolveHomeLayout(
      { order: avail, hidden: [], pinned: ['settings', 'tv'] },
      ['hero', 'continue', 'shortcuts',
        'row:animacao', 'mylist'], { kids: true });
    assert.deepStrictEqual(kidsLayout.pinned, ['tv'],
      'infantil so atalho permitido');
    assert.ok(!kidsLayout.order.includes('row:terror'),
      'infantil so secao permitida');
    /* Editar no infantil nao apaga o guardado do adulto. */
    const merged = F.mergeHomeLayout(
      { order: ['row:terror', 'hero'], hidden: ['row:terror'],
        pinned: ['tv'] },
      { order: ['hero', 'mylist'], hidden: [],
        pinned: ['music'] },
      ['hero', 'mylist']);
    assert.ok(merged.order.includes('row:terror'));
    assert.ok(merged.hidden.includes('row:terror'),
      'oculto do outro modo preservado');
    /* Restaurar padrao = sem layout guardado. */
    assert.deepStrictEqual(
      F.resolveHomeLayout(null, avail, {}).hidden, []);

    const hist = F.unifiedHistory({
      video: [
        { id: 'm1', type: 'movie', title: 'Filme Um',
          profile: 'p1', updatedAt: 300,
          extra: 'Family' },
        { id: 's1', type: 'series', title: 'Serie Um',
          profile: 'p2', updatedAt: 400, season: 1,
          episode: 2, extra: 'Drama' },
        { id: 'm2', type: 'movie', title: 'Legado',
          updatedAt: 100, extra: 'Comedy, Family' },
      ],
      music: [
        { id: 'a1', title: 'Musica Um', artist: 'Artista',
          profile: 'p1', at: 500 },
        { id: 'a2', title: 'Musica Alheia', profile: 'p2',
          at: 600 },
        { id: 'a3', title: 'Musica Legada', at: 50 },
      ],
      tv: [
        { name: 'Canal Kids', group: 'Infantil',
          source: 'Fonte', at: 200 },
        { name: 'Canal Filme', group: 'Filmes',
          source: 'Fonte', at: 700 },
      ],
    }, { profile: { id: 'p1' }, profileId: 'p1',
      firstProfileId: 'p1' });
    assert.deepStrictEqual(hist.map(e => e.title),
      ['Canal Filme', 'Musica Um', 'Filme Um', 'Canal Kids',
        'Legado', 'Musica Legada'],
      'historico junta e ordena, outro perfil fora');
    assert.deepStrictEqual(
      F.unifiedHistory({ video: [], music: hist
        .filter(e => e.kind === 'music')
        .map(e => e.ref), tv: [] },
        { profileId: 'p2', firstProfileId: 'p1' })
        .map(e => e.title), [],
      'musica do p1 nao vaza pro p2');
    assert.strictEqual(F.unifiedHistory({
      video: [{ id: 'm1', type: 'movie', title: 'F',
        profile: 'p1', extra: 'Family' }],
      music: [{ id: 'a1', title: 'M', profile: 'p1' },
        { id: 'a9', title: 'Legada' }],
      tv: [{ name: 'K', group: 'Infantil', source: 'F' },
        { name: 'A', group: 'Filmes', source: 'F' }],
    }, { profile: { id: 'p1', kids: true, kidsMaxAge: 12 },
      profileId: 'p1', firstProfileId: 'p1' }).length, 2,
      'infantil: filme familia + TV kids, musica fora');
    assert.deepStrictEqual(hist
      .filter(e => e.kind === 'tv').length, 2);
    const filtered = F.unifiedHistory({
      video: [{ id: 'm1', type: 'movie',
        title: 'Ação Total', profile: 'p1', extra: '' }],
      music: [], tv: [],
    }, { profileId: 'p1', firstProfileId: 'p1',
      filter: 'movie', query: 'acao' });
    assert.strictEqual(filtered.length, 1,
      'filtro + busca rapida sem acento');
    assert.strictEqual(F.unifiedHistory({
      video: [{ id: 'm1', type: 'movie', title: 'F',
        profile: 'p1' }], music: [], tv: [],
    }, { profileId: 'p1', firstProfileId: 'p1',
      filter: 'tv' }).length, 0, 'filtro de categoria');
    const tvHist = F.recordTvHistory(
      [{ name: 'Canal', group: 'Filmes', source: 'F',
        at: 1 }],
      { name: 'Canal', group: 'Filmes', source: 'F',
        logo: 'https://img.exemplo/c.png',
        url: 'https://fonte.exemplo/x?token=segredo' },
      999);
    assert.strictEqual(tvHist.length, 1,
      'TV deduplica canal+fonte');
    assert.ok(!JSON.stringify(tvHist).includes('segredo')
      && !JSON.stringify(tvHist).includes('fonte.exemplo'),
      'historico de TV sem URL de canal');

    const grouped = F.groupUniversalResults({
      movie: [
        { id: 'tt1', type: 'movie', title: 'Um',
          genres: ['Family'] },
        { id: 'x1', imdbId: 'tt1', type: 'movie',
          title: 'Um de novo', genres: ['Family'] },
        { id: 'tt2', type: 'movie', title: 'Terror',
          genres: ['Horror'] },
      ],
      series: [{ id: 'tt3', type: 'series', title: 'S',
        genres: ['Animation', 'Family'] }],
      music: [{ id: 'a1', title: 'M' }],
      albums: [{ title: 'Album' }],
      tv: [{ name: 'Kids', group: 'Infantil' },
        { name: 'Filmes', group: 'Filmes' }],
    }, { profile: { kids: true, kidsMaxAge: 12 } });
    assert.deepStrictEqual(grouped.movie.map(x => x.id),
      ['tt1'], 'busca dedupe + infantil no filme');
    assert.strictEqual(grouped.series.length, 1);
    assert.deepStrictEqual(grouped.music, [],
      'musica sem classificacao fora no infantil');
    assert.deepStrictEqual(grouped.albums, []);
    assert.deepStrictEqual(grouped.tv.map(x => x.name),
      ['Kids'], 'TV infantil so grupo permitido');
    assert.ok(grouped.musicBlockedKids);
    assert.ok(F.universalHasAny(grouped));
    assert.ok(!F.universalHasAny(
      F.groupUniversalResults({}, {})),
      'busca vazia limpa');
    const adultGrouped = F.groupUniversalResults({
      music: [{ id: 'a1', title: 'M' }],
      tv: [{ name: 'Filmes', group: 'Filmes' }],
    }, { profile: { kids: false } });
    assert.strictEqual(adultGrouped.music.length, 1);
    assert.strictEqual(adultGrouped.tv.length, 1);

    // playlists YTM: dedupe, castSafe, infantil, sementes, TTL
    const plDedupe = F.dedupeYtmPlaylists([
      { browseId: 'VLPL12345678', title: 'Trap',
        image: 'https://i.ytimg.com/a.jpg?sig=segredo' },
      { browseId: 'VLPL12345678', title: 'Trap de novo' },
      { browseId: 'VLPL87654321', title: 'trap' },
      { browseId: 'VLWL12345678', title: 'Privada' },
      { browseId: 'VLPL11111111', title: 'Funk',
        image: 'file:///capa-local.jpg' },
    ], ['VLPL11111111']);
    assert.strictEqual(plDedupe.length, 1);
    assert.strictEqual(plDedupe[0].image,
      'https://i.ytimg.com/a.jpg',
      'imagem salva sem assinatura (castSafe)');
    assert.ok(F.kidsPlaylistAllowed(
      { browseId: 'VLPL12345678',
        title: 'Musicas infantis' }, { kids: true }));
    assert.ok(!F.kidsPlaylistAllowed(
      { browseId: 'VLPL12345678', title: 'Trap pesado' },
      { kids: true }));
    assert.ok(!F.kidsPlaylistAllowed(
      { browseId: 'VLPL12345678', title: 'Hits brasil' },
      { kids: true }), 'sem sinal infantil fica fora');
    assert.deepStrictEqual(F.playlistForYouQueries(
      { artists: [], terms: [] }),
      ['hits brasil playlist', 'top brasil playlist',
       'musicas em alta playlist'], 'comeco frio');
    assert.ok(F.playlistForYouQueries({ kids: true })
      .every(q => q.includes('infantis')));
    assert.strictEqual(F.playlistForYouQueries(
      { artists: ['A', 'B', 'C'], terms: ['trap'],
        seed: 1 }).length, 3);
    assert.ok(F.playlistCacheFresh(
      { at: 1000, items: [{}] }, 1000 + 60 * 1000));
    assert.ok(!F.playlistCacheFresh(
      { at: 1000, items: [{}] },
      1000 + F.PLAYLIST_FOR_YOU_TTL_MS + 1), 'TTL vencido');
    const groupedPl = F.groupUniversalResults({
      playlists: [{ browseId: 'VLPL12345678',
        title: 'Trap' }] }, { profile: { kids: false } });
    assert.strictEqual(F.HOME_PLAYLIST_MAX, 8,
      'home: playlists 8');
    assert.strictEqual(F.HOME_SONG_ROW_MAX, 12,
      'home: faixas 12/fileira');
    assert.strictEqual(F.HOME_COLLECTION_MAX, 8,
      'home: colecoes 8');
    assert.ok(F.HOME_PLAYLIST_MAX < F.HOME_SONG_ROW_MAX
      && F.HOME_PLAYLIST_AFTER_SONG_ROWS >= 2,
      'home equilibrada, playlist depois das faixas');
    assert.strictEqual(groupedPl.playlists.length, 1);
    assert.deepStrictEqual(F.groupUniversalResults({
      playlists: [{ browseId: 'VLPL12345678',
        title: 'Trap' }] },
      { profile: { kids: true } }).playlists, [],
      'playlist fora da busca universal infantil');

    const weak = F.weakNetProfile(true);
    const normal = F.weakNetProfile(false);
    assert.ok(weak.concurrency < normal.concurrency);
    assert.strictEqual(weak.preloadCategories, false);
    assert.strictEqual(weak.prefetchNext, false);
    assert.ok(weak.seekToleranceMs > normal.seekToleranceMs);
    assert.ok(weak.stallMidMs > normal.stallMidMs);
    assert.strictEqual(F.seekErrorDecision({
      seekActive: true, msSinceSeek: 20000, recoveries: 0,
      toleranceMs: weak.seekToleranceMs,
      maxRecoveries: weak.seekRecoveries }).action,
      'recover', 'fraca tolera mais no seek');
    assert.strictEqual(F.seekErrorDecision({
      seekActive: true, msSinceSeek: 20000, recoveries: 0 })
      .action, 'failover', 'normal mantem a guarda antiga');
    const ordered = F.weakSourceOrder([
      { label: 'Filme 2160p Dublado', dubbed: true,
        score: 130 },
      { label: 'Filme 720p Dublado', dubbed: true,
        score: 108 },
      { label: 'Filme Dublado', dubbed: true, score: 100 },
      { label: 'Filme 480p Legendado', dubbed: false,
        score: 50 },
    ]);
    assert.deepStrictEqual(ordered.map(x => x.label), [
      'Filme 720p Dublado', 'Filme Dublado',
      'Filme 2160p Dublado', 'Filme 480p Legendado'],
      'fraca: leve dublada primeiro, sem fingir rotulo');
    assert.strictEqual(F.sourceHeight(
      { label: 'x 1080p' }), 1080);
    assert.strictEqual(F.sourceHeight({ label: 'x' }), 0);
    const audio = F.weakAudioOrder([
      { label: 'local/VISIONOS/251', itag: 251 },
      { label: 'invidious-proxy/140' },
      { label: 'local/VISIONOS/249', itag: 249 },
      { label: 'local/IOS/139', itag: 139 },
      { label: 'offline', direct: true },
    ]);
    assert.deepStrictEqual(audio.map(x => x.label), [
      'offline', 'local/VISIONOS/249',
      'local/VISIONOS/251', 'invidious-proxy/140',
      'local/IOS/139'],
      'audio leve dentro da mesma confianca');
    assert.strictEqual(F.hlsCapLevel(
      [{ height: 360 }, { height: 720 }, { height: 1080 }],
      720), 1, 'teto HLS no nivel leve');
    assert.strictEqual(F.hlsCapLevel(
      [{ height: 1080 }, { height: 2160 }], 720), 0,
      'sem nivel leve, o menor que existe');
    assert.strictEqual(F.hlsCapLevel([], 720), -1);
    /* Ligacao na tela (sem DOM): chaves isoladas e entradas
       existem no app, sem blur novo no CSS. */
    const fsB2 = require('fs');
    const appB2 = fsB2.readFileSync(
      __dirname + '/app.js', 'utf8');
    const cssB2 = fsB2.readFileSync(
      __dirname + '/style.css', 'utf8');
    ['pc_home_layout_', 'pc_tv_history_', 'pc_weak_net_',
      'renderUniversalSearch', 'renderHistory',
      'homeEditorModal', 'weakSourceOrder',
      'weakAudioOrder', 'recordTvHistory',
      'Restaurar padrão'].forEach(needle =>
        assert.ok(appB2.includes(needle),
          'app liga ' + needle));
    assert.ok(!cssB2.includes('backdrop-filter'),
      'sem backdrop-filter pesado');
  }

    /* ---------- Bloco 3 + paridade infantil (PC) ---------- */
    const kidsProf = { id: 'pk', kids: true, kidsMaxAge: 12 };
    const adultProf = { id: 'pa', kids: false };
    /* Selo/tema: adulto sem selo, infantil com selo. */
    assert.strictEqual(F.profileChrome(adultProf).badge, '');
    assert.strictEqual(F.profileChrome(adultProf).theme, '');
    assert.strictEqual(F.profileChrome(kidsProf).badge,
      'Infantil');
    assert.strictEqual(F.profileChrome(kidsProf).theme,
      'kids');
    assert.strictEqual(F.profileChrome(null).kids, false);
    /* Placeholder universal sem token literal. */
    Object.values(F.SEARCH_PLACEHOLDERS).forEach(ph =>
      assert.ok(!ph.includes('{') && !ph.includes('}'),
        'placeholder limpo: ' + ph));
    assert.ok(F.searchPlaceholder('universal')
      .includes('música'));
    /* Densidade infantil: pagina esparsa + fallback Familia
       enche a fileira; adulto (Duna) e terror nao entram. */
    const dune = { id: 'tt15239678', type: 'movie',
      title: 'Duna: Parte Dois',
      genres: ['Science Fiction', 'Adventure'],
      ageRating: 'PG-13' };
    const sparse = [dune,
      { id: 'f1', type: 'movie', title: 'Familia 1',
        genres: ['Animation', 'Family'] },
      { id: 'h1', type: 'movie', title: 'Terror Familia',
        genres: ['Family', 'Horror'] }];
    const familyPage = Array.from({ length: 16 }, (_, i) => ({
      id: 'fam' + i, type: 'movie', title: 'Familia ' + i,
      genres: ['Family', 'Comedy'] }));
    const dense = F.denseKidsItems(
      [sparse, familyPage, familyPage], kidsProf, 18);
    assert.ok(dense.length >= 12,
      'fileira infantil densa: ' + dense.length);
    assert.ok(!dense.some(x => x.id === dune.id),
      'Duna fora do infantil');
    assert.ok(!dense.some(x => x.id === 'h1'),
      'denylist de genero continua');
    assert.strictEqual(new Set(dense.map(x => x.id)).size,
      dense.length, 'sem duplicar na agregacao');
    const plan = F.kidsCatalogPlan('movie',
      'genre=Animation', 0);
    assert.ok(plan.some(x => x.spec === 'genre=Family'),
      'plano cai pra Familia');
    assert.ok(plan.filter(x =>
      x.spec === 'genre=Animation').length >= 3,
      'plano pagina a fileira');
    /* Estatisticas: isolamento e infantil sem musica. */
    let stats = F.statsRecord(null, { kind: 'movie',
      seconds: 600, play: true, categories: ['Família'],
      at: 1000 });
    stats = F.statsRecord(stats, { kind: 'music',
      seconds: 300, play: true, categories: ['Artista X'],
      at: 2000 });
    stats = F.statsRecord(stats, { kind: 'music',
      seconds: 99999, kids: true, at: 3000 });
    const sumAdult = F.statsSummary(stats, adultProf);
    const sumKids = F.statsSummary(stats, kidsProf);
    assert.strictEqual(sumAdult.totalSec, 900);
    assert.strictEqual(sumKids.totalSec, 600,
      'infantil nao ve tempo de musica');
    assert.ok(!sumKids.categories.some(c =>
      c.name === 'Artista X'));
    assert.strictEqual(sumKids.categories[0].name, 'Família');
    assert.strictEqual(F.statsRecord(null,
      { kind: 'movie', seconds: 999999 }).byKind.movie.sec,
      3600, 'teto por evento');
    /* Compartilhar sanitizado: sem URL/token/e-mail/addon. */
    const share1 = F.shareText({ kind: 'movie',
      title: 'Filme https://fonte.exemplo/x?token=abc123',
      year: '2024', genres: ['Drama'],
      imdbId: 'tt1234567' });
    assert.ok(!share1.includes('fonte.exemplo'));
    assert.ok(!/token/i.test(share1));
    assert.ok(share1.includes(
      'https://www.imdb.com/title/tt1234567/'));
    const share2 = F.shareText({ kind: 'music',
      title: 'Musica', artist: 'a@b.com Artista',
      album: 'Album' });
    assert.ok(!share2.includes('@'));
    assert.ok(!share2.includes('http'));
    const share3 = F.shareText({ kind: 'collection',
      name: 'Minha', items: [{ title: 'Um' },
        { title: 'Dois https://x.y/z' }] });
    assert.ok(share3.includes('Um') && !share3.includes('x.y'));
    assert.strictEqual(F.shareText({ kind: 'movie',
      title: 'X', imdbId: 'https://evil' }).includes('evil'),
      false);
    /* Colecoes CRUD + filtro infantil. */
    let cols = F.collectionCreate([], 'Favoritos',
      { profile: adultProf, id: 'c1', now: 10 });
    assert.ok(cols.ok);
    assert.strictEqual(F.collectionCreate(cols.list,
      'favoritos', { profile: adultProf }).ok, false,
      'nome duplicado fora');
    cols = F.collectionAddItem(cols.list, 'c1',
      { kind: 'movie', id: 'f1', title: 'Familia 1',
        genres: ['Family'], image: 'https://img.exemplo/a.jpg',
        url: 'https://fonte.exemplo/segredo' },
      { profile: adultProf, now: 20 });
    assert.ok(cols.ok);
    assert.ok(!JSON.stringify(cols.list)
      .includes('segredo'), 'colecao nao guarda URL de fonte');
    assert.strictEqual(F.collectionAddItem(cols.list, 'c1',
      { kind: 'movie', id: 'f1', title: 'Familia 1',
        genres: ['Family'] },
      { profile: adultProf }).error, 'duplicate');
    cols = F.collectionAddItem(cols.list, 'c1',
      { kind: 'music', id: 'm1', title: 'Musica 1',
        artist: 'Artista' }, { profile: adultProf, now: 30 });
    cols = F.collectionAddItem(cols.list, 'c1',
      { kind: 'movie', id: dune.id, title: dune.title,
        genres: dune.genres, ageRating: dune.ageRating },
      { profile: adultProf, now: 40 });
    const colsKids = F.cleanCollections(cols.list, kidsProf);
    assert.deepStrictEqual(
      colsKids[0].items.map(x => x.id), ['f1'],
      'infantil so ve o permitido na colecao');
    assert.strictEqual(F.collectionAddItem(cols.list, 'c1',
      { kind: 'music', id: 'm2', title: 'Outra' },
      { profile: kidsProf }).ok, false,
      'musica nao entra em colecao no infantil');
    const renamed = F.collectionRename(cols.list, 'c1',
      'Pra rever', { profile: adultProf, now: 50 });
    assert.ok(renamed.ok
      && renamed.list[0].name === 'Pra rever');
    const removed = F.collectionRemoveItem(renamed.list,
      'c1', 'music', 'm1');
    assert.ok(removed.ok && !removed.list[0].items
      .some(x => x.id === 'm1'));
    assert.strictEqual(F.collectionDelete(removed.list, 'c1',
      { profile: adultProf }).list.length, 0);
    /* Downloads por perfil + infantil + retomada. */
    const dlMusic = [{ id: 'm1', title: 'M', state: 'done',
        size: 100, profile: 'pa' },
      { id: 'm2', title: 'Legada', state: 'done', size: 50 }];
    const dlMovie = [{ id: 'f1', title: 'Familia',
        type: 'movie', state: 'done', size: 200,
        profile: 'pk', item: { extra: 'Family, Comedy' } },
      { id: 'd1', title: 'Duna: Parte Dois', type: 'movie',
        state: 'done', size: 900, profile: 'pa',
        ageRating: 'PG-13',
        item: { extra: 'Science Fiction, Adventure' } },
      { id: 's1', title: 'Serie Familia', type: 'series',
        state: 'paused', size: 0, profile: 'pk',
        item: { extra: 'Family' } }];
    assert.strictEqual(F.downloadVisible(dlMusic[0],
      'music', kidsProf, 'pa'), false,
      'musica de adulto nao vaza pro infantil');
    assert.strictEqual(F.downloadVisible(dlMusic[1],
      'music', adultProf, 'pa'), true,
      'legado vale no primeiro perfil');
    assert.strictEqual(F.downloadVisible(dlMusic[1],
      'music', kidsProf, 'pa'), false);
    assert.strictEqual(F.downloadVisible(dlMovie[1],
      'movie', kidsProf, 'pa'), false,
      'filme adulto baixado nao vaza pro infantil');
    assert.strictEqual(F.downloadVisible(dlMovie[0],
      'movie', kidsProf, 'pa'), true);
    assert.strictEqual(F.downloadVisible(dlMovie[0],
      'movie', adultProf, 'pa'), false,
      'download do infantil nao aparece no adulto');
    const dlSumKids = F.downloadsSummary(
      { music: dlMusic, movie: dlMovie }, kidsProf, 'pa');
    assert.strictEqual(dlSumKids.total, 2);
    assert.strictEqual(dlSumKids.totalBytes, 200);
    assert.strictEqual(dlSumKids.states.paused, 1);
    const dlSumAdult = F.downloadsSummary(
      { music: dlMusic, movie: dlMovie }, adultProf, 'pa');
    assert.strictEqual(dlSumAdult.totalBytes, 1050);
    assert.strictEqual(F.downloadResumePlan(500, 1000, 206),
      'append');
    assert.strictEqual(F.downloadResumePlan(500, 1000, 200),
      'restart');
    assert.strictEqual(F.downloadResumePlan(1000, 1000, 416),
      'done');
    /* Ligacao na tela/processo (sem DOM/Electron). */
    const fsB3 = require('fs');
    const readB3 = f => fsB3.readFileSync(
      __dirname + '/' + f, 'utf8');
    const appB3 = readB3('app.js');
    const mainB3 = readB3('main.js');
    const preB3 = readB3('preload.js');
    const htmlB3 = readB3('index.html');
    const cssB3 = readB3('style.css');
    ['applyProfileChrome', 'clearStaleProfileUi',
      'catalogDense', 'kidsCatalogPlan', 'pc_stats_',
      'pc_collections_', 'statsTick', 'sharePayload',
      'addToCollectionDialog', 'downloadPause',
      'downloadResume', 'downloadCancel',
      'downloadsSummary', 'searchPlaceholder']
      .forEach(needle => assert.ok(appB3.includes(needle),
        'app liga ' + needle));
    ['pauseDownload', 'resumeDownload', 'cancelDownload',
      'download-pause', 'Range'].forEach(needle =>
        assert.ok(mainB3.includes(needle),
          'main liga ' + needle));
    ['downloadPause', 'downloadResume', 'downloadCancel']
      .forEach(needle => assert.ok(preB3.includes(needle),
        'preload liga ' + needle));
    /* Preload com sandbox: require de modulo Node (os, fs)
       derruba a ponte e o app abre em tela preta. */
    assert.ok(!/require\(['"](os|fs|path|child_process)['"]\)/
      .test(preB3), 'preload sem modulo Node (sandbox)');
    assert.ok(preB3.includes('device-name-sync')
      && mainB3.includes('device-name-sync'),
      'hostname vem do main por IPC');
    assert.ok(htmlB3.includes('id="kids-badge"'));
    assert.ok(cssB3.includes('html[data-kids="1"]'));
    assert.ok(!cssB3.includes('backdrop-filter'),
      'sem backdrop-filter pesado');
    [appB3, htmlB3, readB3('features.js')].forEach(text =>
      assert.ok(!text.includes('{search}'),
        'sem token literal de busca'));
    const emojiRe = /[\u{1F000}-\u{1FAFF}]/u;
    [appB3, mainB3, preB3, htmlB3, cssB3,
      readB3('features.js')].forEach(text =>
        assert.ok(!emojiRe.test(text), 'sem emoji novo'));


    /* ---------- Bloco 4 (PC): EPG, temas, controle,
       importacao de playlist ---------- */
    const nowB4 = Date.parse('2026-12-21T20:00:00Z');
    const chanKids = { name: 'Canal Kids', group: 'Infantil',
      source: 'Teste', tvgId: 'kids.br' };
    const chanAdult = { name: 'Canal Filmes',
      group: 'Filmes', source: 'Teste', tvgId: 'filmes.br' };
    const progsB4 = [
      { title: 'Desenho da Tarde', start: nowB4 - 1800000,
        stop: nowB4 + 1800000, rating: 'L',
        genres: ['Infantil'] },
      { title: 'Jornalzinho', start: nowB4 + 1800000,
        stop: nowB4 + 3600000, rating: '10' },
      { title: 'Filme de Terror', start: nowB4 + 3600000,
        stop: nowB4 + 7200000, rating: '18',
        genres: ['Terror'] },
    ];
    const epgNowB4 = F.epgForChannel(chanKids, progsB4,
      nowB4, kidsProf);
    assert.strictEqual(epgNowB4.state, 'now');
    assert.strictEqual(epgNowB4.now.title, 'Desenho da Tarde');
    assert.strictEqual(epgNowB4.next.title, 'Jornalzinho');
    assert.ok(Math.abs(epgNowB4.progress - 0.5) < 0.01);
    assert.ok(!JSON.stringify(epgNowB4)
      .includes('Filme de Terror'),
      'programa 18 nao aparece no infantil');
    assert.strictEqual(F.epgForChannel(chanAdult, progsB4,
      nowB4, kidsProf).state, 'blocked',
      'canal fora de Infantil/Familia bloqueado');
    assert.strictEqual(F.epgForChannel(chanAdult, [],
      nowB4, adultProf).label, 'Sem programação desta fonte',
      'fallback limpo sem EPG');
    assert.strictEqual(F.epgForChannel(chanAdult,
      [{ title: 'Depois', start: nowB4 + 3600000,
         stop: nowB4 + 7200000 }], nowB4, adultProf).state,
      'upcoming');
    /* XMLTV com fuso, categoria e rating; canal nao pedido
       fica fora e programa velho nao entra. */
    const xmltvB4 = '<tv>'
      + '<programme start="20261221193000 -0300" '
      + 'stop="20261221210000 -0300" channel="kids.br">'
      + '<title>Desenho &amp; Cia</title>'
      + '<category>Infantil</category>'
      + '<rating><value>L</value></rating></programme>'
      + '<programme start="20261220080000 -0300" '
      + 'stop="20261220090000 -0300" channel="kids.br">'
      + '<title>Velho</title></programme>'
      + '<programme start="20261221193000 -0300" '
      + 'stop="20261221210000 -0300" channel="outro.br">'
      + '<title>Outro</title></programme></tv>';
    const guideB4 = F.parseXmltv(xmltvB4,
      { channelIds: ['kids.br'],
        nowMs: Date.parse('2026-12-21T23:00:00Z') });
    assert.deepStrictEqual(Object.keys(guideB4), ['kids.br']);
    assert.strictEqual(guideB4['kids.br'].length, 1);
    assert.strictEqual(guideB4['kids.br'][0].title,
      'Desenho & Cia');
    assert.strictEqual(guideB4['kids.br'][0].start,
      Date.parse('2026-12-21T22:30:00Z'));
    /* Timeline estilo Pluto (episode aninhado). */
    const plutoB4 = F.cleanPrograms([{
      start: new Date(nowB4 - 600000).toISOString(),
      stop: new Date(nowB4 + 1200000).toISOString(),
      title: 'Serie X',
      episode: { name: 'Ep 1', rating: 'TV-PG',
        genre: 'Comedy' } }], nowB4);
    assert.strictEqual(plutoB4[0].title, 'Serie X');
    assert.strictEqual(plutoB4[0].rating, 'TV-PG');

    /* Temas: escolha do perfil, legado semeia, infantil
       manda por cima sem apagar a escolha. */
    const themeAdult = F.resolveTheme(
      { skin: 3, accent: 2, density: 'compact',
        text: 'normal' }, { skin: 1, accent: 1 }, adultProf);
    assert.strictEqual(themeAdult.effectiveSkin, '3');
    assert.strictEqual(themeAdult.effectiveAccent, 2);
    assert.strictEqual(themeAdult.effectiveDensity, 'compact');
    const themeKids = F.resolveTheme(
      { skin: 3, accent: 2, density: 'compact',
        text: 'normal' }, null, kidsProf);
    assert.strictEqual(themeKids.effectiveSkin, 'kids');
    assert.strictEqual(themeKids.effectiveAccent, 'kids');
    assert.strictEqual(themeKids.effectiveDensity,
      'comfortable');
    assert.strictEqual(themeKids.effectiveText, 'large');
    assert.strictEqual(themeKids.skin, 3,
      'escolha guardada nao e apagada pelo infantil');
    assert.strictEqual(F.cleanTheme({ skin: 99, accent: -2,
      density: 'x', text: 'y' }, { skin: 1, accent: 4 }).skin,
      3, 'valor fora da faixa cai no teto');
    assert.strictEqual(F.resolveTheme(null,
      { skin: 2, accent: 5 }, adultProf).skin, 2,
      'sem escolha do perfil, legado semeia');

    /* Controle: isolamento de perfil e trava infantil. */
    const safeSong = { id: 's1', title: 'Cantiga',
      artist: 'Turma', genres: ['Infantil'],
      explicit: false };
    const adultSong = { id: 's2', title: 'Hit',
      artist: 'Alguem', explicit: true };
    const unknownSong = { id: 's3', title: 'Sem Sinal',
      artist: 'Alguem' };
    assert.strictEqual(F.kidsMusicAllowed(safeSong, kidsProf),
      true);
    assert.strictEqual(F.kidsMusicAllowed(adultSong, kidsProf),
      false, 'explicita fora');
    assert.strictEqual(
      F.kidsMusicAllowed(unknownSong, kidsProf), false,
      'sem sinal seguro fica fora');
    assert.strictEqual(
      F.kidsMusicAllowed(unknownSong, adultProf), true);
    const ctxKids = { profile: kidsProf, profileId: 'pk',
      current: safeSong, queue: [safeSong, adultSong],
      index: 0 };
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'pause', profileId: 'pk', payload: {} },
      ctxKids).ok, true, 'pausar sempre pode');
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'volume', profileId: 'pk',
        payload: { level: 40 } }, ctxKids).ok, true);
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'next', profileId: 'pk', payload: {} },
      ctxKids).ok, false,
      'pular pra faixa adulta bloqueado');
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'playSong', profileId: 'pk',
        payload: { song: safeSong, queue: [safeSong] } },
      ctxKids).ok, true);
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'queueAdd', profileId: 'pk',
        payload: { song: unknownSong } }, ctxKids).ok, false);
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'infinity', profileId: 'pk',
        payload: { enabled: true } }, ctxKids).ok, false,
      'radio infinita fora do infantil');
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'pause', profileId: 'outro', payload: {} },
      ctxKids).reason, 'profile',
      'comando de outro perfil nao entra');
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'apagarTudo', profileId: 'pk', payload: {} },
      ctxKids).ok, false, 'tipo desconhecido nao aplica');
    assert.strictEqual(F.remoteCommandDecision(
      { type: 'next', profileId: 'pa', payload: {} },
      { profile: adultProf, profileId: 'pa',
        current: adultSong, queue: [adultSong], index: 0 })
      .ok, true, 'adulto sem trava nova');

    /* Link de playlist: so https publico dos dois
       provedores; local/privado/credencial fora. */
    const spId = '37i9dQZF1DXcBWIGoYBM5M';
    assert.strictEqual(F.parsePlaylistLink(
      'https://open.spotify.com/intl-pt/playlist/' + spId
      + '?si=abc').ok, true);
    assert.strictEqual(F.parsePlaylistLink(
      'https://open.spotify.com/album/' + spId).kind,
      'album');
    assert.strictEqual(F.parsePlaylistLink(
      'https://music.youtube.com/playlist?list=PLabcDEF123456')
      .provider, 'youtube');
    assert.strictEqual(F.parsePlaylistLink(
      'https://www.youtube.com/watch?v=abcdefghijk'
      + '&list=PLabcDEF123456').ok, true);
    ['http://open.spotify.com/playlist/' + spId,
     'https://open.spotify.com/track/' + spId,
     'https://user:pass@open.spotify.com/playlist/' + spId,
     'https://127.0.0.1/playlist/' + spId,
     'https://192.168.0.10/playlist?list=PLabcDEF123456',
     'https://localhost/playlist?list=PLabcDEF123456',
     'https://www.youtube.com/playlist?list=WL',
     'https://www.youtube.com/watch?v=abcdefghijk',
     'spotify:playlist:' + spId,
     'https://exemplo.com/playlist/' + spId,
     'nao e link', '',
    ].forEach(bad => assert.strictEqual(
      F.parsePlaylistLink(bad).ok, false,
      'link recusado: ' + bad.slice(0, 48)));
    const planB4 = F.playlistFetchPlan(F.parsePlaylistLink(
      'https://open.spotify.com/playlist/' + spId));
    assert.strictEqual(planB4.url,
      'https://open.spotify.com/embed/playlist/' + spId,
      'busca so no endereco publico fixo');

    /* Parsers publicos e manuais. */
    const embedB4 = '<script id="__NEXT_DATA__">'
      + JSON.stringify({ props: { pageProps: { state:
        { data: { entity: { name: 'Minha Lista',
          type: 'playlist', trackList: [
            { title: 'Um', subtitle: 'Artista A',
              duration: 201000, isExplicit: false },
            { title: 'Dois', subtitle: 'Artista B',
              duration: 180000, isExplicit: true },
          ] } } } } } }) + '</script>';
    const spotB4 = F.parseSpotifyEmbed(embedB4);
    assert.strictEqual(spotB4.name, 'Minha Lista');
    assert.strictEqual(spotB4.tracks.length, 2);
    assert.strictEqual(spotB4.tracks[0].durationSec, 201);
    assert.strictEqual(spotB4.tracks[1].explicit, true);
    const feedB4 = F.parseYoutubeFeed('<feed>'
      + '<title>Lista YT</title><entry>'
      + '<yt:videoId>abcdefghijk</yt:videoId>'
      + '<title>Um</title><author><name>Artista A - Topic'
      + '</name></author></entry></feed>');
    assert.strictEqual(feedB4.tracks[0].videoId,
      'abcdefghijk');
    assert.strictEqual(feedB4.tracks[0].artist, 'Artista A');
    const csvB4 = F.parseManualTracks(
      'artista;titulo;album\nA;Um;Disco\nA;Um;Disco\nB;Dois;');
    assert.strictEqual(csvB4.format, 'csv');
    assert.strictEqual(csvB4.tracks.length, 2);
    assert.strictEqual(csvB4.duplicates, 1,
      'dedupe artista+titulo');
    const jsonB4 = F.parseManualTracks(JSON.stringify({
      name: 'Do JSON', tracks: [
        { track: { name: 'Tres',
            artists: [{ name: 'C' }],
            album: { name: 'Album C' }, explicit: false,
            duration_ms: 190000 } }] }));
    assert.strictEqual(jsonB4.name, 'Do JSON');
    assert.strictEqual(jsonB4.tracks[0].artist, 'C');
    assert.strictEqual(jsonB4.tracks[0].durationSec, 190);
    const m3uB4 = F.parseManualTracks('#EXTM3U\n'
      + '#EXTINF:200,A - Um\n'
      + 'https://www.youtube.com/watch?v=abcdefghijk\n'
      + '#EXTINF:-1,B - Dois\nhttps://exemplo.com/x.mp3\n');
    assert.strictEqual(m3uB4.format, 'm3u');
    assert.strictEqual(m3uB4.tracks[0].videoId,
      'abcdefghijk');
    assert.ok(!JSON.stringify(m3uB4).includes('exemplo.com'),
      'URL da lista nao e guardada');
    const linesB4 = F.parseManualTracks('A - Um\nB - Dois');
    assert.strictEqual(linesB4.tracks.length, 2);
    assert.strictEqual(F.parseManualTracks('{quebrado')
      .format, 'json-invalid');

    /* Casamento: exato entra, parecido demais nao. */
    const candB4 = [
      { id: 'v1', title: 'Um (Official Video)',
        artist: 'A', duration: 202 },
      { id: 'v2', title: 'Outra Coisa', artist: 'Z',
        duration: 100 },
    ];
    assert.strictEqual(F.matchImportTrack(
      { title: 'Um', artist: 'A', durationSec: 201 },
      candB4).song.id, 'v1');
    assert.strictEqual(F.matchImportTrack(
      { title: 'Nao Existe', artist: 'Q' }, candB4), null,
      'sem casamento seguro vira pendente');

    /* Playlist importada: resumo, infantil sem titulo
       bloqueado, reimportar atualiza sem duplicar. */
    const builtB4 = F.buildImportedPlaylist({
      name: 'Teste', profile: kidsProf, nowMs: nowB4,
      source: { provider: 'spotify', kind: 'playlist',
        id: spId },
      entries: [
        { track: { title: 'Cantiga', artist: 'Turma',
            genres: ['Infantil'], explicit: false },
          song: Object.assign({}, safeSong,
            { image: 'https://i.ytimg.com/vi/s1/hq.jpg' }) },
        { track: { title: 'Hit Adulto', artist: 'X',
            explicit: true },
          song: adultSong },
        { track: { title: 'Cantiga Perdida',
            artist: 'Turma', genres: ['Infantil'] },
          song: null },
      ] });
    assert.deepStrictEqual(builtB4.summary,
      { total: 3, imported: 1, pending: 1, blocked: 1,
        duplicates: 0 });
    assert.ok(!JSON.stringify(builtB4.playlist)
      .includes('Hit Adulto'),
      'bloqueada nao guarda nem o titulo no infantil');
    const mergedB4 = F.mergeImportedPlaylist(
      [builtB4.playlist],
      Object.assign({}, builtB4.playlist,
        { id: 'imp-nova', updatedAt: nowB4 + 1000 }));
    assert.strictEqual(mergedB4.length, 1,
      'mesmo link atualiza, nao duplica');
    assert.strictEqual(mergedB4[0].id, builtB4.playlist.id);
    const cleanImpKids = F.cleanImportedPlaylists(
      [{ id: 'x', name: 'X', songs: [adultSong, safeSong],
         pending: [{ title: 'Hit', artist: 'X',
           explicit: true }] }], kidsProf);
    assert.strictEqual(cleanImpKids[0].songs.length, 1);
    assert.strictEqual(cleanImpKids[0].pending.length, 0,
      'leitura no infantil filtra de novo');

    /* Ligacao na tela/processo (sem DOM/Electron). */
    const fsB4 = require('fs');
    const readB4 = f => fsB4.readFileSync(
      __dirname + '/' + f, 'utf8');
    const appB4 = readB4('app.js');
    const mainB4 = readB4('main.js');
    const preB4 = readB4('preload.js');
    const cssB4 = readB4('style.css');
    ['pc_theme_', 'applyThemePc', 'saveThemePc',
      'data-theme-kind', 'loadTvEpg', 'epgForChannelPc',
      'tv-mode-grade', 'cnCommandAllowed',
      'remoteCommandDecision', 'remoteStatusHtml',
      'pc_imported_playlists_', 'importPlaylistModal',
      'runPlaylistImport', 'parsePlaylistLink',
      'kidsMusicAllowed'].forEach(needle =>
        assert.ok(appB4.includes(needle),
          'app liga ' + needle));
    ['playlist-import-fetch', 'epg-guide-fetch',
      'fetchPublicText', 'playlistFetchPlan'].forEach(
        needle => assert.ok(mainB4.includes(needle),
          'main liga ' + needle));
    ['playlistImportFetch', 'epgGuideFetch'].forEach(
      needle => assert.ok(preB4.includes(needle),
        'preload liga ' + needle));
    assert.ok(cssB4.includes('html[data-density="compact"]'));
    assert.ok(cssB4.includes('html[data-textsize="large"]'));
    assert.ok(!cssB4.includes('backdrop-filter'),
      'sem blur pesado novo');
    const emojiReB4 = /[\u{1F000}-\u{1FAFF}]/u;
    [appB4, mainB4, preB4, cssB4,
      readB4('features.js')].forEach(text =>
        assert.ok(!emojiReB4.test(text), 'sem emoji novo'));


    /* ---------- Importar do YouTube + Trakt opcional --
       Parse (URL/ID puro), previa dedupe videoId,
       nova/mesclar, erro PT-BR por motivo, infantil sem
       titulo bloqueado, toggle padrao desligado, fallback
       de cache e token fora de cache/log/music_now. */
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'PLabcDEF1234567890').id, 'PLabcDEF1234567890',
      'ID puro de playlist entra');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'VLPLabcDEF1234567890').id, 'PLabcDEF1234567890',
      'browseId VL do YTM entra sem o prefixo');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'https://music.youtube.com/playlist?list='
      + 'OLAK5uy_abcDEF123456').provider, 'youtube');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'https://youtu.be/abcdefghijk?list=PLabcDEF123456')
      .ok, true, 'youtu.be com list entra');
    assert.strictEqual(F.parseYoutubePlaylistInput('WL')
      .reason, 'youtube-private');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'https://www.youtube.com/playlist?list=LL').reason,
      'youtube-private');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'abcdefghijk').ok, false,
      'videoId solto nao vira playlist');
    assert.strictEqual(F.parseYoutubePlaylistInput(
      'https://open.spotify.com/playlist/' + spId).ok,
      false, 'fluxo YouTube nao aceita Spotify');
    ['youtube-private', 'not-found', 'empty-playlist',
      'network', 'kids-blocked'].forEach(reason =>
        assert.ok(F.youtubeImportFailure(reason).length > 20,
          'erro PT-BR: ' + reason));
    assert.notStrictEqual(
      F.youtubeImportFailure('youtube-private'),
      F.youtubeImportFailure('not-found'),
      'privada e removida sao avisos distintos');
    const ytEntries = [
      { track: { title: 'Cantiga', artist: 'Turma',
          videoId: 'abcdefghijk', genres: ['Infantil'],
          explicit: false } },
      { track: { title: 'Cantiga (repetida)',
          artist: 'Turma', videoId: 'abcdefghijk',
          genres: ['Infantil'], explicit: false } },
      { track: { title: 'Hit Adulto', artist: 'X',
          videoId: 'bcdefghijkl', explicit: true } },
      { track: { title: 'Outra Cantiga', artist: 'Turma',
          genres: ['Infantil'], explicit: false } },
    ];
    const ytSource = { provider: 'youtube',
      kind: 'playlist', id: 'PLabcDEF1234567890' };
    const prevNew = F.importPreviewPlan({
      entries: ytEntries, existing: [], source: ytSource,
      profile: kidsProf });
    assert.strictEqual(prevNew.mode, 'new');
    assert.strictEqual(prevNew.duplicates, 1,
      'dedupe por videoId na previa');
    assert.strictEqual(prevNew.blocked, 1);
    assert.strictEqual(prevNew.ready, 1);
    assert.strictEqual(prevNew.pending, 1);
    assert.strictEqual(prevNew.canImport, true);
    assert.ok(!JSON.stringify(prevNew.sample)
      .includes('Hit Adulto'),
      'previa infantil nao mostra titulo bloqueado');
    const prevEmpty = F.importPreviewPlan({
      entries: [ytEntries[2]], existing: [],
      source: ytSource, profile: kidsProf });
    assert.strictEqual(prevEmpty.canImport, false,
      'tudo bloqueado nunca cria vazia');
    assert.strictEqual(prevEmpty.reason, 'kids-blocked');
    const existingYt = [{ id: 'imp-velha',
      name: 'Nome Velho', source: ytSource,
      songs: [{ id: 'abcdefghijk', title: 'Cantiga',
        artist: 'Turma', genres: ['Infantil'],
        explicit: false },
        { id: 'zzzzzzzzzzz', title: 'Antiga',
          artist: 'Turma', genres: ['Infantil'],
          explicit: false }],
      pending: [] }];
    const prevMerge = F.importPreviewPlan({
      entries: ytEntries, existing: existingYt,
      source: ytSource, profile: kidsProf });
    assert.strictEqual(prevMerge.mode, 'merge');
    assert.strictEqual(prevMerge.alreadyCount, 1);
    assert.strictEqual(prevMerge.newCount, 1);
    assert.strictEqual(prevMerge.keptCount, 2);
    const mergedYt = F.mergeImportedPlaylist(existingYt, {
      id: 'imp-nova', name: 'Nome Editado', source: ytSource,
      createdAt: nowB4, updatedAt: nowB4 + 1,
      songs: [{ id: 'abcdefghijk', title: 'Cantiga',
        artist: 'Turma', genres: ['Infantil'],
        explicit: false }],
      pending: [{ title: 'Outra Cantiga', artist: 'Turma',
        genres: ['Infantil'], explicit: false }] });
    assert.strictEqual(mergedYt.length, 1);
    assert.strictEqual(mergedYt[0].name, 'Nome Editado',
      'nome editavel da previa manda na mesclagem');
    assert.deepStrictEqual(mergedYt[0].songs
      .map(s => s.id).sort(),
      ['abcdefghijk', 'zzzzzzzzzzz'],
      'mesclar mantem a antiga e nao duplica videoId');
    assert.strictEqual(mergedYt[0].pending.length, 1);
    const neverEmpty = F.mergeImportedPlaylist(existingYt, {
      id: 'imp-vazia', name: 'Vazia', source: ytSource,
      songs: [], pending: [] });
    assert.strictEqual(neverEmpty[0].songs.length, 2,
      'reimportacao vazia nao apaga a existente');
    assert.strictEqual(F.mergeImportedPlaylist([], {
      id: 'imp-vazia', name: 'Vazia', source: ytSource,
      songs: [], pending: [] }).length, 0,
      'nunca cria playlist vazia');

    /* Trakt: padrao desligado, isolamento por perfil. */
    assert.strictEqual(F.cleanTraktConfig(null, 'pa')
      .enabled, false, 'toggle padrao desligado');
    assert.strictEqual(F.traktReady(null, adultProf),
      false);
    const traktCfg = { enabled: true,
      clientId: 'clientid123456',
      accessToken: 'token-pessoal-123456',
      profileId: 'pa', username: 'alguem' };
    assert.strictEqual(F.traktReady(traktCfg, adultProf),
      true);
    assert.strictEqual(F.traktReady(traktCfg, kidsProf),
      false, 'config do adulto nao liga no infantil');
    assert.strictEqual(F.traktReady(
      Object.assign({}, traktCfg, { enabled: false }),
      adultProf), false, 'desligado nao conecta');
    assert.strictEqual(F.maskSecret('token-pessoal-123456'),
      '••••3456', 'mascara so mostra o fim');
    assert.ok(!F.maskSecret('token-pessoal-123456')
      .includes('pessoal'));
    ['me', 'watchlistMovies', 'watchlistShows',
      'historyMovies', 'historyShows', 'playbackMovies',
      'playbackShows', 'lists', 'scrobblePause',
      'scrobbleStop', 'historyAdd'].forEach(action => {
        const plan = F.traktRequestPlan(action);
        assert.ok(plan.url.startsWith(
          'https://api.trakt.tv/'),
          'host fixo https: ' + action);
      });
    assert.strictEqual(F.traktRequestPlan('apagarTudo'),
      null, 'acao fora da lista fechada nao sai');
    assert.strictEqual(F.traktRequestPlan('listItems',
      { listId: '../users/me' }), null,
      'id de lista nao escapa do caminho');
    assert.ok(F.traktRequestPlan('listItems',
      { listId: 'minha-lista' }).url.includes(
        '/users/me/lists/minha-lista/items'));
    const traktMovie = F.traktItem({
      listed_at: '2026-12-20T00:00:00Z',
      movie: { title: 'Filme Teste', year: 2024,
        overview: 'Sinopse', genres: ['drama'],
        certification: 'PG', runtime: 100,
        ids: { imdb: 'tt1234567', tmdb: 42 } } });
    assert.strictEqual(traktMovie.id, 'tt1234567');
    assert.ok(traktMovie.poster.includes('tt1234567'));
    const traktEp = F.traktItem({
      progress: 55, paused_at: '2026-12-21T00:00:00Z',
      show: { title: 'Serie Teste', year: 2023,
        genres: ['animation'], certification: 'TV-Y',
        runtime: 25, ids: { imdb: 'tt7654321' } },
      episode: { season: 2, number: 3 } });
    assert.strictEqual(traktEp.season, 2);
    assert.strictEqual(traktEp.progressPct, 55);
    assert.strictEqual(F.traktDedupe(
      [traktMovie, traktMovie]).length, 1,
      'dedupe Trakt por obra');
    const traktCache = F.traktCacheClean({
      at: nowB4,
      watchlist: [Object.assign({}, traktMovie, {
        accessToken: 'SEGREDO-NAO-PODE-FICAR',
        cookie: 'sessao', stream: 'https://x/y' })],
      continue: [traktEp],
      history: [],
      lists: [{ id: 'minha-lista', name: 'Minha',
        items: [traktMovie] }],
    }, adultProf);
    assert.ok(!JSON.stringify(traktCache)
      .includes('SEGREDO-NAO-PODE-FICAR'),
      'cache Trakt sem token');
    assert.ok(!JSON.stringify(traktCache)
      .includes('sessao'), 'cache Trakt sem cookie');
    const traktKidsCache = F.traktCacheClean({
      watchlist: [Object.assign({}, traktMovie,
          { ageRating: '18' }),
        Object.assign({}, traktEp, { type: 'series' })],
    }, kidsProf);
    assert.strictEqual(traktKidsCache.watchlist.length, 1,
      'infantil filtra Trakt por classificacao/genero');
    assert.strictEqual(traktKidsCache.watchlist[0].id,
      'tt7654321');
    assert.deepStrictEqual(F.traktScrobblePayload(
      { type: 'series', imdbId: 'tt7654321' }, 2, 3, 55.5),
      { show: { ids: { imdb: 'tt7654321' } },
        episode: { season: 2, number: 3 },
        progress: 55.5 });
    assert.strictEqual(F.traktScrobblePayload(
      { type: 'movie', title: 'Sem id' }, 0, 0, 50), null,
      'sem id da obra nao sobe progresso');
    assert.ok(F.traktErrorMessage(401).includes('token'));
    assert.ok(F.traktFallbackNotice(true)
      .includes('biblioteca local continua normal'));
    assert.ok(F.traktFallbackNotice(false)
      .includes('biblioteca local continua normal'));
    /* Ligacao na tela: botoes, chaves pc_* por perfil e
       token fora do music_now/log. */
    ['Importar do YouTube', 'importYoutubeModal',
      'parseYoutubePlaylistInput', 'importPreviewPlan',
      'pc_trakt_', 'pc_trakt_cache_', 'trakt-toggle',
      'traktSettingsHtml', 'traktLibrarySection',
      'traktProgressHook', 'maskSecret'].forEach(needle =>
        assert.ok(appB4.includes(needle),
          'app liga ' + needle));
    assert.ok(!readB4('connect.js').toLowerCase()
      .includes('trakt'),
      'Trakt fora do music_now/Connect');
    assert.ok(!/console\.(log|warn|error)/.test(
      appB4.slice(appB4.indexOf('Trakt (opcional'),
        appB4.indexOf('Classe de rede pra saude'))),
      'bloco Trakt sem log');
    assert.ok(cssB4.includes('#1B1926')
      && cssB4.includes('#8B5CF6')
      && cssB4.includes('.yt-progress'),
      'visual import/Trakt na paleta Ajustes');

    /* Seguranca etapa 1: sessao sem cofre nunca vai pro
       disco em texto puro; legado em claro e apagado e
       recusado; com cofre, so o cifrado fica no arquivo. */
    {
      const fsS = require('fs');
      const osS = require('os');
      const pathS = require('path');
      const dirS = fsS.mkdtempSync(
        pathS.join(osS.tmpdir(), 'lilhub-session-'));
      const fileS = pathS.join(dirS, 'session.bin');
      const secretS = { uid: 'u1', email: 'a@b.c',
        refreshToken: 'refresh-secreto', idToken: 'id1' };
      const noVault = { isEncryptionAvailable: () => false };
      const storeMem = createSessionStore(
        { file: fileS, safeStorage: noVault });
      assert.strictEqual(storeMem.set(secretS), true);
      assert.strictEqual(storeMem.get().refreshToken,
        'refresh-secreto', 'sessao vive em memoria');
      assert.ok(fsS.existsSync(fileS)
        && fsS.existsSync(fileS + '.key'),
        'sem chaveiro, sessao cifrada protegida no userData');
      assert.ok(!fsS.readFileSync(fileS, 'utf8')
        .includes('refresh-secreto')
        && !fsS.readFileSync(fileS, 'utf8')
          .includes('a@b.c'),
        'arquivo protegido sem segredo em claro');
      assert.strictEqual(fsS.statSync(fileS).mode & 0o777,
        0o600);
      assert.strictEqual(
        fsS.statSync(fileS + '.key').mode & 0o777, 0o600);
      assert.strictEqual(storeMem.status().storage,
        'encrypted-file');
      assert.strictEqual(storeMem.status().persistent, true);
      assert.ok(storeMem.status().warning
        .includes('Fechar o app não desloga'));
      /* Fechar e reabrir sem chaveiro: continua logado. */
      const reopened = createSessionStore(
        { file: fileS, safeStorage: noVault });
      assert.strictEqual(reopened.get().uid, 'u1');
      assert.strictEqual(reopened.get().refreshToken,
        'refresh-secreto');
      /* Sair da conta apaga sessao e chave. */
      reopened.set(null);
      assert.ok(!fsS.existsSync(fileS)
        && !fsS.existsSync(fileS + '.key'));
      /* Legado em texto puro: apagado, recusado, avisado. */
      fsS.writeFileSync(fileS, JSON.stringify(secretS));
      const legacy = createSessionStore(
        { file: fileS, safeStorage: noVault });
      assert.strictEqual(legacy.get(), null,
        'legado em claro nunca e aceito');
      assert.ok(!fsS.existsSync(fileS),
        'legado em claro e apagado');
      assert.strictEqual(legacy.status().warningCode,
        'session-legacy-removed');
      assert.ok(!legacy.status().warning
        .includes('refresh-secreto'), 'aviso sem segredo');
      /* Com cofre: arquivo so com cifrado, leitura volta. */
      const vault = {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: t => Buffer.from(
          'cifrado:' + Buffer.from(t).toString('base64')),
        decryptString: raw => {
          const text = raw.toString('utf8');
          if (!text.startsWith('cifrado:'))
            throw new Error('nao abre');
          return Buffer.from(text.slice(8), 'base64')
            .toString('utf8');
        },
      };
      const storeVault = createSessionStore(
        { file: fileS, safeStorage: vault });
      storeVault.set(secretS);
      const onDisk = fsS.readFileSync(fileS, 'utf8');
      assert.ok(!onDisk.includes('refresh-secreto')
        && !onDisk.includes('a@b.c'),
        'disco so com sessao cifrada');
      assert.strictEqual(storeVault.status().storage,
        'encrypted');
      const vaultReopen = createSessionStore(
        { file: fileS, safeStorage: vault });
      assert.strictEqual(vaultReopen.get().uid, 'u1');
      /* Cofre fora do ar com arquivo do cofre: recusa sem
         apagar (sessao volta quando o cofre voltar). */
      const vaultDown = createSessionStore(
        { file: fileS, safeStorage: noVault });
      assert.strictEqual(vaultDown.get(), null);
      assert.ok(fsS.existsSync(fileS),
        'cifrado preservado com cofre fora do ar');
      /* Se o chaveiro voltar, a proxima gravacao migra do
         arquivo protegido pro cofre e apaga a chave local. */
      const migrated = createSessionStore(
        { file: fileS, safeStorage: noVault });
      migrated.set(secretS);
      assert.ok(fsS.existsSync(fileS + '.key'));
      const migrateVault = createSessionStore(
        { file: fileS, safeStorage: vault });
      assert.strictEqual(migrateVault.get().uid, 'u1');
      migrateVault.set(secretS);
      assert.strictEqual(migrateVault.status().storage,
        'encrypted');
      assert.ok(!fsS.existsSync(fileS + '.key'));
      /* basic_text no Linux nao e cofre de verdade. */
      const basicText = createSessionStore({ file: fileS,
        platform: 'linux',
        safeStorage: { isEncryptionAvailable: () => true,
          getSelectedStorageBackend: () => 'basic_text',
          encryptString: t => Buffer.from(t),
          decryptString: raw => raw.toString('utf8') } });
      assert.strictEqual(basicText.encryptionAvailable(),
        false);
      /* Windows nao consulta a funcao so-do-Linux. */
      const windowsVault = createSessionStore({ file: fileS,
        platform: 'win32',
        safeStorage: { isEncryptionAvailable: () => true,
          getSelectedStorageBackend: () => {
            throw new Error('so linux');
          },
          encryptString: t => Buffer.from(t),
          decryptString: raw => raw.toString('utf8') } });
      assert.strictEqual(windowsVault.encryptionAvailable(),
        true);
      fsS.rmSync(dirS, { recursive: true, force: true });
    }

    /* Seguranca etapa 2: backup cifrado interoperavel com o
       Android (envelope + AAD + bundle v2 exatos), senha
       errada/corrupcao/AAD adulterado recusam sem aplicar,
       fallback sem AAD so pro PC pre-lancamento e legado
       legivel segue no caminho antigo. */
    {
      const nodeCrypto = require('crypto');
      /* Canonico igual UpdateCore.canonicalJson, incl.
         escapes e Double.toString do Java. */
      assert.strictEqual(LilBackup.canonicalJson(
        { b: 1, a: 'x\n"ç\u0001', c: [0.0001, 12345678.5,
          1e16, -0, 1.5, true, null] }),
        '{"a":"x\\n\\"ç\\u0001","b":1,"c":[1.0E-4,'
        + '1.23456785E7,1.0E16,0,1.5,true,null]}');
      const bundleData = {
        liked: S([{ id: 'a', title: 'A' }]),
        taste_profiles_v2: S([{ id: 'p1' }, { id: 'p2' }]),
        playlists: S({ uma: [], outra: [] }),
        jam_continue: S([{ id: 'm1' }]),
        volume: { t: 'f', v: 0.0001 },
        queue_updated_at: { t: 'l', v: 1234567890123 },
      };
      const plain = await LilBackup.buildBundle(bundleData, {
        appVersion: '2.0.36', edition: 'pc',
        exportedAt: 1766000000000,
        downloadsNotIncludedMovies: 3,
        downloadsNotIncludedSongs: 4 });
      assert.deepStrictEqual(Object.keys(plain),
        ['app', 'version', 'exportedAt', 'appVersion',
          'edition', 'includesSecrets', 'counts', 'sha256',
          'data']);
      assert.strictEqual(plain.app, 'lilhub');
      assert.strictEqual(plain.version, 2);
      assert.strictEqual(plain.includesSecrets, false);
      assert.deepStrictEqual(plain.counts, {
        keys: 6, profiles: 2, liked: 1, playlists: 2,
        continue: 1, addons: 0,
        downloadsNotIncludedMovies: 3,
        downloadsNotIncludedSongs: 4 });
      assert.strictEqual(plain.sha256, nodeCrypto
        .createHash('sha256').update(
          LilBackup.canonicalJson(bundleData), 'utf8')
        .digest('hex'));
      const plainInfo = await LilBackup.parseBundle(plain);
      assert.ok(plainInfo.valid && plainInfo.checksumOk
        && !plainInfo.includesSecrets);
      const env1 = await LilBackup.encryptBackup(
        plain, 'senha-do-backup');
      assert.deepStrictEqual(Object.keys(env1),
        ['format', 'version', 'kdf', 'iterations', 'salt',
          'iv', 'cipher', 'data']);
      assert.strictEqual(env1.format,
        'lilhub-backup-encrypted');
      assert.strictEqual(env1.version, 1);
      assert.strictEqual(env1.kdf, 'PBKDF2-HMAC-SHA256');
      assert.strictEqual(env1.cipher, 'AES-256-GCM');
      assert.strictEqual(env1.iterations, 600000);
      assert.strictEqual(
        Buffer.from(env1.salt, 'base64').length, 16);
      assert.strictEqual(
        Buffer.from(env1.iv, 'base64').length, 12);
      assert.ok(!JSON.stringify(env1).includes('senha-do')
        && !JSON.stringify(env1).includes('liked'),
        'envelope nao vaza senha nem conteudo');
      const env2 = await LilBackup.encryptBackup(
        plain, 'senha-do-backup');
      assert.notStrictEqual(env1.salt, env2.salt,
        'sal novo a cada exportacao');
      assert.notStrictEqual(env1.iv, env2.iv,
        'IV novo a cada exportacao');
      const opened = JSON.parse(await LilBackup
        .decryptBackup(env1, 'senha-do-backup'));
      assert.deepStrictEqual(opened, plain);
      await assert.rejects(
        () => LilBackup.decryptBackup(env1, 'senha-errada'),
        e => e.message === LilBackup.GENERIC_ERROR);
      const corrupt = Object.assign({}, env1, {
        data: (env1.data[0] === 'A' ? 'B' : 'A')
          + env1.data.slice(1) });
      await assert.rejects(
        () => LilBackup.decryptBackup(
          corrupt, 'senha-do-backup'),
        e => e.message === LilBackup.GENERIC_ERROR);
      const weakKdf = Object.assign({}, env1,
        { iterations: 1000 });
      await assert.rejects(
        () => LilBackup.decryptBackup(
          weakKdf, 'senha-do-backup'),
        e => e.message === LilBackup.GENERIC_ERROR);
      assert.ok(LilBackup.isEncryptedBackup(env1));
      assert.ok(!LilBackup.isEncryptedBackup(plain),
        'legado legivel nao e envelope');

      /* Vetor cruzado estilo Android, montado com Node cru
         (PBKDF2 senha UTF-8 + AES-256-GCM + AAD exato do
         BackupCryptoCore): abre no PC e o bundle interno
         passa na regra do parseBackup. */
      const rawEncrypt = (inner, password, iterations,
          aadIterations) => {
        const salt = Buffer.from(
          '0123456789abcdef', 'utf8');
        const iv = Buffer.from('0123456789ab', 'utf8');
        const key = nodeCrypto.pbkdf2Sync(
          Buffer.from(password, 'utf8'), salt, iterations,
          32, 'sha256');
        const cipher = nodeCrypto.createCipheriv(
          'aes-256-gcm', key, iv);
        if (aadIterations !== null)
          cipher.setAAD(Buffer.from(
            'lilhub-backup-encrypted|1|PBKDF2-HMAC-SHA256|'
            + aadIterations + '|'
            + salt.toString('base64') + '|'
            + iv.toString('base64') + '|AES-256-GCM',
            'utf8'));
        const data = Buffer.concat([
          cipher.update(JSON.stringify(inner), 'utf8'),
          cipher.final(), cipher.getAuthTag()]);
        return { format: 'lilhub-backup-encrypted',
          version: 1, kdf: 'PBKDF2-HMAC-SHA256',
          iterations, salt: salt.toString('base64'),
          iv: iv.toString('base64'), cipher: 'AES-256-GCM',
          data: data.toString('base64') };
      };
      const androidData = {
        liked: S([{ id: 'b', title: 'B' }]),
        rd_token: S('nao-pode-entrar'),
      };
      const androidBundle = {
        app: 'lilhub', version: 2,
        exportedAt: 1766000000000, appVersion: '2.37.55',
        edition: 'tv', includesSecrets: true,
        counts: { keys: 2, profiles: 1, liked: 1,
          playlists: 0, continue: 0, addons: 1,
          downloadsNotIncludedMovies: 0,
          downloadsNotIncludedSongs: 0 },
        sha256: nodeCrypto.createHash('sha256').update(
          LilBackup.canonicalJson(androidData), 'utf8')
          .digest('hex'),
        data: androidData,
      };
      const androidEnv = rawEncrypt(androidBundle,
        'senha-çã-do-backup', 600000, 600000);
      const androidOpened = JSON.parse(await LilBackup
        .decryptBackup(androidEnv, 'senha-çã-do-backup'));
      assert.deepStrictEqual(androidOpened, androidBundle);
      const androidInfo = await LilBackup
        .parseBundle(androidOpened);
      assert.ok(androidInfo.valid && androidInfo.checksumOk
        && androidInfo.includesSecrets
        && androidInfo.edition === 'tv');
      /* Barreira intacta: segredo do bundle Android nao
         entra na importacao do PC. */
      assert.deepStrictEqual(Object.keys(sanitizeEntries(
        androidInfo.data, { dropSecrets: true })), ['liked']);
      await assert.rejects(
        () => LilBackup.decryptBackup(
          androidEnv, 'senha-errada'),
        e => e.message === LilBackup.GENERIC_ERROR);
      /* AAD adulterado (cifrado com AAD de outra iteracao):
         nao abre com AAD nem no fallback sem AAD. */
      const aadTampered = rawEncrypt(androidBundle,
        'senha-çã-do-backup', 600000, 600001);
      await assert.rejects(
        () => LilBackup.decryptBackup(
          aadTampered, 'senha-çã-do-backup'),
        e => e.message === LilBackup.GENERIC_ERROR);
      /* Metadado mexido no envelope Android (IV): recusa. */
      const ivTampered = Object.assign({}, androidEnv, {
        iv: Buffer.from('0123456789ac', 'utf8')
          .toString('base64') });
      await assert.rejects(
        () => LilBackup.decryptBackup(
          ivTampered, 'senha-çã-do-backup'),
        e => e.message === LilBackup.GENERIC_ERROR);
      /* sha256 interno errado: parseBundle recusa igual ao
         parseBackup Android. */
      const badSha = await LilBackup.parseBundle(
        Object.assign({}, androidBundle,
          { sha256: '0'.repeat(64) }));
      assert.ok(!badSha.valid
        && badSha.error === 'checksum');

      /* Export PC abre com Node cru usando o AAD Android e
         o inner e bundle v2 parseavel pela regra Android. */
      {
        const salt = Buffer.from(env1.salt, 'base64');
        const iv = Buffer.from(env1.iv, 'base64');
        const raw = Buffer.from(env1.data, 'base64');
        const key = nodeCrypto.pbkdf2Sync(
          Buffer.from('senha-do-backup', 'utf8'), salt,
          env1.iterations, 32, 'sha256');
        const decipher = nodeCrypto.createDecipheriv(
          'aes-256-gcm', key, iv);
        decipher.setAAD(Buffer.from(
          'lilhub-backup-encrypted|1|PBKDF2-HMAC-SHA256|'
          + env1.iterations + '|' + env1.salt + '|'
          + env1.iv + '|AES-256-GCM', 'utf8'));
        decipher.setAuthTag(raw.subarray(raw.length - 16));
        const inner = JSON.parse(Buffer.concat([
          decipher.update(raw.subarray(0, raw.length - 16)),
          decipher.final()]).toString('utf8'));
        assert.deepStrictEqual(inner, plain);
        const info = await LilBackup.parseBundle(inner);
        assert.ok(info.valid && info.checksumOk
          && info.includesSecrets === false
          && info.edition === 'pc');
      }

      /* Fallback documentado: envelope PC pre-lancamento sem
         AAD, com inner antigo {app, version:2, data}, ainda
         abre (tag valida sem AAD) e parseia sem checksum. */
      const legacyInner = { app: 'lilhub', version: 2,
        data: { liked: S([{ id: 'c', title: 'C' }]) } };
      const legacyEnv = rawEncrypt(legacyInner,
        'senha-do-backup', 100000, null);
      const legacyOpened = JSON.parse(await LilBackup
        .decryptBackup(legacyEnv, 'senha-do-backup'));
      assert.deepStrictEqual(legacyOpened, legacyInner);
      const legacyInfo = await LilBackup
        .parseBundle(legacyOpened);
      assert.ok(legacyInfo.valid
        && !legacyInfo.checksumPresent);
      await assert.rejects(
        () => LilBackup.decryptBackup(
          legacyEnv, 'senha-errada'),
        e => e.message === LilBackup.GENERIC_ERROR);
      /* Ligacao na tela: modais de senha, barreira igual. */
      const fsBk = require('fs');
      const appBk = fsBk.readFileSync(
        __dirname + '/app.js', 'utf8');
      ['backupExportModal', 'backupImportModal',
        'lilhub-backup-cifrado.json', 'isEncryptedBackup',
        'buildBundle', 'parseBundle',
        'dropSecrets: true', 'sessionWarningHtml',
        'maybeSessionWarningToast'].forEach(needle =>
          assert.ok(appBk.includes(needle),
            'app liga ' + needle));
      const mainBk = fsBk.readFileSync(
        __dirname + '/main.js', 'utf8');
      assert.ok(mainBk.includes('createSessionStore'));
      assert.ok(!mainBk.includes('Buffer.from(text)'),
        'sem reserva em texto puro no main');
    }

    /* Seguranca etapa 3A E2E: leitura v1/v2/v3, DEK no
       cofre ou so memoria, embrulho senha/recuperacao,
       aprovacao uso unico com expiracao, escrita v3
       desligada sem gravar legivel por cima, interop de
       formato simulando o Android (Node cru, AAD exato). */
    {
      const fsE = require('fs');
      const osE = require('os');
      const pathE = require('path');
      const ncE = require('crypto');
      const E2E = require('./e2e');
      assert.strictEqual(E2E.WRITE_V3, false,
        'escrita v3 desligada nesta etapa');
      const fakeVault = {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptString: text => Buffer.concat([
          Buffer.from('vault:'), Buffer.from(
            Buffer.from(text, 'utf8').map(b => b ^ 0x5a))]),
        decryptString: raw => Buffer.from(
          raw.subarray(6).map(b => b ^ 0x5a)).toString('utf8'),
      };
      const noVaultE = { isEncryptionAvailable: () => false,
        getSelectedStorageBackend: () => 'basic_text' };
      const dirE = fsE.mkdtempSync(
        pathE.join(osE.tmpdir(), 'lilhub-e2e-'));
      let clockE = 1700000000000;
      const keysE = E2E.createKeyStore({ dir: dirE,
        safeStorage: fakeVault, platform: 'linux',
        now: () => clockE });
      keysE.setActiveUid('uidE');
      const createdE = keysE.create('uidE', 'senha-da-chave');
      assert.ok(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}-[0-9A-HJKMNP-TV-Z]{2}$/
        .test(createdE.recoveryCode),
        'codigo de recuperacao 128 bits legivel: '
        + createdE.recoveryCode);
      assert.ok(createdE.status.hasKey
        && createdE.status.persistent
        && createdE.status.passwordWrap
        && createdE.status.recoveryWrap
        && createdE.status.writeV3 === false);
      assert.throws(() => keysE.create('uidE', 'outra-senha'),
        /já tem uma chave/);
      const dekE = keysE.dekFor('uidE');
      assert.strictEqual(dekE.length, 32, 'DEK 256 bits');
      /* DEK aberta nao aparece em nenhum arquivo do diretorio
         (nem base64, nem hex, nem crua). */
      fsE.readdirSync(dirE).forEach(name => {
        const raw = fsE.readFileSync(pathE.join(dirE, name));
        assert.ok(!raw.includes(dekE), 'DEK crua fora do disco');
        assert.ok(!raw.toString('utf8')
          .includes(dekE.toString('base64')),
          'DEK base64 fora do disco');
        assert.ok(!raw.toString('utf8')
          .includes(dekE.toString('hex')),
          'DEK hex fora do disco');
      });
      /* Reabrir com cofre: DEK volta do arquivo cifrado. */
      const reopenedE = E2E.createKeyStore({ dir: dirE,
        safeStorage: fakeVault, platform: 'linux',
        now: () => clockE });
      assert.ok(reopenedE.status('uidE').hasKey);
      assert.ok(reopenedE.dekFor('uidE').equals(dekE));
      /* Bloquear: sai do cofre; senha errada nao abre;
         senha certa e codigo (com separadores/minusculas)
         abrem a mesma DEK. */
      keysE.lock('uidE');
      assert.ok(!keysE.status('uidE').hasKey);
      assert.ok(keysE.status('uidE').hasRecord);
      assert.throws(
        () => keysE.unlockWithPassword('uidE', 'errada123'),
        e => e.code === 'e2e-decrypt-failed');
      assert.ok(!keysE.status('uidE').hasKey,
        'senha errada nao grava lixo');
      keysE.unlockWithPassword('uidE', 'senha-da-chave');
      assert.ok(keysE.dekFor('uidE').equals(dekE));
      keysE.lock('uidE');
      keysE.unlockWithRecovery('uidE',
        createdE.recoveryCode.toLowerCase());
      assert.ok(keysE.dekFor('uidE').equals(dekE));
      /* Novo codigo: antigo morre, novo abre. */
      const rotatedE = keysE.rotateRecovery('uidE');
      keysE.lock('uidE');
      assert.throws(() => keysE.unlockWithRecovery('uidE',
        createdE.recoveryCode),
        e => e.code === 'e2e-decrypt-failed');
      keysE.unlockWithRecovery('uidE', rotatedE.recoveryCode);
      /* Sem cofre: DEK so memoria, nenhum arquivo de DEK;
         embrulho (texto cifrado) permite reabrir com senha
         depois de reiniciar o processo. */
      const dirMem = fsE.mkdtempSync(
        pathE.join(osE.tmpdir(), 'lilhub-e2e-mem-'));
      const memKeys = E2E.createKeyStore({ dir: dirMem,
        safeStorage: noVaultE, platform: 'linux',
        now: () => clockE });
      memKeys.setActiveUid('uidM');
      memKeys.create('uidM', 'senha-memoria');
      const memStatus = memKeys.status('uidM');
      assert.ok(memStatus.hasKey && !memStatus.persistent
        && memStatus.warning.includes('só enquanto o app'));
      assert.ok(!fsE.readdirSync(dirMem)
        .some(n => n.startsWith('e2e-dek-')),
        'sem cofre, DEK nao vai pro disco');
      const memReopen = E2E.createKeyStore({ dir: dirMem,
        safeStorage: noVaultE, platform: 'linux',
        now: () => clockE });
      assert.ok(!memReopen.status('uidM').hasKey);
      memReopen.unlockWithPassword('uidM', 'senha-memoria');
      assert.ok(memReopen.status('uidM').hasKey);

      /* Envelope sync/music_now: ida e volta, AAD amarra
         uid/generation/campo, tag adulterada recusa, chave
         errada recusa, sem chave falha limpa. */
      const plainE = JSON.stringify(
        { liked: S([{ id: 'x', title: 'Segredo' }]) });
      const envE = E2E.encryptEnvelope(dekE, 'uidE', 'sync',
        'gen1', plainE);
      assert.strictEqual(E2E.decryptEnvelope(dekE, 'uidE',
        'sync', 'gen1', envE), plainE);
      assert.ok(!JSON.stringify(envE).includes('Segredo'));
      assert.throws(() => E2E.decryptEnvelope(dekE, 'uidE',
        'sync', 'gen2', envE),
        e => e.code === 'e2e-decrypt-failed', 'AAD generation');
      assert.throws(() => E2E.decryptEnvelope(dekE, 'outro',
        'sync', 'gen1', envE),
        e => e.code === 'e2e-decrypt-failed', 'AAD uid');
      const envNow = E2E.encryptEnvelope(dekE, 'uidE',
        'music_now', 'now', '{"v":2}');
      assert.throws(() => E2E.decryptEnvelope(dekE, 'uidE',
        'music_now', 'queue', envNow),
        e => e.code === 'e2e-decrypt-failed', 'AAD campo');
      const tamperedE = Object.assign({}, envE, {
        data: Buffer.from(
          Buffer.from(envE.data, 'base64')
            .map((b, i) => i === 0 ? b ^ 1 : b))
          .toString('base64') });
      assert.throws(() => E2E.decryptEnvelope(dekE, 'uidE',
        'sync', 'gen1', tamperedE),
        e => e.code === 'e2e-decrypt-failed', 'tag GCM');
      assert.throws(() => E2E.decryptEnvelope(
        ncE.randomBytes(32), 'uidE', 'sync', 'gen1', envE),
        e => e.code === 'e2e-decrypt-failed', 'chave errada');
      assert.throws(() => E2E.decryptEnvelope(null, 'uidE',
        'sync', 'gen1', envE),
        e => e.code === 'e2e-key-missing'
          && /Segurança da nuvem/.test(e.message)
          && /Nada foi apagado/.test(e.message));

      /* Interop Android simulado: envelope e embrulho
         montados com Node cru (Cipher AES/GCM + PBKDF2 do
         Java fazem igual) abrem no e2e.js; e o envelope do
         e2e.js abre com Node cru usando o AAD do contrato. */
      {
        const saltA = Buffer.from('0123456789abcdef');
        const ivA = Buffer.from('0123456789ab');
        const wrapKeyA = ncE.pbkdf2Sync(
          Buffer.from('senha-android', 'utf8'), saltA,
          600000, 32, 'sha256');
        const keyIdA = E2E.keyIdOf(dekE);
        const cipherA = ncE.createCipheriv('aes-256-gcm',
          wrapKeyA, ivA);
        cipherA.setAAD(Buffer.from(
          'lilhub-e2e-wrap|1|password|uidE|600000|'
          + saltA.toString('base64') + '|'
          + ivA.toString('base64') + '|' + keyIdA, 'utf8'));
        const wrapA = { format: 'lilhub-e2e-wrap', version: 1,
          kind: 'password', kdf: 'PBKDF2-HMAC-SHA256',
          iterations: 600000,
          salt: saltA.toString('base64'),
          iv: ivA.toString('base64'), keyId: keyIdA,
          data: Buffer.concat([cipherA.update(dekE),
            cipherA.final(), cipherA.getAuthTag()])
            .toString('base64') };
        assert.ok(E2E.unwrapDek(wrapA, 'uidE', 'password',
          'senha-android').equals(dekE),
          'embrulho Android abre no PC');
        const ivB = Buffer.from(envE.iv, 'base64');
        const rawB = Buffer.from(envE.data, 'base64');
        const decipherB = ncE.createDecipheriv('aes-256-gcm',
          dekE, ivB);
        decipherB.setAAD(Buffer.from(
          'lilhub-e2e|3|sync|uidE|gen1|' + envE.keyId,
          'utf8'));
        decipherB.setAuthTag(rawB.subarray(rawB.length - 16));
        assert.strictEqual(Buffer.concat([
          decipherB.update(rawB.subarray(0, rawB.length - 16)),
          decipherB.final()]).toString('utf8'), plainE,
          'envelope PC abre com AAD do contrato');
      }

      /* Firebase: download v1 (dataJson), v2 (chunks) e v3
         (chunks cifrados); sem DEK v3 falha limpa; upload
         sobre v3 bloqueado sem tocar nos documentos;
         music_now v3 abre, sem DEK locked e put bloqueado. */
      {
        const docsE = {};
        let sessionE = { uid: 'uidE', email: 'a@b.c',
          idToken: 'id1', refreshToken: 'ref1',
          expiresAt: Date.now() + 3600000 };
        const fetchE = async (url, opts) => {
          const reply = (code, obj) => ({ status: code,
            text: async () => JSON.stringify(obj) });
          const path = url.split('/documents/')[1].split('?')[0];
          if ((opts.method || 'GET') === 'PATCH') {
            docsE[path] = JSON.parse(opts.body).fields;
            return reply(200, {});
          }
          if (!docsE[path]) return reply(404, {});
          return reply(200, { fields: docsE[path] });
        };
        const storeE = { get: () => sessionE,
          set: s => { sessionE = s; } };
        const fbE = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, storeE, fetchE,
          { dekFor: uid => uid === 'uidE'
              ? keysE.dekFor(uid) : null });
        const dataE = { liked: S([{ id: 'a', title: 'A' }]) };
        docsE['users/uidE/state/lilhub'] = {
          generation: { stringValue: 'g1' },
          chunks: { integerValue: '1' },
          updatedAt: { integerValue: '100' },
          version: { integerValue: '1' },
          dataJson: { stringValue: JSON.stringify(dataE) } };
        let downE = await fbE.download('uidE');
        assert.strictEqual(downE.version, 1);
        assert.deepStrictEqual(downE.data, dataE);
        const v2Text = JSON.stringify(dataE);
        docsE['users/uidE/state/lilhub'] = {
          generation: { stringValue: 'g2' },
          chunks: { integerValue: '1' },
          updatedAt: { integerValue: '200' },
          version: { integerValue: '2' } };
        docsE['users/uidE/chunks/0'] = {
          generation: { stringValue: 'g2' },
          index: { integerValue: '0' },
          data: { stringValue: v2Text } };
        downE = await fbE.download('uidE');
        assert.strictEqual(downE.version, 2);
        assert.deepStrictEqual(downE.data, dataE);
        /* v3 em 2 chunks (envelope dividido no meio) */
        const envV3 = JSON.stringify(E2E.encryptEnvelope(
          dekE, 'uidE', 'sync', 'g3', v2Text));
        const halfE = Math.ceil(envV3.length / 2);
        docsE['users/uidE/state/lilhub'] = {
          generation: { stringValue: 'g3' },
          chunks: { integerValue: '2' },
          updatedAt: { integerValue: '300' },
          version: { integerValue: '3' } };
        docsE['users/uidE/chunks/0'] = {
          generation: { stringValue: 'g3' },
          index: { integerValue: '0' },
          data: { stringValue: envV3.slice(0, halfE) } };
        docsE['users/uidE/chunks/1'] = {
          generation: { stringValue: 'g3' },
          index: { integerValue: '1' },
          data: { stringValue: envV3.slice(halfE) } };
        downE = await fbE.download('uidE');
        assert.strictEqual(downE.version, 3);
        assert.deepStrictEqual(downE.data, dataE);
        assert.ok(!envV3.includes('"liked"'),
          'chunk v3 nao leva texto legivel');
        const beforeE = JSON.stringify(docsE);
        await assert.rejects(() => fbE.upload(dataE, 'uidE', 3),
          e => e.code === 'e2e-write-disabled');
        await assert.rejects(() => fbE.upload(dataE, 'uidE'),
          e => e.code === 'e2e-write-disabled',
          'bloqueio lembra a versao vista');
        assert.strictEqual(JSON.stringify(docsE), beforeE,
          'upload bloqueado nao toca na nuvem');
        /* Sem DEK: v3 falha limpa em PT-BR. */
        const fbNoKey = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, storeE, fetchE,
          { dekFor: () => null });
        await assert.rejects(() => fbNoKey.download('uidE'),
          e => e.code === 'e2e-key-missing'
            && /ainda não tem a chave/.test(e.message));
        /* Versao futura: erro limpo, sem sobrescrever. */
        docsE['users/uidE/state/lilhub'].version =
          { integerValue: '4' };
        await assert.rejects(() => fbE.download('uidE'),
          e => e.code === 'e2e-version-newer');
        docsE['users/uidE/state/lilhub'].version =
          { integerValue: '3' };
        /* music_now v3: now+queue cifrados abrem; sem DEK
           locked; put sobre v3 bloqueado. */
        const nowE = { v: 2, updatedAt: 1, sessions: {},
          devices: {} };
        const queueE = { v: 2, byProfile: {} };
        docsE['users/uidE/state/music_now'] = {
          now: { stringValue: JSON.stringify(
            E2E.encryptEnvelope(dekE, 'uidE', 'music_now',
              'now', JSON.stringify(nowE))) },
          queue: { stringValue: JSON.stringify(
            E2E.encryptEnvelope(dekE, 'uidE', 'music_now',
              'queue', JSON.stringify(queueE))) } };
        const mnE = await fbE.musicNowGet('uidE');
        assert.deepStrictEqual(mnE.now, nowE);
        assert.deepStrictEqual(mnE.queue, queueE);
        assert.strictEqual(mnE.version, 3);
        const mnBefore = JSON.stringify(
          docsE['users/uidE/state/music_now']);
        assert.strictEqual(await fbE.musicNowPut(
          nowE, queueE, 'uidE'), false,
          'put legivel sobre music_now v3 bloqueado');
        assert.strictEqual(JSON.stringify(
          docsE['users/uidE/state/music_now']), mnBefore);
        const mnLocked = await fbNoKey.musicNowGet('uidE');
        assert.ok(mnLocked.locked
          && mnLocked.code === 'e2e-key-missing');
        assert.strictEqual(await fbNoKey.musicNowPut(
          nowE, queueE, 'uidE'), false);
        /* music_now legado v2 continua lendo/gravando. */
        docsE['users/uidE/state/music_now'] = {
          now: { stringValue: JSON.stringify(nowE) },
          queue: { stringValue: JSON.stringify(queueE) } };
        const mnLegacy = await fbE.musicNowGet('uidE');
        assert.deepStrictEqual(mnLegacy.now, nowE);
        assert.strictEqual(await fbE.musicNowPut(
          nowE, queueE, 'uidE'), true);
      }

      /* Aprovacao: pedido curto, codigo confere, resposta
         abre uma vez so; replay, cancelamento, expiracao,
         codigo errado e troca de conta recusam. */
      {
        const dirAsk = fsE.mkdtempSync(
          pathE.join(osE.tmpdir(), 'lilhub-e2e-ask-'));
        const askKeys = E2E.createKeyStore({ dir: dirAsk,
          safeStorage: fakeVault, platform: 'linux',
          now: () => clockE });
        askKeys.setActiveUid('uidE');
        const reqE = askKeys.createApprovalRequest('uidE');
        assert.ok(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/
          .test(reqE.shortCode));
        assert.ok(!reqE.payload.includes(
          dekE.toString('base64')), 'pedido sem DEK');
        assert.throws(() => keysE.approveRequest('uidE',
          reqE.payload, 'AAAA-AAAA'),
          e => e.code === 'e2e-decrypt-failed',
          'codigo curto errado recusa');
        const resE = keysE.approveRequest('uidE',
          reqE.payload, reqE.shortCode);
        assert.ok(!resE.payload.includes(
          dekE.toString('base64')), 'resposta so embrulhada');
        const askStatus = askKeys.completeApproval('uidE',
          resE.payload);
        assert.ok(askStatus.hasKey);
        assert.ok(askKeys.dekFor('uidE').equals(dekE));
        assert.throws(() => askKeys.completeApproval('uidE',
          resE.payload),
          e => e.code === 'e2e-decrypt-failed',
          'uso unico: replay recusa');
        /* Cancelar mata o pedido. */
        const reqCancel = askKeys.createApprovalRequest('uidE');
        const resCancel = keysE.approveRequest('uidE',
          reqCancel.payload, reqCancel.shortCode);
        askKeys.cancelApproval();
        assert.throws(() => askKeys.completeApproval('uidE',
          resCancel.payload),
          e => e.code === 'e2e-decrypt-failed');
        /* Expiracao (5 min) mata pedido e resposta. */
        const reqExp = askKeys.createApprovalRequest('uidE');
        const resExp = keysE.approveRequest('uidE',
          reqExp.payload, reqExp.shortCode);
        clockE += E2E.APPROVAL_TTL_MS + 1000;
        assert.throws(() => askKeys.completeApproval('uidE',
          resExp.payload),
          e => e.code === 'e2e-decrypt-failed', 'expirado');
        assert.throws(() => keysE.approveRequest('uidE',
          reqExp.payload, reqExp.shortCode),
          e => e.code === 'e2e-decrypt-failed',
          'aprovar pedido expirado recusa');
        clockE -= E2E.APPROVAL_TTL_MS + 1000;
        /* Troca de conta mata pedido e tira DEK da memoria. */
        const reqSwitch = askKeys.createApprovalRequest('uidE');
        const resSwitch = keysE.approveRequest('uidE',
          reqSwitch.payload, reqSwitch.shortCode);
        askKeys.setActiveUid('outraConta');
        assert.throws(() => askKeys.completeApproval('uidE',
          resSwitch.payload),
          e => e.code === 'e2e-decrypt-failed');
        askKeys.setActiveUid('uidE');
      }

      /* Reset: chave nova, codigo novo, dado local intacto
         (modulo nao conhece preferencias) e nuvem antiga
         nao abre com a chave nova. */
      {
        const localBefore = JSON.stringify(
          { liked: S([{ id: 'local' }]) });
        const resetE = keysE.reset('uidE', 'senha-nova');
        assert.ok(resetE.recoveryCode !== rotatedE.recoveryCode);
        const newDek = keysE.dekFor('uidE');
        assert.ok(!newDek.equals(dekE));
        assert.throws(() => E2E.decryptEnvelope(newDek,
          'uidE', 'sync', 'gen1', envE),
          e => e.code === 'e2e-decrypt-failed');
        assert.strictEqual(localBefore, JSON.stringify(
          { liked: S([{ id: 'local' }]) }),
          'reset nao apaga dado local');
        keysE.lock('uidE');
        keysE.unlockWithRecovery('uidE', resetE.recoveryCode);
        assert.ok(keysE.dekFor('uidE').equals(newDek));
      }

      /* Etapa 3B: documento security/e2e_keys (schema
         fechado, limites, payload invalido), subir/baixar
         embrulhos, caminho de escrita v3 provado com flag
         injetada no harness (padrao continua desligado),
         sem rebaixamento e falha sem tocar local/nuvem. */
      {
        assert.strictEqual(E2E.WRITE_V3, false,
          'padrao WRITE_V3=false na 3B');
        assert.strictEqual(
          E2E.RULES_PUBLISHED_CONFIRMED, false);
        const code3b = keysE.rotateRecovery('uidE')
          .recoveryCode;
        const dek3b = keysE.dekFor('uidE');
        const st3b = keysE.status('uidE');
        assert.strictEqual(st3b.stage, '3B');
        assert.strictEqual(st3b.writeV3, false);
        assert.strictEqual(st3b.rulesLocalSchema, true);
        assert.strictEqual(
          st3b.rulesPublishedConfirmed, false);
        assert.strictEqual(st3b.keysSync, 'pending',
          'embrulho novo aguardando sincronizar');
        /* Selo pra nuvem: flag desligada recusa; ligada
           (harness) ida e volta com AAD completo. */
        assert.throws(() => E2E.sealEnvelopeForCloud(
          dek3b, 'uidE', 'sync', 'gen3b', plainE, false),
          e => e.code === 'e2e-write-disabled');
        assert.throws(() => E2E.sealEnvelopeForCloud(
          dek3b, 'uidE', 'sync', 'gen3b', plainE),
          e => e.code === 'e2e-write-disabled',
          'sem flag explicita nao sela pra nuvem');
        const sealed3b = E2E.sealEnvelopeForCloud(
          dek3b, 'uidE', 'sync', 'gen3b', plainE, true);
        assert.strictEqual(Buffer.from(sealed3b.iv,
          'base64').length, 12, 'IV de 12 bytes');
        assert.strictEqual(E2E.decryptEnvelope(dek3b,
          'uidE', 'sync', 'gen3b', sealed3b), plainE);
        assert.throws(() => E2E.decryptEnvelope(dek3b,
          'uidE', 'sync', 'outraGen', sealed3b),
          e => e.code === 'e2e-decrypt-failed',
          'AAD generation na escrita v3');
        /* Schema do envelope: campo extra, IV curto, tipo
           trocado e keyId invalido recusam. */
        [Object.assign({}, sealed3b, { extra: 1 }),
         Object.assign({}, sealed3b, {
           iv: Buffer.alloc(8).toString('base64') }),
         Object.assign({}, sealed3b, { kind: 'music_now' }),
         Object.assign({}, sealed3b, { keyId: 'ZZZZ' }),
         Object.assign({}, sealed3b, { data: '!!!' }),
         Object.assign({}, sealed3b, { version: 2 }),
        ].forEach(bad => assert.throws(
          () => E2E.validateEnvelope(bad, 'sync'),
          e => e.code === 'e2e-decrypt-failed',
          'envelope invalido recusa'));
        assert.ok(E2E.isFutureEnvelope(
          Object.assign({}, sealed3b, { version: 4 })));
        /* Schema do embrulho: limites e amarras. */
        const doc3b = keysE.exportKeysDoc('uidE');
        assert.ok(doc3b
          && doc3b.format === 'lilhub-e2e-keys'
          && doc3b.version === 1
          && doc3b.keyId === E2E.keyIdOf(dek3b)
          && typeof doc3b.passwordWrap === 'string'
          && typeof doc3b.recoveryWrap === 'string'
          && doc3b.updatedAt > 0
          && !('password' in doc3b)
          && !('recovery' in doc3b),
          'schema e2e_keys canonico igual Android');
        const parsed3b = E2E.parseKeysDoc(doc3b);
        assert.ok(parsed3b.passwordWrap
          && parsed3b.recoveryWrap);
        assert.deepStrictEqual(
          E2E.keysDocFromFields(
            E2E.keysDocToFields(doc3b)), parsed3b,
          'campos tipados ida e volta');
        const wrap3b = Object.assign({},
          parsed3b.passwordWrap);
        delete wrap3b.updatedAt;
        [Object.assign({}, wrap3b, { extra: 1 }),
         Object.assign({}, wrap3b, { iterations: 10 }),
         Object.assign({}, wrap3b, {
           iterations: 99999999 }),
         Object.assign({}, wrap3b, { kind: 'recovery' }),
         Object.assign({}, wrap3b, {
           salt: Buffer.alloc(4).toString('base64') }),
         Object.assign({}, wrap3b, {
           data: Buffer.alloc(10).toString('base64') }),
        ].forEach(bad => assert.throws(
          () => E2E.validateWrap(bad, 'password',
            doc3b.keyId),
          e => e.code === 'e2e-keys-invalid',
          'embrulho invalido recusa'));
        assert.throws(() => E2E.validateWrap(wrap3b,
          'password', '0000000000000000'),
          e => e.code === 'e2e-keys-invalid',
          'keyId do embrulho amarrado ao documento');
        /* Documento invalido: extra, sem embrulho, keyId
           trocado, updatedAt fora, embrulho gigante/tipo
           errado nos campos tipados. */
        [Object.assign({}, doc3b, { extra: 'x' }),
         Object.assign({}, doc3b,
           { passwordWrap: undefined,
             recoveryWrap: undefined }),
         Object.assign({}, doc3b,
           { keyId: '0000000000000000' }),
         Object.assign({}, doc3b, { updatedAt: 0 }),
         Object.assign({}, doc3b, { version: 2 }),
         Object.assign({}, doc3b,
           { passwordWrap: 'x'.repeat(3000) }),
         Object.assign({}, doc3b,
           { passwordWrap: { format: 'x' } }),
         Object.assign({}, doc3b, { passwordWrap:
           JSON.stringify(Object.assign({},
             JSON.parse(doc3b.passwordWrap),
             { iterations: 1000 })) }),
         Object.assign({}, doc3b, { passwordWrap:
           JSON.stringify(Object.assign({},
             JSON.parse(doc3b.passwordWrap),
             { salt: Buffer.alloc(32)
                 .toString('base64') })) }),
         Object.assign({}, doc3b,
           { password: {} }),
        ].forEach(bad => assert.throws(
          () => E2E.parseKeysDoc(bad),
          e => e.code === 'e2e-keys-invalid',
          'documento e2e_keys invalido recusa'));
        assert.throws(() => E2E.keysDocFromFields(
          Object.assign({}, E2E.keysDocToFields(doc3b),
            { passwordWrap: { integerValue: '1' } })),
          e => e.code === 'e2e-keys-invalid',
          'campo tipado errado recusa');
        assert.throws(() => E2E.keysDocFromFields(
          Object.assign({}, E2E.keysDocToFields(doc3b),
            { outro: { stringValue: 'x' } })),
          e => e.code === 'e2e-keys-invalid',
          'campo extra nos tipados recusa');
        /* Baixar embrulhos num PC novo: importa validado,
           nao desbloqueia sozinho, senha e codigo abrem. */
        const dirNew = fsE.mkdtempSync(
          pathE.join(osE.tmpdir(), 'lilhub-e2e-new-'));
        const newKeys = E2E.createKeyStore({ dir: dirNew,
          safeStorage: fakeVault, platform: 'linux',
          now: () => clockE });
        newKeys.setActiveUid('uidE');
        const imported3b = newKeys.importKeysDoc('uidE',
          doc3b);
        assert.ok(imported3b.imported
          && imported3b.status.keysSync === 'synced'
          && !imported3b.status.hasKey,
          'importar nao desbloqueia');
        newKeys.unlockWithPassword('uidE', 'senha-nova');
        assert.ok(newKeys.dekFor('uidE').equals(dek3b),
          'senha abre embrulho baixado');
        newKeys.lock('uidE');
        newKeys.unlockWithRecovery('uidE', code3b);
        assert.ok(newKeys.dekFor('uidE').equals(dek3b),
          'codigo abre embrulho baixado');
        assert.strictEqual(
          newKeys.importKeysDoc('uidE', doc3b).reason,
          'same');
        /* Conflito de chave: aborta sem tocar no local. */
        const dirOther = fsE.mkdtempSync(
          pathE.join(osE.tmpdir(), 'lilhub-e2e-other-'));
        const otherKeys = E2E.createKeyStore(
          { dir: dirOther, safeStorage: fakeVault,
            platform: 'linux', now: () => clockE });
        otherKeys.setActiveUid('uidE');
        otherKeys.create('uidE', 'senha-outra-chave');
        const otherBefore = JSON.stringify(
          otherKeys.exportKeysDoc('uidE'));
        assert.throws(
          () => otherKeys.importKeysDoc('uidE', doc3b),
          e => e.code === 'e2e-keys-conflict');
        assert.strictEqual(JSON.stringify(
          otherKeys.exportKeysDoc('uidE')), otherBefore,
          'conflito nao corrompe registro local');
        /* Local mais novo fica pendente, nao e rebaixado. */
        clockE += 60000;
        keysE.setPassword('uidE', 'senha-mais-nova');
        const newerDoc = keysE.exportKeysDoc('uidE');
        assert.ok(newerDoc.updatedAt > doc3b.updatedAt);
        assert.strictEqual(
          keysE.importKeysDoc('uidE', doc3b).reason,
          'local-newer');
        keysE.markKeysSynced('uidE', newerDoc);
        assert.strictEqual(keysE.status('uidE').keysSync,
          'synced');
        clockE -= 60000;

        /* Transporte: subir com flag desligada recusa sem
           nenhum pedido; baixar 404/403/valido; subir com
           flag do harness grava schema fechado. */
        const docs3b = {};
        let patches3b = 0;
        let session3b = { uid: 'uidE', email: 'a@b.c',
          idToken: 'id1', refreshToken: 'ref1',
          expiresAt: Date.now() + 3600000 };
        const fetch3b = async (url, opts) => {
          const reply = (code, obj) => ({ status: code,
            text: async () => JSON.stringify(obj) });
          const path = url.split('/documents/')[1]
            .split('?')[0];
          if ((opts.method || 'GET') === 'PATCH') {
            patches3b++;
            docs3b[path] = JSON.parse(opts.body).fields;
            docs3b[path + '?mask'] = url.split('?')[1];
            return reply(200, {});
          }
          if (docs3b[path] === 'FORBIDDEN')
            return reply(403, {});
          if (!docs3b[path]) return reply(404, {});
          return reply(200, { fields: docs3b[path] });
        };
        const store3b = { get: () => session3b,
          set: s => { session3b = s; } };
        const fbOff = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, store3b,
          fetch3b, { dekFor: () => keysE.dekFor('uidE') });
        assert.strictEqual(fbOff.writeV3, false);
        await assert.rejects(
          () => fbOff.e2eKeysPut(newerDoc, 'uidE'),
          e => e.code === 'e2e-write-disabled');
        assert.strictEqual(patches3b, 0,
          'flag desligada: nenhum PATCH de embrulho');
        assert.deepStrictEqual(
          await fbOff.e2eKeysGet('uidE'),
          { exists: false, doc: null });
        docs3b['users/uidE/security/e2e_keys'] = 'FORBIDDEN';
        await assert.rejects(() => fbOff.e2eKeysGet('uidE'),
          e => e.code === 'e2e-rules-pending',
          'regra nao publicada: recusa limpa');
        delete docs3b['users/uidE/security/e2e_keys'];
        const fbOn = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, store3b,
          fetch3b, { dekFor: () => keysE.dekFor('uidE'),
            writeV3: true });
        assert.strictEqual(fbOn.writeV3, true,
          'flag so no harness');
        assert.strictEqual(
          await fbOn.e2eKeysPut(newerDoc, 'uidE'), true);
        assert.ok(docs3b[
          'users/uidE/security/e2e_keys?mask']
          .includes('password')
          && docs3b['users/uidE/security/e2e_keys?mask']
            .includes('recovery'),
          'mascara cobre os dois metodos (remocao apaga)');
        const gotKeys = await fbOff.e2eKeysGet('uidE');
        assert.ok(gotKeys.exists);
        assert.deepStrictEqual(
          E2E.parseKeysDoc(gotKeys.doc),
          E2E.parseKeysDoc(newerDoc),
          'embrulhos sobem e baixam iguais');
        assert.ok(!JSON.stringify(
          docs3b['users/uidE/security/e2e_keys'])
          .includes(dek3b.toString('base64')),
          'DEK aberta nunca sobe');
        /* Escrita v3 do pacote: meta version=3, chunks sem
           texto legivel, download abre de volta. */
        const data3b = { liked: S([{ id: 'z',
          title: 'SegredoV3' }]) };
        await fbOn.upload(data3b, 'uidE', 2);
        assert.strictEqual(docs3b['users/uidE/state/lilhub']
          .version.integerValue, '3');
        assert.ok(!docs3b['users/uidE/chunks/0']
          .data.stringValue.includes('SegredoV3'),
          'chunk v3 sem texto legivel');
        const down3b = await fbOn.download('uidE');
        assert.strictEqual(down3b.version, 3);
        assert.deepStrictEqual(down3b.data, data3b);
        /* Sem rebaixamento: flag desligada nao grava sobre
           a nuvem v3 recem-escrita, nem pacote nem musica. */
        const cloudBefore3b = JSON.stringify(docs3b);
        await assert.rejects(
          () => fbOff.upload(data3b, 'uidE', 3),
          e => e.code === 'e2e-write-disabled');
        assert.strictEqual(JSON.stringify(docs3b),
          cloudBefore3b, 'sem rebaixamento na nuvem');
        /* Envelope dentro de meta rebaixado pra v2 continua
           v3 na leitura. */
        docs3b['users/uidE/state/lilhub'].version =
          { integerValue: '2' };
        const downDowngraded = await fbOn.download('uidE');
        assert.strictEqual(downDowngraded.version, 3);
        assert.deepStrictEqual(downDowngraded.data, data3b);
        docs3b['users/uidE/state/lilhub'].version =
          { integerValue: '3' };
        /* Escrita v3 sem DEK aborta antes de qualquer
           PATCH; com DEK de outra chave idem. */
        const fbNoDek3b = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, store3b,
          fetch3b, { dekFor: () => null, writeV3: true });
        const patchesBefore3b = patches3b;
        await assert.rejects(
          () => fbNoDek3b.upload(data3b, 'uidE', 3),
          e => e.code === 'e2e-key-missing');
        const fbWrongDek = new Firebase(
          { apiKey: 'k', projectId: 'proj' }, store3b,
          fetch3b, { dekFor: () => ncE.randomBytes(32),
            writeV3: true });
        await fbOn.download('uidE');
        fbWrongDek._remoteVersion.uidE = 3;
        fbWrongDek._remoteKeyId.uidE =
          fbOn._remoteKeyId.uidE;
        await assert.rejects(
          () => fbWrongDek.upload(data3b, 'uidE', 3),
          e => e.code === 'e2e-keys-conflict');
        assert.strictEqual(patches3b, patchesBefore3b,
          'falha de escrita v3 nao toca na nuvem');
        /* music_now v3: sela now+queue, le de volta; flag
           desligada nao grava legivel por cima. */
        const now3b = { v: 2, updatedAt: 2, sessions: {},
          devices: {} };
        const queue3b = { v: 2, byProfile: {} };
        assert.strictEqual(await fbOn.musicNowPut(
          now3b, queue3b, 'uidE'), true);
        const mnRaw3b = JSON.stringify(
          docs3b['users/uidE/state/music_now']);
        assert.ok(mnRaw3b.includes('lilhub-e2e'));
        const mn3b = await fbOn.musicNowGet('uidE');
        assert.deepStrictEqual(mn3b.now, now3b);
        assert.deepStrictEqual(mn3b.queue, queue3b);
        assert.strictEqual(mn3b.version, 3);
        assert.strictEqual(await fbOff.musicNowPut(
          now3b, queue3b, 'uidE'), false,
          'music_now v3 sem rebaixamento');
        /* Envelope futuro no music_now: locked com aviso de
           versao, sem aplicar nada. */
        docs3b['users/uidE/state/music_now'] = {
          now: { stringValue: JSON.stringify(
            Object.assign({}, sealed3b, { version: 4,
              kind: 'music_now' })) } };
        const mnFuture = await fbOn.musicNowGet('uidE');
        assert.ok(mnFuture.locked
          && mnFuture.code === 'e2e-version-newer');
        dek3b.fill(0);
      }

      /* Ligacao UI/main/preload/sync + infantil bloqueia +
         sem emoji/segredo em log na parte nova. */
      const appE = fsE.readFileSync(__dirname + '/app.js', 'utf8');
      const mainE = fsE.readFileSync(__dirname + '/main.js', 'utf8');
      const preE = fsE.readFileSync(__dirname + '/preload.js', 'utf8');
      const syncE = fsE.readFileSync(__dirname + '/sync.js', 'utf8');
      const e2eSrc = fsE.readFileSync(__dirname + '/e2e.js', 'utf8');
      ['Segurança da nuvem', 'e2eGuard', 'askKidsPin',
        'Perfil infantil ativo e sem PIN',
        'Guarde seu código de recuperação',
        'Recomeçar a nuvem do zero',
        'NÃO são apagados', 'cnE2eLocked',
        'escrita cifrada ainda está desligada',
        'Regras da nuvem: o esquema local já está pronto',
        'publicação das regras novas ainda',
        'Embrulhos sincronizados',
        'Embrulhos só neste PC',
        'Escrita de teste desligada',
        'Baixar embrulhos da nuvem',
        'e2eKeysDown', 'e2eKeysUp',
        'fillE2eSection'].forEach(needle =>
        assert.ok(appE.includes(needle), 'app liga ' + needle));
      ['createKeyStore', 'e2e-status', 'e2e-create',
        'e2e-approval-complete', 'setActiveUid',
        'e2e-keys-down', 'e2e-keys-up',
        'security/e2e_keys'].forEach(
        needle => assert.ok(mainE.includes(needle),
          'main liga ' + needle));
      ['e2eStatus', 'e2eCreate', 'e2eApprovalApprove',
        'e2eKeysDown', 'e2eKeysUp']
        .forEach(needle => assert.ok(preE.includes(needle),
          'preload liga ' + needle));
      assert.ok(syncE.includes('e2e-write-disabled')
        && syncE.includes('remote.version'),
        'sync nao grava legivel sobre v3');
      assert.ok(!/console\.(log|error|warn)/.test(e2eSrc),
        'e2e.js sem log');
      const emojiReE = /[\u{1F000}-\u{1FAFF}]/u;
      assert.ok(!emojiReE.test(e2eSrc), 'sem emoji no e2e');
      const cssE = fsE.readFileSync(__dirname + '/style.css', 'utf8');
      assert.ok(cssE.includes('.set-e2e')
        && cssE.includes('#111018')
        && cssE.includes('#8b5cf6'));
      assert.ok(!cssE.includes('backdrop-filter'),
        'sem blur novo');
    }


  /* ---------- corrida de fontes + qualidade progressiva ---
     Harness sem rede: vencedor util primeiro, upgrade atras,
     timeout cancela perdedor, troca preserva posicao/estado
     e falha da troca nao para quem tocava. */
  {
    const SR = require('./stream-race');
    const cand = (label, itag, kbps) => ({
      url: 'https://fonte/' + label, label, itag,
      bitrateKbps: kbps });
    const vision251 = cand('local/VISIONOS/251', 251, 160);
    const vision140 = cand('local/VISIONOS/140', 140, 128);
    const inv251 = cand('invidious-proxy/251', 251, 160);
    const inv140 = cand('invidious-proxy/140', 140, 128);
    const ios140 = cand('local/IOS/140', 140, 128);
    assert.strictEqual(SR.sourceOf(vision251), 'VISIONOS');
    assert.strictEqual(SR.classify(inv140, false), 'good');
    assert.strictEqual(SR.classify(
      cand('local/VISIONOS/139', 139, 48), false), 'usable');
    assert.strictEqual(SR.classify(ios140, false),
      'emergency');
    /* Upgrade: proxy -> VISIONOS sim; VISIONOS -> proxy nao
       (confianca pior); mesma fonte so com ganho real e
       fora da internet fraca; emergencia -> estavel sim. */
    assert.strictEqual(SR.betterCandidate(inv140,
      [inv251, vision251], {}), vision251);
    assert.strictEqual(SR.betterCandidate(vision140,
      [inv251], {}), null);
    assert.strictEqual(SR.betterCandidate(vision140,
      [vision251], {}), vision251);
    assert.strictEqual(SR.betterCandidate(vision140,
      [vision251], { weak: true }), null);
    assert.strictEqual(SR.betterCandidate(ios140,
      [cand('local/VISIONOS/139', 139, 48)],
      { weak: true }).label, 'local/VISIONOS/139');
    assert.strictEqual(SR.betterCandidate(inv140,
      [cand('local/VISIONOS/139', 139, 48)], {}), null,
      'estavel leve nao derruba proxy bom');
    assert.strictEqual(SR.netClass({ weak: true }), 'weak');
    assert.strictEqual(SR.netClass(
      { effectiveType: '3g' }), 'slow');
    assert.strictEqual(SR.netClass({ downlink: 20 }), 'fast');

    /* Saude adaptativa com decaimento: falha recente pesa,
       depois de varias meias-vidas volta pro neutro. */
    let clock = 1000000;
    const health = SR.createHealth(
      { halfLifeMs: 60000, now: () => clock });
    health.record('VISIONOS|normal',
      { ok: true, ms: 400 });
    const goodScore = health.score('VISIONOS|normal');
    health.record('VISIONOS|normal',
      { ok: false, ms: 7000, kind: 'timeout' });
    const badScore = health.score('VISIONOS|normal');
    assert.ok(badScore > goodScore + 1,
      'falha recente piora a saude');
    clock += 60000 * 6;
    assert.ok(health.score('VISIONOS|normal')
      < badScore - 1, 'saude decai com o tempo');
    const snap = health.snapshot();
    assert.ok(snap['VISIONOS|normal'].samples === 2);
    assert.ok(!JSON.stringify(snap).includes('http'),
      'snapshot sem URL/dado pessoal');
    const metrics = SR.createMetrics();
    metrics.push({ type: 'winner', source: 'VISIONOS',
      net: 'normal', ms: 500, qualityKbps: 160,
      url: 'https://segredo', title: 'Faixa' });
    metrics.push({ type: 'failure', source: 'IOS',
      net: 'normal', ms: 7000, ok: false, kind: 'timeout' });
    const msum = metrics.summary();
    assert.strictEqual(msum.byType.winner.p50, 500);
    assert.strictEqual(msum.failures.timeout, 1);
    assert.ok(!JSON.stringify(msum).includes('segredo'));

    /* Corrida: proxy vence util apos a vantagem de largada,
       VISIONOS lento chega atras pro upgrade, emergencia
       nao fura a fila. */
    const delay = ms => new Promise(r => setTimeout(r, ms));
    const raced = SR.race([
      { key: 'VISIONOS', bestTier: 1, releaseMs: 0,
        start: async () => { await delay(90);
          return [vision251, vision140]; } },
      { key: 'INVIDIOUS', bestTier: 2, releaseMs: 25,
        start: async () => [inv140, inv251] },
      { key: 'IOS', bestTier: 3, releaseMs: 400,
        start: async () => [ios140] },
    ], { softDeadlineMs: 400, hardDeadlineMs: 2000,
      upgradeWindowMs: 1000,
      canBeat: (pending, winner) =>
        SR.tierOf(winner) > 1
        && pending.includes('VISIONOS') });
    const early = await raced.early;
    assert.strictEqual(SR.sourceOf(early.winner),
      'INVIDIOUS', 'vencedor util nao espera o lento');
    assert.ok(early.winnerMs < 90,
      'early antes do VISIONOS: ' + early.winnerMs);
    assert.strictEqual(early.pending, true);
    const full = await raced.full;
    assert.strictEqual(full.audio[0], vision251,
      'full ordena qualidade/confianca');
    assert.strictEqual(SR.betterCandidate(early.winner,
      full.audio, {}), vision251, 'upgrade disponivel');

    /* Estavel leve nao vence proxy bom esperando largada. */
    const lightRace = SR.race([
      { key: 'VISIONOS', bestTier: 1, releaseMs: 0,
        start: async () => [cand('local/VISIONOS/139',
          139, 48)] },
      { key: 'INVIDIOUS', bestTier: 2, releaseMs: 25,
        start: async () => [inv251] },
    ], { softDeadlineMs: 400, hardDeadlineMs: 1000,
      upgradeWindowMs: 500 });
    assert.strictEqual(
      (await lightRace.early).winner, inv251);
    await lightRace.full;

    /* Timeout: entrada travada e cancelada no prazo duro;
       emergencia vence no prazo suave sem nada estavel. */
    let aborted = false;
    const timed = SR.race([
      { key: 'VISIONOS', bestTier: 1, releaseMs: 0,
        start: signal => new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            const e = new Error('cancelled');
            e.kind = 'cancelled';
            reject(e);
          });
        }) },
      { key: 'IOS', bestTier: 3, releaseMs: 40,
        start: async () => [ios140] },
    ], { softDeadlineMs: 40, hardDeadlineMs: 160,
      upgradeWindowMs: 500,
      canBeat: pending => pending.includes('VISIONOS') });
    const timedEarly = await timed.early;
    assert.strictEqual(SR.sourceOf(timedEarly.winner),
      'IOS', 'emergencia apos prazo suave');
    const timedFull = await timed.full;
    assert.ok(aborted, 'perdedor travado cancelado');
    assert.ok(timedFull.totalMs < 400,
      'full respeita prazo duro: ' + timedFull.totalMs);

    /* Todas falham: early/full vazios com kinds, sem travar. */
    const failed = SR.race([
      { key: 'VISIONOS', bestTier: 1, releaseMs: 0,
        start: async () => {
          const e = new Error('http-403');
          e.kind = 'http-403';
          throw e;
        } },
      { key: 'INVIDIOUS', bestTier: 2, releaseMs: 10,
        start: async () => [] },
    ], { softDeadlineMs: 50, hardDeadlineMs: 500 });
    const failedFull = await failed.full;
    assert.strictEqual(failedFull.audio.length, 0);
    assert.ok(failedFull.failures.some(
      f => f.kind === 'http-403'));
    assert.strictEqual((await failed.early).audio.length, 0);

    /* Troca: posicao e estado preservados; perto do fim,
       crossfade e seguidor nao trocam. */
    const plan = SR.swapPlan({ pos: 42.5, duration: 200,
      paused: true, current: inv140, candidate: vision251 });
    assert.deepStrictEqual(
      { swap: plan.swap, seekTo: plan.seekTo,
        resume: plan.resume },
      { swap: true, seekTo: 42.5, resume: false });
    assert.strictEqual(SR.swapPlan({ pos: 195,
      duration: 200, paused: false, current: inv140,
      candidate: vision251 }).swap, false);
    assert.strictEqual(SR.swapPlan({ pos: 42,
      duration: 200, paused: false, crossfading: true,
      current: inv140, candidate: vision251 }).swap, false);
    assert.strictEqual(SR.swapPlan({ pos: 42,
      duration: 200, paused: false, follower: true,
      current: inv140, candidate: vision251 }).swap, false);

    /* Executor com elementos falsos: prepara no ocioso na
       posicao, vira a chave tocando; falha nao para a origem. */
    const fakeEl = (pos, paused) => ({
      currentTime: pos, duration: 200, paused,
      readyState: 0, src: '', volume: 0.9, dataset: {},
      load() {
        this.readyState = 4;
        if (this.onloadedmetadata) this.onloadedmetadata();
        if (this.oncanplay) this.oncanplay();
      },
      async play() { this.paused = false; },
      pause() { this.paused = true; },
    });
    const fromEl = fakeEl(42.5, false);
    const toEl = fakeEl(0, true);
    let finishedWith = null;
    const swapped = await SR.executeSwap({
      from: fromEl, to: toEl, url: vision251.url,
      state: { current: inv140, candidate: vision251 },
      prepare: () => {}, teardown: () => {},
      setGain: () => {},
      finish: el => { finishedWith = el; },
    });
    assert.strictEqual(swapped.swapped, true);
    assert.strictEqual(finishedWith, toEl);
    assert.ok(Math.abs(toEl.currentTime - 42.5) < 0.01,
      'posicao preservada na troca');
    assert.strictEqual(toEl.paused, false,
      'estado tocando preservado');
    const fromPaused = fakeEl(10, true);
    const toPaused = fakeEl(0, true);
    const swappedPaused = await SR.executeSwap({
      from: fromPaused, to: toPaused, url: vision251.url,
      state: { current: inv140, candidate: vision251 },
      prepare: () => {}, teardown: () => {},
      setGain: () => {}, finish: () => {},
    });
    assert.strictEqual(swappedPaused.resume, false);
    assert.strictEqual(toPaused.paused, true,
      'pausado continua pausado');
    const fromFail = fakeEl(30, false);
    const toFail = fakeEl(0, true);
    toFail.load = function () {
      if (this.onerror) this.onerror();
    };
    let tornDown = false;
    const swapFailed = await SR.executeSwap({
      from: fromFail, to: toFail, url: vision251.url,
      timeoutMs: 300,
      state: { current: inv140, candidate: vision251 },
      prepare: () => {},
      teardown: () => { tornDown = true; },
      setGain: () => {},
      finish: () => { throw new Error('nao devia virar'); },
    });
    assert.strictEqual(swapFailed.swapped, false);
    assert.ok(tornDown, 'ocioso desfeito na falha');
    assert.strictEqual(fromFail.paused, false,
      'origem segue tocando na falha da troca');
    assert.strictEqual(fromFail.currentTime, 30);

    /* Ytm integrado (fetch falso): early no proxy, full com
       VISIONOS 251, ANDROID travado cancelado, metrica e
       saude sem id da faixa; prewarm com trava. */
    const calls = [];
    const raceFetch = async (url, opts) => {
      calls.push(url);
      const reply = obj => ({ ok: true,
        json: async () => obj });
      if (String(url).includes('generate_204')
          || String(url).includes('favicon'))
        return { ok: true, body: { cancel: async () => {} } };
      const cid = opts.headers['X-YouTube-Client-Name'];
      const sd = itags => ({ streamingData: {
        adaptiveFormats: itags.map(itag => ({ itag,
          url: 'https://fonte/' + cid + '/' + itag,
          mimeType: itag === 251 ? 'audio/webm'
            : 'audio/mp4',
          averageBitrate: (itag === 251 ? 160 : 128)
            * 1000 })),
        formats: [] } });
      if (cid === '5')
        return reply({ ...sd([140]),
          responseContext: { visitorData: 'vd-teste' } });
      if (cid === '101') {
        await delay(90);
        return reply(sd([140, 251]));
      }
      return new Promise((resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
          const e = new Error('abort');
          e.name = 'AbortError';
          reject(e);
        });
      });
    };
    const ytmRace = new Ytm(raceFetch);
    const job = ytmRace.resolveRace('abcdefghijk',
      { net: 'normal', headStartMs: 25,
        softDeadlineMs: 400, hardDeadlineMs: 2000,
        upgradeWindowMs: 1000 });
    const yEarly = await job.early;
    assert.strictEqual(yEarly.meta.winnerSource,
      'INVIDIOUS');
    assert.ok(yEarly.meta.winnerMs < 90);
    const yFull = await job.full;
    assert.strictEqual(yFull.audio[0].label,
      'local/VISIONOS/251');
    assert.strictEqual(yFull.audio[0].bitrateKbps, 160);
    assert.ok(yFull.meta.health['VISIONOS|normal'],
      'saude por client/rede registrada');
    assert.ok(!JSON.stringify(yFull.meta)
      .includes('abcdefghijk'), 'meta sem id da faixa');
    assert.ok(ytmRace.metrics.summary()
      .byType.winner.n >= 1, 'latencia do vencedor medida');
    assert.strictEqual(ytmRace.recordOutcome(
      { source: 'INVIDIOUS', net: 'normal', ok: false,
        ms: 3000, kind: 'watchdog' }), true);
    assert.ok(ytmRace.health.score('INVIDIOUS|normal')
      > 1.2, 'falha real do proxy entra na saude');
    const callsBefore = calls.length;
    const warmed = await ytmRace.prewarm({ net: 'normal' });
    assert.strictEqual(warmed.warmed, true);
    assert.ok(calls.length > callsBefore,
      'prewarm aquece conexoes');
    const throttled = await ytmRace.prewarm(
      { net: 'normal' });
    assert.strictEqual(throttled.throttled, true);
    ytmRace.resetSession();
    assert.strictEqual(ytmRace.visitorData, '');
    assert.strictEqual(ytmRace.lastVideoId, '',
      'troca de conta limpa sessao do resolver');

    /* Fiacao renderer/main/preload/index + log sem faixa. */
    const fsSR = require('fs');
    const appSR = fsSR.readFileSync(
      __dirname + '/app.js', 'utf8');
    const mainSR = fsSR.readFileSync(
      __dirname + '/main.js', 'utf8');
    const preSR = fsSR.readFileSync(
      __dirname + '/preload.js', 'utf8');
    const idxSR = fsSR.readFileSync(
      __dirname + '/index.html', 'utf8');
    ['resolveSongEarly', 'prewarmMusicResolver',
      'reportStreamOutcome', 'executeSwap',
      'qualityUpgrading', '[lilhub-stream] winner=',
      'streamNetClass'].forEach(needle =>
      assert.ok(appSR.includes(needle),
        'app liga ' + needle));
    ['ytm-resolve-early', 'ytm-prewarm', 'ytm-report']
      .forEach(needle => {
        assert.ok(mainSR.includes(needle),
          'main liga ' + needle);
        assert.ok(preSR.includes(needle.replace('ytm-',
          'ytm').replace(/-([a-z])/g,
          (m, c) => c.toUpperCase()))
          || preSR.includes(needle),
          'preload liga ' + needle);
      });
    assert.ok(idxSR.includes('stream-race.js'),
      'index carrega stream-race');
    assert.ok(fsSR.readFileSync(
      __dirname + '/package.json', 'utf8')
      .includes('"stream-race.js"'),
      'build empacota stream-race');
    const streamLogs = appSR.split('\n')
      .filter(l => l.includes('[lilhub-stream]'));
    assert.ok(streamLogs.length >= 3);
    assert.ok(!streamLogs.some(l =>
      /title|song\.id|s\.id|cand\.url|better\.url/.test(l)),
      'log de stream sem titulo/id/URL');
  }

  /* Consolidação PC: fila drag/generation, handoff com
     presença fixada local, timeout de comando, pré-cache
     com teto por perfil, avatar/iniciais e comando Linux
     único sem sudo/rede. Schema music_now intacto. */
  {
    const CN2 = require('./connect');
    const qDrag = ['a', 'b', 'c', 'd', 'e', 'f']
      .map(id => ({ id }));
    const moved = CN2.applyQueueCommand(qDrag, 1,
      { type: 'queueMove', payload: { fromIndex: 5,
        toIndex: 2, songId: 'f' } });
    assert.deepStrictEqual(moved.queue.map(x => x.id),
      ['a', 'b', 'f', 'c', 'd', 'e']);
    assert.strictEqual(moved.index, 1);
    assert.ok(!CN2.generationCurrent(1,
      CN2.nextGeneration(1)));
    const nowC = 2000000;
    const pin = { device: { deviceId: 'tv1',
        deviceName: 'TV', platform: 'androidtv',
        profileId: 'perfil1', lastSeen: nowC - 60000,
        isPlaying: true },
      profileId: 'perfil1',
      until: nowC + CN2.PRESENCE_PIN_MS };
    const emptyDoc = CN2.parseDoc(
      { v: 2, updatedAt: nowC, sessions: {}, devices: {} },
      { v: 2, byProfile: {} });
    assert.deepStrictEqual(
      CN2.presenceWithPin(emptyDoc.now, 'perfil1', pin, nowC)
        .map(d => d.deviceId), ['tv1'],
      'presenca da TV nao some no handoff');
    assert.strictEqual(
      CN2.presenceWithPin(emptyDoc.now, 'perfil2', pin, nowC)
        .length, 0, 'pino nao atravessa perfil');
    const pendingH = { targetDeviceId: 'tv1',
      targetName: 'TV', profileId: 'perfil1', at: nowC,
      sessionUpdatedAt: nowC };
    assert.strictEqual(CN2.handoffDecision({
      pending: pendingH, session: null,
      nowMs: nowC + CN2.HANDOFF_TIMEOUT_MS }).state,
      'timeout');
    assert.strictEqual(CN2.handoffDecision({
      pending: pendingH,
      session: { profileId: 'perfil1',
        activeDeviceId: 'tv1', sessionUpdatedAt: nowC,
        updatedAt: nowC + 1000 },
      nowMs: nowC + 2000 }).state, 'confirmed');
    assert.deepStrictEqual(F.precachePlan({
      currentId: 'b', upcomingIds: ['f', 'c', 'd', 'e'],
      weak: false }), ['b', 'f', 'c', 'd']);
    const MB2 = 1024 * 1024;
    const evictPlan = F.precacheEvict([
      { id: 'velha', size: 200 * MB2, at: 1 },
      { id: 'b', size: 100 * MB2, at: 2 },
      { id: 'f', size: 100 * MB2, at: 3 },
      { id: 'media', size: 100 * MB2, at: 4 },
    ], ['b', 'f', 'nova'], F.PRECACHE_CAP_BYTES,
      100 * MB2);
    assert.deepStrictEqual(evictPlan.evict, ['velha']);
    assert.ok(evictPlan.fits);
    assert.strictEqual(F.profileInitials('Ana Maria'), 'AM');
    const linuxCmd = F.linuxInstallCommand();
    assert.ok(!/\bsudo\b|\bcurl\b|\bwget\b/.test(linuxCmd));
    assert.ok(linuxCmd.includes(
      '$HOME/.local/share/applications/lil-hub.desktop'));
    assert.ok(linuxCmd.includes('update-desktop-database'));
    assert.ok(F.linuxDesktopEntry('/home/teste', true)
      .includes('Exec="/home/teste/.local/opt/lil-hub/Droppi"'));
    const fsC = require('fs');
    const appC = fsC.readFileSync(__dirname + '/app.js',
      'utf8');
    const idxC = fsC.readFileSync(__dirname + '/index.html',
      'utf8');
    const mainC = fsC.readFileSync(__dirname + '/main.js',
      'utf8');
    assert.ok(!idxC.includes('account-chip'),
      'rodape sem e-mail/conta');
    assert.ok(idxC.includes('id="top-avatar"'));
    assert.ok(!appC.includes('esc(account.email)'),
      'e-mail fora da interface');
    ['Segurança da nuvem', 'Sobre e atualização',
     'Addons e fontes', 'Downloads e backup', 'Ver detalhes',
     'Copiar comando', 'ondragstart', 'refreshQueueDrawer',
     'cnCheckHandoffAndCommandTimeout', 'precachePut']
      .forEach(needle => assert.ok(appC.includes(needle),
        'app liga ' + needle));
    /* Ajustes em grupos claros: 7 abas, cada card no seu
       grupo, Avancado recolhido, sem duplicacao Trakt/versao
       e sem aba antiga. */
    const tabsC = appC.slice(appC.indexOf('const SETTINGS_TABS'),
      appC.indexOf('];', appC.indexOf('const SETTINGS_TABS')));
    ['conta', 'assistir', 'personalizacao', 'biblioteca',
     'downloads', 'sobre', 'avancado'].forEach(tab =>
      assert.ok(tabsC.includes("['" + tab + "'"),
        'aba ajustes ' + tab));
    ['Conta e perfis', 'Assistir e ouvir', 'Personalização',
     'Biblioteca e fontes', 'Downloads e backup',
     'Sobre e atualização', 'Avançado'].forEach(label =>
      assert.ok(tabsC.includes(label), 'rotulo ajustes ' + label));
    assert.ok(!tabsC.includes('neste-pc')
      && !tabsC.includes("'seguranca'")
      && !tabsC.includes("'atualizacao'")
      && !tabsC.includes("'addons'")
      && !tabsC.includes("'trakt'")
      && !tabsC.includes("'backup'"), 'sem aba antiga');
    const setCards = {};
    [...appC.matchAll(/data-set-tab="([a-z]+)"/g)]
      .forEach(m => { setCards[m[1]] =
        (setCards[m[1]] || 0) + 1; });
    assert.deepStrictEqual(setCards, { conta: 2, avancado: 2,
      sobre: 1, assistir: 3, personalizacao: 3,
      biblioteca: 2, downloads: 1 },
      'cards por grupo de ajustes');
    assert.ok(appC.includes("b.onclick = () => setView('trakt')")
      && (appC.match(/traktSettingsHtml\(\)/g) || []).length === 3
      && !appC.includes('set-open-trakt')
      && !appC.includes('id="set-ver"')
      && (appC.match(/set-collapse/g) || []).length === 2
      && appC.includes('Mostrar segurança da nuvem')
      && appC.includes('Mostrar diagnóstico')
      && appC.includes('ArrowRight')
      && appC.includes('ArrowLeft'),
      'avancado recolhido, foco e Trakt fora de Ajustes');
    ['precache-put', 'installLinuxUpdate',
     'update-desktop-database',
     '.local/share/applications'].forEach(needle =>
      assert.ok(mainC.includes(needle),
        'main liga ' + needle));
  }


  /* Cast pra TV + exclusao de conta + avatar unico */
  {
    const nowCast = 1000000;
    const devCast = (id, platform, profileId, age) => ({
      deviceId: id, deviceName: id, platform, profileId,
      lastSeen: nowCast - age, isPlaying: false });
    const targetsCast = F.castTargets([
      devCast('tv1', 'tv', 'perfil1', 1000),
      devCast('proj', 'androidtv', 'perfil1', 2000),
      devCast('cel', 'phone', 'perfil1', 100),
      devCast('tv2', 'tv', 'perfil2', 100),
      devCast('velha', 'tv', 'perfil1', 999999),
    ], { profileId: 'perfil1', myDeviceId: 'pc1',
      nowMs: nowCast, onlineMs: 35000 });
    assert.deepStrictEqual(targetsCast.map(d => d.deviceId),
      ['tv1', 'proj'], 'cast so TV/projetor online do perfil');
    assert.strictEqual(F.castDecision({ enabled: true,
      profile: { kids: true }, mediaKind: 'cine',
      contentAllowed: false, targets: targetsCast }).reason,
      'kids');
    assert.strictEqual(F.castDecision({ enabled: true,
      mediaKind: 'cine', contentAllowed: true,
      targets: [] }).reason, 'no-tv');
    assert.strictEqual(F.castDecision({ enabled: true,
      mediaKind: 'cine', contentAllowed: true,
      targets: targetsCast }).action, 'cast-video');
    assert.strictEqual(F.castDecision({ enabled: true,
      mediaKind: 'tv', contentAllowed: true,
      targets: targetsCast }).action, 'none');
    /* castVideo igual Android: allowlist sem URL/token,
       merge sem sessao/released, ack e timeout 20s. */
    const CNcast = require('./connect');
    const cmdCast = CNcast.buildCommand({
      targetDeviceId: 'tv1', originDeviceId: 'pc1',
      profileId: 'perfil1', type: 'castVideo', nowMs: nowCast,
      payload: { item: { id: 'tt1', kind2: 'series',
          title: 'Serie', origTitle: 'Show', image: 'i',
          backdrop: 'b', extra: 'Drama', extra2: '',
          ageRating: '12', imdbId: 'tt1', sub: '2024',
          url: 'https://x/?token=segredo', token: 't' },
        season: 2, episode: 3, posMs: 61000, playing: true,
        stream: 'https://x', headers: { a: 'b' } } });
    assert.ok(cmdCast, 'buildCommand castVideo');
    assert.deepStrictEqual(Object.keys(cmdCast.payload).sort(),
      ['episode', 'item', 'playing', 'posMs', 'season']);
    assert.ok(!JSON.stringify(cmdCast).includes('segredo')
      && !('url' in cmdCast.payload.item)
      && F.castPayloadClean(cmdCast.payload));
    assert.ok(!F.castPayloadClean({ item: { id: 'x',
      kind2: 'movie', url: 'u' } }));
    assert.strictEqual(F.CAST_TIMEOUT_MS, 20000);
    assert.strictEqual(F.castState('c1', 'c1', 0, 1000,
      20000), 'confirmed');
    assert.strictEqual(F.castState('c1', '', 0, 20000,
      20000), 'timeout');
    const mergedCast = CNcast.mergeWrite(
      { now: { v: 2, updatedAt: 1, sessions: {},
          devices: {} },
        queue: { v: 2, byProfile: {} } },
      { command: cmdCast }, nowCast);
    assert.strictEqual(mergedCast.commandSkipped, false);
    const shellCast = mergedCast.now.sessions.perfil1;
    assert.ok(shellCast.released
      && shellCast.command.type === 'castVideo'
      && shellCast.command.targetDeviceId === 'tv1',
      'cast cria casca released sem sessao de musica');
    const ackCast = CNcast.mergeWrite(
      { now: mergedCast.now, queue: mergedCast.queue },
      { session: Object.assign({}, shellCast,
          { command: null,
            lastCommandId: cmdCast.commandId,
            commandAckAt: nowCast + 1000,
            updatedAt: nowCast + 1000 }) }, nowCast + 1000);
    assert.strictEqual(
      ackCast.now.sessions.perfil1.lastCommandId,
      cmdCast.commandId);
    assert.strictEqual(
      ackCast.now.sessions.perfil1.command, null);
    assert.ok(!F.remoteCommandDecision(
      { type: 'castVideo', profileId: 'perfil1',
        payload: { item: { id: 'x', kind2: 'movie',
          extra: 'Terror', ageRating: '18' } } },
      { profile: { kids: true, kidsAge: 12 },
        profileId: 'perfil1' }).ok,
      'infantil bloqueia castVideo recebido');
    /* Presenca futura/dedupe, canal ao vivo sem TV, poster
       assinado/local e payload aninhado. */
    assert.deepStrictEqual(F.castTargets([
      devCast('tv1', 'tv', 'perfil1', 1000),
      devCast('tv1', 'tv', 'perfil1', 500),
      { deviceId: 'futura', deviceName: 'Futura',
        platform: 'tv', profileId: 'perfil1',
        lastSeen: nowCast + 999999, isPlaying: false },
    ], { profileId: 'perfil1', myDeviceId: 'pc1',
      nowMs: nowCast, onlineMs: 35000 })
      .map(d => d.deviceId), ['tv1']);
    assert.strictEqual(F.castDecision({ enabled: true,
      mediaKind: 'tv', contentAllowed: true,
      targets: [] }).reason, 'live-tv');
    assert.strictEqual(F.castSafeImage(
      'https://img.exemplo/p.jpg?w=500&token=abc#x'),
      'https://img.exemplo/p.jpg');
    assert.strictEqual(F.castSafeImage(
      'https://img.exemplo/p.jpg?w=500'),
      'https://img.exemplo/p.jpg?w=500');
    assert.strictEqual(F.castSafeImage(
      'data:image/jpeg;base64,AAAA'), '');
    assert.ok(!F.castPayloadClean({ item: { id: 'x',
      kind2: 'movie',
      image: 'https://img.exemplo/p.jpg?sig=abc' } }));
    assert.ok(!F.castPayloadClean({ item: { id: 'x',
      kind2: 'movie', extra: { url: 'https://x' } } }));
    /* Capas HQ: player maxres com fallback, card 544 sem
       distorcer 16:9, lista menor, Saavn 500, assinada
       limpa e maior thumbnail do metadado. */
    assert.deepStrictEqual(F.coverCandidates(
      'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg',
      1200), [
      'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg',
      'https://i.ytimg.com/vi/abcdefghijk/sddefault.jpg',
      'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg']);
    assert.strictEqual(F.coverPick(
      'https://lh3.googleusercontent.com/x=w120-h120-l90-rj',
      544),
      'https://lh3.googleusercontent.com/x=w544-h544-l90-rj');
    assert.strictEqual(F.coverPick(
      'https://lh3.googleusercontent.com/x=w544-h306-l90-rj',
      1200),
      'https://lh3.googleusercontent.com/x=w1200-h675-l90-rj');
    assert.strictEqual(F.coverPick(
      'https://c.saavncdn.com/x/150x150.jpg', 544),
      'https://c.saavncdn.com/x/500x500.jpg');
    assert.strictEqual(F.coverPick(
      'https://img.exemplo/p.jpg?token=segredo', 544),
      'https://img.exemplo/p.jpg');
    assert.strictEqual(F.coverFromThumbs([
      { url: 'https://lh3.googleusercontent.com/x=w120-h120',
        width: 120, height: 120 },
      { url: 'https://lh3.googleusercontent.com/x=w544-h544',
        width: 544, height: 544 }], 544),
      'https://lh3.googleusercontent.com/x=w544-h544');
    assert.strictEqual(F.PRECACHE_CAP_BYTES,
      512 * 1024 * 1024);
    /* Comando pendente mais novo: merge avisa skipped pra
       quem mandou nao esperar ack do que nao escreveu. */
    const cmdNovo = CNcast.buildCommand({
      targetDeviceId: 'tv1', originDeviceId: 'pc1',
      profileId: 'perfil1', type: 'castVideo',
      nowMs: nowCast + 5000,
      payload: { item: { id: 'tt2', kind2: 'movie',
          title: 'Filme' }, season: 1, episode: 1,
        posMs: 0, playing: true } });
    const mergedNovo = CNcast.mergeWrite(
      { now: { v: 2, updatedAt: 1, sessions: {},
          devices: {} },
        queue: { v: 2, byProfile: {} } },
      { command: cmdNovo }, nowCast + 5000);
    const mergedVelho = CNcast.mergeWrite(
      { now: mergedNovo.now, queue: mergedNovo.queue },
      { command: cmdCast }, nowCast + 6000);
    assert.strictEqual(mergedVelho.commandSkipped, true);
    assert.strictEqual(
      mergedVelho.now.sessions.perfil1.command.commandId,
      cmdNovo.commandId);
    const privacy = F.privacyNoticeLines().join(' ');
    assert.ok(/Neste PC/.test(privacy)
      && /Na nuvem/.test(privacy)
      && /E2E v3 ainda está desligada/.test(privacy));
    assert.ok(F.deletionConfirmationOk('EXCLUIR'));
    assert.ok(!F.deletionConfirmationOk('apagar'));
    assert.strictEqual(F.deletionReauthKind('password'),
      'password');
    assert.strictEqual(F.deletionReauthKind('google.com'),
      'google-recent');
    const fsD = require('fs');
    const idxD = fsD.readFileSync(__dirname + '/index.html',
      'utf8');
    const appD = fsD.readFileSync(__dirname + '/app.js',
      'utf8');
    const cssD = fsD.readFileSync(__dirname + '/style.css',
      'utf8');
    assert.ok(!idxD.includes('profile-chip')
      && !appD.includes('profile-chip')
      && !cssD.includes('profile-chip'),
      'sem card de perfil na barra lateral');
    assert.strictEqual(
      (idxD.match(/id="top-avatar"/g) || []).length, 1);
    ['vc-cast', 'Transmitir pra TV', 'deleteAccountModal',
     'privacyNoticeHtml', 'set-delete-account',
     'castSafeImage', 'localClearFailed',
     "removeItem('ptmeta2')"]
      .forEach(needle => assert.ok(appD.includes(needle),
        'app liga ' + needle));
    assert.ok(!appD.slice(appD.indexOf('function e2eGuard'),
      appD.indexOf('async function e2eCopy'))
      .includes('pinDone'),
      'e2eGuard sem variavel indefinida');
    const avatarGate = appD.slice(
      appD.indexOf('function accountProfileModal()'));
    assert.ok(avatarGate.slice(0, 700)
      .includes('askKidsPin'),
      'avatar pede PIN infantil antes de conta/perfis');
    /* Exclusao: senha errada e embrulhos bloqueiam sem
       apagar; delete negado vira scrub + Auth delete. */
    const jwtD = 'h.' + Buffer.from(JSON.stringify({
      auth_time: Math.floor(Date.now() / 1000) }))
      .toString('base64url') + '.s';
    const makeFbD = opts => {
      const calls = [];
      let sess = { uid: 'u1', email: 'a@b.c',
        provider: 'password', idToken: jwtD,
        refreshToken: 'r', expiresAt: Date.now() + 3600e3 };
      const fb = new Firebase(
        { apiKey: 'k', projectId: 'p' },
        { get: () => sess,
          set: v => { sess = v; return true; },
          status: () => ({}) },
        async (url, o) => {
          const method = (o && o.method) || 'GET';
          calls.push({ url: String(url), method,
            body: o && o.body ? String(o.body) : '' });
          const reply = (code, json) => ({ status: code,
            text: async () => JSON.stringify(json || {}) });
          if (String(url).includes('signInWithPassword'))
            return JSON.parse(o.body).password === 'certa'
              ? reply(200, { localId: 'u1', email: 'a@b.c',
                  idToken: jwtD, refreshToken: 'r2',
                  expiresIn: '3600' })
              : reply(400, { error: { message:
                  'INVALID_LOGIN_CREDENTIALS' } });
          if (String(url).includes('accounts:delete'))
            return reply(200, {});
          if (String(url).includes('/security/e2e_keys')
              && method === 'GET')
            return reply(opts.keysExist ? 200 : 404, {});
          if (method === 'GET')
            return reply(200, { fields: String(url)
              .includes('music_now')
              ? { now: { stringValue: '{}' } }
              : { version: { integerValue: '2' } } });
          if (method === 'DELETE')
            return reply(opts.deleteOk ? 200 : 403, {});
          return reply(200, {});
        });
      return { fb, calls, sess: () => sess };
    };
    let td = makeFbD({});
    await assert.rejects(td.fb.deleteAccount('errada'),
      /Senha não confere/);
    assert.ok(!td.calls.some(c => c.method === 'DELETE'));
    td = makeFbD({ keysExist: true });
    await assert.rejects(td.fb.deleteAccount('certa'),
      /embrulhos da chave/);
    assert.ok(!td.calls.some(c =>
      c.url.includes('/chunks/')));
    td = makeFbD({});
    assert.deepStrictEqual(
      await td.fb.deleteAccount('certa'),
      { deleted: true, cloudScrubbed: true });
    assert.strictEqual(td.sess(), null);
    assert.strictEqual(td.calls.filter(c =>
      c.method === 'PATCH'
      && c.url.includes('/chunks/')).length, 80);
  }

  /* Animacoes da capa: estilo/opcao, generation, segundo
     plano/economia/internet fraca, fallback e ligacao na
     tela (Ajustes, crossfade, sem filtro de fundo novo). */
  const CA = require('./cover-anim');
  assert.deepStrictEqual(CA.STYLES,
    ['suave', 'flutuar', 'respirando', 'pulso',
     'parallax', 'brilho', 'inclinado', 'aurora', 'loop',
     'estatico']);
  assert.strictEqual(CA.LABELS.suave, 'Suave');
  assert.strictEqual(CA.LABELS.pulso, 'Pulso no ritmo');
  assert.strictEqual(CA.LABELS.estatico, 'Desligado');
  assert.ok(CA.DESCRIPTIONS.flutuar.length > 5);
  assert.strictEqual(CA.styleOf('lixo'), 'suave');
  assert.strictEqual(CA.styleOf('Desligado'), 'estatico');
  assert.strictEqual(CA.styleOf('Estático'), 'estatico');
  assert.strictEqual(CA.nextStyle('estatico'), 'suave');
  assert.strictEqual(CA.nextStyle('suave'), 'flutuar');
  for (const st of CA.STYLES.slice(0, -1)) {
    const pp = CA.params(st, 'full', true);
    assert.ok(pp.motion && pp.motionMs > 0,
      'efeito mexe tocando: ' + st);
    assert.ok(!CA.params(st, 'reduced', true).motion,
      'reduzido sem loop: ' + st);
    assert.ok(!CA.params(st, 'full', false).motion,
      'pausado sem loop: ' + st);
  }
  assert.ok(CA.params('brilho', 'full', true).shine);
  assert.ok(CA.params('inclinado', 'full', true).tiltY > 0);
  assert.strictEqual(CA.artMode({ animatedArt:
    'https://x/y.mp4' }, 'suave', 'full'), 'local',
    'sem video canvas');
  assert.strictEqual(CA.levelOf('suave',
    { background: true }), 'off', 'segundo plano para');
  assert.strictEqual(CA.levelOf('suave',
    { memoryHigh: true }), 'off', 'memoria alta para');
  assert.strictEqual(CA.levelOf('pulso',
    { powerSave: true }), 'reduced', 'economia reduz');
  assert.strictEqual(CA.levelOf('pulso',
    { weakNet: true }), 'reduced', 'internet fraca reduz');
  assert.strictEqual(CA.levelOf('suave',
    { reducedMotion: true }), 'off');
  assert.strictEqual(CA.levelOf('estatico', {}), 'off');
  const suavePlay = CA.params('suave', 'full', true);
  assert.ok(suavePlay.kenBurns && !suavePlay.pulse
    && suavePlay.crossfadeMs === 640);
  const suavePause = CA.params('suave', 'full', false);
  assert.ok(suavePause.scale < 1 && suavePause.springMs > 0
    && suavePause.overshoot > 0 && !suavePause.kenBurns);
  const pulsoPlay = CA.params('pulso', 'full', true);
  assert.ok(pulsoPlay.pulse && !pulsoPlay.kenBurns);
  const reduzido = CA.params('suave', 'reduced', true);
  assert.ok(!reduzido.kenBurns && !reduzido.pulse
    && reduzido.crossfadeMs === 180);
  assert.strictEqual(CA.params('estatico', 'full', true)
    .crossfadeMs, 0);
  assert.ok(CA.isCurrent(3, 3, 'a', 'a'));
  assert.ok(!CA.isCurrent(2, 3, 'a', 'a'),
    'generation velha nao aplica');
  assert.ok(!CA.isCurrent(3, 3, 'a', 'b'));
  assert.strictEqual(CA.coverDecision(true, false), 'art');
  assert.strictEqual(CA.coverDecision(false, false),
    'tint-fallback');
  assert.strictEqual(CA.coverDecision(true, true),
    'tint-fallback');
  assert.strictEqual(CA.tint(null), '#111018');
  assert.ok(CA.tint([139, 92, 246]).startsWith('rgb('));
  const fsCA = require('fs');
  const appCA = fsCA.readFileSync(__dirname + '/app.js',
    'utf8');
  const cssCA = fsCA.readFileSync(__dirname + '/style.css',
    'utf8');
  const idxCA = fsCA.readFileSync(__dirname + '/index.html',
    'utf8');
  const pkgCA = fsCA.readFileSync(__dirname + '/package.json',
    'utf8');
  assert.ok(idxCA.includes('cover-anim.js')
    && pkgCA.includes('cover-anim.js'),
    'cover-anim entra no pacote PC');
  ['Efeito da capa', 'data-cover-style',
   'cover-style-preview',
   'pc_cover_style_', 'np-cover-prev', 'cover-fallback',
   'visibilitychange', 'CA.isCurrent'].forEach(needle =>
    assert.ok(appCA.includes(needle),
      'app liga capa: ' + needle));
  assert.ok(!cssCA.includes('backdrop' + '-filter'),
    'sem filtro de fundo novo');
  assert.ok(!appCA.includes('np-canvas-badge')
    && !cssCA.includes('np-canvas-badge'),
    'sem selo de canvas no PC');
  assert.ok(cssCA.includes('@keyframes cover-ken')
    && cssCA.includes('@keyframes cover-float')
    && cssCA.includes('@keyframes cover-breathe')
    && cssCA.includes('@keyframes cover-parallax')
    && cssCA.includes('@keyframes cover-shine')
    && cssCA.includes('@keyframes cover-tilt')
    && cssCA.includes('@keyframes cover-pulse')
    && cssCA.includes('#1B1926')
    && cssCA.includes('139, 92, 246'));

  /* Central de Personalizacao: presets, canvas, scroll. */
  const PZ = require('./personalization');
  assert.deepStrictEqual(PZ.PRESETS,
    ['classico', 'editorial', 'compacto', 'vinil',
     'amoled', 'split', 'mesa-som', 'editorial-largo',
     'centro-sereno', 'galeria-projetor']);
  assert.deepStrictEqual(PZ.PC_PRESETS,
    ['mesa-som', 'editorial-largo', 'centro-sereno',
     'galeria-projetor'],
    'PC: Mesa, Editorial, Centro e Galeria do Projetor');
  assert.strictEqual(
    PZ.PRESET_LABELS['galeria-projetor'],
    'Galeria do Projetor');
  assert.strictEqual(PZ.presetOf('galeria do projetor'),
    'galeria-projetor');
  assert.strictEqual(PZ.PRESET_LABELS['centro-sereno'],
    'Centro Sereno');
  assert.strictEqual(PZ.presetOf('centro sereno'),
    'centro-sereno');
  assert.strictEqual(PZ.PRESET_LABELS['mesa-som'],
    'Mesa de Som');
  assert.strictEqual(PZ.presetOf('mesa de som'), 'mesa-som');
  assert.strictEqual(PZ.presetOf('legado'), 'classico');
  assert.ok(PZ.specOf('classico').bleedArt
    && PZ.specOf('classico').floatingDock);
  assert.ok(PZ.specOf('vinil').discArt
    && PZ.specOf('amoled').pureBlack);
  assert.strictEqual(PZ.coverStyleForMode('loop', false),
    'suave', 'loop sem midia cai pro suave');
  assert.strictEqual(PZ.coverStyleForMode('loop', true),
    'loop');
  assert.ok(!PZ.loopMayPlay(
    'https://x/y.mp4?token=abc', 'full', true, true,
    false, false), 'URL assinada nao entra');
  assert.ok(PZ.loopMayPlay('https://x/y.mp4', 'full',
    true, true, false, false));
  assert.ok(!PZ.loopMayPlay('https://x/y.mp4', 'full',
    true, false, false, false), 'background para loop');
  assert.strictEqual(PZ.scrollBottomPad({ base: 28,
    overlayBarH: 72, barOverlays: true, barVisible: false }),
    28, 'sem barra, sem vao');
  assert.strictEqual(PZ.scrollBottomPad({ base: 28,
    overlayBarH: 72, barOverlays: true, barVisible: true }),
    100, 'barra fixa soma uma vez');
  assert.strictEqual(PZ.scrollBottomPad({ base: 28,
    overlayBarH: 72, barOverlays: true, barVisible: true,
    fullscreen: true }), 28);
  assert.strictEqual(PZ.maxScroll(500, 800, 28), 0);
  assert.strictEqual(PZ.clampScroll(9999, 2000, 800, 28),
    1228);
  assert.strictEqual(PZ.preview({ preset: 'vinil',
    kids: true, skin: 3 }).skin, -1, 'infantil manda');
  /* Editorial + ancora de scroll (24/12). */
  assert.strictEqual(PZ.PRESET_CHIPS.classico, 'Clássico');
  assert.strictEqual(PZ.PRESET_CHIPS.vinil, 'Disco');
  assert.strictEqual(PZ.CANVAS_CHIPS.loop, 'Loop');
  assert.deepStrictEqual(PZ.EDITORIAL_BLOCKS,
    ['Aparência', 'Capa',
     'Comportamento & Espaço']);
  assert.ok(PZ.EDITORIAL_SUPPORT.every(x =>
    x.length <= 42 && !x.includes('...')));
  assert.deepStrictEqual(PZ.PREVIEW_ICONS,
    ['shuffle', 'repeat', 'queue', 'devices']);
  assert.strictEqual(PZ.restoredScrollY(900, 2000, 800,
    28, false), 900, 'rebind preserva scrollY');
  assert.strictEqual(PZ.restoredScrollY(900, 2000, 800,
    28, true), 0, 'abertura limpa volta ao topo');
  assert.strictEqual(PZ.restoredScrollY(9999, 2000, 800,
    28, false), 1228, 'ancora presa no fim real');
  assert.ok(PZ.deferRebuild(false, true, 0, 1000),
    'interagindo adia rebuild');
  assert.ok(PZ.deferRebuild(false, false, 500, 1000),
    'interacao recente adia rebuild');
  assert.ok(!PZ.deferRebuild(false, false, 0, 5000));
  assert.ok(!PZ.restoreFocus(true, false),
    'toque: foco antigo nao puxa scroll');
  assert.ok(PZ.restoreFocus(true, true));
  assert.ok(PZ.restoreFocus(false, false), 'TV restaura');
  /* Arquiteturas distintas + seletores sob demanda. */
  const trees = PZ.PRESETS.map(pr =>
    PZ.specOf(pr).arch.tree);
  assert.strictEqual(new Set(trees).size, 10,
    '10 arvores distintas, sem reskin');
  assert.strictEqual(PZ.presetOf('deck'), 'compacto');
  assert.strictEqual(PZ.presetOf('estudio'), 'split');
  assert.strictEqual(PZ.selectorOf('preset').kind, 'grid');
  assert.strictEqual(PZ.selectorOf('skin').kind, 'swatch');
  assert.strictEqual(PZ.selectorOf('canvas').kind, 'radio');
  for (const [w, h] of [[390, 844], [1920, 1080],
      [1366, 768]]) {
    for (const pr of PZ.PRESETS) {
      const boxes = Object.entries(PZ.layoutBoxes(pr, w, h))
        .filter(([, b]) => b[2] > 0 && b[3] > 0);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i][1], b = boxes[j][1];
          const overlap = a[0] < b[0] + b[2]
            && b[0] < a[0] + a[2] && a[1] < b[1] + b[3]
            && b[1] < a[1] + a[3];
          assert.ok(!overlap, pr + ' ' + boxes[i][0]
            + ' x ' + boxes[j][0] + ' em ' + w + 'x' + h);
        }
    }
  }
  /* Geometria dos 6 players: esqueleto com pesos,
     dock na base, vao final <=15%, transicao limpa. */
  for (const [w, h] of [[840, 1814], [390, 844],
      [1280, 800], [1366, 768], [1920, 1080]])
    for (const pr of PZ.PRESETS) {
      const b = PZ.layoutBoxes(pr, w, h);
      assert.ok(PZ.bottomGapFraction(b, h) <= 0.15,
        pr + ' sem buraco morto ' + w + 'x' + h);
      assert.ok(pr === 'mesa-som'
        ? b.controls[1] + b.controls[3] >= h * 0.85
          && b.queue[1] + b.queue[3] >= h * 0.85
        : pr === 'editorial-largo' || pr === 'centro-sereno'
          || pr === 'galeria-projetor'
          ? b.controls[1] + b.controls[3] >= h * 0.85
          : b.dock[1] + b.dock[3] >= h * 0.85,
        pr + ' base ancorada');
      assert.strictEqual(PZ.specOf(pr).backdropArt,
        pr === 'classico', pr + ' backdrop so legado');
      if (pr === 'mesa-som') {
        assert.ok(b.queue[2] > 0 && b.queue[3] > 0,
          'mesa-som proximas em cards');
        assert.strictEqual(PZ.specOf(pr).arch.queue,
          'next-cards');
      } else {
        assert.deepStrictEqual(b.queue, [0, 0, 0, 0],
          pr + ' sem fila embutida');
        assert.strictEqual(PZ.specOf(pr).arch.queue,
          'on-demand', pr + ' fila so sob demanda');
      }
    }
  const legado = PZ.layoutBoxes('classico', 840, 1814);
  assert.ok(legado.art[3] > 0
    && legado.title[1] >= legado.art[1] + legado.art[3],
    'artTouch empurra o meta pra baixo da capa');
  assert.ok(legado.art[3] / 1814 >= 0.48
    && legado.art[3] / 1814 <= 0.52, 'artTouch 48-52%');
  for (const pr of PZ.PRESETS) {
    const w = PZ.skeletonWeights(pr);
    assert.ok(pr === 'mesa-som' ? w[2] > 0 : w[2] === 0,
      pr + ' peso de fila coerente');
    if (pr === 'compacto' || pr === 'split')
      assert.ok(w[0] > 0 && w[1] > 0 && w[3] > 0,
        pr + ' respiro distribuido sem fila');
    else assert.ok(w[3] > 0
      && w[3] <= w[0] + w[1], pr + ' flex baixo menor');
  }
  let sig = PZ.skeletonSig('classico', false);
  for (const pr of ['editorial', 'compacto', 'vinil',
      'amoled', 'split', 'mesa-som', 'classico'])
    sig = PZ.skeletonSig(pr, false);
  assert.strictEqual(sig, PZ.skeletonSig('classico', false),
    'transicao entre presets sem vazamento');
  assert.ok(appCA.includes('pz-stage')
    && appCA.includes('data-pz-open')
    && appCA.includes('pz-sheet-options')
    && appCA.includes('Confirmar')
    && !appCA.includes('Aleatório · Repetir · Fila')
    && !appCA.includes('pz-preview-label'),
    'stage editorial sem template');
  assert.ok(CA.params('aurora', 'full', true).shine);
  assert.ok(CA.params('loop', 'full', true).kenBurns);
  assert.ok(CA.params('suave', 'full', true, 1.5).zoomTo
    > CA.params('suave', 'full', true, 0.55).zoomTo,
    'intensidade escala movimento');
  assert.ok(appCA.includes('<h3>Personalização</h3>')
    && appCA.includes('pz-preview')
    && appCA.includes('syncScrollPad')
    && idxCA.includes('personalization.js')
    && pkgCA.includes('personalization.js'));

  /* Debug opt-in + patch remoto seguro. */
  const DR = require('./debug-remote');
  const evDR = DR.eventJson('crash', 'TypeError',
    'x https://segredo.example/?token=abc user@mail.com',
    '2.0.42', 123);
  assert.ok(!evDR.includes('segredo') && !evDR.includes('user@mail'));
  assert.ok(DR.pushQueue(Array(30).fill('e'), 'novo').length <= 20);
  const nowDR = 1000000000000;
  const patchDR = DR.parsePatch({ schema: 1, patchId: 'fix-1',
    issuedAt: nowDR - 1000, expiresAt: nowDR + 86400000,
    minApp: '2.0.0', maxApp: '2.1.0',
    flags: { sourceProbeTimeoutMs: 999999, cineEnabled: false,
      codigoArbitrario: 'evil()' } }, '2.0.42', nowDR);
  assert.ok(patchDR && !patchDR.cineEnabled
    && patchDR.sourceProbeTimeoutMs === 9000);
  assert.strictEqual(DR.parsePatch({ schema: 1, patchId: 'x',
    issuedAt: nowDR - 2000, expiresAt: nowDR - 1 },
    '2.0.42', nowDR), null);
  assert.strictEqual(DR.choosePatch(null, patchDR,
    '2.0.42', nowDR), patchDR);
  assert.strictEqual(DR.parsePatch({ schema: 1, patchId: 'x',
    issuedAt: nowDR - 1000, expiresAt: nowDR + 86400000,
    killSwitch: true }, '2.0.42', nowDR).patchId, 'embutido');
  assert.ok(pkgCA.includes('debug-remote.js'));

  /* Personalizado por qualidade + patch notes (24/12). */
  assert.strictEqual(F.qualityBucket('Filme 2160p HDR'), '4K');
  assert.strictEqual(F.qualityBucket('Filme 4K Dublado'), '4K');
  assert.strictEqual(F.qualityBucket('Movie UHD'), '4K');
  assert.strictEqual(F.qualityBucket('Filme 1080p'), '1080p');
  assert.strictEqual(F.qualityBucket('Filme FHD'), '1080p');
  assert.strictEqual(F.qualityBucket('Filme 720p'), '720p');
  assert.strictEqual(F.qualityBucket('Filme 480p'), '480p');
  assert.strictEqual(F.qualityBucket('Filme 360p'), '480p');
  assert.strictEqual(F.qualityBucket('Filme SD'), '480p');
  assert.strictEqual(F.qualityBucket('Filme Dublado'), 'other');
  assert.strictEqual(F.qualityBucket(''), 'other');
  assert.strictEqual(F.qualityBucket(
    { label: 'sem qualidade', origin: 'Fonte 720p' }),
    '720p', 'bucket le label+origin da fonte');
  assert.deepStrictEqual(F.QUALITY_BUCKETS,
    ['4K', '1080p', '720p', '480p', 'other']);
  const customSrcs = [
    { url: 'https://x.invalid/1', origin: 'A',
      label: 'Filme 1080p Dublado', dubbed: true },
    { url: 'https://x.invalid/2', origin: 'B',
      label: 'Filme 720p Dublado', dubbed: true },
    { url: 'https://x.invalid/3', origin: 'C',
      label: 'Movie 1080p Legendado', dubbed: false,
      subbed: true },
    { url: 'https://x.invalid/4', origin: 'D',
      label: 'Filme 1080p Dublado', dubbed: true },
    { url: 'https://x.invalid/5', origin: 'E',
      label: 'Pelicula Espanol Latino 1080p',
      dubbed: true },
    { url: 'https://x.invalid/6', origin: 'F',
      label: 'Movie Legendado', dubbed: false,
      subbed: true },
    { url: 'https://x.invalid/7', origin: 'G',
      label: 'Filme 2160p Dublado', dubbed: true },
  ];
  const secs = F.groupCustomSources(customSrcs);
  assert.deepStrictEqual(secs.map(x => x.lang),
    ['dubbed', 'subbed'], 'secoes separadas, dublado antes');
  assert.strictEqual(secs[0].label, 'Dublado / português');
  assert.strictEqual(secs[1].label, 'Legendado');
  assert.strictEqual(secs[0].total, 4,
    'espanhol fora do Personalizado');
  assert.strictEqual(secs[1].total, 2);
  assert.deepStrictEqual(
    secs[0].qualities.map(q => [q.quality, q.count]),
    [['4K', 1], ['1080p', 2], ['720p', 1]],
    'grupos na ordem fixa com contagem');
  assert.deepStrictEqual(
    secs[1].qualities.map(q => [q.quality, q.count]),
    [['1080p', 1], ['other', 1]]);
  assert.strictEqual(
    secs[1].qualities[1].label, 'Outras / não informada');
  /* failover so do grupo, clicada primeiro */
  assert.deepStrictEqual(
    F.customGroupSources(customSrcs, 'dubbed', '1080p', 3)
      .map(x => x.origin), ['D', 'A'],
    'clicada primeiro, sem legendado/720p/espanhol');
  assert.deepStrictEqual(
    F.customGroupSources(customSrcs, 'subbed', '1080p')
      .map(x => x.origin), ['C'],
    'legendado nao mistura com dublado da mesma qualidade');
  assert.deepStrictEqual(
    F.customGroupSources(customSrcs, 'dubbed', '480p'), []);
  assert.ok(F.customFailMessage('dubbed', '1080p')
    .includes('1080p')
    && F.customFailMessage('subbed', 'other')
      .includes('Outras'));
  /* patch notes: so instalada == notas e nao vista */
  assert.strictEqual(F.shouldShowPatchNotes(
    '2.0.44', '2.0.43', '2.0.44'), true);
  assert.strictEqual(F.shouldShowPatchNotes(
    '2.0.44', '2.0.44', '2.0.44'), false, 'nao repete');
  assert.strictEqual(F.shouldShowPatchNotes(
    '2.0.43', '', '2.0.44'), false,
    'nota de versao futura nao mostra');
  assert.strictEqual(F.shouldShowPatchNotes(
    'v2.0.44', '', '2.0.44'), true);
  assert.strictEqual(F.shouldShowPatchNotes(
    '', '', '2.0.44'), false);
  assert.strictEqual(F.shouldShowPatchNotes(
    '2.0.44', '', ''), false);
  /* aviso de atualizacao: maximo 3 itens curtos */
  assert.strictEqual(F.shortUpdateSummary(
    [{ title: 'Um' }, { title: 'Dois' },
     { title: 'Tres' }, { title: 'Quatro' }]).length, 3);
  assert.ok(F.shortUpdateSummary(
    ['x'.repeat(300)])[0].length <= 64);
  const PN = require('./patch-notes');
  assert.strictEqual(PN.PATCH_NOTES.version, '2.0.100');
  const appTrakt = require('fs').readFileSync(__dirname + '/app.js', 'utf8');
  const cssTrakt = require('fs').readFileSync(__dirname + '/style.css', 'utf8');
  assert.ok(appTrakt.includes('{ locked: true }'), 'modal Trakt travado');
  assert.ok(appTrakt.includes('modalState.locked'), 'dismiss respeita travado');
  assert.ok(appTrakt.includes('Erro passageiro/rede/servidor'), 'erro nao fecha Trakt');
  assert.ok(appTrakt.includes("window.addEventListener('focus', onFocus)"), 'foco retoma poll');
  const traktPageSrc = appTrakt.slice(appTrakt.indexOf('function traktRowsHtml'), appTrakt.indexOf('function watchlistVisible'));
  assert.ok(!traktPageSrc.includes('Filmes recomendados')
    && !traktPageSrc.includes('Séries recomendadas')
    && !traktPageSrc.includes("'alta','Em alta'")
    && traktPageSrc.includes("['conta','Conta']")
    && traktPageSrc.includes("['historico','Histórico']")
    && traktPageSrc.includes("['listas','Listas']"),
    'lateral Trakt sem duplicar recomendados da home');
  assert.ok(!appTrakt.includes("setHead('library', 'Trakt'"),
    'menu Trakt fora de Ajustes');
  /* Minha lista espelha na Watchlist: fila pendente
     guarda add/remove/history/scrobble, ultima vontade
     vence e corpo estranho nao atravessa. */
  const wlPayload = F.traktSyncPayload({
    type: 'movie', id: 'tt1234567', imdbId: 'tt1234567' });
  let wlPending = F.traktPendingMerge([],
    'watchlistAdd', wlPayload, 1);
  wlPending = F.traktPendingMerge(wlPending,
    'watchlistRemove', wlPayload, 2);
  assert.deepStrictEqual(wlPending.map(x => x.action),
    ['watchlistRemove'], 'ultima vontade da Watchlist vence');
  assert.strictEqual(F.traktPendingClean([
    { action: 'watchlistAdd', payload: wlPayload },
    { action: 'historyAdd', payload: wlPayload },
    { action: 'scrobblePause', payload: {
      movie: { ids: { imdb: 'tt1234567' } },
      progress: 42, token: 'nao-atravessa' } },
    { action: 'apagarTudo', payload: wlPayload },
  ]).length, 3, 'fila Trakt aceita so acoes conhecidas');
  assert.ok(!JSON.stringify(F.traktPendingClean([
    { action: 'scrobblePause', payload: {
      movie: { ids: { imdb: 'tt1234567' } },
      progress: 42, token: 'nao-atravessa' } }]))
    .includes('nao-atravessa'), 'fila Trakt sem segredo');
  assert.strictEqual(F.traktWatchlistItem({
    type: 'movie', id: 'tt1234567', imdbId: 'tt1234567',
    title: 'Filme', year: '2026' }, 123).id, 'tt1234567',
    'card otimista da Watchlist');
  ['traktWatchlistSync', "'watchlistAdd'",
   'Adicionando à Watchlist', 'traktApplyPendingWatchlist',
   'np-gallery-prev', 'np-gallery-next',
   'np-volume-range', 'pp-galeria'].forEach(needle =>
    assert.ok(appTrakt.includes(needle)
      || cssTrakt.includes(needle),
      'Watchlist/player L ligado: ' + needle));
  assert.ok(appTrakt.includes('lyricWordProgress')
    && appTrakt.includes('lyr-word')
    && appTrakt.includes('lyricLineHtml(l)')
    && appTrakt.includes('data-lyr-total')
    && cssTrakt.includes('--lyr-word-frac')
    && cssTrakt.includes('var(--lyr-unsung)')
    && cssTrakt.includes('#nowplaying[data-preset="classico"].np-light{--lyr-fg')
    && cssTrakt.includes('#nowplaying:not([data-preset="classico"]){--lyr-fg:#fff')
    && cssTrakt.includes('content-visibility:auto;contain-intrinsic-size:158px'),
    'letra sequencial, contraste e rolagem leve');
  const mainSrc = require('fs').readFileSync(
    __dirname + '/main.js', 'utf8');
  ['lyricPosSec', 'lyricSungEnd', 'lyricCandidateScore',
   'pc_lyric_offsets_v1', 'Adiantar a letra',
   'outputLatency'].forEach(needle =>
    assert.ok(appTrakt.includes(needle),
      'karaoke calibrado: ' + needle));
  assert.ok(mainSrc.includes('displayFrequency')
    && mainSrc.includes('setFrameRate(fps)'),
    'quadros acompanham a taxa da tela');
  assert.ok(cssTrakt.includes(
    '#nowplaying[data-preset="galeria-projetor"]')
    && cssTrakt.includes('blur(64px)'),
    'player L com blur da capa');
  assert.ok(PN.PATCH_NOTES.items.length >= 3
    && PN.PATCH_NOTES.items.every(it =>
      it.icon && it.title && it.text));
  const fsPN = require('fs');
  const appPN = fsPN.readFileSync(__dirname + '/app.js',
    'utf8');
  const cssPN = fsPN.readFileSync(__dirname + '/style.css',
    'utf8');
  const idxPN = fsPN.readFileSync(__dirname + '/index.html',
    'utf8');
  const pkgPN = fsPN.readFileSync(
    __dirname + '/package.json', 'utf8');
  assert.ok(idxPN.includes('patch-notes.js')
    && pkgPN.includes('"patch-notes.js"'),
    'patch-notes entra no pacote PC');
  assert.ok(JSON.parse(pkgPN).version === '2.0.100',
    'versao PC casa com patch notes');
  ['openCustomPicker', 'startCustomGroup',
   'customGroupSources', 'customFailMessage',
   'patch_notes_seen_version', 'maybeShowPatchNotes',
   'avatars/preset-droppi.png', 'shortUpdateSummary',
   'ytmPlaylists', 'Playlists para você',
   'loadPlaylistsForYou', 'pc_playlists_for_you_',
   'toggleSaveCollection', 'savedPlaylistsSection',
   'Playlist salva na aba Playlists']
    .forEach(needle => assert.ok(appPN.includes(needle),
      'app liga: ' + needle));
  assert.ok(appPN.indexOf('Tocadas recentemente')
      < appPN.indexOf('Playlists para você')
      && appPN.indexOf('Pra você agora')
      < appPN.indexOf('Playlists para você')
      && appPN.includes('playlistsHome')
      && appPN.includes('F.HOME_PLAYLIST_MAX'),
    'home PC: playlists depois das faixas, fileira curta');
  assert.ok(cssPN.includes('@keyframes patch-rise')
    && cssPN.includes('#8B5CF6')
    && cssPN.includes('.custom-sec'));
  assert.ok(!JSON.stringify(PN.PATCH_NOTES)
    .toLowerCase().includes('zintv'),
    'nota antiga/ZinTV fora do O que mudou');
  assert.ok(PN.PATCH_NOTES.items.length <= 4,
    'so notas da versao atual, sem vazio enorme');
  const goatPng = fsPN.readFileSync(
    __dirname + '/avatars/preset-droppi.png');
  assert.ok(goatPng.length > 1000
    && goatPng[0] === 0x89,
    'mascote Droppi PNG presente');
  assert.ok(cssPN.includes('.patch-goat-wrap')
    && cssPN.includes('background: transparent')
    && !cssPN.includes('preset-goat.jpg'),
    'goat transparente sobre fundo premium, sem quadrado');
  /* Logo vivo do Droppi: polvo forma o D, 6 estados */
  const DL = require('./droppi-logo');
  assert.deepStrictEqual(Object.keys(DL.DUR).sort(),
    ['adjust', 'grab', 'ink', 'peek', 'squish', 'wave', 'yawn'],
    'logo: estados animados do mascote');
  assert.ok(idxPN.includes('droppi-logo')
    && idxPN.includes('roppi-text')
    && idxPN.includes('droppi-logo.js')
    && !idxPN.includes('Lil&nbsp;Hub'),
    'logo Droppi na sidebar, sem Lil Hub');
  const logoJs = fsPN.readFileSync(__dirname + '/droppi-logo.js', 'utf8');
  for (const feat of ['MorphSVGPlugin', 'DrawSVGPlugin',
    'MotionPathPlugin', 'CustomBounce', 'CustomWiggle',
    'Physics2DPlugin', 'morphSVG', 'drawSVG', 'motionPath',
    'physics2D', 'elastic.out', 'setGroove', 'mousemove'])
    assert.ok(logoJs.includes(feat), 'logo GSAP: ' + feat);
  for (const script of ['gsap.min.js', 'MorphSVGPlugin.min.js',
    'DrawSVGPlugin.min.js', 'Physics2DPlugin.min.js',
    'MotionPathPlugin.min.js', 'CustomWiggle.min.js',
    'EasePack.min.js'])
    assert.ok(idxPN.includes(script), 'logo carrega ' + script);
  assert.ok(!cssPN.includes('@keyframes droppi'),
    'logo sem keyframe CSS velho');
  assert.ok(cssPN.includes('prefers-reduced-motion'),
    'logo: respeita movimento reduzido');
  assert.ok(pkgPN.includes('"droppi-logo.js"'),
    'droppi-logo entra no pacote PC');

  /* TV de addons: extras, paginacao, EPG e fallback */
  assert.strictEqual(F.addonTvType('tv'), true);
  assert.strictEqual(F.addonTvType('channel'), true);
  assert.strictEqual(F.addonTvType('movie'), false);
  assert.ok(F.addonTvType('live-tv') && F.addonTvType('Live')
    && F.addonTvType('TV Channels'));
  assert.strictEqual(F.addonEncId('a%3Ab/c d'), 'a:b%2Fc%20d');
  assert.deepStrictEqual(F.addonTvMetas(
    { data: { channels: [{ id: 7 }] } }), [{ id: 7 }]);
  assert.deepStrictEqual(F.addonStreamsOf(
    { data: { stream: { url: '/x' } } }), [{ url: '/x' }]);
  assert.deepStrictEqual(F.addonStreamsOf(
    [{ externalUrl: 'https://x.example/a.m3u8' }]).length, 1);
  const defsOld = F.addonTvExtraDefs({
    extraSupported: ['skip', { name: 'country',
      isRequired: true, options: [{ value: 'BR' }] }],
    genres: [{ name: 'News' }] });
  assert.ok(defsOld.has('skip')
    && defsOld.get('country').options[0] === 'BR'
    && defsOld.get('genre').options[0] === 'News');
  assert.strictEqual(F.addonTvCatalogUrl(
    'https://x.test/config/manifest.json', 'tv', 'canais br',
    { genre: 'Notícias', skip: '100' }),
    'https://x.test/config/catalog/tv/canais%20br/'
    + 'genre=Not%C3%ADcias&skip=100.json');
  const tvDefs = F.addonTvExtraDefs({ extra: [
    'skip', { name: 'search' },
    { name: 'genre', isRequired: true, options: ['News'] },
    { name: 'date' }] });
  assert.ok(tvDefs.has('skip') && tvDefs.has('search')
    && tvDefs.get('genre').required
    && tvDefs.get('genre').options[0] === 'News');
  assert.strictEqual(F.addonTvNextSkip(0, 100, 100, true, 1000), 100);
  assert.strictEqual(F.addonTvNextSkip(900, 100, 100, true, 1000), -1);
  assert.strictEqual(F.addonTvNextSkip(0, 100, 0, true, 1000), 100);
  assert.ok(F.addonTvStreamRank('https://x/a.m3u8', '1080p')
    < F.addonTvStreamRank('https://x/a.mp4', 'backup'));
  assert.strictEqual(F.addonTvStreamRank('magnet:?x', ''), 99);
  const tvNow = Date.parse('2026-12-25T12:00:00-03:00');
  const tvProgs = F.addonTvPrograms({ videos: [{
    title: 'Jornal', startTime: '2026-12-25T11:30:00-03:00',
    endTime: '2026-12-25T12:30:00-03:00' }] }, tvNow);
  assert.strictEqual(tvProgs.length, 1);
  assert.strictEqual(tvProgs[0].title, 'Jornal');
  ['BUILTIN_TV_ADDONS', 'fetchAllAddonTvChannels',
   'addonTvPrograms', 'NexoTV', 'groupTvChannels',
   'tvDestaque', 'fetchExternalSubs', 'parseSubtitles']
    .forEach(needle => assert.ok(appPN.includes(needle)
      || typeof F[needle] === 'function',
      'TV addon liga: ' + needle));
  assert.ok(!appPN.includes('streambr.onrender.com'),
    'ZinTV suspenso fora do app');

  /* TV ao vivo 25/12: dedupe por canal, fallback, saude,
     destaque variado e legenda externa */
  assert.strictEqual(F.tvChannelKey('Globo HD'), 'globo');
  assert.strictEqual(F.tvChannelKey('TV Globo Brasilia'), 'globo');
  assert.strictEqual(F.tvChannelKey('Record TV'), 'record');
  assert.strictEqual(F.tvChannelKey('CNN Brasil'), 'cnn brasil');
  assert.strictEqual(F.tvChannelKey('TV Brasil'), 'tv brasil');
  assert.notStrictEqual(F.tvChannelKey('SporTV'),
    F.tvChannelKey('SporTV 2'));
  const groupedTv = F.groupTvChannels([
    { name: 'Globo', source: 'Brasil', group: 'Geral',
      url: 'http://morto.example/globo.m3u8' },
    { name: 'Globo HD', source: 'Samsung TV Plus Brasil',
      group: 'Samsung TV Plus Brasil', logo: 'g.png',
      url: 'https://samsung.example/globo.m3u8' },
    { name: 'SBT', source: 'Brasil', group: 'Geral',
      url: 'https://x.example/sbt.m3u8' },
    { name: 'Morto', source: 'Brasil', group: 'Geral',
      url: 'https://x.example/morto.m3u8' },
  ], { deadUrls: new Set(['http://morto.example/globo.m3u8',
      'https://x.example/morto.m3u8']),
    favKeys: new Set() });
  assert.strictEqual(groupedTv.length, 2,
    'um card por canal, morto sem reserva sai');
  const globoTv = groupedTv.find(c =>
    F.tvChannelKey(c.name) === 'globo');
  assert.ok(globoTv.url.startsWith('https://samsung'),
    'representante e a fonte confiavel viva');
  assert.ok(!globoTv.alts, 'morto confirmado nao e reserva');
  const groupedAlt = F.groupTvChannels([
    { name: 'Band', source: 'Brasil', group: 'Geral',
      url: 'http://a.example/band.m3u8' },
    { name: 'Band TV', source: 'LG Channels Brasil',
      group: 'LG Channels Brasil',
      url: 'https://b.example/band.m3u8' },
  ], { deadUrls: new Set(), favKeys: new Set() });
  assert.strictEqual(groupedAlt.length, 1);
  assert.strictEqual(groupedAlt[0].alts.length, 1,
    'reserva guardada pra testar ao apertar');
  assert.ok(groupedAlt[0].source.includes('2 fontes'));
  assert.strictEqual(F.tvConfirmedDead('http-404', 'empty'),
    true);
  assert.strictEqual(F.tvConfirmedDead('http-403', 'timeout'),
    false, '403/timeout nao prova canal morto no Brasil');
  const destaqueTv = F.tvDestaque([
    { name: 'Globo', group: 'Geral' },
    { name: 'SBT', group: 'Geral' },
    { name: 'GloboNews', group: 'Notícias' },
    { name: 'SporTV', group: 'Esportes' },
    { name: 'Megapix', group: 'Filmes' },
    { name: 'Cartoon Network', group: 'Infantil' },
    { name: 'MTV', group: 'Música' },
    { name: 'GNT', group: 'Variedades' },
    { name: 'Record', group: 'Geral' },
  ], 9, new Set(['globo']));
  assert.ok(!destaqueTv.some(c => c.name === 'Globo'),
    'favorito nao repete no destaque');
  assert.ok(new Set(destaqueTv.slice(0, 7)
    .map(c => c.group)).size >= 5,
    'destaque mistura categorias, nao so emissora');
  assert.strictEqual(new Set(destaqueTv
    .map(c => F.tvChannelKey(c.name))).size,
    destaqueTv.length, 'destaque sem card repetido');
  const srtCues = F.parseSubtitles(
    '1\r\n00:00:01,5 --> 00:00:03,50\r\n'
    + '<i>Olá</i> mundo\r\n\r\n'
    + '2\r\n00:00:04,000 --> 00:00:05,000\r\nSegunda\r\n');
  assert.strictEqual(srtCues.length, 2);
  assert.strictEqual(srtCues[0].start, 1500,
    'fracao de segundo escala pra ms');
  assert.strictEqual(srtCues[0].end, 3500);
  const vttCues = F.parseSubtitles(
    'WEBVTT\n\nNOTE x\nfoo\n\ncue1\n'
    + '00:01.500 --> 00:03.000 align:center\nVTT\n');
  assert.strictEqual(vttCues.length, 1, 'VTT sem hora casa');
  const assCues = F.parseSubtitles(
    '[Events]\nDialogue: 0,0:00:01.50,0:00:03.00,'
    + 'Default,,0,0,0,,{\\pos(1,2)}ASS\\Nlinha2\n');
  assert.strictEqual(assCues.length, 1, 'ASS casa');
  assert.ok(assCues[0].text.includes('ASS')
    && !assCues[0].text.includes('pos'));
  assert.ok(F.subtitleCueAt(srtCues, 2000).includes('Olá'));
  assert.strictEqual(F.subtitleLangGroup('pt-BR'), 'pob');
  assert.strictEqual(F.subStyle({ offset: 1234 }).offset, 1000,
    'sincronia em passos de 0,5s com clamp');

  console.log('test-pc: tudo certo');
})().catch(e => { console.error(e); process.exit(1); });
// Archive/Prelinger hardened + Addon Pack + legendas
{
  const pick = F.archivePick('prelinger_x', { files: [
    { name: 'capa.jpg', format: 'JPEG', size: '10' },
    { name: 'filme grande.mp4', format: 'MPEG4', size: '3000000000' },
    { name: 'filme leve.mp4', format: 'MPEG4', size: 'abc' },
    { name: 'stream.m3u8', format: 'HLS', size: '100' },
    { name: 'master.m3u8', format: 'HLS', size: '100' }],
    metadata: { language: 'eng', collection: 'prelinger' } });
  assert.strictEqual(pick.name, 'master.m3u8', 'HLS master primeiro');
  assert.strictEqual(pick.audioStatus, 'original', 'Prelinger sem PT = original');
  const pick2 = F.archivePick('filme_x', { files: [
    { name: 'a b.mp4', format: 'MPEG4', size: '1000' }],
    metadata: { language: ['eng'], audio: [{ language: 'pt-BR' }],
      collection: ['feature_films'] } });
  assert.strictEqual(pick2.audioStatus, 'pt-BR', 'faixa pt-BR confirma');
  assert.ok(pick2.url.endsWith('a%20b.mp4'), 'filename encoded');
  assert.strictEqual(F.archiveAudioStatus('eng', null, ['x']),
    'unconfirmed', 'sem PT fora Prelinger = unconfirmed');
  const okPack = F.validateAddonPack({ title: 'Meu', items: [
    { title: 'Clássico', year: 1940,
      video: [{ url: 'https://exemplo.com/f.mp4' }],
      subtitles: [{ url: 'https://exemplo.com/pt.vtt', language: 'pt-BR' }] }] });
  assert.strictEqual(okPack.ok, true, 'pack HTTPS ok');
  assert.ok(okPack.preview.includes('Clássico'), 'preview do pack');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x',
      'http://exemplo.com/f.mp4', 'https://192.168.0.1/f.mp4',
      'https://user:pass@exemplo.com/f.mp4'])
    assert.strictEqual(F.validateAddonPack({ items: [
      { title: 'X', video: [{ url: bad }] }] }).ok, false,
      'pack bloqueia ' + bad.split(':')[0]);
  assert.ok(F.subtitleState('').includes('Sem chave'), 'sem chave honesto');
  assert.strictEqual(F.subtitleBytesOk(new TextEncoder().encode('olá')), true, 'legenda UTF-8');
  assert.strictEqual(F.subtitleBytesOk(new Uint8Array([0xff, 0xfe])), false, 'legenda invalida fora');
}

/* DLNA/UPnP (TV sem app): helpers puros + ligacao
   main/preload/app. Sem rede: SSDP/SOAP/proxy reais so
   com TV de verdade; aqui parse, DIDL, HLS, IP e kids. */
{
  const hint = F.dlnaParseSsdp('HTTP/1.1 200 OK\r\n'
    + 'LOCATION: http://192.168.1.20:49152/desc.xml\r\n'
    + 'ST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n'
    + 'USN: uuid:tv1::urn:schemas-upnp-org:device:'
    + 'MediaRenderer:1\r\n\r\n');
  assert.strictEqual(hint.location,
    'http://192.168.1.20:49152/desc.xml');
  assert.ok(F.dlnaIsRendererHint(hint));
  assert.strictEqual(F.dlnaParseSsdp('HTTP/1.1 200 OK'),
    null, 'SSDP sem LOCATION fora');
  assert.ok(!F.dlnaIsRendererHint({ st:
    'urn:schemas-upnp-org:device:MediaServer:1', usn: '' }),
    'MediaServer nao e renderer');
  const desc = '<?xml version="1.0"?><root>'
    + '<URLBase>http://192.168.1.20:49152/</URLBase>'
    + '<device><deviceType>'
    + 'urn:schemas-upnp-org:device:MediaRenderer:1'
    + '</deviceType><friendlyName>Sala &amp; TV'
    + '</friendlyName><manufacturer>LG</manufacturer>'
    + '<modelName>WebOS 5</modelName><UDN>uuid:tv1</UDN>'
    + '<serviceList>'
    + '<service><serviceType>'
    + 'urn:schemas-upnp-org:service:AVTransport:1'
    + '</serviceType><controlURL>/avt/control</controlURL>'
    + '<eventSubURL>/avt/event</eventSubURL></service>'
    + '<service><serviceType>'
    + 'urn:schemas-upnp-org:service:RenderingControl:1'
    + '</serviceType><controlURL>rc/control</controlURL>'
    + '</service></serviceList></device></root>';
  const renderer = F.dlnaParseDescription(desc,
    'http://192.168.1.20:49152/desc.xml');
  assert.strictEqual(renderer.friendlyName, 'Sala & TV');
  assert.strictEqual(renderer.avTransport.controlUrl,
    'http://192.168.1.20:49152/avt/control');
  assert.strictEqual(renderer.renderingControl.controlUrl,
    'http://192.168.1.20:49152/rc/control');
  assert.strictEqual(F.dlnaParseDescription(
    '<root><device><friendlyName>Servidor</friendlyName>'
    + '<serviceList><service><serviceType>'
    + 'urn:schemas-upnp-org:service:ContentDirectory:1'
    + '</serviceType><controlURL>/cd</controlURL>'
    + '</service></serviceList></device></root>',
    'http://192.168.1.30/desc.xml'), null,
    'sem AVTransport nao transmite');
  const soap = F.dlnaSoapBody(F.DLNA_AVTRANSPORT, 'Seek',
    [['InstanceID', 0], ['Unit', 'REL_TIME'],
     ['Target', F.dlnaTime(3661)]]);
  assert.ok(soap.includes('<u:Seek xmlns:u="'
    + 'urn:schemas-upnp-org:service:AVTransport:1">')
    && soap.includes('<Target>1:01:01</Target>'));
  assert.strictEqual(F.dlnaParseTime('1:01:01'), 3661);
  assert.strictEqual(F.dlnaParseTime('02:03'), 123);
  assert.strictEqual(F.dlnaSoapValue(
    '<s:Envelope><CurrentTransportState>PLAYING'
    + '</CurrentTransportState></s:Envelope>',
    'CurrentTransportState'), 'PLAYING');
  const fault = F.dlnaSoapFault('<s:Envelope><s:Body>'
    + '<s:Fault><faultstring>UPnPError</faultstring>'
    + '<detail><errorCode>701</errorCode>'
    + '<errorDescription>Transition not available'
    + '</errorDescription></detail></s:Fault>'
    + '</s:Body></s:Envelope>');
  assert.strictEqual(fault.code, '701');
  assert.strictEqual(F.dlnaSoapFault(soap), null);
  /* DIDL: so proxy local + poster limpo; assinado some. */
  const didl = F.dlnaDidl({ title: 'Filme & Cia',
    url: 'http://192.168.1.10:9999/t/abc/media.mkv',
    durationSec: 5400,
    poster: 'https://img.exemplo/p.jpg?token=segredo' });
  assert.ok(didl.includes('Filme &amp; Cia')
    && didl.includes('http-get:*:video/x-matroska:')
    && didl.includes('duration="1:30:00"')
    && didl.includes('https://img.exemplo/p.jpg')
    && !didl.includes('segredo'), 'DIDL sem segredo');
  assert.strictEqual(F.dlnaMimeFor(
    'https://cdn.exemplo/v/master.m3u8?token=x'),
    'application/vnd.apple.mpegurl');
  assert.strictEqual(F.dlnaMimeFor(
    'https://cdn.exemplo/v/filme.mp4', 'video/mp4'),
    'video/mp4');
  /* HLS reescrito: segmento/chave viram proxy opaco,
     URL assinada original nao aparece na saida. */
  const rewritten = F.dlnaRewriteHls([
    '#EXTM3U',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin?token=segredo"',
    '#EXTINF:6,', 'seg1.ts?sig=segredo',
    'https://outra.exemplo/seg2.ts?sig=segredo',
  ].join('\n'), 'https://cdn.exemplo/a/master.m3u8',
  abs => 'http://192.168.1.10:9999/t/abc/r/'
    + Buffer.from(abs).toString('hex').slice(0, 12));
  assert.ok(!rewritten.includes('cdn.exemplo')
    && !rewritten.includes('outra.exemplo')
    && rewritten.includes('/t/abc/r/')
    && rewritten.includes('#EXT-X-KEY'), 'HLS so proxy');
  /* Proxy restrito ao IP do renderer. */
  assert.ok(F.dlnaIpAllowed('::ffff:192.168.1.20',
    '192.168.1.20'));
  assert.ok(!F.dlnaIpAllowed('192.168.1.21',
    '192.168.1.20'));
  assert.ok(!F.dlnaIpAllowed('', '192.168.1.20'));
  /* Infantil/fonte: mesma trava do Cast Connect. */
  assert.strictEqual(F.dlnaDecision({
    profile: { kids: true }, contentAllowed: false,
    mediaKind: 'cine', hasSource: true }).reason, 'kids');
  assert.strictEqual(F.dlnaDecision({
    profile: { kids: true }, contentAllowed: true,
    mediaKind: 'cine', hasSource: true }).ok, true);
  assert.strictEqual(F.dlnaDecision({
    profile: null, contentAllowed: true,
    mediaKind: 'tv', hasSource: true }).ok, true,
    'canal ao vivo DLNA pela fonte HLS');
  assert.strictEqual(F.dlnaDecision({
    profile: null, contentAllowed: true,
    mediaKind: 'cine', hasSource: false }).reason,
    'no-source', 'offline nao sai do PC');
  /* Ligacao: main SSDP/proxy/SOAP, preload e modal com
     Connect + DLNA + limite Chromecast/AirPlay honesto. */
  const fsDlna = require('fs');
  const mainDlna = fsDlna.readFileSync(
    __dirname + '/main.js', 'utf8');
  const preloadDlna = fsDlna.readFileSync(
    __dirname + '/preload.js', 'utf8');
  const appDlna = fsDlna.readFileSync(
    __dirname + '/app.js', 'utf8');
  ['M-SEARCH', '239.255.255.250', 'dlna-discover',
   'dlna-cast', 'dlna-control', 'SetAVTransportURI',
   'dlnaIpAllowed', 'timingSafeEqual', 'dlnaRewriteHls',
   'Range'].forEach(needle => assert.ok(
     mainDlna.includes(needle), 'main DLNA ' + needle));
  ['dlnaDiscover', 'dlnaCast', 'dlnaControl']
    .forEach(needle => assert.ok(
      preloadDlna.includes(needle), 'preload ' + needle));
  ['TV sem o app (DLNA)', 'Chromecast e AirPlay',
   'castToDlna', 'dlnaControlUi', 'castSafeImage(ctx.it',
   'data-dlna-cast'].forEach(needle => assert.ok(
     appDlna.includes(needle), 'app DLNA ' + needle));
}

/* Escolha cast: Enviar (DLNA/Connect) x Espelhar
   (sistema do PC, limite honesto sem fingir). */
{
  const win = F.castMirrorGuide('win32');
  assert.ok(win.title.includes('Win+K')
    && win.steps.join(' ').includes('Win + K')
    && win.note.includes('Miracast')
    && win.note.includes('Chromecast não aparece no Win+K')
    && win.note.includes('AirPlay')
    && win.note.includes('não espelha a tela por '
      + 'conta própria'), 'guia Windows honesto');
  const linux = F.castMirrorGuide('linux');
  assert.ok(linux.steps.join(' ')
      .includes('GNOME Network Displays')
    && linux.steps.join(' ').includes('Transmitir')
    && linux.note.includes('AirPlay não tem suporte '
      + 'oficial no Linux'), 'guia Linux honesto');
  const mac = F.castMirrorGuide('darwin');
  assert.ok(mac.title.includes('AirPlay')
    && mac.steps.join(' ').includes('Espelhamento'),
    'guia macOS AirPlay');
  assert.strictEqual(F.castMirrorGuide('').platform,
    'linux', 'desconhecido cai no guia generico Linux');
  const fsChoice = require('fs');
  const appChoice = fsChoice.readFileSync(
    __dirname + '/app.js', 'utf8');
  ['openCastChoiceModal', 'Enviar para TV',
   'Espelhar tela', 'Só o filme vai pra TV',
   'igual a um monitor', 'openMirrorGuideModal',
   'castMirrorGuide'].forEach(needle => assert.ok(
     appChoice.includes(needle), 'escolha cast ' + needle));
  assert.ok(appChoice.includes(
    "$('#vc-cast').onclick = () => "
    + '{ openCastChoiceModal(); };'),
    'icone cast abre a escolha, nao direto a lista');
}

/* Canais de addon (FrostStream e afins) no PC: tipo/id com
   fallback, meta/videos, URL relativa/externalUrl, headers
   pelo proxy lhmedia com filhos reescritos, HLS sem
   extensao farejado, DASH/DRM com aviso honesto. */
{
  /* tentativas: catalogo, manifest, tv/channel sem repetir */
  assert.deepStrictEqual(
    F.addonStreamAttempts('channel', 'c1', ['tv', 'movie'])
      .map(a => a.type),
    ['channel', 'tv', 'movie']);
  assert.deepStrictEqual(
    F.addonStreamAttempts('tv', 'c1').map(a => a.type),
    ['tv', 'channel']);
  /* meta: streams embutidas + video sem horario; EPG fora */
  const metaStreams = F.addonMetaStreams({ meta: {
    streams: [{ externalUrl: 'https://x.example/a.m3u8' }],
    videos: [
      { id: 'live1', streams: [{ url: '/live/b' }] },
      { id: 'prog1', startTime: '2026-12-25T10:00:00Z',
        endTime: '2026-12-25T11:00:00Z' },
      { id: 'live2', url: 'https://x.example/c' },
    ] } });
  assert.strictEqual(metaStreams.streams.length, 3);
  assert.deepStrictEqual(metaStreams.videoIds,
    ['live1', 'live2']);
  /* URL relativa ao addon (config no caminho), absoluta,
     protocol-relative e relativa a lista M3U */
  assert.strictEqual(F.resolveStreamUrl('/live/x',
    'https://addon.example/cfg'), 'https://addon.example/live/x');
  assert.strictEqual(F.resolveStreamUrl('live/x',
    'https://addon.example/cfg'),
    'https://addon.example/cfg/live/x');
  assert.strictEqual(F.resolveStreamUrl('//cdn.example/x.m3u8',
    'https://addon.example/cfg'), 'https://cdn.example/x.m3u8');
  assert.strictEqual(F.resolveStreamUrl('canal.m3u8',
    'https://lista.example/pastas/br.m3u'),
    'https://lista.example/pastas/canal.m3u8');
  assert.strictEqual(F.resolveStreamUrl(
    'https://user:pass@x.example/a', ''), '');
  assert.strictEqual(F.resolveStreamUrl('magnet:?xt=1',
    'https://addon.example/cfg'), '');
  /* tipo: extensao, query, rotulo, sem extensao, DASH */
  assert.strictEqual(F.streamKind('https://x/a.m3u8?t=1'), 'hls');
  assert.strictEqual(F.streamKind('https://x/play?format=hls'),
    'hls');
  assert.strictEqual(F.streamKind('https://x/live/abc'),
    'unknown');
  assert.strictEqual(F.streamKind('https://x/live/abc',
    'Canal HLS 1080p'), 'hls');
  assert.strictEqual(F.streamKind('https://x/a.mpd'), 'dash');
  assert.strictEqual(F.streamKind('https://x/filme.mp4'), 'file');
  /* Harry Potter: tmdb interno nao vai cru pro addon */
  assert.strictEqual(F.normalizeStreamId('tmdb:movie:671'),
    'tmdb:671');
  assert.strictEqual(F.normalizeStreamId('tmdb:series:404'),
    'tmdb:404');
  assert.strictEqual(F.normalizeStreamId('tt0241527'),
    'tt0241527');
  /* MKV: tipo proprio (Chromium nao abre Matroska);
     main converte pra HLS com ffmpeg */
  assert.strictEqual(F.streamKind('https://x/filme.mkv?t=1'),
    'mkv');
  assert.strictEqual(F.streamKind('https://x/play',
    'Filme 1080p.mkv'), 'mkv');
  assert.strictEqual(F.playlistKindFromContent(
    'video/x-matroska', ''), 'mkv');
  assert.ok(F.mediaProxyUrl('https://x/filme.mkv', null,
    'mkv').endsWith('&k=mkv'));
  /* HEVC em qualquer conteiner converte igual MKV:
     Chromium/Linux nao decodifica HEVC direto */
  assert.strictEqual(F.streamKind('https://x/filme.mp4',
    'Filme 1080p HEVC'), 'mkv');
  assert.strictEqual(F.streamKind('https://x/play',
    'Filme x265 10bit'), 'mkv');
  assert.strictEqual(F.streamKind('https://x/a.m3u8',
    'Canal H.265'), 'mkv');
  assert.strictEqual(F.streamKind('https://x/filme.mp4',
    'Filme 1080p x264'), 'file');
  assert.strictEqual(F.streamKind('https://x/a.mpd',
    'Filme HEVC'), 'dash');
  assert.ok(F.addonTvStreamRank('https://x/a.mp4', '')
    < F.addonTvStreamRank('https://x/a.mkv', ''));
  assert.ok(F.sourceFailMessage([{ failReason: 'mkv' }])
    .includes('ffmpeg'));
  assert.strictEqual(F.playlistKindFromContent(
    'application/octet-stream', '#EXTM3U\n#EXTINF:6,'), 'hls');
  assert.strictEqual(F.playlistKindFromContent(
    'application/dash+xml', ''), 'dash');
  assert.strictEqual(F.playlistKindFromContent(
    'video/mp4', ''), 'file');
  /* headers: proxyHeaders/headers/requestHeaders, X-*
     inofensivo entra, credencial/forjado nao */
  assert.deepStrictEqual(F.streamHeadersOf({
    behaviorHints: { proxyHeaders: { request: {
      Referer: 'https://ref.example/',
      'X-Canal-Token': 'abc' } } },
    headers: { 'User-Agent': 'Agente TV',
      Cookie: 'sessao=1', 'X-Forwarded-For': '1.2.3.4' },
  }), { Referer: 'https://ref.example/',
    'X-Canal-Token': 'abc', 'User-Agent': 'Agente TV' });
  /* proxy: headers ida e volta limpos, kind na URL */
  const proxy = F.mediaProxyUrl('https://x.example/live',
    { Referer: 'https://ref.example/', Cookie: 'x' }, 'hls');
  assert.ok(proxy.startsWith('lhmedia://s/?u=')
    && proxy.endsWith('&k=hls') && !proxy.includes('Cookie'));
  const hParam = new URL(proxy).searchParams.get('h');
  assert.deepStrictEqual(F.parseMediaProxyHeaders(hParam),
    { Referer: 'https://ref.example/' });
  assert.strictEqual(F.parseMediaProxyHeaders('{quebrado'),
    null);
  const proxyLive = F.mediaProxyUrl('https://x.example/live',
    { Cookie: 's=1', 'X-Canal': '9' }, 'hls', true);
  assert.ok(proxyLive.includes('&s=1'));
  assert.deepStrictEqual(F.parseMediaProxyHeaders(
    new URL(proxyLive).searchParams.get('h'), true),
    { Cookie: 's=1', 'X-Canal': '9' });
  assert.deepStrictEqual(F.parseMediaProxyHeaders(
    new URL(proxyLive).searchParams.get('h')),
    { 'X-Canal': '9' });
  /* playlist reescrita: variante sem extensao e playlist,
     chave e segmento com papel proprio, relativo resolvido */
  const rewritten = F.rewriteHlsPlaylist([
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,URI="audio/main"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1000',
    'variant-720',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
    '#EXTINF:6,',
    'seg1.ts',
  ].join('\n'), 'https://cdn.example/live/master.m3u8',
    (abs, role) => role + ':' + abs);
  assert.ok(rewritten.includes(
    'URI="playlist:https://cdn.example/live/audio/main"'));
  assert.ok(rewritten.includes(
    '\nplaylist:https://cdn.example/live/variant-720'));
  assert.ok(rewritten.includes(
    'URI="key:https://cdn.example/live/key.bin"'));
  assert.ok(rewritten.includes(
    '\nsegment:https://cdn.example/live/seg1.ts'));
  /* DRM: SAMPLE-AES/FairPlay/Widevine sim, AES-128 nao */
  assert.strictEqual(F.hlsDrmKind(
    '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="x"'), 'drm');
  assert.strictEqual(F.hlsDrmKind(
    '#EXT-X-KEY:METHOD=AES-128,URI="x"'), '');
  assert.strictEqual(F.dashDrmKind(
    '<ContentProtection schemeIdUri="urn:uuid:'
    + 'edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"/>'), 'drm');
  assert.strictEqual(F.dashDrmKind('<MPD></MPD>'), '');
  /* rank: HLS < sem extensao < arquivo < DASH */
  assert.ok(F.addonTvStreamRank('https://x/a.m3u8', '')
    < F.addonTvStreamRank('https://x/live/abc', ''));
  assert.ok(F.addonTvStreamRank('https://x/live/abc', '')
    < F.addonTvStreamRank('https://x/a.mp4', ''));
  assert.ok(F.addonTvStreamRank('https://x/a.mp4', '')
    < F.addonTvStreamRank('https://x/a.mpd', ''));
  /* aviso final honesto por motivo */
  assert.ok(F.sourceFailMessage([{ failReason: 'dash' }])
    .includes('DASH'));
  assert.ok(F.sourceFailMessage([{ failReason: 'drm' }])
    .includes('DRM'));
  assert.ok(F.sourceFailMessage([{ failReason: '' }])
    .includes('Nenhuma fonte tocou'));
  /* Real-Debrid: pendente nao some da lista, link vencido
     re-resolve no clique, dedupe nao colapsa pendentes */
  const hashA = 'a'.repeat(40), hashB = 'b'.repeat(40);
  const pendA = { url: '', rdPending: true, infoHash: hashA,
    fileIdx: 0, origin: 'Torrentio/RD', dubbed: true,
    label: 'Filme 1080p.mkv', kind: 'mkv' };
  const pendB = { ...pendA, infoHash: hashB,
    label: 'Filme 720p.mkv' };
  assert.ok(F.rdPendingSource(pendA));
  assert.ok(!F.rdPendingSource({ ...pendA, url: 'https://x/f' }));
  assert.ok(!F.rdPendingSource({ ...pendA, infoHash: 'curto' }));
  assert.ok(F.sourceListed(pendA)
    && F.sourceListed({ url: 'https://x/f.mp4' })
    && !F.sourceListed({ url: '' }));
  assert.ok(F.rdNeedsResolve(pendA, 1000000),
    'pendente resolve no clique');
  const freshRd = { url: 'https://x/f.mkv', infoHash: hashA,
    rdResolvedAt: 1000000 };
  assert.ok(!F.rdNeedsResolve(freshRd,
    1000000 + F.RD_FRESH_MS), 'link fresco toca direto');
  assert.ok(F.rdNeedsResolve(freshRd,
    1000000 + F.RD_FRESH_MS + 1),
    'link RD vencido re-resolve');
  assert.ok(!F.rdNeedsResolve(
    { url: 'https://x/f.mkv', infoHash: hashA }, 99999999),
    'fonte direta com infoHash sem marcador nao sequestra');
  assert.ok(!F.rdNeedsResolve(
    { url: 'https://x/f.mkv', rdResolvedAt: 1 }, 99999999),
    'sem infoHash nao ha o que re-resolver');
  assert.ok(F.rdOriginLike({ origin: 'Torrentio/RD' }));
  assert.ok(F.rdOriginLike({ origin: 'Addon',
    label: '[RD+] Filme 1080p' }));
  assert.ok(!F.rdOriginLike({ origin: 'King Cine',
    label: 'Filme 1080p' }));
  assert.notStrictEqual(F.sourceDedupKey(pendA),
    F.sourceDedupKey(pendB),
    'pendentes distintas nao colapsam no dedupe');
  assert.strictEqual(F.sourceDedupKey(pendA),
    F.sourceDedupKey({ ...pendA, label: 'outro rotulo' }),
    'mesma pendente dedupe igual');
  assert.notStrictEqual(
    F.sourceDedupKey({ url: 'https://x/f', headers: {} }),
    F.sourceDedupKey({ url: 'https://x/f',
      headers: { Referer: 'https://r.example/' } }),
    'mesma URL com headers diferentes segue distinta');
  /* pendente aparece no detalhe e no Personalizado */
  const rowsRd = F.movieSourceRows('movie', [pendA,
    { url: 'https://x/f.mp4', origin: 'King Cine',
      dubbed: true, label: 'Filme 720p' }]);
  assert.strictEqual(rowsRd.length, 2);
  assert.strictEqual(rowsRd[0].pending, true);
  assert.strictEqual(rowsRd[1].pending, false);
  const grpRd = F.groupCustomSources([pendA]);
  assert.strictEqual(grpRd[0].total, 1,
    'pendente entra no Personalizado');
  assert.deepStrictEqual(
    F.customGroupSources([pendA, pendB], 'dubbed', '1080p', 0)
      .map(s => s.infoHash), [hashA],
    'grupo do Personalizado mantem a pendente clicada');
  /* 409/baixando: mensagem honesta propria */
  assert.ok(F.sourceFailMessage(
    [{ failReason: 'rd-downloading' }])
    .includes('Ainda baixando no Real-Debrid'));
  /* MKV: timeout de conversao e stall inicial maior,
     sem mexer no perfil das outras fontes */
  const hlsMkv = F.hlsConfigForKind('mkv',
    F.weakNetProfile(false).hls);
  assert.strictEqual(hlsMkv.manifestLoadingTimeOut, 90000);
  assert.strictEqual(hlsMkv.levelLoadingTimeOut, 90000);
  assert.ok(hlsMkv.fragLoadingTimeOut >= 60000);
  assert.ok(hlsMkv.manifestLoadingMaxRetry >= 3
    && hlsMkv.levelLoadingMaxRetry >= 4
    && hlsMkv.fragLoadingMaxRetry >= 6);
  const hlsNormal = F.hlsConfigForKind('hls',
    F.weakNetProfile(false).hls);
  assert.strictEqual(hlsNormal.manifestLoadingTimeOut, 10000,
    'HLS normal mantem o timeout do perfil');
  assert.ok(F.stallStartMsFor('mkv', 12000) >= 60000,
    'watchdog nao mata MKV convertendo no comeco');
  assert.ok(F.stallStartMsFor('mkv', 12000)
    > hlsMkv.manifestLoadingTimeOut,
    'stall inicial passa do timeout do manifesto MKV');
  assert.strictEqual(F.stallStartMsFor('hls', 12000), 12000);
  /* fiacao no app: pendente mantida, clique re-resolve com
     guarda, explicito nao pula, 409 e conversao avisam */
  const appRd = require('fs').readFileSync(
    __dirname + '/app.js', 'utf8');
  ['rdPending: true', 'rdResolvedAt: Date.now()',
   'F.rdNeedsResolve(s, Date.now())', 'stillCurrent()',
   'Ainda baixando no Real-Debrid',
   'Convertendo o vídeo', 'retryViaConvert', 'updateAllAddons',
   'set-addon-update-all', 'Atualizar todos', 'F.hlsConfigForKind(kind',
   'F.stallLimitMs({ kind', "code === 409",
   'F.playbackRecoveryDecision(', 'tryRecoverPlayed',
   'handleSourceError(', 'hls.recoverMediaError()',
   'hls.startLoad()', 'recoveryReload: true',
   'internal: true', 's._playedSec',
   'Fonte caiu depois de tocar, recuperando a mesma',
   "s.failReason = 'rd-downloading'",
   'F.sourceDedupKey(s)', '{ explicit: true }',
   'stayWithMessage'].forEach(needle =>
    assert.ok(appRd.includes(needle),
      'app RD/MKV liga: ' + needle));
  /* ligacao no app/main: player usa proxy/headers/probe,
     canal tenta tipos e meta, main reescreve e barra DRM */
  const fsTv = require('fs');
  const appTv = fsTv.readFileSync(__dirname + '/app.js', 'utf8');
  const mainTv = fsTv.readFileSync(__dirname + '/main.js', 'utf8');
  ['probeSourceKind', 'mediaProxyUrl', 'addonStreamAttempts',
   'addonMetaStreams', 'streamHeadersOf', 'resolveStreamUrl',
   'sourceFailMessage', 'retryViaProxy', 'addonStreamTypes']
    .forEach(needle => assert.ok(appTv.includes(needle),
      'app canal addon liga: ' + needle));
  ['parseMediaProxyHeaders', 'rewriteHlsPlaylist',
   'playlistKindFromContent', 'hlsDrmKind', 'X-Lil-Kind',
   'X-Lil-Drm', "status: 451"]
    .forEach(needle => assert.ok(mainTv.includes(needle),
      'main proxy liga: ' + needle));
  assert.ok(!appTv.includes('hls.loadSource(s.url)'),
    'player nao ignora headers carregando URL crua');
}

/* Mirror sem extensao (FenixFlix/Harry Potter): filename
   so "1080p" cai em unknown e quem decide e o probe com
   Range curto. Mirror bom = 206 video/mp4 com ftyp;
   mirror ruim = timeout/403/HTML. Morto pula na hora
   pro outro mirror da mesma origem/qualidade/idioma,
   mesmo no clique explicito; RD/DRM/DASH mantem motivo. */
{
  assert.strictEqual(F.streamKind('https://x.example/play/abc',
    'FenixFlix 1080p', '1080p'), 'unknown',
    'sem extensao e filename so qualidade: probe decide');
  const ftyp = [0, 0, 0, 24, 102, 116, 121, 112,
    105, 115, 111, 109];
  assert.strictEqual(F.playlistKindFromContent(
    'video/mp4', new Uint8Array(ftyp)), 'file',
    'ftyp prova MP4 mesmo sem extensao');
  assert.strictEqual(F.playlistKindFromContent(
    'application/octet-stream',
    '\x00\x00\x00\x18ftypisom'), 'file',
    'ftyp prova MP4 com octet-stream');
  assert.strictEqual(F.playlistKindFromContent(
    'application/octet-stream',
    new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93])),
    'mkv', 'EBML continua MKV/conversao');
  assert.strictEqual(F.playlistKindFromContent(
    'text/html', '<!doctype html><html>erro</html>'),
    'dead', 'HTML de erro e fonte morta');
  assert.strictEqual(F.playlistKindFromContent(
    'video/mp4', '<html><body>403</body></html>'),
    'dead', 'HTML nao vira video com ct mentindo');
  assert.strictEqual(F.playlistKindFromContent(
    'application/json', '{"error":"forbidden"}'),
    'dead', 'JSON de erro e fonte morta');
  assert.strictEqual(F.playlistKindFromContent(
    'text/plain', 'Forbidden'), 'dead',
    'texto de erro e fonte morta');
  assert.strictEqual(F.playlistKindFromContent(
    'application/octet-stream',
    new Uint8Array([1, 2, 3, 4, 5])), 'unknown',
    'sem prova continua unknown pro probe decidir');
  assert.strictEqual(F.playlistKindFromContent(
    'application/octet-stream', '#EXTM3U\n#EXTINF:6,'),
    'hls', 'HLS sem extensao continua HLS');
  /* decisao: so toca com prova; morto/RD/DRM/DASH */
  assert.deepStrictEqual(F.probeDecision(
    { kind: 'file', status: 206 }),
    { action: 'play', kind: 'file' },
    'mirror bom 206 toca');
  assert.deepStrictEqual(F.probeDecision(
    { kind: 'hls', status: 200 }),
    { action: 'play', kind: 'hls' });
  assert.deepStrictEqual(F.probeDecision(
    { kind: 'mkv', status: 206 }),
    { action: 'play', kind: 'mkv' },
    'MKV provado continua convertendo');
  assert.strictEqual(F.probeDecision(
    { kind: 'dead', status: 403 }).action, 'dead',
    '403 e fonte morta');
  assert.strictEqual(F.probeDecision(
    { kind: 'file', status: 403 }).action, 'dead',
    '403 nao toca nem com kind de arquivo');
  assert.strictEqual(F.probeDecision(
    { kind: 'dead', status: 0 }).action, 'dead',
    'timeout do probe e fonte morta');
  assert.strictEqual(F.probeDecision(
    { kind: 'unknown', status: 200 }).action, 'dead',
    'inconclusivo nao abre arquivo ruim');
  assert.strictEqual(F.probeDecision(
    { kind: 'file', status: 409 }).action,
    'rd-downloading', '409 RD preservado');
  assert.strictEqual(F.probeDecision(
    { kind: 'file', status: 202 }).action,
    'rd-downloading', '202 RD preservado');
  assert.strictEqual(F.probeDecision(
    { kind: 'hls', status: 200, drm: true }).action,
    'drm', 'DRM preservado');
  assert.strictEqual(F.probeDecision(
    { kind: 'dead', status: 451 }).action, 'drm',
    '451 e DRM, nao morto generico');
  assert.strictEqual(F.probeDecision(
    { kind: 'dash', status: 200 }).action, 'dash',
    'DASH preservado');
  /* proximo mirror: mesma origem/qualidade/idioma,
     pra frente ou voltando na lista (clique explicito
     no meio/fim nao fica preso); tentada nao repete */
  const mirror = (origin, label, dubbed, extra) => ({
    url: 'https://x.example/' + origin + label,
    origin, label, dubbed, ...(extra || {}) });
  const mirrors = [
    mirror('FenixFlix', '1080p', true),
    mirror('Outra', '1080p', true),
    mirror('FenixFlix', '1080p', true),
    mirror('FenixFlix', '720p', true),
    mirror('FenixFlix', '1080p', false),
  ];
  assert.strictEqual(F.deadProbeNextIndex(mirrors, 2), 0,
    'explicito morto volta pro mirror mesma origem/qualidade');
  assert.strictEqual(F.deadProbeNextIndex(mirrors, 0), 2,
    'morto pula pra frente pro mirror, nao pra outra origem');
  assert.strictEqual(F.deadProbeNextIndex([
    mirrors[0], mirrors[1],
    { ...mirrors[2], probeDead: true }], 0), 1,
    'mirror morto nao repete: segue pra proxima utilizavel');
  assert.strictEqual(F.deadProbeNextIndex([
    { ...mirrors[0], sourceTried: true },
    mirrors[1], mirrors[2], mirrors[3]], 2), 3,
    'sem mirror utilizavel, failover normal pra frente');
  const tail = [mirror('Outra', '1080p', true),
    mirror('FenixFlix', '1080p', true)];
  assert.strictEqual(F.deadProbeNextIndex(tail, 1), -1,
    'sem mirror e sem frente: nao volta pra outra qualidade');
  assert.strictEqual(F.deadProbeNextIndex(tail, 1,
    { allowWrapAny: true }), 0,
    'apos salto pra mirror, fonte pulada nao fica esquecida');
  assert.ok(F.sourceFailMessage(
    [{ failReason: 'dead' }, { failReason: 'rd-downloading' }])
    .includes('Ainda baixando no Real-Debrid'),
    'morto nao apaga mensagem RD');
  assert.ok(F.sourceFailMessage(
    [{ failReason: 'dead' }, { failReason: 'drm' }])
    .includes('DASH/protegida'),
    'morto nao apaga mensagem DRM/DASH');
  /* fiacao: main com Range/timeout total, app decide e
     pula pro mirror, mirror bom toca pelo proxy */
  const fsProbe = require('fs');
  const appProbe = fsProbe.readFileSync(
    __dirname + '/app.js', 'utf8');
  const mainProbe = fsProbe.readFileSync(
    __dirname + '/main.js', 'utf8');
  ["headers.Range = 'bytes=0-8191'", 'probeDeadline',
   "out.set('X-Lil-Kind', 'dead')", 'status: 504',
   'playlistKindFromContent(type, headBytes)',
   'readFailed'].forEach(needle => assert.ok(
    mainProbe.includes(needle), 'main probe liga: ' + needle));
  ['F.probeDecision(probe)', 'F.deadProbeNextIndex(',
   's.probeDead = true', "nextSource(gen, 'dead'",
   's.probeViaProxy = true', 'start(kind0, !!s.probeViaProxy)',
   'x-lil-upstream-status', 'failed.sourceTried = true',
   'playSourceAt(nextAt)'].forEach(needle => assert.ok(
    appProbe.includes(needle), 'app probe liga: ' + needle));
  assert.ok(!appProbe.includes(
    "start(!playCtx.it || s.live ? 'hls' : 'file')"),
    'probe inconclusivo nao abre fonte ruim direto');
}
{
  const TVP = require('./tv-player');
  assert.strictEqual(TVP.PRESETS.length, 3);
  assert.strictEqual(new Set(TVP.PRESETS.map(p =>
    TVP.specOf(p).layout)).size, 3);
  assert.strictEqual(TVP.surfaceKey('tv', 'p1'),
    'set_tv_player_preset_p1');
  assert.strictEqual(TVP.surfaceKey('phone', 'p1'),
    'set_player_preset_p1');
  assert.strictEqual(TVP.surfaceKey('pc', 'p1'),
    'set_pc_player_preset_p1');
  assert.notStrictEqual(TVP.surfaceKey('tv', 'p1'),
    TVP.surfaceKey('tv', 'p2'));
  TVP.PRESETS.forEach(p => {
    const boxes = TVP.layoutBoxes(p, 1920, 1080);
    const cover = boxes[0];
    boxes.slice(1).forEach(b => {
      if (!b[2] || !b[3]) return;
      const overlap = cover[0] < b[0] + b[2]
        && b[0] < cover[0] + cover[2]
        && cover[1] < b[1] + b[3]
        && b[1] < cover[1] + cover[3];
      assert.ok(!overlap, p + ' capa nao sobrepoe');
    });
  });
  const fsQ = require('fs');
  const appQ = fsQ.readFileSync(__dirname + '/app.js', 'utf8');
  ['openNpMoreMenu', 'np-more', 'npMenuBackHtml',
   'npSubmenuOpts', 'bindNpMenuBack',
   'positionAnchoredModal', 'anchor-above',
   'getBoundingClientRect',
   'setSurfacePlayerPreset', 'PC_PRESETS'].forEach(needle =>
    assert.ok(appQ.includes(needle),
      'player PC liga: ' + needle));
  assert.ok(!appQ.includes('Player da TV')
    && !appQ.includes('Player do celular')
    && !appQ.includes('np-player-switch'),
    'PC sem troca cruzada de player');
  assert.ok(fsQ.readFileSync(__dirname + '/index.html',
    'utf8').includes('tv-player.js'));
  assert.ok(fsQ.readFileSync(__dirname + '/package.json',
    'utf8').includes('tv-player.js'));
}

{
  /* P1 25/12: personalizacao sem perda, modal/teclado,
     geracoes TV/Trakt, previa celular, foco players. */
  const PZ2 = require('./personalization');
  for (const mode of PZ2.CANVAS_MODES) {
    assert.strictEqual(
      PZ2.canvasModeForCoverStyle(
        PZ2.coverStyleForCanvasMode(mode)), mode,
      'canvas roundtrip sem perda: ' + mode);
  }
  assert.strictEqual(PZ2.coverStyleForCanvasMode('loop'),
    'loop', 'Loop guardado nao vira suave');
  assert.strictEqual(PZ2.canvasModeForCoverStyle('loop'),
    'loop');
  for (const style of ['suave', 'flutuar', 'respirando',
      'brilho', 'inclinado'])
    assert.strictEqual(
      PZ2.canvasModeForCoverStyle(style), null,
      style + ' sem modo exato nao finge outro');
  const fsP1 = require('fs');
  const appP1 = fsP1.readFileSync(__dirname + '/app.js',
    'utf8');
  const cssP1 = fsP1.readFileSync(__dirname + '/style.css',
    'utf8');
  const has = (needle, label) => assert.ok(
    appP1.includes(needle), label + ': ' + needle);
  /* Seletor: snapshot exato + Esc/fora reverte. */
  has('snapshot: () => coverStyle()', 'snapshot capa');
  has('restore: v => setCoverStyle(v)', 'restore capa');
  has('{ onDismiss: () => finish(false) }',
    'Esc/fora seletor reverte');
  has('PZ.coverStyleForCanvasMode(v)', 'loop sem perda');
  assert.ok(!appP1.includes(
    'PZ.coverStyleForMode(v, false)'),
    'seletor nao usa mapeamento lossy');
  /* Modal generico: foco inicial, trap, restauracao,
     token e dispensa separada do fechamento programado. */
  has('function dismissModal()', 'dismiss modal');
  has('function closeModalIf(id, force)', 'token modal');
  has('modalFocusables', 'foco modal');
  has('returnFocus', 'restaura foco modal');
  has("e.key === 'Tab' && shown('#modal')", 'trap Tab');
  has('dismissModal();\n  };', 'clique fora dispensa');
  /* Teclado global nao age atras de overlay; espaco
     pausa/despausa musica e filme mesmo com foco em
     botao, mas nao digitando na busca nem em controle
     de ligar/escolher; Ctrl+K bloqueado em overlay. */
  has("const overlay = shown('#modal')", 'overlay teclado');
  has('if (overlay || typing) return;', 'atalho atras');
  has("'[role=\"switch\"], [role=\"radio\"]",
    'espaco em controle');
  has('const spaceToggleBlocked = e =>', 'espaco guard');
  has("e.code === 'Space'", 'espaco por codigo');
  has("shown('#search-pop')", 'espaco fora da busca');
  has("type !== 'range'", 'slider nao e digitacao');
  has("document.addEventListener('keyup'",
    'keyup nao reativa botao');
  has('} else toggleMusicPlay();', 'espaco pausa musica');
  assert.ok(!appP1.includes(
    "if (!playerOpen && e.target.closest"),
    'botao focado nao rouba o espaco da musica');
  has("shown('#nowplaying')) return;", 'ctrlk overlay');
  /* TV: geracao cancela resolucao velha. */
  has('const gen = ++tvPlayGen;', 'gen canal');
  assert.ok((appP1.match(/if \(!alive\(\)\) return;/g)
    || []).length >= 6, 'alive em cada await do canal');
  has('function closePlayer() {\n  tvPlayGen++;',
    'fechar cancela canal');
  /* Trakt: Esc/fora cancela poll, so fecha o proprio
     modal, desconectar invalida em voo. */
  has('{ locked: true }', 'modal Trakt travado ate confirmar');
  has('closeModalIf(loginModalId, true)', 'poll fecha o seu');
  assert.ok(!appP1.includes(
    "traktSaveTokens(poll.data)) {\n      closeModal();"),
    'poll nao fecha outro modal');
  has('traktBumpEpoch();\n        traktLoginGen++;',
    'desconectar invalida em voo');
  has('epoch === traktEpoch(profileId)', 'epoca trakt');
  has('traktSaveTokens(r.data, epoch, profileId)',
    'refresh nao ressuscita');
  /* Previa do PC usa so o player do PC. */
  has('const previewPreset = playerPreset();',
    'previa PC segue player atual');
  has("'Trocar player'", 'troca de player no Mais');
  has('data-np-player', 'seletor compacto de player');
  assert.ok(!appP1.includes('np-player-switch'),
    'sem icone solto de trocar player');
  has('data-pz-preset', 'previa marca preset');
  /* Player video: Tab revela, redraw foco, Esc subpainel. */
  has("e.key === 'Tab' && shown('#player')",
    'Tab revela UI video');
  assert.ok(!cssP1.includes('#player.idle:focus-within'),
    'foco preso nao segura UI do player');
  has('function pokePlayerUi()', 'auto-ocultar player');
  has('playerUiGen', 'timer unico auto-ocultar');
  has("restoreFocusKey(c, focusKey, 'vc-play')",
    'redraw controles foco');
  has("restoreFocusKey(panel, focusKey, 'sub-close')",
    'redraw subpainel foco');
  has('Esc fecha o subpainel', 'Esc subpainel');
  /* Nowplaying/fila/painel: redraw preserva foco. */
  has('const npFocusKey = captureFocusKey(np);',
    'nowplaying foco');
  has("restoreFocusKey(fresh, focusKey, 'qd-clear')",
    'fila foco');
  has('data-song-id', 'fila chave por musica');
  has("restoreFocusKey(panel, focusKey, 'side-play')",
    'painel foco');
}

/* Download inteligente + local prioritario + audio
   primeiro: logica pura e ligacao app/main. */
{
  const nowS = 1700000000000;
  const dayS = 86400000;
  /* Ranking: contagem e recencia mandam. */
  assert.ok(F.smartScore({ c: 20, at: nowS }, nowS)
    > F.smartScore({ c: 1, at: nowS }, nowS));
  assert.ok(F.smartScore({ c: 5, at: nowS }, nowS)
    > F.smartScore({ c: 5, at: nowS - 60 * dayS }, nowS));
  const rankedS = F.smartRank({
    velha: { c: 30, at: nowS - 90 * dayS,
      song: { id: 'velha' } },
    nova: { c: 3, at: nowS, song: { id: 'nova' } },
    media: { c: 10, at: nowS - 7 * dayS,
      song: { id: 'media' } },
  }, nowS);
  assert.strictEqual(rankedS[0].id, 'media');
  assert.strictEqual(rankedS.length, 3);
  /* Cooldown cresce e tem teto. */
  assert.strictEqual(F.smartCooldownMs(1), 6 * 3600000);
  assert.strictEqual(F.smartCooldownMs(2), 12 * 3600000);
  assert.strictEqual(F.smartCooldownMs(99), 7 * dayS);
  assert.strictEqual(F.smartInCooldown(
    { failAt: nowS - 3600000, fails: 1 }, nowS), true);
  assert.strictEqual(F.smartInCooldown(
    { failAt: nowS - 7 * 3600000, fails: 1 }, nowS), false);
  /* Pick: manual/pronta/opt-out/cooldown bloqueiam;
     pausada inteligente retoma primeiro. */
  const statsS = {
    a: { c: 9, at: nowS, song: { id: 'a', title: 'A' } },
    b: { c: 8, at: nowS, song: { id: 'b', title: 'B' } },
    c: { c: 7, at: nowS, optOut: true,
      song: { id: 'c', title: 'C' } },
    d: { c: 6, at: nowS, failAt: nowS, fails: 1,
      song: { id: 'd', title: 'D' } },
    e: { c: 5, at: nowS, song: { id: 'e', title: 'E' } },
  };
  const rankS = F.smartRank(statsS, nowS);
  let pickS = F.smartPick(rankS, [
    { id: 'a', profile: 'p1', state: 'done' },
    { id: 'b', profile: 'p1', state: 'failed' },
  ], { profileId: 'p1', now: nowS });
  assert.strictEqual(pickS.id, 'e',
    'manual falhada nao e sobrescrita; opt-out/cooldown fora');
  pickS = F.smartPick(rankS, [
    { id: 'e', profile: 'p1', state: 'paused',
      smart: true, title: 'E' },
  ], { profileId: 'p1', now: nowS });
  assert.deepStrictEqual(
    { id: pickS.id, resume: pickS.resume },
    { id: 'e', resume: true },
    'pausada inteligente retoma antes do topo');
  pickS = F.smartPick(rankS, [
    { id: 'e', profile: 'p1', state: 'paused',
      smart: true, userPaused: true, title: 'E' },
    { id: 'a', profile: 'p1', state: 'done', smart: true },
    { id: 'b', profile: 'p1', state: 'done', smart: true },
  ], { profileId: 'p1', now: nowS });
  assert.strictEqual(pickS, null,
    'pausa do usuario nao retoma sozinha');
  pickS = F.smartPick(rankS, [
    { id: 'a', profile: 'p2', state: 'done' },
  ], { profileId: 'p1', now: nowS });
  assert.strictEqual(pickS.id, 'a',
    'entrada de outro perfil nao bloqueia este perfil');
  /* Infantil: so faixa permitida entra na fila. */
  const kidsS = { id: 'pk', kids: true, kidsMaxAge: 12 };
  const rankKids = F.smartRank({
    adulto: { c: 9, at: nowS,
      song: { id: 'adulto', genres: ['Rock'] } },
    infantil: { c: 5, at: nowS,
      song: { id: 'infantil', genres: ['Kids'] } },
  }, nowS);
  pickS = F.smartPick(rankKids, [],
    { profileId: 'pk', profile: kidsS, now: nowS });
  assert.strictEqual(pickS.id, 'infantil');
  /* Despejo: so inteligente pronta do perfil, menos
     ouvida primeiro; manual/outro perfil/protegida ficam. */
  const MBs = 1024 * 1024;
  const entriesS = [
    { id: 'manual', profile: 'p1', state: 'done',
      size: 900 * MBs },
    { id: 'outro', profile: 'p2', state: 'done',
      smart: true, size: 900 * MBs },
    { id: 's1', profile: 'p1', state: 'done',
      smart: true, size: 300 * MBs, smartAt: 1 },
    { id: 's2', profile: 'p1', state: 'done',
      smart: true, size: 300 * MBs, smartAt: 2 },
    { id: 's3', profile: 'p1', state: 'done',
      smart: true, size: 300 * MBs, smartAt: 3 },
    { id: 'baixando', profile: 'p1', state: 'downloading',
      smart: true, size: 0 },
  ];
  const rankEvict = F.smartRank({
    s3: { c: 20, at: nowS, song: { id: 's3' } },
    s2: { c: 5, at: nowS, song: { id: 's2' } },
    s1: { c: 1, at: nowS - 30 * dayS, song: { id: 's1' } },
  }, nowS);
  let planS = F.smartEvictPlan(entriesS, rankEvict,
    { profileId: 'p1', protectIds: ['s3'] });
  assert.deepStrictEqual(planS.evict.map(e => e.id),
    ['s1', 's2'], 'teto de bytes despeja menos ouvidas');
  assert.ok(planS.bytes <= F.SMART_DL_CAP_BYTES);
  planS = F.smartEvictPlan(entriesS, rankEvict,
    { profileId: 'p1', maxCount: 2,
      capBytes: 4096 * MBs, protectIds: [] });
  assert.deepStrictEqual(planS.evict.map(e => e.id),
    ['s1'], 'teto de contagem despeja so o excedente');
  /* Portoes da fila silenciosa. */
  assert.deepStrictEqual(F.smartGate({ enabled: true }),
    { ok: true, reason: '' });
  assert.strictEqual(F.smartGate({}).reason, 'off');
  assert.strictEqual(F.smartGate(
    { enabled: true, hidden: true }).reason, 'hidden');
  assert.strictEqual(F.smartGate(
    { enabled: true, weak: true }).reason, 'weak');
  assert.strictEqual(F.smartGate(
    { enabled: true, offline: true }).reason, 'offline');
  assert.strictEqual(F.smartGate(
    { enabled: true, streamLoading: true }).reason,
    'stream-loading');
  assert.strictEqual(F.smartGate(
    { enabled: true, videoLoading: true }).reason,
    'video-loading');
  assert.strictEqual(F.smartGate(
    { enabled: true, saveData: true }).reason, 'save-data');
  assert.strictEqual(F.smartGate(
    { enabled: true, batteryLow: true }).reason, 'battery');
  assert.strictEqual(F.smartGate(
    { enabled: true, anon: true }).reason, 'anon');
  /* Audio estavel + portao do clipe. */
  assert.strictEqual(F.audioStable(
    { playing: true, readyState: 3, bufferedAhead: 1 }),
    false, 'buffer curto nao e estavel');
  assert.strictEqual(F.audioStable(
    { playing: true, readyState: 3, bufferedAhead: 9 }),
    true);
  assert.strictEqual(F.audioStable(
    { playing: true, readyState: 3, bufferedAhead: 0,
      local: true }), true, 'local estavel na hora');
  assert.strictEqual(F.audioStable(
    { playing: false, readyState: 4, bufferedAhead: 99 }),
    false);
  assert.strictEqual(F.audioStable(
    { pausedLoaded: true }), true);
  assert.strictEqual(F.clipPreloadGate(
    { minimized: true }).reason, 'minimized');
  assert.strictEqual(F.clipPreloadGate(
    { hidden: true, explicit: true }).reason, 'hidden');
  assert.strictEqual(F.clipPreloadGate(
    { weak: true }).reason, 'weak');
  assert.strictEqual(F.clipPreloadGate(
    { weak: true, explicit: true }).ok, true,
    'clipe explicito passa na internet fraca');
  assert.strictEqual(F.clipPreloadGate(
    { memoryLow: true }).reason, 'memory');
  assert.strictEqual(F.clipPreloadGate({}).ok, true);
  /* Infantil local: so proprio perfil + permitido. */
  const kidsProfS = { id: 'pk', kids: true, kidsMaxAge: 12 };
  const ownKids = { id: 'k1', profile: 'pk', state: 'done',
    genres: ['Kids'] };
  assert.strictEqual(F.downloadVisible(ownKids, 'music',
    kidsProfS, 'pa'), true,
    'musica infantil do proprio perfil aparece');
  assert.strictEqual(F.downloadVisible(
    Object.assign({}, ownKids, { genres: ['Rock'] }),
    'music', kidsProfS, 'pa'), false,
    'sem sinal seguro nao entra no infantil');
  assert.strictEqual(F.downloadVisible(
    Object.assign({}, ownKids, { explicit: true }),
    'music', kidsProfS, 'pa'), false);
  assert.strictEqual(F.downloadVisible(
    Object.assign({}, ownKids, { profile: 'pa' }),
    'music', kidsProfS, 'pa'), false,
    'musica de outro perfil nao vaza pro infantil');
  assert.strictEqual(F.downloadVisible(
    { id: 'k2', state: 'done', genres: ['Kids'] },
    'music', kidsProfS, 'pk'), false,
    'legada sem dono nao entra no infantil');
  assert.strictEqual(F.downloadVisible(ownKids, 'music',
    { id: 'pa' }, 'pa'), false,
    'download do infantil nao aparece no adulto');
  /* Gatilho >4: 4 plays nao baixa, 5a ouvida baixa;
     recentes de 1 play nao bloqueiam a repetida. */
  assert.strictEqual(F.SMART_DL_REPEAT_MIN, 5);
  assert.strictEqual(F.smartRepeatEligible({ c: 4 }),
    false);
  assert.strictEqual(F.smartRepeatEligible({ c: 5 }),
    true);
  assert.strictEqual(F.smartPick(F.smartRank({
    quase: { c: 4, at: nowS, song: { id: 'quase' } },
  }, nowS), [], { profileId: 'p1', now: nowS }), null,
    '4 plays nao entra na fila automatica');
  const muitosRecentes = {};
  for (let i = 0; i < 60; i++)
    muitosRecentes['r' + i] = { c: 1, at: nowS,
      song: { id: 'r' + i } };
  muitosRecentes.repetida = { c: 5,
    at: nowS - 30 * dayS, song: { id: 'repetida' } };
  assert.strictEqual(F.smartPick(
    F.smartRank(muitosRecentes, nowS), [],
    { profileId: 'p1', now: nowS }).id, 'repetida',
    'topo e so de quem ouviu 5+ vezes');
  /* Tocando agora nao baixa em paralelo consigo. */
  assert.strictEqual(F.smartPick(rankS, [],
    { profileId: 'p1', now: nowS,
      excludeId: 'a' }).id, 'b',
    'excludeId pula a faixa tocando');
  /* Contagem anti skip-spam (30s). */
  assert.strictEqual(F.smartPlayCounted(
    { c: 3, countedAt: nowS }, nowS + 5000), false);
  assert.strictEqual(F.smartPlayCounted(
    { c: 3, countedAt: nowS }, nowS + 30000), true);
  assert.strictEqual(F.smartPlayCounted(
    { c: 3 }, nowS), true, 'legado sem countedAt conta');
  /* Qualidade eficiente: confiavel + ~128 primeiro,
     pesada/leve depois, emergencia fora do corte de 4,
     pre-cache/offline nao sao fonte. */
  const ordemAudio = F.smartAudioOrder([
    { url: 'https://x/1', source: 'VISIONOS',
      label: 'local/VISIONOS/251', itag: 251,
      bitrateKbps: 160 },
    { url: 'https://x/2', source: 'VISIONOS',
      label: 'local/VISIONOS/140', itag: 140,
      bitrateKbps: 128 },
    { url: 'https://x/3', source: 'VISIONOS',
      label: 'local/VISIONOS/249', itag: 249,
      bitrateKbps: 50 },
    { url: 'https://x/4', source: 'INVIDIOUS',
      label: 'invidious-proxy/140', itag: 140,
      bitrateKbps: 128 },
    { url: 'https://x/5', source: 'IOS',
      label: 'local/IOS/140', itag: 140,
      bitrateKbps: 128 },
    { url: 'file:///cache.m4a', precache: true,
      label: 'pre-cache' },
    { url: 'https://x/6', source: 'VISIONOS',
      label: 'local/VISIONOS/140', itag: 140,
      bitrateKbps: 128 },
  ]);
  assert.deepStrictEqual(ordemAudio.map(c => c.url),
    ['https://x/2', 'https://x/1', 'https://x/3',
      'https://x/4'],
    '128 confiavel primeiro, teto de 4 tentativas');
  assert.strictEqual(F.smartAudioKbps({ itag: 140 }), 128);
  assert.strictEqual(F.smartAudioKbps(
    { bitrate: 128000 }), 128);
  /* Espaco: teto encolhe com disco apertado, sem dado
     nao trava, manual nunca entra na conta. */
  assert.strictEqual(F.smartCapBytes({}),
    F.SMART_DL_CAP_BYTES);
  assert.strictEqual(F.smartCapBytes({
    freeBytes: 100 * MBs, smartBytes: 0 }), 0,
    'disco no fim zera o teto do automatico');
  assert.strictEqual(F.smartCapBytes({
    freeBytes: 600 * MBs, smartBytes: 300 * MBs }),
    388 * MBs, 'reserva de 512 MB preservada');
  assert.strictEqual(F.smartDiskTight(
    { freeBytes: 100 * MBs }), true);
  assert.strictEqual(F.smartDiskTight({}), false);
  planS = F.smartEvictPlan(entriesS, rankEvict,
    { profileId: 'p1', capBytes: 0,
      protectIds: ['s3'] });
  assert.deepStrictEqual(planS.evict.map(e => e.id),
    ['s1', 's2'],
    'pressao de disco despeja so automatico, manual fica');
  assert.strictEqual(F.smartGate(
    { enabled: true, metered: true }).reason, 'metered');
  assert.strictEqual(F.smartGate(
    { enabled: true, lowDisk: true }).reason, 'low-disk');
  /* Resumo dos automaticos isolado por perfil/infantil. */
  const sumSmart = F.downloadsSummary({ music: [
    { id: 'm1', profile: 'p1', state: 'done',
      smart: true, size: 100 },
    { id: 'm2', profile: 'p1', state: 'done', size: 50 },
    { id: 'm3', profile: 'p2', state: 'done',
      smart: true, size: 999 },
  ], movie: [] }, { id: 'p1' }, 'p1');
  assert.deepStrictEqual(sumSmart.smart,
    { count: 1, bytes: 100 },
    'selo/conta automatica so do proprio perfil');
  /* Ligacao app/main (sem DOM/Electron). */
  const fsS = require('fs');
  const appS = fsS.readFileSync(__dirname + '/app.js',
    'utf8');
  const mainS = fsS.readFileSync(__dirname + '/main.js',
    'utf8');
  ['smartDlKey()', "'Download inteligente'",
   'scheduleSmartDownloads', 'abortSmartDownloads',
   'recordSmartPlay(s)', 'smart: true', 'silent: true',
   'localCandidate', 'removeBrokenLocal',
   'localOnly: !clipPref && !onlyClips',
   'scheduleClipAfterAudio(s, gen)',
   'prewarmClip', 'clipPrewarmEl',
   'Promove a manual sem baixar de novo',
   'dl-auto-badge', 'Automático', 'Automáticos',
   'data-smart', 'smartAudioOrder', 'downloadFromPrecache',
   'diskFree', 'refreshSmartDisk', 'smartPlayCounted',
   'SMART_DL_REPEAT_MIN', 'excludeId: playingId',
  ].forEach(needle => assert.ok(appS.includes(needle),
    'app liga ' + needle));
  assert.ok(!appS.includes('detectClip(next)'),
    'crossfade nao detecta clipe antes do audio');
  assert.ok(!appS.includes('dataset.url'),
    'URL assinada nao vai pra dataset');
  assert.ok(mainS.includes('silent: !!job.silent'),
    'main aceita job silencioso');
  assert.ok(mainS.includes(
    'if (!job.silent && Notification.isSupported())'),
    'inteligente sem notificacao do sistema');
  assert.ok(mainS.includes('download-from-precache')
    && mainS.includes('disk-free'),
    'main promove pre-cache e mede disco');
  const preS = fsS.readFileSync(
    __dirname + '/preload.js', 'utf8');
  assert.ok(preS.includes('downloadFromPrecache')
    && preS.includes('diskFree'),
    'preload expoe pre-cache/disco');
  const cssS = fsS.readFileSync(
    __dirname + '/style.css', 'utf8');
  assert.ok(cssS.includes('.dl-auto-badge'),
    'css do selo Automatico');
}


/* Atualizacao do PC sem .part orfao em Downloads: cancelar
   ou fechar no meio deixava LilHub-PC-*.part la e a barra do
   sistema (Prism/Hyprland) mostrava download eterno. */
{
  /* Limpeza de legado so pega parcial do proprio Droppi. */
  assert.strictEqual(
    F.isStaleUpdatePart('LilHub-PC-Linux.tar.gz.part'), true);
  assert.strictEqual(
    F.isStaleUpdatePart('LilHub-PC-Windows.zip.part'), true);
  assert.strictEqual(F.isStaleUpdatePart(
    'LilHub-PC-Linux.tar.gz.lilhub-tmp-123-456'), true);
  assert.strictEqual(
    F.isStaleUpdatePart('Droppi-PC-Linux.tar.gz'), false,
    'arquivo final conferido nao e resto');
  assert.strictEqual(
    F.isStaleUpdatePart('outro-programa.tar.gz.part'), false,
    '.part de outro programa nao e apagado');
  assert.strictEqual(F.isStaleUpdatePart('filme.mp4.part'),
    false);
  assert.strictEqual(F.isStaleUpdatePart(''), false);
  assert.strictEqual(F.isStaleUpdatePart(null), false);

  const fsU = require('fs');
  const mainU = fsU.readFileSync(__dirname + '/main.js',
    'utf8');
  const appU = fsU.readFileSync(__dirname + '/app.js',
    'utf8');
  const preU = fsU.readFileSync(__dirname + '/preload.js',
    'utf8');
  /* Parcial nasce no temp do app, nunca em Downloads; so o
     final conferido e entregue em Downloads (comando manual
     do Linux continua achando o tar la). */
  assert.ok(mainU.includes(
    "path.join(app.getPath('temp'), 'lil-hub-update')"),
    'staging da atualizacao no temp');
  assert.ok(mainU.includes(
    'await downloadOne(asset.url, staged,'),
    'download escreve no staging, nao em Downloads');
  assert.ok(!mainU.includes(
    'await downloadOne(asset.url, dest,'),
    'download nao escreve direto em Downloads');
  assert.ok(mainU.includes('moveVerifiedUpdate(staged, dest)'),
    'final conferido entregue em Downloads');
  assert.ok(F.linuxInstallCommand().includes(
    '$HOME/Downloads/Droppi-PC-Linux.tar.gz'),
    'comando manual segue apontando pra Downloads');
  /* Limpeza na abertura e antes de baixar, cancelamento de
     verdade e barra que some ao terminar. */
  assert.ok((mainU.match(/cleanStaleUpdateParts\(\)/g)
    || []).length >= 3,
    'limpeza definida, na abertura e antes de baixar');
  assert.ok(mainU.includes('isStaleUpdatePart(name)'),
    'limpeza usa o predicado so-do-Lil-Hub');
  assert.ok(mainU.includes("handle('update-cancel'"),
    'IPC de cancelar download');
  assert.ok(mainU.includes('signal: updateAbort.signal'),
    'download da atualizacao abortavel');
  assert.ok(mainU.includes('cancelledDownload: true'),
    'cancelamento distinguido do Agora nao');
  assert.ok(preU.includes('updateCancel'),
    'preload expoe cancelar');
  assert.ok(appU.includes('clearUpdateBar')
    && appU.includes("bar.classList.remove('on')"),
    'barra de progresso some ao terminar');
  assert.ok(appU.includes("'Cancelar download'")
    && appU.includes('window.lilhub.updateCancel()'),
    'botao cancela durante o download');
  assert.ok(appU.includes('r.cancelledDownload'),
    'tela trata download cancelado');
}

/* Busca de album pelo nome: apostrofo nao separa palavra,
   famoso primeiro entre homonimos, nenhum some por titulo. */
{
  assert.strictEqual(F.albumTitleKey("Man’s Best Friend"),
    'mans best friend');
  assert.strictEqual(F.albumTitleKey("Man's Best Friend"),
    F.albumTitleKey('mans best friend'));
  const albums = [
    { browseId: 'MPREsingle', title: 'Mans Best Friend',
      subtitle: 'Single • Marsbound • 2026' },
    { browseId: 'MPREsabrina', title: 'Man’s Best Friend',
      subtitle: 'Álbum • Sabrina Carpenter • 2025' },
    { browseId: 'MPREmarquee', title: 'Man’s Best Friend',
      subtitle: 'Álbum • Marquee Shift • 2026' },
    { browseId: 'MPREsabrina', title: 'Man’s Best Friend',
      subtitle: 'Álbum • Sabrina Carpenter • 2025' },
  ];
  const songs = [{ artist: 'Sabrina Carpenter',
    album: 'Man’s Best Friend', albumId: 'MPREsabrina' }];
  const sorted = F.sortAlbumsForSearch(albums,
    'mans best friend', songs);
  assert.strictEqual(sorted.length, 3,
    'homonimos ficam, browseId repetido sai');
  assert.strictEqual(sorted[0].browseId, 'MPREsabrina',
    'Sabrina primeiro');
  assert.strictEqual(sorted[1].browseId, 'MPREmarquee',
    'album homonimo antes do single');
  assert.strictEqual(F.exactAlbumForSearch(albums,
    'mans best friend', songs).browseId, 'MPREsabrina');
  const ytmT = require('./ytm');
  assert.strictEqual(ytmT.searchContinuation(
    { a: [{ nextContinuationData: { continuation: 'tok' } }] }),
    'tok');
  assert.strictEqual(ytmT.mergeAlbums(
    [{ browseId: 'a' }], [{ browseId: 'a' },
    { browseId: 'b' }], 40).length, 2);
  const appA = require('fs').readFileSync(
    __dirname + '/app.js', 'utf8');
  assert.ok(appA.includes('ytmAlbums(q, 40)'),
    'busca pede lista maior de albuns');
  assert.ok(appA.includes('suggestSeq++;'),
    'enviar invalida sugestao pendente');
}

/* Trava de entrada do carregamento central: com as 7
   barras na tela, clique/toque/tecla nao causa acao atras
   dela no PC nem no Android (TV/celular/Segura, mesmo
   MainActivity); Voltar/Escape e volume seguem seguros. */
{
  const fsL = require('fs');
  const appL = fsL.readFileSync(__dirname + '/app.js', 'utf8');
  const htmlL = fsL.readFileSync(
    __dirname + '/index.html', 'utf8');
  const mainL = fsL.readFileSync(__dirname
    + '/../src/com/lilgoat/jammifytv/MainActivity.java',
    'utf8');
  /* PC: guarda em captura registrada antes das outras,
     Escape/volume liberados, teto anti-trava de 35s. */
  assert.ok(appL.includes('function bindCentralLoadingGuard()'),
    'PC tem guarda do carregamento central');
  assert.ok(appL.indexOf('bindCentralLoadingGuard();')
      < appL.indexOf("bindViewScrollGuard($('#view'))"),
    'guarda do carregamento registra primeiro no bindEvents');
  assert.ok(appL.includes("{ capture: true, passive: false }"),
    'pointer/touch/wheel barrados em captura');
  assert.ok(appL.includes("e.key === 'Escape'")
      && appL.includes("'AudioVolumeUp'"),
    'Escape e volume liberados no PC');
  assert.ok(appL.includes('CENTRAL_LOADING_MAX_MS = 35000'),
    'teto anti-trava de 35s no PC');
  assert.ok(appL.includes('musicShown = true')
      && appL.includes('bufferingShown = !!on'),
    'estado dos dois loaders centrais alimenta a trava');
  /* music-loading fora do #player, senao nunca aparece
     (nem trava) com o player de video fechado. */
  assert.ok(htmlL.indexOf('id="music-loading"')
      > htmlL.indexOf('id="nowplaying"'),
    'music-loading fora do player escondido');
  /* Android: dispatch barra toque/tecla/movimento, Voltar
     e volume liberados, host consome toque sem foco. */
  assert.ok(mainL.includes('if (loadingSwallowTouch(e)) return true;'),
    'Android barra gesto no dispatchTouchEvent');
  assert.ok(mainL.includes('if (loadingSwallowKey(e)) return true;'),
    'Android barra tecla no dispatchKeyEvent');
  assert.ok(mainL.includes('if (loadingBlocksInput()) return true;'),
    'Android barra rolagem/hover no dispatchGenericMotionEvent');
  assert.ok(mainL.includes('KeyEvent.KEYCODE_BACK')
      && mainL.includes('KeyEvent.KEYCODE_VOLUME_MUTE'),
    'Voltar e volume liberados no Android');
  assert.ok(mainL.includes('loadingHost.setClickable(false)'),
    'host do carregamento nao come toque fora do player');
  /* Trava so no player em tela cheia (28/12), Android e PC. */
  assert.ok(mainL.includes('boolean fullscreenPlayerOpen()')
      && mainL.includes('&& fullscreenPlayerOpen();'),
    'Android: loading so trava no player em tela cheia');
  assert.ok(appL.includes('function fullscreenPlayerOpen()')
      && appL.includes('&& fullscreenPlayerOpen();'),
    'PC: loading so trava no player em tela cheia');
  assert.ok(mainL.includes('loadingInputTurnedOn();'),
    'gesto/tecla ja apertado entra na trava ao aparecer');
}

/* Modo TV do PC (tv-mode.js): foco espacial entre cards/
   menus/player, Enter/OK, Voltar de controle, midia e
   gamepad, sem quebrar mouse/digitacao. Logica pura em
   Node + fiacao (script depois do app.js, foco visivel
   so com body.tv-mode). */
{
  const TV = require('./tv-mode');
  const fsTv = require('fs');
  const R = (left, top, w, h) => ({ left, top,
    right: left + w, bottom: top + h });
  /* Grade 3x3 de cards: seta anda na fileira/coluna. */
  const grid = [];
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 3; x++)
      grid.push(R(300 + x * 180, 100 + y * 260, 158, 240));
  assert.strictEqual(TV.pickNext(grid, grid[0], 'right', 0),
    1, 'TV: direita anda na fileira');
  assert.strictEqual(TV.pickNext(grid, grid[0], 'down', 0),
    3, 'TV: baixo desce na mesma coluna');
  assert.strictEqual(TV.pickNext(grid, grid[4], 'up', 4),
    1, 'TV: cima sobe na mesma coluna');
  assert.strictEqual(TV.pickNext(grid, grid[4], 'left', 4),
    3, 'TV: esquerda anda na fileira');
  assert.strictEqual(TV.pickNext(grid, grid[2], 'right', 2),
    -1, 'TV: borda direita nao da a volta');
  assert.strictEqual(TV.pickNext(grid, grid[6], 'down', 6),
    -1, 'TV: borda de baixo nao da a volta');
  /* Sidebar -> conteudo: direita sai do menu pro card
     alinhado, nao pro botao do topo. */
  const nav = R(14, 300, 190, 46);
  const mixed = [nav, R(1150, 10, 40, 40),
    R(300, 280, 158, 240), R(300, 560, 158, 240)];
  assert.strictEqual(TV.pickNext(mixed, nav, 'right', 0),
    2, 'TV: menu pra direita cai no card alinhado');
  assert.strictEqual(
    TV.pickNext(mixed, mixed[2], 'left', 2), 0,
    'TV: card pra esquerda volta pro menu');
  /* Player: fileira de controles, cima vai pro seek,
     baixo volta pro controle alinhado. */
  const seek = R(90, 760, 1000, 24);
  const ctls = [seek, R(90, 800, 64, 44), R(164, 800, 64, 44),
    R(238, 800, 64, 44), R(1100, 800, 64, 44)];
  assert.strictEqual(TV.pickNext(ctls, ctls[2], 'up', 2),
    0, 'TV: controle pra cima cai no seek');
  /* Seek largo: pelo centro cai no controle mais perto
     dele; voltar pro play de onde subiu e a memoria de
     retorno do move() (seta contraria). */
  assert.strictEqual(TV.pickNext(ctls, seek, 'down', 0),
    3, 'TV: seek pra baixo cai perto do centro dele');
  assert.strictEqual(TV.pickNext(ctls, ctls[3], 'right', 3),
    4, 'TV: direita atravessa o espaco do player');
  /* Teclas: setas, OK, Voltar de controle, midia, F9. */
  assert.strictEqual(TV.keyAction('ArrowDown'), 'down');
  assert.strictEqual(TV.keyAction('Enter'), 'ok');
  assert.strictEqual(TV.keyAction('Escape'), 'back');
  assert.strictEqual(TV.keyAction('BrowserBack'), 'backSoft');
  assert.strictEqual(TV.keyAction('Backspace'), 'backSoft');
  assert.strictEqual(TV.keyAction('MediaPlayPause'),
    'playpause');
  assert.strictEqual(TV.keyAction('MediaTrackNext'), 'next');
  assert.strictEqual(TV.keyAction('F9'), 'toggle');
  assert.strictEqual(TV.keyAction('a'), null,
    'TV: letra nao e comando');
  assert.strictEqual(TV.keyAction('AudioVolumeUp'), null,
    'TV: volume e do sistema');
  /* Gamepad padrao + analogico com zona morta. */
  assert.strictEqual(TV.PAD_BUTTONS[0], 'okSoft');
  assert.strictEqual(TV.PAD_BUTTONS[1], 'backSoft');
  assert.strictEqual(TV.PAD_BUTTONS[12], 'up');
  assert.strictEqual(TV.PAD_BUTTONS[15], 'right');
  assert.strictEqual(TV.stickAction(0.9, 0.1), 'right');
  assert.strictEqual(TV.stickAction(0.1, -0.9), 'up');
  assert.strictEqual(TV.stickAction(0.2, 0.2), null,
    'TV: analogico parado nao navega');
  /* Preferencia: auto liga na seta, off so no F9, midia
     e Voltar nao ligam o modo sozinhos. */
  assert.strictEqual(TV.cleanPref('on'), 'on');
  assert.strictEqual(TV.cleanPref('lixo'), 'auto');
  assert.ok(TV.autoActivates('auto', 'down'));
  assert.ok(!TV.autoActivates('off', 'down'));
  assert.ok(!TV.autoActivates('auto', 'playpause'));
  assert.ok(!TV.autoActivates('auto', 'backSoft'));
  /* Fiacao: modulo depois do app.js (ganha do seek por
     seta em captura, perde da guarda de carregamento),
     foco forte so no modo TV, cursor some parado. */
  const idxTv = fsTv.readFileSync(
    __dirname + '/index.html', 'utf8');
  assert.ok(idxTv.indexOf('src="tv-mode.js"')
      > idxTv.indexOf('src="app.js"'),
    'TV: tv-mode.js carrega depois do app.js');
  const cssTv = fsTv.readFileSync(
    __dirname + '/style.css', 'utf8');
  assert.ok(cssTv.includes('body.tv-mode :focus'),
    'TV: foco visivel forte no modo TV');
  assert.ok(cssTv.includes('body.tv-mode.tv-cursor-hidden'),
    'TV: cursor some com o controle parado');
  assert.ok(cssTv.includes(
    'body.tv-mode .card:focus .poster-wrap'),
    'TV: card focado destaca a capa');
  const srcTv = fsTv.readFileSync(
    __dirname + '/tv-mode.js', 'utf8');
  assert.ok(srcTv.includes("addEventListener('keydown'")
      && srcTv.includes('}, true);'),
    'TV: teclas em captura');
  assert.ok(srcTv.includes('gamepadconnected'),
    'TV: gamepad ouvido ao conectar');
  assert.ok(srcTv.includes('lilhub_tv_mode_pref'),
    'TV: preferencia gravada');
  assert.ok(srcTv.includes('OPPOSITE[dir] === lastDir'),
    'TV: seta contraria volta pro elemento anterior');
}

// Watch Party: transporte Loopback + adapter HTTP (mock).
// Sem rede: hub em memoria e fetch injetado.
(async () => {
  const WPT = require('./watch-party-transport');
  const hub = WPT.createLoopbackHub();
  const host = WPT.createLoopbackTransport(hub);
  const guest = WPT.createLoopbackTransport(hub);
  const seen = { states: [], chats: [], closed: [] };
  guest.onState(s => seen.states.push(s));
  guest.onChat(m => seen.chats.push(m));
  guest.onClosed(c => seen.closed.push(c));
  const dirty = { descriptor: { kind: 'movie',
      mediaId: 'tt123', title: 'Filme', season: 9,
      episode: 9, posterUrl: 'https://img.exemplo/c.jpg?token=x',
      url: 'https://stream.exemplo/x', token: 'segredo' },
    positionMs: 1000, playing: true, revision: 1,
    generation: 1, updatedAtMs: Date.now(),
    email: 'alguem@exemplo.com' };
  const created = await host.createRoom(
    { nickname: 'Host', state: dirty });
  assert.ok(created.code.length === 6, 'WP: codigo de 6');
  assert.strictEqual(created.state.descriptor.season, 0,
    'WP: filme zera temporada');
  assert.ok(!JSON.stringify(created).includes('segredo')
      && !JSON.stringify(created).includes('@exemplo'),
    'WP: token/e-mail nao atravessam');
  const joined = await guest.joinRoom(
    created.code.toLowerCase(), { nickname: 'Guest' });
  assert.strictEqual(joined.role, 'GUEST');
  assert.strictEqual(joined.participants.length, 2);
  assert.strictEqual(await host.sendState(
    Object.assign({}, dirty, { revision: 1,
      positionMs: 9000 })), false,
    'WP: revision velha nao atravessa (anti-eco)');
  assert.strictEqual(await host.sendState(
    Object.assign({}, dirty, { revision: 2,
      positionMs: 5000, playing: false })), true);
  await assert.rejects(
    guest.sendState(Object.assign({}, dirty,
      { revision: 3 })),
    e => e.code === 'not-host',
    'WP: convidado nao publica estado');
  await guest.sendChat('Bora');
  await assert.rejects(guest.sendChat('ve https://x'),
    e => e.code === 'invalid-chat',
    'WP: chat com URL nao atravessa');
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(seen.states.length, 1);
  assert.strictEqual(seen.states[0].positionMs, 5000);
  assert.deepStrictEqual(seen.chats.map(m => m.text),
    ['Bora']);
  await host.leave();
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(seen.closed.length, 1,
    'WP: host saiu, sala fecha pro convidado');
  assert.strictEqual(guest.code(), '');
  // Adapter HTTP pronto (mock): chave da sala so no
  // cabecalho, nunca na URL; sem baseUrl valida, Loopback.
  const calls = [];
  const http = WPT.createHttpTransport({
    baseUrl: 'https://salas.exemplo.com',
    pollMs: 500,
    fetchFn: async (url, opts) => {
      calls.push({ url, headers: opts.headers });
      const data = url.endsWith('/v1/rooms')
        ? { code: 'ABC234', role: 'HOST',
            participantKey: 'chave-da-sala',
            state: dirty,
            participants: [{ nickname: 'Host',
              role: 'HOST' }],
            serverNowMs: Date.now() }
        : { ok: true, serverNowMs: Date.now() };
      return { ok: true, status: 200,
        json: async () => data };
    } });
  await http.createRoom({ nickname: 'Host', state: dirty });
  await http.sendState(Object.assign({}, dirty,
    { revision: 2 }));
  await http.leave();
  assert.ok(calls.every(c => !c.url.includes('chave-da-sala')),
    'WP HTTP: chave nunca na URL');
  assert.ok(calls.slice(1).every(c =>
    c.headers['x-party-participant'] === 'chave-da-sala'),
    'WP HTTP: chave so no cabecalho');
  assert.strictEqual(WPT.createTransport({}).kind,
    'loopback', 'WP: sem endpoint, Loopback local');
  assert.strictEqual(WPT.validBaseUrl('http://exemplo.com'),
    '', 'WP: endpoint publico exige https');
  const idxWp = require('fs').readFileSync(
    __dirname + '/index.html', 'utf8');
  assert.ok(idxWp.indexOf('src="watch-party.js"')
      < idxWp.indexOf('src="watch-party-transport.js"')
    && idxWp.indexOf('src="watch-party-transport.js"')
      < idxWp.indexOf('src="app.js"'),
    'WP: nucleo e transporte carregam antes do app.js');
})().catch(e => { console.error(e); process.exit(1); });

// Watch Party: cliente WebSocket (mock, sem rede),
// alinhado ao backend real (workers/watch-party/):
// POST /api/wp/rooms {allowGuestPause, media, playback}
// -> {code, hostToken, hostPeerId, wsPath, revision,
// serverNowMs}; socket com join (hostToken so do host,
// so em memoria), snapshot media/playback/participants,
// sync/setMedia/setAllowGuestPause/lock/kick, chat com
// seq, ping/pong, kicked/closed/error, reconexao com
// backoff limitado e saida limpa.
(async () => {
  const WPWS = require('./watch-party-ws');
  const WPT2 = require('./watch-party-transport');
  const tick = ms => new Promise(r => setTimeout(r, ms));
  class FakeWs {
    constructor(url) {
      this.url = url;
      this.listeners = {};
      this.sent = [];
      this.readyState = 0;
      FakeWs.instances.push(this);
    }
    addEventListener(name, fn) {
      (this.listeners[name] = this.listeners[name] || [])
        .push(fn);
    }
    emit(name, ev) {
      (this.listeners[name] || []).slice()
        .forEach(fn => fn(ev || {}));
    }
    open() { this.readyState = 1; this.emit('open'); }
    message(obj) {
      this.emit('message', { data: JSON.stringify(obj) });
    }
    send(data) { this.sent.push(JSON.parse(data)); }
    close(code) {
      this.readyState = 3;
      this.closedWith = code || 1000;
      this.emit('close', { code: code || 1000 });
    }
  }
  FakeWs.instances = [];
  const dirtyWs = { descriptor: { kind: 'movie',
      mediaId: 'tt123', title: 'Filme', season: 9,
      episode: 9, posterUrl: 'https://img.exemplo/c.jpg',
      url: 'https://stream.exemplo/x', token: 'segredo' },
    positionMs: 1000, playing: true, revision: 1,
    generation: 1, updatedAtMs: Date.now(),
    email: 'alguem@exemplo.com' };
  const mediaWs = { kind: 'movie', mediaId: 'tt123',
    title: 'Filme', posterUrl: 'https://img.exemplo/c.jpg',
    season: 0, episode: 0 };
  const snapshot = (revision, over) => Object.assign({
    code: 'ABC234', revision, hostPeerId: 'p_host1',
    hostOnline: true, allowGuestPause: false,
    locked: false, media: Object.assign({}, mediaWs),
    playback: { playing: true,
      positionMs: revision * 1000,
      updatedAtMs: Date.now() + 5000 },
    participants: [
      { peerId: 'p_host1', displayName: 'Host',
        role: 'host' },
      { peerId: 'p_guest1', displayName: 'Guest',
        role: 'guest' }],
    serverNowMs: Date.now() + 5000,
  }, over || {});
  const wsOpts = { baseUrl: 'https://salas.exemplo.com',
    WebSocketCtor: FakeWs, pingMs: 60000,
    welcomeTimeoutMs: 1000, reconnectBaseMs: 50,
    reconnectMaxMs: 100, randomFn: () => 0 };
  // Endpoint limpo: sem credencial/query, wss vira https,
  // http publico nao, localhost sim, sufixo nao duplica.
  assert.strictEqual(WPWS.validEndpoint(
    'https://user:pass@salas.exemplo.com'), '');
  assert.strictEqual(WPWS.validEndpoint(
    'https://salas.exemplo.com/?token=abc'), '');
  assert.strictEqual(WPWS.validEndpoint(
    'wss://salas.exemplo.com'), 'https://salas.exemplo.com');
  assert.strictEqual(WPWS.validEndpoint(
    'http://salas.exemplo.com'), '');
  assert.strictEqual(WPWS.validEndpoint(
    'http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.strictEqual(WPWS.validEndpoint(
    'https://salas.exemplo.com/api/wp/rooms'),
    'https://salas.exemplo.com');
  // Selecao: endpoint limpo = WebSocket, sem = Loopback,
  // http/loopback explicitos preservados.
  assert.strictEqual(WPT2.createTransport(
    Object.assign({}, wsOpts,
      { fetchFn: async () => ({}) })).kind, 'websocket');
  assert.strictEqual(WPT2.createTransport(
    Object.assign({}, wsOpts, { transport: 'loopback' })
    ).kind, 'loopback');
  assert.strictEqual(WPT2.createTransport(
    { baseUrl: 'https://salas.exemplo.com',
      transport: 'http' }).kind, 'http');
  assert.strictEqual(WPT2.createTransport({}).kind,
    'loopback', 'WP WS: sem endpoint, Loopback local');
  // Host: POST no formato real, join com hostToken so no
  // corpo, nunca na URL nem no retorno pra UI.
  const posts = [];
  const hostWs = WPWS.createWebSocketTransport(
    Object.assign({}, wsOpts, {
      fetchFn: async (url, opts) => {
        posts.push({ url, body: JSON.parse(opts.body) });
        return { ok: true, status: 201,
          json: async () => ({ code: 'ABC234',
            hostToken: 'token-do-host-123456',
            hostPeerId: 'p_host1',
            wsPath: '/api/wp/rooms/ABC234/ws',
            revision: 1,
            serverNowMs: Date.now() + 5000 }) };
      } }));
  const creating = hostWs.createRoom(
    { nickname: 'Host', state: dirtyWs });
  await tick(5);
  assert.strictEqual(posts.length, 1);
  assert.ok(posts[0].url.endsWith('/api/wp/rooms'));
  assert.deepStrictEqual(Object.keys(posts[0].body).sort(),
    ['allowGuestPause', 'media', 'playback'],
    'WP WS: POST so com campos do backend');
  assert.strictEqual(posts[0].body.media.mediaId, 'tt123');
  assert.strictEqual(posts[0].body.media.season, 0);
  assert.deepStrictEqual(posts[0].body.playback,
    { playing: true, intentPlaying: true,
      positionMs: 1000 });
  assert.ok(!JSON.stringify(posts[0].body)
      .includes('segredo')
    && !JSON.stringify(posts[0].body).includes('@exemplo')
    && !JSON.stringify(posts[0].body)
      .includes('stream.exemplo'),
    'WP WS: payload POST canonico sem segredo');
  const hostSock = FakeWs.instances[0];
  assert.strictEqual(hostSock.url,
    'wss://salas.exemplo.com/api/wp/rooms/ABC234/ws');
  assert.ok(!hostSock.url.includes('token-do-host'),
    'WP WS: hostToken nunca na URL do socket');
  hostSock.open();
  assert.deepStrictEqual(hostSock.sent[0],
    { type: 'join', displayName: 'Host',
      hostToken: 'token-do-host-123456' },
    'WP WS: join e a primeira mensagem, com hostToken');
  assert.strictEqual(hostSock.sent.length, 1,
    'WP WS: nada atravessa antes do joined');
  hostSock.message(Object.assign(
    { type: 'joined', peerId: 'p_host1', role: 'host',
      chat: [] }, snapshot(2)));
  const createdWs = await creating;
  assert.strictEqual(createdWs.code, 'ABC234');
  assert.strictEqual(createdWs.role, 'HOST');
  assert.ok(!JSON.stringify(createdWs)
      .includes('token-do-host'),
    'WP WS: hostToken nao volta pra UI');
  const ping = hostSock.sent.find(m => m.type === 'ping');
  assert.ok(ping && ping.clientNowMs > 0,
    'WP WS: ping apos o joined');
  hostSock.message({ type: 'pong',
    serverNowMs: Date.now() + 5000,
    clientNowMs: ping.clientNowMs });
  assert.ok(Math.abs(hostWs.clockOffsetMs() - 5000) < 1000,
    'WP WS: offset do ping/pong');
  // Host publica: mesmo conteudo vira sync; revision
  // repetida nao atravessa (anti-eco local).
  assert.strictEqual(await hostWs.sendState(
    Object.assign({}, dirtyWs, { revision: 2,
      positionMs: 5000, playing: false })), true);
  let frame = hostSock.sent[hostSock.sent.length - 1];
  assert.deepStrictEqual(frame,
    { type: 'sync', playing: false,
      intentPlaying: false, positionMs: 5000 },
    'WP WS: sendState do host vira sync');
  assert.strictEqual(await hostWs.sendState(
    Object.assign({}, dirtyWs, { revision: 2 })), false,
    'WP WS: revision repetida nao atravessa');
  // Troca de conteudo + regra de pausa do convidado.
  assert.strictEqual(await hostWs.sendState(
    { descriptor: { kind: 'series', mediaId: 'tt999',
        season: 1, episode: 2, title: 'Serie',
        posterUrl: '' },
      positionMs: 0, playing: true, revision: 3,
      generation: 1, updatedAtMs: Date.now(),
      allowGuestPause: true }), true);
  assert.deepStrictEqual(hostSock.sent.slice(-2), [
    { type: 'setAllowGuestPause', value: true },
    { type: 'setMedia',
      media: { kind: 'series', mediaId: 'tt999',
        title: 'Serie', posterUrl: '', season: 1,
        episode: 2 },
      playback: { playing: true, intentPlaying: true,
        positionMs: 0 } }],
    'WP WS: setAllowGuestPause + setMedia');
  assert.strictEqual(hostWs.allowGuestPause(), true);
  // Lock/kick do host (transporte pronto, UI nao expoe).
  await hostWs.setLocked(true);
  await hostWs.kickParticipant('p_guest1');
  assert.deepStrictEqual(hostSock.sent.slice(-2), [
    { type: 'lock', locked: true },
    { type: 'kick', peerId: 'p_guest1' }]);
  await hostWs.setLocked(false);
  // Poster http comum nao derruba a media no backend:
  // sai vazio no fio e nao vira setMedia repetido.
  assert.strictEqual(await hostWs.sendState(
    { descriptor: { kind: 'series', mediaId: 'tt888',
        season: 1, episode: 2, title: 'Serie',
        posterUrl: 'http://img.exemplo/x.jpg' },
      positionMs: 100, playing: true, revision: 4,
      generation: 1, updatedAtMs: Date.now(),
      allowGuestPause: true }), true);
  frame = hostSock.sent[hostSock.sent.length - 1];
  assert.strictEqual(frame.type, 'setMedia');
  assert.strictEqual(frame.media.posterUrl, '',
    'WP WS: poster http fora da allowlist sai vazio');
  assert.strictEqual(await hostWs.sendState(
    { descriptor: { kind: 'series', mediaId: 'tt888',
        season: 1, episode: 2, title: 'Serie',
        posterUrl: 'http://img.exemplo/x.jpg' },
      positionMs: 200, playing: true, revision: 5,
      generation: 1, updatedAtMs: Date.now(),
      allowGuestPause: true }), true);
  assert.strictEqual(
    hostSock.sent[hostSock.sent.length - 1].type, 'sync',
    'WP WS: media igual no fio vira sync');
  // Convidado: join sem token, joined traz snapshot e
  // buffer de chat; state repetido/velho e descartado.
  const guestWs = WPWS.createWebSocketTransport(
    Object.assign({}, wsOpts, {
      fetchFn: async () => { throw new Error('sem POST'); } }));
  const seenWs = { states: [], chats: [], errors: [],
    closed: [] };
  guestWs.onState(s => seenWs.states.push(s));
  guestWs.onChat(m => seenWs.chats.push(m));
  guestWs.onError(e => seenWs.errors.push(e));
  guestWs.onClosed(c => seenWs.closed.push(c));
  const joining = guestWs.joinRoom('abc234',
    { nickname: 'Guest' });
  await tick(5);
  let guestSock = FakeWs.instances[1];
  guestSock.open();
  assert.deepStrictEqual(guestSock.sent[0],
    { type: 'join', displayName: 'Guest' },
    'WP WS: convidado entra sem hostToken');
  guestSock.message(Object.assign(
    { type: 'joined', peerId: 'p_guest1', role: 'guest',
      chat: [{ type: 'chat', seq: 1, peerId: 'p_host1',
        displayName: 'Host', text: 'Bora',
        atMs: Date.now() + 5000,
        serverNowMs: Date.now() + 5000 }] },
    snapshot(5, { allowGuestPause: true })));
  const joinedWs = await joining;
  assert.strictEqual(joinedWs.role, 'GUEST');
  assert.strictEqual(joinedWs.participants.length, 2);
  assert.strictEqual(joinedWs.participants[0].nickname,
    'Host');
  assert.strictEqual(joinedWs.state.revision, 5);
  assert.strictEqual(joinedWs.state.generation, 1);
  assert.strictEqual(joinedWs.state.descriptor.mediaId,
    'tt123');
  assert.deepStrictEqual(joinedWs.chat.map(m => m.text),
    ['Bora'], 'WP WS: buffer de chat no joined');
  guestSock.message(Object.assign(
    { type: 'state', action: 'sync',
      actorPeerId: 'p_host1' },
    snapshot(5, { allowGuestPause: true })));
  guestSock.message(Object.assign(
    { type: 'state', action: 'pause',
      actorPeerId: 'p_host1' },
    snapshot(6, { allowGuestPause: true,
      playback: { playing: false, positionMs: 6000,
        updatedAtMs: Date.now() + 5000 } })));
  guestSock.message(Object.assign(
    { type: 'state', action: 'sync',
      actorPeerId: 'p_host1' },
    snapshot(6, { allowGuestPause: true })));
  assert.deepStrictEqual(
    seenWs.states.map(s => s.revision), [5, 6],
    'WP WS: revision do servidor, stale fora');
  assert.strictEqual(seenWs.states[1].playing, false);
  // Chat: seq dedupe, URL nao atravessa, envio so texto.
  guestSock.message({ type: 'chat', seq: 1,
    peerId: 'p_host1', displayName: 'Host', text: 'Bora',
    atMs: Date.now() + 5000 });
  guestSock.message({ type: 'chat', seq: 2,
    peerId: 'p_host1', displayName: 'Host',
    text: 've https://x', atMs: Date.now() + 5000 });
  guestSock.message({ type: 'chat', seq: 3,
    peerId: 'p_host1', displayName: 'Host', text: 'Ja',
    atMs: Date.now() + 5000 });
  assert.deepStrictEqual(seenWs.chats.map(m => m.text),
    ['Bora', 'Ja'], 'WP WS: chat dedupe + URL fora');
  await guestWs.sendChat('Oi');
  assert.deepStrictEqual(
    guestSock.sent[guestSock.sent.length - 1],
    { type: 'chat', text: 'Oi' });
  await assert.rejects(guestWs.sendChat('ve https://x'),
    e => e.code === 'invalid-chat');
  // Convidado com regra ligada manda play/pause; trocar
  // de conteudo continua proibido.
  assert.strictEqual(await guestWs.sendState(
    Object.assign({}, dirtyWs, { revision: 1,
      generation: 1, playing: false,
      positionMs: 6000 })), true);
  assert.deepStrictEqual(
    guestSock.sent[guestSock.sent.length - 1],
    { type: 'pause', playing: false,
      intentPlaying: false, positionMs: 6000 },
    'WP WS: convidado liberado manda pause');
  await assert.rejects(guestWs.sendState(
    { descriptor: { kind: 'movie', mediaId: 'tt999',
        title: 'Outro', posterUrl: '' },
      positionMs: 0, playing: true, revision: 2,
      generation: 1, updatedAtMs: Date.now() }),
    e => e.code === 'not-host',
    'WP WS: convidado nao troca conteudo');
  // Erro pontual nao derruba; queda reconecta com join
  // de novo (sem token) e retoma o snapshot.
  guestSock.message({ type: 'error', code: 'not-host',
    message: 'So quem criou a sala pode fazer isso.',
    serverNowMs: Date.now() + 5000 });
  assert.ok(seenWs.errors.some(e => e.code === 'not-host'));
  guestSock.close(1006);
  assert.ok(seenWs.errors.some(
    e => e.code === 'reconnecting'));
  await tick(90);
  assert.strictEqual(FakeWs.instances.length, 3,
    'WP WS: reconectou sozinho');
  guestSock = FakeWs.instances[2];
  guestSock.open();
  assert.deepStrictEqual(guestSock.sent[0],
    { type: 'join', displayName: 'Guest' },
    'WP WS: reconexao do convidado sem token');
  guestSock.message(Object.assign(
    { type: 'joined', peerId: 'p_guest2', role: 'guest',
      chat: [{ type: 'chat', seq: 3, peerId: 'p_host1',
        displayName: 'Host', text: 'Ja',
        atMs: Date.now() + 5000 }] },
    snapshot(7, { allowGuestPause: true })));
  await tick(5);
  assert.strictEqual(
    seenWs.states[seenWs.states.length - 1].revision, 7);
  assert.deepStrictEqual(seenWs.chats.map(m => m.text),
    ['Bora', 'Ja'],
    'WP WS: buffer repetido nao duplica chat');
  // Expulso: closed kicked, sem reconectar.
  guestSock.message({ type: 'kicked',
    serverNowMs: Date.now() + 5000 });
  await tick(5);
  assert.deepStrictEqual(seenWs.closed,
    [{ reason: 'kicked' }]);
  await tick(120);
  assert.strictEqual(FakeWs.instances.length, 3,
    'WP WS: kicked nao reconecta');
  // Saida limpa do host: leave + close 1000.
  await hostWs.leave();
  assert.ok(hostSock.sent.some(m => m.type === 'leave'));
  assert.strictEqual(hostSock.closedWith, 1000);
  // Falha graciosa: POST fora do ar vira o aviso
  // combinado; sala trancada/cheia vem como error do
  // join; socket que cai antes do joined e indisponivel.
  const downWs = WPWS.createWebSocketTransport(
    Object.assign({}, wsOpts, {
      fetchFn: async () => { throw new Error('offline'); } }));
  await assert.rejects(
    downWs.createRoom({ nickname: 'Host', state: dirtyWs }),
    e => e.message
      === 'Sala online indisponível no momento');
  const lockedWs = WPWS.createWebSocketTransport(
    Object.assign({}, wsOpts, {
      fetchFn: async () => ({}) }));
  const lockedJoin = lockedWs.joinRoom('ABC234',
    { nickname: 'Guest' });
  await tick(5);
  FakeWs.instances[3].open();
  FakeWs.instances[3].message({ type: 'error',
    code: 'room-locked', message: 'A sala esta trancada.',
    serverNowMs: Date.now() });
  await assert.rejects(lockedJoin,
    e => e.code === 'room-locked');
  const lostWs = WPWS.createWebSocketTransport(
    Object.assign({}, wsOpts, {
      fetchFn: async () => ({}) }));
  const lostJoin = lostWs.joinRoom('ABC234',
    { nickname: 'Guest' });
  await tick(5);
  FakeWs.instances[4].close(1006);
  await assert.rejects(lostJoin,
    e => e.message
      === 'Sala online indisponível no momento');
  const idxWs = require('fs').readFileSync(
    __dirname + '/index.html', 'utf8');
  assert.ok(idxWs.indexOf('src="watch-party-transport.js"')
      < idxWs.indexOf('src="watch-party-ws.js"')
    && idxWs.indexOf('src="watch-party-ws.js"')
      < idxWs.indexOf('src="app.js"'),
    'WP WS: cliente carrega antes do app.js');
  assert.ok(idxWs.includes('wss:'),
    'WP WS: CSP permite wss');
})().catch(e => { console.error(e); process.exit(1); });

// Watch Party: espera/autoplay e publicacao confiavel.
// Sala nasce pausada; primeiro estado tocando chega ao
// convidado (autoplay dele); setMedia recusado pelo
// servidor e reenviado (nao vira sync com midia velha);
// reconexao com a mesma revision ressincroniza o
// convidado e o flush do host reenvia a troca pendente.
(async () => {
  const WPT3 = require('./watch-party-transport');
  const tick3 = ms => new Promise(r => setTimeout(r, ms));
  const hub3 = WPT3.createLoopbackHub();
  const host3 = WPT3.createLoopbackTransport(hub3);
  const guest3 = WPT3.createLoopbackTransport(hub3);
  const seen3 = [];
  guest3.onState(s => seen3.push(s));
  const mediaA = { kind: 'movie', mediaId: 'ttA',
    title: 'Filme A', posterUrl: '', season: 0,
    episode: 0 };
  const created3 = await host3.createRoom({
    nickname: 'Host',
    state: { descriptor: mediaA, positionMs: 5000,
      playing: false, revision: 1, generation: 1,
      updatedAtMs: Date.now() } });
  const joined3 = await guest3.joinRoom(created3.code,
    { nickname: 'Guest' });
  assert.strictEqual(joined3.state.playing, false,
    'WP espera: joined nasce pausado');
  assert.strictEqual(joined3.state.positionMs, 5000,
    'WP espera: posicao segurada no joined');
  await host3.sendState({ descriptor: mediaA,
    positionMs: 5000, playing: true, intentPlaying: true,
    revision: 2, generation: 1,
    updatedAtMs: Date.now() });
  await tick3(10);
  assert.strictEqual(seen3.length, 1);
  assert.strictEqual(seen3[0].intentPlaying, true,
    'WP gate: intent do host chega ao convidado');
  assert.strictEqual(seen3[0].playing, false,
    'WP gate: sem ready nos dois nao toca');
  assert.strictEqual(seen3[0].waitingReady, true);
  await host3.sendReady({ ready: true,
    mediaKey: 'movie|ttA|0|0' });
  await guest3.sendReady({ ready: true,
    mediaKey: 'movie|ttA|0|0' });
  await tick3(900);
  const started3 = seen3[seen3.length - 1];
  assert.strictEqual(started3.allReady, true);
  assert.strictEqual(started3.playing, true,
    'WP gate: largada depois do startAtMs');
  assert.ok(started3.startAtMs > 0);
  await host3.sendState({
    descriptor: Object.assign({}, mediaA,
      { mediaId: 'ttB', title: 'Filme B' }),
    positionMs: 0, playing: true, revision: 3,
    generation: 1, updatedAtMs: Date.now() });
  await tick3(10);
  assert.strictEqual(
    seen3[seen3.length - 1].descriptor.mediaId, 'ttB',
    'WP autoplay: troca de midia chega ao convidado');
  assert.strictEqual(
    seen3[seen3.length - 1].waitingReady, true,
    'WP gate: troca de filme segura ate carregar');
  await host3.leave();
  await guest3.leave();

  const WPWS3 = require('./watch-party-ws');
  class FakeWs3 {
    constructor(url) {
      this.url = url;
      this.listeners = {};
      this.sent = [];
      FakeWs3.instances.push(this);
    }
    addEventListener(name, fn) {
      (this.listeners[name] = this.listeners[name] || [])
        .push(fn);
    }
    emit(name, ev) {
      (this.listeners[name] || []).slice()
        .forEach(fn => fn(ev || {}));
    }
    open() { this.emit('open'); }
    message(obj) {
      this.emit('message', { data: JSON.stringify(obj) });
    }
    send(data) { this.sent.push(JSON.parse(data)); }
    close(code) {
      this.closedWith = code || 1000;
      this.emit('close', { code: code || 1000 });
    }
  }
  FakeWs3.instances = [];
  const opts3 = { baseUrl: 'https://salas.exemplo.com',
    WebSocketCtor: FakeWs3, pingMs: 60000,
    welcomeTimeoutMs: 1000, reconnectBaseMs: 50,
    reconnectMaxMs: 100, randomFn: () => 0 };
  const snap3 = (revision, mediaId, playing) => ({
    code: 'ABC234', revision, hostPeerId: 'p_host1',
    hostOnline: true, allowGuestPause: false,
    locked: false,
    media: { kind: 'movie', mediaId, title: 'Filme',
      posterUrl: '', season: 0, episode: 0 },
    playback: { playing, positionMs: 5000,
      updatedAtMs: Date.now() },
    participants: [
      { peerId: 'p_host1', displayName: 'Host',
        role: 'host' },
      { peerId: 'p_guest1', displayName: 'Guest',
        role: 'guest' }],
    serverNowMs: Date.now(),
  });
  const state3 = (mediaId, revision) => ({
    descriptor: { kind: 'movie', mediaId, title: 'Filme',
      posterUrl: '', season: 0, episode: 0 },
    positionMs: 5000, playing: true, revision,
    generation: 1, updatedAtMs: Date.now() });
  const hostWs3 = WPWS3.createWebSocketTransport(
    Object.assign({}, opts3, {
      fetchFn: async () => ({ ok: true, status: 201,
        json: async () => ({ code: 'ABC234',
          hostToken: 'token-do-host-123456',
          hostPeerId: 'p_host1', revision: 1,
          serverNowMs: Date.now() }) }) }));
  const creating3 = hostWs3.createRoom({
    nickname: 'Host',
    state: Object.assign(state3('ttA', 1),
      { playing: false }) });
  await tick3(5);
  const hostSock3 = FakeWs3.instances[0];
  hostSock3.open();
  hostSock3.message(Object.assign(
    { type: 'joined', peerId: 'p_host1', role: 'host',
      chat: [] }, snap3(2, 'ttA', false)));
  await creating3;
  await hostWs3.sendState(state3('ttB', 2));
  assert.strictEqual(
    hostSock3.sent[hostSock3.sent.length - 1].type,
    'setMedia', 'WP WS: troca de filme vira setMedia');
  hostSock3.message({ type: 'error',
    code: 'invalid-media', message: 'midia invalida',
    serverNowMs: Date.now() });
  await hostWs3.sendState(state3('ttB', 3));
  assert.strictEqual(
    hostSock3.sent[hostSock3.sent.length - 1].type,
    'setMedia',
    'WP WS: setMedia recusado e reenviado, nao vira sync');
  hostSock3.message(Object.assign(
    { type: 'state', action: 'setMedia',
      actorPeerId: 'p_host1' }, snap3(3, 'ttB', true)));
  await hostWs3.sendState(state3('ttB', 4));
  assert.strictEqual(
    hostSock3.sent[hostSock3.sent.length - 1].type,
    'sync', 'WP WS: midia confirmada vira sync');
  // Queda + troca pendente: flush da reconexao reenvia
  // setMedia porque o snapshot ainda tem a midia velha.
  hostSock3.close(1006);
  await hostWs3.sendState(state3('ttC', 5));
  await tick3(120);
  const hostSock3b = FakeWs3.instances[1];
  assert.ok(hostSock3b, 'WP WS: host reconectou');
  hostSock3b.open();
  hostSock3b.message(Object.assign(
    { type: 'joined', peerId: 'p_host1', role: 'host',
      chat: [] }, snap3(6, 'ttB', true)));
  await tick3(5);
  const flushed = hostSock3b.sent
    .filter(m => m.type === 'setMedia');
  assert.strictEqual(flushed.length, 1,
    'WP WS: flush reenvia setMedia pendente');
  assert.strictEqual(flushed[0].media.mediaId, 'ttC');
  await hostWs3.leave();
  // Convidado: reconexao com a mesma revision volta pra
  // UI ressincronizar/reabrir o player.
  const guestWs3 = WPWS3.createWebSocketTransport(
    Object.assign({}, opts3, {
      fetchFn: async () => { throw new Error('sem POST'); } }));
  const seenWs3 = [];
  guestWs3.onState(s => seenWs3.push(s.revision));
  const joining3 = guestWs3.joinRoom('ABC234',
    { nickname: 'Guest' });
  await tick3(5);
  let guestSock3 = FakeWs3.instances[2];
  guestSock3.open();
  guestSock3.message(Object.assign(
    { type: 'joined', peerId: 'p_guest1', role: 'guest',
      chat: [] }, snap3(5, 'ttB', true)));
  await joining3;
  guestSock3.close(1006);
  await tick3(120);
  guestSock3 = FakeWs3.instances[3];
  assert.ok(guestSock3, 'WP WS: convidado reconectou');
  guestSock3.open();
  guestSock3.message(Object.assign(
    { type: 'joined', peerId: 'p_guest1', role: 'guest',
      chat: [] }, snap3(5, 'ttB', true)));
  await tick3(5);
  assert.deepStrictEqual(seenWs3, [5, 5],
    'WP WS: joined de reconexao ressincroniza');
  await guestWs3.leave();
  // UI (fonte): espera, tela do convidado, hooks de
  // publicacao e escopo do modo TV.
  const fs3 = require('fs');
  const app3 = fs3.readFileSync(
    __dirname + '/app.js', 'utf8');
  const tv3 = fs3.readFileSync(
    __dirname + '/tv-mode.js', 'utf8');
  assert.ok(app3.includes('Aguardando convidado entrar…'),
    'WP UI: espera do host nomeada');
  assert.ok(app3.includes('Convidado entrou. '
      + 'Carregando nos dois…'),
    'WP UI: primeiro convidado liga o gate');
  assert.ok(app3.includes("el.id = 'wp-guest'"),
    'WP UI: tela exclusiva do convidado');
  assert.ok(app3.includes('Você está na sala de '),
    'WP UI: tela do convidado diz de quem e a sala');
  assert.ok(app3.split("wpHostMediaOpened('video')")
      .length >= 3,
    'WP UI: abrir titulo publica setMedia');
  assert.ok(app3.includes("wpHostMediaOpened('music')"),
    'WP UI: trocar faixa publica setMedia');
  assert.ok(app3.includes("wpSendHostState(true, "
      + "'guest-joined')"),
    'WP UI: convidado entrando republica o estado');
  const wpInit3 = app3.slice(app3.indexOf('function wpInit'),
    app3.indexOf('wpInit();'));
  assert.ok(!wpInit3.includes('backdrop-filter'),
    'WP UI: sem blur novo');
  assert.ok(tv3.includes("'wpguest'")
      && tv3.includes("'wp-guest'"),
    'WP UI: modo TV alcanca a tela do convidado');
})().catch(e => { console.error(e); process.exit(1); });

// Watch Party gate/caps/mesma fonte/closeMedia:
// nucleo puro + Loopback espelhando o backend + cliente
// WS com os campos/mensagens novos. So hash atravessa:
// nome/link/base de addon nunca aparecem no payload.
(async () => {
  const WP4 = require('./watch-party');
  const WPT4 = require('./watch-party-transport');
  const tick4 = ms => new Promise(r => setTimeout(r, ms));
  // Nucleo: cap deterministico, mediaKey, drift novo.
  assert.strictEqual(WP4.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb'
    + '410ff61f20015ad');
  const capKing = WP4.capForAddon('King Cine');
  const capHd = WP4.capForAddon('HdHub');
  assert.ok(/^[0-9a-f]{32}$/.test(capKing));
  assert.strictEqual(capKing,
    WP4.capForAddon(' king  cine '),
    'WP cap: normalizacao casa nome com espacos');
  assert.notStrictEqual(capKing, capHd);
  assert.strictEqual(WP4.mediaKeyOf({ kind: 'series',
    mediaId: 'tt9', season: 2, episode: 3 }),
    'series|tt9|2|3');
  assert.strictEqual(WP4.cleanMediaKey(
    'movie|https://x|0|0'), '',
    'WP cap: mediaKey com URL nao passa');
  assert.strictEqual(WP4.DRIFT_IGNORE_MS, 250);
  assert.strictEqual(WP4.DRIFT_SMOOTH_MS, 1200);
  assert.strictEqual(WP4.driftAction(0, 250), 'IGNORE');
  assert.strictEqual(WP4.driftAction(0, 251), 'SMOOTH');
  assert.strictEqual(WP4.driftAction(0, 1201), 'SEEK');
  // Gate puro + projecao com largada.
  const pb4 = { intentPlaying: true, waitingReady: true,
    allReady: false, startAtMs: 0, positionMs: 5000,
    updatedAtMs: 1000 };
  assert.ok(WP4.gateHeld(pb4, 2000));
  assert.strictEqual(WP4.gateProjectedMs(pb4, 9000),
    5000, 'WP gate: segurado nao anda');
  const pbStart = { intentPlaying: true,
    waitingReady: false, allReady: true,
    startAtMs: 10000, positionMs: 5000,
    updatedAtMs: 9000 };
  assert.ok(WP4.gateHeld(pbStart, 9500),
    'WP gate: startAt futuro segura');
  assert.strictEqual(WP4.gateProjectedMs(pbStart, 11500),
    6500, 'WP gate: anda a partir do startAt');
  // Ready local.
  assert.ok(WP4.readyDecision({ matches: true,
    readyState: 3, bufferedAheadSec: 3.2,
    durationSec: 3600, currentTimeSec: 10,
    kind: 'movie' }));
  assert.ok(!WP4.readyDecision({ matches: true,
    readyState: 3, bufferedAheadSec: 1,
    durationSec: 3600, currentTimeSec: 10,
    kind: 'movie' }));
  assert.ok(WP4.readyDecision({ matches: true,
    readyState: 3, bufferedAheadSec: 1.6,
    durationSec: 200, currentTimeSec: 10,
    kind: 'music' }), 'WP ready: musica com 1,5s');
  assert.ok(!WP4.readyDecision({ matches: false,
    readyState: 4, bufferedAheadSec: 30,
    durationSec: 3600, currentTimeSec: 10,
    kind: 'movie' }));
  // Mesma fonte > comum > outra > falhada; offline 1o.
  const srcs4 = [
    { origin: 'Outra', cap: WP4.capForAddon('Outra') },
    { origin: 'Comum', cap: capHd },
    { origin: 'Mesma', cap: capKing },
    { origin: 'Falhada', cap: WP4.capForAddon('Falhada') },
    { origin: 'Download offline', cap: '' },
  ];
  const ordered4 = WP4.orderSourcesByCaps(srcs4, {
    capOf: s => s.cap,
    offlineOf: s => s.origin === 'Download offline',
    sourceCap: capKing, commonCaps: [capHd, capKing],
    failedCaps: [WP4.capForAddon('Falhada')],
  }).map(s => s.origin);
  assert.deepStrictEqual(ordered4,
    ['Download offline', 'Mesma', 'Comum', 'Outra',
      'Falhada'],
    'WP fonte: mesma origem do host primeiro');

  // Loopback: gate completo com caps/sourceCap.
  const hub4 = WPT4.createLoopbackHub();
  const host4 = WPT4.createLoopbackTransport(hub4);
  const guest4 = WPT4.createLoopbackTransport(hub4);
  const seenG4 = [], seenH4 = [], failed4 = [];
  guest4.onState(s => seenG4.push(s));
  host4.onState(s => seenH4.push(s));
  host4.onSourceFailed(x => failed4.push(x));
  const media4 = { kind: 'movie', mediaId: 'tt4',
    title: 'Filme', posterUrl: '', season: 0,
    episode: 0 };
  const state4 = (rev, intent, pos) => ({
    descriptor: media4, positionMs: pos || 1000,
    playing: intent, intentPlaying: intent,
    sourceCap: capKing, revision: rev, generation: 1,
    updatedAtMs: Date.now() });
  const created4 = await host4.createRoom({
    nickname: 'Host', state: state4(1, false),
    caps: [capKing, capHd] });
  assert.deepStrictEqual(created4.state.commonCaps,
    [capKing, capHd].sort((a, b) =>
      created4.state.commonCaps.indexOf(a)
      - created4.state.commonCaps.indexOf(b)));
  const joined4 = await guest4.joinRoom(created4.code,
    { nickname: 'Guest', caps: [capKing] });
  assert.deepStrictEqual(joined4.state.commonCaps,
    [capKing], 'WP caps: comum e a intersecao');
  assert.strictEqual(joined4.state.sourceCap, capKing,
    'WP fonte: sourceCap do host no snapshot');
  assert.ok(!JSON.stringify(joined4).includes('King'),
    'WP caps: nome do addon nao atravessa');
  await host4.sendState(state4(2, true));
  await tick4(10);
  let last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.waitingReady, true);
  assert.strictEqual(last4.readyCount, 0);
  assert.strictEqual(last4.participantCount, 2);
  await host4.sendReady({ ready: true,
    mediaKey: 'movie|tt4|0|0' });
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.readyCount, 1);
  assert.strictEqual(last4.playing, false,
    'WP gate: host pronto sozinho nao toca');
  assert.ok(seenH4.length > 0,
    'WP gate: host recebe snapshot do gate');
  await guest4.sendReady({ ready: true,
    mediaKey: 'movie|tt4|0|0' });
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.allReady, true);
  assert.ok(last4.startAtMs > Date.now() - 1000,
    'WP gate: largada agendada');
  await tick4(900);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.playing, true);
  // Rebuffer do convidado pausa todos e congela.
  await guest4.sendReady({ ready: false,
    mediaKey: 'movie|tt4|0|0' });
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.waitingReady, true);
  assert.strictEqual(last4.playing, false,
    'WP gate: rebuffer de um pausa o outro');
  const frozen4 = last4.positionMs;
  assert.ok(frozen4 >= 1000);
  // sourceFailed marca a origem e avisa o host.
  await guest4.sendSourceFailed({ cap: capKing,
    mediaKey: 'movie|tt4|0|0' });
  await tick4(10);
  assert.deepStrictEqual(failed4,
    [{ cap: capKing, mediaKey: 'movie|tt4|0|0' }]);
  last4 = seenG4[seenG4.length - 1];
  assert.deepStrictEqual(last4.failedCaps, [capKing]);
  assert.strictEqual(last4.action, 'sourceFailed');
  // Capabilities mudam no meio: comum recalcula.
  await guest4.sendCapabilities([capKing, capHd]);
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.commonCaps.length, 2);
  // closeMedia: sem descriptor, sala segue viva.
  await host4.closeMedia();
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.descriptor, null);
  assert.strictEqual(last4.action, 'closeMedia');
  assert.strictEqual(last4.intentPlaying, false);
  assert.strictEqual(guest4.code(), created4.code,
    'WP closeMedia: convidado segue na sala');
  // Host abre outro: mediaGeneration avanca, gate volta.
  await host4.sendState(Object.assign(state4(4, true, 0),
    { descriptor: Object.assign({}, media4,
        { mediaId: 'tt5' }) }));
  await tick4(10);
  last4 = seenG4[seenG4.length - 1];
  assert.strictEqual(last4.descriptor.mediaId, 'tt5');
  assert.strictEqual(last4.waitingReady, true);
  assert.ok(last4.mediaGeneration
    > joined4.state.mediaGeneration);
  assert.deepStrictEqual(last4.failedCaps, [],
    'WP gate: midia nova limpa falhadas');
  await host4.leave();
  await guest4.leave();

  // WS: mensagens e snapshot do gate.
  const WPWS4 = require('./watch-party-ws');
  class FakeWs4 {
    constructor(url) {
      this.url = url; this.listeners = {}; this.sent = [];
      FakeWs4.instances.push(this);
    }
    addEventListener(n, fn) {
      (this.listeners[n] = this.listeners[n] || [])
        .push(fn);
    }
    emit(n, ev) {
      (this.listeners[n] || []).slice()
        .forEach(fn => fn(ev || {}));
    }
    open() { this.emit('open'); }
    message(o) {
      this.emit('message', { data: JSON.stringify(o) });
    }
    send(d) { this.sent.push(JSON.parse(d)); }
    close(c) { this.emit('close', { code: c || 1000 }); }
  }
  FakeWs4.instances = [];
  const opts4 = { baseUrl: 'https://salas.exemplo.com',
    WebSocketCtor: FakeWs4, pingMs: 60000,
    welcomeTimeoutMs: 1000, reconnectBaseMs: 50,
    reconnectMaxMs: 100, randomFn: () => 0 };
  const snap4 = (revision, over) => Object.assign({
    code: 'ABC234', revision, hostPeerId: 'p_host1',
    hostOnline: true, allowGuestPause: false,
    locked: false, action: 'sync',
    media: media4,
    playback: { playing: false, intentPlaying: true,
      waitingReady: true, allReady: false,
      readyCount: 1, participantCount: 2,
      startAtMs: 0, mediaGeneration: 3,
      sourceCap: capKing, positionMs: 1000,
      updatedAtMs: Date.now() },
    commonCaps: [capKing], failedCaps: [],
    participants: [
      { peerId: 'p_host1', displayName: 'Host',
        role: 'host', ready: true, buffering: false,
        caps: [capKing, capHd] },
      { peerId: 'p_guest1', displayName: 'Guest',
        role: 'guest', ready: false, buffering: true,
        caps: [capKing] }],
    serverNowMs: Date.now(),
  }, over || {});
  const guestWs4 = WPWS4.createWebSocketTransport(
    Object.assign({}, opts4, {
      fetchFn: async () => { throw new Error('sem POST'); } }));
  const seenWs4 = [];
  guestWs4.onState(s => seenWs4.push(s));
  const joining4 = guestWs4.joinRoom('ABC234',
    { nickname: 'Guest', caps: [capKing, 'lixo'] });
  await tick4(5);
  const sock4 = FakeWs4.instances[0];
  sock4.open();
  assert.deepStrictEqual(sock4.sent[0].caps, [capKing],
    'WP WS caps: join leva so hash valido');
  sock4.message(Object.assign(
    { type: 'joined', peerId: 'p_guest1',
      role: 'guest', chat: [] }, snap4(5)));
  const joinedWs4 = await joining4;
  assert.strictEqual(joinedWs4.state.waitingReady, true);
  assert.strictEqual(joinedWs4.state.readyCount, 1);
  assert.strictEqual(joinedWs4.state.sourceCap, capKing);
  assert.deepStrictEqual(joinedWs4.state.commonCaps,
    [capKing]);
  assert.strictEqual(
    joinedWs4.participants[1].buffering, true);
  assert.ok(sock4.sent.some(m =>
    m.type === 'capabilities'
    && m.caps.length === 1 && m.caps[0] === capKing),
    'WP WS caps: capabilities apos joined');
  await guestWs4.sendReady({ ready: true,
    mediaKey: 'movie|tt4|0|0' });
  assert.deepStrictEqual(sock4.sent[sock4.sent.length - 1],
    { type: 'ready', ready: true,
      mediaKey: 'movie|tt4|0|0' });
  await guestWs4.sendSourceFailed({ cap: capKing,
    mediaKey: 'movie|tt4|0|0' });
  assert.deepStrictEqual(sock4.sent[sock4.sent.length - 1],
    { type: 'sourceFailed', cap: capKing,
      mediaKey: 'movie|tt4|0|0' });
  assert.strictEqual(await guestWs4.sendSourceFailed(
    { cap: 'King Cine', mediaKey: 'movie|tt4|0|0' }),
    false, 'WP WS: sourceFailed sem hash nao sai');
  // Snapshot closeMedia chega sem descriptor.
  sock4.message(Object.assign({ type: 'state' },
    snap4(6, { media: null,
    action: 'closeMedia',
    playback: { playing: false, intentPlaying: false,
      waitingReady: false, allReady: false,
      readyCount: 0, participantCount: 2,
      startAtMs: 0, mediaGeneration: 4,
      positionMs: 1000, updatedAtMs: Date.now() } })));
  const closed4 = seenWs4[seenWs4.length - 1];
  assert.strictEqual(closed4.descriptor, null);
  assert.strictEqual(closed4.action, 'closeMedia');
  await guestWs4.leave();
  // Host WS: closeMedia e sourceCap no sync.
  const hostWs4 = WPWS4.createWebSocketTransport(
    Object.assign({}, opts4, {
      fetchFn: async () => ({ ok: true, status: 201,
        json: async () => ({ code: 'ABC234',
          hostToken: 'token-do-host-123456',
          hostPeerId: 'p_host1', revision: 1,
          serverNowMs: Date.now() }) }) }));
  const creating4 = hostWs4.createRoom({
    nickname: 'Host', caps: [capKing, capHd],
    state: state4(1, false) });
  await tick4(5);
  const hostSock4 = FakeWs4.instances[1];
  hostSock4.open();
  assert.deepStrictEqual(hostSock4.sent[0].caps,
    [capKing, capHd]);
  hostSock4.message(Object.assign(
    { type: 'joined', peerId: 'p_host1', role: 'host',
      chat: [] }, snap4(2)));
  await creating4;
  await hostWs4.sendState(state4(2, true));
  const sync4 = hostSock4.sent[hostSock4.sent.length - 1];
  assert.strictEqual(sync4.type, 'sync');
  assert.strictEqual(sync4.intentPlaying, true);
  assert.strictEqual(sync4.sourceCap, capKing,
    'WP WS fonte: sourceCap no sync do host');
  await hostWs4.closeMedia();
  assert.deepStrictEqual(
    hostSock4.sent[hostSock4.sent.length - 1],
    { type: 'closeMedia' });
  await hostWs4.leave();
  // UI (fonte): gate, watchdog, mesma fonte, fechar.
  const app4 = require('fs').readFileSync(
    __dirname + '/app.js', 'utf8');
  assert.ok(app4.includes('Carregando nos dois… '),
    'WP UI: status do gate com contagem');
  assert.ok(app4.includes('function wpGateHeld'),
    'WP UI: gate no cliente');
  assert.ok(app4.includes('}, 18000);'),
    'WP UI: watchdog de 18s');
  assert.ok(app4.includes('wpOrderVideoSources'),
    'WP UI: mesma fonte/comum na resolucao');
  assert.ok(app4.includes('transport.closeMedia'),
    'WP UI: host fechar manda closeMedia');
  assert.ok(app4.includes('wpGuestCloseMedia'),
    'WP UI: convidado fecha junto');
  const wpBlock4 = app4.slice(
    app4.indexOf('function wpCapForName'),
    app4.indexOf('wpInit();'));
  assert.ok(!wpBlock4.includes('backdrop-filter'),
    'WP UI: sem blur novo no gate');
})().catch(e => { console.error(e); process.exit(1); });
