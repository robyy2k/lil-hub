'use strict';
/* Corrida de fontes de musica (PC): logica pura, sem DOM,
   sem rede e sem dado pessoal. O ytm.js (processo principal)
   corre os resolvers, o app.js toca no primeiro stream util
   e troca pra qualidade/confianca melhor sem reiniciar a
   faixa, e o test-pc.js confere tudo em Node com harness.
   Nenhuma funcao aqui guarda id de faixa, titulo ou URL:
   metrica e saude so conhecem fonte, client, classe de
   rede, tempo, qualidade e tipo de falha. */
(function (root) {
  const ITAG_KBPS = { 139: 48, 249: 50, 250: 70, 140: 128,
    251: 160, 18: 96, 22: 128 };
  const SOURCES = ['OFFLINE', 'VISIONOS', 'INVIDIOUS',
    'IOS', 'ANDROID'];
  const FAIL_KINDS = ['timeout', 'http-403', 'http',
    'empty', 'network', 'error', 'watchdog', 'swap',
    'cancelled'];

  function sourceOf(cand) {
    if (!cand) return 'UNKNOWN';
    if (cand.direct || cand.label === 'offline')
      return 'OFFLINE';
    const s = String(cand.source || '').toUpperCase();
    if (SOURCES.includes(s)) return s;
    const label = String(cand.label || '');
    if (label.startsWith('invidious')) return 'INVIDIOUS';
    const m = label.match(/^local\/([A-Z]+)\//);
    if (m && SOURCES.includes(m[1])) return m[1];
    return 'UNKNOWN';
  }
  /* Confianca provada no PC: offline > VISIONOS (faixa
     inteira) > Invidious (proxy intermitente) > IOS/ANDROID
     (cortam em ~1 MB, so emergencia). */
  function tierOf(cand) {
    const s = sourceOf(cand);
    return s === 'OFFLINE' ? 0 : s === 'VISIONOS' ? 1
      : s === 'INVIDIOUS' ? 2
      : (s === 'IOS' || s === 'ANDROID') ? 3 : 4;
  }
  function qualityOf(cand) {
    if (!cand) return 0;
    if (sourceOf(cand) === 'OFFLINE') return 999;
    const kbps = Number(cand.bitrateKbps);
    if (kbps > 0) return Math.round(kbps);
    const br = Number(cand.bitrate);
    if (br > 1000) return Math.round(br / 1000);
    if (br > 0) return Math.round(br);
    const itag = Number(cand.itag
      || String(cand.label || '').split('/').pop());
    return ITAG_KBPS[itag] || 0;
  }
  /* good = toca ja (estavel e qualidade boa); usable =
     estavel mas leve (segura um pouco por algo melhor);
     emergency = corta no meio, so sem nada estavel. */
  function classify(cand, weak) {
    const tier = tierOf(cand);
    const q = qualityOf(cand);
    if (tier <= 2 && q >= (weak ? 48 : 96)) return 'good';
    if (tier <= 2 && q >= 40) return 'usable';
    return 'emergency';
  }
  function orderCandidates(list, opts) {
    opts = opts || {};
    const health = typeof opts.healthScore === 'function'
      ? opts.healthScore : () => 0;
    return (Array.isArray(list) ? list : [])
      .filter(c => c && c.url)
      .map((c, i) => ({ c, i }))
      .sort((a, b) => tierOf(a.c) - tierOf(b.c)
        || health(sourceOf(a.c)) - health(sourceOf(b.c))
        || (opts.weak
          ? qualityOf(a.c) - qualityOf(b.c)
          : qualityOf(b.c) - qualityOf(a.c))
        || a.i - b.i)
      .map(x => x.c);
  }
  /* Troca progressiva vale a pena? Confianca melhor sempre
     (emergencia -> estavel, mesmo leve); mesma confianca so
     com ganho real de qualidade e fora da internet fraca;
     confianca pior nunca (proxy 160k nao tira VISIONOS
     128k que ja toca inteiro). */
  function betterCandidate(current, list, opts) {
    opts = opts || {};
    if (!current) return null;
    const curTier = tierOf(current);
    const curQ = qualityOf(current);
    const gains = (Array.isArray(list) ? list : [])
      .filter(c => c && c.url && c !== current
        && c.label !== current.label)
      .filter(c => {
        const tier = tierOf(c);
        const q = qualityOf(c);
        /* Confianca melhor sem derrubar a qualidade:
           estavel leve nao tira proxy bom que ja toca;
           emergencia (corta) aceita qualquer estavel. */
        if (tier < curTier)
          return curTier >= 3 ? q >= 40 : q >= 96;
        if (tier === curTier && !opts.weak)
          return q >= curQ + 24;
        return false;
      });
    if (!gains.length) return null;
    return orderCandidates(gains, opts)[0] || null;
  }
  function netClass(opts) {
    opts = opts || {};
    if (opts.weak) return 'weak';
    const type = String(opts.effectiveType || '');
    const down = Number(opts.downlink) || 0;
    if (type === 'slow-2g' || type === '2g' || type === '3g'
        || (down > 0 && down < 1.5)) return 'slow';
    if (down >= 10) return 'fast';
    return 'normal';
  }

  /* Saude adaptativa por client/fonte + classe de rede, com
     decaimento temporal: falha recente pesa, falha velha
     some sozinha (meia-vida padrao 10 min). Score menor =
     melhor; desconhecido fica no neutro. */
  function createHealth(opts) {
    opts = opts || {};
    const halfLife = Math.max(1000,
      Number(opts.halfLifeMs) || 10 * 60 * 1000);
    const nowFn = typeof opts.now === 'function'
      ? opts.now : () => Date.now();
    const rows = new Map();
    const decayed = (row, at) => {
      const age = Math.max(0, at - row.lastAt);
      const f = Math.pow(0.5, age / halfLife);
      return { okW: row.okW * f, failW: row.failW * f,
        ewmaMs: row.ewmaMs, samples: row.samples,
        lastKind: row.lastKind };
    };
    return {
      record(key, ev) {
        ev = ev || {};
        const at = Number(ev.at) || nowFn();
        const prev = rows.get(key);
        const base = prev ? decayed(prev, at)
          : { okW: 0, failW: 0, ewmaMs: 0, samples: 0,
            lastKind: '' };
        const ms = Math.max(0,
          Math.min(60000, Number(ev.ms) || 0));
        if (ev.ok) {
          base.okW += 1;
          base.ewmaMs = base.ewmaMs
            ? base.ewmaMs * 0.65 + ms * 0.35 : ms;
          base.lastKind = '';
        } else {
          base.failW += 1;
          if (ms) base.ewmaMs = base.ewmaMs
            ? base.ewmaMs * 0.8 + ms * 0.2 : ms;
          base.lastKind = FAIL_KINDS.includes(ev.kind)
            ? ev.kind : 'error';
        }
        base.samples += 1;
        base.lastAt = at;
        rows.set(key, base);
      },
      score(key, at) {
        const row = rows.get(key);
        if (!row) return 1.2;
        const d = decayed(row, Number(at) || nowFn());
        const failRate = d.failW / (d.okW + d.failW + 0.5);
        const latency = (d.ewmaMs || 900) / 1000;
        return Math.round((latency + failRate * 4) * 1000)
          / 1000;
      },
      timeoutFor(key, fallbackMs) {
        const row = rows.get(key);
        const fb = Number(fallbackMs) || 7000;
        if (!row || !row.ewmaMs || row.samples < 2)
          return fb;
        return Math.round(Math.max(2500,
          Math.min(fb, row.ewmaMs * 2.5 + 800)));
      },
      snapshot(at) {
        const when = Number(at) || nowFn();
        const out = {};
        rows.forEach((row, key) => {
          const d = decayed(row, when);
          out[key] = { samples: d.samples,
            avgMs: Math.round(d.ewmaMs || 0),
            failRate: Math.round(100 * d.failW
              / (d.okW + d.failW + 0.5)) / 100,
            score: this.score(key, when),
            lastKind: d.lastKind || '' };
        });
        return out;
      },
    };
  }

  /* Metricas de latencia sem dado pessoal: so tipo, fonte,
     classe de rede, ms, qualidade e tipo de falha. Qualquer
     outro campo do evento e descartado na entrada. */
  function createMetrics(cap) {
    const limit = Math.max(20, Number(cap) || 240);
    const events = [];
    return {
      push(ev) {
        ev = ev || {};
        const type = String(ev.type || '');
        if (!['winner', 'full', 'failure', 'first-audio',
          'swap', 'prewarm'].includes(type)) return;
        events.push({ type,
          source: SOURCES.includes(ev.source)
            ? ev.source : 'UNKNOWN',
          net: ['weak', 'slow', 'normal', 'fast']
            .includes(ev.net) ? ev.net : 'normal',
          ms: Math.max(0, Math.min(120000,
            Math.round(Number(ev.ms) || 0))),
          qualityKbps: Math.max(0,
            Math.min(999, Math.round(
              Number(ev.qualityKbps) || 0))),
          ok: ev.ok !== false,
          kind: FAIL_KINDS.includes(ev.kind) ? ev.kind : '',
        });
        if (events.length > limit)
          events.splice(0, events.length - limit);
      },
      summary() {
        const byType = {}, failures = {};
        const pct = (arr, p) => arr.length
          ? arr[Math.min(arr.length - 1,
            Math.floor(arr.length * p))] : 0;
        events.forEach(ev => {
          const b = byType[ev.type]
            || (byType[ev.type] = { n: 0, ms: [] });
          b.n += 1;
          if (ev.ms) b.ms.push(ev.ms);
          if (!ev.ok && ev.kind)
            failures[ev.kind] = (failures[ev.kind] || 0) + 1;
        });
        Object.values(byType).forEach(b => {
          b.ms.sort((x, y) => x - y);
          b.p50 = pct(b.ms, 0.5);
          b.p95 = pct(b.ms, 0.95);
          delete b.ms;
        });
        return { count: events.length, byType, failures };
      },
    };
  }

  /* Corrida de resolvers. Cada entrada: {key, bestTier,
     releaseMs, start(signal) -> Promise<candidatos>}.
     releaseMs = vantagem de largada de quem e mais
     confiavel: candidato "good" so vence depois dela, a nao
     ser que todas as entradas de tier melhor ja tenham
     terminado. "usable"/"emergency" so vencem no prazo
     suave ou quando nada melhor pode chegar.
     early resolve no vencedor util; full continua ate todos
     terminarem, ate ninguem poder superar o vencedor
     (canBeat), ate a janela de upgrade ou o prazo duro —
     e ai cancela os perdedores pelo signal. */
  function race(entries, opts) {
    opts = opts || {};
    const weak = !!opts.weak;
    const softMs = Number(opts.softDeadlineMs) || 3500;
    const hardMs = Number(opts.hardDeadlineMs) || 9000;
    const upgradeMs = Number(opts.upgradeWindowMs) || 6000;
    const order = list => orderCandidates(list,
      { weak, healthScore: opts.healthScore });
    const startedAt = Date.now();
    const elapsed = () => Date.now() - startedAt;
    const state = (entries || []).map(e => ({
      key: e.key, bestTier: Number(e.bestTier) || 4,
      releaseMs: Math.max(0, Number(e.releaseMs) || 0),
      start: e.start, settled: false, failed: false,
      kind: '', candidates: [], arrivedMs: 0,
      ctl: new AbortController(),
    }));
    let winner = null, winnerMs = 0, earlyDone = false;
    let fullDone = false;
    const timers = [];
    let resolveEarly, resolveFull;
    const early = new Promise(r => { resolveEarly = r; });
    const full = new Promise(r => { resolveFull = r; });
    const later = (ms, fn) => {
      /* Sem unref: a promessa da corrida precisa segurar o
         processo ate o prazo duro (harness Node saia antes
         do fim); finishFull limpa todos os timers. */
      const t = setTimeout(fn, Math.max(0, ms));
      timers.push(t);
      return t;
    };
    const allCandidates = () => order(
      state.flatMap(s => s.candidates));
    const failures = () => state
      .filter(s => s.failed)
      .map(s => ({ key: s.key, kind: s.kind || 'error' }));
    const result = pending => ({
      audio: allCandidates(),
      winner: winner || null,
      winnerMs, totalMs: elapsed(), pending: !!pending,
      failures: failures(),
      arrived: state.filter(s => s.settled && !s.failed)
        .map(s => s.key),
    });
    const betterPending = tier => state.some(s =>
      !s.settled && s.bestTier < tier);
    const eligible = (cand, cands) => {
      const cls = classify(cand, weak);
      const tier = tierOf(cand);
      const owner = state.find(s =>
        s.candidates.includes(cand));
      const release = owner ? owner.releaseMs : 0;
      if (cls === 'good')
        return elapsed() >= release || !betterPending(tier);
      /* Leve/emergencia nao vence se ja existe candidato
         bom so esperando a largada: espera o prazo suave
         ou todos terminarem. */
      const hasBetter = (cands || []).some(c =>
        classify(c, weak) === 'good'
        || (cls === 'emergency'
          && classify(c, weak) === 'usable'));
      if (elapsed() >= softMs
          || state.every(s => s.settled)) return true;
      if (hasBetter) return false;
      /* Ainda pode chegar stream bom de entrada estavel
         pendente: segura ate ela assentar ou o prazo. */
      return !state.some(s => !s.settled
        && s.bestTier <= 2);
    };
    const finishFull = () => {
      if (fullDone) return;
      fullDone = true;
      timers.forEach(clearTimeout);
      state.forEach(s => {
        if (!s.settled) {
          try { s.ctl.abort(); } catch (e) {}
        }
      });
      if (!earlyDone) {
        earlyDone = true;
        resolveEarly(result(false));
      }
      resolveFull(result(false));
    };
    const maybeFull = () => {
      if (fullDone) return;
      if (state.every(s => s.settled)) { finishFull(); return; }
      if (winner && typeof opts.canBeat === 'function') {
        const pending = state.filter(s => !s.settled)
          .map(s => s.key);
        if (!opts.canBeat(pending, winner)) finishFull();
      }
    };
    const checkWinner = () => {
      if (earlyDone || fullDone) return;
      const cands = allCandidates();
      /* Vencedor prefere classe boa sobre leve/emergencia,
         mesmo que o leve seja de tier mais confiavel. */
      const rank = c => classify(c, weak) === 'good' ? 0
        : classify(c, weak) === 'usable' ? 1 : 2;
      const pick = cands.slice()
        .sort((x, y) => rank(x) - rank(y))
        .find(c => eligible(c, cands));
      if (!pick) { maybeFull(); return; }
      winner = pick;
      winnerMs = elapsed();
      earlyDone = true;
      if (typeof opts.onWinner === 'function') {
        try { opts.onWinner(pick, winnerMs); } catch (e) {}
      }
      resolveEarly(result(
        state.some(s => !s.settled)));
      later(upgradeMs, finishFull);
      maybeFull();
    };
    state.forEach(s => {
      let job;
      try { job = Promise.resolve(s.start(s.ctl.signal)); }
      catch (e) { job = Promise.reject(e); }
      job.then(cands => {
        s.settled = true;
        s.arrivedMs = elapsed();
        s.candidates = (Array.isArray(cands) ? cands : [])
          .filter(c => c && c.url);
        if (!s.candidates.length) {
          s.failed = true;
          s.kind = s.kind || 'empty';
        }
        checkWinner();
        maybeFull();
      }, err => {
        s.settled = true;
        s.failed = true;
        s.arrivedMs = elapsed();
        s.kind = (err && FAIL_KINDS.includes(err.kind))
          ? err.kind
          : (s.ctl.signal.aborted ? 'cancelled' : 'error');
        checkWinner();
        maybeFull();
      });
      if (s.releaseMs > 0)
        later(s.releaseMs, checkWinner);
    });
    later(softMs, checkWinner);
    later(hardMs, () => {
      if (!winner) {
        const cands = allCandidates();
        if (cands.length) {
          winner = cands[0];
          winnerMs = elapsed();
        }
      }
      finishFull();
    });
    if (!state.length) finishFull();
    return { early, full };
  }

  /* Decisao pura da troca: posicao e estado (tocando/
     pausado) sao preservados; perto do fim, no crossfade,
     como seguidor Connect ou no clipe, nao troca. */
  function swapPlan(state) {
    state = state || {};
    const pos = Math.max(0, Number(state.pos) || 0);
    const dur = Number(state.duration) || 0;
    const no = reason => ({ swap: false, reason,
      seekTo: pos, resume: !state.paused });
    if (!state.candidate) return no('sem-candidato');
    if (state.crossfading) return no('crossfade');
    if (state.follower) return no('seguidor');
    if (state.clip) return no('clipe');
    if (dur > 0 && dur - pos < 10) return no('fim-da-faixa');
    if (!betterCandidate(state.current,
        [state.candidate], { weak: state.weak }))
      return no('sem-ganho');
    return { swap: true, reason: 'upgrade', seekTo: pos,
      resume: !state.paused };
  }

  /* Troca executada no elemento ocioso: prepara a fonte
     nova na posicao atual enquanto a antiga segue tocando;
     so vira a chave (finish) com a nova pronta e
     sincronizada. Falha/timeout desfaz so o ocioso — quem
     tocava nao para, nao volta e nao muda de estado. Os
     callbacks (finish/teardown/gain/isCurrent) sao do app,
     que conhece playback/Connect/EQ. */
  async function executeSwap(opts) {
    opts = opts || {};
    const from = opts.from, to = opts.to;
    const timeoutMs = Number(opts.timeoutMs) || 5000;
    const isCurrent = typeof opts.isCurrent === 'function'
      ? opts.isCurrent : () => true;
    const fail = kind => {
      try { opts.teardown && opts.teardown(to); } catch (e) {}
      return { swapped: false, kind,
        pos: from ? from.currentTime || 0 : 0,
        resume: from ? !from.paused : false };
    };
    if (!from || !to || from === to || !opts.url)
      return fail('error');
    const plan = swapPlan(Object.assign({}, opts.state, {
      pos: from.currentTime || 0,
      duration: from.duration || 0,
      paused: !!from.paused,
    }));
    if (!plan.swap) return { swapped: false,
      kind: plan.reason, pos: plan.seekTo,
      resume: plan.resume };
    const t0 = Date.now();
    try {
      if (opts.prepare) opts.prepare(to);
      to.preload = 'auto';
      to.src = opts.url;
      if (typeof to.load === 'function') to.load();
      await new Promise((resolve, reject) => {
        let done = false;
        const finishWait = ok => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          clearInterval(poll);
          to.onloadedmetadata = null;
          to.oncanplay = null;
          to.onerror = null;
          if (ok) resolve();
          else reject(new Error('swap-fonte'));
        };
        let seeked = false;
        const seekAndCheck = () => {
          /* Busca uma vez so: repetir o seek enquanto
             bufferiza reinicia o Range e nunca fica pronto.
             A sincronia fina e no fim, ja com buffer. */
          if (!seeked && (to.readyState || 0) >= 1) {
            seeked = true;
            try { to.currentTime = from.currentTime || 0; }
            catch (e) {}
          }
          if (seeked && (to.readyState || 0) >= 3)
            finishWait(true);
        };
        const timer = setTimeout(
          () => finishWait(false), timeoutMs);
        const poll = setInterval(() => {
          if (!isCurrent()) finishWait(false);
          else seekAndCheck();
        }, 60);
        to.onloadedmetadata = seekAndCheck;
        to.oncanplay = seekAndCheck;
        to.onerror = () => finishWait(false);
        seekAndCheck();
      });
      if (!isCurrent()) return fail('cancelled');
      const wasPlaying = !from.paused;
      try { to.currentTime = from.currentTime || 0; }
      catch (e) {}
      if (opts.setGain) opts.setGain(to, 0);
      if (wasPlaying) await to.play();
      else to.pause();
      if (!isCurrent()) {
        try { to.pause(); } catch (e) {}
        return fail('cancelled');
      }
      const pos = from.currentTime || 0;
      opts.finish(to, from);
      if (opts.setGain) opts.setGain(to, 1);
      return { swapped: true, kind: '', pos,
        resume: wasPlaying, ms: Date.now() - t0 };
    } catch (e) {
      return fail('swap');
    }
  }

  const api = { ITAG_KBPS, SOURCES, FAIL_KINDS, sourceOf,
    tierOf, qualityOf, classify, orderCandidates,
    betterCandidate, netClass, createHealth, createMetrics,
    race, swapPlan, executeSwap };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilStreamRace = api;
})(typeof window !== 'undefined' ? window : globalThis);
