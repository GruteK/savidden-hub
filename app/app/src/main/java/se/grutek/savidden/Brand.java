package se.grutek.savidden;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;

import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.text.DateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Brandlarmet (Niklas 2026-12-27). Hubben läser varnarna varje minut och skickar push med hög prioritet, som väcker en telefon i vila.
 * Kommer pushen bort visar den vanliga kollen (Koll) larmet i stället. Ett komplement till brandvarnarna, aldrig en ersättning.
 */
final class Brand {
    private Brand() { }

    /* ---------------- Anmälan ---------------- */

    /** Värdena kommer från hubben (Inställningar, Nycklar), så appen behöver inte byggas om när de ändras. */
    static synchronized boolean starta(Context c) {
        try {
            JSONObject k = new JSONObject(Installningar.sp(c).getString("firebase", "{}"));
            if (!k.has("app")) return false;
            FirebaseOptions o = new FirebaseOptions.Builder().setProjectId(k.getString("projekt")).setApplicationId(k.getString("app"))
                    .setApiKey(k.getString("nyckel")).setGcmSenderId(k.getString("avsandare")).build();
            if (!FirebaseApp.getApps(c).isEmpty()) {
                if (FirebaseApp.getInstance().getOptions().equals(o)) return true;
                FirebaseApp.getInstance().delete();
            }
            FirebaseApp.initializeApp(c, o);
            return true;
        } catch (Exception e) { android.util.Log.w("Savidden", "Firebase: " + e); return false; }
    }

    /** Säger till hubben om valet är på, och hämtar läget. Körs aldrig på huvudtråden. Returnerar texten till inställningarna. */
    static String anmal(Context c, boolean prov) throws Exception {
        SharedPreferences sp = Installningar.sp(c);
        boolean pa = sp.getBoolean("notisBrand", false);
        String id = sp.getString("brandId", "");
        if (id.isEmpty()) sp.edit().putString("brandId", id = UUID.randomUUID().toString().replace("-", "")).apply();
        if (sp.getString("token", "").isEmpty()) throw new IOException("Logga in i appen först");
        JSONObject p = new JSONObject().put("id", id).put("pa", pa).put("el", villEl(sp));
        if (pa && starta(c)) p.put("f", adress());
        JSONObject d = fraga(sp, p);
        JSONObject k = d.optJSONObject("konfig");
        if (pa && k == null) throw new IOException("Hubben saknar Firebase-nycklarna");
        if (pa && (!p.has("f") || !k.toString().equals(sp.getString("firebase", "")))) {   // första gången, eller nya nycklar i hubben
            sp.edit().putString("firebase", k.toString()).commit();
            if (!starta(c)) throw new IOException("Firebase gick inte att starta");
            d = fraga(sp, p.put("f", adress()));
        }
        if (prov) d = fraga(sp, p.put("prov", true));
        sp.edit().putLong("brandLast", d.optLong("senast")).putInt("brandAntal", d.optInt("antal")).putLong("brandAnmald", pa ? System.currentTimeMillis() : 0).apply();
        if (pa) reserv(c, d.optJSONArray("larm"), d.optJSONObject("el")); else c.getSystemService(NotificationManager.class).cancel("utloggad", 0);
        return prov ? "Provet är beställt och kommer när hubben läser varnarna nästa gång, oftast inom en minut. Släck skärmen och vänta. Det ringer som ett riktigt larm." : lage(c);
    }

    /** Notisen när båda kaninkamerorna är borta (backend/Elvakt.js). Bara ägaren, på från början (Niklas 2027-01-01), och går med brandlarmets push. */
    static boolean villEl(SharedPreferences sp) { return sp.getBoolean("agare", false) && sp.getBoolean("notisEl", true); }

    private static String adress() throws Exception { return Tasks.await(FirebaseMessaging.getInstance().getToken(), 30, TimeUnit.SECONDS); }

    private static JSONObject fraga(SharedPreferences sp, JSONObject p) throws Exception {
        JSONObject r = Koll.fraga(new JSONObject().put("action", "brand").put("token", sp.getString("token", "")).put("params", p));
        if (!r.optBoolean("ok")) throw new IOException(r.optInt("status") == 401 ? "Logga in i appen igen" : r.optString("error"));
        return r.getJSONObject("data");
    }

    static String lage(Context c) {
        SharedPreferences sp = Installningar.sp(c);
        if (!sp.getBoolean("notisBrand", false)) return "Av i den här telefonen.";
        if (sp.getLong("brandAnmald", 0) == 0) return "Inte anmäld till hubben än.";
        NotificationManager m = kanaler(c);
        if (!m.areNotificationsEnabled() || m.getNotificationChannel("brand").getImportance() == NotificationManager.IMPORTANCE_NONE) return "Notiserna är avstängda i Androids inställningar, så inget larm syns eller hörs.";
        long last = sp.getLong("brandLast", 0);
        return "På. " + (last == 0 ? "Hubben har inte läst varnarna än." : "Hubben läste " + sp.getInt("brandAntal", 0) + " brandvarnare " + tid(last) + ".");
    }

    /** Inloggningen har gått ut. Hubben fortsätter skicka till telefonen, men ett ändrat val eller en ny adress når den inte. */
    static void utloggad(Context c) {
        if (!Installningar.sp(c).getBoolean("notisBrand", false)) return;
        kanaler(c).notify("utloggad", 0, info(c, "Logga in i Savidden igen", "Annars kan brandlarmet sluta fungera i den här telefonen."));
    }

    /* ---------------- Visa ---------------- */

    static void visa(Context c, Map<String, String> d) {
        if (!Installningar.sp(c).getBoolean("notisBrand", false)) return;
        String id = String.valueOf(d.get("id")), namn = String.valueOf(d.get("namn"));
        long t;
        try { t = Long.parseLong(String.valueOf(d.get("t"))); } catch (NumberFormatException e) { t = System.currentTimeMillis(); }
        switch (String.valueOf(d.get("typ"))) {
            case "brand": larma(c, id, namn, t); break;
            case "over": over(c, id, namn); break;
            case "el": el(c, String.valueOf(d.get("rubrik")), namn, t); break;
            case "elover":
                if (!villEl(Installningar.sp(c))) break;
                kanaler(c).cancel("elvakt", 0);
                kanaler(c).notify("elover", 0, elnotis(c, String.valueOf(d.get("rubrik")), namn, t));
                break;
            case "prov": kanaler(c).notify("prov", 0, prov(c, System.currentTimeMillis() - t)); break;
            case "tyst": kanaler(c).notify("kontakt", 0, info(c, "Hubben når inte brandvarnarna", "Sedan " + tid(t) + ". Varnarna tjuter som vanligt hemma, men notisen i telefonen fungerar inte just nu.")); break;
            case "kontakt": kanaler(c).notify("kontakt", 0, info(c, "Hubben når brandvarnarna igen", "Brandlarmet i telefonen fungerar som vanligt.")); break;
            default:
        }
    }

    /** Samma larm kan komma både som push och från kollen, och ska inte börja ringa igen när någon har tryckt bort det. */
    private static synchronized boolean nytt(Context c, String id, long t) {
        SharedPreferences sp = Installningar.sp(c);
        Set<String> sedda = new HashSet<>(sp.getStringSet("brandVisade", new HashSet<>()));
        sedda.removeIf(s -> s.startsWith(id + "|") && !s.equals(id + "|" + t));
        boolean ny = sedda.add(id + "|" + t);
        sp.edit().putStringSet("brandVisade", sedda).commit();
        return ny;
    }

    private static void larma(Context c, String id, String namn, long t) {
        if (!nytt(c, id, t)) return;
        PendingIntent ring = PendingIntent.getActivity(c, 112, new Intent(Intent.ACTION_DIAL, Uri.parse("tel:112")), PendingIntent.FLAG_IMMUTABLE);
        Notification n = bygg(c, "brand", "BRANDLARM: " + namn, "Brandvarnaren larmade " + tid(t) + ".").setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(0xFFD32F2F).setWhen(t).setShowWhen(true).addAction(new Notification.Action.Builder(null, "Ring 112", ring).build()).build();
        n.flags |= Notification.FLAG_INSISTENT;   // ringer tills någon rör notisen eller larmet är över
        kanaler(c).notify("brand|" + id, 0, n);
    }

    private static void over(Context c, String id, String namn) {
        kanaler(c).cancel("brand|" + id, 0);
        kanaler(c).notify("over|" + id, 0, info(c, "Brandvarnaren larmar inte längre", namn + ", " + tid(System.currentTimeMillis()) + "."));
    }

    /** Vanligt notisljud, inte alarmet: det kan vara bara wifi. Texten kommer från hubben. */
    private static void el(Context c, String rubrik, String text, long t) {
        if (!villEl(Installningar.sp(c)) || !nytt(c, "elvakt", t)) return;
        kanaler(c).cancel("elover", 0);
        kanaler(c).notify("elvakt", 0, elnotis(c, rubrik, text, t));
    }

    private static Notification elnotis(Context c, String rubrik, String text, long t) {
        return bygg(c, "elvakt", rubrik, text).setSmallIcon(R.drawable.blixt).setContentIntent(Koll.oppna(c, "kameror")).setWhen(t).setShowWhen(true).build();
    }

    private static Notification prov(Context c, long ms) {
        return bygg(c, "brand", "Prov av brandlarmet", "Det tog " + Math.max(1, Math.round(ms / 1000f)) + " sekunder från knappen till telefonen. Inget brinner.").setCategory(Notification.CATEGORY_ALARM).build();
    }

    /** Larm som pågår enligt hubben men aldrig kom fram som push. */
    private static void reserv(Context c, JSONArray lista, JSONObject el) {
        for (int i = 0; lista != null && i < lista.length(); i++) {
            JSONObject a = lista.optJSONObject(i);
            if (a != null) larma(c, a.optString("id"), a.optString("namn"), a.optLong("t"));
        }
        if (el != null) el(c, el.optString("rubrik"), el.optString("namn"), el.optLong("t"));
        else kanaler(c).cancel("elvakt", 0);   // över, men beskedet kom aldrig fram
    }

    private static Notification info(Context c, String rubrik, String text) { return bygg(c, "brandinfo", rubrik, text).build(); }

    private static Notification.Builder bygg(Context c, String kanal, String rubrik, String text) {
        return new Notification.Builder(c, kanal).setSmallIcon(R.drawable.brand).setContentTitle(rubrik).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(Koll.oppna(c, "smart")).setAutoCancel(true);
    }

    private static NotificationManager kanaler(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        NotificationChannel b = new NotificationChannel("brand", "Brandlarm", NotificationManager.IMPORTANCE_HIGH);
        b.setDescription("Ringer med alarmljudet, även på ljudlös. Volymen är den för alarm.");
        b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        b.enableVibration(true);
        b.setVibrationPattern(new long[]{0, 800, 300, 800, 300, 800});
        b.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        m.createNotificationChannel(b);
        m.createNotificationChannel(new NotificationChannel("brandinfo", "Brandlarmets skick", NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel("elvakt", "Elen till kaninerna och frysarna", NotificationManager.IMPORTANCE_HIGH));
        return m;
    }

    private static String tid(long t) {
        boolean idag = DateFormat.getDateInstance().format(new Date(t)).equals(DateFormat.getDateInstance().format(new Date()));
        return (idag ? "" : DateFormat.getDateInstance(DateFormat.SHORT).format(new Date(t)) + " ") + "kl. " + DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(t));
    }
}
