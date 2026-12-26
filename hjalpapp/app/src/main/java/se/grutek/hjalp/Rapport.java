package se.grutek.hjalp;

import android.app.ActivityManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.os.SystemClock;
import android.webkit.WebView;

import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Felloggen som följer med när Ronny har tryckt på Rapportera fel. Hubben ber bara om den, vad som samlas är bestämt här:
 * enhetens läge, våra egna appars varningar och krascher, och vilka appar som lagts till den senaste månaden.
 * Andra appars loggar läses aldrig, så inget ur meddelanden, samtal eller foton följer med.
 */
final class Rapport {
    static final int MAX = 60000;
    private static final int PER_APP = 12000;

    private Rapport() { }

    static String samla(Context c, Lokal adb) {
        StringBuilder ut = new StringBuilder();
        try { ut.append(lage(c)); } catch (Exception e) { ut.append("Läget gick inte att läsa: ").append(e).append('\n'); }
        try {
            // Först det korta. Går något av det långa fel finns resten kvar.
            ut.append(del(adb, "Tillagda appar den senaste månaden", NYA_APPAR, 4000));
            for (String app : Uppdrag.APPAR) if (finns(c, app)) ut.append(del(adb, app, logg(app), PER_APP));
        } catch (Exception e) { ut.append("\nLoggarna gick inte att läsa: ").append(e.getMessage()).append('\n'); }
        String t = tvatta(ut.toString());
        return t.length() > MAX ? t.substring(0, MAX) + "\n(avkortad)" : t;
    }

    private static String del(Lokal adb, String rubrik, String kommando, int max) throws Exception {
        String t;
        try { t = new String(adb.kor(kommando, 200000, 30000).ut, StandardCharsets.UTF_8).trim(); } catch (Adb.ForLang e) { t = "(för lång logg)"; }
        if (t.length() > max) t = "…" + t.substring(t.length() - max);   // det nyaste står sist
        return "\n== " + rubrik + " ==\n" + (t.isEmpty() ? "(inget)" : t) + "\n";
    }

    /** Bara rader som appen själv skrivit (dess uid). Kan enheten inte filtrera på uid blir det tomt hellre än andras rader. */
    static String logg(String app) {
        return "U=$(pm list packages -U " + app + " | grep -F 'package:" + app + " ' | sed 's/.*uid://;s/[^0-9].*//'); [ -n \"$U\" ] || exit 0\n"
                + "echo '-- Varningar och fel'; logcat -d -t 150 --uid=$U '*:W' 2>/dev/null | grep -v '^--------- '\n"
                + "echo '-- Krascher'; logcat -b crash -d -t 120 --uid=$U 2>/dev/null | grep -v '^--------- '\n"
                + "echo '-- Varför appen stängts'; dumpsys activity exit-info " + app + " 2>/dev/null | grep -E 'timestamp=|reason=|description=' | head -30; true";
    }

    /** Namn på installerade appar som inte följde med enheten, med datum. Till för att hitta appar som dränker plattan i reklam. */
    static final String NYA_APPAR = "G=$(date -d @$(($(date +%s) - 2678400)) +%Y-%m-%d); pm list packages -3 | sed 's/package://' | while read p; do "
            + "d=$(dumpsys package \"$p\" | grep -m1 -o 'firstInstallTime=[0-9-]*' | cut -d= -f2); [ \"$d\" \\> \"$G\" ] && echo \"$d $p\"; done | sort";

    private static String lage(Context c) throws Exception {
        BatteryManager b = c.getSystemService(BatteryManager.class);
        ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
        c.getSystemService(ActivityManager.class).getMemoryInfo(m);
        StatFs d = new StatFs(Environment.getDataDirectory().getPath());
        long tim = SystemClock.elapsedRealtime() / 3600000;
        StringBuilder s = new StringBuilder();
        s.append(new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).format(new Date())).append(' ').append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
                .append(", Android ").append(Build.VERSION.RELEASE).append('\n')
                .append("Batteri ").append(b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)).append(b.isCharging() ? " %, laddar" : " %")
                .append(", wifi ").append(Lokal.wifi(c) ? "ja" : "nej").append(", igång i ").append(tim < 48 ? tim + " timmar" : tim / 24 + " dagar").append('\n')
                .append("Ledigt minne ").append(m.availMem >> 20).append(" av ").append(m.totalMem >> 20).append(" MB").append(m.lowMemory ? " (lågt)" : "")
                .append(", ledig lagring ").append(d.getAvailableBytes() >> 30).append(" av ").append(d.getTotalBytes() >> 30).append(" GB\n");
        for (String a : Uppdrag.APPAR) if (finns(c, a)) s.append(a).append(' ').append(c.getPackageManager().getPackageInfo(a, 0).versionName).append('\n');
        PackageInfo w = WebView.getCurrentWebViewPackage();
        if (w != null) s.append("WebView ").append(w.versionName).append('\n');
        return s.toString();
    }

    private static boolean finns(Context c, String app) {
        try { c.getPackageManager().getPackageInfo(app, 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
    }

    /** Adresser i loggen kan innehålla nycklar och personligt innehåll: det efter ? och # tas bort, liksom e-post och långa koder. */
    static String tvatta(String t) {
        return t.replaceAll("(https?://[^\\s\"'<>?#]*)[?#][^\\s\"'<>]*", "$1?…")
                .replaceAll("[\\w.+-]+@[\\w-]+\\.[\\w.-]+", "(e-post)")
                .replaceAll("\\b(?=[A-Za-z_-]*\\d)[A-Za-z0-9_-]{24,}\\b", "(kod)");
    }
}
