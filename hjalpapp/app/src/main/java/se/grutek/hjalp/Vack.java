package se.grutek.hjalp;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Log;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Väcker byggdatorn ur strömsparläge när Niklas trycker Väck datorn i hubben (2026-12-31). Hubben når inte hemmanätet, men en enhet på samma wifi gör det.
 * Signalen (Wake-on-LAN) är bara datorns nätverksadress upprepad. Den kan väcka, inte logga in eller köra något, så den kräver inget signerat uppdrag.
 */
final class Vack {
    private Vack() { }

    /** Sex byte FF och sedan adressen sexton gånger. null när adressen är ogiltig. */
    static byte[] paket(String mac) {
        if (mac == null || !mac.matches("([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}")) return null;
        String[] d = mac.split("-");
        byte[] b = new byte[102];
        for (int i = 0; i < b.length; i++) b[i] = i < 6 ? (byte) 0xff : (byte) Integer.parseInt(d[i % 6], 16);
        return b;
    }

    /** Adressen som når alla på samma nät, till exempel 192.168.1.255. */
    static InetAddress alla(InetAddress ip, int prefix) throws IOException {
        byte[] a = ip.getAddress();
        for (int i = prefix; i < 32; i++) a[i / 8] |= (byte) (0x80 >> (i % 8));
        return InetAddress.getByAddress(a);
    }

    /** Får aldrig hindra resten av appen. */
    static void dator(Context c, String mac) {
        byte[] p = paket(mac);
        if (p == null) return;
        ConnectivityManager m = c.getSystemService(ConnectivityManager.class);
        for (Network n : m.getAllNetworks()) {
            NetworkCapabilities k = m.getNetworkCapabilities(n);
            LinkProperties l = m.getLinkProperties(n);
            if (k == null || l == null || !k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) continue;
            try (DatagramSocket s = new DatagramSocket()) {
                n.bindSocket(s);
                s.setBroadcast(true);
                Set<InetAddress> mal = new LinkedHashSet<>();
                for (LinkAddress a : l.getLinkAddresses()) if (a.getAddress() instanceof Inet4Address) mal.add(alla(a.getAddress(), a.getPrefixLength()));
                mal.add(InetAddress.getByAddress(new byte[]{-1, -1, -1, -1}));
                // Wifi levererar inte alltid paket till alla, så den skickas några gånger
                for (int i = 0; i < 3; i++) {
                    for (InetAddress a : mal) s.send(new DatagramPacket(p, p.length, a, 9));
                    Thread.sleep(200);
                }
                Log.i("Fjarrhjalp", "Väckningssignal till datorn skickad");
            } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
            catch (Exception e) { Log.w("Fjarrhjalp", "Väckningssignalen: " + e); }
        }
    }
}
