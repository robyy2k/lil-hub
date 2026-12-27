package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.Set;

/**
 * Nucleo puro do Watch Party (sala sincronizada), sem
 * Android, sem rede, sem org.json: a UI/transporte executam,
 * a regra mora aqui. Espelho no PC: pc/watch-party.js (mesmo
 * contrato e mesmas regras; divergencia conhecida so no
 * poster, ver sanitizeDescriptor).
 *
 * Seguranca do payload: descriptor/chat NUNCA carregam URL de
 * stream, token, cookie, e-mail ou UID. O descriptor leva so
 * kind+mediaId (id publico do catalogo) e cada aparelho
 * resolve a propria fonte, igual ao castVideo do Connect v2.
 * Nada aqui loga nem expoe segredo.
 *
 * Relogio: clockOffsetMs = relogioDoHost - relogioLocal
 * (somar ao "agora" local para falar na hora do host).
 */
final class WatchPartyCore {
    private WatchPartyCore() {}

    enum State {
        IDLE, HOSTING, JOINING, SYNCED, REBUFFERING,
        DISCONNECTED
    }

    enum Role { HOST, GUEST }

    enum DriftAction { IGNORE, SMOOTH, SEEK }

    static final int CODE_LENGTH = 6;
    static final int MAX_PARTICIPANTS = 12;
    static final long ROOM_TTL_MS = 30L * 60 * 1000;
    // Sincronia apertada (27/12): tick de 1s na UI, drift
    // <250ms nem mexe, 250-1200 corrige suave (rate), acima
    // seek. PC espelha os mesmos limites.
    static final long DRIFT_IGNORE_MS = 250;
    static final long DRIFT_SMOOTH_MS = 1200;
    // Buffer a frente pra declarar ready (gate "so toca se
    // carregar nos dois"); fim de midia curta/musica pronta
    // dispensa o total (ver isReadyBuffer).
    static final long READY_BUFFER_MS = 3000;
    // Watchdog do convidado: sem ready nesse prazo, a
    // origem atual e declarada falhada e a proxima entra.
    static final long LOAD_WATCHDOG_MS = 18000;
    static final int MAX_CAPS = 64;
    static final int CAP_LENGTH = 32;
    static final long HOST_TIMEOUT_MS = 45L * 1000;
    static final int MAX_CHAT_LENGTH = 120;
    static final int MAX_TITLE_LENGTH = 120;
    static final int MAX_MEDIA_ID_LENGTH = 128;

    // Sem 0/O/1/I (ambiguidade ao ditar/digitar o codigo).
    static final String CODE_ALPHABET =
        "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    static final String[] QUICK_REPLIES = {
        "Espera 1 min", "Bora", "Volta um pouco" };

    // ---------------- codigo da sala ----------------

    static String generateCode(Random random) {
        Random r = random != null ? random
            : new SecureRandom();
        StringBuilder sb = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++)
            sb.append(CODE_ALPHABET.charAt(
                r.nextInt(CODE_ALPHABET.length())));
        return sb.toString();
    }

    static String generateCode() {
        return generateCode(new SecureRandom());
    }

    /** Maiusculas, sem espacos/hifens. Null vira "". Nao
     *  "corrige" O->0 nem I->1: esses caracteres nao existem
     *  no alfabeto, entao o codigo continua invalido. */
    static String normalizeCode(String code) {
        if (code == null) return "";
        StringBuilder sb = new StringBuilder(code.length());
        for (int i = 0; i < code.length(); i++) {
            char c = code.charAt(i);
            if (c == ' ' || c == '-' || c == '\t'
                    || c == '\n' || c == '\r')
                continue;
            sb.append(Character.toUpperCase(c));
        }
        return sb.toString();
    }

    static boolean isValidCode(String code) {
        String n = normalizeCode(code);
        if (n.length() != CODE_LENGTH) return false;
        for (int i = 0; i < n.length(); i++)
            if (CODE_ALPHABET.indexOf(n.charAt(i)) < 0)
                return false;
        return true;
    }

    // ---------------- descriptor ----------------

    /** O que a sala esta assistindo/ouvindo. So id publico
     *  do catalogo; poster ja filtrado por castSafeImage. */
    static final class Descriptor {
        public final String kind;
        public final String mediaId;
        public final String title;
        public final String posterUrl;
        public final int season;
        public final int episode;

        Descriptor(String kind, String mediaId, int season,
                int episode, String title, String posterUrl) {
            this.kind = kind;
            this.mediaId = mediaId;
            this.season = season;
            this.episode = episode;
            this.title = title;
            this.posterUrl = posterUrl;
        }

        @Override public String toString() {
            // Sem posterUrl: URL nao vai pra log.
            return "Descriptor{" + kind + "," + mediaId
                + ",s" + season + "e" + episode + "}";
        }
    }

    private static boolean kindOk(String kind) {
        return "movie".equals(kind) || "series".equals(kind)
            || "anime".equals(kind) || "dorama".equals(kind)
            || "music".equals(kind);
    }

    /** Id publico de catalogo (tmdb/imdb/videoId e afins):
     *  so [A-Za-z0-9._:-], sem URL/token/cookie/e-mail e sem
     *  cara de UID (token opaco longo misto) ou UUID. */
    private static boolean mediaIdOk(String id) {
        if (id.isEmpty()
                || id.length() > MAX_MEDIA_ID_LENGTH)
            return false;
        String low = id.toLowerCase(Locale.ROOT);
        String[] bad = { "http://", "https://", "://",
            "token", "sig=", "signature", "expires",
            "cookie", "authorization", "password", "secret",
            "auth=", "key=", "x-amz", "x-goog", "@" };
        for (String b : bad) if (low.contains(b)) return false;
        boolean upper = false, lower = false, digit = false;
        for (int i = 0; i < id.length(); i++) {
            char c = id.charAt(i);
            if (c >= 'A' && c <= 'Z') upper = true;
            else if (c >= 'a' && c <= 'z') lower = true;
            else if (c >= '0' && c <= '9') digit = true;
            else if (c != '.' && c != '_' && c != ':'
                    && c != '-')
                return false;
        }
        // UUID (8-4-4-4-12 hex) nao e id de catalogo aqui.
        if (id.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-"
                + "[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
                + "[0-9a-fA-F]{12}"))
            return false;
        // Cara de UID: opaco, longo, so alfanumerico misto.
        // Ids reais daqui sao curtos (videoId 11, tt+7,
        // numerico) ou levam separador/prefixo conhecido.
        if (id.length() >= 20 && upper && lower && digit
                && id.indexOf('.') < 0 && id.indexOf('_') < 0
                && id.indexOf(':') < 0
                && id.indexOf('-') < 0)
            return false;
        return true;
    }

    /** Titulo exibivel: sem controle, sem token de URL/e-mail
     *  solto no meio, espacos colapsados, truncado. */
    private static String cleanTitle(String title) {
        if (title == null) return "";
        StringBuilder sb = new StringBuilder();
        for (String tok : title.split("\\s+")) {
            if (tok.isEmpty()) continue;
            String low = tok.toLowerCase(Locale.ROOT);
            if (low.contains("://") || low.startsWith("www.")
                    || tok.indexOf('@') >= 0
                    || low.contains("token=")
                    || low.contains("sig="))
                continue;
            if (sb.length() > 0) sb.append(' ');
            sb.append(tok);
        }
        String out = sb.toString().replaceAll(
            "[\\p{Cntrl}]", "").trim();
        if (out.length() > MAX_TITLE_LENGTH)
            out = out.substring(0, MAX_TITLE_LENGTH).trim();
        return out;
    }

    /** Null se kind invalido ou mediaId sujo/vazio. Poster
     *  SEMPRE via YtmPlaylistCore.castSafeImage (assinado ou
     *  nao-https fora do upgrade conhecido vira ""). No PC a
     *  regra herdada de features.js so remove a query da URL
     *  assinada em vez de descartar: divergencia herdada,
     *  documentada em pc/watch-party.js. */
    static Descriptor sanitizeDescriptor(String kind,
            String mediaId, int season, int episode,
            String title, String posterUrl) {
        String k = kind == null ? ""
            : kind.trim().toLowerCase(Locale.ROOT);
        if (!kindOk(k)) return null;
        String id = mediaId == null ? "" : mediaId.trim();
        if (!mediaIdOk(id)) return null;
        int s = season, e = episode;
        if ("movie".equals(k) || "music".equals(k)) {
            s = 0;
            e = 0;
        } else {
            s = Math.max(0, Math.min(999, s));
            e = Math.max(0, Math.min(9999, e));
        }
        return new Descriptor(k, id, s, e, cleanTitle(title),
            YtmPlaylistCore.castSafeImage(posterUrl));
    }

    /** Identidade do conteudo da sala (kind+id+temporada+
     *  episodio). Titulo/capa nao entram: trocar so a capa
     *  nao e trocar de filme. "" sem descriptor. */
    static String descriptorKey(Descriptor d) {
        if (d == null) return "";
        return d.kind + "|" + d.mediaId + "|" + d.season
            + "|" + d.episode;
    }

    /** Mesmo conteudo (mesma chave)? Null nunca casa. */
    static boolean sameDescriptor(Descriptor a,
            Descriptor b) {
        return a != null && b != null
            && descriptorKey(a).equals(descriptorKey(b));
    }

    // ---------------- sincronia ----------------

    /** Posicao do host projetada para agora. Pausado nao
     *  anda; updatedAt no futuro (skew) nao volta a posicao. */
    static long projectedPositionMs(long hostPositionMs,
            long updatedAtMs, long nowMs, boolean playing,
            long clockOffsetMs) {
        long base = Math.max(0, hostPositionMs);
        if (!playing) return base;
        long hostNow = nowMs + clockOffsetMs;
        long elapsed = hostNow - updatedAtMs;
        if (elapsed < 0) elapsed = 0;
        return base + elapsed;
    }

    /** <250ms ignora, 250-1200ms corrige suave (rate),
     *  acima seek direto. */
    static DriftAction driftAction(long localMs,
            long projectedMs) {
        long diff = Math.abs(localMs - projectedMs);
        if (diff < DRIFT_IGNORE_MS) return DriftAction.IGNORE;
        if (diff <= DRIFT_SMOOTH_MS) return DriftAction.SMOOTH;
        return DriftAction.SEEK;
    }

    // ---------------- caps (origens sem link) ----------------

    /**
     * Nome/id de addon/origem normalizado pra cap: minusculo,
     * sem acento, so [a-z0-9] com espacos colapsados. "King
     * Cine", "king-cine" e "KING  CINE" viram o mesmo texto,
     * entao aparelhos diferentes com o mesmo addon geram o
     * mesmo cap. Nome com cara de URL/e-mail/token nao
     * normaliza ("" = sem cap): cap nunca nasce de link
     * pessoal, e o nome em si nunca viaja, so o hash.
     */
    static String normalizeCapName(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.isEmpty() || t.length() > 80) return "";
        String low = t.toLowerCase(Locale.ROOT);
        if (low.contains("://") || low.startsWith("www.")
                || t.indexOf('@') >= 0
                || low.contains("token") || low.contains("sig=")
                || low.contains("password")
                || low.contains("secret"))
            return "";
        String flat = Normalizer.normalize(t,
            Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        StringBuilder sb = new StringBuilder();
        boolean space = false;
        for (int i = 0; i < flat.length(); i++) {
            char c = Character.toLowerCase(flat.charAt(i));
            if ((c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9')) {
                if (space && sb.length() > 0) sb.append(' ');
                space = false;
                sb.append(c);
            } else {
                space = true;
            }
        }
        String out = sb.toString().trim();
        return out.length() < 2 ? "" : out;
    }

    /** Cap de uma origem: primeiros 32 hex de
     *  SHA-256("wp-cap-v1|" + nome normalizado). "" se o
     *  nome nao normaliza. Mesmo nome com configuracao
     *  diferente (link pessoal de outra conta) gera o mesmo
     *  cap de proposito: ele diz "mesmo addon", nao "mesma
     *  conta/config" -- limite honesto do desenho. */
    static String capFor(String originName) {
        String n = normalizeCapName(originName);
        if (n.isEmpty()) return "";
        try {
            MessageDigest md =
                MessageDigest.getInstance("SHA-256");
            byte[] h = md.digest(("wp-cap-v1|" + n)
                .getBytes(Charset.forName("UTF-8")));
            StringBuilder sb = new StringBuilder(CAP_LENGTH);
            for (int i = 0; i < CAP_LENGTH / 2; i++)
                sb.append(String.format(Locale.ROOT, "%02x",
                    h[i] & 0xff));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Cap valido vindo da rede: exatamente 32 hex
     *  minusculos. Qualquer outra coisa e descartada, nunca
     *  repassada pra UI/log. */
    static boolean isCap(String cap) {
        if (cap == null || cap.length() != CAP_LENGTH)
            return false;
        for (int i = 0; i < cap.length(); i++) {
            char c = cap.charAt(i);
            if (!((c >= '0' && c <= '9')
                    || (c >= 'a' && c <= 'f')))
                return false;
        }
        return true;
    }

    /** Lista de caps limpa: so validos, sem repetir, teto
     *  MAX_CAPS, ordem estavel (ordenada). */
    static List<String> sanitizeCaps(
            Collection<String> raw) {
        Set<String> seen = new LinkedHashSet<String>();
        if (raw != null) {
            for (String c : raw) {
                if (seen.size() >= MAX_CAPS) break;
                if (isCap(c)) seen.add(c);
            }
        }
        List<String> out = new ArrayList<String>(seen);
        Collections.sort(out);
        return Collections.unmodifiableList(out);
    }

    /** Caps de uma lista de nomes de origem (addons
     *  instalados + origens builtin). Nomes nao saem daqui. */
    static List<String> capsForNames(
            Collection<String> names) {
        List<String> caps = new ArrayList<String>();
        if (names != null) {
            for (String n : names) {
                String c = capFor(n);
                if (!c.isEmpty()) caps.add(c);
            }
        }
        return sanitizeCaps(caps);
    }

    /** Intersecao (origens que TODOS tem) de listas de
     *  caps. Lista vazia de alguem = sem comum. */
    static List<String> commonCaps(
            List<List<String>> perParticipant) {
        if (perParticipant == null
                || perParticipant.isEmpty())
            return Collections.emptyList();
        Set<String> acc = null;
        for (List<String> caps : perParticipant) {
            List<String> clean = sanitizeCaps(caps);
            if (acc == null) {
                acc = new LinkedHashSet<String>(clean);
            } else {
                acc.retainAll(clean);
            }
            if (acc.isEmpty()) break;
        }
        return sanitizeCaps(acc);
    }

    /**
     * Rank de preferencia de uma fonte na sala (menor =
     * tenta antes): 0 = mesma origem do anfitriao
     * (sourceCap, "mesma fonte pra todos"), 1 = origem
     * comum a todos, 2 = origem so minha, 3 = origem que ja
     * falhou pra alguem nesta midia (vai pro fim; so entra
     * se nao sobrar outra). Sem cap (origem pessoal/sem
     * nome) = 2: toca local, nunca vira "comum".
     */
    static int sourceRank(String cap, String sourceCap,
            Collection<String> common,
            Collection<String> failed) {
        if (!isCap(cap)) return 2;
        if (failed != null && failed.contains(cap)) return 3;
        if (isCap(sourceCap) && sourceCap.equals(cap))
            return 0;
        if (common != null && common.contains(cap)) return 1;
        return 2;
    }

    // ---------------- gate de prontidao ----------------

    /**
     * Buffer suficiente pra declarar ready: player pronto
     * (STATE_READY, conferido por quem chama) com ~3s a
     * frente, ou o que falta ate o fim quando a midia e
     * curta (musica de 20s nao precisa de 3s alem do fim),
     * ou midia ja toda bufferizada. Duracao desconhecida
     * (<=0) exige os 3s cheios.
     */
    static boolean isReadyBuffer(long positionMs,
            long bufferedMs, long durationMs) {
        long pos = Math.max(0, positionMs);
        long ahead = bufferedMs - pos;
        if (ahead >= READY_BUFFER_MS) return true;
        if (durationMs > 0 && bufferedMs >= durationMs)
            return true;
        if (durationMs > 0 && ahead > 0
                && durationMs - pos <= READY_BUFFER_MS
                && bufferedMs >= durationMs - 250)
            return true;
        return false;
    }

    /**
     * Gate "so toca se carregar nos dois": com intencao de
     * tocar e mais de uma pessoa na sala, segura pausado
     * enquanto o servidor espera ready, nem todos estao
     * prontos, ou a largada (startAtMs, relogio do
     * servidor convertido pra local por quem chama) ainda
     * nao chegou. Sozinho na sala nunca segura.
     */
    static boolean gateHolding(boolean intentPlaying,
            boolean waitingReady, boolean allReady,
            long startAtLocalMs, long nowMs,
            int participantCount) {
        if (!intentPlaying || participantCount <= 1)
            return false;
        if (waitingReady || !allReady) return true;
        return startAtLocalMs > nowMs;
    }

    // ---------------- permissoes ----------------

    /** Host tudo; guest so play/pause se o host liberou.
     *  Acao desconhecida ou role null: ninguem. */
    static boolean canControl(Role role, String action,
            boolean guestPauseAllowed) {
        if (role == null || action == null) return false;
        String a = action.trim().toLowerCase(Locale.ROOT);
        boolean known = "play".equals(a) || "pause".equals(a)
            || "seek".equals(a) || "change".equals(a)
            || "lock".equals(a) || "kick".equals(a)
            || "close".equals(a);
        if (!known) return false;
        if (role == Role.HOST) return true;
        return guestPauseAllowed
            && ("play".equals(a) || "pause".equals(a));
    }

    /** Perfil infantil so entra com PIN verificado (mesma
     *  barreira do resto do app; nao enfraquecer aqui). */
    static boolean canJoin(boolean kidsProfile,
            boolean pinVerified) {
        return !kidsProfile || pinVerified;
    }

    static boolean isRoomExpired(long lastActivityMs,
            long nowMs) {
        if (lastActivityMs <= 0) return true;
        if (nowMs < lastActivityMs) return false;
        return nowMs - lastActivityMs >= ROOM_TTL_MS;
    }

    // ---------------- chat ----------------

    /** Mensagem curta e limpa, ou null. URL/e-mail/token nao
     *  atravessam (chat nao e canal pra vazar link/segredo);
     *  texto longo trunca em MAX_CHAT_LENGTH. */
    static String sanitizeChat(String text) {
        if (text == null) return null;
        String t = text.replaceAll("[\\p{Cntrl}]", " ")
            .replaceAll("\\s+", " ").trim();
        if (t.isEmpty()) return null;
        String low = t.toLowerCase(Locale.ROOT);
        String[] bad = { "http://", "https://", "://",
            "www.", "token=", "sig=", "signature=",
            "expires=", "authorization", "cookie",
            "password", "secret", "bearer " };
        for (String b : bad) if (low.contains(b)) return null;
        if (t.indexOf('@') >= 0) return null;
        if (t.length() > MAX_CHAT_LENGTH)
            t = t.substring(0, MAX_CHAT_LENGTH).trim();
        return t.isEmpty() ? null : t;
    }

    // ---------------- sessao ----------------

    /**
     * Estado local da sala neste aparelho. Nao guarda conta,
     * perfil nem UID: isolamento conta/perfil/convidado e do
     * transporte/UI, que so instancia sessao no escopo certo.
     *
     * generation identifica a encarnacao da sala: o host gera
     * uma nova a cada startHosting; o guest comeca em 0 e ou
     * a UI grava a generation da sala antes dos pacotes, ou o
     * primeiro pacote aceito adota a dele. Pacote de outra
     * generation (sala velha/recriada) e descartado.
     */
    static final class Session {
        public State state = State.IDLE;
        public Role role = null;
        public String code = "";
        public long revision = 0;
        public long generation = 0;
        public long suppressBroadcastUntilMs = 0;
        public int participantCount = 0;
        public boolean guestPauseAllowed = false;
        public boolean locked = false;

        public void startHosting(String roomCode) {
            state = State.HOSTING;
            role = Role.HOST;
            code = normalizeCode(roomCode);
            revision = 0;
            generation = generation + 1;
            suppressBroadcastUntilMs = 0;
            participantCount = 1;
            guestPauseAllowed = false;
            locked = false;
        }

        public void startJoining(String roomCode) {
            state = State.JOINING;
            role = Role.GUEST;
            code = normalizeCode(roomCode);
            revision = 0;
            generation = 0;
            suppressBroadcastUntilMs = 0;
            participantCount = 0;
            guestPauseAllowed = false;
            locked = false;
        }

        public void markSynced() {
            if (state == State.JOINING
                    || state == State.REBUFFERING
                    || state == State.HOSTING)
                state = State.SYNCED;
        }

        public void markRebuffering() {
            if (state == State.SYNCED
                    || state == State.JOINING
                    || state == State.HOSTING)
                state = State.REBUFFERING;
        }

        public void disconnect() {
            state = State.DISCONNECTED;
            participantCount = 0;
            suppressBroadcastUntilMs = 0;
        }

        /** Aceita pacote mais novo da mesma encarnacao.
         *  Revision <= ultima ou generation diferente (ja
         *  conhecida) descarta sem tocar no estado. */
        public boolean acceptPacket(long packetRevision,
                long packetGeneration) {
            if (state == State.IDLE
                    || state == State.DISCONNECTED)
                return false;
            if (packetRevision <= revision) return false;
            if (generation != 0
                    && packetGeneration != generation)
                return false;
            if (generation == 0 && packetGeneration == 0)
                return false;
            generation = packetGeneration;
            revision = packetRevision;
            return true;
        }

        /** Anti-eco: depois de aplicar estado remoto, nao
         *  rebroadcastar o que acabou de receber. */
        public void suppressBroadcast(long nowMs,
                long windowMs) {
            long until = nowMs + Math.max(0, windowMs);
            if (until > suppressBroadcastUntilMs)
                suppressBroadcastUntilMs = until;
        }

        public boolean shouldBroadcast(long nowMs) {
            if (state != State.HOSTING
                    && state != State.SYNCED)
                return false;
            return nowMs >= suppressBroadcastUntilMs;
        }

        /** Guest usa pra desistir/avisar se o host sumiu.
         *  lastHostSeenMs <= 0 = nunca visto = timeout. */
        public boolean hostTimedOut(long lastHostSeenMs,
                long nowMs) {
            if (lastHostSeenMs <= 0) return true;
            if (nowMs < lastHostSeenMs) return false;
            return nowMs - lastHostSeenMs > HOST_TIMEOUT_MS;
        }

        public boolean canAddParticipant() {
            if (state == State.IDLE
                    || state == State.DISCONNECTED)
                return false;
            if (locked) return false;
            return participantCount < MAX_PARTICIPANTS;
        }
    }
}
