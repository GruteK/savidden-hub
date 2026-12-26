package se.grutek.hjalp;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.util.Log;

/**
 * Lugnt läge: Androids animationer är av medan någon hjälper till, så att skärmen hinner med. Ronnys sida stannar då också
 * (prefers-reduced-motion). De gamla värdena sparas först och återställs efteråt, även om appen dör eller enheten startar om emellan.
 */
final class Lugn {
    private static final String[] SKALOR = {"window_animation_scale", "transition_animation_scale", "animator_duration_scale"};

    static void satt(Context c, boolean pa) {
        SharedPreferences sp = Plats.sp(c);
        if (pa == sp.getBoolean("lugn", false) || !Lokal.behorig(c)) return;
        ContentResolver r = c.getContentResolver();
        try {
            SharedPreferences.Editor e = sp.edit();
            if (pa) {
                for (String s : SKALOR) { String v = Settings.Global.getString(r, s); e.putString("lugn_" + s, v == null ? "1" : v); }
                e.putBoolean("lugn", true).commit();   // sparas innan något ändras
                for (String s : SKALOR) Settings.Global.putString(r, s, "0");
            } else {
                for (String s : SKALOR) {
                    // Har någon själv ändrat värdet under hjälpen gäller det
                    if (Settings.Global.getFloat(r, s, 1) == 0) Settings.Global.putString(r, s, sp.getString("lugn_" + s, "1"));
                    e.remove("lugn_" + s);
                }
                e.remove("lugn").commit();
            }
        } catch (Exception x) { Log.w("Fjarrhjalp", "Lugnt läge: " + x); }
    }
}
