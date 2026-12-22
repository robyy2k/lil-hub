package com.lilgoat.jammifytv;

/**
 * Logica pura das legendas avancadas, sem Android: opcoes de
 * tamanho, cor do texto, fundo/opacidade e posicao vertical,
 * com padrao seguro e clamp de qualquer valor guardado
 * (sync/backup de outra versao nao quebra o player).
 *
 * O estilo vale por perfil (chaves sub_*_<profileId> nas
 * preferencias da identidade ativa): trocar de perfil troca a
 * legenda junto, convidado e outra conta nao herdam. Valor
 * antigo global (sub_size etc.) so serve de ponto de partida
 * na primeira leitura do perfil; a primeira mudanca grava na
 * chave do perfil.
 */
final class SubtitleStyleCore {
    private SubtitleStyleCore() {}

    // Tamanhos (sp logico do player, como ja era).
    static final float[] SIZES = {18f, 21f, 24f, 28f, 32f};
    static final String[] SIZE_NAMES = {"Pequena", "Média",
        "Grande", "Muito grande", "Enorme"};
    static final float DEFAULT_SIZE = 24f;

    // Cores do texto: branca padrao, alternativas legiveis.
    static final int[] COLORS = {0xFFFFFFFF, 0xFFFFFF00,
        0xFF7DE8FF, 0xFFB6FF9E, 0xFFFFD1A8};
    static final String[] COLOR_NAMES = {"Branca", "Amarela",
        "Ciano claro", "Verde claro", "Laranja claro"};
    static final int DEFAULT_COLOR = 0xFFFFFFFF;

    // Fundo/opacidade: 0 sem fundo, 1 leve, 2 translucido,
    // 3 caixa escura. Valores antigos (1=caixa, 2=sombra)
    // continuam caindo num fundo legivel pelo clamp de nome.
    static final int[] BG_ALPHA = {0x00, 0x40, 0x80, 0xCC};
    static final String[] BG_NAMES = {"Sem fundo",
        "Fundo bem leve", "Fundo translúcido", "Caixa escura"};
    static final int DEFAULT_BG = 0;

    // Posicao vertical: 0 embaixo, 1 meio-baixo, 2 alto.
    static final String[] POS_NAMES = {"Embaixo", "Meio",
        "Topo"};
    static final int DEFAULT_POS = 0;
    static final long DEFAULT_OFFSET_MS = 0;

    static float clampSize(float size) {
        float best = DEFAULT_SIZE;
        float bestDiff = Float.MAX_VALUE;
        for (float s : SIZES) {
            float d = Math.abs(s - size);
            if (d < bestDiff) { bestDiff = d; best = s; }
        }
        return best;
    }

    static int sizeIndex(float size) {
        float c = clampSize(size);
        for (int i = 0; i < SIZES.length; i++)
            if (SIZES[i] == c) return i;
        return 2;
    }

    static int clampColor(int color) {
        for (int c : COLORS) if (c == color) return c;
        // Amarelo antigo do player (0xFFFFEB3B) vira o amarelo
        // da paleta em vez de cair pra branca sem aviso.
        if (color == 0xFFFFEB3B) return COLORS[1];
        return DEFAULT_COLOR;
    }

    static int colorIndex(int color) {
        int c = clampColor(color);
        for (int i = 0; i < COLORS.length; i++)
            if (COLORS[i] == c) return i;
        return 0;
    }

    static int clampBg(int bg) {
        return bg < 0 || bg >= BG_ALPHA.length ? DEFAULT_BG : bg;
    }

    static int bgAlpha(int bg) { return BG_ALPHA[clampBg(bg)]; }

    static int clampPos(int pos) {
        return pos < 0 || pos >= POS_NAMES.length
            ? DEFAULT_POS : pos;
    }

    static long clampOffset(long offsetMs) {
        if (offsetMs < -10000) return -10000;
        if (offsetMs > 10000) return 10000;
        return offsetMs;
    }

    /** Proximo valor do ciclo (OK/toque na linha). */
    static int nextIndex(int current, int count) {
        if (count <= 0) return 0;
        int c = current < 0 || current >= count ? 0 : current;
        return (c + 1) % count;
    }
}
