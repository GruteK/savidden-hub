package se.grutek.savidden;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.util.List;

public class SkalTest {
    private static final Path WEB = Paths.get("../../web");

    /** Hubbens riktiga sw.js ska gå att läsa, annars slutar appen att uppdatera sidan. */
    @Test public void lasHubbensFillista() throws Exception {
        String sw = new String(Files.readAllBytes(WEB.resolve("sw.js")), "UTF-8"), v = Skal.version(sw);
        List<String> f = Skal.filer(sw);
        assertTrue(v.matches("\\d+"));
        assertTrue(f.contains("index.html") && f.contains("appen.js?v=" + v) && f.contains("appen.css?v=" + v));
        for (String x : f) {
            assertNotNull(x, Skal.filnamn(x));
            assertTrue(x, Files.exists(WEB.resolve(x.replaceAll("\\?.*", ""))));
        }
        assertTrue(new String(Files.readAllBytes(WEB.resolve("index.html")), "UTF-8").contains("app.js?v=" + v + "\""));
    }

    @Test public void filnamn() {
        assertEquals("index.html", Skal.filnamn(""));
        assertEquals("index.html", Skal.filnamn("#el"));
        assertEquals("ekonomi.html", Skal.filnamn("ekonomi.html?x=1#y"));
        assertEquals("app.js@v=158", Skal.filnamn("app.js?v=158"));
        assertEquals("icons+logo.svg", Skal.filnamn("icons/logo.svg"));
        assertNull(Skal.filnamn("../x"));
        assertNull(Skal.filnamn("a%2e%2e"));
    }

    @Test public void reservenUrRepot() throws Exception {
        String sha = "7b6258a69ff0ca515faa20086464baf721a2b0e2";
        assertEquals(sha, Skal.commit("[{\"sha\":\"" + sha + "\",\"commit\":{}}]"));
        assertNull(Skal.commit("[]"));
        assertNull(Skal.commit("[{\"sha\":\"../x\"}]"));
        assertEquals(271, Skal.sparat("v271-1a2b3c"));
        assertEquals(0, Skal.sparat(""));
        assertEquals(271, Skal.nummer("var CACHE = 'savidden-shell-v271';"));
        assertEquals(0, Skal.nummer("<html>"));
    }

    @Test public void elpris() throws Exception {
        LocalDate idag = LocalDate.of(2026, 12, 27);
        JSONObject o = new JSONObject();
        for (int d = 0; d < 2; d++) {
            JSONArray l = new JSONArray();
            for (int i = 0; i < 96; i++) {
                int t = i / 4;
                l.put(new JSONObject().put("t", idag.plusDays(d) + String.format("T%02d:%02d:00.000+01:00", t, i % 4 * 15)).put("p", t == 3 || t == 4 ? .25 : t == 17 || t == 18 ? 1.7 : .8));
            }
            o.put(d == 0 ? "today" : "tomorrow", l);
        }
        Elpris e = new Elpris(o.toString());
        assertEquals("Billigast 03–05, 25 öre. Dyrast 17–19, 170 öre. Snitt 83 öre.", e.imorgon(idag));
        Elpris.Pris nu = e.nu(java.time.OffsetDateTime.parse("2026-12-27T17:20:00+01:00").toInstant().toEpochMilli());
        assertEquals(1.7, nu.p, 1e-9);
        assertEquals("dyrt", e.niva(nu));
        // Under en krona är aldrig dyrt, inte ens dygnets dyraste timme (Niklas 2026-12-27)
        Elpris billig = new Elpris(o.toString().replace("1.7", "0.32").replace("0.8", "0.1").replace("0.25", "0.05"));
        Elpris.Pris topp = billig.nu(java.time.OffsetDateTime.parse("2026-12-27T17:20:00+01:00").toInstant().toEpochMilli());
        assertEquals(.32, topp.p, 1e-9);
        assertEquals("billigt", billig.niva(topp));
        assertNull(e.nu(java.time.OffsetDateTime.parse("2026-12-30T17:20:00+01:00").toInstant().toEpochMilli()));
        assertEquals("", new Elpris("").imorgon(idag));
        o.put("tomorrow", new JSONArray());
        assertEquals("", new Elpris(o.toString()).imorgon(idag));
    }
}
