package se.grutek.savidden;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.util.Log;

/** Elpriset nu som ruta i Androids snabbinställningar. Läses när panelen dras ner, aldrig annars. */
public class Ruta extends TileService {
    private final Handler h = new Handler(Looper.getMainLooper());

    @Override public void onStartListening() {
        if (visa()) return;
        new Thread(() -> {
            try { Koll.hamta(getApplicationContext()); } catch (Exception e) { Log.w("Savidden", "Rutan: " + e); }
            h.post(this::visa);
        }).start();
    }

    private boolean visa() {
        Tile t = getQsTile();
        if (t == null) return true;
        Elpris e = new Elpris(Installningar.sp(this).getString("priser", ""));
        Elpris.Pris p = e.nu(System.currentTimeMillis());
        t.setLabel(p == null ? "Elpriset" : Elpris.ore(p.p));
        t.setSubtitle(p == null ? Installningar.sp(this).getString("token", "").isEmpty() ? "Logga in i appen" : "Hämtas" : e.niva(p));
        t.setState(p != null && e.niva(p).equals("billigt") ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.updateTile();
        return p != null;
    }

    @SuppressWarnings("deprecation")
    @Override public void onClick() {
        Intent i = new Intent(this, Skarm.class).putExtra("flik", "el").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 7, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        else startActivityAndCollapse(i);
    }
}
