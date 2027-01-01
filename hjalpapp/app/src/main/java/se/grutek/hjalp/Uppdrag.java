package se.grutek.hjalp;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.os.UserManager;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.MessageDigest;
import java.security.spec.MGF1ParameterSpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

/** Utför ett kontrollerat uppdrag. Texten eller bilden som kommer tillbaka är svaret till hubben. */
final class Uppdrag {
    /** Apparna som får uppdateras. En APK måste dessutom ha samma signatur som den som redan är installerad. */
    static final List<String> APPAR = Arrays.asList("se.ronnyhub.launcher", "se.grutek.launcher", "se.grutek.hjalp", Uppdrag.SAVIDDEN, Uppdrag.TELEFON);
    /** Hubbens egen app (Niklas 2026-12-27) och telefonappen Samtal (2027-01-01). Bara de får också läggas in på en enhet som saknar dem, med samma signatur som hjälpappen själv. */
    static final String SAVIDDEN = "se.grutek.savidden", TELEFON = "se.grutek.telefon";
    private static final int MAX_TEXT = 200_000, MAX_APK = 60 * 1024 * 1024;

    static final class Svar {
        boolean ok = true;
        String text = "", bild;
        int b, h;
        /** Svaret kommer först när den nya versionen har startat (egen uppdatering). */
        boolean senare;
        /** Den första bilden stämmer fortfarande och är redan framme. */
        boolean redan;
    }

    private final Context c;
    private final Lokal adb;

    /** Någon annans konto används på skärmen. */
    private final boolean annatKonto;

    private final Appstopp appstopp;

    /** Körs när någon tryckt på knappen i en ruta, så att hubben får veta det direkt. */
    private final Runnable andrad;

    Uppdrag(Context c, Lokal adb, boolean annatKonto, Appstopp appstopp) { this(c, adb, annatKonto, appstopp, () -> { }); }
    Uppdrag(Context c, Lokal adb, boolean annatKonto, Appstopp appstopp, Runnable andrad) { this.andrad = andrad; this.c = c; this.adb = adb; this.annatKonto = annatKonto; this.appstopp = appstopp; }

    Svar kor(Brev u) throws Exception {
        switch (u.typ) {
            case "adb": return text(adb.kor(u.a.getString("cmd"), MAX_TEXT, Math.max(1, Math.min(120, u.a.optInt("sek", 30))) * 1000));
            case "skarm": return skarm();
            case "tryck": return ror("input swipe " + tal(u.a, "x") + " " + tal(u.a, "y") + " " + tal(u.a, "x") + " " + tal(u.a, "y") + " " + (u.a.optBoolean("lang") ? 900 : 60));
            case "svep": return ror("input swipe " + tal(u.a, "x") + " " + tal(u.a, "y") + " " + tal(u.a, "x2") + " " + tal(u.a, "y2") + " 350");
            case "knapp": return ror("input keyevent " + tal(u.a, "k"));
            case "text": return skriv(u.a);
            case "uppdatera": return uppdatera(u.a.getString("paket"), u.a.getString("url"), u.a.getString("sha256"), u.a.optBoolean("om"), u.n);
            case "ring": return ring(u);
            case "medd": kravAgaren(); return svar(Medd.visa(c, u.n, u.a.getString("text"), andrad));
            case "halsa": return svar(Halsa.spara(c, u.a.getBoolean("pa")));
            case "drar": return Drar.las(c, adb);
            case "taBort": return Appar.taBort(c, adb, u.a);
            case "play": return play(u.a.getBoolean("pa"));
            default: throw new IOException("Okänt uppdrag, uppdatera hjälpappen");
        }
    }

    /** Så länge efter trycket tas den första bilden, i millisekunder. */
    private static final int TIDIG = 150;

    /** Uppdrag som inte rör skärmen eller hjälpen: remsan ska inte visas och inget annat ändras. */
    static final List<String> FRISTAENDE = Arrays.asList("adb", "uppdatera", "ring", "medd", "halsa", "drar");

    private Svar ring(Brev u) throws Exception {
        if (!u.a.getBoolean("pa")) return svar(Ring.sluta(c, "stoppad") ? "Signalen är avstängd." : "Den ringde inte.");
        kravAgaren();
        return svar(Ring.ringa(c, u.n, andrad));
    }

    /** Rutorna syns bara i ägarens konto, och Android tystar appar i ett konto som inte används. */
    private void kravAgaren() throws IOException {
        if (Build.VERSION.SDK_INT >= 31 && !c.getSystemService(UserManager.class).isUserForeground()) throw new IOException("Ett annat konto används på enheten just nu, så det går inte");
    }

    private static Svar svar(String t) { Svar s = new Svar(); s.text = t; return s; }

    private static int tal(JSONObject a, String k) throws Exception {
        int v = a.getInt(k);
        if (v < 0 || v > 10000) throw new IOException("Fel värde");
        return v;
    }

    private static Svar text(Adb.Svar r) {
        Svar s = new Svar();
        s.ok = r.kod == 0;
        s.text = (new String(r.ut) + new String(r.fel)).trim() + (r.avkortat ? "\n… (avkortat)" : "") + (r.kod == 0 ? "" : "\n[felkod " + r.kod + "]");
        return s;
    }

    /** Tar emot en första bild direkt efter trycket. Sätts bara när uppdraget kom via Firebase. */
    interface Tidig { boolean bild(Svar s); }
    Tidig tidig;
    private long senastBild;   // kontrollsumma av den senaste okomprimerade bilden, 0 = ingen

    /**
     * Kör något på skärmen och svara med hur det ser ut efteråt. Via Firebase skickas en bild så fort trycket är gjort, och en till bara om
     * skärmen har ändrats sedan dess (Niklas 2026-12-28: klicken kändes inte snabbare).
     */
    private Svar ror(String cmd) throws Exception {
        Adb.Svar r = adb.kor(cmd, 2000, 20000);
        if (r.kod != 0) return text(r);
        long gjort = SystemClock.elapsedRealtime();
        if (tidig == null) { Thread.sleep(900); return skarm(); }
        Thread.sleep(TIDIG);
        Svar forst = skarm();
        long fore = senastBild;
        boolean gick = tidig.bild(forst);
        Thread.sleep(Math.max(0, 900 - (SystemClock.elapsedRealtime() - gjort)));
        Adb.Svar nu = adb.kor("screencap", 40_000_000, 30000);
        if (gick && fore != 0 && fore == summa(nu.ut)) { forst.redan = true; return forst; }
        return skarm(nu);
    }

    // Okomprimerat först: PNG tar en halv sekund extra att packa på plattan (mätt 2026-12-27)
    private Svar skarm() throws Exception { return skarm(adb.kor("screencap", 40_000_000, 30000)); }

    private Svar skarm(Adb.Svar r) throws Exception {
        Bitmap b = ra(r.ut);
        senastBild = b == null ? 0 : summa(r.ut);
        if (b == null) { r = adb.kor("screencap -p", 30_000_000, 30000); b = BitmapFactory.decodeByteArray(r.ut, 0, r.ut.length); }
        if (b == null) throw new IOException("Skärmen gick inte att läsa: " + new String(r.fel).trim());
        Svar s = new Svar();
        s.b = b.getWidth(); s.h = b.getHeight();
        float skala = Math.min(1f, 1280f / Math.max(s.b, s.h));
        Bitmap liten = skala == 1f ? b : Bitmap.createScaledBitmap(b, Math.round(s.b * skala), Math.round(s.h * skala), true);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        for (int kval = 70; ; kval -= 15) {
            o.reset();
            liten.compress(Bitmap.CompressFormat.JPEG, kval, o);
            if (o.size() < 250_000 || kval <= 25) break;
        }
        s.bild = Base64.getEncoder().encodeToString(o.toByteArray());
        return s;
    }

    static long summa(byte[] d) { java.util.zip.CRC32 k = new java.util.zip.CRC32(); k.update(d); return k.getValue() + 1; }

    /** screencap utan -p: bredd, höjd, format och färgrymd, fyra byte var, och sedan fyra byte per bildpunkt. null = något annat, ta PNG. */
    static int[] raMatt(byte[] d) {
        if (d.length < 16) return null;
        ByteBuffer h = ByteBuffer.wrap(d).order(ByteOrder.LITTLE_ENDIAN);
        int b = h.getInt(), hojd = h.getInt(), format = h.getInt();
        return format == 1 && b > 0 && hojd > 0 && b <= 10000 && hojd <= 10000 && d.length == 16 + 4L * b * hojd ? new int[]{b, hojd} : null;
    }

    private static Bitmap ra(byte[] d) {
        int[] m = raMatt(d);
        if (m == null) return null;
        Bitmap b = Bitmap.createBitmap(m[0], m[1], Bitmap.Config.ARGB_8888);
        b.copyPixelsFromBuffer(ByteBuffer.wrap(d, 16, d.length - 16));
        return b;
    }

    /* ---- Text: krypterad i webbläsaren med enhetens publika nyckel, så att varken hubben eller loggen ser den ---- */
    private Svar skriv(JSONObject a) throws Exception {
        Cipher k = Cipher.getInstance("RSA/ECB/OAEPPadding");
        k.init(Cipher.DECRYPT_MODE, Nyckel.las(c).privat, new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT));
        String t = new String(k.doFinal(Base64.getDecoder().decode(a.getString("c"))), "UTF-8");
        if (t.matches("[\\x20-\\x7e]+")) {
            // "input text" läser %s som mellanslag, så texten delas där
            for (String del : t.split("(?<=%)(?=s)")) {
                Adb.Svar r = adb.kor("input text '" + del.replace("'", "'\\''").replace(" ", "%s") + "'", 0, 20000);
                if (r.kod != 0) throw new IOException("Texten gick inte att skriva");
            }
        } else {
            // å, ä och ö klarar "input text" inte: klistra in i stället och töm urklippet direkt
            if (annatKonto) throw new IOException("å, ä och ö går bara att skriva i ägarens konto");   // urklippet där är ett annat, och det skulle klistras in
            ClipboardManager m = c.getSystemService(ClipboardManager.class);
            ClipData d = ClipData.newPlainText("", t);
            PersistableBundle x = new PersistableBundle();
            x.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
            d.getDescription().setExtras(x);
            m.setPrimaryClip(d);
            try { adb.kor("input keyevent 279", 0, 20000); Thread.sleep(500); } finally { m.clearPrimaryClip(); }
        }
        Thread.sleep(600);
        return skarm();
    }

    /** Släpper fram Play Butik förbi spärren i Ronnys Hub. Stängs med "pa": false, när hjälpen avslutas eller av sig själv efter tio minuter. */
    private Svar play(boolean pa) throws Exception {
        if (!pa) appstopp.stang(adb);
        else if (!appstopp.oppnaPlay(adb)) throw new IOException("Ronnys Hub öppnade inte Play Butik. Den måste ha appspärren på enheten");
        Thread.sleep(2000);
        return skarm();
    }

    /* ---- Uppdatera en app ---- */
    /**
     * Appen uppdaterar sig själv, utan signerat uppdrag (Niklas 2026-12-27). Hubben säger bara vilken version: adressen är fast, versionen måste vara
     * högre och filen signerad med vår nyckel, så den som bara kommer åt hubben kan inte lägga in något eget.
     */
    Svar sjalv(int kod, String summa) throws Exception {
        if (kod <= BuildConfig.VERSION_CODE) throw new IOException("Versionen är inte nyare");
        return uppdatera(c.getPackageName(), Plats.APPAR + "Fjarrhjalp-" + kod + ".apk", summa, false, 0);
    }

    /** Automatiska byten av GK Launcher och Ronnys Hub. Hubben ger länken, men paketen är fasta, versionen måste vara högre och signaturen vår. */
    Svar app(String paket, String url, String summa) throws Exception { return uppdatera(paket, url, summa, false, 0); }

    /** n = uppdragets nummer, 0 när appen uppdaterar sig själv. Skärmen tänds aldrig av en uppdatering (Niklas 2027-01-01). */
    private Svar uppdatera(String paket, String url, String summa, boolean om, long n) throws Exception {
        if (!APPAR.contains(paket)) throw new IOException("Appen får inte uppdateras härifrån");
        if (!url.startsWith("https://")) throw new IOException("Fel adress");
        // Ronnys platta har mobilnät med lite data, och utan wifi går installationen ändå inte
        if (!Lokal.wifi(c)) throw new IOException("Enheten har inget wifi, så inget hämtades");
        File f = new File(c.getExternalFilesDir(null), "ny.apk");
        try {
            hamta(url, summa, f);
            return installera(f, paket, om, n);
        } finally { f.delete(); }
    }

    /** Bygget som launchern själv lämnade över (Installera). Filen är redan kontrollerad mot sin summa. */
    Svar lamnad(File f) throws Exception {
        try { return installera(f, Installera.LAUNCHERN, false, 0); } finally { f.delete(); }
    }

    /** Till en ominstallation (Om): filen hämtas och kontrolleras innan appen tas bort. Den som anropar tar bort filen. */
    File hamtaNy(String paket, String url, String summa) throws Exception {
        if (!url.startsWith("https://")) throw new IOException("Fel adress");
        if (!Lokal.wifi(c)) throw new IOException("Enheten har inget wifi, så inget ändrades");
        File f = new File(c.getExternalFilesDir(null), "om.apk");
        boolean bra = false;
        try {
            hamta(url, summa, f);
            PackageManager pm = c.getPackageManager();
            PackageInfo ny = pm.getPackageArchiveInfo(f.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (ny == null || !paket.equals(ny.packageName)) throw new IOException("Filen är inte " + paket);
            if (!signatur(ny).equals(signatur(pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES)))) throw new IOException("Filen är inte signerad med vår nyckel");
            bra = true;
            return f;
        } finally { if (!bra) f.delete(); }
    }
    Svar laggIn(File f, String paket) throws Exception { return installera(f, paket, false, 0); }

    private Svar installera(File f, String paket, boolean om, long n) throws Exception {
        PackageManager pm = c.getPackageManager();
        PackageInfo ny = pm.getPackageArchiveInfo(f.getPath(), PackageManager.GET_SIGNING_CERTIFICATES), har;
        if (ny == null || !paket.equals(ny.packageName)) throw new IOException("Filen är inte " + paket);
        try { har = pm.getPackageInfo(paket, PackageManager.GET_SIGNING_CERTIFICATES); }
        catch (PackageManager.NameNotFoundException e) {
            if (!SAVIDDEN.equals(paket) && !TELEFON.equals(paket)) throw new IOException("Appen är inte installerad på enheten");
            har = null;
        }
        if (!signatur(ny).equals(signatur(har != null ? har : pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES)))) throw new IOException("Filen är inte signerad med vår nyckel");
        long fran = har == null ? 0 : har.getLongVersionCode(), till = ny.getLongVersionCode();
        if (n == 0 && till <= fran) throw new IOException("Versionen är inte nyare");
        Svar s = new Svar();
        if (till == fran && !om) { s.text = "Har redan version " + ny.versionName; return s; }
        // cat … | : installationen läser filen som shell, och systemet behöver inte komma åt appens mapp
        String cmd = "cat '" + f.getPath() + "' | pm install -r --user " + android.os.Process.myUid() / 100000 + " " + (till < fran ? "-d " : "") + "-S " + f.length();
        // Läses före bytet, för launchern stängs under det. Går ADB inte igång kommer felet här, efter ett försök i stället för tre.
        boolean hem = hemskarm(new String(adb.kor(FRAMME, 20000, 20000).ut), paket);
        appstopp.forInstallation(adb);
        if (paket.equals(c.getPackageName())) {
            if (n > 0) Plats.sp(c).edit().putLong("nyN", n).putLong("nyKod", till).commit();
            // Appen dör när den byts ut, så installationen måste leva utan förbindelsen
            adb.kor("cp '" + f.getPath() + "' /data/local/tmp/hjalp-ny.apk && (nohup sh -c 'sleep 2; pm install -r --user 0 /data/local/tmp/hjalp-ny.apk; rm -f /data/local/tmp/hjalp-ny.apk; " + Appstopp.kommando(0, false) + "' >/dev/null 2>&1 &)", 2000, 30000);
            s.senare = true;
            return s;
        }
        String ut;
        try {
            Adb.Svar r = adb.kor(cmd, 4000, 120000);
            ut = new String(r.ut) + new String(r.fel);
        } catch (IOException e) { ut = String.valueOf(e.getMessage()); }   // förbindelsen kan brytas fast bytet gick igenom, så versionen nedan avgör
        finally { appstopp.efterInstallation(adb); }
        long nu = 0;
        try { nu = pm.getPackageInfo(paket, 0).getLongVersionCode(); } catch (PackageManager.NameNotFoundException e) { /* gick inte att lägga in */ }
        s.ok = nu == till;
        if (s.ok && hem) hem(paket);
        s.text = s.ok ? fran == 0 ? "Lade in version " + till : "Bytte version " + fran + " till " + till : (nu == 0 ? "Appen lades inte in. " : "Version " + nu + " är kvar. ") + ut.trim();
        return s;
    }

    /** Vad som är framme, följt av alla hemskärmar på enheten. */
    private static final String FRAMME = "dumpsys window displays | grep -m1 mFocusedApp=; cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME";

    /** Var hemskärmen, eller appen som ska bytas, framme? Annars ska ingen avbrytas i det de gör. */
    static boolean hemskarm(String ut, String paket) {
        String[] rader = ut.split("\n");
        java.util.regex.Matcher m = java.util.regex.Pattern.compile(" u\\d+ ([\\w.]+)/").matcher(rader[0]);
        if (!m.find()) return false;
        String framme = m.group(1);
        if (framme.equals(paket)) return true;
        if (framme.equals("com.android.settings")) return false;   // har en reservhemskärm, men är nästan alltid inställningarna
        for (int i = 1; i < rader.length; i++) if (rader[i].trim().startsWith(framme + "/")) return true;
        return false;
    }

    /** OnePlus visar sin egen hemskärm när launchern stängs under bytet, tills någon trycker Hem (Niklas 2026-12-27). Hos Ronny får det inte bli så. */
    private void hem(String paket) {
        try {
            Thread.sleep(1500);
            String nu = new String(adb.kor(FRAMME, 20000, 20000).ut);
            if (nu.contains("mFocusedApp=ActivityRecord") && !hemskarm(nu, paket)) return;   // någon hann öppna något annat
            adb.kor("am start --user current -a android.intent.action.MAIN -c android.intent.category.HOME", 1000, 15000);
        } catch (Exception e) { android.util.Log.w("Fjarrhjalp", "Hemskärmen: " + e); }
    }

    private static Set<String> signatur(PackageInfo p) throws Exception {
        Set<String> s = new HashSet<>();
        if (p.signingInfo == null) throw new IOException("Signaturen gick inte att läsa");
        for (Signature x : p.signingInfo.getApkContentsSigners()) s.add(Plats.hex(MessageDigest.getInstance("SHA-256").digest(x.toByteArray())));
        if (s.isEmpty()) throw new IOException("Signaturen gick inte att läsa");
        return s;
    }

    private static void hamta(String url, String summa, File f) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(20000);
        h.setReadTimeout(30000);
        try (InputStream in = las(url, h.getInputStream())) { spara(in, summa, f); } finally { h.disconnect(); }
    }

    /** När GitHub strular kommer launcherns bygge från Drive via Apps Script, som bara kan svara med text: filen är base64-kodad. */
    static final String DRIVE = "https://script.google.com/";
    static InputStream las(String url, InputStream in) { return url.startsWith(DRIVE) ? Base64.getMimeDecoder().wrap(in) : in; }

    /** Sparar filen och kontrollerar att den är den som var menad. */
    static void spara(InputStream in, String summa, File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (FileOutputStream ut = new FileOutputStream(f)) {
            byte[] b = new byte[65536];
            long n = 0;
            for (int l; (l = in.read(b)) > 0; ) {
                if ((n += l) > MAX_APK) throw new IOException("Filen är för stor");
                d.update(b, 0, l);
                ut.write(b, 0, l);
            }
        }
        if (!Plats.hex(d.digest()).equalsIgnoreCase(summa)) throw new IOException("Filen är inte den du valde (fel kontrollsumma)");
    }
}
