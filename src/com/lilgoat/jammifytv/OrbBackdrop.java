package com.lilgoat.jammifytv;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;
import android.view.animation.DecelerateInterpolator;

/**
 * Fundo do player de musica do celular: cor base em
 * gradiente discreto e capa em alta qualidade em cartao
 * quadrado contido, com efeito de movimento escolhido
 * (sem canvas/full-bleed, reversao de 24/12/2026).
 * Na TV (ambientOnly) segue so o ambiente da capa.
 */
public class OrbBackdrop extends View {
    private Bitmap art, blur, prevArt, prevBlur;
    private int base = 0xFF241B18, prevBase = 0xFF241B18;
    private float fade = 1f;
    private float artZoom = 1f;
    // Pan leve do Ken Burns (fracao do lado da capa) e tempo
    // do crossfade da troca de faixa, vindos do CoverAnimCore
    // (estilo/nivel). So transformacao de desenho: nenhum
    // blur novo, nenhuma view nova, foco nao se mexe.
    private float artPanX = 0f, artPanY = 0f;
    private float artRot = 0f, artTilt = 0f, artShine = -1f;
    private long fadeMs = 640;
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
    public float getArtPanX() { return artPanX; }
    public void setArtPanX(float v) {
        if (Math.abs(v - artPanX) < 0.0005f) return;
        artPanX = v;
        invalidate();
    }
    public float getArtPanY() { return artPanY; }
    public void setArtPanY(float v) {
        if (Math.abs(v - artPanY) < 0.0005f) return;
        artPanY = v;
        invalidate();
    }
    public float getArtRot() { return artRot; }
    public void setArtRot(float v) {
        if (Math.abs(v - artRot) < 0.01f) return;
        artRot = v; invalidate();
    }
    public float getArtTilt() { return artTilt; }
    public void setArtTilt(float v) {
        if (Math.abs(v - artTilt) < 0.01f) return;
        artTilt = v; invalidate();
    }
    /** Brilho varrendo: -1 fora a esquerda, 1 fora a direita. */
    public float getArtShine() { return artShine; }
    public void setArtShine(float v) {
        if (Math.abs(v - artShine) < 0.005f) return;
        artShine = v; invalidate();
    }
    /** Tempo do crossfade da proxima troca de cena (0 =
     *  troca seca do estilo estatico/nivel desligado). */
    public void setFadeMs(long ms) {
        fadeMs = Math.max(0, ms);
    }
    /** Para o crossfade em andamento (segundo plano/pressao
     *  de memoria): cena atual fica inteira, sem meio fade. */
    public void settleFade() {
        if (fadeAnim != null) { fadeAnim.cancel(); fadeAnim = null; }
        if (fade < 1f) {
            prevArt = null; prevBlur = null;
            fade = 1f;
            invalidate();
        }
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
            fadeAnim.setDuration(fadeMs > 0 ? fadeMs
                : (ambientOnly ? 900 : 640));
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
                float over = Math.max(w, h) * 0.22f
                    * Math.max(1f, artZoom);
                float px = artPanX * w, py = artPanY * h;
                drawCover(c, sceneBlur, -over + px, -over + py,
                        w + over + px, h + over + py,
                        Math.round(a255 * 0.80f));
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

        // Player anterior ao canvas (reversao 24/12/2026):
        // fundo so na cor base em gradiente discreto, sem
        // capa borrada em tela cheia e sem capa derretendo.
        int top = mix(sceneBase, light ? Color.WHITE : Color.BLACK, 0.12f);
        int bottom = mix(sceneBase, light ? Color.BLACK : Color.WHITE, 0.04f);
        paint.setAlpha(a255);
        paint.setShader(new LinearGradient(0, 0, 0, h,
                new int[]{top, sceneBase, bottom},
                new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, paint);
        paint.setShader(null);
        paint.setAlpha(255);

        // Capa normal: cartao quadrado contido, cantos
        // arredondados, sem esticar imagem de baixa
        // resolucao pra tela inteira.
        if (sceneArt != null && !artHidden) {
            float side = landscape
                ? Math.min(h * 0.78f, w * 0.42f)
                : Math.min(w * 0.86f, h * 0.42f);
            float left = landscape ? w * 0.04f : (w - side) / 2f;
            float topCard = landscape ? (h - side) / 2f : h * 0.055f;
            float radius = side * 0.045f;
            RectF card = new RectF(left, topCard,
                left + side, topCard + side);
            paint.setShader(null);
            paint.setColor(Color.BLACK);
            paint.setAlpha(Math.round(a255 * 0.35f));
            RectF shadow = new RectF(card);
            shadow.offset(0, side * 0.018f);
            c.drawRoundRect(shadow, radius, radius, paint);
            paint.setAlpha(255);
            // Efeito de movimento na capa contida: zoom/pan/
            // inclinacao em volta do centro do cartao, sempre
            // recortado nele -- a imagem em alta qualidade
            // nunca estica pra tela nem borra.
            int save = c.save();
            float cx = left + side / 2f, cy = topCard + side / 2f;
            c.translate(cx + artPanX * side,
                    cy + artPanY * side);
            c.rotate(artRot);
            float tiltScale = (float) Math.cos(
                    Math.toRadians(artTilt));
            c.scale(artZoom * Math.max(0.85f, tiltScale),
                    artZoom);
            c.translate(-cx, -cy);
            Path clip = new Path();
            clip.addRoundRect(card, radius, radius,
                Path.Direction.CW);
            c.clipPath(clip);
            drawCover(c, sceneArt, left, topCard,
                left + side, topCard + side, a255);
            if (artShine > -1f && artShine < 1f) {
                float bx = left + (artShine + 1f) / 2f * side;
                float bw = side * 0.42f;
                paint.setShader(new LinearGradient(
                        bx - bw, topCard, bx + bw,
                        topCard + side,
                        new int[]{alpha(Color.WHITE, 0),
                            alpha(Color.WHITE,
                                Math.round(a255 * 0.20f)),
                            alpha(Color.WHITE, 0)},
                        new float[]{0f, 0.5f, 1f},
                        Shader.TileMode.CLAMP));
                c.drawRect(left, topCard, left + side,
                        topCard + side, paint);
                paint.setShader(null);
            }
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
