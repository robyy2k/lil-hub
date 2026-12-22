package com.lilgoat.jammifytv;

import java.io.UnsupportedEncodingException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Logica pura do Bloco 4 (Android), sem Android: EPG da TV
 * ao vivo, temas por perfil, controle pelo celular sobre o
 * Connect existente e importacao de playlists por link/texto.
 *
 * Fontes de TV investigadas (o que ja trazem hoje):
 * - M3U (iptv-org/Samsung/LG/custom): tvg-id/tvg-logo/
 *   group-title por canal e, no cabecalho #EXTM3U, as vezes
 *   x-tvg-url/url-tvg apontando a grade XMLTV da lista.
 * - Pluto TV: /v2/guide/channels pode trazer timelines[]
 *   (start/stop/titulo) por canal; quando nao traz, sem EPG.
 * - Samsung/LG via apsattv: so nome/logo/stream, sem grade.
 * - Grade XMLTV brasileira ja baixada pelo HubFeatures
 *   (epgshare) continua a fonte principal de agora/a seguir.
 * Sem programa casado, o rotulo e "Programacao indisponivel"
 * e lista/player seguem como sempre.
 *
 * Isolamento: tema e playlists importadas moram em chave por
 * profileId dentro das preferencias da identidade ativa (o
 * cofre do AccountScope separa conta/convidado) E o texto
 * guardado carrega o profileId dono, igual ao Bloco 3:
 * leitura com dono diferente devolve vazio/padrao.
 * Connect: nenhum schema novo; comando continua o canonico
 * do ConnectCore, so ganha a trava infantil antes de enviar
 * e antes de aplicar.
 */
final class Bloco4Core {
    private Bloco4Core() {}

    // Fallback honesto unico (card, grade e player): sem
    // programa casado a tela diz isto, nunca inventa titulo.
    static final String EPG_FALLBACK =
        "Sem programação disponível no momento";
    static final String EPG_LOADING = "Carregando programação…";

    // ---------- EPG: programa ----------

    static final class Prog {
        String channelId = "", channelName = "";
        String title = "", desc = "", category = "";
        String ageRating = "";
        long start = 0, stop = 0;
        Prog() {}
        Prog(String channelId, String channelName, String title,
                long start, long stop) {
            this.channelId = channelId == null ? "" : channelId;
            this.channelName = channelName == null ? ""
                : channelName;
            this.title = title == null ? "" : title;
            this.start = start; this.stop = stop;
        }
        boolean isNow(long now) {
            return start <= now && stop > now;
        }
    }

    static final class EpgData {
        final List<Prog> progs = new ArrayList<>();
        final Map<String, String> channelNames =
            new LinkedHashMap<>();
    }

    private static String attrOf(String attrs, String key) {
        if (attrs == null) return "";
        // Aspas duplas ou simples (feeds reais misturam).
        Matcher m = Pattern.compile(
            "(?:^|\\s)" + Pattern.quote(key)
                + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')")
            .matcher(attrs);
        if (!m.find()) return "";
        String v = m.group(1) != null ? m.group(1) : m.group(2);
        return v == null ? "" : v;
    }

    /** Entidades XML/HTML comuns + numericas, CDATA fora. */
    static String xmlText(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.startsWith("<![CDATA[") && s.endsWith("]]>"))
            s = s.substring(9, s.length() - 3);
        s = s.replaceAll("<[^>]+>", " ");
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '&') {
                int semi = s.indexOf(';', i);
                if (semi > i && semi - i <= 10) {
                    String ent = s.substring(i + 1, semi);
                    String dec = null;
                    if (ent.equals("amp")) dec = "&";
                    else if (ent.equals("lt")) dec = "<";
                    else if (ent.equals("gt")) dec = ">";
                    else if (ent.equals("quot")) dec = "\"";
                    else if (ent.equals("apos")) dec = "'";
                    else if (ent.startsWith("#x")
                            || ent.startsWith("#X")) {
                        try {
                            dec = String.valueOf((char)
                                Integer.parseInt(
                                    ent.substring(2), 16));
                        } catch (Exception ignored) {}
                    } else if (ent.startsWith("#")) {
                        try {
                            dec = String.valueOf((char)
                                Integer.parseInt(ent.substring(1)));
                        } catch (Exception ignored) {}
                    }
                    if (dec != null) {
                        b.append(dec); i = semi; continue;
                    }
                }
            }
            b.append(c);
        }
        return b.toString().replaceAll("\\s+", " ").trim();
    }

    private static String innerTag(String body, String tag) {
        Matcher m = Pattern.compile(
            "<" + tag + "(?:\\s[^>]*)?>(.*?)</" + tag + ">",
            Pattern.DOTALL).matcher(body);
        return m.find() ? xmlText(m.group(1)) : "";
    }

    /** Data XMLTV: yyyyMMddHHmm[ss] [+-HHMM|+HH:MM|Z]. Sem
     *  fuso, vale America/Sao_Paulo (grade brasileira). Feeds
     *  reais tambem mandam sem segundos e com dois-pontos no
     *  fuso; recusar isso era a grade vazia. 0 se invalida. */
    static long parseXmltvDate(String raw) {
        if (raw == null) return 0;
        String d = raw.trim().replaceAll("\\s+", " ");
        Matcher m = Pattern.compile(
            "^(\\d{12})(\\d{2})?\\s*([+-]\\d{2}:?\\d{2}|Z|UTC)?$")
            .matcher(d);
        if (!m.matches()) return 0;
        String base = m.group(1)
            + (m.group(2) == null ? "00" : m.group(2));
        String zone = m.group(3);
        try {
            if (zone == null || zone.isEmpty()) {
                SimpleDateFormat f = new SimpleDateFormat(
                    "yyyyMMddHHmmss", Locale.US);
                f.setLenient(false);
                f.setTimeZone(TimeZone.getTimeZone(
                    "America/Sao_Paulo"));
                return f.parse(base).getTime();
            }
            String z = zone.equals("Z") || zone.equals("UTC")
                ? "+0000" : zone.replace(":", "");
            SimpleDateFormat f = new SimpleDateFormat(
                "yyyyMMddHHmmss Z", Locale.US);
            f.setLenient(false);
            return f.parse(base + " " + z).getTime();
        } catch (Exception e) { return 0; }
    }

    /** ISO 8601 / epoch das timelines (Pluto e afins):
     *  fracao de qualquer tamanho, fuso com/sem dois-pontos,
     *  Z, espaco no lugar do T e epoch em s ou ms. */
    static long parseIsoDate(String raw) {
        if (raw == null) return 0;
        String d = raw.trim();
        if (d.isEmpty()) return 0;
        if (d.matches("-?\\d{10,13}")) {
            try {
                long v = Long.parseLong(d);
                return d.replace("-", "").length() <= 10
                    ? v * 1000L : v;
            } catch (Exception ignored) { return 0; }
        }
        // Normaliza pra um formato so: fracao cortada em ms,
        // fuso +HHMM vira +HH:MM, Z vira +00:00.
        String n = d.replace(' ', 'T');
        Matcher fm = Pattern.compile(
            "^(.*T\\d{2}:\\d{2}(?::\\d{2})?)"
                + "(?:\\.(\\d+))?(.*)$").matcher(n);
        if (fm.matches()) {
            String frac = fm.group(2) == null ? ""
                : (fm.group(2) + "000").substring(0, 3);
            String tail = fm.group(3) == null ? "" : fm.group(3);
            String head = fm.group(1);
            if (head.length() == 16) head += ":00";
            n = head + (frac.isEmpty() ? "" : "." + frac) + tail;
        }
        if (n.endsWith("Z") || n.endsWith("z"))
            n = n.substring(0, n.length() - 1) + "+00:00";
        n = n.replaceAll("([+-]\\d{2})(\\d{2})$", "$1:$2");
        String[] pats = {
            "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
            "yyyy-MM-dd'T'HH:mm:ssXXX",
            "yyyy-MM-dd'T'HH:mm:ss.SSS",
            "yyyy-MM-dd'T'HH:mm:ss"};
        for (String pat : pats) {
            try {
                SimpleDateFormat f = new SimpleDateFormat(pat,
                    Locale.US);
                f.setLenient(false);
                if (!pat.contains("XXX"))
                    f.setTimeZone(TimeZone.getTimeZone(
                        "America/Sao_Paulo"));
                java.text.ParsePosition pos =
                    new java.text.ParsePosition(0);
                java.util.Date parsed = f.parse(n, pos);
                if (parsed != null && pos.getIndex() == n.length())
                    return parsed.getTime();
            } catch (Exception ignored) {}
        }
        return 0;
    }

    /**
     * Parse XMLTV tolerante em duas passadas: canal pode vir
     * depois dos programas (nome ainda casa), channel
     * auto-fechado, atributos em qualquer ordem/aspas,
     * title/desc/category/rating opcionais, entidades e
     * CDATA. Programa sem stop ganha o start do proximo do
     * mesmo canal (ou +1h no ultimo). So entra programa na
     * janela [now-past, now+future] com titulo nao vazio.
     */
    static EpgData parseXmltv(String xml, long now,
            long pastMs, long futureMs) {
        EpgData data = new EpgData();
        if (xml == null || xml.isEmpty()) return data;
        Matcher cm = Pattern.compile(
            "<channel\\s+([^>]*?)(?:/>|>(.*?)</channel>)",
            Pattern.DOTALL).matcher(xml);
        while (cm.find()) {
            String id = attrOf(cm.group(1), "id").trim();
            String name = cm.group(2) == null ? ""
                : innerTag(cm.group(2), "display-name");
            if (!id.isEmpty() && !name.isEmpty()
                    && !data.channelNames.containsKey(id))
                data.channelNames.put(id, name);
        }
        List<Prog> raw = new ArrayList<>();
        Matcher pm = Pattern.compile(
            "<programme\\s+([^>]*)>(.*?)</programme>",
            Pattern.DOTALL).matcher(xml);
        while (pm.find()) {
            String attrs = pm.group(1), body = pm.group(2);
            long start = parseXmltvDate(attrOf(attrs, "start"));
            long stop = parseXmltvDate(attrOf(attrs, "stop"));
            if (stop <= 0)
                stop = parseXmltvDate(attrOf(attrs, "end"));
            String cid = attrOf(attrs, "channel").trim();
            String title = innerTag(body, "title");
            if (cid.isEmpty() || title.isEmpty() || start <= 0)
                continue;
            if (start > now + futureMs) continue;
            if (stop > start && stop < now - pastMs) continue;
            Prog p = new Prog(cid, "", title, start, stop);
            p.desc = innerTag(body, "desc");
            p.category = innerTag(body, "category");
            String rating = innerTag(body, "value");
            if (rating.isEmpty())
                rating = innerTag(body, "rating");
            p.ageRating = rating;
            raw.add(p);
        }
        // Nome do canal entra depois (ordem do feed nao manda)
        // e stop ausente fecha no proximo programa do canal.
        Collections.sort(raw, new Comparator<Prog>() {
            public int compare(Prog a, Prog b) {
                int c = a.channelId.compareTo(b.channelId);
                return c != 0 ? c
                    : Long.compare(a.start, b.start);
            }});
        for (int i = 0; i < raw.size(); i++) {
            Prog p = raw.get(i);
            String name = data.channelNames.get(p.channelId);
            p.channelName = name == null ? "" : name;
            if (p.stop <= p.start) {
                long nextStart = i + 1 < raw.size()
                        && raw.get(i + 1).channelId
                            .equals(p.channelId)
                    ? raw.get(i + 1).start : 0;
                p.stop = nextStart > p.start ? nextStart
                    : p.start + 3600000L;
            }
            if (p.stop < now - pastMs) continue;
            data.progs.add(p);
        }
        Collections.sort(data.progs, new Comparator<Prog>() {
            public int compare(Prog a, Prog b) {
                int c = Long.compare(a.start, b.start);
                return c != 0 ? c
                    : Long.compare(a.stop, b.stop);
            }});
        return data;
    }

    /** Programa de timeline generica (Pluto): start/stop em
     *  ISO ou epoch, titulo ja resolvido por quem le o JSON.
     *  null se invalido; stop ausente fecha na normalizacao. */
    static Prog timelineProg(String channelId, String channelName,
            String title, String startRaw, String stopRaw,
            String desc, String category, String ageRating) {
        long start = parseIsoDate(startRaw);
        long stop = parseIsoDate(stopRaw);
        if (title == null || title.trim().isEmpty() || start <= 0)
            return null;
        Prog p = new Prog(channelId, channelName, title.trim(),
            start, stop);
        p.desc = desc == null ? "" : desc;
        p.category = category == null ? "" : category;
        p.ageRating = ageRating == null ? "" : ageRating;
        return p;
    }

    /** Timeline limpa: ordena, dedupe mesmo horario+titulo,
     *  fecha stop ausente no proximo e corta o que ja acabou
     *  ha mais de 1h. Lista vazia = sem grade (fallback). */
    static List<Prog> normalizeTimeline(List<Prog> in, long now) {
        List<Prog> out = new ArrayList<>();
        if (in == null) return out;
        List<Prog> sorted = new ArrayList<>(in);
        Collections.sort(sorted, new Comparator<Prog>() {
            public int compare(Prog a, Prog b) {
                return Long.compare(a.start, b.start);
            }});
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < sorted.size(); i++) {
            Prog p = sorted.get(i);
            if (p == null || p.title.isEmpty() || p.start <= 0)
                continue;
            if (!seen.add(p.start + "|" + p.title)) continue;
            if (p.stop <= p.start) {
                long nextStart = i + 1 < sorted.size()
                    ? sorted.get(i + 1).start : 0;
                p.stop = nextStart > p.start ? nextStart
                    : p.start + 3600000L;
            }
            if (p.stop < now - 3600000L) continue;
            out.add(p);
        }
        return out;
    }

    /** Nome de canal normalizado p/ casar lista x grade
     *  (aliases iptv-org x EPG: ids crus nao casam). */
    static String normChannelName(String s) {
        String n = KidsProfileCore.norm(s == null ? ""
            : s.replaceAll("@.*$", ""))
            .replaceAll("[^a-z0-9]+", " ");
        n = n.replaceAll(
            "\\b(sao paulo|sp|rj|brasilia|hd|fhd|sd|4k|br)\\b",
            " ");
        n = n.replaceAll("\\s+", " ").trim();
        if (n.equals("rede globo") || n.startsWith("tv globo"))
            return "globo";
        if (n.equals("sbt nacional")) return "sbt";
        if (n.equals("record tv")) return "record";
        if (n.equals("rede tv")) return "redetv";
        return n;
    }

    static boolean progMatchesChannel(Prog p, String channelId,
            String channelTitle) {
        if (p == null) return false;
        String wantId = channelId == null ? "" : channelId.trim();
        if (!wantId.isEmpty() && wantId.equals(p.channelId))
            return true;
        String want = normChannelName(channelTitle);
        if (want.isEmpty()) return false;
        if (want.equals(normChannelName(p.channelName)))
            return true;
        String cidNorm = normChannelName(
            p.channelId.replace('.', ' ').replace('_', ' '));
        return cidNorm.equals(want)
            || (" " + cidNorm + " ").contains(" " + want + " ");
    }

    /** Agora + proximos do canal (cur primeiro se houver),
     *  sem duplicar mesmo horario+titulo. */
    static List<Prog> scheduleFor(List<Prog> progs,
            String channelId, String channelTitle, long now,
            int limit) {
        List<Prog> out = new ArrayList<>();
        if (progs == null || limit <= 0) return out;
        Prog cur = null;
        List<Prog> next = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Prog p : progs) {
            if (!progMatchesChannel(p, channelId, channelTitle))
                continue;
            if (!seen.add(p.start + "|" + p.title)) continue;
            if (p.isNow(now)) {
                if (cur == null || p.start > cur.start) cur = p;
            } else if (p.start > now) next.add(p);
        }
        Collections.sort(next, new Comparator<Prog>() {
            public int compare(Prog a, Prog b) {
                return Long.compare(a.start, b.start);
            }});
        if (cur != null) out.add(cur);
        for (Prog p : next) {
            if (out.size() >= limit) break;
            out.add(p);
        }
        return out;
    }

    /** {agora, a seguir} ou {null,null} sem grade casada. */
    static Prog[] nowNext(List<Prog> progs, String channelId,
            String channelTitle, long now) {
        List<Prog> s = scheduleFor(progs, channelId,
            channelTitle, now, 2);
        Prog cur = null, next = null;
        for (Prog p : s) {
            if (p.isNow(now)) cur = p;
            else if (next == null) next = p;
        }
        return new Prog[]{cur, next};
    }

    static int progressPercent(Prog p, long now) {
        if (p == null || p.stop <= p.start) return 0;
        long pct = (now - p.start) * 100 / (p.stop - p.start);
        return (int) Math.max(0, Math.min(100, pct));
    }

    static String fmtHour(long ms, TimeZone tz) {
        SimpleDateFormat f = new SimpleDateFormat("HH:mm",
            Locale.getDefault());
        if (tz != null) f.setTimeZone(tz);
        return f.format(new java.util.Date(ms));
    }

    /** "14:00-15:30 - Titulo" (sem emoji, sem fonte). */
    static String progLabel(Prog p, TimeZone tz) {
        if (p == null) return EPG_FALLBACK;
        return fmtHour(p.start, tz) + "–" + fmtHour(p.stop, tz)
            + " · " + p.title;
    }

    /** Linha curta do card/player: agora, ou o proximo, ou
     *  o fallback limpo. Nunca vazio. */
    static String nowNextLabel(Prog cur, Prog next,
            TimeZone tz) {
        if (cur != null) return "Agora · " + progLabel(cur, tz);
        if (next != null)
            return "A seguir · " + fmtHour(next.start, tz)
                + " · " + next.title;
        return EPG_FALLBACK;
    }

    // ---------- indice + card integrado ----------

    /** Indice da grade por id e por nome normalizado: card
     *  nao varre dezenas de milhares de programas por canal
     *  (era a lista travando/grade demorando no celular). */
    static final class EpgIndex {
        final Map<String, List<Prog>> byKey = new HashMap<>();
        int size = 0;
    }

    static EpgIndex buildIndex(List<Prog> progs) {
        EpgIndex idx = new EpgIndex();
        if (progs == null) return idx;
        for (Prog p : progs) {
            if (p == null) continue;
            idx.size++;
            addToIndex(idx, "id:" + p.channelId.trim(), p);
            String name = normChannelName(p.channelName);
            if (!name.isEmpty()) addToIndex(idx, "nm:" + name, p);
            String cidNorm = normChannelName(
                p.channelId.replace('.', ' ').replace('_', ' '));
            if (!cidNorm.isEmpty())
                addToIndex(idx, "nm:" + cidNorm, p);
        }
        return idx;
    }

    private static void addToIndex(EpgIndex idx, String key,
            Prog p) {
        List<Prog> list = idx.byKey.get(key);
        if (list == null) {
            list = new ArrayList<>();
            idx.byKey.put(key, list);
        }
        if (!list.contains(p)) list.add(p);
    }

    /** Agora + proximos pelo indice (id exato primeiro, nome
     *  normalizado depois), sem duplicar. */
    static List<Prog> scheduleIndexed(EpgIndex idx,
            String channelId, String channelTitle, long now,
            int limit) {
        List<Prog> pool = new ArrayList<>();
        if (idx != null) {
            List<Prog> byId = idx.byKey.get("id:"
                + (channelId == null ? "" : channelId.trim()));
            if (byId != null) pool.addAll(byId);
            String name = normChannelName(channelTitle);
            if (!name.isEmpty()) {
                List<Prog> byName = idx.byKey.get("nm:" + name);
                if (byName != null)
                    for (Prog p : byName)
                        if (!pool.contains(p)) pool.add(p);
            }
        }
        // scheduleFor reaplica o casamento/dedupe sobre o
        // conjunto pequeno do canal.
        return scheduleFor(pool, channelId, channelTitle, now,
            limit);
    }

    /** Modelo do card integrado: programa atual + progresso
     *  + proximo, ou fallback honesto. Infantil: programa
     *  bloqueado some por inteiro (titulo nao vaza). */
    static final class EpgCard {
        Prog cur, next;
        int progress = 0;
        boolean hasProgramme = false;
        String curLabel = EPG_FALLBACK;
        String nextLabel = "";
    }

    static EpgCard epgCard(List<Prog> schedule, long now,
            boolean kids, String channelTitle,
            String channelCategory) {
        EpgCard card = new EpgCard();
        if (schedule != null) {
            for (Prog p : schedule) {
                if (p == null) continue;
                if (kids && !kidsProgrammeAllowed(channelTitle,
                        channelCategory, p))
                    continue;
                if (p.isNow(now) && card.cur == null) card.cur = p;
                else if (p.start > now && card.next == null)
                    card.next = p;
            }
        }
        card.hasProgramme = card.cur != null || card.next != null;
        if (card.cur != null) {
            card.progress = progressPercent(card.cur, now);
            card.curLabel = "Agora · " + progLabel(card.cur, null);
        } else if (card.next != null) {
            card.curLabel = "A seguir · "
                + fmtHour(card.next.start, null)
                + " · " + card.next.title;
        }
        if (card.cur != null && card.next != null)
            card.nextLabel = "A seguir · "
                + fmtHour(card.next.start, null)
                + " · " + card.next.title;
        return card;
    }

    /**
     * Programa pode aparecer no perfil infantil? O canal ja
     * precisa passar no Bloco2Core.tvKidsAllowed; o programa
     * nao pode trazer classificacao acima de 12 nem sinal
     * adulto forte no titulo/categoria. Sem programa (null),
     * vale so o canal.
     */
    static boolean kidsProgrammeAllowed(String channelTitle,
            String channelCategory, Prog p) {
        if (!Bloco2Core.tvKidsAllowed(channelTitle,
                channelCategory))
            return false;
        if (p == null) return true;
        int age = KidsProfileCore.parseAge(p.ageRating);
        if (age > KidsProfileCore.MAX_AGE) return false;
        String all = " " + KidsProfileCore.norm(
            p.title + " " + p.category)
            .replaceAll("[^a-z0-9]+", " ").trim() + " ";
        String[] blocked = {
            "terror", "horror", "erotic", "porn", "sexo",
            "novela", "reality", "jornal", "noticias",
            "futebol", "crime", "guerra", "assassin",
            "conteudo adulto", "adult"};
        for (String b : blocked)
            if (all.contains(" " + b)) return false;
        return true;
    }

    /** URL de grade no cabecalho #EXTM3U (x-tvg-url etc.),
     *  so https publico; "" se nao houver/nao for seguro. */
    static String m3uEpgUrl(String m3u) {
        if (m3u == null) return "";
        for (String line : m3u.split("\n")) {
            String l = line.trim();
            if (!l.startsWith("#EXTM3U")) {
                if (!l.isEmpty()) break;
                continue;
            }
            String[] keys = {"x-tvg-url", "url-tvg", "tvg-url"};
            for (String k : keys) {
                String v = attrOf(l, k).trim();
                if (v.isEmpty()) continue;
                String first = v.split("[,\\s]+")[0].trim();
                if (validPublicHttpsUrl(first)) return first;
            }
            return "";
        }
        return "";
    }

    /** https publico de verdade: sem credencial na URL, host
     *  com ponto, fora de rede local/privada/reservada. */
    static boolean validPublicHttpsUrl(String url) {
        if (url == null) return false;
        String u = url.trim();
        if (!u.regionMatches(true, 0, "https://", 0, 8))
            return false;
        if (u.indexOf(' ') >= 0 || u.indexOf('\n') >= 0)
            return false;
        String rest = u.substring(8);
        int cut = rest.length();
        for (char c : new char[]{'/', '?', '#'}) {
            int i = rest.indexOf(c);
            if (i >= 0) cut = Math.min(cut, i);
        }
        String authority = rest.substring(0, cut);
        if (authority.isEmpty() || authority.contains("@"))
            return false;
        String host = authority;
        if (host.startsWith("[")) return false; // IPv6 literal fora
        int colon = host.indexOf(':');
        if (colon >= 0) {
            String port = host.substring(colon + 1);
            if (!port.matches("[0-9]{1,5}")) return false;
            host = host.substring(0, colon);
        }
        host = host.toLowerCase(Locale.ROOT);
        if (host.endsWith(".")) host = host.substring(0,
            host.length() - 1);
        if (!host.matches("[a-z0-9-]+(\\.[a-z0-9-]+)+"))
            return false;
        if (host.equals("localhost") || host.endsWith(".local")
                || host.endsWith(".lan") || host.endsWith(".home")
                || host.endsWith(".internal")
                || host.endsWith(".ts.net"))
            return false;
        int[] ip = parseIpv4(host);
        if (ip != null) return !isPrivateIpv4(ip);
        return true;
    }

    private static int[] parseIpv4(String h) {
        String[] p = h.split("\\.", -1);
        if (p.length != 4) return null;
        int[] out = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!p[i].matches("[0-9]{1,3}")) return null;
            try { out[i] = Integer.parseInt(p[i]); }
            catch (Exception e) { return null; }
            if (out[i] > 255) return null;
        }
        return out;
    }

    private static boolean isPrivateIpv4(int[] ip) {
        if (ip[0] == 0 || ip[0] == 10 || ip[0] == 127)
            return true;
        if (ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31)
            return true;
        if (ip[0] == 192 && ip[1] == 168) return true;
        if (ip[0] == 169 && ip[1] == 254) return true;
        if (ip[0] == 100 && ip[1] >= 64 && ip[1] <= 127)
            return true;
        if (ip[0] >= 224) return true;
        return false;
    }

    // ---------- temas por perfil ----------

    // Paleta infantil (solida, sem blur): fundo roxo escuro,
    // card vivo, destaque amarelo. Precedencia total quando o
    // perfil infantil esta ativo, qualquer tema escolhido.
    static final int KIDS_BG = 0xFF160A2E;
    static final int KIDS_BG2 = 0xFF1E0F3D;
    static final int KIDS_CARD = 0xFF2A1B4A;
    static final int KIDS_CARD2 = 0xFF3B2570;
    static final int KIDS_TXT = 0xFFFFFFFF;
    static final int KIDS_MUT = 0xFFD8CCF5;
    static final int KIDS_ACCENT = 0xFFFFC531;

    static final class ThemeChoice {
        boolean followAccount = true;
        int skin = 0, accent = 0;
    }

    static String themeKey(String profileId) {
        return "bloco4_theme_" + safeProfile(profileId);
    }

    static String formatTheme(ThemeChoice c, String profileId) {
        ThemeChoice t = c == null ? new ThemeChoice() : c;
        return "v1|owner=" + enc(safeProfile(profileId))
            + "|follow=" + (t.followAccount ? 1 : 0)
            + "|skin=" + t.skin + "|accent=" + t.accent;
    }

    /** Dono diferente/lixo = seguir a conta (padrao seguro). */
    static ThemeChoice parseTheme(String raw, String profileId) {
        ThemeChoice t = new ThemeChoice();
        if (raw == null || raw.isEmpty()) return t;
        String owner = null;
        for (String part : raw.split("\\|")) {
            int eq = part.indexOf('=');
            if (eq <= 0) continue;
            String k = part.substring(0, eq);
            String v = part.substring(eq + 1);
            try {
                if (k.equals("owner")) owner = dec(v);
                else if (k.equals("follow"))
                    t.followAccount = !"0".equals(v);
                else if (k.equals("skin"))
                    t.skin = Integer.parseInt(v);
                else if (k.equals("accent"))
                    t.accent = Integer.parseInt(v);
            } catch (Exception ignored) {}
        }
        if (owner == null
                || !owner.equals(safeProfile(profileId)))
            return new ThemeChoice();
        return t;
    }

    /**
     * Resolve o tema efetivo: {skin, accent, infantil?1:0}.
     * Infantil manda (skin/accent -1 = paleta infantil do
     * core); senao escolha do perfil, ou a da conta quando
     * followAccount. Indices sempre dentro das listas.
     */
    static int[] resolveTheme(boolean kids, ThemeChoice choice,
            int accountSkin, int accountAccent,
            int skinCount, int accentCount) {
        if (kids) return new int[]{-1, -1, 1};
        ThemeChoice t = choice == null ? new ThemeChoice()
            : choice;
        int skin = t.followAccount ? accountSkin : t.skin;
        int accent = t.followAccount ? accountAccent : t.accent;
        skin = Math.max(0, Math.min(
            Math.max(0, skinCount - 1), skin));
        accent = Math.max(0, Math.min(
            Math.max(0, accentCount - 1), accent));
        return new int[]{skin, accent, 0};
    }

    /** Luminancia relativa WCAG de uma cor ARGB. */
    static double luminance(int argb) {
        double r = channel((argb >> 16) & 0xFF);
        double g = channel((argb >> 8) & 0xFF);
        double b = channel(argb & 0xFF);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    private static double channel(int v) {
        double c = v / 255.0;
        return c <= 0.03928 ? c / 12.92
            : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    static double contrastRatio(int fg, int bg) {
        double a = luminance(fg), b = luminance(bg);
        double hi = Math.max(a, b), lo = Math.min(a, b);
        return (hi + 0.05) / (lo + 0.05);
    }
    /** Anel de foco D-pad (branco, como o focusable atual)
     *  continua visivel sobre este fundo? */
    static boolean focusRingVisible(int bg) {
        return contrastRatio(0xFFFFFFFF, bg) >= 3.0;
    }

    // ---------- controle pelo celular (Connect) ----------

    /**
     * Trava infantil do comando remoto, dos dois lados (quem
     * manda e quem aplica). targetSongs = faixas que o
     * comando faria tocar/entrar ({titulo, artista, album});
     * currentAllowed/currentPlaying = faixa atual do ativo.
     * Pausar/volume/fila-sem-tocar nunca sao bloqueados:
     * parar a musica e sempre seguro.
     */
    static boolean remoteKidsBlocked(String type,
            List<String[]> targetSongs, boolean currentAllowed,
            boolean currentPlaying, boolean kids) {
        if (!kids) return false;
        String t = type == null ? "" : type;
        if (t.equals("pause") || t.equals("volume")
                || t.equals("seek") || t.equals("shuffle")
                || t.equals("repeat") || t.equals("infinity")
                || t.equals("queueRemove") || t.equals("queueMove")
                || t.equals("queueClearUpcoming")
                || t.equals("queueShuffle") || t.equals("queue"))
            return false;
        if (t.equals("toggle"))
            return !currentPlaying && !currentAllowed;
        if (t.equals("play")) return !currentAllowed;
        // next/prev/select/playSong/queueAdd e desconhecidos
        // que tocam: toda faixa alvo precisa ser permitida.
        if (targetSongs == null || targetSongs.isEmpty())
            return t.equals("next") || t.equals("prev")
                ? !currentAllowed : true;
        for (String[] s : targetSongs) {
            String title = s != null && s.length > 0 ? s[0] : "";
            String artist = s != null && s.length > 1 ? s[1] : "";
            String album = s != null && s.length > 2 ? s[2] : "";
            if (!KidsProfileCore.musicAllowed(title, artist,
                    album))
                return true;
        }
        return false;
    }

    /** Acoes do painel de controle, na ordem da tela. Sem
     *  sessao comandavel, painel nao abre (lista vazia). */
    static List<String> panelActions(boolean canCommand) {
        List<String> out = new ArrayList<>();
        if (!canCommand) return out;
        String[] ids = {"prev", "toggle", "next", "volumeDown",
            "volumeUp", "shuffle", "repeat", "queue", "search"};
        for (String id : ids) out.add(id);
        return out;
    }

    /** Passo de volume do painel, em pontos 0..100. */
    static int volumeStepPoints(int dir) {
        return dir < 0 ? -7 : dir > 0 ? 7 : 0;
    }

    // ---------- importacao de playlists ----------

    static final String IMP_SPOTIFY_PLAYLIST = "spotify-playlist";
    static final String IMP_SPOTIFY_ALBUM = "spotify-album";
    static final String IMP_YOUTUBE_PLAYLIST = "youtube-playlist";
    static final String IMP_MANUAL = "manual";
    static final String IMP_INVALID = "invalid";

    static final class ImportRef {
        String kind = IMP_INVALID, id = "", error = "";
    }

    static final class Track {
        String title = "", artist = "", album = "";
        Track(String title, String artist, String album) {
            this.title = title == null ? "" : title.trim();
            this.artist = artist == null ? "" : artist.trim();
            this.album = album == null ? "" : album.trim();
        }
    }

    /**
     * Classifica o que a pessoa colou. Link: so https publico
     * dos hosts oficiais (Spotify playlist/album, YouTube/
     * YouTube Music playlist?list=). http, host local/privado,
     * credencial na URL, id malformado e lista privada da
     * conta sao rejeitados com o motivo. Sem link, e texto
     * manual (CSV/JSON/M3U/linhas) p/ parseManual.
     */
    static ImportRef classifyImport(String raw) {
        ImportRef r = new ImportRef();
        String in = raw == null ? "" : raw.trim();
        if (in.isEmpty()) {
            r.error = "Cole um link ou uma lista de músicas.";
            return r;
        }
        boolean looksUrl = in.regionMatches(true, 0, "http://", 0, 7)
            || in.regionMatches(true, 0, "https://", 0, 8)
            || in.contains("://");
        if (!looksUrl) {
            // Link sem esquema colado pela metade nao vira
            // busca de musica silenciosa.
            String low = in.toLowerCase(Locale.ROOT);
            if (!in.contains("\n") && !in.contains(" - ")
                    && (low.contains("spotify.com")
                        || low.contains("youtube.com")
                        || low.contains("youtu.be"))) {
                r.error = "Cole o link completo, começando "
                    + "com https://";
                return r;
            }
            r.kind = IMP_MANUAL;
            return r;
        }
        if (in.contains("\n") || in.contains(" ")) {
            r.error = "Cole só o link, sem texto junto.";
            return r;
        }
        if (!in.regionMatches(true, 0, "https://", 0, 8)) {
            r.error = "Só link https público entra. "
                + "Cole o link oficial da playlist.";
            return r;
        }
        if (!validPublicHttpsUrl(in)) {
            r.error = "Esse link não é público ou está "
                + "malformado.";
            return r;
        }
        String rest = in.substring(8);
        int slash = rest.indexOf('/');
        String host = (slash < 0 ? rest : rest.substring(0, slash))
            .toLowerCase(Locale.ROOT);
        String path = slash < 0 ? "" : rest.substring(slash);
        if (host.equals("open.spotify.com")) {
            Matcher m = Pattern.compile(
                "^/(?:intl-[a-z-]+/)?(playlist|album)/"
                    + "([A-Za-z0-9]{10,30})(?:[/?#].*)?$")
                .matcher(path);
            if (m.matches()) {
                r.kind = m.group(1).equals("album")
                    ? IMP_SPOTIFY_ALBUM : IMP_SPOTIFY_PLAYLIST;
                r.id = m.group(2);
                return r;
            }
            r.error = "Use o link de uma playlist ou álbum "
                + "público do Spotify.";
            return r;
        }
        if (host.equals("music.youtube.com")
                || host.equals("www.youtube.com")
                || host.equals("youtube.com")
                || host.equals("youtu.be")) {
            Matcher m = Pattern.compile(
                "[?&]list=([A-Za-z0-9_-]{10,64})").matcher(path);
            if (!m.find()) {
                r.error = "Use o link da playlist do YouTube "
                    + "Music (com list= no endereço).";
                return r;
            }
            String id = m.group(1);
            if (id.startsWith("LM") || id.startsWith("LL")
                    || id.equals("WL") || id.startsWith("FL")
                    || id.startsWith("RD")) {
                r.error = "Essa é uma lista privada ou "
                    + "automática da conta. Torne a playlist "
                    + "pública e cole o link dela, ou cole a "
                    + "lista em texto (CSV/JSON/M3U).";
                return r;
            }
            r.kind = IMP_YOUTUBE_PLAYLIST;
            r.id = id;
            return r;
        }
        r.error = "Link não reconhecido. Use playlist pública "
            + "do Spotify ou do YouTube Music, ou cole a lista "
            + "em texto (CSV/JSON/M3U).";
        return r;
    }

    static final class ManualResult {
        final List<Track> tracks = new ArrayList<>();
        int skipped = 0;
        String format = "";
    }

    /**
     * Lista colada a mao: JSON (array ou {tracks:[...]} com
     * title/artist/album), M3U (#EXTINF), CSV com cabecalho
     * (title/artist/album ou musica/artista/album, virgula ou
     * ponto-e-virgula, aspas) ou linhas "Artista - Musica".
     * Linha sem titulo conta como pulada, nao quebra o resto.
     */
    static ManualResult parseManual(String raw) {
        ManualResult out = new ManualResult();
        String in = raw == null ? "" : raw.trim();
        if (in.isEmpty()) return out;
        if (in.startsWith("[") || in.startsWith("{")) {
            out.format = "json";
            parseManualJson(in, out);
            return out;
        }
        if (in.contains("#EXTINF") || in.startsWith("#EXTM3U")) {
            out.format = "m3u";
            String album = "";
            for (String line : in.split("\n")) {
                String l = line.trim();
                if (l.startsWith("#EXTALB:")) {
                    album = l.substring(8).trim();
                } else if (l.startsWith("#EXTINF")) {
                    int comma = l.indexOf(',');
                    String rest = comma < 0 ? ""
                        : l.substring(comma + 1).trim();
                    Track t = splitArtistTitle(rest, album);
                    if (t == null) out.skipped++;
                    else out.tracks.add(t);
                }
            }
            return out;
        }
        String[] lines = in.split("\n");
        // CSV com cabecalho reconhecido na primeira linha util.
        for (String line : lines) {
            String l = line.trim();
            if (l.isEmpty()) continue;
            char delim = l.contains(";") ? ';' : ',';
            List<String> head = splitCsvLine(l, delim);
            int ti = -1, ai = -1, ali = -1;
            for (int i = 0; i < head.size(); i++) {
                String h = KidsProfileCore.norm(head.get(i));
                if (h.equals("title") || h.equals("track")
                        || h.equals("song") || h.equals("musica")
                        || h.equals("nome") || h.equals("name"))
                    ti = i;
                else if (h.equals("artist") || h.equals("artists")
                        || h.equals("artista")
                        || h.equals("cantor"))
                    ai = i;
                else if (h.equals("album")) ali = i;
            }
            if (ti >= 0 && (ai >= 0 || head.size() > 1)) {
                out.format = "csv";
                boolean first = true;
                for (String row : lines) {
                    String rl = row.trim();
                    if (rl.isEmpty()) continue;
                    if (first) { first = false; continue; }
                    List<String> cells = splitCsvLine(rl, delim);
                    String title = ti < cells.size()
                        ? cells.get(ti).trim() : "";
                    String artist = ai >= 0 && ai < cells.size()
                        ? cells.get(ai).trim() : "";
                    String album = ali >= 0 && ali < cells.size()
                        ? cells.get(ali).trim() : "";
                    if (title.isEmpty()) { out.skipped++; continue; }
                    out.tracks.add(new Track(title, artist, album));
                }
                return out;
            }
            break;
        }
        out.format = "texto";
        for (String line : lines) {
            String l = line.trim()
                .replaceAll("^[0-9]+[.)]\\s*", "");
            if (l.isEmpty()) continue;
            if (l.startsWith("#")) continue;
            // URL solta nao e musica.
            if (l.contains("://")) { out.skipped++; continue; }
            Track t = splitArtistTitle(l, "");
            if (t == null) out.skipped++;
            else out.tracks.add(t);
        }
        return out;
    }

    private static Track splitArtistTitle(String s, String album) {
        if (s == null) return null;
        String l = s.trim();
        if (l.isEmpty()) return null;
        int dash = l.indexOf(" - ");
        if (dash > 0) {
            String artist = l.substring(0, dash).trim();
            String title = l.substring(dash + 3).trim();
            if (title.isEmpty()) return null;
            return new Track(title, artist, album);
        }
        int tab = l.indexOf('\t');
        if (tab > 0) {
            String artist = l.substring(0, tab).trim();
            String title = l.substring(tab + 1).trim();
            if (!title.isEmpty())
                return new Track(title, artist, album);
        }
        return new Track(l, "", album);
    }

    /** CSV de uma linha com aspas duplas ("" = aspas). */
    static List<String> splitCsvLine(String line, char delim) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (quoted) {
                if (c == '"') {
                    if (i + 1 < line.length()
                            && line.charAt(i + 1) == '"') {
                        cur.append('"'); i++;
                    } else quoted = false;
                } else cur.append(c);
            } else if (c == '"') quoted = true;
            else if (c == delim) {
                out.add(cur.toString()); cur.setLength(0);
            } else cur.append(c);
        }
        out.add(cur.toString());
        return out;
    }

    private static void parseManualJson(String in,
            ManualResult out) {
        Object root = ConnectCore.parseJson(in);
        List<Object> items = ConnectCore.asList(root);
        if (items == null) {
            Map<String, Object> map = ConnectCore.asMap(root);
            if (map != null) {
                for (String k : new String[]{"tracks", "items",
                        "songs", "musicas", "playlist"}) {
                    items = ConnectCore.asList(map.get(k));
                    if (items != null) break;
                }
            }
        }
        if (items == null) { out.skipped++; return; }
        for (Object o : items) {
            Map<String, Object> m = ConnectCore.asMap(o);
            if (m == null) {
                String s = ConnectCore.asStr(o);
                Track t = splitArtistTitle(s, "");
                if (t == null) out.skipped++;
                else out.tracks.add(t);
                continue;
            }
            String title = firstStr(m, "title", "track", "song",
                "name", "musica", "nome");
            String artist = firstStr(m, "artist", "artista",
                "cantor");
            if (artist.isEmpty()) {
                List<Object> artists =
                    ConnectCore.asList(m.get("artists"));
                if (artists != null && !artists.isEmpty()) {
                    Object a0 = artists.get(0);
                    Map<String, Object> am = ConnectCore.asMap(a0);
                    artist = am != null
                        ? ConnectCore.asStr(am.get("name"))
                        : ConnectCore.asStr(a0);
                }
            }
            String album = firstStr(m, "album");
            if (album.isEmpty()) {
                Map<String, Object> am =
                    ConnectCore.asMap(m.get("album"));
                if (am != null)
                    album = ConnectCore.asStr(am.get("name"));
            }
            if (title.trim().isEmpty()) { out.skipped++; continue; }
            out.tracks.add(new Track(title, artist, album));
        }
    }

    private static String firstStr(Map<String, Object> m,
            String... keys) {
        for (String k : keys) {
            String v = ConnectCore.asStr(m.get(k));
            if (!v.trim().isEmpty()) return v;
        }
        return "";
    }

    /** Chave de dedupe artista+titulo normalizada. */
    static String trackKey(String title, String artist) {
        return normKey(artist) + "|" + normKey(title);
    }
    private static String normKey(String s) {
        return KidsProfileCore.norm(s == null ? "" : s)
            .replaceAll("[^a-z0-9]+", " ").trim();
    }

    /** Dedupe mantendo a primeira ocorrencia e a ordem. */
    static List<Track> dedupeTracks(List<Track> in) {
        List<Track> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (in != null) for (Track t : in) {
            if (t == null || t.title.isEmpty()) continue;
            if (seen.add(trackKey(t.title, t.artist)))
                out.add(t);
        }
        return out;
    }

    /**
     * Nota de casamento busca x faixa pedida (0..100).
     * Titulo manda; artista confirma. Abaixo de 50 nao casa:
     * melhor pendente honesta que musica errada na playlist.
     */
    static int matchScore(Track want, String candTitle,
            String candArtist) {
        if (want == null) return 0;
        String wt = normKey(want.title);
        String ct = normKey(candTitle);
        if (wt.isEmpty() || ct.isEmpty()) return 0;
        int score;
        if (wt.equals(ct)) score = 70;
        else if (ct.contains(wt) || wt.contains(ct)) score = 55;
        else {
            // Palavras do titulo pedido presentes no candidato.
            int hit = 0, total = 0;
            for (String w : wt.split(" ")) {
                if (w.length() < 3) continue;
                total++;
                if ((" " + ct + " ").contains(" " + w + " "))
                    hit++;
            }
            score = total == 0 ? 0 : hit * 50 / total;
        }
        String wa = normKey(want.artist);
        String ca = normKey(candArtist);
        if (!wa.isEmpty() && !ca.isEmpty()) {
            if (wa.equals(ca)) score += 30;
            else if (ca.contains(wa) || wa.contains(ca))
                score += 20;
            else score -= 15;
        }
        return Math.max(0, Math.min(100, score));
    }

    /** Indice do melhor candidato com nota >= 50, ou -1. */
    static int bestMatchIndex(Track want,
            List<String[]> candidates) {
        int best = -1, bestScore = 49;
        if (candidates != null)
            for (int i = 0; i < candidates.size(); i++) {
                String[] c = candidates.get(i);
                int s = matchScore(want,
                    c != null && c.length > 0 ? c[0] : "",
                    c != null && c.length > 1 ? c[1] : "");
                if (s > bestScore) { bestScore = s; best = i; }
            }
        return best;
    }

    // ---------- playlists importadas (por perfil) ----------

    static final int IMPORT_MAX_PLAYLISTS = 30;
    static final int IMPORT_MAX_SONGS = 200;

    static final class ImportedPlaylist {
        String id = "", name = "", source = "";
        long createdAt = 0;
        int count = 0, pending = 0, blocked = 0;
        // JSON das faixas casadas (formato Song da MainActivity),
        // opaco pro core: quem monta/le e a tela.
        String songsJson = "[]";
    }

    static String importsKey(String profileId) {
        return "bloco4_imports_" + safeProfile(profileId);
    }

    static String formatImported(List<ImportedPlaylist> all,
            String profileId) {
        StringBuilder b = new StringBuilder("v1|owner=")
            .append(enc(safeProfile(profileId)));
        int n = 0;
        if (all != null) for (ImportedPlaylist p : all) {
            if (p == null || n >= IMPORT_MAX_PLAYLISTS) break;
            n++;
            b.append("\nimp|").append(enc(p.id)).append('|')
                .append(enc(p.name)).append('|')
                .append(enc(p.source)).append('|')
                .append(p.createdAt).append('|')
                .append(p.count).append('|')
                .append(p.pending).append('|')
                .append(p.blocked).append('|')
                .append(enc(p.songsJson));
        }
        return b.toString();
    }

    /** Dono diferente = nenhuma playlist importada daqui. */
    static List<ImportedPlaylist> parseImported(String raw,
            String profileId) {
        List<ImportedPlaylist> out = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return out;
        String owner = null;
        for (String line : raw.split("\n")) {
            String[] p = line.split("\\|", -1);
            if (p.length >= 2 && p[0].equals("v1")
                    && p[1].startsWith("owner=")) {
                owner = dec(p[1].substring(6));
            } else if (p.length >= 9 && p[0].equals("imp")) {
                ImportedPlaylist ip = new ImportedPlaylist();
                ip.id = dec(p[1]);
                ip.name = dec(p[2]);
                ip.source = dec(p[3]);
                try {
                    ip.createdAt = Long.parseLong(p[4]);
                    ip.count = Integer.parseInt(p[5]);
                    ip.pending = Integer.parseInt(p[6]);
                    ip.blocked = Integer.parseInt(p[7]);
                } catch (Exception ignored) {}
                ip.songsJson = dec(p[8]);
                if (ip.songsJson.isEmpty()) ip.songsJson = "[]";
                if (!ip.id.isEmpty() && !ip.name.isEmpty()
                        && out.size() < IMPORT_MAX_PLAYLISTS)
                    out.add(ip);
            }
        }
        if (owner == null
                || !owner.equals(safeProfile(profileId)))
            return new ArrayList<>();
        return out;
    }

    /** Resumo honesto da importacao p/ toast/tela. */
    static String importSummary(int imported, int pending,
            int blocked, int duplicates) {
        StringBuilder b = new StringBuilder();
        b.append(imported).append(imported == 1
            ? " música importada" : " músicas importadas");
        if (pending > 0)
            b.append(" · ").append(pending)
                .append(pending == 1 ? " pendente" : " pendentes");
        if (blocked > 0)
            b.append(" · ").append(blocked)
                .append(blocked == 1
                    ? " bloqueada no perfil infantil"
                    : " bloqueadas no perfil infantil");
        if (duplicates > 0)
            b.append(" · ").append(duplicates)
                .append(duplicates == 1
                    ? " repetida" : " repetidas");
        return b.toString();
    }

    // ---------- codec de campo ----------

    private static String safeProfile(String profileId) {
        String p = profileId == null ? "" : profileId.trim();
        return p.isEmpty() ? "padrao" : p;
    }
    private static String enc(String s) {
        try {
            return URLEncoder.encode(s == null ? "" : s, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            return "";
        }
    }
    private static String dec(String s) {
        try {
            return URLDecoder.decode(s == null ? "" : s, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }
}
