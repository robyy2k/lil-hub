package com.lilgoat.jammifytv;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Logica pura das playlists do YouTube Music (sem Android):
 * normalizacao de id, dedupe, sementes da home por perfil,
 * cache com TTL, imagem segura pra cast/notificacao e
 * decisoes de persistencia em segundo plano. A
 * MainActivity/MusicService so executam; regra mora aqui e
 * o harness testa sem aparelho.
 */
final class YtmPlaylistCore {
    private YtmPlaylistCore() {}

    // Filtro "Playlists" da busca WEB_REMIX (mesma familia
    // dos filtros Musicas/Albuns ja usados no app).
    static final String SEARCH_PARAMS_PLAYLISTS =
        "EgWKAQIoAWoKEAkQBRAKEAMQBA==";
    // Filtro "Playlists da comunidade" (reserva quando o
    // filtro principal volta vazio numa conta sem login).
    static final String SEARCH_PARAMS_COMMUNITY =
        "EgeKAQQoAEABagoQAxAEEAoQCRAF";

    static final long HOME_CACHE_TTL_MS = 6L * 60 * 60 * 1000;
    static final long SEARCH_CACHE_TTL_MS = 10L * 60 * 1000;
    // Home equilibrada: uma fileira curta de playlists
    // depois das faixas, nunca dominando a primeira tela.
    static final int HOME_MAX = 8;
    static final int HOME_SONG_ROW_MAX = 12;
    static final int HOME_COLLECTION_ROW_MAX = 8;
    static final int HOME_PLAYLIST_AFTER_SONG_ROWS = 2;
    static final int SEARCH_MAX = 16;
    static final int SAVE_MAX = 200;

    static String nz(String s) { return s == null ? "" : s.trim(); }

    /** Chave canonica de playlist: VLPLx, PLx e OLAKx do
     *  mesmo conteudo nao duplicam na fileira nem no cache.
     *  Radio/mix (RD...) e album (MPRE/OLAK de album) nao
     *  sao playlist de busca: devolve "" pra descartar. */
    static String playlistKey(String rawId) {
        String id = nz(rawId);
        if (id.isEmpty()) return "";
        if (id.startsWith("VL")) id = id.substring(2);
        if (id.startsWith("RD") || id.startsWith("MPRE")
                || id.startsWith("UC") || id.startsWith("FEmusic"))
            return "";
        return id;
    }

    /** Id de browse do YTM pra abrir a playlist: PL... vira
     *  VLPL...; VL.../OLAK... ja abrem como estao. */
    static String browseId(String rawId) {
        String id = nz(rawId);
        if (id.isEmpty()) return "";
        if (id.startsWith("VL") || id.startsWith("OLAK"))
            return id;
        if (id.startsWith("PL") || id.startsWith("UU")
                || id.startsWith("LL") || id.startsWith("FL"))
            return "VL" + id;
        return id;
    }

    static boolean isYtmPlaylistId(String rawId) {
        String id = nz(rawId);
        return id.startsWith("VL") || id.startsWith("PL")
            || id.startsWith("OLAK");
    }

    static String normTitle(String s) {
        String n = Normalizer.normalize(nz(s).toLowerCase(
            Locale.ROOT), Normalizer.Form.NFD)
            .replaceAll("[^a-z0-9 ]", " ");
        return n.replaceAll(" +", " ").trim();
    }

    /** Dedupe preservando ordem: mesmo id canonico OU mesmo
     *  titulo normalizado (fonte YTM + Invidious repetem a
     *  mesma playlist com ids diferentes). */
    static List<String> dedupeKeys(List<String> ids,
            List<String> titles, int max) {
        List<String> out = new ArrayList<>();
        Set<String> seenId = new LinkedHashSet<>();
        Set<String> seenTitle = new LinkedHashSet<>();
        int n = ids == null ? 0 : ids.size();
        for (int i = 0; i < n && out.size() < max; i++) {
            String key = playlistKey(ids.get(i));
            String title = titles != null && i < titles.size()
                ? normTitle(titles.get(i)) : "";
            if (key.isEmpty() && title.isEmpty()) continue;
            if (!key.isEmpty() && !seenId.add(key)) continue;
            if (!title.isEmpty() && !seenTitle.add(title)) {
                if (!key.isEmpty()) seenId.remove(key);
                continue;
            }
            out.add(key.isEmpty() ? "t:" + title : key);
        }
        return out;
    }

    /** Sementes da home "Playlists pra voce": artistas do
     *  perfil primeiro, termos depois, sem repetir e sem
     *  semente vazia/curta demais. Infantil NUNCA usa gosto
     *  adulto: so consultas infantis conhecidas. Sem gosto,
     *  fallback generico Brasil (nunca fileira vazia). */
    static List<String> homeSeeds(boolean kids,
            List<String> artists, List<String> terms,
            List<String> kidsQueries) {
        List<String> out = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        if (kids) {
            if (kidsQueries != null)
                for (String q : kidsQueries) {
                    String s = nz(q);
                    if (s.length() >= 4 && seen.add(normTitle(s)))
                        out.add(s);
                    if (out.size() >= 3) break;
                }
            if (out.isEmpty()) {
                out.add("musicas infantis desenho animado");
                out.add("cantigas de roda infantil");
            }
            return out;
        }
        if (artists != null)
            for (String a : artists) {
                String s = nz(a);
                if (s.length() >= 2 && seen.add(normTitle(s)))
                    out.add(s + " playlist");
                if (out.size() >= 3) break;
            }
        if (terms != null)
            for (String t : terms) {
                String s = nz(t);
                if (s.length() >= 3 && seen.add(normTitle(s)))
                    out.add(s + " brasileiro playlist");
                if (out.size() >= 4) break;
            }
        if (out.isEmpty()) {
            out.add("hits brasil playlist");
            out.add("top brasil playlist");
        }
        return out;
    }

    /** Chave do cache da home: perfil + infantil + sementes.
     *  Trocar de perfil/conta ou mudar o gosto invalida na
     *  hora; adulto nunca vaza pro infantil pelo cache. */
    static String homeCacheKey(String profileId, boolean kids,
            List<String> seeds) {
        StringBuilder b = new StringBuilder("ytmpl_home_");
        b.append(nz(profileId).isEmpty() ? "padrao"
            : nz(profileId));
        b.append(kids ? "_kids" : "_adult");
        if (seeds != null)
            for (String s : seeds)
                b.append('|').append(normTitle(s));
        return b.toString();
    }

    static boolean cacheFresh(long savedAt, long now, long ttl) {
        return savedAt > 0 && now >= savedAt
            && now - savedAt < ttl;
    }

    /** Imagem segura pra cast/notificacao/cache: so https
     *  publico sem assinatura/token na query. Host de capa
     *  conhecido em http sobe pra https; o resto vazio
     *  (capa some, nunca vaza URL assinada). */
    static String castSafeImage(String url) {
        String u = nz(url);
        if (u.isEmpty()) return "";
        String low = u.toLowerCase(Locale.ROOT);
        String[] bad = {"token=", "signature=", "sig=",
            "expires=", "x-amz-", "auth=", "key=",
            "password", "secret"};
        for (String b : bad) if (low.contains(b)) return "";
        if (low.startsWith("https://")) return u;
        if (low.startsWith("http://")
                && (low.contains("googleusercontent.com")
                    || low.contains("ytimg.com")
                    || low.contains("ggpht.com")))
            return "https://" + u.substring(7);
        return "";
    }

    /** Mescla faixas numa playlist existente sem duplicar
     *  (id da faixa manda; sem id, titulo+artista). Devolve
     *  quantas entraram de verdade. */
    static int mergeCount(List<String> existingKeys,
            List<String> incomingKeys, int max) {
        Set<String> seen = new LinkedHashSet<>();
        if (existingKeys != null)
            for (String k : existingKeys)
                if (!nz(k).isEmpty()) seen.add(nz(k));
        int added = 0;
        if (incomingKeys != null)
            for (String k : incomingKeys) {
                if (seen.size() >= max) break;
                if (!nz(k).isEmpty() && seen.add(nz(k)))
                    added++;
            }
        return added;
    }

    static String songKey(String id, String title,
            String artist) {
        String i = nz(id);
        if (!i.isEmpty()) return "id:" + i;
        String t = normTitle(title);
        return t.isEmpty() ? "" : "t:" + t + "|"
            + normTitle(artist);
    }

    // ---------- segundo plano (persistencia) ----------
    // Causa raiz auditada: o player vivia so na Activity e o
    // onDestroy liberava tudo; o servico era so notificacao.
    // Regra: tocando e sem sair de verdade, o player e
    // retido pelo servico e a Activity nova reusa; sair de
    // verdade ou parar pelo usuario encerra tudo.
    static boolean retainPlayer(boolean finishing,
            boolean musicKind, boolean wantPlay,
            boolean hasSong) {
        return !finishing && musicKind && wantPlay && hasSong;
    }

    static boolean sticky(boolean wantPlay,
            boolean stoppedByUser) {
        return wantPlay && !stoppedByUser;
    }

    /** Notificacao ongoing enquanto ha faixa carregada
     *  (tocando OU pausada): pausar nao pode deixar o
     *  sistema descartar a sessao e matar o servico. */
    static boolean ongoing(boolean hasSong,
            boolean stoppedByUser) {
        return hasSong && !stoppedByUser;
    }

    /** onTaskRemoved: arrastar dos recentes com musica
     *  querendo tocar reafirma foreground; pausado/parado
     *  nao ressuscita. */
    static boolean reassertOnTaskRemoved(boolean wantPlay,
            boolean stoppedByUser) {
        return wantPlay && !stoppedByUser;
    }
}
