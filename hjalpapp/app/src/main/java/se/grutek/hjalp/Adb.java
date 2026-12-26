package se.grutek.hjalp;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.Principal;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509ExtendedKeyManager;
import javax.net.ssl.X509TrustManager;

/** En liten adb-klient mot plattans egen adbd på 127.0.0.1. Ett kommando i taget. */
final class Adb implements Closeable {
    private static final int CNXN = 0x4e584e43, AUTH = 0x48545541, OPEN = 0x4e45504f, OKAY = 0x59414b4f,
            CLSE = 0x45534c43, WRTE = 0x45545257, STLS = 0x534c5453;
    private static final int VERSION = 0x01000001, MAX = 256 * 1024;

    static final class Svar {
        int kod = -1;
        byte[] ut = new byte[0], fel = new byte[0];
        boolean avkortat;
    }

    /** Kommandot blev inte klart i tid. */
    static final class ForLang extends IOException { ForLang() { super("Kommandot tog för lång tid"); } }
    /** Förbindelsen bröts när kommandot redan hade startat, så det får inte köras en gång till. */
    static final class Startat extends IOException { Startat(IOException e) { super("Förbindelsen bröts under kommandot", e); } }

    private Socket s;
    private DataInputStream in;
    private OutputStream ut;
    private int nasta = 1;
    String banner = "";

    /** @param vanta hur länge en ny nyckel får vänta på att någon trycker Tillåt (bara utan TLS) */
    Adb(int port, Nyckel k, int vanta) throws Exception {
        s = new Socket();
        try {
            s.connect(new InetSocketAddress("127.0.0.1", port), 5000);
            s.setSoTimeout(15000);
            s.setTcpNoDelay(true);
            strommar();
            byte[] hej = "host::features=shell_v2,cmd\0".getBytes();
            skicka(CNXN, VERSION, MAX, hej);
            boolean signerat = false;
            while (true) {
                Paket p = las();
                if (p.typ == STLS) {
                    skicka(STLS, 0x01000000, 0, null);
                    tls(port, k);
                } else if (p.typ == AUTH) {
                    if (!signerat) { signerat = true; skicka(AUTH, 2, 0, k.signeraToken(p.data)); }
                    else { s.setSoTimeout(vanta); skicka(AUTH, 3, 0, k.adbPublik()); }
                } else if (p.typ == CNXN) {
                    banner = new String(p.data);
                    return;
                }
            }
        } catch (Exception e) { close(); throw e; }
    }

    private void strommar() throws IOException {
        in = new DataInputStream(new java.io.BufferedInputStream(s.getInputStream(), 65536));
        ut = s.getOutputStream();
    }

    private void tls(int port, Nyckel k) throws Exception {
        X509ExtendedKeyManager km = new X509ExtendedKeyManager() {
            public String[] getClientAliases(String t, Principal[] i) { return new String[]{"k"}; }
            public String chooseClientAlias(String[] t, Principal[] i, Socket s) { return "k"; }
            public String chooseEngineClientAlias(String[] t, Principal[] i, SSLEngine e) { return "k"; }
            public String[] getServerAliases(String t, Principal[] i) { return null; }
            public String chooseServerAlias(String t, Principal[] i, Socket s) { return null; }
            public X509Certificate[] getCertificateChain(String a) { return new X509Certificate[]{k.cert}; }
            public PrivateKey getPrivateKey(String a) { return k.privat; }
        };
        // adbd har ett eget självsignerat certifikat. Förbindelsen lämnar aldrig plattan, så det finns inget att jämföra med.
        TrustManager tm = new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] c, String t) { }
            public void checkServerTrusted(X509Certificate[] c, String t) { }
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
        SSLContext c = SSLContext.getInstance("TLSv1.3");
        c.init(new javax.net.ssl.KeyManager[]{km}, new TrustManager[]{tm}, null);
        SSLSocket t = (SSLSocket) c.getSocketFactory().createSocket(s, "127.0.0.1", port, true);
        t.setEnabledProtocols(new String[]{"TLSv1.3"});
        t.startHandshake();
        s = t;
        strommar();
    }

    Svar kor(String kommando, int maxByte, int tidMs) throws IOException {
        int id = nasta++;
        long slut = System.nanoTime() + tidMs * 1_000_000L;
        skicka(OPEN, id, 0, ("shell,v2,raw:" + kommando + "\0").getBytes("UTF-8"));
        ByteArrayOutputStream o = new ByteArrayOutputStream(), f = new ByteArrayOutputStream();
        Svar r = new Svar();
        boolean startat = false;
        byte[] huvud = new byte[5];
        int h = 0, delKvar = 0;
        while (true) {
            long kvar = (slut - System.nanoTime()) / 1_000_000L;
            if (kvar <= 0) throw new ForLang();
            s.setSoTimeout((int) Math.max(1, kvar));
            Paket p;
            try { p = las(); }
            catch (java.net.SocketTimeoutException e) { throw new ForLang(); }
            catch (IOException e) { if (startat) throw new Startat(e); throw e; }
            if (p.b != id) continue;
            if (p.typ == OKAY) startat = true;
            if (p.typ == CLSE) { skicka(CLSE, id, p.a, null); break; }
            if (p.typ != WRTE) continue;
            skicka(OKAY, id, p.a, null);
            // shell v2: 1 byte sort, 4 byte längd, data. Paketen delar var som helst, så läget följer med till nästa.
            for (int i = 0; i < p.data.length; ) {
                if (h < 5) {
                    huvud[h++] = p.data[i++];
                    if (h < 5) continue;
                    delKvar = ByteBuffer.wrap(huvud, 1, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
                    if (delKvar < 0) throw new Startat(new IOException("Fel svar från adb"));
                    if (delKvar == 0) h = 0;
                    continue;
                }
                int n = Math.min(delKvar, p.data.length - i);
                if (huvud[0] == 3) r.kod = p.data[i] & 255;
                else {
                    int far = Math.min(n, maxByte - o.size() - f.size());
                    if (far < n) r.avkortat = true;
                    if (far > 0) (huvud[0] == 1 ? o : f).write(p.data, i, far);
                }
                i += n;
                delKvar -= n;
                if (delKvar == 0) h = 0;
            }
        }
        r.ut = o.toByteArray();
        r.fel = f.toByteArray();
        return r;
    }

    private static final class Paket { int typ, a, b; byte[] data; }

    private Paket las() throws IOException {
        byte[] h = new byte[24];
        in.readFully(h);
        ByteBuffer b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN);
        Paket p = new Paket();
        p.typ = b.getInt(); p.a = b.getInt(); p.b = b.getInt();
        int n = b.getInt();
        if (n < 0 || n > 1024 * 1024) throw new IOException("Fel svar från adb");
        p.data = new byte[n];
        in.readFully(p.data);
        return p;
    }

    private void skicka(int typ, int a, int b, byte[] d) throws IOException {
        int n = d == null ? 0 : d.length, sum = 0;
        for (int i = 0; i < n; i++) sum += d[i] & 255;
        ByteBuffer u = ByteBuffer.allocate(24 + n).order(ByteOrder.LITTLE_ENDIAN);
        u.putInt(typ).putInt(a).putInt(b).putInt(n).putInt(sum).putInt(~typ);
        if (n > 0) u.put(d);
        ut.write(u.array());
        ut.flush();
    }

    @Override public void close() { try { s.close(); } catch (Exception ignored) { } }
}
