package com.lilgoat.jammifytv;

import java.text.Normalizer;
import java.util.Locale;

/** Logica pura da busca de album pelo nome (sem Android).
 * Apostrofo nao separa palavra: Man's/Man’s/Mans sao o
 * mesmo titulo. Entre homonimos, album antes de single,
 * ordem da fonte (popularidade do YTM), artista/faixas do
 * album presentes nas musicas achadas e ano como desempate. */
final class AlbumSearchCore {
    private AlbumSearchCore() {}

    static String titleKey(String value) {
        String s = value == null ? "" : value.toLowerCase(Locale.ROOT);
        s = Normalizer.normalize(s, Normalizer.Form.NFD)
            .replaceAll("[\\u0300-\\u036f]", "")
            .replaceAll("['’ʼ`]", "")
            .replace("&", " and ")
            .replaceAll("[^a-z0-9 ]", " ")
            .replaceAll(" +", " ").trim();
        return s;
    }

    static String artistOf(String sub) {
        String[] parts = (sub == null ? "" : sub)
            .split("[·•]");
        for (String raw : parts) {
            String p = raw.trim();
            String k = titleKey(p);
            if (p.isEmpty() || k.equals("album")
                    || k.equals("single") || k.equals("ep")
                    || p.matches("\\d{4}")) continue;
            return p;
        }
        return "";
    }

    static String typeOf(String sub) {
        String first = (sub == null ? "" : sub)
            .split("[·•]")[0];
        String k = titleKey(first);
        if (k.contains("single")) return "single";
        if (k.equals("ep") || k.contains(" ep")) return "ep";
        return "album";
    }

    static int yearOf(String sub) {
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("\\b(19|20)\\d{2}\\b")
            .matcher(sub == null ? "" : sub);
        return m.find() ? Integer.parseInt(m.group()) : 0;
    }

    static double score(String title, String sub, String query,
                        int index, int artistSongs,
                        int albumSongs, long plays) {
        String q = titleKey(query);
        String t = titleKey(title);
        String artist = titleKey(artistOf(sub));
        double score = 0;
        if (!t.isEmpty() && t.equals(q)) score += 1000;
        else if (!t.isEmpty() && !q.isEmpty()
                && t.startsWith(q + " ")) score += 720;
        else if (!t.isEmpty() && !q.isEmpty()
                && q.startsWith(t + " ")) score += 680;
        else if (!t.isEmpty() && !q.isEmpty()
                && t.contains(q)) score += 560;
        else {
            String[] words = q.split(" ");
            int total = 0, hits = 0;
            for (String w : words) {
                if (w.length() <= 2) continue;
                total++;
                if (t.contains(w)) hits++;
            }
            if (total > 0) score += hits * 240.0 / total;
        }
        if (!artist.isEmpty()
                && ((t + " " + artist).equals(q)
                    || (artist + " " + t).equals(q)))
            score += 220;
        else if (!artist.isEmpty() && artist.equals(q))
            score += 120;
        if (score >= 560) {
            String type = typeOf(sub);
            score += type.equals("album") ? 90
                : type.equals("ep") ? 45 : 0;
        }
        score += Math.max(0, 140 - index * 7);
        int year = yearOf(sub);
        if (year >= 2000) score += Math.min(30, year - 2000);
        score += Math.min(90, artistSongs * 18);
        score += Math.min(120, albumSongs * 40);
        if (plays > 0)
            score += Math.min(60, Math.log10(plays + 1) * 10);
        return score;
    }

    static boolean exact(String title, String sub, String query) {
        String q = titleKey(query);
        String t = titleKey(title);
        String artist = titleKey(artistOf(sub));
        return !q.isEmpty() && (t.equals(q)
            || (t + " " + artist).equals(q)
            || (artist + " " + t).equals(q));
    }
}
