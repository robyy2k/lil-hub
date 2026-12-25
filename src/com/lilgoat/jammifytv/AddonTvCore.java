package com.lilgoat.jammifytv;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Contrato puro dos catalogos/streams de TV de addons Stremio
 * (FrostStream e afins). Sem Android/rede: harness testa direto.
 *
 * O que quebrava canal de addon (v78, "nenhum funciona"):
 * - id com ":" era codificado %3A e parte dos addons nao casa a
 *   rota /stream/{type}/{id}.json com o id codificado;
 * - stream so era pedido com o type do catalogo e o id do meta:
 *   addon que expoe stream em outro type (tv x channel) ou no id
 *   do videos[] do meta nunca devolvia nada;
 * - url relativa ("/proxy/...", "play/...") e externalUrl de
 *   midia eram descartadas, e externalUrl de pagina web entrava
 *   como se fosse video;
 * - HLS sem extensao (proxy) caia no player progressivo, que nao
 *   le playlist; .mpd (DASH) idem, sem lib DASH no app;
 * - falha de resolucao marcava o canal como morto por 7 dias.
 * Aqui ficam as regras puras; MainActivity faz rede/player.
 */
final class AddonTvCore {
    private AddonTvCore() {}

    // Tipo de midia da stream (decide a fonte do player).
    static final int KIND_UNKNOWN = 0; // sem extensao/sinal
    static final int KIND_HLS = 1;
    static final int KIND_DASH = 2;
    static final int KIND_TS = 3;      // MPEG-TS cru (progressivo)
    static final int KIND_PROG = 4;    // mp4/mkv/webm/...
    static final int KIND_WEB = 5;     // pagina, nao e video

    // Estado DRM da stream.
    static final int DRM_NONE = 0;
    static final int DRM_LICENSE = 1;  // tem licenca/chave: tenta
    static final int DRM_BLOCKED = 2;  // protegido sem licenca

    static String normType(String type) {
        return (type == null ? "" : type.trim()
            .toLowerCase(Locale.ROOT)).replaceAll("[\\s_-]+", "");
    }

    static boolean isTvType(String type) {
        String t = normType(type);
        return t.equals("tv") || t.equals("channel")
            || t.equals("channels") || t.equals("live")
            || t.equals("livetv") || t.equals("tvchannels")
            || t.equals("television");
    }

    /** Types pra tentar no /stream e /meta, o do catalogo 1o,
     *  depois os declarados no manifest (resources) e por
     *  fim tv/channel. Caixa original preservada: rota de
     *  addon customizado pode ser sensivel a ela. */
    static List<String> streamTypes(String catalogType,
            List<String> resourceTypes) {
        List<String> out = new ArrayList<>();
        List<String> all = new ArrayList<>();
        all.add(catalogType);
        if (resourceTypes != null) all.addAll(resourceTypes);
        all.add("tv"); all.add("channel");
        for (String raw : all) {
            String t = raw == null ? "" : raw.trim();
            if (!t.isEmpty() && !out.contains(t)) out.add(t);
            if (out.size() >= 6) break;
        }
        return out;
    }

    static List<String> streamTypes(String catalogType) {
        return streamTypes(catalogType, null);
    }

    static String enc(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value,
                "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            return value == null ? "" : value;
        }
    }

    /**
     * Id/type no caminho: ":" fica literal (addon casa a rota
     * com ele; %3A quebrava), "/" e afins codificam. Id que ja
     * veio percent-codificado do catalogo e decodificado antes,
     * pra nao virar %253A.
     */
    static String encId(String value) {
        String id = percentDecode(value == null ? "" : value.trim());
        StringBuilder b = new StringBuilder();
        for (byte by : id.getBytes(
                java.nio.charset.StandardCharsets.UTF_8)) {
            int c = by & 0xff;
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                    || (c >= '0' && c <= '9') || c == ':' || c == '-'
                    || c == '_' || c == '.' || c == '~')
                b.append((char) c);
            else b.append(String.format(Locale.US, "%%%02X", c));
        }
        return b.toString();
    }

    static String percentDecode(String s) {
        if (s == null || s.indexOf('%') < 0) return s == null ? "" : s;
        java.io.ByteArrayOutputStream bytes =
            new java.io.ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '%' && i + 2 < s.length()) {
                int hi = Character.digit(s.charAt(i + 1), 16);
                int lo = Character.digit(s.charAt(i + 2), 16);
                if (hi >= 0 && lo >= 0) {
                    bytes.write(hi * 16 + lo);
                    i += 2;
                    continue;
                }
            }
            for (byte by : String.valueOf(c).getBytes(
                    java.nio.charset.StandardCharsets.UTF_8))
                bytes.write(by);
        }
        return new String(bytes.toByteArray(),
            java.nio.charset.StandardCharsets.UTF_8);
    }

    static String catalogUrl(String base, String type, String id,
            Map<String, String> extras) {
        StringBuilder out = new StringBuilder();
        out.append(base == null ? "" : base.replaceAll("/+$", ""));
        out.append("/catalog/").append(encId(type)).append('/')
            .append(encId(id));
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

    static String streamUrl(String base, String type, String id) {
        return (base == null ? "" : base.replaceAll("/+$", ""))
            + "/stream/" + encId(type) + "/" + encId(id) + ".json";
    }

    static String metaUrl(String base, String type, String id) {
        return (base == null ? "" : base.replaceAll("/+$", ""))
            + "/meta/" + encId(type) + "/" + encId(id) + ".json";
    }

    /**
     * Tentativas de /stream em ordem: id do meta no type do
     * catalogo, ids de videos[] no mesmo type, depois o mesmo
     * nos types alternativos (tv x channel). Sem repetir, com
     * teto pra nao travar o zap esperando addon morto.
     */
    static List<String[]> streamAttempts(String catalogType,
            String id, List<String> videoIds,
            List<String> resourceTypes) {
        List<String[]> out = new ArrayList<>();
        List<String> vids = new ArrayList<>();
        if (videoIds != null) for (String v : videoIds) {
            String x = v == null ? "" : v.trim();
            if (!x.isEmpty() && !x.equals(id) && !vids.contains(x))
                vids.add(x);
            if (vids.size() >= 3) break;
        }
        for (String type : streamTypes(catalogType,
                resourceTypes)) {
            addAttempt(out, type, id);
            for (String v : vids) addAttempt(out, type, v);
            if (out.size() >= 12) break;
        }
        return out.size() > 12 ? out.subList(0, 12) : out;
    }

    static List<String[]> streamAttempts(String catalogType,
            String id, List<String> videoIds) {
        return streamAttempts(catalogType, id, videoIds, null);
    }

    private static void addAttempt(List<String[]> out, String type,
            String id) {
        if (type == null || type.isEmpty()
                || id == null || id.trim().isEmpty()) return;
        for (String[] a : out)
            if (a[0].equals(type) && a[1].equals(id.trim())) return;
        out.add(new String[]{type, id.trim()});
    }

    /**
     * URL da stream/capa contra a base do addon: absoluta fica,
     * "//host/..." ganha o esquema da base, "/proxy/..." vai pra
     * raiz do host e "play/..." resolve dentro do caminho da
     * base (link pessoal com configuracao no caminho nao perde
     * o prefixo). stremio:// vira https://.
     */
    static String resolveUrl(String base, String raw) {
        String r = raw == null ? "" : raw.trim()
            .replaceAll("[\\r\\n\\t]+", "");
        if (r.isEmpty()) return "";
        String low = r.toLowerCase(Locale.ROOT);
        if (low.startsWith("stremio://"))
            r = "https://" + r.substring("stremio://".length());
        else if (low.matches("^[a-z][a-z0-9+.-]*://.*"))
            return CineSourceCore.encodeUrl(r);
        String b = base == null ? "" : base.trim()
            .replaceAll("/+$", "");
        if (b.isEmpty()) return CineSourceCore.encodeUrl(r);
        String scheme = "https";
        int cut = b.indexOf("://");
        if (cut > 0) scheme = b.substring(0, cut)
            .toLowerCase(Locale.ROOT);
        if (r.startsWith("//"))
            return CineSourceCore.encodeUrl(scheme + ":" + r);
        try {
            String enc = CineSourceCore.encodeUrl(r);
            if (r.startsWith("/"))
                return new URI(b + "/").resolve(enc).toString();
            return new URI(b + "/").resolve(enc).toString();
        } catch (Exception e) {
            return CineSourceCore.encodeUrl(
                r.startsWith("/") ? b + r : b + "/" + r);
        }
    }

    /**
     * Tipo de midia pelo caminho/query/rotulo. external=true
     * (externalUrl): sem sinal de midia e pagina web, nao video.
     * url sem extensao e sem sinal fica UNKNOWN: quem chama
     * tenta HLS e depois progressivo (proxy de canal costuma
     * esconder a playlist atras de /play/<id>).
     */
    static int mediaKind(String url, String label, boolean external) {
        String u = url == null ? "" : url.trim()
            .toLowerCase(Locale.ROOT);
        int frag = u.indexOf('#');
        if (frag >= 0) u = u.substring(0, frag);
        String path = u, query = "";
        int q = u.indexOf('?');
        if (q >= 0) {
            path = u.substring(0, q);
            query = u.substring(q + 1);
        }
        String last = path.substring(path.lastIndexOf('/') + 1);
        if (last.endsWith(".m3u8") || last.endsWith(".m3u"))
            return KIND_HLS;
        if (last.endsWith(".mpd")) return KIND_DASH;
        if (last.endsWith(".ts") || last.endsWith(".m2ts")
                || last.endsWith(".mts")) return KIND_TS;
        for (String ext : new String[]{".mp4", ".mkv", ".webm",
                ".mov", ".m4v", ".avi", ".mp3", ".aac", ".flac",
                ".ogg", ".opus"})
            if (last.endsWith(ext)) return KIND_PROG;
        for (String ext : new String[]{".html", ".htm", ".php",
                ".aspx", ".jsp", ".asp"})
            if (last.endsWith(ext)) return KIND_WEB;
        if (query.contains(".m3u8") || query.contains("format=hls")
                || query.contains("type=hls")
                || query.contains("output=hls")
                || query.contains("manifest=hls"))
            return KIND_HLS;
        if (query.contains(".mpd") || query.contains("format=dash")
                || query.contains("type=dash")
                || query.contains("manifest=dash")
                || query.contains("format=mpd"))
            return KIND_DASH;
        for (String seg : path.split("/")) {
            if (seg.equals("hls") || seg.equals("playlist")
                    || seg.startsWith("chunklist")
                    || seg.equals("master.txt")
                    || seg.contains(".m3u8"))
                return KIND_HLS;
            if (seg.equals("dash") || seg.contains(".mpd"))
                return KIND_DASH;
        }
        String x = " " + (label == null ? ""
            : label.toLowerCase(Locale.ROOT)) + " ";
        if (x.contains(".mpd") || x.contains("mpeg-dash")
                || x.contains(" dash ") || x.contains("[dash]")
                || x.contains("(dash)"))
            return KIND_DASH;
        if (x.contains(".m3u8") || x.contains("m3u8")
                || x.contains(" hls ") || x.contains("[hls]")
                || x.contains("(hls)"))
            return KIND_HLS;
        if (x.contains("mpeg-ts") || x.contains("mpegts")
                || x.contains(".ts ") || x.contains("[ts]"))
            return KIND_TS;
        return external ? KIND_WEB : KIND_UNKNOWN;
    }

    static int mediaKind(String url, String label) {
        return mediaKind(url, label, false);
    }

    /** Kinds a testar pra uma URL: desconhecida tenta HLS antes
     *  do progressivo; pagina web nao entra. */
    static int[] expandKinds(int kind) {
        switch (kind) {
            case KIND_HLS: return new int[]{KIND_HLS};
            case KIND_DASH: return new int[]{KIND_DASH};
            case KIND_TS: return new int[]{KIND_TS};
            case KIND_PROG: return new int[]{KIND_PROG};
            case KIND_WEB: return new int[0];
            default: return new int[]{KIND_HLS, KIND_PROG};
        }
    }

    /** Esquema DRM citado nos campos da stream, "" se nenhum. */
    static String drmScheme(String hints) {
        String x = hints == null ? ""
            : hints.toLowerCase(Locale.ROOT);
        if (x.contains("widevine")) return "widevine";
        if (x.contains("clearkey") || x.contains("clear-key")
                || x.contains("org.w3.clearkey"))
            return "clearkey";
        if (x.contains("playready")) return "playready";
        if (x.contains("fairplay")) return "fairplay";
        return "";
    }

    /**
     * ClearKey embutido (kid/key em hex ou base64) -> JSON W3C
     * que o LocalMediaDrmCallback consome. "" se nao der pra
     * montar (chave torta nao vira tentativa cega).
     */
    static String clearKeyJson(String kid, String key) {
        String k1 = base64Url(kid), k2 = base64Url(key);
        if (k1.isEmpty() || k2.isEmpty()) return "";
        return "{\"keys\":[{\"kty\":\"oct\",\"kid\":\"" + k1
            + "\",\"k\":\"" + k2 + "\"}],\"type\":\"temporary\"}";
    }

    private static String base64Url(String value) {
        String v = value == null ? "" : value.trim();
        if (v.isEmpty()) return "";
        byte[] bytes;
        if (v.matches("(?i)[0-9a-f]{32}")) {
            bytes = new byte[16];
            for (int i = 0; i < 16; i++)
                bytes[i] = (byte) Integer.parseInt(
                    v.substring(i * 2, i * 2 + 2), 16);
        } else {
            try {
                bytes = java.util.Base64.getUrlDecoder().decode(
                    v.replaceAll("=+$", ""));
            } catch (Exception e) {
                try {
                    bytes = java.util.Base64.getDecoder().decode(v);
                } catch (Exception e2) { return ""; }
            }
            if (bytes.length == 0 || bytes.length > 64) return "";
        }
        return java.util.Base64.getUrlEncoder().withoutPadding()
            .encodeToString(bytes);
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
        // Pagina cheia so de duplicados (variantes de genero
        // sobrepostas) nao encerra: a proxima pode trazer
        // canal novo. Teto de paginas/maxItems segura o loop.
        if (!supportsSkip || pageSize <= 0) return -1;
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

    /**
     * Ordem de tentativa das streams do canal: HLS direto
     * primeiro, DASH (com lib) depois, TS/progressivo de
     * reserva, desconhecida atras, pagina web fora. DRM sem
     * licenca vai pro fim (so player externo pode tentar).
     */
    static int streamRank(String url, String label, int kind,
            int drmState) {
        String u = (url == null ? "" : url).toLowerCase(Locale.ROOT);
        String x = (label == null ? "" : label)
            .toLowerCase(Locale.ROOT);
        if (!u.startsWith("http://") && !u.startsWith("https://"))
            return 999;
        int rank;
        switch (kind) {
            case KIND_HLS: rank = 0; break;
            case KIND_DASH: rank = 10; break;
            case KIND_TS: rank = 20; break;
            case KIND_PROG: rank = 30; break;
            case KIND_WEB: rank = 900; break;
            default: rank = 40; break;
        }
        if (u.startsWith("http://")) rank += 1;
        if (x.contains("4k") || x.contains("2160")) rank -= 2;
        else if (x.contains("1080") || x.contains("fhd")) rank -= 1;
        if (x.contains("backup") || x.contains("reserva")) rank += 5;
        if (drmState == DRM_BLOCKED) rank += 500;
        else if (drmState == DRM_LICENSE) rank += 3;
        return rank;
    }

    static int streamRank(String url, String label) {
        return streamRank(url, label, mediaKind(url, label), DRM_NONE);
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
