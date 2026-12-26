package se.grutek.hjalp;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.Random;

/** Svaret från adb delas i paket var som helst, även mitt i ett huvud. */
public class AdbTest {
    private static final int CNXN = 0x4e584e43, OKAY = 0x59414b4f, CLSE = 0x45534c43, WRTE = 0x45545257;

    private static void skicka(Socket s, int typ, int a, int b, byte[] d) throws IOException {
        ByteBuffer u = ByteBuffer.allocate(24 + d.length).order(ByteOrder.LITTLE_ENDIAN);
        s.getOutputStream().write(u.putInt(typ).putInt(a).putInt(b).putInt(d.length).putInt(0).putInt(~typ).put(d).array());
    }
    private static int[] las(DataInputStream in) throws IOException {
        byte[] h = new byte[24];
        in.readFully(h);
        ByteBuffer b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN);
        int[] p = { b.getInt(), b.getInt(), b.getInt(), b.getInt() };
        in.readFully(new byte[p[3]]);
        return p;
    }
    private static void del(ByteArrayOutputStream o, int sort, byte[] d) throws IOException {
        o.write(ByteBuffer.allocate(5).order(ByteOrder.LITTLE_ENDIAN).put((byte) sort).putInt(d.length).array());
        o.write(d);
    }

    /** Kör ett kommando mot en låtsad adbd som svarar med strömmen i bitar om "bit" byte. */
    private static Adb.Svar kor(byte[] strom, int bit, int max) throws Exception {
        try (ServerSocket v = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            Thread t = new Thread(() -> {
                try (Socket s = v.accept()) {
                    DataInputStream in = new DataInputStream(s.getInputStream());
                    las(in);
                    skicka(s, CNXN, 1, 262144, "device::".getBytes());
                    int id = las(in)[1];
                    skicka(s, OKAY, 7, id, new byte[0]);
                    for (int i = 0; i < strom.length; i += bit) { skicka(s, WRTE, 7, id, Arrays.copyOfRange(strom, i, Math.min(strom.length, i + bit))); las(in); }
                    skicka(s, CLSE, 7, id, new byte[0]);
                    las(in);
                } catch (IOException e) { throw new IllegalStateException(e); }
            });
            t.start();
            try (Adb a = new Adb(v.getLocalPort(), null, 1000)) { return a.kor("x", max, 10000); } finally { t.join(); }
        }
    }

    @Test public void svaretBlirDetsammaHurDetAnDelas() throws Exception {
        byte[] ut = new byte[3000], fel = "fel".getBytes();
        new Random(1).nextBytes(ut);
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        del(o, 1, Arrays.copyOf(ut, 1000)); del(o, 1, new byte[0]); del(o, 2, fel); del(o, 1, Arrays.copyOfRange(ut, 1000, 3000)); del(o, 3, new byte[] { (byte) 137 });
        for (int bit : new int[] { 1, 2, 5, 7, 1005, 1006, 100000 }) {
            Adb.Svar r = kor(o.toByteArray(), bit, 10000);
            assertArrayEquals(ut, r.ut);
            assertArrayEquals(fel, r.fel);
            assertEquals(137, r.kod);
            assertFalse(r.avkortat);
            r = kor(o.toByteArray(), bit, 1500);
            assertEquals(1500, r.ut.length + r.fel.length);
            assertTrue(r.avkortat);
            assertEquals(137, r.kod);
        }
    }
}
