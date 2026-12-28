package com.lilgoat.jammifytv;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Logica pura (sem Android) de duas frentes opcionais:
 *
 * 1) Importar playlist do YouTube/YouTube Music: aceita link
 *    publico/nao listado (youtube.com, music.youtube.com,
 *    youtu.be com list=, /browse/VL...) ou o ID puro da
 *    playlist. A leitura continua na fonte publica ja usada
 *    pelo app (Invidious, sem login/cookie/token); aqui mora
 *    so parse, dedupe por videoId, previa e mensagens de
 *    erro honestas (privada/removida/vazia/rede nunca viram
 *    tela vazia). Playlist privada da conta (LM/LL/WL/RD)
 *    nao entra: sem login nao ha como ler, e o app nao pede
 *    senha de terceiro.
 *
 * 2) Trakt opcional por perfil: nenhum segredo embutido. A
 *    pessoa cria o app dela em trakt.tv e cola o client ID
 *    e o token pessoal dela (campos mascarados nos Ajustes,
 *    guardados cifrados pelo padrao existente do
 *    HubFeatures e sincronizados na conta dela, igual aos
 *    outros tokens). Toggle "Usar biblioteca Trakt" nasce
 *    desligado; desligado/desconectado/expirado/offline a
 *    biblioteca local continua mandando, com aviso em
 *    portugues. Perfil infantil nunca usa Trakt (isolamento:
 *    nem le a biblioteca, nem mostra as credenciais).
 *    Endpoints so https://api.trakt.tv (NetGuard na edicao
 *    Segura forca o mesmo). Token/client ID nunca vao para
 *    log, URL, music_now ou tela: so no header da chamada.
 */
final class ImportTraktCore {
    private ImportTraktCore() {}

    // ================= YouTube: referencia =================

    static final class YtRef {
        String id = "", error = "";
        boolean ok() { return !id.isEmpty() && error.isEmpty(); }
    }

    // ID de playlist publica/nao listada: PL..., OLAK5uy_...
    // (album do YouTube Music), UU... (uploads), etc. Prefixos
    // de lista privada/automatica da conta ficam fora.
    private static boolean privateListId(String id) {
        return id == null || id.isEmpty()
            || id.equals("WL") || id.equals("LL")
            || id.startsWith("LM") || id.startsWith("RD")
            || id.startsWith("FL") && id.length() <= 4;
    }
    static boolean validPlaylistId(String id) {
        if (id == null) return false;
        String s = id.trim();
        if (!s.matches("[A-Za-z0-9_-]{10,64}")) return false;
        if (privateListId(s)) return false;
        // ID de video puro (11 chars sem prefixo de lista) nao
        // e playlist: PL/OLAK/UU/OL/AL/AK sao os prefixos reais.
        return s.startsWith("PL") || s.startsWith("OL")
            || s.startsWith("UU") || s.startsWith("AL")
            || s.startsWith("AK") || s.length() >= 18;
    }

    /**
     * O que a pessoa colou -> ID da playlist. Aceita: ID puro,
     * https://www.youtube.com/playlist?list=..., /watch?v=...
     * &list=..., music.youtube.com/playlist?list=... e
     * /browse/VL<id>, youtu.be/<video>?list=... . http, host
     * estranho/local, credencial na URL e lista privada sao
     * rejeitados com o motivo em portugues.
     */
    static YtRef parseYoutubeRef(String raw) {
        YtRef r = new YtRef();
        String in = raw == null ? "" : raw.trim();
        if (in.isEmpty()) {
            r.error = "Cole o link da playlist do YouTube ou "
                + "o código dela (começa com PL).";
            return r;
        }
        if (in.contains("\n") || in.contains(" ")) {
            r.error = "Cole só o link ou o código da playlist, "
                + "sem texto junto.";
            return r;
        }
        if (!in.contains("://") && !in.contains(".")) {
            String id = in.startsWith("VL") ? in.substring(2) : in;
            if (validPlaylistId(id)) { r.id = id; return r; }
            r.error = privateListId(id)
                ? "Essa é uma lista privada ou automática da "
                    + "conta. Torne a playlist pública ou não "
                    + "listada e cole o link dela."
                : "Não reconheci esse código. Cole o link da "
                    + "playlist (com list= no endereço) ou o "
                    + "código dela, que começa com PL.";
            return r;
        }
        if (!in.regionMatches(true, 0, "https://", 0, 8)) {
            r.error = "Só link https público entra. Cole o "
                + "link oficial da playlist do YouTube.";
            return r;
        }
        if (!Bloco4Core.validPublicHttpsUrl(in)) {
            r.error = "Esse link não é público ou está "
                + "malformado.";
            return r;
        }
        String rest = in.substring(8);
        int slash = rest.indexOf('/');
        String host = (slash < 0 ? rest
            : rest.substring(0, slash)).toLowerCase(Locale.ROOT);
        String path = slash < 0 ? "" : rest.substring(slash);
        boolean ytHost = host.equals("youtube.com")
            || host.equals("www.youtube.com")
            || host.equals("m.youtube.com")
            || host.equals("music.youtube.com")
            || host.equals("youtu.be");
        if (!ytHost) {
            r.error = "Esse link não é do YouTube. Cole o link "
                + "da playlist do YouTube ou do YouTube Music.";
            return r;
        }
        String id = "";
        Matcher browse = Pattern.compile(
            "/browse/VL([A-Za-z0-9_-]{10,64})").matcher(path);
        Matcher list = Pattern.compile(
            "[?&]list=([A-Za-z0-9_-]{10,64})").matcher(path);
        if (browse.find()) id = browse.group(1);
        else if (list.find()) id = list.group(1);
        if (id.isEmpty()) {
            r.error = "Use o link da playlist (com list= no "
                + "endereço), não o de um vídeo sozinho.";
            return r;
        }
        if (privateListId(id) || !validPlaylistId(id)) {
            r.error = "Essa é uma lista privada ou automática "
                + "da conta. Torne a playlist pública ou não "
                + "listada e cole o link dela, ou cole a lista "
                + "em texto (CSV/JSON/M3U).";
            return r;
        }
        r.id = id;
        return r;
    }

    /** URL de leitura da playlist na fonte publica ja usada
     *  pelo app (https, sem login/cookie/token). */
    static String invidiousPlaylistUrl(String base, String id) {
        String b = base == null ? "" : base.trim()
            .replaceAll("/+$", "");
        if (!b.regionMatches(true, 0, "https://", 0, 8)
                || !validPlaylistId(id))
            return "";
        return b + "/api/v1/playlists/" + id.trim();
    }

    // ================= YouTube: previa =================

    static final class YtTrack {
        String videoId = "", title = "", author = "";
        int durationSec = 0;
    }
    static final class YtPreview {
        String name = "YouTube";
        final List<YtTrack> tracks = new ArrayList<>();
        int total = 0;        // videos que a fonte listou
        int duplicates = 0;   // mesmo videoId repetido
        int unavailable = 0;  // removido/privado/sem id
        boolean parsed = false;
    }

    private static boolean unavailableTitle(String t) {
        String n = KidsProfileCore.norm(t == null ? "" : t)
            .replaceAll("[^a-z0-9]+", " ").trim();
        return n.equals("deleted video")
            || n.equals("private video")
            || n.equals("video indisponivel")
            || n.equals("unavailable video");
    }

    /**
     * Parse da resposta da fonte publica (Invidious
     * /api/v1/playlists/<id>): titulo + videos[]. Dedupe por
     * videoId mantendo a ordem; removido/privado conta como
     * indisponivel e nao entra. JSON quebrado/vazio devolve
     * parsed=false ou tracks vazia: quem chama mostra o
     * motivo, nunca uma playlist vazia salva.
     */
    static YtPreview parseInvidiousPlaylist(String json) {
        YtPreview p = new YtPreview();
        Map<String, Object> root =
            ConnectCore.asMap(ConnectCore.parseJson(json));
        if (root == null) return p;
        p.parsed = true;
        String title = ConnectCore.asStr(root.get("title")).trim();
        if (!title.isEmpty()) p.name = title;
        List<Object> vids = ConnectCore.asList(root.get("videos"));
        if (vids == null) return p;
        p.total = vids.size();
        Set<String> seen = new HashSet<>();
        for (Object o : vids) {
            Map<String, Object> v = ConnectCore.asMap(o);
            if (v == null) { p.unavailable++; continue; }
            String vid = ConnectCore.asStr(v.get("videoId"))
                .trim();
            String t = ConnectCore.asStr(v.get("title")).trim();
            if (vid.isEmpty() || t.isEmpty()
                    || unavailableTitle(t)) {
                p.unavailable++;
                continue;
            }
            if (!seen.add(vid)) { p.duplicates++; continue; }
            YtTrack tr = new YtTrack();
            tr.videoId = vid;
            tr.title = t;
            tr.author = ConnectCore.asStr(v.get("author")).trim();
            tr.durationSec = (int) Math.max(0,
                ConnectCore.asLong(v.get("lengthSeconds"), 0));
            p.tracks.add(tr);
        }
        return p;
    }

    /** Quantas da previa ja estao num conjunto de videoIds
     *  (mesclar sem duplicar) e quantas sao novas. */
    static int[] mergePlan(Set<String> existingVideoIds,
            List<YtTrack> tracks) {
        int fresh = 0, already = 0;
        Set<String> seen = new HashSet<>();
        if (tracks != null) for (YtTrack t : tracks) {
            if (t == null || t.videoId.isEmpty()
                    || !seen.add(t.videoId))
                continue;
            if (existingVideoIds != null
                    && existingVideoIds.contains(t.videoId))
                already++;
            else fresh++;
        }
        return new int[]{fresh, already};
    }

    /**
     * Motivo honesto quando a leitura nao traz musica: codigo
     * HTTP da fonte (0 = rede/timeout), previa vazia ou so
     * indisponiveis. Sempre diz o proximo passo; nunca vazio.
     */
    static String youtubeErrorMessage(int httpCode,
            YtPreview preview) {
        if (httpCode == 401 || httpCode == 403)
            return "Essa playlist parece privada. Torne ela "
                + "pública ou não listada no YouTube e cole o "
                + "link de novo, ou cole a lista em texto "
                + "(CSV/JSON/M3U).";
        if (httpCode == 404)
            return "Não achei essa playlist: ela pode ter sido "
                + "removida ou estar privada. Confira o link "
                + "ou cole a lista em texto (CSV/JSON/M3U).";
        if (httpCode == 429)
            return "A fonte pública limitou as consultas "
                + "agora. Espere um pouco e tente de novo.";
        if (httpCode >= 500)
            return "A fonte pública do YouTube falhou agora. "
                + "Tente de novo em instantes ou cole a lista "
                + "em texto (CSV/JSON/M3U).";
        if (httpCode != 0 && httpCode != 200)
            return "Não consegui ler essa playlist (erro "
                + httpCode + "). Confira se ela é pública ou "
                + "não listada, ou cole a lista em texto.";
        if (preview != null && preview.parsed
                && preview.total == 0)
            return "Essa playlist está vazia no YouTube. "
                + "Adicione músicas nela ou cole outra lista.";
        if (preview != null && preview.parsed
                && preview.tracks.isEmpty()
                && preview.unavailable > 0)
            return "As músicas dessa playlist estão removidas "
                + "ou privadas no YouTube, então nada pôde "
                + "ser importado.";
        if (preview != null && !preview.parsed)
            return "A resposta da fonte pública veio quebrada. "
                + "Tente de novo em instantes.";
        return "Sem conexão para ler a playlist agora. "
            + "Confira a internet e tente de novo, ou cole a "
            + "lista em texto (CSV/JSON/M3U).";
    }

    /** Trava infantil da importacao: no perfil infantil o
     *  PIN vem ANTES de abrir o campo do link. */
    static boolean importNeedsPin(boolean kids) {
        return kids;
    }

    // ================= Trakt: config por perfil =================

    static String traktClientKey(String profileId) {
        return "trakt_client_id_" + safeProfile(profileId);
    }
    static String traktTokenKey(String profileId) {
        return "trakt_token_" + safeProfile(profileId);
    }
    static String traktRefreshKey(String profileId) {
        return "trakt_refresh_" + safeProfile(profileId);
    }
    static String traktExpiresKey(String profileId) {
        return "trakt_expires_" + safeProfile(profileId);
    }
    static String traktUseKey(String profileId) {
        return "trakt_use_" + safeProfile(profileId);
    }
    static String traktCacheKey(String profileId) {
        return "trakt_cache_" + safeProfile(profileId);
    }
    static String traktListKey(String profileId) {
        return "trakt_list_" + safeProfile(profileId);
    }
    static String traktPendingKey(String profileId) {
        return "trakt_pending_" + safeProfile(profileId);
    }
    private static String safeProfile(String profileId) {
        String p = profileId == null ? "" : profileId.trim();
        return p.isEmpty() ? "padrao" : p;
    }

    /** Chave que guarda segredo do Trakt (cifra + sync pela
     *  regra dos outros tokens, nunca em log/backup aberto). */
    static boolean isTraktSecretKey(String key) {
        return key != null
            && (key.startsWith("trakt_client_id_")
                || key.startsWith("trakt_token_")
                || key.startsWith("trakt_refresh_"))
            && key.length() <= 90;
    }
    static boolean isTraktCacheKey(String key) {
        return key != null && key.startsWith("trakt_cache_");
    }

    /** Biblioteca Trakt manda na tela? So com toggle ligado,
     *  conectado e fora do perfil infantil. */
    static boolean traktLibraryActive(boolean use,
            boolean connected, boolean kids) {
        return use && connected && !kids;
    }
    static boolean traktConnected(String clientId,
            String token) {
        return clientId != null && !clientId.trim().isEmpty()
            && token != null && !token.trim().isEmpty();
    }

    // Estados da conexao p/ tela/aviso. Nunca tela vazia:
    // cada estado tem texto em portugues e a biblioteca
    // local continua disponivel.
    static final String TRAKT_OFF = "off";
    static final String TRAKT_DISCONNECTED = "disconnected";
    static final String TRAKT_EXPIRED = "expired";
    static final String TRAKT_OFFLINE = "offline";
    static final String TRAKT_OK = "ok";
    static final String TRAKT_KIDS = "kids";

    static String traktState(boolean use, boolean connected,
            boolean kids, int httpCode, boolean hasCache) {
        if (kids) return TRAKT_KIDS;
        if (!use) return TRAKT_OFF;
        if (!connected) return TRAKT_DISCONNECTED;
        if (httpCode == 401 || httpCode == 403)
            return TRAKT_EXPIRED;
        if (httpCode == 0 || httpCode >= 500 || httpCode == 429)
            return hasCache ? TRAKT_OFFLINE : TRAKT_OFFLINE;
        return TRAKT_OK;
    }
    static String traktNotice(String state) {
        if (TRAKT_KIDS.equals(state))
            return "O Trakt não fica disponível no perfil "
                + "infantil. Saia do perfil infantil (com o "
                + "PIN) para configurar.";
        if (TRAKT_OFF.equals(state))
            return "Trakt desligado neste perfil. A biblioteca "
                + "local continua como sempre.";
        if (TRAKT_DISCONNECTED.equals(state))
            return "Trakt ligado, mas sem conexão neste "
                + "perfil. Toque em Entrar com Trakt em "
                + "Ajustes e digite o código (ou escaneie o "
                + "QR). Enquanto isso, vale a biblioteca "
                + "local.";
        if (TRAKT_EXPIRED.equals(state))
            return "A conexão com o Trakt expirou ou foi "
                + "recusada. Toque em Entrar com Trakt em "
                + "Ajustes pra conectar de novo. A biblioteca "
                + "local segue disponível.";
        if (TRAKT_OFFLINE.equals(state))
            return "Sem conexão com o Trakt agora. Mostrando "
                + "o que já estava guardado neste aparelho e "
                + "a biblioteca local.";
        return "Trakt conectado neste perfil.";
    }

    /** Mascara de tela: nunca mostra nem o fim do segredo. */
    static String maskSecret(String value) {
        return value == null || value.trim().isEmpty()
            ? "Não configurado" : "Configurado  ••••";
    }
    /** Tira segredos de qualquer texto antes de log/aviso. */
    static String redact(String text, String... secrets) {
        String out = text == null ? "" : text;
        if (secrets != null) for (String s : secrets) {
            if (s != null && s.trim().length() >= 4)
                out = out.replace(s.trim(), "[segredo]");
        }
        return out.replaceAll("https?://\\S+", "[url]");
    }

    // ================= Trakt: API https =================

    static final String TRAKT_API = "https://api.trakt.tv";

    static boolean traktUrlAllowed(String url) {
        if (url == null) return false;
        String u = url.trim();
        return u.startsWith(TRAKT_API + "/")
            && Bloco4Core.validPublicHttpsUrl(u);
    }
    static String traktWatchlistUrl(String type) {
        return TRAKT_API + "/sync/watchlist/"
            + ("shows".equals(type) ? "shows" : "movies")
            + "?extended=full&limit=100";
    }
    static String traktPlaybackUrl() {
        return TRAKT_API + "/sync/playback?extended=full";
    }
    static String traktHistoryUrl(String type) {
        return TRAKT_API + "/sync/history/"
            + ("shows".equals(type) ? "shows" : "movies")
            + "?extended=full&limit=50";
    }
    static String traktListsUrl() {
        return TRAKT_API + "/users/me/lists";
    }
    static String traktListItemsUrl(String listId) {
        String id = listId == null ? "" : listId.trim();
        if (!id.matches("[A-Za-z0-9_-]{1,80}")) return "";
        return TRAKT_API + "/users/me/lists/" + id
            + "/items?extended=full&limit="
            + TRAKT_LIST_ITEMS_LIMIT;
    }
    // Home do Droppi Cine: recomendados da conta e em alta
    // global, sempre extended=full (genero/certificacao/
    // nota) com limite de fileira. Recomendados voltam como
    // objetos diretos de filme/serie; em alta volta como
    // {watchers, movie|show}. parseTraktItems aceita os dois.
    static final int TRAKT_HOME_LIMIT = 30;
    static final int TRAKT_LIST_ROWS_MAX = 8;
    static final int TRAKT_LIST_ITEMS_LIMIT = 40;
    static String traktRecommendationsUrl(String type) {
        return TRAKT_API + "/recommendations/"
            + ("shows".equals(type) ? "shows" : "movies")
            + "?extended=full&limit=" + TRAKT_HOME_LIMIT;
    }
    static String traktTrendingUrl(String type) {
        return TRAKT_API + "/"
            + ("shows".equals(type) ? "shows" : "movies")
            + "/trending?extended=full&limit="
            + TRAKT_HOME_LIMIT;
    }
    static String traktWatchlistAddUrl() {
        return TRAKT_API + "/sync/watchlist";
    }
    static String traktWatchlistRemoveUrl() {
        return TRAKT_API + "/sync/watchlist/remove";
    }
    static String traktHistoryPostUrl() {
        return TRAKT_API + "/sync/history";
    }
    static String traktScrobbleUrl(boolean stop) {
        return TRAKT_API + "/scrobble/" + (stop ? "stop"
            : "pause");
    }

    /** Headers da chamada. Os valores so vivem aqui e na
     *  conexao: quem chama nao registra este mapa em log. */
    static Map<String, String> traktHeaders(String clientId,
            String token) {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Content-Type", "application/json");
        h.put("trakt-api-version", "2");
        if (clientId != null && !clientId.trim().isEmpty())
            h.put("trakt-api-key", clientId.trim());
        if (token != null && !token.trim().isEmpty())
            h.put("Authorization", "Bearer " + token.trim());
        return h;
    }

    // ================= Trakt: itens =================

    static final class TraktItem {
        String kind = "movie"; // movie | series
        String title = "", imdb = "", genres = "", cert = "";
        long tmdb = 0, traktId = 0, atMs = 0;
        int year = 0, season = 0, episode = 0, runtimeMin = 0;
        int watchers = 0; // em alta: assistindo agora
        double rating = 0; // nota Trakt 0..10, 0 sem nota
        double progressPct = -1; // playback 0..100, -1 sem
        String episodeTitle = "";
        /** ID que o detalhe existente entende: IMDb quando
         *  tem; senao tmdb:<tipo>:<id> (o meta PT resolve). */
        String detailId() {
            if (imdb != null && imdb.startsWith("tt")) return imdb;
            if (tmdb > 0) return "tmdb:"
                + ("series".equals(kind) ? "series" : "movie")
                + ":" + tmdb;
            return "";
        }
        String dedupeKey() {
            String d = detailId();
            if (!d.isEmpty()) return kind + "|" + d
                + "|" + season + "x" + episode;
            return kind + "|" + KidsProfileCore.norm(title)
                + "|" + year + "|" + season + "x" + episode;
        }
    }
    static final class TraktList {
        String id = "", name = "";
        int itemCount = 0;
    }

    private static long parseTraktDate(String raw) {
        return Bloco4Core.parseIsoDate(raw == null ? "" : raw);
    }

    /**
     * Parse de watchlist/playback/history/itens de lista do
     * Trakt (array de {type, movie|show|episode, progress,
     * watched_at/paused_at/listed_at}), de recomendados
     * (objeto direto do filme/serie, sem embrulho) e de em
     * alta ({watchers, movie|show}). kindHint ("movie" ou
     * "series") diz o tipo quando o endpoint ja sabe
     * (recomendados/em alta por tipo); sem hint, objeto
     * direto de serie se reconhece pelos campos so de serie
     * do extended=full. Item sem titulo ou sem id mapeavel
     * (IMDb/TMDB) fica fora: card que nao abre detalhe nao
     * entra. Dedupe mantendo a ordem da API.
     */
    static List<TraktItem> parseTraktItems(String json,
            int limit) {
        return parseTraktItems(json, limit, "");
    }
    static List<TraktItem> parseTraktItems(String json,
            int limit, String kindHint) {
        List<TraktItem> out = new ArrayList<>();
        List<Object> arr =
            ConnectCore.asList(ConnectCore.parseJson(json));
        if (arr == null) return out;
        Set<String> seen = new HashSet<>();
        for (Object o : arr) {
            if (limit > 0 && out.size() >= limit) break;
            Map<String, Object> e = ConnectCore.asMap(o);
            if (e == null) continue;
            String type = ConnectCore.asStr(e.get("type"))
                .trim().toLowerCase(Locale.ROOT);
            Map<String, Object> show =
                ConnectCore.asMap(e.get("show"));
            Map<String, Object> movie =
                ConnectCore.asMap(e.get("movie"));
            Map<String, Object> ep =
                ConnectCore.asMap(e.get("episode"));
            // Objeto direto (recomendados): titulo+ids no
            // proprio item, sem movie/show embrulhando.
            boolean direct = show == null && movie == null
                && ep == null
                && !ConnectCore.asStr(e.get("title"))
                    .trim().isEmpty()
                && ConnectCore.asMap(e.get("ids")) != null;
            boolean series;
            Map<String, Object> media;
            if (direct) {
                media = e;
                series = "series".equals(kindHint)
                    || (!"movie".equals(kindHint)
                        && (e.containsKey("aired_episodes")
                            || e.containsKey("first_aired")
                            || e.containsKey("network")
                            || e.containsKey("airs")));
            } else {
                series = show != null
                    || type.equals("show")
                    || type.equals("episode")
                    || type.equals("season")
                    || (movie == null
                        && "series".equals(kindHint));
                media = series ? show : movie;
            }
            if (media == null) continue;
            TraktItem it = new TraktItem();
            it.kind = series ? "series" : "movie";
            it.title = ConnectCore.asStr(media.get("title"))
                .trim();
            it.year = (int) ConnectCore.asLong(
                media.get("year"), 0);
            it.runtimeMin = (int) ConnectCore.asLong(
                media.get("runtime"), 0);
            it.cert = ConnectCore.asStr(
                media.get("certification")).trim();
            double nota = ConnectCore.asDouble(
                media.get("rating"), 0);
            if (nota > 0 && nota <= 10) it.rating = nota;
            it.watchers = (int) Math.max(0,
                ConnectCore.asLong(e.get("watchers"), 0));
            List<Object> gs =
                ConnectCore.asList(media.get("genres"));
            if (gs != null) {
                StringBuilder b = new StringBuilder();
                for (Object g : gs) {
                    String s = ConnectCore.asStr(g).trim();
                    if (s.isEmpty()) continue;
                    if (b.length() > 0) b.append(", ");
                    b.append(s);
                }
                it.genres = b.toString();
            }
            Map<String, Object> ids =
                ConnectCore.asMap(media.get("ids"));
            if (ids != null) {
                it.imdb = ConnectCore.asStr(ids.get("imdb"))
                    .trim();
                it.tmdb = ConnectCore.asLong(ids.get("tmdb"), 0);
                it.traktId = ConnectCore.asLong(
                    ids.get("trakt"), 0);
            }
            if (ep != null) {
                it.season = (int) ConnectCore.asLong(
                    ep.get("season"), 0);
                it.episode = (int) ConnectCore.asLong(
                    ep.get("number"), 0);
                it.episodeTitle = ConnectCore.asStr(
                    ep.get("title")).trim();
            }
            double prog = ConnectCore.asDouble(
                e.get("progress"), -1);
            if (prog >= 0) it.progressPct =
                Math.max(0, Math.min(100, prog));
            String at = ConnectCore.asStr(e.get("paused_at"));
            if (at.isEmpty()) at =
                ConnectCore.asStr(e.get("watched_at"));
            if (at.isEmpty()) at =
                ConnectCore.asStr(e.get("listed_at"));
            it.atMs = parseTraktDate(at);
            if (it.title.isEmpty() || it.detailId().isEmpty())
                continue;
            if (!seen.add(it.dedupeKey())) continue;
            out.add(it);
        }
        return out;
    }

    static List<TraktList> parseTraktLists(String json) {
        List<TraktList> out = new ArrayList<>();
        List<Object> arr =
            ConnectCore.asList(ConnectCore.parseJson(json));
        if (arr == null) return out;
        for (Object o : arr) {
            Map<String, Object> e = ConnectCore.asMap(o);
            if (e == null) continue;
            TraktList l = new TraktList();
            l.name = ConnectCore.asStr(e.get("name")).trim();
            l.itemCount = (int) ConnectCore.asLong(
                e.get("item_count"), 0);
            Map<String, Object> ids =
                ConnectCore.asMap(e.get("ids"));
            if (ids != null) {
                long tid = ConnectCore.asLong(ids.get("trakt"), 0);
                l.id = tid > 0 ? String.valueOf(tid)
                    : ConnectCore.asStr(ids.get("slug")).trim();
            }
            if (!l.id.isEmpty() && !l.name.isEmpty())
                out.add(l);
        }
        return out;
    }

    /** Item do Trakt pode aparecer neste perfil? Infantil
     *  nao usa Trakt de jeito nenhum (isolamento total);
     *  fora dele, vale o mesmo filtro do catalogo quando o
     *  chamador pedir a visao infantil. */
    static boolean traktItemVisible(TraktItem it, boolean kids) {
        if (it == null || kids) return false;
        return true;
    }
    static List<TraktItem> traktVisible(List<TraktItem> in,
            boolean kids) {
        List<TraktItem> out = new ArrayList<>();
        if (kids || in == null) return out;
        for (TraktItem it : in)
            if (traktItemVisible(it, false)) out.add(it);
        return out;
    }

    // ---------- escrita: assistido + progresso ----------

    private static String jsonEsc(String s) {
        StringBuilder b = new StringBuilder();
        String v = s == null ? "" : s;
        for (int i = 0; i < v.length(); i++) {
            char c = v.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 32) b.append(String.format(
                Locale.US, "\\u%04x", (int) c));
            else b.append(c);
        }
        return b.toString();
    }
    private static String idsJson(String imdb, long tmdb) {
        StringBuilder b = new StringBuilder("{");
        boolean first = true;
        if (imdb != null && imdb.startsWith("tt")) {
            b.append("\"imdb\":\"").append(jsonEsc(imdb))
                .append('"');
            first = false;
        }
        if (tmdb > 0) {
            if (!first) b.append(',');
            b.append("\"tmdb\":").append(tmdb);
        }
        return b.append('}').toString();
    }
    static boolean traktIdsUsable(String imdb, long tmdb) {
        return (imdb != null && imdb.startsWith("tt"))
            || tmdb > 0;
    }

    /** Corpo do POST /sync/history (marcar assistido).
     *  Serie com episodio marca so o episodio; sem
     *  episodio, marca a serie. "" sem id utilizavel. */
    static String traktHistoryBody(boolean series, String imdb,
            long tmdb, int season, int episode) {
        if (!traktIdsUsable(imdb, tmdb)) return "";
        String ids = idsJson(imdb, tmdb);
        if (!series)
            return "{\"movies\":[{\"ids\":" + ids + "}]}";
        if (season > 0 && episode > 0)
            return "{\"shows\":[{\"ids\":" + ids
                + ",\"seasons\":[{\"number\":" + season
                + ",\"episodes\":[{\"number\":" + episode
                + "}]}]}]}";
        return "{\"shows\":[{\"ids\":" + ids + "}]}";
    }

    /** Corpo do POST /scrobble/pause|stop (progresso %).
     *  Progresso fora de 0..100 e cortado; "" sem id. */
    static String traktScrobbleBody(boolean series, String imdb,
            long tmdb, int season, int episode,
            double progressPct) {
        if (!traktIdsUsable(imdb, tmdb)) return "";
        double pct = Math.max(0, Math.min(100, progressPct));
        String ids = idsJson(imdb, tmdb);
        String pctStr = String.format(Locale.US, "%.2f", pct);
        if (!series)
            return "{\"movie\":{\"ids\":" + ids
                + "},\"progress\":" + pctStr + "}";
        String ep = season > 0 && episode > 0
            ? ",\"episode\":{\"season\":" + season
                + ",\"number\":" + episode + "}"
            : "";
        return "{\"show\":{\"ids\":" + ids + "}" + ep
            + ",\"progress\":" + pctStr + "}";
    }

    // ---------- fila de pendencias por perfil ----------
    // Watchlist/assistido/progresso que ainda nao subiram.
    // So ids da obra + titulo/ano/generos pra reconstruir o
    // card otimista; nunca token, URL de fonte ou cookie.
    // Adicionar e remover o mesmo titulo se substituem:
    // vale a ultima vontade da pessoa.
    static final class TraktPending {
        String action = ""; // watchlistAdd|watchlistRemove|
                            // historyAdd|scrobblePause|
                            // scrobbleStop
        boolean series = false;
        String imdb = "", title = "", genres = "";
        String cert = "", overview = "";
        long tmdb = 0, atMs = 0;
        int year = 0, season = 0, episode = 0;
        double rating = 0, progress = 0;
        String mediaKey() {
            return (series ? "series" : "movie") + "|"
                + (!imdb.isEmpty() ? imdb : "tmdb:" + tmdb);
        }
        String key() {
            return action + "|" + mediaKey() + "|"
                + season + "x" + episode;
        }
        boolean watchlist() {
            return "watchlistAdd".equals(action)
                || "watchlistRemove".equals(action);
        }
        boolean scrobble() {
            return "scrobblePause".equals(action)
                || "scrobbleStop".equals(action);
        }
        String body() {
            if (scrobble())
                return traktScrobbleBody(series, imdb, tmdb,
                    season, episode, progress);
            return traktHistoryBody(series, imdb, tmdb,
                season, episode);
        }
        String url() {
            if ("watchlistAdd".equals(action))
                return traktWatchlistAddUrl();
            if ("watchlistRemove".equals(action))
                return traktWatchlistRemoveUrl();
            if ("historyAdd".equals(action))
                return traktHistoryPostUrl();
            return traktScrobbleUrl(
                "scrobbleStop".equals(action));
        }
    }
    private static boolean traktPendingActionOk(String a) {
        return "watchlistAdd".equals(a)
            || "watchlistRemove".equals(a)
            || "historyAdd".equals(a)
            || "scrobblePause".equals(a)
            || "scrobbleStop".equals(a);
    }
    static List<TraktPending> parseTraktPending(String raw) {
        List<TraktPending> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return out;
        for (String line : raw.split("\n")) {
            String[] f = line.split("\\|", -1);
            if (f.length < 14
                    || !traktPendingActionOk(f[0])) continue;
            TraktPending p = new TraktPending();
            p.action = f[0];
            p.series = "1".equals(f[1]);
            p.imdb = dec(f[2]);
            if (!p.imdb.matches("tt\\d{5,10}")) p.imdb = "";
            try {
                p.tmdb = Math.max(0, Long.parseLong(f[3]));
                p.season = Math.max(0,
                    Integer.parseInt(f[4]));
                p.episode = Math.max(0,
                    Integer.parseInt(f[5]));
                p.progress = Math.max(0, Math.min(100,
                    Double.parseDouble(f[6])));
                p.atMs = Math.max(0, Long.parseLong(f[7]));
                p.year = Math.max(0,
                    Integer.parseInt(f[8]));
                p.rating = Math.max(0, Math.min(10,
                    Double.parseDouble(f[9])));
            } catch (Exception ignored) { continue; }
            p.title = dec(f[10]);
            p.genres = dec(f[11]);
            p.cert = dec(f[12]);
            p.overview = dec(f[13]);
            if (!traktIdsUsable(p.imdb, p.tmdb)) continue;
            if (p.scrobble() && !(p.progress > 0)) continue;
            out.add(p);
            if (out.size() >= 50) break;
        }
        return out;
    }
    static String formatTraktPending(
            List<TraktPending> list) {
        StringBuilder b = new StringBuilder();
        int n = 0;
        if (list != null) for (TraktPending p : list) {
            if (p == null || n >= 50
                    || !traktPendingActionOk(p.action)
                    || !traktIdsUsable(p.imdb, p.tmdb))
                continue;
            if (b.length() > 0) b.append('\n');
            b.append(p.action).append('|')
                .append(p.series ? '1' : '0').append('|')
                .append(enc(p.imdb)).append('|')
                .append(Math.max(0, p.tmdb)).append('|')
                .append(Math.max(0, p.season)).append('|')
                .append(Math.max(0, p.episode)).append('|')
                .append(String.format(Locale.US, "%.2f",
                    Math.max(0, Math.min(100, p.progress))))
                .append('|').append(Math.max(0, p.atMs))
                .append('|').append(Math.max(0, p.year))
                .append('|').append(String.format(Locale.US,
                    "%.2f", Math.max(0,
                        Math.min(10, p.rating))))
                .append('|').append(enc(p.title))
                .append('|').append(enc(p.genres))
                .append('|').append(enc(p.cert))
                .append('|').append(enc(p.overview));
            n++;
        }
        return b.toString();
    }
    static List<TraktPending> mergeTraktPending(
            List<TraktPending> raw, TraktPending next) {
        List<TraktPending> out = new ArrayList<>();
        if (raw != null) for (TraktPending p : raw) {
            if (p == null) continue;
            if (next != null
                    && p.mediaKey().equals(next.mediaKey())
                    && p.season == next.season
                    && p.episode == next.episode
                    && (p.action.equals(next.action)
                        || p.watchlist() && next.watchlist()
                        || p.scrobble() && next.scrobble()))
                continue;
            out.add(p);
        }
        if (next != null
                && traktPendingActionOk(next.action)
                && traktIdsUsable(next.imdb, next.tmdb))
            out.add(next);
        while (out.size() > 50) out.remove(0);
        return out;
    }

    // ---------- cache local por perfil (dono conferido) ---

    static final long TRAKT_CACHE_FRESH_MS = 30L * 60 * 1000;

    static final class TraktCache {
        long atMs = 0;
        String watchlistMovies = "", watchlistShows = "";
        String playback = "", historyMovies = "";
        String historyShows = "", lists = "";
        String listItems = "", listId = "";
        // Home do Droppi Cine: recomendados/em alta por tipo e
        // itens de TODAS as listas pessoais (nao so a
        // escolhida), pra fileira por lista offline tambem.
        // Campo "" = nunca buscado com sucesso (cache antigo
        // ou falha); "[]" = buscado e vazio de verdade.
        String recMovies = "", recShows = "";
        String trendMovies = "", trendShows = "";
        String listItemsAll = "";
        boolean fresh(long now) {
            return atMs > 0 && now - atMs < TRAKT_CACHE_FRESH_MS;
        }
        boolean hasAny() {
            return !watchlistMovies.isEmpty()
                || !watchlistShows.isEmpty()
                || !playback.isEmpty()
                || !historyMovies.isEmpty()
                || !historyShows.isEmpty()
                || !lists.isEmpty()
                || !recMovies.isEmpty()
                || !recShows.isEmpty()
                || !trendMovies.isEmpty()
                || !trendShows.isEmpty();
        }
        /** Dados da home ja buscados alguma vez? Cache de
         *  versao antiga (sem os campos novos) devolve
         *  false e forca uma atualizacao mesmo "fresco". */
        boolean homeReady() {
            return !recMovies.isEmpty() && !recShows.isEmpty()
                && !trendMovies.isEmpty()
                && !trendShows.isEmpty()
                && !listItemsAll.isEmpty();
        }
    }

    /** Itens por lista: id|jsonCodificado por linha. "-"
     *  marca "buscado, nenhuma lista" (diferente de nunca
     *  buscado). Teto de listas igual ao das fileiras. */
    static String formatTraktListItemsAll(
            Map<String, String> byListId) {
        if (byListId == null || byListId.isEmpty()) return "-";
        StringBuilder b = new StringBuilder();
        int n = 0;
        for (Map.Entry<String, String> e
                : byListId.entrySet()) {
            // +1: a lista escolhida da Biblioteca entra
            // mesmo fora das primeiras fileiras da home.
            if (n >= TRAKT_LIST_ROWS_MAX + 1) break;
            String id = e.getKey() == null ? ""
                : e.getKey().trim();
            if (!id.matches("[A-Za-z0-9_-]{1,80}")) continue;
            if (b.length() > 0) b.append('\n');
            b.append(id).append('|')
                .append(enc(e.getValue() == null ? ""
                    : e.getValue()));
            n++;
        }
        return b.length() == 0 ? "-" : b.toString();
    }
    static Map<String, String> parseTraktListItemsAll(
            String raw) {
        Map<String, String> out = new LinkedHashMap<>();
        if (raw == null || raw.isEmpty() || raw.equals("-"))
            return out;
        for (String line : raw.split("\n")) {
            if (out.size() >= TRAKT_LIST_ROWS_MAX + 1) break;
            int bar = line.indexOf('|');
            if (bar <= 0) continue;
            String id = line.substring(0, bar).trim();
            if (!id.matches("[A-Za-z0-9_-]{1,80}")) continue;
            out.put(id, dec(line.substring(bar + 1)));
        }
        return out;
    }

    /** Cache em texto com dono: leitura de outro perfil
     *  devolve vazio (isolamento, igual Bloco 3/4). O cache
     *  guarda so a biblioteca (titulos/ids), nunca token. */
    static String formatTraktCache(TraktCache c,
            String profileId) {
        TraktCache v = c == null ? new TraktCache() : c;
        StringBuilder b = new StringBuilder("v1|owner=")
            .append(enc(safeProfile(profileId)))
            .append("|at=").append(v.atMs);
        String[][] rows = {
            {"wm", v.watchlistMovies}, {"ws", v.watchlistShows},
            {"pb", v.playback}, {"hm", v.historyMovies},
            {"hs", v.historyShows}, {"ls", v.lists},
            {"li", v.listItems}, {"lid", v.listId},
            {"rm", v.recMovies}, {"rs", v.recShows},
            {"tm", v.trendMovies}, {"ts", v.trendShows},
            {"lia", v.listItemsAll}};
        for (String[] row : rows)
            b.append('\n').append(row[0]).append('|')
                .append(enc(row[1] == null ? "" : row[1]));
        return b.toString();
    }
    static TraktCache parseTraktCache(String raw,
            String profileId) {
        TraktCache c = new TraktCache();
        if (raw == null || raw.isEmpty()) return c;
        String owner = null;
        Map<String, String> vals = new HashMap<>();
        for (String line : raw.split("\n")) {
            if (line.startsWith("v1|")) {
                for (String part : line.split("\\|")) {
                    if (part.startsWith("owner="))
                        owner = dec(part.substring(6));
                    else if (part.startsWith("at=")) {
                        try {
                            c.atMs = Long.parseLong(
                                part.substring(3));
                        } catch (Exception ignored) {}
                    }
                }
            } else {
                int bar = line.indexOf('|');
                if (bar > 0) vals.put(line.substring(0, bar),
                    dec(line.substring(bar + 1)));
            }
        }
        if (owner == null
                || !owner.equals(safeProfile(profileId)))
            return new TraktCache();
        c.watchlistMovies = nz(vals.get("wm"));
        c.watchlistShows = nz(vals.get("ws"));
        c.playback = nz(vals.get("pb"));
        c.historyMovies = nz(vals.get("hm"));
        c.historyShows = nz(vals.get("hs"));
        c.lists = nz(vals.get("ls"));
        c.listItems = nz(vals.get("li"));
        c.listId = nz(vals.get("lid"));
        c.recMovies = nz(vals.get("rm"));
        c.recShows = nz(vals.get("rs"));
        c.trendMovies = nz(vals.get("tm"));
        c.trendShows = nz(vals.get("ts"));
        c.listItemsAll = nz(vals.get("lia"));
        return c;
    }
    private static String nz(String s) {
        return s == null ? "" : s;
    }
    private static String enc(String s) {
        try {
            return URLEncoder.encode(s == null ? "" : s,
                "UTF-8");
        } catch (UnsupportedEncodingException e) {
            return "";
        }
    }
    private static String dec(String s) {
        try {
            return URLDecoder.decode(s == null ? "" : s,
                "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }
}
