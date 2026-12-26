'use strict';
/* Lil Hub PC v2.0.19 - Windows/Linux, no nivel do Android.
   Mesma conta/perfis/curtidas/playlists/continuar/fila do
   celular e do projetor (sync.js + merge.js), titulo/sinopse
   PT-BR, fontes dubladas, musica com radio do YouTube Music,
   letra karaoke, crossfade/EQ, sleep timer, videoclipe,
   download offline e TV ao vivo. */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
/* Tipo de titulo vindo de fora (sync/backup/catalogo) so pode
   ser movie ou series: qualquer outra coisa vira movie, nunca
   entra cru em HTML/atributo. */
const normType = t => t === 'series' ? 'series' : 'movie';
const numOr0 = v => Number.isFinite(Number(v)) ? Number(v) : 0;
/* Fundo via CSS so com https parseado e atribuido pelo DOM
   (sem url(...) montado em string de HTML). */
function setCssBg(el, url, gradient) {
  if (!el) return;
  let u = null;
  try { u = new URL(String(url || '')); } catch (e) {}
  if (!u || u.protocol !== 'https:') return;
  el.style.backgroundImage = (gradient ? gradient + ',' : '')
    + 'url(' + JSON.stringify(u.href) + ')';
}
const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
const P = window.Prefs;
let toastTimer = 0;
window.toast = function (msg) {
  const t = $('#toast'); t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3400);
};
const toast = window.toast;
const F = window.LilFeatures;
const SR = window.LilStreamRace;
const CA = window.LilCoverAnim;
const PZ = window.LilPersonalization;
const TVP = window.LilTvPlayer;
const PN = window.LilPatchNotes;

/* ---------- Bloco 1: diagnostico, infantil, legenda ----------
   Logica pura em features.js; aqui so a ligacao com a tela.
   Nada de e-mail, UID, token ou URL em registro/resumo. */
function recordPlayError(kind, msg) {
  try {
    const clean = F.sanitizeText(msg, 200);
    if (!clean) return;
    const list = P.getJson('pc_diag_errors', []);
    const arr = Array.isArray(list) ? list : [];
    const now = Date.now();
    const last = arr[0];
    if (last && last.kind === kind && last.msg === clean
        && now - (Number(last.at) || 0) < 60000) {
      last.at = now;
      last.count = (Number(last.count) || 1) + 1;
    } else {
      arr.unshift({ at: now, kind: String(kind || 'video')
        .slice(0, 24), msg: clean, count: 1 });
    }
    P.set('pc_diag_errors', arr.slice(0, 10));
  } catch (e) {}
}
function diagErrors() {
  const list = P.getJson('pc_diag_errors', []);
  return (Array.isArray(list) ? list : []).slice(0, 10).map(x => ({
    at: Number(x && x.at) || 0,
    kind: F.sanitizeText(x && x.kind, 24),
    msg: F.sanitizeText(x && x.msg, 200),
    count: Number(x && x.count) || 1 }));
}
/* Perfil infantil: flag no perfil (sincroniza), PIN so
   neste PC (pc_kids_pin_<perfil>, fora do sync/backup),
   guardado como sal + hash, nunca texto puro. */
function activeProfileSafe() {
  try { return window.Profiles.active(); }
  catch (e) { return null; }
}
function kidsActive() {
  const p = activeProfileSafe();
  return !!(p && p.kids);
}
function kidsFilterItems(items) {
  return F.kidsFilter(items, activeProfileSafe());
}
function kidsAllowedItem(it) {
  const p = activeProfileSafe();
  return !p || !p.kids || F.kidsAllowed(it, F.kidsMaxAge(p));
}
function kidsBlock() {
  toast('Este título não entra no perfil infantil.');
  return false;
}
/* Selo Infantil + tema derivam so do perfil ativo e entram
   na MESMA troca, sincrono: adulto nunca fica com selo e
   infantil nunca fica sem. Sem blur: so variaveis CSS. */
let lastChromeSig = '';
function applyProfileChrome() {
  const chrome = F.profileChrome(activeProfileSafe());
  document.documentElement.dataset.kids
    = chrome.kids ? '1' : '0';
  const badge = $('#kids-badge');
  if (badge) {
    badge.textContent = chrome.kids
      ? chrome.badge + ' · até ' + chrome.maxAge + ' anos'
      : '';
    badge.classList.toggle('hidden', !chrome.kids);
  }
  applyThemePc();
  const sig = chrome.kids ? 'kids' + chrome.maxAge : 'adult';
  const changed = sig !== lastChromeSig;
  lastChromeSig = sig;
  return changed;
}

/* Bloco 4: tema por perfil neste PC (pc_theme_<perfil>,
   namespace da conta/convidado, fora do sync). Sem escolha
   do perfil, a skin/cor sincronizada antiga e o ponto de
   partida. Infantil tem precedencia total (cor, densidade
   e texto) sem apagar a escolha guardada. So variaveis e
   atributos CSS: sem blur/backdrop, foco nao se mexe. */
const THEME_ACCENT_COLORS = ['#1db954', '#2f7cf6',
  '#8b5cf6', '#ec4899', '#f97316', '#14b8a6'];
const themeKey = () => 'pc_theme_'
  + (activeProfileSafe() ? activeProfileSafe().id
    : 'perfil1');
function themeNow() {
  return F.resolveTheme(P.getJson(themeKey(), null), {
    skin: P.get('set_skin', 0),
    accent: P.get('set_accent', 0),
  }, activeProfileSafe());
}
function applyThemePc() {
  const theme = themeNow();
  const root = document.documentElement;
  root.dataset.skin = theme.kids
    ? String(theme.skin) : theme.effectiveSkin;
  root.dataset.theme = theme.effectiveSkin;
  root.dataset.density = theme.effectiveDensity;
  root.dataset.textsize = theme.effectiveText;
  if (theme.kids) {
    /* Sem cor inline: o CSS html[data-kids="1"] manda. */
    root.style.removeProperty('--green');
  } else {
    root.style.setProperty('--green',
      THEME_ACCENT_COLORS[theme.effectiveAccent]
        || THEME_ACCENT_COLORS[0]);
  }
  return theme;
}
function saveThemePc(patch) {
  const next = F.cleanTheme(Object.assign({},
    themeNow(), patch || {}), null);
  P.set(themeKey(), next);
  return applyThemePc();
}
/* Antes de entrar no infantil (troca de perfil ou ligar a
   restricao no ativo): destaque/detalhe/player de adulto e
   musica (sem classificacao) saem da tela na hora, ainda
   com o perfil anterior ativo pra salvar progresso nele,
   nunca no infantil. A tela nova redesenha em seguida. */
function clearStaleProfileUi(targetKids, targetProfile) {
  statsLast = { key: '', at: 0, pending: 0 };
  const cap = F.kidsMaxAge(targetProfile
    || activeProfileSafe());
  clearInterval(heroTimer);
  heroTimer = 0;
  heroItems = [];
  heroIdx = 0;
  heroDrawnSig = '';
  const hero = $('#hero');
  if (hero) hero.innerHTML = '';
  if (targetKids) {
    if (detailItem && !F.kidsAllowed(detailItem, cap))
      closeDetail();
    if (playCtx && playCtx.it
        && !F.kidsAllowed(playCtx.it, cap)) closePlayer();
    try {
      if (currentSong()) {
        musicWantPlay = false;
        audios().forEach(a => a.pause());
        closeNowPlaying();
        updateMusicUi();
      }
    } catch (e) {}
  } else if (detailItem && !kidsAllowedItem(detailItem)) {
    closeDetail();
  }
  const el = $('#view');
  if (el) el.innerHTML = '<div class="loading">Carregando…</div>';
}
function pinRecord(profileId) {
  const rec = P.getJson('pc_kids_pin_' + profileId, null);
  return rec && rec.salt && rec.hash ? rec : null;
}
async function pinDigest(salt, pin) {
  const text = salt + ':' + pin;
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    const buf = await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode(text));
    return { algo: 'sha256', hash: [...new Uint8Array(buf)]
      .map(b => b.toString(16).padStart(2, '0')).join('') };
  }
  /* Sem WebCrypto (contexto nao seguro): hash iterado com
     sal, ainda nunca texto puro. O PIN e curto; a trava de
     tentativas e a defesa principal nos dois casos. */
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let round = 0; round < 20000; round++) {
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i) + round;
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
  }
  const hex = n => (n >>> 0).toString(16).padStart(8, '0');
  return { algo: 'iterado', hash: hex(h1) + hex(h2)
    + hex(h1 ^ h2) + hex(Math.imul(h1, h2)) };
}
async function setKidsPin(profileId, pin) {
  if (!F.validPin(pin)) return false;
  const bytes = new Uint8Array(16);
  if (window.crypto && crypto.getRandomValues)
    crypto.getRandomValues(bytes);
  else bytes.forEach((_b, i) => {
    bytes[i] = Math.floor(Math.random() * 256);
  });
  const salt = [...bytes]
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const d = await pinDigest(salt, pin);
  P.set('pc_kids_pin_' + profileId,
    { salt, hash: d.hash, algo: d.algo, fails: 0,
      lockedUntil: 0 });
  return true;
}
async function verifyKidsPin(profileId, pin) {
  const rec = pinRecord(profileId);
  if (!rec) return { ok: true, noPin: true };
  const now = Date.now();
  if ((Number(rec.lockedUntil) || 0) > now)
    return { ok: false, locked: true,
      remainingMs: Number(rec.lockedUntil) - now };
  const d = await pinDigest(rec.salt, String(pin || ''));
  let diff = d.hash.length ^ String(rec.hash).length;
  for (let i = 0; i < Math.max(d.hash.length,
      String(rec.hash).length); i++)
    diff |= (d.hash.charCodeAt(i) || 0)
      ^ (String(rec.hash).charCodeAt(i) || 0);
  const state = F.pinAttempt(rec, diff === 0, now);
  P.set('pc_kids_pin_' + profileId, Object.assign({}, rec,
    { fails: state.fails, lockedUntil: state.lockedUntil }));
  return { ok: diff === 0, locked: state.locked,
    remainingMs: state.remainingMs, fails: state.fails };
}
const pinWaitLabel = ms => 'Tente de novo em '
  + Math.max(1, Math.ceil(ms / 60000)) + ' min.';
/* Pede o PIN do perfil infantil e so chama cb se acertar.
   Sem PIN local nao trava (nao existe senha pra pedir);
   entrar num perfil infantil sem PIN pede pra criar um. */
function askKidsPin(profile, title, cb) {
  if (!profile || !pinRecord(profile.id)) { cb(); return; }
  openModal('<h1 style="text-align:left;font-size:22px">'
    + esc(title || 'PIN do perfil infantil') + '</h1>'
    + '<p class="sub" style="text-align:left">Digite o PIN '
    + 'de 4 a 6 números definido neste PC.</p>'
    + '<input type="password" id="kids-pin" inputmode="numeric" '
    + 'autocomplete="off" maxlength="6" placeholder="PIN">'
    + '<p class="muted" id="kids-pin-err"></p>'
    + '<button class="btn green" id="kids-pin-ok">Confirmar</button>'
    + '<button class="link" id="kids-pin-cancel">Voltar</button>');
  const input = $('#kids-pin'), err = $('#kids-pin-err');
  input.focus();
  const done = async () => {
    const r = await verifyKidsPin(profile.id, input.value);
    if (r.ok) { closeModal(); cb(); return; }
    input.value = ''; input.focus();
    err.textContent = r.locked
      ? 'Muitas tentativas. ' + pinWaitLabel(r.remainingMs)
      : 'PIN errado. Tentativa '
        + Math.min(F.PIN_MAX_FAILS, (r.fails || 0) + 1)
        + ' de ' + F.PIN_MAX_FAILS + '.';
  };
  $('#kids-pin-ok').onclick = done;
  $('#kids-pin-cancel').onclick = closeModal;
  input.onkeydown = e => { if (e.key === 'Enter') done(); };
}
function setKidsPinModal(profile, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Criar PIN do perfil infantil</h1>'
    + '<p class="sub" style="text-align:left">O PIN fica só '
    + 'neste PC (guardado como hash) e é pedido pra sair do '
    + 'perfil infantil ou mudar a restricao.</p>'
    + '<input type="password" id="kids-pin-new" '
    + 'inputmode="numeric" autocomplete="off" maxlength="6" '
    + 'placeholder="PIN de 4 a 6 números">'
    + '<input type="password" id="kids-pin-new2" '
    + 'inputmode="numeric" autocomplete="off" maxlength="6" '
    + 'placeholder="Repita o PIN">'
    + '<p class="muted" id="kids-pin-err"></p>'
    + '<button class="btn green" id="kids-pin-ok">Salvar PIN</button>'
    + '<button class="link" id="kids-pin-cancel">Voltar</button>');
  const a = $('#kids-pin-new'), b = $('#kids-pin-new2');
  const err = $('#kids-pin-err');
  a.focus();
  $('#kids-pin-ok').onclick = async () => {
    if (!F.validPin(a.value)) {
      err.textContent = 'Use de 4 a 6 números.'; a.focus(); return;
    }
    if (a.value !== b.value) {
      err.textContent = 'Os dois PINs não são iguais.';
      b.focus(); return;
    }
    await setKidsPin(profile.id, a.value);
    closeModal();
    toast('PIN do perfil infantil salvo neste PC.');
    cb();
  };
  $('#kids-pin-cancel').onclick = closeModal;
}
/* Sair do infantil / abrir Ajustes ou conta com infantil
   ativo pede PIN (se houver PIN local). Desbloqueio vale
   so pra este perfil nesta sessao do app. */
let kidsUnlockedFor = '';
function requireKidsExitPin(cb, title) {
  const p = activeProfileSafe();
  if (!p || !p.kids) { cb(); return; }
  askKidsPin(p, title || 'Sair do perfil infantil', cb);
}
/* Legenda: estilo por perfil, so neste PC (pc_subs_<perfil>),
   aplicado via variaveis CSS do ::cue e linha das cues.
   Sem blur e sem custo por frame: muda so quando a pessoa
   mexe ou a faixa troca. */
function subPrefs() {
  const p = activeProfileSafe();
  return F.subStyle(P.getJson(
    'pc_subs_' + (p ? p.id : 'perfil1'), null));
}
function saveSubPrefs(style) {
  const p = activeProfileSafe();
  P.set('pc_subs_' + (p ? p.id : 'perfil1'), F.subStyle(style));
}
function applySubStyle() {
  const player = $('#player');
  if (!player) return;
  const s = subPrefs();
  player.style.setProperty('--sub-size',
    (s.size / 100 * 4.2).toFixed(2) + 'vh');
  player.style.setProperty('--sub-color', s.color);
  player.style.setProperty('--sub-bg',
    'rgba(0,0,0,' + (s.bg / 100).toFixed(2) + ')');
  applySubCueLine();
  if (typeof extSubTick === 'function') extSubTick();
}
function applySubCueLine() {
  const v = $('#video');
  if (!v || !v.textTracks) return;
  const line = subPrefs().line;
  for (const track of v.textTracks) {
    if (track.mode !== 'showing' || !track.cues) continue;
    for (const cue of track.cues) {
      if (cue.snapToLines !== false) cue.snapToLines = false;
      if (cue.line !== line) cue.line = line;
    }
  }
}

/* Legenda externa (25/12): o PC nao buscava nenhuma, entao
   desenho legendado sem faixa embutida ficava sem legenda.
   Busca no addon publico OpenSubtitles (PT-BR > PT > EN,
   ate 5 candidatas por idioma), parse SRT/VTT/ASS do
   features.js, overlay com o estilo do perfil e sincronia
   ajustavel. Externa e embutida nunca juntas. */
let extSub = { cues: [], mode: 'off', gen: 0,
  candidates: [], timer: 0 };
function extSubEl() {
  let el = $('#ext-sub');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ext-sub';
    el.className = 'hidden';
    $('#player').appendChild(el);
  }
  return el;
}
function extSubClear() {
  extSub.gen++;
  extSub.cues = [];
  extSub.mode = 'off';
  clearInterval(extSub.timer);
  extSub.timer = 0;
  const el = $('#ext-sub');
  if (el) { el.textContent = ''; el.classList.add('hidden'); }
}
function extSubTick() {
  const v = $('#video');
  const el = extSubEl();
  if (!v || !extSub.cues.length || extSub.mode === 'off'
      || extSub.mode === 'embedded') {
    el.classList.add('hidden');
    return;
  }
  const pos = v.currentTime * 1000 + (subPrefs().offset || 0);
  const line = F.subtitleCueAt(extSub.cues, pos);
  if (line) {
    if (el.dataset.line !== line) {
      el.dataset.line = line;
      el.innerHTML = '<span>' + esc(line) + '</span>';
    }
    el.style.bottom = Math.max(4,
      Math.round((100 - subPrefs().line) * 0.9)) + '%';
    el.classList.remove('hidden');
  } else {
    el.dataset.line = '';
    el.classList.add('hidden');
  }
}
function disableEmbeddedSubs() {
  const v = $('#video');
  if (v && v.textTracks)
    for (const t of v.textTracks) t.mode = 'disabled';
  if (hls && hls.subtitleTracks && hls.subtitleTracks.length)
    hls.subtitleTrack = -1;
}
function enableEmbeddedPt() {
  const tracks = subTracks();
  const at = tracks.findIndex(({ track }) => {
    const lang = String(track.language || '').toLowerCase();
    return lang.startsWith('pt') || lang === 'por'
      || lang === 'pob';
  });
  if (at < 0) return false;
  extSubClear();
  extSub.mode = 'embedded';
  selectSubTrack(at);
  return true;
}
async function loadExtSub(lang, attempt) {
  const gen = extSub.gen;
  const cands = extSub.candidates.filter(u =>
    lang === 'pt' ? (u.lang === 'pob' || u.lang === 'por')
      : u.lang === 'eng');
  attempt = attempt || 0;
  if (attempt >= cands.length) {
    if (lang === 'pt') {
      if (enableEmbeddedPt()) {
        toast('Usando legenda embutida em português');
        return;
      }
      if (extSub.candidates.some(u => u.lang === 'eng')) {
        toast('Sem legenda PT nesta fonte, usando EN');
        extSub.mode = 'en';
        return loadExtSub('en', 0);
      }
    }
    extSub.cues = [];
    extSubTick();
    return;
  }
  const cand = cands[attempt];
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(cand.url, { signal: ctl.signal });
    clearTimeout(to);
    if (!r.ok) throw new Error('http');
    const buf = await r.arrayBuffer();
    if (gen !== extSub.gen) return;
    if (!buf.byteLength || buf.byteLength > F.SUB_MAX_BYTES)
      throw new Error('size');
    const cues = F.parseSubtitles(
      F.decodeSubtitleBytes(new Uint8Array(buf), cand.enc));
    if (!cues.length) throw new Error('empty');
    extSub.cues = cues;
    extSub.mode = lang;
    disableEmbeddedSubs();
    clearInterval(extSub.timer);
    extSub.timer = setInterval(extSubTick, 250);
    extSubTick();
  } catch (e) {
    if (gen === extSub.gen) return loadExtSub(lang, attempt + 1);
  }
}
async function fetchExternalSubs(it, season, episode, mode) {
  extSubClear();
  extSub.candidates = [];
  if (!it || it.type === 'tv') return;
  const id = String(it.imdbId || it.id || '');
  if (!/^tt\d+$/.test(id)) return;
  const gen = extSub.gen;
  const fullId = it.type === 'series'
    ? id + ':' + season + ':' + episode : id;
  const data = await getJson(
    'https://opensubtitles-v3.strem.io/subtitles/'
    + (it.type === 'series' ? 'series' : 'movie') + '/'
    + fullId + '.json', 15000).catch(() => null);
  if (gen !== extSub.gen || !data
      || !Array.isArray(data.subtitles)) {
    if (mode === 'subbed') enableEmbeddedPt();
    return;
  }
  for (const lang of ['pob', 'por', 'eng']) {
    let added = 0;
    for (const sub of data.subtitles) {
      if (added >= 5) break;
      if (!sub || F.subtitleLangGroup(sub.lang) !== lang)
        continue;
      if (!/^https?:\/\//.test(String(sub.url || '')))
        continue;
      extSub.candidates.push({ lang, url: sub.url,
        enc: sub.SubEncoding || 'UTF-8' });
      added++;
    }
  }
  if (mode === 'subbed') {
    extSub.mode = 'pt';
    disableEmbeddedSubs();
    loadExtSub('pt', 0);
  }
}

/* ---------- Bloco 2: internet fraca + home por perfil ---
   Chaves pc_* ficam neste aparelho, dentro do namespace da
   conta/convidado (sync.js) e fora do sync (merge.js
   deviceKey): isolamento (conta, perfil) sem formato novo
   na nuvem. Parametros puros em features.js. */
function activeProfileId() {
  const p = activeProfileSafe();
  return p ? p.id : 'perfil1';
}
function weakNetOn() {
  return !!P.get('pc_weak_net_' + activeProfileId(), false);
}
function weakNet() { return F.weakNetProfile(weakNetOn()); }
function setWeakNet(on) {
  P.set('pc_weak_net_' + activeProfileId(), !!on);
  applyWeakNetUi();
  if (typeof applyCoverAnim === 'function') applyCoverAnim();
}
function applyWeakNetUi() {
  const on = weakNetOn();
  [['#weak-net-badge'], ['#player-weak']].forEach(([sel]) => {
    const el = $(sel);
    if (el) el.classList.toggle('hidden', !on);
  });
}
/* ---------- estilo da capa (animacoes dos players) -----
   Escolha por perfil neste PC (pc_cover_style_<perfil>, fora
   do sync, igual internet fraca): outro perfil nao herda e
   Ajustes infantil continua atras do PIN. Logica pura em
   cover-anim.js; aqui so classes/variaveis CSS na capa das
   3 superficies (tela cheia, painel, barra). Animacao nunca
   reconstrói lista nem mexe no foco: so transform/opacity. */
function coverStyle() {
  return CA.styleOf(P.get(
    'pc_cover_style_' + activeProfileId(), 'suave'));
}
function setCoverStyle(v) {
  P.set('pc_cover_style_' + activeProfileId(),
    CA.styleOf(v));
  applyCoverAnim();
}
function surfacePlayerPreset(surface) {
  if (surface === 'pc') {
    const raw = P.get(TVP.surfaceKey('pc',
      activeProfileId()), null);
    const value = PZ.presetOf(raw || 'mesa-som');
    return PZ.PC_PRESETS.includes(value)
      ? value : 'mesa-som';
  }
  const key = TVP.surfaceKey(surface, activeProfileId());
  let raw = P.get(key, null);
  if (raw == null && surface === 'pc')
    raw = P.get('pc_player_preset_' + activeProfileId(),
      'classico');
  const value = surface === 'tv' ? TVP.presetOf(raw)
    : PZ.presetOf(raw || 'classico');
  return surface === 'phone'
    && (value === 'mesa-som'
      || value === 'editorial-largo'
      || value === 'centro-sereno'
      || value === 'galeria-projetor')
    ? 'classico' : value;
}
function setSurfacePlayerPreset(surface, v) {
  let value = surface === 'tv' ? TVP.presetOf(v)
    : PZ.presetOf(v);
  if (surface === 'pc'
      && !PZ.PC_PRESETS.includes(value))
    value = 'mesa-som';
  if (surface === 'phone'
      && (value === 'mesa-som'
        || value === 'editorial-largo'
      || value === 'centro-sereno'
      || value === 'galeria-projetor'))
    value = 'classico';
  P.set(TVP.surfaceKey(surface, activeProfileId()), value);
  if (surface === 'pc') {
    document.documentElement.dataset.playerPreset = value;
    npDrawnSig = '';
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
  }
}
function playerPreset() {
  return surfacePlayerPreset('pc');
}
function setPlayerPreset(v) {
  setSurfacePlayerPreset('pc', v);
  return;
  P.set('pc_player_preset_' + activeProfileId(),
    PZ.presetOf(v));
  document.documentElement.dataset.playerPreset =
    playerPreset();
  npDrawnSig = '';
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function coverIntensity() {
  return PZ.intensityOf(P.get(
    'pc_cover_intensity_' + activeProfileId(), 1));
}
function setCoverIntensity(v) {
  P.set('pc_cover_intensity_' + activeProfileId(),
    PZ.intensityOf(v));
  applyCoverAnim();
}
/* Limite real de scroll: #view so ganha respiro da barra
   fixa quando ela esta visivel (altura real, uma vez);
   sem barra, para no fim do ultimo item + respiro base. */
function syncScrollPad() {
  const view = $('#view'), bar = $('#musicbar');
  if (!view) return;
  const barVisible = bar
    && !bar.classList.contains('hidden');
  const pad = PZ.scrollBottomPad({ base: 28,
    overlayBarH: barVisible ? bar.offsetHeight : 0,
    barOverlays: true, barVisible,
    fullscreen: !$('#nowplaying')
      .classList.contains('hidden') });
  view.style.paddingBottom = pad + 'px';
}
function coverAnimCtx() {
  const conn = navigator.connection || {};
  const mem = Number(navigator.deviceMemory) || 0;
  return {
    background: !!document.hidden,
    memoryHigh: mem > 0 && mem <= 1,
    memoryModerate: mem > 0 && mem <= 2,
    powerSave: !!conn.saveData,
    weakNet: weakNetOn()
      || /^(slow-)?2g$/.test(conn.effectiveType || ''),
    reducedMotion: !!(window.matchMedia
      && window.matchMedia(
        '(prefers-reduced-motion: reduce)').matches)
  };
}
function coverAnimNow(playing) {
  // So efeito de movimento na capa contida em alta
  // qualidade (24/12/2026): sem canvas/selo.
  return CA.params(coverStyle(),
    CA.levelOf(coverStyle(), coverAnimCtx()), playing,
    PZ.intensityFactor(coverIntensity()));
}
let coverAnimSig = '';
function applyCoverAnim() {
  const playing = typeof cnEffectivePlaying === 'function'
    ? cnEffectivePlaying() : false;
  const p = coverAnimNow(playing);
  const sig = [p.style, p.level, playing,
    coverIntensity(), playerPreset()].join('|');
  const els = [$('#np-cover'),
    document.querySelector('.side-cover'), $('#mb-cover')]
    .filter(Boolean);
  els.forEach(el => {
    el.classList.toggle('cover-anim', p.level !== 'off');
    CA.STYLES.forEach(st => el.classList.toggle(
      'cover-' + st, p.style === st && p.motion));
    el.style.setProperty('--cover-scale', String(p.scale));
    el.style.setProperty('--cover-spring-ms',
      p.springMs + 'ms');
    el.dataset.coverStyle = p.style;
    el.dataset.coverLevel = p.level;
  });
  coverAnimSig = sig;
  const npEl = $('#nowplaying');
  if (npEl) npEl.classList.toggle('np-playing',
    !!playing && p.level === 'full');
  return p;
}
document.addEventListener('visibilitychange', () => {
  /* Segundo plano pausa o movimento continuo; ao voltar,
     reaplica o estado real (tocando/pausado). */
  applyCoverAnim();
});
/* Executa tarefas (funcoes que devolvem promessa) com teto
   de paralelismo; sem teto no modo normal. Resultado na
   ordem de entrada, erro de uma nao derruba as outras. */
async function runLimited(tasks, limit) {
  const list = Array.isArray(tasks) ? tasks : [];
  const out = new Array(list.length);
  let at = 0;
  const workers = Math.max(1,
    Math.min(list.length || 1,
      Number.isFinite(limit) ? limit : list.length || 1));
  await Promise.all(Array.from({ length: workers },
    async () => {
      while (at < list.length) {
        const i = at++;
        try { out[i] = await list[i](); }
        catch (e) { out[i] = null; }
      }
    }));
  return out;
}
function homeLayoutStored() {
  return P.getJson('pc_home_layout_' + activeProfileId(),
    null);
}
function saveHomeLayout(layout) {
  P.set('pc_home_layout_' + activeProfileId(), layout);
}
const HOME_SHORTCUTS = [
  ['music', 'Música', 'note'],
  ['tv', 'TV ao vivo', 'tv'],
  ['library', 'Biblioteca', 'library'],
  ['downloads', 'Downloads', 'download'],
  ['history', 'Histórico', 'clock'],
  ['search', 'Busca universal', 'search'],
  ['settings', 'Ajustes', 'gear'],
  ['cat:4k', 'Filmes 4K', 'film'],
  ['cat:dorama', 'Dorama', 'film'],
  ['cat:anime', 'Anime', 'film'],
  ['cat:terror', 'Terror', 'film'],
  ['cat:comedia', 'Comédia', 'film'],
  ['cat:acao', 'Ação', 'film'],
  ['cat:romance', 'Romance', 'film'],
  ['cat:animacao', 'Animação', 'film'],
  ['cat:drama', 'Drama', 'film'],
];
function homeShortcutRun(id) {
  if (id === 'search') { renderUniversalSearch(''); return; }
  if (id === 'history') { setView('history'); return; }
  if (id.startsWith('cat:')) {
    const label = id.slice(4);
    const el = $('#view');
    view = 'cine';
    document.querySelectorAll('.nav').forEach(b =>
      b.classList.toggle('on', b.dataset.view === 'cine'));
    if (label === '4k') render4k(el);
    else if (CAT_LABEL_KEY[label])
      renderCategory(el, CAT_LABEL_KEY[label]);
    return;
  }
  setView(id);
}
function homeShortcutsHtml(pinned) {
  const allowed = kidsActive()
    ? F.HOME_SHORTCUTS_KIDS : F.HOME_SHORTCUT_IDS;
  const items = (pinned || []).filter(id =>
    allowed.includes(id));
  if (!items.length) return '';
  return '<div class="home-shortcuts">'
    + items.map(id => {
      const def = HOME_SHORTCUTS.find(x => x[0] === id);
      if (!def) return '';
      return '<button class="home-shortcut" data-shortcut="'
        + esc(id) + '">' + icon(def[2]) + '<span>'
        + esc(def[1]) + '</span></button>';
    }).join('') + '</div>';
}
function bindHomeShortcuts(root) {
  root.querySelectorAll('[data-shortcut]').forEach(b => {
    b.onclick = () => homeShortcutRun(b.dataset.shortcut);
  });
}

/* ---------- Bloco 3: estatisticas, compartilhar, colecoes --
   Tudo local neste PC, dentro do namespace da identidade
   (conta/convidado no sync.js) e por perfil (pc_*_<perfil>,
   fora do sync/backup): outro perfil/convidado nao ve.
   Infantil so registra/mostra o permitido; musica fica
   fora no infantil. Logica pura em features.js. */
const statsKey = () => 'pc_stats_' + activeProfileId();
let statsLast = { key: '', at: 0, pending: 0 };
function recordStats(kind, seconds, categories, play) {
  if (kidsActive() && kind === 'music') return;
  P.set(statsKey(), F.statsRecord(
    P.getJson(statsKey(), null),
    { kind, seconds, categories, play,
      kids: kidsActive(), at: Date.now() }));
}
/* Acumula tempo real tocando (delta entre ticks, teto por
   tick pra pausa/seek nao inflar) e grava a cada ~5s. */
function statsTick(kind, key, categories) {
  const now = Date.now();
  if (statsLast.key !== key) {
    statsLast = { key, at: now, pending: 0 };
    recordStats(kind, 0, categories, true);
    return;
  }
  const delta = (now - statsLast.at) / 1000;
  statsLast.at = now;
  if (delta > 0 && delta <= 3) statsLast.pending += delta;
  if (statsLast.pending >= 5) {
    const sec = Math.floor(statsLast.pending);
    statsLast.pending -= sec;
    recordStats(kind, sec, categories, false);
  }
}
function statsSummaryNow() {
  return F.statsSummary(P.getJson(statsKey(), null),
    activeProfileSafe());
}
const fmtDurSec = sec => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  return h + 'h' + (m % 60
    ? ' ' + String(m % 60).padStart(2, '0') + 'min' : '');
};
/* Compartilhar: so texto sanitizado (features.shareText),
   nunca URL de fonte/addon/token. Clipboard com reserva
   pra contexto sem navigator.clipboard. */
async function copyShareText(text) {
  const clean = String(text || '');
  if (!clean) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(clean);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = clean;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}
async function sharePayload(payload) {
  const ok = await copyShareText(F.shareText(payload));
  toast(ok ? 'Copiado pra compartilhar.'
    : 'Não deu pra copiar agora.');
  return ok;
}
const collectionsKey = () =>
  'pc_collections_' + activeProfileId();
function collectionsStored() {
  const raw = P.getJson(collectionsKey(), []);
  return Array.isArray(raw) ? raw : [];
}
function collectionsNow() {
  return F.cleanCollections(collectionsStored(),
    activeProfileSafe());
}
function saveCollections(list) {
  P.set(collectionsKey(), list);
}
function addToCollectionDialog(itemRaw) {
  const item = F.cleanCollectionItem(itemRaw,
    activeProfileSafe());
  if (!item) { kidsBlock(); return; }
  const list = collectionsNow();
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Adicionar a coleção</h1>'
    + '<p class="sub" style="text-align:left">'
    + esc(item.title) + ' · coleções deste perfil neste PC.</p>'
    + '<div class="choice-list">'
    + list.map(c => '<button class="choice" data-col="'
      + esc(c.id) + '">' + icon('layers') + '<span>'
      + esc(c.name) + '<small>' + c.items.length
      + ' item(ns)</small></span></button>').join('')
    + '<button class="choice" data-col="__new">'
    + icon('plus') + '<span>Nova coleção</span></button></div>');
  document.querySelectorAll('#modal [data-col]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.col;
      closeModal();
      const add = targetId => {
        const out = F.collectionAddItem(
          collectionsStored(), targetId, item,
          { profile: activeProfileSafe() });
        if (out.ok) {
          saveCollections(out.list);
          toast('Adicionado à coleção.');
        } else if (out.error === 'duplicate') {
          toast('Já está nessa coleção.');
        } else kidsBlock();
      };
      if (id !== '__new') { add(id); return; }
      promptModal('Nova coleção', 'Nome da coleção', name => {
        const made = F.collectionCreate(
          collectionsStored(), name,
          { profile: activeProfileSafe(),
            id: 'col-' + Date.now() });
        if (!made.ok) {
          toast(made.error === 'duplicate'
            ? 'Já existe uma coleção com esse nome.'
            : 'Dá um nome pra coleção.');
          return;
        }
        saveCollections(made.list);
        add(made.collection.id);
      });
    };
  });
}

/* Logo quebrada some sem handler inline (CSP bloqueia). */
document.addEventListener('error', e => {
  const t = e.target;
  if (t && t.tagName === 'IMG'
      && t.classList.contains('js-remove-on-error')) t.remove();
}, true);
/* Busca com prazo cobrindo cabecalho E corpo: antes o
   relogio parava quando o fetch resolvia e um corpo
   pingando segurava getJson/getText alem do prazo (addon
   lento na instalacao, lista de TV, boot da Pluto).
   Redirect https -> http pra fora da rede local e
   recusado (downgrade nao carrega fonte/metadado).
   Header extra so Api-User-Agent (politica do Wikimedia
   Commons); nenhum outro header sai daqui. */
async function fetchTimed(url, ms, signal, read, headers) {
  const c = new AbortController();
  /* Internet fraca: espera proporcionalmente mais antes
     de desistir da requisicao. */
  const wait = Math.round((ms || 15000)
    * weakNet().fetchTimeoutScale);
  const to = setTimeout(() => c.abort(), wait);
  const onAbort = () => c.abort();
  if (signal) {
    if (signal.aborted) c.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const opts = { signal: c.signal, redirect: 'follow' };
    const ua = headers && headers['Api-User-Agent'];
    if (ua) opts.headers = { 'Api-User-Agent':
      String(ua).replace(/[\r\n]+/g, ' ').slice(0, 200) };
    const r = await fetch(url, opts);
    try {
      const from = new URL(String(url || ''));
      const to2 = new URL(r.url || String(url || ''));
      if (from.protocol === 'https:'
          && to2.protocol === 'http:'
          && !isLanHost(to2.hostname)) {
        try { await r.body.cancel(); } catch (e) {}
        return null;
      }
    } catch (e) { /* URL final ilegivel: segue o fluxo */ }
    return await read(r);
  } finally {
    clearTimeout(to);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
async function getJson(url, ms, signal, headers) {
  try {
    return await fetchTimed(url, ms || 15000, signal,
      async r => {
        if (!r.ok) return null;
        const len = Number(r.headers.get('content-length')) || 0;
        if (len > 12 * 1024 * 1024) return null;
        const text = await r.text();
        if (!text || text.length > 12 * 1024 * 1024) return null;
        return JSON.parse(text);
      }, headers);
  } catch (e) { return null; }
}
async function getText(url, ms, signal) {
  try {
    return await fetchTimed(url, ms || 20000, signal,
      async r => {
        if (!r.ok) return '';
        const len = Number(r.headers.get('content-length')) || 0;
        if (len > 24 * 1024 * 1024) return '';
        const text = await r.text();
        return text.length > 24 * 1024 * 1024 ? '' : text;
      }) || '';
  } catch (e) { return ''; }
}
const fmtT = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss
    : m + ':' + ss;
};

/* Icones desenhados, mesmo traco minimalista, sem emote. */
const ICONS = {
  play: '<path class="fill" d="M8 5v14l11-7z"/>',
  pause: '<rect class="fill" x="6" y="5" width="4" height="14" rx="1"/><rect class="fill" x="14" y="5" width="4" height="14" rx="1"/>',
  next: '<path class="fill" d="M6 6l8 6-8 6z"/><rect class="fill" x="16" y="6" width="2.6" height="12" rx="1"/>',
  prev: '<path class="fill" d="M18 6l-8 6 8 6z"/><rect class="fill" x="5.4" y="6" width="2.6" height="12" rx="1"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  heart: '<path d="M12 20.2C5.2 15.8 3.2 12.4 3.2 8.9c0-3.1 2.3-5.1 5-5.1 1.6 0 3 .9 3.8 2.3.8-1.4 2.2-2.3 3.8-2.3 2.7 0 5 2 5 5.1 0 3.5-2 6.9-8.8 11.3z"/>',
  heartFill: '<path class="fill" d="M12 20.2C5.2 15.8 3.2 12.4 3.2 8.9c0-3.1 2.3-5.1 5-5.1 1.6 0 3 .9 3.8 2.3.8-1.4 2.2-2.3 3.8-2.3 2.7 0 5 2 5 5.1 0 3.5-2 6.9-8.8 11.3z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  download: '<path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
  noDownload: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  queue: '<path d="M4 6.5h9.5M4 11.5h9.5M4 16.5h5.5"/><path class="fill" d="M14.5 13.5l6 3.5-6 3.5z"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  shuffle: '<path d="M4 7h4l8 10h4m0 0l-3-3m3 3l-3 3M4 17h4l2.5-3M13.5 10L16 7h4m0 0l-3-3m3 3l-3 3"/>',
  repeat: '<path d="M17 3l3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-1"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  sliders: '<path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="17" r="2.2"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  film: '<rect x="3.8" y="4.2" width="16.4" height="15.6" rx="2.6"/><path d="M8.2 4.2v15.6M15.8 4.2v15.6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  share: '<path d="M12 15V4m0 0L8 8m4-4l4 4"/><path d="M5 13v7h14v-7"/>',
  volume: '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect class="fill" x="12.5" y="12" width="6" height="4.5" rx="1.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.6 15.6L20.4 20.4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  bookmark: '<path d="M6.5 3.8h11v16.4L12 15.8l-5.5 4.4z"/>',
  panel: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>',
  star: '<path class="fill" d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  note: '<path d="M9.6 17.6V5.2c2.8 1.4 5.8 2 8.6 2v8"/><ellipse class="fill" cx="7.4" cy="17.7" rx="2.8" ry="2.1"/><ellipse class="fill" cx="16" cy="15.3" rx="2.8" ry="2.1"/>',
  tv: '<rect x="3.2" y="5.6" width="17.6" height="12" rx="2.8"/><path d="M12 17.6v2.8M8.2 20.4h7.6"/>',
  library: '<rect x="4.2" y="4.2" width="6.2" height="15.6" rx="1.6"/><rect x="13.6" y="4.2" width="6.2" height="15.6" rx="1.6"/><path d="M4.2 8.6h6.2"/>',
  gear: '<circle cx="12" cy="12" r="3.1"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.2c.8-3.6 3.6-5.4 7.2-5.4s6.4 1.8 7.2 5.4"/>',
  info: '<circle cx="12" cy="12" r="8.8"/><circle class="fill" cx="12" cy="7.8" r="1.4"/><path d="M12 11v5.8"/>',
  dotsH: '<circle class="fill" cx="5" cy="12" r="1.8"/><circle class="fill" cx="12" cy="12" r="1.8"/><circle class="fill" cx="19" cy="12" r="1.8"/>',
  dotsV: '<circle class="fill" cx="12" cy="5" r="1.8"/><circle class="fill" cx="12" cy="12" r="1.8"/><circle class="fill" cx="12" cy="19" r="1.8"/>',
  clip: '<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3"/><path class="fill" d="M10.2 8.6l6 3.4-6 3.4z"/><path d="M7.2 21.2h9.6"/>',
  home: '<path d="M4.2 10.8L12 3.8l7.8 7M6.4 9.4v10.4h11.2V9.4M10.1 19.8V15h3.8v4.8"/>',
  subs: '<rect x="3.2" y="5.4" width="17.6" height="13.2" rx="3"/><path d="M6.6 10.6h10.8M6.6 14.6h6.8"/>',
  puzzle: '<path d="M9.5 4.2c0 2.2 1.1 3.2 2.5 3.2s2.5-1 2.5-3.2h5.3v5.3c-2.2 0-3.2 1.1-3.2 2.5s1 2.5 3.2 2.5v5.3H4.2V4.2z"/>',
  key: '<circle cx="7.6" cy="16" r="4.6"/><path d="M11.2 12.4L19.8 3.8M16.4 7.2l3.2 3.2"/>',
  shield: '<path d="M12 3l7 2.6v6.2c0 4.4-2.9 7.4-7 9.2-4.1-1.8-7-4.8-7-9.2V5.6z"/><path d="M9.2 11.8l2 2 3.6-4"/>',
  devices: '<rect x="2.8" y="4.8" width="12.4" height="9.6" rx="2"/><path d="M6.4 18.6h5.6M9.2 14.4v4.2"/><rect x="16.6" y="9.2" width="4.8" height="9.6" rx="1.5"/><path d="M18.4 16.4h1.2"/>',
  cast: '<rect x="3" y="5" width="18" height="12.5" rx="2.5"/><path d="M6.2 14.8a3.4 3.4 0 0 1 3.4 3.4M6.2 11.4a6.8 6.8 0 0 1 6.8 6.8"/><circle class="fill" cx="6.4" cy="18" r="1.3"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24">'
  + (ICONS[name] || '') + '</svg>';
document.querySelectorAll('.nav[data-icon]').forEach(b => {
  b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon));
});
/* Busca sem barra fixa no topo: cada menu tem o icone num lugar
   proprio e ele abre o campo flutuante perto dali. */
const searchBtn = (pos, label) =>
  '<button class="search-open pos-' + pos + '" data-search-pos="'
  + pos + '" title="' + esc(label || 'Buscar') + '" aria-label="'
  + esc(label || 'Buscar') + '">' + icon('search') + '</button>';
const SEARCH_PLACEHOLDER = F.SEARCH_PLACEHOLDERS;
function openSearch(pos) {
  if (pos === 'history' || view === 'history'
      || view === 'search') {
    renderUniversalSearch('');
    return;
  }
  if (pos === 'cine' || view === 'cine' || view === 'cine-search') {
    if (typeof renderCineSearch === 'function') renderCineSearch();
    return;
  }
  if (view === 'music' && $('#music-q')) {
    $('#music-q').focus(); $('#music-q').select();
    return;
  }
  const pop = $('#search-pop'), input = $('#search');
  if (!pop || !input) return;
  pop.className = 'pos-' + (pos || view);
  input.placeholder = F.searchPlaceholder(view);
  input.focus(); input.select();
}
function closeSearch() {
  const pop = $('#search-pop');
  if (pop) pop.className = 'hidden';
  hideSuggest();
}

/* ---------- dados curados + PT-BR (igual Android) ---------- */
let DATA = { known: {}, doramas: [], cdramas: [] };
const GENRE_PT = { Action: 'Ação', Adventure: 'Aventura',
  Animation: 'Animação', Comedy: 'Comédia', Crime: 'Crime',
  Documentary: 'Documentário', Drama: 'Drama', Family: 'Família',
  Fantasy: 'Fantasia', History: 'Histórico', Horror: 'Terror',
  Music: 'Música', Mystery: 'Mistério', Romance: 'Romance',
  'Science Fiction': 'Ficção científica', 'Sci-Fi': 'Ficção científica',
  Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste',
  Reality: 'Reality', Talk: 'Talk show', News: 'Notícias',
  Kids: 'Infantil', Biography: 'Biografia', Sport: 'Esporte' };
const genrePt = g => {
  const name = String(g || '').trim();
  if (!name || /^undefined$/i.test(name) || /^null$/i.test(name))
    return 'Outros';
  return GENRE_PT[name] || name;
};
const TMDB_HOSTS = [
  'https://tmdb.elfhosted.com',
  'https://94c8cb9f702d-tmdb-addon.baby-beamup.club'];
const tmdbBase = h => h + '/' + encodeURIComponent(
  JSON.stringify({ language: 'pt-BR', provideImdbId: true }));
function looksPt(t) {
  const x = ' ' + norm(t) + ' ';
  if (x.trim().length < 25) return false;
  const pt = [' de ', ' da ', ' do ', ' das ', ' dos ', ' em ',
    ' uma ', ' um ', ' que ', ' para ', ' com ', ' sua ', ' seu ',
    ' ao ', ' na ', ' no ', ' nas ', ' nos ', ' por ', ' pelo ',
    ' pela ', ' quando ', ' depois ', ' sobre '];
  const en = [' the ', ' and ', ' of ', ' to ', ' in ', ' his ',
    ' her ', ' with ', ' when ', ' after ', ' from ', ' who ',
    ' their ', ' he ', ' she ', ' they ', ' is ', ' are '];
  let p = 0, e = 0;
  pt.forEach(w => { if (x.includes(w)) p++; });
  en.forEach(w => { if (x.includes(w)) e++; });
  const accent = /[áàâãéêíóôõúç]/i.test(t || '');
  return (p >= 3 && p >= e) || (accent && p >= 2 && p > e);
}
const ANIME_KNOWN = {"attack on titan": "Attack on Titan", "shingeki no kyojin": "Attack on Titan", "demon slayer": "Demon Slayer: Kimetsu no Yaiba", "demon slayer kimetsu no yaiba": "Demon Slayer: Kimetsu no Yaiba", "kimetsu no yaiba": "Demon Slayer: Kimetsu no Yaiba", "jujutsu kaisen": "Jujutsu Kaisen", "frieren beyond journeys end": "Frieren e a Jornada para o Além", "sousou no frieren": "Frieren e a Jornada para o Além", "solo leveling": "Solo Leveling", "one piece": "One Piece", "naruto": "Naruto", "naruto shippuden": "Naruto Shippuden", "boruto naruto next generations": "Boruto: Naruto Next Generations", "dragon ball": "Dragon Ball", "dragon ball z": "Dragon Ball Z", "dragon ball super": "Dragon Ball Super", "dragon ball daima": "Dragon Ball Daima", "death note": "Death Note", "fullmetal alchemist brotherhood": "Fullmetal Alchemist: Brotherhood", "fullmetal alchemist": "Fullmetal Alchemist", "hunter x hunter": "Hunter x Hunter", "bleach": "Bleach", "bleach thousand year blood war": "Bleach: A Guerra Sangrenta de Mil Anos", "tokyo ghoul": "Tokyo Ghoul", "my hero academia": "My Hero Academia", "boku no hero academia": "My Hero Academia", "chainsaw man": "Chainsaw Man", "spy x family": "Spy x Family", "one punch man": "One Punch Man", "mob psycho 100": "Mob Psycho 100", "vinland saga": "Vinland Saga", "berserk": "Berserk", "cowboy bebop": "Cowboy Bebop", "neon genesis evangelion": "Neon Genesis Evangelion", "code geass": "Code Geass", "steins gate": "Steins;Gate", "re zero starting life in another world": "Re:Zero - Começando uma Vida em Outro Mundo", "re zero kara hajimeru isekai seikatsu": "Re:Zero - Começando uma Vida em Outro Mundo", "sword art online": "Sword Art Online", "fairy tail": "Fairy Tail", "black clover": "Black Clover", "haikyu": "Haikyu!!", "haikyuu": "Haikyu!!", "slam dunk": "Slam Dunk", "yu yu hakusho": "Yu Yu Hakusho", "saint seiya": "Os Cavaleiros do Zodíaco", "knights of the zodiac": "Os Cavaleiros do Zodíaco", "sailor moon": "Sailor Moon", "pokemon": "Pokémon", "digimon adventure": "Digimon Adventure", "yu gi oh": "Yu-Gi-Oh!", "doraemon": "Doraemon", "detective conan": "Detetive Conan", "case closed": "Detetive Conan", "gintama": "Gintama", "jojos bizarre adventure": "JoJo's Bizarre Adventure", "kaguya sama love is war": "Kaguya-sama: O Amor é Guerra", "the promised neverland": "The Promised Neverland", "yakusoku no neverland": "The Promised Neverland", "dr stone": "Dr. Stone", "fire force": "Fire Force", "enen no shouboutai": "Fire Force", "that time i got reincarnated as a slime": "That Time I Got Reincarnated as a Slime", "tensei shitara slime datta ken": "That Time I Got Reincarnated as a Slime", "mushoku tensei jobless reincarnation": "Mushoku Tensei", "overlord": "Overlord", "classroom of the elite": "Classroom of the Elite", "youkoso jitsuryoku shijou shugi no kyoushitsu e": "Classroom of the Elite", "horimiya": "Horimiya", "your lie in april": "Your Lie in April", "shigatsu wa kimi no uso": "Your Lie in April", "a silent voice": "A Voz do Silêncio", "koe no katachi": "A Voz do Silêncio", "weathering with you": "O Tempo com Você", "tenki no ko": "O Tempo com Você", "suzume": "Suzume", "suzume no tojimari": "Suzume", "howls moving castle": "O Castelo Animado", "my neighbor totoro": "Meu Amigo Totoro", "princess mononoke": "Princesa Mononoke", "grave of the fireflies": "Túmulo dos Vagalumes", "ponyo": "Ponyo", "arrietty": "O Mundo dos Pequeninos", "the wind rises": "Vidas ao Vento", "demon slayer kimetsu no yaiba the movie mugen train": "Demon Slayer: Mugen Train - O Filme", "kaiju no 8": "Kaiju No. 8", "dandadan": "Dandadan", "sakamoto days": "Sakamoto Days", "blue lock": "Blue Lock", "wind breaker": "Wind Breaker", "mashle": "Mashle", "the apothecary diaries": "Diários de uma Apotecária", "kusuriya no hitorigoto": "Diários de uma Apotecária", "kusuriya": "Diários de uma Apotecária", "delicious in dungeon": "Delicious in Dungeon", "dungeon meshi": "Delicious in Dungeon", "tower of god": "Tower of God", "parasyte the maxim": "Parasyte: The Maxim", "kiseijuu sei no kakuritsu": "Parasyte: The Maxim", "made in abyss": "Made in Abyss", "violet evergarden": "Violet Evergarden", "a place further than the universe": "Um Lugar Além do Universo", "sora yori mo tooi basho": "Um Lugar Além do Universo", "the rising of the shield hero": "The Rising of the Shield Hero", "tate no yuusha no nariagari": "The Rising of the Shield Hero", "konosuba": "KonoSuba", "kono subarashii sekai ni shukufuku wo": "KonoSuba", "no game no life": "No Game No Life", "the quintessential quintuplets": "As Quíntuplas", "gotoubun no hanayome": "As Quíntuplas", "rent a girlfriend": "Rent-A-Girlfriend", "kanojo okarishimasu": "Rent-A-Girlfriend", "tokyo revengers": "Tokyo Revengers", "jujutsu kaisen 0": "Jujutsu Kaisen 0", "one piece film red": "One Piece Film: Red", "dragon ball super super hero": "Dragon Ball Super: Super Hero", "spy x family code white": "Spy x Family: Código Branco", "the boy and the heron": "O Menino e a Garça", "kimi tachi wa dou ikiru ka": "O Menino e a Garça", "look back": "Look Back", "chainsaw man the movie reze arc": "Chainsaw Man: O Filme - Arco da Reze"};
/* Nome brasileiro conhecido (mapa geral + animes), casando
   tambem sem sufixo de temporada/arco, igual Android. */
const FILM_KNOWN = {
  'avengers endgame': 'Vingadores: Ultimato',
  'avengers infinity war': 'Vingadores: Guerra Infinita',
  'the avengers': 'Os Vingadores',
  'spider man no way home': 'Homem-Aranha: Sem Volta para Casa',
  'spider man far from home': 'Homem-Aranha: Longe de Casa',
  'spider man homecoming': 'Homem-Aranha: De Volta ao Lar',
  'the batman': 'Batman', 'the dark knight': 'Batman: O Cavaleiro das Trevas',
  'dune': 'Duna', 'dune part two': 'Duna: Parte Dois',
  'the lord of the rings the fellowship of the ring':
    'O Senhor dos Anéis: A Sociedade do Anel',
  'the lord of the rings the two towers':
    'O Senhor dos Anéis: As Duas Torres',
  'the lord of the rings the return of the king':
    'O Senhor dos Anéis: O Retorno do Rei',
  'harry potter and the philosopher s stone':
    'Harry Potter e a Pedra Filosofal',
  'harry potter and the sorcerer s stone':
    'Harry Potter e a Pedra Filosofal',
  'the shawshank redemption': 'Um Sonho de Liberdade',
  'the hunger games catching fire': 'Jogos Vorazes: Em Chamas',
  'the hunger games': 'Jogos Vorazes',
  'interstellar': 'Interestelar', 'inception': 'A Origem',
  'the matrix': 'Matrix', 'john wick': 'John Wick: De Volta ao Jogo',
  'top gun maverick': 'Top Gun: Maverick',
  'the super mario bros movie': 'Super Mario Bros.: O Filme',
  'inside out': 'Divertida Mente', 'inside out 2': 'Divertida Mente 2',
  'coco': 'Viva: A Vida é uma Festa', 'up': 'Up: Altas Aventuras',
  'finding nemo': 'Procurando Nemo', 'toy story': 'Toy Story',
  'the lion king': 'O Rei Leão', 'frozen': 'Frozen: Uma Aventura Congelante',
  'beauty and the beast': 'A Bela e a Fera',
  'stranger things': 'Stranger Things',
  'the last of us': 'The Last of Us',
  'house of the dragon': 'A Casa do Dragão',
  'game of thrones': 'Game of Thrones',
  'the boys': 'The Boys', 'wednesday': 'Wandinha',
  'money heist': 'La Casa de Papel',
  'la casa de papel': 'La Casa de Papel',
  'the witcher': 'The Witcher', 'breaking bad': 'Breaking Bad',
  'the office': 'The Office', 'friends': 'Friends' };
function knownTitle(orig) {
  const lookup = k => DATA.known[k] || ANIME_KNOWN[k]
    || FILM_KNOWN[k] || '';
  let t = norm(orig).replace(/ s /g, 's ');
  let k = lookup(t);
  if (k) return k;
  for (let i = 0; i < 4; i++) {
    const stripped = t
      .replace(/ (the )?(final )?season( \d+)?$/, '')
      .replace(/ temporada( \d+)?$/, '')
      .replace(/ (part|parte|cour)( \d+)?$/, '')
      .replace(/ \d+(st|nd|rd|th) season$/, '').trim();
    if (stripped === t) break;
    t = stripped;
    k = lookup(t);
    if (k) return k;
  }
  if (t.endsWith(' arc')) {
    const words = t.split(' ');
    for (let drop = 2; drop <= 5 && drop < words.length; drop++) {
      k = lookup(words.slice(0, words.length - drop).join(' '));
      if (k) return k;
    }
  }
  return '';
}
function looksPtName(t) {
  if (!t || !String(t).trim()) return false;
  if (looksPt(t)) return true;
  const x = ' ' + norm(t) + ' ';
  const pt = [' de ', ' do ', ' da ', ' dos ', ' das ', ' em ',
    ' no ', ' na ', ' nos ', ' nas ', ' um ', ' uma ', ' que ',
    ' para ', ' com ', ' sem ', ' ao ', ' os ', ' as ', ' meu ',
    ' minha ', ' seu ', ' sua ', ' volta ', ' retorno ',
    ' comeco ', ' fim ', ' noite ', ' amor ', ' coracao ',
    ' segredo ', ' verdade ', ' mundo ', ' cidade ', ' escola ',
    ' amizade ', ' grande ', ' pequeno ', ' ultima ',
    ' primeiro ', ' batalha ', ' poder ', ' destino ', ' sonho '];
  let hits = 0;
  pt.forEach(w => { if (x.includes(w)) hits++; });
  return hits >= 2
    || (/[áàâãéêíóôõúç]/i.test(t) && hits >= 1);
}
/* Anime comprovado/marcado; Animacao sozinha pode ser
   ocidental e nao entra na traducao literal. */
function isStrongAnimePc(it) {
  if (!it) return false;
  const gs = (it.genres || []).join(' ').toLowerCase();
  const id = String(it.id || '').toLowerCase();
  if (it.animeOrigin || gs.includes('anime')
      || id.startsWith('afhd:') || id.startsWith('anilist:')
      || id.startsWith('kitsu:') || id.startsWith('mal:')
      || id.startsWith('nikaanime')) return true;
  const orig = it.origTitle || it.title || '';
  if (knownTitle(orig)) return true;
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(orig)) return true;
  return /anim/.test(gs)
    && (gs.includes('japan') || gs.includes('japones'));
}
function fallbackSyn(it) {
  const series = it.type === 'series';
  const gs = (it.genres || []).slice(0, 3).map(genrePt)
    .filter((v, i, a) => a.indexOf(v) === i).join(', ');
  let s = (series ? 'Série' : 'Filme')
    + (gs ? ' de ' + gs.toLowerCase() : '')
    + (it.year ? ', de ' + it.year : '') + '. ';
  s += series
    ? 'Uma história pra acompanhar episódio a episódio, com '
      + 'personagens e reviravoltas que prendem do começo ao '
      + 'fim de cada temporada. '
    : 'Uma história completa pra assistir de uma vez, daquelas '
      + 'que prendem a atenção até o fim. ';
  if (it.rating > 0)
    s += 'Nota ' + it.rating.toFixed(1).replace('.', ',')
      + ' no catálogo. ';
  return s + 'Disponível dublado e legendado no Lil Cine.';
}
let ptCache = {};
try {
  ptCache = JSON.parse(localStorage.getItem('ptmeta2') || 'null')
    || JSON.parse(localStorage.getItem('ptmeta') || '{}');
} catch (e) {}
function ptPrepare(it) {
  it.type = normType(it.type);
  if (it.seasonHint != null) it.seasonHint = numOr0(it.seasonHint);
  if (it.episodeHint != null)
    it.episodeHint = numOr0(it.episodeHint);
  it.origTitle = it.origTitle || it.title;
  const known = knownTitle(it.origTitle) || knownTitle(it.title);
  if (known) it.title = known;
  if (!looksPt(it.syn)) it.syn = fallbackSyn(it);
  const c = ptCache[it.type + '|' + it.id];
  if (c) {
    /* Nome brasileiro conhecido manda: cache antigo com o
       titulo original (ex.: Kusuriya no Hitorigoto) nao pode
       sobrescrever "Diarios de uma Apotecaria". */
    if (c.title && !known) it.title = c.title;
    if (known) it.title = known;
    /* detailTitle era traducao literal do nome da obra:
       ignorado. Titulo so muda pra oficial pt-BR (TMDB/
       conhecido), nunca traduzido ao pe da letra. */
    if (c.syn) it.syn = c.syn;
    if (c.imdbId) it.imdbId = c.imdbId;
    if (c.videos) it.ptVideos = c.videos;
    const anime = c.anime != null ? !!c.anime
      : isStrongAnimePc(it);
    const titleOk = !!known
      || (!!c.title && norm(c.title) !== norm(it.origTitle))
      || looksPtName(c.title || it.title);
    /* Sem titulo PT (anime, dorama, filme ou serie) o cache
       nao congela: tenta de novo ate achar o nome brasileiro
       ou a traducao do detalhe. */
    it.ptDone = !!c.complete && titleOk;
  }
  return it;
}
/* Localize com fila (max. 4 por vez) e dedupe por titulo:
   antes cada card disparava o seu e callbacks se perdiam
   quando ja havia um em andamento. Prioridade (detalhe/
   fontes) fura a fila. Falha nao repete por 5 min. */
const localizeJobs = new Map(), localizeQueue = [];
let localizeActive = 0;
const localizeFailAt = new Map();
function localize(it, refresh, priority) {
  if (!it || (it.ptDone
      && !(priority && it.type === 'series' && !it.ptVideos)))
    return Promise.resolve(it);
  const key = it.type + '|' + it.id;
  const failAt = localizeFailAt.get(key) || 0;
  if (!priority && Date.now() - failAt < 5 * 60 * 1000)
    return Promise.resolve(it);
  let job = localizeJobs.get(key);
  if (job) {
    if (refresh && !job.callbacks.includes(refresh))
      job.callbacks.push(refresh);
    // mesmo titulo, objeto novo (card re-renderizado): o
    // resultado tambem vale pra ele
    if (job.it !== it && !job.also.includes(it)) job.also.push(it);
    return job.promise;
  }
  job = { it, also: [], priority: !!priority,
    callbacks: refresh ? [refresh] : [] };
  job.promise = new Promise(resolve => { job.resolve = resolve; });
  localizeJobs.set(key, job);
  if (priority) localizeQueue.unshift(job);
  else localizeQueue.push(job);
  pumpLocalize();
  return job.promise;
}
function pumpLocalize() {
  /* 25/12: 4 -> 8. Titulo de card esperava atras de
     sinopse/episodios; com hosts em corrida (runLocalize)
     cada job e curto e a fila anda. */
  while (localizeActive < 8 && localizeQueue.length) {
    const job = localizeQueue.shift();
    localizeActive++;
    runLocalize(job).catch(() => {}).finally(() => {
      localizeActive--;
      localizeJobs.delete(job.it.type + '|' + job.it.id);
      job.resolve(job.it);
      pumpLocalize();
    });
  }
}
/* Titulo oficial pt-BR: conhecido brasileiro manda; senao
   o nome que o TMDB (pt-BR) devolve, se diferente do
   original ou ja em portugues. Sem traducao literal: se o
   TMDB so tem o nome original, ele fica como esta. */
function officialPtTitle(it, tmdbTitle) {
  const known = knownTitle(it.origTitle) || knownTitle(it.title);
  if (known) return known;
  const t = String(tmdbTitle || '').trim();
  if (t && norm(t) !== norm(it.origTitle)) return t;
  if (t && looksPtName(t)) return t;
  return '';
}
async function runLocalize(job) {
  const it = job.it;
  if (it.ptDone && !(it.type === 'series' && !it.ptVideos)) return;
  it.ptBusy = true;
  try {
    let info = null;
    const ids = [...new Set([it.id, it.imdbId].filter(Boolean))];
    /* Hosts TMDB em corrida (25/12): antes era sequencial
       id x host, ate 4 esperas de 8s por card. Agora os dois
       hosts do mesmo id correm juntos e o primeiro util
       vence; card (sem prioridade) desiste em 5s, detalhe
       mantem 8s. Titulo oficial continua vindo do TMDB
       pt-BR/conhecido, nunca traducao literal. */
    const timeout = job.priority ? 8000 : 5000;
    const useful = m => {
      if (!m) return null;
      const syn = String(m.description || m.overview || '')
        .replace(/<[^>]+>/g, ' ').trim();
      const cand = { title: m.name || '',
        syn: looksPt(syn) ? syn : '',
        imdbId: m.imdb_id || (String(m.id).startsWith('tt')
          ? m.id : ''), videos: m.videos || null };
      return (cand.syn || (cand.title
          && norm(cand.title) !== norm(it.origTitle)))
        ? cand : null;
    };
    for (const id of ids) {
      const tries = TMDB_HOSTS.map(host =>
        getJson(tmdbBase(host) + '/meta/' + it.type + '/'
          + encodeURIComponent(id) + '.json', timeout)
          .then(o => useful(o && o.meta)).catch(() => null));
      info = await new Promise(resolve => {
        let left = tries.length;
        if (!left) resolve(null);
        tries.forEach(t => t.then(v => {
          if (v) resolve(v);
          else if (--left === 0) resolve(null);
        }));
      });
      if (info) break;
    }
    const anime = isStrongAnimePc(it);
    if (!info && (anime || knownTitle(it.origTitle)
        || knownTitle(it.title)))
      info = { title: knownTitle(it.origTitle)
          || knownTitle(it.title), syn: '',
        imdbId: '', videos: null };
    if (info) {
      if (!info.title) info.title = knownTitle(it.origTitle);
      info.anime = anime;
      info.detailTitle = '';
      const official = officialPtTitle(it, info.title);
      if (official) info.title = official;
      else if (info.title
          && norm(info.title) === norm(it.origTitle)
          && !looksPtName(info.title))
        info.title = it.title;
      info.titleOk = !!official
        || looksPtName(info.title);
      if (!info.videos) info.videos = [];
      const apply = x => {
        if (info.title) x.title = info.title;
        if (info.syn) x.syn = info.syn;
        if (info.imdbId) x.imdbId = info.imdbId;
        x.ptVideos = info.videos;
        x.ptDone = !!info.syn && info.titleOk;
      };
      apply(it);
      job.also.forEach(apply);
      ptCache[it.type + '|' + it.id] = {
        title: it.title, detailTitle: '',
        syn: info.syn || '', imdbId: it.imdbId || '',
        anime: info.anime, titleOk: info.titleOk,
        videos: (info.videos || []).map(v => ({
          season: v.season, episode: v.episode || v.number,
          name: v.name || '',
          overview: String(v.overview || v.description || '')
            .slice(0, 400) })),
        complete: !!info.syn && info.titleOk, at: Date.now() };
      const keys = Object.keys(ptCache);
      if (keys.length > 900)
        keys.slice(0, keys.length - 900)
          .forEach(k => delete ptCache[k]);
      try { localStorage.setItem('ptmeta2', JSON.stringify(ptCache)); }
      catch (e) {}
      job.callbacks.forEach(cb => { try { cb(it); } catch (e) {} });
    } else {
      localizeFailAt.set(it.type + '|' + it.id, Date.now());
    }
  } finally { it.ptBusy = false; }
}

/* ---------- catalogo ---------- */
function parseMeta(m, type) {
  if (!m || !m.id) return null;
  const yearM = String(m.releaseInfo || m.year || '')
    .match(/(19|20)\d\d/);
  const it = {
    id: m.id, type: normType(type), title: m.name || '',
    origTitle: m.name || '',
    poster: m.poster || '', backdrop: m.background || m.poster || '',
    syn: m.description || '', genres: m.genres || m.genre || [],
    year: yearM ? yearM[0] : '',
    rating: parseFloat(m.imdbRating) || 0,
    /* Classificacao indicativa quando a fonte manda (nem
       sempre manda): perfil infantil usa se houver. */
    ageRating: m.ageRating || m.certification
      || m.contentRating || m.classification || m.rated || '',
    imdbId: String(m.id).startsWith('tt') ? m.id : (m.imdb_id || ''),
  };
  if (!it.poster || !it.title) return null;
  return ptPrepare(it);
}
const catalogCache = new Map();
async function catalog(type, spec, skip) {
  const key = type + '|' + (spec || '') + '|' + (skip || 0);
  const hit = catalogCache.get(key);
  /* Cache e compartilhado entre perfis: o filtro infantil
     entra na entrega, nunca no cache (trocar de perfil nao
     pode vazar titulo bloqueado nem esconder do adulto). */
  if (hit && Date.now() - hit.at < 10 * 60 * 1000)
    return hit.promise.then(items => kidsFilterItems(items));
  const extra = [spec, skip ? 'skip=' + skip : '']
    .filter(Boolean).join('&');
  const promise = (async () => {
    const o = await getJson('https://v3-cinemeta.strem.io/catalog/'
      + type + '/top' + (extra ? '/' + extra : '') + '.json', 15000);
    const out = [], seen = new Set();
    ((o && o.metas) || []).forEach(m => {
      const it = parseMeta(m, type);
      if (it && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
    });
    if (!out.length) catalogCache.delete(key);
    return out;
  })();
  catalogCache.set(key, { at: Date.now(), promise });
  if (catalogCache.size > 80) catalogCache.clear();
  return promise.then(items => kidsFilterItems(items));
}
/* Fileira infantil densa: pagina a mesma spec e cai pra
   Familia/Kids/Animacao ate juntar titulos permitidos de
   verdade (features.kidsCatalogPlan/denseKidsItems), sem
   afrouxar filtro nem denylist. Adulto: uma pagina, igual
   antes. Sequencial de proposito (internet fraca). */
async function catalogDense(type, spec, skip, target) {
  if (!kidsActive()) return catalog(type, spec, skip);
  const profile = activeProfileSafe();
  const want = target || 18;
  const pages = [];
  for (const step of F.kidsCatalogPlan(type, spec, skip)) {
    if (activeProfileId() !== (profile && profile.id)) break;
    pages.push(await catalog(step.type, step.spec, step.skip)
      .catch(() => []));
    if (F.denseKidsItems(pages, profile, want).length >= want)
      break;
  }
  return F.denseKidsItems(pages, profile, Math.max(want, 24));
}
async function curatedRow(titles) {
  /* Internet fraca: poucas buscas por vez em vez de 24. */
  const found = await runLimited(titles.slice(0, 24)
    .map(t => async () => {
      const items = await catalog('series',
        'search=' + encodeURIComponent(t));
      return items.find(i => norm(i.origTitle) === norm(t))
        || items[0] || null;
    }), weakNet().concurrency);
  const seen = new Set();
  return found.filter(i => i && !seen.has(i.id) && seen.add(i.id));
}
const metaLineHtml = it => [it.year ? esc(it.year) : '',
  it.rating > 0 ? '<span class="meta-rating">' + icon('star')
    + esc(it.rating.toFixed(1).replace('.', ',')) + '</span>' : '',
  esc((it.genres || []).slice(0, 3).map(genrePt).join(', '))]
  .filter(Boolean).join('  ·  ');
const itemByKey = {};
/* Poster no tamanho do card: baixar/decodificar imagem grande
   pra card de 158px travava a rolagem. */
function posterSmall(url) {
  /* Internet fraca pede a capa menor que a fonte oferece
     no mesmo caminho (sem inventar tamanho novo). */
  const tmdb = weakNetOn() ? 'w185' : 'w342';
  return String(url || '')
    .replace('images.metahub.space/poster/medium/',
      'images.metahub.space/poster/small/')
    .replace('images.metahub.space/poster/large/',
      'images.metahub.space/poster/small/')
    .replace(/image\.tmdb\.org\/t\/p\/(w500|w780|original)\//,
      'image.tmdb.org/t/p/' + tmdb + '/');
}
function backdropSmall(url) {
  if (!weakNetOn()) return String(url || '');
  return String(url || '')
    .replace('images.metahub.space/background/medium/',
      'images.metahub.space/background/small/')
    .replace('images.metahub.space/background/large/',
      'images.metahub.space/background/small/')
    .replace(/image\.tmdb\.org\/t\/p\/(w780|original)\//,
      'image.tmdb.org/t/p/w500/');
}
function cardHtml(it, eager) {
  const cont = it.continueInfo;
  const dur = cont ? numOr0(cont.dur) : 0;
  const pos = cont ? numOr0(cont.pos) : 0;
  const pct = dur > 0
    ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
  return '<div class="card" data-id="' + esc(it.id)
    + '" data-type="' + esc(normType(it.type)) + '">'
    + '<div class="poster-wrap"><img '
    + (eager ? 'loading="eager" fetchpriority="high" '
        : 'loading="lazy" fetchpriority="low" ')
    + 'decoding="async" src="'
    + esc(posterSmall(it.poster)) + '" alt="">'
    + (it.has4k ? '<span class="badge4k">4K</span>' : '')
    + '<button type="button" class="card-play'
    + (cont ? ' continue-play' : '') + '" data-card-play="1" '
    + 'title="' + (cont ? 'Continuar' : 'Assistir') + '" '
    + 'aria-label="' + (cont ? 'Continuar ' : 'Assistir ')
    + esc(it.title) + '">' + icon('play') + '</button>'
    + (pct ? '<div class="prog"><i style="width:' + pct
      + '%"></i></div>' : '') + '</div>'
    + '<div class="t">' + esc(it.title) + '</div>'
    + '<div class="s">' + (cont && normType(it.type) === 'series'
      ? esc(cont.watchNext === 'next'
          ? 'A seguir · T' + numOr0(cont.season) + ':E'
            + numOr0(cont.episode)
          : 'T' + numOr0(cont.season) + ':E'
            + numOr0(cont.episode) + ' · faltam '
            + fmtT(Math.max(0, (dur - pos) / 1000)))
      : metaLineHtml(it)) + '</div></div>';
}
function rowHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<div class="row-wrap hscroll-wrap"><h2 class="sec">'
    + esc(title) + '</h2>'
    + hscrollArrowsHtml(title)
    + '<div class="row hscroll" tabindex="0" aria-label="'
    + esc(title) + '">'
    + items.map(it => cardHtml(it, false)).join('')
    + '</div></div>';
}
function gridHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<h2 class="sec">' + esc(title) + '</h2>'
    + '<div class="cine-grid">'
    + items.map((it, i) => cardHtml(it, i < 6)).join('')
    + '</div>';
}
/* ---------- rolagem lateral sem pilula (20/12) ----------
   Categorias e fileiras do Lil Cine: nada de arrastar a barra
   de rolagem embaixo. Seta nas pontas (so quando ha mais pro
   lado), arrastar direto nela e setas do teclado com ela
   focada. A rodinha rola a pagina na vertical. A barra some
   no CSS. */
function hscrollCan(left, width, client) {
  return { left: left > 4,
    right: left < width - client - 4 };
}
function hscrollArrowsHtml(label) {
  const name = label ? ' de ' + label : '';
  return '<button class="hscroll-arrow left" data-dir="-1" '
    + 'tabindex="-1" aria-label="Voltar' + esc(name) + '">'
    + icon('back') + '</button>'
    + '<button class="hscroll-arrow right" data-dir="1" '
    + 'tabindex="-1" aria-label="Avançar' + esc(name) + '">'
    + icon('fwd') + '</button>';
}
let hscrollRo = null;
function hscrollUpdate(scroller) {
  const wrap = scroller.closest('.hscroll-wrap');
  if (!wrap) return;
  const can = hscrollCan(scroller.scrollLeft,
    scroller.scrollWidth, scroller.clientWidth);
  wrap.classList.toggle('can-left', can.left);
  wrap.classList.toggle('can-right', can.right);
}
function bindHScroll(scroller) {
  if (!scroller || scroller.dataset.hbound) return;
  scroller.dataset.hbound = '1';
  const wrap = scroller.closest('.hscroll-wrap');
  const step = () => Math.max(320,
    Math.round(scroller.clientWidth * 0.8));
  const smooth = () => window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto' : 'smooth';
  if (wrap) wrap.querySelectorAll('.hscroll-arrow')
    .forEach(b => {
      b.onclick = () => scroller.scrollBy({
        left: Number(b.dataset.dir) * step(),
        behavior: smooth() });
    });
  let hscrollRaf = 0;
  const queueHscrollUpdate = () => {
    if (hscrollRaf) return;
    hscrollRaf = requestAnimationFrame(() => {
      hscrollRaf = 0;
      if (scroller.isConnected) hscrollUpdate(scroller);
    });
  };
  scroller.addEventListener('scroll', queueHscrollUpdate,
    { passive: true });
  if (window.ResizeObserver) {
    if (!hscrollRo) hscrollRo = new ResizeObserver(entries =>
      entries.forEach(e => {
        if (!e.target.isConnected) hscrollRo.unobserve(e.target);
        else if (!e.target._hscrollRaf) {
          e.target._hscrollRaf = requestAnimationFrame(() => {
            e.target._hscrollRaf = 0;
            if (e.target.isConnected) hscrollUpdate(e.target);
          });
        }
      }));
    hscrollRo.observe(scroller);
  }
  /* Sem roda lateral: a rodinha sobre a fileira rola a
     pagina na vertical (comportamento nativo). Horizontal
     so nas setinhas, arrastando ou com setas do teclado. */
  /* Arrastar direto na fileira (mouse/caneta; dedo ja rola
     nativo). Arrastou de verdade, o clique no card/categoria
     nao dispara ao soltar. */
  let drag = null, suppressClickUntil = 0;
  scroller.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    drag = { id: e.pointerId, x: e.clientX,
      left: scroller.scrollLeft, moved: false };
  });
  scroller.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      scroller.classList.add('dragging');
      try { scroller.setPointerCapture(e.pointerId); }
      catch (err) {}
    }
    e.preventDefault();
    scroller.scrollLeft = drag.left - dx;
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) suppressClickUntil = Date.now() + 350;
    drag = null;
    scroller.classList.remove('dragging');
  };
  scroller.addEventListener('pointerup', endDrag);
  scroller.addEventListener('pointercancel', endDrag);
  scroller.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntil = 0;
    }
  }, true);
  scroller.addEventListener('dragstart',
    e => e.preventDefault());
  /* Teclado com a fileira focada; stopPropagation pra seta nao
     virar seek da musica no handler global. */
  scroller.addEventListener('keydown', e => {
    const moves = { ArrowLeft: -step(), ArrowRight: step() };
    if (e.key in moves) {
      e.preventDefault();
      e.stopPropagation();
      scroller.scrollBy({ left: moves[e.key],
        behavior: smooth() });
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      scroller.scrollTo({
        left: e.key === 'Home' ? 0 : scroller.scrollWidth,
        behavior: smooth() });
    }
  });
  hscrollUpdate(scroller);
  requestAnimationFrame(() => hscrollUpdate(scroller));
}

/* ---------- guarda da rolagem vertical (20/12) ----------
   Pedido dele: rolando no Lil Cine, a tela voltava pro inicio
   sozinha. Causas eliminadas nas telas (destaque de altura
   fixa que nao redesenha fora da vista, refresh que preserva
   a posicao); esta guarda e a rede de seguranca: salto
   brusco pro topo sem a pessoa rolar e sem troca de tela
   pedida volta pra onde ela estava. Rolar pra cima de
   proposito (roda, arrastar a barra, Home) nunca e barrado. */
function scrollJumpIsInvoluntary(prev, next, now,
    lastUserInputAt, intentional) {
  return !intentional && prev > 400 && next <= 2
    && now - lastUserInputAt > 1200;
}
const viewScroll = { pos: 0, userAt: 0, intentional: false,
  intentionalAt: 0, restoring: false };
function markViewScrollIntentional(on) {
  viewScroll.intentional = !!on;
  viewScroll.intentionalAt = Date.now();
  if (on) viewScroll.pos = 0;
}
function viewScrollSettled(el) {
  viewScroll.intentional = false;
  viewScroll.pos = el ? el.scrollTop : 0;
}
function bindViewScrollGuard(el) {
  if (!el || el.dataset.scrollGuard) return;
  el.dataset.scrollGuard = '1';
  const user = () => {
    viewScroll.userAt = Date.now();
    /* A pessoa rolou: ela manda, a guarda volta a acompanhar
       a posicao dela mesmo no meio de um carregamento. */
    if (viewScroll.intentional) {
      viewScroll.intentional = false;
      viewScroll.pos = el.scrollTop;
    }
  };
  el.addEventListener('wheel', user, { passive: true });
  el.addEventListener('touchmove', user, { passive: true });
  el.addEventListener('pointerdown', user);
  document.addEventListener('keydown', e => {
    if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp',
      'ArrowDown', ' '].includes(e.key)) user();
  });
  el.addEventListener('scroll', () => {
    const top = el.scrollTop;
    if (viewScroll.restoring) { viewScroll.pos = top; return; }
    if (scrollJumpIsInvoluntary(viewScroll.pos, top,
        Date.now(), viewScroll.userAt,
        viewScroll.intentional
          && Date.now() - viewScroll.intentionalAt < 20000)
        && el.scrollHeight - el.clientHeight
          >= viewScroll.pos * 0.8) {
      const back = viewScroll.pos;
      viewScroll.restoring = true;
      el.scrollTop = back;
      requestAnimationFrame(() => {
        el.scrollTop = back;
        viewScroll.pos = el.scrollTop;
        viewScroll.restoring = false;
      });
      return;
    }
    if (!viewScroll.intentional) viewScroll.pos = top;
  }, { passive: true });
}
/* Re-render que nao e troca de tela (refresh, toggle, sync):
   mantem a pessoa exatamente onde estava. */
function rerenderPreservingScroll(el, fn) {
  const top = el ? el.scrollTop : 0;
  const lefts = el ? [...el.querySelectorAll('.hscroll')]
    .map(x => x.scrollLeft) : [];
  /* Foco ancorado por identidade estavel do controle:
     rebind nao joga o foco (nem o scroll) pro topo. */
  const ae = document.activeElement;
  const focusKey = ae && el && el.contains(ae)
    ? ['data-theme-kind', 'data-theme-value',
       'data-player-preset', 'data-pz-canvas',
       'data-cover-intensity', 'data-cover-style',
       'data-switch', 'id']
      .map(k => k === 'id' ? ae.id
        : ae.getAttribute(k) || '').join('|')
    : '';
  markViewScrollIntentional(true);
  try { fn(); } finally {
    const restore = () => {
      if (!el || !el.isConnected) return;
      el.scrollTop = PZ.restoredScrollY(top,
        el.scrollHeight, el.clientHeight, 0, false);
      el.querySelectorAll('.hscroll').forEach((x, i) => {
        if (lefts[i]) x.scrollLeft = lefts[i];
      });
      if (focusKey.replace(/\|/g, '')) {
        const parts = focusKey.split('|');
        const cand = [...el.querySelectorAll(
          'button, [tabindex], input, select, a[href]')]
          .find(x => ['data-theme-kind',
            'data-theme-value', 'data-player-preset',
            'data-pz-canvas', 'data-cover-intensity',
            'data-cover-style', 'data-switch', 'id']
            .map(k => k === 'id' ? x.id
              : x.getAttribute(k) || '').join('|')
              === focusKey && parts.some(Boolean));
        if (cand) cand.focus({ preventScroll: true });
        el.scrollTop = PZ.restoredScrollY(top,
          el.scrollHeight, el.clientHeight, 0, false);
      }
      viewScrollSettled(el);
    };
    restore();
    requestAnimationFrame(restore);
  }
}
function bindCards(root) {
  /* Placeholder -> capa com fade (25/12): listener global
     em captura, uma vez, cobre card de qualquer fileira. */
  if (!bindCards.imgFade) {
    bindCards.imgFade = true;
    document.addEventListener('load', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG'
          && t.closest && t.closest('.poster-wrap'))
        t.classList.add('loaded');
    }, true);
    document.addEventListener('error', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG'
          && t.closest && t.closest('.poster-wrap'))
        t.classList.add('loaded');
    }, true);
  }
  // So liga o que ainda nao foi ligado: religar tudo a cada leva
  // da rolagem infinita (com localize por card) congelava a tela.
  root.querySelectorAll('.poster-wrap img:not(.loaded)')
    .forEach(img => { if (img.complete && img.naturalWidth)
      img.classList.add('loaded'); });
  root.querySelectorAll('.row.hscroll:not([data-hbound])')
    .forEach(row => bindHScroll(row));
  root.querySelectorAll('.card:not([data-bound])').forEach(c => {
    c.dataset.bound = '1';
    const it = itemByKey[c.dataset.type + '|' + c.dataset.id];
    if (!it) return;
    /* Capa/titulo abrem info/episodios; o play roxo do
       Continuar retoma direto, sem propagar pro card. */
    c.onclick = () => openDetail(it);
    const playBtn = c.querySelector('[data-card-play]');
    if (playBtn) playBtn.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      if (it.continueInfo) resumeContinue(it);
      else openDetail(it);
    };
    /* Traduzir so quando o card chega perto da tela: disparar
       pra centenas de cards fora da tela disputava rede/CPU
       com a rolagem e engasgava a interface. */
    const run = () => localize(it, () => {
      const t = c.querySelector('.t');
      if (t) t.textContent = it.title;
    });
    if (window.IntersectionObserver && !it.ptDone) {
      if (!bindCards.io) bindCards.io = new IntersectionObserver(
        entries => entries.forEach(e => {
          if (!e.isIntersecting) return;
          bindCards.io.unobserve(e.target);
          if (e.target.__localize) e.target.__localize();
        }), { root: $('#view'),
          rootMargin: weakNet().imageRootMargin });
      c.__localize = run;
      bindCards.io.observe(c);
    } else run();
  });
}

/* ---------- sugestoes + rolagem infinita (v2.0.1) ----------
   Gosto no mesmo formato do Android (taste_<perfil>): PC le e
   grava, entao aprender aqui melhora celular/projetor e vice-
   versa. feedSeen garante que nada repete na mesma tela, nem
   rolando pra sempre: cada leva pagina o catalogo (skip) e
   ranqueia por gosto/nota/ano com diversidade de genero. */
const R = window.LilReco;
let feedSeen = new Set(), feedToken = 0, feedLoading = false;
let feedTopics = [], feedTopicAt = 0;
function activeTaste() {
  return R.taste(P.getJson('taste_'
    + window.Profiles.active().id, null));
}
function saveTaste(o) {
  P.set('taste_' + window.Profiles.active().id, o);
}
function recordSongTaste(song, weight, event) {
  if (!P.get('taste_enabled', true)) return;
  saveTaste(R.recordSong(activeTaste(), song, weight, event));
}
function recordVideoTaste(it, weight) {
  if (!P.get('taste_enabled', true) || !it) return;
  saveTaste(R.recordVideo(activeTaste(), it, weight));
}
/* Semente do dia (data + perfil): a home renova todo dia, mas
   fica estavel nas reaberturas do mesmo dia e igual nos
   aparelhos com o mesmo perfil/gosto sincronizado. */
function dayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-'
    + String(x.getMonth() + 1).padStart(2, '0') + '-'
    + String(x.getDate()).padStart(2, '0');
}
function hashStr(str) {
  let h = 2166136261;
  const t = String(str || '');
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function daySeed(salt) {
  let prof = '';
  try { prof = window.Profiles.active().id; } catch (e) {}
  return hashStr(dayKey() + '|' + prof + '|' + (salt || ''));
}
function seededShuffle(arr, salt) {
  const out = (arr || []).slice();
  let seed = daySeed(salt) || 1;
  const rnd = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function dailyRotate(arr, salt) {
  const list = arr || [];
  if (list.length < 2) return list.slice();
  const at = daySeed(salt) % list.length;
  return list.slice(at).concat(list.slice(0, at));
}
function dailySkip(salt, pages) {
  const list = pages && pages.length ? pages : [0];
  return list[daySeed(salt) % list.length];
}
function tasteWeight(map, key) {
  const n = norm(key);
  for (const k of Object.keys(map || {}))
    if (norm(k) === n) return Number(map[k]) || 0;
  return 0;
}
function markSeen(items) {
  (items || []).forEach(it => {
    feedSeen.add(R.itemKey(it)); feedSeen.add(it.id);
  });
  return items;
}
function rankedRow(title, items, limit) {
  const ranked = R.rankItems(items, activeTaste(),
    { seen: feedSeen, limit: limit || 24, explore: true,
      seed: daySeed('row|' + title) });
  /* Infantil: o anti-repeticao entre fileiras nao pode
     deixar a fileira com 1 titulo se a pagina densa trouxe
     mais permitidos; completa com eles (ja filtrados). */
  if (kidsActive() && ranked.length < Math.min(12,
      (items || []).length)) {
    const have = new Set(ranked.map(it => it.type + '|' + it.id));
    (items || []).forEach(it => {
      if (ranked.length >= (limit || 24)) return;
      const key = it.type + '|' + it.id;
      if (!have.has(key) && kidsAllowedItem(it)) {
        have.add(key); ranked.push(it);
      }
    });
  }
  return rowHtml(title, ranked);
}
function ownRow(title, items) {
  markSeen(items);
  return rowHtml(title, items);
}
const FEED_GENRES = ['Action', 'Comedy', 'Drama', 'Horror',
  'Romance', 'Thriller', 'Science Fiction', 'Animation',
  'Crime', 'Fantasy', 'Adventure', 'Mystery', 'Family',
  'Documentary', 'War', 'Western', 'History', 'Music'];
function resetFeed(viewName) {
  feedSeen = new Set();
  feedToken++;
  feedLoading = false;
  const taste = activeTaste();
  const topGenres = R.topKeys(taste.videoGenres, 4)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  // Favoritos na frente; o resto renova de ordem todo dia.
  const restGenres = seededShuffle(FEED_GENRES
    .filter(g => !topGenres.includes(g)), 'feed-genres');
  const genres = topGenres.concat(restGenres);
  feedTopics = [];
  const exploreTopics = [];
  // Genero favorito entra mais vezes no ciclo (sem repetir titulo:
  // cada volta pagina mais fundo no catalogo). O skip inicial
  // gira por dia pra nao comecar sempre na mesma pagina.
  genres.forEach((g, i) => {
    const fav = i < topGenres.length;
    const topic = { type: i % 2 ? 'series' : 'movie',
      spec: 'genre=' + encodeURIComponent(g),
      skip: 50 + dailySkip('feed|' + g, [0, 50, 100]),
      title: (fav ? 'Do seu estilo: ' : 'Mais de ')
        + genrePt(g).toLowerCase() };
    if (fav) {
      feedTopics.push(topic);
      feedTopics.push({ type: i % 2 ? 'movie' : 'series',
        spec: 'genre=' + encodeURIComponent(g),
        skip: 50 + dailySkip('feed2|' + g, [0, 50, 100]),
        title: 'Mais de ' + genrePt(g).toLowerCase() });
    } else exploreTopics.push(topic);
  });
  exploreTopics.push(
    { type: 'movie', spec: '', skip: 100, title: 'Filmes pra descobrir' },
    { type: 'series', spec: '', skip: 100, title: 'Séries pra descobrir' },
    { type: 'series', spec: 'genre=Animation', skip: 100,
      title: 'Animes e animações' });
  feedTopics = feedTopics.concat(
    seededShuffle(exploreTopics, 'feed-topics'));
  feedTopicAt = 0;
  return feedToken;
}
async function loadMoreFeed(el, token, viewName) {
  if (feedLoading || token !== feedToken || view !== viewName)
    return;
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  feedLoading = true;
  sentinel.textContent = 'Carregando mais pra você…';
  try {
    let added = 0, tries = 0;
    while (added < 2 && tries < 6 && token === feedToken
        && view === viewName) {
      tries++;
      const batch = Array.from(
        { length: weakNet().feedRowsPerLoad }, () => {
        const t = feedTopics[feedTopicAt % feedTopics.length];
        feedTopicAt++;
        const job = { ...t };
        t.skip += 50;
        return job;
      });
      const rows = await Promise.all(batch.map(t =>
        catalog(t.type, t.spec, t.skip)));
      if (token !== feedToken || view !== viewName) return;
      rows.forEach((items, i) => {
        const html = rankedRow(batch[i].title, items, 18);
        if (html) {
          sentinel.insertAdjacentHTML('beforebegin', html);
          added++;
        }
      });
      if (added) bindCards(el);
    }
    if (token === feedToken && view === viewName)
      sentinel.textContent = added
        ? 'Continue rolando pra ver mais'
        : 'Você viu tudo por aqui por enquanto.';
  } finally { feedLoading = false; }
}
let feedIo = null;
function armInfiniteFeed(el, token, viewName, host) {
  /* host: secao da home onde as fileiras extras entram
     (ordem personalizada); rolagem continua sendo el. */
  (host || el).insertAdjacentHTML('beforeend',
    '<div id="feed-more" class="loading">Continue rolando '
    + 'pra ver mais</div>');
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (token !== feedToken || view !== viewName || feedLoading)
      return;
    // Cooldown: sem isso, leva rapida + sentinela perto do fim
    // virava loop de carregamento e congelava a rolagem.
    const wait = weakNet().feedCooldownMs
      - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
      if (sentinel.getBoundingClientRect().top
        < window.innerHeight
          + (weakNetOn() ? 300 : 700)) {
      lastLoad = Date.now();
      loadMoreFeed(el, token, viewName);
    }
  };
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  if (feedIo) feedIo.disconnect();
  if (window.IntersectionObserver) {
    feedIo = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) check();
    }, { root: el,
      rootMargin: weakNet().feedRootMargin });
    feedIo.observe(sentinel);
  }
  el.onscroll = onScroll;
  check();
}
async function personalizedRows() {
  const taste = activeTaste();
  const cont = continueEntries();
  const jobs = [];
  const topGenres = R.topKeys(taste.videoGenres, 2)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  // Generos do que esta assistindo/minha lista tambem contam.
  const watchedGenres = [];
  cont.concat(P.getJson('jam_mylist', [])).forEach(o => {
    String(o.extra || '').split(',').forEach(g => {
      const en = R.GENRE_EN[R.parseGenres([g])[0]];
      if (en && !watchedGenres.includes(en)) watchedGenres.push(en);
    });
  });
  const genres = [...new Set(topGenres.concat(watchedGenres))]
    .slice(0, 3);
  genres.forEach((g, i) => {
    jobs.push(() => catalog(i % 2 ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g),
      dailySkip('pers|' + g, [0, 0, 50])));
    jobs.push(() => catalog(i % 2 ? 'movie' : 'series',
      'genre=' + encodeURIComponent(g),
      dailySkip('pers2|' + g, [50, 100, 0])));
  });
  const rows = jobs.length
    ? await runLimited(jobs, weakNet().concurrency) : [];
  const pool = rows.flat();
  let html = '';
  if (pool.length)
    html += rankedRow('Feito pra você', pool, 24);
  // Uma fileira por genero do gosto (mesmas buscas, sem rede
  // extra; o dedupe da tela garante titulos diferentes).
  genres.forEach((g, i) => {
    html += rankedRow('Do seu estilo: '
      + genrePt(g).toLowerCase(),
      (rows[i * 2] || []).concat(rows[i * 2 + 1] || []), 18);
  });
  if (cont.length && genres.length) {
    const last = cont[0];
    const lastGenres = String(last.extra || '').split(',')
      .map(x => R.GENRE_EN[R.parseGenres([x])[0]]).filter(Boolean);
    const g = genres.find(x => lastGenres.includes(x)) || genres[0];
    const similar = await catalog(
      last.type === 'series' ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g),
      dailySkip('because-video', [50, 100, 150]));
    html += rankedRow('Porque você assistiu ' + last.title,
      similar, 18);
  }
  return html;
}

/* ---------- dados da conta (formatos do Android) ---------- */
function myList() {
  const raw = P.getJson('jam_mylist', []);
  return kidsFilterItems((Array.isArray(raw) ? raw : [])
    .filter(o => o && typeof o === 'object')
    .map(o => ptPrepare({
    id: o.id, type: normType(o.kind2), title: o.title,
    origTitle: o.origTitle || o.title, poster: o.image,
    backdrop: o.backdrop, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',').map(s => s.trim())
      .filter(Boolean), year: (String(o.sub || '')
      .match(/(19|20)\d\d/) || [''])[0],
    rating: numOr0(o.rating),
    imdbId: String(o.id).startsWith('tt') ? o.id : '',
  })));
}
function inList(it) {
  return P.getJson('jam_mylist', []).some(x => x.id === it.id);
}
function toggleList(it) {
  let list = P.getJson('jam_mylist', []);
  const had = list.some(x => x.id === it.id);
  list = list.filter(x => x.id !== it.id);
  if (!had) list.unshift(window.LilData.itemJson(Object.assign({},
    it, { kind2: normType(it.type), image: it.poster,
      extra: (it.genres || []).join(', '), origSyn: it.syn })));
  P.set('jam_mylist', list.slice(0, 200));
  if (!had) recordVideoTaste(it, 0.7);
  const sync = traktWatchlistSync(it, !had);
  if (sync === 'sending')
    toast(had ? 'Removendo da Watchlist…'
      : 'Adicionando à Watchlist…');
  else if (sync === 'unidentified')
    toast(had
      ? 'Removido da Minha lista. Esse título não tem '
        + 'identificação pro Trakt.'
      : 'Adicionado à Minha lista. Esse título não tem '
        + 'identificação pro Trakt.');
  else toast(had ? 'Removido da Minha lista'
    : 'Adicionado à Minha lista');
  return !had;
}
function favorites() { return P.getJson('jam_favorites', []); }
function isFavorite(it) { return favorites().includes(it.id); }
function toggleFavorite(it) {
  let fav = favorites().filter(x => x !== it.id);
  const now = fav.length === favorites().length;
  if (now) fav.push(it.id);
  P.set('jam_favorites', fav);
  toast(now ? 'Favoritado' : 'Removido dos favoritos');
  return now;
}
const continueCanonTitle = t => knownTitle(t) || t;
function continueEntries() {
  const prof = window.Profiles.active().id;
  const firstProf = window.Profiles.list()[0].id;
  const raw = P.getJson('jam_continue', []);
  const mine = (Array.isArray(raw) ? raw : [])
    .filter(o => o && typeof o === 'object'
      && (o.profile === prof
        || (!o.profile && prof === firstProf)))
    .map(o => Object.assign({}, o, {
      type: normType(o.type),
      profile: o.profile || prof,
      season: numOr0(o.season), episode: numOr0(o.episode),
      pos: numOr0(o.pos), dur: numOr0(o.dur),
      updatedAt: numOr0(o.updatedAt) }));
  /* Um card por obra: duplicado romaji/pt-BR, perfil vazio
     ou fonte diferente colapsa no mais recente. */
  return window.LilMerge.dedupeContinue(
    mine, continueCanonTitle, 20);
}
/* Watch Next (Bloco 1) sobre o Continuar que ja existia:
   mesmo jam_continue sincronizado, um card por obra,
   isolamento (conta, perfil) do continueEntries. Episodios
   conhecidos vem do cache PT-BR (ptVideos) ou do detalhe
   aberto; sem lista conhecida nao inventa proximo. */
function knownEpisodesFor(id, it) {
  if (it && Array.isArray(it.ptVideos) && it.ptVideos.length)
    return it.ptVideos;
  if (typeof detailItem !== 'undefined' && detailItem
      && detailItem.id === id && detailEps.length)
    return detailEps;
  const c = ptCache['series|' + id];
  return c && Array.isArray(c.videos) && c.videos.length
    ? c.videos : null;
}
function watchNextList(entries) {
  const episodesById = {};
  entries.forEach(o => {
    if (normType(o.type) !== 'series') return;
    const known = knownEpisodesFor(o.id, null);
    if (known) episodesById[o.id] = known;
  });
  return F.watchNext(entries, {
    profileId: window.Profiles.active().id,
    firstProfileId: window.Profiles.list()[0].id,
    episodesById, limit: 15 });
}
function adjustedContinue(entry) {
  if (!entry) return null;
  const w = watchNextList([entry])[0];
  if (!w) return null;
  return Object.assign({}, entry, { season: w.season,
    episode: w.episode, pos: w.pos, dur: w.dur,
    watchNext: w.action, watchNextReason: w.reason });
}
function findContinueFor(it) {
  if (!it) return null;
  const probe = { id: it.id, type: normType(it.type),
    title: it.title, origTitle: it.origTitle || it.title,
    profile: window.Profiles.active().id };
  const found = continueEntries().find(o =>
    window.LilMerge.sameContinueWork(
      o, probe, continueCanonTitle)) || null;
  return adjustedContinue(found);
}
/* Serie concluida/perto do fim sem episodios conhecidos:
   busca a lista (localize prioritario) com teto curto antes
   de desenhar a fileira, pra sugerir o proximo de verdade
   em vez de chutar. Falhou/sem rede: fica a retomada. */
async function resolveWatchNextEpisodes() {
  const need = continueEntries().filter(o =>
    normType(o.type) === 'series' && o.dur > 0 && o.pos > 0
    && (o.pos / o.dur >= F.NEAR_RATIO
      || o.dur - o.pos <= F.NEAR_LEFT_MS)
    && !knownEpisodesFor(o.id, null));
  if (!need.length) return;
  const jobs = need.slice(0, 4).map(o => localize(ptPrepare({
    id: o.id, type: 'series', title: o.title,
    origTitle: o.origTitle || o.title, poster: o.image,
    backdrop: o.backdrop, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',').map(s => s.trim())
      .filter(Boolean), year: '', rating: 0,
    imdbId: String(o.id).startsWith('tt') ? o.id : '',
  }), null, true).catch(() => {}));
  await Promise.race([Promise.all(jobs),
    new Promise(r => setTimeout(r, 2500))]);
}
function resumeContinue(it) {
  const cont = it.continueInfo || findContinueFor(it);
  if (!cont) { openDetail(it); return; }
  /* A posicao do card vai direto pro player: reler o
     Continuar dentro do playTitle (savedProgress) podia
     nao casar a obra de novo (titulo localizado/perfil) e
     o Continuar abria do comeco mesmo com posicao salva.
     Proximo episodio (watchNext 'next') comeca do zero. */
  playTitle(it, numOr0(cont.season), numOr0(cont.episode),
    'dubbed', null, undefined,
    continueResumeSec(cont, numOr0(cont.season),
      numOr0(cont.episode)));
}
function continueItems() {
  return kidsFilterItems(watchNextList(continueEntries())
    .map(w => {
      const o = w.entry;
      const it = ptPrepare({
        id: o.id, type: normType(o.type), title: o.title,
        origTitle: o.origTitle || o.title, poster: o.image,
        backdrop: o.backdrop, syn: o.origSyn || '',
        genres: String(o.extra || '').split(',')
          .map(s => s.trim()).filter(Boolean),
        year: '', rating: 0,
        imdbId: String(o.id).startsWith('tt') ? o.id : '',
        seasonHint: w.season,
        episodeHint: w.episode,
      });
      /* Play retoma (ou abre o proximo); capa abre o detalhe
         como antes. Titulo oficial pt-BR via ptPrepare. */
      it.continueInfo = Object.assign({}, o, {
        season: w.season, episode: w.episode,
        pos: w.pos, dur: w.dur, watchNext: w.action,
        watchNextReason: w.reason });
      return it;
    }));
}
/* Voltar do player nao remonta a home (rolagem/categoria
   ficam onde estavam), entao a fileira do Continuar precisa
   ser redesenhada no lugar logo apos salvar o progresso.
   Sem isto, filme novo so aparecia depois de trocar de tela
   e voltar. Slot ausente = secao oculta na personalizacao
   ou outra tela do Cine: respeita e nao inventa fileira. */
function refreshContinueHome() {
  if (view !== 'cine') return;
  const slot = document.querySelector(
    '[data-home-section="continue"]');
  if (!slot) return;
  const draw = () => {
    if (view !== 'cine' || !slot.isConnected) return;
    const oldRow = slot.querySelector('.row.hscroll');
    const left = oldRow ? oldRow.scrollLeft : 0;
    const cont = continueItems();
    /* Trakt conectado: o Continuar do app sai da home
       (o dele fica no menu Trakt > Historico). */
    slot.innerHTML = cont.length && !(traktReadyNow() && !kidsActive() && traktCache().continue.length)
      ? ownRow('Continuar assistindo', cont) : '';
    bindCards(slot);
    const row = slot.querySelector('.row.hscroll');
    if (row && left) row.scrollLeft = left;
  };
  draw();
  /* Serie perto do fim: resolve o proximo episodio em
     segundo plano e redesenha a mesma fileira, sem esperar
     rede pra mostrar o card que acabou de nascer. */
  resolveWatchNextEpisodes().then(draw).catch(() => {});
}
/* Posicao retomavel de uma entrada do Continuar pra este
   temporada/episodio: proximo episodio e marcador de
   concluido comecam do zero; comecinho abaixo do limiar
   tambem. Quem tem a entrada na mao (card, detalhe) passa
   isto direto ao player em vez de reler a lista. */
function continueResumeSec(cont, season, episode) {
  if (!cont || cont.watchNext === 'next') return 0;
  if (numOr0(cont.season) !== season
      || numOr0(cont.episode) !== episode) return 0;
  if (numOr0(cont.pos) <= F.RESUME_MIN_SEC * 1000) return 0;
  if (numOr0(cont.dur) > 0
      && numOr0(cont.pos) / numOr0(cont.dur) >= F.FINISH_RATIO)
    return 0;
  return numOr0(cont.pos) / 1000;
}
function savedProgress(it, season, episode) {
  const o = findContinueFor(it);
  if (!o || numOr0(o.season) !== season
      || numOr0(o.episode) !== episode) return 0;
  /* Marcador de episodio concluido (proximo desconhecido):
     nao retoma nos creditos, recomeca do inicio. */
  if (o.dur > 0 && o.pos / o.dur >= F.FINISH_RATIO) return 0;
  return o.pos / 1000;
}
function saveContinue(it, season, episode, posSec, durSec) {
  season = numOr0(season); episode = numOr0(episode);
  /* Duracao infinita/desconhecida (HLS sem fim declarado)
     virava dur=null no JSON e a retomada perdia a referencia;
     sem duracao finita nao grava nada. Vale igual conta e
     convidado: jam_continue vive no namespace local da
     identidade (sync.js), convidado nao sincroniza mas
     persiste neste PC. */
  if (!it || !Number.isFinite(durSec) || durSec <= 0
      || !Number.isFinite(posSec) || posSec < 0) return;
  const dur = Math.floor(durSec * 1000);
  const pos = Math.min(dur, Math.floor(posSec * 1000));
  const finished = pos > dur * 0.95;
  /* Trakt opcional deste perfil: progresso/assistido com
     throttle proprio; desligado, nao faz rede nenhuma. */
  traktProgressHook(it, season, episode, posSec, durSec);
  const old = P.getJson('jam_continue', []);
  const list = Array.isArray(old) ? old : [];
  const probe = { id: it.id, type: normType(it.type),
    title: it.title, origTitle: it.origTitle || it.title,
    profile: window.Profiles.active().id };
  const sameWork = o => window.LilMerge.sameContinueWork(
    Object.assign({}, o, {
      profile: o.profile || probe.profile }),
    probe, continueCanonTitle);
  if (finished && normType(it.type) === 'series') {
    /* Watch Next: episodio concluido aponta pro proximo
       conhecido (pos 0); sem proximo conhecido na lista, a
       serie sai como concluida; lista desconhecida guarda
       o marcador pos=dur pra resolver na home sem inventar
       episodio. Formato jam_continue nao muda. */
    const known = knownEpisodesFor(it.id, it);
    const nx = known ? F.nextEpisode(known, season, episode)
      : null;
    if (known && !nx) {
      P.set('jam_continue', window.LilMerge.dedupeContinue(
        list.filter(o => !sameWork(o)),
        continueCanonTitle, 20));
      return;
    }
    const target = nx || { season, episode };
    const already = list.find(o => sameWork(o)
      && numOr0(o.season) === target.season
      && numOr0(o.episode) === target.episode
      && (nx ? numOr0(o.pos) <= 0
        : numOr0(o.dur) > 0
          && numOr0(o.pos) >= numOr0(o.dur) * F.FINISH_RATIO));
    if (already) return;
    const entry = {
      id: it.id, type: 'series', title: it.title,
      image: it.poster, backdrop: it.backdrop || '',
      season: target.season, episode: target.episode,
      profile: probe.profile,
      pos: nx ? 0 : dur, dur: nx ? 0 : dur,
      updatedAt: Date.now(), extra: (it.genres || []).join(', '),
      extra2: '', origTitle: it.origTitle || it.title,
      origSyn: it.syn || '' };
    P.set('jam_continue', window.LilMerge.dedupeContinue(
      [entry].concat(list), continueCanonTitle, 20));
    return;
  }
  if (finished) {
    /* Filme terminou: sai do Continuar (todos os
       duplicados dele). */
    P.set('jam_continue', window.LilMerge.dedupeContinue(
      list.filter(o => !sameWork(o)),
      continueCanonTitle, 20));
    return;
  }
  if (pos <= F.RESUME_MIN_SEC * 1000) {
    /* Comecinho (mesmo limiar da retomada): nao cria card
       novo nem apaga o progresso que ja existia desta obra.
       Antes o limiar era 60s e sair entre 31-60s perdia a
       posicao que o player retomaria. */
    P.set('jam_continue', window.LilMerge.dedupeContinue(
      list, continueCanonTitle, 20));
    return;
  }
  const entry = {
    id: it.id, type: normType(it.type), title: it.title,
    image: it.poster, backdrop: it.backdrop || '',
    season, episode, profile: probe.profile, pos, dur,
    updatedAt: Date.now(), extra: (it.genres || []).join(', '),
    extra2: '', origTitle: it.origTitle || it.title,
    origSyn: it.syn || '' };
  P.set('jam_continue', window.LilMerge.dedupeContinue(
    [entry].concat(list), continueCanonTitle, 20));
}
const likedSongs = () => P.getJson('liked', []);
/* Historico de musica: a lista sincronizada continua sendo
   'history', mas o PC carimba perfil+hora ao tocar e a
   leitura filtra pelo perfil ativo (legado sem perfil so
   no primeiro perfil). Outro perfil nao ve nem apaga o
   historico alheio por aqui. */
const rawHistorySongs = () => {
  const raw = P.getJson('history', []);
  return Array.isArray(raw) ? raw : [];
};
const historySongs = () => {
  const prof = activeProfileId();
  const first = window.Profiles.list()[0].id;
  return rawHistorySongs().filter(x => x
    && (x.profile ? String(x.profile) === prof
      : prof === first));
};
const playlists = () => P.getJson('playlists', {});
function isLiked(s) { return likedSongs().some(x => x.id === s.id); }
function toggleLike(s) {
  let list = likedSongs();
  const had = list.some(x => x.id === s.id);
  list = list.filter(x => x.id !== s.id);
  if (!had) list.unshift(window.LilData.songJson(s));
  P.set('liked', list.slice(0, 500));
  recordSongTaste(s, had ? -2 : 2, had ? 'unlike' : 'like');
  toast(had ? 'Removida das curtidas' : 'Adicionada às curtidas');
  updateMusicUi();
}
function addHistory(s) {
  const prof = activeProfileId();
  const first = window.Profiles.list()[0].id;
  const owner = x => x.profile ? String(x.profile) : first;
  const h = rawHistorySongs()
    .filter(x => !(x.id === s.id && owner(x) === prof));
  h.unshift(Object.assign(window.LilData.songJson(s),
    { profile: prof, at: Date.now() }));
  /* Teto por perfil sem expulsar o historico dos outros. */
  let mine = 0;
  P.set('history', h.filter(x => owner(x) !== prof
    || ++mine <= 30).slice(0, 120));
  recordSmartPlay(s);
}
/* TV ao vivo: historico so neste PC, por perfil, sem URL
   de canal (features.recordTvHistory). */
const tvHistoryKey = () =>
  'pc_tv_history_' + activeProfileId();
function tvHistory() {
  const raw = P.getJson(tvHistoryKey(), []);
  return Array.isArray(raw) ? raw : [];
}
function recordTvHistory(channel) {
  P.set(tvHistoryKey(), F.recordTvHistory(tvHistory(),
    { name: channel && channel.name,
      group: channel && tvGroup(channel),
      source: channel && channel.source,
      logo: channel && channel.logo }, Date.now()));
}
function unifiedHistoryEntries(filter, query) {
  return F.unifiedHistory({
    video: continueEntries(),
    music: rawHistorySongs(),
    tv: tvHistory(),
  }, { profile: activeProfileSafe(),
    profileId: activeProfileId(),
    firstProfileId: window.Profiles.list()[0].id,
    filter, query });
}
/* Limpar um item mexe so na fonte dele e so no perfil
   ativo: video sai do Continuar, musica sai do history,
   TV sai da lista local. */
function clearHistoryEntry(entry) {
  if (!entry) return;
  const prof = activeProfileId();
  const first = window.Profiles.list()[0].id;
  if (entry.kind === 'movie' || entry.kind === 'series') {
    const raw = P.getJson('jam_continue', []);
    P.set('jam_continue', (Array.isArray(raw) ? raw : [])
      .filter(o => !(o && o.id === entry.ref.id
        && (o.profile ? String(o.profile) === prof
          : prof === first))));
  } else if (entry.kind === 'music') {
    P.set('history', rawHistorySongs().filter(x =>
      !(x.id === entry.ref.id
        && (x.profile ? String(x.profile) === prof
          : prof === first))));
  } else if (entry.kind === 'tv') {
    P.set(tvHistoryKey(), tvHistory().filter(x =>
      norm(x.name) + '|' + norm(x.source || '')
        !== norm(entry.ref.name) + '|'
          + norm(entry.ref.source || '')));
  }
}
function clearAllHistory() {
  const prof = activeProfileId();
  const first = window.Profiles.list()[0].id;
  const mine = o => o && (o.profile
    ? String(o.profile) === prof : prof === first);
  const raw = P.getJson('jam_continue', []);
  P.set('jam_continue', (Array.isArray(raw) ? raw : [])
    .filter(o => !mine(o)));
  P.set('history', rawHistorySongs().filter(x => !mine(x)));
  P.del(tvHistoryKey());
}

/* ---------- telas ---------- */
let view = 'cine', heroTimer = 0, heroItems = [], heroIdx = 0;
/* Subtela do Cine (home/categoria/4k/busca): sync nao pode
   fechar categoria nem jogar a rolagem pro topo. */
let cineSub = { kind: 'home', key: '' };
let cineHomeScroll = 0, cineRestoreScroll = -1;
/* Troca de menu pedida pela pessoa: topo da tela nova.
   Refresh interno (perfil trocado, canais atualizados por
   tras) chama com preserve: mesma tela, mesma rolagem,
   mesma categoria aberta. */
function setView(v, opts) {
  const el = $('#view');
  const preserve = !!(opts && opts.preserve && v === view);
  const keepTop = preserve ? el.scrollTop : 0;
  const keepLefts = preserve
    ? [...el.querySelectorAll('.hscroll')]
      .map(x => x.scrollLeft) : [];
  view = v;
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on',
      b.dataset.view === (v === 'history' ? 'library' : v)));
  clearInterval(heroTimer);
  if (typeof feedIo !== 'undefined' && feedIo) feedIo.disconnect();
  el.onscroll = null;
  markViewScrollIntentional(true);
  if (!preserve) el.scrollTop = 0;
  closeSearch();
  if (v === 'cine' && preserve
      && cineSub.kind === 'category') {
    renderCategory(el, cineSub.key, keepTop);
  } else if (v === 'cine' && preserve
      && cineSub.kind === '4k') {
    render4k(el, keepTop);
  } else if (v === 'cine') {
    cineSub = { kind: 'home', key: '' };
    renderCine(el, preserve ? keepTop : -1, keepLefts);
  }
  else if (v === 'trakt') renderTraktPage(el);
  else if (v === 'watchlist') renderWatchlistPage(el);
  else if (v === 'music') renderMusic(el);
  else if (v === 'tv') renderTv(el);
  else if (v === 'library') renderLibrary(el);
  else if (v === 'downloads') renderDownloads(el);
  else if (v === 'history') renderHistory(el);
  else renderSettings(el);
  if (preserve && v !== 'cine') {
    /* Telas que desenham em levas: recoloca a posicao assim
       que houver altura, sem lutar se a pessoa rolar. */
    let tries = 0;
    const put = () => {
      if (view !== v || ++tries > 40) {
        viewScrollSettled(el); return;
      }
      if (Date.now() - viewScroll.userAt < 900
          && el.scrollTop > 2) { viewScrollSettled(el); return; }
      el.scrollTop = keepTop;
      if (Math.abs(el.scrollTop - keepTop) > 2)
        setTimeout(put, 75);
      else viewScrollSettled(el);
    };
    requestAnimationFrame(put);
  }
}
let heroDrawnSig = '';
function drawHero() {
  const box = $('#hero');
  const it = heroItems[heroIdx];
  if (!box || !it) return;
  /* Titulo de adulto nunca desenha no infantil, mesmo se
     uma troca de perfil pegar o destaque no meio. */
  if (!kidsAllowedItem(it)) { box.innerHTML = ''; return; }
  /* Mesmo destaque com mesmo texto nao redesenha: o innerHTML
     repetido (timer + traducao chegando) mudava a altura do
     bloco e empurrava a rolagem de quem estava descendo. */
  const sig = it.type + '|' + it.id + '|' + it.title + '|'
    + (it.syn || '') + '|' + heroIdx + '/' + heroItems.length;
  if (sig === heroDrawnSig && box.querySelector('.info'))
    return;
  /* Traducao do mesmo destaque chegando com foco num botao
     dele: nao troca o DOM debaixo do foco. */
  if (box.contains(document.activeElement)
      && heroDrawnSig.startsWith(it.type + '|' + it.id + '|'))
    return;
  heroDrawnSig = sig;
  itemByKey[it.type + '|' + it.id] = it;
  box.innerHTML = '<img class="bg" decoding="async" src="' + esc(backdropSmall(it.backdrop)) + '" alt="">'
    + '<div class="shade"></div><div class="info">'
    + '<div class="tag">DESTAQUE</div><h1>' + esc(it.title) + '</h1>'
    + '<div class="meta">' + metaLineHtml(it) + '</div>'
    + '<p>' + esc(it.syn) + '</p>'
    + '<button class="btn green" id="hero-play">' + icon('play')
    + 'Assistir</button>'
    + '<button class="btn" id="hero-info">Detalhes</button></div>'
    + '<div class="hero-dots">' + heroItems.map((_, i) =>
      '<span data-i="' + i + '" class="' + (i === heroIdx ? 'on' : '')
      + '"></span>').join('') + '</div>';
  $('#hero-play').onclick = () => openDetail(it, true);
  $('#hero-info').onclick = () => openDetail(it);
  box.querySelectorAll('.hero-dots span').forEach(d =>
    d.onclick = () => { heroIdx = Number(d.dataset.i); drawHero(); });
  const drawnFor = it;
  localize(it, () => {
    if (view === 'cine' && heroItems[heroIdx] === drawnFor)
      drawHero();
  });
}
const CINE_ROWS = [
  ['Filmes em alta', 'movie', ''],
  ['Séries em alta', 'series', ''],
  ['Terror', 'movie', 'genre=Horror'],
  ['Comédia', 'movie', 'genre=Comedy'],
  ['Ação', 'movie', 'genre=Action'],
  ['Romance', 'series', 'genre=Romance'],
  ['Animação', 'series', 'genre=Animation'],
  ['Suspense', 'movie', 'genre=Thriller'],
  ['Ficção científica', 'movie', 'genre=Science Fiction'],
  ['Drama', 'series', 'genre=Drama'],
];
/* Fileiras do Cine ordenadas pelo gosto: genero ouvido sobe,
   nao ouvido desce pra exploracao (nao some). */
function orderedCineRows() {
  if (kidsActive()) return [
    ['Filmes em família', 'movie', 'genre=Family'],
    ['Séries em família', 'series', 'genre=Family'],
    ['Animação', 'series', 'genre=Animation'],
    ['Comédia', 'movie', 'genre=Comedy'],
    ['Filmes em alta', 'movie', ''],
    ['Séries em alta', 'series', ''],
  ];
  const taste = activeTaste();
  const head = CINE_ROWS.slice(0, 2);
  const rest = CINE_ROWS.slice(2).map((r, i) => {
    const m = /genre=(.+)/.exec(r[2] || '');
    const w = m ? tasteWeight(taste.videoGenres,
      genrePt(decodeURIComponent(m[1]))) : 0;
    return { r, i, score: w * 2
      + ((daySeed('cine-row|' + r[0]) % 100) / 100 - 0.5) * 0.2 };
  }).sort((a, b) => b.score - a.score || a.i - b.i)
    .map(x => x.r);
  return head.concat(rest);
}
/* hero_seen: { profiles: { <perfil>: { day, picks, seen } } }.
   Pref generica: sem login fica no aparelho; com login sobe
   pela conta com merge proprio (merge.js mergeHeroSeen: seen
   une por id, picks do dia com desempate deterministico) e o
   outro aparelho reaproveita os picks do dia. A escolha tambem e deterministica
   (semente do dia + gosto sincronizado), entao mesmo abrindo os
   dois aparelhos antes do sync, o destaque tende a ser o mesmo. */
function heroState() {
  let raw = P.getJson('hero_seen', {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    raw = {};
  if (!raw.profiles || typeof raw.profiles !== 'object')
    raw.profiles = {};
  const profId = window.Profiles.active().id;
  let prof = raw.profiles[profId];
  if (!prof || typeof prof !== 'object')
    prof = { day: '', picks: [], seen: {} };
  if (!Array.isArray(prof.picks)) prof.picks = [];
  if (!prof.seen || typeof prof.seen !== 'object'
      || Array.isArray(prof.seen)) prof.seen = {};
  raw.profiles[profId] = prof;
  return { raw, prof };
}
function heroSave(state) {
  const cutoff = Date.now() - 30 * 86400000;
  Object.keys(state.prof.seen).forEach(id => {
    if (!(Number(state.prof.seen[id]) >= cutoff))
      delete state.prof.seen[id];
  });
  const ids = Object.keys(state.prof.seen)
    .sort((a, b) => state.prof.seen[b] - state.prof.seen[a]);
  ids.slice(400).forEach(id => delete state.prof.seen[id]);
  P.set('hero_seen', state.raw);
}
function heroPickItem(it) {
  return { id: it.id, type: it.type, title: it.title,
    origTitle: it.origTitle || it.title, poster: it.poster,
    backdrop: it.backdrop, syn: it.syn || '',
    genres: it.genres || [], year: it.year || '',
    rating: it.rating || 0, imdbId: it.imdbId || '',
    ageRating: it.ageRating || '' };
}
/* Pool do destaque: o que esta em alta de verdade nas fontes do
   app (top do catalogo = popularidade, filmes e series, pagina
   1 e 2) + generos do gosto. Pontuacao prioriza posicao no top
   (em alta), lancamento recente (ano atual/anterior) e boa
   nota; gosto entra como empurrao, nao como dono do destaque.
   Nao ha fonte de bilheteria/estreia de streaming no app: titulo
   futuro (ano > atual) fica fora, e recente sem nota perde
   forca ate ter avaliacao. */
async function pickHeroItems(extraItems) {
  const state = heroState();
  const today = dayKey();
  const stored = kidsFilterItems(state.prof.picks
    .filter(x => x && x.id && x.backdrop)
    .map(x => ptPrepare(Object.assign({}, x))));
  if (state.prof.day === today && stored.length >= 3) {
    let dirty = false;
    stored.forEach(it => {
      if (!state.prof.seen[it.id]) {
        state.prof.seen[it.id] = Date.now(); dirty = true;
      }
    });
    if (dirty) heroSave(state);
    return stored.slice(0, 6);
  }
  const taste = activeTaste();
  const favGenres = R.topKeys(taste.videoGenres, 2)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  const jobs = [
    catalog('movie', '', 0).then(x => [x, 1]),
    catalog('series', '', 0).then(x => [x, 1]),
    catalog('movie', '', 50).then(x => [x, 0.55]),
    catalog('series', '', 50).then(x => [x, 0.55]),
  ];
  if (kidsActive()) {
    /* Destaque infantil sai de Familia/Kids denso, nao do
       gosto adulto nem de uma pagina so do top. */
    jobs.push(catalogDense('movie', 'genre=Family', 0, 18)
      .then(x => [x, 0.9]));
    jobs.push(catalogDense('series', 'genre=Family', 0, 18)
      .then(x => [x, 0.9]));
  } else {
    favGenres.forEach((g, i) => jobs.push(
      catalog(i % 2 ? 'series' : 'movie',
        'genre=' + encodeURIComponent(g), 0)
        .then(x => [x, 0.7])));
  }
  let sources = [];
  try { sources = await Promise.all(jobs); } catch (e) {}
  sources.push([extraItems || [], 0.4]);
  const nowYear = new Date().getFullYear();
  const pool = new Map();
  sources.forEach(([items, weight]) => {
    (items || []).forEach((it, pos) => {
      if (!it || !it.id || !it.backdrop) return;
      if (!kidsAllowedItem(it)) return;
      const year = parseInt(it.year, 10) || 0;
      if (year > nowYear) return; // ainda nao lancou
      let score = weight * 2 + Math.max(0, 1.2 - pos * 0.02);
      const age = year ? nowYear - year : 99;
      score += age === 0 ? 1.6 : age === 1 ? 1.2
        : age === 2 ? 0.7 : age === 3 ? 0.35
        : age <= 5 ? 0.15 : 0;
      if (it.rating >= 7) score += (it.rating - 6.5) * 0.45;
      else if (it.rating > 0 && it.rating < 5.5) score -= 0.6;
      else if (!it.rating) score -= 0.5;
      if (it.backdrop === it.poster) score -= 0.4;
      score += 1.1 * R.scoreVideo(taste, it);
      // Jitter alinhado com o Android: mesma formula
      // data|perfil|hero|id (FNV-1a % 1000), mesmo empurrao
      // nos dois aparelhos pro mesmo titulo no mesmo dia.
      score += ((hashStr(today + '|'
          + window.Profiles.active().id + '|hero|' + it.id)
          % 1000) / 1000 - 0.5) * 0.5;
      const old = pool.get(it.id);
      if (!old || score > old.score) pool.set(it.id, { it, score });
    });
  });
  const all = [...pool.values()]
    .sort((a, b) => b.score - a.score);
  if (!all.length) return stored.slice(0, 6); // sem rede: ontem
  const cutoff = Date.now() - 30 * 86400000;
  const fresh = all.filter(x =>
    !(Number(state.prof.seen[x.it.id]) >= cutoff));
  // Pool fresco curto: recicla o destaque mais antigo da janela,
  // nunca o de ontem se houver alternativa.
  const recycled = all.filter(x => !fresh.includes(x))
    .sort((a, b) => (Number(state.prof.seen[a.it.id]) || 0)
      - (Number(state.prof.seen[b.it.id]) || 0));
  // Reciclado so entra se faltar fresco, e o mais antigo primeiro.
  const ranked = fresh.concat(recycled.map(x => ({ it: x.it,
    score: -100 + (Date.now()
      - (Number(state.prof.seen[x.it.id]) || 0)) / 86400000 })));
  const picked = [], genreCount = {};
  const take = type => {
    let best = null, bestScore = -Infinity;
    ranked.forEach(x => {
      if (picked.includes(x)) return;
      if (type && x.it.type !== type) return;
      let v = x.score;
      (x.it.genres || []).forEach(g =>
        { v -= (genreCount[g] || 0) * 0.25; });
      if (v > bestScore) { bestScore = v; best = x; }
    });
    if (!best) return false;
    picked.push(best);
    (best.it.genres || []).forEach(g =>
      { genreCount[g] = (genreCount[g] || 0) + 1; });
    return true;
  };
  // Filme e serie em alta no mesmo destaque (4 + 2 quando der).
  ['movie', 'series', 'movie', 'movie', 'series', 'movie']
    .forEach(t => { if (!take(t)) take(null); });
  const items = picked.map(x => x.it);
  if (items.length) {
    state.prof.day = today;
    state.prof.picks = items.map(heroPickItem);
    items.forEach(it => { state.prof.seen[it.id] = Date.now(); });
    heroSave(state);
  }
  return items;
}
/* Secoes/fileiras da home do Cine na ordem padrao de hoje.
   Infantil so recebe secao permitida: sem personalizado
   (titulo do "porque assistiu" pode ser de adulto), sem
   dorama/c-drama e sem rolagem infinita de genero livre;
   o conteudo de cada fileira ja passa pelo filtro kids. */
function homeSections(cineRows) {
  const rowId = title => 'row:' + norm(title)
    .replace(/ /g, '-');
  const rows = cineRows.map(r => ({
    id: rowId(r[0]), label: r[0], row: r }));
  if (kidsActive()) {
    return [{ id: 'hero', label: 'Destaque' },
      { id: 'continue', label: 'Continuar assistindo' },
      { id: 'shortcuts', label: 'Atalhos fixados' }]
      .concat(rows)
      .concat([{ id: 'mylist', label: 'Minha lista' }]);
  }
  return [{ id: 'hero', label: 'Destaque' },
    { id: 'continue', label: 'Continuar assistindo' },
    { id: 'shortcuts', label: 'Atalhos fixados' },
    { id: 'personal', label: 'Feito pra você' }]
    .concat(rows.slice(0, 4))
    .concat([{ id: 'row:doramas', label: 'Doramas e K-dramas' },
      { id: 'row:c-dramas', label: 'C-dramas' }])
    .concat(rows.slice(4))
    .concat([{ id: 'mylist', label: 'Minha lista' },
      { id: 'discover', label: 'Mais pra descobrir' }]);
}
function homeLayoutNow(cineRows) {
  const sections = homeSections(cineRows || orderedCineRows());
  const layout = F.resolveHomeLayout(homeLayoutStored(),
    sections.map(x => x.id), { kids: kidsActive() });
  return { sections, layout };
}
/* Editor da home: subir/descer, mostrar/ocultar e fixar
   atalho, tudo por botao (teclado e mouse). Depois de cada
   mudanca o foco volta pro mesmo controle. */
function homeEditorModal() {
  const { sections, layout } = homeLayoutNow();
  const labelOf = id => {
    const sec = sections.find(x => x.id === id);
    return sec ? sec.label : id;
  };
  let order = layout.order.slice();
  let hidden = layout.hidden.slice();
  let pinned = layout.pinned.slice();
  const available = sections.map(x => x.id);
  const persist = () => saveHomeLayout(
    F.mergeHomeLayout(homeLayoutStored(),
      { order, hidden, pinned }, available));
  const draw = focusKey => {
    const shortcutIds = kidsActive()
      ? F.HOME_SHORTCUTS_KIDS : F.HOME_SHORTCUT_IDS;
    openModal('<div class="set-scope">'
      + '<div class="set-eyebrow">Lil Hub</div>'
      + '<h1 class="set-modal-title">Personalizar início</h1>'
      + '<p class="sub set-modal-sub">Ordem e '
      + 'visibilidade das seções deste perfil neste PC. '
      + (kidsActive()
        ? 'No perfil infantil só entram seções permitidas.'
        : 'Ocultar uma fileira também evita buscar ela.')
      + '</p><h4 class="set-sub">Seções e fileiras</h4>'
      + '<div class="home-edit-list">'
      + order.map((id, i) =>
          '<div class="home-edit-row'
          + (hidden.includes(id) ? ' off' : '') + '">'
          + '<span class="grow">' + esc(labelOf(id))
          + '</span>'
          + '<button class="round-btn" data-home-up="'
          + esc(id) + '" data-focus-key="up:' + esc(id)
          + '" title="Subir" aria-label="Subir '
          + esc(labelOf(id)) + '"' + (i === 0 ? ' disabled' : '')
          + '>' + icon('back') + '</button>'
          + '<button class="round-btn home-down" '
          + 'data-home-down="' + esc(id)
          + '" data-focus-key="down:' + esc(id)
          + '" title="Descer" aria-label="Descer '
          + esc(labelOf(id)) + '"'
          + (i === order.length - 1 ? ' disabled' : '')
          + '>' + icon('back') + '</button>'
          + '<button class="btn home-eye" data-home-eye="'
          + esc(id) + '" data-focus-key="eye:' + esc(id)
          + '">' + (hidden.includes(id)
            ? 'Mostrar' : 'Ocultar') + '</button></div>')
        .join('')
      + '</div><h4 class="set-sub">Atalhos fixados</h4>'
      + '<div class="home-edit-list">'
      + shortcutIds.map(id => {
          const def = HOME_SHORTCUTS.find(x => x[0] === id);
          const at = pinned.indexOf(id);
          return '<div class="home-edit-row'
            + (at < 0 ? ' off' : '') + '">'
            + '<span class="grow">' + esc(def ? def[1] : id)
            + '</span>'
            + (at >= 0
              ? '<button class="round-btn" data-pin-up="'
                + esc(id) + '" data-focus-key="pinup:'
                + esc(id) + '" title="Subir atalho" '
                + 'aria-label="Subir atalho '
                + esc(def ? def[1] : id) + '"'
                + (at === 0 ? ' disabled' : '') + '>'
                + icon('back') + '</button>'
                + '<button class="round-btn home-down" '
                + 'data-pin-down="' + esc(id)
                + '" data-focus-key="pindown:' + esc(id)
                + '" title="Descer atalho" '
                + 'aria-label="Descer atalho '
                + esc(def ? def[1] : id) + '"'
                + (at === pinned.length - 1
                  ? ' disabled' : '') + '>'
                + icon('back') + '</button>' : '')
            + '<button class="btn home-eye" data-pin="'
            + esc(id) + '" data-focus-key="pin:' + esc(id)
            + '">' + (at >= 0 ? 'Desafixar' : 'Fixar')
            + '</button></div>';
        }).join('')
      + '</div><div class="home-edit-foot">'
      + '<button class="btn" id="home-reset" '
      + 'data-focus-key="reset">Restaurar padrão</button>'
      + '<button class="btn green" id="home-done">Pronto'
      + '</button></div></div>', true);
    const modal = $('#modal');
    const again = key => { persist(); draw(key); };
    modal.querySelectorAll('[data-home-up]').forEach(b => {
      b.onclick = () => {
        order = F.moveHomeItem(order, b.dataset.homeUp, -1);
        again(b.dataset.focusKey);
      };
    });
    modal.querySelectorAll('[data-home-down]').forEach(b => {
      b.onclick = () => {
        order = F.moveHomeItem(order, b.dataset.homeDown, 1);
        again(b.dataset.focusKey);
      };
    });
    modal.querySelectorAll('[data-home-eye]').forEach(b => {
      b.onclick = () => {
        hidden = F.toggleHomeHidden(hidden, b.dataset.homeEye);
        again(b.dataset.focusKey);
      };
    });
    modal.querySelectorAll('[data-pin]').forEach(b => {
      b.onclick = () => {
        pinned = F.toggleHomePinned(pinned, b.dataset.pin,
          kidsActive());
        again(b.dataset.focusKey);
      };
    });
    modal.querySelectorAll('[data-pin-up]').forEach(b => {
      b.onclick = () => {
        pinned = F.moveHomeItem(pinned, b.dataset.pinUp, -1);
        again(b.dataset.focusKey);
      };
    });
    modal.querySelectorAll('[data-pin-down]').forEach(b => {
      b.onclick = () => {
        pinned = F.moveHomeItem(pinned, b.dataset.pinDown, 1);
        again(b.dataset.focusKey);
      };
    });
    /* Setas com Alt movem a secao sem sair do teclado. */
    modal.onkeydown = e => {
      if (!e.altKey
          || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown'))
        return;
      const key = document.activeElement
        && document.activeElement.dataset
        ? document.activeElement.dataset.focusKey : '';
      const id = String(key || '').split(':').slice(1)
        .join(':');
      if (!order.includes(id)) return;
      e.preventDefault();
      order = F.moveHomeItem(order, id,
        e.key === 'ArrowUp' ? -1 : 1);
      again(key);
    };
    $('#home-reset').onclick = () => {
      P.del('pc_home_layout_' + activeProfileId());
      const fresh = homeLayoutNow();
      order = fresh.layout.order.slice();
      hidden = fresh.layout.hidden.slice();
      pinned = fresh.layout.pinned.slice();
      draw('reset');
      toast('Início de volta ao padrão deste perfil.');
    };
    $('#home-done').onclick = () => {
      persist();
      closeModal();
      if (view === 'cine') setView('cine');
    };
    if (focusKey) {
      const target = modal.querySelector(
        '[data-focus-key="' + CSS.escape(focusKey) + '"]');
      if (target && !target.disabled) target.focus();
      else {
        const done = $('#home-done');
        if (done) done.focus();
      }
    }
  };
  draw();
}
async function renderCine(el, restoreTop, keepLefts) {
  const token = resetFeed('cine');
  markViewScrollIntentional(true);
  heroDrawnSig = '';
  const restore = restoreTop != null && restoreTop >= 0
    ? restoreTop : cineRestoreScroll;
  cineRestoreScroll = -1;
  const cineRows = orderedCineRows();
  const { sections, layout } = homeLayoutNow(cineRows);
  const visible = new Set(layout.visible);
  const sectionById = {};
  sections.forEach(x => { sectionById[x.id] = x; });
  /* Placeholders na ordem do perfil: cada leva preenche a
     sua secao sem empurrar as outras de lugar. */
  el.innerHTML = homeGreetingHtml('O que vamos assistir hoje?')
    + '<div class="chips-wrap">'
    + '<div class="chips-scroll-wrap hscroll-wrap">'
    + hscrollArrowsHtml('categorias')
    + '<div class="chips cine-cats hscroll" tabindex="0" '
    + 'aria-label="Categorias do Lil Cine">'
    + (kidsActive()
      ? ['Animação', 'Comédia', '4K']
      : ['4K', 'Dorama', 'Anime', 'Terror', 'Comédia', 'Ação',
         'Romance', 'Suspense', 'Drama', 'Animação'])
      .map(c => '<button class="chip' + (c === '4K' ? ' chip4k' : '')
        + '">' + c + '</button>').join('')
    + '</div></div>'
    + '<button class="btn home-customize" '
    + 'id="home-customize" title="Personalizar início" '
    + 'aria-label="Personalizar início">'
    + icon('sliders') + '<span>Personalizar</span></button>'
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div>'
    + (layout.visible.includes('hero') ? ''
        : '<div id="cine-trakt"></div>')
    + layout.visible.map(id =>
        '<div data-home-section="' + esc(id) + '">'
        + (id === 'hero'
          ? '<div class="hero" id="hero"></div>' : '')
        + '</div>'
        /* Recomendacoes depois do destaque; em seguida a
           biblioteca padrao do app, como sempre. */
        + (id === 'hero'
          ? '<div id="cine-trakt"></div>' : '')).join('')
    + '<div id="archive-classics"></div><div id="archive-cartoons"></div>'
    + '<div id="home-error"></div>'
    + '<div class="loading">Carregando…</div>';
  bindHScroll(el.querySelector('.cine-cats'));
  traktCineHome(el, token);
  const customize = el.querySelector('#home-customize');
  if (customize) customize.onclick = homeEditorModal;
  const slot = id => el.querySelector(
    '[data-home-section="' + CSS.escape(id) + '"]');
  const putBack = () => {
    if (restore < 0) return;
    el.scrollTop = restore;
    if (keepLefts) el.querySelectorAll('.hscroll')
      .forEach((x, i) => { if (keepLefts[i]) x.scrollLeft = keepLefts[i]; });
  };
  el.querySelectorAll('.chip').forEach(c =>
    c.onclick = () => {
      const label = c.textContent.trim();
      if (label === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(label)])
        renderCategory(el, CAT_LABEL_KEY[norm(label)]);
      else runSearch(label, true);
    });
  if (visible.has('shortcuts') && slot('shortcuts')) {
    slot('shortcuts').innerHTML =
      homeShortcutsHtml(layout.pinned);
    bindHomeShortcuts(slot('shortcuts'));
  }
  const rowSkip = r => dailySkip('cine-skip|' + r[0],
    r[2] ? [0, 50, 100, 50] : [0, 0, 0, 50]);
  /* Primeira leva segue a ordem do perfil: fileira que a
     pessoa subiu carrega primeiro. */
  const rowSections = sections.filter(x => x.row
    && visible.has(x.id))
    .sort((a, b) => layout.order.indexOf(a.id)
      - layout.order.indexOf(b.id));
  const firstRows = rowSections.slice(0, 4);
  const restRows = rowSections.slice(4);
  const rows = await runLimited(firstRows.map(sec =>
    () => catalogDense(sec.row[1], sec.row[2],
      rowSkip(sec.row), 18)),
    weakNet().concurrency);
  if (view !== 'cine' || token !== feedToken) return;
  heroItems = visible.has('hero')
    ? await pickHeroItems(rows.flat()) : [];
  if (view !== 'cine' || token !== feedToken) return;
  heroIdx = 0;
  markSeen(heroItems);
  if (visible.has('hero')) {
    drawHero();
    heroTimer = setInterval(() => {
      if (view !== 'cine' || !heroItems.length
          || document.hidden) return;
      const box = $('#hero');
      if (!box || el.scrollTop > box.offsetTop + box.offsetHeight)
        return;
      if (box.contains(document.activeElement)) return;
      heroIdx = (heroIdx + 1) % heroItems.length;
      drawHero();
    }, 12000);
  }
  const loading = el.querySelector('.loading');
  if (loading) loading.remove();
  await resolveWatchNextEpisodes();
  if (view !== 'cine' || token !== feedToken) return;
  const cont = continueItems();
  const mine = myList();
  if (mine.length) markSeen(mine);
  if (visible.has('hero') && !heroItems.length) {
    const heroBox = el.querySelector('#hero');
    if (heroBox) heroBox.style.display = 'none';
  }
  if (!layout.visible.length) {
    const err = el.querySelector('#home-error');
    if (err) err.innerHTML = '<div class="mempty">'
      + '<b>Tudo oculto neste perfil</b>'
      + '<p>Você ocultou todas as seções do início. '
      + 'Use Personalizar pra mostrar de novo ou restaurar '
      + 'o padrão.</p></div>';
  } else if (!rows.flat().length && !heroItems.length
      && !cont.length
      && (visible.has('hero') || rowSections.length)) {
    const err = el.querySelector('#home-error');
    if (err) {
      err.innerHTML = '<div class="mempty">'
        + '<b>Não carregou agora</b>'
        + '<p>Confira a internet e tente de novo. Sua lista e '
        + 'seu progresso continuam salvos.</p>'
        + '<button class="btn green" id="cine-retry">'
        + 'Tentar de novo</button></div>';
      const rb = el.querySelector('#cine-retry');
      if (rb) rb.onclick = () => renderCine(el);
    }
  }
  if (visible.has('continue') && slot('continue')
      && cont.length && !(traktReadyNow() && !kidsActive()
        && traktCache().continue.length))
    slot('continue').innerHTML =
      ownRow('Continuar assistindo', cont);
  if (visible.has('mylist') && slot('mylist')
      && mine.length)
    slot('mylist').innerHTML = rowHtml('Minha lista', mine);
  bindCards(el);
  putBack();
  /* Segunda leva so busca o que esta visivel: fileira
     oculta nao gasta rede. Ranking na ordem de sempre
     (personalizado primeiro) pra nao repetir titulo. */
  const [personal, dor, cdr, rest] = await Promise.all([
    visible.has('personal')
      ? personalizedRows() : Promise.resolve(''),
    visible.has('row:doramas')
      ? curatedRow(DATA.doramas) : Promise.resolve([]),
    visible.has('row:c-dramas')
      ? curatedRow(DATA.cdramas) : Promise.resolve([]),
    runLimited(restRows.map(sec =>
      () => catalogDense(sec.row[1], sec.row[2],
        rowSkip(sec.row), 18)), weakNet().concurrency)]);
  if (view !== 'cine' || token !== feedToken) return;
  if (visible.has('personal') && slot('personal'))
    slot('personal').innerHTML = personal;
  firstRows.forEach((sec, i) => {
    if (slot(sec.id))
      slot(sec.id).innerHTML =
        rankedRow(sec.row[0], rows[i] || [], 24);
  });
  if (visible.has('row:doramas') && slot('row:doramas'))
    slot('row:doramas').innerHTML = rankedRow(
      'Doramas e K-dramas', seededShuffle(dor, 'doramas'), 24);
  if (visible.has('row:c-dramas') && slot('row:c-dramas'))
    slot('row:c-dramas').innerHTML = rankedRow(
      'C-dramas', seededShuffle(cdr, 'cdramas'), 24);
  restRows.forEach((sec, i) => {
    if (slot(sec.id))
      slot(sec.id).innerHTML =
        rankedRow(sec.row[0], rest[i] || [], 24);
  });
  bindCards(el);
  putBack();
  Promise.all([
    archiveRowPc('Clássicos e Desenhos Antigos',
      F.ARCHIVE_CLASSICS_QUERY, 'Clássico'),
    archiveRowPc('Desenhos antigos (Prelinger)',
      F.ARCHIVE_CARTOONS_QUERY, 'Desenho antigo')]).then(([a,b]) => {
    if (view !== 'cine' || token !== feedToken) return;
    const ca = el.querySelector('#archive-classics');
    const cb = el.querySelector('#archive-cartoons');
    if (ca) ca.innerHTML = a;
    if (cb) cb.innerHTML = b;
    bindCards(el);
  });
  if (visible.has('discover') && slot('discover'))
    armInfiniteFeed(el, token, 'cine', slot('discover'));
  viewScrollSettled(el);
}
function renderLibrary(el) {
  const kids = kidsActive();
  const liked = kids ? [] : likedSongs();
  const pls = kids ? {} : playlists(), mine = myList();
  const favIds = favorites();
  const cols = collectionsNow();
  const stats = statsSummaryNow();
  const card = (go, bg, title, sub) =>
    '<button class="lib-card" data-go="' + go + '" '
    + 'style="background:linear-gradient(135deg,' + bg + ')">'
    + '<b>' + esc(title) + '</b><span>' + esc(sub)
    + '</span></button>';
  el.innerHTML = '<div class="view-head"><h2 class="sec">Biblioteca</h2>'
    + searchBtn('library', 'Buscar') + '</div>'
    + '<div id="lib-trakt"></div>'
    + '<div class="lib-grid">'
    /* Infantil: musica sem classificacao nao aparece nem
       como card (curtidas/playlists ficam pro adulto). */
    + (kids ? '' : card('liked', '#450af5,#8e8ee5',
        'Curtidas', liked.length + ' músicas')
      + card('playlists', '#0e5c36,#1ed760',
        'Minhas playlists',
        Object.keys(pls).length + ' playlists'))
    + card('collections', '#6d28d9,#db2777', 'Coleções',
      cols.length + ' coleção(ões) deste perfil')
    + card('stats', '#0f766e,#22c55e', 'Estatísticas',
      fmtDurSec(stats.totalSec) + ' neste perfil neste PC')
    + card('history', '#7a2c0e,#f59e0b', 'Histórico',
      unifiedHistoryEntries('all', '').length
        + ' itens neste perfil')
    + card('mylist', '#123a6d,#3b82f6', 'Minha lista',
      mine.length + ' filmes e séries')
    + '</div><div id="lib-out"></div>';
  const out = $('#lib-out');
  const showSongs = (title, songs, empty) => {
    out.innerHTML = '<h2 class="sec">' + esc(title) + '</h2>'
      + (songs.length ? songs.map((s, i) => songRow(s, i)).join('')
        : '<p class="muted">' + esc(empty) + '</p>');
    bindSongs(out, songs);
  };
  const showPlaylists = () => {
    const names = Object.keys(pls);
    out.innerHTML = '<h2 class="sec">Minhas playlists</h2>'
      + '<div class="lib-actions">'
      + '<button class="btn green" id="pl-import-yt">'
      + 'Importar do YouTube</button>'
      + '<button class="btn" id="pl-import">'
      + 'Importar playlist</button>'
      + '<button class="btn green" id="pl-new">'
      + '+ Nova playlist</button></div>'
      + importedPlaylistsHtml()
      + '<div style="height:16px"></div>'
      + (names.length ? names.map(n =>
        '<div class="dl-row" data-pl="' + esc(n) + '">'
        + '<div class="grow"><div class="t">' + esc(n) + '</div>'
        + '<div class="s">' + pls[n].length + ' músicas</div></div>'
        + '<button class="round-btn" data-act="play" title="Tocar">'
        + icon('play') + '</button>'
        + '<button class="round-btn" data-act="del" title="Apagar">'
        + icon('trash') + '</button></div>').join('')
        : '<p class="muted">Nenhuma playlist ainda.</p>');
    $('#pl-new').onclick = () => promptModal('Nova playlist',
      'Nome da playlist', name => {
        const all = playlists();
        if (all[name]) { toast('Já existe uma playlist com esse nome.'); return; }
        all[name] = [];
        P.set('playlists', all);
        rerenderPreservingScroll(el, () => renderLibrary(el));
      });
    const plYt = $('#pl-import-yt');
    if (plYt) plYt.onclick = () => importYoutubeModal();
    const plImp = $('#pl-import');
    if (plImp) plImp.onclick = () => importPlaylistModal();
    bindImportedPlaylists($('#m-imported'), () =>
      rerenderPreservingScroll(el, () => renderLibrary(el)));
    out.querySelectorAll('[data-pl]').forEach(row => {
      const name = row.dataset.pl;
      row.querySelector('[data-act=play]').onclick = () => {
        const songs = playlists()[name] || [];
        if (songs.length) playQueue(songs, 0, 'ordered');
      };
      row.querySelector('[data-act=del]').onclick = () => {
        const all = playlists();
        delete all[name];
        P.set('playlists', all);
        rerenderPreservingScroll(el, () => renderLibrary(el));
      };
      row.onclick = e => {
        if (e.target.closest('button')) return;
        showSongs(name, playlists()[name] || [],
          'Playlist vazia. Adicione músicas pelo menu de cada uma.');
      };
    });
  };
  const showMyList = () => {
    const items = myList();
    out.innerHTML = '<h2 class="sec">Minha lista</h2>'
      + (items.length ? '<div class="grid">'
        + items.map(cardHtml).join('') + '</div>'
        : '<p class="muted">Nada por aqui ainda.</p>');
    items.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    bindCards(out);
  };
  const kindLabel = k => k === 'music' ? 'Música'
    : k === 'series' ? 'Série' : 'Filme';
  const showCollection = id => {
    const col = collectionsNow().find(c => c.id === id);
    if (!col) { showCollections(); return; }
    out.innerHTML = '<h2 class="sec">' + esc(col.name) + '</h2>'
      + '<p class="muted">Coleção deste perfil neste PC · '
      + col.items.length + ' item(ns)'
      + (kids ? ' · só o permitido no infantil' : '')
      + '</p><div class="lib-actions">'
      + '<button class="btn" id="col-rename">Renomear</button>'
      + '<button class="btn" id="col-share">'
      + 'Compartilhar</button>'
      + '<button class="btn" id="col-del">Apagar coleção</button>'
      + '<button class="btn" id="col-back">Voltar</button></div>'
      + (col.items.length ? col.items.map((it, i) =>
        '<div class="dl-row" data-i="' + i + '">'
        + (it.image
          ? '<img loading="lazy" decoding="async" src="'
            + esc(posterSmall(it.image)) + '" alt="" '
            + 'class="js-remove-on-error">'
          : '<div class="chan-noimg">'
            + esc(it.title.slice(0, 1).toUpperCase())
            + '</div>')
        + '<div class="grow"><div class="t">' + esc(it.title)
        + '</div><div class="s">' + kindLabel(it.kind)
        + (it.subtitle ? ' · ' + esc(it.subtitle) : '')
        + (it.year && it.subtitle !== it.year
          ? ' · ' + esc(it.year) : '') + '</div></div>'
        + '<button class="round-btn" data-act="open" '
        + 'title="Abrir">' + icon('play') + '</button>'
        + '<button class="round-btn" data-act="share" '
        + 'title="Compartilhar">' + icon('share') + '</button>'
        + '<button class="round-btn" data-act="del" '
        + 'title="Tirar da coleção">' + icon('trash')
        + '</button></div>').join('')
        : '<p class="muted">Coleção vazia. Adicione pelo '
          + 'detalhe do título ou pelo menu da música.</p>');
    $('#col-back').onclick = showCollections;
    $('#col-share').onclick = () => sharePayload({
      kind: 'collection', name: col.name, items: col.items });
    $('#col-rename').onclick = () =>
      promptModal('Renomear coleção', 'Novo nome', name => {
        const out2 = F.collectionRename(
          collectionsStored(), col.id, name,
          { profile: activeProfileSafe() });
        if (!out2.ok) {
          toast(out2.error === 'duplicate'
            ? 'Já existe uma coleção com esse nome.'
            : 'Dá um nome pra coleção.');
          return;
        }
        saveCollections(out2.list);
        rerenderPreservingScroll(el, () => {
          renderLibrary(el); showCollection(col.id);
        });
      });
    $('#col-del').onclick = () => confirmModal(
      'Apagar a coleção?',
      '"' + col.name + '" sai deste perfil neste PC. '
        + 'Os títulos e músicas continuam no app.',
      'Apagar', () => {
        saveCollections(F.collectionDelete(
          collectionsStored(), col.id,
          { profile: activeProfileSafe() }).list);
        rerenderPreservingScroll(el, () => {
          renderLibrary(el); showCollections();
        });
      });
    out.querySelectorAll('.dl-row').forEach(row => {
      const it = col.items[Number(row.dataset.i)];
      if (!it) return;
      const open = () => {
        if (it.kind === 'music') {
          if (kidsActive()) { kidsBlock(); return; }
          playQueue([{ id: it.id, title: it.title,
            artist: it.artist || it.subtitle,
            album: it.album || '', image: it.image }],
            0, 'ordered');
          return;
        }
        const item = ptPrepare({ id: it.id, type: it.kind,
          title: it.title, origTitle: it.title,
          poster: it.image, backdrop: it.image, syn: '',
          genres: it.genres || [], year: it.year || '',
          rating: 0, ageRating: it.ageRating || '',
          imdbId: it.imdbId || '' });
        if (!kidsAllowedItem(item)) { kidsBlock(); return; }
        openDetail(item);
      };
      row.querySelector('[data-act=open]').onclick = open;
      row.onclick = e => {
        if (!e.target.closest('button')) open();
      };
      row.querySelector('[data-act=share]').onclick = () =>
        sharePayload(it.kind === 'music'
          ? { kind: 'music', title: it.title,
              artist: it.artist, album: it.album }
          : { kind: it.kind, title: it.title,
              year: it.year,
              genres: (it.genres || []).map(genrePt),
              imdbId: it.imdbId });
      row.querySelector('[data-act=del]').onclick = () => {
        saveCollections(F.collectionRemoveItem(
          collectionsStored(), col.id, it.kind, it.id).list);
        toast('Tirado da coleção.');
        showCollection(col.id);
      };
    });
  };
  const showCollections = () => {
    const list = collectionsNow();
    out.innerHTML = '<h2 class="sec">Coleções</h2>'
      + '<p class="muted">Filmes, séries e músicas '
      + 'organizados por este perfil, só neste PC.</p>'
      + '<div class="lib-actions">'
      + '<button class="btn green" id="col-new">'
      + '+ Nova coleção</button></div>'
      + (list.length ? list.map(c =>
        '<div class="dl-row" data-col="' + esc(c.id) + '">'
        + '<div class="grow"><div class="t">' + esc(c.name)
        + '</div><div class="s">' + c.items.length
        + ' item(ns)</div></div>'
        + '<button class="round-btn" data-act="share" '
        + 'title="Compartilhar">' + icon('share') + '</button>'
        + '<button class="round-btn" data-act="open" '
        + 'title="Abrir">' + icon('fwd') + '</button></div>')
        .join('')
        : '<p class="muted">Nenhuma coleção ainda.</p>');
    $('#col-new').onclick = () =>
      promptModal('Nova coleção', 'Nome da coleção', name => {
        const made = F.collectionCreate(
          collectionsStored(), name,
          { profile: activeProfileSafe(),
            id: 'col-' + Date.now() });
        if (!made.ok) {
          toast(made.error === 'duplicate'
            ? 'Já existe uma coleção com esse nome.'
            : 'Dá um nome pra coleção.');
          return;
        }
        saveCollections(made.list);
        rerenderPreservingScroll(el, () => {
          renderLibrary(el);
          showCollection(made.collection.id);
        });
      });
    out.querySelectorAll('[data-col]').forEach(row => {
      const id = row.dataset.col;
      const col = list.find(c => c.id === id);
      row.querySelector('[data-act=share]').onclick = () =>
        sharePayload({ kind: 'collection',
          name: col.name, items: col.items });
      const open = () => showCollection(id);
      row.querySelector('[data-act=open]').onclick = open;
      row.onclick = e => {
        if (!e.target.closest('button')) open();
      };
    });
  };
  const showStats = () => {
    const sum = statsSummaryNow();
    const labels = { movie: 'Filmes', series: 'Séries',
      music: 'Músicas', tv: 'TV ao vivo' };
    const maxCat = sum.categories.length
      ? Math.max(1, sum.categories[0].sec) : 1;
    out.innerHTML = '<div class="set-scope stats-wrap">'
      + '<div class="set-eyebrow">Lil Hub</div>'
      + '<h2 class="sec set-page-title">Estatísticas</h2>'
      + '<p class="muted set-page-sub">Tempo assistido e ouvido por este '
      + 'perfil, só neste PC'
      + (sum.since ? ' · desde '
        + new Date(sum.since).toLocaleDateString('pt-BR')
        : '') + '. Outro perfil e convidado têm os '
      + 'próprios números.</p>'
      + '<div class="stats-grid">'
      + '<div class="stats-card"><b>'
      + fmtDurSec(sum.totalSec) + '</b><span>tempo total</span>'
      + '</div><div class="stats-card"><b>' + sum.plays
      + '</b><span>reproduções</span></div>'
      + sum.kinds.map(k => '<div class="stats-card"><b>'
        + fmtDurSec(k.sec) + '</b><span>' + labels[k.kind]
        + ' · ' + k.plays + 'x</span></div>').join('')
      + '</div><h2 class="sec set-section-title">'
      + 'Categorias mais vistas</h2>'
      + (sum.categories.length ? sum.categories.map(c =>
        '<div class="stats-cat"><span class="grow">'
        + esc(c.name) + '</span><span class="stats-bar"><i '
        + 'style="width:' + Math.max(3,
          Math.round(c.sec / maxCat * 100))
        + '%"></i></span><b>' + fmtDurSec(c.sec)
        + '</b></div>').join('')
        : '<p class="muted">Ainda sem tempo registrado. '
          + 'Assista ou ouça algo neste perfil e volte aqui.</p>')
      + '<div class="lib-actions">'
      + '<button class="btn" id="stats-clear">'
      + 'Zerar estatísticas deste perfil</button></div></div>';
    $('#stats-clear').onclick = () => confirmModal(
      'Zerar as estatísticas?',
      'Apaga o tempo e as categorias deste perfil neste '
        + 'PC. Histórico e continuar assistindo continuam.',
      'Zerar', () => {
        P.del(statsKey());
        statsLast = { key: '', at: 0, pending: 0 };
        rerenderPreservingScroll(el, () => {
          renderLibrary(el); showStats();
        });
      });
  };
  el.querySelectorAll('.lib-card').forEach(c => {
    c.onclick = () => {
      const go = c.dataset.go;
      librarySection = go;
      if (go === 'liked' && !kids) showSongs('Curtidas',
        likedSongs(),
        'Nada curtido ainda. Aperte o coração numa música.');
      else if (go === 'history') setView('history');
      else if (go === 'playlists' && !kids) showPlaylists();
      else if (go === 'collections') showCollections();
      else if (go === 'stats') showStats();
      else showMyList();
    };
  });
  traktLibrarySection(el);
  if (kids) showMyList();
  else if (librarySection === 'playlists') showPlaylists();
  else if (librarySection === 'collections')
    showCollections();
  else if (librarySection === 'stats') showStats();
  else if (librarySection === 'mylist') showMyList();
  else showSongs('Curtidas', liked, 'Nada curtido ainda.');
  if (favIds.length && !kids) {
    out.insertAdjacentHTML('afterbegin',
      '<p class="muted">' + favIds.length
      + ' título(s) favoritado(s) no Lil Cine.</p>');
  }
}


/* ---------- historico unificado (Bloco 2) ---------- */
let historyFilter = 'all', historyQuery = '';
function renderHistory(el) {
  const draw = () => {
    if (view !== 'history') return;
    const entries = unifiedHistoryEntries(historyFilter,
      historyQuery);
    const all = unifiedHistoryEntries('all', '');
    const count = kind => all.filter(e =>
      e.kind === kind).length;
    const chips = [['all', 'Tudo'], ['movie', 'Filmes'],
      ['series', 'Séries'], ['music', 'Músicas'],
      ['tv', 'TV ao vivo']];
    const when = at => at
      ? new Date(at).toLocaleDateString('pt-BR') : '';
    el.innerHTML = '<div class="view-head"><div>'
      + '<h2 class="sec">Histórico</h2>'
      + '<p class="muted">Filmes, séries, músicas e TV ao '
      + 'vivo deste perfil, num lugar só.</p></div>'
      + searchBtn('history', 'Busca universal') + '</div>'
      + '<div class="hist-tools">'
      + '<input id="hist-q" type="search" '
      + 'placeholder="Buscar no histórico…" value="'
      + esc(historyQuery) + '">'
      + (all.length
        ? '<button class="btn" id="hist-clear-all">'
          + 'Limpar tudo</button>' : '')
      + '</div><div class="chips">'
      + chips.map(([id, label]) =>
          '<button class="chip hist-chip'
          + (historyFilter === id ? ' on' : '')
          + '" data-hist-filter="' + id + '">' + label
          + (id === 'all' ? ' · ' + all.length
            : ' · ' + count(id)) + '</button>').join('')
      + (kidsActive()
        ? '<p class="muted">Perfil infantil: músicas não '
          + 'entram aqui sem classificação conhecida; filmes, '
          + 'séries e canais permitidos continuam.</p>' : '')
      + '</div><div id="hist-list">'
      + (entries.length ? entries.map((e, i) =>
          '<div class="dl-row hist-row" data-i="' + i + '">'
          + ((e.image || e.kind === 'music')
            ? '<img loading="lazy" decoding="async" src="'
              + esc(e.kind === 'movie' || e.kind === 'series'
                  ? posterSmall(e.image)
                  : e.kind === 'music'
                    ? songImage(e.ref, 226) : e.image)
              + '" alt="" class="js-remove-on-error">'
            : '<div class="chan-noimg">'
              + esc(e.title.slice(0, 1).toUpperCase())
              + '</div>')
          + '<div class="grow"><div class="t">'
          + esc(e.title) + '</div><div class="s">'
          + esc(e.subtitle)
          + (when(e.at) ? ' · ' + when(e.at) : '')
          + '</div></div>'
          + '<button class="round-btn" data-hist-play="1" '
          + 'title="Abrir">' + icon('play') + '</button>'
          + '<button class="round-btn" data-hist-del="1" '
          + 'title="Remover do histórico">'
          + icon('trash') + '</button></div>').join('')
        : '<div class="mempty"><b>'
          + (historyQuery
            ? 'Nada com esse nome no histórico'
            : 'Histórico vazio por aqui')
          + '</b><p>' + (historyQuery
            ? 'Tenta outro nome ou limpa a busca rápida.'
            : 'O que você assistir, ouvir ou ver na TV ao '
              + 'vivo neste perfil aparece aqui.')
          + '</p></div>')
      + '</div>';
    const input = el.querySelector('#hist-q');
    let timer = 0;
    input.oninput = () => {
      clearTimeout(timer);
      const pos = input.selectionStart;
      timer = setTimeout(() => {
        historyQuery = input.value;
        draw();
        const next = el.querySelector('#hist-q');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); }
          catch (e) {}
        }
      }, 140);
    };
    el.querySelectorAll('[data-hist-filter]').forEach(b => {
      b.onclick = () => {
        historyFilter = b.dataset.histFilter;
        draw();
      };
    });
    const clearAll = el.querySelector('#hist-clear-all');
    if (clearAll) clearAll.onclick = () => confirmModal(
      'Limpar o histórico deste perfil?',
      'Apaga filmes e séries do Continuar assistindo, as '
      + 'músicas recentes e os canais de TV ao vivo deste '
      + 'perfil neste PC. Outros perfis não são tocados.',
      'Limpar tudo', () => {
        clearAllHistory();
        historyQuery = '';
        toast('Histórico deste perfil limpo.');
        draw();
      });
    el.querySelectorAll('.hist-row').forEach(row => {
      const entry = entries[Number(row.dataset.i)];
      if (!entry) return;
      const open = () => openHistoryEntry(entry);
      row.querySelector('[data-hist-play]').onclick = open;
      row.onclick = e => {
        if (e.target.closest('button')) return;
        open();
      };
      row.querySelector('[data-hist-del]').onclick = () =>
        confirmModal('Remover do histórico?',
          '"' + entry.title + '" sai do histórico deste '
          + 'perfil' + (entry.kind === 'movie'
              || entry.kind === 'series'
            ? ' e do Continuar assistindo.' : '.'),
          'Remover', () => {
            clearHistoryEntry(entry);
            toast('Removido do histórico.');
            draw();
          });
    });
  };
  draw();
}
function openHistoryEntry(entry) {
  if (entry.kind === 'music') {
    playQueue([entry.ref], 0, 'radio');
    return;
  }
  if (entry.kind === 'tv') {
    playTvFromHistory(entry.ref);
    return;
  }
  const o = entry.ref;
  const it = ptPrepare({
    id: o.id, type: normType(o.type), title: o.title,
    origTitle: o.origTitle || o.title, poster: o.image,
    backdrop: o.backdrop, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',')
      .map(x => x.trim()).filter(Boolean),
    year: '', rating: 0,
    imdbId: String(o.id).startsWith('tt') ? o.id : '' });
  if (!kidsAllowedItem(it)) { kidsBlock(); return; }
  it.continueInfo = adjustedContinue(o) || o;
  resumeContinue(it);
}
async function playTvFromHistory(ref) {
  const all = await loadTvChannels().catch(() => []);
  const channel = (all || []).find(c =>
    norm(c.name) === norm(ref.name)
    && norm(c.source || '') === norm(ref.source || ''))
    || (all || []).find(c => norm(c.name) === norm(ref.name));
  if (!channel) {
    toast('Esse canal não está na lista agora.');
    return;
  }
  if (kidsActive() && !['Infantil', 'Família']
      .includes(tvGroup(channel))) { kidsBlock(); return; }
  playTvChannel(channel);
}

/* ---------- downloads (so neste PC, igual Android) ---------- */
function downloadIndex(kind) {
  return P.getJson(kind === 'music' ? 'music_downloads'
    : 'movie_downloads', []);
}
function saveDownloadIndex(kind, list) {
  P.set(kind === 'music' ? 'music_downloads' : 'movie_downloads',
    list);
}
function upsertDownload(kind, entry) {
  /* Mesmo titulo baixado por outro perfil nao e apagado:
     substitui so a entrada do mesmo dono (legada sem dono
     conta como do primeiro perfil) e o teto e por perfil. */
  const first = window.Profiles.list()[0].id;
  const owner = x => x.profile ? String(x.profile) : first;
  const mine = owner(entry);
  const rest = downloadIndex(kind)
    .filter(x => !(x.id === entry.id && owner(x) === mine));
  let kept = 0;
  const cap = kind === 'music' ? 250 : 100;
  saveDownloadIndex(kind, [entry].concat(rest)
    .filter(x => owner(x) !== mine || ++kept <= cap));
}
function downloadVisibleNow(kind, entry) {
  return F.downloadVisible(entry, kind,
    activeProfileSafe(), window.Profiles.list()[0].id);
}
function downloadedEntry(kind, id) {
  return downloadIndex(kind)
    .find(x => x.id === id && x.state === 'done' && x.file
      && downloadVisibleNow(kind, x));
}
async function downloadSong(s) {
  const prof = activeProfileId();
  if (kidsActive()
      && !F.kidsMusicAllowed(s, activeProfileSafe())) {
    kidsBlock(); return;
  }
  const existing = downloadIndex('music').find(x =>
    x.id === s.id && String(x.profile || '') === prof);
  if (existing && existing.state === 'done'
      && existing.file
      && downloadVisibleNow('music', existing)) {
    if (existing.smart === true) {
      /* Promove a manual sem baixar de novo: sai do teto
         e do despejo do download inteligente. */
      const promoted = Object.assign({}, existing);
      delete promoted.smart;
      upsertDownload('music', promoted);
      smartClearOptOut(prof, s.id);
      toast('Guardada nos seus downloads: ' + s.title);
      if (view === 'downloads')
        rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
      if (!$('#nowplaying').classList.contains('hidden'))
        drawNowPlaying();
      return;
    }
    toast('Já está baixada: ' + s.title); return;
  }
  if (existing && (existing.state === 'downloading'
      || existing.state === 'paused')) {
    if (existing.smart === true) {
      /* Baixando pelo inteligente: promove e a fila
         silenciosa termina como manual, sem segundo job. */
      const promoted = Object.assign({}, existing,
        { userPaused: false });
      delete promoted.smart;
      upsertDownload('music', promoted);
      smartClearOptOut(prof, s.id);
      if (existing.state === 'paused'
          && existing.userPaused)
        resumeDownloadEntry('music', promoted);
      else toast('Baixando ' + s.title + '…');
      return;
    }
    toast('Já está baixando: ' + s.title); return;
  }
  const gen = window.Account.generation();
  const scope = window.Account.scope();
  toast('Baixando ' + s.title + '…');
  smartClearOptOut(prof, s.id);
  upsertDownload('music', Object.assign(
    smartSongJson(s),
    { state: 'downloading', pct: 0, profile: prof }));
  const res = await resolveSong(s);
  if (gen !== window.Account.generation()) return;
  const curSong = downloadIndex('music')
    .find(x => x.id === s.id && x.profile === prof);
  if (!curSong || curSong.state !== 'downloading') return;
  const urls = (res.audio || []).filter(c => c && c.url
    && /^https?:/i.test(c.url) && !c.precache
    && c.label !== 'offline');
  const r = await window.lilhub.downloadStart({
    id: s.id, title: s.title, kind: 'music', scope,
    urls });
  if (gen !== window.Account.generation()) return;
  if (r.cancelled) return; /* remocao ja tirou do indice */
  const prevPct = (downloadIndex('music')
    .find(x => x.id === s.id) || {}).pct || 0;
  upsertDownload('music', Object.assign(
    smartSongJson(s), { profile: prof },
    r.ok ? { state: 'done', pct: 100, file: r.file, url: r.url,
        size: r.size }
      : r.paused ? { state: 'paused', pct: prevPct }
      : { state: 'failed', pct: 0 }));
  if (view === 'downloads') rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
}
async function downloadTitle(it, season, episode) {
  if (!kidsAllowedItem(it)) { kidsBlock(); return; }
  const gen = window.Account.generation();
  const scope = window.Account.scope();
  const id = it.id + (it.type === 'series'
    ? ':' + season + ':' + episode : '');
  if (downloadedEntry('movie', id)) {
    toast('Já está baixado.'); return;
  }
  const title = it.title + (it.type === 'series'
    ? ' T' + season + ' E' + episode : '');
  toast('Buscando fonte pra baixar…');
  const prof = activeProfileId();
  const baseEntry = { id, title, image: it.poster,
    type: it.type, season, episode, profile: prof,
    ageRating: it.ageRating || '',
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) };
  upsertDownload('movie', Object.assign({}, baseEntry,
    { state: 'downloading', pct: 0 }));
  const sources = await fetchSources(it, season, episode, 'dubbed');
  if (gen !== window.Account.generation()) return;
  /* Pausado/removido enquanto buscava fonte: nao inicia. */
  const curTitle = downloadIndex('movie')
    .find(x => x.id === id && x.profile === prof);
  if (!curTitle || curTitle.state !== 'downloading') return;
  const files = sources.filter(s => !/\.m3u8(\?|$)/i.test(s.url)
    && !s.url.includes('/m3u8/'));
  if (!files.length) {
    upsertDownload('movie', Object.assign({}, baseEntry,
      { state: 'failed', pct: 0 }));
    toast('Este título só tem fonte de streaming, não baixa como arquivo.');
    if (view === 'downloads')
      rerenderPreservingScroll($('#view'),
        () => renderDownloads($('#view')));
    return;
  }
  const r = await window.lilhub.downloadStart({
    id, title, kind: 'movie', scope, urls: files });
  if (gen !== window.Account.generation()) return;
  if (r.cancelled) return;
  const prevPct = (downloadIndex('movie')
    .find(x => x.id === id) || {}).pct || 0;
  upsertDownload('movie', { id, title, image: it.poster,
    type: it.type, season, episode, profile: prof,
    ageRating: it.ageRating || '',
    state: r.ok ? 'done' : r.paused ? 'paused' : 'failed',
    pct: r.ok ? 100 : r.paused ? prevPct : 0,
    file: r.file || '', url: r.url || '', size: r.size || 0,
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) });
  if (view === 'downloads') rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
}
const fmtSize = n => !n ? '' : n > 1073741824
  ? (n / 1073741824).toFixed(1).replace('.', ',') + ' GB'
  : n >= 1048576 ? Math.round(n / 1048576) + ' MB'
  : Math.max(1, Math.round(n / 1024)) + ' KB';
let downloadsFilter = 'all';
/* Selo Automático em todo estado (baixando, pausado,
   pronto, falhou): a pessoa sempre sabe o que baixou
   sozinho e o que ela mesma pediu. */
function downloadStateLabel(x) {
  const auto = x.smart === true ? ' · Automático' : '';
  if (x.state === 'done')
    return 'Baixado' + auto
      + (x.size ? ' · ' + fmtSize(x.size) : '');
  if (x.state === 'downloading')
    return 'Baixando… ' + (x.pct || 0) + '%' + auto
      + (x.totalBytes ? ' · ' + fmtSize(x.partialBytes || 0)
        + ' de ' + fmtSize(x.totalBytes) : '');
  if (x.state === 'paused')
    return 'Pausado em ' + (x.pct || 0) + '%' + auto
      + ' · retoma de onde parou nesta sessão';
  return 'Não concluído' + auto
    + ' · dá pra tentar de novo';
}
async function retryDownloadEntry(kind, entry) {
  if (kind === 'music') { downloadSong(entry); return; }
  const o = entry.item || {};
  const it = ptPrepare({ id: o.id
      || String(entry.id).split(':')[0],
    type: entry.type || 'movie',
    title: o.title || entry.title,
    origTitle: o.origTitle || entry.title,
    poster: entry.image, backdrop: o.backdrop || entry.image,
    syn: o.origSyn || '',
    genres: String(o.extra || '').split(',')
      .map(x => x.trim()).filter(Boolean),
    year: '', rating: 0, ageRating: entry.ageRating || '',
    imdbId: String(o.id || '').startsWith('tt') ? o.id : '' });
  downloadTitle(it, entry.season || 0, entry.episode || 0);
}
async function resumeDownloadEntry(kind, entry) {
  const scope = window.Account.scope();
  const manual = Object.assign({}, entry,
    { state: 'downloading', userPaused: false });
  if (kind === 'music') {
    delete manual.smart;
    smartClearOptOut(activeProfileId(), entry.id);
  }
  entry = manual;
  upsertDownload(kind, entry);
  if (view === 'downloads')
    renderDownloads($('#view'));
  const r = await window.lilhub.downloadResume(entry.id, scope)
    .catch(() => ({ ok: false, error: 'sem-sessao' }));
  if (r && r.error === 'sem-sessao') {
    /* App fechou desde a pausa: a sessao de retomada (so
       na memoria) se foi; baixa de novo, sem fingir. */
    toast('A pausa era da sessão anterior. Baixando de novo…');
    retryDownloadEntry(kind, entry);
    return;
  }
  if (r && r.cancelled) return;
  upsertDownload(kind, Object.assign({}, entry,
    r && r.ok ? { state: 'done', pct: 100, file: r.file,
        url: r.url, size: r.size }
      : r && r.paused ? { state: 'paused' }
      : { state: 'failed', pct: 0 }));
  if (view === 'downloads')
    rerenderPreservingScroll($('#view'),
      () => renderDownloads($('#view')));
}
function renderDownloads(el) {
  const kids = kidsActive();
  const profile = activeProfileSafe();
  const first = window.Profiles.list()[0].id;
  const songs = downloadIndex('music')
    .filter(x => F.downloadVisible(x, 'music', profile, first));
  const movies = downloadIndex('movie')
    .filter(x => F.downloadVisible(x, 'movie', profile, first));
  const summary = F.downloadsSummary(
    { music: downloadIndex('music'),
      movie: downloadIndex('movie') }, profile, first);
  const smartSongs = songs.filter(x => x.smart === true);
  const filters = [['all', 'Tudo'], ['music', 'Músicas'],
    ['auto', 'Automáticos'
      + (smartSongs.length
        ? ' · ' + smartSongs.length : '')],
    ['movie', 'Filmes'], ['series', 'Séries']];
  if (!filters.some(f => f[0] === downloadsFilter))
    downloadsFilter = 'all';
  const showMusic = downloadsFilter === 'all'
    || downloadsFilter === 'music'
    || downloadsFilter === 'auto';
  const songList = downloadsFilter === 'auto'
    ? smartSongs : songs;
  const showMovies = downloadsFilter === 'all'
    || downloadsFilter === 'movie'
    || downloadsFilter === 'series';
  const movieList = movies.filter(x =>
    downloadsFilter === 'all'
    || (x.type === 'series' ? 'series' : 'movie')
      === downloadsFilter);
  const row = (x, kind) => '<div class="dl-row" data-kind="'
    + kind + '" data-id="' + esc(x.id) + '"'
    + (x.smart === true ? ' data-smart="1"' : '') + '>'
    + '<img loading="lazy" decoding="async" src="'
    + esc(x.image || '') + '" alt="" '
    + 'class="js-remove-on-error">'
    + '<div class="grow"><div class="t">' + esc(x.title)
    + (x.smart === true
      ? ' <span class="dl-auto-badge" title="Download '
        + 'inteligente: baixou sozinha por você ouvir '
        + '5 vezes ou mais neste perfil">Automático</span>'
      : '')
    + '</div><div class="s" data-dl-state>'
    + esc(downloadStateLabel(x)) + '</div>'
    + (x.state === 'downloading' || x.state === 'paused'
      ? '<div class="dl-bar"><i style="width:'
        + Math.max(0, Math.min(100, x.pct || 0))
        + '%"></i></div>' : '')
    + '</div>'
    + (x.state === 'done'
      ? '<button class="round-btn" data-act="play" '
        + 'title="Tocar offline">' + icon('play') + '</button>'
      : '')
    + (x.state === 'downloading'
      ? '<button class="round-btn" data-act="pause" '
        + 'title="Pausar">' + icon('pause') + '</button>' : '')
    + (x.state === 'paused'
      ? '<button class="round-btn" data-act="resume" '
        + 'title="Retomar">' + icon('play') + '</button>' : '')
    + (x.state === 'failed'
      ? '<button class="round-btn" data-act="retry" '
        + 'title="Tentar de novo">' + icon('repeat')
        + '</button>' : '')
    + '<button class="round-btn" data-act="del" '
    + 'title="Apagar">' + icon('trash') + '</button></div>';
  el.innerHTML = '<div class="view-head"><h2 class="sec">Downloads</h2>'
    + searchBtn('downloads', 'Buscar') + '</div>'
    + '<p class="muted" style="margin-bottom:10px">Ficam só '
    + 'neste PC, neste perfil, pra ouvir e assistir sem '
    + 'internet. Não vão pra conta'
    + (kids ? ' e no infantil só entra o permitido' : '')
    + '. Com selo Automático, a música baixou sozinha '
    + 'por você ouvir 5 vezes ou mais; apagar uma '
    + 'automática impede ela de voltar sozinha, e seus '
    + 'downloads manuais nunca são apagados pelo teto '
    + 'do automático.</p>'
    + '<div class="stats-grid">'
    + '<div class="stats-card"><b>'
    + (fmtSize(summary.totalBytes) || '0 MB')
    + '</b><span>armazenamento deste perfil</span></div>'
    + '<div class="stats-card"><b>'
    + summary.music.count + '</b><span>músicas · '
    + (fmtSize(summary.music.bytes) || '0 MB')
    + '</span></div>'
    + '<div class="stats-card"><b>'
    + summary.smart.count + '</b><span>automáticas · '
    + (fmtSize(summary.smart.bytes) || '0 MB')
    + ' de 512 MB</span></div>'
    + '<div class="stats-card"><b>' + summary.movie.count
    + '</b><span>filmes · '
    + (fmtSize(summary.movie.bytes) || '0 MB') + '</span></div>'
    + '<div class="stats-card"><b>' + summary.series.count
    + '</b><span>episódios · '
    + (fmtSize(summary.series.bytes) || '0 MB')
    + '</span></div></div>'
    + '<div class="chips">'
    + filters.map(([id, label]) =>
      '<button class="chip dl-chip'
      + (downloadsFilter === id ? ' on' : '')
      + '" data-dl-filter="' + id + '">' + label
      + '</button>').join('') + '</div>'
    + (showMusic
      ? '<h2 class="sec">'
        + (downloadsFilter === 'auto'
          ? 'Músicas automáticas' : 'Músicas') + '</h2>'
        + (songList.length
          ? songList.map(x => row(x, 'music')).join('')
          : downloadsFilter === 'auto'
            ? '<p class="muted">Nenhuma automática neste '
              + 'perfil ainda. Ouça a mesma música 5 vezes '
              + 'ou mais e ela baixa sozinha, com o selo '
              + 'Automático aqui.</p>'
            : '<p class="muted">Nenhuma música baixada '
              + 'neste perfil. No player em tela cheia, '
              + 'aperte Baixar.</p>') : '')
    + (showMovies
      ? '<h2 class="sec">Filmes e episódios</h2>'
        + (movieList.length
          ? movieList.map(x => row(x, 'movie')).join('')
          : '<p class="muted">Nada baixado neste perfil. '
            + 'Ao assistir, escolha Baixar.</p>') : '');
  el.querySelectorAll('[data-dl-filter]').forEach(b => {
    b.onclick = () => {
      downloadsFilter = b.dataset.dlFilter;
      renderDownloads(el);
    };
  });
  el.querySelectorAll('.dl-row').forEach(r => {
    const kind = r.dataset.kind, id = r.dataset.id;
    const entry = downloadIndex(kind).find(x => x.id === id
      && downloadVisibleNow(kind, x));
    if (!entry) return;
    const bind = (act, fn) => {
      const b = r.querySelector('[data-act=' + act + ']');
      if (b) b.onclick = fn;
    };
    bind('play', () => {
      if (kind === 'music') {
        if (kidsActive()
            && !F.kidsMusicAllowed(entry,
              activeProfileSafe())) {
          kidsBlock(); return;
        }
        playQueue([entry], 0, 'ordered');
      } else playOfflineMovie(entry);
    });
    bind('pause', async () => {
      const res = await window.lilhub.downloadPause(id,
        window.Account.scope()).catch(() => null);
      if (res && res.ok) {
        upsertDownload(kind, Object.assign({}, entry,
          { state: 'paused', userPaused: true }));
        toast('Download pausado.');
      } else toast('Não deu pra pausar agora.');
      rerenderPreservingScroll(el,
        () => renderDownloads(el));
    });
    bind('resume', () => resumeDownloadEntry(kind, entry));
    bind('retry', () => retryDownloadEntry(kind, entry));
    bind('del', () => confirmModal('Apagar o download?',
      '"' + entry.title + '" sai deste PC neste perfil. '
        + 'Downloads de outros perfis não são tocados.'
        + (entry.smart === true
          ? ' Como é automática, ela não volta sozinha; '
            + 'só baixando na mão de novo.'
          : ''),
      'Apagar', async () => {
        const scope = window.Account.scope();
        if (entry.state === 'downloading'
            || entry.state === 'paused')
          await window.lilhub.downloadCancel(id, scope)
            .catch(() => {});
        saveDownloadIndex(kind, downloadIndex(kind)
          .filter(x => !(x.id === id
            && downloadVisibleNow(kind, x))));
        if (kind === 'music')
          smartSetOptOut(activeProfileId(), id, entry);
        await deleteDownloadFileIfFree(entry, scope);
        rerenderPreservingScroll(el,
          () => renderDownloads(el));
        toast('Download apagado.');
      }));
  });
}
function playOfflineMovie(entry) {
  const o = entry.item || {};
  const it = ptPrepare({ id: o.id || entry.id,
    type: entry.type || 'movie', title: entry.title,
    origTitle: o.origTitle || entry.title, poster: entry.image,
    backdrop: o.backdrop || entry.image, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',').map(s => s.trim())
      .filter(Boolean), year: '', rating: 0, imdbId: '' });
  if (!kidsAllowedItem(it)) { kidsBlock(); return; }
  tvPlayGen++;
  playCtx = { it, season: entry.season || 0,
    episode: entry.episode || 0, title: entry.title,
    sources: [{ url: entry.url, origin: 'Download offline',
      label: entry.title }], at: 0,
    resume: savedProgress(it, entry.season || 0, entry.episode || 0),
    offline: true };
  openPlayerUi(entry.title);
  playSourceAt(0);
}

/* ---------- download inteligente (silencioso) ----------
   Estilo Spotify, so neste PC: ouviu a mesma musica
   mais de 4 vezes neste perfil (5a ouvida), ela entra
   na fila; ranking por perfil (contagem + recencia,
   semeado do historico sem inflar) ordena a fila e
   baixa em segundo plano, uma por vez, sem toast,
   sem pill e sem notificacao (job silent no main).
   Entradas smart:true vivem no mesmo indice/arquivos do
   download manual, com teto proprio (50 faixas/512 MB)
   que despeja so inteligentes; apertar Baixar numa
   inteligente promove a manual sem baixar de novo.
   Chaves pc_* ficam neste aparelho, no namespace da
   conta/convidado e fora do sync. Infantil: so faixa
   permitida (kidsMusicAllowed) entra no ranking/fila. */
const smartDlKey = profileId =>
  'pc_smart_dl_' + (profileId || activeProfileId());
const smartRankKey = profileId =>
  'pc_smart_rank_' + (profileId || activeProfileId());
function smartDlOn(profileId) {
  return !!P.get(smartDlKey(profileId), true);
}
/* Metadados seguros da faixa pra ranking/entrada: sem URL
   de fonte; generos/explicita/kidsSafe/classificacao sao
   o sinal que o infantil confere no arquivo local. */
function songMetaFields(s) {
  const genres = (Array.isArray(s && s.genres)
    ? s.genres : String((s && (s.genre || s.genres)) || '')
        .split(','))
    .map(x => String(x || '').trim()).filter(Boolean)
    .slice(0, 8);
  return {
    genres,
    explicit: !!(s && (s.explicit === true
      || s.isExplicit === true)),
    kidsSafe: !!(s && s.kidsSafe === true),
    ageRating: String((s && s.ageRating) || '').slice(0, 24),
  };
}
function smartSongJson(s) {
  return Object.assign(window.LilData.songJson(s),
    songMetaFields(s));
}
function smartRankStored(profileId) {
  const raw = P.getJson(smartRankKey(profileId), null);
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw : null;
}
function saveSmartRank(profileId, stats) {
  /* Teto do ranking: fica quem tem maior pontuacao. */
  const ranked = F.smartRank(stats, Date.now());
  const out = {};
  ranked.slice(0, F.SMART_DL_RANK_MAX).forEach(r => {
    out[r.id] = r.stat;
  });
  P.set(smartRankKey(profileId), out);
  return out;
}
/* Primeira vez neste perfil: semeia do historico dele
   (mais recente primeiro), sem inventar contagem alta. */
function ensureSmartRank(profileId) {
  const prof = profileId || activeProfileId();
  let stats = smartRankStored(prof);
  if (stats) return stats;
  /* Ranking de outro perfil nunca semeia do historico
     do perfil ativo. */
  if (prof !== activeProfileId()) return {};
  stats = {};
  const profile = activeProfileSafe();
  historySongs().forEach((s, i) => {
    if (!s || !s.id || stats[s.id]) return;
    if (profile && profile.kids
        && !F.kidsMusicAllowed(s, profile)) return;
    stats[s.id] = { c: 1,
      at: Number(s.at) || (Date.now() - i * 3600000),
      song: smartSongJson(s) };
  });
  return saveSmartRank(prof, stats);
}
function recordSmartPlay(s) {
  if (!s || !s.id) return;
  const profile = activeProfileSafe();
  if (profile && profile.kids
      && !F.kidsMusicAllowed(s, profile)) return;
  const prof = activeProfileId();
  const stats = ensureSmartRank(prof);
  const prev = stats[s.id] || {};
  const now = Date.now();
  /* Skip-spam no comeco da mesma faixa nao conta como
     ouvida nova; loop/replay de verdade conta. */
  if (!F.smartPlayCounted(prev, now)) return;
  const count = (Number(prev.c) || 0) + 1;
  stats[s.id] = Object.assign({}, prev, {
    c: count,
    at: now,
    countedAt: now,
    song: smartSongJson(s),
  });
  saveSmartRank(prof, stats);
  /* Cruzou o gatilho (5a ouvida): acorda a fila logo,
     mas quem esta tocando nao baixa em paralelo consigo
     (smartPick excludeId); as outras elegiveis andam e
     esta entra na troca de faixa. Antes do gatilho, a
     fila so acorda no ritmo normal. */
  scheduleSmartDownloads(
    count >= F.SMART_DL_REPEAT_MIN ? 3000 : 20000);
}
function smartRecordFail(profileId, id) {
  const stats = ensureSmartRank(profileId);
  const prev = stats[id];
  if (!prev) return;
  stats[id] = Object.assign({}, prev, {
    failAt: Date.now(),
    fails: (Number(prev.fails) || 0) + 1,
  });
  saveSmartRank(profileId, stats);
}
function smartClearFail(profileId, id) {
  const stats = smartRankStored(profileId);
  if (!stats || !stats[id]
      || (!stats[id].failAt && !stats[id].fails)) return;
  stats[id] = Object.assign({}, stats[id],
    { failAt: 0, fails: 0 });
  saveSmartRank(profileId, stats);
}
/* Apagou na mao: o inteligente nao traz de volta. Baixar
   manual depois limpa o opt-out. */
function smartSetOptOut(profileId, id, song) {
  const stats = ensureSmartRank(profileId);
  const prev = stats[id] || { c: 0, at: 0,
    song: song ? smartSongJson(song) : { id } };
  stats[id] = Object.assign({}, prev, { optOut: true });
  saveSmartRank(profileId, stats);
}
function smartClearOptOut(profileId, id) {
  const stats = smartRankStored(profileId);
  if (!stats || !stats[id] || !stats[id].optOut) return;
  stats[id] = Object.assign({}, stats[id],
    { optOut: false });
  saveSmartRank(profileId, stats);
}
let smartBatteryLow = false;
let smartBatteryBound = false;
function bindSmartBattery() {
  if (smartBatteryBound || !navigator.getBattery) return;
  smartBatteryBound = true;
  navigator.getBattery().then(b => {
    const update = () => {
      smartBatteryLow = !b.charging && b.level <= 0.2;
      if (!smartBatteryLow) scheduleSmartDownloads(3000);
    };
    update();
    b.addEventListener('levelchange', update);
    b.addEventListener('chargingchange', update);
  }).catch(() => {});
}
function bufferedAheadSec(el) {
  try {
    if (!el || !el.buffered || !el.buffered.length)
      return 0;
    const pos = el.currentTime || 0;
    for (let i = 0; i < el.buffered.length; i++) {
      if (pos >= el.buffered.start(i) - 0.5
          && pos <= el.buffered.end(i))
        return Math.max(0, el.buffered.end(i) - pos);
    }
  } catch (e) {}
  return 0;
}
/* Usuario esperando midia: stream de musica com pouco
   buffer, filme/serie/clipe carregando. Local pronto ou
   buffer confortavel nao bloqueia. */
function smartMediaLoading() {
  const a = typeof audio === 'function' ? audio() : null;
  const cur = typeof currentSong === 'function'
    ? currentSong() : null;
  let streamLoading = false;
  if (a && cur && !a.paused && a.src
      && !String(a.src).startsWith('file:')) {
    streamLoading = a.readyState < 3
      || (a.readyState < 4 && bufferedAheadSec(a) < 6);
  }
  const v = $('#video');
  const playerOpen = !$('#player').classList
    .contains('hidden');
  let videoLoading = !!(playerOpen && v && !v.paused
    && v.src && (v.readyState < 3
      || (v.readyState < 4 && bufferedAheadSec(v) < 6)));
  if (!videoLoading && playerOpen
      && typeof movieSourcesState !== 'undefined'
      && movieSourcesState === 'loading')
    videoLoading = true;
  const clip = $('#np-clip');
  if (!videoLoading && clip && clipMode && !clip.paused
      && clip.src && clip.readyState < 3)
    videoLoading = true;
  return { streamLoading, videoLoading };
}
/* Disco livre conhecido (statfs leve no main, cache de
   2 min): sem dado nao trava; apertado pausa a fila e
   encolhe o teto do automatico, nunca o manual. */
let smartDisk = { freeBytes: 0, totalBytes: 0, at: 0 };
async function refreshSmartDisk(force) {
  if (!force && Date.now() - smartDisk.at < 120000)
    return smartDisk;
  try {
    const d = window.lilhub.diskFree
      ? await window.lilhub.diskFree() : null;
    if (d && Number(d.freeBytes) > 0)
      smartDisk = { freeBytes: Number(d.freeBytes),
        totalBytes: Number(d.totalBytes) || 0,
        at: Date.now() };
    else smartDisk.at = Date.now();
  } catch (e) { smartDisk.at = Date.now(); }
  return smartDisk;
}
function smartGateNow(profileId) {
  const conn = navigator.connection || {};
  const media = smartMediaLoading();
  const manualBusy = ['music', 'movie'].some(kind =>
    downloadIndex(kind).some(x =>
      x.state === 'downloading' && x.smart !== true));
  return F.smartGate({
    enabled: smartDlOn(profileId),
    anon: window.Account.identity().kind === 'anon',
    hidden: !!document.hidden,
    offline: navigator.onLine === false,
    weak: weakNetOn(),
    /* Fundo so em rede boa: 3g pra baixo espera, igual
       ao cache do Spotify esperando rede decente. */
    slowNet: /^(slow-)?[23]g$/.test(conn.effectiveType || '')
      || (Number(conn.downlink) > 0
        && Number(conn.downlink) < 1.5),
    saveData: !!conn.saveData,
    /* Rede medida/celular detectavel: nao gasta franquia
       com download automatico. */
    metered: conn.type === 'cellular',
    lowDisk: F.smartDiskTight(smartDisk),
    batteryLow: smartBatteryLow,
    streamLoading: media.streamLoading,
    videoLoading: media.videoLoading,
    manualBusy,
    precacheBusy: typeof preloadRunSig !== 'undefined'
      && preloadRunSig !== '',
  });
}
/* Arquivo so sai do disco se nenhuma outra entrada (de
   qualquer perfil desta conta) aponta pra ele: o nome do
   arquivo e o mesmo entre perfis da mesma conta. */
function downloadFileReferenced(file, except) {
  if (!file) return false;
  return ['music', 'movie'].some(kind =>
    downloadIndex(kind).some(x => x !== except
      && x.file === file
      && !(except && x.id === except.id
        && String(x.profile || '')
          === String(except.profile || ''))));
}
async function deleteDownloadFileIfFree(entry, scope) {
  if (!entry || !entry.file) return;
  if (downloadFileReferenced(entry.file, entry)) return;
  await window.lilhub.downloadDelete(entry.file, scope)
    .catch(() => {});
}
function removeDownloadEntry(kind, id, profileId) {
  const first = window.Profiles.list()[0].id;
  const owner = x => x.profile ? String(x.profile) : first;
  saveDownloadIndex(kind, downloadIndex(kind)
    .filter(x => !(x.id === id
      && owner(x) === String(profileId))));
}
/* Despejo do teto proprio: so inteligente pronta deste
   perfil; manual e de outro perfil nunca sao tocados. */
async function enforceSmartCap(profileId, scope,
    protectIds) {
  const stats = ensureSmartRank(profileId);
  const ranked = F.smartRank(stats, Date.now());
  const smartBytes = downloadIndex('music')
    .filter(x => x.smart === true && x.state === 'done'
      && String(x.profile || '') === String(profileId))
    .reduce((sum, x) => sum + (Number(x.size) || 0), 0);
  const capBytes = F.smartCapBytes(
    Object.assign({ smartBytes }, smartDisk));
  const plan = F.smartEvictPlan(downloadIndex('music'),
    ranked, { profileId, protectIds, capBytes });
  for (const entry of plan.evict) {
    const cur = downloadIndex('music').find(x =>
      x.id === entry.id && x.smart === true
      && x.state === 'done'
      && String(x.profile || '') === String(profileId));
    if (!cur) continue;
    removeDownloadEntry('music', cur.id, profileId);
    await deleteDownloadFileIfFree(cur, scope);
  }
  return plan.evict.length;
}
/* Entrada inteligente baixando sem dono vivo (app fechou,
   conta trocou): nao fica travada na lista; o ranking
   tenta de novo quando o portao abrir. */
function cleanStaleSmartEntries(profileId) {
  downloadIndex('music').forEach(x => {
    if (x.smart === true && x.state === 'downloading'
        && String(x.profile || '') === String(profileId)
        && !(smartRun.currentId === x.id
          && smartRun.profileId === String(profileId)))
      removeDownloadEntry('music', x.id, profileId);
  });
}
const smartRun = { timer: 0, running: false, token: 0,
  currentId: '', profileId: '', scope: '' };
function scheduleSmartDownloads(delayMs) {
  bindSmartBattery();
  clearTimeout(smartRun.timer);
  smartRun.timer = setTimeout(() => {
    runSmartDownloads().catch(() => {});
  }, Math.max(0, Number(delayMs) || 0));
}
/* Desligar/trocar perfil ou conta: interrompe a fila e o
   download inteligente em voo (manual promovido fica).
   A entrada baixando do perfil que saiu sai do indice;
   na troca de conta o indice e de outro namespace, entao
   so cancela no main e a limpeza acontece na volta. */
function abortSmartDownloads(reason) {
  smartRun.token++;
  clearTimeout(smartRun.timer);
  const id = smartRun.currentId;
  const profileId = smartRun.profileId;
  const scope = smartRun.scope;
  smartRun.currentId = '';
  if (!id) return;
  if (reason === 'identity') {
    window.lilhub.downloadCancel(id, scope).catch(() => {});
    return;
  }
  const entry = downloadIndex('music').find(x =>
    x.id === id
    && String(x.profile || '') === String(profileId));
  if (entry && entry.smart !== true) return;
  window.lilhub.downloadCancel(id, scope).catch(() => {});
  if (reason !== 'identity' && entry
      && (entry.state === 'downloading'
        || entry.state === 'paused'))
    removeDownloadEntry('music', id, profileId);
}
const smartSleep = ms => new Promise(r =>
  setTimeout(r, ms));
async function runSmartDownloads() {
  if (smartRun.running) return;
  const profileId = activeProfileId();
  const profile = activeProfileSafe();
  const gen = window.Account.generation();
  const scope = window.Account.scope();
  if (!smartDlOn(profileId)
      || window.Account.identity().kind === 'anon')
    return;
  smartRun.running = true;
  const token = ++smartRun.token;
  const stale = () => token !== smartRun.token
    || gen !== window.Account.generation()
    || profileId !== activeProfileId()
    || !smartDlOn(profileId);
  try {
    cleanStaleSmartEntries(profileId);
    await refreshSmartDisk(true);
    if (stale()) return;
    await enforceSmartCap(profileId, scope,
      [currentSong() && currentSong().id]);
    let doneThisRun = 0;
    while (!stale() && doneThisRun < 20) {
      await refreshSmartDisk(false);
      const gate = smartGateNow(profileId);
      if (!gate.ok) {
        /* Economia/rede medida/disco apertado: espera
           mais (evento de rede/bateria/visibilidade
           acorda antes); o resto tenta em 30s. */
        scheduleSmartDownloads(
          ['save-data', 'metered', 'low-disk', 'battery',
            'weak', 'slow-net'].includes(gate.reason)
            ? 5 * 60000 : 30000);
        return;
      }
      const stats = ensureSmartRank(profileId);
      const ranked = F.smartRank(stats, Date.now());
      /* Tocando agora nao baixa em paralelo consigo:
         pre-cache/stream ja servem esta ouvida. */
      const aNow = typeof audio === 'function'
        ? audio() : null;
      const playingId = aNow && !aNow.paused
        && currentSong() ? currentSong().id : '';
      const pick = F.smartPick(ranked,
        downloadIndex('music'),
        { profileId, profile, now: Date.now(),
          excludeId: playingId });
      if (!pick) {
        /* So faltou a que esta tocando: volta depois da
           troca/pausa sem ficar girando. */
        if (playingId
            && F.smartRepeatEligible(stats[playingId])
            && !downloadIndex('music').some(x =>
              x.id === playingId
              && String(x.profile || '')
                === String(profileId)
              && x.state === 'done'))
          scheduleSmartDownloads(45000);
        return;
      }
      const song = Object.assign({}, pick.song,
        { id: pick.id });
      if (profile && profile.kids
          && !F.kidsMusicAllowed(song, profile)) return;
      smartRun.currentId = pick.id;
      smartRun.profileId = profileId;
      smartRun.scope = scope;
      const ok = await smartDownloadOne(song, pick, {
        profileId, profile, gen, scope, stale });
      smartRun.currentId = '';
      if (stale()) return;
      if (ok === 'done') doneThisRun++;
      else if (ok === 'wait') {
        scheduleSmartDownloads(30000);
        return;
      }
      await smartSleep(600);
    }
    if (!stale() && doneThisRun >= 20)
      scheduleSmartDownloads(5 * 60000);
  } finally {
    smartRun.running = false;
    smartRun.currentId = '';
    /* Abortado por troca de perfil/conta ou toggle: a
       fila do perfil atual reagenda em vez de se perder
       atras do loop velho. */
    if (token !== smartRun.token
        && smartDlOn(activeProfileId())
        && window.Account.identity().kind !== 'anon')
      scheduleSmartDownloads(3000);
  }
}
/* Uma faixa, silenciosa do comeco ao fim. Portao fechando
   no meio (janela oculta, rede fraca, stream carregando,
   download manual) pausa de verdade e retoma da parte;
   falha entra em cooldown e a entrada some da lista. */
async function smartDownloadOne(song, pick, ctx) {
  const { profileId, gen, scope, stale } = ctx;
  let entry = downloadIndex('music').find(x =>
    x.id === song.id
    && String(x.profile || '') === String(profileId));
  if (!pick.resume || !entry) {
    entry = Object.assign(smartSongJson(song),
      { state: 'downloading', pct: 0,
        profile: profileId, smart: true });
    upsertDownload('music', entry);
  } else {
    entry = Object.assign({}, entry,
      { state: 'downloading', smart: true });
    upsertDownload('music', entry);
  }
  let urls = null;
  if (!pick.resume) {
    /* Ja esta no pre-cache deste perfil: vira automatica
       por copia local, zero rede. Miss cai no download
       normal abaixo. */
    const promotedCache = window.lilhub
        .downloadFromPrecache
      ? await window.lilhub.downloadFromPrecache({
          id: song.id, title: song.title, scope,
          profileId }).catch(() => null)
      : null;
    if (gen !== window.Account.generation())
      return 'wait';
    if (promotedCache && promotedCache.ok) {
      const curCache = downloadIndex('music').find(x =>
        x.id === song.id
        && String(x.profile || '') === String(profileId));
      if (!curCache) {
        await deleteDownloadFileIfFree(
          { id: song.id, profile: profileId,
            file: promotedCache.file }, scope);
        return 'done';
      }
      const wasPromoted = curCache.smart !== true;
      upsertDownload('music', Object.assign(
        smartSongJson(song), { profile: profileId },
        wasPromoted ? {} : { smart: true },
        { state: 'done', pct: 100,
          file: promotedCache.file,
          url: promotedCache.url,
          size: promotedCache.size,
          smartAt: wasPromoted
            ? (curCache.smartAt || 0) : Date.now() }));
      smartClearFail(profileId, song.id);
      if (wasPromoted) toast('Baixada: ' + song.title);
      if (!wasPromoted) {
        await refreshSmartDisk(true);
        await enforceSmartCap(profileId, scope,
          [song.id, currentSong() && currentSong().id]);
      }
      if (view === 'downloads')
        rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
      return 'done';
    }
    if (stale()) return 'wait';
    const res = await resolveSong(song).catch(() => null);
    if (stale()) return 'wait';
    /* Qualidade eficiente: fonte confiavel, ~128 kbps
       primeiro, no maximo 4 tentativas. */
    urls = F.smartAudioOrder(((res && res.audio) || [])
      .filter(c => c && c.url
        && /^https?:/i.test(c.url)));
    if (!urls.length) {
      removeDownloadEntry('music', song.id, profileId);
      smartRecordFail(profileId, song.id);
      return 'failed';
    }
  }
  for (;;) {
    if (stale()) return 'wait';
    /* Vigia do portao durante a transferencia: fecha de
       forma sustentada (ou janela oculta/sem rede na hora)
       = pausa no main, sem perder a parte baixada. */
    let closedChecks = 0;
    let pauseSent = false;
    const monitor = setInterval(() => {
      if (pauseSent || stale()) return;
      const cur = downloadIndex('music').find(x =>
        x.id === song.id
        && String(x.profile || '') === String(profileId));
      if (cur && cur.smart !== true) return;
      const gate = smartGateNow(profileId);
      if (gate.ok) { closedChecks = 0; return; }
      if (gate.reason === 'precache-busy') return;
      closedChecks++;
      const immediate = gate.reason === 'hidden'
        || gate.reason === 'offline' || gate.reason === 'off';
      if (immediate || closedChecks >= 2) {
        pauseSent = true;
        window.lilhub.downloadPause(song.id, scope)
          .catch(() => {});
      }
    }, 2000);
    let r;
    try {
      r = pick.resume && !urls
        ? await window.lilhub.downloadResume(song.id, scope)
            .catch(() => ({ ok: false,
              error: 'sem-sessao' }))
        : await window.lilhub.downloadStart({
            id: song.id, title: song.title, kind: 'music',
            scope, urls, silent: true });
    } finally {
      clearInterval(monitor);
    }
    if (gen !== window.Account.generation()) return 'wait';
    const cur = downloadIndex('music').find(x =>
      x.id === song.id
      && String(x.profile || '') === String(profileId));
    if (r && r.ok) {
      if (!cur) {
        /* Apagaram enquanto baixava: arquivo nao fica. */
        await deleteDownloadFileIfFree(
          { id: song.id, profile: profileId,
            file: r.file }, scope);
        return 'done';
      }
      const promoted = cur.smart !== true;
      upsertDownload('music', Object.assign(
        smartSongJson(song), { profile: profileId },
        promoted ? {} : { smart: true },
        { state: 'done', pct: 100, file: r.file,
          url: r.url, size: r.size,
          smartAt: promoted ? (cur.smartAt || 0)
            : Date.now() }));
      smartClearFail(profileId, song.id);
      if (promoted) toast('Baixada: ' + song.title);
      if (!promoted)
        await enforceSmartCap(profileId, scope,
          [song.id, currentSong() && currentSong().id]);
      if (view === 'downloads')
        rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
      return 'done';
    }
    if (r && r.cancelled) return 'wait';
    if (r && r.paused) {
      if (!cur || cur.smart !== true) return 'wait';
      if (cur.userPaused) {
        upsertDownload('music', Object.assign({}, cur,
          { state: 'paused' }));
        return 'wait';
      }
      upsertDownload('music', Object.assign({}, cur,
        { state: 'paused', smart: true }));
      /* Espera o portao abrir e retoma da parte. */
      while (!stale()) {
        await smartSleep(5000);
        if (smartGateNow(profileId).ok) break;
      }
      if (stale()) return 'wait';
      const again = downloadIndex('music').find(x =>
        x.id === song.id
        && String(x.profile || '') === String(profileId));
      if (!again || again.smart !== true
          || again.userPaused) return 'wait';
      upsertDownload('music', Object.assign({}, again,
        { state: 'downloading' }));
      pick = Object.assign({}, pick, { resume: true });
      urls = null;
      continue;
    }
    if (r && r.error === 'sem-sessao' && pick.resume
        && !urls) {
      /* Pausa de sessao anterior: resolve e baixa de novo,
         ainda silencioso. */
      const res = await resolveSong(song).catch(() => null);
      if (stale()) return 'wait';
      urls = F.smartAudioOrder(((res && res.audio) || [])
        .filter(c => c && c.url
          && /^https?:/i.test(c.url)));
      if (urls.length) {
        pick = Object.assign({}, pick, { resume: false });
        continue;
      }
    }
    if (cur && cur.smart === true)
      removeDownloadEntry('music', song.id, profileId);
    smartRecordFail(profileId, song.id);
    return 'failed';
  }
}

/* ---------- busca ---------- */
const GENRE_WORDS = { terror: 'Horror', horror: 'Horror',
  comedia: 'Comedy', acao: 'Action', romance: 'Romance',
  suspense: 'Thriller', drama: 'Drama', animacao: 'Animation',
  crime: 'Crime', aventura: 'Adventure', fantasia: 'Fantasy',
  misterio: 'Mystery', familia: 'Family', guerra: 'War',
  faroeste: 'Western', documentario: 'Documentary',
  ficcao: 'Science Fiction', fantasia: 'Fantasy',
  aventura: 'Adventure', familia: 'Family', misterio: 'Mystery',
  guerra: 'War', historico: 'History', biografia: 'Biography',
  infantil: 'Kids', musica: 'Music' };
async function tmdbSearch(q, type) {
  for (const host of TMDB_HOSTS) {
    const o = await getJson(tmdbBase(host) + '/catalog/' + type
      + '/tmdb.search/search=' + encodeURIComponent(q) + '.json',
      12000);
    const out = [];
    ((o && o.metas) || []).forEach(m => {
      const it = parseMeta(m, type);
      if (it) out.push(it);
    });
    if (out.length) return kidsFilterItems(out);
  }
  return [];
}
const CINE_SEARCH_CATS = ['4K', 'Dorama', 'Anime', 'Terror',
  'Comédia', 'Ação', 'Romance', 'Suspense', 'Drama', 'Animação',
  'C-drama', 'Ficção científica'];
const cineSearchCats = () => kidsActive()
  ? ['Animação', 'Comédia', '4K'] : CINE_SEARCH_CATS;
function cineSearchHead(q) {
  return '<div class="cine-search-head">'
    + '<button class="mback" id="cs-back">' + icon('back')
    + ' Lil Cine</button>'
    + '<h1 class="cs-title">Buscar</h1>'
    + '<div class="cs-box">' + icon('search')
    + '<input id="cs-q" type="text" autocomplete="off" value="'
    + esc(q || '') + '" placeholder="Filme, série ou dorama…">'
    + (q ? '<button class="cs-clear" id="cs-clear" title="Limpar">'
      + icon('x') + '</button>' : '')
    + '</div><div id="cs-suggest" class="hidden"></div></div>';
}
function bindCineSearchHead() {
  const back = $('#cs-back'), input = $('#cs-q'),
    box = $('#cs-suggest'), clear = $('#cs-clear');
  if (back) back.onclick = () => setView('cine');
  if (clear) clear.onclick = () => renderCineSearch();
  if (!input) return;
  const hide = () => { if (box) { box.classList.add('hidden');
    box.innerHTML = ''; } };
  input.oninput = () => {
    const q = input.value.trim();
    if (!box || q.length < 2) { hide(); return; }
    const all = cineSearchCats().concat(recentSearches())
      .filter(x => norm(x).startsWith(norm(q))
        && norm(x) !== norm(q)).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x =>
      '<div data-q="' + esc(x) + '">' + icon('search') + '<span>'
      + esc(x.slice(0, q.length)) + '<b>'
      + esc(x.slice(q.length)) + '</b></span></div>').join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => runSearch(d.dataset.q, true);
    });
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && input.value.trim())
      runSearch(input.value, true);
    else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function renderCineSearch() {
  view = 'cine-search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  const el = $('#view');
  markViewScrollIntentional(true);
  el.onscroll = null; el.scrollTop = 0;
  const token = ++feedToken;
  const recent = recentSearches();
  el.innerHTML = cineSearchHead('')
    + (recent.length ? '<h2 class="sec">Buscas recentes</h2>'
      + '<div class="chips">' + recent.map(q =>
        '<button class="chip cs-recent">' + esc(q)
        + '</button>').join('') + '</div>' : '')
    + '<h2 class="sec">Explorar categorias</h2>'
    + '<div class="cs-cats">' + cineSearchCats().map((c, i) =>
      '<button class="cs-cat" data-cat="' + esc(c)
      + '" style="background:linear-gradient(135deg,'
      + ['#14532d','#7a1f3d','#1e3a5f','#4c1d95','#8a5a12',
         '#7c2d12'][i % 6] + ',#101017)"><span>' + esc(c)
      + '</span></button>').join('') + '</div>'
    + '<div id="cs-pop"><div class="loading">Carregando…</div></div>';
  bindCineSearchHead();
  el.querySelectorAll('.cs-recent').forEach(b =>
    b.onclick = () => runSearch(b.textContent, true));
  el.querySelectorAll('.cs-cat').forEach(b =>
    b.onclick = () => {
      if (b.dataset.cat === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(b.dataset.cat)])
        renderCategory(el, CAT_LABEL_KEY[norm(b.dataset.cat)]);
      else runSearch(b.dataset.cat, true);
    });
  const input = $('#cs-q');
  if (input) input.focus();
  try {
    const items = await catalogDense('movie', '', 0, 18);
    if (view !== 'cine-search' || token !== feedToken) return;
    const pop = $('#cs-pop');
    if (pop) {
      pop.innerHTML = gridHtml('Em alta agora', items.slice(0, 18));
      bindCards(pop);
    }
  } catch (e) {
    const pop = $('#cs-pop');
    if (pop) pop.innerHTML = '';
  }
}
/* ---------- busca universal (Bloco 2) ----------
   Um lugar so: Filmes, Series, Musicas e TV ao vivo,
   reaproveitando catalog/tmdbSearch/musicSearch/
   loadTvChannels (cache e dedupe que ja existiam).
   Progressiva por secao, com sequencia que cancela a
   renderizacao da busca velha e debounce na digitacao.
   Infantil rigoroso: video pelo filtro kids, TV so
   Infantil/Familia e musica fora (sem classificacao
   conhecida nao entra). */
let universalSeq = 0, universalTimer = 0;
function renderUniversalSearch(rawQ) {
  const q = String(rawQ || '').trim();
  view = 'search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.remove('on'));
  closeSearch();
  const el = $('#view');
  markViewScrollIntentional(true);
  el.onscroll = null; el.scrollTop = 0;
  const recent = recentSearches();
  el.innerHTML = '<div class="cine-search-head">'
    + '<h1 class="cs-title">Busca universal</h1>'
    + '<div class="cs-box">' + icon('search')
    + '<input id="uni-q" type="text" autocomplete="off" '
    + 'value="' + esc(q) + '" placeholder="'
    + esc(F.searchPlaceholder('universal')) + '">'
    + '<button class="cs-clear" id="uni-clear" '
    + 'title="Limpar">' + icon('x') + '</button></div>'
    + '<p class="muted uni-hint">Filmes, séries, músicas '
    + 'e TV ao vivo numa busca só.'
    + (weakNetOn()
      ? ' Internet fraca ativa: menos buscas em paralelo.'
      : '')
    + (kidsActive()
      ? ' Perfil infantil: só conteúdo permitido entra.'
      : '')
    + '</p></div><div id="uni-results"></div>';
  const input = $('#uni-q');
  input.focus();
  if (q) input.select();
  $('#uni-clear').onclick = () => {
    input.value = '';
    renderUniversalSearch('');
  };
  input.oninput = () => {
    clearTimeout(universalTimer);
    const value = input.value.trim();
    if (value.length < 2) {
      universalSeq++;
      drawUniversalIdle();
      return;
    }
    /* Debounce: digitar nao dispara rede a cada tecla. */
    universalTimer = setTimeout(
      () => runUniversalSearch(value), 500);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && input.value.trim()) {
      clearTimeout(universalTimer);
      saveRecentSearch(input.value.trim());
      runUniversalSearch(input.value.trim());
    } else if (e.key === 'Escape') input.blur();
  };
  if (q) runUniversalSearch(q);
  else drawUniversalIdle();
  function drawUniversalIdle() {
    const box = $('#uni-results');
    if (!box || view !== 'search') return;
    box.innerHTML = (recent.length
      ? '<h2 class="sec">Buscas recentes</h2>'
        + '<div class="chips">' + recent.map(x =>
            '<button class="chip uni-recent">' + esc(x)
            + '</button>').join('') + '</div>' : '')
      + '<div class="mempty"><b>O que você procura?</b>'
      + '<p>Digite pelo menos duas letras. Os resultados '
      + 'chegam agrupados: filmes, séries, músicas e '
      + 'canais de TV ao vivo.</p></div>';
    box.querySelectorAll('.uni-recent').forEach(b => {
      b.onclick = () => {
        input.value = b.textContent;
        saveRecentSearch(b.textContent);
        runUniversalSearch(b.textContent);
      };
    });
  }
}
async function runUniversalSearch(rawQ) {
  const q = String(rawQ || '').trim();
  if (!q || view !== 'search') return;
  const seq = ++universalSeq;
  const box = $('#uni-results');
  if (!box) return;
  const sections = [['movie', 'Filmes'], ['series', 'Séries'],
    ['music', 'Músicas'], ['tv', 'TV ao vivo']];
  box.innerHTML = sections.map(([id, label]) =>
    '<section data-uni="' + id + '"><h2 class="sec">'
    + label + '</h2><div class="loading">Buscando…</div>'
    + '</section>').join('');
  const slot = id => box.querySelector(
    '[data-uni="' + id + '"]');
  const uniGen = window.Account.generation();
  const uniProfile = activeProfileId();
  const alive = () => seq === universalSeq
    && uniGen === window.Account.generation()
    && uniProfile === activeProfileId()
    && view === 'search' && box.isConnected;
  let any = false, failed = 0;
  const fillEmpty = (id, label) => {
    if (slot(id)) slot(id).innerHTML = '<h2 class="sec">'
      + label + '</h2><p class="muted">Nada aqui pra “'
      + esc(q) + '”.</p>';
  };
  const fillError = (id, label) => {
    failed++;
    if (slot(id)) slot(id).innerHTML = '<h2 class="sec">'
      + label + '</h2><p class="muted">Não carregou '
      + 'agora.</p><button class="btn" data-uni-retry="1">'
      + 'Tentar de novo</button>';
    const rb = slot(id)
      && slot(id).querySelector('[data-uni-retry]');
    if (rb) rb.onclick = () => runUniversalSearch(q);
  };
  const nq = norm(q);
  let special = '';
  if (/(^| )c ?drama/.test(nq) || nq.includes('drama chines')
      || nq.includes('serie chinesa')) special = 'cdrama';
  else if (nq.includes('dorama') || nq.includes('kdrama')
      || nq.includes('k drama')) special = 'dorama';
  else if (nq.includes('anime')) special = 'anime';
  const genres = Object.keys(GENRE_WORDS)
    .filter(w => new RegExp('(^| )' + w + '( |$)').test(nq))
    .map(w => GENRE_WORDS[w]);
  const titleJob = type => async () => {
    try {
      let items = [];
      if (special === 'dorama' || special === 'cdrama') {
        if (type === 'series') {
          items = await curatedRow(special === 'cdrama'
            ? DATA.cdramas : DATA.doramas);
          if (genres.length) items = items.filter(i =>
            (i.genres || []).some(g => genres.includes(g)));
        }
      } else if (genres.length
          && nq.split(' ').length <= 4 && !special) {
        items = await catalog(type, 'genre='
          + encodeURIComponent(genres[0]));
        if (genres.length > 1) items = items.filter(i =>
          genres.every(g => (i.genres || []).includes(g)));
      } else {
        const jobs = [
          () => catalog(type, 'search='
            + encodeURIComponent(q)),
          () => tmdbSearch(q, type)];
        if (special === 'anime' && type === 'series')
          jobs.push(() => catalog('series', 'search='
            + encodeURIComponent(q) + '&genre=Animation'));
        const parts = await runLimited(jobs,
          weakNet().searchConcurrency);
        items = parts.flatMap(x => x || []);
      }
      if (!alive()) return;
      const grouped = F.groupUniversalResults(
        { [type]: items }, { profile: activeProfileSafe() });
      const list = grouped[type];
      if (!list.length) {
        fillEmpty(type, type === 'movie' ? 'Filmes' : 'Séries');
        return;
      }
      any = true;
      slot(type).innerHTML = rowHtml(
        type === 'movie' ? 'Filmes' : 'Séries', list);
      bindCards(slot(type));
    } catch (e) {
      if (alive())
        fillError(type, type === 'movie' ? 'Filmes' : 'Séries');
    }
  };
  const musicJob = async () => {
    if (kidsActive()) {
      if (!alive()) return;
      slot('music').innerHTML = '<h2 class="sec">Músicas</h2>'
        + '<p class="muted">Músicas não entram na busca do '
        + 'perfil infantil: sem classificação conhecida, '
        + 'ficam fora por segurança.</p>';
      return;
    }
    try {
      const [songsRaw, albumsRaw, playlistsRaw] =
        await runLimited([
        () => musicSearch(q),
        () => window.lilhub.ytmAlbums(q, 40)
          .catch(() => []),
        () => window.lilhub.ytmPlaylists(q, 12)
          .catch(() => []),
      ], weakNet().searchConcurrency);
      if (!alive()) return;
      const songs = sortSongsForQuery(
        R.rankSongs(songsRaw || [], activeTaste(),
          { limit: 30 }), q);
      const albums = sortAlbumsForQuery(
        mergeSongAlbums(albumsRaw || [], songs), q, songs)
        .slice(0, 24);
      const grouped = F.groupUniversalResults(
        { music: songs, albums,
          playlists: F.dedupeYtmPlaylists(playlistsRaw,
            albums.map(a => a.browseId), 12) },
        { profile: activeProfileSafe() });
      if (!grouped.music.length && !grouped.albums.length
          && !grouped.playlists.length) {
        fillEmpty('music', 'Músicas');
        return;
      }
      any = true;
      const bestAlbum = exactAlbumForQuery(
        grouped.albums, q, grouped.music);
      const restAlbums = bestAlbum
        ? grouped.albums.filter(a => a !== bestAlbum)
        : grouped.albums;
      const artistHit = artistHitForQuery(grouped.music, q);
      slot('music').innerHTML = '<h2 class="sec">Músicas</h2>'
        + (bestAlbum
          ? '<button class="artist-hit" id="uni-album-open">'
            + (bestAlbum.image
              ? '<img loading="lazy" decoding="async" '
                + 'style="border-radius:8px" src="'
                + esc(F.coverPick(bestAlbum.image, 544)) + '" alt="">' : '')
            + '<span><b>' + esc(bestAlbum.title) + '</b>'
            + '<small>Melhor resultado · '
            + esc(bestAlbum.subtitle
              || ('Álbum · ' + albumArtistName(bestAlbum)))
            + '</small></span>' + icon('fwd') + '</button>'
          : '')
        + (artistHit
          ? '<button class="artist-hit" id="uni-artist-open">'
            + '<img loading="lazy" decoding="async" src="'
            + esc(songImage(artistHit, 544)) + '" alt="">'
            + '<span><b>'
            + esc(R.cleanArtist(artistHit.artist)) + '</b>'
            + '<small>Artista · álbuns e populares</small>'
            + '</span>' + icon('fwd') + '</button>' : '')
        + (restAlbums.length
          ? musicSection('Álbuns',
              '<div class="mrow" id="uni-albums">'
              + restAlbums.map((a, i) => browseCard(a, i))
                .join('') + '</div>') : '')
        + (grouped.playlists.length
          ? musicSection('Playlists',
              '<div class="mrow" id="uni-playlists">'
              + grouped.playlists.map((it, i) =>
                  browseCard(it, i)).join('') + '</div>')
          : '')
        + (grouped.music.length
          ? '<div class="search-songs">'
            + grouped.music.map((s, i) => songRow(s, i))
              .join('') + '</div>' : '');
      const ab = slot('music').querySelector('#uni-album-open');
      if (ab && bestAlbum) ab.onclick = () =>
        openBrowseCollection(bestAlbum, false,
          () => runUniversalSearch(q));
      const ah = slot('music')
        .querySelector('#uni-artist-open');
      if (ah && artistHit) ah.onclick = () => openArtist(
        { name: R.cleanArtist(artistHit.artist),
          id: artistHit.artistId || '',
          image: songImage(artistHit) },
        { back: () => runUniversalSearch(q) });
      bindBrowseCards(slot('music').querySelector('#uni-albums'),
        restAlbums, () => runUniversalSearch(q));
      bindBrowseCards(
        slot('music').querySelector('#uni-playlists'),
        grouped.playlists, () => runUniversalSearch(q));
      bindSongs(slot('music').querySelector('.search-songs'),
        grouped.music);
    } catch (e) {
      if (alive()) fillError('music', 'Músicas');
    }
  };
  const tvJob = async () => {
    try {
      const [loaded, addonHits] = await Promise.all([
        loadTvChannels(),
        fetchAllAddonTvChannels(q).catch(() => [])]);
      if (!alive()) return;
      const all = F.groupTvChannels(
        (loaded || []).concat(addonHits || []),
        { deadUrls: TV_DEAD, favKeys: tvFavKeys() });
      const tokens = nq.split(' ').filter(Boolean);
      const favKeys = tvFavKeys();
      const found = (all || []).filter(c => {
        const hay = norm(c.name + ' ' + tvGroup(c) + ' '
          + (c.source || ''));
        return tokens.every(t => hay.includes(t));
      }).sort((a, b) =>
        (tvIsFav(b, favKeys) ? 1 : 0)
          - (tvIsFav(a, favKeys) ? 1 : 0)
        || tvRank(a) - tvRank(b)
        || a.name.localeCompare(b.name, 'pt-BR'));
      const grouped = F.groupUniversalResults(
        { tv: found.map(c => Object.assign({}, c,
            { group: tvGroup(c) })) },
        { profile: activeProfileSafe() });
      if (!grouped.tv.length) {
        fillEmpty('tv', 'TV ao vivo');
        return;
      }
      any = true;
      slot('tv').innerHTML = '<h2 class="sec">TV ao vivo</h2>'
        + '<div class="chan-grid">'
        + grouped.tv.map((c, i) =>
            '<div class="chan" data-uni-chan="' + i + '">'
            + (c.logo
              ? '<img loading="lazy" decoding="async" src="'
                + esc(c.logo) + '" alt="" '
                + 'class="js-remove-on-error">'
              : '<div class="chan-noimg">'
                + esc(c.name.slice(0, 1).toUpperCase())
                + '</div>')
            + '<div class="chan-meta"><div class="ct">'
            + esc(c.name) + '</div><div class="cs">'
            + esc(tvGroup(c)) + ' · ' + esc(c.source || '')
            + '</div></div></div>').join('')
        + '</div>';
      slot('tv').querySelectorAll('[data-uni-chan]')
        .forEach(ch => {
          ch.onclick = () =>
            playTvChannel(grouped.tv[Number(ch.dataset.uniChan)]);
        });
    } catch (e) {
      if (alive()) fillError('tv', 'TV ao vivo');
    }
  };
  await runLimited([titleJob('movie'), titleJob('series'),
    musicJob, tvJob], weakNet().searchConcurrency);
  if (!alive()) return;
  if (!any && !failed) {
    box.innerHTML = '<div class="mempty">'
      + '<b>Nada encontrado pra “' + esc(q) + '”</b>'
      + '<p>Tenta o nome em português ou o original, ou '
      + 'um pedaço menor do nome.</p>'
      + '<button class="btn green" id="uni-retry">'
      + 'Tentar de novo</button></div>';
    const rb = box.querySelector('#uni-retry');
    if (rb) rb.onclick = () => runUniversalSearch(q);
  }
}

async function runSearch(rawQ, cineOnly) {
  const q = String(rawQ || '').trim();
  if (!q) return;
  $('#suggest').style.display = 'none';
  /* Fora do Cine, buscar e a busca universal agrupada. */
  if (!cineOnly) { renderUniversalSearch(q); return; }
  view = cineOnly ? 'cine-search' : 'search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on',
      cineOnly && b.dataset.view === 'cine'));
  const el = $('#view');
  markViewScrollIntentional(true);
  el.onscroll = null; el.scrollTop = 0;
  el.innerHTML = (cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>') + '<div class="loading">Buscando…</div>';
  if (cineOnly) bindCineSearchHead();
  const nq = norm(q);
  if (nq === '4k' || nq === 'filme 4k' || nq === 'filmes 4k') {
    render4k(el); return;
  }
  if (cineOnly && CAT_LABEL_KEY[nq]) {
    renderCategory(el, CAT_LABEL_KEY[nq]); return;
  }
  let special = '';
  if (/(^| )c ?drama/.test(nq) || nq.includes('drama chines')
      || nq.includes('serie chinesa')) special = 'cdrama';
  else if (nq.includes('dorama') || nq.includes('kdrama')
      || nq.includes('k drama')) special = 'dorama';
  else if (nq.includes('anime')) special = 'anime';
  const genres = Object.keys(GENRE_WORDS)
    .filter(w => new RegExp('(^| )' + w + '( |$)').test(nq))
    .map(w => GENRE_WORDS[w]);
  const wantMovie = /(^| )filme/.test(nq);
  const wantSeries = /(^| )(serie|series)/.test(nq);
  let sections = [];
  const songJob = cineOnly
    ? Promise.resolve(['Músicas', [], 'songs'])
    : musicSearch(q).then(songs => ['Músicas',
        sortSongsForQuery(R.rankSongs(songs, activeTaste(),
          { limit: 30 }), q), 'songs']);
  const albumJob = cineOnly ? Promise.resolve([])
    : window.lilhub.ytmAlbums(q, 40).catch(() => []);
  if (special === 'dorama' || special === 'cdrama') {
    let items = await curatedRow(
      special === 'cdrama' ? DATA.cdramas : DATA.doramas);
    if (genres.length) items = items.filter(i =>
      (i.genres || []).some(g => genres.includes(g)));
    sections.push([special === 'cdrama' ? 'C-dramas' : 'Doramas',
      items]);
  } else if (genres.length && nq.split(' ').length <= 4 && !special) {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    for (const t of types) {
      let items = await catalog(t, 'genre='
        + encodeURIComponent(genres[0]));
      if (genres.length > 1) items = items.filter(i =>
        genres.every(g => (i.genres || []).includes(g)));
      sections.push([(t === 'movie' ? 'Filmes' : 'Séries')
        + ' · ' + genres.map(genrePt).join(' + '), items]);
    }
  } else {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    const jobs = [];
    types.forEach(t => {
      jobs.push(catalog(t, 'search=' + encodeURIComponent(q))
        .then(items => [(t === 'movie' ? 'Filmes' : 'Séries'), items]));
      jobs.push(tmdbSearch(q, t).then(items =>
        ['Em português · ' + (t === 'movie' ? 'Filmes' : 'Séries'),
          items]));
    });
    if (special === 'anime')
      jobs.push(catalog('series', 'search=' + encodeURIComponent(q)
        + '&genre=Animation').then(items => ['Animes', items]));
    sections = await Promise.all(jobs);
  }
  const songSection = await songJob;
  sections.push(songSection);
  const searchAlbums = cineOnly ? []
    : sortAlbumsForQuery(
        mergeSongAlbums(await albumJob, songSection[1]), q,
        songSection[1]).slice(0, 24);
  const bestAlbum = exactAlbumForQuery(searchAlbums, q,
    songSection[1]);
  const restAlbums = bestAlbum
    ? searchAlbums.filter(a => a !== bestAlbum) : searchAlbums;
  const artistHit = cineOnly ? null
    : artistHitForQuery(songSection[1], q);
  if (view !== (cineOnly ? 'cine-search' : 'search')) return;
  const seen = new Set();
  let html = cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>';
  let any = false;
  const songSections = [];
  if (bestAlbum || artistHit) {
    any = true;
    if (bestAlbum)
      html += '<button class="artist-hit" id="s-album-open">'
        + (bestAlbum.image
          ? '<img loading="lazy" decoding="async" style="border-radius:8px" src="'
            + esc(F.coverPick(bestAlbum.image, 544)) + '" alt="">' : '')
        + '<span><b>' + esc(bestAlbum.title) + '</b>'
        + '<small>Melhor resultado · '
        + esc(bestAlbum.subtitle
          || ('Álbum · ' + albumArtistName(bestAlbum)))
        + '</small></span>' + icon('fwd') + '</button>';
    if (artistHit)
      html += '<button class="artist-hit" id="s-artist-open">'
        + '<img loading="lazy" decoding="async" src="' + esc(songImage(artistHit, 544)) + '" alt="">'
        + '<span><b>' + esc(R.cleanArtist(artistHit.artist))
        + '</b><small>Artista · ver página com álbuns, '
        + 'populares e história</small></span>'
        + icon('fwd') + '</button>';
  }
  sections.forEach(([title, items, kind]) => {
    if (kind === 'songs') {
      if (restAlbums.length) {
        any = true;
        html += musicSection('Álbuns',
          '<div class="mrow" id="s-albums">'
          + restAlbums.map((a, i) => browseCard(a, i)).join('')
          + '</div>');
      }
      if (items.length) {
        any = true;
        songSections.push(items);
        html += '<h2 class="sec">' + esc(title) + '</h2>'
          + '<div class="search-songs">'
          + items.map((s, i) => songRow(s, i)).join('') + '</div>';
      }
      return;
    }
    const fresh = items.filter(i => {
      const k = i.type + '|' + (i.imdbId || i.id);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 24);
    if (fresh.length) { any = true; html += cineOnly
      ? gridHtml(title, fresh) : rowHtml(title, fresh); }
  });
  if (!any) html += '<p class="muted">Nada encontrado pra “'
    + esc(q) + '”. Tenta o nome em português ou o original.</p>';
  el.innerHTML = html;
  if (cineOnly) bindCineSearchHead();
  bindCards(el);
  const sab = $('#s-album-open');
  if (sab && bestAlbum) sab.onclick = () =>
    openBrowseCollection(bestAlbum, false, () => runSearch(q));
  const sah = $('#s-artist-open');
  if (sah && artistHit) sah.onclick = () => openArtist(
    { name: R.cleanArtist(artistHit.artist),
      id: artistHit.artistId || '', image: songImage(artistHit) },
    { back: () => runSearch(q) });
  bindBrowseCards($('#s-albums'), restAlbums, () => runSearch(q));
  songSections.forEach(songs =>
    bindSongs(el.querySelector('.search-songs'), songs));
}


/* ---------- categorias pre-carregadas + 4K ----------
   Ao abrir o app, em segundo plano e sem mostrar nada, as
   categorias enchem o cache (centenas de titulos certos do
   genero, conferidos um a um) e a conferencia 4K roda junto.
   Apertar numa categoria abre de cara do cache e rola infinito
   paginando mais. Nas aberturas seguintes so as primeiras
   paginas sao conferidas de novo, pra entrar o que e novo. */
const CAT_DEFS = [
  { key: 'dorama', label: 'Dorama', sub: 'Séries coreanas pra maratonar',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Korean' },
      { kind: 'curated', titles: 'doramas' }] },
  { key: 'anime', label: 'Anime', sub: 'Animação japonesa, dublado e legendado',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Japanese',
        needAnim: true },
      { kind: 'tmdb-lang', type: 'movie', lang: 'Japanese',
        needAnim: true }] },
  { key: 'cdrama', label: 'C-drama', sub: 'Séries chinesas',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Chinese' },
      { kind: 'curated', titles: 'cdramas' }] },
  { key: 'terror', label: 'Terror', genre: 'Horror' },
  { key: 'comedia', label: 'Comédia', genre: 'Comedy' },
  { key: 'acao', label: 'Ação', genre: 'Action' },
  { key: 'romance', label: 'Romance', genre: 'Romance' },
  { key: 'suspense', label: 'Suspense', genre: 'Thriller' },
  { key: 'drama', label: 'Drama', genre: 'Drama' },
  { key: 'animacao', label: 'Animação', genre: 'Animation' },
  { key: 'ficcao', label: 'Ficção científica',
    genre: 'Science Fiction', alias: 'Sci-Fi' },
];
CAT_DEFS.forEach(d => {
  if (d.genre && !d.sources) {
    d.sub = 'Filmes e séries de ' + d.label.toLowerCase();
    d.sources = [{ kind: 'cinemeta', type: 'movie', genre: d.genre,
        alias: d.alias },
      { kind: 'cinemeta', type: 'series', genre: d.genre,
        alias: d.alias }];
  }
});
const catByKey = k => CAT_DEFS.find(d => d.key === k);
const CAT_LABEL_KEY = {};
CAT_DEFS.forEach(d => { CAT_LABEL_KEY[norm(d.label)] = d.key; });
CAT_LABEL_KEY['c drama'] = 'cdrama';
CAT_LABEL_KEY['k drama'] = 'dorama';
CAT_LABEL_KEY['kdrama'] = 'dorama';
CAT_LABEL_KEY['doramas'] = 'dorama';
CAT_LABEL_KEY['animes'] = 'anime';

let catCache = {};
try { catCache = JSON.parse(
  localStorage.getItem('pc_cat_cache_v1') || '{}'); } catch (e) {}
let catCacheSaveTimer = 0;
function saveCatCache() {
  clearTimeout(catCacheSaveTimer);
  catCacheSaveTimer = setTimeout(() => {
    try { localStorage.setItem('pc_cat_cache_v1',
      JSON.stringify(catCache)); } catch (e) {}
  }, 800);
}
function compactItem(it) {
  return { id: it.id, type: it.type, title: it.title,
    origTitle: it.origTitle || it.title, poster: it.poster,
    backdrop: it.backdrop, genres: (it.genres || []).slice(0, 4),
    year: it.year || '', rating: it.rating || 0,
    ageRating: it.ageRating || '',
    imdbId: it.imdbId || '', animeOrigin: !!it.animeOrigin,
    syn: String(it.syn || '').slice(0, 220),
    has4k: !!it.has4k };
}
function catEntry(key) {
  if (!catCache[key]) catCache[key] = { at: 0, skips: {},
    done: {}, items: [] };
  return catCache[key];
}
const itemDedupeKey = it => it.type + '|'
  + (it.imdbId || it.id);
function catAddItems(entry, items, front) {
  const seen = new Set(entry.items.map(itemDedupeKey));
  const fresh = [];
  items.forEach(it => {
    const k = itemDedupeKey(it);
    if (!seen.has(k) && it.poster && it.title) {
      seen.add(k); fresh.push(compactItem(it));
    }
  });
  if (front) entry.items = fresh.concat(entry.items);
  else entry.items = entry.items.concat(fresh);
  entry.items = entry.items.slice(0, 600);
  if (fresh.length) saveCatCache();
  return fresh.length;
}
async function catFetchPage(def, srcIdx, skip) {
  const src = def.sources[srcIdx];
  if (!src) return [];
  if (src.kind === 'curated') {
    if (skip > 0) return [];
    return curatedRow(DATA[src.titles] || []);
  }
  if (src.kind === 'cinemeta') {
    const items = await catalog(src.type,
      'genre=' + encodeURIComponent(src.genre), skip);
    /* Sem errar nenhum: so entra quem tem o genero na ficha. */
    return items.filter(it => (it.genres || [])
      .some(g => g === src.genre || g === src.alias));
  }
  if (src.kind === 'tmdb-lang') {
    for (const host of TMDB_HOSTS) {
      const o = await getJson(tmdbBase(host) + '/catalog/'
        + src.type + '/tmdb.language/genre='
        + encodeURIComponent(src.lang)
        + (skip ? '&skip=' + skip : '') + '.json', 9000);
      const out = [];
      ((o && o.metas) || []).forEach(m => {
        const it = parseMeta(m, src.type);
        if (!it) return;
        const gs = it.genres || [];
        if (gs.some(g => /reality|news|talk/i.test(g))) return;
        if (src.needAnim && !gs.some(g =>
            /anim/i.test(g))) return;
        if (src.lang === 'Japanese' && src.needAnim)
          it.animeOrigin = true;
        out.push(it);
      });
      if (out.length) return out;
    }
    return [];
  }
  return [];
}
const catPageStep = src => src.kind === 'cinemeta' ? 50
  : src.kind === 'tmdb-lang' ? 20 : 1;
const idleWait = ms => new Promise(r =>
  setTimeout(r, ms || 0));
const mediaBusy = () => {
  const v = $('#video');
  return (v && !v.paused && !$('#player').classList
      .contains('hidden'))
    || (typeof audio === 'function' && currentSong()
      && !audio().paused);
};
/* Enche uma categoria ate o alvo, pagina a pagina, cedendo a
   vez pra interface entre paginas. */
const catFillLocks = {};
async function catFill(def, target, refreshNew, onProgress) {
  if (catFillLocks[def.key]) {
    await catFillLocks[def.key].catch(() => {});
    if (catEntry(def.key).items.length >= target)
      return catEntry(def.key);
  }
  const job = (async () => {
    const entry = catEntry(def.key);
    if (refreshNew) {
      await Promise.all(def.sources.map(async (src, s) => {
        if (src.kind === 'curated') return;
        const items = await catFetchPage(def, s, 0)
          .catch(() => []);
        if (items.length) catAddItems(entry, items, true);
      }));
      entry.at = Date.now();
      saveCatCache();
    }
    const fillSource = async s => {
      let guard = 0;
      while (entry.items.length < target && guard++ < 40) {
        if (entry.done[s]) return;
        while (mediaBusy()) await idleWait(1500);
        const step = catPageStep(def.sources[s]);
        const base = entry.skips[s] || 0;
        const skips = def.sources[s].kind === 'curated'
          ? [0] : [base, base + step, base + step * 2];
        const pages = await Promise.all(skips.map(skip =>
          catFetchPage(def, s, skip).catch(() => [])));
        entry.skips[s] = base + step * skips.length;
        let added = 0;
        pages.forEach(items => {
          added += catAddItems(entry, items, false);
        });
        if (added && onProgress) onProgress(entry);
        if (!added && base > 0) { entry.done[s] = true; return; }
        if (!added) await idleWait(600);
        saveCatCache();
        await idleWait(80);
      }
    };
    await Promise.all(def.sources.map((_, s) => fillSource(s)));
    entry.at = Date.now();
    saveCatCache();
    return entry;
  })();
  catFillLocks[def.key] = job;
  try { return await job; }
  finally {
    if (catFillLocks[def.key] === job)
      delete catFillLocks[def.key];
  }
}
let catPreloadStarted = false;
async function preloadCategories() {
  if (catPreloadStarted) return;
  /* Internet fraca: nada de pre-busca de categoria/4K;
     abre sob demanda quando a pessoa entrar. */
  if (!weakNet().preloadCategories) return;
  catPreloadStarted = true;
  await idleWait(600);
  /* Tres categorias por vez, sem pesar: a tela abre normal e
     o cache enche por tras. Primeira passada deixa todas com
     centenas; a segunda aprofunda. */
  const pass = async target => {
    const queue = CAT_DEFS.slice();
    const worker = async () => {
      while (queue.length) {
        const def = queue.shift();
        const had = catEntry(def.key).items.length;
        try {
          await catFill(def, target, had > 0 && target <= 160);
        } catch (e) {}
        await idleWait(200);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  await pass(160);
  preload4k(72).catch(() => {});
  await pass(360);
}
function catHeadHtml(title, sub, count) {
  return '<div class="cat-head">'
    + '<button class="cat-back" id="cat-back" title="Voltar '
    + 'para o Lil Cine">' + icon('back')
    + '<span>Voltar</span></button>'
    + '<div class="cat-head-info">'
    + '<div class="cat-tag">Lil Cine</div>'
    + '<h1>' + esc(title) + '</h1>'
    + '<p>' + esc(sub || '') + '</p></div>'
    + '<div class="cat-count"><b>' + count + '</b><span>'
    + (count === 1 ? 'título' : 'títulos') + '</span></div>'
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div>';
}
function bindCatBack(el) {
  const b = el.querySelector('#cat-back');
  if (b) b.onclick = () => {
    markViewScrollIntentional(true);
    cineRestoreScroll = cineHomeScroll;
    view = 'cine';
    cineSub = { kind: 'home', key: '' };
    document.querySelectorAll('.nav').forEach(x =>
      x.classList.toggle('on', x.dataset.view === 'cine'));
    clearInterval(heroTimer);
    el.onscroll = null;
    closeSearch();
    renderCine(el);
  };
}
async function renderCategory(el, key, restoreTop) {
  const def = catByKey(key);
  if (!def) return;
  const token = ++feedToken;
  markViewScrollIntentional(true);
  if (cineSub.kind === 'home' && view === 'cine'
      && restoreTop == null)
    cineHomeScroll = el.scrollTop;
  view = 'cine';
  cineSub = { kind: 'category', key };
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  if (restoreTop == null) el.scrollTop = 0;
  const entry = catEntry(key);
  let shown = 0;
  /* Cache de categoria pode ter vindo do perfil adulto:
     infantil filtra na entrega, sem apagar o cache. */
  const visibleItems = () => kidsFilterItems(entry.items);
  el.innerHTML = catHeadHtml(def.label, def.sub,
      visibleItems().length)
    + '<div class="cine-grid cat-grid" id="cat-grid"></div>'
    + (entry.items.length ? ''
      : '<div class="loading cat-loading">Carregando '
        + esc(def.label) + '…'
        + '<div class="cat-skeleton">'
        + '<span></span>'.repeat(12) + '</div></div>');
  bindCatBack(el);
  const grid = el.querySelector('#cat-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const visible = visibleItems();
    const slice = visible.slice(shown, shown + 60)
      .map(it => {
        const x = Object.assign({}, it);
        if (key === 'anime') x.animeOrigin = true;
        return ptPrepare(x);
      });
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = visible.length;
    return slice.length;
  };
  drawMore();
  if (restoreTop != null && restoreTop > 0) {
    let guard = 0;
    while (el.scrollHeight - el.clientHeight < restoreTop
        && drawMore() && guard++ < 12) {}
    el.scrollTop = restoreTop;
  }
  viewScrollSettled(el);
  let filling = false;
  const ensure = async () => {
    if (filling) return;
    filling = true;
    try {
      /* Progressivo: desenha a cada leva que chega, sem
         esperar encher centenas de titulos (era a lentidao
         da primeira abertura). */
      const paint = () => {
        if (token !== feedToken || view !== 'cine'
            || cineSub.key !== key) return;
        const loading = el.querySelector('.loading');
        if (loading && entry.items.length) loading.remove();
        drawMore();
      };
      /* Infantil: o alvo e titulo VISIVEL (permitido), nao
         bruto; senao Animacao/Comedia param com meia duzia
         depois do filtro. Teto bruto evita rede infinita. */
      await catFill(def, kidsActive()
        ? Math.max(360, shown + 240)
        : Math.max(160, shown + 120), false, paint);
      paint();
      /* Aprofunda por tras sem segurar a tela. */
      catFill(def, kidsActive() ? 600 : 360, false, paint)
        .catch(() => {});
    } catch (e) {} finally { filling = false; }
  };
  ensure();
  let scrollRaf = 0;
  el.onscroll = () => {
    if (token !== feedToken || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (token !== feedToken) return;
      if (el.scrollTop + el.clientHeight
          > el.scrollHeight - 900) {
        if (!drawMore()) ensure();
        else if (shown > entry.items.length - 120) ensure();
      }
    });
  };
}

/* ---------- categoria 4K ----------
   So entra filme com fonte 2160p/4K confirmada nos addons
   (rotulo da fonte). A conferencia comeca ao abrir o app, por
   tras, sem mostrar nada; apertar em 4K abre de cara com os
   confirmados (semente embutida + cache deste PC). */
const SEED_4K = [{"id":"tt4154796","type":"movie","title":"Avengers: Endgame","origTitle":"Avengers: Endgame","poster":"https://images.metahub.space/poster/small/tt4154796/img","backdrop":"https://images.metahub.space/background/medium/tt4154796/img","genres":["Action","Adventure","Sci-Fi"],"year":"2019","rating":8.4,"imdbId":"tt4154796","syn":"After the devastating events of Avengers: Infinity War (2018), the universe is in ruins. With the help of remaining allies, the Avengers assemble once more in order to reverse Thanos' actions and restore balance to the u","has4k":true},{"id":"tt26657236","type":"movie","title":"Backrooms","origTitle":"Backrooms","poster":"https://images.metahub.space/poster/small/tt26657236/img","backdrop":"https://images.metahub.space/background/medium/tt26657236/img","genres":["Horror","Sci-Fi","Thriller"],"year":"2026","rating":6.7,"imdbId":"tt26657236","syn":"Clark, an angry architect, chases the source of impossible power failures when a glowing gap opens in his basement, but the yellow maze beyond it threatens his sanity, his friends, and Mary.","has4k":true},{"id":"tt4481414","type":"movie","title":"Gifted","origTitle":"Gifted","poster":"https://images.metahub.space/poster/small/tt4481414/img","backdrop":"https://images.metahub.space/background/medium/tt4481414/img","genres":["Drama"],"year":"2017","rating":7.6,"imdbId":"tt4481414","syn":"Frank, a single man raising his child prodigy niece Mary, is drawn into a custody battle with his mother.","has4k":true},{"id":"tt32261958","type":"movie","title":"Verity","origTitle":"Verity","poster":"https://images.metahub.space/poster/small/tt32261958/img","backdrop":"https://images.metahub.space/background/medium/tt32261958/img","genres":["Crime","Drama","Mystery"],"year":"2026","rating":0,"imdbId":"tt32261958","syn":"Lowen Ashleigh gets hired by Jeremy Crawford to ghostwrite novels for his bestselling author wife Verity, who's unable to finish after an accident. Lowen uncovers Verity's disturbing truths while residing at the Crawford","has4k":true},{"id":"tt14413964","type":"movie","title":"Steps","origTitle":"Steps","poster":"https://images.metahub.space/poster/small/tt14413964/img","backdrop":"https://images.metahub.space/background/medium/tt14413964/img","genres":["Animation","Adventure","Comedy"],"year":"2026","rating":0,"imdbId":"tt14413964","syn":"Blamed for magical mischief at the Royal Ball, stepsister Lilith turns her sister into a frog. She must work with Cinderella and a troll to save the kingdom and prove villains deserve happy endings too.","has4k":true},{"id":"tt20969586","type":"movie","title":"Thunderbolts*","origTitle":"Thunderbolts*","poster":"https://images.metahub.space/poster/small/tt20969586/img","backdrop":"https://images.metahub.space/background/medium/tt20969586/img","genres":["Action","Adventure","Crime"],"year":"2025","rating":7.1,"imdbId":"tt20969586","syn":"After finding themselves ensnared in a death trap, an unconventional team of antiheroes must go on a dangerous mission that will force them to confront the darkest corners of their pasts.","has4k":true},{"id":"tt4729430","type":"movie","title":"Klaus","origTitle":"Klaus","poster":"https://images.metahub.space/poster/small/tt4729430/img","backdrop":"https://images.metahub.space/background/medium/tt4729430/img","genres":["Animation","Adventure","Comedy"],"year":"2019","rating":8.2,"imdbId":"tt4729430","syn":"A simple act of kindness always sparks another, even in a frozen, faraway place. When Smeerensburg's new postman, Jesper, befriends toymaker Klaus, their gifts melt an age-old feud and deliver a sleigh full of holiday tr","has4k":true},{"id":"tt0338348","type":"movie","title":"The Polar Express","origTitle":"The Polar Express","poster":"https://images.metahub.space/poster/small/tt0338348/img","backdrop":"https://images.metahub.space/background/medium/tt0338348/img","genres":["Animation","Adventure","Family"],"year":"2004","rating":6.6,"imdbId":"tt0338348","syn":"On Christmas Eve, a young boy embarks on a magical adventure to the North Pole on the Polar Express, while learning about friendship, bravery, and the spirit of Christmas.","has4k":true},{"id":"tt34379051","type":"movie","title":"By Any Means","origTitle":"By Any Means","poster":"https://images.metahub.space/poster/small/tt34379051/img","backdrop":"https://images.metahub.space/background/medium/tt34379051/img","genres":["Action","Crime","Thriller"],"year":"2026","rating":0,"imdbId":"tt34379051","syn":"A notorious mafia hitman and a young Black FBI agent team up to investigate the murders of civil rights leaders in 1966 Mississippi.","has4k":true},{"id":"tt0111161","type":"movie","title":"The Shawshank Redemption","origTitle":"The Shawshank Redemption","poster":"https://images.metahub.space/poster/small/tt0111161/img","backdrop":"https://images.metahub.space/background/medium/tt0111161/img","genres":["Drama"],"year":"1994","rating":9.3,"imdbId":"tt0111161","syn":"After a banker is sentenced to life in Shawshank Prison, he forms an unlikely friendship with a seasoned inmate and clings to hope amid cruelty and corruption.","has4k":true},{"id":"tt3850590","type":"movie","title":"Krampus","origTitle":"Krampus","poster":"https://images.metahub.space/poster/small/tt3850590/img","backdrop":"https://images.metahub.space/background/medium/tt3850590/img","genres":["Comedy","Fantasy","Horror"],"year":"2015","rating":6.2,"imdbId":"tt3850590","syn":"A boy who has a bad Christmas accidentally summons a festive demon to his family home.","has4k":true},{"id":"tt14849194","type":"movie","title":"The Holdovers","origTitle":"The Holdovers","poster":"https://images.metahub.space/poster/small/tt14849194/img","backdrop":"https://images.metahub.space/background/medium/tt14849194/img","genres":["Comedy","Drama"],"year":"2023","rating":7.9,"imdbId":"tt14849194","syn":"In 1970, a curmudgeonly history teacher at a New England boarding school remains on campus during Christmas break to supervise held over students, and ends up forming an unlikely bond with a brainy but damaged troublemak","has4k":true},{"id":"tt32547691","type":"movie","title":"Pressure","origTitle":"Pressure","poster":"https://images.metahub.space/poster/small/tt32547691/img","backdrop":"https://images.metahub.space/background/medium/tt32547691/img","genres":["Drama","History","Thriller"],"year":"2026","rating":7.3,"imdbId":"tt32547691","syn":"In the tense 72 hours before D-Day, General Dwight D. Eisenhower and Captain James Stagg face an impossible choice--launch the most dangerous seaborne invasion in history or risk losing the war altogether.","has4k":true},{"id":"tt1951264","type":"movie","title":"The Hunger Games: Catching Fire","origTitle":"The Hunger Games: Catching Fire","poster":"https://images.metahub.space/poster/small/tt1951264/img","backdrop":"https://images.metahub.space/background/medium/tt1951264/img","genres":["Action","Adventure","Romance"],"year":"2013","rating":7.5,"imdbId":"tt1951264","syn":"Katniss Everdeen and Peeta Mellark become targets of the Capitol after their victory in the 74th Hunger Games sparks a rebellion in the Districts of Panem.","has4k":true},{"id":"tt0241527","type":"movie","title":"Harry Potter and the Sorcerer's Stone","origTitle":"Harry Potter and the Sorcerer's Stone","poster":"https://images.metahub.space/poster/small/tt0241527/img","backdrop":"https://images.metahub.space/background/medium/tt0241527/img","genres":["Adventure","Family","Fantasy"],"year":"2001","rating":7.7,"imdbId":"tt0241527","syn":"An orphaned boy enrolls in a school of wizardry, where he learns the truth about himself, his family and the terrible evil that haunts the magical world.","has4k":true},{"id":"tt33071426","type":"movie","title":"The Drama","origTitle":"The Drama","poster":"https://images.metahub.space/poster/small/tt33071426/img","backdrop":"https://images.metahub.space/background/medium/tt33071426/img","genres":["Comedy","Drama","Romance"],"year":"2026","rating":7.1,"imdbId":"tt33071426","syn":"A happily-engaged couple is put to the test when an unexpected turn sends their wedding week off the rails.","has4k":true},{"id":"tt11378946","type":"movie","title":"Michael","origTitle":"Michael","poster":"https://images.metahub.space/poster/small/tt11378946/img","backdrop":"https://images.metahub.space/background/medium/tt11378946/img","genres":["Biography","Drama","History"],"year":"2026","rating":7.3,"imdbId":"tt11378946","syn":"The early life of musician Michael Jackson, from the discovery of his talent as the lead of the Jackson Five to the artist whose creative ambition fueled a pursuit to become the biggest entertainer in the world.","has4k":true},{"id":"tt27369017","type":"movie","title":"Hope","origTitle":"Hope","poster":"https://images.metahub.space/poster/small/tt27369017/img","backdrop":"https://images.metahub.space/background/medium/tt27369017/img","genres":["Action","Drama","Horror"],"year":"2026","rating":6.9,"imdbId":"tt27369017","syn":"A mysterious discovery is made on the outskirts of the remote harbor town. The residents find themselves in a desperate fight for survival against something they have never encountered before.","has4k":true},{"id":"tt34385689","type":"movie","title":"Paper Tiger","origTitle":"Paper Tiger","poster":"https://images.metahub.space/poster/small/tt34385689/img","backdrop":"https://images.metahub.space/background/medium/tt34385689/img","genres":["Crime","Drama","Thriller"],"year":"2026","rating":7,"imdbId":"tt34385689","syn":"Two brothers pursue the American Dream but get entangled in a dangerous Russian mafia scheme that terrorizes their family, testing their bond as betrayal becomes possible.","has4k":true},{"id":"tt0120737","type":"movie","title":"The Lord of the Rings: The Fellowship of the Ring","origTitle":"The Lord of the Rings: The Fellowship of the Ring","poster":"https://images.metahub.space/poster/small/tt0120737/img","backdrop":"https://images.metahub.space/background/medium/tt0120737/img","genres":["Adventure","Drama","Fantasy"],"year":"2001","rating":8.9,"imdbId":"tt0120737","syn":"A meek Hobbit from the Shire and eight companions set out on a journey to destroy the powerful One Ring and save Middle-earth from the Dark Lord Sauron.","has4k":true},{"id":"tt37267166","type":"movie","title":"The Hunchback, Soul of Paris","origTitle":"The Hunchback, Soul of Paris","poster":"https://images.metahub.space/poster/small/tt37267166/img","backdrop":"https://images.metahub.space/background/medium/tt37267166/img","genres":["Drama"],"year":"2026","rating":0,"imdbId":"tt37267166","syn":"As cholera threatens to ravage the city of Paris in 1830, a hunchback hunted for medical experiments is caught between political turmoil and impossible love.","has4k":true},{"id":"tt0816692","type":"movie","title":"Interstellar","origTitle":"Interstellar","poster":"https://images.metahub.space/poster/small/tt0816692/img","backdrop":"https://images.metahub.space/background/medium/tt0816692/img","genres":["Adventure","Sci-Fi"],"year":"2014","rating":8.7,"imdbId":"tt0816692","syn":"In a dystopian future where Earth has become near-uninhabitable, a team of astronauts embark on a mission to find a new home for humanity.","has4k":true},{"id":"tt37281055","type":"movie","title":"Buddy","origTitle":"Buddy","poster":"https://images.metahub.space/poster/small/tt37281055/img","backdrop":"https://images.metahub.space/background/medium/tt37281055/img","genres":["Fantasy","Horror","Thriller"],"year":"2026","rating":6.6,"imdbId":"tt37281055","syn":"A brave girl and her friends must escape a kids television show.","has4k":true},{"id":"tt33095251","type":"movie","title":"Tony","origTitle":"Tony","poster":"https://images.metahub.space/poster/small/tt33095251/img","backdrop":"https://images.metahub.space/background/medium/tt33095251/img","genres":["Biography","Comedy","Drama"],"year":"2026","rating":7.6,"imdbId":"tt33095251","syn":"A 19-year-old Anthony Bourdain travels to Provincetown and stumbles into the chaotic world of a restaurant kitchen, setting off a summer that will shape the course of his life.","has4k":true}];
let fourKCache = {};
try { fourKCache = JSON.parse(
  localStorage.getItem('pc_4k_cache') || '{}'); } catch (e) {}
let fourKItems = [];
try { fourKItems = JSON.parse(
  localStorage.getItem('pc_4k_items') || '[]'); } catch (e) {}
if (!Array.isArray(fourKItems)) fourKItems = [];
SEED_4K.forEach(it => {
  if (!fourKItems.some(x => itemDedupeKey(x)
      === itemDedupeKey(it))) fourKItems.push(it);
  fourKCache[it.imdbId || it.id] = { ok: true, at: Date.now() };
});
function save4kCache() {
  const keys = Object.keys(fourKCache);
  if (keys.length > 900) keys.slice(0, keys.length - 900)
    .forEach(k => delete fourKCache[k]);
  try {
    localStorage.setItem('pc_4k_cache',
      JSON.stringify(fourKCache));
    localStorage.setItem('pc_4k_items',
      JSON.stringify(fourKItems.slice(0, 240)));
  } catch (e) {}
}
const has4kJobs = new Map();
function has4k(it) {
  const id = it.imdbId || it.id;
  if (has4kJobs.has(id)) return has4kJobs.get(id);
  const job = has4kOnce(it, id).finally(() => {
    if (has4kJobs.get(id) === job) has4kJobs.delete(id);
  });
  has4kJobs.set(id, job);
  return job;
}
async function has4kOnce(it, id) {
  const hit = fourKCache[id];
  if (hit && Date.now() - hit.at
      < (hit.ok ? 7 : 1) * 24 * 3600 * 1000)
    return !!hit.ok;
  /* HdHub primeiro (rotula 4K de verdade) e corrida: o
     primeiro addon que confirmar encerra e aborta os
     perdedores, sem esperar todos. */
  const addons = addonList()
    .filter(a => a.name !== 'AnimesFHD')
    .sort((a, b) => (b.name === 'HdHub') - (a.name === 'HdHub'));
  const ctl = new AbortController();
  let answered = 0;
  const jobs = addons.map(async addon => {
    const o = await getJson(addon.base + '/stream/movie/'
      + encodeURIComponent(id) + '.json', 8000, ctl.signal);
    if (o) answered++;
    /* 4K espanhol nao confirma a categoria: espanhol
       nunca e a fonte que a pessoa vai assistir. */
    const ok = ((o && o.streams) || []).some(st => st.url
      && !sourceInfo(st, addon).spanish
      && /(2160p?|4k|uhd)/.test(norm((st.name || '') + ' '
        + (st.title || '') + ' ' + (st.description || ''))));
    if (ok) return true;
    throw new Error('sem 4k');
  });
  let ok = false;
  try { ok = await Promise.any(jobs); } catch (e) { ok = false; }
  ctl.abort();
  if (ok || answered > 0) {
    fourKCache[id] = { ok, at: Date.now() };
    save4kCache();
  }
  return ok;
}
let fourKPreloadStarted = false, fourKSkip = 0;
let fourKRunning = null, fourKTarget = 0;
function preload4k(target) {
  fourKTarget = Math.max(fourKTarget, target || 72);
  if (fourKRunning) return fourKRunning;
  if (fourKItems.length >= fourKTarget && fourKPreloadStarted)
    return Promise.resolve();
  fourKPreloadStarted = true;
  const seen = new Set(fourKItems.map(itemDedupeKey));
  fourKRunning = (async () => {
    while (fourKItems.length < fourKTarget && fourKSkip <= 600) {
      while (mediaBusy()) await idleWait(1500);
      const pool = (await catalog('movie', '', fourKSkip)
        .catch(() => []))
        .filter(it => !seen.has(itemDedupeKey(it)));
      fourKSkip += 50;
      if (!pool.length) break;
      /* Seis conferencias por vez, cedendo pra interface. */
      for (let i = 0; i < pool.length
          && fourKItems.length < fourKTarget; i += 6) {
        const batch = pool.slice(i, i + 6);
        const oks = await Promise.all(batch.map(has4k));
        batch.forEach((it, j) => {
          if (!oks[j]) return;
          const k = itemDedupeKey(it);
          if (seen.has(k)) return;
          it.has4k = true;
          seen.add(k);
          fourKItems.push(compactItem(it));
        });
        save4kCache();
        await idleWait(120);
      }
    }
  })().finally(() => { fourKRunning = null; });
  return fourKRunning;
}
async function render4k(el, restoreTop) {
  const token = ++feedToken;
  markViewScrollIntentional(true);
  if (cineSub.kind === 'home' && view === 'cine'
      && restoreTop == null)
    cineHomeScroll = el.scrollTop;
  view = 'cine';
  cineSub = { kind: '4k', key: '' };
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  if (restoreTop == null) el.scrollTop = 0;
  let shown = 0;
  const visibleItems = () => kidsFilterItems(fourKItems);
  el.innerHTML = catHeadHtml('Filmes em 4K',
      'Só filmes com fonte 4K (2160p) confirmada nas fontes',
      visibleItems().length)
    + '<div class="cine-grid cat-grid" id="k4-grid"></div>';
  bindCatBack(el);
  const grid = el.querySelector('#k4-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const visible = visibleItems();
    const slice = visible.slice(shown, shown + 60)
      .map(it => ptPrepare(Object.assign({}, it,
        { has4k: true })));
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = visible.length;
    return slice.length;
  };
  drawMore();
  if (restoreTop != null && restoreTop > 0) {
    let guard = 0;
    while (el.scrollHeight - el.clientHeight < restoreTop
        && drawMore() && guard++ < 12) {}
    el.scrollTop = restoreTop;
  }
  viewScrollSettled(el);
  preload4k(kidsActive() ? 240 : 120).then(() => {
    if (token === feedToken && view === 'cine') drawMore();
  }).catch(() => {});
  let scrollRaf4k = 0;
  el.onscroll = () => {
    if (token !== feedToken || scrollRaf4k) return;
    scrollRaf4k = requestAnimationFrame(() => {
      scrollRaf4k = 0;
      if (token !== feedToken) return;
      if (el.scrollTop + el.clientHeight
          > el.scrollHeight - 900) {
        if (!drawMore())
          preload4k(fourKItems.length + 48).then(() => {
            if (token === feedToken) drawMore();
          }).catch(() => {});
      }
    });
  };
}

/* ---------- detalhe ---------- */
let detailItem = null, detailEps = [];
async function openDetail(it, autoplay) {
  if (!kidsAllowedItem(it)) { kidsBlock(); return; }
  detailItem = it;
  detailEps = [];
  /* Fontes clicaveis so no detalhe de filme, no espaco abaixo
     das acoes. Serie nao entra aqui: temporadas/episodios
     seguem no fluxo de sempre. Estado vive no fechamento pra
     sobreviver ao redesenho (localize, lista, favorito). */
  let movieSourcesState = it.type === 'movie' ? 'loading' : 'none';
  let movieSources = [];
  function drawMovieSources() {
    const box = $('#d-sources');
    if (!box || it.type !== 'movie') return;
    if (movieSourcesState === 'loading') {
      box.innerHTML = '<h2 class="sec">Fontes</h2>'
        + '<div class="loading">Buscando fontes dubladas…</div>';
      return;
    }
    if (movieSourcesState === 'error') {
      box.innerHTML = '<h2 class="sec">Fontes</h2>'
        + '<p class="muted">Não deu pra buscar as fontes agora.</p>'
        + '<button class="btn" id="d-src-retry">'
        + 'Tentar de novo</button>';
      $('#d-src-retry').onclick = loadMovieSources;
      return;
    }
    const rows = F.movieSourceRows(it.type, movieSources);
    if (!rows.length) {
      box.innerHTML = '<h2 class="sec">Fontes</h2>'
        + '<p class="muted">Nenhuma fonte encontrada agora. '
        + 'O botão Assistir tenta de novo.</p>';
      return;
    }
    /* Nome/qualidade/idioma, nunca a URL crua: as linhas ja
       vem sanitizadas de F.movieSourceRows. Clicar abre direto
       na fonte escolhida, com a mesma lista (failover segue
       dela em diante, igual trocar no seletor do player). */
    box.innerHTML = '<h2 class="sec">Fontes</h2>'
      + '<div class="src-grid">' + rows.map(r =>
        '<button class="src-row" data-src="' + r.index + '">'
        + '<span class="src-main">' + esc(r.origin)
        + (r.quality ? ' · ' + esc(r.quality) : '')
        + ' · ' + esc(r.lang) + '</span>'
        + (r.label && r.label !== r.origin
          ? '<small>' + esc(r.label) + '</small>' : '')
        + '</button>').join('') + '</div>';
    box.querySelectorAll('.src-row').forEach(b => {
      b.onclick = () => {
        const at = Number(b.dataset.src);
        const chosen = movieSources[at];
        if (!chosen) return;
        playTitle(it, 0, 0,
          chosen.dubbed ? 'dubbed' : 'custom',
          Promise.resolve(movieSources), at);
      };
    });
  }
  function loadMovieSources() {
    if (it.type !== 'movie') return;
    movieSourcesState = 'loading';
    drawMovieSources();
    /* Mesma busca que o Assistir usa (dublado, cache de
       20 min, espanhol fora): reaproveita, nao duplica. */
    fetchSources(it, 0, 0, 'dubbed').then(list => {
      if (detailItem !== it) return;
      movieSources = Array.isArray(list) ? list : [];
      movieSourcesState = movieSources.length ? 'ready' : 'empty';
      drawMovieSources();
    }).catch(() => {
      if (detailItem !== it) return;
      movieSources = [];
      movieSourcesState = 'error';
      drawMovieSources();
    });
  }
  const d = $('#detail');
  d.classList.remove('hidden');
  const draw = () => {
    const cont = findContinueFor(it);
    const dlId = it.id + (it.type === 'series' && cont
      ? ':' + cont.season + ':' + cont.episode : '');
    const downloaded = !!downloadedEntry('movie', dlId)
      || !!downloadedEntry('movie', it.id);
    d.innerHTML = '<div class="detail-card">'
      + '<div class="detail-hero">'
      + '<img class="bg" decoding="async" src="' + esc(it.backdrop || it.poster)
      + '" alt=""><div class="shade"></div>'
      + '<button class="x" id="d-close">' + icon('x') + '</button>'
      + '<div class="info"><h1>' + esc(it.title) + '</h1>'
      + '<div class="meta muted">' + metaLineHtml(it)
      + '<span class="dl-icon ' + (downloaded ? 'yes' : 'yes')
      + '" title="Baixável">' + icon(downloaded ? 'check' : 'download')
      + '</span></div></div></div>'
      + '<div class="detail-body"><p class="syn">' + esc(it.syn) + '</p>'
      + '<div class="detail-actions">'
      + '<button class="btn green" id="d-play">' + icon('play')
      + (cont && cont.watchNext === 'next' ? 'Próximo episódio'
        : cont ? 'Continuar' : 'Assistir') + '</button>'
      + '<button class="round-btn' + (inList(it) ? ' on' : '')
      + '" id="d-list" title="Minha lista">'
      + icon(inList(it) ? 'check' : 'plus') + '</button>'
      + '<button class="round-btn' + (isFavorite(it) ? ' on' : '')
      + '" id="d-fav" title="Favoritar">'
      + icon(isFavorite(it) ? 'heartFill' : 'heart') + '</button>'
      + '<button class="round-btn" id="d-share" title="Compartilhar">'
      + icon('share') + '</button>'
      + '<button class="round-btn" id="d-collection" '
      + 'title="Adicionar a coleção">' + icon('layers')
      + '</button></div>'
      + (it.type === 'movie' ? '<div id="d-sources"></div>' : '')
      + '<div id="d-eps"></div></div></div>';
    $('#d-close').onclick = closeDetail;
    $('#d-list').onclick = () => { toggleList(it); draw(); };
    $('#d-fav').onclick = () => { toggleFavorite(it); draw(); };
    $('#d-share').onclick = () => sharePayload({
      kind: it.type, title: it.title, year: it.year,
      genres: (it.genres || []).map(genrePt),
      imdbId: it.imdbId || it.id });
    $('#d-collection').onclick = () =>
      addToCollectionDialog({
        kind: it.type, id: it.id, title: it.title,
        subtitle: it.year || '', image: it.poster,
        genres: it.genres || [], year: it.year || '',
        ageRating: it.ageRating || '',
        imdbId: it.imdbId || '' });
    $('#d-play').onclick = () => {
      /* Continuar do detalhe carrega a posicao salva junto
         (filme e serie); Assistir sem progresso segue 0 e o
         playTitle ainda relê o Continuar como reserva. */
      if (it.type === 'movie')
        watchChoice(it, 0, 0, continueResumeSec(cont, 0, 0));
      else if (cont) watchChoice(it, cont.season, cont.episode,
        continueResumeSec(cont, cont.season, cont.episode));
      else if (detailEps.length)
        watchChoice(it, detailEps[0].season, detailEps[0].episode);
      else toast('Carregando episódios…');
    };
    if (it.type === 'movie') drawMovieSources();
    if (it.type === 'series') drawEps();
  };
  const drawEps = () => {
    const box = $('#d-eps');
    if (!box) return;
    if (!detailEps.length) {
      box.innerHTML = '<div class="loading">Carregando episódios…</div>';
      return;
    }
    const seasons = [...new Set(detailEps.map(e => e.season))]
      .sort((a, b) => a - b);
    let cur = seasons.includes(it.seasonHint || 1)
      ? (it.seasonHint || 1) : seasons[0];
    const drawSeason = () => {
      box.innerHTML = '<h2 class="sec">Episódios</h2>'
        + '<div class="season-pick">' + seasons.map(s =>
          '<button data-s="' + s + '" class="'
          + (s === cur ? 'on' : '') + '">Temporada ' + s
          + '</button>').join('') + '</div>'
        + detailEps.filter(e => e.season === cur).map(e => {
          const dl = downloadedEntry('movie',
            it.id + ':' + e.season + ':' + e.episode);
          return '<div class="ep" data-s="' + e.season + '" data-e="'
            + e.episode + '"><img loading="lazy" decoding="async" src="'
            + esc(e.thumb || it.backdrop || it.poster) + '" alt="">'
            + '<div><div class="et">' + e.episode + '. '
            + esc(e.name || ('Episódio ' + e.episode)) + '</div>'
            + '<div class="es">' + esc(e.overview) + '</div></div>'
            + '<button class="round-btn ep-dl' + (dl ? ' on' : '')
            + '" data-dl="1" title="Baixar episódio">'
            + icon(dl ? 'check' : 'download') + '</button></div>';
        }).join('');
      box.querySelectorAll('.season-pick button').forEach(b =>
        b.onclick = () => { cur = Number(b.dataset.s); drawSeason(); });
      box.querySelectorAll('.ep').forEach(row => {
        row.onclick = e => {
          if (e.target.closest('[data-dl]')) {
            downloadTitle(it, Number(row.dataset.s),
              Number(row.dataset.e));
            return;
          }
          watchChoice(it, Number(row.dataset.s),
            Number(row.dataset.e));
        };
      });
    };
    drawSeason();
  };
  draw();
  localize(it, () => { if (detailItem === it) draw(); }, true);
  /* Busca as fontes dubladas enquanto le a sinopse: alimenta
     a lista clicavel do filme e o Assistir cai no mesmo
     cache (20 min) em vez de esperar. */
  if (it.type === 'movie') loadMovieSources();
  if (it.type === 'series') {
    const metaId = it.imdbId || it.id;
    const metaUrl = String(it.id || '').startsWith('afhd:')
      ? 'https://animesfhd.net/stremio/meta/series/'
        + encodeURIComponent(it.id) + '.json'
      : 'https://v3-cinemeta.strem.io/meta/series/'
        + encodeURIComponent(metaId) + '.json';
    const o = await getJson(metaUrl, 15000);
    const vids = (o && o.meta && o.meta.videos) || [];
    detailEps = vids.map(v => ({
      season: numOr0(v.season) || 1,
      episode: numOr0(v.episode || v.number),
      name: v.name || v.title || '', thumb: v.thumbnail || '',
      overview: looksPt(v.overview || v.description)
        ? (v.overview || v.description) : '',
    })).filter(e => e.season > 0 && e.episode > 0)
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const mergePt = () => {
      (it.ptVideos || []).forEach(v => {
        const ep = detailEps.find(e => e.season === v.season
          && e.episode === (v.episode || v.number));
        if (!ep) return;
        if (v.name) ep.name = v.name;
        const ov = v.overview || v.description || '';
        if (looksPt(ov)) ep.overview = ov;
      });
      detailEps.forEach(e => {
        if (!e.overview) e.overview = 'Episódio ' + e.episode
          + ' da temporada ' + e.season + ' de ' + it.title
          + '. A história continua com novos conflitos e reviravoltas.';
      });
    };
    mergePt();
    if (detailItem === it) drawEps();
    const contEp = findContinueFor(it);
    const firstEp = detailEps[0];
    if (contEp)
      fetchSources(it, contEp.season, contEp.episode, 'dubbed')
        .catch(() => {});
    else if (firstEp)
      fetchSources(it, firstEp.season, firstEp.episode, 'dubbed')
        .catch(() => {});
    localize(it, () => {
      if (detailItem === it) { mergePt(); draw(); }
    });
  }
  if (autoplay) {
    const cont = findContinueFor(it);
    if (it.type === 'movie') watchChoice(it, 0, 0);
    else if (cont) watchChoice(it, cont.season, cont.episode);
  }
}
function closeDetail() {
  detailItem = null;
  $('#detail').classList.add('hidden');
  $('#detail').innerHTML = '';
}
/* Assistir pergunta igual episodio de serie no Android:
   Dublado / Legendado / Personalizado / Baixar. */
function watchChoice(it, season, episode, resumeSec) {
  season = numOr0(season); episode = numOr0(episode);
  const label = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  openModal('<h1 style="text-align:left;font-size:23px">'
    + esc(label) + '</h1>'
    + '<p class="sub" style="text-align:left">Como você quer assistir?</p>'
    + '<div class="choice-list">'
    + '<button class="choice" data-m="dubbed">' + icon('play')
    + '<span>Dublado<small>Áudio em português, direto</small></span></button>'
    + '<button class="choice" data-m="subbed">' + icon('layers')
    + '<span>Legendado<small>Áudio original com legenda</small></span></button>'
    + '<button class="choice" data-m="custom">' + icon('sliders')
    + '<span>Personalizado<small>Escolher idioma e qualidade</small></span></button>'
    + '<button class="choice" data-m="share">' + icon('share')
    + '<span>Compartilhar</span></button>'
    + '<button class="choice" data-m="collection">'
    + icon('layers')
    + '<span>Adicionar a coleção</span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>Baixar<small>Guardar neste PC pra ver sem internet</small></span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      if (b.dataset.m === 'download')
        downloadTitle(it, season, episode);
      else playTitle(it, season, episode, b.dataset.m,
        null, undefined, resumeSec || 0);
    };
  });
}

/* ---------- fontes (addons PT-BR + addons da conta) ---------- */
/* Fontes embutidas: entram sozinhas, ocultas nos Ajustes.
   AnimesFHD (17/12): manifest publico sem conta, anime dublado
   conferido; IDs proprios afhd:, casa por titulo em fetchSources. */
const BUILTIN_ADDONS = [
  { name: 'King Cine', base: 'https://king-cine.onrender.com' },
  { name: 'AnimesFHD', base: 'https://animesfhd.net/stremio' },
  { name: 'FenixFlix', base: 'https://fenixflix.fenixhub.online',
    dubbedOnly: true },
  { name: 'Kydra Web',
    base: 'https://kydra-web-addon-ljv0.onrender.com' },
  { name: 'Nika (anime dublado)',
    base: 'https://b4b91c1c2864-nika.baby-beamup.club',
    dubbedOnly: true },
  { name: 'HdHub', base: 'https://hdhub.thevolecitor.qzz.io' },
  { name: 'Brazuca',
    base: 'https://94c8cb9f702d-brazuca-torrents.baby-beamup.club' },
  { name: 'MediaFusion', base: 'https://mediafusion.elfhosted.com' },
];
/* Addons que exigem link pessoal: nao da pra embutir. */
const PERSONAL_ADDONS = [
  { name: 'FrostStream', desc: 'Filmes, séries e TV ao vivo dublados PT-BR',
    get: 'https://froststream.cc', dubbedOnly: true },
  { name: 'Sessão Fechada',
    desc: 'Filmes e séries dublados, acesso grátis',
    get: 'https://sessaofechada.duckdns.org', dubbedOnly: true },
  { name: 'BXStream', desc: 'Filmes e séries em português',
    get: 'https://bxstream.fun/configure' },
  { name: 'PenguPlay', desc: 'Reserva legendada/original',
    get: 'https://pengu.uk/configure' },
  { name: 'Flix-Streams', desc: 'Reserva legendada/original',
    get: 'https://flixnest.app/flix-streams/configure' },
  { name: 'NoirPlus', desc: 'Filme, série, anime e dorama' },
  { name: 'FastCine', desc: 'Filmes e séries dublados PT-BR',
    dubbedOnly: true },
  { name: 'Mico Leão Dublado',
    desc: 'Filmes dublados PT-BR · cole o link do addon',
    get: 'https://stremio-addons.net/addons/mico-leao-dublado',
    dubbedOnly: true },
  { name: 'NexoTV',
    desc: 'TV ao vivo da sua lista M3U/Xtream ou iptv-org, com guia',
    get: 'https://263f84288ddb-nexotv.baby-beamup.club/configure' },
];
/* Normalizacao em features.js (testavel): stremio://,
   /manifest.json com barra/query/hash e query solta nao
   quebram mais o caminho /stream/... montado por cima. */
function addonBase(u) { return F.cleanAddonBase(u); }
/* Base de addon so http/https parseada e sem credencial.
   Instalado antigo em http continua (grandfather); instalacao
   nova exige https, com excecao consciente pra addon na rede
   local (loopback/privado literal, ex.: servidor em casa). */
function parseAddonUrl(raw) {
  try {
    const u = new URL(addonBase(String(raw || '').trim()));
    if ((u.protocol !== 'http:' && u.protocol !== 'https:')
        || u.username || u.password) return null;
    return u;
  } catch (e) { return null; }
}
function isLanHost(host) {
  const h = String(host || '').toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')
      || h.endsWith('.local')) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    return a === 10 || a === 127 || (a === 192 && b === 168)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 169 && b === 254);
  }
  return h === '::1' || h.startsWith('fe8') || h.startsWith('fe9')
    || h.startsWith('fea') || h.startsWith('feb')
    || h.startsWith('fc') || h.startsWith('fd');
}
const validAddonBase = raw => {
  const u = parseAddonUrl(raw);
  return u ? addonBase(u.href) : '';
};
/* Ajustes mostra so o host do addon: o caminho do link pessoal
   costuma carregar a chave da pessoa. */
const addonHostLabel = raw => {
  const u = parseAddonUrl(raw);
  return u ? u.host : 'link pessoal guardado';
};
function addonList() {
  const out = [];
  const rd = String(P.get('rd_token', '') || '').trim();
  if (rd) out.push({ name: 'Torrentio/RD',
    base: 'https://torrentio.strem.fun/realdebrid='
      + encodeURIComponent(rd) });
  const fromAccount = P.getJson('addons_v2', null);
  const account = Array.isArray(fromAccount) ? fromAccount : [];
  const disabledBases = new Set(account
    .filter(a => a && a.builtin && a.enabled === false)
    .map(a => addonBase(a.base)));
  BUILTIN_ADDONS.forEach(a => {
    if (!disabledBases.has(a.base)) out.push({ ...a });
  });
  account.filter(a => a && a.base && !a.builtin
      && a.enabled !== false)
    .forEach(a => {
      const base = validAddonBase(a.base);
      if (base) out.push({ name: a.name || 'Addon',
        base, dubbedOnly: !!a.dubbedOnly });
    });
  const extraRaw = String(P.get('extra_manifests', '')
    || P.get('pc_extra_addon', '') || '');
  extraRaw.split(/[\n,]/).map(x => x.trim()).filter(Boolean)
    .forEach((u, i) => {
      const base = validAddonBase(u);
      if (base) out.push({
        name: 'Addon extra' + (i ? ' ' + (i + 1) : ''),
        base });
    });
  const seen = new Set();
  return out.filter(a => !seen.has(a.base) && seen.add(a.base));
}
/* Instala addon colado (generico ou de link pessoal), conferindo
   o manifest antes. Embutido nao instala de novo. */
async function installAddonLink(raw, forced) {
  const parsed = parseAddonUrl(String(raw || '').trim()
    .replace(/^stremio:\/\//, 'https://'));
  if (!parsed) {
    toast('Cole o link inteiro do addon.'); return false;
  }
  if (parsed.protocol !== 'https:'
      && !isLanHost(parsed.hostname)) {
    toast('Por segurança, addon novo só com link https '
      + '(ou da sua rede local). Gere o link https e cole '
      + 'de novo.');
    return false;
  }
  const base = addonBase(parsed.href);
  toast('Conferindo addon…');
  const m = await getJson(base + '/manifest.json', 20000);
  if (!m || !m.name) {
    toast(forced ? 'Link do ' + forced.name
        + ' não respondeu. Gere de novo e cole inteiro.'
      : 'Esse link não respondeu. Confira e tente de novo.');
    return false;
  }
  if (m.behaviorHints && m.behaviorHints.configurationRequired) {
    toast(forced ? 'Esse é o link público do ' + forced.name
        + '. Gere seu link pessoal configurado e cole ele aqui.'
      : 'Esse addon pede configuração: gere o link configurado '
        + 'na página dele e cole aqui.');
    return false;
  }
  if (BUILTIN_ADDONS.some(a => a.base === base)) {
    toast('Esse já vem no app, não precisa instalar.');
    return false;
  }
  const list = P.getJson('addons_v2', []);
  const arr = Array.isArray(list) ? list : [];
  const name = forced ? forced.name : m.name;
  const entry = { name, base, enabled: true,
    updatedAt: Date.now(),
    dubbedOnly: !!(forced && forced.dubbedOnly),
    version: m.version || '',
    catalogs: (m.catalogs || []).length,
    types: (m.types || []).join(','),
    logo: m.logo || '' };
  const idx = arr.findIndex(a => a && !a.builtin
    && (addonBase(a.base) === base
      || (forced && a.name === forced.name)));
  if (idx >= 0) arr[idx] = entry; else arr.push(entry);
  P.set('addons_v2', arr);
  toast(name + (idx >= 0
    ? ' atualizado com seu novo link' : ' instalado'));
  return true;
}
function sourceInfo(st, addon) {
  const rawLabel = (st.name || '') + ' ' + (st.title || '')
    + ' ' + (st.description || '');
  const label = norm(rawLabel);
  /* Idioma em features.js: espanhol nunca e dublagem,
     nem com legenda em portugues no rotulo. */
  const lang = F.sourceLang(rawLabel, !!addon.dubbedOnly);
  let s = 0;
  if (lang.dubbed) s += lang.dubProbable ? 65 : 100;
  const org = norm(addon.name || '');
  if (org.includes('king')) s += 30;
  else if (org.includes('animesfhd')) s += 28;
  if (/2160|4k/.test(label)) s += 12;
  else if (/1080/.test(label)) s += 16;
  else if (/720/.test(label)) s += 8;
  if (/hevc|x265|h265/.test(label)) s -= 25;
  if (/\.mkv/.test(label)) s -= 10;
  if (/\.mp4/.test(label)) s += 6;
  if (/\.m3u8|hls/.test(label)) s += 6;
  /* DASH o PC nao toca: so como ultima reserva. */
  if (/\.mpd|\bdash\b/.test(label)) s -= 60;
  if (/cam|tsrip|hdcam/.test(label)) s -= 60;
  return { score: lang.spanish ? -999 : s,
    dubbed: lang.dubbed, subbed: lang.subbed,
    dubProbable: !!lang.dubProbable,
    spanish: lang.spanish };
}
/* Stream de addon -> fonte do player, num lugar so
   (generico e AnimesFHD): url ou externalUrl, absoluta
   ou relativa ao addon, http(s) sem credencial, espanhol
   fora e headers pedidos pelo addon limpos em
   features.js. No player os headers vao pelo proxy
   lhmedia do main (playSourceAt); no download, pelo main
   tambem. kind classifica HLS/DASH/arquivo/sem-extensao. */
function streamToSource(st, addon) {
  if (!st || (!st.url && !st.externalUrl && !st.infoHash))
    return null;
  let url = '';
  if (st.url || st.externalUrl) {
    url = F.resolveStreamUrl(st.url || st.externalUrl,
      addon && addon.base);
    if (!url) return null;
  } else if (!/^(?:[0-9a-f]{40}|[a-z2-7]{32})$/i
      .test(String(st.infoHash).trim())) return null;
  const info = sourceInfo(st, addon);
  if (info.score <= -900) return null;
  const headers = F.streamHeadersOf(st);
  const filename = st.behaviorHints
    && st.behaviorHints.filename || '';
  const kind = url ? F.streamKind(url,
    (st.name || '') + ' ' + (st.title || ''), filename) : '';
  return { url, origin: addon.name, kind,
    infoHash: st.infoHash || '', fileIdx: st.fileIdx,
    sources: st.sources || [],
    label: String(st.name || addon.name).replace(/\n/g, ' ')
      + (st.title ? ' · ' + String(st.title).split('\n')[0] : '')
      + (filename ? ' · ' + filename : '')
      + (info.dubProbable ? ' · português (provável)' : ''),
    score: info.score, dubbed: info.dubbed,
    dubProbable: info.dubProbable,
    subbed: info.subbed, spanish: false,
    ...(headers ? { headers } : {}) };
}
async function rdResolveHash(src) {
  const rd = String(P.get('rd_token', '') || '').trim();
  if (!rd || !src.infoHash) return null;
  const api = 'https://api.real-debrid.com/rest/1.0';
  const headers = { Authorization: 'Bearer ' + rd };
  const post = async (path, body) => {
    const r = await fetch(api + path, { method: 'POST',
      headers: { ...headers,
        'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body) });
    return r.ok ? r.json().catch(() => ({})) : null;
  };
  const get = async path => {
    const r = await fetch(api + path, { headers });
    return r.ok ? r.json().catch(() => null) : null;
  };
  try {
    let magnet = 'magnet:?xt=urn:btih:' + src.infoHash;
    (src.sources || []).slice(0, 12).forEach(t => {
      if (String(t).startsWith('tracker:'))
        magnet += '&tr=' + encodeURIComponent(String(t).slice(8));
    });
    const added = await post('/torrents/addMagnet', { magnet });
    if (!added || !added.id) return null;
    let info = await get('/torrents/info/'
      + encodeURIComponent(added.id));
    if (info && info.status === 'waiting_files_selection'
        && Array.isArray(info.files) && info.files.length) {
      let pick = Number.isInteger(src.fileIdx)
        && info.files[src.fileIdx] ? src.fileIdx : 0;
      if (!Number.isInteger(src.fileIdx)) {
        let best = -1;
        info.files.forEach((f, i) => {
          if (/\.(mkv|mp4|avi|webm)$/i.test(f.path || '')
              && (f.bytes || 0) > best) {
            best = f.bytes || 0; pick = i;
          }
        });
      }
      await post('/torrents/selectFiles/'
        + encodeURIComponent(added.id),
        { files: String(info.files[pick].id || pick + 1) });
      info = await get('/torrents/info/'
        + encodeURIComponent(added.id));
    }
    const link = info && info.links && info.links[0];
    if (!link) return null;
    const un = await post('/unrestrict/link', { link });
    return un && un.download ? { ...src, url: un.download } : null;
  } catch (e) { return null; }
}
async function streamsToSources(o, addon) {
  const list = ((o && o.streams) || [])
    .map(st => streamToSource(st, addon)).filter(Boolean)
    .sort((a, b) => b.score - a.score);
  const out = [];
  let resolved = 0;
  for (const src of list) {
    if (src.url) { out.push(src); continue; }
    if (resolved >= 10) continue;
    resolved++;
    const r = await rdResolveHash(src);
    if (r) out.push(r);
  }
  return out;
}
/* AnimesFHD usa IDs proprios (afhd:): casa o titulo no catalogo
   dele (dublado primeiro), pega o episodio no meta e a fonte. */
async function animesFhdSources(it, season, episode, mode, signal) {
  const base = 'https://animesfhd.net/stremio';
  const addon = { name: 'AnimesFHD' };
  const toSrc = o => streamsToSources(o, addon);
  try {
    let metaId = String(it.id || '').startsWith('afhd:')
      ? it.id : null;
    if (!metaId) {
      const titles = [...new Set([it.origTitle, it.title]
        .filter(Boolean))];
      const cat = it.type === 'series' ? 'afhd-populares'
        : 'afhd-filmes';
      const clean = x => norm(String(x || '')
        .replace(/\((dublado|legendado)\)/gi, ''));
      const results = await Promise.all(titles.map(t =>
        getJson(base + '/catalog/' + it.type + '/'
          + cat + '/search=' + encodeURIComponent(t) + '.json',
          7000, signal)));
      for (let i = 0; i < titles.length && !metaId; i++) {
        const metas = (results[i] && results[i].metas) || [];
        const want = clean(titles[i]);
        const matches = metas.filter(m => clean(m.name) === want);
        const pick = matches.find(m => mode === 'subbed'
            ? /legendado/i.test(m.name || '')
            : /dublado/i.test(m.name || ''))
          || matches[0];
        if (pick) metaId = pick.id;
      }
      if (!metaId) return [];
    }
    if (it.type !== 'series')
      return toSrc(await getJson(base + '/stream/movie/'
        + encodeURIComponent(metaId) + '.json', 7000, signal));
    const meta = await getJson(base + '/meta/series/'
      + encodeURIComponent(metaId) + '.json', 7000, signal);
    const vids = (meta && meta.meta && meta.meta.videos) || [];
    const ep = vids.find(v => (v.season || 1) === season
      && (v.episode || v.number) === episode)
      || vids.find(v => (v.episode || v.number) === episode);
    if (!ep || !ep.id) return [];
    return toSrc(await getJson(base + '/stream/series/'
      + encodeURIComponent(ep.id) + '.json', 7000, signal));
  } catch (e) { return []; }
}
/* Acervo livre legal (novo no PC): Wikimedia Commons,
   API publica sem chave e sem link pessoal, ligavel/
   desligavel em Ajustes > Biblioteca e fontes. So filme,
   nunca no perfil infantil (arquivo do Commons nao tem
   classificacao etaria confiavel) e so com licenca
   livre declarada (features.js confere arquivo a
   arquivo). Audio original, nota baixa: entra como
   reserva legal, nunca na frente de dublado PT-BR e
   sem promessa de catalogo comercial. */
const commonsOn = () => P.get('set_commons', true) !== false;
async function commonsSourcesPc(it, signal) {
  if (!it || it.type !== 'movie' || !commonsOn()
      || kidsActive()) return [];
  const title = String(it.origTitle || it.title || '')
    .replace(/["\\]/g, ' ').trim();
  if (title.length < 3) return [];
  const year = Number(it.year) || 0;
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2',
    generator: 'search', gsrnamespace: '6', gsrlimit: '8',
    gsrsearch: 'filetype:video intitle:"' + title + '"'
      + (year ? ' ' + year : ''),
    prop: 'imageinfo|videoinfo',
    iiprop: 'url|size|mime|mediatype|extmetadata',
    viprop: 'derivatives',
    iiextmetadatafilter:
      'LicenseShortName|Artist|Restrictions',
    origin: '*',
  });
  const payload = await getJson(
    'https://commons.wikimedia.org/w/api.php?' + q,
    7000, signal,
    { 'Api-User-Agent': 'LilHub-PC/2.0 (acervo livre)' });
  return F.commonsSources(payload, it);
}
/* Archive.org (paridade com o Android, onde ja existia):
   API publica sem chave e sem link pessoal, ligavel/
   desligavel em Ajustes > Biblioteca e fontes. Nunca no
   perfil infantil (sem sinal de classificacao etaria);
   dublado so com portugues no metadado/rotulo explicito
   (features.js confere candidato e arquivo). Busca +
   metadados dos 4 primeiros candidatos em paralelo, no
   mesmo deadline das outras fontes: 404/JSON invalido/
   timeout viram lista vazia, sem travar o Assistir. */
const archiveOn = () => P.get('set_archive', true) !== false;

async function archiveRowPc(title, query, label) {
  if (!archiveOn() || kidsActive()) return '';
  try {
    const payload = await getJson(
      F.archiveSearchUrl(query, 15), 7000, null,
      { 'User-Agent': F.ARCHIVE_UA });
    const items = F.archiveRowItems(payload, label)
      .map(it => ({ ...it, type: 'movie' }));
    return items.length ? rowHtml(title, items) : '';
  } catch (e) { return ''; }
}
async function archiveSourcesPc(it, season, episode, signal) {
  if (!it || !archiveOn() || kidsActive()) return [];
  const title = String(it.origTitle || it.title || '')
    .replace(/["\\]/g, ' ').trim();
  if (title.length < 3) return [];
  const year = Number(it.year) || 0;
  const q = new URLSearchParams();
  q.set('q', 'title:("' + title + '") AND mediatype:movies'
    + (year ? ' AND year:' + year : ''));
  ['identifier', 'title', 'year', 'language', 'downloads']
    .forEach(f => q.append('fl[]', f));
  q.append('sort[]', 'downloads desc');
  q.set('rows', '8');
  q.set('output', 'json');
  const payload = await getJson(
    'https://archive.org/advancedsearch.php?' + q,
    7000, signal);
  const candidates = F.archiveCandidates(payload, it);
  if (!candidates.length) return [];
  const metas = await Promise.all(candidates.map(c =>
    getJson('https://archive.org/metadata/'
      + encodeURIComponent(c.identifier), 7000, signal)));
  return candidates
    .map((c, i) => F.archiveSource(c, metas[i], it,
      season, episode))
    .filter(Boolean).slice(0, 3);
}
/* Fontes com deadline global de 8s (antes esperava o addon
   mais lento por ate 25s), saida antecipada quando ja tem
   fonte dublada de addon confiavel, cache de 20 min e
   dedupe de busca em andamento. Localize roda em paralelo,
   fora do caminho critico (so espera ate 1,2s se ainda nao
   tem imdbId pra consultar os addons). */
const sourcesCache = new Map();
const TRUSTED_DUBBED = new Set(['King Cine', 'AnimesFHD',
  'FenixFlix', 'Nika (anime dublado)']);
function fetchSources(it, season, episode, mode) {
  const gen = window.Account.generation();
  const key = it.type + '|' + it.id + '|' + season + '|'
    + episode + '|' + (mode || 'dubbed')
    + (weakNetOn() ? '|fraca' : '')
    + (commonsOn() && !kidsActive() ? '|commons' : '')
    + (archiveOn() && !kidsActive() ? '|archive' : '');
  const hit = sourcesCache.get(key);
  if (hit) {
    if (hit.promise) return hit.promise;
    const ttl = hit.sources.length ? 20 * 60 * 1000 : 60 * 1000;
    if (Date.now() - hit.at < ttl)
      return Promise.resolve(hit.sources.map(s => ({ ...s })));
    sourcesCache.delete(key);
  }
  const promise = fetchSourcesOnce(it, season, episode, mode)
    .then(sources => {
      /* Fonte de addon da identidade anterior nao entra no
         cache da nova. */
      if (gen !== window.Account.generation()) return [];
      sourcesCache.set(key, { at: Date.now(), sources });
      if (sourcesCache.size > 120)
        sourcesCache.delete(sourcesCache.keys().next().value);
      return sources.map(s => ({ ...s }));
    })
    .catch(() => {
      sourcesCache.delete(key);
      return [];
    });
  sourcesCache.set(key, { promise });
  return promise;
}
async function fetchSourcesOnce(it, season, episode, mode) {
  if (it && it.kind2 === 'archive') {
    const meta = await getJson('https://archive.org/metadata/'
      + encodeURIComponent(it.id), 7000, null,
      { 'User-Agent': F.ARCHIVE_UA });
    const pick = F.archivePick(it.id, meta);
    if (!pick) return [];
    return [{ url: pick.url, origin: 'Archive.org',
      label: pick.name + ' · ' + F.archiveAudioLabel(pick.audioStatus),
      score: pick.audioStatus === 'pt-BR' ? 45 : 10,
      dubbed: pick.audioStatus === 'pt-BR',
      subbed: pick.audioStatus !== 'pt-BR',
      spanish: false, legal: true, audioStatus: pick.audioStatus }];
  }
  const loc = localize(it, null, true);
  if (!it.imdbId)
    await Promise.race([loc,
      new Promise(r => setTimeout(r, 1200))]);
  const id = it.imdbId || it.id;
  const streamId = it.type === 'series'
    ? id + ':' + season + ':' + episode : id;
  const ctl = new AbortController();
  const startedAt = Date.now();
  const collected = [];
  let answered = 0, finished = false;
  const finish = () => {
    if (finished) return null;
    finished = true;
    ctl.abort();
    let all = collected.slice();
    if (mode === 'dubbed') {
      const d = all.filter(s => s.dubbed);
      if (d.length) all = d;
    } else if (mode === 'subbed') {
      const s2 = all.filter(s => s.subbed && !s.dubbed);
      if (s2.length) all = s2;
      all.forEach(s => { s.score += s.dubbed ? 0 : 50; });
    }
    all.sort((a, b) => b.score - a.score);
    const seen = new Set();
    /* Mesma URL com headers diferentes e fonte diferente
       (um CDN aceita, outro exige Referer). */
    const deduped = all.filter(s => {
      const k = s.url + '|' + JSON.stringify(s.headers || {});
      return !seen.has(k) && seen.add(k);
    }).slice(0, 40);
    /* Internet fraca: leve conhecida primeiro, sem fingir
       qualidade de fonte sem rotulo. */
    return weakNetOn() ? F.weakSourceOrder(deduped)
      : deduped;
  };
  return new Promise(resolve => {
    const done = () => { const r = finish(); if (r) resolve(r); };
    const deadline = setTimeout(done,
      weakNet().sourceDeadlineMs);
    const maybeEarly = () => {
      if (finished) return;
      const elapsed = Date.now() - startedAt;
      const good = mode === 'dubbed'
        ? collected.filter(s => s.dubbed)
        : collected;
      const trusted = mode !== 'dubbed'
        || good.some(s => TRUSTED_DUBBED.has(s.origin)
          || s.score >= 120);
      if (good.length && trusted
          && (answered >= 3
            || elapsed >= (weakNetOn() ? 4000 : 2500))) {
        clearTimeout(deadline);
        done();
      }
    };
    /* AnimesFHD sai da lista generica: ele entra uma vez so,
       pelo caminho proprio (casa por titulo). Antes rodava
       duplicado (BUILTIN + job dedicado). */
    const addons = addonList().filter(a =>
      a.name !== 'AnimesFHD'
      && addonBase(a.base) !== 'https://animesfhd.net/stremio');
    const jobs = addons.map(async addon => {
      const o = await getJson(addon.base + '/stream/' + it.type
        + '/' + streamId.split(':').map(encodeURIComponent).join(':') + '.json',
        8000, ctl.signal);
      return streamsToSources(o, addon);
    });
    jobs.push(animesFhdSources(it, season, episode, mode,
      ctl.signal));
    /* Acervo livre em paralelo, mesmo deadline: se o
       Commons demorar, a saida antecipada/deadline corta
       igual aos addons, sem segurar o Assistir. */
    jobs.push(commonsSourcesPc(it, ctl.signal));
    /* Archive.org idem: paralelo, mesmo deadline/saida
       antecipada, sem segurar o Assistir. */
    jobs.push(archiveSourcesPc(it, season, episode,
      ctl.signal));
    let pending = jobs.length;
    if (!pending) { clearTimeout(deadline); done(); return; }
    jobs.forEach(job => job.catch(() => []).then(list => {
      if (finished) return;
      answered++;
      (list || []).forEach(s => collected.push(s));
      pending--;
      if (pending <= 0) { clearTimeout(deadline); done(); }
      else maybeEarly();
    }));
  });
}

/* ---------- player de video ---------- */
let hls = null, playCtx = null, saveTimer = 0, idleTimer = 0;
let videoGen = 0, videoWatchdog = 0;
/* Geracao da resolucao de canal: clique novo, filme ou
   fechar o player cancela a resolucao anterior (addon/
   Pluto demoram; resposta velha nao abre por cima). */
let tvPlayGen = 0;
/* Guarda de seek: buffering/reconexao logo depois de buscar
   um ponto nao troca de fonte na hora. Dentro da tolerancia
   (F.SEEK_TOLERANCE_MS) tenta recuperar na mesma fonte; so
   depois dela, ou com as recuperacoes esgotadas, cai pra
   proxima preservando a posicao pedida. Antes, v.onerror e
   erro fatal do HLS chamavam nextSource direto, mesmo no
   meio do seek (o watchdog ja ignorava v.seeking). */
let seekGuard = null, seekGuardTimer = 0;
function showBuffering(on) {
  const el = $('#player-buffering');
  if (el) el.classList.toggle('hidden', !on);
}
function clearSeekGuard(settled) {
  const g = seekGuard;
  seekGuard = null;
  clearTimeout(seekGuardTimer);
  showBuffering(false);
  /* Seek assentou de verdade (elemento no alvo ou alem):
     a pendencia de retomada/seek esta cumprida. Se voltou
     a tocar longe atras do alvo, a fonte resetou o seek:
     a pendencia fica, pra nao salvar o comeco por cima da
     posicao guardada nem perder o alvo numa troca. A
     posicao exata nao e mais apagada aqui: playCtx.resume
     ja e o alvo pedido, e troca/failover capturam o
     relogio atual por cima dele (capturePlayPosition). */
  if (settled && playCtx && playCtx.pendingResume) {
    const v = $('#video');
    const target = g ? g.target
      : playCtx.pendingResume.target;
    if (v.currentTime >= target - 15)
      playCtx.pendingResume = null;
  }
}
/* Alvo de retomada/seek ainda nao alcancado pelo elemento.
   Vence em 2 min: se a pessoa ficou assistindo do comeco
   mesmo, o salvamento normal volta a valer. */
const PENDING_RESUME_MS = 120000;
function pendingResumeTarget() {
  if (!playCtx || !playCtx.pendingResume) return 0;
  if (Date.now() - playCtx.pendingResume.at
      > PENDING_RESUME_MS) {
    playCtx.pendingResume = null;
    return 0;
  }
  return playCtx.pendingResume.target || 0;
}
/* Antes de trocar/recarregar a fonte por qualquer caminho
   (seletor manual, failover, retry pelo proxy, grupo
   personalizado): a posicao atual vira a retomada da
   proxima fonte. Sem isto a troca voltava pra posicao de
   abertura (ou pro comeco, se abriu do zero). */
function capturePlayPosition() {
  /* TV ao vivo nao tem posicao pra preservar: capturar o
     relogio do canal viraria startPosition na troca. */
  if (!playCtx || !playCtx.it) return;
  const v = $('#video');
  const cap = F.capturedResume({
    currentTime: v ? v.currentTime : 0,
    resume: playCtx.resume, exact: playCtx.resumeExact,
    pendingTarget: pendingResumeTarget() });
  playCtx.resume = cap.resume;
  playCtx.resumeExact = cap.exact;
}
function markSeek(target) {
  if (!playCtx) return;
  target = Math.max(0, target || 0);
  /* O alvo do seek e a posicao da pessoa a partir de ja:
     failover, retry, troca manual e o salvamento usam ele,
     nao a posicao de abertura. Era o adiantar que voltava
     pro comeco quando a fonte trocava/recarregava. */
  if (playCtx.it) {
    playCtx.resume = target;
    playCtx.resumeExact = true;
    playCtx.pendingResume = target > 0
      ? { target, at: Date.now() } : null;
  }
  seekGuard = { gen: videoGen, target,
    at: Date.now(), recoveries: 0 };
  clearTimeout(seekGuardTimer);
  seekGuardTimer = setTimeout(() => {
    const g = seekGuard;
    if (!g || g.gen !== videoGen || !playCtx) return;
    const v = $('#video');
    const d = F.seekStallDecision({ seekActive: true,
      msSinceSeek: Date.now() - g.at,
      toleranceMs: weakNet().seekToleranceMs,
      paused: v.paused, ended: v.ended,
      advanced: !v.paused && v.readyState >= 3
        && v.currentTime > g.target + 1 });
    if (d.action === 'clear') { clearSeekGuard(true); return; }
    if (d.action === 'failover') {
      /* Tolerancia vencida sem voltar a tocar: fonte direta
         que nao aceita seek tenta a mesma fonte pelo proxy
         (Range fatiado no main) antes de cair pra proxima;
         nos dois casos retomando no ponto que a pessoa
         pediu, nunca do comeco. */
      playCtx.resume = g.target;
      playCtx.resumeExact = true;
      clearSeekGuard();
      const s = playCtx.sources
        && playCtx.sources[playCtx.at];
      if (playCtx.it && s && !playCtx.viaProxy
          && !s.proxyTried) {
        s.proxyTried = true;
        recordPlayError('video',
          'Seek nao assentou direto, tentando pelo proxy ('
          + (s.origin || 'fonte') + ')');
        playSourceAt(playCtx.at, { forceProxy: true });
        return;
      }
      nextSource(g.gen);
    }
  }, weakNet().seekToleranceMs);
}
/* Erro da fonte (video ou HLS fatal). Fora de seek, troca
   como sempre. Dentro da tolerancia, recupera na mesma
   fonte: HLS religa o carregamento (ou recupera erro de
   midia); fonte progressiva recarrega retomando no alvo. */
function sourceError(gen, kind) {
  if (gen !== videoGen || !playCtx) return;
  const g = seekGuard && seekGuard.gen === gen ? seekGuard : null;
  const d = F.seekErrorDecision({ seekActive: !!g,
    msSinceSeek: g ? Date.now() - g.at : Infinity,
    toleranceMs: weakNet().seekToleranceMs,
    maxRecoveries: weakNet().seekRecoveries,
    recoveries: g ? g.recoveries : 0 });
  if (d.action !== 'recover') {
    if (g) {
      playCtx.resume = g.target;
      playCtx.resumeExact = true;
    }
    clearSeekGuard();
    nextSource(gen);
    return;
  }
  g.recoveries++;
  showBuffering(true);
  recordPlayError('video',
    'Erro durante seek, recuperando na mesma fonte ('
    + g.recoveries + ')');
  const v = $('#video');
  try {
    if (hls) {
      if (kind === 'media' && hls.recoverMediaError)
        hls.recoverMediaError();
      else if (hls.startLoad) hls.startLoad();
    } else if (playCtx.sources[playCtx.at]) {
      playCtx.resume = g.target;
      playCtx.resumeExact = true;
      /* Mesma URL que estava tocando (proxy com headers
         quando houver), nao a URL crua da fonte. */
      v.src = playCtx.playUrl
        || playCtx.sources[playCtx.at].url;
      v.load();
      v.play().catch(() => {});
    }
  } catch (e) { /* deadline da guarda decide a troca */ }
}
let nextEpTimer = 0, nextEpCancelled = '', skipShownFor = '';
let skipExternal = [], skipExternalLoaded = false,
  skipExternalNoIntro = false, skipExternalKey = '';
let lastSkipAt = 0, lastSkipTarget = -1, lastSkipKind = -1,
  lastSkipStart = -1, skipSeeking = false;
let burstFrom = -1, burstTarget = -1, burstAt = 0, burstKey = '',
  burstTimer = 0;
function openPlayerUi(title) {
  saverHide();
  saverPausedAt = 0;
  saverArm();
  $('#player').classList.remove('hidden');
  $('#player-title').textContent = title;
  $('#player-msg').textContent = '';
  showBuffering(false);
  $('#skip-intro').classList.add('hidden');
  $('#next-ep').classList.add('hidden');
  const panel = $('#sub-panel');
  if (panel) panel.classList.add('hidden');
  /* Estilo de legenda do perfil ativo; nao liga faixa
     nenhuma sozinho (dublado padrão continua dublado). */
  applySubStyle();
  drawPlayerControls();
  pokePlayerUi();
}
/* Painel de legenda: faixa (quando a fonte tem), tamanho,
   cor, fundo/opacidade e posição vertical. Persiste por
   perfil neste PC; restaurar volta ao padrão seguro. */
function subTracks() {
  const v = $('#video');
  const out = [];
  if (v && v.textTracks) {
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if (t.kind === 'subtitles' || t.kind === 'captions')
        out.push({ index: i, track: t,
          label: t.label || t.language
            || ('Legenda ' + (out.length + 1)) });
    }
  }
  return out;
}
function selectSubTrack(choice) {
  const v = $('#video');
  const tracks = subTracks();
  tracks.forEach(({ track }) => { track.mode = 'disabled'; });
  if (choice >= 0 && tracks[choice]) {
    tracks[choice].track.mode = 'showing';
    if (hls && hls.subtitleTracks
        && choice < hls.subtitleTracks.length) {
      hls.subtitleDisplay = true;
      hls.subtitleTrack = choice;
    }
  } else if (hls && hls.subtitleTracks
      && hls.subtitleTracks.length) {
    hls.subtitleTrack = -1;
  }
  applySubCueLine();
}
function toggleSubPanel() {
  let panel = $('#sub-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'sub-panel';
    panel.className = 'hidden';
    $('#player').appendChild(panel);
  }
  if (!panel.classList.contains('hidden')) {
    const hadFocus = panel.contains(document.activeElement);
    panel.classList.add('hidden');
    pokePlayerUi();
    if (hadFocus) {
      const subs = $('#vc-subs');
      if (subs) subs.focus({ preventScroll: true });
    }
    return;
  }
  drawSubPanel();
  panel.classList.remove('hidden');
  pokePlayerUi();
  const first = $('#sub-track') || $('#sub-close');
  if (first) first.focus({ preventScroll: true });
}
function drawSubPanel() {
  const panel = $('#sub-panel');
  if (!panel) return;
  const focusKey = captureFocusKey(panel);
  const s = subPrefs();
  const tracks = subTracks();
  const showing = tracks.findIndex(
    ({ track }) => track.mode === 'showing');
  const colorNames = { '#ffffff': 'Branco',
    '#ffe45e': 'Amarelo', '#7ee7ff': 'Ciano' };
  const prof = activeProfileSafe();
  const sizeName = s.size <= 85 ? 'Pequena'
    : s.size >= 130 ? 'Grande' : 'Normal';
  const posName = s.line >= 88 ? 'Embaixo'
    : s.line <= 66 ? 'Topo' : 'Meio';
  panel.innerHTML = '<div class="set-eyebrow">Lil Hub</div>'
    + '<div class="sub-head"><span><b>Legendas</b>'
    + '<small>Ajustes visuais das legendas para o perfil '
    + esc(prof ? prof.name : 'atual') + '</small></span>'
    + '<button class="ctl" id="sub-close" title="Fechar"'
    + ' aria-label="Fechar legendas">'
    + icon('x') + '</button></div>'
    + '<div class="sub-preview"><span id="sub-preview-text">'
    + 'Assim fica a legenda</span></div>'
    + '<div class="sub-live"><span class="set-pill on">'
    + 'Prévia ao vivo</span></div>'
    + '<div class="sub-row"><span class="set-ico">'
    + icon('subs') + '</span><div class="grow">'
    + '<b>Faixa de legenda</b><p>'
    + (tracks.length
      ? 'Faixa separada desta fonte; desligada no dublado.'
      : 'Esta fonte não trouxe faixa separada (pode vir '
        + 'queimada no vídeo). O estilo abaixo vale pras '
        + 'fontes com faixa.')
    + '</p></div></div>'
    + '<select id="sub-track" aria-label="Faixa de legenda">'
    + '<option value="-1"'
    + (showing < 0 && extSub.mode === 'off' ? ' selected' : '')
    + '>Desligada</option>'
    + (extSub.candidates.some(u => u.lang !== 'eng')
      ? '<option value="ext-pt"'
        + (extSub.mode === 'pt' ? ' selected' : '')
        + '>Português (externa)</option>' : '')
    + (extSub.candidates.some(u => u.lang === 'eng')
      ? '<option value="ext-en"'
        + (extSub.mode === 'en' ? ' selected' : '')
        + '>Inglês (externa)</option>' : '')
    + tracks.map((t, i) => '<option value="' + i + '"'
      + (i === showing ? ' selected' : '') + '>Embutida: '
      + esc(t.label) + '</option>').join('')
    + '</select>'
    + '<div class="sub-row"><span class="set-ico">'
    + icon('clock') + '</span><div class="grow">'
    + '<b>Sincronia da legenda</b><p id="sub-offset-val">'
    + ((s.offset || 0) / 1000) + 's</p></div>'
    + '<button class="sub-step" id="sub-offset-minus"'
    + ' aria-label="Legenda mais cedo">-</button>'
    + '<button class="sub-step" id="sub-offset-plus"'
    + ' aria-label="Legenda mais tarde">+</button></div>'
    + '<div class="sub-row"><span class="set-ico sub-aa">Aa'
    + '</span><div class="grow"><b>Tamanho da legenda</b>'
    + '<p>Grande ou compacta na tela</p></div>'
    + '<span class="set-pill" id="sub-size-name">'
    + sizeName + ' · <span id="sub-size-val">' + s.size
    + '%</span></span>'
    + '<button class="sub-step" id="sub-size-minus"'
    + ' aria-label="Diminuir legenda">-</button>'
    + '<button class="sub-step" id="sub-size-plus"'
    + ' aria-label="Aumentar legenda">+</button></div>'
    + '<input type="range" id="sub-size" min="70" max="170" '
    + 'step="5" value="' + s.size + '"'
    + ' aria-label="Tamanho da legenda">'
    + '<div class="sub-row"><span class="set-ico">'
    + icon('panel') + '</span><div class="grow">'
    + '<b>Fundo da legenda</b>'
    + '<p>Caixa de contraste atrás do texto</p></div>'
    + '<span class="set-pill" id="sub-bg-name">'
    + (s.bg ? 'Com fundo' : 'Sem fundo')
    + ' · <span id="sub-bg-val">' + s.bg + '%</span></span>'
    + '</div>'
    + '<input type="range" id="sub-bg" min="0" max="90" '
    + 'step="5" value="' + s.bg + '"'
    + ' aria-label="Fundo da legenda">'
    + '<div class="sub-row"><span class="set-ico">'
    + icon('sliders') + '</span><div class="grow">'
    + '<b>Cor da legenda</b>'
    + '<p>Branca, amarela ou ciano</p></div>'
    + '<span class="set-pill" id="sub-color-name">'
    + esc(colorNames[s.color] || '') + '</span></div>'
    + '<div class="sub-colors">'
    + F.SUB_COLORS.map(c => '<button class="sub-color'
      + (c === s.color ? ' on' : '') + '" data-color="' + c
      + '" title="' + colorNames[c] + '" aria-label="'
      + colorNames[c] + '" style="background:' + c
      + '"></button>').join('') + '</div>'
    + '<div class="sub-row"><span class="set-ico">'
    + icon('expand') + '</span><div class="grow">'
    + '<b>Posição da legenda</b>'
    + '<p>Embaixo, meio ou topo da tela</p></div>'
    + '<span class="set-pill" id="sub-pos-name">' + posName
    + '</span></div>'
    + '<input type="range" id="sub-line" min="55" max="96" '
    + 'step="1" value="' + (151 - s.line) + '"'
    + ' aria-label="Posição da legenda">'
    + '<div class="sub-reset-row"><span class="set-ico">'
    + icon('repeat') + '</span><div class="grow">'
    + '<b>Restaurar padrão do perfil</b></div>'
    + '<button class="btn" id="sub-reset">Restaurar</button>'
    + '</div>';
  const preview = () => {
    const cur = subPrefs();
    const t = $('#sub-preview-text');
    if (t) {
      t.style.color = cur.color;
      t.style.background = 'rgba(0,0,0,'
        + (cur.bg / 100).toFixed(2) + ')';
      t.style.fontSize = Math.round(17 * cur.size / 100) + 'px';
      const box = t.parentElement;
      if (box) box.style.paddingBottom =
        Math.max(8, Math.round((cur.line - 55) / 41 * 34))
        + 'px';
    }
  };
  preview();
  const update = patch => {
    saveSubPrefs(Object.assign({}, subPrefs(), patch));
    applySubStyle();
    preview();
  };
  $('#sub-close').onclick = toggleSubPanel;
  $('#sub-track').onchange = e => {
    const v = e.target.value;
    if (v === 'ext-pt' || v === 'ext-en') {
      extSub.gen++;
      extSub.mode = v === 'ext-pt' ? 'pt' : 'en';
      disableEmbeddedSubs();
      loadExtSub(extSub.mode, 0);
    } else if (v === '-1') {
      extSubClear();
      selectSubTrack(-1);
    } else {
      extSubClear();
      extSub.mode = 'embedded';
      selectSubTrack(Number(v));
    }
  };
  const stepOffset = delta => {
    const next = Math.max(-10000, Math.min(10000,
      (subPrefs().offset || 0) + delta));
    saveSubPrefs(Object.assign({}, subPrefs(),
      { offset: next }));
    const label = $('#sub-offset-val');
    if (label) label.textContent = (next / 1000) + 's';
    extSubTick();
  };
  const offMinus = $('#sub-offset-minus');
  const offPlus = $('#sub-offset-plus');
  if (offMinus) offMinus.onclick = () => stepOffset(-500);
  if (offPlus) offPlus.onclick = () => stepOffset(500);
  const sizeNameOf = v => v <= 85 ? 'Pequena'
    : v >= 130 ? 'Grande' : 'Normal';
  const applySize = v => {
    const size = Math.max(70, Math.min(170,
      Math.round(v / 5) * 5));
    $('#sub-size').value = size;
    $('#sub-size-val').textContent = size + '%';
    $('#sub-size-name').firstChild.textContent =
      sizeNameOf(size) + ' · ';
    update({ size });
  };
  $('#sub-size').oninput = e =>
    applySize(Number(e.target.value));
  $('#sub-size-minus').onclick = () =>
    applySize(subPrefs().size - 5);
  $('#sub-size-plus').onclick = () =>
    applySize(subPrefs().size + 5);
  panel.querySelectorAll('.sub-color').forEach(b => {
    b.onclick = () => {
      panel.querySelectorAll('.sub-color').forEach(x =>
        x.classList.toggle('on', x === b));
      $('#sub-color-name').textContent =
        colorNames[b.dataset.color] || '';
      update({ color: b.dataset.color });
    };
  });
  $('#sub-bg').oninput = e => {
    $('#sub-bg-val').textContent = e.target.value + '%';
    $('#sub-bg-name').firstChild.textContent =
      (Number(e.target.value) ? 'Com fundo' : 'Sem fundo')
      + ' · ';
    update({ bg: Number(e.target.value) });
  };
  $('#sub-line').oninput = e => {
    const line = 151 - Number(e.target.value);
    $('#sub-pos-name').textContent = line >= 88 ? 'Embaixo'
      : line <= 66 ? 'Topo' : 'Meio';
    update({ line });
  };
  $('#sub-reset').onclick = () => {
    saveSubPrefs(F.SUB_DEFAULT);
    applySubStyle();
    drawSubPanel();
    toast('Legenda de volta ao padrão.');
  };
  /* Redraw (ex.: restaurar padrao) nao joga o foco fora. */
  if (focusKey && !panel.classList.contains('hidden'))
    restoreFocusKey(panel, focusKey, 'sub-close');
}
let playerUiGen = 0;
function pokePlayerUi() {
  const p = $('#player');
  if (!p || p.classList.contains('hidden')) return;
  p.classList.remove('idle');
  clearTimeout(idleTimer);
  const gen = ++playerUiGen;
  const arm = () => {
    idleTimer = setTimeout(() => {
      if (gen !== playerUiGen
          || p.classList.contains('hidden')) return;
      const panel = $('#sub-panel');
      const blocked = saverShown
        || (panel && !panel.classList.contains('hidden'))
        || !$('#modal').classList.contains('hidden')
        || !$('#detail').classList.contains('hidden');
      /* Painel/modal aberto segura a UI; fora isso some
         sempre apos 3,2s sem mouse/tecla -- inclusive
         pausado e com foco preso num controle clicado
         (era isso que deixava as informacoes na tela).
         Ao sumir, solta o foco pra nao ficar controle
         invisivel focado; qualquer tecla/mouse volta. */
      if (blocked) { arm(); return; }
      p.classList.add('idle');
      const ae = document.activeElement;
      if (ae && p.contains(ae)
          && !/^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName))
        ae.blur();
    }, 3200);
  };
  arm();
}
/* Descanso de tela (estilo Netflix, 25/12): pausado por
   mais de 1 min sem interacao mostra o cartao da obra
   sobre o quadro escurecido. Qualquer tecla/mouse/clique
   acorda sem executar a acao. Nunca em PiP, janela oculta
   ou modal/painel aberto. Logica pura em features.js. */
let saverPausedAt = 0, saverShown = false, saverTimer = 0;
function saverBlocked() {
  const panel = $('#sub-panel');
  return document.hidden
    || !!document.pictureInPictureElement
    || !$('#modal').classList.contains('hidden')
    || !$('#detail').classList.contains('hidden')
    || (panel && !panel.classList.contains('hidden'));
}
function saverEligibleNow() {
  const v = $('#video');
  return F.saverEligible({
    playerOpen: !$('#player').classList.contains('hidden')
      && !!playCtx,
    paused: v.paused, started: v.readyState >= 2
      && v.currentTime > 0,
    ended: v.ended, blocked: saverBlocked() });
}
function saverHide() {
  saverShown = false;
  const el = $('#player-saver');
  if (el) { el.classList.remove('on');
    el.classList.add('hidden'); el.innerHTML = ''; }
}
function saverShow() {
  const el = $('#player-saver');
  const v = $('#video');
  if (!el || !playCtx || !playCtx.it) return;
  const it = playCtx.it;
  const series = it.type === 'series';
  const ep = series && Array.isArray(it.ptVideos)
    ? it.ptVideos.find(x => x.season === playCtx.season
        && (x.episode || x.number) === playCtx.episode)
    : null;
  const epLine = F.saverEpisodeLine(series, playCtx.season,
    playCtx.episode, ep ? ep.name : '');
  const syn = (ep && ep.overview) || it.syn || '';
  const meta = [it.year || '',
    it.rating > 0 ? 'Nota ' + it.rating.toFixed(1)
      .replace('.', ',') : '',
    (it.genres || []).slice(0, 3).map(genrePt).join(', ')]
    .filter(Boolean).join('  ·  ');
  const left = F.saverRemainingLabel(v.currentTime, v.duration);
  const frac = F.saverProgressFrac(v.currentTime, v.duration);
  el.innerHTML = '<div class="saver-box">'
    + '<div class="saver-eye">LIL CINE</div>'
    + '<h2>' + esc(it.title) + '</h2>'
    + (epLine ? '<div class="saver-ep">' + esc(epLine)
        + '</div>' : '')
    + (meta ? '<div class="saver-meta">' + esc(meta)
        + '</div>' : '')
    + (syn ? '<p class="saver-syn">' + esc(syn) + '</p>' : '')
    + (v.duration > 0
        ? '<div class="saver-track"><i style="width:'
          + Math.round(frac * 100) + '%"></i></div>' : '')
    + (left ? '<div class="saver-left">' + esc(left)
        + '  ·  Pausado em ' + fmtT(v.currentTime)
        + '</div>' : '')
    + '</div>';
  el.classList.remove('hidden');
  requestAnimationFrame(() => el.classList.add('on'));
  saverShown = true;
  $('#player').classList.add('idle');
}
function saverTick() {
  const ok = saverEligibleNow();
  if (ok && !saverPausedAt) saverPausedAt = Date.now();
  if (!ok) saverPausedAt = 0;
  const d = F.saverDecide(Date.now(), saverPausedAt, ok,
    saverShown);
  if (d === 'show') saverShow();
  else if (d === 'hide') saverHide();
}
/* Interacao: reinicia a contagem; se o descanso esta na
   tela, acorda (controles de volta) e devolve true pra
   quem chamou consumir o evento sem executar a acao. */
function saverNoteActivity() {
  if ($('#player').classList.contains('hidden')) return false;
  if (saverShown) {
    saverHide();
    saverPausedAt = Date.now();
    pokePlayerUi();
    return true;
  }
  if (saverPausedAt) saverPausedAt = Date.now();
  return false;
}
function saverArm() {
  clearInterval(saverTimer);
  saverTimer = setInterval(saverTick, 1000);
}
function stopVideo() {
  const v = $('#video');
  videoGen++;
  clearSeekGuard();
  clearInterval(saveTimer);
  clearInterval(nextEpTimer);
  clearInterval(videoWatchdog);
  if (hls) { hls.destroy(); hls = null; }
  v.onerror = null;
  v.onloadedmetadata = null;
  v.ondurationchange = null;
  v.onwaiting = null;
  v.onseeking = null;
  v.onplaying = null;
  v.oncanplay = null;
  v.onseeked = null;
  v.pause(); v.removeAttribute('src'); v.load();
}
function drawPlayerControls() {
  const v = $('#video');
  const c = $('#player-controls');
  const focusKey = captureFocusKey(c);
  c.innerHTML =
    '<button class="ctl" id="vc-back10" title="Voltar 10s">-10s</button>'
    + '<button class="ctl main" id="vc-play" title="Tocar/pausar">'
    + icon(v.paused ? 'play' : 'pause') + '</button>'
    + '<button class="ctl" id="vc-fwd10" title="Avançar 10s">+10s</button>'
    + '<button class="ctl" id="vc-vol" title="Volume">' + icon('volume')
    + '</button><input id="vc-volrange" type="range" min="0" max="100" '
    + 'value="' + Math.round(v.volume * 100) + '" style="width:84px;'
    + 'accent-color:var(--green)">'
    + '<span class="spacer"></span>'
    + (playCtx && playCtx.it && playCtx.it.type === 'series'
      ? '<button class="ctl" id="vc-next" title="Próximo episódio">'
        + icon('next') + '</button>' : '')
    + '<button class="ctl" id="vc-cast" '
    + 'title="Mostrar na TV: enviar ou espelhar" '
    + 'aria-label="Mostrar na TV: enviar ou espelhar">'
    + icon('cast') + '</button>'
    + '<button class="ctl" id="vc-subs" title="Legenda">'
    + icon('subs') + '</button>'
    + '<button class="ctl" id="vc-speed" title="Velocidade">'
    + (v.playbackRate || 1) + 'x</button>'
    + '<button class="ctl" id="vc-dl" title="Baixar">' + icon('download')
    + '</button>'
    + '<button class="ctl" id="vc-pip" title="Miniplayer">'
    + icon('pip') + '</button>'
    + '<button class="ctl" id="vc-full" title="Tela cheia">'
    + icon('expand') + '</button>';
  $('#vc-play').onclick = toggleVideoPlay;
  $('#vc-back10').onclick = () => videoSeekTo(v.currentTime - 10);
  $('#vc-fwd10').onclick = () => videoSeekTo(v.currentTime + 10);
  $('#vc-vol').onclick = () => { v.muted = !v.muted; };
  $('#vc-volrange').oninput = e => {
    v.volume = Number(e.target.value) / 100; v.muted = false;
  };
  const nx = $('#vc-next');
  if (nx) nx.onclick = () => playNextEpisode();
  $('#vc-cast').onclick = () => { openCastChoiceModal(); };
  $('#vc-subs').onclick = toggleSubPanel;
  $('#vc-speed').onclick = () => {
    const opts = [0.75, 1, 1.25, 1.5, 2];
    const i = opts.indexOf(v.playbackRate);
    v.playbackRate = opts[(i + 1) % opts.length];
    drawPlayerControls();
  };
  $('#vc-dl').onclick = () => {
    if (playCtx && playCtx.it)
      downloadTitle(playCtx.it, playCtx.season, playCtx.episode);
  };
  $('#vc-pip').onclick = async () => {
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch (e) { toast('Miniplayer não disponível nesta fonte.'); }
  };
  $('#vc-full').onclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
  /* Play/pause/velocidade redesenham: foco fica no
     mesmo controle (vc-next some fora de serie: vc-play). */
  if (focusKey) restoreFocusKey(c, focusKey, 'vc-play');
}
function toggleVideoPlay() {
  const v = $('#video');
  if (v.paused) v.play().catch(() => {});
  else v.pause();
  pokePlayerUi();
}
/* Fareja fonte sem extensao pelo proxy (headers aplicados,
   so o comeco do corpo): HLS de addon de TV costuma vir
   assim e antes caia no <video> direto e morria. */
async function probeSourceKind(s) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(
      F.mediaProxyUrl(s.url, s.headers, 'probe', !!s.live),
      { signal: ctl.signal });
    return { kind: r.headers.get('x-lil-kind') || '',
      drm: !!r.headers.get('x-lil-drm'),
      status: r.status };
  } catch (e) { return { kind: '', drm: false, status: 0 }; }
  finally { clearTimeout(to); }
}
function playSourceAt(at, opts) {
  if (!playCtx || !playCtx.sources[at]) return;
  playCtx.at = at;
  const s = playCtx.sources[at];
  const v = $('#video');
  const resume = playCtx.resume || 0;
  /* resumeExact: posicao pedida num seek/troca (vale mesmo
     abaixo do limiar); sem ele, retomada guardada so acima
     de F.RESUME_MIN_SEC. O alvo fica pendente ate o elemento
     alcancar ele: enquanto nao alcanca, salvar nao sobrescreve
     a posicao guardada com o comeco da fonte. */
  const resumeAt = F.resumeTargetSec(resume,
    playCtx.resumeExact);
  playCtx.pendingResume = resumeAt > 0
    ? { target: resumeAt, at: Date.now() } : null;
  playCtx.viaProxy = false;
  stopVideo();
  $('#player-src').value = String(at);
  $('#player-msg').textContent = 'Fonte: ' + s.origin
    + (s.dubbed ? ' · dublado' : '') + ' · se travar, troca a fonte acima.';
  const gen = videoGen;
  const forceProxy = !!(opts && opts.forceProxy);
  /* Comeca de verdade sabendo o tipo: headers sempre pelo
     proxy lhmedia (main aplica Referer/Origin/UA e
     reescreve os filhos da playlist); sem headers, HLS/
     arquivo conhecido vai direto como sempre, e falha
     direta tenta uma vez pelo proxy antes de trocar. */
  const start = (kind, viaProxyHint) => {
  const isHls = kind === 'hls';
  const viaProxy = forceProxy || !!s.headers || !!viaProxyHint;
  const playUrl = viaProxy
    ? F.mediaProxyUrl(s.url, s.headers, isHls ? 'hls' : '', !!s.live)
    : s.url;
  playCtx.playUrl = playUrl;
  playCtx.playKind = kind;
  playCtx.viaProxy = viaProxy;
  const retryViaProxy = () => {
    if (viaProxy || s.proxyTried || gen !== videoGen
        || !playCtx
        || playCtx.sources[playCtx.at] !== s) return false;
    s.proxyTried = true;
    recordPlayError('video',
      'Fonte direta falhou, tentando pelo proxy ('
      + (s.origin || 'fonte') + ')');
    /* Recarregar pelo proxy retoma onde estava tocando (ou
       no alvo pendente), nao na posicao de abertura. */
    capturePlayPosition();
    playSourceAt(at, { forceProxy: true });
    return true;
  };
  if (isHls && window.Hls && Hls.isSupported()) {
    hls = new Hls(Object.assign({ enableWorker: true,
      capLevelToPlayerSize: true,
      startPosition: resumeAt > 0 ? resumeAt : -1 },
      weakNet().hls));
    hls.loadSource(playUrl);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (gen !== videoGen) return;
      /* Internet fraca: teto no nivel leve que a fonte
         realmente oferece (sem nivel leve, o menor). */
      if (weakNetOn() && hls.levels && hls.levels.length) {
        const cap = F.hlsCapLevel(hls.levels,
          weakNet().maxVideoHeight);
        if (cap >= 0) {
          hls.autoLevelCapping = cap;
          if (hls.currentLevel > cap) hls.currentLevel = cap;
        }
      }
      v.play().catch(() => {});
    });
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data && data.fatal) {
        const code = data.response && data.response.code;
        if (code === 451) s.failReason = 'drm';
        recordPlayError('video', 'HLS fatal: '
          + F.sanitizeText(data.type, 40) + '/'
          + F.sanitizeText(data.details, 80)
          + (code ? ' HTTP ' + code : ''));
        /* Direto falhou (403 de UA/Referer, CORS, http):
           uma tentativa pelo proxy antes de desistir.
           DRM nao adianta repetir. */
        if (s.failReason !== 'drm'
            && data.type !== Hls.ErrorTypes.MEDIA_ERROR
            && retryViaProxy()) return;
        /* No meio de um seek, sourceError tenta recuperar
           nesta fonte antes de trocar. */
        sourceError(gen,
          data.type === Hls.ErrorTypes.MEDIA_ERROR
            ? 'media' : 'network');
      }
    });
  } else if (isHls
      && v.canPlayType('application/vnd.apple.mpegurl')) {
    /* Sem MSE/hls.js: HLS nativo do Chromium, se houver. */
    v.src = playUrl;
    v.play().catch(() => {});
  } else {
    v.src = playUrl;
    v.play().catch(() => {});
  }
  /* Aplica/confere a retomada nesta fonte, qualquer tipo:
     arquivo e HLS nativo buscam aqui (antes HLS nativo nao
     retomava nunca); HLS com hls.js ja pediu startPosition,
     mas se comecou longe atras do alvo (playlist ao vivo/
     startPosition ignorado) busca agora. Tentativas com
     teto pra fonte que reseta o seek nao entrar em loop;
     esgotadas, a guarda de seek troca de fonte no alvo. */
  let resumeAttempts = 0;
  const applyPendingResume = () => {
    if (gen !== videoGen || !playCtx) return false;
    const target = pendingResumeTarget();
    if (!(target > 0)) return false;
    const d = F.pendingResumeDecision({ target,
      currentTime: v.currentTime, duration: v.duration });
    if (d.action === 'done') {
      playCtx.pendingResume = null;
      return false;
    }
    if (d.action === 'wait') return false;
    if (d.action === 'giveup') {
      /* Duracao inicial pode ser parcial (playlist EVENT):
         so desiste/pula quando ja da pra tocar. */
      if (v.readyState < 3) return false;
      /* Fonte muito mais curta que a posicao (trailer/outro
         corte): com outra fonte na lista, pula pra ela no
         mesmo alvo em vez de tocar o comeco e sobrescrever
         o progresso. Perto do fim ou ultima fonte: desiste
         da retomada e toca esta do comeco. */
      if (playCtx.it && v.duration < target - 300
          && playCtx.at + 1 < playCtx.sources.length) {
        recordPlayError('video',
          'Fonte curta demais pra posicao guardada ('
          + (s.origin || 'fonte') + '), tentando a proxima');
        capturePlayPosition();
        nextSource(gen);
        return true;
      }
      playCtx.pendingResume = null;
      if (v.currentTime > target - 5) v.currentTime = 0;
      return false;
    }
    if (resumeAttempts >= 3) {
      /* Fonte reseta o seek toda vez: mesma fonte pelo
         proxy, depois a proxima, sempre no alvo. Ultima
         fonte fica tocando com a pendencia guardada (o
         progresso salvo nao e sobrescrito pelo comeco). */
      if (retryViaProxy()) return true;
      if (playCtx.at + 1 < playCtx.sources.length) {
        capturePlayPosition();
        nextSource(gen);
        return true;
      }
      return false;
    }
    resumeAttempts++;
    markSeek(target);
    try { v.currentTime = target; } catch (e) {}
    return true;
  };
  v.onloadedmetadata = () => {
    if (gen !== videoGen) return;
    applyPendingResume();
    drawPlayerControls();
  };
  v.ondurationchange = () => { applyPendingResume(); };
  v.onerror = () => {
    if (!isHls && retryViaProxy()) return;
    sourceError(gen, 'media');
  };
  /* Feedback discreto de carregamento: aparece no buffering
     (inclusive pos-seek) e some quando volta a tocar. */
  v.onwaiting = () => { if (!v.paused) showBuffering(true); };
  v.onseeking = () => { if (!v.paused) showBuffering(true); };
  v.onplaying = () => {
    if (gen !== videoGen) return;
    /* Tocando longe atras do alvo = retomada/seek resetado
       pela fonte: busca de novo (com teto) em vez de aceitar
       o comeco. No alvo, limpa guarda e pendencia. */
    if (applyPendingResume()) return;
    clearSeekGuard(true);
  };
  v.oncanplay = () => {
    if (gen !== videoGen) return;
    if (!v.seeking) showBuffering(false);
    applyPendingResume();
  };
  v.onseeked = () => {
    /* Seek caiu em trecho ja carregado: nada a tolerar. */
    if (gen === videoGen && v.readyState >= 3)
      clearSeekGuard(true);
  };
  /* Watchdog de stall: fonte que nao comeca em 12s ou congela
     por 10s no meio cai pra proxima (retomando a posicao). */
  clearInterval(videoWatchdog);
  let lastPos = -1, lastAdvanceAt = Date.now();
  videoWatchdog = setInterval(() => {
    if (gen !== videoGen || !playCtx) {
      clearInterval(videoWatchdog); return;
    }
    if (v.paused || v.ended || v.seeking) {
      lastAdvanceAt = Date.now();
      lastPos = v.currentTime;
      return;
    }
    if (v.currentTime > lastPos + 0.25) {
      lastPos = v.currentTime;
      lastAdvanceAt = Date.now();
      return;
    }
    /* Stall logo depois de seek: espera a tolerancia (o
       prazo da guarda troca de fonte se nao voltar). */
    if (seekGuard && seekGuard.gen === gen) {
      const d = F.seekStallDecision({ seekActive: true,
        msSinceSeek: Date.now() - seekGuard.at,
        toleranceMs: weakNet().seekToleranceMs,
        paused: v.paused, ended: v.ended, advanced: false });
      if (d.action === 'wait') {
        showBuffering(true);
        return;
      }
    }
    const limit = v.currentTime < 1
      ? weakNet().stallStartMs : weakNet().stallMidMs;
    if (Date.now() - lastAdvanceAt > limit) {
      clearInterval(videoWatchdog);
      /* Travou com retomada pendente em fonte direta: a
         mesma fonte pelo proxy (Range no main) antes de
         desistir dela; posicao capturada nos dois caminhos. */
      if (pendingResumeTarget() > 0 && retryViaProxy())
        return;
      nextSource(gen);
    }
  }, 1000);
  clearInterval(saveTimer);
  saveTimer = setInterval(() => {
    saveVideoProgress();
    videoTick();
  }, 1000);
  };
  const kind0 = s.kind || F.streamKind(s.url, s.label);
  s.kind = kind0;
  if (kind0 === 'dash') {
    /* PC nao tem player DASH: pula na hora com motivo,
       sem esperar watchdog, e o aviso final e honesto. */
    s.failReason = 'dash';
    recordPlayError('video', 'Fonte DASH pulada ('
      + (s.origin || 'fonte') + ')');
    nextSource(gen, 'dash');
    return;
  }
  if (kind0 !== 'unknown') { start(kind0); return; }
  /* Sem extensao: fareja pelo proxy. HLS confirmado toca
     pelo proxy (filhos reescritos + headers); DASH/DRM
     pula com motivo; farejo inconclusivo tenta HLS no
     ao vivo e arquivo em filme/serie, como antes. */
  showBuffering(true);
  probeSourceKind(s).then(probe => {
    if (gen !== videoGen || !playCtx
        || playCtx.sources[playCtx.at] !== s) return;
    showBuffering(false);
    if (probe.drm) {
      s.failReason = 'drm';
      recordPlayError('video', 'Fonte protegida por DRM ('
        + (s.origin || 'fonte') + ')');
      nextSource(gen, 'drm');
      return;
    }
    if (probe.kind === 'dash') {
      s.kind = 'dash';
      s.failReason = 'dash';
      nextSource(gen, 'dash');
      return;
    }
    if (probe.kind === 'hls' || probe.kind === 'file') {
      s.kind = probe.kind;
      /* Farejo passou pelo proxy: toca por ele tambem
         (headers/UA/filhos ja provados nesse caminho). */
      start(probe.kind, true);
      return;
    }
    start(!playCtx.it || s.live ? 'hls' : 'file');
  });
}
function nextSource(gen, reason) {
  if (gen !== undefined && gen !== videoGen) return;
  if (!playCtx || !playCtx.sources) return;
  const failed = playCtx.sources[playCtx.at];
  recordPlayError('video', 'Fonte falhou'
    + (failed && failed.origin
      ? ' (' + failed.origin + ')' : '')
    + (playCtx.it ? ' em ' + playCtx.it.title : ''));
  /* Alvo pendente de seek/retomada nao regride pra onde o
     elemento esta; sem pendencia, vale onde estava tocando
     (exato, mesmo abaixo do limiar). */
  capturePlayPosition();
  if (playCtx.at + 1 >= playCtx.sources.length) {
    /* Personalizado: acabou o grupo lingua+qualidade.
       Nunca cai pra outra qualidade/lingua sozinho:
       avisa claro e reabre o seletor pra pessoa escolher. */
    if (playCtx.custom && playCtx.custom.lang) {
      const allDashDrm = playCtx.sources.length
        && playCtx.sources.every(s =>
          s.failReason === 'dash' || s.failReason === 'drm');
      const msg = allDashDrm
        ? F.sourceFailMessage(playCtx.sources)
        : F.customFailMessage(playCtx.custom.lang,
          playCtx.custom.quality);
      $('#player-msg').textContent = msg;
      stopVideo();
      openCustomPicker(msg);
      return;
    }
    $('#player-msg').textContent =
      F.sourceFailMessage(playCtx.sources);
    return;
  }
  toast(reason === 'dash'
    ? 'Fonte em DASH (PC não toca), tentando a próxima…'
    : reason === 'drm'
      ? 'Fonte protegida por DRM, tentando a próxima…'
      : 'Fonte falhou, tentando a próxima…');
  playSourceAt(playCtx.at + 1);
}
function saveVideoProgress() {
  if (!playCtx || !playCtx.it) return;
  const v = $('#video');
  /* Nao salva o comeco por cima da posicao guardada quando
     a retomada/seek ainda nao assentou nesta fonte, nem
     duracao infinita/desconhecida. Chamado a cada 1s, ao
     pausar, ao sair do player, ao esconder a janela e ao
     fechar o app -- conta e convidado igual (namespace
     local da identidade). */
  if (!F.progressSaveAllowed({
    currentTime: v.currentTime, duration: v.duration,
    pendingTarget: pendingResumeTarget() })) return;
  saveContinue(playCtx.it, playCtx.season, playCtx.episode,
    v.currentTime, v.duration);
}
/* Pular abertura/resumo (v2.0.1), igual Android: correcao
   exata do episodio > timestamps IntroDB/TheIntroDB > janela
   aprendida da temporada (mediana, sincronizada em
   skip_segments_v2) > padrao curto. Antes era janela fixa
   8-93s e o aprendizado nem era gravado (pc_intro_ era chave
   so deste PC). Recap e abertura sao botoes separados. */
const SS = window.SkipSegments;
function skipEpisodeKey() {
  return playCtx && playCtx.it
    ? playCtx.it.id + ':' + playCtx.season + ':' + playCtx.episode : '';
}
async function fetchExternalSegs() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') return;
  const m = String(playCtx.it.id || '').match(/tt\d{5,}/);
  const season = Math.max(1, playCtx.season || 1);
  const episode = Math.max(1, playCtx.episode || 1);
  const key = (m ? m[0] : '') + '|' + season + '|' + episode;
  if (!m) { skipExternalLoaded = true; return; }
  if (key === skipExternalKey) return;
  skipExternalKey = key;
  skipExternal = []; skipExternalLoaded = false;
  skipExternalNoIntro = false;
  const cacheKey = 'skip_cache_' + m[0] + '_' + season + '_' + episode;
  const cached = P.getJson(cacheKey, null);
  if (cached && cached.at) {
    const age = Date.now() - cached.at;
    const positive = (cached.segs || []).length > 0;
    if (age < (positive ? 30 : 2) * 24 * 3600 * 1000) {
      skipExternal = SS.sorted((cached.segs || []).map(x =>
        SS.seg(x[0], x[1], x[2], 3, 0)).filter(Boolean));
      skipExternalNoIntro = !!cached.noIntro;
      skipExternalLoaded = true;
      return;
    }
  }
  const v = $('#video');
  const durMs = v && v.duration ? Math.floor(v.duration * 1000) : 0;
  const [a, b] = await Promise.all([
    getJson('https://api.introdb.app/segments?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode, 10000),
    getJson('https://api.theintrodb.org/v4/media?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode
      + (durMs ? '&duration_ms=' + durMs : ''), 10000),
  ]);
  if (key !== skipExternalKey) return;
  const merged = SS.mergeExternal(
    a ? SS.parseIntroDb(a, durMs) : [],
    b && !b.error ? SS.parseTheIntroDb(b, durMs) : [], durMs);
  skipExternal = merged;
  skipExternalNoIntro = !!(a && a.no_intro && a.no_recap
    && !merged.length);
  skipExternalLoaded = true;
  P.set(cacheKey, { at: Date.now(),
    segs: merged.map(x => [x.start, x.end, x.kind]),
    noIntro: skipExternalNoIntro });
}
function skipSegments() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return [];
  const v = $('#video');
  const durMs = v && v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return [];
  fetchExternalSegs();
  const learned = SS.learned(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, durMs);
  const out = [];
  const add = x => {
    if (x && !out.some(y => y.kind === x.kind)) out.push(x);
  };
  learned.filter(x => x.source === 4).forEach(add);
  skipExternal.forEach(add);
  learned.forEach(add);
  if (!out.length) {
    const old = P.getJson('pc_intro_' + playCtx.it.id, null);
    if (old && old.end > old.start)
      add(SS.seg(old.start * 1000, old.end * 1000, 0, 2, durMs));
  }
  if (!out.length && skipExternalLoaded && !skipExternalNoIntro)
    add({ start: 0, end: durMs ? Math.min(100000, durMs * 0.2) : 100000,
      kind: playCtx.episode > 1 ? 2 : 0, source: 0 });
  return SS.sorted(out);
}
function skipSegmentAt(posMs, upcoming) {
  let next = null;
  for (const seg of skipSegments()) {
    if (posMs >= seg.start - 2000 && posMs < seg.end - 3000)
      return seg;
    if (upcoming && posMs < seg.start && !next) next = seg;
  }
  return next;
}
function saveSkipLearn(kind, startMs, endMs, exact) {
  if (!playCtx || !playCtx.it) return;
  const store = SS.learn(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, kind,
    startMs, endMs, exact);
  P.set('skip_segments_v2', store);
}
function learnSkipFromSeek(targetSec) {
  if (skipSeeking || !playCtx || !playCtx.it
      || playCtx.it.type !== 'series') return;
  const v = $('#video');
  const from = v.currentTime * 1000, target = targetSec * 1000;
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return;
  if (lastSkipAt && Date.now() - lastSkipAt < 30000
      && Math.abs(target - lastSkipTarget) > 8000
      && target > 10000 && target < 25 * 60 * 1000) {
    if (target > lastSkipStart + 10000)
      saveSkipLearn(lastSkipKind >= 0 ? lastSkipKind : 0,
        lastSkipStart, target, true);
    lastSkipAt = 0;
    return;
  }
  if (target > from + 5000 && from < 15 * 60 * 1000
      && target < 25 * 60 * 1000) {
    const key = skipEpisodeKey();
    if (burstFrom < 0 || key !== burstKey
        || Date.now() - burstAt > 4000) burstFrom = from;
    burstKey = key; burstTarget = target; burstAt = Date.now();
    clearTimeout(burstTimer);
    burstTimer = setTimeout(finalizeBurst, 2500);
  } else if (target < from - 5000) {
    burstFrom = -1; clearTimeout(burstTimer);
  }
}
function finalizeBurst() {
  const from = burstFrom, target = burstTarget;
  burstFrom = -1;
  if (from < 0 || skipEpisodeKey() !== burstKey) return;
  const v = $('#video');
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (target - from < 20000 || target > 25 * 60 * 1000
      || (durMs && target > durMs * 0.45)) return;
  let kind = -1, start = -1;
  for (const seg of skipSegments()) {
    if (from <= seg.end - 5000 && target >= seg.end - 15000
        && from < seg.end) { kind = seg.kind; start = seg.start; break; }
  }
  if (kind < 0) {
    kind = playCtx.episode > 1 && from < 30000 && target <= 110000
      ? SS.COMBINED : SS.INTRO;
    start = from <= 20000 ? Math.max(0, from - 2000) : -1;
  }
  saveSkipLearn(kind, start, target, true);
}
function videoSeekTo(sec) {
  const v = $('#video');
  if (!v.duration) {
    markSeek(Math.max(0, sec));
    v.currentTime = Math.max(0, sec);
    return;
  }
  const target = Math.max(0, Math.min(sec, v.duration - 5));
  learnSkipFromSeek(target);
  markSeek(target);
  v.currentTime = target;
  pokePlayerUi();
}
function doSkipIntro() {
  const v = $('#video');
  const seg = skipSegmentAt(v.currentTime * 1000, true);
  if (!seg) { videoSeekTo(v.currentTime + 85); return; }
  skipSeeking = true;
  lastSkipAt = Date.now();
  lastSkipTarget = seg.end + 300;
  lastSkipKind = seg.kind; lastSkipStart = seg.start;
  skipShownFor = skipEpisodeKey() + '|' + seg.kind;
  $('#skip-intro').classList.add('hidden');
  markSeek((seg.end + 300) / 1000);
  v.currentTime = (seg.end + 300) / 1000;
  skipSeeking = false;
  pokePlayerUi();
}
function videoTick() {
  const v = $('#video');
  if (playCtx && !v.paused) {
    if (playCtx.it && kidsAllowedItem(playCtx.it))
      statsTick(playCtx.it.type,
        'v|' + playCtx.it.id + ':' + playCtx.season + ':'
          + playCtx.episode,
        (playCtx.it.genres || []).map(genrePt));
    else if (!playCtx.it && playCtx.title
        && (!kidsActive() || ['Infantil', 'Família']
          .includes(playCtx.tvGroupName || '')))
      statsTick('tv', 'tv|' + playCtx.title,
        [playCtx.tvGroupName || 'TV ao vivo']);
  }
  if (!playCtx || !v.duration) return;
  $('#v-cur').textContent = fmtT(v.currentTime);
  $('#v-dur').textContent = fmtT(v.duration);
  if (document.activeElement !== $('#v-seek'))
    $('#v-seek').value = Math.floor(v.currentTime / v.duration * 1000);
  const skip = $('#skip-intro');
  const seg = P.get('set_skip_intro', true)
    ? skipSegmentAt(v.currentTime * 1000, false) : null;
  const key = skipEpisodeKey();
  if (seg && skipShownFor !== key + '|' + seg.kind) {
    skip.textContent = SS.label(seg.kind);
    skip.classList.remove('hidden');
    skip.onclick = doSkipIntro;
  } else skip.classList.add('hidden');
  /* Cues novas do HLS entram com a linha padrão: reaplica
     a posição vertical escolhida (1x/s, so faixa visivel). */
  applySubCueLine();
  maybeNextEpisodeCard(v);
}
function nextEpisodeOf() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return null;
  const eps = detailEps.length && detailItem === playCtx.it
    ? detailEps : knownEpisodesFor(playCtx.it.id, playCtx.it);
  if (eps && eps.length) {
    /* Lista conhecida: sem proximo, nao inventa episodio. */
    const nx = F.nextEpisode(eps, playCtx.season,
      playCtx.episode);
    if (!nx) return null;
    const full = eps.find(e => e.season === nx.season
      && (e.episode || e.number) === nx.episode);
    return { season: nx.season, episode: nx.episode,
      name: (full && full.name) || '' };
  }
  return { season: playCtx.season, episode: playCtx.episode + 1,
    name: '' };
}
function maybeNextEpisodeCard(v) {
  const card = $('#next-ep');
  if (!P.get('set_auto_episode', true) || !playCtx
      || !playCtx.it || playCtx.it.type !== 'series'
      || !v.duration) { card.classList.add('hidden'); return; }
  const left = v.duration - v.currentTime;
  if (left <= 60 && left > 30 && !v.paused) {
    const early = nextEpisodeOf();
    if (early) prefetchNextSources(early);
  }
  const key = playCtx.it.id + ':' + playCtx.season + ':'
    + playCtx.episode;
  if (left > 30 || left <= 0 || nextEpCancelled === key
      || v.paused) {
    if (left > 30) card.classList.add('hidden');
    return;
  }
  const nx = nextEpisodeOf();
  if (!nx) { card.classList.add('hidden'); return; }
  if (card.dataset.key !== key) {
    card.dataset.key = key;
    card.innerHTML = '<div class="tag">A SEGUIR</div>'
      + '<h3>T' + nx.season + ' E' + nx.episode
      + (nx.name ? ' · ' + esc(nx.name) : '') + '</h3>'
      + '<div class="bar"><i></i></div>'
      + '<div class="row-btns"><button class="btn green" '
      + 'id="nx-now">Assistir agora</button>'
      + '<button class="btn" id="nx-cancel">Cancelar</button></div>';
    $('#nx-now').onclick = () => playNextEpisode();
    $('#nx-cancel').onclick = () => {
      nextEpCancelled = key;
      card.classList.add('hidden');
    };
    prefetchNextSources(nx);
  }
  card.classList.remove('hidden');
  const bar = card.querySelector('.bar i');
  if (bar) bar.style.width = Math.max(0, Math.min(100,
    left / 30 * 100)) + '%';
}
let prefetchedNext = null;
function prefetchNextSources(nx) {
  if (!playCtx || !nx) return null;
  if (!weakNet().prefetchNext) return null;
  const it = playCtx.it;
  const key = it.id + ':' + nx.season + ':' + nx.episode;
  if (prefetchedNext && prefetchedNext.key === key)
    return prefetchedNext.promise;
  const promise = fetchSources(it, nx.season, nx.episode,
    playCtx.mode || 'dubbed').catch(() => []);
  prefetchedNext = { key, promise };
  return promise;
}
function playNextEpisode() {
  const nx = nextEpisodeOf();
  if (!nx || !playCtx) return;
  saveVideoProgress();
  const it = playCtx.it, mode = playCtx.mode || 'dubbed';
  const key = it.id + ':' + nx.season + ':' + nx.episode;
  const pre = prefetchedNext && prefetchedNext.key === key
    ? prefetchedNext.promise : null;
  prefetchedNext = null;
  /* Personalizado segue no mesmo idioma+qualidade no
     proximo episodio; sem fonte desse grupo la, o
     seletor reabre em vez de trocar sozinho. */
  const customPick = mode === 'custom' && playCtx.custom
    && playCtx.custom.lang
    ? { lang: playCtx.custom.lang,
        quality: playCtx.custom.quality } : null;
  playTitle(it, nx.season, nx.episode, mode, pre,
    undefined, 0, customPick);
}
/* startAt: fonte escolhida na lista do detalhe do filme;
   abre direto nela, com a lista inteira pra failover. */
async function playTitle(it, season, episode, mode, preSources,
    startAt, resumeSec, customPick) {
  if (!kidsAllowedItem(it)) { kidsBlock(); return; }
  tvPlayGen++;
  mode = mode || 'dubbed';
  const title = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  /* resumeSec (Cast recebido): posicao exata de quem
     mandou, vale mesmo abaixo de 30s. */
  playCtx = { it, season, episode, title, sources: [], at: 0,
    mode, resume: resumeSec > 0 ? resumeSec
      : savedProgress(it, season, episode),
    resumeExact: resumeSec > 0 };
  recordVideoTaste(it, 1);
  nextEpCancelled = '';
  skipShownFor = '';
  skipExternalKey = ''; skipExternal = [];
  skipExternalLoaded = false; lastSkipAt = 0; burstFrom = -1;
  fetchExternalSegs();
  fetchExternalSubs(it, season, episode, mode);
  openPlayerUi(title);
  $('#player-src').innerHTML = '';
  $('#player-msg').textContent = 'Buscando fontes '
    + (mode === 'subbed' ? 'legendadas'
      : mode === 'custom' ? '' : 'dubladas') + '…';
  stopVideo();
  pauseMusic();
  let sources = preSources
    ? await Promise.resolve(preSources).catch(() => []) : [];
  if (!sources.length)
    sources = await fetchSources(it, season, episode, mode);
  if (!playCtx || playCtx.it !== it
      || playCtx.season !== season || playCtx.episode !== episode)
    return;
  if (!sources.length) {
    recordPlayError('video', 'Nenhuma fonte encontrada para '
      + it.title);
    $('#player-msg').textContent = 'Nenhuma fonte encontrada '
      + 'agora. Tenta de novo em instantes.';
    return;
  }
  const direct = Number.isInteger(startAt)
    && startAt >= 0 && startAt < sources.length;
  if (mode === 'custom') {
    /* Personalizado: guarda tudo pra reabrir o seletor,
       mas o player so recebe o grupo lingua+qualidade
       escolhido (dropdown idem). Fonte clicada no
       detalhe entra direto no grupo dela, clicada
       primeiro no failover. */
    playCtx.custom = { lang: null, quality: null,
      allSources: sources };
    playCtx.sources = [];
    $('#player-src').innerHTML = '';
    if (direct) {
      const chosen = sources[startAt];
      startCustomGroup(F.sourceLangBucket(chosen),
        F.qualityBucket(chosen), startAt);
      return;
    }
    if (customPick && customPick.lang
        && customPick.quality) {
      const group = F.customGroupSources(sources,
        customPick.lang, customPick.quality);
      if (group.length) {
        startCustomGroup(customPick.lang,
          customPick.quality, null);
        return;
      }
      openCustomPicker('Neste episódio não tem fonte '
        + (customPick.lang === 'dubbed'
          ? 'dublada PT-BR' : 'legendada') + ' em '
        + (F.QUALITY_LABELS[customPick.quality]
          || customPick.quality)
        + '. Escolhe outra qualidade na lista.');
      return;
    }
    openCustomPicker();
    return;
  }
  playCtx.sources = sources;
  fillPlayerSrc(sources);
  playSourceAt(direct ? startAt : 0);
}
/* Dropdown do player: so as fontes que o failover pode
   tentar (no Personalizado, so o grupo escolhido).
   Rotulo sanitizado: URL de fonte nao aparece na tela. */
function fillPlayerSrc(sources) {
  $('#player-src').innerHTML = (sources || [])
    .map((s, i) =>
      '<option value="' + i + '">'
      + esc(F.sanitizeText(s.origin || 'Fonte', 60))
      + (s.dubbed ? ' · dublado' : ' · legendado') + ' · '
      + esc(F.sanitizeText(s.label || '', 90))
      + '</option>').join('');
}
/* Comeca (ou recomeca) um grupo do Personalizado:
   clicada primeiro, failover so dentro do grupo. */
function startCustomGroup(lang, quality, firstIndex) {
  if (!playCtx || !playCtx.custom) return;
  const group = F.customGroupSources(
    playCtx.custom.allSources, lang, quality, firstIndex);
  if (!group.length) {
    openCustomPicker(F.customFailMessage(lang, quality));
    return;
  }
  /* Reabrir o seletor depois de um grupo falhar e escolher
     outro mantem a posicao; na abertura, captura devolve a
     retomada guardada (elemento ainda em 0). */
  capturePlayPosition();
  playCtx.custom.lang = lang;
  playCtx.custom.quality = quality;
  playCtx.sources = group;
  playCtx.at = 0;
  fillPlayerSrc(group);
  closeModal();
  playSourceAt(0);
}
/* Seletor do Personalizado: Dublado PT-BR e Legendado
   em secoes separadas, dentro de cada uma os grupos
   4K/1080p/720p/480p/Outras com contagem e fontes. */
function openCustomPicker(notice) {
  if (!playCtx || !playCtx.custom) return;
  const sections = F.groupCustomSources(
    playCtx.custom.allSources);
  $('#player-msg').textContent = notice
    || 'Escolha o idioma e a qualidade na lista.';
  const sectionHtml = sec =>
    '<section class="custom-sec custom-' + sec.lang + '">'
    + '<h2>' + esc(sec.label)
    + ' <span class="custom-count">' + sec.total
    + (sec.total === 1 ? ' fonte' : ' fontes')
    + '</span></h2>'
    + (sec.total ? sec.qualities.map(q =>
        '<div class="custom-q"><h3>' + esc(q.label)
        + ' <span class="custom-count">' + q.count
        + (q.count === 1 ? ' fonte' : ' fontes')
        + '</span></h3><div class="src-grid">'
        + q.sources.map(({ source, index }) =>
            '<button class="src-row custom-src" '
            + 'data-lang="' + sec.lang
            + '" data-quality="' + q.quality
            + '" data-index="' + index + '">'
            + '<span class="src-main">'
            + esc(F.sanitizeText(
                source.origin || 'Fonte', 60))
            + ' · ' + esc(q.label) + ' · '
            + esc(sec.label) + '</span>'
            + (source.label
              ? '<small>' + esc(F.sanitizeText(
                  source.label, 90)) + '</small>' : '')
            + '</button>').join('')
        + '</div></div>').join('')
      : '<p class="muted">Nenhuma fonte '
        + (sec.lang === 'dubbed'
          ? 'dublada PT-BR' : 'legendada')
        + ' agora.</p>')
    + '</section>';
  openModal('<div class="custom-picker">'
    + '<h1 style="text-align:left;font-size:23px">'
    + esc(playCtx.title) + '</h1>'
    + '<p class="sub" style="text-align:left">'
    + 'Personalizado: escolha o idioma e a qualidade. '
    + 'Se uma fonte falhar, tento só fontes do mesmo '
    + 'idioma e da mesma qualidade.</p>'
    + (notice ? '<p class="custom-notice" role="alert">'
        + esc(notice) + '</p>' : '')
    + sections.map(sectionHtml).join('')
    + '<button class="link" id="custom-cancel">'
    + 'Voltar sem assistir</button></div>', true);
  document.querySelectorAll('#modal .custom-src')
    .forEach(b => {
      b.onclick = () => startCustomGroup(b.dataset.lang,
        b.dataset.quality, Number(b.dataset.index));
    });
  $('#custom-cancel').onclick = () => {
    closeModal();
    closePlayer();
  };
  const first = document.querySelector(
    '#modal .custom-src');
  if (first) first.focus();
}
function closePlayer() {
  tvPlayGen++;
  extSubClear();
  saverHide();
  saverPausedAt = 0;
  clearInterval(saverTimer);
  saveVideoProgress();
  stopVideo();
  playCtx = null;
  $('#player').classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen();
  /* Sem setView: voltar do player mantem a tela e a rolagem
     onde estavam (categoria continua aberta). A fileira do
     Continuar, porem, atualiza na hora com o progresso que
     acabou de salvar -- inclusive nascendo se estava vazia
     e sumindo se o filme terminou. */
  refreshContinueHome();
}

/* ---------- TV ao vivo (desktop) ----------
   Mesmas fontes do Android: Brasil, Portugues e Portugal
   (iptv-org), Samsung TV Plus Brasil, LG Channels Brasil (so
   os BR da lista mundial) e Pluto TV Brasil. Todos os canais
   aparecem: nada de corte em 300. Menu pensado pra desktop:
   categorias a esquerda com contagem, busca e ordenacao no
   topo, grade de canais a direita. */
const TV_LISTS = [
  { label: 'Brasil', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/br.m3u' },
  { label: 'Português', group: '',
    url: 'https://iptv-org.github.io/iptv/languages/por.m3u' },
  { label: 'Portugal', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/pt.m3u' },
  { label: 'Samsung TV Plus Brasil',
    group: 'Samsung TV Plus Brasil',
    url: 'https://apsattv.com/ssungbra.m3u' },
  { label: 'LG Channels Brasil', group: 'LG Channels Brasil',
    url: 'https://apsattv.com/lg.m3u', filterBr: true },
];
/* Vistoria 19/12/2026: canais novos testados um a um
   (manifesto HLS + segmento) das listas publicas iptv-org;
   mortos = 404/manifesto vazio nas duas tentativas.
   Timeout/403 ficaram: trava de regiao pode abrir no
   Brasil. Favorito e por nome e nao some. */
const TV_EXTRAS = [{"name": "A&E Latin America", "group": "Variedades", "url": "http://138.121.15.230:9002/A&E/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/df/A%26E_Network_logo.svg/960px-A%26E_Network_logo.svg.png", "source": "Mais canais"}, {"name": "AMC Series Latin America", "group": "Séries", "url": "http://45.171.64.30:6060/play/a005/index.m3u8", "logo": "https://amc-series.s3.amazonaws.com/menu/hbfen1Gom0_k1cyqi7rw4-amc-series-train-w.png", "source": "Mais canais"}, {"name": "AXN Latin America", "group": "Filmes", "url": "http://138.121.15.230:9002/AXN/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/5/52/AXN_logo_%282015%29.svg/960px-AXN_logo_%282015%29.svg.png", "source": "Mais canais"}, {"name": "Animal Planet Latin America HD", "group": "Documentários", "url": "https://cdnbarinas.tvzamora.com/animal_planet/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/20/2018_Animal_Planet_logo.svg/960px-2018_Animal_Planet_logo.svg.png", "source": "Mais canais"}, {"name": "CNN International Latin America", "group": "Notícias", "url": "http://168.228.44.241:9997/play/a073/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b8/CNN-International-Logo.svg/960px-CNN-International-Logo.svg.png", "source": "Mais canais"}, {"name": "Cartoon Network Latin America South Pacific", "group": "Animação", "url": "https://cdnbarinas.tvzamora.com/cartoon_network/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "source": "Mais canais"}, {"name": "Cinemax Latin America", "group": "Filmes", "url": "https://streaming.onnethn.com/CINEMAX/playlist.m3u8", "logo": "https://i.imgur.com/cZWoJWD.png", "source": "Mais canais"}, {"name": "Cinemax Latin America HD", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/cinemax/index.m3u8", "logo": "https://i.imgur.com/cZWoJWD.png", "source": "Mais canais"}, {"name": "De Pelicula Latin America", "group": "Filmes", "url": "http://15.204.196.147:22880/RECEPCION-DPELICULA-LATAM-FHD/video.m3u8", "logo": "https://i.imgur.com/aksM8pa.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America", "group": "Infantil", "url": "http://181.224.200.5:2277/play/a00o/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America Chile", "group": "Infantil", "url": "http://38.224.231.176:8000/play/a01j/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America Colombia", "group": "Infantil", "url": "http://38.134.250.110:8000/play/a003/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Disney Channel Latin America Center", "group": "Animação", "url": "http://181.78.8.199:8000/play/a0dn/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "source": "Mais canais"}, {"name": "Disney Channel Latin America North", "group": "Animação", "url": "http://138.121.15.230:9002/DISNEY-CHANNEL/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "source": "Mais canais"}, {"name": "Disney Jr. Latin America South", "group": "Animação", "url": "http://45.185.163.75:8000/play/a016/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/e/e3/2024_Disney_Jr._Logo.svg", "source": "Mais canais"}, {"name": "ESPN 5 Latin America", "group": "Esportes", "url": "http://181.78.12.119:16123/play/ch19/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/ESPN_5_logo.svg/960px-ESPN_5_logo.svg.png", "source": "Mais canais"}, {"name": "ESPN 6 Latin America", "group": "Esportes", "url": "http://38.250.174.39:8199/play/a01a/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/ESPN_6_logo.svg/960px-ESPN_6_logo.svg.png", "source": "Mais canais"}, {"name": "FX Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/FXHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4d/FX_International_logo.svg/960px-FX_International_logo.svg.png", "source": "Mais canais"}, {"name": "Golf Channel Latin America", "group": "Esportes", "url": "http://15.204.246.24:8080/GolfChannelHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/23/Golf_Channel_Logo_2018.png/960px-Golf_Channel_Logo_2018.png", "source": "Mais canais"}, {"name": "HBO 2 Latin America HD", "group": "Filmes", "url": "http://45.171.64.30:6060/play/a00i/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/HBO2_logo.svg/960px-HBO2_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hbohd/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Latin America SD", "group": "Filmes", "url": "https://streaming.onnethn.com/HBO/playlist.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Xtreme Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hboxtreme/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/HBO_Xtreme.svg/960px-HBO_Xtreme.svg.png", "source": "Mais canais"}, {"name": "HBO+ Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hbomas/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/Logohboplus2019.svg/960px-Logohboplus2019.svg.png", "source": "Mais canais"}, {"name": "History 2 Latin America", "group": "Documentários", "url": "http://138.121.15.230:9002/HISTORY-2/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c9/History2_logo_%282022%29.svg/500px-History2_logo_%282022%29.svg.png", "source": "Mais canais"}, {"name": "History Latin America", "group": "Documentários", "url": "http://15.204.246.24:8080/HistoryHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/History_%282021%29.svg/500px-History_%282021%29.svg.png", "source": "Mais canais"}, {"name": "Investigation Discovery Latin America", "group": "Documentários", "url": "http://38.250.174.39:8199/play/a03f/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/InvestigationDiscoveryLogo2020.svg/960px-InvestigationDiscoveryLogo2020.svg.png", "source": "Mais canais"}, {"name": "Lifetime Latin America", "group": "Variedades", "url": "http://138.121.15.230:9002/LIFETIME/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "source": "Mais canais"}, {"name": "Lifetime Latin America Mexico", "group": "Variedades", "url": "https://streaming.onnethn.com/LIFETIME/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "source": "Mais canais"}, {"name": "MTV Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/MTVHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/MTV_2021_%28brand_version%29.svg/960px-MTV_2021_%28brand_version%29.svg.png", "source": "Mais canais"}, {"name": "National Geographic Latin America", "group": "Documentários", "url": "http://15.204.246.24:8080/NatGeoHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/Natgeologo.svg/960px-Natgeologo.svg.png", "source": "Mais canais"}, {"name": "Nick Jr. Latin America", "group": "Infantil", "url": "https://streaming.onnethn.com/NICK_JR/playlist.m3u8", "logo": "https://i.imgur.com/KT4tdQs.png", "source": "Mais canais"}, {"name": "Nickelodeon Latin America", "group": "Infantil", "url": "http://181.78.79.131:8000/play/a0qm", "logo": "https://i.imgur.com/E84jnP8.png", "source": "Mais canais"}, {"name": "Pasiones Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/PasionesHD/index.m3u8", "logo": "https://i.imgur.com/VGnbWjO.png", "source": "Mais canais"}, {"name": "Pasiones Latin America HD", "group": "Variedades", "url": "https://cdnbarinas.tvzamora.com/pasiones/index.m3u8", "logo": "https://i.imgur.com/VGnbWjO.png", "source": "Mais canais"}, {"name": "Sony Movies Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/sonymovies/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/Sony_Movies_Logo.svg/500px-Sony_Movies_Logo.svg.png", "source": "Mais canais"}, {"name": "Star Channel Latin America", "group": "Filmes", "url": "http://15.204.246.24:8080/STARCHANNELHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/89/Star_Channel_2020.svg/960px-Star_Channel_2020.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America", "group": "Variedades", "url": "http://45.171.64.30:6060/play/a03i/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America Colombia", "group": "Variedades", "url": "http://181.78.211.244:8005/play/a09g/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America Pacific", "group": "Variedades", "url": "https://cdnbarinas.tvzamora.com/tnthd/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "Tlnovelas Latin America", "group": "Séries", "url": "http://138.121.15.230:9002/TELENOVELAS/index.m3u8", "logo": "https://i.imgur.com/Rvm38Mu.png", "source": "Mais canais"}, {"name": "Adult Swim Samurai Jack", "group": "Animação", "url": "https://adultswim-vodlive.cdn.turner.com/live/samurai-jack/stream.m3u8", "logo": "https://i.imgur.com/UOZ4VTH.png", "source": "Mais canais"}, {"name": "Cartoon Cartoons", "group": "Animação", "url": "https://cartooncartoons.thatsoretro.com/hls/stream.m3u8", "logo": "https://cartooncartoons.thatsoretro.com/logo", "source": "Mais canais"}, {"name": "Cartoon Network (United States)", "group": "Animação", "url": "https://turnerlive.warnermediacdn.com/hls/live/2023160/tooneast/noslate/VIDEO_1_5128000.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "source": "Mais canais"}, {"name": "MAX Anime", "group": "Animação", "url": "https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8", "logo": "https://i.imgur.com/Oj3hEBh.jpg", "source": "Mais canais"}, {"name": "MeTV Toons", "group": "Animação", "url": "https://sr-live-weigel1.akamaized.net/out/v1/0d1dbf29e64e47bc991796cc24fbeb97/index_2.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/2b/MeTV_Toons.png/250px-MeTV_Toons.png", "source": "Mais canais"}, {"name": "Mr Bean Animated", "group": "Animação", "url": "https://amg00627-amg00627c23-samsung-au-4110.playouts.now.amagi.tv/playlist.m3u8", "logo": "https://static.wikia.nocookie.net/logopedia/images/2/25/Mr._Bean_Animated_Series_stacked_logo.png", "source": "Mais canais"}, {"name": "Naruto", "group": "Animação", "url": "https://d21vn5eki5qsdi.cloudfront.net/playlist.m3u8", "logo": "https://i.imgur.com/M8X3Kvc.png", "source": "Mais canais"}, {"name": "RetroCrush", "group": "Animação", "url": "https://linear-899.frequency.stream/dist/cineverse/899/hls/master/playlist.m3u8", "logo": "https://i.imgur.com/M40b4YI.png", "source": "Mais canais"}, {"name": "Sonic TV", "group": "Animação", "url": "https://stream-us-east-1.getpublica.com/playlist.m3u8?network_id=2260", "logo": "https://i.imgur.com/TKhRlrR.png", "source": "Mais canais"}, {"name": "Toon Time", "group": "Animação", "url": "https://playout.vidiyo.com/api/v1/streams/m9a4ueygv2dtetpxmjicauwey8mn3e0c/playlist/1080p.m3u8", "logo": "https://static.wikia.nocookie.net/logofanon2/images/8/8c/ToonTime_%28Europe%29_%282004-2007%29.png/revision/latest?cb=20240424122956", "source": "Mais canais"}, {"name": "Xtrema Cartoons", "group": "Animação", "url": "https://stmv6.voxtvhd.com.br/xtremacartoons/xtremacartoons/playlist.m3u8", "logo": "https://i.imgur.com/X2d8y4e.png", "source": "Mais canais"}, {"name": "Yu-Gi-Oh!", "group": "Animação", "url": "https://amg01796-amg01796c19-rakuten-gb-7486.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugioh2en-rakutengb/playlist.m3u8", "logo": "https://i.imgur.com/Tl6aW2u.png", "source": "Mais canais"}, {"name": "Yu-Gi-Oh! en espanol", "group": "Animação", "url": "https://amg01796-amg01796c18-rakuten-es-7491.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugiohees-rakutenes/playlist.m3u8", "logo": "https://i.imgur.com/VH8RiHg.png", "source": "Mais canais"}];
const TV_DEAD = new Set(["https://cdn.live.br1.jmvstream.com/w/LVW-11668/ngrp:LVW11668_wiJpjbMrks_all/playlist.m3u8", "https://stmv2.srvif.com/foratedio/foratedio/playlist.m3u8", "https://vs20.live.opencaster.com/globiosat_73a904af/index.m3u8", "http://168.205.87.198:8555/live/1368/123456/150.m3u8", "https://stmv1.video.brstream.com.br/retrotv/retrotv/chunklist_w1069200121.m3u8", "http://187.102.210.46/universo/index.m3u8", "https://183.giatvcdn.com/ssh101/ssh101/tele6/playlist.m3u8", "http://hls1.sua.tv/live/globotvbahiafhdbr2/s.m3u8", "https://stream3.camara.gov.br/tv2/manifest.m3u8", "https://tv02.zas.media:1936/tvfuturo/tvfuturo/playlist.m3u8", "https://5ad482a77183d.streamlock.net/tvnordesteegmail.com/tvnordesteegmail.com/playlist.m3u8", "https://5a2b083e9f360.streamlock.net/tvpantanal/tvpantanal.sdp/playlist.m3u8", "https://video09.logicahost.com.br/tvparaense/tvparaense/playlist.m3u", "https://5cf4a2c2512a2.streamlock.net/8104/8104/playlist.m3u8", "https://5cf4a2c2512a2.streamlock.net/8236/8236/playlist.m3u8", "http://streaming03.zas.media:1935/tvsol/tvsol/playlist.m3u8", "https://5cf4a2c2512a2.streamlock.net/tvsuldeminas/tvsuldeminas/playlist.m3u8", "http://flash.softhost.com.br:1935/ufg/tvufgweb/playlist.m3u8", "https://video05.logicahost.com.br/comunitariario/comunitariario/playlist.m3u8", "https://playout172.livextend.cloud/liveiframe/_definst_/liveartvabr/playlist.m3u8", "http://50.7.120.34:8080/DAZN1/index.m3u8", "https://www.khuwemultimedia.com/hls/mntv/mntv.m3u8", "https://streaming-live.rtp.pt/liverepeater/smil:rtpmem.smil/playlist.m3u8", "https://stmv1.srvif.com/tvvitoriamz/tvvitoriamz/playlist.m3u8", "https://f593663c.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEctYnJfVGltZXNCcmFzaWxsaWNlbmNpYWRvZXhjbHVzaXZvQ05CQ19ITFM/playlist.m3u8", "https://jmp2.uk/plu-63dac28760bc8f0008a7654b.m3u8", "https://cpbr.appflux.com.br:2000/hls/1001noites/1001noites.m3u8", "https://5b7f3c45ab7c2.streamlock.net/arapuan/ngrp:arapuan_all/playlist.m3u8", "http://wz4.dnip.com.br/fratevitv/fratevitv.sdp/playlist.m3u8", "http://50.7.120.34:8080/AXN_BLACK/index.m3u8", "http://45.184.109.10/live/69393EAE6ADBC65A68F942022362A202/69.m3u8", "http://45.184.109.10/live/69393EAE6ADBC65A68F942022362A202/10.m3u8"]);
const TV_CAT_PT = { General: 'Geral', Undefined: 'Outros',
  Movies: 'Filmes', Entertainment: 'Variedades', News: 'Notícias',
  Series: 'Séries', Kids: 'Infantil', Religious: 'Religioso',
  Sports: 'Esportes', Education: 'Educação',
  Documentary: 'Documentários', Music: 'Música',
  Animation: 'Animação', Legislative: 'Legislativo',
  Outdoor: 'Natureza', Lifestyle: 'Estilo de vida',
  Comedy: 'Comédia', Business: 'Negócios', Cooking: 'Culinária',
  Culture: 'Cultura', Family: 'Família', Travel: 'Viagem',
  Weather: 'Tempo', Shop: 'Compras', Science: 'Ciência' };
const tvCatPt = g => {
  const name = String(g || '').trim();
  if (!name || /^undefined$/i.test(name) || /^null$/i.test(name))
    return 'Outros';
  return TV_CAT_PT[name] || name;
};
// Grupo do canal ja seguro p/ tela (cache antigo pode trazer
// 'Undefined'/vazio): chip, filtro e card usam sempre este.
const tvGroup = c => tvCatPt(c && c.group);

/* Bloco 4 EPG: programas ficam so em memoria (nunca no
   cache de canais, que envelheceria a grade). Fontes:
   timeline da Pluto e guia XMLTV declarado pela lista.
   Sem programa da fonte, a tela mostra o fallback limpo. */
const tvEpgStore = { byKey: new Map(), byId: {},
  guideUrls: new Set(), loadedAt: 0, loading: null };
let tvMode = 'channels', tvQuery = '', tvEpgItems = [];
const tvEpgKey = c => norm(c && c.name) + '|'
  + norm(c && c.source);
function epgForChannelPc(c) {
  const byKey = tvEpgStore.byKey.get(tvEpgKey(c));
  const source = byKey && byKey.length ? byKey
    : tvEpgStore.byId;
  return F.epgForChannel(
    Object.assign({}, c, { group: tvGroup(c) }), source,
    Date.now(), activeProfileSafe());
}
function epgLineHtml(c) {
  const epg = epgForChannelPc(c);
  if (epg.state === 'now')
    return '<b>Agora</b> ' + esc(epg.now.startLabel)
      + ' ' + esc(epg.now.title)
      + (epg.next ? ' · a seguir ' + esc(epg.next.startLabel)
          + ' ' + esc(epg.next.title) : '');
  if (epg.state === 'upcoming')
    return '<b>A seguir</b> ' + esc(epg.next.startLabel)
      + ' ' + esc(epg.next.title);
  return esc(epg.label);
}
async function loadTvEpg(all) {
  const now = Date.now();
  if (tvEpgStore.loading) return tvEpgStore.loading;
  if (now - tvEpgStore.loadedAt < 30 * 60 * 1000
      && tvEpgStore.loadedAt) return null;
  tvEpgStore.loading = (async () => {
    const tasks = [];
    const hasPlutoEpg = [...tvEpgStore.byKey.keys()]
      .some(k => k.endsWith('|pluto tv brasil'));
    if (!hasPlutoEpg
        && (all || []).some(c => String(c.source || '')
            .startsWith('Pluto')))
      tasks.push(() => plutoChannelsPc().catch(() => []));
    const ids = [...new Set((all || [])
      .map(c => c.tvgId).filter(Boolean))];
    [...tvEpgStore.guideUrls].slice(0,
      weakNetOn() ? 1 : 2).forEach(url => {
      tasks.push(async () => {
        let text = '';
        try {
          const r = window.lilhub.epgGuideFetch
            ? await window.lilhub.epgGuideFetch(url) : null;
          text = r && r.ok ? r.text : '';
        } catch (e) {}
        if (!text) text = await getText(url, 15000);
        if (!text) return;
        const byId = F.parseXmltv(text,
          { channelIds: ids, nowMs: Date.now() });
        Object.assign(tvEpgStore.byId, byId);
      });
    });
    if (tasks.length)
      await runLimited(tasks, weakNet().concurrency);
    tvEpgStore.loadedAt = Date.now();
    /* Atualiza so as linhas de EPG no lugar: busca, foco e
       rolagem ficam onde estavam. Na grade, redesenha
       devolvendo o foco pro controle que estava nele. */
    if (view === 'tv') {
      document.querySelectorAll('[data-epg-i]').forEach(el => {
        const c = tvEpgItems[Number(el.dataset.epgI)];
        if (c) el.innerHTML = epgLineHtml(c);
      });
      if (tvMode === 'grade' && window.__tvDraw) {
        const focusId = document.activeElement
          && document.activeElement.id;
        window.__tvDraw(tvQuery);
        if (focusId) {
          const again = document.getElementById(focusId);
          if (again) again.focus();
        }
      }
    }
  })().finally(() => { tvEpgStore.loading = null; });
  return tvEpgStore.loading;
}
function parseM3u(text, def) {
  const out = [];
  let name = '', logo = '', group = '', tvgId = '';
  let headers = null;
  String(text || '').split('\n').forEach(raw => {
    const line = raw.trim();
    if (line.startsWith('#EXTM3U')) {
      /* Guia XMLTV declarado pela propria lista: so https
         entra na fila do EPG (validacao final no main). */
      const guide = (line.match(
        /(?:url-tvg|x-tvg-url)="([^"]+)"/) || [])[1] || '';
      if (/^https:\/\//.test(guide))
        tvEpgStore.guideUrls.add(guide);
    } else if (line.startsWith('#EXTINF')) {
      /* Virgula fora de aspas separa o nome (features.js):
         canal com virgula no nome nao e mais cortado. */
      const ext = F.parseExtinf(line);
      name = ext.name; logo = ext.logo;
      group = ext.group; tvgId = ext.tvgId;
      headers = null;
    } else if (line.startsWith('#EXTVLCOPT:')) {
      /* Referer/UA que a lista pede (antes o PC ignorava e
         o canal caia em 403). */
      const opt = line.slice(11);
      const eq = opt.indexOf('=');
      if (eq > 0) {
        const k = opt.slice(0, eq).trim().toLowerCase();
        const v = opt.slice(eq + 1).trim();
        const hk = (k === 'http-referrer' || k === 'http-referer')
          ? 'Referer' : k === 'http-user-agent'
          ? 'User-Agent' : '';
        if (hk && v) {
          headers = headers || {};
          headers[hk] = v;
        }
      }
    } else if (line.startsWith('#EXTHTTP:')) {
      try {
        const o = JSON.parse(line.slice(9));
        Object.entries(o || {}).forEach(([k, v]) => {
          const lk = String(k).toLowerCase();
          const hk = lk === 'referer' || lk === 'referrer'
            ? 'Referer' : lk === 'user-agent' ? 'User-Agent'
            : lk === 'cookie' ? 'Cookie' : '';
          if (hk && v) {
            headers = headers || {};
            headers[hk] = String(v);
          }
        });
      } catch (e) {}
    } else if (name && !line.startsWith('#')) {
      /* URL absoluta, relativa a lista ou com headers no
         formato url|Referer=...&User-Agent=... (comum em
         lista BR). Sem resolver, o canal nascia morto. */
      const pipe = line.indexOf('|');
      const rawUrl = pipe >= 0 ? line.slice(0, pipe) : line;
      if (pipe >= 0) {
        line.slice(pipe + 1).split('&').forEach(pair => {
          const eq = pair.indexOf('=');
          if (eq <= 0) return;
          const hk = pair.slice(0, eq).trim();
          let hv = pair.slice(eq + 1).trim();
          try { hv = decodeURIComponent(hv); } catch (e) {}
          if (hk && hv) {
            headers = headers || {};
            if (!headers[hk]) headers[hk] = hv;
          }
        });
      }
      const url = F.resolveStreamUrl(rawUrl, def.url || '')
        .replace(
          'cdn.live.br1.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/chunklist.m3u8',
          'cdn.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/playlist.m3u8');
      const isBr = name.includes('(BR)');
      if (url && (!def.filterBr || isBr)) {
        let clean = name.replace(/\s*\(\d+p\)/g, '')
          .replace(/\s*\[[^\]]*\]/g, '')
          .replace(/\s*\(BR\)\s*$/, '').trim();
        if (def.group.startsWith('Samsung'))
          clean = clean.replace(/^\d{3,5}\s+/, '');
        if (clean === 'TV Globo Brasilia') clean = 'Globo';
        out.push({ name: clean, logo, tvgId,
          group: def.group || tvCatPt(group.split(';')[0].trim()),
          url,
          source: def.label,
          ...(headers ? { headers } : {}) });
      }
      name = ''; logo = ''; group = ''; tvgId = '';
      headers = null;
    }
  });
  return out;
}
let plutoSess = null;
async function plutoSessionPc() {
  if (plutoSess && Date.now() < plutoSess.expiry - 300000)
    return plutoSess;
  const cid = P.get('pluto_client_id', '')
    || (crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()) + Math.random());
  P.set('pluto_client_id', cid);
  const q = new URLSearchParams({ appName: 'web',
    appVersion: '9.0.0', deviceVersion: 'unknown',
    deviceModel: 'web', deviceMake: 'chrome', deviceType: 'web',
    clientID: cid, clientModelNumber: '1.0.0',
    serverSideAds: 'false', constraints: '',
    drmCapabilities: 'widevine:L3', blockingMode: '',
    advertisingId: '',
    sessionID: crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()), userId: '' });
  const boot = await getJson('https://boot.pluto.tv/v4/start?' + q,
    20000);
  if (!boot || !boot.sessionToken) throw new Error('pluto');
  const srv = boot.servers || {};
  /* Token da sessao so vai pra host *.pluto.tv em https: o
     boot nao pode redirecionar o Bearer pra outro dominio. */
  const plutoUrl = raw => {
    try {
      const u = new URL(String(raw || ''));
      const h = u.hostname.toLowerCase();
      return u.protocol === 'https:'
        && (h === 'pluto.tv' || h.endsWith('.pluto.tv'))
        ? addonBase(u.href) : '';
    } catch (e) { return ''; }
  };
  plutoSess = { token: boot.sessionToken,
    stitcher: plutoUrl(srv.stitcher),
    params: boot.stitcherParams || '',
    channels: plutoUrl(srv.channels)
      || 'https://service-channels.clusters.pluto.tv',
    expiry: Date.now()
      + Math.min(28800, boot.refreshInSec || 28800) * 1000 };
  return plutoSess;
}
async function plutoChannelsPc(retried) {
  const sess = await plutoSessionPc();
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(sess.channels + '/v2/guide/channels',
      { signal: c.signal,
        headers: { Authorization: 'Bearer ' + sess.token } });
    /* Sessao vencida antes do prazo guardado: renova uma
       vez em vez de devolver lista vazia ate expirar. */
    if ((r.status === 401 || r.status === 403) && !retried) {
      plutoSess = null;
      return plutoChannelsPc(true);
    }
    if (!r.ok) return [];
    const d = await r.json();
    return (d.data || []).filter(o => o.id && o.name).map(o => {
      let logo = '';
      (o.images || []).forEach(im => {
        if (im.url && !im.url.endsWith('.svg')
            && (im.type === 'colorLogoPNG' || im.type === 'logo'))
          logo = im.url;
      });
      const channel = { name: o.name, logo,
        group: 'Pluto TV Brasil', tvgId: '',
        url: 'pluto-tv:' + o.id, source: 'Pluto TV Brasil' };
      const programs = F.cleanPrograms(
        o.timelines || o.timeline || [], Date.now());
      if (programs.length)
        tvEpgStore.byKey.set(tvEpgKey(channel), programs);
      return channel;
    });
  } catch (e) { return []; } finally { clearTimeout(to); }
}
async function plutoChannelUrl(id) {
  const sess = await plutoSessionPc();
  if (!sess.stitcher) throw new Error('pluto');
  return sess.stitcher + '/v2/stitch/hls/channel/'
    + encodeURIComponent(id) + '/master.m3u8?'
    + (sess.params ? sess.params + '&' : '')
    + 'jwt=' + encodeURIComponent(sess.token)
    + '&masterJWTPassthrough=true&includeExtendedEvents=true';
}
const TV_TOP = ['Globo', 'GloboNews', 'SBT', 'Record', 'Band',
  'TV Cultura', 'Cultura', 'TV Brasil', 'CNN', 'Jovem Pan',
  'RedeTV', 'Gazeta', 'Futura', 'Senado', 'Câmara'];
const tvRank = c => {
  const n = norm(c.name);
  for (let i = 0; i < TV_TOP.length; i++)
    if (n.includes(norm(TV_TOP[i]))) return i;
  return 100;
};
/* Favorito por nome normalizado (igual Android): acento/
   caixa/pontuacao nao orfanam o canal. */
const tvFavNames = () => P.getJson('tv_favorites', []);
const tvFavKeys = () => new Set(tvFavNames()
  .map(n => F.tvChannelKey(n)));
const tvIsFav = (c, keys) => (keys || tvFavKeys())
  .has(F.tvChannelKey(c.name));
/* Fonte mais confiavel primeiro (igual Android). */
const tvSrcPrio = c => {
  const src = String(c.source || '');
  if (src.startsWith('Samsung')) return 0;
  if (src.startsWith('LG Channels')) return 1;
  if (src.startsWith('Pluto')) return 2;
  if (src.startsWith('Mais canais')) return 3;
  return 4;
};
/* Uma copia confiavel por favorito (maior prioridade). */
function tvFavChannels(all) {
  const keys = tvFavKeys();
  const best = new Map();
  (all || []).forEach(c => {
    const k = F.tvChannelKey(c.name);
    if (!keys.has(k)) return;
    const cur = best.get(k);
    if (!cur || tvSrcPrio(c) < tvSrcPrio(cur)) best.set(k, c);
  });
  return tvFavNames()
    .map(n => best.get(F.tvChannelKey(n))).filter(Boolean);
}
let tvChannels = null, tvCat = 'Todos', tvSort = 'destaque';
let tvLoading = null;
/* TV rapida: cache local mostra na hora e atualiza por tras;
   sem cache, fontes em paralelo com timeout curto (antes
   esperava a mais lenta, ate 25s). */
/* Addons de TV embutidos: so fonte publica focada em canais
   abertos. Todo addon instalado tambem e consultado: se o
   manifest tiver catalogo tv/channel (filme/serie com TV,
   ex.: FrostStream), os canais entram na grade. */
/* ZinTV BR saiu em 25/12: servico suspenso pelo dono
   (503), sem correcao. Addon instalado da pessoa continua
   entrando pela lista dela. */
const BUILTIN_TV_ADDONS = [];
function tvAddonSources() {
  const seen = new Set(), out = [];
  BUILTIN_TV_ADDONS.concat(addonList()).forEach(a => {
    const base = validAddonBase(a && a.base);
    if (!base || seen.has(base)) return;
    seen.add(base);
    out.push({ name: a.name || 'Addon', base });
  });
  return out;
}
function tvAddonKey(base, type, id) {
  let h = 2166136261;
  const raw = base + '|' + type + '|' + id;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'addon-tv:' + (h >>> 0).toString(36) + ':'
    + encodeURIComponent(id);
}
async function fetchAddonTvCatalog(addon, catalog, fixed,
    maxItems, out, seen) {
  const defs = F.addonTvExtraDefs(catalog);
  let skip = 0;
  for (let page = 0; page < 20; page++) {
    const extras = Object.assign({}, fixed);
    if (skip > 0) extras.skip = String(skip);
    const data = await getJson(F.addonTvCatalogUrl(
      addon.base, catalog.type, catalog.id, extras), 15000);
    const metas = F.addonTvMetas(data);
    if (!metas.length) break;
    let added = 0;
    metas.forEach(meta => {
      if (!meta || typeof meta !== 'object') return;
      const embedded0 = F.addonMetaStreams(meta);
      const mid = meta.id != null && String(meta.id).trim()
        ? String(meta.id).trim()
        : (embedded0.videoIds[0]
          || (embedded0.streams.length
            ? 'embedded:' + F.tvChannelKey(
                meta.name || meta.title || 'canal') : ''));
      if (!mid) return;
      const url = tvAddonKey(addon.base, catalog.type, mid);
      if (seen.has(url)) return;
      seen.add(url); added++;
      const genres = Array.isArray(meta.genres) ? meta.genres : [];
      /* Previa pode trazer stream embutida/videos: guarda
         em memoria (canal de addon nunca vai pro cache)
         como reserva se /stream nao responder. */
      const embedded = embedded0;
      out.push({
        name: meta.name || meta.title || 'Canal',
        logo: F.resolveStreamUrl(
          meta.poster || meta.logo || meta.background || '',
          addon.base),
        group: tvCatPt(genres[0] || catalog.name || addon.name),
        tvgId: '', url, source: addon.name,
        addonBase: addon.base, addonType: catalog.type,
        addonId: mid,
        addonStreamTypes: addon.streamTypes || [],
        addonMetaTypes: addon.metaTypes || [],
        ...(embedded.streams.length
          ? { addonStreams: embedded.streams } : {}),
        ...(embedded.videoIds.length
          ? { addonVideoIds: embedded.videoIds } : {}),
        desc: meta.description || '',
        ageRating: meta.ageRating || meta.rating || '',
        programs: F.addonTvPrograms(meta, Date.now()),
      });
    });
    const next = F.addonTvNextSkip(skip, metas.length, added,
      defs.has('skip'), maxItems);
    if (next < 0) break;
    skip = next;
  }
}
async function fetchAddonTvChannels(addon, query) {
  const manifest = await getJson(addon.base + '/manifest.json',
    15000);
  if (!manifest || !Array.isArray(manifest.catalogs)) return [];
  const epgProvider = !!(manifest.behaviorHints
    && manifest.behaviorHints.epgProvider);
  const today = new Date().toISOString().slice(0, 10);
  const out = [], seen = new Set();
  /* Tipos que o manifest declara pra stream/meta (nem
     sempre iguais ao do catalogo): viram tentativa na
     hora de tocar, antes do chute tv/channel. */
  const resourceTypes = name => {
    const types = [];
    (Array.isArray(manifest.resources)
      ? manifest.resources : []).forEach(r => {
      if (r && typeof r === 'object' && r.name === name
          && Array.isArray(r.types))
        r.types.forEach(t => {
          if (t && !types.includes(String(t)))
            types.push(String(t));
        });
    });
    return types;
  };
  addon = Object.assign({}, addon, {
    streamTypes: resourceTypes('stream'),
    metaTypes: resourceTypes('meta') });
  const catalogs = manifest.catalogs.filter(c => c && c.id
    && F.addonTvType(c.type));
  await runLimited(catalogs.map(catalog => async () => {
    const defs = F.addonTvExtraDefs(catalog);
    const searching = !!(query && String(query).trim());
    if (searching && !defs.has('search')) return;
    if (!searching && defs.get('search')
        && defs.get('search').required) return;
    const genre = defs.get('genre');
    const genres = genre && genre.required && genre.options.length
      ? genre.options.slice(0, 32) : [''];
    for (const g of genres) {
      const fixed = {};
      if (g) fixed.genre = g;
      if (searching) fixed.search = String(query).trim();
      if (!searching && defs.get('date')
          && defs.get('date').required) fixed.date = today;
      defs.forEach((def, name) => {
        if (def.required && !(name in fixed)
            && name !== 'skip' && def.options.length)
          fixed[name] = def.options[0];
      });
      const max = searching ? 200 : 1000;
      if (!searching && epgProvider && defs.has('date')) {
        const before = out.length;
        await fetchAddonTvCatalog(addon, catalog,
          Object.assign({}, fixed, { date: today }),
          max, out, seen).catch(() => {});
        if (out.length > before) continue;
      }
      await fetchAddonTvCatalog(addon, catalog, fixed, max,
        out, seen).catch(() => {});
    }
  }), weakNet().concurrency);
  return out;
}
async function fetchAllAddonTvChannels(query) {
  const parts = await runLimited(tvAddonSources().map(addon =>
    () => fetchAddonTvChannels(addon, query).catch(() => [])),
    weakNet().concurrency);
  const seen = new Set();
  return parts.flat().filter(c => c && c.url
    && !seen.has(c.url) && seen.add(c.url));
}
async function fetchTvChannels() {
  const customM3u = String(P.get('tv_custom_m3u', '') || '')
    .split(/[,\s]+/).map(x => x.trim())
    .filter(x => /^https?:\/\//.test(x));
  const tasks = TV_LISTS.map(def => async () =>
    parseM3u(await getText(def.url, 8000), def))
    .concat(customM3u.map(url => async () =>
      parseM3u(await getText(url, 12000),
        { label: 'Minha lista', group: '', url })))
    .concat([() => plutoChannelsPc().catch(() => []),
      () => Promise.resolve(TV_EXTRAS),
      () => fetchAllAddonTvChannels().catch(() => [])]);
  const lists = await runLimited(tasks,
    weakNet().concurrency);
  /* Um card por canal: copias viram fontes reservas na
     ordem de tentativa; morto confirmado sai das reservas
     e canal so some se todas as fontes morreram. */
  const chans = F.groupTvChannels(lists.flat(), {
    deadUrls: TV_DEAD, favKeys: tvFavKeys() });
  if (chans.length) {
    tvChannels = chans;
    try {
      /* Cache sem canal de addon pessoal (link da pessoa
         nao fica guardado); reservas publicas ficam. */
      const cacheChans = F.groupTvChannels(
        chans.flatMap(c => [c].concat(c.alts || []))
          .filter(c => !c.addonBase),
        { deadUrls: TV_DEAD, favKeys: tvFavKeys() });
      P.setJson('tv_channels_cache',
        { at: Date.now(), v: 4, vistoria: '25dez',
          guideUrls: [...tvEpgStore.guideUrls].slice(0, 4),
          channels: cacheChans });
    } catch (e) {}
  }
  return tvChannels || chans;
}
async function loadTvChannels() {
  if (tvChannels) return tvChannels;
  if (!tvLoading) {
    tvLoading = (async () => {
      let cached = null;
      try { cached = P.getJson('tv_channels_cache', null); }
      catch (e) {}
      if (cached && cached.v === 4 && cached.vistoria === '25dez'
          && cached.channels && cached.channels.length) {
        tvChannels = F.groupTvChannels(cached.channels, {
          deadUrls: TV_DEAD, favKeys: tvFavKeys() });
        (Array.isArray(cached.guideUrls)
          ? cached.guideUrls : []).forEach(u => {
          if (/^https:\/\//.test(String(u || '')))
            tvEpgStore.guideUrls.add(String(u));
        });
        if (Date.now() - (cached.at || 0) > 30 * 60 * 1000)
          fetchTvChannels().then(() => {
            if (view === 'tv') setView('tv', { preserve: true });
          }).catch(() => {});
        else fetchAllAddonTvChannels().then(addonChans => {
          if (!addonChans.length || !tvChannels) return;
          const before = tvChannels.length;
          tvChannels = F.groupTvChannels(
            tvChannels.concat(addonChans),
            { deadUrls: TV_DEAD, favKeys: tvFavKeys() });
          if (tvChannels.length === before
              && !addonChans.length) return;
          if (view === 'tv') setView('tv', { preserve: true });
        }).catch(() => {});
        return tvChannels;
      }
      return fetchTvChannels();
    })().finally(() => { tvLoading = null; });
  }
  return tvLoading;
}
/* Tocar canal num lugar so (TV, busca universal e
   historico): resolve Pluto, registra no historico do
   perfil sem guardar URL e abre o player. */
async function playTvChannel(c) {
  if (!c) return;
  const gen = ++tvPlayGen;
  const profileId = activeProfileId();
  const alive = () => gen === tvPlayGen
    && profileId === activeProfileId();
  if (!F.epgChannelAllowed(
      Object.assign({}, c, { group: tvGroup(c) }),
      activeProfileSafe())) { kidsBlock(); return; }
  /* Apertou: testa as fontes do canal em ordem ate tocar
     (igual filme/serie: erro/stall do player avanca pra
     proxima fonte da lista). Addon expande pros streams
     dele, Pluto resolve a sessao, M3U entra direto com os
     headers que a lista pediu. */
  const copies = [c].concat(c.alts || []).filter(x =>
    F.epgChannelAllowed(
      Object.assign({}, x, { group: tvGroup(x) }),
      activeProfileSafe()));
  const sources = [];
  const seenUrls = new Set();
  const push = src => {
    if (!src || !src.url) return;
    const k = src.url + '|'
      + JSON.stringify(src.headers || {});
    if (seenUrls.has(k)) return;
    seenUrls.add(k);
    sources.push(src);
  };
  /* Stream de addon -> fonte: url/externalUrl absoluta ou
     relativa ao addon, headers de onde estiverem, tipo
     classificado (HLS sem extensao fareja no player). */
  const addonStream = (copy, st) => {
    if (!st) return null;
    const externalOnly = !st.url && !!st.externalUrl;
    const url = F.resolveStreamUrl(st.url || st.externalUrl,
      copy.addonBase);
    if (!url) return null;
    const label = [st.name, st.title, st.description]
      .filter(Boolean).join(' ');
    /* externalUrl de pagina web nao e video. */
    if (externalOnly
        && F.streamKind(url, label) === 'unknown'
        && /\.(?:html?|php|aspx?|jsp)(?:[?#]|$)/i.test(url))
      return null;
    const headers = F.streamHeadersOf(st, true);
    const filename = st.behaviorHints
      && st.behaviorHints.filename || '';
    return { url, origin: copy.source, live: true,
      label: label || c.name,
      kind: F.streamKind(url, label, filename),
      rank: F.addonTvStreamRank(url, label),
      ...(headers ? { headers } : {}) };
  };
  const encId = F.addonEncId;
  const fetchStreams = async (copy, type, id) => {
    const data = await getJson(copy.addonBase + '/stream/'
      + F.addonEncId(type) + '/' + encId(id) + '.json',
      12000).catch(() => null);
    return F.addonStreamsOf(data)
      .map(st => addonStream(copy, st)).filter(Boolean)
      .sort((a, b) => a.rank - b.rank);
  };
  for (const copy of copies) {
    if (!alive()) return;
    if (sources.length >= 12) break;
    if (copy.addonBase && copy.addonId) {
      /* Tipo do catalogo, tipo declarado no manifest e
         tv/channel, nessa ordem, ate vir stream. Antes
         era uma tentativa so: tipo divergente = canal
         morto mesmo com stream disponivel. */
      let found = [];
      for (const attempt of F.addonStreamAttempts(
          copy.addonType || 'tv', copy.addonId,
          copy.addonStreamTypes)) {
        if (found.length >= 6) break;
        found = found.concat(await fetchStreams(copy,
          attempt.type, attempt.id));
        if (!alive()) return;
      }
      found.sort((a, b) => a.rank - b.rank).forEach(push);
      /* Reserva embutida na previa do catalogo. */
      (copy.addonStreams || [])
        .map(st => addonStream(copy, st)).filter(Boolean)
        .sort((a, b) => a.rank - b.rank).forEach(push);
      if (found.length < 6) {
        /* Sem stream direto: meta pode trazer streams
           embutidas ou videos com id proprio de stream. */
        const videoIds = new Set(copy.addonVideoIds || []);
        for (const attempt of F.addonStreamAttempts(
            copy.addonType || 'tv', copy.addonId,
            copy.addonMetaTypes)) {
          const data = await getJson(copy.addonBase
            + '/meta/' + F.addonEncId(attempt.type)
            + '/' + encId(attempt.id) + '.json', 12000)
            .catch(() => null);
          if (!alive()) return;
          if (!data) continue;
          const meta = F.addonMetaStreams(data);
          meta.streams.map(st => addonStream(copy, st))
            .filter(Boolean)
            .sort((a, b) => a.rank - b.rank).forEach(push);
          meta.videoIds.forEach(id => videoIds.add(id));
        }
        for (const vid of [...videoIds].slice(0, 3)) {
          if (sources.length >= 12) break;
          for (const attempt of F.addonStreamAttempts(
              copy.addonType || 'tv', vid,
              copy.addonStreamTypes)) {
            const list = await fetchStreams(copy,
              attempt.type, attempt.id);
            if (!alive()) return;
            list.forEach(push);
          }
        }
      }
      continue;
    }
    let url = copy.url;
    if (String(url || '').startsWith('pluto-tv:')) {
      try { url = await plutoChannelUrl(url.slice(9)); }
      catch (err) { if (!alive()) return; continue; }
      if (!alive()) return;
    }
    if (!url || !/^https?:\/\//.test(url)) continue;
    const headers = F.cleanStreamHeaders(copy.headers);
    push({ url, origin: copy.source, label: c.name,
      live: true, kind: F.streamKind(url, c.name),
      ...(headers ? { headers } : {}) });
  }
  if (!alive()) return;
  sources.sort((a, b) =>
    (a.rank == null ? 5 : a.rank)
    - (b.rank == null ? 5 : b.rank));
  if (!sources.length) {
    toast('Esse canal não está disponível agora.');
    return;
  }
  recordTvHistory(c);
  const epgNow = epgForChannelPc(c);
  const playTitle = epgNow.state === 'now'
    ? c.name + ' · ' + epgNow.now.title : c.name;
  playCtx = { it: null, title: playTitle,
    tvGroupName: tvGroup(c), sources: sources.slice(0, 12),
    at: 0, resume: 0, season: 0, episode: 0 };
  openPlayerUi(playTitle);
  fillPlayerSrc(playCtx.sources);
  pauseMusic();
  playSourceAt(0);
}
async function renderTv(el) {
  el.innerHTML = '<div class="view-head"><h2 class="sec">TV ao vivo</h2>'
    + searchBtn('tv', 'Buscar canal') + '</div>'
    + '<div class="loading">Carregando canais…</div>';
  const rawAll = await loadTvChannels();
  if (view !== 'tv') return;
  /* Infantil na TV ao vivo: so canais Infantil/Familia.
     Animacao sozinha nao basta (canal adulto de desenho). */
  const all = kidsActive() ? rawAll.filter(c =>
    ['Infantil', 'Família'].includes(tvGroup(c))) : rawAll;
  const draw = q => {
    tvQuery = q || '';
    const favs = tvFavNames();
    const favKeys = tvFavKeys();
    const favChans = tvFavChannels(all);
    const cats = new Map();
    all.forEach(c => cats.set(tvGroup(c),
      (cats.get(tvGroup(c)) || 0) + 1));
    const catNames = [...cats.keys()].sort((a, b) =>
      cats.get(b) - cats.get(a) || a.localeCompare(b, 'pt-BR'));
    let items = (tvCat === 'Favoritos' ? favChans : all)
      .filter(c =>
        (tvCat === 'Todos' || tvCat === 'Favoritos'
          || tvGroup(c) === tvCat)
        && (!q || norm(c.name + ' ' + tvGroup(c) + ' ' + c.source)
          .includes(norm(q))));
    /* Destaque variado (nao so Globo): emissoras, noticias,
       esportes, filmes, infantil, musica e variedades em
       rodadas, sem repetir favorito nem o card na grade. */
    const destaque = (tvCat === 'Todos' && !q
        && tvMode === 'channels')
      ? F.tvDestaque(all, 14,
          new Set(favChans.map(c => F.tvChannelKey(c.name))))
      : [];
    const destaqueKeys = new Set(
      destaque.map(c => F.tvChannelKey(c.name)));
    if (destaque.length)
      items = items.filter(c =>
        !destaqueKeys.has(F.tvChannelKey(c.name)));
    items = items.slice().sort((a, b) => tvSort === 'az'
      ? a.name.localeCompare(b.name, 'pt-BR')
        || tvSrcPrio(a) - tvSrcPrio(b)
      : (tvIsFav(b, favKeys) ? 1 : 0)
        - (tvIsFav(a, favKeys) ? 1 : 0)
        || tvRank(a) - tvRank(b)
        || norm(a.name).localeCompare(norm(b.name))
        || tvSrcPrio(a) - tvSrcPrio(b)
        || a.name.localeCompare(b.name, 'pt-BR'));
    const sideBtn = (name, count) =>
      '<button class="tv-cat' + (tvCat === name ? ' on' : '')
      + '" data-cat="' + esc(name) + '"><span>' + esc(name)
      + '</span><b>' + count + '</b></button>';
    tvEpgItems = items;
    const epgRowHtml = (c, i) => {
      const epg = epgForChannelPc(c);
      const logo = c.logo
        ? '<img loading="lazy" decoding="async" src="'
          + esc(c.logo) + '" alt="" class="js-remove-on-error">'
        : '<span class="chan-noimg">'
          + esc(c.name.slice(0, 1).toUpperCase()) + '</span>';
      let body = '';
      if (epg.state === 'now') {
        body = '<div class="epg-now"><b>Agora</b> '
          + esc(epg.now.title) + '</div>'
          + (epg.progress != null
            ? '<div class="epg-prog"><i style="width:'
              + Math.round(epg.progress * 100)
              + '%"></i></div>' : '')
          + (epg.next
            ? '<div class="epg-next">A seguir '
              + esc(epg.next.startLabel) + ' · '
              + esc(epg.next.title) + '</div>' : '');
      } else if (epg.state === 'upcoming') {
        body = '<div class="epg-now"><b>A seguir</b> '
          + esc(epg.next.title) + '</div>'
          + epg.upcoming.slice(1, 3).map(x =>
            '<div class="epg-next">Depois '
            + esc(x.startLabel) + ' · ' + esc(x.title)
            + '</div>').join('');
      } else {
        body = '<div class="epg-none">' + esc(epg.label)
          + '</div>';
      }
      const time = epg.state === 'now'
        ? epg.now.startLabel
          + (epg.now.stopLabel ? '–' + epg.now.stopLabel : '')
        : epg.next ? epg.next.startLabel : '';
      return '<button class="epg-row" data-epg-row="' + i
        + '" aria-label="' + esc(c.name + '. ' + epg.label)
        + '">' + logo + '<span class="epg-main">'
        + '<span class="epg-chan">' + esc(c.name)
        + ' <span class="muted">· ' + esc(tvGroup(c))
        + '</span></span>' + body + '</span>'
        + '<span class="epg-time">' + esc(time)
        + '</span></button>';
    };
    el.innerHTML = '<div class="tv-head"><h2 class="sec">TV ao vivo'
      + '</h2><span class="muted">' + all.length
      + ' canais</span>'
      + '<span class="tv-mode" role="group" '
      + 'aria-label="Ver canais ou grade de programação">'
      + '<button id="tv-mode-channels" class="'
      + (tvMode === 'channels' ? 'on' : '')
      + '" aria-pressed="' + (tvMode === 'channels')
      + '">Canais</button>'
      + '<button id="tv-mode-grade" class="'
      + (tvMode === 'grade' ? 'on' : '')
      + '" aria-pressed="' + (tvMode === 'grade')
      + '">Grade</button></span>'
      + '<input id="tv-q" type="search" placeholder="Buscar canal…"'
      + ' value="' + esc(q || '') + '">'
      + '<select id="tv-sort"><option value="destaque"'
      + (tvSort === 'destaque' ? ' selected' : '')
      + '>Em destaque</option><option value="az"'
      + (tvSort === 'az' ? ' selected' : '')
      + '>A–Z</option></select></div>'
      + '<div class="tv-layout"><aside class="tv-side">'
      + sideBtn('Todos', all.length)
      + (favs.length ? sideBtn('Favoritos', favChans.length)
          : '')
      + catNames.map(n => sideBtn(n, cats.get(n))).join('')
      + '</aside><div class="tv-main">'
      + '<div class="muted tv-count">' + items.length
      + (items.length === 1 ? ' canal' : ' canais')
      + (tvCat !== 'Todos' ? ' em ' + esc(tvCat) : '') + '</div>'
      + (destaque.length
        ? '<h3 class="sec">Em destaque</h3>'
          + '<div class="chan-grid">'
          + destaque.map((c, i) =>
            '<div class="chan" data-dest="' + i
            + '" tabindex="0" role="button" aria-label="'
            + esc(c.name) + '">'
            + (c.logo ? '<img loading="lazy" decoding="async" src="'
              + esc(c.logo) + '" alt="" class="js-remove-on-error">'
              : '<div class="chan-noimg">'
                + esc(c.name.slice(0, 1).toUpperCase())
                + '</div>')
            + '<div class="chan-meta"><div class="ct">'
            + esc(c.name)
            + '</div><div class="cs">' + esc(tvGroup(c)) + ' · '
            + esc(c.source) + '</div>'
            + '<div class="chan-epg">'
            + epgLineHtml(c) + '</div></div></div>').join('')
          + '</div><h3 class="sec">Todos os canais</h3>'
        : '')
      + (tvMode === 'grade'
        ? '<div class="epg-list">'
          + items.map(epgRowHtml).join('') + '</div>'
        : '<div class="chan-grid">' + items.map((c, i) =>
          '<div class="chan" data-i="' + i
          + '" tabindex="0" role="button" aria-label="'
          + esc(c.name) + '">'
          + (c.logo ? '<img loading="lazy" decoding="async" src="'
            + esc(c.logo) + '" alt="" class="js-remove-on-error">'
            : '<div class="chan-noimg">'
              + esc(c.name.slice(0, 1).toUpperCase()) + '</div>')
          + '<div class="chan-meta"><div class="ct">'
          + esc(c.name)
          + '</div><div class="cs">' + esc(tvGroup(c)) + ' · '
          + esc(c.source) + '</div>'
          + '<div class="chan-epg" data-epg-i="' + i + '">'
          + epgLineHtml(c) + '</div></div>'
          + '<button class="round-btn'
          + (tvIsFav(c, favKeys) ? ' on' : '')
          + '" data-fav="1" title="Favoritar">'
          + icon(tvIsFav(c, favKeys) ? 'heartFill' : 'heart')
          + '</button></div>').join('') + '</div>')
      + (items.length ? '' : '<p class="muted">Nenhum canal '
        + 'com esse nome.</p>')
      + '</div></div>';
    const input = el.querySelector('#tv-q');
    input.oninput = () => {
      const v = input.value, pos = input.selectionStart;
      draw(v);
      const n = el.querySelector('#tv-q');
      n.focus(); n.setSelectionRange(pos, pos);
    };
    el.querySelector('#tv-sort').onchange = e => {
      tvSort = e.target.value; draw(q);
    };
    el.querySelectorAll('.tv-cat').forEach(b =>
      b.onclick = () => { tvCat = b.dataset.cat; draw(q); });
    const modeChannels = el.querySelector('#tv-mode-channels');
    const modeGrade = el.querySelector('#tv-mode-grade');
    if (modeChannels) modeChannels.onclick = () => {
      tvMode = 'channels'; draw(q);
      const again = el.querySelector('#tv-mode-channels');
      if (again) again.focus();
    };
    if (modeGrade) modeGrade.onclick = () => {
      tvMode = 'grade'; draw(q);
      const again = el.querySelector('#tv-mode-grade');
      if (again) again.focus();
      loadTvEpg(all);
    };
    el.querySelectorAll('[data-epg-row]').forEach(row => {
      row.onclick = () => {
        const c = items[Number(row.dataset.epgRow)];
        if (c) playTvChannel(c);
      };
    });
    el.querySelectorAll('[data-dest]').forEach(ch => {
      const c = destaque[Number(ch.dataset.dest)];
      ch.onclick = () => playTvChannel(c);
      ch.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          playTvChannel(c);
        }
      };
    });
    el.querySelectorAll('.chan[data-i]').forEach(ch => {
      const c = items[Number(ch.dataset.i)];
      ch.onclick = async e => {
        if (e.target.closest('[data-fav]')) {
          let f = tvFavNames();
          const was = tvIsFav(c);
          f = f.filter(x => norm(x) !== norm(c.name));
          if (!was) f = [c.name].concat(f);
          P.set('tv_favorites', f);
          draw(q);
          return;
        }
        playTvChannel(c);
      };
      ch.onkeydown = e => {
        if (e.target.closest('[data-fav]')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          playTvChannel(c);
        }
      };
    });
  };
  draw('');
  window.__tvDraw = draw;
  /* EPG chega por tras e atualiza as linhas no lugar. */
  loadTvEpg(all);
}

/* ---------- musica ---------- */
const INV = 'https://yt.chocolatemoo53.com';
let queue = [], queueAt = -1, queueMode = 'radio';
let nextGen = 0;
/* Geração da fila/próxima: toda mexida na ordem ou no
   índice invalida pré-carga/crossfade/publicação velhos.
   A assinatura do music_now continua a mesma (schema
   intacto); a geração é só local. */
let queueGen = 0;
function queueChangedLocal() {
  queueGen = window.LilConnect.nextGeneration(queueGen);
  if (typeof shuffleNextAt !== 'undefined')
    shuffleNextAt = -1;
  if (typeof schedulePreload === 'function')
    schedulePreload();
}
let shuffleOn = false, repeatMode = 0;
let clipMode = false, clipPref = false, onlyClips = false, clipUrl = '';
let sleepAtMs = 0, sleepEndOfTrack = false, sleepTimerUi = 0;
let crossfading = false, fadeNextAt = -1, crossfadeFrom = -1;
let musicWantPlay = false; // intencao, igual Android
const audios = () => [$('#audio-a'), $('#audio-b')];
/* Fonte unica (connect.js): token playSeq + teardown do
   elemento que nao vai tocar antes de qualquer play. Era a
   duplicacao: o pre-carregado trocava o ativo e o anterior
   seguia tocando junto. Logs curtos, sem URL. */
const playback = window.LilConnect.createPlayback({
  elements: audios(),
  log: msg => console.log('[lilhub-audio] ' + msg),
});
const audio = () => playback.active();
const otherAudio = () => playback.other();
/* Handlers por propriedade (nunca acumulam): ended so avanca
   uma vez por token, e colisao com next manual nao pula duas. */
/* Carregamento da musica: mesmo disco animado do video,
   no centro, so com intencao de tocar e audio travado/
   resolvendo fonte. Graca curta pra nao piscar em troca
   rapida; tocando de verdade esconde na hora. So o
   elemento ativo manda: ocioso/crossfade nao acende. */
let musicLoadingTimer = 0;
let musicLoadingGen = 0;
function musicLoadingWant(on) {
  const el = $('#music-loading');
  if (!el) return;
  if (!on) {
    musicLoadingGen++;
    clearTimeout(musicLoadingTimer);
    musicLoadingTimer = 0;
    el.classList.add('hidden');
    return;
  }
  if (!musicWantPlay) return;
  const a = audio();
  if (a && !a.paused && a.readyState >= 3 && !a.seeking)
    return;
  if (!el.classList.contains('hidden')) return;
  if (musicLoadingTimer) return;
  const gen = ++musicLoadingGen;
  musicLoadingTimer = setTimeout(() => {
    musicLoadingTimer = 0;
    if (gen !== musicLoadingGen || !musicWantPlay) return;
    const cur = audio();
    if (cur && !cur.paused && cur.readyState >= 3
        && !cur.seeking) return;
    el.classList.remove('hidden');
  }, 450);
}
function bindAudioHandlers(el) {
  el.ontimeupdate = onAudioTick;
  el.onplay = () => {
    if (el === audio()) updateMusicUi();
  };
  el.onplaying = () => {
    if (el === audio()) musicLoadingWant(false);
  };
  el.oncanplay = () => {
    if (el === audio() && !el.seeking)
      musicLoadingWant(false);
  };
  el.onwaiting = () => {
    if (el === audio() && musicWantPlay)
      musicLoadingWant(true);
  };
  el.onstalled = el.onwaiting;
  el.onseeking = () => {
    if (el === audio() && musicWantPlay)
      musicLoadingWant(true);
  };
  el.onseeked = () => {
    if (el === audio() && !el.paused)
      musicLoadingWant(false);
  };
  el.onpause = () => {
    if (el === audio()) {
      if (!musicWantPlay) musicLoadingWant(false);
      updateMusicUi();
    }
  };
  el.onended = () => {
    if (el !== audio() || crossfading) return;
    if (typeof cnFollowerPlaying === 'function'
        && cnFollowerPlaying()) return;
    const token = Number(el.dataset.playSeq || 0);
    if (!playback.tryAdvance('ended', token, Date.now())) return;
    nextSong(true);
  };
}
function clipEnded(clip) {
  if (typeof cnFollowerPlaying === 'function'
      && cnFollowerPlaying()) return;
  const token = Number(clip.dataset.playSeq || 0);
  if (!playback.tryAdvance('clip', token, Date.now())) return;
  nextSong(true);
}
const currentSong = () => queue[queueAt] || null;
/* Capa por superficie (paridade celular): lista/fila 226,
   card/biblioteca 544, painel 816, player 1200/maxres.
   A URL guardada nao muda (sync/Connect intactos); so a
   exibicao sobe. Fallback em cadeia via data-cover-*
   (maxres inexistente cai pra sd/hq sem quebrar) e cache
   do resolvido com teto, pra hover/troca nao redecodificar
   nem repetir tentativa que ja falhou. */
const coverResolved = new Map();
const COVER_RESOLVED_MAX = 300;
const coverBaseOf = s => (s && (s.image || s.cover))
  || ('https://i.ytimg.com/vi/' + (s && s.id)
    + '/hqdefault.jpg');
function coverCands(raw, target) {
  const key = String(raw || '') + '|' + (target || 544);
  const hit = coverResolved.get(key);
  if (hit) return [hit];
  return F.coverCandidates(raw, target || 544);
}
const songImage = (s, target) =>
  coverCands(coverBaseOf(s), target)[0] || '';
function coverAttr(raw, target) {
  const cands = coverCands(raw, target);
  if (cands.length < 2) return '';
  return ' data-cover-key="'
    + esc(encodeURIComponent(String(raw || '')
      + '|' + (target || 544)))
    + '" data-cover-fallbacks="'
    + esc(cands.slice(1).map(encodeURIComponent).join('|'))
    + '"';
}
const songCoverAttr = (s, target) =>
  coverAttr(coverBaseOf(s), target);
function coverRemember(key, url) {
  if (!key || !url) return;
  if (coverResolved.size >= COVER_RESOLVED_MAX)
    coverResolved.delete(coverResolved.keys().next().value);
  coverResolved.set(key, url);
}
document.addEventListener('error', e => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG'
      || !img.dataset.coverFallbacks) return;
  const rest = img.dataset.coverFallbacks.split('|')
    .map(x => { try { return decodeURIComponent(x); }
      catch (err) { return ''; } }).filter(Boolean);
  const key = (() => { try {
    return decodeURIComponent(img.dataset.coverKey || '');
  } catch (err) { return ''; } })();
  if (!rest.length) {
    delete img.dataset.coverFallbacks;
    /* Cadeia esgotada: tinta da paleta da casa por baixo,
       nunca icone quebrado nem buraco preto. */
    if (CA.coverDecision(true, true) === 'tint-fallback')
      img.classList.add('cover-fallback');
    return;
  }
  const next = rest.shift();
  if (rest.length)
    img.dataset.coverFallbacks =
      rest.map(encodeURIComponent).join('|');
  else {
    delete img.dataset.coverFallbacks;
    coverRemember(key, next);
  }
  img.src = next;
}, true);
document.addEventListener('load', e => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG'
      || !img.dataset.coverKey) return;
  try {
    coverRemember(
      decodeURIComponent(img.dataset.coverKey), img.src);
  } catch (err) {}
  delete img.dataset.coverFallbacks;
  img.classList.remove('cover-fallback');
}, true);
function setCoverEl(el, song, target) {
  if (!el) return;
  const raw = coverBaseOf(song);
  const cands = coverCands(raw, target);
  if (cands.length > 1) {
    el.dataset.coverKey = encodeURIComponent(
      String(raw) + '|' + (target || 544));
    el.dataset.coverFallbacks =
      cands.slice(1).map(encodeURIComponent).join('|');
  } else {
    delete el.dataset.coverKey;
    delete el.dataset.coverFallbacks;
  }
  if (cands[0] && el.src !== cands[0]) el.src = cands[0];
}
function songRow(s, i) {
  const playing = currentSong() && currentSong().id === s.id;
  return '<div class="song' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '"><img loading="lazy" decoding="async" src="'
    + esc(songImage(s, 226)) + '"' + songCoverAttr(s, 226)
    + ' alt=""><div><div class="st">'
    + esc(s.title) + '</div><div class="sa">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div></div>'
    + '<div class="acts">'
    + '<button data-act="like" class="' + (isLiked(s) ? 'on' : '')
    + '" title="Curtir">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '</button>'
    + '<button data-act="menu" title="Mais opções">'
    + icon('queue') + '</button></div>'
    + '<div class="dur">' + fmtT(s.duration || s.dur) + '</div></div>';
}
function bindSongs(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.song:not([data-bound])').forEach(row => {
    row.dataset.bound = '1';
    const s = songs[Number(row.dataset.i)];
    if (!s) return;
    row.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'like') {
        toggleLike(s);
        act.classList.toggle('on', isLiked(s));
        act.innerHTML = icon(isLiked(s) ? 'heartFill' : 'heart');
        return;
      }
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      playQueue(songs, Number(row.dataset.i), 'radio');
    };
  });
  musicUiRowSig = '';
  updateMusicUi();
}
const musicSearchCache = new Map();
const musicSearchInflight = new Map();
async function musicSearch(q) {
  const key = norm(q);
  if (musicSearchCache.has(key)) return musicSearchCache.get(key);
  if (musicSearchInflight.has(key))
    return musicSearchInflight.get(key);
  const run = (async () => {
    let songs = [];
    try { songs = await window.lilhub.ytmSearch(q, 30); }
    catch (e) {}
    if (!songs || !songs.length) {
      const arr = await getJson(INV + '/api/v1/search?q='
        + encodeURIComponent(q) + '&type=video&region=BR'
        + '&sort_by=relevance', 6000);
      songs = (Array.isArray(arr) ? arr : [])
        .filter(v => v.videoId && v.lengthSeconds > 30
          && v.lengthSeconds < 900)
        .map(v => ({ id: v.videoId, title: v.title || '',
          artist: (v.author || '').replace(/ - Topic$/, ''),
          album: '', albumId: '', artistId: v.authorId || '',
          image: 'https://i.ytimg.com/vi/' + v.videoId
            + '/hqdefault.jpg', enc: '',
          duration: v.lengthSeconds || 0, source: 'yt' }));
    }
    if (songs.length) {
      if (musicSearchCache.size > 120) musicSearchCache.clear();
      musicSearchCache.set(key, songs);
    }
    return songs;
  })().finally(() => musicSearchInflight.delete(key));
  musicSearchInflight.set(key, run);
  return run;
}
let musicFeedSongs = [], musicFeedSeen = new Set(),
  musicFeedLoading = false, musicSeedAt = 0;
function musicSeeds() {
  const taste = activeTaste();
  const topArtists = R.topKeys(taste.artists, 5).map(norm);
  const skippedArtists = Object.entries(taste.artists || {})
    .filter(([, v]) => Number(v) < -0.5).map(([k]) => norm(k));
  const pool = likedSongs().concat(historySongs(),
    Object.values(playlists()).flat());
  const seen = new Set(), seeds = [];
  pool.forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    seeds.push(s);
  });
  const seedScore = x => {
    const a = norm(R.cleanArtist(x.artist));
    return (topArtists.includes(a) ? 1 : 0)
      - (skippedArtists.includes(a) ? 2 : 0);
  };
  seeds.sort((a, b) => seedScore(b) - seedScore(a));
  return seeds;
}
async function radioOf(seed) {
  try {
    const r = await window.lilhub.ytmRadio(seed.id, seed.artist);
    if (r && r.length) return r;
  } catch (e) {}
  return musicSearch((seed.artist || '') + ' '
    + (seed.title || ''));
}
async function musicForYou(limit, seenExtra) {
  const seeds = musicSeeds();
  const taste = activeTaste();
  const knownIds = new Set(likedSongs().map(s => s.id));
  const recentIds = new Set(historySongs().slice(0, 15)
    .map(s => s.id));
  let pool = [];
  if (seeds.length) {
    // Uma semente ancora (a melhor) e duas giram com o dia:
    // a fileira renova sem perder a cara do gosto.
    const start = daySeed('foryou') % seeds.length;
    const picks = [...new Map([seeds[0],
      seeds[(start + 3) % seeds.length],
      seeds[(start + 7) % seeds.length]]
      .filter(Boolean).map(x => [x.id, x])).values()];
    pool = (await Promise.all(picks.map(radioOf))).flat();
  }
  if (pool.length < 8) {
    const terms = R.topKeys(taste.terms, 2);
    const artists = R.topKeys(taste.artists, 2);
    const q = artists[0] || terms[0] || 'hits brasil';
    pool = pool.concat(await musicSearch(q + ' oficial'));
  }
  const seen = new Set(seenExtra || []);
  recentIds.forEach(id => seen.add(id));
  // Conhecida em minoria: curtida antiga pode voltar, recente nao.
  const ranked = R.rankSongs(pool, taste,
    { seen, limit: limit || 20, knownIds });
  return ranked;
}
/* ---------- musica estilo Spotify (opcao 1) ---------- */
let musicTab = 'tudo', musicData = null, musicViewSeq = 0;
const MUSIC_TABS = [['tudo', 'Tudo'], ['musica', 'Música'],
  ['albuns', 'Álbuns'], ['playlists', 'Playlists'],
  ['artistas', 'Artistas']];
const MUSIC_GENRES = [
  ['Top Songs Brasil', 'O que tá tocando agora', '#14532d'],
  ['Trap brasileiro', 'Só as pesadas', '#1e3a5f'],
  ['Funk', 'Pra agitar', '#7a1f3d'],
  ['Sertanejo', 'Modão e universitário', '#8a5a12'],
  ['Pagode', 'Roda de samba e pagode', '#7c2d12'],
  ['Rock clássico', 'Pra variar', '#4c1d95']];
function greetingAt(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  return h >= 5 && h < 12 ? 'Bom dia'
    : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
}
function greeting() { return greetingAt(new Date().getHours()); }
/* Nome da saudacao = perfil ativo da CONTA atual. Convidado,
   deslogado ou perfil generico ("Perfil 1") nao mostram nome:
   nunca vaza nome de conta/perfil anterior. */
function greetingName() {
  try {
    const id = window.Account.identity();
    if (!id || id.kind !== 'uid') return '';
    const name = String(window.Profiles.active().name || '')
      .trim();
    if (!name || /^perfil \d+$/i.test(name)
        || /^convidado$/i.test(name)) return '';
    return name;
  } catch (e) { return ''; }
}
function homeGreetingHtml(phrase) {
  const name = greetingName();
  return '<div class="home-greet"><h1>' + esc(greeting())
    + (name ? ', ' + esc(name) : '') + '</h1><p>'
    + esc(phrase) + '</p></div>';
}
const GRADS = ['#14532d', '#7a1f3d', '#1e3a5f', '#4c1d95',
  '#8a5a12', '#7c2d12', '#0e5c36', '#123a6d'];
function gradFor(name) {
  let n = 0;
  String(name || '').split('').forEach(c => { n += c.charCodeAt(0); });
  return GRADS[n % GRADS.length];
}
function coverHtml(songs, name, cls) {
  const target = (cls || '').includes('big') ? 816 : 544;
  const imgs = [];
  (songs || []).forEach(s => {
    const u = coverBaseOf(s);
    if (u && !imgs.includes(u)) imgs.push(u);
  });
  if (imgs.length >= 4 && !(cls || '').includes('tile'))
    return '<div class="mcov collage ' + (cls || '') + '">'
      + imgs.slice(0, 4).map(u => '<img loading="lazy" '
        + 'decoding="async" src="'
        + esc(F.coverPick(u, 226)) + '"'
        + coverAttr(u, 226) + ' alt="">').join('')
      + '</div>';
  if (imgs.length)
    return '<div class="mcov ' + (cls || '') + '"><img loading="lazy" '
      + 'decoding="async" src="'
      + esc(F.coverPick(imgs[0], target)) + '"'
      + coverAttr(imgs[0], target) + ' alt=""></div>';
  return '<div class="mcov grad ' + (cls || '')
    + '" style="background:linear-gradient(140deg,'
    + gradFor(name) + ',#0b0b10)"><span class="mcov-ico">'
    + esc(String(name || '?').split(' ').filter(Boolean)
      .slice(0, 2).map(w => w[0]).join('').toUpperCase())
    + '</span></div>';
}
function playBtnHtml() {
  return '<button class="mplay" data-act="play" title="Tocar" '
    + 'aria-label="Tocar">' + icon('play') + '</button>';
}
function songCard(s, i) {
  const cur = currentSong();
  const playing = cur && cur.id === s.id;
  return '<article class="mcard' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '">'
    + '<div class="mcov-wrap">' + coverHtml([s], s.title)
    + '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>'
    + playBtnHtml()
    + '<button class="mmenu" data-act="menu" title="Mais opções" '
    + 'aria-label="Mais opções">' + icon('queue') + '</button></div>'
    + '<div class="mt" title="' + esc(s.title) + '">' + esc(s.title)
    + '</div><div class="ma" title="' + esc(s.artist) + '">'
    + esc(s.artist) + '</div></article>';
}
function bindSongCards(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.mcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const s = songs[Number(card.dataset.i)];
    if (!s) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      const cur = currentSong();
      if (cur && cur.id === s.id) { toggleMusicPlay(); return; }
      playQueue(songs, Number(card.dataset.i), 'radio');
    };
  });
  musicUiRowSig = '';
  updateMusicUi();
}
function collectionCard(c, i) {
  return '<article class="mcard pcard" data-ci="' + i
    + '" data-key="' + esc(c.key || '') + '">'
    + '<div class="mcov-wrap">' + coverHtml(c.songs, c.title)
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(c.title) + '">' + esc(c.title)
    + '</div><div class="ma">' + esc(c.desc || '') + '</div></article>';
}
function artistCard(a, i) {
  return '<article class="mcard acard2" data-ai="' + i + '">'
    + '<div class="mcov-wrap round">'
    + (a.image
      ? '<div class="mcov round"><img loading="lazy" decoding="async" '
        + 'src="' + esc(F.coverPick(a.image, 544)) + '" alt=""></div>'
      : '<div class="mcov grad round" style="background:'
        + 'linear-gradient(140deg,' + gradFor(a.name)
        + ',#0b0b10)"><span class="mcov-ico">' + icon('mic')
        + '</span></div>')
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(a.name) + '">' + esc(a.name)
    + '</div><div class="ma">Artista</div></article>';
}
function musicSection(title, inner, moreIdx) {
  if (!inner) return '';
  return '<section class="msec"><div class="msec-head"><h2 class="sec">'
    + esc(title) + '</h2>'
    + (moreIdx != null
      ? '<button class="mmore" data-more="' + moreIdx
        + '">Mostrar tudo</button>' : '')
    + '</div>' + inner + '</section>';
}
const songRowCards = (songs, id) =>
  '<div class="mrow" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';
const songGridCards = (songs, id) =>
  '<div class="mgrid" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';

function musicArtists(data) {
  const map = new Map();
  const add = (s, w) => {
    if (!s || !s.artist) return;
    const name = R.cleanArtist(s.artist);
    const k = norm(name);
    if (!k || k.length < 2) return;
    const cur = map.get(k) || { name, image: songImage(s), n: 0,
      artistId: '' };
    cur.n += w;
    if (!cur.image) cur.image = songImage(s);
    if (!cur.artistId && s.artistId) cur.artistId = s.artistId;
    map.set(k, cur);
  };
  data.liked.forEach(s => add(s, 3));
  data.recent.forEach(s => add(s, 2));
  Object.values(data.pls).flat().forEach(s => add(s, 2));
  data.forYou.forEach(s => add(s, 1));
  data.because.forEach(s => add(s, 1));
  R.topKeys(activeTaste().artists, 8).forEach(name => {
    const k = norm(name);
    if (!map.has(k)) map.set(k, { name, image: '', n: 2 });
  });
  return [...map.values()].sort((a, b) => b.n - a.n).slice(0, 24);
}
const GENRE_TERM = { 'Trap brasileiro': 'trap', 'Funk': 'funk',
  'Sertanejo': 'sertanejo', 'Pagode': 'pagode',
  'Rock clássico': 'rock' };
function musicCollections(data) {
  const cols = [];
  if (data.forYou.length) cols.push({ key: 'foryou',
    title: 'Feito pra você', songs: data.forYou,
    desc: 'Do seu gosto, pra agora' });
  if (data.because.length) cols.push({ key: 'because',
    title: 'Porque você ouve ' + data.topArtist,
    songs: data.because, desc: 'Na mesma vibe' });
  cols.push({ key: 'discover', title: 'Descobertas',
    songs: musicFeedSongs.slice(),
    desc: 'Rádio do seu gosto', fetch: 'discover' });
  if (data.liked.length) cols.push({ key: 'liked', title: 'Curtidas',
    songs: data.liked, desc: data.liked.length + ' músicas · Suas favoritas' });
  if (data.recent.length) cols.push({ key: 'recent',
    title: 'Tocadas recentemente', songs: data.recent,
    desc: data.recent.length + ' músicas' });
  Object.keys(data.pls).forEach(name => cols.push({
    key: 'pl:' + name, title: name, songs: data.pls[name] || [],
    desc: (data.pls[name] || []).length + ' músicas · Sua playlist',
    mine: true }));
  /* Genero ouvido fica perto do topo; Top Songs Brasil e genero
     nao ouvido descem pra exploracao (nao somem) e giram de
     ordem todo dia. Comeco frio (sem gosto): Brasil em alta
     continua em cima, como sempre foi. */
  const taste = activeTaste();
  const cold = !data.liked.length && !data.recent.length
    && !R.topKeys(taste.artists, 1).length
    && !R.topKeys(taste.terms, 1).length;
  const genreCols = MUSIC_GENRES.map(g => {
    const term = GENRE_TERM[g[0]];
    const w = term ? tasteWeight(taste.terms, term) : 0;
    return { key: 'genre:' + g[0], title: g[0], songs: [],
      desc: g[1] + ' · Coleção', fetch: g[0], genre: true,
      heard: w > 0, weight: w,
      explore: !cold && !(w > 0) };
  });
  const heardCols = genreCols.filter(c => c.heard)
    .sort((a, b) => b.weight - a.weight);
  let exploreCols = dailyRotate(
    genreCols.filter(c => !c.heard), 'explore-genres');
  if (cold) {
    const brasil = exploreCols
      .find(c => c.title === 'Top Songs Brasil');
    exploreCols = (brasil ? [brasil] : []).concat(
      exploreCols.filter(c => c !== brasil));
  }
  return cols.concat(heardCols, exploreCols);
}
async function collectionSongs(c) {
  if (c.songs && c.songs.length) return c.songs;
  if (c.fetch === 'discover') {
    const songs = await musicForYou(24, new Set());
    c.songs = songs;
    return songs;
  }
  if (c.fetch) {
    const songs = R.rankSongs(await musicSearch(c.fetch),
      activeTaste(), { limit: 30 });
    c.songs = songs;
    return songs;
  }
  return [];
}
async function openCollection(c, play) {
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando “'
    + esc(c.title) + '”…</div>';
  let songs = [];
  try { songs = await collectionSongs(c); } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (play && songs.length) playQueue(songs, 0, 'context');
  const out2 = $('#music-out');
  out2.innerHTML = '<button class="mback" id="m-back">'
    + icon('back') + ' Voltar</button>'
    + '<div class="mcoll-head">' + coverHtml(songs, c.title, 'big')
    + '<div class="mcoll-info"><div class="mcoll-kind">'
    + (c.mine ? 'Sua playlist' : 'Playlist') + '</div>'
    + '<h1>' + esc(c.title) + '</h1><p class="muted">'
    + esc(c.desc || '') + (songs.length
      ? ' · ' + songs.length + ' músicas' : '') + '</p>'
    + (songs.length
      ? '<button class="btn green mcoll-play" id="m-coll-play">'
        + icon('play') + ' Tocar</button>' : '')
    + '</div></div>'
    + (songs.length ? songGridCards(songs, 'm-coll-grid')
      : '<div class="mempty"><b>Nada por aqui ainda</b>'
        + '<p>Adicione músicas pelo menu de cada música e elas '
        + 'aparecem nesta playlist.</p></div>');
  $('#m-back').onclick = () => drawMusicTab();
  const pb = $('#m-coll-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
  bindSongCards($('#m-coll-grid'), songs);
  $('#view').scrollTop = 0;
}
function bindCollectionCards(root, cols) {
  if (!root) return;
  root.querySelectorAll('.pcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const c = cols[Number(card.dataset.ci)];
    if (!c) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      openCollection(c, !!(act && act.dataset.act === 'play')
        || !!(c.songs && c.songs.length) || !!c.fetch);
    };
  });
}
function bindArtistCards(root, artists) {
  if (!root) return;
  root.querySelectorAll('.acard2:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const a = artists[Number(card.dataset.ai)];
    if (!a) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      openArtist({ name: a.name, id: a.artistId || '',
        image: a.image },
        { autoplay: !!(act && act.dataset.act === 'play') });
    };
  });
}
function dedupeSongs(songs, seen) {
  const out = [];
  (songs || []).forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(s);
  });
  return out;
}
/* Albuns salvos: mesma pref generica que sincroniza entre
   aparelhos (key_at), igual followed_artists. */
const savedAlbums = () => {
  const list = P.getJson('saved_albums', []);
  return Array.isArray(list) ? list : [];
};
const isSavedAlbum = id => !!id
  && savedAlbums().some(a => a.browseId === id
    && a.kind !== 'playlist');
const savedPlaylists = () => savedAlbums()
  .filter(a => a && a.kind === 'playlist'
    && F.cleanYtmPlaylist(a));
const isSavedPlaylist = id => !!id
  && savedPlaylists().some(a => a.browseId === id);
/* Salvar reaproveita a pref existente saved_albums (sincroniza
   igual album, sem schema novo): playlist entra com
   kind:'playlist' e imagem castSafe (assinada/local nao
   atravessa pra conta nem pro Connect). */
function toggleSaveCollection(item) {
  const list = savedAlbums();
  const at = list.findIndex(a => a.browseId === item.browseId);
  if (at >= 0) list.splice(at, 1);
  else if (item.kind === 'playlist') {
    const clean = F.cleanYtmPlaylist(item);
    if (!clean) return false;
    list.unshift(clean);
  } else list.unshift({ browseId: item.browseId,
    title: item.title || '', subtitle: item.subtitle || '',
    image: F.castSafeImage(item.image || ''), kind: 'album',
    artist: item.artist || '', artistId: item.artistId || '',
    year: item.year || '', type: item.type || 'Álbum' });
  P.set('saved_albums', list.slice(0, 200));
  return at < 0;
}
function toggleSaveAlbum(item) {
  return toggleSaveCollection(item);
}
function savedAlbumsSection(id, grid, limit) {
  const all = savedAlbums()
    .filter(a => a && a.kind !== 'playlist');
  const items = limit ? all.slice(0, limit) : all;
  if (!items.length) return null;
  return { html: musicSection('Álbuns salvos',
      '<div class="' + (grid ? 'mgrid' : 'mrow') + '" id="' + id
      + '">' + items.map((it, i) => browseCard(it, i)).join('')
      + '</div>'),
    bind: () => bindBrowseCards($('#' + id), items, musicHome) };
}
function savedPlaylistsSection(id, grid, limit) {
  if (kidsActive()) return null;
  const all = savedPlaylists();
  const items = limit ? all.slice(0, limit) : all;
  if (!items.length) return null;
  return { html: musicSection('Playlists salvas',
      '<div class="' + (grid ? 'mgrid' : 'mrow') + '" id="' + id
      + '">' + items.map((it, i) => browseCard(it, i)).join('')
      + '</div>'),
    bind: () => bindBrowseCards($('#' + id), items, musicHome) };
}
/* Playlists para voce: sementes do gosto do perfil (artistas/
   termos), cache neste PC por (conta, perfil) com TTL de 6h e
   reserva do cache vencido se a rede falhar. Comeco frio cai
   no Brasil em alta; infantil so busca/filtra infantil. */
const playlistForYouKey = () =>
  'pc_playlists_for_you_' + activeProfileId();
async function loadPlaylistsForYou(info) {
  const gen = window.Account.generation();
  const profileId = activeProfileId();
  const profile = activeProfileSafe();
  const kids = !!(profile && profile.kids);
  const queries = F.playlistForYouQueries({
    artists: (info && info.topArtists) || [],
    terms: (info && info.topTerms) || [], kids,
    seed: daySeed('playlists-for-you') });
  const queriesKey = queries.join('|');
  const cached = P.getJson(playlistForYouKey(), null);
  const cachedItems = cached
    && cached.queriesKey === queriesKey
    ? F.dedupeYtmPlaylists(cached.items,
        savedPlaylists().map(x => x.browseId), 18)
        .filter(it => F.kidsPlaylistAllowed(it, profile))
    : [];
  if (cachedItems.length
      && F.playlistCacheFresh(cached, Date.now()))
    return cachedItems;
  let found = [];
  try {
    const parts = await runLimited(queries.map(q =>
      () => window.lilhub.ytmPlaylists(q, 12)
        .catch(() => [])),
      weakNet().searchConcurrency);
    found = (parts || []).flatMap(x => x || []);
  } catch (e) {}
  if (gen !== window.Account.generation()
      || profileId !== activeProfileId())
    return [];
  const items = F.dedupeYtmPlaylists(found,
    savedPlaylists().map(x => x.browseId), 18)
    .filter(it => F.kidsPlaylistAllowed(it, profile));
  if (items.length) {
    P.set(playlistForYouKey(), { at: Date.now(),
      queriesKey, items });
    return items;
  }
  return cachedItems;
}
function drawMusicTab() {
  const out = $('#music-out');
  if (!out || !musicData) return;
  const sug = $('#music-suggest');
  if (sug) { sug.classList.add('hidden'); sug.innerHTML = ''; }
  musicViewSeq++;
  document.querySelectorAll('.mtab').forEach(b =>
    b.classList.toggle('on', b.dataset.tab === musicTab));
  const d = musicData;
  const cols = musicCollections(d);
  const artists = musicArtists(d);
  const seen = new Set();
  const recent = dedupeSongs(
    d.recent.slice(0, F.HOME_SONG_ROW_MAX), seen);
  const forYou = dedupeSongs(d.forYou, seen)
    .slice(0, F.HOME_SONG_ROW_MAX);
  const because = dedupeSongs(d.because, seen)
    .slice(0, F.HOME_SONG_ROW_MAX);
  const liked = dedupeSongs(
    d.liked.slice(0, F.HOME_SONG_ROW_MAX), seen);
  const playlistsForYou = F.dedupeYtmPlaylists(
    d.playlistsForYou || [],
    savedPlaylists().map(x => x.browseId), 18)
    .filter(it => F.kidsPlaylistAllowed(
      it, activeProfileSafe()));
  const playlistsHome = playlistsForYou
    .slice(0, F.HOME_PLAYLIST_MAX);
  let html = '';
  const binds = [];
  const feedHtml = musicSection('Descobertas pra você',
    '<div class="mgrid" id="music-feed">'
    + musicFeedSongs.map((s, i) => songCard(s, i)).join('')
    + '</div><div id="music-more" class="loading">Continue rolando '
    + 'pra descobrir mais</div>');
  const quick = cols.filter(c => c.songs && c.songs.length
    && !c.explore).slice(0, 6);
  if (musicTab === 'tudo' || musicTab === 'musica') {
    if (musicTab === 'tudo' && quick.length) {
      html += '<div class="mquick">' + quick.map((c, i) =>
        '<button class="mquick-tile" data-qi="' + i + '">'
        + coverHtml(c.songs, c.title, 'tile')
        + '<span>' + esc(c.title) + '</span>'
        + '<span class="mquick-play">' + icon('play')
        + '</span></button>').join('') + '</div>';
      binds.push(() => {
        out.querySelectorAll('.mquick-tile').forEach(t => {
          t.onclick = () => {
            const c = quick[Number(t.dataset.qi)];
            if (c && c.songs.length) playQueue(c.songs, 0, 'context');
          };
        });
      });
    }
    if (musicTab === 'tudo') {
      const feat = cols.filter(c => !c.explore)
        .slice(0, F.HOME_COLLECTION_MAX);
      html += musicSection('Feito pra você',
        '<div class="mrow" id="m-feat">'
        + feat.map((c, i) => collectionCard(c, i)).join('') + '</div>');
      binds.push(() => bindCollectionCards($('#m-feat'), feat));
    }
    if (recent.length) {
      html += musicSection('Tocadas recentemente',
        songRowCards(recent, 'm-recent'));
      binds.push(() => bindSongCards($('#m-recent'), recent));
    }
    if (forYou.length) {
      html += musicSection('Pra você agora',
        songRowCards(forYou, 'm-foryou'));
      binds.push(() => bindSongCards($('#m-foryou'), forYou));
    }
    let playlistsHomeShown = false;
    const addPlaylistsHome = () => {
      if (musicTab !== 'tudo' || !playlistsHome.length
          || playlistsHomeShown) return;
      playlistsHomeShown = true;
      html += musicSection('Playlists para você',
        '<div class="mrow" id="m-playlists-foryou">'
        + playlistsHome.map((it, i) =>
            browseCard(it, i)).join('') + '</div>');
      binds.push(() => bindBrowseCards(
        $('#m-playlists-foryou'), playlistsHome,
        musicHome));
    };
    // Com faixas no topo, playlists entram entre elas;
    // comeco frio espera porque/fileiras do dia.
    if (recent.length || forYou.length) addPlaylistsHome();
    if (because.length) {
      html += musicSection('Porque você ouve ' + d.topArtist,
        songRowCards(because, 'm-because'));
      binds.push(() => bindSongCards($('#m-because'), because));
    }
    if (musicTab === 'tudo') {
      // Fileiras geradas do gosto, renovando com a semente do dia.
      (d.dailyRows || []).forEach((r, i) => {
        if (r.albums && r.albums.length) {
          const items = r.albums.slice(0, F.HOME_COLLECTION_MAX);
          html += musicSection(r.title,
            '<div class="mrow" id="m-daily-' + i + '">'
            + items.map((it, j) => browseCard(it, j)).join('')
            + '</div>');
          binds.push(() => bindBrowseCards(
            $('#m-daily-' + i), items, musicHome));
        } else if (r.songs && r.songs.length) {
          const songs = dedupeSongs(r.songs, seen)
            .slice(0, F.HOME_SONG_ROW_MAX);
          if (!songs.length) return;
          html += musicSection(r.title,
            songRowCards(songs, 'm-daily-' + i));
          binds.push(() => bindSongCards(
            $('#m-daily-' + i), songs));
        }
      });
    }
    addPlaylistsHome();
    if (musicTab === 'tudo' && artists.length) {
      const top = artists.slice(0, F.HOME_COLLECTION_MAX);
      html += musicSection('Artistas que você ouve',
        '<div class="mrow" id="m-artists">'
        + top.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), top));
    }
    if (musicTab === 'tudo') {
      const saved = savedAlbumsSection('m-saved-albums', false,
        F.HOME_COLLECTION_MAX);
      if (saved) { html += saved.html; binds.push(saved.bind); }
      const explore = cols.filter(c => c.explore)
        .slice(0, F.HOME_COLLECTION_MAX);
      if (explore.length) {
        html += musicSection('Pra explorar',
          '<div class="mrow" id="m-explore">'
          + explore.map((c, i) => collectionCard(c, i)).join('')
          + '</div>');
        binds.push(() => bindCollectionCards(
          $('#m-explore'), explore));
      }
    }
    if (liked.length && musicTab === 'musica') {
      html += musicSection('Curtidas',
        songRowCards(liked, 'm-liked'));
      binds.push(() => bindSongCards($('#m-liked'), liked));
    }
    if (!recent.length && !forYou.length && !because.length
        && !liked.length && musicTab === 'musica')
      html += '<div class="mempty"><b>Nenhuma música ainda</b>'
        + '<p>Busque uma música ou artista no topo, ou explore '
        + 'as descobertas aqui embaixo.</p></div>';
    html += feedHtml;
  } else if (musicTab === 'playlists') {
    const mine = cols.filter(c => c.mine);
    html += '<div class="msec-head"><h2 class="sec">Suas playlists</h2>'
      + '<button class="btn green" id="m-import-yt">'
      + 'Importar do YouTube</button>'
      + '<button class="btn" id="m-import-pl">'
      + 'Importar playlist</button>'
      + '<button class="btn green" id="m-new-pl">+ Nova playlist</button>'
      + '</div>';
    html += importedPlaylistsHtml();
    if (!mine.length)
      html += '<div class="mempty"><b>Você ainda não criou playlists</b>'
        + '<p>Crie uma e adicione músicas pelo menu de cada música. '
        + 'Enquanto isso, as coleções abaixo já estão prontas.</p></div>';
    const savedPl = savedPlaylistsSection(
      'm-saved-playlists', true);
    if (savedPl) { html += savedPl.html; binds.push(savedPl.bind); }
    if (playlistsForYou.length) {
      html += musicSection('Playlists para você',
        '<div class="mgrid" id="m-playlists-foryou">'
        + playlistsForYou.map((it, i) =>
            browseCard(it, i)).join('') + '</div>');
      binds.push(() => bindBrowseCards(
        $('#m-playlists-foryou'), playlistsForYou,
        musicHome));
    }
    html += musicSection('Playlists e coleções',
      '<div class="mgrid" id="m-cols">'
      + cols.map((c, i) => collectionCard(c, i)).join('') + '</div>');
    binds.push(() => {
      bindCollectionCards($('#m-cols'), cols);
      bindImportedPlaylists($('#m-imported'));
      const yb = $('#m-import-yt');
      if (yb) yb.onclick = () => importYoutubeModal();
      const ib = $('#m-import-pl');
      if (ib) ib.onclick = () => importPlaylistModal();
      const nb = $('#m-new-pl');
      if (nb) nb.onclick = () => promptModal('Nova playlist',
        'Nome da playlist', name => {
          const all = playlists();
          if (all[name]) {
            toast('Já existe uma playlist com esse nome.');
            return;
          }
          all[name] = [];
          P.set('playlists', all);
          renderMusic($('#view'));
        });
    });
  } else if (musicTab === 'albuns') {
    const saved = savedAlbumsSection('m-saved-albums', true);
    if (saved) { html += saved.html; binds.push(saved.bind); }
    else html += '<div class="mempty"><b>Nenhum álbum salvo ainda</b>'
      + '<p>Busque pelo nome do álbum no topo (ex.: o nome do '
      + 'disco), abra a página dele e toque em Salvar álbum. '
      + 'Ele fica aqui pra ouvir quando quiser.</p></div>';
  } else if (musicTab === 'artistas') {
    if (!artists.length) {
      html += '<div class="mempty"><b>Nenhum artista ainda</b>'
        + '<p>Ouça e curta algumas músicas que os artistas que '
        + 'você ouve aparecem aqui.</p></div>';
    } else {
      html += musicSection('Artistas que você ouve',
        '<div class="mgrid" id="m-artists">'
        + artists.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), artists));
    }
  }
  out.innerHTML = html;
  binds.forEach(f => f());
  bindSongCards($('#music-feed'), musicFeedSongs);
  hydrateGenreCovers(cols);
  armMusicFeed();
}
const musicGenreCache = {};
async function hydrateGenreCovers(cols) {
  const targets = (cols || []).filter(c =>
    c.fetch && c.fetch !== 'discover'
    && !(c.songs && c.songs.length));
  await Promise.all(targets.map(async c => {
    try {
      if (!musicGenreCache[c.fetch])
        musicGenreCache[c.fetch] = R.rankSongs(
          await musicSearch(c.fetch), activeTaste(), { limit: 12 });
      c.songs = musicGenreCache[c.fetch];
    } catch (e) { return; }
    if (view !== 'music' || !c.songs.length) return;
    document.querySelectorAll(
      '.pcard[data-key="' + CSS.escape(c.key) + '"] .mcov-wrap')
      .forEach(wrap => {
        const play = wrap.querySelector('.mplay');
        wrap.innerHTML = coverHtml(c.songs, c.title)
          + (play ? playBtnHtml() : '');
      });
  }));
}
let musicFeedCheck = null;
function armMusicFeed() {
  const el = $('#view');
  if (!el) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (view !== 'music' || musicFeedLoading) return;
    const sentinel = $('#music-more');
    if (!sentinel) return;
    const wait = 700 - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 700) {
      lastLoad = Date.now();
      loadMoreMusic(feedToken);
    }
  };
  musicFeedCheck = check;
  el.onscroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  check();
}
/* Fileiras do dia da home de Musica, geradas do Taste
   sincronizado: outro artista favorito, estilo mais ouvido e
   albuns do artista numero 1, em ordem que gira por dia.
   Comeco frio: Top Songs Brasil (Brasil em alta manda). */
async function loadDailyMusicRows(info) {
  const taste = activeTaste();
  if (info.cold) {
    const songs = R.rankSongs(
      await musicSearch('top songs brasil oficial').catch(() => []),
      taste, { limit: 16 });
    return songs.length
      ? [{ title: 'Top Songs Brasil', songs }] : [];
  }
  const jobs = [];
  const other = dailyRotate(info.topArtists
    .filter(a => norm(a) !== norm(info.becauseArtist)),
    'daily-artist')[0];
  if (other) jobs.push((async () => {
    const found = await musicSearch(other + ' oficial')
      .catch(() => []);
    const mine = found.filter(x => artistMatch(x, other, ''));
    const songs = R.rankSongs(mine.length >= 4 ? mine : found,
      taste, { limit: 16 });
    return songs.length
      ? { title: 'Mais de ' + other, songs } : null;
  })());
  const term = dailyRotate(info.topTerms, 'daily-term')[0];
  if (term) jobs.push((async () => {
    const q = term === 'trap' ? 'trap brasileiro oficial'
      : term + ' oficial';
    const songs = R.rankSongs(
      await musicSearch(q).catch(() => []), taste, { limit: 16 });
    return songs.length
      ? { title: 'Do seu estilo: ' + term, songs } : null;
  })());
  const fav = info.topArtists[0];
  if (fav) jobs.push((async () => {
    let albums = [];
    try { albums = await window.lilhub.ytmAlbums(fav, 16); }
    catch (e) {}
    albums = (albums || []).filter(a => a && a.browseId
      && (!a.artist || norm(a.artist) === norm(fav)
        || norm(a.subtitle).includes(norm(fav))));
    return albums.length
      ? { title: 'Álbuns de ' + fav, albums } : null;
  })());
  const rows = (await Promise.all(jobs)).filter(Boolean);
  return seededShuffle(rows, 'daily-rows-order');
}

/* ---------- Bloco 4: importar playlist (Musica) --------
   Link publico do Spotify/YouTube ou texto colado
   (CSV/JSON/M3U). Sem token de terceiro e sem login: o
   link e validado em features.js e o main busca so o
   endereco publico fixo. A playlist importada fica neste
   PC, isolada por (conta, perfil) em pc_imported_* --
   nunca na playlist sincronizada global. Infantil filtra
   antes de exibir/tocar e faixa bloqueada nem guarda o
   titulo. */
const importedKey = () =>
  'pc_imported_playlists_' + activeProfileId();
function importedPlaylists() {
  const raw = P.getJson(importedKey(), []);
  return F.cleanImportedPlaylists(
    Array.isArray(raw) ? raw : [], activeProfileSafe());
}
function saveImportedPlaylists(list) {
  P.set(importedKey(), list);
}
const IMPORT_LINK_ERRORS = {
  empty: 'Cole o link da playlist ou do álbum.',
  malformed: 'Esse link não parece válido.',
  'not-https': 'Só link https público entra.',
  credentials: 'Link com usuário/senha embutido não entra.',
  port: 'Link com porta estranha não entra.',
  private: 'Link local ou de rede privada não entra.',
  'spotify-kind': 'No Spotify, cole link de playlist ou álbum.',
  'spotify-id': 'Esse link do Spotify não parece completo.',
  'youtube-kind': 'No YouTube, cole link de playlist (com list=).',
  'youtube-private': 'Essa é uma lista privada da conta. '
    + 'Use uma playlist pública ou cole a lista em texto.',
  'youtube-id': 'Esse link do YouTube não parece completo.',
  host: 'Só Spotify e YouTube/YouTube Music por link. '
    + 'Outra origem: cole a lista em texto.',
};
async function fetchImportLink(parsed, onStage) {
  const stage = pct => {
    if (onStage) onStage(pct);
  };
  if (parsed.provider === 'youtube') {
    /* Colecao publica do YouTube Music primeiro (faixas ja
       casadas); feed publico como reserva. So campos da
       faixa atravessam: nada de stream/cookie/token. */
    stage(25);
    try {
      const page = await window.lilhub.ytmCollection(
        'VL' + parsed.id);
      const songs = (page && page.songs) || [];
      if (songs.length) {
        stage(60);
        return { name: page.title || '', reason: '',
          entries: songs.map(song => ({
            track: { title: song.title,
              artist: song.artist, album: song.album,
              durationSec: song.duration || 0,
              videoId: /^[A-Za-z0-9_-]{11}$/
                .test(String(song.id || ''))
                ? String(song.id) : '',
              explicit: song.explicit, genres: song.genres,
              kidsSafe: song.kidsSafe,
              ageRating: song.ageRating },
            song: { id: song.id, title: song.title,
              artist: song.artist, album: song.album,
              albumId: song.albumId, artistId: song.artistId,
              image: song.image,
              duration: song.duration || 0,
              explicit: song.explicit, genres: song.genres,
              kidsSafe: song.kidsSafe,
              ageRating: song.ageRating } })) };
      }
    } catch (e) {}
  }
  stage(45);
  let text = '', reason = '';
  try {
    const r = window.lilhub.playlistImportFetch
      ? await window.lilhub.playlistImportFetch(
          parsed.provider, parsed.kind, parsed.id) : null;
    text = r && r.ok ? r.text : '';
    if (!text && r && r.reason) reason = r.reason;
  } catch (e) { reason = 'network'; }
  if (!text && reason !== 'youtube-private') {
    const plan = F.playlistFetchPlan(parsed);
    if (plan) text = await getText(plan.url, 20000);
  }
  stage(70);
  if (!text)
    return { name: '', entries: [],
      reason: reason || 'network' };
  const parsedPage = parsed.provider === 'spotify'
    ? F.parseSpotifyEmbed(text) : F.parseYoutubeFeed(text);
  const entries = parsedPage.tracks.map(track => ({ track }));
  return { name: parsedPage.name, entries,
    reason: entries.length ? ''
      : parsedPage.name ? 'empty-playlist'
      : reason || 'not-found' };
}
async function runPlaylistImport(opts) {
  const profile = activeProfileSafe();
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const status = opts.statusEl;
  const setStatus = msg => {
    if (status && status.isConnected)
      status.textContent = msg;
  };
  const seenKeys = new Set(), entries = [];
  let duplicates = 0;
  opts.entries.forEach(entry => {
    const track = F.cleanImportTrack(entry && entry.track);
    if (!track) return;
    const songId = entry.song && entry.song.id
      ? String(entry.song.id) : '';
    const key = track.videoId ? 'id|' + track.videoId
      : songId ? 'id|' + songId
      : norm(track.artist) + '|' + norm(track.title);
    if (seenKeys.has(key)) { duplicates++; return; }
    seenKeys.add(key);
    if (entries.length < F.IMPORT_MAX_TRACKS)
      entries.push({ track, song: entry.song });
  });
  let done = 0;
  const progress = () => {
    done++;
    setStatus('Casando faixas… ' + done + ' de '
      + entries.length + '.');
    if (opts.onProgress)
      opts.onProgress(entries.length
        ? Math.round(done / entries.length * 100) : 100);
  };
  const tasks = entries.map(entry => async () => {
    if (entry.song !== undefined) { progress(); return; }
    const track = entry.track;
    if (!F.kidsMusicAllowed(track, profile)) {
      entry.song = null; progress(); return;
    }
    if (track.videoId) {
      entry.song = { id: track.videoId, title: track.title,
        artist: track.artist, album: track.album || '',
        image: 'https://i.ytimg.com/vi/' + track.videoId
          + '/hqdefault.jpg',
        duration: track.durationSec || 0, source: 'yt',
        explicit: track.explicit, genres: track.genres,
        kidsSafe: track.kidsSafe,
        ageRating: track.ageRating };
      progress(); return;
    }
    const candidates = await musicSearch(
      (track.artist ? track.artist + ' ' : '')
      + track.title).catch(() => []);
    const match = F.matchImportTrack(track, candidates);
    entry.song = match ? match.song : null;
    progress();
  });
  setStatus('Casando faixas nas fontes do Lil Hub…');
  if (opts.onProgress) opts.onProgress(0);
  await runLimited(tasks, weakNetOn() ? 2 : 4);
  if (opts.onProgress) opts.onProgress(100);
  /* Trocou de conta/perfil no meio: nao salva no lugar
     errado nem mistura com o perfil novo. */
  if (gen !== window.Account.generation()
      || profileId !== activeProfileId()) {
    toast('Importação cancelada: a conta ou o perfil mudou.');
    return null;
  }
  const built = F.buildImportedPlaylist({
    name: opts.name, source: opts.source, entries,
    duplicates: duplicates + (opts.duplicates || 0),
    profile, id: 'imp-' + Date.now(), nowMs: Date.now(),
  });
  /* Nunca cria playlist vazia nem apaga a existente com
     uma reimportacao vazia/bloqueada no infantil. */
  if (!built.playlist.songs.length
      && !built.playlist.pending.length) {
    built.empty = true;
    built.reason = built.summary.blocked > 0
      ? 'kids-blocked' : 'empty-playlist';
    return built;
  }
  const raw = P.getJson(importedKey(), []);
  const before = Array.isArray(raw) ? raw : [];
  built.merged = before.some(p => p && p.source
    && opts.source && opts.source.provider !== 'manual'
    && p.source.provider === opts.source.provider
    && p.source.kind === opts.source.kind
    && p.source.id === opts.source.id);
  saveImportedPlaylists(F.mergeImportedPlaylist(
    before, built.playlist, profile));
  return built;
}
function importSummaryHtml(built) {
  const s = built.summary;
  const pending = built.playlist.pending.slice(0, 20);
  return '<div class="import-summary"><b>'
    + esc(built.playlist.name) + ' importada</b>'
    + '<p>' + s.imported + ' faixa(s) pronta(s) pra tocar'
    + (s.pending ? ', ' + s.pending + ' pendente(s) sem '
        + 'casamento seguro nas fontes' : '')
    + (s.blocked ? ', ' + s.blocked
        + ' bloqueada(s) no perfil infantil' : '')
    + (s.duplicates ? ', ' + s.duplicates
        + ' duplicada(s) ignorada(s)' : '')
    + '.</p>'
    + (pending.length
      ? '<ul class="import-pending">'
        + pending.map(t => '<li>' + esc(t.artist
            ? t.artist + ' - ' + t.title : t.title)
          + '</li>').join('') + '</ul>'
        + '<p>Pendente fica guardada nesta playlist pra '
        + 'tentar de novo depois; nada errado entra calado.</p>'
      : '')
    + '</div>';
}
function importPlaylistModal() {
  /* Mesmo portao do Importar do YouTube: infantil com
     PIN pede o PIN do adulto pra importar neste perfil. */
  const profile = activeProfileSafe();
  if (profile && profile.kids && pinRecord(profile.id)
      && kidsUnlockedFor !== profile.id) {
    askKidsPin(profile, 'Importar playlist', () => {
      kidsUnlockedFor = profile.id;
      importPlaylistModal();
    });
    return;
  }
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Importar playlist</h1>'
    + '<p class="sub" style="text-align:left">Cole um link '
    + 'público do Spotify (playlist ou álbum) ou do '
    + 'YouTube/YouTube Music (playlist). Sem login e sem '
    + 'token: playlist privada não abre por link. Se não '
    + 'abrir, cole a lista em texto (CSV, JSON ou M3U) '
    + 'aqui embaixo.</p>'
    + '<div class="import-box">'
    + '<label>Link público ou ID da playlist do YouTube</label>'
    + '<input type="text" id="imp-link" autocomplete="off" '
    + 'placeholder="https://open.spotify.com/playlist/… ou PL…">'
    + '<label>Nome (opcional)</label>'
    + '<input type="text" id="imp-name" autocomplete="off" '
    + 'placeholder="Nome da playlist importada">'
    + '<button class="btn green" id="imp-by-link">'
    + 'Importar do link</button>'
    + '<label>Ou cole a lista (CSV, JSON ou M3U)</label>'
    + '<textarea id="imp-text" placeholder="Artista - '
    + 'Título, um por linha. Ou CSV com artista;título, '
    + 'JSON de faixas, ou M3U."></textarea>'
    + '<button class="btn" id="imp-by-text">'
    + 'Importar texto colado</button>'
    + '<p class="muted" id="imp-status"></p>'
    + '<div id="imp-result"></div>'
    + '<button class="link" id="imp-close">Fechar</button>'
    + '</div>', true);
  const link = $('#imp-link'), nameInput = $('#imp-name');
  const text = $('#imp-text'), status = $('#imp-status');
  const result = $('#imp-result');
  link.focus();
  $('#imp-close').onclick = closeModal;
  const finish = built => {
    if (!built) return;
    if (built.empty) {
      status.textContent = F.youtubeImportFailure(
        built.reason);
      result.innerHTML = '';
      return;
    }
    status.textContent = built.merged
      ? 'Mesclada com a playlist que já existia neste perfil.'
      : '';
    result.innerHTML = importSummaryHtml(built)
      + '<button class="btn green" id="imp-open">'
      + 'Ver em Playlists</button>';
    const open = $('#imp-open');
    if (open) open.onclick = () => {
      closeModal();
      musicTab = 'playlists';
      if (view !== 'music') setView('music');
      else if (musicData) drawMusicTab();
      else renderMusic($('#view'));
    };
    if (view === 'music' && musicTab === 'playlists'
        && musicData) drawMusicTab();
  };
  $('#imp-by-link').onclick = async () => {
    let parsed = F.parsePlaylistLink(link.value);
    /* ID puro de playlist do YouTube tambem entra aqui. */
    if (!parsed.ok) {
      const yt = F.parseYoutubePlaylistInput(link.value);
      if (yt.ok) parsed = yt;
    }
    if (!parsed.ok) {
      status.textContent = IMPORT_LINK_ERRORS[parsed.reason]
        || F.youtubeImportFailure(parsed.reason);
      link.focus();
      return;
    }
    status.textContent = 'Abrindo o link público…';
    result.innerHTML = '';
    const found = await fetchImportLink(parsed)
      .catch(() => ({ name: '', entries: [],
        reason: 'network' }));
    if (!found.entries.length) {
      status.textContent = (parsed.provider === 'youtube'
        ? F.youtubeImportFailure(found.reason)
        : 'Não consegui ler as faixas desse link (privado, '
          + 'vazio ou fonte fora do ar).')
        + ' Cole a lista em texto aqui embaixo que eu '
        + 'importo do mesmo jeito.';
      text.focus();
      return;
    }
    const built = await runPlaylistImport({
      name: nameInput.value.trim() || found.name,
      source: { provider: parsed.provider,
        kind: parsed.kind, id: parsed.id },
      entries: found.entries, statusEl: status });
    finish(built);
  };
  $('#imp-by-text').onclick = async () => {
    const parsed = F.parseManualTracks(text.value);
    if (!parsed.tracks.length) {
      status.textContent = parsed.format === 'json-invalid'
        ? 'Esse JSON não abriu. Confira e cole de novo.'
        : 'Não achei faixas nesse texto. Use uma por linha '
          + '(Artista - Título), CSV, JSON ou M3U.';
      text.focus();
      return;
    }
    result.innerHTML = '';
    const built = await runPlaylistImport({
      name: nameInput.value.trim() || parsed.name
        || 'Playlist importada',
      source: { provider: 'manual', kind: parsed.format,
        id: '' },
      entries: parsed.tracks.map(track => ({ track })),
      duplicates: parsed.duplicates, statusEl: status });
    finish(built);
  };
}
function importedPlaylistsHtml() {
  const list = importedPlaylists();
  if (!list.length) return '';
  return musicSection('Importadas neste perfil',
    '<div id="m-imported">'
    + list.map((pl, i) =>
      '<div class="imported-row"><div class="grow"><b>'
      + esc(pl.name) + '</b><span>'
      + pl.songs.length + ' faixa(s) pronta(s)'
      + (pl.pending.length ? ' · ' + pl.pending.length
          + ' pendente(s)' : '')
      + ' · ' + esc(pl.source.provider === 'manual'
          ? 'texto colado' : pl.source.provider)
      + '</span></div>'
      + '<button class="btn green" data-imp-play="' + i
      + '"' + (pl.songs.length ? '' : ' disabled')
      + '>Tocar</button>'
      + '<button class="btn" data-imp-del="' + i
      + '">Apagar</button></div>').join('')
    + '</div>');
}
function bindImportedPlaylists(root, onChange) {
  if (!root) return;
  const list = importedPlaylists();
  root.querySelectorAll('[data-imp-play]').forEach(b => {
    b.onclick = () => {
      const pl = list[Number(b.dataset.impPlay)];
      if (!pl) return;
      const songs = pl.songs.filter(s =>
        F.kidsMusicAllowed(s, activeProfileSafe()));
      if (!songs.length) {
        toast('Nenhuma faixa desta playlist entra '
          + 'neste perfil.');
        return;
      }
      playQueue(songs, 0, 'context');
    };
  });
  root.querySelectorAll('[data-imp-del]').forEach(b => {
    b.onclick = () => {
      const pl = list[Number(b.dataset.impDel)];
      if (!pl) return;
      confirmModal('Apagar ' + pl.name + '?',
        'A playlist importada sai deste perfil neste PC.',
        'Apagar', () => {
          const raw = P.getJson(importedKey(), []);
          saveImportedPlaylists(
            (Array.isArray(raw) ? raw : [])
              .filter(x => x && x.id !== pl.id));
          if (onChange) onChange();
          else if (musicData) drawMusicTab();
        });
    };
  });
}

/* ---------- Importar do YouTube (botao explicito) -----
   URL publica/nao listada do YouTube/YouTube Music ou ID
   puro, previa com nome editavel e quantidades (nova x
   mesclar, duplicadas por videoId, bloqueadas no
   infantil), progresso e fallback PT-BR por motivo
   (privada/removida/vazia/rede). Nunca cria vazia, sem
   login/cookie/token/stream: so a colecao/feed publicos
   de sempre. Infantil com PIN pede o PIN do adulto pra
   importar neste perfil; sem PIN, importa filtrado e a
   faixa bloqueada nao mostra nem o titulo na previa. */
function importYoutubeModal() {
  const profile = activeProfileSafe();
  if (profile && profile.kids && pinRecord(profile.id)
      && kidsUnlockedFor !== profile.id) {
    askKidsPin(profile, 'Importar do YouTube', () => {
      kidsUnlockedFor = profile.id;
      importYoutubeModal();
    });
    return;
  }
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  let busy = false, parsed = null, found = null;
  let preview = null;
  openModal('<div class="set-scope yt-import">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Importar do YouTube</h1>'
    + '<p class="sub set-modal-sub">Cole o link de uma '
    + 'playlist pública ou não listada do YouTube ou do '
    + 'YouTube Music, ou só o ID dela (começa com PL, UU '
    + 'ou OL). Sem login: playlist privada não abre. A '
    + 'playlist fica só neste perfil, neste PC.</p>'
    + '<div class="import-box">'
    + '<label>Link ou ID da playlist</label>'
    + '<input type="text" id="yt-imp-input" '
    + 'autocomplete="off" spellcheck="false" '
    + 'placeholder="https://music.youtube.com/playlist?list=PL…">'
    + '<button class="btn green" id="yt-imp-preview">'
    + 'Ver prévia</button>'
    + '<div class="yt-progress" id="yt-imp-bar" '
    + 'aria-hidden="true"><i></i></div>'
    + '<p class="muted" id="yt-imp-status"></p>'
    + '<div id="yt-imp-result"></div>'
    + '<button class="link" id="yt-imp-text">'
    + 'Prefiro colar a lista em texto</button>'
    + '<button class="link js-close-modal">Fechar</button>'
    + '</div></div>', true);
  const input = $('#yt-imp-input');
  const status = $('#yt-imp-status');
  const result = $('#yt-imp-result');
  const bar = $('#yt-imp-bar');
  const previewBtn = $('#yt-imp-preview');
  const setBar = pct => {
    bar.classList.toggle('on', pct > 0);
    bar.querySelector('i').style.width
      = Math.max(0, Math.min(100, pct)) + '%';
  };
  const scopeOk = () => gen === window.Account.generation()
    && profileId === activeProfileId();
  input.focus();
  $('#yt-imp-text').onclick = () => {
    if (!busy) importPlaylistModal();
  };
  const drawPreview = () => {
    const p = preview;
    const counts = [];
    counts.push(p.allowed + ' faixa(s) pra importar');
    if (p.mode === 'merge')
      counts.push(p.newCount + ' nova(s), '
        + p.alreadyCount + ' já estava(m) e '
        + p.keptCount + ' atual(is) mantida(s) na mesclagem');
    if (p.ready) counts.push(p.ready + ' pronta(s) pra tocar');
    if (p.pending)
      counts.push(p.pending + ' pra casar nas fontes');
    if (p.duplicates)
      counts.push(p.duplicates
        + ' duplicada(s) ignorada(s) pelo videoId');
    if (p.blocked)
      counts.push(p.blocked
        + ' bloqueada(s) no perfil infantil');
    result.innerHTML = '<div class="import-summary">'
      + '<b>' + (p.mode === 'merge'
        ? 'Mesclar com a playlist que já existe'
        : 'Nova playlist neste perfil') + '</b>'
      + '<label>Nome da playlist</label>'
      + '<input type="text" id="yt-imp-name" '
      + 'autocomplete="off" maxlength="80" value="'
      + esc(found.name || p.existingName
        || 'Playlist do YouTube') + '">'
      + '<p>' + esc(counts.join(' · ')) + '.</p>'
      + (p.sample.length
        ? '<ul class="import-pending">'
          + p.sample.map(t => '<li>' + esc(t.artist
              ? t.artist + ' - ' + t.title : t.title)
            + '</li>').join('') + '</ul>'
          + (p.allowed > p.sample.length
            ? '<p>e mais ' + (p.allowed - p.sample.length)
              + ' faixa(s).</p>' : '')
        : '')
      + '<button class="btn green" id="yt-imp-confirm"'
      + (p.canImport ? '' : ' disabled') + '>'
      + (p.mode === 'merge' ? 'Mesclar playlist'
        : 'Importar playlist') + '</button>'
      + '</div>';
    const confirm = $('#yt-imp-confirm');
    if (confirm) confirm.onclick = runImport;
  };
  const runImport = async () => {
    if (busy || !preview || !preview.canImport) return;
    if (!scopeOk()) {
      status.textContent = 'A conta ou o perfil mudou. '
        + 'Importação cancelada.';
      return;
    }
    busy = true;
    previewBtn.disabled = true;
    const nameInput = $('#yt-imp-name');
    const confirm = $('#yt-imp-confirm');
    if (confirm) confirm.disabled = true;
    setBar(70);
    const built = await runPlaylistImport({
      name: (nameInput && nameInput.value.trim())
        || found.name || 'Playlist do YouTube',
      source: { provider: 'youtube', kind: 'playlist',
        id: parsed.id },
      entries: found.entries, statusEl: status,
      onProgress: pct => setBar(70 + pct * 0.3),
    }).catch(() => null);
    busy = false;
    previewBtn.disabled = false;
    if (!built) return;
    if (built.empty) {
      setBar(0);
      status.textContent = F.youtubeImportFailure(
        built.reason);
      if (confirm) confirm.disabled = false;
      return;
    }
    setBar(100);
    status.textContent = built.merged
      ? 'Mesclada com a playlist que já existia neste perfil.'
      : 'Playlist importada neste perfil.';
    result.innerHTML = importSummaryHtml(built)
      + '<button class="btn green" id="yt-imp-open">'
      + 'Ver em Playlists</button>';
    const open = $('#yt-imp-open');
    if (open) open.onclick = () => {
      closeModal();
      musicTab = 'playlists';
      if (view !== 'music') setView('music');
      else if (musicData) drawMusicTab();
      else renderMusic($('#view'));
    };
    if (view === 'music' && musicTab === 'playlists'
        && musicData) drawMusicTab();
    else if (view === 'library') {
      librarySection = 'playlists';
      rerenderPreservingScroll($('#view'),
        () => renderLibrary($('#view')));
    }
  };
  previewBtn.onclick = async () => {
    if (busy) return;
    parsed = F.parseYoutubePlaylistInput(input.value);
    found = null; preview = null;
    result.innerHTML = '';
    if (!parsed.ok) {
      setBar(0);
      status.textContent = F.youtubeImportFailure(
        parsed.reason);
      input.focus();
      return;
    }
    busy = true;
    previewBtn.disabled = true;
    setBar(10);
    status.textContent = 'Abrindo a playlist pública…';
    found = await fetchImportLink(parsed, setBar)
      .catch(() => ({ name: '', entries: [],
        reason: 'network' }));
    busy = false;
    previewBtn.disabled = false;
    if (!scopeOk()) {
      setBar(0);
      status.textContent = 'A conta ou o perfil mudou. '
        + 'Importação cancelada.';
      return;
    }
    if (!found.entries.length) {
      setBar(0);
      status.textContent = F.youtubeImportFailure(
        found.reason || 'not-found')
        + ' Se preferir, cole a lista em texto.';
      return;
    }
    preview = F.importPreviewPlan({
      entries: found.entries,
      existing: importedPlaylists(),
      source: { provider: 'youtube', kind: 'playlist',
        id: parsed.id },
      profile: activeProfileSafe() });
    setBar(preview.canImport ? 65 : 0);
    status.textContent = preview.canImport
      ? 'Confira a prévia e confirme.'
      : F.youtubeImportFailure(preview.reason);
    drawPreview();
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') previewBtn.onclick();
  };
}

/* ---------- Trakt (opcional, por perfil) -------------
   Desligado por padrao, sem segredo embutido: client ID
   e token pessoal colados em Ajustes > Biblioteca e fontes
    sincronizam na conta do perfil (trakt_*_<perfil>,
   mesmas chaves do celular/projetor; cache local pc_*;
   outro perfil,
   inclusive o infantil, nao ve nem usa). API so no host
   fixo https://api.trakt.tv com plano fechado de
   features.js, sem cookie e sem token em log/tela/cache.
   Ligado e conectado, a Biblioteca mostra Watchlist,
   Continuar, Historico e as listas pessoais com seletor
   local; sem rede, cache local + aviso PT-BR e a
   biblioteca local segue normal. Assistido/progresso
   sobem por scrobble com throttle e fila de pendencias
   local (so ids/percentual, sem URL de fonte). */
const traktKey = () => 'pc_trakt_' + activeProfileId();
const traktCacheKey = () =>
  'pc_trakt_cache_' + activeProfileId();
const traktPendingKey = () =>
  'pc_trakt_pending_' + activeProfileId();
/* Epoca por perfil: desconectar/desligar/trocar a
   credencial invalida sync/refresh/scrobble/login em
   voo, que nao ressuscitam config/cache/pendencia
   apagados quando a resposta velha chega. */
const traktEpochByProfile = {};
const traktEpoch = profileId =>
  traktEpochByProfile[profileId || activeProfileId()] || 0;
function traktBumpEpoch(profileId) {
  const id = profileId || activeProfileId();
  traktEpochByProfile[id] = traktEpoch(id) + 1;
  return traktEpochByProfile[id];
}
const traktSyncKeys = pid => ({
  client: 'trakt_client_id_' + pid,
  token: 'trakt_token_' + pid,
  refresh: 'trakt_refresh_' + pid,
  expires: 'trakt_expires_' + pid,
  use: 'trakt_use_' + pid,
});
function traktSyncAllowed() {
  try {
    if (window.Account && window.Account.isGuest()) return false;
  } catch (e) {}
  return !kidsActive();
}
/* Publica a conexao nas chaves sincronizadas da conta
   (mesmas do Android). Vazio/false = desconectado, com
   carimbo do P.set: desconectar aqui reflete nos outros
   e conexao velha nao ressuscita. */
function traktPublishSynced(cfg) {
  if (!traktSyncAllowed()) return;
  const k = traktSyncKeys(activeProfileId());
  P.set(k.client, cfg.clientId || '');
  P.set(k.token, cfg.accessToken || '');
  P.set(k.refresh, cfg.refreshToken || '');
  P.set(k.expires, Math.round(cfg.expiresAt || 0));
  P.set(k.use, cfg.enabled === true);
}
function traktConfig() {
  const pid = activeProfileId();
  const local = F.cleanTraktConfig(
    P.getJson(traktKey(), null), pid);
  if (!traktSyncAllowed()) return local;
  const k = traktSyncKeys(pid);
  const all = P.all();
  const hasSynced = [k.client, k.token, k.use]
    .some(key => key in all);
  if (hasSynced) {
    /* Conta manda: conexao feita no celular/projetor (ou
       desconexao feita la) vale aqui. */
    return F.cleanTraktConfig(Object.assign({}, local, {
      enabled: P.get(k.use, false) === true,
      clientId: P.get(k.client, '') || '',
      accessToken: P.get(k.token, '') || '',
      refreshToken: P.get(k.refresh, '') || '',
      expiresAt: Number(P.get(k.expires, 0)) || 0,
      profileId: pid,
    }), pid);
  }
  /* Migracao: conexao antiga so neste PC publica na conta
     na primeira leitura, pra aparecer nos outros. */
  if (local.clientId && local.accessToken)
    traktPublishSynced(local);
  return local;
}
function saveTraktConfig(patch) {
  const next = F.cleanTraktConfig(Object.assign({},
    traktConfig(), patch || {},
    { profileId: activeProfileId() }), activeProfileId());
  P.set(traktKey(), next);
  traktPublishSynced(next);
  return next;
}
function traktCache() {
  return F.traktCacheClean(
    P.getJson(traktCacheKey(), null), activeProfileSafe());
}
function saveTraktCache(cache) {
  const clean = F.traktCacheClean(cache,
    activeProfileSafe());
  P.set(traktCacheKey(), clean);
  return clean;
}
function traktReadyNow() {
  return F.traktReady(traktConfig(), activeProfileSafe());
}
async function traktFetch(action, opts, body) {
  const profileId = activeProfileId();
  const epoch = traktEpoch(profileId);
  const cfg = traktConfig();
  const plan = F.traktRequestPlan(action, opts || {});
  if (!plan || !cfg.clientId || !cfg.accessToken)
    throw { status: 0 };
  const ctl = new AbortController();
  const wait = Math.round(15000
    * weakNet().fetchTimeoutScale);
  const timer = setTimeout(() => ctl.abort(), wait);
  try {
    const r = await fetch(plan.url, {
      method: plan.method,
      signal: ctl.signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': cfg.clientId,
        Authorization: 'Bearer ' + cfg.accessToken,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (epoch !== traktEpoch(profileId)
        || profileId !== activeProfileId())
      throw { status: 0, reason: 'scope' };
    if ((r.status === 401 || r.status === 403)
        && !(opts && opts._retried)
        && await traktMaybeRefresh(true).catch(() => false)) {
      if (epoch !== traktEpoch(profileId))
        throw { status: 0, reason: 'scope' };
      return traktFetch(action,
        Object.assign({}, opts, { _retried: true }), body);
    }
    if (!r.ok) throw { status: r.status };
    if (r.status === 204) return {};
    const text = await r.text();
    if (epoch !== traktEpoch(profileId)
        || profileId !== activeProfileId())
      throw { status: 0, reason: 'scope' };
    if (!text || text.length > 4 * 1024 * 1024) return {};
    try { return JSON.parse(text); } catch (e) { return {}; }
  } catch (e) {
    if (e && (e.status || e.reason)) throw e;
    throw { status: 'network' };
  } finally { clearTimeout(timer); }
}
function traktPending() {
  return F.traktPendingClean(
    P.getJson(traktPendingKey(), []));
}
function traktQueuePending(action, payload) {
  P.set(traktPendingKey(), F.traktPendingMerge(
    traktPending(), action, payload, Date.now()));
}
function traktDropPending(action, payload, key) {
  const clean = F.traktPendingClean(
    [{ action, payload }])[0];
  const target = JSON.stringify(
    clean ? clean.payload : payload);
  const list = F.traktPendingClean(P.getJson(key, []))
    .filter(x => !(x.action === action
      && JSON.stringify(x.payload) === target));
  P.set(key, list);
}
function traktPayloadMatchesItem(payload, it) {
  const series = Array.isArray(payload && payload.shows);
  const list = series ? payload.shows
    : payload && payload.movies;
  const ids = list && list[0] && list[0].ids;
  if (!ids || !it) return false;
  if ((series ? 'series' : 'movie')
      !== normType(it.type)) return false;
  return !!((ids.imdb && ids.imdb === (it.imdbId || it.id))
    || (ids.tmdb && Number(ids.tmdb)
      === Number(it.tmdbId || 0)));
}
/* Pendencia de Watchlist que ainda nao subiu manda no
   cache: refresh nao apaga o que a pessoa acabou de
   adicionar nem ressuscita o que ela removeu. */
function traktApplyPendingWatchlist(next, before, pending) {
  let watchlist = Array.isArray(next.watchlist)
    ? next.watchlist.slice() : [];
  (pending || []).forEach(item => {
    if (item.action === 'watchlistRemove') {
      watchlist = watchlist.filter(it =>
        !traktPayloadMatchesItem(item.payload, it));
    } else if (item.action === 'watchlistAdd'
        && !watchlist.some(it =>
          traktPayloadMatchesItem(item.payload, it))) {
      const local = (before.watchlist || []).find(it =>
        traktPayloadMatchesItem(item.payload, it));
      if (local) watchlist.unshift(local);
    }
  });
  next.watchlist = watchlist;
  return next;
}
/* Minha lista x Watchlist: com Trakt ligado neste
   perfil, adicionar/remover aqui espelha na Watchlist
   na hora (cache otimista + POST imediato). A pendencia
   entra ANTES da chamada: rede caindo, app fechando ou
   troca de perfil nao perde a vontade; sucesso tira da
   fila. Sem Trakt, vale so a Minha lista local. */
function traktWatchlistSync(it, added) {
  if (kidsActive() || !traktReadyNow()
      || !kidsAllowedItem(it)) return 'off';
  const payload = F.traktSyncPayload(
    Object.assign({}, it, { type: normType(it.type) }));
  if (!payload) return 'unidentified';
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const epoch = traktEpoch(profileId);
  const pendingKey = traktPendingKey();
  const action = added ? 'watchlistAdd' : 'watchlistRemove';
  const cache = traktCache();
  const entry = F.traktWatchlistItem(
    Object.assign({}, it, { type: normType(it.type) }),
    Date.now());
  cache.watchlist = (cache.watchlist || []).filter(x =>
    !traktPayloadMatchesItem(payload, x));
  if (added && entry) cache.watchlist.unshift(entry);
  saveTraktCache(cache);
  P.set(pendingKey, F.traktPendingMerge(
    F.traktPendingClean(P.getJson(pendingKey, [])),
    action, payload, Date.now()));
  traktFetch(action, {}, payload).then(() => {
    traktDropPending(action, payload, pendingKey);
    if (gen === window.Account.generation()
        && profileId === activeProfileId()
        && epoch === traktEpoch(profileId))
      toast(added
        ? 'Adicionado à Watchlist e sincronizado '
          + 'com o Trakt.'
        : 'Removido da Watchlist e sincronizado '
          + 'com o Trakt.');
  }).catch(() => {
    if (gen === window.Account.generation()
        && profileId === activeProfileId()
        && epoch === traktEpoch(profileId))
      toast(added
        ? 'Adicionado à Watchlist aqui; sincroniza '
          + 'com o Trakt quando der.'
        : 'Removido da Watchlist aqui; sincroniza '
          + 'com o Trakt quando der.');
  });
  return 'sending';
}
let traktSyncingFor = '';
async function traktSyncNow(opts) {
  const o = opts || {};
  if (!traktReadyNow())
    return { ok: false, reason: 'off' };
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const epoch = traktEpoch(profileId);
  const scopeOk = () => gen === window.Account.generation()
    && profileId === activeProfileId()
    && epoch === traktEpoch(profileId);
  const before = traktCache();
  if (!o.force && before.at
      && Date.now() - before.at < 30 * 60 * 1000
      && before.recMovies.length + before.recShows.length
        + before.trendMovies.length
        + before.trendShows.length > 0
      && !traktPending().length)
    return { ok: true, cached: true, cache: before };
  const syncToken = profileId + ':' + epoch;
  if (traktSyncingFor === syncToken)
    return { ok: false, reason: 'busy', cache: before };
  traktSyncingFor = syncToken;
  try {
    await traktMaybeRefresh(false).catch(() => {});
    if (!scopeOk()) return { ok: false, reason: 'scope' };
    /* Pendencias primeiro: Watchlist, assistido e
       progresso. O que entrar na fila durante a sync
       nao e apagado pela escrita do resto. */
    const pending = traktPending();
    let pendingLeft = pending;
    if (pending.length) {
      const left = [];
      for (const item of pending) {
        try {
          await traktFetch(item.action, {}, item.payload);
        } catch (e) { left.push(item); }
        if (!scopeOk()) return { ok: false,
          reason: 'scope' };
      }
      const original = new Set(pending.map(x =>
        x.action + '|' + JSON.stringify(x.payload)));
      let merged = left;
      traktPending().forEach(item => {
        if (!original.has(item.action + '|'
            + JSON.stringify(item.payload)))
          merged = F.traktPendingMerge(merged,
            item.action, item.payload, item.at);
      });
      pendingLeft = merged;
      P.set(traktPendingKey(), pendingLeft);
    }
    const jobs = [
      ['me', 'me'], ['watchlistMovies', 'watchlist'],
      ['watchlistShows', 'watchlist'],
      ['playbackMovies', 'continue'],
      ['playbackShows', 'continue'],
      ['historyMovies', 'history'],
      ['historyShows', 'history'],
      ['lists', 'lists'],
      ['recMovies', 'recMovies'],
      ['recShows', 'recShows'],
      ['trendMovies', 'trendMovies'],
      ['trendShows', 'trendShows'],
    ];
    const results = await Promise.all(jobs.map(
      async ([action, section]) => {
        try {
          return { action, section, ok: true,
            data: await traktFetch(action) };
        } catch (e) {
          return { action, section, ok: false,
            status: e && e.status };
        }
      }));
    if (!scopeOk()) return { ok: false, reason: 'scope' };
    const okCount = results.filter(r => r.ok).length;
    if (!okCount) {
      const status = (results.find(r => r.status) || {})
        .status;
      saveTraktConfig({ lastError: String(status || 'network') });
      return { ok: false, status, cache: before,
        notice: F.traktFallbackNotice(
          !!(before.watchlist.length || before.continue.length
            || before.history.length || before.lists.length)) };
    }
    const bySection = {};
    results.forEach(r => {
      if (!r.ok || r.section === 'me'
          || r.section === 'lists') return;
      bySection[r.section] = (bySection[r.section] || [])
        .concat(Array.isArray(r.data) ? r.data : []);
    });
    const sectionOk = name => results
      .filter(r => r.section === name)
      .every(r => r.ok);
    const next = {
      at: Date.now(),
      watchlist: sectionOk('watchlist')
        ? bySection.watchlist : before.watchlist,
      continue: sectionOk('continue')
        ? bySection.continue : before.continue,
      history: sectionOk('history')
        ? bySection.history : before.history,
      recMovies: sectionOk('recMovies')
        ? bySection.recMovies : before.recMovies,
      recShows: sectionOk('recShows')
        ? bySection.recShows : before.recShows,
      trendMovies: sectionOk('trendMovies')
        ? bySection.trendMovies : before.trendMovies,
      trendShows: sectionOk('trendShows')
        ? bySection.trendShows : before.trendShows,
      lists: before.lists,
    };
    const listsResult = results.find(
      r => r.action === 'lists');
    if (listsResult && listsResult.ok
        && Array.isArray(listsResult.data)) {
      const personal = listsResult.data.slice(0, 12);
      const withItems = await Promise.all(personal.map(
        async list => {
          const id = String((list && list.ids
            && (list.ids.trakt || list.ids.slug)) || '');
          let items = [];
          try {
            const data = await traktFetch('listItems',
              { listId: id });
            items = Array.isArray(data) ? data : [];
          } catch (e) {
            const old = before.lists.find(l => l.id === id);
            items = old ? old.items : [];
          }
          return { id, name: list && list.name, items };
        }));
      if (!scopeOk()) return { ok: false, reason: 'scope' };
      next.lists = withItems;
    }
    if (!scopeOk()) return { ok: false, reason: 'scope' };
    const me = results.find(r => r.action === 'me');
    const username = me && me.ok && me.data
      && me.data.username ? me.data.username : '';
    traktApplyPendingWatchlist(next, traktCache(),
      traktPending());
    const cache = saveTraktCache(next);
    saveTraktConfig(Object.assign({
      lastSyncAt: Date.now(),
      lastError: okCount === results.length ? '' : 'parcial',
    }, username ? { username } : {}));
    return { ok: true, partial: okCount !== results.length,
      cache };
  } finally {
    if (traktSyncingFor === syncToken) traktSyncingFor = '';
  }
}
/* Assistido/progresso: chamado do saveContinue (1x/s),
   com trava barata antes de ler config e throttle de
   60s/5% por obra+episodio. Fim (>=95%) vira stop, que
   o Trakt marca como assistido. Falha vira pendencia
   local e sobe na proxima sincronizacao. */
const traktScrobbleLast = {};
function traktProgressHook(it, season, episode,
    posSec, durSec) {
  if (!it || !(durSec > 0) || !(posSec > 0)) return;
  const pct = Math.min(100, posSec / durSec * 100);
  if (pct < 1) return;
  const finished = pct >= 95;
  const key = activeProfileId() + '|' + normType(it.type)
    + '|' + (it.imdbId || it.id) + '|' + season + ':'
    + episode;
  const last = traktScrobbleLast[key];
  const now = Date.now();
  if (!finished && last && now - last.at < 60000
      && Math.abs(pct - last.pct) < 5) return;
  if (finished && last && last.finished) return;
  traktScrobbleLast[key] = { at: now, pct, finished };
  if (!traktReadyNow()) return;
  if (!kidsAllowedItem(it)) return;
  const payload = F.traktScrobblePayload(
    Object.assign({}, it, { type: normType(it.type) }),
    season, episode, finished ? 100 : pct);
  if (!payload) return;
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const epoch = traktEpoch(profileId);
  const action = finished ? 'scrobbleStop' : 'scrobblePause';
  traktFetch(action, {}, payload).then(() => {
    if (gen !== window.Account.generation()
        || profileId !== activeProfileId()
        || epoch !== traktEpoch(profileId)) return;
    const cache = traktCache();
    const same = x => x.type === normType(it.type)
      && (x.imdbId || x.id) === (it.imdbId || it.id)
      && (!season || x.season === season)
      && (!episode || x.episode === episode);
    const entry = {
      id: it.imdbId || it.id, type: normType(it.type),
      title: it.title, origTitle: it.origTitle || it.title,
      year: it.year || '', poster: it.poster || '',
      syn: it.syn || '', genres: it.genres || [],
      rating: it.rating || 0, ageRating: it.ageRating || '',
      imdbId: it.imdbId || '', tmdbId: it.tmdbId || 0,
      season: season || 0, episode: episode || 0,
      progressPct: finished ? 100 : pct, at: Date.now(),
      runtimeMin: Math.round(durSec / 60) };
    cache.continue = cache.continue.filter(x => !same(x));
    if (finished)
      cache.history = [entry].concat(
        cache.history.filter(x => !same(x)));
    else cache.continue = [entry].concat(cache.continue);
    saveTraktCache(cache);
  }).catch(() => {
    if (gen === window.Account.generation()
        && profileId === activeProfileId()
        && epoch === traktEpoch(profileId))
      traktQueuePending(action, payload);
  });
}

/* Trakt no menu lateral: toggle desligado
   por padrao, client ID/token mascarados (o valor salvo
   nunca volta pro HTML; campo vazio mantem o salvo) e
   estado honesto da conexao deste perfil. */

/* Login Trakt por codigo (device flow via broker): a
   pessoa nunca cria app nem cola token. O broker guarda
   o client_id/segredo do app "Lil Hub" do Trakt; aqui
   chegam so o codigo e, no fim, os tokens deste perfil.
   Sem broker ativado (503), aviso honesto e o caminho
   avancado manual continua disponivel. */
const TRAKT_BROKER =
  'https://lil-hub-login.robinhoraymond09.workers.dev';
async function traktBrokerPost(path, body) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(TRAKT_BROKER + path, {
      method: 'POST', signal: ctl.signal,
      credentials: 'omit', cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await r.json().catch(() => ({}));
    return { code: r.status, data };
  } catch (e) {
    return { code: 0, data: {} };
  } finally { clearTimeout(timer); }
}
function traktSaveTokens(data, epoch, profileId) {
  if (!data || !data.accessToken) return false;
  if (epoch != null
      && (epoch !== traktEpoch(profileId)
        || (profileId && profileId !== activeProfileId())))
    return false;
  saveTraktConfig({
    enabled: true,
    clientId: data.clientId || traktConfig().clientId,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken
      || traktConfig().refreshToken,
    expiresAt: data.expiresAt || 0,
    connectedAt: Date.now(), lastError: '',
  });
  return true;
}
/* Renova o access_token (~7 dias) pelo broker, sem a
   pessoa fazer nada. So neste perfil. */
async function traktMaybeRefresh(force) {
  const cfg = traktConfig();
  if (!cfg.refreshToken) return false;
  if (!force && cfg.expiresAt
      && cfg.expiresAt > Date.now() + 86400000)
    return false;
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const epoch = traktEpoch(profileId);
  const r = await traktBrokerPost('/trakt/refresh',
    { refreshToken: cfg.refreshToken });
  if (gen !== window.Account.generation()
      || profileId !== activeProfileId()
      || epoch !== traktEpoch(profileId)) return false;
  return r.data.status === 'ok'
    && traktSaveTokens(r.data, epoch, profileId);
}
let traktLoginGen = 0;
async function traktLoginStart(rerender) {
  if (kidsActive()) {
    toast('O Trakt não fica disponível no perfil infantil.');
    return;
  }
  const profileId = activeProfileId();
  const gen = window.Account.generation();
  const epoch = traktEpoch(profileId);
  const attempt = ++traktLoginGen;
  const alive = () => attempt === traktLoginGen
    && gen === window.Account.generation()
    && profileId === activeProfileId()
    && epoch === traktEpoch(profileId);
  toast('Abrindo o login do Trakt…');
  const start = await traktBrokerPost('/trakt/start', {});
  if (!alive()) return;
  if (start.code !== 200 || !start.data.session
      || !start.data.userCode) {
    toast(start.code === 503
      ? 'Login do Trakt ainda não ativado neste app. '
        + 'Tente mais tarde.'
      : 'Não consegui abrir o login do Trakt. '
        + 'Tente de novo.');
    return;
  }
  const url = /^https:\/\/(auth\.)?trakt\.tv\/activate/.test(
    String(start.data.url || ''))
    ? start.data.url : 'https://auth.trakt.tv/activate';
  const interval = Math.max(5, Math.min(60,
    Number(start.data.interval) || 5));
  const deadline = Date.now() + Math.max(60, Math.min(1800,
    Number(start.data.expiresIn) || 600)) * 1000;
  const loginModalId = openModal(
    '<div class="trakt-login set-scope">'
    + '<span class="trakt-eyebrow">Biblioteca conectada</span>'
    + '<h1>Entrar com Trakt</h1>'
    + '<ol class="trakt-login-steps">'
    + '<li><span>1</span>Abra o Trakt</li>'
    + '<li><span>2</span>Entre na sua conta</li>'
    + '<li><span>3</span>Digite este código</li></ol>'
    + '<p class="trakt-waiting">Seu código é este:</p>'
    + '<div class="trakt-code">' + esc(start.data.userCode)
    + '</div><p class="trakt-waiting">Clique em Abrir o '
    + 'Trakt, entre com seu e-mail e senha e digite o '
    + 'código. Depois volte pra cá: esperando você '
    + 'terminar…</p>'
    + '<div class="trakt-actions">'
    + '<button class="btn green" id="trakt-open">'
    + 'Abrir o Trakt</button>'
    + '<button class="btn" id="trakt-cancel">'
    + 'Cancelar</button></div></div>', false,
    /* Travado: Esc, clique fora, trocar de janela ou ir
       ao navegador nao fecham nem cancelam. So some com
       login confirmado, recusa/vencimento ou Cancelar. */
    { locked: true });
  const statusEl = () => $('#trakt-wait-status');
  const setStatus = text => {
    const el = statusEl();
    if (el) el.textContent = text;
  };
  let wakePoll = null;
  const wake = () => {
    if (wakePoll) { const w = wakePoll; wakePoll = null; w(); }
  };
  const onFocus = () => {
    if (!alive()) return;
    setStatus('Voltou pra cá: conferindo se o Trakt já '
      + 'confirmou…');
    wake();
  };
  const onVisible = () => { if (!document.hidden) onFocus(); };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', wake);
  const cleanup = () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange',
      onVisible);
    window.removeEventListener('online', wake);
  };
  const open = $('#trakt-open');
  if (open) open.onclick = () => {
    setStatus('Trakt aberto no navegador. Esta janela '
      + 'fica aqui esperando: digite o código lá e volte '
      + 'pra cá.');
    if (window.lilhub && window.lilhub.openExternal)
      window.lilhub.openExternal(url);
  };
  const cancel = $('#trakt-cancel');
  if (cancel) cancel.onclick = () => {
    traktLoginGen++;
    cleanup();
    closeModalIf(loginModalId, true);
  };
  let waitMs = interval * 1000;
  try {
    while (Date.now() < deadline) {
      await new Promise(r => {
        const timer = setTimeout(() => {
          wakePoll = null; r();
        }, waitMs);
        wakePoll = () => { clearTimeout(timer); r(); };
      });
      if (!alive()) {
        closeModalIf(loginModalId, true);
        return;
      }
      const poll = await traktBrokerPost('/trakt/poll',
        { session: start.data.session });
      if (!alive()) {
        closeModalIf(loginModalId, true);
        return;
      }
      const status = poll.data.status;
      if (status === 'ok'
          && traktSaveTokens(poll.data, epoch, profileId)) {
        /* So fecha depois do login confirmado e salvo. */
        closeModalIf(loginModalId, true);
        toast('Trakt conectado neste perfil.');
        await traktSyncNow({ force: true }).catch(() => {});
        if (rerender && alive()) rerender();
        return;
      }
      if (status === 'denied') {
        closeModalIf(loginModalId, true);
        toast('Autorização do Trakt recusada.');
        return;
      }
      if (status === 'expired') {
        closeModalIf(loginModalId, true);
        toast('O código do Trakt venceu. Toque em Entrar '
          + 'com Trakt de novo.');
        return;
      }
      if (status === 'slow_down') {
        waitMs = Math.min(60000, waitMs + 5000);
        setStatus('O Trakt pediu pra esperar um pouco. '
          + 'Continuo conferindo aqui, sem fechar.');
        continue;
      }
      if (status === 'pending') {
        waitMs = interval * 1000;
        setStatus('Esperando você terminar no Trakt… '
          + 'Esta janela só fecha quando o login confirmar.');
        continue;
      }
      /* Erro passageiro/rede/servidor: nao fecha nem
         cancela; tenta de novo ate o codigo vencer. */
      waitMs = Math.min(30000, Math.max(interval * 1000,
        waitMs + 2500));
      setStatus('A conferência falhou agora, mas o código '
        + 'continua valendo. Tentando de novo…');
    }
    if (alive()) {
      closeModalIf(loginModalId, true);
      toast('O código do Trakt venceu. Toque em Entrar '
        + 'com Trakt de novo.');
    }
  } finally { cleanup(); }
}

function traktSettingsHtml() {
  if (kidsActive()) {
    return '<div class="trakt-hero trakt-locked">'
      + '<span class="trakt-mark">' + icon('library')
      + '</span><div class="grow"><span class="trakt-eyebrow">'
      + 'Perfil infantil</span><h3>Não dá pra conectar aqui</h3>'
      + '<p>Este é o perfil das crianças, então o Trakt '
      + 'fica de fora. Um adulto pode trocar para o perfil '
      + 'dele e conectar lá.</p></div>'
      + '<span class="set-pill">Bloqueado</span>'
      + '</div>';
  }
  const cfg = traktConfig();
  const ready = traktReadyNow();
  const cache = traktCache();
  const pending = traktPending().length;
  const statusLabel = traktSyncingFor
    ? 'Sincronizando'
    : !cfg.enabled
      ? (ready ? 'Conectado e desligado' : 'Desligado')
      : ready ? 'Conectado' : 'Não conectado';
  const status = !cfg.enabled
    ? 'Desligado: sua lista do Trakt não aparece aqui, '
      + 'mas continua guardada no Trakt.'
    : ready
      ? 'Ligado e conectado neste perfil'
        + (cfg.username ? ' como ' + cfg.username : '')
        + (cfg.lastSyncAt ? ' · atualizado em '
            + new Date(cfg.lastSyncAt)
              .toLocaleString('pt-BR') : '')
        + (cfg.lastError === 'parcial'
            ? ' · última atualização parcial' : '')
        + (pending ? ' · ' + pending
            + ' envio(s) aguardando rede' : '')
        + '.'
      : 'Falta só conectar: clique em Entrar com Trakt '
        + 'e siga os passos.';
  const metric = (value, label) =>
    '<div class="trakt-metric"><b>' + esc(value)
    + '</b><span>' + esc(label) + '</span></div>';
  const step = (number, title, body) =>
    '<li class="trakt-step"><span>' + number
    + '</span><div><b>' + esc(title) + '</b><p>'
    + esc(body) + '</p></div></li>';
  return '<div class="trakt-hero">'
    + '<span class="trakt-mark">' + icon('library')
    + '</span><div class="grow"><span class="trakt-eyebrow">'
    + 'Biblioteca conectada</span>'
    + '<h3>Sua lista do Trakt aqui no Lil Hub</h3>'
    + '<p>O Trakt é um site grátis onde você marca os '
    + 'filmes e séries que quer ver e os que já viu. '
    + 'Conectando sua conta, essa lista aparece aqui, e '
    + 'o que você assistir aqui fica marcado lá também. '
    + 'Não tem conta? Dá pra criar grátis ao conectar.'
    + '</p></div>'
    + '<span class="set-pill' + (ready && cfg.enabled
      ? ' on' : '') + '" id="trakt-state-pill">'
    + esc(statusLabel) + '</span></div>'
    + '<div class="trakt-metrics">'
    + metric(cache.watchlist.length, 'quero assistir')
    + metric(cache.continue.length, 'pra continuar')
    + metric(cache.history.length, 'já assistidos')
    + metric(cache.lists.length, 'listas')
    + '</div>'
    + '<h4 class="set-sub">Como conectar</h4>'
    + '<ol class="trakt-steps">'
    + step('1', 'Clique em Entrar com Trakt',
        'Vai aparecer um código na tela, tipo uma senha '
        + 'curta. Ele vale por poucos minutos.')
    + step('2', 'Abra o Trakt e digite o código',
        'Clique em Abrir o Trakt, entre com seu e-mail e '
        + 'senha do Trakt (ou crie a conta grátis) e '
        + 'digite o código.')
    + step('3', 'Volte pra cá e pronto',
        'É só isso. Sua lista do Trakt aparece no Lil Hub '
        + 'sozinha, sem você fazer mais nada.')
    + '</ol>'
    + '<div class="trakt-actions">'
    + '<button class="btn green" id="trakt-login">'
    + (ready ? 'Reconectar o Trakt' : 'Entrar com Trakt')
    + '</button>'
    + '<button class="btn" id="trakt-sync">'
    + 'Atualizar agora</button></div>'
    + '<div class="set-line"><div class="grow">'
    + '<b>Mostrar minha lista do Trakt</b>'
    + '<p id="trakt-status">' + esc(status) + '</p></div>'
    + setPill(cfg.enabled)
    + '<button class="switch' + (cfg.enabled ? ' on' : '')
    + '" id="trakt-toggle" role="switch" aria-checked="'
    + cfg.enabled + '" aria-label="Usar o Trakt neste perfil">'
    + '</button></div>'
    + '<div class="trakt-sync-grid">'
    + '<div><b>Sua lista vem pra cá</b><p>O que você '
    + 'separou pra ver depois fica na Watchlist; onde '
    + 'parou e o que já assistiu ficam aqui no Trakt.</p></div>'
    + '<div><b>O que você assistir é marcado lá</b>'
    + '<p>Terminou um filme ou episódio aqui? Ele fica '
    + 'marcado como assistido no seu Trakt também.</p></div>'
    + '<div><b>Só pra você</b><p>A conexão vale só neste '
    + 'perfil. Quem usa outro perfil neste PC não vê sua '
    + 'lista.</p></div></div>'
    + '<details class="set-details trakt-advanced">'
    + '<summary>Avançado: jeito antigo de conectar</summary>'
    + '<p>Pode ignorar esta parte. Estes campos são só '
    + 'pra quem já conectava colando códigos na mão. Se '
    + 'você entrou pelo botão acima, não mexa em nada '
    + 'aqui.</p>'
    + '<label class="trakt-label">Client ID do seu app '
    + 'no Trakt</label>'
    + '<input type="password" id="trakt-client" '
    + 'autocomplete="off" spellcheck="false" placeholder="'
    + esc(cfg.clientId
      ? 'Salvo (' + F.maskSecret(cfg.clientId)
        + ') — cole pra trocar'
      : 'Cole o client ID') + '">'
    + '<label class="trakt-label">Token pessoal '
    + '(access token)</label>'
    + '<input type="password" id="trakt-token" '
    + 'autocomplete="off" spellcheck="false" placeholder="'
    + esc(cfg.accessToken
      ? 'Salvo (' + F.maskSecret(cfg.accessToken)
        + ') — cole pra trocar'
      : 'Cole o token') + '">'
    + '<div class="lib-actions">'
    + '<button class="btn" id="trakt-get">'
    + 'Criar meu app no Trakt</button>'
    + '<button class="btn green" id="trakt-save">'
    + 'Salvar e conectar</button></div></details>'
    + '<div class="trakt-danger"><div class="grow">'
    + '<b>Desconectar</b><p>Sua lista some daqui. Sua '
    + 'conta no Trakt continua do mesmo jeito, e você '
    + 'pode conectar de novo quando quiser.</p></div>'
    + '<button class="btn danger" id="trakt-disconnect">'
    + 'Desconectar</button></div>';
}
function bindTraktSettings(el, rerender) {
  const toggle = el.querySelector('#trakt-toggle');
  if (!toggle) return;
  toggle.onclick = () => {
    const cfg = traktConfig();
    /* Desligar invalida sync/refresh em voo. */
    if (cfg.enabled) traktBumpEpoch();
    saveTraktConfig({ enabled: !cfg.enabled });
    syncSwitchPill(toggle, !cfg.enabled);
    const pill = el.querySelector('#trakt-state-pill');
    if (pill) {
      pill.textContent = !cfg.enabled
        ? (traktReadyNow() ? 'Conectado' : 'Não conectado')
        : (traktReadyNow()
          ? 'Conectado e desligado' : 'Desligado');
      pill.classList.toggle('on',
        !cfg.enabled && traktReadyNow());
    }
    const status = el.querySelector('#trakt-status');
    if (status) status.textContent = !cfg.enabled
      ? (traktReadyNow()
        ? 'Ligado e conectado neste perfil.'
        : 'Ligado, mas ainda não conectado neste '
          + 'perfil. Toque em Entrar com Trakt.')
      : 'Desligado neste perfil. Nada do Trakt aparece '
        + 'no Lil Hub e nenhum progresso sai deste PC.';
    if (!cfg.enabled && traktReadyNow())
      traktSyncNow({ force: true }).catch(() => {});
  };
  const login = el.querySelector('#trakt-login');
  if (login) login.onclick = () =>
    traktLoginStart(rerender).catch(() => {});
  const get = el.querySelector('#trakt-get');
  if (get) get.onclick = () => {
    if (window.lilhub && window.lilhub.openExternal)
      window.lilhub.openExternal(
        'https://trakt.tv/oauth/applications');
  };
  const save = el.querySelector('#trakt-save');
  if (save) save.onclick = async () => {
    const cfg = traktConfig();
    const client = el.querySelector('#trakt-client')
      .value.trim();
    const token = el.querySelector('#trakt-token')
      .value.trim();
    /* Credencial nova: resposta da antiga nao escreve. */
    traktBumpEpoch();
    saveTraktConfig({
      enabled: true,
      clientId: client || cfg.clientId,
      accessToken: token || cfg.accessToken,
      lastError: '',
    });
    if (!traktReadyNow()) {
      toast('Confira o client ID e o token do Trakt.');
      rerender();
      return;
    }
    save.disabled = true;
    save.textContent = 'Conectando…';
    const r = await traktSyncNow({ force: true })
      .catch(() => ({ ok: false, status: 'network' }));
    save.disabled = false;
    if (r.ok) toast('Trakt conectado neste perfil.');
    else toast(F.traktErrorMessage(r.status)
      + ' Sua biblioteca local continua normal.');
    rerender();
  };
  const sync = el.querySelector('#trakt-sync');
  if (sync) sync.onclick = async () => {
    if (!traktReadyNow()) {
      toast('Toque em Entrar com Trakt primeiro.');
      return;
    }
    sync.disabled = true;
    sync.textContent = 'Atualizando…';
    const r = await traktSyncNow({ force: true })
      .catch(() => ({ ok: false, status: 'network' }));
    sync.disabled = false;
    toast(r.ok ? 'Trakt atualizado neste perfil.'
      : F.traktErrorMessage(r.status));
    rerender();
  };
  const disconnect = el.querySelector('#trakt-disconnect');
  if (disconnect) disconnect.onclick = () =>
    confirmModal('Desconectar o Trakt deste perfil?',
      'Client ID, token, cache e pendências do Trakt '
        + 'saem deste perfil neste PC. Sua biblioteca '
        + 'local e sua conta do Trakt continuam.',
      'Desconectar', () => {
        /* Primeiro invalida o em voo, depois apaga:
           sync/refresh/login velhos nao ressuscitam. */
        traktBumpEpoch();
        traktLoginGen++;
        traktPublishSynced({ enabled: false, clientId: '',
          accessToken: '', refreshToken: '', expiresAt: 0 });
        P.del(traktKey());
        P.del(traktCacheKey());
        P.del(traktPendingKey());
        toast('Trakt desconectado deste perfil.');
        rerender();
      });
}
/* Trakt na Biblioteca principal: seletor local (Neste PC
   x Watchlist/Continuar/Historico/listas), cards com
   progresso e fallback de cache com aviso PT-BR. So
   aparece ligado+conectado NESTE perfil; infantil so ve
   o do proprio perfil, filtrado por classificacao. */
let libraryTraktSource = 'local';
let librarySection = '';
function traktCardHtml(it, actions) {
  const pct = Math.max(0, Math.min(100,
    numOr0(it.progressPct)));
  const sub = it.type === 'series' && it.season
    ? 'T' + it.season + ':E' + it.episode
      + (pct ? ' · ' + Math.round(pct) + '%' : '')
    : [it.year, pct ? Math.round(pct) + '%' : '']
        .filter(Boolean).join(' · ');
  return '<div class="card" data-id="' + esc(it.id)
    + '" data-type="' + esc(normType(it.type)) + '">'
    + '<div class="poster-wrap">'
    + (it.poster
      ? '<img loading="lazy" decoding="async" '
        + 'fetchpriority="low" src="'
        + esc(posterSmall(it.poster)) + '" alt="" '
        + 'class="js-remove-on-error">'
      : '<div class="trakt-noimg">'
        + esc(it.title.slice(0, 1).toUpperCase())
        + '</div>')
    + '<button type="button" class="card-play" '
    + 'data-card-play="1" title="Assistir" '
    + 'aria-label="Assistir ' + esc(it.title) + '">'
    + icon('play') + '</button>'
    + (actions ? '<div class="wl-actions">'
      + '<button type="button" data-wl-watched="1" title="Marcar assistido" aria-label="Marcar assistido ' + esc(it.title) + '">' + icon('check') + '</button>'
      + '<button type="button" data-wl-remove="1" title="Remover da Watchlist" aria-label="Remover ' + esc(it.title) + ' da Watchlist">' + icon('x') + '</button></div>' : '')
    + (pct ? '<div class="prog"><i style="width:' + pct
      + '%"></i></div>' : '')
    + '</div><div class="t">' + esc(it.title) + '</div>'
    + '<div class="s">' + esc(sub) + '</div></div>';
}
/* Home do Lil Cine com Trakt conectado: recomendados,
   em alta, watchlist, listas e historico, sem cabecalho
   nem rotulo da fonte nos titulos; Continuar
   assistindo dela abre a home;
   catalogo normal segue abaixo. Cache desenha na hora;
   sync em segundo plano sem segurar a tela nem pular a
   rolagem. */
function traktCineHome(el, token) {
  const host = el.querySelector('#cine-trakt');
  if (!host) return;
  if (!traktReadyNow() || kidsActive()) {
    host.innerHTML = '';
    return;
  }
  const cache = traktCache();
  const row = (title, items) => {
    const list = (items || []).slice(0, 24);
    if (!list.length) return '';
    list.forEach(raw => {
      const it = ptPrepare(Object.assign({}, raw));
      itemByKey[it.type + '|' + it.id] = it;
    });
    return '<div class="row-wrap hscroll-wrap">'
      + '<h2 class="sec">' + esc(title) + '</h2>'
      + hscrollArrowsHtml(title)
      + '<div class="row hscroll" tabindex="0" aria-label="'
      + esc(title) + '">'
      + list.map(traktCardHtml).join('') + '</div></div>';
  };
  const html = row('Continuar assistindo', cache.continue)
    + row('Recomendados para você · Filmes',
        cache.recMovies)
    + row('Recomendados para você · Séries', cache.recShows)
    + row('Filmes em alta', cache.trendMovies)
    + row('Séries em alta', cache.trendShows);
  host.innerHTML = html;
  host.querySelectorAll('.hscroll').forEach(bindHScroll);
  bindCards(host);
  const missing = !cache.recMovies.length
    && !cache.recShows.length && !cache.trendMovies.length
    && !cache.trendShows.length;
  if (missing || !cache.at
      || Date.now() - cache.at > 30 * 60 * 1000) {
    const profileId = activeProfileId();
    const top = el.scrollTop;
    traktSyncNow({}).then(r => {
      if (r && r.ok && view === 'cine'
          && token === feedToken && host.isConnected
          && profileId === activeProfileId()) {
        traktCineHome(el, token);
        el.scrollTop = top;
      }
    }).catch(() => {});
  }
}
function traktLibrarySection(el) {
  const host = el.querySelector('#lib-trakt');
  if (host) host.innerHTML = '';
  libraryTraktSource = 'local';
  const localGrid = el.querySelector('.lib-grid');
  const localOut = el.querySelector('#lib-out');
  if (localGrid) localGrid.style.display = '';
  if (localOut) localOut.style.display = '';
}

/* Menu lateral Trakt + Watchlist: conta, historico e
   listas aqui; recomendados/em alta so na home. */
let traktPageTab = 'conta';
let watchlistState = { filter: 'all', sort: 'recent', q: '' };
function traktRowsHtml(cache, tab) {
  const row = (title, items) => {
    const list = (items || []).slice(0, 60);
    if (!list.length) return '';
    list.forEach(raw => { const it = ptPrepare(Object.assign({}, raw)); itemByKey[it.type + '|' + it.id] = it; });
    return '<div class="row-wrap hscroll-wrap"><h2 class="sec">' + esc(title) + '</h2>'
      + hscrollArrowsHtml(title)
      + '<div class="row hscroll" tabindex="0" aria-label="' + esc(title) + '">'
      + list.map(x => traktCardHtml(x)).join('') + '</div></div>';
  };
  if (tab === 'historico')
    return row('Histórico', cache.history)
      + row('Continuar assistindo', cache.continue)
      || '<p class="muted">Histórico vazio por aqui.</p>';
  if (tab === 'listas')
    return cache.lists.map(l => row(l.name, l.items)).join('')
      || '<p class="muted">Nenhuma lista pessoal ainda.</p>';
  return '';
}
function traktPageShell(el, title, sub, bodyHtml, hideSync) {
  el.innerHTML = '<div class="page-head"><div class="grow"><h1>' + esc(title) + '</h1>'
    + '<p class="muted">' + esc(sub) + '</p></div>'
    + (hideSync ? '' : '<button class="btn" id="trakt-page-sync">Atualizar</button>')
    + '</div>' + bodyHtml;
  const sync = el.querySelector('#trakt-page-sync');
  if (sync) sync.onclick = async () => {
    sync.disabled = true; sync.textContent = 'Atualizando…';
    const r = await traktSyncNow({ force: true }).catch(() => ({ ok: false, status: 'network' }));
    if (!r.ok) toast(F.traktErrorMessage(r.status));
    if (view === 'trakt') renderTraktPage(el);
    else if (view === 'watchlist') renderWatchlistPage(el);
  };
}
function traktConnectHtml() {
  return '<div class="trakt-connect"><div class="grow"><b>Conecte sua conta</b>'
    + '<span>Recomendados, histórico, listas e Watchlist da sua conta, só neste perfil.</span></div>'
    + '<button class="btn green" id="trakt-page-connect">Conectar</button></div>';
}
function bindTraktConnect(el) {
  const b = el.querySelector('#trakt-page-connect');
  if (b) b.onclick = () => setView('trakt');
}
function maybeTraktRefresh(el, rerender) {
  const cache = traktCache();
  if (!traktReadyNow() || (cache.at && Date.now() - cache.at < 30 * 60 * 1000)) return;
  const pid = activeProfileId();
  traktSyncNow({}).then(r => {
    if (r && r.ok && el.isConnected && pid === activeProfileId()
        && (view === 'trakt' || view === 'watchlist')) rerender(el);
  }).catch(() => {});
}
function renderTraktPage(el) {
  const cfg = traktConfig(), cache = traktCache();
  if (kidsActive() || !traktReadyNow()) {
    traktPageTab = 'conta';
    traktPageShell(el, 'Trakt',
      kidsActive() ? 'Indisponível no perfil infantil.'
        : 'Conecte sua conta e ajuste a sincronização.',
      traktSettingsHtml(), true);
    bindTraktSettings(el, () => renderTraktPage(el));
    return;
  }
  if (!['conta', 'historico', 'listas'].includes(traktPageTab))
    traktPageTab = 'conta';
  const tabs = [['conta','Conta'],['historico','Histórico'],['listas','Listas']];
  const body = '<div class="chips trakt-chips">' + tabs.map(t =>
      '<button class="chip' + (t[0] === traktPageTab ? ' on' : '') + '" data-trakt-tab="' + t[0] + '">' + t[1] + '</button>').join('')
    + '</div><div id="trakt-page-body">'
    + (traktPageTab === 'conta' ? traktSettingsHtml() : traktRowsHtml(cache, traktPageTab))
    + '</div>';
  traktPageShell(el, 'Trakt',
    cfg.username ? 'Conectado como ' + cfg.username : 'Conectado neste perfil', body);
  el.querySelectorAll('[data-trakt-tab]').forEach(b => b.onclick = () => {
    traktPageTab = b.dataset.traktTab; renderTraktPage(el);
  });
  el.querySelectorAll('.hscroll').forEach(bindHScroll);
  bindCards(el);
  if (traktPageTab === 'conta') bindTraktSettings(el, () => renderTraktPage(el));
  maybeTraktRefresh(el, renderTraktPage);
}
function watchlistVisible(cache) {
  const q = watchlistState.q.trim().toLowerCase();
  let items = (cache.watchlist || []).filter(it =>
    (watchlistState.filter === 'all' || it.type === watchlistState.filter)
    && (!q || it.title.toLowerCase().includes(q)));
  const by = {
    recent: (a,b) => (b.at||0)-(a.at||0),
    title: (a,b) => a.title.localeCompare(b.title, 'pt-BR'),
    year: (a,b) => Number(b.year||0)-Number(a.year||0),
    rating: (a,b) => (b.rating||0)-(a.rating||0),
  };
  return items.sort(by[watchlistState.sort] || by.recent);
}
async function watchlistMutate(it, watched) {
  const payload = F.traktSyncPayload(it);
  if (!payload) { toast('Não consegui identificar este título.'); return; }
  const cache = traktCache();
  cache.watchlist = cache.watchlist.filter(x => !(x.type === it.type && x.id === it.id));
  if (watched) cache.history = [Object.assign({}, it, { at: Date.now() })].concat(cache.history);
  saveTraktCache(cache);
  const pendingKey = traktPendingKey();
  if (watched) traktQueuePending('historyAdd', payload);
  traktQueuePending('watchlistRemove', payload);
  try {
    if (watched) {
      await traktFetch('historyAdd', {}, payload);
      traktDropPending('historyAdd', payload, pendingKey);
    }
    await traktFetch('watchlistRemove', {}, payload);
    traktDropPending('watchlistRemove', payload,
      pendingKey);
    toast(watched ? 'Marcado como assistido e sincronizado.'
      : 'Removido da Watchlist e sincronizado.');
  } catch (e) {
    toast('Salvo aqui; sincroniza com o Trakt quando der.');
  }
}
function renderWatchlistPage(el) {
  if (kidsActive() || !traktReadyNow()) {
    traktPageShell(el, 'Watchlist', 'O que você quer assistir depois.', kidsActive() ? '<p class="muted">Indisponível no perfil infantil.</p>' : traktConnectHtml(), true);
    bindTraktConnect(el); return;
  }
  const cache = traktCache();
  const items = watchlistVisible(cache);
  items.forEach(raw => { const it = ptPrepare(Object.assign({}, raw)); itemByKey[it.type + '|' + it.id] = it; });
  const chip = (group, val, label) => '<button class="chip'
    + (watchlistState[group] === val ? ' on' : '') + '" data-wl-' + group + '="' + val + '">' + label + '</button>';
  const body = '<div class="wl-tools"><input id="wl-q" type="search" placeholder="Buscar na Watchlist…" value="' + esc(watchlistState.q) + '" aria-label="Buscar na Watchlist">'
    + '<div class="chips">' + chip('filter','all','Tudo') + chip('filter','movie','Filmes') + chip('filter','series','Séries') + '</div>'
    + '<label class="wl-sort">Ordenar <select id="wl-sort">'
    + [['recent','Mais recentes'],['title','Nome'],['year','Ano'],['rating','Nota']].map(o =>
        '<option value="' + o[0] + '"' + (watchlistState.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('')
    + '</select></label></div>'
    + '<p class="muted">' + items.length + (items.length === 1 ? ' título' : ' títulos') + '</p>'
    + (items.length ? '<div class="cine-grid">' + items.map(x => traktCardHtml(x, true)).join('') + '</div>'
      : '<p class="muted">Nada aqui com esse filtro.</p>');
  traktPageShell(el, 'Watchlist', 'Filmes e séries pra assistir depois.', body);
  const q = el.querySelector('#wl-q');
  if (q) q.oninput = () => { watchlistState.q = q.value; const pos = q.selectionStart;
    renderWatchlistPage(el); const n = el.querySelector('#wl-q');
    if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } };
  el.querySelectorAll('[data-wl-filter]').forEach(b => b.onclick = () => { watchlistState.filter = b.dataset.wlFilter; renderWatchlistPage(el); });
  const sort = el.querySelector('#wl-sort');
  if (sort) sort.onchange = () => { watchlistState.sort = sort.value; renderWatchlistPage(el); };
  bindCards(el);
  el.querySelectorAll('.card').forEach(c => {
    const it = itemByKey[c.dataset.type + '|' + c.dataset.id];
    if (!it) return;
    const rm = c.querySelector('[data-wl-remove]'), wt = c.querySelector('[data-wl-watched]');
    if (rm) rm.onclick = async e => { e.stopPropagation(); await watchlistMutate(it, false); renderWatchlistPage(el); };
    if (wt) wt.onclick = async e => { e.stopPropagation(); await watchlistMutate(it, true); renderWatchlistPage(el); };
  });
  maybeTraktRefresh(el, renderWatchlistPage);
}

/* Classe de rede pra saude adaptativa dos resolvers: so
   weak/slow/normal/fast, sem dado pessoal. */
function streamNetClass() {
  const conn = navigator.connection || {};
  return SR.netClass({ weak: weakNetOn(),
    effectiveType: conn.effectiveType,
    downlink: conn.downlink });
}
let musicPrewarmAt = 0;
/* Abrir Musica pre-aquece conexoes/visitorData no processo
   principal, fora do caminho do primeiro play. */
function prewarmMusicResolver() {
  const now = Date.now();
  if (now - musicPrewarmAt < 45000) return;
  musicPrewarmAt = now;
  try {
    if (window.lilhub.ytmPrewarm)
      window.lilhub.ytmPrewarm(streamNetClass())
        .catch(() => {});
  } catch (e) {}
}
async function renderMusic(el) {
  prewarmMusicResolver();
  const token = ++feedToken;
  const seqAtStart = musicViewSeq;
  musicFeedSongs = []; musicFeedSeen = new Set();
  musicSeedAt = daySeed('music-feed') % 7;
  musicData = null;
  el.innerHTML =
    '<div class="msearch-wrap"><div class="msearch">'
    + icon('search')
    + '<input id="music-q" type="text" autocomplete="off" '
    + 'placeholder="Buscar música, artista, álbum ou playlist…">'
    + '<kbd>Ctrl K</kbd></div>'
    + '<div id="music-suggest" class="hidden"></div></div>'
    + '<h1 class="mgreet">' + esc(greeting()
      + (greetingName() ? ', ' + greetingName() : ''))
    + '</h1><p class="mgreet-sub">O que vamos ouvir hoje?</p>'
    + '<div class="chips mtabs">'
    + MUSIC_TABS.map(t => '<button class="chip mtab'
      + (t[0] === musicTab ? ' on' : '') + '" data-tab="' + t[0]
      + '">' + t[1] + '</button>').join('')
    + '</div><div id="music-out">'
    + '<div class="mgrid mskel">'
    + '<div class="mskel-card"></div>'.repeat(12)
    + '</div><div class="loading">Carregando suas músicas…</div></div>';
  bindMusicSearch();
  el.querySelectorAll('.mtab').forEach(b => {
    b.onclick = () => { musicTab = b.dataset.tab; drawMusicTab(); };
  });
  const liked = likedSongs();
  const recent = historySongs().slice(0, 20);
  recent.forEach(s => musicFeedSeen.add(s.id));
  liked.slice(0, 24).forEach(s => musicFeedSeen.add(s.id));
  let forYou = [], because = [], topArtist = '', dailyRows = [];
  let playlistsForYou = [];
  const tasteNow = activeTaste();
  const topArtists = R.topKeys(tasteNow.artists, 5);
  const topTerms = R.topKeys(tasteNow.terms, 4);
  const cold = !liked.length && !recent.length
    && !topArtists.length && !topTerms.length;
  // O que o topo da home mostrou no dia anterior nao repete hoje
  // (so neste aparelho: chave pc_ nao vai pra conta).
  const homeSeen = P.getJson('pc_music_home_seen', {});
  const prevIds = homeSeen && homeSeen.date !== dayKey()
    && Array.isArray(homeSeen.ids) ? homeSeen.ids : [];
  const playlistsPromise = loadPlaylistsForYou({
    topArtists, topTerms }).catch(() => []);
  try {
    const forYouSeen = new Set(musicFeedSeen);
    prevIds.forEach(id => forYouSeen.add(id));
    forYou = await musicForYou(20, forYouSeen);
    if (view !== 'music' || token !== feedToken) return;
    forYou.forEach(s => musicFeedSeen.add(s.id));
    // 'Porque voce ouve' gira entre os 3 artistas favoritos.
    const becausePool = topArtists.slice(0, 3);
    topArtist = becausePool.length
      ? becausePool[daySeed('because-artist') % becausePool.length]
      : '';
    if (!topArtist) {
      const counts = {};
      liked.concat(recent).forEach(x => {
        const n = R.cleanArtist(x.artist);
        if (n) counts[n] = (counts[n] || 0) + 1;
      });
      topArtist = Object.keys(counts)
        .sort((a, b) => counts[b] - counts[a])[0] || '';
    }
    const dailyPromise = loadDailyMusicRows({
      cold, topArtists, topTerms, becauseArtist: topArtist })
      .catch(() => []);
    if (topArtist) {
      const seed = musicSeeds().find(s =>
        norm(R.cleanArtist(s.artist)) === norm(topArtist));
      if (seed) {
        because = R.rankSongs(await radioOf(seed), activeTaste(),
          { seen: musicFeedSeen, limit: 14 });
        because.forEach(s => musicFeedSeen.add(s.id));
      }
    }
    dailyRows = await dailyPromise;
    dailyRows.forEach(r => {
      if (r.songs) {
        r.songs = r.songs.filter(x => !musicFeedSeen.has(x.id));
        r.songs.forEach(x => musicFeedSeen.add(x.id));
      }
    });
    dailyRows = dailyRows.filter(r =>
      (r.songs && r.songs.length) || (r.albums && r.albums.length));
    playlistsForYou = await playlistsPromise;
  } catch (e) {
    playlistsForYou = await playlistsPromise.catch(() => []);
  }
  if (view !== 'music' || token !== feedToken) return;
  if (!homeSeen || homeSeen.date !== dayKey())
    P.set('pc_music_home_seen', { date: dayKey(),
      ids: forYou.concat(because).map(x => x.id).slice(0, 40) });
  musicData = { liked, recent, forYou, because, topArtist,
    dailyRows, cold, pls: playlists(), playlistsForYou };
  /* Abriu pagina de artista/album enquanto carregava: nao
     desenha a home por cima dela. */
  if (musicViewSeq !== seqAtStart) return;
  if (!forYou.length && !recent.length && !liked.length
      && !playlistsForYou.length
      && !Object.keys(musicData.pls).length) {
    const out = $('#music-out');
    if (out) {
      out.innerHTML = '<div class="mempty"><b>Não carregou agora</b>'
        + '<p>Confira a internet e tente de novo. Suas curtidas e '
        + 'playlists continuam salvas.</p>'
        + '<button class="btn green" id="m-retry">Tentar de novo</button>'
        + '</div>';
      $('#m-retry').onclick = () => renderMusic($('#view'));
    }
    return;
  }
  drawMusicTab();
}
function bindMusicSearch() {
  const input = $('#music-q'), box = $('#music-suggest');
  if (!input || !box) return;
  let timer = 0, seq = 0;
  const hide = () => {
    seq++; clearTimeout(timer);
    box.classList.add('hidden'); box.innerHTML = '';
  };
  const show = async q => {
    const my = ++seq;
    if (!q || q.length < 2) { hide(); return; }
    const local = MUSIC_GENRES.map(g => g[0])
      .concat(musicData ? musicArtists(musicData).map(a => a.name) : [],
        recentSearches())
      .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
    let remote = [];
    try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
    if (my !== seq || document.activeElement !== input) return;
    const seen = new Set();
    const all = local.concat(remote || []).filter(x => {
      const k = norm(x);
      if (!k || seen.has(k) || k === norm(q)) return false;
      seen.add(k); return true;
    }).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x => {
      const starts = norm(x).startsWith(norm(q));
      const label = starts
        ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
          + '</b>'
        : esc(x);
      return '<div data-q="' + esc(x) + '">' + icon('search')
        + '<span>' + label + '</span></div>';
    }).join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => {
        input.value = d.dataset.q;
        hide();
        saveRecentSearch(d.dataset.q);
        musicInto(d.dataset.q);
      };
    });
  };
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => show(input.value.trim()), 180);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      const q = input.value.trim();
      if (!q) return;
      hide();
      saveRecentSearch(q);
      musicInto(q);
    } else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function loadMoreMusic(token) {
  if (musicFeedLoading || view !== 'music'
      || token !== feedToken) return;
  const feed = $('#music-feed'), sentinel = $('#music-more');
  if (!feed || !sentinel) return;
  musicFeedLoading = true;
  sentinel.textContent = 'Buscando descobertas…';
  try {
    const seeds = musicSeeds();
    const taste = activeTaste();
    let pool = [];
    if (seeds.length) {
      const picks = [0, 1].map(i =>
        seeds[(musicSeedAt + i * 3) % seeds.length]);
      musicSeedAt += 2;
      pool = (await Promise.all(picks.map(radioOf))).flat();
    }
    if (pool.length < 10) {
      const terms = R.topKeys(taste.terms, 4);
      const q = terms[musicSeedAt % Math.max(1, terms.length)]
        || 'hits brasil';
      pool = pool.concat(await musicSearch(q + ' oficial'));
    }
    if (view !== 'music' || token !== feedToken) return;
    const ranked = R.rankSongs(pool, taste,
      { seen: musicFeedSeen, limit: 18 });
    if (!ranked.length) {
      sentinel.textContent = 'Continue rolando pra descobrir mais';
      return;
    }
    ranked.forEach(s => musicFeedSeen.add(s.id));
    const at = musicFeedSongs.length;
    musicFeedSongs = musicFeedSongs.concat(ranked);
    const liveFeed = $('#music-feed');
    if (liveFeed) {
      liveFeed.insertAdjacentHTML('beforeend',
        ranked.map((s, i) => songCard(s, at + i)).join(''));
      bindSongCards(liveFeed, musicFeedSongs);
    }
    const liveSentinel = $('#music-more');
    if (liveSentinel)
      liveSentinel.textContent = 'Continue rolando pra descobrir mais';
  } catch (e) {
    const s2 = $('#music-more');
    if (s2) s2.textContent = 'Não carregou agora. Continue rolando pra tentar de novo.';
  } finally {
    musicFeedLoading = false;
    if (musicFeedCheck) setTimeout(musicFeedCheck, 750);
  }
}
/* Casamento exato manda na busca: album com nome exato no topo
   como melhor resultado, depois artista exato, depois musicas.
   Sem exato, vale a ordem por gosto/relevancia de sempre. */
function queryMatchScore(name, qn) {
  const n = norm(name);
  if (!n || !qn) return 0;
  if (n === qn) return 100;
  if (n.startsWith(qn + ' ')) return 70;
  if (qn.startsWith(n + ' ')) return 65;
  if (n.includes(qn)) return 45;
  if (qn.includes(n)) return 40;
  const words = qn.split(' ').filter(w => w.length > 2);
  const hits = words.filter(w => n.includes(w)).length;
  return words.length ? hits / words.length * 25 : 0;
}
function albumArtistName(a) {
  return F.albumArtistOf(a);
}
function albumQueryScore(a, q, songs) {
  return F.albumSearchScore(a, q, 0, songs || []);
}
function sortAlbumsForQuery(albums, q, songs) {
  return F.sortAlbumsForSearch(albums, q, songs || []);
}
function exactAlbumForQuery(albums, q, songs) {
  return F.exactAlbumForSearch(albums, q, songs || []);
}
function songQueryScore(song, q) {
  const qn = norm(q);
  const artist = R.cleanArtist(song.artist);
  let score = queryMatchScore(song.title, qn);
  if (song.album)
    score = Math.max(score, queryMatchScore(song.album, qn) * 0.85);
  if (artist)
    score = Math.max(score, queryMatchScore(artist, qn) * 0.7);
  if (norm(song.title + ' ' + artist) === qn
      || norm(artist + ' ' + song.title) === qn) score = 110;
  return score;
}
function sortSongsForQuery(songs, q) {
  return (songs || []).map((song, i) => ({
      song, i, score: songQueryScore(song, q) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(x => x.song);
}
function artistHitForQuery(songs, q) {
  const qn = norm(q);
  const exact = (songs || []).filter(x =>
    norm(R.cleanArtist(x.artist)) === qn);
  return exact.find(x => x.artistId) || exact[0] || null;
}
/* Album das proprias faixas achadas entra se a busca de albuns
   nao trouxe (sem duplicar browseId). */
function mergeSongAlbums(albums, songs) {
  const out = (albums || []).slice();
  const seen = new Set(out.map(a => a.browseId));
  (songs || []).forEach(song => {
    if (song.albumId && song.album && !seen.has(song.albumId)) {
      seen.add(song.albumId);
      out.push({ title: song.album,
        subtitle: 'Álbum • ' + R.cleanArtist(song.artist),
        image: songImage(song), browseId: song.albumId,
        params: '', kind: 'album', type: 'Álbum',
        artist: R.cleanArtist(song.artist),
        artistId: song.artistId || '', year: '' });
    }
  });
  return out;
}
async function musicInto(q, autoplay) {
  const sug = $('#music-suggest');
  if (sug) { sug.classList.add('hidden'); sug.innerHTML = ''; }
  hideSuggest();
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  const gen = window.Account.generation();
  const profileId = activeProfileId();
  const input = $('#music-q');
  if (input && input.value !== q) input.value = q;
  out.innerHTML = '<div class="loading">Buscando “' + esc(q)
    + '”…</div>';
  let songs = [], albums = [], playlistsFound = [];
  try {
    const found = await runLimited([
      () => musicSearch(q).catch(() => []),
      () => window.lilhub.ytmAlbums(q, 40).catch(() => []),
      () => window.lilhub.ytmPlaylists(q, 20).catch(() => []),
    ], weakNet().searchConcurrency);
    songs = sortSongsForQuery(
      R.rankSongs(found[0] || [], activeTaste(),
        { limit: 30 }), q);
    albums = found[1] || [];
    playlistsFound = found[2] || [];
  } catch (e) {}
  albums = sortAlbumsForQuery(
    mergeSongAlbums(albums, songs), q, songs).slice(0, 24);
  playlistsFound = F.dedupeYtmPlaylists(playlistsFound,
    albums.map(a => a.browseId), 12)
    .filter(it => F.kidsPlaylistAllowed(
      it, activeProfileSafe()));
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out')
      || gen !== window.Account.generation()
      || profileId !== activeProfileId())
    return;
  if (autoplay && songs.length) playQueue(songs, 0, 'context');
  const renderSearch = () => {
    musicViewSeq++;
    /* Melhor resultado: album exato primeiro, artista exato
       depois, musicas em seguida. */
    const bestAlbum = exactAlbumForQuery(albums, q, songs);
    const restAlbums = bestAlbum
      ? albums.filter(a => a !== bestAlbum) : albums;
    const artistHit = artistHitForQuery(songs, q);
    const out2 = $('#music-out');
    if (!out2) return;
    out2.innerHTML = '<button class="mback" id="m-back">'
      + icon('back') + ' Voltar</button>'
      + (bestAlbum
        ? '<button class="artist-hit" id="m-album-open">'
          + (bestAlbum.image
            ? '<img loading="lazy" decoding="async" style="border-radius:8px" src="'
              + esc(F.coverPick(bestAlbum.image, 544)) + '" alt="">' : '')
          + '<span><b>' + esc(bestAlbum.title) + '</b>'
          + '<small>Melhor resultado · '
          + esc(bestAlbum.subtitle
            || ('Álbum · ' + albumArtistName(bestAlbum)))
          + '</small></span>' + icon('fwd') + '</button>' : '')
      + (artistHit
        ? '<button class="artist-hit" id="m-artist-open">'
          + '<img loading="lazy" decoding="async" src="' + esc(songImage(artistHit, 544)) + '" alt="">'
          + '<span><b>' + esc(R.cleanArtist(artistHit.artist))
          + '</b><small>Artista · ver página com álbuns, '
          + 'populares e história</small></span>'
          + icon('fwd') + '</button>' : '')
      + (restAlbums.length
        ? musicSection('Álbuns', '<div class="mrow" id="m-albums">'
          + restAlbums.map((a, i) => browseCard(a, i)).join('')
          + '</div>') : '')
      + (playlistsFound.length
        ? musicSection('Playlists',
            '<div class="mrow" id="m-playlists">'
            + playlistsFound.map((it, i) =>
                browseCard(it, i)).join('') + '</div>')
        : '')
      + '<div class="msec-head"><h2 class="sec">'
      + esc(albums.length ? 'Músicas' : q) + '</h2>'
      + (songs.length
        ? '<button class="btn green" id="m-search-play">'
          + icon('play') + ' Tocar</button>' : '')
      + '</div>'
      + (songs.length ? songGridCards(songs, 'm-search-grid')
        : playlistsFound.length || albums.length ? ''
        : '<div class="mempty"><b>Nada encontrado para “' + esc(q)
          + '”</b><p>Tente outro nome de música, artista, '
          + 'álbum ou playlist.</p>'
          + '<button class="btn green" id="m-search-retry">'
          + 'Tentar de novo</button></div>');
    $('#m-back').onclick = () => drawMusicTab();
    const ab = $('#m-album-open');
    if (ab && bestAlbum) ab.onclick = () =>
      openBrowseCollection(bestAlbum, false, renderSearch);
    const ah = $('#m-artist-open');
    if (ah && artistHit) ah.onclick = () => openArtist(
      { name: R.cleanArtist(artistHit.artist),
        id: artistHit.artistId, image: songImage(artistHit) },
      { back: renderSearch });
    const pb = $('#m-search-play');
    if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
    const rb = $('#m-search-retry');
    if (rb) rb.onclick = () => musicInto(q, autoplay);
    bindBrowseCards($('#m-albums'), restAlbums, renderSearch);
    bindBrowseCards($('#m-playlists'), playlistsFound,
      renderSearch);
    bindSongCards($('#m-search-grid'), songs);
    $('#view').scrollTop = 0;
  };
  renderSearch();
}

/* ---------- pagina de artista (estilo Spotify) ---------- */
let artistRadio = null; // {name, id}: fila so com musicas dele
function musicHome() {
  if (musicData) drawMusicTab();
  else if (view === 'music') renderMusic($('#view'));
}
function artistMatch(song, name, id) {
  if (!song) return false;
  if (id && song.artistId && song.artistId === id) return true;
  const target = norm(name);
  if (!target) return false;
  return String(song.artist || '')
    .split(/,|&|\s+e\s+|\s+(?:feat\.?|ft\.?|with)\s+/i)
    .some(part => norm(R.cleanArtist(part)) === target);
}
const followedArtists = () => {
  const list = P.getJson('followed_artists', []);
  return Array.isArray(list) ? list : [];
};
const isFollowingArtist = (id, name) => followedArtists().some(a =>
  (id && a.id === id) || norm(a.name) === norm(name));
function toggleFollowArtist(page) {
  const list = followedArtists();
  const at = list.findIndex(a => (page.id && a.id === page.id)
    || norm(a.name) === norm(page.name));
  if (at >= 0) list.splice(at, 1);
  else list.push({ id: page.id || '', name: page.name,
    image: page.image || '' });
  P.set('followed_artists', list); // sincroniza generico (key_at)
  return at < 0;
}
function trackRow(s, i, showPlays) {
  const playing = currentSong() && currentSong().id === s.id;
  return '<div class="song track' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '">'
    + '<span class="track-n">' + (i + 1) + '</span>'
    + '<img loading="lazy" decoding="async" src="'
    + esc(songImage(s, 226)) + '"' + songCoverAttr(s, 226)
    + ' alt=""><div class="track-main">'
    + '<div class="st">' + esc(s.title) + '</div>'
    + '<div class="sa">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div></div>'
    + (showPlays && s.plays
      ? '<div class="track-plays">' + esc(s.plays) + '</div>' : '')
    + '<div class="acts">'
    + '<button data-act="like" class="' + (isLiked(s) ? 'on' : '')
    + '" title="Curtir">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '</button>'
    + '<button data-act="menu" title="Mais opções">'
    + icon('queue') + '</button></div>'
    + '<div class="dur">' + (s.duration ? fmtT(s.duration) : '')
    + '</div></div>';
}
function browseCard(item, i) {
  const round = item.kind === 'artist';
  return '<article class="mcard bcard" data-bi="' + i + '">'
    + '<div class="mcov-wrap' + (round ? ' round' : '') + '">'
    + (item.image
      ? '<div class="mcov' + (round ? ' round' : '')
        + '"><img loading="lazy" decoding="async" src="'
        + esc(F.coverPick(item.image, 544)) + '" alt=""></div>'
      : '<div class="mcov grad' + (round ? ' round' : '')
        + '" style="background:linear-gradient(140deg,'
        + gradFor(item.title) + ',#0b0b10)">'
        + '<span class="mcov-ico">' + icon(round ? 'mic' : 'note')
        + '</span></div>')
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(item.title) + '">'
    + esc(item.title) + '</div><div class="ma">'
    + esc(item.subtitle || (round ? 'Artista' : '')) + '</div></article>';
}
function bindBrowseCards(root, items, backFn) {
  if (!root) return;
  root.querySelectorAll('.bcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const item = items[Number(card.dataset.bi)];
    if (!item) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      const play = !!(act && act.dataset.act === 'play');
      /* Voltar cai onde a pessoa estava (tela + fileira),
         nao no topo da home/busca. */
      const viewEl = $('#view');
      const top = viewEl ? viewEl.scrollTop : 0;
      const left = root.scrollLeft || 0;
      const rootId = root.id || '';
      const back = backFn ? () => {
        backFn();
        requestAnimationFrame(() => {
          const v = $('#view');
          if (v) v.scrollTop = top;
          const row = rootId && document.getElementById(rootId);
          if (row) row.scrollLeft = left;
        });
      } : backFn;
      if (item.kind === 'artist')
        openArtist({ name: item.title, id: item.browseId,
          image: item.image }, { autoplay: play, back });
      else openBrowseCollection(item, play, back);
    };
  });
}
function artistSection(title, inner, moreKey) {
  if (!inner) return '';
  return '<section class="msec"><div class="msec-head">'
    + '<h2 class="sec">' + esc(title) + '</h2>'
    + (moreKey ? '<button class="mmore" data-disc="' + moreKey
      + '">Mostrar tudo</button>' : '')
    + '</div>' + inner + '</section>';
}
async function playArtistRadio(page) {
  toast('Montando a rádio de ' + page.name + '…');
  let pool = (page.top || []).slice();
  try {
    const found = await Promise.all([
      musicSearch(page.name), musicSearch(page.name + ' oficial')]);
    pool = pool.concat(found.flat()
      .filter(s => artistMatch(s, page.name, page.id)));
  } catch (e) {}
  const seen = new Set(), songs = [];
  pool.forEach(s => {
    if (s && s.id && !seen.has(s.id)) { seen.add(s.id); songs.push(s); }
  });
  if (!songs.length) { toast('Não achei músicas dele agora.'); return; }
  artistRadio = { name: page.name, id: page.id || '' };
  playQueue(songs, 0, 'artist');
  toast('Rádio de ' + page.name + ': só músicas dele.');
}
function renderArtistPage(page, backFn) {
  const out = $('#music-out');
  if (!out) return;
  const back = backFn || musicHome;
  const childBack = () => renderArtistPage(page, back);
  const following = isFollowingArtist(page.id, page.name);
  const meta = [page.subs ? page.subs + ' inscritos' : '',
    page.views || ''].filter(Boolean).join(' · ');
  let html = '<button class="mback" id="m-back">' + icon('back')
    + ' Voltar</button>'
    + '<div class="artist-hero" id="ar-hero">'
    + '<div class="artist-hero-info"><div class="mcoll-kind">'
    + 'Artista</div><h1>' + esc(page.name) + '</h1>'
    + (meta ? '<p>' + esc(meta) + '</p>' : '')
    + '</div></div>'
    + '<div class="artist-actions">'
    + (page.top.length
      ? '<button class="btn green" id="ar-play">' + icon('play')
        + ' Tocar</button>'
        + '<button class="btn" id="ar-radio">' + icon('layers')
        + ' Rádio do artista</button>' : '')
    + '<button class="btn' + (following ? ' following' : '')
    + '" id="ar-follow">' + icon(following ? 'check' : 'plus')
    + (following ? ' Seguindo' : ' Seguir') + '</button></div>';
  if (page.top.length)
    html += artistSection('Populares',
      '<div class="track-list" id="ar-top">'
      + page.top.map((s, i) => trackRow(s, i, true)).join('')
      + '</div>');
  const shelf = (key, title, items, more) => {
    if (!items.length) return '';
    return artistSection(title,
      '<div class="mrow" id="ar-' + key + '">'
      + items.map((it, i) => browseCard(it, i)).join('') + '</div>',
      more ? key : '');
  };
  html += shelf('albums', 'Álbuns', page.albums, page.albumsMore);
  html += shelf('singles', 'Singles e EPs', page.singles,
    page.singlesMore);
  html += shelf('playlists', 'Playlists com ' + page.name,
    page.playlists, null);
  html += shelf('related', 'Os fãs também gostam', page.related,
    null);
  if (page.about)
    html += artistSection('Sobre',
      '<div class="artist-about">'
      + page.about.split(/\n+/).filter(Boolean)
        .map(p => '<p>' + esc(p) + '</p>').join('')
      + (page.views ? '<p class="muted">' + esc(page.views)
        + '</p>' : '')
      + '</div>');
  if (!page.top.length && !page.albums.length
      && !page.singles.length && !page.playlists.length)
    html += '<div class="mempty"><b>Nada por aqui ainda</b>'
      + '<p>Não consegui carregar as músicas deste artista '
      + 'agora. Confira a internet e tente de novo.</p></div>';
  out.innerHTML = html;
  setCssBg($('#ar-hero'), F.coverPick(page.image, 1200),
    'linear-gradient(180deg,rgba(10,10,15,.25),'
    + 'rgba(10,10,15,.92))');
  $('#m-back').onclick = back;
  const pb = $('#ar-play');
  if (pb) pb.onclick = () => playQueue(page.top, 0, 'context');
  const rb = $('#ar-radio');
  if (rb) rb.onclick = () => playArtistRadio(page);
  const fb = $('#ar-follow');
  fb.onclick = () => {
    const now = toggleFollowArtist(page);
    fb.className = 'btn' + (now ? ' following' : '');
    fb.innerHTML = icon(now ? 'check' : 'plus')
      + (now ? ' Seguindo' : ' Seguir');
    toast(now ? 'Seguindo ' + page.name + '.'
      : 'Você deixou de seguir ' + page.name + '.');
  };
  bindSongs($('#ar-top'), page.top);
  bindBrowseCards($('#ar-albums'), page.albums, childBack);
  bindBrowseCards($('#ar-singles'), page.singles, childBack);
  bindBrowseCards($('#ar-playlists'), page.playlists, childBack);
  bindBrowseCards($('#ar-related'), page.related, childBack);
  out.querySelectorAll('[data-disc]').forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.disc;
      const more = key === 'albums' ? page.albumsMore
        : page.singlesMore;
      if (!more) return;
      btn.disabled = true;
      btn.textContent = 'Carregando…';
      let all = [];
      try {
        all = await window.lilhub.ytmDiscography(
          more.browseId, more.params);
      } catch (e) {}
      const row = $('#ar-' + key);
      if (!row || !all || !all.length) {
        btn.disabled = false;
        btn.textContent = 'Mostrar tudo';
        if (!all || !all.length)
          toast('Não carregou a discografia agora.');
        return;
      }
      if (key === 'albums') page.albums = all;
      else page.singles = all;
      page[key + 'More'] = null;
      row.innerHTML = all.map((it, i) => browseCard(it, i)).join('');
      bindBrowseCards(row, all, childBack);
      btn.remove();
    };
  });
  $('#view').scrollTop = 0;
}
async function openArtist(ref, opts) {
  opts = opts || {};
  const name = R.cleanArtist(ref && ref.name || '');
  if (!name && !(ref && ref.id)) return;
  if (view !== 'music') setView('music');
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando '
    + esc(name || 'artista') + '…</div>';
  let id = (ref && ref.id) || '';
  let found = [];
  if (!id) {
    try { found = await musicSearch(name); } catch (e) {}
    const hit = found.find(s => s.artistId
      && artistMatch(s, name, ''))
      || found.find(s => s.artistId);
    if (hit) id = hit.artistId;
  }
  let page = null;
  if (id) {
    try { page = await window.lilhub.ytmArtist(id); } catch (e) {}
  }
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (!page || (!page.top.length && !page.albums.length)) {
    /* Sem pagina do YouTube Music: monta com a busca, nunca
       pagina vazia. */
    if (!found.length) {
      try { found = await musicSearch(name); } catch (e) {}
    }
    if (seq !== musicViewSeq || view !== 'music') return;
    const mine = found.filter(s => artistMatch(s, name, id));
    const top = (mine.length ? mine : found).slice(0, 10);
    page = { id, name: name || (top[0] && top[0].artist) || 'Artista',
      image: (ref && ref.image) || (top[0] && songImage(top[0]))
        || '', subs: '', views: '', about: '', top,
      albums: [], albumsMore: null, singles: [], singlesMore: null,
      playlists: [], related: [] };
  }
  if (!page.image && ref && ref.image) page.image = ref.image;
  if (opts.autoplay && page.top.length)
    playQueue(page.top, 0, 'context');
  renderArtistPage(page, opts.back);
}
const fmtTotal = sec => {
  sec = Math.round(sec || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round(sec % 3600 / 60);
  return h ? h + ' h ' + m + ' min' : m + ' min';
};
/* Pagina completa do album/playlist (estilo Spotify): capa
   grande, artista clicavel, ano/faixas/duracao, Tocar,
   Aleatorio, Salvar (pref existente), faixas numeradas na
   ordem, descricao e prateleira relacionada. Tocar passa
   por playQueue: download local do perfil entra primeiro. */
function renderCollectionPage(page, item, backFn) {
  const out = $('#music-out');
  if (!out) return;
  const back = backFn || musicHome;
  const childBack = () => renderCollectionPage(page, item, back);
  const profile = activeProfileSafe();
  const kids = !!(profile && profile.kids);
  const rawSongs = (page && page.songs) || [];
  /* Infantil: so faixa com sinal seguro entra na pagina e
     na fila; o resto nem aparece. */
  const songs = kids ? rawSongs.filter(x =>
    F.kidsMusicAllowed(x, profile)) : rawSongs;
  const title = (page && page.title) || item.title;
  const isAlbum = item.kind === 'album'
    || String(item.browseId || '').startsWith('MPRE');
  const isPlaylist = item.kind === 'playlist'
    || String(item.browseId || '').startsWith('VL');
  const kind = (page && page.type)
    || (isAlbum ? 'Álbum' : 'Playlist');
  const artist = (page && page.artist) || item.artist || '';
  const artistId = (page && page.artistId) || item.artistId || '';
  const year = (page && page.year) || item.year || '';
  const total = (page && page.totalDuration)
    || songs.reduce((sum, x) => sum + (x.duration || 0), 0);
  const meta = [year,
    songs.length ? songs.length
      + (songs.length === 1 ? ' faixa' : ' faixas') : '',
    fmtTotal(total)].filter(Boolean).join(' · ');
  const saved = isPlaylist
    ? isSavedPlaylist(item.browseId)
    : isSavedAlbum(item.browseId);
  let html = '<button class="mback" id="m-back">' + icon('back')
    + ' Voltar</button>'
    + '<div class="mcoll-head album-head">'
    + '<div class="mcov big">'
    + ((page && page.image) || item.image
      ? '<img decoding="async" src="' + esc(F.coverPick((page && page.image) || item.image, 816))
        + '" alt="">' : '')
    + '</div><div class="mcoll-info"><div class="mcoll-kind">'
    + esc(kind) + '</div><h1>' + esc(title) + '</h1>'
    + (artist
      ? '<p class="album-artist">'
        + (page && page.artistImage
          ? '<img loading="lazy" decoding="async" src="' + esc(F.coverPick(page.artistImage, 226)) + '" alt="">' : '')
        + '<button class="album-artist-name" id="m-album-artist">'
        + esc(artist) + '</button>'
        + (meta ? '<span> · ' + esc(meta) + '</span>' : '')
        + '</p>'
      : (meta ? '<p class="muted">' + esc(meta) + '</p>' : ''))
    + ((page && page.detail) && !meta
      ? '<p class="muted">' + esc(page.detail) + '</p>' : '')
    + '<div class="artist-actions album-actions">'
    + (songs.length
      ? '<button class="btn green" id="m-coll-play">'
        + icon('play') + ' Tocar</button>'
        + '<button class="btn" id="m-coll-shuffle">'
        + icon('shuffle') + ' Aleatório</button>' : '')
    + ((isAlbum || (isPlaylist && !kids))
      ? '<button class="btn' + (saved ? ' following' : '')
        + '" id="m-album-save">' + icon(saved ? 'check' : 'plus')
        + (saved ? (isPlaylist ? ' Salva' : ' Salvo')
          : ' Salvar ' + (isPlaylist ? 'playlist' : 'álbum'))
        + '</button>' : '')
    + '</div></div></div>'
    + (songs.length
      ? '<div class="track-list" id="m-coll-tracks">'
        + songs.map((x, i) => trackRow(x, i, false)).join('')
        + '</div>'
      : kids && rawSongs.length
        ? '<div class="mempty"><b>Nada liberado aqui</b>'
          + '<p>As músicas desta lista não têm sinal seguro '
          + 'pro perfil infantil.</p></div>'
        : '<div class="mempty"><b>Não carregou agora</b>'
          + '<p>Confira a internet e tente abrir de novo.</p></div>');
  if (page && page.description)
    html += artistSection('Sobre este ' + kind.toLowerCase(),
      '<div class="artist-about">'
      + page.description.split(/\n+/).filter(Boolean)
        .map(t => '<p>' + esc(t) + '</p>').join('') + '</div>');
  const related = ((page && page.related) || [])
    .map(shelf => ({ title: shelf.title,
      items: (shelf.items || []).filter(it => !kids
        || (it.kind === 'playlist'
          && F.kidsPlaylistAllowed(it, profile))) }))
    .filter(shelf => shelf.items.length);
  related.forEach((shelf, i) => {
    html += artistSection(shelf.title,
      '<div class="mrow" id="m-related-' + i + '">'
      + shelf.items.map((it, j) => browseCard(it, j)).join('')
      + '</div>');
  });
  out.innerHTML = html;
  $('#m-back').onclick = back;
  const ab = $('#m-album-artist');
  if (ab) ab.onclick = () => openArtist(
    { name: artist, id: artistId,
      image: (page && page.artistImage) || '' },
    { back: childBack });
  const pb = $('#m-coll-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
  const sb = $('#m-coll-shuffle');
  if (sb) sb.onclick = () => {
    const shuffled = songs.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playQueue(shuffled, 0, 'context');
    toast('Tocando ' + title + ' no aleatório.');
  };
  const saveBtn = $('#m-album-save');
  if (saveBtn) saveBtn.onclick = () => {
    const now = toggleSaveCollection({
      browseId: item.browseId, title,
      subtitle: isPlaylist
        ? (item.subtitle || 'Playlist')
        : [kind, artist, year].filter(Boolean).join(' • '),
      image: F.castSafeImage(
        (page && page.image) || item.image || ''),
      kind: isPlaylist ? 'playlist' : 'album',
      artist, artistId, year, type: kind,
      count: item.count || '' });
    saveBtn.className = 'btn' + (now ? ' following' : '');
    saveBtn.innerHTML = icon(now ? 'check' : 'plus')
      + (now ? (isPlaylist ? ' Salva' : ' Salvo')
        : ' Salvar ' + (isPlaylist ? 'playlist' : 'álbum'));
    toast(now
      ? (isPlaylist ? 'Playlist salva na aba Playlists.'
        : 'Álbum salvo na aba Álbuns.')
      : (isPlaylist ? 'Playlist removida das salvas.'
        : 'Álbum removido dos salvos.'));
  };
  bindSongs($('#m-coll-tracks'), songs);
  related.forEach((shelf, i) =>
    bindBrowseCards($('#m-related-' + i), shelf.items, childBack));
  $('#view').scrollTop = 0;
}
async function openBrowseCollection(item, autoplay, backFn) {
  const profile = activeProfileSafe();
  if (profile && profile.kids
      && (item.kind === 'playlist'
        || String(item.browseId || '').startsWith('VL'))
      && !F.kidsPlaylistAllowed(item, profile)) {
    kidsBlock(); return;
  }
  if (view !== 'music') setView('music');
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  const gen = window.Account.generation();
  const profileId = activeProfileId();
  out.innerHTML = '<div class="loading">Carregando “'
    + esc(item.title) + '”…</div>';
  let page = null;
  try {
    page = await window.lilhub.ytmCollection(item.browseId);
  } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out')
      || gen !== window.Account.generation()
      || profileId !== activeProfileId())
    return;
  const rawSongs = (page && page.songs) || [];
  const songs = profile && profile.kids
    ? rawSongs.filter(x => F.kidsMusicAllowed(x, profile))
    : rawSongs;
  if (autoplay && songs.length) playQueue(songs, 0, 'context');
  renderCollectionPage(page, item, backFn);
}

/* Ver album: com albumId abre direto; sem ele (fila antiga,
   radio) resolve o album de verdade pela propria musica na
   busca -- nunca monta lista generica de outras musicas. */
const albumEnrichTried = new Set();
async function resolveSongAlbum(s) {
  if (!s || (s.album && s.albumId)) return !!(s && s.albumId);
  const norm = t => String(t || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  try {
    const hits = await window.lilhub.ytmSearch(
      R.cleanArtist(s.artist) + ' ' + s.title, 20)
      .catch(() => []);
    let match = (hits || []).find(h => h.id === s.id && h.albumId)
      || (hits || []).find(h => h.albumId
        && norm(h.title) === norm(s.title)
        && norm(h.artist).includes(norm(R.cleanArtist(s.artist))));
    if (match) {
      if (match.album) s.album = match.album;
      s.albumId = match.albumId;
      if (!s.artistId) s.artistId = match.artistId || '';
    } else if (s.album) {
      const albums = await window.lilhub.ytmAlbums(
        R.cleanArtist(s.artist) + ' ' + s.album, 20)
        .catch(() => []);
      const exact = (albums || []).filter(
        a => norm(a.title) === norm(s.album));
      const pick = exact.find(a => norm(a.subtitle || a.artist)
        .includes(norm(R.cleanArtist(s.artist)))) || exact[0];
      if (pick) s.albumId = pick.browseId;
    }
  } catch (e) {}
  if (s.album || s.albumId) {
    queue.forEach(q => {
      if (q.id !== s.id) return;
      if (s.album) q.album = s.album;
      if (s.albumId) q.albumId = s.albumId;
      if (!q.artistId && s.artistId) q.artistId = s.artistId;
    });
    saveQueueState();
  }
  return !!s.albumId;
}
/* Faixa de fila/radio as vezes chega sem album: o cartao
   nao pode chamar de Single. Resolve em segundo plano e
   redesenha so se ainda for a faixa atual. */
function enrichSongAlbum(s) {
  if (!s || !s.id || (s.album && s.albumId)
      || albumEnrichTried.has(s.id)) return;
  albumEnrichTried.add(s.id);
  const gen = window.Account.generation();
  const profileId = activeProfileId();
  resolveSongAlbum(s).then(ok => {
    if (!ok && !s.album) return;
    if (gen !== window.Account.generation()
        || profileId !== activeProfileId()) return;
    const cur = currentSong();
    if (cur && cur.id === s.id
        && !$('#nowplaying').classList.contains('hidden')) {
      npDrawnSig = '';
      drawNowPlaying();
    }
    updateMusicUi();
  }).catch(() => {});
}
async function openSongAlbum(s) {
  if (!s.albumId) toast('Abrindo álbum…');
  await resolveSongAlbum(s);
  if (!s.albumId) {
    toast('Não achei o álbum desta música.');
    return;
  }
  openBrowseCollection(
    { kind: 'album', browseId: s.albumId,
      title: s.album || 'Álbum',
      subtitle: 'Álbum • ' + R.cleanArtist(s.artist),
      image: songImage(s), artist: R.cleanArtist(s.artist),
      artistId: s.artistId || '' }, false, musicHome);
}
function songMenu(s) {
  openModal('<h1 style="text-align:left;font-size:21px">'
    + esc(s.title) + '</h1><p class="sub" style="text-align:left">'
    + esc(s.artist) + '</p><div class="choice-list">'
    + '<button class="choice" data-m="next">' + icon('next')
    + '<span>Tocar a seguir</span></button>'
    + '<button class="choice" data-m="queue">' + icon('plus')
    + '<span>Adicionar à fila</span></button>'
    + '<button class="choice" data-m="like">'
    + icon(isLiked(s) ? 'heartFill' : 'heart') + '<span>'
    + (isLiked(s) ? 'Remover das curtidas' : 'Curtir')
    + '</span></button>'
    + '<button class="choice" data-m="playlist">' + icon('queue')
    + '<span>Adicionar a playlist</span></button>'
    + '<button class="choice" data-m="radio">' + icon('layers')
    + '<span>Rádio desta música</span></button>'
    + '<button class="choice" data-m="artist">' + icon('mic')
    + '<span>Ver artista</span></button>'
    + '<button class="choice" data-m="album">' + icon('note')
    + '<span>Ver álbum' + (s.album ? ': ' + esc(s.album) : '')
    + '</span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>' + (downloadedEntry('music', s.id)
      ? 'Baixada' : 'Baixar para ouvir offline') + '</span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      const m = b.dataset.m;
      if (m === 'next' || m === 'queue') {
        const position = m === 'next' ? 'next' : 'end';
        const entry = Object.assign({}, s,
          { manualQueue: true, contextQueue: false,
            queueReason: '' });
        if (cnFollowerCommand('queueAdd',
            { song: window.LilData.songJson(entry),
              position }, {}, () => {
              const out = CN.applyQueueCommand(
                queue, queueAt,
                { type: 'queueAdd',
                  payload: { song: entry, position } });
              queue = out.queue;
              queueAt = out.index;
              queueChangedLocal();
            })) {
          toast(m === 'next' ? 'Vai tocar a seguir.'
            : 'Adicionada à fila.');
          return;
        }
        if (m === 'next') queue.splice(queueAt + 1, 0, entry);
        else queue.push(entry);
        queueChangedLocal();
        saveQueueState();
        if (cnIsActiveMe()) cnPublishSession({ force: true });
        toast(m === 'next' ? 'Vai tocar a seguir.'
          : 'Adicionada à fila.');
      } else if (m === 'like') toggleLike(s);
      else if (m === 'playlist') addToPlaylistDialog(s);
      else if (m === 'radio') playQueue([s], 0, 'radio');
      else if (m === 'artist') openArtist(
        { name: R.cleanArtist(s.artist), id: s.artistId || '',
          image: songImage(s) });
      else if (m === 'album') openSongAlbum(s);
      else if (m === 'share') sharePayload({
        kind: 'music', title: s.title, artist: s.artist,
        album: s.album });
      else if (m === 'collection')
        addToCollectionDialog({
          kind: 'music', id: s.id, title: s.title,
          subtitle: s.artist || '', artist: s.artist || '',
          album: s.album || '', image: songImage(s) });
      else if (m === 'download') downloadSong(s);
    };
  });
}
function addToPlaylistDialog(s, opts) {
  const o = opts || {};
  const pls = playlists();
  const names = Object.keys(pls);
  openModal((o.back ? npMenuBackHtml('Adicionar a playlist', s.title) : '')
    + '<h1 style="text-align:left;font-size:22px">'
    + 'Adicionar a playlist</h1><div class="choice-list">'
    + names.map(n => '<button class="choice" data-pl="'
      + esc(n) + '">' + icon('queue') + '<span>' + esc(n)
      + '<small>' + pls[n].length + ' músicas</small></span></button>')
      .join('')
    + '<button class="choice" data-pl="__new">' + icon('plus')
    + '<span>Nova playlist</span></button></div>',
    false, o.anchor ? { anchor: o.anchor,
      returnFocus: o.returnFocus } : undefined);
  if (o.back) bindNpMenuBack(o.back);
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      const name = b.dataset.pl;
      closeModal();
      if (name === '__new') {
        promptModal('Nova playlist', 'Nome da playlist', n => {
          const all = playlists();
          all[n] = [window.LilData.songJson(s)];
          P.set('playlists', all);
          toast('Adicionada a ' + n + '.');
        }, o.anchor ? { anchor: o.anchor,
          returnFocus: o.returnFocus,
          back: () => addToPlaylistDialog(s, o) } : undefined);
        return;
      }
      const all = playlists();
      if (!all[name].some(x => x.id === s.id))
        all[name].push(window.LilData.songJson(s));
      P.set('playlists', all);
      toast('Adicionada a ' + name + '.');
    };
  });
}

/* Fila: autoplay parecido com o que esta tocando (radio do
   YouTube Music da semente) + conhecida em minoria so se
   for parecida de verdade, infinita, nunca volta ao inicio
   sozinha. Gosto geral nao entra: sem segunda semente e
   sem conhecida de outro estilo (igual Spotify). */
const sessionPlayed = [];
let queueBusy = false;
async function fillQueue() {
  const gen = window.Account.generation();
  if (musicFollowerFresh()) return; // lider enche a fila
  /* Infinity desligado (comando do seguidor Android ou
     ajuste sincronizado): fila nao se enche sozinha. */
  if (!P.get('set_autoplay_radio', true)) return;
  const cur = currentSong();
  if (!cur || queueBusy || queue.length - queueAt > 14) return;
  /* Semente efetiva: a ultima manual/contexto a frente (o
     autoplay continua de onde o album/playlist/manual
     acabar), senao a musica atual. */
  let seed = cur;
  for (let i = queueAt + 1; i < queue.length; i++)
    if (queue[i].manualQueue || queue[i].contextQueue)
      seed = queue[i];
  queueBusy = true;
  try {
    /* Radio do artista: a fila infinita so traz musica dele
       (busca filtrada pelo artista, sem radio parecida). */
    if (artistRadio) {
      const terms = [artistRadio.name,
        artistRadio.name + ' oficial',
        artistRadio.name + ' feat'];
      const pool = (await Promise.all(
        terms.map(t => musicSearch(t).catch(() => [])))).flat()
        .filter(s => artistMatch(s, artistRadio.name,
          artistRadio.id));
      if (gen !== window.Account.generation()) return;
      const inQueue = new Set(queue.map(s => s.id));
      const titleSeen = new Set(queue.map(s => R.songTitleKey(s)));
      let added = 0;
      [false, true].forEach(allowPlayed => {
        pool.forEach(s => {
          if (added >= 20 || inQueue.has(s.id)
              || titleSeen.has(R.songTitleKey(s))
              || (!allowPlayed && sessionPlayed.includes(s.id)))
            return;
          inQueue.add(s.id);
          titleSeen.add(R.songTitleKey(s));
          queue.push(Object.assign({}, s,
            { manualQueue: false, contextQueue: false,
              queueReason: 'Mais de ' + artistRadio.name }));
          added++;
        });
      });
      if (added) { queueChangedLocal(); saveQueueState();
        drawSidePanel(); refreshQueueDrawer(); }
      return;
    }
    const taste = activeTaste();
    let radio = [];
    try {
      radio = await window.lilhub.ytmRadio(seed.id, seed.artist);
    } catch (e) {}
    if (gen !== window.Account.generation()) return;
    if (!radio.length) {
      const o = await getJson(INV + '/api/v1/videos/' + seed.id, 12000);
      if (gen !== window.Account.generation()) return;
      radio = ((o && o.recommendedVideos) || [])
        .filter(v => v.videoId && v.lengthSeconds > 30
          && v.lengthSeconds < 900)
        .map(v => ({ id: v.videoId, title: v.title || '',
          artist: (v.author || '').replace(/ - Topic$/, ''),
          album: '', albumId: '', artistId: '',
          image: 'https://i.ytimg.com/vi/' + v.videoId
            + '/hqdefault.jpg', enc: '',
          duration: v.lengthSeconds || 0, source: 'yt' }));
    }
    /* Sem segunda semente do gosto geral: a fila continua
       no estilo da semente, nao mistura o que ele ouve em
       outro momento. */
    // Conhecida em minoria: curtidas/playlists/historico so
    // entram se parecidas de verdade com a semente (mesmo
    // album/artista, ou artista do radio dela). Gosto alto
    // sozinho nao basta; entre as que passam, ele so
    // desempata (preserveOrder sobre a forca do vinculo).
    const knownPool = likedSongs().concat(
      Object.values(playlists()).flat(), historySongs());
    const knownReason = new Map();
    const knownCandidates = [];
    knownPool.forEach(s => {
      if (!s || !s.id || s.id === seed.id
          || sessionPlayed.includes(s.id)
          || knownReason.has(s.id)) return;
      const reason = R.queueKnownReason(s, seed, radio);
      if (!reason) return;
      knownReason.set(s.id, reason);
      knownCandidates.push(s);
    });
    const reasonRank = s => {
      const r = knownReason.get(s.id) || '';
      return r.startsWith('Do mesmo') ? 0
        : r.startsWith('Mais de') ? 1 : 2;
    };
    knownCandidates.sort((a, b) => reasonRank(a) - reasonRank(b));
    const knownSeen = new Set();
    const known = R.rankSongs(knownCandidates, taste,
      { seen: knownSeen, limit: 8, preserveOrder: true,
        knownIds: new Set(likedSongs().map(s => s.id)) });
    const inQueue = new Set(queue.map(s => s.id));
    sessionPlayed.forEach(id => inQueue.add(id));
    /* Ordem do radio = similaridade: preserveOrder mantem,
       gosto/curtida so mexe poucas posicoes. */
    const rankedRadio = R.rankSongs(radio, taste,
      { seen: inQueue, limit: 30, preserveOrder: true,
        knownIds: new Set(likedSongs().map(s => s.id)) });
    const out = [];
    rankedRadio.forEach((s, i) => {
      out.push(s);
      if (i % 5 === 4) {
        const k = known.find(x => !inQueue.has(x.id)
          && !out.some(y => y.id === x.id));
        if (k) out.push(k);
      }
    });
    let added = 0, lastArtist = '', sameRun = 0;
    const titleSeen = new Set(queue.map(s => R.songTitleKey(s)));
    out.forEach(s => {
      if (queue.some(x => x.id === s.id)
          || sessionPlayed.includes(s.id)
          || titleSeen.has(R.songTitleKey(s))) return;
      if (R.scoreSong(taste, s) < -1.2 && !isLiked(s)) return;
      if (norm(s.artist) === lastArtist) {
        sameRun++;
        if (sameRun > 2) return;
      } else { lastArtist = norm(s.artist); sameRun = 1; }
      titleSeen.add(R.songTitleKey(s));
      /* Motivo honesto: conhecida traz o vinculo que a
         deixou entrar; do radio, mesmo album/artista ou
         parecida com a semente. Nada de "pelo seu gosto". */
      queue.push(Object.assign({}, s,
        { manualQueue: false, contextQueue: false,
          queueReason: knownReason.get(s.id)
            || R.queueKnownReason(s, seed, radio)
            || ('Parecida com ' + seed.title) }));
      added++;
    });
    if (added) { queueChangedLocal(); saveQueueState();
        drawSidePanel(); refreshQueueDrawer(); }
  } finally { queueBusy = false; }
}
function saveQueueState() {
  const from = Math.max(0, queueAt - 5);
  const slice = queue.slice(from, from + 80)
    .map(s => window.LilData.songJson(s));
  const a = audio();
  const cur = currentSong();
  // Posicao so da faixa atual (v2.0.9): minuto guardado de outra
  // faixa ou currentTime da faixa anterior nao viram posicao
  // desta -- era a musica nova comecando no minuto da antiga.
  let posMs = 0;
  if (cur && loadedSongId === cur.id && !crossfading)
    posMs = Math.floor((a.currentTime || 0) * 1000);
  else if (cur && queueResumeSongId === cur.id)
    posMs = Math.floor((queueResumeSec || 0) * 1000);
  P.set('queue_state', slice);
  P.set('queue_index', queueAt - from);
  P.set('queue_pos', posMs, 'l');
  P.set('queue_song_id', cur ? cur.id : '');
  P.set('queue_updated_at', Date.now(), 'l');
  P.set('queue_shuffle', shuffleOn);
  P.set('queue_repeat', repeatMode);
  /* Mexeu na fila (adicionar, tirar, limpar, aleatorio,
     repetir, radio encheu): pre-carregamento reajusta. */
  if (typeof schedulePreload === 'function') schedulePreload();
}
function restoreQueueState() {
  const saved = P.getJson('queue_state', []);
  if (!saved.length || currentSong()) return;
  /* Proximas automaticas de outra sessao nao continuam (a
     fila errada ja salva nao segue tocando): ficam a atual,
     manuais, contexto e sem motivo; o autoplay novo enche
     parecido com a atual quando tocar. */
  queueAt = Math.max(0, Math.min(P.get('queue_index', 0),
    saved.length - 1));
  queue = R.pruneAutoplayQueue(saved, queueAt);
  shuffleOn = !!P.get('queue_shuffle', false);
  repeatMode = P.get('queue_repeat', 0);
  const s = currentSong();
  if (s && s.id === P.get('queue_song_id', '')) {
    queueResumeSec = (P.get('queue_pos', 0) || 0) / 1000;
    queueResumeSongId = s.id;
    showMusicBar(s);
  }
}
let queueResumeSec = 0;
let queueResumeSongId = '';
let loadedSongId = '';
function clearMusicResume() {
  queueResumeSec = 0; queueResumeSongId = '';
}
function setMusicResume(sec, songId) {
  queueResumeSec = Math.max(0, sec || 0);
  queueResumeSongId = songId || '';
}

/* ---------- Connect: sessao unica por perfil ----------
   Protocolo v2 no mesmo documento state/music_now (campos
   string now/queue), logica pura em connect.js. Um aparelho
   por perfil toca (activeDeviceId); os outros adotam
   fila/faixa/posicao PAUSADOS e mostram "Tocando em X".
   Play local com outro tocando abre "Onde voce quer ouvir?".
   Presenca a cada 12s, sessao do ativo a cada 8s + mudancas,
   poll a cada 2,5s. Convidado/deslogado/sync desligado:
   tudo local, sem presenca nem dialogo. Outro perfil ou
   outra conta: independente, sem pausar/perguntar. */
const CN = window.LilConnect;
let msLeader = '', msLastRemoteAt = 0, msLastPollAt = 0;
let msApplyingUntil = 0, msSeq = 0;
let msTimer = 0, msPending = false;
let msPrevSongId = null, msPrevQueueSig = null, msPrevWant = false;
let msPrevPos = 0, msPrevPosAt = 0;
let cnDoc = CN.parseDoc(null, null), cnSnapshotAt = 0;
let cnPolled = false, cnPollPromise = null;
let cnWriteChain = Promise.resolve();
let cnQueueNeedsUpgrade = false, cnPublishedQueueSig = '';
let cnLastHeartbeatAt = 0, cnLastSessionPublishAt = 0;
let cnMySessionUpdatedAt = 0, cnMyCommandId = '';
let cnClaimPending = false, cnAdoptedCommandId = '';
let cnLastRemoteQueueSig = '', cnAdoptedKey = '';
let cnPendingPlay = null, cnGateSeq = 0, cnProfileSeen = '';
let cnE2eLocked = false; /* music_now v3 sem chave: Connect so local */
let cnOptimistic = null, cnLastAckedCommandId = '';
/* Handoff: presenca do destino fixada so nesta tela (nunca
   republicada) + confirmacao/timeout visiveis. */
let cnPresencePin = null, cnPendingHandoff = null;
let cnCommandTimeoutNotified = '';
let cnPollToken = 0, cnSeekTimer = 0, cnVolumeTimer = 0;
let cnVolumePending = null; /* {level, at} ainda nao enviado */
const cnSeenCommands = new Set();
function msDeviceId() {
  let id = P.get('sync_device_id', '');
  if (!id) {
    id = 'pc-' + Math.random().toString(16).slice(2)
      + Date.now().toString(16);
    P.setQuiet('sync_device_id', id);
  }
  return id;
}
/* Nome real/modelo/apelido dos aparelhos: apelido manda
   na exibicao; sem apelido vale o nome real (hostname no
   PC, nome do sistema/modelo no Android). Modelo vai no
   subtitulo pra varias TVs/PCs nao virarem a mesma linha. */
function cnMyRealName() {
  const host = window.lilhub && window.lilhub.deviceName
    ? String(window.lilhub.deviceName).trim() : '';
  return host || 'Computador';
}
function cnMyModel() {
  return window.lilhub && window.lilhub.deviceModel
    ? String(window.lilhub.deviceModel).trim() : 'Computador';
}
function cnMyNickname() {
  return String(P.get('connect_device_nickname', '') || '')
    .trim().replace(/\s+/g, ' ').slice(0, 40);
}
function cnMyDisplayName() {
  return cnMyNickname() || cnMyRealName();
}
function cnPlatformLabel(platform) {
  if (platform === 'phone') return 'Celular';
  if (platform === 'pc') return 'Computador';
  if (platform === 'androidtv') return 'Android TV';
  return 'TV';
}
function cnDisplayName(d) {
  if (!d) return 'Aparelho';
  if (d.deviceNickname) return d.deviceNickname;
  const n = String(d.deviceName || '').trim();
  const generic = !n || ['TV', 'Celular', 'PC',
    'Computador', 'Android TV'].includes(n);
  if (!generic) return n;
  return d.deviceModel || cnPlatformLabel(d.platform);
}
function cnDeviceSubtitle(d, status) {
  const display = cnDisplayName(d);
  const parts = [];
  if (d && d.deviceModel
      && !display.toLowerCase().includes(
        String(d.deviceModel).toLowerCase()))
    parts.push(d.deviceModel);
  parts.push(cnPlatformLabel(d && d.platform));
  if (status) parts.push(status);
  return parts.join(' · ');
}
function cnUniqueDisplay(d, all) {
  const display = cnDisplayName(d);
  const same = (all || []).filter(o =>
    cnDisplayName(o) === display
    && String(o.deviceModel || '')
      === String(d.deviceModel || '')).length;
  if (same <= 1) return display;
  const tail = String(d.deviceId || '')
    .replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase();
  return tail ? display + ' · código ' + tail : display;
}
function cnUid() {
  const id = window.Account.identity();
  return id.kind === 'uid' ? id.uid : '';
}
function musicLiveOn() {
  const account = window.Account.state();
  return account.logged && !!cnUid()
    && account.uid === cnUid()
    && P.get('fb_sync_auto', true)
    && P.get('sync_music_live', true);
}
let accountDeleting = false;
function cnEnabled() {
  return !accountDeleting && musicLiveOn()
    && !(typeof guestActive === 'function' && guestActive());
}
function cnProfileId() {
  try { return window.Profiles.active().id; }
  catch (e) { return 'perfil1'; }
}
function cnSessionFor(profileId) {
  const s = CN.sessionOf(cnDoc.now, profileId);
  return s && s.profileId === profileId ? s : null;
}
function cnSession() { return cnSessionFor(cnProfileId()); }
function cnIsActiveMeFor(profileId) {
  const s = cnSessionFor(profileId);
  return !!(s && s.activeDeviceId === msDeviceId());
}
function cnIsActiveMe() { return cnIsActiveMeFor(cnProfileId()); }
function cnLocalPlaying() {
  return musicWantPlay && (!audio().paused || crossfading);
}
function cnFollowerPlaying() {
  if (!cnEnabled()) return false;
  return CN.gateDecision({
    nowDoc: cnDoc.now, profileId: cnProfileId(),
    myDeviceId: msDeviceId(), nowMs: Date.now(),
  }).action === 'dialog';
}
function musicFollowerFresh() { return cnFollowerPlaying(); }
function cnOnlineDevices(profileId) {
  return CN.presenceWithPin(cnDoc.now, profileId,
    cnPresencePin, Date.now());
}
function cnCheckHandoffAndCommandTimeout() {
  const now = Date.now();
  if (cnPendingHandoff
      && cnPendingHandoff.profileId === cnProfileId()) {
    const decision = CN.handoffDecision({
      pending: cnPendingHandoff, session: cnSession(),
      nowMs: now });
    if (decision.state === 'confirmed') {
      const name = cnPendingHandoff.targetName
        || 'outro aparelho';
      cnPendingHandoff = null;
      toast('Tocando em ' + name);
      updateMusicUi();
      drawSidePanel();
      if (!$('#nowplaying').classList.contains('hidden'))
        drawNowPlaying();
    } else if (decision.state === 'timeout') {
      const name = cnPendingHandoff.targetName
        || 'O outro aparelho';
      cnPendingHandoff = null;
      toast(name + ' não confirmou a transferência. '
        + 'Confira se o Lil Hub está aberto lá, no mesmo '
        + 'perfil, e tente de novo.');
      msPoll();
      updateMusicUi();
      drawSidePanel();
      refreshQueueDrawer();
    }
  }
  if (cnOptimistic && cnOptimistic.command) {
    const decision = CN.commandTimeoutDecision({
      optimistic: cnOptimistic, session: cnSession(),
      nowMs: now });
    if (decision.state === 'timeout'
        && cnCommandTimeoutNotified
          !== cnOptimistic.command.commandId) {
      cnCommandTimeoutNotified
        = cnOptimistic.command.commandId;
      cnOptimistic = null;
      toast('O outro aparelho não confirmou o comando. '
        + 'A tela voltou ao que ele está tocando.');
      msPoll();
      updateMusicUi();
      drawSidePanel();
      refreshQueueDrawer();
    }
  }
}
function cnRemoteLabel() {
  if (cnPendingHandoff
      && cnPendingHandoff.profileId === cnProfileId())
    return 'Transferindo para '
      + (cnPendingHandoff.targetName || 'outro aparelho')
      + '…';
  const s = cnRemoteSession();
  if (!s) return '';
  const dev = cnDoc.now.devices[s.activeDeviceId];
  const name = cnDisplayName(s.deviceName || s.deviceModel
    ? s : dev);
  const playing = cnEffectivePlaying();
  return (playing ? 'Tocando em ' : 'Pausado em ') + name;
}
function msQueueSig() {
  const cur = queue[queueAt];
  const next = queue[queueAt + 1]
    || (repeatMode === 1 ? queue[0] : null);
  return queueAt + '|' + shuffleOn + '|' + repeatMode + '|'
    + (cur ? cur.id : '') + '>' + (next ? next.id : '')
    + '|' + queue.map(x => x.id).join('|');
}
function cnDeviceEntry(offline, profileId) {
  return {
    deviceId: msDeviceId(), deviceName: cnMyDisplayName(),
    deviceModel: cnMyModel(), deviceNickname: cnMyNickname(),
    platform: 'pc',
    profileId: profileId || cnProfileId(),
    lastSeen: offline ? Date.now() - CN.ONLINE_MS - 5000
      : Date.now(),
    isPlaying: !offline && cnLocalPlaying()
      && cnIsActiveMeFor(profileId || cnProfileId()),
  };
}
function cnLocalPosMs() {
  const cur = currentSong();
  if (!cur) return 0;
  if (loadedSongId === cur.id && !crossfading)
    return Math.floor((audio().currentTime || 0) * 1000);
  if (queueResumeSongId === cur.id)
    return Math.floor((queueResumeSec || 0) * 1000);
  return 0;
}
function cnLocalSession(profileId) {
  const cur = currentSong();
  if (!cur) return null;
  const now = Date.now();
  if (!cnMySessionUpdatedAt) {
    cnMySessionUpdatedAt = now;
    cnMyCommandId = CN.makeCommandId(msDeviceId(), now);
  }
  return CN.buildSession({
    profileId: profileId || cnProfileId(),
    activeDeviceId: msDeviceId(),
    deviceName: cnMyDisplayName(), deviceModel: cnMyModel(),
    deviceNickname: cnMyNickname(), platform: 'pc',
    song: window.LilData.songJson(cur),
    posMs: cnLocalPosMs(),
    durMs: Math.floor((audio().duration || cur.duration || 0)
      * 1000),
    playing: musicWantPlay, released: false,
    updatedAt: now, sessionUpdatedAt: cnMySessionUpdatedAt,
    seq: ++msSeq, commandId: cnMyCommandId,
    volume: Math.round(volumeLevel * 100),
    command: null,
    lastCommandId: cnLastAckedCommandId,
    commandAckAt: cnLastAckedCommandId ? now : 0,
  });
}
function cnQueueEntry(profileId) {
  const from = Math.max(0, queueAt - 5);
  return {
    songs: queue.slice(from, from + 80)
      .map(x => window.LilData.songJson(x)),
    index: queueAt - from, shuffle: shuffleOn,
    repeat: repeatMode, at: Date.now(),
    device: msDeviceId(),
    profileId: profileId || cnProfileId(),
  };
}
/* Read-modify-write serializado sobre o ultimo snapshot.
   Snapshot velho (>6s): consulta antes; presenca pura sem
   snapshot fresco e pulada (nunca sobrescreve sessao nova). */
function cnWrite(factory, opts) {
  opts = opts || {};
  const gen = window.Account.generation();
  const uid = cnUid();
  /* Escopo (uid, perfil) capturado na chamada: escrita
     enfileirada do perfil A nunca avalia estado local nem
     publica como perfil B se a pessoa trocar no meio.
     localState = patch nasce do playback local (publicar/
     heartbeat/transferir): perfil trocou, descarta.
     Comando/ack/release do perfil A podem concluir, mas so
     tocando a sessao A (factory recebe o perfil alvo). */
  const profileId = opts.profileId || cnProfileId();
  const run = async () => {
    if (gen !== window.Account.generation()
        || uid !== cnUid()) return false;
    if (opts.localState && cnProfileId() !== profileId)
      return false;
    if (!cnEnabled() && !opts.allowDisabled) return false;
    /* music_now cifrado sem chave neste PC: nao grava
       legivel por cima nem adota estado parcial. */
    if (cnE2eLocked) return false;
    if (CN.snapshotStale(cnSnapshotAt, Date.now())) {
      await msPoll();
      /* Snapshot ainda velho: nenhuma escrita sai daqui,
         nem presenca/heartbeat nem comando/claim/
         transferencia (vale tambem pra
         opts.presenceOnly || opts.heartbeat).
         Escrever sobre snapshot velho apagaria a presenca
         da TV/celular e a sessao/comando recem-escritos que
         ainda nao chegaram no poll. Quem chamou tenta de
         novo no proximo tick/poll, com a tela avisando no
         handoff e no comando. */
      if (CN.snapshotStale(cnSnapshotAt, Date.now()))
        return false;
    }
    if (opts.localState && cnProfileId() !== profileId)
      return false;
    const patch = factory(profileId);
    if (!patch) return false;
    const writeQueueGen = queueGen;
    const merged = CN.mergeWrite(cnDoc, patch, Date.now());
    const sendQueue = (patch.queueEntry
        && !merged.skippedSession)
      || cnQueueNeedsUpgrade ? merged.queue : null;
    if (merged.commandSkipped) {
      console.log('[lilhub-connect] comando descartado');
      return false;
    }
    let ok = false;
    try {
      ok = await window.lilhub.musicNowPut(
        merged.now, sendQueue, uid);
    } catch (e) {}
    if (gen !== window.Account.generation()) return false;
    if (ok) {
      if (patch.queueEntry && patch._queueSig)
        cnPublishedQueueSig = patch._queueSig;
      cnDoc = merged;
      cnSnapshotAt = Date.now();
      if (sendQueue) cnQueueNeedsUpgrade = false;
      const s = cnSession();
      msLeader = s ? s.activeDeviceId : '';
      if (opts.localState && writeQueueGen !== queueGen
          && cnProfileId() === profileId && cnIsActiveMe())
        setTimeout(() => cnPublishSession({ force: true }),
          300);
    }
    return ok;
  };
  const p = cnWriteChain.then(run, run);
  cnWriteChain = p.catch(() => false);
  return p;
}
function cnPublishSession(opts) {
  opts = opts || {};
  if (!cnEnabled() || !currentSong()) return Promise.resolve(false);
  if (!cnIsActiveMe() && !cnClaimPending && !opts.force)
    return Promise.resolve(false);
  cnLastSessionPublishAt = Date.now();
  return cnWrite(pid => {
    const session = cnLocalSession(pid);
    if (!session) return null;
    const sig = msQueueSig();
    const withQueue = opts.force
      || sig !== cnPublishedQueueSig;
    return {
      device: cnDeviceEntry(false, pid), session,
      queueEntry: withQueue ? cnQueueEntry(pid) : null,
      _queueSig: withQueue ? sig : '',
      heartbeat: !!opts.heartbeat,
    };
  }, Object.assign({}, opts, { localState: true }));
}
function cnHeartbeat() {
  if (!cnEnabled()) return;
  const now = Date.now();
  if (now - cnLastHeartbeatAt < CN.HEARTBEAT_MS) return;
  cnLastHeartbeatAt = now;
  const session = cnSession();
  if (session && session.command
      && session.activeDeviceId === msDeviceId()
      && session.command.commandId !== cnLastAckedCommandId
      && !CN.commandExpired(session.command, now)) {
    msPoll();
    return;
  }
  const active = cnIsActiveMe() && currentSong();
  if (active) cnLastSessionPublishAt = now;
  cnWrite(pid => ({
    device: cnDeviceEntry(false, pid),
    session: active ? cnLocalSession(pid) : null,
    heartbeat: true,
  }), { presenceOnly: !active, heartbeat: true,
    localState: true });
}
function cnBeginClaim() {
  const now = Date.now();
  cnMySessionUpdatedAt = now;
  cnMyCommandId = CN.makeCommandId(msDeviceId(), now);
  cnClaimPending = true;
  cnAdoptedCommandId = cnMyCommandId;
}
function cnReleaseProfile(profileId) {
  if (!cnEnabled() || !cnIsActiveMeFor(profileId))
    return Promise.resolve(false);
  return cnWrite(pid => {
    const s = cnSessionFor(pid);
    if (!s || s.activeDeviceId !== msDeviceId()) return null;
    return {
      /* Presenca offline so se ainda e o perfil atual; na
         troca de perfil a presenca ja e do perfil novo e
         nao volta pro anterior. */
      device: cnProfileId() === pid
        ? cnDeviceEntry(true, pid) : null,
      session: CN.releaseSession(s,
        { nowMs: Date.now(), seq: ++msSeq }),
    };
  }, { presenceOnly: false, profileId });
}
function cnRelease() { return cnReleaseProfile(cnProfileId()); }
function msPublish(released) {
  if (released) { cnRelease(); return; }
  cnPublishSession({ force: true });
}
function msPoll() {
  if (!cnEnabled()) return Promise.resolve(false);
  if (cnPollPromise) return cnPollPromise;
  msLastPollAt = Date.now();
  const gen = window.Account.generation();
  const uid = cnUid();
  const token = ++cnPollToken;
  cnPollPromise = (async () => {
    let r = null;
    try { r = await window.lilhub.musicNowGet(uid); }
    catch (e) {}
    if (token === cnPollToken) cnPollPromise = null;
    /* Resposta atrasada de outra conta nao aplica nada. */
    if (gen !== window.Account.generation()
        || uid !== cnUid()) return false;
    if (!r) return false;
    if (r.locked) {
      if (!cnE2eLocked && r.error) toast(r.error);
      cnE2eLocked = true;
      return false;
    }
    cnE2eLocked = false;
    if (r.empty) {
      cnDoc = CN.parseDoc(null, null);
      cnQueueNeedsUpgrade = false;
    } else {
      cnDoc = CN.parseDoc(r.now, r.queue);
      cnQueueNeedsUpgrade = !!((r.now && r.now.v < 2)
        || (r.queue && r.queue.v < 2));
    }
    cnSnapshotAt = Date.now();
    cnPolled = true;
    cnApply();
    cnCheckHandoffAndCommandTimeout();
    return true;
  })();
  return cnPollPromise;
}
function msVideoBusy() {
  const v = $('#video');
  return v && !$('#player').classList.contains('hidden')
    && !v.paused;
}
function msAdoptQueue(entry, song) {
  let list = (entry && Array.isArray(entry.songs))
    ? entry.songs.filter(x => x && x.id) : [];
  if (!list.length) list = [song];
  let idx = Math.max(0, Math.min((entry && entry.index) || 0,
    list.length - 1));
  if (list[idx].id !== song.id) {
    const found = list.findIndex(x => x.id === song.id);
    if (found >= 0) idx = found;
    else { list = [song]; idx = 0; }
  }
  queue = list; queueAt = idx;
  if (entry) {
    const guard = cnOptimisticHere()
      && !CN.commandExpired(cnOptimistic.command, Date.now())
      && (entry.at || 0) < cnOptimistic.command.createdAt;
    if (!(guard && cnOptimistic.shuffle != null))
      shuffleOn = !!entry.shuffle;
    if (!(guard && cnOptimistic.repeat != null))
      repeatMode = entry.repeat || 0;
  }
  const from = Math.max(0, queueAt - 5);
  P.setQuiet('queue_state', queue.slice(from, from + 80)
    .map(x => window.LilData.songJson(x)));
  P.setQuiet('queue_index', queueAt - from);
  P.setQuiet('queue_song_id', song.id);
  P.setQuiet('queue_shuffle', shuffleOn);
  P.setQuiet('queue_repeat', repeatMode);
  queueChangedLocal();
}
function cnRemoteQueueSig(entry) {
  if (!entry) return '';
  return (entry.index || 0) + '|' + !!entry.shuffle + '|'
    + (entry.repeat || 0) + '|'
    + (entry.songs || []).map(x => x.id).join('|');
}
/* Seguidor: adota fila/faixa/posicao pausado, nunca toca
   junto, nunca republica como mudanca local. */
function cnAdoptRemote(session, entry, forceQueue) {
  if (!session || session.profileId !== cnProfileId())
    return false;
  if (kidsActive() && session.song
      && !F.kidsMusicAllowed(session.song,
        activeProfileSafe())) {
    /* Outro aparelho tocando fora do infantil neste perfil:
       nao adota faixa/fila nem mostra o titulo aqui. */
    musicWantPlay = false;
    playback.pauseAll();
    if (currentSong() && !F.kidsMusicAllowed(
        currentSong(), activeProfileSafe())) {
      $('#musicbar').classList.add('hidden');
      closeNowPlaying();
    }
    updateMusicUi();
    return false;
  }
  if (entry && entry.profileId !== cnProfileId()) entry = null;
  const song = session.song;
  if (!song || !song.id) return false;
  nextGen++;
  const now = Date.now();
  const posMs = CN.extrapolatedPosMs(session, now);
  const cur = currentSong();
  const same = !!(cur && cur.id === song.id);
  const qSig = cnRemoteQueueSig(entry);
  msApplyingUntil = now + 1800;
  musicWantPlay = false;
  if (crossfading) {
    crossfading = false;
    setGain(0, 1); setGain(1, 1);
  }
  playback.pauseAll();
  const clip = $('#np-clip');
  if (clip) clip.pause();
  if (!same || forceQueue || qSig !== cnLastRemoteQueueSig) {
    msAdoptQueue(entry, song);
  }
  cnLastRemoteQueueSig = qSig;
  if (!same) {
    CN.teardownElement(audio(), null);
    playback.stopOther();
    loadedSongId = '';
  } else if (audio().src
      && Math.abs((audio().currentTime || 0) - posMs / 1000)
        > 1.5) {
    try { audio().currentTime = posMs / 1000; } catch (e) {}
  }
  setMusicResume(posMs / 1000, song.id);
  P.setQuiet('queue_pos', posMs, 'l');
  showMusicBar(currentSong());
  ensureLyrics(song);
  updateMusicUi();
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  msPrevSongId = song.id; msPrevWant = false;
  msPrevPos = posMs; msPrevPosAt = now;
  msPrevQueueSig = msQueueSig();
  return true;
}
/* Publica o ack (lastCommandId + commandAckAt +
   command=null). Sem faixa local, confirma sobre a sessao
   do snapshot sem reescrever faixa/posicao. */
function cnPublishAck(session, ackId, opts) {
  const pid = session && session.profileId
    ? session.profileId : cnProfileId();
  const ack = ackId || cnLastAckedCommandId;
  const cast = !!(opts && opts.cast);
  if (!cast && pid === cnProfileId() && currentSong()
      && cnIsActiveMe()) {
    cnPublishSession({ force: true });
    return;
  }
  if (!session) return;
  const now = Date.now();
  /* Ack do perfil anterior conclui so na sessao dele, sem
     presenca nem faixa do perfil atual. Ack de Cast vale
     mesmo sem ser o ativo da musica (sessao pode estar
     released ou com outro ativo): so command/lastCommandId
     mudam sobre o snapshot, igual ao Android. */
  cnWrite(targetPid => {
    const cur = cnSessionFor(targetPid) || session;
    if (!cur || (!cast
        && cur.activeDeviceId !== msDeviceId()))
      return null;
    return {
      device: cnProfileId() === targetPid
        ? cnDeviceEntry(false, targetPid) : null,
      session: Object.assign({}, cur, {
        command: cur.command
          && cur.command.commandId === ack ? null : cur.command,
        lastCommandId: ack,
        commandAckAt: now, updatedAt: now,
      }),
    };
  }, { profileId: pid });
}
function cnApply() {
  try {
    const session = cnSession();
    const rawEntry = cnDoc.queue.byProfile[cnProfileId()]
      || null;
    const entry = rawEntry
      && rawEntry.profileId === cnProfileId() ? rawEntry : null;
    msLeader = session ? session.activeDeviceId : '';
    msLastRemoteAt = session ? session.updatedAt : 0;
    if (!session) {
      /* Sem sessao neste perfil mas com fila dele: adota a
         fila pausada (nunca a fila do perfil anterior). */
      if (entry && entry.songs && entry.songs.length
          && !cnLocalPlaying()) {
        const song = entry.songs[Math.max(0,
          Math.min(entry.index || 0, entry.songs.length - 1))];
        if (song && (!currentSong()
            || currentSong().id !== song.id
            || cnRemoteQueueSig(entry)
              !== cnLastRemoteQueueSig)) {
          cnLastRemoteQueueSig = cnRemoteQueueSig(entry);
          msAdoptQueue(entry, song);
          showMusicBar(song);
          ensureLyrics(song);
        }
      }
      updateMusicUi();
      return;
    }
    const now = Date.now();
    const me = msDeviceId();
    cnClearOptimisticIfAcked(session);
    /* Cast recebido: alvo sou eu mesmo sem ser o ativo da
       musica (ou com a sessao released). */
    if (maybeApplyCastCommand(session, now)) return;
    if (session.activeDeviceId === me) {
      /* Comando do seguidor pra mim (canonico em
         session.command; legado commands[pid] ja dobrou no
         parse): dedupe/expiracao no connect.js;
         duplicado/expirado so confirma (ack) pra limpar,
         sem reaplicar. Vale mesmo sem faixa na sessao. */
      if (session.command) {
        if (session.sessionUpdatedAt > cnMySessionUpdatedAt) {
          cnMySessionUpdatedAt = session.sessionUpdatedAt;
          cnMyCommandId = session.commandId;
          cnAdoptedCommandId = session.commandId;
          cnClaimPending = false;
        }
        const verdict = CN.validateCommand(session.command, {
          profileId: cnProfileId(), myDeviceId: me,
          nowMs: now, lastCommandId: cnLastAckedCommandId,
          seen: cnSeenCommands,
        });
        if (verdict.ok) {
          cnApplyCommand(verdict.command);
          return;
        }
        if (verdict.command
            && (verdict.reason === 'duplicate'
              || verdict.reason === 'expired')) {
          cnLastAckedCommandId = verdict.command.commandId;
          cnSeenCommands.add(verdict.command.commandId);
          cnPublishAck(session);
          return;
        }
      }
      if (!session.song) { updateMusicUi(); return; }
      const isNewCommand = session.commandId
        && session.commandId !== cnAdoptedCommandId
        && session.sessionUpdatedAt > cnMySessionUpdatedAt;
      if (isNewCommand) {
        /* Transferiram pra ca (ou pausaram daqui de fora). */
        cnAdoptedCommandId = session.commandId;
        cnMySessionUpdatedAt = session.sessionUpdatedAt;
        cnMyCommandId = session.commandId;
        cnClaimPending = false;
        if (msVideoBusy()) { msPending = true; return; }
        const adopted = cnAdoptRemote(session, entry, true);
        if (adopted && session.playing && !session.released) {
          musicWantPlay = true;
          playSong({ bypassGate: true, remote: true });
        }
        return;
      }
      if (!session.playing && cnLocalPlaying()
          && session.sessionUpdatedAt
            >= cnMySessionUpdatedAt) {
        cnAdoptRemote(session, entry, false);
        return;
      }
      updateMusicUi();
      return;
    }
    /* Outro aparelho e o ativo deste perfil. */
    if (!session.song) { updateMusicUi(); return; }
    if (cnLocalPlaying() && session.playing
        && !session.released) {
      const race = CN.raceDecision({
        mySession: {
          activeDeviceId: me, playing: true, released: false,
          sessionUpdatedAt: cnMySessionUpdatedAt,
        },
        remoteSession: session, nowMs: now,
      });
      if (race.race && race.iWin) {
        cnPublishSession({ force: true });
        return;
      }
      if (race.race && !race.iWin) {
        /* Perdi a corrida: pausa ja e pergunta onde ouvir. */
        cnPendingPlay = cnCapturePending({ kind: 'resume' });
        cnAdoptRemote(session, entry, true);
        openDevicesModal('conflict');
        return;
      }
      if (cnMySessionUpdatedAt
          > session.sessionUpdatedAt + CN.RACE_MS) {
        /* Eco velho de quem ainda nao viu meu claim. */
        cnPublishSession({ force: true });
        return;
      }
      /* Claim/transferencia normal pra la: viro seguidor. */
      cnClaimPending = false;
      cnAdoptRemote(session, entry, true);
      return;
    }
    if (cnLocalPlaying()) {
      /* Sessao pausada/liberada la e eu tocando aqui: assumo
         sem pausar ninguem (released nao bloqueia). */
      if (!cnClaimPending) {
        cnBeginClaim();
        cnPublishSession({ force: true });
        cnClaimPending = false;
      }
      return;
    }
    /* Comando meu ainda nao confirmado: snapshot antigo
       nao reverte seek/shuffle/fila/faixa otimistas. */
    /* Ativo trocou de faixa depois do meu comando: adota
       ja, sem esperar ack/expirar (tempo/proxima velhos). */
    if (cnOptimisticHere() && session.song
        && session.song.id !== cnOptimistic.baseSongId
        && session.updatedAt > cnOptimistic.at)
      cnOptimistic = null;
    if (cnOptimisticHere()
        && !CN.commandExpired(cnOptimistic.command, now)
        && session.lastCommandId
          !== cnOptimistic.command.commandId) {
      updateMusicUi();
      cnUpdateFollowerUi();
      return;
    }
    /* Ocioso/pausado aqui: adota pausado (abrir depois pega
       no mesmo minuto, sem autoplay). Filme nao interrompe. */
    const key = session.activeDeviceId + '|'
      + session.sessionUpdatedAt + '|' + session.commandId
      + '|' + session.song.id + '|' + session.playing;
    const cur = currentSong();
    const needAdopt = key !== cnAdoptedKey
      || !cur || cur.id !== session.song.id;
    if (msVideoBusy() && needAdopt) { msPending = true; return; }
    cnAdoptedKey = key;
    cnAdoptRemote(session, entry, false);
  } catch (e) {}
}
function cnCapturePending(base) {
  return Object.assign({}, base, {
    queue: queue.slice(), queueAt, shuffleOn, repeatMode,
    songId: currentSong() ? currentSong().id : '',
    posSec: cnLocalPosMs() / 1000,
  });
}
/* Gate de play local. Devolve 'play' (claim registrado),
   'dialog' (perguntando, nada tocou) ou 'stale'. */
async function cnGateForPlay(pending) {
  const gen = window.Account.generation();
  if (!cnEnabled()) return 'play';
  const session = cnSession();
  if (crossfading) return 'play';
  if (session && session.activeDeviceId === msDeviceId()
      && cnLocalPlaying()) return 'play';
  const req = ++cnGateSeq;
  if (!cnPolled) {
    await Promise.race([
      msPoll(),
      new Promise(r => setTimeout(r, 1500)),
    ]);
    if (req !== cnGateSeq
        || gen !== window.Account.generation()) {
      console.log('[lilhub-audio] stale discard');
      return 'stale';
    }
    if (!cnPolled) { cnBeginClaim(); return 'play'; }
  }
  const decision = CN.gateDecision({
    nowDoc: cnDoc.now, profileId: cnProfileId(),
    myDeviceId: msDeviceId(), nowMs: Date.now(),
  });
  if (decision.action === 'play') {
    cnBeginClaim();
    if (pending && pending.kind === 'playSong'
        && pending.queue && pending.queue.length) {
      queue = pending.queue.slice();
      queueAt = Math.max(0, Math.min(pending.queueAt,
        queue.length - 1));
      shuffleOn = !!pending.shuffleOn;
      repeatMode = pending.repeatMode || 0;
    }
    return 'play';
  }
  cnPendingPlay = pending && pending.queue
    ? pending : cnCapturePending(pending || { kind: 'resume' });
  musicWantPlay = false;
  playback.pauseAll();
  const clip = $('#np-clip');
  if (clip) clip.pause();
  updateMusicUi();
  openDevicesModal('conflict');
  return 'dialog';
}
function cnTransferTo(target) {
  const session = cnSession();
  const pending = cnPendingPlay;
  const now = Date.now();
  const usePending = !!(pending && pending.queue
    && pending.queue.length);
  const song = usePending
    ? pending.queue[pending.queueAt] : currentSong();
  if (!song) {
    toast('Toque uma música primeiro pra transferir.');
    return;
  }
  if (!usePending && session && !session.released
      && session.activeDeviceId === target.deviceId) {
    toast('Já está tocando em '
      + cnDisplayName(target));
    return;
  }
  const next = CN.transferSession(session, target, {
    profileId: cnProfileId(), nowMs: now,
    fromDeviceId: msDeviceId(), seq: ++msSeq,
    song: window.LilData.songJson(song),
    posMs: usePending
      ? Math.floor((pending.posSec || 0) * 1000)
      : (cnIsActiveMe() || !session
        ? cnLocalPosMs()
        : CN.extrapolatedPosMs(session, now)),
    durMs: Math.floor((song.duration || song.dur || 0) * 1000),
    playing: usePending ? true
      : (session ? session.playing : musicWantPlay),
  });
  const entry = usePending ? {
    songs: pending.queue
      .slice(Math.max(0, pending.queueAt - 5),
        Math.max(0, pending.queueAt - 5) + 80)
      .map(x => window.LilData.songJson(x)),
    index: pending.queueAt
      - Math.max(0, pending.queueAt - 5),
    shuffle: pending.shuffleOn, repeat: pending.repeatMode,
    at: now, device: msDeviceId(), profileId: cnProfileId(),
  } : (cnIsActiveMe() || !session ? cnQueueEntry() : null);
  cnPendingPlay = null;
  cnClaimPending = false;
  const targetEntry = cnDoc.now.devices[target.deviceId]
    || target;
  cnPresencePin = {
    device: Object.assign({}, targetEntry,
      { profileId: cnProfileId() }),
    profileId: cnProfileId(),
    until: now + CN.PRESENCE_PIN_MS,
  };
  cnPendingHandoff = {
    targetDeviceId: target.deviceId,
    targetName: cnDisplayName(target),
    profileId: cnProfileId(), at: now,
    sessionUpdatedAt: now,
  };
  toast('Transferindo para '
    + cnPendingHandoff.targetName + '…');
  const wasPlaying = cnLocalPlaying();
  musicWantPlay = false;
  playback.pauseAll();
  const clip = $('#np-clip');
  if (clip) clip.pause();
  cnAdoptedKey = '';
  const transferPid = cnProfileId();
  cnWrite(pid => ({
    device: cnDeviceEntry(false, pid), session: next,
    queueEntry: entry,
  }), { localState: true }).then(ok => {
    if (cnProfileId() !== transferPid) { msPoll(); return; }
    if (ok) {
      [700, 1600, 3200, 6000, 10000, 15000].forEach(ms =>
        setTimeout(() => msPoll(), ms));
      cnCheckHandoffAndCommandTimeout();
    } else if (wasPlaying && audio().src) {
      cnPendingHandoff = null;
      toast('Não consegui transferir agora. '
        + 'A música continua aqui.');
      musicWantPlay = true;
      bindAudioHandlers(audio());
      audio().play().catch(() => {});
      cnBeginClaim();
      cnPublishSession({ force: true });
      cnClaimPending = false;
    } else {
      cnPendingHandoff = null;
      toast('Não consegui transferir agora. '
        + 'Confira a internet e tente de novo.');
    }
    msPoll();
  });
  updateMusicUi();
}
function cnPauseRemote() {
  const session = cnSession();
  if (!session || session.activeDeviceId === msDeviceId())
    return;
  cnPendingPlay = null;
  if (cnIsFollower()) {
    cnFollowerCommand('pause', {}, { playing: false });
    return;
  }
  const next = CN.pauseRemoteSession(session, {
    nowMs: Date.now(), fromDeviceId: msDeviceId(),
    seq: ++msSeq,
  });
  cnWrite(pid => ({
    device: cnProfileId() === pid
      ? cnDeviceEntry(false, pid) : null,
    session: next,
  }), { profileId: session.profileId })
    .then(() => msPoll());
}
function cnClaimHere() {
  const pending = cnPendingPlay;
  cnPendingPlay = null;
  cnBeginClaim();
  if (pending && pending.queue && pending.queue.length) {
    queue = pending.queue.slice();
    queueAt = Math.max(0, Math.min(pending.queueAt,
      queue.length - 1));
    shuffleOn = !!pending.shuffleOn;
    repeatMode = pending.repeatMode || 0;
    if (pending.kind === 'resume' && pending.posSec > 0.7)
      setMusicResume(pending.posSec,
        currentSong() ? currentSong().id : '');
    playSong({ fresh: pending.kind !== 'resume',
      bypassGate: true });
    return;
  }
  const s = currentSong();
  if (!s) return;
  if (audio().src && loadedSongId === s.id) {
    musicWantPlay = true;
    bindAudioHandlers(audio());
    playback.stopOther();
    audio().play().catch(() => {});
    cnPublishSession({ force: true });
    cnClaimPending = false;
    updateMusicUi();
  } else {
    playSong({ bypassGate: true });
  }
}

/* ---------- Connect remoto: seguidor comanda o ativo ----------
   Comando dentro da sessao do perfil no JSON now (schema em
   connect.js). Seguidor nao toca audio local: manda o
   comando, aplica otimista na tela e snapshot antigo nao
   reverte ate o ativo confirmar (lastCommandId). */
function cnRemoteSession() {
  if (!cnEnabled()) return null;
  const session = cnSession();
  if (!session || !session.song || session.released
      || session.activeDeviceId === msDeviceId()) return null;
  const dev = cnDoc.now.devices[session.activeDeviceId];
  const fresh = Date.now() - session.updatedAt <= CN.ONLINE_MS;
  if (!CN.isOnline(dev, Date.now()) && !fresh) return null;
  return session;
}
const cnIsFollower = () => !!cnRemoteSession();
function cnEffectivePlaying() {
  const session = cnRemoteSession();
  if (session) {
    if (cnOptimisticHere()
        && cnOptimistic.playing != null
        && !CN.commandExpired(cnOptimistic.command,
          Date.now()))
      return cnOptimistic.playing;
    return !!session.playing;
  }
  return !audio().paused || crossfading;
}
function cnFollowerPosMs() {
  const session = cnRemoteSession();
  if (!session) return cnLocalPosMs();
  if (cnOptimisticHere() && cnOptimistic.posMs != null
      && !CN.commandExpired(cnOptimistic.command,
        Date.now())) {
    let pos = cnOptimistic.posMs;
    if (cnEffectivePlaying())
      pos += Math.max(0, Date.now() - cnOptimistic.at);
    const dur = session.durMs
      || ((currentSong()
        && (currentSong().duration || currentSong().dur))
        || 0) * 1000;
    return Math.floor(dur > 0 ? Math.min(pos, dur) : pos);
  }
  return CN.extrapolatedPosMs(session, Date.now());
}
function cnOptimisticHere() {
  return cnOptimistic
    && cnOptimistic.profileId === cnProfileId()
    ? cnOptimistic : null;
}
function cnClearOptimisticIfAcked(session) {
  if (!cnOptimistic) return;
  if (cnOptimistic.profileId !== cnProfileId()) {
    cnOptimistic = null;
    return;
  }
  if (session
      && session.lastCommandId
        === cnOptimistic.command.commandId)
    cnOptimistic = null;
}
/* Bloco 4 controle: mesma decisao pura pra mandar e pra
   receber, sempre no (conta, perfil) ativo. No infantil,
   comando que toca/troca pra faixa sem sinal seguro nao
   sai daqui nem entra aqui; pausar/volume sempre pode. */
function cnCommandAllowed(type, payload) {
  return F.remoteCommandDecision(
    { type, payload: payload || {},
      profileId: cnProfileId() },
    { profile: activeProfileSafe(),
      profileId: cnProfileId(),
      current: currentSong(), queue, index: queueAt });
}
function cnSendCommand(type, payload, optimistic) {
  const session = cnRemoteSession();
  if (!session) return false;
  if (!cnCommandAllowed(type, payload).ok) {
    toast('Esse comando não entra no perfil infantil.');
    return false;
  }
  const command = CN.buildCommand({
    targetDeviceId: session.activeDeviceId,
    originDeviceId: msDeviceId(),
    profileId: cnProfileId(),
    type, payload: payload || {}, nowMs: Date.now(),
  });
  if (!command) return false;
  cnOptimistic = Object.assign({}, optimistic || {},
    { command, at: Date.now(), profileId: command.profileId,
      baseSongId: session.song ? session.song.id : '' });
  cnWrite(pid => ({
    device: cnProfileId() === pid
      ? cnDeviceEntry(false, pid) : null,
    command,
  }), { profileId: command.profileId }).then(ok => {
    if (!ok && cnOptimistic
        && cnOptimistic.command.commandId
          === command.commandId) {
      cnOptimistic = null;
      if (cnProfileId() === command.profileId) {
        toast('Não consegui mandar o comando pro outro '
          + 'aparelho.');
        updateMusicUi();
      }
      msPoll();
    }
  });
  [700, 1600, 3200].forEach(ms =>
    setTimeout(() => msPoll(), ms));
  return true;
}
function cnFollowerCommand(type, payload, optimistic,
    applyLocal) {
  if (!cnIsFollower()) return false;
  if (!cnCommandAllowed(type, payload).ok) {
    toast('Esse comando não entra no perfil infantil.');
    return false;
  }
  if (applyLocal) applyLocal();
  const sent = cnSendCommand(type, payload, optimistic);
  updateMusicUi();
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  return sent;
}
function setVolumePercent(pct, opts) {
  opts = opts || {};
  const level = CN.clampVolume(pct);
  volumeLevel = level / 100;
  if (!crossfading)
    audios().forEach(a => { a.volume = volumeLevel; });
  if (actx) {
    setGain(0, crossfading && crossfadeFrom === 0 ? 0 : 1);
    setGain(1, crossfading && crossfadeFrom === 1 ? 0 : 1);
  }
  const vol = $('#mb-vol');
  if (vol && document.activeElement !== vol)
    vol.value = level;
  P.setQuiet('pc_volume', level);
  if (opts.publish && cnIsActiveMe()) {
    clearTimeout(cnVolumeTimer);
    cnVolumeTimer = setTimeout(
      () => cnPublishSession({ force: true }), 250);
  }
  return level;
}
function seekLocalTo(sec, publish) {
  const a = audio(), s = currentSong();
  if (!s) return;
  const dur = a.duration || s.duration || s.dur || 0;
  const target = Math.max(0,
    dur ? Math.min(sec, Math.max(0, dur - 0.5)) : sec);
  if (a.src && loadedSongId === s.id) {
    try { a.currentTime = target; } catch (e) {}
    const clip = $('#np-clip');
    if (clip) clip.currentTime = target;
  } else {
    setMusicResume(target, s.id);
  }
  saveQueueState();
  if (publish && cnIsActiveMe()) {
    clearTimeout(cnSeekTimer);
    cnSeekTimer = setTimeout(
      () => cnPublishSession({ force: true }), 250);
  }
  updateMusicUi();
}
/* Seek unificado: seguidor manda comando com debounce e
   posicao otimista; ativo/local busca na hora. */
function setVolumeUi(level) {
  level = CN.clampVolume(level);
  const vol = $('#mb-vol');
  if (vol && document.activeElement !== vol) vol.value = level;
  if (cnIsFollower()) {
    if (cnVolumePending)
      console.log('[lilhub-connect] volume coalescido');
    const pid = cnProfileId();
    cnVolumePending = { level, at: Date.now(), profileId: pid };
    if (cnOptimisticHere()) cnOptimistic.volume = level;
    clearTimeout(cnVolumeTimer);
    cnVolumeTimer = setTimeout(() => {
      if (!cnVolumePending
          || cnVolumePending.profileId !== cnProfileId()) {
        cnVolumePending = null;
        return;
      }
      const send = cnVolumePending.level;
      cnVolumePending = null;
      console.log('[lilhub-connect] volume enviado '
        + send + '%');
      cnSendCommand('volume', { level: send },
        { volume: send });
      publishMpris(false);
    }, 250);
    publishMpris(false);
    return;
  }
  setVolumePercent(level, { publish: true });
  publishMpris(false);
}
function seekMusicTo(sec) {
  const s = currentSong();
  if (!s) return;
  const dur = audio().duration || s.duration || s.dur || 0;
  const target = Math.max(0,
    dur ? Math.min(sec, Math.max(0, dur - 0.5)) : sec);
  if (cnIsFollower()) {
    const posMs = Math.floor(target * 1000);
    if (cnOptimisticHere()) {
      cnOptimistic.posMs = posMs;
      cnOptimistic.at = Date.now();
    }
    cnUpdateFollowerUi(posMs);
    const pid = cnProfileId();
    clearTimeout(cnSeekTimer);
    cnSeekTimer = setTimeout(() => {
      if (cnProfileId() !== pid) return;
      cnSendCommand('seek', { posMs },
        { posMs, playing: cnEffectivePlaying() });
    }, 250);
    publishMpris(true);
    updateLyricsUi(true);
    return;
  }
  seekLocalTo(target, true);
  publishMpris(true);
  updateLyricsUi(true);
}
function resumeLocalPlayback() {
  const s = currentSong();
  if (!s) return;
  ensureEq();
  musicWantPlay = true;
  if (audio().src && loadedSongId === s.id) {
    const begun = playback.begin(false);
    bindAudioHandlers(begun.el);
    begun.el.volume = volumeLevel;
    begun.el.play().catch(() => {});
    cnPublishSession({ force: true });
    cnClaimPending = false;
    updateMusicUi();
  } else {
    playSong({ bypassGate: true, remote: true });
  }
}
async function cnApplyCommand(cmd) {
  const p = cmd.payload || {};
  cnSeenCommands.add(cmd.commandId);
  if (cnSeenCommands.size > 100)
    cnSeenCommands.delete(cnSeenCommands.values().next().value);
  cnLastAckedCommandId = cmd.commandId;
  /* Ack sempre na sessao/perfil do comando, mesmo se a
     pessoa trocar de perfil durante um await. */
  const ackSession = cnSessionFor(cmd.profileId)
    || { profileId: cmd.profileId,
      activeDeviceId: msDeviceId() };
  const ack = () => cnPublishAck(ackSession, cmd.commandId);
  /* Comando de outro perfil ou fora do infantil: confirma
     (ack) pra limpar da sessao, sem aplicar nada. Log sem
     id de conta/perfil/aparelho nem titulo. */
  const verdict = F.remoteCommandDecision(cmd, {
    profile: activeProfileSafe(),
    profileId: cnProfileId(),
    current: currentSong(), queue, index: queueAt });
  if (!verdict.ok) {
    console.log('[lilhub-connect] comando bloqueado');
    ack();
    updateMusicUi();
    return;
  }
  try {
    if (cmd.type === 'play') resumeLocalPlayback();
    else if (cmd.type === 'pause') {
      pauseMusic();
      ack();
    } else if (cmd.type === 'toggle') {
      if (cnLocalPlaying()) {
        pauseMusic();
        ack();
      } else resumeLocalPlayback();
    } else if (cmd.type === 'next') {
      const count = Math.max(1, Math.min(20,
        Number(p.count) || 1));
      if (count === 1) await nextSong(false, { command: true });
      else if (queue.length) {
        queueAt = Math.min(queue.length - 1, queueAt + count);
        playSong({ fresh: true, bypassGate: true,
          remote: true });
      } else ack();
    } else if (cmd.type === 'prev') {
      const count = Math.max(1, Math.min(20,
        Number(p.count) || 1));
      if (count === 1 && cnLocalPosMs() > 4000)
        seekLocalTo(0, true);
      else if (queueAt > 0) {
        queueAt = Math.max(0, queueAt - count);
        playSong({ fresh: true, bypassGate: true,
          remote: true });
      } else seekLocalTo(0, true);
    } else if (cmd.type === 'seek') {
      const posMs = p.posMs != null ? p.posMs : p.positionMs;
      seekLocalTo(Math.max(0, Number(posMs) || 0) / 1000,
        true);
    } else if (cmd.type === 'shuffle') {
      shuffleOn = p.shuffle != null ? !!p.shuffle : !shuffleOn;
      if (shuffleOn) shuffleUpcomingQueue();
      else queueChangedLocal();
      saveQueueState();
      ack();
    } else if (cmd.type === 'repeat') {
      repeatMode = p.repeat != null
        ? Math.max(0, Math.min(2, Number(p.repeat) || 0))
        : (repeatMode + 1) % 3;
      saveQueueState();
      ack();
    } else if (cmd.type === 'infinity') {
      const enabled = p.enabled != null ? !!p.enabled
        : !P.get('set_autoplay_radio', true);
      P.set('set_autoplay_radio', enabled);
      if (enabled) fillQueue();
      ack();
    } else if (cmd.type === 'volume') {
      const level = CN.volumeAfter(
        Math.round(volumeLevel * 100), p);
      clearTimeout(cnVolumeTimer);
      setVolumePercent(level, {});
      console.log('[lilhub-connect] volume aplicado '
        + level + '%');
      ack();
    } else if (['select', 'playSong', 'queue', 'queueAdd',
        'queueMove', 'queueRemove', 'queueClearUpcoming',
        'queueShuffle'].includes(cmd.type)) {
      const out = CN.applyQueueCommand(queue, queueAt, cmd);
      if (out.changed) {
        queue = out.queue;
        queueAt = out.index;
        queueChangedLocal();
        if (out.shuffle != null) shuffleOn = !!out.shuffle;
        if (out.repeat != null)
          repeatMode = Math.max(0,
            Math.min(2, Number(out.repeat) || 0));
        if (cmd.type === 'queueShuffle') {
          shuffleOn = true;
          shuffleUpcomingQueue();
        }
        if (cmd.type === 'select'
            || cmd.type === 'playSong') {
          playSong({ fresh: true, bypassGate: true,
            remote: true });
        } else {
          saveQueueState();
          ack();
        }
      } else {
        ack();
      }
    } else {
      /* Tipo desconhecido: ack confirma sem aplicar. */
      ack();
    }
  } catch (e) {
    ack();
  }
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  updateMusicUi();
}
function cnUpdateFollowerUi(posMsOverride) {
  if (!cnIsFollower()) return;
  const s = currentSong();
  if (!s) return;
  const posMs = posMsOverride != null
    ? posMsOverride : cnFollowerPosMs();
  const durSec = audio().duration || s.duration || s.dur || 0;
  $('#mb-cur').textContent = fmtT(posMs / 1000);
  if (durSec) {
    $('#mb-dur').textContent = fmtT(durSec);
    if (document.activeElement !== $('#mb-seek'))
      $('#mb-seek').value = Math.floor(
        posMs / 1000 / durSec * 1000);
  }
  const npSeek = $('#np-seek');
  if (npSeek && durSec
      && document.activeElement !== npSeek) {
    npSeek.value = Math.floor(posMs / 1000 / durSec * 1000);
    const npEl = $('#nowplaying');
    if (npEl) npEl.style.setProperty('--np-progress',
      (posMs / 1000 / durSec * 100) + '%');
    npWavePaint(posMs / 1000 / durSec);
    $('#np-cur').textContent = fmtT(posMs / 1000);
    $('#np-dur').textContent = fmtT(durSec);
  }
}
/* Seletor de aparelhos + dialogo de conflito (mesma tela). */
function openDevicesModal(mode, opts) {
  const o = opts || {};
  const conflict = mode === 'conflict';
  const session = cnSession();
  const profileId = cnProfileId();
  const online = cnEnabled()
    ? cnOnlineDevices(profileId)
      .filter(d => d.deviceId !== msDeviceId())
    : [];
  const activeId = session ? session.activeDeviceId : '';
  const activeName = session
    ? cnDisplayName(session.deviceName || session.deviceModel
      ? session : cnDoc.now.devices[activeId]) : '';
  const minePlaying = cnLocalPlaying() && cnIsActiveMe();
  const rows = [];
  if (conflict && session) {
    rows.push('<button class="choice" data-dev="continue">'
      + icon('devices') + '<span>Continuar em '
      + esc(activeName) + '<small>Este PC fica mudo, com a '
      + 'fila sincronizada</small></span></button>');
    rows.push('<button class="choice" data-dev="here">'
      + icon('devices') + '<span>Ouvir neste aparelho'
      + '<small>' + esc(activeName)
      + ' pausa e a música vem pra cá</small></span></button>');
  } else {
    rows.push('<button class="choice'
      + (activeId === msDeviceId() ? ' on' : '')
      + '" data-dev="here">' + icon('devices')
      + '<span>Este aparelho · ' + esc(cnMyDisplayName())
      + '<small>' + esc(cnDeviceSubtitle({
          deviceName: cnMyDisplayName(),
          deviceModel: cnMyModel(),
          deviceNickname: cnMyNickname(), platform: 'pc' },
        minePlaying ? 'Tocando aqui agora'
          : activeId === msDeviceId()
            ? 'Ativo aqui, pausado' : 'Online'))
      + '</small></span></button>');
  }
  online.forEach(d => {
    const isActive = d.deviceId === activeId;
    const transferring = cnPendingHandoff
      && cnPendingHandoff.targetDeviceId === d.deviceId
      && cnPendingHandoff.profileId === profileId;
    const state = transferring ? 'Transferindo…'
      : isActive && session && session.playing
        ? 'Tocando agora'
        : isActive ? 'Ativo, pausado' : 'Online';
    rows.push('<button class="choice' + (isActive ? ' on' : '')
      + '" data-dev="' + esc(d.deviceId) + '">'
      + icon('devices') + '<span>'
      + esc(cnUniqueDisplay(d, online))
      + '<small>' + esc(cnDeviceSubtitle(d, state))
      + '</small></span></button>');
  });
  if (!conflict)
    rows.push('<button class="choice" data-dev="nickname">'
      + icon('devices') + '<span>Apelido deste aparelho'
      + '<small>' + esc(cnMyNickname()
        ? 'Aparece como ' + cnMyNickname() + ' · '
          + cnMyRealName()
        : 'Sem apelido · aparece como ' + cnMyRealName())
      + '</small></span></button>');
  if (conflict && session && session.playing)
    rows.push('<button class="choice" data-dev="pause-remote">'
      + icon('pause') + '<span>Pausar em ' + esc(activeName)
      + '</span></button>');
  let note = '';
  if (!cnEnabled())
    note = guestActive()
      ? 'Como convidado, a música toca só neste PC. Entre '
        + 'na sua conta pra ouvir em outro aparelho.'
      : 'Entre na sua conta e ligue a sincronização pra '
        + 'ouvir em outro aparelho. Neste PC toca só aqui.';
  else if (!online.length)
    note = 'Nenhum outro aparelho online neste perfil agora. '
      + 'Abra o Lil Hub no celular ou na TV com o mesmo '
      + 'perfil pra transferir.';
  openModal((o.back ? npMenuBackHtml('Aparelhos', '') : '')
    + '<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">'
    + (conflict ? 'Onde você quer ouvir?' : 'Aparelhos')
    + '</h1>'
    + (conflict && session && session.song
      ? '<p class="sub" style="text-align:left">'
        + esc(session.song.title) + ' está tocando em '
        + esc(activeName) + '.</p>' : '')
    + (note ? '<p class="sub" style="text-align:left">'
      + esc(note) + '</p>' : '')
    + '<div class="choice-list">' + rows.join('')
    + '</div></div>', false, o.anchor
      ? { anchor: o.anchor, returnFocus: o.returnFocus }
      : undefined);
  if (o.back) bindNpMenuBack(o.back);
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      const dev = b.dataset.dev;
      closeModal();
      if (dev === 'continue') {
        cnPendingPlay = null;
        musicWantPlay = false;
        playback.pauseAll();
        cnAdoptedKey = '';
        cnApply();
        updateMusicUi();
      } else if (dev === 'here') {
        if (!conflict && cnIsActiveMe()) return;
        cnClaimHere();
      } else if (dev === 'nickname') {
        promptModal('Apelido deste aparelho',
          'Ex.: PC do quarto (vazio volta ao nome real)',
          v => {
            const nick = String(v || '').trim()
              .replace(/\s+/g, ' ').slice(0, 40);
            P.set('connect_device_nickname', nick);
            toast(nick
              ? 'Este aparelho agora aparece como '
                + nick + '.'
              : 'Apelido removido. Vale o nome real: '
                + cnMyRealName() + '.');
            if (cnEnabled()) { cnLastHeartbeatAt = 0; cnHeartbeat(); }
            updateMusicUi();
          }, { initial: cnMyNickname(),
            allowEmpty: true,
            anchor: o.anchor,
            returnFocus: o.returnFocus });
      } else if (dev === 'pause-remote') {
        cnPauseRemote();
      } else {
        const target = online.find(d => d.deviceId === dev);
        if (target) cnTransferTo(target);
      }
    };
  });
}
/* ---------- Cast pra TV (player de video) ----------
   Mesmo comando castVideo do Android, dentro de
   sessions[perfil].command do music_now (sem campo novo):
   payload allowlist so com identidade do titulo,
   temporada, episodio, posicao e playing -- nunca
   URL/token; a TV resolve a fonte dela. Ack da TV em
   ate 20s confirma e pausa aqui; timeout/falha guarda a
   posicao no Continuar assistindo e sincroniza (fallback
   honesto, sem fingir transmissao). Canal ao vivo nao
   transmite; musica transfere a sessao pelo seletor de
   aparelhos. Alvo so TV/projetor online na presenca do
   mesmo perfil; infantil fora da restricao nao sai daqui
   nem entra aqui (receptor abaixo). */
let castBusy = false;
function castContentAllowed() {
  const profile = activeProfileSafe();
  if (!profile || !profile.kids) return true;
  if (!playCtx) return false;
  if (playCtx.it) return kidsAllowedItem(playCtx.it);
  return F.epgChannelAllowed(
    { name: playCtx.title || 'canal',
      group: playCtx.tvGroupName || '' }, profile);
}
function castTvTargets(profileId) {
  return F.castTargets(
    CN.onlineDevices(cnDoc.now, profileId, Date.now()), {
    profileId, myDeviceId: msDeviceId(),
    nowMs: Date.now(), onlineMs: CN.ONLINE_MS });
}
/* DLNA ativo neste PC (TV sem o app): sessao do main
   (proxy efemero). Troca de perfil encerra (cnOnProfile
   Switch) pra conteudo de um perfil nao seguir tocando
   sob outro, infantil incluido; parar sempre pode. */
let dlnaActive = null;
let castModalSeq = 0;
function dlnaCurrentSource(ctx) {
  const s = ctx && ctx.sources && ctx.sources[ctx.at];
  if (!s || !/^https?:\/\//i.test(String(s.url || '')))
    return null;
  return s;
}
function dlnaControlsHtml() {
  if (!dlnaActive) return '';
  const sameProfile = dlnaActive.profileId === cnProfileId();
  const profile = activeProfileSafe();
  const kidsBlocked = !!(profile && profile.kids
    && !dlnaActive.kidsAllowed);
  const canControl = sameProfile && !kidsBlocked;
  return '<div class="choice-list" id="dlna-controls">'
    + '<div class="choice on">' + icon('cast')
    + '<span>' + esc(dlnaActive.name)
    + '<small id="dlna-status">Transmitindo sem o app'
    + (dlnaActive.title
      ? ' · ' + esc(dlnaActive.title) : '')
    + '</small></span></div>'
    + (canControl
      ? '<div style="display:flex;gap:8px;flex-wrap:wrap">'
        + '<button class="choice" data-dlna="pause" '
        + 'style="width:auto;flex:1">Pausar</button>'
        + '<button class="choice" data-dlna="play" '
        + 'style="width:auto;flex:1">Continuar</button>'
        + '<button class="choice" data-dlna="back30" '
        + 'style="width:auto;flex:1">Voltar 30s</button>'
        + '<button class="choice" data-dlna="fwd30" '
        + 'style="width:auto;flex:1">Avançar 30s</button>'
        + (dlnaActive.hasVolume
          ? '<button class="choice" data-dlna="vol-down" '
            + 'style="width:auto;flex:1">Volume −</button>'
            + '<button class="choice" data-dlna="vol-up" '
            + 'style="width:auto;flex:1">Volume +</button>'
          : '')
        + '</div>'
      : '<p class="sub">Controles ficam no perfil que '
        + 'começou a transmissão. Dá pra parar daqui.</p>')
    + '<button class="choice" data-dlna="stop">'
    + icon('cast') + '<span>Parar transmissão'
    + '<small>Encerra o proxy local neste PC</small>'
    + '</span></button></div>';
}
function wireDlnaControls() {
  document.querySelectorAll('#modal [data-dlna]')
    .forEach(b => {
      b.onclick = () => dlnaControlUi(b.dataset.dlna);
    });
  if (dlnaActive && window.lilhub
      && window.lilhub.dlnaControl) {
    const seq = castModalSeq;
    window.lilhub.dlnaControl('status').then(st => {
      const el = document.getElementById('dlna-status');
      if (!el || seq !== castModalSeq || !st || !st.ok)
        return;
      const state = /PLAYING/i.test(st.state || '')
        ? 'Tocando' : /PAUSED/i.test(st.state || '')
          ? 'Pausado' : /STOPPED/i.test(st.state || '')
            ? 'Parado na TV' : 'Transmitindo sem o app';
      el.textContent = state
        + (st.durationSec > 0
          ? ' · ' + fmtT(st.positionSec || 0) + ' de '
            + fmtT(st.durationSec) : '')
        + (st.volume != null
          ? ' · volume ' + st.volume : '');
      if (dlnaActive && st.positionSec >= 0)
        dlnaActive.positionSec = st.positionSec;
    }).catch(() => {});
  }
}
async function dlnaControlUi(action) {
  if (!window.lilhub || !window.lilhub.dlnaControl) return;
  if (action === 'stop') {
    await window.lilhub.dlnaControl('stop').catch(() => {});
    dlnaActive = null;
    toast('Transmissão pra TV encerrada.');
    closeModal();
    return;
  }
  if (!dlnaActive) return;
  /* Recheck de perfil/infantil antes de controlar: sessao
     de outro perfil ou conteudo fora do infantil so para. */
  const profile = activeProfileSafe();
  if (dlnaActive.profileId !== cnProfileId()
      || (profile && profile.kids
        && !dlnaActive.kidsAllowed)) {
    toast('Controles ficam no perfil que começou a '
      + 'transmissão.');
    return;
  }
  let cmd = action;
  let value = 0;
  if (action === 'back30' || action === 'fwd30') {
    const st = await window.lilhub.dlnaControl('status')
      .catch(() => null);
    const pos = st && st.ok ? st.positionSec
      : (dlnaActive.positionSec || 0);
    cmd = 'seek';
    value = Math.max(0, pos
      + (action === 'fwd30' ? 30 : -30));
  } else if (action === 'vol-up'
      || action === 'vol-down') {
    const st = await window.lilhub.dlnaControl('status')
      .catch(() => null);
    const vol = st && st.ok && st.volume != null
      ? st.volume : (dlnaActive.volume || 50);
    cmd = 'volume';
    value = Math.max(0, Math.min(100,
      vol + (action === 'vol-up' ? 5 : -5)));
    dlnaActive.volume = value;
  }
  const r = await window.lilhub.dlnaControl(cmd, value)
    .catch(() => null);
  if (!r || !r.ok)
    toast((r && r.error)
      || 'A TV não respondeu ao controle.');
  else if (cmd === 'seek') dlnaActive.positionSec = value;
  wireDlnaControls();
}
async function castToDlna(renderer, ctx, profileId, gen) {
  if (castBusy) return;
  /* Mesmos rechecks do Cast Connect + infantil: conta,
     perfil e titulo iguais aos da escolha. */
  if (playCtx !== ctx || cnProfileId() !== profileId
      || gen !== window.Account.generation()
      || !castContentAllowed()) {
    toast('A transmissão foi cancelada porque a conta, '
      + 'o perfil ou o título mudou.');
    return;
  }
  const source = dlnaCurrentSource(ctx);
  if (!source || !window.lilhub || !window.lilhub.dlnaCast) {
    toast('A fonte atual não dá pra mandar pra TV sem '
      + 'o app.');
    return;
  }
  const v = $('#video');
  castBusy = true;
  try {
    toast('Transmitindo para ' + renderer.name + '…');
    /* URL assinada e headers vao so pro processo
       principal (proxy local); a TV recebe a URL do
       proxy, restrita ao IP dela. Poster limpo igual
       ao Cast Connect (castSafeImage). */
    const r = await window.lilhub.dlnaCast({
      rendererId: renderer.id, url: source.url,
      headers: source.headers || null,
      title: ctx.title || 'Lil Hub',
      poster: F.castSafeImage(ctx.it
        ? (ctx.it.poster || ctx.it.image || '') : ''),
      posSec: Math.max(0, v.currentTime || 0),
      durationSec: v.duration > 0 ? v.duration : 0,
      playing: !v.paused,
      volume: Math.round((v.volume || 0) * 100),
    });
    if (!r || !r.ok) {
      toast((r && r.error)
        || 'A TV não aceitou a transmissão.');
      return;
    }
    dlnaActive = { rendererId: renderer.id,
      name: renderer.name, title: ctx.title || '',
      profileId, kidsAllowed: castContentAllowed(),
      hasVolume: !!r.hasVolume,
      positionSec: Math.max(0, v.currentTime || 0),
      volume: Math.round((v.volume || 0) * 100) };
    if (playCtx === ctx) {
      try { v.pause(); } catch (e) {}
    }
    toast('Transmitindo para ' + renderer.name
      + (r.seekOk === false
        ? ' (a TV não aceitou retomar do mesmo minuto)'
        : '') + '.');
    castBusy = false;
    openCastModal();
  } finally { castBusy = false; }
}
/* Escolha do icone cast, em linguagem leiga: Enviar
   (so o filme vai pra TV, pelo Lil Hub Connect/DLNA)
   ou Espelhar (TV vira monitor, quem faz e o sistema
   do PC -- guia honesto em features.js, sem fingir
   Miracast/AirPlay/Chromecast dentro do app). */
function openCastChoiceModal() {
  if (!playCtx || castBusy) return;
  if (document.fullscreenElement)
    document.exitFullscreen().catch(() => {});
  const profile = activeProfileSafe();
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Mostrar na TV</h1>'
    + '<p class="sub set-modal-sub">Como você quer '
    + 'assistir na TV?</p>'
    + (dlnaActive
      ? '<p class="sub set-modal-sub">Já está '
        + 'transmitindo para ' + esc(dlnaActive.name)
        + '. Em Enviar para TV você controla ou para a '
        + 'transmissão.</p>' : '')
    + '<div class="choice-list">'
    + '<button class="choice" id="cast-choice-send">'
    + icon('cast') + '<span>Enviar para TV '
    + '<small>Só o filme vai pra TV e você continua '
    + 'usando o PC normalmente. Funciona em TV com o '
    + 'Lil Hub aberto nela ou TV DLNA na mesma rede, '
    + 'sem precisar de nada instalado nela.</small>'
    + '</span></button>'
    + '<button class="choice" id="cast-choice-mirror">'
    + icon('devices') + '<span>Espelhar tela'
    + '<small>A TV mostra tudo que aparece neste PC, '
    + 'igual a um monitor. O filme continua tocando '
    + 'aqui e quem espelha é o sistema do PC, não o '
    + 'Lil Hub.</small></span></button>'
    + '</div>'
    + (profile && profile.kids
      ? '<p class="sub set-modal-sub">No perfil '
        + 'infantil, espelhar mostra a tela inteira do '
        + 'PC na TV, inclusive avisos. Enviar manda só '
        + 'o título permitido.</p>' : '')
    + '<button class="link js-close-modal">Fechar</button>'
    + '</div>');
  document.getElementById('cast-choice-send').onclick =
    () => openCastModal();
  document.getElementById('cast-choice-mirror').onclick =
    () => openMirrorGuideModal();
}
function openMirrorGuideModal() {
  const guide = F.castMirrorGuide(
    window.lilhub && window.lilhub.platform);
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Espelhar tela</div>'
    + '<h1 class="set-modal-title">' + esc(guide.title)
    + '</h1>'
    + '<div class="choice-list">'
    + guide.steps.map((step, i) =>
      '<div class="choice">' + icon('check')
      + '<span>Passo ' + (i + 1)
      + '<small>' + esc(step) + '</small></span></div>')
      .join('')
    + '</div>'
    + '<p class="sub set-modal-sub">' + esc(guide.note)
    + '</p>'
    + '<div class="choice-list">'
    + '<button class="choice" id="mirror-to-send">'
    + icon('cast') + '<span>Enviar para TV em vez disso'
    + '<small>Só o filme vai pra TV, pelo Lil Hub.'
    + '</small></span></button></div>'
    + '<button class="link" id="mirror-back">Voltar'
    + '</button>'
    + '<button class="link js-close-modal">Fechar</button>'
    + '</div>');
  document.getElementById('mirror-to-send').onclick =
    () => openCastModal();
  document.getElementById('mirror-back').onclick =
    () => openCastChoiceModal();
}
async function openCastModal() {
  if (!playCtx || castBusy) return;
  if (document.fullscreenElement)
    document.exitFullscreen().catch(() => {});
  const ctx = playCtx;
  const profileId = cnProfileId();
  const gen = window.Account.generation();
  const seq = ++castModalSeq;
  if (cnEnabled()) {
    try {
      await Promise.race([msPoll(),
        new Promise(r => setTimeout(r, 2500))]);
    } catch (e) {}
  }
  if (playCtx !== ctx || cnProfileId() !== profileId
      || gen !== window.Account.generation()) return;
  const targets = castTvTargets(profileId);
  const decision = F.castDecision({
    enabled: cnEnabled(), guest: guestActive(),
    profile: activeProfileSafe(),
    mediaKind: ctx.it ? 'cine' : 'tv',
    contentAllowed: castContentAllowed(), targets });
  /* DLNA nao pede conta (rede local), mas infantil e
     fonte valem igual; canal ao vivo entra pela fonte
     HLS atual, se a TV aceitar. */
  const dlna = F.dlnaDecision({
    profile: activeProfileSafe(),
    contentAllowed: castContentAllowed(),
    mediaKind: ctx.it ? 'cine' : 'tv',
    hasSource: !!dlnaCurrentSource(ctx) });
  const posSec = Math.max(0, $('#video').currentTime || 0);
  const rows = decision.ok ? targets.map((d, i) =>
    '<button class="choice" data-cast="' + i + '">'
    + icon('cast') + '<span>'
    + esc(cnUniqueDisplay(d, targets))
    + '<small>' + esc(cnDeviceSubtitle(d,
        (d.isPlaying ? 'Tocando agora · ' : '')
        + 'Online neste perfil · com o Lil Hub'))
    + '</small>'
    + '</span></button>').join('')
    : '';
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Transmitir pra TV</h1>'
    + '<p class="sub set-modal-sub">'
    + esc((decision.ok
      ? decision.message + ' Posição atual: '
        + fmtT(posSec) + '.'
      : decision.message))
    + '</p>'
    + (rows ? '<div class="choice-list">' + rows + '</div>'
      : '')
    + '<p class="sub set-modal-sub" style="margin-top:14px">'
    + '<b>TV sem o app (DLNA)</b><br>'
    + esc(dlna.ok ? dlna.message : dlna.message)
    + '</p>'
    + (dlnaActive ? dlnaControlsHtml()
      : '<div class="choice-list" id="dlna-list">'
        + (dlna.ok
          ? '<div class="choice">' + icon('cast')
            + '<span>Procurando TVs na rede…'
            + '<small>Mesma rede Wi-Fi/cabo deste PC</small>'
            + '</span></div>'
          : '')
        + '</div>')
    + '<p class="sub set-modal-sub">Chromecast e AirPlay '
    + 'ainda não são suportados nesta versão. No DLNA, '
    + 'algumas TVs recusam MKV/HEVC/HLS e a legenda '
    + 'externa não vai junto.</p>'
    + '<button class="link js-close-modal">Fechar</button>'
    + '</div>');
  document.querySelectorAll('#modal [data-cast]')
    .forEach(b => {
      b.onclick = () => {
        const target = targets[Number(b.dataset.cast)];
        closeModal();
        if (target) castToTv(target, ctx, profileId, gen);
      };
    });
  wireDlnaControls();
  if (!dlna.ok || dlnaActive || !window.lilhub
      || !window.lilhub.dlnaDiscover) return;
  const found = await window.lilhub.dlnaDiscover()
    .catch(() => null);
  /* Modal trocou/fechou ou perfil/titulo mudou: lista
     velha nao entra. */
  if (seq !== castModalSeq || playCtx !== ctx
      || cnProfileId() !== profileId
      || gen !== window.Account.generation()) return;
  const list = document.getElementById('dlna-list');
  if (!list) return;
  const renderers = found && found.ok
    && Array.isArray(found.renderers) ? found.renderers : [];
  if (!renderers.length) {
    list.innerHTML = '<div class="choice">' + icon('cast')
      + '<span>Nenhuma TV DLNA encontrada'
      + '<small>Ligue a TV na mesma rede e ative '
      + 'DLNA/UPnP nela, se tiver essa opção.</small>'
      + '</span></div>';
    return;
  }
  list.innerHTML = renderers.map((r, i) => {
    const same = renderers.filter(o => o.name === r.name
      && String(o.model || '') === String(r.model || ''))
      .length;
    const tail = String(r.udn || r.id || '')
      .replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase();
    const name = same > 1 && tail
      ? r.name + ' · código ' + tail : r.name;
    return '<button class="choice" data-dlna-cast="' + i + '">'
    + icon('cast') + '<span>' + esc(name)
    + '<small>' + esc([r.manufacturer, r.model]
        .filter(Boolean).join(' · ')
      || 'TV na rede local')
    + ' · sem o app</small></span></button>'; }).join('');
  list.querySelectorAll('[data-dlna-cast]').forEach(b => {
    b.onclick = () => {
      const renderer = renderers[Number(b.dataset.dlnaCast)];
      if (renderer) castToDlna(renderer, ctx, profileId, gen);
    };
  });
}
/* Fallback do Cast: posicao no Continuar assistindo +
   sincronizacao, pra retomar na TV no mesmo perfil. */
async function castContinueFallback(target, ctx, posSec,
    durSec, why) {
  saveContinue(ctx.it, ctx.season, ctx.episode,
    posSec, durSec);
  let timer = 0;
  const outcome = await Promise.race([
    window.Account.syncNow(false)
      .then(ok => ok ? 'ok' : 'fail')
      .catch(() => 'fail'),
    new Promise(r => {
      timer = setTimeout(() => r('timeout'), 12000);
    }),
  ]);
  clearTimeout(timer);
  const e2e = window.Account.e2eState
    ? window.Account.e2eState() : {};
  if (outcome === 'ok' && e2e.code !== 'e2e-write-disabled')
    toast(why + ' Guardei a posição: abra Continuar '
      + 'assistindo em ' + cnDisplayName(target)
      + ', no mesmo perfil, pra retomar de '
      + fmtT(posSec) + '.');
  else if (outcome === 'timeout')
    toast(why + ' A sincronização também demorou demais; '
      + 'a posição ficou neste PC. Confira a internet e '
      + 'tente de novo.');
  else
    toast(why + ' Também não consegui sincronizar a '
      + 'posição agora. A reprodução continua neste PC.');
}
async function castToTv(target, ctx, profileId, gen) {
  if (castBusy) return;
  /* Recheck na hora de enviar: conta/perfil/player e
     infantil iguais aos da escolha, alvo ainda online. */
  if (playCtx !== ctx || cnProfileId() !== profileId
      || gen !== window.Account.generation()
      || !castContentAllowed()) {
    toast('A transmissão foi cancelada porque a conta, '
      + 'o perfil ou o título mudou.');
    return;
  }
  if (!castTvTargets(profileId)
      .some(d => d.deviceId === target.deviceId)) {
    toast(cnDisplayName(target) + ' não está mais online '
      + 'neste perfil. Confira o Lil Hub na TV e tente '
      + 'de novo.');
    return;
  }
  const v = $('#video');
  const posSec = Math.max(0, v.currentTime || 0);
  const durSec = v.duration || 0;
  if (!ctx.it || !(durSec > 0)) {
    toast('Não consegui transmitir agora. '
      + 'A reprodução continua neste PC.');
    return;
  }
  const it = ctx.it;
  /* Payload allowlist igual ao Android: identidade do
     titulo + posicao. Nenhuma URL de fonte/token. */
  const payload = {
    item: {
      id: String(it.id || ''),
      kind2: it.kind2 === 'archive' ? 'archive'
        : normType(it.type),
      title: String(it.title || ''),
      origTitle: String(it.origTitle || it.title || ''),
      image: F.castSafeImage(it.poster || it.image || ''),
      backdrop: F.castSafeImage(it.backdrop || ''),
      extra: String(it.extra
        || (it.genres || []).join(', ') || ''),
      extra2: String(it.extra2 || ''),
      ageRating: String(it.ageRating || ''),
      imdbId: String(it.imdbId || ''),
      sub: String(it.sub || [it.year,
        (it.genres || []).join(', ')]
        .filter(Boolean).join(' · ') || ''),
    },
    season: Math.max(1, ctx.season || 1),
    episode: Math.max(1, ctx.episode || 1),
    posMs: Math.round(posSec * 1000),
    playing: !v.paused,
  };
  if (!F.castPayloadClean(payload)
      || !cnCommandAllowed('castVideo', payload).ok) {
    toast('Este título não pode ser transmitido assim. '
      + 'Abra ele na TV, no mesmo perfil.');
    return;
  }
  const command = CN.buildCommand({
    targetDeviceId: target.deviceId,
    originDeviceId: msDeviceId(),
    profileId, type: 'castVideo', payload,
    nowMs: Date.now(),
  });
  if (!command) {
    toast('Não consegui transmitir agora. '
      + 'A reprodução continua neste PC.');
    return;
  }
  castBusy = true;
  try {
    toast('Transmitindo para ' + cnDisplayName(target) + '…');
    const sent = await cnWrite(pid => ({
      device: cnProfileId() === pid
        ? cnDeviceEntry(false, pid) : null,
      command,
    }), { profileId });
    if (!sent) {
      await castContinueFallback(target, ctx, posSec,
        durSec, 'Não consegui mandar a transmissão pra '
          + cnDisplayName(target) + ' agora.');
      return;
    }
    /* Ack da TV (lastCommandId) em ate 20s, igual Android;
       silencio vira timeout + fallback Continuar. */
    const sentAt = command.createdAt;
    for (;;) {
      if (gen !== window.Account.generation()
          || cnProfileId() !== profileId) return;
      const session = cnSessionFor(profileId);
      const state = F.castState(command.commandId,
        session ? session.lastCommandId : '', sentAt,
        Date.now(), F.CAST_TIMEOUT_MS);
      if (state === 'confirmed') {
        toast('Transmitindo para ' + cnDisplayName(target)
          + '.');
        if (playCtx === ctx) {
          try { $('#video').pause(); } catch (e) {}
        }
        return;
      }
      if (state === 'timeout') {
        await castContinueFallback(target, ctx, posSec,
          durSec, cnDisplayName(target) + ' não confirmou a '
            + 'transmissão. Confira se ela está no mesmo '
            + 'perfil (perfil infantil pode bloquear o '
            + 'título).');
        return;
      }
      await new Promise(r => setTimeout(r, 2000));
      if (gen !== window.Account.generation()
          || cnProfileId() !== profileId) return;
      await msPoll().catch(() => {});
    }
  } finally { castBusy = false; }
}
/* Receptor de Cast neste PC: aplica uma vez e confirma.
   Recusa infantil/invalida nao confirma de proposito: quem
   mandou mostra o timeout honesto em vez de "transmitindo"
   (igual a TV Android). Sem URL no payload: a fonte e
   resolvida aqui, com os addons/perfil deste PC. */
function maybeApplyCastCommand(session, now) {
  try {
    if (!session || !session.command
        || session.command.type !== 'castVideo') return false;
    const me = msDeviceId();
    if (session.command.targetDeviceId !== me
        || session.command.originDeviceId === me)
      return false;
    const verdict = CN.validateCommand(session.command, {
      profileId: cnProfileId(), myDeviceId: me,
      nowMs: now, lastCommandId: cnLastAckedCommandId,
      seen: cnSeenCommands,
    });
    if (!verdict.ok) {
      if (verdict.command
          && verdict.reason === 'duplicate') {
        /* Duplicado: confirma de novo, sem reabrir. */
        cnLastAckedCommandId = verdict.command.commandId;
        cnPublishAck(session, verdict.command.commandId,
          { cast: true });
        return true;
      }
      if (verdict.command && verdict.reason === 'expired') {
        cnSeenCommands.add(verdict.command.commandId);
        return true;
      }
      return false; // outro perfil/alvo: isolamento manda
    }
    const cmd = verdict.command;
    cnSeenCommands.add(cmd.commandId);
    if (cnSeenCommands.size > 100)
      cnSeenCommands.delete(
        cnSeenCommands.values().next().value);
    const p = cmd.payload || {};
    if (!F.castPayloadClean(p)) {
      toast('Recebi um pedido de transmissão inválido '
        + 'e ignorei.');
      return true;
    }
    const m = p.item;
    const it = ptPrepare({
      id: m.id, type: normType(m.kind2), title: m.title,
      origTitle: m.origTitle || m.title, poster: m.image,
      backdrop: m.backdrop || m.image, syn: '',
      genres: String(m.extra || '').split(',')
        .map(x => x.trim()).filter(Boolean),
      year: (String(m.sub || '')
        .match(/(19|20)\d\d/) || [''])[0],
      rating: 0, ageRating: m.ageRating || '',
      imdbId: m.imdbId
        || (String(m.id).startsWith('tt') ? m.id : ''),
    });
    if (!kidsAllowedItem(it)) {
      toast('Este título não está disponível no perfil '
        + 'infantil deste PC.');
      return true;
    }
    const season = Math.max(1, p.season || 1);
    const episode = Math.max(1, p.episode || 1);
    const posSec = Math.max(0, (p.posMs || 0) / 1000);
    toast('Recebendo transmissão de outro aparelho…');
    playTitle(it, season, episode, 'dubbed', null,
      undefined, posSec);
    if (!p.playing) {
      const itemId = it.id;
      setTimeout(() => {
        try {
          if (playCtx && playCtx.it
              && playCtx.it.id === itemId)
            $('#video').pause();
        } catch (e) {}
      }, 2500);
    }
    cnLastAckedCommandId = cmd.commandId;
    cnPublishAck(session, cmd.commandId, { cast: true });
    return true;
  } catch (e) { return false; }
}
/* Troca de perfil (sincrona via sync.js; msTick e so rede
   de seguranca): o perfil anterior e liberado se eu era o
   ativo dele, todo estado otimista/ack/adocao dele some, e
   nada dele e publicado/comandado no perfil novo. Tocando
   local: a musica continua e o gate do perfil novo decide
   (dialogo se outro aparelho toca nele). Seguidor/pausado
   adotado: a fila do anterior sai da tela e o poll adota a
   do perfil novo. */
function cnOnProfileSwitch(prev, next) {
  if (!prev || !next || prev === next) return;
  const wasActiveMe = cnIsActiveMeFor(prev);
  const wasPlaying = cnLocalPlaying();
  const wasFollower = !!cnSessionFor(prev)
    && !wasActiveMe && !wasPlaying;
  cnGateSeq++;
  abortSmartDownloads('profile');
  scheduleSmartDownloads(8000);
  if (dlnaActive) {
    dlnaActive = null;
    if (window.lilhub && window.lilhub.dlnaControl)
      window.lilhub.dlnaControl('stop').catch(() => {});
  }
  if (cnPendingPlay
      && !$('#modal').classList.contains('hidden'))
    closeModal();
  cnPendingPlay = null;
  cnOptimistic = null;
  cnPresencePin = null;
  cnPendingHandoff = null;
  cnCommandTimeoutNotified = '';
  precacheUrls.clear();
  precacheGen++;
  cnSeenCommands.clear();
  cnLastAckedCommandId = '';
  cnPolled = false;
  cnLastRemoteQueueSig = '';
  cnAdoptedKey = '';
  cnAdoptedCommandId = '';
  cnMySessionUpdatedAt = 0;
  cnMyCommandId = '';
  cnClaimPending = false;
  cnPublishedQueueSig = '';
  cnLastHeartbeatAt = 0;
  cnLastSessionPublishAt = 0;
  cnQueueNeedsUpgrade = false;
  clearTimeout(cnSeekTimer);
  clearTimeout(cnVolumeTimer);
  cnVolumePending = null;
  msPrevSongId = null;
  msPrevQueueSig = null;
  msPrevWant = false;
  cnProfileSeen = next;
  if (wasActiveMe) cnReleaseProfile(prev);
  if (wasFollower && currentSong()) {
    nextGen++;
    musicWantPlay = false;
    playback.pauseAll();
    const clip = $('#np-clip');
    if (clip) clip.pause();
    queue = [];
    queueAt = -1;
    loadedSongId = '';
    clearMusicResume();
    lyricLines = []; lyricTimes = []; plainLines = [];
    lyricFor = '';
    lyricState = 'none';
    lyricVersion++;
    lyricFetchSeq++;
    lyricClock = null;
    $('#musicbar').classList.add('hidden');
    if (!$('#nowplaying').classList.contains('hidden'))
      closeNowPlaying();
    drawSidePanel();
  }
  if (!cnEnabled()) { updateMusicUi(); return; }
  if (wasPlaying) {
    const pending = cnCapturePending({ kind: 'resume' });
    cnGateForPlay(pending).then(g => {
      if (g === 'play' && cnProfileId() === next)
        cnPublishSession({ force: true });
    });
  } else {
    msLastPollAt = 0;
    msPoll();
  }
  cnHeartbeat();
  updateMusicUi();
}
function msTick() {
  if (!cnEnabled()) return;
  const now = Date.now();
  const profileId = cnProfileId();
  if (cnProfileSeen && profileId !== cnProfileSeen)
    cnOnProfileSwitch(cnProfileSeen, profileId);
  cnProfileSeen = profileId;
  if (msPending && !msVideoBusy()) {
    msPending = false;
    cnApply();
  }
  const pollEvery = cnIsActiveMe() && cnLocalPlaying()
    ? 1500 : 2500;
  if (now - msLastPollAt >= pollEvery) msPoll();
  cnHeartbeat();
  cnCheckHandoffAndCommandTimeout();
  if (cnIsFollower()) {
    cnUpdateFollowerUi();
    updateMusicUi();
  }
  const cur = currentSong();
  if (!cur) { msPrevSongId = null; msPrevQueueSig = null; return; }
  const want = musicWantPlay;
  const pos = cnLocalPosMs();
  const sig = msQueueSig();
  let changed = false;
  if (msPrevSongId !== null
      && (cur.id !== msPrevSongId || want !== msPrevWant))
    changed = true;
  if (!changed && msPrevSongId !== null
      && cur.id === msPrevSongId && want === msPrevWant
      && audio().readyState >= 2 && !crossfading) {
    const expected = msPrevPos + (msPrevWant ? now - msPrevPosAt : 0);
    if (Math.abs(pos - expected) > 3500) changed = true;
  }
  const queueChanged = msPrevQueueSig !== null
    && sig !== msPrevQueueSig;
  msPrevSongId = cur.id; msPrevWant = want;
  msPrevPos = pos; msPrevPosAt = now; msPrevQueueSig = sig;
  if (!cnIsActiveMe() && !cnClaimPending) return;
  if ((changed || queueChanged) && now > msApplyingUntil) {
    cnPublishSession({ force: queueChanged });
    return;
  }
  if (want && now - cnLastSessionPublishAt
      >= CN.SESSION_PUBLISH_MS)
    cnPublishSession({ heartbeat: true });
}
function msStart() {
  if (msTimer) return;
  cnProfileSeen = cnProfileId();
  msTimer = setInterval(msTick, 1000);
  msPoll();
  cnHeartbeat();
}
/* Troca de identidade: heartbeat/poll param, snapshot e
   comando pendente somem, escrita/poll atrasados da conta
   anterior sao descartados pela geracao (cnWrite/msPoll). */
function cnResetConnect() {
  clearInterval(msTimer);
  msTimer = 0;
  cnDoc = CN.parseDoc(null, null);
  cnSnapshotAt = 0;
  cnPolled = false;
  cnPollPromise = null;
  cnWriteChain = Promise.resolve();
  cnQueueNeedsUpgrade = false;
  cnPublishedQueueSig = '';
  cnLastHeartbeatAt = 0;
  cnLastSessionPublishAt = 0;
  cnMySessionUpdatedAt = 0;
  cnMyCommandId = '';
  cnClaimPending = false;
  cnAdoptedCommandId = '';
  cnLastRemoteQueueSig = '';
  cnAdoptedKey = '';
  cnPendingPlay = null;
  cnGateSeq++;
  cnPollToken++;
  clearTimeout(cnSeekTimer);
  clearTimeout(cnVolumeTimer);
  cnVolumePending = null;
  cnProfileSeen = '';
  msLeader = '';
  msLastRemoteAt = 0;
  msLastPollAt = 0;
  msPending = false;
  msPrevSongId = null;
  msPrevQueueSig = null;
  msPrevWant = false;
  if (typeof cnOptimistic !== 'undefined') cnOptimistic = null;
  cnPresencePin = null;
  cnPendingHandoff = null;
  cnCommandTimeoutNotified = '';
  if (typeof cnSeenCommands !== 'undefined')
    cnSeenCommands.clear();
  if (typeof cnLastAckedCommandId !== 'undefined')
    cnLastAckedCommandId = '';
}

/* Modos da fila (igual Spotify): 'radio'/'artist' = so a
   musica clicada entra, o resto e autoplay parecido com ela;
   'context'/'ordered' = a lista inteira e o contexto
   (album/playlist/busca/top do artista), marcada com
   contextQueue pra sobreviver a restauracao e virar a
   semente do autoplay quando o contexto acabar. */
function playQueue(songs, at, mode) {
  const list = (songs || []).filter(s => s && s.id);
  if (!list.length) return;
  if (cnIsFollower()) {
    /* Seguidor escolhe a faixa no ativo, sem tocar aqui. */
    const idx = Math.max(0, Math.min(Number(at) || 0,
      list.length - 1));
    const from = Math.max(0, idx - 5);
    const slice = list.slice(from, from + 80);
    cnFollowerCommand('playSong', {
      song: window.LilData.songJson(list[idx]),
      queue: slice.map(x => window.LilData.songJson(x)),
      index: idx - from, shuffle: shuffleOn,
      repeat: repeatMode,
    }, { playing: true, posMs: 0 }, () => {
      queue = slice.slice();
      queueAt = idx - from;
      queueChangedLocal();
      musicWantPlay = false;
      playback.pauseAll();
      loadedSongId = '';
      setMusicResume(0, list[idx].id);
      showMusicBar(list[idx]);
    });
    return;
  }
  queueMode = mode || 'radio';
  if (queueMode === 'context' || queueMode === 'ordered') {
    queue = list.map(s => Object.assign({}, s,
      { contextQueue: true, manualQueue: !!s.manualQueue,
        queueReason: '' }));
    queueAt = Math.max(0, Math.min(Number(at) || 0,
      queue.length - 1));
  } else {
    const clicked = list[Math.max(0, Math.min(Number(at) || 0,
      list.length - 1))];
    queue = [Object.assign({}, clicked,
      { contextQueue: false, manualQueue: !!clicked.manualQueue,
        queueReason: '' })];
    queueAt = 0;
  }
  if (queueMode !== 'artist') artistRadio = null;
  queueChangedLocal();
  npSideWanted = true;
  // Clicou numa musica: do comeco, sem minuto guardado.
  playSong({ fresh: true });
}
const proxyUrl = cand => 'lhmedia://s/?u='
  + encodeURIComponent(cand.url)
  + (cand.ua ? '&ua=' + encodeURIComponent(cand.ua) : '');
let resolveCache = {};
/* Pré-cache silencioso em disco (main): atual + próximas,
   um de cada vez, teto por perfil. Aqui só o mapa da
   sessão conta+perfil+faixa -> arquivo; sem tocar nada. */
const precacheUrls = new Map();
let precacheGen = 0;
const precacheKey = (scope, profileId, id) =>
  scope + '|' + profileId + '|' + id;
function precacheUrlFor(song) {
  if (!song || !song.id) return '';
  if (kidsActive() && !F.kidsMusicAllowed(song,
      activeProfileSafe())) return '';
  return precacheUrls.get(precacheKey(
    window.Account.scope(), activeProfileId(), song.id))
    || '';
}
function precacheCandidate(song) {
  const url = precacheUrlFor(song);
  return url ? { url, label: 'pre-cache', direct: true,
    precache: true } : null;
}
/* Local (manual ou inteligente) sempre primeiro, de
   qualquer origem: Busca/Inicio/Biblioteca/Playlist/
   Album/Fila/Recomendacoes passam por playQueue/playSong
   e caem aqui. A candidata carrega dono/arquivo/geracao
   so em memoria pra remover a entrada se estiver
   quebrada, sem vazar pra log/UI/persistencia. */
function localCandidate(song) {
  const dl = downloadedEntry('music', song.id);
  if (!dl) return null;
  return { url: dl.url, label: 'offline', direct: true,
    offline: true, smart: dl.smart === true,
    file: dl.file,
    profile: dl.profile
      || window.Profiles.list()[0].id,
    gen: window.Account.generation(),
    scope: window.Account.scope() };
}
/* Arquivo local corrompido/ausente: tira so a entrada do
   dono (arquivo so se nenhum outro perfil aponta pra
   ele), limpa o cache de resolucao e o fallback pro
   servidor segue silencioso, sem loop. */
function removeBrokenLocal(song, cand) {
  if (!song || !cand || cand.label !== 'offline') return;
  if (cand.gen !== window.Account.generation()) return;
  const entry = downloadIndex('music').find(x =>
    x.id === song.id && x.state === 'done'
    && x.file === cand.file
    && String(x.profile || '') === String(cand.profile));
  delete resolveCache[song.id];
  if (!entry) return;
  removeDownloadEntry('music', song.id, cand.profile);
  smartRecordFail(cand.profile, song.id);
  deleteDownloadFileIfFree(entry, cand.scope)
    .catch(() => {});
  if (view === 'downloads')
    rerenderPreservingScroll($('#view'),
      () => renderDownloads($('#view')));
}
function precacheDropLocal(song) {
  if (!song || !song.id) return;
  const scope = window.Account.scope();
  const profileId = activeProfileId();
  precacheUrls.delete(precacheKey(scope, profileId, song.id));
  if (window.lilhub.precacheDrop)
    window.lilhub.precacheDrop(song.id, scope, profileId)
      .catch(() => {});
}
const resolveJobs = new Map(), resolveTimers = new Map();
let qualityUpgrading = false;
/* Resultado real da fonte (primeiro audio/falha/troca)
   alimenta a saude no processo principal. So fonte, classe
   de rede, tempo e tipo — nunca faixa, titulo ou URL. */
function reportStreamOutcome(cand, ok, ms, kind, swap) {
  try {
    if (!window.lilhub.ytmReport || !cand) return;
    window.lilhub.ytmReport({
      source: SR.sourceOf(cand), net: streamNetClass(),
      ok: !!ok, swap: !!swap,
      ms: Math.round(ms || 0), kind: kind || '',
      qualityKbps: SR.qualityOf(cand),
    }).catch(() => {});
  } catch (e) {}
}
function resolveSong(s, fresh, opts) {
  if (!s || !s.id)
    return Promise.resolve({ audio: [], video: [] });
  if (!fresh && resolveCache[s.id]) {
    const cachedRes = resolveCache[s.id];
    const first = cachedRes.audio && cachedRes.audio[0];
    if (!first || first.label !== 'offline'
        || downloadedEntry('music', s.id))
      return Promise.resolve(cachedRes);
    delete resolveCache[s.id];
  }
  /* Local valido e sem clipe pedido: nao resolve no
     servidor a toa. Resultado local nao entra no cache
     (nao envenena deteccao de clipe/fallback depois). */
  if (opts && opts.localOnly && !fresh) {
    const local = localCandidate(s);
    if (local) return Promise.resolve({
      audio: [local], video: [],
      meta: { winnerSource: 'OFFLINE', winnerMs: 0,
        localOnly: true } });
  }
  const running = resolveJobs.get(s.id);
  if (running) {
    // fresh espera o atual terminar e resolve de novo do zero
    return fresh ? running.then(() => resolveSong(s, true))
      : running;
  }
  const gen = window.Account.generation();
  const job = (async () => {
    const local = localCandidate(s);
    let res = await window.lilhub.ytmResolve(s.id,
      streamNetClass(), weakNetOn()).catch(() => null);
    if (!res || !Array.isArray(res.audio))
      res = { audio: [], video: [] };
    if (!Array.isArray(res.video)) res.video = [];
    if (local) res.audio.unshift(local);
    else {
      const cached = precacheCandidate(s);
      if (cached) res.audio.unshift(cached);
    }
    if (res.audio.length
        && gen === window.Account.generation()) {
      resolveCache[s.id] = res;
      clearTimeout(resolveTimers.get(s.id));
      resolveTimers.set(s.id, setTimeout(() => {
        delete resolveCache[s.id];
        resolveTimers.delete(s.id);
      }, 30 * 60 * 1000));
    }
    return res;
  })().finally(() => {
    if (resolveJobs.get(s.id) === job) resolveJobs.delete(s.id);
  });
  resolveJobs.set(s.id, job);
  return job;
}
/* Corrida no play: early = primeiro stream util (toca ja),
   full = lista completa em segundo plano (cache/pre-carga/
   clipe como antes + candidato de upgrade). Cache e offline
   vencem na hora, sem esperar resolver nenhum. O resultado
   parcial nunca entra no cache: so o full cacheia, com a
   mesma trava de geracao de conta do resolveSong. */
function resolveSongEarly(s) {
  if (!s || !s.id)
    return { early: Promise.resolve(
      { audio: [], video: [] }),
      full: Promise.resolve({ audio: [], video: [] }) };
  if (resolveCache[s.id])
    return { early: Promise.resolve(resolveCache[s.id]),
      full: resolveSong(s) };
  const local = localCandidate(s);
  const cached = local ? null : precacheCandidate(s);
  if (local || cached) {
    /* Clipe explicito (preferencia ligada ou So Clipe)
       mantem a resolucao completa em segundo plano, sem
       bloquear o audio local; sem clipe pedido, servidor
       so entra se o local quebrar (fallback no play). */
    const clipWanted = clipPref || onlyClips;
    const full = local && !clipWanted
      ? resolveSong(s, false, { localOnly: true })
      : resolveSong(s);
    return { early: Promise.resolve({
      audio: [local || cached], video: [],
      meta: { winnerSource: local ? 'OFFLINE' : 'PRE-CACHE',
        winnerMs: 0, pending: true } }), full };
  }
  const full = resolveSong(s);
  const early = (async () => {
    let res = null;
    try {
      res = window.lilhub.ytmResolveEarly
        ? await window.lilhub.ytmResolveEarly(s.id,
            streamNetClass(), weakNetOn())
        : await full;
    } catch (e) { res = null; }
    if (!res || !Array.isArray(res.audio))
      res = { audio: [], video: [] };
    if (!Array.isArray(res.video)) res.video = [];
    return res;
  })();
  return { early, full };
}
/* Pre-carregamento das proximas (igual Android): enquanto
   uma toca, as 3 seguintes ja resolvem a fonte em segundo
   plano, uma de cada vez pra nao comer rede, e a proxima
   imediata ja carrega o comeco do audio no elemento ocioso.
   Mexeu na fila, reajusta sozinho e cancela quem saiu:
   assinatura das proximas muda, o trabalho velho para e o
   audio pre-carregado errado e descartado. */
let shuffleNextAt = -1;
function shuffleUpcomingQueue() {
  for (let i = queue.length - 1; i > queueAt + 1; i--) {
    const j = queueAt + 1
      + Math.floor(Math.random() * (i - queueAt));
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }
  queueChangedLocal();
}
function upcomingIndexes() {
  if (!queue.length || queueAt < 0 || repeatMode === 2)
    return [];
  shuffleNextAt = -1;
  const out = [];
  for (let i = 1; i <= 3; i++) {
    let at = queueAt + i;
    if (at >= queue.length) {
      if (repeatMode !== 1) break;
      at = at % queue.length;
      if (at === queueAt) break;
    }
    out.push(at);
  }
  return out;
}
const preloadSig = () => {
  const cur = currentSong();
  return (cur ? cur.id : '') + '|' + shuffleOn + '|'
    + repeatMode + '|' + upcomingIndexes()
      .map(i => queue[i] && queue[i].id).join('|');
};
let preloadTimer = 0, preloadDoneSig = '', preloadRunSig = '';
function schedulePreload() {
  cancelStalePreload();
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(runPreload, 400);
}
async function runPreload() {
  const sig = preloadSig();
  if (!sig || sig === preloadDoneSig || sig === preloadRunSig)
    return;
  const cur = currentSong();
  if (!cur || cnIsFollower()) return;
  const idxs = upcomingIndexes();
  const planIds = F.precachePlan({
    currentId: cur.id,
    upcomingIds: idxs.map(i => queue[i] && queue[i].id),
    weak: weakNetOn(),
  });
  const byId = new Map(queue.map(x => [x.id, x]));
  const plan = planIds.map(id => byId.get(id)).filter(Boolean);
  if (!plan.length) { preloadDoneSig = sig; return; }
  preloadRunSig = sig;
  const gen = queueGen;
  const accountGen = window.Account.generation();
  const scope = window.Account.scope();
  const profileId = activeProfileId();
  const stale = () => preloadSig() !== sig
    || !CN.generationCurrent(gen, queueGen)
    || accountGen !== window.Account.generation()
    || profileId !== activeProfileId();
  try {
    /* Espera a atual e depois cada próxima, em sequência:
       nada toca, nada avisa, um download por vez pra não
       disputar rede com o que está tocando. */
    for (const song of plan) {
      if (stale()) return;
      if (kidsActive() && !F.kidsMusicAllowed(song,
          activeProfileSafe())) continue;
      let cachedUrl = precacheUrlFor(song);
      if (!cachedUrl && !downloadedEntry('music', song.id)
          && window.lilhub.precacheGet) {
        const hit = await window.lilhub.precacheGet(
          song.id, scope, profileId).catch(() => null);
        if (stale()) return;
        if (hit && hit.ok && hit.url) {
          cachedUrl = hit.url;
          precacheUrls.set(
            precacheKey(scope, profileId, song.id), hit.url);
        }
      }
      const localCand = localCandidate(song);
      const res = localCand || cachedUrl
        ? { audio: [localCand || precacheCandidate(song)],
            video: [] }
        : await resolveSong(song).catch(() => null);
      if (stale()) return;
      if (!cachedUrl && !downloadedEntry('music', song.id)
          && res && Array.isArray(res.audio)
          && window.lilhub.precachePut) {
        const streamUrls = res.audio.filter(c => c
          && !c.precache && c.label !== 'offline'
          && c.url && !String(c.url).startsWith('file:'));
        if (streamUrls.length) {
          const put = await window.lilhub.precachePut({
            id: song.id, scope, profileId,
            urls: streamUrls, keepIds: planIds,
          }).catch(() => null);
          if (stale()) return;
          if (put && put.ok && put.url) {
            cachedUrl = put.url;
            precacheUrls.set(
              precacheKey(scope, profileId, song.id),
              put.url);
          }
        }
      }
      /* Próxima imediata já carregada no elemento ocioso,
         pausada: a troca de faixa começa na hora. */
      const nextIdx = idxs[0];
      if (nextIdx != null && queue[nextIdx]
          && queue[nextIdx].id === song.id
          && !crossfading && musicWantPlay) {
        const cand = cachedUrl
          ? { url: cachedUrl, direct: true, precache: true }
          : res && res.audio && res.audio[0];
        if (cand) preloadAudioStart(song, weakNetOn()
          && !cand.precache
          ? F.weakAudioOrder(res.audio)[0] : cand);
      }
    }
    if (!stale()) preloadDoneSig = sig;
  } finally {
    if (preloadRunSig === sig) preloadRunSig = '';
    if (preloadSig() !== preloadDoneSig) schedulePreload();
  }
}
function preloadAudioStart(song, cand) {
  const b = otherAudio();
  /* Ocioso ocupado preparando upgrade de qualidade. */
  if (crossfading || qualityUpgrading) return;
  if (!b.paused) { playback.stopOther(); return; }
  if (b.dataset.preloadedFor === song.id && b.src) return;
  b.onerror = null;
  b.onended = null;
  b.onloadedmetadata = null;
  b.preload = 'auto';
  b.dataset.preloadedFor = song.id;
  b.src = cand.direct ? cand.url : proxyUrl(cand);
  b.load();
}
function cancelStalePreload() {
  if (crossfading || qualityUpgrading) return;
  const b = otherAudio();
  /* Ocioso tocando fora do crossfade e duplicacao: teardown. */
  if (!b.paused) { playback.stopOther(); return; }
  const idxs = upcomingIndexes();
  const next = idxs.length ? queue[idxs[0]] : null;
  if (b.dataset.preloadedFor
      && (!next || b.dataset.preloadedFor !== next.id)) {
    CN.teardownElement(b, null);
  }
}
function prefetchNextSong() { schedulePreload(); }
function maybePrepareNext() {
  const a = audio(), s = currentSong();
  if (!s || a.paused || crossfading) return;
  cancelStalePreload();
  schedulePreload();
}
async function playSong(opts) {
  opts = opts || {};
  const s = currentSong();
  if (!s) return;
  /* Gate Connect: outro aparelho do mesmo perfil tocando =
     pergunta antes de qualquer audio local (fila pedida fica
     capturada pro dialogo). Auto-avanco/transferencia pra ca
     vem com bypassGate. */
  if (!opts.bypassGate) {
    const gate = await cnGateForPlay(
      cnCapturePending({ kind: 'playSong',
        fresh: !!opts.fresh }));
    if (gate !== 'play') return;
    if (currentSong() !== s) {
      console.log('[lilhub-audio] stale discard');
      return;
    }
  }
  if (opts.fresh) clearMusicResume();
  else if (queueResumeSongId !== s.id) clearMusicResume();
  musicWantPlay = true;
  musicLoadingWant(true);
  /* Pre-carregada no ocioso: toca nele, mas o anterior sofre
     teardown ANTES (era aqui que os dois tocavam juntos). */
  const preloaded = !opts.intoOther
    && otherAudio().dataset.preloadedFor === s.id
    && otherAudio().src && otherAudio().paused;
  crossfading = false;
  setGain(0, 1); setGain(1, 1);
  const begun = playback.begin(!!opts.intoOther || preloaded);
  const gen = begun.seq;
  /* let: a troca progressiva vira a chave pro elemento
     ocioso sem mudar token/fila/Connect. */
  let a = begun.el;
  delete a.dataset.preloadedFor;
  a.dataset.songId = s.id;
  bindAudioHandlers(a);
  if (loadedSongId !== s.id) a.pause();
  else if (opts.fresh) { try { a.currentTime = 0; } catch (e) {} }
  const clip = $('#np-clip');
  if (clip) clip.pause();
  clipMode = false; clipUrl = '';
  cancelClipSchedule();
  if (clipPrewarmEl
      && clipPrewarmEl.dataset.songId !== s.id)
    dropClipPrewarm();
  showMusicBar(s);
  addHistory(s);
  recordSongTaste(s, 0.5, 'play');
  if (!sessionPlayed.includes(s.id)) sessionPlayed.unshift(s.id);
  sessionPlayed.length = Math.min(sessionPlayed.length, 60);
  ensureLyrics(s);
  /* Audio primeiro: clipe so depois do audio estavel. */
  scheduleClipAfterAudio(s, gen);
  /* Corrida: toca no primeiro stream util (early) sem
     esperar o resolver lento; o full chega atras e pode
     virar troca de qualidade/confianca sem reiniciar. */
  const streamRace = resolveSongEarly(s);
  let fullMerged = false;
  let res = await streamRace.early;
  if (weakNetOn() && res && res.audio)
    res = Object.assign({}, res,
      { audio: F.weakAudioOrder(res.audio) });
  if (playback.stale(gen)) return;
  if (res.meta) console.log('[lilhub-stream] winner='
    + (res.meta.winnerSource || 'none') + ' ms='
    + (res.meta.winnerMs || 0) + ' q='
    + (res.meta.qualityKbps || 0) + ' pending='
    + !!res.meta.pending + ' net=' + streamNetClass());
  let tried = 0, freshTried = false, candSeq = 0;
  let currentCand = null, candStarted = false;
  let upgradeDone = false;
  const failedLabels = new Set();
  /* Cortou no meio (fonte morreu): proxima candidata na
     posicao atual, sem recomecar e sem voltar pra que
     acabou de falhar. */
  function midTrackFail() {
    if (!playback.isCurrent(gen) || a.currentTime < 3)
      return;
    if (currentCand) {
      failedLabels.add(currentCand.label);
      if (currentCand.precache) precacheDropLocal(s);
      if (currentCand.label === 'offline')
        removeBrokenLocal(s, currentCand);
      reportStreamOutcome(currentCand, false, 0, 'error');
    }
    setMusicResume(a.currentTime, s.id);
    candStarted = false;
    const rest = res.audio.filter(c =>
      !failedLabels.has(c.label));
    res = Object.assign({}, res, { audio: weakNetOn()
      ? F.weakAudioOrder(rest)
      : SR.orderCandidates(rest, { weak: false }) });
    tried = 0;
    tryCand();
  }
  /* Full atrasado: funde candidatas novas (indices antigos
     estaveis pro fallback) e, se houver ganho real, troca
     no elemento ocioso preservando posicao/estado/fila. */
  const onFullRes = async fullRes => {
    fullMerged = true;
    if (!fullRes || !Array.isArray(fullRes.audio)) return;
    if (playback.stale(gen) || currentSong() !== s) return;
    const known = new Set(res.audio.map(c =>
      c.label + '|' + c.url));
    fullRes.audio.forEach(c => {
      if (!known.has(c.label + '|' + c.url))
        res.audio.push(c);
    });
    if (fullRes.video && fullRes.video.length)
      res.video = fullRes.video;
    if (upgradeDone || qualityUpgrading || !currentCand
        || currentCand.precache
        || currentCand.label === 'offline')
      return;
    const pool = res.audio.filter(c =>
      !c.precache && c.label !== 'offline'
      && !failedLabels.has(c.label));
    const better = SR.betterCandidate(currentCand, pool,
      { weak: weakNetOn() });
    if (!better) return;
    if (!candStarted) {
      /* Ainda nao comecou: pula direto pra melhor, sem
         troca de elemento. */
      const idx = res.audio.indexOf(better);
      if (idx < 0) return;
      tried = idx;
      candSeq++;
      tryCand();
      return;
    }
    const from = a, to = otherAudio();
    qualityUpgrading = true;
    let out;
    try {
      out = await SR.executeSwap({
        from, to,
        url: better.direct ? better.url : proxyUrl(better),
        timeoutMs: weakNetOn() ? 8000 : 5000,
        state: { current: currentCand, candidate: better,
          weak: weakNetOn(), crossfading,
          follower: cnFollowerPlaying(), clip: clipMode },
        isCurrent: () => playback.isCurrent(gen)
          && currentSong() === s && !crossfading
          && !cnFollowerPlaying(),
        prepare: el => {
          CN.teardownElement(el, null);
          bindAudioHandlers(el);
          el.dataset.songId = s.id;
          el.dataset.playSeq = String(gen);
          el.volume = volumeLevel;
        },
        setGain: (el, v) =>
          setGain(audios().indexOf(el), v),
        teardown: el => {
          if (el !== audio()) CN.teardownElement(el, null);
        },
        finish: el => {
          playback.finishCrossfade(audios().indexOf(el));
          a = el;
          bindAudioHandlers(el);
          el.dataset.songId = s.id;
          el.dataset.playSeq = String(gen);
          loadedSongId = s.id;
        },
      });
    } finally {
      qualityUpgrading = false;
    }
    if (playback.stale(gen) || currentSong() !== s) return;
    if (out && out.swapped) {
      upgradeDone = true;
      currentCand = better;
      candSeq++;
      a.onerror = midTrackFail;
      reportStreamOutcome(better, true, out.ms, '', true);
      console.log('[lilhub-stream] swap='
        + SR.sourceOf(better) + ' q=' + SR.qualityOf(better)
        + ' pos=' + Math.round(out.pos) + ' resume='
        + out.resume + ' ms=' + out.ms);
      updateMusicUi();
    } else if (out && out.kind === 'swap') {
      failedLabels.add(better.label);
      reportStreamOutcome(better, false, 0, 'swap', true);
      console.log('[lilhub-stream] swap-failed source='
        + SR.sourceOf(better));
    }
    schedulePreload();
  };
  streamRace.full.then(onFullRes).catch(() => {});
  const tryCand = async () => {
    if (playback.stale(gen)) return;
    const cand = res.audio[tried++];
    if (!cand) {
      if (!fullMerged) {
        await streamRace.full.catch(() => null);
        if (playback.stale(gen)) return;
        const stream = res.audio.filter(c => c
          && !c.precache && c.label !== 'offline'
          && !failedLabels.has(c.label));
        if (stream.length) {
          res = Object.assign({}, res, { audio: stream });
          tried = 0;
          tryCand();
          return;
        }
      }
      // Todas falharam: re-resolve do zero uma vez (URL vencida/
      // fonte intermitente) antes de pular a musica.
      if (!freshTried) {
        freshTried = true;
        delete resolveCache[s.id];
        res = await resolveSong(s, true).catch(() => res);
        if (weakNetOn() && res && res.audio)
          res = Object.assign({}, res,
            { audio: F.weakAudioOrder(res.audio) });
        if (playback.stale(gen)) return;
        tried = 0;
        if (res.audio.length) { tryCand(); return; }
      }
      recordPlayError('musica', 'Música não tocou: '
        + (s.title || ''));
      toast('Não tocou agora, pulando…');
      setTimeout(() => {
        if (playback.isCurrent(gen)) nextSong(true);
      }, 500);
      return;
    }
    const mySeq = ++candSeq;
    let advanced = false;
    const candT0 = performance.now();
    currentCand = cand;
    candStarted = false;
    const fail = kind => {
      // onerror + play() rejeitado disparam juntos: avancar uma
      // vez so (antes pulava o candidato bom seguinte).
      if (advanced || mySeq !== candSeq) return;
      if (playback.stale(gen)) return;
      advanced = true;
      failedLabels.add(cand.label);
      if (cand.precache) precacheDropLocal(s);
      if (cand.label === 'offline')
        removeBrokenLocal(s, cand);
      reportStreamOutcome(cand, false,
        performance.now() - candT0, kind || 'error');
      if (a.currentTime > 0.7)
        setMusicResume(a.currentTime, s.id);
      dropMeta();
      tryCand();
    };
    loadedSongId = s.id;
    const candUrl = cand.direct ? cand.url : proxyUrl(cand);
    if (a.src !== candUrl) a.src = candUrl;
    a.volume = volumeLevel;
    /* Por propriedade, nao addEventListener: nao acumula. */
    const onMeta = () => {
      if (a.onloadedmetadata === onMeta)
        a.onloadedmetadata = null;
      if (!playback.isCurrent(gen)) return;
      if (queueResumeSongId === s.id && queueResumeSec > 0.7
          && a.duration > queueResumeSec + 2)
        a.currentTime = queueResumeSec;
      clearMusicResume();
    };
    a.onloadedmetadata = onMeta;
    if (a.readyState >= 1 && queueResumeSongId === s.id
        && queueResumeSec > 0.7
        && a.duration > queueResumeSec + 2) {
      a.currentTime = queueResumeSec;
      clearMusicResume();
    }
    const dropMeta = () => {
      if (a.onloadedmetadata === onMeta)
        a.onloadedmetadata = null;
    };
    // Watchdog curto: fonte que nao comeca cai pra proxima
    // sem esperar validacao nenhuma (internet fraca espera
    // mais). play() pendente ja marca paused=false, entao
    // quem manda e candStarted/readyState, nao paused.
    setTimeout(() => {
      if (playback.isCurrent(gen) && mySeq === candSeq
          && !advanced && !candStarted && musicWantPlay
          && a.readyState < 3) fail('watchdog');
    }, Math.min(weakNet().audioWatchdogMs,
      weakNetOn() ? 20000 : 7000));
    a.onerror = () => fail('error');
    a.play().then(() => {
      dropMeta();
      if (playback.stale(gen)) {
        /* Obsoleto nao deixa audio orfao tocando. */
        if (a !== audio()) CN.teardownElement(a, null);
        return;
      }
      if (mySeq === candSeq) {
        advanced = true; // tocando: erro tardio nao troca a fonte
        candStarted = true;
        musicLoadingWant(false);
        reportStreamOutcome(cand, true,
          performance.now() - candT0, '');
        console.log('[lilhub-stream] first-audio source='
          + SR.sourceOf(cand) + ' q=' + SR.qualityOf(cand)
          + ' ms=' + Math.round(performance.now() - candT0));
        a.onerror = midTrackFail;
        prefetchNextSong();
      }
    }).catch(() => fail('error'));
  };
  tryCand();
  saveQueueState();
  fillQueue();
  if (cnClaimPending || opts.remote || cnIsActiveMe()) {
    cnPublishSession({ force: true });
    cnClaimPending = false;
  }
  updateMusicUi();
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function showMusicBar(s) {
  $('#musicbar').classList.remove('hidden');
  const mbPrev = $('#mb-cover').dataset.songId || '';
  setCoverEl($('#mb-cover'), s, 226);
  $('#mb-cover').dataset.songId = s.id;
  if (mbPrev && mbPrev !== s.id
      && coverAnimNow(cnEffectivePlaying()).crossfadeMs > 0) {
    const mb = $('#mb-cover');
    mb.classList.remove('cover-in');
    void mb.offsetWidth;
    mb.classList.add('cover-in');
  }
  applyCoverAnim();
  $('#mb-title').textContent = s.title;
  $('#mb-artist').textContent = s.artist;
  $('#mb-dur').textContent = fmtT(s.duration || s.dur);
}
let volumeLevel = 0.9;
function pauseMusic() {
  musicWantPlay = false;
  musicLoadingWant(false);
  if (crossfading) finishCrossfadeInstant();
  playback.pauseAll();
  const clip = $('#np-clip');
  if (clip) clip.pause();
  updateMusicUi();
}
async function toggleMusicPlay() {
  const a = audio();
  if (!currentSong()) return;
  if (cnIsFollower()) {
    const playing = cnEffectivePlaying();
    cnFollowerCommand(playing ? 'pause' : 'play', {},
      { playing: !playing,
        posMs: cnFollowerPosMs() });
    return;
  }
  ensureEq();
  if (!a.paused || crossfading) {
    pauseMusic();
    cnPublishSession({ force: true });
    return;
  }
  /* Retomada passa pelo gate: seguidor nao toca junto,
     dialogo oferece continuar la / ouvir aqui / pausar la. */
  const gate = await cnGateForPlay(
    cnCapturePending({ kind: 'resume' }));
  if (gate !== 'play') { updateMusicUi(); return; }
  musicWantPlay = true;
  musicLoadingWant(true);
  /* Fonte carregada de outra faixa (troca ainda resolvendo):
     nunca retomar o audio velho atras da UI nova. */
  if (!a.src || loadedSongId !== currentSong().id) {
    playSong({ bypassGate: true });
  } else {
    bindAudioHandlers(a);
    playback.stopOther();
    a.play().catch(() => {});
    scheduleClipAfterAudio(currentSong(), playback.seq);
    cnPublishSession({ force: true });
    cnClaimPending = false;
  }
  updateMusicUi();
}
async function nextSong(auto, opts) {
  opts = opts || {};
  if (sleepEndOfTrack && auto) { sleepFire(); return; }
  if (auto && cnFollowerPlaying()) return;
  if (!auto && !opts.command && cnIsFollower()) {
    const at = Math.min(queue.length - 1, queueAt + 1);
    cnFollowerCommand('next', {},
      { playing: true, posMs: 0 }, () => {
        if (queue[at]) {
          queueAt = at;
          musicWantPlay = false;
          playback.pauseAll();
          loadedSongId = '';
          setMusicResume(0, queue[at].id);
          showMusicBar(queue[at]);
        }
      });
    return;
  }
  if (!auto && !opts.command
      && !playback.tryAdvance('manual', null, Date.now()))
    return;
  if (opts.command)
    playback.noteManualAdvance(Date.now());
  const myNext = ++nextGen;
  const cur = currentSong();
  if (!auto && cur && audio().currentTime > 3
      && audio().currentTime < 30)
    recordSongTaste(cur, -0.5, 'skip');
  if (auto && cur) recordSongTaste(cur, 1, 'complete');
  if (repeatMode === 2 && auto) {
    playback.stopOther();
    audio().currentTime = 0;
    audio().play().catch(() => {});
    return;
  }
  let at = queueAt + 1;
  if (shuffleOn && queue.length > 2) {
    const up = upcomingIndexes();
    at = up.length ? up[0] : at;
    shuffleNextAt = -1;
  }
  if (onlyClips) {
    for (let i = at; i < Math.min(queue.length, at + 12); i++) {
      if (await hasClip(queue[i])) { at = i; break; }
      if (myNext !== nextGen) {
        console.log('[lilhub-audio] stale discard');
        return;
      }
    }
  }
  if (at >= queue.length) {
    await fillQueue();
    if (myNext !== nextGen) {
      console.log('[lilhub-audio] stale discard');
      return;
    }
    if (queueAt + 1 >= queue.length) {
      if (repeatMode === 1) at = 0;
      else { pauseMusic(); cnPublishSession({ force: true }); return; }
    } else at = queueAt + 1;
  }
  queueAt = at;
  playSong({ fresh: true, bypassGate: !!auto });
  if (onlyClips) setTimeout(() => {
    if (!cnFollowerPlaying()) setClipMode(true);
  }, 600);
}
function prevSong() {
  const a = audio();
  if (cnIsFollower()) {
    const restart = cnFollowerPosMs() > 4000;
    const at = restart ? queueAt
      : Math.max(0, queueAt - 1);
    cnFollowerCommand('prev', {},
      { playing: cnEffectivePlaying(), posMs: 0 }, () => {
        if (queue[at]) {
          queueAt = at;
          musicWantPlay = false;
          playback.pauseAll();
          loadedSongId = '';
          setMusicResume(0, queue[at].id);
          showMusicBar(queue[at]);
        }
      });
    return;
  }
  if (a.currentTime > 4) { a.currentTime = 0; return; }
  if (queueAt > 0) { queueAt--; playSong({ fresh: true }); }
}
let musicUiRowSig = '';
function setPlayIcon(el, playing) {
  if (!el) return;
  const want = playing ? 'pause' : 'play';
  if (el.dataset.playIcon !== want) {
    el.dataset.playIcon = want;
    el.innerHTML = icon(want);
  }
}
function updateMusicUi() {
  const s = currentSong();
  publishMpris(false);
  /* Seguidor: playing vem da sessao remota (otimista ate o
     ack), nunca do audio local pausado. Vale pras 3
     superficies: musicbar, tela cheia e painel. */
  const playing = cnEffectivePlaying();
  if (coverAnimSig !== [coverStyle(),
      CA.levelOf(coverStyle(), coverAnimCtx()),
      playing, coverIntensity(), playerPreset()]
      .join('|')) applyCoverAnim();
  syncScrollPad();
  setPlayIcon($('#mb-play'), playing);
  setPlayIcon($('#np-play'), playing);
  setPlayIcon($('#side-play'), playing);
  const liked = !!(s && isLiked(s));
  const mbLike = $('#mb-like');
  if (mbLike.dataset.liked !== String(liked)) {
    mbLike.dataset.liked = String(liked);
    mbLike.innerHTML = icon(liked ? 'heartFill' : 'heart');
  }
  mbLike.classList.toggle('on', liked);
  const sideBtn = $('#mb-side');
  if (sideBtn) sideBtn.classList.toggle('on', npSideWanted && !!s);
  const remote = $('#mb-remote');
  const label = cnRemoteLabel();
  if (remote && remote.textContent !== label) {
    remote.textContent = label;
    remote.classList.toggle('hidden', !label);
  }
  /* Aparelhos nas 3 superficies: mesmo estado ligado e
     rotulo com onde esta tocando/pausado. */
  ['#mb-devices', '#np-devices', '#side-devices'].forEach(sel => {
    const btn = $(sel);
    if (!btn) return;
    btn.classList.toggle('on', !!label);
    btn.setAttribute('aria-pressed', label ? 'true' : 'false');
    btn.title = label || 'Aparelhos';
  });
  /* Volume do ativo refletido na barra do seguidor; arrasto
     ainda nao enviado (coalescencia) manda no slider. */
  const session = cnRemoteSession();
  if (session) {
    const vol = $('#mb-vol');
    const level = cnVolumePending
      ? cnVolumePending.level
      : cnOptimisticHere()
        && cnOptimistic.volume != null
        && !CN.commandExpired(cnOptimistic.command,
          Date.now())
      ? cnOptimistic.volume
      : session.volume;
    if (vol && level != null
        && document.activeElement !== vol
        && Number(vol.value) !== CN.clampVolume(level))
      vol.value = CN.clampVolume(level);
  }
  /* Varredura das linhas so quando faixa/playing muda:
     msTick do seguidor chama isto a cada segundo. */
  const rowSig = (s ? s.id : '') + '|' + playing;
  if (rowSig !== musicUiRowSig) {
    musicUiRowSig = rowSig;
    document.querySelectorAll('.song[data-song-id], '
      + '.mcard[data-song-id]').forEach(row => {
      const isCur = !!(s && row.dataset.songId === s.id);
      row.classList.toggle('playing', isCur);
      row.classList.toggle('paused', isCur && !playing);
      const pb = row.querySelector('.mplay');
      if (pb) setPlayIcon(pb, isCur && playing);
    });
  }
  if (npSideWanted) {
    const like = $('#side-like');
    if (s && like
        && like.dataset.liked !== String(liked)) {
      like.dataset.liked = String(liked);
      like.classList.toggle('on', liked);
      like.innerHTML = icon(liked ? 'heartFill' : 'heart')
        + (liked ? 'Curtida' : 'Curtir');
    }
  }
}
/* ---------- letra sincronizada (LRCLIB, igual Android) ---
   Lista inteira clicavel: ativa branca, vizinhas suaves,
   scroll acompanha a posicao efetiva (audio local ou posicao
   interpolada do seguidor). Sem sincronia = letra estatica
   rotulada, sem fingir destaque. Estrutura so reconstrui
   quando a letra muda (lyricVersion); tick so troca classe,
   scroll e fracao cantada. */
let lyricLines = [], lyricTimes = [], plainLines = [], lyricFor = '';
let lyricState = 'none'; /* loading|synced|plain|none */
let lyricVersion = 0, lyricFetchSeq = 0;
let lyricActiveIdx = -2, lyricUserScrollUntil = 0;
function cleanTrackTitle(t) {
  return String(t || '')
    .replace(/\([^)]*(official|video|audio|lyrics|visualizer)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '').trim();
}
/* LRC completo: varios timestamps na mesma linha, [offset:],
   tags de palavra <mm:ss.xx>, fora de ordem e duplicados. */
function parseLrc(synced) {
  const rows = [];
  let offsetMs = 0;
  String(synced || '').split('\n').forEach(line => {
    const off = line.match(/\[offset:\s*([+-]?\d+)\]/i);
    if (off) { offsetMs = Number(off[1]) || 0; return; }
    const stamps = [...line.matchAll(
      /\[(\d+):(\d+)(?:\.(\d+))?\]/g)];
    if (!stamps.length) return;
    const text = line.replace(/\[(\d+):(\d+)(?:\.(\d+))?\]/g, '')
      .replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    stamps.forEach(m => {
      const t = Number(m[1]) * 60 + Number(m[2])
        + (m[3] ? Number((m[3] + '00').slice(0, 3)) / 1000 : 0);
      rows.push({ t, text });
    });
  });
  rows.sort((a, b) => a.t - b.t);
  const times = [], lines = [];
  rows.forEach(r => {
    const t = Math.max(0, r.t - offsetMs / 1000);
    if (times.length && Math.abs(times[times.length - 1] - t) < 0.01
        && lines[lines.length - 1] === r.text) return;
    times.push(t);
    lines.push(r.text);
  });
  return { times, lines };
}
function lyricCandidateScore(x, s, artist, title, dur) {
  if (!x || !x.syncedLyrics) return Infinity;
  let score = dur && x.duration
    ? Math.abs(Number(x.duration) - dur) * 4 : 8;
  const normEq = (a, b) => norm(a || '') === norm(b || '');
  if (!normEq(x.trackName, title)) score += 6;
  if (!normEq(x.artistName, artist)) score += 6;
  if (s.album && x.albumName)
    score += normEq(x.albumName, s.album) ? -3 : 3;
  return score;
}
async function fetchLyrics(s) {
  const seq = ++lyricFetchSeq;
  lyricLines = []; lyricTimes = []; plainLines = [];
  lyricFor = s.id;
  lyricState = 'loading';
  lyricVersion++;
  lyricActiveIdx = -2;
  lyricClock = null;
  const artist = String(s.artist || '').split(',')[0].trim();
  const title = cleanTrackTitle(s.title);
  /* Duracao real do audio carregado manda: o metadado da
     busca pode ser do video (intro/outro) e a letra de
     outra versao dessincroniza a musica inteira. */
  const realDur = loadedSongId === s.id && audio().duration
    ? audio().duration : 0;
  const dur = Math.round(realDur || s.duration || s.dur || 0);
  const [o, arr] = await Promise.all([
    getJson('https://lrclib.net/api/get?artist_name='
      + encodeURIComponent(artist) + '&track_name='
      + encodeURIComponent(title)
      + (s.album ? '&album_name=' + encodeURIComponent(s.album) : '')
      + (dur ? '&duration=' + dur : ''), 10000),
    getJson('https://lrclib.net/api/search'
      + '?artist_name=' + encodeURIComponent(artist)
      + '&track_name=' + encodeURIComponent(title), 10000),
  ]);
  if (seq !== lyricFetchSeq || lyricFor !== s.id) return;
  const cands = [o].concat(Array.isArray(arr) ? arr : [])
    .filter(x => x && (x.syncedLyrics || x.plainLyrics));
  let best = null, bestScore = Infinity, bestPlain = null;
  cands.forEach(x => {
    const score = lyricCandidateScore(x, s, artist, title, dur);
    if (score < bestScore) { bestScore = score; best = x; }
    if (!bestPlain && x.plainLyrics
        && norm(x.trackName || '') === norm(title))
      bestPlain = x;
  });
  let parsed = best && best.syncedLyrics
    ? parseLrc(best.syncedLyrics) : { times: [], lines: [] };
  if (!parsed.lines.length) {
    const plain = (bestPlain && bestPlain.plainLyrics)
      || (o && o.plainLyrics) || '';
    plainLines = String(plain).split('\n')
      .map(x => x.trim()).filter(Boolean);
  }
  lyricTimes = parsed.times;
  lyricLines = parsed.lines;
  lyricState = lyricLines.length ? 'synced'
    : plainLines.length ? 'plain' : 'none';
  lyricVersion++;
  lyricActiveIdx = -2;
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  updateLyricsUi(true);
}
function ensureLyrics(s, force) {
  if (!s || !s.id) return;
  if (lyricFor === s.id && lyricState === 'none'
      && P.get('set_karaoke', true)) force = true;
  if (lyricFor === s.id && !force) return;
  if (lyricFor === s.id && lyricState === 'loading') return;
  fetchLyrics(s);
}
/* Posicao que a tela mostra: seguidor = interpolada remota
   (otimista inclusa), local = currentTime do elemento ativo. */
function effectivePosSec() {
  if (cnIsFollower()) return cnFollowerPosMs() / 1000;
  const s = currentSong();
  if (s && loadedSongId === s.id && !crossfading)
    return audio().currentTime || 0;
  if (s && queueResumeSongId === s.id) return queueResumeSec || 0;
  return audio().currentTime || 0;
}
/* Ajuste fino por musica (menu Mais > Letra): fonte com
   intro diferente desloca tudo; o ajuste fica guardado
   so pra aquela faixa. Positivo adianta a letra. */
function lyricOffsets() {
  try {
    return JSON.parse(localStorage.getItem(
      'pc_lyric_offsets_v1') || '{}') || {};
  } catch (e) { return {}; }
}
function lyricOffsetSec(song) {
  const s = song || currentSong();
  if (!s || !s.id) return 0;
  const ms = Number(lyricOffsets()[s.id]) || 0;
  return Math.max(-10, Math.min(10, ms / 1000));
}
function setLyricOffsetSec(song, sec) {
  if (!song || !song.id) return;
  const map = lyricOffsets();
  const ms = Math.round(Math.max(-10,
    Math.min(10, sec)) * 1000);
  if (ms) map[song.id] = ms; else delete map[song.id];
  const keys = Object.keys(map);
  if (keys.length > 300)
    keys.slice(0, keys.length - 300)
      .forEach(k => delete map[k]);
  try {
    localStorage.setItem('pc_lyric_offsets_v1',
      JSON.stringify(map));
  } catch (e) {}
  lyricClock = null;
  updateLyricsUi(true);
}
/* Relogio da letra: currentTime pode andar em degraus;
   interpola com performance.now entre amostras e ancora
   de novo a cada leitura real (seek/pausa/troca resetam
   pela divergencia). Desconta a latencia de saida do
   WebAudio: o som ouvido sai depois do currentTime. */
let lyricClock = null;
function lyricPosSec() {
  const raw = effectivePosSec();
  const s = currentSong();
  const playing = cnEffectivePlaying();
  const now = performance.now();
  let pos = raw;
  if (playing && s && lyricClock
      && lyricClock.id === s.id) {
    const predicted = lyricClock.pos
      + (now - lyricClock.at) / 1000
        * (audio().playbackRate || 1);
    if (Math.abs(predicted - raw) <= 0.35)
      pos = Math.max(raw, predicted);
  }
  lyricClock = playing && s
    ? { id: s.id, pos: raw, at: now } : null;
  let latency = 0;
  if (!cnIsFollower() && !clipMode && actx)
    latency = Math.min(0.3,
      actx.outputLatency || actx.baseLatency || 0);
  return Math.max(0, pos - latency + lyricOffsetSec(s));
}
/* Fim cantado da linha: nao estica ate a proxima quando
   ha pausa instrumental; estima pelo tamanho do texto. */
function lyricSungEnd(idx) {
  const start = lyricTimes[idx];
  const next = idx + 1 < lyricTimes.length
    ? lyricTimes[idx + 1] : start + 4;
  const chars = String(lyricLines[idx] || '')
    .replace(/\s+/g, '').length;
  const sung = Math.max(0.9, chars / 13.5 + 0.35);
  return start + Math.min(next - start, sung);
}
function lyricIndexAt(pos) {
  let lo = 0, hi = lyricTimes.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lyricTimes[mid] <= pos) { ans = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  return ans;
}
function lyricWordProgress(frac, total, start, len) {
  if (!total || !len) return 0;
  return Math.max(0, Math.min(1,
    (frac * total - start) / len));
}
function lyricLineHtml(line) {
  if (!line) return icon('note');
  let start = 0;
  return String(line).split(/(\s+)/).map(part => {
    const at = start;
    start += part.length;
    if (!part || /^\s+$/.test(part)) return esc(part);
    return '<span class="lyr-word" data-lyr-start="' + at
      + '" data-lyr-len="' + part.length + '">'
      + esc(part) + '</span>';
  }).join('');
}
function lyricsListHtml(compact) {
  if (lyricState === 'loading')
    return '<div class="lyr-state">Buscando a letra…</div>';
  if (lyricState === 'synced' && lyricLines.length) {
    return '<div class="lyr-scroll" data-lyr-version="'
      + lyricVersion + '"><div class="lyr-pad"></div>'
      + lyricLines.map((l, i) =>
        '<button type="button" class="lyr-line" data-lyr-t="'
        + lyricTimes[i] + '" data-lyr-i="' + i
        + '" data-lyr-total="' + String(l || '').length + '">'
        + lyricLineHtml(l) + '</button>').join('')
      + '<div class="lyr-pad"></div></div>';
  }
  if (lyricState === 'plain' && plainLines.length) {
    return '<div class="lyr-plain-tag">Letra sem sincronia'
      + '</div><div class="lyr-scroll lyr-static">'
      + plainLines.map(l => '<div class="lyr-line static">'
        + esc(l) + '</div>').join('') + '</div>';
  }
  return '<div class="lyr-state">Letra não encontrada'
    + '<small>para esta música</small></div>';
}
function karaokeHtml(pos) {
  if (!P.get('set_karaoke', true)) return '';
  return lyricsListHtml(false);
}
function bindLyricsBox(box) {
  if (!box || box.dataset.lyrBound) return;
  box.dataset.lyrBound = '1';
  box.addEventListener('click', e => {
    const btn = e.target.closest('[data-lyr-t]');
    if (!btn) return;
    const t = Number(btn.dataset.lyrT);
    if (!Number.isFinite(t)) return;
    /* Local busca aqui; seguidor manda seek remoto
       (seekMusicTo ja decide e aplica otimista). */
    seekMusicTo(Math.max(0, t - lyricOffsetSec()));
    lyricUserScrollUntil = 0;
    setTimeout(() => updateLyricsUi(true), 60);
  });
  const hold = () => {
    lyricUserScrollUntil = Date.now() + 4000;
  };
  box.addEventListener('wheel', hold, { passive: true });
  box.addEventListener('touchstart', hold, { passive: true });
}
/* Tick leve da letra: so classe/scroll/fracao quando muda.
   Reconstruir a lista a cada tick matava clique e scroll. */
function updateLyricsUi(force, frameAt) {
  const pos = lyricPosSec();
  const idx = lyricState === 'synced' ? lyricIndexAt(pos) : -1;
  ['#np-lyrics', '#side-lyric'].forEach(sel => {
    const box = $(sel);
    if (!box) return;
    bindLyricsBox(box);
    if (Number(box.dataset.lyrVersion) !== lyricVersion) {
      if (sel === '#np-lyrics'
          && !P.get('set_karaoke', true)) return;
      box.innerHTML = lyricsListHtml(sel === '#side-lyric');
      box.dataset.lyrVersion = String(lyricVersion);
      box.dataset.activeIdx = '-2';
      box._lyrSc = null;
      box._lyrActive = null;
    }
    if (lyricState !== 'synced') return;
    const sc = box._lyrSc && box._lyrSc.isConnected
      ? box._lyrSc : box.querySelector('.lyr-scroll');
    if (!sc) return;
    box._lyrSc = sc;
    if (force || idx !== Number(box.dataset.activeIdx)
        || (idx >= 0 && !box._lyrActive)) {
      const oldActive = box._lyrActive;
      if (oldActive && oldActive.isConnected)
        oldActive.querySelectorAll('.lyr-word').forEach(w => {
          w.dataset.wfrac = '0';
          w.style.setProperty('--lyr-word-frac', '0%');
        });
      box.dataset.activeIdx = String(idx);
      sc.querySelectorAll('.lyr-line').forEach((el, i) => {
        const d = Math.abs(i - idx);
        el.classList.toggle('on', i === idx);
        el.classList.toggle('near', d === 1);
        el.classList.toggle('far', d >= 3);
        if (i === idx)
          el.setAttribute('aria-current', 'true');
        else el.removeAttribute('aria-current');
      });
      const active = idx >= 0
        ? sc.children[idx + 1] : null;
      box._lyrActive = active;
      if (active && Date.now() > lyricUserScrollUntil) {
        /* offsetTop e relativo ao offsetParent (player),
           nao a lista: usar retangulos mantem a linha ativa
           exatamente no centro, alinhada com a posicao. */
        const ar = active.getBoundingClientRect();
        const sr = sc.getBoundingClientRect();
        const top = sc.scrollTop + (ar.top - sr.top)
          - sc.clientHeight / 2 + ar.height / 2;
        sc.dataset.lyrTarget = String(top);
        if (force) sc.scrollTop = top;
      }
    }
    const active = box._lyrActive;
    if (active && idx >= 0) {
      const start = lyricTimes[idx];
      const end = lyricSungEnd(idx);
      const frac = Math.max(0, Math.min(1,
        (pos - start) / Math.max(0.5, end - start)));
      const pct = Math.round(frac * 1000) / 10;
      if (active.dataset.frac !== String(pct)) {
        active.dataset.frac = String(pct);
        /* Palavra a palavra na ordem do texto: numa linha
           que quebra em duas, a primeira fileira enche
           inteira antes da segunda comecar. */
        const total = Number(active.dataset.lyrTotal) || 0;
        active.querySelectorAll('.lyr-word').forEach(w => {
          const wp = Math.round(lyricWordProgress(frac, total,
            Number(w.dataset.lyrStart) || 0,
            Number(w.dataset.lyrLen) || 0) * 1000) / 10;
          if (w.dataset.wfrac !== String(wp)) {
            w.dataset.wfrac = String(wp);
            w.style.setProperty('--lyr-word-frac', wp + '%');
          }
        });
      }
      /* Rolagem interpolada quadro a quadro (60fps): o alvo
         e o centro da linha ativa; cada frame anda uma
         fracao do caminho, sem reiniciar animacao suave. */
      if (!force && Date.now() > lyricUserScrollUntil
          && sc.dataset.lyrTarget != null) {
        const target = Number(sc.dataset.lyrTarget);
        const diff = target - sc.scrollTop;
        const now = frameAt || performance.now();
        const dt = Math.max(1, Math.min(50,
          now - (sc._lyrFrameAt || now - 16.7)));
        sc._lyrFrameAt = now;
        /* Suavizacao por tempo, nao por quadro: mesma
           velocidade a 60, 120 ou 144Hz. */
        const step = 1 - Math.exp(-dt / 96);
        if (Math.abs(diff) > 0.5)
          sc.scrollTop += diff * step;
        else if (diff) sc.scrollTop = target;
      }
    }
  });
  lyricActiveIdx = idx;
  scheduleLyricsFrame();
}
/* Letra a 60fps: enquanto houver letra sincronizada visivel
   e musica tocando, um requestAnimationFrame atualiza a
   fracao cantada e interpola a rolagem. Pausado/oculto/sem
   letra: o loop para sozinho (tick de 250ms retoma). */
let lyricRafId = 0;
function scheduleLyricsFrame() {
  if (lyricRafId || document.hidden) return;
  if (lyricState !== 'synced' || !lyricLines.length) return;
  const np = $('#nowplaying');
  const npOpen = !np.classList.contains('hidden');
  const lyricVisible = npOpen
    && !np.classList.contains('np-lyrics-off')
    && P.get('set_karaoke', true);
  if (!lyricVisible && !npSideWanted) return;
  if (!cnEffectivePlaying()) return;
  lyricRafId = requestAnimationFrame(frameAt => {
    lyricRafId = 0;
    updateLyricsUi(false, frameAt);
  });
}

/* ---------- videoclipe / So Clipe ---------- */
const clipCache = {};
const clipCands = {};
/* Qualidade do videoclipe (mesma preferencia do Android,
   sincronizada): 0 automatica, 1=720p, 2=480p, 3=360p,
   4=1080p, 5=maxima. No PC a fonte entrega o clipe com
   som junto (ate 720p); escolhe a maior ate o alvo, ou a
   mais perto, e o selo mostra a real. */
const CLIP_Q_NAMES = ['Automática', '720p', '480p', '360p',
  '1080p', 'Máxima'];
function clipQualityPrefPc() {
  return Math.max(0, Math.min(5,
    Number(P.get('set_clip_quality', 0)) || 0));
}
function clipCandHeight(c) {
  if (!c) return 0;
  if (c.height) return c.height;
  if (/\/22$/.test(c.label || '')) return 720;
  if (/\/18$/.test(c.label || '')) return 360;
  return 0;
}
function pickClipCand(cands) {
  const list = (cands || []).filter(c => c && c.url);
  if (!list.length) return '';
  const qp = clipQualityPrefPc();
  let target = qp === 5 ? Infinity : qp === 4 ? 1080
    : qp === 1 ? 720 : qp === 2 ? 480 : qp === 3 ? 360 : 720;
  if (weakNetOn())
    target = Math.min(target, weakNet().clipTargetHeight);
  /* mp4/avc primeiro (decodifica em qualquer PC),
     Invidious por ultimo (latest_version bloqueado). */
  const rank = c => ((c.label || '').startsWith('invidious')
      ? 4 : 0)
    + (String(c.mime || '').includes('mp4') ? 0 : 1);
  const sorted = list.slice().sort((a, b) =>
    (clipCandHeight(b) - clipCandHeight(a))
    || (rank(a) - rank(b)));
  return sorted.find(c => clipCandHeight(c) <= target)
    || sorted[sorted.length - 1];
}
function looksAudioOnly(s) {
  const t = norm(s.title + ' ' + s.artist);
  return /(official audio|audio oficial|lyric|letra|topic|visualizer)/
    .test(t);
}
const clipJobs = new Map();
function hasClip(s) {
  if (!s) return Promise.resolve(false);
  if (s.id in clipCache) return Promise.resolve(!!clipCache[s.id]);
  if (clipJobs.has(s.id)) return clipJobs.get(s.id);
  const job = (async () => {
    if (looksAudioOnly(s)) { clipCache[s.id] = ''; return false; }
    const res = await resolveSong(s);
    clipCands[s.id] = res.video || [];
    const v = pickClipCand(res.video);
    clipCache[s.id] = v ? v : '';
    return !!v;
  })().finally(() => {
    if (clipJobs.get(s.id) === job) clipJobs.delete(s.id);
  });
  clipJobs.set(s.id, job);
  return job;
}
/* Sem canvas no PC (24/12/2026): capa contida em alta
   qualidade com o efeito de movimento escolhido. */
function setupCanvasPc() {}
async function detectClip(s) {
  const had = await hasClip(s);
  if (currentSong() === s
      && !$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  return had;
}
/* Audio primeiro: detectar e pre-aquecer o videoclipe so
   depois do audio tocando estavel (playing + buffer
   confortavel, ou local). Troca rapida de faixa cancela
   pelo token de playback; janela oculta, player
   minimizado, seguidor, internet fraca, economia e
   pressao de memoria bloqueiam a pre-carga automatica
   (clipe explicito passa). Os bytes pre-aquecem num
   elemento de video oculto reutilizavel, mudo, sem
   persistir nem logar URL assinada; setClipMode/
   mountClip adotam o mesmo elemento e sincronizam. */
let clipPrewarmEl = null;
let clipScheduleToken = 0;
let clipScheduleTimer = 0;
function clipMemoryLow() {
  const mem = Number(navigator.deviceMemory) || 0;
  if (mem > 0 && mem <= 1) return true;
  try {
    const pm = performance.memory;
    if (pm && pm.jsHeapSizeLimit > 0)
      return pm.usedJSHeapSize / pm.jsHeapSizeLimit > 0.85;
  } catch (e) {}
  return false;
}
function clipGateNow(explicit) {
  const conn = navigator.connection || {};
  return F.clipPreloadGate({
    hidden: !!document.hidden,
    minimized: $('#nowplaying').classList
      .contains('hidden'),
    follower: cnFollowerPlaying(),
    offline: navigator.onLine === false,
    weak: weakNetOn(),
    saveData: !!conn.saveData,
    memoryLow: clipMemoryLow(),
    explicit: !!explicit,
  });
}
function dropClipPrewarm() {
  if (!clipPrewarmEl) return;
  const el = clipPrewarmEl;
  clipPrewarmEl = null;
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch (e) {}
  el.remove();
}
function cancelClipSchedule() {
  clipScheduleToken++;
  clearTimeout(clipScheduleTimer);
}
/* Deteccao sem rede quando a resolucao ja esta em cache:
   em internet fraca/economia o botao Videoclipe aparece
   sem pre-aquecer byte nenhum. */
function peekClipCache(s) {
  if (!s || s.id in clipCache) return s && s.id in clipCache;
  const res = resolveCache[s.id];
  if (!res || !Array.isArray(res.video)) return false;
  clipCands[s.id] = res.video;
  const v = pickClipCand(res.video);
  clipCache[s.id] = v ? v : '';
  return true;
}
function prewarmClip(s) {
  const cand = clipCache[s.id];
  if (!cand || clipMode) return;
  if (!clipPrewarmEl) {
    clipPrewarmEl = document.createElement('video');
    clipPrewarmEl.muted = true;
    clipPrewarmEl.preload = 'auto';
    clipPrewarmEl.playsInline = true;
    clipPrewarmEl.style.display = 'none';
    document.body.appendChild(clipPrewarmEl);
  }
  const el = clipPrewarmEl;
  const key = s.id + '|' + (cand.label || '');
  if (el.dataset.clipKey === key && el.src) return;
  el.dataset.songId = s.id;
  el.dataset.clipKey = key;
  el.muted = true;
  el.preload = 'auto';
  el.src = cand.direct ? cand.url : proxyUrl(cand);
  el.load();
  const seekWarm = () => {
    el.onloadedmetadata = null;
    try { el.currentTime = audio().currentTime || 0; }
    catch (e) {}
  };
  if (el.readyState >= 1) seekWarm();
  else el.onloadedmetadata = seekWarm;
}
function scheduleClipAfterAudio(s, gen) {
  if (!s) return;
  cancelClipSchedule();
  const token = clipScheduleToken;
  const startedAt = Date.now();
  const tick = () => {
    if (token !== clipScheduleToken) return;
    if (!playback.isCurrent(gen) || currentSong() !== s)
      return;
    if (cnFollowerPlaying()) return;
    if (kidsActive() && !F.kidsMusicAllowed(s,
        activeProfileSafe())) return;
    const a = audio();
    const local = !!downloadedEntry('music', s.id)
      || String(a.src || '').startsWith('file:');
    const stable = F.audioStable({
      playing: !a.paused && musicWantPlay,
      readyState: a.readyState,
      bufferedAhead: bufferedAheadSec(a),
      local,
      pausedLoaded: a.paused && !musicWantPlay
        && loadedSongId === s.id && a.readyState >= 2,
    });
    if (!stable) {
      if (Date.now() - startedAt < 30000)
        clipScheduleTimer = setTimeout(tick, 400);
      return;
    }
    const explicit = clipPref || onlyClips;
    const gate = clipGateNow(explicit);
    if (!gate.ok) {
      /* Sem pre-carga; so aproveita cache ja resolvido
         pra mostrar o botao, sem rede nova. */
      if (peekClipCache(s)
          && !$('#nowplaying').classList.contains('hidden'))
        drawNowPlaying();
      return;
    }
    detectClip(s).then(had => {
      if (token !== clipScheduleToken
          || !playback.isCurrent(gen)
          || currentSong() !== s) return;
      if (!had) return;
      if (clipPref && !cnFollowerPlaying()) {
        setClipMode(true);
        return;
      }
      if (clipGateNow(false).ok) prewarmClip(s);
    }).catch(() => {});
  };
  clipScheduleTimer = setTimeout(tick, 350);
}
async function setClipMode(on) {
  const s = currentSong();
  if (!s) return;
  if (!on) {
    clipPref = false;
    clipMode = false;
    cancelClipSchedule();
    dropClipPrewarm();
    const clip = $('#np-clip');
    if (clip) { clip.pause(); clip.remove(); }
    drawNowPlaying();
    return;
  }
  if (kidsActive() && !F.kidsMusicAllowed(s,
      activeProfileSafe())) { kidsBlock(); return; }
  clipPref = true;
  /* Minimizado nao monta nem resolve clipe: a preferencia
     fica e abrir o player agenda apos o audio estavel. */
  if ($('#nowplaying').classList.contains('hidden'))
    return;
  if (!(await hasClip(s))) {
    toast('Sem videoclipe nesta. A próxima que tiver volta '
      + 'pro clipe sozinha.');
    drawNowPlaying();
    return;
  }
  if (currentSong() !== s) return;
  clipMode = true;
  /* drawNowPlaying monta via mountClip, que adota o
     elemento pre-aquecido e sincroniza a posicao. */
  drawNowPlaying();
  mountClip();
}

/* ---------- equalizador + crossfade (WebAudio) ---------- */
let actx = null, eqFilters = [], gainNodes = [];
const EQ_PRESETS = ['Normal', 'Grave forte', 'Voz', 'Agudo',
  'Rock', 'Pop', 'Eletrônica', 'Personalizado'];
const EQ_CURVES = [
  [0, 0, 0, 0, 0], [1, 0.75, 0.1, 0, 0.15],
  [-0.35, -0.1, 0.7, 0.85, 0.25], [-0.2, -0.25, 0, 0.65, 1],
  [0.75, 0.35, -0.25, 0.45, 0.85], [0.45, 0.65, 0.15, 0.55, 0.65],
  [0.9, 0.45, -0.35, 0.35, 0.9], [0, 0, 0, 0, 0]];
const EQ_FREQS = [60, 230, 910, 3600, 14000];
function ensureEq() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    eqFilters = EQ_FREQS.map((f, i) => {
      const b = actx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf'
        : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1;
      return b;
    });
    let head = eqFilters[0];
    for (let i = 1; i < eqFilters.length; i++) {
      eqFilters[i - 1].connect(eqFilters[i]);
    }
    eqFilters[eqFilters.length - 1].connect(actx.destination);
    gainNodes = audios().map(a => {
      const src = actx.createMediaElementSource(a);
      const g = actx.createGain();
      src.connect(g);
      g.connect(head);
      return g;
    });
    applyEq();
  } catch (e) { actx = null; }
}
function applyEq() {
  if (!actx) return;
  const preset = Math.min(EQ_PRESETS.length - 1,
    Math.max(0, P.get('set_eq_preset', 0)));
  eqFilters.forEach((f, i) => {
    const level = preset === EQ_PRESETS.length - 1
      ? (P.get('eq_custom_' + i, 0) / 100)
      : EQ_CURVES[preset][i];
    f.gain.value = level * 12;
  });
}
function setGain(which, value) {
  if (gainNodes[which]) gainNodes[which].gain.value = value;
  else audios()[which].volume = volumeLevel * value;
}
/* Fecha o crossfade na hora (pausa/sleep no meio): destino
   vira o ativo, origem sofre teardown. Nunca os dois fora
   da janela do fade. */
function finishCrossfadeInstant() {
  if (!crossfading) return;
  crossfading = false;
  if (fadeNextAt < 0 || queueAt !== fadeNextAt) {
    fadeNextAt = -1;
    setGain(0, 1); setGain(1, 1);
    audio().dataset.playSeq = String(playback.seq);
    return;
  }
  fadeNextAt = -1;
  playback.finishCrossfade(1 - crossfadeFrom);
  setGain(0, 1); setGain(1, 1);
  saveQueueState();
  updateMusicUi();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
async function maybeCrossfade() {
  const secs = P.get('set_crossfade_sec', 5);
  const a = audio(), s = currentSong();
  if (!secs || crossfading || !s || a.paused || !a.duration
      || clipMode || onlyClips || repeatMode === 2
      || sleepEndOfTrack || cnFollowerPlaying()) return;
  const left = a.duration - a.currentTime;
  if (left > secs || left <= 0.4) return;
  /* Trava antes do await: tick repetido nao abre dois fades. */
  crossfading = true;
  fadeNextAt = -1;
  const begun = playback.beginCrossfade();
  const cfSeq = begun.seq;
  const from = begun.from;
  crossfadeFrom = from;
  let up = upcomingIndexes();
  if (!up.length) {
    await fillQueue();
    if (playback.stale(cfSeq) || !crossfading) return;
    up = upcomingIndexes();
    if (!up.length) {
      crossfading = false;
      a.dataset.playSeq = String(playback.seq);
      if (a.ended) nextSong(true);
      return;
    }
  }
  const at = up[0];
  const prevAt = queueAt;
  shuffleNextAt = -1;
  clearMusicResume();
  fadeNextAt = at;
  ensureEq();
  queueAt = at;
  queueChangedLocal();
  const crossfadeQueueGen = queueGen;
  const next = currentSong();
  saveQueueState();
  if (cnIsActiveMe()) cnPublishSession({ force: true });
  showMusicBar(next);
  addHistory(next);
  ensureLyrics(next);
  let res = await resolveSong(next, false,
    { localOnly: !clipPref && !onlyClips });
  if (weakNetOn() && res && res.audio)
    res = Object.assign({}, res,
      { audio: F.weakAudioOrder(res.audio) });
  if (playback.stale(cfSeq) || !crossfading) return;
  if (!CN.generationCurrent(crossfadeQueueGen, queueGen)
      && currentSong() !== next) return;
  const b = audios()[begun.to];
  const abortFade = () => {
    /* Sem fonte pro destino: volta pra faixa da origem, que
       segue tocando/termina e avanca normal (sem pular). */
    crossfading = false;
    fadeNextAt = -1;
    CN.teardownElement(b, null);
    setGain(0, 1); setGain(1, 1);
    queueAt = prevAt;
    loadedSongId = s.id;
    a.dataset.playSeq = String(playback.seq);
    showMusicBar(s);
    updateMusicUi();
    if (a.ended) nextSong(true);
  };
  let tried = 0, candSeq = 0, freshTried = false;
  const startNext = () => {
    if (playback.stale(cfSeq) || !crossfading) return;
    const cand = res.audio[tried++];
    if (!cand) {
      /* Local quebrado sem candidata atras: resolve no
         servidor uma vez antes de abortar o fade. */
      if (!freshTried) {
        freshTried = true;
        delete resolveCache[next.id];
        resolveSong(next, true).then(fresh => {
          if (playback.stale(cfSeq) || !crossfading)
            return;
          res = fresh;
          if (weakNetOn() && res && res.audio)
            res = Object.assign({}, res,
              { audio: F.weakAudioOrder(res.audio) });
          tried = 0;
          if (res.audio && res.audio.length) startNext();
          else abortFade();
        }).catch(() => abortFade());
        return;
      }
      abortFade(); return;
    }
    const mySeq = ++candSeq;
    let advanced = false;
    const failNext = () => {
      if (advanced || mySeq !== candSeq) return;
      if (playback.stale(cfSeq)) return;
      advanced = true;
      if (cand.precache) precacheDropLocal(next);
      if (cand.label === 'offline')
        removeBrokenLocal(next, cand);
      startNext();
    };
    bindAudioHandlers(b);
    b.onerror = failNext;
    b.dataset.songId = next.id;
    const candUrl = cand.direct ? cand.url : proxyUrl(cand);
    if (b.src !== candUrl) b.src = candUrl;
    delete b.dataset.preloadedFor;
    b.volume = volumeLevel;
    setGain(begun.to, 0);
    b.play().then(() => {
      if (playback.stale(cfSeq) || !crossfading) {
        if (b !== audio()) CN.teardownElement(b, null);
        return;
      }
      if (mySeq !== candSeq) return;
      advanced = true;
      b.onerror = null;
      loadedSongId = next.id;
      const t0 = performance.now();
      const step = () => {
        /* Cancelado no meio (next/pause/play novo): nao mexe
           em elemento nenhum, quem cancelou ja fez teardown. */
        if (!playback.isCurrent(cfSeq) || !crossfading)
          return;
        const f = Math.min(1, (performance.now() - t0)
          / (secs * 1000));
        setGain(from, 1 - f);
        setGain(begun.to, f);
        if (f < 1) requestAnimationFrame(step);
        else {
          crossfading = false;
          fadeNextAt = -1;
          playback.finishCrossfade(begun.to);
          setGain(0, 1); setGain(1, 1);
          saveQueueState();
          fillQueue();
          cnPublishSession({ force: true });
          updateMusicUi();
          drawSidePanel();
          if (!$('#nowplaying').classList.contains('hidden'))
            drawNowPlaying();
          scheduleClipAfterAudio(next, playback.seq);
        }
      };
      step();
    }).catch(failNext);
  };
  startNext();
}

/* ---------- sleep timer ---------- */
function sleepLabel() {
  if (sleepEndOfTrack) return 'Dormir: fim da música';
  if (!sleepAtMs) return 'Dormir';
  const left = Math.max(0, sleepAtMs - Date.now());
  return 'Dormir: ' + fmtT(left / 1000);
}
let sleepSongId = '';
function setSleep(minutes) {
  sleepSongId = currentSong() ? currentSong().id : '';
  if (minutes === -1) {
    sleepEndOfTrack = true; sleepAtMs = 0;
    toast('Sleep timer: para no fim desta música.');
  } else if (!minutes) {
    sleepEndOfTrack = false; sleepAtMs = 0;
    toast('Sleep timer desligado.');
  } else {
    sleepEndOfTrack = false;
    sleepAtMs = Date.now() + minutes * 60000;
    toast('Sleep timer: para em ' + minutes + ' min.');
  }
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function sleepFire() {
  sleepAtMs = 0; sleepEndOfTrack = false; sleepSongId = '';
  if (cnIsFollower())
    cnFollowerCommand('pause', {}, { playing: false,
      posMs: cnFollowerPosMs() });
  else pauseMusic();
  const v = $('#video');
  if (!v.paused) v.pause();
  toast('Sleep timer: reprodução pausada. Boa noite');
}
function sleepTick() {
  if (sleepEndOfTrack) {
    const s = currentSong();
    const dur = s ? (s.duration || s.dur || 0) : 0;
    if (!s || (sleepSongId && s.id !== sleepSongId)
        || (cnIsFollower() && dur
          && effectivePosSec() >= dur - 1))
      sleepFire();
    return;
  }
  if (!sleepAtMs) return;
  const left = sleepAtMs - Date.now();
  if (left <= 0) { sleepFire(); return; }
  if (left < 30000 && !cnIsFollower()) {
    const f = Math.max(0, left / 30000);
    setGain(playback.activeIndex, f);
  }
  const btn = $('#np-sleep');
  if (btn) {
    const label = sleepLabel();
    if (btn.dataset.sleepLabel !== label) {
      btn.dataset.sleepLabel = label;
      btn.innerHTML = icon('moon') + esc(label);
    }
  }
}

/* ---------- modais ----------
   Um modal por vez (#modal), com estado proprio: token
   (quem abriu so fecha o seu, nunca o modal seguinte),
   foco inicial, trap de Tab, restauracao do foco de
   quem abriu e onDismiss pra dispensa (Esc/clique fora/
   botao fechar/substituicao) reverter o provisorio ou
   cancelar o poll. closeModal() programatico (Confirmar,
   sucesso) NAO chama onDismiss. */
let modalSeq = 0, modalState = null;
function modalFocusables(root) {
  if (!root) return [];
  return [...root.querySelectorAll(
    'a[href], button:not([disabled]), '
    + 'input:not([type="hidden"]):not([disabled]), '
    + 'select:not([disabled]), textarea:not([disabled]), '
    + '[tabindex]:not([tabindex="-1"])')]
    .filter(el => el.getClientRects().length
      && !el.closest('.hidden'));
}
function captureFocusKey(root) {
  const a = document.activeElement;
  if (!a || !root || !root.contains(a)) return null;
  if (a.id) return { id: a.id };
  const act = ['up', 'down', 'rm'].find(k =>
    a.dataset && a.dataset[k] != null);
  const row = a.closest ? a.closest('[data-song-id]') : null;
  if (act && row)
    return { act, songId: row.dataset.songId };
  if (a.dataset && a.dataset.color)
    return { color: a.dataset.color };
  return null;
}
function restoreFocusKey(root, key, fallbackId) {
  if (!root || !key) return false;
  let el = null;
  if (key.id) el = root.querySelector(
    '#' + CSS.escape(key.id));
  else if (key.act) {
    const row = [...root.querySelectorAll('[data-song-id]')]
      .find(x => x.dataset.songId === key.songId);
    if (row) el = row.querySelector(
      '[data-' + key.act + ']');
  } else if (key.color) {
    el = [...root.querySelectorAll('[data-color]')]
      .find(x => x.dataset.color === key.color);
  }
  if (!el && fallbackId)
    el = root.querySelector('#' + CSS.escape(fallbackId))
      || document.getElementById(fallbackId);
  if (el && document.contains(el)
      && !el.closest('.hidden')) {
    el.focus({ preventScroll: true });
    return true;
  }
  return false;
}
/* Popover ancorado (menu Mais): nasce logo abaixo do
   botao que abriu, alinhado a direita dele, nunca no
   centro longe do clique. Sem espaco embaixo, abre logo
   acima; sempre dentro da janela, com rolagem propria. */
function anchorRectOf(anchor) {
  if (!anchor) return null;
  const r = typeof anchor.getBoundingClientRect === 'function'
    ? anchor.getBoundingClientRect() : anchor;
  if (!r || !Number.isFinite(r.left)
      || !Number.isFinite(r.top)) return null;
  return { left: r.left, right: r.right, top: r.top,
    bottom: r.bottom, width: r.width || 0,
    height: r.height || 0 };
}
function positionAnchoredModal() {
  const m = $('#modal');
  const card = m && m.querySelector('.modal-card.anchored');
  const rect = modalState && modalState.anchorRect;
  if (!card || !rect) return;
  const gap = 10, edge = 16;
  /* Respeita os espacos do player: se o botao esta dentro
     do player aberto, o menu fica dentro dele; senao, na
     janela. Nunca cobre o botao nem estoura a borda. */
  let bounds = { left: 0, top: 0, right: window.innerWidth,
    bottom: window.innerHeight };
  const np = $('#nowplaying');
  const anchorEl = modalState.anchorEl;
  if (np && !np.classList.contains('hidden') && anchorEl
      && np.contains(anchorEl)) {
    const nr = np.getBoundingClientRect();
    if (nr.width > 0 && nr.height > 0) bounds = nr;
  }
  const availW = Math.max(240,
    bounds.right - bounds.left - edge * 2);
  const wantW = modalState.anchorWidth || 348;
  const width = Math.min(wantW, availW);
  card.style.width = width + 'px';
  card.style.maxHeight = 'none';
  const natural = card.scrollHeight;
  const below = bounds.bottom - edge - (rect.bottom + gap);
  const above = (rect.top - gap) - (bounds.top + edge);
  /* Cabe embaixo: embaixo. Nao cabe e cabe em cima: em
     cima (botao no rodape do player). Nao cabe em nenhum:
     lado com mais espaco, com rolagem propria. */
  const placeBelow = below >= natural ? true
    : above >= natural ? false : below >= above;
  const space = Math.max(160, placeBelow ? below : above);
  const height = Math.min(natural, space);
  card.style.maxHeight = height + 'px';
  const top = placeBelow ? rect.bottom + gap
    : rect.top - gap - height;
  const left = Math.max(bounds.left + edge, Math.min(
    rect.right - width, bounds.right - edge - width));
  card.style.left = left + 'px';
  card.style.top = top + 'px';
  card.classList.toggle('anchor-above', !placeBelow);
  card.classList.toggle('anchor-below', placeBelow);
}
window.addEventListener('resize', () => {
  if (modalState && modalState.anchorRect)
    positionAnchoredModal();
});
function openModal(html, wide, opts) {
  const o = opts || {};
  const m = $('#modal');
  const wasOpen = !m.classList.contains('hidden')
    && !!modalState;
  /* Modal travado (login Trakt): nada substitui nem fecha
     ate confirmar ou cancelar no proprio botao. */
  if (wasOpen && modalState.locked && o.force !== true)
    return modalState.id;
  const prevReturn = wasOpen
    ? modalState.returnFocus : null;
  /* Substituir modal aberto e dispensa do anterior:
     provisorio reverte / poll cancela antes de trocar. */
  if (wasOpen && modalState.onDismiss
      && o.replaceDismiss !== false) {
    const prev = modalState;
    modalState = null;
    try { prev.onDismiss(); } catch (e) {}
  }
  const active = document.activeElement;
  const anchorEl = o.anchor
      && typeof o.anchor.getBoundingClientRect === 'function'
    ? o.anchor : null;
  const returnFocus = prevReturn
      && document.contains(prevReturn)
      && !m.contains(prevReturn)
    ? prevReturn
    : (o.returnFocus && document.contains(o.returnFocus)
        ? o.returnFocus
        : (anchorEl && document.contains(anchorEl)
            ? anchorEl
            : (active && active !== document.body
                && !m.contains(active) ? active : null)));
  modalState = { id: ++modalSeq,
    locked: o.locked === true,
    onDismiss: typeof o.onDismiss === 'function'
      ? o.onDismiss : null,
    returnFocus,
    anchorRect: anchorRectOf(o.anchor),
    anchorEl,
    anchorWidth: o.anchorWidth || 0,
    restoreFocus: o.restoreFocus !== false };
  m.innerHTML = '<div class="modal-card' + (wide ? ' wide' : '')
    + (modalState.anchorRect ? ' anchored' : '')
    + '" role="dialog" aria-modal="true">' + html + '</div>';
  m.classList.toggle('modal-anchored',
    !!modalState.anchorRect);
  m.classList.remove('hidden');
  positionAnchoredModal();
  m.querySelectorAll('.js-close-modal').forEach(b =>
    b.addEventListener('click', dismissModal));
  if (o.initialFocus !== false) {
    let first = null;
    if (typeof o.initialFocus === 'string')
      first = m.querySelector(o.initialFocus);
    else if (o.initialFocus) first = o.initialFocus;
    if (!first) first = m.querySelector('[autofocus]')
      || m.querySelector('.pz-option.on, '
        + '[data-quick-preset].on')
      || modalFocusables(m).find(el =>
        /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      || m.querySelector('#cf-cancel, #pm-cancel, '
        + '[id$="-cancel"], [id$="-back"], .js-close-modal')
      || modalFocusables(m)[0];
    if (first) first.focus({ preventScroll: true });
  }
  return modalState.id;
}
function modalToken() {
  return modalState ? modalState.id : 0;
}
function closeModalIf(id, force) {
  if (!modalState || modalState.id !== id) return false;
  closeModal(force === true);
  return true;
}
function dismissModal() {
  if (modalState && modalState.locked) return false;
  if (typeof loginGateActive !== 'undefined'
      && loginGateActive && loginRequired()) return false;
  const st = modalState;
  closeModal();
  if (st && st.onDismiss) {
    try { st.onDismiss(); } catch (e) {}
  }
  return true;
}
function closeModal(force) {
  if (modalState && modalState.locked && force !== true)
    return;
  // Portao de login nao fecha sem sessao (conta ou convidado):
  // clicar fora, Esc ou qualquer codigo nao derruba a tela.
  if (typeof loginGateActive !== 'undefined' && loginGateActive
      && loginRequired()) return;
  const st = modalState;
  modalState = null;
  const m = $('#modal');
  m.classList.add('hidden');
  m.classList.remove('modal-anchored');
  m.innerHTML = '';
  if (st && st.restoreFocus && st.returnFocus
      && document.contains(st.returnFocus)
      && !st.returnFocus.closest('.hidden'))
    st.returnFocus.focus({ preventScroll: true });
}
function promptModal(title, placeholder, cb, opts) {
  const o = opts || {};
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><label>' + esc(placeholder) + '</label>'
    + '<input type="text" id="pm-input" placeholder="'
    + esc(placeholder) + '" value="'
    + esc(o.initial || '') + '">'
    + '<button class="btn green" id="pm-ok">Salvar</button>'
    + '<button class="link" id="pm-cancel">Cancelar</button>',
    false, o.anchor ? { anchor: o.anchor,
      returnFocus: o.returnFocus } : undefined);
  if (o.back) bindNpMenuBack(o.back);
  const input = $('#pm-input');
  input.focus();
  const done = () => {
    const v = input.value.trim();
    if (!v && !o.allowEmpty) { input.focus(); return; }
    closeModal(); cb(v);
  };
  $('#pm-ok').onclick = done;
  $('#pm-cancel').onclick = o.back ? o.back : closeModal;
  input.onkeydown = e => { if (e.key === 'Enter') done(); };
}
function confirmModal(title, text, label, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><p class="sub" style="text-align:left">' + esc(text)
    + '</p><button class="btn green" id="cf-ok">' + esc(label)
    + '</button><button class="link" id="cf-cancel">Voltar</button>');
  $('#cf-ok').onclick = () => { closeModal(); cb(); };
  $('#cf-cancel').onclick = closeModal;
}


/* ---------- seguranca da nuvem (E2E etapa 3B) ----------
   Leitura v3, chave da conta e embrulhos sincronizaveis
   neste PC; escrita cifrada de teste ainda desligada e
   regras novas nao confirmadas publicadas, e a tela diz
   isso. A chave
   aberta nunca chega aqui: so status, codigo de
   recuperacao uma vez e payload embrulhado. Perfil
   infantil bloqueia: com PIN, pede o PIN a cada acao
   sensivel; sem PIN local, manda trocar pra perfil de
   adulto. Conta/perfil trocou com modal aberto: cancela. */
function e2eGuard(cb, title) {
  const prof = activeProfileSafe();
  if (prof && prof.kids) {
    if (!pinRecord(prof.id)) {
      openModal('<div class="set-scope"><h2 class="set-modal-title">'
        + 'Segurança da nuvem</h2><p class="set-modal-sub">'
        + 'Perfil infantil ativo e sem PIN neste PC. Um adulto '
        + 'precisa trocar pra um perfil de adulto pra mexer na '
        + 'chave da nuvem.</p>'
        + '<button class="btn green js-close-modal">Entendi</button>'
        + '</div>');
      return;
    }
    askKidsPin(prof, title || 'Segurança da nuvem', cb);
    return;
  }
  cb();
}
async function e2eCopy(text, doneMsg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(doneMsg);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (err) {}
    ta.remove();
    toast(doneMsg);
  }
}
function e2eRecoveryModal(code, captured, rerender) {
  openModal('<div class="set-scope"><h2 class="set-modal-title">'
    + 'Guarde seu código de recuperação</h2>'
    + '<p class="set-modal-sub">Este código aparece uma vez só. '
    + 'Ele abre sua nuvem cifrada se você perder os aparelhos e '
    + 'a senha da chave. Sem ele, sem a senha e sem um aparelho '
    + 'já autorizado, ninguém recupera sua nuvem — nem o Lil '
    + 'Hub. Guarde fora deste PC, num lugar só seu.</p>'
    + '<p class="e2e-code" id="e2e-recovery-code">'
    + esc(code) + '</p>'
    + '<button class="btn" id="e2e-recovery-copy">Copiar código'
    + '</button> <button class="btn green" id="e2e-recovery-ok">'
    + 'Guardei o código</button></div>');
  $('#e2e-recovery-copy').onclick = () =>
    e2eCopy(code, 'Código de recuperação copiado.');
  $('#e2e-recovery-ok').onclick = () => {
    closeModal();
    if (backupScopeCurrent(captured) && rerender) rerender();
  };
}
function e2ePasswordModal(opts) {
  /* opts: {title, sub, label, confirm, allowEmpty, captured,
     run(password)->Promise<result>, onOk(result)} */
  openModal('<div class="set-scope"><h2 class="set-modal-title">'
    + esc(opts.title) + '</h2><p class="set-modal-sub">'
    + esc(opts.sub) + '</p>'
    + '<label>Senha da chave'
    + (opts.allowEmpty ? ' (opcional)' : '') + '</label>'
    + '<input type="password" id="e2e-pass" '
    + 'autocomplete="new-password" placeholder="Sua senha">'
    + (opts.confirm
      ? '<label>Repita a senha</label>'
        + '<input type="password" id="e2e-pass2" '
        + 'autocomplete="new-password" placeholder="Repita a senha">'
      : '')
    + '<p class="sub" id="e2e-error" role="alert"></p>'
    + '<button class="btn green" id="e2e-ok">'
    + esc(opts.label) + '</button>'
    + '<button class="link" id="e2e-cancel">Cancelar</button>'
    + '</div>');
  const pass = $('#e2e-pass'), pass2 = $('#e2e-pass2');
  const error = $('#e2e-error'), ok = $('#e2e-ok');
  pass.focus();
  $('#e2e-cancel').onclick = closeModal;
  const done = async () => {
    if (!opts.allowEmpty && !pass.value) {
      error.textContent = 'Digite a senha da chave.';
      pass.focus(); return;
    }
    if (opts.minLength && pass.value
        && pass.value.length < 8) {
      error.textContent =
        'Use uma senha com pelo menos 8 caracteres.';
      pass.focus(); return;
    }
    if (opts.confirm && pass.value !== pass2.value) {
      error.textContent = 'As senhas não conferem.';
      pass2.focus(); return;
    }
    if (!backupScopeCurrent(opts.captured)) {
      closeModal();
      toast('A conta ou o perfil mudou. Nada foi alterado.');
      return;
    }
    ok.disabled = true;
    ok.textContent = 'Um instante…';
    const secret = pass.value;
    pass.value = '';
    if (pass2) pass2.value = '';
    let result = null;
    try { result = await opts.run(secret); } catch (e) {}
    if (!backupScopeCurrent(opts.captured)) {
      closeModal();
      toast('A conta ou o perfil mudou. Confira em '
        + 'Segurança da nuvem antes de continuar.');
      return;
    }
    if (!result || !result.ok) {
      ok.disabled = false;
      ok.textContent = opts.label;
      error.textContent = (result && result.error)
        || 'Não consegui concluir agora. Nada foi alterado.';
      pass.focus();
      return;
    }
    opts.onOk(result);
  };
  ok.onclick = done;
  pass.onkeydown = e => { if (e.key === 'Enter' && !pass2) done(); };
  if (pass2) pass2.onkeydown = e => {
    if (e.key === 'Enter') done();
  };
}
function e2eTextModal(opts) {
  /* opts: {title, sub, fields:[{id,label,placeholder,
     textarea,password}], label, captured, run(values),
     onOk(result)} */
  openModal('<div class="set-scope"><h2 class="set-modal-title">'
    + esc(opts.title) + '</h2><p class="set-modal-sub">'
    + esc(opts.sub) + '</p>'
    + opts.fields.map(f => '<label>' + esc(f.label) + '</label>'
      + (f.textarea
        ? '<textarea id="' + f.id + '" rows="4" '
          + 'autocomplete="off" placeholder="'
          + esc(f.placeholder || '') + '"></textarea>'
        : '<input type="' + (f.password ? 'password' : 'text')
          + '" id="' + f.id + '" autocomplete="off" '
          + 'placeholder="' + esc(f.placeholder || '') + '">')
    ).join('')
    + '<p class="sub" id="e2e-error" role="alert"></p>'
    + '<button class="btn green" id="e2e-ok">'
    + esc(opts.label) + '</button>'
    + '<button class="link" id="e2e-cancel">Cancelar</button>'
    + '</div>');
  const error = $('#e2e-error'), ok = $('#e2e-ok');
  const first = document.getElementById(opts.fields[0].id);
  if (first) first.focus();
  $('#e2e-cancel').onclick = () => {
    if (opts.onCancel) opts.onCancel();
    closeModal();
  };
  ok.onclick = async () => {
    const values = {};
    opts.fields.forEach(f => {
      values[f.id] = document.getElementById(f.id).value.trim();
    });
    if (opts.fields.some(f => !values[f.id])) {
      error.textContent = 'Preencha todos os campos.';
      return;
    }
    if (!backupScopeCurrent(opts.captured)) {
      closeModal();
      toast('A conta ou o perfil mudou. Nada foi alterado.');
      return;
    }
    ok.disabled = true;
    ok.textContent = 'Um instante…';
    let result = null;
    try { result = await opts.run(values); } catch (e) {}
    if (!backupScopeCurrent(opts.captured)) {
      closeModal();
      toast('A conta ou o perfil mudou. Confira em '
        + 'Segurança da nuvem antes de continuar.');
      return;
    }
    if (!result || !result.ok) {
      ok.disabled = false;
      ok.textContent = opts.label;
      error.textContent = (result && result.error)
        || 'Não consegui concluir agora. Nada foi alterado.';
      return;
    }
    opts.onOk(result);
  };
}
function e2ePayloadModal(title, sub, payload, captured,
    rerender) {
  openModal('<div class="set-scope"><h2 class="set-modal-title">'
    + esc(title) + '</h2><p class="set-modal-sub">'
    + esc(sub) + '</p>'
    + '<textarea id="e2e-payload" rows="5" readonly>'
    + esc(payload) + '</textarea>'
    + '<button class="btn green" id="e2e-payload-copy">Copiar'
    + '</button> <button class="link" id="e2e-payload-ok">'
    + 'Fechar</button></div>');
  $('#e2e-payload-copy').onclick = () =>
    e2eCopy(payload, 'Copiado. Cole no outro aparelho.');
  $('#e2e-payload-ok').onclick = () => {
    closeModal();
    if (backupScopeCurrent(captured) && rerender) rerender();
  };
}
async function fillE2eSection(el, rerender) {
  const box = el.querySelector('#e2e-lines');
  const actions = el.querySelector('#e2e-actions');
  if (!box || !actions) return;
  const account = window.Account.state();
  if (!account.logged) {
    box.innerHTML = '<p>Entre na sua conta pra criar ou '
      + 'desbloquear a chave da nuvem. Como convidado, suas '
      + 'coisas ficam só neste PC.</p>';
    actions.innerHTML = '';
    return;
  }
  let result = null;
  try { result = await window.lilhub.e2eStatus(); } catch (e) {}
  if (!box.isConnected) return;
  const st = result && result.ok ? result.status : null;
  const cloud = window.Account.e2eState
    ? window.Account.e2eState() : { remoteVersion: 0 };
  if (!st) {
    box.innerHTML = '<p>Não consegui conferir a chave agora.</p>';
    actions.innerHTML = '';
    return;
  }
  const lines = [];
  lines.push(st.hasKey
    ? 'Chave da nuvem presente neste PC'
      + (st.persistent
        ? ', guardada no cofre do sistema.'
        : ', só enquanto o app estiver aberto.')
    : st.hasRecord
      ? 'Este PC conhece sua chave, mas ela está bloqueada '
        + 'aqui. Desbloqueie com a senha da chave, o código '
        + 'de recuperação ou a aprovação de outro aparelho.'
      : 'Este PC ainda não tem a chave da sua nuvem. Crie '
        + 'uma ou entre com a aprovação de um aparelho que '
        + 'já tenha a chave.');
  lines.push(cloud.remoteVersion >= 3
    ? 'Sua nuvem já está cifrada. Este PC lê o que está '
      + 'cifrado, mas ainda não grava cifrado nesta versão: '
      + 'nada legível é gravado por cima.'
    : 'A escrita cifrada ainda está desligada nesta versão: '
      + 'este PC já lê nuvem cifrada e guarda a chave, mas '
      + 'continua gravando do jeito atual até a próxima '
      + 'etapa, com todos os aparelhos atualizados.');
  lines.push(st.rulesPublishedConfirmed
    ? 'Regras da nuvem: esquema local pronto e publicação '
      + 'confirmada.'
    : 'Regras da nuvem: o esquema local já está pronto '
      + 'neste PC, mas a publicação das regras novas ainda '
      + 'não foi confirmada. Por isso a escrita cifrada de '
      + 'teste fica desligada e nenhum embrulho é enviado '
      + 'por enquanto; baixar embrulhos já enviados por '
      + 'outro aparelho continua sendo só leitura.');
  lines.push(st.keysSync === 'synced'
    ? 'Embrulhos da chave sincronizados com a nuvem: a '
      + 'senha da chave e o código de recuperação abrem a '
      + 'chave num aparelho novo, sem precisar de aprovação.'
    : st.keysSync === 'pending'
      ? 'Embrulhos da chave guardados só neste PC por '
        + 'enquanto, aguardando a escrita cifrada ser '
        + 'ligada pra sincronizar. Até lá, aparelho novo '
        + 'entra por aprovação de um aparelho com a chave.'
      : 'Ainda não há embrulho da chave pra sincronizar.');
  if (st.warning) lines.push(st.warning);
  if (cloud.error) lines.push(cloud.error);
  lines.push('Perder a senha da chave, o código de recuperação '
    + 'e todos os aparelhos autorizados deixa a nuvem '
    + 'cifrada ilegível pra todo mundo — nem o Lil Hub '
    + 'recupera. Redefinir a senha da conta não apaga seus '
    + 'dados locais nem a chave.');
  box.innerHTML = lines.map(line =>
    '<p>' + esc(line) + '</p>').join('')
    + '<span class="set-pill' + (st.hasKey ? ' on' : '') + '">'
    + (st.hasKey ? 'Chave neste PC' : 'Sem chave neste PC')
    + '</span> <span class="set-pill">'
    + (st.passwordWrap ? 'Senha da chave ativa'
      : 'Sem senha da chave') + '</span> <span class="set-pill">'
    + (st.recoveryWrap ? 'Código de recuperação ativo'
      : 'Sem código de recuperação') + '</span> '
    + '<span class="set-pill'
    + (st.keysSync === 'synced' ? ' on' : '') + '">'
    + (st.keysSync === 'synced'
      ? 'Embrulhos sincronizados'
      : st.keysSync === 'pending'
        ? 'Embrulhos só neste PC'
        : 'Sem embrulhos') + '</span> '
    + '<span class="set-pill">'
    + (st.writeV3 ? 'Escrita cifrada ligada'
      : 'Escrita de teste desligada') + '</span>';
  const btn = (id, label, green, disabled) =>
    '<button class="btn' + (green ? ' green' : '')
    + '" id="' + id + '"'
    + (disabled ? ' disabled aria-disabled="true"' : '')
    + '>' + label + '</button> ';
  actions.innerHTML =
    (!st.hasRecord && !st.hasKey
      ? btn('e2e-create', 'Criar chave da nuvem', true) : '')
    + (st.hasRecord && !st.hasKey && st.passwordWrap
      ? btn('e2e-unlock-pass', 'Desbloquear com a senha', true)
      : '')
    + (st.hasRecord && !st.hasKey && st.recoveryWrap
      ? btn('e2e-unlock-code', 'Usar código de recuperação')
      : '')
    + (!st.hasKey
      ? btn('e2e-approve-ask', 'Pedir aprovação a outro aparelho')
      : '')
    + (st.hasKey
      ? btn('e2e-approve-give', 'Aprovar outro aparelho', true)
        + btn('e2e-set-pass', st.passwordWrap
            ? 'Trocar senha da chave' : 'Definir senha da chave')
        + btn('e2e-rotate', 'Novo código de recuperação')
        + btn('e2e-lock', 'Bloquear neste PC')
      : '')
    + (!st.hasKey
      ? btn('e2e-keys-down', 'Baixar embrulhos da nuvem')
      : '')
    + (st.keysSync === 'pending'
      ? btn('e2e-keys-up',
          st.writeV3 ? 'Enviar embrulhos pra nuvem'
            : 'Enviar embrulhos (escrita de teste desligada)',
          false, !st.writeV3)
      : '')
    + btn('e2e-reset', 'Recomeçar a nuvem do zero');
  const captured = backupScopeNow();
  const guard = (id, title, cb) => {
    const b = actions.querySelector('#' + id);
    if (b) b.onclick = () => e2eGuard(() => {
      if (!backupScopeCurrent(captured)) { rerender(); return; }
      cb(backupScopeNow());
    }, title);
  };
  guard('e2e-create', 'Criar chave da nuvem', cap =>
    e2ePasswordModal({
      title: 'Criar chave da nuvem',
      sub: 'A chave nasce neste PC e nunca sobe aberta. '
        + 'Você recebe um código de recuperação pra guardar. '
        + 'A senha abaixo é só da chave e pode ser diferente '
        + 'da senha da conta.',
      label: 'Criar chave', confirm: true, allowEmpty: true,
      minLength: true,
      captured: cap,
      run: password => window.lilhub.e2eCreate(password),
      onOk: r => e2eRecoveryModal(r.recoveryCode, cap,
        rerender),
    }));
  guard('e2e-unlock-pass', 'Desbloquear a nuvem', cap =>
    e2ePasswordModal({
      title: 'Desbloquear com a senha da chave',
      sub: 'Digite a senha escolhida pra chave da nuvem. '
        + 'Ela não é enviada pra nenhum servidor.',
      label: 'Desbloquear', captured: cap,
      run: password => window.lilhub.e2eUnlockPassword(password),
      onOk: () => {
        closeModal();
        toast('Chave desbloqueada neste PC.');
        window.Account.syncNow(false);
        rerender();
      },
    }));
  guard('e2e-unlock-code', 'Desbloquear a nuvem', cap =>
    e2eTextModal({
      title: 'Código de recuperação',
      sub: 'Digite o código guardado quando a chave foi '
        + 'criada. Ele não é enviado pra nenhum servidor.',
      fields: [{ id: 'e2e-code', label: 'Código de recuperação',
        placeholder: 'XXXX-XXXX-XXXX-XXXX' }],
      label: 'Desbloquear', captured: cap,
      run: v => window.lilhub.e2eUnlockRecovery(v['e2e-code']),
      onOk: () => {
        closeModal();
        toast('Chave desbloqueada neste PC.');
        window.Account.syncNow(false);
        rerender();
      },
    }));
  guard('e2e-set-pass', 'Senha da chave', cap =>
    e2ePasswordModal({
      title: 'Senha da chave da nuvem',
      sub: 'Esta senha embrulha a chave neste PC. Trocar a '
        + 'senha da conta depois não apaga a chave nem seus '
        + 'dados locais.',
      label: 'Salvar senha da chave', confirm: true,
      minLength: true,
      captured: cap,
      run: password => window.lilhub.e2eSetPassword(password),
      onOk: () => {
        closeModal();
        toast('Senha da chave salva neste PC.');
        rerender();
      },
    }));
  guard('e2e-rotate', 'Novo código de recuperação', cap =>
    confirmModal('Gerar novo código de recuperação?',
      'O código antigo para de abrir a chave neste PC. '
      + 'Guarde o novo fora deste PC.',
      'Gerar novo código', async () => {
        if (!backupScopeCurrent(cap)) return;
        const r = await window.lilhub.e2eRotateRecovery();
        if (r && r.ok)
          e2eRecoveryModal(r.recoveryCode, cap, rerender);
        else toast((r && r.error)
          || 'Não consegui gerar agora. Nada foi alterado.');
      }));
  guard('e2e-lock', 'Bloquear a chave', cap =>
    confirmModal('Bloquear a chave neste PC?',
      'A chave sai deste PC. Seus dados locais e a nuvem '
      + 'ficam intactos; pra abrir de novo, use a senha da '
      + 'chave, o código de recuperação ou outro aparelho.',
      'Bloquear neste PC', async () => {
        if (!backupScopeCurrent(cap)) return;
        const r = await window.lilhub.e2eLock();
        toast(r && r.ok ? 'Chave bloqueada neste PC.'
          : 'Não consegui bloquear agora.');
        rerender();
      }));
  guard('e2e-approve-ask', 'Pedir aprovação', async cap => {
    const r = await window.lilhub.e2eApprovalRequest();
    if (!backupScopeCurrent(cap)) {
      window.lilhub.e2eApprovalCancel();
      return;
    }
    if (!r || !r.ok) {
      toast((r && r.error) || 'Não consegui pedir aprovação.');
      return;
    }
    e2eTextModal({
      title: 'Pedir aprovação a outro aparelho',
      sub: 'Copie o pedido abaixo pro aparelho que já tem a '
        + 'chave, confira se o código curto é ' + r.shortCode
        + ' nos dois, aprove lá e cole a resposta aqui. '
        + 'Vale por 5 minutos e uma vez só. Cancelar mata '
        + 'o pedido.',
      fields: [
        { id: 'e2e-req', label: 'Pedido (copie pro outro '
            + 'aparelho): ' + r.shortCode, textarea: true },
        { id: 'e2e-res', label: 'Resposta do outro aparelho',
          textarea: true,
          placeholder: 'Cole a resposta aqui' }],
      label: 'Concluir aprovação', captured: cap,
      onCancel: () => window.lilhub.e2eApprovalCancel(),
      run: v => window.lilhub.e2eApprovalComplete(v['e2e-res']),
      onOk: () => {
        closeModal();
        toast('Aparelho aprovado. Chave guardada neste PC.');
        window.Account.syncNow(false);
        rerender();
      },
    });
    const req = $('#e2e-req');
    if (req) {
      req.value = r.payload;
      req.readOnly = true;
    }
  });
  guard('e2e-approve-give', 'Aprovar outro aparelho', cap =>
    e2eTextModal({
      title: 'Aprovar outro aparelho',
      sub: 'Cole o pedido do outro aparelho e confira o '
        + 'código curto mostrado nele. A chave sai daqui só '
        + 'embrulhada pra aquele pedido, que vale por 5 '
        + 'minutos e uma vez só.',
      fields: [
        { id: 'e2e-req', label: 'Pedido do outro aparelho',
          textarea: true, placeholder: 'Cole o pedido aqui' },
        { id: 'e2e-short', label: 'Código curto dele',
          placeholder: 'XXXX-XXXX' }],
      label: 'Aprovar aparelho', captured: cap,
      run: v => window.lilhub.e2eApprovalApprove(
        v['e2e-req'], v['e2e-short']),
      onOk: r => e2ePayloadModal('Resposta de aprovação',
        'Copie esta resposta e cole no outro aparelho. '
        + 'Ela só abre naquele pedido e vence em minutos.',
        r.payload, cap, rerender),
    }));
  guard('e2e-keys-down', 'Baixar embrulhos da nuvem',
    async cap => {
      const r = await window.lilhub.e2eKeysDown();
      if (!backupScopeCurrent(cap)) return;
      toast(r && r.ok
        ? (r.imported
          ? 'Embrulhos baixados. Agora desbloqueie com a '
            + 'senha da chave ou o código de recuperação.'
          : r.reason === 'none'
            ? 'A nuvem ainda não tem embrulhos desta conta.'
            : 'Os embrulhos deste PC já estão em dia.')
        : (r && r.error)
          || 'Não consegui baixar agora. Nada foi alterado.');
      rerender();
    });
  guard('e2e-keys-up', 'Enviar embrulhos pra nuvem',
    async cap => {
      const r = await window.lilhub.e2eKeysUp();
      if (!backupScopeCurrent(cap)) return;
      toast(r && r.ok
        ? 'Embrulhos sincronizados com a nuvem.'
        : (r && r.error)
          || 'Não consegui enviar agora. Nada foi alterado.');
      rerender();
    });
  guard('e2e-reset', 'Recomeçar a nuvem do zero', cap =>
    confirmModal('Recomeçar a nuvem do zero?',
      'Uma chave nova nasce neste PC e você recebe um novo '
      + 'código de recuperação. A nuvem cifrada antiga fica '
      + 'ilegível pra todo mundo e não é apagada da nuvem. '
      + 'Seus dados locais deste PC NÃO são apagados; os '
      + 'embrulhos novos ficam neste PC até a escrita '
      + 'cifrada ser ligada.',
      'Continuar', () => {
        if (!backupScopeCurrent(cap)) return;
        confirmModal('Tem certeza?',
          'Sem a chave antiga, a senha antiga, o código '
          + 'antigo ou um aparelho já autorizado, não tem '
          + 'volta pra nuvem cifrada antiga. Os dados locais '
          + 'continuam neste PC.',
          'Recomeçar do zero', () => {
            if (!backupScopeCurrent(cap)) return;
            e2ePasswordModal({
              title: 'Nova chave da nuvem',
              sub: 'Escolha a senha da nova chave, ou deixe '
                + 'em branco e guarde bem o novo código de '
                + 'recuperação.',
              label: 'Criar nova chave', confirm: true,
      minLength: true,
              allowEmpty: true, captured: cap,
              run: password => window.lilhub.e2eReset(password),
              onOk: r => e2eRecoveryModal(r.recoveryCode, cap,
                rerender),
            });
          });
      }));
}

/* ---------- backup cifrado com senha ---------- */
/* Identidade + perfil capturados ao abrir: se a conta ou o
   perfil trocar com o modal aberto, exportar/importar para
   em vez de mexer nos dados de outra identidade/perfil. */
function backupScopeNow() {
  const prof = activeProfileSafe();
  return { scope: window.Account.scope(),
    generation: window.Account.generation(),
    profileId: prof ? prof.id : '' };
}
function backupScopeCurrent(captured) {
  const now = backupScopeNow();
  return !!captured && now.scope === captured.scope
    && now.generation === captured.generation
    && now.profileId === captured.profileId;
}
function backupExportModal(plaintext, captured) {
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Exportar backup cifrado</h1>'
    + '<p class="sub" style="text-align:left">O arquivo sai '
    + 'cifrado com a senha que você escolher agora. Guarde '
    + 'essa senha: sem ela o backup não abre, e ninguém '
    + 'consegue recuperar — nem o Lil Hub. Este backup não '
    + 'leva senhas, tokens nem addons de link pessoal.</p>'
    + '<label>Senha do backup (mínimo 8 caracteres)</label>'
    + '<input type="password" id="bk-pass" '
    + 'autocomplete="new-password" placeholder="Sua senha">'
    + '<label>Repita a senha</label>'
    + '<input type="password" id="bk-pass2" '
    + 'autocomplete="new-password" '
    + 'placeholder="Repita a senha">'
    + '<p class="sub" id="bk-error" role="alert"></p>'
    + '<button class="btn green" id="bk-ok">'
    + 'Exportar cifrado</button>'
    + '<button class="link" id="bk-cancel">Cancelar</button>');
  const pass = $('#bk-pass'), pass2 = $('#bk-pass2');
  const error = $('#bk-error'), ok = $('#bk-ok');
  pass.focus();
  $('#bk-cancel').onclick = closeModal;
  const done = async () => {
    if (pass.value.length < 8) {
      error.textContent =
        'Use uma senha com pelo menos 8 caracteres.';
      pass.focus();
      return;
    }
    if (pass.value !== pass2.value) {
      error.textContent = 'As senhas não conferem.';
      pass2.focus();
      return;
    }
    if (!backupScopeCurrent(captured)) {
      closeModal();
      toast('A conta ou o perfil mudou. Backup cancelado.');
      return;
    }
    ok.disabled = true;
    ok.textContent = 'Cifrando…';
    try {
      const envelope = await window.LilBackup
        .encryptBackup(plaintext, pass.value);
      pass.value = ''; pass2.value = '';
      if (!backupScopeCurrent(captured)) {
        closeModal();
        toast('A conta ou o perfil mudou. Backup cancelado.');
        return;
      }
      const blob = new Blob([JSON.stringify(envelope,
        null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'lilhub-backup-cifrado.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      closeModal();
      toast('Backup cifrado exportado. Guarde a senha: '
        + 'sem ela ele não abre.');
    } catch (e) {
      pass.value = ''; pass2.value = '';
      ok.disabled = false;
      ok.textContent = 'Exportar cifrado';
      error.textContent = 'Não consegui cifrar o backup '
        + 'agora. Nada foi exportado.';
    }
  };
  ok.onclick = done;
  pass2.onkeydown = e => { if (e.key === 'Enter') done(); };
}
function backupImportModal(envelope, captured, apply) {
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Backup cifrado</h1>'
    + '<p class="sub" style="text-align:left">Este backup '
    + 'está cifrado. Digite a senha escolhida na exportação '
    + 'pra importar. Sem a senha ele não abre.</p>'
    + '<label>Senha do backup</label>'
    + '<input type="password" id="bk-pass" '
    + 'autocomplete="current-password" '
    + 'placeholder="Senha do backup">'
    + '<p class="sub" id="bk-error" role="alert"></p>'
    + '<button class="btn green" id="bk-ok">'
    + 'Abrir e importar</button>'
    + '<button class="link" id="bk-cancel">Cancelar</button>');
  const pass = $('#bk-pass');
  const error = $('#bk-error'), ok = $('#bk-ok');
  pass.focus();
  $('#bk-cancel').onclick = closeModal;
  const done = async () => {
    if (!pass.value) { pass.focus(); return; }
    ok.disabled = true;
    ok.textContent = 'Abrindo…';
    try {
      const text = await window.LilBackup
        .decryptBackup(envelope, pass.value);
      pass.value = '';
      const parsed = JSON.parse(text);
      if (!backupScopeCurrent(captured)) {
        closeModal();
        toast('A conta ou o perfil mudou. '
          + 'Importação cancelada, nada foi aplicado.');
        return;
      }
      closeModal();
      apply(parsed);
    } catch (e) {
      /* Senha errada e arquivo danificado: mesmo aviso,
         modal aberto pra tentar de novo, nada aplicado. */
      pass.value = '';
      ok.disabled = false;
      ok.textContent = 'Abrir e importar';
      error.textContent = window.LilBackup.GENERIC_ERROR;
      pass.focus();
    }
  };
  ok.onclick = done;
  pass.onkeydown = e => { if (e.key === 'Enter') done(); };
}

/* ---------- perfil + conta (avatar do topo) ---------- */
/* Foto do perfil sincronizada: "preset:goat" (foto pronta do
   app, pasta avatars/) ou data URI jpeg (foto da pessoa).
   Sem foto, inicial colorida como antes. */
const AVATAR_PRESETS = ['goat', 'astro', 'robot', 'cat',
  'samurai', 'lion'];
function avatarSrc(p) {
  const a = String((p && p.avatar) || '');
  if (a.startsWith('preset:')) {
    const n = a.slice(7);
    return AVATAR_PRESETS.includes(n)
      ? 'avatars/preset-' + n + '.jpg' : '';
  }
  return a.startsWith('data:image/') ? a : '';
}
const avatarHtml = p => {
  const src = avatarSrc(p);
  return '<span class="avatar" style="background:'
    + window.Profiles.COLORS[p.color % window.Profiles.COLORS.length]
    + '">' + (src ? '<img decoding="async" src="' + esc(src) + '" alt="">'
      : esc((p.name || '?').trim().charAt(0).toUpperCase()))
    + '</span>';
};
/* Unico ponto de conta/perfil: avatar circular do topo
   direito. A barra lateral nao tem card de perfil (nome,
   foto e Trocar de perfil sairam de la); o nome do perfil
   so aparece no titulo acessivel do avatar e nos modais. */
function drawProfileChip() {
  applyWeakNetUi();
  applyProfileChrome();
  const p = window.Profiles.active();
  /* Avatar circular do topo direito: foto do perfil ou
     iniciais, sem nome/e-mail na barra. Abre Conta/perfil. */
  const top = $('#top-avatar');
  if (top) {
    const src = avatarSrc(p);
    top.innerHTML = src
      ? '<img decoding="async" src="' + esc(src) + '" alt="">'
      : esc(F.profileInitials(p.name));
    top.style.background = src ? '#1B1926'
      : window.Profiles.COLORS[
          p.color % window.Profiles.COLORS.length];
    top.title = 'Conta e perfil: ' + p.name;
    top.setAttribute('aria-label',
      'Conta e perfil: ' + p.name);
  }
}
/* Conta/perfil pelo avatar do topo: duas portas, mesmas
   travas de PIN infantil dos caminhos existentes. */
function accountProfileModal() {
  const p = activeProfileSafe();
  /* Infantil com PIN: o avatar pede o PIN antes de mostrar
     conta/perfis (lista, fotos e criar perfil nao ficam
     expostos). Login obrigatorio nao trava, igual conta. */
  if (p && p.kids && pinRecord(p.id)
      && kidsUnlockedFor !== p.id && !loginRequired()) {
    askKidsPin(p, 'Conta e perfil', () => {
      kidsUnlockedFor = p.id;
      accountProfileModal();
    });
    return;
  }
  const account = window.Account.state();
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Conta e perfil</h1>'
    + '<p class="sub set-modal-sub">Perfil '
    + esc(p ? p.name : 'atual')
    + (p && p.kids ? ' (infantil)' : '')
    + (account.logged && !guestActive()
      ? ' · conta conectada neste PC.'
      : guestActive()
        ? ' · convidado neste PC.'
        : ' · entre pra sincronizar.')
    + '</p><div class="choice-list">'
    + '<button class="choice" id="ap-account">'
    + icon('heart') + '<span>Minha conta<small>'
    + 'Sincronização, música entre aparelhos e sair'
    + '</small></span></button>'
    + '<button class="choice" id="ap-profiles">'
    + icon('devices') + '<span>Trocar de perfil<small>'
    + 'Quem está usando, foto e perfil infantil'
    + '</small></span></button></div></div>');
  $('#ap-account').onclick = accountModal;
  $('#ap-profiles').onclick = profilesModal;
}
/* Aviso do cofre da sessao (sem safeStorage a sessao fica so
   em memoria; legado em texto puro foi apagado): toast uma
   vez por codigo e texto fixo no modal da conta. */
let sessionWarningShown = '';
let sessionNoticeShown = '';
function maybeSessionWarningToast(account) {
  const noticeCode = account && account.sessionNoticeCode;
  const notice = account && account.sessionNotice;
  if (noticeCode && notice
      && sessionNoticeShown !== noticeCode) {
    sessionNoticeShown = noticeCode;
    toast(notice);
  }
  const code = account && account.sessionWarningCode;
  /* Arquivo protegido e estado normal sem chaveiro: fica no
     modal da conta, sem toast a cada abertura. */
  if (code === 'session-protected-file') return;
  const message = account && account.sessionWarning;
  if (!code || !message || sessionWarningShown === code)
    return;
  sessionWarningShown = code;
  toast(message);
}
function sessionWarningHtml(account) {
  const parts = [];
  if (account && account.sessionNotice)
    parts.push(account.sessionNotice);
  if (account && account.sessionWarning)
    parts.push(account.sessionWarning);
  return parts.length
    ? '<p class="sub" style="text-align:left">'
      + parts.map(esc).join('<br>') + '</p>' : '';
}
/* Rodapé esquerdo só versão/plataforma: nada de e-mail.
   Estado da conta fica no topo, ao lado do avatar, sem
   identificar a conta. */
function drawAccountChip(account, phase) {
  maybeSessionWarningToast(account);
  const st = $('#sync-state');
  if (!st) return;
  if (!account || !account.configured) {
    st.className = '';
    st.textContent = '';
    return;
  }
  if (typeof guestActive === 'function' && guestActive()) {
    st.className = '';
    st.textContent = 'Convidado neste PC';
    return;
  }
  if (account.logged) {
    st.className = phase === 'ok' ? 'ok' : '';
    st.textContent = phase === 'syncing' ? 'Atualizando…'
      : phase === 'error' ? 'Não atualizou agora' : '';
  } else {
    st.className = '';
    st.textContent = 'Entre pra sincronizar';
  }
}
function onSyncUi(account, phase) {
  const st = account || window.Account.state();
  drawAccountChip(st, phase);
  /* Sessao revogada no meio do uso: volta pra tela de entrar
     com aviso claro. Offline a sessao fica e nada disso roda. */
  if (appStarted && phase === 'error' && st.configured
      && !st.logged && !loginGateActive) {
    toast('Sua sessão venceu. Precisa de internet pra entrar '
      + 'de novo.');
    showLoginGate();
  }
}
/* Patch notes: primeira abertura apos atualizar, uma
   vez por versao, chave local fora do sync. Gate de
   login ativo adia (nao trava nem bloqueia a sessao):
   startAppServices roda de novo depois de entrar. */
let patchNotesChecked = false;
function maybeShowPatchNotes() {
  if (patchNotesChecked) return;
  patchNotesChecked = true;
  const notes = PN && PN.PATCH_NOTES;
  if (!notes || !window.lilhub || !window.lilhub.version)
    return;
  window.lilhub.version().then(installed => {
    let seen = '';
    try {
      seen = localStorage.getItem(
        'patch_notes_seen_version') || '';
    } catch (e) {}
    if (!F.shouldShowPatchNotes(installed, seen,
        notes.version)) return;
    if (typeof loginGateActive !== 'undefined'
        && loginGateActive && loginRequired()) {
      patchNotesChecked = false;
      return;
    }
    /* Home pronta primeiro, notas por cima depois. */
    setTimeout(() => {
      if (typeof loginGateActive !== 'undefined'
          && loginGateActive && loginRequired()) {
        patchNotesChecked = false;
        return;
      }
      showPatchNotes(notes);
    }, 600);
  }).catch(() => {});
}
function showPatchNotes(notes) {
  const box = $('#patch-notes');
  if (!box) return;
  const items = Array.isArray(notes.items)
    ? notes.items : [];
  box.innerHTML = '<div class="patch-card" role="dialog"'
    + ' aria-modal="true" aria-label="'
    + esc(notes.title || 'Novidades') + '">'
    + '<div class="patch-hero">'
    + '<span class="patch-goat-wrap">'
    + '<img class="patch-goat" '
    + 'src="avatars/preset-goat.png" alt="Lil Goat"></span>'
    + '<div><div class="patch-eyebrow">Lil Hub PC v'
    + esc(notes.version) + '</div>'
    + '<h1>' + esc(notes.title || 'O que mudou')
    + '</h1>'
    + (notes.subtitle
      ? '<p>' + esc(notes.subtitle) + '</p>' : '')
    + '</div></div>'
    + '<div class="patch-items">'
    + items.map(it =>
        '<div class="patch-item">'
        + '<span class="patch-ico">'
        + icon(it.icon || 'check') + '</span>'
        + '<span><b>' + esc(it.title || '') + '</b>'
        + '<small>' + esc(it.text || '') + '</small>'
        + '</span></div>').join('')
    + '</div>'
    + '<button class="btn patch-continue" '
    + 'id="patch-continue">Continuar</button>'
    + '</div>';
  box.classList.remove('hidden');
  const done = () => {
    try {
      localStorage.setItem('patch_notes_seen_version',
        notes.version);
    } catch (e) {}
    box.classList.add('hidden');
    box.innerHTML = '';
  };
  box.querySelector('#patch-continue').onclick = done;
  box.querySelector('#patch-continue').focus();
}
function startAppServices() {
  maybeShowPatchNotes();
  scheduleSmartDownloads(8000);
  if (appStarted) {
    /* Depois de logout/login o Connect foi parado no reset:
       religa so se ha conta (convidado nao tem Connect). */
    if (window.Account.state().logged
        && !guestActive()) msStart();
    return;
  }
  appStarted = true;
  if (!guestActive()) msStart();
  if (!weakNetOn())
    setTimeout(() => loadTvChannels().catch(() => {}), 1500);
  setTimeout(() => { preloadCategories().catch(() => {}); }, 1200);
}
/* Limpeza de memoria na troca de identidade (logout,
   convidado, outra conta, sessao revogada). Nao salva nada:
   quem chamou ja guardou na identidade anterior quando era
   o caso. Audio/video param, timers/polls param, caches
   derivados de conta/addons/gosto somem. */
function resetIdentityMemory() {
  lastDiagText = '';
  cnE2eLocked = false;
  kidsUnlockedFor = '';
  clearInterval(heroTimer);
  heroTimer = 0;
  heroItems = [];
  heroIdx = 0;
  heroDrawnSig = '';
  feedToken++;
  feedLoading = false;
  feedSeen = new Set();
  feedTopics = [];
  if (feedIo) feedIo.disconnect();
  musicViewSeq++;
  suggestSeq++;
  clearTimeout(suggestTimer);
  /* musica */
  nextGen++;
  musicWantPlay = false;
  crossfading = false;
  fadeNextAt = -1;
  playback.invalidate();
  abortSmartDownloads('identity');
  cancelClipSchedule();
  dropClipPrewarm();
  const clip = $('#np-clip');
  if (clip) { clip.pause(); clip.remove(); }
  clipMode = false;
  clipPref = false;
  onlyClips = false;
  clipUrl = '';
  queue = [];
  queueAt = -1;
  queueMode = 'radio';
  shuffleOn = false;
  repeatMode = 0;
  shuffleNextAt = -1;
  loadedSongId = '';
  clearMusicResume();
  sessionPlayed.length = 0;
  artistRadio = null;
  musicFeedSongs = [];
  musicFeedSeen = new Set();
  musicData = null;
  lyricLines = [];
  lyricTimes = [];
  plainLines = [];
  lyricFor = '';
  lyricState = 'none';
  lyricVersion++;
  lyricFetchSeq++;
  Object.keys(clipCache).forEach(k => delete clipCache[k]);
  Object.keys(clipCands).forEach(k => delete clipCands[k]);
  clipJobs.clear();
  resolveCache = {};
  resolveJobs.clear();
  resolveTimers.forEach(t => clearTimeout(t));
  resolveTimers.clear();
  clearTimeout(preloadTimer);
  preloadDoneSig = '';
  preloadRunSig = '';
  precacheUrls.clear();
  precacheGen++;
  sleepAtMs = 0;
  sleepEndOfTrack = false;
  queueDrawerOpen = false;
  npSideWanted = false;
  cnResetConnect();
  /* video / cine */
  stopVideo();
  playCtx = null;
  prefetchedNext = null;
  detailItem = null;
  detailEps = [];
  cineSub = { kind: 'home', key: '' };
  cineHomeScroll = 0;
  cineRestoreScroll = -1;
  catalogCache.clear();
  Object.keys(itemByKey).forEach(k => delete itemByKey[k]);
  sourcesCache.clear();
  localizeQueue.length = 0;
  localizeJobs.forEach(job => { job.callbacks = []; });
  catCache = {};
  catPreloadStarted = false;
  fourKCache = {};
  fourKItems = [];
  fourKPreloadStarted = false;
  fourKSkip = 0;
  has4kJobs.clear();
  /* Metadados localizados revelam titulos vistos: nao
     atravessam troca de identidade nem exclusao de conta. */
  ptCache = {};
  localizeFailAt.clear();
  try {
    localStorage.removeItem('pc_cat_cache_v1');
    localStorage.removeItem('pc_4k_cache');
    localStorage.removeItem('pc_4k_items');
    localStorage.removeItem('ptmeta2');
    localStorage.removeItem('ptmeta');
  } catch (e) {}
  musicSearchCache.clear();
  musicSearchInflight.clear();
  Object.keys(musicGenreCache).forEach(k =>
    delete musicGenreCache[k]);
  tvCat = 'Todos';
  /* interface */
  closeNowPlaying();
  closeDetail();
  const player = $('#player');
  if (player) player.classList.add('hidden');
  const side = $('#np-side');
  if (side) { side.classList.add('hidden'); side.innerHTML = ''; }
  const bar = $('#musicbar');
  if (bar) bar.classList.add('hidden');
  const mbTitle = $('#mb-title'), mbArtist = $('#mb-artist');
  if (mbTitle) mbTitle.textContent = '';
  if (mbArtist) mbArtist.textContent = '';
  const mbCover = $('#mb-cover');
  if (mbCover) mbCover.removeAttribute('src');
  volumeLevel = Math.max(0, Math.min(1,
    Number(P.get('pc_volume', 90)) / 100 || 0));
  const vol = $('#mb-vol');
  if (vol) vol.value = Math.round(volumeLevel * 100);
  audios().forEach(a => { a.volume = volumeLevel; });
  applySkinPc();
  applyEq();
  drawProfileChip();
}
function profilesModal() {
  const list = window.Profiles.list();
  const active = window.Profiles.active();
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Quem está usando?</h1>'
    + '<p class="sub set-modal-sub">Cada perfil tem seu gosto '
    + 'e seu continuar assistindo. Os perfis sincronizam com '
    + 'celular e projetor; o perfil escolhido fica só neste '
    + 'PC.</p><div class="profile-list">'
    + list.map(p => {
        const isActive = p.id === active.id;
        return '<div class="profile-row'
          + (isActive ? ' on' : '') + '" data-id="'
          + esc(p.id) + '">' + avatarHtml(p)
          + '<div class="grow"><b>' + esc(p.name) + '</b>'
          + '<span class="profile-badges">'
          + (isActive
            ? '<span class="set-pill on">Ativo</span>' : '')
          + (p.kids
            ? '<span class="set-pill">Infantil até '
              + F.kidsMaxAge(p) + ' anos</span>' : '')
          + (pinRecord(p.id)
            ? '<span class="set-pill">PIN</span>' : '')
          + '</span></div>'
          + (isActive ? ''
            : '<button class="btn green pf-use" data-use="'
              + esc(p.id) + '">Usar</button>')
          + '<button class="btn pf-edit" data-edit="'
          + esc(p.id) + '">Editar</button></div>';
      }).join('')
    + '<button class="profile-row profile-new" id="pf-new">'
    + '<span class="avatar profile-plus">+</span>'
    + '<span class="grow"><b>Criar novo perfil</b>'
    + '<small>Um gosto e um continuar assistindo próprios'
    + '</small></span></button></div></div>', true);
  document.querySelectorAll('#modal .profile-row[data-id]')
    .forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-edit]')) return;
        /* Usar e o mesmo clique na linha: um caminho so,
           com as mesmas travas de PIN. */
        const target = window.Profiles.list()
          .find(x => x.id === el.dataset.id);
        if (!target || target.id === active.id) {
          closeModal(); return;
        }
        const doSwitch = () => {
          kidsUnlockedFor = '';
          /* Limpa destaque/detalhe/player do perfil anterior
             ANTES de ativar o novo (progresso salva no dono
             certo) e selo/tema entram no mesmo instante. */
          clearStaleProfileUi(!!target.kids, target);
          window.Profiles.setActive(target.id);
          applyProfileChrome();
          drawProfileChip();
          applySubStyle();
          closeModal();
          setView(view, { preserve: true });
          toast('Perfil: ' + window.Profiles.active().name);
        };
        const enterTarget = () => {
          /* Infantil sem PIN neste PC: cria o PIN antes de
             entrar, senao sair nao teria trava nenhuma. */
          if (target.kids && !pinRecord(target.id))
            setKidsPinModal(target, doSwitch);
          else doSwitch();
        };
        /* Sair do infantil pede o PIN local dele. */
        if (active.kids && pinRecord(active.id))
          askKidsPin(active, 'Sair do perfil infantil',
            enterTarget);
        else enterTarget();
      };
    });
  document.querySelectorAll('#modal [data-edit]').forEach(b => {
    b.onclick = () => {
      /* Com infantil ativo, editar qualquer perfil (inclusive
         desligar a restricao) pede o PIN antes. */
      if (active.kids && pinRecord(active.id))
        askKidsPin(active, 'Editar perfil',
          () => editProfileModal(b.dataset.edit));
      else editProfileModal(b.dataset.edit);
    };
  });
  $('#pf-new').onclick = () => promptModal('Novo perfil',
    'Nome do perfil', name => {
      /* Criar nao troca quem esta usando. */
      window.Profiles.create(name, null, { activate: false });
      drawProfileChip();
      profilesModal();
      toast('Perfil criado: ' + name
        + '. Toque nele pra entrar.');
    });
}
function editProfileModal(id) {
  const p = window.Profiles.list().find(x => x.id === id);
  if (!p) return;
  let color = p.color;
  let avatar = String(p.avatar || '');
  let kidsOn = !!p.kids;
  let kidsAge = F.kidsMaxAge(p);
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Editar perfil</h1>'
    + '<label>Nome</label>'
    + '<input type="text" id="pf-name" value="' + esc(p.name) + '">'
    + '<label>Foto</label>'
    + '<div class="avatar-row"><span id="pf-avatar-preview">'
    + avatarHtml(Object.assign({}, p, { avatar })) + '</span>'
    + '<div class="avatar-acts">'
    + '<button class="avatar-act" id="pf-upload">'
    + icon('share') + ' Enviar foto do PC</button>'
    + '<button class="avatar-act" id="pf-no-photo"'
    + (avatar ? '' : ' style="display:none"')
    + '>Remover foto</button>'
    + '<p class="muted avatar-hint">A foto aparece em todos os '
    + 'aparelhos da sua conta.</p></div></div>'
    + '<div class="avatar-grid">'
    + AVATAR_PRESETS.map(n =>
      '<button class="avatar-preset'
      + (avatar === 'preset:' + n ? ' on' : '')
      + '" data-preset="' + n + '" title="Foto pronta">'
      + '<img loading="lazy" decoding="async" src="avatars/preset-' + n + '.jpg" alt="">'
      + '</button>').join('') + '</div>'
    + '<input type="file" id="pf-file" accept="image/*" '
    + 'style="display:none">'
    + '<label>Cor</label><div class="color-row">'
    + window.Profiles.COLORS.map((c, i) =>
      '<button class="color-dot' + (i === color ? ' on' : '')
      + '" data-c="' + i + '" style="background:' + c
      + '"></button>').join('') + '</div>'
    + '<label>Perfil infantil</label>'
    + '<div class="set-line"><div class="grow">'
    + '<b>Restringir catálogo e busca</b>'
    + '<p>Classificação conhecida manda. Sem classificação, '
    + 'só entra título Infantil/Família sem gênero bloqueado '
    + '(terror, suspense, crime, guerra, romance, mistério); '
    + 'animação sozinha e título sem gênero ficam fora. '
    + 'TV ao vivo só Infantil/Família. O PIN fica só neste '
    + 'PC, como hash.</p></div>'
    + setPill(kidsOn)
    + '<button class="switch' + (kidsOn ? ' on' : '')
    + '" id="pf-kids" role="switch" aria-checked="'
    + !!kidsOn + '" aria-label="Perfil infantil">'
    + '</button></div>'
    + '<div class="set-line" id="pf-kids-age-row"><div class="grow">'
    + '<b>Idade máxima</b><p>Vale quando a fonte informa a '
    + 'classificação do título.</p></div>'
    + '<select id="pf-kids-age">'
    + [6, 10, 12, 14].map(n => '<option value="' + n + '"'
      + (n === kidsAge ? ' selected' : '') + '>Até ' + n
      + ' anos</option>').join('')
    + '</select></div>'
    + (p.kids
      ? '<button class="btn" id="pf-kids-pin">'
        + (pinRecord(id) ? 'Trocar PIN infantil'
          : 'Criar PIN infantil') + '</button>'
      : '')
    + '<button class="btn green" id="pf-save">Salvar</button>'
    + '<button class="link" id="pf-del">Apagar este perfil</button>'
    + '<button class="link" id="pf-back">Voltar</button></div>');
  document.querySelectorAll('#modal .color-dot').forEach(b => {
    b.onclick = () => {
      color = Number(b.dataset.c);
      document.querySelectorAll('#modal .color-dot').forEach(x =>
        x.classList.toggle('on', Number(x.dataset.c) === color));
    };
  });
  const kidsAgeRow = $('#pf-kids-age-row');
  const syncKidsUi = () => {
    syncSwitchPill($('#pf-kids'), kidsOn);
    if (kidsAgeRow)
      kidsAgeRow.style.display = kidsOn ? '' : 'none';
  };
  $('#pf-kids').onclick = () => { kidsOn = !kidsOn; syncKidsUi(); };
  $('#pf-kids-age').onchange = e => {
    kidsAge = Number(e.target.value) || 12;
  };
  syncKidsUi();
  const kidsPinBtn = $('#pf-kids-pin');
  if (kidsPinBtn) kidsPinBtn.onclick = () => {
    const create = () => setKidsPinModal(p,
      () => editProfileModal(id));
    if (pinRecord(id))
      askKidsPin(p, 'Trocar PIN infantil', create);
    else create();
  };
  /* Foto aplica na hora (e ja sincroniza); nome/cor no Salvar. */
  const applyAvatar = value => {
    avatar = value;
    window.Profiles.avatar(id, value);
    drawProfileChip();
    const cur = window.Profiles.list().find(x => x.id === id) || p;
    $('#pf-avatar-preview').innerHTML = avatarHtml(cur);
    document.querySelectorAll('#modal .avatar-preset').forEach(b =>
      b.classList.toggle('on',
        avatar === 'preset:' + b.dataset.preset));
    $('#pf-no-photo').style.display = avatar ? '' : 'none';
    toast(value ? 'Foto do perfil atualizada.'
      : 'Foto removida.');
  };
  document.querySelectorAll('#modal .avatar-preset').forEach(b => {
    b.onclick = () => applyAvatar('preset:' + b.dataset.preset);
  });
  $('#pf-no-photo').onclick = () => applyAvatar('');
  const fileInput = $('#pf-file');
  $('#pf-upload').onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    /* Foto de camera guarda pixels deitados + orientacao no
       EXIF: pedir from-image pra nao salvar de lado. */
    const draw = (src, w, h) => {
      try {
        const side = Math.min(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 256;
        canvas.getContext('2d').drawImage(src,
          (w - side) / 2, (h - side) / 2, side, side,
          0, 0, 256, 256);
        applyAvatar(canvas.toDataURL('image/jpeg', 0.82));
      } catch (e) {
        toast('Não consegui usar essa foto. Tente outra imagem.');
      }
    };
    if (window.createImageBitmap) {
      createImageBitmap(file, { imageOrientation: 'from-image' })
        .then(bmp => draw(bmp, bmp.width, bmp.height))
        .catch(() => toast(
          'Não consegui abrir essa foto. Tente outra imagem.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      draw(img, img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('Não consegui abrir essa foto. Tente outra imagem.');
    };
    img.src = url;
  };
  $('#pf-save').onclick = () => {
    const name = $('#pf-name').value.trim();
    const restrictionChanged = kidsOn !== !!p.kids
      || (kidsOn && kidsAge !== F.kidsMaxAge(p));
    const applySave = () => {
      if (id === window.Profiles.active().id && kidsOn
          && !p.kids) clearStaleProfileUi(true,
            Object.assign({}, p, { kids: true,
              kidsMaxAge: kidsAge }));
      if (name) window.Profiles.rename(id, name);
      window.Profiles.color(id, color);
      /* Editar outro perfil nunca troca o ativo; a flag
         infantil sincroniza, o PIN nao (local). */
      window.Profiles.update(id,
        { kids: kidsOn, kidsMaxAge: kidsAge });
      applyProfileChrome();
      drawProfileChip();
      profilesModal();
      if (id === window.Profiles.active().id)
        setView(view, { preserve: true });
    };
    if (kidsOn && !pinRecord(id)) {
      /* Ligar o infantil sem PIN local: cria o PIN primeiro. */
      setKidsPinModal(p, applySave);
    } else if (restrictionChanged && p.kids && pinRecord(id)) {
      askKidsPin(p, 'Mudar a restrição infantil', applySave);
    } else applySave();
  };
  $('#pf-del').onclick = () => {
    const confirmDelete = () => confirmModal('Apagar perfil?',
      'O perfil "' + p.name + '" some de todos os aparelhos. '
      + 'Curtidas e playlists da conta continuam.',
      'Apagar perfil', () => {
        if (window.Profiles.remove(id)) {
          drawProfileChip();
          setView(view, { preserve: true });
          toast('Perfil apagado.');
        } else toast('Precisa ficar pelo menos um perfil.');
      });
    if (p.kids && pinRecord(id))
      askKidsPin(p, 'Apagar perfil infantil', confirmDelete);
    else confirmDelete();
  };
  $('#pf-back').onclick = profilesModal;
}

/* ---------- login / conta ---------- */
/* Login obrigatorio (19/12): sem sessao guardada, tela de
   entrar antes da home, sem pular. Com sessao entra direto,
   inclusive offline. Build sem configuracao do login libera
   (trava de seguranca: nao tranca ninguem fora). */
let googleCode = '', googleWaiting = false;
let loginGateActive = false, appStarted = false;
/* Convidado: identidade propria (namespace separado no
   sync.js). Dados do convidado nao se juntam a conta
   automaticamente e conta nenhuma herda dado de outra. */
function guestActive() {
  return !!(window.Account && window.Account.isGuest
    && window.Account.isGuest());
}
/* Antes de trocar de identidade: guarda fila/progresso na
   identidade atual, pausa tudo e libera a sessao Connect
   dela. O reset pos-troca nao salva nada. */
async function prepareIdentityExit() {
  const state = {
    wasPlaying: cnLocalPlaying(),
    songId: currentSong() ? currentSong().id : '',
    profileId: cnProfileId(),
  };
  try { saveVideoProgress(); } catch (e) {}
  try { if (queue.length) saveQueueState(); } catch (e) {}
  pauseMusic();
  const v = $('#video');
  if (v && !v.paused) v.pause();
  if (cnEnabled() && cnIsActiveMe() && currentSong()) {
    try {
      await Promise.race([
        cnRelease(),
        new Promise(r => setTimeout(r, 2500)),
      ]);
    } catch (e) {}
  }
  return state;
}
/* Login cancelado/com erro nao deixa estado parcial: se
   estava tocando aqui, volta a tocar e reassume a sessao
   do mesmo perfil. */
function restoreIdentityExit(state) {
  if (!state || !state.wasPlaying || !currentSong()
      || currentSong().id !== state.songId
      || cnProfileId() !== state.profileId) return;
  musicWantPlay = true;
  const a = audio();
  if (a.src && loadedSongId === state.songId) {
    bindAudioHandlers(a);
    playback.stopOther();
    a.play().catch(() => {});
    if (cnEnabled()) {
      cnBeginClaim();
      cnPublishSession({ force: true });
      cnClaimPending = false;
    }
  } else {
    playSong({ bypassGate: true });
  }
  updateMusicUi();
}
function loginRequired() {
  const account = window.Account.state();
  return account.configured && !account.logged && !guestActive();
}
function showLoginGate() {
  if (!loginRequired()) { loginGateActive = false; return false; }
  loginGateActive = true;
  accountModal();
  return true;
}
/* Privacidade curta + exclusao real de conta (Ajustes/
   Conta e modal da conta). Infantil: PIN fresco a cada
   tentativa; sem PIN local, um adulto troca de perfil
   antes. Confirmacao explicita digitando EXCLUIR e
   reautenticacao (senha ou login recente do Google, no
   processo principal). Falha nao apaga nada local. */
const privacyNoticeHtml = () =>
  '<div class="privacy-lines">'
  + F.privacyNoticeLines()
    .map(line => '<p>' + esc(line) + '</p>').join('')
  + '</div>';
function deleteAccountModal(pinDone) {
  const account = window.Account.state();
  if (!account.logged || guestActive()) {
    toast('Você está como convidado: não há conta pra '
      + 'excluir. Os dados de convidado ficam só neste PC.');
    return;
  }
  const prof = activeProfileSafe();
  if (prof && prof.kids && !pinDone) {
    if (!pinRecord(prof.id)) {
      openModal('<div class="set-scope">'
        + '<h2 class="set-modal-title">Excluir conta</h2>'
        + '<p class="set-modal-sub">Perfil infantil ativo '
        + 'e sem PIN neste PC. Um adulto precisa trocar '
        + 'pra um perfil de adulto pra excluir a conta.</p>'
        + '<button class="btn green js-close-modal">'
        + 'Entendi</button></div>');
      return;
    }
    askKidsPin(prof, 'Excluir conta',
      () => deleteAccountModal(true));
    return;
  }
  const reauth = F.deletionReauthKind(account.provider);
  const gen = window.Account.generation();
  const profileId = cnProfileId();
  openModal('<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Excluir minha conta</h1>'
    + '<p class="sub set-modal-sub">Isso apaga sua conta '
    + 'e limpa os dados dela na nuvem e neste PC: perfis, '
    + 'curtidas, playlists, continuar assistindo, fila, '
    + 'downloads e pré-cache desta conta. Não tem volta. '
    + 'Outros aparelhos vão perder o acesso a esta conta.'
    + '</p>' + privacyNoticeHtml()
    + '<label>Digite EXCLUIR pra confirmar</label>'
    + '<input type="text" id="del-confirm" '
    + 'autocomplete="off" placeholder="EXCLUIR">'
    + (reauth === 'password'
      ? '<label>Senha da conta</label>'
        + '<input type="password" id="del-pass" '
        + 'autocomplete="current-password" '
        + 'placeholder="Sua senha">'
      : '<p class="sub set-modal-sub">Por segurança, a '
        + 'exclusão pede um login recente (Google ou outro '
        + 'provedor sem senha aqui). Se '
        + 'o seu não for recente, saia, entre de novo e '
        + 'tente logo em seguida.</p>')
    + '<p class="sub" id="del-error" role="alert"></p>'
    + '<button class="btn danger" id="del-go" disabled>'
    + 'Excluir minha conta</button>'
    + '<button class="link js-close-modal">Voltar</button>'
    + '</div>');
  const confirmInput = $('#del-confirm');
  const passInput = $('#del-pass');
  const go = $('#del-go');
  const error = $('#del-error');
  const syncGo = () => {
    go.disabled = !(F.deletionConfirmationOk(
        confirmInput.value)
      && (reauth !== 'password'
        || (passInput && passInput.value)));
  };
  confirmInput.oninput = syncGo;
  if (passInput) passInput.oninput = syncGo;
  confirmInput.focus();
  go.onclick = async () => {
    if (go.disabled || accountDeleting) return;
    if (gen !== window.Account.generation()
        || profileId !== cnProfileId()) {
      error.textContent = 'A conta ou o perfil mudou. '
        + 'Nada foi excluído.';
      return;
    }
    const password = passInput ? passInput.value : '';
    if (passInput) passInput.value = '';
    go.disabled = true;
    go.textContent = 'Excluindo…';
    error.textContent = '';
    accountDeleting = true;
    pauseMusic();
    const v = $('#video');
    if (v && !v.paused) v.pause();
    cnResetConnect();
    try {
      await Promise.race([cnWriteChain,
        new Promise(r => setTimeout(r, 3000))]);
      const result = await window.Account
        .deleteAccount(password);
      if (!result || !result.ok) {
        accountDeleting = false;
        if (window.Account.state().logged
            && !guestActive()) msStart();
        go.disabled = false;
        go.textContent = 'Excluir minha conta';
        error.textContent = (result && result.error)
          || 'Não consegui excluir agora. '
            + 'Nada foi apagado neste PC.';
        return;
      }
      accountDeleting = false;
      loginGateActive = false;
      closePlayer();
      closeNowPlaying();
      closeModal();
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
      toast(result.localClearFailed
        ? 'Conta excluída, mas downloads ou pré-cache '
          + 'desta conta não puderam ser apagados neste PC '
          + 'agora. Feche o app e apague a pasta de '
          + 'downloads do Lil Hub se quiser limpar tudo.'
        : result.cloudScrubbed
          ? 'Conta excluída e dados limpos. Documentos '
            + 'vazios podem restar na nuvem porque as '
            + 'regras atuais não permitem apagá-los.'
          : 'Conta e dados da nuvem excluídos.');
    } catch (e) {
      accountDeleting = false;
      if (window.Account.state().logged
          && !guestActive()) msStart();
      go.disabled = false;
      go.textContent = 'Excluir minha conta';
      error.textContent = 'Não consegui excluir agora. '
        + 'Nada foi apagado neste PC.';
    }
  };
}
function accountModal() {
  const account = window.Account.state();
  const activeProf = activeProfileSafe();
  /* Conta com infantil ativo pede PIN (sair da conta seria
     uma fuga da restricao). Tela de login obrigatoria nao
     trava: sem sessao, entrar vem primeiro. */
  if (activeProf && activeProf.kids && pinRecord(activeProf.id)
      && kidsUnlockedFor !== activeProf.id
      && !loginRequired()) {
    askKidsPin(activeProf, 'Abrir sua conta', () => {
      kidsUnlockedFor = activeProf.id;
      accountModal();
    });
    return;
  }
  if (!account.configured) {
    openModal('<h1>Sua conta</h1><p class="sub">O login não veio '
      + 'configurado nesta cópia do app. Suas coisas ficam salvas '
      + 'só neste PC.</p>'
      + '<button class="btn green js-close-modal">'
      + 'Entendi</button>');
    return;
  }
  if (account.logged && !guestActive()) {
    const auto = P.get('fb_sync_auto', true);
    openModal('<h1>Sua conta</h1>'
      + '<p class="sub">Conta conectada neste PC.<br>'
      + 'Perfis, curtidas, playlists, continuar assistindo e fila '
      + 'iguais no PC, celular e projetor.</p>'
      + sessionWarningHtml(account)
      + '<button class="btn green" id="ac-sync">Atualizar agora'
      + '</button>'
      + '<div class="set-line" style="margin-top:14px">'
      + '<div class="grow"><b>Atualizar sozinho</b>'
      + '<p>Guarda e busca suas coisas automaticamente.</p></div>'
      + '<button class="switch' + (auto ? ' on' : '')
      + '" id="ac-auto"></button></div>'
      + '<div class="set-line">'
      + '<div class="grow"><b>Música sincronizada entre aparelhos</b>'
      + '<p>Mesma música e mesmo minuto no PC, celular e '
      + 'projetor, em tempo real.</p></div>'
      + '<button class="switch'
      + (P.get('sync_music_live', true) ? ' on' : '')
      + '" id="ac-music-live"></button></div>'
      + '<div class="set-scope" style="margin-top:14px">'
      + privacyNoticeHtml() + '</div>'
      + '<button class="link" id="ac-logout">Sair da conta</button>'
      + '<button class="btn danger" id="ac-delete">'
      + 'Excluir minha conta</button>'
      + '<button class="link js-close-modal">Fechar</button>');
    $('#ac-sync').onclick = async () => {
      closeModal();
      await window.Account.syncNow(true);
    };
    $('#ac-auto').onclick = e => {
      const on = !P.get('fb_sync_auto', true);
      P.set('fb_sync_auto', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) window.Account.syncNow(false);
    };
    $('#ac-music-live').onclick = e => {
      const on = !P.get('sync_music_live', true);
      P.setQuiet('sync_music_live', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) { msLastPollAt = 0; msPoll(); }
    };
    $('#ac-delete').onclick = deleteAccountModal;
    $('#ac-logout').onclick = () => confirmModal('Sair da conta?',
      'Antes de sair, o app guarda tudo na sua conta. Depois '
      + 'você entra como convidado zerado neste PC, sem perfil, '
      + 'addons nem histórico da conta. Ao entrar de novo, '
      + 'suas coisas voltam.', 'Guardar e sair', async () => {
        await prepareIdentityExit();
        closePlayer();
        if (await window.Account.logout()) {
          loginGateActive = false;
          drawProfileChip();
          drawAccountChip(window.Account.state());
          startAppServices();
          setView('cine');
        }
      });
    return;
  }
  let register = false;
  const draw = () => {
    if (!loginGateActive && guestActive() && !register
        && !draw._guestShown) {
      draw._guestShown = true;
      openModal('<h1>Sua conta</h1>'
        + '<p class="sub">Você está como convidado neste PC. '
        + 'Suas coisas de convidado ficam só aqui, separadas de '
        + 'qualquer conta: faça login pra sincronizar com '
        + 'celular e projetor.</p>'
        + '<button class="btn green" id="ac-guest-login">'
        + 'Entrar ou criar conta</button>'
        + '<button class="link" id="ac-guest-exit">'
        + 'Sair do convidado</button>'
        + '<button class="link js-close-modal">'
        + 'Fechar</button>');
      $('#ac-guest-login').onclick = () => draw();
      $('#ac-guest-exit').onclick = async () => {
        await prepareIdentityExit();
        window.Account.exitGuest();
        draw._guestShown = false;
        drawProfileChip();
        drawAccountChip(window.Account.state());
        if (!showLoginGate()) closeModal();
      };
      return;
    }
    openModal('<h1>' + (register ? 'Criar sua conta'
      : 'Entrar na sua conta') + '</h1>'
      + '<p class="sub">' + (loginGateActive
        ? 'Entre pra guardar seus favoritos e continuar de onde '
          + 'parou em qualquer aparelho.'
        : 'Mesma conta do celular e do projetor: perfis, '
          + 'curtidas, playlists e continuar assistindo em '
          + 'todos os aparelhos.') + '</p>'
      + sessionWarningHtml(account)
      + '<label>E-mail</label>'
      + '<input type="email" id="ac-email" autocomplete="username" '
      + 'placeholder="seu@email.com">'
      + '<label>Senha'
      + (register ? '' : '<button class="forgot" id="ac-forgot">'
        + 'Esqueci a senha</button>') + '</label>'
      + '<input type="password" id="ac-pass" '
      + 'autocomplete="' + (register ? 'new-password'
        : 'current-password') + '" placeholder="Sua senha">'
      + '<button class="btn green" id="ac-go">'
      + (register ? 'Criar conta' : 'Entrar') + '</button>'
      + '<button class="link" id="ac-toggle">'
      + (register ? 'Já tenho conta, quero entrar'
        : 'Ainda não tenho conta, quero criar') + '</button>'
      + (account.google
        ? '<div class="divider">ou</div>'
          + '<button class="google-btn" id="ac-google">'
          + '<span class="g">G</span>Continuar com Google</button>'
          + '<div id="ac-google-box"></div>' : '')
      + (loginGateActive
        ? '<div class="divider">ou</div>'
          + '<button class="btn" id="ac-guest">'
          + 'Entrar como convidado</button>'
          + '<p class="sub" style="margin-top:10px">Convidado '
          + 'usa na hora, sem conta. Suas coisas ficam só neste '
          + 'PC: pra sincronizar e não perder ao trocar de '
          + 'aparelho, faça login depois.</p>' : ''));
    $('#ac-toggle').onclick = () => { register = !register; draw(); };
    const guestBtn = $('#ac-guest');
    if (guestBtn) guestBtn.onclick = () => {
      window.Account.enterGuest(false);
      loginGateActive = false;
      closeModal();
      toast('Você entrou como convidado.');
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
    const forgot = $('#ac-forgot');
    if (forgot) forgot.onclick = async () => {
      const email = $('#ac-email').value.trim();
      if (!email) { toast('Escreva seu e-mail primeiro.'); return; }
      const r = await window.lilhub.resetPassword(email);
      toast(r.ok ? 'Enviamos um e-mail pra você trocar a senha.'
        : (r.error || 'Não consegui enviar agora.'));
    };
    const go = async () => {
      const email = $('#ac-email').value.trim();
      const pass = $('#ac-pass').value;
      if (!email || !pass) {
        toast('Preencha e-mail e senha.'); return;
      }
      $('#ac-go').textContent = 'Um instante…';
      const exitState = await prepareIdentityExit();
      const r = await window.lilhub.login(email, pass, register);
      if (!r.ok) {
        restoreIdentityExit(exitState);
        toast(r.error || 'Não consegui entrar agora.');
        draw();
        $('#ac-email').value = email;
        return;
      }
      loginGateActive = false;
      closeModal();
      toast(register ? 'Conta criada. Bem-vindo ao Lil Hub!'
        : 'Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      loginGateActive = false;
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
    $('#ac-go').onclick = go;
    $('#ac-pass').onkeydown = e => { if (e.key === 'Enter') go(); };
    const gbtn = $('#ac-google');
    if (gbtn) gbtn.onclick = async () => {
      if (googleWaiting) return;
      const box = $('#ac-google-box');
      if (!account.googleReady) {
        /* Pendencia externa honesta, sem fingir fluxo. */
        box.innerHTML = '<p class="sub" style="margin-top:16px">'
          + 'Continuar com Google ainda está sendo liberado '
          + 'no PC. Por enquanto, entre com e-mail ou como '
          + 'convidado.</p>';
        return;
      }
      gbtn.disabled = true;
      googleWaiting = true; googleCode = '';
      box.innerHTML = '<p class="sub" style="margin-top:16px">'
        + 'Abrimos o navegador. Escolha sua conta lá e volte '
        + 'pra cá.</p>'
        + '<div class="code-box hidden" id="google-code"></div>'
        + '<button class="link" id="ac-google-cancel">Cancelar'
        + '</button>';
      $('#ac-google-cancel').onclick = () => {
        window.lilhub.googleCancel();
      };
      const exitState = await prepareIdentityExit();
      let r;
      try {
        r = await window.lilhub.googleLogin();
      } catch (e) {
        r = { ok: false,
          error: 'Login com Google não concluído.' };
      }
      googleWaiting = false;
      if (!r.ok) {
        restoreIdentityExit(exitState);
        toast(r.error || 'Login com Google não concluído.');
        if (!$('#modal').classList.contains('hidden')) draw();
        return;
      }
      loginGateActive = false;
      closeModal();
      toast('Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
  };
  draw();
}

/* ---------- player de musica em tela cheia ---------- */
let queueDrawerOpen = false;
let npDrawnSig = '';
let npCoverGen = 0;
let npCoverSongId = '';
function openNowPlaying() {
  if (!currentSong()) return;
  ensureLyrics(currentSong(), lyricState === 'none');
  $('#nowplaying').classList.remove('hidden');
  drawNowPlaying();
  updateLyricsUi(true);
  scheduleClipAfterAudio(currentSong(), playback.seq);
}
function closeNowPlaying() {
  cancelClipSchedule();
  const clip = $('#np-clip');
  if (clip && clip === clipPrewarmEl) {
    /* Minimizado nao pre-carrega nada novo; o elemento ja
       aquecido volta oculto e pausado pra reabertura. */
    clip.pause();
    clip.id = '';
    clip.style.display = 'none';
    document.body.appendChild(clip);
  } else if (clip) { clip.pause(); clip.remove(); }
  clipMode = false; /* preferencia fica pra proxima abertura */
  queueDrawerOpen = false;
  npDrawnSig = '';
  npCoverGen++;
  npCoverSongId = '';
  $('#nowplaying').classList.add('hidden');
  $('#nowplaying').innerHTML = '';
}
function mountClip() {
  const s = currentSong();
  if (!s || !clipCache[s.id]) return;
  const np = $('#nowplaying');
  if (np.classList.contains('hidden')) return;
  let clip = $('#np-clip');
  if (!clip && clipPrewarmEl
      && clipPrewarmEl.dataset.songId === s.id) {
    /* Mesmo elemento pre-aquecido: bytes ja no buffer. */
    clip = clipPrewarmEl;
    clip.id = 'np-clip';
    clip.style.display = '';
    np.insertBefore(clip, $('#np-shade'));
  }
  if (!clip) {
    clip = document.createElement('video');
    clip.id = 'np-clip';
    np.insertBefore(clip, $('#np-shade'));
  }
  const cand = clipCache[s.id];
  const key = s.id + '|' + (cand.label || '');
  if (clip.dataset.clipKey !== key || !clip.src) {
    clip.dataset.songId = s.id;
    clip.dataset.clipKey = key;
    clip.src = cand.direct ? cand.url : proxyUrl(cand);
  }
  clip.muted = true;
  const pos = effectivePosSec();
  if (Math.abs((clip.currentTime || 0) - pos) > 1.5)
    clip.currentTime = pos;
  clip.dataset.playSeq = String(playback.seq);
  /* Candidata morta nao deixa tela preta: tenta as
     proximas (outra altura/fonte) e, se nenhuma abrir,
     volta pra musica avisando. */
  clip.onerror = () => {
    if (currentSong() !== s || !clipMode) return;
    const tried = new Set(
      (clip.dataset.clipTried || '').split(',').filter(Boolean));
    tried.add(clip.dataset.clipKey || '');
    clip.dataset.clipTried = [...tried].join(',');
    const nextCand = (clipCands[s.id] || [])
      .filter(c => c && c.url
        && !tried.has(s.id + '|' + (c.label || '')))
      .sort((x, y) => clipCandHeight(y) - clipCandHeight(x))[0];
    if (nextCand) {
      clipCache[s.id] = nextCand;
      clip.dataset.clipKey = '';
      mountClip();
      return;
    }
    clipMode = false;
    clipPref = false;
    delete clipCache[s.id];
    toast('Videoclipe indisponível nesta música.');
    drawNowPlaying();
  };
  /* Seguidor: clipe mudo acompanha o remoto; audio local
     continua pausado. */
  if (!cnEffectivePlaying()) clip.pause();
  else clip.play().catch(() => {});
  clip.onended = () => clipEnded(clip);
}
/* Paleta da capa pro fundo premium: amostra 24x24 num canvas
   (sem blur/backdrop, leve pra Intel HD), tres cores medias
   de regioes distintas escurecidas viram gradientes radiais
   com transicao via @property. CORS/taint = fallback escuro. */
const npPaletteCache = {};
let npPaletteGen = 0;
function npSetPalette(colors) {
  const np = $('#nowplaying');
  if (!np || !colors) return;
  np.style.setProperty('--np-c1', colors[0]);
  np.style.setProperty('--np-c2', colors[1]);
  np.style.setProperty('--np-c3', colors[2]);
  /* Tinta da capa misturada com a base #111018: so cor em
     gradiente, sem blur novo. */
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(colors[0] || '');
  np.style.setProperty('--np-tint', m
    ? CA.tint([Number(m[1]), Number(m[2]), Number(m[3])])
    : CA.FALLBACK[0]);
  const base = colors[3] || colors[0];
  np.style.setProperty('--np-base', base);
  const bm = /rgb\((\d+),(\d+),(\d+)\)/.exec(base || '');
  const lum = bm ? (0.2126 * bm[1] + 0.7152 * bm[2]
    + 0.0722 * bm[3]) / 255 : 0;
  np.classList.toggle('np-light', lum > 0.52);
}
function applyNpPalette(song) {
  const gen = ++npPaletteGen;
  const cached = npPaletteCache[song.id];
  if (cached) { npSetPalette(cached); return; }
  const fallback = ['#1d2b53', '#123524', '#0b0b10'];
  npSetPalette(fallback);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const cv = document.createElement('canvas');
      cv.width = 24; cv.height = 24;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 24, 24);
      const data = ctx.getImageData(0, 0, 24, 24).data;
      const regions = [[0, 0, 12, 12], [12, 0, 24, 12],
        [0, 12, 24, 24]];
      const colors = regions.map(([x0, y0, x1, y1]) => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * 24 + x) * 4;
            const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
            const sat = Math.max(data[i], data[i + 1], data[i + 2])
              - Math.min(data[i], data[i + 1], data[i + 2]);
            if (lum < 18 || lum > 242) continue;
            const w = 1 + sat / 64;
            r += data[i] * w; g += data[i + 1] * w;
            b += data[i + 2] * w; n += w;
          }
        }
        if (!n) return null;
        const dark = v => Math.max(8,
          Math.min(150, Math.round(v / n * 0.62)));
        return 'rgb(' + dark(r) + ',' + dark(g) + ','
          + dark(b) + ')';
      });
      const out = colors.map((c, i) => c || fallback[i]);
      /* Base derivada da metade de baixo da capa: clara
         continua clara (texto preto), escura continua
         escura (texto branco), igual a referencia. */
      let br = 0, bg = 0, bb = 0, bn = 0;
      for (let y = 13; y < 24; y++) for (let x = 0; x < 24; x++) {
        const i = (y * 24 + x) * 4;
        br += data[i]; bg += data[i + 1]; bb += data[i + 2]; bn++;
      }
      let base = [br / bn, bg / bn, bb / bn];
      const lumOf = c => (0.2126 * c[0] + 0.7152 * c[1]
        + 0.0722 * c[2]) / 255;
      if (lumOf(base) > 0.5) {
        while (lumOf(base) > 0.78) base = base.map(v => v * 0.94);
        while (lumOf(base) < 0.64)
          base = base.map(v => v + (255 - v) * 0.06);
      } else {
        while (lumOf(base) > 0.17) base = base.map(v => v * 0.93);
        while (lumOf(base) < 0.07)
          base = base.map(v => v + (255 - v) * 0.05);
      }
      out.push('rgb(' + base.map(v => Math.round(v)).join(',') + ')');
      npPaletteCache[song.id] = out;
      /* Resposta velha (troca rapida de faixa) nao tinge
         nem anima por cima da capa atual. */
      if (CA.isCurrent(gen, npPaletteGen, song.id,
          currentSong() && currentSong().id))
        npSetPalette(out);
    } catch (e) {}
  };
  img.src = songImage(song, 226);
}

/* Troca de player so dentro do menu Mais: nenhum icone
   solto no player. Lista compacta, so players do PC. */
let npMoreAnchor = null, npMoreAnchorEl = null;
function npMenuBackHtml(title, sub) {
  return '<div class="np-more-head np-sub-head">'
    + '<button type="button" class="np-menu-back" '
    + 'id="np-menu-back" title="Voltar" '
    + 'aria-label="Voltar">' + icon('back')
    + '<span>Voltar</span></button>'
    + '<b>' + esc(title) + '</b>'
    + (sub ? '<span>' + esc(sub) + '</span>' : '')
    + '</div>';
}
function bindNpMenuBack(back) {
  const b = $('#np-menu-back');
  if (b) b.onclick = back;
}
function npSubmenuOpts(song, width) {
  return { anchor: npMoreAnchor,
    returnFocus: npMoreAnchorEl,
    anchorWidth: width || 348,
    back: () => openNpMoreMenu(song) };
}
function playerPreviewHtml(pr, song) {
  const art = song ? songImage(song, 400) : '';
  const cover = art ? '<img src="' + esc(art) + '" alt="">' : '<i></i>';
  const lines = '<span class="pp-line w70"></span><span class="pp-line w45"></span>';
  if (pr === 'galeria-projetor')
    return '<span class="player-preview pp-galeria" aria-hidden="true">'
      + '<span class="pp-galeria-side pp-galeria-prev">' + cover + '</span>'
      + '<span class="pp-galeria-main">' + cover + '</span>'
      + '<span class="pp-galeria-side pp-galeria-next">' + cover + '</span>'
      + '<span class="pp-galeria-lines"><b></b>' + lines + '</span>'
      + '<span class="pp-seek"><i></i></span>'
      + '<span class="pp-play"></span></span>';
  if (pr === 'centro-sereno')
    return '<span class="player-preview pp-centro" aria-hidden="true">'
      + '<span class="pp-centro-cover">' + cover + '</span>'
      + '<span class="pp-centro-lines"><b></b>' + lines + '</span>'
      + '<span class="pp-seek"><i></i></span>'
      + '<span class="pp-play"></span></span>';
  if (pr === 'editorial-largo')
    return '<span class="player-preview pp-editorial" aria-hidden="true">'
      + '<span class="pp-bleed">' + cover + '</span>'
      + '<span class="pp-side"><b></b>' + lines
      + '<span class="pp-seek"><i></i></span>'
      + '<span class="pp-play"></span></span></span>';
  return '<span class="player-preview pp-mesa" aria-hidden="true">'
    + '<span class="pp-cover">' + cover + '</span>'
    + '<span class="pp-side"><b></b>' + lines + '</span>'
    + '<span class="pp-wave">' + '<i></i>'.repeat(18) + '</span>'
    + '<span class="pp-play"></span></span>';
}
function openPlayerQuickSwitch(song) {
  const s = song || currentSong();
  const cur = playerPreset();
  openModal('<div class="np-more-menu player-switch" role="dialog" '
    + 'aria-label="Trocar player">'
    + npMenuBackHtml('Player', '')
    + '<div class="player-switch-grid">'
    + PZ.PC_PRESETS.map(pr =>
        '<button class="player-switch-card'
        + (pr === cur ? ' on' : '') + '" data-np-player="'
        + esc(pr) + '" aria-pressed="' + (pr === cur) + '">'
        + playerPreviewHtml(pr, s)
        + '<span class="player-switch-name">'
        + esc(PZ.PRESET_LABELS[pr])
        + (pr === cur ? icon('check') : '') + '</span>'
        + '</button>').join('')
    + '</div></div>', false, { anchor: npMoreAnchor,
      returnFocus: npMoreAnchorEl, anchorWidth: 760 });
  bindNpMenuBack(() => openNpMoreMenu(s));
  document.querySelectorAll('[data-np-player]')
    .forEach(b => {
      b.onclick = () => {
        closeModal();
        setSurfacePlayerPreset('pc', b.dataset.npPlayer);
      };
    });
}
function npWavePaint(frac) {
  const wave = document.querySelector('.np-wave');
  if (!wave) return;
  const on = Math.round(Math.max(0, Math.min(1, frac || 0))
    * wave.children.length);
  if (wave.dataset.on === String(on)) return;
  wave.dataset.on = String(on);
  Array.from(wave.children).forEach((bar, i) =>
    bar.classList.toggle('on', i < on));
}
function openNpMoreMenu(song, anchor) {
  if (anchor) {
    npMoreAnchor = anchorRectOf(anchor) || anchor;
    npMoreAnchorEl = anchor.nodeType ? anchor : null;
  }
  const s = song || currentSong();
  if (!s) return;
  const dl = downloadedEntry('music', s.id);
  const rows = [
    ['layers', 'Trocar player',
      PZ.PRESET_LABELS[playerPreset()] || '', 'np-player'],
    ['devices', 'Aparelhos', cnRemoteLabel() || 'Onde ouvir', 'np-devices'],
    ['shuffle', 'Aleatório', shuffleOn ? 'Ligado' : 'Desligado', 'np-shuffle'],
    ['repeat', 'Repetir', repeatMode === 2 ? 'Esta música'
      : repeatMode === 1 ? 'A fila' : 'Desligado', 'np-repeat'],
    ['sliders', 'Som', 'Equalizador e crossfade', 'np-sound'],
    ['mic', 'Letra', P.get('set_karaoke', true)
      ? 'Mostrando' : 'Oculta', 'np-lyric'],
    ['film', 'Só clipes', onlyClips ? 'Ligado' : 'Desligado',
      'np-onlyclips'],
    ['plus', 'Adicionar a playlist', '', 'np-playlist'],
    [dl ? 'check' : 'download', dl ? 'Baixada' : 'Baixar',
      dl ? 'Disponível offline' : 'Guardar neste PC', 'np-dl'],
    ['moon', 'Dormir', sleepLabel(), 'np-sleep'],
  ];
  openModal('<div class="np-more-menu" role="dialog" '
    + 'aria-label="Mais opções"><div class="np-more-head">'
    + '<b>Mais opções</b><span>' + esc(s.title) + '</span></div>'
    + '<div class="np-more-grid">'
    + rows.map(r => '<button class="np-more-row" '
      + 'data-np-more="' + r[3] + '">' + icon(r[0])
      + '<span>' + esc(r[1]) + '</span>'
      + (r[2] ? '<small>' + esc(r[2]) + '</small>' : '')
      + '</button>').join('')
    + '</div></div>', false, { anchor: npMoreAnchor,
      returnFocus: npMoreAnchorEl });
  document.querySelectorAll('[data-np-more]').forEach(b => {
    b.onclick = () => {
      /* Submenu substitui o menu no mesmo lugar ancorado,
         sempre com Voltar pro menu. */
      if (b.dataset.npMore === 'np-player') {
        openPlayerQuickSwitch(s);
        return;
      }
      if (b.dataset.npMore === 'np-devices') {
        openDevicesModal('picker', npSubmenuOpts(s));
        return;
      }
      if (b.dataset.npMore === 'np-sound') {
        soundModal(npSubmenuOpts(s, 520));
        return;
      }
      if (b.dataset.npMore === 'np-playlist') {
        addToPlaylistDialog(s, npSubmenuOpts(s));
        return;
      }
      if (b.dataset.npMore === 'np-lyric') {
        lyricModal(s, npSubmenuOpts(s));
        return;
      }
      if (b.dataset.npMore === 'np-sleep') {
        sleepModal(npSubmenuOpts(s));
        return;
      }
      const target = document.getElementById(b.dataset.npMore);
      closeModal();
      if (target) target.click();
    };
  });
}
function drawNowPlaying() {
  const s = currentSong();
  const np = $('#nowplaying');
  if (!s || np.classList.contains('hidden')) return;
  const a = audio();
  const hasClipNow = !!clipCache[s.id];
  const clipQH = clipMode && hasClipNow
    ? clipCandHeight(clipCache[s.id]) : 0;
  const next = queue[queueAt + 1];
  const prevSongItem = queue[queueAt - 1];
  const dl = downloadedEntry('music', s.id);
  const remoteLabel = cnRemoteLabel();
  const karaoke = P.get('set_karaoke', true);
  /* Assinatura estrutural: redesenhar o innerHTML a cada
     publicacao do ativo (seguidor, ~8s) ou sync trocava o
     botao debaixo do clique e o clique sumia. Sem mudanca
     estrutural, so atualiza icone/letra no lugar. Playing,
     posicao e contagem do Dormir ficam fora da assinatura
     (tick/updateMusicUi/sleepTick cuidam no lugar). */
  /* Fila/próxima/aleatório/repetir fora da assinatura:
     mudam no lugar (gaveta, linha A seguir e botões), sem
     redesenhar a tela, piscar a capa ou fechar a gaveta. */
  const sig = [s.id, s.title, s.artist, s.album || '',
    clipMode, clipPref, hasClipNow, clipQH, isLiked(s),
    onlyClips, !!dl, karaoke, remoteLabel, queueDrawerOpen,
    sleepEndOfTrack ? 'end' : sleepAtMs ? 'on' : 'off',
    lyricVersion, lyricState, playerPreset(),
    playerPreset() === 'mesa-som'
      ? queue.slice(queueAt + 1, queueAt + 3)
          .map(n => n.id).join(',')
      : playerPreset() === 'galeria-projetor'
        ? [queue[queueAt - 1], queue[queueAt + 1]]
            .map(n => n ? n.id : '').join(',') : ''].join('|');
  if (sig === npDrawnSig && $('#np-ui')) {
    applyCoverAnim();
    setPlayIcon($('#np-play'), cnEffectivePlaying());
    const shuffleBtn = $('#np-shuffle');
    if (shuffleBtn)
      shuffleBtn.classList.toggle('on', !!shuffleOn);
    const repeatBtn = $('#np-repeat');
    if (repeatBtn) {
      repeatBtn.classList.toggle('on', !!repeatMode);
      repeatBtn.innerHTML = icon('repeat')
        + (repeatMode === 2 ? '<small>1</small>' : '');
    }
    if (queueDrawerOpen) refreshQueueDrawer();
    updateLyricsUi(false);
    if (clipMode) mountClip();
    return;
  }
  npDrawnSig = sig;
  const npFocusKey = captureFocusKey(np);
  np.dataset.preset = playerPreset();
  /* Crossfade da troca de faixa: guarda a capa anterior e a
     geometria dela antes de redesenhar; depois do render ela
     vira fantasma sobre a nova e some no tempo do estilo.
     Generation nova a cada troca: fantasma de troca velha
     nunca fica por cima da atual. Sem capa anterior, sem
     fantasma (fallback tingido aparece direto). */
  const coverGen = ++npCoverGen;
  const prevCoverEl = $('#np-cover');
  const prevRect = prevCoverEl && npCoverSongId
      && npCoverSongId !== s.id
      && !prevCoverEl.classList.contains('cover-fallback')
    ? prevCoverEl.getBoundingClientRect() : null;
  const prevSrc = prevRect ? prevCoverEl.src : '';
  const posSec = cnIsFollower()
    ? cnFollowerPosMs() / 1000 : a.currentTime || 0;
  const durSec = a.duration || s.duration || s.dur || 0;
  np.style.setProperty('--np-art',
    songImage(s, 1200)
      ? 'url("' + songImage(s, 1200).replace(/"/g, '') + '")'
      : 'none');
  np.innerHTML =
    '<div id="np-bg"></div><div id="np-shade"></div>'
    + (clipQH ? '<div id="np-clip-q">' + clipQH + 'p</div>' : '')
    + '<div id="np-ui"><div id="np-head">'
    + '<button class="ctl" id="np-close" title="Voltar" '
    + 'aria-label="Voltar">'
    + icon('shrink') + '</button>'
    + '<span class="brand">LIL <i>HUB</i></span>'
    + ((hasClipNow || clipPref)
      ? '<div id="np-mode"><button id="np-mode-music" class="'
        + (clipMode ? '' : 'on') + '">Música</button>'
        + '<button id="np-mode-clip" class="' + (clipMode ? 'on' : '')
        + '">Videoclipe</button></div>' : '')
    + '</div><div id="np-main"><div id="np-left">'
    + '<button type="button" class="np-gallery np-gallery-prev" '
    + 'id="np-gallery-prev"'
    + (prevSongItem ? ' title="Anterior: '
        + esc(prevSongItem.title) + '" aria-label="Anterior: '
        + esc(prevSongItem.title) + '"'
        : ' disabled aria-label="Sem música anterior"')
    + '>' + (prevSongItem && songImage(prevSongItem, 800)
        ? '<img loading="lazy" decoding="async" src="'
          + esc(songImage(prevSongItem, 800)) + '"'
          + songCoverAttr(prevSongItem, 800) + ' alt="">'
        : '<span class="np-gallery-fallback">'
          + esc(prevSongItem
              ? prevSongItem.title.slice(0, 1).toUpperCase()
              : '') + '</span>')
    + '<span class="np-gallery-label">Anterior'
    + (prevSongItem ? ' · ' + esc(prevSongItem.title) : '')
    + '</span></button>'
    + (clipMode ? '' : '<img id="np-cover" decoding="async" src="'
        + esc(songImage(s, 1600)) + '"' + songCoverAttr(s, 1600)
        + ' alt="">')
    + '<button type="button" class="np-gallery np-gallery-next" '
    + 'id="np-gallery-next"'
    + (next ? ' title="Próxima: ' + esc(next.title)
        + '" aria-label="Próxima: ' + esc(next.title) + '"'
        : ' disabled aria-label="Sem próxima música"')
    + '>' + (next && songImage(next, 800)
        ? '<img loading="lazy" decoding="async" src="'
          + esc(songImage(next, 800)) + '"'
          + songCoverAttr(next, 800) + ' alt="">'
        : '<span class="np-gallery-fallback">'
          + esc(next ? next.title.slice(0, 1).toUpperCase()
              : '') + '</span>')
    + '<span class="np-gallery-label">Próxima'
    + (next ? ' · ' + esc(next.title) : '')
    + '</span></button>'
    + '<div class="np-arch np-chips" aria-hidden="true">'
    + '<span>' + esc(s.album || 'Álbum') + '</span><span>'
    + esc(s.artist) + '</span></div>'
    + '<div id="np-info"><div class="np-eyebrow">'
    + 'Tocando agora</div><div id="np-title">' + esc(s.title)
    + '</div><div class="np-meta-row"><div id="np-artist">'
    + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div>'
    + '<button class="np-like' + (isLiked(s) ? ' on' : '')
    + '" id="np-like" title="' + (isLiked(s) ? 'Curtida' : 'Curtir')
    + '" aria-label="' + (isLiked(s) ? 'Curtida' : 'Curtir')
    + '" aria-pressed="' + (isLiked(s) ? 'true' : 'false') + '">'
    + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '<span class="np-like-label">'
    + (isLiked(s) ? 'Curtida' : 'Curtir')
    + '</span></button></div>'
    + (remoteLabel
      ? '<div class="np-remote">' + icon('devices')
        + esc(remoteLabel) + '</div>' : '')
    + '<button type="button" class="np-context" '
    + 'id="np-album" title="Abrir álbum" '
    + 'aria-label="Abrir álbum de ' + esc(s.title) + '">'
    + '<img src="'
    + esc(songImage(s, 226)) + '"' + songCoverAttr(s, 226)
    + ' alt=""><span><small>'
    + esc(s.album ? 'Do álbum' : 'Álbum') + '</small><b>'
    + esc(s.album || 'Abrir álbum') + '</b><em>'
    + esc(s.artist) + (durSec ? ' · ' + fmtT(durSec) : '')
    + '</em></span>' + icon('chevronRight') + '</button>'
    + '</div>'
    /* Fila nunca embutida no player: so no botao Fila
       das ferramentas, que abre a gaveta sob demanda. */
    /* Secundarias agrupadas e discretas, todas ligadas
       abaixo (local e seguidor). */
    + '<div id="np-tools">'
    + '<button class="tool devices-btn'
    + (remoteLabel ? ' on' : '')
    + '" id="np-devices" title="Aparelhos">'
    + icon('devices') + 'Aparelhos</button>'
    + '<button class="tool" id="np-queue" '
    + 'aria-expanded="' + (queueDrawerOpen ? 'true' : 'false')
    + '">' + icon('queue') + 'Fila</button>'
    + '<button class="tool" id="np-more" title="Menu" '
    + 'aria-label="Menu">' + icon('dotsH')
    + 'Menu</button>'
    + '<button class="tool" id="np-sound">' + icon('sliders')
    + 'Som</button>'
    + '<button class="tool' + (karaoke ? ' on' : '')
    + '" id="np-lyric">' + icon('mic') + 'Letra</button>'
    + '<button class="tool' + (onlyClips ? ' on' : '')
    + '" id="np-onlyclips">' + icon('film') + 'Só clipes</button>'
    + '<button class="tool" id="np-playlist">' + icon('plus')
    + 'Playlist</button>'
    + '<button class="tool' + (dl ? ' on' : '') + '" id="np-dl">'
    + icon(dl ? 'check' : 'download')
    + (dl ? 'Baixada' : 'Baixar') + '</button>'
    + '<button class="tool" id="np-sleep">' + icon('moon')
    + esc(sleepLabel()) + '</button>'
    + '</div>'
    + '<div id="np-seekwrap"><div class="np-wave" '
    + 'aria-hidden="true">'
    + Array.from({ length: 112 }, (_, i) =>
        '<i style="--h:' + (18 + Math.round(34 *
          Math.abs(Math.sin(i * 1.37) * .62
            + Math.sin(i * .31) * .38))) + 'px;--x:'
          + (i / 111 * 100).toFixed(2) + '%"></i>').join('')
    + '</div><span id="np-cur">'
    + fmtT(posSec) + '</span>'
    + '<input id="np-seek" type="range" min="0" max="1000" value="'
    + (durSec ? Math.floor(posSec / durSec * 1000) : 0)
    + '"><span id="np-dur">' + fmtT(durSec)
    + '</span></div>'
    + '<div id="np-controls">'
    + '<button class="ctl' + (shuffleOn ? ' on' : '')
    + '" id="np-shuffle" title="Aleatório" '
    + 'aria-label="Aleatório">' + icon('shuffle')
    + '</button>'
    + '<button class="ctl" id="np-prev" title="Anterior" '
    + 'aria-label="Anterior">'
    + icon('prev') + '</button>'
    + '<button class="ctl main" id="np-play" title="Tocar/pausar" '
    + 'aria-label="Tocar/pausar">'
    + icon(cnEffectivePlaying() ? 'pause' : 'play')
    + '</button>'
    + '<button class="ctl" id="np-next" title="Próxima" '
    + 'aria-label="Próxima">'
    + icon('next') + '</button>'
    + '<button class="ctl' + (repeatMode ? ' on' : '')
    + '" id="np-repeat" title="Repetir" aria-label="Repetir">'
    + icon('repeat')
    + (repeatMode === 2 ? '<small>1</small>' : '') + '</button>'
    + '</div>'
    + '<div id="np-volume">' + icon('volume')
    + '<input id="np-volume-range" type="range" min="0" '
    + 'max="100" value="' + Math.round(volumeLevel * 100)
    + '" aria-label="Volume"></div>'
    + '<div id="np-nextup" aria-label="A seguir">'
    + queue.slice(queueAt + 1, queueAt + 3).map((n, i) =>
        '<button class="np-next-card" data-next-at="'
        + (queueAt + 1 + i) + '" title="Tocar '
        + esc(n.title) + '"><img loading="lazy" '
        + 'decoding="async" src="' + esc(songImage(n, 226))
        + '"' + songCoverAttr(n, 226) + ' alt=""><span><b>'
        + esc(n.title) + '</b><small>' + esc(n.artist)
        + '</small></span></button>').join('') + '</div></div>'
    + (karaoke
      ? '<div id="np-lyrics">' + karaokeHtml(posSec)
        + '</div>' : '<div id="np-lyrics" class="np-no-lyrics">'
        + '</div>')
    + '</div></div>'
    + (queueDrawerOpen ? queueDrawerHtml() : '');
  np.style.setProperty('--np-progress',
    (durSec ? posSec / durSec * 100 : 0) + '%');
  npWavePaint(durSec ? posSec / durSec : 0);
  const npPlay = $('#np-play');
  if (npPlay) npPlay.dataset.playIcon =
    cnEffectivePlaying() ? 'pause' : 'play';
  np.classList.toggle('np-clip-mode', !!clipMode);
  np.classList.toggle('np-lyrics-off', !karaoke);
  npCoverSongId = s.id;
  setupCanvasPc(s);
  applyCoverAnim();
  const coverP = coverAnimNow(cnEffectivePlaying());
  const newCover = $('#np-cover');
  if (newCover && !songImage(s, 1600))
    newCover.classList.add('cover-fallback');
  if (prevRect && prevSrc && newCover
      && coverP.crossfadeMs > 0
      && CA.isCurrent(coverGen, npCoverGen, s.id,
        currentSong() && currentSong().id)) {
    const ghost = document.createElement('img');
    ghost.className = 'np-cover-prev';
    ghost.alt = '';
    ghost.src = prevSrc;
    ghost.style.left = prevRect.left + 'px';
    ghost.style.top = prevRect.top + 'px';
    ghost.style.width = prevRect.width + 'px';
    ghost.style.height = prevRect.height + 'px';
    ghost.style.transitionDuration = coverP.crossfadeMs + 'ms';
    np.appendChild(ghost);
    newCover.classList.add('cover-in');
    requestAnimationFrame(() => {
      ghost.style.opacity = '0';
    });
    setTimeout(() => ghost.remove(),
      coverP.crossfadeMs + 80);
  }
  applyNpPalette(s);
  ensureLyrics(s);
  if (clipMode) mountClip();
  updateLyricsUi(true);
  $('#np-close').onclick = closeNowPlaying;
  const npArtist = $('#np-artist');
  if (npArtist) npArtist.onclick = () => {
    closeNowPlaying();
    openArtist({ name: R.cleanArtist(s.artist),
      id: s.artistId || '', image: songImage(s) });
  };
  const mm = $('#np-mode-music'), mc = $('#np-mode-clip');
  if (mm) mm.onclick = () => setClipMode(false);
  if (mc) mc.onclick = () => setClipMode(true);
  $('#np-like').onclick = () => { toggleLike(s); drawNowPlaying(); updateMusicUi(); };
  $('#np-queue').onclick = () => {
    queueDrawerOpen = !queueDrawerOpen; drawNowPlaying();
  };
  $('#np-playlist').onclick = () => addToPlaylistDialog(s);
  $('#np-onlyclips').onclick = async () => {
    onlyClips = !onlyClips;
    toast(onlyClips
      ? 'Modo Só Clipe: a fila procura músicas com videoclipe.'
      : 'Modo Só Clipe desligado.');
    if (onlyClips && !(await hasClip(s))) nextSong(false);
    else if (onlyClips) setClipMode(true);
    drawNowPlaying();
  };
  $('#np-dl').onclick = () => downloadSong(s);
  $('#np-lyric').onclick = () => {
    P.set('set_karaoke', !P.get('set_karaoke', true));
    drawNowPlaying();
  };
  $('#np-sound').onclick = soundModal;
  $('#np-sleep').onclick = sleepModal;
  $('#np-shuffle').onclick = () => toggleShuffle();
  $('#np-repeat').onclick = () => cycleRepeat();
  $('#np-prev').onclick = prevSong;
  $('#np-next').onclick = () => nextSong(false);
  $('#np-play').onclick = () => { toggleMusicPlay(); };
  $('#np-devices').onclick = () => openDevicesModal('picker');
  $('#np-more').onclick = e => openNpMoreMenu(s, e.currentTarget);
  const npGalleryPrev = $('#np-gallery-prev');
  if (npGalleryPrev && prevSongItem)
    npGalleryPrev.onclick = prevSong;
  const npGalleryNext = $('#np-gallery-next');
  if (npGalleryNext && next)
    npGalleryNext.onclick = () => nextSong(false);
  const npVolume = $('#np-volume-range');
  if (npVolume) npVolume.oninput = e =>
    setVolumeUi(Number(e.target.value));
  const npAlbum = $('#np-album');
  if (npAlbum) npAlbum.onclick = () => {
    closeNowPlaying();
    openSongAlbum(s);
  };
  enrichSongAlbum(s);
  np.querySelectorAll('[data-next-at]').forEach(card => {
    card.onclick = () => {
      const at = Number(card.dataset.nextAt);
      const song = queue[at];
      if (cnFollowerCommand('select',
          { index: at, songId: song && song.id },
          { playing: true, posMs: 0 }, () => {
            queueAt = at;
            musicWantPlay = false;
            playback.pauseAll();
            loadedSongId = '';
            if (song) {
              setMusicResume(0, song.id);
              showMusicBar(song);
            }
          })) return;
      queueAt = at;
      playSong({ fresh: true });
    };
  });
  $('#np-seek').oninput = e => {
    const dur = audio().duration
      || (s && (s.duration || s.dur)) || 0;
    if (dur) seekMusicTo(Number(e.target.value) / 1000 * dur);
  };
  bindQueueDrawer();
  /* Redraw estrutural (curtir, letra, fila, faixa):
     foco volta pro mesmo controle; fila fechada ou
     item removido cai no botao Fila/Limpar, nao no body. */
  if (npFocusKey) restoreFocusKey(np, npFocusKey,
    npFocusKey.act ? (queueDrawerOpen
      ? 'qd-clear' : 'np-queue') : 'np-play');
}
function setShuffleTo(next) {
  next = !!next;
  if (next === shuffleOn && !cnIsFollower()) return;
  if (cnFollowerCommand('shuffle', { shuffle: next },
      { shuffle: next }, () => {
        shuffleOn = next;
        if (next) shuffleUpcomingQueue();
        else queueChangedLocal();
      })) {
    refreshQueueDrawer();
    publishMpris(false);
    return;
  }
  shuffleOn = next;
  if (next) shuffleUpcomingQueue();
  else queueChangedLocal();
  saveQueueState();
  if (cnIsActiveMe()) cnPublishSession({ force: true });
  refreshQueueDrawer();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  publishMpris(false);
}
function toggleShuffle() { setShuffleTo(!shuffleOn); }
function setRepeatTo(next, quiet) {
  next = Math.max(0, Math.min(2, Number(next) || 0));
  const label = next === 1 ? 'Repetir a fila.'
    : next === 2 ? 'Repetir esta música.'
    : 'Repetir desligado.';
  if (cnFollowerCommand('repeat', { repeat: next },
      { repeat: next }, () => { repeatMode = next; })) {
    if (!quiet) toast(label);
    publishMpris(false);
    return;
  }
  repeatMode = next;
  saveQueueState();
  if (cnIsActiveMe()) cnPublishSession({ force: true });
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  if (!quiet) toast(label);
  publishMpris(false);
}
function cycleRepeat() { setRepeatTo((repeatMode + 1) % 3); }
/* Fila: arrastar e soltar as próximas (subir/descer
   continua), gaveta permanece aberta e a atualização é
   otimista no lugar: só a gaveta troca, com a rolagem
   preservada, sem esvaziar nem piscar a tela toda.
   Seguidor manda queueMove pro ativo e já mostra a ordem
   nova; snapshot antigo não reverte (guarda otimista do
   Connect) e timeout avisa na tela. */
let queueDragAt = -1;
function queueDrawerHtml() {
  const items = queue.slice(Math.max(0, queueAt - 2), queueAt + 30);
  const base = Math.max(0, queueAt - 2);
  return '<div id="queue-drawer"><div class="qd-head">'
    + '<h2>Fila</h2>'
    + '<button type="button" id="qd-close" '
    + 'title="Fechar fila" aria-label="Fechar fila">'
    + icon('x') + '</button></div>'
    + '<p class="muted qd-sub">'
    + 'Arraste as próximas pra mudar a ordem.</p>'
    + '<button class="btn" id="qd-clear" style="margin-bottom:14px">'
    + 'Limpar próximas</button>'
    + items.map((s, i) => {
      const at = base + i;
      const upcoming = at > queueAt;
      return '<div class="song' + (at === queueAt ? ' playing' : '')
        + '" data-at="' + at + '" data-song-id="'
        + esc(s.id) + '"'
        + (upcoming ? ' draggable="true"' : '')
        + '><img loading="lazy" decoding="async" src="'
        + esc(songImage(s, 226)) + '"' + songCoverAttr(s, 226)
        + ' alt="" draggable="false"><div><div class="st">'
        + esc(s.title)
        + '</div><div class="sa">' + esc(s.artist) + '</div></div>'
        + (upcoming
          ? '<span class="q-grip" title="Arrastar pra mudar '
            + 'a ordem">' + icon('dotsV') + '</span>'
            + '<div class="acts" style="display:flex">'
            + '<button data-up="' + at
            + '" title="Subir na fila">' + icon('back')
            + '</button>'
            + '<button data-down="' + at
            + '" title="Descer na fila">' + icon('fwd')
            + '</button>'
            + '<button data-rm="' + at + '" title="Tirar da fila">'
            + icon('x') + '</button></div>' : '')
        + '</div>';
    }).join('') + '</div>';
}
function refreshQueueDrawer() {
  if (!queueDrawerOpen) return;
  const drawer = $('#queue-drawer');
  if (!drawer) return;
  const scroll = drawer.scrollTop;
  const focusKey = captureFocusKey(drawer);
  const tpl = document.createElement('template');
  tpl.innerHTML = queueDrawerHtml().trim();
  const fresh = tpl.content.firstElementChild;
  if (!fresh) return;
  drawer.replaceWith(fresh);
  fresh.scrollTop = scroll;
  bindQueueDrawer();
  /* Subir/descer/remover/limpar: foco segue a mesma
     acao na mesma musica; removida cai em Limpar. */
  if (focusKey)
    restoreFocusKey(fresh, focusKey, 'qd-clear');
}
function applyQueueCmdOptimistic(cmd) {
  const applyLocal = () => {
    const out = CN.applyQueueCommand(queue, queueAt, cmd);
    queue = out.queue;
    queueAt = out.index;
    queueChangedLocal();
  };
  if (cnFollowerCommand(cmd.type, cmd.payload, {},
      applyLocal)) {
    refreshQueueDrawer();
    return;
  }
  applyLocal();
  saveQueueState();
  if (cnIsActiveMe()) cnPublishSession({ force: true });
  refreshQueueDrawer();
  drawSidePanel();
}
function bindQueueDrawer() {
  const close = $('#qd-close');
  if (close) close.onclick = () => {
    queueDrawerOpen = false;
    drawNowPlaying();
    const back = $('#np-queue');
    if (back) back.focus({ preventScroll: true });
  };
  const clear = $('#qd-clear');
  if (!clear) return;
  clear.onclick = () => {
    if (cnFollowerCommand('queueClearUpcoming', {}, {},
        () => {
          queue = queue.slice(0, queueAt + 1);
          queueChangedLocal();
        })) {
      refreshQueueDrawer();
      return;
    }
    queue = queue.slice(0, queueAt + 1);
    queueChangedLocal();
    saveQueueState();
    if (cnIsActiveMe()) cnPublishSession({ force: true });
    refreshQueueDrawer();
    drawSidePanel();
  };
  document.querySelectorAll('#queue-drawer .song').forEach(row => {
    row.ondragstart = e => {
      const at = Number(row.dataset.at);
      if (at <= queueAt) { e.preventDefault(); return; }
      queueDragAt = at;
      row.classList.add('q-dragging');
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(at));
      } catch (err) {}
    };
    row.ondragend = () => {
      queueDragAt = -1;
      document.querySelectorAll(
        '#queue-drawer .q-dragging, '
        + '#queue-drawer .q-drop-before, '
        + '#queue-drawer .q-drop-after').forEach(x =>
          x.classList.remove('q-dragging', 'q-drop-before',
            'q-drop-after'));
    };
    row.ondragover = e => {
      const at = Number(row.dataset.at);
      if (queueDragAt < 0 || at <= queueAt
          || at === queueDragAt) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) {}
      const rect = row.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      row.classList.toggle('q-drop-after', after);
      row.classList.toggle('q-drop-before', !after);
    };
    row.ondragleave = () => row.classList.remove(
      'q-drop-before', 'q-drop-after');
    row.ondrop = e => {
      e.preventDefault();
      const from = queueDragAt;
      const at = Number(row.dataset.at);
      const rect = row.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      queueDragAt = -1;
      if (from < 0 || at <= queueAt || from === at) return;
      let to = after ? at + 1 : at;
      if (from < to) to -= 1;
      to = Math.max(queueAt + 1,
        Math.min(queue.length - 1, to));
      /* Soltar depois da ultima visivel vai pro fim. */
      if (after && at === queue.length - 1)
        to = queue.length - 1;
      if (to === from) return;
      const song = queue[from];
      applyQueueCmdOptimistic({ type: 'queueMove',
        payload: { fromIndex: from, toIndex: to,
          songId: song && song.id } });
    };
    row.onclick = e => {
      const at = Number(row.dataset.at);
      const song = queue[at];
      const rm = e.target.closest('[data-rm]');
      const up = e.target.closest('[data-up]');
      const down = e.target.closest('[data-down]');
      if (rm || up || down) {
        const cmd = rm
          ? { type: 'queueRemove',
              payload: { index: at,
                songId: song && song.id } }
          : { type: 'queueMove',
              payload: { fromIndex: at,
                toIndex: up ? at - 1 : at + 1,
                songId: song && song.id } };
        if (cmd.type === 'queueMove'
            && (cmd.payload.toIndex <= queueAt
              || cmd.payload.toIndex >= queue.length))
          return;
        applyQueueCmdOptimistic(cmd);
        return;
      }
      if (cnFollowerCommand('select',
          { index: at, songId: song && song.id },
          { playing: true, posMs: 0 }, () => {
            queueAt = at;
            musicWantPlay = false;
            playback.pauseAll();
            loadedSongId = '';
            if (song) {
              setMusicResume(0, song.id);
              showMusicBar(song);
            }
          })) return;
      queueAt = at;
      playSong({ fresh: true });
    };
  });
}

/* ---------- painel Tocando agora (lado direito) ---------- */
let npSideWanted = false;
function sideLyricHtml() {
  return lyricsListHtml(true);
}
function drawSidePanel() {
  const panel = $('#np-side');
  if (!panel) return;
  const s = currentSong();
  if (!s || !npSideWanted) {
    const hadFocus = panel.contains(document.activeElement);
    panel.classList.add('hidden');
    if (hadFocus) {
      const back = $('#mb-side');
      if (back && !back.closest('.hidden'))
        back.focus({ preventScroll: true });
    }
    return;
  }
  const focusKey = captureFocusKey(panel);
  const wasHidden = panel.classList.contains('hidden');
  const body = panel.querySelector('.side-body');
  const scroll = body ? body.scrollTop : 0;
  panel.classList.remove('hidden');
  const next = queue.slice(queueAt + 1, queueAt + 13);
  panel.innerHTML =
    '<div class="side-head"><b>Tocando agora</b>'
    + '<button class="side-x" id="side-close" title="Fechar painel" '
    + 'aria-label="Fechar painel">' + icon('x') + '</button></div>'
    + '<div class="side-body">'
    + '<img class="side-cover" decoding="async" src="'
    + esc(songImage(s, 816)) + '"' + songCoverAttr(s, 816)
    + ' alt="">'
    + '<div class="side-meta"><div class="side-title">'
    + esc(s.title) + '</div><div class="side-artist">'
    + esc(s.artist) + (s.album ? ' · ' + esc(s.album) : '')
    + '</div>'
    + (cnRemoteLabel()
      ? '<div class="side-remote">' + icon('devices')
        + esc(cnRemoteLabel()) + '</div>' : '')
    + '</div>'
    + '<div class="side-controls">'
    + '<button class="ctl" id="side-prev" title="Anterior" '
    + 'aria-label="Anterior">' + icon('prev') + '</button>'
    + '<button class="ctl main" id="side-play" '
    + 'title="Tocar/pausar" aria-label="Tocar/pausar">'
    + icon(cnEffectivePlaying() ? 'pause' : 'play') + '</button>'
    + '<button class="ctl" id="side-next" title="Próxima" '
    + 'aria-label="Próxima">' + icon('next') + '</button></div>'
    + '<div class="side-actions">'
    + '<button class="tool' + (isLiked(s) ? ' on' : '')
    + '" id="side-like">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + (isLiked(s) ? 'Curtida' : 'Curtir') + '</button>'
    + '<button class="tool" id="side-menu">' + icon('queue')
    + 'Mais opções</button>'
    + '<button class="tool" id="side-expand">' + icon('expand')
    + 'Tela cheia</button>'
    + '<button class="tool devices-btn'
    + (cnRemoteLabel() ? ' on' : '')
    + '" id="side-devices" title="Aparelhos">'
    + icon('devices') + 'Aparelhos</button></div>'
    + '<div class="side-box"><h3>Letra</h3>'
    + '<div id="side-lyric">' + sideLyricHtml() + '</div></div>'
    + '<div class="side-box"><h3>A seguir</h3>'
    + (next.length
      ? next.map((n, i) => '<div class="side-next" data-at="'
        + (queueAt + 1 + i)
        + '"><img loading="lazy" decoding="async" src="'
        + esc(songImage(n, 226)) + '"' + songCoverAttr(n, 226)
        + ' alt=""><div><div class="st">'
        + esc(n.title) + '</div><div class="sa">' + esc(n.artist)
        + '</div></div><span class="dur">'
        + fmtT(n.duration || n.dur) + '</span></div>').join('')
      : '<p class="muted side-empty">A fila continua com o rádio '
        + 'do seu gosto.</p>')
    + '</div></div>';
  const newBody = panel.querySelector('.side-body');
  if (newBody && !wasHidden) newBody.scrollTop = scroll;
  const sideCover = panel.querySelector('.side-cover');
  if (sideCover) {
    if (!songImage(s, 816))
      sideCover.classList.add('cover-fallback');
    if (panel.dataset.coverSongId
        && panel.dataset.coverSongId !== s.id
        && coverAnimNow(cnEffectivePlaying()).crossfadeMs > 0)
      sideCover.classList.add('cover-in');
    panel.dataset.coverSongId = s.id;
  }
  applyCoverAnim();
  ensureLyrics(s);
  updateLyricsUi(true);
  $('#side-close').onclick = () => {
    npSideWanted = false;
    drawSidePanel();
    updateMusicUi();
  };
  const sideArtist = panel.querySelector('.side-artist');
  if (sideArtist) sideArtist.onclick = () => openArtist(
    { name: R.cleanArtist(s.artist), id: s.artistId || '',
      image: songImage(s) });
  const sidePlay = $('#side-play');
  if (sidePlay) sidePlay.dataset.playIcon =
    cnEffectivePlaying() ? 'pause' : 'play';
  $('#side-prev').onclick = prevSong;
  $('#side-play').onclick = () => { toggleMusicPlay(); };
  $('#side-next').onclick = () => nextSong(false);
  const sideLike = $('#side-like');
  if (sideLike) sideLike.dataset.liked = String(isLiked(s));
  $('#side-like').onclick = () => { toggleLike(s); };
  $('#side-menu').onclick = () => songMenu(s);
  $('#side-expand').onclick = openNowPlaying;
  $('#side-devices').onclick = () => openDevicesModal('picker');
  panel.querySelectorAll('.side-next').forEach(row => {
    row.onclick = () => {
      const at = Number(row.dataset.at);
      const song = queue[at];
      if (cnFollowerCommand('select',
          { index: at, songId: song && song.id },
          { playing: true, posMs: 0 }, () => {
            queueAt = at;
            musicWantPlay = false;
            playback.pauseAll();
            loadedSongId = '';
            if (song) {
              setMusicResume(0, song.id);
              showMusicBar(song);
            }
          })) return;
      queueAt = at;
      playSong({ fresh: true });
    };
  });
  if (focusKey)
    restoreFocusKey(panel, focusKey, 'side-play');
}

function soundModal(opts) {
  const o = opts || {};
  ensureEq();
  const preset = P.get('set_eq_preset', 0);
  const fade = P.get('set_crossfade_sec', 5);
  const bandVal = i => preset === EQ_PRESETS.length - 1
    ? P.get('eq_custom_' + i, 0) : Math.round(EQ_CURVES[preset][i] * 100);
  const follower = cnIsFollower();
  const volNow = Math.round((mprisState()
    ? mprisState().volume : volumeLevel) * 100);
  openModal((o.back ? npMenuBackHtml('Som', '') : '')
    + '<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Som</h1>'
    + '<p class="sub set-modal-sub">Crossfade de '
    + (fade ? fade + 's' : 'desligado')
    + ' · equalizador ' + esc(EQ_PRESETS[preset])
    + '.</p>'
    + '<label>Volume' + (follower
      ? ' (' + esc(cnRemoteLabel() || 'outro aparelho') + ')'
      : '') + '</label>'
    + '<input type="range" id="sm-vol" min="0" max="100" '
    + 'value="' + volNow + '" style="width:100%">'
    + (follower
      ? '<p class="sub" style="text-align:left">Crossfade e '
        + 'equalizador valem quando tocar neste PC.</p>' : '')
    + '<label>Crossfade (misturar o fim de uma música com o '
    + 'começo da próxima)</label>'
    + '<div class="chips" id="sm-fade">'
    + [0, 3, 5, 8, 12].map(v => '<button class="chip'
      + (v === fade ? ' on' : '') + '" data-v="' + v + '"'
      + ' aria-pressed="' + (v === fade) + '">'
      + (v ? v + 's' : 'Desligado') + '</button>').join('')
    + '</div><label>Equalizador</label>'
    + '<div class="chips" id="sm-eq">'
    + EQ_PRESETS.map((n, i) => '<button class="chip'
      + (i === preset ? ' on' : '') + '" data-v="' + i
      + '" aria-pressed="' + (i === preset) + '">'
      + n + '</button>').join('') + '</div>'
    + '<div class="eq-bands">'
    + EQ_FREQS.map((f, i) => '<div class="eq-band">'
      + '<input type="range" min="-100" max="100" value="'
      + bandVal(i) + '" data-band="' + i + '"><span>'
      + (f >= 1000 ? (f / 1000) + 'k' : f) + ' Hz</span></div>').join('')
    + '</div><button class="btn green js-close-modal">'
    + 'Pronto</button></div>', !o.anchor,
    o.anchor ? { anchor: o.anchor,
      returnFocus: o.returnFocus,
      anchorWidth: o.anchorWidth || 520 } : undefined);
  if (o.back) bindNpMenuBack(o.back);
  const smVol = $('#sm-vol');
  if (smVol) smVol.oninput = e =>
    setVolumeUi(Number(e.target.value));
  document.querySelectorAll('#sm-fade .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_crossfade_sec', Number(b.dataset.v));
      soundModal(o);
    };
  });
  document.querySelectorAll('#sm-eq .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_eq_preset', Number(b.dataset.v));
      applyEq(); soundModal(o);
    };
  });
  document.querySelectorAll('#modal [data-band]').forEach(r => {
    r.oninput = () => {
      P.set('set_eq_preset', EQ_PRESETS.length - 1);
      P.set('eq_custom_' + r.dataset.band, Number(r.value));
      applyEq();
    };
  });
}
function lyricModal(song, opts) {
  const o = opts || {};
  const s = song || currentSong();
  const on = P.get('set_karaoke', true);
  const off = lyricOffsetSec(s);
  const offLabel = !off ? 'sem ajuste'
    : (off > 0 ? 'adiantada ' : 'atrasada ')
      + Math.abs(off).toFixed(2).replace('.', ',') + 's';
  openModal((o.back ? npMenuBackHtml('Letra', '') : '')
    + '<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Letra</h1>'
    + '<p class="sub set-modal-sub">Karaokê '
    + (on ? 'ligado' : 'desligado') + ' · sincronia '
    + esc(offLabel) + ' nesta música.</p>'
    + '<div class="choice-list">'
    + '<button class="choice" data-lyr-act="toggle">'
    + icon('mic') + '<span>'
    + (on ? 'Ocultar letra' : 'Mostrar letra')
    + '</span></button>'
    + '<button class="choice" data-lyr-act="fwd">'
    + icon('next') + '<span>Adiantar a letra'
    + '</span><small>+0,25s</small></button>'
    + '<button class="choice" data-lyr-act="back">'
    + icon('prev') + '<span>Atrasar a letra'
    + '</span><small>-0,25s</small></button>'
    + (off ? '<button class="choice" data-lyr-act="zero">'
      + icon('check') + '<span>Zerar o ajuste'
      + '</span></button>' : '')
    + '</div></div>', false, o.anchor
      ? { anchor: o.anchor, returnFocus: o.returnFocus }
      : undefined);
  if (o.back) bindNpMenuBack(o.back);
  document.querySelectorAll('#modal [data-lyr-act]')
    .forEach(b => {
      b.onclick = () => {
        const act = b.dataset.lyrAct;
        if (act === 'toggle') {
          P.set('set_karaoke', !on);
          ensureLyrics(s, lyricState === 'none');
          drawNowPlaying();
        } else if (act === 'fwd')
          setLyricOffsetSec(s, off + 0.25);
        else if (act === 'back')
          setLyricOffsetSec(s, off - 0.25);
        else if (act === 'zero')
          setLyricOffsetSec(s, 0);
        lyricModal(s, o);
      };
    });
}
function sleepModal(opts) {
  const o = opts || {};
  const sleepOpts = [[0, 'Desligado'], [-1, 'No fim desta música'],
    [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'],
    [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora'],
    [90, '1 hora e meia']];
  openModal((o.back ? npMenuBackHtml('Dormir', '') : '')
    + '<div class="set-scope">'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h1 class="set-modal-title">Sleep timer</h1>'
    + '<p class="sub set-modal-sub">'
    + 'Pausa a música (e o vídeo) sozinho, com o som abaixando '
    + 'no fim. Agora: ' + esc(sleepLabel()) + '.</p>'
    + '<div class="choice-list">'
    + sleepOpts.map(o => '<button class="choice" data-v="' + o[0] + '">'
      + icon('moon') + '<span>' + o[1] + '</span></button>').join('')
    + '</div></div>', false, o.anchor
      ? { anchor: o.anchor, returnFocus: o.returnFocus }
      : undefined);
  if (o.back) bindNpMenuBack(o.back);
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => { closeModal(); setSleep(Number(b.dataset.v)); };
  });
}


/* ---------- personalizacao: nomes das skins/cores; a
   escolha fica por perfil neste PC (themeNow/saveThemePc)
   e a skin sincronizada antiga so semeia o padrao --- */
const SKIN_NAMES_PC = ['Aurora', 'Preto AMOLED', 'Grafite',
  'Noite violeta'];
const ACCENT_NAMES_PC = ['Verde', 'Azul', 'Roxo', 'Rosa',
  'Laranja', 'Turquesa'];
const ACCENT_COLORS_PC = ['#1db954', '#2f7cf6', '#8b5cf6',
  '#ec4899', '#f97316', '#14b8a6'];
function applySkinPc() { return applyThemePc(); }
/* ---------- ajustes ---------- */
/* Pill curta do estado real do toggle (Ligada/Desligada),
   atualizada no mesmo clique que muda a chave. */
const setPill = on => '<span class="set-pill'
  + (on ? ' on' : '') + '">' + (on ? 'Ligada' : 'Desligada')
  + '</span>';
function syncSwitchPill(btn, on) {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-checked', String(!!on));
  const pill = btn.parentElement
    && btn.parentElement.querySelector(':scope > .set-pill');
  if (pill) {
    pill.classList.toggle('on', on);
    pill.textContent = on ? 'Ligada' : 'Desligada';
  }
}
function switchRow(key, def, title, desc) {
  const on = P.get(key, def);
  return '<div class="set-line"><div class="grow"><b>' + esc(title)
    + '</b><p>' + esc(desc) + '</p></div>' + setPill(on)
    + '<button class="switch' + (on ? ' on' : '')
    + '" role="switch" aria-checked="' + !!on
    + '" aria-label="' + esc(title)
    + '" data-switch="' + esc(key) + '" data-def="'
    + (def ? '1' : '0') + '"></button></div>';
}
function bindSwitches(root, after) {
  root.querySelectorAll('[data-switch]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.switch;
      const on = !P.get(key, b.dataset.def === '1');
      P.set(key, on);
      syncSwitchPill(b, on);
      if (after) after(key, on);
    };
  });
}
/* ---------- diagnostico (Ajustes) ----------
   So estado e numeros: sem e-mail, UID, token, URL ou
   caminho pessoal, na tela e no resumo copiado/exportado
   (features.js sanitiza de novo na saida). */
const fmtBytes = n => {
  if (!Number.isFinite(Number(n)) || n == null) return '—';
  const v = Number(n);
  if (v >= 1073741824)
    return (v / 1073741824).toFixed(1).replace('.', ',') + ' GB';
  if (v >= 1048576)
    return (v / 1048576).toFixed(1).replace('.', ',') + ' MB';
  return Math.max(0, Math.round(v / 1024)) + ' KB';
};
let lastDiagText = '';
async function collectDiagSections() {
  const account = window.Account.state();
  const identity = window.Account.identity();
  const prof = activeProfileSafe();
  let main = null;
  try { main = await window.lilhub.diagnostics(); }
  catch (e) {}
  let estimate = null;
  try {
    if (navigator.storage && navigator.storage.estimate)
      estimate = await navigator.storage.estimate();
  } catch (e) {}
  const conn = navigator.connection || {};
  let localChars = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      localChars += (k ? k.length : 0)
        + String(localStorage.getItem(k) || '').length;
    }
  } catch (e) {}
  const connectOn = typeof cnEnabled === 'function'
    && cnEnabled();
  let connectLine = 'Connect desligado neste perfil '
    + '(sem conta, convidado ou música sincronizada off)';
  let onlineCount = 0;
  if (connectOn) {
    try {
      onlineCount = CN.onlineDevices(cnDoc.now,
        cnProfileId(), Date.now()).length;
    } catch (e) {}
    connectLine = cnIsActiveMe()
      ? 'Connect ligado; este PC é o aparelho ativo do perfil'
      : cnSession()
        ? 'Connect ligado; outro aparelho é o ativo do perfil'
        : 'Connect ligado; sem sessão ativa neste perfil';
  }
  const pendingText = {
    config: 'login não configurado nesta cópia',
    'desktop-client': 'cliente desktop pendente',
    'broker-exchange': 'broker de troca pendente',
  };
  const broker = main && main.broker ? main.broker : {
    configured: !!account.configured,
    googleReady: !!account.googleReady,
    pending: account.googlePending || '' };
  const mpris = main && main.mpris ? main.mpris : null;
  const errors = diagErrors();
  return [
    { title: 'App', lines: [
      'Versão PC: ' + ((main && main.version) || '—'),
      'Sistema: ' + ((main && main.platform) || '—')
        + ' ' + ((main && main.arch) || ''),
      'Electron/Chrome: ' + ((main && main.electron) || '—')
        + ' / ' + ((main && main.chrome) || '—')] },
    { title: 'Rede', lines: [
      'Internet fraca neste perfil: '
        + (weakNetOn() ? 'ativa' : 'desligada'),
      'Online: ' + (navigator.onLine ? 'sim' : 'não'),
      'Conexão: ' + (conn.effectiveType || 'não informada')
        + (conn.downlink
          ? ' · ~' + conn.downlink + ' Mbps' : '')] },
    { title: 'Conta e sessão', lines: [
      'Login configurado: '
        + (account.configured ? 'sim' : 'não'),
      'Sessão: ' + (account.logged ? 'logado'
        : identity.kind === 'guest' ? 'convidado'
        : 'deslogado'),
      'Provedor: ' + (account.provider === 'google'
        ? 'Google' : account.provider ? 'e-mail/senha' : '—'),
      'Sincronizar sozinho: '
        + (P.get('fb_sync_auto', true) ? 'ligado' : 'desligado')] },
    { title: 'Connect e perfil', lines: [
      'Perfil ativo: ' + (prof && prof.kids
        ? 'infantil até ' + F.kidsMaxAge(prof) + ' anos'
        : 'comum'),
      connectLine,
      'Aparelhos online neste perfil: ' + onlineCount] },
    { title: 'Broker do Google', lines: [
      'Configurado: ' + (broker.configured ? 'sim' : 'não'),
      'Pronto pra entrar com Google: '
        + (broker.googleReady ? 'sim' : 'não'),
      broker.pending
        ? 'Pendência: ' + (pendingText[broker.pending]
          || broker.pending) : 'Pendência: nenhuma'] },
    { title: 'MPRIS / mídia do sistema', lines: mpris
      ? ['Plataforma: ' + mpris.platform,
        'Serviço próprio: ' + (mpris.supported
          ? 'Linux (D-Bus)' : 'não (MediaSession do Chromium)'),
        'Conectado ao bus: ' + (mpris.connected ? 'sim' : 'não'),
        'Nome publicado: ' + (mpris.nameOwned ? 'sim' : 'não'),
        'Estado de música publicado: '
          + (mpris.hasState ? 'sim' : 'não')]
      : ['Indisponível nesta cópia'] },
    { title: 'Cache e armazenamento', lines: [
      'Cache HTTP: ' + fmtBytes(main && main.httpCacheBytes),
      'Armazenamento do app: '
        + (estimate ? fmtBytes(estimate.usage) + ' de '
          + fmtBytes(estimate.quota) : 'não informado'),
      'Disco livre: ' + (main && main.disk
        ? fmtBytes(main.disk.freeBytes) + ' de '
          + fmtBytes(main.disk.totalBytes) : 'não informado'),
      'Dados locais (aprox.): ' + fmtBytes(localChars * 2),
      'Títulos PT-BR em cache: '
        + Object.keys(ptCache).length,
      'Catálogo/fontes em memória: ' + catalogCache.size
        + '/' + sourcesCache.size,
      'Downloads neste PC: ' + downloadIndex('music').length
        + ' música(s), ' + downloadIndex('movie').length
        + ' filme(s)/episódio(s)'] },
    { title: 'Últimos erros de reprodução', lines: errors.length
      ? errors.map(x => (x.at
          ? new Date(x.at).toLocaleString('pt-BR') + ' · '
          : '') + x.kind + ': ' + x.msg
          + (x.count > 1 ? ' (x' + x.count + ')' : ''))
      : ['Nenhum erro registrado'] },
  ];
}
async function fillDiag(el) {
  const box = el.querySelector('#diag-lines');
  if (!box) return;
  const sections = await collectDiagSections();
  lastDiagText = F.diagText(sections);
  if (!box.isConnected) return;
  box.innerHTML = sections.map(sec =>
    '<h4 class="set-sub">' + esc(sec.title) + '</h4>'
    + sec.lines.map(line => '<p class="diag-line">'
      + esc(F.sanitizeText(line, 300)) + '</p>').join('')
  ).join('');
}
if (!window.__lilhubDebugHook) {
  window.__lilhubDebugHook = true;
  window.addEventListener('error', e => {
    try { window.lilhub.debugRemoteEnqueue({ kind: 'crash',
      code: (e.error && e.error.name) || 'erro',
      fingerprint: String((e.error && e.error.stack) || '')
        .split('\n').slice(0, 4).join('|') }); } catch (err) {}
  });
}
/* Limpeza segura: so caches temporarios. Nunca apaga
   dados, downloads, sessao, perfil, backup, addons,
   token, gosto, continuar, PIN ou estilo de legenda. */
async function clearTempCaches() {
  catalogCache.clear();
  sourcesCache.clear();
  musicSearchCache.clear();
  if (typeof musicSearchInflight !== 'undefined')
    musicSearchInflight.clear();
  Object.keys(musicGenreCache).forEach(k =>
    delete musicGenreCache[k]);
  resolveCache = {};
  catCache = {};
  catPreloadStarted = false;
  fourKCache = {};
  fourKItems = [];
  fourKPreloadStarted = false;
  fourKSkip = 0;
  ptCache = {};
  tvChannels = null;
  try {
    ['ptmeta2', 'ptmeta', 'pc_cat_cache_v1', 'pc_4k_cache',
      'pc_4k_items'].forEach(k => localStorage.removeItem(k));
  } catch (e) {}
  P.del('tv_channels_cache');
  Object.keys(P.all()).filter(k => k.startsWith('skip_cache_'))
    .forEach(k => P.del(k));
  let httpOk = false;
  try {
    httpOk = await window.lilhub.diagClearHttpCache();
  } catch (e) {}
  return httpOk;
}

/* Estado do controle remoto pra tela de Ajustes: so papel
   (ativo/seguidor), nome do aparelho e contagem. Nunca
   e-mail, codigo da conta ou id de aparelho. */
function remoteStatusHtml() {
  const profile = activeProfileSafe();
  const lines = [];
  lines.push('<span>Este PC entra como <b>PC</b> no perfil '
    + '<b>' + esc(profile ? profile.name : 'atual')
    + '</b>.</span>');
  if (!cnEnabled()) {
    lines.push('<span>' + (guestActive()
      ? 'Como convidado, o controle fica só neste PC. '
        + 'Entre na mesma conta do celular pra comandar '
        + 'e ser comandado.'
      : 'Entre na mesma conta do celular e ligue a '
        + 'sincronização pra comandar e ser comandado.')
      + '</span>');
  } else {
    const session = cnSession();
    const online = cnOnlineDevices(cnProfileId())
      .filter(d => d.deviceId !== msDeviceId());
    if (cnIsFollower()) {
      lines.push('<span>Agora quem toca é <b>'
        + esc(cnRemoteLabel().replace(
            /^(Tocando|Pausado) em /, ''))
        + '</b>: daqui você pausa, pula, busca na faixa, '
        + 'mexe na fila e no volume dele.</span>');
    } else if (session
        && session.activeDeviceId === msDeviceId()) {
      lines.push('<span>Este PC é o aparelho ativo: o '
        + 'celular, no mesmo perfil, comanda a música '
        + 'daqui.</span>');
    } else {
      lines.push('<span>Nenhum aparelho tocando neste '
        + 'perfil agora. Toque uma música aqui ou no '
        + 'celular pra um comandar o outro.</span>');
    }
    lines.push('<span>' + online.length
      + ' outro(s) aparelho(s) online neste perfil. '
      + 'Outro perfil ou outra conta não comanda este '
      + 'PC.</span>');
  }
  if (profile && profile.kids)
    lines.push('<span>Perfil infantil: comando que toca '
      + 'ou troca pra música fora do infantil é '
      + 'bloqueado; pausar e volume continuam.</span>');
  return lines.join('');
}
/* Ajustes em grupos claros (espelho do Android): cada
   config no seu menu, grade de cards dentro de cada aba,
   funções existentes preservadas, nenhum toggle novo.
   Conta e perfis / Assistir e ouvir / Personalização /
   Biblioteca e fontes / Downloads e backup / Sobre e
   atualização / Avançado (nuvem e diagnóstico recolhidos).
   Aba fica só na memória da sessão. */
let settingsTab = 'conta';
const SETTINGS_TABS = [
  ['conta', 'Conta e perfis', 'user'],
  ['assistir', 'Assistir e ouvir', 'play'],
  ['personalizacao', 'Personalização', 'sliders'],
  ['biblioteca', 'Biblioteca e fontes', 'library'],
  ['downloads', 'Downloads e backup', 'download'],
  ['sobre', 'Sobre e atualização', 'info'],
  ['avancado', 'Avançado', 'shield'],
];
const setDetails = body =>
  '<details class="set-details"><summary>Ver detalhes'
  + '</summary>' + body + '</details>';
function applySettingsTab(el, tab) {
  if (!SETTINGS_TABS.some(t => t[0] === tab)) tab = 'conta';
  settingsTab = tab;
  el.querySelectorAll('[data-set-tab-btn]').forEach(b => {
    const on = b.dataset.setTabBtn === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  el.querySelectorAll('[data-set-tab]').forEach(sec => {
    sec.classList.toggle('set-tab-hidden',
      sec.dataset.setTab !== tab);
  });
}
let pzPreviewMode = PZ.PREVIEW_APP;
const pzPreviewSurface = 'pc';
function pzPreviewHtml(mode) {
  const th = themeNow();
  const m = PZ.PREVIEW_APP; /* sem personalizacao do player no menu: previa so do App */
  const tok = PZ.skinTokens(th.skin, th.kids);
  const accent = th.kids ? '#ffb020'
    : ACCENT_COLORS_PC[th.accent] || ACCENT_COLORS_PC[0];
  const style = '--pz-bg:' + tok[0] + ';--pz-surface:'
    + tok[1] + ';--pz-card:' + tok[2] + ';--pz-txt:'
    + tok[3] + ';--pz-mut:' + tok[4]
    + ';--pz-accent:' + accent;
  const tabs = '';
  if (m === PZ.PREVIEW_APP) {
    const cards = [['Filme', 'film'], ['Série', 'tv'],
      ['Música', 'note']].map((c, i) =>
      '<div class="pz-app-card' + (i === 0 ? ' focus' : '')
      + '"><div class="pz-app-poster" style="height:'
      + PZ.previewCardHeight(th.density) + 'px">'
      + icon(c[1]) + '</div><b>' + c[0] + '</b></div>')
      .join('');
    return '<div id="pz-preview" class="pz-preview '
      + 'pz-mode-app" style="' + style + '">' + tabs
      + '<div class="pz-app"><div class="pz-app-top">'
      + '<b>Lil Hub</b><span class="pz-app-chip">Início'
      + '</span></div><h5>Para você</h5>'
      + '<div class="pz-app-cards" style="gap:'
      + PZ.previewCardGap(th.density) + 'px">' + cards
      + '</div><div class="pz-app-nav">'
      + ['home', 'film', 'note', 'gear'].map((ic, i) =>
        '<span class="' + (i === 0 ? 'on' : '') + '">'
        + icon(ic) + '</span>').join('')
      + '</div></div></div>';
  }
  const song = currentSong();
  if (false && pzPreviewSurface === 'tv') {
    const tvPreset = surfacePlayerPreset('tv');
    const tvSpec = TVP.specOf(tvPreset);
    const tvArt = song && PZ.isPublicHttps(songImage(song, 640))
      ? '<img class="pz-art" src="'
        + esc(songImage(song, 640)) + '" alt="">'
      : '<div class="pz-art cover-fallback">' + icon('note')
        + '</div>';
    const side = tvSpec.lyricsMode === 'column'
      ? 'Letra sincronizada em coluna'
      : tvSpec.queueMode === 'side-list' ? 'A seguir ao lado'
      : tvSpec.queueMode === 'strip' ? 'Próximas em faixa'
      : 'Fila no botão';
    return '<div id="pz-preview" class="pz-preview '
      + 'pz-mode-player pz-tv-' + tvPreset + '" style="'
      + style + '">' + tabs
      + '<div class="pz-tv-stage" data-tv-layout="'
      + esc(tvSpec.layout) + '"><small>TV · '
      + esc(TVP.LABELS[tvPreset]) + '</small>'
      + '<div class="pz-tv-main">' + tvArt
      + '<div class="pz-meta"><b>'
      + esc(song ? song.title : 'Sua música aqui')
      + '</b><span>' + esc(song ? song.artist : 'Artista')
      + '</span><span>' + side + '</span></div></div>'
      + '<div class="pz-bar"><i></i></div>'
      + '<div class="pz-controls"><span class="pz-ico">'
      + icon('prev') + '</span><span class="pz-play">'
      + icon(cnEffectivePlaying() ? 'pause' : 'play')
      + '</span><span class="pz-ico">' + icon('next')
      + '</span></div></div></div>';
  }
  const art = song && PZ.isPublicHttps(songImage(song, 640))
    ? '<img class="pz-art cover-' + coverStyle()
      + '" src="' + esc(songImage(song, 640)) + '" alt="">'
    : '<div class="pz-art cover-fallback">' + icon('note')
      + '</div>';
  /* Previa da superficie certa: celular mostra o preset
     do celular, nao o do PC (TV tem ramo proprio acima). */
  const previewPreset = playerPreset();
  const dock = previewPreset === 'classico'
    ? '<div class="pz-dock">' + PZ.PREVIEW_ICONS.map(
        (ic, i) => '<span class="pz-ico" title="'
        + esc(PZ.PREVIEW_ICON_LABELS[i]) + '">'
        + icon(ic) + '</span>').join('') + '</div>' : '';
  return '<div id="pz-preview" class="pz-preview '
    + 'pz-mode-player pz-' + previewPreset
    + '" data-pz-surface="' + esc(pzPreviewSurface)
    + '" data-pz-preset="' + esc(previewPreset)
    + '" style="' + style + '">' + tabs
    + '<div class="pz-stage" style="height:'
    + PZ.previewArtHeight(previewPreset) + 'px">'
    + art + '<div class="pz-veil"></div>'
    + (previewPreset === 'vinil'
      ? '<div class="pz-arch pz-grooves"></div>' : '')
    + '</div><div class="pz-meta"><b>'
    + esc(song ? song.title : 'Sua música aqui')
    + '</b><span>' + esc(song ? song.artist : 'Artista')
    + '</span><span>'
    + esc('PC · ' + PZ.PRESET_LABELS[previewPreset])
    + '</span><div class="pz-bar"><i></i></div>'
    + '<div class="pz-controls"><span class="pz-ico" '
    + 'title="Anterior">' + icon('prev') + '</span>'
    + '<span class="pz-play" title="'
    + (cnEffectivePlaying() ? 'Pausar' : 'Tocar') + '">'
    + icon(cnEffectivePlaying() ? 'pause' : 'play')
    + '</span><span class="pz-ico" title="Próxima">'
    + icon('next') + '</span></div>' + dock
    + '</div></div>';
}
function renderSettings(el) {
  const activeProf = activeProfileSafe();
  if (activeProf && activeProf.kids && pinRecord(activeProf.id)
      && kidsUnlockedFor !== activeProf.id) {
    el.innerHTML = '<div class="settings-wrap set-scope">'
      + '<div class="set-eyebrow">Lil Hub</div>'
      + '<h2 class="sec set-page-title">Ajustes</h2>'
      + '<p class="muted set-page-sub">Perfil infantil ativo. '
      + 'Um adulto '
      + 'precisa digitar o PIN pra abrir os Ajustes.</p>'
      + '<button class="btn green" id="set-kids-unlock">'
      + 'Digitar PIN</button></div>';
    $('#set-kids-unlock').onclick = () =>
      askKidsPin(activeProf, 'Abrir Ajustes', () => {
        kidsUnlockedFor = activeProf.id;
        renderSettings(el);
      });
    return;
  }
  const account = window.Account.state();
  const accountRaw = P.getJson('addons_v2', null);
  const accountAddons = (Array.isArray(accountRaw)
    ? accountRaw : []).map((a, i) => ({ a, i }))
    .filter(x => x.a && !x.a.builtin);
  const themePc = themeNow();
  const themeChoices = (kind, options, current) =>
    '<div class="theme-choices" role="group">'
    + options.map(o => '<button class="chip theme-choice'
      + (String(o[0]) === String(current) ? ' on' : '')
      + '" data-theme-kind="' + kind + '" data-theme-value="'
      + esc(o[0]) + '" aria-pressed="'
      + (String(o[0]) === String(current)) + '">'
      + esc(o[1]) + '</button>').join('') + '</div>';
  const pzRow = (family, label, value, swatch) =>
    '<button class="pz-row" data-pz-open="' + family
    + '" aria-haspopup="dialog">' + (swatch || '')
    + '<span>' + esc(label)
    + '</span><b>' + esc(value) + '</b>'
    + icon('chevronRight') + '</button>';
  const pzSkinSwatch = () => {
    const tok = PZ.skinTokens(themePc.skin, themePc.kids);
    const accent = themePc.kids ? '#ffb020'
      : ACCENT_COLORS_PC[themePc.accent];
    return '<i class="pz-row-swatch pz-row-skin" '
      + 'style="background:linear-gradient(135deg,'
      + tok[0] + ',' + tok[2] + ')" aria-hidden="true">'
      + '<em style="background:' + accent + '"></em></i>';
  };
  const pzAccentSwatch = () =>
    '<i class="pz-row-swatch pz-row-accent" '
    + 'style="background:' + (themePc.kids ? '#ffb020'
      : ACCENT_COLORS_PC[themePc.accent])
    + '" aria-hidden="true"></i>';
  const dlSongs = downloadIndex('music').length;
  const dlMovies = downloadIndex('movie').length;
  const setHead = (ic, title, sub) =>
    '<div class="set-head"><span class="set-ico">' + icon(ic)
    + '</span><span class="grow"><h3>' + esc(title) + '</h3>'
    + (sub ? '<small>' + esc(sub) + '</small>' : '')
    + '</span></div>';
  el.innerHTML = '<div class="settings-wrap set-scope">'
    + '<div class="view-head settings-title"><div>'
    + '<div class="set-eyebrow">Lil Hub</div>'
    + '<h2 class="sec set-page-title">Ajustes</h2>'
    + '<p class="muted set-page-sub">Conta, player, aparência, '
    + 'fontes e downloads, cada um no seu lugar.</p></div>'
    + searchBtn('settings', 'Buscar') + '</div>'
    + '<div class="set-tabs" role="tablist" '
    + 'aria-label="Categorias de ajustes">'
    + SETTINGS_TABS.map(t =>
        '<button class="set-tab" role="tab" '
        + 'aria-selected="false" data-set-tab-btn="'
        + t[0] + '">' + icon(t[2]) + '<span>' + esc(t[1])
        + '</span></button>').join('')
    + '</div>'
    + '<div class="settings-grid">'
    + '<section class="set-row set-wide" data-set-tab="conta">'
    + setHead('heart', 'Sua conta',
      'Sincroniza celular, projetor e PC') + '<p>'
    + (account.logged
      ? 'Você está dentro da sua conta neste PC.'
      : guestActive()
        ? 'Você está como convidado neste PC.'
        : 'Entre com a mesma conta do celular e do projetor.')
    + '</p>'
    + setDetails('<p>Perfis, curtidas, playlists, continuar '
      + 'assistindo e fila sincronizam com celular e '
      + 'projetor. Coisas de convidado ficam só neste PC, '
      + 'separadas de qualquer conta.</p>')
    + privacyNoticeHtml()
    + '<button class="btn green" id="set-account">'
    + (account.logged ? 'Ver conta'
      : guestActive() ? 'Entrar com minha conta' : 'Entrar')
    + '</button>'
    + (account.logged && !guestActive()
      ? ' <button class="btn danger" id="set-delete-account">'
        + 'Excluir minha conta</button>' : '')
    + '</section>'
    + '<section class="set-row set-wide set-e2e" data-set-tab="avancado">'
    + setHead('shield', 'Segurança da nuvem',
      'Chave da conta e leitura cifrada')
    + '<details class="set-details set-collapse">'
    + '<summary>Mostrar segurança da nuvem</summary>'
    + '<div id="e2e-lines"><p>Conferindo a chave…</p></div>'
    + '<div id="e2e-actions" class="e2e-actions"></div>'
    + '</details></section>'
    + '<section class="set-row set-wide set-update" data-set-tab="sobre">'
    + setHead('info', 'Sobre e atualização',
      'Versão nova sem sair do app · Windows e Linux')
    + '<p id="set-update-status">Lil Hub PC v'
    + '<span id="set-update-ver">…</span>. '
    + 'Verifique se tem versão nova e baixe o instalador '
    + 'certo deste sistema sem sair do app.</p>'
    + '<button class="btn green" id="set-update">'
    + 'Verificar atualização</button>'
    + '<div class="update-bar" id="set-update-bar"><i></i></div>'
    + (window.lilhub.platform === 'linux'
      ? '<ol class="set-linux-steps">'
        + '<li><b>Verifique</b> se tem versão nova no botão '
        + 'acima.</li>'
        + '<li><b>Baixe e instale</b> pelo mesmo botão: o '
        + 'arquivo é conferido (tamanho e sha256) e a '
        + 'instalação fica em <b>~/.local/opt/lil-hub</b>, '
        + 'sem sudo.</li>'
        + '<li>O atalho da gaveta de aplicativos é criado '
        + 'ou atualizado em '
        + '<b>~/.local/share/applications/lil-hub.desktop</b> '
        + 'e o cache da gaveta é atualizado.</li>'
        + '<li><b>Feche e abra</b> o Lil Hub pra usar a '
        + 'versão nova.</li></ol>'
        + setDetails('<p>Manual, se o instalador não '
          + 'concluir: baixe o LilHub-PC-Linux.tar.gz pra '
          + 'pasta Downloads e rode o comando único abaixo '
          + 'no terminal. Ele só mexe nas suas pastas '
          + '~/.local/opt e ~/.local/share/applications, '
          + 'sem sudo e sem baixar nada da rede. Se preferir '
          + 'na mão: extraia o tar, abra o LilHub de dentro '
          + 'e crie o arquivo lil-hub.desktop em '
          + '~/.local/share/applications apontando pra ele.'
          + '</p>'
          + '<code class="set-command" id="set-linux-cmd">'
          + esc(F.linuxInstallCommand()) + '</code>'
          + '<div class="set-command-row">'
          + '<button class="btn" id="set-linux-copy">'
          + 'Copiar comando</button></div>')
      : '')
    + setDetails('<p>Mesma conta do Android. Limitação '
      + 'honesta: fonte só em HEVC/MKV pode não tocar no '
      + 'navegador do app; nesse caso troque a fonte na '
      + 'lista do player ou baixe o título.</p>')
    + '</section>'
    + '<section class="set-row" data-set-tab="assistir">'
    + setHead('note', 'Música', 'Letra, som e sleep timer')
    + switchRow('set_karaoke', true, 'Letra karaokê',
      'Mostra a letra acompanhando a música no player em tela cheia.')
    + '<div class="set-line"><div class="grow"><b>Som</b>'
    + '<p>Crossfade de ' + P.get('set_crossfade_sec', 5)
    + 's · equalizador ' + EQ_PRESETS[P.get('set_eq_preset', 0)]
    + '.</p></div><button class="btn" id="set-sound">Abrir</button>'
    + '</div>'
    + '<div class="set-line"><div class="grow"><b>Qualidade do videoclipe</b>'
    + '<p>' + CLIP_Q_NAMES[clipQualityPrefPc()]
    + '. Máxima pega a maior que o clipe tiver; vale no '
    + 'celular, projetor e PC pela sua conta.</p></div>'
    + '<button class="btn" id="set-clip-q">Trocar</button></div>'
    + '<div class="set-line"><div class="grow"><b>Sleep timer</b>'
    + '<p>' + esc(sleepLabel()) + '.</p></div>'
    + '<button class="btn" id="set-sleep">Abrir</button></div></section>'
    + '<section class="set-row set-wide pz-central" '
    + 'data-set-tab="personalizacao">'
    + '<div class="pz-head"><h3>Personalização</h3>'
    + '<div class="pz-scope" role="group" '
    + 'aria-label="Escopo">'
    + '<button class="chip theme-choice on" '
    + 'data-pz-scope="perfil" aria-pressed="true">Perfil '
    + esc(activeProf ? activeProf.name : 'atual')
    + '</button><button class="chip theme-choice" '
    + 'data-pz-scope="conta" aria-pressed="false" '
    + 'title="Voltar ao tema da conta">Conta</button>'
    + '</div></div>'
    + (themePc.kids
      ? '<p class="pz-kids">Tema infantil em uso</p>' : '')
    + pzPreviewHtml(pzPreviewMode)
    + '<div class="pz-block"><h4>'
    + esc(PZ.EDITORIAL_BLOCKS[0]) + '</h4><p>'
    + esc(PZ.EDITORIAL_SUPPORT[0]) + '</p>'
    + pzRow('skin', 'Tema', SKIN_NAMES_PC[themePc.skin],
        pzSkinSwatch())
    + pzRow('accent', 'Cor de destaque',
        ACCENT_NAMES_PC[themePc.accent], pzAccentSwatch())
    + '</div>'
    + '<div class="pz-block"><h4>'
    + esc(PZ.EDITORIAL_BLOCKS[1]) + '</h4><p>'
    + esc(PZ.EDITORIAL_SUPPORT[1]) + '</p>'
    + pzRow('canvas', 'Capa animada',
        PZ.canvasModeForCoverStyle(coverStyle())
          ? PZ.CANVAS_CHIPS[
              PZ.canvasModeForCoverStyle(coverStyle())]
          : CA.LABELS[coverStyle()])
    + pzRow('intensity', 'Movimento',
        PZ.intensityLabel(coverIntensity()))
    + '</div>'
    + '<div class="pz-block"><h4>'
    + esc(PZ.EDITORIAL_BLOCKS[2]) + '</h4><p>'
    + esc(PZ.EDITORIAL_SUPPORT[2]) + '</p>'
    + pzRow('density', 'Densidade',
        themePc.density === 'compact' ? 'Compacta'
          : 'Confortável')
    + pzRow('text', 'Texto',
        themePc.text === 'large' ? 'Grande' : 'Normal')
    + '</div></section>'
    + '<section class="set-row" data-set-tab="personalizacao">'
    + setHead('note', 'Capa da música',
      'Todos os efeitos, neste perfil e neste PC')
    + '<div class="set-line"><div class="grow"><b>Efeito da capa</b>'
    + '<p id="cover-style-desc">'
    + esc(CA.DESCRIPTIONS[coverStyle()])
    + '. Só movimento na capa em alta qualidade, neste perfil '
    + 'e neste PC. Em segundo plano, economia ou internet '
    + 'fraca o movimento reduz sozinho.</p>'
    + '</div>'
    + (currentSong() && songImage(currentSong(), 300)
      ? '<img id="cover-style-preview" class="cover-preview cover-'
        + coverStyle() + '" src="'
        + esc(songImage(currentSong(), 300)) + '" alt="">'
      : '<div id="cover-style-preview" class="cover-preview cover-'
        + coverStyle() + ' cover-fallback"></div>')
    + '<div class="theme-choices" role="group" '
    + 'aria-label="Efeito da capa">'
    + CA.STYLES.map(st => '<button class="chip theme-choice'
      + (coverStyle() === st ? ' on' : '')
      + '" data-cover-style="' + st + '" aria-pressed="'
      + (coverStyle() === st) + '">'
      + esc(CA.LABELS[st]) + '</button>').join('')
    + '</div></div>'
    + '</section>'
    + '<section class="set-row" data-set-tab="conta">'
    + setHead('devices', 'Controle pelo celular',
      'Mesma conta, mesmo perfil, um aparelho tocando')
    + '<div class="remote-status" id="remote-status">'
    + remoteStatusHtml() + '</div>'
    + '<button class="btn" id="set-devices">Aparelhos'
    + '</button></section>'
    + '<section class="set-row" data-set-tab="personalizacao">'
    + setHead('home', 'Início', 'Neste perfil, neste PC')
    + '<div class="set-line"><div class="grow">'
    + '<b>Personalizar início</b>'
    + '<p>Ordem e visibilidade das seções e fileiras do '
    + 'Lil Cine e atalhos fixados deste perfil.</p></div>'
    + '<button class="btn" id="set-home-customize">Abrir'
    + '</button></div></section>'
    + '<section class="set-row" data-set-tab="biblioteca">'
    + setHead('library', 'Histórico e busca',
      'Neste perfil, neste PC')
    + '<div class="set-line"><div class="grow">'
    + '<b>Histórico</b>'
    + '<p>Filmes, séries, músicas e TV ao vivo deste '
    + 'perfil num lugar só, com filtro e busca rápida.</p>'
    + '</div><button class="btn" id="set-history">Abrir'
    + '</button></div>'
    + '<div class="set-line"><div class="grow">'
    + '<b>Busca universal</b>'
    + '<p>Filmes, séries, músicas e canais de TV ao vivo '
    + 'numa busca só, agrupados.</p></div>'
    + '<button class="btn" id="set-universal">Buscar'
    + '</button></div></section>'
    + '<section class="set-row" data-set-tab="assistir">'
    + setHead('sliders', 'Internet fraca',
      'Pra conexão lenta ou limitada')
    + '<div class="set-line"><div class="grow">'
    + '<b>Modo internet fraca</b>'
    + '<p>Neste perfil e neste PC, pra conexão lenta ou '
    + 'limitada.</p>'
    + setDetails('<p>Prefere fonte leve quando ela existe '
      + '(vídeo até 720p, áudio leve, clipe até 360p), '
      + 'reduz pré-busca e imagens em paralelo e espera '
      + 'mais antes de trocar de fonte. Fonte sem opção '
      + 'leve continua tocando na que tem. Um selo discreto '
      + 'mostra quando está ativo.</p>')
    + '</div>'
    + setPill(weakNetOn())
    + '<button class="switch' + (weakNetOn() ? ' on' : '')
    + '" id="set-weak-net" role="switch" aria-checked="'
    + weakNetOn() + '" aria-label="Modo internet fraca">'
    + '</button></div></section>'
    + '<section class="set-row" data-set-tab="assistir">'
    + setHead('film', 'Player de vídeo',
      'Abertura e próximo episódio')
    + switchRow('set_skip_intro', true, 'Pular abertura/resumo',
      'Mostra o botão pra pular a abertura das séries.')
    + switchRow('set_auto_episode', true,
      'Próximo episódio automático',
      'Perto do fim, mostra o cartão do próximo episódio com '
      + 'contagem e emenda sozinho.')
    + '<div class="set-line"><span class="set-ico">'
    + icon('subs') + '</span><div class="grow">'
    + '<b>Legendas</b><p>No player, o botão de legenda '
    + 'ajusta faixa, tamanho, cor, fundo e posição por '
    + 'perfil, com prévia ao vivo.</p></div></div>'
    + '</section>'
    + '<section class="set-row set-wide" data-set-tab="avancado">'
    + setHead('info', 'Diagnóstico',
      'Rede, conta, Connect, broker, MPRIS, cache e erros')
    + '<details class="set-details set-collapse">'
    + '<summary>Mostrar diagnóstico</summary>'
    + '<p>Resumo sanitizado: sem e-mail, sem '
    + 'código da conta, sem token e sem link de fonte. '
    + 'Dá pra copiar ou exportar pra pedir ajuda.</p>'
    + '<div id="diag-lines"><p class="muted">Carregando…</p></div>'
    + '<button class="btn" id="diag-copy">Copiar resumo</button> '
    + '<button class="btn" id="diag-export">Exportar resumo</button> '
    + '<button class="btn" id="diag-clear">'
    + 'Limpar caches temporários</button> '
    + '<button class="btn" id="debug-optin">'
    + 'Enviar erros: conferindo…</button> '
    + '<button class="btn" id="debug-send">'
    + 'Tentar enviar erros</button>'
    + '<p class="muted" id="debug-remote-status"></p>'
    + '</details></section>'
    + '<section class="set-row set-wide" data-set-tab="biblioteca">'
    + setHead('layers', 'Addons e fontes',
      'Dublado PT-BR primeiro, espanhol recusado')
    + setDetails('<p>As fontes que já vêm no app entram '
      + 'sozinhas, com dublado PT-BR primeiro, e não '
      + 'aparecem aqui. Espanhol é recusado sempre. Seu '
      + 'link pessoal, quando você está logado, fica '
      + 'guardado só na sua conta, igual no Android.</p>')
    + '<button class="btn" id="set-addon-add">+ Instalar addon'
    + '</button> <button class="btn" id="set-addon-pack">'
    + 'Importar pacote JSON</button>'
    + '<p class="muted">' + esc(F.subtitleState(
        P.get('opensubtitles_key', ''))) + '</p>'
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Chave do OpenSubtitles (sua)</label>'
    + '<input type="password" id="set-opensubtitles" '
    + 'autocomplete="off" placeholder="Cole sua chave" value="">'
    + '<button class="btn" id="set-opensubtitles-save">'
    + 'Salvar chave</button>'
    + switchRow('set_commons', true,
      'Acervo livre (Wikimedia Commons)',
      'Reserva legal sem link pessoal: clássico em domínio '
      + 'público e obra com licença livre, áudio original, '
      + 'só quando o título casa. Não é catálogo comercial '
      + 'e não entra no perfil infantil.')
    + switchRow('set_archive', true,
      'Archive.org nas fontes',
      'Clássicos do Archive.org na busca de fontes, sem '
      + 'conta e sem link pessoal. Dublado só quando o '
      + 'metadado ou o rótulo diz português; não entra no '
      + 'perfil infantil.')
    + '<h4 class="set-sub">Addons de link pessoal</h4><p>'
    + 'Esses precisam do seu link pessoal: pegue no site, cole '
    + 'aqui e pronto.</p>'
    + PERSONAL_ADDONS.map((pa, i) => {
        const installed = accountAddons.some(x => x.a.name === pa.name);
        return '<div class="set-line"><div class="grow"><b>'
          + esc(pa.name)
          + '</b><p>' + esc(pa.desc) + '</p></div>'
          + '<span class="set-pill' + (installed ? ' on' : '')
          + '">' + (installed ? 'Instalado' : 'Não instalado')
          + '</span>'
          + (pa.get ? '<button class="btn" data-pa-get="' + i
            + '">Pegar meu link</button> ' : '')
          + '<button class="btn" data-pa-add="' + i + '">'
          + (installed ? 'Trocar meu link' : 'Colar meu link')
          + '</button></div>';
      }).join('')
    + '<h4 class="set-sub">Seus addons · '
    + accountAddons.length + '</h4><p>Só os que você adicionou.</p>'
    + (accountAddons.length
      ? accountAddons.map(({ a, i }) =>
        '<div class="set-line"><div class="grow"><b>'
        + esc(a.name || 'Addon') + '</b><p>'
        + esc(addonHostLabel(a.base))
        + '</p></div>' + setPill(a.enabled !== false)
        + '<button class="switch'
        + (a.enabled !== false ? ' on' : '')
        + '" role="switch" aria-checked="'
        + (a.enabled !== false) + '" aria-label="'
        + esc(a.name || 'Addon') + '" data-addon="' + i
        + '"></button> '
        + '<button class="btn" data-addon-rm="' + i
        + '">Remover</button></div>').join('')
      : '<p>Nenhum addon seu ainda. Cole um link pessoal acima '
        + 'ou instale um addon pelo link.</p>')
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Real-Debrid (token)</label>'
    + '<input type="password" id="set-rd" '
    + 'autocomplete="off" placeholder="Cole seu token" '
    + 'value="' + esc(P.get('rd_token', '')) + '">'
    + '<button class="btn" id="set-rd-show">Mostrar</button> '
    + '<button class="btn green" id="set-sources">Salvar fontes'
    + '</button>'
    + '</section>'
    + '<section class="set-row set-wide" data-set-tab="downloads">'
    + setHead('download', 'Downloads e backup',
      'O que fica só neste PC') + '<p>'
    + dlSongs + ' música(s) e ' + dlMovies
    + ' filme(s)/episódio(s) baixados neste PC.</p>'
    + setDetails('<p>Downloads ficam só neste aparelho e '
      + 'não vão pra conta. O backup sai cifrado com uma '
      + 'senha sua e não leva senhas, tokens nem addons de '
      + 'link pessoal; backup antigo legível continua '
      + 'importando. O pré-cache silencioso da música '
      + 'também fica só neste PC, neste perfil, com teto '
      + 'de 512 MB.</p>')
    + switchRow(smartDlKey(), true, 'Download inteligente',
      'Ouviu a mesma música 5 vezes ou mais neste '
      + 'perfil, ela baixa sozinha em segundo plano '
      + 'neste PC, pra tocar sem internet, e aparece em '
      + 'Downloads com o selo Automático. Silencioso, '
      + 'uma por vez, qualidade eficiente, teto de 50 '
      + 'faixas e 512 MB; pausa em internet fraca ou '
      + 'medida, economia de dados, bateria baixa, disco '
      + 'apertado, janela oculta ou enquanto algo está '
      + 'carregando. Desligar interrompe a fila e não '
      + 'apaga nada; download manual nunca é apagado '
      + 'pelo teto do automático.')
    + '<button class="btn" id="set-export">Exportar backup</button> '
    + '<button class="btn" id="set-import">Importar backup</button>'
    + '<input type="file" id="set-file" accept=".json,application/json" '
    + 'style="display:none">'
    + '<div style="height:12px"></div>'
    + '<button class="btn" id="set-clear">Limpar dados deste PC'
    + '</button></section>'
    + '</div></div>';
  bindSwitches(el, (key, on) => {
    if (key === smartDlKey()) {
      if (on) scheduleSmartDownloads(1500);
      else abortSmartDownloads('off');
    }
  });
  el.querySelectorAll('[data-set-tab-btn]').forEach(b => {
    b.onclick = () => applySettingsTab(el, b.dataset.setTabBtn);
    b.onkeydown = e => {
      const tabs = [...el.querySelectorAll('[data-set-tab-btn]')];
      const i = tabs.indexOf(b);
      const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + tabs.length) % tabs.length
        : e.key === 'Home' ? 0
        : e.key === 'End' ? tabs.length - 1 : -1;
      if (j < 0) return;
      e.preventDefault();
      applySettingsTab(el, tabs[j].dataset.setTabBtn);
      tabs[j].focus({ preventScroll: true });
    };
  });
  applySettingsTab(el, settingsTab);
  const weakBtn = $('#set-weak-net');
  if (weakBtn) weakBtn.onclick = () => {
    setWeakNet(!weakNetOn());
    syncSwitchPill(weakBtn, weakNetOn());
    toast(weakNetOn()
      ? 'Internet fraca ativa neste perfil.'
      : 'Internet fraca desligada neste perfil.');
  };
  const devicesBtn = $('#set-devices');
  if (devicesBtn) devicesBtn.onclick = () =>
    openDevicesModal('devices');
  const homeBtn = $('#set-home-customize');
  if (homeBtn) homeBtn.onclick = homeEditorModal;
  const histBtn = $('#set-history');
  if (histBtn) histBtn.onclick = () => setView('history');
  const uniBtn = $('#set-universal');
  if (uniBtn) uniBtn.onclick = () =>
    renderUniversalSearch('');
  fillDiag(el).catch(() => {});
  fillE2eSection(el, () =>
    rerenderPreservingScroll(el, () => renderSettings(el)))
    .catch(() => {});
  const diagTextNow = async () => {
    lastDiagText = F.diagText(await collectDiagSections());
    return lastDiagText;
  };
  const paintDebugRemote = async force => {
    try {
      const st = await window.lilhub.debugRemoteState(!!force);
      const b = $('#debug-optin'), t = $('#debug-remote-status');
      if (b) b.textContent = 'Enviar erros: '
        + (st.optin ? 'ligado' : 'desligado');
      if (t) t.textContent = 'Erros aguardando: ' + st.queued
        + ' · Correção rápida: ' + st.patchId
        + '. Só tipo, código e versão; sem conta, título ou endereço.';
      return st;
    } catch (e) { return null; }
  };
  paintDebugRemote(false);
  $('#debug-optin').onclick = async () => {
    const st = await paintDebugRemote(false);
    await window.lilhub.debugRemoteSet(!(st && st.optin));
    paintDebugRemote(false);
  };
  $('#debug-send').onclick = async () => {
    const r = await window.lilhub.debugRemoteFlush();
    toast(r.sent > 0 && !r.queued
      ? 'Pronto, erros enviados. Obrigado!'
      : r.sent > 0
      ? 'Enviei ' + r.sent + '; faltam ' + r.queued
        + '. Tente de novo daqui a pouco.'
      : r.status === 503
      ? 'O servidor ainda não está recebendo erros. '
        + 'Eles ficam guardados aqui e saem sozinhos depois.'
      : r.status === 429
      ? 'Muitos envios seguidos. Espere um minuto e '
        + 'tente de novo.'
      : 'Sem internet agora. Os erros ficam guardados '
        + 'e saem sozinhos depois.');
    paintDebugRemote(true);
  };
  $('#diag-copy').onclick = async () => {
    const text = await diagTextNow();
    try {
      await navigator.clipboard.writeText(text);
      toast('Resumo de diagnóstico copiado.');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (err) {}
      ta.remove();
      toast('Resumo de diagnóstico copiado.');
    }
  };
  $('#diag-export').onclick = async () => {
    const text = await diagTextNow();
    const blob = new Blob([text], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lilhub-diagnostico.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Resumo exportado (sanitizado).');
  };
  $('#diag-clear').onclick = () => confirmModal(
    'Limpar caches temporários?',
    'Limpa só cache temporário: cache HTTP, catálogo e '
    + 'fontes em memória, títulos PT-BR, categorias, 4K, '
    + 'canais de TV e tempos de abertura guardados. '
    + 'Não apaga dados, downloads, sessão, perfil, backup, '
    + 'addons, gosto nem continuar assistindo. O app pode '
    + 'demorar um pouco mais pra recarregar as fileiras.',
    'Limpar caches', async () => {
      await clearTempCaches();
      lastDiagText = '';
      toast('Caches temporários limpos.');
      rerenderPreservingScroll(el, () => renderSettings(el));
    });
  window.lilhub.version().then(v => {
    if (!v) return;
    const a = $('#set-update-ver');
    if (a) a.textContent = v;
  }).catch(() => {});
  /* Tema muda no lugar, sem redesenhar a tela: o foco do
     teclado fica no botao apertado e a rolagem nao anda. */
  el.querySelectorAll('[data-theme-kind]').forEach(b => {
    b.onclick = () => {
      const kind = b.dataset.themeKind;
      const raw = b.dataset.themeValue;
      const value = kind === 'skin' || kind === 'accent'
        ? Number(raw) : raw;
      saveThemePc({ [kind]: value });
      if (b.classList.contains('pz-swatch')) {
        rerenderPreservingScroll(el,
          () => renderSettings(el));
        return;
      }
      el.querySelectorAll(
        '[data-theme-kind="' + kind + '"]').forEach(x => {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
    };
  });
  /* Estilo da capa muda no lugar, sem redesenhar Ajustes:
     foco fica no botao apertado e o player ja obedece. */
  el.querySelectorAll('[data-cover-style]').forEach(b => {
    b.onclick = () => {
      setCoverStyle(b.dataset.coverStyle);
      const prev = el.querySelector('#cover-style-preview');
      if (prev) {
        CA.STYLES.forEach(st => prev.classList.toggle(
          'cover-' + st, st === b.dataset.coverStyle
            && st !== 'estatico'));
      }
      const desc = el.querySelector('#cover-style-desc');
      if (desc) desc.textContent =
        CA.DESCRIPTIONS[b.dataset.coverStyle]
        + '. Só movimento na capa em alta qualidade, neste '
        + 'perfil e neste PC. Em segundo plano, economia ou '
        + 'internet fraca o movimento reduz sozinho.';
      el.querySelectorAll('[data-cover-style]').forEach(x => {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
      const canvasRow = el.querySelector(
        '[data-pz-open="canvas"] b');
      if (canvasRow) canvasRow.textContent =
        PZ.canvasModeForCoverStyle(coverStyle())
          ? PZ.CANVAS_CHIPS[
              PZ.canvasModeForCoverStyle(coverStyle())]
          : CA.LABELS[coverStyle()];
    };
  });
  const bindPzPreviewTabs = root => {
    root.querySelectorAll('[data-pz-preview-mode]')
      .forEach(b => {
        b.onclick = () => {
          pzPreviewMode = PZ.previewMode(
            b.dataset.pzPreviewMode);
          const sheet = b.closest('.pz-sheet');
          if (sheet) {
            const holder = sheet.querySelector(
              '.pz-sheet-preview-wrap');
            if (holder) holder.innerHTML =
              pzPreviewHtml(pzPreviewMode);
            bindPzPreviewTabs(sheet);
            const tab = sheet.querySelector(
              '[data-pz-preview-mode="'
              + pzPreviewMode + '"]');
            if (tab) tab.focus({ preventScroll: true });
          } else {
            rerenderPreservingScroll(el,
              () => renderSettings(el));
            const tab = el.querySelector(
              '[data-pz-preview-mode="'
              + pzPreviewMode + '"]');
            if (tab) tab.focus({ preventScroll: true });
          }
        };
      });
  };
  bindPzPreviewTabs(el);
  /* Central editorial: tudo muda no lugar, previa
     acompanha na hora e Ajustes nao redesenha (scroll
     e foco ficam onde estavam). */
  const pzSync = () => {
    const pv = el.querySelector('#pz-preview');
    if (pv) pv.outerHTML = pzPreviewHtml(pzPreviewMode);
    bindPzPreviewTabs(el);
    el.querySelectorAll('[data-player-preset]')
      .forEach(x => {
        const on = x.dataset.playerPreset === playerPreset();
        x.classList.toggle('on', on);
        x.setAttribute('aria-pressed', String(on));
      });
    el.querySelectorAll('[data-pz-canvas]').forEach(x => {
      const on = x.dataset.pzCanvas
        === PZ.canvasModeForCoverStyle(coverStyle());
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', String(on));
    });
    const art = el.querySelector('.pz-art');
    if (art) {
      CA.STYLES.forEach(st => art.classList.toggle(
        'cover-' + st, st === coverStyle()
          && st !== 'estatico'));
    }
  };
  /* Seletor sob demanda: sheet com previa, radio/grade/
     swatches, Voltar reverte e Confirmar aplica. A linha
     compacta e o unico caminho (sem lista longa). */
  const pzFamilies = () => {
    const th = themeNow();
    /* Sem modo exato (suave/flutuar/...): null, nenhuma
       opcao marcada; snapshot exato abaixo protege. */
    const canvasMode =
      PZ.canvasModeForCoverStyle(coverStyle());
    return {
      skin: { label: 'Tema', kind: 'swatch',
        options: SKIN_NAMES_PC.map((n, i) => ({ v: i,
          label: n, color: ['#1B1926', '#000', '#1c1e24',
            '#1c1230'][i] })),
        get: () => th.skin,
        set: v => saveThemePc({ skin: Number(v) }) },
      accent: { label: 'Cor de destaque', kind: 'swatch',
        options: ACCENT_NAMES_PC.map((n, i) => ({ v: i,
          label: n, color: ACCENT_COLORS_PC[i] })),
        get: () => th.accent,
        set: v => saveThemePc({ accent: Number(v) }) },
      canvas: { label: 'Capa animada', kind: 'radio',
        options: PZ.CANVAS_MODES.map(m => ({ v: m,
          label: PZ.CANVAS_CHIPS[m],
          desc: PZ.CANVAS_DESCRIPTIONS[m] })),
        get: () => canvasMode,
        set: v => setCoverStyle(
          PZ.coverStyleForCanvasMode(v)),
        /* Voltar/Esc/fora restaura o efeito EXATO de
           antes (Loop, Suave, Flutuar...), nao o modo. */
        snapshot: () => coverStyle(),
        restore: v => setCoverStyle(v),
        currentLabel: () => CA.LABELS[coverStyle()] },
      intensity: { label: 'Movimento', kind: 'radio',
        options: [0, 1, 2].map(v => ({ v,
          label: PZ.intensityLabel(v) })),
        get: () => coverIntensity(),
        set: v => setCoverIntensity(Number(v)) },
      density: { label: 'Densidade', kind: 'radio',
        options: [{ v: 'comfortable',
            label: 'Confortável' },
          { v: 'compact', label: 'Compacta' }],
        get: () => th.density,
        set: v => saveThemePc({ density: v }) },
      text: { label: 'Texto', kind: 'radio',
        options: [{ v: 'normal', label: 'Normal' },
          { v: 'large', label: 'Grande' }],
        get: () => th.text,
        set: v => saveThemePc({ text: v }) } };
  };
  const openPzSelector = family => {
    const fam = pzFamilies()[family];
    if (!fam) return;
    pzPreviewMode = PZ.previewModeForFamily(family);
    /* Previa sempre do PC nesta tela. */
    const original = fam.get();
    const snapshot = fam.snapshot ? fam.snapshot()
      : original;
    let tentative = original;
    let settled = false;
    const finish = keep => {
      if (settled) return;
      settled = true;
      if (!keep) {
        if (fam.restore) fam.restore(snapshot);
        else fam.set(original);
      }
      closeModal();
      rerenderPreservingScroll(el,
        () => renderSettings(el));
      const row = el.querySelector(
        '[data-pz-open="' + family + '"]');
      if (row) row.focus({ preventScroll: true });
    };
    openModal('<div class="pz-sheet" role="dialog" '
      + 'aria-label="' + esc(fam.label) + '">'
      + '<h2>' + esc(fam.label) + '</h2>'
      + '<div class="pz-sheet-preview-wrap">'
      + pzPreviewHtml(pzPreviewMode) + '</div>'
      + '<p class="pz-sheet-value" id="pz-sheet-val"></p>'
      + '<div class="pz-sheet-options pz-kind-' + fam.kind
      + '" role="radiogroup" aria-label="'
      + esc(fam.label) + '">'
      + fam.options.map(o =>
          '<button class="pz-option" role="radio" '
          + 'aria-checked="false" data-pz-value="'
          + esc(o.v) + '">'
          + (o.color ? '<i class="pz-swatch-dot" '
              + 'style="background:' + o.color + '"></i>'
              : '<i class="pz-radio-dot"></i>')
          + '<span><b>' + esc(o.label) + '</b>'
          + (o.desc ? '<small>' + esc(o.desc)
              + '</small>' : '')
          + '</span></button>').join('')
      + '</div><div class="pz-sheet-actions">'
      + '<button class="btn" id="pz-back">Voltar</button>'
      + '<button class="btn green" id="pz-confirm">'
      + 'Confirmar</button></div></div>', true,
      /* Esc/clique fora = Voltar: reverte o provisorio. */
      { onDismiss: () => finish(false) });
    const syncSheet = () => {
      document.querySelectorAll('.pz-option')
        .forEach(x => {
          const on = String(x.dataset.pzValue)
            === String(tentative);
          x.classList.toggle('on', on);
          x.setAttribute('aria-checked', String(on));
        });
      const cur = fam.options.find(o =>
        String(o.v) === String(tentative));
      const val = $('#pz-sheet-val');
      if (val) val.textContent = cur ? cur.label
        : (fam.currentLabel ? fam.currentLabel() : '');
      const holder = document.querySelector(
        '.pz-sheet-preview-wrap');
      if (holder) holder.innerHTML =
        pzPreviewHtml(pzPreviewMode);
      bindPzPreviewTabs(document);
      pzSync();
    };
    document.querySelectorAll('.pz-option').forEach(b => {
      b.onclick = () => {
        const opt = fam.options.find(o =>
          String(o.v) === b.dataset.pzValue);
        tentative = opt ? opt.v : b.dataset.pzValue;
        fam.set(tentative);
        syncSheet();
      };
    });
    $('#pz-back').onclick = () => finish(false);
    $('#pz-confirm').onclick = () => finish(true);
    syncSheet();
    const sel = document.querySelector('.pz-option.on');
    if (sel) sel.focus({ preventScroll: true });
  };
  el.querySelectorAll('[data-pz-open]').forEach(b => {
    b.onclick = () => openPzSelector(b.dataset.pzOpen);
  });
  el.querySelectorAll('[data-pz-scope]').forEach(b => {
    b.onclick = () => {
      if (b.dataset.pzScope === 'conta') {
        saveThemePc({ skin: P.get('set_skin', 0),
          accent: P.get('set_accent', 0) });
        rerenderPreservingScroll(el,
          () => renderSettings(el));
      }
    };
  });
  const clipQBtn = $('#set-clip-q');
  if (clipQBtn) clipQBtn.onclick = () => {
    const order = [0, 5, 4, 1, 2, 3];
    const cur = clipQualityPrefPc();
    P.set('set_clip_quality',
      order[(order.indexOf(cur) + 1) % order.length]);
    Object.keys(clipCands).forEach(id => {
      if (clipCache[id])
        clipCache[id] = pickClipCand(clipCands[id]) || '';
    });
    rerenderPreservingScroll(el, () => renderSettings(el));
  };

  const linuxCopy = $('#set-linux-copy');
  if (linuxCopy) linuxCopy.onclick = async () => {
    const command = F.linuxInstallCommand();
    try {
      await navigator.clipboard.writeText(command);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = command;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (err) {}
      ta.remove();
    }
    toast('Comando copiado. Cole no terminal e aperte Enter.');
  };
  /* Atualização visível: verificar, baixar com progresso e
     instalar. No Linux instala em ~/.local/opt e atualiza
     o atalho da gaveta; o comando manual fica recolhido. */
  const updBtn = $('#set-update');
  if (updBtn) {
    let updReady = false;
    let updDownloading = false;
    /* Barra so existe durante o download: concluir,
       cancelar ou errar apaga ela (a mensagem de status
       fica), senao parecia download eterno em Ajustes. */
    const clearUpdateBar = () => {
      const bar = $('#set-update-bar');
      if (!bar) return;
      bar.classList.remove('on');
      const fill = bar.querySelector('i');
      if (fill) fill.style.width = '0%';
    };
    if (window.lilhub.onUpdateProgress)
      window.lilhub.onUpdateProgress(p => {
        const bar = $('#set-update-bar');
        if (!bar) return;
        bar.classList.add('on');
        bar.querySelector('i').style.width = (p.pct || 0) + '%';
        const st = $('#set-update-status');
        if (st) st.textContent = 'Baixando atualização… '
          + (p.pct || 0) + '%';
      });
    updBtn.onclick = async () => {
      const st = $('#set-update-status');
      if (updDownloading) {
        updBtn.disabled = true;
        updBtn.textContent = 'Cancelando…';
        if (window.lilhub.updateCancel)
          window.lilhub.updateCancel();
        return;
      }
      if (updReady) {
        updDownloading = true;
        updBtn.disabled = false;
        updBtn.textContent = 'Cancelar download';
        let r = null;
        try {
          r = await window.lilhub.updateDownload();
        } finally {
          updDownloading = false;
          clearUpdateBar();
        }
        updBtn.disabled = false;
        if (r && r.cancelledDownload) {
          updBtn.textContent = 'Baixar e instalar de novo';
          updReady = true;
          if (st) st.textContent = 'Download cancelado. '
            + 'Nada ficou baixando.';
        } else if (r && r.ok && r.cancelled) {
          updBtn.textContent = 'Baixar e instalar de novo';
          updReady = true;
          if (st) st.textContent = 'Atualização baixada e '
            + 'conferida, mas não instalada. Aperte o botão '
            + 'de novo quando quiser instalar.';
        } else if (r && r.ok && r.installed) {
          updBtn.textContent = 'Instalado';
          updReady = false;
          if (st) st.textContent = 'Versão nova instalada '
            + 'em ~/.local/opt/lil-hub, com atalho da gaveta '
            + 'atualizado em '
            + '~/.local/share/applications/lil-hub.desktop. '
            + 'Feche e abra o Lil Hub pra usar.';
        } else if (r && r.ok) {
          updBtn.textContent = 'Instalador aberto';
          if (st) st.textContent = 'Instalador baixado e '
            + 'aberto. É só seguir a instalação.';
        } else {
          updBtn.textContent = 'Tentar de novo';
          if (st) st.textContent = (r && r.error)
            || 'Não consegui baixar agora.';
        }
        return;
      }
      clearUpdateBar();
      updBtn.disabled = true;
      updBtn.textContent = 'Verificando…';
      const c = await window.lilhub.updateCheck();
      updBtn.disabled = false;
      if (!c || !c.ok) {
        updBtn.textContent = 'Verificar atualização';
        if (st) st.textContent = (c && c.error)
          || 'Não consegui verificar agora.';
        return;
      }
      const ver = $('#set-update-ver');
      if (ver && c.current) ver.textContent = c.current;
      if (c.newer) {
        updReady = true;
        updBtn.textContent = 'Baixar e instalar '
          + (c.pcVersion ? 'v' + c.pcVersion : 'versão nova');
        /* Aviso curto: so resumo (max 3 itens), e so
           quando as notas embutidas sao da versao nova.
           Detalhe fica nas patch notes apos atualizar. */
        const notes = PN && PN.PATCH_NOTES;
        const summary = notes && c.pcVersion
            === notes.version
          ? F.shortUpdateSummary(notes.items) : [];
        if (st) st.textContent = 'Tem versão nova'
          + (c.pcVersion ? ' (PC v' + c.pcVersion + ')' : '')
          + '.'
          + (summary.length
            ? ' Resumo: ' + summary.join(' · ') + '.'
            : '');
      } else {
        updBtn.textContent = 'Verificar atualização';
        if (st) st.textContent = c.unknown
          ? 'Não consegui confirmar a versão do PC nesta '
            + 'release, então não vou baixar nada por cima '
            + 'da sua (PC v' + c.current + ').'
          : 'Você já está na versão mais nova (PC v'
            + c.current + ').';
      }
    };
  }
  $('#set-account').onclick = accountModal;
  const deleteAccountBtn = $('#set-delete-account');
  if (deleteAccountBtn)
    deleteAccountBtn.onclick = deleteAccountModal;
  $('#set-sound').onclick = soundModal;
  $('#set-sleep').onclick = sleepModal;
  el.querySelectorAll('[data-addon]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addon)];
      if (!a) return;
      a.enabled = a.enabled === false;
      a.updatedAt = Date.now();
      P.set('addons_v2', list);
      syncSwitchPill(b, a.enabled);
    };
  });
  $('#set-sources').onclick = () => {
    P.set('rd_token', $('#set-rd').value.trim());
    toast('Fontes salvas.');
  };
  const rdShow = $('#set-rd-show');
  if (rdShow) rdShow.onclick = () => {
    const input = $('#set-rd');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    rdShow.textContent = show ? 'Ocultar' : 'Mostrar';
  };
  $('#set-addon-add').onclick = () => promptModal(
    'Link do addon', 'Cole o link do addon', async v => {
      if (await installAddonLink(v, null)) rerenderPreservingScroll(el, () => renderSettings(el));
    });
  el.querySelectorAll('[data-pa-get]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paGet)];
      if (pa && pa.get && window.lilhub && window.lilhub.openExternal)
        window.lilhub.openExternal(pa.get);
    };
  });
  const packBtn = $('#set-addon-pack');
  if (packBtn) packBtn.onclick = () => promptModal(
    'Pacote JSON', 'Cole o JSON do pacote', v => {
      let pack;
      try { pack = JSON.parse(v); }
      catch (e) { toast('JSON inválido.'); return; }
      const r = F.validateAddonPack(pack);
      if (!r.ok) { toast('Pacote recusado: ' + r.errors[0]); return; }
      confirmModal('Prévia do pacote', r.preview, 'Importar', () => {
        P.set('addon_pack_json', v);
        toast('Pacote importado');
      });
    });
  const subSave = $('#set-opensubtitles-save');
  if (subSave) subSave.onclick = () => {
    const v = ($('#set-opensubtitles').value || '').trim();
    if (v) P.set('opensubtitles_key', v);
    toast(v ? 'Chave salva neste PC' : 'Chave mantida');
  };
  el.querySelectorAll('[data-pa-add]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paAdd)];
      promptModal('Seu link do ' + pa.name,
        'Cole seu link pessoal do ' + pa.name, async v => {
          if (await installAddonLink(v, pa)) rerenderPreservingScroll(el, () => renderSettings(el));
        });
    };
  });
  el.querySelectorAll('[data-addon-rm]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addonRm)];
      confirmModal('Remover ' + ((a && a.name) || 'addon') + '?',
        'Ele sai da lista. Dá pra instalar de novo pelo link.',
        'Remover', () => {
          const removed = list[Number(b.dataset.addonRm)];
          list.splice(Number(b.dataset.addonRm), 1);
          if (removed) {
            const tomb = P.getJson('addons_deleted', {});
            tomb[window.LilMerge.addonKey(removed)] = Date.now();
            P.set('addons_deleted', tomb);
          }
          P.set('addons_v2', list);
          rerenderPreservingScroll(el, () => renderSettings(el));
        });
    };
  });
  $('#set-export').onclick = async () => {
    /* Snapshot agora (sem segredos, como sempre): o modal da
       senha cifra exatamente isto, mesmo se algo mudar com
       ele aberto. Bundle v2 igual ao Android (metadados,
       contagens e sha256 do data canonico, includesSecrets
       false) pra abrir no celular/projetor e vice-versa. */
    const captured = backupScopeNow();
    const data = window.LilMerge.exportData(P.all(), false, false);
    const downloadsDone = kind => downloadIndex(kind)
      .filter(x => x && x.state === 'done' && x.file
        && downloadVisibleNow(kind, x)).length;
    let appVersion = '';
    try { appVersion = await window.lilhub.version() || ''; }
    catch (e) { /* sem versao, bundle sai sem ela */ }
    let bundle;
    try {
      bundle = await window.LilBackup.buildBundle(data, {
        appVersion, edition: 'pc',
        downloadsNotIncludedMovies: downloadsDone('movie'),
        downloadsNotIncludedSongs: downloadsDone('music'),
      });
    } catch (e) {
      toast('Não consegui preparar o backup agora. '
        + 'Nada foi exportado.');
      return;
    }
    if (!backupScopeCurrent(captured)) {
      toast('A conta ou o perfil mudou. Backup cancelado.');
      return;
    }
    backupExportModal(bundle, captured);
  };
  $('#set-import').onclick = () => $('#set-file').click();
  $('#set-file').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const captured = backupScopeNow();
    const apply = async parsed => {
      try {
        /* Mesma regra do parseBackup Android: bundle v1/v2
           (Android, PC atual ou PC antigo sem sha256) e
           sha256 presente tem que conferir. */
        const info = await window.LilBackup
          .parseBundle(parsed);
        if (!info.valid) throw new Error('formato');
        if (!backupScopeCurrent(captured)) {
          toast('A conta ou o perfil mudou. '
            + 'Importação cancelada, nada foi aplicado.');
          return;
        }
        /* Mesma barreira de sempre, cifrado ou legado:
           entradas bem formadas e nenhum segredo
           (token/addon) entra por importacao, mesmo se o
           bundle disser includesSecrets. */
        const incoming = window.LilMerge.sanitizeEntries(
          info.data, { dropSecrets: true });
        const local = window.LilMerge.exportData(
          P.all(), true, false);
        const merged = window.LilMerge.sanitizeEntries(
          window.LilMerge.mergeData(local, incoming, true));
        Object.keys(merged).forEach(k => {
          if (!window.LilMerge.deviceKey(k))
            P.set(k, merged[k].v, merged[k].t);
        });
        drawProfileChip();
        toast('Backup importado e mesclado.');
        rerenderPreservingScroll(el, () => renderSettings(el));
      } catch (err) {
        toast('Esse arquivo não é um backup do Lil Hub.');
      }
    };
    try {
      /* Backup e arquivo de fora: teto de tamanho (cifrado
         cresce ~1/3 no base64) e formato conferido antes de
         qualquer aplicacao. */
      if (f.size > 16 * 1024 * 1024) throw new Error('grande');
      const parsed = JSON.parse(await f.text());
      if (window.LilBackup.isEncryptedBackup(parsed)) {
        backupImportModal(parsed, captured, apply);
        return;
      }
      apply(parsed);
    } catch (err) {
      toast('Esse arquivo não é um backup do Lil Hub.');
    }
  };
  $('#set-clear').onclick = () => {
    if (window.Account.state().logged) {
      toast('Pra limpar logado, saia pela conta: guarda tudo '
        + 'antes e limpa este PC.');
      accountModal();
      return;
    }
    confirmModal('Limpar dados deste PC?',
      'Apaga perfis, curtidas, playlists, continuar assistindo e '
      + 'downloads deste PC. Não tem volta sem backup ou conta.',
      'Limpar tudo', async () => {
        pauseMusic(); closePlayer(); closeNowPlaying();
        try { await window.lilhub.downloadClear(
          window.Account.scope()); } catch (e) {}
        Object.keys(P.all()).forEach(k => { delete P.all()[k]; });
        P.set('fb_sync_auto', true);
        location.reload();
      });
  };
}

/* ---------- busca global + sugestoes (max 4) ---------- */
let suggestTimer = 0, suggestSeq = 0;
function recentSearches() {
  return P.getJson('pc_recent_searches', []);
}
function saveRecentSearch(q) {
  const list = [q].concat(recentSearches()
    .filter(x => norm(x) !== norm(q))).slice(0, 8);
  P.set('pc_recent_searches', list);
}
function hideSuggest() {
  suggestSeq++;
  clearTimeout(suggestTimer);
  const box = $('#suggest');
  if (!box) return;
  box.innerHTML = '';
  box.style.display = 'none';
}
function submitSearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  closeSearch();
  saveRecentSearch(q);
  if (view === 'music') musicInto(q);
  else if (view === 'tv' && window.__tvDraw) window.__tvDraw(q);
  else renderUniversalSearch(q);
}
async function showSuggest(q) {
  const box = $('#suggest');
  const seq = ++suggestSeq;
  if (!q || q.length < 2) { hideSuggest(); return; }
  const local = ['Dorama', 'C-drama', 'Anime', 'Comédia romântica',
    'Terror', 'Filme de ação', 'Romance', 'Suspense']
    .concat(recentSearches())
    .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
  let remote = [];
  try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
  if (seq !== suggestSeq) return;
  const seen = new Set();
  const all = local.concat(remote || []).filter(x => {
    const k = norm(x);
    if (!k || seen.has(k) || k === norm(q)) return false;
    seen.add(k); return true;
  }).slice(0, 4);
  if (!all.length) { hideSuggest(); return; }
  /* Pre-busca da sugestao principal: tocar nela abre na hora. */
  if (weakNet().suggestPrefetch) setTimeout(() => {
    if (seq === suggestSeq) musicSearch(all[0]).catch(() => {});
  }, 150);
  box.innerHTML = all.map(x => {
    const starts = norm(x).startsWith(norm(q));
    const label = starts
      ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
        + '</b>'
      : esc(x);
    return '<div data-q="' + esc(x) + '">' + label + '</div>';
  }).join('');
  box.style.display = 'block';
  box.querySelectorAll('div').forEach(d => {
    d.onclick = () => {
      $('#search').value = d.dataset.q;
      submitSearch(d.dataset.q);
    };
  });
}

/* ---------- eventos + inicio ---------- */
let lastQueueSave = 0;
function setTextIfChanged(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}
function setSeekIfChanged(el, value) {
  if (el && document.activeElement !== el
      && Number(el.value) !== value) el.value = value;
}
function onAudioTick(e) {
  if (e.target !== audio()) return;
  const a = audio(), s = currentSong();
  if (!s) return;
  if (!a.paused && !kidsActive())
    statsTick('music', 'm|' + s.id,
      [R.cleanArtist(s.artist || '')].filter(Boolean));
  setTextIfChanged($('#mb-cur'), fmtT(a.currentTime));
  if (a.duration) {
    setTextIfChanged($('#mb-dur'), fmtT(a.duration));
    setSeekIfChanged($('#mb-seek'),
      Math.floor(a.currentTime / a.duration * 1000));
  }
  const npSeek = $('#np-seek');
  if (npSeek && a.duration) {
    setSeekIfChanged(npSeek,
      Math.floor(a.currentTime / a.duration * 1000));
    const npEl = $('#nowplaying');
    if (npEl) npEl.style.setProperty('--np-progress',
      (a.currentTime / a.duration * 100) + '%');
    npWavePaint(a.currentTime / a.duration);
    setTextIfChanged($('#np-cur'), fmtT(a.currentTime));
    setTextIfChanged($('#np-dur'), fmtT(a.duration));
  }
  updateLyricsUi(false);
  const clip = $('#np-clip');
  if (clip && !a.paused && clip.paused
      && !cnFollowerPlaying()) clip.play().catch(() => {});
  if (clip && Math.abs((clip.currentTime || 0)
      - (a.currentTime || 0)) > 2)
    clip.currentTime = a.currentTime || 0;
  maybePrepareNext();
  maybeCrossfade();
  sleepTick();
  if (Date.now() - lastQueueSave > 10000 && !a.paused) {
    lastQueueSave = Date.now();
    saveQueueState();
  }
}
/* ---------- MPRIS / MediaSession ----------
   Estado efetivo (local ou seguidor) pro widget do sistema:
   Linux = servico D-Bus proprio no main (mpris.js);
   Windows/macOS = navigator.mediaSession do Chromium.
   Seguidor comanda o remoto, sem audio local. */
let mprisLastSig = '', mprisLastAt = 0, mediaSessionBound = false;
function mprisState() {
  const s = currentSong();
  if (!s) return null;
  const session = cnRemoteSession();
  let volume = volumeLevel;
  if (session) {
    const level = cnVolumePending
      && cnVolumePending.profileId === cnProfileId()
      ? cnVolumePending.level
      : cnOptimisticHere()
        && cnOptimistic.volume != null
        && !CN.commandExpired(cnOptimistic.command, Date.now())
      ? cnOptimistic.volume : session.volume;
    if (level != null) volume = CN.clampVolume(level) / 100;
  }
  const durSec = audio().duration || s.duration || s.dur || 0;
  return {
    songId: s.id, title: s.title || '', artist: s.artist || '',
    album: s.album || '', artUrl: songImage(s, 544),
    durationMs: Math.round(durSec * 1000),
    positionMs: Math.round(effectivePosSec() * 1000),
    playing: cnEffectivePlaying(),
    canNext: true,
    canPrevious: queueAt > 0 || effectivePosSec() > 4,
    volume,
    loopStatus: repeatMode === 2 ? 'Track'
      : repeatMode === 1 ? 'Playlist' : 'None',
    shuffle: !!shuffleOn,
  };
}
function bindMediaSession() {
  if (mediaSessionBound || !('mediaSession' in navigator))
    return;
  mediaSessionBound = true;
  const ms = navigator.mediaSession;
  const set = (action, fn) => {
    try { ms.setActionHandler(action, fn); } catch (e) {}
  };
  set('play', () => {
    if (!cnEffectivePlaying()) toggleMusicPlay();
  });
  set('pause', () => {
    if (cnEffectivePlaying()) toggleMusicPlay();
  });
  set('previoustrack', () => prevSong());
  set('nexttrack', () => nextSong(false));
  set('seekto', d => {
    if (d && d.seekTime != null) seekMusicTo(d.seekTime);
  });
  set('seekbackward', d =>
    seekMusicTo(effectivePosSec() - ((d && d.seekOffset) || 10)));
  set('seekforward', d =>
    seekMusicTo(effectivePosSec() + ((d && d.seekOffset) || 10)));
  set('stop', () => mprisCommand({ type: 'stop' }));
}
function publishMpris(seeked) {
  const state = mprisState();
  const sig = state ? [state.songId, state.title,
    state.artist, state.album, state.playing,
    state.durationMs, state.canPrevious, state.volume,
    state.loopStatus, state.shuffle].join('|') : '';
  const now = Date.now();
  if (!seeked && sig === mprisLastSig
      && now - mprisLastAt < 1000) return;
  mprisLastSig = sig;
  mprisLastAt = now;
  if (window.lilhub.mprisState)
    window.lilhub.mprisState(state, !!seeked).catch(() => {});
  bindMediaSession();
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    try {
      ms.metadata = state && window.MediaMetadata
        ? new MediaMetadata({
            title: state.title, artist: state.artist,
            album: state.album,
            artwork: state.artUrl
              ? [{ src: state.artUrl, sizes: '512x512' }] : [],
          }) : null;
      ms.playbackState = !state ? 'none'
        : state.playing ? 'playing' : 'paused';
      if (state && state.durationMs > 0
          && ms.setPositionState) {
        ms.setPositionState({
          duration: state.durationMs / 1000,
          playbackRate: 1,
          position: Math.min(state.durationMs,
            state.positionMs) / 1000,
        });
      }
    } catch (e) {}
  }
}
function mprisCommand(cmd) {
  if (!cmd || !currentSong()) return;
  switch (cmd.type) {
    case 'play':
      if (!cnEffectivePlaying()) toggleMusicPlay();
      break;
    case 'pause':
      if (cnEffectivePlaying()) toggleMusicPlay();
      break;
    case 'toggle': toggleMusicPlay(); break;
    case 'stop':
      if (cnEffectivePlaying()) toggleMusicPlay();
      seekMusicTo(0);
      break;
    case 'next': nextSong(false); break;
    case 'prev': prevSong(); break;
    case 'seek':
    case 'setPosition':
      seekMusicTo(Math.max(0, Number(cmd.positionMs) || 0)
        / 1000);
      break;
    case 'volume':
      setVolumeUi(Math.round(
        Math.max(0, Math.min(1, Number(cmd.volume) || 0))
        * 100));
      break;
    case 'loop':
      setRepeatTo(cmd.loopStatus === 'Track' ? 2
        : cmd.loopStatus === 'Playlist' ? 1 : 0, true);
      break;
    case 'shuffle': setShuffleTo(!!cmd.shuffle); break;
  }
  setTimeout(() => publishMpris(false), 80);
}
/* Tick de UI 250ms: letra (local/seguidor), posicao do
   seguidor, clipe mudo, sleep e MPRIS. Barato: cada parte
   so escreve no DOM quando algo muda. */
let uiTickTimer = 0;
function startUiTick() {
  if (uiTickTimer) return;
  uiTickTimer = setInterval(() => {
    const npOpen = !$('#nowplaying')
      .classList.contains('hidden');
    if (npOpen || npSideWanted) updateLyricsUi(false);
    if (cnIsFollower()) {
      cnUpdateFollowerUi();
      const clip = $('#np-clip');
      if (clip && clipMode) mountClip();
    }
    sleepTick();
    publishMpris(false);
  }, 250);
}
function bindEvents() {
  bindViewScrollGuard($('#view'));
  document.querySelectorAll('.nav').forEach(b => {
    b.onclick = () => setView(b.dataset.view);
  });
  const uniTop = $('#universal-open');
  if (uniTop) {
    uniTop.innerHTML = icon('search')
      + '<span>Busca universal</span>';
    uniTop.onclick = () => renderUniversalSearch('');
  }
  applyWeakNetUi();
  const topAvatar = $('#top-avatar');
  if (topAvatar) topAvatar.onclick = accountProfileModal;
  /* sync-state e so texto de estado: conta/perfil abre
     exclusivamente pelo avatar circular do topo direito
     (e pela aba Conta dos Ajustes). */
  $('#detail').onclick = e => {
    if (e.target === $('#detail')) closeDetail();
  };
  $('#modal').onclick = e => {
    if (e.target !== $('#modal')) return;
    if (googleWaiting) window.lilhub.googleCancel();
    dismissModal();
  };
  /* Tab/foco dentro do player revela a UI (idle some com
     ela); foco saindo reinicia a contagem do idle. */
  $('#player').addEventListener('focusin', () => {
    if (!saverShown) pokePlayerUi();
  });
  $('#player').addEventListener('focusout', () => {
    setTimeout(() => {
      if (!$('#player').contains(document.activeElement))
        pokePlayerUi();
    }, 0);
  });
  document.addEventListener('click', e => {
    const btn = e.target.closest('.search-open');
    if (btn) {
      if (btn.dataset.searchPos === 'tv' && $('#tv-q')) {
        $('#tv-q').focus(); $('#tv-q').select();
      } else openSearch(btn.dataset.searchPos);
      return;
    }
    const pop = $('#search-pop');
    if (pop && !pop.classList.contains('hidden')
        && !e.target.closest('#search-pop')) closeSearch();
  });
  const search = $('#search');
  search.oninput = () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => showSuggest(search.value.trim()),
      80);
  };
  search.onkeydown = e => {
    if (e.key === 'Enter') submitSearch(search.value);
    else if (e.key === 'Escape') { closeSearch(); search.blur(); }
  };
  search.onblur = () => setTimeout(hideSuggest, 180);
  /* player de video */
  $('#player-close').innerHTML = icon('back');
  $('#player-close').onclick = closePlayer;
  /* Trocar a fonte na mao retoma onde estava tocando (ou
     no alvo pendente), nao do comeco nem da abertura. */
  $('#player-src').onchange = e => {
    capturePlayPosition();
    playSourceAt(Number(e.target.value));
  };
  const v = $('#video');
  v.onclick = toggleVideoPlay;
  v.ondblclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
  const playerActivity = () => {
    if (!saverNoteActivity()) pokePlayerUi();
  };
  $('#player').onmousemove = playerActivity;
  $('#player').addEventListener('pointerdown',
    playerActivity);
  $('#player').addEventListener('wheel', playerActivity,
    { passive: true });
  $('#player').addEventListener('touchstart',
    playerActivity, { passive: true });
  /* Descanso na tela: clique/tecla acordam e morrem aqui,
     sem pausar/tocar nem fechar o player. */
  $('#player').addEventListener('click', e => {
    if (saverShown) {
      e.preventDefault(); e.stopPropagation();
      saverNoteActivity();
    }
  }, true);
  document.addEventListener('keydown', e => {
    if (saverShown) {
      e.preventDefault(); e.stopPropagation();
      saverNoteActivity();
    } else if (!$('#player').classList.contains('hidden')) {
      saverNoteActivity();
      pokePlayerUi();
    }
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saverHide(); saverPausedAt = 0;
      /* Janela escondida/minimizada: posicao guardada ja,
         sem esperar o tick de 1s nem o fechamento. */
      saveVideoProgress();
    }
  });
  v.addEventListener('enterpictureinpicture', () => {
    saverHide(); saverPausedAt = 0;
  });
  v.onplay = () => {
    saverHide(); saverPausedAt = 0;
    drawPlayerControls(); pokePlayerUi();
  };
  v.onpause = () => {
    showBuffering(false);
    saverPausedAt = Date.now();
    /* Pausou, guardou: sair depois do pause (ou fechar o
       app pausado) retoma daqui. Pause do stopVideo nao
       salva nada: src removido, duracao desconhecida e o
       saveVideoProgress barra. */
    saveVideoProgress();
    drawPlayerControls(); pokePlayerUi();
  };
  let lastVideoSec = -1;
  v.ontimeupdate = () => {
    const sec = Math.floor(v.currentTime);
    if (sec !== lastVideoSec) { lastVideoSec = sec; videoTick(); }
  };
  v.onended = () => {
    if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') {
      closePlayer(); return;
    }
    const key = playCtx.it.id + ':' + playCtx.season + ':'
      + playCtx.episode;
    if (P.get('set_auto_episode', true)
        && nextEpCancelled !== key) playNextEpisode();
    else closePlayer();
  };
  $('#v-seek').oninput = e => {
    if (v.duration)
      videoSeekTo(Number(e.target.value) / 1000 * v.duration);
  };
  /* barra de musica */
  $('#mb-prev').innerHTML = icon('prev');
  $('#mb-next').innerHTML = icon('next');
  $('#mb-play').innerHTML = icon('play');
  $('#mb-like').innerHTML = icon('heart');
  $('#mb-queue').innerHTML = icon('queue');
  $('#mb-devices').innerHTML = icon('devices');
  $('#mb-expand').innerHTML = icon('expand');
  $('#mb-side').innerHTML = icon('panel');
  $('#mb-play').onclick = toggleMusicPlay;
  $('#mb-prev').onclick = prevSong;
  $('#mb-next').onclick = () => nextSong(false);
  $('#mb-like').onclick = () => {
    const s = currentSong();
    if (s) { toggleLike(s); updateMusicUi(); }
  };
  $('#mb-devices').onclick = () => openDevicesModal('picker');
  $('#mb-queue').onclick = () => {
    queueDrawerOpen = true; openNowPlaying();
  };
  $('#mb-expand').onclick = openNowPlaying;
  $('#mb-side').onclick = () => {
    if (!currentSong()) return;
    npSideWanted = !npSideWanted;
    drawSidePanel();
    updateMusicUi();
  };
  $('#mb-cover').onclick = openNowPlaying;
  $('#mb-meta').onclick = openNowPlaying;
  $('#mb-seek').oninput = e => {
    const s = currentSong();
    const dur = audio().duration
      || (s && (s.duration || s.dur)) || 0;
    if (dur) seekMusicTo(Number(e.target.value) / 1000 * dur);
  };
  $('#mb-vol').oninput = e =>
    setVolumeUi(Number(e.target.value));
  audios().forEach(bindAudioHandlers);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleSmartDownloads(2500);
  });
  window.addEventListener('online', () =>
    scheduleSmartDownloads(2500));
  if (navigator.connection
      && navigator.connection.addEventListener)
    navigator.connection.addEventListener('change', () =>
      scheduleSmartDownloads(2500));
  if (window.lilhub.onMprisCommand)
    window.lilhub.onMprisCommand(mprisCommand);
  startUiTick();
  publishMpris(false);
  /* downloads: pill com progresso */
  let pillTimer = 0;
  window.lilhub.onDownloadProgress(p => {
    /* Progresso no indice do dono (pausa mostra onde parou)
       e na linha aberta, sem redesenhar a tela. */
    ['music', 'movie'].forEach(kind => {
      const list = downloadIndex(kind);
      /* Mesmo id em dois perfis: progresso vai pra
         entrada do perfil ativo primeiro. */
      let at = list.findIndex(x => x.id === p.id
        && x.state === 'downloading'
        && String(x.profile || '') === activeProfileId());
      if (at < 0) at = list.findIndex(x => x.id === p.id
        && x.state === 'downloading');
      if (at < 0) return;
      list[at] = Object.assign({}, list[at],
        { pct: p.pct || 0, partialBytes: p.done || 0,
          totalBytes: p.total || 0 });
      saveDownloadIndex(kind, list);
    });
    if (view === 'downloads') {
      document.querySelectorAll('.dl-row').forEach(r => {
        if (r.dataset.id !== p.id) return;
        const st = r.querySelector('[data-dl-state]');
        /* Mantem o selo Automático durante o progresso. */
        if (st) st.textContent = downloadStateLabel({
          state: 'downloading', pct: p.pct || 0,
          smart: r.dataset.smart === '1',
          partialBytes: p.done || 0,
          totalBytes: p.total || 0 });
        const bar = r.querySelector('.dl-bar i');
        if (bar) bar.style.width = (p.pct || 0) + '%';
      });
    }
    /* Inteligente: sem pill/pop-up, so a linha em
       Downloads (se a pessoa abrir a tela) mostra. */
    const smartEntry = downloadIndex('music').find(x =>
      x.id === p.id && x.smart === true
      && String(x.profile || '') === activeProfileId()
      && x.state === 'downloading');
    if (smartEntry) return;
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">' + icon('download')
      + '</span><span>' + esc(p.title) + '</span>'
      + '<span class="bar"><i style="width:' + (p.pct || 0)
      + '%"></i></span><span>' + (p.pct || 0) + '%</span>';
    clearTimeout(pillTimer);
  });
  window.lilhub.onDownloadDone(p => {
    const smartEntry = downloadIndex('music').find(x =>
      x.id === p.id && x.smart === true
      && String(x.profile || '') === activeProfileId());
    if (smartEntry) return;
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">'
      + icon(p.ok ? 'check' : p.paused ? 'pause' : 'x')
      + '</span><span>'
      + esc(p.ok ? 'Baixado: ' + p.title
        : p.paused ? 'Pausado: ' + p.title
        : 'Download não concluído: ' + p.title) + '</span>';
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => pill.classList.add('hidden'), 4200);
    if (view === 'downloads') rerenderPreservingScroll($('#view'),
          () => renderDownloads($('#view')));
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
  });
  window.lilhub.onGoogleCode(code => {
    googleCode = String((code && code.userCode) || code || '');
    const el = $('#google-code');
    if (el && googleCode) {
      el.textContent = googleCode;
      el.classList.remove('hidden');
    }
  });
  const shown = sel =>
    !$(sel).classList.contains('hidden');
  const isSpaceKey = e => e.key === ' '
    || e.key === 'Spacebar' || e.code === 'Space';
  /* Espaco pausa/despausa a musica (e o filme no Lil
     Cine) mesmo com foco num botao do player. So nao
     age digitando (busca, texto, select), atras de
     modal/detalhe/busca, no painel de legenda, nem em
     controle de ligar/escolher (switch, radio, aba,
     checkbox), onde o espaco e do controle. Slider
     (seek/volume) nao e digitacao: espaco pausa. */
  const spaceToggleBlocked = e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const type = String(e.target.type || '').toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey) return true;
    if (shown('#patch-notes') || shown('#modal')
        || shown('#detail') || shown('#search-pop'))
      return true;
    if ((tag === 'input' && type !== 'range')
        || tag === 'textarea' || tag === 'select'
        || e.target.isContentEditable) return true;
    if (e.target.closest && e.target.closest(
      '[role="switch"], [role="radio"], [role="tab"], '
      + '[role="checkbox"]')) return true;
    const subOpen = shown('#player') && $('#sub-panel')
      && !$('#sub-panel').classList.contains('hidden');
    if (subOpen && e.target.closest && e.target.closest(
      'button, input, select, textarea')) return true;
    return false;
  };
  /* Soltar o espaco nao ativa o botao focado por cima
     do pause (ativacao nativa de botao e no keyup). */
  document.addEventListener('keyup', e => {
    if (isSpaceKey(e) && !spaceToggleBlocked(e))
      e.preventDefault();
  });
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const type = String(e.target.type || '').toLowerCase();
    const typing = (tag === 'input' && type !== 'range')
      || tag === 'textarea'
      || tag === 'select' || e.target.isContentEditable;
    if (shown('#patch-notes')) {
      if (e.key === 'Escape') {
        const btn = $('#patch-continue');
        if (btn) btn.click();
      }
      return;
    }
    /* Trap do modal: Tab circula so dentro dele. */
    if (e.key === 'Tab' && shown('#modal')) {
      const items = modalFocusables($('#modal'));
      if (!items.length) { e.preventDefault(); return; }
      const at = items.indexOf(document.activeElement);
      if (at < 0 || (e.shiftKey && at === 0)
          || (!e.shiftKey && at === items.length - 1)) {
        e.preventDefault();
        items[e.shiftKey && at === 0
          ? items.length - 1 : 0].focus(
            { preventScroll: true });
      }
      return;
    }
    /* Tab no player de video revela a UI antes do foco
       andar (controle focado nunca fica invisivel). */
    if (e.key === 'Tab' && shown('#player')
        && !shown('#modal') && !shown('#detail'))
      pokePlayerUi();
    if (e.key === 'Escape') {
      if (loginGateActive && loginRequired()) {
        if (googleWaiting) window.lilhub.googleCancel();
        return;
      }
      if (shown('#search-pop')
          && !shown('#modal') && !shown('#detail')
          && !shown('#player') && !shown('#nowplaying'))
        closeSearch();
      else if (shown('#modal')) {
        if (googleWaiting) window.lilhub.googleCancel();
        dismissModal();
      } else if (shown('#detail'))
        closeDetail();
      else if (shown('#player')
          && $('#sub-panel')
          && !$('#sub-panel').classList.contains('hidden')) {
        /* Esc fecha o subpainel de legenda, nao o player. */
        toggleSubPanel();
        const subs = $('#vc-subs');
        if (subs) subs.focus({ preventScroll: true });
      } else if (shown('#nowplaying'))
        closeNowPlaying();
      else if (shown('#player'))
        closePlayer();
      return;
    }
    if (loginGateActive && loginRequired()) return;
    /* Overlay na frente (modal/detalhe/busca): atalho
       global nao age atras dele. Player/nowplaying sao a
       superficie da vez, salvo modal/detalhe por cima. */
    const overlay = shown('#modal') || shown('#detail')
      || shown('#search-pop');
    if ((e.ctrlKey || e.metaKey)
        && (e.key === 'k' || e.key === 'K')) {
      if (overlay || shown('#player')
          || shown('#nowplaying')) return;
      e.preventDefault(); openSearch(view); return;
    }
    if (overlay || typing) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const playerOpen = shown('#player');
    if (isSpaceKey(e)) {
      if (spaceToggleBlocked(e)) return;
      if (e.repeat) { e.preventDefault(); return; }
      e.preventDefault();
      if (playerOpen) {
        toggleVideoPlay();
        pokePlayerUi();
      } else toggleMusicPlay();
    } else if (e.key === 'ArrowRight'
        || e.key === 'ArrowLeft') {
      /* Slider focado: seta ajusta o slider, nao seek. */
      if (tag === 'input' && type === 'range') return;
      const delta = e.key === 'ArrowRight' ? 10 : -10;
      if (playerOpen) {
        videoSeekTo(v.currentTime + delta);
        pokePlayerUi();
      } else if (currentSong())
        seekMusicTo((cnIsFollower()
          ? cnFollowerPosMs() / 1000
          : audio().currentTime) + delta);
    } else if ((e.key === 'f' || e.key === 'F') && playerOpen) {
      const p = $('#player');
      if (document.fullscreenElement) document.exitFullscreen();
      else if (p.requestFullscreen) p.requestFullscreen();
    } else if ((e.key === 'm' || e.key === 'M') && playerOpen) {
      v.muted = !v.muted;
    }
  });
  window.addEventListener('beforeunload', () => {
    /* Convidado (kind 'guest') salva igual conta, no
       namespace local dele; so 'anon' (portao de login,
       sem assistir nada) nao tem o que guardar. */
    if (window.Account.identity().kind === 'anon') return;
    saveVideoProgress();
    if (queue.length) saveQueueState();
    if (cnEnabled() && cnIsActiveMe() && currentSong())
      msPublish(true);
  });
}
function onRemoteApplied() {
  applySkinPc();
  msLastPollAt = 0;
  const chromeChanged = applyProfileChrome();
  drawProfileChip();
  /* Restricao ligada em outro aparelho: destaque/tela de
     adulto nao ficam esperando a proxima navegacao. */
  if (chromeChanged && appStarted && kidsActive()) {
    clearStaleProfileUi(true);
    setView(view, { preserve: true });
  }
  drawAccountChip(window.Account.state());
  if (!currentSong()
      && window.Account.identity().kind !== 'anon')
    restoreQueueState();
  updateMusicUi();
  /* Nao re-renderiza a tela atual: o sync roda a cada 2 min e
     setView jogava a rolagem pro topo e fechava a categoria
     aberta. Dados novos aparecem na proxima navegacao; skin,
     perfil, conta e musica ja atualizam acima. */
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
async function init() {
  DATA = window.LILHUB_DATA || DATA;
  bindEvents();
  /* Identidade primeiro: nada de perfil/fila da conta
     anterior renderiza antes de conferir a sessao. */
  await window.Account.init({
    onSyncUi, onRemoteApplied,
    onIdentitySwitch: () => resetIdentityMemory(),
    onProfileChange: (prev, next) =>
      cnOnProfileSwitch(prev, next),
  });
  applySkinPc();
  drawProfileChip();
  drawAccountChip(window.Account.state());
  if (window.Account.identity().kind !== 'anon')
    restoreQueueState();
  updateMusicUi();
  window.lilhub.version().then(v => {
    if (v) $('#ver').textContent = 'v' + v;
  }).catch(() => {});
  if (showLoginGate()) return;
  startAppServices();
  setView('cine');
}
init();
