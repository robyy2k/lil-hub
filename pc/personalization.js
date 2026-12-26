'use strict';
/* Central de Personalizacao (PC + paridade Android em
   PersonalizationCore.java): logica pura, sem DOM/rede/
   segredo. Presets do player, modos de capa/Canvas,
   intensidade, densidade, limite real de scroll e previa.
   Por perfil neste PC; infantil manda sem apagar o
   guardado. Arte animada so https publico sem assinatura
   (mesma regra do castSafeImage). */
(function (root) {
  const PRESETS = ['classico', 'editorial', 'compacto',
    'vinil', 'amoled', 'split', 'mesa-som',
    'editorial-largo', 'centro-sereno',
    'galeria-projetor'];
  /* Players proprios do PC, na ordem em que foram
     aprovados. PRESETS segue sendo o catalogo geral;
     PC_PRESETS e a lista que o PC mostra. */
  const PC_PRESETS = ['mesa-som', 'editorial-largo',
    'centro-sereno', 'galeria-projetor'];
  const PRESET_LABELS = { classico: 'Clássico / Legado',
    editorial: 'Editorial', compacto: 'Deck / Spotify-like',
    vinil: 'Vinil / Disco', amoled: 'Monólito AMOLED',
    split: 'Split / Estúdio', 'mesa-som': 'Mesa de Som',
    'editorial-largo': 'Editorial Largo',
    'centro-sereno': 'Centro Sereno',
    'galeria-projetor': 'Galeria do Projetor' };
  const PRESET_DESCRIPTIONS = {
    classico: 'Capa inteira em destaque, pause grande e dock flutuante',
    editorial: 'Capa ampla, tipografia limpa e respiro',
    compacto: 'Capa compacta, chips e ações rápidas',
    vinil: 'Disco circular girando devagar',
    amoled: 'Preto absoluto, bordas finas, sem cartões',
    split: 'Duas colunas: arte, controles e letra',
    'mesa-som': 'Capa e letra no topo, onda larga e próximas embaixo',
    'editorial-largo': 'Capa sangrada à esquerda, título gigante e letra à direita',
    'centro-sereno': 'Capa no centro, fundo da capa e controles mínimos',
    'galeria-projetor': 'Anterior, atual e próxima em galeria, feita pro mouse' };
  const CANVAS_MODES = ['estatico', 'pulso', 'aurora',
    'parallax', 'loop'];
  const PRESET_CHIPS = { classico: 'Clássico',
    editorial: 'Editorial', compacto: 'Deck / Spotify-like',
    vinil: 'Disco', amoled: 'AMOLED', split: 'Estúdio', 'mesa-som': 'Mesa de Som',
    'editorial-largo': 'Editorial Largo',
    'centro-sereno': 'Centro Sereno',
    'galeria-projetor': 'Galeria do Projetor' };
  const CANVAS_CHIPS = { estatico: 'Estático',
    pulso: 'Pulso', aurora: 'Aurora',
    parallax: 'Parallax', loop: 'Loop' };
  const EDITORIAL_BLOCKS = ['Aparência', 'Capa',
    'Comportamento & Espaço'];
  const EDITORIAL_SUPPORT = ['Tema e cor deste perfil',
    'Capa animada e movimento',
    'Fundo, densidade e atalhos'];
  const PREVIEW_ICONS = ['shuffle', 'repeat', 'queue',
    'devices'];
  const PREVIEW_ICON_LABELS = ['Aleatório', 'Repetir',
    'Fila', 'Aparelhos'];
  function norm(raw) {
    return String(raw || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '');
  }
  function presetOf(raw) {
    const s = norm(raw);
    if (s === 'legado' || s === 'classico/legado')
      return 'classico';
    if (s === 'disco') return 'vinil';
    if (s === 'minimalista' || s === 'minimalistaamoled')
      return 'amoled';
    if (s === 'apple') return 'editorial';
    if (s === 'spotify' || s === 'deck') return 'compacto';
    if (s === 'estudio' || s === 'split/estudio')
      return 'split';
    if (s === 'monolito' || s === 'monolitoamoled')
      return 'amoled';
    if (s === 'mesa' || s === 'mesadesom') return 'mesa-som';
    if (s === 'editoriallargo' || s === 'largo')
      return 'editorial-largo';
    if (s === 'centrosereno' || s === 'sereno' || s === 'centro')
      return 'centro-sereno';
    if (s === 'galeriadoprojetor' || s === 'galeria'
        || s === 'projetor')
      return 'galeria-projetor';
    return PRESETS.includes(s) ? s : 'classico';
  }
  /* Contrato estrutural: cada preset monta arvore/grade
     propria (arte, meta, progresso, controles, fila,
     letra, dock), nao so tint/margem. layoutBoxes devolve
     as zonas normalizadas pra auditoria de colisao. */
  const ARCH = {
    classico: { tree: 'contained-hero>meta>wave>play>dock',
      art: 'contained-hero', meta: 'left', progress: 'wave',
      controls: 'center-big', queue: 'on-demand', lyrics: 'row',
      dock: 'floating', columns: 1 },
    editorial: { tree: 'square|meta+lyric>thin>minimal',
      art: 'square-clean', meta: 'left-large',
      progress: 'thin', controls: 'left-minimal',
      queue: 'on-demand', lyrics: 'feature', dock: 'none',
      columns: 2 },
    compacto: { tree: 'compact+chips>lyric>straight',
      art: 'compact', meta: 'right-of-art',
      progress: 'straight', controls: 'center',
      queue: 'on-demand', lyrics: 'row', dock: 'tools-top',
      columns: 2 },
    vinil: { tree: 'disc-stage>meta|side-controls>thin',
      art: 'disc-grooves', meta: 'left-compact',
      progress: 'thin', controls: 'side',
      queue: 'on-demand', lyrics: 'row', dock: 'none',
      columns: 2 },
    amoled: { tree: 'black>meta>hairline>left-controls',
      art: 'contained', meta: 'left-contrast',
      progress: 'hairline', controls: 'left',
      queue: 'on-demand', lyrics: 'plain', dock: 'none',
      columns: 1 },
    split: { tree: 'art|meta+lyric+controls',
      art: 'studio', meta: 'under-art',
      progress: 'straight', controls: 'under-art',
      queue: 'on-demand', lyrics: 'column', dock: 'none',
      columns: 2 },
    'mesa-som': { tree: 'art+meta+lyric>wave>controls+next',
      art: 'square-left', meta: 'right-large',
      progress: 'wave-wide', controls: 'bottom-left',
      queue: 'next-cards', lyrics: 'four-lines', dock: 'none',
      columns: 2 },
    'editorial-largo': {
      tree: 'bleed-art|meta+lyric>thin>transport',
      art: 'full-bleed-left', meta: 'right-giant',
      progress: 'thin', controls: 'bottom-left',
      queue: 'on-demand', lyrics: 'feature-right',
      dock: 'none', columns: 2 },
    'centro-sereno': {
      tree: 'center-art>meta+lyric>thin>center-transport',
      art: 'square-center', meta: 'center',
      progress: 'thin', controls: 'center',
      queue: 'on-demand', lyrics: 'center',
      dock: 'none', columns: 1 },
    'galeria-projetor': {
      tree: 'prev|center-art|next>meta+pills>thin>transport+volume',
      art: 'gallery-center', meta: 'center',
      progress: 'thin-wide', controls: 'center',
      queue: 'on-demand', lyrics: 'center',
      dock: 'named-pills', columns: 3 } };
  /* Esqueleto com pesos (flex/grid): tela de ponta a
     ponta, fila com 1fr no Deck/Split, dock/acoes
     ancorado na base, vao final <=15%. */
  function skeletonWeights(raw) {
    const p = presetOf(raw);
    if (p === 'mesa-som') return [1.6, 0.55, 0.25, 0.35];
    if (p === 'editorial-largo') return [1.7, 0.35, 0, 0.3];
    if (p === 'centro-sereno') return [1.5, 0.65, 0, 0.35];
    if (p === 'galeria-projetor')
      return [1.45, 0.7, 0, 0.35];
    if (p === 'compacto') return [1.7, 0.65, 0, 0.35];
    if (p === 'split') return [1, 0.7, 0, 0.4];
    if (p === 'classico') return [0, 0.55, 0, 0.25];
    if (p === 'editorial' || p === 'vinil')
      return [1.4, 0.7, 0, 0.4];
    return [1.5, 1, 0, 1];
  }
  function skeletonSig(raw, landscape) {
    const sp = specOf(raw);
    return [sp.preset, landscape ? 'land' : 'port',
      'backdrop=' + sp.backdropArt, 'flow=' + sp.flowArt,
      'wave=' + sp.waveProgress, 'dock=' + sp.floatingDock,
      'black=' + sp.pureBlack,
      'progress=' + sp.arch.progress,
      'w=' + skeletonWeights(raw).join(',')].join('|');
  }
  function bottomGapFraction(boxes, h) {
    let bottom = 0;
    for (const b of Object.values(boxes || {}))
      if (b[2] > 0 && b[3] > 0)
        bottom = Math.max(bottom, b[1] + b[3]);
    return h <= 0 ? 1 : Math.max(0, (h - bottom) / h);
  }
  const Z = (art, title, lyrics, progress, controls,
      queue, dock) => ({ art, title, lyrics, progress,
      controls, queue, dock });
  const NONE = [0, 0, 0, 0];
  function boxesFor(p, land) {
    if (land && p === 'mesa-som') return Z(
      [.035,.07,.27,.50],[.335,.09,.42,.16],[.335,.30,.42,.22],
      [.035,.66,.93,.10],[.035,.83,.28,.11],
      [.63,.83,.335,.11],NONE);
    if (land && p === 'editorial-largo') return Z(
      [0,0,.39,1],[.44,.10,.50,.24],[.44,.40,.46,.24],
      [.44,.78,.50,.05],[.44,.87,.24,.10],NONE,NONE);
    if (land && p === 'centro-sereno') return Z(
      [.38,.04,.24,.40],[.28,.46,.44,.10],[.28,.57,.44,.12],
      [.28,.76,.44,.04],[.40,.84,.20,.10],NONE,NONE);
    if (land && p === 'galeria-projetor') return Z(
      [.34,.08,.32,.46],[.30,.56,.40,.10],[.30,.67,.40,.08],
      [.14,.80,.72,.04],[.40,.87,.20,.10],NONE,
      [.28,.75,.44,.05]);
    if (land && p === 'split') return Z(
      [.04,.05,.40,.62],[.50,.10,.44,.12],[.50,.25,.44,.16],
      [.50,.50,.44,.04],[.50,.58,.44,.14],NONE,
      [.50,.86,.44,.09]);
    if (land && p === 'compacto') return Z(
      [.05,.08,.26,.42],[.35,.12,.58,.14],[.35,.30,.58,.07],
      [.05,.66,.90,.04],[.26,.74,.48,.11],NONE,
      [.05,.90,.90,.06]);
    if (land) return Z(
      [.04,.06,.40,.66],[.50,.10,.44,.14],[.50,.28,.44,.12],
      [.50,.46,.44,.04],[.50,.55,.44,.16],NONE,
      [.50,.86,.44,.09]);
    if (p === 'mesa-som') return Z(
      [.06,.04,.52,.30],[.06,.37,.88,.10],[.06,.49,.88,.12],
      [.06,.65,.88,.08],[.06,.86,.42,.09],
      [.52,.86,.42,.09],NONE);
    if (p === 'editorial-largo') return Z(
      [0,0,1,.44],[.08,.47,.84,.10],[.08,.59,.84,.08],
      [.08,.70,.84,.03],[.08,.86,.60,.09],NONE,NONE);
    if (p === 'centro-sereno') return Z(
      [.22,.05,.56,.32],[.08,.40,.84,.09],[.08,.51,.84,.10],
      [.08,.66,.84,.04],[.28,.76,.44,.10],NONE,NONE);
    if (p === 'galeria-projetor') return Z(
      [.22,.05,.56,.32],[.08,.40,.84,.09],[.08,.51,.84,.10],
      [.08,.66,.84,.04],[.28,.76,.44,.10],NONE,
      [.08,.62,.84,.04]);
    if (p === 'editorial') return Z(
      [.08,.04,.84,.42],[.08,.48,.84,.08],[.08,.58,.84,.07],
      [.08,.68,.84,.03],[.14,.74,.72,.09],NONE,
      [.08,.88,.84,.07]);
    if (p === 'compacto') return Z(
      [.06,.05,.34,.20],[.44,.07,.50,.13],[.06,.42,.88,.05],
      [.06,.58,.88,.03],[.14,.66,.72,.10],NONE,
      [.06,.90,.88,.06]);
    if (p === 'vinil') return Z(
      [.10,.03,.80,.44],[.08,.50,.84,.08],[.08,.60,.84,.05],
      [.08,.68,.84,.03],[.14,.74,.72,.09],NONE,
      [.08,.88,.84,.07]);
    if (p === 'amoled') return Z(
      [.08,.04,.84,.42],[.08,.49,.84,.08],[.08,.78,.84,.05],
      [.08,.60,.84,.02],[.14,.66,.72,.09],NONE,
      [.08,.88,.84,.07]);
    if (p === 'split') return Z(
      [.08,.03,.84,.40],[.08,.46,.84,.07],[.08,.55,.84,.04],
      [.08,.63,.84,.03],[.14,.70,.72,.09],NONE,
      [.08,.90,.84,.06]);
    return Z([0,0,1,.50],[.08,.515,.84,.075],
      [.08,.60,.84,.045],[.08,.66,.84,.04],
      [.14,.72,.72,.10],NONE,[.10,.875,.80,.075]);
  }
  function layoutBoxes(raw, w, h) {
    const boxes = boxesFor(presetOf(raw), w >= h);
    const out = {};
    for (const k of Object.keys(boxes)) {
      const b = boxes[k];
      out[k] = [b[0]*w, b[1]*h, b[2]*w, b[3]*h];
    }
    return out;
  }
  function specOf(raw) {
    const preset = presetOf(raw);
    const base = { preset, bleedArt: false, discArt: false,
      pureBlack: false, floatingDock: false,
      backdropArt: preset === 'classico',
      flowArt: preset !== 'classico',
      waveProgress: preset === 'classico',
      artFraction: 0.44, sidePad: 38, playSize: 72,
      playRadius: 999, titleSize: 36, spinDisc: false,
      arch: ARCH[preset] };
    if (preset === 'editorial') return Object.assign(base,
      { artFraction: 0.42, sidePad: 54, playSize: 68,
        titleSize: 42 });
    if (preset === 'compacto') return Object.assign(base,
      { artFraction: 0.28, sidePad: 28, playSize: 60,
        titleSize: 28, floatingDock: false });
    if (preset === 'vinil') return Object.assign(base,
      { discArt: true, spinDisc: true, floatingDock: false,
        artFraction: 0.46 });
    if (preset === 'amoled') return Object.assign(base,
      { pureBlack: true, artFraction: 0.34, sidePad: 32 });
    if (preset === 'split') return Object.assign(base,
      { artFraction: 0.38, sidePad: 28, playSize: 64 });
    if (preset === 'mesa-som') return Object.assign(base,
      { waveProgress: true, artFraction: 0.27, sidePad: 54,
        playSize: 64, titleSize: 56 });
    if (preset === 'editorial-largo')
      return Object.assign(base,
        { bleedArt: true, artFraction: 0.39, sidePad: 72,
          playSize: 72, titleSize: 88 });
    if (preset === 'centro-sereno')
      return Object.assign(base,
        { artFraction: 0.30, sidePad: 40,
          playSize: 74, titleSize: 52 });
    if (preset === 'galeria-projetor')
      return Object.assign(base,
        { artFraction: 0.32, sidePad: 48,
          playSize: 64, titleSize: 46 });
    return Object.assign(base, { bleedArt: true,
      floatingDock: true, artFraction: 0.52, playSize: 84,
      playRadius: 24 });
  }
  /* Seletores sob demanda: linha compacta abre sheet com
     previa + radio/grade/swatches, Voltar reverte e
     Confirmar aplica. Nada de lista longa nem "Usar". */
  const SELECTORS = {
    skin: { label: 'Tema', kind: 'swatch' },
    accent: { label: 'Cor de destaque', kind: 'swatch' },
    preset: { label: 'Player', kind: 'grid' },
    canvas: { label: 'Capa animada', kind: 'radio' },
    intensity: { label: 'Movimento', kind: 'radio' },
    density: { label: 'Densidade', kind: 'radio' },
    text: { label: 'Texto', kind: 'radio' } };
  const CANVAS_DESCRIPTIONS = {
    estatico: 'Capa parada, economia máxima',
    pulso: 'Escala leve no play e na troca',
    aurora: 'Luz suave na paleta da capa',
    parallax: 'Câmera lenta na arte em alta qualidade',
    loop: 'Arte animada quando a fonte entrega' };
  function lyricRowVisible(karaoke, line) {
    const s = String(line || '').trim();
    return !!karaoke && !!s && s !== '{note}'
      && s !== 'Buscando letra…'
      && s !== 'Letra não encontrada';
  }
  function selectorOf(family) {
    return SELECTORS[family] || null;
  }
  function coverStyleForMode(mode, hasAnimatedMedia) {
    const m = norm(mode);
    if (m === 'estatico') return 'estatico';
    if (m === 'pulso') return 'pulso';
    if (m === 'aurora' || m === 'atmosfera') return 'aurora';
    if (m === 'loop' || m === 'canvas')
      return hasAnimatedMedia ? 'loop' : 'suave';
    return 'parallax';
  }
  /* Mapeamento da ESCOLHA (seletor), sem perda: Loop
     guardado continua Loop mesmo sem midia animada na
     hora (o fallback suave e so de exibicao, acima).
     Efeito fora dos 5 modos (suave, flutuar, brilho...)
     nao tem modo exato: devolve null pra tela mostrar o
     efeito real e o Voltar restaurar o snapshot exato,
     nunca um modo aproximado por cima dele. */
  function coverStyleForCanvasMode(mode) {
    const m = norm(mode);
    if (m === 'canvas') return 'loop';
    if (m === 'atmosfera') return 'aurora';
    return CANVAS_MODES.includes(m) ? m : 'parallax';
  }
  function canvasModeForCoverStyle(style) {
    const s = norm(style);
    if (s === 'canvas') return 'loop';
    if (s === 'atmosfera') return 'aurora';
    return CANVAS_MODES.includes(s) ? s : null;
  }
  function isPublicHttps(url) {
    const u = String(url || '').trim().toLowerCase();
    if (!u.startsWith('https://') || u.length <= 12)
      return false;
    return !['token=', 'signature=', 'sig=', 'expires=',
      'x-amz-', 'auth=', 'key='].some(b => u.includes(b));
  }
  function loopMayPlay(mediaUrl, level, playing, visible,
      powerSave, memoryHigh) {
    return isPublicHttps(mediaUrl) && level === 'full'
      && !!playing && !!visible && !powerSave && !memoryHigh;
  }
  function intensityOf(raw) {
    return Math.max(0, Math.min(2, Number(raw) || 0));
  }
  function intensityLabel(raw) {
    return ['Leve', 'Normal', 'Forte'][intensityOf(raw)];
  }
  function intensityFactor(raw) {
    return [0.55, 1, 1.5][intensityOf(raw)];
  }
  function densityOf(raw) {
    return norm(raw) === 'compact' ? 'compact'
      : 'comfortable';
  }
  /* Padding inferior exato: respiro + so o que sobrepoe
     (barra fixa do PC visivel fora da tela cheia), uma vez. */
  function scrollBottomPad(o) {
    const c = o || {};
    let pad = Math.max(0, Number(c.base) || 0);
    if (c.barOverlays && c.barVisible && !c.fullscreen)
      pad += Math.max(0, Number(c.overlayBarH) || 0);
    const extra = Math.max(Number(c.navInset) || 0,
      Number(c.imeInset) || 0)
      - Math.max(0, Number(c.consumedInset) || 0);
    if (extra > 0) pad += extra;
    return pad;
  }
  function maxScroll(contentH, viewportH, bottomPad) {
    return Math.max(0, contentH
      + Math.max(0, bottomPad || 0) - viewportH);
  }
  function clampScroll(want, contentH, viewportH, pad) {
    return Math.max(0, Math.min(want,
      maxScroll(contentH, viewportH, pad)));
  }
  function restoredScrollY(saved, contentH, viewportH,
      pad, cleanOpen) {
    return cleanOpen ? 0
      : clampScroll(saved, contentH, viewportH, pad);
  }
  function deferRebuild(modalOpen, interacting,
      lastInteractAt, now) {
    if (modalOpen || interacting) return true;
    return lastInteractAt > 0 && now >= lastInteractAt
      && now - lastInteractAt < 900;
  }
  function restoreFocus(phone, explicitFocus) {
    return !phone || !!explicitFocus;
  }
  const PREVIEW_APP = 'app', PREVIEW_PLAYER = 'player';
  function previewMode(raw) {
    return norm(raw) === PREVIEW_PLAYER
      ? PREVIEW_PLAYER : PREVIEW_APP;
  }
  function previewModeForFamily(family) {
    return ['preset', 'tvpreset', 'phonepreset', 'canvas', 'intensity']
      .includes(norm(family)) ? PREVIEW_PLAYER : PREVIEW_APP;
  }
  function previewStageHeight(mode) {
    return previewMode(mode) === PREVIEW_PLAYER ? 390 : 370;
  }
  function previewArtHeight(preset) {
    const p = presetOf(preset);
    if (p === 'mesa-som') return 150;
    if (p === 'editorial-largo') return 190;
    if (p === 'compacto') return 104;
    if (p === 'vinil') return 164;
    if (p === 'amoled') return 140;
    if (p === 'editorial' || p === 'split') return 156;
    return 176;
  }
  function previewCardHeight(density) {
    return densityOf(density) === 'compact' ? 56 : 76;
  }
  function previewCardGap(density) {
    return densityOf(density) === 'compact' ? 8 : 14;
  }
  const previewShowsQueue = () => false;
  const previewShowsLyrics = () => false;
  const previewShowsSpectrum = () => false;
  const previewControlsCentered = () => true;
  const SKIN_TOKENS = [
    ['#050505', '#0b0b0b', '#171717', '#ffffff', '#a7a7a7'],
    ['#000000', '#0a0a0a', '#141414', '#ffffff', '#b8b8b8'],
    ['#101114', '#15171b', '#1c1e24', '#f4f4f5', '#a1a1aa'],
    ['#0d0716', '#130b22', '#1c1230', '#f5f0ff', '#b8a9d9'],
    ['#04101f', '#07182b', '#0d2338', '#f0f7ff', '#a9c2d9'],
    ['#04120b', '#071a10', '#0d2a1a', '#f0fff5', '#a9d9bb']];
  const KIDS_TOKENS = ['#160a2e', '#1e0f3d', '#2a1b4a',
    '#ffffff', '#d8ccf5'];
  function skinTokens(skin, kids) {
    if (kids || Number(skin) < 0) return KIDS_TOKENS.slice();
    return SKIN_TOKENS[Math.max(0, Math.min(5,
      Number(skin) || 0))].slice();
  }
  function preview(o) {
    const c = o || {};
    return { preset: presetOf(c.preset),
      coverStyle: String(c.coverStyle || 'suave'),
      intensity: intensityOf(c.intensity),
      density: densityOf(c.density),
      skin: c.kids ? -1 : Number(c.skin) || 0,
      accent: Number(c.accent) || 0, kids: !!c.kids,
      mode: previewMode(c.mode) };
  }
  function previewSig(p) {
    return [p.preset, p.coverStyle, p.intensity, p.density,
      p.skin, p.accent, p.kids ? 1 : 0, p.mode].join('|');
  }
  const api = { PRESETS, PC_PRESETS, PRESET_LABELS, PRESET_CHIPS,
    PRESET_DESCRIPTIONS, CANVAS_MODES, CANVAS_CHIPS,
    EDITORIAL_BLOCKS, EDITORIAL_SUPPORT, PREVIEW_ICONS,
    PREVIEW_ICON_LABELS, presetOf, specOf,
    coverStyleForMode, coverStyleForCanvasMode,
    canvasModeForCoverStyle, isPublicHttps, loopMayPlay,
    intensityOf, intensityLabel, intensityFactor,
    densityOf, scrollBottomPad, maxScroll, clampScroll,
    restoredScrollY, deferRebuild, restoreFocus,
    preview, previewSig, PREVIEW_APP, PREVIEW_PLAYER,
    previewMode, previewModeForFamily,
    previewStageHeight, previewArtHeight,
    previewCardHeight, previewCardGap, previewShowsQueue,
    previewShowsLyrics, previewShowsSpectrum,
    previewControlsCentered, skinTokens, ARCH, layoutBoxes, SELECTORS,
    skeletonWeights, skeletonSig, bottomGapFraction,
    lyricRowVisible,
    CANVAS_DESCRIPTIONS, selectorOf };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPersonalization = api;
})(typeof window !== 'undefined' ? window : globalThis);
