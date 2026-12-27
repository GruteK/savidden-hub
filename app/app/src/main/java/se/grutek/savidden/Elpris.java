package se.grutek.savidden;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Elpriserna till rutan i snabbinställningarna och kvällens notis. Samma gränser för billigt och dyrt som i web/appen.js. */
final class Elpris {
    static final ZoneId ZON = ZoneId.of("Europe/Stockholm");

    /** Under en krona per kWh är elen alltid billig (Niklas 2026-12-27). Med skatt och moms, utan nätavgift. */
    static final double BILLIGT = 1;

    static final class Pris {
        final long t; final double p;
        Pris(long t, double p) { this.t = t; this.p = p; }
    }

    final List<Pris> alla = new ArrayList<>();

    Elpris(String json) {
        try {
            JSONObject o = new JSONObject(json);
            for (String dag : new String[]{"today", "tomorrow"}) {
                JSONArray l = o.optJSONArray(dag);
                for (int i = 0; l != null && i < l.length(); i++) {
                    JSONObject s = l.getJSONObject(i);
                    if (!s.isNull("p")) alla.add(new Pris(OffsetDateTime.parse(s.getString("t")).toInstant().toEpochMilli(), s.getDouble("p")));
                }
            }
        } catch (Exception e) { alla.clear(); }
    }

    List<Pris> dag(LocalDate d) {
        List<Pris> ut = new ArrayList<>();
        for (Pris x : alla) if (Instant.ofEpochMilli(x.t).atZone(ZON).toLocalDate().equals(d)) ut.add(x);
        return ut;
    }

    static double snitt(List<Pris> l) {
        double s = 0;
        for (Pris x : l) s += x.p;
        return l.isEmpty() ? 0 : s / l.size();
    }

    /** Priset som gäller nu, eller null när priserna är för gamla. */
    Pris nu(long nu) {
        Pris b = null;
        for (Pris x : alla) if (x.t <= nu && (b == null || x.t > b.t)) b = x;
        return b != null && nu - b.t < 3600000 ? b : null;
    }

    String niva(Pris x) {
        double m = snitt(dag(Instant.ofEpochMilli(x.t).atZone(ZON).toLocalDate())), d = x.p - m;
        return x.p < BILLIGT ? "billigt" : Math.abs(d) < 0.05 ? "normalt" : d < -0.12 * Math.abs(m) ? "billigt" : d > 0.12 * Math.abs(m) ? "dyrt" : "normalt";
    }

    static String ore(double p) { return Math.round(p * 100) + " öre"; }

    /** Billigaste (eller dyraste) sammanhängande timmarna under dygnet: "02–04, 27 öre". */
    static String basta(List<Pris> l, int timmar, boolean dyrast) {
        if (l.size() < 2) return "";
        long steg = l.get(1).t - l.get(0).t;
        int n = (int) Math.max(1, timmar * 3600000L / Math.max(60000, steg));
        double bast = 0;
        int vid = -1;
        for (int i = 0; i + n <= l.size(); i++) {
            double s = snitt(l.subList(i, i + n));
            if (vid < 0 || (dyrast ? s > bast : s < bast)) { bast = s; vid = i; }
        }
        if (vid < 0) return "";
        return kl(l.get(vid).t) + "–" + kl(l.get(vid).t + n * steg) + ", " + ore(bast);
    }

    private static String kl(long t) {
        java.time.ZonedDateTime z = Instant.ofEpochMilli(t).atZone(ZON);
        return z.getMinute() == 0 ? String.format(Locale.ROOT, "%02d", z.getHour()) : String.format(Locale.ROOT, "%02d:%02d", z.getHour(), z.getMinute());
    }

    /** Texten i kvällens notis, tom när morgondagens priser inte har kommit. */
    String imorgon(LocalDate idag) {
        List<Pris> l = dag(idag.plusDays(1));
        if (l.size() < 20) return "";
        return "Billigast " + basta(l, 2, false) + ". Dyrast " + basta(l, 2, true) + ". Snitt " + ore(snitt(l)) + ".";
    }
}
