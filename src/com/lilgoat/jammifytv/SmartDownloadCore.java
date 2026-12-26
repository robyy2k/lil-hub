package com.lilgoat.jammifytv;

import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Logica pura do download inteligente silencioso (estilo
 * Spotify) + audio primeiro na pre-carga de videoclipe, sem
 * Android: roda em harness javac comum. A MainActivity so
 * aplica (arquivos, prefs, rede, player).
 *
 * Invariantes que este nucleo nao quebra:
 * - Isolamento conta/perfil/convidado e infantil/PIN sao
 *   conferidos por quem chama; aqui so a regra de decisao.
 *   As chaves de prefs levam o profilePart e o caminho em
 *   disco leva hash dele (nunca o id cru do perfil).
 * - Nenhuma URL (assinada ou nao) entra ou sai daqui: sem
 *   log, sem persistencia de endereco de stream/clipe.
 * - Connect v2, E2E v3 e PlayerGuardCore nao sao tocados.
 */
final class SmartDownloadCore {
    private SmartDownloadCore() {}

    // ---------- limites do inteligente ----------
    /** Quantas faixas do topo do ranking ficam offline. */
    static final int TOP_N = 30;
    /** Teto proprio de espaco (so do inteligente, por perfil):
     *  limpeza LRU/menos ouvidas nunca toca download manual. */
    static final long CAP_BYTES = 512L * 1024 * 1024;
    /** Reserva de disco livre: inteligente nunca lota o aparelho. */
    static final long DISK_RESERVE = 256L * 1024 * 1024;
    /** Arquivo menor que isto nao e musica inteira (mesmo piso
     *  do download manual e do cache googlevideo). */
    static final long MIN_BYTES = 100000L;
    /** Teto por faixa: acima disto e fonte errada/longuissima. */
    static final long MAX_FILE_BYTES = 64L * 1024 * 1024;
    /** Ranking guardado (candidatas alem do topo p/ rotacao). */
    static final int RANK_KEEP = 120;
    /** Gatilho direto (pedido dele): ouviu a mesma musica
     *  mais de 4 vezes neste perfil, ela baixa sozinha --
     *  mesmo fora do topo do ranking. Contagem e de plays
     *  reais registrados; semente do historico (max 3)
     *  nunca dispara sozinha. */
    static final int TRIGGER_PLAYS = 5;
    static boolean triggerReached(int playCount) {
        return playCount >= TRIGGER_PLAYS;
    }

    // ---------- chaves locais por perfil ----------
    // Prefixo catcache_: cache local deste aparelho. Fora do
    // sync/backup (deviceKey do HubFeatures ja exclui
    // catcache_) e dentro do cofre da identidade (AccountScope
    // trata como chave da identidade): outra conta/convidado
    // nao herda indice, ranking nem o liga/desliga, e nada
    // disso viaja pra outro aparelho sem o arquivo junto.
    static String toggleKey(String profilePart) {
        return "catcache_smartdl_on_" + part(profilePart);
    }
    static String rankKey(String profilePart) {
        return "catcache_smartdl_rank_" + part(profilePart);
    }
    static String indexKey(String profilePart) {
        return "catcache_smartdl_idx_" + part(profilePart);
    }
    private static String part(String profilePart) {
        return profilePart == null || profilePart.isEmpty()
            ? "padrao" : profilePart;
    }

    /** Pasta do perfil em disco: hash do profilePart, nunca o
     *  id cru (nome de pasta nao entrega perfil nem conta). */
    static String profileScopeHash(String profilePart) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256")
                .digest(part(profilePart)
                    .getBytes(Charset.forName("UTF-8")));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++)
                sb.append(String.format("%02x", h[i] & 0xFF));
            return sb.toString();
        } catch (Exception e) {
            return "padrao";
        }
    }

    /** Nome de arquivo seguro a partir do id da faixa (mesma
     *  regra do download manual, sem travessia de pasta). */
    static String safeSongFileName(String id) {
        String safe = (id == null ? "musica" : id)
            .replaceAll("[^A-Za-z0-9_-]", "_");
        if (safe.isEmpty() || safe.equals(".")
                || safe.equals(".."))
            safe = "musica";
        if (safe.length() > 100) safe = safe.substring(0, 100);
        return safe + ".audio";
    }

    // ---------- ranking: contagem + recencia ----------
    /** Pontuacao de uma faixa: plays pesam com retorno
     *  decrescente (log), recencia decai com meia-vida de
     *  ~14 dias. Faixa ouvida 1 vez hoje nao passa na frente
     *  de favorita de 20 plays da semana passada; favorita
     *  antiga sem play recente cai aos poucos. */
    static double score(int playCount, long lastPlayAt, long now) {
        int n = Math.max(0, playCount);
        double plays = Math.log1p(n) * 10.0;
        double recency = 0;
        if (lastPlayAt > 0 && now > 0) {
            double ageDays = Math.max(0, now - lastPlayAt)
                / 86400000.0;
            recency = 30.0 * Math.exp(-ageDays / 14.0);
        }
        return plays + recency;
    }

    /** Semente do historico existente (mais recente primeiro,
     *  max 30 unicas): posicao vira contagem inicial modesta,
     *  pra primeira rodada ja baixar o que a pessoa ouve sem
     *  inventar plays que nao aconteceram. */
    static int seedCount(int historyPosition) {
        if (historyPosition < 0) return 1;
        if (historyPosition < 5) return 3;
        if (historyPosition < 15) return 2;
        return 1;
    }
    /** Recencia da semente sem data guardada: espalha pelo
     *  passado recente na ordem do historico. */
    static long seedLastPlay(int historyPosition, long now) {
        int p = Math.max(0, historyPosition);
        return now - (long) p * 12L * 3600 * 1000;
    }

    static final class RankEntry {
        String id = "";
        int count = 0;
        long lastPlayAt = 0;
        RankEntry(String id, int count, long lastPlayAt) {
            this.id = id == null ? "" : id;
            this.count = count;
            this.lastPlayAt = lastPlayAt;
        }
    }

    /** Ordena por pontuacao desc; desempate deterministico
     *  (mais recente, depois id) pra harness e aparelho
     *  concordarem. Nao muta a lista de entrada. */
    static List<RankEntry> ranked(List<RankEntry> in,
            final long now) {
        List<RankEntry> out = new ArrayList<>();
        if (in != null) for (RankEntry e : in)
            if (e != null && !e.id.isEmpty()) out.add(e);
        Collections.sort(out, new Comparator<RankEntry>() {
            public int compare(RankEntry a, RankEntry b) {
                double sa = score(a.count, a.lastPlayAt, now);
                double sb = score(b.count, b.lastPlayAt, now);
                if (sb != sa) return sb > sa ? 1 : -1;
                if (b.lastPlayAt != a.lastPlayAt)
                    return b.lastPlayAt > a.lastPlayAt ? 1 : -1;
                return a.id.compareTo(b.id);
            }});
        return out;
    }

    // ---------- quando pode baixar (silencioso, 1 por vez) --
    // Motivos de bloqueio (codigos curtos p/ log sem dado da
    // faixa/conta). 0 = pode baixar.
    static final int BLOCK_NONE = 0;
    static final int BLOCK_OFF = 1;
    static final int BLOCK_POWER = 2;
    static final int BLOCK_MEMORY = 3;
    static final int BLOCK_WEAK_NET = 4;
    static final int BLOCK_METERED = 5;
    static final int BLOCK_NO_NET = 6;
    static final int BLOCK_USER_BUSY = 7;
    static final int BLOCK_LOGIN = 8;
    static final int BLOCK_FOLLOWER = 9;

    /** Porta do download inteligente. userBusy = pessoa
     *  carregando stream/video agora (resolvendo/buffering/
     *  clipe resolvendo/pre-carga da proxima em voo): o
     *  inteligente e a menor prioridade e sai da frente.
     *  Rede medida tambem pausa: baixar sozinho no plano de
     *  dados sem a pessoa pedir nao e silencioso, e gasto. */
    static int blockReason(boolean enabled, boolean powerSave,
            boolean memoryBlocked, boolean weakNet,
            boolean meteredNet, boolean hasNetwork,
            boolean userBusy, boolean loginRequired,
            boolean connectFollower) {
        if (!enabled) return BLOCK_OFF;
        if (loginRequired) return BLOCK_LOGIN;
        if (connectFollower) return BLOCK_FOLLOWER;
        if (powerSave) return BLOCK_POWER;
        if (memoryBlocked) return BLOCK_MEMORY;
        if (!hasNetwork) return BLOCK_NO_NET;
        if (weakNet) return BLOCK_WEAK_NET;
        if (meteredNet) return BLOCK_METERED;
        if (userBusy) return BLOCK_USER_BUSY;
        return BLOCK_NONE;
    }
    static boolean mayDownload(boolean enabled,
            boolean powerSave, boolean memoryBlocked,
            boolean weakNet, boolean meteredNet,
            boolean hasNetwork, boolean userBusy,
            boolean loginRequired, boolean connectFollower) {
        return blockReason(enabled, powerSave, memoryBlocked,
            weakNet, meteredNet, hasNetwork, userBusy,
            loginRequired, connectFollower) == BLOCK_NONE;
    }

    /** Fila do gatilho >4: quem ja passou de 4 plays e
     *  ainda nao esta offline entra antes do ranking, mais
     *  ouvida primeiro (desempate recencia/id). Quem chama
     *  filtra indexada/manual/infantil/mute/cooldown. */
    static List<RankEntry> triggerOrder(List<RankEntry> in) {
        List<RankEntry> out = new ArrayList<>();
        if (in != null) for (RankEntry e : in)
            if (e != null && !e.id.isEmpty()
                    && triggerReached(e.count)) out.add(e);
        Collections.sort(out, new Comparator<RankEntry>() {
            public int compare(RankEntry a, RankEntry b) {
                if (b.count != a.count)
                    return b.count > a.count ? 1 : -1;
                if (b.lastPlayAt != a.lastPlayAt)
                    return b.lastPlayAt > a.lastPlayAt ? 1 : -1;
                return a.id.compareTo(b.id);
            }});
        return out;
    }

    // ---------- qualidade eficiente (leveza estilo Spotify)
    /** Alvo do automatico segue a Qualidade do audio:
     *  Economica 128k, Alta 320k, Automatica 160k (Opus:
     *  som cheio com metade do peso de 320k). Rede fraca/
     *  medida nem baixa, entao nao ha alvo de emergencia. */
    static int targetKbps(int audioPref) {
        if (audioPref == 1) return 128;
        if (audioPref == 2) return 320;
        return 160;
    }
    /** Ordem de preferencia da fonte: perto do alvo por
     *  baixo primeiro, depois o menor acima do alvo, e
     *  fonte fraca (<96k) por ultimo. Menor = melhor.
     *  Qualidade desconhecida (0) conta como 128k. */
    static int qualityRank(int kbps, int targetKbps) {
        int k = kbps <= 0 ? 128 : kbps;
        int t = targetKbps <= 0 ? 160 : targetKbps;
        if (k < 96) return 2000 + (96 - k);
        if (k <= t) return t - k;
        return 1000 + (k - t);
    }
    /** Estimativa de peso pra abrir espaco no teto antes de
     *  baixar, pelo alvo (nao pela maior fonte possivel). */
    static long estimateBytes(int durationSec,
            int targetKbps) {
        if (durationSec <= 0) return 8L * 1024 * 1024;
        long bytes = (long) durationSec
            * Math.max(64, targetKbps) * 1000L / 8L;
        bytes = bytes * 11 / 10;
        if (bytes < 2L * 1024 * 1024)
            bytes = 2L * 1024 * 1024;
        if (bytes > 48L * 1024 * 1024)
            bytes = 48L * 1024 * 1024;
        return bytes;
    }

    // ---------- cooldown de falha ----------
    /** Espera apos falha: 1h dobrando ate 24h. Falha de fonte
     *  nao vira martelada silenciosa na rede/bateria. */
    static long cooldownMs(int failCount) {
        int n = Math.max(1, Math.min(6, failCount));
        long ms = 3600000L << (n - 1);
        return Math.min(24L * 3600000, ms);
    }
    static boolean inCooldown(long failAt, int failCount,
            long now) {
        if (failAt <= 0 || failCount <= 0) return false;
        return now - failAt < cooldownMs(failCount);
    }

    // ---------- teto de espaco + limpeza LRU ----------
    /** Teto efetivo: o proprio (512 MB) limitado pelo disco
     *  livre menos a reserva. Disco desconhecido (0) usa um
     *  teto conservador em vez de liberar geral. */
    static long capBytes(long usableSpace) {
        if (usableSpace <= 0) return 128L * 1024 * 1024;
        long byDisk = usableSpace - DISK_RESERVE;
        if (byDisk < 0) byDisk = 0;
        return Math.min(CAP_BYTES, byDisk);
    }

    static final class StoredEntry {
        String id = "";
        long size = 0;
        double score = 0;
        long lastPlayAt = 0;
        StoredEntry(String id, long size, double score,
                long lastPlayAt) {
            this.id = id == null ? "" : id;
            this.size = Math.max(0, size);
            this.score = score;
            this.lastPlayAt = lastPlayAt;
        }
    }

    /** Quem sai pra caber neededBytes dentro do teto: menor
     *  pontuacao primeiro (menos ouvida), desempate pela mais
     *  antiga. Nunca expulsa protectedId (candidata atual ou
     *  faixa tocando). So entradas do inteligente entram
     *  aqui; manual nao e conhecido por este nucleo. */
    static List<String> evictPlan(List<StoredEntry> stored,
            long cap, long neededBytes, String protectedId) {
        List<String> out = new ArrayList<>();
        if (stored == null) return out;
        long total = 0;
        List<StoredEntry> cand = new ArrayList<>();
        for (StoredEntry e : stored) {
            if (e == null || e.id.isEmpty()) continue;
            total += e.size;
            if (!e.id.equals(protectedId)) cand.add(e);
        }
        long target = Math.max(0, cap - Math.max(0, neededBytes));
        if (total <= target) return out;
        Collections.sort(cand, new Comparator<StoredEntry>() {
            public int compare(StoredEntry a, StoredEntry b) {
                if (a.score != b.score)
                    return a.score < b.score ? -1 : 1;
                if (a.lastPlayAt != b.lastPlayAt)
                    return a.lastPlayAt < b.lastPlayAt ? -1 : 1;
                return a.id.compareTo(b.id);
            }});
        for (StoredEntry e : cand) {
            if (total <= target) break;
            out.add(e.id);
            total -= e.size;
        }
        return out;
    }

    // ---------- integridade do arquivo local ----------
    /** Cabecalho de audio reconhecivel: ID3/MP3, ADTS (AAC),
     *  Ogg (Opus/Vorbis), FLAC, WAV, MP4/M4A (ftyp), WebM.
     *  Pagina de erro (HTML/JSON/playlist) e arquivo cortado
     *  no cabecalho nao passam: quem chama apaga a entrada
     *  quebrada e cai pro servidor sem travar. */
    static boolean validAudioHeader(byte[] head, int len) {
        if (head == null || len < 4) return false;
        int n = Math.min(len, head.length);
        // Texto de erro/playlist disfarcado de audio.
        int i = 0;
        while (i < n && (head[i] == ' ' || head[i] == '\n'
                || head[i] == '\r' || head[i] == '\t')) i++;
        if (i < n && (head[i] == '<' || head[i] == '{'
                || head[i] == '[')) return false;
        if (startsWith(head, n, "ID3")) return true;
        if (startsWith(head, n, "OggS")) return true;
        if (startsWith(head, n, "fLaC")) return true;
        if (startsWith(head, n, "RIFF")) return true;
        if (n >= 8 && head[4] == 'f' && head[5] == 't'
                && head[6] == 'y' && head[7] == 'p') return true;
        if (n >= 4 && (head[0] & 0xFF) == 0x1A
                && (head[1] & 0xFF) == 0x45
                && (head[2] & 0xFF) == 0xDF
                && (head[3] & 0xFF) == 0xA3) return true;
        // MP3/ADTS: sincronismo de frame 0xFFFx.
        if (n >= 2 && (head[0] & 0xFF) == 0xFF
                && (head[1] & 0xE0) == 0xE0) {
            int layer = (head[1] >> 1) & 0x3;
            // layer 0 = ADTS (AAC); 1..3 = MPEG audio (MP3).
            // Bitrate/reservado invalidos nao derrubam sozinhos:
            // o player e o juiz final, aqui so barra o obvio.
            return layer >= 0 && layer <= 3
                && (head[1] & 0x18) != 0x08;
        }
        return false;
    }
    private static boolean startsWith(byte[] head, int n,
            String magic) {
        if (n < magic.length()) return false;
        for (int i = 0; i < magic.length(); i++)
            if (head[i] != (byte) magic.charAt(i)) return false;
        return true;
    }

    // ---------- audio primeiro (pre-carga de videoclipe) ----
    /** Folga de buffer confortavel pra fonte do servidor:
     *  20s a frente da posicao (ou ja encostou no fim). */
    static final long CLIP_COMFORT_SLACK_MS = 20000L;

    /** Audio tocando estavel: local basta estar tocando (sem
     *  rede pra disputar); servidor exige tocando + folga
     *  confortavel. Resolvendo/buffering/pausado nunca e
     *  estavel: clipe nao rouba rede do audio que a pessoa
     *  esta esperando. */
    static boolean clipAudioStable(boolean playing,
            boolean localSource, boolean resolving,
            boolean buffering, long posMs, long bufferedMs,
            long durationMs) {
        if (!playing || resolving || buffering) return false;
        if (localSource) return true;
        long slack = bufferedMs - Math.max(0, posMs);
        if (slack >= CLIP_COMFORT_SLACK_MS) return true;
        return durationMs > 0
            && bufferedMs >= durationMs - 2500;
    }

    /** Porta completa da pre-carga de clipe: player aberto,
     *  app na frente (tela acesa), sem segundo plano so com
     *  musica, sem economia de bateria, sem pressao de
     *  memoria (moderada ja barra, igual ao gate existente)
     *  e audio estavel. Minimizado/apagado = sem pre-carga. */
    static boolean clipGateOpen(boolean activityResumed,
            boolean playerOpen, boolean bgMusicOnly,
            boolean powerSave, int memPressure,
            boolean audioStable) {
        // memPressure: escala do AndroidBlocksCore
        // (0 nenhuma, 1 moderada, 2 alta); literal aqui pra
        // este nucleo compilar sozinho em harness puro.
        return activityResumed && playerOpen && !bgMusicOnly
            && !powerSave && memPressure < 1 && audioStable;
    }
}
