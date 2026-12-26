package se.grutek.hjalp;

import android.app.AppOpsManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.InstallSourceInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Apparna som inte följde med enheten: namn, datum, varifrån de kom och känsliga rätter. Aldrig något om vad som görs i dem.
 * Hubben ber bara om listan för Ronnys enheter.
 */
final class Appar {
    private Appar() { }

    /** { d: avtryck, appar: [{ p, n, t, v, r }] } */
    static JSONObject lista(Context c) throws Exception {
        PackageManager pm = c.getPackageManager();
        Set<String> admin = new HashSet<>();
        List<ComponentName> a = c.getSystemService(DevicePolicyManager.class).getActiveAdmins();
        if (a != null) for (ComponentName x : a) admin.add(x.getPackageName());
        Set<String> tillg = paket(sakert(c, "enabled_accessibility_services")), notis = paket(sakert(c, "enabled_notification_listeners"));
        AppOpsManager ops = c.getSystemService(AppOpsManager.class);
        JSONArray l = new JSONArray();
        for (PackageInfo i : pm.getInstalledPackages(0)) {
            ApplicationInfo x = i.applicationInfo;
            if (x == null || (x.flags & ApplicationInfo.FLAG_SYSTEM) != 0) continue;
            JSONArray r = new JSONArray();
            if (har(ops, "android:system_alert_window", x)) r.put("over");
            if (admin.contains(i.packageName)) r.put("admin");
            if (tillg.contains(i.packageName)) r.put("tillg");
            if (notis.contains(i.packageName)) r.put("notis");
            if (har(ops, "android:request_install_packages", x)) r.put("inst");
            l.put(new JSONObject().put("p", i.packageName).put("n", String.valueOf(x.loadLabel(pm))).put("t", i.firstInstallTime).put("v", kalla(pm, i.packageName)).put("r", r));
        }
        return new JSONObject().put("d", avtryck(l)).put("appar", l);
    }

    /** Samma lista ger samma avtryck, i vilken ordning apparna än kommer. */
    static String avtryck(JSONArray l) throws Exception {
        String[] s = new String[l.length()];
        for (int i = 0; i < s.length; i++) {
            JSONObject o = l.getJSONObject(i);
            s[i] = o.getString("p") + "|" + o.getLong("t") + "|" + o.getString("v") + "|" + o.getJSONArray("r");
        }
        java.util.Arrays.sort(s);
        return Plats.hex(MessageDigest.getInstance("SHA-256").digest(String.join("\n", s).getBytes("UTF-8"))).substring(0, 16);
    }

    /** Paketen i en inställning som "a.b/.C:d.e/f.G". */
    static Set<String> paket(String v) {
        Set<String> s = new HashSet<>();
        if (v != null) for (String x : v.split(":")) if (x.contains("/")) s.add(x.substring(0, x.indexOf('/')));
        return s;
    }

    private static String sakert(Context c, String namn) { try { return Settings.Secure.getString(c.getContentResolver(), namn); } catch (SecurityException e) { return null; } }

    private static boolean har(AppOpsManager ops, String op, ApplicationInfo x) {
        try { return ops.unsafeCheckOpNoThrow(op, x.uid, x.packageName) == AppOpsManager.MODE_ALLOWED; } catch (RuntimeException e) { return false; }
    }

    private static String kalla(PackageManager pm, String p) {
        try {
            InstallSourceInfo s = pm.getInstallSourceInfo(p);
            String v = s.getInstallingPackageName() != null ? s.getInstallingPackageName() : s.getInitiatingPackageName();
            return v == null ? "" : v;
        } catch (PackageManager.NameNotFoundException e) { return ""; }
    }

    /** Paketen i ett uppdrag. Ett enda fel stoppar allt innan något tas bort. */
    static String[] kontrollera(JSONArray l) throws JSONException, IOException {
        if (l.length() == 0 || l.length() > 50) throw new IOException("Fel antal appar");
        String[] ut = new String[l.length()];
        for (int i = 0; i < ut.length; i++) {
            ut[i] = l.getString(i);
            if (!ut[i].matches("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+")) throw new IOException("Ogiltigt appnamn");
            if (Uppdrag.APPAR.contains(ut[i])) throw new IOException("Våra egna appar går inte att ta bort härifrån");
        }
        return ut;
    }

    /** Tar bort apparna en i taget och kontrollerar att de är borta. Systemappar rörs aldrig. */
    static Uppdrag.Svar taBort(Context c, Lokal adb, JSONArray l) throws Exception {
        PackageManager pm = c.getPackageManager();
        String[] alla = kontrollera(l);
        for (String p : alla) {
            ApplicationInfo x = info(pm, p);
            if (x != null && (x.flags & ApplicationInfo.FLAG_SYSTEM) != 0) throw new IOException(namn(pm, x) + " följde med enheten och går inte att ta bort härifrån");
        }
        Uppdrag.Svar s = new Uppdrag.Svar();
        StringBuilder t = new StringBuilder();
        for (String p : alla) {
            ApplicationInfo x = info(pm, p);
            if (x == null) { t.append(p).append(" var redan borta.\n"); continue; }
            String namn = namn(pm, x), svar;
            try { Adb.Svar r = adb.kor("pm uninstall " + p, 2000, 60000); svar = (new String(r.ut) + new String(r.fel)).trim(); } catch (IOException e) { svar = String.valueOf(e.getMessage()); }
            if (info(pm, p) == null) t.append(namn).append(" är borttagen.\n");
            else {
                s.ok = false;
                t.append(namn).append(" gick inte att ta bort: ").append(svar.contains("DEVICE_POLICY_MANAGER") ? "den är enhetsadministratör eller skyddad" : svar).append("\n");
            }
        }
        s.text = t.toString().trim();
        return s;
    }

    private static String namn(PackageManager pm, ApplicationInfo x) { return String.valueOf(x.loadLabel(pm)); }
    private static ApplicationInfo info(PackageManager pm, String p) { try { return pm.getApplicationInfo(p, 0); } catch (PackageManager.NameNotFoundException e) { return null; } }
}
