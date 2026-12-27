'use strict';
/* Watch Party (PC): transporte desacoplado da sala.
   A UI (app.js) so conhece esta interface:
     createRoom({nickname, state, caps}) /
     joinRoom(code, {nickname, caps})
     leave() / sendState(state) / sendChat(text)
     sendReady({ready, mediaKey}) /
     sendCapabilities(caps) /
     sendSourceFailed({cap, mediaKey}) / closeMedia()
     onState/onChat/onParticipants/onClosed/onError/
     onSourceFailed(cb)
       -> devolvem funcao pra cancelar a inscricao
   Payload que atravessa: descriptor sanitizado pelo nucleo
   (watch-party.js: kind/mediaId/title/posterUrl/season/
   episode) + positionMs/playing/revision/generation/
   updatedAtMs + apelido. Nada de senha, token de conta,
   e-mail, UID, DEK ou URL assinada/de stream: cada
   aparelho resolve a propria fonte, igual ao castVideo.
   Apelido e texto livre curto escolhido na tela, nunca
   derivado de e-mail/conta.

   AUDITORIA (leitura, 27/12/2026) -- por que nao reusa o
   canal existente:
   - pc/firebase.js roda no processo principal e so fala
     com users/{uid}/state/lilhub, users/{uid}/chunks/{n},
     users/{uid}/state/music_now e
     users/{uid}/security/e2e_keys, sempre com a sessao da
     propria conta. firebase/firestore.rules exige
     request.auth.uid == userId e schema fechado nesses
     caminhos: outra conta (e convidado, que nao tem uid
     Firebase) nao le nem escreve documento alheio, e nao
     existe caminho de sala. Reusar exigiria alterar as
     regras e publicar no console -- fora do escopo.
   - pc/connect.js (Connect v2) e protocolo dentro do
     music_now da MESMA conta+perfil (sessao unica por
     perfil, comando pra aparelho do mesmo perfil). Sala
     entre contas/perfis quebraria o isolamento
     conta/perfil/convidado e o schema; nao mexer.
   - pc/sync.js sincroniza prefs no namespace da identidade
     (uid/guest/anon) com merge de pacote inteiro: latencia
     e semantica erradas pra play/pause/seek e chat, e
     vazaria estado entre identidades se reusado.
   Conclusao: sala pede endpoint dedicado proprio. Este
   arquivo entrega (1) Loopback/Mock em memoria, completo
   e testavel sem rede, e (2) adapter HTTP pronto pra esse
   endpoint, sem deploy e sem tocar em regras/Connect v2.
   O cliente online atual e o WebSocket de
   watch-party-ws.js, alinhado ao backend real de
   workers/watch-party/ (POST /api/wp/rooms devolve
   hostToken so em memoria; join com hostToken pro host,
   convidado sem; snapshot media/playback/participants,
   revision do servidor); a selecao em createTransport
   usa ele quando ha endpoint limpo configurado e mantem
   Loopback sem endpoint.

   BACKEND REAL (workers/watch-party/, ainda sem deploy):
   Worker + Durable Object de salas efemeras em memoria,
   sem conta. O cliente online e watch-party-ws.js:
     POST /api/wp/rooms {allowGuestPause, media, playback}
       -> 201 {code, hostToken, hostPeerId, wsPath,
               revision, serverNowMs}
     GET /api/wp/rooms/{code}/ws (WebSocket); primeira
       mensagem {type:'join', displayName, hostToken?}
       (token so do host, so em memoria, nunca na URL);
       depois ping/chat/play/pause/seek/sync/setMedia/
       setAllowGuestPause/lock/kick/leave do cliente e
       joined/state/chat/pong/error/kicked/left/closed
       do servidor, com revision monotonica dele e
       snapshot {media, playback, participants,
       allowGuestPause, locked, hostOnline, serverNowMs}.
   O adapter HTTP abaixo (/v1/rooms, participantKey em
   cabecalho) e legado explicito (transport:'http'), nao
   e o protocolo do backend e nao e escolhido quando o
   cliente WebSocket esta carregado. Sem endpoint limpo
   configurado, a UI usa o Loopback local e diz isso na
   tela (codigo so vale neste aparelho). */
(function (root) {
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
      } catch (e) { /* nucleo ausente: fallback minimo */ }
    }
    return null;
  }

  const MAX_PARTICIPANTS = 12;
  const MAX_POSITION_MS = 12 * 60 * 60 * 1000;
  const ERRORS = {
    'invalid-code': 'Código da sala inválido.',
    'room-not-found': 'Sala não encontrada. Confira o código.',
    'room-full': 'A sala já está cheia.',
    'room-expired': 'A sala expirou. Crie outra.',
    'room-closed': 'A sala foi encerrada.',
    'room-locked': 'A sala está trancada.',
    'rate-limited': 'Devagar: muitas mensagens seguidas.',
    'not-in-room': 'Você não está numa sala.',
    'not-host': 'Só quem criou a sala controla a reprodução.',
    'invalid-state': 'Não consegui montar o estado da sala.',
    'invalid-chat': 'Mensagem vazia ou não permitida.',
    'endpoint-invalid': 'Servidor de salas não configurado.',
    'online-unavailable':
      'Sala online indisponível no momento',
    reconnecting: 'Conexão com a sala caiu. '
      + 'Tentando reconectar…',
    network: 'Sem conexão com o servidor de salas.',
    server: 'O servidor de salas recusou agora. Tente de novo.',
  };
  function partyError(code) {
    const e = new Error(ERRORS[code] || ERRORS.server);
    e.code = ERRORS[code] ? code : 'server';
    return e;
  }

  /* Apelido exibivel: curto, sem controle, sem cara de
     e-mail/URL. Nunca vem da conta: a UI passa o nome do
     perfil ou o que a pessoa digitou. */
  function cleanNickname(raw) {
    let s = String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!s || s.includes('@') || s.includes('://')
        || /^www\./i.test(s))
      s = 'Pessoa';
    return s.slice(0, 24).trim() || 'Pessoa';
  }

  /* Descriptor sempre pelo nucleo. Sem nucleo (nao deve
     acontecer no app), recusa: melhor nao abrir sala do
     que deixar payload sem sanitizar atravessar. */
  function cleanDescriptor(d) {
    const c = core();
    if (!c || !d || typeof d !== 'object') return null;
    return c.sanitizeDescriptor(d.kind, d.mediaId,
      d.season, d.episode, d.title, d.posterUrl);
  }

  function cleanCap(raw) {
    const c = core();
    if (c && c.cleanCap) return c.cleanCap(raw);
    const s = String(raw || '').trim().toLowerCase();
    return /^[0-9a-f]{32}$/.test(s) ? s : '';
  }
  function cleanCaps(list) {
    const c = core();
    if (c && c.cleanCaps) return c.cleanCaps(list);
    const out = [];
    (Array.isArray(list) ? list : []).forEach(raw => {
      const cap = cleanCap(raw);
      if (cap && !out.includes(cap) && out.length < 64)
        out.push(cap);
    });
    return out;
  }
  function cleanMediaKey(raw) {
    const c = core();
    return c && c.cleanMediaKey ? c.cleanMediaKey(raw) : '';
  }
  const cleanCount = (v, dflt) => {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) && n >= 0
      ? Math.min(MAX_PARTICIPANTS, n) : dflt;
  };
  const cleanMs = v => {
    const n = Math.trunc(Number(v) || 0);
    return n > 0 ? n : 0;
  };
  const ACTIONS = ['join', 'play', 'pause', 'seek',
    'sync', 'setMedia', 'ready', 'capabilities',
    'sourceFailed', 'closeMedia', 'lock',
    'setAllowGuestPause', 'kick', 'leave', 'state'];
  function cleanAction(raw) {
    const a = String(raw || '').trim();
    return ACTIONS.includes(a) ? a : '';
  }

  /* Estado da sala na forma unica do transporte. Campo
     fora da allowlist nao atravessa, mesmo se quem monta
     errar e colar URL/token junto. Gate (intentPlaying/
     waitingReady/allReady/readyCount/participantCount/
     startAtMs/mediaGeneration), caps comuns/falhadas e
     sourceCap sao so hash/contagem: nome, link ou base
     de addon nunca entram. Sem descriptor so com
     action closeMedia (host fechou o player). */
  function cleanState(input, nowMs) {
    if (!input || typeof input !== 'object') return null;
    const action = cleanAction(input.action);
    const descriptor = cleanDescriptor(input.descriptor);
    if (!descriptor && action !== 'closeMedia') return null;
    const pos = Number(input.positionMs);
    const rev = Math.trunc(Number(input.revision) || 0);
    const gen = Math.trunc(Number(input.generation) || 0);
    const upd = Math.trunc(Number(input.updatedAtMs) || 0);
    const participantCount = cleanCount(
      input.participantCount, 0);
    const intentPlaying = descriptor
      ? (typeof input.intentPlaying === 'boolean'
          ? input.intentPlaying : input.playing === true)
      : false;
    /* Backend antigo sem gate: allReady ausente = true,
       waitingReady ausente = false (sem trava inventada).
       Com gate, quem manda e o snapshot do servidor. */
    const allReady = typeof input.allReady === 'boolean'
      ? input.allReady : true;
    const waitingReady = input.waitingReady === true;
    const startAtMs = cleanMs(input.startAtMs);
    return {
      descriptor,
      positionMs: Number.isFinite(pos)
        ? Math.max(0, Math.min(MAX_POSITION_MS,
            Math.round(pos))) : 0,
      /* playing = efetivo do servidor quando ele manda;
         sem ele, intent segurado pelo gate nao toca. */
      playing: descriptor && (typeof input.playing
          === 'boolean' ? input.playing
          : intentPlaying && allReady && !waitingReady),
      intentPlaying,
      waitingReady,
      allReady,
      readyCount: cleanCount(input.readyCount,
        allReady ? participantCount : 0),
      participantCount,
      startAtMs,
      mediaGeneration: Math.max(0,
        Math.trunc(Number(input.mediaGeneration) || 0)),
      commonCaps: cleanCaps(input.commonCaps),
      failedCaps: cleanCaps(input.failedCaps),
      sourceCap: cleanCap(input.sourceCap),
      action,
      revision: Math.max(0, rev),
      generation: Math.max(0, gen),
      updatedAtMs: upd > 0 ? upd
        : (Number(nowMs) || Date.now()),
      nickname: cleanNickname(input.nickname),
    };
  }

  function cleanChatText(text) {
    const c = core();
    if (c) return c.sanitizeChat(text);
    const t = String(text == null ? '' : text)
      .replace(/\s+/g, ' ').trim();
    if (!t || t.includes('@') || t.includes('://'))
      return null;
    return t.slice(0, 120);
  }
  function cleanChatMessage(input, nowMs) {
    if (!input || typeof input !== 'object') return null;
    const text = cleanChatText(input.text);
    if (!text) return null;
    const at = Math.trunc(Number(input.atMs) || 0);
    return { nickname: cleanNickname(input.nickname),
      text, atMs: at > 0 ? at : (Number(nowMs) || Date.now()) };
  }

  function cleanParticipants(list) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(p => {
      if (!p || out.length >= MAX_PARTICIPANTS) return;
      out.push({
        nickname: cleanNickname(p.nickname),
        role: p.role === 'HOST' ? 'HOST' : 'GUEST',
        ready: p.ready === true,
        buffering: p.buffering === true,
        caps: cleanCaps(p.caps),
      });
    });
    return out;
  }

  const clone = v => (v == null ? v
    : JSON.parse(JSON.stringify(v)));
  const defer = fn => {
    if (typeof queueMicrotask === 'function')
      queueMicrotask(fn);
    else setTimeout(fn, 0);
  };

  /* Base comum: inscricoes e estado local da instancia.
     Uma instancia = um participante numa sala por vez. */
  function baseTransport(kind) {
    const handlers = { state: [], chat: [],
      participants: [], closed: [], error: [],
      sourceFailed: [] };
    const t = {
      kind,
      isLocal: kind === 'loopback',
      _code: '',
      _role: null,
      _nickname: 'Pessoa',
      _participants: [],
      _state: null,
      _clockOffsetMs: 0,
      code: () => t._code,
      role: () => t._role,
      participants: () => clone(t._participants),
      state: () => clone(t._state),
      clockOffsetMs: () => t._clockOffsetMs,
      _on(name, cb) {
        if (typeof cb !== 'function') return () => {};
        handlers[name].push(cb);
        return () => {
          const i = handlers[name].indexOf(cb);
          if (i >= 0) handlers[name].splice(i, 1);
        };
      },
      onState: cb => t._on('state', cb),
      onChat: cb => t._on('chat', cb),
      onParticipants: cb => t._on('participants', cb),
      onClosed: cb => t._on('closed', cb),
      onError: cb => t._on('error', cb),
      onSourceFailed: cb => t._on('sourceFailed', cb),
      /* Padrao (HTTP legado): sem canal pro gate; a UI
         trata false como nao entregue, sem travar. */
      sendReady: async () => false,
      sendCapabilities: async () => false,
      sendSourceFailed: async () => false,
      closeMedia: async () => false,
      _emit(name, payload) {
        handlers[name].slice().forEach(cb => {
          try { cb(clone(payload)); } catch (e) {}
        });
      },
      _reset() {
        t._code = '';
        t._role = null;
        t._participants = [];
        t._state = null;
      },
    };
    return t;
  }

  /* ---------------- Loopback / Mock ----------------
     Hub em memoria: varias instancias no mesmo processo
     (testes, duas janelas do harness) dividem as salas.
     Sem hub explicito, usa o hub padrao do processo: e o
     modo local da UI enquanto nao ha endpoint. */
  function createLoopbackHub(opts) {
    const o = opts || {};
    return {
      rooms: new Map(),
      now: typeof o.now === 'function' ? o.now : Date.now,
      random: o.random,
    };
  }
  const defaultHub = createLoopbackHub();

  function createLoopbackTransport(hub) {
    const h = hub || defaultHub;
    const t = baseTransport('loopback');
    let room = null;
    /* Caps/ready locais desta instancia (so hash). */
    t._caps = [];
    t._ready = false;
    t._readyKey = '';

    const mediaKeyOf = d => {
      const c = core();
      return c && c.mediaKeyOf ? c.mediaKeyOf(d) : '';
    };
    const participantsOf = r => [...r.members].map(m => ({
      nickname: m._nickname, role: m._role,
      ready: !!(r.state && r.state.descriptor
        && m._ready && m._readyKey
          === mediaKeyOf(r.state.descriptor)),
      buffering: !!(r.state && r.state.descriptor
        && r.state.intentPlaying
        && !(m._ready && m._readyKey
          === mediaKeyOf(r.state.descriptor))),
      caps: cleanCaps(m._caps),
    }));
    const commonCapsOf = r => {
      const members = [...r.members];
      if (!members.length) return [];
      let common = cleanCaps(members[0]._caps);
      members.slice(1).forEach(m => {
        const caps = new Set(cleanCaps(m._caps));
        common = common.filter(cap => caps.has(cap));
      });
      return common;
    };
    /* Gate do Loopback espelha o backend: intent manda,
       so toca com todos ready na media atual; largada
       agendada (startAtMs) pra comecar junto; rebuffer
       de um congela a posicao e pausa todos. */
    const START_DELAY_MS = 700;
    function recomputeGate(r, action) {
      const st = r.state;
      const now = h.now();
      const people = participantsOf(r);
      const readyCount = people.filter(p => p.ready).length;
      const wasPlaying = st.playing === true
        && !(st.startAtMs > now);
      st.participantCount = r.members.size;
      st.readyCount = readyCount;
      st.allReady = !!st.descriptor
        && r.members.size > 0
        && readyCount >= r.members.size;
      st.commonCaps = commonCapsOf(r);
      st.failedCaps = [...r.failedCaps];
      st.action = cleanAction(action) || st.action || '';
      if (!st.descriptor || !st.intentPlaying) {
        r.started = false;
        st.waitingReady = false;
        st.playing = false;
        st.startAtMs = 0;
        clearTimeout(r.startTimer);
        r.startTimer = 0;
        return;
      }
      if (!st.allReady) {
        r.started = false;
        if (wasPlaying) {
          /* Congela onde estava tocando. */
          const from = Math.max(st.startAtMs || 0,
            st.updatedAtMs || 0);
          st.positionMs = Math.min(MAX_POSITION_MS,
            st.positionMs + Math.max(0, now - from));
          st.updatedAtMs = now;
        }
        st.waitingReady = true;
        st.playing = false;
        st.startAtMs = 0;
        clearTimeout(r.startTimer);
        r.startTimer = 0;
        return;
      }
      st.waitingReady = false;
      if (st.startAtMs && st.startAtMs <= now) {
        r.started = true;
        st.playing = true;
        return;
      }
      if (!st.startAtMs) {
        if (r.started) { st.playing = true; return; }
        st.startAtMs = now + START_DELAY_MS;
        st.updatedAtMs = now;
        st.playing = true;
        clearTimeout(r.startTimer);
        r.startTimer = setTimeout(() => {
          r.startTimer = 0;
          if (r.closed || h.rooms.get(r.code) !== r)
            return;
          recomputeGate(r, 'sync');
          broadcastState(r);
        }, START_DELAY_MS + 20);
        if (r.startTimer
            && typeof r.startTimer.unref === 'function')
          r.startTimer.unref();
      }
    }
    function broadcastState(r) {
      const state = clone(r.state);
      r.members.forEach(m => {
        m._state = clone(state);
        defer(() => m._emit('state', state));
      });
    }
    const notifyParticipants = r => {
      const list = participantsOf(r);
      r.members.forEach(m => {
        m._participants = clone(list);
        defer(() => m._emit('participants', list));
      });
    };
    const broadcastAll = (r, action) => {
      recomputeGate(r, action);
      notifyParticipants(r);
      broadcastState(r);
    };
    const closeRoom = (r, reason) => {
      if (r.closed) return;
      r.closed = true;
      clearTimeout(r.startTimer);
      h.rooms.delete(r.code);
      const members = [...r.members];
      r.members.clear();
      members.forEach(m => {
        if (m._room === r) m._room = null;
        const wasIn = m._code === r.code;
        m._reset();
        if (wasIn)
          defer(() => m._emit('closed', { reason }));
      });
    };
    const expired = r => {
      const c = core();
      return c
        ? c.isRoomExpired(r.lastActivityMs, h.now())
        : h.now() - r.lastActivityMs >= 30 * 60 * 1000;
    };
    t._room = null;

    t.createRoom = async input => {
      const o = input || {};
      if (room) await t.leave();
      const state = cleanState(o.state, h.now());
      if (!state) throw partyError('invalid-state');
      const c = core();
      let code = c ? c.normalizeCode(o.code) : '';
      if (!code || (c && !c.isValidCode(code))
          || h.rooms.has(code)) {
        code = '';
        for (let i = 0; i < 50 && !code; i++) {
          const cand = c ? c.generateCode(h.random)
            : 'ABCDEF';
          if (!h.rooms.has(cand)) code = cand;
        }
      }
      if (!code) throw partyError('server');
      t._nickname = cleanNickname(o.nickname);
      t._caps = cleanCaps(o.caps
        || (o.state && o.state.caps));
      t._ready = false;
      t._readyKey = '';
      state.nickname = t._nickname;
      state.mediaGeneration = Math.max(1,
        state.mediaGeneration || 0);
      room = { code, host: t, members: new Set([t]),
        state: clone(state), closed: false,
        failedCaps: new Set(cleanCaps(state.failedCaps)),
        startTimer: 0, started: false,
        createdAtMs: h.now(), lastActivityMs: h.now() };
      t._room = room;
      h.rooms.set(code, room);
      t._code = code;
      t._role = 'HOST';
      recomputeGate(room, 'join');
      t._state = clone(room.state);
      t._participants = participantsOf(room);
      defer(() => t._emit('participants', t._participants));
      return { code, role: 'HOST',
        state: clone(room.state),
        participants: clone(t._participants) };
    };

    t.joinRoom = async (rawCode, input) => {
      const o = input || {};
      const c = core();
      const code = c ? c.normalizeCode(rawCode)
        : String(rawCode || '').trim().toUpperCase();
      if (!code || (c && !c.isValidCode(code)))
        throw partyError('invalid-code');
      const r = h.rooms.get(code);
      if (!r || r.closed) throw partyError('room-not-found');
      if (expired(r)) {
        closeRoom(r, 'expired');
        throw partyError('room-expired');
      }
      if (r.members.size >= MAX_PARTICIPANTS)
        throw partyError('room-full');
      if (room) await t.leave();
      t._nickname = cleanNickname(o.nickname);
      t._caps = cleanCaps(o.caps);
      t._ready = false;
      t._readyKey = '';
      t._code = code;
      t._role = 'GUEST';
      room = r;
      t._room = r;
      r.members.add(t);
      r.lastActivityMs = h.now();
      /* Quem entra nao esta ready: se estava tocando, o
         gate segura todos ate carregar nele tambem. */
      recomputeGate(r, 'join');
      t._state = clone(r.state);
      t._participants = participantsOf(r);
      notifyParticipants(r);
      r.members.forEach(m => {
        if (m !== t) defer(() => m._emit('state',
          clone(r.state)));
      });
      return { code, role: 'GUEST',
        state: clone(r.state),
        participants: clone(t._participants) };
    };

    t.sendState = async input => {
      if (!room || room.closed)
        throw partyError('not-in-room');
      if (t._role !== 'HOST' || room.host !== t)
        throw partyError('not-host');
      if (expired(room)) {
        closeRoom(room, 'expired');
        throw partyError('room-expired');
      }
      const state = cleanState(input, h.now());
      if (!state || !state.descriptor)
        throw partyError('invalid-state');
      /* Anti-eco/stale: revision nao avanca, nao atravessa. */
      if (state.revision <= room.state.revision
          && state.generation === room.state.generation)
        return false;
      const oldKey = mediaKeyOf(room.state.descriptor);
      const newKey = mediaKeyOf(state.descriptor);
      const mediaChanged = oldKey !== newKey
        || !room.state.descriptor;
      state.nickname = t._nickname;
      state.mediaGeneration = mediaChanged
        ? (room.state.mediaGeneration || 0) + 1
        : room.state.mediaGeneration;
      if (mediaChanged) {
        room.started = false;
        room.failedCaps = new Set();
        room.members.forEach(m => {
          m._ready = false;
          m._readyKey = '';
        });
        state.startAtMs = 0;
      } else {
        /* Sync do host nao apaga a largada agendada nem
           as caps falhadas da media atual. */
        state.startAtMs = room.state.startAtMs || 0;
        if (!state.sourceCap)
          state.sourceCap = room.state.sourceCap || '';
      }
      room.state = clone(state);
      room.lastActivityMs = h.now();
      broadcastAll(room,
        mediaChanged ? 'setMedia' : 'sync');
      return true;
    };

    t.sendReady = async input => {
      if (!room || room.closed) return false;
      const o = input || {};
      const key = cleanMediaKey(o.mediaKey);
      if (!key) return false;
      const ready = o.ready === true;
      if (t._ready === ready && t._readyKey === key)
        return true;
      t._ready = ready;
      t._readyKey = key;
      room.lastActivityMs = h.now();
      broadcastAll(room, 'ready');
      return true;
    };
    t.sendCapabilities = async caps => {
      const clean = cleanCaps(
        Array.isArray(caps) ? caps
          : caps && caps.caps);
      const same = JSON.stringify(clean)
        === JSON.stringify(t._caps);
      t._caps = clean;
      if (!room || room.closed || same) return true;
      room.lastActivityMs = h.now();
      broadcastAll(room, 'capabilities');
      return true;
    };
    t.sendSourceFailed = async input => {
      if (!room || room.closed) return false;
      const o = input || {};
      const cap = cleanCap(o.cap);
      const key = cleanMediaKey(o.mediaKey);
      if (!cap || !key
          || key !== mediaKeyOf(room.state.descriptor))
        return false;
      room.failedCaps.add(cap);
      room.lastActivityMs = h.now();
      const payload = { cap, mediaKey: key };
      room.members.forEach(m =>
        defer(() => m._emit('sourceFailed', payload)));
      broadcastAll(room, 'sourceFailed');
      return true;
    };
    t.closeMedia = async () => {
      if (!room || room.closed) return false;
      if (t._role !== 'HOST' || room.host !== t)
        throw partyError('not-host');
      const st = room.state;
      room.state = cleanState({
        descriptor: null, action: 'closeMedia',
        positionMs: st.positionMs, playing: false,
        intentPlaying: false,
        revision: st.revision + 1,
        generation: st.generation,
        mediaGeneration: (st.mediaGeneration || 0) + 1,
        updatedAtMs: h.now(), nickname: t._nickname,
      }, h.now());
      room.failedCaps = new Set();
      room.members.forEach(m => {
        m._ready = false;
        m._readyKey = '';
      });
      room.lastActivityMs = h.now();
      broadcastAll(room, 'closeMedia');
      return true;
    };

    t.sendChat = async text => {
      if (!room || room.closed)
        throw partyError('not-in-room');
      const msg = cleanChatMessage(
        { nickname: t._nickname, text }, h.now());
      if (!msg) throw partyError('invalid-chat');
      room.lastActivityMs = h.now();
      /* Eco pra todos, inclusive quem mandou: a UI nao
         precisa de append otimista nem deduplicar. */
      room.members.forEach(m =>
        defer(() => m._emit('chat', msg)));
      return clone(msg);
    };

    t.leave = async () => {
      const r = room;
      room = null;
      t._room = null;
      t._ready = false;
      t._readyKey = '';
      if (!r) { t._reset(); return; }
      if (r.host === t) {
        /* Host saiu: sala fecha pra todos. O proprio host
           nao recebe onClosed do seu leave. */
        const others = [...r.members]
          .filter(m => m !== t);
        r.members.delete(t);
        t._reset();
        r.closed = true;
        clearTimeout(r.startTimer);
        h.rooms.delete(r.code);
        r.members.clear();
        others.forEach(m => {
          m._room = null;
          m._reset();
          defer(() => m._emit('closed',
            { reason: 'host-left' }));
        });
        return;
      }
      r.members.delete(t);
      t._reset();
      if (!r.closed) broadcastAll(r, 'leave');
    };
    return t;
  }

  /* ---------------- Adapter HTTP ----------------
     Pronto pro endpoint dedicado descrito no topo. Nao
     faz deploy, nao guarda credencial de conta: a unica
     chave e a participantKey opaca da sala, em memoria,
     no cabecalho, nunca exposta/logada. */
  function validBaseUrl(raw) {
    let u;
    try { u = new URL(String(raw || '').trim()); }
    catch (e) { return ''; }
    if (u.username || u.password || u.search || u.hash)
      return '';
    const local = u.hostname === 'localhost'
      || u.hostname === '127.0.0.1'
      || u.hostname === '::1' || u.hostname === '[::1]';
    if (u.protocol !== 'https:'
        && !(local && u.protocol === 'http:'))
      return '';
    return u.href.replace(/\/+$/, '');
  }

  function createHttpTransport(opts) {
    const o = opts || {};
    const base = validBaseUrl(o.baseUrl);
    if (!base) throw partyError('endpoint-invalid');
    const fetchFn = typeof o.fetchFn === 'function'
      ? o.fetchFn
      : (typeof fetch === 'function'
          ? (...a) => fetch(...a) : null);
    if (!fetchFn) throw partyError('endpoint-invalid');
    const pollMs = Math.max(500,
      Math.min(10000, Number(o.pollMs) || 2000));
    const t = baseTransport('http');
    let participantKey = '';
    let cursor = 0;
    let pollTimer = 0;
    let polling = false;
    let lastParticipantsJson = '';

    async function req(path, body) {
      let res;
      try {
        res = await fetchFn(base + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: Object.assign(
            { 'content-type': 'application/json' },
            participantKey
              ? { 'x-party-participant': participantKey }
              : {}),
          body: body === undefined
            ? undefined : JSON.stringify(body),
        });
      } catch (e) { throw partyError('network'); }
      let data = null;
      try { data = await res.json(); } catch (e) {}
      if (!res.ok) {
        const code = data && typeof data.code === 'string'
          ? data.code : '';
        if (ERRORS[code]) throw partyError(code);
        if (res.status === 404)
          throw partyError('room-not-found');
        if (res.status === 403)
          throw partyError('not-host');
        if (res.status === 409)
          throw partyError('room-full');
        if (res.status === 410)
          throw partyError('room-expired');
        throw partyError('server');
      }
      if (data && Number.isFinite(Number(data.serverNowMs)))
        t._clockOffsetMs = Number(data.serverNowMs)
          - Date.now();
      return data || {};
    }

    function applyRemote(data) {
      if (!data || typeof data !== 'object') return;
      if (Number.isFinite(Number(data.cursor)))
        cursor = Math.max(cursor, Number(data.cursor));
      if (Array.isArray(data.participants)) {
        const list = cleanParticipants(data.participants);
        const json = JSON.stringify(list);
        if (json !== lastParticipantsJson) {
          lastParticipantsJson = json;
          t._participants = list;
          t._emit('participants', list);
        }
      }
      if (data.state) {
        const state = cleanState(data.state);
        /* Eco do proprio host e pacote velho nao voltam. */
        if (state && (!t._state
            || state.generation !== t._state.generation
            || state.revision > t._state.revision)) {
          t._state = state;
          if (t._role !== 'HOST') t._emit('state', state);
        }
      }
      (Array.isArray(data.chat) ? data.chat : [])
        .forEach(raw => {
          const msg = cleanChatMessage(raw);
          if (msg) t._emit('chat', msg);
        });
      if (data.closed) {
        stopPoll();
        const reason = typeof data.closed === 'string'
          ? data.closed : 'closed';
        t._reset();
        participantKey = '';
        t._emit('closed', { reason });
      }
    }

    async function poll() {
      if (polling || !t._code || !participantKey) return;
      polling = true;
      try {
        const data = await req('/v1/rooms/'
          + encodeURIComponent(t._code)
          + '/events?since=' + cursor);
        applyRemote(data);
      } catch (e) {
        t._emit('error', { code: e.code || 'network',
          message: e.message || ERRORS.network });
      } finally { polling = false; }
    }
    function startPoll() {
      stopPoll();
      pollTimer = setInterval(poll, pollMs);
    }
    function stopPoll() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = 0;
    }

    function enter(data, nickname) {
      const c = core();
      const code = c ? c.normalizeCode(data.code)
        : String(data.code || '');
      if (!code || !data.participantKey)
        throw partyError('server');
      participantKey = String(data.participantKey);
      cursor = Number(data.cursor) || 0;
      t._nickname = cleanNickname(nickname);
      t._code = code;
      t._role = data.role === 'HOST' ? 'HOST' : 'GUEST';
      t._state = cleanState(data.state);
      t._participants = cleanParticipants(data.participants);
      lastParticipantsJson = JSON.stringify(t._participants);
      startPoll();
      return { code, role: t._role,
        state: clone(t._state),
        participants: clone(t._participants) };
    }

    t.createRoom = async input => {
      const o2 = input || {};
      if (t._code) await t.leave();
      const state = cleanState(o2.state);
      if (!state) throw partyError('invalid-state');
      const nickname = cleanNickname(o2.nickname);
      state.nickname = nickname;
      const data = await req('/v1/rooms',
        { nickname, state });
      const out = enter(data, nickname);
      defer(() => t._emit('participants',
        out.participants));
      return out;
    };

    t.joinRoom = async (rawCode, input) => {
      const o2 = input || {};
      const c = core();
      const code = c ? c.normalizeCode(rawCode)
        : String(rawCode || '').trim().toUpperCase();
      if (!code || (c && !c.isValidCode(code)))
        throw partyError('invalid-code');
      if (t._code) await t.leave();
      const nickname = cleanNickname(o2.nickname);
      const data = await req('/v1/rooms/'
        + encodeURIComponent(code) + '/join', { nickname });
      return enter(data, nickname);
    };

    t.sendState = async input => {
      if (!t._code || !participantKey)
        throw partyError('not-in-room');
      if (t._role !== 'HOST') throw partyError('not-host');
      const state = cleanState(input);
      if (!state) throw partyError('invalid-state');
      if (t._state
          && state.generation === t._state.generation
          && state.revision <= t._state.revision)
        return false;
      state.nickname = t._nickname;
      await req('/v1/rooms/' + encodeURIComponent(t._code)
        + '/state', { state });
      t._state = clone(state);
      return true;
    };

    t.sendChat = async text => {
      if (!t._code || !participantKey)
        throw partyError('not-in-room');
      const clean = cleanChatText(text);
      if (!clean) throw partyError('invalid-chat');
      await req('/v1/rooms/' + encodeURIComponent(t._code)
        + '/chat', { text: clean });
      /* A mensagem volta pelo poll (eco igual ao Loopback);
         retorno local so confirma o envio. */
      return { nickname: t._nickname, text: clean,
        atMs: Date.now() };
    };

    t.leave = async () => {
      const code = t._code;
      stopPoll();
      t._reset();
      const key = participantKey;
      participantKey = '';
      cursor = 0;
      lastParticipantsJson = '';
      if (code && key) {
        participantKey = key;
        try {
          await req('/v1/rooms/'
            + encodeURIComponent(code) + '/leave', {});
        } catch (e) { /* sair local vale mesmo offline */ }
        participantKey = '';
      }
    };
    return t;
  }

  /* Cliente WebSocket (watch-party-ws.js) resolvido so
     na hora da escolha: no renderer ele carrega depois
     deste arquivo, em Node o require tardio evita ciclo
     (o cliente reusa a sanitizacao daqui). */
  function wsFactory() {
    if (root.LilWatchPartyWs
        && typeof root.LilWatchPartyWs
          .createWebSocketTransport === 'function')
      return root.LilWatchPartyWs;
    if (typeof require === 'function') {
      try { return require('./watch-party-ws'); }
      catch (e) { /* cliente WS ausente */ }
    }
    return null;
  }
  function endpointClean(raw) {
    const ws = wsFactory();
    if (ws && typeof ws.validEndpoint === 'function')
      return ws.validEndpoint(raw);
    return validBaseUrl(raw);
  }

  /* Escolha unica pra UI, sem quebrar o atual:
     - transport:'loopback' ou sem endpoint limpo:
       Loopback local (honesto na tela);
     - endpoint limpo configurado: WebSocket online
       (watch-party-ws.js); falha dele avisa
       'Sala online indisponível no momento', nunca
       finge uma sala local com codigo de outra pessoa;
     - transport:'http': adapter HTTP antigo, explicito.
     Sem o cliente WS carregado, endpoint https cai no
     adapter HTTP como antes. */
  function createTransport(opts) {
    const o = opts || {};
    const wanted = String(o.transport || '').toLowerCase();
    if (wanted === 'loopback')
      return createLoopbackTransport(o.hub);
    const clean = o.baseUrl ? endpointClean(o.baseUrl) : '';
    if (!clean) return createLoopbackTransport(o.hub);
    if (wanted === 'http')
      return createHttpTransport(
        Object.assign({}, o, { baseUrl: clean }));
    const ws = wsFactory();
    if (ws)
      return ws.createWebSocketTransport(
        Object.assign({}, o, { baseUrl: clean }));
    return createHttpTransport(
      Object.assign({}, o, { baseUrl: clean }));
  }

  const ENDPOINT_CONTRACT = Object.freeze({
    wsCreate: 'POST /api/wp/rooms '
      + '{allowGuestPause, media, playback} -> '
      + '{code, hostToken, hostPeerId, wsPath, revision, '
      + 'serverNowMs}',
    wsSocket: 'GET /api/wp/rooms/{code}/ws (WebSocket)',
    wsJoin: "{type:'join', displayName, hostToken?} "
      + '(hostToken so do host, so em memoria)',
    wsControl: 'ping/chat/play/pause/seek/sync/setMedia/'
      + 'setAllowGuestPause/lock/kick/leave/ready/'
      + 'capabilities/sourceFailed/closeMedia',
    wsServer: 'joined/state/chat/pong/error/kicked/left/'
      + 'closed (snapshot media/playback/participants)',
    create: 'POST /v1/rooms {nickname, state}',
    join: 'POST /v1/rooms/{code}/join {nickname}',
    state: 'POST /v1/rooms/{code}/state {state} (host)',
    chat: 'POST /v1/rooms/{code}/chat {text}',
    leave: 'POST /v1/rooms/{code}/leave {}',
    events: 'GET /v1/rooms/{code}/events?since={cursor}',
    participantHeader: 'x-party-participant',
    maxParticipants: MAX_PARTICIPANTS,
  });

  const api = { createLoopbackHub, createLoopbackTransport,
    createHttpTransport, createTransport, cleanNickname,
    _baseTransport: baseTransport,
    cleanState, cleanChatMessage, cleanParticipants,
    cleanCap, cleanCaps, cleanMediaKey, cleanAction,
    validBaseUrl, partyError, ENDPOINT_CONTRACT,
    MAX_PARTICIPANTS };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilWatchPartyTransport = api;
})(typeof window !== 'undefined' ? window : globalThis);
