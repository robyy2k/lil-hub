'use strict';
/* Logo vivo PREMIUM do Droppi (so PC): o polvo magenta
   FORMA o D do nome e vive como desenho animado.
   Ferramentas: GSAP completo (gratuito desde a 3.13) -
   MorphSVG (tentaculos/cabeca/boca mudam de forma),
   DrawSVG (tentaculo alcanca oculos, "r" e acena),
   MotionPath (bolhas/notas em trajetoria curva),
   CustomBounce + CustomWiggle + EasePack (SlowMo/Rough)
   + elastic (antecipacao, squash-and-stretch, overshoot,
   movimento secundario com atraso em oculos/fone),
   Physics2D (tinta com gravidade).
   Vida continua: respiracao sem osso em camadas, 6
   tentaculos em ritmos proprios, ventosas em onda,
   piscada sonolenta (as vezes dupla), olhar que segue o
   cursor pela janela inteira (cabeca inclina atras,
   oculos atrasados), brilho varrendo as lentes, faíscas
   e bolhas ambientes, letras do "roppi" vivas.
   Estados: peek (espreme no buraco do D e espia), ink
   (clique: tinta + propulsao), adjust (ajeita oculos),
   grab (ventosa puxa o nome), squish (blob elastico),
   wave (acena com o tentaculo) e yawn (boceja, Zzz).
   Com musica tocando ele entra no groove: balanca no
   ritmo, tentaculos dancam e notas sobem. Pausa com
   janela oculta/filme aberto; respeita
   prefers-reduced-motion. Sem rede e sem segredo. */
(function (root) {
  var DUR = { peek: 3900, ink: 2100, adjust: 2800,
    grab: 2400, squish: 2600, wave: 2400, yawn: 3200 };
  var AUTO = ['peek', 'adjust', 'grab', 'squish', 'wave',
    'yawn'];

  /* Poses de morph (mesma estrutura de comandos). */
  var POSE = {
    tentL: [
      'M19 48c-7 8-8 18-4 27 1.8 4 6.4 3.6 7-.8',
      'M19 48c-9.5 7-11.5 17.5-8.4 26.4 1.5 4.4 6.4 4.6 7.8.2',
      'M19 48c-5 9-5 19.5-1 27.4 2 4 6.8 3 7-1.6'],
    tentR: [
      'M55 46c9 8 10 22 2 33-5 7-14 9.6-22 8.6',
      'M55 46c11.4 7 13.4 21.4 6.2 33.4-4.6 7.8-13.4 11-21.8 10.2',
      'M55 46c7.4 9.4 8 23 .6 33-5.4 7.2-14.8 9-22.6 7.4'],
    backL: [
      'M17 58c-8 2-12 9-10 16 1.4 5 7.6 5.4 9.6 1',
      'M17 58c-9 3.4-12.4 11-9.6 17.8 1.8 4.6 7.8 4.4 9.4-.4'],
    backR: [
      'M60 54c8 3 11 11 8 18-2.2 5-8.4 4.4-9.8-.6',
      'M60 54c9 2 12.8 9.6 10.2 17-1.8 5.2-8.2 5.6-10 .8'],
    footL: [
      'M23 85c2.4 3.6 7.4 4.2 10.6 1.2',
      'M23 85c1.6 4.4 6.4 5.8 10.4 3'],
    footR: [
      'M42 86.4c3.2 2.8 8 2.4 10.8-1',
      'M42 86.4c3.8 2.4 8.8 1.4 11-2.4'],
    mouth: [
      'M33.5 46.5q4.6 3.2 9.8-.6',
      'M33.5 46.8q4.8 1.6 9.8-1.4',
      'M34 45.6q4.2 5 9.4 1.4'],
    head: [
      'M16 46c-2-20 8-33 22-33s24 13 22 33c-1 6-8 8-14 5.5-5-2-11-2-16 0-6 2.5-13 .5-14-5.5z',
      'M15.2 46.8c-2.8-20.6 7.6-34.4 22.8-34.4s25.6 13.8 22.8 34.4c-1.2 6.4-8.6 8.2-14.6 5.4-5.2-2.2-11.2-2.2-16.4 0-6 2.8-13.4 1-14.6-5.4z']
  };

  function init(doc) {
    var logo = doc && doc.querySelector('.droppi-logo');
    var gsap = root.gsap;
    if (!logo || !gsap) return null;
    var reduced = typeof root.matchMedia === 'function'
      && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var plugins = ['MorphSVGPlugin', 'DrawSVGPlugin',
      'MotionPathPlugin', 'CustomEase', 'CustomBounce',
      'CustomWiggle', 'Physics2DPlugin']
      .map(function (n) { return root[n]; }).filter(Boolean);
    if (plugins.length) gsap.registerPlugin.apply(gsap, plugins);
    var hasMorph = !!root.MorphSVGPlugin;
    var hasDraw = !!root.DrawSVGPlugin;
    var hasPath = !!root.MotionPathPlugin;
    var hasPhysics = !!root.Physics2DPlugin;
    if (root.CustomBounce) {
      root.CustomBounce.create('droppiLand',
        { strength: 0.55, squash: 2, squashID: 'droppiSquash' });
    }
    if (root.CustomWiggle) {
      root.CustomWiggle.create('droppiWiggle',
        { wiggles: 7, type: 'easeOut' });
    }

    function q(sel) { return logo.querySelector(sel); }
    function qa(sel) {
      return Array.prototype.slice.call(logo.querySelectorAll(sel));
    }
    var mascot = q('.mascot'), octo = q('.octo'),
      octoClip = q('.octo-clip'), face = q('.face'),
      head = q('.head'), glasses = q('.glasses'),
      sweep = q('.glasses-sweep'), gloss = q('.gloss'),
      tentL = q('.tent-left'), tentR = q('.tent-right'),
      backL = q('.tent-back-l'), backR = q('.tent-back-r'),
      footL = q('.tent-foot-l'), footR = q('.tent-foot-r'),
      mouth = q('.mouth'), mouthOpen = q('.mouth-open'),
      shadow = q('.ground-shadow'),
      roppi = logo.querySelector('.roppi-text'),
      inkLayer = q('.ink-layer'), inkCloud = q('.ink-cloud'),
      eyes = qa('.eye'), pupils = qa('.pupil, .spark'),
      suckers = qa('.suckers > g'),
      cheeks = qa('.cheek'),
      tentAdjust = q('.tent-adjust'), adjustCup = q('.adjust-cup'),
      tentGrab = q('.tent-grab'), grabCups = qa('.grab-cups circle'),
      tentWave = q('.tent-wave'),
      phones = qa('.phone'), sparkles = qa('.sparkle'),
      bubbles = qa('.bubble'), notes = qa('.note-g'),
      zzz = qa('.zzz');

    /* Letras do "roppi" vivas, uma a uma. */
    var letters = [];
    if (roppi && !roppi.querySelector('.rl')) {
      var word = roppi.textContent;
      roppi.textContent = '';
      word.split('').forEach(function (ch) {
        var s = doc.createElement('span');
        s.className = 'rl'; s.textContent = ch;
        roppi.appendChild(s); letters.push(s);
      });
    } else if (roppi) letters = qa('.rl');

    gsap.set(mascot, { transformOrigin: '50% 98%' });
    gsap.set(octo, { transformOrigin: '50% 78%' });
    gsap.set(face, { transformOrigin: '50% 50%' });
    gsap.set(glasses, { rotation: -8, transformOrigin: '50% 50%' });
    gsap.set(eyes, { transformOrigin: '50% 50%' });
    gsap.set(suckers, { transformOrigin: '50% 50%' });
    gsap.set(cheeks, { scale: 0.72, transformOrigin: '50% 50%' });
    gsap.set(shadow, { transformOrigin: '50% 50%' });
    gsap.set(sparkles, { scale: 0, transformOrigin: '50% 50%' });
    if (hasDraw) gsap.set([tentAdjust, tentGrab, tentWave],
      { drawSVG: '0% 0%', opacity: 0 });

    /* ---------- IDLE em camadas ---------- */
    var idle = gsap.timeline({ paused: reduced });
    idle.to(mascot, { scaleY: 1.03, scaleX: 0.99,
      duration: 1.7, ease: 'sine.inOut', yoyo: true,
      repeat: -1 }, 0);
    idle.to(head, { scale: 1.02, transformOrigin: '50% 100%',
      duration: 1.7, ease: 'sine.inOut', yoyo: true,
      repeat: -1, delay: 0.2 }, 0);
    idle.to(face, { y: 0.55, duration: 1.7,
      ease: 'sine.inOut', yoyo: true, repeat: -1,
      delay: 0.26 }, 0);
    idle.to(gloss, { x: 1.6, opacity: 0.85, duration: 3.4,
      ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0);
    if (hasMorph) {
      idle.to(head, { morphSVG: POSE.head[1], duration: 1.7,
        ease: 'sine.inOut', yoyo: true, repeat: -1,
        delay: 0.2 }, 0);
      idle.to(tentL, { morphSVG: POSE.tentL[1], duration: 2.05,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0);
      idle.to(tentR, { morphSVG: POSE.tentR[1], duration: 2.5,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.45);
      idle.to(backL, { morphSVG: POSE.backL[1], duration: 2.8,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.2);
      idle.to(backR, { morphSVG: POSE.backR[1], duration: 3.1,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.7);
      idle.to(footL, { morphSVG: POSE.footL[1], duration: 1.7,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.12);
      idle.to(footR, { morphSVG: POSE.footR[1], duration: 1.7,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.3);
      idle.to(mouth, { morphSVG: POSE.mouth[1], duration: 2.7,
        ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0);
    }
    idle.to(suckers, { scale: 1.32, duration: 0.85,
      ease: 'sine.inOut', yoyo: true, repeat: -1,
      stagger: { each: 0.2, repeat: -1, yoyo: true } }, 0);
    idle.to(glasses, { rotation: -5.4, y: 0.8, duration: 1.7,
      ease: 'sine.inOut', yoyo: true, repeat: -1,
      delay: 0.36 }, 0);
    idle.to(phones, { y: 0.9, rotation: 1.2, duration: 1.7,
      ease: 'sine.inOut', yoyo: true, repeat: -1,
      delay: 0.28, stagger: 0.07 }, 0);
    idle.to(shadow, { scaleX: 0.93, opacity: 0.3,
      duration: 1.7, ease: 'sine.inOut', yoyo: true,
      repeat: -1 }, 0);
    idle.to(cheeks, { scale: 0.82, duration: 1.7,
      ease: 'sine.inOut', yoyo: true, repeat: -1,
      delay: 0.2 }, 0);

    /* Ambiente: faiscas, bolhas e brilho nas lentes. */
    var ambient = gsap.timeline({ paused: reduced });
    sparkles.forEach(function (sp, i) {
      ambient.to(sp, { scale: 1, opacity: 0.95, rotation: 40,
          duration: 0.55, ease: 'back.out(2.4)',
          repeat: -1, repeatDelay: 2.6 + i * 1.35,
          yoyo: true }, i * 1.15);
    });
    bubbles.forEach(function (bu, i) {
      var rise = { opacity: 0, duration: 3.6,
        ease: 'sine.inOut', repeat: -1,
        repeatDelay: 3.2 + i * 1.9 };
      if (hasPath) rise.motionPath = {
        path: [{ x: 0, y: 0 }, { x: (i % 2 ? -3 : 3), y: -13 },
          { x: 0, y: -27 }], curviness: 1.6 };
      else { rise.y = -27; rise.x = i % 2 ? -3 : 3; }
      ambient.fromTo(bu, { x: 0, y: 0, opacity: 0.8 },
        rise, 0.8 + i * 1.7);
    });
    ambient.fromTo(sweep, { x: -6, opacity: 0 },
      { x: 52, opacity: 0.5, duration: 0.85,
        ease: 'power2.inOut', repeat: -1, repeatDelay: 5.4 }, 2.2);

    /* Piscada sonolenta + olhar passeando (sem cursor). */
    var blinkTl = null, lookTl = null, cursorActive = 0;
    function blinkLoop() {
      if (reduced) return;
      blinkTl = gsap.timeline({ delay: 2.1 + Math.random() * 2.7,
        onComplete: blinkLoop });
      blinkTl.to(eyes, { scaleY: 0.07, duration: 0.09,
          ease: 'power2.in' })
        .to(eyes, { scaleY: 1, duration: 0.18,
          ease: 'power2.out' });
      if (Math.random() < 0.35) blinkTl
        .to(eyes, { scaleY: 0.07, duration: 0.09,
          ease: 'power2.in' }, '+=0.15')
        .to(eyes, { scaleY: 1, duration: 0.18,
          ease: 'power2.out' });
    }
    function lookLoop() {
      if (reduced) return;
      var spots = [[-1.4, 0.3], [1.5, 0.2], [0.4, -0.8],
        [-0.9, -0.4], [0, 0.55], [1.1, 0.7]];
      var s = spots[Math.floor(Math.random() * spots.length)];
      lookTl = gsap.timeline({ delay: 2.7 + Math.random() * 3.4,
        onComplete: lookLoop });
      if (Date.now() - cursorActive < 5000) return;
      lookTl.to(pupils, { x: s[0], y: s[1], duration: 0.34,
          ease: 'power3.out' })
        .to(face, { x: s[0] * 0.35, duration: 0.5,
          ease: 'power2.out' }, '<0.06')
        .to(pupils, { x: 0, y: 0, duration: 0.55,
          ease: 'power2.inOut' }, '+=1.15')
        .to(face, { x: 0, duration: 0.55,
          ease: 'power2.inOut' }, '<');
    }
    blinkLoop(); lookLoop();

    /* Olhar segue o cursor; cabeca e oculos atrasados. */
    var pupilX = gsap.quickTo(pupils, 'x',
        { duration: 0.35, ease: 'power3.out' }),
      pupilY = gsap.quickTo(pupils, 'y',
        { duration: 0.35, ease: 'power3.out' }),
      faceX = gsap.quickTo(face, 'x',
        { duration: 0.7, ease: 'power3.out' }),
      faceRot = gsap.quickTo(face, 'rotation',
        { duration: 0.9, ease: 'power3.out' }),
      glassRot = gsap.quickTo(glasses, 'rotation',
        { duration: 1.15, ease: 'elastic.out(1, 0.55)' });
    function onMouse(e) {
      if (reduced || busy || grooveOn) return;
      var r = logo.getBoundingClientRect();
      if (!r.width) return;
      var dx = (e.clientX - (r.left + r.width / 2))
          / Math.max(root.innerWidth || 1200, 1),
        dy = (e.clientY - (r.top + r.height / 2))
          / Math.max(root.innerHeight || 800, 1);
      cursorActive = Date.now();
      pupilX(gsap.utils.clamp(-1.7, 1.7, dx * 4.2));
      pupilY(gsap.utils.clamp(-1.1, 1.2, dy * 3.4));
      faceX(gsap.utils.clamp(-1.3, 1.3, dx * 3));
      faceRot(gsap.utils.clamp(-3.4, 3.4, dx * 7));
      glassRot(-8 + gsap.utils.clamp(-2.6, 2.6, dx * 5.4));
    }
    if (!reduced && doc.addEventListener)
      doc.addEventListener('mousemove', onMouse, { passive: true });

    /* ---------- Groove: musica tocando, ele danca ---------- */
    var grooveOn = false, grooveTl = null, notesTl = null;
    function setGroove(on) {
      if (reduced || on === grooveOn) return;
      grooveOn = on;
      if (on) {
        idle.timeScale(2.1);
        grooveTl = gsap.timeline({ repeat: -1 });
        grooveTl.to(mascot, { y: -2.6, rotation: -1.8,
            duration: 0.31, ease: 'sine.out' })
          .to(mascot, { y: 0.6, rotation: 1.8,
            scaleY: 0.97, duration: 0.31, ease: 'sine.inOut' })
          .to(mascot, { y: -2.6, rotation: 1.8,
            scaleY: 1.02, duration: 0.31, ease: 'sine.out' })
          .to(mascot, { y: 0.6, rotation: -1.8,
            scaleY: 0.97, duration: 0.31, ease: 'sine.inOut' });
        notesTl = gsap.timeline({ repeat: -1 });
        notes.forEach(function (n, i) {
          var rise = { opacity: 0, rotation: i % 2 ? -14 : 14,
            duration: 1.9, ease: 'sine.out' };
          if (hasPath) rise.motionPath = {
            path: [{ x: 0, y: 0 },
              { x: i % 2 ? -6 : 6, y: -12 },
              { x: i % 2 ? 2 : -2, y: -25 }], curviness: 1.7 };
          else rise.y = -25;
          notesTl.fromTo(n, { x: 0, y: 0, opacity: 1,
              rotation: 0 }, rise, i * 0.45);
        });
        gsap.to(letters, { y: -2.4, duration: 0.31,
          ease: 'sine.inOut', yoyo: true, repeat: -1,
          stagger: { each: 0.07, repeat: -1, yoyo: true } });
      } else {
        idle.timeScale(1);
        if (grooveTl) grooveTl.kill();
        if (notesTl) notesTl.kill();
        gsap.set(notes, { opacity: 0, x: 0, y: 0, rotation: 0 });
        gsap.to(mascot, { y: 0, rotation: 0, scaleY: 1,
          duration: 0.5, ease: 'elastic.out(1, 0.5)' });
        gsap.killTweensOf(letters);
        gsap.to(letters, { y: 0, duration: 0.4,
          ease: 'elastic.out(1.1, 0.45)', stagger: 0.04 });
      }
    }
    function checkGroove() {
      var np = doc.querySelector('#nowplaying');
      setGroove(!!(np && np.classList.contains('np-playing')
        && !doc.hidden));
    }

    /* ---------- Estados ---------- */
    var busy = false, timer = null, lastGrab = 0;

    function resetAll() {
      gsap.set([mascot, octo], { x: 0, y: 0, rotation: 0,
        scaleX: 1, scaleY: 1 });
      gsap.set(face, { x: 0, y: 0, rotation: 0 });
      gsap.set(glasses, { rotation: -8, y: 0 });
      gsap.set(cheeks, { opacity: 0.5, scale: 0.72 });
      gsap.set(eyes, { scaleY: 1 });
      gsap.set(mouthOpen, { opacity: 0, scale: 0.4 });
      gsap.set(mouth, { opacity: 1 });
      gsap.set(shadow, { scaleX: 1, opacity: 0.38 });
      gsap.set(inkCloud, { opacity: 0, scale: 0.5 });
      gsap.set(zzz, { opacity: 0, x: 0, y: 0, rotation: 0 });
      if (roppi) gsap.set(roppi, { x: -5, y: 12, rotation: 0 });
      gsap.set(letters, { x: 0, y: 0, rotation: 0 });
      if (hasDraw) gsap.set([tentAdjust, tentGrab, tentWave],
        { drawSVG: '0% 0%', opacity: 0 });
      gsap.set([adjustCup].concat(grabCups), { opacity: 0 });
      if (octoClip) octoClip.removeAttribute('clip-path');
      [backL, backR].forEach(function (t) {
        if (t) t.removeAttribute('clip-path'); });
    }

    function run(build) {
      if (busy || reduced) return false;
      busy = true;
      idle.pause(); ambient.pause();
      var tl = gsap.timeline({ onComplete: function () {
        resetAll(); busy = false;
        idle.resume(); ambient.resume();
      } });
      build(tl);
      return true;
    }

    var STATES = {
      peek: function () {
        return run(function (tl) {
          tl.to(octo, { scaleX: 1.12, scaleY: 0.84, y: 3.4,
              duration: 0.34, ease: 'power2.in' })
            .set(octoClip, { attr: { 'clip-path': 'url(#droppi-counter)' } })
            .set([backL, backR], { attr: { 'clip-path': 'url(#droppi-counter)' } })
            .to(octo, { scaleX: 0.48, scaleY: 0.56, y: 15,
              duration: 0.6, ease: 'power3.inOut' })
            .to(octo, { scaleX: 0.62, scaleY: 0.62, y: 12,
              rotation: -6, duration: 0.45,
              ease: 'elastic.out(1, 0.5)' })
            .to(pupils, { x: 1.8, duration: 0.26,
              ease: 'power2.out' }, '<0.15')
            .to(letters, { y: -3, rotation: -4, duration: 0.3,
              ease: 'back.out(3)', stagger: 0.06 }, '<')
            .to(pupils, { x: -1.8, duration: 0.38,
              ease: 'power2.inOut' }, '+=0.4')
            .to(octo, { rotation: 5, duration: 0.34,
              ease: 'sine.inOut' }, '<')
            .to(letters, { y: 0, rotation: 0, duration: 0.6,
              ease: 'elastic.out(1.1, 0.4)', stagger: 0.05 }, '<')
            .to(pupils, { x: 0, duration: 0.26 }, '+=0.35')
            .to(octo, { scaleX: 0.42, scaleY: 0.48, y: 17,
              rotation: 0, duration: 0.3, ease: 'power2.in' })
            .set(octoClip, { attr: { 'clip-path': 'none' } })
            .set([backL, backR], { attr: { 'clip-path': 'none' } })
            .to(octo, { scaleX: 1.08, scaleY: 1.13, y: -3.6,
              duration: 0.44, ease: 'back.out(2.4)' })
            .to(glasses, { rotation: -16, y: -2, duration: 0.2,
              ease: 'power2.out' }, '<')
            .to(glasses, { rotation: -8, y: 0, duration: 0.7,
              ease: 'elastic.out(1.1, 0.38)' }, '<0.2')
            .to(octo, { scaleX: 1, scaleY: 1, y: 0,
              duration: 0.6, ease: 'elastic.out(1, 0.42)' }, '<');
        });
      },

      ink: function () {
        return run(function (tl) {
          tl.to(cheeks, { opacity: 1, scale: 1.35,
              duration: 0.22, ease: 'power2.out' }, 0)
            .to(mascot, { scaleX: 1.11, scaleY: 0.85, y: 4,
              duration: 0.25, ease: 'power2.in' }, 0)
            .add(function () { inkBurst(); }, 0.25)
            .fromTo(inkCloud, { opacity: 0, scale: 0.4,
                transformOrigin: '50% 50%' },
              { opacity: 0.5, scale: 1.25, duration: 0.4,
                ease: 'power2.out' }, 0.25)
            .to(inkCloud, { opacity: 0, scale: 1.7,
              duration: 0.9, ease: 'sine.out' }, 0.65)
            .to(mascot, { scaleX: 0.88, scaleY: 1.16, x: 8,
              y: -15, rotation: 6, duration: 0.4,
              ease: 'power3.out' }, 0.25)
            .to(shadow, { scaleX: 0.66, opacity: 0.15,
              duration: 0.4, ease: 'power2.out' }, 0.25)
            .to(glasses, { rotation: -19, y: -3.4,
              duration: 0.4, ease: 'power2.out' }, 0.25)
            .to(cheeks, { opacity: 0.5, scale: 0.72,
              duration: 0.32 }, 0.36);
          if (hasMorph) {
            tl.to(tentL, { morphSVG: POSE.tentL[2],
                duration: 0.4, ease: 'power2.out' }, 0.25)
              .to(tentR, { morphSVG: POSE.tentR[2],
                duration: 0.4, ease: 'power2.out' }, 0.25)
              .to(mouth, { morphSVG: POSE.mouth[2],
                duration: 0.3 }, 0.25);
          }
          tl.to(mascot, { x: 4.5, y: -9, rotation: 2.4,
              scaleX: 0.96, scaleY: 1.06, duration: 0.36,
              ease: 'sine.out' })
            .to(mascot, { x: 0, y: 0, rotation: 0,
              scaleX: 1, scaleY: 1, duration: 0.9,
              ease: root.CustomBounce ? 'droppiLand'
                : 'bounce.out' })
            .to(glasses, { rotation: -8, y: 0, duration: 0.85,
              ease: 'elastic.out(1.15, 0.36)' }, '<0.12')
            .to(shadow, { scaleX: 1, opacity: 0.38,
              duration: 0.55, ease: 'power2.out' }, '<0.1')
            .to(letters, { y: -4, duration: 0.22,
              ease: 'power2.out', stagger: 0.05 }, '<-0.75')
            .to(letters, { y: 0, duration: 0.7,
              ease: 'elastic.out(1.2, 0.38)', stagger: 0.05 });
          if (hasMorph) {
            tl.to(tentL, { morphSVG: POSE.tentL[0],
                duration: 0.65, ease: 'elastic.out(1, 0.48)' },
                '<-0.7')
              .to(tentR, { morphSVG: POSE.tentR[0],
                duration: 0.65, ease: 'elastic.out(1, 0.48)' },
                '<0.08')
              .to(mouth, { morphSVG: POSE.mouth[0],
                duration: 0.5 }, '<');
          }
        });
      },

      adjust: function () {
        return run(function (tl) {
          if (hasDraw) {
            tl.set(tentAdjust, { opacity: 1 })
              .fromTo(tentAdjust, { drawSVG: '0% 0%' },
                { drawSVG: '0% 100%', duration: 0.7,
                  ease: 'power2.inOut' });
          } else tl.set(tentAdjust, { opacity: 1 });
          tl.to(adjustCup, { opacity: 1, duration: 0.16 }, '-=0.1')
            .to(glasses, { rotation: -14, y: 2.8,
              duration: 0.17, ease: 'power2.in' })
            .to(glasses, { rotation: -3.6, y: -3,
              duration: 0.32, ease: 'back.out(3.2)' })
            .fromTo(sweep, { x: -6, opacity: 0 },
              { x: 52, opacity: 0.65, duration: 0.55,
                ease: 'power2.inOut' }, '<0.05')
            .to(glasses, { rotation: -8, y: 0, duration: 0.55,
              ease: 'elastic.out(1.1, 0.38)' })
            .to(q('.eye-r'), { scaleY: 0.07, duration: 0.1,
              ease: 'power2.in' }, '-=0.5')
            .to(q('.eye-r'), { scaleY: 1, duration: 0.2,
              ease: 'power2.out' }, '+=0.26')
            .to(octo, { rotation: 2.8, y: 1.1, duration: 0.24,
              ease: 'sine.inOut' }, '-=0.34')
            .to(octo, { rotation: -1.8, duration: 0.28,
              ease: 'sine.inOut' })
            .to(octo, { rotation: 0, y: 0, duration: 0.32,
              ease: 'sine.out' });
          if (hasDraw) {
            tl.to(tentAdjust, { drawSVG: '100% 100%',
                duration: 0.58, ease: 'power2.inOut' }, '-=0.58')
              .set(tentAdjust, { opacity: 0 });
          } else tl.to(tentAdjust, { opacity: 0, duration: 0.3 });
          tl.to(adjustCup, { opacity: 0, duration: 0.2 }, '<');
        });
      },

      grab: function () {
        return run(function (tl) {
          if (hasDraw) {
            tl.set(tentGrab, { opacity: 1 })
              .fromTo(tentGrab, { drawSVG: '0% 0%' },
                { drawSVG: '0% 100%', duration: 0.58,
                  ease: 'power2.out' });
          } else tl.set(tentGrab, { opacity: 1 });
          tl.to(grabCups, { opacity: 1, duration: 0.15,
              stagger: 0.07 }, '-=0.12')
            .to(octo, { rotation: -2.8, x: -1.8,
              duration: 0.36, ease: 'power2.in' }, '<');
          if (roppi) {
            tl.to(roppi, { x: -10.5, y: 13, rotation: -1.8,
                duration: 0.36, ease: 'power2.in' }, '<')
              .to(letters, { x: -2.2, rotation: -5,
                duration: 0.36, ease: 'power2.in',
                stagger: 0.045 }, '<')
              .to(roppi, { x: -5, y: 12, rotation: 0,
                duration: 1.05,
                ease: 'elastic.out(1.25, 0.3)' })
              .to(letters, { x: 0, rotation: 0, duration: 1.05,
                ease: 'elastic.out(1.25, 0.3)',
                stagger: 0.055 }, '<');
          }
          tl.to(octo, { rotation: 0, x: 0, duration: 0.75,
              ease: 'elastic.out(1, 0.42)' }, '<0.1');
          if (hasDraw) {
            tl.to(tentGrab, { drawSVG: '100% 100%',
                duration: 0.52, ease: 'power2.inOut' }, '-=0.8')
              .set(tentGrab, { opacity: 0 });
          } else tl.to(tentGrab, { opacity: 0, duration: 0.3 });
          tl.to(grabCups, { opacity: 0, duration: 0.18 }, '<');
        });
      },

      squish: function () {
        return run(function (tl) {
          tl.to(mascot, { scaleX: 1.38, scaleY: 0.47, y: 5.6,
              duration: 0.44, ease: 'power3.in' })
            .to(shadow, { scaleX: 1.34, opacity: 0.46,
              duration: 0.44, ease: 'power2.in' }, '<')
            .to(eyes, { scaleY: 0.22, duration: 0.2 }, '<0.16')
            .to(glasses, { rotation: -3, y: 3.4,
              duration: 0.44, ease: 'power2.in' }, '<');
          if (hasMorph) {
            tl.to(tentL, { morphSVG: POSE.tentL[1],
                duration: 0.44, ease: 'power2.in' }, '<')
              .to(tentR, { morphSVG: POSE.tentR[1],
                duration: 0.44, ease: 'power2.in' }, '<');
          }
          tl.to(mascot, { scaleX: 0.72, scaleY: 1.44, y: -8.4,
              duration: 0.42, ease: 'power3.out' })
            .to(shadow, { scaleX: 0.62, opacity: 0.13,
              duration: 0.42, ease: 'power2.out' }, '<')
            .to(eyes, { scaleY: 1.18, duration: 0.26 }, '<0.1')
            .to(glasses, { rotation: -17, y: -4.4,
              duration: 0.42, ease: 'power2.out' }, '<')
            .to(mascot, { scaleX: 1.19, scaleY: 0.79, y: 3.6,
              duration: 0.32, ease: 'power2.inOut' })
            .to(mascot, { scaleX: 1, scaleY: 1, y: 0,
              duration: 0.95,
              ease: root.CustomWiggle ? 'droppiWiggle'
                : 'elastic.out(1.15, 0.36)' })
            .to(glasses, { rotation: -8, y: 0, duration: 0.8,
              ease: 'elastic.out(1.15, 0.36)' }, '<0.1')
            .to(shadow, { scaleX: 1, opacity: 0.38,
              duration: 0.6 }, '<0.1')
            .to(eyes, { scaleY: 1, duration: 0.3 }, '<');
          if (hasMorph) {
            tl.to(tentL, { morphSVG: POSE.tentL[0],
                duration: 0.75, ease: 'elastic.out(1, 0.46)' },
                '<-0.6')
              .to(tentR, { morphSVG: POSE.tentR[0],
                duration: 0.75, ease: 'elastic.out(1, 0.46)' },
                '<0.08');
          }
        });
      },

      wave: function () {
        return run(function (tl) {
          tl.to(octo, { rotation: 2.2, y: -1, duration: 0.3,
              ease: 'power2.out' }, 0);
          if (hasDraw) {
            tl.set(tentWave, { opacity: 1 }, 0)
              .fromTo(tentWave, { drawSVG: '0% 0%' },
                { drawSVG: '0% 100%', duration: 0.55,
                  ease: 'power2.out' }, 0.05);
          } else tl.set(tentWave, { opacity: 1 }, 0);
          tl.to(tentWave, { rotation: 13,
              transformOrigin: '0% 100%', duration: 0.3,
              ease: 'sine.inOut', yoyo: true, repeat: 5 }, 0.6)
            .to(eyes, { scaleY: 0.55, duration: 0.3 }, 0.6)
            .to(cheeks, { opacity: 0.95, scale: 1.05,
              duration: 0.3 }, 0.6)
            .to(letters, { y: -3.4, duration: 0.28,
              ease: 'back.out(3)', stagger: 0.07 }, 0.65)
            .to(letters, { y: 0, duration: 0.65,
              ease: 'elastic.out(1.15, 0.4)', stagger: 0.06 },
              1.15)
            .to(eyes, { scaleY: 1, duration: 0.3 }, 2.1)
            .to(cheeks, { opacity: 0.5, scale: 0.72,
              duration: 0.35 }, 2.1)
            .to(octo, { rotation: 0, y: 0, duration: 0.45,
              ease: 'elastic.out(1, 0.45)' }, 2.1);
          if (hasDraw) {
            tl.to(tentWave, { drawSVG: '100% 100%', rotation: 0,
                duration: 0.5, ease: 'power2.inOut' }, 2.15)
              .set(tentWave, { opacity: 0 });
          } else tl.to(tentWave, { opacity: 0, rotation: 0,
            duration: 0.35 }, 2.15);
        });
      },

      yawn: function () {
        return run(function (tl) {
          tl.to(eyes, { scaleY: 0.1, duration: 0.5,
              ease: 'power2.inOut' }, 0)
            .to(mouth, { opacity: 0, duration: 0.25 }, 0.15)
            .fromTo(mouthOpen, { opacity: 0, scale: 0.3,
                transformOrigin: '50% 50%' },
              { opacity: 1, scale: 1.25, duration: 0.85,
                ease: 'power2.inOut' }, 0.2)
            .to(octo, { rotation: -3.2, y: 1.8,
              scaleY: 0.96, duration: 0.9,
              ease: 'sine.inOut' }, 0.1)
            .to(glasses, { rotation: -12, y: 2.2,
              duration: 0.9, ease: 'sine.inOut' }, 0.2);
          zzz.forEach(function (z, i) {
            var rise = { opacity: 0, rotation: 10,
              duration: 1.7, ease: 'sine.out' };
            if (hasPath) rise.motionPath = {
              path: [{ x: 0, y: 0 }, { x: 5, y: -8 },
                { x: 2, y: -17 }], curviness: 1.6 };
            else rise.y = -17;
            tl.fromTo(z, { x: 0, y: 0, opacity: 0.95,
                rotation: 0 }, rise, 0.55 + i * 0.5);
          });
          tl.to(mouthOpen, { scale: 0.3, opacity: 0,
              duration: 0.45, ease: 'power2.in' }, 1.85)
            .to(mouth, { opacity: 1, duration: 0.3 }, 2.05)
            .to(octo, { rotation: 0, y: 0, scaleY: 1,
              duration: 0.7, ease: 'elastic.out(1, 0.45)' }, 1.95)
            .to(glasses, { rotation: -8, y: 0, duration: 0.7,
              ease: 'elastic.out(1.1, 0.4)' }, 2.0)
            .to(eyes, { scaleY: 1, duration: 0.4,
              ease: 'power2.out' }, 2.15)
            .to(eyes, { scaleY: 0.1, duration: 0.1,
              ease: 'power2.in' }, 2.7)
            .to(eyes, { scaleY: 1, duration: 0.2,
              ease: 'power2.out' }, 2.85);
        });
      }
    };

    function inkBurst() {
      if (!inkLayer) return;
      var NS = 'http://www.w3.org/2000/svg';
      for (var i = 0; i < 22; i++) {
        var c = doc.createElementNS(NS, 'circle');
        c.setAttribute('class', 'ink-drop');
        c.setAttribute('cx', 18 + Math.random() * 10);
        c.setAttribute('cy', 72 + Math.random() * 10);
        c.setAttribute('r', (1.1 + Math.random() * 3.4).toFixed(2));
        inkLayer.appendChild(c);
        if (hasPhysics) {
          gsap.to(c, { duration: 0.9 + Math.random() * 0.45,
            physics2D: { velocity: 135 + Math.random() * 95,
              angle: -104 - Math.random() * 54, gravity: 255 },
            opacity: 0, scale: 0.35, transformOrigin: '50% 50%',
            ease: 'none',
            onComplete: function () { this.targets()[0].remove(); } });
        } else {
          gsap.to(c, { duration: 0.85, opacity: 0,
            x: -16 - Math.random() * 18, y: 9 + Math.random() * 13,
            onComplete: function () { this.targets()[0].remove(); } });
        }
      }
      /* Faiscas em orbita (MotionPath) no estouro. */
      if (hasPath) sparkles.forEach(function (sp, i) {
        gsap.fromTo(sp, { scale: 0, opacity: 0 },
          { scale: 1.25, opacity: 1, rotation: 90,
            duration: 0.75, ease: 'power2.out',
            motionPath: { path: [{ x: 0, y: 0 },
              { x: (i - 1) * 15, y: -13 - i * 4 },
              { x: (i - 1) * 24, y: -4 }], curviness: 1.8 },
            onComplete: function () {
              gsap.set(sp, { x: 0, y: 0, scale: 0, opacity: 0,
                rotation: 0 }); } });
      });
    }

    function play(state) {
      return !!(STATES[state] && STATES[state]());
    }

    function schedule() {
      if (reduced) return;
      timer = root.setTimeout(function () {
        checkGroove();
        var player = doc.querySelector('#player');
        var watching = player
          && !player.classList.contains('hidden');
        if (!doc.hidden && !watching && !busy && !grooveOn)
          play(AUTO[Math.floor(Math.random() * AUTO.length)]);
        schedule();
      }, 8000 + Math.random() * 7000);
    }
    var grooveTimer = reduced ? null
      : root.setInterval(checkGroove, 1600);

    logo.addEventListener('click', function () { play('ink'); });
    logo.addEventListener('dblclick', function () {
      play('squish'); });
    logo.addEventListener('mouseenter', function () {
      var now = Date.now();
      if (!busy && !reduced && !grooveOn) {
        gsap.to(mascot, { scaleY: 0.94, scaleX: 1.05,
          duration: 0.16, ease: 'power2.out', yoyo: true,
          repeat: 1 });
      }
      if (now - lastGrab > 8000 && play('grab')) lastGrab = now;
    });
    letters.forEach(function (l) {
      l.addEventListener('mouseenter', function () {
        if (busy || reduced || grooveOn) return;
        gsap.to(l, { y: -5, rotation: -6, duration: 0.18,
          ease: 'power2.out', yoyo: true, repeat: 1 });
      });
    });
    schedule();

    return { play: play, setGroove: setGroove,
      stop: function () {
        if (timer) root.clearTimeout(timer);
        if (grooveTimer) root.clearInterval(grooveTimer);
        if (doc.removeEventListener)
          doc.removeEventListener('mousemove', onMouse);
        idle.kill(); ambient.kill();
        if (blinkTl) blinkTl.kill();
        if (lookTl) lookTl.kill();
        setGroove(false);
      } };
  }

  var api = { init: init, DUR: DUR, AUTO: AUTO, POSE: POSE };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.DroppiLogo = api;
  if (typeof document !== 'undefined') {
    var boot = function () { api.instance = init(document); };
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
