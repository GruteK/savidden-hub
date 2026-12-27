package se.grutek.hjalp;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Environment;
import android.os.StatFs;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Vad som drar batteri och tar plats, på begäran från hubben (Niklas 2026-12-27). Läser bara Androids egna sammanställningar, tar aldrig bort något.
 * Svaret är JSON: { batteri: { tid, total, appar: [[namn, mAh]] }, plats: { ledigt, totalt, sorter: { bilder, … }, appar: [[namn, app, data, cache]] }, fel: [] }, plats i byte.
 */
final class Drar {
    private static final int ANTAL = 15;
    private Drar() { }

    static Uppdrag.Svar las(Context c, Lokal adb) throws Exception {
        PackageManager pm = c.getPackageManager();
        JSONObject ut = new JSONObject();
        JSONArray fel = new JSONArray();
        String b = new String(adb.kor("dumpsys batterystats --charged | grep -E '^ *(Time on battery:|Capacity:|UID |Uid )'", 1_000_000, 60000).ut, "UTF-8");
        Map<String, Double> mah = new HashMap<>();
        for (Map.Entry<Integer, Double> e : batteri(b).entrySet()) mah.merge(agare(pm, e.getKey()), e.getValue(), Double::sum);
        double total = 0;
        for (double v : mah.values()) total += v;
        if (total < 0.05) fel.put("Batteriet gick inte att läsa. Laddades enheten nyss finns det inget att visa än.");
        else {
            JSONArray l = new JSONArray();
            for (Map.Entry<String, Double> e : storst(mah)) l.put(new JSONArray().put(e.getKey()).put(Math.round(e.getValue() * 10) / 10.0));
            ut.put("batteri", new JSONObject().put("tid", tid(b)).put("total", Math.round(total * 10) / 10.0).put("appar", l));
        }
        StatFs d = new StatFs(Environment.getDataDirectory().getPath());
        JSONObject p = new JSONObject().put("ledigt", d.getAvailableBytes()).put("totalt", d.getTotalBytes());
        String s = new String(adb.kor("dumpsys diskstats", 1_000_000, 60000).ut, "UTF-8");
        try { plats(s, p, x -> namn(pm, x)); } catch (JSONException e) { fel.put("Android har inte räknat ihop apparnas storlek än. Det görs en gång per dygn, när enheten laddas."); }
        Uppdrag.Svar r = new Uppdrag.Svar();
        r.text = ut.put("plats", p).put("fel", fel).toString();
        return r;
    }

    private static final Pattern UID = Pattern.compile("(?m)^\\s*(?:UID|Uid) (?:u(\\d+)a(\\d+)|(\\d+)): ([\\d.]+(?:[eE][-+]?\\d+)?)");

    /** mAh per uid. Isolerade processer och annat som inte är en app hoppas över. */
    static Map<Integer, Double> batteri(String t) {
        Map<Integer, Double> ut = new HashMap<>();
        for (Matcher m = UID.matcher(t); m.find(); ) {
            int uid = m.group(3) != null ? Integer.parseInt(m.group(3)) : Integer.parseInt(m.group(1)) * 100000 + 10000 + Integer.parseInt(m.group(2));
            ut.merge(uid, Double.parseDouble(m.group(4)), Double::sum);
        }
        return ut;
    }

    /** Tiden på batteri sedan enheten senast var fulladdad, i minuter. */
    static long tid(String t) {
        Matcher m = Pattern.compile("(?m)^\\s*Time on battery: (?:(\\d+)d )?(?:(\\d+)h )?(?:(\\d+)m )?").matcher(t);
        if (!m.find()) return 0;
        long v = 0;
        int[] minuter = { 1440, 60, 1 };
        for (int i = 0; i < 3; i++) if (m.group(i + 1) != null) v += Long.parseLong(m.group(i + 1)) * minuter[i];
        return v;
    }

    interface Namn { String av(String paket); }

    static void plats(String t, JSONObject ut, Namn namn) throws JSONException {
        JSONArray paket = lista(t, "Package Names"), app = lista(t, "App Sizes"), data = lista(t, "App Data Sizes"), cache = lista(t, "Cache Sizes");
        List<JSONArray> l = new ArrayList<>();
        for (int i = 0; i < paket.length(); i++) l.add(new JSONArray().put(paket.getString(i)).put(app.getLong(i)).put(data.getLong(i)).put(cache.getLong(i)));
        // Data räknas av Android med cachen inräknad
        l.sort((x, y) -> Long.compare(y.optLong(1) + y.optLong(2), x.optLong(1) + x.optLong(2)));
        JSONArray appar = new JSONArray();
        for (JSONArray x : l.subList(0, Math.min(ANTAL, l.size()))) appar.put(x.put(0, namn.av(x.getString(0))));
        JSONObject sorter = new JSONObject();
        String[][] s = { { "bilder", "Photos Size" }, { "filmer", "Videos Size" }, { "ljud", "Audio Size" }, { "hamtat", "Downloads Size" }, { "system", "System Size" } };
        for (String[] x : s) {
            Matcher m = Pattern.compile("(?m)^" + x[1] + ": (\\d+)").matcher(t);
            if (m.find()) sorter.put(x[0], Long.parseLong(m.group(1)));
        }
        ut.put("sorter", sorter).put("appar", appar);
    }

    private static JSONArray lista(String t, String namn) throws JSONException {
        Matcher m = Pattern.compile("(?m)^" + namn + ": (\\[.*\\])\\s*$").matcher(t);
        if (!m.find()) throw new JSONException(namn);
        return new JSONArray(m.group(1));
    }

    private static List<Map.Entry<String, Double>> storst(Map<String, Double> m) {
        List<Map.Entry<String, Double>> l = new ArrayList<>(m.entrySet());
        l.sort((x, y) -> Double.compare(y.getValue(), x.getValue()));
        return l.subList(0, Math.min(ANTAL, l.size()));
    }

    /** Appen bakom ett uid. Andra kontons appar visas bara som en summa. */
    private static String agare(PackageManager pm, int uid) {
        if (uid / 100000 != Remsa.konto()) return "Andra konton på enheten";
        if (uid % 100000 < 10000) return "Android";
        String[] p = pm.getPackagesForUid(uid);
        return p == null || p.length == 0 ? "Borttagna appar" : namn(pm, p[0]);
    }

    private static String namn(PackageManager pm, String p) {
        try { ApplicationInfo x = pm.getApplicationInfo(p, 0); return String.valueOf(x.loadLabel(pm)); } catch (PackageManager.NameNotFoundException e) { return p; }
    }
}
