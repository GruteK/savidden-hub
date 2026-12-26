package se.grutek.hjalp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AppstoppTest {
    @Test public void kommandot() {
        assertEquals("am broadcast --user 0 -n se.ronnyhub.launcher/.Appstopp -a se.ronnyhub.launcher.APPSTOPP --ei min 10 --ez play true", Appstopp.kommando(10, true));
        assertFalse(Appstopp.kommando(0, false).contains("play"));
    }

    @Test public void svaret() {
        assertTrue(Appstopp.oppnad("Broadcasting: Intent { … }\nBroadcast completed: result=1, data=\"öppet\""));
        assertFalse(Appstopp.oppnad("Broadcast completed: result=0"));
    }
}
