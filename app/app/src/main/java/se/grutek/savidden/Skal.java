package se.grutek.savidden;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Hubbens filer ligger i telefonen, så att appen öppnas direkt även med dåligt nät. Listan över filer är samma som webbappens
 * (web/sw.js). En ny version hämtas i bakgrunden till en egen mapp och börjar gälla först när varenda fil är på plats,
 * så gammal och ny kod blandas aldrig. Bara webbens egna filer: hubbens data hämtas alltid av sidan själv.
 *
 * Står GitHub Pages still hämtas filerna direkt ur repot i stället (Niklas 2026-12-30). Sidan har samma adress i appen oavsett varifrån
 * filerna kom, så inloggning, kort och sparade uppgifter påverkas inte.
 */
final class Skal {
    private Skal() { }

    static File rot(Context c) { return new File(c.getFilesDir(), "skal"); }

    /** Mappen med den senaste hela versionen, eller null när inget har hämtats än. */
    static File aktiv(Context c) {
        String n = Installningar.sp(c).getString("skal", "");
        File d = new File(rot(c), n);
        return !n.isEmpty() && new File(d, "index.html").isFile() ? d : null;
    }

    /** Svar ur telefonen, eller null: hämta från nätet. rel = adressen efter /savidden-hub/. */
    static WebResourceResponse svara(File d, String rel) {
        String namn = d == null ? null : filnamn(rel);
        if (namn == null) return null;
        File f = new File(d, namn);
        if (!f.isFile()) return null;
        try {
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Cache-Control", "no-cache");
            return new WebResourceResponse(typ(rel), "utf-8", 200, "OK", h, new FileInputStream(f));
        } catch (IOException e) { return null; }
    }

    /** "styles.css?v=158" blir "styles.css@v=158". Fel version av en fil finns inte i mappen och hämtas då från nätet. */
    static String filnamn(String rel) {
        int hash = rel.indexOf('#');
        if (hash >= 0) rel = rel.substring(0, hash);
        if (rel.isEmpty() || rel.equals("./") || rel.startsWith("?")) rel = "index.html";
        if (rel.matches("[\\w-]+\\.html\\?.*")) rel = rel.substring(0, rel.indexOf('?'));
        return rel.matches("[\\w./?=-]{1,120}") && !rel.contains("..") ? rel.replace('/', '+').replace('?', '@') : null;
    }

    static String typ(String rel) {
        String s = rel.replaceAll("[?#].*", "");
        if (s.endsWith(".js")) return "text/javascript";
        if (s.endsWith(".css")) return "text/css";
        if (s.endsWith(".svg")) return "image/svg+xml";
        if (s.endsWith(".png")) return "image/png";
        if (s.endsWith(".woff2")) return "font/woff2";
        if (s.endsWith(".webmanifest")) return "application/manifest+json";
        return "text/html";
    }

    /** Filerna i SHELL-listan i sw.js. */
    static List<String> filer(String sw) {
        List<String> ut = new ArrayList<>();
        Matcher m = Pattern.compile("var SHELL = \\[(.*?)\\];", Pattern.DOTALL).matcher(sw);
        if (!m.find()) return ut;
        Matcher f = Pattern.compile("'([^']+)'").matcher(m.group(1));
        while (f.find()) if (!f.group(1).equals("./")) ut.add(f.group(1));
        return ut;
    }

    static String version(String sw) {
        Matcher m = Pattern.compile("var CACHE = 'savidden-shell-v(\\d+)'").matcher(sw);
        return m.find() ? m.group(1) : "";
    }

    static int nummer(String sw) { String v = version(sw); return v.isEmpty() ? 0 : Integer.parseInt(v); }

    /** Så länge får en vanlig publicering ta innan repot används. */
    static final long VANTA = 15 * 60000;

    /**
     * Mappen i repot att hämta från när Pages har stått still, annars null. Allt hämtas ur en och samma commit, så filer från olika versioner
     * blandas inte. Den ska ha legat där en kvart: då är det inte en vanlig publicering som är på väg. mer = numret den måste vara högre än.
     */
    static String reserv(int mer) {
        try {
            if (nummer(text(hamta(BuildConfig.REPO + "main/web/", "sw.js"))) <= mer) return null;
            String sha = commit(text(hamta(BuildConfig.COMMITS, "until=" + java.time.Instant.ofEpochMilli(System.currentTimeMillis() - VANTA).truncatedTo(java.time.temporal.ChronoUnit.SECONDS))));
            if (sha == null) return null;
            String bas = BuildConfig.REPO + sha + "/web/";
            return nummer(text(hamta(bas, "sw.js"))) > mer ? bas : null;
        } catch (Exception e) { Log.w("Savidden", "Repot: " + e); return null; }
    }

    static String commit(String svar) throws org.json.JSONException {
        org.json.JSONArray l = new org.json.JSONArray(svar);
        String sha = l.length() == 0 ? "" : l.getJSONObject(0).getString("sha");
        return sha.matches("[0-9a-f]{40}") ? sha : null;
    }

    /** Numret på versionen i mappen "v271-1a2b3c", 0 när det inte finns någon. */
    static int sparat(String namn) {
        Matcher m = Pattern.compile("^v(\\d+)-").matcher(namn);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    /** Hämtar en ny version om det finns någon. true = en annan version än förut gäller från nästa sidladdning. */
    static synchronized boolean uppdatera(Context c, File visas) {
        SharedPreferences sp = Installningar.sp(c);
        File ny = null;
        try {
            int har = aktiv(c) == null ? 0 : sparat(sp.getString("skal", ""));
            String bas = BuildConfig.BAS, sw = "";
            IOException fel = null;
            try { sw = text(hamta(bas, "sw.js?t=" + System.currentTimeMillis())); } catch (IOException e) { fel = e; }
            String repo = reserv(Math.max(har, nummer(sw)));
            if (repo != null) sw = text(hamta(bas = repo, "sw.js"));
            else if (fel != null) throw fel;
            else if (nummer(sw) > 0 && nummer(sw) < har) return false;   // sidan ligger efter det som redan hämtats ur repot
            String v = version(sw), namn = "v" + v + "-" + Integer.toHexString(sw.hashCode());
            List<String> filer = filer(sw);
            if (v.isEmpty() || !filer.contains("index.html")) throw new IOException("sw.js gick inte att läsa");
            if (namn.equals(sp.getString("skal", "")) && aktiv(c) != null) return false;
            ny = new File(rot(c), namn + ".del");
            radera(ny);
            if (!ny.mkdirs()) throw new IOException("Kan inte skapa mappen");
            for (String f : filer) {
                byte[] b = hamta(bas, f);
                if (f.equals("index.html") && !text(b).contains("app.js?v=" + v + "\"")) throw new IOException("Publiceringen pågår, version " + v + " är inte klar");
                String fil = filnamn(f);
                if (fil == null) throw new IOException("Oväntat filnamn: " + f);
                try (FileOutputStream o = new FileOutputStream(new File(ny, fil))) { o.write(b); }
            }
            // Publicerades något medan filerna hämtades får det bli ett nytt försök
            if (repo == null && !text(hamta(bas, "sw.js?t=" + System.currentTimeMillis())).equals(sw)) throw new IOException("En ny version kom under hämtningen");
            File klar = new File(rot(c), namn);
            radera(klar);
            if (!ny.renameTo(klar)) throw new IOException("Kan inte byta version");
            sp.edit().putString("skal", namn).commit();
            File[] alla = rot(c).listFiles();
            if (alla != null) for (File g : alla) if (!g.equals(klar) && !g.equals(visas)) radera(g);
            Log.i("Savidden", "Sidan är nu version " + v + (repo == null ? "" : ", ur repot"));
            return true;
        } catch (Exception e) {
            Log.w("Savidden", "Sidan uppdaterades inte: " + e);
            if (ny != null) radera(ny);
            return false;
        }
    }

    static void radera(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) radera(x);
        f.delete();
    }

    static byte[] hamta(String rel) throws IOException { return hamta(BuildConfig.BAS, rel); }

    static byte[] hamta(String bas, String rel) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(bas + rel).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(20000);
        h.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (h.getResponseCode() != 200) throw new IOException(rel + ": " + h.getResponseCode());
            return allt(h.getInputStream());
        } finally { h.disconnect(); }
    }

    static byte[] allt(InputStream in) throws IOException {
        try (InputStream i = in; ByteArrayOutputStream o = new ByteArrayOutputStream()) {
            byte[] b = new byte[32768];
            for (int n; (n = i.read(b)) > 0; ) o.write(b, 0, n);
            return o.toByteArray();
        }
    }

    static String text(byte[] b) { return new String(b, java.nio.charset.StandardCharsets.UTF_8); }
}
