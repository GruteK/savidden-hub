package se.grutek.hjalp;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.security.MessageDigest;

public class InstalleraTest {
    @Test public void ettTillbakadragetByggeKorsInte() {
        Installera.Jobb a = new Installera.Jobb(null), b = new Installera.Jobb(null);
        assertTrue(a.draTillbaka());
        assertFalse(a.borja());
        assertTrue(b.borja());
        assertFalse(b.draTillbaka());
    }

    @Test public void filenMasteHaRattSumma() throws Exception {
        byte[] d = "bygge".getBytes("UTF-8");
        File f = File.createTempFile("bygge", ".apk");
        Uppdrag.spara(new ByteArrayInputStream(d), Plats.hex(MessageDigest.getInstance("SHA-256").digest(d)), f);
        assertArrayEquals(d, Files.readAllBytes(f.toPath()));
        assertThrows(IOException.class, () -> Uppdrag.spara(new ByteArrayInputStream(d), "00", f));
        assertTrue(f.delete());
    }

    @Test public void filenFranDriveArBase64() throws Exception {
        byte[] d = new byte[200_000];
        new java.util.Random(1).nextBytes(d);
        String summa = Plats.hex(MessageDigest.getInstance("SHA-256").digest(d)), drive = Uppdrag.DRIVE + "macros/s/x/exec?action=apkBiljett";
        byte[] text = java.util.Base64.getEncoder().encode(d);
        File f = File.createTempFile("bygge", ".apk");
        Uppdrag.spara(Uppdrag.las(drive, new ByteArrayInputStream(text)), summa, f);
        assertArrayEquals(d, Files.readAllBytes(f.toPath()));
        Uppdrag.spara(Uppdrag.las("https://x.githubusercontent.com/a", new ByteArrayInputStream(d)), summa, f);
        assertThrows(IOException.class, () -> Uppdrag.spara(Uppdrag.las(drive, new ByteArrayInputStream("{\"ok\":false}".getBytes("UTF-8"))), summa, f));
        assertTrue(f.delete());
    }

    @Test public void hemskarmenOppnasBaraOmDenVarFramme() {
        String hem = "\n1 activities found:\n  Activity #0:\n    se.grutek.launcher/.MainActivity\n  Activity #1:\n    com.android.launcher/.Launcher\n  Activity #2:\n    com.android.settings/.FallbackHome\n", l = "se.grutek.launcher";
        assertTrue(Uppdrag.hemskarm("  mFocusedApp=ActivityRecord{a1b2 u0 se.grutek.launcher/.MainActivity t5}" + hem, l));
        assertTrue(Uppdrag.hemskarm("  mFocusedApp=ActivityRecord{a1b2 u10 com.android.launcher/.Launcher t5}" + hem, l));
        assertTrue(Uppdrag.hemskarm("  mFocusedApp=ActivityRecord{a1b2 u0 se.ronnyhub.launcher/.Main t5}" + hem, "se.ronnyhub.launcher"));
        assertFalse(Uppdrag.hemskarm("  mFocusedApp=ActivityRecord{a1b2 u0 com.facebook.orca/.Main t5}" + hem, l));
        assertFalse(Uppdrag.hemskarm("  mFocusedApp=ActivityRecord{a1b2 u0 com.android.settings/.Settings t5}" + hem, l));
        assertFalse(Uppdrag.hemskarm("  mFocusedApp=null" + hem, l));
        assertFalse(Uppdrag.hemskarm("", l));
    }
}
