package com.lilgoat.jammifytv;

/**
 * Logica pura (sem Android) da retomada de filme/serie:
 * onde a pessoa parou, para onde ela pediu pra ir (Continuar,
 * adiantar/voltar, troca de fonte) e se o player realmente
 * chegou la.
 *
 * O bug que isto corrige: a posicao pedida era esquecida
 * assim que a fonte comecava a carregar (cinePendingSeek
 * zerado no play direto/transcode). Se a fonte nao aceitava
 * o seek (HLS sem janela seekavel, CDN que ignora Range,
 * erro/stall antes do READY), o filme recomecava do zero,
 * ninguem conferia, e o salvamento periodico/de saida
 * gravava a posicao pequena por cima do Continuar bom --
 * ou apagava o card. Adiantar caia no mesmo buraco.
 *
 * Regras:
 * - Alvo pendente (intent) manda no salvamento enquanto nao
 *   for confirmado que o player pousou nele: sair/pausar/
 *   PiP/trocar de fonte no meio do buffering guarda o alvo,
 *   nunca o 0 temporario.
 * - Pousou = posicao a ate LAND_TOLERANCE_MS antes do alvo
 *   (keyframe/segmento) ou ja passou dele tocando.
 * - Tocando/READY muito antes do alvo = seek ignorado:
 *   tenta seek de novo na mesma fonte; repetindo, a fonte
 *   nao serve pra continuar/adiantar e o failover leva o
 *   MESMO alvo pra proxima fonte (outra fonte, mesmo minuto).
 * - Salvamento com posicao abaixo do minimo nunca apaga um
 *   Continuar existente, salvo reinicio explicito confirmado
 *   ("Do inicio" assistido de verdade) ou conclusao.
 * - Vale igual pra conta e convidado: quem isola e o cofre
 *   da identidade + profile no registro (existente); aqui so
 *   a posicao, sem conta, sem rede.
 */
final class CineResumeCore {
    private CineResumeCore() {}

    // Abaixo disto nao nasce card de Continuar (abriu e saiu).
    // Era 60s: assistir 40s, sair e voltar recomecava e
    // parecia que o Continuar nao funcionava.
    static final long MIN_RESUME_MS = 10000;
    // Pouso aceitavel antes do alvo (segmento HLS/keyframe
    // podem pousar alguns segundos antes do ponto pedido).
    static final long LAND_TOLERANCE_MS = 20000;
    // Alem disto depois do alvo tocando tambem e pouso (o
    // alvo ja ficou pra tras; nao puxa a pessoa de volta).
    static final long LAND_PAST_MS = 120000;
    // Re-seeks na mesma fonte antes de declarar que ela nao
    // aceita seek e trocar de fonte levando o alvo junto.
    static final int MAX_RESEEK = 2;

    static final int WAIT = 0;     // ainda carregando/buffering
    static final int LANDED = 1;   // chegou no alvo: confirma
    static final int RESEEK = 2;   // seek ignorado: tenta de novo
    static final int FAILOVER = 3; // fonte nao aceita: proxima

    /** Alvo valido pra retomar/adiantar (0 = do inicio). */
    static long clampTarget(long targetMs, long durMs) {
        long t = Math.max(0, targetMs);
        if (durMs > 0) t = Math.min(t, Math.max(0, durMs - 5000));
        return t;
    }

    /** O player pousou no alvo (ou ja passou dele)? */
    static boolean landed(long posMs, long targetMs) {
        if (targetMs <= 0) return true;
        long pos = Math.max(0, posMs);
        return pos >= targetMs - LAND_TOLERANCE_MS;
    }

    /**
     * Posicao que vale gravar agora. Com alvo pendente nao
     * confirmado, grava o alvo (a intencao da pessoa), nao a
     * posicao temporaria do player -- inclusive seek pra tras
     * ainda em buffering, em que a posicao velha e maior.
     * Ja passou do alvo tocando: grava onde esta.
     * Sem alvo pendente: a posicao real.
     */
    static long savePos(long posMs, long pendingTargetMs) {
        long pos = Math.max(0, posMs);
        if (pendingTargetMs <= 0) return pos;
        if (pos > pendingTargetMs + LAND_PAST_MS) return pos;
        // Perto do alvo (antes ou depois) vale o alvo: seek
        // pra tras em buffering tem posicao velha MAIOR que o
        // destino, e gravar ela desfazia o voltar. Quem pousa
        // e segue tocando tem o alvo confirmado/limpo pelo
        // verify, entao o alvo nao fica velho aqui.
        return pendingTargetMs;
    }

    /**
     * Conferencia do pouso. readyOrPlaying = player ja
     * entregou imagem/posicao confiavel (READY ou tocando);
     * antes disso posicao pequena e so carregamento.
     * seekable = timeline aceita seek; fonte nao seekavel
     * com alvo alem do inicio nunca vai pousar nela.
     * reseeks = quantos re-seeks ja foram tentados nela.
     */
    static int verify(long posMs, long targetMs, long durMs,
            boolean readyOrPlaying, boolean seekable,
            int reseeks) {
        long target = clampTarget(targetMs, durMs);
        if (target <= MIN_RESUME_MS) return LANDED;
        if (!readyOrPlaying) return WAIT;
        if (landed(posMs, target)) return LANDED;
        // Tocando/READY longe antes do alvo: o seek foi
        // ignorado (ou a fonte nao e seekavel). Re-seek na
        // mesma fonte resolve o caso transitorio; repetindo,
        // troca de fonte levando o mesmo alvo.
        if (!seekable) return FAILOVER;
        return reseeks < MAX_RESEEK ? RESEEK : FAILOVER;
    }

    /**
     * Salvamento abaixo do minimo pode apagar o Continuar
     * que ja existe? So com reinicio explicito confirmado
     * (a pessoa mandou comecar do inicio e assistiu assim)
     * -- nunca por posicao temporaria 0/pequena de fonte que
     * falhou, seek ignorado ou saida durante o carregamento.
     */
    static boolean mayEraseOnSmallPos(boolean explicitRestartConfirmed) {
        return explicitRestartConfirmed;
    }

    /**
     * Chave canonica de merge do Continuar entre aparelhos:
     * perfil + obra (imdb quando houver, senao id) + episodio.
     * Titulo NAO entra: titulo PT muda entre aparelhos/versoes
     * e a mesma obra virava duas entradas, a velha podendo
     * vencer e voltar o filme pro comeco. Sem id nenhum, o
     * titulo normalizado e o ultimo recurso (entrada antiga).
     */
    static String mergeKey(String profile, String id,
            String imdbId, String type, String normTitle,
            int season, int episode) {
        String base = imdbId != null && imdbId.startsWith("tt")
            ? imdbId
            : id != null && id.startsWith("tt") ? id
            : id != null && !id.isEmpty() ? id
            : normTitle == null ? "" : normTitle;
        return (profile == null ? "" : profile) + "|"
            + (type == null ? "" : type) + "|" + base
            + "|" + season + "|" + episode;
    }

    /**
     * Entre duas entradas da mesma obra/episodio no merge,
     * a nova vence a velha? Mais recente vence (voltar atras
     * de proposito no outro aparelho vale); empate de
     * relogio fica com a maior posicao. Entrada nova com
     * posicao pequena e relogio velho nunca derruba a boa:
     * isso e o updatedAt que decide, nao a posicao.
     */
    static boolean newerWins(long newAt, long newPos,
            long oldAt, long oldPos) {
        if (newAt != oldAt) return newAt > oldAt;
        return newPos > oldPos;
    }
}
