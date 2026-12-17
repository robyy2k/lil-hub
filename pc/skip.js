// Pular abertura/resumo sincronizado (v2.0.1) — mesmo formato e
// mesmas regras do Android (SkipSegments.java): correcao exata do
// episodio > timestamps do IntroDB/TheIntroDB > capitulo do
// arquivo > janela aprendida da temporada (mediana das amostras,
// sincronizada em "skip_segments_v2") > padrao curto.
// Segmento: {start, end, kind, source} em ms; kind 0 abertura,
// 1 resumo, 2 os dois colados; source 1 arquivo, 2 aprendido,
// 3 base exata, 4 correcao do episodio, 0 padrao.
(function (root) {
  "use strict";
  const INTRO = 0, RECAP = 1, COMBINED = 2;
  function valid(start, end, kind, durMs) {
    if (!(start >= 0) || !(end > start + 4000)) return false;
    const len = end - start;
    if (kind === INTRO && len > 300000) return false;
    if (kind === RECAP && len > 480000) return false;
    if (kind === COMBINED && len > 600000) return false;
    if (start > 15 * 60000 || end > 25 * 60000) return false;
    if (durMs > 0 && end > durMs * 0.55) return false;
    return true;
  }
  function seg(start, end, kind, source, durMs) {
    start = Math.max(0, Math.round(start || 0));
    end = Math.round(end || 0);
    return valid(start, end, kind, durMs || 0)
      ? { start, end, kind, source } : null;
  }
  function sorted(list) {
    const byKind = [];
    for (const s of list || []) {
      if (s && !byKind.some((x) => x.kind === s.kind)) byKind.push({ ...s });
    }
    byKind.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const s of byKind) {
      const last = merged[merged.length - 1];
      if (last && s.start <= last.end + 3000) {
        last.end = Math.max(last.end, s.end);
        if (last.kind !== s.kind) last.kind = COMBINED;
      } else merged.push(s);
    }
    return merged;
  }
  function secMs(o, names) {
    for (const n of names) {
      if (o && o[n] != null && Number(o[n]) >= 0)
        return Math.round(Number(o[n]) * 1000);
    }
    return -1;
  }
  function msVal(o, names) {
    for (const n of names) {
      if (o && o[n] != null && Number(o[n]) >= 0) return Number(o[n]);
    }
    return -1;
  }
  function parseIntroDb(o, durMs) {
    const out = [];
    if (!o) return out;
    for (const [name, kind] of [["intro", INTRO], ["recap", RECAP],
        ["previously", RECAP]]) {
      const v = o[name];
      const items = Array.isArray(v) ? v : v ? [v] : [];
      for (const it of items) {
        let start = secMs(it, ["start_sec", "startSec", "start"]);
        let end = secMs(it, ["end_sec", "endSec", "end"]);
        if (start < 0) start = msVal(it, ["start_ms", "startMs"]);
        if (end < 0) end = msVal(it, ["end_ms", "endMs"]);
        const s = seg(Math.max(0, start), end, kind, 3, durMs);
        if (s && !out.some((x) => x.kind === kind)) out.push(s);
      }
    }
    return sorted(out);
  }
  function parseTheIntroDb(o, durMs) {
    const out = [];
    if (!o) return out;
    for (const [name, kind] of [["intro", INTRO], ["recap", RECAP]]) {
      const items = Array.isArray(o[name]) ? o[name] : [];
      for (const it of items) {
        if (!it) continue;
        const start = it.start_ms == null ? 0
          : msVal(it, ["start_ms", "startMs"]);
        let end = it.end_ms == null ? -1 : msVal(it, ["end_ms", "endMs"]);
        if (end < 0) end = secMs(it, ["end_sec", "endSec"]);
        const s = seg(Math.max(0, start), end, kind, 3, durMs);
        if (s && !out.some((x) => x.kind === kind)) out.push(s);
      }
    }
    return sorted(out);
  }
  function plausibility(s, kind) {
    const len = (s.end - s.start) / 1000;
    return 100 - Math.min(90, Math.abs(len - (kind === INTRO ? 75 : 60)));
  }
  function mergeExternal(a, b, durMs) {
    const out = [];
    for (const kind of [INTRO, RECAP]) {
      const x = (a || []).find((s) => s.kind === kind);
      const y = (b || []).find((s) => s.kind === kind);
      if (!x) { if (y) out.push(y); continue; }
      if (!y) { out.push(x); continue; }
      if (Math.abs(x.start - y.start) <= 15000
          && Math.abs(x.end - y.end) <= 15000) {
        const s = seg((x.start + y.start) / 2, (x.end + y.end) / 2,
          kind, 3, durMs);
        if (s) out.push(s);
      } else out.push(plausibility(x, kind) >= plausibility(y, kind) ? x : y);
    }
    return sorted(out);
  }
  const kindName = (kind) => kind === RECAP ? "recap"
    : kind === COMBINED ? "combined" : "intro";
  const seriesKey = (id, season) => id + "|S" + Math.max(1, season || 1);
  const episodeKey = (id, season, episode) =>
    id + "|" + Math.max(1, season || 1) + "|" + Math.max(1, episode || 1);
  function store(raw) {
    let o = {};
    try { o = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}); }
    catch (e) { o = {}; }
    if (!o.series || typeof o.series !== "object") o.series = {};
    if (!o.episodes || typeof o.episodes !== "object") o.episodes = {};
    o.v = 2;
    return o;
  }
  function median(a) {
    if (!Array.isArray(a) || !a.length) return -1;
    const vals = a.map(Number).sort((x, y) => x - y);
    const n = vals.length;
    return n % 2 ? vals[(n - 1) / 2]
      : (vals[n / 2 - 1] + vals[n / 2]) / 2;
  }
  function learned(rawStore, id, season, episode, durMs) {
    const st = store(rawStore);
    const exact = [], seasonSegs = [];
    const one = st.episodes[episodeKey(id, season, episode)];
    if (one) for (const kind of [INTRO, RECAP, COMBINED]) {
      const s = one[kindName(kind)];
      if (s) {
        const x = seg(s.start, s.end, kind, 4, durMs);
        if (x && !exact.some((y) => y.kind === kind)) exact.push(x);
      }
    }
    for (const key of [seriesKey(id, season), id + "|*"]) {
      const entry = st.series[key];
      if (!entry) continue;
      for (const kind of [INTRO, RECAP, COMBINED]) {
        if (seasonSegs.some((y) => y.kind === kind)) continue;
        const s = entry[kindName(kind)];
        if (!s) continue;
        const end = median(s.ends);
        let start = median(s.starts);
        if (end <= 0) continue;
        if (start < 0 || start >= end - 4000) start = Math.max(0, end - 90000);
        const x = seg(start, end, kind, 2, durMs);
        if (x) seasonSegs.push(x);
      }
      if (seasonSegs.length) break;
    }
    if (exact.length) {
      for (const s of seasonSegs)
        if (!exact.some((y) => y.kind === s.kind)) exact.push(s);
      return sorted(exact);
    }
    return sorted(seasonSegs);
  }
  function pushSample(a, v) {
    const rounded = Math.round(v / 1000) * 1000;
    if (a.some((x) => Math.abs(x - rounded) < 1500)) return;
    a.push(rounded);
    while (a.length > 12) a.shift();
  }
  function learn(rawStore, id, season, episode, kind, startMs, endMs,
                 exactEpisode) {
    const st = store(rawStore);
    if (!id || !(endMs > 10000)) return st;
    const now = Date.now();
    for (const key of [seriesKey(id, season), id + "|*"]) {
      const entry = st.series[key] || (st.series[key] = {});
      const s = entry[kindName(kind)]
        || (entry[kindName(kind)] = { starts: [], ends: [] });
      if (!Array.isArray(s.starts)) s.starts = [];
      if (!Array.isArray(s.ends)) s.ends = [];
      if (startMs >= 0 && startMs < endMs - 4000) pushSample(s.starts, startMs);
      pushSample(s.ends, endMs);
      s.n = Math.max((s.n || 0) + 1, s.ends.length);
      s.updatedAt = now;
    }
    if (exactEpisode) {
      const key = episodeKey(id, season, episode);
      const one = st.episodes[key] || (st.episodes[key] = {});
      one[kindName(kind)] = { start: startMs >= 0 ? startMs : Math.max(0, endMs - 90000),
        end: Math.round(endMs), updatedAt: now };
      const keys = Object.keys(st.episodes);
      while (keys.length > 300) delete st.episodes[keys.shift()];
    }
    return st;
  }
  function mergeStores(a, b) {
    const out = store(null);
    for (const src of [store(a), store(b)]) {
      for (const [key, entry] of Object.entries(src.series)) {
        if (!entry) continue;
        const dst = out.series[key] || (out.series[key] = {});
        for (const kind of [INTRO, RECAP, COMBINED]) {
          const s = entry[kindName(kind)];
          if (!s) continue;
          const d = dst[kindName(kind)]
            || (dst[kindName(kind)] = { starts: [], ends: [] });
          for (const v of s.starts || []) pushSample(d.starts, v);
          for (const v of s.ends || []) pushSample(d.ends, v);
          d.n = Math.max(d.n || 0, s.n || 0);
          d.updatedAt = Math.max(d.updatedAt || 0, s.updatedAt || 0);
        }
      }
      for (const [key, one] of Object.entries(src.episodes)) {
        if (!one) continue;
        const dst = out.episodes[key] || (out.episodes[key] = {});
        for (const kind of [INTRO, RECAP, COMBINED]) {
          const s = one[kindName(kind)];
          if (!s) continue;
          const d = dst[kindName(kind)];
          if (!d || (s.updatedAt || 0) >= (d.updatedAt || 0))
            dst[kindName(kind)] = { ...s };
        }
      }
    }
    return out;
  }
  const label = (kind) => kind === RECAP ? "Pular resumo" : "Pular abertura";
  const api = { INTRO, RECAP, COMBINED, valid, seg, sorted,
    parseIntroDb, parseTheIntroDb, mergeExternal, store, median,
    learned, learn, mergeStores, label, kindName, seriesKey, episodeKey };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SkipSegments = api;
})(typeof window !== "undefined" ? window : globalThis);
