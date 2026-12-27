package se.grutek.hjalp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.Map;

public class HalsaDrarTest {
    private static JSONObject lage(int ljud, int ring, int sjalv, int ljus, int text) throws JSONException {
        return new JSONObject().put("ljud", ljud).put("ring", ring).put("sjalv", sjalv).put("ljus", ljus).put("text", text);
    }

    @Test public void hojerMenSankerAldrig() throws Exception {
        JSONObject mal = lage(9, 5, 0, 120, 115);
        assertEquals(Collections.emptyList(), Halsa.skillnad(mal, lage(9, 5, 0, 120, 115)));
        assertEquals(Collections.emptyList(), Halsa.skillnad(mal, lage(15, 7, 0, 255, 115)));
        assertEquals(Arrays.asList("ljud", "ring", "ljus", "text"), Halsa.skillnad(mal, lage(0, 0, 0, 10, 130)));
        // Automatisk ljusstyrka: värdet ändras av Android och jämförs inte
        assertEquals(Collections.emptyList(), Halsa.skillnad(lage(9, 5, 1, 120, 100), lage(9, 5, 1, 4, 100)));
        assertEquals(Arrays.asList("sjalv"), Halsa.skillnad(lage(9, 5, 1, 120, 100), lage(9, 5, 0, 4, 100)));
    }

    @Test public void baraPaNatten() { assertFalse(Halsa.natt(1)); assertTrue(Halsa.natt(2)); assertTrue(Halsa.natt(4)); assertFalse(Halsa.natt(5)); assertFalse(Halsa.natt(14)); }

    @Test public void batterietLases() {
        String t = "  Time on battery: 1d 7h 13m 36s 606ms (100%) realtime, 1m\n    Capacity: 3000, Computed drain: 12\n    UID 1000: 0.0619 ( cpu=0.000582 (48s 999ms) )\n"
                + "    UID u0a118: 45.6 fg: 40 bg: 5 ( cpu=8.9 )\n    Uid u10a127: 3.5E-2 ( cpu=1 )\n    UID u0i9: 5 ( cpu=1 )\n";
        Map<Integer, Double> m = Drar.batteri(t);
        assertEquals(3, m.size());
        assertEquals(45.6, m.get(10118), 0.001);
        assertEquals(0.035, m.get(1010127), 0.0001);
        assertEquals(1440 + 7 * 60 + 13, Drar.tid(t));
        assertEquals(2, Drar.tid("  Time on battery: 2m 3s 1ms (5%)"));
        assertEquals(0, Drar.tid("  Time on battery: 3s 1ms (5%)"));
    }

    @Test public void platsenSorteras() throws Exception {
        JSONObject ut = new JSONObject();
        Drar.plats("App Size: 5\nPhotos Size: 700\nPackage Names: [\"a.b\",\"c.d\"]\nApp Sizes: [10,20]\nApp Data Sizes: [100,5]\nCache Sizes: [50,1]\n", ut, x -> x.toUpperCase());
        assertEquals("[[\"A.B\",10,100,50],[\"C.D\",20,5,1]]", ut.getJSONArray("appar").toString());
        assertEquals(700, ut.getJSONObject("sorter").getLong("bilder"));
    }

    @Test(expected = JSONException.class) public void utanSammanstallning() throws Exception { Drar.plats("Data-Free: 1K", new JSONObject(), x -> x); }

    @Test public void tonenGarInteOver() { for (short v : Ring.ton()) assertTrue(Math.abs(v) <= 32000); }
}
