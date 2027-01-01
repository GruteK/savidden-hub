package se.grutek.hjalp;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Process;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

/**
 * Avinstallera Savidden eller Samtal, eller installera om dem för felsökning (Niklas 2027-01-01: "logga alla inställningar, men installera utan
 * inställningar, när det fungerar kan man pröva att återställa inställningarna igen"). Ägaren trycker i Mobilkontroll. Hubben väljer bland de två
 * apparna och de tre sakerna här, aldrig något annat.
 *
 * Samtals inställningar hämtas före avinstallationen och ligger sedan bara här i appen. De skickas aldrig någonstans, och nummer är inte med.
 * En kopia som inte har återställts skrivs aldrig över: installeras den rena appen om en gång till gäller fortfarande den första.
 */
final class Om {
    private final Context c;
    private final Lokal adb;
    private final Uppdrag uppdrag;
    Om(Context c, Lokal adb, Uppdrag uppdrag) { this.c = c; this.adb = adb; this.uppdrag = uppdrag; }

    /** Svaret till hubben: { app, n, ok, text, borta: appen togs bort, sparat: en kopia finns }. */
    JSONObject kor(JSONObject o) throws Exception {
        JSONObject ut = new JSONObject().put("app", o.optString("app")).put("n", o.optLong("n")).put("ok", false).put("borta", false);
        try {
            String paket = paket(o.optString("app"));
            switch (o.optString("gor")) {
                case "bort": taBort(paket); ut.put("borta", true); kopia(paket).delete(); ut.put("text", "Appen är avinstallerad"); break;
                case "om": om(paket, o, ut); break;
                case "ater": aterstall(paket); ut.put("text", "Inställningarna är återställda"); break;
                default: throw new IOException("Okänt uppdrag, uppdatera Fjärrhjälp");
            }
            ut.put("ok", true);
        } catch (Exception e) {
            Log.w("Fjarrhjalp", "Ominstallation: " + e);
            ut.put("text", e.getMessage() == null ? e.toString() : e.getMessage());
        }
        try { ut.put("sparat", kopia(paket(o.optString("app"))).exists()); } catch (IOException e) { /* okänd app, felet står redan */ }
        return ut;
    }

    static String paket(String app) throws IOException {
        if ("telefon".equals(app)) return Uppdrag.TELEFON;
        if ("savidden".equals(app)) return Uppdrag.SAVIDDEN;
        throw new IOException("Appen får inte tas bort härifrån");
    }

    private void om(String paket, JSONObject o, JSONObject ut) throws Exception {
        File ny = null;
        try {
            // Den nya filen först: appen tas aldrig bort om det inte finns något att lägga in
            ny = uppdrag.hamtaNy(paket, o.getString("url"), o.getString("sha256"));
            if (finns(paket)) {
                if (Uppdrag.TELEFON.equals(paket)) spara(paket, o.optBoolean("utan"));
                taBort(paket);
            }
            ut.put("borta", true);
            Uppdrag.Svar s = uppdrag.laggIn(ny, paket);
            if (!s.ok) throw new IOException(s.text);
            ut.put("text", s.text);
        } finally { if (ny != null) ny.delete(); }
    }

    private void spara(String paket, boolean utan) throws Exception {
        File f = kopia(paket), klar = aterstalld(paket);
        if (f.exists() && !klar.exists()) return;
        try {
            Bundle b = c.getContentResolver().call(Uri.parse("content://" + paket + ".kopia"), "spara", null, null);
            String text = b == null ? null : b.getString("kopia");
            if (text == null || new JSONObject(text).getJSONObject("filer").length() == 0) throw new IOException("tomt svar");
            File tmp = new File(f.getPath() + ".ny");
            Files.write(tmp.toPath(), text.getBytes("UTF-8"));
            Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
            klar.delete();
        } catch (Exception e) {
            Log.w("Fjarrhjalp", "Kopian: " + e);
            if (f.exists()) klar.delete();   // den förra kopian är återställd men finns kvar, och är bättre än ingen
            else if (!utan) throw new IOException("Inställningarna gick inte att spara, så inget är ändrat");
        }
    }

    private void aterstall(String paket) throws Exception {
        File f = kopia(paket);
        if (!f.exists()) throw new IOException("Det finns inga sparade inställningar på telefonen");
        if (!finns(paket)) throw new IOException("Appen är inte installerad");
        Bundle b = new Bundle(), svar;
        b.putString("kopia", new String(Files.readAllBytes(f.toPath()), "UTF-8"));
        svar = c.getContentResolver().call(Uri.parse("content://" + paket + ".kopia"), "aterstall", null, b);
        if (svar == null || !svar.getBoolean("ok")) throw new IOException("Appen tog inte emot inställningarna");
        Files.write(aterstalld(paket).toPath(), new byte[0]);   // kopian ligger kvar tills nästa, men får skrivas över
    }

    private void taBort(String paket) throws Exception {
        if (!finns(paket)) return;
        Adb.Svar r = adb.kor("pm uninstall --user " + Process.myUid() / 100000 + " " + paket, 2000, 60000);
        if (finns(paket)) throw new IOException("Appen gick inte att avinstallera: " + (new String(r.ut) + new String(r.fel)).trim());
    }

    private boolean finns(String paket) {
        try { c.getPackageManager().getPackageInfo(paket, 0); return true; } catch (PackageManager.NameNotFoundException e) { return false; }
    }
    private File kopia(String paket) { return new File(c.getFilesDir(), "kopia-" + paket + ".json"); }
    private File aterstalld(String paket) { return new File(c.getFilesDir(), "kopia-" + paket + ".ater"); }
}
