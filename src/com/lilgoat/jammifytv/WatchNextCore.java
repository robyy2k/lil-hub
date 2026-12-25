package com.lilgoat.jammifytv;

/**
 * Logica pura do Watch Next (evolucao do Continuar assistindo),
 * sem Android. Regra, valendo igual no celular e no HY320:
 *
 * - Filme em andamento (mais de 10s, antes do fim): retoma
 *   de onde parou. Filme concluido (95%+): sai do Continuar e
 *   marca concluido, como ja era.
 * - Episodio em andamento: retoma o mesmo episodio no minuto
 *   salvo.
 * - Episodio concluido/avancado (90%+ assistido, ou faltando
 *   ate 2 min com mais de 10s assistido): o card vira
 *   "Proximo episodio" e o play abre o episodio seguinte do
 *   catalogo, do inicio. Perto do fim ja sugere o proximo em
 *   vez de retomar nos creditos.
 * - Serie sem proximo episodio conhecido (ultimo da lista do
 *   catalogo): sai do Continuar e marca concluida. Nunca
 *   inventa episodio: se a lista ainda nao foi carregada, o
 *   card fica pendente e o proximo so e resolvido com a lista
 *   real na mao (play/detalhe); se nao existir, sai na hora.
 * - 1 card por obra e por perfil (dedupe existente); entrada
 *   de outro perfil/convidado nunca mistura (filtro existente
 *   por profileId dentro da identidade ativa).
 */
final class WatchNextCore {
    private WatchNextCore() {}

    static final int NONE = 0;       // nao guarda card
    static final int RESUME = 1;     // retoma onde parou
    static final int NEXT = 2;       // sugere proximo episodio
    static final int FINISHED = 3;   // concluiu: sai + marca

    static final long MIN_RESUME_MS = CineResumeCore.MIN_RESUME_MS;
    static final double EPISODE_DONE_FRAC = 0.90;
    static final long EPISODE_DONE_LEFT_MS = 120000;
    static final double MOVIE_DONE_FRAC = 0.95;

    /**
     * Decisao ao salvar progresso. nextKnown/nextExists so
     * valem pra serie: lista de episodios carregada e se ha
     * episodio depois do atual nela.
     */
    static int decide(boolean series, long posMs, long durMs,
            boolean nextKnown, boolean nextExists) {
        if (posMs <= MIN_RESUME_MS) return NONE;
        if (durMs <= 0) return RESUME;
        double frac = (double) posMs / (double) durMs;
        if (!series)
            return frac > MOVIE_DONE_FRAC ? FINISHED : RESUME;
        boolean episodeDone = frac >= EPISODE_DONE_FRAC
            || durMs - posMs <= EPISODE_DONE_LEFT_MS;
        if (!episodeDone) return RESUME;
        if (nextKnown && !nextExists) return FINISHED;
        return NEXT;
    }

    /**
     * Proximo episodio na lista ordenada do catalogo
     * (pares {temporada, episodio}): o primeiro depois do
     * atual, atravessando temporada. null = nao ha proximo na
     * lista (serie concluida ou lista sem o episodio atual).
     * Episodio atual fora da lista nao inventa sucessor: so
     * devolve algo se o atual existir na lista.
     */
    static int[] nextAfter(int[][] episodes, int season,
            int episode) {
        if (episodes == null) return null;
        boolean past = false;
        int[] best = null;
        for (int[] ep : episodes) {
            if (ep == null || ep.length < 2) continue;
            if (ep[0] == season && ep[1] == episode) {
                past = true;
                continue;
            }
            boolean after = ep[0] > season
                || (ep[0] == season && ep[1] > episode);
            if (after && (best == null || ep[0] < best[0]
                    || (ep[0] == best[0] && ep[1] < best[1])))
                best = ep;
        }
        return past ? best : null;
    }

    /** Fracao assistida pra barra do card (0..1, segura). */
    static float frac(long posMs, long durMs) {
        if (durMs <= 0 || posMs <= 0) return 0f;
        float f = (float) posMs / (float) durMs;
        return f > 1f ? 1f : f;
    }
}
