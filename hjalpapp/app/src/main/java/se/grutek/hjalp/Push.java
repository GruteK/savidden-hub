package se.grutek.hjalp;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

/**
 * Väcker enheten när någon öppnar den i Fjärrhjälp (Niklas 2026-12-27). Signalen bär inget uppdrag, den säger bara åt appen att fråga hubben nu.
 * Den visar ingen notis, och då kan Google fördröja den. Därför frågar appen som förut också själv var tredje minut.
 */
public class Push extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage m) {
        Log.i("Fjarrhjalp", "Väckt av hubben");
        Hjalp.vackt(this);
    }

    @Override public void onNewToken(String t) { Plats.sp(this).edit().putString("push", t).apply(); }

    /** Värdena kommer från hubben. Adressen hämtas i bakgrunden och följer med nästa fråga. */
    static void satt(Context c, JSONObject k) {
        Plats.sp(c).edit().putString("pushKonfig", k.toString()).remove("push").apply();
        starta(c);
    }

    /** Får aldrig hindra resten av appen: fungerar inte Googles tjänster på enheten går allt som förut. */
    static void starta(Context c) {
        SharedPreferences sp = Plats.sp(c);
        String text = sp.getString("pushKonfig", "");
        if (text.isEmpty()) return;
        try {
            JSONObject k = new JSONObject(text);
            FirebaseOptions o = new FirebaseOptions.Builder().setProjectId(k.getString("projekt")).setApplicationId(k.getString("app"))
                    .setApiKey(k.getString("nyckel")).setGcmSenderId(k.getString("avsandare")).build();
            if (!FirebaseApp.getApps(c).isEmpty()) {
                if (FirebaseApp.getInstance().getOptions().equals(o) && !sp.getString("push", "").isEmpty()) return;
                FirebaseApp.getInstance().delete();
            }
            FirebaseApp.initializeApp(c, o);
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (t.isSuccessful()) sp.edit().putString("push", t.getResult()).apply();
                else Log.w("Fjarrhjalp", "Väckningen: " + t.getException());
            });
        } catch (Throwable e) { Log.w("Fjarrhjalp", "Väckningen: " + e); }
    }

    static String konfig(Context c) {
        try { return new JSONObject(Plats.sp(c).getString("pushKonfig", "{}")).optString("k"); } catch (Exception e) { return ""; }
    }
}
