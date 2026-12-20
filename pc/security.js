'use strict';
/* Barreiras puras do processo principal (testaveis sem Electron):
   URL http/https sem credencial, host privado/loopback literal,
   hosts do atualizador e comparacao de versao anti-downgrade.
   O session.fetch do Electron nao expoe o destino de redirect
   (manual cancela), entao a validacao e na URL inicial; no
   atualizador o conteudo ainda e conferido por tamanho+sha256. */

function ipv4Parts(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
    .exec(host);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.every(n => n <= 255) ? p : null;
}

/* Loopback/privado/link-local/nao-roteavel literal. Nome DNS
   que resolve pra dentro (rebinding) nao da pra barrar aqui sem
   resolver e fixar o IP; fica como limite conhecido. */
function isPrivateHost(rawHost) {
  let host = String(rawHost || '').toLowerCase().trim();
  if (host.startsWith('[') && host.endsWith(']'))
    host = host.slice(1, -1);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost'))
    return true;
  const v4 = ipv4Parts(host);
  if (v4) {
    const [a, b] = v4;
    return a === 0 || a === 10 || a === 127
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 192 && b === 0)
      || (a === 198 && (b === 18 || b === 19))
      || a >= 224;
  }
  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return isPrivateHost(mapped[1]);
    const first = parseInt(host.split(':')[0] || '0', 16);
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((first & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return false;
}

/* URL http(s) valida ou null. Sem usuario/senha embutidos
   (phishing/SSRF disfarcado) e, por padrao, sem host privado. */
function parseHttpUrl(raw, opts) {
  const o = opts || {};
  let u;
  try { u = new URL(String(raw || '')); } catch (e) { return null; }
  if (o.httpsOnly ? u.protocol !== 'https:'
      : (u.protocol !== 'http:' && u.protocol !== 'https:'))
    return null;
  if (u.username || u.password) return null;
  if (!o.allowPrivate && isPrivateHost(u.hostname)) return null;
  if (o.hosts && !o.hosts.includes(u.hostname.toLowerCase()))
    return null;
  return u;
}

const GITHUB_HOSTS = ['github.com', 'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'];

const cmpVer = (a, b) => {
  const pa = String(a || '').replace(/^v/i, '').split('.')
    .map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.')
    .map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0))
      return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
};

/* So oferece atualizacao se a versao do PC no manifesto e
   estritamente mais nova que a instalada (anti-downgrade e
   anti-reinstalar a mesma). Sem manifesto nao da pra provar. */
function isNewerPc(pcVersion, current) {
  return !!pcVersion && cmpVer(pcVersion, current) > 0;
}

module.exports = { isPrivateHost, parseHttpUrl, GITHUB_HOSTS,
  cmpVer, isNewerPc };
