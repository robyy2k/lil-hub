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
 * Fundo do player de musica do celular. No Classico/
 * Legado e o player antigo exato do print de 25/12/2026:
 * capa sangrada de ponta a ponta no topo (center-crop
 * original), derretendo em gradiente na cor base onde
 * entram titulo/artista/status/letra/onda/controles/dock.
 * Nos outros presets a capa vive no fluxo (ImageView) e
 * aqui fica so o fundo. Na TV, ambiente da capa.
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
    // TV Classico (backdropMode "ambient"): o blur da capa
    // e o fundo. D/E ("ambient-veil") ficam so no veu/cor.
    private boolean ambientBlur = false;
    // Classico/Vidro (celular): veu mais fechado no topo
    // pra mancha escura do blur nao ficar atras do
    // chevron/"..." (print capa vermelha 25/12).
    private boolean softTopVeil = false;
    public void setSoftTopVeil(boolean v) {
        softTopVeil = v; invalidate();
    }
    // Sereno Claro: fundo claro derivado da capa -- o
    // blur aparece mais e o veu (na cor base ja
    // clareada) entra leve, pra cor da capa mandar sem
    // virar branco/cinza generico nem escurecer o texto
    // escuro por cima.
    private boolean lightWash = false;
    public void setLightWash(boolean v) {
        lightWash = v; invalidate();
    }
    // Presets do player (PersonalizationCore): legado
    // sangra a capa no topo, vinil recorta em disco,
    // AMOLED fecha o fundo em preto puro.
    private boolean bleedArt = false, discArt = false;
    private boolean pureBlack = false;
    // So o legado pinta a capa aqui. Nos outros presets a
    // arte e ImageView no fluxo do layout e este fundo
    // desenha apenas gradiente/preto: colisao impossivel.
    private boolean drawArt = true;
    private float ambientVeil = 1f;
    private ValueAnimator fadeAnim;
    // Ambiente da TV pre-renderizado pequeno (480px) e
    // reusado: redesenhar blur+3 gradientes em 1920x1080 a
    // cada invalidate travava o projetor fraco. O cache so
    // refaz quando cena/veu/tamanho mudam; o desenho por
    // quadro vira um drawBitmap escalado (GPU).
    private Bitmap ambientCache, prevAmbientCache;
    private boolean ambientDirty = true;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG
            | Paint.FILTER_BITMAP_FLAG
            | Paint.DITHER_FLAG);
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
        ambientOnly = ambient; ambientDirty = true; invalidate();
    }
    /** TV: desenha o blur da capa no fundo ambiente. */
    public void setAmbientBlur(boolean blur) {
        ambientBlur = blur; ambientDirty = true; invalidate();
    }
    public void setPresetArt(boolean bleed, boolean disc,
            boolean black) {
        setPresetArt(bleed, disc, black, bleed);
    }
    public void setPresetArt(boolean bleed, boolean disc,
            boolean black, boolean backdropArt) {
        bleedArt = bleed; discArt = disc; pureBlack = black;
        drawArt = backdropArt;
        invalidate();
    }
    public boolean drawsArt() { return drawArt; }
    public void setAmbientVeil(float veil) {
        ambientVeil = Math.max(0.4f, Math.min(1.2f, veil));
        ambientDirty = true;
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
            prevAmbientCache = null;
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
            prevAmbientCache = ambientCache;
            ambientCache = null; ambientDirty = true;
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
            prevAmbientCache = null;
            ambientCache = null; ambientDirty = true;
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

    /** Desenha a capa INTEIRA dentro do retangulo
     *  (fit-center): nenhuma borda da arte e cortada.
     *  Sobra de proporcao vira respiro sobre o fundo
     *  derivado da propria capa, nunca faixa cinza. */
    private void drawContain(Canvas c, Bitmap bmp, float l,
                             float t, float r, float b,
                             int alphaMul) {
        if (bmp == null || bmp.isRecycled()) return;
        float bw = bmp.getWidth(), bh = bmp.getHeight();
        float scale = Math.min((r - l) / bw, (b - t) / bh);
        float dw = bw * scale, dh = bh * scale;
        float dl = l + ((r - l) - dw) / 2f;
        float dt = t + ((b - t) - dh) / 2f;
        src.set(0, 0, bmp.getWidth(), bmp.getHeight());
        dst.set(dl, dt, dl + dw, dt + dh);
        paint.setShader(null);
        paint.setAlpha(alphaMul);
        c.drawBitmap(bmp, src, dst, paint);
        paint.setAlpha(255);
    }

    /** Cor do derretimento: media do pe da capa (ultimos
     *  14%) misturada a base da paleta. Cache por bitmap. */
    private Bitmap meltBmp;
    private int meltCached;
    private int meltColor(Bitmap bmp, int sceneBase) {
        if (bmp == null || bmp.isRecycled()) return sceneBase;
        long r = 0, g = 0, b = 0, n = 0;
        if (bmp != meltBmp) {
        int bw = bmp.getWidth(), bh = bmp.getHeight();
        int y0 = Math.max(0, (int) (bh * 0.86f));
        int stepX = Math.max(1, bw / 48), stepY = Math.max(1, (bh - y0) / 12);
        for (int y = y0; y < bh; y += stepY)
            for (int x = 0; x < bw; x += stepX) {
                int px = bmp.getPixel(x, y);
                if (Color.alpha(px) < 24) continue;
                r += Color.red(px); g += Color.green(px);
                b += Color.blue(px); n++;
            }
        meltBmp = bmp;
        meltCached = n == 0 ? sceneBase
            : Color.rgb((int) (r / n), (int) (g / n), (int) (b / n));
        }
        // Escurece/clareia rumo a base pra leitura do texto
        // sem perder o tom da capa.
        int m = mix(meltCached, sceneBase, 0.38f);
        boolean light = luminance(sceneBase) > 0.5f;
        for (int i = 0; i < 20; i++) {
            float lum = luminance(m);
            if (light ? lum >= 0.58f : lum <= 0.20f) break;
            m = mix(m, light ? Color.WHITE : Color.BLACK, 0.08f);
        }
        return m;
    }

    /** Ambiente da TV (blur da capa + veus) em w x h. */
    private void drawAmbient(Canvas c, int w, int h,
            Bitmap sceneBlur, int sceneBase, float alphaMul) {
        int a255 = Math.round(255f * alphaMul);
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
        if (ambientBlur && sceneBlur != null) {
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
    }

    private void drawScene(Canvas c, Bitmap sceneArt, Bitmap sceneBlur,
                           int sceneBase, float alphaMul) {
        int w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        boolean landscape = w > h;
        boolean light = luminance(sceneBase) > 0.5f;
        int a255 = Math.round(255f * alphaMul);
        if (ambientOnly) {
            drawAmbient(c, w, h, sceneBlur, sceneBase,
                alphaMul);
            return;
        }

        // Player anterior ao canvas (reversao 24/12/2026):
        // fundo so na cor base em gradiente discreto, sem
        // capa borrada em tela cheia e sem capa derretendo.
        int top = pureBlack ? Color.BLACK
            : mix(sceneBase, light ? Color.WHITE : Color.BLACK, 0.12f);
        int bottom = pureBlack ? Color.BLACK
            : mix(sceneBase, light ? Color.BLACK : Color.WHITE, 0.04f);
        paint.setAlpha(a255);
        paint.setShader(new LinearGradient(0, 0, 0, h,
                new int[]{top, sceneBase, bottom},
                new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, paint);
        paint.setShader(null);
        paint.setAlpha(255);
        // Blur de fundo em todos os presets MENOS o
        // Classico (que e o player antigo exato, sem blur
        // novo). Bitmap ja vem pre-borrado pequeno
        // (orbBlurBitmap 340px): desenho estatico, sem
        // animacao propria; crossfade/economia param pelo
        // settleFade/coverAnimLevel existentes. A capa do
        // fluxo segue nitida por cima.
        if (!bleedArt && sceneBlur != null && !artHidden) {
            // Blur bem mais espalhado e fraco nos players
            // novos: a faixa vertical clara e os borroes
            // dos prints (Sereno 22:19, Vinil/Deck 22:21)
            // eram a figura da capa vazando no fundo.
            float over = Math.max(w, h)
                * (lightWash || softTopVeil ? 0.48f : 0.18f);
            drawCover(c, sceneBlur, -over, -over,
                    w + over, h + over,
                    Math.round(a255 * (pureBlack ? 0.38f
                        : lightWash ? 0.58f
                        : softTopVeil ? 0.60f : 0.82f)));
            paint.setAlpha(a255);
            // Classico/Vidro: veu em 4 paradas suaves --
            // faixa dura de cor no topo (vermelho do print)
            // e banding do blur somem, cor da capa fica.
            paint.setShader(lightWash && !pureBlack
                ? new LinearGradient(0, 0, 0, h,
                    new int[]{alpha(sceneBase, 132),
                        alpha(sceneBase, 152),
                        alpha(sceneBase, 176),
                        alpha(sceneBase, 205)},
                    new float[]{0f, 0.35f, 0.70f, 1f},
                    Shader.TileMode.CLAMP)
                : softTopVeil && !pureBlack
                ? new LinearGradient(0, 0, 0, h,
                    new int[]{alpha(sceneBase, 168),
                        alpha(sceneBase, 184),
                        alpha(sceneBase, 208),
                        alpha(sceneBase, 236)},
                    new float[]{0f, 0.35f, 0.70f, 1f},
                    Shader.TileMode.CLAMP)
                : new LinearGradient(0, 0, 0, h,
                    new int[]{alpha(sceneBase,
                            pureBlack ? 205 : 92),
                        alpha(sceneBase,
                            pureBlack ? 225 : 150),
                        alpha(sceneBase,
                            pureBlack ? 238 : 222)},
                    new float[]{0f, 0.55f, 1f},
                    Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h, paint);
            paint.setShader(null);
            paint.setAlpha(255);
        }

        if (drawArt && sceneArt != null && !artHidden
                && bleedArt && !discArt) {
            // CLASSICO (Orb): fundo e o blur da propria capa
            // ocupando a tela TODA; a capa nitida vive no topo
            // e derrete no blur com mascara de fade longa.
            // Nada de blur comecando no meio da tela (emenda
            // seca do print 25/12 21:17) nem pessoa nitida
            // gigante atras dos controles.
            if (sceneBlur != null) {
                float over = Math.max(w, h) * 0.22f;
                drawCover(c, sceneBlur, -over, -over,
                        w + over, h + over, a255);
            }
            int layer = c.saveLayer(0, 0, w, h, null);
            int save = c.save();
            float cx = w / 2f, cy = h / 2f;
            c.translate(cx + artPanX * w, cy + artPanY * h);
            c.rotate(artRot);
            float tiltScale = (float) Math.cos(
                    Math.toRadians(artTilt));
            float coverZoom = Math.max(1.03f, artZoom);
            c.scale(coverZoom * Math.max(0.92f, tiltScale),
                    coverZoom);
            c.translate(-cx, -cy);
            drawCover(c, sceneArt, 0, 0, w, h, a255);
            if (artShine > -1f && artShine < 1f) {
                float bx = (artShine + 1f) / 2f * w;
                float bw = w * 0.42f;
                paint.setShader(new LinearGradient(
                        bx - bw, 0, bx + bw, h,
                        new int[]{alpha(Color.WHITE, 0),
                            alpha(Color.WHITE,
                                Math.round(a255 * 0.16f)),
                            alpha(Color.WHITE, 0)},
                        new float[]{0f, 0.5f, 1f},
                        Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, paint);
                paint.setShader(null);
            }
            c.restoreToCount(save);
            // Mascara: nitida ate ~30% da altura, some por
            // completo aos ~62%, onde entram titulo/letra.
            // Em paisagem o fade vai da esquerda pra direita.
            if (landscape) {
                maskPaint.setShader(new LinearGradient(
                        0, 0, w, 0,
                        new int[]{0xFF000000, 0xFF000000,
                            0xB4000000, 0x46000000, 0x00000000},
                        new float[]{0f, 0.34f, 0.50f, 0.62f,
                            0.74f},
                        Shader.TileMode.CLAMP));
            } else {
                maskPaint.setShader(new LinearGradient(
                        0, 0, 0, h,
                        new int[]{0xFF000000, 0xFF000000,
                            0xD9000000, 0x73000000, 0x00000000},
                        new float[]{0f, 0.30f, 0.44f, 0.55f,
                            0.64f},
                        Shader.TileMode.CLAMP));
            }
            c.drawRect(0, 0, w, h, maskPaint);
            maskPaint.setShader(null);
            c.restoreToCount(layer);
            // Veu da cor derivada da capa fechando a metade
            // de baixo: cores vivas, texto legivel.
            int melt = meltColor(sceneArt, sceneBase);
            paint.setAlpha(a255);
            if (landscape) {
                paint.setShader(new LinearGradient(
                        0, 0, w, 0,
                        new int[]{alpha(melt, 0),
                            alpha(melt, 40),
                            alpha(melt, 140),
                            alpha(melt, 220),
                            alpha(melt, 248)},
                        new float[]{0f, 0.38f, 0.58f, 0.80f,
                            1f},
                        Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, paint);
            } else {
                paint.setShader(new LinearGradient(
                        0, 0, 0, h,
                        new int[]{alpha(melt, 0),
                            alpha(melt, 0),
                            alpha(melt, 84),
                            alpha(melt, 168),
                            alpha(melt, 218),
                            alpha(melt, 242)},
                        new float[]{0f, 0.34f, 0.52f, 0.66f,
                            0.84f, 1f},
                        Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, paint);
            }
            // Veu curto no topo pra chevron/album/menu
            // lerem sobre qualquer capa.
            paint.setShader(new LinearGradient(
                    0, 0, 0, h * 0.16f,
                    new int[]{alpha(Color.BLACK,
                            Math.round(a255 * 0.38f)),
                        alpha(Color.BLACK, 0)},
                    new float[]{0f, 1f},
                    Shader.TileMode.CLAMP));
            c.drawRect(0, 0, w, h * 0.16f, paint);
            paint.setShader(null);
            paint.setAlpha(255);
            return;
        }
        // Demais presets com capa aqui (disco): cartao
        // contido, sem esticar pra tela inteira.
        if (drawArt && sceneArt != null && !artHidden) {
            float side = landscape
                ? Math.min(h * 0.78f, w * 0.42f)
                : Math.min(w * 0.86f, h * 0.42f);
            float left = landscape ? w * 0.04f : (w - side) / 2f;
            float topCard = landscape ? (h - side) / 2f
                : h * 0.055f;
            float radius = discArt ? side / 2f
                : side * 0.045f;
            RectF card = new RectF(left, topCard,
                left + side, topCard + side);
            // Sombra suave em camadas: a antiga, solida e
            // deslocada, virava a faixa cinza dura embaixo
            // da capa do Legado (print de 24/12).
            paint.setShader(null);
            paint.setColor(Color.BLACK);
            for (int i = 3; i >= 1; i--) {
                paint.setAlpha(Math.round(a255 * 0.07f));
                RectF shadow = new RectF(card);
                float grow = side * 0.012f * i;
                shadow.inset(-grow, -grow);
                shadow.offset(0, side * 0.010f * i);
                c.drawRoundRect(shadow, radius + grow,
                        radius + grow, paint);
            }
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
            // Disco recorta em circulo por desenho; os
            // outros mostram a capa inteira, sem crop.
            if (discArt) drawCover(c, sceneArt, left,
                    topCard, left + side, topCard + side,
                    a255);
            else drawContain(c, sceneArt, left, topCard,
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
            if (!discArt) {
                paint.setShader(null);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(Math.max(1f, side * 0.002f));
                paint.setColor(light ? Color.BLACK : Color.WHITE);
                paint.setAlpha(Math.round(a255 * 0.14f));
                c.drawRoundRect(card, radius, radius, paint);
                paint.setStyle(Paint.Style.FILL);
                paint.setAlpha(255);
            }
            if (discArt) {
                paint.setColor(Color.BLACK);
                paint.setAlpha(a255);
                c.drawCircle(left + side / 2f,
                        topCard + side / 2f, side * 0.09f, paint);
                paint.setColor(Color.WHITE);
                c.drawCircle(left + side / 2f,
                        topCard + side / 2f, side * 0.025f, paint);
                paint.setAlpha(255);
            }
        }
    }

    @Override protected void onSizeChanged(int w, int h,
            int ow, int oh) {
        super.onSizeChanged(w, h, ow, oh);
        ambientDirty = true;
    }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        if (ambientOnly) {
            int w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            if (ambientDirty || ambientCache == null) {
                int cw = 480;
                int ch = Math.max(1, Math.min(480,
                    Math.round(480f * h / w)));
                if (ambientCache == null
                        || ambientCache.getWidth() != cw
                        || ambientCache.getHeight() != ch)
                    ambientCache = Bitmap.createBitmap(cw, ch,
                        Bitmap.Config.ARGB_8888);
                drawAmbient(new Canvas(ambientCache), cw, ch,
                    blur, base, 1f);
                ambientDirty = false;
            }
            paint.setShader(null);
            if (fade < 1f && prevAmbientCache != null) {
                paint.setAlpha(255);
                dst.set(0, 0, w, h);
                c.drawBitmap(prevAmbientCache, null, dst, paint);
                paint.setAlpha(Math.round(255f * fade));
            } else paint.setAlpha(255);
            dst.set(0, 0, w, h);
            c.drawBitmap(ambientCache, null, dst, paint);
            paint.setAlpha(255);
            return;
        }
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
