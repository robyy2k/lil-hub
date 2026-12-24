'use strict';
/* Debug opt-in + patch remoto seguro (PC).
   Patch = somente configuracao allowlist verificada por
   digest do asset da Latest; nunca codigo/JS baixado. */
const crypto = require('crypto');
const MAX_QUEUE = 20;
const DEFAULTS = Object.freeze({ patchId: 'embutido', killSwitch: false,
  cineEnabled: true, musicEnabled: true, liveEnabled: true,
  connectEnabled: true, downloadsEnabled: true,
  sourceProbeTimeoutMs: 9000, musicBufferSeconds: 30,
  notice: '', minSupportedVersion: '', recommendedVersion: '',
  minApp: '', maxApp: '', issuedAt: 0, expiresAt: 0 });
function safeCode(v, fb) {
  const s = String(v || '').trim();
  return /^[A-Za-z0-9_.\-]{1,80}$/.test(s) ? s : fb;
}
function sanitizeText(v) {
  return String(v || '').replace(/[\r\n\t]+/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s"'<>]+/gi, '[endereco oculto]')
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, '[e-mail oculto]')
    .replace(/\bbearer\s+[^\s,;"']+/gi, 'Bearer [oculto]')
    .replace(/\b(token|senha|password|secret|api[_-]?key|authorization|cookie|uid)\s*[:=]\s*[^\s,;"']+/gi, '$1=[oculto]')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '[ip oculto]')
    .replace(/(?<![\w:])\/(?:[\w.\-]+\/)+[\w.\-]*/g, '[caminho oculto]')
    .replace(/\s{2,}/g, ' ').trim().slice(0, 160);
}
function fingerprint(err) {
  const name = safeCode(err && err.name, 'erro');
  const frames = String((err && err.stack) || '').split('\n')
    .map(s => s.trim()).filter(s => /app\.js|main\.js|features\.js|connect\.js|firebase\.js/.test(s))
    .slice(0, 12).map(s => {
      const m = s.match(/([A-Za-z0-9_.\-]+\.js):(\d+):(\d+)/);
      return m ? m[1] + ':' + m[2] : 'quadro';
    });
  return [name].concat(frames).join('|');
}
function eventJson(kind, code, fp, appVersion, atMs) {
  const kinds = ['crash','filme','musica','tv','rede','atualizacao'];
  const cleanFp = sanitizeText(String(fp || '').replace(/\|/g, ' '))
    .replace(/ /g, '|').slice(0, 2400);
  const ev = { schema: 1, kind: kinds.includes(kind) ? kind : 'outro',
    code: safeCode(code, 'erro'), fingerprint: cleanFp,
    hash: crypto.createHash('sha256').update(cleanFp).digest('hex'),
    appVersion: safeCode(appVersion, '?'), platform: 'pc',
    at: Math.max(0, Number(atMs) || 0), count: 1 };
  const json = JSON.stringify(ev);
  return Buffer.byteLength(json) <= 4096 ? json : '';
}
function pushQueue(queue, event) {
  const out = [];
  if (event) out.push(event);
  for (const e of Array.isArray(queue) ? queue : []) {
    if (e && !out.includes(e)) out.push(e);
    if (out.length >= MAX_QUEUE) break;
  }
  return out.slice(0, MAX_QUEUE);
}
function cmpVer(a, b) {
  const pa = String(a || '').split('.').map(Number);
  const pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
function parsePatch(m, appVersion, nowMs) {
  if (!m || m.schema !== 1) return null;
  const patchId = safeCode(m.patchId, '');
  if (!patchId || !Number.isFinite(m.issuedAt)
      || !Number.isFinite(m.expiresAt) || m.expiresAt <= m.issuedAt
      || m.expiresAt - m.issuedAt > 30 * 86400000
      || nowMs > m.expiresAt || m.issuedAt > nowMs + 86400000)
    return null;
  const ver = v => !v || /^[0-9]+(\.[0-9]+){0,3}$/.test(v);
  for (const k of ['minApp','maxApp','minSupportedVersion','recommendedVersion'])
    if (!ver(String(m[k] || ''))) return null;
  if (m.minApp && cmpVer(appVersion, m.minApp) < 0) return null;
  if (m.maxApp && cmpVer(appVersion, m.maxApp) > 0) return null;
  if (m.killSwitch === true) return { ...DEFAULTS };
  const f = m.flags && typeof m.flags === 'object' ? m.flags : {};
  const bool = (k, d) => typeof f[k] === 'boolean' ? f[k] : d;
  const bounded = (k, d, lo, hi) => Number.isFinite(f[k])
    && f[k] >= lo && f[k] <= hi ? Math.round(f[k]) : d;
  return { ...DEFAULTS, patchId, issuedAt: m.issuedAt,
    expiresAt: m.expiresAt, minApp: String(m.minApp || ''),
    maxApp: String(m.maxApp || ''),
    cineEnabled: bool('cineEnabled', true),
    musicEnabled: bool('musicEnabled', true),
    liveEnabled: bool('liveEnabled', true),
    connectEnabled: bool('connectEnabled', true),
    downloadsEnabled: bool('downloadsEnabled', true),
    sourceProbeTimeoutMs: bounded('sourceProbeTimeoutMs', 9000, 1000, 15000),
    musicBufferSeconds: bounded('musicBufferSeconds', 30, 5, 120),
    notice: sanitizeText(m.notice).slice(0, 120),
    minSupportedVersion: String(m.minSupportedVersion || ''),
    recommendedVersion: String(m.recommendedVersion || '') };
}
function choosePatch(candidate, lastGood, appVersion, nowMs) {
  const valid = c => c && !c.killSwitch
    && (c.patchId === 'embutido' || nowMs <= c.expiresAt)
    && (!c.minApp || cmpVer(appVersion, c.minApp) >= 0)
    && (!c.maxApp || cmpVer(appVersion, c.maxApp) <= 0);
  return valid(candidate) ? candidate
    : valid(lastGood) ? lastGood : { ...DEFAULTS };
}
module.exports = { DEFAULTS, MAX_QUEUE, safeCode, sanitizeText,
  fingerprint, eventJson, pushQueue, cmpVer, parsePatch, choosePatch };
