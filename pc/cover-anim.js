'use strict';
/* Animacoes da capa dos players (PC + paridade Android em
   CoverAnimCore.java): logica pura, sem DOM/rede/segredo.
   Efeito escolhido em Ajustes > Personalizacao > "Efeito da capa":
   suave, flutuar, respirando, pulso, parallax, brilho,
   inclinado ou desligado. So movimento da capa contida
   em alta qualidade: sem video canvas e sem selo. Nivel efetivo
   cai sozinho: segundo plano/pressao alta de memoria param,
   economia/internet fraca/pressao moderada reduzem (sem
   movimento continuo), movimento reduzido do sistema e
   estatico desligam. Generation guarda troca de faixa:
   resposta velha nunca anima nem aplica por cima da atual.
   Fundo tingido pela cor da capa e so gradiente (sem blur
   nem filtro de fundo novo); fallback e tinta da paleta
   #111018/#1B1926/#8B5CF6, nunca preto/preto nem icone
   quebrado. Nenhuma funcao le token, URL, e-mail ou UID. */
(function (root) {
  const STYLES = ['suave', 'flutuar', 'respirando',
    'pulso', 'parallax', 'brilho', 'inclinado', 'aurora',
    'loop', 'estatico'];
  const LABELS = { suave: 'Suave', flutuar: 'Flutuar',
    respirando: 'Zoom respirando',
    pulso: 'Pulso no ritmo', parallax: 'Parallax leve',
    brilho: 'Brilho varrendo',
    inclinado: 'Inclinar 3D leve',
    aurora: 'Aurora / Atmosfera', loop: 'Canvas / Loop',
    estatico: 'Desligado' };
  const DESCRIPTIONS = {
    suave: 'Desliza e aproxima bem devagar',
    flutuar: 'Sobe e desce de leve, como flutuando',
    respirando: 'Aproxima e afasta respirando',
    pulso: 'Bate de leve no ritmo da música',
    parallax: 'Desloca devagar em diagonal',
    brilho: 'Um brilho passa pela capa',
    inclinado: 'Inclina de leve, efeito 3D discreto',
    aurora: 'Luz suave acompanhando a cor da capa',
    loop: 'Arte animada em loop quando a fonte entrega; '
      + 'sem ela, movimento suave na capa',
    estatico: 'Capa parada, sem movimento' };
  const FALLBACK = ['#111018', '#1B1926', '#8B5CF6'];
  function styleOf(raw) {
    const s = String(raw || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '');
    const alias = { desligado: 'estatico',
      zoomrespirando: 'respirando',
      pulsonoritmo: 'pulso', parallaxleve: 'parallax',
      brilhovarrendo: 'brilho',
      inclinar3dleve: 'inclinado', atmosfera: 'aurora',
      canvas: 'loop', 'canvas/loop': 'loop' };
    if (alias[s]) return alias[s];
    return STYLES.includes(s) ? s : 'suave';
  }
  function nextStyle(raw) {
    return STYLES[(STYLES.indexOf(styleOf(raw)) + 1)
      % STYLES.length];
  }
  /* ctx: {background, memoryHigh, memoryModerate, powerSave,
     weakNet, reducedMotion}. Retorna 'full'|'reduced'|'off'. */
  function levelOf(style, ctx) {
    const c = ctx || {};
    if (styleOf(style) === 'estatico' || c.reducedMotion)
      return 'off';
    if (c.background || c.memoryHigh) return 'off';
    if (c.powerSave || c.weakNet || c.memoryModerate)
      return 'reduced';
    return 'full';
  }
  /* Parametros de uma superficie. playing=false encolhe a
     capa com spring (Apple); pulso so pulsa tocando e em
     nivel cheio; Ken Burns (pan/zoom leve) so no suave
     tocando e em nivel cheio. Reduzido mantem crossfade
     curto e spring discreto, sem movimento continuo. */
  function params(style, level, playing, intensity) {
    const st = styleOf(style);
    const lv = ['full', 'reduced', 'off'].includes(level)
      ? level : 'off';
    const base = { style: st, level: 'off', scale: 1,
      springMs: 0, overshoot: 0, crossfadeMs: 0,
      kenBurns: false, kenMs: 0, kenZoom: 1,
      kenPanPct: 0, pulse: false, pulseMs: 0,
      pulseScale: 1, motion: false, motionMs: 0,
      zoomFrom: 1, zoomTo: 1, panXPct: 0, panYPct: 0,
      rotZ: 0, tiltY: 0, shine: false };
    if (lv === 'off' || st === 'estatico') return base;
    const reduced = lv === 'reduced';
    const pulso = st === 'pulso';
    const pauseScale = pulso ? 0.96 : 0.94;
    const p = Object.assign(base, {
      level: lv,
      scale: playing ? 1 : (reduced
        ? Math.max(pauseScale, 0.97) : pauseScale),
      springMs: reduced ? 220 : (pulso ? 380 : 520),
      overshoot: reduced ? 0.4 : (pulso ? 1.1 : 1.6),
      crossfadeMs: reduced ? 180 : (pulso ? 420 : 640),
      kenMs: 18000, kenZoom: 1.06, kenPanPct: 1.2,
      pulseMs: 2400, pulseScale: 1.035,
      motion: !reduced && !!playing
    });
    if (!p.motion) return p;
    const table = {
      suave: { motionMs: 18000, zoomFrom: 1.01,
        zoomTo: 1.06, panXPct: 1.2, panYPct: 0.8,
        kenBurns: true },
      flutuar: { motionMs: 3600, zoomFrom: 1,
        zoomTo: 1.015, panYPct: 1.4 },
      respirando: { motionMs: 4200, zoomFrom: 1,
        zoomTo: 1.045 },
      pulso: { motionMs: 1200, zoomFrom: 1,
        zoomTo: 1.035, pulse: true },
      parallax: { motionMs: 9000, zoomFrom: 1.05,
        zoomTo: 1.05, panXPct: 2, panYPct: 1.4,
        kenBurns: true },
      brilho: { motionMs: 3800, zoomFrom: 1.01,
        zoomTo: 1.01, shine: true },
      inclinado: { motionMs: 5200, zoomFrom: 1.02,
        zoomTo: 1.02, tiltY: 7, rotZ: 1.2 },
      aurora: { motionMs: 7000, zoomFrom: 1.01,
        zoomTo: 1.03, shine: true },
      loop: { motionMs: 14000, zoomFrom: 1.02,
        zoomTo: 1.07, panXPct: 1.4, panYPct: 1,
        kenBurns: true }
    };
    Object.assign(p, table[st] || {});
    const f = Math.max(0.2, Math.min(2,
      Number(intensity) || 1));
    if (f !== 1) {
      p.zoomFrom = 1 + (p.zoomFrom - 1) * f;
      p.zoomTo = 1 + (p.zoomTo - 1) * f;
      p.panXPct *= f; p.panYPct *= f;
      p.pulseScale = 1 + (p.pulseScale - 1) * f;
      p.tiltY *= f; p.rotZ *= f;
    }
    return p;
  }
  /* Generation da troca de faixa: quem pede guarda o numero;
     so aplica/anima se ele ainda for o atual E a faixa ainda
     for a mesma. Numero velho = resposta descartada. */
  function isCurrent(gen, currentGen, songId, currentSongId) {
    return Number(gen) > 0
      && Number(gen) === Number(currentGen)
      && String(songId || '') !== ''
      && String(songId) === String(currentSongId || '');
  }
  /* Sem capa ou capa que falhou: fundo tingido da paleta da
     casa (nunca buraco preto). Com capa: arte normal, com o
     fallback em cadeia de sempre por baixo. */
  function coverDecision(hasImage, loadFailed) {
    return hasImage && !loadFailed ? 'art' : 'tint-fallback';
  }
  /* Tinta do fundo a partir da cor media da capa: mistura
     com a base #111018 sem blur. Entrada invalida = base. */
  function tint(rgb) {
    const m = Array.isArray(rgb) ? rgb : null;
    if (!m || m.length < 3
        || m.some(v => !Number.isFinite(Number(v))))
      return FALLBACK[0];
    const base = [0x11, 0x10, 0x18];
    const out = base.map((b, i) => {
      const v = Math.max(0, Math.min(255, Number(m[i])));
      return Math.round(b + (v - b) * 0.45);
    });
    return 'rgb(' + out.join(',') + ')';
  }
  /* Sem video canvas (24/12/2026): a capa e sempre a
     imagem contida em alta qualidade com o efeito de
     movimento escolhido. Arte animada de fonte externa
     nao entra mais no player. */
  function animatedArtOf() { return ''; }
  function artMode() { return 'local'; }
  const api = { STYLES, LABELS, DESCRIPTIONS, FALLBACK,
    styleOf, nextStyle,
    levelOf, params, isCurrent, coverDecision, tint,
    animatedArtOf, artMode };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilCoverAnim = api;
})(typeof window !== 'undefined' ? window : globalThis);
