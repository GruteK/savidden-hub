package se.grutek.savidden;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;

/**
 * Notiserna. Android kör jobbet ungefär varje halvtimme när det finns nät, glesare när telefonen vilar. Det duger för batteriet och elpriset
 * men inte för brandvarnare: de kommer som push (Brand, Push) och jobbet är bara reserv. Körs bara när någon notis är påslagen i appens inställningar.
 */
public class Koll extends JobService {
    private static final int JOBB = 1, NOTIS_PRIS = 1;

    static void planera(Context c) {
        SharedPreferences sp = Installningar.sp(c);
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (!sp.getBoolean("notisLarm", false) && !sp.getBoolean("notisPris", false) && !sp.getBoolean("notisRapport", false) && !sp.getBoolean("notisBrand", false)) { s.cancel(JOBB); return; }
        if (s.getPendingJob(JOBB) != null) return;
        s.schedule(new JobInfo.Builder(JOBB, new ComponentName(c, Koll.class)).setPeriodic(30 * 60000).setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
    }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            try { hamta(this); } catch (Exception e) { Log.w("Savidden", "Notiserna: " + e); }
            jobFinished(p, false);
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters p) { return false; }

    /** Hämtar larm och priser. Används även av rutan i snabbinställningarna. */
    static void hamta(Context c) throws Exception {
        SharedPreferences sp = Installningar.sp(c);
        String nyckel = sp.getString("token", "");
        if (nyckel.isEmpty()) return;
        if (sp.getBoolean("notisBrand", false)) try { Brand.anmal(c, false); } catch (Exception e) { Log.w("Savidden", "Brandlarmet: " + e); }
        JSONObject r = fraga(new JSONObject().put("action", "appnotis").put("token", nyckel));
        if (r.optInt("status") == 401) {   // utloggad: sluta fråga tills någon loggat in i appen igen
            Brand.utloggad(c);
            if (nyckel.equals(sp.getString("token", ""))) sp.edit().remove("token").apply();
            return;
        }
        if (!r.optBoolean("ok")) throw new IOException(r.optString("error"));
        JSONObject d = r.getJSONObject("data");
        if (d.optJSONObject("priser") != null) sp.edit().putString("priser", d.getJSONObject("priser").toString()).apply();
        if (sp.getBoolean("notisLarm", false)) larm(c, sp, d.optJSONArray("larm"));
        if (sp.getBoolean("notisRapport", false)) rapporter(c, sp, d.optJSONArray("rapporter"));
        if (sp.getBoolean("notisPris", false)) pris(c, sp);
    }

    static JSONObject fraga(JSONObject q) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(BuildConfig.API).openConnection();
        h.setConnectTimeout(20000);
        h.setReadTimeout(40000);
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
        try {
            try (OutputStream o = h.getOutputStream()) { o.write(q.toString().getBytes("UTF-8")); }
            return new JSONObject(Skal.text(Skal.allt(h.getInputStream())));
        } finally { h.disconnect(); }
    }

    /** Ett larm ger en notis när det börjar. Den försvinner när larmet är över. */
    private static void larm(Context c, SharedPreferences sp, JSONArray lista) {
        Set<String> fore = sp.getStringSet("larmVisade", new HashSet<>()), nu = new HashSet<>();
        NotificationManager m = kanaler(c);
        for (int i = 0; lista != null && i < lista.length(); i++) {
            JSONObject a = lista.optJSONObject(i);
            if (a == null) continue;
            String id = a.optString("id") + "|" + a.optString("since");
            nu.add(id);
            if (!fore.contains(id)) m.notify(id, 0, notis(c, "larm", "Larm från hubben", a.optString("msg"), "now"));
        }
        for (String id : fore) if (!nu.contains(id)) m.cancel(id, 0);
        sp.edit().putStringSet("larmVisade", nu).apply();
    }

    /** Ronnys felrapporter, bara till ägaren (Niklas 2026-12-27). Notisen försvinner när rapporten är läst i hubben. Saknas listan gick den inte att läsa: rör inget. */
    private static void rapporter(Context c, SharedPreferences sp, JSONArray lista) {
        if (lista == null) return;
        Set<String> fore = sp.getStringSet("rapportVisade", new HashSet<>()), nu = new HashSet<>();
        NotificationManager m = kanaler(c);
        for (int i = 0; i < lista.length(); i++) {
            JSONObject r = lista.optJSONObject(i);
            if (r == null) continue;
            String id = "rapport|" + r.optString("id");
            nu.add(id);
            if (!fore.contains(id)) m.notify(id, 0, notis(c, "rapport", r.optBoolean("beta") ? "Felrapport från betasidan" : "Ronny har rapporterat ett fel", r.optString("text"), "fjarrhjalp"));
        }
        for (String id : fore) if (!nu.contains(id)) m.cancel(id, 0);
        sp.edit().putStringSet("rapportVisade", nu).apply();
    }

    /** En gång om dagen, när morgondagens priser har kommit. */
    private static void pris(Context c, SharedPreferences sp) {
        LocalDate idag = LocalDate.now(Elpris.ZON);
        if (idag.toString().equals(sp.getString("prisDag", ""))) return;
        String t = new Elpris(sp.getString("priser", "")).imorgon(idag);
        if (t.isEmpty()) return;
        kanaler(c).notify(NOTIS_PRIS, notis(c, "elpris", "Elpriset i morgon", t, "el"));
        sp.edit().putString("prisDag", idag.toString()).apply();
    }

    private static NotificationManager kanaler(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("larm", "Larm från hubben", NotificationManager.IMPORTANCE_HIGH));
        m.createNotificationChannel(new NotificationChannel("elpris", "Morgondagens elpris", NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel("rapport", "Ronny rapporterar fel", NotificationManager.IMPORTANCE_HIGH));
        return m;
    }

    static PendingIntent oppna(Context c, String flik) {
        return PendingIntent.getActivity(c, flik.hashCode(), new Intent(c, Skarm.class).putExtra("flik", flik), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static Notification notis(Context c, String kanal, String rubrik, String text, String flik) {
        return new Notification.Builder(c, kanal).setSmallIcon(R.drawable.blixt).setContentTitle(rubrik).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(oppna(c, flik)).setAutoCancel(true).build();
    }
}
