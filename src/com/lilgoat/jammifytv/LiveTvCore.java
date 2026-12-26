package com.lilgoat.jammifytv;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Nucleo puro da TV ao vivo (25/12/2026): o mesmo canal vindo
 * de varias fontes (iptv-org, Samsung, LG, Pluto, Mais canais,
 * M3U da pessoa, addon) aparece UMA vez na grade, com as outras
 * copias guardadas como fontes reservas testadas em ordem ao
 * apertar. Tambem monta o destaque variado (emissoras, noticias,
 * esportes, filmes, infantil, musica, variedades) sem repetir
 * card e sem ser so Globo. Sem rede, sem Android: testavel.
 */
final class LiveTvCore {
    private LiveTvCore() {}

    private static final Pattern MARKS =
        Pattern.compile("\\p{M}");
    private static final Pattern BRACKETS =
        Pattern.compile("\\[[^]]*]");
    private static final Pattern QUALITY_PAREN =
        Pattern.compile(
            "\\((br|brasil|brazil|\\d{3,4}p|hd|fhd|uhd|4k|sd)\\)");
    private static final Pattern SUBSTITUTE =
        Pattern.compile("\\(substituto[^)]*\\)");
    private static final Pattern NON_ALNUM =
        Pattern.compile("[^a-z0-9]+");
    private static final Pattern NUMBER_PREFIX =
        Pattern.compile("^\\d{3,5} ");

    static String norm(String s) {
        String x = MARKS.matcher(Normalizer.normalize(
            s == null ? "" : s, Normalizer.Form.NFD))
            .replaceAll("");
        return x.toLowerCase(Locale.ROOT).trim();
    }

    // Apelidos do MESMO canal com nomes diferentes entre fontes.
    // Conservador: regional diferente continua canal diferente
    // (Globo Mirante nao vira Globo), so grafia/qualidade some.
    private static final Map<String, String> ALIAS =
        new HashMap<>();
    static {
        ALIAS.put("tv globo brasilia", "globo");
        ALIAS.put("globo hd", "globo");
        ALIAS.put("rede globo", "globo");
        ALIAS.put("record tv", "record");
        ALIAS.put("tv record", "record");
        ALIAS.put("rede record", "record");
        ALIAS.put("sbt tv", "sbt");
        ALIAS.put("rede sbt", "sbt");
        ALIAS.put("band tv", "band");
        ALIAS.put("rede bandeirantes", "band");
        ALIAS.put("tv bandeirantes", "band");
        ALIAS.put("rede tv", "redetv");
        ALIAS.put("tv cultura", "cultura");
        ALIAS.put("cnn brazil", "cnn brasil");
        ALIAS.put("cnn brasil hd", "cnn brasil");
        ALIAS.put("band news", "bandnews");
        ALIAS.put("band sports", "bandsports");
        ALIAS.put("sport tv", "sportv");
        ALIAS.put("espn brasil", "espn");
        ALIAS.put("cartoon network brasil", "cartoon network");
        ALIAS.put("discovery kids brasil", "discovery kids");
        ALIAS.put("mtv brasil", "mtv");
    }

    /** Chave do canal: nome sem qualidade/regiao/grafia. */
    static String channelKey(String title) {
        String x = norm(title);
        x = BRACKETS.matcher(x).replaceAll(" ");
        x = QUALITY_PAREN.matcher(x).replaceAll(" ");
        x = SUBSTITUTE.matcher(x).replaceAll(" ");
        x = NON_ALNUM.matcher(x).replaceAll(" ").trim();
        x = NUMBER_PREFIX.matcher(x).replaceAll(""); // numero Samsung/LG
        // Sufixos de qualidade/transmissao nao sao outro canal.
        boolean changed = true;
        while (changed) {
            changed = false;
            for (String suf : new String[]{" hd", " fhd", " uhd",
                    " 4k", " sd", " ao vivo", " live", " brasil",
                    " brazil", " br"}) {
                if (x.endsWith(suf) && x.length() > suf.length() + 2) {
                    // "TV Brasil"/"CNN Brasil" sao o nome, nao sufixo.
                    if ((suf.equals(" brasil") || suf.equals(" brazil"))
                            && (x.equals("tv brasil")
                                || x.equals("cnn brasil")
                                || x.equals("cnn brazil")))
                        continue;
                    x = x.substring(0, x.length() - suf.length())
                        .trim();
                    changed = true;
                }
            }
        }
        String alias = ALIAS.get(x);
        return alias != null ? alias : x;
    }

    /**
     * Ordem de tentativa das fontes do mesmo canal: fonte mais
     * confiavel primeiro, https antes de http, HLS antes do
     * resto. dead=1 empurra pro fim (so entra se nada mais).
     */
    static int sourceRank(String sourceLabel, String kind2,
            String url, boolean dead) {
        String s = norm(sourceLabel);
        int rank;
        if (s.startsWith("samsung")) rank = 0;
        else if (s.startsWith("lg channels")) rank = 10;
        else if (s.startsWith("pluto")) rank = 20;
        else if (s.startsWith("minha lista")) rank = 30;
        else if ("addon-tv".equals(kind2)) rank = 40;
        else if (s.startsWith("mais canais")) rank = 50;
        else if (s.contains("iptv-org")) rank = 60;
        else rank = 70;
        String u = url == null ? "" : url.toLowerCase(Locale.ROOT);
        if (u.startsWith("http://")) rank += 5;
        if (!u.contains(".m3u8") && u.startsWith("http")) rank += 2;
        if (dead) rank += 1000;
        return rank;
    }

    /** Saude conhecida da fonte na varredura (25/12). */
    static int healthRank(String result) {
        if (result == null) return 1;
        if (result.equals("ok") || result.equals("ok-direct"))
            return 0;
        if (result.equals("http-404") || result.equals("http-410")
                || result.equals("empty") || result.equals("not-hls"))
            return 3; // morto confirmado: retirar
        if (result.equals("http-403") || result.equals("http-400"))
            return 2; // trava de regiao/host: reserva, nao retirar
        return 1; // timeout/rede daqui nao prova canal morto no BR
    }

    static boolean confirmedDead(String first, String second) {
        return healthRank(first) == 3 && healthRank(second) == 3;
    }

    // ---- Destaque variado ----
    // Baldes em ordem de mistura: um de cada por rodada, entao o
    // topo nao vira so emissora nem so Globo. Dentro do balde,
    // os mais usados do Brasil primeiro; depois quem tiver na
    // grade naquela categoria.
    static final String[][] DESTAQUE_BUCKETS = {
        {"emissoras", "globo", "sbt", "record", "band", "redetv",
            "cultura", "tv brasil", "gazeta"},
        {"noticias", "globonews", "cnn brasil", "bandnews",
            "jovem pan news", "record news", "jovem pan", "cnn"},
        {"esportes", "sportv", "espn", "bandsports", "cazetv",
            "premiere", "sportv 2", "espn 2", "fox sports"},
        {"filmes", "telecine premium", "megapix", "tnt", "space",
            "studio universal", "sony movies", "warner channel",
            "axn", "telecine fun", "cinemax", "hbo"},
        {"infantil", "cartoon network", "discovery kids",
            "disney channel", "nickelodeon", "gloob",
            "tv ra tim bum", "boomerang", "disney jr"},
        {"musica", "mtv", "music box brazil", "mix tv", "vh1",
            "bis", "mtv live"},
        {"variedades", "gnt", "multishow", "discovery channel",
            "history", "national geographic", "animal planet",
            "hgtv", "food network", "discovery"},
    };

    static String bucketOf(String title, String group) {
        return bucketOf(title, group, channelKey(title));
    }

    private static String bucketOf(String title, String group,
            String key) {
        // Categoria forte da lista manda (SBT Kids e infantil,
        // nao emissora); nome conhecido decide o resto.
        String g = norm(group);
        if (g.contains("infantil") || g.contains("kids")
                || g.contains("animac") || g.contains("familia"))
            return "infantil";
        if (g.contains("esport") || g.contains("sport"))
            return "esportes";
        if (g.contains("notic") || g.contains("news"))
            return "noticias";
        if (g.contains("music")) return "musica";
        if (g.contains("filme") || g.contains("movie")
                || g.contains("serie"))
            return "filmes";
        for (String[] bucket : DESTAQUE_BUCKETS)
            for (int i = 1; i < bucket.length; i++)
                if (key.equals(bucket[i])
                        || key.startsWith(bucket[i] + " "))
                    return bucket[0];
        if (g.contains("geral") || g.contains("general"))
            return "emissoras";
        return "variedades";
    }

    private static int preferredRank(String bucket, String key) {
        for (String[] b : DESTAQUE_BUCKETS) {
            if (!b[0].equals(bucket)) continue;
            for (int i = 1; i < b.length; i++)
                if (key.equals(b[i])) return i;
            for (int i = 1; i < b.length; i++)
                if (key.startsWith(b[i] + " ")) return 50 + i;
            return 100;
        }
        return 100;
    }

    /**
     * Indices do destaque: mistura os baldes em rodadas, sem
     * repetir canal (chave) e sem os excluidos (favoritos e
     * "Seus canais" ja tem fileira propria). rows = {titulo,
     * grupo} na ordem da grade.
     */
    static List<Integer> destaqueIndices(List<String[]> rows,
            int cap, Set<String> excludeKeys) {
        List<Integer> out = new ArrayList<>();
        if (rows == null || cap <= 0) return out;
        Set<String> excluded = excludeKeys == null
            ? new HashSet<String>() : excludeKeys;
        Map<String, List<Integer>> byBucket =
            new LinkedHashMap<>();
        for (String[] b : DESTAQUE_BUCKETS)
            byBucket.put(b[0], new ArrayList<Integer>());
        Set<String> seen = new HashSet<>();
        // Chave/rank uma vez por canal. Antes o comparador
        // recalculava channelKey (regex) a cada comparacao
        // na thread principal e gerava ANR no projetor.
        Map<Integer, String> keys = new HashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            String key = channelKey(rows.get(i)[0]);
            if (key.isEmpty() || excluded.contains(key)
                    || !seen.add(key))
                continue;
            keys.put(i, key);
            byBucket.get(bucketOf(rows.get(i)[0], rows.get(i)[1],
                key)).add(i);
        }
        for (Map.Entry<String, List<Integer>> e
                : byBucket.entrySet()) {
            final String bucket = e.getKey();
            Map<Integer, Integer> ranks = new HashMap<>();
            for (int idx : e.getValue())
                ranks.put(idx, preferredRank(bucket, keys.get(idx)));
            e.getValue().sort((a, b) -> {
                int d = ranks.get(a) - ranks.get(b);
                return d != 0 ? d : a - b;
            });
        }
        boolean progressed = true;
        while (out.size() < cap && progressed) {
            progressed = false;
            for (List<Integer> bucket : byBucket.values()) {
                if (out.size() >= cap) break;
                if (!bucket.isEmpty()) {
                    out.add(bucket.remove(0));
                    progressed = true;
                }
            }
        }
        return out;
    }
}
