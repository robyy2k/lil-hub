// Watch Party (PC): nucleo puro da sala sincronizada,
// espelho de src/com/lilgoat/jammifytv/WatchPartyCore.java
// (mesmo contrato e mesmas regras). Sem DOM, sem rede: o
// renderer (app.js) e o harness Node usam as regras daqui.
//
// Seguranca do payload: descriptor/chat NUNCA carregam URL
// de stream, token, cookie, e-mail ou UID. O descriptor
// leva so kind+mediaId (id publico do catalogo) e cada
// aparelho resolve a propria fonte, igual ao castVideo do
// Connect v2. Nada aqui loga nem expoe segredo.
//
// Relogio: clockOffsetMs = relogioDoHost - relogioLocal
// (somar ao "agora" local para falar na hora do host).
(function (root) {
  "use strict";

  const State = Object.freeze({
    IDLE: "IDLE", HOSTING: "HOSTING", JOINING: "JOINING",
    SYNCED: "SYNCED", REBUFFERING: "REBUFFERING",
    DISCONNECTED: "DISCONNECTED" });
  const Role = Object.freeze({ HOST: "HOST", GUEST: "GUEST" });
  const DriftAction = Object.freeze({
    IGNORE: "IGNORE", SMOOTH: "SMOOTH", SEEK: "SEEK" });

  const CODE_LENGTH = 6;
  const MAX_PARTICIPANTS = 12;
  const ROOM_TTL_MS = 30 * 60 * 1000;
  const DRIFT_IGNORE_MS = 250;
  const DRIFT_SMOOTH_MS = 1200;
  const HOST_TIMEOUT_MS = 45 * 1000;
  const MAX_CHAT_LENGTH = 120;
  const MAX_TITLE_LENGTH = 120;
  const MAX_MEDIA_ID_LENGTH = 128;

  // Sem 0/O/1/I (ambiguidade ao ditar/digitar o codigo).
  const CODE_ALPHABET =
    "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  const QUICK_REPLIES = Object.freeze(
    ["Espera 1 min", "Bora", "Volta um pouco"]);

  // ---------------- codigo da sala ----------------

  // random opcional: funcao ()->[0,1) ou {nextInt(n)} (o
  // harness injeta deterministico). Padrao: crypto quando
  // existe, senao Math.random.
  function generateCode(random) {
    const pick = () => {
      if (typeof random === "function")
        return Math.floor(random() * CODE_ALPHABET.length)
          % CODE_ALPHABET.length;
      if (random && typeof random.nextInt === "function")
        return random.nextInt(CODE_ALPHABET.length)
          % CODE_ALPHABET.length;
      const c = typeof crypto !== "undefined" ? crypto
        : null;
      if (c && c.getRandomValues) {
        const buf = new Uint32Array(1);
        c.getRandomValues(buf);
        return buf[0] % CODE_ALPHABET.length;
      }
      return Math.floor(Math.random()
        * CODE_ALPHABET.length);
    };
    let out = "";
    for (let i = 0; i < CODE_LENGTH; i++)
      out += CODE_ALPHABET[pick()];
    return out;
  }

  // Maiusculas, sem espacos/hifens. Null vira "". Nao
  // "corrige" O->0 nem I->1: esses caracteres nao existem
  // no alfabeto, entao o codigo continua invalido.
  function normalizeCode(code) {
    if (code == null) return "";
    return String(code).replace(/[\s-]/g, "").toUpperCase();
  }

  function isValidCode(code) {
    const n = normalizeCode(code);
    if (n.length !== CODE_LENGTH) return false;
    for (const c of n)
      if (!CODE_ALPHABET.includes(c)) return false;
    return true;
  }

  // ---------------- descriptor ----------------

  // Replica da regra de castSafeImage de pc/features.js
  // (nao importa de la pra nao criar ciclo renderer<->core;
  // se a regra mudar la, mudar aqui tambem). Divergencia
  // herdada vs Android: aqui URL assinada perde query/
  // fragmento/credencial e sobrevive; no Java
  // (YtmPlaylistCore.castSafeImage) ela e descartada ("").
  const CAST_SIGNED_RE =
    /[?&](token|sig|signature|expires|expiry|key-pair-id|policy|auth|credential|x-amz-[^=&]*|x-goog-[^=&]*)=/i;
  function castSafeImage(raw) {
    const s = String(raw || "").trim();
    if (!s || /^(data|blob|file):/i.test(s)) return "";
    try {
      const u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:")
        return "";
      if (u.username || u.password
          || CAST_SIGNED_RE.test(u.search)) {
        u.username = ""; u.password = "";
        u.search = ""; u.hash = "";
      }
      return u.href.slice(0, 600);
    } catch (e) {
      return CAST_SIGNED_RE.test(s) ? "" : s.slice(0, 600);
    }
  }

  function kindOk(kind) {
    return kind === "movie" || kind === "series"
      || kind === "anime" || kind === "dorama"
      || kind === "music";
  }

  // Id publico de catalogo (tmdb/imdb/videoId e afins): so
  // [A-Za-z0-9._:-], sem URL/token/cookie/e-mail e sem cara
  // de UID (token opaco longo misto) ou UUID.
  function mediaIdOk(id) {
    if (!id || id.length > MAX_MEDIA_ID_LENGTH) return false;
    const low = id.toLowerCase();
    const bad = ["http://", "https://", "://", "token",
      "sig=", "signature", "expires", "cookie",
      "authorization", "password", "secret", "auth=",
      "key=", "x-amz", "x-goog", "@"];
    for (const b of bad) if (low.includes(b)) return false;
    if (!/^[A-Za-z0-9._:-]+$/.test(id)) return false;
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
        .test(id))
      return false;
    // Cara de UID: opaco, longo, so alfanumerico misto.
    if (id.length >= 20 && /[A-Z]/.test(id)
        && /[a-z]/.test(id) && /[0-9]/.test(id)
        && !/[._:-]/.test(id))
      return false;
    return true;
  }

  // Titulo exibivel: sem controle, sem token de URL/e-mail
  // solto no meio, espacos colapsados, truncado.
  function cleanTitle(title) {
    if (title == null) return "";
    const kept = [];
    for (const tok of String(title).split(/\s+/)) {
      if (!tok) continue;
      const low = tok.toLowerCase();
      if (low.includes("://") || low.startsWith("www.")
          || tok.includes("@") || low.includes("token=")
          || low.includes("sig="))
        continue;
      kept.push(tok);
    }
    let out = kept.join(" ")
      .replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (out.length > MAX_TITLE_LENGTH)
      out = out.slice(0, MAX_TITLE_LENGTH).trim();
    return out;
  }

  // Null se kind invalido ou mediaId sujo/vazio. Poster
  // sempre via castSafeImage acima.
  function sanitizeDescriptor(kind, mediaId, season,
      episode, title, posterUrl) {
    const k = String(kind || "").trim().toLowerCase();
    if (!kindOk(k)) return null;
    const id = String(mediaId || "").trim();
    if (!mediaIdOk(id)) return null;
    let s = Math.trunc(Number(season) || 0);
    let e = Math.trunc(Number(episode) || 0);
    if (k === "movie" || k === "music") {
      s = 0; e = 0;
    } else {
      s = Math.max(0, Math.min(999, s));
      e = Math.max(0, Math.min(9999, e));
    }
    return { kind: k, mediaId: id, title: cleanTitle(title),
      posterUrl: castSafeImage(posterUrl),
      season: s, episode: e };
  }

  // ---------------- sincronia ----------------

  // Posicao do host projetada para agora. Pausado nao anda;
  // updatedAt no futuro (skew) nao volta a posicao.
  function projectedPositionMs(hostPositionMs, updatedAtMs,
      nowMs, playing, clockOffsetMs) {
    const base = Math.max(0, Number(hostPositionMs) || 0);
    if (!playing) return base;
    const hostNow = (Number(nowMs) || 0)
      + (Number(clockOffsetMs) || 0);
    const elapsed = hostNow - (Number(updatedAtMs) || 0);
    return base + Math.max(0, elapsed);
  }

  // <=250ms ignora, <=1200ms corrige suave (rate), acima
  // seek direto. Limites inclusivos na faixa menor.
  function driftAction(localMs, projectedMs) {
    const diff = Math.abs(
      (Number(localMs) || 0) - (Number(projectedMs) || 0));
    if (diff <= DRIFT_IGNORE_MS) return DriftAction.IGNORE;
    if (diff <= DRIFT_SMOOTH_MS) return DriftAction.SMOOTH;
    return DriftAction.SEEK;
  }


  // ---------------- gate / caps / fontes ----------------

  // mediaKey do protocolo: kind|mediaId|season|episode.
  function mediaKeyOf(d) {
    if (!d || !kindOk(String(d.kind || '').toLowerCase())
        || !mediaIdOk(String(d.mediaId || '')))
      return '';
    const k = String(d.kind).toLowerCase();
    const season = k === 'movie' || k === 'music' ? 0
      : Math.max(0, Math.min(999,
          Math.trunc(Number(d.season) || 0)));
    const episode = k === 'movie' || k === 'music' ? 0
      : Math.max(0, Math.min(9999,
          Math.trunc(Number(d.episode) || 0)));
    return [k, String(d.mediaId), season, episode].join('|');
  }
  function cleanMediaKey(raw) {
    const s = String(raw || '').trim();
    if (!s || s.length > 160 || /[\s@]/.test(s)
        || s.includes('://'))
      return '';
    const parts = s.split('|');
    if (parts.length !== 4) return '';
    const key = mediaKeyOf({ kind: parts[0],
      mediaId: parts[1], season: parts[2],
      episode: parts[3] });
    return key === s ? s : '';
  }

  // Nome/id do addon normalizado pra cap: sem acento,
  // minusculo, nao-alfanumerico vira hifen. Nunca o nome
  // nem o link atravessam: so o hash abaixo.
  function normalizeCapId(raw) {
    let s = String(raw == null ? '' : raw).trim();
    try {
      s = s.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    } catch (e) {}
    return s.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '').slice(0, 80);
  }

  // SHA-256 sincrono (crypto.subtle e assincrono e a
  // ordenacao de fontes precisa do cap na hora). Entrada
  // curta (prefixo + id normalizado), sem segredo.
  const SHA256_K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,
    0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,
    0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,
    0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,
    0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,
    0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,
    0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,
    0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,
    0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  function sha256Hex(text) {
    const bytes = [];
    const str = String(text || '');
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) {
        bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff
          && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        c = 0x10000 + ((c - 0xd800) << 10)
          + (c2 - 0xdc00);
        bytes.push(0xf0 | (c >> 18),
          0x80 | ((c >> 12) & 0x3f),
          0x80 | ((c >> 6) & 0x3f),
          0x80 | (c & 0x3f));
      } else {
        bytes.push(0xe0 | (c >> 12),
          0x80 | ((c >> 6) & 0x3f),
          0x80 | (c & 0x3f));
      }
    }
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--)
      bytes.push(Math.floor(bitLen / Math.pow(2, i * 8))
        & 0xff);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,
      0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const w = new Array(64);
    for (let off = 0; off < bytes.length; off += 64) {
      for (let i = 0; i < 16; i++)
        w[i] = (bytes[off + i * 4] << 24)
          | (bytes[off + i * 4 + 1] << 16)
          | (bytes[off + i * 4 + 2] << 8)
          | bytes[off + i * 4 + 3];
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18)
          ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19)
          ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      let [a,b,c,d,e,f,g,hh] = h;
      for (let i = 0; i < 64; i++) {
        const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + s1 + ch + SHA256_K[i] + w[i]) | 0;
        const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (s0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h = h.map((x, i) =>
        (x + [a,b,c,d,e,f,g,hh][i]) | 0);
    }
    return h.map(x => (x >>> 0).toString(16)
      .padStart(8, '0')).join('');
  }
  // cap = primeiros 32 hex de SHA-256("wp-cap-v1|"+id).
  function capForAddon(raw) {
    const id = normalizeCapId(raw);
    if (!id) return '';
    return sha256Hex('wp-cap-v1|' + id).slice(0, 32);
  }
  function cleanCap(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return /^[0-9a-f]{32}$/.test(s) ? s : '';
  }
  function cleanCaps(list) {
    const out = [];
    (Array.isArray(list) ? list : []).forEach(raw => {
      const cap = cleanCap(raw);
      if (cap && !out.includes(cap) && out.length < 64)
        out.push(cap);
    });
    return out;
  }

  // Gate: intentPlaying manda; waitingReady/!allReady ou
  // startAtMs no futuro (relogio do servidor) seguram
  // pausado. Sem campos do gate (backend antigo),
  // allReady ausente vale true: nao inventa trava.
  function gateHeld(pb, serverNowMs) {
    if (!pb || pb.intentPlaying !== true) return false;
    if (pb.waitingReady === true) return true;
    if (pb.allReady === false) return true;
    const startAt = Number(pb.startAtMs) || 0;
    return startAt > (Number(serverNowMs) || 0);
  }
  // Posicao projetada com largada agendada: segurado nao
  // anda; depois do startAt anda a partir dele (ou do
  // updatedAt, se o snapshot ja nasceu tocando).
  function gateProjectedMs(pb, serverNowMs) {
    if (!pb) return 0;
    const base = Math.max(0, Number(pb.positionMs) || 0);
    const now = Number(serverNowMs) || 0;
    if (pb.intentPlaying !== true || pb.allReady === false
        || pb.waitingReady === true)
      return base;
    const startAt = Number(pb.startAtMs) || 0;
    if (startAt > now) return base;
    const from = Math.max(startAt,
      Number(pb.updatedAtMs) || 0);
    return base + Math.max(0, now - from);
  }

  // Ready local: casa o descriptor, canplay (readyState
  // >=3) e buffer a frente >=3s; resto curto, midia
  // curta ou musica com >=1,5s tambem contam. Buscando
  // (seeking) ou encerrado nunca e ready.
  function readyDecision(o) {
    const x = o || {};
    if (!x.matches || x.seeking || x.ended) return false;
    if (!(Number(x.readyState) >= 3)) return false;
    const ahead = Number(x.bufferedAheadSec) || 0;
    const dur = Number(x.durationSec) || 0;
    const pos = Number(x.currentTimeSec) || 0;
    if (ahead >= 3) return true;
    if (dur > 0 && dur - pos <= 3.5) return true;
    if (dur > 0 && dur <= 12 && ahead > 0) return true;
    if (x.kind === 'music' && ahead >= 1.5) return true;
    return false;
  }

  // Ordem de fontes na sala (estavel dentro da faixa):
  // mesma origem do host (sourceCap) primeiro, depois
  // origem comum a todos, depois qualquer outra, e
  // origem que ja falhou por ultimo. capOf(fonte) devolve
  // o cap ou '' (offline/generico: faixa propria no
  // chamador via offlineOf).
  function orderSourcesByCaps(sources, opts) {
    const o = opts || {};
    const capOf = typeof o.capOf === 'function'
      ? o.capOf : () => '';
    const offlineOf = typeof o.offlineOf === 'function'
      ? o.offlineOf : () => false;
    const common = new Set(cleanCaps(o.commonCaps));
    const failed = new Set(cleanCaps(o.failedCaps));
    const exact = cleanCap(o.sourceCap);
    const tier = s => {
      if (offlineOf(s)) return 0;
      const cap = cleanCap(capOf(s));
      if (cap && failed.has(cap)) return 4;
      if (cap && exact && cap === exact) return 1;
      if (cap && common.has(cap)) return 2;
      return 3;
    };
    return (Array.isArray(sources) ? sources : [])
      .map((s, i) => ({ s, i, t: tier(s) }))
      .sort((a, b) => a.t - b.t || a.i - b.i)
      .map(x => x.s);
  }

  // ---------------- permissoes ----------------

  // Host tudo; guest so play/pause se o host liberou. Acao
  // desconhecida ou role invalido: ninguem.
  function canControl(role, action, guestPauseAllowed) {
    if (role !== Role.HOST && role !== Role.GUEST)
      return false;
    const a = String(action || "").trim().toLowerCase();
    const known = ["play", "pause", "seek", "change",
      "lock", "kick", "close"].includes(a);
    if (!known) return false;
    if (role === Role.HOST) return true;
    return !!guestPauseAllowed
      && (a === "play" || a === "pause");
  }

  // Perfil infantil so entra com PIN verificado.
  function canJoin(kidsProfile, pinVerified) {
    return !kidsProfile || !!pinVerified;
  }

  function isRoomExpired(lastActivityMs, nowMs) {
    const last = Number(lastActivityMs) || 0;
    const now = Number(nowMs) || 0;
    if (last <= 0) return true;
    if (now < last) return false;
    return now - last >= ROOM_TTL_MS;
  }

  // ---------------- chat ----------------

  // Mensagem curta e limpa, ou null. URL/e-mail/token nao
  // atravessam; texto longo trunca em MAX_CHAT_LENGTH.
  function sanitizeChat(text) {
    if (text == null) return null;
    const t = String(text)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ").trim();
    if (!t) return null;
    const low = t.toLowerCase();
    const bad = ["http://", "https://", "://", "www.",
      "token=", "sig=", "signature=", "expires=",
      "authorization", "cookie", "password", "secret",
      "bearer "];
    for (const b of bad) if (low.includes(b)) return null;
    if (t.includes("@")) return null;
    const out = t.length > MAX_CHAT_LENGTH
      ? t.slice(0, MAX_CHAT_LENGTH).trim() : t;
    return out || null;
  }

  // ---------------- sessao ----------------

  // Estado local da sala neste aparelho. Nao guarda conta,
  // perfil nem UID: isolamento conta/perfil/convidado e do
  // transporte/UI. generation identifica a encarnacao da
  // sala: host gera nova a cada startHosting; guest comeca
  // em 0 e ou a UI grava a generation da sala antes dos
  // pacotes, ou o primeiro pacote aceito adota a dele.
  function createSession() {
    const s = {
      state: State.IDLE,
      role: null,
      code: "",
      revision: 0,
      generation: 0,
      suppressBroadcastUntilMs: 0,
      participantCount: 0,
      guestPauseAllowed: false,
      locked: false,

      startHosting(roomCode) {
        s.state = State.HOSTING;
        s.role = Role.HOST;
        s.code = normalizeCode(roomCode);
        s.revision = 0;
        s.generation = s.generation + 1;
        s.suppressBroadcastUntilMs = 0;
        s.participantCount = 1;
        s.guestPauseAllowed = false;
        s.locked = false;
      },
      startJoining(roomCode) {
        s.state = State.JOINING;
        s.role = Role.GUEST;
        s.code = normalizeCode(roomCode);
        s.revision = 0;
        s.generation = 0;
        s.suppressBroadcastUntilMs = 0;
        s.participantCount = 0;
        s.guestPauseAllowed = false;
        s.locked = false;
      },
      markSynced() {
        if (s.state === State.JOINING
            || s.state === State.REBUFFERING
            || s.state === State.HOSTING)
          s.state = State.SYNCED;
      },
      markRebuffering() {
        if (s.state === State.SYNCED
            || s.state === State.JOINING
            || s.state === State.HOSTING)
          s.state = State.REBUFFERING;
      },
      disconnect() {
        s.state = State.DISCONNECTED;
        s.participantCount = 0;
        s.suppressBroadcastUntilMs = 0;
      },
      // Aceita pacote mais novo da mesma encarnacao.
      // Revision <= ultima ou generation diferente (ja
      // conhecida) descarta sem tocar no estado.
      acceptPacket(packetRevision, packetGeneration) {
        if (s.state === State.IDLE
            || s.state === State.DISCONNECTED)
          return false;
        const rev = Number(packetRevision) || 0;
        const gen = Number(packetGeneration) || 0;
        if (rev <= s.revision) return false;
        if (s.generation !== 0 && gen !== s.generation)
          return false;
        if (s.generation === 0 && gen === 0) return false;
        s.generation = gen;
        s.revision = rev;
        return true;
      },
      // Anti-eco: depois de aplicar estado remoto, nao
      // rebroadcastar o que acabou de receber.
      suppressBroadcast(nowMs, windowMs) {
        const until = (Number(nowMs) || 0)
          + Math.max(0, Number(windowMs) || 0);
        if (until > s.suppressBroadcastUntilMs)
          s.suppressBroadcastUntilMs = until;
      },
      shouldBroadcast(nowMs) {
        if (s.state !== State.HOSTING
            && s.state !== State.SYNCED)
          return false;
        return (Number(nowMs) || 0)
          >= s.suppressBroadcastUntilMs;
      },
      // lastHostSeenMs <= 0 = nunca visto = timeout.
      hostTimedOut(lastHostSeenMs, nowMs) {
        const last = Number(lastHostSeenMs) || 0;
        const now = Number(nowMs) || 0;
        if (last <= 0) return true;
        if (now < last) return false;
        return now - last > HOST_TIMEOUT_MS;
      },
      canAddParticipant() {
        if (s.state === State.IDLE
            || s.state === State.DISCONNECTED)
          return false;
        if (s.locked) return false;
        return s.participantCount < MAX_PARTICIPANTS;
      },
    };
    return s;
  }

  const api = { State, Role, DriftAction, CODE_LENGTH,
    MAX_PARTICIPANTS, ROOM_TTL_MS, DRIFT_IGNORE_MS,
    DRIFT_SMOOTH_MS, HOST_TIMEOUT_MS, MAX_CHAT_LENGTH,
    generateCode, isValidCode, normalizeCode,
    sanitizeDescriptor, projectedPositionMs, driftAction,
    mediaKeyOf, cleanMediaKey, normalizeCapId, sha256Hex,
    capForAddon, cleanCap, cleanCaps, gateHeld,
    gateProjectedMs, readyDecision, orderSourcesByCaps,
    canControl, canJoin, isRoomExpired, sanitizeChat,
    QUICK_REPLIES, createSession };
  if (typeof module !== "undefined" && module.exports)
    module.exports = api;
  root.LilWatchParty = api;
})(typeof window !== "undefined" ? window : globalThis);
