package com.lilgoat.jammifytv;

/**
 * Geometria unica dos icones desenhados (grade 24x24), logica
 * pura sem Android pra rodar em harness.
 *
 * Regra que faltava: o Canvas ja e escalado pela grade
 * (c.scale(u, u), u = caixa/24) e a escala do Canvas tambem
 * multiplica a largura do traco. Entao strokeWidth se escreve
 * EM UNIDADES DA GRADE (1.8), nunca multiplicado por u nem
 * pela densidade: 1.65*u com scale(u) virava 1.65*u*u px no
 * aparelho -- em tela ~450dpi (density 2.8125) o icone de
 * 48dp tinha traco de ~33px em vez de ~8px e estourava.
 * Densidade entra uma vez so, no tamanho da caixa em px
 * (quem mede a View); aqui dentro so existe a grade.
 */
final class IconGeometry {
    private IconGeometry() {}

    static final float VIEWBOX = 24f;
    // Traco unico na grade, faixa 1.75-2.0.
    static final float STROKE = 1.8f;
    // Caixa de desenho comum dos icones de player que andam
    // lado a lado (shuffle/repeat/infinito/fila/aparelhos):
    // mesmo retangulo pra nenhum parecer maior que o vizinho.
    static final float BOX_LEFT = 3.4f, BOX_RIGHT = 20.6f;
    static final float BOX_TOP = 5.2f, BOX_BOTTOM = 18.8f;

    // Escala grade -> px da caixa desenhada.
    static float unit(float boxPx) { return boxPx / VIEWBOX; }
    // Traco final em px do aparelho pra uma caixa de boxPx:
    // linear na caixa (e portanto linear na densidade), nunca
    // quadratico.
    static float strokePx(float boxPx) {
        return STROKE * unit(boxPx);
    }
    // Caixa desenhada dentro da celula da View (respiro fixo).
    static float boxPx(float cellPx) { return cellPx * 0.80f; }
}
