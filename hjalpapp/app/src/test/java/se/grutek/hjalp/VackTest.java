package se.grutek.hjalp;

import static org.junit.Assert.*;

import org.junit.Test;

import java.net.InetAddress;

public class VackTest {
    @Test public void paketet() {
        byte[] b = Vack.paket("0A-1b-FF-00-7f-80");
        assertEquals(102, b.length);
        for (int i = 0; i < 6; i++) assertEquals((byte) 0xff, b[i]);
        byte[] mac = {0x0a, 0x1b, (byte) 0xff, 0, 0x7f, (byte) 0x80};
        for (int i = 6; i < 102; i++) assertEquals(mac[i % 6], b[i]);
        for (String fel : new String[]{null, "", "0A:1B:FF:00:7F:80", "0A-1B-FF-00-7F", "0A-1B-FF-00-7F-80-11", "GG-1B-FF-00-7F-80"}) assertNull(Vack.paket(fel));
    }

    @Test public void natetsAdress() throws Exception {
        assertEquals("192.168.1.255", Vack.alla(InetAddress.getByName("192.168.1.37"), 24).getHostAddress());
        assertEquals("10.0.3.255", Vack.alla(InetAddress.getByName("10.0.1.9"), 22).getHostAddress());
        assertEquals("192.168.1.127", Vack.alla(InetAddress.getByName("192.168.1.5"), 25).getHostAddress());
    }
}
