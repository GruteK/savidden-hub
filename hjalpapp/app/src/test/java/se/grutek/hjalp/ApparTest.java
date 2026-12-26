package se.grutek.hjalp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.junit.Test;

import java.util.Arrays;
import java.util.HashSet;

public class ApparTest {
    private static JSONArray j(String s) throws org.json.JSONException { return new JSONArray(s.replace('\'', '"')); }

    @Test public void avtrycketBerorInteAvOrdningen() throws Exception {
        String a = "{'p':'a.b','n':'A','t':1,'v':'','r':[]}", b = "{'p':'c.d','n':'C','t':2,'v':'x','r':['over']}";
        String d = Appar.avtryck(j("[" + a + "," + b + "]"));
        assertEquals(d, Appar.avtryck(j("[" + b + "," + a + "]")));
        assertTrue(d.matches("[0-9a-f]{16}"));
        assertNotEquals(d, Appar.avtryck(j("[" + a + "," + b.replace("over", "admin") + "]")));
    }

    @Test public void paketUrInstallning() {
        assertEquals(new HashSet<>(Arrays.asList("a.b", "d.e")), Appar.paket("a.b/.C:d.e/f.G"));
        assertTrue(Appar.paket(null).isEmpty());
        assertTrue(Appar.paket("").isEmpty());
    }

    @Test public void baraEgnaKontonLases() {
        StringBuilder b = new StringBuilder();
        for (Appar.Konto k : Appar.konton("Users:\n\tUserInfo{0:Niklas:4c13} running\n\tUserInfo{10:Jessi: test:410} running\n\tUserInfo{11:Jobbprofil:1030} running\n"
                + "\tUserInfo{12:Av:410}\n\tUserInfo{13:Gäst:414} running\n\tUserInfo{999:Dubblerade:4001010} running\n")) b.append(k.nr).append(k.namn).append(';');
        assertEquals("10Jessi: test;", b.toString());
    }

    @Test public void baraRiktigaPaketTasBort() throws Exception {
        assertEquals(2, Appar.kontrollera(j("['com.junk.cleaner','org.chromium.webapk.a5717a371c42c4a2b_v2']")).length);
        for (String fel : new String[] { "[]", "['a.b; reboot']", "['a.b','--user']", "['a']", "['se.ronnyhub.launcher']", "['se.grutek.hjalp']", "['a.b','se.grutek.launcher']" })
            assertThrows(fel, java.io.IOException.class, () -> Appar.kontrollera(j(fel)));
    }
}
