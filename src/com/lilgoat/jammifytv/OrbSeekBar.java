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
    public void setAppleStyle(boolean v) {
        appleStyle = v; invalidate();
    }

    public OrbSeekBar(Context ctx) {
        super(ctx);
        setFocusable(false);
        setProgressDrawable(null);
        setThumb(null);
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

        track.setColor(background);
        track.setStrokeWidth(Math.max(2f, 1.9f * density));
        c.drawLine(left, cy, right, cy, track);
        if (appleStyle) {
            // Apple Music TV: linha fina, parte tocada clara e
            // um risquinho vertical na posicao. Sem onda, sem
            // bolinha animada (pedido dele 19/12).
            track.setColor(foreground);
            track.setStrokeWidth(Math.max(3f, 2.4f * density));
            c.drawLine(left, cy, x, cy, track);
            track.setStrokeWidth(Math.max(3.5f, 3f * density));
            float tick = 11f * density;
            c.drawLine(x, cy - tick, x, cy + tick, track);
            return;
        }

        if (playing && isShown()) {
            long now = System.currentTimeMillis();
            if (lastFrame > 0L) {
                float dt = Math.min(80L, now - lastFrame) / 1000f;
                phase += dt * 5.2f;
            }
            lastFrame = now;
            postInvalidateDelayed(33L);
        } else {
            lastFrame = 0L;
        }

        wave.setColor(foreground);
        wave.setStrokeWidth(Math.max(3.5f, 3.1f * density));
        float amp = Math.min(h * 0.30f, 5.6f * density);
        float wavelength = Math.max(22f, 16f * density);
        path.reset();
        if (x - left < 2f) {
            c.drawCircle(left, cy, Math.max(3f, 2.4f * density), wave);
            return;
        }
        int steps = Math.max(8, (int) ((x - left) / Math.max(2f, density)));
        for (int i = 0; i <= steps; i++) {
            float px = left + (x - left) * i / (float) steps;
            float envelope = Math.min(1f,
                Math.min(px - left, x - px) / Math.max(8f, wavelength * 0.55f));
            float py = cy + (float) Math.sin(
                ((px - left) / wavelength) * Math.PI * 2.0 + phase)
                * amp * Math.max(0.18f, envelope);
            if (i == 0) path.moveTo(px, py);
            else path.lineTo(px, py);
        }
        c.drawPath(path, wave);
        // Ponta arredondada maior, como o marcador da referencia.
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setColor(foreground);
        dot.setStyle(Paint.Style.FILL);
        c.drawCircle(x, cy, Math.max(4f, 3.4f * density), dot);
    }
}
