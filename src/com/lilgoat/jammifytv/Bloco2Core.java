package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Logica pura do Bloco 2 (sem Android): home personalizavel
 * por perfil, historico unificado isolado, agrupamento da
 * busca universal com filtro infantil e decisoes do modo
 * internet fraca. A MainActivity so monta tela e persiste;
 * toda regra que pode vazar perfil, esconder secao errada ou
 * fingir qualidade leve mora aqui e e testavel em /tmp.
 *
 * Home: o layout guardado e texto curto
 * "v1|ordem=hero,atalhos,...|ocultas=...|fixos=music,tv".
 * Chave: home_layout_<profileId> (cofre por identidade isola
 * conta/convidado; o profileId isola perfis da mesma conta).
 * Padrao = home limpa de sempre (destaque + atalhos); as
 * fileiras extras nascem ocultas e a pessoa mostra se quiser.
 *
 * Historico: entrada so aparece se o dono gravado for
 * exatamente o perfil atual. Entrada antiga sem dono nao
 * entra na tela unificada (dono ambiguo nao vira dono de
 * todo mundo) e perfil infantil ainda passa pelo
 * KidsProfileCore em filme/serie/musica e pela regra de
 * canal infantil em TV ao vivo.
 *
 * Internet fraca: decisao honesta -- teto de altura so
 * limita o que a fonte adaptativa oferece e a pontuacao de
 * fonte prefere a versao leve quando ela existe; fonte
 * unica pesada continua pesada (nada de fingir 720p).
 */
final class Bloco2Core {
    private Bloco2Core() {}

    // ---------- home personalizavel ----------

    static final String[] SECTION_IDS = {
        "hero", "atalhos", "fixos", "continuar", "recentes",
        "tvfav", "historico", "busca"};
    static final String[] SECTION_LABELS = {
        "Destaque do Droppi Cine", "Atalhos principais",
        "Atalhos fixados", "Continuar assistindo",
        "Ouvido recentemente", "Canais favoritos",
        "Histórico", "Busca rápida"};
    // Nascem ocultas: a home limpa atual nao muda sozinha.
    private static final String[] DEFAULT_HIDDEN = {
        "continuar", "recentes", "tvfav", "historico", "busca"};
    static final String[] PIN_IDS = {
        "music", "lilcine", "tv", "radio", "library",
        "search", "history", "settings"};
    static final String[] PIN_LABELS = {
        "Música", "Droppi Cine", "TV ao vivo", "Rádio",
        "Biblioteca", "Buscar", "Histórico", "Ajustes"};
    static final int MAX_PINS = 6;

    static String sectionLabel(String id) {
        for (int i = 0; i < SECTION_IDS.length; i++)
            if (SECTION_IDS[i].equals(id)) return SECTION_LABELS[i];
        return id == null ? "" : id;
    }
    static String pinLabel(String id) {
        for (int i = 0; i < PIN_IDS.length; i++)
            if (PIN_IDS[i].equals(id)) return PIN_LABELS[i];
        return id == null ? "" : id;
    }
    private static boolean known(String[] ids, String id) {
        if (id == null) return false;
        for (String x : ids) if (x.equals(id)) return true;
        return false;
    }
    /** Secao pode existir no perfil infantil? Conteudo de
     *  cada uma ainda passa pelo filtro infantil na tela. */
    static boolean sectionKidsAllowed(String id) {
        return known(SECTION_IDS, id);
    }
    /** Atalho fixado no infantil: radio/biblioteca/ajustes
     *  ficam fora (conteudo e configuracao de adulto). */
    static boolean pinKidsAllowed(String id) {
        return "music".equals(id) || "lilcine".equals(id)
            || "tv".equals(id) || "search".equals(id)
            || "history".equals(id);
    }

    static final class HomeLayout {
        final List<String> order = new ArrayList<>();
        final Set<String> hidden = new HashSet<>();
        final List<String> pins = new ArrayList<>();
    }

    static HomeLayout defaultLayout() {
        HomeLayout l = new HomeLayout();
        for (String id : SECTION_IDS) l.order.add(id);
        for (String id : DEFAULT_HIDDEN) l.hidden.add(id);
        return l;
    }
    static String defaultLayoutText() {
        return formatLayout(defaultLayout());
    }

    private static List<String> splitCsv(String s) {
        List<String> out = new ArrayList<>();
        if (s == null) return out;
        for (String p : s.split(",")) {
            String t = p.trim();
            if (!t.isEmpty()) out.add(t);
        }
        return out;
    }
    private static String joinCsv(List<String> ids) {
        StringBuilder b = new StringBuilder();
        for (String id : ids) {
            if (b.length() > 0) b.append(',');
            b.append(id);
        }
        return b.toString();
    }

    /**
     * Le o layout guardado saneando tudo: id desconhecido e
     * duplicado caem, secao que falta entra no fim da ordem
     * (oculta se nasceu oculta), fixo desconhecido/duplicado
     * cai e o teto de fixos vale. Texto vazio/quebrado =
     * padrao. Nunca devolve ordem vazia.
     */
    static HomeLayout parseLayout(String raw) {
        if (raw == null || raw.trim().isEmpty())
            return defaultLayout();
        String orderRaw = null, hiddenRaw = null, pinsRaw = null;
        for (String part : raw.split("\\|")) {
            String p = part.trim();
            if (p.startsWith("ordem="))
                orderRaw = p.substring(6);
            else if (p.startsWith("ocultas="))
                hiddenRaw = p.substring(8);
            else if (p.startsWith("fixos="))
                pinsRaw = p.substring(6);
        }
        if (orderRaw == null && hiddenRaw == null
                && pinsRaw == null)
            return defaultLayout();
        HomeLayout l = new HomeLayout();
        Set<String> seen = new HashSet<>();
        for (String id : splitCsv(orderRaw))
            if (known(SECTION_IDS, id) && seen.add(id))
                l.order.add(id);
        for (String id : SECTION_IDS)
            if (seen.add(id)) {
                l.order.add(id);
                // Secao nova (app atualizado) nasce como no
                // padrao, sem aparecer sozinha na home pronta.
                for (String h : DEFAULT_HIDDEN)
                    if (h.equals(id)) l.hidden.add(id);
            }
        for (String id : splitCsv(hiddenRaw))
            if (known(SECTION_IDS, id)) l.hidden.add(id);
        Set<String> pinSeen = new HashSet<>();
        for (String id : splitCsv(pinsRaw))
            if (known(PIN_IDS, id) && pinSeen.add(id)
                    && l.pins.size() < MAX_PINS)
                l.pins.add(id);
        return l;
    }

    static String formatLayout(HomeLayout l) {
        if (l == null) return defaultLayoutText();
        List<String> hidden = new ArrayList<>();
        for (String id : l.order)
            if (l.hidden.contains(id)) hidden.add(id);
        return "v1|ordem=" + joinCsv(l.order)
            + "|ocultas=" + joinCsv(hidden)
            + "|fixos=" + joinCsv(l.pins);
    }

    /** Move uma secao pra cima (-1) ou pra baixo (+1).
     *  Devolve a posicao nova, ou -1 se nao moveu (ponta ou
     *  id desconhecido): o editor mantem o foco nela. */
    static int moveSection(HomeLayout l, String id, int dir) {
        if (l == null || dir == 0) return -1;
        int i = l.order.indexOf(id);
        int j = i + (dir < 0 ? -1 : 1);
        if (i < 0 || j < 0 || j >= l.order.size()) return -1;
        Collections.swap(l.order, i, j);
        return j;
    }
    /** Mostra/oculta. Devolve true se ficou visivel. */
    static boolean toggleSection(HomeLayout l, String id) {
        if (l == null || !known(SECTION_IDS, id)) return false;
        if (l.hidden.remove(id)) return true;
        l.hidden.add(id);
        return false;
    }
    /** Fixa/desfixa atalho. Devolve true se ficou fixado;
     *  teto cheio nao fixa (false sem mexer nos outros). */
    static boolean togglePin(HomeLayout l, String id) {
        if (l == null || !known(PIN_IDS, id)) return false;
        if (l.pins.remove(id)) return false;
        if (l.pins.size() >= MAX_PINS) return false;
        l.pins.add(id);
        return true;
    }
    static boolean isDefault(HomeLayout l) {
        return formatLayout(l).equals(defaultLayoutText());
    }

    /** Secoes visiveis na ordem, ja sem o que o infantil
     *  nao pode ver. "fixos" sem nenhum fixo permitido nao
     *  rende bloco vazio. */
    static List<String> visibleSections(HomeLayout l,
            boolean kids) {
        List<String> out = new ArrayList<>();
        if (l == null) return out;
        for (String id : l.order) {
            if (l.hidden.contains(id)) continue;
            if (kids && !sectionKidsAllowed(id)) continue;
            if ("fixos".equals(id)
                    && visiblePins(l, kids).isEmpty()) continue;
            out.add(id);
        }
        return out;
    }
    static List<String> visiblePins(HomeLayout l, boolean kids) {
        List<String> out = new ArrayList<>();
        if (l == null) return out;
        for (String id : l.pins)
            if (!kids || pinKidsAllowed(id)) out.add(id);
        return out;
    }
    static String homeLayoutKey(String profileId) {
        String p = profileId == null || profileId.trim().isEmpty()
            ? "padrao" : profileId.trim();
        return "home_layout_" + p;
    }

    // ---------- canal de TV no infantil ----------

    /**
     * Canal pode aparecer no perfil infantil? Lado seguro,
     * igual musica/Droppi Cine: precisa de sinal infantil
     * conhecido no nome ou na categoria (infantil, kids,
     * desenho, cartoon, gloob, nick jr...) e nenhum sinal
     * adulto forte. Canal aberto de familia (Globo, SBT)
     * sem sinal infantil fica fora: a grade dele nao e
     * infantil. Categoria "Kids" da fonte vale como sinal.
     */
    static boolean tvKidsAllowed(String title, String category) {
        String t = " " + KidsProfileCore.norm(title)
            .replaceAll("[^a-z0-9]+", " ").trim() + " ";
        String c = " " + KidsProfileCore.norm(category)
            .replaceAll("[^a-z0-9]+", " ").trim() + " ";
        String all = t + c;
        String[] blocked = {
            "adulto", "adult", "erotic", "porn", "terror",
            "horror", "noticias", "news", "jornal", "esporte",
            "sports", "futebol", "novela", "reality",
            "talk show", "crime", "guerra", "war "};
        for (String b : blocked)
            if (all.contains(" " + b)) return false;
        String[] signal = {
            "infantil", "infantis", "kids", "criancas",
            "crianca", "desenho", "desenhos", "cartoon",
            "gloob", "nick jr", "nickelodeon",
            "discovery kids", "cartoon network", "boomerang",
            "baby tv", "duck tv", "cbeebies", "pbs kids",
            "toon", "animacao infantil", "familia infantil"};
        for (String s : signal)
            if (all.contains(" " + s)) return true;
        return false;
    }

    // ---------- historico unificado ----------

    static final String CAT_FILME = "filme";
    static final String CAT_SERIE = "serie";
    static final String CAT_MUSICA = "musica";
    static final String CAT_TV = "tv";
    static final String[] HISTORY_CATS = {
        CAT_FILME, CAT_SERIE, CAT_MUSICA, CAT_TV};
    static String historyCatLabel(String cat) {
        if (CAT_FILME.equals(cat)) return "Filmes";
        if (CAT_SERIE.equals(cat)) return "Séries";
        if (CAT_MUSICA.equals(cat)) return "Músicas";
        if (CAT_TV.equals(cat)) return "TV ao vivo";
        return "Tudo";
    }

    /** Uma entrada do historico, ja com dono. kind/genres/
     *  ageRating sao os sinais que o filtro infantil usa;
     *  sub e o texto de apoio (artista, categoria, falta). */
    static final class HistoryEntry {
        String cat = "", id = "", title = "", sub = "";
        String image = "", owner = "", kind = "";
        String genres = "", ageRating = "";
        long at = 0;
        HistoryEntry() {}
        HistoryEntry(String cat, String id, String title,
                String sub, String owner, long at) {
            this.cat = cat == null ? "" : cat;
            this.id = id == null ? "" : id;
            this.title = title == null ? "" : title;
            this.sub = sub == null ? "" : sub;
            this.owner = owner == null ? "" : owner;
            this.at = at;
        }
        String key() { return cat + "|" + id; }
    }

    static boolean historyKidsAllowed(HistoryEntry e) {
        if (e == null) return false;
        if (CAT_MUSICA.equals(e.cat))
            return KidsProfileCore.musicAllowed(
                e.title, e.sub, "");
        if (CAT_TV.equals(e.cat))
            return tvKidsAllowed(e.title, e.sub);
        String kind = e.kind == null || e.kind.isEmpty()
            ? (CAT_SERIE.equals(e.cat) ? "series" : "movie")
            : e.kind;
        return KidsProfileCore.allowed(kind, e.title,
            e.genres, e.ageRating);
    }

    /**
     * Filtro do historico: dono EXATO (sem dono ou de outro
     * perfil/convidado nunca entra), categoria ("tudo" ou
     * uma das quatro), busca rapida no titulo/apoio e, no
     * infantil, so o permitido. Recente primeiro; sem data
     * (historico antigo de musica) vai pro fim mantendo a
     * ordem de entrada entre si.
     */
    static List<HistoryEntry> filterHistory(
            List<HistoryEntry> in, String currentProfile,
            String cat, String query, boolean kids) {
        List<HistoryEntry> out = new ArrayList<>();
        if (in == null || currentProfile == null
                || currentProfile.isEmpty()) return out;
        String q = KidsProfileCore.norm(query);
        for (HistoryEntry e : in) {
            if (e == null || !currentProfile.equals(e.owner))
                continue;
            if (cat != null && !"tudo".equals(cat)
                    && !cat.equals(e.cat)) continue;
            if (!q.isEmpty()) {
                String hay = KidsProfileCore.norm(
                    e.title + " " + e.sub);
                boolean ok = true;
                for (String tok : q.split(" "))
                    if (!tok.isEmpty() && !hay.contains(tok))
                        ok = false;
                if (!ok) continue;
            }
            if (kids && !historyKidsAllowed(e)) continue;
            out.add(e);
        }
        Collections.sort(out, new Comparator<HistoryEntry>() {
            public int compare(HistoryEntry a, HistoryEntry b) {
                return Long.compare(b.at, a.at);
            }});
        return out;
    }
    /** Contagem por categoria ja filtrada (dono + infantil),
     *  pra rotulo dos chips sem vazar numero de outro. */
    static int historyCount(List<HistoryEntry> in,
            String currentProfile, String cat, boolean kids) {
        return filterHistory(in, currentProfile, cat, "", kids)
            .size();
    }
    static String tvHistoryKey(String profileId) {
        String p = profileId == null || profileId.trim().isEmpty()
            ? "padrao" : profileId.trim();
        return "tv_history_" + p;
    }
    static String historyAtKey(String profileId) {
        String p = profileId == null || profileId.trim().isEmpty()
            ? "padrao" : profileId.trim();
        return "history_at_" + p;
    }

    // ---------- busca universal ----------

    static final String[] SEARCH_CATS = {
        CAT_FILME, CAT_SERIE, CAT_MUSICA, CAT_TV};
    static String searchCatLabel(String cat) {
        return historyCatLabel(cat);
    }
    /** Resultado bruto de uma categoria, antes de agrupar. */
    static final class SearchHit {
        String cat = "", id = "", title = "", sub = "";
        String kind = "", genres = "", ageRating = "";
        SearchHit() {}
        SearchHit(String cat, String id, String title,
                String sub) {
            this.cat = cat == null ? "" : cat;
            this.id = id == null ? "" : id;
            this.title = title == null ? "" : title;
            this.sub = sub == null ? "" : sub;
        }
    }
    static boolean searchKidsAllowed(SearchHit h) {
        if (h == null) return false;
        if (CAT_MUSICA.equals(h.cat))
            return KidsProfileCore.musicAllowed(
                h.title, h.sub, "");
        if (CAT_TV.equals(h.cat))
            return tvKidsAllowed(h.title, h.sub);
        String kind = h.kind == null || h.kind.isEmpty()
            ? (CAT_SERIE.equals(h.cat) ? "series" : "movie")
            : h.kind;
        return KidsProfileCore.allowed(kind, h.title,
            h.genres, h.ageRating);
    }
    /**
     * Agrupa na ordem Filmes, Series, Musicas, TV ao vivo,
     * dedupe por categoria+id (sem id, titulo normalizado),
     * filtro infantil em TODAS as categorias e teto por
     * categoria. Categoria vazia continua no mapa (lista
     * vazia) pra tela dizer "nada aqui" sem sumir o grupo.
     * A ordem dentro do grupo e a da fonte (ranking dela).
     */
    static java.util.Map<String, List<SearchHit>> groupSearch(
            List<SearchHit> in, boolean kids, int perCatLimit) {
        java.util.Map<String, List<SearchHit>> out =
            new java.util.LinkedHashMap<>();
        for (String c : SEARCH_CATS)
            out.put(c, new ArrayList<SearchHit>());
        if (in == null) return out;
        Set<String> seen = new HashSet<>();
        int limit = perCatLimit <= 0 ? 12 : perCatLimit;
        for (SearchHit h : in) {
            if (h == null || !out.containsKey(h.cat)) continue;
            if (kids && !searchKidsAllowed(h)) continue;
            String dedupe = h.cat + "|"
                + (!h.id.isEmpty() ? h.id
                    : KidsProfileCore.norm(h.title));
            if (!seen.add(dedupe)) continue;
            List<SearchHit> bucket = out.get(h.cat);
            if (bucket.size() < limit) bucket.add(h);
        }
        return out;
    }
    static boolean searchAllEmpty(
            java.util.Map<String, List<SearchHit>> grouped) {
        if (grouped == null) return true;
        for (List<SearchHit> v : grouped.values())
            if (v != null && !v.isEmpty()) return false;
        return true;
    }

    // ---------- internet fraca ----------

    /** Teto de altura do video: fraco limita a 720p o que a
     *  fonte adaptativa oferece; teto menor do usuario
     *  continua mandando. */
    static int weakMaxVideoHeight(int userCap, boolean weak) {
        int cap = userCap <= 0 ? 2160 : userCap;
        return weak ? Math.min(cap, 720) : cap;
    }
    /** Qualidade preferida efetiva p/ pontuar fonte:
     *  3 = ate 720p leve. Fraco prefere a versao leve
     *  quando a fonte oferece uma; sem versao leve, a
     *  pontuacao so ordena, nao inventa qualidade. */
    static int weakQualityPref(int userPref, boolean weak) {
        return weak ? 3 : userPref;
    }
    /** Audio efetivo: 1 = economica. */
    static int weakAudioPref(int userPref, boolean weak) {
        return weak ? 1 : userPref;
    }
    /** Videoclipe efetivo: teto 480p (2) no fraco, sem
     *  subir qualidade que o usuario ja limitou. */
    static int weakClipPref(int userPref, boolean weak) {
        if (!weak) return userPref;
        // 0 auto, 1=720, 2=480, 3=360, 4=1080, 5=maxima
        return userPref == 3 ? 3 : 2;
    }
    /** Miniatura: alvo menor no fraco (menos bytes/decode
     *  em lista longa); capa grande de detalhe tambem cai
     *  pro teto, sem esticar alem do que baixou. */
    static int weakImageTarget(int targetW, boolean weak) {
        if (!weak || targetW <= 0) return targetW;
        return Math.min(targetW, 320);
    }
    /** Proximas pre-carregadas: fraco so a imediata. */
    static int weakPreloadCount(int normal, boolean weak) {
        return weak ? Math.min(normal, 1) : normal;
    }
    /** Resultados por categoria na busca universal. */
    static int weakSearchPerCat(boolean weak) {
        return weak ? 6 : 12;
    }
    /** Espera antes de buscar digitando: fraco junta mais
     *  letras antes de ir na rede (menos pedidos). */
    static long weakDebounceMs(long normalMs, boolean weak) {
        return weak ? Math.max(normalMs, 450) : normalMs;
    }
    /** Tolerancia de buffering antes de trocar de fonte:
     *  fraco espera mais a reconexao. Quem chama continua
     *  passando pelo PlayerGuardCore pos-seek (a graca dele
     *  segue sendo o piso, nunca encurtada daqui). */
    static long weakStallMs(long normalMs, boolean weak) {
        return weak ? normalMs + 8000 : normalMs;
    }
    /** Perfil de buffer efetivo: fraco sobe pra estavel
     *  (2) mesmo se o ajuste estiver em rapido. Vale ao
     *  reabrir (o player nasce com o perfil), igual ao
     *  ajuste de buffer que ja existia. */
    static int weakBufferProfile(int userProfile, boolean weak) {
        return weak ? Math.max(userProfile, 2) : userProfile;
    }
}
