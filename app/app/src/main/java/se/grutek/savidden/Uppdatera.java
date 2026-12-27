package se.grutek.savidden;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.security.MessageDigest;

/**
 * Appens egna nya versioner, från hubbens sida. Själva hubben (webbsidan) uppdateras av Skal utan att appen byts ut, så det här behövs
 * bara när Androiddelen ändras. Android godtar bara en fil med samma signatur och högre nummer.
 */
final class Uppdatera {
    private Uppdatera() { }

    /** Finns Fjärrhjälp på enheten lägger den in nya versioner själv när skärmen är släckt (Niklas 2026-12-27). Då säger appen inget. */
    static boolean skotsAvFjarrhjalp(Context c) {
        try { c.getPackageManager().getPackageInfo("se.grutek.hjalp", 0); return true; } catch (android.content.pm.PackageManager.NameNotFoundException e) { return false; }
    }

    static final class Version { int kod; String sha256; }

    /** Den nyare version som finns, eller null. Körs aldrig på huvudtråden. */
    static Version finns() throws Exception {
        JSONObject o = new JSONObject(Skal.text(Skal.hamta("app/version.json?t=" + System.currentTimeMillis())));
        Version v = new Version();
        v.kod = o.getInt("kod");
        v.sha256 = o.getString("sha256");
        return v.kod > BuildConfig.VERSION_CODE ? v : null;
    }

    static void installera(Context c, Version v) throws Exception {
        byte[] apk = Skal.hamta("app/Savidden-" + v.kod + ".apk");
        StringBuilder s = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(apk)) s.append(String.format("%02x", b));
        if (!s.toString().equals(v.sha256)) throw new IOException("Filen kom inte fram hel, försök igen");
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session se = pi.openSession(id)) {
            try (OutputStream o = se.openWrite("app", 0, apk.length)) { o.write(apk); se.fsync(o); }
            int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);   // Android fyller i svaret
            se.commit(PendingIntent.getBroadcast(c, id, new Intent(c, Svar.class), fl).getIntentSender());
        }
    }

    public static class Svar extends BroadcastReceiver {
        @SuppressWarnings("deprecation")
        @Override public void onReceive(Context c, Intent i) {
            int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent fraga = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (fraga != null) c.startActivity(fraga.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else if (s != PackageInstaller.STATUS_SUCCESS && s != PackageInstaller.STATUS_FAILURE_ABORTED)
                Toast.makeText(c, "Uppdateringen gick inte: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE), Toast.LENGTH_LONG).show();
        }
    }
}
