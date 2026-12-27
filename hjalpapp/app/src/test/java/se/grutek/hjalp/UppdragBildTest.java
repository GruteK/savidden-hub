package se.grutek.hjalp;

import org.junit.Test;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertNull;

public class UppdragBildTest {
    private static byte[] bild(int b, int h, int format, int extra) {
        return ByteBuffer.allocate(16 + b * h * 4 + extra).order(ByteOrder.LITTLE_ENDIAN).putInt(b).putInt(h).putInt(format).putInt(1).array();
    }

    @Test public void baraHelaBilderIRattFormat() {
        assertArrayEquals(new int[]{3, 5}, Uppdrag.raMatt(bild(3, 5, 1, 0)));
        assertNull(Uppdrag.raMatt(bild(3, 5, 1, -4)));   // avkortad
        assertNull(Uppdrag.raMatt(bild(3, 5, 4, 0)));    // annat format
        assertNull(Uppdrag.raMatt("Fel".getBytes()));
        assertNull(Uppdrag.raMatt(new byte[0]));
    }
}
