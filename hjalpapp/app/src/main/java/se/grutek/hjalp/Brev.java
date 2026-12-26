package se.grutek.hjalp;

import org.json.JSONObject;

import java.math.BigInteger;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/**
 * Ett uppdrag från hubben: texten p och signaturen s. Signeringsnyckeln ligger krypterad med Niklas lösenfras och öppnas bara
 * i webbläsaren, så hubben kan varken skriva egna uppdrag eller ändra dem. Texten är JSON:
 *   e = enheten uppdraget gäller, n = löpnummer (måste öka), t = giltigt till (ms), typ och a = vad som ska göras.
 */
final class Brev {
    final String typ;
    final long n;
    final JSONObject a;

    private Brev(JSONObject o) throws Exception { typ = o.getString("typ"); n = o.getLong("n"); a = o.optJSONObject("a") == null ? new JSONObject() : o.getJSONObject("a"); }

    static Brev oppna(String p, String s, String publik, String enhet, long senaste, long nu) throws Exception {
        PublicKey k = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(publik)));
        Signature v = Signature.getInstance("SHA256withECDSA");
        v.initVerify(k);
        v.update(p.getBytes("UTF-8"));
        if (!v.verify(der(Base64.getDecoder().decode(s)))) throw new SecurityException("Fel signatur");
        JSONObject o = new JSONObject(p);
        if (o.getInt("v") != 1) throw new SecurityException("Okänt format, uppdatera hjälpappen");
        if (!enhet.equals(o.getString("e"))) throw new SecurityException("Uppdraget gäller en annan enhet");
        if (o.getLong("n") <= senaste) throw new SecurityException("Uppdraget är redan kört");
        if (o.getLong("t") < nu) throw new SecurityException("Uppdraget är för gammalt");
        return new Brev(o);
    }

    /** Webbläsaren ger r och s efter varandra, Java vill ha dem i DER. */
    static byte[] der(byte[] rs) {
        if (rs.length != 64) throw new SecurityException("Fel signatur");
        byte[] r = new BigInteger(1, java.util.Arrays.copyOfRange(rs, 0, 32)).toByteArray(), s = new BigInteger(1, java.util.Arrays.copyOfRange(rs, 32, 64)).toByteArray();
        byte[] ut = new byte[6 + r.length + s.length];
        ut[0] = 0x30; ut[1] = (byte) (4 + r.length + s.length);
        ut[2] = 2; ut[3] = (byte) r.length;
        System.arraycopy(r, 0, ut, 4, r.length);
        ut[4 + r.length] = 2; ut[5 + r.length] = (byte) s.length;
        System.arraycopy(s, 0, ut, 6 + r.length, s.length);
        return ut;
    }
}
