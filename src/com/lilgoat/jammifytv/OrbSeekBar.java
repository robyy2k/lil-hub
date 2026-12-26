package com.lilgoat.jammifytv;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import android.widget.SeekBar;

/**
 * Barra de progresso do player de musica do celular: trecho ja
 * ouvido em onda (como na referencia visual aprovada), restante
 * reto e fino. A onda anda enquanto toca e para ao pausar.
 * Desenho proprio, sem codigo de terceiros.
 */
public class OrbSeekBar extends SeekBar {
    private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wave = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private int foreground = Color.BLACK;
    private int background = 0x55000000;
    private boolean playing = false;
    private float phase = 0f;
    private long lastFrame = 0L;
    private boolean scrubbing = false;
    private boolean appleStyle = false;
    // wave (legado) | thin | straight | hairline.
    private String progressMode = "wave";
    public void setAppleStyle(boolean v) {
        appleStyle = v;
        if (v) progressMode = "thin";
        invalidate();
    }
    public void setProgressMode(String mode) {
        progressMode = mode == null ? "wave" : mode;
        appleStyle = "thin".equals(progressMode);
        invalidate();
    }
    public String getProgressMode() { return progressMode; }

    public OrbSeekBar(Context ctx) {
        super(ctx);
        setFocusable(false);
        setProgressDrawable(null);
        // Thumb do sistema fora: ele virava o circulo
        // gigante do print do Deck. So o ponto desenhado.
        setThumb(new android.graphics.drawable.ColorDrawable(
                Color.TRANSPARENT));
        setThumbOffset(0);
        setSplitTrack(false);
        track.setStyle(Paint.Style.STROKE);
        track.setStrokeCap(Paint.Cap.ROUND);
        wave.setStyle(Paint.Style.STROKE);
        wave.setStrokeCap(Paint.Cap.ROUND);
        wave.setStrokeJoin(Paint.Join.ROUND);
    }

    public void setColors(int fg, int bg) {
        foreground = fg;
        background = bg;
        invalidate();
    }

    public void setPlaying(boolean value) {
        if (playing == value) return;
        playing = value;
        lastFrame = 0L;
        invalidate();
    }

    public boolean isScrubbing() { return scrubbing; }

    @Override public boolean onTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN
                || action == MotionEvent.ACTION_MOVE) {
            scrubbing = true;
            if (getParent() != null)
                getParent().requestDisallowInterceptTouchEvent(true);
        } else if (action == MotionEvent.ACTION_UP
                || action == MotionEvent.ACTION_CANCEL) {
            scrubbing = false;
            if (getParent() != null)
                getParent().requestDisallowInterceptTouchEvent(false);
        }
        return super.onTouchEvent(e);
    }

    @Override protected synchronized void onDraw(Canvas c) {
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;
        float left = getPaddingLeft();
        float right = w - getPaddingRight();
        if (right <= left) return;
        float cy = h / 2f;
        float density = getResources().getDisplayMetrics().density;
        float fraction = getMax() > 0
            ? Math.max(0f, Math.min(1f, getProgress() / (float) getMax()))
            : 0f;
        float x = left + (right - left) * fraction;

        if (!"wave".equals(progressMode)) {
            track.setColor(background);
            track.setStrokeWidth(Math.max(2f, 1.9f * density));
            c.drawLine(left, cy, right, cy, track);
            // Editorial/Vinil fina, Deck/Split reta, AMOLED
            // hairline de 2dp. Onda so no classico/legado.
            boolean hairline = "hairline".equals(progressMode);
            track.setColor(foreground);
            track.setStrokeWidth(hairline
                ? Math.max(2f, 2f * density)
                : Math.max(3f, 2.4f * density));
            c.drawLine(left, cy, x, cy, track);
            if (!hairline) {
                // Ponto pequeno em todos os modos retos:
                // o traco vertical do thin virava a cruz
                // estranha do print do Vinil.
                Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
                dot.setColor(foreground);
                dot.setStyle(Paint.Style.FILL);
                c.drawCircle(x, cy,
                    Math.max(4f, 3.2f * density), dot);
            }
            return;
        }

        if (playing && isShown()) {
            long now = System.currentTimeMillis();
            if (lastFrame > 0L) {
                float dt = Math.min(80L, now - lastFrame) / 1000f;
                phase += dt * 2.1f;
            }
            lastFrame = now;
            postInvalidateDelayed(33L);
        } else {
            lastFrame = 0L;
        }

        // Onda na barra INTEIRA (previa F): restante apagado
        // ondulando atras, trecho ouvido em branco por cima.
        // Onda baixa e larga, como na referencia: a
        // anterior (amplitude/frequencia altas) virava
        // rabisco no print dele.
        float amp = Math.min(h * 0.17f, 3.1f * density);
        float wavelength = Math.max(64f, 44f * density);
        wave.setStrokeWidth(Math.max(3f, 2.6f * density));
        drawWave(c, left, right, left, cy, amp, wavelength,
            background);
        if (x - left >= 2f)
            drawWave(c, left, x, left, cy, amp, wavelength,
                foreground);
        wave.setColor(foreground);
        // Bolinha EXATAMENTE sobre a curva da onda neste
        // frame: mesma funcao/fase do desenho (a onda anda
        // enquanto toca e a bolinha sobe/desce com ela).
        // Antes ela ficava no centro fixo e flutuava fora
        // da linha (print dele 25/12 21:53).
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setColor(foreground);
        dot.setStyle(Paint.Style.FILL);
        c.drawCircle(x, waveY(x, left, cy, amp, wavelength),
            Math.max(5f, 4.2f * density), dot);
    }

    /** Altura da onda em px: unica fonte da curva, usada
     *  pelo desenho e pela bolinha do progresso. */
    private float waveY(float px, float origin, float cy,
            float amp, float wavelength) {
        float envelope = Math.min(1f,
            (px - origin) / Math.max(8f, wavelength * 0.55f));
        return cy + (float) Math.sin(
            ((px - origin) / wavelength)
                * Math.PI * 2.0 + phase)
            * amp * Math.max(0.35f, Math.min(1f, envelope));
    }

    private void drawWave(Canvas c, float from, float to,
            float origin, float cy, float amp,
            float wavelength, int color) {
        if (to - from < 2f) return;
        wave.setColor(color);
        path.reset();
        int steps = Math.max(8,
            (int) ((to - from) / Math.max(2f,
                getResources().getDisplayMetrics().density)));
        for (int i = 0; i <= steps; i++) {
            float px = from + (to - from) * i / (float) steps;
            float py = waveY(px, origin, cy, amp, wavelength);
            if (i == 0) path.moveTo(px, py);
            else path.lineTo(px, py);
        }
        c.drawPath(path, wave);
    }
}
