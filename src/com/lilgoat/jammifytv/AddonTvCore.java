package com.lilgoat.jammifytv;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Contrato puro dos catalogos de TV de addons Stremio. */
final class AddonTvCore {
    private AddonTvCore() {}

    static boolean isTvType(String type) {
        return "tv".equals(type) || "channel".equals(type);
    }

    static String enc(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value,
                "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            return value == null ? "" : value;
        }
    }

    static String catalogUrl(String base, String type, String id,
            Map<String, String> extras) {
        StringBuilder out = new StringBuilder();
        out.append(base == null ? "" : base.replaceAll("/+$", ""));
        out.append("/catalog/").append(enc(type)).append('/')
            .append(enc(id));
        if (extras != null && !extras.isEmpty()) {
            out.append('/');
            boolean first = true;
            for (Map.Entry<String, String> e : extras.entrySet()) {
                if (e.getKey() == null || e.getKey().isEmpty()
                        || e.getValue() == null) continue;
                if (!first) out.append('&');
                first = false;
                out.append(enc(e.getKey())).append('=')
                    .append(enc(e.getValue()));
            }
        }
        return out.append(".json").toString();
    }

    static Map<String, String> extras(String... pairs) {
        Map<String, String> out = new LinkedHashMap<>();
        if (pairs != null) for (int i = 0; i + 1 < pairs.length; i += 2)
            if (pairs[i] != null && pairs[i + 1] != null)
                out.put(pairs[i], pairs[i + 1]);
        return out;
    }

    /** Proximo skip, ou -1 quando a pagina encerra a paginacao. */
    static int nextSkip(int skip, int pageSize, int added,
            boolean supportsSkip, int maxItems) {
        if (!supportsSkip || pageSize <= 0 || added <= 0) return -1;
        int next = Math.max(0, skip) + pageSize;
        return next >= Math.max(1, maxItems) ? -1 : next;
    }

    static long parseTime(Object raw) {
        if (raw instanceof Number) {
            long n = ((Number) raw).longValue();
            return n > 100000000000L ? n : n * 1000L;
        }
        String s = raw == null ? "" : String.valueOf(raw).trim();
        if (s.matches("\\d{10,13}")) {
            try {
                long n = Long.parseLong(s);
                return n > 100000000000L ? n : n * 1000L;
            } catch (Exception ignored) { return 0; }
        }
        String[] patterns = {
            "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
            "yyyy-MM-dd'T'HH:mm:ssXXX",
            "yyyy-MM-dd'T'HH:mmXXX",
            "yyyy-MM-dd HH:mm:ssXXX",
            "yyyyMMddHHmmss Z",
            "yyyyMMddHHmm Z"
        };
        for (String pattern : patterns) {
            try {
                java.text.SimpleDateFormat f =
                    new java.text.SimpleDateFormat(pattern, Locale.ROOT);
                f.setLenient(false);
                return f.parse(s).getTime();
            } catch (Exception ignored) {}
        }
        return 0;
    }

    /** HLS direto primeiro; externo/torrent nao vira canal. */
    static int streamRank(String url, String label) {
        String u = (url == null ? "" : url).toLowerCase(Locale.ROOT);
        String x = (label == null ? "" : label).toLowerCase(Locale.ROOT);
        if (!u.startsWith("http://") && !u.startsWith("https://"))
            return 99;
        int rank = u.contains(".m3u8") ? 0
            : u.contains(".mpd") ? 2 : 4;
        if (x.contains("4k") || x.contains("2160")) rank -= 1;
        else if (x.contains("1080") || x.contains("fhd")) rank -= 1;
        if (x.contains("backup") || x.contains("reserva")) rank += 2;
        return rank;
    }

    static List<String> genreOptions(List<String> raw, int cap) {
        List<String> out = new ArrayList<>();
        if (raw == null) return out;
        for (String value : raw) {
            String v = value == null ? "" : value.trim();
            if (!v.isEmpty() && !out.contains(v)) out.add(v);
            if (out.size() >= Math.max(1, cap)) break;
        }
        return out;
    }
}
