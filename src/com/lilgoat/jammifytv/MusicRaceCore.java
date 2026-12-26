package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Nucleo puro (sem Android) da corrida de fontes de musica:
 * vencedor util primeiro, qualidade progressiva depois.
 *
 * Nada aqui conhece faixa, titulo, endereco ou conta: saude e
 * metricas vivem so por familia de fonte/client + classe de
 * rede, com tempos em ms. Implementacao propria, inspirada no
 * comportamento (tocar cedo, melhorar depois), sem codigo de
 * terceiros.
 */
final class MusicRaceCore {
    private MusicRaceCore() {}

    // ---------- familia e qualidade ----------

    /** "pot2/IOS/251" -> "pot2/IOS"; "invidious-proxy/140" ->
     *  "invidious-proxy"; "jiosaavn" -> "jiosaavn". */
    static String familyOf(String label) {
        if (label == null || label.isEmpty()) return "desconhecida";
        String s = label.trim();
        int slash = s.lastIndexOf('/');
        if (slash > 0 && isDigits(s.substring(slash + 1)))
            s = s.substring(0, slash);
        return sanitizeKey(s);
    }

    private static boolean isDigits(String s) {
        if (s.isEmpty()) return false;
        for (int i = 0; i < s.length(); i++)
            if (!Character.isDigit(s.charAt(i))) return false;
        return true;
    }

    /** So [a-z0-9/_-]: chave de saude/metrica nunca carrega
     *  endereco, id de faixa ou texto livre. */
    static String sanitizeKey(String s) {
        if (s == null) return "desconhecida";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length() && b.length() < 48; i++) {
            char c = Character.toLowerCase(s.charAt(i));
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '/' || c == '_' || c == '-')
                b.append(c);
        }
        return b.length() == 0 ? "desconhecida" : b.toString();
    }

    static int itagOf(String label) {
        if (label == null) return -1;
        int slash = label.lastIndexOf('/');
        if (slash < 0) return -1;
        String tail = label.substring(slash + 1);
        if (!isDigits(tail)) return -1;
        try { return Integer.parseInt(tail); }
        catch (Exception e) { return -1; }
    }

    /** Qualidade nominal em kbps. Bitrate real do formato
     *  manda quando conhecido; senao o itag/fonte conhecida.
     *  Desconhecida = 128 (util, sem prometer alta). */
    static int qualityKbps(String label, int explicitKbps) {
        if (explicitKbps > 0) return explicitKbps;
        String fam = familyOf(label);
        if (fam.equals("offline") || fam.equals("cache-local"))
            return 512;
        if (fam.equals("jiosaavn")) return 320; // stream _320
        switch (itagOf(label)) {
            case 251: return 160; // Opus
            case 140: return 128; // AAC
            case 250: return 70;
            case 249: return 50;
            case 139: return 48;
            default: return 128;
        }
    }

    /** Grupo de origem p/ troca de qualidade: so troca dentro
     *  do mesmo grupo (mesma gravacao/montagem). Trocar de
     *  servico no meio pode deslocar intro/tempo da faixa. */
    static String originGroup(String label) {
        String fam = familyOf(label);
        if (fam.startsWith("invidious") || fam.startsWith("vision")
                || fam.startsWith("pot") || fam.startsWith("local"))
            return "yt";
        return fam;
    }

    /** Piso do vencedor imediato. Abaixo dele o candidato fica
     *  provisorio por uma graca curta esperando algo melhor;
     *  se nada vier, toca ele mesmo (util > perfeito). */
    static int winnerFloorKbps(int audioPref, boolean weak) {
        if (weak || audioPref == 1) return 48;
        if (audioPref == 2) return 128;
        return 96;
    }

    /** Subir de qualidade vale a troca? Rede fraca/medida e
     *  preferencia economica nunca sobem (gastaria dados e
     *  arriscaria travar); margem minima evita troca a toa. */
    static boolean betterThan(String curLabel, int curKbps,
            String newLabel, int newKbps,
            int audioPref, boolean weak, boolean metered) {
        if (weak || metered || audioPref == 1) return false;
        if (!originGroup(curLabel).equals(originGroup(newLabel)))
            return false;
        if (curKbps >= 512) return false; // ja local
        return newKbps - curKbps >= 24;
    }

    /** Qualidade alvo: alcancou, perdedores podem parar. */
    static int targetKbps(int audioPref, boolean weak) {
        if (weak || audioPref == 1) return 128;
        return 160;
    }

    // ---------- saude adaptativa com decaimento ----------

    /**
     * Saude por "familia|rede": sucesso e latencia em EWMA,
     * decaindo pra um prior neutro com meia-vida de 6h. Client
     * que falhou ha pouco entra atrasado na corrida; client
     * bom e rapido entra na frente e dispensa sonda. Sem
     * amostra = exploracao (entra normal, com sonda).
     */
    static final class Health {
        static final double PRIOR_OK = 0.55;
        static final double PRIOR_LAT_MS = 2500;
        static final long HALF_LIFE_MS = 6L * 60 * 60 * 1000;
        private static final double ALPHA = 0.35;

        static final class Entry {
            double ok = PRIOR_OK;
            double latMs = PRIOR_LAT_MS;
            long updatedAt = 0;
            int samples = 0;
        }

        final Map<String, Entry> map = new HashMap<>();

        private static double decayWeight(long updatedAt, long now) {
            if (updatedAt <= 0 || now <= updatedAt) return 1;
            double halves = (now - updatedAt) / (double) HALF_LIFE_MS;
            return Math.pow(0.5, halves);
        }

        synchronized void record(String key, boolean ok,
                long latencyMs, long now) {
            String k = sanitizeKey(key);
            Entry e = map.get(k);
            if (e == null) { e = new Entry(); map.put(k, e); }
            double w = decayWeight(e.updatedAt, now);
            e.ok = PRIOR_OK + (e.ok - PRIOR_OK) * w;
            e.latMs = PRIOR_LAT_MS + (e.latMs - PRIOR_LAT_MS) * w;
            e.ok += ALPHA * ((ok ? 1 : 0) - e.ok);
            if (latencyMs > 0) {
                double lat = Math.min(30000, latencyMs);
                e.latMs += ALPHA * (lat - e.latMs);
            }
            e.updatedAt = now;
            e.samples++;
            if (map.size() > 64) prune(now);
        }

        private void prune(long now) {
            List<String> drop = new ArrayList<>();
            for (Map.Entry<String, Entry> en : map.entrySet())
                if (now - en.getValue().updatedAt > 7L * 24 * 3600 * 1000)
                    drop.add(en.getKey());
            for (String k : drop) map.remove(k);
        }

        synchronized Entry entry(String key) {
            return map.get(sanitizeKey(key));
        }

        synchronized double okEff(String key, long now) {
            Entry e = entry(key);
            if (e == null || e.samples == 0) return PRIOR_OK;
            double w = decayWeight(e.updatedAt, now);
            return PRIOR_OK + (e.ok - PRIOR_OK) * w;
        }

        synchronized double latEff(String key, long now) {
            Entry e = entry(key);
            if (e == null || e.samples == 0) return PRIOR_LAT_MS;
            double w = decayWeight(e.updatedAt, now);
            return PRIOR_LAT_MS + (e.latMs - PRIOR_LAT_MS) * w;
        }

        synchronized int samples(String key) {
            Entry e = entry(key);
            return e == null ? 0 : e.samples;
        }

        /** Maior = entra antes. Sucesso manda; latencia pesa
         *  ate ~40 pontos. */
        synchronized double score(String key, long now) {
            return okEff(key, now) * 100
                    - Math.min(40, latEff(key, now) / 150.0);
        }

        /** Atraso de largada na corrida. Ruim recente espera;
         *  se ninguem entregar, ele ainda corre. */
        synchronized long staggerMs(String key, long now) {
            Entry e = entry(key);
            if (e == null || e.samples == 0) return 0;
            double ok = okEff(key, now);
            boolean recent = now - e.updatedAt < 30L * 60 * 1000;
            if (ok < 0.25 && recent) return 1500;
            if (ok < 0.45) return 600;
            if (latEff(key, now) > 6000) return 400;
            return 0;
        }

        /** Sonda so onde ela decide: familia provada boa e
         *  recente toca direto (o player valida no GET por
         *  faixa); desconhecida/ruim sonda uma vez. */
        synchronized boolean probeNeeded(String key, long now) {
            Entry e = entry(key);
            if (e == null || e.samples < 2) return true;
            return !(okEff(key, now) >= 0.7
                    && now - e.updatedAt < 60L * 60 * 1000);
        }

        synchronized String serialize() {
            StringBuilder b = new StringBuilder();
            List<String> keys = new ArrayList<>(map.keySet());
            Collections.sort(keys);
            for (String k : keys) {
                Entry e = map.get(k);
                if (b.length() > 0) b.append('|');
                b.append(k).append(';')
                 .append(Math.round(e.ok * 1000)).append(';')
                 .append(Math.round(e.latMs)).append(';')
                 .append(e.updatedAt).append(';')
                 .append(e.samples);
            }
            return b.toString();
        }

        static Health parse(String raw) {
            Health h = new Health();
            if (raw == null || raw.isEmpty()) return h;
            for (String part : raw.split("\\|")) {
                String[] f = part.split(";");
                if (f.length != 5) continue;
                try {
                    Entry e = new Entry();
                    e.ok = Math.max(0, Math.min(1,
                            Long.parseLong(f[1]) / 1000.0));
                    e.latMs = Math.max(0, Long.parseLong(f[2]));
                    e.updatedAt = Long.parseLong(f[3]);
                    e.samples = Math.max(0,
                            Integer.parseInt(f[4]));
                    h.map.put(sanitizeKey(f[0]), e);
                } catch (Exception ignored) {}
            }
            return h;
        }
    }

    // ---------- metricas sem dado pessoal ----------

    /** Agregado evento|familia|rede -> contagem/media/max.
     *  A API nem recebe faixa/endereco/conta: nao ha o que
     *  vazar no log. */
    static final class Metrics {
        static final class Agg {
            long count = 0, sumMs = 0, maxMs = 0;
        }
        final Map<String, Agg> map = new HashMap<>();

        synchronized void record(String event, String label,
                String netClass, long ms) {
            String k = sanitizeKey(event) + "|"
                    + familyOf(label) + "|"
                    + sanitizeKey(netClass);
            Agg a = map.get(k);
            if (a == null) { a = new Agg(); map.put(k, a); }
            a.count++;
            if (ms >= 0) {
                a.sumMs += ms;
                if (ms > a.maxMs) a.maxMs = ms;
            }
            if (map.size() > 128) map.clear();
        }

        synchronized String line(String event, String label,
                String netClass, long ms) {
            record(event, label, netClass, ms);
            return "musica-metrica evento=" + sanitizeKey(event)
                    + " fonte=" + familyOf(label)
                    + " rede=" + sanitizeKey(netClass)
                    + " ms=" + Math.max(0, ms);
        }

        synchronized List<String> snapshot() {
            List<String> keys = new ArrayList<>(map.keySet());
            Collections.sort(keys);
            List<String> out = new ArrayList<>();
            for (String k : keys) {
                Agg a = map.get(k);
                out.add(k + " n=" + a.count + " media="
                        + (a.count == 0 ? 0 : a.sumMs / a.count)
                        + " max=" + a.maxMs);
            }
            return out;
        }
    }

    // ---------- decisao da corrida ----------

    enum Decision {
        IGNORE,          // nao muda nada (fallback guardado)
        HOLD_PROVISIONAL,// util mas abaixo do piso: graca curta
        WINNER,          // primeiro util: toca ja
        UPGRADE,         // melhor que o vencedor: trocar 1 vez
        EXPIRED          // prazo duro sem vencedor
    }

    /**
     * Maquina de decisao alimentada conforme os resolvers
     * entregam candidatos validados. Tempos injetados (testavel
     * sem relogio real). Uma troca de qualidade por corrida:
     * sem ping-pong entre fontes.
     */
    static final class Race {
        final long startedAt;
        final int audioPref;
        final boolean weak, metered;
        boolean wantUpgrade; // play pode entrar numa corrida
        // que comecou como pre-carga e pedir a busca de
        // qualidade melhor no meio dela
        final long graceMs, hardDeadlineMs, upgradeWindowMs;

        String winnerLabel = "";
        int winnerKbps = 0;
        long winnerAt = 0;
        String provisionalLabel = "";
        int provisionalKbps = 0;
        long provisionalAt = 0;
        boolean upgraded = false;
        boolean finished = false;

        Race(long startedAt, int audioPref, boolean weak,
                boolean metered, boolean wantUpgrade) {
            this.startedAt = startedAt;
            this.audioPref = audioPref;
            this.weak = weak;
            this.metered = metered;
            this.wantUpgrade = wantUpgrade;
            this.graceMs = 600;
            this.hardDeadlineMs = 9000;
            this.upgradeWindowMs = 20000;
        }

        /** Corrida que ja nasce tocando (otimista/cache): o
         *  vencedor e conhecido, so procura qualidade melhor. */
        void seedWinner(String label, int kbps, long now) {
            winnerLabel = label;
            winnerKbps = kbps;
            winnerAt = now;
        }

        boolean hasWinner() { return winnerAt > 0; }

        boolean targetReached() {
            return hasWinner()
                    && winnerKbps >= targetKbps(audioPref, weak);
        }

        synchronized Decision offer(String label, int kbps,
                long now) {
            if (finished || label == null) return Decision.IGNORE;
            if (!hasWinner()) {
                if (now - startedAt > hardDeadlineMs)
                    return Decision.IGNORE;
                if (kbps >= winnerFloorKbps(audioPref, weak)) {
                    seedWinner(label, kbps, now);
                    return Decision.WINNER;
                }
                if (provisionalAt == 0
                        || kbps > provisionalKbps) {
                    provisionalLabel = label;
                    provisionalKbps = kbps;
                    if (provisionalAt == 0) provisionalAt = now;
                }
                return Decision.HOLD_PROVISIONAL;
            }
            if (!wantUpgrade || upgraded) return Decision.IGNORE;
            if (now - winnerAt > upgradeWindowMs)
                return Decision.IGNORE;
            if (betterThan(winnerLabel, winnerKbps,
                    label, kbps, audioPref, weak, metered)) {
                winnerLabel = label;
                winnerKbps = kbps;
                upgraded = true;
                return Decision.UPGRADE;
            }
            return Decision.IGNORE;
        }

        /** Relogio da corrida: promove provisorio apos a graca
         *  (ou quando todos terminaram) e expira sem vencedor. */
        synchronized Decision poll(long now, boolean allDone) {
            if (finished || hasWinner()) return Decision.IGNORE;
            if (provisionalAt > 0
                    && (allDone
                        || now - provisionalAt >= graceMs
                        || now - startedAt >= hardDeadlineMs)) {
                seedWinner(provisionalLabel, provisionalKbps, now);
                return Decision.WINNER;
            }
            if (allDone || now - startedAt >= hardDeadlineMs)
                return Decision.EXPIRED;
            return Decision.IGNORE;
        }

        /** Pode encerrar e cancelar perdedores? */
        synchronized boolean shouldFinish(long now,
                boolean allDone) {
            if (finished) return true;
            if (allDone) return true;
            // Sem vencedor no prazo duro: encerra e entrega o
            // melhor esforco ja, em vez de segurar o play por
            // mais 8s esperando perdedor que nao vai tocar.
            if (!hasWinner())
                return now - startedAt >= hardDeadlineMs;
            if (targetReached()) return true;
            if (hasWinner() && !wantUpgrade
                    && now - winnerAt >= 1500) return true;
            if (hasWinner() && wantUpgrade
                    && (upgraded
                        || now - winnerAt > upgradeWindowMs))
                return true;
            return now - startedAt >= hardDeadlineMs + 8000;
        }
    }

    // ---------- plano de troca sem reiniciar ----------

    static final class SwapPlan {
        final boolean allowed;
        final long startPosMs;
        SwapPlan(boolean allowed, long startPosMs) {
            this.allowed = allowed;
            this.startPosMs = startPosMs;
        }
    }

    /**
     * Troca de qualidade so com a faixa estavel tocando:
     * posicao preservada, estado (tocando) preservado, nada de
     * trocar em clipe/crossfade, perto do fim ou antes do
     * primeiro audio assentar. Pausado nao troca (a proxima
     * resolucao ja pega a melhor; e seguidor Connect pausado
     * nunca e mexido).
     */
    static SwapPlan swapPlan(long posMs, long durationMs,
            long bufferedMs, boolean playWhenReady,
            boolean isPlaying, boolean clipActive,
            boolean crossfading) {
        if (!playWhenReady || !isPlaying || clipActive
                || crossfading)
            return new SwapPlan(false, posMs);
        if (posMs <= 3000) return new SwapPlan(false, posMs);
        if (durationMs > 0 && durationMs - posMs < 20000)
            return new SwapPlan(false, posMs);
        if (bufferedMs > 0 && bufferedMs - posMs < 3000)
            return new SwapPlan(false, posMs);
        return new SwapPlan(true, posMs);
    }
}
