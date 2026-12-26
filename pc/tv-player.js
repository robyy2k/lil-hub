'use strict';
/* Players da TV/projetor (paridade TvPlayerCore.java):
   so tres — Classico (galeria como era), D Cinema Letra
   e E Mesa TV. Separado do celular e do PC. Logica pura
   para previa e testes. */
(function (root) {
  const PRESETS = ['classico', 'cinema-letra', 'mesa-tv'];
  const LABELS = { 'classico': 'Clássico',
    'cinema-letra': 'Cinema Letra', 'mesa-tv': 'Mesa TV' };
  const DESCRIPTIONS = { 'classico': '',
    'cinema-letra': '', 'mesa-tv': '' };
  const CHIPS = { 'classico': 'Clássico',
    'cinema-letra': 'Cinema', 'mesa-tv': 'Mesa' };
  const norm = raw => String(raw || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
  function presetOf(raw) {
    const s = norm(raw);
    if (PRESETS.includes(s)) return s;
    if (['cinema', 'cinema-sonoro', 'fluxo',
      'fluxo-neon'].includes(s)) return 'cinema-letra';
    if (['galeria', 'galeria-serena'].includes(s))
      return 'classico';
    return 'mesa-tv';
  }
  function surfaceKey(surface, profile) {
    const p = profile || 'padrao';
    if (surface === 'tv') return 'set_tv_player_preset_' + p;
    if (surface === 'pc') return 'set_pc_player_preset_' + p;
    return 'set_player_preset_' + p;
  }
  function isSurfacePresetKey(key) {
    return !!key && key.length <= 90
      && (key.startsWith('set_player_preset_')
        || key.startsWith('set_tv_player_preset_')
        || key.startsWith('set_pc_player_preset_'));
  }
  const SPECS = {
    'cinema-letra': {
      layout: 'lyrics-left|cover-right>transport',
      artMode: 'contained-right', lyricsMode: 'column',
      queueMode: 'on-demand', controlsMode: 'transport',
      progressMode: 'straight', backdropMode: 'ambient-veil' },
    'mesa-tv': { layout: 'cover-left|meta+lyrics-right>wave',
      artMode: 'square-stage', lyricsMode: 'column',
      queueMode: 'up-next-card', controlsMode: 'transport',
      progressMode: 'wave', backdropMode: 'ambient-veil' },
    'classico': { layout: 'carousel-center>meta>actions',
      artMode: 'carousel', lyricsMode: 'toggle',
      queueMode: 'on-demand', controlsMode: 'cover',
      progressMode: 'thin', backdropMode: 'ambient' } };
  function specOf(raw) {
    const preset = presetOf(raw);
    return Object.assign({ preset, pureBlack: false,
      discArt: false }, SPECS[preset]);
  }
  function lyricsAlways(raw) {
    return specOf(raw).lyricsMode !== 'toggle';
  }
  const BOXES = {
    'cinema-letra': [[.64,.10,.31,.56],[.04,.12,.54,.16],
      [.04,.32,.54,.42],[.04,.84,.54,.10],[.04,.78,.92,.05]],
    'mesa-tv': [[.04,.12,.25,.46],[.33,.14,.60,.16],
      [.33,.34,.60,.34],[.28,.84,.44,.10],[.04,.70,.92,.10]],
    'classico': [[.30,.14,.40,.54],[.25,.70,.50,.12],
      [0,0,0,0],[.42,.84,.16,.08],[.06,.93,.88,.04]] };
  function layoutBoxes(raw, w, h) {
    return BOXES[presetOf(raw)].map(b =>
      [b[0]*w, b[1]*h, b[2]*w, b[3]*h]);
  }
  const api = { PRESETS, LABELS, DESCRIPTIONS, CHIPS,
    presetOf, surfaceKey, isSurfacePresetKey, specOf,
    lyricsAlways, layoutBoxes };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilTvPlayer = api;
})(typeof window !== 'undefined' ? window : globalThis);
