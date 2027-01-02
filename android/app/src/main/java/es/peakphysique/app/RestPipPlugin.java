package es.peakphysique.app;

import android.app.AppOpsManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Process;
import android.util.Log;
import android.util.Rational;
import android.view.View;
import android.view.ViewGroup;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * Ventana flotante del entreno («imagen en imagen»): al minimizar la app con un entreno en marcha queda una ventanita
 * con el ejercicio y el descanso. La web manda qué enseñar (js/ventana.js → update) y recibe los toques (evento
 * «action»: minus, plus, skip, done) y cuándo entra o sale de la ventana (evento «mode»).
 * La cuenta atrás la pinta RestPipView, sin depender de la página. No necesita ningún permiso.
 */
@CapacitorPlugin(name = "RestPip")
public class RestPipPlugin extends Plugin {
    static final String ACTION = "es.peakphysique.app.PIP_ACTION";
    private RestPipView view;
    private BroadcastReceiver receiver;
    private boolean active = false, done = false;
    private int frozen = 0;

    @Override
    public void load() {
        view = new RestPipView(getContext());
        view.setVisibility(View.GONE);
        view.onPhase = this::applyParams;   // al acabar el descanso cambian los botones
        ((ViewGroup) getActivity().findViewById(android.R.id.content)).addView(view,
                new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                JSObject o = new JSObject();
                o.put("a", i.getStringExtra("a"));
                notifyListeners("action", o);
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) { }
    }

    private boolean supported() {
        return getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    /** update({active, ex, big, sub, next, end, done, warn}) — end: fin del descanso en ms (0 = sin descanso). */
    @PluginMethod
    public void update(PluginCall call) {
        final boolean a = Boolean.TRUE.equals(call.getBoolean("active", false));
        final boolean d = Boolean.TRUE.equals(call.getBoolean("done", false));
        final Double end = call.getDouble("end", 0.0), warn = call.getDouble("warn", 20000.0);
        final String ex = call.getString("ex", ""), big = call.getString("big", ""), sub = call.getString("sub", ""), next = call.getString("next", "");
        getActivity().runOnUiThread(() -> {
            active = a;
            done = d;
            view.set(ex, big, sub, next, end == null ? 0 : end.longValue(), warn == null ? 20000 : warn.longValue());
            applyParams();
            call.resolve();
        });
    }

    /** Para el diagnóstico de Perfil: ¿deja el sistema abrir la ventana? (Ajustes → Apps → Imagen en imagen) */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok = supported();
        try {
            AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            ok = ok && ops.checkOpNoThrow(AppOpsManager.OPSTR_PICTURE_IN_PICTURE, Process.myUid(), getContext().getPackageName()) == AppOpsManager.MODE_ALLOWED;
        } catch (Exception ignored) { }
        r.put("allowed", ok);
        call.resolve(r);
    }

    private PictureInPictureParams params() {
        List<RemoteAction> acts = new ArrayList<>();
        if (view.resting()) {
            acts.add(action(1, "minus", "Quitar 30 s"));
            acts.add(action(2, "plus", "Añadir 30 s"));
            acts.add(action(3, "skip", "Saltar descanso"));
        } else if (done) {
            acts.add(action(4, "done", "Serie hecha"));
        }
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new Rational(26, 15)).setActions(acts);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(active).setSeamlessResizeEnabled(false);
        return b.build();
    }

    private void applyParams() {
        if (!supported()) return;
        try { getActivity().setPictureInPictureParams(params()); } catch (Exception e) { Log.w("RestPip", "parámetros", e); }
    }

    private RemoteAction action(int req, String a, String title) {
        Intent i = new Intent(ACTION).setPackage(getContext().getPackageName()).putExtra("a", a);
        PendingIntent pi = PendingIntent.getBroadcast(getContext(), 7100 + req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new RemoteAction(Icon.createWithBitmap(icon(a)), title, title, pi);
    }

    /** Iconos en blanco: −30, +30, saltar y ✓. */
    private static Bitmap icon(String a) {
        int n = 96;
        Bitmap bm = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bm);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(Color.WHITE);
        if (a.equals("minus") || a.equals("plus")) {
            p.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
            p.setTextAlign(Paint.Align.CENTER);
            String t = a.equals("minus") ? "\u221230" : "+30";
            p.setTextSize(60);
            p.setTextSize(60 * Math.min(1.1f, 94 / p.measureText(t)));
            c.drawText(t, n / 2f, n / 2f - (p.ascent() + p.descent()) / 2, p);
        } else if (a.equals("skip")) {
            Path q = new Path();
            q.moveTo(20, 18); q.lineTo(20, 78); q.lineTo(64, 48); q.close();
            c.drawPath(q, p);
            c.drawRect(66, 18, 78, 78, p);
        } else {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(13);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeJoin(Paint.Join.ROUND);
            Path q = new Path();
            q.moveTo(18, 50); q.lineTo(39, 71); q.lineTo(78, 27);
            c.drawPath(q, p);
        }
        return bm;
    }

    /** El usuario sale de la app (gesto de inicio, recientes). Desde Android 12 la ventana se abre sola; antes, aquí. */
    void leaving() {
        if (!active || !supported()) return;
        freeze(true);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            try { getActivity().enterPictureInPictureMode(params()); } catch (Exception e) { Log.w("RestPip", "no se pudo abrir", e); }
        }
    }

    void modeChanged(boolean in) {
        view.setVisibility(in ? View.VISIBLE : View.GONE);
        view.tick();
        if (!in) freeze(false);
        JSObject o = new JSObject();
        o.put("pip", in);
        notifyListeners("mode", o);
    }

    @Override
    protected void handleOnResume() {
        if (!getActivity().isInPictureInPictureMode()) freeze(false);
    }

    /** La página conserva su tamaño mientras está la ventana: si se encogiera, perderías el sitio por donde ibas. */
    private void freeze(boolean on) {
        View w = getBridge().getWebView();
        ViewGroup.LayoutParams lp = w.getLayoutParams();
        if (on && frozen == 0 && w.getWidth() > 0) {
            frozen = 1;
            lp.width = w.getWidth();
            lp.height = w.getHeight();
            w.setLayoutParams(lp);
        } else if (!on && frozen == 1) {
            frozen = 0;
            lp.width = ViewGroup.LayoutParams.MATCH_PARENT;
            lp.height = ViewGroup.LayoutParams.MATCH_PARENT;
            w.setLayoutParams(lp);
        }
    }
}
