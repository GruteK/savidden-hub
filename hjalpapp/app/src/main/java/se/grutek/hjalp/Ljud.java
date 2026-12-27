package se.grutek.hjalp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.util.Log;

/**
 * Ställer medieljudet och ljudläget åt reglagen i Fjärrhjälp (Niklas 2026-12-27). Android låter inte ADB göra det direkt. Volymknapparna kan bara ändra
 * medieljudet, inte lämna ljudlöst läge, och de styr en TV i stället om en film visas där. Inget hörs och skärmen tänds inte. Bara ADB kan skicka hit
 * (android.permission.DUMP i manifestet). Hubben läser värdena efteråt, så ett nekat byte syns där.
 */
public class Ljud extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        AudioManager m = c.getSystemService(AudioManager.class);
        int ljud = i.getIntExtra("ljud", -1), lage = i.getIntExtra("lage", -1);
        try {
            // Kräver rätten till Stör ej, som kommandot ger appen under tiden
            if (lage >= AudioManager.RINGER_MODE_SILENT && lage <= AudioManager.RINGER_MODE_NORMAL) m.setRingerMode(lage);
            if (ljud >= 0) m.setStreamVolume(AudioManager.STREAM_MUSIC, Math.min(ljud, m.getStreamMaxVolume(AudioManager.STREAM_MUSIC)), 0);
            if (isOrderedBroadcast()) setResultCode(1);
        } catch (RuntimeException e) { Log.w("Fjarrhjalp", "Ljudet: " + e); }
    }
}
