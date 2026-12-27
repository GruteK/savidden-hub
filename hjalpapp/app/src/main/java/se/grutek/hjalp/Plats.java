package se.grutek.hjalp;

import android.content.Context;
import android.content.SharedPreferences;

import java.security.MessageDigest;
import java.security.SecureRandom;

/** Det appen minns: sin hemlighet, hubbens godkännande och löpnumret på det senaste uppdraget. */
final class Plats {
    /** Hubbens adress, samma som i web/config.js (app/build.gradle). Den är offentlig. */
    static final String HUBB = BuildConfig.HUBB;
    /** Här ligger appens egna versioner (web/hjalp). Fast i appen, så att hubben inte kan peka någon annanstans. */
    static final String APPAR = "https://grutek.github.io/savidden-hub/hjalp/";

    static SharedPreferences sp(Context c) { return c.getSharedPreferences("hjalp", Context.MODE_PRIVATE); }

    static synchronized String hemlig(Context c) {
        String h = sp(c).getString("hemlig", "");
        if (h.isEmpty()) {
            byte[] b = new byte[32];
            new SecureRandom().nextBytes(b);
            h = hex(b);
            sp(c).edit().putString("hemlig", h).commit();
        }
        return h;
    }

    /** Hemlighetens SHA-256: det hubben känner enheten som. */
    static String hash(Context c) {
        try { return hex(MessageDigest.getInstance("SHA-256").digest(hemlig(c).getBytes("UTF-8"))); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }

    /** Samma kod räknas fram i hubben (parKod_ i Mobil.js). */
    static String kod(String hash) {
        String t = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 6; i++) { if (i == 3) s.append('-'); s.append(t.charAt(Integer.parseInt(hash.substring(i * 2, i * 2 + 2), 16) % t.length())); }
        return s.toString();
    }

    /** Kort avtryck av hubbens signeringsnyckel. Samma ska stå i hubben när enheten kopplas. */
    static String avtryck(String publik) {
        try { return hex(MessageDigest.getInstance("SHA-256").digest(publik.getBytes("UTF-8"))).substring(0, 12); } catch (Exception e) { return "–"; }
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }
}
