package com.lilgoat.jammifytv;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;

/**
 * Pular abertura/resumo sincronizado de verdade (v2.37.4).
 *
 * Antes era uma janela fixa (botao dos 5s aos 150s pulando +85s
 * de onde estivesse; no PC 8-93s e o aprendizado nem era gravado),
 * entao em serie com cold open, recap longo ou abertura curta o
 * botao aparecia na hora errada e pulava pra lugar errado.
 *
 * Agora, nesta ordem:
 *  1. correcao exata daquele episodio (a pessoa pulou e ajustou);
 *  2. timestamps exatos do episodio no IntroDB + TheIntroDB
 *     (bases comunitarias, sem chave; as duas em paralelo, se
 *     concordam usa a media, se discordam vale a mais plausivel);
 *  3. capitulo intro/recap do proprio arquivo;
 *  4. janela aprendida da temporada (mediana das amostras dos
 *     pulos manuais/correcoes, sincronizada entre aparelhos em
 *     "skip_segments_v2" — mesmo formato no PC, ver pc/skip.js);
 *  5. janela antiga skip_intro_<id> (migracao);
 *  6. padrao curto so quando nao ha dado nenhum.
 * Recap e abertura sao segmentos separados: o botao aparece em
 * cada um, com o rotulo certo, e dispensar um nao esconde o outro.
 */
final class SkipSegments {
    static final int INTRO = 0, RECAP = 1, COMBINED = 2;
    // segmento: {startMs, endMs, kind, source} source: 1 arquivo,
    // 2 aprendido, 3 base exata, 4 correcao do episodio, 0 padrao
    private SkipSegments() {}

    static boolean valid(long start, long end, int kind, long durMs) {
        if (start < 0 || end <= start + 4000) return false;
        long len = end - start;
        if (kind == INTRO && len > 300000) return false;
        if (kind == RECAP && len > 480000) return false;
        if (kind == COMBINED && len > 600000) return false;
        if (start > 15 * 60 * 1000L || end > 25 * 60 * 1000L) return false;
        if (durMs > 0 && end > durMs * 0.55) return false;
        return true;
    }
    static long[] seg(long start, long end, int kind, int source, long durMs) {
        start = Math.max(0, start);
        return valid(start, end, kind, durMs)
            ? new long[]{start, end, kind, source} : null;
    }
    static void add(List<long[]> out, long[] s) {
        if (s == null) return;
        for (long[] x : out)
            if (x[2] == s[2]) return;
        out.add(s);
    }
    static List<long[]> sorted(List<long[]> in) {
        List<long[]> out = new ArrayList<>();
        for (long[] s : in) add(out, s);
        Collections.sort(out, (a, b) -> Long.compare(a[0], b[0]));
        // Segmentos colados/sobrepostos (recap grudado na abertura)
        // viram um pulo so, senao a pessoa aperta duas vezes.
        List<long[]> merged = new ArrayList<>();
        for (long[] s : out) {
            if (!merged.isEmpty()) {
                long[] last = merged.get(merged.size() - 1);
                if (s[0] <= last[1] + 3000) {
                    last[1] = Math.max(last[1], s[1]);
                    if (last[2] != s[2]) last[2] = COMBINED;
                    continue;
                }
            }
            merged.add(new long[]{s[0], s[1], s[2], s[3]});
        }
        return merged;
    }

    /* ---------- bases exatas por episodio ---------- */
    // IntroDB: {"intro":{"start_sec":2.5,"end_sec":58},"recap":{...}}
    // (aceita tambem array e start/end em ms, por robustez)
    static List<long[]> parseIntroDb(JSONObject o, long durMs) {
        List<long[]> out = new ArrayList<>();
        if (o == null) return out;
        String[][] kinds = {{"intro", "0"}, {"recap", "1"},
            {"previously", "1"}};
        for (String[] k : kinds) {
            Object v = o.opt(k[0]);
            List<JSONObject> items = new ArrayList<>();
            if (v instanceof JSONObject) items.add((JSONObject) v);
            else if (v instanceof JSONArray) {
                JSONArray a = (JSONArray) v;
                for (int i = 0; i < a.length(); i++)
                    if (a.optJSONObject(i) != null) items.add(a.optJSONObject(i));
            }
            for (JSONObject it : items) {
                long start = secMs(it, "start_sec", "startSec", "start");
                long end = secMs(it, "end_sec", "endSec", "end");
                if (start < 0) start = msVal(it, "start_ms", "startMs");
                if (end < 0) end = msVal(it, "end_ms", "endMs");
                add(out, seg(Math.max(0, start), end,
                    Integer.parseInt(k[1]), 3, durMs));
            }
        }
        return sorted(out);
    }
    // TheIntroDB v4: {"intro":[{"start_ms":null,"end_ms":58000}],
    // "recap":[...]} — start null = comeco do episodio.
    static List<long[]> parseTheIntroDb(JSONObject o, long durMs) {
        List<long[]> out = new ArrayList<>();
        if (o == null) return out;
        String[][] kinds = {{"intro", "0"}, {"recap", "1"}};
        for (String[] k : kinds) {
            JSONArray a = o.optJSONArray(k[0]);
            if (a == null) continue;
            for (int i = 0; i < a.length(); i++) {
                JSONObject it = a.optJSONObject(i);
                if (it == null) continue;
                long start = it.isNull("start_ms") ? 0
                    : msVal(it, "start_ms", "startMs");
                long end = it.isNull("end_ms") ? -1
                    : msVal(it, "end_ms", "endMs");
                if (end < 0) end = secMs(it, "end_sec", "endSec");
                add(out, seg(Math.max(0, start), end,
                    Integer.parseInt(k[1]), 3, durMs));
            }
        }
        return sorted(out);
    }
    private static long secMs(JSONObject o, String... names) {
        for (String n : names) {
            if (o.has(n) && !o.isNull(n)) {
                double v = o.optDouble(n, -1);
                if (v >= 0) return Math.round(v * 1000);
            }
        }
        return -1;
    }
    private static long msVal(JSONObject o, String... names) {
        for (String n : names) {
            if (o.has(n) && !o.isNull(n)) {
                long v = o.optLong(n, -1);
                if (v >= 0) return v;
            }
        }
        return -1;
    }
    /** Junta as duas bases: concordando (<=15s) media; discordando,
     *  fica a de duracao mais tipica (abertura 20-120s, recap 15-180s). */
    static List<long[]> mergeExternal(List<long[]> a, List<long[]> b,
                                      long durMs) {
        List<long[]> out = new ArrayList<>();
        for (int kind = 0; kind <= 1; kind++) {
            long[] x = find(a, kind), y = find(b, kind);
            if (x == null) { add(out, y); continue; }
            if (y == null) { add(out, x); continue; }
            if (Math.abs(x[0] - y[0]) <= 15000
                    && Math.abs(x[1] - y[1]) <= 15000) {
                add(out, seg((x[0] + y[0]) / 2, (x[1] + y[1]) / 2,
                    kind, 3, durMs));
            } else {
                add(out, plausibility(x, kind) >= plausibility(y, kind)
                    ? x : y);
            }
        }
        return sorted(out);
    }
    private static long[] find(List<long[]> in, int kind) {
        if (in != null) for (long[] s : in) if (s[2] == kind) return s;
        return null;
    }
    private static double plausibility(long[] s, int kind) {
        long len = (s[1] - s[0]) / 1000;
        long ideal = kind == INTRO ? 75 : 60;
        return 100 - Math.min(90, Math.abs(len - ideal));
    }

    /* ---------- aprendizado sincronizado ---------- */
    static String seriesKey(String id, int season) {
        return id + "|S" + Math.max(1, season);
    }
    static String episodeKey(String id, int season, int episode) {
        return id + "|" + Math.max(1, season) + "|" + Math.max(1, episode);
    }
    static String kindName(int kind) {
        return kind == RECAP ? "recap" : kind == COMBINED
            ? "combined" : "intro";
    }
    static JSONObject store(String raw) {
        try {
            JSONObject o = raw == null || raw.isEmpty()
                ? new JSONObject() : new JSONObject(raw);
            if (!o.has("series")) o.put("series", new JSONObject());
            if (!o.has("episodes")) o.put("episodes", new JSONObject());
            o.put("v", 2);
            return o;
        } catch (Exception e) {
            try {
                JSONObject o = new JSONObject();
                o.put("v", 2);
                o.put("series", new JSONObject());
                o.put("episodes", new JSONObject());
                return o;
            } catch (Exception ignored) { return new JSONObject(); }
        }
    }
    static long median(JSONArray a) {
        if (a == null || a.length() == 0) return -1;
        List<Long> vals = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) vals.add(a.optLong(i));
        Collections.sort(vals);
        int n = vals.size();
        return n % 2 == 1 ? vals.get(n / 2)
            : (vals.get(n / 2 - 1) + vals.get(n / 2)) / 2;
    }
    /** Segmentos aprendidos: correcao exata do episodio primeiro,
     *  depois mediana da temporada (e da serie inteira de reserva). */
    static List<long[]> learned(JSONObject store, String id, int season,
                                int episode, long durMs) {
        List<long[]> exact = new ArrayList<>(), seasonSegs = new ArrayList<>();
        try {
            JSONObject ep = store.optJSONObject("episodes");
            JSONObject one = ep == null ? null
                : ep.optJSONObject(episodeKey(id, season, episode));
            if (one != null) for (int kind = 0; kind <= 2; kind++) {
                JSONObject s = one.optJSONObject(kindName(kind));
                if (s != null) add(exact, seg(s.optLong("start", -1),
                    s.optLong("end", -1), kind, 4, durMs));
            }
            JSONObject series = store.optJSONObject("series");
            for (String key : new String[]{seriesKey(id, season),
                    id + "|*"}) {
                JSONObject entry = series == null ? null
                    : series.optJSONObject(key);
                if (entry == null) continue;
                for (int kind = 0; kind <= 2; kind++) {
                    if (find(seasonSegs, kind) != null) continue;
                    JSONObject s = entry.optJSONObject(kindName(kind));
                    if (s == null) continue;
                    long end = median(s.optJSONArray("ends"));
                    long start = median(s.optJSONArray("starts"));
                    if (end <= 0) continue;
                    if (start < 0 || start >= end - 4000)
                        start = Math.max(0, end - 90000);
                    add(seasonSegs, seg(start, end, kind, 2, durMs));
                }
                if (!seasonSegs.isEmpty()) break;
            }
        } catch (Exception ignored) {}
        if (!exact.isEmpty()) {
            // Correcao de um tipo nao apaga o outro tipo aprendido.
            for (long[] s : seasonSegs)
                if (find(exact, (int) s[2]) == null) exact.add(s);
            return sorted(exact);
        }
        return sorted(seasonSegs);
    }
    private static void pushSample(JSONArray a, long v) throws Exception {
        long rounded = Math.round(v / 1000.0) * 1000;
        for (int i = 0; i < a.length(); i++)
            if (Math.abs(a.optLong(i) - rounded) < 1500) return;
        a.put(rounded);
        while (a.length() > 12) a.remove(0);
    }
    /**
     * Registra um pulo/correcao. startMs<0 = comeco desconhecido
     * (a pessoa ja estava no meio da abertura): so o fim vira
     * amostra, que e o que decide pra onde o botao pula.
     * exactEpisode grava tambem a correcao daquele episodio.
     */
    static JSONObject learn(JSONObject store, String id, int season,
                            int episode, int kind, long startMs,
                            long endMs, boolean exactEpisode) {
        try {
            if (id == null || id.isEmpty() || endMs <= 10000) return store;
            long now = System.currentTimeMillis();
            JSONObject series = store.optJSONObject("series");
            for (String key : new String[]{seriesKey(id, season),
                    id + "|*"}) {
                JSONObject entry = series.optJSONObject(key);
                if (entry == null) { entry = new JSONObject(); series.put(key, entry); }
                JSONObject s = entry.optJSONObject(kindName(kind));
                if (s == null) { s = new JSONObject(); entry.put(kindName(kind), s); }
                JSONArray starts = s.optJSONArray("starts");
                if (starts == null) { starts = new JSONArray(); s.put("starts", starts); }
                JSONArray ends = s.optJSONArray("ends");
                if (ends == null) { ends = new JSONArray(); s.put("ends", ends); }
                if (startMs >= 0 && startMs < endMs - 4000)
                    pushSample(starts, startMs);
                pushSample(ends, endMs);
                s.put("n", Math.max(s.optInt("n", 0) + 1, ends.length()));
                s.put("updatedAt", now);
            }
            if (exactEpisode) {
                JSONObject eps = store.optJSONObject("episodes");
                String key = episodeKey(id, season, episode);
                JSONObject one = eps.optJSONObject(key);
                if (one == null) { one = new JSONObject(); eps.put(key, one); }
                JSONObject s = new JSONObject();
                s.put("start", startMs >= 0 ? startMs : Math.max(0, endMs - 90000));
                s.put("end", endMs);
                s.put("updatedAt", now);
                one.put(kindName(kind), s);
                // Nao deixa o mapa crescer sem fim na conta.
                while (eps.length() > 300) {
                    Iterator<String> it = eps.keys();
                    if (!it.hasNext()) break;
                    eps.remove(it.next());
                }
            }
        } catch (Exception ignored) {}
        return store;
    }
    /** Mescla dois aprendizados (sync): amostras unem, correcao
     *  mais recente do episodio vence. Mesmo algoritmo no PC. */
    static JSONObject mergeStores(JSONObject a, JSONObject b) {
        JSONObject out = store(null);
        try {
            for (JSONObject src : new JSONObject[]{a, b}) {
                if (src == null) continue;
                JSONObject series = src.optJSONObject("series");
                if (series != null) {
                    Iterator<String> keys = series.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        JSONObject entry = series.optJSONObject(key);
                        if (entry == null) continue;
                        JSONObject dst = out.optJSONObject("series")
                            .optJSONObject(key);
                        if (dst == null) {
                            dst = new JSONObject();
                            out.optJSONObject("series").put(key, dst);
                        }
                        for (int kind = 0; kind <= 2; kind++) {
                            JSONObject s = entry.optJSONObject(kindName(kind));
                            if (s == null) continue;
                            JSONObject d = dst.optJSONObject(kindName(kind));
                            if (d == null) {
                                d = new JSONObject();
                                d.put("starts", new JSONArray());
                                d.put("ends", new JSONArray());
                                dst.put(kindName(kind), d);
                            }
                            JSONArray starts = s.optJSONArray("starts");
                            if (starts != null) for (int i = 0; i < starts.length(); i++)
                                pushSample(d.optJSONArray("starts"), starts.optLong(i));
                            JSONArray ends = s.optJSONArray("ends");
                            if (ends != null) for (int i = 0; i < ends.length(); i++)
                                pushSample(d.optJSONArray("ends"), ends.optLong(i));
                            d.put("n", Math.max(d.optInt("n", 0), s.optInt("n", 0)));
                            d.put("updatedAt", Math.max(
                                d.optLong("updatedAt", 0),
                                s.optLong("updatedAt", 0)));
                        }
                    }
                }
                JSONObject eps = src.optJSONObject("episodes");
                if (eps != null) {
                    Iterator<String> keys = eps.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        JSONObject one = eps.optJSONObject(key);
                        if (one == null) continue;
                        JSONObject dst = out.optJSONObject("episodes")
                            .optJSONObject(key);
                        if (dst == null) {
                            dst = new JSONObject();
                            out.optJSONObject("episodes").put(key, dst);
                        }
                        for (int kind = 0; kind <= 2; kind++) {
                            JSONObject s = one.optJSONObject(kindName(kind));
                            if (s == null) continue;
                            JSONObject d = dst.optJSONObject(kindName(kind));
                            if (d == null || s.optLong("updatedAt", 0)
                                    >= d.optLong("updatedAt", 0))
                                dst.put(kindName(kind), new JSONObject(s.toString()));
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }
    static String label(int kind) {
        return kind == RECAP ? "Pular resumo" : "Pular abertura";
    }
}
