package se.grutek.hjalp;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.UserManager;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;

/**
 * Remsan "Niklas hjälper till" överst på skärmen och den röda ringen runt den. De går inte att trycka på och syns även i kioskläget, där notiser är dolda.
 *
 * Android visar bara en apps rutor för kontot appen körs i. Används plattan av ett annat konto (Jessis) visas remsan därför av appen
 * i det kontot, på begäran från Hjalp via ADB. Där gör appen inget annat. Kan den inte visas blir det ingen skärmbild.
 *
 * Samma sak visas när en dator arbetar mot enheten med adb. Datorn upprepar då: am broadcast --user current -n se.grutek.hjalp/.Remsa
 * --ez dator true --ei sek 45, och slutar med --ei sek 0.
 */
public class Remsa extends BroadcastReceiver {
    private static final int VISAS = 7;
    private static final Handler H = new Handler(Looper.getMainLooper());
    private static final Runnable BORT = Remsa::rita;
    /** Hur länge remsan ska visas (elapsedRealtime), för hjälp från hubben och för datorn var för sig. */
    private static long hjalpTill, datorTill;
    /** Trådlös felsökning är på, utan att appen själv behöver den: orange ring som påminner om att stänga av. */
    private static boolean adbPa;
    /** Färgen på det som visas nu, 0 när inget visas. */
    private static int farg;
    /** Det som visas nu håller skärmen tänd. */
    private static boolean tand;
    private static Context app;
    private static WindowManager fonster;
    private static final List<View> VYER = new ArrayList<>();

    /** Kontot som appen körs i. Allt utom remsan sköts från ägarens konto. */
    static int konto() { return android.os.Process.myUid() / 100000; }

    /** I ägarens konto, från huvudtråden. Hjalp håller reda på tiden. */
    static void visa(Context c) { app = c.getApplicationContext(); hjalpTill = Long.MAX_VALUE; rita(); }
    static void dolj() { hjalpTill = 0; rita(); }
    static void adb(Context c, boolean pa) { app = c.getApplicationContext(); if (adbPa != pa) { adbPa = pa; rita(); } }

    static boolean adbSyns() { return adbPa; }

    /** Den röda ringen i slutet av provet i Mobilkontroll. */
    static void prova(Context c, int sek) { app = c.getApplicationContext(); datorTill = SystemClock.elapsedRealtime() + sek * 1000L; rita(); }

    static boolean dator() { return datorTill > SystemClock.elapsedRealtime(); }

    private static boolean rita() {
        long nu = SystemClock.elapsedRealtime(), slut = Math.max(hjalpTill, datorTill);
        H.removeCallbacks(BORT);
        int ny = slut > nu ? Ram.ROD : adbPa ? Ram.ORANGE : 0;
        // Skärmen släcks inte av sig själv medan ADB medvetet är på (Niklas 2027-01-01). Appens egna arbeten och hjälpen från hubben räknas inte,
        // så Jessis och Ronnys skärmar påverkas inte av dem. Det tänder aldrig en släckt skärm, och strömknappen släcker som vanligt.
        boolean hall = adbPa || datorTill > nu;
        if (ny != farg || hall != tand) bort();
        tand = hall;
        if (ny == 0) return true;
        if (ny == Ram.ORANGE) return !VYER.isEmpty() || oppna(ny, null);
        String text = hjalpTill > nu ? "Niklas hjälper till" : "Datorn arbetar på enheten";
        // Nästa ändring: det som tar slut först av det som visas
        long nasta = hjalpTill > nu && datorTill > nu ? Math.min(hjalpTill, datorTill) : slut;
        if (nasta != Long.MAX_VALUE) H.postDelayed(BORT, nasta - nu + 50);
        if (!VYER.isEmpty()) { ((TextView) VYER.get(0)).setText(text); return true; }
        TextView v = new TextView(app);
        v.setText(text);
        v.setTextColor(Color.WHITE);
        v.setTextSize(16);
        v.setPadding(48, 10, 48, 10);
        v.setBackgroundColor(Color.parseColor("#24405A"));
        return oppna(ny, v);
    }

    private static boolean oppna(int ny, TextView text) {
        if (!Settings.canDrawOverlays(app)) return false;
        fonster = app.getSystemService(WindowManager.class);
        farg = ny;
        try {
            if (text != null) {
                fonster.addView(text, fonster(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL));
                VYER.add(text);
            }
            Ram.visa(app, fonster, VYER, ny);
        } catch (Exception e) { Log.w("Fjarrhjalp", "Remsan: " + e); }   // går bara ringen inte att visa räcker texten
        return !VYER.isEmpty();
    }

    /** Ett fönster som släpper igenom alla tryck. */
    static WindowManager.LayoutParams fonster(int bredd, int hojd, int plats) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(bredd, hojd, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT);
        if (tand) p.flags |= WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        p.gravity = plats;
        p.alpha = 0.8f;   // över 0,8 stoppar Android tryck som går igenom rutan
        return p;
    }

    private static void bort() {
        for (View v : VYER) try { fonster.removeView(v); } catch (Exception e) { Log.w("Fjarrhjalp", "Remsan: " + e); }
        VYER.clear();
        farg = 0;
    }

    /** Bara ADB kan skicka hit (android.permission.DUMP i manifestet). */
    @Override public void onReceive(Context c, Intent i) {
        app = c.getApplicationContext();
        if (i.getBooleanExtra("appar", false)) {
            if (isOrderedBroadcast()) try { setResult(LISTA, Base64.getEncoder().encodeToString(Appar.lista(c).toString().getBytes("UTF-8")), null); }
            catch (Exception e) { Log.w("Fjarrhjalp", "Applistan: " + e); }
            return;
        }
        int sek = Math.max(0, Math.min(600, i.getIntExtra("sek", 0)));
        long till = sek == 0 ? 0 : SystemClock.elapsedRealtime() + sek * 1000L;
        if (i.getBooleanExtra("dator", false)) {
            boolean fore = dator();
            datorTill = till;
            if (fore != dator()) try { Hjalp.starta(c); } catch (Exception e) { Log.w("Fjarrhjalp", "Remsan: " + e); }   // hubben får veta det direkt
        }
        else if (konto() != 0) hjalpTill = till;
        else return;   // i ägarens konto bestämmer Hjalp
        if (rita() && sek > 0 && isOrderedBroadcast()) setResultCode(VISAS);
    }

    /** Vilket konto som används just nu. Är det ett annat än ägarens visas remsan där först, annars avbryts uppdraget. */
    static int hosDenSomAnvander(Context c, Lokal adb, int sek) throws Exception {
        // Android vet själv om ägarens konto är framme, så då behövs ingen fråga genom ADB före varje klick
        if (Build.VERSION.SDK_INT >= 31 && c.getSystemService(UserManager.class).isUserForeground()) return konto();
        Adb.Svar r = adb.kor("am get-current-user", 100, 10000);
        int k;
        try { k = Integer.parseInt(new String(r.ut).trim()); } catch (NumberFormatException e) { throw new IOException("Kunde inte se vilket konto som används"); }
        if (k == konto()) return k;
        String visa = sandning(k, sek) + " | grep -q 'result=" + VISAS + "'";
        // Första gången: lägg till appen i kontot. Den ser inget där, och kontots egna appar och data rörs inte.
        r = adb.kor(visa + " || { pm install-existing --user " + k + " " + BuildConfig.APPLICATION_ID + "; appops set --user " + k + " " + BuildConfig.APPLICATION_ID
                + " SYSTEM_ALERT_WINDOW allow; " + visa + "; }", 2000, 40000);
        if (r.kod != 0) throw new IOException("Remsan kunde inte visas i kontot som används, så skärmen visas inte. " + (new String(r.ut) + new String(r.fel)).trim());
        return k;
    }

    static void bortHos(Lokal adb, int k) throws Exception { adb.kor(sandning(k, 0), 500, 10000); }

    /** Svaret på frågan om kontots appar. */
    static final int LISTA = 8;
    static String listaHos(int k) { return till(k) + "--ez appar true"; }

    private static String sandning(int k, int sek) { return till(k) + "--ei sek " + sek; }
    private static String till(int k) {
        return "am broadcast --user " + k + " --include-stopped-packages --receiver-foreground -n " + BuildConfig.APPLICATION_ID + "/se.grutek.hjalp.Remsa ";
    }
}
