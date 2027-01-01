package se.grutek.hjalp;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicReference;

/** Frågar hubben efter uppdrag och kör dem ett i taget. Hubben bestämmer hur ofta: glest i vila, var fjärde sekund under hjälpen. */
public class Hjalp extends Service {
    private static final String LOGG = "Fjarrhjalp";
    static final long ADB_KVAR = 10 * 60000;
    private static final long REMSA_KVAR = 5 * 60000, DYGN = 24 * 3600000L, RAPPORT_GLEST = 3 * 60000, LIVLINA = 7 * 60000, APPAR_GLEST = 150000;

    private final Object vakt = new Object();
    private boolean vackt, fraga;
    private Snabb snabb;
    /** Det senaste svaret. Kommer samma uppdrag en gång till, via reserven, skickas svaret igen i stället för att uppdraget körs. */
    private JSONObject senastSvar;
    private volatile boolean slut;
    private Lokal adb;
    private Thread trad;
    private boolean remsa;
    /** Kontot som hjälpen gäller, om det är ett annat än ägarens. 0 annars. */
    private int annatKonto;
    /** Senaste uppdraget medan någon hjälper till på skärmen, 0 när ingen gör det. */
    private volatile long hjalpSenast;
    private final Appstopp appstopp = new Appstopp();
    private final Handler h = new Handler(Looper.getMainLooper());

    /** Tjänsten när den är igång, och bygget som launchern har lämnat över (Installera). */
    private static volatile Hjalp igang;
    private static final AtomicReference<Installera.Jobb> LAMNAT = new AtomicReference<>();

    /** Varför launcherns bygge inte kan tas emot nu. Tomt = det går bra. */
    static String upptagen(Context c) {
        Hjalp t = igang;
        if (!Lokal.behorig(c)) return "Fjärrhjälp saknar behörigheten";
        if (!Lokal.wifi(c)) return "Enheten har inget wifi";
        return t != null && t.hjalpSenast > 0 || Remsa.dator() ? "Någon hjälper till på enheten" : "";
    }

    static boolean lamna(Context c, Installera.Jobb j) {
        if (!LAMNAT.compareAndSet(null, j)) return false;
        Hjalp t = igang;
        try { if (t != null) t.vack(); else starta(c); }
        catch (RuntimeException e) { LAMNAT.compareAndSet(j, null); return false; }   // Android lät inte tjänsten starta
        return true;
    }

    private void taLamnat() {
        Installera.Jobb j = LAMNAT.getAndSet(null);
        if (j == null || !j.borja()) return;
        boolean ok = false;
        String text;
        try {
            Uppdrag.Svar s = new Uppdrag(this, adb, false, appstopp).lamnad(j.fil);
            ok = s.ok; text = s.text;
        } catch (Exception e) { text = e.getMessage() == null ? e.toString() : e.getMessage(); }
        Log.i(LOGG, "Launcherns bygge: " + text);
        j.klar(ok, text);
        if (hjalpSenast == 0) adb.stang();
    }

    /** I andra konton än ägarens visar appen bara remsan. */
    static void starta(Context c) { if (Remsa.konto() == 0) c.startForegroundService(new Intent(c, Hjalp.class)); }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager m = getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("vila", "Fjärrhjälp väntar", NotificationManager.IMPORTANCE_MIN));
        m.createNotificationChannel(new NotificationChannel("hjalp", "Någon hjälper till", NotificationManager.IMPORTANCE_LOW));
        visaNotis(false);
        adb = new Lokal(this);
        snabb = new Snabb(Plats.hash(this).substring(0, 16), this::vack);
        igang = this;
        Push.starta(this);
        startaSlingan();
        Livlina.satt(this);
        registerReceiver(tand, new IntentFilter(Intent.ACTION_SCREEN_ON));
        getContentResolver().registerContentObserver(Settings.Global.getUriFor("adb_wifi_enabled"), false, adbByte);
        getSystemService(ConnectivityManager.class).registerNetworkCallback(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifiAter);
    }

    /** Tänds skärmen är det ofta någon som väntar på hjälp: fråga hubben direkt, men högst en gång i minuten. */
    private final BroadcastReceiver tand = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            if (System.currentTimeMillis() - Plats.sp(c).getLong("kontakt", 0) >= 60000) vack();
        }
    };

    /** Hubben visar en ring runt enheten när trådlös felsökning är på, så den får veta det direkt. */
    private final ContentObserver adbByte = new ContentObserver(h) {
        @Override public void onChange(boolean egen) { kollaRingen(); }
    };

    private volatile long adbSokt;
    /** Porten där enhetens ADB svarade senast (Android 17), 0 = den är av. */
    private int adbPort;
    private final Runnable kollaIgen = () -> { adbSokt = 0; vack(); };

    /** Kollar nu och en gång till strax efter: Android behöver några sekunder för att starta eller stänga ADB. */
    private void kollaRingen() {
        kollaIgen.run();
        h.removeCallbacks(kollaIgen);
        h.postDelayed(kollaIgen, 6000);
    }

    /** Är trådlös felsökning på av någon annan anledning än att appen själv arbetar? Visar eller tar bort den orange ringen. */
    private boolean kollaAdb() {
        boolean pa = Settings.Global.getInt(getContentResolver(), "adb_wifi_enabled", 0) == 1;
        if (!pa && Build.VERSION.SDK_INT >= 37) {
            long nu = SystemClock.elapsedRealtime();
            // Letar på nätet högst var tredje minut, och bara när någon kan se ringen
            if ((adbSokt == 0 || nu - adbSokt > 170000) && getSystemService(PowerManager.class).isInteractive()) { adbSokt = nu; adbPort = Lokal.wifi(this) ? adb.syns() : 0; }
            else if (adbPort > 0 && !Lokal.svarar(adbPort)) adbPort = 0;
            pa = adbPort > 0;
        }
        // Ringen är för den som medvetet har slagit på ADB (Niklas 2026-12-27). Appens egna korta arbeten ska aldrig synas, inte heller medan Android stänger efter dem.
        long sedan = System.currentTimeMillis() - adb.stangd;
        boolean nyss = sedan >= 0 && sedan < 60000;
        if (prov > 0) { provPa |= pa; nyss = false; }
        if (pa && nyss && sedan < 10000 && !adb.egen()) adb.stangIgen();
        boolean visa = pa && (prov > 0 || !adb.egen()) && !nyss;
        if (pa && nyss) h.postDelayed(kollaIgen, 61000 - sedan);
        h.post(() -> Remsa.adb(this, visa));
        return visa;
    }

    /** Provet av ringarna från Mobilkontroll (Niklas 2026-12-27): numret medan det pågår, annars 0. */
    private volatile long prov;
    private volatile boolean provPa, provStada;
    private volatile String provText = "";
    private static final int PROV_SEK = 30, PROV_ROD = 10;

    /** ADB på i 30 sekunder, räknat från att den slås på här. Orange ring, och röd de sista tio. Klockan går på enheten, så provet slutar i tid även utan nät. */
    @SuppressWarnings("deprecation")
    private void prova(long n) {
        String nej = !Lokal.behorig(this) ? "Fjärrhjälp saknar behörigheten" : !Lokal.wifi(this) ? "Enheten har inget wifi"
                : prov > 0 || hjalpSenast > 0 || Remsa.dator() || Remsa.adbSyns() ? "ADB används redan på enheten" : "";
        if (!nej.isEmpty()) { provText = n + ":" + nej; return; }
        // Håller skärmen tänd, annars syns inte ringarna
        PowerManager.WakeLock tand = getSystemService(PowerManager.class).newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "hjalp:prov");
        tand.acquire((PROV_SEK + 5) * 1000);
        provPa = false;
        prov = n;
        provText = n + ":pa";
        adb.prova();
        h.postDelayed(() -> { if (prov == n) { Remsa.prova(this, PROV_ROD); vack(); } }, (PROV_SEK - PROV_ROD) * 1000);
        h.postDelayed(() -> slutProv(n), PROV_SEK * 1000);
    }

    private void slutProv(long n) {
        if (n == 0 || prov != n) return;
        adb.stangIgen();   // själva förbindelsen hör till slingan, som städar strax efter
        provText = n + (provPa ? ":klar" : ":ADB kom inte igång. Wifi-nätet kan behöva godkännas en gång på skärmen");
        provStada = true;
        prov = 0;
        kollaRingen();
    }

    /** OnePlus stänger av wifi när plattan sover och öppnar det en minut ibland (sett 2026-12-27). Fråga hubben direkt då, larmet kan komma för sent. */
    private final ConnectivityManager.NetworkCallback wifiAter = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network n) {
            if (System.currentTimeMillis() - Plats.sp(Hjalp.this).getLong("kontakt", 0) >= 60000) vack();
        }
    };

    private void vack() { vack(true); }

    /** fragaHubben = false när ett uppdrag har kommit via Firebase: då ska det köras direkt, inte vänta på ett svar från hubben. */
    private void vack(boolean fragaHubben) { synchronized (vakt) { vackt = true; fraga |= fragaHubben; vakt.notifyAll(); } }

    /** Hubben väckte enheten (Push). */
    static void vackt(Context c) {
        Hjalp t = igang;
        if (t == null) { starta(c); return; }
        // Processorn hålls vaken tills slingan har tagit sitt eget lås
        t.getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hjalp:vackt").acquire(10000);
        t.vack();
    }

    private void startaSlingan() { trad = new Thread(this::slinga, "hjalp"); trad.start(); }

    @Override public int onStartCommand(Intent i, int f, int id) {
        visaNotis(remsa);
        if (!trad.isAlive()) startaSlingan();   // t.ex. slut på minne mitt i en skärmbild
        vack();
        return START_STICKY;
    }

    @Override public void onDestroy() {
        igang = null;
        slut = true;
        unregisterReceiver(tand);
        getContentResolver().unregisterContentObserver(adbByte);
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(wifiAter);
        trad.interrupt();
        Ring.sluta(this, "stoppad");
        remsa(false);
        slutProv(prov);
        h.removeCallbacks(kollaIgen);
        h.post(() -> Remsa.adb(this, false));
        super.onDestroy();
    }

    /** Android kräver en notis för att tjänsten ska få vara igång. Appen har ingen rätt att visa notiser, så den syns inte (Niklas 2026-12-27): ringen och remsan visar när någon hjälper till. */
    private void visaNotis(boolean hjalper) {
        Notification n = new Notification.Builder(this, hjalper ? "hjalp" : "vila").setSmallIcon(R.drawable.notis).setOngoing(true)
                .setContentTitle(hjalper ? "Niklas hjälper till på skärmen" : "Fjärrhjälp väntar")
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, Skarm.class), PendingIntent.FLAG_IMMUTABLE)).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
    }

    private void remsa(boolean pa) {
        h.post(() -> {
            if (pa == remsa) return;
            remsa = pa;
            visaNotis(pa);
            if (pa) Remsa.visa(this); else Remsa.dolj();
        });
    }

    /* ---------------- Slingan ---------------- */

    private void slinga() {
        SharedPreferences sp = Plats.sp(this);
        PowerManager.WakeLock vaken = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hjalp:arbete");
        vaken.setReferenceCounted(false);
        Ring.sluta(this, "slut");   // stängdes appen medan den ringde är larmljudet fortfarande höjt
        Medd.kolla(this, this::vack);
        JSONObject svar = egenUppdateringKlar(sp), rapport = null, applista = null;
        JSONArray andra = null;
        long rapportTid = 0, apparTid = 0;
        // Filer från ett bygge som avbröts när appen stängdes
        File mapp = getExternalFilesDir(null);   // null precis efter starten, innan lagringen är klar
        File[] gamla = mapp == null ? null : mapp.listFiles((d, namn) -> namn.endsWith(".apk"));
        if (gamla != null) for (File f : gamla) if (System.currentTimeMillis() - f.lastModified() > 3600000) f.delete();
        // Ny version: prova ADB om fem minuter. Hubben släpper den till Ronnys platta först när provet gått bra på våra.
        if (sp.getInt("kordKod", 0) != BuildConfig.VERSION_CODE)
            sp.edit().putInt("kordKod", BuildConfig.VERSION_CODE).putLong("adbProvad", System.currentTimeMillis() - DYGN + 5 * 60000).remove("autoFel").apply();
        int fel = 0;
        long hubbTid = 0;   // när hubben ska frågas nästa gång
        while (!slut) {
            long vanta;
            boolean fragaNu;
            synchronized (vakt) { fragaNu = fraga; fraga = false; }
            vaken.acquire(5 * 60000);
            larm(LIVLINA);   // stängs appen mitt i arbetet startar larmet den igen
            taLamnat();
            redan = false;
            String[] direkt = snabb.ta();
            if (direkt != null) try {
                JSONObject s = utfor(direkt[0], direkt[1], sp, true);
                apparTid = 0;
                if (s != null && !redan && !snabb.svara(s)) svar = s;
            } catch (Exception e) { Log.w(LOGG, "Snabbvägen: " + e); }
            if (!fragaNu && svar == null && rapport == null && applista == null && andra == null && SystemClock.elapsedRealtime() < hubbTid) vanta = Math.max(1, hubbTid - SystemClock.elapsedRealtime());
            else try {
                JSONObject r = fraga(svar, rapport, applista, andra);
                svar = rapport = applista = null;
                andra = null;
                fel = 0;
                sp.edit().putString("status", r.optString("status")).putLong("kontakt", System.currentTimeMillis()).apply();
                vanta = Math.max(3, Math.min(3600, r.optInt("nasta", 180))) * 1000L;
                // Hubbens nyckel tas emot en enda gång. Den går inte att byta härifrån, bara genom att installera om appen.
                if ("godkand".equals(r.optString("status")) && sp.getString("publik", "").isEmpty() && !r.optString("publik").isEmpty())
                    sp.edit().putString("publik", r.getString("publik")).commit();
                if (r.has("p") && !sp.getString("publik", "").isEmpty()) { svar = utfor(r.getString("p"), r.getString("s"), sp, false); vanta = 0; apparTid = 0; if (r.getString("p").contains("\"taBort\"")) sp.edit().remove("andraTid").apply(); }
                // Ronny har rapporterat ett fel: samla loggen som Rapport bestämmer. Hubben kan be om den men inte ändra vad som läses.
                else if (!r.optString("rapport").isEmpty() && (rapportTid == 0 || SystemClock.elapsedRealtime() - rapportTid > RAPPORT_GLEST)) {
                    rapportTid = SystemClock.elapsedRealtime();
                    rapport = new JSONObject().put("id", r.getString("rapport")).put("text", Rapport.samla(this, adb));
                    if (hjalpSenast == 0) adb.stang();
                    vanta = 0;
                }
                else if (prov == 0) dagligKoll(sp);
                Medd.kolla(this, this::vack);
                // Bara Ronnys platta, och bara om Niklas har sparat ett läge där (Halsa)
                if (vanta > 0 && r.optBoolean("halsa") && prov == 0 && hjalpSenast == 0 && !Remsa.dator() && Halsa.dags(this)) { Halsa.kor(this, adb); adb.stang(); }
                if (r.optBoolean("stang")) { adb.stangAv(hjalpSenast > 0); kollaRingen(); }   // Stäng av i Mobilkontroll
                if (r.optBoolean("vack")) vackLaunchern();
                if (r.has("wol")) Vack.dator(this, r.getJSONObject("wol").optString("mac"));   // Väck datorn i Mobilkontroll
                if (!r.optBoolean("snabb") || !Lokal.wifi(this)) snabb.av();
                else if (r.has("snabbIn")) snabb.pa(r.getJSONObject("snabbIn"));
                if (r.has("push")) Push.satt(this, r.getJSONObject("push"));
                if (r.has("prov")) prova(r.getLong("prov"));
                // Hubben har en äldre lista över apparna än den som gäller
                if (vanta > 0 && r.has("applista") && (apparTid == 0 || SystemClock.elapsedRealtime() - apparTid > APPAR_GLEST)) {
                    apparTid = SystemClock.elapsedRealtime();
                    JSONObject l = Appar.lista(this);
                    if (!l.getString("d").equals(r.getString("applista"))) { applista = l; vanta = 0; }
                }
                if (vanta > 0 && r.has("ny")) nyVersion(sp, r.getJSONObject("ny"));
                if (vanta > 0 && r.has("launcher")) nyApp(Installera.LAUNCHERN, r.getJSONObject("launcher"));
                if (vanta > 0 && r.has("ronnyhub")) nyApp("se.ronnyhub.launcher", r.getJSONObject("ronnyhub"));
                if (vanta > 0 && r.has("om")) { ominstallera(sp, r.getJSONObject("om")); vanta = Math.min(vanta, 3000); }   // svaret går med i nästa fråga
                if (vanta > 0 && r.has("savidden")) nyApp(Uppdrag.SAVIDDEN, r.getJSONObject("savidden"));
                if (vanta > 0 && r.has("telefon")) nyApp(Uppdrag.TELEFON, r.getJSONObject("telefon"));
                if (vanta > 0 && prov == 0 && r.has("andra") && (andra = andraKonton(sp, r.getJSONObject("andra"))) != null) vanta = 0;
            } catch (Exception e) {
                Log.w(LOGG, "Hubben: " + e);
                // Ett svar som inte gick fram skickas igen. Inget nät: fråga glesare efter hand.
                vanta = Math.min(300, 10L << Math.min(5, fel++)) * 1000;
            }
            hubbTid = SystemClock.elapsedRealtime() + vanta;
            long nu = System.currentTimeMillis();
            if (nu - hjalpSenast >= REMSA_KVAR) avslutaHjalp();
            else vanta = Math.min(vanta, hjalpSenast + REMSA_KVAR - nu);   // skärmen ska bli som vanligt i tid även när hubben frågas glest
            if (provStada && prov == 0) { provStada = false; if (hjalpSenast == 0) adb.stang(); }
            if (nu - adb.anvand > ADB_KVAR) adb.stang();
            vaken.release();
            if (vanta > 0) vila(vanta);
        }
        snabb.av();
        adb.stang();
        if (vaken.isHeld()) vaken.release();
    }

    /** Väntar, men låter ett larm väcka enheten om den sover. */
    private void vila(long ms) {
        if (ms > 30000) larm(ms);
        synchronized (vakt) {
            try { if (!vackt) vakt.wait(ms); } catch (InterruptedException ignored) { }
            vackt = false;
        }
    }

    /** Ett enda larm, det senaste gäller. */
    private void larm(long ms) {
        PendingIntent p = PendingIntent.getBroadcast(this, 0, new Intent(this, Start.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager m = getSystemService(AlarmManager.class);
        long nar = SystemClock.elapsedRealtime() + ms;
        // Ett vanligt larm får dröja drygt två minuter till (läst på telefonen 2026-12-26). Undantaget från batterisparandet ger rätt till exakta.
        if (Build.VERSION.SDK_INT < 31 || m.canScheduleExactAlarms()) m.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, nar, p);
        else m.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, nar, p);
    }

    private void avslutaHjalp() {
        appstopp.stang(adb);
        hjalpSenast = 0;
        annatKonto = 0;
        remsa(false);
        Lugn.satt(this, false);
    }

    /** Bilden i svaret är redan skickad via Firebase och har inte ändrats. */
    private boolean redan;

    /** null = uppdraget har redan körts och svaret är skickat, eller håller på att komma en annan väg. */
    private JSONObject utfor(String p, String s, SharedPreferences sp, boolean viaFirebase) throws Exception {
        long n = new JSONObject(p).optLong("n");
        if (n <= sp.getLong("n", 0)) {   // samma uppdrag kan komma både via Firebase och via hubben
            if (viaFirebase) return null;
            if (senastSvar != null && senastSvar.optLong("n") == n) return senastSvar;
        }
        return senastSvar = kor(p, s, sp, n, viaFirebase);
    }

    private JSONObject kor(String p, String s, SharedPreferences sp, long n, boolean viaFirebase) throws Exception {
        JSONObject ut = new JSONObject().put("n", n);
        long start = SystemClock.elapsedRealtime();
        try {
            Brev u = Brev.oppna(p, s, sp.getString("publik", ""), Plats.hash(this).substring(0, 16), sp.getLong("n", 0), System.currentTimeMillis());
            sp.edit().putLong("n", u.n).commit();   // sparas först: ett uppdrag körs aldrig två gånger
            if ("slut".equals(u.typ)) {
                if (annatKonto > 0) try { Remsa.bortHos(adb, annatKonto); } catch (Exception e) { Log.w(LOGG, "Remsan: " + e); }   // försvinner annars själv inom fem minuter
                avslutaHjalp();
                adb.stang();
                return ut.put("ok", true).put("text", "Hjälpen är avslutad. Skärmen är som vanligt igen.");
            }
            boolean skarmen = !Uppdrag.FRISTAENDE.contains(u.typ);
            if (skarmen || hjalpSenast > 0) hjalpSenast = System.currentTimeMillis();
            if (skarmen) { remsa(true); Lugn.satt(this, true); }
            if (skarmen) annatKonto = Remsa.hosDenSomAnvander(this, adb, (int) (REMSA_KVAR / 1000));
            if (skarmen) appstopp.forlang(adb);
            Uppdrag jobb = new Uppdrag(this, adb, annatKonto > 0, appstopp, this::vack);
            if (viaFirebase) jobb.tidig = b -> {
                try { return snabb.tidigt(new JSONObject().put("n", n).put("ok", true).put("text", "").put("bild", b.bild).put("b", b.b).put("h", b.h).put("ms", SystemClock.elapsedRealtime() - start)); }
                catch (JSONException e) { return false; }
            };
            Uppdrag.Svar r = jobb.kor(u);
            if (r.senare) { Thread.sleep(60000); throw new java.io.IOException("Hjälpappen byttes inte ut"); }
            ut.put("ok", r.ok).put("text", r.text);
            if (r.bild != null) ut.put("bild", r.bild).put("b", r.b).put("h", r.h);
            ut.put("ms", SystemClock.elapsedRealtime() - start);   // enhetens egen tid, visas under Status i hubben
            redan = r.redan;
        } catch (Exception e) {
            Log.w(LOGG, "Uppdrag: " + e);
            ut.put("ok", false).put("text", e.getMessage() == null ? e.toString() : e.getMessage());
        }
        return ut;
    }

    /** Byter till en nyare version av appen: bara över wifi, aldrig medan någon hjälper till, och högst tre försök per version med sex timmar emellan. */
    private void nyVersion(SharedPreferences sp, JSONObject ny) {
        int kod = ny.optInt("kod");
        long nu = System.currentTimeMillis();
        int forsok = sp.getInt("autoKod", 0) == kod ? sp.getInt("autoForsok", 0) : 0;
        if (kod <= BuildConfig.VERSION_CODE || hjalpSenast > 0 || Remsa.dator() || !Lokal.wifi(this) || !Lokal.behorig(this)) return;
        if (forsok >= 3 || forsok > 0 && Math.abs(nu - sp.getLong("autoTid", 0)) < DYGN / 4) return;
        sp.edit().putInt("autoKod", kod).putInt("autoForsok", forsok + 1).putLong("autoTid", nu).commit();   // sparas först: en trasig version ska inte kunna gå runt
        String fel = "Versionen byttes inte ut";
        try {
            Log.i(LOGG, "Uppdaterar mig själv till " + kod);
            if (new Uppdrag(this, adb, false, appstopp).sjalv(kod, ny.optString("sha256")).senare) Thread.sleep(60000);   // appen startas om här
        } catch (Exception e) { fel = e.getMessage() == null ? e.toString() : e.getMessage(); }
        Log.w(LOGG, "Egen uppdatering: " + fel);
        sp.edit().putString("autoFel", "1." + kod + ": " + fel).apply();
        adb.stang();
    }

    /**
     * Hubben väljer när och vilket bygge (hjalpLauncher_, hjalpRonny_). Används enheten just nu får det vänta till nästa försök, utom när hubben
     * säger direkt: Ronnys platta på Beta, där någon sitter vid den och felsöker.
     */
    private void nyApp(String paket, JSONObject ny) {
        boolean direkt = ny.optBoolean("direkt");
        if (!Lokal.wifi(this) || !Lokal.behorig(this)) return;
        if (!direkt && (hjalpSenast > 0 || Remsa.dator() || getSystemService(PowerManager.class).isInteractive())) return;
        try { Log.i(LOGG, paket + ": " + new Uppdrag(this, adb, false, appstopp).app(paket, ny.getString("url"), ny.getString("sha256")).text); }
        catch (Exception e) { Log.w(LOGG, paket + " uppdaterades inte: " + e); }
        if (hjalpSenast == 0) adb.stang();
    }

    /** Avinstallera, installera om eller återställ (Om). Samma uppdrag körs aldrig två gånger, och svaret skickas med tills nästa. */
    private void ominstallera(SharedPreferences sp, JSONObject o) throws Exception {
        long n = o.optLong("n");
        if (n <= sp.getLong("omN", 0) || !Lokal.wifi(this) || !Lokal.behorig(this)) return;
        sp.edit().putLong("omN", n).remove("omSvar").commit();
        JSONObject svar = new Om(this, adb, new Uppdrag(this, adb, false, appstopp)).kor(o);
        sp.edit().putString("omSvar", svar.toString()).commit();
        if (hjalpSenast == 0) adb.stang();
    }

    private JSONObject egenUppdateringKlar(SharedPreferences sp) {
        long n = sp.getLong("nyN", 0);
        if (n == 0) return null;
        try {
            long kod = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            boolean ok = kod == sp.getLong("nyKod", -1);
            return new JSONObject().put("n", n).put("ok", ok).put("text", ok ? "Hjälpappen är uppdaterad till 1." + kod : "Hjälpappen har kvar version 1." + kod);
        } catch (Exception e) { return null; } finally { sp.edit().remove("nyN").remove("nyKod").commit(); }
    }

    /**
     * OnePlus "Optimering i vänteläge under sömn" stänger av både wifi och mobildata när skärmen är släckt, och då går enheten inte att nå eller
     * väcka (uppmätt på plattan 2026-12-27). Reglaget hålls därför av. En systemuppdatering kan slå på det igen, så det läses vid varje fråga.
     * Svar: -1 = finns inte på enheten, 0 = av, 1 = på och gick inte att stänga av.
     */
    private int sovNat() {
        if (!"oneplus".equalsIgnoreCase(Build.MANUFACTURER)) return -1;
        try {
            if (Settings.Secure.getInt(getContentResolver(), SOV_NAT, -1) == 0) return 0;
            Settings.Secure.putInt(getContentResolver(), SOV_NAT, 0);
            Log.i(LOGG, "Stängde av vilolägets nätavstängning");
        } catch (Exception e) { Log.w(LOGG, "Viloläget: " + e); }
        try { return Settings.Secure.getInt(getContentResolver(), SOV_NAT, -1) == 0 ? 0 : 1; } catch (Exception e) { return 1; }
    }
    private static final String SOV_NAT = "deepsleep_switch_state";

    /** OnePlus kan ta tillbaka undantaget från batterisparandet, t.ex. efter en systemuppdatering. Därför ges det igen varje dygn. */
    private static final String BATTERI = "(dumpsys deviceidle whitelist +se.grutek.hjalp; cmd appops set se.grutek.hjalp RUN_ANY_IN_BACKGROUND allow) >/dev/null 2>&1; ";

    /** Appens egna kontroller väntar tills skärmen är släckt, högst ett halvt dygn: Android visar en notis medan ADB är ansluten. */
    private boolean dags(long sedan, long glest) {
        return sedan >= glest && (sedan >= glest + DYGN / 2 || !getSystemService(PowerManager.class).isInteractive());
    }

    /** En gång per dygn: fungerar ADB fortfarande? Då syns ett fel i hubben innan hjälpen behövs. */
    private void dagligKoll(SharedPreferences sp) {
        long nu = System.currentTimeMillis();
        // Precis efter godkännandet startar ADB om, och då kan provet misslyckas fast allt är rätt: prova igen tills det går.
        boolean igen = !sp.getString("adbFel", "").isEmpty() && nu - sp.getLong("adbGodkand", 0) < 15 * 60000;
        if (!Lokal.behorig(this) || !igen && !dags(nu - sp.getLong("adbProvad", 0), DYGN)) return;
        sp.edit().putLong("adbProvad", nu).apply();
        String fel = "";
        try { if (adb.kor(BATTERI + "echo hej", 2000, 15000).kod != 0) fel = "ADB svarar fel"; } catch (Exception e) { fel = String.valueOf(e.getMessage()); }
        sp.edit().putString("adbFel", fel).putLong("adbKollad", nu).apply();
        adb.stang();
    }

    /**
     * ADB-knappen i Mobilkontroll går via launchern, och den får inte fråga hubben medan enheten sover. Här körs dess egen fråga nu.
     * Felsökningen lämnas på bara om launchern har ställt sitt larm för avstängning, annars stängs den av som vanligt. Bara väntande larm räknas: de
     * har raden "tag=" för sig, medan avbrutna larm och statistiken nämner samma namn långt efteråt (Jessis telefon 2026-12-27).
     */
    private void vackLaunchern() {
        if (!Lokal.behorig(this) || !Lokal.wifi(this)) return;
        try {
            String svar = new String(adb.kor("cmd deviceidle tempwhitelist -u 0 -d 120000 se.grutek.launcher >/dev/null 2>&1; cmd jobscheduler run -f -u 0 se.grutek.launcher 4712 >/dev/null 2>&1; "
                    + "for i in 1 2 3 4 5 6 7 8; do sleep 3; dumpsys alarm | grep -q '^ *tag=[*]walarm[*]:se.grutek.launcher.FELSOKNING_AV' && { sleep 3; echo tagen; break; }; done", 500, 60000).ut);
            if (svar.contains("tagen")) { adb.lamnaPa(); return; }
        } catch (Exception e) { Log.w(LOGG, "Launchern: " + e); }   // stänger launchern av felsökningen bryts förbindelsen här
        if (hjalpSenast == 0) adb.stang();
    }

    /** Apparna i enhetens andra konton, där en skadlig app också kan hamna. Det kräver ADB, så det görs var sjätte timme, och en gång per dygn om enheten bara har ett konto. */
    private JSONArray andraKonton(SharedPreferences sp, JSONObject har) {
        long nu = System.currentTimeMillis(), glest = sp.getBoolean("andraFinns", false) ? DYGN / 4 : DYGN;
        if (!Lokal.behorig(this) || !Lokal.wifi(this) || !dags(Math.abs(nu - sp.getLong("andraTid", 0)), glest)) return null;
        JSONArray ut = new JSONArray();
        try {
            JSONArray l = Appar.andra(adb);
            sp.edit().putLong("andraTid", nu).putBoolean("andraFinns", l != null).apply();
            for (int i = 0; l != null && i < l.length(); i++) if (!l.getJSONObject(i).getString("d").equals(har.optString(l.getJSONObject(i).getString("konto")))) ut.put(l.getJSONObject(i));
        } catch (Exception e) {
            Log.w(LOGG, "Andra konton: " + e);
            sp.edit().putLong("andraTid", nu - glest + 3600000L).apply();   // nytt försök om en timme
        }
        if (hjalpSenast == 0) adb.stang();
        return ut.length() == 0 ? null : ut;
    }

    /* ---------------- Hubben ---------------- */

    private JSONObject fraga(JSONObject svar, JSONObject rapport, JSONObject applista, JSONArray andra) throws Exception {
        SharedPreferences sp = Plats.sp(this);
        BatteryManager b = getSystemService(BatteryManager.class);
        JSONObject appar = new JSONObject();
        for (String a : Uppdrag.APPAR) try { appar.put(a, getPackageManager().getPackageInfo(a, 0).getLongVersionCode()); } catch (PackageManager.NameNotFoundException ignored) { }
        JSONObject q = new JSONObject().put("action", "fjarrhjalp").put("hemlig", Plats.hemlig(this))
                .put("modell", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE)
                .put("rsa", Base64.getEncoder().encodeToString(Nyckel.las(this).publik.getEncoded()))
                .put("batteri", b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)).put("laddar", b.isCharging())
                .put("wifi", Lokal.wifi(this)).put("behorig", Lokal.behorig(this)).put("remsa", Settings.canDrawOverlays(this))
                .put("skarm", getSystemService(PowerManager.class).isInteractive()).put("adb", kollaAdb()).put("sovNat", sovNat()).put("prov", provText).put("ring", Ring.lage(this)).put("medd", Medd.lage(this)).put("halsa", Halsa.lage(this))
                .put("styr", hjalpSenast > 0 ? "hjalp" : Remsa.dator() ? "dator" : "").put("batteriUndantag", getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()))
                .put("autoFel", sp.getString("autoFel", "")).put("adbFel", sp.getString("adbFel", "")).put("adbKollad", sp.getLong("adbKollad", 0)).put("appar", appar);
        q.put("fb", snabb.lage()).put("pushK", Push.konfig(this)).put("push", sp.getString("push", ""));
        if (sp.contains("omSvar")) q.put("om", new JSONObject(sp.getString("omSvar", "{}")));
        if (svar != null) q.put("svar", svar);
        if (rapport != null) q.put("rapport", rapport);
        if (applista != null) q.put("applista", applista);
        if (andra != null) q.put("andra", andra);
        HttpURLConnection c = (HttpURLConnection) new URL(Plats.HUBB).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
        try {
            try (OutputStream o = c.getOutputStream()) { o.write(q.toString().getBytes("UTF-8")); }
            try (InputStream in = c.getInputStream()) {
                JSONObject r = new JSONObject(new String(in.readAllBytes(), "UTF-8"));
                if (!r.optBoolean("ok")) throw new java.io.IOException(r.optString("error", "okänt fel"));
                return r.getJSONObject("data");
            }
        } finally { c.disconnect(); }
    }
}
