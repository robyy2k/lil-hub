package com.lilgoat.jammifytv;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;
import android.view.animation.DecelerateInterpolator;

/**
 * Fundo do player de musica do celular, desenhado numa camada so
 * pra nao existir emenda: cor base em gradiente suave, capa
 * borrada por tras com veu que fecha na cor base, e a capa nitida
 * quadrada no topo derretendo (mascara em gradiente) nesse mesmo
 * fundo. Recriacao propria a partir da referencia visual; nenhum
 * codigo de terceiros.
 */
public class OrbBackdrop extends View {
    private Bitmap art, blur, prevArt, prevBlur;
    private int base = 0xFF241B18, prevBase = 0xFF241B18;
    private float fade = 1f;
    private float artZoom = 1f;
    private boolean artHidden = false;
    private boolean ambientOnly = false;
    private float ambientVeil = 1f;
    private ValueAnimator fadeAnim;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG
            | Paint.FILTER_BITMAP_FLAG);
    private final Paint maskPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Rect src = new Rect();
    private final RectF dst = new RectF();

    public OrbBackdrop(Context ctx) {
        super(ctx);
        setFocusable(false);
        setClickable(false);
        maskPaint.setXfermode(
                new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
    }

    public float getArtZoom() { return artZoom; }
    /** TV: so o ambiente da capa (blur + cor), sem a capa nitida. */
    public void setAmbientOnly(boolean ambient) {
        ambientOnly = ambient; invalidate();
    }
    public void setAmbientVeil(float veil) {
        ambientVeil = Math.max(0.4f, Math.min(1.2f, veil));
        invalidate();
    }
    /** Videoclipe no lugar da capa: fundo fica, capa some. */
    public void setArtHidden(boolean hidden) {
        if (artHidden == hidden) return;
        artHidden = hidden;
        invalidate();
    }
    public void setArtZoom(float z) {
        if (Math.abs(z - artZoom) < 0.0005f) return;
        artZoom = z;
        invalidate();
    }

    /** Troca a cena; com animate, cruza com a cena anterior. */
    public void setScene(Bitmap newArt, Bitmap newBlur, int newBase,
                         boolean animate) {
        if (fadeAnim != null) { fadeAnim.cancel(); fadeAnim = null; }
        if (animate && (art != null || blur != null) && newArt != art) {
            prevArt = art; prevBlur = blur; prevBase = base;
            art = newArt; blur = newBlur; base = newBase;
            fade = 0f;
            fadeAnim = ValueAnimator.ofFloat(0f, 1f);
            fadeAnim.setDuration(ambientOnly ? 900 : 640);
            fadeAnim.setInterpolator(new DecelerateInterpolator());
            fadeAnim.addUpdateListener(
                    new ValueAnimator.AnimatorUpdateListener() {
                        public void onAnimationUpdate(ValueAnimator a) {
                            fade = (Float) a.getAnimatedValue();
                            invalidate();
                        }
                    });
            fadeAnim.start();
        } else {
            prevArt = null; prevBlur = null;
            art = newArt; blur = newBlur; base = newBase;
            fade = 1f;
            invalidate();
        }
    }

    private static int mix(int a, int b, float f) {
        f = Math.max(0f, Math.min(1f, f));
        return Color.argb(
                Math.round(Color.alpha(a) + (Color.alpha(b) - Color.alpha(a)) * f),
                Math.round(Color.red(a) + (Color.red(b) - Color.red(a)) * f),
                Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * f),
                Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * f));
    }
    private static int alpha(int color, int a) {
        return Color.argb(a, Color.red(color), Color.green(color),
                Color.blue(color));
    }
    private static float luminance(int color) {
        return (0.2126f * Color.red(color) + 0.7152f * Color.green(color)
                + 0.0722f * Color.blue(color)) / 255f;
    }

    /** Desenha bitmap cobrindo o retangulo (center-crop). */
    private void drawCover(Canvas c, Bitmap bmp, float l, float t,
                           float r, float b, int alphaMul) {
        if (bmp == null || bmp.isRecycled()) return;
        float bw = bmp.getWidth(), bh = bmp.getHeight();
        float scale = Math.max((r - l) / bw, (b - t) / bh);
        float sw = (r - l) / scale, sh = (b - t) / scale;
        float sx = (bw - sw) / 2f, sy = (bh - sh) / 2f;
        src.set(Math.round(sx), Math.round(sy),
                Math.round(sx + sw), Math.round(sy + sh));
        dst.set(l, t, r, b);
        paint.setShader(null);
        paint.setAlpha(alphaMul);
        c.drawBitmap(bmp, src, dst, paint);
        paint.setAlpha(255);
    }

    private void drawScene(Canvas c, Bitmap sceneArt, Bitmap sceneBlur,
                           int sceneBase, float alphaMul) {
        int w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        boolean landscape = w > h;
        boolean light = luminance(sceneBase) > 0.5f;
        int a255 = Math.round(255f * alphaMul);
        if (ambientOnly) {
            // Apple Music TV: a capa vira o ambiente. Cor base
            // escurecida em gradiente, blur da capa por cima quase
            // inteiro e um veu preto leve so pra leitura -- a cor
            // da capa manda no fundo, sem tinta fixa por cima.
            int topA = mix(sceneBase, Color.BLACK, 0.42f);
            int midA = mix(sceneBase, Color.BLACK, 0.58f);
            int botA = mix(sceneBase, Color.BLACK, 0.78f);
            paint.setAlpha(a255);
            paint.setShader(new LinearGradient(0, 0, 0, h,
                    new int[]{topA, midA, botA},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h, paint);
            paint.setShader(null); paint.setAlpha(255);
            if (sceneBlur != null) {
                float over = Math.max(w, h) * 0.22f;
                drawCover(c, sceneBlur, -over, -over, w + over,
                        h + over, Math.round(a255 * 0.80f));
            }
            // Brilho suave atras do carrossel, na cor da capa.
            paint.setAlpha(a255);
            paint.setShader(new android.graphics.RadialGradient(
                    w / 2f, h * 0.42f, Math.max(w, h) * 0.55f,
                    new int[]{alpha(mix(sceneBase, Color.WHITE, 0.35f),
                            Math.round(36 * ambientVeil)),
                            alpha(sceneBase, 0)},
                    new float[]{0f, 1f}, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h, paint);
            paint.setShader(null);
            // Veu de leitura: leve no topo, fecha embaixo.
            paint.setShader(new LinearGradient(0, 0, 0, h,
                    new int[]{alpha(Color.BLACK,
                            Math.round(70 * ambientVeil)),
                            alpha(Color.BLACK,
                            Math.round(38 * ambientVeil)),
                            alpha(Color.BLACK,
                            Math.round(150 * ambientVeil))},
                    new float[]{0f, 0.45f, 1f}, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h, paint);
            paint.setShader(null); paint.setAlpha(255);
            return;
        }

        // 1) Cor base: gradiente vertical bem suave, sem degrau.
        int top = mix(sceneBase, light ? Color.WHITE : Color.BLACK, 0.30f);
        int bottom = mix(sceneBase, light ? Color.BLACK : Color.WHITE,
                light ? 0.07f : 0.05f);
        paint.setAlpha(a255);
        paint.setShader(new LinearGradient(0, 0, 0, h,
                new int[]{top, sceneBase, bottom},
                new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, paint);
        paint.setShader(null);
        paint.setAlpha(255);

        // 2) Capa borrada atras de tudo, discreta, maior que a tela
        //    pra borda do blur nunca aparecer.
        if (sceneBlur != null) {
            float over = Math.max(w, h) * 0.18f;
            drawCover(c, sceneBlur, -over, -over, w + over, h + over,
                    Math.round(a255 * 0.62f));
        }

        // 3) Veu na cor base: transparente no topo, fechando por
        //    completo antes dos controles. E ele que apaga qualquer
        //    emenda entre o blur e a parte de baixo da tela.
        float x1 = landscape ? w : 0f, y1 = landscape ? 0f : h;
        paint.setAlpha(a255);
        paint.setShader(new LinearGradient(0, 0, x1, y1,
                new int[]{alpha(sceneBase, 0), alpha(sceneBase, 0),
                        alpha(sceneBase, 70), alpha(sceneBase, 185),
                        alpha(sceneBase, 255), alpha(sceneBase, 255)},
                new float[]{0f, 0.34f, 0.50f, 0.62f, 0.72f, 1f},
                Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, paint);
        paint.setShader(null);
        paint.setAlpha(255);

        // 4) Capa nitida quadrada, derretendo no fundo com mascara
        //    longa: opaca ate ~60% e some no fim, sem corte seco.
        if (sceneArt != null && !artHidden) {
            float side = landscape ? h : w;
            float tail = side * 1.10f;
            float zoom = artZoom;
            float cx = side / 2f, cy = side / 2f;
            float half = side * zoom / 2f;
            int save = c.saveLayerAlpha(0, 0,
                    landscape ? tail : w, landscape ? h : tail,
                    a255, Canvas.ALL_SAVE_FLAG);
            if (landscape) {
                drawCover(c, sceneArt, cx - half, cy - half,
                        cx + half, cy + half, 255);
                maskPaint.setShader(new LinearGradient(0, 0, tail, 0,
                        new int[]{0xFFFFFFFF, 0xFFFFFFFF, 0x8CFFFFFF,
                                0x00FFFFFF, 0x00FFFFFF},
                        new float[]{0f, 0.52f, 0.72f, 0.88f, 1f},
                        Shader.TileMode.CLAMP));
            } else {
                drawCover(c, sceneArt, cx - half, cy - half,
                        cx + half, cy + half, 255);
                maskPaint.setShader(new LinearGradient(0, 0, 0, tail,
                        new int[]{0xFFFFFFFF, 0xFFFFFFFF, 0x8CFFFFFF,
                                0x00FFFFFF, 0x00FFFFFF},
                        new float[]{0f, 0.52f, 0.72f, 0.88f, 1f},
                        Shader.TileMode.CLAMP));
            }
            maskPaint.setAlpha(255);
            c.drawRect(0, 0, landscape ? tail : w, landscape ? h : tail,
                    maskPaint);
            maskPaint.setShader(null);
            c.restoreToCount(save);
        }
    }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        if (fade < 1f && (prevArt != null || prevBlur != null)) {
            drawScene(c, prevArt, prevBlur, prevBase, 1f);
            drawScene(c, art, blur, base, fade);
        } else {
            drawScene(c, art, blur, base, 1f);
        }
    }

    @Override protected void onDetachedFromWindow() {
        if (fadeAnim != null) { fadeAnim.cancel(); fadeAnim = null; }
        super.onDetachedFromWindow();
    }
}
