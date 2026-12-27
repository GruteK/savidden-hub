package se.grutek.hjalp;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * GK Launcher på samma enhet lämnar sitt nya bygge här när någon har tryckt på att installera det (Niklas 2026-12-27), så slipper man Androids fråga.
 * Bara launchern får anropa, och filen kontrolleras som alla andra: rätt app, högre version och vår signatur. Själva installationen körs
 * i Hjalps slinga, eftersom ADB bara används därifrån. Launchern stängs när den byts ut, så arbetet får inte bero på att den väntar.
 */
public class Installera extends ContentProvider {
    static final String LAUNCHERN = "se.grutek.launcher";

    /** Ett överlämnat bygge. Den som väntar kan dra tillbaka det tills slingan har börjat. */
    static final class Jobb {
        private static final int VANTAR = 0, KORS = 1, BORTA = 2;
        final File fil;
        private final AtomicInteger lage = new AtomicInteger(VANTAR);
        private final CountDownLatch klart = new CountDownLatch(1);
        private volatile boolean ok;
        private volatile String text = "";

        Jobb(File fil) { this.fil = fil; }
        boolean borja() { return lage.compareAndSet(VANTAR, KORS); }
        boolean draTillbaka() { return lage.compareAndSet(VANTAR, BORTA); }
        void klar(boolean ok, String text) { this.ok = ok; this.text = text; klart.countDown(); }
    }

    @Override public Bundle call(String metod, String arg, Bundle in) {
        kollaAnropare();
        Context c = getContext();
        String nej = Remsa.konto() != 0 ? "Bara i ägarens konto" : Hjalp.upptagen(c);
        if (!nej.isEmpty() || "kan".equals(metod)) return svar(nej.isEmpty(), nej);
        if (!"launcher".equals(metod) || in == null) return svar(false, "Okänt anrop");
        in.setClassLoader(ParcelFileDescriptor.class.getClassLoader());
        ParcelFileDescriptor p = in.getParcelable("fil");
        String summa = in.getString("sha256", "");
        if (p == null || summa.isEmpty()) return svar(false, "Filen saknas");
        File f = new File(c.getExternalFilesDir(null), "launcher-" + System.nanoTime() + ".apk");
        Jobb j = new Jobb(f);
        boolean kors = false;
        try {
            try (FileInputStream i = new ParcelFileDescriptor.AutoCloseInputStream(p)) { Uppdrag.spara(i, summa, f); }
            if (!Hjalp.lamna(c, j)) return svar(false, "Fjärrhjälp är upptagen");
            // Slingan kan vara mitt i en fråga till hubben. Dröjer det får launchern installera som vanligt i stället.
            if (!j.klart.await(30, TimeUnit.SECONDS) && j.draTillbaka()) return svar(false, "Fjärrhjälp är upptagen");
            kors = true;
            if (!j.klart.await(4, TimeUnit.MINUTES)) return svar(false, "Installationen tog för lång tid");
            return svar(j.ok, j.text);
        } catch (InterruptedException e) {
            kors = !j.draTillbaka();
            return svar(false, "Avbrutet");
        } catch (Exception e) {
            Log.w("Fjarrhjalp", "Launcherns bygge: " + e);
            return svar(false, e.getMessage() == null ? e.toString() : e.getMessage());
        } finally { if (!kors) f.delete(); }   // annars tar slingan bort den
    }

    private void kollaAnropare() {
        int uid = Binder.getCallingUid();
        PackageManager m = getContext().getPackageManager();
        String[] paket = m.getPackagesForUid(uid);
        if (paket == null || !Arrays.asList(paket).contains(LAUNCHERN) || m.checkSignatures(uid, android.os.Process.myUid()) != PackageManager.SIGNATURE_MATCH)
            throw new SecurityException("Bara GK Launcher");
    }

    private static Bundle svar(boolean ok, String text) {
        Bundle b = new Bundle();
        b.putBoolean("ok", ok);
        b.putString("text", text);
        return b;
    }

    @Override public boolean onCreate() { return true; }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
