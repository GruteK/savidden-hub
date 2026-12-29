/**
 * Firebases databas (Realtime Database) för Fjärrhjälp: snabbare väg för uppdrag och svar än Apps Script (Niklas 2026-12-27).
 * Vägen via Apps Script (Fjarrhjalp.js) finns kvar som den är.
 *
 * Hubben gör inloggningarna med tjänstkontots nyckel och sätter databasens regler. Utomstående kan varken läsa eller skriva.
 *   fh/<enhet>/in   uppdraget, signerat i ägarens webbläsare. Skrivs av ägaren, läses av den enheten.
 *   fh/<enhet>/kv   kvittens: 1 = enheten lyssnar, annars numret på uppdraget den senast tog emot.
 *   fh/<enhet>/ut   enhetens svar. Skrivs av den enheten, läses och raderas av ägaren.
 * till = när rätten går ut. Firebase låter annars en inloggning förnyas hur länge som helst.
 *
 * Script Properties: FIREBASE_NYCKEL och FIREBASE_APP (se Brand.js), FIREBASE_KOLL = vad som är kontrollerat och resultatet.
 */
var FB_HJALP_ = 'se.grutek.hjalp', FB_AGARE_H_ = 12, FB_ENHET_H_ = 2;
var FB_GILTIG_ = 'auth != null && auth.token.till > now && ', FB_AGARE_ = FB_GILTIG_ + 'auth.token.agare === true', FB_ENHET_ = FB_GILTIG_ + 'auth.token.enhet === $id';
var FB_REGLER_ = { rules: { '.read': false, '.write': false, fh: { $id: {
  '.read': FB_AGARE_,
  in: { '.read': FB_ENHET_, '.write': FB_AGARE_, '.validate': 'newData.isString() && newData.val().length < 5000' },
  kv: { '.write': '(' + FB_ENHET_ + ') || (' + FB_AGARE_ + ' && !newData.exists())', '.validate': 'newData.isNumber()' },
  ut: { '.write': '(' + FB_ENHET_ + ') || (' + FB_AGARE_ + ' && !newData.exists())', '.validate': 'newData.isString() && newData.val().length < 700000' }
} } } };

/* ---------- Valet av väg ----------
 * Firebase är standard och Apps Script reserven som går att välja (Niklas 2026-12-27). HJALP_VAG = 'apps' när reserven är vald.
 * Används bara när kontrollen av nycklarna och reglerna har gått bra. Enheten behöver Fjärrhjälp 1.22. */
var FB_APP_FRAN_ = 22;

/** alla: egenskaperna när de redan är lästa (hjalpLasAlla_), annars läses de en i taget. */
function fbVag_(alla) {
  var las = function (k) { return alla ? alla[k] || '' : prop_(k); };
  return { val: las('HJALP_VAG') === 'apps' ? 'apps' : 'firebase', redo: / ok$/.test(las('FIREBASE_KOLL')) };
}
function fbPa_(alla) { var v = fbVag_(alla); return v.redo && v.val === 'firebase'; }

/** Det webbläsaren eller enheten behöver för att komma åt sin del av databasen. */
function fbTill_(uid, claims, timmar) {
  var f = fbKonfig_();
  return { url: f.url, nyckel: f.nyckel, token: fbInlogg_(f.konto, uid, claims, timmar) };
}

/** Delen av svaret till appen som gäller Firebase. req.fb: 0 = behöver en inloggning, 1 = har en, 2 = lyssnar. aktiv = någon hjälper till. */
function fbEnhet_(id, e, req, ut, aktiv, alla) {
  if (Number((req.appar || {})[FB_HJALP_]) < FB_APP_FRAN_ || !fbPa_(alla)) return;
  try {
    if (aktiv && req.wifi) {
      ut.snabb = true;
      if (req.fb === 0) ut.snabbIn = fbTill_('enhet-' + id, { enhet: id }, FB_ENHET_H_);
      // Glesare frågor hit bara när webbläsaren verkligen har skickat något den vägen. Annars får reserven vänta (21 sekunder, Niklas 2026-12-28).
      if (req.fb === 2 && ut.nasta === 4 && cacheText_('hj:fb:' + id)) ut.nasta = 15;
    }
    // Adressen för väckningen. Enheten hämtar den när värdena är nya, och skickar den när den ändrats.
    var push = fbPush_(alla), f = String(req.push || '');
    if (push && req.pushK !== push.k) ut.push = push;
    if (/^[\w:.-]{60,400}$/.test(f) && e.f !== f) hjalpAndra_('HJALP_ENHETER', {}, function (alla) { if (alla[id]) alla[id].f = f; });
  } catch (x) { console.error('Firebase: ' + x.message); }   // reserven fungerar ändå
}

/** paket = appen som ska ta emot, Fjärrhjälp om inget anges. */
function fbPush_(alla, paket) {
  var g = JSON.parse((alla ? alla.FIREBASE_APP : prop_('FIREBASE_APP')) || 'null');
  var c = g && g.client.filter(function (k) { return k.client_info.android_client_info.package_name === (paket || FB_HJALP_); })[0];
  if (!c) return null;
  var p = { projekt: g.project_info.project_id, avsandare: g.project_info.project_number, app: c.client_info.mobilesdk_app_id, nyckel: c.api_key[0].current_key };
  p.k = sha256Hex_(JSON.stringify(p)).slice(0, 12);
  return p;
}

/** Väcker en enhet i vila, så att den frågar hubben direkt i stället för inom tre minuter. Högst en gång i minuten, och aldrig ett fel.
 * genast: ett uppdrag som Firebase inte fick fram väntar här, så enheten ska fråga nu även om den nyss gjorde det. */
function fbVack_(id, genast) {
  var cache = CacheService.getScriptCache(), e = hjalpLas_('HJALP_ENHETER', {})[id];
  if (!e || e.av || e.status !== 'godkand' || !e.f || !fbPa_() || !genast && cache.get('hj:p:' + id)) return;
  var s = null;
  try { s = JSON.parse(cache.get('hj:s:' + id) || 'null'); } catch (x) { /* väck ändå */ }
  if (s && Date.now() - s.tid < (genast ? 3000 : 20000)) return;
  cache.put('hj:p:' + id, '1', 60);
  var t = {};
  t[id] = { f: e.f };
  try { brandSkicka_([{ tel: id, prov: true, data: { typ: 'vack', t: Date.now() } }], t); } catch (x) { console.error('Väckning: ' + x.message); }
}

/** Adressen och nyckeln för Fjärrhjälp ur google-services.json. */
function fbKonfig_() {
  var g = JSON.parse(prop_('FIREBASE_APP') || 'null'), k = JSON.parse(prop_('FIREBASE_NYCKEL') || 'null');
  if (!g || !k) throw new Error('Firebase-nycklarna saknas');
  var app = function (paket) { return (g.client || []).filter(function (c) { return c.client_info.android_client_info.package_name === paket; })[0]; };
  if (!app(SAVIDDEN_APP_)) throw new Error('filen saknar Savidden');
  if (!app(FB_HJALP_)) throw new Error('filen saknar Fjärrhjälp');
  if (g.project_info.project_id !== k.project_id) throw new Error('de två filerna är från olika projekt');
  var url = String(g.project_info.firebase_url || '');
  if (!url) throw new Error('filen saknar databasens adress. Den hämtades innan databasen skapades');
  if (!/^https:\/\/[\w-]+\.(firebaseio\.com|[\w-]+\.firebasedatabase\.app)$/.test(url)) throw new Error('databasens adress ser fel ut');
  return { url: url, nyckel: app(FB_HJALP_).api_key[0].current_key, konto: k };
}

function fbJwt_(konto, innehall) {
  var b64 = function (v) { return Utilities.base64EncodeWebSafe(v, Utilities.Charset.UTF_8).replace(/=+$/, ''); };
  var del = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify(innehall));
  return del + '.' + Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(del, konto.private_key)).replace(/=+$/, '');
}

/** En inloggning som webbläsaren eller enheten själv byter till en rätt i databasen. claims: { agare: true } eller { enhet: id }. */
function fbInlogg_(konto, uid, claims, timmar) {
  var nu = Date.now(), s = Math.floor(nu / 1000);
  return fbJwt_(konto, { iss: konto.client_email, sub: konto.client_email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: s, exp: s + 3600, uid: uid, claims: Object.assign({ till: nu + timmar * 3600000 }, claims) });
}

/** Ett anrop där svarskoden avgör. Adressen kan innehålla en inloggning och får aldrig hamna i ett fel eller i loggen. */
function fbAnrop_(url, val) {
  var r;
  try { r = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, val || {})); } catch (e) { throw new Error('når inte Firebase'); }
  var data = null;
  try { data = JSON.parse(r.getContentText()); } catch (e) { /* koden räcker */ }
  return { kod: r.getResponseCode(), data: data };
}

/** Kontrollerar databasen, sätter reglerna och provar dem på riktigt med tre inloggningar. Skickar inget till någon enhet. */
function fbKolla_(steg) {
  steg('nycklarna');
  var f = fbKonfig_(), nu = Math.floor(Date.now() / 1000);
  steg('tjänstkontot');
  var t = fbAnrop_('https://oauth2.googleapis.com/token', { method: 'post', payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: fbJwt_(f.konto, {
    iss: f.konto.client_email, scope: 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database', aud: 'https://oauth2.googleapis.com/token', iat: nu, exp: nu + 3600 }) } });
  if (t.kod !== 200) throw new Error('tjänstkontot nekades (' + t.kod + ')');
  var admin = { Authorization: 'Bearer ' + t.data.access_token };
  steg('databasen');
  var fore = fbAnrop_(f.url + '/.json?shallow=true').kod;   // före våra regler: var den låst?
  steg('reglerna');
  var r = fbAnrop_(f.url + '/.settings/rules.json', { method: 'put', contentType: 'application/json', headers: admin, payload: JSON.stringify(FB_REGLER_) });
  if (r.kod !== 200) throw new Error('reglerna gick inte att sätta (' + r.kod + ')');
  var in_ = function (uid, claims) {
    var s = fbAnrop_('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + encodeURIComponent(f.nyckel), { method: 'post', contentType: 'application/json',
      payload: JSON.stringify({ token: fbInlogg_(f.konto, uid, claims, 1), returnSecureToken: true }) });
    if (s.kod !== 200) throw new Error('inloggningen nekades (' + s.kod + (s.data && s.data.error ? ' ' + String(s.data.error.message).slice(0, 80) : '') + ')');
    return s.data.idToken;
  };
  steg('inloggningen');
  var agare = in_('prov-agare', { agare: true }), enhet = in_('prov-enhet', { enhet: 'prov' }), annan = in_('prov-annan', { enhet: 'annan' });
  var prov = function (vad, vag, token, metod, ok) {
    steg('provet: ' + vad);
    var kod = fbAnrop_(f.url + vag + '.json' + (token ? '?auth=' + encodeURIComponent(token) : ''), metod === 'put' ? { method: 'put', contentType: 'application/json', payload: '"prov"' } : { method: metod }).kod;
    if (ok ? kod !== 200 : kod !== 401 && kod !== 403) throw new Error('reglerna: ' + vad + ' gav ' + kod);
  };
  try {
    prov('utomstående läser', '/', '', 'get', false);
    prov('utomstående skriver', '/fh/prov/in', '', 'put', false);
    prov('ägaren skickar', '/fh/prov/in', agare, 'put', true);
    prov('enheten hämtar', '/fh/prov/in', enhet, 'get', true);
    prov('en annan enhet hämtar', '/fh/prov/in', annan, 'get', false);
    prov('enheten skriver uppdrag', '/fh/prov/in', enhet, 'put', false);
    prov('enheten kvitterar', '/fh/prov/kv', enhet, 'put', false);   // bara ett tal får stå här
    prov('enheten svarar', '/fh/prov/ut', enhet, 'put', true);
    prov('en annan enhet svarar', '/fh/prov/ut', annan, 'put', false);
    prov('en annan enhet läser svaret', '/fh/prov/ut', annan, 'get', false);
    prov('ägaren läser svaret', '/fh/prov/ut', agare, 'get', true);
    prov('ägaren raderar svaret', '/fh/prov/ut', agare, 'delete', true);
  } finally { fbAnrop_(f.url + '/fh/prov.json', { method: 'delete', headers: admin }); }
  return 'projekt ' + f.konto.project_id + ', databas i ' + ((/\.([\w-]+)\.firebasedatabase\.app$/.exec(f.url) || [])[1] || 'us-central1') +
    (fore === 401 ? ', var låst' : ', var ÖPPEN (' + fore + ') men är låst nu') + ', inloggningen på, reglerna satta och provade, båda apparna finns i filen, GK Launcher ' + (fbPush_(null, DELAT_LAUNCHER_) ? 'finns också' : 'SAKNAS');
}

/** Från jobGithubUpdate: en gång efter att nycklarna eller reglerna ändrats. Går det inte prövas det igen varje halvtimme, och ett nytt fel loggas. */
function fbKollaVidByte_() {
  if (!prop_('FIREBASE_APP') || !prop_('FIREBASE_NYCKEL')) return;
  var hash = sha256Hex_(prop_('FIREBASE_APP') + prop_('FIREBASE_NYCKEL') + JSON.stringify(FB_REGLER_) + '3').slice(0, 16), forra = prop_('FIREBASE_KOLL'), cache = CacheService.getScriptCache();
  if (forra === hash + ' ok' || cache.get('fb:koll') === hash) return;
  // Bröt Google förra försöket mitt i syns det bara här: steget står kvar
  var stod = cache.get('fb:steg');
  if (stod) logJob_('firebase', 'FEL', 'förra kontrollen avbröts vid ' + stod);
  cache.put('fb:koll', hash, 1800);
  var text, ok = false;
  try { text = fbKolla_(function (s) { cache.put('fb:steg', s, 21600); }); ok = true; } catch (e) { text = e.message; }
  cache.remove('fb:steg');
  var nytt = hash + (ok ? ' ok' : ' ' + text);
  if (nytt === forra) return;
  PropertiesService.getScriptProperties().setProperty('FIREBASE_KOLL', nytt);
  logJob_('firebase', ok ? 'OK' : 'FEL', text);
}
