package se.grutek.hjalp;

import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.io.IOException;

/**
 * Ring plattan och Hitta telefonen (Niklas 2026-12-27): en hög signal i högst två minuter, även när ljudet är av. Den spelas som ett larm, så larmljudet
 * höjs under tiden och får sedan tillbaka sin nivå, även om appen stängs mitt i. Stoppas med knappen på skärmen eller från hubben. Kräver inte ADB
 * och inget wifi.
 */
final class Ring {
    static final int SEK = 120;
    private static final int HZ = 22050;
    private static AudioTrack spelar;
    private static long nr;

    private Ring() { }

    /** Läget som hubben visar: "nummer:pa", "nummer:hittad:tid" (knappen), "nummer:stoppad:tid" (hubben) eller "nummer:slut:tid" (två minuter gick). */
    static String lage(Context c) { return Plats.sp(c).getString("ring", ""); }

    static synchronized String ringa(Context c, long n, Runnable andrad) throws IOException {
        sluta(c, "stoppad");
        AudioManager m = c.getSystemService(AudioManager.class);
        int max = m.getStreamMaxVolume(AudioManager.STREAM_ALARM);
        SharedPreferences sp = Plats.sp(c);
        sp.edit().putInt("ringNiva", m.getStreamVolume(AudioManager.STREAM_ALARM)).putString("ring", n + ":pa").commit();   // sparas innan något ändras
        try {
            m.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
            short[] ton = ton();
            AudioTrack t = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(HZ).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(ton.length * 2).build();
            spelar = t;
            t.write(ton, 0, ton.length);
            t.setLoopPoints(0, ton.length, -1);
            for (AudioDeviceInfo d : m.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) t.setPreferredDevice(d);   // inte i ett par hörlurar
            t.play();
        } catch (RuntimeException e) {
            sluta(c, "stoppad");
            throw new IOException("Signalen gick inte att spela: " + e.getMessage());
        }
        nr = n;
        new Handler(Looper.getMainLooper()).postDelayed(() -> { synchronized (Ring.class) { if (nr != n) return; sluta(c, "slut"); } andrad.run(); }, SEK * 1000L);
        Ruta.visa(c, "ring", "Fjärrhjälp", "Här är jag!", "Stäng av ljudet", SEK * 1000L, () -> { sluta(c, "hittad"); andrad.run(); });
        try { Thread.sleep(400); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        if (c.getSystemService(NotificationManager.class).getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_NONE)
            return "Signalen är på, men enheten står på Stör ej med total tystnad, så den hörs troligen inte. Skärmen är tänd.";
        int nu = m.getStreamVolume(AudioManager.STREAM_ALARM);
        return "Den ringer nu, i högst två minuter." + (nu < max ? " Ljudet gick inte att höja hela vägen, det är " + nu + " av " + max + "." : "");
    }

    /** Tystnar och lägger tillbaka larmljudet. Ringer det inte händer inget. */
    static synchronized boolean sluta(Context c, String hur) {
        nr = 0;
        if (spelar != null) try { spelar.pause(); spelar.release(); } catch (RuntimeException e) { Log.w("Fjarrhjalp", "Signalen: " + e); }
        spelar = null;
        Ruta.stang("ring");
        SharedPreferences sp = Plats.sp(c);
        int niva = sp.getInt("ringNiva", -1);
        if (niva < 0) return false;
        AudioManager m = c.getSystemService(AudioManager.class);
        // Har någon själv ändrat larmljudet under tiden gäller det
        try { if (m.getStreamVolume(AudioManager.STREAM_ALARM) == m.getStreamMaxVolume(AudioManager.STREAM_ALARM)) m.setStreamVolume(AudioManager.STREAM_ALARM, niva, 0); }
        catch (RuntimeException e) { Log.w("Fjarrhjalp", "Larmljudet: " + e); }
        sp.edit().remove("ringNiva").putString("ring", sp.getString("ring", "").split(":")[0] + ":" + hur + ":" + System.currentTimeMillis()).commit();
        return true;
    }

    /** Fyra korta toner och en paus, i ett läge där små högtalare låter som starkast. */
    static short[] ton() {
        int bit = HZ * 14 / 100, lucka = HZ * 6 / 100;
        short[] s = new short[4 * (bit + lucka) + HZ / 2];
        for (int k = 0; k < 4; k++) {
            double hz = k % 2 == 0 ? 2093 : 2637;
            for (int i = 0; i < bit; i++) {
                double kant = Math.min(1, Math.min(i, bit - i) / (HZ * 0.004));   // mjuk början och slut, annars knäpper det
                double v = Math.sin(2 * Math.PI * hz * i / HZ) + 0.3 * Math.sin(2 * Math.PI * hz * 1.5 * i / HZ);
                s[k * (bit + lucka) + i] = (short) (v / 1.3 * kant * 32000);
            }
        }
        return s;
    }
}
