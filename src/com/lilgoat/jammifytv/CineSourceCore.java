package com.lilgoat.jammifytv;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Logica pura das fontes do Droppi Cine (sem Android): rotulo de
 * idioma PT-BR/espanhol, deteccao HLS x arquivo, normalizacao
 * do link de addon, elegibilidade dublado/legendado e a sonda
 * rapida de resposta da fonte. MainActivity delega pra ca;
 * o harness em /tmp testa esta classe direto.
 *
 * Regras de idioma (varredura fontes PT-BR, 21/12/2026):
 * - Espanhol nunca entra como dublado nem no fallback do
 *   legendado: latino/castellano/espanol/doblado/ESP sao
 *   barrados pelo rotulo, e a trava de faixa do player
 *   continua sendo a ultima palavra.
 * - Portugues com bandeira PT/Portugal entra como provavel:
 *   muito release marcado PT e na pratica PT-BR (Torrentio).
 *   Confirmado e provavel ficam separados no ranking/UI.
 * - "Legendado PT-BR" e legenda, nao audio dublado: so vira
 *   dublado se o rotulo tambem disser dublado/dublagem.
 */
final class CineSourceCore {
    private CineSourceCore() {}

    /** Minusculas, sem acento, so [a-z0-9] com espacos simples. */
    static String normLabel(String t) {
        if (t == null) return "";
        String x = Normalizer.normalize(t, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "");
        return x.toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", " ").trim();
    }

    private static boolean hasToken(String norm, String token) {
        return (" " + norm + " ").contains(" " + token + " ");
    }

    private static boolean hasAny(String norm, String[] marks) {
        for (String m : marks) if (norm.contains(m)) return true;
        return false;
    }

    /** Rotulo de legenda (audio original), nao de dublagem. */
    static boolean isLegendadoLabel(String label) {
        String x = normLabel(label);
        return hasAny(x, new String[]{"legendado", "legendada",
            "subtitled", "subtitles pt", "legenda pt"})
            && !hasAny(x, new String[]{"dublado", "dublada",
                "dublagem"});
    }

    /** Espanhol pelo rotulo: nunca dublagem, nunca fallback. */
    static boolean isSpanishLabel(String label) {
        String x = normLabel(label);
        if (hasAny(x, new String[]{"latino", "latina", "castellano",
                "espanol", "spanish", "doblado", "doblada",
                "mexicano", "mexicana", "es la", "es mx",
                "audio espanol", "sub espanol"}))
            return true;
        // Siglas de release como token solto (ESP/SPA), sem
        // casar dentro de outra palavra.
        return hasToken(x, "esp") || hasToken(x, "spa");
    }

    /** Confianca de dublagem portuguesa pelo rotulo:
     *  2=PT-BR confirmado, 1=portugues provavel (bandeira
     *  PT/Portugal, PT-PT, portugues sem pais), 0=sem sinal.
     *  Espanhol/legendado nao vira dublado aqui; quem chama
     *  veta espanhol antes. */
    static int dubConfidence(String label) {
        if (label == null) return 0;
        boolean brFlag = label.contains("\uD83C\uDDE7\uD83C\uDDF7");
        boolean ptFlag = label.contains("\uD83C\uDDF5\uD83C\uDDF9");
        String x = normLabel(label);
        boolean brazil = brFlag || hasAny(x, new String[]{"pt br", "ptbr",
            "brazilian", "brasileiro", "brasileira", "portugues br"})
            || hasToken(x, "pob") || hasToken(x, "bra");
        boolean dubbedWord = hasAny(x, new String[]{"dublado",
            "dublada", "dublagem", "dual audio", "dual"});
        if (!dubbedWord && isLegendadoLabel(label)) return 0;
        if (brazil) return 2;
        boolean portuguese = ptFlag || hasAny(x, new String[]{
            "portuguese", "portugues", "pt pt", "portugal",
            "european portuguese", "portugues europeu"})
            || hasToken(x, "pt") || hasToken(x, "por");
        if (portuguese) return 1;
        // "Dublado" sozinho em addon brasileiro/Torrentio e
        // candidato provavel; faixa real do player decide.
        return dubbedWord ? 1 : 0;
    }
    static boolean isDubbedPtBrLabel(String label) {
        return dubConfidence(label) > 0;
    }
    static boolean isDubbedProbableLabel(String label) {
        return dubConfidence(label) == 1;
    }

    /**
     * Addon so de dublados PT-BR conhecidos: a fonte entra sem
     * rotulo de idioma (a trava de faixa do player confere).
     * Sessao Fechada e Nika ja eram instalados com essa marca
     * pelo card/embutido; aqui a deteccao por nome acompanha,
     * pra link colado na mao nao perder a confianca.
     */
    static boolean dubbedOnlyOrigin(String origin) {
        String x = normLabel(origin);
        if (x.isEmpty()) return false;
        return x.equals("froststream") || x.equals("fastcine")
            || x.equals("brazuca") || x.contains("fenix")
            || x.contains("mico leao") || x.contains("micoleao")
            || x.equals("sessao fechada")
            || x.equals("sessaofechada")
            || hasToken(x, "nika");
    }

    /**
     * Nivel: 0=addon so dublados, 1=PT-BR confirmado,
     * 2=portugues provavel, -1=nao entra. Espanhol/legendado fora.
     */
    static int dubTier(boolean dubbedOnly, boolean dubbed,
                       String label) {
        if (isSpanishLabel(label) || isLegendadoLabel(label))
            return -1;
        if (dubbedOnly) return 0;
        int c = dubConfidence(label);
        if (c == 2) return 1;
        if (c == 1 || dubbed) return 2;
        return -1;
    }

    /**
     * Fonte serve pro modo legendado. Primaria: generica ou
     * rotulada legendada. Fallback (nenhuma primaria): qualquer
     * uma fora dos addons so de dublados -- MENOS espanhol,
     * que nao vira legendado por falta de opcao.
     */
    static boolean legEligible(boolean dubbedOnly, boolean dubbed,
                               String label, boolean fallback) {
        if (isSpanishLabel(label)) return false;
        if (fallback) return !dubbedOnly;
        if ((dubbedOnly || dubbed) && !isLegendadoLabel(label))
            return false;
        return true;
    }

    /**
     * HLS de verdade x arquivo progressivo. A extensao do
     * caminho manda: ".../playlist/filme.mp4?x=playlist" e
     * arquivo, nao HLS (a deteccao antiga por substring
     * "playlist" em qualquer lugar quebrava esse caso).
     * Sem extensao conhecida, segmento playlist/hls/chunklist
     * ou master.txt indicam HLS.
     */
    static boolean isHlsUrl(String url) {
        if (url == null) return false;
        String u = url.trim().toLowerCase(Locale.ROOT);
        int cut = u.length();
        int q = u.indexOf('?');
        if (q >= 0) cut = Math.min(cut, q);
        int f = u.indexOf('#');
        if (f >= 0) cut = Math.min(cut, f);
        String path = u.substring(0, cut);
        String[] progressive = {".mp4", ".mkv", ".webm", ".mov",
            ".avi", ".m4v", ".mp3", ".aac", ".flac", ".ogg",
            ".opus", ".ts"};
        for (String ext : progressive)
            if (path.endsWith(ext)) return false;
        if (path.endsWith(".m3u8") || path.endsWith(".m3u")
                || path.contains("/m3u8/")
                || path.endsWith("master.txt"))
            return true;
        String[] segments = path.split("/");
        for (String seg : segments) {
            if (seg.equals("playlist") || seg.equals("hls")
                    || seg.startsWith("chunklist")
                    || seg.equals("master.txt"))
                return true;
        }
        return false;
    }

    /**
     * externalUrl de addon (Stremio): por contrato e pagina
     * externa, nao stream. So entra como fonte do Cine se
     * tiver sinal claro de midia (extensao de video/HLS/DASH,
     * segmento playlist/hls/chunklist, format/type=hls|dash
     * na query ou rotulo .m3u8/.mpd/HLS/DASH); pagina web
     * (.html/.php/sem sinal) nunca vira fonte. Relativa
     * resolve contra a base do addon.
     */
    static boolean isExternalMediaUrl(String url, String label) {
        if (url == null) return false;
        String u = url.trim().toLowerCase(Locale.ROOT);
        int frag = u.indexOf('#');
        if (frag >= 0) u = u.substring(0, frag);
        String path = u, query = "";
        int q = u.indexOf('?');
        if (q >= 0) {
            path = u.substring(0, q);
            query = u.substring(q + 1);
        }
        String last = path.substring(path.lastIndexOf('/') + 1);
        for (String ext : new String[]{".html", ".htm", ".php",
                ".aspx", ".jsp", ".asp"})
            if (last.endsWith(ext)) return false;
        for (String ext : new String[]{".m3u8", ".m3u", ".mpd",
                ".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi",
                ".ts", ".m2ts"})
            if (last.endsWith(ext)) return true;
        if (query.contains(".m3u8") || query.contains(".mpd")
                || query.contains("format=hls")
                || query.contains("type=hls")
                || query.contains("output=hls")
                || query.contains("manifest=hls")
                || query.contains("format=dash")
                || query.contains("type=dash")
                || query.contains("manifest=dash")
                || query.contains("format=mpd"))
            return true;
        for (String seg : path.split("/"))
            if (seg.equals("hls") || seg.equals("playlist")
                    || seg.startsWith("chunklist")
                    || seg.equals("master.txt")
                    || seg.equals("dash")
                    || seg.contains(".m3u8")
                    || seg.contains(".mpd"))
                return true;
        String x = " " + (label == null ? ""
            : label.toLowerCase(Locale.ROOT)) + " ";
        return x.contains(".m3u8") || x.contains("m3u8")
            || x.contains(".mpd") || x.contains("mpeg-dash")
            || x.contains(" hls ") || x.contains("[hls]")
            || x.contains("(hls)") || x.contains(" dash ")
            || x.contains("[dash]") || x.contains("(dash)");
    }

    /**
     * URL tocavel de uma stream de addon do Cine: url direta
     * manda; sem url, externalUrl so se for midia (acima).
     * "" = sem fonte tocavel (infoHash segue outro caminho).
     * Quem chama (cineAddonStreams) usa isto em vez de ler
     * so st.url e descartar externalUrl de midia.
     */
    static String streamUrl(String base, String url,
            String externalUrl, String label) {
        String direct = url == null ? "" : url.trim();
        if (!direct.isEmpty()) return direct;
        String ext = externalUrl == null ? ""
            : externalUrl.trim();
        if (ext.isEmpty() || !isExternalMediaUrl(ext, label))
            return "";
        String low = ext.toLowerCase(Locale.ROOT);
        if (low.startsWith("http://")
                || low.startsWith("https://"))
            return ext;
        if (base == null || base.trim().isEmpty()) return "";
        try {
            return new URL(new URL(base.trim()), ext)
                .toExternalForm();
        } catch (Exception e) { return ""; }
    }

    /** ID que addon entende: interno tmdb:movie:671 vira
     *  tmdb:671 (FenixFlix devolve vazio pro formato interno;
     *  era o Harry Potter sem fonte com fonte no Nuvio).
     *  Serie tmdb:series:123 + :T:E vira tmdb:123:T:E. */
    static String normalizeStreamId(String id) {
        if (id == null) return "";
        String x = id.trim();
        if (x.startsWith("tmdb:movie:"))
            return "tmdb:" + x.substring("tmdb:movie:".length());
        if (x.startsWith("tmdb:series:"))
            return "tmdb:" + x.substring("tmdb:series:".length());
        return x;
    }

    /** ID no caminho /stream: codifica sem quebrar tt:1:1. */
    static String encodeStreamId(String id) {
        if (id == null) return "";
        StringBuilder b = new StringBuilder();
        for (byte by : id.trim().getBytes(java.nio.charset.StandardCharsets.UTF_8)) {
            int c = by & 0xff;
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                    || (c >= '0' && c <= '9') || c == ':' || c == '-'
                    || c == '_' || c == '.' || c == '~') b.append((char) c);
            else b.append(String.format(Locale.US, "%%%02X", c));
        }
        return b.toString();
    }
    static boolean validInfoHash(String h) {
        return h != null && h.trim().matches("(?i)[0-9a-f]{40}|[a-z2-7]{32}");
    }

    /**
     * Base do addon a partir do link colado: aceita
     * stremio://, esquema em maiusculas, quebra de linha do
     * copiar/colar, fragmento e /manifest.json com ou sem
     * barra no fim. Configuracao no caminho e preservada
     * (link pessoal); query do manifest e descartada, como
     * antes, porque a base recebe /stream/... depois.
     */
    static String manifestBase(String manifest) {
        String u = manifest == null ? "" : manifest.trim();
        u = u.replaceAll("\\s+", "");
        if (u.isEmpty()) return "";
        String low = u.toLowerCase(Locale.ROOT);
        if (low.startsWith("stremio://"))
            u = "https://" + u.substring("stremio://".length());
        else if (low.startsWith("https://"))
            u = "https://" + u.substring("https://".length());
        else if (low.startsWith("http://"))
            u = "http://" + u.substring("http://".length());
        else
            u = "https://" + u;
        int frag = u.indexOf('#');
        if (frag > 0) u = u.substring(0, frag);
        int q = u.indexOf('?');
        if (q > 0 && u.substring(0, q).toLowerCase(Locale.ROOT)
                .endsWith("/manifest.json"))
            u = u.substring(0, q);
        u = u.replaceAll("/+$", "");
        if (u.toLowerCase(Locale.ROOT).endsWith("/manifest.json"))
            u = u.substring(0, u.length() - "/manifest.json".length());
        return u.replaceAll("/+$", "");
    }

    /**
     * URL-encode conservador: espaco/aspas/nao-ASCII viram %XX
     * sem tocar em :/?#&=% ja validos (query assinada nao
     * pode mudar).
     */
    static String encodeUrl(String url) {
        if (url == null) return "";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c <= 32 || c == '"' || c == '<' || c == '>'
                    || c == '\\' || c == '^' || c == '`'
                    || c == '{' || c == '}' || c == '|') {
                b.append(String.format(Locale.US, "%%%02X", (int) c));
            } else if (c > 127) {
                try {
                    for (byte by : String.valueOf(c).getBytes("UTF-8"))
                        b.append(String.format(Locale.US, "%%%02X",
                            by & 0xff));
                } catch (Exception e) { b.append(c); }
            } else b.append(c);
        }
        return b.toString();
    }

    /**
     * URL com credencial na query (jwt/token/chave de
     * biblioteca): nao pode virar fonte salva do continuar --
     * expira, e credencial nao fica gravada em preferencia.
     */
    static boolean hasSensitiveQuery(String url) {
        if (url == null) return false;
        int q = url.indexOf('?');
        if (q < 0) return false;
        String query = url.substring(q + 1).toLowerCase(Locale.ROOT);
        String[] keys = {"jwt=", "token=", "access_token=",
            "api_key=", "apikey=", "x-plex-token=", "sig=",
            "signature=", "auth=", "password=", "secret=",
            "key="};
        for (String part : query.split("&")) {
            for (String k : keys)
                if (part.startsWith(k)) return true;
        }
        return false;
    }

    /** Grupo da legenda externa: pob (PT-BR) > por > eng. */
    static String subtitleGroup(String lang) {
        String x = lang == null ? ""
            : lang.trim().toLowerCase(Locale.ROOT);
        if (x.equals("pob") || x.equals("pt-br") || x.equals("pb")
                || x.equals("por-br"))
            return "pob";
        if (x.equals("por") || x.equals("pt") || x.equals("pt-pt"))
            return "por";
        if (x.equals("eng") || x.equals("en")) return "eng";
        return "";
    }

    /**
     * Acervo livre (Wikimedia Commons), mesmo crivo do PC
     * (features.js commonsSources): so arquivo de video com
     * licenca livre declarada (dominio publico, CC0, CC BY
     * ou CC BY-SA; NC/ND e restricao declarada fora),
     * hospedado no upload.wikimedia.org em https, titulo
     * casando com a obra (ano divergente no nome recusa) e
     * duracao declarada de filme (clipe curto nao vira
     * filme). Audio original: quem chama nunca rotula
     * dublado sem prova e usa nota baixa de reserva.
     */
    static boolean commonsLicenseOk(String license,
                                    String restrictions) {
        if (restrictions != null
                && !restrictions.trim().isEmpty()) return false;
        String lic = license == null ? "" : license.trim();
        return lic.matches("(?i)public domain|cc0"
            + "|cc by( \\d\\.\\d)?|cc by-sa( \\d\\.\\d)?");
    }

    /** URL de arquivo do Commons: https, host exato, video. */
    static boolean commonsUrlOk(String url) {
        if (url == null) return false;
        try {
            URL u = new URL(url.trim());
            if (!"https".equalsIgnoreCase(u.getProtocol())
                    || !"upload.wikimedia.org".equalsIgnoreCase(
                        u.getHost())
                    || u.getUserInfo() != null) return false;
            String path = u.getPath() == null ? ""
                : u.getPath().toLowerCase(Locale.ROOT);
            return path.endsWith(".webm") || path.endsWith(".ogv")
                || path.endsWith(".mp4") || path.endsWith(".mov");
        } catch (Exception e) { return false; }
    }

    static boolean commonsCandidateOk(String fileTitle,
            String origTitle, String title, int year,
            String license, String restrictions, String mime,
            String url, double durationSec) {
        if (!commonsLicenseOk(license, restrictions)
                || !commonsUrlOk(url)) return false;
        String m = mime == null ? ""
            : mime.trim().toLowerCase(Locale.ROOT);
        if (!m.isEmpty() && !m.startsWith("video/")) return false;
        if (durationSec > 0 && durationSec < 1200) return false;
        String file = normLabel(String.valueOf(fileTitle)
            .replaceFirst("(?i)^file:", "")
            .replaceFirst("(?i)\\.(webm|ogv|mp4|mov)$", ""));
        int fileYear = 0;
        java.util.regex.Matcher ym = java.util.regex.Pattern
            .compile("\\b(18|19|20)\\d{2}\\b").matcher(file);
        if (ym.find()) {
            try { fileYear = Integer.parseInt(ym.group()); }
            catch (Exception ignored) {}
        }
        if (year > 0 && fileYear > 0
                && Math.abs(fileYear - year) > 1) return false;
        String bare = file.replaceAll("\\b(18|19|20)\\d{2}\\b", " ")
            .replaceAll(" +", " ").trim();
        for (String want : new String[]{origTitle, title}) {
            String t = normLabel(want);
            if (t.length() < 3) continue;
            if (bare.equals(t) || bare.startsWith(t + " ")
                    || (" " + bare + " ").contains(" " + t + " "))
                return true;
        }
        return false;
    }

    /**
     * Archive.org dublado: so com idioma portugues no
     * metadado (por/pt/portuguese/portugues) ou rotulo
     * explicito de dublagem em portugues. "Dublado" sozinho
     * nao prova idioma; espanhol no rotulo veta.
     */
    static boolean archiveDubbed(String language, String label) {
        if (isSpanishLabel(label)) return false;
        String lang = normLabel(language);
        if (hasToken(lang, "por") || hasToken(lang, "pt")
                || hasAny(lang, new String[]{"portuguese",
                    "portugues", "pt br", "ptbr"}))
            return true;
        String x = normLabel(label);
        boolean ptMark = hasAny(x, new String[]{"pt br", "ptbr",
            "portugues", "portuguese", "brasileiro", "brasileira"})
            || hasToken(x, "pob");
        boolean dubbedWord = hasAny(x, new String[]{"dublado",
            "dublada", "dublagem", "audio portugues",
            "audio pt"});
        return ptMark && (dubbedWord || hasAny(x,
            new String[]{"pt br", "ptbr"}));
    }


    /**
     * Ultima fonte que tocou (cine_last_source_v2, sincronizada
     * na conta/perfil): descritor SEM url e SEM headers -- o
     * link da stream expira, pode carregar credencial e e do
     * aparelho; o que viaja e a identidade da fonte (origem do
     * addon + nome/titulo do rotulo + infoHash quando existe),
     * pra o outro aparelho reconhecer a MESMA fonte na lista
     * fresca dele e tentar ela primeiro. Campo com cara de URL
     * ou credencial e descartado na gravacao e na leitura.
     */
    static String scrubSourceField(String v, int cap) {
        if (v == null) return "";
        String x = v.replaceAll("\\s+", " ").trim();
        String low = x.toLowerCase(Locale.ROOT);
        if (low.contains("http://") || low.contains("https://")
                || low.contains("stremio://")
                || low.contains("magnet:")
                || hasSensitiveQuery(x)
                || low.contains("token=") || low.contains("api_key")
                || low.contains("password") || low.contains("bearer "))
            return "";
        return x.length() > cap ? x.substring(0, cap).trim() : x;
    }

    /** Origem comparavel: "Torrentio/RD" (PC) == "Torrentio". */
    static String normOrigin(String origin) {
        String x = normLabel(origin);
        if (x.endsWith(" rd")) x = x.substring(0, x.length() - 3);
        return x.trim();
    }

    /** Nome sem o prefixo "Origem · " que o Android poe. */
    static String bareSourceName(String origin, String name) {
        String n = name == null ? "" : name.trim();
        String o = origin == null ? "" : origin.trim();
        if (!o.isEmpty() && n.toLowerCase(Locale.ROOT)
                .startsWith(o.toLowerCase(Locale.ROOT)))
            n = n.substring(o.length())
                .replaceFirst("^\\s*[·\\-:]\\s*", "");
        // Sufixo que so o Android acrescenta ao rotulo.
        n = n.replaceAll("(?i)\\s*·\\s*português \\(provável\\)\\s*$",
            "");
        n = n.replaceAll("(?i)\\s*·\\s*portugues \\(provavel\\)\\s*$",
            "");
        return n.trim();
    }

    /** Qualidade canonica do descritor (mesma regra do PC). */
    static String sourceQuality(String label) {
        String x = " " + normLabel(label) + " ";
        if (x.contains(" 2160p ") || x.contains(" 2160 ")
                || x.contains(" 4k ") || x.contains(" uhd "))
            return "4K";
        if (x.contains(" 1080p ") || x.contains(" 1080 ")
                || x.contains(" full hd ") || x.contains(" fhd "))
            return "1080p";
        if (x.contains(" 720p ") || x.contains(" 720 "))
            return "720p";
        if (x.contains(" 480p ") || x.contains(" 480 ")
                || x.contains(" 360p ") || x.contains(" 360 ")
                || x.contains(" sd "))
            return "480p";
        return "other";
    }

    /**
     * Quanto a candidata e a fonte salva: 3=mesmo infoHash,
     * 2=mesma origem+nome+titulo, 1=mesma origem+nome,
     * 0=so mesma origem (addon), -1=outra origem. Titulo do
     * Android traz "\n"+filename; o do PC idem (app.js guarda
     * name/title separados do label da tela).
     */
    static int sourceMatchRank(String savedOrigin, String savedName,
            String savedTitle, String savedHash, String candOrigin,
            String candName, String candTitle, String candHash) {
        String sh = savedHash == null ? ""
            : savedHash.trim().toLowerCase(Locale.ROOT);
        String ch = candHash == null ? ""
            : candHash.trim().toLowerCase(Locale.ROOT);
        if (validInfoHash(sh) && sh.equals(ch)) return 3;
        String so = normOrigin(savedOrigin);
        if (so.isEmpty() || !so.equals(normOrigin(candOrigin)))
            return -1;
        String sn = normLabel(bareSourceName(savedOrigin, savedName));
        String cn = normLabel(bareSourceName(candOrigin, candName));
        if (sn.isEmpty() || !sn.equals(cn)) return 0;
        String st = normLabel(savedTitle);
        String ct = normLabel(candTitle);
        if (!st.isEmpty() && st.equals(ct)) return 2;
        return 1;
    }

    /** Edicao Segura: http publico sobe pra https dentro da
     *  sonda tambem (nao so no chamador); rede local fica. */
    static String secureProbeUrl(String url, boolean secureOnly) {
        if (!secureOnly || url == null) return url;
        String u = url.trim();
        if (!u.regionMatches(true, 0, "http://", 0, 7)) return url;
        String host;
        try { host = new URL(u).getHost(); }
        catch (Exception e) { return url; }
        if (host == null || host.isEmpty()) return url;
        String h = host.toLowerCase(Locale.ROOT);
        if (h.equals("localhost") || h.endsWith(".local")
                || h.endsWith(".lan") || h.endsWith(".home")
                || h.endsWith(".internal") || h.endsWith(".ts.net")
                || h.indexOf('.') < 0) return url;
        String[] parts = h.split("\\.", -1);
        if (parts.length == 4) {
            try {
                int a = Integer.parseInt(parts[0]);
                int b = Integer.parseInt(parts[1]);
                if (a == 10 || a == 127
                        || (a == 172 && b >= 16 && b <= 31)
                        || (a == 192 && b == 168)
                        || (a == 100 && b >= 64 && b <= 127)
                        || (a == 169 && b == 254)) return url;
            } catch (Exception ignored) {}
        }
        if (h.startsWith("::1") || h.startsWith("fe80:")
                || h.startsWith("fc") || h.startsWith("fd"))
            return url;
        return "https://" + u.substring(7);
    }

    private static boolean probeHeaderOk(String name) {
        if (name == null) return false;
        String n = name.trim().toLowerCase(Locale.ROOT);
        return n.equals("referer") || n.equals("referrer")
            || n.equals("origin") || n.equals("user-agent")
            || n.equals("accept") || n.equals("accept-language");
    }

    /** Manifesto DASH: <MPD no corpo e sinal de DASH no
     *  caminho (.mpd) ou no content-type (dash+xml). XML
     *  generico/de erro sem os dois sinais continua fora. */
    static boolean isDashManifest(String url, String typeLower,
            byte[] buf, int off, int len) {
        String head = new String(buf, off,
            Math.min(len - off, 4096),
            java.nio.charset.StandardCharsets.UTF_8);
        if (!head.contains("<MPD")) return false;
        if (typeLower != null
                && typeLower.contains("dash+xml")) return true;
        String u = url == null ? ""
            : url.toLowerCase(Locale.ROOT);
        int cut = u.length();
        int q = u.indexOf('?');
        if (q >= 0) cut = Math.min(cut, q);
        int f = u.indexOf('#');
        if (f >= 0) cut = Math.min(cut, f);
        String path = u.substring(0, cut);
        return path.endsWith(".mpd")
            || path.contains(".mpd/")
            || path.contains("/dash/");
    }

    // ---------- corrida de fontes responsivas ----------
    // A lista ja vem ordenada por lingua/qualidade/ultima
    // fonte (e, na sala, pela origem comum): a posicao vira
    // penalidade em ms sobre a latencia da sonda. Quem
    // responde primeiro nem sempre ganha -- mirror da frente
    // respondendo quase junto ganha do de tras mais rapido --
    // mas mirror morto (timeout/403/HTML) nao segura o play:
    // a graca pos-primeira-resposta e curta e quem chamou
    // estende so pra fonte protegida (clicada, ultima fonte,
    // mirror da clicada, origem da sala).
    static final int RACE_BATCH = 6;      // sondadas em paralelo
    static final int RACE_MAX_PROBE = 18; // teto de lotes (3x6)
    static final long RACE_POS_PENALTY_MS = 200;

    /** Estado da sonda p/ failover: 0=respondeu ha pouco,
     *  1=desconhecida, 2=morta ha pouco. */
    static int probeStateRank(long probeOkAt, long probeDeadAt,
                              long nowMs) {
        if (probeOkAt > 0 && nowMs - probeOkAt < 120000) return 0;
        if (probeDeadAt > 0 && nowMs - probeDeadAt < 120000)
            return 2;
        return 1;
    }

    /**
     * Vencedora da corrida: menor latencia+penalidade entre
     * as que responderam. lat: >=0 respondeu (ms), -1 morta,
     * -2 ainda sondando. -1 = nenhuma respondeu (ainda).
     */
    static int raceBestIndex(long[] latMs, long[] penaltyMs) {
        if (latMs == null || penaltyMs == null) return -1;
        int best = -1;
        long bestScore = Long.MAX_VALUE;
        int n = Math.min(latMs.length, penaltyMs.length);
        for (int i = 0; i < n; i++) {
            if (latMs[i] < 0) continue;
            long score = latMs[i] + penaltyMs[i];
            if (score < bestScore) {
                bestScore = score; best = i;
            }
        }
        return best;
    }

    /**
     * Ja da pra decidir o lote? Decide quando todas
     * responderam/morreram, quando o prazo do lote estourou,
     * quando a graca (waitUntilMs, calculada por quem chama
     * a partir da primeira resposta) venceu, ou quando
     * nenhuma pendente consegue mais bater a vencedora nem
     * respondendo neste instante (latencia minima dela ja e
     * o tempo decorrido).
     */
    static boolean raceDecided(long[] latMs, long[] penaltyMs,
            long elapsedMs, long deadlineMs, long waitUntilMs) {
        if (latMs == null || latMs.length == 0) return true;
        boolean pending = false;
        for (long lat : latMs) if (lat == -2) pending = true;
        if (!pending || elapsedMs >= deadlineMs) return true;
        int best = raceBestIndex(latMs, penaltyMs);
        if (best < 0) return false;
        if (elapsedMs >= waitUntilMs) return true;
        long bestScore = latMs[best] + penaltyMs[best];
        int n = Math.min(latMs.length, penaltyMs.length);
        for (int i = 0; i < n; i++)
            if (latMs[i] == -2
                    && elapsedMs + penaltyMs[i] < bestScore)
                return false;
        return true;
    }

    /** Mirror da clicada: mesma origem (normalizada, nao
     *  vazia) e mesma qualidade rotulada. */
    static boolean sameOriginQuality(String originA,
            String qualityA, String originB, String qualityB) {
        String oa = normOrigin(originA);
        if (oa.isEmpty() || !oa.equals(normOrigin(originB)))
            return false;
        String qa = qualityA == null ? "" : qualityA.trim();
        String qb = qualityB == null ? "" : qualityB.trim();
        return qa.equals(qb);
    }

    /**
     * Ordem de tentativa do clique manual: a clicada
     * primeiro, depois os mirrors dela (mesma origem e
     * qualidade) na ordem da lista, depois o resto na ordem
     * da lista; fonte que ja falhou nesta sessao vai pro
     * fim (mirror falhado atras do resto vivo, resto falhado
     * por ultimo). Devolve indices na lista original. No
     * Personalizado a lista ja e so o grupo lingua+qualidade,
     * entao o resto continua dentro do grupo.
     */
    static List<Integer> manualTryOrder(List<String> origins,
            List<String> qualities, boolean[] failed,
            int clicked) {
        List<Integer> out = new ArrayList<>();
        if (origins == null || clicked < 0
                || clicked >= origins.size()) return out;
        String co = origins.get(clicked);
        String cq = qualities != null && clicked < qualities.size()
            ? qualities.get(clicked) : "";
        out.add(clicked);
        for (int tier = 0; tier < 4; tier++) {
            for (int i = 0; i < origins.size(); i++) {
                if (i == clicked) continue;
                boolean mirror = sameOriginQuality(co, cq,
                    origins.get(i),
                    qualities != null && i < qualities.size()
                        ? qualities.get(i) : "");
                boolean bad = failed != null && i < failed.length
                    && failed[i];
                int t = mirror ? (bad ? 2 : 0) : (bad ? 3 : 1);
                if (t == tier) out.add(i);
            }
        }
        return out;
    }

    /**
     * Sonda rapida da fonte: pede o comeco (Range) seguindo
     * redirect manualmente, igual ao player (cross-protocol
     * na edicao normal; na Segura, https nao rebaixa pra
     * http). Pagina HTML/JSON/XML de erro com HTTP 200 nao
     * conta como fonte viva -- era ela que ganhava a corrida
     * e morria no player. Devolve ms se respondeu com dados
     * de midia/playlist, -1 se nao. Orcamento total de
     * connect+read: redirect em cadeia nao empilha timeout.
     */
    static long probe(String url, Map<String, String> headers,
                      int connectMs, int readMs,
                      boolean secureOnly) {
        long t0 = System.currentTimeMillis();
        long budget = (long) connectMs + readMs;
        String current = secureProbeUrl(
            url == null ? "" : url.trim(), secureOnly);
        for (int hop = 0; hop <= 5; hop++) {
            long elapsed = System.currentTimeMillis() - t0;
            long left = budget - elapsed;
            if (left <= 0) return -1;
            HttpURLConnection c = null;
            try {
                URL u = new URL(current);
                String scheme = u.getProtocol()
                    .toLowerCase(Locale.ROOT);
                if (!scheme.equals("http") && !scheme.equals("https"))
                    return -1;
                c = (HttpURLConnection) u.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout((int) Math.max(200,
                    Math.min(connectMs, left)));
                c.setReadTimeout((int) Math.max(200,
                    Math.min(readMs, left)));
                c.setRequestProperty("Range", "bytes=0-65535");
                c.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    + "AppleWebKit/537.36 Chrome/120 Safari/537.36");
                if (headers != null)
                    for (Map.Entry<String, String> e
                            : headers.entrySet())
                        if (probeHeaderOk(e.getKey())
                                && e.getValue() != null
                                && !e.getValue().isEmpty())
                            c.setRequestProperty(e.getKey(),
                                e.getValue());
                int code = c.getResponseCode();
                if (code == 301 || code == 302 || code == 303
                        || code == 307 || code == 308) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null || loc.trim().isEmpty())
                        return -1;
                    String next = secureProbeUrl(
                        new URL(u, loc.trim()).toString(),
                        secureOnly);
                    String nextScheme = new URL(next).getProtocol()
                        .toLowerCase(Locale.ROOT);
                    if (!nextScheme.equals("http")
                            && !nextScheme.equals("https"))
                        return -1;
                    if (secureOnly && scheme.equals("https")
                            && nextScheme.equals("http"))
                        return -1;
                    current = next;
                    continue;
                }
                if (code != 200 && code != 206) {
                    c.disconnect();
                    return -1;
                }
                String type = c.getContentType();
                String tl = type == null ? ""
                    : type.toLowerCase(Locale.ROOT);
                if (tl.contains("text/html")
                        || tl.contains("application/xhtml")) {
                    c.disconnect();
                    return -1;
                }
                InputStream in = c.getInputStream();
                byte[] buf = new byte[8192];
                int got = in.read(buf);
                try { in.close(); } catch (Exception ignored) {}
                c.disconnect();
                if (got <= 0) return -1;
                int i = 0;
                while (i < got && (buf[i] == ' ' || buf[i] == '\n'
                        || buf[i] == '\r' || buf[i] == '\t'
                        || (buf[i] & 0xff) == 0xef
                        || (buf[i] & 0xff) == 0xbb
                        || (buf[i] & 0xff) == 0xbf))
                    i++;
                // DASH valido e XML: manifesto .mpd (pelo
                // caminho final, apos redirect) ou
                // application/dash+xml com <MPD no comeco nao
                // e pagina de erro -- rejeitar aqui matava
                // toda fonte DASH na sonda.
                if (i < got && buf[i] == '<'
                        && isDashManifest(current, tl, buf, i, got))
                    return System.currentTimeMillis() - t0;
                // Erro disfarcado de 200: HTML, JSON ou XML nao
                // e midia nem playlist HLS (#EXTM3U).
                if (i < got && (buf[i] == '<' || buf[i] == '{'))
                    return -1;
                return System.currentTimeMillis() - t0;
            } catch (Exception e) {
                if (c != null)
                    try { c.disconnect(); } catch (Exception ignored) {}
                return -1;
            }
        }
        return -1;
    }
}
