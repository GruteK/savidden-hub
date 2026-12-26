package se.grutek.hjalp;

import static org.junit.Assert.*;

import org.junit.Test;

public class RapportTest {
    @Test public void adresserTappasPaNycklarOchInnehall() {
        assertEquals("W chromium: https://script.google.com/macros/s/(kod)/exec?… (12)",
                Rapport.tvatta("W chromium: https://script.google.com/macros/s/AKfycbwJoIuH3Q32aQP6DGPucxxz2ViX4Yui18nTq/exec?r=hemlig123&beta=1 (12)"));
        assertEquals("https://m.facebook.com/messages/?… slut", Rapport.tvatta("https://m.facebook.com/messages/#anna slut"));
        assertEquals("konto (e-post) saknas", Rapport.tvatta("konto ronny.test@example.com saknas"));
    }
    @Test public void vanligaRaderArOrorda() {
        String t = "12-26 22:10:01.123  1234  1250 E AndroidRuntime: java.lang.NullPointerException\n\tat se.ronnyhub.launcher.MainActivity.webbRensaKakor(MainActivity.java:638)";
        assertEquals(t, Rapport.tvatta(t));
    }
    @Test public void baraVaraEgnaAppar() {
        for (String app : Uppdrag.APPAR) assertTrue(app.startsWith("se."));
        assertTrue(Rapport.logg("se.grutek.hjalp").contains("--uid=$U"));
    }
}
