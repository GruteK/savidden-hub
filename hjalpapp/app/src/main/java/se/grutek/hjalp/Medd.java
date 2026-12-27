package se.grutek.hjalp;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Ett meddelande från Niklas, stort på skärmen tills någon trycker OK (Niklas 2026-12-27). Hubben får veta när det är läst. Det ligger kvar om appen
 * stängs eller enheten startar om, men försvinner efter tolv timmar. Ett kort pling hörs på enhetens egen ljudnivå.
 */
final class Medd {
    static final int MAX = 200;
    private static final long KVAR = 12 * 3600000L;
    private Medd() { }

    /** "nummer:visas:tid", "nummer:last:tid", "nummer:borta:tid" (tolv timmar) eller "nummer:taget:tid" (hubben tog bort det). */
    static String lage(Context c) { return Plats.sp(c).getString("meddLage", ""); }

    static String visa(Context c, long n, String text, Runnable andrad) throws Exception {
        text = text.trim();
        if (text.isEmpty()) return avsluta(c, "taget") ? "Meddelandet är borttaget från skärmen." : "Det fanns inget meddelande på skärmen.";
        if (text.length() > MAX) throw new IOException("Meddelandet är för långt");
        avsluta(c, "taget");
        long nu = System.currentTimeMillis();
        Plats.sp(c).edit().putString("medd", new JSONObject().put("n", n).put("text", text).put("tid", nu).toString()).putString("meddLage", n + ":visas:" + nu).commit();
        rita(c, n, text, nu, 60000, andrad);
        pling(c);
        for (int i = 0; i < 50 && vantar(); i++) Thread.sleep(300);   // en enhet som just vaknat kan vara långsam
        if (vantar()) { avsluta(c, "taget"); throw new IOException("Meddelandet gick inte att visa. Rätten att visas ovanpå andra appar saknas, den ges från datorn"); }
        return "Meddelandet visas på skärmen.";
    }

    /** Rutan är beställd men syns inte än. Har någon redan tryckt OK är den varken eller. */
    private static boolean vantar() { return Ruta.oppen("medd") != null && !Ruta.syns("medd"); }

    /** Efter en omstart, och för att ta bort ett gammalt. Tänder inte skärmen. */
    static void kolla(Context c, Runnable andrad) {
        String t = Plats.sp(c).getString("medd", "");
        if (t.isEmpty()) return;
        try {
            JSONObject o = new JSONObject(t);
            if (System.currentTimeMillis() - o.getLong("tid") > KVAR) avsluta(c, "borta");
            else if (Ruta.oppen("medd") == null) rita(c, o.getLong("n"), o.getString("text"), o.getLong("tid"), 0, andrad);
        } catch (JSONException e) { Plats.sp(c).edit().remove("medd").apply(); }
    }

    private static void rita(Context c, long n, String text, long tid, long vaken, Runnable andrad) {
        Ruta.visa(c, "medd", "Meddelande från Niklas kl. " + new SimpleDateFormat("HH:mm", Locale.ROOT).format(new Date(tid)), text, "OK", vaken, () -> { if (avsluta(c, "last")) andrad.run(); });
    }

    private static synchronized boolean avsluta(Context c, String hur) {
        Ruta.stang("medd");
        SharedPreferences sp = Plats.sp(c);
        if (sp.getString("medd", "").isEmpty()) return false;
        sp.edit().remove("medd").putString("meddLage", sp.getString("meddLage", "").split(":")[0] + ":" + hur + ":" + System.currentTimeMillis()).commit();
        return true;
    }

    private static void pling(Context c) {
        try { Ringtone r = RingtoneManager.getRingtone(c, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)); if (r != null) r.play(); }
        catch (RuntimeException e) { Log.w("Fjarrhjalp", "Plinget: " + e); }
    }
}
