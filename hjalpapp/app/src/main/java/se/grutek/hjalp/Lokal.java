package se.grutek.hjalp;

import android.content.ContentResolver;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.provider.Settings;

import java.io.IOException;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Förbindelsen till plattans egen adbd. Trådlös felsökning slås på när ett uppdrag behöver den och av igen efteråt,
 * om det var appen som slog på den. Allt anropas från en enda tråd (Hjalp).
 */
final class Lokal {
    private final Context c;
    private Adb adb;
    private boolean viSlogPa;
    long anvand;
    /** När appen senast stängde av en felsökning som den själv slagit på. */
    volatile long stangd;

    Lokal(Context c) {
        this.c = c;
        // Byttes appen ut eller stängdes den mitt i arbetet är felsökningen fortfarande på. Den stängs om någon minut, när installationen hunnit städa.
        viSlogPa = Plats.sp(c).getBoolean("egenAdb", false);
        if (viSlogPa) anvand = System.currentTimeMillis() - Hjalp.ADB_KVAR + 60000;
    }

    private void minns(boolean pa) { viSlogPa = pa; Plats.sp(c).edit().putBoolean("egenAdb", pa).commit(); }

    static boolean behorig(Context c) { return c.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == android.content.pm.PackageManager.PERMISSION_GRANTED; }

    static boolean wifi(Context c) {
        ConnectivityManager m = c.getSystemService(ConnectivityManager.class);
        for (Network n : m.getAllNetworks()) {
            NetworkCapabilities k = m.getNetworkCapabilities(n);
            if (k != null && k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return true;
        }
        return false;
    }

    Adb.Svar kor(String kommando, int maxByte, int tidMs) throws Exception {
        anvand = System.currentTimeMillis();
        boolean ny = adb == null;
        if (ny) adb = anslut();
        try {
            return adb.kor(kommando, maxByte, tidMs);
        } catch (IOException e) {
            stangAdb();
            // En gammal förbindelse kan ha dött med wifi. En ny har just svarat, så då är det kommandot som är felet.
            if (ny || e instanceof Adb.ForLang || e instanceof Adb.Startat) throw e;
            adb = anslut();
            return adb.kor(kommando, maxByte, tidMs);
        } finally { anvand = System.currentTimeMillis(); }
    }

    private Adb anslut() throws Exception {
        if (!behorig(c)) throw new IOException("Behörigheten saknas (pm grant … WRITE_SECURE_SETTINGS)");
        if (!wifi(c)) throw new IOException("Enheten har inget wifi, och utan det tillåter Android inte ADB");
        ContentResolver r = c.getContentResolver();
        Settings.Global.putInt(r, "development_settings_enabled", 1);
        Settings.Global.putLong(r, "adb_allowed_connection_time", 0);   // annars glöms godkännandet efter sju dagar
        Exception sist = null;
        BlockingQueue<Integer> portar = new LinkedBlockingQueue<>();
        NsdManager nsd = c.getSystemService(NsdManager.class);
        NsdManager.DiscoveryListener l = lyssnare(nsd, portar);
        nsd.discoverServices("_adb-tls-connect._tcp", NsdManager.PROTOCOL_DNS_SD, l);
        try {
            // Android 17 kan svara 0 fast felsökningen är på. Syns enhetens egen ADB redan på nätet var den på, och då ska den vara det efteråt också.
            Integer p = null;
            // Äldre Android svarar rätt, och där vore väntan bara fyra sekunder till före den första bilden.
            if (Settings.Global.getInt(r, "adb_wifi_enabled", 0) != 1 && (Build.VERSION.SDK_INT < 36 || (p = portar.poll(4, TimeUnit.SECONDS)) == null)) slaPa(r);
            long slut = System.currentTimeMillis() + 25000;
            for (; System.currentTimeMillis() < slut; p = null) {
                if (p == null) p = portar.poll(1, TimeUnit.SECONDS);
                if (p == null) continue;
                try { return new Adb(p, Nyckel.las(c), 5000); } catch (Exception e) { sist = e; }
                if (sist instanceof java.net.ConnectException && !viSlogPa && Settings.Global.getInt(r, "adb_wifi_enabled", 0) != 1) slaPa(r);   // porten var ett gammalt svar
            }
        } finally { try { nsd.stopServiceDiscovery(l); } catch (Exception ignored) { } }
        if (sist == null && Settings.Global.getInt(r, "adb_wifi_enabled", 0) != 1)
            throw new IOException("Trådlös felsökning kom inte igång. Wifi-nätet kan behöva godkännas en gång på skärmen");
        if (sist instanceof javax.net.ssl.SSLException) throw new IOException("Appens nyckel är inte godkänd. Öppna appen och godkänn ADB igen");
        throw new IOException(sist == null ? "Hittar inte plattans ADB" : "ADB svarar inte: " + sist.getMessage());
    }

    /** Har appen slagit på trådlös felsökning för ett uppdrag? Då stängs den av av sig själv. */
    boolean egen() { return viSlogPa; }

    /** Någon annan sköter avstängningen nu, så felsökningen får vara på när förbindelsen stängs. */
    void lamnaPa() { minns(false); stangAdb(); }

    /** Stänger av felsökningen vem som än slog på den. Pågår hjälp stängs den när hjälpen är slut i stället. */
    void stangAv(boolean senare) {
        minns(true);
        if (!senare) stang();
    }

    /** Porten där enhetens egen ADB svarar, eller 0. För Android 17, som kan säga att den är av fast den är på. */
    int syns() {
        BlockingQueue<Integer> portar = new LinkedBlockingQueue<>();
        NsdManager nsd = c.getSystemService(NsdManager.class);
        NsdManager.DiscoveryListener l = lyssnare(nsd, portar);
        try {
            nsd.discoverServices("_adb-tls-connect._tcp", NsdManager.PROTOCOL_DNS_SD, l);
            // Android minns tjänsten en stund efter att den stängts av, och då låg ringen kvar (Niklas och Jessis telefoner 2026-12-27)
            long slut = System.currentTimeMillis() + 4000;
            for (long kvar; (kvar = slut - System.currentTimeMillis()) > 0; ) {
                Integer p = portar.poll(kvar, TimeUnit.MILLISECONDS);
                if (p != null && svarar(p)) return p;
            }
            return 0;
        }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); return 0; }
        finally { try { nsd.stopServiceDiscovery(l); } catch (Exception ignored) { } }
    }

    static boolean svarar(int port) {
        try (java.net.Socket s = new java.net.Socket()) { s.connect(new java.net.InetSocketAddress("127.0.0.1", port), 1000); return true; }
        catch (IOException e) { return false; }
    }

    private void slaPa(ContentResolver r) {
        minns(true);
        Settings.Global.putInt(r, "adb_wifi_enabled", 1);
    }

    private static NsdManager.DiscoveryListener lyssnare(NsdManager nsd, BlockingQueue<Integer> portar) {
        return new NsdManager.DiscoveryListener() {
            public void onStartDiscoveryFailed(String t, int k) { }
            public void onStopDiscoveryFailed(String t, int k) { }
            public void onDiscoveryStarted(String t) { }
            public void onDiscoveryStopped(String t) { }
            public void onServiceLost(NsdServiceInfo s) { }
            @SuppressWarnings("deprecation")
            public void onServiceFound(NsdServiceInfo s) { losUpp(s, 3); }
            @SuppressWarnings("deprecation")
            void losUpp(NsdServiceInfo s, int kvar) {
                nsd.resolveService(s, new NsdManager.ResolveListener() {
                    // Androids uppslag klarar bara en i taget, och hemma svarar flera enheter
                    public void onResolveFailed(NsdServiceInfo i, int kod) {
                        if (kvar > 0) new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> losUpp(s, kvar - 1), 400);
                    }
                    public void onServiceResolved(NsdServiceInfo i) { if (egen(i.getHost())) portar.add(i.getPort()); }
                });
            }
        };
    }

    /** Bara den här enhetens egen adbd, aldrig en granne på samma wifi. */
    private static boolean egen(InetAddress a) {
        try { return a != null && NetworkInterface.getByInetAddress(a) != null; } catch (Exception e) { return false; }
    }

    private void stangAdb() { if (adb != null) adb.close(); adb = null; }

    void stang() {
        stangAdb();
        if (!viSlogPa) return;
        stangIgen();
        stangd = System.currentTimeMillis();
        minns(false);
    }

    /** Provknappen i Mobilkontroll: på för att visa ringarna. Minns att appen slog på den, så att den stängs även om appen startas om. */
    void prova() {
        minns(true);
        anvand = System.currentTimeMillis();
        slaPa(c.getContentResolver());
    }

    void stangIgen() { try { Settings.Global.putInt(c.getContentResolver(), "adb_wifi_enabled", 0); } catch (Exception ignored) { } }
}
