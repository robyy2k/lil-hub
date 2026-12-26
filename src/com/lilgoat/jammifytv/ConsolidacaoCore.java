package com.lilgoat.jammifytv;

import java.util.ArrayList;
import java.util.List;

/**
 * Logica pura da consolidacao Android (celular + HY320), sem
 * Android: reordenacao da fila por arrastar, geracao do
 * music_now, presenca/handoff entre aparelhos e plano do
 * pre-cache silencioso. A tela e o HubFeatures so aplicam;
 * toda regra que pode piscar a fila, ressuscitar faixa velha,
 * sumir com um aparelho ou estourar disco mora aqui e roda
 * em harness javac comum.
 *
 * Nada aqui muda schema: Connect continua o canonico do
 * ConnectCore (now/queue dentro das strings), E2E continua
 * com escrita desligada e o PlayerGuardCore nao e tocado.
 */
final class ConsolidacaoCore {
    private ConsolidacaoCore() {}

    // ---------- fila: arrastar sem piscar/esvaziar ----------

    /** Arrastar so mexe nas proximas: atual e historico ficam. */
    static boolean dragValid(int size, int current, int from,
            int to) {
        return size > 0 && current >= 0 && current < size
            && from > current && from < size
            && to > current && to < size && from != to;
    }

    /** Nova ordem de ids apos mover from->to (lista nova; a
     *  original nao muda). Invalido devolve copia igual: a
     *  fila nunca esvazia por um arrasto torto. */
    static List<String> dragMove(List<String> ids, int current,
            int from, int to) {
        List<String> out = new ArrayList<>();
        if (ids != null) out.addAll(ids);
        if (!dragValid(out.size(), current, from, to)) return out;
        String moved = out.remove(from);
        out.add(to, moved);
        return out;
    }

    /** Alvo do arrasto pela distancia vertical: cada linha
     *  andada troca uma posicao, preso nas proximas. */
    static int dragTarget(int from, int current, int size,
            float dyPx, float rowHeightPx) {
        if (size <= 0 || rowHeightPx <= 0) return from;
        int steps = Math.round(dyPx / rowHeightPx);
        int to = from + steps;
        int lo = current + 1, hi = size - 1;
        if (hi < lo) return from;
        return Math.max(lo, Math.min(hi, to));
    }

    static String idsSig(List<String> ids) {
        StringBuilder b = new StringBuilder();
        if (ids != null)
            for (String id : ids)
                b.append('|').append(id == null ? "" : id);
        return b.toString();
    }

    // Reconciliacao do otimista da fila (seguidor arrastou, o
    // ativo ainda nao confirmou): snapshot igual ao otimista
    // confirma; snapshot igual ao de antes, dentro da janela,
    // NAO reverte a tela (era o piscar/voltar); snapshot
    // diferente de verdade (outro aparelho mexeu) vence.
    static final int QUEUE_CONFIRMED = 0;
    static final int QUEUE_HOLD_OPTIMISTIC = 1;
    static final int QUEUE_ACCEPT_REMOTE = 2;
    static int reconcileQueue(String optimisticSig,
            String baseSig, String remoteSig, long optAt,
            long now, long holdMs) {
        String opt = optimisticSig == null ? "" : optimisticSig;
        String base = baseSig == null ? "" : baseSig;
        String remote = remoteSig == null ? "" : remoteSig;
        if (opt.isEmpty() || remote.equals(opt))
            return QUEUE_CONFIRMED;
        if (remote.equals(base) && now - optAt < holdMs)
            return QUEUE_HOLD_OPTIMISTIC;
        return QUEUE_ACCEPT_REMOTE;
    }

    // ---------- music_now: geracao e dessincronia ----------

    /** Geracao de uma sessao: claim/transferencia nasce com
     *  sessionUpdatedAt novo; continuidade sobe seq/updatedAt.
     *  Comparar a tupla evita publish velho (proxima/crossfade
     *  em voo) sobrescrever a faixa nova. */
    static int compareGeneration(long aSessionAt, long aSeq,
            long aUpdatedAt, long bSessionAt, long bSeq,
            long bUpdatedAt) {
        if (aSessionAt != bSessionAt)
            return aSessionAt > bSessionAt ? 1 : -1;
        if (aSeq != bSeq) return aSeq > bSeq ? 1 : -1;
        if (aUpdatedAt != bUpdatedAt)
            return aUpdatedAt > bUpdatedAt ? 1 : -1;
        return 0;
    }

    static boolean generationNewer(long candSessionAt,
            long candSeq, long candUpdatedAt, long curSessionAt,
            long curSeq, long curUpdatedAt) {
        return compareGeneration(candSessionAt, candSeq,
            candUpdatedAt, curSessionAt, curSeq, curUpdatedAt) > 0;
    }

    /** Celular sai da faixa antiga (progresso/timer locais)
     *  quando chega geracao nova de outro dono, ou quando ele
     *  deixou de ser o dono: nada de relogio da faixa velha
     *  andando sobre a sessao nova. */
    static boolean exitOldTrackUi(boolean ownerIsMe,
            boolean wasOwner, boolean songChanged,
            boolean generationIsNew) {
        if (ownerIsMe) return false;
        if (songChanged && generationIsNew) return true;
        return wasOwner;
    }

    /** Posicao do seguidor sem dessincronia: extrapola so
     *  tocando e com sessao fresca; pausada/liberada/velha
     *  congela no posMs publicado, nunca alem do fim. */
    static long followerPos(long posMs, long durMs,
            boolean playing, boolean released, long updatedAt,
            long now, long freshMs) {
        long pos = Math.max(0, posMs);
        if (playing && !released && updatedAt > 0
                && now - updatedAt <= freshMs)
            pos += Math.max(0, now - updatedAt);
        if (durMs > 0)
            pos = Math.min(pos, Math.max(0, durMs - 1000));
        return Math.max(0, pos);
    }

    /** Fila publicada casa com a sessao? Indice da fila tem
     *  que apontar pra faixa da sessao; senao e fila velha de
     *  antes da proxima/crossfade e nao entra por cima. */
    static boolean queueMatchesSession(List<String> queueIds,
            int index, String sessionSongId) {
        if (queueIds == null || queueIds.isEmpty()) return false;
        if (sessionSongId == null || sessionSongId.isEmpty())
            return true;
        if (index >= 0 && index < queueIds.size())
            return sessionSongId.equals(queueIds.get(index));
        return queueIds.contains(sessionSongId);
    }

    // ---------- handoff: presenca nao some, retorno aceito ----------

    /** Aparelho continua na lista se foi visto ha pouco OU e
     *  o ativo de uma sessao fresca do mesmo perfil: transferir
     *  celular->PC nao apaga a TV da lista. */
    static boolean deviceVisible(long lastSeen, long now,
            long onlineMs, boolean activeOfFreshSession,
            boolean sameProfile) {
        if (!sameProfile) return false;
        if (activeOfFreshSession) return true;
        return lastSeen > 0 && now - lastSeen <= onlineMs;
    }

    /** Presenca mesclada nunca rebaixa: vale o lastSeen maior;
     *  empate mantem o registro com perfil preenchido. */
    static long mergedLastSeen(long a, long b) {
        return Math.max(a, b);
    }

    /** Retorno pro este aparelho (PC->celular): ativo sou eu,
     *  comando diferente do meu e eu nao era o dono (sem
     *  comando proprio) = aceita mesmo com relogio do outro
     *  atrasado/igual. Eco do meu proprio claim nao re-toca. */
    static boolean acceptReturnHandoff(boolean activeIsMe,
            String sessionCommandId, String myCommandId,
            long sessionUpdatedAt, long mySessionUpdatedAt,
            boolean playing, boolean released) {
        if (!activeIsMe || released || !playing) return false;
        String sc = sessionCommandId == null ? "" : sessionCommandId;
        String mc = myCommandId == null ? "" : myCommandId;
        if (sc.equals(mc) && !mc.isEmpty()) return false;
        if (mc.isEmpty()) return true;
        return sessionUpdatedAt > mySessionUpdatedAt;
    }

    // Estado da transferencia aguardando confirmacao do alvo.
    static final int HANDOFF_WAITING = 0;
    static final int HANDOFF_CONFIRMED = 1;
    static final int HANDOFF_FAILED = 2;
    static final int HANDOFF_TIMEOUT = 3;
    static int handoffState(String targetId, long transferAt,
            String activeId, long sessionUpdatedAt,
            boolean released, long now, long timeoutMs) {
        String target = targetId == null ? "" : targetId;
        String active = activeId == null ? "" : activeId;
        if (!target.isEmpty() && target.equals(active)
                && !released && sessionUpdatedAt > transferAt)
            return HANDOFF_CONFIRMED;
        if (released || (!active.isEmpty()
                && !target.equals(active)
                && sessionUpdatedAt > transferAt))
            return HANDOFF_FAILED;
        if (now - transferAt >= timeoutMs)
            return HANDOFF_TIMEOUT;
        return HANDOFF_WAITING;
    }

    // ---------- pre-cache silencioso ----------

    static final long PRECACHE_GLOBAL_CAP = 384L * 1024 * 1024;
    static final long PRECACHE_PROFILE_CAP_PHONE =
        160L * 1024 * 1024;
    static final long PRECACHE_PROFILE_CAP_TV =
        128L * 1024 * 1024;
    static final long PRECACHE_DISK_RESERVE =
        512L * 1024 * 1024;

    static final class PrecacheItem {
        String id = "";
        long budgetBytes = 0;
        boolean full = true;
    }

    /** Quantas proximas e com que orcamento: a atual inteira
     *  vem primeiro (precacheMayRun) e as proximas baixam em
     *  sequencia, por inteiro. Rede normal: ate 5. Rede fraca:
     *  so a proxima, mas inteira (ela vai tocar em seguida;
     *  baixar antes e o que evita o engasgo nela). Rede
     *  medida: so o comeco da proxima, pra nao gastar plano
     *  de dados com faixa que talvez nem toque.
     *  O teto do cache e LRU (quem chama usa evictor): cache
     *  cheio de faixa velha NAO bloqueia a proxima, o velho
     *  sai. O que bloqueia de verdade e disco sem reserva.
     *  Teto por perfil e macio: estourou, so a proxima
     *  imediata entra (nunca fica sem pre-carga por contagem
     *  velha). budgetBytes e estimativa/reserva; quem baixa
     *  faixa inteira usa o tamanho real da fonte. */
    static List<PrecacheItem> precachePlan(
            List<String> nextIds, List<Long> estBytes,
            boolean metered, boolean weakNet, boolean phone,
            long profileUsedBytes, long globalUsedBytes,
            long diskFreeBytes) {
        List<PrecacheItem> out = new ArrayList<>();
        if (nextIds == null || nextIds.isEmpty()) return out;
        int max = metered || weakNet ? 1 : 5;
        long profileCap = phone ? PRECACHE_PROFILE_CAP_PHONE
            : PRECACHE_PROFILE_CAP_TV;
        if (Math.max(0, profileUsedBytes) >= profileCap)
            max = Math.min(max, 1);
        long diskRoom = diskFreeBytes <= 0 ? Long.MAX_VALUE
            : Math.max(0, diskFreeBytes - PRECACHE_DISK_RESERVE);
        // globalUsedBytes so informa o tamanho do LRU; faixa
        // velha e descartavel, entao nao vira parede aqui.
        long room = diskRoom;
        for (int i = 0; i < nextIds.size()
                && out.size() < max; i++) {
            String id = nextIds.get(i);
            if (id == null || id.isEmpty()) continue;
            long est = estBytes != null && i < estBytes.size()
                    && estBytes.get(i) != null
                ? Math.max(0, estBytes.get(i)) : 12L * 1024 * 1024;
            long want = metered ? 384L * 1024
                : Math.min(96L * 1024 * 1024,
                    Math.max(8L * 1024 * 1024, est));
            if (room < 384L * 1024) break;
            PrecacheItem item = new PrecacheItem();
            item.id = id;
            item.budgetBytes = Math.min(want, room);
            // Inteira sempre que nao e rede medida e ha disco
            // pra estimativa; se a fonte real for maior que a
            // estimativa, quem baixa segue ate o fim dela
            // (o LRU e a reserva de disco seguram o total).
            item.full = !metered
                && room >= Math.min(want, 24L * 1024 * 1024);
            out.add(item);
            room -= Math.min(item.budgetBytes, room);
        }
        return out;
    }

    /** Atual primeiro, sem excecao: pre-carga das proximas so
     *  usa rede com a atual inteira no buffer, pausada, ou
     *  perto do fim com folga segura (a proxima precisa estar
     *  pronta na troca e a atual ja nao depende da rede pra
     *  terminar). Folga grande no meio NAO libera mais: era
     *  a pre-carga disputando banda com a atual ainda
     *  baixando e derrubando as duas numa rede apertada.
     *  Duracao desconhecida (stream sem fim declarado): folga
     *  de 2 min libera, senao nunca pre-carregaria. */
    static boolean precacheMayRun(long posMs, long bufferedMs,
            long durMs, boolean wantPlay) {
        if (!wantPlay) return true;
        long slack = Math.max(0, bufferedMs - posMs);
        if (durMs > 0 && bufferedMs >= durMs - 2500) return true;
        if (durMs > 0 && durMs - posMs <= 30000
                && slack >= 15000) return true;
        return durMs <= 0 && slack >= 120000;
    }

    /** Troca de posicao: cache completo/comeco suficiente
     *  toca na hora; incompleto cai pro stream na mesma
     *  posicao, sem recomecar a faixa. */
    static final int SWAP_FROM_CACHE = 0;
    static final int SWAP_STREAM_AT_POS = 1;
    static int swapDecision(long cachedBytes, long needBytes,
            long startPosMs) {
        if (cachedBytes > 0 && needBytes > 0
                && cachedBytes >= needBytes * 9 / 10)
            return SWAP_FROM_CACHE;
        if (startPosMs <= 0 && cachedBytes >= 1536L * 1024)
            return SWAP_FROM_CACHE;
        return SWAP_STREAM_AT_POS;
    }
}
