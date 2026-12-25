package com.lilgoat.jammifytv;

/**
 * Logica pura da reformulacao visual dos Ajustes (referencias
 * aprovadas 21/12/2026), sem Android pra rodar em harness:
 * paleta solida, agrupamento real das fontes de TV, tipo/pill
 * de cada fonte, geometria da previa de legenda e checagem de
 * sobreposicao de retangulos das linhas.
 *
 * So apresentacao: nenhum dado ficticio das previas entra aqui
 * (contagens/GB/status vem sempre do estado real no
 * MainActivity) e nenhum toggle novo nasce daqui. O tema
 * infantil continua com precedencia: quem monta a tela troca
 * esta paleta pela infantil quando o perfil kids esta ativo.
 */
final class SettingsStyleCore {
    private SettingsStyleCore() {}

    // Paleta fiel das referencias (fundo solido, sem blur).
    static final int BG = 0xFF111018;
    static final int CARD = 0xFF1B1926;
    static final int CARD2 = 0xFF242134;
    static final int CHIP = 0xFF2A2438;
    static final int BORDER = 0xFF2E2A3F;
    static final int ACCENT = 0xFF8B5CF6;
    static final int ACCENT_LIGHT = 0xFFC4B5FD;
    static final int TXT = 0xFFFFFFFF;
    static final int MUT = 0xFFA8A3B8;
    static final int SWITCH_OFF = 0xFF3A3648;
    static final float CARD_RADIUS = 18f;
    static final float GROUP_RADIUS = 20f;

    // Grupos das fontes de TV ao vivo, na ordem da referencia.
    static final int TV_GROUP_OFFICIAL = 0;
    static final int TV_GROUP_PUBLIC = 1;
    static final int TV_GROUP_CURATED = 2;
    static final String[] TV_GROUP_NAMES = {
        "CANAIS OFICIAIS & FAST",
        "LISTAS PÚBLICAS & COMUNIDADE",
        "CANAIS CURADOS & EXTRAS"};

    /** Grupo de uma fonte real (chave de tvSourceDefs). */
    static int tvGroup(String key) {
        if (key == null) return TV_GROUP_CURATED;
        if (key.equals("tv_src_samsung")
                || key.equals("tv_src_pluto")
                || key.equals("tv_src_lgbr")
                || key.equals("tv_src_fast"))
            return TV_GROUP_OFFICIAL;
        if (key.equals("tv_src_br") || key.equals("tv_src_por")
                || key.equals("tv_src_pt"))
            return TV_GROUP_PUBLIC;
        // Mais canais, categorias mundiais e addon de TV.
        return TV_GROUP_CURATED;
    }

    /** Pill de tipo da fonte, pelo que ela realmente e. */
    static String tvTypePill(String key) {
        if (key == null) return "Fonte";
        if (key.equals("tv_src_samsung")
                || key.equals("tv_src_pluto")
                || key.equals("tv_src_lgbr")
                || key.equals("tv_src_fast"))
            return "FAST";
        if (key.equals("tv_src_br") || key.equals("tv_src_por")
                || key.equals("tv_src_pt"))
            return "Público";
        if (key.equals("tv_src_mais")) return "Curado";
        if (key.equals("tv_src_cats")) return "Mundial";
        if (key.equals("tv_src_usa") || key.equals("tv_src_zintv")) return "Addon";
        return "Fonte";
    }

    /** Valor de linha que deve virar interruptor visual. */
    static boolean isToggleValue(String value) {
        if (value == null) return false;
        String v = value.trim();
        return v.equals("Ligado") || v.equals("Desligado")
            || v.equals("Ligada") || v.equals("Desligada")
            || v.equals("Ligadas") || v.equals("Desligadas");
    }

    static boolean toggleOn(String value) {
        if (value == null) return false;
        String v = value.trim();
        return v.equals("Ligado") || v.equals("Ligada")
            || v.equals("Ligadas");
    }

    // Previa de legenda: fracao vertical do centro da frase
    // para cada posicao real (0 embaixo, 1 meio, 2 topo).
    // Sempre dentro da previa com respiro das bordas.
    static float subtitlePreviewCenterY(int pos) {
        int p = SubtitleStyleCore.clampPos(pos);
        return p == 2 ? 0.18f : p == 1 ? 0.52f : 0.84f;
    }

    // Escala do texto da previa a partir do tamanho real do
    // perfil (18..32): cresce com o ajuste, sem estourar.
    static float subtitlePreviewScale(float size) {
        float s = SubtitleStyleCore.clampSize(size);
        return 0.75f + (s - 18f) / 14f * 0.55f;
    }

    // Sincronia: passo de 0,5s dentro da faixa que ja existia
    // (-3s..+3s na tela; o player ajusta fino alem disso).
    static long subtitleOffsetStep(long current, long delta) {
        long v = current + delta;
        if (v < -3000) v = -3000;
        if (v > 3000) v = 3000;
        return v;
    }

    static String subtitleOffsetLabel(long offsetMs) {
        if (offsetMs == 0) return "0,0s";
        double sec = offsetMs / 1000.0;
        String s = String.format(java.util.Locale.ROOT,
            "%.1f", Math.abs(sec)).replace('.', ',');
        return (offsetMs > 0 ? "+" : "-") + s + "s";
    }

    // Geometria das linhas (unidades de desenho): chip de
    // icone, textos com peso e area da direita nunca se
    // sobrepoem porque a coluna de texto recebe o que sobra.
    static final float ROW_PAD_X = 22f;
    static final float ICON_CHIP = 72f;
    static final float TEXT_GAP = 18f;
    static final float RIGHT_GAP = 16f;
    static final float SWITCH_W = 96f;
    static final float SWITCH_H = 54f;
    static final float MIN_TEXT_W = 180f;

    /** Largura que sobra pra titulo/subtitulo numa linha. */
    static float rowTextWidth(float rowWidth, float rightWidth) {
        float w = rowWidth - ROW_PAD_X * 2 - ICON_CHIP
            - TEXT_GAP - RIGHT_GAP - rightWidth;
        return Math.max(0f, w);
    }

    /** Retangulos [x,y,w,h] se sobrepoem de verdade? */
    static boolean rectsOverlap(float[] a, float[] b) {
        if (a == null || b == null) return false;
        return a[0] < b[0] + b[2] && b[0] < a[0] + a[2]
            && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    }

    // Player: modos 0..3 internos, 4..8 externos (existente).
    static boolean playerInternal(int mode) {
        return mode >= 0 && mode <= 3;
    }

    static int nextInternalMode(int mode) {
        return playerInternal(mode) ? (mode + 1) % 4 : 0;
    }

    static int nextExternalMode(int mode) {
        return mode >= 4 && mode <= 8
            ? 4 + (mode - 4 + 1) % 5 : 4;
    }
}
