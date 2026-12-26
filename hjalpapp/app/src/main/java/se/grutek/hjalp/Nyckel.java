package se.grutek.hjalp;

import android.content.Context;
import android.util.Base64;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.RSAPublicKeySpec;

import javax.crypto.Cipher;

/** Appens egen adb-nyckel. Skapas på plattan första gången och lämnar den aldrig. */
final class Nyckel {
    final RSAPrivateCrtKey privat;
    final RSAPublicKey publik;
    final X509Certificate cert;

    private Nyckel(RSAPrivateCrtKey k) throws Exception {
        privat = k;
        publik = (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(k.getModulus(), k.getPublicExponent()));
        cert = skapaCert();
    }

    private static Nyckel last;

    /** Läses och räknas fram en gång per start: hubben frågas var tredje minut dygnet runt, och certifikatet kostar en signatur. */
    static synchronized Nyckel las(Context c) throws Exception {
        if (last != null) return last;
        File f = new File(c.getNoBackupFilesDir(), "adb.key");
        if (!f.exists()) {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
            g.initialize(2048);
            byte[] ut = g.generateKeyPair().getPrivate().getEncoded();
            File t = new File(f.getPath() + ".ny");
            try (FileOutputStream o = new FileOutputStream(t)) { o.write(ut); o.getFD().sync(); }
            if (!t.renameTo(f)) throw new java.io.IOException("Nyckeln gick inte att spara");
        }
        return last = new Nyckel((RSAPrivateCrtKey) KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(Files.readAllBytes(f.toPath()))));
    }

    /** adb:s eget format för en publik nyckel (android_pubkey_encode), base64 plus namn. */
    byte[] adbPublik() {
        BigInteger n = publik.getModulus(), r32 = BigInteger.ONE.shiftLeft(32);
        ByteBuffer b = ByteBuffer.allocate(4 + 4 + 256 + 256 + 4).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(64);
        b.putInt(n.mod(r32).modInverse(r32).negate().mod(r32).intValue());
        b.put(litet(n));
        b.put(litet(BigInteger.ONE.shiftLeft(4096).mod(n)));
        b.putInt(publik.getPublicExponent().intValue());
        return (Base64.encodeToString(b.array(), Base64.NO_WRAP) + " ronnys-hjalp\0").getBytes();
    }

    private static byte[] litet(BigInteger v) {
        byte[] s = v.toByteArray(), ut = new byte[256];
        for (int i = 0; i < 256 && i < s.length; i++) ut[i] = s[s.length - 1 - i];
        return ut;
    }

    /** Svar på adb:s AUTH utan TLS: token är redan en SHA-1-summa. */
    byte[] signeraToken(byte[] token) throws Exception {
        byte[] huvud = {0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14};
        Cipher c = Cipher.getInstance("RSA/ECB/PKCS1Padding");
        c.init(Cipher.ENCRYPT_MODE, privat);
        c.update(huvud);
        return c.doFinal(token);
    }

    /* Ett självsignerat certifikat, byggt för hand: Android har inget öppet api för det. adbd läser bara den publika nyckeln. */
    private X509Certificate skapaCert() throws Exception {
        byte[] alg = der(0x30, der(0x06, new byte[]{0x2a, (byte) 0x86, 0x48, (byte) 0x86, (byte) 0xf7, 0x0d, 0x01, 0x01, 0x0b}), new byte[]{5, 0});
        byte[] namn = der(0x30, der(0x31, der(0x30, der(0x06, new byte[]{0x55, 4, 3}), der(0x0c, "ronnys-hjalp".getBytes()))));
        byte[] tid = der(0x30, der(0x17, "200101000000Z".getBytes()), der(0x17, "491231235959Z".getBytes()));
        byte[] tbs = der(0x30, der(0xa0, der(2, new byte[]{2})), der(2, new byte[]{1}), alg, namn, tid, namn, publik.getEncoded());
        Signature s = Signature.getInstance("SHA256withRSA");
        s.initSign(privat);
        s.update(tbs);
        byte[] hel = der(0x30, tbs, alg, der(3, new byte[]{0}, s.sign()));
        return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(hel));
    }

    private static byte[] der(int tagg, byte[]... delar) {
        int n = 0;
        for (byte[] d : delar) n += d.length;
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(tagg);
        if (n < 128) o.write(n);
        else if (n < 256) { o.write(0x81); o.write(n); }
        else { o.write(0x82); o.write(n >> 8); o.write(n); }
        for (byte[] d : delar) o.write(d, 0, d.length);
        return o.toByteArray();
    }
}
