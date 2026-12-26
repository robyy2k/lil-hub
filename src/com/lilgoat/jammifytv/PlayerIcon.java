package com.lilgoat.jammifytv;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.Gravity;
import android.view.View;
import android.widget.TextView;

/**
 * Icones proprios desenhados de verdade (vetor em Canvas), no
 * lugar dos emotes: todos na mesma grade 24x24, mesmo traco
 * (IconGeometry.STROKE, em unidades da grade), pontas
 * arredondadas, respiro interno grande e mesma cor --
 * linguagem de SF Symbols/Lucide, nitidos do tamanho pequeno
 * do menu ao grande do player. Detalhe interno so entra se
 * sobreviver ao tamanho pequeno.
 *
 * O Canvas e escalado pela grade (c.scale(u, u)) e essa escala
 * tambem multiplica o traco: strokeWidth vai em unidades da
 * grade, sem multiplicar por u nem pela densidade (era
 * 1.65*u com scale(u) = traco quadratico, estourado em tela
 * ~450dpi). Densidade entra uma vez so, no tamanho da View.
 */
public class PlayerIcon extends View {
    private String kind;
    private int color;
    private boolean barsPlaying = false;
    private float barsPhase = 0f;
    public void setBarsPlaying(boolean playing) {
        if (barsPlaying == playing) return;
        barsPlaying = playing;
        invalidate();
    }
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);

    public PlayerIcon(Context ctx, String kind, int color) {
        super(ctx);
        this.kind = kind;
        this.color = color;
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        fill.setStyle(Paint.Style.FILL);
    }

    public void setKind(String kind) {
        if (!kind.equals(this.kind)) { this.kind = kind; invalidate(); }
    }
    public String getKind() { return kind; }
    public void setColor(int color) {
        if (this.color == color) return;
        this.color = color; invalidate();
    }

    // Sem isto, wrap_content herdava o tamanho maximo do pai
    // (View.getDefaultSize em AT_MOST) e o icone virava uma
    // mancha gigante no card, empurrando nome/descricao pra fora.
    @Override protected void onMeasure(int wSpec, int hSpec) {
        int def = Math.round(28 * getResources()
            .getDisplayMetrics().density);
        setMeasuredDimension(resolveSize(def, wSpec),
            resolveSize(def, hSpec));
    }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        float size = Math.min(getWidth(), getHeight());
        if (size <= 0) return;
        // Icone ocupa 80% da celula, centrado; grade 24x24.
        float box = IconGeometry.boxPx(size);
        float ox = (getWidth() - box) / 2f;
        float oy = (getHeight() - box) / 2f;
        float u = IconGeometry.unit(box);
        // Reset explicito a cada desenho: nenhum estado de
        // Paint (estilo/cap/join/alpha) vaza de um icone pro
        // outro nem de um frame pro seguinte.
        stroke.reset();
        stroke.setFlags(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        stroke.setColor(color);
        stroke.setStrokeWidth(IconGeometry.STROKE);
        fill.reset();
        fill.setFlags(Paint.ANTI_ALIAS_FLAG);
        fill.setStyle(Paint.Style.FILL);
        fill.setColor(color);
        c.save();
        c.translate(ox, oy);
        c.scale(u, u);

        if ("audio".equals(kind)) {           // fone de ouvido
            c.drawArc(new RectF(4.6f, 3.8f, 19.4f, 18.6f),
                180, 180, false, stroke);
            c.drawRoundRect(new RectF(3.2f, 13.2f, 6.6f, 19.6f),
                1.7f, 1.7f, stroke);
            c.drawRoundRect(new RectF(17.4f, 13.2f, 20.8f, 19.6f),
                1.7f, 1.7f, stroke);
        } else if ("subs".equals(kind)) {     // legenda: caixa + 2 linhas
            c.drawRoundRect(new RectF(3.2f, 5.4f, 20.8f, 18.6f),
                3, 3, stroke);
            line(c, 6.6f, 10.6f, 17.4f, 10.6f);
            line(c, 6.6f, 14.6f, 13.4f, 14.6f);
        } else if ("speed".equals(kind)) {    // relogio
            c.drawCircle(12, 12, 8.5f, stroke);
            line(c, 12, 12, 12, 7.5f);
            line(c, 12, 12, 15.5f, 14);
        } else if ("rew".equals(kind)) {      // voltar 10s: <<
            chevron(c, 5, -1);
            chevron(c, 12, -1);
        } else if ("fwd".equals(kind)) {      // avancar 10s: >>
            chevron(c, 12, 1);
            chevron(c, 19, 1);
        } else if ("next".equals(kind)) {     // proximo: triangulo + barra
            triangle(c, 6, 5.5f, 15.5f, 12, 6, 18.5f);
            line(c, 18.5f, 5.5f, 18.5f, 18.5f);
        } else if ("prev".equals(kind)) {
            triangle(c, 18, 5.5f, 8.5f, 12, 18, 18.5f);
            line(c, 5.5f, 5.5f, 5.5f, 18.5f);
        } else if ("sources".equals(kind)) {  // camadas
            Path p = new Path();
            p.moveTo(12, 3.8f); p.lineTo(20.5f, 8.6f);
            p.lineTo(12, 13.4f); p.lineTo(3.5f, 8.6f); p.close();
            c.drawPath(p, stroke);
            poly(c, 4.5f, 15.5f, 12, 19.8f, 19.5f, 15.5f);
        } else if ("aspect".equals(kind)) {   // proporcao 16:9
            c.drawRoundRect(new RectF(3, 6, 21, 18), 2.5f, 2.5f, stroke);
            line(c, 7.5f, 18, 7.5f, 13.5f);
            line(c, 16.5f, 6, 16.5f, 10.5f);
        } else if ("fullscreen".equals(kind)) { // cantos
            poly(c, 4, 9, 4, 4, 9, 4);
            poly(c, 15, 4, 20, 4, 20, 9);
            poly(c, 20, 15, 20, 20, 15, 20);
            poly(c, 9, 20, 4, 20, 4, 15);
        } else if ("hide".equals(kind)) {     // ocultar: seta pra baixo
            poly(c, 5, 9, 12, 16, 19, 9);
        } else if ("play".equals(kind)) {
            triangle(c, 8, 5, 19.5f, 12, 8, 19);
        } else if ("pause".equals(kind)) {
            c.drawRoundRect(new RectF(6.5f, 5, 10, 19), 1.4f, 1.4f, fill);
            c.drawRoundRect(new RectF(14, 5, 17.5f, 19), 1.4f, 1.4f, fill);
        } else if ("lock".equals(kind) || "unlock".equals(kind)) {
            if ("lock".equals(kind)) {
                c.drawArc(new RectF(8, 3.5f, 16, 12.5f), 180, 180, false, stroke);
                line(c, 8, 8, 8, 11);
                line(c, 16, 8, 16, 11);
            } else {
                // Arco aberto do lado direito = destravado.
                c.drawArc(new RectF(8, 3.5f, 16, 12.5f), 180, 150, false, stroke);
                line(c, 8, 8, 8, 11);
            }
            c.drawRoundRect(new RectF(5.5f, 10.5f, 18.5f, 20.5f), 2.5f, 2.5f, stroke);
            c.drawCircle(12, 15.5f, 1.5f, fill);
        } else if ("back".equals(kind)) {
            poly(c, 15, 5, 8, 12, 15, 19);
        } else if ("lyrics".equals(kind)) {
            // Letra = aspas grandes + linhas de texto.
            // Linhas sozinhas confundiam com o icone de
            // fila (lista + play) nos prints de 25/12
            // 22:04; aspas leem "letra" ate no tamanho
            // pequeno do dock, sem parecer microfone.
            for (float qx : new float[]{7.2f, 15.2f}) {
                c.drawCircle(qx, 6.8f, 2.9f, fill);
                Path tail = new Path();
                tail.moveTo(qx - 2.7f, 8.2f);
                tail.lineTo(qx + 2.7f, 8.2f);
                tail.lineTo(qx - 1.6f, 12.4f);
                tail.close();
                c.drawPath(tail, fill);
            }
            line(c, 4, 16.2f, 20, 16.2f);
            line(c, 4, 20.4f, 14.5f, 20.4f);
        } else if ("lyricsBubble".equals(kind)) { // balao de fala (referencia)
            Path bp = new Path();
            bp.moveTo(7, 4.5f); bp.lineTo(17, 4.5f);
            bp.cubicTo(19.5f, 4.5f, 20.5f, 6.2f, 20.5f, 8.5f);
            bp.lineTo(20.5f, 13.5f);
            bp.cubicTo(20.5f, 15.8f, 19.5f, 17.5f, 17, 17.5f);
            bp.lineTo(10.5f, 17.5f); bp.lineTo(6, 20.5f);
            bp.lineTo(6.8f, 16.2f);
            bp.cubicTo(4.6f, 15.4f, 3.5f, 14.2f, 3.5f, 12.5f);
            bp.lineTo(3.5f, 8.5f);
            bp.cubicTo(3.5f, 6.2f, 4.5f, 4.5f, 7, 4.5f);
            bp.close();
            c.drawPath(bp, stroke);
            line(c, 7.5f, 9.2f, 16.5f, 9.2f);
            line(c, 7.5f, 12.8f, 13.5f, 12.8f);
        } else if ("eq".equals(kind)) {       // ajustes: 3 sliders
            line(c, 4, 7, 20, 7); line(c, 4, 12, 20, 12);
            line(c, 4, 17, 20, 17);
            c.drawCircle(15, 7, 2.1f, fill);
            c.drawCircle(8.5f, 12, 2.1f, fill);
            c.drawCircle(13, 17, 2.1f, fill);
        } else if ("moon".equals(kind)) {     // dormir: lua crescente
            Path p = new Path();
            p.moveTo(19.5f, 15.5f);
            p.cubicTo(16, 19, 11, 20.5f, 7.5f, 18);
            p.cubicTo(4, 15.5f, 3.5f, 10, 6, 6.5f);
            p.cubicTo(7.5f, 4.5f, 10, 3.5f, 12.5f, 3.5f);
            p.cubicTo(9.5f, 6, 8.5f, 10, 10.5f, 13);
            p.cubicTo(12.5f, 16, 16, 16.5f, 19.5f, 15.5f);
            p.close();
            c.drawPath(p, stroke);
        } else if ("close".equals(kind)) {    // fechar: X no mesmo traco
            line(c, 6, 6, 18, 18);
            line(c, 18, 6, 6, 18);
        } else if ("clip".equals(kind)) {     // videoclipe: tela 16:9 + play + nota
            c.drawRoundRect(new RectF(2.8f, 5.2f, 21.2f, 18.8f),
                3, 3, stroke);
            triangle(c, 10.2f, 8.6f, 16.2f, 12, 10.2f, 15.4f);
            line(c, 7.2f, 21.2f, 16.8f, 21.2f);
        } else if ("pip".equals(kind)) {      // miniatura: tela + janelinha
            c.drawRoundRect(new RectF(3, 5, 21, 19), 2.5f, 2.5f, stroke);
            c.drawRoundRect(new RectF(12.5f, 12, 18.5f, 16.5f), 1.2f, 1.2f, fill);
        } else if ("bars".equals(kind)) {
            // Indicador de tocando: 4 barrinhas, animacao barata
            // (120ms) so enquanto toca e esta na tela.
            float[] base = {0.45f, 0.85f, 0.6f, 1f};
            for (int i = 0; i < 4; i++) {
                float h = barsPlaying
                    ? 4f + 11f * (0.5f + 0.5f * (float) Math.sin(
                        barsPhase + i * 1.35f)) * base[i] + 3f
                    : 5f + 6f * base[i];
                float x = 5f + i * 4.6f;
                c.drawRoundRect(new RectF(x, 19f - h, x + 2.6f, 19f),
                    1.3f, 1.3f, fill);
            }
            if (barsPlaying && isShown()) {
                barsPhase += 0.55f;
                postInvalidateDelayed(120L);
            }
        } else if ("menu".equals(kind) || "dotsH".equals(kind)) {
            c.drawCircle(5, 12, 1.8f, fill);
            c.drawCircle(12, 12, 1.8f, fill);
            c.drawCircle(19, 12, 1.8f, fill);
        } else if ("dotsV".equals(kind)) {
            c.drawCircle(12, 5, 1.8f, fill);
            c.drawCircle(12, 12, 1.8f, fill);
            c.drawCircle(12, 19, 1.8f, fill);
        } else if ("heart".equals(kind) || "heartFill".equals(kind)) {
            Path p = new Path();
            p.moveTo(12, 20.2f);
            p.cubicTo(5.2f, 15.8f, 3.2f, 12.4f, 3.2f, 8.9f);
            p.cubicTo(3.2f, 5.8f, 5.5f, 3.8f, 8.2f, 3.8f);
            p.cubicTo(9.8f, 3.8f, 11.2f, 4.7f, 12, 6.1f);
            p.cubicTo(12.8f, 4.7f, 14.2f, 3.8f, 15.8f, 3.8f);
            p.cubicTo(18.5f, 3.8f, 20.8f, 5.8f, 20.8f, 8.9f);
            p.cubicTo(20.8f, 12.4f, 18.8f, 15.8f, 12, 20.2f);
            p.close();
            c.drawPath(p, "heartFill".equals(kind) ? fill : stroke);
        } else if ("shuffle".equals(kind)) {
            // Caixa comum BOX_*: 3.4..20.6 x 5.2..18.8.
            Path a = new Path();
            a.moveTo(3.4f, 7.2f);
            a.cubicTo(8, 7.2f, 10, 16.8f, 14.6f, 16.8f);
            a.lineTo(18.8f, 16.8f);
            c.drawPath(a, stroke);
            poly(c, 17.8f, 14.8f, 20.6f, 16.8f, 17.8f, 18.8f);
            Path b = new Path();
            b.moveTo(3.4f, 16.8f);
            b.cubicTo(7, 16.8f, 8.6f, 11, 11, 8.6f);
            c.drawPath(b, stroke);
            Path d = new Path();
            d.moveTo(13.4f, 7.2f); d.lineTo(18.8f, 7.2f);
            c.drawPath(d, stroke);
            poly(c, 17.8f, 5.2f, 20.6f, 7.2f, 17.8f, 9.2f);
        } else if ("repeat".equals(kind)) {
            Path a = new Path();
            a.moveTo(7, 5.2f); a.lineTo(15.6f, 5.2f);
            a.cubicTo(17.2f, 5.2f, 18.4f, 6.4f, 18.4f, 8);
            a.lineTo(18.4f, 11);
            c.drawPath(a, stroke);
            poly(c, 16, 8.8f, 18.4f, 11.2f, 20.6f, 8.8f);
            Path b = new Path();
            b.moveTo(17, 18.8f); b.lineTo(8.4f, 18.8f);
            b.cubicTo(6.8f, 18.8f, 5.6f, 17.6f, 5.6f, 16);
            b.lineTo(5.6f, 13);
            c.drawPath(b, stroke);
            poly(c, 8, 15.2f, 5.6f, 12.8f, 3.4f, 15.2f);
        } else if ("infinity".equals(kind)) {
            Path p = new Path();
            p.moveTo(12, 12);
            p.cubicTo(9.8f, 8.4f, 7.6f, 5.2f, 5.6f, 5.2f);
            p.cubicTo(4.2f, 5.2f, 3.4f, 8.2f, 3.4f, 12);
            p.cubicTo(3.4f, 15.8f, 4.2f, 18.8f, 5.6f, 18.8f);
            p.cubicTo(7.6f, 18.8f, 9.8f, 15.6f, 12, 12);
            p.cubicTo(14.2f, 8.4f, 16.4f, 5.2f, 18.4f, 5.2f);
            p.cubicTo(19.8f, 5.2f, 20.6f, 8.2f, 20.6f, 12);
            p.cubicTo(20.6f, 15.8f, 19.8f, 18.8f, 18.4f, 18.8f);
            p.cubicTo(16.4f, 18.8f, 14.2f, 15.6f, 12, 12);
            c.drawPath(p, stroke);
        } else if ("queue".equals(kind)) {    // playlist: lista+play
            line(c, 3.4f, 5.2f, 14.2f, 5.2f);
            line(c, 3.4f, 9.8f, 14.2f, 9.8f);
            line(c, 3.4f, 14.4f, 10.6f, 14.4f);
            triangle(c, 14.6f, 12.4f, 20.6f, 15.6f, 14.6f, 18.8f);
        } else if ("note".equals(kind)) {
            Path p = new Path();
            p.moveTo(9.6f, 17.6f); p.lineTo(9.6f, 5.2f);
            p.cubicTo(12.4f, 6.6f, 15.4f, 7.2f, 18.2f, 7.2f);
            p.lineTo(18.2f, 15.2f);
            c.drawPath(p, stroke);
            c.drawOval(new RectF(4.6f, 15.6f, 10.2f, 19.8f), fill);
            c.drawOval(new RectF(13.2f, 13.2f, 18.8f, 17.4f), fill);
        } else if ("wave".equals(kind)) {
            Path p = new Path();
            p.moveTo(2.5f, 12);
            p.cubicTo(5, 7.5f, 7, 7.5f, 9.5f, 12);
            p.cubicTo(12, 16.5f, 14, 16.5f, 16.5f, 12);
            p.cubicTo(18.3f, 8.8f, 19.8f, 8.8f, 21.5f, 12);
            c.drawPath(p, stroke);
        } else if ("chevronRight".equals(kind)) {
            poly(c, 9, 5, 16, 12, 9, 19);
        } else if ("download".equals(kind)) {
            line(c, 12, 3.5f, 12, 15.5f);
            poly(c, 7, 11, 12, 16, 17, 11);
            Path p = new Path();
            p.moveTo(4.5f, 17.5f); p.lineTo(4.5f, 20.5f);
            p.lineTo(19.5f, 20.5f); p.lineTo(19.5f, 17.5f);
            c.drawPath(p, stroke);
        } else if ("plus".equals(kind)) {
            line(c, 12, 5, 12, 19);
            line(c, 5, 12, 19, 12);
        } else if ("radio".equals(kind)) {
            c.drawCircle(12, 12, 2.2f, fill);
            c.drawArc(new RectF(6.5f, 6.5f, 17.5f, 17.5f), -55, 110, false, stroke);
            c.drawArc(new RectF(6.5f, 6.5f, 17.5f, 17.5f), 125, 110, false, stroke);
            c.drawArc(new RectF(3.5f, 3.5f, 20.5f, 20.5f), -55, 110, false, stroke);
            c.drawArc(new RectF(3.5f, 3.5f, 20.5f, 20.5f), 125, 110, false, stroke);
        } else if ("disc".equals(kind)) {
            c.drawCircle(12, 12, 8.5f, stroke);
            c.drawCircle(12, 12, 3.2f, stroke);
            c.drawCircle(12, 12, 1.1f, fill);
        } else if ("user".equals(kind)) {
            c.drawCircle(12, 8, 3.6f, stroke);
            Path p = new Path();
            p.moveTo(4.8f, 20.2f);
            p.cubicTo(5.6f, 16.6f, 8.4f, 14.8f, 12, 14.8f);
            p.cubicTo(15.6f, 14.8f, 18.4f, 16.6f, 19.2f, 20.2f);
            c.drawPath(p, stroke);
        } else if ("share".equals(kind)) {
            line(c, 12, 15.5f, 12, 4);
            poly(c, 7.5f, 8, 12, 3.5f, 16.5f, 8);
            Path p = new Path();
            p.moveTo(5.5f, 12.5f); p.lineTo(5.5f, 20f);
            p.lineTo(18.5f, 20f); p.lineTo(18.5f, 12.5f);
            c.drawPath(p, stroke);

        } else if ("search".equals(kind)) {
            c.drawCircle(10.8f, 10.8f, 6.4f, stroke);
            line(c, 15.6f, 15.6f, 20.4f, 20.4f);
        } else if ("home".equals(kind)) {
            Path p = new Path();
            p.moveTo(4.2f, 10.8f); p.lineTo(12, 3.8f);
            p.lineTo(19.8f, 10.8f);
            p.moveTo(6.4f, 9.4f); p.lineTo(6.4f, 19.8f);
            p.lineTo(17.6f, 19.8f); p.lineTo(17.6f, 9.4f);
            c.drawPath(p, stroke);
            Path d = new Path();
            d.moveTo(10.1f, 19.8f); d.lineTo(10.1f, 15);
            d.lineTo(13.9f, 15); d.lineTo(13.9f, 19.8f);
            c.drawPath(d, stroke);
        } else if ("film".equals(kind)) {
            c.drawRoundRect(new RectF(3.8f, 4.2f, 20.2f, 19.8f),
                2.6f, 2.6f, stroke);
            line(c, 8.2f, 4.2f, 8.2f, 19.8f);
            line(c, 15.8f, 4.2f, 15.8f, 19.8f);
        } else if ("tv".equals(kind)) {
            c.drawRoundRect(new RectF(3.2f, 5.6f, 20.8f, 17.6f),
                2.8f, 2.8f, stroke);
            line(c, 12, 17.6f, 12, 20.4f);
            line(c, 8.2f, 20.4f, 15.8f, 20.4f);
        } else if ("gear".equals(kind)) {
            // Engrenagem de verdade: 8 dentes largos + furo central.
            Path g = new Path();
            for (int i = 0; i < 6; i++) {
                double a = i * Math.PI / 3 - Math.PI / 2;
                double[] angs = {a - 0.34, a - 0.17, a + 0.17, a + 0.34};
                float[] rads = {6.8f, 9.4f, 9.4f, 6.8f};
                for (int j = 0; j < 4; j++) {
                    float x = 12 + (float) (Math.cos(angs[j]) * rads[j]);
                    float y = 12 + (float) (Math.sin(angs[j]) * rads[j]);
                    if (i == 0 && j == 0) g.moveTo(x, y);
                    else g.lineTo(x, y);
                }
            }
            g.close();
            c.drawPath(g, stroke);
            c.drawCircle(12, 12, 3.1f, stroke);
        } else if ("check".equals(kind)) {
            poly(c, 4.5f, 12.5f, 9.5f, 17.5f, 19.5f, 6.5f);
        } else if ("star".equals(kind) || "starFill".equals(kind)) {
            Path p = new Path();
            for (int i = 0; i < 10; i++) {
                double a = -Math.PI / 2 + i * Math.PI / 5;
                float r = i % 2 == 0 ? 9f : 3.8f;
                float x = 12 + (float) (Math.cos(a) * r);
                float y = 12 + (float) (Math.sin(a) * r);
                if (i == 0) p.moveTo(x, y); else p.lineTo(x, y);
            }
            p.close();
            c.drawPath(p, "starFill".equals(kind) ? fill : stroke);
        } else if ("bell".equals(kind)) {
            Path p = new Path();
            p.moveTo(6, 18); p.cubicTo(7.5f, 16, 8, 14, 8, 10.5f);
            p.cubicTo(8, 6.8f, 9.8f, 4.5f, 12, 4.5f);
            p.cubicTo(14.2f, 4.5f, 16, 6.8f, 16, 10.5f);
            p.cubicTo(16, 14, 16.5f, 16, 18, 18); p.close();
            c.drawPath(p, stroke);
            c.drawArc(new RectF(9.5f, 17.5f, 14.5f, 22), 0, 180, false, stroke);
        } else if ("info".equals(kind)) {
            c.drawCircle(12, 12, 8.8f, stroke);
            c.drawCircle(12, 7.8f, 1.4f, fill);
            line(c, 12, 11, 12, 16.8f);
        } else if ("save".equals(kind)) {
            Path p = new Path();
            p.moveTo(5, 3.8f); p.lineTo(15.8f, 3.8f);
            p.lineTo(19.4f, 7.4f); p.lineTo(19.4f, 20.2f);
            p.lineTo(5, 20.2f); p.close();
            c.drawPath(p, stroke);
            c.drawRoundRect(new RectF(8.2f, 3.8f, 15.4f, 9.2f),
                1, 1, stroke);
            line(c, 8.2f, 15.4f, 16.2f, 15.4f);
        } else if ("key".equals(kind)) {
            c.drawCircle(7.6f, 16, 4.6f, stroke);
            line(c, 11.2f, 12.4f, 19.8f, 3.8f);
            line(c, 16.4f, 7.2f, 19.6f, 10.4f);
        } else if ("puzzle".equals(kind)) {   // addons: peca de quebra-cabeca
            Path p = new Path();
            p.moveTo(9.5f, 4.2f);
            p.cubicTo(9.5f, 6.4f, 10.6f, 7.4f, 12, 7.4f);
            p.cubicTo(13.4f, 7.4f, 14.5f, 6.4f, 14.5f, 4.2f);
            p.lineTo(19.8f, 4.2f); p.lineTo(19.8f, 9.5f);
            p.cubicTo(17.6f, 9.5f, 16.6f, 10.6f, 16.6f, 12);
            p.cubicTo(16.6f, 13.4f, 17.6f, 14.5f, 19.8f, 14.5f);
            p.lineTo(19.8f, 19.8f); p.lineTo(4.2f, 19.8f);
            p.lineTo(4.2f, 4.2f); p.close();
            c.drawPath(p, stroke);
        } else if ("history".equals(kind)) {
            c.drawArc(new RectF(4, 4.5f, 20, 20.5f), 55, 290, false, stroke);
            poly(c, 3.8f, 8.5f, 4.2f, 4.2f, 8.4f, 5.2f);
            line(c, 12, 8, 12, 12.5f); line(c, 12, 12.5f, 15.5f, 14.5f);
        } else if ("people".equals(kind)) {   // comunidade
            c.drawCircle(8.8f, 8.6f, 3.4f, stroke);
            Path p = new Path();
            p.moveTo(3.2f, 19.8f);
            p.cubicTo(4, 16.2f, 6.2f, 14.8f, 8.8f, 14.8f);
            p.cubicTo(11.4f, 14.8f, 13.6f, 16.2f, 14.4f, 19.8f);
            c.drawPath(p, stroke);
            c.drawCircle(16.8f, 9.4f, 2.8f, stroke);
            Path q = new Path();
            q.moveTo(15.8f, 14.9f);
            q.cubicTo(18.4f, 15.3f, 20.2f, 17.1f, 20.8f, 19.8f);
            c.drawPath(q, stroke);
        } else if ("library".equals(kind)) {  // duas lombadas
            c.drawRoundRect(new RectF(4.2f, 4.2f, 10.4f, 19.8f),
                1.6f, 1.6f, stroke);
            c.drawRoundRect(new RectF(13.6f, 4.2f, 19.8f, 19.8f),
                1.6f, 1.6f, stroke);
            line(c, 4.2f, 8.6f, 10.4f, 8.6f);
        } else if ("apps".equals(kind)) {
            c.drawRoundRect(new RectF(4.5f, 4.5f, 10.8f, 10.8f),
                2.2f, 2.2f, stroke);
            c.drawRoundRect(new RectF(13.2f, 4.5f, 19.5f, 10.8f),
                2.2f, 2.2f, stroke);
            c.drawRoundRect(new RectF(4.5f, 13.2f, 10.8f, 19.5f),
                2.2f, 2.2f, stroke);
            c.drawRoundRect(new RectF(13.2f, 13.2f, 19.5f, 19.5f),
                2.2f, 2.2f, stroke);
        } else if ("grid".equals(kind)) {
            c.drawRoundRect(new RectF(4, 4, 10.5f, 10.5f), 2, 2, stroke);
            c.drawRoundRect(new RectF(13.5f, 4, 20, 10.5f), 2, 2, stroke);
            c.drawRoundRect(new RectF(4, 13.5f, 10.5f, 20), 2, 2, stroke);
            c.drawRoundRect(new RectF(13.5f, 13.5f, 20, 20), 2, 2, stroke);
        } else if ("chevronUp".equals(kind)) {
            poly(c, 5, 15.5f, 12, 8.5f, 19, 15.5f);
        } else if ("chevronDown".equals(kind)) {
            poly(c, 5, 8.5f, 12, 15.5f, 19, 8.5f);
        } else if ("chevronLeft".equals(kind)) {
            poly(c, 15.5f, 5, 8.5f, 12, 15.5f, 19);
        } else if ("backspace".equals(kind)) {
            Path p = new Path();
            p.moveTo(9, 5.5f); p.lineTo(20, 5.5f);
            p.cubicTo(21, 5.5f, 21.5f, 6.2f, 21.5f, 7.5f);
            p.lineTo(21.5f, 16.5f);
            p.cubicTo(21.5f, 17.8f, 21, 18.5f, 20, 18.5f);
            p.lineTo(9, 18.5f); p.lineTo(3.5f, 12); p.close();
            c.drawPath(p, stroke);
            line(c, 12, 9.5f, 17, 14.5f); line(c, 17, 9.5f, 12, 14.5f);
        } else if ("qr".equals(kind)) {
            c.drawRoundRect(new RectF(3.8f, 3.8f, 10.2f, 10.2f),
                1.6f, 1.6f, stroke);
            c.drawRoundRect(new RectF(13.8f, 3.8f, 20.2f, 10.2f),
                1.6f, 1.6f, stroke);
            c.drawRoundRect(new RectF(3.8f, 13.8f, 10.2f, 20.2f),
                1.6f, 1.6f, stroke);
            c.drawCircle(7, 7, 1.6f, fill);
            c.drawCircle(17, 7, 1.6f, fill);
            c.drawCircle(7, 17, 1.6f, fill);
            c.drawCircle(17, 17, 2.2f, fill);
        } else if ("noDownload".equals(kind)) {
            line(c, 12, 3.5f, 12, 14);
            poly(c, 7.5f, 10, 12, 14.5f, 16.5f, 10);
            Path p = new Path();
            p.moveTo(5, 17.5f); p.lineTo(5, 20.5f);
            p.lineTo(19, 20.5f); p.lineTo(19, 17.5f);
            c.drawPath(p, stroke);
            line(c, 4, 4, 20, 20);
        } else if ("dot".equals(kind)) {
            c.drawCircle(12, 12, 5.2f, fill);
        } else if ("circle".equals(kind)) {
            c.drawCircle(12, 12, 6.2f, stroke);
        } else if ("external".equals(kind)) {
            poly(c, 10, 4.5f, 19.5f, 4.5f, 19.5f, 14);
            line(c, 19.5f, 4.5f, 11, 13);
            Path p = new Path();
            p.moveTo(14, 15.5f); p.lineTo(14, 19.5f); p.lineTo(5, 19.5f);
            p.lineTo(5, 10.5f); p.lineTo(9, 10.5f);
            c.drawPath(p, stroke);
        } else if ("chat".equals(kind)) {
            Path p = new Path();
            p.moveTo(4, 5); p.lineTo(20, 5); p.lineTo(20, 15.5f);
            p.lineTo(12, 15.5f); p.lineTo(7, 20); p.lineTo(7, 15.5f);
            p.lineTo(4, 15.5f); p.close();
            c.drawPath(p, stroke);
            line(c, 7.5f, 9, 16.5f, 9); line(c, 7.5f, 12.2f, 13.5f, 12.2f);
        } else if ("language".equals(kind)) {
            c.drawCircle(12, 12, 8.8f, stroke);
            c.drawArc(new RectF(7.8f, 3.2f, 16.2f, 20.8f),
                90, 180, false, stroke);
            c.drawArc(new RectF(7.8f, 3.2f, 16.2f, 20.8f),
                -90, 180, false, stroke);
            line(c, 3.8f, 12, 20.2f, 12);
        } else if ("car".equals(kind)) {
            Path p = new Path();
            p.moveTo(4, 16); p.lineTo(5.5f, 9.5f);
            p.cubicTo(5.8f, 8, 7, 7.2f, 8.5f, 7.2f);
            p.lineTo(15.5f, 7.2f);
            p.cubicTo(17, 7.2f, 18.2f, 8, 18.5f, 9.5f);
            p.lineTo(20, 16); c.drawPath(p, stroke);
            line(c, 4, 16, 20, 16);
            c.drawCircle(7.5f, 17.8f, 1.9f, stroke);
            c.drawCircle(16.5f, 17.8f, 1.9f, stroke);
        } else if ("party".equals(kind)) {
            Path p = new Path();
            p.moveTo(5, 19); p.lineTo(10, 8); p.lineTo(15, 13); p.close();
            c.drawPath(p, stroke);
            c.drawCircle(17.5f, 5.5f, 1.3f, fill);
            c.drawCircle(20, 11, 1.3f, fill);
            c.drawCircle(12.5f, 4, 1.3f, fill);
            line(c, 16, 8.5f, 18.5f, 6.8f);
        } else if ("strength".equals(kind)) {
            Path p = new Path();
            p.moveTo(4, 15); p.cubicTo(4, 10, 7, 7, 10.5f, 7.5f);
            p.cubicTo(12, 5.5f, 15, 5.5f, 16.5f, 7.5f);
            p.lineTo(20, 12); p.lineTo(17.5f, 19);
            p.lineTo(8, 19); p.cubicTo(5.5f, 18, 4, 17, 4, 15);
            c.drawPath(p, stroke);
        } else if ("moodHappy".equals(kind) || "moodSad".equals(kind)
                || "moodLove".equals(kind)) {
            c.drawCircle(12, 12, 8.8f, stroke);
            c.drawCircle(8.6f, 10, 1.3f, fill);
            c.drawCircle(15.4f, 10, 1.3f, fill);
            if ("moodSad".equals(kind))
                c.drawArc(new RectF(7.8f, 13.5f, 16.2f, 20), 200, 140, false, stroke);
            else
                c.drawArc(new RectF(7.8f, 9.5f, 16.2f, 17), 25, 130, false, stroke);
        } else if ("devices".equals(kind)) { // aparelhos: tela + celular
            // Mesma caixa comum BOX_* dos outros icones de player.
            c.drawRoundRect(new RectF(3.4f, 5.2f, 16.8f, 15.4f),
                2.2f, 2.2f, stroke);
            line(c, 10.1f, 15.4f, 10.1f, 18.8f);
            line(c, 6.2f, 18.8f, 14, 18.8f);
            c.drawRoundRect(new RectF(15.6f, 10.2f, 20.6f, 18.8f),
                1.8f, 1.8f, stroke);
            line(c, 17.3f, 16.6f, 18.9f, 16.6f);
        } else if ("radioTower".equals(kind)) {
            line(c, 12, 10, 7, 20.5f); line(c, 12, 10, 17, 20.5f);
            line(c, 9.2f, 16, 14.8f, 16);
            c.drawCircle(12, 8, 1.8f, fill);
            c.drawArc(new RectF(6.5f, 2.5f, 17.5f, 13.5f), -55, 110, false, stroke);
            c.drawArc(new RectF(6.5f, 2.5f, 17.5f, 13.5f), 125, 110, false, stroke);
        }
        c.restore();
    }

    private void line(Canvas c, float x1, float y1, float x2, float y2) {
        c.drawLine(x1, y1, x2, y2, stroke);
    }
    private void poly(Canvas c, float x1, float y1, float x2, float y2,
                      float x3, float y3) {
        Path p = new Path();
        p.moveTo(x1, y1); p.lineTo(x2, y2); p.lineTo(x3, y3);
        c.drawPath(p, stroke);
    }
    private void chevron(Canvas c, float tipX, int dir) {
        // dir -1 aponta pra esquerda (ponta em tipX-6), +1 pra direita.
        float back = tipX - dir * 6;
        poly(c, back, 6, tipX, 12, back, 18);
    }
    private void triangle(Canvas c, float x1, float y1, float x2, float y2,
                          float x3, float y3) {
        Path p = new Path();
        p.moveTo(x1, y1); p.lineTo(x2, y2); p.lineTo(x3, y3); p.close();
        c.drawPath(p, fill);
    }
}

/**
 * Rotulo com icone proprio embutido: "{play} Assistir",
 * "{heartFill}" (so icone) ou "Canal {chevronRight}".
 * Substitui os glyphs/emojis de texto (que mudavam de fonte e
 * cor por aparelho) pelo PlayerIcon desenhado, mantendo o
 * TextView de sempre: foco, fundo, clique e setText dinamico
 * continuam iguais. Toast/notificacao nao usam isto: texto puro.
 */
class IconTextView extends TextView {
    private String iconKind;
    private String suffixKind;
    // Respiro extra icone-texto (fracao do tamanho da fonte),
    // alem do gap padrao: botoes da barra da TV pedem mais.
    private float iconGapExtra = 0f;
    void setIconGapExtra(float f) {
        iconGapExtra = Math.max(0f, f);
        requestLayout(); invalidate();
    }
    private PlayerIcon iconView;
    private PlayerIcon suffixView;

    IconTextView(Context ctx) { super(ctx); }

    String getIconKind() { return iconKind; }

    @Override public void setText(CharSequence text, BufferType type) {
        String s = text == null ? "" : text.toString();
        iconKind = null; suffixKind = null;
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("^\\{([A-Za-z]+)\\}\\s*").matcher(s);
        if (m.find()) { iconKind = m.group(1); s = s.substring(m.end()); }
        m = java.util.regex.Pattern.compile("\\s*\\{([A-Za-z]+)\\}$")
            .matcher(s);
        if (m.find()) { suffixKind = m.group(1); s = s.substring(0, m.start()); }
        super.setText(s, type);
        requestLayout(); invalidate();
    }

    private float iconBox() { return getTextSize() * 1.18f; }
    private float iconGap() {
        return getTextSize() * (0.38f + iconGapExtra);
    }
    private float iconSpace() {
        float sp = 0;
        if (iconKind != null) sp += iconBox() + iconGap();
        if (suffixKind != null) sp += iconBox() + iconGap();
        return sp;
    }
    private boolean labelEmpty() {
        CharSequence t = getText();
        return t == null || t.length() == 0;
    }

    @Override protected void onMeasure(int wSpec, int hSpec) {
        super.onMeasure(wSpec, hSpec);
        if (iconKind == null && suffixKind == null) return;
        int w = getMeasuredWidth(), h = getMeasuredHeight();
        float box = iconBox();
        if (labelEmpty()) {
            if (MeasureSpec.getMode(wSpec) != MeasureSpec.EXACTLY)
                w = Math.max(w, Math.round(box) + getPaddingLeft()
                    + getPaddingRight());
        } else if (MeasureSpec.getMode(wSpec) != MeasureSpec.EXACTLY) {
            w += Math.round(iconSpace());
        }
        if (MeasureSpec.getMode(hSpec) != MeasureSpec.EXACTLY)
            h = Math.max(h, Math.round(box) + getPaddingTop()
                + getPaddingBottom());
        setMeasuredDimension(w, h);
    }

    private PlayerIcon ensure(PlayerIcon v, String kind) {
        if (v == null) v = new PlayerIcon(getContext(), kind,
            getCurrentTextColor());
        v.setKind(kind);
        v.setColor(getCurrentTextColor());
        return v;
    }
    private void drawIcon(Canvas c, PlayerIcon v, float left) {
        int box = Math.round(iconBox());
        int top = Math.round((getHeight() - box) / 2f);
        v.layout(0, 0, box, box);
        c.save(); c.translate(left, top); v.draw(c); c.restore();
    }

    @Override protected void onDraw(Canvas c) {
        if (iconKind == null && suffixKind == null) {
            super.onDraw(c); return;
        }
        float box = iconBox();
        float gap = iconGap();
        if (labelEmpty()) {
            String kind = iconKind != null ? iconKind : suffixKind;
            iconView = ensure(iconView, kind);
            int hg = getGravity() & Gravity.HORIZONTAL_GRAVITY_MASK;
            float left = hg == Gravity.CENTER_HORIZONTAL
                ? (getWidth() - box) / 2f
                : hg == Gravity.RIGHT
                    ? getWidth() - getPaddingRight() - box
                    : getPaddingLeft();
            drawIcon(c, iconView, left);
            return;
        }
        float textW = getPaint().measureText(getText().toString());
        int hg = getGravity() & Gravity.HORIZONTAL_GRAVITY_MASK;
        float space = iconSpace();
        float shift = 0;
        if (iconKind != null) shift += box + gap;
        if (suffixKind != null) shift -= box + gap;
        // Texto desloca metade do espaco do icone quando centrado,
        // o espaco inteiro quando alinhado a esquerda.
        float dx = hg == Gravity.CENTER_HORIZONTAL ? shift / 2f
            : hg == Gravity.RIGHT ? Math.min(0, shift) : Math.max(0, shift);
        c.save(); c.translate(dx, 0); super.onDraw(c); c.restore();
        float textLeft;
        if (hg == Gravity.CENTER_HORIZONTAL)
            textLeft = (getWidth() - textW) / 2f + dx;
        else if (hg == Gravity.RIGHT)
            textLeft = getWidth() - getPaddingRight() - textW + dx;
        else textLeft = getPaddingLeft() + dx;
        if (iconKind != null) {
            iconView = ensure(iconView, iconKind);
            drawIcon(c, iconView, textLeft - gap - box);
        }
        if (suffixKind != null) {
            suffixView = ensure(suffixView, suffixKind);
            drawIcon(c, suffixView, textLeft + textW + gap);
        }
    }
}
