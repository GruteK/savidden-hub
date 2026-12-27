package se.grutek.hjalp;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

/**
 * Hälsokollen på Ronnys platta (Niklas 2026-12-27). Niklas ställer in plattan och sparar läget med ett signerat uppdrag. En gång per natt, mellan två och
 * fem med släckt skärm, jämförs plattan med det och det som ändrats rättas: ljud och ljusstyrka höjs om de blivit lägre men sänks aldrig, textstorleken blir
 * den sparade. Inget annat rörs. Inget hörs och skärmen tänds inte. Ljudet rättas utan ADB, resten kräver wifi.
 */
final class Halsa {
    private static final int MAX_LOGG = 5;
    private static final String LJUS = "screen_brightness", LJUS_SJALV = "screen_brightness_mode", TEXT = "font_scale";
    private Halsa() { }

    private static JSONObject nu(Context c) throws JSONException {
        AudioManager m = c.getSystemService(AudioManager.class);
        return new JSONObject().put("ljud", m.getStreamVolume(AudioManager.STREAM_MUSIC)).put("ljudMax", m.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
                .put("ring", m.getStreamVolume(AudioManager.STREAM_RING)).put("ringMax", m.getStreamMaxVolume(AudioManager.STREAM_RING))
                .put("sjalv", Settings.System.getInt(c.getContentResolver(), LJUS_SJALV, 0)).put("ljus", Settings.System.getInt(c.getContentResolver(), LJUS, -1))
                .put("text", Math.round(Settings.System.getFloat(c.getContentResolver(), TEXT, 1) * 100));
    }

    /** Uppdraget från hubben: spara läget som det är nu och slå på kollen, eller stäng av den. */
    static String spara(Context c, boolean pa) throws Exception {
        SharedPreferences.Editor e = Plats.sp(c).edit();
        if (!pa) { e.remove("halsaMal").remove("halsaNatt").remove("halsaLogg").remove("halsaTid").commit(); return "Hälsokollen är av."; }
        JSONObject n = nu(c);
        e.putString("halsaMal", n.toString()).remove("halsaNatt").commit();
        return "Läget är sparat: " + text(n) + ". Det kontrolleras varje natt.";
    }

    static String text(JSONObject n) {
        return "medieljud " + n.optInt("ljud") + " av " + n.optInt("ljudMax") + ", ringsignal " + n.optInt("ring") + " av " + n.optInt("ringMax")
                + (n.optInt("sjalv") == 1 ? ", automatisk ljusstyrka" : ", ljusstyrka " + n.optInt("ljus")) + ", textstorlek " + n.optInt("text") + " %";
    }

    /** Vad som ska rättas, som nycklar i målet. */
    static List<String> skillnad(JSONObject mal, JSONObject nu) {
        List<String> l = new ArrayList<>();
        if (nu.optInt("ljud") < mal.optInt("ljud")) l.add("ljud");
        if (nu.optInt("ring") < mal.optInt("ring")) l.add("ring");
        if (nu.optInt("sjalv") != mal.optInt("sjalv")) l.add("sjalv");
        // Med automatisk ljusstyrka ändrar Android själv värdet hela tiden
        if (mal.optInt("sjalv") == 0 && nu.optInt("ljus") < mal.optInt("ljus")) l.add("ljus");
        if (nu.optInt("text") != mal.optInt("text")) l.add("text");
        return l;
    }

    /** Hubben får se det sparade läget och vad som rättats de senaste gångerna. null när kollen är av. */
    static JSONObject lage(Context c) throws JSONException {
        SharedPreferences sp = Plats.sp(c);
        String mal = sp.getString("halsaMal", "");
        return mal.isEmpty() ? null : new JSONObject().put("mal", text(new JSONObject(mal))).put("tid", sp.getLong("halsaTid", 0)).put("logg", new JSONArray(sp.getString("halsaLogg", "[]")));
    }

    static boolean natt(int timme) { return timme >= 2 && timme < 5; }

    /** Är det dags? Högst en lyckad koll per natt och tre försök. */
    static boolean dags(Context c) {
        SharedPreferences sp = Plats.sp(c);
        Calendar k = Calendar.getInstance();
        if (sp.getString("halsaMal", "").isEmpty() || !natt(k.get(Calendar.HOUR_OF_DAY)) || c.getSystemService(PowerManager.class).isInteractive()) return false;
        String[] f = sp.getString("halsaNatt", "").split(":");   // "dag:försök"
        return !f[0].equals(String.valueOf(k.get(Calendar.DAY_OF_YEAR))) || Integer.parseInt(f[1]) < 3;
    }

    static void kor(Context c, Lokal adb) {
        SharedPreferences sp = Plats.sp(c);
        String dag = String.valueOf(Calendar.getInstance().get(Calendar.DAY_OF_YEAR));
        String[] f = sp.getString("halsaNatt", "").split(":");
        int forsok = f[0].equals(dag) ? Integer.parseInt(f[1]) + 1 : 1;
        sp.edit().putString("halsaNatt", dag + ":" + forsok).commit();   // sparas först, så att ett fel inte upprepas hela natten
        try {
            JSONObject mal = new JSONObject(sp.getString("halsaMal", "{}")), fore = nu(c);
            List<String> att = skillnad(mal, fore);
            String fel = "";
            if (!att.isEmpty()) try { ratta(c, adb, mal, att); } catch (Exception e) { fel = e.getMessage() == null ? e.toString() : e.getMessage(); Log.w("Fjarrhjalp", "Hälsokollen: " + e); }
            JSONObject efter = nu(c);
            List<String> kvar = skillnad(mal, efter);
            boolean klar = kvar.isEmpty() || forsok >= 3;
            SharedPreferences.Editor e = sp.edit();
            if (klar) e.putString("halsaNatt", dag + ":3").putLong("halsaTid", System.currentTimeMillis());
            StringBuilder t = new StringBuilder();
            for (String k : att) if (!kvar.contains(k)) t.append(t.length() > 0 ? ", " : "").append(rad(k, fore)).append(" till ").append(varde(k, efter));
            if (klar && !kvar.isEmpty()) {
                t.append(t.length() > 0 ? ". " : "").append("Gick inte att rätta: ");
                for (int i = 0; i < kvar.size(); i++) t.append(i > 0 ? ", " : "").append(rad(kvar.get(i), efter));
                if (!fel.isEmpty()) t.append(" (").append(fel).append(")");
            }
            if (t.length() > 0) {
                JSONArray gammal = new JSONArray(sp.getString("halsaLogg", "[]")), ny = new JSONArray().put(new JSONObject().put("t", System.currentTimeMillis()).put("vad", t.length() > 240 ? t.substring(0, 240) : t.toString()));
                for (int i = 0; i < gammal.length() && ny.length() < MAX_LOGG; i++) ny.put(gammal.get(i));
                e.putString("halsaLogg", ny.toString());
            }
            e.commit();
        } catch (Exception e) { Log.w("Fjarrhjalp", "Hälsokollen: " + e); }
    }

    private static String rad(String k, JSONObject n) {
        switch (k) {
            case "ljud": return "medieljudet från " + n.optInt(k);
            case "ring": return "ringsignalen från " + n.optInt(k);
            case "sjalv": return "ljusstyrkan från " + varde(k, n);
            case "ljus": return "ljusstyrkan från " + n.optInt(k);
            default: return "textstorleken från " + varde(k, n);
        }
    }
    private static String varde(String k, JSONObject n) { return "sjalv".equals(k) ? n.optInt(k) == 1 ? "automatisk" : "fast" : n.optInt(k) + ("text".equals(k) ? " %" : ""); }

    private static void ratta(Context c, Lokal adb, JSONObject mal, List<String> att) throws Exception {
        AudioManager m = c.getSystemService(AudioManager.class);
        boolean stor = false;
        if (att.contains("ljud")) m.setStreamVolume(AudioManager.STREAM_MUSIC, mal.getInt("ljud"), 0);
        if (att.contains("ring")) try { m.setStreamVolume(AudioManager.STREAM_RING, mal.getInt("ring"), 0); } catch (SecurityException e) { stor = true; }   // ljudlöst läge får bara den som sköter Stör ej lämna
        StringBuilder k = new StringBuilder();
        if (att.contains("sjalv")) k.append(satt(LJUS_SJALV, String.valueOf(mal.getInt("sjalv"))));
        if (mal.getInt("sjalv") == 0 && (att.contains("ljus") || att.contains("sjalv")) && mal.getInt("ljus") >= 0) k.append(satt(LJUS, String.valueOf(mal.getInt("ljus"))));
        if (att.contains("text")) k.append(satt(TEXT, String.valueOf(mal.getInt("text") / 100f)));
        if (k.length() > 0) adb.kor(k + "true", 1000, 20000);
        Thread.sleep(1500);
        if (stor) throw new IOException("ljudlöst läge går inte att lämna härifrån");
    }
    private static String satt(String namn, String v) { return "settings put --user 0 system " + namn + " " + v + "; "; }
}
