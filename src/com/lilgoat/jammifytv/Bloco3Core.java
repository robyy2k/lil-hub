package com.lilgoat.jammifytv;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Logica pura do Bloco 3 + correcoes infantis v2.37.47, sem
 * Android: estado do topo/hero na troca de perfil, placeholder
 * de busca limpo, densidade das fileiras infantis do Droppi Cine,
 * estatisticas por perfil, compartilhamento saneado, colecoes
 * personalizadas e organizacao/pausa de downloads.
 *
 * Isolamento: estatisticas e colecoes moram em chave por
 * profileId dentro das preferencias da identidade ativa (o
 * cofre do AccountScope separa conta/convidado) E o texto
 * guardado carrega o profileId dono: leitura com dono
 * diferente devolve vazio, nunca o dado do outro perfil.
 * Downloads antigos sem dono nao sao apagados nem escondidos
 * do adulto; no infantil so aparecem se passarem no mesmo
 * criterio do catalogo (KidsProfileCore/Bloco2Core).
 */
final class Bloco3Core {
    private Bloco3Core() {}

    // ---------- topo / hero na troca de perfil ----------

    /** Selo do topo: so existe no perfil infantil. */
    static String headerBadge(boolean kids) {
        return kids ? "Infantil" : "";
    }
    /** Cor de destaque do topo/nav: infantil usa a cor viva
     *  propria, adulto o verde da skin. Devolve o nome do
     *  papel, quem pinta e a MainActivity. */
    static String headerAccentRole(boolean kids) {
        return kids ? "kids" : "skin";
    }
    /**
     * Cache do destaque (hero) so vale pro perfil que o
     * montou. Trocar de perfil invalida na hora: renderizar
     * o cache do adulto no infantil (ou o contrario) era o
     * vazamento do titulo adulto na Home apos a troca.
     */
    static boolean heroCacheValid(String cachedProfile,
            String currentProfile) {
        return cachedProfile != null && !cachedProfile.isEmpty()
            && cachedProfile.equals(currentProfile);
    }

    // ---------- placeholder da busca ----------

    /** Texto limpo do campo de busca, sem token de icone:
     *  o campo do celular e EditText puro e mostrava o token
     *  literal; o da TV usa o mesmo texto. */
    static String searchPlaceholder(String mode) {
        if ("cine".equals(mode))
            return "Filme, série, dorama, terror…";
        if ("tv".equals(mode)) return "Nome do canal…";
        if ("music".equals(mode))
            return "Música, álbum ou artista…";
        return "Filme, série, música ou canal…";
    }

    // ---------- densidade das fileiras infantis ----------

    /** Alvo de titulos permitidos por fileira infantil. */
    static final int KIDS_ROW_TARGET = 12;
    /** Abaixo disto a fileira infantil nao rende: fileira de
     *  1 titulo some em vez de fingir variedade (fileiras
     *  pessoais, Continuar/Minha lista/colecoes, nao passam
     *  por aqui). */
    static final int KIDS_ROW_MIN = 3;

    /**
     * Plano de consultas de uma fileira infantil: paginas do
     * genero pedido primeiro, depois fallbacks seguros do
     * mesmo tema (generos familia/animacao e buscas de
     * franquia), ate juntar KIDS_ROW_TARGET permitidos.
     * Cada item e {spec, skip}: spec "" = em alta, nome =
     * genero do catalogo, "search:termo" = busca. Nenhum
     * fallback afrouxa o filtro: tudo ainda passa por
     * KidsProfileCore.allowed() na agregacao.
     */
    static List<String[]> kidsCatalogPlan(String type,
            String genre) {
        List<String[]> plan = new ArrayList<>();
        boolean series = "series".equals(type);
        String g = genre == null ? "" : genre;
        if (!g.isEmpty()) {
            // Paginas rasas do genero primeiro; as fundas
            // (150/200) entram depois dos fallbacks seguros,
            // pra densidade chegar sem 5 buscas seguidas.
            for (int skip = 0; skip <= 100; skip += 50)
                plan.add(new String[]{g, String.valueOf(skip)});
        } else {
            // Em alta infantil: paginas do topo + generos
            // seguros, nao so o topo adulto filtrado.
            plan.add(new String[]{"", "0"});
            plan.add(new String[]{"", "50"});
            plan.add(new String[]{"Family", "0"});
            plan.add(new String[]{"Animation", "0"});
            plan.add(new String[]{"Family", "50"});
            plan.add(new String[]{"Animation", "50"});
        }
        if ("Comedy".equals(g)) {
            plan.add(new String[]{"search:family comedy", "0"});
            plan.add(new String[]{"search:animated comedy", "0"});
            plan.add(new String[]{"Family", "0"});
            plan.add(new String[]{"Animation", "0"});
            plan.add(new String[]{"search:disney pixar", "0"});
        } else if ("Animation".equals(g)) {
            plan.add(new String[]{"Family", "0"});
            plan.add(new String[]{"search:disney pixar", "0"});
            plan.add(new String[]{"search:family animation", "0"});
            plan.add(new String[]{"Fantasy", "0"});
        } else if ("Family".equals(g)) {
            plan.add(new String[]{"Animation", "0"});
            plan.add(new String[]{"search:disney pixar", "0"});
            plan.add(new String[]{"Adventure", "0"});
            plan.add(new String[]{"Fantasy", "0"});
        } else if (!g.isEmpty()) {
            plan.add(new String[]{"Family", "0"});
            plan.add(new String[]{"Animation", "0"});
            plan.add(new String[]{"search:family animation", "0"});
        } else {
            plan.add(new String[]{"search:disney pixar", "0"});
            plan.add(new String[]{
                series ? "search:animated series family"
                    : "search:family animation", "0"});
            plan.add(new String[]{"Adventure", "0"});
            plan.add(new String[]{"Fantasy", "0"});
            plan.add(new String[]{"Family", "100"});
            plan.add(new String[]{"Animation", "100"});
        }
        if (!g.isEmpty()) {
            plan.add(new String[]{g, "150"});
            plan.add(new String[]{g, "200"});
        }
        if (series) {
            plan.add(new String[]{"search:kids cartoon", "0"});
            plan.add(new String[]{"search:children animation", "0"});
        }
        // Dedupe mantendo ordem.
        List<String[]> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String[] p : plan)
            if (seen.add(p[0] + "|" + p[1])) out.add(p);
        return out;
    }

    /** Candidato de catalogo p/ agregacao testavel. */
    static final class Cand {
        String id = "", kind = "", title = "", genres = "";
        String ageRating = "";
        Cand(String id, String kind, String title,
                String genres, String ageRating) {
            this.id = id == null ? "" : id;
            this.kind = kind == null ? "" : kind;
            this.title = title == null ? "" : title;
            this.genres = genres == null ? "" : genres;
            this.ageRating = ageRating == null ? "" : ageRating;
        }
    }

    /**
     * Agrega paginas/consultas numa fileira infantil:
     * dedupe por id, fora o ja visto na tela, fora tudo que
     * o KidsProfileCore nao permite (denylist de sitcoms
     * inclusa), ate o alvo. Ordem de chegada preservada:
     * pagina do genero pedido vem antes do fallback.
     */
    static List<Cand> aggregateKids(List<List<Cand>> pages,
            Set<String> alreadySeen, int target) {
        List<Cand> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (alreadySeen != null) seen.addAll(alreadySeen);
        if (pages == null) return out;
        for (List<Cand> page : pages) {
            if (page == null) continue;
            for (Cand c : page) {
                if (out.size() >= target) return out;
                if (c == null || c.id.isEmpty()) continue;
                if (!seen.add(c.id)) continue;
                if (!KidsProfileCore.allowed(c.kind, c.title,
                        c.genres, c.ageRating)) continue;
                out.add(c);
            }
        }
        return out;
    }

    /** Fileira infantil rende? Pessoal sempre rende. */
    static boolean kidsRowShouldShow(int count,
            boolean personal) {
        return personal || count >= KIDS_ROW_MIN;
    }

    // ---------- estatisticas por perfil ----------

    static String statsKey(String profileId) {
        return "bloco3_stats_" + safeProfile(profileId);
    }
    static String collectionsKey(String profileId) {
        return "bloco3_collections_" + safeProfile(profileId);
    }
    private static String safeProfile(String profileId) {
        String p = profileId == null ? "" : profileId.trim();
        return p.isEmpty() ? "padrao" : p;
    }

    /**
     * Resumo local do perfil: segundos assistidos/ouvidos
     * por categoria, contagem de plays e generos mais
     * vistos. Texto v1 com dono; leitura de outro dono =
     * vazio (isolamento mesmo se a chave for copiada).
     */
    static final class Stats {
        String owner = "";
        long cineSec, musicSec, tvSec;
        long cinePlays, musicPlays, tvPlays;
        final Map<String, Long> genres =
            new LinkedHashMap<>();
        long totalSec() { return cineSec + musicSec + tvSec; }
    }

    /** Soma tempo tocando. Teto por chamada: tick atrasado
     *  ou relogio pulando nao infla o resumo. */
    static void statsAddSeconds(Stats st, String cat,
            long seconds, String genre) {
        if (st == null || seconds <= 0) return;
        long add = Math.min(seconds, 120);
        if (Bloco2Core.CAT_FILME.equals(cat)
                || Bloco2Core.CAT_SERIE.equals(cat))
            st.cineSec += add;
        else if (Bloco2Core.CAT_MUSICA.equals(cat))
            st.musicSec += add;
        else if (Bloco2Core.CAT_TV.equals(cat))
            st.tvSec += add;
        else return;
        String g = genreToken(genre);
        if (!g.isEmpty()) {
            Long cur = st.genres.get(g);
            st.genres.put(g, (cur == null ? 0 : cur) + add);
            // Teto de generos guardados: fica o maior tempo.
            if (st.genres.size() > 24) {
                String worst = null; long worstV = Long.MAX_VALUE;
                for (Map.Entry<String, Long> e
                        : st.genres.entrySet())
                    if (e.getValue() < worstV) {
                        worstV = e.getValue();
                        worst = e.getKey();
                    }
                if (worst != null) st.genres.remove(worst);
            }
        }
    }
    static void statsAddPlay(Stats st, String cat) {
        if (st == null) return;
        if (Bloco2Core.CAT_FILME.equals(cat)
                || Bloco2Core.CAT_SERIE.equals(cat))
            st.cinePlays++;
        else if (Bloco2Core.CAT_MUSICA.equals(cat))
            st.musicPlays++;
        else if (Bloco2Core.CAT_TV.equals(cat)) st.tvPlays++;
    }
    /** Primeiro genero da lista, normalizado p/ chave. */
    static String genreToken(String genres) {
        if (genres == null) return "";
        String first = genres.split("[,;/|]")[0];
        String t = KidsProfileCore.norm(first)
            .replaceAll("[^a-z0-9 ]", " ").trim()
            .replaceAll(" +", " ");
        return t.length() > 32 ? t.substring(0, 32).trim() : t;
    }
    static List<Map.Entry<String, Long>> topGenres(Stats st,
            int limit) {
        List<Map.Entry<String, Long>> out = new ArrayList<>();
        if (st != null) out.addAll(st.genres.entrySet());
        Collections.sort(out,
            new Comparator<Map.Entry<String, Long>>() {
                public int compare(Map.Entry<String, Long> a,
                        Map.Entry<String, Long> b) {
                    int c = Long.compare(b.getValue(),
                        a.getValue());
                    return c != 0 ? c
                        : a.getKey().compareTo(b.getKey());
                }});
        if (out.size() > limit)
            out = new ArrayList<>(out.subList(0, limit));
        return out;
    }
    static String formatStats(Stats st) {
        if (st == null) return "";
        StringBuilder b = new StringBuilder("v1");
        b.append("|owner=").append(enc(st.owner));
        b.append("|cine=").append(st.cineSec);
        b.append("|music=").append(st.musicSec);
        b.append("|tv=").append(st.tvSec);
        b.append("|cinePlays=").append(st.cinePlays);
        b.append("|musicPlays=").append(st.musicPlays);
        b.append("|tvPlays=").append(st.tvPlays);
        for (Map.Entry<String, Long> e : st.genres.entrySet())
            b.append("|g:").append(enc(e.getKey()))
                .append("=").append(e.getValue());
        return b.toString();
    }
    static Stats parseStats(String raw, String profileId) {
        Stats st = new Stats();
        st.owner = safeProfile(profileId);
        if (raw == null || raw.isEmpty()) return st;
        String owner = null;
        for (String part : raw.split("\\|")) {
            int eq = part.indexOf('=');
            if (eq <= 0) continue;
            String k = part.substring(0, eq);
            String v = part.substring(eq + 1);
            try {
                if (k.equals("owner")) owner = dec(v);
                else if (k.equals("cine"))
                    st.cineSec = Math.max(0, Long.parseLong(v));
                else if (k.equals("music"))
                    st.musicSec = Math.max(0, Long.parseLong(v));
                else if (k.equals("tv"))
                    st.tvSec = Math.max(0, Long.parseLong(v));
                else if (k.equals("cinePlays"))
                    st.cinePlays = Math.max(0, Long.parseLong(v));
                else if (k.equals("musicPlays"))
                    st.musicPlays = Math.max(0, Long.parseLong(v));
                else if (k.equals("tvPlays"))
                    st.tvPlays = Math.max(0, Long.parseLong(v));
                else if (k.startsWith("g:"))
                    st.genres.put(dec(k.substring(2)),
                        Math.max(0, Long.parseLong(v)));
            } catch (Exception ignored) {}
        }
        // Dono diferente do perfil atual: nao e deste perfil.
        if (owner == null || !owner.equals(st.owner)) {
            Stats empty = new Stats();
            empty.owner = st.owner;
            return empty;
        }
        return st;
    }
    /** "2h 15min", "45min", "menos de 1min". */
    static String formatDuration(long seconds) {
        if (seconds < 60) return "menos de 1min";
        long min = seconds / 60;
        if (min < 60) return min + "min";
        long h = min / 60, m = min % 60;
        return m == 0 ? h + "h" : h + "h " + m + "min";
    }

    // ---------- compartilhamento saneado ----------

    /**
     * Texto de compartilhar: titulo + apoio + link publico
     * conhecido, nada mais. URL colada no titulo/apoio sai,
     * link so entra se for YouTube (id de 11) ou IMDb
     * (tt+digitos) montado aqui -- nunca URL de fonte,
     * addon, token ou endereco pessoal.
     */
    static String shareText(String title, String sub,
            String publicLink) {
        StringBuilder b = new StringBuilder();
        String t = stripUrls(title);
        String s = stripUrls(sub);
        if (!t.isEmpty()) b.append(t);
        if (!s.isEmpty()) {
            if (b.length() > 0) b.append(" — ");
            b.append(s);
        }
        String link = safePublicLink(publicLink);
        if (!link.isEmpty()) {
            if (b.length() > 0) b.append('\n');
            b.append(link);
        }
        if (b.length() > 0) b.append("\nDroppi");
        String out = b.toString().trim();
        return out.length() > 600
            ? out.substring(0, 600).trim() : out;
    }
    static String youtubeLink(String videoId) {
        String id = videoId == null ? "" : videoId.trim();
        return id.matches("[A-Za-z0-9_-]{11}")
            ? "https://www.youtube.com/watch?v=" + id : "";
    }
    static String imdbLink(String imdbId) {
        String id = imdbId == null ? "" : imdbId.trim();
        return id.matches("tt[0-9]{5,12}")
            ? "https://www.imdb.com/title/" + id + "/" : "";
    }
    /** Aceita so os dois formatos publicos acima, exatos. */
    static String safePublicLink(String link) {
        if (link == null) return "";
        String l = link.trim();
        if (l.matches(
                "https://www\\.youtube\\.com/watch\\?v=[A-Za-z0-9_-]{11}"))
            return l;
        if (l.matches("https://www\\.imdb\\.com/title/tt[0-9]{5,12}/"))
            return l;
        return "";
    }
    static String stripUrls(String s) {
        if (s == null) return "";
        String out = s.replaceAll(
            "(?i)\\b(?:https?://|www\\.)\\S+", " ");
        out = out.replaceAll("[\\u0000-\\u001F\\u007F]", " ");
        return out.replaceAll(" +", " ").trim();
    }
    /** Colecao compartilhada: nome + titulos, sem link de
     *  item nenhum (fonte/addon nunca viaja). */
    static String shareCollectionText(String name,
            List<String> titles) {
        StringBuilder b = new StringBuilder();
        String n = stripUrls(name);
        b.append(n.isEmpty() ? "Coleção" : n);
        int shown = 0;
        if (titles != null) for (String t : titles) {
            if (shown >= 20) break;
            String clean = stripUrls(t);
            if (clean.isEmpty()) continue;
            b.append("\n· ").append(clean);
            shown++;
        }
        if (titles != null && titles.size() > shown)
            b.append("\n· e mais ")
                .append(titles.size() - shown);
        b.append("\nDroppi");
        String out = b.toString();
        return out.length() > 1200
            ? out.substring(0, 1200).trim() : out;
    }

    // ---------- colecoes personalizadas ----------

    static final class CollItem {
        String kind = "";   // movie|series|music|tv
        String id = "", title = "", sub = "", image = "";
        String genres = "", ageRating = "";
        CollItem() {}
        CollItem(String kind, String id, String title,
                String sub, String image, String genres,
                String ageRating) {
            this.kind = kind == null ? "" : kind;
            this.id = id == null ? "" : id;
            this.title = title == null ? "" : title;
            this.sub = sub == null ? "" : sub;
            this.image = image == null ? "" : image;
            this.genres = genres == null ? "" : genres;
            this.ageRating = ageRating == null ? "" : ageRating;
        }
        String key() { return kind + "|" + id; }
    }
    static final class Collection {
        String id = "", name = "";
        long createdAt = 0;
        final List<CollItem> items = new ArrayList<>();
    }

    static String cleanCollectionName(String name) {
        String n = stripUrls(name);
        if (n.length() > 60) n = n.substring(0, 60).trim();
        return n;
    }
    static Collection createCollection(
            List<Collection> all, String name, long nowMs) {
        String clean = cleanCollectionName(name);
        if (clean.isEmpty() || all == null) return null;
        Collection c = new Collection();
        c.id = "c" + nowMs + "_" + all.size();
        c.name = clean;
        c.createdAt = nowMs;
        all.add(0, c);
        return c;
    }
    static boolean renameCollection(Collection c, String name) {
        String clean = cleanCollectionName(name);
        if (c == null || clean.isEmpty()) return false;
        c.name = clean;
        return true;
    }
    static boolean deleteCollection(List<Collection> all,
            String id) {
        if (all == null || id == null) return false;
        for (int i = 0; i < all.size(); i++)
            if (id.equals(all.get(i).id)) {
                all.remove(i);
                return true;
            }
        return false;
    }
    /** Adiciona sem duplicar (mesmo kind+id). */
    static boolean addToCollection(Collection c, CollItem it) {
        if (c == null || it == null || it.id.isEmpty()
                || it.title.isEmpty()) return false;
        for (CollItem x : c.items)
            if (x.key().equals(it.key())) return false;
        c.items.add(it);
        return true;
    }
    static boolean removeFromCollection(Collection c,
            String kind, String id) {
        if (c == null) return false;
        String key = (kind == null ? "" : kind) + "|"
            + (id == null ? "" : id);
        for (int i = 0; i < c.items.size(); i++)
            if (c.items.get(i).key().equals(key)) {
                c.items.remove(i);
                return true;
            }
        return false;
    }
    /** Item pode aparecer neste perfil? Infantil so o
     *  permitido, pelo mesmo criterio de cada tipo. */
    static boolean collItemVisible(CollItem it, boolean kids) {
        if (it == null) return false;
        if (!kids) return true;
        if ("music".equals(it.kind))
            return KidsProfileCore.musicAllowed(it.title,
                it.sub, "");
        if ("tv".equals(it.kind))
            return Bloco2Core.tvKidsAllowed(it.title, it.sub);
        return KidsProfileCore.allowed(it.kind, it.title,
            it.genres, it.ageRating);
    }
    static List<CollItem> visibleItems(Collection c,
            boolean kids) {
        List<CollItem> out = new ArrayList<>();
        if (c != null) for (CollItem it : c.items)
            if (collItemVisible(it, kids)) out.add(it);
        return out;
    }

    /**
     * Texto guardado: linhas "v1|owner=..." +
     * "col|id|nome|criadaEm" + "item|colId|kind|id|titulo|
     * apoio|imagem|generos|idade", campos URL-encoded.
     * Imagem so http(s) publico sem query sensivel: query
     * sai (capa nao precisa de token pra mostrar).
     */
    static String formatCollections(List<Collection> all,
            String profileId) {
        StringBuilder b = new StringBuilder("v1|owner=")
            .append(enc(safeProfile(profileId)));
        if (all != null) for (Collection c : all) {
            b.append("\ncol|").append(enc(c.id)).append('|')
                .append(enc(c.name)).append('|')
                .append(c.createdAt);
            for (CollItem it : c.items)
                b.append("\nitem|").append(enc(c.id))
                    .append('|').append(enc(it.kind))
                    .append('|').append(enc(it.id))
                    .append('|').append(enc(it.title))
                    .append('|').append(enc(it.sub))
                    .append('|').append(enc(safeImage(it.image)))
                    .append('|').append(enc(it.genres))
                    .append('|').append(enc(it.ageRating));
        }
        return b.toString();
    }
    static List<Collection> parseCollections(String raw,
            String profileId) {
        List<Collection> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return out;
        String[] lines = raw.split("\n");
        String owner = null;
        Map<String, Collection> byId = new HashMap<>();
        for (String line : lines) {
            String[] p = line.split("\\|", -1);
            if (p.length >= 2 && p[0].equals("v1")
                    && p[1].startsWith("owner="))
                owner = dec(p[1].substring(6));
            else if (p.length >= 4 && p[0].equals("col")) {
                Collection c = new Collection();
                c.id = dec(p[1]);
                c.name = cleanCollectionName(dec(p[2]));
                try { c.createdAt = Long.parseLong(p[3]); }
                catch (Exception ignored) {}
                if (!c.id.isEmpty() && !c.name.isEmpty()) {
                    out.add(c);
                    byId.put(c.id, c);
                }
            } else if (p.length >= 9 && p[0].equals("item")) {
                Collection c = byId.get(dec(p[1]));
                if (c == null) continue;
                CollItem it = new CollItem(dec(p[2]), dec(p[3]),
                    dec(p[4]), dec(p[5]), safeImage(dec(p[6])),
                    dec(p[7]), dec(p[8]));
                if (!it.id.isEmpty() && !it.title.isEmpty())
                    addToCollection(c, it);
            }
        }
        // Dono diferente: colecao de outro perfil nao entra.
        if (owner == null
                || !owner.equals(safeProfile(profileId)))
            return new ArrayList<>();
        return out;
    }
    static String safeImage(String image) {
        if (image == null) return "";
        String i = image.trim();
        if (!i.startsWith("https://")
                && !i.startsWith("http://")) return "";
        int q = i.indexOf('?');
        if (q >= 0) i = i.substring(0, q);
        return i.length() > 500 ? "" : i;
    }

    // ---------- downloads inteligentes ----------

    static final String DL_MUSIC = "music";
    static final String DL_MOVIE = "movie";

    /** Entrada de download ja lida do indice existente. */
    static final class DlEntry {
        String kind = "";       // music|movie
        String id = "", title = "", sub = "";
        String state = "";      // downloading|done|failed|paused
        int pct = 0;
        long size = 0, at = 0;
        String profile = "";    // "" = legado sem dono
        String genres = "", ageRating = "";
        boolean automatic = false; // download inteligente
    }

    /**
     * Download aparece neste perfil? Dono gravado diferente
     * nao aparece. Legado sem dono: adulto ve (nada some),
     * infantil so se o titulo passar no criterio. Com dono
     * igual no infantil, o criterio continua valendo.
     */
    static boolean downloadVisible(DlEntry e,
            String profileId, boolean kids) {
        if (e == null) return false;
        String pid = safeProfile(profileId);
        if (!e.profile.isEmpty() && !e.profile.equals(pid))
            return false;
        if (!kids) return true;
        if (DL_MUSIC.equals(e.kind))
            return KidsProfileCore.musicAllowed(e.title,
                e.sub, "");
        return KidsProfileCore.allowed("movie", e.title,
            e.genres, e.ageRating);
    }
    /** Resumo por tipo: {musicas, filmes, bytesMusica,
     *  bytesFilme, baixando, pausados, falhos}. */
    static long[] downloadSummary(List<DlEntry> entries) {
        long[] out = new long[7];
        if (entries == null) return out;
        for (DlEntry e : entries) {
            if (e == null) continue;
            if (DL_MUSIC.equals(e.kind)) {
                out[0]++; out[2] += Math.max(0, e.size);
            } else {
                out[1]++; out[3] += Math.max(0, e.size);
            }
            if ("downloading".equals(e.state)) out[4]++;
            else if ("paused".equals(e.state)) out[5]++;
            else if ("failed".equals(e.state)) out[6]++;
        }
        return out;
    }
    /** Ordena p/ tela: baixando, pausado, pronto, falho;
     *  dentro do grupo, recente primeiro. */
    static List<DlEntry> sortDownloads(List<DlEntry> in) {
        List<DlEntry> out = new ArrayList<>();
        if (in != null) out.addAll(in);
        Collections.sort(out, new Comparator<DlEntry>() {
            public int compare(DlEntry a, DlEntry b) {
                int c = Integer.compare(stateRank(a.state),
                    stateRank(b.state));
                return c != 0 ? c : Long.compare(b.at, a.at);
            }});
        return out;
    }
    private static int stateRank(String state) {
        if ("downloading".equals(state)) return 0;
        if ("paused".equals(state)) return 1;
        if ("done".equals(state)) return 2;
        return 3;
    }
    static String downloadStateLabel(DlEntry e) {
        if (e == null) return "";
        if ("downloading".equals(e.state))
            return "Baixando… " + Math.max(0,
                Math.min(100, e.pct)) + "%";
        if ("paused".equals(e.state))
            return "Pausado em " + Math.max(0,
                Math.min(100, e.pct)) + "%";
        if ("failed".equals(e.state)) return "Não concluiu";
        return "Pronto offline";
    }
    static String formatBytes(long bytes) {
        if (bytes < 1024) return Math.max(0, bytes) + " B";
        if (bytes < 1024 * 1024)
            return Math.max(1, bytes / 1024) + " KB";
        if (bytes < 1024L * 1024 * 1024)
            return String.format(java.util.Locale.US,
                "%.0f MB", bytes / 1048576.0);
        return String.format(java.util.Locale.US,
            "%.1f GB", bytes / 1073741824.0);
    }

    // ---------- codec de campo ----------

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
