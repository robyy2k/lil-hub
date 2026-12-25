package com.lilgoat.jammifytv;

/**
 * Logica pura do descanso de tela do player de video
 * (estilo Netflix, pedido 25/12), sem Android. Vale igual
 * no celular, no HY320/TV e na Segura; o PC espelha em
 * pc/features.js (screensaver*).
 *
 * Regra: filme/serie pausado por mais de 1 minuto sem
 * nenhuma interacao mostra o cartao de descanso (nome da
 * obra, episodio quando serie, sinopse/resumo, meta e
 * tempo restante) sobre o quadro pausado escurecido.
 * Qualquer tecla/toque/movimento some com ele na hora e
 * a tecla que acordou NAO executa acao (so acorda, igual
 * Netflix); os controles voltam como estavam.
 *
 * Nunca entra: tocando, carregando/sem comecar, terminado,
 * PiP, segundo plano, tela travada (cadeado/bloqueio),
 * ajustes/menu/modal aberto. Perfil infantil ve so a
 * informacao da obra que ja esta tocando (nada novo).
 */
final class ScreensaverCore {
    private ScreensaverCore() {}

    static final long IDLE_MS = 60000;

    static final int NONE = 0;   // nada muda
    static final int SHOW = 1;   // mostrar o descanso agora
    static final int HIDE = 2;   // esconder o descanso agora

    /**
     * Pode armar/manter o descanso neste estado?
     * started = ja tocou de verdade (quadro na tela);
     * blocked = PiP, segundo plano, travado, ajustes ou
     * modal por cima.
     */
    static boolean eligible(boolean playerOpen, boolean paused,
            boolean started, boolean ended, boolean blocked) {
        return playerOpen && paused && started && !ended
            && !blocked;
    }

    /**
     * Decisao do tick. pausedSince = instante em que a
     * pausa comecou ja descontando a ultima interacao
     * (quem chama passa max(pausa, ultimaAtividade));
     * 0 = nao esta contando.
     */
    static int decide(long now, long pausedSince,
            boolean eligible, boolean shown) {
        if (!eligible) return shown ? HIDE : NONE;
        if (shown) return NONE;
        if (pausedSince <= 0) return NONE;
        return now - pausedSince >= IDLE_MS ? SHOW : NONE;
    }

    /** Quanto falta pra entrar (ms); 0 = ja pode. */
    static long remainingMs(long now, long pausedSince) {
        if (pausedSince <= 0) return IDLE_MS;
        return Math.max(0, IDLE_MS - (now - pausedSince));
    }

    /**
     * Linha do episodio: "T1:E2 · Nome do episodio".
     * Sem nome conhecido, so "Temporada 1 · Episodio 2"
     * (nunca inventa nome). Filme devolve "".
     */
    static String episodeLine(boolean series, int season,
            int episode, String epName) {
        if (!series || season <= 0 || episode <= 0) return "";
        String name = epName == null ? "" : epName.trim();
        if (!name.isEmpty())
            return "T" + season + ":E" + episode
                + "  \u00b7  " + name;
        return "Temporada " + season
            + "  \u00b7  Epis\u00f3dio " + episode;
    }

    /**
     * "Faltam 32 min" / "Faltam 1h 05min" / "Falta menos
     * de 1 min". Sem duracao conhecida, "".
     */
    static String remainingLabel(long posMs, long durMs) {
        if (durMs <= 0) return "";
        long left = Math.max(0, durMs - Math.max(0, posMs));
        if (left < 60000) return "Falta menos de 1 min";
        long min = Math.round(left / 60000.0);
        if (min < 60) return "Faltam " + min + " min";
        long h = min / 60, m = min % 60;
        return "Faltam " + h + "h"
            + (m > 0 ? " " + (m < 10 ? "0" : "") + m + "min"
                     : "");
    }

    /** Fracao assistida 0..1 pra barrinha do cartao. */
    static float progressFrac(long posMs, long durMs) {
        if (durMs <= 0) return 0f;
        float f = (float) Math.max(0, posMs) / (float) durMs;
        return Math.max(0f, Math.min(1f, f));
    }
}
