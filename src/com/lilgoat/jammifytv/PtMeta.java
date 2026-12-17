package com.lilgoat.jammifytv;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Metadados em portugues (pedido dele 17/12): titulo PT-BR igual
 * Netflix quando existe e sinopse PT-BR pra todo filme/serie/
 * dorama/K-drama/C-drama, inclusive quando o catalogo nao traz
 * sinopse nenhuma.
 *
 * Cadeia (sem chave pessoal embutida):
 *  1. Addon publico do TMDB configurado pt-BR (meta pelo ID do
 *     IMDb/tmdb, busca pelo titulo original) — titulo e sinopse
 *     oficiais em PT-BR na maioria dos casos.
 *  2. Wikidata + Wikipedia PT pelo ID do IMDb.
 *  3. Sinopse completa do Cinemeta/TVmaze traduzida.
 *  4. Traducao da sinopse que veio no catalogo.
 *  5. Sinopse gerada em PT a partir dos dados reais (genero,
 *     ano, duracao, nota) — nunca "sem sinopse" e nunca ingles.
 * Titulo sem versao PT conhecida fica o original (a Netflix
 * tambem mantem varios, ex. All of Us Are Dead), em vez de
 * traducao literal errada de nome proprio.
 */
class PtMeta {
    interface Host {
        String httpGet(String url) throws Exception;
        String enc(String q);
        String genrePt(String g);
        String clean(String t);
    }

    static class Info {
        String title = "", syn = "", genres = "", imdbId = "";
        JSONArray videos;
        boolean complete; // sinopse real em PT (nao gerada)
    }

    // Titulos PT-BR conhecidos (Netflix/Brasil), principalmente
    // doramas/K-dramas/C-dramas e filmes famosos cujo nome no
    // Brasil nao e traducao literal. Chave = titulo original
    // normalizado (sem acento/pontuacao, minusculo).
    static final Map<String, String> KNOWN = new HashMap<>();
    static {
        String[][] pairs = {
            // Doramas / K-dramas
            {"squid game", "Round 6"},
            {"crash landing on you", "Pousando no Amor"},
            {"queen of tears", "Rainha das Lágrimas"},
            {"descendants of the sun", "Descendentes do Sol"},
            {"business proposal", "Pretendente Surpresa"},
            {"our beloved summer", "Nosso Eterno Verão"},
            {"twenty five twenty one", "Vinte e Cinco, Vinte e Um"},
            {"its okay to not be okay", "Tudo Bem Não Ser Normal"},
            {"my demon", "Meu Demônio Favorito"},
            {"the kings affection", "O Rei de Porcelana"},
            {"lovely runner", "Adorável Corredora"},
            {"marry my husband", "A Esposa do Meu Marido"},
            {"the heirs", "Os Herdeiros"},
            {"my love from the star", "Meu Amor das Estrelas"},
            {"w two worlds apart", "W: Dois Mundos"},
            {"w", "W: Dois Mundos"},
            {"strong woman do bong soon", "Mulher Forte, Do Bong-soon"},
            {"whats wrong with secretary kim", "O Que Houve com a Secretária Kim?"},
            {"start up", "Apostando Alto"},
            {"move to heaven", "A Caminho do Céu"},
            {"extraordinary attorney woo", "Uma Advogada Extraordinária"},
            {"the glory", "A Lição"},
            {"king the land", "Sorriso Real"},
            {"alchemy of souls", "Alquimia das Almas"},
            {"mr queen", "Sr. Rainha"},
            {"true beauty", "Beleza Verdadeira"},
            {"pinocchio", "Pinóquio"},
            {"weightlifting fairy kim bok joo", "A Fada do Levantamento de Peso"},
            {"fight for my way", "Lutando pelo Meu Caminho"},
            {"because this is my first life", "Porque Esta É Minha Primeira Vida"},
            {"my name", "Meu Nome"},
            {"hellbound", "Profecia do Inferno"},
            {"gyeongseong creature", "A Criatura de Gyeongseong"},
            {"the silent sea", "Mar da Tranquilidade"},
            {"juvenile justice", "Tribunal de Menores"},
            {"little women", "As Três Irmãs"},
            {"narco saints", "Narco-Santos"},
            {"money heist korea", "La Casa de Papel: Coreia"},
            {"money heist korea joint economic area", "La Casa de Papel: Coreia"},
            {"crash course in romance", "Intensivão de Amor"},
            {"doctor slump", "Médicos em Colapso"},
            {"mr plankton", "Sr. Plâncton"},
            {"when the phone rings", "Quando o Telefone Toca"},
            {"the trunk", "O Baú"},
            {"see you in my 19th life", "Vejo Você na Minha 19ª Vida"},
            {"a time called you", "O Tempo Traz Você pra Mim"},
            {"daily dose of sunshine", "Uma Dose Diária de Sol"},
            {"song of the bandits", "Canção dos Bandidos"},
            {"the good bad mother", "Uma Família Inusitada"},
            {"moon lovers scarlet heart ryeo", "Moon Lovers: Scarlet Heart Ryeo"},
            {"the world of the married", "O Mundo dos Casados"},
            {"flower of evil", "Flor do Mal"},
            {"beyond evil", "Além do Mal"},
            {"my liberation notes", "Meu Diário para a Liberdade"},
            {"memories of the alhambra", "Memórias de Alhambra"},
            {"while you were sleeping", "Enquanto Você Dormia"},
            {"i hear your voice", "Ouço Sua Voz"},
            {"the masters sun", "O Sol do Mestre"},
            {"secret garden", "Jardim Secreto"},
            {"love in the moonlight", "Amor ao Luar"},
            {"youre beautiful", "Você É Linda"},
            {"my id is gangnam beauty", "Minha Identidade É Beleza de Gangnam"},
            {"the uncanny counter", "Caçadores de Demônios"},
            {"strangers from hell", "Estranhos do Inferno"},
            {"the crowned clown", "O Palhaço Coroado"},
            {"100 days my prince", "100 Dias Meu Príncipe"},
            {"just between lovers", "Apenas Entre Apaixonados"},
            {"life on mars", "Vida em Marte"},
            // C-dramas
            {"hidden love", "Amor Oculto"},
            {"the untamed", "Os Indomáveis"},
            {"nirvana in fire", "Nirvana em Chamas"},
            {"story of yanxi palace", "História do Palácio Yanxi"},
            {"eternal love", "Amor Eterno"},
            {"ashes of love", "Cinzas do Amor"},
            {"love between fairy and devil", "Amor Entre Fada e Demônio"},
            {"till the end of the moon", "Até o Fim da Lua"},
            {"the long ballad", "A Longa Balada"},
            {"who rules the world", "Quem Governa o Mundo"},
            {"you are my glory", "Você É Minha Glória"},
            {"a love so beautiful", "Um Amor Tão Lindo"},
            {"meteor garden", "Jardim de Meteoros"},
            {"the kings avatar", "O Avatar do Rei"},
            {"joy of life", "Alegria da Vida"},
            {"the longest day in changan", "O Dia Mais Longo em Chang'an"},
            {"the bad kids", "As Crianças Más"},
            {"day and night", "Dia e Noite"},
            {"like a flowing river", "Como um Rio que Flui"},
            {"ode to joy", "Ode à Alegria"},
            {"all is well", "Tudo Está Bem"},
            {"nothing but thirty", "Nada Além dos Trinta"},
            {"the double", "A Dupla"},
            {"the legend of shen li", "A Lenda de Shen Li"},
            {"lighter and princess", "Isqueiro e Princesa"},
            {"love like the galaxy", "Amor Como a Galáxia"},
            {"princess agents", "Agentes Princesas"},
            // Filmes/series famosos com nome brasileiro proprio
            {"home alone", "Esqueceram de Mim"},
            {"home alone 2 lost in new york", "Esqueceram de Mim 2: Perdido em Nova York"},
            {"the shawshank redemption", "Um Sonho de Liberdade"},
            {"the godfather", "O Poderoso Chefão"},
            {"the dark knight", "Batman: O Cavaleiro das Trevas"},
            {"pulp fiction", "Pulp Fiction: Tempo de Violência"},
            {"the lord of the rings the fellowship of the ring", "O Senhor dos Anéis: A Sociedade do Anel"},
            {"the lord of the rings the two towers", "O Senhor dos Anéis: As Duas Torres"},
            {"the lord of the rings the return of the king", "O Senhor dos Anéis: O Retorno do Rei"},
            {"harry potter and the philosophers stone", "Harry Potter e a Pedra Filosofal"},
            {"harry potter and the sorcerers stone", "Harry Potter e a Pedra Filosofal"},
            {"spirited away", "A Viagem de Chihiro"},
            {"your name", "Your Name"},
            {"money heist", "La Casa de Papel"},
            {"stranger things", "Stranger Things"},
            {"wednesday", "Wandinha"},
            {"the witcher", "The Witcher"},
            {"breaking bad", "Breaking Bad"},
            {"game of thrones", "Game of Thrones"},
            {"the last of us", "The Last of Us"},
            {"friends", "Friends"},
            {"the office", "The Office"},
            {"clayface", "Cara de Barro"},
        };
        for (String[] p : pairs) KNOWN.put(p[0], p[1]);
    }

    static String norm(String t) {
        if (t == null) return "";
        String n = java.text.Normalizer.normalize(
            t.toLowerCase(Locale.ROOT), java.text.Normalizer.Form.NFD)
            .replaceAll("[^a-z0-9 ]", " ");
        return n.replaceAll(" +", " ").trim();
    }

    static String knownTitle(String orig) {
        String k = KNOWN.get(norm(orig));
        return k == null ? "" : k;
    }

    // Heuristica simples e conservadora: portugues de verdade tem
    // palavras-funcao/acento; ingles tem the/and/of... Titulo curto
    // nao entra aqui (so sinopse).
    static boolean looksPortuguese(String t) {
        if (t == null) return false;
        String x = " " + norm(t) + " ";
        if (x.trim().length() < 25) return false;
        String[] pt = {" de ", " da ", " do ", " das ", " dos ", " em ",
            " uma ", " um ", " que ", " para ", " com ", " sua ", " seu ",
            " ao ", " aos ", " na ", " no ", " nas ", " nos ", " por ",
            " pelo ", " pela ", " quando ", " depois ", " sobre "};
        String[] en = {" the ", " and ", " of ", " to ", " in ", " a ",
            " his ", " her ", " with ", " when ", " after ", " from ",
            " who ", " their ", " he ", " she ", " they ", " is ", " are "};
        int p = 0, e = 0;
        for (String w : pt) if (x.contains(w)) p++;
        for (String w : en) if (x.contains(w)) e++;
        boolean accent = t.matches(".*[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ].*");
        return p >= 3 && p >= e || accent && p >= 2 && p > e;
    }

    static String stripHtml(Host h, String t) {
        if (t == null) return "";
        return h.clean(t.replaceAll("<[^>]+>", " "))
            .replaceAll(" +", " ").trim();
    }

    // Sinopse gerada em PT com dados reais do titulo. Ultimo
    // recurso: melhor que ingles ou "sem sinopse", sem inventar
    // enredo que nao veio de fonte nenhuma.
    static String fallbackSyn(Host h, MainActivity.Item it) {
        boolean series = nz(it.kind2).contains("series");
        String year = "";
        java.util.regex.Matcher ym = java.util.regex.Pattern
            .compile("(19|20)\\d\\d").matcher(nz(it.sub));
        if (ym.find()) year = ym.group();
        String genres = "";
        if (!nz(it.extra).isEmpty()) {
            StringBuilder b = new StringBuilder();
            for (String g : it.extra.split(",")) {
                String x = h.genrePt(g.trim());
                if (x.isEmpty() || b.toString().contains(x)) continue;
                if (b.length() > 0) b.append(", ");
                b.append(x);
                if (b.toString().split(",").length >= 3) break;
            }
            genres = b.toString();
        }
        StringBuilder s = new StringBuilder();
        s.append(series ? "Série" : "Filme");
        if (!genres.isEmpty()) s.append(" de ").append(genres);
        if (!year.isEmpty()) s.append(", de ").append(year);
        s.append(". ");
        if (series)
            s.append("Uma história pra acompanhar episódio a episódio, "
                + "com personagens e reviravoltas que prendem do "
                + "começo ao fim de cada temporada. ");
        else
            s.append("Uma história completa pra assistir de uma vez, "
                + "daquelas que prendem a atenção até o fim. ");
        if (it.rating > 0)
            s.append("Nota ").append(String.format(Locale.US, "%.1f",
                it.rating).replace('.', ',')).append(" no catálogo. ");
        s.append("Disponível dublado e legendado no Lil Cine.");
        return s.toString();
    }

    static String nz(String v) { return v == null ? "" : v; }

    static String typeOf(MainActivity.Item it) {
        return nz(it.kind2).contains("series") ? "series" : "movie";
    }

    static String tmdbBase(Host h, String host) {
        String cfg = "{\"language\":\"pt-BR\",\"provideImdbId\":true}";
        return host + "/" + h.enc(cfg);
    }

    static final String[] TMDB_HOSTS = {
        "https://94c8cb9f702d-tmdb-addon.baby-beamup.club",
        "https://tmdb.elfhosted.com"
    };

    static Info fromMeta(Host h, JSONObject meta, MainActivity.Item it) {
        if (meta == null) return null;
        Info info = new Info();
        info.title = stripHtml(h, meta.optString("name"));
        String syn = stripHtml(h, meta.optString("description",
            meta.optString("overview")));
        if (looksPortuguese(syn)) { info.syn = syn; info.complete = true; }
        JSONArray gs = meta.optJSONArray("genres");
        if (gs == null) gs = meta.optJSONArray("genre");
        if (gs != null) {
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < gs.length(); i++) {
                String g = gs.optString(i);
                if (g.isEmpty()) continue;
                if (b.length() > 0) b.append(", ");
                b.append(g);
            }
            info.genres = b.toString();
        }
        info.imdbId = meta.optString("imdb_id", meta.optString("imdbId"));
        if (!info.imdbId.startsWith("tt")) {
            String id = meta.optString("id");
            if (id.startsWith("tt")) info.imdbId = id;
            else info.imdbId = "";
        }
        info.videos = meta.optJSONArray("videos");
        // Titulo igual ao original + sinopse nao-PT = config
        // ignorada (veio ingles): nao aceita como PT.
        if (info.syn.isEmpty()
                && norm(info.title).equals(norm(it.origTitle)))
            info.title = "";
        return info;
    }

    static Info tmdbMeta(Host h, MainActivity.Item it, String id) {
        if (id == null || id.isEmpty()) return null;
        for (String host : TMDB_HOSTS) {
            try {
                String url = tmdbBase(h, host) + "/meta/" + typeOf(it)
                    + "/" + h.enc(id) + ".json";
                JSONObject o = new JSONObject(h.httpGet(url));
                Info info = fromMeta(h, o.optJSONObject("meta"), it);
                if (info != null && (!info.title.isEmpty()
                        || !info.syn.isEmpty())) return info;
            } catch (Exception ignored) {}
        }
        return null;
    }

    static int yearOf(MainActivity.Item it) {
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("(19|20)\\d\\d").matcher(nz(it.sub));
        return m.find() ? Integer.parseInt(m.group()) : 0;
    }

    // Busca no TMDB pt-BR pelo titulo original (Pluto/Archive/
    // addon sem ID do IMDb) e casa por ano + titulo.
    static Info tmdbSearch(Host h, MainActivity.Item it) {
        String want = nz(it.origTitle).isEmpty() ? it.title : it.origTitle;
        if (want == null || want.trim().isEmpty()) return null;
        for (String host : TMDB_HOSTS) {
            try {
                String url = tmdbBase(h, host) + "/catalog/" + typeOf(it)
                    + "/tmdb.search/search=" + h.enc(want.trim()) + ".json";
                JSONObject o = new JSONObject(h.httpGet(url));
                JSONArray metas = o.optJSONArray("metas");
                if (metas == null) continue;
                JSONObject best = null; int bestScore = -1;
                int wantYear = yearOf(it);
                for (int i = 0; i < metas.length(); i++) {
                    JSONObject m = metas.optJSONObject(i);
                    if (m == null) continue;
                    int sc = 0;
                    String name = m.optString("name");
                    if (norm(name).equals(norm(want))
                            || norm(name).equals(norm(knownTitle(want))))
                        sc += 50;
                    else if (norm(name).contains(norm(want))
                            || norm(want).contains(norm(name))) sc += 20;
                    String rel = m.optString("releaseInfo",
                        m.optString("year"));
                    java.util.regex.Matcher ym = java.util.regex.Pattern
                        .compile("(19|20)\\d\\d").matcher(rel);
                    if (wantYear > 0 && ym.find()) {
                        int y = Integer.parseInt(ym.group());
                        if (y == wantYear) sc += 40;
                        else if (Math.abs(y - wantYear) == 1) sc += 10;
                        else sc -= 30;
                    }
                    if (looksPortuguese(m.optString("description"))) sc += 5;
                    if (sc > bestScore) { bestScore = sc; best = m; }
                }
                if (best == null || bestScore < 20) continue;
                Info info = fromMeta(h, best, it);
                String bid = best.optString("imdb_id",
                    best.optString("id"));
                if (bid != null && !bid.isEmpty()
                        && (info == null || info.syn.isEmpty()
                            || info.videos == null)) {
                    Info full = tmdbMeta(h, it, bid);
                    if (full != null) {
                        if (info != null && full.title.isEmpty())
                            full.title = info.title;
                        if (info != null && full.syn.isEmpty())
                            full.syn = info.syn;
                        return full;
                    }
                }
                if (info != null && (!info.title.isEmpty()
                        || !info.syn.isEmpty())) return info;
            } catch (Exception ignored) {}
        }
        return null;
    }

    static Info wikidata(Host h, MainActivity.Item it) {
        String id = nz(it.id);
        if (!id.startsWith("tt")) return null;
        try {
            String q = "SELECT ?item ?label ?desc ?article WHERE { "
                + "VALUES ?imdb { \"" + id + "\" } "
                + "?item wdt:P345 ?imdb. "
                + "OPTIONAL { ?item rdfs:label ?label. "
                + "FILTER(LANG(?label) = \"pt\") } "
                + "OPTIONAL { ?item schema:description ?desc. "
                + "FILTER(LANG(?desc) = \"pt\") } "
                + "OPTIONAL { ?article schema:about ?item; "
                + "schema:isPartOf <https://pt.wikipedia.org/>. } } LIMIT 1";
            String url = "https://query.wikidata.org/sparql?format=json&query="
                + h.enc(q);
            JSONObject o = new JSONObject(h.httpGet(url));
            JSONArray rows = o.getJSONObject("results")
                .optJSONArray("bindings");
            if (rows == null || rows.length() == 0) return null;
            JSONObject r = rows.optJSONObject(0);
            if (r == null) return null;
            Info info = new Info();
            JSONObject label = r.optJSONObject("label");
            if (label != null) info.title = label.optString("value");
            JSONObject article = r.optJSONObject("article");
            if (article != null) {
                String aurl = article.optString("value");
                String page = aurl.substring(aurl.lastIndexOf('/') + 1);
                try {
                    JSONObject s = new JSONObject(h.httpGet(
                        "https://pt.wikipedia.org/api/rest_v1/page/summary/"
                            + page));
                    String extract = stripHtml(h, s.optString("extract"));
                    if (extract.length() >= 80
                            && looksPortuguese(extract)) {
                        // Resumo enciclopedico: corta em ~600 chars
                        // numa frase inteira.
                        if (extract.length() > 620) {
                            int cut = extract.lastIndexOf(". ", 620);
                            extract = cut > 200
                                ? extract.substring(0, cut + 1)
                                : extract.substring(0, 620) + "…";
                        }
                        info.syn = extract;
                        info.complete = true;
                    }
                    String wt = s.optString("title");
                    if (info.title.isEmpty() && !wt.isEmpty()
                            && !wt.contains("(")) info.title = wt;
                } catch (Exception ignored) {}
            }
            if (info.syn.isEmpty()) {
                JSONObject desc = r.optJSONObject("desc");
                if (desc != null) {
                    String d = desc.optString("value");
                    if (d.length() >= 30 && looksPortuguese(d)) {
                        info.syn = Character.toUpperCase(d.charAt(0))
                            + d.substring(1) + ".";
                        info.complete = true;
                    }
                }
            }
            return info.title.isEmpty() && info.syn.isEmpty() ? null : info;
        } catch (Exception e) { return null; }
    }

    static String englishSynopsis(Host h, MainActivity.Item it) {
        if (!nz(it.origSyn).isEmpty()) return it.origSyn;
        String id = nz(it.id);
        if (id.startsWith("tt")) {
            try {
                JSONObject o = new JSONObject(h.httpGet(
                    "https://v3-cinemeta.strem.io/meta/" + typeOf(it)
                        + "/" + id + ".json"));
                JSONObject meta = o.optJSONObject("meta");
                if (meta != null) {
                    String d = stripHtml(h, meta.optString("description"));
                    if (!d.isEmpty()) return d;
                }
            } catch (Exception ignored) {}
            if (typeOf(it).equals("series")) {
                try {
                    JSONObject o = new JSONObject(h.httpGet(
                        "https://api.tvmaze.com/lookup/shows?imdb=" + id));
                    String d = stripHtml(h, o.optString("summary"));
                    if (!d.isEmpty()) return d;
                } catch (Exception ignored) {}
            }
        }
        return "";
    }

    static String translateChunkGoogle(Host h, String text) {
        try {
            String url = "https://translate.googleapis.com/translate_a/single"
                + "?client=gtx&sl=auto&tl=pt-BR&dt=t&q=" + h.enc(text);
            JSONArray a = new JSONArray(h.httpGet(url));
            JSONArray parts = a.optJSONArray(0);
            if (parts == null) return "";
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < parts.length(); i++) {
                JSONArray p = parts.optJSONArray(i);
                if (p != null) b.append(p.optString(0));
            }
            return b.toString().trim();
        } catch (Exception e) { return ""; }
    }

    static String translateChunkMyMemory(Host h, String text) {
        try {
            String src = text.matches(".*[\\u4e00-\\u9fff].*") ? "zh-CN"
                : text.matches(".*[\\uac00-\\ud7af].*") ? "ko"
                : text.matches(".*[\\u3040-\\u30ff].*") ? "ja" : "en";
            String url = "https://api.mymemory.translated.net/get?q="
                + h.enc(text) + "&langpair=" + h.enc(src + "|pt-BR");
            JSONObject o = new JSONObject(h.httpGet(url));
            JSONObject rd = o.optJSONObject("responseData");
            String t = rd == null ? "" : rd.optString("translatedText");
            if (t.toUpperCase(Locale.ROOT).contains("QUERY LENGTH LIMIT")
                    || t.toUpperCase(Locale.ROOT).contains("QUOTA"))
                return "";
            return t.trim();
        } catch (Exception e) { return ""; }
    }

    static String translate(Host h, String text) {
        if (text == null || text.trim().isEmpty()) return "";
        if (looksPortuguese(text)) return text.trim();
        // Pedaços por frase, teto seguro pros dois tradutores.
        java.util.List<String> chunks = new java.util.ArrayList<>();
        String rest = text.trim();
        while (rest.length() > 420) {
            int cut = rest.lastIndexOf(". ", 420);
            if (cut < 120) cut = rest.lastIndexOf(' ', 420);
            if (cut < 120) cut = 420;
            chunks.add(rest.substring(0, cut + 1).trim());
            rest = rest.substring(cut + 1).trim();
        }
        if (!rest.isEmpty()) chunks.add(rest);
        StringBuilder out = new StringBuilder();
        for (String c : chunks) {
            String t = translateChunkGoogle(h, c);
            if (t.isEmpty() || !looksPortuguese(t))
                t = translateChunkMyMemory(h, c);
            if (t.isEmpty()) return "";
            if (out.length() > 0) out.append(' ');
            out.append(t);
        }
        String done = out.toString().trim();
        return looksPortuguese(done) ? done : "";
    }

    /** Busca PT-BR completa. Roda fora da UI. */
    static Info fetch(Host h, MainActivity.Item it) {
        Info info = new Info();
        info.title = knownTitle(it.origTitle);
        if (looksPortuguese(it.origSyn)) {
            info.syn = it.origSyn.trim();
            info.complete = true;
        }
        String id = nz(it.id);
        Info tmdb = null;
        if (id.startsWith("tt") || id.startsWith("tmdb:"))
            tmdb = tmdbMeta(h, it, id);
        if (tmdb == null || (tmdb.syn.isEmpty() && !info.complete))
            tmdb = merge(tmdb, tmdbSearch(h, it));
        info = merge(info, tmdb);
        if (info.syn.isEmpty() || info.title.isEmpty())
            info = merge(info, wikidata(h, it));
        if (info.syn.isEmpty()) {
            String en = englishSynopsis(h, it);
            String pt = translate(h, en);
            if (!pt.isEmpty()) { info.syn = pt; info.complete = true; }
        }
        if (info.title.isEmpty()) info.title = knownTitle(it.origTitle);
        if (info.syn.isEmpty()) info.syn = fallbackSyn(h, it);
        return info;
    }

    static Info merge(Info a, Info b) {
        if (b == null) return a;
        if (a == null) return b;
        if (a.title.isEmpty()) a.title = b.title;
        if (a.syn.isEmpty() && !b.syn.isEmpty()) {
            a.syn = b.syn; a.complete = b.complete;
        }
        if (a.genres.isEmpty()) a.genres = b.genres;
        if (a.imdbId.isEmpty()) a.imdbId = b.imdbId;
        if (a.videos == null) a.videos = b.videos;
        return a;
    }
}
