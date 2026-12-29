package se.grutek.savidden;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.util.Collections;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Hubben i egen app (Niklas 2026-12-27). Sidan är samma som i webbläsaren och ligger i telefonen (Skal). Allt utseende finns i web/appen.js och
 * web/appen.css, så att det mesta går att ändra utan att appen installeras om. Här finns bara det som en webbsida inte kan.
 *
 * Sidan får ingen brygga in i appen (addJavascriptInterface syns även för främmande ramar). Appen läser i stället det den behöver ur hubbens
 * egen sida, och sidan öppnar appens inställningar med länken savidden://installningar.
 */
public class Skarm extends Activity {
    private static final long LAS_EFTER = 60_000, KOLL_GLEST = 10 * 60_000, APP_GLEST = 3 * 3600_000;
    private static final Uri HEM = Uri.parse(BuildConfig.BAS);

    private final Handler h = new Handler(Looper.getMainLooper());
    private FrameLayout rot;
    private LinearLayout pelare;
    private View topp, botten;
    private WebView w;
    private TextView remsa, spets;
    private View helskarm, las;
    private WebChromeClient.CustomViewCallback helskarmSlut;
    private ValueCallback<Uri[]> filsvar;

    /** Versionen som den visade sidan hör till. Byts bara när en ny sida laddas, så att filer från två versioner aldrig blandas. */
    private volatile File visad;
    private boolean rord, lasFragar;
    private String vill, delad;
    private long borta, kollad, appKollad;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        rot = new FrameLayout(this);
        pelare = new LinearLayout(this);
        pelare.setOrientation(LinearLayout.VERTICAL);
        topp = new View(this);
        botten = new View(this);
        remsa = new TextView(this);
        remsa.setVisibility(View.GONE);
        remsa.setGravity(Gravity.CENTER);
        remsa.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        remsa.setTextColor(Color.WHITE);
        remsa.setBackgroundColor(0xFF14614F);
        remsa.setMinHeight(dp(48));
        remsa.setPadding(dp(16), dp(8), dp(16), dp(8));
        pelare.addView(topp, new LinearLayout.LayoutParams(-1, 0));
        pelare.addView(remsa, new LinearLayout.LayoutParams(-1, -2));
        pelare.addView(botten, new LinearLayout.LayoutParams(-1, 0));
        rot.addView(pelare, new FrameLayout.LayoutParams(-1, -1));
        rot.setOnApplyWindowInsetsListener((v, i) -> {
            Insets k = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            hojd(topp, k.top);
            hojd(botten, k.bottom);
            pelare.setPadding(k.left, 0, k.right, 0);
            return WindowInsets.CONSUMED;
        });
        setContentView(rot);
        farger(Color.rgb(16, 16, 16), Color.rgb(16, 16, 16));
        skapaWebb();
        ta(getIntent());
        if (b == null || w.restoreState(b) == null) w.loadUrl(BuildConfig.BAS + (vill == null ? "" : "#" + vill));
        vill = null;
        if (lasPa()) lasIn();
        Koll.planera(this);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void skapaWebb() {
        w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);        // sidan bestämmer sin bredd, det är så större text fungerar (web/appen.js)
        s.setLoadWithOverviewMode(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " SaviddenApp/" + BuildConfig.VERSION_CODE + " text/" + Math.round(textstorlek() * 100) / 100f);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);   // Ronnys sida visar Googles egen ram
        w.setBackgroundColor(Color.rgb(16, 16, 16));
        w.setWebViewClient(new Klient());
        w.setWebChromeClient(new Krom());
        w.setDownloadListener((url, ua, d, typ, l) -> utanfor(Uri.parse(url)));
        pelare.addView(w, 1, new LinearLayout.LayoutParams(-1, 0, 1));
    }

    private float textstorlek() { return getResources().getConfiguration().fontScale; }

    /* ---------- Vart: genväg, notis, ruta eller något som delas hit ---------- */
    private void ta(Intent i) {
        String f = i.getStringExtra("flik");
        if (f != null && f.matches("[a-z]{1,20}")) vill = f.equals("now") ? "" : f;
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            Matcher m = Pattern.compile("https://\\S+").matcher(String.valueOf(i.getStringExtra(Intent.EXTRA_TEXT)));
            if (m.find()) delad = m.group(); else android.widget.Toast.makeText(this, "Det fanns ingen länk att spara", android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        ta(i);
        if (i.getBooleanExtra("laddaOm", false)) { w.loadUrl(BuildConfig.BAS); kollad = 0; }
        else if (vill != null) w.loadUrl(BuildConfig.BAS + "#" + vill);   // samma sida: bara fliken byts
        vill = null;
        lamnaDelad(0);
    }

    /** Sidan ska ha laddats och hubben vara inloggad innan länken lämnas över. */
    private void lamnaDelad(int n) {
        if (delad == null || n > 40) return;
        if (!pahubben()) { if (n == 0) w.loadUrl(BuildConfig.BAS); h.postDelayed(() -> lamnaDelad(n + 1), 500); return; }
        w.evaluateJavascript("!!(window.HubAppen&&HubAppen.delad&&HubAppen.delad(" + JSONObject.quote(delad) + "))", r -> {
            if ("true".equals(r)) delad = null; else h.postDelayed(() -> lamnaDelad(n + 1), 500);
        });
    }

    private static boolean hubbens(Uri u) { return u != null && HEM.getScheme().equals(u.getScheme()) && HEM.getEncodedAuthority().equals(u.getEncodedAuthority()); }
    private static boolean hubbens(String url) { return url != null && url.startsWith(BuildConfig.BAS); }
    private boolean pahubben() { return hubbens(w.getUrl()); }

    private void utanfor(Uri u) {
        String s = String.valueOf(u.getScheme());
        if (!s.matches("https?|mailto|tel|geo|market")) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (ActivityNotFoundException e) { Log.w("Savidden", "Ingen app för " + s); }
    }

    /* ---------- Sidan ---------- */
    private final class Klient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!r.isForMainFrame()) return !String.valueOf(u.getScheme()).matches("https?|about|blob|data");
            if ("savidden".equals(u.getScheme())) {
                if (!pahubben()) return true;
                if ("skriv-ut".equals(u.getHost())) skrivUt(u); else startActivity(new Intent(Skarm.this, Installningar.class));
                return true;
            }
            if (hubbens(u)) return false;
            utanfor(u);
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String url = r.getUrl().toString();
            if (r.isForMainFrame()) visad = hubbens(url) ? Skal.aktiv(Skarm.this) : null;
            // Även webbens förhandsvisning (en ram på samma sida) läser hubbens filer
            return "GET".equals(r.getMethod()) && hubbens(url) ? Skal.svara(visad, url.substring(BuildConfig.BAS.length())) : null;
        }

        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) {
            // Hubben förstorar sig själv. Andra sidor (GK Admin, Ronnys sida) får Androids vanliga textförstoring.
            v.getSettings().setTextZoom(hubbens(url) ? 100 : Math.round(textstorlek() * 100));
            tips(null);
        }

        @Override public void onPageFinished(WebView v, String url) {
            lasAv();
            kolla();
            lamnaDelad(1);
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) tips("Ingen kontakt med hubben just nu.\n\nTryck för att försöka igen.");
        }

        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // Android stängde sidans process, ofta för lite minne. Öppna sidan igen i stället för att appen kraschar.
            if (v != w) return true;
            pelare.removeView(w);
            w.destroy();
            skapaWebb();
            w.loadUrl(BuildConfig.BAS);
            return true;
        }
    }

    /**
     * Skriver ut sidan som visas (web/utskrift.html, länken savidden://skriv-ut). Androids egen ruta öppnas med pappret redan valt:
     * A4 liggande vänds längs kortsidan och klipps, A5 stående vänds längs långsidan.
     */
    private void skrivUt(Uri u) {
        android.print.PrintManager m = getSystemService(android.print.PrintManager.class);
        if (m == null) { android.widget.Toast.makeText(this, "Telefonen kan inte skriva ut", android.widget.Toast.LENGTH_LONG).show(); return; }
        String papper = String.valueOf(u.getQueryParameter("papper")), namn = u.getQueryParameter("namn");
        if (namn == null || namn.isEmpty()) namn = "Savidden";
        boolean a5 = "a5".equals(papper), enkel = "enkel".equals(papper);
        android.print.PrintAttributes a = new android.print.PrintAttributes.Builder()
                .setMediaSize(a5 ? android.print.PrintAttributes.MediaSize.ISO_A5 : android.print.PrintAttributes.MediaSize.ISO_A4.asLandscape())
                .setColorMode(android.print.PrintAttributes.COLOR_MODE_COLOR)
                .setDuplexMode(enkel ? android.print.PrintAttributes.DUPLEX_MODE_NONE : a5 ? android.print.PrintAttributes.DUPLEX_MODE_LONG_EDGE : android.print.PrintAttributes.DUPLEX_MODE_SHORT_EDGE)
                .setMinMargins(android.print.PrintAttributes.Margins.NO_MARGINS).build();
        try { m.print(namn, w.createPrintDocumentAdapter(namn), a); }
        catch (RuntimeException e) { Log.w("Savidden", "Utskriften: " + e); android.widget.Toast.makeText(this, "Utskriften gick inte att starta. Öppna i webbläsaren i stället.", android.widget.Toast.LENGTH_LONG).show(); }
    }

    /** Hela ytan när sidan inte går att visa. */
    private void tips(String t) {
        if (spets != null) { rot.removeView(spets); spets = null; }
        if (t == null) return;
        spets = new TextView(this);
        spets.setText(t);
        spets.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        spets.setTextColor(0xFFDDDDDD);
        spets.setBackgroundColor(0xFF101010);
        spets.setGravity(Gravity.CENTER);
        spets.setPadding(dp(32), 0, dp(32), 0);
        spets.setOnClickListener(x -> w.loadUrl(BuildConfig.BAS));
        rot.addView(spets, new FrameLayout.LayoutParams(-1, -1));
    }

    /**
     * Läser det appen behöver ur hubbens sida: inloggningen (till notiserna och rutan), om det är ägaren (genvägen Hjälp Ronny) och färgerna runt om.
     * Görs efter sidladdning och strax efter tryck, eftersom inloggning och temabyte sker på sidan.
     */
    private void lasAv() {
        if (w == null || !pahubben()) return;
        w.evaluateJavascript("(function(){var m=document.querySelector('meta[name=theme-color]'),r=document.querySelector('nav.ap-rad'),s=r&&getComputedStyle(r);"
                + "return {t:localStorage.getItem('hub:token')||'',a:localStorage.getItem('hub:agare')==='1',f:m?m.content:'',r:s&&s.display!=='none'?s.backgroundColor:''}})()", svar -> {
            try {
                JSONObject o = new JSONObject(svar);
                int upp = farg(o.optString("f"), Color.rgb(16, 16, 16), 0), ner = farg(o.optString("r"), upp, upp);
                farger(upp, ner);
                android.content.SharedPreferences sp = Installningar.sp(this);
                String t = o.optString("t");
                if (!t.equals(sp.getString("token", ""))) sp.edit().putString("token", t).apply();
                boolean agare = !t.isEmpty() && o.optBoolean("a");
                if (agare != sp.getBoolean("agare", false)) sp.edit().putBoolean("agare", agare).apply();
                genvagRonny(agare);
            } catch (Exception e) { Log.w("Savidden", "Sidan gick inte att läsa av: " + e); }
        });
    }
    private final Runnable lasAv = this::lasAv;

    private void genvagRonny(boolean agare) {
        ShortcutManager m = getSystemService(ShortcutManager.class);
        if (agare == !m.getDynamicShortcuts().isEmpty()) return;
        if (!agare) { m.disableShortcuts(Collections.singletonList("ronny")); m.removeAllDynamicShortcuts(); return; }
        m.enableShortcuts(Collections.singletonList("ronny"));
        m.setDynamicShortcuts(Collections.singletonList(new ShortcutInfo.Builder(this, "ronny").setShortLabel("Hjälp Ronny").setIcon(Icon.createWithResource(this, R.drawable.g_platta))
                .setIntent(new Intent(this, Skarm.class).setAction(Intent.ACTION_VIEW).putExtra("flik", "launcher")).build()));
    }

    /** "#0f0f0f", "rgb(…)" eller "rgba(…)" lagt ovanpå under. */
    static int farg(String s, int annars, int under) {
        try {
            if (s.startsWith("#")) return s.length() == 4 ? Color.parseColor("#" + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2) + s.charAt(3) + s.charAt(3)) : Color.parseColor(s);
            Matcher m = Pattern.compile("rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,/ ]+([\\d.]+))?\\)").matcher(s);
            if (!m.matches()) return annars;
            float a = m.group(4) == null ? 1 : Float.parseFloat(m.group(4));
            return Color.rgb(bland(m.group(1), Color.red(under), a), bland(m.group(2), Color.green(under), a), bland(m.group(3), Color.blue(under), a));
        } catch (RuntimeException e) { return annars; }
    }
    private static int bland(String over, int under, float a) { return Math.round(Float.parseFloat(over) * a + under * (1 - a)); }

    private void farger(int upp, int ner) {
        topp.setBackgroundColor(upp);
        botten.setBackgroundColor(ner);
        pelare.setBackgroundColor(upp);
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        int st = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS, na = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        c.setSystemBarsAppearance((Color.luminance(upp) > .4f ? st : 0) | (Color.luminance(ner) > .4f ? na : 0), st | na);
    }

    /* ---------- Nya versioner ---------- */
    private void kolla() {
        long nu = SystemClock.elapsedRealtime();
        if (kollad != 0 && nu - kollad < KOLL_GLEST) return;
        kollad = nu;
        File fore = visad;
        boolean appen = appKollad == 0 || nu - appKollad > APP_GLEST;
        if (appen) appKollad = nu;
        new Thread(() -> {
            boolean ny = Skal.uppdatera(getApplicationContext(), fore);
            // Laddades sidan från nätet är den redan den senaste
            if (ny && fore != null) runOnUiThread(() -> {
                if (!rord && pahubben()) w.reload();
                else visaRemsa("Ny version av hubben. Tryck för att ladda om.", () -> w.reload());
            });
            if (!appen || Uppdatera.skotsAvFjarrhjalp(this)) return;
            try {
                Uppdatera.Version v = Uppdatera.finns();
                if (v != null) runOnUiThread(() -> visaRemsa("Ny version av appen. Tryck för att installera.", () -> Installningar.installera(this, v, t -> visaRemsa(t, null))));
            } catch (Exception e) { Log.w("Savidden", "Appens version: " + e); }
        }).start();
    }

    private void visaRemsa(String t, Runnable tryck) {
        if (isDestroyed()) return;
        remsa.setText(t);
        remsa.setVisibility(View.VISIBLE);
        remsa.setOnClickListener(tryck == null ? null : v -> { remsa.setVisibility(View.GONE); tryck.run(); });
    }

    @Override public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_UP) {
            rord = true;
            h.removeCallbacks(lasAv);
            h.postDelayed(lasAv, 700);
        }
        return super.dispatchTouchEvent(e);
    }

    /* ---------- Bakåt ---------- */
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (helskarm != null) { helskarmSlut.onCustomViewHidden(); return; }
        if (las != null || spets != null) { moveTaskToBack(true); return; }
        if (!pahubben()) { if (w.canGoBack()) w.goBack(); else w.loadUrl(BuildConfig.BAS); return; }
        w.evaluateJavascript("!!(window.HubAppen&&HubAppen.bak())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    /* ---------- Lås ---------- */
    private boolean lasPa() { return Installningar.sp(this).getBoolean("las", false); }

    private void lasIn() {
        if (las != null) return;
        TextView v = new TextView(this);
        v.setText("Tryck för att låsa upp");
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        v.setTextColor(0xFFDDDDDD);
        v.setGravity(Gravity.CENTER);
        v.setBackgroundColor(0xFF101010);
        v.setOnClickListener(x -> lasUpp());
        las = v;
        w.setVisibility(View.INVISIBLE);
        rot.addView(las, new FrameLayout.LayoutParams(-1, -1));
    }

    private void lasUpp() {
        if (las == null || lasFragar) return;
        lasFragar = true;
        new BiometricPrompt.Builder(this).setTitle("Lås upp Savidden").setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL).build()
                .authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { lasFragar = false; oppna(); }
                    @Override public void onAuthenticationError(int kod, CharSequence t) {
                        lasFragar = false;
                        // Skärmlåset är borttaget: då finns inget att låsa med, och appen ska inte bli obrukbar
                        if (kod == BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL) { Installningar.sp(Skarm.this).edit().remove("las").apply(); oppna(); }
                    }
                });
    }

    private void oppna() {
        if (las != null) rot.removeView(las);
        las = null;
        borta = 0;
        w.setVisibility(View.VISIBLE);
    }

    @Override protected void onResume() {
        super.onResume();
        w.onResume();
        if (lasPa()) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            if (borta != 0 && SystemClock.elapsedRealtime() - borta > LAS_EFTER) lasIn();
            lasUpp();
        } else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        if (borta != 0) { rord = SystemClock.elapsedRealtime() - borta < KOLL_GLEST; kolla(); lasAv(); }
    }

    @Override protected void onPause() {
        super.onPause();
        if (!lasFragar) borta = SystemClock.elapsedRealtime();
        w.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); w.saveState(b); }

    @Override protected void onDestroy() {
        h.removeCallbacksAndMessages(null);
        pelare.removeView(w);
        w.destroy();
        super.onDestroy();
    }

    /* ---------- Dialoger, filer och helskärm ---------- */
    private final class Krom extends WebChromeClient {
        private boolean fraga(String t, JsResult r, boolean avbryt, EditText falt) {
            if (isFinishing()) { r.cancel(); return true; }
            AlertDialog.Builder d = new AlertDialog.Builder(Skarm.this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setMessage(t)
                    .setPositiveButton("OK", (x, i) -> { if (falt != null) ((JsPromptResult) r).confirm(falt.getText().toString()); else r.confirm(); })
                    .setOnCancelListener(x -> r.cancel());
            if (avbryt) d.setNegativeButton("Avbryt", (x, i) -> r.cancel());
            if (falt != null) d.setView(falt);
            d.show();
            return true;
        }
        @Override public boolean onJsAlert(WebView v, String url, String t, JsResult r) { return fraga(t, r, false, null); }
        @Override public boolean onJsConfirm(WebView v, String url, String t, JsResult r) { return fraga(t, r, true, null); }
        @Override public boolean onJsBeforeUnload(WebView v, String url, String t, JsResult r) { return fraga("Lämna sidan? Det du inte har sparat försvinner.", r, true, null); }
        @Override public boolean onJsPrompt(WebView v, String url, String t, String dflt, JsPromptResult r) {
            EditText f = new EditText(Skarm.this);
            f.setText(dflt);
            f.setSingleLine();
            return fraga(t, r, true, f);
        }

        @SuppressWarnings("deprecation")
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> svar, FileChooserParams p) {
            if (filsvar != null) filsvar.onReceiveValue(null);
            filsvar = svar;
            // Alla filtyper: bankernas kontoutdrag (.csv, .xlsx) har olika typ i olika filhanterare
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(i, 1); return true; } catch (ActivityNotFoundException e) { filsvar = null; return false; }
        }

        @Override public void onShowCustomView(View v, CustomViewCallback slut) {
            if (helskarm != null) { slut.onCustomViewHidden(); return; }
            helskarm = v;
            helskarmSlut = slut;
            v.setBackgroundColor(Color.BLACK);
            rot.addView(v, new FrameLayout.LayoutParams(-1, -1));
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.systemBars()); }
        }

        @Override public void onHideCustomView() {
            if (helskarm == null) return;
            rot.removeView(helskarm);
            helskarm = null;
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.show(WindowInsets.Type.systemBars());
        }
    }

    @Override protected void onActivityResult(int kod, int ok, Intent i) {
        super.onActivityResult(kod, ok, i);
        if (kod != 1 || filsvar == null) return;
        Uri[] ut = null;
        if (ok == RESULT_OK && i != null) {
            if (i.getClipData() != null) {
                ut = new Uri[i.getClipData().getItemCount()];
                for (int n = 0; n < ut.length; n++) ut[n] = i.getClipData().getItemAt(n).getUri();
            } else if (i.getData() != null) ut = new Uri[]{i.getData()};
        }
        filsvar.onReceiveValue(ut);
        filsvar = null;
    }

    private static void hojd(View v, int px) {
        ViewGroup.LayoutParams p = v.getLayoutParams();
        if (p.height != px) { p.height = px; v.setLayoutParams(p); }
    }
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
