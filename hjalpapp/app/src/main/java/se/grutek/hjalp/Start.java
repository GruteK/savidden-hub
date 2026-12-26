package se.grutek.hjalp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** Efter omstart, efter en uppdatering och när larmet i Hjalp.vila går. */
public class Start extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        try { Hjalp.starta(c); } catch (Exception e) { Log.w("Fjarrhjalp", "Kunde inte starta: " + e); }
    }
}
