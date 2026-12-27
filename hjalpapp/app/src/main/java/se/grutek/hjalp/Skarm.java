package se.grutek.hjalp;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Används bara vid installationen: koden till hubben, vad som är klart och knappen som godkänner ADB. */
public class Skarm extends Activity {
    /** Står öppet i appen, även i andra konton (Niklas och Jessi 2026-12-26). */
    private static final String DELAS = "Det här delas med Niklas i familjens hubb: vilka appar som är tillagda i kontot, när och varifrån de kom och om de har känsliga rätter. "
            + "Han kan också hämta en lista över vilka appar som drar batteri och tar plats, och ta bort en skadlig app härifrån. Inget om vad du gör i apparna delas.";
    private final Handler h = new Handler(Looper.getMainLooper());
    private TextView kod, lage, not;
    private Button adb;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(72, 120, 72, 72);
        text(l, "Fjärrhjälp", 28);
        if (Remsa.konto() != 0) {
            text(l, "Sköts från ägarens konto. Här visar appen bara remsan \"Niklas hjälper till\" när någon ser skärmen.", 18);
            text(l, DELAS, 18);
            l.setBackgroundColor(Color.parseColor("#24405A"));
            setContentView(l);
            return;
        }
        text(l, "Kod i hubben", 16);
        kod = text(l, Plats.kod(Plats.hash(this)), 40);
        lage = text(l, "", 18);
        adb = new Button(this);
        adb.setText("Godkänn ADB");
        adb.setOnClickListener(v -> godkann());
        l.addView(adb, new LinearLayout.LayoutParams(-2, -2));
        not = text(l, "", 16);
        text(l, DELAS, 16);
        ScrollView s = new ScrollView(this);
        s.setBackgroundColor(Color.parseColor("#24405A"));
        s.addView(l);
        setContentView(s);
        Hjalp.starta(this);
        if (getIntent().getBooleanExtra("godkann", false)) godkann();
    }

    @Override protected void onNewIntent(android.content.Intent i) { super.onNewIntent(i); if (adb != null && i.getBooleanExtra("godkann", false)) godkann(); }

    private TextView text(LinearLayout l, String t, int sp) {
        TextView v = new TextView(this);
        v.setText(t); v.setTextSize(sp); v.setTextColor(Color.WHITE); v.setPadding(0, 16, 0, 16);
        l.addView(v);
        return v;
    }

    private final Runnable rita = new Runnable() {
        @Override public void run() {
            SharedPreferences sp = Plats.sp(Skarm.this);
            String p = sp.getString("publik", ""), fel = sp.getString("adbFel", "");
            boolean kollad = sp.getLong("adbKollad", 0) > 0;
            lage.setText((p.isEmpty() ? sp.getLong("kontakt", 0) == 0 ? "Når inte hubben än" : "Väntar på att du godkänner enheten i hubben" : "Kopplad till hubben, nyckel " + Plats.avtryck(p))
                    + "\n" + (Lokal.behorig(Skarm.this) ? "Behörigheten finns" : "Behörigheten saknas, ges från datorn")
                    + "\n" + (Settings.canDrawOverlays(Skarm.this) ? "Remsan får visas" : "Remsan får inte visas, ges från datorn")
                    + "\n" + (!kollad ? "ADB är inte provat" : fel.isEmpty() ? "ADB fungerar" : "ADB: " + fel));
            h.postDelayed(this, 2000);
        }
    };
    @Override protected void onResume() {
        super.onResume();
        if (adb == null) return;
        SharedPreferences sp = Plats.sp(this);
        // Ett gammalt fel provas om när appen öppnas. Hubben svarar annars först om några minuter.
        if (!sp.getString("adbFel", "").isEmpty()) { sp.edit().remove("adbProvad").apply(); Hjalp.starta(this); }
        rita.run();
    }
    @Override protected void onPause() { super.onPause(); h.removeCallbacks(rita); }

    /** Datorn har öppnat port 5555 en kort stund. Då frågar Android på skärmen, och nyckeln gäller sedan även trådlöst. */
    private void godkann() {
        if (!adb.isEnabled()) return;
        adb.setEnabled(false);
        not.setText("Kryssa i Tillåt alltid och tryck Tillåt när frågan kommer.");
        new Thread(() -> {
            String t;
            try (Adb a = new Adb(5555, Nyckel.las(this), 240000)) {
                t = a.kor("echo hej", 100, 10000).kod == 0 ? "Godkänd." : "ADB svarar fel.";
                Plats.sp(this).edit().remove("adbProvad").putLong("adbGodkand", System.currentTimeMillis()).apply();
                Hjalp.starta(this);   // provas trådlöst nu
            } catch (java.net.ConnectException e) { t = "Datorn har inte öppnat port 5555 än."; }
            catch (Exception e) { t = "Gick inte: " + e.getMessage(); }
            String ut = t;
            runOnUiThread(() -> { not.setText(ut); adb.setEnabled(true); });
        }).start();
    }
}
