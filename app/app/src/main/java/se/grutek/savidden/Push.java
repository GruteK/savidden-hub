package se.grutek.savidden;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Tar emot hubbens push (backend/Brand.js). Allt visas direkt härifrån, utan att fråga hubben: varje sekund räknas och nätet kan vara dåligt. */
public class Push extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage m) { Brand.visa(this, m.getData()); }

    @Override public void onNewToken(String t) {
        if (!Installningar.sp(this).getBoolean("notisBrand", false)) return;
        try { Brand.anmal(this, false); } catch (Exception e) { android.util.Log.w("Savidden", "Ny push-adress: " + e); }   // Koll försöker igen inom en halvtimme
    }
}
