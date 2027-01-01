package se.grutek.savidden;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;

/** Det som bara gäller appen på den här enheten. Hubbens egna inställningar finns på sidan. Öppnas från menyn (savidden://installningar). */
public class Installningar extends Activity {
    static SharedPreferences sp(Context c) { return c.getSharedPreferences("app", MODE_PRIVATE); }

    private LinearLayout l;
    private Switch vantar;
    private TextView brandLage;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        int m = dp(20);
        l.setPadding(m, m, m, m);
        ScrollView s = new ScrollView(this);
        s.setFillViewport(true);
        s.addView(l);
        s.setOnApplyWindowInsetsListener((v, i) -> {
            android.graphics.Insets k = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(k.left, k.top, k.right, k.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(s);

        rubrik("Säkerhet");
        val("Lås appen", "Fingeravtryck eller skärmlåset när appen öppnas. Då går det inte heller att ta skärmbilder i den.", "las", sw -> {
            if (sw.isChecked() && !getSystemService(KeyguardManager.class).isDeviceSecure()) {
                sw.setChecked(false);
                Toast.makeText(this, "Enheten behöver ett skärmlås först", Toast.LENGTH_LONG).show();
            }
        });
        rubrik("Brandlarm");
        val("Brandlarm", "Ringer som ett väckarljus när en brandvarnare larmar, även när telefonen är på ljudlös. Notisen kommer oftast inom en minut, men kan dröja eller utebli om nätet, "
                + "strömmen hemma eller någon av tjänsterna ligger nere. Den ersätter aldrig varnarna.", "notisBrand", sw -> { notisratt(sw); brand(false); });
        brandLage = text(Brand.lage(this), true);
        knapp("Prova brandlarmet", k -> {
            if (!sp(this).getBoolean("notisBrand", false)) { Toast.makeText(this, "Slå på brandlarmet först", Toast.LENGTH_LONG).show(); return; }
            brand(true);
        });
        if (sp(this).getBoolean("agare", false))
            val("Elen till kaninerna och frysarna", "När båda kaninkamerorna är borta samtidigt, för då kan jordfelsbrytaren ha löst ut. Vanligt notisljud. Brandlarmet måste vara på, "
                    + "för notisen kommer samma väg.", "notisEl", true, sw -> { notisratt(sw); if (sp(this).getBoolean("notisBrand", false)) brand(false); });
        rubrik("Notiser");
        val("Morgondagens elpris", "En gång om dagen, med de billigaste och dyraste timmarna.", "notisPris", this::notisratt);
        val("Larm från hubben", "Samma larm som på Översikt, till exempel lågt solbatteri. Kan dröja upp till en halvtimme, längre när telefonen vilar.", "notisLarm", this::notisratt);
        if (sp(this).getBoolean("agare", false))
            val("Ronny rapporterar fel", "När Ronny har tryckt på Rapportera fel på sin sida. Kan dröja upp till en halvtimme, längre när telefonen vilar.", "notisRapport", this::notisratt);
        rubrik("Version");
        File skal = Skal.aktiv(this);
        TextView v = text("Appen " + BuildConfig.VERSION_NAME + ", hubben " + (skal == null ? "hämtas" : skal.getName().replaceAll("-.*", "")), false);
        knapp("Sök efter ny version", k -> sok(k, v));
        knapp("Hämta hubben på nytt", k -> {
            sp(this).edit().remove("skal").apply();
            startActivity(new Intent(this, Skarm.class).putExtra("laddaOm", true).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP));
            finish();
        });
        text("Hubbens sida uppdateras av sig själv. Kort som du väljer bort i appen ligger kvar på datorn.", true);
    }

    /** Anmäler valet till hubben, eller beställer ett prov som går samma väg som ett riktigt larm. */
    private void brand(boolean prov) {
        brandLage.setText("Vänta …");
        new Thread(() -> {
            String t;
            try { t = Brand.anmal(getApplicationContext(), prov); } catch (Exception e) { t = "Det gick inte: " + (e.getMessage() == null ? e.toString() : e.getMessage()); }
            String svar = t;
            runOnUiThread(() -> brandLage.setText(svar));
        }).start();
    }

    private void sok(Button k, TextView v) {
        k.setEnabled(false);
        v.setText("Söker …");
        new Thread(() -> {
            String svar;
            Uppdatera.Version ny = null;
            try { ny = Uppdatera.finns(); svar = ny == null ? "Du har den senaste versionen, " + BuildConfig.VERSION_NAME : "Version 1." + ny.kod + " finns"; }
            catch (Exception e) { svar = "Gick inte att söka, försök igen senare"; }
            String t = svar;
            Uppdatera.Version n = ny;
            runOnUiThread(() -> { v.setText(t); k.setEnabled(true); if (n != null) installera(this, n, v::setText); });
        }).start();
    }

    interface Lage { void satt(String t); }

    /** Hämtar och installerar. Första gången måste användaren tillåta installation från appen. */
    static void installera(Activity a, Uppdatera.Version v, Lage lage) {
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(a, "Tillåt Savidden att installera, gå sedan tillbaka och försök igen", Toast.LENGTH_LONG).show();
            a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            return;
        }
        lage.satt("Hämtar version 1." + v.kod + " …");
        new Thread(() -> {
            try { Uppdatera.installera(a.getApplicationContext(), v); a.runOnUiThread(() -> lage.satt("Installerar version 1." + v.kod + " …")); }
            catch (Exception e) { a.runOnUiThread(() -> lage.satt("Det gick inte: " + e.getMessage())); }
        }).start();
    }

    private void notisratt(Switch s) {
        if (s.isChecked() && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            vantar = s;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override public void onRequestPermissionsResult(int kod, String[] p, int[] svar) {
        if (vantar != null && (svar.length == 0 || svar[0] != PackageManager.PERMISSION_GRANTED)) {
            vantar.setChecked(false);
            Toast.makeText(this, "Slå på notiser för Savidden i Androids inställningar", Toast.LENGTH_LONG).show();
        }
        vantar = null;
    }

    private interface Vid { void andrad(Switch s); }

    private void val(String namn, String info, String nyckel, Vid vid) { val(namn, info, nyckel, false, vid); }

    private void val(String namn, String info, String nyckel, boolean forval, Vid vid) {
        Switch s = new Switch(this);
        s.setText(namn);
        s.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        s.setMinHeight(dp(52));
        s.setChecked(sp(this).getBoolean(nyckel, forval));
        s.setOnCheckedChangeListener((x, pa) -> {
            sp(this).edit().putBoolean(nyckel, pa).apply();
            Koll.planera(this);
            vid.andrad(s);
        });
        l.addView(s, new LinearLayout.LayoutParams(-1, -2));
        text(info, true);
    }

    private void rubrik(String t) {
        TextView v = text(t, false);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        v.setTypeface(null, android.graphics.Typeface.BOLD);
        v.setPadding(0, dp(l.getChildCount() == 1 ? 0 : 20), 0, dp(4));
    }

    private TextView text(String t, boolean liten) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, liten ? 14 : 16);
        if (liten) v.setAlpha(.7f);
        v.setPadding(0, 0, 0, dp(10));
        l.addView(v, new LinearLayout.LayoutParams(-1, -2));
        return v;
    }

    private interface Tryck { void tryck(Button b); }

    private void knapp(String t, Tryck f) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setMinHeight(dp(50));
        b.setOnClickListener(x -> f.tryck(b));
        l.addView(b, new LinearLayout.LayoutParams(-1, -2));
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
