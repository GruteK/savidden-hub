package se.grutek.hjalp;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Base64;

/** Frågar hubben efter uppdrag och kör dem ett i taget. Hubben bestämmer hur ofta: glest i vila, var fjärde sekund under hjälpen. */
public class Hjalp extends Service {
    private static final String LOGG = "Fjarrhjalp";
    private static final long REMSA_KVAR = 5 * 60000, ADB_KVAR = 10 * 60000, DYGN = 24 * 3600000L;

    private final Object vakt = new Object();
    private boolean vackt;
    private volatile boolean slut;
    private Lokal adb;
    private Thread trad;
    private TextView remsa;
    /** Senaste uppdraget medan någon hjälper till på skärmen, 0 när ingen gör det. */
    private long hjalpSenast;
    private final Handler h = new Handler(Looper.getMainLooper());

    static void starta(Context c) { c.startForegroundService(new Intent(c, Hjalp.class)); }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager m = getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("vila", "Fjärrhjälp väntar", NotificationManager.IMPORTANCE_MIN));
        m.createNotificationChannel(new NotificationChannel("hjalp", "Någon hjälper till", NotificationManager.IMPORTANCE_LOW));
        visaNotis(false);
        adb = new Lokal(this);
        trad = new Thread(this::slinga, "hjalp");
        trad.start();
    }

    @Override public int onStartCommand(Intent i, int f, int id) {
        visaNotis(remsa != null);
        synchronized (vakt) { vackt = true; vakt.notifyAll(); }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        slut = true;
        trad.interrupt();
        remsa(false);
        super.onDestroy();
    }

    private void visaNotis(boolean hjalper) {
        Notification n = new Notification.Builder(this, hjalper ? "hjalp" : "vila").setSmallIcon(R.drawable.notis).setOngoing(true)
                .setContentTitle(hjalper ? "Niklas hjälper till på skärmen" : "Fjärrhjälp väntar")
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Skarm.class), PendingIntent.FLAG_IMMUTABLE)).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
    }

    /** En remsa överst som inte går att trycka på. Den syns även i kioskläget, där notiser är dolda. */
    private void remsa(boolean pa) {
        h.post(() -> {
            if (pa == (remsa != null)) return;
            WindowManager w = getSystemService(WindowManager.class);
            try {
                if (!pa) { TextView v = remsa; remsa = null; w.removeView(v); visaNotis(false); return; }
                visaNotis(true);
                if (!Settings.canDrawOverlays(this)) return;
                TextView v = new TextView(this);
                v.setText("Niklas hjälper till");
                v.setTextColor(Color.WHITE);
                v.setTextSize(16);
                v.setPadding(48, 10, 48, 10);
                v.setBackgroundColor(Color.parseColor("#CC24405A"));
                WindowManager.LayoutParams p = new WindowManager.LayoutParams(-2, -2, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT);
                p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
                p.alpha = 0.8f;   // över 0,8 stoppar Android tryck som går igenom rutan
                w.addView(v, p);
                remsa = v;
            } catch (Exception e) { Log.w(LOGG, "Remsan: " + e); }
        });
    }

    /* ---------------- Slingan ---------------- */

    private void slinga() {
        SharedPreferences sp = Plats.sp(this);
        PowerManager.WakeLock vaken = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hjalp:arbete");
        vaken.setReferenceCounted(false);
        JSONObject svar = egenUppdateringKlar(sp);
        int fel = 0;
        while (!slut) {
            long vanta;
            vaken.acquire(5 * 60000);
            try {
                JSONObject r = fraga(svar);
                svar = null;
                fel = 0;
                sp.edit().putString("status", r.optString("status")).putLong("kontakt", System.currentTimeMillis()).apply();
                vanta = Math.max(3, Math.min(3600, r.optInt("nasta", 180))) * 1000L;
                // Hubbens nyckel tas emot en enda gång. Den går inte att byta härifrån, bara genom att installera om appen.
                if ("godkand".equals(r.optString("status")) && sp.getString("publik", "").isEmpty() && !r.optString("publik").isEmpty())
                    sp.edit().putString("publik", r.getString("publik")).commit();
                if (r.has("p") && !sp.getString("publik", "").isEmpty()) { svar = utfor(r.getString("p"), r.getString("s"), sp); vanta = 0; }
                else dagligKoll(sp);
            } catch (Exception e) {
                Log.w(LOGG, "Hubben: " + e);
                // Ett svar som inte gick fram skickas igen. Inget nät: fråga glesare efter hand.
                vanta = Math.min(300, 10L << Math.min(5, fel++)) * 1000;
            }
            long nu = System.currentTimeMillis();
            if (nu - hjalpSenast >= REMSA_KVAR) avslutaHjalp();
            else vanta = Math.min(vanta, hjalpSenast + REMSA_KVAR - nu);   // skärmen ska bli som vanligt i tid även när hubben frågas glest
            if (nu - adb.anvand > ADB_KVAR) adb.stang();
            vaken.release();
            if (vanta > 0) vila(vanta);
        }
        adb.stang();
        if (vaken.isHeld()) vaken.release();
    }

    /** Väntar, men låter ett larm väcka enheten om den sover. */
    private void vila(long ms) {
        if (ms > 30000) {
            PendingIntent p = PendingIntent.getBroadcast(this, 0, new Intent(this, Start.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + ms, p);
        }
        synchronized (vakt) {
            try { if (!vackt) vakt.wait(ms); } catch (InterruptedException ignored) { }
            vackt = false;
        }
    }

    private void avslutaHjalp() {
        hjalpSenast = 0;
        remsa(false);
        Lugn.satt(this, false);
    }

    private JSONObject utfor(String p, String s, SharedPreferences sp) throws Exception {
        long n = new JSONObject(p).optLong("n");
        JSONObject ut = new JSONObject().put("n", n);
        try {
            Brev u = Brev.oppna(p, s, sp.getString("publik", ""), Plats.hash(this).substring(0, 16), sp.getLong("n", 0), System.currentTimeMillis());
            sp.edit().putLong("n", u.n).commit();   // sparas först: ett uppdrag körs aldrig två gånger
            if ("slut".equals(u.typ)) { avslutaHjalp(); adb.stang(); return ut.put("ok", true).put("text", "Hjälpen är avslutad. Skärmen är som vanligt igen."); }
            boolean skarmen = !"adb".equals(u.typ) && !"uppdatera".equals(u.typ);
            if (skarmen || hjalpSenast > 0) hjalpSenast = System.currentTimeMillis();
            if (skarmen) { remsa(true); Lugn.satt(this, true); }
            Uppdrag.Svar r = new Uppdrag(this, adb).kor(u);
            if (r.senare) { Thread.sleep(60000); throw new java.io.IOException("Hjälpappen byttes inte ut"); }
            ut.put("ok", r.ok).put("text", r.text);
            if (r.bild != null) ut.put("bild", r.bild).put("b", r.b).put("h", r.h);
        } catch (Exception e) {
            Log.w(LOGG, "Uppdrag: " + e);
            ut.put("ok", false).put("text", e.getMessage() == null ? e.toString() : e.getMessage());
        }
        return ut;
    }

    private JSONObject egenUppdateringKlar(SharedPreferences sp) {
        long n = sp.getLong("nyN", 0);
        if (n == 0) return null;
        try {
            long kod = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            boolean ok = kod == sp.getLong("nyKod", -1);
            return new JSONObject().put("n", n).put("ok", ok).put("text", ok ? "Hjälpappen är uppdaterad till 1." + kod : "Hjälpappen har kvar version 1." + kod);
        } catch (Exception e) { return null; } finally { sp.edit().remove("nyN").remove("nyKod").commit(); }
    }

    /** En gång per dygn: fungerar ADB fortfarande? Då syns ett fel i hubben innan hjälpen behövs. */
    private void dagligKoll(SharedPreferences sp) {
        long nu = System.currentTimeMillis();
        // Precis efter godkännandet startar ADB om, och då kan provet misslyckas fast allt är rätt: prova igen tills det går.
        boolean igen = !sp.getString("adbFel", "").isEmpty() && nu - sp.getLong("adbGodkand", 0) < 15 * 60000;
        if (!Lokal.behorig(this) || !igen && nu - sp.getLong("adbProvad", 0) < DYGN) return;
        sp.edit().putLong("adbProvad", nu).apply();
        String fel = "";
        try { if (adb.kor("echo hej", 100, 10000).kod != 0) fel = "ADB svarar fel"; } catch (Exception e) { fel = String.valueOf(e.getMessage()); }
        sp.edit().putString("adbFel", fel).putLong("adbKollad", nu).apply();
        adb.stang();
    }

    /* ---------------- Hubben ---------------- */

    private JSONObject fraga(JSONObject svar) throws Exception {
        SharedPreferences sp = Plats.sp(this);
        BatteryManager b = getSystemService(BatteryManager.class);
        JSONObject appar = new JSONObject();
        for (String a : Uppdrag.APPAR) try { appar.put(a, getPackageManager().getPackageInfo(a, 0).getLongVersionCode()); } catch (PackageManager.NameNotFoundException ignored) { }
        JSONObject q = new JSONObject().put("action", "fjarrhjalp").put("hemlig", Plats.hemlig(this))
                .put("modell", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE)
                .put("rsa", Base64.getEncoder().encodeToString(Nyckel.las(this).publik.getEncoded()))
                .put("batteri", b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)).put("laddar", b.isCharging())
                .put("wifi", Lokal.wifi(this)).put("behorig", Lokal.behorig(this)).put("remsa", Settings.canDrawOverlays(this))
                .put("adbFel", sp.getString("adbFel", "")).put("adbKollad", sp.getLong("adbKollad", 0)).put("appar", appar);
        if (svar != null) q.put("svar", svar);
        HttpURLConnection c = (HttpURLConnection) new URL(Plats.HUBB).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
        try {
            try (OutputStream o = c.getOutputStream()) { o.write(q.toString().getBytes("UTF-8")); }
            try (InputStream in = c.getInputStream()) {
                JSONObject r = new JSONObject(new String(in.readAllBytes(), "UTF-8"));
                if (!r.optBoolean("ok")) throw new java.io.IOException(r.optString("error", "okänt fel"));
                return r.getJSONObject("data");
            }
        } finally { c.disconnect(); }
    }
}
