'use strict';
/* Players da TV (paridade TvPlayerCore.java): catalogo
   proprio, separado do celular e do PC, sem marca de
   outro app. Logica pura para previa e testes. */
(function (root) {
  const PRESETS = ['palco', 'galeria', 'fluxo', 'cinema',
    'vinil-sala', 'monolito-sala'];
  const LABELS = { palco: 'Palco Vivo',
    galeria: 'Galeria Serena', fluxo: 'Fluxo Neon',
    cinema: 'Cinema Sonoro', 'vinil-sala': 'Vinil Lounge',
    'monolito-sala': 'Monólito Sala' };
  const DESCRIPTIONS = {
    palco: 'Capa à esquerda, fila viva e controles na base',
    galeria: 'Carrossel de capas com ambiente da música',
    fluxo: 'Letra em coluna e energia de pista',
    cinema: 'Arte larga de cinema e próximas em faixa',
    'vinil-sala': 'Disco, créditos e respiro de sala de audição',
    'monolito-sala': 'Preto absoluto, tipo grande e o essencial' };
  const CHIPS = { palco: 'Palco', galeria: 'Galeria',
    fluxo: 'Fluxo', cinema: 'Cinema', 'vinil-sala': 'Vinil',
    'monolito-sala': 'Monólito' };
  const norm = raw => String(raw || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
  function presetOf(raw) {
    const s = norm(raw);
    if (s === 'palco-vivo') return 'palco';
    if (s === 'galeria-serena') return 'galeria';
    if (s === 'fluxo-neon') return 'fluxo';
    if (s === 'cinema-sonoro') return 'cinema';
    if (s === 'vinil' || s === 'vinil-lounge')
      return 'vinil-sala';
    if (s === 'monolito') return 'monolito-sala';
    return PRESETS.includes(s) ? s : 'galeria';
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
    palco: { layout: 'cover-left|meta+queue-right>transport',
      artMode: 'square-stage', lyricsMode: 'toggle',
      queueMode: 'side-list', controlsMode: 'transport-pill',
      progressMode: 'straight', backdropMode: 'ambient-veil' },
    galeria: { layout: 'carousel-center>meta>actions',
      artMode: 'carousel', lyricsMode: 'toggle',
      queueMode: 'on-demand', controlsMode: 'cover',
      progressMode: 'thin', backdropMode: 'ambient' },
    fluxo: { layout: 'cover-left|lyrics-right>dock',
      artMode: 'square-pulse', lyricsMode: 'column',
      queueMode: 'on-demand', controlsMode: 'dock',
      progressMode: 'straight', backdropMode: 'neon-veil' },
    cinema: { layout: 'wide-art>meta+queue-strip>transport',
      artMode: 'wide-16x9', lyricsMode: 'toggle',
      queueMode: 'strip', controlsMode: 'transport',
      progressMode: 'thin', backdropMode: 'cinema-veil' },
    'vinil-sala': { layout: 'disc-left|credits-right>hairline',
      artMode: 'disc', lyricsMode: 'toggle',
      queueMode: 'on-demand', controlsMode: 'minimal',
      progressMode: 'hairline', backdropMode: 'warm-veil',
      discArt: true },
    'monolito-sala': { layout: 'type-left|cover-right>hairline',
      artMode: 'contained-right', lyricsMode: 'toggle',
      queueMode: 'side-list', controlsMode: 'minimal',
      progressMode: 'hairline', backdropMode: 'pure-black',
      pureBlack: true } };
  function specOf(raw) {
    const preset = presetOf(raw);
    return Object.assign({ preset, pureBlack: false,
      discArt: false }, SPECS[preset]);
  }
  const BOXES = {
    palco: [[.05,.16,.30,.54],[.39,.16,.34,.20],
      [.39,.40,.34,.30],[.39,.74,.34,.10],[.05,.90,.90,.05]],
    galeria: [[.30,.14,.40,.54],[.25,.70,.50,.12],[0,0,0,0],
      [.42,.84,.16,.08],[.06,.93,.88,.04]],
    fluxo: [[.06,.18,.27,.48],[.06,.70,.27,.14],
      [.40,.16,.54,.56],[.40,.76,.54,.10],[.06,.90,.88,.05]],
    cinema: [[.08,.13,.62,.50],[.08,.66,.42,.14],
      [.54,.66,.38,.14],[.08,.82,.42,.09],[.08,.93,.84,.04]],
    'vinil-sala': [[.07,.15,.30,.54],[.43,.20,.48,.30],
      [.43,.54,.48,.14],[.43,.72,.48,.10],[.07,.90,.86,.04]],
    'monolito-sala': [[.62,.16,.30,.54],[.06,.18,.50,.30],
      [.06,.52,.50,.18],[.06,.74,.50,.10],[.06,.90,.88,.03]] };
  function layoutBoxes(raw, w, h) {
    return BOXES[presetOf(raw)].map(b =>
      [b[0]*w, b[1]*h, b[2]*w, b[3]*h]);
  }
  const api = { PRESETS, LABELS, DESCRIPTIONS, CHIPS,
    presetOf, surfaceKey, isSurfacePresetKey, specOf,
    layoutBoxes };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilTvPlayer = api;
})(typeof window !== 'undefined' ? window : globalThis);
