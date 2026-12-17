package com.lilgoat.jammifytv;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.View;

/**
 * Icones do player desenhados de verdade (vetor em Canvas), no
 * lugar dos emotes: todos na mesma grade 24x24, mesmo traco
 * (1.9), pontas arredondadas e mesma cor — minimalistas e
 * combinando entre si. Pedido dele 16/12 vendo o player classico.
 */
public class PlayerIcon extends View {
    private String kind;
    private int color;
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
    public void setColor(int color) { this.color = color; invalidate(); }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        float size = Math.min(getWidth(), getHeight());
        if (size <= 0) return;
        // Icone ocupa ~72% da celula, centrado; grade 24x24.
        float box = size * 0.72f;
        float ox = (getWidth() - box) / 2f;
        float oy = (getHeight() - box) / 2f;
        float u = box / 24f;
        stroke.setColor(color);
        stroke.setStrokeWidth(1.9f * u);
        fill.setColor(color);
        c.save();
        c.translate(ox, oy);
        c.scale(u, u);

        if ("audio".equals(kind)) {           // fone de ouvido
            c.drawArc(new RectF(4.5f, 4, 19.5f, 19), 180, 180, false, stroke);
            line(c, 4.5f, 11.5f, 4.5f, 15);
            line(c, 19.5f, 11.5f, 19.5f, 15);
            c.drawRoundRect(new RectF(3, 13.5f, 6.5f, 19.5f), 1.7f, 1.7f, stroke);
            c.drawRoundRect(new RectF(17.5f, 13.5f, 21, 19.5f), 1.7f, 1.7f, stroke);
        } else if ("subs".equals(kind)) {     // legenda: caixa + linhas
            c.drawRoundRect(new RectF(3, 5, 21, 19), 3, 3, stroke);
            line(c, 6.5f, 10, 11, 10);
            line(c, 13, 10, 17.5f, 10);
            line(c, 6.5f, 14, 14.5f, 14);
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
            p.moveTo(12, 3.5f); p.lineTo(20.5f, 8); p.lineTo(12, 12.5f);
            p.lineTo(3.5f, 8); p.close();
            c.drawPath(p, stroke);
            poly(c, 4.5f, 13, 12, 17, 19.5f, 13);
            poly(c, 4.5f, 16.5f, 12, 20.5f, 19.5f, 16.5f);
        } else if ("aspect".equals(kind)) {   // proporcao: retangulo 16:9
            c.drawRoundRect(new RectF(3, 6, 21, 18), 2.5f, 2.5f, stroke);
            line(c, 3, 9.5f, 6.5f, 9.5f);
            line(c, 17.5f, 14.5f, 21, 14.5f);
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
        } else if ("lyrics".equals(kind)) {   // microfone + linhas da letra
            c.drawRoundRect(new RectF(9, 3, 15, 13), 3, 3, stroke);
            c.drawArc(new RectF(6, 8, 18, 18), 0, 180, false, stroke);
            line(c, 12, 18, 12, 21);
            line(c, 8.5f, 21, 15.5f, 21);
        } else if ("eq".equals(kind)) {       // equalizador: 3 faixas
            line(c, 6, 4, 6, 20); line(c, 12, 4, 12, 20); line(c, 18, 4, 18, 20);
            c.drawCircle(6, 15, 2.2f, fill);
            c.drawCircle(12, 8, 2.2f, fill);
            c.drawCircle(18, 12, 2.2f, fill);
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
        } else if ("menu".equals(kind)) {
            c.drawCircle(5, 12, 1.8f, fill);
            c.drawCircle(12, 12, 1.8f, fill);
            c.drawCircle(19, 12, 1.8f, fill);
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
