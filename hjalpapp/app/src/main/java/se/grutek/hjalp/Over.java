package se.grutek.hjalp;

import android.app.Activity;
import android.os.Bundle;

/** Rutan (Ruta) ovanpå skärmlåset. Låset ligger kvar. */
public class Over extends Activity {
    @Override protected void onCreate(Bundle b) { super.onCreate(b); setShowWhenLocked(true); visa(); }
    @Override protected void onNewIntent(android.content.Intent i) { super.onNewIntent(i); setIntent(i); visa(); }

    private void visa() {
        Ruta r = Ruta.oppen(getIntent().getStringExtra("typ"));
        if (r == null) { finish(); return; }
        r.sida(this);
        setContentView(r.bygg(this));
    }

    /** Bakåt stänger inte rutan, bara knappen gör det. */
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { }
}
