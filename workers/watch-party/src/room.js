// Watch Party: Durable Object de uma sala (WatchPartyRoom).
//
// Estado 100% efemero em memoria, sem banco: code,
// hostPeerId, allowGuestPause, locked, revision monotonica
// do servidor, media sanitizada, playback com gate de
// prontidao (intentPlaying/waitingReady/startAtMs/
// mediaGeneration/sourceCap), participantes
// (peerId/displayName/role/ready/caps), caps comuns/falhos
// (so hashes opacos) e buffer curto de chat. Nada
// persiste: se o objeto for despejado/reiniciado, a sala
// acaba e os clientes criam outra. Por isso usa WebSocket
// comum (ws.accept), nao a API de hibernacao -- hibernar
// perderia o estado em memoria com os sockets vivos. O
// custo e o objeto ficar acordado enquanto houver gente
// conectada (ver README, limites).
//
// Autoridade e do servidor: seek, troca/fecho de midia,
// lock, kick, sync e sourceCap so do host; play/pause de
// convidado so se allowGuestPause estiver ligado. O filme
// so toca quando TODOS estao ready na media atual (gate):
// play com alguem carregando segura a posicao
// (waitingReady) e a largada e agendada pra todos juntos
// (startAtMs = agora + START_DELAY_MS). Quem volta a
// bufferizar (ready=false) congela a sala de novo. Addons
// dos participantes se juntam so como hashes opacos
// (capabilities/commonCaps/failedCaps/sourceCap): nome,
// URL ou link de addon nunca atravessa. O host se prova com o
// token opaco emitido na criacao (servidor guarda so o
// hash, em memoria, nunca loga). Convidado nao tem conta,
// e-mail nem UID: peerId aleatorio gerado aqui.
//
// TTL: sala vazia e limpa apos EMPTY_GRACE_MS; sala sem
// atividade por ROOM_TTL_MS expira; host que some sem sair
// (queda de rede) tem HOST_GRACE_MS pra voltar com o token,
// senao a sala fecha. Host que sai de proposito fecha a
// sala na hora.

import {
  CHAT_BUFFER_SIZE,
  MAX_FAILED_CAPS,
  MAX_PARTICIPANTS,
  MAX_PAYLOAD_BYTES,
  ROOM_TTL_MS,
  clampPositionMs,
  isValidCode,
  normalizeCode,
  randomToken,
  sanitizeCapHash,
  sanitizeCaps,
  sanitizeChat,
  sanitizeDisplayName,
  sanitizeMedia,
  sha256Hex,
  timingSafeEqual,
} from "./sanitize.js";

const EMPTY_GRACE_MS = 60 * 1000;
const HOST_GRACE_MS = 2 * 60 * 1000;
const JOIN_TIMEOUT_MS = 10 * 1000;
// Largada sincronizada: quando o gate abre, todos comecam
// juntos neste instante futuro (tempo do servidor).
const START_DELAY_MS = 900;
// Sync periodico ja tocando so reagenda a largada se a
// posicao do host divergir mais que isto da projetada
// (salto/seek disfarcado); senao so reancora, sem congelar
// a sala a cada sync.
const SYNC_RESCHEDULE_DRIFT_MS = 1500;

// Rate-limit por conexao (janela deslizante simples).
// ready/capabilities/sourceFailed tem balde proprio e
// folgado pro uso normal (bufferizar/caps mudam pouco).
const RATE_LIMITS = {
  chat: { limit: 6, windowMs: 10 * 1000 },
  control: { limit: 40, windowMs: 10 * 1000 },
  ping: { limit: 30, windowMs: 10 * 1000 },
  ready: { limit: 60, windowMs: 10 * 1000 },
  capabilities: { limit: 30, windowMs: 10 * 1000 },
  sourceFailed: { limit: 30, windowMs: 10 * 1000 },
  other: { limit: 30, windowMs: 10 * 1000 },
};

const ERRORS = {
  "invalid-message": "Mensagem invalida.",
  "invalid-media": "Midia invalida ou nao permitida.",
  "invalid-chat": "Mensagem vazia ou nao permitida.",
  "not-joined": "Entre na sala primeiro.",
  "already-joined": "Voce ja esta na sala.",
  "not-host": "So quem criou a sala pode fazer isso.",
  "room-full": "A sala ja esta cheia.",
  "room-locked": "A sala esta trancada.",
  "room-closed": "A sala foi encerrada.",
  "room-not-found": "Sala nao encontrada.",
  "payload-too-large": "Mensagem grande demais.",
  "rate-limited": "Devagar: muitas mensagens seguidas.",
  "peer-not-found": "Participante nao encontrado.",
  "stale-media": "A midia ja mudou.",
  "invalid-capabilities": "Capacidades invalidas.",
  "invalid-source-cap": "Fonte invalida.",
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// sourceCap opcional do host: hash hex de 32, nada mais.
// Aceita no topo da mensagem ou dentro de playback; os dois
// presentes tem que concordar. null limpa. Qualquer outra
// coisa (URL, nome, link) e invalida e derruba a mensagem.
function extractSourceCap(msg) {
  const raws = [];
  if (msg && typeof msg === "object"
      && "sourceCap" in msg)
    raws.push(msg.sourceCap);
  if (msg && msg.playback
      && typeof msg.playback === "object"
      && "sourceCap" in msg.playback)
    raws.push(msg.playback.sourceCap);
  if (!raws.length)
    return { present: false, value: null, invalid: false };
  let value = null;
  for (const raw of raws) {
    if (raw == null) continue;
    const cap = sanitizeCapHash(raw);
    if (!cap || (value && value !== cap))
      return { present: true, value: null, invalid: true };
    value = cap;
  }
  // null explicito ao lado de hash tambem e contradicao.
  if (value && raws.some((r) => r == null))
    return { present: true, value: null, invalid: true };
  return { present: true, value, invalid: false };
}

export class WatchPartyRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.reset();
  }

  reset() {
    this.initialized = false;
    this.code = "";
    this.hostPeerId = "";
    this.hostTokenHash = "";
    this.hostOnline = false;
    this.hostOfflineSinceMs = 0;
    this.allowGuestPause = false;
    this.locked = false;
    this.revision = 0;
    this.media = null;
    // playing = tocando de verdade (gate aberto, largada
    // agendada ou ja passou); intentPlaying = intencao de
    // tocar; waitingReady = intent sem gate (posicao
    // segurada); startAtMs = largada futura (0 sem largada);
    // mediaGeneration sobe a cada setMedia/closeMedia;
    // sourceCap = hash opaco da fonte do host (mesma fonte
    // pra todos) ou null.
    this.playback = {
      playing: false,
      positionMs: 0,
      updatedAtMs: 0,
      intentPlaying: false,
      waitingReady: false,
      startAtMs: 0,
      mediaGeneration: 0,
      sourceCap: null,
    };
    // Hashes que falharam na geracao atual da media.
    this.failedCaps = [];
    // peerId -> { peerId, displayName, role, ws, joinedAtMs,
    //              ready, caps }
    this.participants = new Map();
    // ws -> sessao { peerId|null, buckets: Map, joinTimer }
    this.sessions = new Map();
    this.chatBuffer = [];
    this.chatSeq = 0;
    this.createdAtMs = 0;
    this.lastActivityMs = 0;
    this.emptySinceMs = 0;
    this.timer = null;
  }

  // ---------------- entrada HTTP (via Worker) ----------------

  async fetch(request) {
    const url = new URL(request.url);
    // So o Worker de entrada fala com o objeto; a rota
    // interna nao e alcancavel de fora (objeto so responde
    // via stub), o cabecalho e defesa em profundidade.
    if (request.headers.get("x-wp-internal") !== "1")
      return jsonResponse(403, { error: "forbidden" });

    if (url.pathname === "/init" && request.method === "POST")
      return this.handleInit(request);

    const m = url.pathname.match(
      /^\/api\/wp\/rooms\/([^/]+)\/ws$/);
    if (m && request.method === "GET")
      return this.handleUpgrade(request, m[1]);

    return jsonResponse(404, { error: "not-found" });
  }

  async handleInit(request) {
    let body = null;
    try {
      body = await request.json();
    } catch (e) { /* corpo invalido cai abaixo */ }
    if (!body || typeof body !== "object")
      return jsonResponse(400, { error: "invalid-message" });
    const code = normalizeCode(body.code);
    if (!isValidCode(code))
      return jsonResponse(400, { error: "invalid-code" });
    this.maybeExpire(Date.now());
    if (this.initialized)
      return jsonResponse(409, { error: "code-taken" });

    const media = body.media == null
      ? null : sanitizeMedia(body.media);
    if (body.media != null && !media)
      return jsonResponse(400, { error: "invalid-media" });
    const hostTokenHash = String(body.hostTokenHash || "");
    if (!/^[0-9a-f]{64}$/.test(hostTokenHash))
      return jsonResponse(400, { error: "invalid-message" });

    const cap = extractSourceCap(body);
    if (cap.invalid)
      return jsonResponse(400,
        { error: "invalid-source-cap" });

    const now = Date.now();
    this.initialized = true;
    this.code = code;
    this.hostPeerId = "p_" + randomToken(9);
    this.hostTokenHash = hostTokenHash;
    this.hostOnline = false;
    this.allowGuestPause = body.allowGuestPause === true;
    this.locked = false;
    this.revision = 1;
    this.media = media;
    this.failedCaps = [];
    const pos = body.playback
      ? clampPositionMs(body.playback.positionMs) : null;
    const intent = !!(body.playback
      && body.playback.playing === true);
    // Ninguem entrou ainda: o gate nasce fechado mesmo com
    // intent de tocar; abre quando todos estiverem ready.
    this.playback = {
      playing: false,
      positionMs: pos == null ? 0 : pos,
      updatedAtMs: now,
      intentPlaying: intent,
      waitingReady: intent,
      startAtMs: 0,
      mediaGeneration: media ? 1 : 0,
      sourceCap: cap.present ? cap.value : null,
    };
    this.createdAtMs = now;
    this.lastActivityMs = now;
    this.emptySinceMs = now;
    this.scheduleCleanup();
    return jsonResponse(201, {
      code: this.code,
      hostPeerId: this.hostPeerId,
      revision: this.revision,
      serverNowMs: now,
    });
  }

  handleUpgrade(request, rawCode) {
    const code = normalizeCode(
      decodeURIComponent(rawCode || ""));
    if (!isValidCode(code))
      return jsonResponse(400, { error: "invalid-code" });
    this.maybeExpire(Date.now());
    if (!this.initialized || this.code !== code)
      return jsonResponse(404, { error: "room-not-found" });
    if (request.headers.get("upgrade") !== "websocket")
      return jsonResponse(426, { error: "upgrade-required" });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.attach(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------------- sessoes WebSocket ----------------

  attach(ws) {
    const session = {
      peerId: null,
      buckets: new Map(),
      joinTimer: setTimeout(() => {
        if (!session.peerId) {
          this.sendError(ws, "not-joined");
          this.closeSocket(ws, 4001, "join-timeout");
        }
      }, JOIN_TIMEOUT_MS),
    };
    this.sessions.set(ws, session);
    ws.addEventListener("message", (event) => {
      this.onMessage(ws, session, event).catch(() => {
        this.sendError(ws, "invalid-message");
      });
    });
    const onGone = () => this.onDisconnect(ws, session);
    ws.addEventListener("close", onGone);
    ws.addEventListener("error", onGone);
  }

  closeSocket(ws, code, reason) {
    try {
      ws.close(code, reason);
    } catch (e) { /* ja fechado */ }
  }

  send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch (e) { /* socket morto; close limpa */ }
  }

  sendError(ws, code) {
    this.send(ws, {
      type: "error",
      code,
      message: ERRORS[code] || ERRORS["invalid-message"],
      serverNowMs: Date.now(),
    });
  }

  broadcast(payload, exceptPeerId) {
    for (const p of this.participants.values()) {
      if (exceptPeerId && p.peerId === exceptPeerId)
        continue;
      this.send(p.ws, payload);
    }
  }

  rateOk(session, bucketName, now) {
    const cfg = RATE_LIMITS[bucketName] || RATE_LIMITS.other;
    let hits = session.buckets.get(bucketName);
    if (!hits) {
      hits = [];
      session.buckets.set(bucketName, hits);
    }
    while (hits.length && now - hits[0] >= cfg.windowMs)
      hits.shift();
    if (hits.length >= cfg.limit) return false;
    hits.push(now);
    return true;
  }

  // ---------------- estado publico ----------------

  // Chave da media atual pro cliente provar que o ready/
  // sourceFailed e desta media (e nao de uma anterior).
  mediaKey() {
    if (!this.media) return null;
    const m = this.media;
    return m.kind + "|" + m.mediaId + "|"
      + m.season + "|" + m.episode;
  }

  readyCount() {
    let n = 0;
    for (const p of this.participants.values())
      if (p.ready) n += 1;
    return n;
  }

  // Gate aberto: host online, media presente e TODOS os
  // participantes ready. Sala so com o host conta.
  allReady() {
    if (!this.hostOnline || !this.media
        || this.participants.size === 0)
      return false;
    for (const p of this.participants.values())
      if (!p.ready) return false;
    return true;
  }

  // Intersecao dos caps de todos (so hashes). Quem ainda
  // nao mandou capabilities entra com [] e zera a comum:
  // sem saber o que a pessoa tem, nao da pra prometer
  // fonte comum. Ordenada pra ser deterministica.
  commonCaps() {
    const all = [...this.participants.values()];
    if (!all.length) return [];
    return all[0].caps
      .filter((cap) => all.every(
        (p) => p.caps.includes(cap)))
      .sort();
  }

  participantsList() {
    return [...this.participants.values()].map((p) => ({
      peerId: p.peerId,
      displayName: p.displayName,
      role: p.role,
      ready: p.ready === true,
      // Carregando a media atual (ainda nao ready).
      buffering: !!this.media && p.ready !== true,
      caps: [...p.caps],
    }));
  }

  snapshot(now) {
    return {
      code: this.code,
      revision: this.revision,
      hostPeerId: this.hostPeerId,
      hostOnline: this.hostOnline,
      allowGuestPause: this.allowGuestPause,
      locked: this.locked,
      media: this.media,
      mediaKey: this.mediaKey(),
      // Canonico e playback.sourceCap; espelhado aqui pra
      // quem le o snapshot sem abrir o playback.
      sourceCap: this.playback.sourceCap,
      commonCaps: this.commonCaps(),
      failedCaps: [...this.failedCaps],
      playback: {
        ...this.playback,
        // Derivados na hora: nunca dessincronizam.
        waitingReady: this.playback.intentPlaying
          && !this.playback.playing,
        allReady: this.allReady(),
        readyCount: this.readyCount(),
        participantCount: this.participants.size,
      },
      participants: this.participantsList(),
      serverNowMs: now,
    };
  }

  resetReady() {
    for (const p of this.participants.values())
      p.ready = false;
  }

  // Congela na posicao projetada e fecha o gate (rebuffer,
  // entrada de participante novo, host caiu). A intencao
  // de tocar e preservada por quem chama.
  freezeGate(now) {
    const pos = this.projectedPositionMs(now);
    this.playback = {
      ...this.playback,
      playing: false,
      positionMs: pos,
      updatedAtMs: now,
      startAtMs: 0,
      waitingReady: this.playback.intentPlaying,
    };
    return pos;
  }

  // Largada sincronizada: todos comecam juntos em
  // startAtMs, da posicao de largada. Antes disso a
  // posicao fica fixa (projectedPositionMs respeita).
  scheduleStart(now, positionMs) {
    const startAtMs = now + START_DELAY_MS;
    this.playback = {
      ...this.playback,
      playing: true,
      intentPlaying: true,
      waitingReady: false,
      positionMs,
      updatedAtMs: startAtMs,
      startAtMs,
    };
  }

  // Se a intencao e tocar, o gate esta fechado e agora
  // todos estao ready, agenda a largada uma vez. Ja
  // tocando (ou em contagem) nao reagenda.
  releaseGateIfReady(now) {
    if (!this.playback.intentPlaying
        || this.playback.playing || !this.allReady())
      return false;
    this.scheduleStart(now, this.playback.positionMs);
    return true;
  }

  // Toda mudanca de estado passa por aqui: revision sobe
  // (monotonica, so o servidor incrementa) e o estado novo
  // vai pra todos. Chat nao usa revision (tem seq proprio).
  commit(now, action, actorPeerId) {
    this.revision += 1;
    this.lastActivityMs = now;
    this.broadcast({
      type: "state",
      action: action || "sync",
      actorPeerId: actorPeerId || null,
      ...this.snapshot(now),
    });
  }

  projectedPositionMs(now) {
    const base = this.playback.positionMs;
    if (!this.playback.playing) return base;
    // Antes da largada agendada a posicao e fixa.
    const anchor = Math.max(
      this.playback.updatedAtMs, this.playback.startAtMs);
    if (now <= anchor) return base;
    return Math.min(base + (now - anchor),
      12 * 60 * 60 * 1000);
  }

  // ---------------- mensagens ----------------

  async onMessage(ws, session, event) {
    const now = Date.now();
    this.maybeExpire(now);
    if (!this.initialized) {
      this.sendError(ws, "room-closed");
      this.closeSocket(ws, 4001, "room-closed");
      return;
    }
    const raw = event && event.data;
    if (typeof raw !== "string") {
      this.sendError(ws, "invalid-message");
      return;
    }
    if (new TextEncoder().encode(raw).length
        > MAX_PAYLOAD_BYTES) {
      this.sendError(ws, "payload-too-large");
      return;
    }
    let msg = null;
    try {
      msg = JSON.parse(raw);
    } catch (e) { /* cai no invalid-message */ }
    if (!msg || typeof msg !== "object"
        || typeof msg.type !== "string") {
      this.sendError(ws, "invalid-message");
      return;
    }

    if (msg.type === "join")
      return this.handleJoin(ws, session, msg, now);

    if (!session.peerId) {
      this.sendError(ws, "not-joined");
      return;
    }
    const me = this.participants.get(session.peerId);
    if (!me) {
      this.sendError(ws, "not-joined");
      return;
    }

    switch (msg.type) {
      case "ping": {
        if (!this.rateOk(session, "ping", now))
          return this.sendError(ws, "rate-limited");
        const clientNowMs = Number(msg.clientNowMs);
        this.send(ws, {
          type: "pong",
          serverNowMs: now,
          clientNowMs: Number.isFinite(clientNowMs)
            ? Math.trunc(clientNowMs) : null,
        });
        return;
      }
      case "chat":
        return this.handleChat(ws, session, me, msg, now);
      case "ready":
        if (!this.rateOk(session, "ready", now))
          return this.sendError(ws, "rate-limited");
        return this.handleReady(ws, me, msg, now);
      case "capabilities":
        if (!this.rateOk(session, "capabilities", now))
          return this.sendError(ws, "rate-limited");
        return this.handleCapabilities(ws, me, msg, now);
      case "sourceFailed":
        if (!this.rateOk(session, "sourceFailed", now))
          return this.sendError(ws, "rate-limited");
        return this.handleSourceFailed(ws, me, msg, now);
      case "play":
      case "pause":
      case "seek":
      case "sync":
      case "setMedia":
      case "closeMedia":
      case "setAllowGuestPause":
      case "lock":
      case "kick":
        if (!this.rateOk(session, "control", now))
          return this.sendError(ws, "rate-limited");
        return this.handleControl(ws, me, msg, now);
      case "leave":
        return this.handleLeave(ws, session, me, now);
      default:
        if (!this.rateOk(session, "other", now))
          return this.sendError(ws, "rate-limited");
        return this.sendError(ws, "invalid-message");
    }
  }

  async handleJoin(ws, session, msg, now) {
    if (session.peerId)
      return this.sendError(ws, "already-joined");
    if (!this.rateOk(session, "other", now))
      return this.sendError(ws, "rate-limited");

    // Host se prova pelo token; qualquer outro vira
    // convidado, mesmo se mandar token errado (sem vazar
    // se o token existe ou nao).
    let isHost = false;
    if (typeof msg.hostToken === "string"
        && msg.hostToken.length >= 16
        && msg.hostToken.length <= 128) {
      const hash = await sha256Hex(msg.hostToken);
      isHost = timingSafeEqual(hash, this.hostTokenHash);
    }

    if (!isHost) {
      if (this.locked) {
        this.sendError(ws, "room-locked");
        this.closeSocket(ws, 4003, "room-locked");
        return;
      }
      // Com o host fora, guarda o lugar dele: convidado
      // nao ocupa a vaga que o host precisa pra voltar,
      // e o teto de 12 nunca e furado.
      const guestCap = MAX_PARTICIPANTS
        - (this.hostOnline ? 0 : 1);
      if (this.participants.size >= guestCap) {
        this.sendError(ws, "room-full");
        this.closeSocket(ws, 4003, "room-full");
        return;
      }
    } else if (this.participants.has(this.hostPeerId)) {
      // Host ja conectado em outro socket: o novo assume
      // (reconexao) e o antigo e derrubado.
      const old = this.participants.get(this.hostPeerId);
      this.participants.delete(this.hostPeerId);
      const oldSession = this.sessions.get(old.ws);
      if (oldSession) oldSession.peerId = null;
      this.sendError(old.ws, "room-closed");
      this.closeSocket(old.ws, 4002, "host-replaced");
    }

    const peerId = isHost
      ? this.hostPeerId : "p_" + randomToken(9);
    const participant = {
      peerId,
      displayName: sanitizeDisplayName(msg.displayName),
      role: isHost ? "host" : "guest",
      ws,
      joinedAtMs: now,
      // Entra carregando: ready/caps so valem quando a
      // pessoa mandar ready/capabilities nesta conexao.
      ready: false,
      caps: [],
    };
    this.participants.set(peerId, participant);
    session.peerId = peerId;
    clearTimeout(session.joinTimer);
    this.emptySinceMs = 0;
    if (isHost) {
      this.hostOnline = true;
      this.hostOfflineSinceMs = 0;
    }
    // Participante novo (ou host voltando) ainda nao
    // carregou: se a intencao e tocar, o gate fecha e a
    // posicao congela ate todos estarem ready de novo.
    if (this.playback.intentPlaying)
      this.freezeGate(now);
    this.lastActivityMs = now;
    this.scheduleCleanup();

    // Revision sobe antes do snapshot: quem entra e quem
    // ja estava veem a mesma revision pra esta entrada.
    this.revision += 1;
    this.send(ws, {
      type: "joined",
      peerId,
      role: participant.role,
      chat: this.chatBuffer.slice(),
      ...this.snapshot(now),
    });
    this.broadcast({
      type: "state",
      action: "join",
      actorPeerId: peerId,
      ...this.snapshot(now),
    }, peerId);
  }

  handleChat(ws, session, me, msg, now) {
    if (!this.rateOk(session, "chat", now))
      return this.sendError(ws, "rate-limited");
    const text = sanitizeChat(msg.text);
    if (!text) return this.sendError(ws, "invalid-chat");
    this.chatSeq += 1;
    const entry = {
      type: "chat",
      seq: this.chatSeq,
      peerId: me.peerId,
      displayName: me.displayName,
      text,
      atMs: now,
      serverNowMs: now,
    };
    this.chatBuffer.push(entry);
    if (this.chatBuffer.length > CHAT_BUFFER_SIZE)
      this.chatBuffer.splice(
        0, this.chatBuffer.length - CHAT_BUFFER_SIZE);
    this.lastActivityMs = now;
    this.broadcast(entry);
  }

  // ready de qualquer participante, so pra media atual:
  // mediaKey divergente (media ja trocou/fechou) nao muda
  // nada. positionMs e so informativo/validado -- quem
  // manda na posicao e o servidor (convidado nao busca
  // via ready).
  handleReady(ws, me, msg, now) {
    if (typeof msg.ready !== "boolean")
      return this.sendError(ws, "invalid-message");
    if (msg.positionMs != null
        && clampPositionMs(msg.positionMs) == null)
      return this.sendError(ws, "invalid-message");
    if (!this.media || msg.mediaKey !== this.mediaKey())
      return this.sendError(ws, "stale-media");
    if (me.ready === msg.ready) return; // sem mudanca
    me.ready = msg.ready;
    if (!msg.ready && this.playback.intentPlaying) {
      // Rebuffer: congela todo mundo na posicao projetada
      // ate a pessoa voltar a estar ready.
      this.freezeGate(now);
    } else if (msg.ready) {
      // Completou todos com intencao de tocar: largada
      // agendada uma vez (releaseGateIfReady nao reagenda
      // se ja estiver tocando/em contagem).
      this.releaseGateIfReady(now);
    }
    return this.commit(now, "ready", me.peerId);
  }

  // Caps do participante: so hashes opacos (sanitizeCaps
  // rejeita URL/nome/link e lista > MAX_CAPS inteira).
  handleCapabilities(ws, me, msg, now) {
    const caps = sanitizeCaps(msg.caps);
    if (!caps)
      return this.sendError(ws, "invalid-capabilities");
    const same = caps.length === me.caps.length
      && caps.every((cap) => me.caps.includes(cap));
    if (same) return; // sem mudanca
    me.caps = caps;
    return this.commit(now, "capabilities", me.peerId);
  }

  // Fonte (hash) que falhou pra alguem nesta media: entra
  // em failedCaps da geracao pros clientes pularem ela na
  // escolha da fonte comum. Cap invalido ou mediaKey
  // divergente nao registra nada.
  handleSourceFailed(ws, me, msg, now) {
    const cap = sanitizeCapHash(msg.cap);
    if (!cap)
      return this.sendError(ws, "invalid-capabilities");
    if (!this.media || msg.mediaKey !== this.mediaKey())
      return this.sendError(ws, "stale-media");
    if (this.failedCaps.includes(cap)) return;
    if (this.failedCaps.length >= MAX_FAILED_CAPS)
      return this.sendError(ws, "rate-limited");
    this.failedCaps.push(cap);
    return this.commit(now, "sourceFailed", me.peerId);
  }

  handleControl(ws, me, msg, now) {
    const isHost = me.role === "host";
    const guestPause = !isHost && this.allowGuestPause
      && (msg.type === "play" || msg.type === "pause");
    if (!isHost && !guestPause)
      return this.sendError(ws, "not-host");

    // sourceCap e so do host e so hash32: convidado que
    // tenta definir nao muda nada (nem o play dele passa);
    // valor invalido derruba a mensagem inteira.
    const cap = extractSourceCap(msg);
    if (cap.present && !isHost)
      return this.sendError(ws, "not-host");
    if (cap.invalid)
      return this.sendError(ws, "invalid-source-cap");
    // So setMedia/sync/play aplicam sourceCap; nas outras
    // mensagens ele e validado e ignorado.
    const appliesCap = msg.type === "setMedia"
      || msg.type === "sync" || msg.type === "play";
    const nextSourceCap = appliesCap && cap.present
      ? cap.value : this.playback.sourceCap;

    switch (msg.type) {
      case "play":
      case "pause":
      case "seek":
      case "sync": {
        const pos = msg.positionMs == null
          ? this.projectedPositionMs(now)
          : clampPositionMs(msg.positionMs);
        if (pos == null)
          return this.sendError(ws, "invalid-message");
        const intent = msg.type === "play" ? true
          : msg.type === "pause" ? false
          : msg.type === "seek"
            ? this.playback.intentPlaying
          : msg.playing === true;
        if (!intent) {
          this.playback = {
            ...this.playback,
            playing: false,
            intentPlaying: false,
            waitingReady: false,
            positionMs: pos,
            updatedAtMs: now,
            startAtMs: 0,
            sourceCap: nextSourceCap,
          };
          return this.commit(now, msg.type, me.peerId);
        }
        if (!this.allReady()) {
          // Gate fechado: intencao registrada, posicao
          // segurada ate todos carregarem.
          this.playback = {
            ...this.playback,
            playing: false,
            intentPlaying: true,
            waitingReady: true,
            positionMs: pos,
            updatedAtMs: now,
            startAtMs: 0,
            sourceCap: nextSourceCap,
          };
          return this.commit(now, msg.type, me.peerId);
        }
        // Gate aberto. play/seek (comando explicito) sempre
        // reagendam a largada; sync periodico ja tocando
        // nao congela a sala de novo: em contagem mantem a
        // largada, tocando so reancora -- salvo salto de
        // posicao, que reagenda como um seek.
        const pb = this.playback;
        const drift = pb.playing && pb.startAtMs > now
          ? Math.abs(pos - pb.positionMs)
          : Math.abs(pos - this.projectedPositionMs(now));
        if (msg.type === "sync" && pb.playing
            && drift <= SYNC_RESCHEDULE_DRIFT_MS) {
          this.playback = pb.startAtMs > now
            ? { ...pb, sourceCap: nextSourceCap }
            : {
              ...pb,
              intentPlaying: true,
              waitingReady: false,
              positionMs: pos,
              updatedAtMs: now,
              sourceCap: nextSourceCap,
            };
          return this.commit(now, msg.type, me.peerId);
        }
        this.playback = { ...pb, sourceCap: nextSourceCap };
        this.scheduleStart(now, pos);
        return this.commit(now, msg.type, me.peerId);
      }
      case "setMedia": {
        const media = sanitizeMedia(msg.media);
        if (!media)
          return this.sendError(ws, "invalid-media");
        this.media = media;
        // Media nova: ninguem esta ready nela, falhas da
        // anterior nao valem, e sourceCap so continua se
        // vier um novo nesta mensagem.
        this.resetReady();
        this.failedCaps = [];
        const pos = msg.playback
          ? clampPositionMs(msg.playback.positionMs) : null;
        const intent = !!(msg.playback
          && msg.playback.playing === true);
        this.playback = {
          playing: false,
          positionMs: pos == null ? 0 : pos,
          updatedAtMs: now,
          intentPlaying: intent,
          waitingReady: intent,
          startAtMs: 0,
          mediaGeneration:
            this.playback.mediaGeneration + 1,
          sourceCap: cap.present ? cap.value : null,
        };
        return this.commit(now, "setMedia", me.peerId);
      }
      case "closeMedia": {
        // Host saiu do filme: fecha pra todos, sem fechar
        // a sala. Convidado nao chega aqui (not-host).
        this.media = null;
        this.resetReady();
        this.failedCaps = [];
        this.playback = {
          playing: false,
          positionMs: 0,
          updatedAtMs: now,
          intentPlaying: false,
          waitingReady: false,
          startAtMs: 0,
          mediaGeneration:
            this.playback.mediaGeneration + 1,
          sourceCap: null,
        };
        return this.commit(now, "closeMedia", me.peerId);
      }
      case "setAllowGuestPause": {
        if (typeof msg.value !== "boolean")
          return this.sendError(ws, "invalid-message");
        this.allowGuestPause = msg.value;
        return this.commit(
          now, "setAllowGuestPause", me.peerId);
      }
      case "lock": {
        if (typeof msg.locked !== "boolean")
          return this.sendError(ws, "invalid-message");
        this.locked = msg.locked;
        return this.commit(now, "lock", me.peerId);
      }
      case "kick": {
        const targetId = String(msg.peerId || "");
        const target = this.participants.get(targetId);
        if (!target || target.role === "host")
          return this.sendError(ws, "peer-not-found");
        this.participants.delete(targetId);
        const targetSession = this.sessions.get(target.ws);
        if (targetSession) targetSession.peerId = null;
        this.send(target.ws, {
          type: "kicked",
          serverNowMs: now,
        });
        this.closeSocket(target.ws, 4004, "kicked");
        // Quem travava o gate saiu: se os restantes estao
        // ready e a intencao e tocar, agenda a largada.
        this.releaseGateIfReady(now);
        return this.commit(now, "kick", me.peerId);
      }
      default:
        return this.sendError(ws, "invalid-message");
    }
  }

  handleLeave(ws, session, me, now) {
    if (me.role === "host") {
      // Host saiu de proposito: sala fecha pra todos.
      this.closeRoom("host-left", now);
      return;
    }
    this.participants.delete(me.peerId);
    session.peerId = null;
    this.send(ws, { type: "left", serverNowMs: now });
    this.closeSocket(ws, 1000, "left");
    if (this.participants.size === 0)
      this.emptySinceMs = now;
    // Quem travava o gate saiu: restantes ready + intencao
    // de tocar agenda a largada (host offline nunca libera,
    // allReady exige hostOnline).
    this.releaseGateIfReady(now);
    this.commit(now, "leave", me.peerId);
    this.scheduleCleanup();
  }

  onDisconnect(ws, session) {
    clearTimeout(session.joinTimer);
    this.sessions.delete(ws);
    const peerId = session.peerId;
    session.peerId = null;
    if (!peerId || !this.initialized) return;
    const me = this.participants.get(peerId);
    if (!me || me.ws !== ws) return;
    this.participants.delete(peerId);
    const now = Date.now();
    if (me.role === "host") {
      // Queda (nao leave): congela o gate (intencao
      // preservada, mas host offline nunca libera a
      // largada), avisa e da HOST_GRACE_MS pro host voltar
      // com o token. Sem voltar, fecha.
      this.hostOnline = false;
      this.hostOfflineSinceMs = now;
      this.freezeGate(now);
      if (this.participants.size === 0) {
        this.emptySinceMs = now;
      } else {
        this.commit(now, "host-offline", peerId);
      }
    } else if (this.participants.size > 0) {
      this.releaseGateIfReady(now);
      this.commit(now, "leave", peerId);
    } else {
      this.emptySinceMs = now;
    }
    this.scheduleCleanup();
  }

  // ---------------- TTL / limpeza ----------------

  maybeExpire(now) {
    if (!this.initialized) return;
    if (now - this.lastActivityMs >= ROOM_TTL_MS)
      return this.closeRoom("expired", now);
    if (this.participants.size === 0
        && this.emptySinceMs > 0
        && now - this.emptySinceMs >= EMPTY_GRACE_MS)
      return this.closeRoom("empty", now);
    if (!this.hostOnline && this.hostOfflineSinceMs > 0
        && this.participants.size > 0
        && now - this.hostOfflineSinceMs >= HOST_GRACE_MS)
      return this.closeRoom("host-left", now);
  }

  scheduleCleanup() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.initialized) return;
    const now = Date.now();
    let deadline = this.lastActivityMs + ROOM_TTL_MS;
    if (this.participants.size === 0 && this.emptySinceMs > 0)
      deadline = Math.min(
        deadline, this.emptySinceMs + EMPTY_GRACE_MS);
    if (!this.hostOnline && this.hostOfflineSinceMs > 0
        && this.participants.size > 0)
      deadline = Math.min(
        deadline, this.hostOfflineSinceMs + HOST_GRACE_MS);
    const wait = Math.max(250, deadline - now);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.maybeExpire(Date.now());
      if (this.initialized) this.scheduleCleanup();
    }, wait);
  }

  closeRoom(reason, now) {
    if (!this.initialized) return;
    const payload = {
      type: "closed",
      reason,
      serverNowMs: now || Date.now(),
    };
    for (const p of this.participants.values()) {
      this.send(p.ws, payload);
      this.closeSocket(p.ws, 4001, reason);
    }
    for (const [ws, session] of this.sessions) {
      clearTimeout(session.joinTimer);
      if (!session.peerId) this.closeSocket(ws, 4001, reason);
    }
    if (this.timer) clearTimeout(this.timer);
    this.reset();
  }
}
