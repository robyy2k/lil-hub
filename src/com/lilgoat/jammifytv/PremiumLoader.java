package com.lilgoat.jammifytv;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.Choreographer;
import android.view.View;

/**
 * Carregamento proprio do Lil Hub: apenas a waveform
 * de 7 barras dancando em onda, sem disco, sem orbita/
 * bolinha girando, sem fundo, sem spinner generico,
 * sem texto e sem emoji.
 *
 * O movimento e dirigido pelo Choreographer com tempo
 * real entre frames, nao por ValueAnimator: aparelho com
 * escala de animacao desligada/reduzida nao congela o
 * carregamento. start() guarda a intencao; desanexar ou
 * ocultar pausa sem perder a intencao e voltar retoma.
 */
public class PremiumLoader extends View
        implements Choreographer.FrameCallback {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bar = new RectF();
    private int base = 0xFF241B18;
    private int fg = Color.WHITE;
    private boolean glass = true;
    private boolean reduced = false;
    private boolean wantRunning = false;
    private boolean framePosted = false;
    private long lastFrameNs = 0L;
    private float phase = 0f;

    public PremiumLoader(Context ctx) {
        super(ctx);
        setFocusable(false);
        setClickable(false);
        setContentDescription("Carregando");
    }

    /** Cores da capa + vidro (musica) ou disco sobre video. */
    public void setStyle(int baseColor, int fgColor,
                         boolean glassBg, boolean reducedMotion) {
        base = baseColor;
        fg = fgColor;
        // Contraste garantido: frente quase da cor do fundo
        // (branco sobre capa clara) vira escura/clara pelo
        // fundo, senao a onda some no vidro.
        if (Math.abs(luminance(fg) - luminance(base)) < 0.30f)
            fg = luminance(base) > 0.5f
                ? 0xFF16121F : Color.WHITE;
        glass = glassBg;
        reduced = reducedMotion;
        if (wantRunning) postFrame();
        invalidate();
    }

    public void start() {
        wantRunning = true;
        postFrame();
        invalidate();
    }

    public void stop() {
        wantRunning = false;
        cancelFrame();
    }

    private void postFrame() {
        if (framePosted || !wantRunning
                || !isAttachedToWindow()
                || getVisibility() != View.VISIBLE)
            return;
        framePosted = true;
        lastFrameNs = 0L;
        Choreographer.getInstance().postFrameCallback(this);
    }

    private void cancelFrame() {
        if (!framePosted) return;
        framePosted = false;
        lastFrameNs = 0L;
        Choreographer.getInstance().removeFrameCallback(this);
    }

    @Override public void doFrame(long frameTimeNs) {
        framePosted = false;
        if (!wantRunning || !isAttachedToWindow()
                || getVisibility() != View.VISIBLE) {
            lastFrameNs = 0L;
            return;
        }
        if (lastFrameNs != 0L) {
            // Tempo real entre frames, com teto: voltar de
            // segundo plano nao da salto na onda. Reduzido
            // desacelera, nunca congela.
            double dt = (frameTimeNs - lastFrameNs) / 1.0e9;
            dt = Math.max(0.0, Math.min(0.05, dt));
            double speed = reduced ? 1.15 : 5.7;
            phase = (float) ((phase + dt * speed)
                % (Math.PI * 2.0));
        }
        lastFrameNs = frameTimeNs;
        invalidate();
        framePosted = true;
        Choreographer.getInstance().postFrameCallback(this);
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        // Recolocada na tela (lista rolada, linha
        // reaproveitada): volta a dancar sozinha.
        postFrame();
    }

    @Override protected void onDetachedFromWindow() {
        // So pausa o desenho; wantRunning fica, pra
        // retomar no onAttachedToWindow.
        cancelFrame();
        super.onDetachedFromWindow();
    }

    @Override protected void onVisibilityChanged(
            View changed, int visibility) {
        super.onVisibilityChanged(changed, visibility);
        if (visibility == View.VISIBLE) postFrame();
        else cancelFrame();
    }

    private static float luminance(int color) {
        return (0.2126f * Color.red(color)
            + 0.7152f * Color.green(color)
            + 0.0722f * Color.blue(color)) / 255f;
    }
    private static int alpha(int color, int a) {
        return Color.argb(a, Color.red(color),
                Color.green(color), Color.blue(color));
    }
    private static int mix(int a, int b, float f) {
        f = Math.max(0f, Math.min(1f, f));
        return Color.argb(
            Math.round(Color.alpha(a)
                + (Color.alpha(b) - Color.alpha(a)) * f),
            Math.round(Color.red(a)
                + (Color.red(b) - Color.red(a)) * f),
            Math.round(Color.green(a)
                + (Color.green(b) - Color.green(a)) * f),
            Math.round(Color.blue(a)
                + (Color.blue(b) - Color.blue(a)) * f));
    }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        float w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        float cx = w / 2f, cy = h / 2f;
        float r = Math.min(w, h) / 2f;
        // So o icone interno: 7 barras animadas, sem disco,
        // sem orbita/bolinha girando e sem fundo. Sombra
        // leve apenas pra continuar legivel sobre qualquer
        // tela/cena.
        int bars = 7;
        float barW = r * 0.115f;
        float gap = r * 0.085f;
        float totalW = bars * barW + (bars - 1) * gap;
        float x = cx - totalW / 2f;
        float maxHalf = r * 0.46f;
        float minHalf = r * 0.09f;
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(null);
        paint.setShadowLayer(Math.max(4f, r * 0.06f), 0f,
            Math.max(2f, r * 0.025f), 0x99000000);
        for (int i = 0; i < bars; i++) {
            float centerBias = 1f - Math.abs(i - (bars - 1) / 2f)
                / ((bars - 1) / 2f) * 0.30f;
            float wave = 0.5f + 0.5f * (float) Math.sin(
                phase - i * 0.85f);
            float half = (minHalf
                + (maxHalf - minHalf) * wave) * centerBias;
            half = Math.max(barW / 2f, half);
            paint.setColor(alpha(fg,
                Math.round(165 + 90 * wave)));
            bar.set(x, cy - half, x + barW, cy + half);
            c.drawRoundRect(bar, barW / 2f, barW / 2f, paint);
            x += barW + gap;
        }
        paint.clearShadowLayer();
    }
}
