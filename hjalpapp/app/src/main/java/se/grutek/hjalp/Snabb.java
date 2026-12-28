package se.grutek.hjalp;

import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Snabbvägen (Niklas 2026-12-27): medan någon hjälper till lyssnar enheten på sin del av Firebases databas, så att uppdragen kommer direkt.
 * Bara över wifi. Uppdragen är samma signerade brev som från hubben och kontrolleras på samma sätt (Brev). Svarar Firebase inte går allt via hubben.
 */
final class Snabb {
    private static final String LOGG = "Fjarrhjalp";
    /** Inloggningen gäller i en timme hos Google. En ny hämtas innan dess. */
    private static final long GILTIG = 50 * 60000;

    interface Vack { void nu(boolean fragaHubben); }

    private final String enhet;
    private final Vack vack;
    private Thread trad;
    private volatile HttpURLConnection strom;
    private volatile String url, auth;
    private volatile long till;
    private volatile boolean ansluten, pa;
    private String[] vantar;

    Snabb(String enhet, Vack vack) { this.enhet = enhet; this.vack = vack; }

    /** 0 = behöver en inloggning från hubben, 1 = har en, 2 = lyssnar. */
    int lage() { return ansluten ? 2 : pa && nu() < till ? 1 : 0; }

    /** Uppdraget som väntar: texten och signaturen. */
    synchronized String[] ta() { String[] v = vantar; vantar = null; return v; }

    /** Hubben har lämnat en inloggning. */
    synchronized void pa(JSONObject in) throws Exception {
        String bas = in.getString("url"), nyckel = in.getString("nyckel"), token = in.getString("token");
        if (!bas.matches("https://[\\w-]+\\.(firebaseio\\.com|[\\w-]+\\.firebasedatabase\\.app)") && !BuildConfig.PROV) throw new IOException("Fel adress till databasen");
        stang();
        pa = true;
        till = nu() + GILTIG;
        Thread t = trad = new Thread(() -> lyssna(bas, nyckel, token), "snabb");
        t.start();
    }

    /** Hjälpen är slut eller reserven är vald. Körs på appens arbetstråd. */
    void av() {
        if (!pa) return;
        boolean stada = auth != null;
        stang();
        if (stada) try { skriv("ut", null); skriv("kv", null); } catch (IOException e) { Log.i(LOGG, "Snabbvägen städades inte: " + e.getMessage()); }
        url = auth = null;
    }

    private synchronized void stang() {
        pa = ansluten = false;
        till = 0;
        vantar = null;
        trad = null;
        HttpURLConnection c = strom;
        strom = null;
        if (c != null) new Thread(c::disconnect).start();   // kan vänta på nätet
    }

    /** En första bild medan skärmen kanske fortfarande ändras. Slutsvaret kommer efter, så ett fel här gör inget. */
    boolean tidigt(JSONObject svar) {
        if (!ansluten) return false;
        try { return svara(new JSONObject(svar.toString()).put("mer", true)); } catch (Exception e) { return false; }
    }

    /** Skickar svaret. false = det får ta vägen via hubben. */
    boolean svara(JSONObject svar) {
        if (auth == null) return false;
        try { skriv("ut", JSONObject.quote(svar.toString())); return true; }
        catch (IOException e) { Log.w(LOGG, "Snabbvägen: svaret gick inte fram, " + e.getMessage()); return false; }
    }

    private static long nu() { return android.os.SystemClock.elapsedRealtime(); }

    private void lyssna(String bas, String nyckel, String token) {
        Thread jag = Thread.currentThread();
        int fel = 0;
        try {
            JSONObject r = new JSONObject(las(anrop((BuildConfig.PROV ? bas : "https://identitytoolkit.googleapis.com") + "/v1/accounts:signInWithCustomToken?key=" + nyckel, "POST",
                    new JSONObject().put("token", token).put("returnSecureToken", true).toString())));
            synchronized (this) { if (trad != jag) return; url = bas; auth = r.getString("idToken"); }
        } catch (Exception e) {
            Log.w(LOGG, "Snabbvägen: inloggningen " + e.getMessage());
            synchronized (this) { if (trad == jag) { pa = false; trad = null; } }   // hubben ger en ny vid nästa fråga
            return;
        }
        while (trad == jag && nu() < till) {
            long start = nu();
            try { strom(jag); } catch (Exception e) { if (trad == jag) Log.i(LOGG, "Snabbvägen bröts: " + e.getMessage()); }
            boolean var;
            synchronized (this) { if (trad != jag) return; var = ansluten; ansluten = false; }
            if (var) vack.nu(true);   // hubben ska frågas tätt igen tills den är tillbaka
            fel = nu() - start > 60000 ? 0 : fel + 1;
            try { Thread.sleep(Math.min(30000, 500L << Math.min(6, fel))); } catch (InterruptedException e) { return; }
        }
        synchronized (this) { if (trad == jag) { pa = false; trad = null; } }
    }

    /** Läser strömmen tills den bryts. Databasen hör av sig var trettionde sekund även när inget händer. */
    private void strom(Thread jag) throws Exception {
        HttpURLConnection c = oppna(adress("in"), "GET");
        c.setRequestProperty("Accept", "text/event-stream");
        c.setReadTimeout(75000);
        synchronized (this) { if (trad != jag) return; strom = c; }
        try {
            if (c.getResponseCode() != 200) { if (c.getResponseCode() == 401) till = 0; throw new IOException("svar " + c.getResponseCode()); }
            BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
            String typ = "", rad;
            while (trad == jag && (rad = in.readLine()) != null) {
                if (rad.startsWith("event:")) typ = rad.substring(6).trim();
                else if (rad.startsWith("data:")) {
                    if (typ.equals("auth_revoked") || typ.equals("cancel")) { till = 0; throw new IOException(typ); }
                    if (typ.equals("put")) tog(jag, new JSONObject(rad.substring(5)).optString("data", ""));
                }
            }
            throw new IOException("slut");
        } finally { c.disconnect(); }
    }

    private void tog(Thread jag, String data) throws Exception {
        long n = 1;
        if (data.startsWith("{")) {
            JSONObject o = new JSONObject(data);
            String p = o.getString("p");
            n = new JSONObject(p).getLong("n");
            synchronized (this) { if (trad != jag) return; vantar = new String[]{p, o.getString("s")}; }
        }
        boolean forst;
        synchronized (this) { if (trad != jag) return; forst = !ansluten; ansluten = true; }
        if (n > 1) vack.nu(false);
        if (n > 1 || forst) skriv("kv", String.valueOf(n));   // kvittot: webbläsaren vet att reserven inte behövs
    }

    private String adress(String del) { return url + "/fh/" + enhet + "/" + del + ".json?auth=" + auth; }

    /** Adresserna innehåller inloggningen och får aldrig hamna i loggen. */
    private void skriv(String del, String json) throws IOException {
        String a = adress(del);
        las(anrop(a + "&print=silent", json == null ? "DELETE" : "PUT", json));
    }

    private static HttpURLConnection oppna(String a, String metod) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(a).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(15000);
        c.setRequestMethod(metod);
        return c;
    }

    private static HttpURLConnection anrop(String a, String metod, String json) throws IOException {
        HttpURLConnection c = oppna(a, metod);
        if (json != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json;charset=utf-8");
            byte[] b = json.getBytes("UTF-8");
            c.setFixedLengthStreamingMode(b.length);
            try (OutputStream o = c.getOutputStream()) { o.write(b); }
        }
        return c;
    }

    /** Läser klart svaret, så att förbindelsen kan användas igen till nästa. */
    private static String las(HttpURLConnection c) throws IOException {
        int kod;
        try { kod = c.getResponseCode(); } catch (IOException e) { throw new IOException(e.getClass().getSimpleName()); }
        try (InputStream in = kod < 400 ? c.getInputStream() : c.getErrorStream()) {
            String t = in == null ? "" : new String(in.readAllBytes(), "UTF-8");
            if (kod >= 400) throw new IOException("svar " + kod);
            return t;
        }
    }
}
