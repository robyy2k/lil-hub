'use strict';
/* Watch Party (PC): cliente WebSocket da sala online,
   alinhado ao protocolo REAL do backend
   (workers/watch-party/README.md + src/room.js).
   Mesma interface de watch-party-transport.js:
     createRoom({nickname, state}) / joinRoom(code,
       {nickname}) / leave() / sendState(state) /
     sendChat(text) / onState/onChat/onParticipants/
     onClosed/onError(cb)
   Protocolo do servidor (autoridade e revision dele):
     POST {base}/api/wp/rooms
       {allowGuestPause, media, playback:{playing,
        positionMs}}
       -> 201 {code, hostToken, hostPeerId, wsPath,
               revision, serverNowMs}
     GET {base}/api/wp/rooms/{code}/ws (upgrade WS);
       primeira mensagem obrigatoria (timeout 10s):
       cliente -> {type:'join', displayName,
                   hostToken?}  (token so do host, so
                   em memoria nesta closure: nunca na
                   URL, log, UI ou retorno; convidado
                   entra sem token e reconexao do host
                   reaproveita o mesmo token)
                  {type:'ping', clientNowMs}
                  {type:'chat', text}
                  {type:'play'|'pause', positionMs}
                  {type:'seek', positionMs} (host)
                  {type:'sync', playing, positionMs}
                    (host, estado periodico)
                  {type:'setMedia', media, playback}
                    (host, troca de conteudo)
                  {type:'setAllowGuestPause', value}
                  {type:'lock', locked} (host)
                  {type:'kick', peerId} (host)
                  {type:'ready', ready, mediaKey}
                  {type:'capabilities', caps:[hash32]}
                  {type:'sourceFailed', cap, mediaKey}
                  {type:'closeMedia'} (host)
                  {type:'leave'}
                  play/pause/seek/sync/setMedia levam
                  intentPlaying e sourceCap (hash da
                  origem atual) quando aplicavel; campo
                  opcional se o backend ainda nao tiver.
       servidor -> {type:'joined', peerId, role,
                    chat:[...buffer], ...snapshot}
                   {type:'state', action, actorPeerId,
                    ...snapshot}
                   snapshot = {code, revision,
                    hostPeerId, hostOnline,
                    allowGuestPause, locked, media,
                    playback:{playing, intentPlaying,
                    waitingReady, allReady, readyCount,
                    participantCount, startAtMs,
                    mediaGeneration, sourceCap,
                    positionMs, updatedAtMs},
                    commonCaps, failedCaps, action,
                    participants:[{peerId, displayName,
                    role, ready, buffering, caps}],
                    serverNowMs} (media null +
                    action closeMedia = host fechou)
                   {type:'chat', seq, peerId,
                    displayName, text, atMs,
                    serverNowMs}
                   {type:'pong', serverNowMs,
                    clientNowMs}
                   {type:'error', code, message}
                   {type:'kicked'} / {type:'left'} /
                   {type:'closed', reason:
                    'host-left'|'expired'|'empty'}
   Traducao pra interface da UI: media vira descriptor,
   playback vira positionMs/playing/updatedAtMs (relogio
   do servidor; clockOffsetMs do ping/pong converte),
   revision e a do servidor e generation e fixa 1 (o
   backend nao tem generation; uma sala = uma encarnacao
   nesta instancia). sendState do host vira setMedia se
   o conteudo trocou, senao sync; convidado so manda
   play/pause e so se allowGuestPause estiver ligado.
   Media/regra so viram "confirmadas" quando o snapshot
   do servidor ecoa: frame enviado fica pendente e, se
   o servidor recusar (error) ou o socket cair antes do
   eco, o proximo sendState reenvia setMedia em vez de
   cair pra sync com a media velha no servidor (era o
   caminho de perder a troca de filme em silencio).
   Pendente sem eco por mais de 6s tambem reenvia.
   Payload sempre canonico e sanitizado pelo transporte/
   nucleo: nunca URL de stream, e-mail ou UID, e nada
   disso e logado nem exposto a UI. Endpoint limpo:
   base https (http/ws so em localhost), sem credencial,
   query ou fragmento; a URL do socket nao leva query.
   Falha de rede/servidor vira o aviso gracioso
   'Sala online indisponível no momento' sem derrubar a
   reproducao local; sem endpoint configurado a selecao
   continua no Loopback local (watch-party-transport.js). */
(function (root) {
  let transportCache = null;
  function transport() {
    if (transportCache) return transportCache;
    if (root.LilWatchPartyTransport) {
      transportCache = root.LilWatchPartyTransport;
      return transportCache;
    }
    if (typeof require === 'function') {
      try {
        transportCache = require('./watch-party-transport');
        return transportCache;
      } catch (e) { /* sem transporte: nao abre sala */ }
    }
    return null;
  }
  let coreCache = null;
  function core() {
    if (coreCache) return coreCache;
    if (root.LilWatchParty) {
      coreCache = root.LilWatchParty;
      return coreCache;
    }
    if (typeof require === 'function') {
      try {
        coreCache = require('./watch-party');
        return coreCache;
      } catch (e) { /* nucleo ausente */ }
    }
    return null;
  }

  const MAX_MESSAGE_CHARS = 64 * 1024;
  const MAX_QUEUED_CHAT = 20;
  const MAX_QUEUED_CONTROL = 20;
  const clone = v => (v == null ? v
    : JSON.parse(JSON.stringify(v)));
  const clamp = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0
      ? Math.max(lo, Math.min(hi, n)) : dflt;
  };

  /* Base limpa do endpoint: aceita https://host[/prefixo]
     e a forma wss:// equivalente (http/ws so localhost,
     via validBaseUrl do transporte). Sufixo /api/wp ou
     /api/wp/rooms colado na configuracao e removido pra
     nao duplicar o caminho. Credencial/query/fragmento
     na base = endpoint invalido, nunca "limpo na marra"
     escondendo segredo. */
  function validEndpoint(raw) {
    const T = transport();
    if (!T) return '';
    let s = String(raw == null ? '' : raw).trim();
    if (/^wss:\/\//i.test(s)) s = 'https://' + s.slice(6);
    else if (/^ws:\/\//i.test(s)) s = 'http://' + s.slice(5);
    let base = T.validBaseUrl(s);
    if (!base) return '';
    base = base.replace(/\/api\/wp\/rooms$/i, '')
      .replace(/\/api\/wp$/i, '');
    return T.validBaseUrl(base);
  }
  function wsUrlFor(base, code) {
    const wsBase = base.replace(/^https:/i, 'wss:')
      .replace(/^http:/i, 'ws:');
    return wsBase + '/api/wp/rooms/'
      + encodeURIComponent(code) + '/ws';
  }

  /* Codigos de erro do servidor (room.js/index.js) ->
     codigos internos ja conhecidos da UI. Mensagem do
     servidor nunca e ecoada: o texto exibido e nosso. */
  const SERVER_ERRORS = {
    'invalid-code': 'invalid-code',
    'invalid-media': 'invalid-state',
    'invalid-chat': 'invalid-chat',
    'not-host': 'not-host',
    'room-full': 'room-full',
    'room-locked': 'room-locked',
    'room-closed': 'room-closed',
    'room-not-found': 'room-not-found',
    'rate-limited': 'rate-limited',
  };
  function mapServerError(code) {
    const key = String(code || '').trim().toLowerCase();
    return SERVER_ERRORS[key] || 'online-unavailable';
  }
  const CLOSE_REASONS = {
    'host-left': 'host-left',
    expired: 'expired',
    empty: 'closed',
  };
  /* Erros que encerram a tentativa/sala sem reconectar. */
  const TERMINAL_ERRORS = ['room-not-found', 'room-closed',
    'room-locked', 'room-full', 'invalid-code'];

  /* Poster no fio segue a regra dura do backend
     (sanitizePosterUrl): https, ou http so em hosts de
     imagem conhecidos. O castSafeImage do PC aceita http
     comum; sem este filtro o servidor rejeitaria a media
     inteira (invalid-media) por causa da capa. */
  function wirePosterUrl(raw) {
    const s = String(raw || '');
    if (!/^http:\/\//i.test(s)) return s;
    try {
      const host = new URL(s).hostname.toLowerCase();
      const ok = host.endsWith('googleusercontent.com')
        || host.endsWith('ytimg.com')
        || host.endsWith('ggpht.com');
      return ok ? s.replace(/^http:/i, 'https:') : '';
    } catch (e) { return ''; }
  }
  function mediaForWire(d) {
    const media = clone(d);
    if (media) media.posterUrl = wirePosterUrl(d.posterUrl);
    return media;
  }
  function mediaKeyOf(d) {
    return d ? [d.kind, d.mediaId, d.season || 0,
      d.episode || 0, d.title || '',
      wirePosterUrl(d.posterUrl)].join('|') : '';
  }
  function cleanPeerId(raw) {
    const s = String(raw || '');
    return /^p_[A-Za-z0-9_-]{1,64}$/.test(s) ? s : '';
  }

  function createWebSocketTransport(opts) {
    const o = opts || {};
    const T = transport();
    if (!T) throw new Error(
      'Sala online indisponível no momento');
    const base = validEndpoint(o.baseUrl);
    if (!base) throw T.partyError('endpoint-invalid');
    const fetchFn = typeof o.fetchFn === 'function'
      ? o.fetchFn
      : (typeof fetch === 'function'
          ? (...a) => fetch(...a) : null);
    const WsCtor = typeof o.WebSocketCtor === 'function'
      ? o.WebSocketCtor
      : (typeof WebSocket !== 'undefined' ? WebSocket
          : null);
    if (!fetchFn || !WsCtor)
      throw T.partyError('online-unavailable');
    const nowFn = typeof o.nowFn === 'function'
      ? o.nowFn : Date.now;
    const randomFn = typeof o.randomFn === 'function'
      ? o.randomFn : Math.random;
    const pingMs = clamp(o.pingMs, 250, 60000, 15000);
    const connectTimeoutMs = clamp(
      o.connectTimeoutMs, 250, 30000, 10000);
    /* Prazo do joined depois de abrir o socket (o
       servidor fecha em 10s sem join). Sem joined nao
       ha sala confirmada: nada de resolver no silencio. */
    const welcomeTimeoutMs = clamp(
      o.welcomeTimeoutMs, 100, 15000, 10000);
    const reconnectBaseMs = clamp(
      o.reconnectBaseMs, 50, 30000, 1000);
    const reconnectMaxMs = Math.max(reconnectBaseMs,
      clamp(o.reconnectMaxMs, 50, 60000, 15000));
    const maxReconnectAttempts = Math.trunc(clamp(
      o.maxReconnectAttempts, 1, 30, 10));

    const t = T._baseTransport('websocket');
    let socket = null;
    let socketOpen = false;
    let joinedOnSocket = false;
    let joinedAtMs = 0;
    let lastSeenAtMs = 0;
    let leaving = false;
    let terminal = false;
    let reconnectTimer = 0;
    let reconnectAttempts = 0;
    let reconnectNotified = false;
    let pingTimer = 0;
    let pendingWelcome = null;
    /* Token do host: so memoria, so no corpo do join. */
    let hostToken = '';
    let peerId = '';
    let hostPeerId = '';
    let allowGuestPause = false;
    let locked = false;
    let hostOnline = false;
    /* Revision do servidor (autoridade) separada da
       ultima revision local enviada: o servidor renumera
       e ecoa pro host sem travar o proximo envio da UI. */
    let serverRevision = 0;
    let lastSentRevision = 0;
    let lastSentGeneration = 0;
    /* serverMediaKey = media CONFIRMADA pelo snapshot do
       servidor (ou pelo POST de criacao). Frame setMedia
       enviado e ainda sem eco fica em pendingMediaKey:
       nao confirma nada sozinho. */
    let serverMediaKey = '';
    let pendingMediaKey = '';
    let pendingMediaAtMs = 0;
    let pendingAllowGuestPause = null;
    let lastChatSeq = 0;
    let joinedChat = [];
    let pendingState = null;
    let pendingChat = [];
    let pendingControl = [];
    /* Gate: caps/ready desejados (so hash/mediaKey),
       reenviados apos joined/reconexao. */
    let desiredCaps = [];
    let desiredReady = null;
    let lastParticipantsJson = '';
    /* Offset relogio do servidor - relogio local, da
       melhor amostra ping/pong (menor RTT). */
    let clockRttMs = Infinity;
    let clockSampleAtMs = 0;
    let pingSentAtMs = 0;

    const unavailable = () =>
      T.partyError('online-unavailable');

    function noteServerNow(serverNowMs, sentAtMs) {
      const srv = Number(serverNowMs);
      if (!Number.isFinite(srv) || srv <= 0) return;
      const now = nowFn();
      if (sentAtMs && (sentAtMs > now
          || now - sentAtMs > 60000))
        sentAtMs = 0;
      if (sentAtMs) {
        const rtt = Math.max(0, now - sentAtMs);
        const stale = now - clockSampleAtMs > 60000;
        if (rtt <= clockRttMs || stale) {
          clockRttMs = rtt;
          clockSampleAtMs = now;
          t._clockOffsetMs = Math.max(-43200000,
            Math.min(43200000, Math.round(
              srv - (sentAtMs + now) / 2)));
        }
      } else if (!clockSampleAtMs) {
        /* Sem amostra ping/pong ainda: aproximacao sem
           correcao de RTT, substituida no primeiro pong. */
        t._clockOffsetMs = Math.max(-43200000,
          Math.min(43200000, Math.round(srv - now)));
      }
    }

    function applyParticipants(list) {
      if (!Array.isArray(list)) return;
      const clean = [];
      list.forEach(p => {
        if (!p || clean.length >= T.MAX_PARTICIPANTS)
          return;
        clean.push({
          peerId: cleanPeerId(p.peerId),
          nickname: T.cleanNickname(
            p.displayName != null ? p.displayName
              : p.nickname),
          role: p.role === 'host' || p.role === 'HOST'
            ? 'HOST' : 'GUEST',
          ready: p.ready === true,
          buffering: p.buffering === true,
          caps: T.cleanCaps(p.caps),
        });
      });
      const json = JSON.stringify(clean);
      if (json === lastParticipantsJson) return;
      lastParticipantsJson = json;
      t._participants = clean;
      t._emit('participants', clean);
    }

    /* Snapshot do servidor (joined/state) -> estado da
       UI. Revision velha descarta o pacote inteiro;
       repetida tambem, salvo joined de reconexao
       (opts.joined): ai o mesmo estado volta pra UI
       ressincronizar/abrir o player de novo. Sala ainda
       sem media: atualiza sala e participantes, mas nao
       inventa descriptor. Snapshot e a verdade do
       servidor: confirma media/regra e limpa pendente
       que ele nao ecoou. */
    function applySnapshot(msg, opts) {
      const revision = Math.trunc(
        Number(msg.revision) || 0);
      if (revision <= 0 || revision < serverRevision)
        return null;
      if (revision === serverRevision
          && !(opts && opts.joined))
        return null;
      serverRevision = revision;
      if (typeof msg.allowGuestPause === 'boolean') {
        allowGuestPause = msg.allowGuestPause;
        pendingAllowGuestPause = null;
      }
      if (typeof msg.locked === 'boolean')
        locked = msg.locked;
      if (typeof msg.hostOnline === 'boolean')
        hostOnline = msg.hostOnline;
      if (cleanPeerId(msg.hostPeerId))
        hostPeerId = cleanPeerId(msg.hostPeerId);
      applyParticipants(msg.participants);
      const playback = msg.playback
        && typeof msg.playback === 'object'
        ? msg.playback : {};
      const hostEntry = t._participants.find(
        p => p.role === 'HOST');
      const gateFields = {
        intentPlaying: typeof playback.intentPlaying
            === 'boolean' ? playback.intentPlaying
          : typeof msg.intentPlaying === 'boolean'
            ? msg.intentPlaying
            : playback.playing === true,
        waitingReady: playback.waitingReady === true
          || msg.waitingReady === true,
        /* Ausente (backend antigo) = sem gate. */
        allReady: typeof playback.allReady === 'boolean'
            ? playback.allReady
          : typeof msg.allReady === 'boolean'
            ? msg.allReady : undefined,
        readyCount: playback.readyCount != null
          ? playback.readyCount : msg.readyCount,
        participantCount: playback.participantCount != null
          ? playback.participantCount
          : msg.participantCount != null
            ? msg.participantCount
            : t._participants.length,
        startAtMs: playback.startAtMs != null
          ? playback.startAtMs : msg.startAtMs,
        mediaGeneration: playback.mediaGeneration != null
          ? playback.mediaGeneration
          : msg.mediaGeneration,
        commonCaps: msg.commonCaps != null
          ? msg.commonCaps : playback.commonCaps,
        failedCaps: msg.failedCaps != null
          ? msg.failedCaps : playback.failedCaps,
        sourceCap: playback.sourceCap != null
          ? playback.sourceCap
          : msg.sourceCap != null ? msg.sourceCap
          : msg.media && msg.media.sourceCap,
        action: msg.action,
      };
      if (!msg.media || typeof msg.media !== 'object') {
        serverMediaKey = '';
        pendingMediaKey = '';
        /* Host fechou o player: estado sem descriptor
           com action closeMedia chega a UI (convidado
           fecha junto e volta pra tela da sala). */
        const closed = T.cleanState(Object.assign({
          descriptor: null, action: 'closeMedia',
          positionMs: playback.positionMs,
          playing: false, intentPlaying: false,
          revision, generation: 1,
          updatedAtMs: playback.updatedAtMs,
          nickname: hostEntry ? hostEntry.nickname
            : t._nickname,
        }, gateFields, { action: 'closeMedia',
          intentPlaying: false, waitingReady: false }));
        if (!closed) return null;
        t._state = clone(closed);
        t._emit('state', closed);
        return closed;
      }
      const state = T.cleanState(Object.assign({
        descriptor: msg.media,
        positionMs: playback.positionMs,
        playing: playback.playing === true,
        revision,
        generation: 1,
        updatedAtMs: playback.updatedAtMs,
        nickname: hostEntry ? hostEntry.nickname
          : t._nickname,
      }, gateFields));
      if (!state) return null;
      serverMediaKey = mediaKeyOf(state.descriptor);
      if (pendingMediaKey === serverMediaKey)
        pendingMediaKey = '';
      else if (opts && opts.joined)
        pendingMediaKey = '';
      t._state = clone(state);
      /* Host tambem recebe o snapshot: e dele que vem
         o gate (readyCount/allReady/startAtMs) pra nao
         furar a espera. A UI do host nao republica eco. */
      t._emit('state', state);
      return state;
    }

    function applyChat(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const seq = Math.trunc(Number(raw.seq) || 0);
      if (seq > 0) {
        if (seq <= lastChatSeq) return null;
        lastChatSeq = seq;
      }
      const msg = T.cleanChatMessage({
        nickname: raw.displayName != null
          ? raw.displayName : raw.nickname,
        text: raw.text,
        atMs: raw.atMs,
      });
      if (msg) t._emit('chat', msg);
      return msg;
    }

    function resetRoom() {
      t._reset();
      hostToken = '';
      peerId = '';
      hostPeerId = '';
      allowGuestPause = false;
      locked = false;
      hostOnline = false;
      joinedOnSocket = false;
      serverRevision = 0;
      lastSentRevision = 0;
      lastSentGeneration = 0;
      serverMediaKey = '';
      pendingMediaKey = '';
      pendingMediaAtMs = 0;
      pendingAllowGuestPause = null;
      lastChatSeq = 0;
      joinedChat = [];
      pendingState = null;
      pendingChat = [];
      pendingControl = [];
      desiredCaps = [];
      desiredReady = null;
      lastParticipantsJson = '';
      reconnectAttempts = 0;
      reconnectNotified = false;
    }

    function stopTimers() {
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = 0;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    }

    function settleWelcome(err) {
      if (!pendingWelcome) return;
      const p = pendingWelcome;
      pendingWelcome = null;
      clearTimeout(p.timer);
      if (err) p.reject(err);
      else p.resolve();
    }

    /* Fechamento terminal vindo do servidor (sala
       encerrada/expirada/expulso) ou reconexao esgotada:
       avisa a UI uma vez, sem tentar reconectar. A
       reproducao local segue livre; quem decide e a UI. */
    function terminalClose(reason, err) {
      if (terminal) return;
      terminal = true;
      stopTimers();
      settleWelcome(err || unavailable());
      const wasInRoom = !!t._code;
      const sock = socket;
      socket = null;
      socketOpen = false;
      joinedOnSocket = false;
      resetRoom();
      if (sock) {
        try { sock.close(1000); } catch (e) {}
      }
      if (err && wasInRoom && !leaving)
        t._emit('error', { code: err.code
          || 'online-unavailable',
          message: err.message });
      if (wasInRoom && !leaving)
        t._emit('closed', { reason });
    }

    function scheduleReconnect() {
      if (leaving || terminal || !t._code
          || reconnectTimer)
        return;
      if (reconnectAttempts >= maxReconnectAttempts) {
        terminalClose('disconnected', unavailable());
        return;
      }
      reconnectAttempts++;
      const grown = reconnectBaseMs
        * Math.pow(2, reconnectAttempts - 1);
      const delay = Math.min(reconnectMaxMs, grown)
        + Math.floor(randomFn()
            * Math.min(250, grown * 0.25));
      if (!reconnectNotified) {
        reconnectNotified = true;
        t._emit('error', { code: 'reconnecting',
          message: 'Conexão com a sala caiu. '
            + 'Tentando reconectar…' });
      }
      reconnectTimer = setTimeout(() => {
        reconnectTimer = 0;
        connect(false).catch(() => scheduleReconnect());
      }, delay);
      if (reconnectTimer
          && typeof reconnectTimer.unref === 'function')
        reconnectTimer.unref();
    }

    function sendRaw(obj) {
      if (!socket || !socketOpen) return false;
      try {
        socket.send(JSON.stringify(obj));
        return true;
      } catch (e) { return false; }
    }

    function sendPing() {
      if (!joinedOnSocket) return false;
      pingSentAtMs = nowFn();
      return sendRaw({ type: 'ping',
        clientNowMs: pingSentAtMs });
    }

    function startPing() {
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (!socket || !socketOpen) return;
        /* Silencio longo (sem pong nem mensagem): fecha
           pra cair no caminho de reconexao com backoff. */
        if (lastSeenAtMs
            && nowFn() - lastSeenAtMs > pingMs * 3) {
          try { socket.close(4001); } catch (e) {}
          return;
        }
        sendPing();
      }, pingMs);
      if (pingTimer
          && typeof pingTimer.unref === 'function')
        pingTimer.unref();
    }

    /* Estado da UI -> mensagens reais do backend.
       Host: setAllowGuestPause se a regra mudou,
       setMedia se o conteudo trocou, senao sync.
       Convidado: play/pause (servidor confere a regra).
       Retorna false se algum frame nao saiu (fica
       pendente e o flush da reconexao reenvia o que
       ainda difere do que o servidor ja tem). */
    function sendStateFrame(state) {
      const intent = typeof state.intentPlaying
          === 'boolean' ? state.intentPlaying
        : state.playing === true;
      const sourceCap = T.cleanCap(state.sourceCap);
      if (t._role !== 'HOST') {
        const frame = {
          type: intent ? 'play' : 'pause',
          playing: intent, intentPlaying: intent,
          positionMs: state.positionMs,
        };
        if (sourceCap) frame.sourceCap = sourceCap;
        return sendRaw(frame);
      }
      let ok = true;
      const desiredAllow = typeof state.allowGuestPause
        === 'boolean' ? state.allowGuestPause
        : pendingAllowGuestPause !== null
          ? pendingAllowGuestPause : allowGuestPause;
      if (desiredAllow !== allowGuestPause
          && desiredAllow !== pendingAllowGuestPause) {
        if (sendRaw({ type: 'setAllowGuestPause',
            value: desiredAllow }))
          pendingAllowGuestPause = desiredAllow;
        else ok = false;
      }
      const key = mediaKeyOf(state.descriptor);
      /* setMedia quando o servidor ainda nao confirmou
         esta media e ela nao esta a caminho; pendente
         velho sem eco (>6s) reenvia, porque frame
         perdido/recusado nao pode virar sync eterno com
         a media antiga. Ja confirmada ou a caminho:
         sync carrega play/pause/posicao. */
      const pendingStale = pendingMediaKey === key
        && nowFn() - pendingMediaAtMs > 6000;
      if (key !== serverMediaKey
          && (key !== pendingMediaKey || pendingStale)) {
        const playback = { playing: intent,
          intentPlaying: intent,
          positionMs: state.positionMs };
        if (sourceCap) playback.sourceCap = sourceCap;
        if (sendRaw({ type: 'setMedia',
            media: mediaForWire(state.descriptor),
            playback })) {
          pendingMediaKey = key;
          pendingMediaAtMs = nowFn();
        } else ok = false;
      } else {
        const frame = { type: 'sync', playing: intent,
          intentPlaying: intent,
          positionMs: state.positionMs };
        if (sourceCap) frame.sourceCap = sourceCap;
        if (!sendRaw(frame)) ok = false;
      }
      return ok;
    }

    function flushPending() {
      if (!joinedOnSocket) return;
      if (desiredCaps.length)
        sendRaw({ type: 'capabilities',
          caps: desiredCaps.slice() });
      if (desiredReady)
        sendRaw({ type: 'ready',
          ready: desiredReady.ready,
          mediaKey: desiredReady.mediaKey });
      if (pendingState) {
        const state = pendingState;
        pendingState = null;
        if (!sendStateFrame(state)) pendingState = state;
      }
      if (pendingControl.length) {
        const queued = pendingControl;
        pendingControl = [];
        queued.forEach(frame => {
          if (sendRaw(frame)) noteControlSent(frame);
          else pendingControl.push(frame);
        });
      }
      if (pendingChat.length) {
        const queued = pendingChat;
        pendingChat = [];
        queued.forEach(text => {
          if (!sendRaw({ type: 'chat', text }))
            pendingChat.push(text);
        });
      }
    }

    function noteControlSent(frame) {
      /* Enviado nao e confirmado: a regra so vira
         allowGuestPause quando o snapshot ecoa. */
      if (frame.type === 'setAllowGuestPause')
        pendingAllowGuestPause = frame.value === true;
      if (frame.type === 'lock')
        locked = frame.locked === true;
    }

    function onMessage(raw) {
      lastSeenAtMs = nowFn();
      if (typeof raw !== 'string'
          || raw.length > MAX_MESSAGE_CHARS)
        return;
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      const type = String(msg.type || '').toLowerCase();
      noteServerNow(msg.serverNowMs,
        type === 'pong'
          ? (Number(msg.clientNowMs) || pingSentAtMs)
          : 0);
      if (type === 'pong') return;
      if (type === 'left') return;
      if (type === 'error') {
        /* Recusa do servidor: nada pendente foi aceito.
           Limpar faz o proximo sendState reenviar
           setMedia/regra em vez de assumir que entrou. */
        pendingMediaKey = '';
        pendingAllowGuestPause = null;
        const err = T.partyError(
          mapServerError(msg.code || msg.error));
        if (pendingWelcome && pendingWelcome.initial) {
          terminal = true;
          stopTimers();
          settleWelcome(err);
          const sock = socket;
          socket = null;
          socketOpen = false;
          joinedOnSocket = false;
          resetRoom();
          if (sock) {
            try { sock.close(1000); } catch (e) {}
          }
        } else if (TERMINAL_ERRORS.includes(err.code)) {
          terminalClose('closed', err);
        } else if (pendingWelcome) {
          /* Erro generico numa reconexao: rejeita a
             tentativa e o backoff decide a proxima. */
          settleWelcome(err);
          const sock = socket;
          socket = null;
          socketOpen = false;
          joinedOnSocket = false;
          if (sock) {
            try { sock.close(4001); } catch (e) {}
          }
        } else {
          /* Erro pontual em sala (not-host, rate-limited,
             invalid-chat): avisa sem derrubar a sala. */
          t._emit('error', { code: err.code,
            message: err.message });
        }
        return;
      }
      if (type === 'kicked') {
        terminalClose('kicked',
          pendingWelcome && pendingWelcome.initial
            ? T.partyError('room-closed') : null);
        return;
      }
      if (type === 'closed') {
        const reason = CLOSE_REASONS[
          String(msg.reason || '').toLowerCase()]
          || 'closed';
        terminalClose(reason,
          pendingWelcome && pendingWelcome.initial
            ? T.partyError(reason === 'expired'
                ? 'room-expired' : 'room-closed')
            : null);
        return;
      }
      if (type === 'joined') {
        const role = msg.role === 'host' ? 'HOST'
          : msg.role === 'guest' ? 'GUEST' : null;
        if (!role || role !== t._role) {
          /* Host sem token valido cai pra convidado no
             servidor: nao aceitar rebaixamento calado
             (sala recriada por outra pessoa, token
             perdido). Encerra gracioso. */
          terminalClose('closed', unavailable());
          return;
        }
        peerId = cleanPeerId(msg.peerId);
        joinedOnSocket = true;
        joinedAtMs = nowFn();
        reconnectNotified = false;
        /* Snapshot do joined e a verdade atual (media +
           playing + posicao projetavel): mesmo com
           revision igual a de antes da queda, volta pra
           UI ressincronizar e o flush abaixo reenvia
           setMedia se o pendente nao entrou. */
        applySnapshot(msg, { joined: true });
        pendingMediaKey = '';
        pendingAllowGuestPause = null;
        /* Buffer de chat da sala: dedupe por seq na
           reconexao; na entrada inicial a UI tambem
           recebe pelo retorno de joinRoom. */
        joinedChat = [];
        (Array.isArray(msg.chat) ? msg.chat : [])
          .forEach(entry => {
            const clean = applyChat(entry);
            if (clean) joinedChat.push(clean);
          });
        settleWelcome(null);
        sendPing();
        flushPending();
        return;
      }
      if (type === 'state') {
        applySnapshot(msg);
        return;
      }
      if (type === 'chat') {
        applyChat(msg);
        return;
      }
      if (type === 'sourcefailed') {
        const cap = T.cleanCap(msg.cap);
        const mediaKey = T.cleanMediaKey(msg.mediaKey);
        if (cap && mediaKey)
          t._emit('sourceFailed', { cap, mediaKey });
      }
      /* Tipo desconhecido: ignora, sem derrubar a sala. */
    }

    function onSocketClose(ev) {
      socket = null;
      socketOpen = false;
      joinedOnSocket = false;
      /* Frame pendente sem eco pode nao ter chegado:
         na reconexao o flush decide pelo snapshot. */
      pendingMediaKey = '';
      pendingAllowGuestPause = null;
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = 0;
      if (leaving || terminal) {
        settleWelcome(unavailable());
        return;
      }
      if (pendingWelcome) {
        /* Caiu antes do joined: entrada nao confirmada.
           O navegador nao expoe o status HTTP do upgrade
           (sala inexistente vira close generico), entao
           so o reason textual conhecido vira erro
           especifico; resto e indisponivel gracioso.
           Erro especifico ja chegou como mensagem error
           antes do close nos casos locked/full. */
        const reason = ev && typeof ev.reason === 'string'
          ? ev.reason : '';
        const mapped = mapServerError(reason);
        const err = mapped !== 'online-unavailable'
          ? T.partyError(mapped) : unavailable();
        if (pendingWelcome.initial) {
          terminal = true;
          stopTimers();
          settleWelcome(err);
          resetRoom();
        } else if (TERMINAL_ERRORS.includes(err.code)) {
          terminalClose('closed', err);
        } else {
          settleWelcome(err);
          scheduleReconnect();
        }
        return;
      }
      if (!t._code) return;
      const code = ev && Number(ev.code);
      if (code === 1000) {
        /* Servidor encerrou limpo sem mensagem: sala
           acabou, nao e queda pra reconectar. */
        terminalClose('closed', null);
        return;
      }
      if (joinedAtMs && nowFn() - joinedAtMs > 30000)
        reconnectAttempts = 0;
      scheduleReconnect();
    }

    /* Abre o socket e manda join como primeira (e unica
       ate o joined) mensagem: host com hostToken em
       memoria, convidado sem. Resolve so no joined. */
    function connect(initial) {
      return new Promise((resolve, reject) => {
        let sock;
        try {
          sock = new WsCtor(wsUrlFor(base, t._code));
        } catch (e) {
          reject(unavailable());
          return;
        }
        socket = sock;
        socketOpen = false;
        joinedOnSocket = false;
        const failTimer = setTimeout(() => {
          if (socket !== sock) return;
          try { sock.close(4001); } catch (e) {}
          if (pendingWelcome) {
            terminal = !!initial;
            settleWelcome(unavailable());
            if (initial) resetRoom();
          }
        }, connectTimeoutMs + welcomeTimeoutMs);
        if (typeof failTimer.unref === 'function')
          failTimer.unref();
        pendingWelcome = {
          initial: !!initial,
          resolve: () => { clearTimeout(failTimer); resolve(); },
          reject: err => {
            clearTimeout(failTimer);
            reject(err);
          },
          timer: failTimer,
        };
        const on = (name, fn) => {
          if (typeof sock.addEventListener === 'function')
            sock.addEventListener(name, fn);
          else sock['on' + name] = fn;
        };
        on('open', () => {
          if (socket !== sock) return;
          socketOpen = true;
          lastSeenAtMs = nowFn();
          const join = { type: 'join',
            displayName: t._nickname };
          if (hostToken) join.hostToken = hostToken;
          if (desiredCaps.length)
            join.caps = desiredCaps.slice();
          sendRaw(join);
          startPing();
        });
        on('message', ev => {
          if (socket !== sock) return;
          onMessage(ev && ev.data);
        });
        on('close', ev => {
          if (socket !== sock) return;
          clearTimeout(failTimer);
          onSocketClose(ev);
        });
        on('error', () => {
          /* Erro de socket sempre vem seguido de close,
             que decide rejeitar/reconectar. */
        });
      });
    }

    async function createOnServer(state, desiredAllow) {
      let res;
      try {
        res = await fetchFn(base + '/api/wp/rooms', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            allowGuestPause: desiredAllow,
            media: mediaForWire(state.descriptor),
            playback: Object.assign({
              playing: typeof state.intentPlaying
                  === 'boolean' ? state.intentPlaying
                : state.playing,
              intentPlaying: typeof state.intentPlaying
                  === 'boolean' ? state.intentPlaying
                : state.playing,
              positionMs: state.positionMs },
              T.cleanCap(state.sourceCap)
                ? { sourceCap: T.cleanCap(state.sourceCap) }
                : {}),
          }),
          credentials: 'omit',
          cache: 'no-store',
        });
      } catch (e) { throw unavailable(); }
      let data = null;
      try { data = await res.json(); } catch (e) {}
      if (!res.ok) {
        const mapped = mapServerError(
          data && (data.code || data.error));
        throw mapped === 'invalid-state'
          ? T.partyError(mapped) : unavailable();
      }
      return data || {};
    }

    t.createRoom = async input => {
      const o2 = input || {};
      if (t._code) await t.leave();
      const state = T.cleanState(o2.state);
      if (!state) throw T.partyError('invalid-state');
      const nickname = T.cleanNickname(o2.nickname);
      state.nickname = nickname;
      const desiredAllow = typeof o2.allowGuestPause
        === 'boolean' ? o2.allowGuestPause
        : o2.state
          && typeof o2.state.allowGuestPause === 'boolean'
          ? o2.state.allowGuestPause
          : o2.state
            && typeof o2.state.guestPauseAllowed
              === 'boolean'
            ? o2.state.guestPauseAllowed : false;
      leaving = false;
      terminal = false;
      desiredCaps = T.cleanCaps(o2.caps
        || (o2.state && o2.state.caps));
      desiredReady = null;
      const data = await createOnServer(state, desiredAllow);
      const c = core();
      const code = c ? c.normalizeCode(data.code)
        : String(data.code || '').trim().toUpperCase();
      /* hostToken opaco: so memoria, so no join, nunca
         retorno/UI/log. Sem token nao ha como provar o
         host: falha graciosa em vez de virar convidado. */
      const token = typeof data.hostToken === 'string'
        && data.hostToken.length >= 16
        && data.hostToken.length <= 128
        ? data.hostToken : '';
      if (!code || (c && !c.isValidCode(code)) || !token)
        throw unavailable();
      hostToken = token;
      hostPeerId = cleanPeerId(data.hostPeerId);
      t._nickname = nickname;
      t._code = code;
      t._role = 'HOST';
      allowGuestPause = desiredAllow;
      noteServerNow(data.serverNowMs, 0);
      serverRevision = Math.max(0,
        Math.trunc(Number(data.revision) || 0));
      /* POST 201 confirma a media inicial da sala. */
      serverMediaKey = mediaKeyOf(state.descriptor);
      pendingMediaKey = '';
      pendingAllowGuestPause = null;
      t._state = clone(state);
      t._state.generation = 1;
      t._state.revision = serverRevision || 1;
      lastSentRevision = state.revision || 0;
      lastSentGeneration = state.generation || 0;
      t._participants = [{ peerId: hostPeerId, nickname,
        role: 'HOST' }];
      lastParticipantsJson =
        JSON.stringify(t._participants);
      try {
        await connect(true);
      } catch (e) {
        resetRoom();
        throw e && e.code ? e : unavailable();
      }
      return { code, role: t._role,
        state: clone(t._state),
        participants: clone(t._participants),
        chat: clone(joinedChat) };
    };

    t.joinRoom = async (rawCode, input) => {
      const o2 = input || {};
      const c = core();
      const code = c ? c.normalizeCode(rawCode)
        : String(rawCode || '').trim().toUpperCase();
      if (!code || (c && !c.isValidCode(code)))
        throw T.partyError('invalid-code');
      if (t._code) await t.leave();
      leaving = false;
      terminal = false;
      hostToken = '';
      desiredCaps = T.cleanCaps(o2.caps);
      desiredReady = null;
      t._nickname = T.cleanNickname(o2.nickname);
      t._code = code;
      t._role = 'GUEST';
      try {
        await connect(true);
      } catch (e) {
        resetRoom();
        throw e && e.code ? e : unavailable();
      }
      return { code, role: t._role,
        state: clone(t._state),
        participants: clone(t._participants),
        chat: clone(joinedChat) };
    };

    t.sendState = async input => {
      if (!t._code || terminal)
        throw T.partyError('not-in-room');
      const state = T.cleanState(input);
      if (!state) throw T.partyError('invalid-state');
      if (t._role !== 'HOST') {
        /* Convidado: so play/pause do mesmo conteudo e
           so com a regra ligada (servidor confere de
           novo e recusa com not-host se desligar). */
        if (mediaKeyOf(state.descriptor) !== serverMediaKey
            || !allowGuestPause)
          throw T.partyError('not-host');
      }
      /* Anti-eco local: revision que nao avanca na mesma
         generation nao atravessa de novo. */
      if (state.generation === lastSentGeneration
          && state.revision <= lastSentRevision)
        return false;
      state.nickname = t._nickname;
      if (input && typeof input.allowGuestPause
          === 'boolean')
        state.allowGuestPause = input.allowGuestPause;
      else if (input && typeof input.guestPauseAllowed
          === 'boolean')
        state.allowGuestPause = input.guestPauseAllowed;
      lastSentRevision = state.revision;
      lastSentGeneration = state.generation;
      if (t._role === 'HOST') t._state = clone(state);
      if (joinedOnSocket && sendStateFrame(state))
        return true;
      /* Reconectando: guarda so o mais recente e manda
         apos o joined; a timeline local nunca trava. */
      pendingState = state;
      return true;
    };

    /* Controles do host (a UI atual do PC nao expoe
       lock/kick; ficam prontos no transporte, com a
       mesma fila graciosa da reconexao). */
    function hostControl(frame) {
      if (!t._code || terminal)
        throw T.partyError('not-in-room');
      if (t._role !== 'HOST')
        throw T.partyError('not-host');
      if (joinedOnSocket && sendRaw(frame)) {
        noteControlSent(frame);
        return true;
      }
      if (pendingControl.length >= MAX_QUEUED_CONTROL)
        throw unavailable();
      pendingControl.push(frame);
      return true;
    }
    t.setAllowGuestPause = async value =>
      hostControl({ type: 'setAllowGuestPause',
        value: value === true });
    t.setLocked = async value =>
      hostControl({ type: 'lock', locked: value === true });
    t.kickParticipant = async targetPeerId => {
      const target = cleanPeerId(targetPeerId);
      if (!target) throw T.partyError('not-in-room');
      return hostControl({ type: 'kick', peerId: target });
    };
    /* Gate: ready/capabilities guardam o desejado e
       reenviam na reconexao; sourceFailed/closeMedia
       entram na fila de controle. So hash/mediaKey. */
    t.sendReady = async input => {
      const o2 = input || {};
      const mediaKey = T.cleanMediaKey(o2.mediaKey);
      if (!mediaKey) return false;
      desiredReady = { ready: o2.ready === true,
        mediaKey };
      if (!t._code || terminal) return false;
      if (joinedOnSocket)
        return sendRaw({ type: 'ready',
          ready: desiredReady.ready, mediaKey });
      return true;
    };
    t.sendCapabilities = async caps => {
      desiredCaps = T.cleanCaps(
        Array.isArray(caps) ? caps : caps && caps.caps);
      if (!t._code || terminal) return false;
      if (joinedOnSocket)
        return sendRaw({ type: 'capabilities',
          caps: desiredCaps.slice() });
      return true;
    };
    t.sendSourceFailed = async input => {
      const o2 = input || {};
      const cap = T.cleanCap(o2.cap);
      const mediaKey = T.cleanMediaKey(o2.mediaKey);
      if (!cap || !mediaKey) return false;
      if (!t._code || terminal)
        throw T.partyError('not-in-room');
      const frame = { type: 'sourceFailed', cap,
        mediaKey };
      if (joinedOnSocket && sendRaw(frame)) return true;
      if (pendingControl.length >= MAX_QUEUED_CONTROL)
        throw unavailable();
      pendingControl.push(frame);
      return true;
    };
    t.closeMedia = async () => {
      if (!t._code || terminal)
        throw T.partyError('not-in-room');
      if (t._role !== 'HOST')
        throw T.partyError('not-host');
      desiredReady = null;
      const frame = { type: 'closeMedia' };
      if (joinedOnSocket && sendRaw(frame)) {
        serverMediaKey = '';
        pendingMediaKey = '';
        pendingState = null;
        return true;
      }
      if (pendingControl.length >= MAX_QUEUED_CONTROL)
        throw unavailable();
      pendingControl.push(frame);
      pendingState = null;
      return true;
    };
    t.allowGuestPause = () =>
      pendingAllowGuestPause !== null
        ? pendingAllowGuestPause : allowGuestPause;
    t.locked = () => locked;
    t.hostOnline = () => hostOnline;
    t.peerId = () => peerId;

    t.sendChat = async text => {
      if (!t._code || terminal)
        throw T.partyError('not-in-room');
      const c = core();
      const clean = c ? c.sanitizeChat(text)
        : (T.cleanChatMessage({ text }) || {}).text;
      if (!clean) throw T.partyError('invalid-chat');
      if (joinedOnSocket
          && sendRaw({ type: 'chat', text: clean }))
        return { nickname: t._nickname, text: clean,
          atMs: nowFn() };
      if (pendingChat.length >= MAX_QUEUED_CHAT)
        throw unavailable();
      pendingChat.push(clean);
      return { nickname: t._nickname, text: clean,
        atMs: nowFn() };
    };

    /* Saida limpa: avisa, fecha 1000, cancela timers e
       nunca reconecta nem emite onClosed pra si mesmo.
       Host saindo fecha a sala no servidor; convidado
       so sai. Token morre com a sala nesta instancia. */
    t.leave = async () => {
      leaving = true;
      terminal = true;
      stopTimers();
      settleWelcome(unavailable());
      const sock = socket;
      socket = null;
      const wasOpen = socketOpen;
      socketOpen = false;
      joinedOnSocket = false;
      resetRoom();
      if (sock) {
        if (wasOpen) {
          try {
            sock.send(JSON.stringify({ type: 'leave' }));
          } catch (e) {}
        }
        try { sock.close(1000); } catch (e) {}
      }
    };

    return t;
  }

  const api = { createWebSocketTransport, validEndpoint,
    wsUrlFor, mapServerError };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilWatchPartyWs = api;
})(typeof window !== 'undefined' ? window : globalThis);
