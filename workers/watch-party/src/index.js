// Watch Party: Worker de entrada (rotas publicas).
//
//   POST /api/wp/rooms
//     { displayName?, allowGuestPause?, media?, playback? }
//     -> 201 { code, hostToken, hostPeerId, wsPath,
//              revision, serverNowMs }
//   GET  /api/wp/rooms/:code/ws   (upgrade WebSocket)
//     -> Durable Object WatchPartyRoom daquele code
//   GET  /api/wp/health -> { ok, serverNowMs }
//
// O codigo (6 caracteres, sem 0/O/1/I) e gerado aqui e o
// objeto da sala confirma se esta livre (colisao tenta
// outro codigo). hostToken e opaco, emitido uma vez nesta
// resposta: o cliente guarda em memoria e apresenta na
// mensagem "join" do WebSocket (nunca na URL, que vaza em
// log). O servidor guarda so o hash do token, dentro do
// objeto da sala, em memoria. Nada aqui loga token,
// e-mail ou UID -- nao ha conta neste servico.
//
// Criacao tem rate-limit por IP: binding CREATE_LIMITER da
// Cloudflare quando configurado (wrangler.toml) e contador
// em memoria do isolate como reserva. O IP entra so como
// hash no contador em memoria, nunca em log/resposta.

import {
  MAX_PAYLOAD_BYTES,
  clampPositionMs,
  generateCode,
  isValidCode,
  normalizeCode,
  randomToken,
  sanitizeMedia,
  sha256Hex,
} from "./sanitize.js";

export { WatchPartyRoom } from "./room.js";

const CREATE_LIMIT = 10;
const CREATE_WINDOW_MS = 60 * 1000;
const createHits = new Map(); // hashIp -> [timestamps]

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "cache-control": "no-store",
    },
  });
}

async function createRateOk(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  const key = ip ? await sha256Hex(ip) : "sem-ip";
  if (env && env.CREATE_LIMITER
      && typeof env.CREATE_LIMITER.limit === "function") {
    try {
      const { success } = await env.CREATE_LIMITER.limit(
        { key });
      if (!success) return false;
      return true;
    } catch (e) { /* binding falhou: cai no contador */ }
  }
  const now = Date.now();
  let hits = createHits.get(key);
  if (!hits) {
    hits = [];
    createHits.set(key, hits);
  }
  while (hits.length && now - hits[0] >= CREATE_WINDOW_MS)
    hits.shift();
  if (hits.length >= CREATE_LIMIT) return false;
  hits.push(now);
  // Poda ocasional pra nao crescer sem fim no isolate.
  if (createHits.size > 10000) {
    for (const [k, v] of createHits) {
      while (v.length && now - v[0] >= CREATE_WINDOW_MS)
        v.shift();
      if (!v.length) createHits.delete(k);
    }
  }
  return true;
}

async function readJsonBody(request) {
  const text = await request.text();
  if (!text) return {};
  if (new TextEncoder().encode(text).length
      > MAX_PAYLOAD_BYTES)
    return null;
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object"
      && !Array.isArray(body) ? body : null;
  } catch (e) {
    return null;
  }
}

async function createRoom(request, env) {
  if (!env || !env.WATCH_PARTY_ROOMS)
    return json(503, { error: "rooms-unavailable" });
  if (!(await createRateOk(request, env)))
    return json(429, { error: "rate-limited" });
  const body = await readJsonBody(request);
  if (!body) return json(400, { error: "invalid-message" });

  const media = body.media == null
    ? null : sanitizeMedia(body.media);
  if (body.media != null && !media)
    return json(400, { error: "invalid-media" });
  const pos = body.playback
    ? clampPositionMs(body.playback.positionMs) : null;

  const hostToken = randomToken(32);
  const hostTokenHash = await sha256Hex(hostToken);

  // Codigo livre: o objeto da sala recusa (409) se ja
  // estiver inicializado; tenta outro codigo algumas vezes.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const stub = env.WATCH_PARTY_ROOMS.get(
      env.WATCH_PARTY_ROOMS.idFromName(code));
    const res = await stub.fetch("https://wp.internal/init", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-wp-internal": "1",
      },
      body: JSON.stringify({
        code,
        hostTokenHash,
        allowGuestPause: body.allowGuestPause === true,
        media,
        playback: {
          playing: !!(body.playback
            && body.playback.playing === true),
          positionMs: pos == null ? 0 : pos,
        },
      }),
    });
    if (res.status === 409) continue;
    if (!res.ok) return json(502, { error: "server" });
    const data = await res.json();
    return json(201, {
      code: data.code,
      hostToken,
      hostPeerId: data.hostPeerId,
      wsPath: "/api/wp/rooms/" + data.code + "/ws",
      revision: data.revision,
      serverNowMs: data.serverNowMs,
    });
  }
  return json(503, { error: "server" });
}

async function joinSocket(request, env, rawCode) {
  if (!env || !env.WATCH_PARTY_ROOMS)
    return json(503, { error: "rooms-unavailable" });
  const code = normalizeCode(
    decodeURIComponent(rawCode || ""));
  if (!isValidCode(code))
    return json(400, { error: "invalid-code" });
  if (request.headers.get("upgrade") !== "websocket")
    return json(426, { error: "upgrade-required" });
  const stub = env.WATCH_PARTY_ROOMS.get(
    env.WATCH_PARTY_ROOMS.idFromName(code));
  const headers = new Headers(request.headers);
  headers.set("x-wp-internal", "1");
  return stub.fetch(new Request(request.url, {
    method: "GET",
    headers,
  }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS"
        && path.startsWith("/api/wp/")) {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "86400",
        },
      });
    }

    if (path === "/api/wp/health" && request.method === "GET")
      return json(200, { ok: true, serverNowMs: Date.now() });

    if (path === "/api/wp/rooms") {
      if (request.method !== "POST")
        return json(405, { error: "method-not-allowed" });
      return createRoom(request, env);
    }

    const m = path.match(/^\/api\/wp\/rooms\/([^/]+)\/ws$/);
    if (m) {
      if (request.method !== "GET")
        return json(405, { error: "method-not-allowed" });
      return joinSocket(request, env, m[1]);
    }

    return json(404, { error: "not-found" });
  },
};
