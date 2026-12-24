package com.lilgoat.jammifytv;

/**
 * Canvas real do player: Spotify Canvas e Apple motion
 * artwork nao tem API publica legitima sem login/token
 * (Spotify exige cookie de sessao; Apple editorialVideo
 * exige token do web player) -- nunca raspar nem fingir
 * catalogo fechado. A fonte real e o videoclipe OFICIAL
 * que o app ja detecta (canal do artista/VEVO, titulo
 * oficial): trecho curto em loop mudo sobre a capa,
 * audio da musica intacto. Sem clipe oficial, efeito
 * local da capa (CoverAnimCore) e o fallback honesto.
 */
final class CanvasCore {
    private CanvasCore() {}

    static final String REAL = "canvas";
    static final String EFFECT = "efeito";
    static final long LOOP_MS = 8000;

    /** Canvas so com clipe oficial conhecido, nivel cheio
     *  de animacao, tocando, player aberto e sem modo
     *  videoclipe (la o video ja e a tela). */
    static boolean mayPlay(boolean hasOfficialClip,
            int coverLevel, boolean playing,
            boolean playerOpen, boolean clipActive,
            boolean weakNet, boolean metered) {
        return hasOfficialClip && playerOpen && playing
            && !clipActive && !weakNet && !metered
            && coverLevel == CoverAnimCore.LEVEL_FULL;
    }

    static String mode(boolean canvasOnScreen) {
        return canvasOnScreen ? REAL : EFFECT;
    }

    /** Selo honesto na tela: pessoa sabe o que esta vendo. */
    static String badge(boolean canvasOnScreen) {
        return canvasOnScreen ? "Canvas" : "Efeito na capa";
    }

    /** Janela do loop: pula intro, mira o miolo da faixa
     *  (refrao costuma morar ali), 8s como o Canvas do
     *  Spotify. Faixa curta/zero: comeca em 20s. */
    static long loopStartMs(long durationMs) {
        if (durationMs <= 40000) return 0;
        long at = Math.round(durationMs * 0.32);
        long max = durationMs - LOOP_MS - 5000;
        return Math.max(15000, Math.min(at, Math.max(15000, max)));
    }

    static long loopEndMs(long durationMs) {
        long start = loopStartMs(durationMs);
        if (durationMs > 0 && start + LOOP_MS > durationMs)
            return durationMs;
        return start + LOOP_MS;
    }
}
