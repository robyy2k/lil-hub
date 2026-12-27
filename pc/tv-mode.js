'use strict';
/* Modo TV do PC: navegacao por setas do teclado, controle
   remoto (teclas de midia/Voltar) e gamepad, estilo
   TV/projetor -- foco espacial visivel entre cards, menus
   e controles do player, Enter/OK seleciona, Esc/Voltar
   volta em camadas (o Esc continua sendo o do app.js).
   Modulo separado, carregado depois do app.js: nao muda
   nenhuma tela, so escuta teclas em captura quando o modo
   esta ligado e move o foco de verdade (focus()), entao
   clique de mouse, Tab e os handlers existentes seguem
   valendo. Ativa sozinho na primeira seta/controle
   (preferencia 'auto'), F9 liga/desliga de vez
   (preferencia gravada), Esc na tela inicial desliga.
   Logica espacial e mapeamento de teclas sao puros e
   testados em Node pelo test-pc.js. */
(function (root) {
  /* ---------- logica pura ---------- */
  var DIRS = ['up', 'down', 'left', 'right'];

  /* Escolhe o proximo elemento na direcao, estilo TV:
     so entra quem esta de verdade daquele lado (centro
     alem do centro atual), vence quem esta mais perto
     no eixo do movimento e mais alinhado no eixo
     cruzado. Quem se sobrepoe no eixo cruzado (mesma
     fileira/coluna) paga menos pelo desalinhamento --
     e o que faz a seta andar na fileira sem pular pra
     fileira de baixo e descer na mesma coluna.
     rects: [{left, top, right, bottom}]; cur: rect de
     origem; skip: indice a ignorar (o focado). */
  function pickNext(rects, cur, dir, skip) {
    if (!rects || !cur || DIRS.indexOf(dir) < 0) return -1;
    var horiz = dir === 'left' || dir === 'right';
    var sign = (dir === 'right' || dir === 'down') ? 1 : -1;
    var curCx = (cur.left + cur.right) / 2;
    var curCy = (cur.top + cur.bottom) / 2;
    var best = -1, bestScore = Infinity;
    for (var i = 0; i < rects.length; i++) {
      if (i === skip) continue;
      var r = rects[i];
      if (!r) continue;
      var cx = (r.left + r.right) / 2;
      var cy = (r.top + r.bottom) / 2;
      var along = horiz ? (cx - curCx) * sign
        : (cy - curCy) * sign;
      if (along <= 4) continue;
      /* Comecar de verdade daquele lado: elemento largo
         que comeca atras (o seek acima dos controles)
         nao rouba a seta lateral da fileira. */
      var startsBeyond = horiz
        ? (sign > 0 ? r.left > cur.left + 2
          : r.right < cur.right - 2)
        : (sign > 0 ? r.top > cur.top + 2
          : r.bottom < cur.bottom - 2);
      if (!startsBeyond) continue;
      var gap = horiz
        ? (sign > 0 ? r.left - cur.right
          : cur.left - r.right)
        : (sign > 0 ? r.top - cur.bottom
          : cur.top - r.bottom);
      var cross = horiz ? Math.abs(cy - curCy)
        : Math.abs(cx - curCx);
      var overlap = horiz
        ? Math.min(r.bottom, cur.bottom)
          - Math.max(r.top, cur.top)
        : Math.min(r.right, cur.right)
          - Math.max(r.left, cur.left);
      var score = Math.max(gap, 0)
        + cross * (overlap > 0 ? 0.6 : 2.2)
        + (gap < 0 ? -gap * 0.35 : 0);
      if (score < bestScore) {
        bestScore = score; best = i;
      }
    }
    return best;
  }

  /* Tecla -> acao do modo TV. 'back' e o Escape (quem
     fecha em camadas e o app.js; aqui so desliga o modo
     na tela inicial). 'backSoft' sao os Voltar de
     controle remoto/navegador, que viram um Escape
     sintetico pra cair na mesma pilha de Voltar.
     Volume nao entra: e do sistema. */
  function keyAction(key) {
    switch (key) {
      case 'ArrowUp': return 'up';
      case 'ArrowDown': return 'down';
      case 'ArrowLeft': return 'left';
      case 'ArrowRight': return 'right';
      case 'Enter': return 'ok';
      case 'Select': case 'OK': case 'Accept':
        return 'okSoft';
      case 'Escape': return 'back';
      case 'BrowserBack': case 'GoBack':
      case 'XF86Back': case 'Backspace':
        return 'backSoft';
      case 'MediaPlayPause': case 'MediaPlay':
      case 'MediaPause': return 'playpause';
      case 'MediaTrackNext': return 'next';
      case 'MediaTrackPrevious': return 'prev';
      case 'MediaStop': return 'stop';
      case 'MediaFastForward': return 'ff';
      case 'MediaRewind': return 'rew';
      case 'PageDown': return 'pagedown';
      case 'PageUp': return 'pageup';
      case 'Home': return 'home';
      case 'End': return 'end';
      case 'F9': return 'toggle';
      default: return null;
    }
  }

  /* Gamepad padrao (mapping 'standard'): D-pad navega,
     A confirma, B volta, LB/RB paginam, gatilhos
     avancam/voltam 10s, Start/Select play-pause. */
  var PAD_BUTTONS = {
    0: 'okSoft', 1: 'backSoft', 4: 'pageup',
    5: 'pagedown', 6: 'rew', 7: 'ff',
    8: 'playpause', 9: 'playpause',
    12: 'up', 13: 'down', 14: 'left', 15: 'right'
  };
  function stickAction(x, y) {
    var ax = Math.abs(x || 0), ay = Math.abs(y || 0);
    if (Math.max(ax, ay) < 0.55) return null;
    if (ax >= ay) return x > 0 ? 'right' : 'left';
    return y > 0 ? 'down' : 'up';
  }

  /* Preferencia: 'auto' (liga na primeira seta ou
     controle), 'on' (sempre ligado), 'off' (so o F9
     liga). Valor estranho cai pra 'auto'. */
  function cleanPref(v) {
    return (v === 'on' || v === 'off') ? v : 'auto';
  }
  function autoActivates(pref, action) {
    if (cleanPref(pref) === 'off') return false;
    return DIRS.indexOf(action) >= 0
      || action === 'okSoft'
      || action === 'pagedown' || action === 'pageup';
  }

  var api = {
    pickNext: pickNext, keyAction: keyAction,
    stickAction: stickAction, cleanPref: cleanPref,
    autoActivates: autoActivates,
    PAD_BUTTONS: PAD_BUTTONS
  };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilTvModeCore = api;

  /* ---------- camada DOM (so no Electron) ---------- */
  if (typeof document === 'undefined'
      || typeof window === 'undefined') return;

  var PREF_KEY = 'lilhub_tv_mode_pref';
  var pref = 'auto';
  try {
    pref = cleanPref(window.localStorage.getItem(PREF_KEY));
  } catch (e) {}
  var active = false;
  var badge = null, badgeTimer = 0, cursorTimer = 0;
  /* Ultimo foco por escopo: fechar detalhe/modal volta
     pro card/botao de onde saiu, igual TV. */
  var remembered = {};
  var lastScopeId = '';

  function savePref(v) {
    pref = cleanPref(v);
    try { window.localStorage.setItem(PREF_KEY, pref); }
    catch (e) {}
  }
  function $(sel) { return document.querySelector(sel); }
  function shownEl(el) {
    return !!el && !el.classList.contains('hidden');
  }

  function showBadge(text) {
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'tv-mode-badge';
      badge.setAttribute('role', 'status');
      document.body.appendChild(badge);
    }
    badge.textContent = text;
    badge.classList.add('on');
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(function () {
      badge.classList.remove('on');
    }, 3400);
  }

  function armCursorHide() {
    clearTimeout(cursorTimer);
    document.body.classList.remove('tv-cursor-hidden');
    if (!active) return;
    cursorTimer = setTimeout(function () {
      if (active)
        document.body.classList.add('tv-cursor-hidden');
    }, 2600);
  }

  function setActive(on, why) {
    if (active === on) { if (on) armCursorHide(); return; }
    active = on;
    document.body.classList.toggle('tv-mode', on);
    if (on) {
      if (why !== 'quiet')
        showBadge('Modo TV ligado — setas navegam, '
          + 'Enter abre, Esc volta · F9 desliga');
      armCursorHide();
    } else {
      document.body.classList.remove('tv-cursor-hidden');
      clearTimeout(cursorTimer);
      if (why !== 'quiet')
        showBadge('Modo TV desligado · seta ou F9 liga');
    }
  }

  /* Escopo = superficie da frente, na mesma ordem do
     Voltar em camadas do app.js. So o escopo da frente
     recebe foco: seta nunca cai atras de modal/detalhe. */
  function currentScope() {
    var sub = $('#sub-panel');
    if (shownEl($('#patch-notes')))
      return { id: 'patch', roots: [$('#patch-notes')] };
    if (shownEl($('#modal')))
      return { id: 'modal', roots: [$('#modal')] };
    /* Tela exclusiva do convidado da sala (Watch Party):
       superficie da frente enquanto aguarda/pausado. */
    if (shownEl($('#wp-guest')))
      return { id: 'wpguest', roots: [$('#wp-guest')] };
    if (shownEl($('#detail')))
      return { id: 'detail', roots: [$('#detail')] };
    if (shownEl($('#player')) && shownEl(sub))
      return { id: 'sub', roots: [sub] };
    if (shownEl($('#nowplaying')))
      return { id: 'nowplaying',
        roots: [$('#nowplaying')] };
    if (shownEl($('#player')))
      return { id: 'player', roots: [$('#player')] };
    if (shownEl($('#search-pop')))
      return { id: 'search', roots: [$('#search-pop')] };
    var roots = [];
    if ($('#app')) roots.push($('#app'));
    if (shownEl($('#musicbar'))) roots.push($('#musicbar'));
    return { id: 'app', roots: roots };
  }

  /* Clicaveis que nao sao botao/link de verdade (cards,
     linhas, canais): recebem tabindex=-1 ao focar e o
     Enter vira clique neles. Botoes que so aparecem no
     hover dentro do card ficam fora: o card e o alvo. */
  var CLICKABLE = '.card, .mcard, .song, .chan, .ep, '
    + '.chip, .src-row, .hist-row, .lib-card, .bcard, '
    + '.acard2, .pcard, .mquick-tile, .tv-cat, .cs-cat, '
    + '.cs-recent, .uni-recent, .season-pick, '
    + '#suggest > div, #music-suggest > div, '
    + '#mb-cover, #mb-meta, .lyr-line, '
    + '.hero-dots span, [role="button"], [role="tab"], '
    + '[role="switch"], [role="radio"]';
  var CANDIDATES = 'button:not([disabled]), a[href], '
    + 'input:not([disabled]):not([type="hidden"]), '
    + 'select:not([disabled]), '
    + 'textarea:not([disabled]), summary, '
    + '[tabindex]:not([tabindex="-1"]), ' + CLICKABLE;
  var EXCLUDE = '.card-play, .mplay, .mmenu, '
    + '.hscroll-arrow, .hscroll, #video';

  function isVisible(el) {
    /* Retangulo basta: .hidden e display:none (retangulo
       zero) e nao ha visibility:hidden no CSS. Sem
       getComputedStyle por candidato: seta repetida em
       grade grande nao pode engasgar PC fraco. Botao
       opacity:0 de hover ganha opacity:1 ao focar. */
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (el.closest && el.closest('[aria-hidden="true"]'))
      return false;
    return true;
  }

  function candidates(scope) {
    var out = [], seen = new Set();
    scope.roots.forEach(function (rootEl) {
      if (!rootEl) return;
      rootEl.querySelectorAll(CANDIDATES).forEach(
        function (el) {
          if (seen.has(el)) return;
          seen.add(el);
          if (el.matches(EXCLUDE)) return;
          /* tabindex=-1 posto por nos num clicavel vale;
             o -1 dos outros (setinhas da fileira) nao. */
          if (el.getAttribute('tabindex') === '-1'
              && !el.dataset.tvFocusable
              && !el.matches(CLICKABLE)) return;
          if (isVisible(el)) out.push(el);
        });
    });
    return out;
  }

  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top,
      right: r.right, bottom: r.bottom };
  }

  function focusEl(el, opts) {
    if (!el) return false;
    if (!el.matches('button, a[href], input, select, '
        + 'textarea, summary, [tabindex]')) {
      el.setAttribute('tabindex', '-1');
      el.dataset.tvFocusable = '1';
    }
    el.focus({ preventScroll: true });
    if (opts && opts.scroll === false) {
      remember(el);
      return document.activeElement === el;
    }
    /* Fileira horizontal: centraliza o card nela em vez
       de deixar cortado na borda. Rolagem seca (sem
       animacao) pra seta repetida nao medir retangulo
       no meio do movimento. */
    var scroller = el.closest && el.closest('.hscroll');
    if (scroller && scroller !== el) {
      var r = el.getBoundingClientRect();
      var s = scroller.getBoundingClientRect();
      scroller.scrollLeft += (r.left + r.width / 2)
        - (s.left + s.width / 2);
    }
    if (el.scrollIntoView)
      el.scrollIntoView({ block: 'nearest',
        inline: 'nearest', behavior: 'auto' });
    remember(el);
    armCursorHide();
    return document.activeElement === el;
  }

  /* Guarda onde o foco estava no escopo, com chave
     estavel (id ou tipo|id do card) pra reencontrar o
     mesmo item se a tela redesenhar e trocar o no. */
  function remember(el) {
    var scope = currentScope();
    var key = '';
    if (el.dataset && el.dataset.id)
      key = (el.dataset.type || '') + '|' + el.dataset.id;
    remembered[scope.id] = { el: el, id: el.id || '',
      key: key };
    lastScopeId = scope.id;
  }

  /* Primeiro foco sensato de cada superficie. */
  function initialEl(scope, list) {
    var prefs = {
      player: ['#vc-play', '#player-close'],
      detail: ['.btn.green', '.detail-card .btn',
        '.src-row'],
      modal: ['.btn.green', 'button'],
      wpguest: ['#wp-guest-retry:not(.hidden)',
        '#wp-guest-leave', 'button'],
      patch: ['#patch-continue', 'button'],
      search: ['#search', '#suggest > div'],
      nowplaying: ['#np-play', 'button'],
      sub: ['button', 'select'],
      app: ['.card', '.mcard', '.song', '.chan',
        '.nav.on', 'button']
    }[scope.id] || ['button'];
    for (var i = 0; i < prefs.length; i++) {
      for (var j = 0; j < list.length; j++)
        if (list[j].matches(prefs[i])) return list[j];
    }
    return list[0] || null;
  }

  function restoreOrInitial(scope, list) {
    var mem = remembered[scope.id];
    if (mem) {
      if (mem.el && mem.el.isConnected
          && list.indexOf(mem.el) >= 0)
        return mem.el;
      if (mem.id) {
        for (var i = 0; i < list.length; i++)
          if (list[i].id === mem.id) return list[i];
      }
      if (mem.key) {
        for (var k = 0; k < list.length; k++) {
          var d = list[k].dataset || {};
          if (d.id && ((d.type || '') + '|' + d.id)
              === mem.key) return list[k];
        }
      }
    }
    return initialEl(scope, list);
  }

  /* Memoria de retorno: seta contraria a anterior volta
     pro elemento de onde veio (play -> cima -> seek ->
     baixo -> play, mesmo o seek sendo largo e o centro
     dele cair em outro controle). */
  var lastFrom = null, lastDir = '';
  var OPPOSITE = { up: 'down', down: 'up',
    left: 'right', right: 'left' };
  function move(dir) {
    var scope = currentScope();
    var list = candidates(scope);
    if (!list.length) return false;
    var cur = document.activeElement;
    var at = list.indexOf(cur);
    if (at < 0) {
      /* Sem foco (abriu a tela, player acordou do idle):
         primeira seta so mostra onde o foco esta. */
      lastFrom = null; lastDir = '';
      return focusEl(restoreOrInitial(scope, list));
    }
    if (OPPOSITE[dir] === lastDir && lastFrom
        && lastFrom !== cur
        && list.indexOf(lastFrom) >= 0) {
      var backTo = lastFrom;
      lastFrom = cur; lastDir = dir;
      return focusEl(backTo);
    }
    var rects = list.map(rectOf);
    var next = pickNext(rects, rects[at], dir, at);
    if (next < 0) return true; /* borda: fica, sem volta */
    lastFrom = cur; lastDir = dir;
    return focusEl(list[next]);
  }

  function pageMove(dirSign) {
    var scope = currentScope();
    var list = candidates(scope);
    if (!list.length) return false;
    var cur = document.activeElement;
    var at = list.indexOf(cur);
    if (at < 0)
      return focusEl(restoreOrInitial(scope, list));
    var r = rectOf(cur);
    var dy = dirSign * window.innerHeight * 0.8;
    var ghost = { left: r.left, right: r.right,
      top: r.top + dy, bottom: r.bottom + dy };
    var rects = list.map(rectOf);
    /* Alvo uma tela adiante: quem esta mais perto do
       fantasma na mesma coluna; sem ninguem, ultima
       fileira da direcao. */
    var best = -1, bestScore = Infinity;
    rects.forEach(function (c, i) {
      if (i === at) return;
      var cy = (c.top + c.bottom) / 2;
      var gy = (ghost.top + ghost.bottom) / 2;
      if ((cy - (r.top + r.bottom) / 2) * dirSign <= 4)
        return;
      var score = Math.abs(cy - gy)
        + Math.abs((c.left + c.right) / 2
          - (r.left + r.right) / 2) * 1.5;
      if (score < bestScore) {
        bestScore = score; best = i;
      }
    });
    if (best >= 0) focusEl(list[best]);
    return true;
  }

  function clickEl(el) {
    if (!el) return false;
    el.click();
    return true;
  }

  /* OK: botao/link/campo nativo com Enter de verdade e
     do navegador (nao clicar de novo = nao disparar
     duas vezes). Clicavel de div e OK de controle
     remoto/gamepad viram clique aqui. */
  function ok(fromKeyboardEnter) {
    var scope = currentScope();
    var list = candidates(scope);
    var cur = document.activeElement;
    if (!cur || list.indexOf(cur) < 0) {
      focusEl(restoreOrInitial(scope, list));
      return true;
    }
    var native = cur.matches(
      'button, a[href], summary, input, select, textarea');
    if (fromKeyboardEnter && native) return false;
    if (cur.matches('input, textarea')) return true;
    return clickEl(cur);
  }

  function sendEscape() {
    var e = new window.KeyboardEvent('keydown',
      { key: 'Escape', code: 'Escape', bubbles: true,
        cancelable: true });
    e.__tvSynthetic = true;
    document.dispatchEvent(e);
  }

  function back() {
    var scope = currentScope();
    if (scope.id === 'app') {
      /* Na inicial, Voltar desliga o modo TV sem apagar
         a preferencia (Esc de verdade tambem cai aqui);
         seta religa, F9 e que desliga de vez. */
      if (active) setActive(false);
      return true;
    }
    sendEscape();
    return true;
  }

  /* Midia: o app ja ouve MPRIS/MediaSession pra musica;
     aqui cobre o controle que manda tecla e o player de
     video, que a MediaSession nao comanda. Clica nos
     botoes de verdade pra nao duplicar regra nenhuma. */
  var lastMedia = { action: '', at: 0 };
  function media(action) {
    var now = Date.now();
    if (lastMedia.action === action
        && now - lastMedia.at < 350) return true;
    lastMedia = { action: action, at: now };
    var playerOpen = shownEl($('#player'));
    if (action === 'playpause') {
      if (playerOpen) return clickEl($('#vc-play'));
      if (shownEl($('#musicbar')))
        return clickEl($('#mb-play'));
      return false;
    }
    if (action === 'next') {
      if (playerOpen && $('#vc-next'))
        return clickEl($('#vc-next'));
      return clickEl($('#mb-next'));
    }
    if (action === 'prev') {
      if (playerOpen) return clickEl($('#vc-back10'));
      return clickEl($('#mb-prev'));
    }
    if (action === 'ff') {
      if (playerOpen) return clickEl($('#vc-fwd10'));
      return false;
    }
    if (action === 'rew') {
      if (playerOpen) return clickEl($('#vc-back10'));
      return false;
    }
    if (action === 'stop') {
      var v = $('#video');
      if (playerOpen && v && !v.paused)
        return clickEl($('#vc-play'));
      return false;
    }
    return false;
  }

  function runAction(action, fromKeyboardEnter) {
    if (DIRS.indexOf(action) >= 0) return move(action);
    switch (action) {
      case 'ok': return ok(true);
      case 'okSoft': return ok(false);
      case 'backSoft': return back();
      case 'playpause': case 'next': case 'prev':
      case 'stop': case 'ff': case 'rew':
        return media(action);
      case 'pagedown': return pageMove(1);
      case 'pageup': return pageMove(-1);
      case 'home': case 'end': {
        var scope = currentScope();
        var list = candidates(scope);
        if (!list.length) return false;
        return focusEl(action === 'home'
          ? initialEl(scope, list)
          : list[list.length - 1]);
      }
      default: return false;
    }
  }

  function typingTarget(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toLowerCase();
    var type = String(el.type || '').toLowerCase();
    return (tag === 'input' && type !== 'range'
      && type !== 'checkbox' && type !== 'radio'
      && type !== 'button')
      || tag === 'textarea' || !!el.isContentEditable;
  }

  /* Captura: precisa ganhar do seek por seta e do
     Espaco do app.js e da rolagem da fileira focada,
     mas perde da guarda do carregamento central e do
     descanso de tela, registrados antes no app.js --
     com eles na tela, seta nao navega atras. */
  document.addEventListener('keydown', function (e) {
    if (e.__tvSynthetic) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var action = keyAction(e.key);
    if (!action) return;
    if (action === 'toggle') {
      e.preventDefault(); e.stopPropagation();
      if (active) { savePref('off'); setActive(false); }
      else {
        savePref('on'); setActive(true);
        var scope = currentScope();
        focusEl(restoreOrInitial(scope, candidates(scope)));
      }
      return;
    }
    var target = e.target;
    var typing = typingTarget(target);
    var isSelect = target && target.tagName === 'SELECT';
    var isRange = target && target.tagName === 'INPUT'
      && String(target.type).toLowerCase() === 'range';
    if (!active) {
      /* Midia e Voltar de controle funcionam mesmo com
         o modo desligado, sem ligar o modo: play/pause
         no player de video (a MediaSession so comanda
         a musica) e Voltar fecha a superficie da
         frente. */
      if (!typing && (action === 'playpause'
          || action === 'next' || action === 'prev'
          || action === 'stop' || action === 'ff'
          || action === 'rew')) {
        if (media(action)) {
          e.preventDefault(); e.stopPropagation();
        }
        return;
      }
      if (action === 'backSoft' && !typing
          && currentScope().id !== 'app') {
        e.preventDefault(); e.stopPropagation();
        sendEscape();
        return;
      }
      /* Digitando, seta lateral e do cursor: nao liga.
         Cima/baixo saindo do campo ja e navegacao. */
      var wakes = autoActivates(pref, action)
        && !(typing && (action === 'left'
          || action === 'right'))
        && !(isRange && (action === 'left'
          || action === 'right'))
        && !(isSelect && (action === 'up'
          || action === 'down'));
      if (!wakes) return;
      setActive(true);
    }
    if (action === 'back') {
      /* Escape e do app (Voltar em camadas); na tela
         inicial ele so desliga o modo TV. Nao barra a
         propagacao: o app precisa receber. */
      if (currentScope().id === 'app' && active)
        setActive(false);
      return;
    }
    if (typing) {
      /* No campo: lateral/home/end sao do texto; cima e
         baixo navegam (busca -> sugestoes, formulario
         -> proximo campo). Textarea fica com as quatro:
         sao linhas do texto. Enter e do campo/app. */
      if (target.tagName === 'TEXTAREA'
          || target.isContentEditable) return;
      if (action !== 'up' && action !== 'down') return;
    }
    if (isSelect && (action === 'up' || action === 'down'))
      return; /* select fechado: cima/baixo troca valor */
    if (isRange && (action === 'left' || action === 'right'))
      return; /* slider focado: lateral ajusta o valor */
    if (action === 'backSoft' && typing) return;
    var handled = runAction(action, true);
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  /* Mouse continua dono quando quer: mexer mostra o
     cursor, clicar foca o alvo pra seta continuar
     dali. Nao desliga o modo. */
  document.addEventListener('mousemove', function () {
    if (active) armCursorHide();
  }, { passive: true });
  document.addEventListener('click', function (e) {
    if (!active || !e.target.closest) return;
    var el = e.target.closest(CANDIDATES);
    if (el && !el.matches(EXCLUDE)
        && document.activeElement !== el
        && !typingTarget(el))
      focusEl(el, { scroll: false });
  }, true);

  /* Sugestao de busca some 180ms depois do blur do
     campo; com o foco indo pra sugestao ela tem que
     ficar. Segura o blur so nesse caminho. */
  document.addEventListener('blur', function (e) {
    if (!active || !e.relatedTarget
        || !e.relatedTarget.closest) return;
    if (e.relatedTarget.closest(
        '#suggest, #music-suggest'))
      e.stopPropagation();
  }, true);

  /* Tela trocou (abriu/fechou overlay, redesenhou e o
     foco caiu pro body): devolve o foco pra superficie
     da frente, sem roubar de quem esta digitando nem
     acordar o player em idle (foco la dentro religa a
     interface; quem acorda e a proxima tecla). */
  var refocusTimer = 0;
  function maybeRefocus() {
    if (!active) return;
    var scope = currentScope();
    var ae = document.activeElement;
    var scopeChanged = scope.id !== lastScopeId;
    var focusLost = !ae || ae === document.body
      || !ae.isConnected;
    if (!scopeChanged && !focusLost) return;
    if (typingTarget(ae)) { lastScopeId = scope.id; return; }
    if (scope.id === 'player'
        && $('#player').classList.contains('idle')) {
      lastScopeId = scope.id; return;
    }
    var list = candidates(scope);
    if (!list.length) return;
    if (list.indexOf(ae) >= 0) {
      lastScopeId = scope.id; return;
    }
    focusEl(restoreOrInitial(scope, list));
  }
  if (window.MutationObserver) {
    var mo = new MutationObserver(function () {
      clearTimeout(refocusTimer);
      refocusTimer = setTimeout(maybeRefocus, 70);
    });
    ['patch-notes', 'modal', 'wp-guest', 'detail',
      'nowplaying', 'player', 'search-pop', 'view',
      'musicbar']
      .forEach(function (id) {
        var el = document.getElementById(id);
        if (el) mo.observe(el, { attributes: true,
          attributeFilter: ['class'], childList: true,
          subtree: id === 'view' });
      });
  }

  /* Gamepad: poll so com controle conectado. Botao e
     analogico repetem como tecla segurada (espera
     maior, depois repete). */
  var padRaf = 0, padState = {};
  function padStep() {
    padRaf = 0;
    var pads = navigator.getGamepads
      ? navigator.getGamepads() : [];
    var any = false, now = Date.now();
    for (var p = 0; p < pads.length; p++) {
      var pad = pads[p];
      if (!pad || !pad.connected) continue;
      any = true;
      var pressed = {};
      pad.buttons.forEach(function (b, i) {
        var action = PAD_BUTTONS[i];
        if (action && (b.pressed || b.value > 0.5))
          pressed[action] = true;
      });
      var stick = stickAction(pad.axes[0], pad.axes[1]);
      if (stick) pressed[stick] = true;
      Object.keys(pressed).forEach(function (action) {
        var st = padState[action];
        if (!st) {
          padState[action] = { since: now, last: now };
          if (!active && pref !== 'off')
            setActive(true);
          if (active) runAction(action, false);
        } else if (now - st.since > 380
            && now - st.last > 140) {
          st.last = now;
          if (active && DIRS.indexOf(action) >= 0)
            runAction(action, false);
        }
      });
      Object.keys(padState).forEach(function (action) {
        if (!pressed[action]) delete padState[action];
      });
    }
    if (any) padRaf = requestAnimationFrame(padStep);
  }
  window.addEventListener('gamepadconnected', function () {
    if (!padRaf) padRaf = requestAnimationFrame(padStep);
  });
  window.addEventListener('gamepaddisconnected',
    function () { padState = {}; });

  root.LilTvMode = {
    isOn: function () { return active; },
    pref: function () { return pref; },
    enable: function () {
      savePref('on'); setActive(true);
      var scope = currentScope();
      focusEl(restoreOrInitial(scope, candidates(scope)));
    },
    disable: function () {
      savePref('off'); setActive(false);
    },
    toggle: function () {
      if (active) this.disable(); else this.enable();
    },
    move: function (dir) {
      if (!active) setActive(true);
      return move(dir);
    },
    focusFirst: function () {
      var scope = currentScope();
      return focusEl(restoreOrInitial(
        scope, candidates(scope)));
    }
  };

  if (pref === 'on') {
    /* Ligado de vez: entra ja no modo, mas o foco so
       pousa depois da abertura assentar e se ninguem
       estiver digitando/clicando. */
    setActive(true, 'quiet');
    setTimeout(function () {
      if (!active) return;
      var ae = document.activeElement;
      if (ae && ae !== document.body) return;
      var scope = currentScope();
      focusEl(restoreOrInitial(scope, candidates(scope)));
    }, 700);
  }
})(typeof window !== 'undefined' ? window : globalThis);
