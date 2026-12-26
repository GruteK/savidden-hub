package se.grutek.hjalp;

import static org.junit.Assert.*;

import org.junit.Test;

/** Ett riktigt uppdrag, signerat av web/hjalp.js i Chromium med en provnyckel. */
public class BrevTest {
    static final String P = "{\"v\":1,\"e\":\"4412b23174ece19b\",\"n\":1798299736000,\"t\":1798386136000,\"typ\":\"uppdatera\",\"a\":{\"paket\":\"se.ronnyhub.launcher\",\"url\":\"https://github.com/x.apk\",\"sha256\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"om\":false}}";
    static final String S = "GDLByQrV1EgYV2iGxgHsUQflL5Ms2OZ6RhfFijCfatP05GEbk8RQrhZIYwkmF2B+j6FAxCNe9qXx/IDt+FPe/Q==", PUB = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE9PSnknKlVi3z2P3bSvyCf2UprFFDT9C7YNX2FQUIb9JIvVAycd+Gftx13mkxyKz8sOvZCjdMCmUMXxLl0Zus9A==", E = "4412b23174ece19b";
    static final long N = 1798299736000L;

    @Test public void godtarEttAktaUppdrag() throws Exception {
        Brev b = Brev.oppna(P, S, PUB, E, N - 1, N);
        assertEquals("uppdatera", b.typ);
        assertEquals(N, b.n);
    }
    private void nekas(String p, String e, long senaste, long nu, String varfor) {
        try { Brev.oppna(p, S, PUB, e, senaste, nu); fail(varfor); }
        catch (Exception x) { assertTrue(x.toString(), x instanceof SecurityException && x.getMessage().contains(varfor)); }
    }
    @Test public void nekarAndradText() { nekas(P.replace("ronnyhub", "annatapp"), E, 0, N, "Fel signatur"); }
    @Test public void nekarAnnanEnhet() { nekas(P, "0000000000000000", 0, N, "annan enhet"); }
    @Test public void nekarSammaIgen() { nekas(P, E, N, N, "redan"); }
    @Test public void nekarForGammalt() { nekas(P, E, 0, N + 25 * 3600000L, "gammalt"); }
}
