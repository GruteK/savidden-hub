package se.grutek.hjalp;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * En ruta över hela skärmen med stor text och en stor knapp: Hitta plattan och meddelanden (Niklas 2026-12-27). Den ligger som ett fönster ovanpå allt,
 * även i kioskläget där appen inte får öppna en egen sida. Är skärmen låst syns inte fönstret, så då visas samma sak även av Over ovanpå låset.
 */
final class Ruta {
    private static final Handler H = new Handler(Looper.getMainLooper());
    private static final Map<String, Ruta> OPPNA = new ConcurrentHashMap<>();

    private final Context c;
    private final String typ, rubrik, text, knapp;
    private final Runnable tryckt;
    private View fonster;
    private Over sida;

    private Ruta(Context c, String typ, String rubrik, String text, String knapp, Runnable tryckt) {
        this.c = c; this.typ = typ; this.rubrik = rubrik; this.text = text; this.knapp = knapp; this.tryckt = tryckt;
    }

    static Ruta oppen(String typ) { return typ == null ? null : OPPNA.get(typ); }

    /** Ersätter en ruta av samma typ. vaken = så länge skärmen hålls tänd, 0 = skärmen lämnas som den är. */
    static void visa(Context c, String typ, String rubrik, String text, String knapp, long vaken, Runnable tryckt) {
        stang(typ);
        Ruta r = new Ruta(c.getApplicationContext(), typ, rubrik, text, knapp, tryckt);
        OPPNA.put(typ, r);
        if (vaken > 0) tand(r.c, vaken);
        H.post(r::oppna);
    }

    static void stang(String typ) {
        Ruta r = OPPNA.remove(typ);
        if (r != null) H.post(r::bort);
    }

    @SuppressWarnings("deprecation")
    private static void tand(Context c, long ms) {
        c.getSystemService(PowerManager.class).newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "hjalp:ruta").acquire(ms);
    }

    private void oppna() {
        if (OPPNA.get(typ) != this) return;
        if (Settings.canDrawOverlays(c)) try {
            WindowManager.LayoutParams p = new WindowManager.LayoutParams(-1, -1, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.OPAQUE);
            p.setFitInsetsTypes(0);
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            View v = bygg(c);
            c.getSystemService(WindowManager.class).addView(v, p);
            fonster = v;
        } catch (RuntimeException e) { Log.w("Fjarrhjalp", "Rutan: " + e); }
        if (!c.getSystemService(KeyguardManager.class).isKeyguardLocked()) return;
        try { c.startActivity(new Intent(c, Over.class).putExtra("typ", typ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION)); }
        catch (RuntimeException e) { Log.w("Fjarrhjalp", "Över låset: " + e); }   // rutan syns när skärmen låses upp
    }

    private void bort() {
        if (fonster != null) try { c.getSystemService(WindowManager.class).removeView(fonster); } catch (RuntimeException e) { Log.w("Fjarrhjalp", "Rutan: " + e); }
        fonster = null;
        if (sida != null) sida.finish();
        sida = null;
    }

    void sida(Over o) { sida = o; }

    /** Syns rutan för den som tittar på skärmen? */
    static boolean syns(String typ) { Ruta r = OPPNA.get(typ); return r != null && (r.fonster != null || r.sida != null); }

    View bygg(Context c) {
        float d = c.getResources().getDisplayMetrics().density;
        boolean stor = c.getResources().getConfiguration().smallestScreenWidthDp >= 600;   // plattor
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        int kant = Math.round(32 * d);
        l.setPadding(kant, kant * 2, kant, kant * 2);
        l.addView(rad(c, rubrik, stor ? 30 : 22, "#C9D8E6"));
        l.addView(rad(c, text, stor ? 64 : 40, "#FFFFFF"));
        Button b = new Button(c);
        b.setText(knapp);
        b.setAllCaps(false);
        b.setTextSize(stor ? 44 : 32);
        b.setTextColor(Color.parseColor("#24405A"));
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.WHITE);
        g.setCornerRadius(24 * d);
        b.setBackground(g);
        b.setPadding(kant * 2, kant / 2, kant * 2, kant / 2);
        b.setOnClickListener(v -> { stang(typ); tryckt.run(); });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2);
        p.topMargin = kant;
        l.addView(b, p);
        ScrollView s = new ScrollView(c);
        s.setFillViewport(true);
        s.setBackgroundColor(Color.parseColor("#24405A"));
        s.addView(l);
        return s;
    }

    private static TextView rad(Context c, String t, int sp, String farg) {
        TextView v = new TextView(c);
        v.setText(t);
        v.setTextSize(sp);
        v.setTextColor(Color.parseColor(farg));
        v.setGravity(Gravity.CENTER);
        v.setPadding(0, 12, 0, 12);
        return v;
    }
}
