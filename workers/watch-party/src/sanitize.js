// Watch Party (servidor): sanitizacao estrita do payload.
//
// Espelha as regras do nucleo do cliente
// (pc/watch-party.js / WatchPartyCore.java): codigo de 6
// caracteres sem 0/O/1/I, teto de 12 participantes, TTL de
// 30 min, descriptor so com kind/mediaId/season/episode/
// title/posterUrl. O servidor e MAIS estrito que o cliente:
// media com URL assinada, token, cookie, e-mail ou cara de
// UID e REJEITADA inteira (o cliente ja manda o payload
// canonico sanitizado; se chegou sujo, nao atravessa).
// posterUrl segue a regra dura do castSafeImage do Android
// (YtmPlaylistCore): URL assinada e descartada/rejeitada,
// nunca "limpa e aproveitada" como no PC.
//
// Nada aqui loga, guarda ou devolve segredo: funcoes puras
// de validacao, sem rede e sem estado.

export const CODE_LENGTH = 6;
export const MAX_PARTICIPANTS = 12;
export const ROOM_TTL_MS = 30 * 60 * 1000;
export const MAX_CHAT_LENGTH = 120;
export const MAX_TITLE_LENGTH = 120;
export const MAX_MEDIA_ID_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 24;
export const MAX_POSITION_MS = 12 * 60 * 60 * 1000;
export const MAX_PAYLOAD_BYTES = 8192;
export const CHAT_BUFFER_SIZE = 50;
export const MAX_CAPS = 64;
export const MAX_FAILED_CAPS = 128;

// Sem 0/O/1/I (ambiguidade ao ditar/digitar o codigo).
export const CODE_ALPHABET =
  "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const KINDS = new Set(
  ["movie", "series", "anime", "dorama", "music"]);

// ---------------- codigo da sala ----------------

export function generateCode() {
  const buf = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(buf);
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++)
    out += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
  return out;
}

export function normalizeCode(code) {
  if (code == null) return "";
  return String(code).replace(/[\s-]/g, "").toUpperCase();
}

export function isValidCode(code) {
  const n = normalizeCode(code);
  if (n.length !== CODE_LENGTH) return false;
  for (const c of n)
    if (!CODE_ALPHABET.includes(c)) return false;
  return true;
}

// ---------------- padroes proibidos ----------------

// Parametros de URL assinada / credencial em query string.
const SIGNED_PARAM_RE =
  /[?&](token|sig|signature|expires|expiry|key-pair-id|policy|auth|credential|password|secret|cookie|session|x-amz-[^=&]*|x-goog-[^=&]*)=/i;
const EMAIL_RE =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const SECRET_TEXT_RE =
  /(token|sig|signature|expires|expiry|authorization|cookie|password|secret|credential|api[-_]?key|access[-_]?token)\s*[:=]|bearer\s+\S+|x-amz-|x-goog-/i;

// Verdadeiro se o texto carrega e-mail, segredo ou URL
// assinada. Usado na varredura profunda da media: campo
// fora da allowlist nao atravessa, e se ele tentar carregar
// segredo a media inteira e rejeitada.
export function hasForbiddenContent(text) {
  const s = String(text == null ? "" : text);
  return EMAIL_RE.test(s) || SECRET_TEXT_RE.test(s)
    || SIGNED_PARAM_RE.test(s);
}

function scanStrings(value, depth) {
  if (depth > 4) return true; // aninhado demais: rejeita
  if (typeof value === "string")
    return hasForbiddenContent(value);
  if (Array.isArray(value))
    return value.some((v) => scanStrings(v, depth + 1));
  if (value && typeof value === "object")
    return Object.values(value)
      .some((v) => scanStrings(v, depth + 1));
  return false;
}

// ---------------- media (descriptor) ----------------

// Id publico de catalogo: so [A-Za-z0-9._:-], sem URL,
// token, cookie, e-mail e sem cara de UID/UUID. Mesma
// regra do mediaIdOk do nucleo do cliente.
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

// posterUrl: regra dura (Android). Retorna a URL limpa,
// "" se ausente/vazia, ou null se presente mas proibida
// (assinada, com credencial, esquema errado) -- null faz
// a media inteira ser rejeitada.
export function sanitizePosterUrl(raw) {
  if (raw == null) return "";
  const s = String(raw).trim();
  if (!s) return "";
  if (s.length > 600) return null;
  if (/^(data|blob|file|javascript):/i.test(s)) return null;
  if (hasForbiddenContent(s)) return null;
  let u;
  try {
    u = new URL(s);
  } catch (e) {
    return null;
  }
  if (u.username || u.password) return null;
  if (SIGNED_PARAM_RE.test(u.search)) return null;
  if (u.protocol === "http:") {
    // http so nos hosts de imagem conhecidos, promovido
    // pra https (mesma lista do castSafeImage do Android).
    const host = u.hostname.toLowerCase();
    const ok = host.endsWith("googleusercontent.com")
      || host.endsWith("ytimg.com")
      || host.endsWith("ggpht.com");
    if (!ok) return null;
    u.protocol = "https:";
  } else if (u.protocol !== "https:") {
    return null;
  }
  u.hash = "";
  return u.href.slice(0, 600);
}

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

// Media canonica ou null (rejeitada). Allowlist fechada:
// kind, mediaId, season, episode, title, posterUrl. Qualquer
// outro campo e descartado; se qualquer string da media
// (inclusive em campo extra) carregar e-mail/segredo/URL
// assinada, rejeita tudo.
export function sanitizeMedia(input) {
  if (!input || typeof input !== "object"
      || Array.isArray(input))
    return null;
  if (scanStrings(input, 0)) return null;
  const kind = String(input.kind || "").trim().toLowerCase();
  if (!KINDS.has(kind)) return null;
  const mediaId = String(input.mediaId || "").trim();
  if (!mediaIdOk(mediaId)) return null;
  const posterUrl = sanitizePosterUrl(input.posterUrl);
  if (posterUrl === null) return null;
  let season = Math.trunc(Number(input.season) || 0);
  let episode = Math.trunc(Number(input.episode) || 0);
  if (kind === "movie" || kind === "music") {
    season = 0;
    episode = 0;
  } else {
    season = Math.max(0, Math.min(999, season));
    episode = Math.max(0, Math.min(9999, episode));
  }
  return {
    kind,
    mediaId,
    season,
    episode,
    title: cleanTitle(input.title),
    posterUrl,
  };
}

// ---------------- playback / nomes / chat ----------------

export function clampPositionMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(MAX_POSITION_MS,
    Math.round(n)));
}

// Apelido exibivel curto, sem cara de e-mail/URL. Nunca vem
// da conta: e o nome que a pessoa escolheu na tela.
export function sanitizeDisplayName(raw) {
  let s = String(raw == null ? "" : raw)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim();
  if (!s || s.includes("@") || s.includes("://")
      || /^www\./i.test(s) || hasForbiddenContent(s))
    s = "Pessoa";
  return s.slice(0, MAX_DISPLAY_NAME_LENGTH).trim()
    || "Pessoa";
}

// Mensagem curta e limpa, ou null. URL/e-mail/token nao
// atravessam; texto longo trunca. Mesma regra do nucleo.
export function sanitizeChat(text) {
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

// ---------------- caps opacos (addons) ----------------

// Capacidade de addon e sourceCap: SO hash hex de 32
// caracteres (16 bytes), opaco. Nome, URL, link de manifest
// ou qualquer outra coisa nao passa do regex -- o servidor
// nunca recebe, guarda ou devolve o endereco do addon de
// ninguem. Maiusculas sao normalizadas pra minusculas.
export function sanitizeCapHash(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  return /^[0-9a-f]{32}$/.test(s) ? s : null;
}

// Lista de caps de um participante: array de ate MAX_CAPS
// hashes validos, sem duplicata. Um item invalido (URL,
// nome, link) rejeita a lista inteira -- nada e aproveitado
// pela metade. Array vazio e valido (sem addon nenhum).
export function sanitizeCaps(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_CAPS)
    return null;
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const cap = sanitizeCapHash(item);
    if (!cap) return null;
    if (!seen.has(cap)) {
      seen.add(cap);
      out.push(cap);
    }
  }
  return out;
}

// ---------------- tokens opacos (host/peer) ----------------

// Token opaco do host e peerId: aleatorio do servidor,
// nunca derivado de conta/e-mail/UID. O token do host so
// existe em claro na resposta de criacao e na mensagem de
// join; o servidor guarda apenas o hash SHA-256 em memoria
// e nunca loga nenhum dos dois.
export function randomToken(bytes) {
  const buf = new Uint8Array(bytes || 32);
  crypto.getRandomValues(buf);
  let s = "";
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Comparacao de hash em tempo constante (hashes tem o mesmo
// tamanho; o loop nao sai cedo).
export function timingSafeEqual(a, b) {
  const x = String(a || "");
  const y = String(b || "");
  if (x.length !== y.length || !x) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++)
    diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
