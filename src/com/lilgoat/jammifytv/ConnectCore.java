package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Protocolo Connect v2 (musica em um aparelho por perfil),
 * logica pura: sem Android, sem org.json. O documento continua
 * users/{uid}/state/music_now com os campos string "now" e
 * "queue"; o v2 vive DENTRO dessas strings.
 *
 * SCHEMA CANONICO UNICO (Android e PC, escrita):
 *   now = {v:2, updatedAt,
 *     sessions:{profileId:{profileId, activeDeviceId,
 *       deviceName, platform, song, posMs, durMs, playing,
 *       released, updatedAt, sessionUpdatedAt, seq,
 *       commandId, volume:0..100|-1, volumeScale:100,
 *       lastCommandId, commandAckAt,
 *       command:null|{commandId, targetDeviceId,
 *         originDeviceId, profileId, type, payload,
 *         createdAt, expiresAt}}},
 *     devices:{deviceId:{deviceId, deviceName, platform,
 *       profileId, lastSeen, isPlaying}}}
 *   queue = {v:2, byProfile:{profileId:{songs, index,
 *     shuffle, repeat, at, device, profileId}}}
 * Volume conhecido e 0..100 nos dois lados (Android
 * desconhecido -1, PC null), com volumeScale:100. O ack do
 * ativo e lastCommandId=commandId + commandAckAt +
 * command=null na sessao publicada.
 * Tipos canonicos: play|pause|toggle|next|prev|seek|shuffle|
 * repeat|infinity|select|playSong|queue|queueAdd|
 * queueRemove|queueMove|queueClearUpcoming|queueShuffle|
 * volume. Payloads canonicos:
 *   play/pause/toggle/queueClearUpcoming/queueShuffle: {}
 *   next/prev: {count:1..20}
 *   seek: {posMs}  shuffle: {shuffle}  repeat: {repeat:0|1|2}
 *   infinity: {enabled}
 *   select: {index, songId, songs?, song?, shuffle?, repeat?}
 *   playSong: {song, queue:[song], index, shuffle, repeat}
 *   queue: {queue:{songs, index, shuffle, repeat}}
 *   queueAdd: {song, position:next|end|auto, dedupeUpcoming?}
 *   queueRemove: {index, songId}
 *   queueMove: {fromIndex, toIndex, songId}
 *   volume: {level:0..100, levelScale:100} e/ou
 *     {delta:-100..100, deltaScale:100}
 *   castVideo: {item:{id,kind2,title,origTitle,image,
 *     backdrop,extra,extra2,ageRating,imdbId,sub},
 *     season, episode, posMs, playing} -- Cast do celular
 *     pra TV/projetor do mesmo perfil. Mesmo documento e
 *     mesmos campos (sem schema novo de documento); so o
 *     tipo de comando e novo. Payload NUNCA leva URL/token/
 *     cabecalho: a TV resolve a fonte dela. Diferente dos
 *     comandos de musica, o alvo nao precisa ser o aparelho
 *     ativo da sessao (a TV pode estar ociosa) e a sessao
 *     pode estar released; quem nao conhece o tipo confirma
 *     sem aplicar e o celular avisa o timeout.
 *
 * LEITURA TOLERANTE LEGADA (nunca escrita): comando tambem em
 * now.commands[profileId] (Android antigo), dobrado pra
 * sessions[profileId].command (mesmo commandId nos dois
 * lugares = um so; diferente = o mais novo; ackado some);
 * aliases previous, jumpQueue/playQueue->select,
 * queuePlayNext->queueAdd next, queueClear->
 * queueClearUpcoming, queueReorder->queueMove; payloads seek
 * positionMs/pos, select songs+index ou index+songId ou
 * queue{...}, queueMove index/to, volume level/delta legado
 * 0..1 detectavel (sem *Scale: 0<level<=1 e fracao, level>1
 * e percentual; 0<|delta|<1 e fracao, senao pontos) e volume
 * de sessao legado 0..1 (sem volumeScale: 0<volume<=1 e
 * fracao). O *Scale:100 canonico resolve o 1% x 100% legado,
 * que sem marcador e ambiguo.
 *
 * Leitura legada v1: now plano vira a sessao de now.profile
 * (vazio cai em "perfil1", o perfil padrao do Taste) e queue
 * plana vira byProfile[profile]. Escrita sempre v2 canonica,
 * preservando sessoes/filas de outros perfis, aparelhos
 * recentes, comando pendente, ack e volume.
 *
 * Como org.json nao existe fora do Android (o android.jar de
 * compilacao so tem stubs), este arquivo traz um parser/escritor
 * JSON minimo proprio: a logica inteira roda num harness javac
 * comum, sem stub. Song/fila viajam como arvore generica
 * (Map/List/String/Number/Boolean) sem o core conhecer o formato.
 */
final class ConnectCore {
    private ConnectCore() {}

    // Tempos do protocolo (ms), identicos no PC.
    static final long ONLINE_MS = 35000;       // lastSeen ate aqui = online
    static final long GATE_FRESH_MS = 20000;   // sessao tocando que bloqueia o gate
    static final long DEVICE_PRUNE_MS = 10 * 60 * 1000L;
    static final long RACE_WINDOW_MS = 3000;
    static final long SNAPSHOT_STALE_MS = 6000;
    static final long COMMAND_TTL_MS = 30000;  // comando velho nao aplica

    static final class Session {
        String profileId = "", activeDeviceId = "", deviceName = "";
        // Nome real/modelo/apelido: campos aditivos do v2.
        // Cliente antigo ignora; ao republicar, o aparelho
        // dono recoloca. deviceName ja e o nome de exibicao
        // (apelido se houver, senao nome real).
        String deviceModel = "", deviceNickname = "";
        String platform = "", commandId = "";
        Object song; // arvore JSON da faixa (Map) ou null
        long posMs, durMs, updatedAt, sessionUpdatedAt, seq;
        boolean playing, released;
        double volume = -1; // 0..100 do ativo; -1 desconhecido
        String lastCommandId = ""; // ultimo comando aplicado (ack)
        long commandAckAt;
        Command command; // pendente canonico ou null
        Session copy() {
            Session s = new Session();
            s.profileId = profileId; s.activeDeviceId = activeDeviceId;
            s.deviceName = deviceName; s.platform = platform;
            s.deviceModel = deviceModel;
            s.deviceNickname = deviceNickname;
            s.commandId = commandId; s.song = song;
            s.posMs = posMs; s.durMs = durMs; s.updatedAt = updatedAt;
            s.sessionUpdatedAt = sessionUpdatedAt; s.seq = seq;
            s.playing = playing; s.released = released;
            s.volume = volume; s.lastCommandId = lastCommandId;
            s.commandAckAt = commandAckAt;
            s.command = command == null ? null : command.copy();
            return s;
        }
    }
    static final class Device {
        String deviceId = "", deviceName = "", platform = "";
        String deviceModel = "", deviceNickname = "";
        String profileId = "";
        long lastSeen;
        boolean isPlaying;
        Device copy() {
            Device d = new Device();
            d.deviceId = deviceId; d.deviceName = deviceName;
            d.deviceModel = deviceModel;
            d.deviceNickname = deviceNickname;
            d.platform = platform; d.profileId = profileId;
            d.lastSeen = lastSeen; d.isPlaying = isPlaying;
            return d;
        }
    }
    static final class Command {
        String commandId = "", targetDeviceId = "";
        String originDeviceId = "", profileId = "", type = "";
        Object payload; // arvore JSON (Map) ou null
        long createdAt, expiresAt;
        Command copy() {
            Command c = new Command();
            c.commandId = commandId;
            c.targetDeviceId = targetDeviceId;
            c.originDeviceId = originDeviceId;
            c.profileId = profileId; c.type = type;
            c.payload = payload; c.createdAt = createdAt;
            c.expiresAt = expiresAt;
            return c;
        }
    }
    static final class NowDoc {
        long updatedAt;
        final Map<String, Session> sessions =
            new LinkedHashMap<String, Session>();
        final Map<String, Device> devices =
            new LinkedHashMap<String, Device>();
        // Legado interno: parse dobra pra sessao e limpa;
        // nunca serializado (escrita so canonica).
        final Map<String, Command> commands =
            new LinkedHashMap<String, Command>();
        boolean fromV1;
        String v1Profile = "";
    }
    static final class QueueEntry {
        final List<Object> songs = new ArrayList<Object>();
        int index, repeat;
        boolean shuffle;
        long at;
        String device = "", profileId = "";
    }
    static final class QueueDoc {
        final Map<String, QueueEntry> byProfile =
            new LinkedHashMap<String, QueueEntry>();
    }

    // ---------- schema canonico: tipos/payload/volume ----------
    static boolean isCanonicalType(String type) {
        if (type == null) return false;
        String[] known = {"play", "pause", "toggle", "next",
            "prev", "seek", "shuffle", "repeat", "infinity",
            "select", "playSong", "queue", "queueAdd",
            "queueRemove", "queueMove", "queueClearUpcoming",
            "queueShuffle", "volume", "castVideo"};
        for (String k : known) if (k.equals(type)) return true;
        return false;
    }
    static String canonicalType(String rawType) {
        String t = rawType == null ? "" : rawType.trim();
        if (isCanonicalType(t)) return t;
        String lower = t.toLowerCase(java.util.Locale.ROOT);
        if ("previous".equals(lower)) return "prev";
        if ("jumpqueue".equals(lower)
                || "playqueue".equals(lower)) return "select";
        if ("queueplaynext".equals(lower)) return "queueAdd";
        if ("queueclear".equals(lower))
            return "queueClearUpcoming";
        if ("queuereorder".equals(lower)) return "queueMove";
        String[] known = {"play", "pause", "toggle", "next",
            "prev", "seek", "shuffle", "repeat", "infinity",
            "select", "playSong", "queue", "queueAdd",
            "queueRemove", "queueMove", "queueClearUpcoming",
            "queueShuffle", "volume", "castVideo"};
        for (String k : known)
            if (k.toLowerCase(java.util.Locale.ROOT).equals(lower))
                return k;
        return t; // desconhecido: le e confirma, nao aplica
    }
    static double clampVolumePercent(double v) {
        return Math.max(0, Math.min(100, Math.round(v)));
    }
    // Volume pra percentual 0..100 (-1 = desconhecido).
    // Canonico traz scale:100; legado sem marcador: fracao
    // 0..1 detectavel (0<valor<=1), acima percentual.
    static double volumeToPercent(Object raw, Object scale) {
        if (raw == null) return -1;
        double v = asDouble(raw, -1);
        if (v < 0) return -1;
        if (asLong(scale, 0) == 100)
            return clampVolumePercent(v);
        if (v > 0 && v <= 1) return clampVolumePercent(v * 100);
        return clampVolumePercent(v);
    }
    static double deltaToPercent(Object raw, Object scale) {
        double v = asDouble(raw, 0);
        double d = v;
        if (asLong(scale, 0) != 100 && v != 0
                && Math.abs(v) < 1)
            d = v * 100; // delta legado em fracao 0..1
        d = Math.round(d * 10) / 10.0;
        return Math.max(-100, Math.min(100, d));
    }
    // Payload de qualquer frente -> payload canonico (Map
    // novo; extras preservados, chaves legadas somem).
    @SuppressWarnings("unchecked")
    static Map<String, Object> canonicalPayload(String type,
            String rawType, Object rawPayload) {
        Map<String, Object> p =
            new LinkedHashMap<String, Object>();
        Map<String, Object> in = asMap(rawPayload);
        if (in != null) p.putAll(in);
        String rawLower = rawType == null ? ""
            : rawType.trim().toLowerCase(java.util.Locale.ROOT);
        if ("seek".equals(type)) {
            Object pos = p.containsKey("posMs") ? p.get("posMs")
                : p.containsKey("positionMs")
                    ? p.get("positionMs") : p.get("pos");
            p.put("posMs", Long.valueOf(
                Math.max(0, asLong(pos, 0))));
            p.remove("positionMs"); p.remove("pos");
        } else if ("next".equals(type) || "prev".equals(type)) {
            long count = asLong(p.get("count"), 1);
            if (count <= 0) count = 1;
            p.put("count", Long.valueOf(
                Math.max(1, Math.min(20, count))));
        } else if ("shuffle".equals(type)) {
            if (!p.containsKey("shuffle")
                    && p.containsKey("enabled"))
                p.put("shuffle",
                    Boolean.valueOf(asBool(p.get("enabled"))));
            if (p.containsKey("shuffle"))
                p.put("shuffle",
                    Boolean.valueOf(asBool(p.get("shuffle"))));
            p.remove("enabled");
        } else if ("repeat".equals(type)) {
            if (p.containsKey("repeat"))
                p.put("repeat", Long.valueOf(Math.max(0,
                    Math.min(2, asLong(p.get("repeat"), 0)))));
        } else if ("infinity".equals(type)) {
            if (!p.containsKey("enabled")
                    && p.containsKey("infinity"))
                p.put("enabled",
                    Boolean.valueOf(asBool(p.get("infinity"))));
            if (p.containsKey("enabled"))
                p.put("enabled",
                    Boolean.valueOf(asBool(p.get("enabled"))));
            p.remove("infinity");
        } else if ("volume".equals(type)) {
            if (!p.containsKey("level") && p.containsKey("volume"))
                p.put("level", p.get("volume"));
            p.remove("volume");
            if (p.containsKey("level")) {
                double level = volumeToPercent(p.get("level"),
                    p.get("levelScale"));
                if (level >= 0) {
                    p.put("level", numberValue(level));
                    p.put("levelScale", Long.valueOf(100));
                } else {
                    p.remove("level"); p.remove("levelScale");
                }
            }
            if (p.containsKey("delta")) {
                p.put("delta", numberValue(deltaToPercent(
                    p.get("delta"), p.get("deltaScale"))));
                p.put("deltaScale", Long.valueOf(100));
            }
        } else if ("queueAdd".equals(type)) {
            if ("queueplaynext".equals(rawLower)) {
                p.put("position", "next");
                if (!p.containsKey("dedupeUpcoming"))
                    p.put("dedupeUpcoming", Boolean.TRUE);
            }
            String pos = asStr(p.get("position"));
            if (!"next".equals(pos) && !"end".equals(pos)
                    && !"auto".equals(pos))
                p.put("position",
                    asBool(p.get("next")) ? "next" : "auto");
            p.remove("next");
            Map<String, Object> song = asMap(p.get("song"));
            if (song != null && asStr(p.get("songId")).isEmpty())
                p.put("songId", asStr(song.get("id")));
        } else if ("queueRemove".equals(type)) {
            if (!p.containsKey("index"))
                p.put("index", p.containsKey("at")
                    ? p.get("at") : p.get("fromIndex"));
            if (p.get("index") != null)
                p.put("index", Long.valueOf(
                    asLong(p.get("index"), -1)));
            p.remove("at"); p.remove("fromIndex");
        } else if ("queueMove".equals(type)) {
            if (!p.containsKey("fromIndex"))
                p.put("fromIndex", p.containsKey("index")
                    ? p.get("index") : p.containsKey("from")
                        ? p.get("from") : p.get("at"));
            if (!p.containsKey("toIndex")) {
                if (p.containsKey("to"))
                    p.put("toIndex", p.get("to"));
                else if (p.containsKey("destinationIndex"))
                    p.put("toIndex", p.get("destinationIndex"));
                else if (p.containsKey("fromIndex")
                        && p.containsKey("dir"))
                    p.put("toIndex", Long.valueOf(
                        asLong(p.get("fromIndex"), 0)
                            + asLong(p.get("dir"), 0)));
            }
            if (p.get("fromIndex") != null)
                p.put("fromIndex", Long.valueOf(
                    asLong(p.get("fromIndex"), -1)));
            if (p.get("toIndex") != null)
                p.put("toIndex", Long.valueOf(
                    asLong(p.get("toIndex"), -1)));
            p.remove("index"); p.remove("from"); p.remove("at");
            p.remove("to"); p.remove("destinationIndex");
            p.remove("dir");
        } else if ("select".equals(type)) {
            if (asList(p.get("queue")) != null
                    && asList(p.get("songs")) == null)
                p.put("songs", p.get("queue"));
            Map<String, Object> q = asMap(p.get("queue"));
            if (q != null) {
                if (asList(p.get("songs")) == null
                        && asList(q.get("songs")) != null)
                    p.put("songs", q.get("songs"));
                if (!p.containsKey("index")
                        && q.containsKey("index"))
                    p.put("index", q.get("index"));
                if (!p.containsKey("shuffle")
                        && q.containsKey("shuffle"))
                    p.put("shuffle", Boolean.valueOf(
                        asBool(q.get("shuffle"))));
                if (!p.containsKey("repeat")
                        && q.containsKey("repeat"))
                    p.put("repeat", Long.valueOf(Math.max(0,
                        Math.min(2, asLong(q.get("repeat"), 0)))));
            }
            p.remove("queue");
            List<Object> songs = asList(p.get("songs"));
            if (songs != null) p.put("songs", songsWithId(songs));
            if (p.containsKey("index"))
                p.put("index", Long.valueOf(
                    asLong(p.get("index"), -1)));
            Map<String, Object> song = asMap(p.get("song"));
            if (asStr(p.get("songId")).isEmpty() && song != null)
                p.put("songId", asStr(song.get("id")));
            List<Object> sl = asList(p.get("songs"));
            long idx = asLong(p.get("index"), -1);
            if (asStr(p.get("songId")).isEmpty() && sl != null
                    && idx >= 0 && idx < sl.size()) {
                Map<String, Object> at = asMap(sl.get((int) idx));
                if (at != null) p.put("songId", asStr(at.get("id")));
            }
        } else if ("playSong".equals(type)) {
            if (asList(p.get("queue")) == null
                    && asList(p.get("songs")) != null)
                p.put("queue", p.get("songs"));
            p.remove("songs");
            List<Object> queue = asList(p.get("queue"));
            if (queue != null) {
                queue = songsWithId(queue);
                p.put("queue", queue);
            }
            Map<String, Object> song = asMap(p.get("song"));
            if ((queue == null || queue.isEmpty())
                    && song != null
                    && !asStr(song.get("id")).isEmpty()) {
                queue = new ArrayList<Object>();
                queue.add(song);
                p.put("queue", queue);
                if (!p.containsKey("index"))
                    p.put("index", Long.valueOf(0));
            }
            if (p.containsKey("index"))
                p.put("index", Long.valueOf(
                    asLong(p.get("index"), 0)));
            long idx = asLong(p.get("index"), 0);
            if (song == null && queue != null
                    && idx >= 0 && idx < queue.size())
                p.put("song", queue.get((int) idx));
            song = asMap(p.get("song"));
            if (asStr(p.get("songId")).isEmpty() && song != null)
                p.put("songId", asStr(song.get("id")));
            if (p.containsKey("shuffle"))
                p.put("shuffle",
                    Boolean.valueOf(asBool(p.get("shuffle"))));
            if (p.containsKey("repeat"))
                p.put("repeat", Long.valueOf(Math.max(0,
                    Math.min(2, asLong(p.get("repeat"), 0)))));
        } else if ("queue".equals(type)) {
            Map<String, Object> q = asMap(p.get("queue"));
            if (q == null && asList(p.get("queue")) != null) {
                q = new LinkedHashMap<String, Object>();
                q.put("songs", p.get("queue"));
                q.put("index", Long.valueOf(
                    asLong(p.get("index"), 0)));
                q.put("shuffle",
                    Boolean.valueOf(asBool(p.get("shuffle"))));
                q.put("repeat", Long.valueOf(
                    asLong(p.get("repeat"), 0)));
            }
            if (q == null && asList(p.get("songs")) != null) {
                q = new LinkedHashMap<String, Object>();
                q.put("songs", p.get("songs"));
                q.put("index", Long.valueOf(
                    asLong(p.get("index"), 0)));
                q.put("shuffle",
                    Boolean.valueOf(asBool(p.get("shuffle"))));
                q.put("repeat", Long.valueOf(
                    asLong(p.get("repeat"), 0)));
            }
            if (q != null) {
                Map<String, Object> out =
                    new LinkedHashMap<String, Object>(q);
                List<Object> songs = asList(q.get("songs"));
                out.put("songs", songs == null
                    ? new ArrayList<Object>()
                    : songsWithId(songs));
                out.put("index", Long.valueOf(Math.max(0,
                    asLong(q.get("index"), 0))));
                out.put("shuffle",
                    Boolean.valueOf(asBool(q.get("shuffle"))));
                out.put("repeat", Long.valueOf(Math.max(0,
                    Math.min(2, asLong(q.get("repeat"), 0)))));
                p.put("queue", out);
            }
            p.remove("songs"); p.remove("index");
            p.remove("shuffle"); p.remove("repeat");
        } else if ("castVideo".equals(type)) {
            // Allowlist fechada: URL assinada, token, cabecalho
            // ou qualquer extra nao atravessa no comando.
            Map<String, Object> out =
                new LinkedHashMap<String, Object>();
            Map<String, Object> item = asMap(p.get("item"));
            if (item != null) {
                Map<String, Object> clean =
                    new LinkedHashMap<String, Object>();
                String[] keep = {"id", "kind2", "title",
                    "origTitle", "image", "backdrop", "extra",
                    "extra2", "ageRating", "imdbId", "sub"};
                for (String k : keep) {
                    String v = asStr(item.get(k));
                    if (!v.isEmpty())
                        clean.put(k, v.length() > 600
                            ? v.substring(0, 600) : v);
                }
                out.put("item", clean);
            }
            out.put("season", Long.valueOf(Math.max(1,
                Math.min(99, asLong(p.get("season"), 1)))));
            out.put("episode", Long.valueOf(Math.max(1,
                Math.min(999, asLong(p.get("episode"), 1)))));
            out.put("posMs", Long.valueOf(
                Math.max(0, asLong(p.get("posMs"), 0))));
            out.put("playing",
                Boolean.valueOf(asBool(p.get("playing"))));
            return out;
        }
        return p;
    }
    static List<Object> songsWithId(List<Object> songs) {
        List<Object> out = new ArrayList<Object>();
        for (Object o : songs) {
            Map<String, Object> m = asMap(o);
            if (m != null && !asStr(m.get("id")).isEmpty())
                out.add(o);
        }
        return out;
    }
    static Object numberValue(double v) {
        if (v == Math.round(v)) return Long.valueOf(Math.round(v));
        return Double.valueOf(v);
    }
    // Normaliza um comando (leitura tolerante ou escrita do
    // seguidor): tipo/payload canonicos, expiresAt completo.
    // Devolve copia nova ou null se inutilizavel.
    static Command normalizeCommand(Command raw,
            String profileFallback, String targetFallback) {
        if (raw == null) return null;
        Command c = new Command();
        c.commandId = raw.commandId == null ? "" : raw.commandId;
        c.targetDeviceId = raw.targetDeviceId == null
                || raw.targetDeviceId.isEmpty()
            ? (targetFallback == null ? "" : targetFallback)
            : raw.targetDeviceId;
        c.originDeviceId = raw.originDeviceId == null
            ? "" : raw.originDeviceId;
        c.profileId = raw.profileId == null
                || raw.profileId.isEmpty()
            ? (profileFallback == null ? "" : profileFallback)
            : raw.profileId;
        String rawType = raw.type == null ? "" : raw.type;
        c.type = canonicalType(rawType);
        c.payload = canonicalPayload(c.type, rawType,
            raw.payload);
        c.createdAt = raw.createdAt;
        c.expiresAt = raw.expiresAt;
        if (c.expiresAt <= c.createdAt)
            c.expiresAt = c.createdAt + COMMAND_TTL_MS;
        if (c.commandId.isEmpty() || c.type.isEmpty()
                || c.targetDeviceId.isEmpty()
                || c.profileId.isEmpty() || c.createdAt <= 0)
            return null;
        return c;
    }
    static boolean commandExpired(Command c, long now) {
        if (c == null) return true;
        long expires = c.expiresAt > c.createdAt
            ? c.expiresAt : c.createdAt + COMMAND_TTL_MS;
        return now > expires || c.createdAt > now + 60000;
    }
    // Poda comando que nao pode mais aplicar nesta sessao.
    static void pruneSessionCommand(Session s, long now) {
        if (s == null || s.command == null) return;
        Command c = s.command;
        // Cast pra TV: alvo nao precisa ser o ativo da musica
        // nem a sessao estar viva; perfil, prazo e ack mandam.
        boolean cast = "castVideo".equals(c.type);
        if (commandExpired(c, now)
                || c.commandId.equals(s.lastCommandId)
                || !c.profileId.equals(s.profileId)
                || (!cast
                    && !c.targetDeviceId.equals(s.activeDeviceId))
                || (!cast && s.released))
            s.command = null;
    }
    // Dobra commands[pid] legado pra sessao (canonico).
    static void foldLegacyCommands(NowDoc doc) {
        if (doc.commands.isEmpty()) return;
        Map<String, Command> legacy =
            new LinkedHashMap<String, Command>(doc.commands);
        doc.commands.clear();
        for (Map.Entry<String, Command> e : legacy.entrySet()) {
            String pid = e.getKey();
            Session session = doc.sessions.get(pid);
            Command cmd = normalizeCommand(e.getValue(), pid,
                session == null ? "" : session.activeDeviceId);
            if (cmd == null || !pid.equals(cmd.profileId))
                continue;
            if (session == null) {
                Session synth = new Session();
                synth.profileId = pid;
                synth.activeDeviceId = cmd.targetDeviceId;
                synth.updatedAt = cmd.createdAt;
                synth.command = cmd;
                doc.sessions.put(pid, synth);
                continue;
            }
            Command current = session.command;
            Command chosen = current == null
                    || cmd.createdAt > current.createdAt
                ? cmd : current;
            session.command = chosen.commandId.equals(
                    session.lastCommandId) ? null : chosen;
        }
    }

    // ---------- leitura v1/v2 ----------
    static NowDoc parseNow(String raw) {
        NowDoc doc = new NowDoc();
        Map<String, Object> root = asMap(parseJson(raw));
        if (root == null) return doc;
        if (asLong(root.get("v"), 0) >= 2
                || root.containsKey("sessions")
                || root.containsKey("devices")
                || root.containsKey("commands")) {
            doc.updatedAt = asLong(root.get("updatedAt"), 0);
            Map<String, Object> sessions = asMap(root.get("sessions"));
            if (sessions != null) for (Map.Entry<String, Object> e
                    : sessions.entrySet()) {
                Session s = sessionFrom(asMap(e.getValue()),
                    e.getKey());
                if (s == null) continue;
                // Igualdade estrita: a chave sessions[pid] e o
                // dono; profileId divergente dentro nao move a
                // sessao pra outro perfil.
                s.profileId = e.getKey();
                if (s.command != null
                        && !s.profileId.equals(s.command.profileId))
                    s.command = null;
                doc.sessions.put(s.profileId, s);
            }
            Map<String, Object> devices = asMap(root.get("devices"));
            if (devices != null) for (Map.Entry<String, Object> e
                    : devices.entrySet()) {
                Device d = deviceFrom(asMap(e.getValue()));
                if (d == null) continue;
                if (d.deviceId.isEmpty()) d.deviceId = e.getKey();
                doc.devices.put(d.deviceId, d);
            }
            Map<String, Object> commands = asMap(root.get("commands"));
            if (commands != null) for (Map.Entry<String, Object> e
                    : commands.entrySet()) {
                Command cmd = commandFrom(asMap(e.getValue()));
                if (cmd == null) continue;
                if (cmd.profileId.isEmpty()) cmd.profileId = e.getKey();
                if (!e.getKey().equals(cmd.profileId)) continue;
                doc.commands.put(cmd.profileId, cmd);
            }
            foldLegacyCommands(doc);
            return doc;
        }
        // v1 plano: {v:1, device, kind, song, posMs, durMs,
        // playing, released, profile, updatedAt, seq}
        String device = asStr(root.get("device"));
        if (device.isEmpty()) return doc;
        doc.fromV1 = true;
        String profile = asStr(root.get("profile"));
        doc.v1Profile = profile;
        if (profile.isEmpty()) profile = "perfil1";
        Session s = new Session();
        s.profileId = profile;
        s.activeDeviceId = device;
        s.platform = asStr(root.get("kind"));
        s.deviceName = defaultDeviceName(s.platform);
        s.song = root.get("song");
        s.posMs = asLong(root.get("posMs"), 0);
        s.durMs = asLong(root.get("durMs"), 0);
        s.playing = asBool(root.get("playing"));
        s.released = asBool(root.get("released"));
        s.updatedAt = asLong(root.get("updatedAt"), 0);
        s.sessionUpdatedAt = s.updatedAt;
        s.seq = asLong(root.get("seq"), 0);
        s.commandId = "v1-" + device + "-" + s.seq;
        s.volume = volumeToPercent(root.get("volume"),
            root.get("volumeScale"));
        s.lastCommandId = asStr(root.get("lastCommandId"));
        s.commandAckAt = asLong(root.get("commandAckAt"), 0);
        Command v1Cmd = commandFrom(asMap(root.get("command")));
        if (v1Cmd != null)
            s.command = normalizeCommand(v1Cmd, profile, device);
        if (s.command != null
                && s.command.commandId.equals(s.lastCommandId))
            s.command = null;
        doc.sessions.put(profile, s);
        doc.updatedAt = s.updatedAt;
        Device d = new Device();
        d.deviceId = device; d.deviceName = s.deviceName;
        d.platform = s.platform; d.profileId = profile;
        d.lastSeen = s.updatedAt;
        d.isPlaying = s.playing && !s.released;
        doc.devices.put(device, d);
        Map<String, Object> v1Commands =
            asMap(root.get("commands"));
        if (v1Commands != null)
            for (Map.Entry<String, Object> e
                    : v1Commands.entrySet()) {
                Command cmd = commandFrom(asMap(e.getValue()));
                if (cmd == null) continue;
                if (cmd.profileId.isEmpty())
                    cmd.profileId = e.getKey();
                doc.commands.put(cmd.profileId, cmd);
            }
        foldLegacyCommands(doc);
        return doc;
    }
    static QueueDoc parseQueue(String raw, String v1Profile) {
        QueueDoc doc = new QueueDoc();
        Map<String, Object> root = asMap(parseJson(raw));
        if (root == null) return doc;
        if (asLong(root.get("v"), 0) >= 2) {
            Map<String, Object> by = asMap(root.get("byProfile"));
            if (by != null) for (Map.Entry<String, Object> e
                    : by.entrySet()) {
                QueueEntry q = queueEntryFrom(asMap(e.getValue()));
                if (q == null) continue;
                q.profileId = e.getKey();
                doc.byProfile.put(q.profileId, q);
            }
            return doc;
        }
        // v1 plano: {songs, index, shuffle, repeat, at, device}
        QueueEntry q = queueEntryFrom(root);
        if (q == null) return doc;
        String profile = asStr(root.get("profile"));
        if (profile.isEmpty()) profile = v1Profile == null ? "" : v1Profile;
        if (profile.isEmpty() && root.containsKey("songs"))
            profile = "";
        q.profileId = profile;
        doc.byProfile.put(profile, q);
        return doc;
    }
    private static Session sessionFrom(Map<String, Object> m,
            String profileFallback) {
        if (m == null) return null;
        Session s = new Session();
        s.profileId = asStr(m.get("profileId"));
        if (s.profileId.isEmpty())
            s.profileId = profileFallback == null
                ? "" : profileFallback;
        s.activeDeviceId = asStr(m.get("activeDeviceId"));
        s.deviceName = asStr(m.get("deviceName"));
        s.deviceModel = asStr(m.get("deviceModel"));
        s.deviceNickname = asStr(m.get("deviceNickname"));
        s.platform = asStr(m.get("platform"));
        s.commandId = asStr(m.get("commandId"));
        s.song = m.get("song");
        s.posMs = asLong(m.get("posMs"), 0);
        s.durMs = asLong(m.get("durMs"), 0);
        s.playing = asBool(m.get("playing"));
        s.released = asBool(m.get("released"));
        s.updatedAt = asLong(m.get("updatedAt"), 0);
        s.sessionUpdatedAt = asLong(m.get("sessionUpdatedAt"),
            s.updatedAt);
        s.seq = asLong(m.get("seq"), 0);
        s.volume = volumeToPercent(m.get("volume"),
            m.get("volumeScale"));
        s.lastCommandId = asStr(m.get("lastCommandId"));
        s.commandAckAt = asLong(m.get("commandAckAt"), 0);
        Command cmd = commandFrom(asMap(m.get("command")));
        if (cmd != null)
            s.command = normalizeCommand(cmd, s.profileId,
                s.activeDeviceId);
        if (s.command != null
                && (s.command.commandId.equals(s.lastCommandId)
                    || !s.profileId.equals(s.command.profileId)))
            s.command = null;
        return s;
    }
    private static Command commandFrom(Map<String, Object> m) {
        if (m == null) return null;
        Command c = new Command();
        c.commandId = asStr(m.get("commandId"));
        c.targetDeviceId = asStr(m.get("targetDeviceId"));
        c.originDeviceId = asStr(m.get("originDeviceId"));
        c.profileId = asStr(m.get("profileId"));
        c.type = asStr(m.get("type"));
        c.payload = m.get("payload");
        c.createdAt = asLong(m.get("createdAt"), 0);
        c.expiresAt = asLong(m.get("expiresAt"), 0);
        if (c.commandId.isEmpty() || c.type.isEmpty()) return null;
        return c;
    }
    private static Device deviceFrom(Map<String, Object> m) {
        if (m == null) return null;
        Device d = new Device();
        d.deviceId = asStr(m.get("deviceId"));
        d.deviceName = asStr(m.get("deviceName"));
        d.deviceModel = asStr(m.get("deviceModel"));
        d.deviceNickname = asStr(m.get("deviceNickname"));
        d.platform = asStr(m.get("platform"));
        d.profileId = asStr(m.get("profileId"));
        d.lastSeen = asLong(m.get("lastSeen"), 0);
        d.isPlaying = asBool(m.get("isPlaying"));
        return d;
    }
    private static QueueEntry queueEntryFrom(Map<String, Object> m) {
        if (m == null) return null;
        QueueEntry q = new QueueEntry();
        List<Object> songs = asList(m.get("songs"));
        if (songs != null) q.songs.addAll(songs);
        q.index = (int) asLong(m.get("index"), 0);
        q.shuffle = asBool(m.get("shuffle"));
        q.repeat = (int) asLong(m.get("repeat"), 0);
        q.at = asLong(m.get("at"), 0);
        q.device = asStr(m.get("device"));
        q.profileId = asStr(m.get("profileId"));
        return q;
    }

    // ---------- escrita v2 (merge read-modify-write) ----------
    // Preserva sessoes de outros perfis e aparelhos recentes do
    // snapshot; a minha sessao so entra se nao houver uma mais
    // nova dela no snapshot (heartbeat nunca sobrescreve claim
    // mais novo; empate de sessionUpdatedAt decide pela tupla
    // (sessionUpdatedAt, activeDeviceId), a mesma da corrida).
    // Escrita so canonica: comando legado do snapshot dobra
    // pra sessao, comando expirado/ackado poda, e merge de um
    // lado nao apaga comando pendente do outro nem ack/volume.
    static NowDoc mergeNow(NowDoc snapshot, Session mine,
            Device myDevice, long now) {
        return mergeNow(snapshot, mine, myDevice, null, now);
    }
    // command (seguidor comandando o ativo) entra sem tocar na
    // sessao de ninguem: so o campo command da sessao do
    // perfil muda, sobre o snapshot mais novo.
    static NowDoc mergeNow(NowDoc snapshot, Session mine,
            Device myDevice, Command command, long now) {
        NowDoc out = new NowDoc();
        if (snapshot != null) {
            for (Session sess : snapshot.sessions.values()) {
                Session copy = sess.copy();
                if (copy.command != null)
                    copy.command = normalizeCommand(copy.command,
                        copy.profileId, copy.activeDeviceId);
                out.sessions.put(copy.profileId, copy);
            }
            for (Device d : snapshot.devices.values()) {
                // Ativo de sessao fresca nao some da lista por
                // presenca velha (transferencia celular->PC
                // apagava a TV); o resto poda no prazo de sempre.
                boolean activeFresh = false;
                for (Session sess : out.sessions.values())
                    if (d.deviceId.equals(sess.activeDeviceId)
                            && !sess.released
                            && now - sess.updatedAt
                                <= GATE_FRESH_MS * 3)
                        activeFresh = true;
                if (activeFresh
                        || now - d.lastSeen <= DEVICE_PRUNE_MS)
                    out.devices.put(d.deviceId, d.copy());
            }
            for (Command c : snapshot.commands.values())
                out.commands.put(c.profileId, c.copy());
            foldLegacyCommands(out);
        }
        for (Session sess : out.sessions.values())
            pruneSessionCommand(sess, now);
        if (mine != null && !mine.profileId.isEmpty()) {
            Session existing = out.sessions.get(mine.profileId);
            if (existing == null || sessionWins(mine, existing)) {
                Session next = mine.copy();
                if (next.command != null)
                    next.command = normalizeCommand(next.command,
                        next.profileId, next.activeDeviceId);
                if (existing != null) {
                    // Ack publicado nao volta atras.
                    if (!existing.lastCommandId.isEmpty()
                            && (next.lastCommandId.isEmpty()
                                || existing.commandAckAt
                                    > next.commandAckAt)) {
                        next.lastCommandId =
                            existing.lastCommandId;
                        next.commandAckAt = existing.commandAckAt;
                    }
                    // Pendente do outro lado sobrevive ao meu
                    // heartbeat/publicacao ate ack/expirar/
                    // trocar o ativo/comando mais novo.
                    Command pending = existing.command;
                    if (pending != null
                            && !commandExpired(pending, now)
                            && (pending.targetDeviceId.equals(
                                    next.activeDeviceId)
                                || "castVideo".equals(
                                    pending.type))
                            && !pending.commandId.equals(
                                next.lastCommandId)
                            && (next.command == null
                                || next.command.createdAt
                                    < pending.createdAt))
                        next.command = pending.copy();
                    // Volume desconhecido/velho nao apaga o
                    // publicado pelo mesmo ativo.
                    if (existing.activeDeviceId.equals(
                            next.activeDeviceId)
                            && existing.volume >= 0
                            && (next.volume < 0
                                || existing.updatedAt
                                    > next.updatedAt))
                        next.volume = existing.volume;
                }
                if (next.volume >= 0)
                    next.volume = clampVolumePercent(next.volume);
                pruneSessionCommand(next, now);
                out.sessions.put(next.profileId, next);
            }
        }
        if (command != null) {
            Command cmd = normalizeCommand(command,
                command.profileId, "");
            Session existing = cmd == null ? null
                : out.sessions.get(cmd.profileId);
            boolean cast = cmd != null
                && "castVideo".equals(cmd.type);
            if (cast && existing == null) {
                // Sem sessao de musica neste perfil ainda: casca
                // released so pra carregar o comando ate a TV.
                existing = new Session();
                existing.profileId = cmd.profileId;
                existing.activeDeviceId = cmd.originDeviceId;
                existing.released = true;
                existing.updatedAt = cmd.createdAt;
                existing.sessionUpdatedAt = cmd.createdAt;
                out.sessions.put(existing.profileId, existing);
            }
            if (cmd != null && existing != null
                    && (cast || (!existing.released
                        && existing.activeDeviceId.equals(
                            cmd.targetDeviceId)))
                    && !commandExpired(cmd, now)
                    && !cmd.commandId.equals(
                        existing.lastCommandId)
                    && (existing.command == null
                        || existing.command.createdAt
                            <= cmd.createdAt))
                existing.command = cmd;
        }
        if (myDevice != null && !myDevice.deviceId.isEmpty()) {
            Device prev = out.devices.get(myDevice.deviceId);
            // Escrita velha em voo nao rebaixa presenca nova
            // nem troca o perfil carimbado por um mais antigo.
            if (prev == null || myDevice.lastSeen >= prev.lastSeen)
                out.devices.put(myDevice.deviceId,
                    myDevice.copy());
        }
        // Sessao fresca garante o ativo em devices mesmo se a
        // presenca dele se perdeu numa escrita concorrente:
        // a lista de aparelhos nunca fica sem quem esta tocando.
        for (Session sess : out.sessions.values()) {
            if (sess.released || sess.activeDeviceId.isEmpty()
                    || now - sess.updatedAt > GATE_FRESH_MS * 3)
                continue;
            Device d = out.devices.get(sess.activeDeviceId);
            if (d == null) {
                d = new Device();
                d.deviceId = sess.activeDeviceId;
                d.deviceName = sess.deviceName;
                d.deviceModel = sess.deviceModel;
                d.deviceNickname = sess.deviceNickname;
                d.platform = sess.platform;
                d.profileId = sess.profileId;
                d.lastSeen = sess.updatedAt;
                d.isPlaying = sess.playing;
                out.devices.put(d.deviceId, d);
            } else if (sess.updatedAt > d.lastSeen) {
                d.lastSeen = sess.updatedAt;
                d.isPlaying = sess.playing;
                if (!sess.deviceName.isEmpty())
                    d.deviceName = sess.deviceName;
                if (!sess.deviceModel.isEmpty())
                    d.deviceModel = sess.deviceModel;
                d.deviceNickname = sess.deviceNickname;
                if (d.profileId.isEmpty())
                    d.profileId = sess.profileId;
            }
        }
        for (Session sess : out.sessions.values())
            pruneSessionCommand(sess, now);
        out.commands.clear();
        out.updatedAt = now;
        return out;
    }
    // Candidato substitui o existente? Claim/transferencia/pausa
    // remota nascem com sessionUpdatedAt novo e vencem; heartbeat
    // de continuidade tem o mesmo sessionUpdatedAt do meu claim e
    // so vence se o ativo for eu (ou se eu vencer a tupla).
    static boolean sessionWins(Session cand, Session existing) {
        if (cand.sessionUpdatedAt != existing.sessionUpdatedAt)
            return cand.sessionUpdatedAt > existing.sessionUpdatedAt;
        int cmp = cand.activeDeviceId.compareTo(
            existing.activeDeviceId);
        if (cmp != 0) return cmp > 0;
        return cand.updatedAt >= existing.updatedAt;
    }
    static QueueDoc mergeQueue(QueueDoc snapshot, QueueEntry mine) {
        QueueDoc out = new QueueDoc();
        if (snapshot != null)
            out.byProfile.putAll(snapshot.byProfile);
        if (mine != null) {
            QueueEntry existing = out.byProfile.get(mine.profileId);
            if (existing == null || mine.at >= existing.at)
                out.byProfile.put(mine.profileId, mine);
        }
        return out;
    }
    static Map<String, Object> commandToMap(Command raw) {
        Command cmd = normalizeCommand(raw, raw.profileId,
            raw.targetDeviceId);
        if (cmd == null) return null;
        Map<String, Object> m =
            new LinkedHashMap<String, Object>();
        m.put("commandId", cmd.commandId);
        m.put("targetDeviceId", cmd.targetDeviceId);
        m.put("originDeviceId", cmd.originDeviceId);
        m.put("profileId", cmd.profileId);
        m.put("type", cmd.type);
        m.put("payload", cmd.payload);
        m.put("createdAt", Long.valueOf(cmd.createdAt));
        m.put("expiresAt", Long.valueOf(cmd.expiresAt));
        return m;
    }
    static String serializeNow(NowDoc doc) {
        // Dobra qualquer legado interno antes de escrever:
        // o documento sai so com o schema canonico.
        NowDoc out = new NowDoc();
        out.updatedAt = doc.updatedAt;
        for (Session sess : doc.sessions.values())
            out.sessions.put(sess.profileId, sess.copy());
        for (Device d : doc.devices.values())
            out.devices.put(d.deviceId, d.copy());
        for (Command c : doc.commands.values())
            out.commands.put(c.profileId, c.copy());
        foldLegacyCommands(out);
        Map<String, Object> root =
            new LinkedHashMap<String, Object>();
        root.put("v", Long.valueOf(2));
        root.put("updatedAt", Long.valueOf(out.updatedAt));
        Map<String, Object> sessions =
            new LinkedHashMap<String, Object>();
        for (Session sess : out.sessions.values()) {
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("profileId", sess.profileId);
            m.put("activeDeviceId", sess.activeDeviceId);
            m.put("deviceName", sess.deviceName);
            m.put("deviceModel", sess.deviceModel);
            m.put("deviceNickname", sess.deviceNickname);
            m.put("platform", sess.platform);
            m.put("song", sess.song);
            m.put("posMs", Long.valueOf(sess.posMs));
            m.put("durMs", Long.valueOf(sess.durMs));
            m.put("playing", Boolean.valueOf(sess.playing));
            m.put("released", Boolean.valueOf(sess.released));
            m.put("updatedAt", Long.valueOf(sess.updatedAt));
            m.put("sessionUpdatedAt",
                Long.valueOf(sess.sessionUpdatedAt));
            m.put("seq", Long.valueOf(sess.seq));
            m.put("commandId", sess.commandId);
            if (sess.volume >= 0) {
                m.put("volume", numberValue(
                    clampVolumePercent(sess.volume)));
                m.put("volumeScale", Long.valueOf(100));
            } else {
                m.put("volume", Long.valueOf(-1));
            }
            m.put("lastCommandId", sess.lastCommandId);
            m.put("commandAckAt",
                Long.valueOf(sess.commandAckAt));
            Command cmd = sess.command;
            boolean cast = cmd != null
                && "castVideo".equals(cmd.type);
            if (cmd != null && (cmd.commandId.equals(
                    sess.lastCommandId)
                    || !cmd.profileId.equals(sess.profileId)
                    || (!cast && !cmd.targetDeviceId.equals(
                        sess.activeDeviceId))
                    || (!cast && sess.released)))
                cmd = null;
            m.put("command", cmd == null
                ? null : commandToMap(cmd));
            sessions.put(sess.profileId, m);
        }
        root.put("sessions", sessions);
        Map<String, Object> devices =
            new LinkedHashMap<String, Object>();
        for (Device d : out.devices.values()) {
            Map<String, Object> m =
                new LinkedHashMap<String, Object>();
            m.put("deviceId", d.deviceId);
            m.put("deviceName", d.deviceName);
            m.put("deviceModel", d.deviceModel);
            m.put("deviceNickname", d.deviceNickname);
            m.put("platform", d.platform);
            m.put("profileId", d.profileId);
            m.put("lastSeen", Long.valueOf(d.lastSeen));
            m.put("isPlaying", Boolean.valueOf(d.isPlaying));
            devices.put(d.deviceId, m);
        }
        root.put("devices", devices);
        return stringify(root);
    }
    static String serializeQueue(QueueDoc doc) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("v", Long.valueOf(2));
        Map<String, Object> by = new LinkedHashMap<String, Object>();
        for (QueueEntry q : doc.byProfile.values()) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("songs", new ArrayList<Object>(q.songs));
            m.put("index", Long.valueOf(q.index));
            m.put("shuffle", Boolean.valueOf(q.shuffle));
            m.put("repeat", Long.valueOf(q.repeat));
            m.put("at", Long.valueOf(q.at));
            m.put("device", q.device);
            m.put("profileId", q.profileId);
            by.put(q.profileId, m);
        }
        root.put("byProfile", by);
        return stringify(root);
    }

    // ---------- regras ----------
    static boolean isOnline(Device d, long now) {
        return d != null && d.lastSeen > 0
            && now - d.lastSeen <= ONLINE_MS;
    }
    // Gate de play local: so pergunta se outro aparelho do MESMO
    // perfil esta tocando de verdade agora (sessao fresca e
    // aparelho online). Released, pausado, fantasma (stale ou
    // offline) e sessao minha liberam direto.
    static boolean gateAsk(Session s, Map<String, Device> devices,
            String myDeviceId, long now) {
        return gateAsk(s, devices, myDeviceId, now, null);
    }
    // profileId != null: sessao de outro perfil nao existe
    // pra este perfil (nao pergunta, nao adota, nao comanda).
    static boolean gateAsk(Session s, Map<String, Device> devices,
            String myDeviceId, long now, String profileId) {
        if (s == null || s.released || !s.playing) return false;
        if (profileId != null && !profileId.equals(s.profileId))
            return false;
        if (s.activeDeviceId.isEmpty()
                || s.activeDeviceId.equals(myDeviceId)) return false;
        if (now - s.updatedAt > GATE_FRESH_MS) return false;
        Device active = devices == null ? null
            : devices.get(s.activeDeviceId);
        // Sem registro do aparelho ativo, a sessao fresca manda:
        // cliente antigo pode nao publicar presenca.
        if (active != null && !isOnline(active, now)) return false;
        return true;
    }
    static boolean isFollower(Session s, String myDeviceId, long now) {
        return isFollower(s, myDeviceId, now, null);
    }
    static boolean isFollower(Session s, String myDeviceId, long now,
            String profileId) {
        if (profileId != null
                && (s == null || !profileId.equals(s.profileId)))
            return false;
        return s != null && s.playing && !s.released
            && !s.activeDeviceId.isEmpty()
            && !s.activeDeviceId.equals(myDeviceId)
            && now - s.updatedAt <= GATE_FRESH_MS;
    }
    // Seguidor de verdade pra comandar: sessao de outro
    // aparelho do mesmo perfil, nao liberada, e o ativo vivo
    // (sessao fresca ou presenca online -- pausado ha um tempo
    // mas com o app aberto continua comandavel).
    static boolean canCommand(Session s, Map<String, Device> devices,
            String myDeviceId, long now) {
        return canCommand(s, devices, myDeviceId, now, null);
    }
    static boolean canCommand(Session s, Map<String, Device> devices,
            String myDeviceId, long now, String profileId) {
        if (s == null || s.released) return false;
        if (profileId != null && !profileId.equals(s.profileId))
            return false;
        if (s.activeDeviceId.isEmpty()
                || s.activeDeviceId.equals(myDeviceId)) return false;
        if (now - s.updatedAt <= GATE_FRESH_MS) return true;
        Device active = devices == null ? null
            : devices.get(s.activeDeviceId);
        return isOnline(active, now);
    }
    // O ativo aplica este comando? Alvo/perfil certos, dentro
    // da validade (expiresAt canonico ou TTL legado), nao e
    // eco meu e ainda nao foi aplicado (dedupe pela memoria
    // do aparelho e pelo ack publicado).
    static boolean shouldApplyCommand(Command raw,
            String myDeviceId, String profileId, long now,
            java.util.Set<String> seenIds, String ackedId) {
        Command c = normalizeCommand(raw, profileId,
            myDeviceId);
        if (c == null) return false;
        if (!myDeviceId.equals(c.targetDeviceId)) return false;
        if (!profileId.equals(c.profileId)) return false;
        if (!c.originDeviceId.isEmpty()
                && myDeviceId.equals(c.originDeviceId))
            return false;
        if (commandExpired(c, now)) return false;
        if (seenIds != null && seenIds.contains(c.commandId))
            return false;
        if (c.commandId.equals(ackedId)) return false;
        return true;
    }
    // Tecla de volume so vira comando do outro aparelho quando
    // ele esta TOCANDO agora (TTL da sessao), o audio local
    // esta parado e o app esta em primeiro plano. Qualquer
    // outro cenario a tecla e do sistema/aparelho local.
    static boolean volumeKeyRemote(Session s,
            Map<String, Device> devices, String myDeviceId,
            long now, boolean localAudioPlaying,
            boolean appForeground) {
        if (localAudioPlaying || !appForeground) return false;
        if (!isFollower(s, myDeviceId, now)) return false;
        Device active = devices == null ? null
            : devices.get(s.activeDeviceId);
        if (active != null && !isOnline(active, now)) return false;
        return true;
    }
    static boolean volumeKeyRemote(Session s,
            Map<String, Device> devices, String myDeviceId,
            long now, boolean localAudioPlaying,
            boolean appForeground, String profileId) {
        if (profileId != null
                && (s == null || !profileId.equals(s.profileId)))
            return false;
        return volumeKeyRemote(s, devices, myDeviceId, now,
            localAudioPlaying, appForeground);
    }
    // Nivel alvo 0..100 a partir do ultimo volume conhecido
    // do ativo (0..100) e dos passos acumulados (1 passo =
    // 100/15 pontos). Sem volume conhecido devolve -1: vai
    // so o delta em pontos.
    static double volumeTarget(double knownPercent, int steps) {
        if (knownPercent < 0) return -1;
        return clampVolumePercent(
            knownPercent + steps * 100.0 / 15.0);
    }
    // Volume resultante 0..100 de um payload (canonico ou
    // legado) sobre o nivel atual 0..100.
    static double volumeAfterPercent(double currentPercent,
            Object rawPayload) {
        Map<String, Object> payload = canonicalPayload(
            "volume", "volume", rawPayload);
        if (payload.containsKey("level"))
            return clampVolumePercent(
                asDouble(payload.get("level"), currentPercent));
        if (payload.containsKey("delta"))
            return clampVolumePercent(clampVolumePercent(
                currentPercent)
                + asDouble(payload.get("delta"), 0));
        return clampVolumePercent(currentPercent);
    }
    // Playing que a tela do seguidor mostra (botao central,
    // mini, barra): o da sessao remota do mesmo perfil dentro
    // do TTL/presenca (canCommand), com o otimista por cima
    // ate o ack. null = nao e seguidor comandavel agora (a
    // tela usa o estado local). Nunca o pausado local do
    // seguidor, que adota a sessao sem tocar audio.
    static Boolean followerPlaying(Session s,
            Map<String, Device> devices, String myDeviceId,
            long now, boolean optHas, boolean optPlaying,
            long optUntil) {
        return followerPlaying(s, devices, myDeviceId, now,
            optHas, optPlaying, optUntil, null);
    }
    static Boolean followerPlaying(Session s,
            Map<String, Device> devices, String myDeviceId,
            long now, boolean optHas, boolean optPlaying,
            long optUntil, String profileId) {
        if (!canCommand(s, devices, myDeviceId, now, profileId))
            return null;
        if (optHas && now < optUntil)
            return Boolean.valueOf(optPlaying);
        return Boolean.valueOf(s.playing);
    }
    // Coalescedor de volume remoto (teclas fisicas do
    // seguidor): rajada vira um comando com o nivel alvo
    // absoluto. O alvo acumula sobre o ultimo alvo pedido
    // (nao sobre o volume velho da sessao), entao tecla
    // apertada com comando em voo nao perde passo nem volta
    // atras. Sem nivel conhecido acumula delta em pontos.
    // Depois de enviar, confirmDue pede reenvio do MESMO alvo
    // se o ativo nao publicou esse nivel (comando apagado por
    // escrita concorrente, fila de 1 slot sobrescrita etc.),
    // com teto de reenvios pra nao brigar com ajuste manual
    // no aparelho que esta tocando.
    static final class VolumeCoalescer {
        static final double STEP_POINTS = 100.0 / 15.0;
        double target = -1;      // alvo absoluto 0..100
        // Clamp sem arredondar: clampVolumePercent arredonda
        // pra inteiro e cada tecla ganharia drift (+1/tecla).
        static double clampRaw(double v) {
            return Math.max(0, Math.min(100, v));
        }
        double deltaPoints = 0;  // acumulado sem nivel base
        double sentLevel = -1;   // ultimo alvo enviado
        double sentDelta = 0;    // delta do ultimo envio
        long burstStartAt = 0, lastPressAt = 0, sentAt = 0;
        int presses = 0, resends = 0;
        boolean dirty = false;   // alvo ainda nao enviado
        // Registra uma tecla e devolve o nivel pra mostrar no
        // HUD (-1 = desconhecido, mostra so +/-). knownLevel
        // e o volume publicado pelo ativo (pode ser -1).
        double press(double knownLevel, int delta, long now) {
            if (delta == 0) return target;
            if (lastPressAt == 0 || now - lastPressAt > 4000) {
                // Rajada nova: a base volta a ser o nivel real
                // publicado (o alvo antigo ja foi confirmado ou
                // venceu); dentro da rajada a base e o alvo.
                target = knownLevel >= 0
                    ? clampRaw(knownLevel) : -1;
                deltaPoints = 0;
                resends = 0;
                burstStartAt = now;
            }
            if (target < 0 && knownLevel >= 0)
                target = clampRaw(
                    knownLevel + deltaPoints);
            double step = (delta > 0 ? 1 : -1) * STEP_POINTS;
            if (target >= 0)
                target = clampRaw(target + step);
            else deltaPoints += step;
            presses++;
            lastPressAt = now;
            dirty = true;
            return target;
        }
        boolean hasPending() { return dirty && presses > 0; }
        // Fecha a janela de coalescencia: devolve
        // {level, deltaPoints} pra enviar (level -1 = so
        // delta) e marca enviado. O alvo continua guardado:
        // tecla seguinte acumula sobre ele.
        double[] takeSend(long now) {
            double level = target < 0 ? -1
                : Math.round(target * 10.0) / 10.0;
            double d = level >= 0 ? 0
                : Math.round(deltaPoints * 10.0) / 10.0;
            sentLevel = level;
            sentDelta = d;
            sentAt = now;
            dirty = false;
            presses = 0;
            deltaPoints = 0;
            return new double[]{level, d};
        }
        // O ativo ja publicou o nivel enviado (tolerancia de
        // 1 passo de stream)? Sem nivel absoluto nao da pra
        // confirmar: considera confirmado pra nao repetir
        // delta (repetir delta somaria duas vezes).
        boolean confirmed(double sessionLevel) {
            if (sentLevel < 0) return true;
            if (sessionLevel < 0) return false;
            return Math.abs(sessionLevel - sentLevel) <= 4.0;
        }
        // Hora de reenviar o ultimo alvo: enviado ha tempo
        // suficiente pra ack voltar, sem confirmacao, sem
        // tecla nova pendente e dentro do teto.
        boolean confirmDue(double sessionLevel, long now) {
            if (sentAt == 0 || dirty || presses > 0)
                return false;
            if (now - lastPressAt > 8000) return false;
            if (now - sentAt < 1800) return false;
            if (resends >= 2) return false;
            return !confirmed(sessionLevel);
        }
        double[] takeResend(long now) {
            resends++;
            sentAt = now;
            return new double[]{sentLevel, 0};
        }
        void reset() {
            target = -1; deltaPoints = 0;
            sentLevel = -1; sentDelta = 0;
            burstStartAt = 0; lastPressAt = 0; sentAt = 0;
            presses = 0; resends = 0; dirty = false;
        }
    }
    // ---------- operacao de fila pura ----------
    // Mesma regra do PC (applyQueueCommand): o ativo Android
    // e o harness usam esta logica sobre a arvore generica.
    static final class QueueResult {
        final List<Object> songs = new ArrayList<Object>();
        int index;
        boolean changed, hasShuffle, hasRepeat, shuffle;
        int repeat;
    }
    static QueueResult applyQueueCommand(List<Object> songsIn,
            int indexIn, Command rawCommand) {
        return applyQueueCommand(songsIn, indexIn, rawCommand,
            new java.util.Random());
    }
    static QueueResult applyQueueCommand(List<Object> songsIn,
            int indexIn, Command rawCommand,
            java.util.Random random) {
        QueueResult out = new QueueResult();
        if (songsIn != null)
            for (Object o : songsIn) {
                Map<String, Object> m = asMap(o);
                if (m != null && !asStr(m.get("id")).isEmpty())
                    out.songs.add(o);
            }
        out.index = out.songs.isEmpty() ? 0
            : Math.max(0, Math.min(indexIn,
                out.songs.size() - 1));
        Command cmd = rawCommand == null ? null
            : normalizeCommand(rawCommand,
                rawCommand.profileId.isEmpty()
                    ? "perfil" : rawCommand.profileId,
                rawCommand.targetDeviceId.isEmpty()
                    ? "alvo" : rawCommand.targetDeviceId);
        if (cmd == null) return out;
        Map<String, Object> payload = asMap(cmd.payload);
        if (payload == null)
            payload = new LinkedHashMap<String, Object>();
        String curId = out.songs.isEmpty() ? ""
            : asStr(asMap(out.songs.get(out.index)).get("id"));
        if ("queueAdd".equals(cmd.type)) {
            Map<String, Object> song = asMap(payload.get("song"));
            if (song == null
                    || asStr(song.get("id")).isEmpty())
                return out;
            if (asBool(payload.get("dedupeUpcoming")))
                for (int i = out.songs.size() - 1;
                        i > out.index; i--)
                    if (asStr(song.get("id")).equals(asStr(
                            asMap(out.songs.get(i)).get("id"))))
                        out.songs.remove(i);
            String pos = asStr(payload.get("position"));
            int at;
            if ("next".equals(pos))
                at = Math.min(out.songs.size(), out.index + 1);
            else if ("auto".equals(pos)) {
                at = out.songs.size();
                for (int i = out.index + 1;
                        i < out.songs.size(); i++)
                    if (!asBool(asMap(out.songs.get(i))
                            .get("manualQueue"))) {
                        at = i; break;
                    }
            } else at = out.songs.size();
            out.songs.add(at, song);
            out.changed = true;
        } else if ("queueRemove".equals(cmd.type)) {
            int at = queueFindAt(out.songs,
                asLong(payload.get("index"), -1),
                asStr(payload.get("songId")));
            if (at >= 0 && at != out.index) {
                out.songs.remove(at);
                if (at < out.index) out.index--;
                out.changed = true;
            }
        } else if ("queueMove".equals(cmd.type)) {
            int from = queueFindAt(out.songs,
                asLong(payload.get("fromIndex"), -1),
                asStr(payload.get("songId")));
            int to = (int) Math.max(0, Math.min(
                asLong(payload.get("toIndex"), -1),
                out.songs.size() - 1));
            if (from >= 0 && from != to && from != out.index) {
                Object moved = out.songs.remove(from);
                out.songs.add(to, moved);
                for (int i = 0; i < out.songs.size(); i++)
                    if (curId.equals(asStr(
                            asMap(out.songs.get(i)).get("id")))) {
                        out.index = i; break;
                    }
                out.changed = true;
            }
        } else if ("queueClearUpcoming".equals(cmd.type)) {
            if (out.songs.size() > out.index + 1) {
                while (out.songs.size() > out.index + 1)
                    out.songs.remove(out.songs.size() - 1);
                out.changed = true;
            }
        } else if ("queueShuffle".equals(cmd.type)) {
            List<Object> manual = new ArrayList<Object>();
            List<Object> auto = new ArrayList<Object>();
            for (int i = out.index + 1; i < out.songs.size(); i++)
                (asBool(asMap(out.songs.get(i))
                        .get("manualQueue")) ? manual : auto)
                    .add(out.songs.get(i));
            java.util.Collections.shuffle(auto,
                random == null ? new java.util.Random() : random);
            while (out.songs.size() > out.index + 1)
                out.songs.remove(out.songs.size() - 1);
            out.songs.addAll(manual);
            out.songs.addAll(auto);
            out.changed = true;
            out.hasShuffle = true; out.shuffle = true;
        } else if ("select".equals(cmd.type)
                && asList(payload.get("songs")) != null
                && !asList(payload.get("songs")).isEmpty()) {
            List<Object> list =
                songsWithId(asList(payload.get("songs")));
            if (!list.isEmpty()) {
                int at = (int) Math.max(0, Math.min(
                    asLong(payload.get("index"), 0),
                    list.size() - 1));
                String want = asStr(payload.get("songId"));
                if (!want.isEmpty() && !want.equals(asStr(
                        asMap(list.get(at)).get("id"))))
                    for (int i = 0; i < list.size(); i++)
                        if (want.equals(asStr(
                                asMap(list.get(i)).get("id")))) {
                            at = i; break;
                        }
                out.songs.clear(); out.songs.addAll(list);
                out.index = at; out.changed = true;
                queueResultModes(out, payload);
            }
        } else if ("select".equals(cmd.type)) {
            int at = queueFindAt(out.songs,
                asLong(payload.get("index"), -1),
                asStr(payload.get("songId")));
            if (at >= 0) {
                out.index = at; out.changed = true;
            }
            queueResultModes(out, payload);
        } else if ("playSong".equals(cmd.type)
                && asList(payload.get("queue")) != null
                && !asList(payload.get("queue")).isEmpty()) {
            List<Object> list =
                songsWithId(asList(payload.get("queue")));
            if (!list.isEmpty()) {
                int at = (int) Math.max(0, Math.min(
                    asLong(payload.get("index"), 0),
                    list.size() - 1));
                String want = asStr(payload.get("songId"));
                if (!want.isEmpty() && !want.equals(asStr(
                        asMap(list.get(at)).get("id"))))
                    for (int i = 0; i < list.size(); i++)
                        if (want.equals(asStr(
                                asMap(list.get(i)).get("id")))) {
                            at = i; break;
                        }
                out.songs.clear(); out.songs.addAll(list);
                out.index = at; out.changed = true;
                queueResultModes(out, payload);
            }
        } else if ("queue".equals(cmd.type)) {
            Map<String, Object> q = asMap(payload.get("queue"));
            List<Object> list = q == null ? null
                : songsWithId(asList(q.get("songs")) == null
                    ? new ArrayList<Object>()
                    : asList(q.get("songs")));
            if (list != null && !list.isEmpty()) {
                int at = (int) Math.max(0, Math.min(
                    asLong(q.get("index"), 0), list.size() - 1));
                if (!curId.isEmpty() && !curId.equals(asStr(
                        asMap(list.get(at)).get("id")))) {
                    int found = -1;
                    for (int i = 0; i < list.size(); i++)
                        if (curId.equals(asStr(
                                asMap(list.get(i)).get("id")))) {
                            found = i; break;
                        }
                    if (found >= 0) at = found;
                    else list.add(at, out.songs.get(out.index));
                }
                out.songs.clear(); out.songs.addAll(list);
                out.index = at; out.changed = true;
                out.hasShuffle = true;
                out.shuffle = asBool(q.get("shuffle"));
                out.hasRepeat = true;
                out.repeat = (int) Math.max(0, Math.min(2,
                    asLong(q.get("repeat"), 0)));
            }
        }
        return out;
    }
    private static void queueResultModes(QueueResult out,
            Map<String, Object> payload) {
        if (payload.containsKey("shuffle")) {
            out.hasShuffle = true;
            out.shuffle = asBool(payload.get("shuffle"));
        }
        if (payload.containsKey("repeat")) {
            out.hasRepeat = true;
            out.repeat = (int) Math.max(0, Math.min(2,
                asLong(payload.get("repeat"), 0)));
        }
    }
    private static int queueFindAt(List<Object> songs,
            long at, String songId) {
        if (at >= 0 && at < songs.size()
                && (songId == null || songId.isEmpty()
                    || songId.equals(asStr(
                        asMap(songs.get((int) at)).get("id")))))
            return (int) at;
        if (songId != null && !songId.isEmpty())
            for (int i = 0; i < songs.size(); i++)
                if (songId.equals(asStr(
                        asMap(songs.get(i)).get("id"))))
                    return i;
        return -1;
    }
    static long extrapolatedPos(Session s, long now) {
        long pos = s.posMs;
        if (s.playing && !s.released)
            pos += Math.max(0, now - s.updatedAt);
        if (s.durMs > 0) pos = Math.min(pos, Math.max(0, s.durMs - 1000));
        return Math.max(0, pos);
    }
    // Corrida de claims simultaneos: 0 = sem corrida,
    // 1 = eu venho, -1 = eu perco (pauso e pergunto).
    static int raceResult(long mySessionUpdatedAt, String myDeviceId,
            Session remote) {
        if (remote == null || !remote.playing || remote.released)
            return 0;
        if (remote.activeDeviceId.isEmpty()
                || remote.activeDeviceId.equals(myDeviceId)) return 0;
        if (mySessionUpdatedAt <= 0) return 0;
        if (Math.abs(mySessionUpdatedAt - remote.sessionUpdatedAt)
                > RACE_WINDOW_MS) return 0;
        if (mySessionUpdatedAt != remote.sessionUpdatedAt)
            return mySessionUpdatedAt > remote.sessionUpdatedAt ? 1 : -1;
        return myDeviceId.compareTo(remote.activeDeviceId) > 0 ? 1 : -1;
    }
    // Transferencia: mesma sessao, novo ativo, posicao
    // extrapolada, playing preservado, comando novo.
    static Session transfer(Session s, Device target, long now,
            String commandId) {
        Session out = s.copy();
        out.posMs = extrapolatedPos(s, now);
        out.activeDeviceId = target.deviceId;
        out.deviceName = target.deviceName;
        out.deviceModel = target.deviceModel;
        out.deviceNickname = target.deviceNickname;
        out.platform = target.platform;
        out.released = false;
        out.updatedAt = now;
        out.sessionUpdatedAt = now;
        out.commandId = commandId;
        out.command = null; // pendente era pro ativo anterior
        return out;
    }
    // Pausar o remoto a partir do seguidor: ativo preservado.
    static Session pauseRemote(Session s, long now, String commandId) {
        Session out = s.copy();
        out.posMs = extrapolatedPos(s, now);
        out.playing = false;
        out.updatedAt = now;
        out.sessionUpdatedAt = now;
        out.commandId = commandId;
        return out;
    }
    // Decisao de aplicar a sessao do meu perfil neste aparelho.
    // Seguidor NUNCA toca junto: sessao de outro aparelho so
    // rende ADOPT_PAUSED (ou PAUSE_AND_ADOPT se eu tocava);
    // PLAY_HERE so quando o ativo sou eu com comando novo
    // (transferencia pra ca).
    static final int APPLY_NONE = 0, APPLY_PLAY_HERE = 1,
        APPLY_ADOPT_PAUSED = 2, APPLY_PAUSE_AND_ADOPT = 3,
        APPLY_REAFFIRM = 4, APPLY_ECHO = 5;
    static int applyDecision(Session s, String myDeviceId,
            String myCommandId, long mySessionUpdatedAt,
            boolean iWasPlaying, long now) {
        if (s == null || s.activeDeviceId.isEmpty()) return APPLY_NONE;
        if (s.activeDeviceId.equals(myDeviceId)) {
            // Retorno pra ca (PC->celular): comando diferente
            // e eu nao era o dono (sem comando proprio) aceita
            // mesmo com o relogio do outro atrasado/igual; eco
            // do meu claim continua eco.
            boolean newCommand = ConsolidacaoCore
                .acceptReturnHandoff(true, s.commandId,
                    myCommandId, s.sessionUpdatedAt,
                    mySessionUpdatedAt, s.playing, s.released)
                || (!s.commandId.equals(myCommandId)
                    && s.sessionUpdatedAt > mySessionUpdatedAt);
            if (!newCommand) return APPLY_ECHO;
            return s.playing && !s.released
                ? APPLY_PLAY_HERE : APPLY_ADOPT_PAUSED;
        }
        int race = raceResult(mySessionUpdatedAt, myDeviceId, s);
        if (iWasPlaying && (race > 0 || (race == 0
                && mySessionUpdatedAt > s.sessionUpdatedAt)))
            return APPLY_REAFFIRM;
        if (s.released)
            return iWasPlaying ? APPLY_REAFFIRM : APPLY_ADOPT_PAUSED;
        return iWasPlaying ? APPLY_PAUSE_AND_ADOPT
            : APPLY_ADOPT_PAUSED;
    }
    static String defaultDeviceName(String platform) {
        if ("phone".equals(platform)) return "Celular";
        if ("androidtv".equals(platform)) return "Android TV";
        if ("pc".equals(platform)) return "Computador";
        return "TV";
    }

    // ---------- JSON minimo (arvore generica) ----------
    static Object parseJson(String raw) {
        if (raw == null) return null;
        try {
            int[] p = new int[]{0};
            Object v = readValue(raw, p);
            skipWs(raw, p);
            return p[0] >= raw.length() ? v : null;
        } catch (Exception e) { return null; }
    }
    private static void skipWs(String s, int[] p) {
        while (p[0] < s.length()) {
            char c = s.charAt(p[0]);
            if (c == ' ' || c == '\n' || c == '\r' || c == '\t') p[0]++;
            else break;
        }
    }
    private static Object readValue(String s, int[] p) {
        skipWs(s, p);
        if (p[0] >= s.length()) throw new IllegalArgumentException();
        char c = s.charAt(p[0]);
        if (c == '{') {
            p[0]++;
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            skipWs(s, p);
            if (p[0] < s.length() && s.charAt(p[0]) == '}') {
                p[0]++; return m;
            }
            while (true) {
                skipWs(s, p);
                String key = readString(s, p);
                skipWs(s, p);
                expect(s, p, ':');
                m.put(key, readValue(s, p));
                skipWs(s, p);
                if (p[0] < s.length() && s.charAt(p[0]) == ',') {
                    p[0]++; continue;
                }
                expect(s, p, '}');
                return m;
            }
        }
        if (c == '[') {
            p[0]++;
            List<Object> list = new ArrayList<Object>();
            skipWs(s, p);
            if (p[0] < s.length() && s.charAt(p[0]) == ']') {
                p[0]++; return list;
            }
            while (true) {
                list.add(readValue(s, p));
                skipWs(s, p);
                if (p[0] < s.length() && s.charAt(p[0]) == ',') {
                    p[0]++; continue;
                }
                expect(s, p, ']');
                return list;
            }
        }
        if (c == '"') return readString(s, p);
        if (s.startsWith("true", p[0])) {
            p[0] += 4; return Boolean.TRUE;
        }
        if (s.startsWith("false", p[0])) {
            p[0] += 5; return Boolean.FALSE;
        }
        if (s.startsWith("null", p[0])) { p[0] += 4; return null; }
        int start = p[0];
        while (p[0] < s.length()
                && "-+0123456789.eE".indexOf(s.charAt(p[0])) >= 0)
            p[0]++;
        if (start == p[0]) throw new IllegalArgumentException();
        String num = s.substring(start, p[0]);
        try { return Long.valueOf(num); }
        catch (NumberFormatException e) {
            return Double.valueOf(num);
        }
    }
    private static void expect(String s, int[] p, char c) {
        if (p[0] >= s.length() || s.charAt(p[0]) != c)
            throw new IllegalArgumentException();
        p[0]++;
    }
    private static String readString(String s, int[] p) {
        expect(s, p, '"');
        StringBuilder sb = new StringBuilder();
        while (p[0] < s.length()) {
            char c = s.charAt(p[0]++);
            if (c == '"') return sb.toString();
            if (c == '\\' && p[0] < s.length()) {
                char e = s.charAt(p[0]++);
                if (e == 'n') sb.append('\n');
                else if (e == 't') sb.append('\t');
                else if (e == 'r') sb.append('\r');
                else if (e == 'b') sb.append('\b');
                else if (e == 'f') sb.append('\f');
                else if (e == 'u' && p[0] + 4 <= s.length()) {
                    sb.append((char) Integer.parseInt(
                        s.substring(p[0], p[0] + 4), 16));
                    p[0] += 4;
                } else sb.append(e);
            } else sb.append(c);
        }
        throw new IllegalArgumentException();
    }
    static String stringify(Object v) {
        StringBuilder sb = new StringBuilder();
        writeValue(sb, v);
        return sb.toString();
    }
    private static void writeValue(StringBuilder sb, Object v) {
        if (v == null) { sb.append("null"); return; }
        if (v instanceof String) { writeString(sb, (String) v); return; }
        if (v instanceof Boolean || v instanceof Number) {
            sb.append(v.toString()); return;
        }
        if (v instanceof Map) {
            sb.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) {
                if (!first) sb.append(',');
                first = false;
                writeString(sb, String.valueOf(e.getKey()));
                sb.append(':');
                writeValue(sb, e.getValue());
            }
            sb.append('}');
            return;
        }
        if (v instanceof List) {
            sb.append('[');
            boolean first = true;
            for (Object item : (List<?>) v) {
                if (!first) sb.append(',');
                first = false;
                writeValue(sb, item);
            }
            sb.append(']');
            return;
        }
        writeString(sb, String.valueOf(v));
    }
    private static void writeString(StringBuilder sb, String s) {
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\').append(c);
            else if (c == '\n') sb.append("\\n");
            else if (c == '\r') sb.append("\\r");
            else if (c == '\t') sb.append("\\t");
            else if (c < 0x20) {
                sb.append("\\u");
                String hex = Integer.toHexString(c);
                for (int k = hex.length(); k < 4; k++) sb.append('0');
                sb.append(hex);
            } else sb.append(c);
        }
        sb.append('"');
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> asMap(Object v) {
        return v instanceof Map ? (Map<String, Object>) v : null;
    }
    @SuppressWarnings("unchecked")
    static List<Object> asList(Object v) {
        return v instanceof List ? (List<Object>) v : null;
    }
    static String asStr(Object v) {
        return v instanceof String ? (String) v : "";
    }
    static long asLong(Object v, long fallback) {
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String) {
            try { return Long.parseLong((String) v); }
            catch (Exception ignored) {}
        }
        return fallback;
    }
    static double asDouble(Object v, double fallback) {
        if (v instanceof Number) return ((Number) v).doubleValue();
        if (v instanceof String) {
            try { return Double.parseDouble((String) v); }
            catch (Exception ignored) {}
        }
        return fallback;
    }
    static boolean asBool(Object v) {
        return v instanceof Boolean && (Boolean) v;
    }
}
