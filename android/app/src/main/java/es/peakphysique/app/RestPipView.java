package es.peakphysique.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.View;

/**
 * Contenido de la ventana flotante, dibujado a escala para que se lea igual a cualquier tamaño:
 * ejercicio · tiempo (azul; ámbar al final) o carga de la serie (verde) · qué toca · barra del descanso.
 */
class RestPipView extends View {
    private static final int BG = 0xFF0C1322, TXT = 0xFFF3F6FC, DIM = 0xFFB4BFD3, BLUE = 0xFF8FB0FF, AMBER = 0xFFFBBF24, GREEN = 0xFF34D399;
    private static final long GO_MS = 6000;   // «¡A por ella!» al acabar el descanso
    private final TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final Typeface bold = Typeface.create("sans-serif", Typeface.BOLD), medium = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    private String ex = "", big = "", sub = "", next = "";
    private long end = 0, total = 0, warn = 20000, goUntil = 0;
    private boolean wasResting = false;
    Runnable onPhase;
    private final Runnable tick = this::tick;

    RestPipView(Context c) { super(c); }

    boolean resting() { return end > System.currentTimeMillis(); }

    void set(String ex, String big, String sub, String next, long newEnd, long warn) {
        long now = System.currentTimeMillis();
        this.ex = ex; this.big = big; this.sub = sub; this.next = next; this.warn = warn;
        if (newEnd > now) {
            // Descanso nuevo: la barra parte de aquí. Si solo se ha cambiado (±30 s), crece si hace falta.
            total = resting() ? Math.max(total, newEnd - now) : newEnd - now;
            goUntil = 0;
            end = newEnd;
        } else {
            // La web da por terminado el descanso: si fue por tiempo (no saltado), se avisa
            if (end > 0 && goUntil == 0 && now >= end - 1200) goUntil = now + GO_MS;
            else if (end > now) goUntil = 0;
            end = 0;
        }
        wasResting = resting();
        tick();
    }

    /** Repinta cada segundo, pero solo mientras se ve la ventana. */
    void tick() {
        removeCallbacks(tick);
        long now = System.currentTimeMillis();
        if (wasResting && !resting()) {
            wasResting = false;
            if (goUntil == 0) goUntil = now + GO_MS;
            if (onPhase != null) onPhase.run();
        }
        invalidate();
        if (end > now) postDelayed(tick, getVisibility() == VISIBLE ? Math.max(20, (end - now) % 1000 + 5) : end - now + 5);
        else if (goUntil > now) postDelayed(tick, goUntil - now + 5);
    }

    private void line(Canvas c, String t, float size, Typeface f, int color, float mid, float maxW, boolean shrink, float x) {
        p.setTypeface(f);
        p.setTextSize(size);
        p.setColor(color);
        if (shrink && p.measureText(t) > maxW) p.setTextSize(size * maxW / p.measureText(t));
        String s = TextUtils.ellipsize(t, p, maxW + 1, TextUtils.TruncateAt.END).toString();
        c.drawText(s, x, mid - (p.ascent() + p.descent()) / 2, p);
    }

    @Override
    protected void onDraw(Canvas c) {
        long now = System.currentTimeMillis();
        boolean rest = end > now, go = !rest && goUntil > now;
        float k = Math.min(getWidth() / 416f, getHeight() / 240f), x = 26 * k, w = getWidth() - 2 * x, top = (getHeight() - 240 * k) / 2;
        long s = (long) Math.ceil((end - now) / 1000.0);
        int color = rest ? (end - now <= warn ? AMBER : BLUE) : GREEN;
        c.drawColor(BG);
        line(c, ex, 28 * k, bold, TXT, top + 42 * k, w, false, x);
        line(c, rest ? s / 60 + ":" + (s % 60 < 10 ? "0" : "") + s % 60 : go ? "¡A por ella!" : big, (rest ? 96 : 70) * k, bold, color, top + 120 * k, w, true, x);
        line(c, rest ? next : sub, 25 * k, medium, DIM, top + 194 * k, w, true, x);
        p.setColor(color);
        float f = rest && total > 0 ? Math.min(1f, (end - now) / (float) total) : 1f;
        c.drawRect(0, getHeight() - 9 * k, getWidth() * f, getHeight(), p);
    }
}
