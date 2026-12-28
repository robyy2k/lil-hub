package com.lilgoat.jammifytv;

/**
 * Logica pura (sem Android) de duas protecoes dos players:
 *
 * 1. Isolamento de toque do overlay em tela cheia (Orb
 *    expandido, folhas, paineis): com o overlay visivel, todo
 *    toque nasce e morre nele. Se o overlay nao consome o
 *    ACTION_DOWN numa area vazia, o Android oferece o mesmo
 *    gesto pra camada de tras (aba da navegacao, rolagem do
 *    conteudo) -- era o vazamento do player expandido. A
 *    regra aqui e a decisao; quem consome de verdade e o
 *    overlayHost clicavel em tela cheia + a raiz do Orb.
 *    A aba de origem e capturada na primeira abertura e
 *    restaurada ao fechar: abrir/fechar e as acoes internas
 *    (fila, aparelhos, curtir, voltar, gesto) nao navegam a
 *    tela de tras. Navegacao intencional (album/artista)
 *    fecha o overlay antes e navega depois, sem conflito.
 *
 * 2. Tolerancia de seek do player de filmes: depois de um
 *    seek, buffering/reconexao e erro transitorio de rede
 *    nao trocam de fonte na hora. A fonte atual ganha uma
 *    janela de graca e tentativas reais na mesma fonte,
 *    preservando a posicao pedida; so erro fatal, tentativas
 *    esgotadas ou travamento alem da graca caem pro failover
 *    normal (fonte morta continua trocando).
 *
 * 3. Estabilidade da fonte que ja tocou (SourceGuard): fonte
 *    de filme que ja avancou de verdade nesta sessao nao e
 *    abandonada por erro transitorio nem por buffering
 *    passageiro -- retenta a MESMA fonte na mesma posicao
 *    (com backoff e teto) e o watchdog de stall fica mais
 *    tolerante, inclusive enquanto o buffer ainda avanca.
 *    So depois das tentativas o failover procura outra
 *    fonte. Fonte que nunca tocou mantem o failover rapido
 *    de sempre (espelho morto nao segura o play).
 *
 * 4. Watchdog do volume interno da musica: fora do crossfade
 *    e fora da janela de fade do sleep timer, o volume do
 *    player tem que ser 1 -- quem manda no volume que a
 *    pessoa ouve e o volume do aparelho (teclas/Connect).
 *    Volume interno abaixo de 1 nesses momentos e resto de
 *    fade cancelado/legado preso (musica "sem som do nada")
 *    e volta pra 1. O duck de foco de audio do Media3 e um
 *    multiplicador interno separado: getVolume() nao o
 *    reflete e setVolume(1) nao o desfaz, entao o watchdog
 *    nunca briga com ligacao/aviso curto.
 */
final class PlayerGuardCore {
    private PlayerGuardCore() {}

    // ---------- isolamento de toque / origem ----------

    /** Overlay visivel consome: nada chega na camada de tras. */
    static boolean touchReachesBehind(boolean overlayVisible,
            boolean overlayConsumes) {
        return !overlayVisible || !overlayConsumes;
    }

    /**
     * Aba de origem: capturada na primeira abertura do player
     * expandido; reconstrucoes (troca de faixa, folha, painel
     * e volta) mantem a origem original.
     */
    static String captureOrigin(String existingOrigin,
            String currentScreen, boolean alreadyOpen) {
        if (alreadyOpen && existingOrigin != null
                && !existingOrigin.isEmpty())
            return existingOrigin;
        return currentScreen == null ? "" : currentScreen;
    }

    /** Fechar volta pra origem, sem trocar de aba. */
    static String screenOnClose(String origin, String currentScreen) {
        if (origin != null && !origin.isEmpty()) return origin;
        return currentScreen == null ? "" : currentScreen;
    }

    // ---------- tolerancia de seek (filmes) ----------

    static final int WAIT = 0;     // segue na mesma fonte
    static final int QUALITY = 1;  // pode cair um degrau
    static final int RETRY = 2;    // tenta a mesma fonte de novo
    static final int FAILOVER = 3; // proxima fonte (regra antiga)

    // Janela de graca pos-seek: buffering/reconexao dentro
    // dela nao e fonte morta. O watchdog normal (9-12s) segue
    // valendo fora de seek; pos-seek o failover so vem depois
    // da graca E do tempo normal de travamento.
    static final long SEEK_GRACE_MS = 20000;
    // Degrau de qualidade so depois disto pos-seek: trocar a
    // fonte por uma menor no meio da reconexao do seek era
    // failover disfarcado.
    static final long SEEK_QUALITY_AFTER_MS = 9000;
    // Tentativas reais na mesma fonte apos erro transitorio
    // pos-seek, antes de marcar a fonte como morta.
    static final int SEEK_MAX_RETRIES = 2;
    // Pausa/background entre ticks nao consome a graca: gap
    // maior que isto desloca o relogio do seek pra frente.
    static final long TICK_GAP_SHIFT_MS = 2500;

    static final class SeekGuard {
        private long seekAt = -1;
        private long targetMs = 0;
        private long lastTickAt = 0;
        private int retries = 0;

        void onSeek(long now, long target) {
            seekAt = now;
            targetMs = Math.max(0, target);
            lastTickAt = 0;
            retries = 0;
        }

        /** Tocou de verdade depois do seek: protecao encerra. */
        void onPlaying() {
            seekAt = -1;
            lastTickAt = 0;
            retries = 0;
        }

        /** Troca de fonte/sessao: a graca era da fonte antiga. */
        void disarm() { onPlaying(); }

        boolean armed() { return seekAt >= 0; }
        long targetMs() { return targetMs; }
        int retries() { return retries; }

        /** Espera antes de retentar a mesma fonte (backoff). */
        long retryDelayMs() {
            return retries <= 1 ? 1500 : 3000;
        }

        /**
         * Erro do player. Transitorio (rede/timeout) dentro da
         * graca e com tentativa sobrando: retenta a MESMA fonte
         * na posicao do seek, sem marcar a fonte como morta.
         * Fatal, fora de seek, graca vencida ou tentativas
         * esgotadas: failover normal, sem atraso novo.
         */
        int onError(long now, boolean transientError) {
            if (!armed() || !transientError) return FAILOVER;
            if (now - seekAt > SEEK_GRACE_MS) return FAILOVER;
            if (retries >= SEEK_MAX_RETRIES) return FAILOVER;
            retries++;
            return RETRY;
        }

        /**
         * Tick de buffering (1s). qualityAfterMs/failoverAfterMs
         * sao os tempos normais do watchdog medidos desde
         * bufferingSince; pos-seek eles so disparam depois dos
         * pisos da graca. Sem seek armado, e a regra antiga.
         */
        int onBuffering(long now, long bufferingSince,
                long qualityAfterMs, long failoverAfterMs) {
            if (armed() && lastTickAt > 0
                    && now - lastTickAt > TICK_GAP_SHIFT_MS)
                seekAt += now - lastTickAt;
            lastTickAt = now;
            long bufferingFor = bufferingSince > 0
                ? now - bufferingSince : 0;
            boolean failoverDue = bufferingFor > failoverAfterMs
                && (!armed() || now - seekAt > SEEK_GRACE_MS);
            if (failoverDue) return FAILOVER;
            boolean qualityDue = bufferingFor > qualityAfterMs
                && (!armed()
                    || now - seekAt > SEEK_QUALITY_AFTER_MS);
            if (qualityDue) return QUALITY;
            return WAIT;
        }
    }

    // ---------- estabilidade da fonte que ja tocou ----------

    static final class SourceGuard {
        // Avanco real acumulado nesta fonte pra considerar
        // que ela "ja tocou" (seek nao conta: salto de
        // posicao entre ticks e ignorado).
        static final long PLAYED_ADVANCE_MS = 3000;
        // Avanco saudavel depois de um incidente que zera
        // o orcamento de tentativas: hiccup isolado a cada
        // meia hora nao esgota a fonte pro resto do filme.
        static final long HEALTHY_RESET_ADVANCE_MS = 30000;
        // Tentativas na mesma fonte por incidente: erro
        // transitorio e stall tem tetos separados, entao o
        // total por fonte e limitado (sem loop de busca).
        static final int MAX_ERROR_RETRIES = 3;
        static final int MAX_STALL_RETRIES = 2;
        // Stall de fonte que ja tocou: so retenta a mesma
        // fonte depois disto SEM progresso de buffer (quem
        // chama soma a folga de rede fraca/aparelho fraco).
        // Era 12s no total, ignorando buffer avancando.
        static final long STALL_BASE_MS = 25000;
        // Cada retentativa de stall espera mais sem
        // progresso que a anterior antes de desistir.
        static final long STALL_RETRY_EXTRA_MS = 10000;
        // Buffer avancou ha pouco = fonte viva baixando:
        // nao abandona, ate o teto do incidente.
        static final long BUFFER_PROGRESS_GRACE_MS = 6000;
        static final long BUFFER_PROGRESS_CAP_MS = 60000;
        // Degrau de qualidade (so adaptativo, sem trocar de
        // fonte) depois disto de buffering ja tocado.
        static final long QUALITY_AFTER_PLAYED_MS = 18000;

        private boolean played = false;
        private long advanceMs = 0;
        private long healthyAdvanceMs = 0;
        private long lastPos = -1;
        private int errorRetries = 0;
        private int stallRetries = 0;
        // Sequencia monotonica de retentativas agendadas:
        // runnable atrasado de uma tentativa velha nao
        // reaplica por cima de estado novo.
        private int retrySeq = 0;
        private long bufferingIncidentAt = 0;
        private long lastBuffered = -1;
        private long lastProgressAt = 0;
        private long lastBufferTickAt = 0;

        /** Fonte nova (failover/qualidade/manual): ela ainda
         *  nao provou nada, failover rapido como sempre. */
        void onNewSource() {
            played = false;
            advanceMs = 0;
            healthyAdvanceMs = 0;
            lastPos = -1;
            errorRetries = 0;
            stallRetries = 0;
            clearBuffering();
        }

        boolean played() { return played; }
        int errorRetries() { return errorRetries; }
        int stallRetries() { return stallRetries; }
        int retrySeq() { return retrySeq; }
        int nextRetrySeq() { return ++retrySeq; }

        void clearBuffering() {
            bufferingIncidentAt = 0;
            lastBuffered = -1;
            lastProgressAt = 0;
            lastBufferTickAt = 0;
        }

        /**
         * Tick de 1s tocando de verdade. So avanco compativel
         * com o relogio conta (seek pra frente/tras nao vira
         * "ja tocou" nem zera orcamento).
         */
        void onPlayingTick(long now, long pos) {
            clearBuffering();
            if (lastPos >= 0) {
                long delta = pos - lastPos;
                if (delta > 0 && delta <= 4000) {
                    advanceMs += delta;
                    healthyAdvanceMs += delta;
                    if (advanceMs >= PLAYED_ADVANCE_MS)
                        played = true;
                    if (healthyAdvanceMs
                            >= HEALTHY_RESET_ADVANCE_MS) {
                        errorRetries = 0;
                        stallRetries = 0;
                        healthyAdvanceMs = 0;
                    }
                }
            }
            lastPos = pos;
        }

        /** Espera antes de retentar a mesma fonte (backoff). */
        long errorRetryDelayMs() {
            return errorRetries <= 1 ? 1500
                : errorRetries == 2 ? 3000 : 6000;
        }

        /**
         * Erro do player fora de seek. Fonte que ja tocou +
         * erro transitorio (rede/timeout) + tentativa
         * sobrando: retenta a MESMA fonte na mesma posicao,
         * sem marcar a fonte como morta. Fatal (decoder/
         * formato/HTTP), fonte que nunca tocou ou teto
         * atingido: failover normal.
         */
        int onError(boolean transientError) {
            if (!played || !transientError) return FAILOVER;
            if (errorRetries >= MAX_ERROR_RETRIES)
                return FAILOVER;
            errorRetries++;
            healthyAdvanceMs = 0;
            return RETRY;
        }

        /**
         * Consome uma retentativa de stall se houver. Vale
         * pro stall pos-seek que estourou a graca do
         * SeekGuard e pro watchdog abaixo.
         */
        boolean consumeStallRetry() {
            if (!played
                    || stallRetries >= MAX_STALL_RETRIES)
                return false;
            stallRetries++;
            healthyAdvanceMs = 0;
            clearBuffering();
            return true;
        }

        /**
         * Tick de buffering (1s) de fonte que ja tocou e fora
         * de seek. stallBaseMs ja vem com a folga de rede/
         * aparelho fraco. Buffer avancando segura a fonte
         * ate o teto do incidente; sem progresso, retenta a
         * mesma fonte depois do limite (crescente por
         * tentativa) e so entao failover. QUALITY aqui e so
         * degrau adaptativo: quem chama nao troca de fonte
         * por qualidade com a fonte ja tocada.
         */
        int onBufferingTick(long now, long bufferingSince,
                long bufferedPos, long stallBaseMs) {
            if (!played) return FAILOVER;
            // Pausa/background entre ticks nao consome a
            // tolerancia: gap grande desloca o relogio.
            if (bufferingIncidentAt > 0
                    && lastBufferTickAt > 0
                    && now - lastBufferTickAt
                        > TICK_GAP_SHIFT_MS) {
                long gap = now - lastBufferTickAt;
                bufferingIncidentAt += gap;
                lastProgressAt += gap;
            }
            lastBufferTickAt = now;
            if (bufferingIncidentAt == 0) {
                bufferingIncidentAt = bufferingSince > 0
                    ? bufferingSince : now;
                lastBuffered = bufferedPos;
                lastProgressAt = now;
            } else if (bufferedPos > lastBuffered + 1000) {
                lastBuffered = bufferedPos;
                lastProgressAt = now;
            }
            long bufferingFor = now - bufferingIncidentAt;
            long noProgressFor = now - lastProgressAt;
            boolean progressRecent =
                noProgressFor <= BUFFER_PROGRESS_GRACE_MS;
            if (progressRecent
                    && bufferingFor
                        < BUFFER_PROGRESS_CAP_MS)
                return bufferingFor
                        > QUALITY_AFTER_PLAYED_MS
                    ? QUALITY : WAIT;
            long stallLimit = stallBaseMs
                + stallRetries * STALL_RETRY_EXTRA_MS;
            if (noProgressFor < stallLimit
                    && bufferingFor
                        < BUFFER_PROGRESS_CAP_MS)
                return bufferingFor
                            > QUALITY_AFTER_PLAYED_MS
                        && !progressRecent
                    ? QUALITY : WAIT;
            return consumeStallRetry() ? RETRY : FAILOVER;
        }
    }

    // ---------- watchdog do volume interno da musica ----------

    // Janela final do sleep timer em que o volume desce de
    // proposito (checkSleep): dentro dela ninguem restaura.
    static final long SLEEP_FADE_MS = 30000;

    /** Sleep armado E ja na janela de fade (ultimos 30s). */
    static boolean sleepFadeActive(long sleepAtMs, long now) {
        return sleepAtMs > 0 && sleepAtMs - now < SLEEP_FADE_MS;
    }

    /**
     * Volume interno preso abaixo de 1 fora de qualquer fade
     * legitimo: restaura pra 1. Sleep apenas armado (longe
     * da janela) NAO segura volume baixo -- era o bug: fade
     * cancelado com sleep armado deixava a proxima faixa
     * quase muda ate o sleep disparar. So musica querendo
     * tocar; filme/TV/radio e o volume do aparelho (Connect)
     * nao sao tocados aqui.
     */
    static boolean shouldRestoreVolume(float volume,
            boolean music, boolean wantPlay,
            boolean crossfading, long sleepAtMs, long now) {
        if (!music || !wantPlay || crossfading) return false;
        if (sleepFadeActive(sleepAtMs, now)) return false;
        return !(volume >= 0.99f);
    }
}
