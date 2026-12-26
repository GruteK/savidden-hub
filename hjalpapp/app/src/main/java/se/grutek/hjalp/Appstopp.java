package se.grutek.hjalp;

import android.util.Log;

/**
 * Ronnys Hub stoppar alla nya appar när den är enhetsägare. Här öppnas spärren en kort stund, för en installation eller för Play Butik.
 * Varje anrop ersätter tiden, och den går ut av sig själv om hjälpen bryts. Saknas Hubben eller spärren händer inget.
 */
final class Appstopp {
    private static final int MINUTER = 10;
    /** Play Butik är framsläppt under hjälpen. */
    private boolean play;

    static String kommando(int min, boolean play) {
        return "am broadcast --user 0 -n se.ronnyhub.launcher/.Appstopp -a se.ronnyhub.launcher.APPSTOPP --ei min " + min + (play ? " --ez play true" : "");
    }

    static boolean oppnad(String svar) { return svar.contains("result=1"); }

    void forInstallation(Lokal adb) { skicka(adb, kommando(MINUTER, play)); }

    /** Är Play Butik framme ska spärren vara öppen tills hjälpen är slut. */
    void efterInstallation(Lokal adb) { if (!play) skicka(adb, kommando(0, false)); }

    boolean oppnaPlay(Lokal adb) { return play = oppnad(skicka(adb, kommando(MINUTER, true))); }

    void forlang(Lokal adb) { if (play) skicka(adb, kommando(MINUTER, true)); }

    void stang(Lokal adb) { if (play) skicka(adb, kommando(0, false)); play = false; }

    private static String skicka(Lokal adb, String k) {
        try { return new String(adb.kor(k, 2000, 15000).ut); } catch (Exception e) { Log.w("Fjarrhjalp", "Appstopp: " + e); return ""; }
    }
}
