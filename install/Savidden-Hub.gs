// Savidden Hub – installationsfil. Klistra in HELA denna fil i Kod.gs (ersätt allt som står där).
// Efter att du kört installera() byts den automatiskt mot de vanliga filerna från GitHub.

// ===== Config.js =====
/**
 * Konfiguration. Alla hemligheter läses från Script Properties, aldrig från koden.
 *
 * Nycklar (Projektinställningar > Script properties):
 *   HUB_ANVANDARE_<namn> lösenord för användaren <namn> (byts automatiskt mot HUB_HASH_<namn>), se Auth.js
 *   TIBBER_TOKEN         Tibber personal access token
 *   TIBBER_HOME_ID       (valfri) Tibber home id, annars används första hemmet
 *   VRM_TOKEN            Victron VRM access token (helst från läsbehörig användare)
 *   VRM_INSTALLATION_ID  VRM installations-id (siffror)
 *   FEED_KEY             (valfri) minst 32 tecken, aktiverar launcher-feeden "summary"
 *   LAUNCHER_ADMIN_URL   (valfri) GK Launchers admin-backend, för Bygg APK
 *   LAUNCHER_BUILD_KEY   (valfri) samma som BUILD_KEY i launcherns skript (minst 32 tecken)
 *   HUB_AGARE            (valfri) användaren som får bygga APK, annars första användaren
 */

function prop_(key, required) {
  var value = PropertiesService.getScriptProperties().getProperty(key);
  if (required && !value) throw httpError_(500, 'Saknar inställning: ' + key);
  return value || '';
}

function httpError_(status, message) {
  var err = new Error(message);
  err.status = status;
  return err;
}

/** Ett numeriskt värde från Script Properties, inom min–max, annars standardvärdet. Ändras under Inställningar. */
function settingNum_(key, dflt, min, max) {
  var n = Number(PropertiesService.getScriptProperties().getProperty(key));
  if (!isFinite(n) || n === 0) return dflt;
  return Math.max(min, Math.min(max, n));
}

// ===== Http.js =====
/**
 * Gemensam HTTP-hjälp för integrationerna (Tibber, VRM, ...). Loggar aldrig headers eller token.
 *
 * - Omförsök med backoff vid 429, 5xx och nätverksfel (respekterar Retry-After, högst ~20 s totalt). opts.forsok: 1 = inga omförsök.
 * - Fel får en stabil kod per källa: auth | rate_limited | unavailable | bad_response | no_data.
 * - Varje källas senaste lyckade anrop och senaste fel sparas (sourceHealth_) för status-vyn.
 */

var HTTP_MAX_ATTEMPTS_ = 3;
var HTTP_MAX_WAIT_MS_ = 20000;

function fetchJson_(url, options, sourceName) {
  var opts = Object.assign({ muteHttpExceptions: true }, options || {});
  var graphql = !!opts.graphql;
  delete opts.graphql;
  var forsok = opts.forsok || HTTP_MAX_ATTEMPTS_;
  delete opts.forsok;
  var started = Date.now();
  var lastErr = null;
  for (var attempt = 1; attempt <= forsok; attempt++) {
    var res = null;
    try {
      res = UrlFetchApp.fetch(url, opts);
    } catch (netErr) {
      lastErr = sourceError_(sourceName, 'unavailable', 'nätverksfel');
    }
    if (res) {
      var code = res.getResponseCode();
      if (code >= 200 && code < 300) {
        var json;
        try {
          json = JSON.parse(res.getContentText());
        } catch (parseErr) {
          throw markFailure_(sourceError_(sourceName, 'bad_response', 'svarade inte med JSON'));
        }
        markSuccess_(sourceName);
        return json;
      }
      if (code === 400 && graphql) {
        // GraphQL-servrar svarar ibland 400 med { errors: [...] }; låt anroparen tolka felen.
        try { return JSON.parse(res.getContentText()); } catch (e) { /* faller igenom */ }
      }
      if (code === 401 || code === 403) {
        throw markFailure_(sourceError_(sourceName, 'auth', 'nekade åtkomst (' + code + '), kontrollera token'));
      }
      if (code !== 429 && code < 500) {
        throw markFailure_(sourceError_(sourceName, 'bad_response', 'svarade ' + code));
      }
      lastErr = sourceError_(sourceName, code === 429 ? 'rate_limited' : 'unavailable', 'svarade ' + code);
    }
    if (attempt === forsok) break;
    var wait = retryDelayMs_(res, attempt);
    if (Date.now() - started + wait > HTTP_MAX_WAIT_MS_) break;
    Utilities.sleep(wait);
  }
  throw markFailure_(lastErr);
}

/** Retry-After (sekunder) om den finns och är rimlig, annars 1 s, 2 s, 4 s ... plus slumpad jitter. */
function retryDelayMs_(res, attempt) {
  var headers = res ? res.getHeaders() : {};
  var ra = Number(headers['Retry-After'] || headers['retry-after']);
  var base = !isNaN(ra) && ra > 0 ? Math.min(ra, 15) * 1000 : 1000 * Math.pow(2, attempt - 1);
  return base + Math.floor(Math.random() * 250);
}

function sourceError_(source, code, message) {
  var err = httpError_(502, source + ': ' + message);
  err.source = source;
  err.code = code;
  return err;
}

/** Fel som klienten kan visa: { code, msg }. Aldrig stackar eller token. */
function errorInfo_(err) {
  if (!err) return null;
  return { code: err.code || 'unavailable', msg: String(err.message || err).slice(0, 200) };
}

/* ---------- Källornas hälsa ----------
 * Sparas i Script Properties som HEALTH_<källa>. För att hålla nere antalet skrivningar
 * skrivs ett lyckat anrop bara om status ändrats eller om senaste notering är äldre än 10 min.
 */

function markSuccess_(source) {
  if (!source) return;
  try {
    var h = sourceHealth_(source);
    var now = Date.now();
    if (h.ok && h.lastOk && now - Date.parse(h.lastOk) < 600000) return;
    h.ok = true;
    h.lastOk = new Date(now).toISOString();
    PropertiesService.getScriptProperties().setProperty('HEALTH_' + source, JSON.stringify(h));
  } catch (e) { /* hälsa får aldrig stoppa ett anrop */ }
}

function markFailure_(err) {
  if (err && err.source) {
    try {
      var h = sourceHealth_(err.source);
      h.ok = false;
      h.lastError = { at: new Date().toISOString(), code: err.code, msg: String(err.message).slice(0, 200) };
      PropertiesService.getScriptProperties().setProperty('HEALTH_' + err.source, JSON.stringify(h));
    } catch (e) { /* ignorera */ }
  }
  return err;
}

function sourceHealth_(source) {
  var raw = PropertiesService.getScriptProperties().getProperty('HEALTH_' + source);
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function cached_(key, ttlSec, fn) {
  var hit = cacheText_(key);
  if (hit) return JSON.parse(hit);
  var value = fn();
  var str = JSON.stringify(value);
  if (str.length < 90000) CacheService.getScriptCache().put(key, str, ttlSec);
  delaText_(key, str);
  return value;
}

/**
 * Som cached_, men svaret får tidsstämpeln t och det senaste lyckade sparas sex timmar till. Svarar källan inte visas det,
 * märkt med gammal och fel. Utan något sparat kastas felet, men då frågas källan inte igen på en stund (en till tio minuter).
 */
function senasteOk_(key, ttlSec, fn) {
  var cache = CacheService.getScriptCache(), hit = cache.get(key), varde;
  if (hit) {
    varde = JSON.parse(hit);
    if (varde.bara) throw httpError_(502, varde.bara);
    return varde;
  }
  try {
    varde = fn();
    varde.t = Date.now();
    var str = JSON.stringify(varde);
    if (str.length < 90000) { cache.put(key, str, ttlSec); cache.put(key + ':ok', str, 21600); }
    return varde;
  } catch (e) {
    if (e && e.status && e.status < 500) throw e;
    if (!e || !e.source) console.error(e && e.stack ? e.stack : e);
    var fel = e && e.source ? errorInfo_(e).msg : 'Internt fel', gammal = cache.get(key + ':ok');
    varde = gammal ? JSON.parse(gammal) : { bara: fel };
    if (gammal) { varde.gammal = true; varde.fel = fel; }
    cache.put(key, JSON.stringify(varde), Math.max(60, Math.min(600, ttlSec / 5)));
    if (!gammal) throw httpError_(502, fel);
    return varde;
  }
}

// ===== Auth.js =====
/**
 * Inloggning med användarnamn och lösenord. Flera användare (t.ex. du och sambon).
 *
 * Lägga till en användare eller byta lösenord: Script Property  HUB_ANVANDARE_<namn> = <lösenord>
 *   (namn: små bokstäver, siffror, . _ -, 2–30 tecken; lösenord minst 10 tecken).
 *   Vid nästa inloggning eller installera() byts klartexten mot HUB_HASH_<namn> (saltad hash) och raderas,
 *   och den användarens enheter loggas ut.
 * Enklast: ägaren gör allt detta under Inställningar på webbsidan (Admin.js).
 * Ta bort en användare: radera HUB_HASH_<namn>. Användarens enheter slutar fungera inom 10 minuter.
 * Det gamla enkla lösenordet (HUB_LOSENORD / HUB_LOSENORD_HASH) flyttas till användaren HUB_FORSTA_ANVANDARE
 *   (standard "niklas"), och redan inloggade enheter fortsätter fungera.
 *
 *  - Lyckad inloggning ger en slumpad enhetsnyckel som gäller i 90 dagar. Servern sparar bara nyckelns hash.
 *  - Spärr: 5 fel på 15 minuter för ett användarnamn stänger det namnet i 15 minuter, och 20 fel totalt
 *    stänger all inloggning i 15 minuter. Varje försök reserveras under lås INNAN lösenordet kontrolleras,
 *    så parallella anrop ger inte fler gissningar. Spärrar skrivs i fliken logg i Import-bladet.
 *  - Okänt användarnamn och fel lösenord ger samma svar och tar lika lång tid.
 */
var SESSION_DAYS_ = 90;
var LOCK_MAX_FAILS_ = 5;
var LOCK_MAX_FAILS_TOTAL_ = 20;
var LOCK_SECONDS_ = 900;
var HASH_ROUNDS_ = 2000;
// Namn får ha bokstäver (även å ä ö é ü), siffror, mellanslag och . _ - , t.ex. "Anna Åberg".
var USER_RE_ = /^[a-z0-9åäöéüæø._ -]{2,30}$/;
var DUMMY_SALT_ = '00000000000000000000000000000000';

function normalizeUser_(name) {
  // Samma namn oavsett stora/små bokstäver, hur å/ä/ö kodats (NFC) och extra mellanslag.
  return typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/** Byter lösenord i klartext mot saltade hashar. Körs av installera() och vid inloggning. */
function usersMigrate_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var first = normalizeUser_(all.HUB_FORSTA_ANVANDARE) || 'niklas';
  if (all.HUB_LOSENORD_HASH && !all['HUB_HASH_' + first]) {
    // Gamla enanvändarläget: samma hash, samma inloggade enheter
    props.setProperty('HUB_HASH_' + first, all.HUB_LOSENORD_HASH);
  }
  if (all.HUB_LOSENORD_HASH) props.deleteProperty('HUB_LOSENORD_HASH');
  if (all.HUB_LOSENORD) setUserPassword_(props, first, all.HUB_LOSENORD, 'HUB_LOSENORD');

  Object.keys(all).forEach(function (k) {
    if (k.indexOf('HUB_ANVANDARE_') !== 0) return;
    var user = normalizeUser_(k.slice('HUB_ANVANDARE_'.length));
    if (!USER_RE_.test(user)) {
      // Ett felstavat namn får inte stoppa inloggningen för alla andra: logga och hoppa över.
      logJob_('inloggning', 'FEL', k + ': namnet får bara ha bokstäver, siffror, mellanslag och . _ - (2–30 tecken)');
      return;
    }
    setUserPassword_(props, user, all[k], k);
  });
}

function setUserPassword_(props, user, plain, sourceKey) {
  if (String(plain).length < 10) throw httpError_(500, sourceKey + ': lösenordet måste vara minst 10 tecken');
  var salt = Utilities.getUuid().replace(/-/g, '');
  props.setProperty('HUB_HASH_' + user, salt + ':' + passwordHash_(salt, String(plain)));
  props.deleteProperty(sourceKey);
  logoutUser_(props, user);
}

/** Loggar ut alla enheter för en användare, även de som ligger i cachen. `keepKey` (valfri) behålls. */
function logoutUser_(props, user, keepKey) {
  var all = props.getProperties(), keys = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    var s; try { s = JSON.parse(all[k]); } catch (e) { s = {}; }
    if (k !== keepKey && sessionUser_(s) === user) { props.deleteProperty(k); keys.push(k); }
  });
  if (keys.length) CacheService.getScriptCache().removeAll(keys);
  brandTaBort_(function (t) { return t.u === user && t.s !== keepKey; });
}

/** Sessioner från före flera användare saknar user och hör till första användaren. */
function sessionUser_(s) {
  return s.user || normalizeUser_(prop_('HUB_FORSTA_ANVANDARE')) || 'niklas';
}

function passwordHash_(salt, password) {
  var h = salt + ':' + password;
  for (var i = 0; i < HASH_ROUNDS_; i++) h = sha256Hex_(h);
  return h;
}

/** Inloggning: returnerar en enhetsnyckel. */
function login_(username, password, device) {
  var user = normalizeUser_(username);
  if (!USER_RE_.test(user)) user = '-'; // räknas ändå, så att svaret ser likadant ut
  var cache = CacheService.getScriptCache();
  var attempt = reserveLoginAttempt_(cache, user);
  usersMigrate_();
  var stored = user === '-' ? '' : prop_('HUB_HASH_' + user);
  var parts = stored ? stored.split(':') : [DUMMY_SALT_, ''];
  var given = typeof password === 'string' && password.length <= 200 ? password : '';
  var match = constantTimeEquals_(passwordHash_(parts[0], given), parts[1]);
  if (!stored || !given || !match) {
    if (attempt.user >= LOCK_MAX_FAILS_ || attempt.total >= LOCK_MAX_FAILS_TOTAL_) {
      logJob_('inloggning', 'SPÄRR', attempt.total >= LOCK_MAX_FAILS_TOTAL_
        ? LOCK_MAX_FAILS_TOTAL_ + ' felaktiga försök totalt. All inloggning är stängd i 15 minuter.'
        : LOCK_MAX_FAILS_ + ' felaktiga försök för "' + user + '". Det namnet är stängt i 15 minuter.');
    }
    Utilities.sleep(800);
    throw httpError_(401, 'Fel användarnamn eller lösenord');
  }
  cache.remove('login:fails:' + user);
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var session = {
    exp: Date.now() + SESSION_DAYS_ * 86400000,
    user: user,
    device: String(device || 'okänd enhet').slice(0, 60),
    created: new Date().toISOString()
  };
  PropertiesService.getScriptProperties().setProperty('SESS_' + sha256Hex_(token).slice(0, 40), JSON.stringify(session));
  try { capSessions_(); } catch (e) { /* städning får aldrig stoppa inloggningen */ }
  return { token: token, user: user, expires: new Date(session.exp).toISOString() };
}

/**
 * Reserverar ett försök: räknar upp felräknarna (per användarnamn och totalt) under lås innan lösenordet
 * kontrolleras. Användarens räknare nollställs vid lyckad inloggning; den totala räknaren går ut av sig själv.
 */
function reserveLoginAttempt_(cache, user) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) throw httpError_(429, 'Servern är upptagen. Försök igen om en stund.');
  var userKey = 'login:fails:' + user, totalKey = 'login:fails:*';
  var fails, total;
  try {
    fails = Number(cache.get(userKey) || 0);
    total = Number(cache.get(totalKey) || 0);
    if (fails < LOCK_MAX_FAILS_ && total < LOCK_MAX_FAILS_TOTAL_) {
      cache.put(userKey, String(fails + 1), LOCK_SECONDS_);
      cache.put(totalKey, String(total + 1), LOCK_SECONDS_);
    }
  } finally {
    lock.releaseLock();
  }
  if (fails >= LOCK_MAX_FAILS_ || total >= LOCK_MAX_FAILS_TOTAL_) {
    throw httpError_(429, 'För många felaktiga försök. Vänta 15 minuter.');
  }
  return { user: fails + 1, total: total + 1 };
}

/** Kontrollerar enhetsnyckeln. Kastar 401 om den saknas, är fel, har gått ut eller användaren är borttagen. */
function verifySession_(token) {
  if (typeof token !== 'string' || token.length !== 64) throw httpError_(401, 'Inte inloggad');
  var key = 'SESS_' + sha256Hex_(token).slice(0, 40);
  var cache = CacheService.getScriptCache();
  var props = PropertiesService.getScriptProperties();
  var raw = cache.get(key);
  var fromCache = !!raw;
  if (!raw) raw = props.getProperty(key);
  if (!raw) throw httpError_(401, 'Inloggningen har gått ut');
  var s = JSON.parse(raw);
  var user = sessionUser_(s);
  var gone = !fromCache && !props.getProperty('HUB_HASH_' + user) && !props.getProperty('HUB_LOSENORD_HASH');
  if (s.exp < Date.now() || gone) {
    props.deleteProperty(key);
    cache.remove(key);
    throw httpError_(401, 'Inloggningen har gått ut');
  }
  cache.put(key, raw, 600);
  return { key: key, user: user, device: s.device };
}

function logout_(token) {
  try {
    var s = verifySession_(token);
    PropertiesService.getScriptProperties().deleteProperty(s.key);
    CacheService.getScriptCache().remove(s.key);
    brandTaBort_(function (t) { return t.s === s.key; });
  } catch (e) { /* redan utloggad */ }
  return { ok: true };
}

/**
 * Varje inloggning skapar en ny SESS_-nyckel, och gamla ligger kvar tills de går ut (SESSION_DAYS_). Det fyllde
 * Script Properties (över 50 = editorn blir skrivskyddad, 2026-12-20). Behåll därför per användare bara de
 * SESS_PER_ENHET_ senaste per enhetsnamn och högst SESS_PER_ANVANDARE_ totalt; äldre loggas ut.
 */
var SESS_PER_ENHET_ = 2;
var SESS_PER_ANVANDARE_ = 8;
function capSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), perUser = {}, bort = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    var s; try { s = JSON.parse(all[k]); } catch (e) { bort.push(k); return; }
    var u = sessionUser_(s);
    (perUser[u] = perUser[u] || []).push({ k: k, device: String(s.device || ''), t: Date.parse(s.created) || (s.exp || 0) - SESSION_DAYS_ * 86400000 });
  });
  Object.keys(perUser).forEach(function (u) {
    var lista = perUser[u].sort(function (a, b) { return b.t - a.t; }), perEnhet = {}, kvar = 0;
    lista.forEach(function (x) {
      perEnhet[x.device] = (perEnhet[x.device] || 0) + 1;
      if (perEnhet[x.device] > SESS_PER_ENHET_ || kvar >= SESS_PER_ANVANDARE_) bort.push(x.k); else kvar++;
    });
  });
  bort.forEach(function (k) { props.deleteProperty(k); });
  if (bort.length) CacheService.getScriptCache().removeAll(bort);
  return bort.length;
}

/** Kör i skripteditorn för att städa direkt (annars sker det vid nästa inloggning och i nattjobbet). */
function rensaSessioner() {
  pruneSessions_();
  Logger.log('Tog bort ' + capSessions_() + ' gamla inloggningar. Script Properties nu: ' + Object.keys(PropertiesService.getScriptProperties().getProperties()).length);
}

/** Tar bort utgångna enhetsnycklar och nycklar för borttagna användare. Körs av nattjobbet. */
function pruneSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    try {
      var s = JSON.parse(all[k]);
      if (s.exp < Date.now() || (!all['HUB_HASH_' + sessionUser_(s)] && !all.HUB_LOSENORD_HASH)) props.deleteProperty(k);
    } catch (e) { props.deleteProperty(k); }
  });
}

/**
 * Launcher-feeden: kräver FEED_KEY (minst 32 tecken) eller en enhets egen nyckel (Mobil.js, FEED_ENHETER). Avstängd om
 * FEED_KEY saknas. En enhet med urval nekas allt utom sina delar; del = delen som anropet gäller.
 * En del i MOBIL_VALJS_ måste vara vald för enheten: varken FEED_KEY eller en enhet som får allt räcker.
 * Svarar med { hash, delar, id } för en enhets egen nyckel (delar null = allt), annars null.
 */
function requireFeedKey_(given, del) {
  var expected = prop_('FEED_KEY');
  if (!expected || expected.length < 32) throw httpError_(403, 'Feeden är avstängd');
  if (typeof given !== 'string') throw httpError_(401, 'Fel nyckel');
  var valjs = !!del && MOBIL_VALJS_.indexOf(del) >= 0;
  if (constantTimeEquals_(given, expected)) {
    if (valjs) throw httpError_(403, 'Synkas inte till den här enheten');
    return null;
  }
  var hash = sha256Hex_(given), alla = feedEnheter_();
  var id = Object.keys(alla).filter(function (k) { return alla[k].h === hash; })[0];
  if (!id) throw httpError_(401, 'Fel nyckel');
  var delar = alla[id].d || null;
  if (del && (delar ? delar.indexOf(del) < 0 : valjs)) throw httpError_(403, 'Synkas inte till den här enheten');
  return { hash: hash, delar: delar, id: id };
}

function constantTimeEquals_(a, b) {
  var ha = sha256Hex_(a), hb = sha256Hex_(b), diff = 0;
  for (var i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); })
    .join('');
}

// ===== Store.js =====
/**
 * Lagring.
 *  - Google Sheets "Import" och "Arkiv": läsbar rådata och historik (källan för allt).
 *  - JSON-filer i Drive-mappen data/: snabba färdiga datamängder som webbappen läser.
 *    JSON-innehållet speglas dessutom i CacheService så att de flesta anrop aldrig rör Drive.
 *
 * Script Properties: DRIVE_FOLDER_ID, IMPORT_SHEET_ID, ARCHIVE_SHEET_ID, ARCHIVE_DAYS (standard 365)
 */

var SHEETS_ = {
  tibber_timme: ['från', 'till', 'förbrukning_kwh', 'kostnad_kr', 'enhetspris_kr', 'såld_kwh', 'intäkt_kr', 'importerad'],
  tibber_priser: ['start', 'totalt_kr', 'energi_kr', 'skatt_kr', 'nivå', 'importerad'],
  vrm_dag: ['datum', 'sol_kwh', 'sol_till_hus', 'sol_till_batteri', 'sol_till_nät', 'nät_till_hus',
    'nät_till_batteri', 'batteri_till_hus', 'batteri_till_nät', 'importerad'],
  vrm_timme: ['från', 'sol_kwh', 'sol_till_hus', 'sol_till_batteri', 'sol_till_nät', 'nät_till_hus',
    'nät_till_batteri', 'batteri_till_hus', 'batteri_till_nät', 'hus_kwh', 'soc_medel', 'soc_min', 'soc_max', 'importerad'],
  nedis_dag: ['nyckel', 'datum', 'enhet_id', 'namn', 'kwh', 'importerad'],
  vrm_dc_dag: ['datum', 'dc_kwh', 'max_w', 'importerad'],
  logg: ['tid', 'jobb', 'status', 'meddelande']
};

function archiveDays_() {
  var n = Number(prop_('ARCHIVE_DAYS')) || 365;
  return Math.max(60, n);
}

/* ---------- Google Sheets ---------- */

function sheet_(which, name) {
  var id = prop_(which === 'archive' ? 'ARCHIVE_SHEET_ID' : 'IMPORT_SHEET_ID', true);
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var header = SHEETS_[name];
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  // Nyckelkolumnen (A) som text, annars gör Sheets om datum till datumvärden och nycklarna slutar matcha.
  // Görs en gång per blad (flagga i Script Properties).
  if (name !== 'logg') {
    var flag = 'FMT_' + which + '_' + name, props = PropertiesService.getScriptProperties();
    if (!props.getProperty(flag)) { sh.getRange('A:A').setNumberFormat('@'); props.setProperty(flag, '1'); }
  }
  return sh;
}

/** Nyckel i kolumn A som text. Äldre rader kan vara datumvärden (Date) i stället för text. */
function sheetKey_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, 'Europe/Stockholm', 'yyyy-MM-dd') : String(v);
}

/**
 * Uppdaterar rader med samma nyckel (kolumn A) och lägger till nya i slutet.
 * Allt görs i minnet och skrivs med högst två anrop (ändrat block + nya rader), inte ett per rad.
 */
function upsertSheet_(name, rows) {
  if (!rows.length) return 0;
  var sh = sheet_('import', name);
  var width = rows[0].length;
  var last = sh.getLastRow();
  var values = last > 1 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
  var index = {};
  values.forEach(function (r, i) { index[sheetKey_(r[0])] = i; });
  var append = [], lo = Infinity, hi = -1;
  rows.forEach(function (row) {
    var i = index[String(row[0])];
    if (i === undefined) { append.push(row); return; }
    values[i] = row;
    lo = Math.min(lo, i); hi = Math.max(hi, i);
  });
  if (hi >= 0) sh.getRange(2 + lo, 1, hi - lo + 1, width).setValues(values.slice(lo, hi + 1));
  if (append.length) sh.getRange(last + 1, 1, append.length, width).setValues(append);
  return rows.length;
}

/** Flyttar rader vars nyckel (kolumn A, ISO-datum/tid) är äldre än cutoff till arkivbladet. */
function archiveSheetRows_(name, cutoffIso) {
  var sh = sheet_('import', name);
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var width = SHEETS_[name].length;
  var values = sh.getRange(2, 1, last - 1, width).getValues();
  var old = [], keep = [];
  values.forEach(function (r) {
    r[0] = sheetKey_(r[0]);
    (r[0] < cutoffIso ? old : keep).push(r);
  });
  if (!old.length) return 0;
  var ar = sheet_('archive', name);
  ar.getRange(ar.getLastRow() + 1, 1, old.length, width).setValues(old);
  sh.getRange(2, 1, last - 1, width).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, width).setValues(keep);
  return old.length;
}

function logJob_(job, status, message) {
  try {
    var sh = sheet_('import', 'logg');
    sh.appendRow([new Date(), job, status, String(message || '').slice(0, 500)]);
    var extra = sh.getLastRow() - 1001;
    if (extra > 0) sh.deleteRows(2, extra);
  } catch (err) {
    console.error('Kunde inte logga: ' + err.message);
  }
}

/* ---------- Jobb som är tysta när allt fungerar ----------
 *
 * Tidstriggerns jobb loggar bara när de har gjort något. Då låg ett fel kvar som "senaste försöket" fast jobbet hade lyckats
 * många gånger sedan dess (Niklas 2026-12-31). Script Property JOBB_FEL_<jobb>: { t: första felet, nat, msg, loggat }.
 *  - Ett nätfel går oftast över av sig självt och loggas först när det har varat i en kvart.
 *  - Andra fel loggas direkt. Samma fel loggas igen först efter sex timmar.
 *  - När jobbet lyckas igen skrivs EN rad, "Fungerar igen", och bara om felet hann loggas.
 */
var JOBB_NATFEL_ = /Address unavailable|Adressen ej tillgänglig|DNS|time(d )?.?out|tidsgräns|svarade (403|429|5\d\d)|\(5\d\d\)$/i;
var JOBB_TALAMOD_MS_ = 15 * 60000, JOBB_IGEN_MS_ = 6 * 3600000;

function jobbFel_(jobb, err, inledning) {
  var props = PropertiesService.getScriptProperties(), nyckel = 'JOBB_FEL_' + jobb, nu = Date.now(), msg = String(err.message || err).slice(0, 300);
  var nat = JOBB_NATFEL_.test(msg), rad = JSON.parse(props.getProperty(nyckel) || 'null');
  if (rad && !rad.nat && nat) return;   // ett kvarstående fel ska inte bytas mot ett nätfel som går över
  if (!rad || rad.nat !== nat || !nat && rad.msg !== msg) rad = { t: nu, nat: nat, msg: msg, loggat: 0 };
  if ((!nat || nu - rad.t >= JOBB_TALAMOD_MS_) && nu - rad.loggat >= JOBB_IGEN_MS_) {
    logJob_(jobb, 'FEL', (inledning || '') + msg);
    rad.loggat = nu;
  }
  props.setProperty(nyckel, JSON.stringify(rad));
}

/** Jobbet gick bra. allt = false när körningen bara visar att nätet fungerar, då står andra fel kvar. tyst = jobbet har själv loggat OK. */
function jobbBra_(jobb, allt, tyst) {
  var props = PropertiesService.getScriptProperties(), nyckel = 'JOBB_FEL_' + jobb, text = props.getProperty(nyckel);
  if (!text) return;
  var rad = JSON.parse(text);
  if (!allt && !rad.nat) return;
  props.deleteProperty(nyckel);
  if (rad.loggat && !tyst) logJob_(jobb, 'OK', 'Fungerar igen');
}

/* ---------- JSON-partitioner i Drive ----------
 *
 * Data delas i små filer ("partitioner") så att varje uppdatering bara skriver det som ändrats:
 *   data/hourly/2026-12-16.json   timdata för en dag (24 rader)
 *   data/daily/2026-12.json       dagsdata för en månad (~31 rader)
 *   data/qprices/2026-12-16.json  Tibbers kvartspriser för en dag (sparas för kostnadsberäkning i efterhand)
 *   data/prices.json, data/now.json
 *   data/index.json               { parts: { "hourly/2026-12-16": "<version>", ... } }
 *   data/arkiv/...                samma struktur för arkiverade partitioner
 * En partition skrivs bara om dess innehåll faktiskt ändrats, och då får den en ny version.
 * Klienten skickar vilka versioner den har och får bara tillbaka ändrade partitioner.
 */

var PART_KEY_RE_ = /^(hourly\/\d{4}-\d{2}-\d{2}|daily\/\d{4}-\d{2}|qprices\/\d{4}-\d{2}-\d{2}|prices|now)$/;

/* Drive-id:n cachas så att en mapp eller fil inte behöver letas upp på namn varje gång. */
var ID_TTL_ = 21600;

function dataFolder_(path) {
  var ck = 'id:dir:' + (path || '');
  var cache = CacheService.getScriptCache();
  var id = cache.get(ck);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { cache.remove(ck); } }
  var folder = childFolder_(DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true)), 'data');
  String(path || '').split('/').filter(String).forEach(function (p) { folder = childFolder_(folder, p); });
  cache.put(ck, folder.getId(), ID_TTL_);
  return folder;
}

/**
 * Läser en JSON-fil. Drive kan svara med en tom fil precis efter att den skrivits (hände 2026-12-26), så då läses den igen.
 * Är den fortfarande tom blir det ett fel, aldrig {}: annars skulle nästa sparning skriva över allt som fanns i filen.
 */
function driveJson_(file) {
  if (!file) return {};
  for (var i = 0; i < 4; i++) {
    if (i) Utilities.sleep(500 * i);
    var text = file.getBlob().getDataAsString('UTF-8');
    if (text.trim()) return JSON.parse(text);
  }
  throw httpError_(503, 'Google Drive svarade inte som det skulle, försök igen');
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** Hittar partitionens fil (via cachat id, annars på namn). create=true skapar mappen om den saknas. */
function partFile_(f) {
  var ck = 'id:' + f.cacheKey, cache = CacheService.getScriptCache();
  var id = cache.get(ck);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) { cache.remove(ck); } }
  var it = dataFolder_(f.dir).getFilesByName(f.name);
  if (!it.hasNext()) return null;
  var file = it.next();
  cache.put(ck, file.getId(), ID_TTL_);
  return file;
}

function splitKey_(key, archived) {
  if (!PART_KEY_RE_.test(key) && key !== 'index' && key !== 'arkiv-index') throw httpError_(400, 'Ogiltig partition');
  var parts = key.split('/');
  var name = parts.pop() + '.json';
  var dir = (archived ? 'arkiv/' : '') + parts.join('/');
  return { dir: dir, name: name, cacheKey: 'json:' + dir + '/' + name };
}

/* ---------- Förhämtning ----------
 * Feeden och webbens synk läser många cachenycklar i samma anrop, och samma partition flera gånger. Inom medForhamtat_ hämtas
 * nycklarna med ett enda getAll och texterna delas. Texterna, inte objekten: läsarna får ändra i det de får tillbaka.
 * Gäller bara det som läses. Det som skrivs under tiden går igenom writePart_, som uppdaterar den delade texten.
 */
var FORHAMTAT_ = null;

function medForhamtat_(nycklar, fn) {
  if (FORHAMTAT_) return fn();
  var unika = nycklar.filter(function (k, i) { return nycklar.indexOf(k) === i; });
  FORHAMTAT_ = {};
  try {
    // En nyckel som saknas i svaret blir null: då vet läsaren det utan att fråga igen.
    var svar = unika.length ? CacheService.getScriptCache().getAll(unika) : {};
    unika.forEach(function (k) { FORHAMTAT_[k] = svar[k] === undefined ? null : svar[k]; });   // en tom text är ett svar
    return fn();
  } finally { FORHAMTAT_ = null; }
}

/** Texten i CacheService, ur det förhämtade när nyckeln finns där. */
function cacheText_(nyckel) {
  if (FORHAMTAT_ && FORHAMTAT_[nyckel] !== undefined) return FORHAMTAT_[nyckel];
  return CacheService.getScriptCache().get(nyckel);
}

function delaText_(nyckel, text) { if (FORHAMTAT_) FORHAMTAT_[nyckel] = text; }

/** Partitionernas cachenycklar, för medForhamtat_. */
function partNycklar_(keys) { return keys.map(function (k) { return splitKey_(k).cacheKey; }); }

/** Läser en partition som vanliga objekt (kolumnformatet avkodas). */
function readPart_(key, archived) {
  return decodePart_(readPartRaw_(key, archived));
}

/** Läser en partition precis som den är sparad (kolumnformat), för att skicka vidare till webbappen. */
function readPartRaw_(key, archived) {
  var f = splitKey_(key, archived);
  var hit = cacheText_(f.cacheKey);
  if (hit) return JSON.parse(hit);
  var file = partFile_(f);
  if (!file) return null;
  var text = file.getBlob().getDataAsString('UTF-8');
  if (text.length < 95000) CacheService.getScriptCache().put(f.cacheKey, text, 21600);
  delaText_(f.cacheKey, text);
  return JSON.parse(text);
}

function writePart_(key, obj, archived) {
  var f = splitKey_(key, archived);
  var text = JSON.stringify(encodePart_(obj));
  var cache = CacheService.getScriptCache();
  var file = partFile_(f);
  if (file) file.setContent(text);
  else cache.put('id:' + f.cacheKey, dataFolder_(f.dir).createFile(f.name, text, 'application/json').getId(), ID_TTL_);
  if (text.length < 95000) cache.put(f.cacheKey, text, 21600); else cache.remove(f.cacheKey);
  delaText_(f.cacheKey, text);
}

function deletePart_(key, archived) {
  var f = splitKey_(key, archived);
  var it = dataFolder_(f.dir).getFilesByName(f.name);
  while (it.hasNext()) it.next().setTrashed(true);
  CacheService.getScriptCache().removeAll([f.cacheKey, 'id:' + f.cacheKey]);
  delaText_(f.cacheKey, null);
}

/**
 * Slår ihop inkommande rader med partitionens rader (på `rowKey`) och skriver BARA om något ändrats.
 * Returnerar true om partitionen ändrades.
 */
function upsertPart_(key, incoming, rowKey, index) {
  var existing = readPart_(key) || { key: key, rows: [] };
  return setPart_(key, { rows: mergeRows_(existing.rows, incoming, rowKey) }, index);
}

/** Skriver en partition om innehållet skiljer sig och uppdaterar index (index skrivs av anroparen). */
function setPart_(key, content, index) {
  var existing = readPart_(key);
  if (existing) {
    var a = Object.assign({}, existing); delete a.version; delete a.key;
    if (JSON.stringify(encodePart_(a)) === JSON.stringify(encodePart_(content))) return false;
  }
  var version = new Date().toISOString();
  writePart_(key, Object.assign({ key: key, version: version }, content));
  index.parts[key] = version;
  index.dirty = true;
  return true;
}

function readIndex_(archived) {
  var idx = readPart_(archived ? 'arkiv-index' : 'index') || { parts: {} };
  idx.dirty = false;
  return idx;
}

function saveIndex_(index, archived) {
  if (!index.dirty) return;
  delete index.dirty;
  index.version = new Date().toISOString();
  writePart_(archived ? 'arkiv-index' : 'index', index);
}

/** Slår ihop rader på nyckel, nya värden vinner, sorterat stigande. */
function mergeRows_(existing, incoming, key) {
  var map = {};
  (existing || []).forEach(function (r) { map[r[key]] = r; });
  (incoming || []).forEach(function (r) { map[r[key]] = Object.assign({}, map[r[key]] || {}, r); });
  return Object.keys(map).sort().map(function (k) { return map[k]; });
}

/* ---------- Läget just nu ----------
 * Ändras var 5:e minut och behövs bara som senaste värde, så det sparas i cache + Script Properties
 * i stället för som Drive-fil (sparar en Drive-skrivning per körning).
 */
function readNow_() {
  var raw = cacheText_('now') || PropertiesService.getScriptProperties().getProperty('NOW_JSON');
  return raw ? JSON.parse(raw) : null;
}

function writeNow_(obj) {
  var text = JSON.stringify(obj);
  CacheService.getScriptCache().put('now', text, 21600);
  delaText_('now', text);
  if (text.length < 8000) PropertiesService.getScriptProperties().setProperty('NOW_JSON', text);
}

/* ---------- Kolumnformat ----------
 * Listor av objekt sparas som { "$c": [fältnamn], "$r": [[värden], ...] } så att fältnamnen
 * står en gång per fil i stället för på varje rad (ca 40 % mindre filer och svar).
 * Kolumnerna sorteras så att samma innehåll alltid ger samma text. Saknade fält blir null, kolumner som bara
 * innehåller null tas bort och null-värden utelämnas vid avkodning. Filer i det gamla formatet läses som de är.
 */
function encodePart_(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  var out = {};
  Object.keys(obj).forEach(function (k) {
    var v = obj[k];
    var rowsOfObjects = Array.isArray(v) && v.length && v.every(function (r) {
      return r && typeof r === 'object' && !Array.isArray(r);
    });
    if (!rowsOfObjects) { out[k] = v; return; }
    var seen = {};
    v.forEach(function (r) { Object.keys(r).forEach(function (c) { if (r[c] !== null && r[c] !== undefined) seen[c] = true; }); });
    var cols = Object.keys(seen).sort();
    out[k] = { $c: cols, $r: v.map(function (r) {
      return cols.map(function (c) { return r[c] === undefined ? null : r[c]; });
    }) };
  });
  return out;
}

function decodePart_(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  var out = {};
  Object.keys(obj).forEach(function (k) {
    var v = obj[k];
    if (!v || !Array.isArray(v.$c) || !Array.isArray(v.$r)) { out[k] = v; return; }
    out[k] = v.$r.map(function (vals) {
      var r = {};
      v.$c.forEach(function (c, i) { if (vals[i] !== null && vals[i] !== undefined) r[c] = vals[i]; });
      return r;
    });
  });
  return out;
}

// ===== Tibber.js =====
/**
 * Tibber-klient. Skickar ENDAST GraphQL-queries. Mutationer och subscriptions avvisas
 * innan något skickas, så klienten kan inte ändra något i Tibber.
 */
var TIBBER_URL_ = 'https://api.tibber.com/v1-beta/gql';

/** quiet: förväntade GraphQL-fel (t.ex. ingen försäljning) räknas inte som att Tibber är nere. */
function tibberQuery_(query, variables, quiet) {
  if (/\bmutation\b/i.test(query) || /^\s*subscription\b/i.test(query)) {
    throw httpError_(500, 'Endast läsande Tibber-queries är tillåtna');
  }
  var json = fetchJson_(TIBBER_URL_, {
    method: 'post',
    contentType: 'application/json',
    graphql: true,
    headers: { Authorization: 'Bearer ' + prop_('TIBBER_TOKEN', true) },
    payload: JSON.stringify({ query: query, variables: variables || {} })
  }, 'Tibber');
  if (json.errors && json.errors.length) {
    var msg = json.errors.map(function (e) { return e.message; }).join('; ');
    var codes = json.errors.map(function (e) { return (e.extensions && e.extensions.code) || ''; }).join(' ');
    var kind = /UNAUTH|FORBIDDEN/i.test(codes) || /token|unauthori[sz]ed/i.test(msg) ? 'auth'
      : /RATE|THROTTL/i.test(codes) || /too many/i.test(msg) ? 'rate_limited' : 'bad_response';
    var err = sourceError_('Tibber', kind, msg.slice(0, 200));
    throw quiet && kind === 'bad_response' ? err : markFailure_(err);
  }
  return json.data;
}

function tibberHomeId_() {
  var configured = prop_('TIBBER_HOME_ID');
  if (configured) return configured;
  return cached_('tibber:homeId', 21600, function () {
    var homes = tibberQuery_('{ viewer { homes { id } } }').viewer.homes;
    if (!homes || !homes.length) throw httpError_(502, 'Tibber: inga hem hittades');
    return homes[0].id;
  });
}

var TIBBER_PRICE_FIELDS_ = '{ total energy tax startsAt level currency }';

/** Priser för idag och imorgon. Försöker kvartspriser först, faller tillbaka på standard. */
function tibberPrices_() {
  return cached_('tibber:prices', 300, function () {
    var body = '{ current ' + TIBBER_PRICE_FIELDS_ + ' today ' + TIBBER_PRICE_FIELDS_ +
      ' tomorrow ' + TIBBER_PRICE_FIELDS_ + ' }';
    var q = function (priceInfoCall) {
      return 'query($id: ID!) { viewer { home(id: $id) { currentSubscription { ' +
        priceInfoCall + ' ' + body + ' } } } }';
    };
    var data;
    try {
      data = tibberQuery_(q('priceInfo(resolution: QUARTER_HOURLY)'), { id: tibberHomeId_() }, true);
    } catch (err) {
      if (err.code !== 'bad_response') throw err; // bara om kvartspriser inte stöds
      data = tibberQuery_(q('priceInfo'), { id: tibberHomeId_() });
    }
    var sub = data.viewer.home.currentSubscription;
    if (!sub || !sub.priceInfo) throw httpError_(502, 'Tibber: inget aktivt elavtal');
    var info = sub.priceInfo;
    return { current: info.current, today: info.today || [], tomorrow: info.tomorrow || [] };
  });
}

/** Förbrukning (och ev. såld el) per HOURLY/DAILY/MONTHLY, de senaste `last` perioderna. */
function tibberEnergy_(resolution, last) {
  var allowed = ['HOURLY', 'DAILY', 'MONTHLY'];
  if (allowed.indexOf(resolution) === -1) throw httpError_(400, 'Ogiltig upplösning');
  last = Math.max(1, Math.min(Number(last) || 1, 744));
  return cached_('tibber:energy:' + resolution + ':' + last, 1800, function () {
    var id = tibberHomeId_();
    var cons = tibberQuery_(
      'query($id: ID!, $last: Int!) { viewer { home(id: $id) { consumption(resolution: ' + resolution +
      ', last: $last, filterEmptyNodes: true) { nodes { from to consumption cost unitPrice } } } } }',
      { id: id, last: last }
    ).viewer.home.consumption;
    var prod = { nodes: [] };
    try {
      prod = tibberQuery_(
        'query($id: ID!, $last: Int!) { viewer { home(id: $id) { production(resolution: ' + resolution +
        ', last: $last, filterEmptyNodes: true) { nodes { from to production profit } } } } }',
        { id: id, last: last }, true
      ).viewer.home.production || prod;
    } catch (err) {
      if (err.code === 'auth' || err.code === 'rate_limited' || err.code === 'unavailable') throw err;
      /* annars: ingen försäljning via Tibber */
    }
    return { consumption: (cons && cons.nodes) || [], production: prod.nodes || [] };
  });
}

// ===== Vrm.js =====
/**
 * Victron VRM-klient. ENDAST GET, och bara mot sökvägar i VRM_ALLOWED_PATHS_.
 * Det finns ingen kod här som kan skicka POST/PUT/PATCH/DELETE till VRM,
 * så växelriktare, laddare och batteri kan inte styras härifrån.
 */
var VRM_BASE_ = 'https://vrmapi.victronenergy.com/v2';
var VRM_ALLOWED_PATHS_ = [
  /^\/installations\/\d+\/diagnostics$/,
  /^\/installations\/\d+\/system-overview$/,
  /^\/installations\/\d+\/stats$/
];

function vrmGet_(path, query) {
  var allowed = VRM_ALLOWED_PATHS_.some(function (re) { return re.test(path); });
  if (!allowed) throw httpError_(500, 'VRM-sökväg inte tillåten');
  // En lista blir samma namn flera gånger (attributeCodes[]=IV1&attributeCodes[]=IF1)
  var qs = Object.keys(query || {}).map(function (k) {
    return [].concat(query[k]).map(function (v) { return encodeURIComponent(k) + '=' + encodeURIComponent(v); }).join('&');
  }).join('&');
  return fetchJson_(VRM_BASE_ + path + (qs ? '?' + qs : ''), {
    method: 'get',
    headers: { 'x-authorization': 'Token ' + prop_('VRM_TOKEN', true) }
  }, 'VRM');
}

function vrmSite_() {
  var id = prop_('VRM_INSTALLATION_ID', true);
  if (!/^\d+$/.test(id)) throw httpError_(500, 'VRM_INSTALLATION_ID ska vara siffror');
  return id;
}

function vrmDiagnostics_() {
  return cached_('vrm:diag', 60, function () {
    var json = vrmGet_('/installations/' + vrmSite_() + '/diagnostics', { count: 1000 });
    return (json.records || []).map(function (r) {
      return {
        code: r.code, description: r.description, device: r.Device,
        service: r.dbusServiceType, path: r.dbusPath,
        raw: r.rawValue, value: r.formattedValue, ts: Number(r.timestamp) || null
      };
    });
  });
}

/** Läget just nu, plockat från systemets D-Bus-värden (watt och procent). */
function vrmNow_() {
  var recs = vrmDiagnostics_();
  var sys = function (path) {
    var r = recs.filter(function (x) { return x.service === 'system' && x.path === path; })[0];
    return r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? Number(r.raw) : null;
  };
  var sum = function (paths) {
    var vals = paths.map(sys).filter(function (v) { return v !== null; });
    return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
  };
  var latestTs = recs.reduce(function (m, r) { return r.ts && r.ts > m ? r.ts : m; }, 0);
  var phases = ['L1', 'L2', 'L3'];
  var acPv = sum(phases.map(function (l) { return '/Ac/PvOnGrid/' + l + '/Power'; })
    .concat(phases.map(function (l) { return '/Ac/PvOnOutput/' + l + '/Power'; })));
  var dcPv = sys('/Dc/Pv/Power');
  var pv = (acPv === null && dcPv === null) ? null : (acPv || 0) + (dcPv || 0);
  return {
    batterySoc: sys('/Dc/Battery/Soc'),
    batteryPower: sys('/Dc/Battery/Power'),
    pvPower: pv,
    gridPower: sum(phases.map(function (l) { return '/Ac/Grid/' + l + '/Power'; })),
    consumptionPower: sum(phases.map(function (l) { return '/Ac/Consumption/' + l + '/Power'; })),
    dcLoadPower: sys('/Dc/System/Power'), // DC-förbrukare (kräver DC-system/DC-mätare i Victron), annars null
    dataAt: latestTs ? new Date(latestTs * 1000).toISOString() : null, // när anläggningen senast rapporterade
    updatedAt: new Date().toISOString()
  };
}

/**
 * Sidan Solceller (Niklas 2027-01-01): läget just nu för varje enhet i anläggningen. Bara läsning. Diagnostiken är cachad en minut
 * och delas med nu-läget, så sidan kostar högst ett VRM-anrop i minuten hur många som än tittar.
 * Värden som anläggningen inte rapporterar blir null. Bara mätvärden och modellnamn: inga id, serienummer eller namn på installationen.
 */
function apiSolNu_() {
  var recs = vrmDiagnostics_();
  var ta = function (service, paths) {
    for (var i = 0; i < paths.length; i++) {
      for (var j = 0; j < recs.length; j++) {
        var r = recs[j];
        if (r.service === service && r.path === paths[i] && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw))) return roundTo_(Number(r.raw), 2);
      }
    }
    return null;
  };
  // Reserv för värden vars D-Bus-sökväg skiljer sig mellan firmware: VRM:s egen kod (samma koder som feeden använder)
  var kod = function (c) {
    var r = recs.filter(function (x) { return x.code === c; })[0];
    return r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? roundTo_(Number(r.raw), 2) : null;
  };
  var forst = function (a, b) { return a === null ? b : a; };
  var modell = vrmModeller_();
  return {
    vrm: vrmNow_(),
    idag: vrmIdag_(),
    genW: ta('system', ['/Ac/Genset/L1/Power']),
    vaxel: {
      modell: modell.vaxel, lage: forst(ta('vebus', ['/State']), kod('S')), dcW: ta('vebus', ['/Dc/0/Power']),
      inV: forst(ta('vebus', ['/Ac/ActiveIn/L1/V']), kod('IV1')), inA: forst(ta('vebus', ['/Ac/ActiveIn/L1/I']), kod('II1')), inHz: forst(ta('vebus', ['/Ac/ActiveIn/L1/F']), kod('IF1')),
      utV: forst(ta('vebus', ['/Ac/Out/L1/V']), kod('OV1')), utA: forst(ta('vebus', ['/Ac/Out/L1/I']), kod('OI1')), utW: ta('vebus', ['/Ac/Out/L1/P'])
    },
    laddare: {
      modell: modell.laddare, lage: forst(ta('solarcharger', ['/State']), kod('ScS')), w: forst(ta('solarcharger', ['/Yield/Power']), kod('PVP')),
      pvV: forst(ta('solarcharger', ['/Pv/V', '/Pv/0/V']), kod('PVV')), ut: forst(ta('solarcharger', ['/Dc/0/Current']), kod('ScI')),
      idagKwh: forst(ta('solarcharger', ['/History/Daily/0/Yield']), kod('YT')), toppW: forst(ta('solarcharger', ['/History/Daily/0/MaxPower']), kod('MCPT')),
      igarKwh: forst(ta('solarcharger', ['/History/Daily/1/Yield']), kod('YY')), fel: forst(ta('solarcharger', ['/ErrorCode']), kod('ScERR'))
    },
    batteri: {
      modell: modell.matare,
      v: forst(ta('system', ['/Dc/Battery/Voltage']), kod('V')), a: forst(ta('system', ['/Dc/Battery/Current']), kod('I')),
      kvarS: forst(ta('system', ['/Dc/Battery/TimeToGo']), ta('battery', ['/TimeToGo'])), temp: vrmBatTemp_(recs)
    }
  };
}

/**
 * Temperaturen vid batteriet, från den enhet som rapporterar en. Solcellsladdaren får sin från en Smart Battery Sense på batteriet
 * (Niklas 2027-01-01). Laddarens egen innertemperatur räknas inte. null om ingen skickar någon till VRM.
 */
function vrmBatTemp_(recs) {
  var tal = function (r) {
    var v = r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? Number(r.raw) : null;
    return v !== null && v > -40 && v < 80 ? roundTo_(v, 1) : null;
  };
  var vagar = [['system', '/Dc/Battery/Temperature'], ['battery', '/Dc/0/Temperature'], ['solarcharger', '/Dc/0/Temperature'], ['vebus', '/Dc/0/Temperature']];
  for (var i = 0; i < vagar.length; i++) {
    var v = tal(recs.filter(function (r) { return r.service === vagar[i][0] && r.path === vagar[i][1]; })[0]);
    if (v !== null) return v;
  }
  return tal(recs.filter(function (r) { return r.service === 'solarcharger' && /batter\w*[ _]temp/i.test(String(r.description)) && tal(r) !== null; })[0]);
}

/** Modellnamnen på växelriktaren, solcellsladdaren och batterimätaren. Ändras nästan aldrig, så de sparas i sex timmar. Går det inte blir de null. */
function vrmModeller_() {
  var cache = CacheService.getScriptCache(), nyckel = 'vrm:modeller', sparat = cache.get(nyckel);
  if (sparat) return JSON.parse(sparat);
  var ut = { vaxel: null, laddare: null, matare: null }, tid = 21600;
  try {
    var json = vrmGet_('/installations/' + vrmSite_() + '/system-overview', {});
    ((json.records || {}).devices || json.devices || []).forEach(function (d) {
      var namn = String(d.productName || '').slice(0, 60);
      if (!ut.matare && /shunt|bmv/i.test(namn)) ut.matare = namn;
      if (!ut.vaxel && /multi|quattro|phoenix|easysolar/i.test(namn)) ut.vaxel = namn;
      if (!ut.laddare && /mppt/i.test(namn)) ut.laddare = namn;
    });
  } catch (err) { tid = 3600; }
  cache.put(nyckel, JSON.stringify(ut), tid);
  return ut;
}

/** För felsökning: lista vilka värden din anläggning rapporterar (bara läsning). */
function vrmCodes_() {
  return vrmDiagnostics_().map(function (r) {
    return { device: r.device, service: r.service, path: r.path, description: r.description, value: r.value };
  });
}

/**
 * Energiflöden i kWh. VRM-koder:
 *  Pc sol->hus, Pb sol->batteri, Pg sol->nät, Gc nät->hus, Gb nät->batteri, Bc batteri->hus, Bg batteri->nät
 */
var VRM_FLOW_CODES_ = ['Pc', 'Pb', 'Pg', 'Gc', 'Gb', 'Bc', 'Bg'];

/** Hämtar kWh-statistik och summerar per nyckel (dag eller timme i svensk tid). */
function vrmKwhBuckets_(interval, start, end, keyFormat) {
  var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
    type: 'kwh', interval: interval, start: start, end: end
  });
  var rec = json.records || {};
  var buckets = {};
  VRM_FLOW_CODES_.forEach(function (code) {
    if (!Array.isArray(rec[code])) return;
    rec[code].forEach(function (pt) {
      var key = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', keyFormat);
      buckets[key] = buckets[key] || {};
      buckets[key][code] = (buckets[key][code] || 0) + Number(pt[1] || 0);
    });
  });
  return buckets;
}

function vrmFlowRow_(d) {
  var g = function (k) { return d[k] || 0; };
  return {
    solar: g('Pc') + g('Pb') + g('Pg'),
    solarToHouse: g('Pc'),
    solarToBattery: g('Pb'),
    solarToGrid: g('Pg'),
    gridToHouse: g('Gc'),
    gridToBattery: g('Gb'),
    batteryToHouse: g('Bc'),
    batteryToGrid: g('Bg'),
    house: g('Pc') + g('Gc') + g('Bc')
  };
}

/** Energiflöden i kWh per dag, de senaste `days` dagarna. */
function vrmDailyRange_(days) {
  days = Math.max(1, Math.min(Number(days) || 30, 400));
  return cached_('vrm:daily:' + days, 1800, function () {
    var end = Math.floor(Date.now() / 1000);
    var byDay = vrmKwhBuckets_('days', end - days * 86400, end, 'yyyy-MM-dd');
    return Object.keys(byDay).sort().map(function (day) {
      return Object.assign({ date: day }, vrmFlowRow_(byDay[day]));
    });
  });
}

/**
 * Energiflöden i kWh per timme, de senaste `hours` timmarna, plus batteriets laddnivå (medel/min/max %).
 * `from` har samma format som Tibbers (2026-12-16T13:00:00.000+01:00) så raderna kan slås ihop.
 */
function vrmHourlyRange_(hours) {
  hours = Math.max(1, Math.min(Number(hours) || 48, 744));
  return cached_('vrm:hourly:' + hours, 900, function () {
    var end = Math.floor(Date.now() / 1000);
    return vrmTimmar_(end - hours * 3600, end);
  });
}

/** Raderna per timme mellan två tider (sekunder). */
function vrmTimmar_(start, end) {
  var fmt = "yyyy-MM-dd'T'HH:00:00.000XXX";
  var byHour = vrmKwhBuckets_('hours', start, end, fmt);
  var soc = {};
  try {
    var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
      type: 'custom', 'attributeCodes[]': 'bs', interval: 'hours', start: start, end: end
    });
    ((json.records || {}).bs || []).forEach(function (pt) {
      var key = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', fmt);
      soc[key] = { avg: num_(pt[1]), min: num_(pt[2]), max: num_(pt[3]) };
    });
  } catch (err) {
    if (err.code === 'auth' || err.code === 'rate_limited') throw err;
    /* annars: anläggningen rapporterar ingen SOC-statistik */
  }
  var keys = Object.keys(byHour).concat(Object.keys(soc)).filter(function (k, i, a) { return a.indexOf(k) === i; });
  return keys.sort().map(function (from) {
    var row = Object.assign({ from: from }, vrmFlowRow_(byHour[from] || {}));
    if (soc[from]) { row.socAvg = soc[from].avg; row.socMin = soc[from].min; row.socMax = soc[from].max; }
    return row;
  });
}

/**
 * Rutorna på sidan Solceller (Niklas 2027-01-01): dagens timmar och VRM:s prognos för sol och förbrukning. Bara läsning.
 * Timmarna sparas i fem minuter och prognosen i en timme. Saknas prognosen visas dagen utan den.
 */
function apiSolDag_() {
  var tz = 'Europe/Stockholm', nu = new Date(), dag = Utilities.formatDate(nu, tz, 'yyyy-MM-dd');
  var natt = Math.floor(new Date(dag + 'T00:00:00' + Utilities.formatDate(nu, tz, 'XXX')).getTime() / 1000);
  var timmar = vrmDagensTimmar_(dag, natt);
  return { dag: dag, at: timmar.at, rader: timmar.rader, prognos: vrmPrognos_(dag, natt) };
}

function vrmDagensTimmar_(dag, natt) {
  return cached_('vrm:soldag:' + dag, 300, function () {
    return { at: new Date().toISOString(), rader: vrmTimmar_(natt, Math.floor(Date.now() / 1000)).filter(function (r) { return r.from.slice(0, 10) === dag; }) };
  });
}

/** Dagens summor hittills i kWh. Den sparade dagsstatistiken får dagens rad först när importen har gått. null om VRM inte svarar. */
function vrmIdag_() {
  try {
    var nu = new Date(), dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd');
    var natt = Math.floor(new Date(dag + 'T00:00:00' + Utilities.formatDate(nu, 'Europe/Stockholm', 'XXX')).getTime() / 1000);
    var rader = vrmDagensTimmar_(dag, natt).rader, ut = { date: dag };
    if (!rader.length) return null;
    ['solar', 'solarToHouse', 'solarToBattery', 'gridToHouse', 'gridToBattery', 'batteryToHouse'].forEach(function (k) {
      ut[k] = num_(rader.reduce(function (a, r) { return a + (r[k] || 0); }, 0));
    });
    return ut;
  } catch (err) { return null; }
}

/** VRM:s prognos för dygnet i kWh per timme: { sol: [24], last: [24] }. VRM svarar i Wh. */
function vrmPrognos_(dag, natt) {
  var cache = CacheService.getScriptCache(), nyckel = 'vrm:prognos:' + dag, sparat = cache.get(nyckel);
  if (sparat) return JSON.parse(sparat);
  var ut = null, tid = 3600;
  try {
    var rec = vrmGet_('/installations/' + vrmSite_() + '/stats', { type: 'forecast', interval: 'hours', start: natt, end: natt + 86399 }).records || {};
    var serie = function (namn) {
      if (!Array.isArray(rec[namn]) || !rec[namn].length) return null;
      var l = [];
      for (var i = 0; i < 24; i++) l.push(0);
      rec[namn].forEach(function (pt) {
        var d = new Date(pt[0]);
        if (Utilities.formatDate(d, 'Europe/Stockholm', 'yyyy-MM-dd') === dag) l[Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H'))] += (Number(pt[1]) || 0) / 1000;
      });
      return l.map(num_);
    };
    ut = { sol: serie('solar_yield_forecast'), last: serie('vrm_consumption_fc') };
  } catch (err) { tid = 900; }
  cache.put(nyckel, JSON.stringify(ut), tid);
  return ut;
}

/**
 * DC-förbrukning (Niklas 2026-12-19): VRM:s kWh-statistik saknar DC-laster, så effekten /Dc/System/Power
 * integreras var 5:e minut (refreshNow_) till Wh per dag. Vid dygnsskifte skrivs gårdagen till arket vrm_dc_dag.
 * Returnerar dagens kWh hittills, eller null om anläggningen inte rapporterar DC-last.
 */
function vrmDcSample_(vrm) {
  if (!vrm || vrm.dcLoadPower === null || vrm.dcLoadPower === undefined) return null;
  var props = PropertiesService.getScriptProperties();
  var st;
  try { st = JSON.parse(props.getProperty('VRM_DC') || 'null'); } catch (e) { st = null; }
  st = st || { date: null, last: 0, wh: 0, maxW: 0 };
  var now = Date.now();
  var today = Utilities.formatDate(new Date(now), 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.date && st.date !== today) {
    upsertSheet_('vrm_dc_dag', [[st.date, Math.round(st.wh) / 1000, Math.round(st.maxW), new Date()]]);
    st = { date: today, last: st.last, wh: 0, maxW: 0 };
  }
  st.date = today;
  var dtMs = st.last ? Math.min(now - st.last, 15 * 60000) : 0; // högst 15 min om ett prov missats
  var w = Math.max(0, Number(vrm.dcLoadPower));
  st.wh += w * dtMs / 3600000;
  st.maxW = Math.max(st.maxW || 0, w);
  st.last = now;
  props.setProperty('VRM_DC', JSON.stringify(st));
  return Math.round(st.wh) / 1000;
}

// ===== Elnat.js =====
/**
 * Elen in från nätet (Niklas 2027-01-01: "varning för när inkommande el från nätet är svajigt eller orimligt lågt").
 * Mäts av växelriktaren där nätet går in i solcellsinstallationen: spänning (VRM-koden IV1) och frekvens (IF1). Bara läsning.
 *
 * Ett prov tas var femte minut, tillsammans med det vanliga nu-läget (refreshNow_ i Import.js). Ett läge börjar först när två prov i rad
 * avviker och släpper när tre prov i rad är bra, så att en enstaka blinkning varken larmar eller stör. Reglerna:
 *   borta    under 50 V                                                                      (allvarligt)
 *   lag      under 210 V, allvarligt under 207 V. Släpper över 212 V
 *   hog      över 250 V, allvarligt över 253 V. Släpper under 248 V
 *   hz       frekvensen utanför 49,5 till 50,5 Hz
 *   svajig   minst 15 V mellan högsta och lägsta på en halvtimme, med minst tre hopp på 8 V eller mer (en enda dipp är två hopp)
 * 207 och 253 V är elkvalitetsreglernas gränser (230 V plus minus 10 procent). Normalt här är 214 till 230 V (mätt i december 2026).
 *
 * REGEL: det här ligger med flit INTE bland hubbens larm (Alerts.js, feedens alerts). De syns hos alla, och elnätet ska bara synas där man valt det.
 * Script Property ELNAT_LAGE: { prov: [[ms, V, Hz]], lage, bra, logg }.
 */
var ELNAT_DAGAR_ = Object.freeze({ 1: '15mins', 7: '15mins', 30: 'hours' });
var ELNAT_GRANS_ = Object.freeze({ borta: 50, lagst: 207, lag: 210, lagSlapp: 212, hogSlapp: 248, hog: 250, hogst: 253, hzLag: 49.5, hzHog: 50.5, svaj: 15, hopp: 8, antal: 3 });
var ELNAT_FONSTER_MS_ = 32 * 60000, ELNAT_LUCKA_MS_ = 20 * 60000, ELNAT_LOGG_ = 20;

/* ---------- Bedömningen (ren räkning, utan anrop) ---------- */

/** Vad ett enskilt prov visar: { typ, niva, v } eller null när det är bra. pagar = typen som redan pågår, den släpper lite senare än den börjar. */
function elnatAvvikelse_(p, pagar) {
  var G = ELNAT_GRANS_, v = p[1], hz = p[2];
  if (v !== null) {
    if (v < G.borta) return { typ: 'borta', niva: 'bad', v: v };
    if (v < (pagar === 'lag' ? G.lagSlapp : G.lag)) return { typ: 'lag', niva: v < G.lagst ? 'bad' : 'warn', v: v };
    if (v > (pagar === 'hog' ? G.hogSlapp : G.hog)) return { typ: 'hog', niva: v > G.hogst ? 'bad' : 'warn', v: v };
  }
  if (hz !== null && hz > 0 && (hz < G.hzLag || hz > G.hzHog)) return { typ: 'hz', niva: 'warn', v: hz };
  return null;
}

/** Svajar spänningen under den senaste halvtimmen? Ger spridningen i volt, annars 0. Prov när nätet är borta räknas inte. */
function elnatSvaj_(prov) {
  var G = ELNAT_GRANS_, sist = prov[prov.length - 1];
  var vs = prov.filter(function (p) { return p[1] !== null && p[1] >= G.borta && sist[0] - p[0] <= ELNAT_FONSTER_MS_; }).map(function (p) { return p[1]; });
  if (vs.length < 4) return 0;
  var hopp = 0, i, bredd = Math.max.apply(null, vs) - Math.min.apply(null, vs);
  for (i = 1; i < vs.length; i++) if (Math.abs(vs[i] - vs[i - 1]) >= G.hopp) hopp++;
  return bredd >= G.svaj && hopp >= G.antal ? bredd : 0;
}

/** Lägger till ett prov [ms, V, Hz] i s och bedömer läget. Ger händelsen { start } eller { slut } när något börjar eller är över, annars null. */
function elnatSteg_(s, p) {
  s.prov = s.prov || []; s.logg = s.logg || [];
  var forra = s.prov[s.prov.length - 1];
  if (forra && p[0] <= forra[0]) return null;   // samma mätning som sist
  s.prov = s.prov.concat([p]).filter(function (x) { return p[0] - x[0] <= ELNAT_FONSTER_MS_; });
  var L = s.lage, nu = elnatAvvikelse_(p, L && L.typ), svaj = nu || L && L.typ !== 'svajig' ? 0 : elnatSvaj_(s.prov);
  if (svaj) nu = { typ: 'svajig', niva: 'warn', v: svaj };
  if (L) {
    if (!nu) {
      s.bra = (s.bra || 0) + 1; L.braFran = L.braFran || p[0];
      if (s.bra < 3) return null;
      var klar = { typ: L.typ, niva: L.niva, varst: L.varst, sedan: L.sedan, slut: L.braFran };
      s.logg = [klar].concat(s.logg).slice(0, ELNAT_LOGG_); s.lage = null; s.bra = 0;
      return { slut: klar };
    }
    s.bra = 0; delete L.braFran;
    if (nu.typ === L.typ) { L.varst = elnatVarst_(L, nu.v); if (nu.niva === 'bad') L.niva = 'bad'; return null; }
    // Ett värre läge tar över (låg spänning som blir ett avbrott), ett lindrigare gör det inte
    if (!(nu.niva === 'bad' && L.niva !== 'bad') && nu.typ !== 'borta') return null;
    L.typ = nu.typ; L.niva = nu.niva; L.varst = nu.v;
    return { start: L };
  }
  if (!nu) return null;
  // Svajet har redan en halvtimme bakom sig. Annars ska provet före också avvika, och ligga nära i tiden
  var fore = forra && p[0] - forra[0] <= ELNAT_LUCKA_MS_ ? elnatAvvikelse_(forra, null) : null;
  if (nu.typ !== 'svajig' && !fore) return null;
  s.bra = 0;
  s.lage = { typ: nu.typ, niva: nu.niva, varst: nu.v, sedan: nu.typ === 'svajig' ? s.prov[0][0] : forra[0] };
  if (fore && fore.typ === nu.typ) s.lage.varst = elnatVarst_(s.lage, fore.v);
  return { start: s.lage };
}

function elnatVarst_(L, v) {
  if (L.typ === 'lag' || L.typ === 'borta') return Math.min(L.varst, v);
  if (L.typ === 'hz') return Math.abs(v - 50) > Math.abs(L.varst - 50) ? v : L.varst;
  return Math.max(L.varst, v);
}

function elnatText_(L) {
  var n = function (x, d) { return String(roundTo_(x, d)).replace('.', ','); };
  return L.typ === 'borta' ? 'Elen från nätet är borta'
    : L.typ === 'lag' ? (L.niva === 'bad' ? 'Mycket låg spänning' : 'Låg spänning') + ', som lägst ' + n(L.varst, 0) + ' V'
    : L.typ === 'hog' ? (L.niva === 'bad' ? 'Mycket hög spänning' : 'Hög spänning') + ', som högst ' + n(L.varst, 0) + ' V'
    : L.typ === 'hz' ? 'Ovanlig frekvens, ' + n(L.varst, 1) + ' Hz'
    : 'Spänningen svajar, ' + n(L.varst, 0) + ' V mellan högst och lägst';
}

/* ---------- Övervakningen ---------- */

function elnatLage_() {
  try { return JSON.parse(prop_('ELNAT_LAGE') || '{}') || {}; } catch (e) { return {}; }
}

/** Växelriktarens senaste mätning ur VRM: [ms, V, Hz] eller null. */
function elnatMatning_() {
  var recs = vrmDiagnostics_(), t = 0, las = function (kod) {
    var r = recs.filter(function (x) { return x.code === kod; })[0];
    if (!r || r.raw === null || r.raw === '' || isNaN(Number(r.raw))) return null;
    t = Math.max(t, (r.ts || 0) * 1000);
    return Number(r.raw);
  };
  var v = las('IV1'), hz = las('IF1');
  return v === null || !t ? null : [t, roundTo_(v, 1), hz === null ? null : roundTo_(hz, 2)];
}

/** Var femte minut, från refreshNow_. Uppgifterna är redan hämtade där, så det blir inga fler anrop till VRM. */
function elnatKolla_() {
  var p = elnatMatning_();
  if (!p) return;
  var s = elnatLage_(), fore = s.prov && s.prov.length ? s.prov[s.prov.length - 1][0] : 0, h = elnatSteg_(s, p);
  if (s.prov[s.prov.length - 1][0] === fore) return;
  PropertiesService.getScriptProperties().setProperty('ELNAT_LAGE', JSON.stringify(s));
  if (h) logJob_('elnät', h.start ? 'OBS' : 'OK', h.start ? elnatText_(h.start) : 'Över: ' + elnatText_(h.slut) + ', från ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut));
}

/** Läget till sidan och launchern. */
function elnatNu_() {
  var s = elnatLage_(), ut = function (L) { return L ? { typ: L.typ, niva: L.niva, text: elnatText_(L), sedan: L.sedan, slut: L.slut || null } : null; };
  var p = s.prov && s.prov.length ? s.prov[s.prov.length - 1] : [null, null, null];
  return { t: p[0], v: p[1], hz: p[2], lage: ut(s.lage), logg: (s.logg || []).map(ut) };
}

/* ---------- Historiken ---------- */

/** VRM:s historik: { v: [[ms, snitt]], hz: [...] }, äldst först. VRM har inga lägsta och högsta värden för de här koderna. */
function elnatHistorik_(start, end, interval) {
  var rec = vrmGet_('/installations/' + vrmSite_() + '/stats', {
    type: 'custom', 'attributeCodes[]': ['IV1', 'IF1'], interval: interval, start: start, end: end
  }).records || {};
  var serie = function (kod, dec) {
    return (Array.isArray(rec[kod]) ? rec[kod] : []).filter(function (p) { return p && p[1] !== null && p[1] !== undefined; })
      .map(function (p) { return [Number(p[0]), roundTo_(Number(p[1]), dec)]; });
  };
  return { v: serie('IV1', 1), hz: serie('IF1', 2) };
}

function elnatSerie_(dagar) {
  return cached_('vrm:elnat2:' + dagar, dagar === 1 ? 600 : 1800, function () {
    var end = Math.floor(Date.now() / 1000), h = elnatHistorik_(end - dagar * 86400, end, ELNAT_DAGAR_[dagar]);
    return { at: new Date().toISOString(), dagar: dagar, v: h.v, hz: h.hz };
  });
}

/** Åtgärden elnat. params: { dagar: 1, 7 eller 30 }. Ger läget nu, senaste händelserna och historiken. */
function apiElnat_(params) {
  var dagar = ELNAT_DAGAR_[Number(params && params.dagar)] ? Number(params.dagar) : 1;
  return Object.assign({ nu: elnatNu_() }, elnatSerie_(dagar));
}

/** Feedens del elnat, bara till den som frågar efter den (kategorin Elnätet i launcherns Dagen, av som förval). */
function feedElnat_() {
  var n = elnatNu_(), serie = [];
  try { serie = elnatSerie_(1).v; } catch (e) { /* läget visas även utan diagram */ }
  var vs = serie.map(function (p) { return p[1]; }).concat(n.v === null ? [] : [n.v]);
  return {
    v: n.v, hz: n.hz, t: n.t, lage: n.lage, forra: n.logg[0] || null,
    lagst: vs.length ? Math.min.apply(null, vs) : null, hogst: vs.length ? Math.max.apply(null, vs) : null, serie: serie
  };
}

// ===== Elvakt.js =====
/**
 * Elen till kaninerna och frysarna (Niklas 2027-01-01): "varna om båda kamerorna är utslagna, då är troligen även frys och alla el till
 * kaninerna utslagna". Löser jordfelsbrytaren ut efter växelriktaren märks det inte i solcellsanläggningen, den går som vanligt. Bara läsning.
 *
 * Kollen följer med varje färsk enhetslista från Smart Life (nedisDevices_), alltså varje minut när brandlarmet är på i någon telefon, annars var
 * femte. Den kostar inga egna anrop till Smart Life. Växelriktarens effekt ut är det andra tecknet och avgör vad varningen säger:
 *   strom     effekten ut har rasat mot det vanliga: troligen jordfelsbrytaren                        (allvarligt, efter 3 minuter)
 *   oklart    effekten går inte att läsa eller säger inget                                            (allvarligt, efter 3 minuter)
 *   natverk   effekten är som vanligt: troligen wifi eller kamerorna själva                           (varning, efter 15 minuter)
 *   hemma     alla andra enheter i Smart Life är också borta: internet eller strömmen hemma           (varning, efter 15 minuter)
 * Varningen släpper när en av kamerorna har svarat i två läsningar. Når hubben inte Smart Life alls blir det inget larm, bara läget okänt.
 *
 * Det vanliga är det låga värdet för varje timme (kompressorerna går av och till) de senaste två dygnen: ELVAKT_TIMMAR_.
 * REGEL: ligger inte bland hubbens larm (Alerts.js), de syns hos alla. Syns i Dagen där man valt det, och som notis hos ägaren (Brand.js, fältet el).
 * Script Property ELVAKT_LAGE: { bort: { kamera: { n, t } }, antal, ater, lage, logg, ut: [ms, W], tim: [[timme, lägsta W]] }.
 */
var ELVAKT_KAMEROR_ = [/gurk/i, /cookie/i];
var ELVAKT_VANTA_MS_ = 3 * 60000, ELVAKT_VANTA_LUGN_MS_ = 15 * 60000, ELVAKT_FORSOK_MS_ = 3600000, ELVAKT_OKANT_MS_ = 3600000;
var ELVAKT_TIMMAR_ = 48, ELVAKT_LOGG_ = 10;

function elvaktLage_() { return brandLas_('ELVAKT_LAGE'); }

/* ---------- Bedömningen (ren räkning, utan anrop) ---------- */

/** Växelriktarens vanliga lägsta effekt ut före tiden t, eller null när det finns för lite att gå på. */
function elvaktVanligt_(s, t) {
  var fore = Math.floor((t - 15 * 60000) / 3600000);
  var w = (s.tim || []).filter(function (x) { return x[0] < fore; }).map(function (x) { return x[1]; }).sort(function (a, b) { return a - b; });
  return w.length < 6 ? null : w[Math.floor(w.length / 4)];
}

/** ut = [ms, W] eller null. hemma = alla andra enheter är också borta. Ger { typ, w, vanligt }. */
function elvaktTyp_(s, ut, hemma, sedan) {
  var v = elvaktVanligt_(s, sedan), w = ut && ut[0] >= sedan ? ut[1] : null, typ = 'oklart';
  if (w !== null && v !== null && v >= 20) typ = w < 0.4 * v ? 'strom' : 'natverk';
  else if (w !== null && v === null) typ = w <= 10 ? 'strom' : w >= 50 ? 'natverk' : 'oklart';
  if (typ !== 'strom' && hemma) typ = 'hemma';
  return { typ: typ, w: w, vanligt: v };
}
function elvaktBad_(typ) { return typ === 'strom' || typ === 'oklart'; }

/** En läsning av kamerorna: [{ id, n, on }]. Ändrar s och ger händelsen { start } eller { slut }, annars null. */
function elvaktSteg_(s, kameror, ut, hemma, nu) {
  var bort = {}, L = s.lage;
  kameror.forEach(function (k) { if (!k.on) bort[k.id] = (s.bort || {})[k.id] || { n: k.n, t: nu }; });
  s.bort = bort;
  if (Object.keys(bort).length < kameror.length) {
    delete s.antal;
    if (!L) return null;
    if (!s.ater) { s.ater = nu; return null; }
    if (nu - s.ater < 50000) return null;
    var klar = { typ: L.typ, sedan: L.sedan, slut: s.ater };
    s.logg = [klar].concat(s.logg || []).slice(0, ELVAKT_LOGG_);
    s.lage = null; delete s.ater;
    return { slut: klar, ok: L.ok || [] };
  }
  delete s.ater;
  var tider = kameror.map(function (k) { return bort[k.id].t; }), sedan = Math.max.apply(null, tider);
  var b = elvaktTyp_(s, ut, hemma, sedan);
  if (!L) {
    s.antal = Math.min(99, (s.antal || 0) + 1);
    if (s.antal < 2 || nu - sedan < (elvaktBad_(b.typ) ? ELVAKT_VANTA_MS_ : ELVAKT_VANTA_LUGN_MS_)) return null;
    delete s.antal;
    s.lage = { typ: b.typ, w: b.w, vanligt: b.vanligt, sedan: sedan, t: nu, ok: [] };
    // Försvann den ena långt tidigare kan den vara trasig, och då säger "båda" mindre
    var forst = Math.min.apply(null, tider);
    if (sedan - forst > 30 * 60000) s.lage.forst = kameror.filter(function (k) { return bort[k.id].t === forst; }).map(function (k) { return { n: k.n, t: forst }; })[0];
    return { start: s.lage };
  }
  if (b.typ === 'oklart' || b.typ === L.typ) return null;   // utan ny kunskap står det gamla kvar
  var varre = b.typ === 'strom';
  L.typ = b.typ; L.w = b.w; L.vanligt = b.vanligt;
  if (!varre) return null;
  L.t = nu; L.ok = [];                                       // nu är det allvar: notisen går ut igen
  return { start: L };
}

function elvaktRubrik_(typ) { return elvaktBad_(typ) ? 'Elen till kaninerna och frysarna kan vara borta' : 'Båda kaninkamerorna är borta'; }
function elvaktText_(L) {
  var w = L.w === null || L.w === undefined ? '' : String(Math.round(L.w)) + ' W', v = L.vanligt ? ', mot omkring ' + Math.round(L.vanligt) + ' W annars' : '';
  var t = L.typ === 'strom' ? 'Båda kamerorna är borta och växelriktaren lämnar bara ' + w + v + '. Jordfelsbrytaren kan ha löst ut. Titta till frysarna och frostvakten.'
    : L.typ === 'natverk' ? 'Växelriktaren lämnar ' + w + ' som vanligt, så det är troligen wifi eller kamerorna själva. Titta till frysarna om de inte kommer tillbaka.'
    : L.typ === 'hemma' ? 'Alla andra enheter i Smart Life är också borta, så det är troligen internet eller strömmen hemma.'
    : 'Båda kamerorna är borta. Det går inte att se på växelriktaren om det är elen, så titta till frysarna och frostvakten.';
  return t + (L.forst ? ' ' + L.forst.n + ' har varit borta sedan ' + fmtTime_(L.forst.t) + '.' : '');
}

/* ---------- Kollen ---------- */

/** Växelriktarens effekt ut ur VRM: [ms, W] eller null. Uppgifterna är sparade en minut (vrmDiagnostics_). */
function elvaktEffekt_() {
  var r = vrmDiagnostics_().filter(function (x) { return x.service === 'vebus' && x.path === '/Ac/Out/L1/P'; })[0];
  return !r || !r.ts || r.raw === null || r.raw === '' || isNaN(Number(r.raw)) ? null : [r.ts * 1000, Math.round(Number(r.raw))];
}

/** Var femte minut, från refreshNow_ (inga fler anrop till VRM): vad som är vanligt, så länge kamerorna är igång. */
function elvaktProv_() {
  var ut = elvaktEffekt_();
  if (!ut) return;
  brandAndra_('ELVAKT_LAGE', function (s) {
    if (s.ut && ut[0] <= s.ut[0]) return;
    s.ut = ut;
    if (s.lage || s.antal) return;
    var h = Math.floor(ut[0] / 3600000), tim = (s.tim || []).filter(function (x) { return x[0] > h - ELVAKT_TIMMAR_; }), sist = tim[tim.length - 1];
    if (sist && sist[0] === h) sist[1] = Math.min(sist[1], ut[1]); else tim.push([h, ut[1]]);
    s.tim = tim;
  });
}

/** Ropas med varje färsk enhetslista. Får aldrig stoppa den som hämtade listan. */
function elvaktKolla_(enheter) {
  try { elvaktKollaNu_(enheter); } catch (e) { console.error('Elvakten: ' + e.message); }
}

function elvaktKollaNu_(enheter) {
  var kam = ELVAKT_KAMEROR_.map(function (re) { return enheter.filter(function (d) { return d.camera && re.test(d.name); })[0]; });
  if (!kam.every(Boolean)) return;
  var nu = Date.now(), s = elvaktLage_(), borta = kam.filter(function (d) { return !d.online; }).length, alla = borta === kam.length;
  CacheService.getScriptCache().put('elvakt:last', String(nu), 21600);
  if (!borta && !s.lage && !s.antal && !Object.keys(s.bort || {}).length) return;   // det vanliga: inget att göra

  var ut = s.ut || null, andra = enheter.filter(function (d) { return kam.indexOf(d) === -1; });
  // Innan det blir ett larm läses effekten färsk. Därefter räcker provet var femte minut.
  if (alla && !s.lage) { try { ut = elvaktEffekt_() || ut; } catch (e) { /* utan VRM blir läget oklart */ } }
  var hemma = andra.length >= 3 && !andra.some(function (d) { return d.online; });
  var kameror = kam.map(function (d) { return { id: d.id, n: d.name, on: d.online }; });
  var h = null;
  s = brandAndra_('ELVAKT_LAGE', function (x) { h = elvaktSteg_(x, kameror, ut, hemma, nu); return x; });
  if (h && h.start) logJob_('elvakt', 'LARM', elvaktRubrik_(h.start.typ) + '. ' + elvaktText_(h.start));
  if (h && h.slut) {
    logJob_('elvakt', 'OK', 'kamerorna svarar igen, borta ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut));
    elvaktSkicka_(h.ok, { typ: 'elover', id: 'elvakt', rubrik: 'Kaninkamerorna är igång igen', namn: 'De var borta från ' + fmtTime_(h.slut.sedan) + ' till ' + fmtTime_(h.slut.slut) + '.', t: nu });
  }
  // Nya försök i en timme till den telefon som inte fått notisen
  var L = s.lage;
  if (!L || nu - L.t > ELVAKT_FORSOK_MS_) return;
  var gick = elvaktSkicka_(null, elvaktNotis_(L), L.ok);
  if (gick.length) brandAndra_('ELVAKT_LAGE', function (x) { if (x.lage && x.lage.t === L.t) x.lage.ok = (x.lage.ok || []).concat(gick); });
}

function elvaktNotis_(L) { return { typ: 'el', id: 'elvakt', rubrik: elvaktRubrik_(L.typ), namn: elvaktText_(L), t: L.t }; }

/** Till ägarens telefoner med valet på. bara = de här telefonerna (null = alla), utom = de som redan fått den. Ger dem som Google tog emot. */
function elvaktSkicka_(bara, data, utom) {
  var alla = brandTelefoner_(), agare = hubOwner_();
  var till = Object.keys(alla).filter(function (id) { return alla[id].el && alla[id].u === agare && (!bara || bara.indexOf(id) !== -1) && (utom || []).indexOf(id) === -1; });
  var gick = brandSkicka_(till.map(function (id) { return { tel: id, data: data }; }), alla);
  return till.filter(function (id, i) { return gick[i]; });
}

/* ---------- Läget ---------- */

/** Feedens del elvakt, bara till den som frågar efter den (kategorin Kaninernas el i Dagen). okant = sedan när kamerorna inte gått att kolla. */
function feedElvakt_() {
  var s = elvaktLage_(), L = s.lage, f = (s.logg || [])[0], last = Number(cacheText_('elvakt:last')) || 0, nu = Date.now();
  return {
    okant: nu - last > ELVAKT_OKANT_MS_,
    lage: L ? { typ: L.typ, niva: elvaktBad_(L.typ) ? 'bad' : 'warn', rubrik: elvaktRubrik_(L.typ), text: elvaktText_(L), sedan: L.sedan } : null,
    forra: f ? { typ: f.typ, sedan: f.sedan, slut: f.slut } : null,
    w: s.ut ? s.ut[1] : null, t: s.ut ? s.ut[0] : null, vanligt: elvaktVanligt_(s, nu)
  };
}

// ===== Import.js =====
/**
 * Importjobb. Körs av tidsstyrda triggers (installeras av installera()).
 * Allt här LÄSER från Tibber/VRM och SKRIVER bara till dina egna Sheets/JSON-filer i Drive.
 */

/** Installerar triggers. Körs av installera(). */
/** Skapar schemat. Intervallen ändras under Inställningar (SYNK_IMPORT_TIM, SYNK_NU_MIN). */
function setupTriggers_(keepBackfill) {
  var handlers = ['jobImport', 'jobRefreshNow', 'jobArchive', 'jobGithubUpdate', 'jobTick'];
  if (!keepBackfill) handlers.push('jobBackfillOnce');
  var importH = settingNum_('SYNK_IMPORT_TIM', 1, 1, 12), nuMin = settingNum_('SYNK_NU_MIN', 5, 1, 30);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('jobImport').timeBased().everyHours(importH).nearMinute(10).create();
  // En gemensam trigger för nu-läge och GitHub-koll (halverar antalet körningar).
  ScriptApp.newTrigger('jobTick').timeBased().everyMinutes(nuMin).create();
  ScriptApp.newTrigger('jobArchive').timeBased().onMonthDay(1).atHour(3).create();
  var regler = reglerSchema_();
  return 'import var ' + importH + ':e timme, nu-läge och GitHub-koll var ' + nuMin + ':e minut, arkivering den 1:a varje månad, ' + regler;
}

/** Hämtar historik bakåt i tiden. Startas automatiskt en gång av installera(). */
function jobBackfillOnce() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'jobBackfillOnce') ScriptApp.deleteTrigger(t);
  });
  var ran = withLock_('backfill', function () {
    importHourly_(744);
    importDaily_(Math.min(archiveDays_(), 365));
    importPrices_();
    refreshNow_();
    return 'Historik hämtad';
  });
  if (!ran) {
    // Ett annat jobb körde. Försök igen om 3 minuter i stället för att aldrig hämta historiken.
    ScriptApp.newTrigger('jobBackfillOnce').timeBased().after(3 * 60 * 1000).create();
    logJob_('backfill', 'OMFÖRSÖK', 'Nytt försök om 3 minuter');
  }
}

function jobImport() {
  if (new Date().getHours() === 3) { try { pruneSessions_(); capSessions_(); } catch (e) { /* inte kritiskt */ } }
  withLock_('import', function () {
    var h = importHourly_(48);
    var d = importDaily_(3);
    islandBackfillOnce_();
    importPrices_();
    return h + ' timmar, ' + d + ' dagar';
  });
  try { rapportHamta_(); jobbBra_('felrapport', true); } catch (e) { jobbFel_('felrapport', e); }
  try { ekoMejlKvall_(); } catch (e) { logJob_('mejlimport', 'FEL', e.message); }
  try { ronnyNattkopia_(); } catch (e) { logJob_('ronnykopia', 'FEL', e.message); }
  try { kontaktNatt_(); } catch (e) { logJob_('kontaktkopia', 'FEL', e.message); }
}

function jobRefreshNow() {
  try { refreshNow_(); } catch (err) { logJob_('nu', 'FEL', err.message); }
  try { nedisSample_(); } catch (err) { console.error('Nedis-förbrukning: ' + err.message); }
}

/**
 * Var 5:e minut: nu-läget och sedan koll efter ny kod på GitHub, i samma körning.
 * Installeras av installera(). jobRefreshNow och jobGithubUpdate finns kvar så att
 * äldre installationer med två triggrar fortsätter fungera tills installera() körs igen.
 */
function jobTick() {
  jobRefreshNow();
  jobGithubUpdate();
}

function jobArchive() {
  withLock_('arkiv', function () { return archive_(); });
}

var LOCK_HELD_ = false; // true medan den här körningen håller skriptlåset

function withLock_(job, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { logJob_(job, 'HOPPAD', 'Annat jobb körs'); return false; }
  LOCK_HELD_ = true;
  try {
    logJob_(job, 'OK', fn());
    return true;
  } catch (err) {
    logJob_(job, 'FEL', err.message);
    throw err;
  } finally {
    LOCK_HELD_ = false;
    lock.releaseLock();
  }
}

/**
 * Kör fn under skriptlåset så att index.json inte skrivs av två körningar samtidigt.
 * Håller körningen redan låset körs fn direkt. Är låset upptaget i waitMs hoppas fn över
 * (returnerar false): det jobb som håller låset skriver samma data.
 */
function withIndexLock_(waitMs, fn) {
  if (LOCK_HELD_) { fn(); return true; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs)) return false;
  LOCK_HELD_ = true;
  try { fn(); return true; } finally { LOCK_HELD_ = false; lock.releaseLock(); }
}

/* ---------- Import ---------- */

function importHourly_(hours) {
  var energy = tibberEnergyFresh_('HOURLY', hours);
  var prodByFrom = {};
  energy.production.forEach(function (p) { prodByFrom[p.from] = p; });
  var now = new Date();
  var rows = energy.consumption.filter(function (c) { return c.consumption !== null; }).map(function (c) {
    var p = prodByFrom[c.from] || {};
    return {
      from: c.from, kwh: num_(c.consumption), cost: num_(c.cost), unitPrice: num_(c.unitPrice),
      soldKwh: num_(p.production), profit: num_(p.profit)
    };
  });
  upsertSheet_('tibber_timme', rows.map(function (r) {
    return [r.from, '', r.kwh, r.cost, r.unitPrice, r.soldKwh, r.profit, now];
  }));

  // VRM per timme (sol, batteri, nät, laddnivå). Slås ihop med Tibbers rader på `from`.
  var vrm = [];
  try { vrm = vrmHourlyRange_(hours); } catch (err) { logJob_('import', 'VARNING', 'VRM timme: ' + err.message); }
  upsertSheet_('vrm_timme', vrm.map(function (v) {
    return [v.from, v.solar, v.solarToHouse, v.solarToBattery, v.solarToGrid, v.gridToHouse, v.gridToBattery,
      v.batteryToHouse, v.batteryToGrid, v.house, v.socAvg === undefined ? '' : v.socAvg,
      v.socMin === undefined ? '' : v.socMin, v.socMax === undefined ? '' : v.socMax, now];
  }));
  rows = rows.concat(vrm.map(function (v) {
    var r = {
      from: v.from, solar: num_(v.solar), solarToHouse: num_(v.solarToHouse), solarToBattery: num_(v.solarToBattery),
      solarToGrid: num_(v.solarToGrid), gridToHouse: num_(v.gridToHouse), gridToBattery: num_(v.gridToBattery),
      batteryToHouse: num_(v.batteryToHouse), batteryToGrid: num_(v.batteryToGrid), house: num_(v.house)
    };
    if (v.socAvg !== undefined) { r.socAvg = v.socAvg; r.socMin = v.socMin; r.socMax = v.socMax; }
    return r;
  }));
  var index = readIndex_();
  var changed = 0;
  var dates = [];
  groupBy_(rows, function (r) { return r.from.slice(0, 10); }).forEach(function (g) {
    dates.push(g.key);
    if (upsertPart_('hourly/' + g.key, g.rows, 'from', index)) changed++;
  });
  try { islandCostDays_(dates, index); } catch (err) { logJob_('import', 'VARNING', 'Ösystemets kostnad: ' + err.message); }
  saveIndex_(index);
  return changed;
}

function importDaily_(days) {
  var tib = tibberEnergyFresh_('DAILY', days);
  var vrm = [];
  try { vrm = vrmDailyRange_(days); } catch (err) { logJob_('import', 'VARNING', 'VRM: ' + err.message); }
  var now = new Date();
  upsertSheet_('vrm_dag', vrm.map(function (v) {
    return [v.date, v.solar, v.solarToHouse, v.solarToBattery, v.solarToGrid, v.gridToHouse,
      v.gridToBattery, v.batteryToHouse, v.batteryToGrid, now];
  }));
  var prodByDate = {};
  tib.production.forEach(function (p) { prodByDate[p.from.slice(0, 10)] = p; });
  var rows = tib.consumption.filter(function (c) { return c.consumption !== null; }).map(function (c) {
    var p = prodByDate[c.from.slice(0, 10)] || {};
    return {
      date: c.from.slice(0, 10), kwh: num_(c.consumption), cost: num_(c.cost), unitPrice: num_(c.unitPrice),
      soldKwh: num_(p.production), profit: num_(p.profit)
    };
  }).concat(vrm.map(function (v) {
    return {
      date: v.date, solar: num_(v.solar), solarToHouse: num_(v.solarToHouse), solarToBattery: num_(v.solarToBattery),
      solarToGrid: num_(v.solarToGrid), gridToHouse: num_(v.gridToHouse), gridToBattery: num_(v.gridToBattery),
      batteryToHouse: num_(v.batteryToHouse), batteryToGrid: num_(v.batteryToGrid)
    };
  }));
  var index = readIndex_();
  var changed = 0;
  groupBy_(rows, function (r) { return r.date.slice(0, 7); }).forEach(function (g) {
    if (upsertPart_('daily/' + g.key, g.rows, 'date', index)) changed++;
  });
  saveIndex_(index);
  return changed;
}

/**
 * Tibbers nivå jämför bara med de senaste dygnen, så 32 öre kunde heta dyrt en billig dag. Allt under en krona är billigt
 * (Niklas 2026-12-27). Priset är Tibbers total: elpris med skatt och moms, utan nätavgift. Samma gräns finns i web/app.js (BILLIGT),
 * appens Elpris.java och launcherns Tibber.kt. Arket tibber_priser behåller Tibbers egen nivå.
 */
var PRIS_BILLIGT_ = 1;
function prisNiva_(pris, niva) {
  return typeof pris === 'number' && pris < PRIS_BILLIGT_ && niva !== 'VERY_CHEAP' ? 'CHEAP' : niva || null;
}

/** Hämtar priser. Från webbanrop och nu-triggern hoppas den över om ett importjobb redan kör. */
function importPrices_() {
  withIndexLock_(5000, importPricesLocked_);
}

function importPricesLocked_() {
  CacheService.getScriptCache().remove('tibber:prices');
  var p = tibberPrices_();
  var now = new Date();
  upsertSheet_('tibber_priser', p.today.concat(p.tomorrow).map(function (x) {
    return [x.startsAt, num_(x.total), num_(x.energy), num_(x.tax), x.level || '', now];
  }));
  var slim = function (x) { var pris = num_(x.total); return { t: x.startsAt, p: pris, l: prisNiva_(pris, x.level) }; };
  var index = readIndex_();
  setPart_('prices', { today: p.today.map(slim), tomorrow: p.tomorrow.map(slim) }, index);
  // Kvartspriserna sparas per dag så att ösystemets kostnad kan räknas med rätt pris i efterhand.
  groupBy_(p.today.concat(p.tomorrow).map(function (x) { return { t: x.startsAt, p: num_(x.total) }; }),
    function (r) { return r.t.slice(0, 10); }).forEach(function (g) {
    upsertPart_('qprices/' + g.key, g.rows, 't', index);
  });
  saveIndex_(index);
}

/** Räknar ösystemets kostnad en gång för de senaste 31 dagarnas redan sparade timdata. */
function islandBackfillOnce_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('ISLAND_COST_BACKFILL')) return;
  var dates = [];
  for (var d = 1; d <= 31; d++) dates.push(Utilities.formatDate(new Date(Date.now() - d * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'));
  var index = readIndex_();
  islandCostDays_(dates, index);
  saveIndex_(index);
  props.setProperty('ISLAND_COST_BACKFILL', new Date().toISOString());
}

/**
 * Vad det kostade att driva solcellsinstallationens egenförbrukning per dag, om den el hade köpts
 * via Tibber: förbrukningen per timme (VRM "house") × elpriset just den timmen.
 * Pris: snittet av timmens sparade kvartspriser, annars Tibbers timpris för gården samma timme.
 * Resultatet läggs i dagsraden som islandKwh, islandCost, islandHours (timmar med pris) och
 * islandQuarterHours (timmar prissatta med kvartspriser).
 */
function islandCostDays_(dates, index) {
  var rows = [];
  dates.forEach(function (date) {
    var hourly = readPart_('hourly/' + date);
    if (!hourly || !hourly.rows) return;
    var q = (readPart_('qprices/' + date) || { rows: [] }).rows;
    var kwh = 0, cost = 0, priced = 0, quarter = 0, withLoad = 0;
    hourly.rows.forEach(function (r) {
      if (r.house === null || r.house === undefined) return;
      withLoad++;
      var start = Date.parse(r.from), end = start + 3600000;
      var qp = q.filter(function (x) { var t = Date.parse(x.t); return t >= start && t < end && x.p !== null; });
      var price = qp.length ? qp.reduce(function (a, x) { return a + x.p; }, 0) / qp.length : r.unitPrice;
      kwh += r.house;
      if (price === null || price === undefined) return;
      cost += r.house * price; priced++;
      if (qp.length) quarter++;
    });
    if (!withLoad) return;
    rows.push({ date: date, islandKwh: num_(kwh), islandCost: num_(cost), islandHours: priced, islandQuarterHours: quarter });
  });
  var changed = 0;
  groupBy_(rows, function (r) { return r.date.slice(0, 7); }).forEach(function (g) {
    if (upsertPart_('daily/' + g.key, g.rows, 'date', index)) changed++;
  });
  return changed;
}

function refreshNow_() {
  var prices = readPart_('prices');
  if (!prices || !prices.today.length || !isToday_(prices.today[0].t)) importPrices_();
  var vrm = null, vrmError = null;
  var vrmErrorCode = null;
  try { vrm = vrmNow_(); feedStoreDiag_(); } catch (err) { vrmError = err.message; vrmErrorCode = err.code || 'unavailable'; }
  if (vrm) { try { vrm.dcTodayKwh = vrmDcSample_(vrm); } catch (err) { console.error('DC-förbrukning: ' + err.message); } }
  var obj = { key: 'now', version: new Date().toISOString(), vrm: vrm, vrmError: vrmError, vrmErrorCode: vrmErrorCode };
  writeNow_(obj);
  try { checkAlerts_(obj); } catch (err) { console.error('Larmkontroll: ' + err.message); }
  if (vrm) { try { elnatKolla_(); } catch (err) { console.error('Elnätet: ' + err.message); } }
  if (vrm) { try { elvaktProv_(); } catch (err) { console.error('Elvakten: ' + err.message); } }
  return obj;
}

/* ---------- Arkivering ---------- */

function archive_() {
  var cutoff = Utilities.formatDate(new Date(Date.now() - archiveDays_() * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd');
  var moved = 0;
  ['tibber_timme', 'tibber_priser', 'vrm_dag', 'vrm_timme', 'vrm_dc_dag'].forEach(function (name) { moved += archiveSheetRows_(name, cutoff); });

  // Partitioner som helt ligger före cutoff flyttas till data/arkiv/ (dagar: före cutoff, månader: före cutoff-månaden)
  var index = readIndex_(), arkiv = readIndex_(true), parts = 0;
  Object.keys(index.parts).forEach(function (key) {
    var m = /^(hourly|daily|qprices)\/(.+)$/.exec(key);
    if (!m) return;
    var old = m[1] !== 'daily' ? m[2] < cutoff : m[2] < cutoff.slice(0, 7);
    if (!old) return;
    var content = readPart_(key);
    if (content) writePart_(key, content, true);
    arkiv.parts[key] = index.parts[key];
    arkiv.dirty = true;
    deletePart_(key);
    delete index.parts[key];
    index.dirty = true;
    parts++;
  });
  saveIndex_(arkiv, true);
  saveIndex_(index);
  return moved + ' rader och ' + parts + ' filer arkiverade (äldre än ' + cutoff + ')';
}

/* ---------- Hjälp ---------- */

function tibberEnergyFresh_(resolution, last) {
  CacheService.getScriptCache().remove('tibber:energy:' + resolution + ':' + last);
  return tibberEnergy_(resolution, last);
}

function groupBy_(rows, keyFn) {
  var map = {};
  rows.forEach(function (r) { var k = keyFn(r); (map[k] = map[k] || []).push(r); });
  return Object.keys(map).map(function (k) { return { key: k, rows: map[k] }; });
}

function num_(v) {
  return v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 10000) / 10000;
}

function isToday_(iso) {
  var today = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  return String(iso).slice(0, 10) === today;
}

// ===== Api.js =====
/**
 * Läs-API för webbappen. Svaren byggs från de små JSON-partitionerna.
 *
 * sync: klienten skickar { have: { "<partition>": "<version>" }, hourlyDays, dailyMonths }
 *       och får bara tillbaka de partitioner som är nya eller ändrade.
 */

var MAX_HOURLY_DAYS_ = 62;
var MAX_DAILY_MONTHS_ = 24;

function apiSync_(params) {
  var have = params.have && typeof params.have === 'object' ? params.have : {};
  var hourlyDays = clampInt_(params.hourlyDays, 1, MAX_HOURLY_DAYS_, 7);
  var dailyMonths = clampInt_(params.dailyMonths, 1, MAX_DAILY_MONTHS_, 13);
  var qpriceDays = clampInt_(params.qpriceDays, 0, 7, 0); // gårdagens kvartspriser, innan Tibbers timdata hunnit komma

  var index = medForhamtat_(partNycklar_(['prices', 'index']), function () {
    var prices = readPart_('prices');
    if (!prices || !prices.today.length || !isToday_(prices.today[0].t)) importPrices_();
    return readIndex_();
  });

  var wanted = ['prices'];
  var today = new Date();
  for (var d = 0; d < hourlyDays; d++) {
    wanted.push('hourly/' + Utilities.formatDate(new Date(today.getTime() - d * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'));
  }
  for (var q = 1; q <= qpriceDays; q++) {
    wanted.push('qprices/' + Utilities.formatDate(new Date(today.getTime() - q * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'));
  }
  for (var m = 0; m < dailyMonths; m++) {
    var dt = new Date(today.getFullYear(), today.getMonth() - m, 1);
    wanted.push('daily/' + Utilities.formatDate(dt, 'Europe/Stockholm', 'yyyy-MM'));
  }

  var changed = {}, now;
  var nya = wanted.filter(function (key) { return index.parts[key] && have[key] !== index.parts[key]; });
  medForhamtat_(partNycklar_(params.withNow ? nya.concat('prices') : nya).concat(params.withNow ? 'now' : []), function () {
    nya.forEach(function (key) {
      // fmt 2: webbappen förstår kolumnformatet och får filen som den är (mindre svar)
      var part = params.fmt === 2 ? readPartRaw_(key) : readPart_(key);
      if (part) changed[key] = part;
    });
    if (params.withNow) now = apiNow_(); // startanrop: nu-läget i samma svar
  });
  var res = { indexVersion: index.version || null, keys: wanted.filter(function (k) { return index.parts[k]; }), changed: changed };
  if (params.withNow) res.now = now;
  return res;
}

/**
 * Läget just nu (litet). Uppdateras av trigger var 5:e minut. Hämtas bara direkt om triggern
 * uppenbarligen inte hunnit (äldre än 6 min), så att vanliga anrop aldrig väntar på VRM.
 */
function apiNow_() {
  return medForhamtat_(['now'].concat(partNycklar_(['prices'])), function () {
    var now = readNow_();
    if (!now || Date.now() - Date.parse(now.version) > 360000) now = refreshNow_();
    var prices = readPart_('prices') || { today: [], tomorrow: [] };
    return { version: now.version, vrm: now.vrm, vrmError: now.vrmError, price: currentPrice_(prices) };
  });
}

/** Läser en arkiverad partition, t.ex. "daily/2024-03". */
function apiArchive_(params) {
  var key = String(params.key || '');
  if (!/^(hourly|daily)\//.test(key)) throw httpError_(400, 'Ogiltig partition');
  return readPart_(key, true) || { key: key, rows: [] };
}

/** Index över arkiverade partitioner (bara nycklar och versioner). */
function apiArchiveIndex_() {
  return readIndex_(true).parts;
}

/** Liten sammanfattning för launcher-widgets. Ingen historik, inga rådata. */
function apiSummary_() {
  var now = apiNow_();
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  var today = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  var month = readPart_('daily/' + today.slice(0, 7)) || { rows: [] };
  var day = month.rows.filter(function (r) { return r.date === today; })[0] || {};
  return {
    version: now.version,
    priceNow: now.price ? now.price.p : null,
    priceLevel: now.price ? now.price.l : null,
    batterySoc: now.vrm ? now.vrm.batterySoc : null,
    pvPower: now.vrm ? now.vrm.pvPower : null,
    gridPower: now.vrm ? now.vrm.gridPower : null,
    solarToday: day.solar === undefined ? null : day.solar,
    cheapest3h: cheapestWindow_(prices.today.concat(prices.tomorrow), 3)
  };
}

function currentPrice_(prices) {
  var t = Date.now(), cur = null;
  (prices.today || []).concat(prices.tomorrow || []).forEach(function (p) { if (Date.parse(p.t) <= t) cur = p; });
  return cur;
}

/** Billigaste sammanhängande fönster om `hours` timmar bland kommande priser. */
function cheapestWindow_(slots, hours) {
  if (slots.length < 2) return null;
  var stepMin = (Date.parse(slots[1].t) - Date.parse(slots[0].t)) / 60000 || 60;
  // Ta med pågående steg (startat för mindre än ett steg sedan), inte ett som redan är slut.
  var future = slots.filter(function (p) { return Date.parse(p.t) + stepMin * 60000 > Date.now(); });
  if (future.length < 2) return null;
  var n = Math.max(1, Math.round(hours * 60 / stepMin));
  var best = null;
  for (var i = 0; i + n <= future.length; i++) {
    var sum = 0;
    for (var j = i; j < i + n; j++) sum += Number(future[j].p);
    if (!best || sum < best.sum) best = { sum: sum, start: future[i].t };
  }
  return best ? { start: best.start, hours: hours, avgPrice: Math.round(best.sum / n * 10000) / 10000 } : null;
}

function clampInt_(v, min, max, dflt) {
  var n = parseInt(v, 10);
  return isNaN(n) ? dflt : Math.max(min, Math.min(max, n));
}

/** Översiktens insiktskort: Ronnys dag (Ronny.js, bara ägaren) och månadens budget (Ekonomi.js). Delarna felar var för sig. */
function apiOversikt_(session) {
  // Allt som brukar ligga i cachen hämtas i ett anrop
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd'), fore = elManadFore_(idag.slice(0, 7));
  return medForhamtat_(['feed:ronny', 'oversikt:ronnyFamilj2', 'feed:budget3', EL_RAKNINGAR_NYCKEL_, feedFjolNyckel_(idag)]
    .concat(partNycklar_(['daily/' + idag.slice(0, 7), 'daily/' + fore])), function () { return oversiktSvar_(session); });
}

function oversiktSvar_(session) {
  var out = { t: Date.now(), ronny: null, familj: null, budget: null, el: null, fel: {} };
  if (session.user === hubOwner_()) {
    try { out.ronny = feedRonny_(); } catch (e) { out.fel.ronny = 'Ronnys hub svarar inte'; }
    try { out.familj = ronnyFamilj_(); } catch (e) { out.fel.familj = 'Ronnys hub svarar inte'; }
  }
  try { out.budget = feedBudget_(); } catch (e) { out.fel.budget = 'Ekonomin svarar inte'; }
  try { out.el = elRakningOversikt_(); } catch (e) { out.fel.el = 'Elräkningen gick inte att räkna ut'; }
  return out;
}

// ===== Status.js =====
/**
 * Statusvy för ägaren: hur mår integrationerna och jobben? Bara läsning, inga hemligheter.
 * Används av åtgärden "status" (kräver inloggning).
 */

var STATUS_SOURCES_ = ['Tibber', 'VRM', 'Nedis'];

function apiStatus_() {
  var props = PropertiesService.getScriptProperties();
  var sources = {};
  STATUS_SOURCES_.forEach(function (s) {
    var h = sourceHealth_(s);
    sources[s] = {
      configured: s === 'Tibber' ? !!props.getProperty('TIBBER_TOKEN')
        : s === 'Nedis' ? !!props.getProperty('NEDIS_AUTH')
        : !!(props.getProperty('VRM_TOKEN') && props.getProperty('VRM_INSTALLATION_ID')),
      ok: h.ok === undefined ? null : h.ok,
      lastOk: h.lastOk || null,
      lastError: h.lastError || null
    };
  });

  var index = readIndex_();
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  return {
    checkedAt: new Date().toISOString(),
    sources: sources,
    alerts: activeAlerts_(),
    jobs: lastJobRuns_(),
    data: {
      indexVersion: index.version || null,
      partitions: Object.keys(index.parts || {}).length,
      pricesToday: (prices.today || []).length,
      pricesTomorrow: (prices.tomorrow || []).length
    },
    triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }),
    codeVersion: (props.getProperty('GITHUB_SHA') || '').slice(0, 7) || null
  };
}

/** Senaste körning per jobb, och senaste fel, ur loggbladet (högst 200 rader bakåt). */
function lastJobRuns_() {
  var out = {};
  try {
    var sh = sheet_('import', 'logg');
    var last = sh.getLastRow();
    if (last < 2) return out;
    var n = Math.min(200, last - 1);
    var rows = sh.getRange(last - n + 1, 1, n, 4).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i], job = String(r[1]);
      var at = r[0] instanceof Date ? r[0].toISOString() : String(r[0]);
      var j = out[job] = out[job] || {};
      if (!j.last) j.last = { at: at, status: String(r[2]), msg: String(r[3]).slice(0, 200) };
      if (!j.lastError && r[2] === 'FEL') j.lastError = { at: at, msg: String(r[3]).slice(0, 200) };
    }
  } catch (err) {
    out._fel = err.message;
  }
  return out;
}

// ===== Feed.js =====
/**
 * Launcher-feeden, kontrakt v1 (docs/LAUNCHER-FEED.md).
 * Bara läsning och aggregat. Läser endast sparade partitioner: hämtar aldrig från VRM eller Tibber i anropet.
 */

// Ändras under Inställningar (FEED_MAX_PER_TIMME, FEED_GAMMAL_MIN).
function feedMaxPerHour_() { return settingNum_('FEED_MAX_PER_TIMME', 60, 10, 600); }
function feedStaleMs_() { return settingNum_('FEED_GAMMAL_MIN', 10, 2, 120) * 60000; }

/**
 * Anrop per timme, räknat i CacheService per timfönster. Utan grupp: feedens gemensamma tak (FEED_MAX_PER_TIMME, 60).
 * Med grupp (t.ex. "recept") räknas den för sig, så att telefonernas och plattans flödesuppdateringar inte äter upp
 * taket för receptsökningen (Niklas 2026-12-19: "för många anrop" efter två sökningar).
 */
function feedRateLimit_(grupp, max) {
  var cache = CacheService.getScriptCache();
  var key = 'feed:rate:' + (grupp ? grupp + ':' : '') + Math.floor(Date.now() / 3600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > (max || feedMaxPerHour_())) throw httpError_(429, 'För många anrop, vänta en stund');
  cache.put(key, String(n), 3700);
}

/** v saknas = gamla platta formatet (bakåtkompatibelt). */
/** Blocken i svaret → delen de hör till (MOBIL_DELAR_ i Mobil.js). cards och alerts filtreras rad för rad. */
var FEED_DEL_ = Object.freeze({ price: 'el', today: 'el', yesterday: 'el', month: 'el', tibber: 'el', history: 'el', prognos: 'el', hours: 'el',
  victron: 'sol', vrm: 'sol', sol: 'sol', elnat: 'sol', elvakt: 'sol', budget: 'ekonomi', ronny: 'ronny', matlista: 'ronny', paket: 'paket', luft: 'luft',
  nyheter: 'nyheter', kalender: 'kalender', fodda: 'kalender' });

/** Tar bort allt som enheten inte får. Block som inte är med i FEED_DEL_ skickas inte, så nya block är stängda tills de fått en del. */
function feedFiltrera_(out, delar) {
  var har = function (d) { return delar.indexOf(d) >= 0; }, ut = { v: out.v, asOf: out.asOf, stale: out.stale };
  Object.keys(FEED_DEL_).forEach(function (k) { if (out[k] !== undefined && har(FEED_DEL_[k])) ut[k] = out[k]; });
  if (out.nedis && (har('hemmet') || har('kameror'))) {
    var n = Object.assign({}, out.nedis);
    n.enheter = (n.enheter || []).filter(function (e) { return har(e.typ === 'kamera' ? 'kameror' : 'hemmet'); });
    if (!har('hemmet')) { n.total = { w: 0, idagKwh: 0, manadKwh: 0, arKwh: 0 }; n.dagar = []; n.sedan = null; }
    ut.nedis = n;
  }
  if (out.cards) ut.cards = out.cards.filter(function (c) { return har({ 'hub.price': 'el', 'hub.farm': 'el', 'hub.victron': 'sol' }[c.id]); });
  ut.alerts = (out.alerts || []).filter(function (a) { return /^victron\./.test(a.id) && har('sol') || a.id === 'ronny.rapport' && har('ronny'); });
  ut.errors = {};
  Object.keys(out.errors || {}).forEach(function (k) { if (k === 'nedis' ? har('hemmet') || har('kameror') : har(FEED_DEL_[k])) ut.errors[k] = out.errors[k]; });
  return ut;
}

/** delar = det som får skickas till enheten, null = allt. */
function feedSummary_(params, delar) {
  params = params && typeof params === 'object' ? params : {};
  if (Number(params.v) !== 1) {
    if (delar) throw httpError_(400, 'Enheten behöver ett nyare bygge');
    return apiSummary_();
  }
  var include = Array.isArray(params.include) ? params.include : [];
  var opts = {};
  ['month', 'hours', 'vrm', 'tibber', 'history', 'cards', 'budget', 'prognos', 'ronny', 'nedis', 'paket', 'sol', 'elnat', 'elvakt', 'luft', 'nyheter', 'matlista', 'kalender', 'fodda'].forEach(function (k) { opts[k] = include.indexOf(k) >= 0; });
  // Det som inte får skickas hämtas inte ens.
  if (delar) Object.keys(opts).forEach(function (k) {
    if (k === 'nedis' ? delar.indexOf('hemmet') < 0 && delar.indexOf('kameror') < 0 : FEED_DEL_[k] && delar.indexOf(FEED_DEL_[k]) < 0) opts[k] = false;
  });
  var data = medForhamtat_(feedNycklar_(opts), function () { return feedBuildV1_(opts, delar); });
  if (params.since && params.since === data.version) return { notModified: true, version: data.version };
  return data;
}

/** Det feedBuildV1_ läser ur cachen. En nyckel som glöms här läses som vanligt, en och en. */
function feedNycklar_(opts) {
  var dag = function (n) { return Utilities.formatDate(new Date(Date.now() - n * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'); };
  var idag = dag(0), delar = ['prices', 'daily/' + idag.slice(0, 7), 'daily/' + dag(1).slice(0, 7)], ut = ['now'];
  if (opts.hours || opts.vrm || opts.tibber) delar.push('hourly/' + idag);
  if (opts.tibber) delar.push('hourly/' + dag(1));
  if (opts.vrm) { delar.push('daily/' + dag(7).slice(0, 7)); ut.push('feed:diag'); }
  if (opts.history) for (var d = 14; d >= 0; d--) delar.push('hourly/' + dag(d));
  if (opts.prognos) { ut.push(feedFjolNyckel_(idag), EL_RAKNINGAR_NYCKEL_); delar.push('daily/' + elManadFore_(idag.slice(0, 7))); }
  if (opts.ronny) ut.push('feed:ronny');
  if (opts.budget) ut.push('feed:budget3');
  if (opts.nedis) ut.push('nedis:devices', 'nedis:feedhist:' + idag);
  if (opts.nyheter) ut.push('nyheter1');
  if (opts.sol) ut.push('feed:sol1');
  if (opts.elnat) ut.push('vrm:elnat2:1');
  return ut.concat(partNycklar_(delar));
}

function feedFjolNyckel_(todayStr) { return 'feed:fjol:' + (todayStr.slice(0, 4) - 1) + '-' + todayStr.slice(5, 7); }

function feedBuildV1_(opts, delar) {
  var tz = 'Europe/Stockholm';
  var nowPart = readNow_();
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  var todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var yStr = Utilities.formatDate(new Date(Date.now() - 86400000), tz, 'yyyy-MM-dd');
  var month = readPart_('daily/' + todayStr.slice(0, 7)) || { rows: [] };
  var yMonth = yStr.slice(0, 7) === todayStr.slice(0, 7) ? month : (readPart_('daily/' + yStr.slice(0, 7)) || { rows: [] });

  var vrm = nowPart && nowPart.vrm;
  var asOf = nowPart ? (vrm && vrm.updatedAt) || nowPart.version : null;
  var pricesFresh = prices.today.length > 0 && String(prices.today[0].t).slice(0, 10) === todayStr;

  var out = {
    v: 1,
    asOf: asOf,
    stale: !asOf || Date.now() - Date.parse(asOf) > feedStaleMs_(),
    price: pricesFresh ? feedPrice_(prices) : null,
    // Gården (Tibbers mätare). Victron ingår aldrig här.
    today: feedDay_(dayRow_(month, todayStr)),
    yesterday: feedDayShort_(dayRow_(yMonth, yStr)),
    // Victron: liten fristående solcellsinstallation. Egna siffror, blandas aldrig med gården.
    victron: {
      name: 'Solcellsinstallationen',
      now: vrm ? {
        soc: roundTo_(vrm.batterySoc, 0),
        batteryW: roundTo_(vrm.batteryPower, 0),
        pvW: roundTo_(vrm.pvPower, 0),
        loadW: roundTo_(vrm.consumptionPower, 0),
        gridW: roundTo_(vrm.gridPower, 0)
      } : null,
      today: feedVictronDay_(dayRow_(month, todayStr)),
      yesterday: feedVictronDay_(dayRow_(yMonth, yStr))
    },
    alerts: feedAlerts_(),
    errors: {
      vrm: nowPart && nowPart.vrmError ? feedError_(nowPart.vrmError, nowPart.vrmErrorCode)
        : (!nowPart ? { code: 'no_data', msg: 'Inget nu-läge sparat än' } : null),
      tibber: pricesFresh ? null : { code: 'no_data', msg: 'Dagens priser saknas' }
    }
  };
  if (opts.hours) {
    var hourly = readPart_('hourly/' + todayStr) || { rows: [] };
    out.today.hours = hourly.rows.map(function (r) {
      return { h: Utilities.formatDate(new Date(r.from), tz, 'HH'), kwh: roundTo_(r.kwh, 1), kr: roundTo_(r.cost, 2) };
    });
  }
  if (opts.vrm) out.vrm = feedVrmBlock_(todayStr);
  if (opts.tibber) out.tibber = feedTibberBlock_(todayStr);
  if (opts.history) out.history = feedHistoryBlock_();
  if (opts.cards) out.cards = feedCards_(out);
  // Räkningen bygger på betalningar i ekonomin: bara till enheter som får ekonomin, och FEED_EKONOMI=0 stänger av.
  if (opts.prognos) out.prognos = feedPrognos_(todayStr, month, (!delar || delar.indexOf('ekonomi') >= 0) && (prop_('FEED_EKONOMI') || '1') === '1');
  // Ronnys användning av plattan (Ronny.js), läses ur Ronnyhubs arkiv utan att något skrivs dit.
  if (opts.ronny) {
    try { out.ronny = feedRonny_(); } catch (e) { out.ronny = null; out.errors = Object.assign(out.errors || {}, { ronny: { code: 'unavailable', message: 'Ronnyhubs data svarar inte' } }); }
  }
  // Månadens budget (avdelningen Ekonomi). På som standard sedan ekonomidatan bekräftats (2026-12-16); FEED_EKONOMI=0
  // stänger av. FEED_KEY ger då även ekonomisiffror: bara summor och högst tre kategorinamn, aldrig enskilda köp.
  if (opts.budget) {
    out.budget = null;
    if ((prop_('FEED_EKONOMI') || '1') === '1') {
      try { out.budget = feedBudget_(); } catch (e) { out.errors = Object.assign(out.errors || {}, { budget: { code: 'unavailable', message: 'Ekonomin svarar inte' } }); }
    }
  }
  // Smart Life-enheter och deras förbrukning (Nedis.js). Bara läsning; styrning går via action "styr".
  if (opts.nedis) {
    try { out.nedis = feedNedis_(); } catch (e) { out.nedis = null; out.errors = Object.assign(out.errors || {}, { nedis: { code: 'unavailable', message: 'Smart Life svarar inte' } }); }
  }
  // Paket på väg (Paket.js), utplockat ur fraktbolagens mejl och manuella spårningsnummer. FEED_PAKET=0 stänger av.
  if (opts.paket) {
    try { out.paket = feedPaket_(); } catch (e) { out.paket = null; out.errors = Object.assign(out.errors || {}, { paket: { code: 'unavailable', message: 'Paketen svarar inte' } }); }
  }
  // Luftkvalitet från Airthings (Airthings.js, cache 5 min). Bara läsning.
  if (opts.luft) {
    try { out.luft = apiAirthings_(); } catch (e) { out.luft = null; out.errors = Object.assign(out.errors || {}, { luft: { code: 'unavailable', message: 'Airthings svarar inte' } }); }
  }
  // Nyhetskortet (Nyheter.js): rubriker från SVT Nyheter och Norrtelje Tidning, cache 15 min. FEED_NYHETER=0 stänger av.
  if (opts.nyheter) {
    try { out.nyheter = feedNyheter_(); } catch (e) { out.nyheter = null; out.errors = Object.assign(out.errors || {}, { nyheter: { code: 'unavailable', message: 'Nyheterna svarar inte' } }); }
  }
  // Ronnys matlista (Matlista.js), sparad i 3 h. FEED_MATLISTA=0 stänger av.
  if (opts.matlista) {
    try { out.matlista = feedMatlista_(); } catch (e) { out.matlista = null; out.errors = Object.assign(out.errors || {}, { matlista: { code: 'unavailable', message: 'Matlistan svarar inte' } }); }
  }
  // Kalendern som telefonen inte får via sin egen synk (Kalender.js): ur KALENDER_ICS, cache 10 min, eller från en telefon som delar den.
  if (opts.kalender) {
    try { out.kalender = feedKalender_(); } catch (e) { out.kalender = null; out.errors = Object.assign(out.errors || {}, { kalender: { code: 'unavailable', message: 'Kalendern svarar inte' } }); }
  }
  // Familjens födelsedagar till Din dag (Ronny.js), cache 6 h. Bara den telefon som frågar får dem.
  if (opts.fodda) {
    try { out.fodda = feedFodda_(); } catch (e) { out.fodda = null; out.errors = Object.assign(out.errors || {}, { fodda: { code: 'unavailable', message: 'Födelsedagarna svarar inte' } }); }
  }
  // Plattans flik Sol (Sol.js): bara solcellsinstallationen, aldrig gårdens el.
  if (opts.sol) {
    try { out.sol = feedSol_(); } catch (e) { out.sol = null; out.errors = Object.assign(out.errors || {}, { sol: { code: 'unavailable', message: 'Soldatan svarar inte' } }); }
  }
  // Elen in från nätet (Elnat.js): bara till den som valt det, aldrig bland larmen.
  if (opts.elnat) {
    try { out.elnat = feedElnat_(); } catch (e) { out.elnat = null; out.errors = Object.assign(out.errors || {}, { elnat: { code: 'unavailable', message: 'Elnätets mätning svarar inte' } }); }
  }
  // Elen till kaninerna och frysarna (Elvakt.js): bara till den som valt det, aldrig bland larmen.
  if (opts.elvakt) {
    try { out.elvakt = feedElvakt_(); } catch (e) { out.elvakt = null; out.errors = Object.assign(out.errors || {}, { elvakt: { code: 'unavailable', message: 'Kaninernas el gick inte att läsa' } }); }
  }
  if (opts.month) {
    var sum = function (f) {
      var vals = month.rows.map(f).filter(function (v) { return v !== null && v !== undefined; });
      return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
    };
    out.month = {
      usedKwh: roundTo_(sum(function (r) { return r.kwh; }), 1),
      costKr: roundTo_(sum(function (r) { return r.cost; }), 2),
      days: month.rows.map(function (r) { return { d: r.date, used: roundTo_(r.kwh, 1), kr: roundTo_(r.cost, 2) }; })
    };
    out.victron.month = {
      solarKwh: roundTo_(sum(function (r) { return r.solar; }), 1),
      loadKwh: roundTo_(sum(function (r) { return vrmLoadKwh_(r); }), 1),
      days: month.rows.filter(function (r) { return r.solar !== undefined; }).map(function (r) {
        return { d: r.date, solar: roundTo_(r.solar, 1), load: roundTo_(vrmLoadKwh_(r), 1) };
      })
    };
  }
  if (delar) out = feedFiltrera_(out, delar);
  // Hashen tar inte med asOf, så oförändrade siffror ger samma version även när triggern har kört.
  var forHash = Object.assign({}, out); delete forHash.asOf;
  out.version = sha256Hex_(JSON.stringify(forHash)).slice(0, 12);
  return out;
}

function feedPrice_(prices) {
  var all = prices.today.concat(prices.tomorrow || []);
  var stepMin = all.length > 1 ? Math.round((Date.parse(all[1].t) - Date.parse(all[0].t)) / 60000) || 60 : 60;
  var cur = null, t = Date.now();
  all.forEach(function (p) { if (Date.parse(p.t) <= t) cur = p; });
  var vals = prices.today.map(function (p) { return Number(p.p); });
  var slim = function (p) { return { t: p.t, p: roundTo_(p.p, 3), l: p.l }; };
  return {
    currency: 'SEK', unit: 'kr/kWh', stepMin: stepMin,
    now: cur ? slim(cur) : null,
    today: prices.today.map(slim),
    tomorrow: (prices.tomorrow || []).map(slim),
    cheapest: { '1h': feedCheapest_(all, 1, stepMin), '3h': feedCheapest_(all, 3, stepMin) },
    dayAvg: roundTo_(vals.reduce(function (a, b) { return a + b; }, 0) / vals.length, 3),
    dayMin: roundTo_(Math.min.apply(null, vals), 3),
    dayMax: roundTo_(Math.max.apply(null, vals), 3)
  };
}

/** Billigaste sammanhängande fönster som börjar nu eller senare (påbörjade pris-steg räknas inte). */
function feedCheapest_(slots, hours, stepMin) {
  var t = Date.now();
  var future = slots.filter(function (p) { return Date.parse(p.t) >= t; });
  var n = Math.max(1, Math.round(hours * 60 / stepMin)), best = null;
  for (var i = 0; i + n <= future.length; i++) {
    if (Date.parse(future[i + n - 1].t) - Date.parse(future[i].t) !== (n - 1) * stepMin * 60000) continue;
    var s = 0;
    for (var j = i; j < i + n; j++) s += Number(future[j].p);
    if (!best || s < best.sum) best = { sum: s, start: future[i].t };
  }
  return best ? { start: best.start, avgPrice: roundTo_(best.sum / n, 3) } : null;
}

function dayRow_(part, date) {
  return (part.rows || []).filter(function (r) { return r.date === date; })[0] || {};
}

/**
 * Victrons last (AC-utgången), summerad ur VRM-flödena. OBS: inte hela huset, bara det Victron matar.
 */
function vrmLoadKwh_(r) {
  var parts = [r.solarToHouse, r.batteryToHouse, r.gridToHouse];
  if (parts.every(function (v) { return v === null || v === undefined; })) return null;
  return parts.reduce(function (a, v) { return a + (Number(v) || 0); }, 0);
}

/** Gårdens dag: bara Tibbers mätare. costKr kommer ofta först nästa dag. */
function feedDay_(r) {
  return {
    usedKwh: roundTo_(r.kwh, 1),
    costKr: roundTo_(r.cost, 2),
    soldKwh: roundTo_(r.soldKwh, 1),
    profitKr: roundTo_(r.profit, 2)
  };
}

function feedDayShort_(r) {
  return { usedKwh: roundTo_(r.kwh, 1), costKr: roundTo_(r.cost, 2) };
}

/** Victron-anläggningens dag: sol, last och varifrån lasten kom. selfPct = sol+batteri / last. */
function feedVictronDay_(r) {
  var load = vrmLoadKwh_(r);
  var own = (Number(r.solarToHouse) || 0) + (Number(r.batteryToHouse) || 0);
  return {
    solarKwh: roundTo_(r.solar, 1),
    loadKwh: roundTo_(load, 1),
    fromSolarKwh: roundTo_(r.solarToHouse, 1),
    fromBatteryKwh: roundTo_(r.batteryToHouse, 1),
    fromGridKwh: roundTo_(r.gridToHouse, 1),
    selfPct: load ? Math.round(own / load * 100) : null
  };
}

/** Larm (Alerts.js) i kontraktets form: { id, level: bad|warn|info, text, since }, viktigast först. */
function feedAlerts_() {
  var ids = { soc_low: 'victron.lowSoc', vrm_offline: 'victron.offline' };
  var levels = { kritiskt: 'bad', varning: 'warn' };
  var rank = { bad: 0, warn: 1, info: 2 };
  try {
    var nya = rapportLage_().nya || 0, appar = apparNya_();
    return activeAlerts_().map(function (a) {
      return { id: ids[a.id] || String(a.id || ''), level: levels[a.level] || 'info', text: String(a.msg || '').slice(0, 200), since: a.since || null };
    }).concat(nya ? [{ id: 'ronny.rapport', level: 'info', text: 'Ronny har rapporterat ' + (nya > 1 ? nya + ' fel' : 'ett fel') + '. Se Fjärrhjälp i hubben.', since: null }] : []).concat(appar ? [{ id: 'ronny.appar', level: 'warn', text: (appar > 1 ? appar + ' nya appar' : 'En ny app') + ' att se över. Se Fjärrhjälp i hubben.', since: null }] : []).filter(function (a) { return a.text; }).sort(function (x, y) { return rank[x.level] - rank[y.level]; });
  } catch (e) { return []; }
}

/** Felobjekt { code, msg }. Koden kommer från källan om den finns, annars gissas den ur meddelandet. */
function feedError_(msg, code) {
  var m = String(msg || '');
  if (!code) {
    if (/\b(401|403)\b|token/i.test(m)) code = 'auth';
    else if (/\b429\b/.test(m)) code = 'rate_limited';
    else code = 'unavailable';
  }
  if (['auth', 'rate_limited', 'unavailable', 'no_data'].indexOf(code) < 0) code = 'unavailable';
  return { code: code, msg: m.slice(0, 120) };
}

function roundTo_(v, decimals) {
  if (v === null || v === undefined || v === '' || isNaN(Number(v))) return null;
  var f = Math.pow(10, decimals);
  return Math.round(Number(v) * f) / f;
}

/* ---------- Detaljblock för GK Launcher (include "vrm", "tibber", "history", "cards") ---------- */

/**
 * VRM-koder som launcherns kort visar. Bara mätvärden: inga id, namn på installationen eller inställningar.
 * Sparas av refreshNow_ (via feedStoreDiag_) så att feeden aldrig anropar VRM själv.
 */
var FEED_DIAG_CODES_ = ['PVP', 'Pdc', 'PVV', 'PVI', 'ScS', 'ScMm', 'ScI', 'ScOR', 'MCPT', 'MCPY', 'YT', 'YY', 'YU',
  'ScERR', 'bs', 'SOC', 'bp', 'bst', 'bt', 'V', 'bv', 'I', 'bc', 'CE', 'ba', 'ca', 'TTG', 'H9', 'bT', 'H4', 'H5',
  'H1', 'H7', 'H8', 'H22', 'H21', 'a1', 'o1', 'dc', 'OV1', 'OI1', 'OF', 'S', 'g1', 'IV1', 'II1', 'IF1', 'AI',
  'AILIM', 'Agl'];

/** Anropas av refreshNow_ efter vrmNow_ (diagnostiken ligger då redan i cache). Fel här stoppar aldrig nu-läget. */
function feedStoreDiag_() {
  try {
    var wanted = {}, seen = {}, out = [];
    FEED_DIAG_CODES_.forEach(function (c) { wanted[c] = true; });
    vrmDiagnostics_().forEach(function (r) {
      if (!wanted[r.code] || seen[r.code]) return;
      seen[r.code] = true;
      out.push({ c: r.code, r: r.raw === undefined ? null : r.raw, f: r.value === undefined ? null : String(r.value).slice(0, 40) });
    });
    // Temperaturen vid batteriet kommer från olika enheter, så den får en egen kod (launcherns Hela systemet på plattan)
    var temp = vrmBatTemp_(vrmDiagnostics_());
    if (temp !== null) out.push({ c: 'hubTemp', r: temp, f: null });
    var text = JSON.stringify({ at: new Date().toISOString(), d: out });
    CacheService.getScriptCache().put('feed:diag', text, 21600);
    if (text.length < 8000) PropertiesService.getScriptProperties().setProperty('FEED_DIAG', text);
  } catch (e) { /* diagnostiken är bara extra */ }
}

function feedReadDiag_() {
  var raw = cacheText_('feed:diag') || PropertiesService.getScriptProperties().getProperty('FEED_DIAG');
  return raw ? JSON.parse(raw) : null;
}

/** VRM-serie-nycklar (samma som VRM:s stats) → fält i hubbens partitioner. */
var FEED_VRM_SERIES_ = { Pc: 'solarToHouse', Pb: 'solarToBattery', Pg: 'solarToGrid', Gc: 'gridToHouse',
  Gb: 'gridToBattery', Bc: 'batteryToHouse', Bg: 'batteryToGrid' };

/** Rader → { Pc: [[ms, kWh], …], …, kwh: [[ms, husets kWh]] }, samma form som VRM:s stats-records. */
function feedSeries_(rows, timeOf) {
  var out = {};
  Object.keys(FEED_VRM_SERIES_).forEach(function (k) { out[k] = []; });
  out.kwh = [];
  rows.forEach(function (r) {
    var t = timeOf(r);
    if (isNaN(t)) return;
    var any = false;
    Object.keys(FEED_VRM_SERIES_).forEach(function (k) {
      var v = r[FEED_VRM_SERIES_[k]];
      if (v !== null && v !== undefined) { out[k].push([t, roundTo_(v, 3)]); any = true; }
    });
    var house = r.house !== undefined && r.house !== null ? r.house : (any ? vrmLoadKwh_(r) : null);
    if (house !== null) out.kwh.push([t, roundTo_(house, 3)]);
  });
  return out;
}

function feedVrmBlock_(todayStr) {
  var tz = 'Europe/Stockholm';
  var diag = feedReadDiag_();
  var hourly = readPart_('hourly/' + todayStr) || { rows: [] };
  // Dagar: från månadens början men minst 7 dagar bakåt (som launchern hämtade från VRM själv).
  var from = Utilities.formatDate(new Date(Date.now() - 7 * 86400000), tz, 'yyyy-MM-dd');
  if (from > todayStr.slice(0, 7) + '-01') from = todayStr.slice(0, 7) + '-01';
  var months = [from.slice(0, 7)];
  if (months[0] !== todayStr.slice(0, 7)) months.push(todayStr.slice(0, 7));
  var days = [];
  months.forEach(function (m) { days = days.concat((readPart_('daily/' + m) || { rows: [] }).rows); });
  days = days.filter(function (r) { return r.date >= from && r.solar !== undefined; });
  return {
    diagAt: diag ? diag.at : null,
    diag: diag ? diag.d : [],
    hours: feedSeries_(hourly.rows.filter(function (r) { return r.house !== undefined || r.solar !== undefined; }),
      function (r) { return Date.parse(r.from); }),
    days: feedSeries_(days, function (r) { return dayStartMs_(r.date); })
  };
}

/** Midnatt svensk tid för "yyyy-MM-dd" i millisekunder. */
function dayStartMs_(date) {
  var probe = new Date(date + 'T12:00:00Z');
  var offset = Utilities.formatDate(probe, 'Europe/Stockholm', 'XXX'); // "+01:00" eller "+02:00"
  return Date.parse(date + 'T00:00:00' + offset);
}

/** Tibber-blocket i samma form som Tibbers GraphQL-hem, så att launcherns befintliga kod kan läsa det. */
function feedTibberBlock_(todayStr) {
  var tz = 'Europe/Stockholm';
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  var all = prices.today.concat(prices.tomorrow || []);
  var t = Date.now(), cur = null;
  all.forEach(function (p) { if (Date.parse(p.t) <= t) cur = p; });
  var gp = function (p) { return { total: roundTo_(p.p, 4), startsAt: p.t, level: p.l }; };
  var yStr = Utilities.formatDate(new Date(Date.now() - 86400000), tz, 'yyyy-MM-dd');
  var hourly = [];
  [yStr, todayStr].forEach(function (d) {
    (readPart_('hourly/' + d) || { rows: [] }).rows.forEach(function (r) {
      if (r.kwh !== undefined && r.kwh !== null) hourly.push({ from: r.from, consumption: r.kwh, cost: r.cost === undefined ? null : r.cost });
    });
  });
  var daily = [];
  var monthStart = todayStr.slice(0, 7) + '-01';
  (readPart_('daily/' + todayStr.slice(0, 7)) || { rows: [] }).rows.forEach(function (r) {
    if (r.kwh !== undefined && r.kwh !== null && r.date >= monthStart) {
      daily.push({ from: Utilities.formatDate(new Date(dayStartMs_(r.date)), tz, "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"),
        consumption: r.kwh, cost: r.cost === undefined ? null : r.cost });
    }
  });
  var step = all.length > 1 ? (Date.parse(all[1].t) - Date.parse(all[0].t)) / 60000 : 60;
  return {
    quarter: step === 15,
    home: {
      appNickname: null,
      currentSubscription: { priceInfo: {
        current: cur ? Object.assign(gp(cur), { currency: 'SEK' }) : null,
        today: prices.today.map(gp),
        tomorrow: (prices.tomorrow || []).map(gp)
      } },
      hourly: { nodes: hourly },
      daily: { nodes: daily }
    }
  };
}

/** Timpriser (kr/kWh) de senaste 14 dygnen från hubbens timpartitioner (Tibbers enhetspris per timme). */
function feedHistoryBlock_() {
  var tz = 'Europe/Stockholm', nodes = [];
  for (var d = 14; d >= 0; d--) {
    var key = 'hourly/' + Utilities.formatDate(new Date(Date.now() - d * 86400000), tz, 'yyyy-MM-dd');
    (readPart_(key) || { rows: [] }).rows.forEach(function (r) {
      if (r.unitPrice !== undefined && r.unitPrice !== null) nodes.push({ total: roundTo_(r.unitPrice, 4), startsAt: r.from });
    });
  }
  return nodes;
}

/**
 * Generiska kort. Launchern ritar dem rakt av i Mitt Flöde, så nya tjänster i hubben syns utan ny launcher.
 * Fält: id, title, value, sub, level (good|warn|bad|info), icon, chart (tal), chartLabel, details [[etikett, värde]].
 */
function feedCards_(out) {
  var cards = [];
  var sv = function (x, d) { return x === null || x === undefined ? '–' : Number(x).toFixed(d).replace('.', ','); };
  var levelOf = function (l) { return { VERY_CHEAP: 'good', CHEAP: 'good', NORMAL: 'info', EXPENSIVE: 'warn', VERY_EXPENSIVE: 'bad' }[l] || 'info'; };
  var hm = function (iso) { return Utilities.formatDate(new Date(iso), 'Europe/Stockholm', 'HH:mm'); };
  if (out.price && out.price.now) {
    var c3 = out.price.cheapest && out.price.cheapest['3h'];
    cards.push({ id: 'hub.price', title: 'Elpris nu', value: Math.round(out.price.now.p * 100) + ' öre/kWh',
      sub: c3 ? 'Billigaste 3 h från ' + hm(c3.start) : null, level: levelOf(out.price.now.l), icon: 'bolt',
      chart: out.price.today.map(function (p) { return Math.round(p.p * 100); }), chartLabel: 'Pris idag (öre/kWh)',
      details: [['Snitt idag', Math.round(out.price.dayAvg * 100) + ' öre'], ['Lägst idag', Math.round(out.price.dayMin * 100) + ' öre'],
        ['Högst idag', Math.round(out.price.dayMax * 100) + ' öre']] });
  }
  if (out.today.usedKwh !== null || out.yesterday.usedKwh !== null) {
    var hasToday = out.today.usedKwh !== null;
    var day = hasToday ? out.today : out.yesterday;
    cards.push({ id: 'hub.farm', title: hasToday ? 'Gården idag' : 'Gården i går', value: sv(day.usedKwh, 1) + ' kWh',
      sub: day.costKr === null ? 'Kostnaden kommer i morgon' : sv(day.costKr, 2) + ' kr',
      level: 'info', icon: 'home',
      details: [['I går', sv(out.yesterday.usedKwh, 1) + ' kWh, ' + sv(out.yesterday.costKr, 2) + ' kr']] });
  }
  var v = out.victron;
  if (v.now) {
    var g = v.now.gridW;
    cards.push({ id: 'hub.victron', title: v.name, value: sv(v.now.soc, 0) + ' %',
      sub: 'Sol ' + sv(v.now.pvW, 0) + ' W · last ' + sv(v.now.loadW, 0) + ' W' + (g !== null && g > 30 ? ' · nät ' + g + ' W' : ''),
      level: out.stale ? 'warn' : (v.now.soc !== null && v.now.soc < 20 ? 'bad' : 'info'), icon: 'battery',
      details: [['Batteri', sv(v.now.batteryW, 0) + ' W'], ['Sol idag', sv(v.today.solarKwh, 1) + ' kWh'],
        ['Last idag', sv(v.today.loadKwh, 1) + ' kWh'],
        ['Från sol och batteri', v.today.selfPct === null ? '–' : v.today.selfPct + ' %']] });
  }
  return cards;
}

/* Månadsprognos för gårdens el (bara Tibber): hittills, prognos för hela månaden och samma månad i fjol.
   Prognosen = hela dagar hittills + snittet för de senaste (upp till 7) hela dagarna × återstående dagar. Första veckan i
   månaden räknas dagar ur förra månaden med i snittet. medRakning = även hela elräkningen med nätavgift (Elrakning.js). */
function feedPrognos_(todayStr, month, medRakning) {
  var y = +todayStr.slice(0, 4), m = +todayStr.slice(5, 7), dagar = new Date(y, m, 0).getDate(), idag = +todayStr.slice(8, 10);
  var rows = (month.rows || []).filter(function (r) { return r.date && r.date.slice(0, 7) === todayStr.slice(0, 7) && r.kwh !== undefined && r.kwh !== null; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var hela = rows.filter(function (r) { return r.date < todayStr && r.cost !== undefined && r.cost !== null; });
  var sum = function (list, f) { return list.reduce(function (a, r) { return a + (Number(f(r)) || 0); }, 0); };
  var hittillsKr = sum(rows, function (r) { return r.cost; }), hittillsKwh = sum(rows, function (r) { return r.kwh; });
  var senaste = hela.slice(-7);
  if (senaste.length < 7) {
    var fore = (readPart_('daily/' + elManadFore_(todayStr.slice(0, 7))) || { rows: [] }).rows.filter(function (r) { return r.kwh != null && r.cost != null; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (fore.length) senaste = fore.slice(senaste.length - 7).concat(senaste);
  }
  var snittKr = senaste.length ? sum(senaste, function (r) { return r.cost; }) / senaste.length : null;
  var snittKwh = senaste.length ? sum(senaste, function (r) { return r.kwh; }) / senaste.length : null;
  var rest = dagar - hela.length;
  var prognosKr = snittKr === null ? null : sum(hela, function (r) { return r.cost; }) + snittKr * rest;
  var prognosKwh = snittKwh === null ? null : sum(hela, function (r) { return r.kwh; }) + snittKwh * rest;
  // Samma månad i fjol (ligger i arkivet när den är äldre än ARCHIVE_DAYS).
  // Sparas en timme, även när månaden saknas: annars letas filen upp på Drive i varje anrop.
  var fKey = 'daily/' + (y - 1) + '-' + todayStr.slice(5, 7);
  var fjol = cached_(feedFjolNyckel_(todayStr), 3600, function () { return readPart_(fKey) || readPart_(fKey, true); });
  var fRows = fjol && fjol.rows ? fjol.rows.filter(function (r) { return r.kwh !== undefined && r.kwh !== null; }) : [];
  var ifjol = null;
  if (fRows.length >= 20) {
    var fHitt = fRows.filter(function (r) { return +String(r.date).slice(8, 10) <= idag; });
    ifjol = {
      kr: roundTo_(sum(fRows, function (r) { return r.cost; }), 0), kwh: roundTo_(sum(fRows, function (r) { return r.kwh; }), 0),
      hittillsKr: roundTo_(sum(fHitt, function (r) { return r.cost; }), 0), hittillsKwh: roundTo_(sum(fHitt, function (r) { return r.kwh; }), 0),
      dagKr: fRows.map(function (r) { return roundTo_(r.cost, 1); })
    };
  }
  var ut = {
    manad: todayStr.slice(0, 7), dagar: dagar, dagarGatt: idag, helaDagar: hela.length,
    hittillsKr: roundTo_(hittillsKr, 0), hittillsKwh: roundTo_(hittillsKwh, 0),
    prognosKr: prognosKr === null ? null : roundTo_(prognosKr, 0), prognosKwh: prognosKwh === null ? null : roundTo_(prognosKwh, 0),
    snittKrDag: snittKr === null ? null : roundTo_(snittKr, 1),
    dagKr: rows.map(function (r) { return roundTo_(r.cost, 1); }),
    ifjol: ifjol
  };
  if (medRakning) {
    try { ut.rakning = elRakning_(ut, elRakningar_(), function (ym) { return ym === fKey.slice(6) ? fjol : readPart_('daily/' + ym); }); } catch (e) { ut.rakning = null; }
  }
  return ut;
}

/* Budgetblocket räknas om högst en gång i kvarten (ekonomin ändras bara vid import). */
function feedBudget_() {
  var hit = cacheText_('feed:budget3');
  if (hit) return JSON.parse(hit);
  var b = ekoBudgetFeed_();
  CacheService.getScriptCache().put('feed:budget3', JSON.stringify(b), 900);
  return b;
}

// ===== Elrakning.js =====
/**
 * Vad elräkningen blir (Niklas 2026-12-27): elen från Tibber plus elnätet från Vattenfall.
 *
 * Nätavgiften finns inte i Tibbers API. Den räknas ur de räkningar som betalats, de ligger i ekonomin (EkoData.js).
 * Räkningen betalas månaden efter: det som dras mellan den 16:e och den 15:e gäller månaden före.
 * Bara summan per månad används, inget annat ur ekonomin lämnar den här filen.
 */

/* Det som varje kWh kostar hos elnätet: Vattenfalls enkeltariff och energiskatten, med moms. Räkningen i botten är den
 * senast betalda, så det här gäller bara skillnaden i förbrukning mellan månaderna. */
var ELNAT_KR_KWH_ = 0.9;
var EL_RAKNINGAR_NYCKEL_ = 'elrakningar1';

/** Månaden som en betalning gäller: "2026-12-26" → "2026-11", "2026-03-01" → "2026-01". */
function elRakningManad_(datum) {
  var d = new Date(datum + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 15);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
}

/** Betalda räkningar per månad ur transaktionerna: { "2026-11": { el, nat } } i kronor. */
function elRakningarUr_(trans) {
  var ut = {};
  trans.personer.reduce(function (a, p) { return a.concat(p.rader); }, []).concat(trans.gemensam || []).forEach(function (r) {
    var slag = /^\W*vattenfall/i.test(r[1]) ? 'nat' : /^\W*tibber/i.test(r[1]) ? 'el' : '';
    if (!slag || !(r[5] < 0) || r[10]) return;
    var m = elRakningManad_(r[0]), o = ut[m] || (ut[m] = {});
    o[slag] = (o[slag] || 0) - r[5];
  });
  return ut;
}

/** Sparas en timme. Tomt när ekonomin inte svarar, och då försöker nästa anrop igen. */
function elRakningar_() {
  try {
    var hit = cacheText_(EL_RAKNINGAR_NYCKEL_);
    if (hit) return JSON.parse(hit);
    var ut = elRakningarUr_(ekoTransaktioner_({}));
    CacheService.getScriptCache().put(EL_RAKNINGAR_NYCKEL_, JSON.stringify(ut), 3600);
    return ut;
  } catch (e) { return {}; }
}

function elManadFore_(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 2, 15)).toISOString().slice(0, 7); }
function elDagar_(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate(); }

/** Månadens förbrukning och kostnad ur dagsdatan. Saknas högst hälften av dagarna räknas de som en snittdag, annars null. */
function elManadUrDagar_(ym, part) {
  var rader = ((part && part.rows) || []).filter(function (r) { return r.kwh != null && r.cost != null; }), dagar = elDagar_(ym);
  if (rader.length * 2 < dagar) return null;
  var s = function (k) { return rader.reduce(function (a, r) { return a + Number(r[k]); }, 0) / rader.length * dagar; };
  return { kwh: s('kwh'), kr: s('cost') };
}

/**
 * Räkningen för månaden. p = feedPrognos_, rakningar = elRakningar_(), las(ym) = månadens dagsdata.
 * nat är null när ingen betald nätavgift hittas, då är summan bara elen.
 */
function elRakning_(p, rakningar, las) {
  if (p.prognosKr === null) return null;
  var senast = Object.keys(rakningar).filter(function (m) { return rakningar[m].nat && m < p.manad; }).sort().pop();
  // Äldre än ett halvår säger för lite om i dag
  if (senast) for (var g = p.manad, i = 0; i < 6 && g !== senast; i++) g = elManadFore_(g);
  if (senast && g !== senast) senast = null;
  var bas = senast ? elManadUrDagar_(senast, las(senast)) : null;
  var nat = function (kwh) {
    if (!senast) return null;
    return Math.max(0, rakningar[senast].nat + (bas && kwh != null ? (kwh - bas.kwh) * ELNAT_KR_KWH_ : 0));
  };
  /** En tidigare månad: betald räkning om båda finns, annars räknad ur dagarna. */
  var tidigare = function (ym) {
    var r = rakningar[ym] || {};
    if (r.el && (r.nat || !senast)) return { manad: ym, kr: Math.round(r.el + (senast ? r.nat : 0)), betald: true };
    var d = elManadUrDagar_(ym, las(ym));
    if (!d) return null;
    return { manad: ym, kr: Math.round(d.kr + (senast ? r.nat || nat(d.kwh) : 0)), betald: false };
  };
  var natKr = nat(p.prognosKwh), hittills = p.hittillsKr + (natKr || 0) * p.helaDagar / p.dagar;
  return {
    kr: Math.round(p.prognosKr + (natKr || 0)), elKr: p.prognosKr, natKr: natKr === null ? null : Math.round(natKr),
    hittillsKr: Math.round(hittills),
    forra: tidigare(elManadFore_(p.manad)),
    ifjol: tidigare((+p.manad.slice(0, 4) - 1) + p.manad.slice(4))
  };
}

/** Prognosen med räkningen, för kortet på Översikt (apiOversikt_). Alla inloggade i hubben ser ekonomin. */
function elRakningOversikt_() {
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  var p = feedPrognos_(idag, readPart_('daily/' + idag.slice(0, 7)) || { rows: [] }, true);
  return { manad: p.manad, dagar: p.dagar, dagarGatt: p.dagarGatt, helaDagar: p.helaDagar, prognosKwh: p.prognosKwh, rakning: p.rakning };
}

// ===== Launcher.js =====
/**
 * Bygg APK till GK Launcher från hubben. Bara ägaren (HUB_AGARE, annars HUB_FORSTA_ANVANDARE / "niklas").
 *
 * Hubben har ingen GitHub-token. Den anropar launcherns admin-backend (bygg-kroken), som flyttar fram
 * main till dev på samma sätt som "Bygg APK" på admin-sidan och kopierar den färdiga APK:n till Drive-mappen
 * där telefonen hämtar uppdateringar.
 *
 * Script Properties:
 *   LAUNCHER_ADMIN_URL  launcherns Apps Script-adress (https://script.google.com/macros/s/…/exec)
 *   LAUNCHER_BUILD_KEY  samma värde som BUILD_KEY i launcherns skript (minst 32 tecken)
 */

function hubOwner_() {
  return normalizeUser_(prop_('HUB_AGARE')) || normalizeUser_(prop_('HUB_FORSTA_ANVANDARE')) || 'niklas';
}

function requireOwner_(session) {
  if (!session || session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan göra det här');
}

function launcherHookRaw_(op, extra) {
  var url = prop_('LAUNCHER_ADMIN_URL');
  var key = prop_('LAUNCHER_BUILD_KEY');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || key.length < 32) {
    throw httpError_(400, 'Bygg APK är inte inställt (LAUNCHER_ADMIN_URL och LAUNCHER_BUILD_KEY)');
  }
  var res = UrlFetchApp.fetch(url + '?action=buildHook', {
    method: 'post', contentType: 'text/plain;charset=utf-8',
    payload: JSON.stringify(Object.assign({ key: key, op: op }, extra || {})), muteHttpExceptions: true, followRedirects: true
  });
  var body;
  try { body = JSON.parse(res.getContentText()); } catch (e) { throw httpError_(502, 'Launcherns backend svarade inte med JSON (' + res.getResponseCode() + ')'); }
  return body;
}

function launcherFel_(fel) {
  return fel === 'bad key' ? 'Launcherns backend godtog inte nyckeln'
    : fel === 'unknown op' ? 'Launcherns backend är för gammal: tryck Publicera backend på admin-sidan' : 'Launcherns backend: ' + fel;
}

function launcherHook_(op, extra) {
  var body = launcherHookRaw_(op, extra);
  if (!body.ok) throw httpError_(502, launcherFel_(body.error));
  return op === 'pairHub' ? { paired: !!body.paired } : launcherBuildView_(body.build);
}

/** Bara det webben visar. */
function launcherBuildView_(b) {
  b = b || {};
  return {
    configured: true,
    run: b.run ? { number: b.run.number, status: b.run.status, conclusion: b.run.conclusion, created: b.run.created || null, updated: b.run.updated, url: b.run.url, sha: b.run.sha || null } : null,
    ahead: b.ahead === undefined ? null : b.ahead,
    pending: (b.pending || []).slice(0, 15),
    devVersion: b.devVersion || null,
    latestRelease: b.latestRelease || null,
    synced: b.synced || null,
    syncError: b.syncError || null
  };
}

function apiLauncherBuildStatus_(session) {
  requireOwner_(session);
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false };
  return launcherHook_('status');
}

/**
 * Kopplar telefonerna till hubben: skickar hubbens adress och FEED_KEY till launcherns admin-backend,
 * som lägger dem i telefonernas config. Adressen kommer från webbsidan (den adress den själv använder).
 */
function apiLauncherPair_(session, params) {
  requireOwner_(session);
  var url = String((params && params.url) || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw httpError_(400, 'Ogiltig hubbadress');
  var feedKey = prop_('FEED_KEY');
  if (feedKey.length < 32) throw httpError_(400, 'FEED_KEY saknas eller är kortare än 32 tecken');
  return launcherHook_('pairHub', { url: url, feedKey: feedKey });
}

function apiLauncherBuild_(session) {
  requireOwner_(session);
  CacheService.getScriptCache().remove('launcher:bygge');
  return launcherHook_('build');
}

/**
 * Förloppsindikatorn i menyn (Niklas 2026-12-20): pågående APK-bygge, bara ägaren.
 * Svaret cachas kort så att flera flikar/enheter delar på samma anrop. Är launcherns backend för gammal
 * för "progress" används "status" (utan steg och uppskattning), tills Publicera backend har tryckts.
 */
function apiLauncherBygge_(session) {
  var ut = launcherBygge_(session);
  // Den beställda nedstängningen av datorn (Dator.js) cachas inte med resten: den ska synas direkt. null = ingen beställd.
  try { ut.av = datorAvLage_(); ut.pc = datorPc_(); } catch (e) { console.error('Dator: ' + e.message); }
  return ut;
}

function launcherBygge_(session) {
  requireOwner_(session);
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false };
  var cache = CacheService.getScriptCache(), hit = cache.get('launcher:bygge');
  if (hit) return JSON.parse(hit);
  var body = launcherHookRaw_('progress'), out, ttl;
  if (body.ok && body.progress) {
    var p = body.progress, r = p.run;
    out = { configured: true, run: r ? { number: r.number, status: r.status, conclusion: r.conclusion, title: r.title || '',
      started: r.started, updated: r.updated, url: r.url } : null, est: p.est || null, step: p.step || null, 'var': p.runner || null,
      dator: p.dator ? { runner: p.dator.runner ? { online: !!p.dator.runner.online, busy: !!p.dator.runner.busy } : null, egen: p.dator.egen, reserv: p.dator.reserv || null, error: byggdatorFel_(p.dator.error),
        ko: Array.isArray(p.dator.ko) ? p.dator.ko.slice(0, 20) : null } : null };
  } else if (body.error === 'unknown op') {
    var b = launcherHook_('status'), rr = b.run;
    out = { configured: true, old: true, run: rr ? { number: rr.number, status: rr.status, conclusion: rr.conclusion, title: '',
      started: rr.created, updated: rr.updated, url: rr.url } : null, est: null, step: null };
  } else {
    throw httpError_(502, body.error === 'bad key' ? 'Launcherns backend godtog inte nyckeln' : 'Launcherns backend: ' + body.error);
  }
  ttl = out.run && out.run.status !== 'completed' ? 15 : 45;
  cache.put('launcher:bygge', JSON.stringify(out), ttl);
  return out;
}

/** Varför byggdatorns status inte gick att läsa: 'ratt' = nyckeln får inte läsa den, 'nyckel' = ogiltig, 'grans' = för många frågor, annars GitHubs felkod. null = inget fel. */
function byggdatorFel_(fel) {
  if (!fel) return null;
  var kod = (/svarade (\d{3})/.exec(fel) || [])[1];
  if (/rate limit/i.test(fel) || kod === '429') return 'grans';
  return kod === '403' || kod === '404' ? 'ratt' : kod === '401' ? 'nyckel' : kod || 'fel';
}

/**
 * Kopierar varje färdigt APK-bygge till Drive av sig självt (Niklas 2026-12-22). Körs av tidstriggern i
 * jobGithubUpdate, var 5:e minut. Launcherns "progress" är ett lätt anrop; "status", som gör själva kopian,
 * anropas bara när det senaste bygget är klart och inte redan har bekräftats i Drive. Fel stoppar aldrig triggern.
 */
function launcherAutoSync_() {
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return;
  var cache = CacheService.getScriptCache();
  try {
    var body = launcherHookRaw_('progress');
    if (!body.ok) throw new Error(body.error || 'okänt fel');
    var run = body.progress && body.progress.run;
    if (!run || run.status !== 'completed' || run.conclusion !== 'success') return jobbBra_('launcher', false);
    if (cache.get('launcher:drive') === String(run.number)) return jobbBra_('launcher', true);
    var b = launcherHook_('status');
    if (b.syncError) throw new Error(b.syncError);
    if (!b.synced) return jobbBra_('launcher', false);
    if (!b.synced.already) logJob_('launcher', 'OK', b.synced.name + ' kopierad till Drive');
    jobbBra_('launcher', true, !b.synced.already);
    // Är releasen inte synlig än fås förra bygget tillbaka: försök då igen vid nästa körning.
    if (b.synced.name.slice(-('-b' + run.number + '.apk').length) === '-b' + run.number + '.apk') {
      cache.put('launcher:drive', String(run.number), 21600);
    }
  } catch (err) {
    jobbFel_('launcher', err, 'Kopia till Drive: ');
  }
}

// ===== Alerts.js =====
/**
 * Larm för solcellsinstallationen (Victron). Bara läsning:
 * larmen tittar på nu-läget och styr aldrig något.
 *
 * Regler (gränser kan ändras i Script Properties):
 *   soc_low      batteriet under LARM_SOC_LAG % (standard 30) = varning, under LARM_SOC_KRITISK % (15) = kritiskt.
 *                Släpper först när batteriet är 5 procentenheter över varningsgränsen.
 *   vrm_offline  anläggningen har inte rapporterat till VRM på LARM_OFFLINE_MIN minuter (30),
 *                eller VRM har inte gått att nå på lika länge.
 * Ett larm meddelas när det uppstår, när det blir värre, var 6:e timme medan det pågår och när det släpper.
 * Aktiva larm sparas i Script Property LARM_STATE och visas i status (och kan läsas av feeden via activeAlerts_).
 */

var ALERT_REPEAT_MS_ = 6 * 3600000;

function checkAlerts_(now) {
  var props = PropertiesService.getScriptProperties();
  var socLow = Number(props.getProperty('LARM_SOC_LAG')) || 30;
  var socCrit = Number(props.getProperty('LARM_SOC_KRITISK')) || 15;
  var offlineMs = (Number(props.getProperty('LARM_OFFLINE_MIN')) || 30) * 60000;
  if (!props.getProperty('VRM_TOKEN')) return;

  var state = alertState_();
  var t = Date.now();
  var v = now && now.vrm;

  // Batteri
  var soc = v && v.batterySoc;
  if (soc !== null && soc !== undefined) {
    var level = soc < socCrit ? 'kritiskt' : soc < socLow ? 'varning' : null;
    var cleared = soc >= socLow + 5;
    updateAlert_(state, 'soc_low', level, cleared,
      'Solcellsbatteriet är ' + Math.round(soc) + ' %' + (v.batteryPower !== null && v.batteryPower < 0
        ? ' och laddar ur med ' + Math.round(-v.batteryPower) + ' W' : ''), t);
  }

  // Tystnad: senaste rapport från anläggningen, eller hur länge VRM har varit onåbart
  var lastSeen = v && v.dataAt ? Date.parse(v.dataAt) : null;
  if (!v) {
    state._vrmFailSince = state._vrmFailSince || t;
    lastSeen = state._lastSeen || state._vrmFailSince;
  } else {
    delete state._vrmFailSince;
    if (lastSeen) state._lastSeen = lastSeen;
  }
  var silentMs = lastSeen ? t - lastSeen : 0;
  updateAlert_(state, 'vrm_offline', silentMs > offlineMs ? 'kritiskt' : null, silentMs <= offlineMs,
    silentMs <= offlineMs ? 'Victron rapporterar igen'
    : v ? 'Victron har inte rapporterat sedan ' + fmtTime_(lastSeen)
      : 'VRM går inte att nå sedan ' + fmtTime_(lastSeen) + (now && now.vrmError ? ' (' + now.vrmError + ')' : ''), t);

  saveAlertState_(state);
}

function updateAlert_(state, id, level, cleared, msg, t) {
  var a = state[id];
  if (level) {
    var rank = { varning: 1, kritiskt: 2 };
    if (!a) {
      a = state[id] = { id: id, level: level, since: new Date(t).toISOString(), msg: msg };
      notifyAlert_(a, 'nytt');
      a.notifiedAt = t;
    } else {
      var worse = rank[level] > rank[a.level];
      a.level = worse ? level : a.level;
      a.msg = msg;
      if (worse || t - (a.notifiedAt || 0) > ALERT_REPEAT_MS_) {
        notifyAlert_(a, worse ? 'värre' : 'pågår');
        a.notifiedAt = t;
      }
    }
  } else if (a && cleared) {
    a.msg = msg;
    notifyAlert_(a, 'över');
    delete state[id];
  }
}

/** Kanal för meddelanden. Loggar alltid i loggarket; fler kanaler (mejl, launcher) kopplas in här. */
function notifyAlert_(alert, event) {
  var text = (event === 'över' ? 'Larm över: ' : 'LARM (' + alert.level + '): ') + alert.msg;
  logJob_('larm', event === 'över' ? 'OK' : 'LARM', text);
}

/** Aktiva larm, utan interna fält. */
function activeAlerts_() {
  var state = alertState_();
  return Object.keys(state).filter(function (k) { return k.charAt(0) !== '_'; }).map(function (k) {
    var a = state[k];
    return { id: a.id, level: a.level, since: a.since, msg: a.msg };
  });
}

function alertState_() {
  var raw = PropertiesService.getScriptProperties().getProperty('LARM_STATE');
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function saveAlertState_(state) {
  var props = PropertiesService.getScriptProperties();
  var text = JSON.stringify(state);
  if (props.getProperty('LARM_STATE') !== text) props.setProperty('LARM_STATE', text);
}

function fmtTime_(ms) {
  return ms ? Utilities.formatDate(new Date(ms), 'Europe/Stockholm', 'd MMM HH:mm') : 'okänd tid';
}

// ===== Admin.js =====
/**
 * Inställningar för ägaren: användare och nycklar, utan att öppna Apps Script.
 *
 * Säkerhet:
 *  - Varje åtgärd här kräver att den inloggade är ägaren (HUB_AGARE, annars första användaren). Kontrolleras här
 *    på servern, inte bara genom att webbsidan döljer knapparna.
 *  - Inloggad som ägare räcker (Niklas val 2026-12-16), inget extra lösenord.
 *  - Nycklar kan bara skrivas, aldrig läsas tillbaka: sidan får veta om en nyckel är satt och dess sista 4 tecken.
 *  - Bara nycklarna i ADMIN_KEYS_ kan ändras. Ägare, kodversion, deployment och liknande kan inte ändras härifrån.
 *  - Varje ändring loggas (vem, vad, när) i fliken logg i Import-bladet. Värden loggas aldrig.
 */
var ADMIN_KEYS_ = Object.freeze({
  TIBBER_TOKEN: { label: 'Tibber-token', secret: true, re: /^[\w.-]{20,200}$/, required: true },
  TIBBER_HOME_ID: { label: 'Tibber hem-id (valfritt)', re: /^[0-9a-f-]{36}$/i },
  VRM_TOKEN: { label: 'VRM-token (läsbehörig användare)', secret: true, re: /^[\w.-]{20,300}$/, required: true },
  VRM_INSTALLATION_ID: { label: 'VRM installations-id', re: /^\d{1,12}$/, required: true },
  FEED_KEY: { label: 'Nyckel för launcher-feeden', secret: true, re: /^\S{32,200}$/, generate: true },
  GITHUB_TOKEN: { label: 'GitHub-token (bara läsrätt)', secret: true, re: /^(github_pat_|ghp_)[\w]{20,300}$/ },
  LAUNCHER_ADMIN_URL: { label: 'GK Launchers admin-backend', re: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/ },
  LAUNCHER_BUILD_KEY: { label: 'Byggnyckel till GK Launcher', secret: true, re: /^\S{32,200}$/ },
  NEDIS_USER_CODE: { label: 'Smart Life användarkod (för Nedis-inloggning)', re: /^[A-Za-z0-9]{4,40}$/ },
  NEDIS_TILLATNA: { label: 'Nedis-enheter som får styras (id, kommaseparerade)', re: /^[A-Za-z0-9]{6,40}(,[A-Za-z0-9]{6,40}){0,49}$/ },
  AIRTHINGS_CLIENT_ID: { label: 'Airthings client id', re: /^[\w-]{8,100}$/ },
  AIRTHINGS_CLIENT_SECRET: { label: 'Airthings client secret', secret: true, re: /^\S{8,300}$/ },
  TRAFIKVERKET_NYCKEL: { label: 'Trafikverket, nyckel till öppna API:et (trafik och väglag)', secret: true, re: /^[\w-]{20,100}$/ },
  HEM_PLATS: { label: 'Hemmets läge för trafik och solprognos, "lat, lon" (valfritt, annars adressen hos Tibber)', re: /^(5[5-9]|6\d)(\.\d+)?\s*,\s*(1\d|2[0-4])(\.\d+)?$/ },
  TRAFIK_RESOR: { label: 'Till och från jobbet, "Namn 07:00-16:00 lat,lon väg 1 2" eller "Namn kalender lat,lon väg 1 2", semikolon mellan personerna', re: /^[^<>"&]{8,400}$/ },
  HEM_LAN: { label: 'Hemmets län för krisinformation, t.ex. "Uppsala län" (valfritt)', re: /^[A-Za-zÅÄÖåäö ]{3,30} län$/ },
  KALENDER_ICS: { label: 'Kalender till launchern och kortet Till och från jobbet (hemlig iCal-adress)', secret: true, re: /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\/\s?#]+\/private-[0-9a-f]+\/basic\.ics$/ },
  // Hela innehållet i Firebases två filer (Brand.js). Radbrytningar försvinner i fältet, men filerna är giltiga ändå.
  FIREBASE_NYCKEL: { label: 'Firebase, tjänstkontots nyckelfil (brandlarmet i appen)', secret: true, re: /^\{(?=[\s\S]*"private_key")(?=[\s\S]*"client_email")(?=[\s\S]*"project_id")[\s\S]{500,4500}\}$/ },
  FIREBASE_APP: { label: 'Firebase, google-services.json (brandlarmet i appen)', secret: true, re: /^\{(?=[\s\S]*"mobilesdk_app_id")(?=[\s\S]*"se\.grutek\.savidden")[\s\S]{200,8000}\}$/ },
  GOOGLE_KONTAKT_ID: { label: 'Google-kontakter, klient-id (Mobilkontroll, Kontakter)', re: /^\d+-[\w]+\.apps\.googleusercontent\.com$/ },
  GOOGLE_KONTAKT_HEMLIG: { label: 'Google-kontakter, klienthemlighet', secret: true, re: /^[\w-]{20,100}$/ },
  NEDIS_KAMEROR: { label: 'Nedis-kameror som får visas (id, kommaseparerade)', re: /^[A-Za-z0-9]{6,40}(,[A-Za-z0-9]{6,40}){0,19}$/ }
});

function requireAdminUnlocked_(session) {
  requireOwner_(session);
}

function adminAudit_(session, text) {
  logJob_('admin', 'ÄNDRING', session.user + ': ' + text);
}

/** Översikt: användare och vilka nycklar som är satta. Inga värden lämnar servern. */
function apiAdminOverview_(session) {
  requireOwner_(session);
  var all = PropertiesService.getScriptProperties().getProperties();
  var owner = hubOwner_(), sessions = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    try { var s = JSON.parse(all[k]); if (s.exp > Date.now()) { var u = sessionUser_(s); sessions[u] = (sessions[u] || 0) + 1; } } catch (e) { /* trasig */ }
  });
  var users = Object.keys(all).filter(function (k) { return k.indexOf('HUB_HASH_') === 0; }).map(function (k) {
    var name = k.slice('HUB_HASH_'.length);
    return { name: name, owner: name === owner, devices: sessions[name] || 0 };
  }).sort(function (a, b) { return a.owner === b.owner ? a.name.localeCompare(b.name, 'sv') : (a.owner ? -1 : 1); });
  var keys = Object.keys(ADMIN_KEYS_).map(function (k) {
    var def = ADMIN_KEYS_[k], v = all[k] || '';
    return {
      key: k, label: def.label, secret: !!def.secret, required: !!def.required, generate: !!def.generate,
      set: !!v, hint: v ? (def.secret ? '…' + v.slice(-4) : v) : null
    };
  });
  return { users: users, keys: keys, settings: adminSettingsList_(all), unlocked: true, me: session.user };
}

/** Lägg till användare eller byt lösenord. Användarens andra enheter loggas ut. */
function apiAdminSetUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  if (!USER_RE_.test(name)) throw httpError_(400, 'Namnet får ha bokstäver, siffror, mellanslag och . _ - (2–30 tecken)');
  var pw = typeof params.password === 'string' ? params.password : '';
  if (pw.length < 10 || pw.length > 200) throw httpError_(400, 'Lösenordet måste vara 10–200 tecken');
  var props = PropertiesService.getScriptProperties();
  var existed = !!props.getProperty('HUB_HASH_' + name);
  var salt = Utilities.getUuid().replace(/-/g, '');
  props.setProperty('HUB_HASH_' + name, salt + ':' + passwordHash_(salt, pw));
  logoutUser_(props, name, name === session.user ? session.key : null);
  adminAudit_(session, existed ? 'bytte lösenord för "' + name + '"' : 'lade till användaren "' + name + '"');
  return apiAdminOverview_(session);
}

/** Ta bort en användare. Ägaren kan inte tas bort härifrån. */
function apiAdminDeleteUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  if (name === hubOwner_()) throw httpError_(400, 'Ägaren kan inte tas bort');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('HUB_HASH_' + name)) throw httpError_(404, 'Användaren finns inte');
  props.deleteProperty('HUB_HASH_' + name);
  logoutUser_(props, name);
  adminAudit_(session, 'tog bort användaren "' + name + '"');
  return apiAdminOverview_(session);
}

/** Logga ut alla enheter för en användare (utom den här enheten om det är du själv). */
function apiAdminLogoutUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  logoutUser_(PropertiesService.getScriptProperties(), name, name === session.user ? session.key : null);
  adminAudit_(session, 'loggade ut enheterna för "' + name + '"');
  return apiAdminOverview_(session);
}

/** Sätt, generera eller ta bort en nyckel i vitlistan. Värdet skickas aldrig tillbaka. */
function apiAdminSetKey_(session, params) {
  requireAdminUnlocked_(session);
  var key = String(params.key || '');
  if (!Object.prototype.hasOwnProperty.call(ADMIN_KEYS_, key)) throw httpError_(400, 'Den nyckeln kan inte ändras här');
  var def = ADMIN_KEYS_[key], props = PropertiesService.getScriptProperties(), what;
  if (params.generate) {
    if (!def.generate) throw httpError_(400, 'Den nyckeln kan inte genereras');
    var v = '';
    while (v.length < 48) v += Utilities.getUuid().replace(/-/g, '');
    props.setProperty(key, v.slice(0, 48));
    what = 'genererade ny ' + key;
  } else if (params.value === '' || params.value === null) {
    if (def.required) throw httpError_(400, key + ' behövs och kan inte tas bort');
    props.deleteProperty(key);
    what = 'tog bort ' + key;
  } else {
    var value = typeof params.value === 'string' ? params.value.trim() : '';
    if (!def.re.test(value) || (key === 'TRAFIK_RESOR' && !value.split(';').every(function (d) { return TRAFIK_RESA_RE_.test(d.trim()); }))) throw httpError_(400, def.label + ': värdet ser inte rätt ut');
    props.setProperty(key, value);
    what = 'ändrade ' + key;
  }
  // Rensa cachade svar som byggts med den gamla nyckeln
  CacheService.getScriptCache().removeAll(['tibber:homeId', 'tibber:prices', 'vrm:diag', 'kalender:ics'].concat(AIRTHINGS_CACHE_NYCKLAR_));
  oppnaDataRensa_();
  if (key === 'FIREBASE_NYCKEL') CacheService.getScriptCache().remove('brand:token');
  if (key === 'AIRTHINGS_CLIENT_ID') props.deleteProperty('AIRTHINGS_ACCOUNT_ID');
  adminAudit_(session, what);
  return apiAdminOverview_(session);
}

/** Nyckel, läge eller avstånd har ändrats: hämta öppna data på nytt (Trafik.js, Kris.js, Solprognos.js, Pollen.js, Vader.js, Plats.js). */
function oppnaDataRensa_() {
  var alla = PLATS_CACHE_.concat(TRAFIK_CACHE_, KRIS_CACHE_, SOLPROGNOS_CACHE_, POLLEN_CACHE_, VADER_CACHE_);
  CacheService.getScriptCache().removeAll(alla.concat(alla.map(function (k) { return k + ':ok'; })));
}

/** De senaste ändringarna och inloggningsspärrarna (från fliken logg). */
function apiAdminLog_(session) {
  requireOwner_(session);
  var sh = sheet_('import', 'logg'), last = sh.getLastRow();
  if (last < 2) return [];
  var n = Math.min(500, last - 1);
  return sh.getRange(last - n + 1, 1, n, 4).getValues().filter(function (r) {
    return r[1] === 'admin' || r[1] === 'inloggning';
  }).slice(-50).reverse().map(function (r) {
    return { at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), job: r[1], status: r[2], text: r[3] };
  });
}

/* ---------- Övriga inställningar (inga hemligheter, värdena visas) ---------- */

var ADMIN_SETTINGS_ = Object.freeze({
  SYNK_IMPORT_TIM: { group: 'Synk', label: 'Hämta historik från Tibber och VRM, var', unit: 'tim', options: [1, 2, 4, 6], dflt: 1, triggers: true },
  SYNK_NU_MIN: { group: 'Synk', label: 'Uppdatera läget just nu (och kolla efter ny kod), var', unit: 'min', options: [5, 10, 15, 30], dflt: 5, triggers: true },
  WEBB_SYNK_MIN: { group: 'Synk', label: 'Webbsidan hämtar ny historik, var', unit: 'min', options: [5, 15, 30, 60], dflt: 15 },
  ARCHIVE_DAYS: { group: 'Synk', label: 'Flytta data till arkivet efter', unit: 'dagar', min: 90, max: 3650, dflt: 365 },
  LARM_SOC_LAG: { group: 'Larm', label: 'Varning när batteriet är under', unit: '%', min: 5, max: 90, dflt: 30 },
  LARM_SOC_KRITISK: { group: 'Larm', label: 'Kritiskt när batteriet är under', unit: '%', min: 1, max: 80, dflt: 15 },
  LARM_OFFLINE_MIN: { group: 'Larm', label: 'Larma när VRM varit tyst i', unit: 'minuter', min: 10, max: 1440, dflt: 30 },
  REGLER_MIN: { group: 'Synk', label: 'Automationsreglerna kollar enheterna, var', unit: 'min', options: [1, 5], dflt: 1, triggers: true },
  FEED_MAX_PER_TIMME: { group: 'Mobiler', label: 'Högst antal anrop från telefonerna per timme', unit: 'anrop', min: 10, max: 600, dflt: 60 },
  FEED_GAMMAL_MIN: { group: 'Mobiler', label: 'Telefonerna visar "gammal data" efter', unit: 'minuter', min: 2, max: 120, dflt: 10 },
  TRAFIK_RADIE_KM: { group: 'Experiment', label: 'Visa trafik och väglag inom', unit: 'km från hemmet', min: 5, max: 150, dflt: 30 },
  FEED_EKONOMI: { group: 'Ekonomi', label: 'Skicka månadens budget till telefonerna (0 = av, 1 = på)', options: [0, 1], dflt: 1 },
  EKO_KONFIG: { group: 'Ekonomi', label: 'Ekonomins kalkylark (JSON med gemensam och personer)', json: true }
});

/** Inställningar som webbsidan behöver (alla inloggade). */
function clientSettings_() {
  return { nuMin: settingNum_('SYNK_NU_MIN', 5, 1, 30), webbSynkMin: settingNum_('WEBB_SYNK_MIN', 15, 5, 60) };
}

function adminSettingsList_(all) {
  return Object.keys(ADMIN_SETTINGS_).map(function (k) {
    var d = ADMIN_SETTINGS_[k], raw = all[k];
    return {
      key: k, group: d.group, label: d.label, unit: d.unit || null, options: d.options || null,
      min: d.min == null ? null : d.min, max: d.max == null ? null : d.max, json: !!d.json,
      dflt: d.dflt == null ? null : d.dflt,
      value: d.json ? (raw || '') : (raw ? Number(raw) : null)
    };
  });
}

/** Sätt en inställning (tomt värde = standard). Ändrade intervall skapar om schemat direkt. */
function apiAdminSetSetting_(session, params) {
  requireAdminUnlocked_(session);
  var key = String(params.key || '');
  if (!Object.prototype.hasOwnProperty.call(ADMIN_SETTINGS_, key)) throw httpError_(400, 'Den inställningen finns inte');
  var d = ADMIN_SETTINGS_[key], props = PropertiesService.getScriptProperties();
  var v = params.value, text;
  if (v === '' || v === null || v === undefined) {
    props.deleteProperty(key);
    text = key + ' = standard';
  } else if (d.json) {
    var obj;
    try { obj = JSON.parse(String(v)); } catch (e) { throw httpError_(400, 'Inte giltig JSON'); }
    if (key === 'EKO_KONFIG' && (!obj || !obj.gemensam || !Array.isArray(obj.personer) || !obj.personer.length)) {
      throw httpError_(400, 'EKO_KONFIG behöver "gemensam" och minst en i "personer"');
    }
    var str = JSON.stringify(obj);
    if (str.length > 8000) throw httpError_(400, 'För stort');
    props.setProperty(key, str);
    text = key;
  } else {
    var n = Number(v);
    if (!isFinite(n) || Math.round(n) !== n) throw httpError_(400, d.label + ': ange ett heltal');
    if (d.options && d.options.indexOf(n) === -1) throw httpError_(400, d.label + ': välj ' + d.options.join(', '));
    if (d.min != null && (n < d.min || n > d.max)) throw httpError_(400, d.label + ': ' + d.min + '–' + d.max + ' ' + d.unit);
    if (key === 'LARM_SOC_KRITISK' && n >= settingNum_('LARM_SOC_LAG', 30, 5, 90)) throw httpError_(400, 'Kritisk nivå måste vara lägre än varningsnivån');
    if (key === 'LARM_SOC_LAG' && n <= settingNum_('LARM_SOC_KRITISK', 15, 1, 80)) throw httpError_(400, 'Varningsnivån måste vara högre än kritisk nivå');
    props.setProperty(key, String(n));
    text = key + ' = ' + n;
  }
  if (key === 'TRAFIK_RADIE_KM') oppnaDataRensa_();
  var note = '';
  if (d.triggers) note = ' (schema: ' + setupTriggers_(true) + ')';
  adminAudit_(session, 'ändrade ' + text + note);
  return apiAdminOverview_(session);
}

// ===== Aes.js =====
/**
 * AES-128-GCM i ren JavaScript (Apps Script saknar AES). Används bara av Nedis.js för
 * Tuya/Smart Life-API:t, som krypterar alla parametrar och svar med AES-GCM.
 * Bytes hanteras som vanliga arrayer med tal 0-255.
 */

var AES_SBOX_ = (function () {
  var sbox = new Array(256), p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    sbox[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  sbox[0] = 0x63;
  return sbox;
})();

function aesXtime_(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }

function aesExpandKey_(key) {
  var w = key.slice(0, 16), rcon = 1;
  for (var i = 16; i < 176; i += 4) {
    var t = w.slice(i - 4, i);
    if (i % 16 === 0) {
      t = [AES_SBOX_[t[1]] ^ rcon, AES_SBOX_[t[2]], AES_SBOX_[t[3]], AES_SBOX_[t[0]]];
      rcon = aesXtime_(rcon);
    }
    for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}

function aesEncryptBlock_(rk, input) {
  var s = input.slice(0, 16), r, c, i;
  for (i = 0; i < 16; i++) s[i] ^= rk[i];
  for (r = 1; r <= 10; r++) {
    var t = new Array(16);
    for (i = 0; i < 16; i++) t[i] = AES_SBOX_[s[(i + 4 * (i % 4)) % 16]]; // SubBytes + ShiftRows
    if (r < 10) {
      for (c = 0; c < 4; c++) {
        var a0 = t[4 * c], a1 = t[4 * c + 1], a2 = t[4 * c + 2], a3 = t[4 * c + 3], x = a0 ^ a1 ^ a2 ^ a3;
        t[4 * c] = a0 ^ x ^ aesXtime_(a0 ^ a1);
        t[4 * c + 1] = a1 ^ x ^ aesXtime_(a1 ^ a2);
        t[4 * c + 2] = a2 ^ x ^ aesXtime_(a2 ^ a3);
        t[4 * c + 3] = a3 ^ x ^ aesXtime_(a3 ^ a0);
      }
    }
    for (i = 0; i < 16; i++) s[i] = t[i] ^ rk[16 * r + i];
  }
  return s;
}

/* GHASH-multiplikation i GF(2^128), bitvis (datamängderna här är små). */
function gcmMul_(x, y) {
  var z = new Array(16).fill(0), v = y.slice(), i, j;
  for (i = 0; i < 128; i++) {
    if ((x[i >> 3] >> (7 - (i & 7))) & 1) for (j = 0; j < 16; j++) z[j] ^= v[j];
    var lsb = v[15] & 1;
    for (j = 15; j > 0; j--) v[j] = ((v[j] >> 1) | ((v[j - 1] & 1) << 7)) & 0xff;
    v[0] >>= 1;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function gcmCore_(key, nonce, data, encrypt) {
  var rk = aesExpandKey_(key);
  var h = aesEncryptBlock_(rk, new Array(16).fill(0));
  var j0 = nonce.concat([0, 0, 0, 1]);
  var out = new Array(data.length);
  var ctr = j0.slice();
  for (var off = 0; off < data.length; off += 16) {
    for (var k = 15; k >= 12; k--) { ctr[k] = (ctr[k] + 1) & 0xff; if (ctr[k]) break; }
    var ks = aesEncryptBlock_(rk, ctr);
    for (var b = 0; b < 16 && off + b < data.length; b++) out[off + b] = data[off + b] ^ ks[b];
  }
  var cipher = encrypt ? out : data;
  var g = new Array(16).fill(0);
  for (off = 0; off < cipher.length; off += 16) {
    for (b = 0; b < 16; b++) g[b] ^= off + b < cipher.length ? cipher[off + b] : 0;
    g = gcmMul_(g, h);
  }
  var bits = cipher.length * 8, lenBlock = new Array(16).fill(0);
  for (b = 0; b < 4; b++) lenBlock[15 - b] = Math.floor(bits / Math.pow(256, b)) & 0xff;
  for (b = 0; b < 16; b++) g[b] ^= lenBlock[b];
  g = gcmMul_(g, h);
  var s = aesEncryptBlock_(rk, j0);
  var tag = g.map(function (v, i) { return v ^ s[i]; });
  return { data: out, tag: tag };
}

/** Krypterar: returnerar chiffertext + 16 byte tagg. key 16 byte, nonce 12 byte. */
function aesGcmEncrypt_(key, nonce, plain) {
  var r = gcmCore_(key, nonce, plain, true);
  return r.data.concat(r.tag);
}

/** Dekrypterar chiffertext + tagg. Kastar om taggen inte stämmer. */
function aesGcmDecrypt_(key, nonce, cipherAndTag) {
  var cipher = cipherAndTag.slice(0, cipherAndTag.length - 16);
  var tag = cipherAndTag.slice(cipherAndTag.length - 16);
  var r = gcmCore_(key, nonce, cipher, false);
  var diff = 0;
  for (var i = 0; i < 16; i++) diff |= r.tag[i] ^ tag[i];
  if (diff) throw new Error('AES-GCM: fel tagg');
  return r.data;
}

// ===== Nedis.js =====
/**
 * Nedis SmartLife (Tuya-moln) via samma inloggning som Home Assistants officiella Tuya-integration:
 * du skannar en QR-kod i Smart Life-appen en gång. Inget utvecklarkonto hos Tuya behövs.
 * Protokollet följer Tuyas egen SDK, tuya-device-sharing-sdk (customerapi.py och user.py).
 *
 * Läsning: hem, enheter och status. Styrning: BARA enheter i NEDIS_TILLATNA och BARA kommandon
 * i NEDIS_KODER_ (av/på, ljusstyrka, färgtemperatur). Varje kommando loggas. Den här modulen kan
 * aldrig nå Victron eller Tibber.
 *
 * Script Properties:
 *   NEDIS_TILLATNA  kommaseparerade enhets-id:n som får styras (tom = ingen styrning, bara läsning)
 *   NEDIS_AUTH      sätts av inloggningen (token, endpoint). Rör inte.
 *
 * Inloggning från skripteditorn: sätt NEDIS_USER_CODE (Smart Life > Jag > Inställningar >
 * Konto och säkerhet > Användarkod) och kör nedisLoggaIn(). Öppna länken i loggen, skanna
 * QR-koden med Smart Life-appen och godkänn inom 4 minuter.
 */

var NEDIS_CLIENT_ID_ = 'HA_3y9q4ak7g4ephrvke';
var NEDIS_SCHEMA_ = 'haauthorize';
var NEDIS_LOGIN_HOST_ = 'https://apigw.iotbing.com';
var NEDIS_ENDPOINT_RE_ = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(tuyaeu|tuyaus|tuyacn|tuyain|iotbing|wgine)\.com$/;
var NEDIS_KODER_ = {
  switch_led: 'bool', switch: 'bool', switch_1: 'bool', switch_2: 'bool', switch_3: 'bool', switch_4: 'bool',
  bright_value: 'int', bright_value_v2: 'int', temp_value: 'int', temp_value_v2: 'int'
};

/* ---------- Inloggning ---------- */

/** Steg 1: hämtar en QR-kod. Returnerar QR-texten och en GIF som data-URL. */
function nedisLoginStart_(userCode) {
  userCode = String(userCode || '').trim();
  if (!/^[A-Za-z0-9]{4,40}$/.test(userCode)) throw httpError_(400, 'Ogiltig användarkod från Smart Life');
  var json = fetchJson_(NEDIS_LOGIN_HOST_ + '/v1.0/m/life/home-assistant/qrcode/tokens?clientid=' + NEDIS_CLIENT_ID_ +
    '&usercode=' + encodeURIComponent(userCode) + '&schema=' + NEDIS_SCHEMA_, { method: 'post' }, 'Nedis');
  if (!json.success || !json.result || !json.result.qrcode) {
    throw sourceError_('Nedis', 'auth', 'kunde inte skapa QR-kod: ' + (json.msg || json.code || 'okänt fel'));
  }
  var qrData = 'tuyaSmart--qrLogin?token=' + json.result.qrcode;
  PropertiesService.getScriptProperties().setProperty('NEDIS_PENDING',
    JSON.stringify({ userCode: userCode, qr: json.result.qrcode, at: Date.now() }));
  var q = qrcode(0, 'Q');
  q.addData(qrData);
  q.make();
  return { qrData: qrData, qrImage: q.createDataURL(6, 4) };
}

/** Steg 2: kollar om QR-koden har godkänts i appen. Sparar token när den har det. */
function nedisLoginCheck_() {
  var props = PropertiesService.getScriptProperties();
  var pending = JSON.parse(props.getProperty('NEDIS_PENDING') || 'null');
  if (!pending) throw httpError_(400, 'Ingen pågående inloggning');
  var json = fetchJson_(NEDIS_LOGIN_HOST_ + '/v1.0/m/life/home-assistant/qrcode/tokens/' + encodeURIComponent(pending.qr) +
    '?clientid=' + NEDIS_CLIENT_ID_ + '&usercode=' + encodeURIComponent(pending.userCode), { method: 'get' }, 'Nedis');
  if (!json.success) return { done: false, msg: json.msg || null };
  var r = json.result || {};
  if (!r.access_token || !r.endpoint) throw sourceError_('Nedis', 'bad_response', 'inloggningen saknar token');
  // Token skickas till endpoint vid varje anrop: bara Tuyas egna https-adresser godtas.
  if (!NEDIS_ENDPOINT_RE_.test(r.endpoint)) throw sourceError_('Nedis', 'bad_response', 'oväntad serveradress: ' + r.endpoint);
  props.setProperty('NEDIS_AUTH', JSON.stringify({
    t: json.t, uid: r.uid, expire_time: r.expire_time, access_token: r.access_token,
    refresh_token: r.refresh_token, endpoint: r.endpoint, terminal_id: r.terminal_id, user_code: pending.userCode
  }));
  props.deleteProperty('NEDIS_PENDING');
  CacheService.getScriptCache().remove('nedis:devices');
  return { done: true };
}

/** Kör från skripteditorn. Sparar QR-koden som bild i Drive-mappen och väntar på att du skannar den. */
function nedisLoggaIn() {
  var start = nedisLoginStart_(prop_('NEDIS_USER_CODE', true));
  var b64 = start.qrImage.split(',')[1];
  var file = DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true))
    .createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/gif', 'nedis-qr.gif'));
  console.log('Öppna och skanna med Smart Life-appen: ' + file.getUrl());
  try {
    for (var i = 0; i < 80; i++) {
      Utilities.sleep(3000);
      var r = nedisLoginCheck_();
      if (r.done) {
        var n = nedisDevices_().length;
        console.log('Inloggad. Hittade ' + n + ' enheter.');
        logJob_('nedis', 'OK', 'Inloggad, ' + n + ' enheter');
        return;
      }
    }
    console.log('Ingen skanning inom 4 minuter. Kör nedisLoggaIn() igen.');
  } finally {
    file.setTrashed(true);
  }
}

/** Kör från skripteditorn: listar alla enheter med id, så du kan välja vilka som ska in i NEDIS_TILLATNA. */
function nedisLista() {
  CacheService.getScriptCache().remove('nedis:devices');
  nedisDevices_().forEach(function (d) {
    var lampa = NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1;
    console.log((d.online ? '' : '[offline] ') + d.name + ' | ' + d.id + ' | ' + d.category +
      (lampa ? ' (lampa)' : ' (kan inte styras)') + (d.controllable ? ' | TILLÅTEN' : '') +
      (d.powerW !== undefined ? ' | ' + d.powerW + ' W, ' + d.todayKwh + ' kWh i dag' : '') + ' | ' + d.home);
  });
}

/** Loggar ut och glömmer token. */
function nedisLoggaUt() {
  PropertiesService.getScriptProperties().deleteProperty('NEDIS_AUTH');
  CacheService.getScriptCache().remove('nedis:devices');
  console.log('Nedis utloggad.');
}

/* ---------- Läsning ---------- */

/**
 * Egna namn som ersätter namnen från Smart Life överallt i hubben (webb, feed, launcher, regler).
 * Nyckel = namnet i Smart Life, gemener utan mellanslag. Niklas 2026-12-19:
 * Sänglampa 1 = Jessis lampa, Sänglampa 2 = Niklas lampa.
 */
var NEDIS_NAMNBYTEN_ = {
  'sänglampa1': 'Jessis lampa',
  'sänglampa2': 'Niklas lampa'
};
function nedisNamn_(namn) {
  var nyckel = String(namn || '').toLowerCase().replace(/\s+/g, '');
  return NEDIS_NAMNBYTEN_[nyckel] || namn;
}

/** Alla enheter i alla hem, med status. Cachas 60 s. */
function nedisDevices_() {
  return cached_('nedis:devices', 60, function () {
    var homes = nedisCall_('GET', '/v1.0/m/life/users/homes') || [];
    var allowed = nedisAllowed_();
    var dolda = nedisDolda_();
    var out = [];
    homes.forEach(function (home) {
      var devs = nedisCall_('GET', '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) }) || [];
      devs.forEach(function (d) {
        var status = {};
        (d.status || []).forEach(function (s) { if (s && s.code !== undefined) status[s.code] = s.value; });
        var dev = {
          id: d.id, name: nedisNamn_(d.name), category: d.category, product: d.product_name || null,
          online: !!d.online, home: home.name, status: status, controllable: allowed.indexOf(d.id) !== -1 && nedisKanStyras_(d),
          canAllow: nedisKanStyras_(d),
          hidden: dolda.indexOf(d.id) !== -1,
          camera: nedisArKamera_(d), cameraAllowed: nedisArKamera_(d) && nedisKamerorLista_().indexOf(d.id) !== -1
        };
        if (status.cur_power !== undefined) {
          var sc = {};
          try { sc = nedisScales_(d.id); } catch (e) { /* standardskalor används */ }
          dev.powerW = nedisScaled_(status.cur_power, sc.cur_power, 1);
          if (status.cur_voltage !== undefined) dev.voltageV = nedisScaled_(status.cur_voltage, sc.cur_voltage, 1);
          if (status.cur_current !== undefined) dev.currentMa = nedisScaled_(status.cur_current, sc.cur_current, 0);
        }
        out.push(dev);
      });
    });
    brandKolla_(out);   // före allt annat: ett brandlarm ska ut till telefonerna direkt (Brand.js)
    elvaktKolla_(out);  // är båda kaninkamerorna borta är troligen elen det också (Elvakt.js)
    var rooms = {};
    try { rooms = nedisRooms_(out.map(function (d) { return d.id; })); } catch (e) { /* rum är bara visning */ }
    out.forEach(function (d) {
      var r = rooms[d.id];
      d.room = r ? r.name : null;
      d.roomOrder = r ? r.order : null;
    });
    var energy = nedisEnergyState_();
    var manad = nedisManad_(energy);
    out.forEach(function (d) {
      if (d.powerW === undefined) return;
      d.todayKwh = Math.round((energy.wh[d.id] || 0) / 10) / 100;
      // Månaden hittills = avslutade dagar denna månad + idag (designtråden 2026-12-18, för nyckeltalskorten)
      d.monthKwh = Math.round(((manad[d.id] || 0) + (energy.wh[d.id] || 0)) / 10) / 100;
    });
    return out;
  });
}

/* ---------- Förbrukning (stickproppar med energimätning). Bara läsning. ---------- */

/** Skala per statuskod ur enhetens specifikation (t.ex. cur_power i 0,1 W => scale 1). Cachas 6 h. */
function nedisScales_(id) {
  return cached_('nedis:spec:' + id, 21600, function () {
    var spec = nedisCall_('GET', '/v1.1/m/life/' + id + '/specifications') || {};
    var out = {};
    (spec.status || []).forEach(function (st) {
      try { var v = JSON.parse(st.values || '{}'); if (v.scale !== undefined) out[st.code] = Number(v.scale); } catch (e) { /* ignorera */ }
    });
    return out;
  });
}

function nedisScaled_(raw, scale, fallback) {
  var n = Number(raw);
  if (isNaN(n)) return null;
  var s = scale === undefined || isNaN(scale) ? fallback : scale;
  return Math.round(n / Math.pow(10, s) * 10) / 10;
}

/**
 * Wh per enhet för avslutade dagar i innevarande månad. Hålls i NEDIS_ENERGI (manad/manadKey) och fylls
 * vid dygnsskiftet i nedisSample_. Första gången en månad läses den i stället ur arket nedis_dag. Bara läsning.
 */
function nedisManad_(st) {
  var nu = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM');
  if (st.manadKey === nu && st.manad) return st.manad;
  return cached_('nedis:manad:' + nu, 3600, function () { return nedisManadArk_(nu); });
}

/** Summerar arket nedis_dag för en månad (ÅÅÅÅ-MM) till Wh per enhets-id. */
function nedisManadArk_(nu) {
  var ut = {};
  try {
    var sh = sheet_('import', 'nedis_dag'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      var dag = r[1] instanceof Date ? Utilities.formatDate(r[1], 'Europe/Stockholm', 'yyyy-MM-dd') : String(r[1]).replace(/^'/, '');
      if (dag.slice(0, 7) === nu && r[2]) ut[r[2]] = (ut[r[2]] || 0) + (Number(r[4]) || 0) * 1000;
    });
  } catch (e) { /* arket finns inte än */ }
  return ut;
}

function nedisEnergyState_() {
  var raw = PropertiesService.getScriptProperties().getProperty('NEDIS_ENERGI');
  try { return raw ? JSON.parse(raw) : { date: null, last: 0, wh: {}, names: {} }; } catch (e) { return { date: null, last: 0, wh: {}, names: {} }; }
}

/**
 * Körs var 5:e minut (jobRefreshNow). Integrerar effekten till Wh per enhet och dag.
 * Vid dygnsskifte skrivs gårdagens kWh till arket nedis_dag.
 */
function nedisSample_() {
  if (!PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH')) return;
  // Listan är högst en minut gammal. Reglerna och launcherna har ofta just hämtat den, så Tuya behöver inte frågas igen.
  var devices = nedisDevices_().filter(function (d) { return d.powerW !== undefined && d.powerW !== null; });
  if (!devices.length) return;
  var st = nedisEnergyState_();
  var now = Date.now();
  var today = Utilities.formatDate(new Date(now), 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.date && st.date !== today) {
    var rows = Object.keys(st.wh).map(function (id) {
      return [st.date + ' ' + id, st.date, id, st.names[id] || '', Math.round(st.wh[id]) / 1000, new Date()];
    });
    if (rows.length) upsertSheet_('nedis_dag', rows);
    // Månadssumman räknas om ur arket (som nu har gårdagen); ny månad börjar om från noll
    var nyManad = today.slice(0, 7);
    var manad = st.date.slice(0, 7) === nyManad ? nedisManadArk_(nyManad) : {};
    CacheService.getScriptCache().remove('nedis:manad:' + nyManad);
    st = { date: today, last: st.last, wh: {}, names: {}, manad: manad, manadKey: nyManad };
  }
  st.date = today;
  var dtMs = st.last ? Math.min(now - st.last, 15 * 60000) : 0; // högst 15 min om ett prov missats
  devices.forEach(function (d) {
    st.names[d.id] = d.name;
    if (d.online) st.wh[d.id] = (st.wh[d.id] || 0) + d.powerW * dtMs / 3600000;
  });
  st.last = now;
  PropertiesService.getScriptProperties().setProperty('NEDIS_ENERGI', JSON.stringify(st));
}

/* ---------- Styrning ---------- */

/**
 * Skickar kommandon till EN tillåten enhet. params: { id, commands: [{ code, value }] }.
 * Bara koder i NEDIS_KODER_ och bara enheter i NEDIS_TILLATNA.
 */
function nedisSet_(params) {
  var id = String(params.id || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
  if (nedisAllowed_().indexOf(id) === -1) throw httpError_(403, 'Enheten får inte styras (lägg till den i NEDIS_TILLATNA)');
  var cmds = Array.isArray(params.commands) ? params.commands : [];
  if (!cmds.length || cmds.length > 4) throw httpError_(400, 'Ange 1–4 kommandon');
  cmds = cmds.map(function (c) {
    var type = NEDIS_KODER_[c && c.code];
    if (!type) throw httpError_(400, 'Kommandot är inte tillåtet: ' + (c && c.code));
    if (type === 'bool' && typeof c.value !== 'boolean') throw httpError_(400, c.code + ' ska vara true/false');
    if (type === 'int' && !(Number.isInteger(c.value) && c.value >= 0 && c.value <= 1000)) {
      throw httpError_(400, c.code + ' ska vara ett heltal 0–1000');
    }
    return { code: c.code, value: c.value };
  });
  var dev = nedisDevices_().filter(function (d) { return d.id === id; })[0];
  if (!dev) throw httpError_(404, 'Enheten finns inte');
  if (!nedisKanStyras_(dev)) {
    throw httpError_(403, dev.name + ' (kategori ' + dev.category + ') får inte styras härifrån');
  }
  // Stickproppar och brytare: bara av/på, aldrig något annat
  if (NEDIS_LAMP_CATEGORIES_.indexOf(dev.category) === -1 && cmds.some(function (c) { return !/^switch(_[1-4])?$/.test(c.code); })) {
    throw httpError_(403, dev.name + ' får bara slås av och på');
  }
  // Att stänga AV en stickpropp/brytare kräver en uttrycklig bekräftelse från sidan (kan sitta på frysarna)
  if (NEDIS_LAMP_CATEGORIES_.indexOf(dev.category) === -1 && cmds.some(function (c) { return c.value === false; }) && params.confirm !== true) {
    throw httpError_(409, 'Bekräfta att ' + dev.name + ' ska stängas av');
  }
  nedisCall_('POST', '/v1.1/m/thing/' + id + '/commands', null, { commands: cmds });
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'STYR', dev.name + ': ' + cmds.map(function (c) { return c.code + '=' + c.value; }).join(', '));
  return { ok: true };
}

/**
 * Bara lampkategorier får styras (Tuya-kategorier). Stickproppar (cz, pc) och allt annat blockeras,
 * eftersom en stickpropp kan sitta på frysarna eller värmen. Vanliga strömbrytare (kg) blockeras av samma skäl.
 */
var NEDIS_LAMP_CATEGORIES_ = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];

/** Värme. Bara för vilken widget de hör till (samma som VARME i web/smart.js), styrs aldrig härifrån. */
var NEDIS_VARME_CATEGORIES_ = ['qn', 'wk', 'wkf', 'rs', 'kt', 'dbl', 'wkcz', 'qt'];

/**
 * Stickproppar och brytare (Niklas 2026-12-18): får styras (bara av/på) OM ägaren själv kryssat i dem i
 * Smarta hem-inställningarna. Inget är styrbart förrän det valts; sidan varnar för frysar och värme.
 */
var NEDIS_UTTAG_CATEGORIES_ = ['cz', 'pc', 'kg', 'tdq'];
function nedisKanStyras_(d) {
  return NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1 || NEDIS_UTTAG_CATEGORIES_.indexOf(d.category) !== -1;
}

/** Enheter som ägaren valt att dölja på Smarta hem (bara visning, påverkar inte styrning). Script Property NEDIS_DOLDA. */
function nedisDolda_() {
  return prop_('NEDIS_DOLDA').split(',').map(function (s) { return s.trim(); }).filter(String);
}
function nedisSattDolda_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 200) throw httpError_(400, 'Ange en lista med högst 200 enhets-id');
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) { if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id'); });
  PropertiesService.getScriptProperties().setProperty('NEDIS_DOLDA', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'DOLDA', session.user + ': ' + ids.length + ' dolda');
  return { ids: ids };
}

/** Ägarens val av styrbara enheter (kryssrutorna på Smarta hem). */
function nedisTillatna_() { return { ids: nedisAllowed_() }; }
function nedisSattTillatna_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 50) throw httpError_(400, 'Ange en lista med högst 50 enhets-id');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) {
    if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
    if (!finns[id]) throw httpError_(404, 'Enheten finns inte: ' + id);
    if (!nedisKanStyras_(finns[id])) throw httpError_(403, finns[id].name + ' kan inte styras härifrån');
  });
  // Samma format som adminvägen (ADMIN_KEYS_.NEDIS_TILLATNA i Admin.js)
  if (ids.length && !ADMIN_KEYS_.NEDIS_TILLATNA.re.test(ids.join(','))) throw httpError_(400, 'Ogiltig lista');
  var fore = nedisAllowed_();
  PropertiesService.getScriptProperties().setProperty('NEDIS_TILLATNA', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  var namn = function (id) { return (finns[id] || {}).name || id; };
  var till = ids.filter(function (id) { return fore.indexOf(id) === -1; }).map(namn);
  var bort = fore.filter(function (id) { return ids.indexOf(id) === -1; }).map(namn);
  logJob_('nedis', 'TILLÅTNA', session.user + ': +' + (till.join(', ') || '–') + ' / −' + (bort.join(', ') || '–'));
  return { ids: ids };
}

function nedisAllowed_() {
  return prop_('NEDIS_TILLATNA').split(',').map(function (s) { return s.trim(); }).filter(String);
}

/* ---------- Signerade och krypterade anrop (enligt tuya-device-sharing-sdk) ---------- */

function nedisAuth_() {
  var raw = PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH');
  if (!raw) throw sourceError_('Nedis', 'auth', 'inte inloggad, kör nedisLoggaIn()');
  var auth = JSON.parse(raw);
  if (!NEDIS_ENDPOINT_RE_.test(auth.endpoint)) throw sourceError_('Nedis', 'auth', 'oväntad serveradress, logga in igen');
  return auth;
}

function nedisRequest_(method, path, params, body, noRefresh) {
  var auth = noRefresh ? nedisAuth_() : nedisRefreshIfNeeded_();
  var rid = Utilities.getUuid();
  var hashKey = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rid + auth.refresh_token, Utilities.Charset.UTF_8));
  var secret = hex_(Utilities.computeHmacSha256Signature(hashKey, rid, Utilities.Charset.UTF_8)).slice(0, 16);

  var queryEnc = '', bodyEnc = '', url = auth.endpoint + path;
  if (params && Object.keys(params).length) {
    queryEnc = nedisEncrypt_(JSON.stringify(params), secret);
    url += '?encdata=' + encodeURIComponent(queryEnc);
  }
  if (body && Object.keys(body).length) bodyEnc = nedisEncrypt_(JSON.stringify(body), secret);

  var headers = {
    'X-appKey': NEDIS_CLIENT_ID_, 'X-requestId': rid, 'X-sid': '',
    'X-time': String(Date.now()), 'X-token': auth.access_token
  };
  var signStr = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token']
    .filter(function (k) { return headers[k] !== ''; })
    .map(function (k) { return k + '=' + headers[k]; }).join('||') + queryEnc + bodyEnc;
  headers['X-sign'] = hex_(Utilities.computeHmacSha256Signature(signStr, hashKey, Utilities.Charset.UTF_8));
  delete headers['X-sid'];

  var opts = { method: method.toLowerCase(), headers: headers };
  if (bodyEnc) { opts.contentType = 'application/json'; opts.payload = JSON.stringify({ encdata: bodyEnc }); }
  var json = fetchJson_(url, opts, 'Nedis');
  if (!json.success) {
    var code = String(json.code || '');
    var kind = /^(1010|1011|1012|1004)$/.test(code) || /token/i.test(json.msg || '') ? 'auth' : 'bad_response';
    throw markFailure_(sourceError_('Nedis', kind, (json.msg || 'fel') + ' (' + code + ')'));
  }
  var result = json.result;
  if (typeof result === 'string' && result) {
    var text = nedisDecrypt_(result, secret);
    try { result = JSON.parse(text); } catch (e) { result = text; }
  }
  return { t: json.t, result: result === undefined ? null : result };
}

/** Som nedisRequest_ men returnerar bara resultatet. */
function nedisCall_(method, path, params, body) {
  return nedisRequest_(method, path, params, body).result;
}

/** Förnyar access-token en minut innan den går ut. Under skriptlås så att två anrop inte förnyar samtidigt. */
function nedisRefreshIfNeeded_() {
  var auth = nedisAuth_();
  var expireAt = Number(auth.t) + Number(auth.expire_time) * 1000;
  if (expireAt - 60000 > Date.now()) return auth;
  var lock = null;
  if (!LOCK_HELD_) {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) throw sourceError_('Nedis', 'unavailable', 'kunde inte förnya token (låst)');
  }
  try {
    auth = nedisAuth_(); // någon annan kan ha hunnit förnya
    if (Number(auth.t) + Number(auth.expire_time) * 1000 - 60000 > Date.now()) return auth;
    var r = nedisRequest_('GET', '/v1.0/m/token/' + auth.refresh_token, null, null, true);
    var res = r.result || {};
    if (!res.accessToken) throw markFailure_(sourceError_('Nedis', 'auth', 'kunde inte förnya token, logga in igen'));
    auth.t = r.t; auth.expire_time = res.expireTime; auth.uid = res.uid;
    auth.access_token = res.accessToken; auth.refresh_token = res.refreshToken;
    PropertiesService.getScriptProperties().setProperty('NEDIS_AUTH', JSON.stringify(auth));
    return auth;
  } finally {
    if (lock) lock.releaseLock();
  }
}

/** base64(nonce) + base64(chiffertext+tagg), som i SDK:n. */
function nedisEncrypt_(text, secret) {
  var alphabet = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678', nonce = '';
  for (var i = 0; i < 12; i++) nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  var ct = aesGcmEncrypt_(utf8Bytes_(secret), utf8Bytes_(nonce), utf8Bytes_(text));
  return Utilities.base64Encode(utf8Bytes_(nonce).map(signedByte_)) + Utilities.base64Encode(ct.map(signedByte_));
}

function nedisDecrypt_(b64, secret) {
  var bytes = Utilities.base64Decode(b64).map(function (b) { return b & 0xff; });
  var plain = aesGcmDecrypt_(utf8Bytes_(secret), bytes.slice(0, 12), bytes.slice(12));
  return Utilities.newBlob(plain.map(signedByte_)).getDataAsString('UTF-8');
}

function utf8Bytes_(s) { return Utilities.newBlob(String(s)).getBytes().map(function (b) { return b & 0xff; }); }
function signedByte_(b) { return b > 127 ? b - 256 : b; }
function hex_(bytes) {
  return bytes.map(function (b) { var v = (b & 0xff).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

/* ---------- GK Launcher (feed include "nedis" och action "styr", Niklas 2026-12-18) ---------- */

/**
 * Enheterna och förbrukningen för launcherns widgetar Styrning och Förbrukning. Bara läsning.
 * total = alla stickproppar med energimätning; days = per dag (senaste 400 dagarna) ur arket nedis_dag + idag.
 */
function feedNedis_() {
  if (!PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH')) return null;
  var tz = 'Europe/Stockholm';
  var idag = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var devs = nedisDevices_();
  var hist = cached_('nedis:feedhist:' + idag, 3600, function () { return nedisDagHistorik_(); });
  var st = nedisEnergyState_();
  var idagWh = st.date === idag ? st.wh || {} : {};
  var ar = idag.slice(0, 4), man = idag.slice(0, 7);
  var perEnhetAr = {};
  Object.keys(hist.perEnhet).forEach(function (id) {
    perEnhetAr[id] = Object.keys(hist.perEnhet[id]).filter(function (d) { return d.slice(0, 4) === ar && d < idag; })
      .reduce(function (a, d) { return a + hist.perEnhet[id][d]; }, 0);
  });
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var stopp = {};
  try { stopp = reglerStopp_(devs); } catch (err) { console.warn('reglerStopp_: ' + err.message); }
  var ut = devs.map(function (d) {
    var s = d.status || {};
    var onKod = ['switch_led', 'switch', 'switch_1'].filter(function (k) { return typeof s[k] === 'boolean'; })[0] || null;
    var lampa = NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1;
    var dim = null;
    if (lampa && s.bright_value_v2 !== undefined) dim = { code: 'bright_value_v2', min: 10, max: 1000, value: Number(s.bright_value_v2) };
    else if (lampa && s.bright_value !== undefined) dim = { code: 'bright_value', min: 25, max: 255, value: Number(s.bright_value) };
    var e = {
      id: d.id, name: d.name, typ: d.camera ? 'kamera' : lampa ? 'lampa' : (NEDIS_UTTAG_CATEGORIES_.indexOf(d.category) !== -1 ? 'uttag' : 'annat'),
      bild: !!d.cameraAllowed,
      rum: d.room || null, rumOrdning: d.roomOrder === null || d.roomOrder === undefined ? null : d.roomOrder,
      online: d.online, styr: !!d.controllable && !!onKod, onKod: onKod, on: onKod ? s[onKod] : null, dim: d.controllable ? dim : null
    };
    // Brandvarnare (Tuya ywbj): bara läsning, larm och batteri, för launcherns Gården-widget (2026-12-19).
    if (d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s) {
      e.typ = 'brand';
      e.larm = s.smoke_sensor_status === 'alarm' || s.smoke_sensor_state === '1' || s.smoke_sensor_state === 'alarm';
      if (s.battery_percentage !== undefined) e.batt = Number(s.battery_percentage);
      else if (s.battery_state) e.batt = { low: 10, middle: 50, high: 100 }[s.battery_state] || null;
    }
    // Läckage-, rörelse- och dörrsensorer (Niklas 2026-12-20): plattans larmbanner och kamerapopup. Bara läsning.
    var sensor = null;
    if (d.category === 'sj' || 'watersensor_state' in s) sensor = { typ: 'lacka', larm: s.watersensor_state === 'alarm' || s.watersensor_state === '1' || s.watersensor_state === true };
    else if (d.category === 'pir' || 'pir' in s) sensor = { typ: 'rorelse', larm: s.pir === 'pir' || s.pir === true || s.pir === '1' };
    else if (d.category === 'mcs' || 'doorcontact_state' in s) sensor = { typ: 'dorr', larm: s.doorcontact_state === true || s.doorcontact_state === '1' };
    if (sensor && e.typ !== 'brand') {
      e.typ = sensor.typ; e.larm = !!sensor.larm;
      if (s.battery_percentage !== undefined) e.batt = Number(s.battery_percentage);
      else if (s.battery_state) e.batt = { low: 10, middle: 50, high: 100 }[s.battery_state] || null;
    }
    // Kategorin i launcherns widgetar för typen "annat", med samma regler som web/smart.js (2027-01-02), och mätvärdena som text
    if (e.typ === 'annat') {
      if (NEDIS_VARME_CATEGORIES_.indexOf(d.category) !== -1 || /element|värm|radiator|termostat/i.test(d.name)) e.kat = 'varme';
      else if ('va_temperature' in s || 'temp_current' in s || 'va_humidity' in s || 'humidity_value' in s) e.kat = 'sensor';
      else if (onKod) e.kat = 'uttag';
    }
    var grader = typeof s.va_temperature === 'number' ? s.va_temperature / 10 : s.temp_current, fukt = s.va_humidity !== undefined ? s.va_humidity : s.humidity_value;
    if (typeof grader === 'number') e.grader = Math.round(grader * 10) / 10;
    if (typeof fukt === 'number') e.fukt = Math.round(fukt > 100 ? fukt / 10 : fukt);
    if (d.powerW !== undefined && d.powerW !== null) {
      e.w = d.powerW;
      e.idagKwh = d.todayKwh;
      e.manadKwh = d.monthKwh;
      e.arKwh = r2((perEnhetAr[d.id] || 0) + (idagWh[d.id] || 0) / 1000);
    }
    // Automation som står still just nu och varför (Regler.js reglerStopp_), t.ex. "Startas inte: elpriset för högt"
    if (stopp[d.id]) e.automation = stopp[d.id];
    return e;
  });
  var matare = ut.filter(function (e) { return e.w !== undefined; });
  var summa = function (f) { return r2(matare.reduce(function (a, e) { return a + (Number(f(e)) || 0); }, 0)); };
  var idagTot = Object.keys(idagWh).reduce(function (a, k) { return a + idagWh[k]; }, 0) / 1000;
  var dagar = Object.keys(hist.perDag).sort().filter(function (d) { return d < idag; }).slice(-400)
    .map(function (d) { return { d: d, kwh: r2(hist.perDag[d]) }; });
  if (matare.length) dagar.push({ d: idag, kwh: r2(idagTot) });
  return {
    enheter: ut,
    total: { w: Math.round(summa(function (e) { return e.w; })), idagKwh: r2(idagTot), manadKwh: summa(function (e) { return e.manadKwh; }), arKwh: summa(function (e) { return e.arKwh; }) },
    dagar: dagar,
    sedan: dagar.length ? dagar[0].d : null,
    manad: man
  };
}

/** Arket nedis_dag: kWh per dag (alla enheter) och per enhet och dag. */
function nedisDagHistorik_() {
  var perDag = {}, perEnhet = {};
  try {
    var sh = sheet_('import', 'nedis_dag'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      var dag = r[1] instanceof Date ? Utilities.formatDate(r[1], 'Europe/Stockholm', 'yyyy-MM-dd') : String(r[1]).replace(/^'/, '');
      var kwh = Number(r[4]) || 0, id = String(r[2] || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dag) || !id) return;
      perDag[dag] = (perDag[dag] || 0) + kwh;
      if (!perEnhet[id]) perEnhet[id] = {};
      perEnhet[id][dag] = (perEnhet[id][dag] || 0) + kwh;
    });
  } catch (e) { /* arket finns inte än */ }
  return { perDag: perDag, perEnhet: perEnhet };
}

/**
 * Styrning från launcherns widget (FEED_KEY). Samma regler som nedisSet_: bara enheter ägaren kryssat i,
 * bara av/på och ljusstyrka, och en stickpropp stängs bara av med confirm. FEED_STYR=0 stänger av vägen.
 */
function feedStyr_(params) {
  if ((prop_('FEED_STYR') || '1') !== '1') throw httpError_(403, 'Styrning från launchern är avstängd (FEED_STYR)');
  var cache = CacheService.getScriptCache();
  var key = 'feed:styr:' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > 60) throw httpError_(429, 'För många styrkommandon, vänta en stund');
  cache.put(key, String(n), 700);
  params = params && typeof params === 'object' ? params : {};
  var cmds = Array.isArray(params.commands) ? params.commands : [];
  // Bara av/på och ljusstyrka från launchern (ingen färgtemperatur)
  cmds.forEach(function (c) {
    if (!c || !/^(switch_led|switch(_[1-4])?|bright_value(_v2)?)$/.test(String(c.code))) throw httpError_(400, 'Kommandot är inte tillåtet från launchern');
  });
  var res = nedisSet_({ id: params.id, commands: cmds, confirm: params.confirm === true });
  logJob_('nedis', 'LAUNCHER', 'styr ' + params.id);
  return res;
}


/* ---------- Kameror (Tuya-kategori sp). Bara visning, owner-only. ----------
 * Hubben ber Tuya om en tillfällig adress till direktsändningen (samma anrop som Home Assistants
 * kameravy, /v1.0/m/ipc/{id}/stream/actions/allocate). Videon går direkt från Tuya till webbläsaren.
 * Bara kameror i NEDIS_KAMEROR (som ägaren kryssat i). Adressen loggas aldrig.
 */

function nedisKamerorLista_() {
  return prop_('NEDIS_KAMEROR').split(',').map(function (s) { return s.trim(); }).filter(String);
}

/** params: { id, type: 'hls' (standard) | 'rtsp' | 'flv' | 'rtmp' }. Returnerar { url, type, name }. */
function nedisKameraStream_(params, session) {
  var id = String(params.id || '');
  var type = String(params.type || 'hls');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
  if (['hls', 'rtsp', 'flv', 'rtmp'].indexOf(type) === -1) throw httpError_(400, 'Ogiltig videotyp');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var dev = nedisDevices_().filter(function (d) { return d.id === id; })[0];
  if (!dev || !nedisArKamera_(dev)) throw httpError_(404, 'Kameran finns inte');
  if (!dev.online) throw httpError_(409, dev.name + ' är offline');
  var r = nedisCall_('POST', '/v1.0/m/ipc/' + id + '/stream/actions/allocate', null, { type: type }) || {};
  if (!r.url) throw sourceError_('Nedis', 'bad_response', 'fick ingen videoadress för ' + dev.name);
  logJob_('nedis', 'KAMERA', (session ? session.user : 'editor') + ' öppnade ' + dev.name + ' (' + type + ')');
  return { url: r.url, type: type, name: dev.name };
}

/** Ägaren väljer vilka kameror som får visas. params: { ids: [...] } */
function nedisSattKameror_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 20) throw httpError_(400, 'Ange en lista med högst 20 kamera-id');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) {
    if (!/^[A-Za-z0-9]{6,40}$/.test(id) || !finns[id]) throw httpError_(404, 'Kameran finns inte: ' + id);
    if (!nedisArKamera_(finns[id])) throw httpError_(400, finns[id].name + ' är ingen kamera');
  });
  PropertiesService.getScriptProperties().setProperty('NEDIS_KAMEROR', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'KAMEROR', session.user + ': ' + (ids.map(function (id) { return finns[id].name; }).join(', ') || 'inga'));
  return { ids: ids };
}

/**
 * Test från skripteditorn: nedisKameraTest('Cookiecam') skriver en tillfällig HLS-adress i loggen
 * (öppna i VLC: Media > Öppna nätverksström). Kräver inte NEDIS_KAMEROR, eftersom editorn bara är din.
 */
function nedisKameraTest(namn) {
  namn = String(namn || 'Cookiecam').toLowerCase();
  var cams = nedisDevices_().filter(function (d) { return nedisArKamera_(d); });
  cams.forEach(function (c) { console.log('Kamera: ' + c.name + ' | ' + c.id + (c.online ? '' : ' [offline]')); });
  var cam = cams.filter(function (c) { return c.name.toLowerCase().indexOf(namn) !== -1; })[0];
  if (!cam) { console.log('Hittade ingen kamera som heter ' + namn); return; }
  ['hls', 'rtsp'].forEach(function (type) {
    try {
      var r = nedisCall_('POST', '/v1.0/m/ipc/' + cam.id + '/stream/actions/allocate', null, { type: type }) || {};
      console.log(type.toUpperCase() + ' för ' + cam.name + ': ' + (r.url || 'ingen adress') + (r.url ? '  (gäller bara en kort stund)' : ''));
    } catch (e) {
      console.log(type.toUpperCase() + ': fel ' + e.message);
    }
  });
}

/**
 * Livebild till launcherns kamerawidget (Niklas 2026-12-18, FEED_KEY). Samma kontroll som hubbens Visa bild:
 * bara kameror som ägaren kryssat i (NEDIS_KAMEROR). FEED_KAMERA=0 stänger av vägen. Adressen loggas aldrig.
 */
function feedKamera_(params) {
  if ((prop_('FEED_KAMERA') || '1') !== '1') throw httpError_(403, 'Kameror i launchern är avstängda (FEED_KAMERA)');
  var cache = CacheService.getScriptCache();
  var key = 'feed:kamera:' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > 40) throw httpError_(429, 'För många kameraanrop, vänta en stund');
  cache.put(key, String(n), 700);
  params = params && typeof params === 'object' ? params : {};
  var type = String(params.type || 'hls');
  if (['hls', 'rtsp'].indexOf(type) === -1) throw httpError_(400, 'Ogiltig videotyp');
  return nedisKameraStream_({ id: params.id, type: type }, { user: 'launchern' });
}


/**
 * Felsökning från skripteditorn: nedisKameraDiag('Gurk'). Hämtar HLS-spellistan som webbläsaren skulle göra
 * (med Origin från hubbens sida) och loggar värd, HTTP-status, CORS-huvud och segmentens värdar.
 * Loggar aldrig hela adressen.
 */
function nedisKameraDiag(namn) {
  namn = String(namn || 'Gurk').toLowerCase();
  var cam = nedisDevices_().filter(function (d) { return nedisArKamera_(d) && d.name.toLowerCase().indexOf(namn) !== -1; })[0];
  if (!cam) { console.log('Hittade ingen kamera som heter ' + namn); return; }
  var r = nedisCall_('POST', '/v1.0/m/ipc/' + cam.id + '/stream/actions/allocate', null, { type: 'hls' }) || {};
  if (!r.url) { console.log('Ingen HLS-adress från Tuya: ' + JSON.stringify(r).slice(0, 200)); return; }
  var host = function (u) { var m = /^(https?):\/\/([^\/?#]+)/.exec(u); return m ? m[1] + '://' + m[2] : '(relativ)'; };
  console.log('Spellista: ' + host(r.url));
  var res = UrlFetchApp.fetch(r.url, { muteHttpExceptions: true, followRedirects: false,
    headers: { Origin: 'https://grutek.github.io' } });
  var h = res.getHeaders();
  var pick = function (k) { return h[k] || h[k.toLowerCase()] || '(saknas)'; };
  console.log('HTTP ' + res.getResponseCode() + ' | Content-Type ' + pick('Content-Type') +
    ' | Access-Control-Allow-Origin ' + pick('Access-Control-Allow-Origin') + ' | Location ' + (pick('Location') === '(saknas)' ? '-' : host(pick('Location'))));
  var text = res.getContentText().slice(0, 4000);
  var lines = text.split(/\r?\n/);
  console.log('Första raden: ' + lines[0]);
  var segHosts = {};
  lines.filter(function (l) { return l && l.charAt(0) !== '#'; }).forEach(function (l) { segHosts[host(l)] = true; });
  console.log('Segment/underlistor på: ' + Object.keys(segHosts).join(', '));
  var tags = lines.filter(function (l) { return /^#EXT-X-(KEY|STREAM-INF|MAP)/.test(l); }).map(function (l) { return l.replace(/URI="[^"]*"/, 'URI="…"').slice(0, 120); });
  if (tags.length) console.log('Taggar: ' + tags.slice(0, 4).join(' || '));
}


/**
 * Rummet varje enhet ligger i enligt Smart Life (samma anrop som Home Assistant: /v1.0/m/thing/ha/{id}/room).
 * Ett anrop per enhet, så resultatet cachas 6 h. Returnerar { id: { name, order } }.
 */
function nedisRooms_(ids) {
  var key = 'nedis:rooms';
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  var map = hit ? JSON.parse(hit) : {};
  var missing = ids.filter(function (id) { return !Object.prototype.hasOwnProperty.call(map, id); });
  if (!missing.length) return map;
  var started = Date.now();
  missing.forEach(function (id) {
    if (Date.now() - started > 20000) return; // resten tas nästa gång
    try {
      var r = nedisCall_('GET', '/v1.0/m/thing/ha/' + id + '/room');
      map[id] = r && r.name ? { name: String(r.name), order: Number(r.displayOrder) || 0 } : null;
    } catch (e) {
      map[id] = null;
    }
  });
  cache.put(key, JSON.stringify(map), 21600);
  return map;
}

/** Tuya-kategorier för kameror (samma lista som web/smart.js KAMEROR). */
var NEDIS_KAMERA_CATEGORIES_ = ['sp', 'sp_wnq', 'dghsxj', 'ipc'];
function nedisArKamera_(d) {
  return !!d && NEDIS_KAMERA_CATEGORIES_.indexOf(d.category) !== -1;
}

// ===== Qrcode.js =====
/* Vendored: qrcode-generator 1.4.4 (Kazuhiko Arase, MIT-licens), https://github.com/kazuhikoarase/qrcode-generator
 * Används bara för att visa QR-koden vid Nedis/Smart Life-inloggningen. UMD-delen i slutet är borttagen. */
//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();

// ===== Kamerabild.js =====
/**
 * Förhandsbilder för kamerorna (Niklas 2026-12-20). Smart Life ger ingen stillbild och Apps Script kan inte
 * plocka bilder ur video, så plattan (GK Launcher) tar en bild ur livebilden och laddar upp den hit.
 *
 *  - kameraBildUpp (feednyckel, POST från plattan): { id, jpeg: base64, at? }. Bara kameror i NEDIS_KAMEROR,
 *    bara JPEG (FF D8 FF), högst ~300 kB, högst 120 uppladdningar i timmen. Skriver bara data/kameror/<id>.b64.
 *  - kameraBild (ägaren och Jessi, se farSeKameror_): { id } -> { id, at, dataUrl } eller { id, at: null } om ingen bild finns.
 * Stäng av uppladdningen med Script Property FEED_KAMERABILD=0.
 */

var KAMERABILD_MAX_B64_ = 420000;

function feedKameraBildUpp_(params) {
  if ((prop_('FEED_KAMERABILD') || '1') !== '1') throw httpError_(403, 'Kamerabilder från launchern är avstängda (FEED_KAMERABILD)');
  params = params && typeof params === 'object' ? params : {};
  var id = String(params.id || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt kamera-id');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var b64 = String(params.jpeg || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!b64 || b64.length > KAMERABILD_MAX_B64_ || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw httpError_(400, 'Bilden saknas eller är för stor');
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { throw httpError_(400, 'Bilden är inte base64'); }
  if (bytes.length < 1000 || (bytes[0] & 0xff) !== 0xff || (bytes[1] & 0xff) !== 0xd8 || (bytes[2] & 0xff) !== 0xff) {
    throw httpError_(400, 'Bilden är inte en JPEG');
  }
  var at = Date.parse(params.at) || Date.now();
  if (at > Date.now() + 120000) at = Date.now();
  // Sparas som base64-text (<id>.b64) så att samma fil kan skrivas över med setContent: inga nya filer i papperskorgen.
  var folder = dataFolder_('kameror');
  var name = id + '.b64';
  var text = Utilities.base64Encode(bytes);
  var it = folder.getFilesByName(name);
  var file = it.hasNext() ? it.next() : null;
  if (file) file.setContent(text); else file = folder.createFile(name, text, 'text/plain');
  file.setDescription(new Date(at).toISOString());
  CacheService.getScriptCache().remove('kamerabild:' + id);
  return { ok: true, at: new Date(at).toISOString(), bytes: bytes.length };
}

/** Bilderna från kamerorna hemma: ägaren, och Jessi (Niklas 2026-12-29). Bara att se på, valen av kameror är fortfarande ägarens. */
function farSeKameror_(session) { return !!session && lappVem_(session) !== null; }
function requireKameror_(session) {
  if (!farSeKameror_(session)) throw httpError_(403, 'Bara Niklas och Jessi kan se kamerorna');
}

function apiKameraBild_(params) {
  var id = String((params && params.id) || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt kamera-id');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var cache = CacheService.getScriptCache();
  var hit = cache.get('kamerabild:' + id);
  if (hit) return JSON.parse(hit);
  var it = dataFolder_('kameror').getFilesByName(id + '.b64');
  if (!it.hasNext()) return { id: id, at: null };
  var file = it.next();
  var out = {
    id: id,
    at: file.getDescription() || file.getLastUpdated().toISOString(),
    dataUrl: 'data:image/jpeg;base64,' + file.getBlob().getDataAsString()
  };
  var s = JSON.stringify(out);
  if (s.length < 95000) cache.put('kamerabild:' + id, s, 300);
  return out;
}

/**
 * Kortet "Andra kameror" (Niklas 2026-12-25): stillbilder från andra ställen, t.ex. Trafikverkets kamera vid
 * Bagghusbron. Här sparas bara namn och bildadress (Script Property WEBBKAMEROR); webbläsaren hämtar bilden direkt
 * från källan. Alla inloggade ser listan, bara ägaren ändrar den.
 * Utomstående kameror har alltid id "webb:<namn>" (samma som i GK Launcher). De egna kommer från Smart Life (Nedis.js)
 * och ligger aldrig i den här listan, så att utomstående kan visas på en enhet som inte får se de egna.
 */
// Trafikverkets öppna väg- och väglagskameror i Norrtälje kommun (Niklas 2026-12-25)
var WEBBKAMEROR_BAS_ = 'https://api.trafikinfo.trafikverket.se/v2/Images/data/road.infrastructure.camera/';
var WEBBKAMEROR_FORVAL_ = [
  ['bagghusbron', 'Bagghusbron', 'TrafficFlowCamera_39635842'],
  ['vaddo', 'Väddö', 'RoadConditionCamera_VViS_239_K1'],
  ['sono', 'Sonö', 'RoadConditionCamera_VViS_238_K1'],
  ['sattra', 'Sättra', 'RoadConditionCamera_VViS_309_K1'],
  ['radmanso', 'Rådmansö', 'RoadConditionCamera_VViS_230_K1'],
  ['ledinge', 'Ledinge', 'RoadConditionCamera_VViS_257_K1']
].map(function (k) { return { id: 'webb:' + k[0], namn: k[1], url: WEBBKAMEROR_BAS_ + k[2] + '.jpg?type=fullsize' }; });
var WEBBKAMEROR_MAX_ = 20;

function apiWebbkameror_() {
  var sparat = null;
  try { sparat = JSON.parse(prop_('WEBBKAMEROR') || 'null'); } catch (e) { sparat = null; }
  // v80 sparade bara listan, och då fanns bara Bagghusbron från början
  if (Array.isArray(sparat)) sparat = { lista: sparat, kanda: ['webb:bagghusbron'] };
  if (!sparat || !Array.isArray(sparat.lista)) return { lista: WEBBKAMEROR_FORVAL_ };
  // Kameror som kommit till i förvalet efter att listan sparades läggs till sist. Borttagna kommer inte tillbaka.
  var kanda = sparat.kanda || [];
  return { lista: sparat.lista.concat(WEBBKAMEROR_FORVAL_.filter(function (f) {
    return kanda.indexOf(f.id) === -1 && !sparat.lista.some(function (k) { return k.id === f.id; });
  })) };
}

/** params: { lista: [{ id?, namn, url, dold? }] }. Ersätter hela listan. En ny kamera får id efter namnet, som sedan följer med. */
function apiSattWebbkameror_(params, session) {
  requireOwner_(session);
  var inn = params && params.lista;
  if (!Array.isArray(inn) || inn.length > WEBBKAMEROR_MAX_) throw httpError_(400, 'Ange en lista med högst ' + WEBBKAMEROR_MAX_ + ' kameror');
  var tagna = {};
  var lista = inn.map(function (k) {
    var namn = String(k && k.namn || '').trim(), url = String(k && k.url || '').trim();
    if (!namn || namn.length > 60) throw httpError_(400, 'Varje kamera behöver ett namn (högst 60 tecken)');
    if (url.length > 500 || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:\d+)?\/[^\s"'<>\\]*$/i.test(url)) throw httpError_(400, namn + ': adressen måste börja med https:// och gå till en bild');
    var id = String(k.id || '');
    if (!/^webb:[a-z0-9-]{1,60}$/.test(id) || tagna[id]) {
      var bas = 'webb:' + (namn.toLowerCase().replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'kamera');
      id = bas;
      for (var n = 2; tagna[id] || inn.some(function (x) { return x !== k && x && x.id === id; }); n++) id = bas + '-' + n;
    }
    tagna[id] = true;
    var ut = { id: id, namn: namn, url: url };
    if (k.dold === true) ut.dold = true;
    return ut;
  });
  var text = JSON.stringify({ lista: lista, kanda: WEBBKAMEROR_FORVAL_.map(function (f) { return f.id; }) });
  if (text.length > 8000) throw httpError_(400, 'Listan är för lång');
  PropertiesService.getScriptProperties().setProperty('WEBBKAMEROR', text);
  logJob_('kameror', 'ÄNDRING', session.user + ': andra kameror = ' + (lista.map(function (k) { return k.namn; }).join(', ') || 'inga'));
  return { lista: lista };
}

// ===== Uppdatera.js =====
/**
 * Självuppdatering från GitHub, samma princip som Fordonshantering (github.gs):
 * var 5:e minut kollar skriptet om mappen backend/ på main i GruteK/savidden-hub har ändrats.
 * I så fall hämtas filerna, syntaxkontrolleras, skrivs in i skriptet och samma webbapp-deployment
 * uppdateras till en ny version. Adressen ändras aldrig och du behöver inte publicera något.
 *
 * Bara kod från repots main-gren och mappen backend/ används, och bara om VARJE commit sedan förra
 * installationen har en signatur som GitHub har verifierat ("Verified"). Commits från Claude och
 * sammanslagningar i GitHubs webbgränssnitt är signerade. En vanlig `git push` med ett stulet lösenord
 * eller nyckel är det inte, och sådan kod hamnar aldrig i skriptet. Inga nycklar till GitHub behövs
 * (repot är publikt). Valfritt: GITHUB_TOKEN (läsbehörighet) om GitHub börjar begränsa anropen.
 */
var GH_REPO_ = 'GruteK/savidden-hub';
var GH_BRANCH_ = 'main';
var GH_DIR_ = 'backend/';
var GH_QUIET_MS_ = 3 * 60000; // vänta tills det varit lugnt i 3 min, så flera pushar blir en version
var GH_MAX_WAIT_MS_ = 12 * 60000; // men vänta aldrig längre än så när ändringar kommer tätt

function jobGithubUpdate() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var result = null;
  try {
    result = githubUpdate_(false);
    if (result) logJob_('github', 'OK', result);
    jobbBra_('github', !!result, !!result);   // utan installation är bara nätet bevisat: en stoppad commit ska stå kvar som fel
  } catch (err) {
    // Annars svarar GitHub 304 nästa gång, och en ändring som avbröts av ett nätfel installeras inte förrän någon pushar igen
    PropertiesService.getScriptProperties().deleteProperty('GH_ETAG_COMMIT');
    jobbFel_('github', err);
  } finally {
    lock.releaseLock();
  }
  // Här och inte i jobTick: hubben kan ha kvar de två äldre triggrarna, och då körs jobTick aldrig
  if (!result) { try { fbKollaVidByte_(); } catch (e) { logJob_('firebase', 'FEL', e.message); } }
  if (!result) { try { kanalKolla_(); } catch (e) { logJob_('mobil', 'FEL', e.message); } }
  // Ekonomins automatiska kontroll körs med den kod som redan är installerad (se EkoData.js)
  if (!result) { try { ekoAutoKorning_(); } catch (e) { logJob_('ekonomi', 'FEL', 'Automatisk kontroll: ' + e.message); } }
  // Färdiga APK-byggen till Drive, där telefonen och plattan hämtar uppdateringar (se Launcher.js)
  if (!result) launcherAutoSync_();
}

/** Returnerar en text om något uppdaterades, annars null. */
function githubUpdate_(force) {
  var props = PropertiesService.getScriptProperties();
  // Medan vi väntar på lugn hämtas commiten utan ETag: annars svarar GitHub 304 vid nästa körning
  // och den sista ändringen installeras aldrig (förrän någon pushar igen).
  var waiting = !!props.getProperty('GITHUB_WAITING_SINCE');
  var commit = ghGet_('/repos/' + GH_REPO_ + '/commits/' + GH_BRANCH_, waiting ? null : 'GH_ETAG_COMMIT');
  if (!commit) return null; // 304: inget nytt
  var sha = commit.sha;
  if (!force && props.getProperty('GITHUB_SHA') === sha) return null;
  var unsigned = unverifiedCommits_(
    props.getProperty('GITHUB_INSTALLED_SHA') || props.getProperty('GITHUB_SHA'), commit);
  if (unsigned.length) {
    props.setProperty('GITHUB_SHA', sha); // larma en gång per ny commit
    throw new Error('GitHub ' + sha.slice(0, 7) + ' installerades inte: commit utan verifierad signatur (' +
      unsigned.slice(0, 5).join(', ') + '). Koden i skriptet är oförändrad.');
  }
  var when = Date.parse(commit.commit && commit.commit.committer && commit.commit.committer.date) || 0;
  var waitingSince = Number(props.getProperty('GITHUB_WAITING_SINCE')) || 0;
  if (!force && Date.now() - when < GH_QUIET_MS_) {
    // Nästa körning tar den, utom när nya commits kommit hela tiden i över 12 minuter
    if (!waitingSince) { props.setProperty('GITHUB_WAITING_SINCE', String(Date.now())); return null; }
    if (Date.now() - waitingSince < GH_MAX_WAIT_MS_) return null;
  }

  var tree = ghGet_('/repos/' + GH_REPO_ + '/git/trees/' + sha + '?recursive=1');
  var blobs = {};
  (tree.tree || []).forEach(function (t) {
    if (t.type === 'blob' && t.path.indexOf(GH_DIR_) === 0 && /^[A-Za-z0-9_-]+\.(js|json)$/.test(t.path.slice(GH_DIR_.length))) {
      blobs[t.path.slice(GH_DIR_.length)] = t.sha;
    }
  });
  if (!force && props.getProperty('GITHUB_BLOBS') === JSON.stringify(blobs)) {
    props.setProperty('GITHUB_SHA', sha);
    props.deleteProperty('GITHUB_WAITING_SINCE');
    return null; // ändringen gällde bara webbsidan
  }

  var files = Object.keys(blobs).sort().map(function (name) {
    var url = 'https://raw.githubusercontent.com/' + GH_REPO_ + '/' + sha + '/' + GH_DIR_ + name;
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Kunde inte hämta ' + name + ' (' + res.getResponseCode() + ')');
    var isManifest = name === 'appsscript.json';
    return { name: isManifest ? 'appsscript' : name.replace(/\.js$/, ''), type: isManifest ? 'JSON' : 'SERVER_JS', source: res.getContentText('UTF-8') };
  });

  var errors = [];
  files.forEach(function (f) {
    try {
      if (f.type === 'JSON') JSON.parse(f.source);
      else new Function(f.source); // kompilerar bara, kör inget
    } catch (e) { errors.push(f.name + ': ' + e.message); }
  });
  var names = files.map(function (f) { return f.name; });
  if (names.indexOf('appsscript') === -1) errors.push('appsscript.json saknas');
  if (names.indexOf('Uppdatera') === -1) errors.push('Uppdatera.js saknas (då kan skriptet inte uppdatera sig själv längre)');
  if (errors.length) {
    props.setProperty('GITHUB_SHA', sha); // försök inte igen med samma commit
    throw new Error('GitHub ' + sha.slice(0, 7) + ' installerades inte: ' + errors.join(' · '));
  }

  scriptApi_('put', '/content', { files: files });
  var version = scriptApi_('post', '/versions', { description: 'GitHub ' + sha.slice(0, 7) });
  var deploymentId = prop_('DEPLOYMENT_ID');
  if (deploymentId) {
    scriptApi_('put', '/deployments/' + deploymentId, {
      deploymentConfig: {
        scriptId: ScriptApp.getScriptId(), versionNumber: version.versionNumber,
        manifestFileName: 'appsscript', description: 'GitHub ' + sha.slice(0, 7)
      }
    });
  }
  props.setProperty('GITHUB_SHA', sha);
  props.setProperty('GITHUB_INSTALLED_SHA', sha);
  props.deleteProperty('GITHUB_WAITING_SINCE');
  props.setProperty('GITHUB_BLOBS', JSON.stringify(blobs));
  var note = version.versionNumber > 180 ? ' VARNING: ' + version.versionNumber + ' av 200 versioner använda.' : '';
  return 'Uppdaterad till GitHub ' + sha.slice(0, 7) + ' (version ' + version.versionNumber + ').' + note;
}

/**
 * Returnerar de commits (kort sha) som saknar verifierad signatur, från förra installerade commit
 * fram till `head`. Utan tidigare installation kontrolleras bara `head`. Så kan inte en osignerad
 * commit smyga med under en signerad commit som läggs ovanpå.
 */
function unverifiedCommits_(installedSha, head) {
  var commits = [head];
  if (installedSha && installedSha !== head.sha) {
    var cmp = ghGet_('/repos/' + GH_REPO_ + '/compare/' + installedSha + '...' + head.sha + '?per_page=250');
    if ((cmp.total_commits || 0) > (cmp.commits || []).length) {
      return ['för många commits sedan ' + installedSha.slice(0, 7) + ' för att kontrollera'];
    }
    commits = (cmp.commits || []).concat([head]);
  }
  return commits.filter(function (c) {
    return !(c.commit && c.commit.verification && c.commit.verification.verified === true);
  }).map(function (c) {
    return String(c.sha).slice(0, 7) + ' ' + ((c.commit && c.commit.verification && c.commit.verification.reason) || 'okänd');
  });
}

/** GET mot GitHubs API. Med etagKey används villkorlig hämtning (304 räknas inte mot GitHubs gräns). */
function ghGet_(path, etagKey) {
  var props = PropertiesService.getScriptProperties();
  var headers = { Accept: 'application/vnd.github+json' };
  var token = props.getProperty('GITHUB_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  var etag = etagKey && props.getProperty(etagKey);
  if (etag) headers['If-None-Match'] = etag;
  var res = UrlFetchApp.fetch('https://api.github.com' + path, { headers: headers, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 304) return null;
  if (code !== 200) throw new Error('GitHub svarade ' + code + ' för ' + path);
  if (etagKey) {
    var h = res.getHeaders();
    var newTag = h.ETag || h.Etag || h.etag;
    if (newTag) props.setProperty(etagKey, newTag);
  }
  return JSON.parse(res.getContentText());
}

/** Anrop till Apps Script API för det egna projektet. Kräver att Apps Script API är påslaget. */
function scriptApi_(method, path, body) {
  var opts = {
    method: method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (body) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + path, opts);
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    var msg = res.getContentText().slice(0, 300);
    if (/User has not enabled the Apps Script API/i.test(msg)) {
      throw new Error('Apps Script API är avstängt för ditt konto. Slå på det på https://script.google.com/home/usersettings och kör igen.');
    }
    if (/has not been used in project|SERVICE_DISABLED|accessNotConfigured/i.test(msg)) {
      throw new Error('Skriptets Google Cloud-projekt (standardprojektet) kan inte använda Apps Script API. ' +
        'Byt projekt under Projektinställningar > Google Cloud Platform-projekt till samma projektnummer som ' +
        'Fordonshantering använder, och kör installera igen.');
    }
    throw new Error('Apps Script API svarade ' + code + ': ' + msg);
  }
  return res.getContentText() ? JSON.parse(res.getContentText()) : {};
}

// ===== Installera.js =====
/**
 * KÖR DENNA EN GÅNG: välj "installera" i listan överst i editorn och klicka Kör.
 *
 * Innan dess: lägg in fyra Script Properties (Projektinställningar > Script properties):
 *   HUB_ANVANDARE_niklas ditt lösenord till hubben, minst 10 tecken (byts direkt mot en hash).
 *                        Fler användare: HUB_ANVANDARE_<namn>, t.ex. HUB_ANVANDARE_sambo.
 *   TIBBER_TOKEN         från developer.tibber.com
 *   VRM_TOKEN            från VRM > Preferences > Integrations > Access tokens
 *   VRM_INSTALLATION_ID  siffrorna i VRM-adressen
 *
 * installera() gör resten: hittar Drive-mappen och kalkylarken, testar Tibber och VRM,
 * startar importen, skapar webbappen och skriver ut adressen i loggen.
 */
function installera() {
  var props = PropertiesService.getScriptProperties();
  var steg = function (text) { console.log('✓ ' + text); };

  // 1. Lösenord
  usersMigrate_();
  var users = Object.keys(props.getProperties()).filter(function (k) { return k.indexOf('HUB_HASH_') === 0; })
    .map(function (k) { return k.slice('HUB_HASH_'.length); });
  if (!users.length) throw new Error('Lägg in HUB_ANVANDARE_<namn> (lösenord, minst 10 tecken) i Script Properties och kör igen.');
  steg('Användare: ' + users.join(', ') + ' (lösenorden är sparade som hash)');

  // 2. Mappen skriptet ligger i, och kalkylarken där
  var folder = DriveApp.getFileById(ScriptApp.getScriptId()).getParents().next();
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  props.setProperty('IMPORT_SHEET_ID', findOrCreateSheet_(folder, 'Savidden Hub – Import'));
  props.setProperty('ARCHIVE_SHEET_ID', findOrCreateSheet_(folder, 'Savidden Hub – Arkiv'));
  sheet_('import', 'logg'); sheet_('archive', 'vrm_dag');
  var index = readIndex_(); index.dirty = true; saveIndex_(index);
  steg('Drive-mappen "' + folder.getName() + '" och kalkylarken är kopplade');

  // 3. Källor
  ['TIBBER_TOKEN', 'VRM_TOKEN', 'VRM_INSTALLATION_ID'].forEach(function (k) {
    if (!prop_(k)) console.log('! ' + k + ' saknas i Script Properties');
  });
  try {
    var p = tibberPrices_();
    steg('Tibber svarar: pris nu ' + (p.current ? p.current.total : '?') + ' kr/kWh');
  } catch (e) { console.log('! Tibber: ' + e.message); }
  try {
    var v = vrmNow_();
    steg('VRM svarar: batteri ' + v.batterySoc + ' %, sol ' + v.pvPower + ' W');
  } catch (e2) { console.log('! VRM: ' + e2.message); }

  // 4. Triggers + historik om en minut
  steg('Schema: ' + setupTriggers_());
  ScriptApp.newTrigger('jobBackfillOnce').timeBased().after(60 * 1000).create();
  steg('Historiken hämtas om en minut (se fliken logg i Import-bladet)');

  // 5. Webbappen
  try {
    var url = ensureDeployment_();
    steg('Webbappen finns');
    console.log('\nSKICKA DENNA ADRESS TILL CLAUDE:\n' + url + '\n');
  } catch (e3) {
    console.log('! Webbappen: ' + e3.message);
  }

  // 6. Baslinje för självuppdateringen
  try { githubUpdate_(true); steg('Koden stämmer med GitHub, uppdateras automatiskt var 5:e minut'); }
  catch (e4) { console.log('! GitHub: ' + e4.message); }
}

function findOrCreateSheet_(folder, name) {
  var it = folder.getFilesByName(name);
  if (it.hasNext()) return it.next().getId();
  var ss = SpreadsheetApp.create(name);
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss.getId();
}

/** Skapar webbapp-deploymenten första gången (via Apps Script API) och sparar DEPLOYMENT_ID. */
function ensureDeployment_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DEPLOYMENT_ID');
  if (!id) {
    var list = scriptApi_('get', '/deployments').deployments || [];
    var existing = list.filter(function (d) {
      return (d.entryPoints || []).some(function (e) { return e.entryPointType === 'WEB_APP'; }) &&
        d.deploymentConfig && d.deploymentConfig.versionNumber;
    })[0];
    if (existing) {
      id = existing.deploymentId;
    } else {
      var version = scriptApi_('post', '/versions', { description: 'Första installationen' });
      id = scriptApi_('post', '/deployments', {
        versionNumber: version.versionNumber, manifestFileName: 'appsscript', description: 'Savidden Hub'
      }).deploymentId;
    }
    props.setProperty('DEPLOYMENT_ID', id);
  }
  return 'https://script.google.com/macros/s/' + id + '/exec';
}

// ===== Ekonomi.js =====
/**
 * Avdelningen Ekonomi: läs-API som bygger på hubbens egna JSON-filer (se EkoData.js).
 *
 * Kalkylarken används bara vid flytten. Deras id:n ligger i Script Property EKO_KONFIG (JSON) och
 * finns aldrig i koden:
 *   {
 *     "gemensam": "<ark-id>",
 *     "personer": [
 *       { "id": "<hubbens användarnamn>", "namn": "<visningsnamn>", "ark": "<ark-id>",
 *         "overforing": "<regex: överföring till de gemensamma kontona>",
 *         "konton": [ { "flik": "<flik>", "typ": "bank|swed|avanza", "namn": "<visningsnamn>" } ] }
 *     ]
 *   }
 * Personernas ordning följer gemensamma inställningarna C11 (första) och C12 (andra).
 * Alla inloggade hubbanvändare ser hela ekonomin (Niklas 2026-12-16).
 */

var EKO_CACHE_TTL_ = 21600;
var EKO_OV_ = { flik: 'Egna kategorier', forsta: 7, sista: 300 };
var EKO_LABEL_EXT_ = 'Utökade inställningar (JSON)';
var EKO_DEF_MERGE_ = 'youtube* = YouTube';

/* Arkens id:n, bara för flytten och kontrollen. */
function ekoKonfig_() {
  var raw = PropertiesService.getScriptProperties().getProperty('EKO_KONFIG');
  if (!raw) throw httpError_(503, 'Lägg in EKO_KONFIG i hubbens Script Properties först.');
  var k;
  try { k = JSON.parse(raw); } catch (e) { throw httpError_(503, 'EKO_KONFIG är inte giltig JSON.'); }
  if (!k || !k.gemensam || !Array.isArray(k.personer) || !k.personer.length) throw httpError_(503, 'EKO_KONFIG saknar gemensam eller personer.');
  k.personer.forEach(function (p) { p.id = normalizeUser_(p.id); p.konton = Array.isArray(p.konton) ? p.konton : []; });
  return k;
}
/* Personer och konton efter flytten. */
function ekoKonfigJson_() {
  var k = ekoLas_('konfig');
  if (!k) throw httpError_(409, 'Ekonomin är inte flyttad till hubben än.');
  return k;
}

/* ---------- hjälpare (samma tolkning som gamla appen) ---------- */
function ekoIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Stockholm', 'yyyy-MM-dd');
  var m = String(v == null ? '' : v).trim().match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
}
function ekoNum_(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).replace(/[−–]/g, '-').replace(/[\s ]/g, '').replace(/kr$/i, '');
  if (s === '') return null;
  if (s.indexOf(',') > -1 && s.indexOf('.') > -1) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  var n = parseFloat(s);
  return isNaN(n) ? null : n;
}
function ekoTxt_(v) { return String(v == null ? '' : v).trim(); }
function ekoN2_(v) { var x = ekoNum_(v); return x === null ? '' : Math.round(x * 100) / 100; }
function ekoOvKey_(date, desc, amt) { return ekoIso_(date) + '|' + ekoTxt_(desc) + '|' + ekoN2_(amt); }
function ekoEsc_(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* Gzippad JSON i skriptcachen, i bitar under 100 kB, nyckel med datans version. */
function ekoCachePut_(name, obj) {
  try {
    var z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'application/octet-stream', 'x')).getBytes());
    var n = Math.ceil(z.length / 90000), m = {};
    m['eko:' + name + ':n'] = String(n);
    for (var i = 0; i < n; i++) m['eko:' + name + ':' + i] = z.substr(i * 90000, 90000);
    CacheService.getScriptCache().putAll(m, EKO_CACHE_TTL_);
  } catch (e) { /* för stort eller cachen nere: räkna om nästa gång */ }
}
function ekoCacheGet_(name) {
  try {
    var c = CacheService.getScriptCache(), n = +c.get('eko:' + name + ':n');
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push('eko:' + name + ':' + i);
    var got = c.getAll(keys), z = '';
    for (var j = 0; j < n; j++) { var p = got['eko:' + name + ':' + j]; if (p == null) return null; z += p; }
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(z), 'application/x-gzip', 'x')).getDataAsString());
  } catch (e) { return null; }
}
function ekoCached_(name, params, fn) {
  var key = name + ':' + ekoVersion_();
  if (!params.force) { var hit = ekoCacheGet_(key); if (hit) return hit; }
  var res = fn();
  res.version = ekoVersion_();
  ekoCachePut_(key, res);
  return res;
}

/* ---------- inställningar ---------- */
function ekoInst_() { return ekoLas_('installningar', { celler: {}, etiketter: {} }); }
function ekoExt_(inst) {
  var o = {};
  try { var s = (inst.etiketter || {})[EKO_LABEL_EXT_]; if (s) o = JSON.parse(s); } catch (e) { o = {}; }
  var ex = o.external || {};
  return {
    external: { names: ekoTxt_(ex.names).replace(/[\r\n]+/g, '|').slice(0, 400), income: !!ex.income },
    merge: o.merge === undefined || o.merge === null ? EKO_DEF_MERGE_ : ekoTxt_(o.merge).replace(/\r/g, '').slice(0, 1500)
  };
}
function ekoMergeRegler_(s) {
  var out = [];
  String(s || '').split(/\n+/).forEach(function (l) {
    var i = l.indexOf('='); if (i < 1) return;
    var f = ekoTxt_(l.slice(0, i)).toLowerCase(), t = ekoTxt_(l.slice(i + 1)); if (!f || !t) return;
    var pre = f.charAt(f.length - 1) === '*'; if (pre) f = f.slice(0, -1);
    if (f) out.push({ f: f, pre: pre, t: t });
  });
  return out;
}
function ekoMergeNamn_(rules, v) {
  var l = String(v || '').toLowerCase();
  for (var i = 0; i < rules.length; i++) { if (rules[i].pre ? l.indexOf(rules[i].f) === 0 : l === rules[i].f) return rules[i].t; }
  return v;
}

/* ---------- gemensamma kontona ---------- */
function ekoKontoRoll_(konfig, roll) {
  return konfig.konton.filter(function (k) { return k.agare === 'gem' && k.roll === roll; })[0] || null;
}
function ekoIcaRader_(konto) {
  if (!konto) return [];
  var out = [];
  (ekoLas_('tx-' + konto.id, { rader: [] }).rader || []).forEach(function (r) {
    var dt = ekoIso_(r[0]), a = ekoNum_(r[3]);
    if (dt && a !== null) out.push([dt, ekoTxt_(r[1]).replace(/\s+/g, ' '), ekoTxt_(r[2]), a]);
  });
  return out;
}

/* Köp och avgifter på det gemensamma kontot blir utgifter. Kategori och inköpsställe lånas från hur liknande köp
 * kategoriserats hos personerna. */
function ekoIcaUtgifter_(ica, personal, defCat, src, ext) {
  var memo = {}, rows = [];
  function guess(text) {
    var key = text.toLowerCase().slice(0, 11);
    if (memo[key]) return memo[key];
    var votes = {}, best = null;
    personal.forEach(function (r) {
      if (r[4] !== 'Utgift' || String(r[1]).toLowerCase().indexOf(key) < 0) return;
      var k = r[3] + '|' + r[2];
      votes[k] = (votes[k] || 0) + 1;
      if (!best || votes[k] > votes[best]) best = k;
    });
    var res = best ? { cat: best.split('|')[0], co: best.split('|').slice(1).join('|') } : { cat: defCat, co: text };
    memo[key] = res;
    return res;
  }
  ica.forEach(function (r) {
    var typ = r[2], a = r[3];
    if (src === 'rak') {
      if (a < 0) { var gr = guess(r[1]); rows.push([r[0], r[1], gr.co, gr.cat, 'Utgift', a, 0, '', '', 0, 0, 'rak']); }
    } else if (ext && a > 0 && ext.rx.test(r[1])) rows.push([r[0], r[1], r[1], ext.cat, 'Inkomst', a, 0, '', '', 0, 0, 'ica']);
    else if (typ === 'Korttransaktion' && a < 0) { var g = guess(r[1]); rows.push([r[0], r[1], g.co, g.cat, 'Utgift', a, 0, '', '', 0, 0, 'ica']); }
    else if (/^avgift/i.test(r[1]) && a < 0) rows.push([r[0], r[1], 'ICA Banken', 'Försäkring & Avgifter', 'Utgift', a, 0, '', '', 0, 0, 'ica']);
  });
  return rows;
}

/* Insättningar på de gemensamma kontona: [datum, beskrivning, belopp]. Räknas inte som inkomst (pengarna är redan
 * räknade hos den som satte in dem), men visas som Insatt när Gemensamt är valt (Niklas 2026-12-29).
 * Flyttar mellan de två kontona, återköp i butik och utomståendes betalningar som redan är inkomster hoppas över. */
function ekoInsatt_(ica, rak, extRx) {
  function dag(d) { return Date.parse(d + 'T12:00:00Z') / 864e5; }
  function fran(konto, andra, hoppa) {
    var ut = andra.filter(function (r) { return r[3] < 0; }), tagen = {}, butik = {};
    konto.forEach(function (r) { if (r[2] === 'Korttransaktion') butik[r[1].toLowerCase()] = 1; });
    return konto.filter(function (r) {
      if (r[3] <= 0 || butik[r[1].toLowerCase()] || (hoppa && hoppa.test(r[1]))) return false;
      for (var i = 0; i < ut.length; i++) {
        if (!tagen[i] && Math.abs(ut[i][3] + r[3]) < 0.005 && Math.abs(dag(ut[i][0]) - dag(r[0])) <= 3) { tagen[i] = 1; return false; }
      }
      return true;
    });
  }
  return fran(ica, rak, extRx).concat(fran(rak, ica, null)).map(function (r) { return [r[0], r[1], r[3]]; });
}

function ekoGemAndringar_(rows) {
  if (!rows.length) return;
  var rules = [];
  (ekoLas_('regler-gem', { regler: [] }).regler || []).forEach(function (r) {
    if (ekoTxt_(r[0])) { try { rules.push({ rx: new RegExp(ekoTxt_(r[0]), 'i'), co: ekoTxt_(r[1]), cat: ekoTxt_(r[2]) }); } catch (e) { /* ogiltigt mönster */ } }
  });
  var ov = ekoEgnaKarta_('gem');
  rows.forEach(function (r) {
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].rx.test(r[1])) { if (rules[i].co) r[2] = rules[i].co; if (rules[i].cat) r[3] = rules[i].cat; break; }
    }
    var o = ov[ekoOvKey_(r[0], r[1], r[5])];
    if (!o) return;
    if (o.cat) { r[3] = o.cat; r[6] = 1; if (o.cat === 'Intern överföring') { r[10] = 1; r[4] = 'Överföring'; } }
    if (o.newco) { r[2] = o.newco; r[9] = 1; }
    r[7] = o.own; r[8] = o.note;
  });
}

/* Transaktioner som flyttats till företaget (Källa = "<person>:<nyckel>") räknas inte som privata. */
function ekoForetagNycklar_() {
  var out = {}, f = ekoLas_('foretag', {});
  ['sales', 'costs'].forEach(function (kind) { (f[kind] || []).forEach(function (r) { var x = ekoTxt_(r.src); if (x) out[x] = 1; }); });
  return out;
}

/* ---------- Transaktioner ----------
 * Rad: [datum, beskrivning, företag, kategori, typ, belopp, egenKategori(0/1), egenBeskrivning, anteckning,
 *       egetFöretag(0/1), räknasInte(0/1: intern överföring eller företaget), källa ('ica'|'rak' för gemensamma)]
 */
function ekoTransaktioner_(params) {
  return ekoCached_('trans2', params, function () {
    var konfig = ekoKonfigJson_(), inst = ekoInst_(), c = inst.celler || {};
    var on = ekoTxt_(c.C10).toLowerCase() === 'ja';
    var rx = [c.C11, c.C12].map(function (p) {
      try { return (on && p) ? new RegExp(String(p), 'i') : null; } catch (e) { return null; }
    });
    var ext = ekoExt_(inst), extRx = null;
    if (ext.external.income && ext.external.names) {
      var nm = ext.external.names.split('|').map(function (z) { return ekoEsc_(ekoTxt_(z)); }).filter(function (z) { return z.length >= 2; });
      if (nm.length) try { extRx = new RegExp(nm.join('|'), 'i'); } catch (e) { extRx = null; }
    }
    var ica = ekoIcaRader_(ekoKontoRoll_(konfig, 'ica')), rak = ekoIcaRader_(ekoKontoRoll_(konfig, 'rak'));
    var start = ica.length ? ica.reduce(function (m, r) { return r[0] < m ? r[0] : m; }, '9999-99-99') : '';
    var bizKeys = ekoForetagNycklar_();
    var out = { personer: [], gemensam: [], kategorier: {}, standard: {} }, alla = [];
    konfig.personer.forEach(function (p, i) {
      var t = ekoKategorisera_(konfig, p.id), over = null;
      try { over = p.overforing ? new RegExp(String(p.overforing), 'i') : null; } catch (e) { over = null; }
      t.rows.forEach(function (r) {
        var food = start && r[0] >= start && over && over.test(r[1]);
        var isBiz = bizKeys[p.id + ':' + ekoOvKey_(r[0], r[1], r[5])];
        if (isBiz) r[4] = 'Företaget';
        r.push((rx[i] && rx[i].test(r[1])) || food || isBiz ? 1 : 0);
      });
      out.personer.push({ id: p.id, namn: p.namn, rader: t.rows });
      out.kategorier[p.id] = t.cats;
      out.standard[p.id] = t.defs;
      alla = alla.concat(t.rows);
    });
    var sist = konfig.personer[konfig.personer.length - 1].id, forst = konfig.personer[0].id;
    var defExp = out.standard[sist].exp || out.standard[forst].exp || 'Övrigt';
    var defInc = out.standard[sist].inc || out.standard[forst].inc || 'Övriga inkomster';
    out.gemensam = ekoIcaUtgifter_(ica, alla, defExp, 'ica', extRx ? { rx: extRx, cat: defInc } : null)
      .concat(ekoIcaUtgifter_(rak, alla, 'Räkningar', 'rak'));
    ekoGemAndringar_(out.gemensam);
    out.insatt = ekoInsatt_(ica, rak, extRx);
    var mr = ekoMergeRegler_(ext.merge);
    if (mr.length) {
      out.personer.concat([{ id: '_gem', rader: out.gemensam }]).forEach(function (p) {
        p.rader.forEach(function (r) { r[2] = ekoMergeNamn_(mr, r[2]); r[3] = ekoMergeNamn_(mr, r[3]); });
        if (out.kategorier[p.id]) {
          var cs = {}; out.kategorier[p.id].forEach(function (n) { cs[ekoMergeNamn_(mr, n)] = 1; });
          out.kategorier[p.id] = Object.keys(cs).sort();
        }
      });
    }
    var gc = {}; alla.forEach(function (r) { if (r[3]) gc[r[3]] = 1; });
    out.kategorier.gemensam = Object.keys(gc).sort();
    return out;
  });
}

/* ---------- Konton: senaste datum, saldo och per månad för varje konto ---------- */
function ekoKontoManader_(rows) {
  // rows: {d, a, s}
  var M = {};
  rows.forEach(function (r) {
    var key = r.d.slice(0, 7), m = M[key] || (M[key] = { inn: 0, ut: 0, n: 0, last: '', rs: [] });
    if (r.a >= 0) m.inn += r.a; else m.ut += -r.a;
    m.n++;
    if (r.d > m.last) { m.last = r.d; m.rs = []; }
    if (r.d === m.last) m.rs.push(r);
  });
  return Object.keys(M).sort().map(function (key) {
    var m = M[key], rs = m.rs.filter(function (r) { return r.s !== null; });
    // sista raden den dagen = raden vars saldo inte är utgångssaldo för någon annan rad samma dag
    var prev = {}; rs.forEach(function (r) { prev[Math.round((r.s - r.a) * 100)] = 1; });
    var fin = rs.filter(function (r) { return !prev[Math.round(r.s * 100)]; })[0] || rs[0];
    return { m: key, inn: Math.round(m.inn * 100) / 100, ut: Math.round(m.ut * 100) / 100, n: m.n, saldo: fin ? fin.s : null, sist: m.last };
  });
}
function ekoKonton_(params) {
  return ekoCached_('konton', params, function () {
    var konfig = ekoKonfigJson_(), out = { konton: [] };
    konfig.konton.forEach(function (k) {
      var rows = [];
      (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
        var dt, a, s;
        if (k.typ === 'swed') { dt = ekoIso_(r[1]); a = ekoNum_(r[6]); s = ekoNum_(r[7]); }
        else if (k.typ === 'avanza') { dt = ekoIso_(r[0]); a = ekoNum_(r[6]); s = null; }
        else if (k.typ === 'ica') { dt = ekoIso_(r[0]); a = ekoNum_(r[3]); s = ekoNum_(r[4]); }
        else { dt = ekoIso_(r[0]); a = ekoNum_(r[2]); s = ekoNum_(r[3]); }
        if (dt && a !== null) rows.push({ d: dt, a: a, s: s });
      });
      var man = ekoKontoManader_(rows), lm = man[man.length - 1];
      out.konton.push({ id: k.id, agare: k.agare, namn: k.namn, typ: k.typ, roll: k.roll || '', antal: rows.length,
        senast: lm ? { d: lm.sist, saldo: lm.saldo } : null, manader: man.slice(-24) });
    });
    return out;
  });
}

/* ---------- Skatt: Avanza-transaktioner per år och konto ---------- */
function ekoSkatt_(params) {
  return ekoCached_('skatt', params, function () {
    var konfig = ekoKonfigJson_(), out = { personer: [] };
    konfig.personer.forEach(function (p) {
      var konton = konfig.konton.filter(function (k) { return k.agare === p.id && k.typ === 'avanza'; });
      if (!konton.length) return;
      var o = { id: p.id, namn: p.namn, ar: {} };
      konton.forEach(function (k) {
        (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
          var dt = ekoIso_(r[0]), am = ekoNum_(r[6]);
          if (!dt || am === null) return;
          var y = dt.slice(0, 4), typ = ekoTxt_(r[2]) || 'Okänd', ko = ekoTxt_(r[1]) || 'Okänt konto';
          var Y = o.ar[y] || (o.ar[y] = { typer: {}, konton: {} });
          var T = Y.typer[typ] || (Y.typer[typ] = { s: 0, n: 0 }); T.s += am; T.n++;
          var A = Y.konton[ko] || (Y.konton[ko] = { inn: 0, ut: 0, ranta: 0, skatt: 0, res: 0, n: 0 }); A.n++;
          if (/ins[aä]ttning/i.test(typ)) A.inn += am;
          else if (/uttag/i.test(typ)) A.ut += Math.abs(am);
          else if (/ränta/i.test(typ) && !/skatt/i.test(typ)) A.ranta += am;
          else if (/skatt/i.test(typ)) A.skatt += am;
          var rs = ekoNum_(r[12]); if (rs !== null && /s[äa]lj/i.test(typ)) A.res += rs;
        });
      });
      out.personer.push(o);
    });
    return out;
  });
}

/* Vem som är inloggad och vilka personer som finns, för att visa "dina" siffror först. */
function ekoStart_(session) {
  var konfig = ekoLas_('konfig');
  if (!konfig) return { flyttad: false, agare: session.user === hubOwner_(), konfigurerad: !!prop_('EKO_KONFIG') };
  return { flyttad: true, flyttadTid: konfig.flyttad, jag: session.user, agare: session.user === hubOwner_(), version: ekoVersion_(),
    personer: konfig.personer.map(function (p) { return { id: p.id, namn: p.namn }; }) };
}

/* ---------- Budget: månadens utfall mot budgeten i gemensamma inställningarna ----------
 * Rörliga kategorier = budgetkategorier som inte är räkningskategorier (fasta). "Kvar" och "takt" gäller
 * de rörliga plus månadens extra utgifter. Utfall = hushållets utgifter (båda + gemensamma kontona) utan
 * interna överföringar och företagsrader.
 */
function ekoBudgetKonfig_(inst) {
  var et = inst.etiketter || {}, out = { kat: {}, extra: {}, el: {}, fasta: {}, sparMal: null };
  String(et['Budget per månad (kategori=belopp)'] || '').split('|').forEach(function (x) {
    var i = x.lastIndexOf('='); if (i <= 0) return;
    var n = ekoNum_(x.slice(i + 1)); if (n > 0) out.kat[ekoTxt_(x.slice(0, i))] = n;
  });
  String(et['Extra utgifter per månad (månad=namn=belopp)'] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='), z = x.lastIndexOf('=');
    if (a > 0 && z > a) {
      var m = ekoTxt_(x.slice(0, a)), v = ekoNum_(x.slice(z + 1));
      if (/^\d{4}-\d{2}$/.test(m) && v > 0) (out.extra[m] = out.extra[m] || []).push({ n: ekoTxt_(x.slice(a + 1, z)), v: v });
    }
  });
  String(et['Planerad elkostnad per månad (månad=belopp)'] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='); if (a < 1) return;
    var m = ekoTxt_(x.slice(0, a)), v = ekoNum_(x.slice(a + 1));
    if (/^\d{4}-\d{2}$/.test(m) && v > 0) out.el[m] = Math.round(v);
  });
  Object.keys(et).forEach(function (k) {
    if (/^Räkningskategorier /.test(k)) String(et[k] || '').split('|').forEach(function (c) { c = ekoTxt_(c); if (c) out.fasta[c] = 1; });
  });
  var sm = ekoNum_(et['Månadssparmål (kr)']); if (sm > 0) out.sparMal = sm;
  return out;
}

function ekoBudget_(params) {
  var manad = /^\d{4}-\d{2}$/.test(String(params.manad || '')) ? params.manad : Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM');
  return ekoCached_('budget:' + manad + ':' + Utilities.formatDate(new Date(), 'Europe/Stockholm', 'dd'), params, function () {
    var t = ekoTransaktioner_({}), B = ekoBudgetKonfig_(ekoInst_());
    var y = +manad.slice(0, 4), m = +manad.slice(5, 7), dagar = new Date(y, m, 0).getDate();
    var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
    var gatt = idag.slice(0, 7) > manad ? dagar : idag.slice(0, 7) < manad ? 0 : +idag.slice(8, 10);
    var utfall = {}, perDag = [], senast = '';
    for (var d = 0; d < dagar; d++) perDag.push(0);
    var rader = [];
    t.personer.forEach(function (p) { rader = rader.concat(p.rader); });
    rader = rader.concat(t.gemensam);
    rader.forEach(function (r) {
      if (r[0] > senast) senast = r[0];
      if (r[0].slice(0, 7) !== manad || r[10] || r[4] !== 'Utgift') return;
      utfall[r[3]] = (utfall[r[3]] || 0) - r[5];
      if (!B.fasta[r[3]]) perDag[+r[0].slice(8, 10) - 1] += -r[5];
    });
    var kat = {}, rorlig = { budget: 0, utfall: 0 }, fast = { budget: 0, utfall: 0 };
    Object.keys(B.kat).concat(Object.keys(utfall)).forEach(function (k) { kat[k] = 1; });
    var lista = Object.keys(kat).map(function (k) {
      var b = B.kat[k] || 0, u = Math.round((utfall[k] || 0) * 100) / 100, f = !!B.fasta[k];
      var g = f ? fast : rorlig; g.budget += b; g.utfall += u;
      return { k: k, budget: b, utfall: u, fast: f };
    }).sort(function (a, b) { return (b.utfall - b.budget) - (a.utfall - a.budget); });
    var extra = B.extra[manad] || [];
    extra.forEach(function (x) { rorlig.budget += x.v; });
    var takt = gatt ? rorlig.budget * gatt / dagar : 0, kvar = rorlig.budget - rorlig.utfall, dagarKvar = dagar - gatt;
    var acc = 0;
    return {
      manad: manad, dagar: dagar, dagarGatt: gatt, senastData: senast,
      rorlig: { budget: Math.round(rorlig.budget), utfall: Math.round(rorlig.utfall), kvar: Math.round(kvar), takt: Math.round(takt),
        kvarPerDag: dagarKvar > 0 ? Math.round(kvar / dagarKvar) : null },
      fasta: { budget: Math.round(fast.budget), utfall: Math.round(fast.utfall) },
      extra: extra, elPlan: B.el[manad] || null, sparMal: B.sparMal,
      kategorier: lista,
      kurva: perDag.map(function (v) { acc += v; return Math.round(acc); }).slice(0, gatt || 0)
    };
  });
}

/* Litet block till launcher-feeden: bara summor och högst tre kategorinamn. */
function ekoBudgetFeed_() {
  var b = ekoBudget_({});
  var over = b.kategorier.filter(function (k) { return !k.fast && k.budget > 0 && k.utfall > k.budget; }).slice(0, 3)
    .map(function (k) { return { k: k.k, over: Math.round(k.utfall - k.budget) }; });
  return {
    manad: b.manad, dagar: b.dagar, dagarGatt: b.dagarGatt, senastData: b.senastData,
    budget: b.rorlig.budget, utfall: b.rorlig.utfall, kvar: b.rorlig.kvar, takt: b.rorlig.takt, kvarPerDag: b.rorlig.kvarPerDag,
    fasta: b.fasta, over: over, kurva: b.kurva,
    // Alla kategorier (plattans budgetpopup, Niklas 2026-12-19): namn, budget, utfall, fast eller rörlig.
    kat: b.kategorier.filter(function (k) { return k.budget > 0 || k.utfall > 0; })
      .map(function (k) { return { k: k.k, b: Math.round(k.budget), u: Math.round(k.utfall), f: !!k.fast }; }),
    // Plattans ekonomikort (Niklas 2026-12-19): största utgifterna, in/ut per månad, vanligaste ställena
    tid: ekoTidFeed_()
  };
}

/* Största utgifter senaste 30 dagarna, inkomster och utgifter per månad (6 mån) och vanligaste ställena (90 dagar).
 * Samma urval som budgeten: bara Utgift/Inkomst, inte överföringar, sparande eller bortfiltrerade rader. */
function ekoTidFeed_() {
  var t = ekoTransaktioner_({}), rader = [];
  t.personer.forEach(function (p) { rader = rader.concat(p.rader); });
  rader = rader.concat(t.gemensam);
  var nu = new Date(), dag = function (n) { return Utilities.formatDate(new Date(nu.getTime() - n * 864e5), 'Europe/Stockholm', 'yyyy-MM-dd'); };
  var d30 = dag(30), d90 = dag(90), m6 = dag(186).slice(0, 7);
  var stora = [], manad = {}, stallen = {};
  rader.forEach(function (r) {
    if (r[10]) return;
    var ut = r[4] === 'Utgift', ink = r[4] === 'Inkomst';
    if (!ut && !ink) return;
    var m = r[0].slice(0, 7);
    if (m >= m6) {
      var x = manad[m] || (manad[m] = { m: m, in: 0, ut: 0 });
      if (ut) x.ut += -r[5]; else x.in += r[5];
    }
    if (!ut) return;
    var namn = ekoTxt_(r[2]) || ekoTxt_(r[1]);
    if (r[0] >= d30) stora.push({ d: r[0], s: namn, k: r[3] || '', b: Math.round(-r[5]) });
    if (r[0] >= d90 && namn) {
      var st = stallen[namn] || (stallen[namn] = { s: namn, b: 0, n: 0 });
      st.b += -r[5]; st.n++;
    }
  });
  stora.sort(function (a, b) { return b.b - a.b; });
  return {
    stora: stora.slice(0, 10),
    flode: Object.keys(manad).sort().map(function (k) { var x = manad[k]; return { m: x.m, in: Math.round(x.in), ut: Math.round(x.ut) }; }),
    stallen: Object.keys(stallen).map(function (k) { return stallen[k]; }).sort(function (a, b) { return b.b - a.b; }).slice(0, 10)
      .map(function (x) { return { s: x.s, b: Math.round(x.b), n: x.n }; })
  };
}

// ===== EkoData.js =====
/**
 * Ekonomi: lagring i hubbens egna JSON-filer och regelmotorn som ersätter kalkylarkens formler.
 *
 * Filer i Drive-mappen data/eko/ (bara ägarens Drive, aldrig i repot):
 *   konfig.json               { personer: [{id, namn, overforing}], konton: [{id, agare, namn, typ}] }
 *   tx-<konto>.json           { rader: [[...kolumner som i banken...]] }  hela historiken per konto
 *   regler-<agare>.json       personer: { sparande, defInk, defUtg, defStalle, inkomst:[[m,k]], utgift:[[m,k]], stallen:[[m,n]] }
 *                             gem:      { regler: [[mönster, inköpsställe, kategori]] }
 *   egna-<agare>.json         { rader: [[datum, företag, beskrivning, kategori, typ, belopp, egen beskr, anteckning, nytt företag]] }
 *   installningar.json        { celler: {C10, C11, C12}, etiketter: {etikett: värde} }  (gemensamma inställningar)
 *   sparande-<agare>.json     ögonblicksbild av fliken Sparande (fas 1)
 *   foretag.json              { sales, costs, made, inv, prods } listor med objekt
 *
 * <agare> är en persons id (hubbens användarnamn) eller "gem" för de gemensamma kontona.
 *
 * Flytten (ekoMigrera_) läser kalkylarken EN gång och rör dem inte. Arkens id:n behövs bara då och läses
 * från Script Property EKO_KONFIG (se Ekonomi.js), aldrig från koden.
 */

var EKO_NAMN_RE_ = /^[a-z0-9åäö._ -]{1,60}$/;

/* ---------- lagring ---------- */
function ekoMapp_() { return dataFolder_('eko'); }
function ekoFilId_(namn) {
  var ck = 'id:eko:' + namn, cache = CacheService.getScriptCache(), id = cache.get(ck);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) { cache.remove(ck); } }
  var it = ekoMapp_().getFilesByName(namn + '.json');
  if (!it.hasNext()) return null;
  var f = it.next();
  cache.put(ck, f.getId(), 21600);
  return f;
}
function ekoLas_(namn, standard) {
  if (!EKO_NAMN_RE_.test(namn)) throw httpError_(400, 'Ogiltigt filnamn');
  var f = ekoFilId_(namn);
  if (!f) return standard === undefined ? null : standard;
  return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
}
function ekoSkriv_(namn, obj) {
  if (!EKO_NAMN_RE_.test(namn)) throw httpError_(400, 'Ogiltigt filnamn');
  var text = JSON.stringify(obj), f = ekoFilId_(namn);
  if (f) f.setContent(text);
  else ekoMapp_().createFile(namn + '.json', text, 'application/json');
  ekoNyVersion_();
}
/* Versionen ändras vid varje skrivning och styr cachen för beräknade svar. */
function ekoVersion_() { return PropertiesService.getScriptProperties().getProperty('EKO_VERSION') || '0'; }
function ekoNyVersion_() { PropertiesService.getScriptProperties().setProperty('EKO_VERSION', String(Date.now())); }

/* ---------- regelmotorn (samma resultat som formlerna i fliken AI) ---------- */
/* Mönster som i arket: flera sökord med |, * är ett vanligt tecken, skiftlägesokänsligt. Tomt mönster träffar inget. */
function ekoMonster_(p) {
  var c = ekoTxt_(p).replace(/\s*\|\s*/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '').replace(/(^|[^\\])\*/g, '$1[*]');
  if (!c) return null;
  try { return new RegExp(c, 'i'); } catch (e) { return null; }
}
function ekoTraff_(rx, text) { return !!(rx && rx.test(String(text))); }

function ekoKompileraRegler_(r) {
  r = r || {};
  function lista(l) { return (l || []).map(function (x) { return { rx: ekoMonster_(x[0]), v: ekoTxt_(x[1]) }; }).filter(function (x) { return x.rx; }); }
  return {
    sparande: ekoMonster_(r.sparande), interna: ekoMonster_(r.interna),
    defInk: ekoTxt_(r.defInk) || 'Övriga inkomster', defUtg: ekoTxt_(r.defUtg) || 'Övrigt', defStalle: ekoTxt_(r.defStalle) || 'Övriga inköp',
    inkomst: lista(r.inkomst), utgift: lista(r.utgift), stallen: lista(r.stallen)
  };
}
function ekoForsta_(lista, text) {
  for (var i = 0; i < lista.length; i++) { if (ekoTraff_(lista[i].rx, text)) return lista[i].v; }
  return null;
}

/* Egna ändringar per nyckel datum|beskrivning|belopp. Som i arket gäller den FÖRSTA raden med samma nyckel,
 * för kategori bland rader med kategori och för nytt företag bland rader med nytt företag. */
function ekoEgnaKarta_(agare) {
  var map = {};
  (ekoLas_('egna-' + agare, { rader: [] }).rader || []).forEach(function (v) {
    var key = ekoOvKey_(v[0], v[2], v[5]), o = map[key] || (map[key] = { co: ekoTxt_(v[1]), cat: '', own: ekoTxt_(v[6]), note: ekoTxt_(v[7]), newco: '', intern: false, harKat: false });
    var cat = ekoTxt_(v[3]), newco = ekoTxt_(v[8]);
    if (cat && !o.harKat) { o.cat = cat; o.harKat = true; }
    if (newco && !o.newco) o.newco = newco;
    if (cat === 'Intern överföring') o.intern = true; // räcker att någon rad säger intern överföring
  });
  return map;
}

/* En persons transaktioner i den form fliken AI hade: [datum, beskrivning, belopp, saldo, konto].
 * Beskrivningen får enkla mellanslag, som TRIM i arkets formler. */
function ekoPersonKallor_(konfig, pid) {
  var out = [];
  konfig.konton.filter(function (k) { return k.agare === pid && (k.typ === 'bank' || k.typ === 'swed'); }).forEach(function (k) {
    (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
      if (k.typ === 'bank') {
        if (ekoIso_(r[0])) out.push([ekoIso_(r[0]), ekoTxt_(r[1]).replace(/\s+/g, ' '), ekoNum_(r[2]) || 0, ekoNum_(r[3]), k.namn]);
      } else {
        var dt = ekoIso_(r[1]);
        if (!dt) return;
        var b = ekoTxt_(r[5]), e = ekoTxt_(r[4]);
        out.push([dt, (b + (e === '' || b.indexOf(e) >= 0 ? '' : ' ' + e)).replace(/\s+/g, ' ').trim(), ekoNum_(r[6]) || 0, ekoNum_(r[7]), k.namn]);
      }
    });
  });
  // Nyast först, och i samma ordning som banken inom samma dag
  return out.map(function (r, i) { return { r: r, i: i }; })
    .sort(function (a, b) { return a.r[0] < b.r[0] ? 1 : a.r[0] > b.r[0] ? -1 : a.i - b.i; })
    .map(function (x) { return x.r; });
}

/* Kategoriserade rader för en person:
 * [datum, beskrivning, företag, kategori, typ, belopp, egenKat(0/1), egenBeskr, anteckning, egetFtg(0/1)] */
function ekoKategorisera_(konfig, pid, hoppaForstaRegeln) {
  var R = ekoKompileraRegler_(ekoLas_('regler-' + pid, {})), ov = ekoEgnaKarta_(pid), cats = {}, rows = [];
  if (hoppaForstaRegeln) { R.inkomst = R.inkomst.slice(1); R.utgift = R.utgift.slice(1); } // bara för jämförelsen med arket
  ekoPersonKallor_(konfig, pid).forEach(function (s) {
    var dt = s[0], d = s[1], b = s[2], o = ov[ekoOvKey_(dt, d, b)];
    // Egna konton (Regler: Interna överföringar) är överföringar, utom Farens-rader som fått en egen kategori
    var intern = ekoTraff_(R.interna, d) && !(/\bFaren/i.test(d) && o && o.harKat);
    var typ = intern || (o && o.intern) ? 'Överföring' : ekoTraff_(R.sparande, d) ? 'Sparande' : b < 0 ? 'Utgift' : 'Inkomst';
    var kat = ekoTraff_(R.interna, d) ? 'Intern överföring' : b > 0 ? (ekoForsta_(R.inkomst, d) || R.defInk) : ekoTraff_(R.sparande, d) ? 'Sparande' : (ekoForsta_(R.utgift, d) || R.defUtg);
    if (o && o.cat) kat = o.cat;
    var stalle = o && o.newco ? o.newco : (ekoForsta_(R.stallen, d) || R.defStalle);
    if (kat) cats[kat] = 1;
    rows.push([dt, d, stalle, kat, typ, b, o && o.cat ? 1 : 0, o ? o.own : '', o ? o.note : '', o && o.newco ? 1 : 0]);
  });
  return { rows: rows, cats: Object.keys(cats).sort(function (x, y) { return x.localeCompare(y, 'sv'); }), defs: { inc: R.defInk, exp: R.defUtg, place: R.defStalle } };
}

/* ---------- flytten från kalkylarken (en gång, ändrar inget i arken) ---------- */
var EKO_LAYOUT_ = { bank: { forsta: 2, kol: 4, nyckel: 1 }, swed: { forsta: 9, kol: 8, nyckel: 2 }, avanza: { forsta: 2, kol: 13, nyckel: 1 }, ica: { forsta: 2, kol: 5, nyckel: 1 } };

function ekoCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Stockholm', 'yyyy-MM-dd');
  return v === '' ? null : v;
}
function ekoLasKonto_(ss, flik, typ) {
  var L = EKO_LAYOUT_[typ], sh = ss.getSheetByName(flik);
  if (!sh) throw new Error('Fliken ' + flik + ' saknas.');
  var last = sh.getLastRow();
  if (last < L.forsta) return [];
  return sh.getRange(L.forsta, 1, last - L.forsta + 1, L.kol).getValues()
    .filter(function (r) { return r[L.nyckel - 1] !== '' && r[L.nyckel - 1] !== null; })
    .map(function (r) { return r.map(ekoCell_); });
}
function ekoRegelLista_(sh, kol, bredd) {
  var h = sh.getRange(1, kol, sh.getMaxRows(), 1).getValues(), start = 0;
  for (var i = 0; i < h.length; i++) { if (ekoTxt_(h[i][0]) === 'Mönster') { start = i + 2; break; } }
  if (!start || sh.getLastRow() < start) return [];
  return sh.getRange(start, kol, sh.getLastRow() - start + 1, bredd).getValues()
    .filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) { return r.map(ekoTxt_); });
}
function ekoLasEgna_(ss) {
  var sh = ss.getSheetByName(EKO_OV_.flik);
  if (!sh) return [];
  return sh.getRange(EKO_OV_.forsta, 2, EKO_OV_.sista - EKO_OV_.forsta + 1, 9).getValues()
    .filter(function (r) { return r[0] !== '' && r[0] !== null; }).map(function (r) { return r.map(ekoCell_); });
}
function ekoLasSparandeFlik_(ss) {
  var sh = ss.getSheetByName('Sparande');
  if (!sh) return null;
  var n = Math.min(sh.getLastRow(), 90), rng = sh.getRange(1, 1, n, 11);
  return { varden: rng.getValues().map(function (r) { return r.map(ekoCell_); }), visas: rng.getDisplayValues(), formler: rng.getFormulas().map(function (r) { return r.map(function (f) { return f ? 1 : 0; }); }) };
}
var EKO_FORETAG_ = {
  sales: { flik: 'Företag Försäljning', keys: ['id', 'd', 'p', 'q', 'pr', 'c', 'f', 'fee', 'ch', 'n', 'src'] },
  costs: { flik: 'Företag Kostnader', keys: ['id', 'd', 't', 'k', 'a', 'n', 'src'] },
  made: { flik: 'Företag Produktion', keys: ['id', 'd', 'p', 'q', 'n'] },
  inv: { flik: 'Företag Fakturor', keys: ['id', 'no', 'd', 'due', 'cu', 'ci', 'li', 'vr', 'in', 'st', 'pd', 'n'] },
  prods: { flik: 'Företag Produkter', keys: ['id', 'p', 'pr', 'c', 'act', 'n', 'img'] }
};

function ekoMigrera_(session) {
  if (session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan flytta ekonomin.');
  // Importerna görs i hubben sedan flytten, en ny flytt skulle skriva över dem
  if (ekoLas_('konfig')) throw httpError_(409, 'Ekonomin är redan flyttad till hubben.');
  var k = ekoKonfig_(), lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw httpError_(429, 'En flytt pågår redan.');
  try {
    var konfig = { personer: [], konton: [], flyttad: new Date().toISOString() }, rapport = [];
    function konton(ss, agare, lista) {
      lista.forEach(function (t) {
        var id = (agare + '.' + t.flik).toLowerCase().replace(/[^a-z0-9åäö]+/g, '-');
        var rader = ekoLasKonto_(ss, t.flik, t.typ);
        ekoSkriv_('tx-' + id, { rader: rader });
        konfig.konton.push({ id: id, agare: agare, namn: t.namn || t.flik, typ: t.typ, roll: t.roll || '' });
        rapport.push(t.namn + ': ' + rader.length + ' rader');
      });
    }
    k.personer.forEach(function (p) {
      var ss = SpreadsheetApp.openById(p.ark);
      konfig.personer.push({ id: p.id, namn: p.namn, overforing: p.overforing || '' });
      konton(ss, p.id, p.konton.map(function (t) { return { flik: t.flik, typ: t.typ, namn: t.namn }; }));
      var rs = ss.getSheetByName('Regler'), d = rs.getRange('C5:C8').getDisplayValues();
      var etik = rs.getRange(1, 2, Math.min(rs.getLastRow(), 20), 2).getDisplayValues(), interna = '';
      etik.forEach(function (r) { if (/^Interna överföringar/i.test(ekoTxt_(r[0]))) interna = r[1]; });
      ekoSkriv_('regler-' + p.id, {
        sparande: d[0][0], defInk: d[1][0], defUtg: d[2][0], defStalle: d[3][0], interna: interna,
        inkomst: ekoRegelLista_(rs, 2, 2), utgift: ekoRegelLista_(rs, 5, 2), stallen: ekoRegelLista_(rs, 8, 2)
      });
      var egna = ekoLasEgna_(ss);
      ekoSkriv_('egna-' + p.id, { rader: egna });
      ekoSkriv_('sparande-' + p.id, ekoLasSparandeFlik_(ss));
      rapport.push(p.namn + ': regler och ' + egna.length + ' egna ändringar');
    });
    var gem = SpreadsheetApp.openById(k.gemensam);
    konton(gem, 'gem', [{ flik: 'ICA Konto', typ: 'ica', namn: 'ICA-kontot', roll: 'ica' }, { flik: 'ICA Räkningar', typ: 'ica', namn: 'Räkningskontot', roll: 'rak' }]);
    var gr = gem.getSheetByName('Regler'), gregler = [];
    if (gr && gr.getLastRow() >= 5) gregler = gr.getRange(5, 2, gr.getLastRow() - 4, 3).getValues().filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) { return r.map(ekoTxt_); });
    ekoSkriv_('regler-gem', { regler: gregler });
    ekoSkriv_('egna-gem', { rader: ekoLasEgna_(gem) });
    ekoSkriv_('sparande-gem', ekoLasSparandeFlik_(gem));
    var inst = gem.getSheetByName('Inställningar'), iv = inst.getRange(1, 2, Math.max(inst.getLastRow(), 12), 2).getDisplayValues(), et = {};
    iv.forEach(function (r) { if (ekoTxt_(r[0])) et[ekoTxt_(r[0])] = r[1]; });
    ekoSkriv_('installningar', { celler: { C10: iv[9][1], C11: iv[10][1], C12: iv[11][1] }, etiketter: et });
    var ftg = {};
    k.personer.forEach(function (p) {
      var ss = SpreadsheetApp.openById(p.ark);
      Object.keys(EKO_FORETAG_).forEach(function (kind) {
        var d = EKO_FORETAG_[kind], sh = ss.getSheetByName(d.flik);
        if (!sh || sh.getLastRow() < 2) return;
        var v = sh.getRange(2, 1, sh.getLastRow() - 1, d.keys.length).getValues();
        ftg[kind] = (ftg[kind] || []).concat(v.filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) {
          var o = { agare: p.id }; d.keys.forEach(function (key, i) { o[key] = ekoCell_(r[i]); }); return o;
        }));
      });
    });
    ekoSkriv_('foretag', ftg);
    Object.keys(ftg).forEach(function (kind) { rapport.push('Företag ' + kind + ': ' + ftg[kind].length); });
    ekoSkriv_('konfig', konfig);
    logJob_('ekonomi', 'OK', 'Flyttad till JSON: ' + rapport.join(', '));
    return { ok: true, rapport: rapport };
  } finally {
    lock.releaseLock();
  }
}

/* Jämför regelmotorn med fliken AI i varje persons ark. Rör inget. */
function ekoKontroll_(session, max) {
  max = max || 15;
  if (session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan köra kontrollen.');
  var k = ekoKonfig_(), konfig = ekoLas_('konfig');
  if (!konfig) throw httpError_(409, 'Ekonomin är inte flyttad än.');
  return k.personer.map(function (p) {
    var sh = SpreadsheetApp.openById(p.ark).getSheetByName('AI'), last = sh.getLastRow(), forv = {};
    if (last >= 2) sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (v) {
      var dt = ekoIso_(v[0]); if (!dt) return;
      var key = ekoOvKey_(dt, v[1], ekoNum_(v[2]) || 0);
      (forv[key] = forv[key] || []).push([ekoTxt_(v[4]), ekoTxt_(v[5]), ekoTxt_(v[6])]);
    });
    var vara = ekoKategorisera_(konfig, p.id).rows, fel = [], saknas = 0, antalArk = 0, bara = [], forklarade = 0;
    // Arkets formler hoppar över första inkomst- och utgiftsregeln i vissa ark (fel radnummer). Hubben använder alla
    // regler; skillnader som bara beror på det räknas som förklarade.
    var utan = ekoKategorisera_(konfig, p.id, true).rows;
    Object.keys(forv).forEach(function (key) { antalArk += forv[key].length; });
    vara.forEach(function (r, idx) {
      var key = ekoOvKey_(r[0], r[1], r[5]), lista = forv[key];
      if (!lista || !lista.length) { saknas++; if (bara.length < Math.max(5, max)) bara.push({ var: 'bara i hubben', datum: r[0], beskrivning: r[1], belopp: r[5] }); return; }
      var f = lista.shift(), u = utan[idx];
      if (f[0] !== r[4] || f[1] !== r[3] || f[2] !== r[2]) {
        if (u && f[0] === u[4] && f[1] === u[3] && f[2] === u[2]) { forklarade++; return; }
        if (fel.length < max) fel.push({ datum: r[0], beskrivning: r[1], belopp: r[5], ark: f, hubben: [r[4], r[3], r[2]] });
        else fel.push(null);
      }
    });
    var over = 0;
    Object.keys(forv).forEach(function (key) {
      over += forv[key].length;
      if (forv[key].length && bara.length < Math.max(10, max * 2)) bara.push({ var: 'bara i arket', nyckel: key });
    });
    return { person: p.namn, raderArk: antalArk, raderHubben: vara.length, saknasIArket: saknas, saknasIHubben: over, olika: fel.length, forklarade: forklarade, exempel: fel.filter(Boolean), bara: bara };
  });
}

/* ---------- automatisk flytt och jämförelse (Niklas 2026-12-16: "kör tills du är klar") ----------
 * Körs en gång per värde på EKO_AUTOKORNING_ från jobGithubUpdate, alltså några minuter efter att en ny
 * version installerats. Resultatet skrivs till data/eko/kontroll-logg.json i ägarens Drive (aldrig till repot).
 * Ändra värdet i en ny commit för att köra igen. Tomt värde = av. */
var EKO_AUTOKORNING_ = '2026-12-16-2';
var EKO_AUTOFLYTT_ = false; // flytten får köras om så länge inget importerats i hubben
function ekoAutoKorning_() {
  if (!EKO_AUTOKORNING_) return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('EKO_AUTOKORNING') === EKO_AUTOKORNING_ || !props.getProperty('EKO_KONFIG')) return;
  props.setProperty('EKO_AUTOKORNING', EKO_AUTOKORNING_); // bara ett försök per värde, även vid fel
  var agare = { user: hubOwner_() }, logg = { id: EKO_AUTOKORNING_, start: new Date().toISOString() };
  if (EKO_AUTOFLYTT_) { try { logg.flytt = ekoMigrera_(agare).rapport; } catch (e) { logg.flyttFel = String(e && e.message || e); } }
  try { logg.kontroll = ekoKontroll_(agare, 200); } catch (e) { logg.kontrollFel = String(e && e.message || e); }
  logg.klar = new Date().toISOString();
  ekoSkriv_('kontroll-logg', logg);
  logJob_('ekonomi', logg.flyttFel || logg.kontrollFel ? 'FEL' : 'OK', 'Automatisk flytt och jämförelse ' + EKO_AUTOKORNING_ +
    (logg.kontroll ? ': ' + logg.kontroll.map(function (p) { return p.person + ' ' + p.olika + ' olika, ' + p.saknasIArket + '/' + p.saknasIHubben + ' bara på ena sidan'; }).join(', ') : ''));
}

// ===== EkoImport.js =====
/**
 * Ekonomi: det som ändrar data, som i gamla appen.
 *  - Import av kontoutdrag: raderna tolkas i webbläsaren (CSV/Excel) till samma kolumner som kontot har,
 *    och hubben lägger bara till de som inte redan finns (samma nyckel och räkning som gamla appens import).
 *    Nya rader kategoriseras direkt av reglerna och de egna ändringarna, eftersom kategoriseringen görs vid läsning.
 *  - Egna ändringar för en transaktion (kategori, företag, egen beskrivning, anteckning), nyckel datum|beskrivning|belopp.
 *  - Nya regler överst i listan ("gäller alla liknande köp"), och förhandsvisning av hur många rader ett mönster träffar.
 * Alla inloggade hubbanvändare får göra detta (Niklas 2026-12-16: båda ser och hjälper till med allt).
 */

var EKO_IMPORT_MAX_ = 5000;

/* Samma nyckel för rader från filen och rader som redan finns (gamla appens keyOf_). */
function ekoRadNyckel_(typ, r) {
  if (typ === 'bank') return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoN2_(r[2]), ekoN2_(r[3])].join('|');
  if (typ === 'swed') return [ekoIso_(r[1]), ekoTxt_(r[5]), ekoN2_(r[6]), ekoN2_(r[7])].join('|');
  if (typ === 'ica') return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoTxt_(r[2]), ekoN2_(r[3]), ekoN2_(r[4])].join('|');
  return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoTxt_(r[2]), ekoTxt_(r[3]), ekoN2_(r[4]), ekoN2_(r[6])].join('|');
}
var EKO_DATUMKOL_ = { bank: 0, swed: 1, avanza: 0, ica: 0 };
var EKO_TALKOL_ = { bank: [2, 3], swed: [6, 7], ica: [3, 4], avanza: [4, 5, 6, 8, 9, 12] };

function ekoKontoAv_(konfig, id) {
  var k = konfig.konton.filter(function (x) { return x.id === id; })[0];
  if (!k) throw httpError_(404, 'Okänt konto.');
  return k;
}

/* Städar en rad från webbläsaren: rätt antal kolumner, datum som ÅÅÅÅ-MM-DD, tal som tal, text kapad. */
function ekoStadaRad_(typ, r) {
  var L = EKO_LAYOUT_[typ], tal = EKO_TALKOL_[typ], dk = EKO_DATUMKOL_[typ], out = [];
  if (!Array.isArray(r)) return null;
  for (var i = 0; i < L.kol; i++) {
    var v = r[i];
    if (tal.indexOf(i) >= 0) { var n = ekoNum_(v); out.push(n === null ? null : Math.round(n * 100) / 100); }
    else if (i === dk || (typ === 'swed' && (i === 2 || i === 3))) out.push(ekoIso_(v) || null);
    else { var t = ekoTxt_(v).slice(0, 300); out.push(t === '' ? null : t); }
  }
  var belopp = typ === 'bank' ? 2 : typ === 'swed' ? 6 : typ === 'ica' ? 3 : 6;
  if (!out[dk] || out[belopp] === null) return null;
  return out;
}

/* Importloggen (Niklas 2026-12-27): när, hur, vilket konto och hur många rader. Nyast först, i data/eko/importlogg.json.
 * Rad: { tid, kalla: 'mejl'|'hand', vem, fil, konto, agare, nya, fanns, fran, till, fel }. Inga transaktioner sparas här. */
var EKO_LOGG_MAX_ = 200;
function ekoLoggaImport_(rader) {
  if (!rader.length) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;   // loggen får aldrig stoppa en import
  try {
    var tid = new Date().toISOString(), l = ekoLas_('importlogg', { rader: [] });
    rader.forEach(function (r) { r.tid = tid; });
    l.rader = rader.concat(l.rader).slice(0, EKO_LOGG_MAX_);
    ekoSkriv_('importlogg', l);
  } finally { lock.releaseLock(); }
}
/* Import för hand från webben: samma import, med en rad i loggen. */
function ekoImportHand_(params, session) {
  var s = ekoImport_(params);
  if (params.skriv) {
    ekoLoggaImport_([{ kalla: 'hand', vem: session.user, fil: ekoTxt_(params.fil).slice(0, 100), konto: s.namn, agare: s.agare, nya: s.nya, fanns: s.dubbletter,
      fran: s.fran, till: s.till, fel: s.ogiltiga ? s.ogiltiga + ' rader gick inte att läsa.' : undefined }]);
  }
  return s;
}
/* En fil som webbläsaren inte kunde läsa. */
function ekoImportFel_(params, session) {
  ekoLoggaImport_([{ kalla: 'hand', vem: session.user, fil: ekoTxt_(params.fil).slice(0, 100), fel: ekoTxt_(params.fel).slice(0, 200) || 'Filen gick inte att läsa.' }]);
  return { ok: true };
}

function ekoImport_(params) {
  var konfig = ekoKonfigJson_(), k = ekoKontoAv_(konfig, ekoTxt_(params.konto));
  var typ = k.typ, rader = Array.isArray(params.rader) ? params.rader : [];
  if (!EKO_LAYOUT_[typ]) throw httpError_(400, 'Kontot går inte att importera till.');
  if (params.typ && params.typ !== typ) throw httpError_(400, 'Filen är av typen ' + params.typ + ' men kontot ' + k.namn + ' är ' + typ + '.');
  if (rader.length > EKO_IMPORT_MAX_) throw httpError_(413, 'För många rader i en fil (max ' + EKO_IMPORT_MAX_ + ').');
  var rena = rader.map(function (r) { return ekoStadaRad_(typ, r); }).filter(Boolean);
  var lock = LockService.getScriptLock();
  if (params.skriv && !lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var fil = ekoLas_('tx-' + k.id, { rader: [] }), finns = fil.rader || [], sedda = {}, nya = [], dubbletter = 0;
    var dk = EKO_DATUMKOL_[typ], senast = '';
    finns.forEach(function (r) {
      var key = ekoRadNyckel_(typ, r); sedda[key] = (sedda[key] || 0) + 1;
      var d = ekoIso_(r[dk]); if (d > senast) senast = d;
    });
    rena.forEach(function (r) {
      var key = ekoRadNyckel_(typ, r);
      if (sedda[key] > 0) { sedda[key]--; dubbletter++; } else nya.push(r);
    });
    var datum = nya.map(function (r) { return r[dk]; }).sort();
    var svar = { konto: k.id, namn: k.namn, agare: k.agare, typ: typ, nya: nya.length, dubbletter: dubbletter, ogiltiga: rader.length - rena.length,
      fran: datum[0] || '', till: datum[datum.length - 1] || '', senast: senast, exempel: nya.slice(0, 8) };
    if (!params.skriv || !nya.length) return svar;
    fil.rader = finns.concat(nya);
    ekoSkriv_('tx-' + k.id, fil);
    logJob_('ekonomi', 'OK', 'Import ' + k.namn + ': ' + nya.length + ' nya rader');
    svar.tillagda = nya.length;
    svar.senast = datum[datum.length - 1] > senast ? datum[datum.length - 1] : senast;
    return svar;
  } finally {
    if (params.skriv) lock.releaseLock();
  }
}

/* ---------- egna ändringar för en transaktion (gamla saveOverride) ----------
 * tx = { datum, beskrivning, foretag, typ, belopp, kategori, egen, anteckning, nyttForetag, ta_bort }
 * kategori = '' betyder ingen kategoriändring. Raden i egna-<agare>: [datum, företag, beskrivning, kategori, typ,
 * belopp, egen beskrivning, anteckning, nytt företag]. Alla rader med samma nyckel ersätts av en. */
function ekoAgare_(konfig, agare) {
  agare = ekoTxt_(agare);
  if (agare !== 'gem' && !konfig.personer.some(function (p) { return p.id === agare; })) throw httpError_(400, 'Okänd person.');
  return agare;
}
function ekoSparaEgen_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), tx = params.tx || {};
  var dt = ekoIso_(tx.datum), belopp = ekoNum_(tx.belopp);
  if (!dt || belopp === null) throw httpError_(400, 'Ogiltig transaktion.');
  var kat = ekoTxt_(tx.kategori).slice(0, 60), egen = ekoTxt_(tx.egen).slice(0, 200), not = ekoTxt_(tx.anteckning).slice(0, 500);
  var nytt = ekoTxt_(tx.nyttForetag).slice(0, 80), beskr = ekoTxt_(tx.beskrivning);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var fil = ekoLas_('egna-' + agare, { rader: [] }), key = ekoOvKey_(dt, beskr, belopp), forra = null;
    fil.rader = (fil.rader || []).filter(function (v) {
      if (ekoOvKey_(v[0], v[2], v[5]) !== key) return true;
      if (!forra) forra = v;
      return false;
    });
    var bort = !!tx.ta_bort || (!kat && !egen && !not && !nytt);
    if (!bort) fil.rader.push([dt, forra ? ekoTxt_(forra[1]) : ekoTxt_(tx.foretag).slice(0, 80), beskr, kat, ekoTxt_(tx.typ).slice(0, 30), Math.round(belopp * 100) / 100, egen, not, nytt]);
    ekoSkriv_('egna-' + agare, fil);
    return { ok: true, borttagen: bort };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- regler (gamla createRules / previewPlaceRule) ---------- */
/* Texten blir ett bokstavligt mönster: | blir mellanslag, specialtecken skyddas. */
function ekoRegelText_(s) {
  return ekoTxt_(s).replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.*+?^${}()[\]\\]/g, '\\$&');
}
function ekoBeskrivningar_(konfig, agare) {
  if (agare === 'gem') {
    var out = [];
    konfig.konton.filter(function (k) { return k.agare === 'gem'; }).forEach(function (k) { ekoIcaRader_(k).forEach(function (r) { out.push(r[1]); }); });
    return out;
  }
  return ekoPersonKallor_(konfig, agare).map(function (r) { return r[1]; });
}
function ekoRegelTraffar_(konfig, agare, rx) {
  var n = 0, sedda = {}, ex = [];
  ekoBeskrivningar_(konfig, agare).forEach(function (t) {
    if (t && rx.test(t)) { n++; if (!sedda[t] && ex.length < 5) { sedda[t] = 1; ex.push(t); } }
  });
  return { antal: n, exempel: ex };
}
function ekoTestaRegel_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), m = ekoRegelText_(params.monster);
  if (m.length < 3) throw httpError_(400, 'Texten är för kort (minst 3 tecken).');
  var rx = agare === 'gem' ? new RegExp(m, 'i') : ekoMonster_(m);
  return ekoRegelTraffar_(konfig, agare, rx);
}
/* Lägger regeln överst, så den går före mer allmänna regler. Samma mönster längre ned tas bort. */
function ekoOverst_(lista, monster, varden) {
  var l = monster.toLowerCase();
  return [[monster].concat(varden)].concat((lista || []).filter(function (r) { return ekoTxt_(r[0]).toLowerCase() !== l; }));
}
function ekoSkapaRegel_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), m = ekoRegelText_(params.monster);
  var stalle = ekoTxt_(params.stalle).slice(0, 60), kat = ekoTxt_(params.kategori).slice(0, 60), typ = ekoTxt_(params.typ);
  if (m.length < 3) throw httpError_(400, 'Texten är för kort (minst 3 tecken).');
  if (!stalle && !kat) throw httpError_(400, 'Inget att skapa en regel för.');
  if (agare !== 'gem' && kat && typ !== 'Utgift' && typ !== 'Inkomst') throw httpError_(400, 'Kategoriregler kan bara skapas för utgifter och inkomster.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var r = ekoLas_('regler-' + agare, {});
    if (agare === 'gem') r.regler = ekoOverst_(r.regler, m, [stalle, kat]);
    else {
      if (stalle) r.stallen = ekoOverst_(r.stallen, m, [stalle]);
      if (kat && typ === 'Utgift') r.utgift = ekoOverst_(r.utgift, m, [kat]);
      if (kat && typ === 'Inkomst') r.inkomst = ekoOverst_(r.inkomst, m, [kat]);
    }
    ekoSkriv_('regler-' + agare, r);
  } finally {
    lock.releaseLock();
  }
  var rx = agare === 'gem' ? new RegExp(m, 'i') : ekoMonster_(m);
  return { ok: true, monster: m, stalle: stalle, kategori: kat, antal: ekoRegelTraffar_(konfig, agare, rx).antal };
}

/* ---------- reglerna som lista, för fliken Regler ---------- */
function ekoRegler_() {
  var konfig = ekoKonfigJson_(), out = { personer: [] };
  konfig.personer.forEach(function (p) {
    var r = ekoLas_('regler-' + p.id, {});
    out.personer.push({ id: p.id, namn: p.namn, sparande: r.sparande || '', interna: r.interna || '', defInk: r.defInk || '', defUtg: r.defUtg || '',
      defStalle: r.defStalle || '', inkomst: r.inkomst || [], utgift: r.utgift || [], stallen: r.stallen || [] });
  });
  out.gemensam = { id: 'gem', namn: 'Gemensamt', regler: (ekoLas_('regler-gem', { regler: [] }).regler) || [] };
  return out;
}
/* Sparar en hel lista (efter redigering i fliken Regler). lista: inkomst|utgift|stallen|regler|standard. */
function ekoSparaRegler_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), lista = ekoTxt_(params.lista);
  var falt = agare === 'gem' ? { regler: 3 } : { inkomst: 2, utgift: 2, stallen: 2 };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var r = ekoLas_('regler-' + agare, {});
    if (lista === 'standard' && agare !== 'gem') {
      var s = params.varden || {};
      ['sparande', 'interna', 'defInk', 'defUtg', 'defStalle'].forEach(function (f) { if (s[f] !== undefined) r[f] = ekoTxt_(s[f]).slice(0, 1000); });
    } else if (falt[lista]) {
      var rader = Array.isArray(params.rader) ? params.rader : [];
      if (rader.length > 2000) throw httpError_(413, 'För många regler.');
      r[lista] = rader.map(function (x) {
        var o = []; for (var i = 0; i < falt[lista]; i++) o.push(ekoTxt_(x && x[i]).slice(0, i ? 80 : 400)); return o;
      }).filter(function (x) { return x[0]; });
      var fel = r[lista].filter(function (x) { try { new RegExp(x[0]); return false; } catch (e) { return true; } });
      if (fel.length) throw httpError_(400, 'Ogiltigt mönster: ' + fel[0][0]);
    } else throw httpError_(400, 'Okänd lista.');
    ekoSkriv_('regler-' + agare, r);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- budgeten och planen (gamla appens flik Budget, saveSettings) ----------
 * Allt ligger i installningar.json under samma etiketter som i Gemensam Ekonomi > Inställningar. */
var EKO_ET_BUDGET_ = 'Budget per månad (kategori=belopp)', EKO_ET_SPAR_ = 'Månadssparmål (kr)',
  EKO_ET_EXTRA_ = 'Extra utgifter per månad (månad=namn=belopp)', EKO_ET_EL_ = 'Planerad elkostnad per månad (månad=belopp)';
function ekoBudgetInst_() {
  var B = ekoBudgetKonfig_(ekoInst_());
  return { kat: B.kat, extra: B.extra, el: B.el, sparMal: B.sparMal || 0, fasta: Object.keys(B.fasta) };
}
function ekoRensaNamn_(s) { return ekoTxt_(s).replace(/[|=\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
function ekoSparaBudget_(params) {
  var manad = ekoTxt_(params.manad);
  if (!/^\d{4}-\d{2}$/.test(manad)) throw httpError_(400, 'Ogiltig månad.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var inst = ekoInst_(), et = inst.etiketter = inst.etiketter || {}, B = ekoBudgetKonfig_(inst);
    if (params.kat && typeof params.kat === 'object') {
      var delar = [];
      Object.keys(params.kat).slice(0, 200).forEach(function (k) {
        var n = Math.round(ekoNum_(params.kat[k])), nm = ekoRensaNamn_(k);
        if (nm && n > 0 && n < 1e8) delar.push(nm + '=' + n);
      });
      et[EKO_ET_BUDGET_] = delar.join('|');
    }
    if (params.sparMal !== undefined) { var s = Math.round(ekoNum_(params.sparMal) || 0); et[EKO_ET_SPAR_] = s > 0 && s < 1e8 ? String(s) : ''; }
    if (Array.isArray(params.extra)) {
      B.extra[manad] = params.extra.slice(0, 50).map(function (x) { return { n: ekoRensaNamn_(x && x.n) || 'Extra', v: Math.round(ekoNum_(x && x.v) || 0) }; })
        .filter(function (x) { return x.v > 0 && x.v < 1e8; });
      var xs = [];
      Object.keys(B.extra).sort().slice(-60).forEach(function (m) { B.extra[m].forEach(function (x) { xs.push(m + '=' + x.n + '=' + Math.round(x.v)); }); });
      et[EKO_ET_EXTRA_] = xs.join('|');
    }
    if (params.el !== undefined) {
      var e = Math.round(ekoNum_(params.el) || 0);
      if (e > 0 && e < 1e8) B.el[manad] = e; else delete B.el[manad];
      et[EKO_ET_EL_] = Object.keys(B.el).sort().slice(-36).map(function (m) { return m + '=' + B.el[m]; }).join('|');
    }
    ekoSkriv_('installningar', inst);
  } finally {
    lock.releaseLock();
  }
  return ekoBudgetInst_();
}

// ===== EkoMejl.js =====
/**
 * Ekonomi: kontoutdrag som mejlas in (Niklas 2026-12-27: Jessi mejlar sina filer i stället för att importera själv).
 *
 * En gång per kväll (från kl. 20, ur jobImport) läses nya mejl från en bestämd avsändare i en bestämd Gmail-etikett.
 * Bifogade Swedbank-utdrag (Excel eller CSV) läses in via ekoImport_, som hoppar över rader som redan finns.
 *  - Gmail används bara för läsning (gmail.readonly). Mejl ändras eller raderas aldrig.
 *  - Bara konton som tillhör konfigurerad person kan få rader. Kontot väljs av filens egen rubrik, annars filnamnet.
 *  - Avsändaren måste stämma exakt och mejlet vara äkta (dmarc=pass), annars läses inget.
 *
 * Filer i data/eko/ (aldrig i repot):
 *   mejlkonfig.json  { fran: 'adress', etikett: '#HUB', agare: 'jessi' }   saknas den är funktionen av
 *   mejlimport.json  { senast, klara: [mejl-id] }
 * Resultatet per fil hamnar i importloggen (ekoLoggaImport_ i EkoImport.js), tillsammans med importer för hand.
 */
var EKO_MEJL_KLOCKAN_ = 20, EKO_MEJL_MAX_BYTE_ = 5e6;

function ekoMejlLage_() { return ekoLas_('mejlimport', { senast: '', klara: [] }); }

/* Ur jobImport varje timme: kör första gången direkt, sedan en gång per dag från kl. 20. Ett fel ger nytt försök nästa timme. */
function ekoMejlKvall_() {
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd'), dag = prop_('EKO_MEJL_DAG');
  if (dag === idag) return;
  if (dag && Number(Utilities.formatDate(new Date(), 'Europe/Stockholm', 'H')) < EKO_MEJL_KLOCKAN_) return;
  if (!ekoLas_('mejlkonfig')) return;
  ekoMejlKor_();
  // Första körningen på dagtid räknas inte som kvällens
  PropertiesService.getScriptProperties().setProperty('EKO_MEJL_DAG', dag ? idag : 'start');
}

/* Fliken Import: importloggen och när mejlen kollades. kor: true hämtar nya mejl direkt. */
function ekoImportlogg_(params) {
  var pa = !!ekoLas_('mejlkonfig');
  if (pa && params.kor) ekoMejlKor_();
  return { mejl: pa, mejlSenast: pa ? ekoMejlLage_().senast : '', klockan: EKO_MEJL_KLOCKAN_, logg: ekoLas_('importlogg', { rader: [] }).rader };
}

function ekoMejlKor_() {
  var k = ekoLas_('mejlkonfig'), lage = ekoMejlLage_(), nya = 0, fel = 0;
  var q = 'label:' + k.etikett + ' from:' + k.fran + ' has:attachment newer_than:60d';
  var ids = (paketGmail_('messages?maxResults=50&q=' + encodeURIComponent(q)).messages || []).map(function (m) { return m.id; })
    .filter(function (id) { return lage.klara.indexOf(id) < 0; }).reverse();   // äldsta först
  ids.forEach(function (id) {
    var rader = ekoMejlLas_(paketGmail_('messages/' + id + '?format=full'), k);   // tillfälliga fel kastas: mejlet tas nästa gång
    rader.forEach(function (r) { r.kalla = 'mejl'; r.vem = k.agare; nya += r.nya || 0; if (r.fel) fel++; });
    lage.klara.push(id);
    lage.klara = lage.klara.slice(-300);
    ekoSkriv_('mejlimport', lage);   // efter varje mejl, så att inget läses om vid avbrott
    ekoLoggaImport_(rader);
  });
  lage.senast = new Date().toISOString();
  ekoSkriv_('mejlimport', lage);
  logJob_('mejlimport', fel ? 'VARNING' : 'OK', ids.length + ' nya mejl, ' + nya + ' nya rader' + (fel ? ', ' + fel + ' filer gick inte att läsa' : ''));
}

function ekoMejlAkta_(headers, fran) {
  var h = function (n) { return (headers || []).filter(function (x) { return x.name.toLowerCase() === n; }).map(function (x) { return x.value; }); };
  var f = h('from'), adr = f.length === 1 ? (/<([^<>]+)>\s*$/.exec(f[0]) || [0, f[0]])[1].trim().toLowerCase() : '';
  // Bara Gmails egen kontroll räknas (den översta raden), inte rader som avsändaren själv kan ha lagt till
  return adr === String(fran).toLowerCase() && /^\s*mx\.google\.com;[\s\S]*\bdmarc=pass\b/i.test(h('authentication-results')[0] || '');
}

/* Läser alla bilagor i ett mejl. Ett svar per fil; fel i en fil stoppar inte de andra. */
function ekoMejlLas_(msg, k) {
  if (!ekoMejlAkta_(msg.payload && msg.payload.headers, k.fran)) return [{ fil: '(mejl)', fel: 'Avsändaren gick inte att bekräfta, så mejlet lästes inte.' }];
  var filer = [];
  (function gaa(p) { if (p.filename && p.body) filer.push(p); (p.parts || []).forEach(gaa); })(msg.payload);
  return filer.filter(function (p) { return !/^image\//.test(p.mimeType || ''); }).slice(0, 20).map(function (p) {
    var ut = { fil: String(p.filename).slice(0, 100) };
    if (!/\.(xlsx|csv|txt)$/i.test(p.filename)) { ut.fel = 'Filtypen går inte att läsa. Skicka Excel (.xlsx) eller CSV från banken.'; return ut; }
    if (p.body.size > EKO_MEJL_MAX_BYTE_) { ut.fel = 'Filen är för stor.'; return ut; }
    var data = p.body.data || paketGmail_('messages/' + msg.id + '/attachments/' + p.body.attachmentId).data;
    var t;
    try { t = ekoMejlTolka_(ekoMejlRader_(Utilities.base64DecodeWebSafe(data), p.filename), p.filename, k.agare); }
    catch (e) { ut.fel = e.status ? e.message : 'Filen gick inte att läsa.'; return ut; }
    var s = ekoImport_({ konto: t.konto.id, typ: 'swed', rader: t.rader, skriv: true });
    ut.konto = t.konto.namn; ut.agare = t.konto.agare; ut.nya = s.nya; ut.fanns = s.dubbletter; ut.fran = s.fran; ut.till = s.till;
    if (s.ogiltiga) ut.fel = s.ogiltiga + ' rader gick inte att läsa.';
    return ut;
  });
}

/* ---------- filen till rader ---------- */
function ekoMejlRader_(bytes, namn) {
  if (/\.xlsx$/i.test(namn)) {
    var del = {};
    Utilities.unzip(Utilities.newBlob(bytes, 'application/zip')).forEach(function (b) {
      if (/^xl\/(sharedStrings|worksheets\/sheet1)\.xml$/.test(b.getName())) del[b.getName()] = b.getDataAsString('UTF-8');
    });
    return ekoXlsxRader_(del['xl/worksheets/sheet1.xml'], del['xl/sharedStrings.xml'] || '');
  }
  var blob = Utilities.newBlob(bytes), t = blob.getDataAsString('UTF-8');
  if (t.indexOf('\uFFFD') >= 0) t = blob.getDataAsString('windows-1252');
  t = t.replace(/^\uFEFF/, '');
  var antal = function (c) { return t.slice(0, 2000).split(c).length; };
  var skilj = antal(';') > antal(',') ? ';' : antal('\t') > antal(',') ? '\t' : ',';
  return Utilities.parseCsv(t, skilj);
}
function ekoXmlText_(s) {
  return s.replace(/&#(x?)([0-9a-f]+);/gi, function (a, x, n) { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
/* Cellerna läses en och en. Filens egen <dimension> används inte: Swedbank skriver alltid A1:L9 där, hur många rader som än följer. */
function ekoXlsxRader_(blad, strangar) {
  if (!blad) throw httpError_(400, 'Excelfilen saknar blad.');
  var ihop = function (x) { var ut = '', m, re = /<t(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/t>)/g; while ((m = re.exec(x))) ut += ekoXmlText_(m[1] || ''); return ut; };
  var ord = [], rader = [], m, re = /<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g;
  while ((m = re.exec(strangar))) ord.push(ihop(m[1] || ''));
  re = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  while ((m = re.exec(blad))) {
    var ref = /\br="([A-Z]+)(\d+)"/.exec(m[1]), typ = (/\bt="(\w+)"/.exec(m[1]) || [])[1], v = (/<v>([\s\S]*?)<\/v>/.exec(m[2] || '') || [])[1];
    if (!ref) continue;
    var kol = ref[1].split('').reduce(function (a, c) { return a * 26 + c.charCodeAt(0) - 64; }, 0) - 1, rad = Number(ref[2]) - 1;
    if (kol > 50 || rad > 20000) continue;
    var varde = typ === 'inlineStr' ? ihop(m[2] || '') : v === undefined ? '' : typ === 's' ? ord[Number(v)] : typ === 'str' ? ekoXmlText_(v) : Number(v);
    (rader[rad] = rader[rad] || [])[kol] = varde;
  }
  for (var i = 0; i < rader.length; i++) rader[i] = Array.from(rader[i] || [], function (x) { return x === undefined ? '' : x; });
  return rader;
}

/* Rätt konto och rader i kontots egna kolumner (EKO_LAYOUT_.swed). */
function ekoMejlTolka_(rader, filnamn, agare) {
  var low = [], rubrik = -1;
  for (var i = 0; i < Math.min(rader.length, 40) && rubrik < 0; i++) {
    low = rader[i].map(function (c) { return ekoTxt_(c).toLowerCase(); });
    if (low.indexOf('bokföringsdag') >= 0 && low.indexOf('belopp') >= 0 && low.indexOf('beskrivning') >= 0) rubrik = i;
  }
  if (rubrik < 0) throw httpError_(400, 'Filen liknar inget kontoutdrag från Swedbank.');
  var konton = ekoKonfigJson_().konton.filter(function (k) { return k.agare === agare && k.typ === 'swed'; });
  var topp = rader.slice(0, rubrik).map(function (r) { return ekoTxt_(r[0]).toLowerCase(); });
  var konto = konton.filter(function (k) { return topp.indexOf('transaktioner ' + k.namn.toLowerCase()) >= 0; });
  if (!konto.length && !topp.some(function (x) { return /^transaktioner /.test(x); })) {
    konto = konton.filter(function (k) { return filnamn.toLowerCase().indexOf(k.namn.toLowerCase()) >= 0; });
  }
  if (konto.length !== 1) throw httpError_(400, 'Det gick inte att avgöra vilket konto filen hör till.');
  var ix = ['radnummer', 'bokföringsdag', 'transaktionsdag', 'valutadag', 'referens', 'beskrivning', 'belopp', 'bokfört saldo'].map(function (n) { return low.indexOf(n); });
  var dat = function (v) { return typeof v === 'number' && v > 20000 && v < 80000 ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : ekoIso_(v); };
  var ut = rader.slice(rubrik + 1).filter(function (r) { return r.some(function (c) { return ekoTxt_(c) !== ''; }); }).map(function (r) {
    var c = function (n) { return ix[n] < 0 || r[ix[n]] === undefined ? '' : r[ix[n]]; }, d = dat(c(1));
    return ['', d, dat(c(2)) || d, dat(c(3)) || d, ekoTxt_(c(4)), ekoTxt_(c(5)), c(6), c(7)];
  });
  if (!ut.length) throw httpError_(400, 'Filen innehåller inga transaktioner.');
  return { konto: konto[0], rader: ut };
}

// ===== Ronny.js =====
/**
 * Ronnys användning av plattan (Niklas 2026-12-17), för GK Launchers widget "Ronnys platta" (feed include "ronny").
 *
 * Läser BARA fliken "Analys" i Ronnyhubs kalkylark "Ronnys Hub – data" (samma Google-konto). Ronnyhub ändras aldrig:
 * arket öppnas bara för läsning och ingenting skrivs dit. Arkets id letas upp via namnet första gången och sparas i
 * Script Property RONNY_ARK (kan också sättas för hand). Svaret cachas fem minuter.
 *
 * Analysrader: id, tid (ms), typ (tid|oppna|tryck|reakt|klar), sida, detalj, sek. Se Ronnyhubs Analys.gs.
 */

var RONNY_NAMN_ = { meddLista: 'Meddelanden', Aviseringar: 'Aviseringar', 'Idag-rutan': 'Idag', Spelmenyn: 'Spel', Quizlistan: 'Quiz' };

function ronnyArkId_() {
  var id = prop_('RONNY_ARK');
  if (id) return id;
  var it = DriveApp.getFilesByName('Ronnys Hub – data');
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { id = f.getId(); break; }
  }
  if (!id) return '';
  PropertiesService.getScriptProperties().setProperty('RONNY_ARK', id);
  return id;
}

function ronnyNamn_(sida) { return RONNY_NAMN_[sida] || sida || 'Annat'; }

/** Sammanställning med fokus på senaste dygnet, plus en vecka bakåt per dag. */
function feedRonny_() {
  return cached_('feed:ronny', 300, function () {
    var id = ronnyArkId_();
    if (!id) return null;
    var sh = SpreadsheetApp.openById(id).getSheetByName('Analys');
    if (!sh || sh.getLastRow() < 2) return { tom: true };
    // Bara de senaste raderna behövs (raderna läggs till i tidsordning, ungefär).
    var n = sh.getLastRow() - 1, start = Math.max(0, n - 4000);
    var rader = sh.getRange(2 + start, 2, n - start, 5).getValues();   // tid, typ, sida, detalj, sek
    var nu = Date.now(), dygn = nu - 864e5, tz = 'Europe/Stockholm';
    var timmar = []; for (var i = 0; i < 24; i++) timmar.push(0);
    var dagar = {}, dagKey = function (t) { return Utilities.formatDate(new Date(t), tz, 'yyyy-MM-dd'); };
    for (var d = 6; d >= 0; d--) dagar[dagKey(nu - d * 864e5)] = 0;
    var saker = {}, reakt = [], klar = [], sek = 0, ggr = 0, senast = 0, oppnat = 0;
    rader.forEach(function (r) {
      var t = Number(r[0]), typ = String(r[1]), sida = ronnyNamn_(String(r[2] || '')), det = String(r[3] || ''), s = Number(r[4]) || 0;
      if (!t || t > nu + 6e4) return;
      if (typ === 'tid') { var dk = dagKey(t); if (dk in dagar) dagar[dk] += s; }
      if (t < dygn) return;
      if (t > senast) senast = t;
      if (typ === 'tid') {
        sek += s;
        // Fördela tiden bakåt från händelsen (den loggas när Ronny lämnar delen), timme för timme.
        var slut = t, kvar = s;
        while (kvar > 0 && slut > dygn) {
          var h = Math.floor((slut - dygn) / 36e5), timStart = dygn + h * 36e5;
          var del = Math.min(kvar, Math.max(1, (slut - timStart) / 1000));
          if (h >= 0 && h < 24) timmar[h] += del;
          kvar -= del; slut = timStart - 1;
        }
        var x = saker[sida] || (saker[sida] = { namn: sida, sek: 0, ggr: 0, detalj: {} });
        x.sek += s;
        if (det) x.detalj[det] = (x.detalj[det] || 0) + s;
      } else {
        ggr++;
        if (typ === 'oppna') { oppnat++; var y = saker[sida] || (saker[sida] = { namn: sida, sek: 0, ggr: 0, detalj: {} }); y.ggr++; }
        if (typ === 'reakt' && !/^Öppnade /.test(det)) reakt.push({ t: t, text: det.replace(/^👍 /, 'Gillade ') , sida: sida });
        if (typ === 'klar') klar.push({ t: t, text: sida + (det ? ': ' + det : '') });
      }
    });
    var lista = Object.keys(saker).map(function (k) {
      var x = saker[k], top = Object.keys(x.detalj).sort(function (a, b) { return x.detalj[b] - x.detalj[a]; })[0] || '';
      return { namn: x.namn, sek: Math.round(x.sek), ggr: x.ggr, mest: top };
    }).filter(function (x) { return x.sek > 0 || x.ggr > 0; })
      .sort(function (a, b) { return (b.sek - a.sek) || (b.ggr - a.ggr); }).slice(0, 8);
    reakt.sort(function (a, b) { return b.t - a.t; });
    klar.sort(function (a, b) { return b.t - a.t; });
    return {
      sek: Math.round(sek), handelser: ggr, oppnat: oppnat, senast: senast || null,
      timmar: timmar.map(function (v) { return Math.round(v); }),          // 24 timmar, äldst först, sista = timmen som pågår
      saker: lista,
      reakt: reakt.slice(0, 5).map(function (r) { return { t: r.t, text: r.text }; }),
      klar: klar.slice(0, 5),
      vecka: Object.keys(dagar).map(function (k) { return { d: k, sek: Math.round(dagar[k]) }; })
    };
  });
}

/**
 * Födelsedagar ur familjens konton på Ronnys sida, till Din dag på Niklas telefon (Niklas 2026-12-31). Läser bara namn och födelsedag i
 * fliken Anvandare; ingenting skrivs dit. Repot är öppet: skriv aldrig namn eller datum här. ar är null när året inte kan stämma.
 */
function feedFodda_() {
  return cached_('feed:fodda1', 21600, function () {
    var id = ronnyArkId_(), sh = id && SpreadsheetApp.openById(id).getSheetByName('Anvandare');
    if (!sh || sh.getLastRow() < 2) return [];
    var n = sh.getLastRow() - 1, rubr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), kn = rubr.indexOf('namn') + 1, kf = rubr.indexOf('fodd') + 1;
    if (!kn || !kf) return [];
    var namn = sh.getRange(2, kn, n, 1).getValues(), fodd = sh.getRange(2, kf, n, 1).getValues(), nu = new Date().getFullYear();
    return namn.map(function (r, i) {
      var f = fodd[i][0], s = f instanceof Date ? Utilities.formatDate(f, 'Europe/Stockholm', 'yyyy-MM-dd') : String(f || '');
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), ar = m && Number(m[1]);
      return m && r[0] ? { namn: String(r[0]).slice(0, 40), man: Number(m[2]), d: Number(m[3]), ar: ar > 1900 && ar < nu - 5 ? ar : null } : null;
    }).filter(Boolean);
  });
}

/**
 * Vad familjen har gjort för Ronny senaste veckan (Niklas 2026-12-17, Översiktens insiktskort).
 * Läser BARA flikarna Innehall, Meddelanden, Besok och Anvandare i Ronnyhubs ark; ingenting skrivs dit.
 * Meddelandenas text och ljud skickas aldrig vidare, bara vem och när.
 */
function ronnyFamilj_() {
  return cached_('oversikt:ronnyFamilj2', 300, function () {
    var id = ronnyArkId_();
    if (!id) return null;
    var ss = SpreadsheetApp.openById(id), nu = Date.now(), vecka = nu - 7 * 864e5, tz = 'Europe/Stockholm';
    function flik(namn, kol) {
      var sh = ss.getSheetByName(namn);
      if (!sh || sh.getLastRow() < 2) return [];
      var n = sh.getLastRow() - 1, start = Math.max(0, n - 1500);
      return sh.getRange(2 + start, 1, n - start, kol).getValues();
    }
    var namn = {};
    flik('Anvandare', 2).forEach(function (r) { if (r[0]) namn[String(r[0])] = String(r[1] || r[0]); });
    var vem = function (x) { return namn[String(x)] || 'Någon'; };
    var TYP = { quiz: 'ett quiz', bildspel: 'ett bildspel', minne: 'ett minnesspel', veckans: 'veckans fråga' };
    // Innehall: id, typ, titel, ikon, skapare, status, dold, fast, prio, skapad, andrad
    var skapat = flik('Innehall', 11).filter(function (r) {
      return r[0] && String(r[4]) !== 'ronny' && Math.max(Number(r[9]) || 0, Number(r[10]) || 0) >= vecka && r[6] !== true;
    }).map(function (r) {
      var ny = (Number(r[9]) || 0) >= vecka;
      return { id: String(r[0]), vem: vem(r[4]), vad: TYP[String(r[1])] || String(r[1]), titel: String(r[2] || '').slice(0, 80), t: Math.max(Number(r[9]) || 0, Number(r[10]) || 0), ny: ny, live: String(r[5]) === 'live' };
    }).sort(function (a, b) { return b.t - a.t; });
    // Meddelanden: id, vem, text, skapad (texten läses inte)
    var medd = flik('Meddelanden', 4).filter(function (r) { return r[0] && Number(r[3]) >= vecka && String(r[1]) !== 'ronny'; })
      .map(function (r) { return { vem: vem(r[1]), t: Number(r[3]) }; }).sort(function (a, b) { return b.t - a.t; });
    // Besok: id, vem, vilka, datum, tid, text, skapad. Kommande besök de närmaste två veckorna.
    var idag = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), sen = Utilities.formatDate(new Date(nu + 14 * 864e5), tz, 'yyyy-MM-dd');
    var besok = flik('Besok', 5).filter(function (r) {
      var d = String(r[3]).replace(/^'/, '');
      return r[0] && d >= idag && d <= sen;
    }).map(function (r) {
      return { vem: vem(r[1]), vilka: String(r[2] || '').slice(0, 60), datum: String(r[3]).replace(/^'/, ''), tid: String(r[4] || '').replace(/^'/, '') };
    }).sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0; });
    return { skapat: skapat.slice(0, 12), meddelanden: medd.slice(0, 20), besok: besok.slice(0, 6) };
  });
}

/**
 * Ett quiz, bildspel, minne eller veckans fråga, för popupen på Översikten (Niklas 2026-12-27). Bara ägaren, bara läsning:
 * ingenting räknas som sett eller besvarat hos Ronny. Bilderna skickas som fil-id och visas direkt från Drive, som på Ronnys sida.
 */
function apiRonnyInnehall_(session, params) {
  requireOwner_(session);
  var id = String((params && params.id) || '');
  if (!/^[\w-]{1,60}$/.test(id)) throw httpError_(400, 'Ogiltigt id');
  var ark = ronnyArkId_(), ss = ark && SpreadsheetApp.openById(ark), sh = ss && ss.getSheetByName('Innehall'), n = sh ? sh.getLastRow() - 1 : 0;
  var i = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]); }).indexOf(id) : -1;
  if (i < 0) throw httpError_(404, 'Det finns inte längre. Någon kan ha tagit bort det.');
  // id, typ, titel, ikon, skapare, status, dold, fast, prio, skapad, andrad, spelad, data
  var r = sh.getRange(2 + i, 1, 1, 13).getValues()[0], d = {};
  try { d = JSON.parse(r[12] || '{}') || {}; } catch (e) { throw httpError_(502, 'Innehållet går inte att läsa'); }
  var anv = ss.getSheetByName('Anvandare'), vem = '';
  if (anv && anv.getLastRow() > 1) anv.getRange(2, 1, anv.getLastRow() - 1, 2).getValues().forEach(function (a) { if (String(a[0]) === String(r[4])) vem = String(a[1] || a[0]); });
  var text = function (x) { return String(x == null ? '' : x); }, lista = function (x) { return Array.isArray(x) ? x : []; };
  var bilder = function (l) {
    return l.filter(function (b) { return b && /^[\w-]{10,100}$/.test(text(b.id)); }).map(function (b) { return { id: text(b.id), text: text(b.text) }; });
  };
  var typ = text(r[1]), ut = { id: id, typ: typ, titel: text(r[2]), vem: vem || 'Någon', t: Math.max(Number(r[9]) || 0, Number(r[10]) || 0), live: text(r[5]) === 'live' };
  if (typ === 'bildspel') ut.bilder = bilder(lista(d.bilder));
  else if (typ === 'minne') ut.text = text(d.text);
  else if (typ === 'veckans') {
    // Med alternativ är "alt" det rätta och "fel" de andra
    var alt = text(d.alt), fel = lista(d.fel).map(text);
    ut.fragor = [{ fraga: text(d.fraga), svar: alt && fel.length ? [alt].concat(fel) : [], ratt: 0, facit: text(d.svar), ledtrad: '', berattelse: text(d.berattelse), bilder: bilder([d.bild]) }];
  } else {
    ut.fragor = lista(d.fragor).map(function (f) {
      f = f || {};
      return { fraga: text(f.fraga), svar: lista(f.svar).map(text), ratt: Number(f.ratt) || 0, facit: '', ledtrad: text(f.ledtrad), berattelse: text(f.berattelse), bilder: bilder([f.bild].concat(lista(f.fler))) };
    });
  }
  return ut;
}

// ===== Jobb.js =====
/**
 * Jobbposter från GK Launchers att göra-lista (Niklas 2026-12-18) till arket "Att göra – jobb" i hubbens
 * Drive-mapp. Bonway Fordonshantering läser arket och gör felrapporter av raderna.
 *
 * Det enda launchern får skriva: rader i just det här arket, nyckel = ID. Kräver FEED_KEY och delar
 * feedens takt (feedRateLimit_). Styr ingen enhet. Värden som börjar med = + - @ skrivs som text.
 *
 * Kolumner: ID (unikt), SKAPAD (ÅÅÅÅ-MM-DD TT:MM), TEXT, REGNR (valfri), sedan FEL, LAMPA,
 * MÄTARSTÄLLNING, KLAR (ÅÅÅÅ-MM-DD TT:MM eller tom), STATUS (Öppen/Klar/Borttagen) och ÄNDRAD.
 * Egen övertid (Niklas 2026-12-23) ligger i samma ark, i fliken "Övertid – jobb" (feedOvertid_ nedan).
 * Arkets id sparas i Script Property JOBB_ARK (letas annars upp via namnet, skapas om det saknas).
 */
var JOBB_ARK_NAMN_ = 'Att göra – jobb';
var JOBB_KOLUMNER_ = ['ID', 'SKAPAD', 'TEXT', 'REGNR', 'FEL', 'LAMPA', 'MÄTARSTÄLLNING', 'KLAR', 'STATUS', 'ÄNDRAD'];
var JOBB_MAX_RADER_ = 40;
var OVERTID_FLIK_ = 'Övertid – jobb';
var OVERTID_KOLUMNER_ = ['ID', 'DATUM', 'IN', 'UT', 'LUNCH', 'KOMP', 'TEXT', 'STATUS', 'ÄNDRAD'];

function jobbArkId_() {
  var id = prop_('JOBB_ARK');
  if (id) {
    try { if (!DriveApp.getFileById(id).isTrashed()) return id; } catch (e) { /* borttaget: leta igen */ }
  }
  id = '';
  var it = DriveApp.getFilesByName(JOBB_ARK_NAMN_);
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { id = f.getId(); break; }
  }
  if (!id) {
    var ss = SpreadsheetApp.create(JOBB_ARK_NAMN_);
    id = ss.getId();
    var mapp = prop_('DRIVE_FOLDER_ID');
    if (mapp) { try { DriveApp.getFileById(id).moveTo(DriveApp.getFolderById(mapp)); } catch (e) { /* ligger kvar i Min enhet */ } }
  }
  PropertiesService.getScriptProperties().setProperty('JOBB_ARK', id);
  return id;
}

function jobbBlad_() {
  var ss = SpreadsheetApp.openById(jobbArkId_());
  // Första fliken, men aldrig övertidsfliken (om någon dragit den längst till vänster i arket).
  var sh = ss.getSheets().filter(function (x) { return x.getName() !== OVERTID_FLIK_; })[0];
  return jobbRubriker_(sh, JOBB_KOLUMNER_);
}

function overtidBlad_() {
  var ss = SpreadsheetApp.openById(jobbArkId_());
  // Läggs sist: jobbposterna ligger i första fliken och ska ligga kvar där.
  var sh = ss.getSheetByName(OVERTID_FLIK_) || ss.insertSheet(OVERTID_FLIK_, ss.getSheets().length);
  return jobbRubriker_(sh, OVERTID_KOLUMNER_);
}

/** Skriver rubrikraden om den saknas. */
function jobbRubriker_(sh, kolumner) {
  var head = sh.getRange(1, 1, 1, kolumner.length).getValues()[0];
  if (String(head[0]) !== 'ID') {
    sh.getRange(1, 1, 1, kolumner.length).setValues([kolumner]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Allt som text: datum ska stå exakt ÅÅÅÅ-MM-DD TT:MM och ID/regnr/mätare inte bli tal.
    sh.getRange(1, 1, sh.getMaxRows(), kolumner.length).setNumberFormat('@');
  }
  return sh;
}

function jobbText_(v, max) {
  var s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function jobbTid_(ms) {
  var n = Number(ms);
  if (!n || n < 946684800000 || n > Date.now() + 400 * 86400000) return '';
  return Utilities.formatDate(new Date(n), 'Europe/Stockholm', 'yyyy-MM-dd HH:mm');
}

/** Tar emot { rader: [{ id, skapad, text, regnr, fel, lampa, odo, klar, borttagen }] } och uppdaterar arket. */
function feedJobb_(params) {
  params = params && typeof params === 'object' ? params : {};
  var in_ = Array.isArray(params.rader) ? params.rader : [];
  if (in_.length > JOBB_MAX_RADER_) throw httpError_(413, 'För många rader');
  var rader = in_.map(function (r) {
    r = r && typeof r === 'object' ? r : {};
    var id = String(r.id || '');
    if (!/^\d{1,20}$/.test(id)) throw httpError_(400, 'Ogiltigt id');
    var regnr = String(r.regnr || '').toUpperCase().replace(/[^A-Z0-9ÅÄÖ]/g, '').slice(0, 12);
    var klar = jobbTid_(r.klar);
    return [id, jobbTid_(r.skapad) || jobbTid_(Number(id)), jobbText_(r.text, 300), regnr, jobbText_(r.fel, 40),
      jobbText_(r.lampa, 20), String(r.odo || '').replace(/[^0-9 ]/g, '').trim().slice(0, 12), klar,
      r.borttagen ? 'Borttagen' : (klar ? 'Klar' : 'Öppen'), jobbTid_(Date.now())];
  });
  return jobbSkriv_(jobbBlad_, rader);
}

/**
 * Uppdaterar raden med samma ID (första kolumnen), annars läggs den sist. blad = funktion som ger fliken.
 * behall(gammal, ny) = true låter raden i arket stå kvar som den är (valfri).
 */
function jobbSkriv_(blad, rader, behall) {
  // Samma id flera gånger i ett anrop: bara den sista räknas.
  var seen = {};
  rader = rader.reverse().filter(function (r) { if (seen[r[0]]) return false; seen[r[0]] = 1; return true; }).reverse();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var sh = blad();
    var last = sh.getLastRow();
    var ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(function (x) { return String(x[0]); }) : [];
    var nya = [];
    rader.forEach(function (row) {
      var i = ids.indexOf(row[0]);
      if (i >= 0) {
        var rad = sh.getRange(i + 2, 1, 1, row.length);
        if (!(behall && behall(rad.getDisplayValues()[0], row))) rad.setNumberFormat('@').setValues([row]);
      }
      else { nya.push(row); ids.push(row[0]); }
    });
    if (nya.length) sh.getRange(sh.getLastRow() + 1, 1, nya.length, nya[0].length).setNumberFormat('@').setValues(nya);
    return { ark: sh.getParent().getId(), antal: rader.length };
  } finally {
    lock.releaseLock();
  }
}

/** Tom sträng, eller TT:MM. Något annat stoppas, så att fel tider aldrig hamnar i arket. */
function overtidTid_(v, falt) {
  var s = String(v == null ? '' : v).trim();
  if (s && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw httpError_(400, 'Ogiltig tid i ' + falt);
  return s;
}

function overtidDatum_(v) {
  var s = String(v || '');
  var d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : null;
  if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw httpError_(400, 'Ogiltigt datum');
  return s;
}

/**
 * Egen övertid från launchern. Tar emot { rader: [{ id, datum, in, ut, lunch, komp, text, status, andrad }] }.
 * En rad per pass, samma ID uppdaterar raden och borttagna pass ligger kvar med STATUS Borttagen.
 * Status Pågående (Niklas 2026-12-28) = instämplad: IN men tom UT. Utstämplingen uppdaterar samma rad till Klar.
 * Tom LUNCH = vanlig lunch (0 = ingen). Bara KOMP, utan IN och UT = uttagen komp den dagen.
 */
function feedOvertid_(params) {
  params = params && typeof params === 'object' ? params : {};
  var in_ = Array.isArray(params.rader) ? params.rader : [];
  if (in_.length > JOBB_MAX_RADER_) throw httpError_(413, 'För många rader');
  var rader = in_.map(function (r) {
    r = r && typeof r === 'object' ? r : {};
    var id = String(r.id || '');
    if (!/^\d{1,20}$/.test(id)) throw httpError_(400, 'Ogiltigt id');
    var borttagen = r.status === 'Borttagen', pagaende = r.status === 'Pågående';
    var inn = overtidTid_(r['in'], 'IN'), ut = overtidTid_(r.ut, 'UT'), komp = overtidTid_(r.komp, 'KOMP');
    if (pagaende && (!inn || ut)) throw httpError_(400, 'Pågående pass ska ha intid men ingen uttid');
    if (!borttagen && !pagaende && !(inn && ut) && !(komp && !inn && !ut)) throw httpError_(400, 'Passet saknar in- eller uttid');
    var lunch = String(r.lunch == null ? '' : r.lunch).trim();
    if (!/^\d{0,3}$/.test(lunch)) throw httpError_(400, 'Ogiltig lunch');
    var andrad = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(r.andrad || '')) ? String(r.andrad) : jobbTid_(Date.now());
    return [id, overtidDatum_(r.datum), inn, ut, lunch, komp, jobbText_(r.text, 200), borttagen ? 'Borttagen' : pagaende ? 'Pågående' : 'Klar', andrad];
  });
  var status = OVERTID_KOLUMNER_.indexOf('STATUS');
  // Ett försenat anrop får aldrig göra ett avslutat eller borttaget pass pågående igen.
  return jobbSkriv_(overtidBlad_, rader, function (gammal, ny) {
    return ny[status] === 'Pågående' && (gammal[status] === 'Klar' || gammal[status] === 'Borttagen');
  });
}

// ===== Regler.js =====
/**
 * Automation (Niklas 2026-12-18): egna regler av typen "om det här, gör det där" för Smart Life-enheterna,
 * t.ex. "När TV:n startar och elpriset är under 180 öre: slå på stereon".
 *
 * En regel = NÄR (utlösare) + OM (villkor, alla måste stämma) + GÖR (slå på/av enheter).
 *   Utlösare: enhet slås på/av, enhetens effekt går över/under X W, elpriset går under/över X öre, klockan blir HH:MM.
 *   Villkor:  elpriset under/över X öre, tid mellan HH:MM–HH:MM, enhet är på/av.
 *   Brand:    "en brandvarnare larmar" (en vald eller vilken som helst, Niklas 2026-12-19).
 *   Gör:      slå på/av en enhet, eller BLINKA lampor (en vald eller alla styrbara lampor) så länge larmet
 *             pågår, högst 30 min. Därefter, och när larmet upphör, lyser lamporna. Bara lampor kan blinka.
 *   Gör:      slå på/av en enhet. "Gör tvärtom när utlösaren upphör" (aterstall) stänger t.ex. av stereon
 *             när TV:n stängs av, men bara om regeln själv slog på den.
 * Regeln körs när utlösaren GÅR från falsk till sann (en kant), inte hela tiden medan den är sann.
 *
 * Säkerhet: allt går genom nedisSet_ (bara ikryssade enheter, bara av/på för stickproppar). Att en regel får
 * stänga AV en stickpropp/brytare kräver att ägaren uttryckligen kryssat i "får stänga av" (tillatAv) för just
 * den enheten i just den regeln, eftersom proppar kan sitta på frysar och värme. Högst REGLER_MAX_TIMME_
 * kommandon per timme, högst en körning per regel och minut. Allt loggas.
 *
 * Elpriset = Tibbers totalpris (spot + påslag + moms, utan nätavgift), samma som på Elpris-fliken.
 * Script Properties: REGLER (reglerna, JSON), REGLER_STATE (senaste läget), REGLER_LOGG (senaste händelserna).
 * Trigger jobRegler finns bara när minst en regel är aktiv (reglerSchema_), var REGLER_MIN:e minut, eller när någon telefon har brandlarmet på (Brand.js).
 */

var REGLER_MAX_ = 20;
var REGLER_MAX_TIMME_ = 40;
var REGLER_NAR_ = ['pa', 'av', 'effekt_over', 'effekt_under', 'pris_under', 'pris_over', 'klockan', 'brand'];
var REGLER_ALLA_LAMPOR_ = '*lampor'; // GÖR-mål: alla lampor som är ikryssade som styrbara
var REGLER_GRUPP_RE_ = /^g:[a-z0-9]{4,20}$/; // egen grupp (kortet Grupper), t.ex. g:gk3x9a
var REGLER_MAX_GRUPPER_ = 20, REGLER_MAX_I_GRUPP_ = 40;
var REGLER_BLINK_MAX_MS_ = 30 * 60000; // blinkar högst 30 min per larm, sedan lyser lamporna
var REGLER_BLINK_KORNING_MS_ = 270000; // en körning blinkar högst 4,5 min (Apps Script stoppar vid 6)
var REGLER_OM_ = ['pris_under', 'pris_over', 'tid_mellan', 'enhet_pa', 'enhet_av', 'effekt_over', 'effekt_under', 'dagar'];
var REGLER_DAGNAMN_ = ['', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör', 'sön'];
var REGLER_ID_RE_ = /^[A-Za-z0-9]{6,40}$/;
var REGLER_TID_RE_ = /^([01]\d|2[0-3]):[0-5]\d$/;

/* ---------- Lagring ---------- */

function reglerLas_() {
  try { return JSON.parse(prop_('REGLER') || '[]') || []; } catch (e) { return []; }
}
function reglerState_() {
  try { return JSON.parse(prop_('REGLER_STATE') || 'null') || { regel: {}, akt: [] }; } catch (e) { return { regel: {}, akt: [] }; }
}
function reglerSparaState_(st) {
  PropertiesService.getScriptProperties().setProperty('REGLER_STATE', JSON.stringify(st));
}
function reglerLogg_(text, regel) {
  var props = PropertiesService.getScriptProperties(), logg = [];
  try { logg = JSON.parse(props.getProperty('REGLER_LOGG') || '[]') || []; } catch (e) { logg = []; }
  logg.unshift({ t: Date.now(), r: regel ? regel.namn : null, text: String(text).slice(0, 160) });
  props.setProperty('REGLER_LOGG', JSON.stringify(logg.slice(0, 30)));
  logJob_('regler', 'KÖR', (regel ? regel.namn + ': ' : '') + text);
}

/* ---------- Egna grupper (Niklas 2026-12-20) ----------
 * Kortet Grupper i Automation: ägaren samlar enheter i grupper (t.ex. "Alla lampor nere") som kan väljas
 * i NÄR, OM och GÖR, bredvid de enskilda enheterna. Script Property REGLER_GRUPPER: [{ id, namn, enheter }].
 * I en regel skrivs gruppen som "g:<id>". Betydelse: NÄR/OM "på" = någon i gruppen är på, "av" = alla är av,
 * effekt = summan av gruppens effekt, brand = någon av gruppens brandvarnare larmar. GÖR gäller varje enhet i
 * gruppen som är ikryssad som styrbar (andra hoppas över), med samma kontroller som en enskild enhet.
 */
var REGLER_GRUPPER_CACHE_ = null;
function reglerGrupper_() {
  if (REGLER_GRUPPER_CACHE_) return REGLER_GRUPPER_CACHE_;
  try { REGLER_GRUPPER_CACHE_ = JSON.parse(prop_('REGLER_GRUPPER') || '[]') || []; } catch (e) { REGLER_GRUPPER_CACHE_ = []; }
  return REGLER_GRUPPER_CACHE_;
}
function reglerGrupp_(ref) {
  var id = String(ref || '').slice(2);
  return reglerGrupper_().filter(function (g) { return g.id === id; })[0] || null;
}
function reglerArGrupp_(ref) { return REGLER_GRUPP_RE_.test(String(ref || '')); }
/** Gruppens enheter som finns i enhetslistan just nu. */
function reglerMedlemmar_(ref, enheter) {
  var g = reglerGrupp_(ref);
  return g ? g.enheter.map(function (id) { return enheter[id]; }).filter(Boolean) : [];
}

/** Sparar HELA grupplistan. params: { grupper: [{ id, namn, enheter: [...] }] }. */
function reglerSparaGrupper_(params, session) {
  var in_ = Array.isArray(params.grupper) ? params.grupper : null;
  if (!in_ || in_.length > REGLER_MAX_GRUPPER_) throw httpError_(400, 'Högst ' + REGLER_MAX_GRUPPER_ + ' grupper');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  var sedda = {};
  var grupper = in_.map(function (g) {
    g = g || {};
    var id = String(g.id || '');
    if (!/^[a-z0-9]{4,20}$/.test(id) || sedda[id]) throw httpError_(400, 'Ogiltigt grupp-id');
    sedda[id] = 1;
    var namn = String(g.namn || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
    if (!namn) throw httpError_(400, 'Ge gruppen ett namn');
    var ids = (Array.isArray(g.enheter) ? g.enheter : []).map(String).filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (!ids.length) throw httpError_(400, namn + ': välj minst en enhet');
    if (ids.length > REGLER_MAX_I_GRUPP_) throw httpError_(400, namn + ': högst ' + REGLER_MAX_I_GRUPP_ + ' enheter');
    ids.forEach(function (x) { if (!REGLER_ID_RE_.test(x) || !finns[x]) throw httpError_(400, namn + ': en enhet finns inte längre'); });
    return { id: id, namn: namn, enheter: ids };
  });
  // En grupp som används i en regel får inte tas bort
  var kvar = {};
  grupper.forEach(function (g) { kvar['g:' + g.id] = 1; });
  reglerLas_().forEach(function (r) {
    var refs = [r.nar.enhet].concat(r.om.map(function (o) { return o.enhet; }), r.gor.map(function (g) { return g.enhet; }));
    refs.forEach(function (ref) {
      if (reglerArGrupp_(ref) && !kvar[ref]) throw httpError_(409, 'Gruppen används i regeln "' + r.namn + '". Ändra regeln först.');
    });
  });
  var text = JSON.stringify(grupper);
  if (text.length > 8500) throw httpError_(413, 'Grupperna tar för mycket plats, ta bort någon');
  PropertiesService.getScriptProperties().setProperty('REGLER_GRUPPER', text);
  REGLER_GRUPPER_CACHE_ = grupper;
  logJob_('regler', 'GRUPPER', session.user + ': ' + grupper.map(function (g) { return g.namn + ' (' + g.enheter.length + ')'; }).join(', '));
  return reglerLista_();
}

/* ---------- API (bara ägaren, se Main.js) ---------- */

/** Reglerna, senaste händelserna, elpriset nu och vilka enheter som kan användas. */
function reglerLista_() {
  var st = reglerState_(), logg = [];
  try { logg = JSON.parse(prop_('REGLER_LOGG') || '[]') || []; } catch (e) { logg = []; }
  var pris = reglerPrisNu_();
  return {
    regler: reglerLas_(), grupper: reglerGrupper_(), logg: logg, prisOre: pris == null ? null : Math.round(pris * 1000) / 10,
    senast: st.t || null, intervallMin: settingNum_('REGLER_MIN', 1, 1, 5),
    status: Object.keys(st.regel || {}).reduce(function (o, id) {
      var r = st.regel[id]; o[id] = { korde: r.korde || null, aktiverad: !!r.aktiverad }; return o;
    }, {})
  };
}

/** Sparar HELA listan. params: { regler: [...] }. Kontrollerar varje regel. */
function reglerSpara_(params, session) {
  var in_ = Array.isArray(params.regler) ? params.regler : null;
  if (!in_ || in_.length > REGLER_MAX_) throw httpError_(400, 'Högst ' + REGLER_MAX_ + ' regler');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  var ids = {};
  var regler = in_.map(function (r) {
    var ren = reglerKontrollera_(r, finns);
    if (ids[ren.id]) throw httpError_(400, 'Två regler har samma id');
    ids[ren.id] = 1;
    return ren;
  });
  var text = JSON.stringify(regler);
  if (text.length > 8500) throw httpError_(413, 'Reglerna tar för mycket plats, ta bort någon');
  var fore = reglerLas_();
  PropertiesService.getScriptProperties().setProperty('REGLER', text);
  // Ändrade regler börjar om från ett nytt utgångsläge (ingen kant direkt efter sparning)
  var st = reglerState_();
  var kvar = {};
  regler.forEach(function (r) {
    var gammal = fore.filter(function (x) { return x.id === r.id; })[0];
    if (gammal && JSON.stringify(gammal.nar) === JSON.stringify(r.nar) && st.regel[r.id]) kvar[r.id] = st.regel[r.id];
  });
  st.regel = kvar;
  reglerSparaState_(st);
  var schema = reglerSchema_();
  logJob_('regler', 'SPARAT', session.user + ': ' + regler.length + ' regler, ' +
    regler.filter(function (r) { return r.aktiv; }).length + ' aktiva (' + schema + ')');
  return reglerLista_();
}

/** Kör en regels GÖR-del direkt (knappen Testa), utan att titta på NÄR och OM. */
function reglerTesta_(params, session) {
  var r = reglerLas_().filter(function (x) { return x.id === String(params.id || ''); })[0];
  if (!r) throw httpError_(404, 'Regeln finns inte');
  var ut = reglerGor_(r, false, true);
  reglerLogg_('testad av ' + session.user + ': ' + (ut.join(', ') || 'inget att göra'), r);
  return { gjort: ut };
}

function reglerKontrollera_(r, finns) {
  if (!r || typeof r !== 'object') throw httpError_(400, 'Ogiltig regel');
  var id = String(r.id || '');
  if (!/^[a-z0-9]{4,20}$/.test(id)) throw httpError_(400, 'Ogiltigt regel-id');
  var namn = String(r.namn || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 50) || 'Regel';
  var enhet = function (eid, maste) {
    eid = String(eid || '');
    if (reglerArGrupp_(eid)) {
      var gr = reglerGrupp_(eid);
      if (!gr) throw httpError_(400, namn + ': gruppen finns inte');
      if (maste && !reglerMedlemmar_(eid, finns).some(function (d) { return d.controllable; })) {
        throw httpError_(403, namn + ': ingen enhet i gruppen ' + gr.namn + ' är ikryssad som styrbar (Smarta hem > Inställningar)');
      }
      return eid;
    }
    if (!REGLER_ID_RE_.test(eid) || !finns[eid]) throw httpError_(400, namn + ': enheten finns inte');
    if (maste && !finns[eid].controllable) throw httpError_(403, namn + ': ' + finns[eid].name + ' är inte ikryssad som styrbar (Smarta hem > Inställningar)');
    return eid;
  };
  var ore = function (v) {
    var n = Number(v);
    if (!isFinite(n) || n < -500 || n > 2000) throw httpError_(400, namn + ': elpriset ska vara −500 till 2000 öre');
    return Math.round(n * 10) / 10;
  };
  var tid = function (v) { v = String(v || ''); if (!REGLER_TID_RE_.test(v)) throw httpError_(400, namn + ': ange tid som TT:MM'); return v; };

  var n = r.nar || {};
  if (REGLER_NAR_.indexOf(n.typ) === -1) throw httpError_(400, namn + ': okänd utlösare');
  var nar = { typ: n.typ };
  if (/^(pa|av|effekt_over|effekt_under)$/.test(n.typ)) nar.enhet = enhet(n.enhet, false);
  var watt = function (ref, v) {
    var w = Number(v);
    if (!isFinite(w) || w < 0 || w > 4000) throw httpError_(400, namn + ': effekten ska vara 0–4000 W');
    if (reglerArGrupp_(ref)) {
      if (!reglerMedlemmar_(ref, finns).some(function (d) { return d.powerW !== undefined; })) throw httpError_(400, namn + ': ingen enhet i gruppen mäter effekt');
    } else if (finns[ref].powerW === undefined) throw httpError_(400, namn + ': ' + finns[ref].name + ' mäter inte effekt');
    return Math.round(w);
  };
  if (/^effekt_/.test(n.typ)) nar.w = watt(nar.enhet, n.w);
  // "i minst N minuter" (Niklas 2026-12-20: TV-proppen av när den legat under 10 W i 20 min)
  if (/^(pa|av|effekt_over|effekt_under)$/.test(n.typ) && Number(n.min) > 0) {
    var min = Math.round(Number(n.min));
    if (!(min >= 1 && min <= 240)) throw httpError_(400, namn + ': tiden ska vara 1–240 minuter');
    nar.min = min;
  }
  if (/^pris_/.test(n.typ)) nar.ore = ore(n.ore);
  if (n.typ === 'klockan') nar.tid = tid(n.tid);
  if (n.typ === 'brand') {
    if (n.enhet) {
      nar.enhet = enhet(n.enhet, false);
      if (reglerArGrupp_(nar.enhet)) {
        if (!reglerMedlemmar_(nar.enhet, finns).some(reglerArBrand_)) throw httpError_(400, namn + ': gruppen har ingen brandvarnare');
      } else if (!reglerArBrand_(finns[nar.enhet])) throw httpError_(400, namn + ': ' + finns[nar.enhet].name + ' är ingen brandvarnare');
    } else nar.enhet = ''; // vilken brandvarnare som helst
  }

  var om = (Array.isArray(r.om) ? r.om : []).slice(0, 4).map(function (o) {
    o = o || {};
    if (REGLER_OM_.indexOf(o.typ) === -1) throw httpError_(400, namn + ': okänt villkor');
    var v = { typ: o.typ };
    if (/^pris_/.test(o.typ)) v.ore = ore(o.ore);
    if (o.typ === 'tid_mellan') { v.fran = tid(o.fran); v.till = tid(o.till); }
    if (o.typ === 'dagar') { // veckodagar 1 = måndag … 7 = söndag (Niklas 2026-12-20: bara helger)
      var dg = (Array.isArray(o.dagar) ? o.dagar : []).map(Number)
        .filter(function (x, i, a) { return x >= 1 && x <= 7 && Math.floor(x) === x && a.indexOf(x) === i; }).sort();
      if (!dg.length) throw httpError_(400, namn + ': välj minst en veckodag');
      v.dagar = dg;
    }
    if (/^(enhet_|effekt_)/.test(o.typ)) v.enhet = enhet(o.enhet, false);
    if (/^effekt_/.test(o.typ)) v.w = watt(v.enhet, o.w);
    return v;
  });

  var gor = (Array.isArray(r.gor) ? r.gor : []).slice(0, 4).map(function (g) {
    g = g || {};
    var till = g.till === 'av' ? 'av' : g.till === 'blinka' ? 'blinka' : 'pa';
    if (g.enhet === REGLER_ALLA_LAMPOR_) {
      if (till === 'av') throw httpError_(400, namn + ': "alla lampor" kan bara slås på eller blinka');
      return { enhet: REGLER_ALLA_LAMPOR_, till: till };
    }
    var v = { enhet: enhet(g.enhet, true), till: till };
    if (till === 'blinka' && reglerArGrupp_(v.enhet) && !reglerMedlemmar_(v.enhet, finns).some(function (d) { return d.controllable && !reglerArUttag_(d); })) {
      throw httpError_(400, namn + ': gruppen har ingen styrbar lampa att blinka');
    }
    if (till === 'blinka' && !reglerArGrupp_(v.enhet) && reglerArUttag_(finns[v.enhet])) throw httpError_(400, namn + ': bara lampor kan blinka, inte ' + finns[v.enhet].name);
    if (g.tillatAv === true) v.tillatAv = true;
    return v;
  });
  if (!gor.length) throw httpError_(400, namn + ': lägg till minst en sak att göra');
  var aterstall = r.aterstall === true && /^(pa|av|effekt_over|effekt_under|pris_under|pris_over)$/.test(nar.typ);
  // En stickpropp som regeln kan stänga av kräver ägarens uttryckliga kryss
  var blinkar = gor.some(function (g) { return g.till === 'blinka'; });
  if (blinkar) aterstall = false; // blinkande lampor lyser när utlösaren upphör
  gor.forEach(function (g) {
    if (g.enhet === REGLER_ALLA_LAMPOR_) return;
    var stangs = g.till === 'av' || aterstall;
    if (stangs && reglerArGrupp_(g.enhet) && !g.tillatAv) {
      var proppar = reglerMedlemmar_(g.enhet, finns).filter(function (d) { return d.controllable && reglerArUttag_(d); });
      if (proppar.length) throw httpError_(400, namn + ': kryssa i att regeln får stänga av ' + proppar.map(function (d) { return d.name; }).join(', ') + ' i gruppen (kan sitta på frysar eller värme)');
      return;
    }
    if (stangs && reglerArUttag_(finns[g.enhet]) && !g.tillatAv) {
      throw httpError_(400, namn + ': kryssa i att regeln får stänga av ' + finns[g.enhet].name + ' (kan sitta på frysar eller värme)');
    }
  });
  return { id: id, namn: namn, aktiv: r.aktiv !== false, nar: nar, om: om, gor: gor, aterstall: aterstall };
}

function reglerArUttag_(d) { return !!d && NEDIS_LAMP_CATEGORIES_.indexOf(d.category) === -1; }
function reglerArBrand_(d) {
  var s = d && d.status || {};
  return !!d && (d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s);
}
function reglerBrandLarm_(d) {
  var s = d && d.status || {};
  return s.smoke_sensor_status === 'alarm' || s.smoke_sensor_state === '1' || s.smoke_sensor_state === 'alarm';
}

/** Skapar eller tar bort triggern jobRegler. Returnerar en kort text. */
function reglerSchema_() {
  var aktiva = reglerLas_().some(function (r) { return r.aktiv; }), brand = brandPa_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'jobRegler') ScriptApp.deleteTrigger(t);
  });
  if (!aktiva && !brand) return 'automation av';
  var min = !brand && settingNum_('REGLER_MIN', 1, 1, 5) >= 5 ? 5 : 1;   // brandlarmet kollas alltid varje minut
  ScriptApp.newTrigger('jobRegler').timeBased().everyMinutes(min).create();
  return 'automation var ' + min + ':e minut';
}

/* ---------- Körning ---------- */

/** Trigger. Hämtar enheterna från Tuya bara när någon regel behöver dem just nu. */
function jobRegler() {
  var farska = brandVakt_();   // brandlarmet först, utan att vänta på andra jobb (Brand.js)
  var regler = reglerLas_().filter(function (r) { return r.aktiv; });
  if (!regler.length) { if (!brandPa_()) reglerSchema_(); return; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // ett annat jobb kör, nästa minut går bra
  LOCK_HELD_ = true;
  try {
    reglerKor_(regler, farska);
  } catch (err) {
    console.error('Regler: ' + err.message);
    try { logJob_('regler', 'FEL', err.message); } catch (e) { /* ignorera */ }
  } finally {
    LOCK_HELD_ = false;
    lock.releaseLock();
  }
}

function reglerPrisNu_() {
  try {
    var p = readPart_('prices');
    var cur = p ? currentPrice_(p) : null;
    return cur && typeof cur.p === 'number' ? cur.p : null; // kr/kWh
  } catch (e) { return null; }
}

function reglerMinut_(d) {
  var hm = Utilities.formatDate(d, 'Europe/Stockholm', 'HH:mm').split(':');
  return Number(hm[0]) * 60 + Number(hm[1]);
}
/** Veckodag i Sverige, 1 = måndag … 7 = söndag. */
function reglerVeckodag_(d) { return Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u')); }
function reglerDagText_(dagar) {
  var k = dagar.join(',');
  if (k === '6,7') return 'helger';
  if (k === '1,2,3,4,5') return 'vardagar';
  return dagar.map(function (x) { return REGLER_DAGNAMN_[x]; }).join(', ');
}

function reglerTidTal_(s) { var p = s.split(':'); return Number(p[0]) * 60 + Number(p[1]); }

function reglerPa_(d) {
  var s = d && d.status || {};
  var k = ['switch_led', 'switch', 'switch_1'].filter(function (x) { return typeof s[x] === 'boolean'; })[0];
  return k ? { kod: k, pa: s[k] } : null;
}

/** Är utlösaren sann just nu? null = vet inte (enheten okänd eller ej hämtad). */
function reglerNarSant_(nar, ctx) {
  if (/^pris_/.test(nar.typ)) {
    if (ctx.pris == null) return null;
    return nar.typ === 'pris_under' ? ctx.pris * 100 < nar.ore : ctx.pris * 100 > nar.ore;
  }
  if (nar.typ === 'klockan') return ctx.minut >= reglerTidTal_(nar.tid);
  if (!ctx.enheter) return null;
  if (nar.typ === 'brand') {
    // Larm räknas även om varnaren just tappat nätet (den kan ha brunnit). Vald varnare eller alla.
    var varnare = Object.keys(ctx.enheter).map(function (k) { return ctx.enheter[k]; })
      .filter(function (d) { return reglerArBrand_(d) && (!nar.enhet || d.id === nar.enhet || reglerIGrupp_(nar.enhet, d.id)); });
    if (!varnare.length) return null;
    return varnare.some(reglerBrandLarm_);
  }
  if (reglerArGrupp_(nar.enhet)) return reglerGruppSant_(nar, reglerMedlemmar_(nar.enhet, ctx.enheter));
  var d = ctx.enheter[nar.enhet];
  // Avstängd eller offline: "av" stämmer, effekt över/under stämmer inte (då kan "under X W" utlösa igen nästa gång den slås på)
  if (!d || !d.online) return nar.typ === 'av' ? (d ? true : null) : (d ? false : null);
  if (nar.typ === 'pa' || nar.typ === 'av') {
    var s = reglerPa_(d);
    if (!s) return null;
    return nar.typ === 'pa' ? s.pa : !s.pa;
  }
  var w = typeof d.powerW === 'number' ? d.powerW : null;
  if (w == null) return null;
  var paAv = reglerPa_(d);
  if (paAv && !paAv.pa) return false;
  return nar.typ === 'effekt_over' ? w > nar.w : w < nar.w;
}

function reglerIGrupp_(ref, id) {
  var g = reglerArGrupp_(ref) && reglerGrupp_(ref);
  return !!g && g.enheter.indexOf(id) !== -1;
}

/** NÄR för en grupp: på = någon är på, av = alla av, effekt = summan. null = ingen i gruppen kan svara. */
function reglerGruppSant_(nar, medl) {
  if (nar.typ === 'pa' || nar.typ === 'av') {
    var med = medl.filter(function (d) { return reglerPa_(d); });
    if (!med.length) return null;
    var nagonPa = med.some(function (d) { return d.online && reglerPa_(d).pa; });
    return nar.typ === 'pa' ? nagonPa : !nagonPa;
  }
  var matare = medl.filter(function (d) { return typeof d.powerW === 'number'; });
  if (!matare.length) return null;
  var paslagna = matare.filter(function (d) { var s = reglerPa_(d); return d.online && (!s || s.pa); });
  if (!paslagna.length) return false; // allt avstängt: varken över eller under
  var w = paslagna.reduce(function (a, d) { return a + d.powerW; }, 0);
  return nar.typ === 'effekt_over' ? w > nar.w : w < nar.w;
}

function reglerOmSant_(om, ctx) {
  return om.every(function (o) {
    if (/^pris_/.test(o.typ)) {
      if (ctx.pris == null) return false; // okänt pris: gör ingenting
      return o.typ === 'pris_under' ? ctx.pris * 100 < o.ore : ctx.pris * 100 > o.ore;
    }
    if (o.typ === 'dagar') return o.dagar.indexOf(ctx.veckodag || reglerVeckodag_(new Date())) !== -1;
    if (o.typ === 'tid_mellan') {
      var f = reglerTidTal_(o.fran), t = reglerTidTal_(o.till), m = ctx.minut;
      return f <= t ? m >= f && m < t : m >= f || m < t; // över midnatt
    }
    if (/^effekt_/.test(o.typ)) return ctx.enheter ? reglerNarSant_({ typ: o.typ, enhet: o.enhet, w: o.w }, ctx) === true : false;
    if (reglerArGrupp_(o.enhet)) {
      var g = ctx.enheter ? reglerGruppSant_({ typ: o.typ === 'enhet_pa' ? 'pa' : 'av' }, reglerMedlemmar_(o.enhet, ctx.enheter)) : null;
      return g === true;
    }
    var d = ctx.enheter && ctx.enheter[o.enhet], s = d && d.online ? reglerPa_(d) : null;
    if (!s) return o.typ === 'enhet_av' && d && !d.online;
    return o.typ === 'enhet_pa' ? s.pa : !s.pa;
  });
}

/** Utan enheter: kan villkoren alls bli sanna nu? (Pris och tid går att avgöra utan Tuya.) */
function reglerOmKanske_(om, ctx) {
  return om.every(function (o) { return /^(enhet_|effekt_)/.test(o.typ) || reglerOmSant_([o], ctx); });
}

function reglerBehoverEnhet_(r) {
  return /^(pa|av|effekt_|brand)/.test(r.nar.typ);
}

function reglerKor_(regler, farska) {
  var st = reglerState_();
  var nu = new Date();
  var ctx = { pris: reglerPrisNu_(), minut: reglerMinut_(nu), enheter: null };
  var dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.dag !== dag) { // ny dag: klock-utlösare börjar om
    regler.forEach(function (r) { if (r.nar.typ === 'klockan' && st.regel[r.id]) st.regel[r.id].sant = false; });
    st.dag = dag;
  }
  // Behövs Tuya just nu? Bara om en enhetsutlösare kan leda till något (villkoren kan stämma, eller ett tvärtom väntar)
  var behov = regler.some(function (r) {
    var rs = st.regel[r.id] || {};
    if (reglerBehoverEnhet_(r)) return rs.aktiverad || reglerOmKanske_(r.om, ctx);
    return false;
  });
  // Pris/klocka som just slog om behöver också enheterna för att kunna verkställa
  var narUtanEnhet = regler.filter(function (r) { return !reglerBehoverEnhet_(r); });
  narUtanEnhet.forEach(function (r) {
    var rs = st.regel[r.id] || {}, sant = reglerNarSant_(r.nar, ctx);
    if (sant !== null && rs.sant === false && sant) behov = true;
    if (sant === false && rs.sant && rs.aktiverad && r.aterstall) behov = true;
  });
  if (behov) {
    if (!farska) CacheService.getScriptCache().remove('nedis:devices');
    ctx.enheter = {};
    (farska || nedisDevices_()).forEach(function (d) { ctx.enheter[d.id] = d; });
  }

  var gjorda = 0;
  regler.forEach(function (r) {
    var rs = st.regel[r.id] || (st.regel[r.id] = {});
    var sant = reglerNarSant_(r.nar, ctx);
    if (r.nar.min) { // utlösaren måste ha stämt hela tiden i minst min minuter
      if (sant === true) { rs.sedan = rs.sedan || Date.now(); sant = Date.now() - rs.sedan >= r.nar.min * 60000 - 20000; }
      else rs.sedan = null;
    }
    if (sant === null) {
      // Okänt läge (enheterna hämtades inte): glöm utgångsläget så att vi inte reagerar på gamla ändringar
      if (reglerBehoverEnhet_(r) && !ctx.enheter) rs.sant = null;
      return;
    }
    var fore = rs.sant;
    rs.sant = sant;
    // Blinkande regel vars larm upphört: lamporna tänds och blinkandet slutar
    if (rs.blinkar && !sant) {
      rs.blinkar = null;
      try { reglerBlinkSlut_(r, ctx.enheter); reglerLogg_('larmet upphörde, lamporna lyser', r); } catch (e) { reglerLogg_('FEL: ' + e.message, r); }
    }
    // Brandlarm som redan pågår när regeln börjar bevakas ska också utlösa (inget utgångsläge behövs)
    if (fore !== true && fore !== false && r.nar.typ === 'brand' && sant && !rs.blinkar && !rs.korde) fore = false;
    if (fore !== true && fore !== false) return; // första mätningen = utgångsläge
    try {
      if (!fore && sant) {
        if (rs.korde && Date.now() - rs.korde < 55000) return;
        if (!reglerOmSant_(r.om, ctx)) return;
        if (!reglerKvot_(st, r.gor.length)) return;
        var ut = reglerGor_(r, false, false, ctx.enheter);
        if (r.gor.some(function (g) { return g.till === 'blinka'; })) { rs.blinkar = Date.now(); }
        rs.korde = Date.now();
        rs.aktiverad = r.aterstall && ut.some(function (x) { return !/redan/.test(x); });
        gjorda += ut.length;
        if (ut.length) reglerLogg_(reglerNarText_(r, ctx) + ': ' + ut.join(', '), r);
      } else if (fore && !sant && r.aterstall && rs.aktiverad) {
        if (!reglerKvot_(st, r.gor.length)) return;
        var ut2 = reglerGor_(r, true, false, ctx.enheter);
        rs.aktiverad = false;
        rs.korde = Date.now();
        gjorda += ut2.length;
        if (ut2.length) reglerLogg_('utlösaren upphörde, tvärtom: ' + ut2.join(', '), r);
      }
    } catch (err) {
      reglerLogg_('FEL: ' + err.message, r);
    }
  });
  // Blinka så länge larmet pågår (fortsätter i nästa körning, högst REGLER_BLINK_MAX_MS_ totalt)
  var blink = regler.filter(function (r) { var rs = st.regel[r.id]; return rs && rs.blinkar && rs.sant; });
  if (blink.length) {
    st.t = Date.now();
    reglerSparaState_(st); // spara innan vi blinkar en lång stund
    blink.forEach(function (r) {
      var rs = st.regel[r.id];
      if (Date.now() - rs.blinkar > REGLER_BLINK_MAX_MS_) {
        rs.blinkar = null;
        reglerBlinkSlut_(r, ctx.enheter);
        reglerLogg_('har blinkat i 30 minuter, lamporna lyser nu', r);
      }
    });
    blink = blink.filter(function (r) { return st.regel[r.id].blinkar; });
    if (blink.length) reglerBlinka_(blink, ctx);
  }
  // Rensa läge för borttagna regler
  var finns = {};
  reglerLas_().forEach(function (r) { finns[r.id] = 1; });
  Object.keys(st.regel).forEach(function (id) { if (!finns[id]) delete st.regel[id]; });
  st.t = Date.now();
  reglerSparaState_(st);
  return gjorda;
}

/** Högst REGLER_MAX_TIMME_ kommandon per rullande timme, så att två regler aldrig kan slå av och på i en loop. */
function reglerKvot_(st, n) {
  var tim = Date.now() - 3600000;
  st.akt = (st.akt || []).filter(function (t) { return t > tim; });
  if (st.akt.length + n > REGLER_MAX_TIMME_) {
    if (!st.pausLoggad || st.pausLoggad < tim) { reglerLogg_('för många kommandon senaste timmen, reglerna väntar'); st.pausLoggad = Date.now(); }
    return false;
  }
  for (var i = 0; i < n; i++) st.akt.push(Date.now());
  return true;
}

/** Utför GÖR (eller tvärtom). Hoppar över enheter som redan är i rätt läge. Returnerar texter för loggen. */
function reglerGor_(r, tvartom, test, enheter) {
  if (!enheter) {
    enheter = {};
    nedisDevices_().forEach(function (d) { enheter[d.id] = d; });
  }
  var ut = [];
  reglerMal_(r, enheter).forEach(function (g) {
    if (g.till === 'blinka') {
      var vad = g.enhet === REGLER_ALLA_LAMPOR_ ? 'alla lampor' : reglerArGrupp_(g.enhet) ? (reglerGrupp_(g.enhet) || { namn: 'gruppen' }).namn : (enheter[g.enhet] || {}).name;
      if (test) { // Testa: tre snabba blinkningar, sedan tänt
        var lampor = reglerBlinkLampor_({ gor: [g] }, enheter);
        for (var i = 0; i < 6; i++) {
          lampor.forEach(function (l) { nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: i % 2 === 1 }] }); });
          Utilities.sleep(300);
        }
        CacheService.getScriptCache().remove('nedis:devices');
        ut.push('blinkade ' + vad + ' (' + lampor.length + ' st) tre gånger');
      } else ut.push('blinkar ' + vad);
      return;
    }
    var d = enheter[g.enhet];
    if (!d) { ut.push('enheten finns inte längre'); return; }
    var pa = (g.till === 'pa') !== !!tvartom;
    var s = reglerPa_(d);
    if (!s) { ut.push(d.name + ' kan inte slås av/på'); return; }
    if (!d.online) { ut.push(d.name + ' är offline'); return; }
    if (s.pa === pa) { ut.push(d.name + ' redan ' + (pa ? 'på' : 'av')); return; }
    if (!pa && reglerArUttag_(d) && !g.tillatAv) { ut.push(d.name + ' får inte stängas av av regeln'); return; }
    nedisSet_({ id: d.id, commands: [{ code: s.kod, value: pa }], confirm: !pa && g.tillatAv === true });
    s.pa = pa; d.status[s.kod] = pa;
    ut.push((pa ? 'slog på ' : 'stängde av ') + d.name);
  });
  return ut;
}

/** GÖR-listan med "alla lampor" utbytt mot varje styrbar lampa (blinka behålls som en rad för loggen). */
function reglerMal_(r, enheter) {
  var ut = [];
  var sedda = {};
  r.gor.forEach(function (g) {
    if (g.till === 'blinka') { ut.push(g); return; }
    var lista = g.enhet === REGLER_ALLA_LAMPOR_ ? reglerLampor_(enheter)
      : reglerArGrupp_(g.enhet) ? reglerMedlemmar_(g.enhet, enheter).filter(function (d) { return d.controllable && reglerPa_(d); })
      : null;
    if (!lista) { ut.push(g); return; }
    lista.forEach(function (d) {
      if (sedda[d.id]) return;
      sedda[d.id] = 1;
      var m = { enhet: d.id, till: g.till };
      if (g.tillatAv) m.tillatAv = true;
      ut.push(m);
    });
  });
  return ut;
}

/** Styrbara lampor (ikryssade, lampkategori, med av/på) online. */
function reglerLampor_(enheter) {
  return Object.keys(enheter).map(function (k) { return enheter[k]; }).filter(function (d) {
    return d.controllable && d.online && NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1 && reglerPa_(d);
  });
}

/** Lamporna som en blinkande regel ska blinka. Samma kontroller som nedisSet_ (ikryssad + lampkategori). */
function reglerBlinkLampor_(r, enheter) {
  var ids = {}, ut = [];
  r.gor.forEach(function (g) {
    if (g.till !== 'blinka') return;
    var lista = g.enhet === REGLER_ALLA_LAMPOR_ ? reglerLampor_(enheter)
      : reglerArGrupp_(g.enhet) ? reglerMedlemmar_(g.enhet, enheter) : [enheter[g.enhet]];
    lista.forEach(function (d) {
      if (!d || ids[d.id] || !d.controllable || !d.online || NEDIS_LAMP_CATEGORIES_.indexOf(d.category) === -1) return;
      var s = reglerPa_(d);
      if (!s) return;
      ids[d.id] = 1;
      ut.push({ id: d.id, name: d.name, kod: s.kod });
    });
  });
  return ut;
}

/**
 * Blinkar lamporna av/på så snabbt Tuya hinner (ett kommando per lampa och växling), i högst
 * REGLER_BLINK_KORNING_MS_. Kollar larmet var 20:e sekund och slutar direkt när det upphört.
 * Nästa körning (en minut senare) fortsätter om larmet pågår. Lamporna lämnas alltid tända.
 */
function reglerBlinka_(regler, ctx) {
  var slut = Date.now() + REGLER_BLINK_KORNING_MS_, kollad = Date.now(), pa = false;
  var lampor = {};
  regler.forEach(function (r) { reglerBlinkLampor_(r, ctx.enheter).forEach(function (l) { lampor[l.id] = l; }); });
  var lista = Object.keys(lampor).map(function (k) { return lampor[k]; });
  if (!lista.length) return;
  var skicka = function (l, v) {
    try { nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: v }] }); } catch (e) { /* nästa växling försöker igen */ }
  };
  while (Date.now() < slut) {
    lista.forEach(function (l) { skicka(l, pa); });
    pa = !pa;
    Utilities.sleep(300);
    if (Date.now() - kollad > 20000) {
      kollad = Date.now();
      CacheService.getScriptCache().remove('nedis:devices');
      var e = {};
      nedisDevices_().forEach(function (d) { e[d.id] = d; });
      var pagar = regler.some(function (r) { return reglerNarSant_(r.nar, { enheter: e }) === true; });
      if (!pagar) break; // nästa körning ser att larmet upphört och loggar det
    }
  }
  lista.forEach(function (l) { skicka(l, true); });
  CacheService.getScriptCache().remove('nedis:devices');
}

/** När blinkandet slutar: alla regelns lampor tänds. */
function reglerBlinkSlut_(r, enheter) {
  if (!enheter) { enheter = {}; nedisDevices_().forEach(function (d) { enheter[d.id] = d; }); }
  reglerBlinkLampor_(r, enheter).forEach(function (l) {
    nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: true }] });
  });
  CacheService.getScriptCache().remove('nedis:devices');
}

function reglerNarText_(r, ctx) {
  var n = r.nar, d = ctx.enheter && n.enhet ? ctx.enheter[n.enhet] : null, namn = d ? d.name : 'enheten';
  if (reglerArGrupp_(n.enhet)) namn = (reglerGrupp_(n.enhet) || { namn: 'gruppen' }).namn;
  if (n.typ === 'pa') return namn + ' slogs på' + (n.min ? ' (' + n.min + ' min)' : '');
  if (n.typ === 'av') return namn + ' stängdes av' + (n.min ? ' (' + n.min + ' min)' : '');
  if (n.typ === 'effekt_over') return namn + ' drar över ' + n.w + ' W' + (n.min ? ' i ' + n.min + ' min' : '');
  if (n.typ === 'effekt_under') return namn + ' drar under ' + n.w + ' W' + (n.min ? ' i ' + n.min + ' min' : '');
  if (n.typ === 'brand') return (n.enhet ? namn : 'en brandvarnare') + ' larmar';
  if (n.typ === 'pris_under') return 'elpriset under ' + n.ore + ' öre';
  if (n.typ === 'pris_over') return 'elpriset över ' + n.ore + ' öre';
  return 'klockan ' + n.tid;
}

/* ---------- Varför står regeln still? (Niklas 2026-12-20) ----------
 * "Stereon ska starta när TV:n startar, om inte elpriset är för högt": när TV:n är på men elpriset för högt
 * ska Smart hem visa på stereon att den hålls av och varför. Räknas fram vid läsning (ingen lagring):
 * aktiva regler vars utlösare är sann just nu men där ett OM-villkor stoppar, och målenheten inte redan
 * är i rätt läge. Klockslag räknas bara 30 min efter tiden. Blinkregler visas inte.
 * Returnerar { enhetsId: [{ regel, text }] }.
 */
function reglerStopp_(lista) {
  var regler = reglerLas_().filter(function (r) { return r.aktiv; });
  if (!regler.length || !lista || !lista.length) return {};
  var enheter = {};
  lista.forEach(function (d) { enheter[d.id] = d; });
  var ctx = { pris: reglerPrisNu_(), minut: reglerMinut_(new Date()), enheter: enheter };
  var ut = {};
  regler.forEach(function (r) {
    if (r.gor.some(function (g) { return g.till === 'blinka'; })) return;
    if (r.nar.typ === 'klockan') {
      var efter = ctx.minut - reglerTidTal_(r.nar.tid);
      if (efter < 0 || efter > 30) return;
    }
    if (reglerNarSant_(r.nar, ctx) !== true) return;
    var stopp = r.om.filter(function (o) { return !reglerOmSant_([o], ctx); }).map(function (o) { return reglerOmVarfor_(o, ctx); });
    if (!stopp.length) return;
    reglerMal_(r, enheter).forEach(function (g) {
      var d = enheter[g.enhet], s = d && reglerPa_(d);
      if (!s || s.pa === (g.till === 'pa')) return;
      (ut[d.id] = ut[d.id] || []).push({
        regel: r.namn,
        text: (g.till === 'pa' ? 'Startas inte: ' : 'Stängs inte av: ') + stopp.join(', ')
      });
    });
  });
  return ut;
}

/** Kort text om varför ett OM-villkor inte stämmer nu. */
function reglerOmVarfor_(o, ctx) {
  var ore = ctx.pris == null ? null : Math.round(ctx.pris * 100);
  if (o.typ === 'pris_under') return ore == null ? 'elpriset okänt' : 'elpriset för högt (' + ore + ' öre, gräns ' + o.ore + ')';
  if (o.typ === 'pris_over') return ore == null ? 'elpriset okänt' : 'elpriset för lågt (' + ore + ' öre, gräns ' + o.ore + ')';
  if (o.typ === 'tid_mellan') return 'bara ' + o.fran + '–' + o.till;
  if (o.typ === 'dagar') return 'bara ' + reglerDagText_(o.dagar);
  if (/^effekt_/.test(o.typ)) {
    var en = reglerArGrupp_(o.enhet) ? (reglerGrupp_(o.enhet) || { namn: 'gruppen' }).namn : ((ctx.enheter && ctx.enheter[o.enhet]) || { name: 'enheten' }).name;
    return en + (o.typ === 'effekt_over' ? ' drar inte över ' : ' drar inte under ') + o.w + ' W';
  }
  if (reglerArGrupp_(o.enhet)) {
    var gn = (reglerGrupp_(o.enhet) || { namn: 'gruppen' }).namn;
    return o.typ === 'enhet_pa' ? 'allt i ' + gn + ' är av' : 'något i ' + gn + ' är på';
  }
  var d = ctx.enheter && ctx.enheter[o.enhet], namn = d ? d.name : 'en enhet';
  return namn + (o.typ === 'enhet_pa' ? ' är av' : ' är på');
}

/** Lägger till d.automation (lista med texter) på enheterna. Fel här får aldrig stoppa enhetslistan. */
function reglerMarkera_(lista) {
  try {
    var st = reglerStopp_(lista);
    lista.forEach(function (d) { if (st[d.id]) d.automation = st[d.id]; else delete d.automation; });
  } catch (e) { console.warn('reglerMarkera_: ' + e.message); }
  return lista;
}

// ===== Recept.js =====
/**
 * Recept (Niklas 2026-12-18): GK Launchers receptwidget söker bland sparade recept och sparar nya från en länk.
 * Recepten ligger i arket "Recept" i hubbens Drive-mapp (id i Script Property RECEPT_ARK), en rad per recept.
 *
 * Launchern når det här med FEED_KEY via action "recept" (Main.js). Det enda som skrivs är rader i just det arket.
 * När ett recept sparas från en länk hämtar hubben sidan (bara https, högst 3 MB) och läser receptets
 * strukturerade data (schema.org Recipe i JSON-LD), som ICA, Köket, Arla, Coop m.fl. har. Inget annat från
 * sidan sparas, och sidans innehåll loggas aldrig.
 *
 * Kolumner: ID, NAMN, URL, BILD, MINUTER, PORTIONER, INGREDIENSER (JSON-lista), STEG (JSON-lista),
 * TAGGAR, KÄLLA, SPARAD, FAVORIT, KATEGORI.
 *
 * Sök på ingredienser (Niklas 2026-12-19): op "sok" söker på ICA, Arla, Köket, 56kilo, Tasteline och Zeta med det man har hemma, läser
 * träffarnas receptdata och returnerar dem sorterade efter hur många av ingredienserna som finns med.
 * Inget sparas förrän man trycker Spara (op "spara" med länken). Kategori gissas från receptets
 * recipeCategory (annars namnet) och kan ändras i kortet (op "kategori").
 */
var RECEPT_ARK_NAMN_ = 'Recept';
var RECEPT_KOLUMNER_ = ['ID', 'NAMN', 'URL', 'BILD', 'MINUTER', 'PORTIONER', 'INGREDIENSER', 'STEG', 'TAGGAR', 'KÄLLA', 'SPARAD', 'FAVORIT', 'KATEGORI'];
var RECEPT_KATEGORIER_ = ['Middag', 'Soppa', 'Sallad', 'Förrätt & smårätt', 'Frukost', 'Bakning', 'Efterrätt', 'Sås & tillbehör', 'Dryck', 'Övrigt'];
var RECEPT_UA_ = { 'User-Agent': 'Mozilla/5.0 (Savidden Hub receptläsare)' };
var RECEPT_MAX_ = 1000;

function receptArkId_() {
  var id = prop_('RECEPT_ARK');
  if (id) {
    try { if (!DriveApp.getFileById(id).isTrashed()) return id; } catch (e) { /* borttaget: leta igen */ }
  }
  id = '';
  var it = DriveApp.getFilesByName(RECEPT_ARK_NAMN_);
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { id = f.getId(); break; }
  }
  if (!id) {
    id = SpreadsheetApp.create(RECEPT_ARK_NAMN_).getId();
    var mapp = prop_('DRIVE_FOLDER_ID');
    if (mapp) { try { DriveApp.getFileById(id).moveTo(DriveApp.getFolderById(mapp)); } catch (e) { /* ligger kvar i Min enhet */ } }
  }
  PropertiesService.getScriptProperties().setProperty('RECEPT_ARK', id);
  return id;
}

function receptBlad_() {
  var sh = SpreadsheetApp.openById(receptArkId_()).getSheets()[0];
  if (String(sh.getRange(1, 1).getValue()) !== 'ID') {
    sh.getRange(1, 1, 1, RECEPT_KOLUMNER_.length).setValues([RECEPT_KOLUMNER_]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), RECEPT_KOLUMNER_.length).setNumberFormat('@');
  } else if (String(sh.getRange(1, 13).getValue()) !== 'KATEGORI') {
    if (sh.getMaxColumns() < 13) sh.insertColumnsAfter(sh.getMaxColumns(), 13 - sh.getMaxColumns());
    sh.getRange(1, 13).setValue('KATEGORI').setFontWeight('bold');
    sh.getRange(1, 13, sh.getMaxRows(), 1).setNumberFormat('@');
  }
  return sh;
}

/** Text till en cell: en rad, begränsad längd, och aldrig en formel. */
function receptText_(v, max) {
  var s = String(v == null ? '' : v).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function receptLista_(v, maxN, maxLen) {
  return (Array.isArray(v) ? v : []).map(function (x) { return receptText_(x, maxLen); }).filter(String).slice(0, maxN);
}

/** ISO 8601-tid (PT1H30M) till minuter. */
function receptMinuter_(iso) {
  var m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(String(iso || ''));
  if (!m) return '';
  var min = (Number(m[1] || 0) * 1440) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
  return min > 0 && min < 10000 ? String(min) : '';
}

function receptRad_(r) {
  return {
    id: String(r[0]), namn: String(r[1]), url: String(r[2]), bild: String(r[3]),
    minuter: Number(r[4]) || null, portioner: String(r[5]),
    ingredienser: receptParse_(r[6]), steg: receptParse_(r[7]),
    taggar: String(r[8]), kalla: String(r[9]), sparad: String(r[10]), favorit: String(r[11]) === '1',
    kategori: RECEPT_KATEGORIER_.indexOf(String(r[12] || '')) >= 0 ? String(r[12]) : receptKategori_(r[8], r[1]),
  };
}

/** Gissar kategori: först receptets egna kategorier/taggar, sedan namnet. */
function receptKategori_(kategorier, namn) {
  var regler = [
    ['Bakning', /bakning|bakverk|kakor|småkak|mjuka kakor|bröd|bullar|\bbulle|tårta|tårtor|muffins|cupcakes|cookies|scones|fika|kladdkaka|sockerkaka/],
    ['Efterrätt', /efterrätt|dessert|glass|sorbet|mousse|pannacotta|crumble|smulpaj/],
    ['Frukost', /frukost|brunch|gröt|overnight oats/],
    ['Dryck', /dryck|drink|smoothie|cocktail|glögg|saft|lemonad|mocktail/],
    ['Soppa', /soppa|soppor/],
    ['Sallad', /sallad/],
    ['Förrätt & smårätt', /förrätt|smårätt|tilltugg|plockmat|snacks|mellanmål|tapas|dipp|bites/],
    ['Sås & tillbehör', /^sås|\bsåser|tillbehör|dressing|marinad|pesto|röra/],
    ['Middag', /huvudrätt|middag|varmrätt|lunch|vardagsmat|gryta|pasta|wok|paj|lasagne|gratäng|biff|burgare|tacos|curry|risotto/],
  ];
  function test(s, utanSas) {
    s = String(s || '').toLowerCase();
    for (var i = 0; i < regler.length; i++) {
      if (utanSas && regler[i][0] === 'Sås & tillbehör') continue;
      if (regler[i][1].test(s)) return regler[i][0];
    }
    return '';
  }
  // Namnet "Kyckling med currysås" är ingen sås, så namnet får inte ge Sås & tillbehör.
  var n = String(namn || '').toLowerCase();
  return test(kategorier) || test(n, true) || (/sås$/.test(n) && n.indexOf(' med ') === -1 ? 'Sås & tillbehör' : '') || 'Övrigt';
}

function receptParse_(s) {
  try { var a = JSON.parse(String(s || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
}

/** Letar upp ett schema.org Recipe i sidans JSON-LD. */
function receptFranHtml_(html) {
  var re = /<script[^>]+type=["']application\/ld(?:\+|&#x2B;|&#43;)json["'][^>]*>([\s\S]*?)<\/script>/gi;
  var m;
  function hitta(o, djup) {
    if (!o || typeof o !== 'object' || djup > 6) return null;
    if (Array.isArray(o)) { for (var i = 0; i < o.length; i++) { var r = hitta(o[i], djup + 1); if (r) return r; } return null; }
    var typ = o['@type'];
    if (typ === 'Recipe' || (Array.isArray(typ) && typ.indexOf('Recipe') !== -1)) return o;
    return hitta(o['@graph'], djup + 1) || hitta(o.mainEntity, djup + 1);
  }
  while ((m = re.exec(html)) !== null) {
    try { var r = hitta(JSON.parse(m[1].trim()), 0); if (r) return r; } catch (e) { /* trasig JSON-LD: nästa */ }
  }
  return null;
}

function receptSteg_(ins) {
  var ut = [];
  (function ga(x) {
    if (!x) return;
    if (typeof x === 'string') { x.split(/\r?\n+/).forEach(function (s) { if (s.trim()) ut.push(s); }); return; }
    if (Array.isArray(x)) { x.forEach(ga); return; }
    if (x.itemListElement) { if (x.name) ut.push(String(x.name).toUpperCase()); ga(x.itemListElement); return; }
    if (x.text) ut.push(x.text);
    else if (x.name) ut.push(x.name);
  })(ins);
  return ut;
}

function receptBild_(img) {
  if (!img) return '';
  if (Array.isArray(img)) img = img[img.length > 1 ? 1 : 0];
  if (typeof img === 'object') img = img.url || img.contentUrl || '';
  img = String(img || '');
  return /^https:\/\//.test(img) ? img.slice(0, 500) : '';
}

/** Plockar ut https-länken ur en delad text. */
function receptUrl_(url) {
  var mUrl = /https:\/\/[^\s<>"']+/.exec(String(url || '').trim()); // en delad text kan innehålla mer än länken
  if (!mUrl) throw httpError_(400, 'Ange en https-länk till ett recept');
  return mUrl[0].slice(0, 500);
}

/**
 * Vissa sajter (56kilo) klistrar ihop flera ingrediensrader: "3 dl grädde2 dl creme fraiche1 pkt saffran".
 * Delar bara rader där det händer minst två gånger, så vanliga rader lämnas orörda.
 */
function receptDela_(lista) {
  if (!Array.isArray(lista)) return lista;
  var ut = [];
  lista.forEach(function (x) {
    var t = String(x == null ? '' : x);
    var skarvar = t.match(/[a-zåäöé)][0-9½¼¾]|[a-zåäö][A-ZÅÄÖ]/g) || [];
    if (skarvar.length < 2) { ut.push(x); return; }
    t.replace(/([a-zåäöé)])(?=[0-9½¼¾])|([a-zåäö])(?=[A-ZÅÄÖ])/g, '$1$2\n').split('\n').forEach(function (d) { if (d.trim()) ut.push(d.trim()); });
  });
  return ut;
}

/** Gör om sidans receptdata till ett receptobjekt, eller null om sidan saknar receptdata. */
function receptTolka_(url, html) {
  var r = receptFranHtml_(html);
  if (!r) return null;
  var yld = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
  var kat = [].concat(r.recipeCategory || []);
  var taggar = [].concat(kat, r.recipeCuisine || [], typeof r.keywords === 'string' ? r.keywords.split(',') : (r.keywords || []));
  // Tomt namn i receptdatan (56kilo har det ibland): ta sidans og:title i stället.
  var og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  var namn = receptText_(r.name, 200) || (og ? receptText_(og[1].replace(/&amp;/g, '&').replace(/&#8211;|&ndash;/g, '–').replace(/\s+[-–|]\s+56kilo.*$/i, ''), 200) : '') || 'Recept';
  return {
    namn: namn,
    url: url,
    bild: receptBild_(r.image),
    minuter: receptMinuter_(r.totalTime || r.cookTime || r.prepTime),
    portioner: receptText_(yld, 40),
    ingredienser: receptLista_(receptDela_(r.recipeIngredient || r.ingredients), 80, 200),
    steg: receptLista_(receptSteg_(r.recipeInstructions), 60, 1000),
    taggar: receptLista_(taggar, 12, 40).join(', '),
    kalla: url.replace(/^https:\/\/(www\.)?/, '').split('/')[0],
    kategori: receptKategori_(kat.join(', ') || taggar.join(', '), namn),
  };
}

/** Hämtar en receptsida och gör om den till en rad. */
function receptHamta_(url) {
  url = receptUrl_(url);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ });
  if (res.getResponseCode() !== 200) throw httpError_(502, 'Sidan svarade ' + res.getResponseCode());
  if (res.getBlob().getBytes().length > 3 * 1024 * 1024) throw httpError_(413, 'Sidan är för stor');
  var r = receptTolka_(url, res.getContentText());
  if (!r) throw httpError_(422, 'Hittade inget recept på sidan (den saknar receptdata)');
  return r;
}

/** Ett sökord ("tomater") finns i en ingrediensrad ("400 g krossade tomater") – tål enkel böjning. */
function receptHar_(rad, ord) {
  rad = String(rad).toLowerCase();
  if (rad.indexOf(ord) !== -1) return true;
  var stam = ord.replace(/(arna|erna|orna|ar|er|or|na|en|n|r)$/, '');
  return stam.length >= 4 && rad.indexOf(stam) !== -1;
}

/** Ingredienslistan från launchern: lista eller text med komma/radbrytning. */
function receptOrd_(v) {
  var a = Array.isArray(v) ? v : String(v || '').split(/[,;\n]+/);
  var ut = [];
  a.forEach(function (x) {
    var s = String(x).toLowerCase().replace(/[^a-zåäöéèüæø0-9 \-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (s && ut.indexOf(s) === -1) ut.push(s);
  });
  return ut.slice(0, 10);
}

var RECEPT_SOK_KALLOR_ = {
  ica: { namn: 'ICA', bas: 'https://www.ica.se', url: function (q) { return 'https://www.ica.se/recept/?q=' + encodeURIComponent(q).replace(/%20/g, '+'); },
    re: /href="((?:https:\/\/www\.ica\.se)?\/recept\/[a-z0-9-]+-\d+\/)"/g },
  arla: { namn: 'Arla', bas: 'https://www.arla.se', url: function (q) { return 'https://www.arla.se/recept/?search=' + encodeURIComponent(q); },
    re: /href="((?:https:\/\/www\.arla\.se)?\/recept\/[a-z0-9-]+\/)"/g, utom: /\/recept\/arla-mat-app\/$/ },
  // Källorna nedan har sök-API:er som svarar med JSON (testat 2026-12-20). lchf = lägg till "lchf" i sökordet.
  koket: { namn: 'Köket', url: function (q, lchf) { return 'https://www.koket.se/api/search?query=' + encodeURIComponent(lchf ? q + ' lchf' : q); },
    json: function (d) { return (d.items || []).filter(function (x) { return x.type === 'recipe' && /^\//.test(x.url || ''); })
      .map(function (x) { return 'https://www.koket.se' + x.url; }); } },
  s56kilo: { namn: '56kilo', url: function (q) { return 'https://www.56kilo.se/wp-json/wp/v2/search?per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).filter(function (x) { return x.subtype === 'post'; }).map(function (x) { return x.url; }); } },
  tasteline: { namn: 'Tasteline', url: function (q) { return 'https://www.tasteline.com/wp-json/wp/v2/search?per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).map(function (x) { return x.url; }).filter(function (u) { return /^https:\/\/www\.tasteline\.com\/recept\//.test(u || ''); }); } },
  zeta: { namn: 'Zeta', url: function (q) { return 'https://www.zeta.nu/wp-json/wp/v2/oa_recipe?_fields=link&per_page=12&search=' + encodeURIComponent(q); },
    json: function (d) { return (Array.isArray(d) ? d : []).map(function (x) { return x.link; }); } },
};
var RECEPT_STD_KALLOR_ = ['ica', 'arla', 'koket', 's56kilo', 'tasteline', 'zeta'];

/**
 * LCHF (Niklas 2026-12-20): recept med pasta, ris, potatis, bröd, socker, mjöl m.m. sorteras bort när LCHF är ikryssat.
 * Kollar varje ord, så sammansättningar som "carnaroliris" och "vetemjöl" fångas. Undantag: blomkålsris,
 * mandelmjöl, currypasta och liknande.
 */
var RECEPT_KH_HELT_ = /^(ris|risoni|risotto|nudl\w*|gnocchi|couscous|bulgur|matvete|tortilla\w*|baguette\w*|panko|havregryn|potatis\w*|majsstärkelse|spaghetti|tagliatelle|penne|fusilli|makaron\w*|lasagne\w*|pasta\w*|bröd\w*|sirap|honung)$/;
var RECEPT_KH_SLUT_ = /(ris|pasta|bröd|mjöl|socker|potatis|nudlar|spaghetti|makaroner|tortillas?)$/;
var RECEPT_KH_UTOM_ = /^((blomkåls|broccoli)ris|(mandel|kokos|fiber|lupin|psyllium|sesam|chia)mjöl|(curry|chili|miso|tomat|anjovis|tryffel|wasabi|harissa|vitlöks|ingefärs|räk|krydd|oliv|sesam|jordnöts|mandel|sardell)pasta|pris|kris|paris|sockerfri)$/;
function receptKolhydrater_(rad) {
  var ord = String(rad).toLowerCase().split(/[^a-zåäöéüè]+/);
  for (var i = 0; i < ord.length; i++) {
    var w = ord[i];
    if (w.length < 3 || RECEPT_KH_UTOM_.test(w)) continue;
    if (RECEPT_KH_HELT_.test(w) || RECEPT_KH_SLUT_.test(w)) return w;
  }
  return '';
}

/** Söker på receptsajterna, returnerar sökträffarnas länkar per källa (i sidornas ordning). */
function receptSokLankar_(kallor, q, max, fel, lchf) {
  var svar = UrlFetchApp.fetchAll(kallor.map(function (k) {
    return { url: RECEPT_SOK_KALLOR_[k].url(q, lchf), muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ };
  }));
  var ut = {};
  svar.forEach(function (res, i) {
    var k = kallor[i], kd = RECEPT_SOK_KALLOR_[k];
    ut[k] = [];
    if (res.getResponseCode() !== 200) { fel.push(kd.namn + ' svarade ' + res.getResponseCode()); return; }
    if (kd.json) {
      var lista = [];
      try { lista = kd.json(JSON.parse(res.getContentText())); } catch (e) { fel.push(kd.namn + ' gav ett oväntat svar'); }
      lista.forEach(function (u) { if (/^https:\/\//.test(u || '') && ut[k].length < max && ut[k].indexOf(u) === -1) ut[k].push(u); });
      return;
    }
    var html = res.getContentText(), m;
    kd.re.lastIndex = 0;
    while ((m = kd.re.exec(html)) !== null && ut[k].length < max) {
      var u = m[1].charAt(0) === '/' ? kd.bas + m[1] : m[1];
      if (kd.utom && kd.utom.test(u)) continue;
      if (ut[k].indexOf(u) === -1) ut[k].push(u);
    }
  });
  return ut;
}

/**
 * Söker recept som innehåller det man har hemma. Söker med de tre första ingredienserna och, om en källa
 * ger för få träffar, med bara den första. Läser sedan högst 12 träffar och räknar hur många av
 * ingredienserna varje recept använder.
 */
/**
 * Huvudråvaror (kött, fågel, fisk). Ett recept som kräver en huvudråvara man inte har hemma sorteras sist
 * och märks (Niklas 2026-12-19: fick kyckling- och räkrecept fast han bara valt falukorv). Rader med buljong,
 * fond, sås m.m. räknas inte ("kycklingbuljong", "fisksås").
 */
var RECEPT_RAVAROR_ = ['kyckling', 'kalkon', 'anka', 'fläsk', 'bacon', 'pancetta', 'skinka', 'korv', 'chorizo', 'salami', 'köttfärs', 'nötfärs',
  'blandfärs', 'lammfärs', 'nötkött', 'högrev', 'entrecote', 'oxfilé', 'ryggbiff', 'biff', 'lamm', 'kalv', 'älg', 'rådjur', 'hjort', 'vilt',
  'lax', 'torsk', 'sej', 'kolja', 'gös', 'abborre', 'sill', 'makrill', 'tonfisk', 'fisk', 'räk', 'scampi', 'mussl', 'kräft', 'krabb', 'hummer', 'bläckfisk'];

function receptRavaror_(rader) {
  var ut = [];
  rader.forEach(function (rad) {
    rad = String(rad).toLowerCase();
    if (/buljong|fond|tärning|sås|kryddmix/.test(rad)) return;
    RECEPT_RAVAROR_.forEach(function (p) { if (rad.indexOf(p) !== -1 && ut.indexOf(p) === -1) ut.push(p); });
  });
  return ut;
}

/** Är huvudråvaran p täckt av det man har (falukorv täcker korv, kycklingfilé täcker kyckling)? */
function receptTackt_(p, ord) {
  return ord.some(function (w) { return w.indexOf(p) !== -1 || (p.length > 4 && p.indexOf(w) !== -1); });
}

/**
 * Söker recept som innehåller det man har hemma. Valda huvudråvaror (kött/fisk) styr sökningen först,
 * oavsett i vilken ordning de klickats. Ger en källa för få träffar söks det på bara huvudråvaran.
 * Läser sedan högst 12 träffar och sorterar: inga saknade huvudråvaror först, sedan flest av ingredienserna.
 */
function receptSok_(params, sparade) {
  var ord = receptOrd_(params.ingredienser);
  if (!ord.length) throw httpError_(400, 'Skriv minst en ingrediens');
  var kallor = (Array.isArray(params.kallor) ? params.kallor : RECEPT_STD_KALLOR_).filter(function (k) { return RECEPT_SOK_KALLOR_[k]; });
  if (!kallor.length) kallor = RECEPT_STD_KALLOR_;
  var lchf = params.lchf === true || params.lchf === 1 || params.lchf === '1' || params.lchf === 'true';
  var arRavara = function (w) { return RECEPT_RAVAROR_.some(function (p) { return w.indexOf(p) !== -1; }); };
  var huvud = ord.filter(arRavara);
  var ordning = huvud.concat(ord.filter(function (w) { return !arRavara(w); }));
  var fel = [];
  var lankar = receptSokLankar_(kallor, ordning.slice(0, huvud.length ? 2 : 3).join(' '), 8, fel, lchf);
  var fa = kallor.filter(function (k) { return lankar[k].length < 4; });
  if (fa.length && ordning.length > 1) {
    var extra = receptSokLankar_(fa, ordning[0], 8, [], lchf);
    fa.forEach(function (k) { extra[k].forEach(function (u) { if (lankar[k].indexOf(u) === -1) lankar[k].push(u); }); });
  }
  // Varva källorna så att alla syns, högst 18 sidor (24 med LCHF, eftersom en del sorteras bort).
  var maxSidor = lchf ? 24 : 18, urls = [];
  for (var i = 0; urls.length < maxSidor && i < 16; i++) kallor.forEach(function (k) { if (lankar[k][i] && urls.length < maxSidor) urls.push(lankar[k][i]); });
  var sidor = urls.length ? UrlFetchApp.fetchAll(urls.map(function (u) { return { url: u, muteHttpExceptions: true, followRedirects: true, headers: RECEPT_UA_ }; })) : [];
  var traffar = [];
  sidor.forEach(function (res, i) {
    if (res.getResponseCode() !== 200 || res.getBlob().getBytes().length > 3 * 1024 * 1024) return;
    var r = receptTolka_(urls[i], res.getContentText());
    if (!r) return;
    r.matchar = ord.filter(function (w) { return r.ingredienser.some(function (rad) { return receptHar_(rad, w); }); });
    if (!r.matchar.length) return;
    if (lchf && r.ingredienser.some(receptKolhydrater_)) return;
    r.antal = ord.length;
    r.saknas = receptRavaror_(r.ingredienser).filter(function (p) { return !receptTackt_(p, ord); })
      .filter(function (p, j, a) { return !a.some(function (q) { return q !== p && q.indexOf(p) !== -1; }); }); // "korv" bort om "falukorv"
    r.saknas = r.saknas.map(function (p) { return { 'räk': 'räkor', 'mussl': 'musslor', 'kräft': 'kräftor', 'krabb': 'krabba' }[p] || p; });
    r.huvud = huvud.filter(function (w) { return r.matchar.indexOf(w) !== -1; }).length;
    r.sparad = sparade.indexOf(r.url) !== -1;
    traffar.push(r);
  });
  traffar.sort(function (a, b) {
    return ((a.saknas.length > 0) - (b.saknas.length > 0)) || (b.huvud - a.huvud) ||
      (b.matchar.length - a.matchar.length) || (a.ingredienser.length - b.ingredienser.length);
  });
  traffar.forEach(function (r) { delete r.huvud; });
  return { traffar: traffar, ingredienser: ord, fel: fel, lchf: lchf };
}

/**
 * params.op:
 *  - "lista": alla sparade recept (nyast först).
 *  - "spara": { url } eller { namn, ingredienser, steg } för ett eget recept. Samma länk två gånger = uppdateras.
 *  - "sok": { ingredienser: [..] eller "a, b, c", kallor?: ["ica","arla","koket","s56kilo","tasteline","zeta"], lchf?: true } -> { traffar: [recept + matchar, antal, saknas (huvudråvaror man inte har), sparad], ingredienser, fel }.
 *  - "kategori": { id, kategori } (en av RECEPT_KATEGORIER_)
 *  - "favorit": { id, on }
 *  - "ta_bort": { id }
 */
function feedRecept_(params) {
  params = params && typeof params === 'object' ? params : {};
  var op = String(params.op || 'lista');
  if (['lista', 'sok', 'spara', 'favorit', 'kategori', 'ta_bort'].indexOf(op) === -1) throw httpError_(400, 'Okänd receptåtgärd');
  var sh = receptBlad_();
  function alla() {
    var last = sh.getLastRow();
    return last > 1 ? sh.getRange(2, 1, last - 1, RECEPT_KOLUMNER_.length).getDisplayValues() : [];
  }
  if (op === 'lista') return { recept: alla().map(receptRad_).reverse(), kategorier: RECEPT_KATEGORIER_ };
  if (op === 'sok') return receptSok_(params, alla().map(function (x) { return String(x[2]); }));

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var rader = alla();
    var ids = rader.map(function (r) { return String(r[0]); });
    if (op === 'spara') {
      var r = params.url ? receptHamta_(params.url) : {
        namn: receptText_(params.namn, 200), url: '', bild: '', minuter: String(Number(params.minuter) || ''),
        portioner: receptText_(params.portioner, 40),
        ingredienser: receptLista_(params.ingredienser, 80, 200), steg: receptLista_(params.steg, 60, 1000),
        taggar: receptText_(params.taggar, 200), kalla: 'eget', kategori: '',
      };
      if (!r.kategori) r.kategori = receptKategori_(r.taggar, r.namn);
      if (RECEPT_KATEGORIER_.indexOf(String(params.kategori || '')) >= 0) r.kategori = String(params.kategori);
      if (!r.namn) throw httpError_(400, 'Receptet behöver ett namn');
      var i = r.url ? rader.map(function (x) { return x[2]; }).indexOf(r.url) : -1;
      if (i === -1 && rader.length >= RECEPT_MAX_) throw httpError_(413, 'Max ' + RECEPT_MAX_ + ' recept');
      var id = i >= 0 ? ids[i] : String(Date.now());
      // En kategori man själv valt i kortet behålls när samma länk sparas igen.
      var kategori = i >= 0 && RECEPT_KATEGORIER_.indexOf(String(rader[i][12] || '')) >= 0 && !params.kategori ? String(rader[i][12]) : r.kategori;
      var rad = [id, r.namn, r.url, r.bild, r.minuter, r.portioner, JSON.stringify(r.ingredienser), JSON.stringify(r.steg),
        r.taggar, r.kalla, Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd HH:mm'), i >= 0 ? rader[i][11] : '', kategori];
      sh.getRange(i >= 0 ? i + 2 : sh.getLastRow() + 1, 1, 1, rad.length).setNumberFormat('@').setValues([rad]);
      return { recept: receptRad_(rad), nytt: i < 0 };
    }
    var j = ids.indexOf(String(params.id || ''));
    if (j < 0) throw httpError_(404, 'Receptet finns inte');
    if (op === 'kategori') {
      var k = String(params.kategori || '');
      if (RECEPT_KATEGORIER_.indexOf(k) === -1) throw httpError_(400, 'Okänd kategori');
      sh.getRange(j + 2, 13).setNumberFormat('@').setValue(k);
      return { id: ids[j], kategori: k };
    }
    if (op === 'favorit') { sh.getRange(j + 2, 12).setNumberFormat('@').setValue(params.on ? '1' : ''); return { id: ids[j], favorit: !!params.on }; }
    sh.deleteRow(j + 2);
    return { id: ids[j], borttaget: true };
  } finally {
    lock.releaseLock();
  }
}

// ===== Paket.js =====
/**
 * Paketspårning (Niklas 2026-12-20): läser fraktbolagens aviseringsmejl i ägarens Gmail och plockar ut
 * paket, status, leveransdag och hämtkod. Bara läsning (gmail.readonly via Gmails REST-API).
 * Mejlens innehåll sparas aldrig; bara de utplockade fälten går till launchern (feed include "paket").
 * Spårningsnummer kan också läggas till för hand (action "paket", op "lagg") och sparas i Script Property PAKET_MANUELLA.
 * FEED_PAKET=0 stänger av allt.
 */

var PAKET_BOLAG_ = [
  { namn: 'PostNord', dom: /postnord/i, lank: 'https://tracking.postnord.com/se/?id=' },
  { namn: 'DHL', dom: /dhl/i, lank: 'https://www.dhl.com/se-sv/home/tracking.html?tracking-id=' },
  { namn: 'Budbee', dom: /budbee/i, lank: 'https://tracking.budbee.com/' },
  { namn: 'Instabox', dom: /instabox/i, lank: 'https://track.instabox.io/' },
  { namn: 'Bring', dom: /bring/i, lank: 'https://tracking.bring.se/tracking/' },
  { namn: 'DB Schenker', dom: /schenker/i, lank: 'https://www.dbschenker.com/app/tracking-public/?refNumber=' },
  { namn: 'Airmee', dom: /airmee/i, lank: 'https://tracking.airmee.com/' },
  { namn: 'Early Bird', dom: /earlybird|early bird/i, lank: '' },
  { namn: 'UPS', dom: /ups\.com/i, lank: 'https://www.ups.com/track?loc=sv_SE&tracknum=' },
  { namn: 'GLS', dom: /gls/i, lank: 'https://gls-group.com/SE/sv/spara-paket?match=' },
  { namn: 'FedEx', dom: /fedex/i, lank: 'https://www.fedex.com/fedextrack/?trknbr=' }
];

var PAKET_AVS_ = '{from:postnord from:dhl from:budbee from:instabox from:bring from:schenker from:airmee from:earlybird from:ups from:gls from:fedex}';

/**
 * Hur långt bak mejlen läses (Niklas 2026-12-20: inte gamla paket som redan är klara). Script Property PAKET_FRAN:
 * "t:<ms>" = från en fast tidpunkt (Från idag i plattans inställningar), "d:<n>" = senaste n dagarna. Förval 21 dagar.
 */
function paketFran_() {
  var v = prop_('PAKET_FRAN') || 'd:21';
  var m = /^t:(\d+)$/.exec(v);
  if (m) return { ms: Number(m[1]), q: 'after:' + Math.floor(Number(m[1]) / 1000), v: v };
  var d = Math.max(1, Math.min(60, Number((/^d:(\d+)$/.exec(v) || [])[1]) || 21));
  return { ms: Date.now() - d * 86400000, q: 'newer_than:' + d + 'd', v: 'd:' + d };
}

/** Statusord, starkast först. Ordningen avgör vilken status ett mejl får. */
var PAKET_STATUS_ = [
  ['levererad', /(har levererats|är levererat|levererades|paketet är levererat|delivered)/i],
  ['hamta', /(kan hämtas|redo att hämtas|finns att hämta|hämta ditt paket|har kommit till|ombud|utlämningsställe|paketbox|ready for (pick ?up|collection))/i],
  ['idag', /(ute för leverans|levereras idag|kommer idag|levereras i dag|out for delivery|på väg till dig idag)/i],
  ['pavag', /(på väg|har skickats|skickat|är skickat|on its way|shipped|in transit|i transit|har tagits emot|förväntas)/i]
];

var PAKET_ORDNING_ = { idag: 0, hamta: 1, pavag: 2, info: 3, levererad: 4 };

function paketPa_() { return (prop_('FEED_PAKET') || '1') === '1'; }

function paketGmail_(path) {
  var res = UrlFetchApp.fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw httpError_(502, 'Gmail svarar ' + res.getResponseCode());
  return JSON.parse(res.getContentText('UTF-8'));
}

function paketB64_(s) {
  try { return Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString('UTF-8'); } catch (e) { return ''; }
}

/** Textdelen av ett mejl (text/plain om den finns, annars HTML utan taggar). */
function paketText_(payload) {
  var plain = '', html = '';
  (function gaa(p) {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body && p.body.data && !plain) plain = paketB64_(p.body.data);
    else if (p.mimeType === 'text/html' && p.body && p.body.data && !html) html = paketB64_(p.body.data);
    (p.parts || []).forEach(gaa);
  })(payload);
  var t = plain || html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return t.replace(/\s+/g, ' ').slice(0, 20000);
}

function paketNummer_(text) {
  var m = text.match(/(?:spårningsnummer|kollinummer|kolli-id|sändningsnummer|sändnings-id|försändelse-id|paketnummer|tracking (?:number|id)|kollinr)\s*[:#]?\s*([A-Z0-9]{8,30})/i)
    || text.match(/\b([A-Z]{2}\d{9}SE)\b/)
    || text.match(/\b(00\d{16,18})\b/)
    || text.match(/\b(JVGL\d{8,})\b/i)
    || text.match(/\b(1Z[0-9A-Z]{16})\b/);
  return m ? m[1].toUpperCase() : '';
}

function paketTolka_(msg) {
  var h = {};
  (msg.payload && msg.payload.headers || []).forEach(function (x) { h[x.name.toLowerCase()] = x.value; });
  var fran = h.from || '';
  var bolag = PAKET_BOLAG_.filter(function (b) { return b.dom.test(fran); })[0];
  if (!bolag) return null;
  var amne = h.subject || '';
  var text = amne + ' ' + paketText_(msg.payload);
  var status = 'info';
  for (var i = 0; i < PAKET_STATUS_.length; i++) if (PAKET_STATUS_[i][1].test(text)) { status = PAKET_STATUS_[i][0]; break; }
  var handlare = (amne.match(/(?:från|from)\s+([A-Za-zÅÄÖåäö0-9&.' -]{2,40}?)(?:\s+(?:är|har|kommer|is|has)\b|[,.!:]|$)/i) || [])[1] || '';
  var datum = (text.match(/(?:beräknad leverans|leveransdag|levereras|beräknas levereras|leverans)\s*(?:den|:)?\s*((?:mån|tis|ons|tors|fre|lör|sön)\w*\s+)?(\d{1,2}\s+(?:jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)\w*|\d{4}-\d{2}-\d{2})/i) || [])[0] || '';
  var kod = (text.match(/(?:upphämtningskod|hämtkod|hämtningskod|upplåsningskod|kod för att öppna|pickup code|pin-kod)\s*[:]?\s*(\d{4,8})/i) || [])[1] || '';
  var nr = paketNummer_(text);
  return {
    id: nr || msg.threadId,
    nr: nr,
    bolag: bolag.namn,
    lank: nr && bolag.lank ? bolag.lank + encodeURIComponent(nr) : '',
    handlare: handlare.trim(),
    status: status,
    datum: datum.replace(/\s+/g, ' ').trim().slice(0, 40),
    kod: kod,
    rubrik: amne.slice(0, 80),
    tid: Number(msg.internalDate) || 0,
    kalla: 'mejl'
  };
}

/** Paket ur mejlen (cache 15 min). Senaste mejlet per paket ger statusen; tidigare mejl fyller i saknade fält. */
function paketFranMejl_() {
  var fran = paketFran_();
  return cached_('paket:mejl3:' + fran.v, 900, function () {
    var lista = paketGmail_('messages?maxResults=40&q=' + encodeURIComponent(fran.q + ' ' + PAKET_AVS_)).messages || [];
    var per = {};
    lista.forEach(function (m) {
      var p;
      // Ett mejl ändras aldrig: tolkningen cachas per meddelande-id i 6 h, så bara nya mejl hämtas
      // i sin helhet (förut upp till 40 Gmail-anrop var 15:e minut).
      var ck = 'paket:m1:' + m.id, cache = CacheService.getScriptCache(), hit = cache.get(ck);
      if (hit) { p = JSON.parse(hit); }
      else {
        try { p = paketTolka_(paketGmail_('messages/' + m.id + '?format=full')); } catch (e) { p = undefined; }
        if (p !== undefined) { try { cache.put(ck, JSON.stringify(p), 21600); } catch (e) { /* för stor */ } }
        else p = null;
      }
      if (!p) return;
      var g = per[p.id];
      if (!g) { per[p.id] = p; return; }
      var ny = p.tid > g.tid ? p : g, gam = p.tid > g.tid ? g : p;
      ['nr', 'lank', 'handlare', 'datum', 'kod'].forEach(function (k) { if (!ny[k]) ny[k] = gam[k]; });
      per[p.id] = ny;
    });
    return Object.keys(per).map(function (k) { return per[k]; });
  });
}

function paketManuella_() {
  try { return JSON.parse(prop_('PAKET_MANUELLA') || '[]'); } catch (e) { return []; }
}

function paketDolda_() {
  try { return JSON.parse(prop_('PAKET_DOLDA') || '[]'); } catch (e) { return []; }
}

/** Feedblocket "paket": allt som är på väg, och levererade de senaste två dygnen. */
function feedPaket_() {
  if (!paketPa_()) return null;
  var dolda = paketDolda_();
  var mejl = [];
  var fel = null;
  try { mejl = paketFranMejl_(); } catch (e) { fel = String(e.message || e).slice(0, 120); }
  var perNr = {};
  mejl.forEach(function (p) { if (p.nr) perNr[p.nr] = p; });
  var manuella = paketManuella_().map(function (m) {
    var traff = perNr[m.nr];
    if (traff) { traff.namn = m.namn; traff.manuell = true; return null; }
    var bolag = PAKET_BOLAG_.filter(function (b) { return b.namn === m.bolag; })[0];
    return {
      id: m.nr, nr: m.nr, namn: m.namn || '', bolag: m.bolag || '', status: 'info', datum: '', kod: '', rubrik: '',
      lank: bolag && bolag.lank ? bolag.lank + encodeURIComponent(m.nr) : 'https://parcelsapp.com/sv/tracking/' + encodeURIComponent(m.nr),
      tid: m.tid || 0, kalla: 'manuell', manuell: true
    };
  }).filter(Boolean);
  var gransTid = Date.now() - 2 * 86400000;
  var alla = mejl.concat(manuella).filter(function (p) {
    return dolda.indexOf(p.id) < 0 && !(p.status === 'levererad' && p.tid < gransTid);
  });
  alla.sort(function (a, b) { return (PAKET_ORDNING_[a.status] - PAKET_ORDNING_[b.status]) || (b.tid - a.tid); });
  return { lista: alla.slice(0, 30), fel: fel, fran: paketFran_().v };
}

/** Launcherns action "paket": lägg till/ta bort spårningsnummer för hand, dölj ett paket. */
function feedPaketAndra_(params) {
  if (!paketPa_()) throw httpError_(403, 'Paketspårningen är avstängd (FEED_PAKET)');
  params = params || {};
  var op = String(params.op || '');
  var props = PropertiesService.getScriptProperties();
  var nr = String(params.nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
  if (op === 'lagg') {
    if (nr.length < 6) throw httpError_(400, 'Ogiltigt spårningsnummer');
    var l = paketManuella_().filter(function (m) { return m.nr !== nr; });
    l.unshift({ nr: nr, namn: String(params.namn || '').slice(0, 40), bolag: String(params.bolag || '').slice(0, 20), tid: Date.now() });
    props.setProperty('PAKET_MANUELLA', JSON.stringify(l.slice(0, 30)));
  } else if (op === 'tabort') {
    props.setProperty('PAKET_MANUELLA', JSON.stringify(paketManuella_().filter(function (m) { return m.nr !== nr; })));
  } else if (op === 'fran') {
    // "idag" = från och med nu, annars antal dagar bakåt (1–60).
    var dagar = String(params.fran || '');
    props.setProperty('PAKET_FRAN', dagar === 'idag' ? 't:' + Date.now() : 'd:' + Math.max(1, Math.min(60, Number(dagar) || 21)));
  } else if (op === 'dolj') {
    var id = String(params.id || '').slice(0, 60);
    var d = paketDolda_().filter(function (x) { return x !== id; });
    d.unshift(id);
    props.setProperty('PAKET_DOLDA', JSON.stringify(d.slice(0, 100)));
  } else {
    throw httpError_(400, 'Okänd åtgärd');
  }
  return feedPaket_();
}

/** Kör en gång från skripteditorn efter uppdateringen, så att Google frågar om läsrätten till Gmail. */
function paketGodkannGmail() {
  var r = paketGmail_('profile');
  Logger.log('Gmail ok: ' + (r.messagesTotal || 0) + ' mejl');
}

// ===== Ronnyappar.js =====
/**
 * Appar på enheterna (Niklas 2026-12-26). På Ronnys platta: Fjärrhjälp håller reda på vilka appar som är installerade och hubben säger till när en ny
 * dyker upp eller en gammal får en känslig rätt. Bara namn, datum, varifrån appen kom och vilka rätter den har, aldrig vad som görs i den.
 *
 * Våra egna enheter har samma lista, så att appar går att ta bort på håll. Där märks nya appar bara om det är valt för enheten (vakta), men
 * alltid i ett annat konto på enheten (Jessis). Ett sådant konto har en egen lista med nyckeln "<enhet>.<konto>". Appen skickar listan när den skiljer sig från den hubben har. Första listan räknas som känd.
 * Listan ligger i data/ronny-appar.json i Drive: { enhet: { d, tid, appar: [{ p, n, t, v, r }], ok: { paket: rätter }, borta: [{ p, n, v, tid }] } }.
 * Script Property APPAR_LAGE: { enhet: { d, nya } }, så att varken appens frågor eller launcherns feed behöver läsa filen.
 */
var APPAR_FIL_ = 'ronny-appar.json', APPAR_MAX_ = 400, APPAR_RATT_ = ['over', 'admin', 'tillg', 'notis', 'inst'];
var APPAR_VARA_ = ['se.ronnyhub.launcher', 'se.grutek.launcher', 'se.grutek.hjalp'];

function apparLage_() { return hjalpLas_('APPAR_LAGE', {}); }
function apparVakta_(nyckel) {
  var d = String(nyckel).split('.'), e = hjalpLas_('HJALP_ENHETER', {})[d[0]] || {};
  if (d[1]) return e.grupp !== 'ovriga';   // andra konton på någon annans telefon rör inte oss
  return e.vakta === undefined ? e.grupp === 'ronny' : e.vakta;
}
function apparNya_() { var l = apparLage_(); return Object.keys(l).reduce(function (s, id) { return s + (l[id].nya && apparVakta_(id) ? l[id].nya : 0); }, 0); }

function apparFil_() { var it = dataFolder_('').getFilesByName(APPAR_FIL_); return it.hasNext() ? it.next() : null; }
function apparLas_() { return driveJson_(apparFil_()); }
function apparAndra_(id, fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = apparLas_(), e = alla[id] || null, lage = apparLage_(), godkanda = hjalpLas_('HJALP_ENHETER', {});
    alla[id] = e = fn(e);
    // En enhet som kopplats från ska inte fortsätta varna
    Object.keys(alla).forEach(function (k) { if (!godkanda[k.split('.')[0]]) { delete alla[k]; delete lage[k]; } });
    lage[id] = { d: e.d, nya: e.appar.filter(function (a) { return apparNy_(e, a); }).length };
    var text = JSON.stringify(alla), f = apparFil_();
    if (f) f.setContent(text); else dataFolder_('').createFile(APPAR_FIL_, text, 'application/json');
    PropertiesService.getScriptProperties().setProperty('APPAR_LAGE', JSON.stringify(lage));
    return e;
  } finally { lock.releaseLock(); }
}

/** Ny: inte godkänd, eller har fått en rätt som den inte hade när den godkändes. */
function apparNy_(e, a) {
  if (APPAR_VARA_.indexOf(a.p) >= 0) return false;
  var ok = e.ok[a.p];
  return !ok || a.r.some(function (r) { return ok.indexOf(r) < 0; });
}

/** Till appen (fjarrhjalp_): avtrycket av listan som hubben har. */
function apparHar_(id, lage) { return (lage[id] || {}).d || ''; }
function apparHarAndra_(id, lage) {
  var ut = {};
  Object.keys(lage).forEach(function (k) { if (k.indexOf(id + '.') === 0) ut[k.split('.')[1]] = lage[k].d; });
  return ut;
}
/** Listorna från enhetens andra konton. */
function apparTaAndra_(id, listor) {
  if (Array.isArray(listor)) listor.slice(0, 4).forEach(function (x) {
    var k = Number(x && x.konto);
    if (k > 0 && k < 1000 && k % 1 === 0) apparTa_(id + '.' + k, x);
  });
}

/** Listan från appen. */
function apparTa_(id, x) {
  var d = String(x.d || ''), sett = {};
  if (!/^[0-9a-f]{16}$/.test(d) || !Array.isArray(x.appar) || x.appar.length > APPAR_MAX_) return;
  var appar = x.appar.map(function (a) {
    return { p: String(a.p || ''), n: hjalpText_(a.n, 60), t: Number(a.t) || 0, v: hjalpText_(a.v, 80), r: APPAR_RATT_.filter(function (r) { return (a.r || []).indexOf(r) >= 0; }) };
  }).filter(function (a) { return /^[A-Za-z][\w.]{2,150}$/.test(a.p) && !sett[a.p] && (sett[a.p] = true); });
  var fore = 0, vakta = apparVakta_(id), e = apparAndra_(id, function (g) {
    var ny = { d: d, tid: Date.now(), appar: appar, ok: {}, borta: [] };
    if (x.namn) ny.namn = hjalpText_(x.namn, 40);
    if (!g || !vakta) appar.forEach(function (a) { ny.ok[a.p] = a.r; });
    if (!g) return ny;
    fore = g.appar.filter(function (a) { return apparNy_(g, a); }).length;
    // En borttagen app som kommer tillbaka ska varna igen
    if (vakta) appar.forEach(function (a) { if (g.ok[a.p]) ny.ok[a.p] = g.ok[a.p]; });
    ny.borta = g.appar.filter(function (a) { return !sett[a.p]; }).map(function (a) { return { p: a.p, n: a.n, v: a.v, tid: Date.now() }; })
      .concat(g.borta.filter(function (b) { return !sett[b.p]; })).slice(0, 20);
    return ny;
  });
  var nya = e.appar.filter(function (a) { return apparNy_(e, a); }).length;
  if (nya > fore) logJob_('ronnyappar', 'VARNING', (nya - fore) + ' att se över på ' + id);   // namnen står bara i hubben
}

/** Till webben. */
function apparVy_(id, alla, logg) {
  var e = (alla || apparLas_())[id], vakta = apparVakta_(id), konto = Number(id.split('.')[1]) || 0;
  if (!e) return { konto: konto, tid: 0, vakta: vakta, appar: [], borta: [], logg: [] };
  return { konto: konto, namn: e.namn || '', vakta: vakta, tid: e.tid, borta: e.borta, logg: borttagVy_(id, e, logg || borttagLas_()), appar: e.appar.map(function (a) {
    return { p: a.p, n: a.n, t: a.t, v: a.v, r: a.r, ny: vakta && apparNy_(e, a), vara: APPAR_VARA_.indexOf(a.p) >= 0 };
  }).sort(function (a, b) { return b.ny - a.ny || b.t - a.t; }) };
}

function apiAppar_(gor, id, params) {
  if ((hjalpLas_('HJALP_ENHETER', {})[id] || {}).status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
  if (gor === 'apparOk') {
    var vilka = [].concat(params.paket || []).map(String);
    var nyckel = Number(params.konto) > 0 ? id + '.' + Number(params.konto) : id;
    if (!apparLas_()[nyckel]) throw httpError_(404, 'Ingen applista än');
    apparAndra_(nyckel, function (e) { e.appar.forEach(function (a) { if (vilka.indexOf(a.p) >= 0) e.ok[a.p] = a.r; }); return e; });
  }
  if (gor === 'apparVakta') {
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) { alla[id].vakta = params.pa === true; });
    // Det som redan finns när bevakningen slås på räknas som känt
    if (params.pa === true && apparLas_()[id]) apparAndra_(id, function (e) { e.appar.forEach(function (a) { e.ok[a.p] = a.r; }); return e; });
  }
  var fil = apparLas_(), logg = borttagLas_();
  return { applista: { id: id, listor: [apparVy_(id, fil, logg)].concat(Object.keys(fil).filter(function (k) { return k.indexOf(id + '.') === 0; }).sort().map(function (k) { return apparVy_(k, fil, logg); })) } };
}

/* ---------- Loggen över appar som tagits bort via Fjärrhjälp (Niklas 2026-12-27: ifall man tar bort något felaktigt) ----------
 * Skrivs innan uppdraget läggs i kön, så att inget tas bort utan att stå här, och får resultatet när enheten svarar. Raderna ligger kvar
 * även om appen installeras igen eller enheten kopplas från. data/borttagna-appar.json i Drive, nyast först:
 * { rader: [{ id, konto, enhet, p, n, v, t: när appen kom, nr: uppdraget, tid, till: uppdraget gäller till, s, klar, text }] }
 * s: '' = inget svar än, borta, redan (fanns inte), kvar (gick inte), oklart (svaret säger inget om just den appen).
 */
var BORTTAG_FIL_ = 'borttagna-appar.json', BORTTAG_MAX_ = 500;

function borttagFil_() { var it = dataFolder_('').getFilesByName(BORTTAG_FIL_); return it.hasNext() ? it.next() : null; }
function borttagLas_() { return driveJson_(borttagFil_()).rader || []; }
function borttagAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var f = borttagFil_(), rader = fn(driveJson_(f).rader || []);
    if (!rader) return;
    var text = JSON.stringify({ rader: rader.slice(0, BORTTAG_MAX_) });
    if (f) f.setContent(text); else dataFolder_('').createFile(BORTTAG_FIL_, text, 'application/json');
  } finally { lock.releaseLock(); }
}

/** Uppdraget o är på väg till enheten e. */
function borttagSkickas_(id, e, o) {
  var a = o.a || {}, konto = Number(a.konto) || 0, kanda = {}, nu = Date.now();
  ((apparLas_()[konto ? id + '.' + konto : id] || {}).appar || []).forEach(function (x) { kanda[x.p] = x; });
  var nya = (Array.isArray(a.paket) ? a.paket : []).slice(0, 50).map(String).filter(function (p) { return /^[A-Za-z][\w.]{2,150}$/.test(p); }).map(function (p) {
    var x = kanda[p] || {};
    return { id: id, konto: konto, enhet: e.namn || e.modell || '', p: p, n: x.n || p, v: x.v || '', t: x.t || 0, nr: o.n, tid: nu, till: o.t, s: '' };
  });
  if (nya.length) borttagAndra_(function (rader) { return nya.concat(rader); });
}

/** Enhetens svar, en rad per app: "Namn är borttagen.", "Namn gick inte att ta bort: …" eller att den redan var borta (Appar.java). */
function borttagSvar_(id, nr, svar) {
  var text = String(svar.text || '').split('\n').map(function (r) { return hjalpText_(r, 300); });
  borttagAndra_(function (rader) {
    var mina = rader.filter(function (r) { return r.id === id && r.nr === nr && !r.s; });
    if (!mina.length) return null;
    mina.forEach(function (r) {
      var i = -1;
      text.some(function (t, j) { if (t.indexOf(r.n + ' ') === 0 || t.indexOf(r.p + ' ') === 0) i = j; return i >= 0; });
      var t = i < 0 ? '' : text.splice(i, 1)[0];   // två appar kan heta lika
      r.s = / är borttagen\.$/.test(t) ? 'borta' : / redan borta/.test(t) ? 'redan' : / gick inte att ta bort/.test(t) ? 'kvar' : 'oklart';
      r.klar = Date.now();
      if (r.s === 'kvar') r.text = 'Orsak: ' + (t.split(' gick inte att ta bort: ')[1] || 'okänd'); else if (r.s === 'oklart') r.text = text.join(' ').trim().slice(0, 300);
    });
    return rader;
  });
}

/** Raderna för en lista. Kom inget svar avgör listan från enheten om appen är borta. En enhet som kopplats om har nytt id men samma namn. */
function borttagVy_(nyckel, e, rader) {
  var d = nyckel.split('.'), konto = Number(d[1]) || 0, alla = hjalpLas_('HJALP_ENHETER', {}), jag = alla[d[0]] || {}, finns = {}, nu = Date.now();
  e.appar.forEach(function (a) { finns[a.p] = true; });
  return rader.filter(function (r) { return r.konto === konto && (r.id === d[0] || !alla[r.id] && r.enhet === (jag.namn || jag.modell)); }).map(function (r) {
    var s = r.s, farsk = e.tid >= (r.klar || r.tid);   // listan kom efter försöket
    if (!s || s === 'oklart') s = farsk && !finns[r.p] ? 'borta' : !s && nu < r.till ? 'vantar' : finns[r.p] ? 'kvar' : 'oklart';
    return { p: r.p, n: r.n, v: r.v, t: r.t, tid: r.tid, s: s, text: s === 'kvar' || s === 'oklart' ? r.text || '' : '', igen: s === 'borta' && farsk && !!finns[r.p] };
  });
}

// ===== Sol.js =====
/**
 * Plattans flik Sol (Niklas 2026-12-20): allt om solcellsinstallationen (Victron) i ett feedblock, include "sol".
 * Blandas aldrig med gårdens el (Tibber): "sparat" = egen el från sol och batteri × timpriset som lasten annars
 * hade kostat (islandCost/islandKwh från Import.js). DC-lasten kommer från vrm_dc_dag och nu-lägets dcTodayKwh.
 * Bara läsning. Cache 10 min.
 */
function feedSol_() {
  var tz = 'Europe/Stockholm';
  var nowPart = readNow_();
  var vrm = nowPart && nowPart.vrm;
  var now = vrm ? {
    pvW: roundTo_(vrm.pvPower, 0), batteryW: roundTo_(vrm.batteryPower, 0), soc: roundTo_(vrm.batterySoc, 0),
    loadW: roundTo_(vrm.consumptionPower, 0), dcW: roundTo_(vrm.dcLoadPower, 0), dcTodayKwh: roundTo_(vrm.dcTodayKwh, 2),
    at: vrm.updatedAt || null
  } : null;
  var hist = cached_('feed:sol1', 600, function () {
    var today = new Date();
    var year = Utilities.formatDate(today, tz, 'yyyy');
    var monthNow = Number(Utilities.formatDate(today, tz, 'M'));
    var dc = {};
    try {
      var sh = sheet_('import', 'vrm_dc_dag');
      var n = sh.getLastRow() - 1;
      if (n > 0) sh.getRange(Math.max(2, n - 90 + 2), 1, Math.min(n, 90), 3).getValues().forEach(function (r) {
        var d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(r[0]);
        dc[d] = { kwh: Number(r[1]) || 0, maxW: Number(r[2]) || 0 };
      });
    } catch (e) { /* DC-bladet saknas än */ }
    var rows = [];
    // Hela året (för årets summor) plus december i fjol om vi är tidigt på året, så att 60 dagar alltid finns.
    var months = [];
    for (var m = 1; m <= monthNow; m++) months.push(year + '-' + ('0' + m).slice(-2));
    if (monthNow <= 2) { var py = String(Number(year) - 1); months.unshift(py + '-11', py + '-12'); }
    months.forEach(function (key) { var p = readPart_('daily/' + key); if (p && p.rows) rows = rows.concat(p.rows); });
    var days = rows.filter(function (r) { return r.solar !== undefined && r.solar !== null; }).map(function (r) {
      var load = vrmLoadKwh_(r);
      var own = (Number(r.solarToHouse) || 0) + (Number(r.batteryToHouse) || 0);
      var price = r.islandKwh ? r.islandCost / r.islandKwh : null;
      return {
        d: r.date, solar: roundTo_(r.solar, 2), load: roundTo_(load, 2), own: roundTo_(own, 2), grid: roundTo_(r.gridToHouse, 2),
        price: roundTo_(price, 3), saved: price !== null ? roundTo_(own * price, 2) : null,
        dc: dc[r.date] ? roundTo_(dc[r.date].kwh, 2) : null, dcMaxW: dc[r.date] ? dc[r.date].maxW : null
      };
    }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    var sum = function (list, k) { return roundTo_(list.reduce(function (a, x) { return a + (Number(x[k]) || 0); }, 0), 2); };   // två decimaler: på vintern är en månad bara några hundra Wh
    var monthKey = year + '-' + ('0' + monthNow).slice(-2);
    var mDays = days.filter(function (x) { return x.d.slice(0, 7) === monthKey; });
    var yDays = days.filter(function (x) { return x.d.slice(0, 4) === year; });
    var best = yDays.reduce(function (a, x) { return !a || x.solar > a.solar ? x : a; }, null);
    return {
      days: days.slice(-60),
      month: { solar: sum(mDays, 'solar'), own: sum(mDays, 'own'), saved: sum(mDays, 'saved'), dc: sum(mDays, 'dc') },
      year: { solar: sum(yDays, 'solar'), own: sum(yDays, 'own'), saved: sum(yDays, 'saved'), best: best ? { d: best.d, solar: best.solar } : null }
    };
  });
  hist.now = now;
  return hist;
}

// ===== Airthings.js =====
/**
 * Airthings (Niklas 2026-12-20): senaste mätvärdena från Airthings-mätarna (radon, CO2, VOC, temperatur,
 * fukt, tryck, partiklar ...) via Airthings Consumer API. BARA läsning: scope read:device:current_values,
 * inga anrop som styr något (API:ets remote-control för luftrenare används aldrig).
 *
 * Nycklar (Script Properties, sätts i Inställningar på webben, aldrig i repot):
 *   AIRTHINGS_CLIENT_ID, AIRTHINGS_CLIENT_SECRET  – appen registrerad på developer.airthings.com (Client Credentials).
 *   AIRTHINGS_ACCOUNT_ID                          – sparas automatiskt första gången (konsumentkontot byter aldrig id).
 *
 * Kvoten är ungefär 120 anrop i timmen. Därför:
 *   - token cachas tills 5 min före utgång (normalt 1 anrop/h),
 *   - enhetslistan cachas 6 h,
 *   - mätvärdena cachas 5 min (Airthings mätare skickar sällan oftare), alltså högst 12 anrop/h oavsett antal besökare,
 *   - senaste lyckade svar sparas 6 h och visas (märkt "gammalt") om Airthings inte svarar.
 */
var AIRTHINGS_TOKEN_URL_ = 'https://accounts-api.airthings.com/v1/token';
var AIRTHINGS_API_ = 'https://consumer-api.airthings.com/v1';
var AIRTHINGS_VARDEN_S_ = 300;
var AIRTHINGS_CACHE_NYCKLAR_ = ['airthings:token', 'airthings:enheter', 'airthings:varden', 'airthings:senast'];

function airthingsKonfigurerad_() {
  return !!(prop_('AIRTHINGS_CLIENT_ID') && prop_('AIRTHINGS_CLIENT_SECRET'));
}

function airthingsToken_(ny) {
  var cache = CacheService.getScriptCache();
  if (!ny) {
    var t = cache.get('airthings:token');
    if (t) return t;
  }
  var res = fetchJson_(AIRTHINGS_TOKEN_URL_, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: prop_('AIRTHINGS_CLIENT_ID', true),
      client_secret: prop_('AIRTHINGS_CLIENT_SECRET', true),
      scope: ['read:device:current_values']
    })
  }, 'airthings');
  if (!res || !res.access_token) throw markFailure_(sourceError_('airthings', 'auth', 'gav ingen token'));
  var ttl = Math.max(60, Math.min(21600, (Number(res.expires_in) || 3600) - 300));
  cache.put('airthings:token', res.access_token, ttl);
  return res.access_token;
}

/** GET mot Consumer API. Vid 401/403 hämtas en ny token och anropet görs om en gång. */
function airthingsGet_(path) {
  var hamta = function (token) {
    return fetchJson_(AIRTHINGS_API_ + path, { method: 'get', headers: { Authorization: 'Bearer ' + token } }, 'airthings');
  };
  try {
    return hamta(airthingsToken_(false));
  } catch (e) {
    if (e && e.code === 'auth') return hamta(airthingsToken_(true));
    throw e;
  }
}

function airthingsKonto_() {
  var id = prop_('AIRTHINGS_ACCOUNT_ID');
  if (id) return id;
  var res = airthingsGet_('/accounts');
  var konto = res && res.accounts && res.accounts[0];
  if (!konto || !konto.id) throw markFailure_(sourceError_('airthings', 'no_data', 'hittade inget konto'));
  PropertiesService.getScriptProperties().setProperty('AIRTHINGS_ACCOUNT_ID', String(konto.id));
  return String(konto.id);
}

function airthingsEnheter_(konto) {
  return cached_('airthings:enheter', 21600, function () {
    var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/devices');
    return (res && res.devices || []).map(function (d) {
      return { sn: String(d.serialNumber), namn: String(d.name || d.serialNumber), typ: String(d.type || ''), hem: d.home ? String(d.home) : null };
    });
  });
}

/** Hämtar nya värden från Airthings (högst var 5:e minut tack vare cachen). */
function airthingsHamta_() {
  var konto = airthingsKonto_();
  var enheter = airthingsEnheter_(konto);
  var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/sensors?unit=metric');
  var perSn = {};
  (res && res.results || []).forEach(function (r) { perSn[String(r.serialNumber)] = r; });
  var lista = enheter.map(function (d) {
    var r = perSn[d.sn] || {};
    var v = {};
    (r.sensors || []).forEach(function (s) {
      if (s && s.sensorType && typeof s.value === 'number') v[String(s.sensorType)] = { v: s.value, u: String(s.unit || '') };
    });
    return {
      sn: d.sn, namn: d.namn, typ: d.typ, hem: d.hem, v: v,
      matt: r.recorded ? String(r.recorded) : null,
      batteri: typeof r.batteryPercentage === 'number' ? r.batteryPercentage : null
    };
  });
  // Mätare som saknas i enhetslistan (nyss registrerade) tas också med, utan namn
  Object.keys(perSn).forEach(function (sn) {
    if (enheter.some(function (d) { return d.sn === sn; })) return;
    var r = perSn[sn], v = {};
    (r.sensors || []).forEach(function (s) { if (s && typeof s.value === 'number') v[String(s.sensorType)] = { v: s.value, u: String(s.unit || '') }; });
    lista.push({ sn: sn, namn: sn, typ: '', hem: null, v: v, matt: r.recorded || null, batteri: r.batteryPercentage == null ? null : r.batteryPercentage });
  });
  return { t: Date.now(), enheter: lista };
}

/** Webbens action "airthings": alla inloggade får se värdena (som Smarta hem). */
function apiAirthings_() {
  if (!airthingsKonfigurerad_()) return { konfigurerad: false, enheter: [] };
  var cache = CacheService.getScriptCache();
  var hit = cache.get('airthings:varden');
  if (hit) return JSON.parse(hit);
  var lock = LockService.getScriptLock();
  var last = lock.tryLock(15000);
  try {
    hit = cache.get('airthings:varden');
    if (hit) return JSON.parse(hit);
    var data = airthingsHamta_();
    data.konfigurerad = true;
    var str = JSON.stringify(data);
    cache.put('airthings:varden', str, AIRTHINGS_VARDEN_S_);
    cache.put('airthings:senast', str, 21600);
    return data;
  } catch (e) {
    var gammal = cache.get('airthings:senast');
    var info = errorInfo_(e);
    if (gammal) {
      var g = JSON.parse(gammal);
      g.gammal = true; g.fel = info && info.msg;
      return g;
    }
    if (e && e.status && e.status < 500) throw e;
    return { konfigurerad: true, enheter: [], fel: info && info.msg };
  } finally {
    if (last) lock.releaseLock();
  }
}

/**
 * Historik för en mätare (Niklas 2026-12-20: temperatur, radon och fukt, öppnas vid klick på sensorn).
 * Hämtas direkt från Airthings Sample History (GET /devices/{sn}/samples), samma scope. Upplösning väljs så att
 * varje period ryms i ett anrop (pageSize 5000) och svaret cachas, så kvoten (~120/h) räcker gott.
 */
var AIRTHINGS_PERIODER_ = Object.freeze({
  dygn: { ms: 86400000, res: null, ttl: 600 },
  vecka: { ms: 7 * 86400000, res: 'HOUR', ttl: 1800 },
  manad: { ms: 30 * 86400000, res: 'HOUR', ttl: 3600 },
  ar: { ms: 365 * 86400000, res: 'DAY', ttl: 21600 }
});
var AIRTHINGS_HIST_SENSORER_ = ['temp', 'radonShortTermAvg', 'humidity', 'co2'];

function apiAirthingsHistorik_(params) {
  if (!airthingsKonfigurerad_()) throw httpError_(400, 'Airthings är inte kopplat');
  var sn = String(params && params.sn || '');
  var period = String(params && params.period || 'vecka');
  var p = AIRTHINGS_PERIODER_[period];
  if (!p || !/^[0-9A-Za-z]{3,30}$/.test(sn)) throw httpError_(400, 'Fel mätare eller period');
  var konto = airthingsKonto_();
  if (!airthingsEnheter_(konto).some(function (d) { return d.sn === sn; })) throw httpError_(404, 'Okänd mätare');
  return cached_('airthings:hist:' + sn + ':' + period, p.ttl, function () {
    var slut = new Date(), start = new Date(slut.getTime() - p.ms);
    var q = '?start=' + encodeURIComponent(start.toISOString().slice(0, 19) + 'Z') + '&end=' + encodeURIComponent(slut.toISOString().slice(0, 19) + 'Z') +
      '&pageSize=5000&unit=metric' + (p.res ? '&resolution=' + p.res : '');
    var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/devices/' + sn + '/samples' + q);
    var data = res && res.data || {};
    var t = (data.time || []).map(function (x) { return Date.parse(x); });
    var serier = {};
    AIRTHINGS_HIST_SENSORER_.forEach(function (k) {
      var col = data[k];
      if (!Array.isArray(col) || !col.some(function (v) { return typeof v === 'number'; })) return;
      serier[k] = col.map(function (v) { return typeof v === 'number' ? Math.round(v * 10) / 10 : null; });
    });
    return { sn: sn, period: period, upplosning: p.res || 'raw', t: t, serier: serier, units: res && res.units || {}, hamtad: Date.now() };
  });
}

/** Kör i skripteditorn för att testa nycklarna. Loggar aldrig token eller hemlighet. */
function airthingsTesta() {
  AIRTHINGS_CACHE_NYCKLAR_.forEach(function (k) { CacheService.getScriptCache().remove(k); });
  var d = apiAirthings_();
  Logger.log(d.fel ? 'Fel: ' + d.fel : 'Airthings ok: ' + d.enheter.length + ' mätare: ' + d.enheter.map(function (x) { return x.namn + ' (' + Object.keys(x.v).join(', ') + ')'; }).join('; '));
}

// ===== Nyheter.js =====
/**
 * Nyhetskortet (Niklas 2026-12-20): rubriker från SVT Nyheter och Norrtelje Tidning via deras öppna RSS-flöden.
 * Bara läsning. Hämtas högst var 15:e minut (cache) och delas av webben (action "nyheter") och launchern
 * (feed include "nyheter"). Bara rubrik, ingress, länk, bild och tid går vidare; artiklarna öppnas hos tidningen.
 * FEED_NYHETER=0 stänger av i launchern.
 */

var NYHETER_KALLOR_ = [
  { id: 'svt', namn: 'SVT Nyheter', url: 'https://www.svt.se/nyheter/rss.xml' },
  { id: 'nt', namn: 'Norrtelje Tidning', url: 'https://www.norrteljetidning.se/rss' }
];
var NYHETER_MAX_PER_KALLA_ = 20;

/** Alla källor ihop, nyast först. En källa som inte svarar visas med fel; senast lyckade listan används då i 6 h. */
function nyheter_() {
  return cached_('nyheter1', 900, function () {
    var cache = CacheService.getScriptCache();
    var lista = [], kallor = [];
    NYHETER_KALLOR_.forEach(function (k) {
      var poster = null, fel = null;
      try {
        poster = nyheterHamta_(k);
        try { cache.put('nyheter:ok:' + k.id, JSON.stringify(poster), 21600); } catch (e) { /* för stor */ }
      } catch (e) {
        fel = String(e && e.message || e).slice(0, 120);
        try { poster = JSON.parse(cache.get('nyheter:ok:' + k.id) || 'null'); } catch (e2) { poster = null; }
      }
      kallor.push({ id: k.id, namn: k.namn, antal: poster ? poster.length : 0, fel: fel });
      if (poster) lista = lista.concat(poster);
    });
    lista.sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    return { t: Date.now(), kallor: kallor, lista: lista.slice(0, 40) };
  });
}

function nyheterHamta_(k) {
  var res = UrlFetchApp.fetch(k.url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SaviddenHub RSS)', Accept: 'application/rss+xml, application/xml, text/xml' }
  });
  var kod = res.getResponseCode();
  if (kod !== 200) throw new Error(k.namn + ' svarade ' + kod);
  var xml = res.getContentText('UTF-8');
  var items = xml.match(/<item[\s>][\s\S]*?<\/item>/g) || [];
  var out = [];
  items.slice(0, NYHETER_MAX_PER_KALLA_).forEach(function (it) {
    var titel = nyheterText_(nyheterTagg_(it, 'title'));
    var lank = nyheterText_(nyheterTagg_(it, 'link'));
    if (!titel || !/^https:\/\//.test(lank)) return;
    var t = Date.parse(nyheterText_(nyheterTagg_(it, 'pubDate')) || nyheterText_(nyheterTagg_(it, 'dc:date')));
    var text = nyheterText_(nyheterTagg_(it, 'description'));
    out.push({
      id: k.id + ':' + sha256Hex_(lank).slice(0, 10),
      k: k.id,
      titel: titel.slice(0, 200),
      text: text.length > 240 ? text.slice(0, 237).replace(/\s+\S*$/, '') + ' …' : text,
      lank: lank,
      bild: nyheterBild_(it),
      t: isNaN(t) ? null : t
    });
  });
  if (!out.length) throw new Error(k.namn + ' gav inga artiklar');
  return out;
}

function nyheterTagg_(xml, namn) {
  var m = new RegExp('<' + namn.replace(':', '\\:') + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + namn.replace(':', '\\:') + '>', 'i').exec(xml);
  return m ? m[1] : '';
}

/** CDATA, HTML-taggar och entiteter bort, blanksteg ihop. */
function nyheterText_(s) {
  s = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Två varv: beskrivningar är ofta HTML som i sin tur är entitetskodad (&lt;p&gt;).
  for (var i = 0; i < 2; i++) {
    s = s.replace(/<[^>]*>/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); })
      .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
      .replace(/&amp;/g, '&');
  }
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Första bilden: media:content, media:thumbnail, enclosure (bild) eller en <img> i beskrivningen. Bara https. */
function nyheterBild_(it) {
  var kandidater = [];
  var re = /<(media:content|media:thumbnail|enclosure)\b([^>]*)>/gi, m;
  while ((m = re.exec(it))) {
    var url = (/\burl="([^"]+)"/i.exec(m[2]) || [])[1];
    var typ = (/\btype="([^"]+)"/i.exec(m[2]) || [])[1] || '';
    var medium = (/\bmedium="([^"]+)"/i.exec(m[2]) || [])[1] || '';
    if (url && (!typ || /^image\//i.test(typ)) && (!medium || medium === 'image')) kandidater.push(url);
  }
  var img = /<img[^>]+src=["']([^"']+)["']/i.exec(it.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
  if (img) kandidater.push(img[1]);
  var bild = kandidater.map(function (u) { return u.replace(/&amp;/g, '&'); }).filter(function (u) { return /^https:\/\//.test(u); })[0];
  return bild || null;
}

/**
 * Lästa nyheter följer personen (Niklas 2027-01-01: "synka det över kontot så att det även försvinner på plattan"). Niklas och Jessi har varsin
 * lista, data/delat/lastNiklas.json och lastJessi.json: { v, ids: [artiklarnas id, senast läst sist] }. Bara de senaste 200 sparas, flödet
 * har högst 40 åt gången.
 */
var NYHET_LAST_ = Object.freeze({ niklas: 'lastNiklas', jessi: 'lastJessi' }), NYHET_LAST_MAX_ = 200;

function nyhetIds_(l) {
  return (Array.isArray(l) ? l : []).filter(function (id) { return typeof id === 'string' && /^[a-z]{1,8}:[0-9a-f]{10}$/.test(id); }).slice(-NYHET_LAST_MAX_);
}

/**
 * Action "nyhetLast" från launchern. params: { enhet, vem: 'niklas' | 'jessi', last: [id], olast: [id] }, olast = Ångra och Visa lästa igen.
 * Utan id:n läses listan bara. Tål att skickas igen. Svarar med ämnets nummer och hela listan.
 */
function feedNyhetLast_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), last = nyhetIds_(params.last), olast = nyhetIds_(params.olast), o;
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (!last.length && !olast.length) o = delatLas_(NYHET_LAST_[vem]);
  else o = delatAndra_(NYHET_LAST_[vem], delatEnhetId_(params, enhet), function (o) {
    var fore = o.ids || [], ny = fore.filter(function (id) { return olast.indexOf(id) < 0; });
    last.forEach(function (id) { if (ny.indexOf(id) < 0) ny.push(id); });
    ny = ny.slice(-NYHET_LAST_MAX_);
    if (ny.join() === fore.join()) return false;
    o.ids = ny;
  }, true);
  return { v: Number(o.v) || 0, ids: o.ids || [] };
}

/** Launcherns flöde (include "nyheter"). */
function feedNyheter_() {
  if ((prop_('FEED_NYHETER') || '1') !== '1') return null;
  return nyheter_();
}

// ===== Matlista.js =====
/**
 * Ronnys matlista (Niklas 2026-12-25): lunch och middag, för GK Launchers widget "Ronnys mat"
 * (feed include "matlista"). Hämtas från samma öppna menysida som Ronnys hub använder (Ronnyhubs Meny.gs):
 *   1) /FetchTheMenu/{"Kommunkod":…,"LänkNamn":…}  → köket (id, mall)
 *   2) /FetchTheMenuObject?ParentID=…&Vecka=…&År=…                       → veckans dagar (Datum + Maträtt)
 * Ronnyhub läses eller ändras aldrig. Idag och sex dagar framåt sparas i Script Property MATLISTA och hämtas om
 * var tredje timme. Svarar inte menysidan används den sparade listan, och nästa försök görs tidigast efter 30 minuter.
 * FEED_MATLISTA=0 stänger av.
 */

var MATLISTA_BAS_ = 'https://menugo.se';
var MATLISTA_DAGAR_ = 7;

/** Vilket kök menyn gäller ligger i Script Property MATLISTA_KOK, { Kommunkod, LänkNamn } från menysidan, aldrig i repot (Niklas 2026-12-29). */
function matlistaKok_() { return JSON.parse(prop_('MATLISTA_KOK', true)); }

function matlistaHamta_(url) {
  var res = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; SaviddenHub)' }
  });
  if (res.getResponseCode() !== 200) throw new Error('Menysidan svarade ' + res.getResponseCode());
  return JSON.parse(res.getContentText('UTF-8'));
}

/** "yyyy-MM-dd" plus n dagar. Räknas i UTC så att sommartid aldrig flyttar datumet. */
function matlistaPlus_(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }

/** ISO-vecka och dess år för "yyyy-MM-dd". */
function matlistaVecka_(d) {
  var t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  var ar = t.getUTCFullYear();
  return { vecka: Math.ceil(((t.getTime() - Date.UTC(ar, 0, 1)) / 864e5 + 1) / 7), ar: ar };
}

/** "Lunch: Lasagne" → { mal: "Lunch", namn: "Lasagne" }. Utan känd måltid blir mal tom. */
function matlistaRatt_(r) {
  var s = String((r && r.Namn) || '').replace(/\s+/g, ' ').trim();
  var m = /^(frukost|lunch|middag|kvällsmat|dessert|efterrätt)\s*:\s*(.+)$/i.exec(s);
  return m ? { mal: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase(), namn: m[2].slice(0, 160) } : { mal: '', namn: s.slice(0, 160) };
}

/** Dagarna från idag med rätter: { "yyyy-MM-dd": [{ mal, namn }] }. Kastar fel om den här veckan inte går att läsa. */
function matlistaDagar_(idag) {
  var kok = matlistaHamta_(MATLISTA_BAS_ + '/FetchTheMenu/' + encodeURIComponent(JSON.stringify(matlistaKok_()))).CacheObjekt;
  if (!kok || !kok._id) throw new Error('Menysidan hittar inte köket');
  var veckor = {}, ut = {};
  for (var i = 0; i < MATLISTA_DAGAR_; i++) {
    var d = matlistaPlus_(idag, i), v = matlistaVecka_(d), nyckel = v.ar + '-' + v.vecka;
    if (!veckor[nyckel]) {
      var q = { ParentID: kok._id, OrganisationID: kok.OrganisationID || '', TemplateID: (kok.Mall && kok.Mall._id) || '',
        Vecka: v.vecka, 'År': v.ar, h: 0, hID: kok.HistorikObjID || '' };
      var svar = {};
      try {
        svar = matlistaHamta_(MATLISTA_BAS_ + '/FetchTheMenuObject?' + Object.keys(q).map(function (k) {
          return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]);
        }).join('&')) || {};
      } catch (e) { if (i === 0) throw e; } // nästa vecka är kanske inte publicerad än
      // Veckans egna dagar går före mallens, som på menysidan.
      var dagar = {};
      [svar._templateWeek, svar._week].forEach(function (w) {
        ((w && w.DatumObjekt) || []).forEach(function (x) { dagar[x.Datum] = x; });
      });
      veckor[nyckel] = dagar;
    }
    var ratter = ((veckor[nyckel][d] || {})['Maträtt'] || []).map(matlistaRatt_).filter(function (r) { return r.namn; });
    if (ratter.length) ut[d] = ratter;
  }
  return ut;
}

/** Launcherns flöde (include "matlista"): { dagar: [{ d, ratter: [{ mal, namn }] }], fel }. */
function feedMatlista_() {
  if ((prop_('FEED_MATLISTA') || '1') !== '1') return null;
  var props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
  var sparad = null;
  try { sparad = JSON.parse(prop_('MATLISTA') || 'null'); } catch (e) { /* hämtas om */ }
  var farsk = sparad && sparad.idag === idag && Date.now() - sparad.t < 3 * 36e5;
  if (!farsk && !cache.get('matlista:paus')) {
    // Pausen sätts före hämtningen, så att flera telefoner inte frågar menysidan samtidigt.
    cache.put('matlista:paus', '1', 1800);
    try {
      var nya = matlistaDagar_(idag), forra = (sparad && sparad.dagar) || {};
      // Saknas en dag nu behålls det som redan fanns för den.
      Object.keys(forra).forEach(function (d) { if (d >= idag && !nya[d]) nya[d] = forra[d]; });
      sparad = { idag: idag, t: Date.now(), dagar: nya };
      props.setProperty('MATLISTA', JSON.stringify(sparad));
      cache.remove('matlista:fel');
    } catch (e) {
      console.error('matlista: ' + e);
      cache.put('matlista:fel', '1', 21600);
    }
  }
  var dagar = (sparad && sparad.dagar) || {};
  return {
    dagar: Object.keys(dagar).filter(function (d) { return d >= idag; }).sort().map(function (d) { return { d: d, ratter: dagar[d] }; }),
    fel: cache.get('matlista:fel') ? 'Menysidan svarar inte' : null
  };
}

// ===== Kalender.js =====
/**
 * Kalender via hubben (Niklas 2026-12-25): "Jessi jobb" kom inte fram till launchern eftersom Jessis telefon inte synkar
 * den till sitt eget kalenderlager. Hubben läser kalenderns hemliga iCal-adress i stället (Script Property KALENDER_ICS,
 * sätts under Inställningar → Nycklar) och lämnar händelserna till launchern (feed include "kalender").
 * iCal och inte CalendarApp: en ny OAuth-behörighet skulle stoppa hubbens alla jobb tills ägaren godkänt den.
 * Bara läsning. Adressen är hemlig: den loggas aldrig och skickas aldrig vidare. Beskrivning, deltagare och länkar tas inte med.
 *
 * Andra vägen (Niklas 2026-12-30): kalendern är delad till Niklas, och hans telefon synkar alla pass. Hans launcher skickar den
 * kalendern hit (action "kalenderDela"), och de andra enheterna får den precis som den lästa ur iCal-adressen. Finns samma kalender
 * på båda vägarna gäller iCal. Händelserna ligger bara i data/delat/kalender.json i Drive och loggas aldrig.
 *
 * Niklas egna kalendrar (Niklas 2026-12-31) ligger för sig, i data/delat/kalenderegna.json, och når bara Bujjo och kortet Din dag: hans egna, och Jessis för de
 * kalendrar han själv valt att dela. De får aldrig komma med i feedKalender_, som alla familjens enheter läser.
 */

var KALENDER_DAGAR_ = 32;
var KALENDER_MAX_ = 300;
var KALENDER_TZ_ = 'Europe/Stockholm';

/** Tidszonens förskjutning i ms vid tidpunkten [ms]. */
function kalOffset_(ms, tz) {
  var m = /^([+-])(\d{2})(\d{2})$/.exec(Utilities.formatDate(new Date(ms), tz, 'Z'));
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
}

/** Väggklocka (som UTC-ms) i en tidszon → verklig tidpunkt. tz null = UTC eller heldag. */
function kalVerklig_(vagg, tz) {
  if (!tz) return vagg;
  var t = vagg - kalOffset_(vagg, tz);
  return vagg - kalOffset_(t, tz);
}

/** "20261225T070000Z", "20261225T070000" + TZID eller "20261225" → { vagg, tz, dag }. */
function kalTid_(v, tzid, forvalTz) {
  var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(v).trim());
  if (!m) return null;
  return {
    vagg: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)),
    tz: !m[4] || m[7] ? null : (tzid || forvalTz), dag: !m[4]
  };
}

function kalText_(s) {
  return String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** iCal-text → { namn, handelser: [{ uid, start, slut, titel, plats, regel, undantag, ersatter, installd }] }. */
function kalTolka_(text) {
  var ut = { namn: '', tz: KALENDER_TZ_, handelser: [] }, h = null, djup = 0;
  String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/).forEach(function (rad) {
    var m = /^([A-Za-z-]+)((?:;[^=:;]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(rad);
    if (!m) return;
    var namn = m[1].toUpperCase(), v = m[3], tz = /;TZID="?([^;:"]+)"?/i.exec(m[2]);
    tz = tz ? tz[1] : null;
    if (namn === 'BEGIN') { if (v === 'VEVENT') { h = { undantag: [] }; djup = 0; } else if (h) djup++; return; }
    if (namn === 'END') { if (v === 'VEVENT') { if (h && h.start) ut.handelser.push(h); h = null; } else if (h) djup--; return; }
    if (!h) {
      if (namn === 'X-WR-CALNAME') ut.namn = kalText_(v);
      if (namn === 'X-WR-TIMEZONE' && /^[A-Za-z]+\/[A-Za-z_\/+-]+$/.test(v.trim())) ut.tz = v.trim();
      return;
    }
    if (djup) return; // t.ex. påminnelser (VALARM)
    if (namn === 'UID') h.uid = v;
    else if (namn === 'SUMMARY') h.titel = kalText_(v);
    else if (namn === 'LOCATION') h.plats = kalText_(v);
    else if (namn === 'DTSTART') h.start = kalTid_(v, tz, ut.tz);
    else if (namn === 'DTEND') h.slut = kalTid_(v, tz, ut.tz);
    else if (namn === 'DURATION') h.langd = kalLangd_(v);
    else if (namn === 'RRULE') h.regel = kalRegel_(v);
    else if (namn === 'EXDATE') v.split(',').forEach(function (x) { var t = kalTid_(x, tz, ut.tz); if (t) h.undantag.push(kalVerklig_(t.vagg, t.tz)); });
    else if (namn === 'RECURRENCE-ID') { var r = kalTid_(v, tz, ut.tz); if (r) h.ersatter = kalVerklig_(r.vagg, r.tz); }
    else if (namn === 'STATUS') h.installd = v.trim().toUpperCase() === 'CANCELLED';
  });
  return ut;
}

function kalLangd_(v) {
  var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  return m ? ((+(m[1] || 0) * 7 + +(m[2] || 0)) * 86400 + +(m[3] || 0) * 3600 + +(m[4] || 0) * 60 + +(m[5] || 0)) * 1000 : null;
}

function kalRegel_(v) {
  var r = {};
  v.split(';').forEach(function (d) { var i = d.indexOf('='); if (i > 0) r[d.slice(0, i).toUpperCase()] = d.slice(i + 1).toUpperCase(); });
  var tal = function (k) { return r[k] ? r[k].split(',').map(Number) : null; };
  return {
    freq: r.FREQ, intervall: Math.max(1, Number(r.INTERVAL) || 1), antal: Number(r.COUNT) || 0, till: r.UNTIL || null,
    dagar: r.BYDAY ? r.BYDAY.split(',').map(function (x) {
      var m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x);
      return m ? { n: Number(m[1] || 0), d: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(m[2]) } : null;
    }).filter(Boolean) : null,
    manadsdagar: tal('BYMONTHDAY'), manader: tal('BYMONTH'), plats: tal('BYSETPOS'),
    veckostart: Math.max(0, ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(r.WKST || 'MO'))
  };
}

/** Dagarna i en månad som regeln pekar ut (UTC-ms för midnatt). */
function kalManad_(ar, man, regel, startDag) {
  var sista = new Date(Date.UTC(ar, man + 1, 0)).getUTCDate(), ut = [];
  for (var d = 1; d <= sista; d++) {
    var vd = new Date(Date.UTC(ar, man, d)).getUTCDay(), ok = true;
    if (regel.manadsdagar) ok = regel.manadsdagar.some(function (x) { return x === d || (x < 0 && sista + x + 1 === d); });
    else if (!regel.dagar) ok = d === startDag;
    if (ok && regel.dagar) {
      ok = regel.dagar.some(function (x) {
        return x.d === vd && (!x.n || (x.n > 0 ? Math.ceil(d / 7) === x.n : Math.ceil((sista - d + 1) / 7) === -x.n));
      });
    }
    if (ok) ut.push(Date.UTC(ar, man, d));
  }
  return ut;
}

/** Alla starttider (väggklocka) för en händelse fram till [tillVagg]. */
function kalStarter_(h, tillVagg) {
  var s = h.start.vagg, r = h.regel;
  if (!r || ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].indexOf(r.freq) < 0) return [s];
  var DAG = 864e5, dag0 = Math.floor(s / DAG) * DAG, kl = s - dag0, sd = new Date(s), ut = [];
  var tt = r.till ? kalTid_(r.till, null, null) : null;
  // UNTIL med klockslag är UTC och jämförs med verklig tid; bara datum gäller hela den dagen.
  var forSent = function (v) { return tt && (tt.dag ? Math.floor(v / DAG) * DAG > tt.vagg : kalVerklig_(v, h.start.tz) > tt.vagg); };
  var manadOk = function (t) { return !r.manader || r.manader.indexOf(new Date(t).getUTCMonth() + 1) >= 0; };
  var antal = 0;
  for (var i = 0; i < 20000; i++) {
    var lista = [], n = i * r.intervall, forst;
    if (r.freq === 'DAILY') {
      forst = dag0 + n * DAG;
      var dt = new Date(forst), sist = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
      if (manadOk(forst) && (!r.dagar || r.dagar.some(function (x) { return x.d === dt.getUTCDay(); })) &&
        (!r.manadsdagar || r.manadsdagar.some(function (x) { return x === dt.getUTCDate() || (x < 0 && sist + x + 1 === dt.getUTCDate()); }))) lista = [forst];
    } else if (r.freq === 'WEEKLY') {
      forst = dag0 - ((sd.getUTCDay() - r.veckostart + 7) % 7) * DAG + n * 7 * DAG;
      var valda = r.dagar ? r.dagar.map(function (x) { return x.d; }) : [sd.getUTCDay()];
      for (var k = 0; k < 7; k++) if (valda.indexOf(new Date(forst + k * DAG).getUTCDay()) >= 0 && manadOk(forst + k * DAG)) lista.push(forst + k * DAG);
    } else if (r.freq === 'MONTHLY') {
      forst = Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth() + n, 1);
      if (manadOk(forst)) lista = kalManad_(new Date(forst).getUTCFullYear(), new Date(forst).getUTCMonth(), r, sd.getUTCDate());
    } else {
      var ar = sd.getUTCFullYear() + n;
      forst = Date.UTC(ar, 0, 1);
      (r.manader || [sd.getUTCMonth() + 1]).slice().sort(function (a, b) { return a - b; }).forEach(function (m) {
        lista = lista.concat(kalManad_(ar, m - 1, r, sd.getUTCDate()));
      });
    }
    if (forst > tillVagg) return ut;
    if (r.plats) lista = lista.filter(function (x, j) { return r.plats.indexOf(j + 1) >= 0 || r.plats.indexOf(j - lista.length) >= 0; });
    for (var q = 0; q < lista.length; q++) {
      var v = lista[q] + kl;
      if (v < s) continue;
      if (forSent(v)) return ut;
      if (v <= tillVagg) ut.push(v);
      if (r.antal && ++antal >= r.antal) return ut;
    }
  }
  return ut;
}

/** Händelserna mellan två tidpunkter: [{ b, e, h, titel, plats }]. Heldagar (h) räknas i UTC-midnatt, som i Android. */
function kalHandelser_(kal, fran, till) {
  var flyttade = {}, ut = [];
  kal.handelser.forEach(function (h) { if (h.ersatter != null) flyttade[h.uid + '|' + h.ersatter] = true; });
  kal.handelser.forEach(function (h) {
    if (h.installd) return;
    var s0 = kalVerklig_(h.start.vagg, h.start.tz);
    var langd = h.slut ? kalVerklig_(h.slut.vagg, h.slut.tz) - s0 : (h.langd != null ? h.langd : (h.start.dag ? 864e5 : 0));
    // Väggklockan räknas om per tillfälle, så att ett pass kl 7 är kl 7 även efter sommartidsbytet.
    var vaggLangd = h.slut && h.slut.tz === h.start.tz ? h.slut.vagg - h.start.vagg : null;
    (h.ersatter != null ? [h.start.vagg] : kalStarter_(h, till + 864e5)).forEach(function (v) {
      var b = kalVerklig_(v, h.start.tz);
      if (h.ersatter == null && (flyttade[h.uid + '|' + b] || h.undantag.indexOf(b) >= 0)) return;
      var e = vaggLangd != null ? kalVerklig_(v + vaggLangd, h.start.tz) : b + langd;
      if (e < fran || b > till) return;
      ut.push({ b: b, e: e, h: h.start.dag, titel: h.titel || '', plats: h.plats || '' });
    });
  });
  return ut.sort(function (a, b) { return a.b - b.b; }).slice(0, KALENDER_MAX_);
}

/**
 * Launcherns flöde (include "kalender"): { kalendrar: [{ namn, handelser }], fel }, eller null när varken adress eller delad kalender finns.
 * fel gäller bara när ingen kalender är färsk. hela = allt som telefonen delat, även äldre och längre fram (för Bujjo), annars samma dagar som iCal.
 */
function feedKalender_(hela) {
  var ics = kalenderIcs_(), delad = kalenderDelad_(hela);
  if (!delad) return ics;
  if (!ics || ics.fel && !delad.fel) return delad;
  if (ics.fel) return ics.kalendrar.length ? ics : delad;
  var namn = function (k) { return k.namn.trim().toLowerCase(); }, har = ics.kalendrar.map(namn);
  return { kalendrar: ics.kalendrar.concat(delad.fel ? [] : delad.kalendrar.filter(function (k) { return har.indexOf(namn(k)) < 0; })), fel: null };
}

/* ---------- Kalendern som en telefon delar ---------- */

var KALENDER_GAMMAL_MS_ = 2 * 864e5;   // telefonen hör av sig minst var tolfte timme

/**
 * Action "kalenderDela" från launchern. params: { enhet, gor: 'spara', namn, egenBujjo, handelser: [{ b, e, h, titel, plats }] }
 * ersätter allt som delats förut, { gor: 'bort' } tar bort det. egenBujjo false = passen syns inte i Niklas egen Bujjo, bara i Jessis. KALENDER_DELAD säger om något är delat, så att Drive inte läses i onödan.
 */
function feedKalenderDela_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), props = PropertiesService.getScriptProperties();
  if (params.gor === 'bort') {
    if (prop_('KALENDER_DELAD')) delatAndra_('kalender', id, function (o) { delete o.kalender; });
    props.deleteProperty('KALENDER_DELAD');
    return { antal: 0 };
  }
  if (params.gor === 'egna') return kalenderEgnaSpara_(params, id);
  var namn = kalRen_(params.namn, 60);
  if (params.gor !== 'spara' || !namn || !Array.isArray(params.handelser)) throw httpError_(400, 'Ogiltig kalender');
  var lista = kalHandelserIn_(params.handelser, KALENDER_MAX_);
  delatAndra_('kalender', id, function (o) { o.kalender = { namn: namn, t: Date.now(), dold: params.egenBujjo === false || undefined, handelser: lista }; });
  if (!prop_('KALENDER_DELAD')) props.setProperty('KALENDER_DELAD', '1');
  return { antal: lista.length };
}

function kalHandelserIn_(lista, max) {
  return lista.slice(0, max).map(function (h) {
    h = h && typeof h === 'object' ? h : {};
    var b = Number(h.b), e = Number(h.e);
    if (!(b > 0 && e >= b && e < 1e14)) throw httpError_(400, 'Ogiltig händelse');
    return { b: b, e: e, h: h.h === true, titel: kalRen_(h.titel, 120), plats: kalRen_(h.plats, 120) };
  });
}

/* ---------- Niklas egna kalendrar, bara till Bujjo ---------- */

var KALENDER_EGNA_MAX_ = 500;   // händelser sammanlagt

/** gor 'egna': { kalendrar: [{ namn, min: i Niklas Bujjo, jessi: delad till Jessis, handelser }] } ersätter det som fanns. Tom lista tar bort allt. */
function kalenderEgnaSpara_(params, id) {
  if (!Array.isArray(params.kalendrar) || params.kalendrar.length > 30) throw httpError_(400, 'Ogiltig kalender');
  var kvar = KALENDER_EGNA_MAX_, props = PropertiesService.getScriptProperties();
  var kal = params.kalendrar.map(function (k) {
    k = k && typeof k === 'object' ? k : {};
    if (!Array.isArray(k.handelser)) throw httpError_(400, 'Ogiltig kalender');
    var ut = { namn: kalRen_(k.namn, 60), min: k.min === true, jessi: k.jessi === true, handelser: kalHandelserIn_(k.handelser, kvar) };
    kvar -= ut.handelser.length;
    return ut;
  }).filter(function (k) { return k.min || k.jessi; });
  if (kal.length || prop_('KALENDER_EGNA')) delatAndra_('kalenderegna', id, function (o) { o.kalendrar = kal; });
  if (kal.length) props.setProperty('KALENDER_EGNA', '1'); else props.deleteProperty('KALENDER_EGNA');
  return { antal: KALENDER_EGNA_MAX_ - kvar };
}

/** Det av Niklas egna kalendrar som får stå i boken hos jag ('niklas' | 'jessi'). Hos Jessi står det vems det är. */
function kalenderEgna_(jag) {
  if (!prop_('KALENDER_EGNA')) return [];
  var l;
  try { l = delatLas_('kalenderegna').kalendrar || []; } catch (e) { console.error('kalender: de egna kunde inte läsas'); return []; }
  return l.filter(function (k) { return jag === 'niklas' ? k.min === true : jag === 'jessi' && k.jessi === true; }).map(function (k) {
    return { namn: k.namn, handelser: k.handelser.map(function (h) {
      var titel = h.titel || k.namn || 'Upptaget';
      return { b: h.b, e: h.e, h: h.h, titel: jag === 'niklas' ? titel : 'Niklas: ' + titel };
    }) };
  });
}

function kalRen_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\s]+/g, ' ').trim().slice(0, max); }

/** Den delade kalendern i samma form som iCal-kalendern, eller null när ingen delas. */
function kalenderDelad_(hela) {
  if (!prop_('KALENDER_DELAD')) return null;
  var k, nu = Date.now();
  try { k = delatLas_('kalender').kalender; } catch (e) { console.error('kalender: den delade kunde inte läsas'); return { kalendrar: [], fel: 'Kalendern svarar inte' }; }
  if (!k) return null;
  return {
    kalendrar: [{ namn: k.namn, dold: k.dold, handelser: hela ? k.handelser : k.handelser.filter(function (h) { return h.e >= nu - 2 * 864e5 && h.b <= nu + KALENDER_DAGAR_ * 864e5; }) }],
    fel: nu - k.t > KALENDER_GAMMAL_MS_ ? 'Telefonen som delar kalendern har inte hört av sig på två dygn' : null
  };
}

/** Vems arbetstider kalendern är ("Jessi jobb" → "Jessi"), eller null när den inte är en jobbkalender. */
function kalJobb_(kal) {
  var m = /^(\S+?)s?\s+jobb$/i.exec(String(kal.namn || '').trim());
  return m ? m[1] : null;
}
/** Passets text för den som läser (jag = 'niklas' | 'jessi'): "Jobbar" i den egna boken, "Jessi jobbar" hos den andra. Andra kalendrar får sin titel. */
function kalTitel_(kal, h, jag) {
  var vem = kalJobb_(kal), titel = h.titel || '';
  if (!vem) return titel || kal.namn || 'Upptaget';
  var egen = vem.toLowerCase() === jag;
  if (!titel || /^(arbetstid|arbete|arbetspass|arbetar|jobb|jobbar|pass)$/i.test(titel)) return egen ? 'Jobbar' : vem + ' jobbar';
  return egen ? titel : vem + ': ' + titel;
}

/** Kalendern ur den hemliga iCal-adressen, eller null när ingen adress är satt. */
function kalenderIcs_() {
  var url = prop_('KALENDER_ICS');
  if (!url) return null;
  var cache = CacheService.getScriptCache(), sparad = null;
  try { sparad = JSON.parse(cache.get('kalender:ics') || 'null'); } catch (e) { /* hämtas om */ }
  if (sparad && Date.now() - sparad.t < 10 * 60000) return sparad.data;
  var data;
  try {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: false });
    var text = res.getResponseCode() === 200 ? res.getContentText('UTF-8') : '';
    if (text.indexOf('BEGIN:VCALENDAR') < 0) throw new Error('svar ' + res.getResponseCode());
    var kal = kalTolka_(text);
    data = { kalendrar: [{ namn: kal.namn || 'Kalender', handelser: kalHandelser_(kal, Date.now() - 2 * 864e5, Date.now() + KALENDER_DAGAR_ * 864e5) }], fel: null };
  } catch (e) {
    // Felet loggas utan detaljer: UrlFetch skriver annars ut den hemliga adressen.
    console.error('kalender: kunde inte läsas');
    data = { kalendrar: (sparad && sparad.data.kalendrar) || [], fel: 'Kalendern svarar inte' };
  }
  try { cache.put('kalender:ics', JSON.stringify({ t: Date.now(), data: data }), 21600); } catch (e) { /* för stor: hämtas nästa gång */ }
  return data;
}

// ===== Mobil.js =====
/**
 * Mobilkontroll (Niklas 2026-12-25): uppdateringar, säkerhetskopior, egna widgetar och nya telefoner. Bara ägaren.
 * Allt om telefonerna ligger kvar i launcherns admin-backend och går via bygg-kroken (Launcher.js), så GK Admin
 * fungerar som förut bredvid. Hubben sparar bara anmälningar från nya telefoner.
 *
 * Ny telefon: launchern anmäler sig (doPost 'parkoppla', utan nyckel) med en egen slumpad hemlighet. Hubben sparar
 * hemlighetens SHA-256, aldrig hemligheten. Samma kod räknas fram ur den här och på telefonen. Först när ägaren
 * godkänt just den raden får den som kan visa hemligheten launcherns adress och en app-nyckel som bara gäller den enheten.
 *
 * Urval per enhet: en ny enhet får bara det ägaren kryssat i. Den har en egen läsnyckel till hubben, som hubben sparar som
 * SHA-256 ihop med delarna (FEED_ENHETER), så det bortvalda lämnar aldrig hubben. Nyckeln dras in när enheten kopplas från.
 * Enheter från före valet använder FEED_KEY och får allt, tills ägaren gör ett urval för dem.
 *
 * Ronnys platta (typ 'ronny', Niklas 2026-12-27) godkänns i samma lista men får inget härifrån. Ronnys backend frågar med
 * 'ronnykoppling' om plattans hemlighet är godkänd och lämnar själv ut Ronnys nyckel (Koppla.gs i Ronnyhub). Då sparas modell och tid
 * (RONNY_KOPPLADE), så att plattan syns bland enheterna även utan GK Launcher och Fjärrhjälp (Niklas 2026-12-28).
 */
var MOBIL_DELAR_ = Object.freeze(['el', 'sol', 'ekonomi', 'hemmet', 'kameror', 'kalender', 'paket', 'recept', 'luft', 'nyheter',
  'ronny', 'jobb', 'inkop', 'lappar', 'enheter', 'installningar', 'kopior']);   // samma som Delar.kt och DELAR i launcherns Code.gs
/** Ingår aldrig i "allt" (null): måste kryssas i för just den enheten (Niklas 2026-12-27, enheternas status är bara till ägaren). */
var MOBIL_VALJS_ = Object.freeze(['enheter']);
/**
 * Delar som kommit till efter att enheter fått ett eget urval, i ordning. Ny del = lägg den sist här. Nytt sedan urvalet sparades
 * slås på av sig självt på ägarens egna enheter, de med Enheternas status (mobilNyaDelar_). FEED_ENHETER har antalet som enheten känner till i n.
 */
var MOBIL_NYA_ = Object.freeze(['inkop', 'lappar']);
var PAR_BYGGE_ = 268;   // första bygget som förstår ett urval
var PAR_TECKEN_ = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // samma alfabet som Parkoppling.kt
var PAR_MAX_ = 12;
var PAR_TID_MS_ = 24 * 3600 * 1000;
var PAR_RONNY_MS_ = 3600 * 1000;   // så länge gäller ett godkännande av Ronnys platta

/** Koden på telefonen och i Mobilkontroll, t.ex. "K7M-2QX". */
function parKod_(hash) {
  var ut = '';
  for (var i = 0; i < 6; i++) ut += PAR_TECKEN_.charAt(parseInt(hash.substr(i * 2, 2), 16) % PAR_TECKEN_.length);
  return ut.slice(0, 3) + '-' + ut.slice(3);
}

function parLas_() {
  var l = [];
  try { l = JSON.parse(prop_('PARKOPPLA') || '[]'); } catch (e) { l = []; }
  var nu = Date.now();
  return l.filter(function (r) { return r && nu - r.sedd < PAR_TID_MS_; });
}

/** Läser, ändrar och sparar listan utan att två anrop skriver över varandra. */
function parAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var l = parLas_(), ut = fn(l);
    PropertiesService.getScriptProperties().setProperty('PARKOPPLA', JSON.stringify(l));
    return ut;
  } finally { lock.releaseLock(); }
}

/** Telefonens anmälan och fråga (Parkoppling.kt). Svaret innehåller nycklar bara för en godkänd anmälan. */
function feedParkoppla_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig anmälan');
  var hash = sha256Hex_(hemlig);
  if (req.klar) {
    parAndra_(function (l) { for (var i = l.length - 1; i >= 0; i--) if (l[i].hash === hash && l[i].status === 'godkand') l.splice(i, 1); });
    return { status: 'klar' };
  }
  var nu = Date.now(), rad = parLas_().filter(function (r) { return r.hash === hash; })[0];
  if (!rad || nu - rad.sedd > 60000) {
    var id = String(req.id || '');
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw httpError_(400, 'Ogiltig anmälan');
    rad = parAndra_(function (l) {
      var r = l.filter(function (x) { return x.hash === hash; })[0];
      if (!r) {
        if (l.length >= PAR_MAX_) {
          // Nekade rader ger plats åt nya. Väntande trängs aldrig undan av någon annan.
          var n = -1;
          l.forEach(function (x, i) { if (n < 0 && x.status === 'nekad') n = i; });
          if (n < 0) throw httpError_(429, 'För många telefoner väntar redan i Mobilkontroll');
          l.splice(n, 1);
        }
        r = { hash: hash, id: id, status: 'vantar', skapad: nu };
        if (req.typ === 'ronny') r.typ = 'ronny';   // sätts bara här, så att en godkänd rad aldrig kan byta sort
        l.push(r);
      }
      r.sedd = nu;
      r.modell = String(req.modell || 'Okänd enhet').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 60);
      r.platta = !!req.platta;
      r.bygge = Number(req.bygge) || null;
      return r;
    });
  }
  if (rad.typ === 'ronny') return { status: rad.status === 'godkand' && !parRonnyOk_(rad) ? 'gammal' : rad.status };
  if (rad.status !== 'godkand') return { status: rad.status };
  // Nyckeln hämtas först nu och sparas aldrig i hubben. egen = den gäller bara den här enheten.
  var svar = mobilHook_('mobilAppKey', { device: rad.id }), nyckel = svar.egen ? svar.appKey : null;
  if (!nyckel) throw httpError_(502, 'Launcherns backend har ingen app-nyckel');
  return { status: 'godkand', adminUrl: prop_('LAUNCHER_ADMIN_URL'), adminKey: nyckel };
}

function parRonnyOk_(r) { return r.typ === 'ronny' && r.status === 'godkand' && Date.now() - r.ok < PAR_RONNY_MS_; }
/** Ronnys backend frågar om plattan med den här hemligheten är godkänd. Svarar aldrig ja för en telefon. */
function feedRonnyKoppling_(req) {
  var hash = sha256Hex_(String(req.hemlig || ''));
  var rad = parLas_().filter(function (r) { return r.hash === hash && parRonnyOk_(r); })[0];
  if (!rad) return { godkand: false };
  try { ronnyKoppladeAndra_(rad.modell, true); } catch (e) { logJob_('mobil', 'FEL', 'Ronnys Hub i listan: ' + e.message); }   // kopplingen gäller ändå
  return { godkand: true, modell: rad.modell };
}

/** Plattor som har kopplats till Ronnys Hub med kod: [{ modell, t }]. En per modell, för plattan har inget eget id här. */
function ronnyKopplade_() {
  try { return JSON.parse(prop_('RONNY_KOPPLADE') || '[]') || []; } catch (e) { return []; }
}
function ronnyKoppladeAndra_(modell, med) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var kvar = ronnyKopplade_().filter(function (r) { return r.modell !== modell; });
    if (med) kvar.unshift({ modell: modell, t: Date.now() });
    PropertiesService.getScriptProperties().setProperty('RONNY_KOPPLADE', JSON.stringify(kvar.slice(0, 12)));
  } finally { lock.releaseLock(); }
}

/** { enhetens id: { h: läsnyckelns SHA-256, d: valda delar eller null = allt } } */
function feedEnheter_() {
  try { return JSON.parse(prop_('FEED_ENHETER') || '{}') || {}; } catch (e) { return {}; }
}
function feedEnheterAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = feedEnheter_();
    fn(alla);
    var text = JSON.stringify(alla);
    if (text.length > 8900) throw httpError_(400, 'För många enheter med eget urval');
    PropertiesService.getScriptProperties().setProperty('FEED_ENHETER', text);
  } finally { lock.releaseLock(); }
}
function mobilDelar_(v) { return Array.isArray(v) ? MOBIL_DELAR_.filter(function (d) { return v.indexOf(d) >= 0; }) : null; }
function nyLasnyckel_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

/** Ändra vad en enhet får. Hubbens spärr sätts först, sedan får launcherns backend veta det. */
function mobilSattDelar_(device, delar) {
  device = String(device || '');
  delar = mobilDelar_(delar);
  if (feedEnheter_()[device]) {
    feedEnheterAndra_(function (alla) { if (alla[device]) { alla[device].d = delar; alla[device].n = MOBIL_NYA_.length; } });
    return mobilHook_('mobilDelar', { device: device, delar: delar });
  }
  if (!delar) return mobilHook_('mobilDelar', { device: device, delar: null });
  // Första urvalet för en äldre enhet: FEED_KEY byts mot en egen nyckel, som enheten hämtar vid nästa synk.
  var nyckel = nyLasnyckel_(), svar = mobilHook_('mobilDelar', { device: device, delar: delar, hubKey: nyckel });
  feedEnheterAndra_(function (alla) { alla[device] = { h: sha256Hex_(nyckel), d: delar, n: MOBIL_NYA_.length }; });
  return svar;
}

/**
 * Slår på nya delar på ägarens egna enheter med eget urval (Niklas 2026-12-29: Inköpslista och Lappar gick inte att välja). Andra enheter
 * med urval rörs aldrig, och det som valts bort efter att delen kom stannar bortvalt. En ny del som är ikryssad men som en för gammal
 * backend i launchern släppt skickas igen. Går det inte prövas det igen, högst var tionde minut. Svarar med Mobilkontrolls lista.
 */
function mobilNyaDelar_(mobil) {
  var alla = feedEnheter_(), cache = CacheService.getScriptCache(), antal = MOBIL_NYA_.length;
  (mobil.phones || []).slice().forEach(function (p) {
    var e = alla[p.id];
    if (!e || !Array.isArray(e.d) || !Array.isArray(p.delar) || p.franko) return;
    var egen = e.d.indexOf('enheter') >= 0, nya = egen ? MOBIL_NYA_.slice(e.n || 0) : [];
    var ska = mobilDelar_(e.d.concat(nya));
    var saknas = MOBIL_NYA_.filter(function (d) { return ska.indexOf(d) >= 0 && p.delar.indexOf(d) < 0; });
    if (!saknas.length && !(egen && (e.n || 0) < antal) || cache.get('mobil:nya:' + p.id)) return;
    cache.put('mobil:nya:' + p.id, '1', 600);
    try {
      if (saknas.length) {
        var svar = mobilHook_('mobilDelar', { device: p.id, delar: ska }).mobil;
        var fick = (svar.phones.filter(function (x) { return x.id === p.id; })[0] || {}).delar || [];
        mobil = svar;
        if (saknas.some(function (d) { return fick.indexOf(d) < 0; })) return;   // launcherns backend är inte publicerad än
      }
      feedEnheterAndra_(function (l) { if (l[p.id] && String(l[p.id].d) === String(e.d)) { l[p.id].d = ska; l[p.id].n = antal; } });
      if (saknas.length) logJob_('mobil', 'OK', 'Nya delar på ' + p.name + ': ' + saknas.join(', '));
    } catch (err) { logJob_('mobil', 'FEL', 'Nya delar: ' + err.message); }
  });
  return mobil;
}

function mobilKopplaFran_(device) {
  device = String(device || '');
  var svar = mobilHook_('mobilKopplaFran', { device: device });
  feedEnheterAndra_(function (alla) { delete alla[device]; });
  return svar;
}

/** Nycklar till enheter som inte finns kvar i launcherns lista dras in. */
function feedStada_(phones) {
  var kvar = {}, alla = feedEnheter_();
  phones.forEach(function (p) { kvar[p.id] = true; });
  if (Object.keys(alla).some(function (id) { return !kvar[id]; }))
    feedEnheterAndra_(function (l) { Object.keys(l).forEach(function (id) { if (!kvar[id]) delete l[id]; }); });
}

function mobilHook_(op, extra) {
  var body = launcherHookRaw_(op, extra);
  if (!body.ok) throw httpError_(502, launcherFel_(body.error));
  return body;
}

/** Webbens åtgärd → op i launcherns bygg-krok och fälten som får följa med. */
var MOBIL_OPS_ = Object.freeze({
  las: ['mobil', []],
  stabil: ['mobilStable', ['versionCode']],
  enhet: ['mobilPhone', ['device', 'name', 'channel', 'update', 'ownWidgets']],
  policy: ['mobilPolicy', ['update']],
  kopia: ['mobilBackup', ['device']],
  aterstall: ['mobilRestore', ['device', 'id']],
  avbryt: ['mobilCancel', ['device']],
  felsok: ['mobilFelsok', ['device', 'pa', 'min']],   // trådlös felsökning i valt antal minuter, bara på en enhet som fått behörigheten med kabel
  kopiaNamn: ['mobilBackupName', ['id', 'name']],
  kopiaTaBort: ['mobilBackupDelete', ['id']],
  visning: ['mobilPreview', ['device']],
  kopiaVisa: ['mobilBackupView', ['id']],   // skärmarna i en viss kopia, innan den återställs
  backend: ['mobilBackend', []],
  backendPublicera: ['mobilBackendPublish', []]
});

function apiMobil_(session, params) {
  requireOwner_(session);
  params = params || {};
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false, nya: [] };
  var gor = String(params.gor || 'las');
  // Mobilkontroll frågar var tjugonde sekund: ringarna runt enheterna följer med i samma svar
  if (gor === 'nya') return Object.assign({ nya: parVy_(), ronnyhub: ronnyKopplade_() }, params.medHjalp ? { hjalp: hjalpVy_().enheter } : {});
  if (gor === 'modeller') return { modeller: modellerSlaUpp_(params.modeller) };
  if (gor === 'godkann' || gor === 'neka') return mobilSvaraNy_(session, gor, params);
  if (gor === 'ronnyBort') {   // bara raden i listan, plattan behåller Ronnys sida
    ronnyKoppladeAndra_(String(params.modell || ''), false);
    logJob_('mobil', 'OK', 'Ronnys Hub borttagen ur listan: ' + String(params.modell || '').slice(0, 60) + ' (' + session.user + ')');
    return { configured: true, nya: parVy_(), ronnyhub: ronnyKopplade_() };
  }
  if (gor === 'delar' || gor === 'kopplaFran') {
    var s = gor === 'delar' ? mobilSattDelar_(params.device, params.delar) : mobilKopplaFran_(params.device);
    logJob_('mobil', 'OK', gor + ' (' + session.user + ')');
    return { configured: true, mobil: s.mobil ? saviddenMarkera_(s.mobil) : s.mobil, nya: parVy_() };
  }
  if (gor === 'apk') {   // länk till ett bygge åt Fjärrhjälp. Gäller i fem minuter och bara den filen, loggas inte
    var apk = launcherApk_(Number(params.versionCode) || 0, params.hjalp);
    if (!apk || !apk.url) throw httpError_(400, 'Publicera backend först, i kortet Bygge och backend');
    logJob_('mobil', 'OK', 'apk b' + apk.versionCode + ' (' + session.user + ')');
    return { apk: apk };
  }
  if (gor === 'appen') {   // ska Savidden eller Samtal ligga på enheten? (Savidden.js)
    var medApp = saviddenSatt_(params.device, params.pa, params.app);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen ' + (params.pa === true ? 'på' : 'av') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(medApp), nya: parVy_() };
  }
  if (gor === 'appenNu') {   // knappen Uppdatera nu i rutan Savidden-appen
    var nuMobil = saviddenNu_(String(params.device || ''), params.app);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen uppdateras nu (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(nuMobil), nya: parVy_() };
  }
  if (gor === 'appOm') {   // avinstallera, installera om, återställ eller behåll ren (appomBe_ i Savidden.js)
    var omMobil = appomBe_(String(params.device || ''), params.app, String(params.vad || ''), params.utan === true);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen: ' + String(params.vad) + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(omMobil), nya: parVy_(), hjalp: hjalpVy_().enheter };
  }
  if (gor === 'prio') {   // rutan Prioriterad Beta i kortet Enheter (Savidden.js)
    var prioMobil = prioSatt_(String(params.device || ''), params.pa);
    logJob_('mobil', 'OK', 'prioriterad beta ' + (params.pa === true ? 'på' : 'av') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(prioMobil), nya: parVy_() };
  }
  if (gor === 'tvinga') {   // knappen Installera nu i kortet Enheter (hjalpTvingaNu_)
    var tv = hjalpTvingaNu_(String(params.device || ''));
    logJob_('mobil', 'OK', 'installera b' + tv.kod + ' nu (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(tv.mobil), nya: parVy_(), hjalp: hjalpVy_().enheter };
  }
  if (gor === 'betaTid') {   // Beta på alla i fem timmar, eller tillbaka till standard direkt (Kanal.js)
    var tidMobil = params.pa === true ? kanalStart_() : kanalSlut_();
    hjalpByggen_(tidMobil); enheterSpara_(tidMobil);
    logJob_('mobil', 'OK', (params.pa === true ? 'Beta på alla enheter i fem timmar' : 'Alla enheter till sin standard') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(tidMobil), nya: parVy_() };
  }
  if (!Object.prototype.hasOwnProperty.call(MOBIL_OPS_, gor)) throw httpError_(400, 'Okänd åtgärd');
  if (gor === 'enhet' && params.channel !== undefined && kanalStandard_(String(params.device || ''), params.channel)) gor = 'las';
  var def = MOBIL_OPS_[gor], extra = {};
  def[1].forEach(function (k) { if (params[k] !== undefined) extra[k] = params[k]; });
  var svar = mobilHook_(def[0], extra);
  // Skicka ut nu (Niklas 2026-12-27): det stabila bygget går ut till våra enheter direkt. Utan direkt väntar det till fredag (hjalpLauncher_).
  var direkt = gor === 'stabil' && params.direkt === true && Number(params.versionCode) > 0;
  if (direkt) PropertiesService.getScriptProperties().setProperty('HJALP_NU', JSON.stringify({ k: Number(params.versionCode), t: Date.now() + 86400000, d: {} }));
  else if (gor === 'stabil') {
    PropertiesService.getScriptProperties().deleteProperty('HJALP_NU');
    PropertiesService.getScriptProperties().setProperty('HJALP_STABIL', JSON.stringify({ k: Number(params.versionCode) || 0, t: Date.now() }));
  }
  // Begäran om trådlös felsökning gäller i en timme. Launchern sover ofta, så Fjärrhjälp på samma enhet får väcka den när ADB ska på.
  // När ADB ska av stänger Fjärrhjälp den själv (från 1.17): att väcka launchern kräver ADB, så då slogs den på igen.
  if (gor === 'felsok' && /^[0-9a-f]{16}$/.test(params.hjalp || '')) CacheService.getScriptCache().put('hj:v:' + params.hjalp, params.pa === true ? 'pa' : 'av', 3600);
  if (gor === 'las' && svar.mobil) { feedStada_(svar.mobil.phones || []); svar.mobil = mobilNyaDelar_(svar.mobil); }
  if (gor === 'backendPublicera') CacheService.getScriptCache().removeAll(Object.keys(feedEnheter_()).map(function (id) { return 'mobil:nya:' + id; }));
  if (svar.mobil) { hjalpByggen_(svar.mobil); enheterSpara_(svar.mobil); }   // byten av kanal och nya byggen gäller direkt
  if (gor !== 'las' && gor !== 'visning' && gor !== 'kopiaVisa' && gor !== 'backend') logJob_('mobil', 'OK', gor + ' (' + session.user + ')');
  return { configured: true, direkt: direkt, mobil: svar.mobil ? saviddenMarkera_(svar.mobil) : null, visning: svar.preview || null, kopia: svar.view || null, backend: svar.backend || null, nya: parVy_(), ronnyhub: ronnyKopplade_(), modeller: modellVy_() };
}

/**
 * Modellnamn ur Googles öppna enhetslista ("OnePlus CPH2653" -> "OnePlus 13"). Listan hämtas hel, så inget om enheterna skickas
 * till Google. Svaret sparas i Script Property MODELLNAMN: { modell: [namn, tid] }, tomt namn = finns inte i listan.
 */
var MODELLISTA_ = 'https://storage.googleapis.com/play_public/supported_devices.csv';
function modellerSparade_() {
  try { return JSON.parse(prop_('MODELLNAMN') || '{}') || {}; } catch (e) { return {}; }
}
/** Ett uppslag per modell. En modell som saknades prövas igen efter en vecka, för nya telefoner kommer in i listan efter hand. */
function modellVy_() {
  var alla = modellerSparade_(), ut = {}, grans = Date.now() - 7 * 86400000;
  Object.keys(alla).forEach(function (m) { if (alla[m][0] || alla[m][1] > grans) ut[m] = alla[m][0]; });
  return ut;
}
function modellerSlaUpp_(lista) {
  var klara = modellVy_(), sok = (Array.isArray(lista) ? lista : []).filter(function (m, i, l) {
    return typeof m === 'string' && /^[\w .+()\/-]{2,60}$/.test(m) && !Object.prototype.hasOwnProperty.call(klara, m) && l.indexOf(m) === i;
  }).slice(0, 12);
  if (!sok.length) return klara;
  var svar = UrlFetchApp.fetch(MODELLISTA_, { muteHttpExceptions: true });
  if (svar.getResponseCode() !== 200) throw httpError_(502, 'Enhetslistan svarar inte');
  var text = svar.getContentText('UTF-16'), nya = {};
  if (text.indexOf('"Pixel 8"') < 0) throw httpError_(502, 'Enhetslistan gick inte att läsa');   // hellre inget svar än att allt sparas som okänt
  sok.forEach(function (m) { nya[m] = [modellIListan_(text, m), Date.now()]; });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = Object.assign(modellerSparade_(), nya);
    Object.keys(alla).sort(function (a, b) { return alla[b][1] - alla[a][1]; }).slice(60).forEach(function (m) { delete alla[m]; });
    PropertiesService.getScriptProperties().setProperty('MODELLNAMN', JSON.stringify(alla));
  } finally { lock.releaseLock(); }
  return modellVy_();
}
/** Raderna är "märke","namn","enhet","modell". Samma modellkod kan finnas hos flera märken, då gäller telefonens eget. */
function modellIListan_(text, modell) {
  var delat = modell.indexOf(' '), marke = modell.slice(0, Math.max(0, delat)).toLowerCase(), traff = '';
  var koder = [modell.slice(delat + 1), modell];
  for (var k = 0; k < 2 && !traff; k++) {
    var slut = ',"' + koder[k] + '"', i = -1;
    while ((i = text.indexOf(slut, i + 1)) >= 0) {
      var efter = text.charAt(i + slut.length);
      if (efter && efter !== '\r' && efter !== '\n') continue;
      var f = text.slice(text.lastIndexOf('\n', i) + 1, i).split('","'), namn = String(f[1] || '').trim().slice(0, 60);
      if (!namn || namn === koder[k]) continue;
      if (f[0].replace('"', '').toLowerCase() === marke) return namn;
      traff = traff || namn;
    }
  }
  return traff;
}

function parVy_() {
  return parLas_().filter(function (r) { return r.status !== 'nekad'; }).map(function (r) {
    return { ref: r.hash.slice(0, 16), kod: parKod_(r.hash), modell: r.modell, platta: r.platta, typ: r.typ || '', bygge: r.bygge, status: r.status, skapad: r.skapad, sedd: r.sedd };
  });
}

/**
 * Någon annans telefon (Övriga enheter i Fjärrhjälp) börjar på Stabil även i launchern, som annars har Beta som förval (Niklas 2026-12-27).
 * Körs en gång, när telefonen kopplas eller läggs i gruppen, så att kanalen går att byta för hand efteråt. Enheterna paras ihop på modell:
 * har någon av våra eller två telefoner samma modell rörs inget. Svarar launcherns lista efter bytet, annars null.
 */
function mobilOvrigStabil_(modell, phones) {
  var lika = function (m) { return String(m || '').trim().toLowerCase() === String(modell || '').trim().toLowerCase(); };
  try {
    var alla = hjalpLas_('HJALP_ENHETER', {}), hj = Object.keys(alla).filter(function (id) { return alla[id].status === 'godkand' && lika(alla[id].modell); });
    if (!modell || !hj.length || hj.some(function (id) { return alla[id].grupp !== 'ovriga'; })) return null;
    var tel = (phones || mobilHook_('mobil').mobil.phones || []).filter(function (p) { return !p.sekundar && lika(p.model); });
    if (tel.length !== 1 || tel[0].channel === 'stabil') return null;
    var ny = mobilHook_('mobilPhone', { device: tel[0].id, channel: 'stabil' }).mobil || null;
    if (ny) { hjalpByggen_(ny); enheterSpara_(ny); }
    logJob_('mobil', 'OK', 'Stabil som förval för ' + modell);
    return ny;
  } catch (x) { logJob_('mobil', 'FEL', 'Stabil som förval: ' + x.message); return null; }   // godkännandet gäller ändå
}

function mobilSvaraNy_(session, gor, params) {
  var ref = String(params.ref || '');
  if (!/^[0-9a-f]{16}$/.test(ref)) throw httpError_(400, 'Okänd anmälan');
  var rad = parAndra_(function (l) {
    var r = l.filter(function (x) { return x.hash.slice(0, 16) === ref; })[0];
    if (!r) throw httpError_(404, 'Anmälan finns inte kvar');
    if (gor === 'godkann' && r.status === 'nekad') throw httpError_(400, 'Anmälan är redan nekad');
    if (gor === 'godkann' && r.typ !== 'ronny' && !(r.bygge >= PAR_BYGGE_)) throw httpError_(400, 'Enheten behöver bygge ' + PAR_BYGGE_ + ' eller nyare');
    if (gor === 'neka') r.status = 'nekad';
    else if (r.typ === 'ronny') { r.status = 'godkand'; r.ok = Date.now(); }
    return r;
  });
  var ronny = rad.typ === 'ronny';
  if (gor === 'godkann' && !ronny) {
    // Enheten läggs upp med sina egna nycklar och sitt urval innan anmälan räknas som godkänd. En för gammal backend svarar med fel här.
    var delar = mobilDelar_(params.delar) || [], nyckel = nyLasnyckel_();
    var svar = mobilHook_('mobilNy', { device: rad.id, modell: rad.modell, name: String(params.name || '').trim().slice(0, 60), delar: delar, hubKey: nyckel });
    feedEnheterAndra_(function (alla) { alla[rad.id] = { h: sha256Hex_(nyckel), d: delar, n: MOBIL_NYA_.length }; });
    parAndra_(function (l) { l.forEach(function (x) { if (x.hash === rad.hash) x.status = 'godkand'; }); });
  }
  logJob_('mobil', 'OK', (gor === 'godkann' ? 'Ny enhet godkänd: ' : 'Ny enhet nekad: ') + (ronny ? 'Ronnys Hub på ' : '') + rad.modell + ' ' + parKod_(rad.hash) + ' (' + session.user + ')');
  var out = { configured: true, nya: parVy_() };
  if (gor === 'godkann' && !ronny) {
    var mobil = svar.mobil && mobilOvrigStabil_(rad.modell, svar.mobil.phones) || svar.mobil;
    out.mobil = mobil ? saviddenMarkera_(mobil) : mobil;
  }
  return out;
}

// ===== Enheter.js =====
/**
 * Enheternas status till launcherns widget Enheter (Niklas 2026-12-27), action "enheter". Samma uppgifter som kortet Uppkopplade enheter
 * i web/mobil.js, bara läsning och utan platser, nycklar och enhets-id:n. Lämnas bara till en enhet där delen är ikryssad i
 * Mobilkontroll (MOBIL_VALJS_ i Mobil.js).
 *
 * Launcherns lista är långsam och läses om högst var tionde minut, Fjärrhjälps läge ligger i hubben och är alltid färskt.
 */
var ENHETER_CACHE_ = 'en:tel', ENHETER_FARSK_MS_ = 10 * 60000;

/** Det widgeten behöver ur launcherns lista. Kallas även när Mobilkontroll har läst den. */
function enheterSpara_(m) {
  var kopior = {};
  (m.backups || []).forEach(function (b) { if (!kopior[b.deviceId]) kopior[b.deviceId] = b.created; });   // nyaste först
  var v = {
    tid: Date.now(), stabil: Number(m.stable) || 0, regel: m.policy || {},
    ny: (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0),
    tel: (m.phones || []).map(function (p) {
      return { id: p.id, namn: p.name, modell: p.model, sedd: p.seen ? new Date(p.seen).getTime() || 0 : 0, batteri: p.battery, laddar: !!p.charging, bygge: Number(p.versionCode) || 0,
        android: p.android, kanal: p.channel === 'stabil' ? 'stabil' : 'beta', regel: p.update || null, sekundar: !!p.sekundar, franko: !!p.franko, felsok: p.felsok || null,
        kopia: kopior[p.id] ? new Date(kopior[p.id]).getTime() || 0 : 0 };
    })
  };
  CacheService.getScriptCache().put(ENHETER_CACHE_, JSON.stringify(v), 21600);
  return v;
}

/** Svarar launchern inte används den förra listan, upp till sex timmar gammal. */
function enheterLas_() {
  var sparad = null;
  try { sparad = JSON.parse(CacheService.getScriptCache().get(ENHETER_CACHE_) || 'null'); } catch (e) { /* läses om */ }
  if (sparad && Date.now() - sparad.tid < ENHETER_FARSK_MS_) return sparad;
  try { return enheterSpara_(mobilHook_('mobil').mobil); } catch (e) { if (sparad) return sparad; throw e; }
}

/** Telefonen anger "OnePlus CPH2653". Namnen finns i web/enheter/modeller.json, annars i det hubben själv har slagit upp. */
function enheterModeller_(modeller) {
  var cache = CacheService.getScriptCache(), namn = {}, egna = modellVy_();
  try { namn = JSON.parse(cache.get('en:modell') || '{}') || {}; } catch (e) { /* läses om */ }
  if (modeller.some(function (m) { return namn[m] === undefined; })) {
    try {
      var r = UrlFetchApp.fetch('https://grutek.github.io/savidden-hub/enheter/modeller.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) {
        var alla = JSON.parse(r.getContentText()), har = function (k) { return Object.prototype.hasOwnProperty.call(alla, k) ? alla[k] : ''; };
        namn = {};
        modeller.forEach(function (m) { namn[m] = har(m.replace(/^\S+\s+/, '')) || har(m); });
        cache.put('en:modell', JSON.stringify(namn), 21600);
      }
    } catch (e) { /* modellkoden visas så länge */ }
  }
  return function (m) { return namn[m] || egna[m] || m || 'Okänd modell'; };
}

function enheterPlatta_(text) { return /pad|tab|platta|surf|\bopd\d{3,4}|\bsm-[tx]\d|\btb-?[a-z]?\d{3}/i.test(text); }

/** Bygget enheten väntar på, som nasta() i web/mobil.js: { mal } eller { bra: true }. */
function enheterNasta_(p, bygge, d) {
  var mal = p.kanal === 'stabil' ? d.stabil : d.ny, tak = (p.regel || d.regel).maxVersionCode;
  if (!bygge || !mal || bygge > mal) return {};
  return bygge === mal ? { bra: true } : tak && mal > tak ? {} : { mal: mal };
}

/** Kort text om något hindrar Fjärrhjälp, samma villkor som brist() i web/hjalp.js. */
function enheterBrist_(e) {
  var l = e.lage;
  return !e.av && l && (!l.behorig || l.sovNat || l.adbFel || l.batteriUndantag === false || !l.remsa) ? 'Fjärrhjälp behöver ses över' : '';
}

/** Röd när någon styr enheten, orange när ADB är på, som ring() i web/hjalp.js och web/mobil.js. */
function enheterRing_(p, e, nu) {
  var l = e && e.lage, f = p && p.felsok;
  if (e && e.styr) return { ring: 'styrs', ringText: e.styr === 'dator' ? 'Datorn arbetar på enheten' : 'Fjärrstyrs från hubben' };
  var adb = l && l.adb && nu - l.tid < (l.nasta || 180) * 1000 + 180000 || f && !f.vantar && f.till > nu && (f.pa || f.stoppas);
  return adb ? { ring: 'adb', ringText: 'ADB är på' } : {};
}

/** egenId = enheten som frågar, den märks med egen. */
function feedEnheterStatus_(egenId) {
  var d = enheterLas_(), nu = Date.now(), senasteHjalp = (hjalpVersion_() || {}).kod || 0, tagna = {}, rader = [];
  var hj = hjalpVy_().enheter.filter(function (e) { return e.status === 'godkand'; });
  var lika = function (a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); };
  var namnPa = enheterModeller_(d.tel.concat(hj).map(function (x) { return String(x.modell || ''); }).filter(Boolean));

  function rad(p, e) {
    var l = e && e.lage, appar = l && l.appar || {}, h = l ? l.tid : e && e.sedd || 0, t = p ? p.sedd : 0, senast = Math.max(h, t), ur = l && h >= t && l.batteri >= 0;
    var modell = namnPa(String((p || e).modell || '')), namn = p ? p.namn : e.namn || modell;
    // Launchern hör sällan av sig med släckt skärm. Fjärrhjälp vet vilket bygge som är inlagt.
    var bygge = Math.max(p ? p.bygge : 0, p && Number(appar[HJALP_GK_]) || 0), nasta = p ? enheterNasta_(p, bygge, d) : {}, hjalp = Number(appar[HJALP_APP_]) || 0;
    return Object.assign({
      namn: namn, modell: modell, platta: enheterPlatta_((p || e).modell + ' ' + modell + ' ' + namn), egen: !!p && p.id === egenId,
      kanal: p ? p.kanal : e.grupp === 'ronny' ? e.kanal : '',
      senast: senast, uppeTill: senast + Math.max(15 * 60000, l ? (l.nasta || 180) * 1000 + 180000 : 0),
      batteri: ur ? l.batteri : p && p.batteri != null ? p.batteri : null, laddar: ur ? !!l.laddar : !!(p && p.laddar),
      bygge: bygge || null, vantar: nasta.mal || null, senaste: !!nasta.bra, ronnyhub: !p && Number(appar[HJALP_RONNY_]) || null,
      hjalp: hjalp || null, hjalpVantar: hjalp && senasteHjalp > hjalp ? senasteHjalp : null,
      android: String(p && p.android || l && l.android || '').replace(/\s*\(.*/, ''), kopia: p ? p.kopia || null : null,
      obs: p && p.franko ? 'Kopplas från' : e ? enheterBrist_(e) : ''
    }, enheterRing_(p, e, nu));
  }

  // En rad per apparat: ett extra konto på samma platta är ingen egen apparat, men om det är det som frågar är plattan ändå den egna.
  var egen = d.tel.filter(function (p) { return p.id === egenId; })[0];
  d.tel.filter(function (p) {
    return !p.sekundar || !d.tel.some(function (q) { return !q.sekundar && lika(q.modell, p.modell); });
  }).forEach(function (p) {
    var traff = hj.filter(function (e) { return p.modell && lika(e.modell, p.modell); }), vara = traff.filter(function (e) { return e.grupp !== 'ronny'; });
    if (vara.length) traff = vara;
    var e = traff.length === 1 ? traff[0] : null;   // två av samma modell: gissa inte
    if (e) tagna[e.id] = true;
    if (e && e.grupp === 'ovriga' && p.id !== egenId) return;   // någon annans telefon visas inte på våra
    var r = rad(p, e);
    if (egen && egen.sekundar && lika(egen.modell, p.modell)) r.egen = true;
    rader.push(r);
  });
  // Ronnys platta har ingen GK Launcher och finns bara i Fjärrhjälp
  hj.forEach(function (e) {
    if (!tagna[e.id] && e.grupp !== 'ovriga' && (e.grupp === 'ronny' || !d.tel.some(function (p) { return lika(p.modell, e.modell); }))) rader.push(rad(null, e));
  });
  return { asOf: nu, enheter: rader };
}

// ===== Fjarrhjalp.js =====
/**
 * Fjärrhjälp (Niklas 2026-12-26): appen i hjalpapp/ på Ronnys platta (och senare våra enheter) hämtar uppdrag härifrån, kör dem via plattans egen ADB
 * och skickar svaret tillbaka. Bara ägaren. Webbdelen är web/hjalp.js.
 *
 * Hubben är bara en brevlåda. Varje uppdrag signeras i ägarens webbläsare med en nyckel som ligger här krypterad med ägarens
 * lösenfras, och appen kontrollerar signaturen. Den som bara kommer åt hubben kan alltså inte styra en enhet. Text som ska
 * skrivas på enheten (t.ex. ett lösenord) är dessutom krypterad med enhetens egen nyckel.
 *
 * Script Properties: HJALP_NYCKEL (krypterad signeringsnyckel), HJALP_ENHETER, HJALP_KO (uppdrag som väntar).
 * Svar och skärmbilder ligger bara i cachen: bilder i 15 minuter, text i en timme. De skrivs aldrig till loggen eller Drive.
 */
var HJALP_MAX_ = 8;
var HJALP_BIT_ = 90000;

function hjalpLas_(nyckel, dflt) { try { return JSON.parse(prop_(nyckel) || '') || dflt; } catch (e) { return dflt; } }
function hjalpAndra_(nyckel, dflt, fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var v = hjalpLas_(nyckel, dflt), ut = fn(v), text = JSON.stringify(v);
    if (text.length > 8900) throw httpError_(400, 'För mycket väntar redan, prova igen när enheten hämtat det');
    PropertiesService.getScriptProperties().setProperty(nyckel, text);
    return ut;
  } finally { lock.releaseLock(); }
}
/** Flera av fjärrhjälpens värden i ett enda anrop till Script Properties. */
function hjalpLasAlla_() {
  var alla = PropertiesService.getScriptProperties().getProperties();
  var las = function (nyckel, dflt) { try { return JSON.parse(alla[nyckel] || '') || dflt; } catch (e) { return dflt; } };
  las.alla = alla;   // texterna, till fbVag_ och fbPush_
  return las;
}
function hjalpText_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, n); }

/** Hälsokollens sparade läge och vad den har rättat, ur appens fråga. null när den är av. */
function hjalpHalsa_(h) {
  if (!h || typeof h !== 'object') return null;
  return { mal: hjalpText_(h.mal, 200), tid: Number(h.tid) || 0, logg: (Array.isArray(h.logg) ? h.logg : []).slice(0, 5).map(function (r) { return { t: Number(r && r.t) || 0, vad: hjalpText_(r && r.vad, 240) }; }) };
}

/** Versionerna av våra egna appar, sparade så att hubben kan visa de senast kända när enheten har varit tyst i över sex timmar (Niklas 2026-12-29). */
function hjalpKand_(appar) {
  var ut = {};
  [HJALP_APP_, HJALP_GK_, SAVIDDEN_APP_, HJALP_INLAGDA_.telefon.paket].forEach(function (a) { var v = Number((appar || {})[a]) || 0; if (v > 0) ut[a] = v; });
  return ut;
}

/** Appens fråga. En okänd enhet får bara vänta tills ägaren godkänt den. */
function fjarrhjalp_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig enhet');
  var hash = sha256Hex_(hemlig), id = hash.slice(0, 16), cache = CacheService.getScriptCache(), nu = Date.now();
  var e = hjalpLas_('HJALP_ENHETER', {})[id];
  var kand = hjalpKand_(req.appar);
  if (!e || e.h !== hash || nu - (e.sedd || 0) > 3600000 || JSON.stringify(e.kand || {}) !== JSON.stringify(kand)) {
    if (!e) feedRateLimit_('hjalpny', 120);
    var rsa = String(req.rsa || '');
    if (!/^[A-Za-z0-9+\/=]{300,500}$/.test(rsa)) throw httpError_(400, 'Ogiltig enhet');
    e = hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      Object.keys(alla).forEach(function (k) { if (alla[k].status === 'vantar' && nu - alla[k].sedd > 24 * 3600000) delete alla[k]; });
      if (!alla[id]) {
        if (Object.keys(alla).length >= HJALP_MAX_) throw httpError_(429, 'För många enheter');
        alla[id] = { h: hash, status: 'vantar', rsa: rsa, modell: hjalpText_(req.modell, 60) };
      }
      alla[id].sedd = nu;
      var rh = Number((req.appar || {})[HJALP_RONNY_]) || 0;   // så att Ronnys Hub står kvar bland enheterna när plattan har varit tyst i över sex timmar
      if (rh) alla[id].rh = rh; else delete alla[id].rh;
      alla[id].kand = kand;
      return alla[id];
    });
  }
  feedRateLimit_('hjalp:' + id, 1500);
  // Allt appens fråga läser ur cachen, i ett anrop i stället för upp till nio
  return medForhamtat_(['hj:a:', 'hj:fb:', 'hj:v:', 'hj:pr:', 'hj:u:', 'sv:p:', 'sv:nu:', 'te:p:', 'te:nu:', 'hj:i:'].map(function (k) { return k + id; }).concat('hj:ny', 'hj:gv', 'sv:ny', 'te:ny'), function () {
    return hjalpSvara_(req, id, e, cache, nu);
  });
}

function hjalpSvara_(req, id, e, cache, nu) {
  var ok = e.status === 'godkand', appar = {};
  Object.keys(req.appar || {}).slice(0, 8).forEach(function (a) { if (/^[\w.]{3,80}$/.test(a)) appar[a] = Number(req.appar[a]) || 0; });
  // Hur snart appen ska fråga igen: under hjälpen, när skärmen är tänd (från 1.8) och i vila
  var nasta = !ok ? 20 : e.av ? 900 : cacheText_('hj:a:' + id) ? 4 : req.skarm === true ? 60 : 180;
  if (ok && !e.av && e.grupp === 'ronny' && e.kanal === 'beta') nasta = Math.min(nasta, req.skarm === true ? 20 : 60);   // någon sitter vid plattan och väntar på nästa version
  if (ok && !e.av && !req.wifi) nasta = nasta === 4 ? 15 : 600;   // över mobilnät: Ronnys platta har lite data (Niklas 2026-12-27)
  cache.put('hj:s:' + id, JSON.stringify({ tid: nu, nasta: nasta, android: hjalpText_(req.android, 10), batteri: Number(req.batteri), laddar: !!req.laddar, wifi: !!req.wifi,
    behorig: !!req.behorig, remsa: !!req.remsa, batteriUndantag: req.batteriUndantag !== false,
    sovNat: req.sovNat === 1,   // OnePlus viloläge stänger av nätet, från 1.13
    adb: req.adb === true, styr: req.styr === 'hjalp' || req.styr === 'dator' ? req.styr : '',   // från 1.9
    prov: hjalpText_(req.prov, 120),   // provknappen för ringarna, från 1.18: "nummer:pa", "nummer:klar" eller ett fel
    ring: hjalpText_(req.ring, 60), medd: hjalpText_(req.medd, 60), halsa: hjalpHalsa_(req.halsa),   // signalen, meddelandet på skärmen och hälsokollen, från 1.19
    fb: Number(req.fb) || 0,   // 2 = lyssnar på Firebase, från 1.22
    autoFel: hjalpText_(req.autoFel, 200),   // appens egen uppdatering, från 1.15
    adbFel: hjalpText_(req.adbFel, 200), adbKollad: Number(req.adbKollad) || 0, appar: appar }), 21600);
  if (!ok) return { status: e.status, nasta: nasta };
  if (req.svar) hjalpTaSvar_(id, req.svar, cache);
  if (req.rapport) rapportTaLogg_(id, req.rapport);
  if (req.applista && ok && !e.av) apparTa_(id, req.applista);
  if (req.andra && !e.av) apparTaAndra_(id, req.andra);   // från 1.10
  var las = hjalpLasAlla_(), ut = { status: 'godkand', publik: las('HJALP_NYCKEL', {}).publik || '', nasta: nasta };   // efter det som sparats ovan
  if (e.av) return ut;   // avstängd i hubben: inga uppdrag, och enheten frågar bara en gång i kvarten
  fbEnhet_(id, e, req, ut, !!cacheText_('hj:a:' + id), las.alla);   // snabbvägen (Firebase.js)
  var appar = las('APPAR_LAGE', {}), jobb = las('HJALP_KO', []).filter(function (j) { return j.id === id && j.t > nu; })[0];
  var be = rapportBe_(id, las('RAPPORT_LAGE', {}));
  if (be) ut.rapport = be;   // Ronny har rapporterat ett fel (Felrapport.js)
  ut.applista = apparHar_(id, appar);   // appen svarar med listan om den har ändrats (Ronnyappar.js)
  ut.andra = apparHarAndra_(id, appar);
  if (e.grupp === 'ronny') ut.halsa = true;   // hälsokollen gäller bara Ronnys platta, och bara om ett läge är sparat med ett signerat uppdrag
  var adb = cacheText_('hj:v:' + id);   // ADB-knappen i Mobilkontroll: väck launchern (från 1.12) eller stäng av direkt (från 1.17)
  if (adb) { ut[adb === 'av' ? 'stang' : 'vack'] = true; cache.remove('hj:v:' + id); }
  var prov = cacheText_('hj:pr:' + id);
  if (prov) { ut.prov = Number(prov); cache.remove('hj:pr:' + id); }
  var wol = datorWol_(e, req, las, nu);   // väck byggdatorn, bara när Niklas har tryckt (Dator.js), från 1.25
  if (wol) { ut.wol = wol; ut.nasta = Math.min(ut.nasta, 15); }
  var ny = hjalpNy_(e, req, Number((req.appar || {})[HJALP_APP_]) || 0, las, nu);
  // Aldrig medan någon hjälper till. Att enheten bara är öppnad i Fjärrhjälp (hj:a) räknas inte: då dröjde b314 i tio minuter (Niklas 2026-12-27).
  var hjalps = cacheText_('hj:u:' + id) || req.styr === 'hjalp' || req.styr === 'dator';
  if (ny && !jobb && req.wifi && !hjalps) ut.ny = ny;
  if (req.om) appomSvar_(id, req.om, las, nu);
  if (!jobb && !ut.ny) { var om = appomUt_(id, e, req, las, nu); if (om) { ut.om = om; return ut; } }   // avinstallera eller installera om en app: ägaren har tryckt själv, inget annat samtidigt
  if (!jobb && !ut.ny) { var tv = hjalpTvinga_(id, e, req, nu); if (tv) ut.launcher = tv; }   // Installera nu, även mitt i en hjälp: ägaren har tryckt själv
  if (!jobb && !ut.ny && !ut.launcher && !hjalps) { var gk = hjalpLauncher_(id, e, req, las, nu); if (gk) ut.launcher = gk; }
  if (!jobb && !ut.ny) { var rh = hjalpRonny_(id, e, req, las, nu); if (rh && (rh.direkt || !hjalps)) ut.ronnyhub = rh; }
  if (!jobb && !ut.ny && !ut.launcher && !hjalps) { var sv = hjalpSavidden_(id, e, req, las); if (sv) ut.savidden = sv; }   // hubbens egen app (Savidden.js)
  if (!jobb && !ut.ny && !ut.launcher && !ut.savidden && !hjalps) { var te = hjalpSavidden_(id, e, req, las, 'telefon'); if (te) ut.telefon = te; }   // telefonappen Samtal
  if (jobb) { ut.p = jobb.p; ut.s = jobb.s; cache.put('hj:h:' + id + ':' + jobb.n, '1', 3600); }
  return ut;
}

/**
 * Appen håller sig själv uppdaterad från 1.15 (Niklas 2026-12-27). Våra enheter får en ny version direkt. Ronnys platta får den först när
 * den har gått ett dygn på någon av våra och ADB fungerat därefter: en trasig version där går inte att rätta på håll.
 * HJALP_PROV: kod, tid = när den först sågs hos oss, frisk = när den senast fungerade.
 */
var HJALP_APP_ = 'se.grutek.hjalp', HJALP_SIDA_ = 'https://grutek.github.io/savidden-hub/hjalp/', HJALP_DYGN_ = 24 * 3600000;

function hjalpVersion_() {
  var cache = CacheService.getScriptCache(), text = cacheText_('hj:ny');
  if (text === null) {
    text = '';
    try {
      var r = UrlFetchApp.fetch(HJALP_SIDA_ + 'version.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) text = r.getContentText();
    } catch (x) { /* nytt försök om tio minuter */ }
    cache.put('hj:ny', text, 600);
    delaText_('hj:ny', text);
  }
  try { var v = JSON.parse(text); return v.kod > 0 && /^[0-9a-f]{64}$/.test(v.sha256) ? { kod: Number(v.kod), sha256: v.sha256 } : null; } catch (x) { return null; }
}

function hjalpNy_(e, req, har, las, nu) {
  if (har < 15) return null;
  var v = hjalpVersion_(), prov = las('HJALP_PROV', {});
  if (!v) return null;
  if (e.grupp === 'vara' && har === v.kod) {
    var forsta = prov.kod !== v.kod, frisk = !forsta && req.behorig === true && !req.adbFel && Number(req.adbKollad) > prov.tid;
    if (forsta || frisk && nu - (prov.frisk || 0) > HJALP_DYGN_ / 8) hjalpAndra_('HJALP_PROV', {}, function (p) {
      if (p.kod !== v.kod) { p.kod = v.kod; p.tid = nu; p.frisk = 0; } else if (frisk) p.frisk = nu;
    });
  }
  if (har >= v.kod) return null;
  return e.grupp === 'vara' || e.kanal === 'beta' || prov.kod === v.kod && (prov.frisk || 0) - prov.tid >= HJALP_DYGN_ ? v : null;
}

/**
 * GK Launchers senaste stabila bygge läggs in en gång i veckan (Niklas 2026-12-27): fredag från klockan 20, när Niklas är hemma och kan
 * hjälpa till, med skärmen släckt och wifi. Går det inte då prövas igen lördag och söndag, klockan 9 till 20, aldrig på en vardag. Högst sex försök.
 * En enhet med ett nyare bygge lämnas i fred. Spärren i Mobilkontroll gäller. HJALP_VECKA: { enhet: { v: veckan, n: försök, k: klar } }.
 * En enhet på Beta får i stället varje nytt bygge så fort skärmen är släckt, högst tre försök per bygge. HJALP_BETA: { enhet: { k: bygge, n: försök } }.
 * Övriga enheter (Niklas 2026-12-27: någon annans telefon) får aldrig betor, bara det stabila bygget, och Fjärrhjälp när versionen gått ett dygn hos oss.
 * Beta är förvalt, som i launchern. Appen är en och samma för alla konton på enheten, så ägarens konto bestämmer.
 * Knappen Skicka ut nu i Mobilkontroll skickar ut det stabila bygget direkt: så fort skärmen är släckt, i ett dygn. HJALP_NU: { k: bygge, t: gäller till, d: { enhet: försök } }.
 * Prioriterad Beta: med ADB på kommer bygget direkt, även med skärmen tänd (Niklas 2027-01-01, prioDirekt_ i Savidden.js). Spärren och tre försök gäller.
 * Att bara göra ett bygge stabilt skickar aldrig ut det direkt (Niklas 2026-12-27). Görs det under helgen, när utskicket redan pågår, väntar
 * det till nästa fredag. HJALP_STABIL: { k: bygge, t: när det gjordes stabilt }.
 */
var HJALP_GK_ = 'se.grutek.launcher', HJALP_RONNY_ = 'se.ronnyhub.launcher';

function hjalpHelg_(nu) {
  var d = new Date(nu), dag = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u')), tim = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H'));
  return dag === 5 ? tim >= 20 && tim < 23 : dag > 5 && tim >= 9 && tim < 20;
}
function hjalpVecka_(nu) { return Math.floor((nu / HJALP_DYGN_ + 3) / 7); }   // 1970-01-01 var en torsdag, så talet byts natten till måndag
/** Gjordes bygget stabilt efter att veckans utskick började? */
function hjalpNyss_(s, mal, vecka) {
  if (s.k !== mal || hjalpVecka_(s.t) !== vecka) return false;
  var d = new Date(s.t), dag = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u'));
  return dag > 5 || dag === 5 && Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H')) >= 20;
}
function hjalpVeckaKlar_(id, vecka, klar) {
  hjalpAndra_('HJALP_VECKA', {}, function (v) {
    var r = v[id] && v[id].v === vecka ? v[id] : { v: vecka, n: 0 };
    if (klar) r.k = 1; else r.n++;
    v[id] = r;
  });
}

/** Ronnys Hub ur GitHubs releaser: { stabil, beta }. En förhandsversion (prerelease) är beta. */
function ronnyVersioner_(farsk) {
  var cache = CacheService.getScriptCache(), v = null;
  try { v = JSON.parse(cache.get('hj:rv') || 'null'); } catch (x) { /* läses om */ }
  if (v && Date.now() - v.tid < (farsk ? 120000 : 1800000)) return v;   // GitHub tillåter 60 frågor i timmen
  var lista;
  try { lista = ghGet_('/repos/GruteK/Ronnyhub/releases?per_page=15'); } catch (x) { if (v) return v; throw x; }
  var hittade = lista.map(function (r) {
    var m = /^launcher-1\.0\.(\d+)$/.exec(r.tag_name), a = (r.assets || []).filter(function (x) { return x.name === 'RonnysLauncher.apk'; })[0], s = a && /^sha256:([0-9a-f]{64})$/.exec(a.digest || '');
    return m && s && !r.draft ? { kod: Number(m[1]), url: a.browser_download_url, sha256: s[1], pre: !!r.prerelease } : null;
  }).filter(Boolean).sort(function (a, b) { return b.kod - a.kod; });
  v = { tid: Date.now(), stabil: hittade.filter(function (r) { return !r.pre; })[0] || null, beta: hittade[0] || null };
  cache.put('hj:rv', JSON.stringify(v), 21600);
  return v;
}

/**
 * Ronnys Hub på Ronnys platta, från app 1.16. Kanalen väljs bara här i hubben, av ägaren (Niklas 2026-12-27). Stabil: som launchern, fredag kväll.
 * Beta: för den som sitter vid plattan och felsöker. Varje ny version läggs in direkt, även med skärmen tänd, högst tre försök per version.
 */
function hjalpRonny_(id, e, req, las, nu) {
  var har = Number((req.appar || {})[HJALP_RONNY_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0, beta = e.kanal === 'beta';
  if (e.grupp !== 'ronny' || !har || app < 16 || !req.wifi || !req.behorig) return null;
  var vecka = hjalpVecka_(nu), rad = las('HJALP_VECKA', {})[id] || {}, cache = CacheService.getScriptCache();
  if (!beta && (req.skarm !== false || !(req.laddar || Number(req.batteri) >= 30) || !hjalpHelg_(nu) || rad.v === vecka && (rad.k || rad.n >= 6) || cache.get('hj:gk:' + id))) return null;
  try {
    if (!beta) cache.put('hj:gk:' + id, '1', 7200);
    var alla = ronnyVersioner_(beta), mal = beta ? alla.beta : alla.stabil;
    if (!mal) return null;
    if (har >= mal.kod) { if (!beta) hjalpVeckaKlar_(id, vecka, true); return null; }
    if (beta) {
      var n = Number(cache.get('hj:rn:' + id + ':' + mal.kod)) || 0;
      if (n >= 3 || cache.get('hj:rp:' + id)) return null;
      cache.put('hj:rn:' + id + ':' + mal.kod, String(n + 1), 21600);
      cache.put('hj:rp:' + id, '1', 90);
    } else hjalpVeckaKlar_(id, vecka, false);
    logJob_('fjärrhjälp', 'OK', 'Ronnys Hub 1.0.' + mal.kod + (beta ? ' beta' : ' stabil') + ' till ' + id);
    return { kod: mal.kod, url: mal.url, sha256: mal.sha256, direkt: beta };
  } catch (x) {
    if (!cache.get('hj:rf')) { cache.put('hj:rf', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'Ronnys Hub: ' + x.message); }
    return null;
  }
}

/** Det som behövs ur Mobilkontroll för att välja bygge. Delas av enheterna i fem minuter, så att launcherns backend inte frågas jämt. */
function hjalpByggen_(m) {
  var cache = CacheService.getScriptCache();
  if (!m) {
    try { var sparat = JSON.parse(cacheText_('hj:gv') || 'null'); if (sparat) return sparat; } catch (x) { /* läses om */ }
    m = mobilHook_('mobil').mobil;
  }
  var v = {
    ny: (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0), tak: (m.policy || {}).maxVersionCode || 0,
    enheter: (m.phones || []).filter(function (p) { return !p.sekundar; }).map(function (p) { return { id: p.id, namn: p.name || '', m: String(p.model || '').trim().toLowerCase(), beta: p.channel !== 'stabil', tak: p.update ? p.update.maxVersionCode || 0 : null }; })
  };
  cache.put('hj:gv', JSON.stringify(v), 300);
  delaText_('hj:gv', JSON.stringify(v));
  return v;
}

/**
 * Var enheten hämtar ett bygge av GK Launcher: GitHub, eller Drive via launcherns backend när GitHub strular (Niklas 2026-12-30).
 * Drive kräver Fjärrhjälp 1.24, som kan läsa filen därifrån. app = versionen av Fjärrhjälp på enheten.
 */
var HJALP_DRIVE_ = 24;
function launcherApk_(kod, app) {
  var a = mobilHook_('mobilApk', { versionCode: kod, drive: Number(app) >= HJALP_DRIVE_ }).apk;
  if (a && a.biljett) a = { versionCode: a.versionCode, url: prop_('LAUNCHER_ADMIN_URL') + '?action=apkBiljett&biljett=' + a.biljett, sha256: a.sha256 };
  return a;
}

/** null = enheten står inte på Beta, annars bygget den ska ha nu eller false. */
function hjalpBeta_(id, e, har, las, app) {
  var cache = CacheService.getScriptCache(), v = hjalpByggen_(), modell = String(e.modell || '').trim().toLowerCase();
  var lika = v.enheter.filter(function (p) { return p.m === modell; });
  if (!lika.length || !lika.every(function (p) { return p.beta; })) return null;
  if (!v.ny || har >= v.ny || lika.some(function (p) { var tak = p.tak === null ? v.tak : p.tak; return tak && v.ny > tak; })) return false;
  var rad = las('HJALP_BETA', {})[id] || {};
  if (rad.k === v.ny && rad.n >= 3 || cache.get('hj:gb:' + id)) return false;
  cache.put('hj:gb:' + id, '1', 600);
  hjalpAndra_('HJALP_BETA', {}, function (b) { b[id] = { k: v.ny, n: rad.k === v.ny ? rad.n + 1 : 1 }; });
  var lank = launcherApk_(v.ny, app);
  if (!lank) return false;
  logJob_('fjärrhjälp', 'OK', 'launcher beta b' + v.ny + ' till ' + id);
  return { kod: v.ny, url: lank.url, sha256: lank.sha256 };
}

/**
 * Knappen Installera nu i kortet Enheter (Niklas 2026-12-31): enhetens nästa bygge läggs in nästa gång den frågar, även med skärmen tänd, oavsett dag
 * och batteri. Ägarens konto bestämmer kanalen och spärren gäller. Trycket gäller i en kvart och skickas ut en gång.
 * hj:i:<id> = { k: bygge, t: trycket, ut: när enheten fick det }. Fjärrhjälp lyder "direkt" från 1.16.
 */
var HJALP_TVINGA_ = 16, HJALP_TVINGA_MS_ = 900000;

function hjalpTvingaNu_(device) {
  var m = mobilHook_('mobil').mobil, p = (m.phones || []).filter(function (x) { return x.id === device; })[0], enheter = hjalpLas_('HJALP_ENHETER', {});
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (p.sekundar) throw httpError_(400, 'Installera från ägarens konto på enheten');
  var modell = String(p.model || '').trim().toLowerCase(), ids = Object.keys(enheter).filter(function (id) {
    var e = enheter[id];
    return modell && e.status === 'godkand' && !e.av && (e.grupp === 'vara' || e.grupp === 'ovriga') && String(e.modell || '').trim().toLowerCase() === modell;
  });
  if (!ids.length) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  if (ids.length > 1) throw httpError_(400, 'Flera enheter av samma modell har Fjärrhjälp');
  var kod = p.channel === 'stabil' ? Number(m.stable) || 0 : (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0);
  var tak = (p.update || m.policy || {}).maxVersionCode;
  if (!kod || kod <= (Number(p.versionCode) || 0)) throw httpError_(400, 'Det finns inget nyare bygge till enheten');
  if (tak && kod > tak) throw httpError_(400, 'Enheten är låst till högst b' + tak);
  CacheService.getScriptCache().put('hj:i:' + ids[0], JSON.stringify({ k: kod, t: Date.now() }), HJALP_TVINGA_MS_ / 1000);
  fbVack_(ids[0], true);
  return { mobil: m, kod: kod };
}

function hjalpTvinga_(id, e, req, nu) {
  var text = cacheText_('hj:i:' + id), v = text && JSON.parse(text), har = Number((req.appar || {})[HJALP_GK_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0;
  if (!v || v.ut || !har || har >= v.k || app < HJALP_TVINGA_ || e.grupp === 'ronny' || !req.wifi || !req.behorig) return null;
  try {
    var lank = launcherApk_(v.k, app);
    if (!lank) return null;
    v.ut = nu;
    CacheService.getScriptCache().put('hj:i:' + id, JSON.stringify(v), HJALP_TVINGA_MS_ / 1000);
    logJob_('fjärrhjälp', 'OK', 'launcher b' + v.k + ' tvingad till ' + id);
    return { kod: v.k, url: lank.url, sha256: lank.sha256, direkt: true };
  } catch (x) { logJob_('fjärrhjälp', 'FEL', 'tvingad launcher: ' + x.message); return null; }   // trycket ligger kvar till nästa fråga
}

function hjalpLauncher_(id, e, req, las, nu) {
  if (cacheText_('hj:i:' + id)) return null;   // Installera nu är på väg, samma bygge ska inte skickas två gånger
  var har = Number((req.appar || {})[HJALP_GK_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0;
  if (!har || app < 15 || e.grupp !== 'vara' && e.grupp !== 'ovriga' || !req.wifi || !req.behorig) return null;
  var slackt = req.skarm === false && (req.laddar || Number(req.batteri) >= 30), adb = !slackt && prioDirekt_(e, req, las);   // Prioriterad Beta: direkt, även med skärmen tänd
  if (!slackt && !adb) return null;
  if (adb) try {
    var cache = CacheService.getScriptCache();
    if (!cache.get('hj:gn')) { cache.put('hj:gn', '1', 120); hjalpByggen_(mobilHook_('mobil').mobil); }   // någon väntar på bygget: listan får vara högst två minuter gammal
    var bygge = hjalpBeta_(id, e, har, las, app); if (bygge) bygge.direkt = true; return bygge || null; } catch (x) { return null; }   // på Stabil gäller fredagen och Skicka ut nu som vanligt
  var ut = las('HJALP_NU', {}), direkt = ut.k > har && ut.t > nu && !((ut.d || {})[id] >= 3);
  if (!direkt) {
    if (e.grupp === 'vara') try { var beta = hjalpBeta_(id, e, har, las, app); if (beta !== null) return beta || null; } catch (x) {
      if (!CacheService.getScriptCache().get('hj:gf')) { CacheService.getScriptCache().put('hj:gf', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'launcher beta: ' + x.message); }
      return null;
    }
    if (!hjalpHelg_(nu)) return null;
  }
  var vecka = hjalpVecka_(nu), rad = las('HJALP_VECKA', {})[id] || {}, cache = CacheService.getScriptCache();
  var sparr = (direkt ? 'hj:gd:' + ut.k + ':' : 'hj:gk:') + id;
  if (!direkt && rad.v === vecka && (rad.k || rad.n >= 6) || cache.get(sparr)) return null;
  cache.put(sparr, '1', direkt ? 600 : 7200);   // launcherns backend ska inte frågas var tredje minut
  try {
    var m = mobilHook_('mobil').mobil, modell = String(e.modell || '').trim().toLowerCase(), mal = Number(m.stable) || 0;
    if (!mal || direkt && mal !== ut.k) return null;
    if (!direkt && hjalpNyss_(las('HJALP_STABIL', {}), mal, vecka)) { hjalpVeckaKlar_(id, vecka, true); return null; }
    var lika = m.phones.filter(function (p) { return !p.sekundar && String(p.model || '').trim().toLowerCase() === modell; });
    var last = har < mal && (lika.length ? lika : [{}]).some(function (p) { var tak = (p.update || m.policy || {}).maxVersionCode; return tak && mal > tak; });
    var lank = har < mal && !last ? launcherApk_(mal, app) : null;
    if (direkt) hjalpAndra_('HJALP_NU', {}, function (v) { if (v.k === mal) v.d[id] = lank ? (v.d[id] || 0) + 1 : 3; });
    else hjalpVeckaKlar_(id, vecka, !lank);
    if (!lank) return null;
    logJob_('fjärrhjälp', 'OK', (direkt ? 'launcher direkt b' : 'veckans launcher b') + mal + ' till ' + id);
    return { kod: mal, url: lank.url, sha256: lank.sha256 };
  } catch (x) { logJob_('fjärrhjälp', 'FEL', 'veckans launcher: ' + x.message); return null; }
}

function hjalpTaSvar_(id, svar, cache) {
  var n = Number(svar.n);
  var fanns = hjalpAndra_('HJALP_KO', [], function (ko) {
    for (var i = ko.length - 1, hit = false; i >= 0; i--) {
      if (ko[i].id === id && ko[i].n === n) { ko.splice(i, 1); hit = true; } else if (ko[i].t < Date.now()) ko.splice(i, 1);
    }
    return hit;
  });
  // Före kontrollen: ett avbrutet uppdrag kan enheten redan ha hämtat och utfört
  if (cache.get('hj:b:' + id + ':' + n)) try { borttagSvar_(id, n, svar); } catch (x) { logJob_('fjärrhjälp', 'FEL', 'loggen över borttagna appar: ' + x.message); }
  if (!fanns && !cache.get('hj:f:' + id + ':' + n)) return;   // hj:f = kom via Firebase, men svaret fick ta vägen hit. En uppdatering av hjälpappen tas bort ur kön först när den nya versionen svarar
  var bild = /^[A-Za-z0-9+\/=]*$/.test(String(svar.bild || '')) ? String(svar.bild || '') : '', text = String(svar.text || ''), sek = bild ? 900 : 3600, bitar = {};
  var hel = JSON.stringify({ n: n, ok: svar.ok === true, text: text, bild: bild, b: Number(svar.b) || 0, h: Number(svar.h) || 0, tid: Date.now() });
  // Cachen räknar byte och å, ä, ö är två: spara som ren ASCII
  hel = hel.replace(/[\u0080-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
  var antal = Math.ceil(hel.length / HJALP_BIT_);
  for (var i = 0; i < antal; i++) bitar['hj:r:' + id + ':' + n + ':' + i] = hel.substr(i * HJALP_BIT_, HJALP_BIT_);
  cache.putAll(bitar, sek);
  cache.put('hj:r:' + id + ':' + n, String(antal), sek);
}

function hjalpSvar_(id, n) {
  var cache = CacheService.getScriptCache(), bas = 'hj:r:' + id + ':' + n, antal = Number(cache.get(bas));
  if (!antal) return null;
  var nycklar = [];
  for (var i = 0; i < antal; i++) nycklar.push(bas + ':' + i);
  var bitar = cache.getAll(nycklar), hel = '';
  for (i = 0; i < antal; i++) { if (!bitar[nycklar[i]]) return null; hel += bitar[nycklar[i]]; }
  return JSON.parse(hel);
}

function hjalpVy_() {
  var las = hjalpLasAlla_(), alla = las('HJALP_ENHETER', {}), ko = las('HJALP_KO', []), appar = las('APPAR_LAGE', {}), om = las('APP_OM', {}), nu = Date.now(), nycklar = [];
  Object.keys(alla).forEach(function (id) { nycklar.push('hj:s:' + id, 'hj:y:' + id, 'hj:i:' + id); });
  var cachat = nycklar.length ? CacheService.getScriptCache().getAll(nycklar) : {};
  return {
    vag: fbVag_(las.alla), nyckel: las('HJALP_NYCKEL', null), nya: las('RAPPORT_LAGE', {}).nya || 0,
    enheter: Object.keys(alla).map(function (id) {
      var e = alla[id], s = null;
      try { s = JSON.parse(cachat['hj:s:' + id] || 'null'); } catch (x) { /* visas som okänt */ }
      var inst = null;
      try { inst = JSON.parse(cachat['hj:i:' + id] || 'null'); } catch (x) { /* inget på väg */ }
      return { id: id, inst: inst, om: om[id] || null, kod: parKod_(e.h), namn: e.namn || '', grupp: e.grupp || '', kanal: e.kanal || 'stabil', normal: e.normal || null, modell: e.modell, status: e.status, av: !!e.av, rsa: e.rsa, sedd: s ? s.tid : e.sedd, rh: e.rh || 0, kand: e.kand || {}, lage: s, styr: cachat['hj:y:' + id] ? 'hjalp' : s && nu - s.tid < (s.nasta || 180) * 1000 + 180000 ? s.styr || '' : '',
        ko: ko.filter(function (j) { return j.id === id && j.t > nu; }).map(function (j) { return { n: j.n, typ: j.typ, t: j.t }; }),
        applista: Object.keys(appar).filter(function (k) { return k.split('.')[0] === id; }).sort().map(function (k) { return appar[k].d; }).join() };
    })
  };
}

/** Någon hjälper till på enheten: den frågar tätare, uppdateringar väntar, och skärmen räknas som styrd. */
function hjalpPagar_(id, typ) {
  var cache = CacheService.getScriptCache();
  cache.put('hj:a:' + id, '1', 600);
  cache.put('hj:u:' + id, '1', typ === 'slut' ? 30 : 300);   // så länge väntar uppdateringarna
  // Skärmen styrs i fem minuter efter senaste uppdraget (REMSA_KVAR i appen)
  if (/^(skarm|tryck|svep|knapp|text|play)$/.test(typ)) cache.put('hj:y:' + id, '1', 300);
  else if (typ === 'slut') cache.remove('hj:y:' + id);
}

/** Webbens anrop. */
function apiHjalp_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), id = String(params.id || ''), logg = function (t) { logJob_('fjärrhjälp', 'OK', t + ' (' + session.user + ')'); };
  if (gor === 'svar') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 300);
    CacheService.getScriptCache().put('hj:u:' + id, '1', 60);
    var svar = hjalpSvar_(id, Number(params.n));
    return { svar: svar, hamtad: !!svar || !!CacheService.getScriptCache().get('hj:h:' + id + ':' + Number(params.n)) };
  }
  if (/^rapport/.test(gor)) return apiRapport_(gor, params);
  if (/^appar/.test(gor)) return apiAppar_(gor, id, params);
  if (gor === 'pin') {
    var ron = hjalpLas_('HJALP_ENHETER', {})[id] || {};
    if (ron.status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
    return ronnyPin_(ron.modell, ron.grupp !== 'ronny');   // våra egna plattor provar betan, Ronnys kör live
  }
  if (gor === 'kopior') return { kopior: ronnyKopior_() };
  if (gor === 'kopiera') { ronnyKopia_('hand'); logg('säkerhetskopia av Ronnys data'); return { kopior: ronnyKopior_() }; }
  if (gor === 'aterstall') { var t = ronnyAterstall_(String(params.kopia || '')); logg('återställde Ronnys data: ' + t); return { text: t, kopior: ronnyKopior_() }; }
  if (gor === 'nyckel') {
    var k = params.nyckel || {}, ny = { publik: String(k.publik || ''), salt: String(k.salt || ''), iv: String(k.iv || ''), data: String(k.data || ''), varv: Number(k.varv) || 0 };
    if (!/^[A-Za-z0-9+\/=]{100,200}$/.test(ny.publik) || !ny.salt || !ny.iv || !/^[A-Za-z0-9+\/=]{100,400}$/.test(ny.data) || ny.varv < 300000) throw httpError_(400, 'Ogiltig nyckel');
    hjalpAndra_('HJALP_NYCKEL', {}, function (v) {
      if (v.publik) throw httpError_(409, 'Det finns redan en nyckel. Enheterna godtar bara den.');
      Object.assign(v, ny);
    });
    logg('skapade signeringsnyckeln');
  } else if (gor === 'godkann' || gor === 'taBort' || gor === 'namn') {
    if (gor === 'godkann' && !hjalpLas_('HJALP_NYCKEL', {}).publik) throw httpError_(400, 'Skapa lösenfrasen först');
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id]) throw httpError_(404, 'Enheten finns inte kvar');
      if (gor === 'taBort') { delete alla[id]; return; }
      alla[id].namn = hjalpText_(params.namn, 40);
      if (gor === 'godkann') { alla[id].status = 'godkand'; alla[id].grupp = params.grupp === 'ronny' || params.grupp === 'ovriga' ? params.grupp : 'vara'; delete alla[id].kanal; if (params.grupp === 'ovriga') delete alla[id].vakta; }
    });
    logg(gor + ' ' + id);
    if (gor === 'godkann' && params.grupp === 'ovriga' && prop_('LAUNCHER_ADMIN_URL')) mobilOvrigStabil_((hjalpLas_('HJALP_ENHETER', {})[id] || {}).modell);
  } else if (gor === 'kanal') {
    var beta = params.kanal === 'beta';
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand' || alla[id].grupp !== 'ronny') throw httpError_(404, 'Kanalen väljs bara här för Ronnys platta');
      if (beta) alla[id].kanal = 'beta'; else delete alla[id].kanal;
    });
    logg((beta ? 'beta' : 'stabil') + ' för ' + id);
  } else if (gor === 'normal') {   // läget som knappen Gör allt normalt igen ställer (Niklas 2026-12-27)
    var nv = params.v || {}, normal = {};
    ['ljud', 'ljudMax', 'ljus', 'ljusMax', 'sjalv', 'text'].forEach(function (f) {
      if (typeof nv[f] !== 'number' || nv[f] !== Math.round(nv[f]) || nv[f] < 0 || nv[f] > 20000) throw httpError_(400, 'Ogiltigt läge');
      normal[f] = nv[f];
    });
    if (normal.ljud > normal.ljudMax || normal.ljus > normal.ljusMax || normal.ljus < 1 || normal.sjalv > 1 || normal.text < 50 || normal.text > 300) throw httpError_(400, 'Ogiltigt läge');
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
      alla[id].normal = normal;
    });
    logg('sparade normalt läge för ' + id);
  } else if (gor === 'prova') {   // ADB på i 30 sekunder, så att ringarna går att se (Niklas 2026-12-27)
    var provas = hjalpLas_('HJALP_ENHETER', {})[id] || {}, nr = Date.now();
    if (provas.status !== 'godkand' || provas.av) throw httpError_(400, 'Fjärrhjälp är inte på för enheten');
    CacheService.getScriptCache().put('hj:pr:' + id, String(nr), 600);
    CacheService.getScriptCache().put('hj:a:' + id, '1', 300);
    CacheService.getScriptCache().put('hj:u:' + id, '1', 120);
    logg('prov av ringarna på ' + id);
    return Object.assign(hjalpVy_(), { prov: nr });
  } else if (gor === 'av') {
    var av = params.av === true;
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
      if (av) alla[id].av = true; else delete alla[id].av;
    });
    if (av) hjalpAndra_('HJALP_KO', [], function (ko) { for (var i = ko.length - 1; i >= 0; i--) if (ko[i].id === id) ko.splice(i, 1); });
    logg((av ? 'av för ' : 'på för ') + id);
  } else if (gor === 'skicka') {
    var p = String(params.p || ''), s = String(params.s || ''), o = JSON.parse(p), nu = Date.now();
    if (p.length > 3000 || !/^[A-Za-z0-9+\/=]{80,100}$/.test(s) || o.e !== id || !(o.n > 0) || !(o.t > nu && o.t < nu + 25 * 3600000)) throw httpError_(400, 'Ogiltigt uppdrag');
    var mal = hjalpLas_('HJALP_ENHETER', {})[id] || {};
    if (mal.status !== 'godkand') throw httpError_(400, 'Enheten är inte godkänd');
    if (mal.av) throw httpError_(400, 'Fjärrhjälp är avstängd för enheten');
    if (o.typ === 'taBort') {   // står i loggen innan enheten kan hämta uppdraget (Ronnyappar.js)
      borttagSkickas_(id, mal, o);
      CacheService.getScriptCache().put('hj:b:' + id + ':' + o.n, '1', 21600);
    }
    hjalpAndra_('HJALP_KO', [], function (ko) {
      for (var i = ko.length - 1; i >= 0; i--) if (ko[i].t < nu) ko.splice(i, 1);
      ko.push({ id: id, n: o.n, t: o.t, typ: hjalpText_(o.typ, 12), p: p, s: s });
    });
    hjalpPagar_(id, String(o.typ));
    CacheService.getScriptCache().remove('hj:fb:' + id);   // enheten ska fråga här tätt igen
    fbVack_(id, !!params.reserv);
    if (!params.reserv) logg('uppdrag ' + hjalpText_(o.typ, 12) + ' till ' + id);   // aldrig innehållet
    return { n: o.n };
  } else if (gor === 'skickat') {   // uppdraget gick via Firebase: samma spår här som annars, utan innehållet
    if (!(Number(params.n) > 0) || (hjalpLas_('HJALP_ENHETER', {})[id] || {}).status !== 'godkand') throw httpError_(400, 'Ogiltigt uppdrag');
    CacheService.getScriptCache().put('hj:f:' + id + ':' + Number(params.n), '1', 900);
    CacheService.getScriptCache().put('hj:fb:' + id, '1', 600);
    hjalpPagar_(id, String(params.typ));
    logg('uppdrag ' + hjalpText_(params.typ, 12) + ' till ' + id + ' via Firebase');
    return { n: Number(params.n) };
  } else if (gor === 'snabb') {   // webbläsarens inloggning i databasen
    if (!fbPa_()) return { snabb: null };
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
    fbVack_(id);
    return { snabb: fbTill_('agare', { agare: true }, FB_AGARE_H_) };
  } else if (gor === 'vag') {
    var apps = params.vag === 'apps';
    PropertiesService.getScriptProperties().setProperty('HJALP_VAG', apps ? 'apps' : 'firebase');
    logg('uppdragen går via ' + (apps ? 'Apps Script' : 'Firebase'));
  } else if (gor === 'avbryt') {
    hjalpAndra_('HJALP_KO', [], function (ko) { for (var i = ko.length - 1; i >= 0; i--) if (ko[i].id === id) ko.splice(i, 1); });
  } else if (gor === 'oppna') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
    fbVack_(id);
  } else if (gor !== 'las') throw httpError_(400, 'Okänd åtgärd');
  return hjalpVy_();
}

/* ---------- PIN-koden till inställningarna i Ronnys Hub, för varje enhet som har den (Niklas 2026-12-27) ----------
 * Koden är olika på varje platta och byts varje vecka. Den läses från Ronnys backend (Koppla.gs i Ronnyhub) varje gång och sparas eller loggas aldrig här.
 * Ingen hemlighet delas: hubben skickar med ett engångsvärde, och Ronnys backend frågar hubben ('ronnypin') om det är hubbens innan den svarar.
 * Live först. Betan läser samma kod och används så länge live inte kan svara. */
var RONNY_ADRESSER_ = ['AKfycbyHfTOauQrsrPCYVBgx9ejNmlIY4ga07fIqKV3jp-KSdLHXg1LKmoZSjfxK6b-YxsG3EA', 'AKfycbzq_qi4p9eiEF-8U3xrIOzrVEAeLDp5VS9rTbagiD3iVhKc5FumTj-WYn8VEqkuW_vjYw'];

function ronnyPin_(modell, beta) {
  var cache = CacheService.getScriptCache();
  for (var i = 0; i < RONNY_ADRESSER_.length; i++) {
    var fraga = nyLasnyckel_(), svar = null;
    cache.put('rpin:' + fraga, '1', 60);
    try {
      svar = JSON.parse(UrlFetchApp.fetch('https://script.google.com/macros/s/' + RONNY_ADRESSER_[i] + '/exec', { method: 'post', contentType: 'text/plain', muteHttpExceptions: true,
        payload: JSON.stringify({ action: 'pin', fraga: fraga, modell: modell, beta: beta }) }).getContentText());
    } catch (x) { /* en version utan svaret ger en webbsida: prova nästa */ }
    cache.remove('rpin:' + fraga);
    if (svar && svar.ok === true && svar.data && /^\d{4,8}$/.test(String(svar.data.pin))) return { pin: String(svar.data.pin), test: svar.data.test === true };
  }
  throw httpError_(502, 'Ronnys Hub lämnade ingen PIN-kod');
}
/** Ronnys backend frågar om engångsvärdet är hubbens. Gäller en gång, i högst en minut. */
function feedRonnyPin_(req) {
  var fraga = String(req.fraga || ''), cache = CacheService.getScriptCache();
  if (!/^[0-9a-f]{64}$/.test(fraga) || !cache.get('rpin:' + fraga)) return { ja: false };
  cache.remove('rpin:' + fraga);
  return { ja: true };
}

/* ---------- Säkerhetskopior av Ronnys data ----------
 * Kalkylarket "Ronnys Hub – data" (quiz, meddelanden, bildspel, statistik) kopieras varje natt till ronny-kopior i hubbens
 * mapp. Koden finns redan på GitHub och apparna som releaser. Ronnyhubs Script Properties (användare, launcherns inställningar)
 * går inte att läsa härifrån och ingår inte. */
var RONNY_KOPIOR_DAGAR_ = 14, RONNY_KOPIOR_MANADER_ = 12;

function ronnyKopiaMapp_() { return childFolder_(DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true)), 'ronny-kopior'); }

function ronnyKopior_() {
  var it = ronnyKopiaMapp_().getFiles(), ut = [];
  while (it.hasNext()) {
    var f = it.next(), m = /^Ronnys data (\d{4}-\d\d-\d\d \d\d\.\d\d) ?(.*)$/.exec(f.getName());
    if (m && !f.isTrashed()) ut.push({ id: f.getId(), tid: m[1], sort: m[2] || 'natt', url: f.getUrl() });
  }
  return ut.sort(function (a, b) { return a.tid < b.tid ? 1 : -1; });
}

/** sort: natt | hand | före återställning */
function ronnyKopia_(sort) {
  var id = ronnyArkId_();
  if (!id) throw httpError_(404, 'Hittar inte Ronnys kalkylark');
  var tid = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd HH.mm');
  DriveApp.getFileById(id).makeCopy('Ronnys data ' + tid + ' ' + sort, ronnyKopiaMapp_());
  // Bara nattkopior gallras: de 14 senaste och den första varje månad i ett år
  var natt = ronnyKopior_().filter(function (k) { return k.sort === 'natt'; }), forst = {};
  natt.forEach(function (k) { forst[k.tid.slice(0, 7)] = k.id; });
  var man = Object.keys(forst).sort().slice(-RONNY_KOPIOR_MANADER_).map(function (m) { return forst[m]; });
  natt.slice(RONNY_KOPIOR_DAGAR_).forEach(function (k) { if (man.indexOf(k.id) < 0) DriveApp.getFileById(k.id).setTrashed(true); });
  return tid;
}

/** Från jobImport varje timme: en kopia per dygn, första gången efter klockan 3. */
function ronnyNattkopia_() {
  var nu = new Date(), dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd'), tim = Number(Utilities.formatDate(nu, 'Europe/Stockholm', 'H'));
  if (tim < 3 || prop_('RONNY_KOPIA_DAG') === dag || !ronnyArkId_()) return;
  ronnyKopia_('natt');
  PropertiesService.getScriptProperties().setProperty('RONNY_KOPIA_DAG', dag);
}

/** Lägger tillbaka alla flikar från en kopia. Det som gäller nu kopieras först, så att det går att ångra. */
function ronnyAterstall_(kopiaId) {
  var k = ronnyKopior_().filter(function (x) { return x.id === kopiaId; })[0];
  if (!k) throw httpError_(404, 'Kopian finns inte kvar');
  ronnyKopia_('före återställning');
  var mal = SpreadsheetApp.openById(ronnyArkId_()), antal = 0;
  SpreadsheetApp.openById(kopiaId).getSheets().forEach(function (fran) {
    var namn = fran.getName(), tmp = fran.copyTo(mal), till = mal.getSheetByName(namn);   // via en tillfällig flik: då blir tal, datum och text exakt som i kopian
    if (!till) { tmp.setName(namn); antal++; return; }
    try {
      var r = tmp.getMaxRows(), c = tmp.getMaxColumns();
      if (till.getMaxRows() < r) till.insertRowsAfter(till.getMaxRows(), r - till.getMaxRows());
      if (till.getMaxColumns() < c) till.insertColumnsAfter(till.getMaxColumns(), c - till.getMaxColumns());
      till.clearContents();
      tmp.getRange(1, 1, r, c).copyTo(till.getRange(1, 1));
      SpreadsheetApp.flush();
      antal++;
    } finally { mal.deleteSheet(tmp); }
  });
  return antal + ' flikar från ' + k.tid;
}

// ===== Felrapport.js =====
/**
 * Rapportera fel (Niklas 2026-12-26): Ronny trycker på "Rapportera fel" på sin sida. Ronnyhub sparar rapporten i fliken Felrapporter
 * i sitt kalkylark. Hubben läser fliken, ber Fjärrhjälp på plattan om felloggen och visar allt i fliken Fjärrhjälp (web/hjalp.js).
 *
 * Arket läses när Ronnyhub säger till (action "ronnyrapport", utan innehåll), när ägaren öppnar fliken och annars en gång i timmen.
 * Hubben skriver aldrig i arket. Att be om loggen är inget uppdrag: hubben skickar bara rapportens id, och appen kör då en samling som
 * är inbyggd i den (Rapport.java). Hubben kan alltså inte välja vad som körs eller läses.
 *
 * Rapporterna ligger i data/ronny-rapporter.json i Drive. Script Property RAPPORT_LAGE: { nya, be: { enhet: { id, tid } } }.
 */
var RAPPORT_MAX_ = 30, RAPPORT_LOGG_MAX_ = 60000, RAPPORT_VANTA_ = 24 * 3600000, RAPPORT_FIL_ = 'ronny-rapporter.json';

function rapportLage_() { return hjalpLas_('RAPPORT_LAGE', {}); }

function rapportFil_() {
  var it = dataFolder_('').getFilesByName(RAPPORT_FIL_);
  return it.hasNext() ? it.next() : null;
}
function rapportLas_() {
  var v = driveJson_(rapportFil_());
  return { rapporter: v.rapporter || [], kanda: v.kanda || [] };
}
/** fn(data, lage) ändrar på plats och svarar false om inget ska sparas. */
function rapportAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var d = rapportLas_(), lage = rapportLage_();
    if (fn(d, lage) === false) return;
    var text = JSON.stringify(d), f = rapportFil_();
    if (f) f.setContent(text); else dataFolder_('').createFile(RAPPORT_FIL_, text, 'application/json');
    PropertiesService.getScriptProperties().setProperty('RAPPORT_LAGE', JSON.stringify(lage));
  } finally { lock.releaseLock(); }
}

/** Enheten som rapporten kom från: samma modell i första hand. Från betasidan är det oftast våra egna, annars Ronnys. */
function rapportEnhet_(modell, beta) {
  var alla = hjalpLas_('HJALP_ENHETER', {}), vill = beta ? 'vara' : 'ronny', m = String(modell || '').toLowerCase();
  var kod = m.split(' ').pop();   // "OnePlus OPD2304" från launchern, "OPD2304" från webbläsaren
  var ids = Object.keys(alla).filter(function (id) { return alla[id].status === 'godkand' && !alla[id].av && alla[id].grupp !== 'ovriga'; });
  var lika = kod.length > 2 ? ids.filter(function (id) { return String(alla[id].modell || '').toLowerCase().split(' ').pop() === kod; }) : [];
  var iGrupp = function (l, g) { return l.filter(function (id) { return alla[id].grupp === g; })[0]; };
  return iGrupp(lika, vill) || lika[0] || (beta ? '' : iGrupp(ids, 'ronny')) || '';
}

/** Läser nya rader ur Ronnyhubs ark. Svarar antalet nya. */
function rapportHamta_() {
  var ark = ronnyArkId_(), sh = ark && SpreadsheetApp.openById(ark).getSheetByName('Felrapporter'), n = sh ? sh.getLastRow() - 1 : 0, nya = 0;
  if (n < 1) return 0;
  var antal = Math.min(n, 40), rader = sh.getRange(n + 2 - antal, 1, antal, 7).getValues();
  rapportAndra_(function (d, lage) {
    rader.forEach(function (r) {
      var id = String(r[0]);
      if (!/^[a-z0-9]{8,24}$/.test(id) || d.kanda.indexOf(id) >= 0) return;
      var info = {}, tid = Number(r[1]) || Date.now(); try { info = JSON.parse(r[4]) || {}; } catch (e) { /* visas utan */ }
      var enhet = Date.now() - tid < RAPPORT_VANTA_ ? rapportEnhet_(info.modell, r[6] === 'beta') : '';   // en gammal rapport har ingen nytta av dagens logg
      d.kanda.push(id); nya++;
      d.rapporter.push({ id: id, tid: tid, val: String(r[2] || '').slice(0, 1000), text: String(r[3] || '').slice(0, 1500), info: info, fel: String(r[5] || '').slice(0, 8000), beta: r[6] === 'beta', enhet: enhet });
      if (enhet) { lage.be = lage.be || {}; lage.be[enhet] = { id: id, tid: Date.now() }; }
    });
    if (!nya) return false;
    d.kanda = d.kanda.slice(-200);
    d.rapporter = d.rapporter.sort(function (a, b) { return a.tid - b.tid; }).slice(-RAPPORT_MAX_);
    lage.nya = (lage.nya || 0) + nya;
  });
  if (nya) logJob_('felrapport', 'OK', nya + ' från Ronnys sida');   // aldrig innehållet
  return nya;
}

/** Till appen (fjarrhjalp_): rapporten som väntar på logg från enheten, eller ''. */
function rapportBe_(enhet, lage) {
  var b = ((lage || rapportLage_()).be || {})[enhet];
  return b && Date.now() - b.tid < RAPPORT_VANTA_ ? b.id : '';
}
/** Appens logg. Alla rapporter från enheten som väntar får samma. */
function rapportTaLogg_(enhet, x) {
  var id = String(x.id || ''), text = String(x.text || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, RAPPORT_LOGG_MAX_);
  if (rapportBe_(enhet) !== id || !text) return;
  rapportAndra_(function (d, lage) {
    d.rapporter.forEach(function (r) { if (r.enhet === enhet && !r.logg) { r.logg = text; r.loggTid = Date.now(); } });
    if (lage.be && lage.be[enhet] && lage.be[enhet].id === id) delete lage.be[enhet];
  });
}

/** Listan till webben, nyast först. Loggen hämtas när rapporten öppnas. */
function rapportVy_() {
  var enheter = hjalpLas_('HJALP_ENHETER', {}), be = rapportLage_().be || {}, nu = Date.now();
  return rapportLas_().rapporter.reverse().map(function (r) {
    var e = enheter[r.enhet];
    return { id: r.id, tid: r.tid, val: r.val, text: r.text, beta: r.beta, last: !!r.last, enhet: e ? e.namn || e.modell : '',
      logg: r.logg ? 'klar' : e && be[r.enhet] && nu - be[r.enhet].tid < RAPPORT_VANTA_ ? 'vantar' : 'ingen' };
  });
}

function apiRapport_(gor, params) {
  var rid = String(params.rid || '');
  if (gor === 'rapporter') { if (params.hamta === true) rapportHamta_(); return { rapporter: rapportVy_() }; }
  if (gor === 'rapportBort') {
    rapportAndra_(function (d, lage) {
      var kvar = d.rapporter.filter(function (r) { return r.id !== rid; });
      if (kvar.length === d.rapporter.length) return false;   // redan borttagen
      d.rapporter = kvar;
      lage.nya = d.rapporter.filter(function (r) { return !r.last; }).length;
    });
    return { rapporter: rapportVy_() };
  }
  var hel = null;
  rapportAndra_(function (d, lage) {
    hel = d.rapporter.filter(function (r) { return r.id === rid; })[0] || null;
    if (!hel || hel.last) return false;
    hel.last = true;
    lage.nya = d.rapporter.filter(function (r) { return !r.last; }).length;
  });
  if (!hel) throw httpError_(404, 'Rapporten finns inte kvar');
  return { rapport: hel, rapporter: rapportVy_() };
}

/** Ronnyhub säger till att det finns en ny rapport. Vem som helst kan anropa: inget tas emot och inget lämnas ut. */
function rapportVack_() {
  feedRateLimit_('ronnyrapport', 30);
  rapportHamta_();
  return true;
}

// ===== Reflektion.js =====
/**
 * Kortet AI-reflektioner på Översikten (Niklas 2026-12-27): hur mår mobilsidan, har Ronny rapporterat fel, är det dags att optimera
 * och vilka större projekt väntar? Bara ägaren, bara läsning.
 *
 * Kortet har två delar:
 *  - nu: räknas fram här vid varje fråga ur det hubben redan vet (launcherns enheter, Fjärrhjälp, felrapporter, loggen).
 *  - text: Claudes egna reflektioner och listan över väntande projekt. Claude lägger en fil, reflektioner-<tid>.json, i hubbens
 *    datamapp i Drive och den nyaste gäller. Hubben anropar ingen AI-tjänst och skickar inget om hemmet någonstans.
 *    { sammanfattning, optimerad: launcherbygget som optimerades senast, punkter: [{ ton, tagg, text, detalj }], projekt: [{ namn, lage, detalj }] }
 * Repot är publikt: inget om läget eller projekten får stå i koden.
 */
var REFL_CACHE_ = 'refl:svar', REFL_DYGN_ = 86400000;
var REFL_JOBB_ = Object.freeze({ launcher: 'GK Launcher', mobil: 'Mobilkontroll', 'fjärrhjälp': 'Fjärrhjälp', felrapport: 'Felrapporterna', ronnyappar: 'Applistan', github: 'Hubbens uppdatering' });

function apiReflektion_(session) {
  requireOwner_(session);
  var cache = CacheService.getScriptCache(), sparat = cache.get(REFL_CACHE_);
  if (sparat) return JSON.parse(sparat);
  var ut = { t: Date.now(), nu: [], fel: [], text: null };
  // Delarna felar var för sig: det som inte gick att läsa står på kortet, så att tystnad aldrig ser ut som att allt är bra
  var del = function (namn, fn) { try { return fn(); } catch (e) { ut.fel.push(namn); console.warn('Reflektion, ' + namn + ': ' + e.message); return null; } };
  ut.text = del('Claudes reflektioner', reflText_);
  var hjalp = del('Fjärrhjälp', function () { return hjalpVy_().enheter; }) || [];
  del('Ronnys rapporter', function () { reflRapporter_(ut.nu); });
  del('Fjärrhjälp', function () { reflHjalp_(ut.nu, hjalp); });
  del('Ronnys kopior', function () { reflKopior_(ut.nu, hjalp); });
  if (prop_('LAUNCHER_ADMIN_URL') && prop_('LAUNCHER_BUILD_KEY')) {
    del('GK Launcher', function () { reflLauncher_(ut.nu, mobilHook_('mobil').mobil, hjalp, ut.text && ut.text.optimerad); });
    del('Senaste bygget', function () {
      var r = apiLauncherBygge_(session).run;
      if (r && r.status === 'completed' && r.conclusion === 'failure') refl_(ut.nu, 'varning', 8, 'Bygge', 'Bygge ' + r.number + ' av launchern misslyckades', '', 'launcher');
    });
  }
  del('Loggen', function () { reflLogg_(ut.nu); });
  ut.nu.sort(function (a, b) { return b.vikt - a.vikt; });
  var text = JSON.stringify(ut);
  if (text.length < 45000) cache.put(REFL_CACHE_, text, ut.fel.length ? 60 : 300);
  return ut;
}

/** ton: varning | bra | info. flik: dit raden leder. */
function refl_(lista, ton, vikt, tagg, text, detalj, flik) {
  lista.push({ ton: ton, vikt: vikt, tagg: tagg, text: text, detalj: detalj || '', flik: flik || '' });
}
function reflNamn_(l) { return l.length > 3 ? l.slice(0, 3).join(', ') + ' och ' + (l.length - 3) + ' till' : l.length > 1 ? l.slice(0, -1).join(', ') + ' och ' + l[l.length - 1] : l[0] || ''; }
function reflSedan_(ms) {
  var h = (Date.now() - ms) / 3600000;
  return h < 1 ? 'nyss' : h < 48 ? Math.round(h) + ' tim sedan' : Math.round(h / 24) + ' dagar sedan';
}

/* ---------- Ronnys felrapporter ---------- */
/** En rapport från betasidan är vårt eget prov och räknas inte som Ronnys. */
function reflRapporter_(lista) {
  var alla = rapportVy_(), skarpa = alla.filter(function (r) { return !r.beta; }), nya = skarpa.filter(function (r) { return !r.last; }), prov = alla.length - skarpa.length;
  var vad = function (r) { return (r.val || r.text || 'Utan beskrivning').slice(0, 140); };
  if (nya.length) refl_(lista, 'varning', 10, 'Ronny', nya.length === 1 ? 'Ronny har rapporterat ett fel som du inte har läst' : 'Ronny har rapporterat ' + nya.length + ' fel som du inte har läst', vad(nya[0]) + ' · ' + reflSedan_(nya[0].tid), 'fjarrhjalp');
  else if (skarpa.length) refl_(lista, 'info', 4, 'Ronny', 'Inga nya felrapporter från Ronny', 'Senaste: ' + vad(skarpa[0]) + ' · ' + reflSedan_(skarpa[0].tid), 'fjarrhjalp');
  else refl_(lista, 'bra', 4, 'Ronny', 'Ronny har inga felrapporter liggande', prov ? prov + (prov === 1 ? ' rapport' : ' rapporter') + ' från betasidan räknas som prov' : '', 'fjarrhjalp');
}

/* ---------- Fjärrhjälp ---------- */
/** Samma brister som brist() i web/hjalp.js, i kort form. */
function reflBrist_(l) {
  if (!l) return '';
  if (!l.behorig) return 'behörigheten saknas';
  if (l.sovNat) return 'stänger av wifi när den vilar';
  if (l.adbFel) return 'ADB fungerade inte senast';
  if (l.batteriUndantag === false) return 'får stängas för att spara batteri';
  return l.remsa ? '' : 'remsan "Niklas hjälper till" får inte visas';
}
function reflHjalp_(lista, enheter) {
  var pa = enheter.filter(function (e) { return e.status === 'godkand' && !e.av; }), friska = 0;
  pa.forEach(function (e) {
    var namn = e.namn || e.modell, ronny = e.grupp === 'ronny', tyst = Date.now() - (e.sedd || 0) > (ronny ? 12 : e.grupp === 'ovriga' ? 168 : 24) * 3600000,   // någon annans telefon får vara borta en vecka
      b = reflBrist_(e.lage);
    if (tyst) refl_(lista, 'varning', ronny ? 9 : 6, 'Tyst', namn + ' har inte svarat i Fjärrhjälp', e.sedd ? 'Hördes av ' + reflSedan_(e.sedd) : '', 'fjarrhjalp');
    else if (b) refl_(lista, 'varning', ronny ? 9 : 7, 'Se över', namn + ': ' + b, 'Mer om vad som behövs står i Fjärrhjälp', 'fjarrhjalp');
    else friska++;
  });
  if (pa.length && friska === pa.length) refl_(lista, 'bra', 2, 'Fjärrhjälp', friska === 1 ? 'Enheten svarar som den ska' : (friska === 2 ? 'Båda enheterna' : 'Alla ' + friska + ' enheter') + ' svarar som de ska', '', 'fjarrhjalp');
  var vantar = enheter.filter(function (e) { return e.status === 'vantar'; }).length;
  if (vantar) refl_(lista, 'info', 5, 'Ny', vantar + (vantar === 1 ? ' enhet väntar' : ' enheter väntar') + ' på att godkännas i Fjärrhjälp', '', 'fjarrhjalp');
  var appar = apparNya_();
  if (appar) refl_(lista, 'varning', 8, 'Appar', appar + (appar === 1 ? ' app' : ' appar') + ' att se över på enheterna', 'Ny app, eller en app som fått en känslig rättighet', 'fjarrhjalp');
}
/** Nattens kopia av Ronnys data ska aldrig vara äldre än ett par dygn. */
function reflKopior_(lista, enheter) {
  var k = ronnyKopior_()[0];
  if (!k) { if (enheter.length) refl_(lista, 'varning', 6, 'Kopia', 'Det finns ingen säkerhetskopia av Ronnys data', '', 'fjarrhjalp'); return; }
  var dygn = Math.floor((Date.now() - new Date(k.tid.slice(0, 10) + 'T12:00:00Z').getTime()) / REFL_DYGN_);
  if (dygn >= 3) refl_(lista, 'varning', 6, 'Kopia', 'Säkerhetskopian av Ronnys data är ' + dygn + ' dagar gammal', '', 'fjarrhjalp');
}

/* ---------- GK Launcher ---------- */
function reflLauncher_(lista, m, hjalp, optimerad) {
  var senaste = (m.versions || []).reduce(function (s, v) { return Math.max(s, Number(v.versionCode) || 0); }, 0), stabil = Number(m.stable) || 0;
  var pol = m.policy || {}, telefoner = (m.phones || []).filter(function (p) { return !p.franko; }), efter = [], tysta = [], utan = [], bakom = '';
  var kopior = {};
  (m.backups || []).forEach(function (b) { var t = new Date(b.created).getTime(); if (t > (kopior[b.deviceId] || 0)) kopior[b.deviceId] = t; });
  telefoner.forEach(function (p) {
    var sedd = new Date(p.seen).getTime() || 0;
    if (Date.now() - sedd > 3 * REFL_DYGN_) { tysta.push(p.name); return; }   // en enhet som inte hörs av ger ingen rättvis bild av resten
    if (!(Date.now() - (kopior[p.id] || 0) < 7 * REFL_DYGN_)) utan.push(p.name);
    if (p.sekundar || !p.versionCode) return;   // appen är gemensam, ägarens konto räknas
    // Fjärrhjälp vet vilket bygge som är inlagt även när launchern inte hunnit höra av sig
    var modell = String(p.model || '').trim().toLowerCase(), har = Number(p.versionCode);
    var lika = hjalp.filter(function (e) { return e.status === 'godkand' && e.grupp !== 'ronny' && String(e.modell || '').trim().toLowerCase() === modell; });
    if (lika.length === 1 && lika[0].lage) har = Math.max(har, Number((lika[0].lage.appar || {})[HJALP_GK_]) || 0);
    var mal = p.channel === 'stabil' ? stabil : senaste, tak = (p.update || pol).maxVersionCode;
    if (mal && har < mal && !(tak && mal > tak)) efter.push(p.name + ' har b' + har + ' och ska ha b' + mal);
  });
  if (tysta.length) refl_(lista, 'varning', 6, 'Tyst', reflNamn_(tysta) + ' har inte synkat på över tre dagar', '', 'launcher');
  if (utan.length) refl_(lista, 'varning', 5, 'Kopia', reflNamn_(utan) + ' saknar säkerhetskopia från den senaste veckan', '', 'launcher');
  if (efter.length) refl_(lista, 'info', 5, 'Bygge', efter.length === 1 ? 'En enhet väntar på ett nyare bygge' : efter.length + ' enheter väntar på ett nyare bygge', efter.slice(0, 4).join('. '), 'launcher');
  else if (telefoner.length && senaste && !tysta.length) refl_(lista, 'bra', 2, 'Bygge', 'Alla enheter har det bygge de ska ha', 'Senaste är b' + senaste + (stabil ? ', stabilt är b' + stabil : ''), 'launcher');

  // Launchern optimeras var tionde bygge (Niklas stående regel)
  if (senaste) {
    var nasta = (Math.floor((optimerad || senaste) / 10) + 1) * 10;
    if (senaste >= nasta) refl_(lista, 'varning', 7, 'Optimera', 'Dags att optimera koden i launchern', 'Senast optimerad i b' + optimerad + ', nu är den på b' + senaste, '');
    else refl_(lista, 'info', 3, 'Optimera', 'Launchern behöver inte optimeras än', 'Nästa genomgång görs i b' + nasta + ', om ' + (nasta - senaste) + (nasta - senaste === 1 ? ' bygge' : ' byggen'), '');
  }
  var ahead = Number((m.pending || {}).ahead) || 0;
  if (ahead) refl_(lista, 'info', 3, 'Väntar', ahead + (ahead === 1 ? ' ändring' : ' ändringar') + ' i launchern är inte byggda än', '', 'launcher');
}

/* ---------- Loggen ---------- */
/** Ett jobb vars senaste rad är ett fel. Har det gått bra sedan dess är felet redan över. */
function reflLogg_(lista) {
  var jobb = lastJobRuns_();
  if (jobb._fel) throw new Error(jobb._fel);
  Object.keys(REFL_JOBB_).forEach(function (j) {
    var r = jobb[j] && jobb[j].last;
    // De här loggar inte när de lyckas igen, men ett nätfel som håller i sig loggas på nytt inom ett par timmar
    if (r && (j === 'fjärrhjälp' || j === 'mobil') && JOBB_NATFEL_.test(r.msg) && Date.now() - new Date(r.at).getTime() > 3 * 3600000) return;
    if (r && r.status === 'FEL') refl_(lista, 'varning', 7, 'Fel', REFL_JOBB_[j] + ': det senaste försöket misslyckades', r.msg, 'installningar');
  });
}

/* ---------- Claudes text ---------- */
function reflText_() {
  var it = dataFolder_('').searchFiles("title contains 'reflektioner-' and trashed = false"), fil = null, namn = '';
  while (it.hasNext()) {
    var f = it.next(), n = f.getName();
    if (/^reflektioner-[\d-]{10,20}\.json$/.test(n) && n > namn) { fil = f; namn = n; }   // tiden står i namnet
  }
  if (!fil) return null;
  var d = driveJson_(fil), kort = function (v, max) { return String(v == null ? '' : v).slice(0, max); }, lista = function (v, max) { return (Array.isArray(v) ? v : []).filter(Boolean).slice(0, max); };
  return {
    t: fil.getDateCreated().getTime(), sammanfattning: kort(d.sammanfattning, 400), optimerad: Number(d.optimerad) || null,
    punkter: lista(d.punkter, 8).map(function (p) { return { ton: p.ton === 'varning' || p.ton === 'bra' ? p.ton : 'info', tagg: kort(p.tagg, 16), text: kort(p.text, 240), detalj: kort(p.detalj, 400) }; }),
    projekt: lista(d.projekt, 12).map(function (p) { return { namn: kort(p.namn, 120), lage: kort(p.lage, 20), detalj: kort(p.detalj, 400) }; })
  };
}

// ===== Layout.js =====
/**
 * Hubbens layout (Niklas 2026-12-27): vilka kort som syns, plats, storlek, staplar och visning på alla flikar.
 *  - Var och en kan spara sin egen: data/layout/min-<användare>.json.
 *  - Ägaren kan skicka ut sin som standard till alla: data/layout/standard.json. Webben (web/layout.js) byter till den en gång
 *    per webbläsare, sedan gäller var och ens egna ändringar tills nästa utskick. Det senaste utskicket går att ångra.
 *
 * standard.json: { raknare, nu: { lv, tid, layout } | null, fore: samma | null, angra: true när senaste utskicket går att ångra }.
 * lv är utskickets nummer, 0 = inget. Det ligger också i Script Property LAYOUT_LV, så att "me" och "sync" kan tala om det
 * utan att röra Drive. Textstorlek och tema ingår aldrig, de är personliga.
 */
var LAYOUT_MAX_ = 200000;

function layoutLv_() { return Number(prop_('LAYOUT_LV')) || 0; }

function layoutFil_(namn) {
  var it = dataFolder_('layout').getFilesByName(namn + '.json');
  return it.hasNext() ? it.next() : null;
}
function layoutSkriv_(namn, obj) {
  var text = JSON.stringify(obj), f = layoutFil_(namn);
  if (f) f.setContent(text); else dataFolder_('layout').createFile(namn + '.json', text, 'application/json');
}
function layoutStandard_() {
  var s = driveJson_(layoutFil_('standard'));
  return { raknare: s.raknare || 0, nu: s.nu || null, fore: s.fore || null, angra: !!s.angra };
}

/** Bara det webben använder släpps igenom: { v, kol, val: { flik: {} }, plats: { "flik[:version]": {} } }. */
function layoutKolla_(l) {
  function objekt(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function del(o, re) {
    if (!objekt(o)) throw httpError_(400, 'Layouten gick inte att läsa');
    Object.keys(o).forEach(function (k) { if (!re.test(k) || !objekt(o[k])) throw httpError_(400, 'Layouten gick inte att läsa'); });
    return o;
  }
  if (!objekt(l) || l.v !== 1 || [1, 2, 4, 6, 8, 10, 12, 14, 16].indexOf(l.kol) < 0) throw httpError_(400, 'Layouten gick inte att läsa');
  var ut = { v: 1, kol: l.kol, val: del(l.val, /^[a-z]{2,20}$/), plats: del(l.plats, /^[a-z]{2,20}(:\d{1,3})?$/) };
  if (JSON.stringify(ut).length > LAYOUT_MAX_) throw httpError_(413, 'Layouten är för stor');
  return ut;
}

/** params.gor: las (standarden), lage (när något sparats), min, spara, skickaUt och angra. De två sista bara för ägaren. */
function apiLayout_(params, session) {
  var gor = String(params.gor || ''), min = 'min-' + session.user;
  if (gor === 'las') {
    var std = layoutStandard_().nu;
    return { lv: std ? std.lv : 0, layout: std ? std.layout : null };
  }
  if (/^app/.test(gor)) return apiAppLayout_(gor, params, session);
  if (gor === 'min') return { layout: driveJson_(layoutFil_(min)).layout || null };
  if (gor === 'lage') return layoutLage_(layoutStandard_(), driveJson_(layoutFil_(min)));
  if (gor === 'skickaUt' || gor === 'angra') requireOwner_(session);
  else if (gor !== 'spara') throw httpError_(400, 'Okänd åtgärd');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var s = layoutStandard_(), egen;
    if (gor === 'angra') {
      if (!s.angra) throw httpError_(409, 'Det finns inget utskick att ångra');
      s.nu = s.fore; s.fore = null; s.angra = false;
    } else {
      egen = { tid: new Date().toISOString(), layout: layoutKolla_(params.layout) };
      layoutSkriv_(min, egen);
      if (gor === 'spara') return layoutLage_(s, egen);
      s.raknare++;
      s.fore = s.nu; s.angra = true;
      s.nu = { lv: s.raknare, tid: egen.tid, layout: egen.layout };
    }
    layoutSkriv_('standard', s);
    PropertiesService.getScriptProperties().setProperty('LAYOUT_LV', String(s.nu ? s.nu.lv : 0));
    logJob_('layout', 'ÄNDRING', session.user + (gor === 'angra' ? ': ångrade senaste utskicket' : ': skickade ut layout ' + s.raknare + ' till alla'));
    return layoutLage_(s, egen || driveJson_(layoutFil_(min)));
  } finally { lock.releaseLock(); }
}

function layoutLage_(s, egen) {
  return { lv: s.nu ? s.nu.lv : 0, utskickad: s.nu ? s.nu.tid : null, sparad: egen && egen.tid || null, kanAngra: s.angra };
}

/* ---------- Androidappen Savidden (Niklas 2026-12-29) ---------- */
/*
 * Appens baslayout, skild från webbens: korten på alla flikar och appens egna val (raden längst ner, startsida, logga och maskiner).
 * Ägaren ställer i ordning den i förhandsvisningen under Mobilkontroll, Savidden-appen (web/saviddensida.js).
 *  - appSkicka: alla telefoner byter till den en gång, sedan gäller var och ens egna ändringar. Den blir också standard för nya installationer.
 *  - appNy: bara nya installationer får den. Telefoner som redan har appen rörs inte.
 * data/layout/appen.json: { raknare, nu: { lv, tid, layout } | null, ny: { tid, layout } | null, fore: { nu, ny } | null }. lv ligger också i APP_LAYOUT_LV.
 */
var APP_FLIKAR_ = ['el', 'smart', 'kameror', 'recept', 'jessi', 'ekonomi', 'launcher'];

function appLayoutLv_() { return Number(prop_('APP_LAYOUT_LV')) || 0; }

function appKolla_(a) {
  function fel() { throw httpError_(400, 'Appens inställningar gick inte att läsa'); }
  if (!a || typeof a !== 'object' || !Array.isArray(a.rad) || !Array.isArray(a.maskiner)) fel();
  if (!a.rad.length || a.rad.length > 4 || a.rad.some(function (f, i) { return APP_FLIKAR_.indexOf(f) < 0 || a.rad.indexOf(f) !== i; })) fel();
  if (a.start !== 'now' && APP_FLIKAR_.indexOf(a.start) < 0) fel();
  if (a.maskiner.length > 8) fel();
  return {
    start: a.start, rad: a.rad, logga: a.logga !== false,
    maskiner: a.maskiner.map(function (m) {
      var namn = String(m && m[0] || '').trim().slice(0, 24), kwh = Number(m && m[1]), tim = Number(m && m[2]);
      if (!namn || !(kwh > 0 && kwh <= 200) || !(tim >= 0.25 && tim <= 24)) throw httpError_(400, 'Varje maskin behöver ett namn, högst 200 kWh och mellan en kvart och 24 timmar');
      return [namn, kwh, tim];
    })
  };
}

function apiAppLayout_(gor, params, session) {
  function las() { var s = driveJson_(layoutFil_('appen')); return { raknare: s.raknare || 0, nu: s.nu || null, ny: s.ny || null, fore: s.fore || null }; }
  if (gor === 'appLas') {
    var har = las();
    return { lv: har.nu ? har.nu.lv : 0, layout: har.nu ? har.nu.layout : null, ny: har.ny ? har.ny.layout : null };
  }
  requireOwner_(session);
  if (gor === 'appLage') return appLage_(las());
  if (['appSkicka', 'appNy', 'appAngra'].indexOf(gor) < 0) throw httpError_(400, 'Okänd åtgärd');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var s = las();
    if (gor === 'appAngra') {
      if (!s.fore) throw httpError_(409, 'Det finns inget utskick att ångra');
      s.nu = s.fore.nu; s.ny = s.fore.ny; s.fore = null;
    } else {
      var l = layoutKolla_(params.layout), tid = new Date().toISOString();
      l.app = appKolla_(params.layout.app);
      if (gor === 'appSkicka') {
        s.raknare++;
        s.fore = { nu: s.nu, ny: s.ny };
        s.nu = { lv: s.raknare, tid: tid, layout: l };
      }
      s.ny = { tid: tid, layout: l };
    }
    layoutSkriv_('appen', s);
    PropertiesService.getScriptProperties().setProperty('APP_LAYOUT_LV', String(s.nu ? s.nu.lv : 0));
    logJob_('layout', 'ÄNDRING', session.user + (gor === 'appAngra' ? ': ångrade senaste utskicket till appen' : gor === 'appNy' ? ': ny standard för nya installationer av appen' : ': skickade ut appens layout ' + s.raknare + ' till alla'));
    return appLage_(s);
  } finally { lock.releaseLock(); }
}

/** Till sidan Savidden-appen. brand: hur många telefoner som har brandlarmet på, per användare. */
function appLage_(s) {
  var alla = brandTelefoner_(), per = {};
  Object.keys(alla).forEach(function (id) { per[alla[id].u] = (per[alla[id].u] || 0) + 1; });
  return {
    lv: s.nu ? s.nu.lv : 0, utskickad: s.nu ? s.nu.tid : null, standard: s.ny ? s.ny.tid : null, kanAngra: !!s.fore,
    brand: { klart: !!brandKonfig_(), telefoner: per, senast: Number(cacheText_('brand:last')) || 0, antal: Number(cacheText_('brand:antal')) || 0 }
  };
}

// ===== Savidden.js =====
/**
 * Androidappen Savidden (app/, Niklas 2026-12-27). Två saker: det appens notiser behöver, och att lägga in appen på våra enheter via Fjärrhjälp.
 *
 * Appen har bara en version, ingen Stabil och Beta, och Fjärrhjälp sköter alla uppdateringar (Niklas 2026-12-27). Valet görs per enhet i Mobilkontroll,
 * i en egen ruta, och är urkryssat tills ägaren kryssar i det, även på ägarens egna enheter (Niklas samma dag). Ronnys platta får den aldrig: den saknas i launcherns lista, och gruppen kontrolleras här.
 * SAVIDDEN_VAL: { launcherns enhets-id: true | false }. SAVIDDEN_UT: { fjärrhjälpens id: { k: version, n: försök, i: har haft appen, t: senaste försöket } }.
 * Knappen Uppdatera nu i Mobilkontroll (sv:nu:<id>, i en kvart) lägger in den direkt, även med skärmen tänd.
 */
var SAVIDDEN_APP_ = 'se.grutek.savidden', SAVIDDEN_SIDA_ = 'https://grutek.github.io/savidden-hub/app/';
// Samma filer direkt ur repot, när GitHub Pages står still (Niklas 2026-12-30). Appens signatur kontrolleras på enheten som vanligt.
var SAVIDDEN_REPO_ = 'https://raw.githubusercontent.com/GruteK/savidden-hub/main/web/app/';
var SAVIDDEN_HJALP_ = 20;   // första Fjärrhjälp som kan lägga in appen på en enhet som saknar den

/**
 * Apparna som Fjärrhjälp lägger in efter ett kryss per enhet. Samtal är telefonappen i launcherns design (gk-launcher, telefon/, Niklas 2027-01-01: "telefonen
 * tänker jag ska vara frivillig"): samma väg som Savidden, med egna val, försök och version. Ronnys platta får ingen av dem.
 * falt = fältet på enheten i svaret till Mobilkontroll, och i svaret till Fjärrhjälp heter den som nyckeln här. forval = kryssad innan någon har valt.
 */
var HJALP_INLAGDA_ = {
  savidden: { paket: SAVIDDEN_APP_, namn: 'Savidden', fil: 'Savidden-', mapp: 'app/', hjalp: SAVIDDEN_HJALP_, val: 'SAVIDDEN_VAL', ut: 'SAVIDDEN_UT', cache: 'sv', falt: 'appen', forval: function () { return false; } },
  // "du kan lägga in den automatiskt på min mobil" (Niklas 2027-01-01). Alla andra enheter är urkryssade.
  telefon: { paket: 'se.grutek.telefon', namn: 'Samtal', fil: 'Samtal-', mapp: 'telefon/', hjalp: 27, val: 'TELEFON_VAL', ut: 'TELEFON_UT', cache: 'te', falt: 'telefon', forval: niklasMobil_ }
};
function niklasMobil_(p) { return /^niklas (telefon|mobil)$/i.test(String(p.name || '').trim()) && !p.sekundar; }

/**
 * Prioriterad Beta (Niklas 2027-01-01): "När ADB är påslaget på telefonen kan appen tryckas in automatiskt direkt den är klar, då behöver den inte vänta på
 * skärm av". En ruta per enhet i kortet Enheter, ikryssad från början på Niklas mobil och platta. Verkar bara medan enheten står på Beta och ADB är på.
 * req.adb är sant bara när någon medvetet har slagit på ADB, aldrig vid Fjärrhjälps egna korta arbeten. PRIO_VAL: { launcherns enhets-id: true | false }.
 */
function prioVald_(val, p) { return val[p.id] === undefined ? niklasMobil_(p) || /^(niklas (surf)?platta|surfplatta \(niklas\))$/i.test(String(p.name || '').trim()) && !p.sekundar : val[p.id] === true; }
function prioDirekt_(e, req, las) {
  if (req.adb !== true || e.grupp !== 'vara') return false;
  var modell = String(e.modell || '').trim().toLowerCase(), val = las('PRIO_VAL', {});
  try {
    var lika = modell ? hjalpByggen_().enheter.filter(function (p) { return p.m === modell; }) : [];
    return lika.length > 0 && lika.every(function (p) { return p.beta && prioVald_(val, { id: p.id, name: p.namn }); });
  } catch (x) { return false; }   // launcherns backend svarar inte: då väntar det på släckt skärm som vanligt
}
function prioSatt_(device, pa) {
  var mobil = mobilHook_('mobil').mobil, finns = {};
  (mobil.phones || []).forEach(function (p) { if (!p.sekundar) finns[p.id] = true; });
  if (!Object.prototype.hasOwnProperty.call(finns, device)) throw httpError_(404, 'Enheten finns inte kvar');
  hjalpAndra_('PRIO_VAL', {}, function (v) {
    Object.keys(v).forEach(function (id) { if (!finns[id]) delete v[id]; });
    v[device] = pa === true;
  });
  return mobil;
}
function inlagdApp_(vilken) {
  vilken = vilken || 'savidden';
  if (!Object.prototype.hasOwnProperty.call(HJALP_INLAGDA_, vilken)) throw httpError_(400, 'Okänd app');
  return HJALP_INLAGDA_[vilken];
}
/** Ska appen finnas på enheten? val = det sparade, p = enheten ur launcherns lista. */
function inlagdVald_(a, val, p) { return val[p.id] === undefined ? a.forval(p) : val[p.id] === true; }

/** Larm och elpriser till appens notiser och ruta. Alla inloggade ser båda på Översikt. Ägaren får även Ronnys olästa felrapporter. */
function apiAppnotis_(session) {
  var p = readPart_('prices') || {};
  function dag(l) { return (l || []).map(function (s) { return { t: s.t, p: s.p }; }); }
  var ut = { larm: activeAlerts_(), priser: { today: dag(p.today), tomorrow: dag(p.tomorrow) } };
  if (session.user === hubOwner_()) {
    try { ut.rapporter = saviddenRapporter_(); } catch (x) { /* listan utelämnas: appen låter då sina notiser vara */ }
  }
  return ut;
}

/** Olästa rapporter från Ronnys sida (Felrapport.js). Filen i Drive läses bara när det finns någon. */
function saviddenRapporter_() {
  if (!rapportLage_().nya) return [];
  return rapportVy_().filter(function (r) { return !r.last; }).map(function (r) {
    return { id: r.id, beta: !!r.beta, text: (r.val || r.text || 'Utan beskrivning').slice(0, 200) };
  });
}

/** Lägger valet på varje enhet i svaret till Mobilkontroll. */
function saviddenMarkera_(mobil) {
  var enheter = hjalpLas_('HJALP_ENHETER', {});
  Object.keys(HJALP_INLAGDA_).forEach(function (vilken) {
    var a = HJALP_INLAGDA_[vilken], val = hjalpLas_(a.val, {}), ut = hjalpLas_(a.ut, {});
    (mobil.phones || []).forEach(function (p) {
      p[a.falt] = inlagdVald_(a, val, p);
      var id = p[a.falt] && saviddenHjalp_(p, enheter)[0], u = id && ut[id];
      if (u && u.k) p[a.falt + 'Ut'] = { k: u.k, n: u.n, t: u.t || 0 };
    });
  });
  var prio = hjalpLas_('PRIO_VAL', {});
  (mobil.phones || []).forEach(function (p) { if (!p.sekundar) p.prio = prioVald_(prio, p); });
  return kanalMarkera_(mobil);
}

/** Fjärrhjälpens id för en av launcherns enheter, som bara har modellen gemensamt. */
function saviddenHjalp_(p, enheter) {
  var modell = String(p.model || '').trim().toLowerCase();
  return !modell ? [] : Object.keys(enheter).filter(function (id) {
    var e = enheter[id];
    return e.status === 'godkand' && e.grupp === 'vara' && !e.av && String(e.modell || '').trim().toLowerCase() === modell;
  });
}

/** Knappen Uppdatera nu: enheten får den senaste versionen nästa gång den frågar, även med skärmen tänd, och försöken räknas om. */
function saviddenNu_(device, vilken) {
  var a = inlagdApp_(vilken), mobil = mobilHook_('mobil').mobil, p = (mobil.phones || []).filter(function (x) { return x.id === device; })[0], cache = CacheService.getScriptCache();
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (!inlagdVald_(a, hjalpLas_(a.val, {}), p)) throw httpError_(400, 'Kryssa först i att appen ska finnas på enheten');
  var ids = saviddenHjalp_(p, hjalpLas_('HJALP_ENHETER', {}));
  if (!ids.length) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  hjalpAndra_(a.ut, {}, function (u) { ids.forEach(function (id) { if (u[id]) u[id].n = 0; }); });
  cache.removeAll(ids.map(function (id) { return a.cache + ':p:' + id; }).concat(a.cache + ':ny'));
  ids.forEach(function (id) { cache.put(a.cache + ':nu:' + id, '1', 900); });
  return mobil;
}

/** Ägarens kryss i Mobilkontroll. Ett nytt val ger nya försök, även på en enhet där appen har tagits bort för hand. */
function saviddenSatt_(device, pa, vilken) {
  var a = inlagdApp_(vilken);
  device = String(device || '');
  if (!/^[\w-]{1,64}$/.test(device)) throw httpError_(400, 'Okänd enhet');
  var mobil = mobilHook_('mobil').mobil, finns = {};
  (mobil.phones || []).forEach(function (p) { finns[p.id] = true; });
  if (!finns[device]) throw httpError_(404, 'Enheten finns inte kvar');
  hjalpAndra_(a.val, {}, function (v) {
    Object.keys(v).forEach(function (id) { if (!finns[id]) delete v[id]; });
    v[device] = pa === true;
  });
  if (pa === true) PropertiesService.getScriptProperties().deleteProperty(a.ut);
  CacheService.getScriptCache().remove('hj:gv');   // enheternas förval läses om
  return mobil;
}

/**
 * Avinstallera, installera om och återställ (Niklas 2027-01-01: "logga alla inställningar, men installera utan inställningar, när det fungerar kan man
 * pröva att återställa inställningarna igen"). Ägaren trycker i Mobilkontroll, Fjärrhjälp från 1.28 gör det (Om.java) och svarar hur det gick.
 * Samtals inställningar sparas bara på telefonen. Hubben minns bara vad som hänt, APP_OM: { fjärrhjälpens id: { app: { d: launcherns enhets-id, gor, utan,
 * n: trycket, ut: när enheten fick det, svar: när den svarade, ok, text, sparat: en kopia finns på telefonen, vila } } }.
 * vila = Samtal är nyss inlagd helt ren: listorna i hubben lämnas inte till den telefonen förrän Niklas har återställt eller valt att behålla den ren.
 */
var APPOM_HJALP_ = 28, APPOM_KOPIA_ = 24, APPOM_MS_ = 900000;   // APPOM_KOPIA_ = första Samtal som kan lämna ut sina inställningar

function appomBe_(device, vilken, gor, utan) {
  var a = inlagdApp_(vilken), mobil = mobilHook_('mobil').mobil, p = (mobil.phones || []).filter(function (x) { return x.id === device; })[0], enheter = hjalpLas_('HJALP_ENHETER', {});
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (['bort', 'om', 'ater', 'behall'].indexOf(gor) < 0) throw httpError_(400, 'Okänd åtgärd');
  if (p.sekundar) throw httpError_(400, 'Gör det från ägarens konto på enheten');
  var ids = saviddenHjalp_(p, enheter), id = ids[0];
  if (!id) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  if (ids.length > 1) throw httpError_(400, 'Flera enheter av samma modell har Fjärrhjälp');
  var kand = enheter[id].kand || {}, fore = (hjalpLas_('APP_OM', {})[id] || {})[vilken] || {};
  if (gor === 'behall') {
    hjalpAndra_('APP_OM', {}, function (o) { if (o[id] && o[id][vilken]) { o[id][vilken].vila = 0; o[id][vilken].sparat = 0; } });
    return mobil;
  }
  if (!(kand[HJALP_APP_] >= APPOM_HJALP_)) throw httpError_(400, 'Fjärrhjälp 1.' + APPOM_HJALP_ + ' behövs på enheten');
  if (fore.n && !fore.svar && Date.now() - fore.n < (fore.ut ? 300000 : 0)) throw httpError_(400, 'Något är redan på väg till enheten');
  if (gor === 'om') {
    if (!inlagdVald_(a, hjalpLas_(a.val, {}), p)) throw httpError_(400, 'Kryssa först i att appen ska finnas på enheten');
    if (vilken === 'telefon' && !utan && kand[a.paket] && !(kand[a.paket] >= APPOM_KOPIA_)) throw httpError_(400, 'Samtal 1.' + APPOM_KOPIA_ + ' behövs på telefonen för att inställningarna ska gå att spara');
    if (!saviddenVersion_(a)) throw httpError_(502, 'Den senaste versionen går inte att hämta just nu');
  }
  if (gor === 'ater' && !fore.sparat) throw httpError_(400, 'Det finns inga sparade inställningar');
  if (gor === 'bort') mobil = saviddenSatt_(device, false, vilken);
  hjalpAndra_('APP_OM', {}, function (o) {
    Object.keys(o).forEach(function (k) { if (!enheter[k]) delete o[k]; });
    (o[id] = o[id] || {})[vilken] = { d: device, gor: gor, utan: utan ? 1 : 0, n: Math.max(Date.now(), (fore.n || 0) + 1), vila: fore.vila || 0, sparat: fore.sparat || 0 };
  });
  fbVack_(id, true);
  return mobil;
}

/** Det Fjärrhjälp ska göra nu, eller null. Skickas en gång, även med skärmen tänd. */
function appomUt_(id, e, req, las, nu) {
  var rader = las('APP_OM', {})[id];
  if (!rader || e.grupp !== 'vara' || !(Number((req.appar || {})[HJALP_APP_]) >= APPOM_HJALP_) || !req.wifi || !req.behorig) return null;
  var vilken = Object.keys(rader).filter(function (k) { return HJALP_INLAGDA_[k] && rader[k].n && !rader[k].ut && nu - rader[k].n < APPOM_MS_; })[0];
  if (!vilken) return null;
  var a = HJALP_INLAGDA_[vilken], r = rader[vilken], v = r.gor === 'om' ? saviddenVersion_(a) : null;
  if (r.gor === 'om' && !v) return null;
  var ren = r.gor === 'om' && vilken === 'telefon';
  hjalpAndra_('APP_OM', {}, function (o) { var x = (o[id] || {})[vilken]; if (x && x.n === r.n) { x.ut = nu; x.forut = x.vila; if (ren) x.vila = 1; } });
  // Går den nya inte in efter avinstallationen ska den vanliga vägen försöka igen, i stället för att tro att någon tog bort appen för hand
  if (r.gor === 'om') hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: v.kod, n: 0, i: 0, t: 0 }; });
  if (ren) samvRensa_(r.d);
  logJob_('fjärrhjälp', 'OK', a.namn + ': ' + { bort: 'avinstalleras', om: 'installeras om', ater: 'inställningarna återställs' }[r.gor] + ' på ' + id);
  var ut = { app: vilken, gor: r.gor, n: r.n, utan: !!r.utan };
  return v ? Object.assign(ut, { url: v.url, sha256: v.sha256 }) : ut;
}

/** Svaret följer med i varje fråga, så bara det första räknas. */
function appomSvar_(id, s, las, nu) {
  var r = s && typeof s === 'object' && Object.prototype.hasOwnProperty.call(HJALP_INLAGDA_, s.app) && (las('APP_OM', {})[id] || {})[s.app];
  if (!r || r.n !== Number(s.n) || r.svar) return;
  hjalpAndra_('APP_OM', {}, function (o) {
    var x = (o[id] || {})[s.app];
    if (!x || x.n !== r.n || x.svar) return;
    x.svar = nu; x.ok = s.ok === true ? 1 : 0; x.text = hjalpText_(s.text, 200); x.sparat = s.sparat === true && !(x.gor === 'ater' && x.ok) ? 1 : 0;
    if (x.gor === 'om' && s.borta !== true) x.vila = x.forut || 0;   // appen rördes aldrig
    if (x.ok && x.gor !== 'om') x.vila = 0;
  });
}

/** Ligger Samtal helt ren på telefonen just nu? device = launcherns id. */
function appomVila_(device) {
  var o = hjalpLas_('APP_OM', {});
  return Object.keys(o).some(function (id) { var r = o[id].telefon; return r && r.d === device && !!r.vila; });
}

/** farsk = någon väntar på nästa version: fråga om efter två minuter i stället för tio, och förbi Pages eget lager. */
function saviddenVersion_(a, farsk) {
  a = a || HJALP_INLAGDA_.savidden;
  var cache = CacheService.getScriptCache(), text = cacheText_(a.cache + ':ny');
  if (farsk) { if (cache.get(a.cache + ':nf')) farsk = false; else { cache.put(a.cache + ':nf', '1', 120); text = null; } }
  if (text === null) {
    text = '';
    var bast = null;
    [SAVIDDEN_SIDA_, SAVIDDEN_REPO_].forEach(function (bas) {
      bas = bas.replace(/app\/$/, a.mapp);
      try {
        var r = UrlFetchApp.fetch(bas + 'version.json' + (farsk ? '?t=' + Date.now() : ''), { muteHttpExceptions: true });
        var v = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : {};
        if (v.kod > (bast ? bast.kod : 0) && /^[0-9a-f]{64}$/.test(v.sha256)) bast = { kod: Number(v.kod), sha256: v.sha256, url: bas + a.fil + Number(v.kod) + '.apk' };
      } catch (x) { /* den andra adressen, eller nytt försök om tio minuter */ }
    });
    if (bast) text = JSON.stringify(bast);
    cache.put(a.cache + ':ny', text, 600);
    delaText_(a.cache + ':ny', text);
  }
  try { var ny = JSON.parse(text); return ny.kod > 0 && ny.url ? ny : null; } catch (x) { return null; }
}

/**
 * Det Fjärrhjälp ska installera nu, eller null. Skärmen ska vara släckt, utom efter Uppdatera nu och med Prioriterad Beta. Enheten säger inte om det gick, det syns först på
 * versionen den har nästa gång. Tre försök görs med tio minuter emellan, sedan ett var sjätte timme: en enhet som används mycket hann förr
 * göra slut på försöken och fick aldrig versionen (Niklas telefon 2026-12-27).
 */
function hjalpSavidden_(id, e, req, las, vilken) {
  var a = inlagdApp_(vilken), appar = req.appar || {}, har = Number(appar[a.paket]) || 0;
  if (e.grupp !== 'vara' || !(Number(appar[HJALP_APP_]) >= a.hjalp) || !req.wifi || !req.behorig) return null;
  var adb = prioDirekt_(e, req, las), direkt = adb || !!cacheText_(a.cache + ':nu:' + id);
  if (!direkt && (req.skarm !== false || !(req.laddar || Number(req.batteri) >= 30))) return null;
  var cache = CacheService.getScriptCache(), rad = las(a.ut, {})[id] || {};
  if (har && !rad.i) hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: rad.k || 0, n: rad.n || 0, i: 1, t: rad.t || 0 }; });
  if (!har && rad.i) return null;   // borttagen för hand på enheten: kommer inte tillbaka förrän krysset sätts igen
  var v = saviddenVersion_(a, adb);
  if (!v || har >= v.kod || rad.k === v.kod && rad.n >= 3 && Date.now() - (rad.t || 0) < 6 * 3600000 || cacheText_(a.cache + ':p:' + id)) return null;
  try {
    var modell = String(e.modell || '').trim().toLowerCase(), val = las(a.val, {});
    var lika = hjalpByggen_().enheter.filter(function (p) { return p.m === modell; });
    if (!lika.length || !lika.every(function (p) { return p.id && inlagdVald_(a, val, { id: p.id, name: p.namn }); })) return null;
    cache.put(a.cache + ':p:' + id, '1', 600);
    if (direkt) cache.remove(a.cache + ':nu:' + id);
    hjalpAndra_(a.ut, {}, function (u) { u[id] = { k: v.kod, n: rad.k === v.kod ? rad.n + 1 : 1, i: har ? 1 : 0, t: Date.now() }; });
    logJob_('fjärrhjälp', 'OK', a.namn + ' 1.' + v.kod + ' till ' + id + (direkt ? ' direkt' : ''));
    return { direkt: direkt, kod: v.kod, url: v.url, sha256: v.sha256 };
  } catch (x) {
    if (!cache.get(a.cache + ':f')) { cache.put(a.cache + ':f', '1', 3600); logJob_('fjärrhjälp', 'FEL', a.namn + ': ' + x.message); }
    return null;
  }
}

// ===== Brand.js =====
/**
 * Brandlarm som notis i Savidden-appen (Niklas 2026-12-27, för både honom och Jessi). Ett komplement till brandvarnarna, aldrig en ersättning.
 *
 * Kedjan: varnaren -> Smart Life -> hubben läser enheterna -> Googles push (Firebase Cloud Messaging, hög prioritet) -> appen, även när telefonen vilar.
 * Triggern jobRegler läser enheterna varje minut så länge någon telefon har brandlarmet på. Dessutom kollas varje färsk enhetslista
 * som hubben ändå hämtar (webben, launcherna), eftersom brandKolla_ ropas från nedisDevices_.
 *
 * Script Properties:
 *   FIREBASE_NYCKEL   tjänstkontots JSON-fil, hemlig. Sätts under Inställningar, Nycklar.
 *   FIREBASE_APP      google-services.json. Inte hemlig, appen får värdena härifrån så att APK:n inte behöver bytas.
 *   BRAND_TELEFONER   { appens id: { u: användare, s: inloggningen, f: push-adress, el: 1 när ägaren även vill ha notisen från Elvakt.js } }
 *   BRAND_LAGE        { larm: { varnare: { t, n: namn, ok: [telefoner som fått det] } }, prov: { telefon: tid }, tyst, tystSagt }
 */
var BRAND_MAX_ = 8, BRAND_TYST_MS_ = 3600000, BRAND_FORSOK_MS_ = 3600000;

function brandLas_(nyckel) { try { return JSON.parse(prop_(nyckel) || '{}') || {}; } catch (e) { return {}; } }
/** Telefonerna som ska larmas. En borttagen användares telefoner räknas inte. */
function brandTelefoner_() {
  var alla = brandLas_('BRAND_TELEFONER'), finns = {};
  Object.keys(alla).forEach(function (id) {
    var u = alla[id].u;
    if (finns[u] === undefined) finns[u] = !!prop_('HUB_HASH_' + u);
    if (!finns[u]) delete alla[id];
  });
  return alla;
}
function brandPa_() { return prop_('BRAND_TELEFONER').length > 2; }

/** Läser, ändrar och sparar läget. Hela ändringen görs under lås, så att två körningar inte skriver över varandra. */
function brandAndra_(nyckel, fn) { return hjalpAndra_(nyckel, {}, fn); }

/* ---------- Från appen ---------- */

/** Det appen behöver för att kunna ta emot push, eller null när Firebase inte är inställt. */
function brandKonfig_() {
  try {
    var g = JSON.parse(prop_('FIREBASE_APP') || 'null');
    if (!g || !prop_('FIREBASE_NYCKEL')) return null;
    var c = g.client.filter(function (k) { return k.client_info.android_client_info.package_name === SAVIDDEN_APP_; })[0];
    return { projekt: g.project_info.project_id, avsandare: g.project_info.project_number, app: c.client_info.mobilesdk_app_id, nyckel: c.api_key[0].current_key };
  } catch (e) { return null; }
}

/** Appen anmäler sig när valet ändras och därefter vid varje vanlig koll, så att en tappad anmälan rättar sig själv. params: { id, pa, f, prov, el } */
function apiBrand_(params, session) {
  var id = String(params.id || ''), f = String(params.f || '');
  if (!/^[0-9a-f]{32}$/.test(id)) throw httpError_(400, 'Ogiltig telefon');
  if (params.pa === true && f) {
    if (!/^[\w:.-]{60,400}$/.test(f)) throw httpError_(400, 'Ogiltig push-adress');
    var har = brandLas_('BRAND_TELEFONER'), jag = har[id], el = params.el === true && session.user === hubOwner_() ? 1 : 0, forsta = !Object.keys(har).length;
    if (!jag || jag.f !== f || jag.u !== session.user || jag.s !== session.key || (jag.el || 0) !== el) {
      brandAndra_('BRAND_TELEFONER', function (alla) {
        if (!alla[id] && Object.keys(alla).length >= BRAND_MAX_) throw httpError_(429, 'För många telefoner har brandlarmet på');
        Object.keys(alla).forEach(function (k) { if (alla[k].f === f) delete alla[k]; });
        alla[id] = { u: session.user, s: session.key, f: f };
        if (el) alla[id].el = 1;
      });
      if (!jag) logJob_('brand', 'OK', 'brandlarm på i en telefon (' + session.user + ')');
    }
    if (forsta) reglerSchema_();
  } else if (params.pa === false) brandTaBort_(function (t, k) { return k === id; });
  if (params.prov === true) {
    if (!brandLas_('BRAND_TELEFONER')[id]) throw httpError_(400, 'Slå på brandlarmet först');
    brandAndra_('BRAND_LAGE', function (l) { l.prov = l.prov || {}; l.prov[id] = Date.now(); });
  }
  return brandVy_(session);
}

/** Läget som appen visar, och pågående larm som reserv om en push skulle ha kommit bort. */
function brandVy_(session) {
  var l = brandLas_('BRAND_LAGE'), larm = l.larm || {}, el = session.user === hubOwner_() ? elvaktLage_().lage : null;
  return {
    konfig: brandKonfig_(), senast: Number(cacheText_('brand:last')) || 0, antal: Number(cacheText_('brand:antal')) || 0,
    larm: Object.keys(larm).map(function (id) { return { id: id, t: larm[id].t, namn: larm[id].n }; }),
    el: el ? elvaktNotis_(el) : null
  };
}

/** Tar bort telefoner: valet stängt av, utloggning eller en adress som inte finns längre. */
function brandTaBort_(vilka) {
  var alla = brandLas_('BRAND_TELEFONER'), bort = Object.keys(alla).filter(function (k) { return vilka(alla[k], k); });
  if (!bort.length) return;
  var kvar = brandAndra_('BRAND_TELEFONER', function (a) { bort.forEach(function (k) { delete a[k]; }); return Object.keys(a).length; });
  logJob_('brand', 'OK', 'brandlarm av i ' + bort.length + ' telefon' + (bort.length > 1 ? 'er' : ''));
  if (!kvar) reglerSchema_();
}

/* ---------- Kollen ---------- */

/** Ropas med varje färsk enhetslista. Får aldrig stoppa den som hämtade listan. */
function brandKolla_(enheter) {
  if (!brandPa_()) return;
  try { brandKollaNu_(enheter); }
  catch (e) { console.error('Brandlarm: ' + e.message); }
}

function brandKollaNu_(enheter) {
  var nu = Date.now(), varnare = enheter.filter(reglerArBrand_), larmar = varnare.filter(reglerBrandLarm_), cache = CacheService.getScriptCache();
  cache.putAll({ 'brand:last': String(nu), 'brand:antal': String(varnare.length) }, 21600);
  var l = brandLas_('BRAND_LAGE'), fore = l.larm || {}, prov = l.prov || {};
  if (!larmar.length && !Object.keys(fore).length && !Object.keys(prov).length && !l.tyst) return;

  var telefoner = brandTelefoner_(), alla = Object.keys(telefoner), ut = [], pagar = {}, over = [];
  larmar.forEach(function (d) {
    // Samma larm: skicka bara till dem som inte fått det. Nya försök i en timme.
    var a = fore[d.id] || { t: nu, n: d.name, ok: [] };
    pagar[d.id] = a;
    if (nu - a.t > BRAND_FORSOK_MS_) return;
    alla.forEach(function (tel) { if (a.ok.indexOf(tel) === -1) ut.push({ tel: tel, larm: d.id, data: { typ: 'brand', id: d.id, namn: a.n, t: a.t } }); });
  });
  Object.keys(fore).forEach(function (id) {
    // En varnare som försvunnit ur listan kan ha brunnit upp: då är larmet inte över
    if (pagar[id]) return;
    if (!varnare.some(function (d) { return d.id === id; }) && nu - fore[id].t < 24 * 3600000) { pagar[id] = fore[id]; return; }
    over.push(id);
    fore[id].ok.forEach(function (tel) { if (telefoner[tel]) ut.push({ tel: tel, data: { typ: 'over', id: id, namn: fore[id].n, t: nu } }); });
  });
  Object.keys(prov).forEach(function (tel) { if (telefoner[tel] && nu - prov[tel] < 600000) ut.push({ tel: tel, prov: true, data: { typ: 'prov', id: 'prov', namn: '', t: prov[tel] } }); });
  if (l.tystSagt) alla.forEach(function (tel) { ut.push({ tel: tel, data: { typ: 'kontakt', id: 'kontakt', namn: '', t: nu } }); });

  var gick = brandSkicka_(ut, telefoner);
  brandAndra_('BRAND_LAGE', function (s) {
    var nyss = s.larm || {}, nya = {};
    Object.keys(pagar).forEach(function (id) {
      var a = nyss[id] || pagar[id];
      ut.forEach(function (m, i) { if (m.larm === id && gick[i] && a.ok.indexOf(m.tel) === -1) a.ok.push(m.tel); });
      nya[id] = a;
    });
    // Ett larm som en annan körning just har sett ska inte försvinna
    Object.keys(nyss).forEach(function (id) { if (!nya[id] && over.indexOf(id) === -1) nya[id] = nyss[id]; });
    s.larm = nya;
    Object.keys(s.prov || {}).forEach(function (tel) { if (prov[tel] === s.prov[tel] && ut.some(function (m, i) { return m.prov && m.tel === tel && gick[i]; }) || nu - s.prov[tel] >= 600000) delete s.prov[tel]; });
    delete s.tyst;
    delete s.tystSagt;
  });
  larmar.forEach(function (d) { if (!fore[d.id]) logJob_('brand', 'LARM', d.name + ' larmar, notis till ' + ut.filter(function (m, i) { return m.larm === d.id && gick[i]; }).length + ' av ' + alla.length + ' telefoner'); });
  over.forEach(function (id) { logJob_('brand', 'OK', fore[id].n + ' larmar inte längre'); });
}

/** Triggern kunde inte läsa varnarna. Efter en timme får telefonerna veta det, en gång. */
function brandTyst_(fel) {
  try {
    var nu = Date.now(), l = brandLas_('BRAND_LAGE');
    if (!l.tyst) { brandAndra_('BRAND_LAGE', function (s) { s.tyst = s.tyst || nu; }); return; }
    if (l.tystSagt || nu - l.tyst < BRAND_TYST_MS_) return;
    var telefoner = brandTelefoner_(), ut = Object.keys(telefoner).map(function (tel) { return { tel: tel, data: { typ: 'tyst', id: 'kontakt', namn: '', t: l.tyst } }; });
    if (!brandSkicka_(ut, telefoner).some(Boolean)) return;
    brandAndra_('BRAND_LAGE', function (s) { s.tystSagt = 1; });
    logJob_('brand', 'FEL', 'når inte brandvarnarna sedan ' + fmtTime_(l.tyst) + ': ' + fel);
  } catch (e) { console.error('Brandlarm: ' + e.message); }
}

/** Enhetslistan till triggern: alltid färsk när någon telefon har brandlarmet på, annars null. */
function brandVakt_() {
  if (!brandPa_()) return null;
  try {
    CacheService.getScriptCache().remove('nedis:devices');
    return nedisDevices_();
  } catch (e) { brandTyst_(e.message); return null; }
}

/* ---------- Push ---------- */

/** Tjänstkontots tillfälliga nyckel, sparad i 50 minuter. */
function brandToken_(k) {
  var cache = CacheService.getScriptCache(), har = cache.get('brand:token');
  if (har) return har;
  var nu = Math.floor(Date.now() / 1000), b64 = function (v) { return Utilities.base64EncodeWebSafe(v).replace(/=+$/, ''); };
  var del = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: k.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: nu, exp: nu + 3600 }));
  var svar = fetchJson_('https://oauth2.googleapis.com/token', { method: 'post', payload: {
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: del + '.' + b64(Utilities.computeRsaSha256Signature(del, k.private_key)) } }, 'Firebase');
  cache.put('brand:token', svar.access_token, 3000);
  return svar.access_token;
}

/** Skickar till Google (lugn = får vänta tills telefonen ändå vaknar). Returnerar vilka som togs emot. En adress som inte finns längre tas bort, resten försöker nästa minut igen. */
function brandSkicka_(ut, telefoner) {
  if (!ut.length) return [];
  var gick = ut.map(function () { return false; }), doda = [];
  try {
    var k = JSON.parse(prop_('FIREBASE_NYCKEL', true)), token = brandToken_(k);
    UrlFetchApp.fetchAll(ut.map(function (m) {
      var data = {};
      Object.keys(m.data).forEach(function (n) { data[n] = String(m.data[n]); });
      return {
        url: 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(k.project_id) + '/messages:send', method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + token },
        payload: JSON.stringify({ message: { token: telefoner[m.tel].f, data: data, android: { priority: m.lugn ? 'NORMAL' : 'HIGH', ttl: m.prov ? '600s' : '3600s' } } })
      };
    })).forEach(function (r, i) {
      var kod = r.getResponseCode();
      gick[i] = kod === 200;
      if (gick[i]) return;
      if (kod === 401) CacheService.getScriptCache().remove('brand:token');
      if (kod === 404 && /UNREGISTERED/.test(r.getContentText())) doda.push(ut[i].tel);
      else brandFel_('push svarade ' + kod);
    });
  } catch (e) { brandFel_(e.message); }
  if (doda.length) brandTaBort_(function (t, id) { return doda.indexOf(id) !== -1 && t.f === telefoner[id].f; });
  return gick;
}

function brandFel_(text) {
  var cache = CacheService.getScriptCache();
  if (cache.get('brand:fel')) return;
  cache.put('brand:fel', '1', 600);
  logJob_('brand', 'FEL', text);
}

// ===== EkoMer.js =====
/**
 * Ekonomi: det som gamla ekonomisidan kunde ändra och hubben inte hade (Niklas 2026-12-29: "Allt som saknas").
 *
 *   Sparandet    levande saldon: basvärde + det som importerats efter datumet, i stället för stillbilden från flytten
 *   Inställningar sparmål, räkningskategorier, varningsgränser, väntade kostnader, dolda varningar, överföringar, namn
 *   Företaget    försäljning, kostnader, produkter, produktion och fakturor, flytt från och till privat
 *
 * Filer i data/eko/: sparkonton-<agare>.json { konton: [{ id, n, t, bas, per, kalla }] }. kalla.typ är
 * 'hand' (uppdateras för hand), 'avanza' (monster = kontonamn i Avanzas export, * = vad som helst),
 * 'rader' (alla rader i kontot konto efter datumet) eller 'saldo' (bankens eget saldo i kontot konto).
 * Saknas filen räknas den ut ur stillbilden (sparande-<agare>.json) och sparas vid första ändringen.
 */

function ekoLast_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function ekoNyttId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function ekoIdag_() { return Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd'); }
function ekoOre_(v) { return Math.round(v * 100) / 100; }

/* ---------- sparkonton ---------- */
function ekoKontoId_(agare, flik) { return (agare + '.' + flik).toLowerCase().replace(/[^a-z0-9åäö]+/g, '-'); }

/* Vad kolumnen "Matchar kontonamn" i arket betydde. */
function ekoSparKalla_(konfig, agare, hur, auto) {
  var h = ekoTxt_(hur), egna = konfig.konton.filter(function (k) { return k.agare === agare; }), hitta = function (f) { return egna.filter(f)[0]; }, k;
  if (/bank import/i.test(h)) { k = hitta(function (x) { return x.typ === 'bank'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (/ica räkningar/i.test(h)) { k = hitta(function (x) { return x.roll === 'rak'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (/ica konto/i.test(h)) { k = hitta(function (x) { return x.roll === 'ica'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (auto) {
    k = hitta(function (x) { return x.id === ekoKontoId_(agare, h) || x.namn.toLowerCase() === h.toLowerCase(); });
    if (k) return { typ: 'saldo', konto: k.id };
  }
  if (h && h !== '-' && !/för hand/i.test(h) && hitta(function (x) { return x.typ === 'avanza'; })) return { typ: 'avanza', monster: h.slice(0, 80) };
  return { typ: 'hand' };
}
function ekoSparKonton_(konfig, agare) {
  var fil = ekoLas_('sparkonton-' + agare);
  if (fil && Array.isArray(fil.konton)) return fil.konton;
  var snap = ekoLas_('sparande-' + agare), ut = [];
  if (!snap || !snap.varden) return ut;
  var v = snap.varden, d = snap.visas, fm = snap.formler, h = -1, i;
  for (i = 0; i < d.length; i++) { if (d[i][1] === 'Konto') { h = i; break; } }
  if (h < 0) return ut;
  for (i = h + 1; i < d.length && d[i][1] !== 'Totalt'; i++) {
    if (!d[i][1]) continue;
    var bas = ekoNum_(v[i][3]);
    ut.push({ id: 'k' + (i + 1), n: ekoTxt_(d[i][1]), t: ekoTxt_(d[i][2]), bas: bas === null ? 0 : ekoOre_(bas), per: ekoIso_(v[i][4]) || ekoIso_(d[i][4]),
      kalla: ekoSparKalla_(konfig, agare, d[i][9], !!fm[i][3]) });
  }
  return ut;
}

/* Ett kontos rader som { d, a, s, c (Avanzakontots namn), t (Avanzas typ) }. */
function ekoKontoRader_(k) {
  var kol = { swed: [1, 6, 7], avanza: [0, 6, -1], ica: [0, 3, 4], bank: [0, 2, 3] }[k.typ] || [0, 2, 3], ut = [];
  (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
    var d = ekoIso_(r[kol[0]]), a = ekoNum_(r[kol[1]]);
    if (!d || a === null) return;
    ut.push({ d: d, a: a, s: kol[2] < 0 ? null : ekoNum_(r[kol[2]]), c: k.typ === 'avanza' ? ekoTxt_(r[1]).toLowerCase() : '', t: k.typ === 'avanza' ? ekoTxt_(r[2]) : '' });
  });
  return ut;
}
function ekoJoker_(m) { return new RegExp('^' + ekoTxt_(m).toLowerCase().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); }

/* Värdet just nu för ett konto, med månadernas in och ut när importerna har dem. */
function ekoSparVarde_(k, radlista) {
  var o = { id: k.id, n: k.n, t: k.t, bas: k.bas, per: k.per, kalla: k.kalla.typ, auto: k.kalla.typ === 'saldo', v: k.bas, nya: 0, senast: '', manader: [] };
  var rader = k.kalla.typ === 'hand' ? [] : k.kalla.typ === 'avanza' ? (function () { var rx = ekoJoker_(k.kalla.monster); return radlista('avanza').filter(function (r) { return rx.test(r.c); }); })() : radlista(k.kalla.konto);
  if (!rader.length) return o;
  o.senast = rader.reduce(function (m, r) { return r.d > m ? r.d : m; }, '');
  // Köp och sälj i Avanza flyttar bara pengar mellan saldo och fonder: bara insättningar, uttag och överföringar är in och ut
  var flode = k.kalla.typ === 'avanza' ? rader.filter(function (r) { return /ins[aä]ttning|uttag|överföring/i.test(r.t); }) : rader;
  o.manader = ekoKontoManader_(flode).slice(-24).map(function (m) { return { m: m.m, inn: m.inn, ut: m.ut, n: m.n }; });
  if (k.kalla.typ === 'saldo') {
    var man = ekoKontoManader_(rader), sist = man[man.length - 1];
    if (sist && sist.saldo !== null) { o.v = sist.saldo; o.per = sist.sist; }
    return o;
  }
  rader.forEach(function (r) { if (r.d > k.per && !(k.kalla.typ === 'avanza' && r.t === 'Köp')) o.nya += r.a; });
  o.nya = ekoOre_(o.nya); o.v = ekoOre_(k.bas + o.nya);
  return o;
}

/* Avanza per år: nysparande (insättningar och överföringar utifrån, flyttar mellan egna konton tar ut varandra) och ränta minus skatt. */
function ekoAvanzaAr_(rader) {
  var ar = {}, sist = '', ranta12 = 0;
  rader.forEach(function (r) {
    var y = r.d.slice(0, 4), o = ar[y] || (ar[y] = { ar: y, nytt: 0, netto: 0 });
    if (r.d > sist) sist = r.d;
    if (/^ins[aä]ttning/i.test(r.t) || r.t === 'Intern överföring') o.nytt += r.a;
    else if (/^inlåningsränta|^preliminärskatt/i.test(r.t)) o.netto += r.a;
  });
  if (sist) {
    var fran = (+sist.slice(0, 4) - 1) + sist.slice(4);
    rader.forEach(function (r) { if (r.d > fran && /^inlåningsränta/i.test(r.t)) ranta12 += r.a; });
  }
  return { ar: Object.keys(ar).sort().map(function (y) { var o = ar[y]; return { ar: y, nytt: ekoOre_(o.nytt), netto: ekoOre_(o.netto) }; }), ranta12: ekoOre_(ranta12), sist: sist };
}

function ekoSparande_(params) {
  return ekoCached_('sparande2', params, function () {
    var konfig = ekoKonfigJson_(), minne = {};
    function en(agare, namn) {
      function rader(vad) {
        var nyckel = vad === 'avanza' ? agare + ':avanza' : vad;
        if (!minne[nyckel]) {
          minne[nyckel] = [];
          konfig.konton.filter(function (k) { return vad === 'avanza' ? k.agare === agare && k.typ === 'avanza' : k.id === vad; })
            .forEach(function (k) { minne[nyckel] = minne[nyckel].concat(ekoKontoRader_(k)); });
        }
        return minne[nyckel];
      }
      var o = { id: agare, namn: namn, konton: ekoSparKonton_(konfig, agare).map(function (k) { return ekoSparVarde_(k, rader); }), totalt: 0, avanza: null };
      o.konton.forEach(function (k) { o.totalt += k.v; });
      o.totalt = ekoOre_(o.totalt);
      if (rader('avanza').length) o.avanza = ekoAvanzaAr_(rader('avanza'));
      return o;
    }
    return { personer: konfig.personer.map(function (p) { return en(p.id, p.namn); }), gemensam: en('gem', 'Gemensamt') };
  });
}

/* Justera saldo, byta namn på, lägga till eller ta bort ett sparkonto. */
function ekoSparaSaldo_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare);
  return ekoLast_(function () {
    var lista = ekoSparKonton_(konfig, agare), k = lista.filter(function (x) { return x.id === params.id; })[0];
    if (params.ta_bort) {
      if (!k) throw httpError_(404, 'Kontot finns inte.');
      lista = lista.filter(function (x) { return x !== k; });
    } else {
      var saldo = ekoNum_(params.saldo), per = ekoIso_(params.per);
      if (params.id && !k) throw httpError_(404, 'Kontot finns inte. Hämta om sidan och försök igen.');
      if (!k) {
        k = { id: ekoNyttId_(), n: '', t: '', bas: 0, per: '', kalla: { typ: 'hand' } };
        if (!ekoTxt_(params.namn)) throw httpError_(400, 'Skriv vad kontot heter.');
        if (lista.length >= 60) throw httpError_(400, 'För många konton.');
        lista.push(k);
      }
      if (params.namn !== undefined && ekoTxt_(params.namn)) k.n = ekoTxt_(params.namn).slice(0, 60);
      if (params.typ !== undefined) k.t = ekoTxt_(params.typ).slice(0, 60);
      if (k.kalla.typ !== 'saldo') {
        if (saldo === null || Math.abs(saldo) > 1e9) throw httpError_(400, 'Skriv saldot som ett tal.');
        if (!per || per > ekoIdag_()) throw httpError_(400, 'Välj dagen då saldot lästes av.');
        k.bas = ekoOre_(saldo); k.per = per;
      }
    }
    ekoSkriv_('sparkonton-' + agare, { konton: lista });
    return { ok: true };
  });
}

/* ---------- inställningar ---------- */
var EKO_ET_VANTADE_ = 'Väntade kostnader (månad=kategori)';
var EKO_RAKN_STD_ = ['Räkningar', 'Avbetalningar', 'Telefon & Internet', 'Försäkring & Avgifter'];

function ekoExtRa_(inst) {
  try { return JSON.parse((inst.etiketter || {})[EKO_LABEL_EXT_] || '{}') || {}; } catch (e) { return {}; }
}
/* Samma fält, gränser och standardvärden som i gamla appen. */
function ekoExtRen_(x) {
  x = x || {};
  function n(v, lo, hi, d) { v = Math.round(+v); return isNaN(v) ? d : Math.max(lo, Math.min(hi, v)); }
  function proc(v, d) { v = parseFloat(String(v).replace(',', '.')); return isNaN(v) ? d : Math.max(0, Math.min(60, Math.round(v * 100) / 100)); }
  function t(s, m) { return ekoTxt_(s).replace(/\r/g, '').slice(0, m); }
  function nycklar(d, gemener) {
    var o = {};
    Object.keys(d || {}).slice(-300).forEach(function (k) { var kk = ekoTxt_(k).replace(/[\r\n]+/g, ' ').slice(0, 140); if (gemener) kk = kk.toLowerCase(); if (kk) o[kk] = 1; });
    return o;
  }
  var w = x.warn || {}, wi = w.ica || {}, wr = w.rak || {}, ex = x.external || {}, rm = x.remind || {}, m = x.tax || {}, v = x.inv || {};
  return {
    warn: { ica: { min: n(wi.min, 0, 1e7, 0), drop: n(wi.drop, 0, 1e7, 150) }, rak: { min: n(wr.min, 0, 1e7, 0), drop: n(wr.drop, 0, 1e7, 150) } },
    food: n(x.food, 0, 1e7, 0),
    external: { names: ekoTxt_(ex.names).replace(/[\r\n]+/g, '|').slice(0, 400), income: !!ex.income },
    remind: { late: n(rm.late, 0, 30, 0), days: n(rm.days, 7, 120, 35) },
    biz: t(x.biz, 1500),
    tax: { reg: !!m.reg, incl: m.incl !== false, rate: [25, 12, 6].indexOf(+m.rate) >= 0 ? +m.rate : 25, cr: [25, 12, 6, 0].indexOf(+m.cr) >= 0 ? +m.cr : 25,
      per: ['year', 'quarter', 'month'].indexOf(m.per) >= 0 ? m.per : 'year', nov: t(m.nov, 200), ea: proc(m.ea, 28.97), kom: proc(m.kom, 32) },
    inv: { name: t(v.name, 80), addr: t(v.addr, 200), org: t(v.org, 30), vat: t(v.vat, 30), ftax: !!v.ftax, pay: t(v.pay, 250), mail: t(v.mail, 80), phone: t(v.phone, 30),
      days: n(v.days, 0, 120, 30), note: t(v.note, 250) },
    merge: x.merge === undefined || x.merge === null ? EKO_DEF_MERGE_ : t(x.merge, 1500),
    norec: nycklar(x.norec, true), dis: nycklar(x.dis, false)
  };
}
function ekoVantade_(inst) {
  var ut = {};
  String((inst.etiketter || {})[EKO_ET_VANTADE_] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='); if (a < 1) return;
    var m = ekoTxt_(x.slice(0, a)), c = ekoTxt_(x.slice(a + 1));
    if (/^\d{4}-\d{2}$/.test(m) && c) (ut[m] = ut[m] || []).push(c);
  });
  return ut;
}
function ekoInstallningar_() {
  var konfig = ekoKonfigJson_(), inst = ekoInst_(), et = inst.etiketter || {}, c = inst.celler || {}, B = ekoBudgetKonfig_(inst), ut = {
    budget: { kat: B.kat, extra: B.extra, el: B.el, sparMal: B.sparMal || 0 }, vantade: ekoVantade_(inst), ext: ekoExtRen_(ekoExtRa_(inst)),
    mal: {}, rakn: {}, overforing: { pa: ekoTxt_(c.C10).toLowerCase() === 'ja', sokord: {} } };
  konfig.personer.forEach(function (p, i) {
    var kr = ekoNum_(et['Sparmål ' + p.namn + ' (kr)']), rk = String(et['Räkningskategorier ' + p.namn] || '').split('|').map(ekoTxt_).filter(Boolean);
    ut.mal[p.id] = { kr: kr > 0 ? kr : 0, datum: ekoIso_(et['Måldatum ' + p.namn]) };
    ut.rakn[p.id] = rk.length ? rk : EKO_RAKN_STD_.slice();
    if (i < 2) ut.overforing.sokord[p.id] = ekoTxt_(c[i ? 'C12' : 'C11']);
  });
  return ut;
}
/* Bara det som skickas med ändras. dis, norec och vantade skickas som { nyckel: true|false } så att två enheter inte skriver över varandra. */
function ekoSparaInst_(params) {
  var konfig = ekoKonfigJson_();
  ekoLast_(function () {
    var inst = ekoInst_(), et = inst.etiketter = inst.etiketter || {}, c = inst.celler = inst.celler || {}, ra = ekoExtRa_(inst);
    konfig.personer.forEach(function (p, i) {
      var m = params.mal && params.mal[p.id];
      if (m) {
        var tom = m.kr === '' || m.kr === null || m.kr === undefined, kr = tom ? 0 : ekoNum_(m.kr), datum = ekoIso_(m.datum);
        if (kr === null || kr < 0 || kr > 1e9) throw httpError_(400, 'Ogiltigt sparmål för ' + p.namn + '.');
        if (m.datum && !datum) throw httpError_(400, 'Ogiltigt måldatum för ' + p.namn + '.');
        et['Sparmål ' + p.namn + ' (kr)'] = kr > 0 ? String(Math.round(kr)) : ''; et['Måldatum ' + p.namn] = datum;
      }
      var r = params.rakn && params.rakn[p.id];
      if (Array.isArray(r)) et['Räkningskategorier ' + p.namn] = r.slice(0, 80).map(ekoRensaNamn_).filter(Boolean).join('|');
      var s = params.overforing && params.overforing.sokord && params.overforing.sokord[p.id];
      if (s !== undefined && i < 2) {
        try { new RegExp(String(s || ''), 'i'); } catch (e) { throw httpError_(400, 'Sökorden för ' + p.namn + ' går inte att använda. Skilj dem åt med |.'); }
        c[i ? 'C12' : 'C11'] = ekoTxt_(s).slice(0, 400);
      }
    });
    if (params.overforing && params.overforing.pa !== undefined) c.C10 = params.overforing.pa ? 'Ja' : 'Nej';
    var x = params.ext || {};
    ['warn', 'food', 'external', 'remind', 'biz', 'tax', 'inv', 'merge'].forEach(function (k) { if (x[k] !== undefined) ra[k] = x[k]; });
    ['dis', 'norec'].forEach(function (k) {
      if (!params[k]) return;
      var o = ra[k] = ra[k] || {};
      Object.keys(params[k]).slice(0, 300).forEach(function (n) { var nn = k === 'norec' ? n.toLowerCase() : n; delete o[nn]; if (params[k][n]) o[nn] = 1; });
    });
    et[EKO_LABEL_EXT_] = JSON.stringify(ekoExtRen_(ra));
    if (params.vantade) {
      var V = ekoVantade_(inst), rad = [];
      Object.keys(params.vantade).forEach(function (nyckel) {
        var a = nyckel.indexOf('|'), m = nyckel.slice(0, a), k = ekoRensaNamn_(nyckel.slice(a + 1));
        if (!/^\d{4}-\d{2}$/.test(m) || !k) return;
        V[m] = (V[m] || []).filter(function (z) { return z !== k; });
        if (params.vantade[nyckel]) V[m].push(k);
      });
      Object.keys(V).sort().forEach(function (m) { V[m].forEach(function (k) { rad.push(m + '=' + k); }); });
      et[EKO_ET_VANTADE_] = rad.slice(-120).join('|');
    }
    ekoSkriv_('installningar', inst);
  });
  return ekoInstallningar_();
}

/* ---------- företaget ---------- */
var EKO_FTG_SLAG_ = ['sales', 'costs', 'made', 'inv', 'prods'];
var EKO_FTG_STATUS_ = ['utkast', 'skickad', 'betald', 'makulerad'];

/* Raderna i en form: tal som tal, ja/nej som sant/falskt, fakturarader som lista (arket hade text). */
function ekoFtgLas_() {
  var f = ekoLas_('foretag', {}), ut = {};
  EKO_FTG_SLAG_.forEach(function (slag) {
    ut[slag] = (f[slag] || []).map(function (r) {
      var o = {};
      Object.keys(r).forEach(function (k) { o[k] = r[k]; });
      ['q', 'pr', 'c', 'f', 'fee', 'a', 'vr'].forEach(function (k) { if (k in o) o[k] = ekoNum_(o[k]) || 0; });
      ['d', 'due', 'pd'].forEach(function (k) { if (k in o) o[k] = ekoIso_(o[k]); });
      if (slag === 'inv') {
        o['in'] = o['in'] === true || String(o['in']).toLowerCase() === 'ja';
        if (!Array.isArray(o.li)) { try { o.li = JSON.parse(o.li || '[]'); } catch (e) { o.li = []; } }
        o.st = EKO_FTG_STATUS_.indexOf(String(o.st).toLowerCase()) >= 0 ? String(o.st).toLowerCase() : 'utkast';
      }
      if (slag === 'prods') o.act = !(o.act === false || String(o.act).toLowerCase() === 'nej');
      return o;
    });
  });
  return ut;
}
function ekoForetag_() { var f = ekoFtgLas_(); f.version = ekoVersion_(); return f; }
/* Företaget hör till den person vars rader redan finns där, annars den sista personen. */
function ekoFtgAgare_(f, konfig) {
  for (var i = 0; i < EKO_FTG_SLAG_.length; i++) { var r = f[EKO_FTG_SLAG_[i]][0]; if (r && r.agare) return r.agare; }
  return konfig.personer[konfig.personer.length - 1].id;
}
function ekoFtgRen_(slag, r) {
  r = r || {};
  function tal(v, namn, krav) {
    var x = v === '' || v === null || v === undefined ? 0 : ekoNum_(v);
    if (x === null || x < 0 || x > 1e8) throw httpError_(400, 'Ogiltigt värde för ' + namn + '.');
    if (krav && !(x > 0)) throw httpError_(400, namn + ' måste vara större än noll.');
    return ekoOre_(x);
  }
  function text(v, max, fel) { var t = ekoTxt_(v).slice(0, max); if (!t && fel) throw httpError_(400, fel); return t; }
  var o = {};
  if (slag !== 'prods') { o.d = ekoIso_(r.d); if (!o.d) throw httpError_(400, 'Välj ett datum.'); }
  if (slag === 'sales') {
    o.p = text(r.p, 80, 'Ange produkt.'); o.q = tal(r.q, 'Antal', true); o.pr = tal(r.pr, 'Styckpris'); o.c = tal(r.c, 'Styckkostnad');
    o.f = tal(r.f, 'Frakt'); o.fee = tal(r.fee, 'Avgifter'); o.ch = text(r.ch, 80); o.n = text(r.n, 300);
  } else if (slag === 'costs') {
    o.t = text(r.t, 120, 'Ange beskrivning.'); o.k = text(r.k, 60); o.a = tal(r.a, 'Belopp', true); o.n = text(r.n, 300);
  } else if (slag === 'made') {
    o.p = text(r.p, 80, 'Ange produkt.'); o.q = tal(r.q, 'Antal', true); o.n = text(r.n, 300);
  } else if (slag === 'prods') {
    o.p = text(r.p, 80, 'Ange produktnamn.'); o.pr = tal(r.pr, 'Pris'); o.c = tal(r.c, 'Kostnad'); o.act = r.act !== false; o.n = text(r.n, 300);
    if (r.img !== undefined) {
      var im = String(r.img || '');
      if (im && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(im)) throw httpError_(400, 'Bilden går inte att använda.');
      if (im.length > 46000) throw httpError_(413, 'Bilden är för stor.');
      o.img = im;
    }
  } else if (slag === 'inv') {
    o.due = ekoIso_(r.due); o.cu = text(r.cu, 120, 'Ange kund.'); o.ci = text(r.ci, 400); o.n = text(r.n, 400);
    o.vr = [0, 6, 12, 25].indexOf(+r.vr) >= 0 ? +r.vr : 0; o['in'] = !!r['in'];
    var li = Array.isArray(r.li) ? r.li : [];
    if (!li.length || li.length > 30) throw httpError_(400, 'Lägg till 1–30 fakturarader.');
    o.li = li.map(function (x) { return { p: text(x && x.p, 100, 'Alla fakturarader behöver en beskrivning.'), q: tal(x.q, 'Antal', true), pr: tal(x.pr, 'Pris') }; });
  } else throw httpError_(400, 'Okänd lista.');
  return o;
}
/* Fakturanummer: år och löpnummer, 2026-001. */
function ekoFakturaNr_(inv, datum) {
  var ar = datum.slice(0, 4), max = 0;
  inv.forEach(function (x) { var m = ekoTxt_(x.no).match(/^(\d{4})-(\d+)$/); if (m && m[1] === ar) max = Math.max(max, +m[2]); });
  return ar + '-' + ('00' + (max + 1)).slice(max + 1 > 999 ? -String(max + 1).length : -3);
}
function ekoFtgAndra_(fn) {
  var konfig = ekoKonfigJson_();
  return ekoLast_(function () {
    var f = ekoFtgLas_();
    fn(f, ekoFtgAgare_(f, konfig), konfig);
    ekoSkriv_('foretag', f);
    f.version = ekoVersion_();
    return f;
  });
}
function ekoFtgNy_(f, slag, agare, o, src) { o.id = ekoNyttId_(); o.agare = agare; if (slag === 'sales' || slag === 'costs') o.src = src || ''; f[slag].push(o); return o; }

/* rader: en eller flera (snabbinmatningen). nyProdukt: { pr, c } när en ny produkt läggs upp samtidigt som produktionen. */
function ekoForetagSpara_(params) {
  var slag = ekoTxt_(params.slag), rader = (Array.isArray(params.rader) ? params.rader : [params.rad]).slice(0, 40);
  if (EKO_FTG_SLAG_.indexOf(slag) < 0) throw httpError_(400, 'Okänd lista.');
  return ekoFtgAndra_(function (f, agare) {
    rader.forEach(function (r) {
      var o = ekoFtgRen_(slag, r), id = ekoTxt_(r && r.id), fanns = id ? f[slag].filter(function (x) { return x.id === id; })[0] : null;
      if (id && !fanns) throw httpError_(404, 'Raden finns inte längre. Hämta om sidan.');
      if (slag === 'prods' && f.prods.some(function (p) { return p !== fanns && p.p.toLowerCase() === o.p.toLowerCase(); })) throw httpError_(409, 'Det finns redan en produkt som heter ' + o.p + '.');
      if (fanns) {
        if (slag === 'inv' && fanns.st === 'betald') throw httpError_(409, 'Fakturan är betald. Ändra statusen innan du ändrar den.');
        Object.keys(o).forEach(function (k) { fanns[k] = o[k]; });
        return;
      }
      if (slag === 'inv') { o.no = ekoFakturaNr_(f.inv, o.d); o.st = 'utkast'; o.pd = ''; }
      if (slag === 'made' && params.nyProdukt && !f.prods.some(function (p) { return p.p.toLowerCase() === o.p.toLowerCase(); })) {
        ekoFtgNy_(f, 'prods', agare, ekoFtgRen_('prods', { p: o.p, pr: params.nyProdukt.pr, c: params.nyProdukt.c, img: params.nyProdukt.img }));
      }
      ekoFtgNy_(f, slag, agare, o);
    });
  });
}
function ekoForetagTaBort_(params) {
  var slag = ekoTxt_(params.slag), id = ekoTxt_(params.id);
  if (EKO_FTG_SLAG_.indexOf(slag) < 0) throw httpError_(400, 'Okänd lista.');
  return ekoFtgAndra_(function (f) {
    f[slag] = f[slag].filter(function (x) { return x.id !== id; });
    if (slag === 'inv') f.sales = f.sales.filter(function (x) { return x.src !== 'faktura:' + id; });
  });
}
/* Betald bokför försäljningen, alla andra lägen tar bort den igen. */
function ekoFakturaStatus_(params) {
  var id = ekoTxt_(params.id), st = ekoTxt_(params.status);
  if (EKO_FTG_STATUS_.indexOf(st) < 0) throw httpError_(400, 'Okänd status.');
  return ekoFtgAndra_(function (f, agare) {
    var x = f.inv.filter(function (r) { return r.id === id; })[0], src = 'faktura:' + id;
    if (!x) throw httpError_(404, 'Fakturan finns inte.');
    x.st = st; x.pd = st === 'betald' ? (ekoIso_(params.betald) || ekoIdag_()) : '';
    f.sales = f.sales.filter(function (r) { return r.src !== src; });
    if (st !== 'betald') return;
    x.li.forEach(function (l) {
      var p = f.prods.filter(function (q) { return q.p.toLowerCase() === ekoTxt_(l.p).toLowerCase(); })[0];
      ekoFtgNy_(f, 'sales', agare, ekoFtgRen_('sales', { d: x.pd, p: l.p, q: l.q, pr: l.pr, c: p ? p.c : 0, ch: 'Faktura ' + x.no, n: ('Faktura ' + x.no + ' · ' + x.cu).slice(0, 290) }), src);
    });
  });
}
/* Flytta privata transaktioner till företaget. tx: { pid, datum, beskrivning, belopp, typ, foretag, spec }. Nyckeln i src gör
 * att raden inte längre räknas som privat (ekoForetagNycklar_). */
function ekoForetagFlytta_(params) {
  var lista = Array.isArray(params.tx) ? params.tx : [], flyttade = 0, hoppade = 0;
  if (!lista.length || lista.length > 1000) throw httpError_(400, 'Inget att flytta.');
  var f = ekoFtgAndra_(function (f, agare, konfig) {
    var finns = {};
    f.sales.concat(f.costs).forEach(function (r) { if (r.src) finns[r.src] = 1; });
    lista.forEach(function (tx) {
      var p = konfig.personer.filter(function (x) { return x.id === tx.pid; })[0], belopp = ekoNum_(tx.belopp), dt = ekoIso_(tx.datum), s = tx.spec || {};
      var nyckel = p && p.id + ':' + ekoOvKey_(dt, tx.beskrivning, belopp);
      if (!p || !dt || !belopp || finns[nyckel]) { hoppade++; return; }
      var a = Math.abs(belopp), kort = ekoTxt_(tx.foretag) || ekoTxt_(tx.beskrivning), not = ('Flyttad från ' + p.namn + 's transaktioner: ' + ekoTxt_(tx.beskrivning)).slice(0, 290), o;
      if (tx.typ === 'Inkomst') {
        var q = ekoNum_(s.q) > 0 ? ekoNum_(s.q) : 1;
        o = ekoFtgRen_('sales', { d: dt, p: ekoTxt_(s.p) || 'Övrig försäljning', q: q, pr: a / q, ch: ekoTxt_(s.ch) || kort, n: not });
      } else if (tx.typ === 'Utgift') o = ekoFtgRen_('costs', { d: dt, t: (ekoTxt_(s.t) || kort).slice(0, 100), k: s.k, a: a, n: not });
      else { hoppade++; return; }
      finns[nyckel] = 1; flyttade++;
      ekoFtgNy_(f, tx.typ === 'Inkomst' ? 'sales' : 'costs', agare, o, nyckel);
    });
  });
  f.flyttade = flyttade; f.hoppade = hoppade;
  return f;
}

// ===== Dator.js =====
/**
 * Stäng av byggdatorn från datorkortet i Mobilkontroll (Niklas 2026-12-30): vid ett klockslag, när byggkön är klar eller när Claude är
 * klar med allt. Bara ägaren.
 *
 * Hubben når inte datorn. Vakten på datorn (gk-launcher, tools/stang-av-nar-klart.ps1) frågar hubben en gång i minuten, och var 15:e
 * sekund medan något är beställt (action "datorvakt"). Den väntar in det som pågår, visar en nedräkning med Ångra och berättar hur det går.
 * Frågorna går inte via Drive-synken på datorn: den kan ligga 40 minuter efter, och då kommer Ångra för sent (sågs 2026-12-30).
 *
 * Vakten har en egen hemlighet som den skapar själv. Bara dess SHA-256 lämnas, i data/dator/nyckel.json i ägarens Drive, dit bara ägaren
 * kan skriva. Med den går det bara att läsa beställningen och berätta läget, inte att beställa något.
 *
 * data/dator/bestallning.json  kopia av beställningen, så att Claude kan se den: { id, sort: 'tid' | 'ko' | 'claude' | '', tid, skapad, slut }
 * data/dator/klart-<id>.json   klartecknet när Claude är klar med allt. Läggs dit av Claude, gäller bara den beställningen, och tas bort
 *                              om nytt arbete kommer. Utan en beställning från ägaren betyder filen ingenting.
 * Script Properties: DATOR_AV (beställningen, och slut = hur den slutade), DATOR_VAKT (vaktens SHA-256).
 *
 * Strömsparläge och väckning (Niklas 2026-12-31): beställningen kan också försätta datorn i strömsparläge (hur: 'vila'). Det kräver att vakten
 * är minst version 2, för en äldre hade stängt av i stället. Knappen Väck datorn: hubben når inte hemmanätet, så någon av våra egna enheter som
 * är hemma får datorns nätverksadress i svaret till Fjärrhjälp och skickar väckningssignalen (datorWol_). Niklas väcker den med knappen, eller
 * ber Claude göra det för ett bygge (Niklas 2026-12-31). Ett bygge väcker aldrig datorn av sig själv.
 * Den väcks bara ur ett strömsparläge som är beställt i hubben, aldrig när den är avstängd (Niklas 2026-12-31: "bara väcka från strömsparläge").
 * Signalen kan bara väcka datorn, inte logga in eller köra något.
 * data/dator/vack-<vad som helst>.json  Claude lägger filen här när Niklas har bett om det. Hubben tittar bara när datorn sover, och tar bort filen.
 * Script Properties: DATOR_PC { v, mac } från vakten, DATOR_VACK { tid, av: enheten som fick uppdraget, klar: när datorn svarade }.
 */
var DATOR_SORTER_ = Object.freeze(['tid', 'ko', 'claude']);
var DATOR_SLUT_ = Object.freeze(['avbruten', 'gav upp', 'fel', 'prov klart', 'stänger av', 'sover']);
var DATOR_VACK_MS_ = 10 * 60000;   // så länge försöker enheterna väcka datorn
var DATOR_VACK_APP_ = 25;   // Fjärrhjälp som kan skicka väckningssignalen
var DATOR_GLOM_MS_ = 40 * 3600000;   // längre än den längsta väntan: 24 timmar till klockslaget och tre på ett bygge

/** Filer i papperskorgen räknas inte: så tar Claude tillbaka ett klartecken. */
function datorFil_(namn) {
  var it = dataFolder_('dator').getFilesByName(namn);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}

/** Kopian till Claude. Ägarens val gäller även om Drive krånglar, utom när Claude måste kunna läsa det. */
function datorKopia_(p) {
  try {
    var text = JSON.stringify(p), fil = datorFil_('bestallning.json');
    if (fil) fil.setContent(text); else dataFolder_('dator').createFile('bestallning.json', text, 'text/plain');
  } catch (e) { if (p.sort === 'claude' && !p.slut) throw e; console.error('Dator: ' + e.message); }
}

/** Beställningen när den fortfarande gäller, annars null. */
function datorAktiv_(p) { return p.id && p.sort && !p.slut && Date.now() - p.skapad < DATOR_GLOM_MS_ ? p : null; }

/** Beställningen med datorns eget svar, eller null när ingen finns. Hur den slutade visas en timme. */
function datorAvLage_() {
  var p = hjalpLas_('DATOR_AV', {});
  if (p.vaknat) return null;
  if (p.slut && p.sort && Date.now() - p.slutTid < 3600000) return { sort: p.sort, hur: p.hur || 'av', tid: p.tid, skapad: p.skapad, lage: p.slut, text: p.slutText || '', sedd: p.slutTid, slut: true };
  if (!datorAktiv_(p)) return null;
  var d = JSON.parse(CacheService.getScriptCache().get('dator:lage') || 'null'), har = d && d.id === p.id;
  return { sort: p.sort, hur: p.hur || 'av', tid: p.tid, skapad: p.skapad, lage: har ? d.lage : null, text: har ? d.text : '', sedd: har ? d.tid : 0, slut: false };
}

/** Sover datorn, så vitt hubben vet? vaknat sätts när vakten hörs av igen (datorSedd_). */
function datorSover_(p) { return p.slut === 'sover' && !p.vaknat; }

/** Vad datorn klarar och om den väcks just nu: { vila, vack, sover: sedan när, 0 = nej, vackt: null | { tid, av, nej: vad som hindrade en enhet, klar } }. */
function datorPc_() {
  var pc = hjalpLas_('DATOR_PC', {}), v = hjalpLas_('DATOR_VACK', {}), p = hjalpLas_('DATOR_AV', {});
  return { vila: pc.v >= 2, vack: !!pc.mac && datorSover_(p), sover: datorSover_(p) ? p.slutTid : 0,
    vackt: v.tid && Date.now() - v.tid < 2 * DATOR_VACK_MS_ ? { tid: v.tid, av: v.av || '', nej: v.nej || '', klar: v.klar || 0 } : null };
}

/** Knappen Väck datorn. Våra enheter väcks via Firebase så att de frågar hubben nu, annars tar det upp till tre minuter. */
function datorVack_(vem) {
  if (!hjalpLas_('DATOR_PC', {}).mac) throw httpError_(400, 'Datorn har inte lämnat sin nätverksadress än. Den behöver vara på en gång först.');
  if (!datorSover_(hjalpLas_('DATOR_AV', {}))) throw httpError_(400, 'Datorn går bara att väcka ur strömsparläge');
  var alla = hjalpLas_('HJALP_ENHETER', {}), vara = Object.keys(alla).filter(function (id) { return alla[id].grupp === 'vara' && alla[id].status === 'godkand' && !alla[id].av; });
  if (!vara.length) throw httpError_(400, 'Ingen enhet hemma kan skicka väckningen');
  hjalpAndra_('DATOR_VACK', {}, function (v) { v.tid = Date.now(); delete v.av; delete v.klar; delete v.sett; delete v.nej; });
  vara.forEach(function (id) { fbVack_(id, true); });
  logJob_('dator', 'OK', 'Väckning beställd' + (vem ? ' av ' + vem : ''));
  return datorPc_();
}

/** Har Claude bett om en väckning? Mappen läses högst varannan minut, bara när datorn sover, och en fil äldre än en halvtimme gäller inte. */
function datorVackFil_(nu) {
  var cache = CacheService.getScriptCache();
  if (cache.get('dator:vackkoll')) return false;
  cache.put('dator:vackkoll', '1', 110);
  try {
    var it = dataFolder_('dator').searchFiles("title contains 'vack-' and trashed = false"), ja = false;
    while (it.hasNext()) {
      var f = it.next();
      if (!/^vack-[\w-]*\.json$/.test(f.getName())) continue;
      if (nu - f.getDateCreated().getTime() < 30 * 60000) ja = true;
      f.setTrashed(true);
    }
    return ja;
  } catch (e) { console.error('Dator: ' + e.message); return false; }
}

/** Delen av svaret till Fjärrhjälp när datorn ska väckas: { mac } eller null. las = hjalpLasAlla_. Hubben ser inte vilket wifi enheten är på, så alla våra försöker. */
function datorWol_(e, req, las, nu) {
  var v = las('DATOR_VACK', {}), pc = las('DATOR_PC', {});
  if (!pc.mac || e.grupp !== 'vara') return null;
  var app = Number((req.appar || {})[HJALP_APP_]) || 0, hinder = !req.wifi ? 'är inte på wifi' : !(app >= DATOR_VACK_APP_) ? 'har Fjärrhjälp 1.' + app + ', 1.' + DATOR_VACK_APP_ + ' behövs' : '';
  var pagar = v.tid && !v.klar && nu - v.tid <= DATOR_VACK_MS_;
  if (!pagar && !hinder && datorSover_(las('DATOR_AV', {})) && datorVackFil_(nu)) { datorVack_('Claude'); v = hjalpLas_('DATOR_VACK', {}); pagar = true; }
  if (!pagar) return null;
  datorVackSvar_(v, hjalpText_(e.namn || e.modell || 'En enhet', 60), hinder);
  return hinder ? null : { mac: pc.mac };
}

/** Sparar och loggar en gång per väckning vilken enhet som hämtade signalen, eller vad som hindrade den. Utan det gick det inte att se varför datorn sov vidare (2026-12-31). */
function datorVackSvar_(v, namn, hinder) {
  var rad = namn + ' ' + (hinder || 'hämtade signalen'), ny = false;
  if ((v.sett || []).indexOf(rad) >= 0) return;
  hjalpAndra_('DATOR_VACK', {}, function (o) {
    if (o.tid !== v.tid || (o.sett || []).indexOf(rad) >= 0) return;
    ny = true;
    o.sett = (o.sett || []).concat(rad).slice(-8);
    if (hinder) o.nej = rad; else if (!o.av) o.av = namn;
  });
  if (ny) logJob_('dator', hinder ? 'INFO' : 'OK', 'Väckning: ' + rad);
}

/** Action "datorAv". params: { gor: 'las' | 'satt' | 'avbryt', sort, hur: 'av' | 'vila', tid: ms }. Svarar som datorAvLage_. gor 'pc' och 'vack' svarar som datorPc_. */
function apiDatorAv_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), nu = Date.now(), sort = '', tid = 0;
  if (gor === 'las') return datorAvLage_();
  if (gor === 'pc') return datorPc_();
  if (gor === 'vack') return datorVack_();
  var hur = params.hur === 'vila' ? 'vila' : 'av';
  if (gor === 'satt') {
    sort = String(params.sort || '');
    if (DATOR_SORTER_.indexOf(sort) < 0) throw httpError_(400, 'Okänt val');
    if (hur === 'vila' && !(hjalpLas_('DATOR_PC', {}).v >= 2)) throw httpError_(400, 'Vakten på datorn behöver uppdateras först');
    if (sort === 'tid') {
      tid = Math.round(Number(params.tid));
      if (!(tid > nu + 60000 && tid < nu + 24 * 3600000 + 60000)) throw httpError_(400, 'Välj en tid inom det närmaste dygnet');
    }
  } else if (gor !== 'avbryt') throw httpError_(400, 'Okänd åtgärd');
  hjalpAndra_('DATOR_AV', {}, function (o) {
    Object.keys(o).forEach(function (k) { delete o[k]; });
    Object.assign(o, { id: Utilities.getUuid(), sort: sort, hur: hur, tid: tid, skapad: nu });
    datorKopia_(o);
  });
  logJob_('dator', 'OK', sort ? (hur === 'vila' ? 'Strömsparläge beställt: ' : 'Nedstängning beställd: ') + sort : 'Nedstängning ångrad');
  return datorAvLage_();
}

/** Är det vakten som frågar? Ny hemlighet (ny installation) hämtas ur ägarens Drive, högst en gång i minuten. */
function datorVaktOk_(hemlig) {
  if (!/^[0-9a-f]{64}$/.test(hemlig)) return false;
  var hash = sha256Hex_(hemlig), cache = CacheService.getScriptCache();
  if (prop_('DATOR_VAKT') === hash) return true;
  if (cache.get('dator:nyckel')) return false;
  cache.put('dator:nyckel', '1', 60);
  var fil = datorFil_('nyckel.json'), ny = '';
  try { ny = fil ? String(JSON.parse(fil.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '')).sha256 || '') : ''; } catch (e) { return false; }
  if (ny !== hash) return false;
  PropertiesService.getScriptProperties().setProperty('DATOR_VAKT', hash);
  logJob_('dator', 'OK', 'Vakten på datorn är kopplad');
  return true;
}

/** Datorn är vaken och frågar: minns vad den klarar och om det var vi som väckte den. Svarar om den ska hållas vaken. */
function datorSedd_(r, nu) {
  // Den hinner fråga en sista gång innan den somnar
  var a = hjalpLas_('DATOR_AV', {});
  if (datorSover_(a) && nu - a.slutTid > 60000) hjalpAndra_('DATOR_AV', {}, function (o) { if (o.id === a.id) o.vaknat = nu; });
  var pc = hjalpLas_('DATOR_PC', {}), mac = String(r.mac || '').toUpperCase(), ver = Math.floor(Number(r.v)) || 1;
  if (!/^([0-9A-F]{2}-){5}[0-9A-F]{2}$/.test(mac)) mac = pc.mac || '';
  if (pc.v !== ver || (pc.mac || '') !== mac) PropertiesService.getScriptProperties().setProperty('DATOR_PC', JSON.stringify({ v: ver, mac: mac }));
  var v = hjalpLas_('DATOR_VACK', {});
  if (v.tid && !v.klar && nu - v.tid < 2 * DATOR_VACK_MS_) {
    hjalpAndra_('DATOR_VACK', {}, function (o) { if (o.tid === v.tid) o.klar = nu; });
    v.klar = nu;
    logJob_('dator', 'OK', 'Datorn vaknade efter ' + Math.round((nu - v.tid) / 1000) + ' s');
  }
  return !!v.klar && nu - v.klar < 24 * 3600000;
}

/**
 * Action "datorvakt". req: { hemlig, params: { id, lage, text, v, mac } } där id, lage och text är hur det går med beställningen vakten arbetar med,
 * v vaktens version och mac datorns nätverksadress. Svarar { best: null | { id, sort, hur, tid, alder: ms, klart }, hall }. hall = Niklas har väckt den, så den ska inte somna om av sig själv. klart = Claude har lagt sitt klartecken för just den.
 */
function feedDatorvakt_(req) {
  if (!datorVaktOk_(String(req.hemlig || ''))) throw httpError_(401, 'Vakten är inte kopplad');
  feedRateLimit_('datorvakt', 500);   // efter kontrollen, så att ingen annan kan äta upp vaktens tak
  var r = req.params && typeof req.params === 'object' ? req.params : {}, p = hjalpLas_('DATOR_AV', {}), nu = Date.now();
  var hall = datorSedd_(r, nu);
  if (!datorAktiv_(p)) return { best: null, hall: hall };
  if (r.lage && r.id === p.id) {
    var lage = hjalpText_(r.lage, 20), text = hjalpText_(r.text, 160);
    if (DATOR_SLUT_.indexOf(lage) >= 0) {
      hjalpAndra_('DATOR_AV', {}, function (o) {
        if (o.id !== p.id) return;
        o.slut = lage; o.slutText = text; o.slutTid = nu;
        datorKopia_(o);
      });
      logJob_('dator', 'OK', 'Nedstängning: ' + lage);
      if (lage === 'sover' || lage === 'stänger av') { PropertiesService.getScriptProperties().deleteProperty('DATOR_VACK'); hall = false; }
      return { best: null, hall: hall };
    }
    CacheService.getScriptCache().put('dator:lage', JSON.stringify({ id: p.id, lage: lage, text: text, tid: nu }), 21600);
  }
  return { hall: hall, best: { id: p.id, sort: p.sort, hur: p.hur || 'av', tid: p.tid, alder: nu - p.skapad, klart: p.sort === 'claude' && !!datorFil_('klart-' + p.id + '.json') } };
}

// ===== Kontakter.js =====
/**
 * Niklas egna Google-kontakter på hubben (Niklas 2027-01-01, web/kontakter.js). Telefonen får ändringarna genom Googles vanliga synk.
 *
 * Bara ägaren, och det kontrolleras här för varje anrop. Det som visas hämtas från Google varje gång. Kontakterna loggas aldrig och följer inte
 * med i launcher-feeden. Utanför Google finns de bara i data/kontakter/ i ägarens Drive:
 *  - andringar.json: det som fanns innan, för Ångra (KONTAKT_DAGAR_ dagar), och papperskorgen (tills Niklas tömmer den, 2027-01-01).
 *  - kopia.json och bild-*.txt: en kopia av alla kontakter en gång per dygn, så att även det som tas bort i telefonen går att få tillbaka (kontaktKoll_).
 *
 * Behörigheten är en egen Google-koppling (OAuth) som bara gäller kontakter. Den ligger medvetet INTE i appsscript.json: en ny rättighet där
 * stoppar hela hubben, även självuppdateringen, tills den är godkänd. Kopplingen går att ta bort här eller i Google-kontot utan att något annat märker det.
 *
 * Script Properties: GOOGLE_KONTAKT_ID och GOOGLE_KONTAKT_HEMLIG (OAuth-klienten, sätts på sidan), KONTAKT_GOOGLE { r: förnyelsenyckel, e: kontots adress, t, fel },
 * KONTAKT_KOPIA { koll: senaste jämförelsen, t: kopian, antal, stopp }.
 */
var KONTAKT_API_ = 'https://people.googleapis.com/v1/', KONTAKT_SIDA_ = 'https://grutek.github.io/savidden-hub/';
var KONTAKT_RATT_ = 'https://www.googleapis.com/auth/contacts';
var KONTAKT_DAGAR_ = 30, KONTAKT_LOGG_MAX_ = 200, KONTAKT_STJARNA_ = 'contactGroups/starred', KONTAKT_MINA_ = 'contactGroups/myContacts';
/** Det som visas och går att ändra. */
var KONTAKT_FALT_ = ['names', 'nicknames', 'phoneNumbers', 'emailAddresses', 'addresses', 'organizations', 'birthdays', 'urls', 'biographies', 'memberships'];
/** Det som dessutom sparas innan en kontakt tas bort, så att den går att skapa igen. */
var KONTAKT_OVRIGT_ = ['calendarUrls', 'clientData', 'events', 'externalIds', 'genders', 'imClients', 'interests', 'locales', 'locations', 'miscKeywords', 'occupations', 'relations', 'sipAddresses', 'userDefined'];
/** Delarna i kontaktVy_ och Googles fält för dem. */
var KONTAKT_DELAR_ = { namn: 'names', smek: 'nicknames', tel: 'phoneNumbers', mejl: 'emailAddresses', adr: 'addresses', jobb: 'organizations', fodd: 'birthdays', lank: 'urls', ant: 'biographies', stj: 'memberships' };

/** Action "hubbKontakter". params.gor: lage | start | klar | franka | las | en | spara | bort | logg | angra | koll | rensa | listor | placera. */
function apiHubbKontakter_(params, session) {
  requireOwner_(session);
  var gor = String(params.gor || '');
  if (gor === 'lage') return kontaktLage_();
  if (gor === 'start') return kontaktStart_(session);
  if (gor === 'klar') return kontaktKlar_(params, session);
  if (gor === 'franka') return kontaktFranka_(session);
  if (gor === 'las') return { kontakter: kontaktAlla_(), konto: kontaktKoppling_().e || '', listor: kontaktListorForsok_() };
  if (gor === 'listor') return { listor: kontaktListor_() };
  if (gor === 'placera') return { listor: kontaktListorAndra_('', params.andrat) };
  if (gor === 'en') return { kontakt: kontaktVy_(kontaktHamta_(params.id)) };
  if (gor === 'logg') return kontaktLoggSvar_();
  // En ändring i taget: Google vill ha dem i följd, och loggen ska inte skrivas av två samtidigt
  var lock = LockService.getUserLock(), svar;
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    if (gor === 'spara') return params.id ? kontaktAndra_(params) : kontaktNy_(params);
    if (gor === 'bort') return kontaktBort_(params);
    if (gor === 'angra') svar = kontaktAngra_(params);
    if (gor === 'koll') return kontaktKoll_({ anda: !!params.anda });
    if (gor === 'rensa') return kontaktRensa_(params);
  } finally { lock.releaseLock(); }
  if (svar) return kontaktListorFlytta_(svar);   // efter låset, listorna har samma
  throw httpError_(400, 'Okänd åtgärd för kontakterna');
}

/* ---------- Kopplingen till Google ---------- */
function kontaktKoppling_() { return hjalpLas_('KONTAKT_GOOGLE', {}); }
function kontaktKopplingSpara_(k) {
  var p = PropertiesService.getScriptProperties();
  if (k) p.setProperty('KONTAKT_GOOGLE', JSON.stringify(k)); else p.deleteProperty('KONTAKT_GOOGLE');
  CacheService.getScriptCache().remove('kontakt:token');
}

function kontaktLage_() {
  var k = kontaktKoppling_(), ut = { klient: !!(prop_('GOOGLE_KONTAKT_ID') && prop_('GOOGLE_KONTAKT_HEMLIG')), kopplad: !!k.r && !k.fel, konto: k.e || '', fel: k.fel || '', sida: KONTAKT_SIDA_ };
  if (!ut.kopplad) ut.projekt = kontaktProjekt_();
  return ut;
}

/** Numret på Google-projektet som skriptet redan använder, så att länkarna i vägledningen öppnar rätt projekt. Tomt om det inte går att få fram. */
function kontaktProjekt_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('kontakt:projekt');
  if (hit != null) return hit;
  var nr = '';
  try {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'post', payload: { access_token: ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    nr = (/^(\d+)-/.exec(JSON.parse(res.getContentText()).azp || '') || [])[1] || '';
  } catch (e) { /* länkarna fungerar ändå */ }
  cache.put('kontakt:projekt', nr, 21600);
  return nr;
}

/** Adressen till Googles godkännande. Koden som kommer tillbaka gäller bara ihop med state, en gång, för samma inloggning och i tio minuter. */
function kontaktStart_(session) {
  if (!kontaktLage_().klient) throw httpError_(400, 'Klient-id och klienthemlighet saknas');
  var state = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('kontakt:state', sha256Hex_(state + '|' + session.key), 600);
  var q = {
    client_id: prop_('GOOGLE_KONTAKT_ID'), redirect_uri: KONTAKT_SIDA_, response_type: 'code', scope: 'openid email ' + KONTAKT_RATT_,
    access_type: 'offline', prompt: 'consent', state: state
  };
  if (kontaktKoppling_().e) q.login_hint = kontaktKoppling_().e;
  return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&') };
}

function kontaktKlar_(params, session) {
  var cache = CacheService.getScriptCache(), vantat = cache.get('kontakt:state');
  cache.remove('kontakt:state');
  if (!vantat || !constantTimeEquals_(vantat, sha256Hex_(String(params.state || '') + '|' + session.key))) throw httpError_(400, 'Godkännandet hann bli för gammalt. Tryck på Koppla igen.');
  var svar = kontaktTokenAnrop_({ grant_type: 'authorization_code', code: String(params.kod || ''), redirect_uri: KONTAKT_SIDA_ });
  if (!svar.ok) throw httpError_(502, 'Google godtog inte kopplingen (' + svar.fel + '). Kontrollera klient-id och hemlighet, och försök igen.');
  if (String(svar.d.scope || '').split(' ').indexOf(KONTAKT_RATT_) < 0) throw httpError_(400, 'Rutan för kontakter var inte ikryssad hos Google. Koppla igen och kryssa i den.');
  if (!svar.d.refresh_token) throw httpError_(502, 'Google lämnade ingen varaktig nyckel. Koppla igen.');
  var adress = '';
  try { adress = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(svar.d.id_token.split('.')[1])).getDataAsString('UTF-8')).email || ''; } catch (e) { /* visas bara */ }
  kontaktKopplingSpara_({ r: svar.d.refresh_token, e: adress, t: Date.now() });
  cache.put('kontakt:token', svar.d.access_token, Math.max(60, (svar.d.expires_in || 3600) - 180));
  logJob_('admin', 'ÄNDRING', session.user + ': kopplade Google-kontakterna');
  return kontaktLage_();
}

function kontaktFranka_(session) {
  var k = kontaktKoppling_();
  // Nyckeln dras in hos Google också. Går det inte glöms den här i alla fall.
  if (k.r) try { UrlFetchApp.fetch('https://oauth2.googleapis.com/revoke', { method: 'post', payload: { token: k.r }, muteHttpExceptions: true }); } catch (e) { /* glöms nedan */ }
  kontaktKopplingSpara_(null);
  logJob_('admin', 'ÄNDRING', session.user + ': kopplade från Google-kontakterna');
  return kontaktLage_();
}

function kontaktTokenAnrop_(falt) {
  falt.client_id = prop_('GOOGLE_KONTAKT_ID'); falt.client_secret = prop_('GOOGLE_KONTAKT_HEMLIG');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', payload: falt, muteHttpExceptions: true }), d = {};
  try { d = JSON.parse(res.getContentText()); } catch (e) { /* inte JSON */ }
  return { ok: res.getResponseCode() === 200 && !!d.access_token, fel: String(d.error || res.getResponseCode()).slice(0, 60), d: d };
}

function kontaktToken_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('kontakt:token');
  if (hit) return hit;
  var k = kontaktKoppling_();
  if (!k.r || k.fel) throw httpError_(409, 'Kontakterna är inte kopplade till Google');
  var svar = kontaktTokenAnrop_({ grant_type: 'refresh_token', refresh_token: k.r });
  if (!svar.ok) {
    if (svar.fel === 'invalid_grant') { k.fel = 'Google har avslutat kopplingen. Koppla igen.'; kontaktKopplingSpara_(k); throw httpError_(409, k.fel); }
    throw httpError_(502, 'Google lämnade ingen nyckel till kontakterna (' + svar.fel + ')');
  }
  cache.put('kontakt:token', svar.d.access_token, Math.max(60, (svar.d.expires_in || 3600) - 180));
  return svar.d.access_token;
}

/** Ett anrop till Googles People API. Felet bär Googles orsak i .orsak, aldrig innehållet i kontakten. */
function kontaktAnrop_(metod, vag, kropp, igen) {
  var opts = { method: metod, headers: { Authorization: 'Bearer ' + kontaktToken_() }, muteHttpExceptions: true };
  if (kropp) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(kropp); }
  var res = UrlFetchApp.fetch(KONTAKT_API_ + vag, opts), kod = res.getResponseCode(), d = {};
  try { d = JSON.parse(res.getContentText('UTF-8') || '{}'); } catch (e) { /* inte JSON */ }
  if (kod >= 200 && kod < 300) return d;
  if (kod === 401 && !igen) { CacheService.getScriptCache().remove('kontakt:token'); return kontaktAnrop_(metod, vag, kropp, true); }
  var f = d.error || {}, text = JSON.stringify(f), fel;
  if (kod === 403 && /SERVICE_DISABLED|has not been used|accessNotConfigured/.test(text)) fel = httpError_(502, 'People API är inte påslaget i Google-projektet än. Slå på det, vänta ett par minuter och försök igen.');
  else if (kod === 404) fel = httpError_(404, 'Kontakten finns inte längre hos Google');
  else if (kod === 429) fel = httpError_(503, 'Google vill ha en paus. Försök igen om en minut.');
  else fel = httpError_(502, 'Google svarade ' + kod + ' för kontakterna');
  fel.orsak = f.status || ''; fel.kod = kod;
  return (function () { throw fel; })();
}

/* ---------- Läsa ---------- */
function kontaktFraga_(extra) { return 'personFields=' + KONTAKT_FALT_.concat(['photos', 'metadata'], extra || []).join(',') + '&sources=READ_SOURCE_TYPE_CONTACT'; }

function kontaktAlla_() { return kontaktPersoner_().map(kontaktVy_); }
function kontaktPersoner_(extra) {
  var ut = [], sida = '', varv = 0;
  do {
    if (++varv > 20) throw httpError_(502, 'Google lämnade aldrig hela listan med kontakter');
    var d = kontaktAnrop_('get', 'people/me/connections?pageSize=1000&' + kontaktFraga_(extra) + (sida ? '&pageToken=' + encodeURIComponent(sida) : ''));
    ut = ut.concat((d.connections || []).filter(kontaktKalla_));
    sida = d.nextPageToken;
  } while (sida);
  return ut;
}

function kontaktRn_(id) {
  if (!/^c\d{1,30}$/.test(String(id || ''))) throw httpError_(400, 'Ogiltig kontakt');
  return 'people/' + id;
}
function kontaktHamta_(id, allt) {
  var p = kontaktAnrop_('get', kontaktRn_(id) + '?' + kontaktFraga_(allt ? KONTAKT_OVRIGT_ : []));
  if (!kontaktKalla_(p)) throw httpError_(404, 'Kontakten finns inte längre hos Google');
  return p;
}
/** Källan CONTACT: id och etag för just kontakten. */
function kontaktKalla_(p) { return ((p.metadata && p.metadata.sources) || []).filter(function (s) { return s.type === 'CONTACT'; })[0] || null; }

/** Det webben visar. i = platsen i Googles lista, så att etiketter och annat som inte visas kan behållas när raden ändras. */
function kontaktVy_(p) {
  function lista(falt, fn) { return (p[falt] || []).map(function (x, i) { var o = fn(x); o.i = i; o.t = x.type || ''; return o; }); }
  var n = (p.names || [])[0] || {}, o = (p.organizations || [])[0] || {}, f = (p.birthdays || [])[0] || {}, bild = (p.photos || []).filter(function (x) { return !x.default && x.url; })[0];
  return {
    id: String(p.resourceName).slice(7), h: kontaktHex_((kontaktKalla_(p) || {}).id), e: (kontaktKalla_(p) || {}).etag || '',
    namn: { f: n.givenName || '', m: n.middleName || '', e: n.familyName || '' }, smek: ((p.nicknames || [])[0] || {}).value || '',
    tel: lista('phoneNumbers', function (x) { return { v: x.value || '' }; }), mejl: lista('emailAddresses', function (x) { return { v: x.value || '' }; }),
    adr: lista('addresses', function (x) { return { g: x.streetAddress || (x.postalCode || x.city ? '' : x.formattedValue || ''), p: x.postalCode || '', o: x.city || '', l: x.country || '' }; }),
    jobb: { f: o.name || '', b: o.title || '' }, fodd: f.date && f.date.month && f.date.day ? [f.date.year || 0, f.date.month, f.date.day].join('-') : '',
    lank: lista('urls', function (x) { return { v: x.value || '' }; }), ant: ((p.biographies || [])[0] || {}).value || '',
    stj: kontaktGrupper_(p).indexOf(KONTAKT_STJARNA_) >= 0, bild: bild ? bild.url : ''
  };
}
function kontaktGrupper_(p) {
  return (p.memberships || []).map(function (m) { return m.contactGroupMembership && m.contactGroupMembership.contactGroupResourceName; }).filter(Boolean);
}
function kontaktMed_(g) { return { contactGroupMembership: { contactGroupResourceName: g } }; }

/* ---------- Ändra ---------- */
/** För lång text avvisas i stället för att kortas, så att inget försvinner utan att det märks. */
function kontaktText_(v, max) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (t.length > max) throw httpError_(400, 'Texten är för lång: ' + t.slice(0, 30) + '…');
  return t;
}
function kontaktTvatta_(k) {
  k = k || {};
  function rader(l, fn) {
    if (l != null && !Array.isArray(l) || l && l.length > 100) throw httpError_(400, 'Ogiltig kontakt');
    return (l || []).map(function (x) {
      var o = fn(x || {});
      o.t = kontaktText_(x.t, 200);
      if (typeof x.i === 'number' && x.i >= 0) o.i = Math.floor(x.i);
      return o;
    }).filter(function (o) { return o.v || o.g || o.p || o.o || o.l; });
  }
  function varde(max) { return function (x) { return { v: kontaktText_(x.v, max) }; }; }
  var n = k.namn || {}, j = k.jobb || {}, fodd = kontaktText_(k.fodd, 12), d = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(fodd);
  if (fodd && !(d && +d[2] >= 1 && +d[2] <= 12 && +d[3] >= 1 && +d[3] <= new Date(+d[1] || 2000, +d[2], 0).getDate())) throw httpError_(400, 'Födelsedagen ser inte rätt ut');
  return {
    namn: { f: kontaktText_(n.f, 200), m: kontaktText_(n.m, 200), e: kontaktText_(n.e, 200) }, smek: kontaktText_(k.smek, 200),
    tel: rader(k.tel, varde(200)), mejl: rader(k.mejl, varde(320)), lank: rader(k.lank, varde(2000)),
    adr: rader(k.adr, function (x) { return { g: kontaktText_(x.g, 500), p: kontaktText_(x.p, 40), o: kontaktText_(x.o, 200), l: kontaktText_(x.l, 100) }; }),
    jobb: { f: kontaktText_(j.f, 300), b: kontaktText_(j.b, 300) }, fodd: d ? [+d[1], +d[2], +d[3]].join('-') : '', ant: kontaktText_(k.ant, 45000), stj: !!k.stj
  };
}

/** En del av kontakten som text att jämföra, utan i. */
function kontaktLika_(a, b) {
  function platt(v) { return Array.isArray(v) ? v.map(function (x) { return [x.v, x.g, x.p, x.o, x.l, x.t].map(function (y) { return y || ''; }); }) : v; }
  return JSON.stringify(platt(a)) === JSON.stringify(platt(b));
}

/** Kopia utan det som Google räknar ut själv. */
function kontaktRen_(x) {
  var o = JSON.parse(JSON.stringify(x || {})), forst = o.metadata && o.metadata.sourcePrimary;
  ['metadata', 'formattedType', 'canonicalForm', 'displayName', 'displayNameLastFirst', 'unstructuredName'].forEach(function (k) { delete o[k]; });
  if (forst) o.metadata = { sourcePrimary: true };
  return o;
}

/** Googles fält för de delar som skiljer sig mellan personen p och det önskade k. Allt annat i fälten behålls. */
function kontaktSkillnad_(p, k) {
  var nu = kontaktTvatta_(kontaktVy_(p)), ut = { delar: [], falt: {} };   // blanksteg i kanterna är ingen ändring
  function rader(falt, fn) {
    return function (l) {
      return l.map(function (x) {
        var gammal = (p[falt] || [])[x.i], o = kontaktRen_(gammal);
        fn(o, x, gammal);
        if (x.t) o.type = x.t; else delete o.type;
        return o;
      });
    };
  }
  function varde(o, x) { if (String(o.value || '').trim() !== x.v) o.value = x.v; }
  function forsta(falt, varden, tomt) {
    var l = (p[falt] || []).map(kontaktRen_), o = l[0] || {};
    Object.keys(varden).forEach(function (n) { if (varden[n]) o[n] = varden[n]; else delete o[n]; });
    l[0] = o;
    return tomt(o) ? l.slice(1) : l;
  }
  var bygg = {
    namn: function (v) { return forsta('names', { givenName: v.f, middleName: v.m, familyName: v.e }, function (o) { return !o.givenName && !o.middleName && !o.familyName; }).slice(0, 1); },
    smek: function (v) { return forsta('nicknames', { value: v }, function (o) { return !o.value; }); },
    tel: rader('phoneNumbers', varde), mejl: rader('emailAddresses', varde), lank: rader('urls', varde),
    adr: rader('addresses', function (o, x, gammal) {
      var fore = gammal && kontaktTvatta_({ adr: [kontaktVy_({ resourceName: '', addresses: [gammal] }).adr[0]] }).adr[0];
      if (fore && ['g', 'p', 'o', 'l'].every(function (n) { return fore[n] === x[n]; })) return;
      delete o.formattedValue; delete o.countryCode;
      [['streetAddress', x.g], ['postalCode', x.p], ['city', x.o], ['country', x.l]].forEach(function (y) { if (y[1]) o[y[0]] = y[1]; else delete o[y[0]]; });
    }),
    jobb: function (v) { return forsta('organizations', { name: v.f, title: v.b }, function (o) { return !o.name && !o.title && !o.department; }); },
    fodd: function (v) {
      if (!v) return [];
      var d = v.split('-').map(Number), datum = { month: d[1], day: d[2] };
      if (d[0]) datum.year = d[0];
      return [{ date: datum }];
    },
    ant: function (v) { return v ? [{ value: v, contentType: 'TEXT_PLAIN' }] : []; },
    stj: function (v) {
      var g = kontaktGrupper_(p).filter(function (x) { return x !== KONTAKT_STJARNA_; });
      if (g.indexOf(KONTAKT_MINA_) < 0) g.push(KONTAKT_MINA_);   // Google kräver att kontakten ligger i minst en grupp
      return g.concat(v ? [KONTAKT_STJARNA_] : []).map(kontaktMed_);
    }
  };
  Object.keys(KONTAKT_DELAR_).forEach(function (del) {
    if (kontaktLika_(nu[del], k[del])) return;
    ut.delar.push(del);
    ut.falt[KONTAKT_DELAR_[del]] = bygg[del](k[del]);
  });
  return ut;
}

function kontaktSkriv_(p, falt) {
  var kalla = kontaktKalla_(p), kropp = Object.assign({ resourceName: p.resourceName, etag: p.etag, metadata: { sources: [{ type: 'CONTACT', id: kalla.id, etag: kalla.etag }] } }, falt);
  return kontaktAnrop_('patch', p.resourceName + ':updateContact?updatePersonFields=' + Object.keys(falt).join(',') + '&' + kontaktFraga_(), kropp);
}
/** Google nekar när kontakten hunnit ändras. Då skrivs inget, och webben får kontakten som den är nu. */
function kontaktKrock_(e) { return e && e.kod === 400 && e.orsak === 'FAILED_PRECONDITION'; }

function kontaktAndra_(params) {
  var k = kontaktTvatta_(params.kontakt), p = kontaktHamta_(params.id);
  if (!params.e || kontaktKalla_(p).etag !== params.e) return { krock: kontaktVy_(p) };
  var s = kontaktSkillnad_(p, k), ny;
  if (!s.delar.length) return { kontakt: kontaktVy_(p), delar: [] };
  try { ny = kontaktSkriv_(p, s.falt); } catch (e) {
    if (kontaktKrock_(e)) return { krock: kontaktVy_(kontaktHamta_(params.id)) };
    throw e;
  }
  var fore = {}, efter = kontaktVy_(ny);
  Object.keys(s.falt).forEach(function (f) { fore[f] = f === 'memberships' ? kontaktGrupper_(p).map(kontaktMed_) : (p[f] || []).map(kontaktRen_); });
  var rad = { id: kontaktNr_(), t: Date.now(), gor: 'andra', k: params.id, namn: kontaktNamn_(efter), delar: s.delar, fore: fore, efter: kontaktDelar_(efter, s.delar) };
  return { kontakt: efter, delar: s.delar, logg: kontaktLoggForsok_(rad) };
}

function kontaktNy_(params) {
  var k = kontaktTvatta_(params.kontakt), s = kontaktSkillnad_({ resourceName: 'people/' }, k);
  if (!s.delar.filter(function (d) { return d !== 'stj'; }).length) throw httpError_(400, 'Fyll i något först');
  var ny = kontaktVy_(kontaktAnrop_('post', 'people:createContact?' + kontaktFraga_(), s.falt));
  return { kontakt: ny, logg: kontaktLoggForsok_({ id: kontaktNr_(), t: Date.now(), gor: 'ny', k: ny.id, namn: kontaktNamn_(ny), e: ny.e }) };
}

/** Allt i kontakten, så att den går att skapa igen. */
function kontaktFore_(p) {
  var ut = {};
  KONTAKT_FALT_.concat(KONTAKT_OVRIGT_).forEach(function (f) { if (p[f] && p[f].length) ut[f] = p[f].map(kontaktRen_); });
  if (ut.memberships) ut.memberships = kontaktGrupper_(p).map(kontaktMed_);
  return ut;
}

/** Allt i kontakten sparas först. Går det inte att spara tas den inte bort. */
function kontaktBort_(params) {
  var p = kontaktHamta_(params.id, true), vy = kontaktVy_(p);
  if (!params.e || vy.e !== params.e) return { krock: vy };
  var rad = { id: kontaktNr_(), t: Date.now(), gor: 'bort', k: params.id, namn: kontaktNamn_(vy), fore: kontaktFore_(p) };
  if (vy.bild) { rad.bild = kontaktBildUndan_(rad.id, vy.bild); rad.utanBild = !rad.bild; }
  kontaktLoggSpara_(rad);
  try { kontaktAnrop_('delete', kontaktRn_(params.id) + ':deleteContact'); } catch (e) {
    kontaktLoggAndra_(function (l) { return l.filter(function (x) { return x.id !== rad.id; }); });
    throw e;
  }
  return { borta: params.id, logg: kontaktLoggRad_(rad) };
}

function kontaktNamn_(v) { return [v.namn.f, v.namn.m, v.namn.e].filter(Boolean).join(' ') || v.smek || v.jobb.f || (v.tel[0] || v.mejl[0] || {}).v || 'Utan namn'; }
function kontaktDelar_(v, delar) { var o = {}; delar.forEach(function (d) { o[d] = v[d]; }); return o; }

/* ---------- Loggen och Ångra ---------- */
function kontaktNr_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function kontaktLoggFil_() { return partFile_({ cacheKey: 'kontakter:logg', dir: 'kontakter', name: 'andringar.json' }); }
/** Papperskorgen: borttagna som inte är återställda. De ligger kvar tills de rensas, allt annat i loggen i KONTAKT_DAGAR_ dagar. */
function kontaktKorg_(x) { return x.gor === 'bort' && !x.angrad; }
function kontaktKvar_(l) { var fran = Date.now() - KONTAKT_DAGAR_ * 86400000; return l.filter(function (x) { return kontaktKorg_(x) || x.t > fran; }); }
function kontaktLogg_() { return kontaktKvar_(driveJson_(kontaktLoggFil_()).logg || []); }
function kontaktLoggSvar_() { return { logg: kontaktLogg_().map(kontaktLoggRad_), kopia: hjalpLas_('KONTAKT_KOPIA', {}) }; }
/** fn får raderna, nyast först, och svarar med de som ska vara kvar. Av det som inte ligger i papperskorgen sparas de senaste. Bilder till rader som faller bort slängs. */
function kontaktLoggAndra_(fn) {
  var n = 0, fil = kontaktLoggFil_(), alla = driveJson_(fil).logg || [];
  var kvar = kontaktKvar_(fn(alla.slice())).filter(function (x) { return kontaktKorg_(x) || ++n <= KONTAKT_LOGG_MAX_; }), text = JSON.stringify({ logg: kvar });
  if (fil) fil.setContent(text); else dataFolder_('kontakter').createFile('andringar.json', text, 'application/json');
  alla.forEach(function (x) {
    if (x.bild && !kvar.some(function (y) { return y.id === x.id; })) kontaktSlang_(x.bild);
  });
}
function kontaktSlang_(fil) { try { DriveApp.getFileById(fil).setTrashed(true); } catch (e) { /* redan borta */ } }
function kontaktLoggSpara_(rad) { kontaktLoggAndra_(function (l) { return [rad].concat(l); }); }
/** Kontakten är redan sparad hos Google: går loggen inte att skriva svarar den null, och webben säger att ändringen inte går att ångra här. */
function kontaktLoggForsok_(rad) {
  try { kontaktLoggSpara_(rad); return kontaktLoggRad_(rad); } catch (e) { console.error('Kontakter: loggen kunde inte skrivas'); return null; }
}
function kontaktLoggRad_(x) {
  var ut = { id: x.id, t: x.t, gor: x.gor, k: x.k, namn: x.namn, delar: x.delar || [], angrad: !!x.angrad };
  if (x.gor === 'bort') {   // det papperskorgen visar
    ut.utanBild = !!x.utanBild; ut.annan = !!x.annan;
    ut.info = [(x.fore.phoneNumbers || [])[0], (x.fore.emailAddresses || [])[0]].map(function (y) { return y && y.value; }).filter(Boolean);
  }
  return ut;
}

function kontaktBildUndan_(id, url) {
  try {
    var res = UrlFetchApp.fetch(url.replace(/=s\d+[^\/]*$/, '=s720'), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return '';
    return dataFolder_('kontakter').createFile('bild-' + id + '.txt', Utilities.base64Encode(res.getContent()), 'text/plain').getId();
  } catch (e) { return ''; }
}

/** En egen grupp kan ha tagits bort sedan dess, och då nekar Google allt. Då skapas kontakten utan de egna grupperna. */
function kontaktSkapaIgen_(fore) {
  var vag = 'people:createContact?' + kontaktFraga_();
  try { return kontaktAnrop_('post', vag, fore); } catch (e) {
    var g = kontaktGrupper_(fore), kvar = g.filter(function (x) { return x === KONTAKT_MINA_ || x === KONTAKT_STJARNA_; });
    if (e.kod !== 400 && e.kod !== 404 || kvar.length === g.length) throw e;
    return kontaktAnrop_('post', vag, Object.assign({}, fore, { memberships: kvar.map(kontaktMed_) }));
  }
}

/** Ångrar en rad i loggen. Har samma uppgifter ändrats igen sedan dess svarar den { nyare } och gör inget, om inte params.anda är satt. */
function kontaktAngra_(params) {
  var rad = kontaktLogg_().filter(function (x) { return x.id === params.id; })[0], svar;
  if (!rad || rad.angrad) throw httpError_(404, 'Ändringen går inte att ångra längre');
  if (rad.gor === 'bort') {
    // Den kan vara tillbaka redan, ur Googles egen papperskorg: då ska det inte bli två. Googles svar släpar en stund efter en borttagning.
    var finns = null;
    if (Date.now() - rad.t > 600000) try { finns = kontaktHamta_(rad.k); } catch (e) { if (e.status !== 404) throw e; }
    if (finns && finns.resourceName !== 'people/' + rad.k) finns = null;   // hopslagen med en annan kontakt
    svar = finns ? { kontakt: kontaktVy_(finns), fanns: true } : { kontakt: kontaktVy_(kontaktSkapaIgen_(rad.fore)), gammalt: rad.k };
    if (rad.bild && !finns) try {
      var b = kontaktAnrop_('patch', kontaktRn_(svar.kontakt.id) + ':updateContactPhoto', { photoBytes: DriveApp.getFileById(rad.bild).getBlob().getDataAsString(), personFields: KONTAKT_FALT_.concat(['photos', 'metadata']).join(',') });
      if (b.person && kontaktKalla_(b.person)) svar.kontakt = kontaktVy_(b.person);
    } catch (e) { svar.utanBild = true; }
  } else {
    var p = kontaktHamta_(rad.k), vy = kontaktVy_(p);
    if (rad.gor === 'ny') {
      if (vy.e !== rad.e && !params.anda) return { nyare: true };
      svar = kontaktBort_({ id: rad.k, e: vy.e });   // får en egen rad i loggen, så att även det går att ångra
      if (svar.krock) return { nyare: true };
    } else {
      if (!params.anda && rad.delar.some(function (d) { return !kontaktLika_(vy[d], rad.efter[d]); })) return { nyare: true };
      try { svar = { kontakt: kontaktVy_(kontaktSkriv_(p, rad.fore)) }; } catch (e) {
        if (kontaktKrock_(e)) return { nyare: true };
        throw e;
      }
    }
  }
  kontaktLoggAndra_(function (l) { l.forEach(function (x) { if (x.id === rad.id) x.angrad = true; }); return l; });
  return Object.assign(svar, kontaktLoggSvar_());
}

/* ---------- Kopian av alla kontakter (Niklas 2027-01-01) ---------- */
function kontaktKopiaFil_() { return partFile_({ cacheKey: 'kontakter:kopia', dir: 'kontakter', name: 'kopia.json' }); }
function kontaktKopiaSpara_(fil, d) { if (fil) fil.setContent(JSON.stringify(d)); else dataFolder_('kontakter').createFile('kopia.json', JSON.stringify(d), 'application/json'); }

/** En gång per dygn, från jobImport. Går det inte försöker den igen nästa timme. */
function kontaktNatt_() {
  var k = kontaktKoppling_();
  if (!k.r || k.fel || Date.now() - (hjalpLas_('KONTAKT_KOPIA', {}).koll || 0) < 23 * 3600000) return;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) return;
  try { kontaktKoll_({ natt: true }); } finally { lock.releaseLock(); }
}

/**
 * Jämför Googles kontakter med kopian från förra gången. Det som försvunnit läggs i papperskorgen ur kopian, och sedan tas en ny kopia.
 *
 * En misslyckad eller ofullständig hämtning betyder aldrig att något är borttaget: varje kontakt som saknas i listan frågas det efter för sig, och bara
 * Googles besked att just den inte finns räknas. Är listan tom eller saknas ovanligt många rörs varken kopian eller papperskorgen förrän Niklas säger till (anda).
 */
function kontaktKoll_(p) {
  var nu = Date.now(), lage = hjalpLas_('KONTAKT_KOPIA', {});
  if (!p.natt && !p.anda && nu - (lage.koll || 0) < 600000) return kontaktLoggSvar_();
  var fil = kontaktKopiaFil_(), gammal = driveJson_(fil), ny = { konto: kontaktKoppling_().e || '', t: nu, k: {}, b: {}, glom: {} }, slang = [], nya = [];
  var fore = gammal.k || {}, bilder = gammal.b || {}, glom = gammal.glom || {};
  if (gammal.konto && ny.konto && gammal.konto !== ny.konto) fore = {};   // ett annat Google-konto: inget är borttaget
  Object.keys(glom).forEach(function (id) { if (nu - glom[id] < 3 * 86400000) ny.glom[id] = glom[id]; });
  kontaktPersoner_(KONTAKT_OVRIGT_).forEach(function (x) {
    var id = String(x.resourceName).slice(7), url = kontaktVy_(x).bild, b = bilder[id];
    if (ny.glom[id]) return;
    ny.k[id] = kontaktFore_(x);
    if (url) ny.b[id] = b && b.u === url ? b : { u: url, f: b ? b.f : '' };
  });
  var hanterade = {}, antal = Object.keys(fore).length;
  kontaktLogg_().forEach(function (x) { if (x.gor === 'bort' && (!x.angrad || nu - x.t < 86400000)) hanterade[x.k] = true; });
  var saknas = Object.keys(fore).filter(function (id) { return !ny.k[id] && !hanterade[id] && !ny.glom[id]; });
  if (!p.anda && saknas.length && (!Object.keys(ny.k).length || saknas.length >= 10 && saknas.length > antal / 4)) {
    lage.koll = nu; lage.stopp = saknas.length; kontaktKopiaLage_(lage);
    return kontaktLoggSvar_();
  }
  var paus = false, rader = [];
  saknas.forEach(function (id, i) {
    var borta = false, x = null;
    if (i >= 100) paus = true;
    if (!paus) try { x = kontaktAnrop_('get', kontaktRn_(id) + '?' + kontaktFraga_()); } catch (e) { if (e.kod === 404) borta = true; else paus = true; }
    if (x && x.resourceName !== 'people/' + id) return;   // hopslagen med en annan kontakt
    if (!borta) { ny.k[id] = fore[id]; if (bilder[id]) ny.b[id] = bilder[id]; return; }   // kvar i kopian, prövas igen nästa gång
    var b = bilder[id], rad = { id: kontaktNr_(), t: nu, gor: 'bort', annan: true, k: id, namn: kontaktNamn_(kontaktVy_(Object.assign({ resourceName: 'people/' + id }, fore[id]))), fore: fore[id] };
    if (b) { rad.bild = b.f || kontaktBildUndan_(rad.id, b.u); rad.utanBild = !rad.bild; }
    rader.push(rad); nya.push(id);
  });
  if (rader.length) kontaktLoggAndra_(function (l) { return rader.concat(l); });
  // Bilderna tas några i taget på natten. En som inte går att hämta prövas tre gånger.
  var n = 0;
  if (p.natt) Object.keys(ny.b).forEach(function (id) {
    var b = ny.b[id];
    if (b.ok || (b.n || 0) >= 3 || n >= 15) return;
    n++;
    var f = kontaktBildUndan_(id, b.u);
    if (!f) { b.n = (b.n || 0) + 1; return; }
    if (b.f) slang.push(b.f);
    ny.b[id] = { u: b.u, f: f, ok: 1 };
  });
  Object.keys(bilder).forEach(function (id) { if (bilder[id].f && !ny.b[id] && !rader.some(function (r) { return r.bild === bilder[id].f; })) slang.push(bilder[id].f); });
  kontaktKopiaSpara_(fil, ny);
  kontaktKopiaLage_({ koll: nu, t: nu, antal: Object.keys(ny.k).length });
  slang.forEach(kontaktSlang_);
  return Object.assign(kontaktLoggSvar_(), { nya: nya });
}
function kontaktKopiaLage_(l) { PropertiesService.getScriptProperties().setProperty('KONTAKT_KOPIA', JSON.stringify(l)); }

/** Tar bort poster ur papperskorgen för gott, också ur kopian. De glöms i tre dygn, eftersom Googles lista kan visa dem en stund till. */
function kontaktRensa_(params) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : [], valda = {}, fil = kontaktKopiaFil_(), d = driveJson_(fil), slang = [];
  kontaktLogg_().forEach(function (x) { if (kontaktKorg_(x) && ids.indexOf(x.id) >= 0) valda[x.id] = x.k; });
  if (fil && Object.keys(valda).length) {
    d.glom = d.glom || {};
    Object.keys(valda).forEach(function (rid) {
      var id = valda[rid];
      if (d.b && d.b[id]) { if (d.b[id].f) slang.push(d.b[id].f); delete d.b[id]; }
      if (d.k) delete d.k[id];
      d.glom[id] = Date.now();
    });
    kontaktKopiaSpara_(fil, d);
  }
  kontaktLoggAndra_(function (l) { return l.filter(function (x) { return !valda[x.id]; }); });
  slang.forEach(kontaktSlang_);
  return kontaktLoggSvar_();
}

/* ---------- Niklas listor (Niklas 2027-01-01: "att jag enkelt kan placera folk i mina egna listor") ----------
 * Samma listor som i telefonappen Samtal: kategorierna Privat, Jobb, BRF och Bud, där en kontakt ligger i högst en, och egna listor. Övrigt är de som
 * inte ligger i någon kategori. Googles egna grupper används inte. Ämnet listorNiklas i Delat.js: { v, listor: [{ id, namn }], med: { lista: [id] } }.
 * id är Googles id för kontakten, hexadecimalt som i telefonen (RawContacts.SOURCE_ID). Inga namn eller nummer sparas här.
 */
var KONTAKT_KAT_ = ['privat', 'jobb', 'brf', 'bud'], KONTAKT_LISTOR_MAX_ = 40, KONTAKT_MED_MAX_ = 5000;

function kontaktHex_(id) { return String(id || '').toLowerCase().replace(/^0+/, ''); }
function kontaktListorSvar_(o) { return { v: Number(o.v) || 0, listor: o.listor || [], med: o.med || {} }; }
function kontaktListor_() { return kontaktListorSvar_(delatLas_('listorNiklas')); }
/** Går listorna inte att läsa visas kontakterna ändå. */
function kontaktListorForsok_() { try { return kontaktListor_(); } catch (e) { return null; } }

/** Action "kontaktListor" från launchern. params: { enhet, andrat }. Tål att skickas igen. */
function feedKontaktListor_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet);
  if (appomVila_(id)) throw httpError_(409, 'Samtal är nyss inlagd utan inställningar på telefonen, så listorna väntar');
  var niklas = niklasEnhet_(id);
  if (niklas === null) throw httpError_(503, 'Hubben vet inte än vems telefonen är, så listorna väntar');
  // Någon annans telefon: inget läses eller skrivs, och Samtal tar bort det som kommit härifrån (Niklas 2027-01-02: "hon ska naturligtvis ha sina egna").
  if (!niklas) return { v: Number(delatLas_('listorNiklas').v) || 0, egna: true };
  return kontaktListorAndra_(id, params.andrat);
}

/**
 * Hör enheten till Niklas? Namnet i Mobilkontroll avgör, inte vad launchern själv tror. false bara när en annan telefon säkert är Niklas,
 * eftersom svaret gör att Samtal tömmer det som kommit härifrån. null = går inte att avgöra just nu.
 */
function niklasEnhet_(id) {
  var alla;
  try { alla = hjalpByggen_().enheter; } catch (e) { return null; }
  var e = alla.filter(function (x) { return x.id === id; })[0];
  if (!e) return null;
  if (/niklas/i.test(e.namn)) return true;
  return alla.some(function (x) { return x.id !== id && niklasMobil_({ name: x.namn }); }) ? false : null;
}

/**
 * andrat: { listor: [{ id, namn }] nya eller omdöpta, bort: [lista], till: { lista: [id] }, fran: { lista: [id] } }. Den som läggs i en kategori lämnar den
 * förra. Något som inte ser rätt ut ger ett fel och ändrar inget, så att telefonen aldrig tror att det kom fram.
 */
function kontaktListorAndra_(enhet, andrat) {
  var a = andrat && typeof andrat === 'object' ? andrat : {};
  function fel() { throw httpError_(400, 'Listorna ser inte rätt ut'); }
  function lista(id) { id = String(id || ''); if (!/^[\w-]{1,40}$/.test(id) || id === 'ovrigt' || id === '__proto__') fel(); return id; }
  function ids(m) {
    if (m == null) return [];
    if (typeof m !== 'object' || Array.isArray(m)) fel();
    return Object.keys(m).map(function (l) {
      if (!Array.isArray(m[l]) || m[l].length > KONTAKT_MED_MAX_) fel();
      return [lista(l), m[l].map(function (x) { var h = kontaktHex_(x); if (!/^[0-9a-f]{1,16}$/.test(h)) fel(); return h; })];
    });
  }
  function rad(x) { return Array.isArray(x) ? x : x == null ? [] : fel(); }
  var till = ids(a.till), fran = ids(a.fran), bort = rad(a.bort).map(lista);
  var nya = rad(a.listor).map(function (x) {
    var id = lista(x && x.id), namn = kontaktText_(x.namn, 60);
    if (KONTAKT_KAT_.indexOf(id) >= 0 || !namn) fel();
    return { id: id, namn: namn };
  });
  if (!till.length && !fran.length && !bort.length && !nya.length) return kontaktListor_();
  return kontaktListorSvar_(delatAndra_('listorNiklas', enhet, function (o) {
    var fore = JSON.stringify([o.listor || [], o.med || {}]), l = (o.listor || []).filter(function (x) { return bort.indexOf(x.id) < 0; }), med = o.med || {};
    nya.forEach(function (x) { var f = l.filter(function (y) { return y.id === x.id; })[0]; if (f) f.namn = x.namn; else l.push(x); });
    if (l.length > KONTAKT_LISTOR_MAX_) throw httpError_(400, 'Det blir för många listor');
    function utan(id, bortIds) { var s = {}; bortIds.forEach(function (h) { s[h] = 1; }); med[id] = (med[id] || []).filter(function (h) { return !s[h]; }); }
    bort.forEach(function (id) { if (KONTAKT_KAT_.indexOf(id) < 0) delete med[id]; });
    fran.forEach(function (x) { if (med[x[0]]) utan(x[0], x[1]); });
    till.forEach(function (x) {
      var kat = KONTAKT_KAT_.indexOf(x[0]) >= 0;
      if (!kat && !l.some(function (y) { return y.id === x[0]; })) return;   // listan har tagits bort på det andra stället
      if (kat) KONTAKT_KAT_.forEach(function (k) { if (k !== x[0] && med[k]) utan(k, x[1]); });
      var har = {}; (med[x[0]] || []).concat(x[1]).forEach(function (h) { har[h] = 1; });
      med[x[0]] = Object.keys(har);
    });
    Object.keys(med).forEach(function (k) { if (!med[k].length) delete med[k]; });
    if (JSON.stringify([l, med]) === fore) return false;
    o.listor = l; o.med = med;
  }, true));
}

/** En återställd kontakt har fått ett nytt id hos Google: den läggs i listorna den låg i. */
function kontaktListorFlytta_(svar) {
  var gammal = svar.gammalt;
  delete svar.gammalt;
  if (gammal && svar.kontakt) try {
    var h = BigInt(String(gammal).slice(1)).toString(16), l = kontaktListor_(), till = {};
    Object.keys(l.med).forEach(function (k) { if (l.med[k].indexOf(h) >= 0) till[k] = [svar.kontakt.h]; });
    if (Object.keys(till).length) svar.listor = kontaktListorAndra_('', { till: till });
  } catch (e) { console.error('Kontakter: listorna följde inte med'); }
  return svar;
}

// ===== Main.js =====
/**
 * Savidden Hub backend. Ett JSON-API som läser data. Ägaren kan dessutom ändra användare och nycklar (Admin.js).
 *
 * Säkerhetsprinciper:
 *  - Varje anrop utom "login" och "summary" kräver en giltig enhetsnyckel (se Auth.js).
 *  - "summary" kräver FEED_KEY och returnerar bara en liten sammanfattning.
 *  - En enhets egen nyckel (Mobil.js) gäller i stället för FEED_KEY, men bara för de delar ägaren valt till enheten.
 *  - "jobb" kräver FEED_KEY och skriver bara rader i arket "Att göra – jobb" (Jobb.js).
 *  - "overtid" kräver FEED_KEY och skriver bara rader i fliken "Övertid – jobb" i samma ark (Jobb.js).
 *  - "recept" kräver FEED_KEY och läser/skriver bara arket "Recept" (Recept.js). FEED_RECEPT=0 stänger av.
 *  - "kamera" kräver FEED_KEY och ger bara en tillfällig videoadress för ikryssade kameror. FEED_KAMERA=0 stänger av.
 *  - "luftHistorik" kräver FEED_KEY och läser bara Airthings-historik (Airthings.js, cachad). Bara läsning.
 *  - "pollen" med FEED_KEY läser bara pollenprognosen (Pollen.js, cachad). Bara läsning.
 *  - "delat" kräver FEED_KEY och svarar bara med vilka delade listor som ändrats (Delat.js).
 *  - "lappar" kräver FEED_KEY och läser/skriver bara lapparna mellan Niklas och Jessi (Lappar.js).
 *  - "bujowidget" kräver FEED_KEY och dessutom widgetens egen nyckel till en enda bok (Bujon.js).
 *  - "kalenderDela" kräver FEED_KEY och skriver bara kalendern som en telefon delar med de andra (Kalender.js).
 *  - "nyhetLast" kräver FEED_KEY och läser/skriver bara vilka nyheter Niklas eller Jessi har läst (Nyheter.js).
 *  - "missade" kräver FEED_KEY och läser/skriver bara Niklas missade samtal, utan nummer (Missade.js).
 *  - "inkop" kräver FEED_KEY och läser/skriver bara den gemensamma inköpslistan (Inkop.js).
 *  - "styr" kräver FEED_KEY och styr bara Nedis-enheter som ägaren kryssat i (Nedis.js, feedStyr_). FEED_STYR=0 stänger av.
 *  - "fjarrhjalp" är hjälpappens brevlåda (Fjarrhjalp.js). Uppdragen signeras i ägarens webbläsare, inte här.
 *  - "datorvakt" är vakten på byggdatorn (Dator.js). Egen hemlighet, kan inte beställa något.
 *  - "ronnyrapport" får hubben att läsa Ronnys felrapporter ur hans ark (Felrapport.js). Öppen, men tar inte emot eller lämnar ut något.
 *  - Automationsregler (Regler.js) styr bara via nedisSet_; att stänga av en stickpropp kräver ägarens kryss per regel.
 *  - "hubbKontakter" (Kontakter.js) ändrar bara ägarens egna Google-kontakter, och bara ägaren kommer åt den. Har ingen feednyckel.
 *  - "kontaktListor" kräver FEED_KEY och läser/skriver bara vilka av Googles kontakt-id som ligger i Niklas listor (Kontakter.js).
 *  - Endast åtgärderna i OWNER_ACTIONS_ finns. Inget styr Victron eller Tibber.
 *  - Interna funktioner slutar på "_" så att de inte kan köras som publika funktioner.
 */

var OWNER_ACTIONS_ = Object.freeze({
  me: function (params, session) {
    return { user: session.user, device: session.device, owner: session.user === hubOwner_(), kameror: farSeKameror_(session), settings: clientSettings_(), layout: layoutLv_(), appLayout: appLayoutLv_(), tema: temaFor_(session) };
  },
  logout: function (params, session, req) { return logout_(req.token); },
  now: function () { return apiNow_(); },
  // layout: numret på den layout ägaren senast skickat ut (Layout.js), så att en öppen sida märker ett nytt utskick
  sync: function (params, session) { var r = apiSync_(params); r.layout = layoutLv_(); r.appLayout = appLayoutLv_(); r.tema = temaFor_(session); return r; },
  layout: function (params, session) { return apiLayout_(params, session); },
  archive: function (params) { return apiArchive_(params); },
  archiveIndex: function () { return apiArchiveIndex_(); },
  vrmCodes: function () { return vrmCodes_(); },
  // Sidan Solceller (Vrm.js, Niklas 2027-01-01): läget för varje enhet i solcellsinstallationen. Bara läsning.
  solNu: function () { return apiSolNu_(); },
  solDag: function () { return apiSolDag_(); },
  // Elen in från nätet (Elnat.js, Niklas 2027-01-01): spänning och frekvens vid solcellsinstallationen. Bara läsning.
  elnat: function (params) { return apiElnat_(params); },
  status: function () { return apiStatus_(); },
  // Översikten (Niklas 2026-12-17): Ronnys dag och månadens budget i ett anrop. Bara läsning; Ronnys data bara för ägaren.
  oversikt: function (params, session) { return apiOversikt_(session); },
  // Kortet AI-reflektioner (Reflektion.js, Niklas 2026-12-27). Bara ägaren, bara läsning.
  reflektion: function (params, session) { return apiReflektion_(session); },
  // Ett quiz, bildspel, minne eller veckans fråga från familjen till Ronny (Ronny.js). Bara läsning, bara ägaren.
  ronnyInnehall: function (params, session) { return apiRonnyInnehall_(session, params); },
  // Bygg APK till GK Launcher (bara ägaren, se Launcher.js). Styr ingen enhet.
  launcherBuildStatus: function (params, session) { return apiLauncherBuildStatus_(session); },
  launcherBygge: function (params, session) { return apiLauncherBygge_(session); },
  // Stäng av byggdatorn (Dator.js, Niklas 2026-12-30). Bara ägaren. Hubben lämnar bara en beställning som datorn själv hämtar.
  datorAv: function (params, session) { return apiDatorAv_(session, params); },
  launcherBuild: function (params, session) { return apiLauncherBuild_(session); },
  launcherPair: function (params, session) { return apiLauncherPair_(session, params); },
  // Mobilkontroll (Niklas 2026-12-25): uppdateringar, kopior och nya telefoner (Mobil.js). Bara ägaren.
  mobil: function (params, session) { return apiMobil_(session, params); },
  // Fjärrhjälp till Ronnys platta och kopior av Ronnys data (Fjarrhjalp.js, Niklas 2026-12-26). Bara ägaren.
  hjalpAgare: function (params, session) { return apiHjalp_(session, params); },
  // Avdelningen Ekonomi (Ekonomi.js, EkoData.js). Alla inloggade ser allt; flytt och kontroll bara ägaren.
  ekoStart: function (params, session) { return ekoStart_(session); },
  ekoTransaktioner: function (params) { return ekoTransaktioner_(params); },
  ekoKonton: function (params) { return ekoKonton_(params); },
  ekoSparande: function (params) { return ekoSparande_(params); },
  ekoSparaSaldo: function (params) { return ekoSparaSaldo_(params); },
  ekoInstallningar: function () { return ekoInstallningar_(); },
  ekoSparaInst: function (params) { return ekoSparaInst_(params); },
  ekoForetagSpara: function (params) { return ekoForetagSpara_(params); },
  ekoForetagTaBort: function (params) { return ekoForetagTaBort_(params); },
  ekoFakturaStatus: function (params) { return ekoFakturaStatus_(params); },
  ekoForetagFlytta: function (params) { return ekoForetagFlytta_(params); },
  ekoElrakning: function () { var e = elRakningOversikt_(); return e.rakning ? { manad: e.manad, kr: e.rakning.kr } : null; },
  ekoSkatt: function (params) { return ekoSkatt_(params); },
  ekoForetag: function () { return ekoForetag_(); },
  ekoBudget: function (params) { return ekoBudget_(params); },
  ekoImport: function (params, session) { return ekoImportHand_(params, session); },
  // Importloggen (Niklas 2026-12-27). kor: true läser in nya kontoutdrag från mejlen direkt (EkoMejl.js).
  ekoImportlogg: function (params) { return ekoImportlogg_(params); },
  ekoImportFel: function (params, session) { return ekoImportFel_(params, session); },
  ekoSparaEgen: function (params) { return ekoSparaEgen_(params); },
  ekoTestaRegel: function (params) { return ekoTestaRegel_(params); },
  ekoSkapaRegel: function (params) { return ekoSkapaRegel_(params); },
  ekoRegler: function () { return ekoRegler_(); },
  ekoSparaRegler: function (params) { return ekoSparaRegler_(params); },
  ekoBudgetInst: function () { return ekoBudgetInst_(); },
  ekoSparaBudget: function (params) { return ekoSparaBudget_(params); },
  ekoKontroll: function (params, session) { return ekoKontroll_(session); },
  // Inställningar: användare och nycklar (bara ägaren, se Admin.js)
  adminOverview: function (params, session) { return apiAdminOverview_(session); },
  adminSetUser: function (params, session) { return apiAdminSetUser_(session, params); },
  adminDeleteUser: function (params, session) { return apiAdminDeleteUser_(session, params); },
  adminLogoutUser: function (params, session) { return apiAdminLogoutUser_(session, params); },
  adminSetKey: function (params, session) { return apiAdminSetKey_(session, params); },
  adminSetSetting: function (params, session) { return apiAdminSetSetting_(session, params); },
  adminLog: function (params, session) { return apiAdminLog_(session); },
  // Nedis/Smart Life (Nedis.js). Styrning bara av enheter i NEDIS_TILLATNA.
  // Alla inloggade får se enheterna (Niklas 2026-12-18); styrning, kameror och inställningar är bara för ägaren
  nedisDevices: function (params, session) { return reglerMarkera_(nedisDevices_().slice()); },
  nedisSet: function (params, session) { requireOwner_(session); return nedisSet_(params); },
  nedisTillatna: function (params, session) { requireOwner_(session); return nedisTillatna_(); },
  nedisSattDolda: function (params, session) { requireOwner_(session); return nedisSattDolda_(params, session); },
  nedisSattTillatna: function (params, session) { requireOwner_(session); return nedisSattTillatna_(params, session); },
  nedisLoginStart: function (params, session) { requireOwner_(session); return nedisLoginStart_(params.userCode); },
  nedisLoginCheck: function (params, session) { requireOwner_(session); return nedisLoginCheck_(); },
  nedisKameraStream: function (params, session) { requireKameror_(session); return nedisKameraStream_(params, session); },
  kameraBild: function (params, session) { requireKameror_(session); return apiKameraBild_(params); },
  // Kameror från andra ställen (Kamerabild.js, Niklas 2026-12-25): bara namn och bildadress. Alla inloggade ser, ägaren ändrar.
  webbkameror: function () { return apiWebbkameror_(); },
  sattWebbkameror: function (params, session) { return apiSattWebbkameror_(params, session); },
  nedisSattKameror: function (params, session) { requireOwner_(session); return nedisSattKameror_(params, session); },
  // Airthings (Airthings.js, Niklas 2026-12-20): senaste luftvärdena. Bara läsning, alla inloggade.
  airthings: function () { return apiAirthings_(); },
  airthingsHistorik: function (params) { return apiAirthingsHistorik_(params); },
  // Google Home-högtalarna (Hogtalare.js, Niklas 2027-01-01). Alla inloggade ser dem, bara ägaren ändrar volym och pausar.
  hogtalare: function (params, session) { return apiHogtalare_(params, session); },
  // Kortet Favoriter i Smarta hem (Favoriter.js, Niklas 2027-01-02): vilka enheter var och en valt. Bara den egna listan, styr ingenting.
  smartFavoriter: function (params, session) { return apiSmartFavoriter_(params, session); },
  // Telefonappen Samtals inställningar (Samtalval.js, Niklas 2027-01-01). Bara ägaren.
  samtalval: function (params, session) { return apiSamtalval_(params, session); },
  // Nyhetskortet (Nyheter.js, Niklas 2026-12-20): SVT Nyheter och Norrtelje Tidning. Bara läsning, alla inloggade.
  nyheter: function () { return nyheter_(); },
  // Avdelningen Experiment (Niklas 2026-12-27): öppna data, en åtgärd per källa så att korten kan flyttas var för sig.
  // Trafik.js, Kris.js, Solprognos.js, Pollen.js och Polisen.js. Bara läsning, och bara ägaren tills ett kort flyttas ut till hubben.
  trafik: function (params, session) { requireOwner_(session); return apiTrafik_(); },
  kris: function (params, session) { requireOwner_(session); return apiKris_(); },
  solprognos: function (params, session) { requireOwner_(session); return apiSolprognos_(); },
  pollen: function (params, session) { requireOwner_(session); return apiPollen_(); },
  polisen: function (params, session) { requireOwner_(session); return apiPolisen_(); },
  // Vädret hemma till fliken Annat i Androidappen (Vader.js, Niklas 2026-12-27). Bara läsning, alla inloggade.
  vader: function () { return apiVader_(); },
  varningar: function () { return apiVarningar_(); },
  // Notiserna och rutan i Androidappen (Savidden.js, Niklas 2026-12-27). Bara läsning, alla inloggade. Felrapporterna följer bara med till ägaren.
  appnotis: function (params, session) { return apiAppnotis_(session); },
  // Brandlarmet i Androidappen (Brand.js, Niklas 2026-12-27): telefonen anmäler sig, eller beställer ett prov till sig själv. Alla inloggade.
  brand: function (params, session) { return apiBrand_(params, session); },
  // Recept (Niklas 2026-12-19): fliken Recept, samma ark och åtgärder som launcherns receptkort (Recept.js). Alla inloggade.
  recept: function (params, session) { return feedRecept_(params); },
  // Inköpslistan (Inkop.js, Niklas 2026-12-29): samma lista som launcherns widget. Alla inloggade. Alla enheter väcks, ingen av dem gjorde ändringen.
  inkop: function (params, session) { return feedInkop_(params, ''); },
  // Lapparna mellan Niklas och Jessi (Lappar.js, Niklas 2026-12-29) på Översikten. Heter inte "lappar": det är launcherns namn och kräver feednyckel.
  hubbLappar: function (params, session) { return apiHubbLappar_(params, session); },
  // Temat följer kontot (Tema.js, Niklas 2026-12-30). Alla inloggade, var och en bara sitt eget.
  hubbTema: function (params, session) { return apiHubbTema_(params, session); },
  // Födelsedagarna i utskrifterna på Jessis grejer (Dagar.js, Niklas 2026-12-29). Alla inloggade.
  hubbDagar: function (params, session) { return apiHubbDagar_(params, session); },
  // Kortet Dagen på Jessis grejer (Dagen.js, Niklas 2026-12-29): kalendern i dag och i morgon. Bara läsning, bara Niklas och Jessi.
  hubbDagen: function (params, session) { return apiHubbDagen_(session); },
  // Kortet Din dag på Översikt (Dagen.js, Niklas 2026-12-31): kalendern med restider, var och en sin egen. gor 'val' sparar egna restider och arbetstid.
  dinDag: function (params, session) { return apiDinDag_(params, session); },
  // Den interaktiva bujon (Bujon.js, Niklas 2026-12-29): var och en ser och ändrar bara sin egen bok.
  hubbBujo: function (params, session) { return apiHubbBujo_(params, session); },
  hubbBujoWidget: function (params, session) { return apiHubbBujoWidget_(params, session); },
  // Ägarens Google-kontakter (Kontakter.js, Niklas 2027-01-01): bara ägaren.
  hubbKontakter: function (params, session) { return apiHubbKontakter_(params, session); },
  // Automation (Regler.js, Niklas 2026-12-18): bara ägaren. Reglerna styr bara via nedisSet_ (ikryssade enheter).
  reglerLista: function (params, session) { requireOwner_(session); return reglerLista_(); },
  reglerSpara: function (params, session) { requireOwner_(session); return reglerSpara_(params, session); },
  reglerTesta: function (params, session) { requireOwner_(session); return reglerTesta_(params, session); },
  reglerSparaGrupper: function (params, session) { requireOwner_(session); return reglerSparaGrupper_(params, session); }
});

function doGet() {
  // Hälsokontroll. Avslöjar inga data.
  return json_({ ok: true, service: 'savidden-hub' });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    // Bara import av kontoutdrag och reglerlistan får skicka mer (en hel fil med rader)
    if (body.length > 10000 && !(body.length <= 1500000 && /^\{"action":"eko(Import|SparaRegler|SparaBudget|SparaInst|ForetagSpara|ForetagFlytta)"/.test(body)) &&
      // 40 övertidspass med text i samma anrop (telefonens kö) blir mer än 10 000 tecken
      !(body.length <= 60000 && /^\{"action":"overtid"/.test(body)) &&
      // Hela hubbens layout, alla flikar (Layout.js)
      !(body.length <= 210000 && /^\{"action":"layout"/.test(body)) &&
      // En kontakt med långa anteckningar (Kontakter.js)
      !(body.length <= 60000 && /^\{"action":"hubbKontakter"/.test(body)) &&
      // Alla listor första gången telefonen skickar dem
      !(body.length <= 250000 && /^\{"action":"kontaktListor"/.test(body)) &&
      !(body.length <= 450000 && /^\{"action":"kameraBildUpp"/.test(body)) &&
      // Hjälpappens svar kan vara en skärmbild eller en logg
      !(body.length <= 700000 && /^\{"action":"fjarrhjalp"/.test(body))) throw httpError_(413, 'För stort anrop');
    var req = body ? JSON.parse(body) : {};
    var action = String(req.action || '');

    if (action === 'login') {
      return json_({ ok: true, data: login_(req.username, req.password, req.device) });
    }
    if (action === 'summary') {
      var enhet = requireFeedKey_(req.feedKey);
      // En enhet med egen nyckel har ett eget tak, så att en kompis telefon inte äter upp familjens.
      if (enhet) feedRateLimit_('e:' + enhet.hash.slice(0, 12), feedMaxPerHour_()); else feedRateLimit_();
      return json_({ ok: true, data: feedSummary_(req.params, enhet && enhet.delar) });
    }
    if (action === 'parkoppla') {
      // Ny telefon utan nyckel anmäler sig till Mobilkontroll (Mobil.js). Får inget tillbaka förrän ägaren godkänt den.
      feedRateLimit_('parkoppla', 900);
      return json_({ ok: true, data: feedParkoppla_(req) });
    }
    if (action === 'ronnykoppling') {
      // Ronnys backend frågar om plattans kod är godkänd i Mobilkontroll (Mobil.js). Svarar bara ja eller nej.
      feedRateLimit_('ronnykoppling', 200);
      return json_({ ok: true, data: feedRonnyKoppling_(req) });
    }
    if (action === 'ronnypin') {
      // Ronnys backend frågar om det var hubben som bad om PIN-koden (Fjarrhjalp.js). Svarar bara ja eller nej.
      feedRateLimit_('ronnypin', 200);
      return json_({ ok: true, data: feedRonnyPin_(req) });
    }
    if (action === 'fjarrhjalp') {
      // Hjälpappen på Ronnys platta (Fjarrhjalp.js). Får inget förrän ägaren godkänt enheten, och uppdragen är signerade.
      return json_({ ok: true, data: fjarrhjalp_(req) });
    }
    if (action === 'datorvakt') {
      // Vakten på byggdatorn (Dator.js, Niklas 2026-12-30) med sin egen hemlighet. Läser bara den beställda nedstängningen och berättar läget.
      return json_({ ok: true, data: feedDatorvakt_(req) });
    }
    if (action === 'ronnyrapport') {
      // Ronnyhub säger till att Ronny rapporterat ett fel (Felrapport.js). Tar inte emot något innehåll.
      return json_({ ok: true, data: rapportVack_() });
    }
    if (action === 'jobb') {
      // Jobbposter från launcherns att göra-lista till arket "Att göra – jobb" (Jobb.js). Skriver bara där.
      requireFeedKey_(req.feedKey, 'jobb');
      feedRateLimit_();
      return json_({ ok: true, data: feedJobb_(req.params) });
    }
    if (action === 'overtid') {
      // Egen övertid från launchern till fliken "Övertid – jobb" (Jobb.js). Skriver bara där. Eget tak, så att
      // flödets uppdateringar inte äter upp det.
      requireFeedKey_(req.feedKey, 'jobb');
      feedRateLimit_('overtid', 60);
      return json_({ ok: true, data: feedOvertid_(req.params) });
    }
    if (action === 'recept' && req.feedKey) {
      // Launcherns receptwidget (Niklas 2026-12-18): sparade recept i arket "Recept" (Recept.js).
      // Bara med feednyckel: webbens flik Recept skickar enhetsnyckeln och går via OWNER_ACTIONS_.recept nedan.
      // (Utan villkoret fick webben 401 "Fel nyckel" här och loggades ut direkt efter inloggningen.)
      requireFeedKey_(req.feedKey, 'recept');
      // Eget tak för recepten (inte flödets 60/h): 300 anrop i timmen, varav sökningar högst 60 (de hämtar många sidor).
      feedRateLimit_('recept', 300);
      if (req.params && req.params.op === 'sok') feedRateLimit_('receptsok', 60);
      if ((prop_('FEED_RECEPT') || '1') !== '1') throw httpError_(403, 'Recept i launchern är avstängda (FEED_RECEPT)');
      return json_({ ok: true, data: feedRecept_(req.params) });
    }

    if (action === 'paket') {
      // Launcherns paketkort (Niklas 2026-12-20): spårningsnummer för hand och dölja paket (Paket.js).
      requireFeedKey_(req.feedKey, 'paket');
      feedRateLimit_('paket', 120);
      return json_({ ok: true, data: feedPaketAndra_(req.params) });
    }
    if (action === 'luftHistorik') {
      // Launcherns historikkort för luften (Niklas 2026-12-20): samma cachade Airthings-historik som webben. Bara läsning.
      requireFeedKey_(req.feedKey, 'luft');
      feedRateLimit_('luft', 120);
      return json_({ ok: true, data: apiAirthingsHistorik_(req.params) });
    }
    if (action === 'pollen' && req.feedKey) {
      // Launcherns väderprognos (Niklas 2026-12-27): samma cachade pollenprognos som avdelningen Experiment (Pollen.js). Bara läsning.
      // Bara med feednyckel: webben går via OWNER_ACTIONS_.pollen nedan. Hemortens läge skickas aldrig med, bara mätstationens namn.
      requireFeedKey_(req.feedKey);
      feedRateLimit_('pollen', 120);
      return json_({ ok: true, data: apiPollen_() });
    }
    if (action === 'kameraBildUpp') {
      // Plattans förhandsbilder för kamerorna (Kamerabild.js). Skriver bara data/kameror/<id>.b64.
      requireFeedKey_(req.feedKey, 'kameror');
      feedRateLimit_('kamerabild', 120);
      return json_({ ok: true, data: feedKameraBildUpp_(req.params) });
    }
    if (action === 'kamera') {
      // Launcherns kamerawidget: tillfällig videoadress för en ikryssad kamera (Nedis.js, feedKamera_).
      requireFeedKey_(req.feedKey, 'kameror');
      return json_({ ok: true, data: feedKamera_(req.params) });
    }
    if (action === 'enheter') {
      // Launcherns widget Enheter (Enheter.js). Bara en enhet där delen är ikryssad. Bara läsning.
      var fragar = requireFeedKey_(req.feedKey, 'enheter');
      feedRateLimit_('enheter:' + fragar.hash.slice(0, 12), 120);
      return json_({ ok: true, data: feedEnheterStatus_(fragar.id) });
    }
    if (action === 'delat') {
      // Vad som är nytt bland det familjens launchers delar, och anmälan till push (Delat.js). Bara nummer, inget innehåll.
      var delare = requireFeedKey_(req.feedKey);
      feedRateLimit_('delat', 3000);
      return json_({ ok: true, data: feedDelat_(req.params, delare) });
    }
    if (action === 'lappar') {
      // Lappar till varandra (Lappar.js, Niklas 2026-12-29). Läser och skriver bara data/delat/lappar.json.
      var lappar = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('lappar', 600);
      return json_({ ok: true, data: feedLappar_(req.params, lappar) });
    }
    if (action === 'tema') {
      // Temat följer kontot (Tema.js, Niklas 2026-12-30). Skriver bara data/delat/tema.json. Delen lappar = familjens egna enheter.
      var temat = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('tema', 300);
      return json_({ ok: true, data: feedTema_(req.params, temat) });
    }
    if (action === 'favoriter') {
      // Favoriterna i Smarta hem, och högtalarna bland dem (Favoriter.js, Niklas 2027-01-02). Skriver data/delat/favoriter.json, och hogtalare.json från ägarens enheter.
      var valjer = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('favoriter', 600);
      return json_({ ok: true, data: feedFavoriter_(req.params, valjer) });
    }
    if (action === 'nyhetLast') {
      // Lästa nyheter följer personen mellan enheterna (Nyheter.js, Niklas 2027-01-01). Skriver bara data/delat/last<person>.json.
      var laser = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('nyhetlast', 600);
      return json_({ ok: true, data: feedNyhetLast_(req.params, laser) });
    }
    if (action === 'missade') {
      // Niklas missade samtal till hans konto på plattan (Missade.js, Niklas 2027-01-01). Namn, kategori och tid, aldrig numret.
      var ringd = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('missade', 300);
      return json_({ ok: true, data: feedMissade_(req.params, ringd) });
    }
    if (action === 'kontaktListor') {
      // Niklas kontaktlistor i appen Samtal, genom launchern (Kontakter.js, Niklas 2027-01-01). Bara listornas namn och Googles id, aldrig namn eller nummer.
      var listor = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('kontaktlistor', 300);
      return json_({ ok: true, data: feedKontaktListor_(req.params, listor) });
    }
    if (action === 'musik') {
      // Telefonen styr plattans musik direkt över wifi (Musik.js, Niklas 2026-12-31). Här byts bara adress och nyckel. Delen lappar = familjens egna enheter.
      var spelare = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('musik', 300);
      return json_({ ok: true, data: feedMusik_(req.params, spelare) });
    }
    if (action === 'hogtalare' && req.feedKey) {
      // Plattan lämnar högtalarnas läge och hämtar det som ska ändras (Hogtalare.js, Niklas 2027-01-01). Hubbens sida går via OWNER_ACTIONS_.hogtalare nedan.
      requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('hogtalare', 600);
      return json_({ ok: true, data: feedHogtalare_(req.params) });
    }
    if (action === 'samtalval' && req.feedKey) {
      // Launchern bär inställningarna mellan hubben och Samtal (Samtalval.js, Niklas 2027-01-01). Hubbens sida går via OWNER_ACTIONS_.samtalval nedan.
      var ringer = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('samtalval', 300);
      return json_({ ok: true, data: feedSamtalval_(req.params, ringer) });
    }
    if (action === 'kalenderDela') {
      // Jessis jobbkalender och Niklas egna kalendrar från hans telefon (Kalender.js, Niklas 2026-12-30 och 31). Skriver bara data/delat/kalender.json och kalenderegna.json.
      var delarKal = requireFeedKey_(req.feedKey, 'kalender');
      feedRateLimit_('kalenderdela', 120);
      return json_({ ok: true, data: feedKalenderDela_(req.params, delarKal) });
    }
    if (action === 'bujowidget') {
      // Launcherns widget Bujjo (Bujon.js, Niklas 2026-12-29). Enhetens nyckel räcker inte: widgeten har en egen nyckel till en enda bok.
      requireFeedKey_(req.feedKey);
      return json_({ ok: true, data: feedBujo_(req.params) });
    }
    if (action === 'inkop' && req.feedKey) {
      // Den gemensamma inköpslistan (Niklas 2026-12-29, Inkop.js). Hubbens sida går via OWNER_ACTIONS_.inkop nedan. Skriver bara data/delat/inkop.json. Enheterna frågar ofta medan listan
      // syns, men får nästan alltid bara veta att inget är nytt. Eget tak per enhet, de äldre med gemensam nyckel delar ett.
      var handlar = requireFeedKey_(req.feedKey, 'inkop');
      feedRateLimit_('inkop:' + (handlar ? handlar.hash.slice(0, 12) : 'alla'), handlar ? 1200 : 3000);
      return json_({ ok: true, data: feedInkop_(req.params, handlar ? handlar.id : String(req.params && req.params.enhet || '')) });
    }
    if (action === 'styr') {
      // Launcherns Styrning-widget (Niklas 2026-12-18): samma regler som nedisSet, bara ikryssade enheter.
      requireFeedKey_(req.feedKey, 'hemmet');
      return json_({ ok: true, data: feedStyr_(req.params) });
    }

    var session = verifySession_(req.token);
    if (!Object.prototype.hasOwnProperty.call(OWNER_ACTIONS_, action)) {
      throw httpError_(400, 'Okänd åtgärd');
    }
    var data = OWNER_ACTIONS_[action](req.params || {}, session, req);
    return json_({ ok: true, data: data });
  } catch (err) {
    var status = err.status || 500;
    if (status >= 500) console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, status: status, error: status >= 500 && !err.status ? 'Internt fel' : err.message });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ===== Kanal.js =====
/**
 * Beta på alla enheter i fem timmar, sedan tillbaka till varje enhets standard (Niklas 2026-12-30). Standarden är valet som gäller
 * när ingen tid löper. Script Property KANAL_TID: { till, ids }, där ids är enheterna med Stabil som standard. Bara de byts, och bara
 * de byts tillbaka. jobGithubUpdate kollar var femte minut, så bytet sker även när ingen har hubben öppen.
 */
var KANAL_MS_ = 5 * 3600 * 1000;

function kanalByt_(id, kanal) { return mobilHook_('mobilPhone', { device: id, channel: kanal }).mobil; }

/** Startar tiden, eller räknar om den från nu. Listan sparas först: avbryts bytet halvvägs går det ändå tillbaka. */
function kanalStart_() {
  var mobil = mobilHook_('mobil').mobil;
  var stabila = (mobil.phones || []).filter(function (p) { return !p.franko && p.channel === 'stabil'; }).map(function (p) { return p.id; });
  hjalpAndra_('KANAL_TID', {}, function (v) {
    v.ids = (v.ids || []).concat(stabila).filter(function (id, i, l) { return l.indexOf(id) === i; });
    v.till = Date.now() + KANAL_MS_;
  });
  stabila.forEach(function (id) { mobil = kanalByt_(id, 'beta') || mobil; });
  return mobil;
}

/** Byter tillbaka. En enhet som inte går att spara ligger kvar i listan och provas igen vid nästa körning. */
function kanalSlut_() {
  var start = hjalpLas_('KANAL_TID', {}), mobil = mobilHook_('mobil').mobil, klara = [], fel = null;
  (start.ids || []).forEach(function (id) {
    var p = (mobil.phones || []).filter(function (x) { return x.id === id; })[0];
    try { if (p && p.channel !== 'stabil') mobil = kanalByt_(id, 'stabil') || mobil; klara.push(id); } catch (e) { fel = e; }
  });
  hjalpAndra_('KANAL_TID', {}, function (v) {
    if (v.till !== start.till) return;   // startades om under tiden
    v.ids = (v.ids || []).filter(function (id) { return klara.indexOf(id) < 0; });
    v.till = v.ids.length ? Math.min(v.till, Date.now()) : 0;
  });
  hjalpByggen_(mobil);   // Fjärrhjälp ska inte lämna ut en beta till efter bytet
  if (fel) throw fel;
  return mobil;
}

/** Från jobGithubUpdate. */
function kanalKolla_() {
  var till = hjalpLas_('KANAL_TID', {}).till;
  if (!till || till > Date.now()) return;
  try { kanalSlut_(); logJob_('mobil', 'OK', 'Beta-tiden är slut, enheterna har sin standard igen'); } catch (e) {
    var cache = CacheService.getScriptCache();
    if (!cache.get('kanal:fel')) { cache.put('kanal:fel', '1', 3600); logJob_('mobil', 'FEL', 'Tillbaka till standard: ' + e.message); }
  }
}

/** Ett val på en enhet medan tiden löper ändrar standarden, inte det som gäller just nu. false = ingen tid löper. */
function kanalStandard_(id, kanal) {
  if (!hjalpLas_('KANAL_TID', {}).till) return false;
  return hjalpAndra_('KANAL_TID', {}, function (v) {
    if (!v.till) return false;
    v.ids = (v.ids || []).filter(function (x) { return x !== id; });
    if (kanal === 'stabil') v.ids.push(id);
    return true;
  });
}

/** Lägger tiden och varje enhets standard i svaret till Mobilkontroll. */
function kanalMarkera_(mobil) {
  var v = hjalpLas_('KANAL_TID', {});
  mobil.betaTill = v.till || 0;
  (mobil.phones || []).forEach(function (p) { p.standard = v.till && (v.ids || []).indexOf(p.id) >= 0 ? 'stabil' : p.channel === 'stabil' ? 'stabil' : 'beta'; });
  return mobil;
}

// ===== Kris.js =====
/**
 * Krisinformation.se (Niklas 2026-12-27, avdelningen Experiment): VMA och krisnyheter från myndigheternas öppna API.
 * Bara läsning, ingen nyckel. Hämtningen är skild från korten: åtgärden "kris" ger samma svar vart korten än flyttas.
 *
 * Svar: { t, lan, vma: [post], nyheter: [post] }, nyast först.
 * post: { id, rubrik, text, t, lan: [namn], nara, lank }. nara = gäller hela landet eller hemmets län (Plats.js).
 */
var KRIS_API_ = 'https://api.krisinformation.se/v3/';
var KRIS_CACHE_ = ['kris1'];
var KRIS_LAN_ = { stockholms: '01', uppsala: '03', 'södermanlands': '04', 'östergötlands': '05', 'jönköpings': '06', kronobergs: '07', kalmar: '08',
  gotlands: '09', blekinge: '10', 'skåne': '12', hallands: '13', 'västra götalands': '14', 'värmlands': '17', 'örebro': '18', 'västmanlands': '19',
  dalarnas: '20', 'gävleborgs': '21', 'västernorrlands': '22', 'jämtlands': '23', 'västerbottens': '24', norrbottens: '25' };

function apiKris_() {
  return senasteOk_('kris1', 300, function () {
    var lan = null;
    try { lan = hemLan_(); } catch (e) { /* utan län visas allt som övriga landet */ }
    var kod = lan && KRIS_LAN_[lan.toLowerCase().replace(/ län$/, '')];
    // Källan ger var för sig det som gäller hela landet, alla län och ett visst län. Det egna länet frågas för sig, så att ett
    // meddelande som bara nämner en kommun ändå räknas som nära.
    var hamta = function (del) {
      var ut = {};
      [['', false], ['allCounties=true', false]].concat(kod ? [['counties=' + kod, true]] : []).forEach(function (x) {
        var svar = fetchJson_(KRIS_API_ + del + (x[0] ? (del.indexOf('?') < 0 ? '?' : '&') + x[0] : ''), { method: 'get', headers: { Accept: 'application/json' } }, 'Krisinformation');
        if (!Array.isArray(svar)) throw sourceError_('Krisinformation', 'bad_response', 'svarade inte med en lista');
        svar.forEach(function (rad) {
          var p = krisPost_(rad, lan);
          if (!p) return;
          if (!ut[p.id]) ut[p.id] = p;
          if (x[1]) ut[p.id].nara = true;
        });
      });
      return Object.keys(ut).map(function (id) { return ut[id]; }).sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
    };
    return { lan: lan, vma: hamta('vmas'), nyheter: hamta('news?days=30&numberOfNewsArticles=20').slice(0, 20) };
  });
}

/** null för testmeddelanden. Fältnamnen läses utan hänsyn till stor eller liten bokstav, källan har bytt (2026). */
function krisPost_(rad, lan) {
  var liten = function (o) { var ut = {}; Object.keys(o || {}).forEach(function (k) { ut[k.toLowerCase()] = o[k]; }); return ut; };
  var p = liten(rad), omr = [].concat(p.area || p.areas || []).map(liten).filter(function (a) { return a.description; });
  if (p.istest || p.istestvma) return null;
  var hela = !omr.length || omr.some(function (a) { return a.type === 'Country' || /^(hela )?sverige$/i.test(a.description); });
  var text = nyheterText_(p.preamble || p.bodytext), rubrik = nyheterText_(p.headline || p.pushmessage || p.shortmessage) || 'Viktigt meddelande till allmänheten';
  return {
    id: String(p.identifier || rubrik),
    rubrik: rubrik.slice(0, 200),
    text: text.length > 280 ? text.slice(0, 277).replace(/\s+\S*$/, '') + ' …' : text,
    t: Date.parse(p.changeddate || p.updated || p.published) || null,
    lan: hela ? [] : omr.map(function (a) { return String(a.description); }).slice(0, 21),
    nara: hela || !!lan && omr.some(function (a) { return a.description.toLowerCase() === lan.toLowerCase(); }),
    lank: /^https:\/\//.test(p.web || '') ? p.web : null
  };
}

// ===== Plats.js =====
/**
 * Var hemmet ligger, för tjänster som svarar för en plats (Trafik.js, Solprognos.js, Pollen.js). Läget står aldrig i repot och
 * skickas aldrig till webbsidan: det kommer ur inställningen HEM_PLATS, annars ur adressen hos Tibber.
 */
var PLATS_CACHE_ = ['plats:hem'];

/** { lat, lon } avrundat till två decimaler (ungefär en kilometer), eller null när läget inte är känt. */
function hemPlats_() {
  var m = /^(\d{2}(?:\.\d+)?)\s*,\s*(\d{1,2}(?:\.\d+)?)$/.exec(prop_('HEM_PLATS'));
  if (m) return { lat: roundTo_(Number(m[1]), 2), lon: roundTo_(Number(m[2]), 2) };
  var a = hemAdress_();
  return a.lat ? { lat: a.lat, lon: a.lon } : null;
}

/** Länets namn ("Stockholms län"), eller null. HEM_LAN går före postnumret hos Tibber. */
function hemLan_() {
  return prop_('HEM_LAN') || hemAdress_().lan || null;
}

/** Läge och län ur adressen hos Tibber. Sparas sex timmar. Bara det avrundade läget och länet sparas, inte adressen. */
function hemAdress_() {
  return cached_('plats:hem', 21600, function () {
    var a = tibberQuery_('query($id: ID!) { viewer { home(id: $id) { address { postalCode latitude longitude } } } }',
      { id: tibberHomeId_() }, true).viewer.home.address || {};
    var lat = Number(a.latitude), lon = Number(a.longitude), nr = Number(String(a.postalCode || '').replace(/\D/g, '').slice(0, 2));
    return {
      lat: lat ? roundTo_(lat, 2) : null, lon: lon ? roundTo_(lon, 2) : null,
      // Postnummer följer inte länen överallt. Bara de som säkert gör det räknas, för övriga sätts HEM_LAN.
      lan: (nr >= 10 && nr <= 19) || nr === 76 ? 'Stockholms län' : null
    };
  });
}

// ===== Solprognos.js =====
/**
 * Solprognos från Open-Meteo (Niklas 2026-12-27, avdelningen Experiment). Bara läsning, ingen nyckel, gratis för privat bruk.
 * Gränsen räknas per ip-adress och Apps Script delar adresser med andra, så ibland är den redan slut. Därför hämtas prognosen
 * högst var tredje timme, och i lagret räcker den senaste i sex. Läget skickas avrundat till en decimal, vädermodellen är ändå grövre än så.
 *
 * Svar: { t, dagar: [{ d, mj, solH, kwh }], underlag } för i dag och sex dagar framåt, eller { saknarPlats: true }.
 * mj = solstrålningen mot marken i MJ/m², solH = soltimmar, kwh = vad solcellsinstallationen väntas ge.
 * kwh räknas ur vad den faktiskt gett per MJ de senaste 30 dagarna, så lutning, skugga och snö är med utan att någon
 * behöver mata in dem. Med färre än sju dagars underlag är kwh null. underlag = antalet dagar.
 */
var SOLPROGNOS_CACHE_ = ['solprognos1'];

function apiSolprognos_() {
  return senasteOk_('solprognos1', 10800, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, dagar: [] };
    var svar = fetchJson_('https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(1) + '&longitude=' + p.lon.toFixed(1) +
      '&daily=shortwave_radiation_sum,sunshine_duration&timezone=Europe%2FStockholm&past_days=30&forecast_days=7', { method: 'get' }, 'Open-Meteo');
    var d = svar && svar.daily;
    if (!d || !Array.isArray(d.time) || !Array.isArray(d.shortwave_radiation_sum)) throw sourceError_('Open-Meteo', 'bad_response', 'svarade utan prognos');
    var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
    var alla = d.time.map(function (dag, i) {
      var h = (d.sunshine_duration || [])[i];
      return { d: dag, mj: d.shortwave_radiation_sum[i], solH: h == null ? null : roundTo_(h / 3600, 1) };
    }).filter(function (x) { return typeof x.mj === 'number'; });
    var u = solUtbyte_(alla.filter(function (x) { return x.d < idag; }));
    return {
      dagar: alla.filter(function (x) { return x.d >= idag; }).map(function (x) {
        return { d: x.d, mj: roundTo_(x.mj, 1), solH: x.solH, kwh: u.perMj === null ? null : roundTo_(x.mj * u.perMj, 1) };
      }),
      underlag: u.dagar
    };
  });
}

/** Installationens kWh per MJ/m² över de gångna dagarna. */
function solUtbyte_(gangna) {
  var sol = {}, kwh = 0, mj = 0, n = 0;
  gangna.map(function (x) { return x.d.slice(0, 7); }).filter(function (m, i, a) { return a.indexOf(m) === i; }).forEach(function (m) {
    var part = readPart_('daily/' + m);
    ((part && part.rows) || []).forEach(function (r) { if (r.solar !== null && r.solar !== undefined) sol[r.date] = Number(r.solar); });
  });
  gangna.forEach(function (x) { if (sol[x.d] >= 0) { kwh += sol[x.d]; mj += x.mj; n++; } });
  return { perMj: n >= 7 && mj > 0 ? kwh / mj : null, dagar: n };
}

// ===== Trafik.js =====
/**
 * Trafikverkets öppna API (Niklas 2026-12-27, avdelningen Experiment): olyckor, hinder, vägarbeten och väglag runt hemmet.
 * Bara läsning. Kräver en egen gratis nyckel, TRAFIKVERKET_NYCKEL, som ägaren lägger in under Inställningar.
 *
 * Svar: { t, konfigurerad, radie, handelser: [...], vaglag: [...], resor: [...], delfel }, närmast eller värst först.
 * resor: nästa resa till eller från jobbet per person ur TRAFIK_RESOR (trafikResor_), med det av ovanstående som ligger på sträckan.
 * Utan nyckel { konfigurerad: false }, utan känt läge { konfigurerad: true, saknarPlats: true }.
 * Svaret innehåller avstånd men aldrig hemmets eller jobbens lägen, och Trafikverket får bara en ruta på kartan att svara för.
 * Restid finns inte i deras data för vägarna här, så den visas inte.
 */
var TRAFIK_URL_ = 'https://api.trafikinfo.trafikverket.se/v2/data.json';
var TRAFIK_CACHE_ = ['trafik1'];

/* Trafikverket stänger gamla versioner och byter namnrymd ibland (Situation 1.5 togs bort hösten 2026). Den första som
 * svarar används och kommer ihåg till nästa gång. */
var TRAFIK_FRAGOR_ = {
  Situation: [['Road.TrafficInfo', '1.6', 'Deviation.Geometry.Point.WGS84'], ['Road.TrafficInfo', '1.6', 'Deviation.Geometry.WGS84'],
    ['', '1.5', 'Deviation.Geometry.Point.WGS84'], ['', '1.4', 'Deviation.Geometry.WGS84']],
  RoadCondition: [['Road.TrafficInfo', '1.3', 'Geometry.WGS84'], ['Road.TrafficInfo', '1.2', 'Geometry.WGS84'], ['', '1.2', 'Geometry.WGS84']]
};

function trafikRadie_() { return settingNum_('TRAFIK_RADIE_KM', 30, 5, 150); }

function apiTrafik_() {
  if (!prop_('TRAFIKVERKET_NYCKEL')) return { konfigurerad: false };
  return senasteOk_('trafik1', 300, function () {
    var p = hemPlats_(), radie = trafikRadie_();
    if (!p) return { konfigurerad: true, saknarPlats: true };
    var ut = { konfigurerad: true, radie: radie, handelser: null, vaglag: null, resor: [], delfel: null }, fel = null;
    var resor = trafikResor_(), ruta = trafikRuta_(p, radie, resor), h = null, v = null;
    try { h = trafikHandelser_(trafikFraga_('Situation', ruta)); } catch (e) { fel = e; }
    // En avvisad nyckel gäller båda frågorna
    if (!(fel && fel.code === 'auth')) {
      try { v = trafikVaglag_(trafikFraga_('RoadCondition', ruta)); } catch (e) { fel = fel || e; }
    }
    if (!h && !v) throw fel;
    if (fel) ut.delfel = errorInfo_(fel).msg;
    var hemma = function (lista) {
      return lista && lista.map(function (x) { return trafikUt_(x, trafikNarmast_(x.punkter, p, p)); })
        .filter(function (x) { return x.km <= radie; }).sort(trafikOrdning_).slice(0, 40);
    };
    // Det som börjar senare än om en vecka visas inte
    ut.handelser = hemma(h && h.filter(function (x) { return !x.start || x.start < Date.now() + 7 * 86400000; }));
    ut.vaglag = hemma(v);
    ut.resor = resor.map(function (r) {
      var tid = trafikNastaResa_(r), pa = function (lista) {
        return lista && lista.filter(function (x) { return trafikPaVagen_(x, p, r); })
          .map(function (x) { return trafikUt_(x, trafikNarmast_(x.punkter, p, p)); }).sort(trafikOrdning_).slice(0, 20);
      };
      if (!tid || tid.fel) return { namn: r.namn, resa: null, fel: tid ? tid.fel : null };
      return {
        namn: r.namn, resa: tid.resa, kl: tid.kl, fran: tid.fran, till: tid.till, vagar: r.vagar,
        handelser: pa(h && h.filter(function (x) { return (!x.start || x.start <= tid.till) && (!x.slut || x.slut >= tid.fran); })), vaglag: pa(v)
      };
    });
    return ut;
  });
}

/* ---------- Till och från jobbet ---------- */

/**
 * TRAFIK_RESOR, en resa per person med semikolon emellan: "Namn 07:00-16:00 lat,lon väg 1 2". Tiderna är när arbetet börjar och
 * slutar, måndag till fredag. Står det "kalender" i stället för tider gäller passen i kalendern som hubben redan läser åt
 * telefonerna (Kalender.js). Vägnumren får utelämnas. Läget är orten där jobbet ligger, det räcker eftersom bara de
 * allmänna vägarna finns med.
 */
var TRAFIK_RESA_RE_ = /^([A-Za-zÅÄÖåäöé -]{1,30}?)\s+(?:((?:[01]\d|2[0-3]):[0-5]\d)\s*-\s*((?:[01]\d|2[0-3]):[0-5]\d)|kalender)\s+((?:5[5-9]|6\d)(?:\.\d+)?)\s*,\s*((?:1\d|2[0-4])(?:\.\d+)?)(?:\s+väg((?:[\s,]+E?\d{1,4})+))?$/i;
function trafikResor_() {
  return prop_('TRAFIK_RESOR').split(';').map(function (del) {
    var m = TRAFIK_RESA_RE_.exec(del.trim());
    return m && { namn: m[1].trim(), start: m[2] || null, slut: m[3] || null, lat: Number(m[4]), lon: Number(m[5]), vagar: (m[6] || '').toUpperCase().split(/[\s,]+/).filter(Boolean) };
  }).filter(Boolean);
}

/** Arbetspassen från i går till i morgon: [{ b, e }]. null när kalendern saknas. Ur kalendern används bara start och slut. */
function trafikPass_(r) {
  var nu = Date.now();
  if (!r.start) {
    var kal = feedKalender_();
    if (!kal || !kal.kalendrar.length) return null;
    return kal.kalendrar[0].handelser.filter(function (h) { return !h.h && h.e > h.b; }).map(function (h) { return { b: h.b, e: h.e }; });
  }
  return [-1, 0, 1].map(function (n) {
    var d = Utilities.formatDate(new Date(nu + n * 86400000), KALENDER_TZ_, 'yyyy-MM-dd').split('-').map(Number);
    var kl = function (t, plus) { return kalVerklig_(Date.UTC(d[0], d[1] - 1, d[2] + plus, Number(t.slice(0, 2)), Number(t.slice(3))), KALENDER_TZ_); };
    var dag = new Date(Date.UTC(d[0], d[1] - 1, d[2])).getUTCDay();
    return dag === 0 || dag === 6 ? null : { b: kl(r.start, 0), e: kl(r.slut, r.slut > r.start ? 0 : 1) };
  }).filter(Boolean);
}

/**
 * Nästa resa inom 14 timmar: { resa: 'dit' | 'hem', kl, fran, till }. Dit räknas som en och en halv timme före passet, hem som
 * lika länge efter. null när ingen resa är nära, alltså på lediga dagar.
 */
function trafikNastaResa_(r) {
  var nu = Date.now(), runt = 90 * 60000, pass = trafikPass_(r);
  if (!pass) return { fel: 'kalender' };
  return pass.reduce(function (a, p) {
    return a.concat({ resa: 'dit', kl: p.b, fran: p.b - runt, till: p.b }, { resa: 'hem', kl: p.e, fran: p.e, till: p.e + runt });
  }, []).filter(function (x) { return x.till > nu && x.fran - nu < 14 * 3600000; }).sort(function (a, b) { return a.fran - b.fran; })[0] || null;
}

/** Ligger det på vägen? Rätt vägnummer nära sträckan, eller alldeles intill den när vägnumret är okänt eller inte angivet. */
function trafikPaVagen_(x, hem, resa) {
  var km = trafikNarmast_(x.punkter, hem, resa), nr = (x.vag.match(/E?\s?\d+/i) || [''])[0].replace(/\s/, '').toUpperCase();
  if (!resa.vagar.length) return km <= 5;
  return nr ? resa.vagar.indexOf(nr) >= 0 && km <= 12 : km <= 3;
}

/** Rutan på kartan som täcker avståndet runt hemmet och vägen till jobben. */
function trafikRuta_(p, radie, resor) {
  var dLat = radie / 111, dLon = dLat / Math.cos(p.lat * Math.PI / 180), alla = [p.lat - dLat, p.lat + dLat], lon = [p.lon - dLon, p.lon + dLon];
  resor.forEach(function (r) { alla.push(r.lat - 0.05, r.lat + 0.05); lon.push(r.lon - 0.1, r.lon + 0.1); });
  var horn = function (f) { return f.apply(null, lon).toFixed(2) + ' ' + f.apply(null, alla).toFixed(2); };
  return horn(Math.min) + ', ' + horn(Math.max);
}

function trafikFraga_(typ, ruta) {
  var props = PropertiesService.getScriptProperties(), minne = 'TRAFIK_FRAGA_' + typ, val = TRAFIK_FRAGOR_[typ];
  var forst = Number(props.getProperty(minne)) || 0, sist = null;
  var ordning = val.map(function (x, i) { return i; }).sort(function (a, b) { return (b === forst) - (a === forst) || a - b; });
  for (var n = 0; n < ordning.length; n++) {
    var i = ordning[n];
    try {
      var rader = trafikAnrop_(typ, val[i], ruta);
      if (i !== forst) props.setProperty(minne, String(i));
      return rader;
    } catch (e) {
      if (e.code !== 'version') throw e;
      sist = e;
    }
  }
  sist.code = 'bad_response';
  throw markFailure_(sist);
}

function trafikAnrop_(typ, val, ruta) {
  var xml = '<REQUEST><LOGIN authenticationkey="' + prop_('TRAFIKVERKET_NYCKEL', true).replace(/[^\w-]/g, '') + '"/>' +
    '<QUERY objecttype="' + typ + '"' + (val[0] ? ' namespace="' + val[0] + '"' : '') + ' schemaversion="' + val[1] + '" limit="500">' +
    '<FILTER><WITHIN name="' + val[2] + '" shape="box" value="' + ruta + '"/></FILTER></QUERY></REQUEST>';
  // graphql: svar med status 400 läses också, felet står i dem
  var json = fetchJson_(TRAFIK_URL_, { method: 'post', contentType: 'text/xml', payload: xml, graphql: true }, 'Trafikverket');
  var res = json && json.RESPONSE && json.RESPONSE.RESULT && json.RESPONSE.RESULT[0];
  if (!res) throw markFailure_(sourceError_('Trafikverket', 'bad_response', 'svarade utan resultat'));
  if (res.ERROR) {
    var text = String(res.ERROR.MESSAGE || 'okänt fel').slice(0, 160);
    if (res.ERROR.SOURCE === 'Security' || /authentication/i.test(text)) throw markFailure_(sourceError_('Trafikverket', 'auth', 'godkänner inte nyckeln'));
    throw sourceError_('Trafikverket', 'version', text);
  }
  return res[typ] || [];
}

/** Alla punkter i en geometri, POINT eller LINESTRING i WGS84. */
function trafikPunkter_(geo) {
  var ut = [], sok = function (g) {
    if (!g) return;
    if (typeof g === 'object') { Object.keys(g).forEach(function (k) { if (!/sweref/i.test(k)) sok(g[k]); }); return; }
    var re = /(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, m;
    while ((m = re.exec(String(g)))) {
      // I Sverige är latituden alltid det större talet, oavsett i vilken ordning de står
      var a = Number(m[1]), b = Number(m[2]);
      ut.push({ lat: Math.max(a, b), lon: Math.min(a, b) });
    }
  };
  sok(geo);
  return ut;
}

/** Kortaste avståndet i km från någon av punkterna till sträckan a–b (samma läge två gånger = till den platsen). */
function trafikNarmast_(punkter, a, b) {
  var kx = 111.2 * Math.cos(a.lat * Math.PI / 180), bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * 111.2, l2 = bx * bx + by * by, min = Infinity;
  punkter.forEach(function (p) {
    var x = (p.lon - a.lon) * kx, y = (p.lat - a.lat) * 111.2, t = l2 ? Math.max(0, Math.min(1, (x * bx + y * by) / l2)) : 0;
    min = Math.min(min, Math.sqrt(Math.pow(x - t * bx, 2) + Math.pow(y - t * by, 2)));
  });
  return min;
}

/** Posten som den skickas till webbsidan: utan punkter, med avståndet från hemmet. */
function trafikUt_(x, km) {
  var ut = {};
  Object.keys(x).forEach(function (k) { if (k !== 'punkter') ut[k] = x[k]; });
  ut.km = Math.round(km);
  return ut;
}
/** Mest påverkan först (händelser 1–5, väglag 1–4), sedan närmast. */
function trafikOrdning_(a, b) { return (b.grad || b.kod || 0) - (a.grad || a.kod || 0) || a.km - b.km; }

function trafikText_(x) { return Array.isArray(x) ? x.map(trafikText_).filter(Boolean).join(', ') : nyheterText_(x == null ? '' : x); }

function trafikHandelser_(situationer) {
  var nu = Date.now(), ut = [];
  situationer.forEach(function (s) {
    if (s.Deleted) return;
    [].concat(s.Deviation || []).forEach(function (d) {
      var punkter = trafikPunkter_(d.Geometry), slut = d.ValidUntilFurtherNotice ? null : Date.parse(d.EndTime) || null;
      if (!punkter.length || d.Suspended || (slut && slut < nu)) return;
      ut.push({
        id: String(d.Id || s.Id || ''), typ: trafikText_(d.MessageType) || 'Trafikmeddelande',
        rubrik: trafikText_(d.Header) || trafikText_(d.MessageCode) || trafikText_(d.MessageType) || 'Trafikmeddelande',
        text: trafikText_(d.Message).slice(0, 300), plats: trafikText_(d.LocationDescriptor).slice(0, 200),
        vag: trafikText_(d.RoadNumber), grad: Number(d.SeverityCode) || 0, gradText: trafikText_(d.SeverityText),
        start: Date.parse(d.StartTime) || null, slut: slut, punkter: punkter
      });
    });
  });
  return ut;
}

function trafikVaglag_(rader) {
  var nu = Date.now();
  return rader.filter(function (r) { return !r.Deleted && !(Date.parse(r.EndTime) < nu); }).map(function (r) {
    return {
      id: String(r.Id || ''), vag: trafikText_(r.RoadNumber), plats: trafikText_(r.LocationText).slice(0, 200),
      kod: Number(r.ConditionCode) || 0, text: trafikText_(r.ConditionText), info: trafikText_(r.ConditionInfo), orsak: trafikText_(r.Cause),
      varning: trafikText_(r.Warning), punkter: trafikPunkter_(r.Geometry)
    };
  }).filter(function (r) { return r.punkter.length; });
}

// ===== Polisen.js =====
/**
 * Polisens händelser i kommunen (Niklas 2026-12-27, avdelningen Experiment). Bara läsning, ingen nyckel.
 *
 * Polisens regler: minst 10 s mellan anropen, högst 60 i timmen, appen ska ange vem den är i User-Agent, och svarar adressen 404
 * ska den inte frågas igen. Därför inga omförsök, svaret sparas en kvart, och efter 404 frågas de inte på sex timmar.
 *
 * Svar: { t, kommun, dagar, handelser: [{ id, typ, text, nar, t, lank }] }, senast publicerad först. nar är Polisens egen tidsangivelse.
 */
var POLISEN_KOMMUN_ = 'Norrtälje';
var POLISEN_DAGAR_ = 30;
var POLISEN_CACHE_ = ['polisen1'];

function apiPolisen_() {
  var cache = CacheService.getScriptCache();
  // Två enheter samtidigt: den andra väntar på den förstas svar i stället för att fråga själv
  for (var i = 0; i < 10 && !cache.get('polisen1') && cache.get('polisen:fragad'); i++) Utilities.sleep(1000);
  return senasteOk_('polisen1', 900, function () {
    if (cache.get('polisen:404')) throw sourceError_('Polisen', 'unavailable', 'har flyttat eller stängt sin tjänst (404)');
    cache.put('polisen:fragad', '1', 10);
    var svar;
    try {
      svar = fetchJson_('https://polisen.se/api/events?locationname=' + encodeURIComponent(POLISEN_KOMMUN_),
        { method: 'get', headers: { Accept: 'application/json', 'User-Agent': 'SaviddenHub/1.0' }, forsok: 1 }, 'Polisen');
    } catch (e) {
      if (/svarade 404/.test(e && e.message)) cache.put('polisen:404', '1', 21600);
      throw e;
    }
    if (!Array.isArray(svar)) throw sourceError_('Polisen', 'bad_response', 'svarade inte med en lista');
    var fran = Date.now() - POLISEN_DAGAR_ * 864e5;
    return {
      kommun: POLISEN_KOMMUN_, dagar: POLISEN_DAGAR_,
      handelser: svar.map(polisenPost_).filter(function (p) { return p && p.t >= fran; }).sort(function (a, b) { return b.t - a.t; }).slice(0, 40)
    };
  });
}

/** Namnet är "23 december 17.10, Trafikolycka, personskada, Norrtälje". null när orten är en annan: hela länets händelser följer också med. */
function polisenPost_(p) {
  var delar = String(p && p.name || '').split(', ');
  if (delar.length < 3 || delar[delar.length - 1].trim() !== POLISEN_KOMMUN_) return null;
  var m = /^(\d{4}-\d\d-\d\d) (\d{1,2}):(\d\d):(\d\d) ([+-]\d\d:\d\d)$/.exec(p.datetime || '');
  if (!m) return null;
  return {
    id: String(p.id), typ: String(p.type || delar[1]), text: String(p.summary || ''), nar: delar[0],
    t: Date.parse(m[1] + 'T' + ('0' + m[2]).slice(-2) + ':' + m[3] + ':' + m[4] + m[5]),
    lank: /^\/[^/]/.test(p.url || '') ? 'https://polisen.se' + p.url : null
  };
}

// ===== Pollen.js =====
/**
 * Pollenprognosen (Niklas 2026-12-27, avdelningen Experiment) från Palynologiska laboratoriet, Naturhistoriska riksmuseet. Bara läsning, ingen nyckel.
 * Villkor: källan ska anges, och prognosens text och värden får inte ändras (CC BY-ND 4.0). Texten skickas därför vidare orörd.
 * Närmaste mätstation räknas ut här med hemmets läge (Plats.js). Läget skickas inte till källan.
 *
 * Svar: { t, station, text, slut (säsongen är över), dagar: [{ d, pollen: [{ namn, niva, ord }] }] }, eller { saknarPlats }.
 * niva: 0 (inga halter) till 7 (mycket höga). ord är källans egen benämning.
 */
var POLLEN_API_ = 'https://api.pollenrapporten.se/v1/';
var POLLEN_CACHE_ = ['pollen1'];

function apiPollen_() {
  return senasteOk_('pollen1', 7200, function () {
    var hem = hemPlats_();
    if (!hem) return { saknarPlats: true };
    // Stationerna och namnen ändras nästan aldrig
    var l = cached_('pollen:listor', 21600, function () {
      return {
        stationer: pollenHamta_('regions').filter(function (r) { return r.latitude && r.longitude; }).map(function (r) { return { id: r.id, namn: r.name, lat: Number(r.latitude), lon: Number(r.longitude) }; }),
        sorter: pollenHamta_('pollen-types').map(function (p) { return [p.id, p.name]; }),
        nivaer: pollenHamta_('pollen-level-definitions').map(function (n) { return [n.level, n.name]; })
      };
    });
    if (!l.stationer.length) throw sourceError_('Pollenrapporten', 'no_data', 'har inga mätstationer');
    var bort = function (s) { var x = (s.lon - hem.lon) * Math.cos(hem.lat * Math.PI / 180), y = s.lat - hem.lat; return x * x + y * y; };
    var st = l.stationer.reduce(function (a, b) { return bort(b) < bort(a) ? b : a; });
    var prognos = pollenHamta_('forecasts?region_id=' + encodeURIComponent(st.id) + '&current=true')
      .sort(function (a, b) { return String(b.startDate).localeCompare(String(a.startDate)); })[0];
    if (!prognos) return { station: st.namn, text: '', slut: true, dagar: [] };
    var namn = {}, ord = {}, dagar = {};
    l.sorter.forEach(function (x) { namn[x[0]] = x[1]; });
    l.nivaer.forEach(function (x) { ord[x[0]] = x[1]; });
    (prognos.levelSeries || []).forEach(function (x) {
      var d = String(x.time).slice(0, 10);
      (dagar[d] = dagar[d] || []).push({ namn: namn[x.pollenId] || 'Okänd sort', niva: x.level, ord: ord[x.level] || String(x.level) });
    });
    return {
      station: st.namn, text: String(prognos.text || ''), slut: !!prognos.isEndOfSeason,
      dagar: Object.keys(dagar).sort().map(function (d) { return { d: d, pollen: dagar[d].sort(function (a, b) { return b.niva - a.niva; }) }; })
    };
  });
}

function pollenHamta_(vad) {
  var svar = fetchJson_(POLLEN_API_ + vad, { method: 'get', headers: { Accept: 'application/json' } }, 'Pollenrapporten');
  if (!svar || !Array.isArray(svar.items)) throw sourceError_('Pollenrapporten', 'bad_response', 'svarade inte med en lista');
  return svar.items;
}

// ===== Vader.js =====
/**
 * Vädret hemma till fliken Annat i Androidappen (Niklas 2026-12-27). Bara läsning, inga nycklar, alla inloggade.
 *
 * Åtgärden "varningar": SMHI:s vädervarningar som gäller hemmet. { t, varningar: [{ niva, namn, omrade, start, slut, texter: [[rubrik, text]] }] },
 * värst först. niva är YELLOW, ORANGE, RED eller MESSAGE. SMHI:s texter får inte ändras och källan ska alltid stå med. Hela listan hämtas och
 * jämförs med läget här, så läget skickas aldrig. Samma regler som i launchern (sync/Smhi.kt): områden till havs räknas inom 10 km.
 *
 * Åtgärden "vader": { t, kalla, timmar: [{ t, temp, kanns, regn, kod, vind, byar, ljust }], dagar: [{ d, kod, max, min, regn, byar }] }.
 * regn är mm under timmen (eller dagen) som börjar då, vind är m/s och kod är WMO:s väderkod. Prognosen kommer från Open-Meteo, samma som
 * launcherns väder. Deras gräns räknas per ip-adress och Apps Script delar adresser med andra, så när den är slut tas SMHI:s prognos i
 * stället. Läget skickas avrundat till en decimal, som i Solprognos.js.
 *
 * Saknas hemmets läge svarar båda { saknarPlats: true }.
 */
var VADER_CACHE_ = ['vader1', 'varningar1'];
var VARNING_URL_ = 'https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json';
var VARNING_HAV_ = ['WIND_SEA', 'ICE_ACCRETION', 'LOW_SEA_LEVEL', 'HIGH_SEALEVEL'], VARNING_HAV_KM_ = 10;
var VARNING_NIVA_ = ['MESSAGE', 'YELLOW', 'ORANGE', 'RED'];

/* ---------- Varningar ---------- */
function apiVarningar_() {
  return senasteOk_('varningar1', 600, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, varningar: [] };
    var svar = fetchJson_(VARNING_URL_, { method: 'get' }, 'SMHI');
    if (!Array.isArray(svar)) throw sourceError_('SMHI', 'bad_response', 'svarade inte med en lista');
    return { varningar: varningarFor_(svar, p, Date.now()) };
  });
}

function varningarFor_(lista, p, nu) {
  var ut = [];
  lista.forEach(function (w) {
    var kod = w.event && w.event.code || '', namn = w.event && w.event.sv || 'Varning';
    (w.warningAreas || []).forEach(function (a) {
      var slut = Date.parse(a.approximateEnd) || null, geo = a.area && (a.area.geometry || a.area);
      if (slut && slut < nu || !geo || !geo.coordinates) return;
      if (!omradeInne_(geo, p) && !(VARNING_HAV_.indexOf(kod) >= 0 && omradeKm_(geo.coordinates, p) <= VARNING_HAV_KM_)) return;
      ut.push({
        niva: a.warningLevel && a.warningLevel.code || 'MESSAGE', namn: a.eventDescription && a.eventDescription.sv || namn,
        omrade: a.areaName && a.areaName.sv || '', start: Date.parse(a.approximateStart) || null, slut: slut,
        texter: (a.descriptions || []).filter(function (x) { return x.text && x.text.sv; }).map(function (x) { return [x.title && x.title.sv || '', x.text.sv]; })
      });
    });
  });
  return ut.sort(function (a, b) { return VARNING_NIVA_.indexOf(b.niva) - VARNING_NIVA_.indexOf(a.niva) || (a.start || 0) - (b.start || 0); });
}

/** Ligger läget i området? Första ringen är ytterkant, övriga är hål. */
function omradeInne_(geo, p) {
  function iRing(ring) {
    var inne = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > p.lat) !== (b[1] > p.lat) && p.lon < (b[0] - a[0]) * (p.lat - a[1]) / (b[1] - a[1]) + a[0]) inne = !inne;
    }
    return inne;
  }
  function iPolygon(ringar) { return ringar.length > 0 && iRing(ringar[0]) && !ringar.slice(1).some(iRing); }
  return geo.type === 'Polygon' ? iPolygon(geo.coordinates) : geo.type === 'MultiPolygon' ? geo.coordinates.some(iPolygon) : false;
}

/** Kortaste avståndet i km till områdets kant, vilken form det än har. */
function omradeKm_(koord, p) {
  if (!koord.length) return Infinity;
  if (Array.isArray(koord[0][0])) return Math.min.apply(null, koord.map(function (k) { return omradeKm_(k, p); }));
  var kx = 111.3 * Math.cos(p.lat * Math.PI / 180), ky = 111.3, bast = Infinity;
  for (var i = 1; i < koord.length; i++) {
    var ax = (koord[i - 1][0] - p.lon) * kx, ay = (koord[i - 1][1] - p.lat) * ky, dx = (koord[i][0] - p.lon) * kx - ax, dy = (koord[i][1] - p.lat) * ky - ay;
    var l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    bast = Math.min(bast, Math.sqrt(Math.pow(ax + t * dx, 2) + Math.pow(ay + t * dy, 2)));
  }
  return bast;
}

/* ---------- Prognosen ---------- */
function apiVader_() {
  return senasteOk_('vader1', 1800, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, timmar: [], dagar: [] };
    var lat = p.lat.toFixed(1), lon = p.lon.toFixed(1), kalla = 'Open-Meteo', punkter;
    try {
      punkter = vaderOpenMeteo_(fetchJson_('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
        '&hourly=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&wind_speed_unit=ms&timeformat=unixtime' +
        '&timezone=Europe%2FStockholm&forecast_days=7', { method: 'get', forsok: 1 }, 'Open-Meteo'));
    } catch (e) {
      kalla = 'SMHI';
      punkter = vaderSmhi_(fetchJson_('https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/' + lon + '/lat/' + lat + '/data.json',
        { method: 'get' }, 'SMHI'));
    }
    var svar = vaderSvar_(punkter, p, Date.now());
    svar.kalla = kalla;
    return svar;
  });
}

function vaderTal_(x) { return typeof x === 'number' && Math.abs(x) < 999 ? x : null; }

/* Punkterna från källorna: { t, temp, kanns, fore, kod, vind, byar }, där fore är nederbörden sedan punkten innan. */
function vaderOpenMeteo_(svar) {
  var h = svar && svar.hourly;
  if (!h || !Array.isArray(h.time) || !Array.isArray(h.temperature_2m)) throw sourceError_('Open-Meteo', 'bad_response', 'svarade utan prognos');
  function tal(namn, i) { return vaderTal_((h[namn] || [])[i]); }
  return h.time.map(function (t, i) {
    return { t: t * 1000, temp: tal('temperature_2m', i), kanns: tal('apparent_temperature', i), fore: tal('precipitation', i) || 0,
      kod: tal('weather_code', i), vind: tal('wind_speed_10m', i), byar: tal('wind_gusts_10m', i) };
  });
}
function vaderSmhi_(svar) {
  if (!svar || !Array.isArray(svar.timeSeries)) throw sourceError_('SMHI', 'bad_response', 'svarade utan prognos');
  return svar.timeSeries.map(function (x) {
    var d = x.data || {};
    return { t: Date.parse(x.time), temp: vaderTal_(d.air_temperature), kanns: null, fore: vaderTal_(d.precipitation_amount_mean) || 0,
      kod: smhiKod_(d.symbol_code), vind: vaderTal_(d.wind_speed), byar: vaderTal_(d.wind_speed_of_gust) };
  });
}
/** SMHI:s vädersymbol (1 till 27) som WMO-kod. */
function smhiKod_(s) {
  return [3, 0, 1, 2, 2, 3, 3, 45, 80, 81, 82, 95, 66, 66, 66, 85, 86, 86, 61, 63, 65, 95, 66, 66, 66, 71, 73, 75][s] || (s === 1 ? 0 : 3);
}

function vaderSvar_(punkter, p, nu) {
  punkter = punkter.filter(function (x) { return x.t && x.temp !== null; }).sort(function (a, b) { return a.t - b.t; });
  if (punkter.length < 2) throw sourceError_('Prognosen', 'bad_response', 'var tom');
  var dagar = {}, ordning = [], timmar = [], H = 3600000;
  punkter.forEach(function (x, i) {
    var nasta = punkter[i + 1], regn = nasta ? nasta.fore : 0, dt = Utilities.formatDate(new Date(x.t), 'Europe/Stockholm', 'yyyy-MM-dd');
    if (!dagar[dt]) { dagar[dt] = { d: dt, max: -99, min: 99, regn: 0, byar: null, antal: 0, koder: {} }; ordning.push(dagar[dt]); }
    var d = dagar[dt];
    d.antal++; d.max = Math.max(d.max, x.temp); d.min = Math.min(d.min, x.temp); d.regn += regn;
    if (x.byar !== null) d.byar = Math.max(d.byar || 0, x.byar);
    if (x.kod !== null) d.koder[x.kod] = (d.koder[x.kod] || 0) + 1;
    if (nasta && nasta.t - x.t <= H && x.t > nu - H && timmar.length < 48) {
      timmar.push({ t: x.t, temp: roundTo_(x.temp, 1), kanns: x.kanns === null ? null : roundTo_(x.kanns, 1), regn: roundTo_(regn, 1), kod: x.kod,
        vind: x.vind === null ? null : Math.round(x.vind), byar: x.byar === null ? null : Math.round(x.byar), ljust: arLjust_(x.t, p) });
    }
  });
  var idag = Utilities.formatDate(new Date(nu), 'Europe/Stockholm', 'yyyy-MM-dd');
  return {
    timmar: timmar,
    // En sista dag med bara någon enstaka punkt säger inget om dygnet
    dagar: ordning.filter(function (d) { return d.d === idag || d.d > idag && d.antal > 2; }).slice(0, 7).map(function (d) {
      return { d: d.d, kod: dagensKod_(d.koder), max: Math.round(d.max), min: Math.round(d.min), regn: roundTo_(d.regn, 1), byar: d.byar === null ? null : Math.round(d.byar) };
    })
  };
}
/** Dagens väder: nederbörden om det finns någon, annars det som gäller längst. */
function dagensKod_(koder) {
  var alla = Object.keys(koder).map(Number), vata = alla.filter(function (k) { return k >= 51; });
  return (vata.length ? vata : alla).sort(function (a, b) { return koder[b] - koder[a] || b - a; })[0];
}
/** Är solen uppe? Räknas ut, eftersom bara en av källorna svarar på det. */
function arLjust_(ms, p) {
  var d = new Date(ms), dag = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000, r = Math.PI / 180;
  var lutning = -23.44 * Math.cos(2 * Math.PI / 365 * (dag + 10)) * r, vinkel = (d.getUTCHours() + d.getUTCMinutes() / 60 + p.lon / 15 - 12) * 15 * r;
  return Math.sin(p.lat * r) * Math.sin(lutning) + Math.cos(p.lat * r) * Math.cos(lutning) * Math.cos(vinkel) > -0.0145;
}

// ===== Firebase.js =====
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

// ===== Delat.js =====
/**
 * Sådant som familjens launchers delar med varandra (Niklas 2026-12-29): lapparna (Lappar.js), inköpslistan (Inkop.js), temat (Tema.js), var musiken går att styra (Musik.js), högtalarna (Hogtalare.js), Samtals inställningar (Samtalval.js)
 * Niklas missade samtal (Missade.js) och vilka nyheter Niklas och Jessi har läst, ett ämne var så att bara den egna personens enheter väcks (Nyheter.js).
 *
 * Varje ämne är en fil i Drive, data/delat/<ämne>.json, med ett nummer (v) som höjs vid varje ändring. Launchern (sync/Delat.kt) frågar
 * efter numren med action "delat" och hämtar innehållet bara när numret är nytt. Enheter som följer ett ämne väcks dessutom med en push
 * när någon annan ändrat något. Pushen bär bara ämnet och numret, aldrig innehållet.
 *
 * Push kräver att google-services.json (FIREBASE_APP, se Brand.js) har med launchern. Annars frågar enheterna själva, ungefär var 15:e minut.
 *
 * Script Property DELAT_ENHETER: { enhetens id: { a: [ämnen], f: push-adress, t: senast anmäld } }
 */
var DELAT_AMNEN_ = Object.freeze({ lappar: 'lappar', inkop: 'inkop', tema: 'lappar', musik: 'lappar', hogtalare: 'lappar', samtalval: 'lappar',
  lastNiklas: 'lappar', lastJessi: 'lappar', missadeNiklas: 'lappar', listorNiklas: 'lappar', favoriter: 'lappar' });   // ämne -> delen i MOBIL_DELAR_ som krävs
// listorNiklas: Niklas kontaktlistor i Samtal (Kontakter.js)
// favoriter: favoriterna i Smarta hem (Favoriter.js)
var DELAT_LAUNCHER_ = 'se.grutek.launcher', DELAT_MAX_ = 12, DELAT_GLOM_MS_ = 60 * 86400000;

/** Filens id ligger i cachen (partFile_ i Store.js), så att den inte letas upp på namn vid varje ändring. */
function delatFil_(amne) { return partFile_({ cacheKey: 'delat:' + amne, dir: 'delat', name: amne + '.json' }); }

/** Ämnets sparade objekt, { v: 0 } innan något finns. Går filen inte att läsa blir det ett fel, aldrig en tom lista. */
function delatLas_(amne) {
  var cache = CacheService.getScriptCache(), hit = cache.get('delat:' + amne);
  if (hit) return JSON.parse(hit);
  var fil = delatFil_(amne);
  if (!fil) return { v: 0 };
  var o = driveJson_(fil);
  delatCacha_(amne, JSON.stringify(o));
  return o;
}

function delatCacha_(amne, text) {
  var cache = CacheService.getScriptCache();
  // Taket är 100 kB och å, ä och ö tar två. Ryms det inte läses filen från Drive i stället.
  try { if (text.length < 90000) { cache.put('delat:' + amne, text, 21600); return; } } catch (e) { /* för stort */ }
  cache.remove('delat:' + amne);
}

/**
 * Läser, ändrar och sparar ett ämne under lås, och väcker sedan de andra enheterna som följer det. Svarar med det sparade objektet.
 * Svarar fn false blev inget annorlunda: då sparas och skickas inget (enheter skickar om en ändring när svaret kom bort).
 * enhet = den som ändrade, och som därför inte ska väckas. lugn = ändringen ger ingen notis: pushen får då vänta tills telefonen
 * ändå är vaken. (Google sänker annars prioriteten för en app som väcks ofta utan att visa något.)
 */
function delatAndra_(amne, enhet, fn, lugn) {
  var lock = LockService.getUserLock(), o;
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    o = delatLas_(amne);
    if (fn(o) === false) return o;
    o.v = (Number(o.v) || 0) + 1;
    var text = JSON.stringify(o), fil = delatFil_(amne);
    var cache = CacheService.getScriptCache();
    cache.remove('delat:' + amne);   // går skrivningen fel ska nästa läsning gå till Drive
    if (fil) fil.setContent(text); else cache.put('id:delat:' + amne, dataFolder_('delat').createFile(amne + '.json', text, 'application/json').getId(), ID_TTL_);
    delatCacha_(amne, text);
  } finally { lock.releaseLock(); }
  delatVack_(amne, enhet, o.v, lugn);
  return o;
}

function delatEnheter_() { return hjalpLas_('DELAT_ENHETER', {}); }

/** Väcker de andra enheterna. Får aldrig stoppa ändringen, som redan är sparad. */
function delatVack_(amne, enhet, v, lugn) {
  try {
    var alla = delatEnheter_(), ut = Object.keys(alla).filter(function (id) { return id !== enhet && alla[id].f && alla[id].a.indexOf(amne) >= 0; })
      .map(function (id) { return { tel: id, lugn: !!lugn, data: { typ: 'delat', amne: amne, v: v } }; });
    if (ut.length) brandSkicka_(ut, alla);
  } catch (e) { console.error('Delat: ' + e.message); }
}

/** Enhetens id: det hubben själv vet för en enhet med egen nyckel, annars det enheten uppger (samma id som i Mobilkontroll). */
function delatEnhetId_(params, enhet) {
  var id = enhet ? enhet.id : String(params && params.enhet || '');
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw httpError_(400, 'Ogiltig enhet');
  return id;
}

/**
 * Action "delat". params: { enhet, amnen: ['lappar'], f: push-adress, k: vilka push-värden enheten har }.
 * Svarar med ämnenas nummer { v: { lappar: 3 } } och push-värdena när enheten inte redan har dem. Tom lista = enheten följer inget längre.
 */
function feedDelat_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), f = String(params.f || ''), delar = enhet && enhet.delar, v = {};
  var amnen = Object.keys(DELAT_AMNEN_).filter(function (a) {
    return Array.isArray(params.amnen) && params.amnen.indexOf(a) >= 0 && (!delar || delar.indexOf(DELAT_AMNEN_[a]) >= 0);
  });
  if (!/^[\w:.-]{60,400}$/.test(f)) f = '';
  var har = delatEnheter_()[id];
  if (amnen.length ? !har || har.f !== f || har.a.join() !== amnen.join() || Date.now() - har.t > 86400000 : har) {
    hjalpAndra_('DELAT_ENHETER', {}, function (alla) {
      Object.keys(alla).forEach(function (k) { if (k === id || f && alla[k].f === f || Date.now() - alla[k].t > DELAT_GLOM_MS_) delete alla[k]; });
      if (!amnen.length) return;
      if (Object.keys(alla).length >= DELAT_MAX_) throw httpError_(429, 'För många enheter');
      alla[id] = { a: amnen, f: f, t: Date.now() };
    });
  }
  amnen.forEach(function (a) { v[a] = Number(delatLas_(a).v) || 0; });
  var ut = { v: v }, push = amnen.length ? delatPush_() : null;
  if (push && push.k !== params.k) ut.push = push;
  return ut;
}

/** Värdena launchern behöver för att kunna ta emot push, eller null när Firebase inte är inställt för den. */
function delatPush_() {
  try { return prop_('FIREBASE_NYCKEL') ? fbPush_(null, DELAT_LAUNCHER_) : null; } catch (e) { return null; }
}

// ===== Missade.js =====
/**
 * Niklas missade samtal i launcherns Dagen, från telefonen till Niklas konto på plattan (Niklas 2027-01-01: "ja skicka det dit").
 * Det som svepts bort på den ena enheten släcks på den andra.
 *
 * Telefonen skickar namn, kategori och tid, ALDRIG numret. Allt som ser ut som ett nummer tas bort även här. Samtalen slängs så fort de
 * är sedda, och annars efter sju dagar. data/delat/missadeNiklas.json: { v, sett: ms, lista: [{ id, tid, antal, namn, slag }] }.
 * sett = alla samtal till och med den tiden är sedda.
 */
var MISSADE_AMNE_ = 'missadeNiklas', MISSADE_MAX_ = 20, MISSADE_MS_ = 7 * 86400000;

function missadeRad_(r) {
  r = r && typeof r === 'object' ? r : {};
  var id = Number(r.id), tid = Number(r.tid), antal = Number(r.antal);
  if (!(id >= 0 && id % 1 === 0 && tid > 0 && tid % 1 === 0)) return null;
  var namn = typeof r.namn === 'string' ? r.namn.trim().slice(0, 80) : '';
  if (!namn || namn.replace(/\D/g, '').length >= 5) namn = null;
  return { id: id, tid: tid, antal: antal >= 1 && antal <= 999 ? Math.floor(antal) : 1, namn: namn, slag: String(r.slag || '').replace(/\d/g, '').slice(0, 30) || 'Okänt nummer' };
}

function missadeKvar_(lista, sett) {
  var fran = Math.max(sett, Date.now() - MISSADE_MS_);
  return (lista || []).filter(function (r) { return r.tid > fran; });
}

/**
 * Action "missade" från launchern. params: { enhet, sett: ms, lista: [...] }. Utan sett och lista läses det bara. lista ersätter den förra.
 * Tiden går aldrig bakåt, så det gör inget om ett gammalt anrop kommer fram sent eller två gånger.
 */
function feedMissade_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  // En annan persons telefon med Samtal: hennes samtal ska inte hit, och det hon sett ska inte släcka Niklas (2027-01-02).
  if ((params.sett || params.lista) && niklasEnhet_(delatEnhetId_(params, enhet)) === false) return { v: Number(delatLas_(MISSADE_AMNE_).v) || 0, sett: 0, lista: [] };
  var sett = Number(params.sett) || 0, ny = Array.isArray(params.lista) ? params.lista.slice(0, MISSADE_MAX_).map(missadeRad_).filter(Boolean) : null, o;
  // En tid långt fram skulle dölja alla kommande samtal.
  if (sett < 0 || sett % 1 || sett > Date.now() + 600000) throw httpError_(400, 'Ogiltig tid');
  if (!sett && !ny) o = delatLas_(MISSADE_AMNE_);
  else o = delatAndra_(MISSADE_AMNE_, delatEnhetId_(params, enhet), function (o) {
    var fore = JSON.stringify([Number(o.sett) || 0, o.lista || []]);
    var tid = Math.max(Number(o.sett) || 0, sett), lista = missadeKvar_(ny || o.lista, tid);
    if (JSON.stringify([tid, lista]) === fore) return false;
    o.sett = tid; o.lista = lista;
  }, true);
  return { v: Number(o.v) || 0, sett: Number(o.sett) || 0, lista: missadeKvar_(o.lista, Number(o.sett) || 0) };
}

// ===== Lappar.js =====
/**
 * Lappar till varandra (Niklas 2026-12-29): Niklas och Jessi skriver post-it-lappar i GK Launcher, som en lapp på kylskåpet.
 * Alla enheter med delen "lappar" ser alla lappar. Läst sätts av den lappen är till, och vem som helst av dem kan slänga en lapp.
 * En läst lapp ligger kvar i launcherns arkiv (Niklas 2026-12-29), de LAPP_ARKIV_ senast lästa sparas.
 * Texterna finns bara i data/delat/lappar.json i Drive (Delat.js). De loggas aldrig och går aldrig med i en push.
 *
 * Ett svar läggs på samma lapp (Niklas 2026-12-29). Lappen är då oläst för den andra igen, även om den låg i arkivet.
 *
 * { v, lappar: [{ id, fran, text, farg, t: skriven, last: tiden den lästes eller null, svar: [{ id, fran, text, t }] }] }, senast skrivet först.
 * svar saknas tills någon svarat.
 */
var LAPP_VEM_ = ['niklas', 'jessi'], LAPP_MAX_ = 40, LAPP_ARKIV_ = 150, LAPP_TEXT_ = 240, LAPP_FARGER_ = 8, LAPP_SVAR_ = 30;

/** Action "lappar" från launchern. params: { enhet, gor: 'las' | 'skriv' | 'svara' | 'last' | 'bort', ... }. Svarar alltid med alla lappar. */
function feedLappar_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var ut = lapparGor_(params, String(params.gor || 'las') === 'las' ? '' : delatEnhetId_(params, enhet));
  // En launcher som inte kan svar (före bygge 345, skickar inte svar: 1) får det senaste svaret som lappens text, så att det ändå syns.
  if (!params.svar) ut.lappar = ut.lappar.map(function (l) {
    var s = l.svar && l.svar[l.svar.length - 1];
    return s ? { id: l.id, fran: s.fran, text: s.text, farg: l.farg, t: s.t, last: l.last } : l;
  });
  return ut;
}

/**
 * Action "hubbLappar": kortet på hubbens Översikt (web/lappar.js). Eget namn, så att en backend som är äldre än sidan svarar 400 och inte
 * launcherns 401 "Fel nyckel", som loggar ut webben. Vem som skriver kommer ur inloggningen, aldrig ur anropet. Är man varken Niklas eller
 * Jessi blir jag null och inga lappar följer med. v = numret webben redan har. Alla launchrar väcks, ingen av dem gjorde ändringen.
 */
function apiHubbLappar_(params, session) {
  var jag = lappVem_(session), gor = String(params.gor || 'las');
  if (!jag) return { v: 0, jag: null, lappar: [] };
  if (gor === 'las' && Number(params.v) === (Number(delatLas_('lappar').v) || 0)) return { notModified: true };
  var ut = lapparGor_({ gor: gor, id: params.id, sid: params.sid, ids: params.ids, antal: params.antal, text: params.text, farg: params.farg, fran: jag }, '');
  ut.jag = jag;
  return ut;
}
/** Ägaren är Niklas. Jessi känns igen på användarnamnet. */
function lappVem_(session) {
  if (session.user === hubOwner_()) return 'niklas';
  return /^jess/.test(String(session.user || '')) ? 'jessi' : null;
}

/** id = enheten som gör ändringen, tomt från hubbens sida. */
function lapparGor_(params, id) {
  var gor = String(params.gor || 'las'), nu = Date.now(), fn;
  if (gor === 'las') return lapparUt_(delatLas_('lappar'));
  if (gor === 'skriv') {
    var lapp = { id: lappId_(params.id), fran: lappFran_(params.fran), text: lappText_(params.text), farg: Math.floor(Number(params.farg)) || 0, t: nu, last: null };
    if (lapp.farg < 0 || lapp.farg >= LAPP_FARGER_) lapp.farg = 0;
    fn = function (l) {
      if (l.some(function (x) { return x.id === lapp.id; })) return false;   // samma lapp skickad en gång till
      // En oläst försvinner aldrig av sig själv.
      if (l.filter(function (x) { return !x.last; }).length >= LAPP_MAX_) throw httpError_(400, 'Det finns för många olästa lappar. Släng någon först.');
      l.unshift(lapp);
    };
  } else if (gor === 'svara') {
    var till = lappId_(params.id), svar = { id: lappId_(params.sid), fran: lappFran_(params.fran), text: lappText_(params.text), t: nu };
    fn = function (l) {
      var x = l.filter(function (y) { return y.id === till; })[0];
      if (!x) throw httpError_(400, 'Lappen är slängd, så svaret kom inte fram');
      x.svar = x.svar || [];
      if (x.svar.some(function (y) { return y.id === svar.id; })) return false;   // samma svar skickat en gång till
      if (x.svar.length >= LAPP_SVAR_) throw httpError_(400, 'Lappen är full. Skriv en ny');
      x.svar.push(svar); x.last = null;
      l.splice(l.indexOf(x), 1); l.unshift(x);
    };
  } else if (gor === 'last') {
    // antal = så många svar läsaren hade sett. Har det kommit ett till sedan dess är lappen fortfarande oläst.
    var antal = params.antal == null ? Infinity : Number(params.antal);
    var ids = (Array.isArray(params.ids) ? params.ids : []).map(String);
    fn = function (l) {
      var nya = l.filter(function (x) { return !x.last && ids.indexOf(x.id) >= 0 && !((x.svar || []).length > antal); });
      nya.forEach(function (x) { x.last = nu; });
      // Fullt arkiv: de som lästes för längst sedan ger plats.
      l.filter(function (x) { return x.last; }).sort(function (a, b) { return b.last - a.last; }).slice(LAPP_ARKIV_)
        .forEach(function (x) { l.splice(l.indexOf(x), 1); });
      return nya.length > 0;
    };
  } else if (gor === 'bort') {
    var bort = lappId_(params.id);
    fn = function (l) {
      for (var i = l.length - 1; i >= 0; i--) if (l[i].id === bort) { l.splice(i, 1); return true; }
      return false;
    };
  } else throw httpError_(400, 'Okänd åtgärd');
  return lapparUt_(delatAndra_('lappar', id, function (o) { return fn(o.lappar = o.lappar || []); }, gor !== 'skriv' && gor !== 'svara'));
}

function lappText_(v) {
  var text = String(v || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw httpError_(400, 'Lappen är tom');
  if (text.length > LAPP_TEXT_) throw httpError_(400, 'Lappen är för lång');
  return text;
}
function lappFran_(v) {
  if (LAPP_VEM_.indexOf(String(v || '')) < 0) throw httpError_(400, 'Vem skrev lappen?');
  return String(v);
}
function lappId_(v) {
  var id = String(v || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig lapp');
  return id;
}
function lapparUt_(o) { return { v: Number(o.v) || 0, lappar: o.lappar || [] }; }

// ===== Tema.js =====
/**
 * Temat följer kontot (Niklas 2026-12-30): byter man tema på en enhet byter man på alla sina, launchern, hubben och Savidden-appen.
 * Niklas och Jessi har varsitt val och ser aldrig varandras. Bara teman som finns överallt kan delas. Enheterna byter ingenting
 * förrän någon har valt ett tema själv, och varje enhet kan ställas utanför (det valet ligger på enheten).
 *
 * data/delat/tema.json: { v, niklas: { t: temat, n: nummer som höjs när personens tema byts }, f: de fem färgerna i Dynamisk 2.0+, om de är
 * ändrade någon gång }, jessi: samma }. En kopia ligger i Script
 * Property TEMA_VAL, så att "me" och "sync" kan tala om temat utan att röra Drive.
 */
var TEMA_DELADE_ = Object.freeze(['grafit', 'skiffer', 'jessi', 'jessi2', 'dyn2']);

/** Personens val: { vem, t, n }, n = 0 innan något valts. null för den som varken är Niklas eller Jessi. */
function temaUt_(o, vem) {
  if (!vem) return null;
  var val = o && o[vem];
  var ut = { vem: vem, t: val ? val.t : null, n: val ? Number(val.n) || 0 : 0 };
  if (val && val.f) ut.f = val.f;
  return ut;
}
/** Fem färger "#RRGGBB", annars null. */
function temaFarger_(f) {
  return Array.isArray(f) && f.length === 5 && f.every(function (x) { return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x); })
    ? f.map(function (x) { return x.toUpperCase(); }) : null;
}
/** Till "me" och "sync". */
function temaFor_(session) { return temaUt_(hjalpLas_('TEMA_VAL', {}), lappVem_(session)); }

function temaSatt_(vem, tema, enhet, farger) {
  if (TEMA_DELADE_.indexOf(tema) < 0) throw httpError_(400, 'Temat finns inte på alla enheter');
  return delatAndra_('tema', enhet, function (o) {
    var f = tema === 'dyn2' ? temaFarger_(farger) : null, har = o[vem] && o[vem].f || null;
    if (o[vem] && o[vem].t === tema && (!f || String(f) === String(har))) return false;
    o[vem] = { t: tema, n: (o[vem] ? Number(o[vem].n) || 0 : 0) + 1 };
    if (f || har) o[vem].f = f || har;   // färgerna finns kvar när man byter till ett annat tema
    PropertiesService.getScriptProperties().setProperty('TEMA_VAL', JSON.stringify({ niklas: o.niklas, jessi: o.jessi }));
  }, true);
}

/** Action "tema" från launchern. params: { enhet, vem: 'niklas' | 'jessi', gor: 'las' | 'satt', tema, farger }. Svarar med ämnets nummer och personens val. */
function feedTema_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), gor = String(params.gor || 'las'), o;
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (gor === 'las') o = delatLas_('tema');
  else if (gor === 'satt') o = temaSatt_(vem, String(params.tema || ''), delatEnhetId_(params, enhet), params.farger);
  else throw httpError_(400, 'Okänd åtgärd');
  return { v: Number(o.v) || 0, val: temaUt_(o, vem) };
}

/** Action "hubbTema" från hubben och Savidden-appen. Vem det gäller kommer ur inloggningen, aldrig ur anropet. */
function apiHubbTema_(params, session) {
  var vem = lappVem_(session);
  if (!vem || String(params.gor || 'las') !== 'satt') return temaFor_(session);
  return temaUt_(temaSatt_(vem, String(params.tema || ''), '', params.farger), vem);
}

// ===== Musik.js =====
/**
 * Styra musiken på plattan från telefonen (Niklas 2026-12-31): här hittar familjens launchers varandra, action "musik".
 *
 * Styrningen går aldrig genom hubben. Telefonen pratar direkt med plattan över wifi hemma (launcherns sync/MusikHem.kt). Hubben talar bara om
 * plattans adress på det egna nätet och nyckeln som båda krypterar med. Vad som spelas skickas aldrig hit.
 *
 * data/delat/musik.json: { v, enheter: { enhetens id: { n: namn, a: adress på hemmets nät, p: port, k: nyckel, t: senast ändrad } } }
 */
var MUSIK_MAX_ = 6, MUSIK_GLOM_MS_ = 180 * 86400000;

/**
 * params: { enhet, gor: 'las' | 'satt' | 'bort', namn, adress, port, nyckel }. satt = enheten går att styra och finns på adressen.
 * Svarar med ämnets nummer och de andra enheterna som går att styra: { v, enheter: [{ id, namn, adress, port, nyckel }] }.
 */
function feedMusik_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), gor = String(params.gor || 'las'), o;
  if (gor === 'las') o = delatLas_('musik');
  else if (gor === 'satt') {
    var ny = { n: musikNamn_(params.namn), a: String(params.adress || ''), p: Number(params.port), k: String(params.nyckel || '') };
    // Bara adresser på ett eget nät, så att ingen telefon kan luras att ansluta ut på internet
    if (!/^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(ny.a)) throw httpError_(400, 'Ogiltig adress');
    if (!(ny.p >= 1024 && ny.p <= 65535 && ny.p % 1 === 0)) throw httpError_(400, 'Ogiltig port');
    if (!/^[0-9a-f]{64}$/.test(ny.k)) throw httpError_(400, 'Ogiltig nyckel');
    o = delatAndra_('musik', id, function (d) {
      var e = d.enheter = d.enheter || {}, har = e[id];
      if (har && har.n === ny.n && har.a === ny.a && har.p === ny.p && har.k === ny.k) return false;
      Object.keys(e).forEach(function (x) { if (Date.now() - e[x].t > MUSIK_GLOM_MS_) delete e[x]; });
      if (!e[id] && Object.keys(e).length >= MUSIK_MAX_) throw httpError_(400, 'För många enheter');
      ny.t = Date.now();
      e[id] = ny;
    }, true);
  } else if (gor === 'bort') {
    o = delatAndra_('musik', id, function (d) {
      if (!d.enheter || !d.enheter[id]) return false;
      delete d.enheter[id];
    }, true);
  } else throw httpError_(400, 'Okänd åtgärd');
  var alla = o.enheter || {};
  return { v: Number(o.v) || 0, enheter: Object.keys(alla).filter(function (x) { return x !== id; }).map(function (x) {
    return { id: x, namn: alla[x].n, adress: alla[x].a, port: alla[x].p, nyckel: alla[x].k };
  }) };
}

function musikNamn_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, 40) || 'Plattan';
}

// ===== Hogtalare.js =====
/**
 * Google Home-högtalarna i Smarta hem (Niklas 2027-01-01): action "hogtalare".
 *
 * Hubben når inte hemnätet. Plattan gör det: den läser av högtalarna med Google Cast (launcherns sync/Hogtalare.kt) och lämnar läget här.
 * När någon tittar på kortet, eller ändrar något, höjs ämnets nummer i Delat.js så att plattan väcks. Ingen tittar = inget händer.
 * Adresserna på hemnätet skickas aldrig hit, bara namn, volym och vad som spelas.
 *
 * data/delat/hogtalare.json: { v, kom: [{ nr, id, g, v, t }] }. Läget ligger bara i cachen: { t, enheter: [...] }.
 */
var HOGT_LAGE_ = 'hogtalare:lage', HOGT_VACKT_ = 'hogtalare:vackt';
var HOGT_KOM_MS_ = 60000;      // ett kommando som plattan inte hämtat i tid gäller inte längre, så att ljudet aldrig ändras långt efteråt
var HOGT_FARSK_MS_ = 40000, HOGT_MAX_ = 20;

function hogtLage_() {
  var hit = CacheService.getScriptCache().get(HOGT_LAGE_);
  return hit ? JSON.parse(hit) : null;
}

function hogtText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, max); }

/** Webben. params: { gor: 'las' } eller { gor: 'styr', id, g: 'volym' | 'tyst' | 'paus' | 'spela', v }. Alla inloggade ser, bara ägaren styr. */
function apiHogtalare_(params, session) {
  if (params.gor !== 'styr') return hogtSe_();
  requireOwner_(session);
  return hogtStyr_(params);
}

/** Ett kommando till plattan. Den som anropar har redan kontrollerat att det är ägaren. */
function hogtStyr_(params) {
  var lage = hogtLage_(), cache = CacheService.getScriptCache(), nu = Date.now(), nr, g = String(params.g || ''), v = params.v, id = String(params.id || '');
  if (!lage || !lage.enheter.some(function (e) { return e.id === id; })) throw httpError_(404, 'Högtalaren syns inte just nu');
  if (g === 'volym') { v = Number(v); if (!(v >= 0 && v <= 100)) throw httpError_(400, 'Ogiltig volym'); v = Math.round(v); }
  else if (g === 'tyst') v = v === true;
  else if (g === 'paus' || g === 'spela') v = true;
  else throw httpError_(400, 'Okänd åtgärd');
  delatAndra_('hogtalare', '', function (d) {
    nr = (Number(d.v) || 0) + 1;
    // Bara det senaste av varje sort gäller, så att tre drag i följd blir en ändring
    d.kom = hogtKom_(d).filter(function (k) { return k.id !== id || hogtSort_(k.g) !== hogtSort_(g); }).concat({ nr: nr, id: id, g: g, v: v, t: nu }).slice(-HOGT_MAX_);
  });
  cache.put(HOGT_VACKT_, String(nu), 60);
  return { nr: nr };
}

/** Läget, och plattan väcks om det är gammalt. */
function hogtSe_() {
  var lage = hogtLage_(), cache = CacheService.getScriptCache(), nu = Date.now();
  if ((!lage || nu - lage.t > HOGT_FARSK_MS_) && !cache.get(HOGT_VACKT_)) {
    cache.put(HOGT_VACKT_, String(nu), 25);
    // lugn: ingen brådska, och Google sänker prioriteten för appar som väcks ofta utan att visa något
    delatAndra_('hogtalare', '', function (d) { d.kom = hogtKom_(d); }, true);
  }
  var alla = delatEnheter_();
  return {
    t: lage ? lage.t : 0, nr: lage ? lage.nr : 0, enheter: lage ? lage.enheter : [],
    platta: Object.keys(alla).some(function (x) { return alla[x].a.indexOf('hogtalare') >= 0; })
  };
}

function hogtSort_(g) { return g === 'spela' ? 'paus' : g; }
function hogtKom_(d) { return (d.kom || []).filter(function (k) { return Date.now() - k.t < HOGT_KOM_MS_; }); }

/**
 * Launchern. gor 'las': kommandona som väntar, { v, kom }. gor 'lage': { enheter, nr } efter avläsningen. Höjer aldrig numret:
 * plattans båda konton följer ämnet och skulle annars väcka varandra i all oändlighet.
 */
function feedHogtalare_(params) {
  params = params && typeof params === 'object' ? params : {};
  var d = delatLas_('hogtalare');
  if (params.gor === 'lage') {
    if (!Array.isArray(params.enheter)) throw httpError_(400, 'enheter saknas');
    var gammalt = hogtLage_(), lista = params.enheter.slice(0, HOGT_MAX_).map(function (e) {
      e = e && typeof e === 'object' ? e : {};
      return {
        id: hogtText_(e.id, 64), namn: hogtText_(e.namn, 60) || 'Högtalare', modell: hogtText_(e.modell, 60), grupp: e.grupp === true, uppe: e.uppe === true,
        volym: Math.max(0, Math.min(100, Math.round(Number(e.volym) || 0))), tyst: e.tyst === true,
        lage: ['spelar', 'paus'].indexOf(e.lage) >= 0 ? e.lage : '', app: hogtText_(e.app, 60), titel: hogtText_(e.titel, 120), artist: hogtText_(e.artist, 120), styrbar: e.styrbar === true
      };
    }).filter(function (e) { return /^[\w-]{8,64}$/.test(e.id); });
    // Det andra kontot på plattan kan ha läst av ett nyare kommando redan
    var nr = Number(params.nr) || 0;
    if (!gammalt || nr >= gammalt.nr) CacheService.getScriptCache().put(HOGT_LAGE_, JSON.stringify({ t: Date.now(), nr: nr, enheter: lista }), 21600);
  }
  return { v: Number(d.v) || 0, kom: hogtKom_(d).map(function (k) { return { nr: k.nr, id: k.id, g: k.g, v: k.v }; }) };
}

// ===== Inkop.js =====
/**
 * Gemensam inköpslista (Niklas 2026-12-29): widgeten Inköpslista i GK Launcher på telefonerna och plattan, action "inkop".
 * Hubbens sida Inköpslista och knapparna i recepten (web/inkop.js) går samma väg med inloggningen i stället för enhetens nyckel.
 * Alla enheter där delen är vald i Mobilkontroll delar samma lista. Den sparas och skickas runt av Delat.js (data/delat/inkop.json).
 *
 * Enheten skickar vilken version den har (v) och sina ändringar i den ordning de gjordes (andra). Är inget nytt blir svaret bara
 * { notModified: true }, så att den kan fråga ofta. Ändringarna tål att skickas igen: enheten gör det när svaret kom bort på vägen.
 *   { gor: 'ny', id, t }     lägg till. Ett id som redan funnits läggs aldrig till igen. r: 1 = ur ett recept ("2 dl grädde"),
 *                            då räknas den inte till det som köps ofta.
 *   { gor: 'klar', id }      bocka av
 *   { gor: 'angra', id }     tillbaka i listan
 *   { gor: 'bort', id }      ta bort utan att räkna den som köpt, även en som redan är avbockad
 *   Ordningen i butiken har egna ändringar, se InkopOrdning.js.
 *   { gor: 'glom', t }       ta bort ur förslagen (felskrivet), tills den skrivs eller köps igen
 *
 * inkop.json: { v, poster: [{ id, t, s: tillagd, k: avbockad eller 0, b: borttagen, r: ur ett recept }], vanor: [[namn, antal, senast]],
 * skrivet: [namn] }. skrivet = allt som skrivits in, senast först, till förslagen medan man skriver på hubbens sida.
 * Avbockade och borttagna ligger kvar i två veckor, så att en enhet som varit utan nät inte väcker dem igen.
 */
var INKOP_MAX_ = 300, INKOP_VANOR_ = 80, INKOP_SKRIVET_ = 300, INKOP_KVAR_MS_ = 14 * 86400000;

/** Ett nytt objekt saknar listorna. Listor från före skrivet får med det som finns i dem. */
function inkopHel_(d) {
  d.poster = d.poster || []; d.vanor = d.vanor || [];
  if (!d.skrivet) {
    d.skrivet = [];
    d.vanor.map(function (v) { return v[0]; }).concat(d.poster.filter(function (p) { return !p.r; }).map(function (p) { return p.t; }))
      .forEach(function (t) { inkopSkrivet_(d, t); });
  }
  return d;
}
function inkopUtan_(l, t) { t = t.toLowerCase(); return l.filter(function (x) { return x.toLowerCase() !== t; }); }
function inkopSkrivet_(d, t) { d.skrivet = [t].concat(inkopUtan_(d.skrivet, t)).slice(0, INKOP_SKRIVET_); }

function inkopText_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 80);
}

/** Gör ändringarna i d. Svarar om något blev annorlunda. */
function inkopAndra_(d, andra, nu) {
  var per = {}, nytt = false;
  d.poster.forEach(function (p) { per['#' + p.id] = p; });
  andra.forEach(function (a) {
    var id = String(a && a.id || ''), p = per['#' + id];
    if (a && a.gor === 'glom') {
      var bort = inkopText_(a.t), fore = d.vanor.length + d.skrivet.length;
      d.vanor = d.vanor.filter(function (v) { return v[0].toLowerCase() !== bort.toLowerCase(); });
      d.skrivet = inkopUtan_(d.skrivet, bort);
      if (d.vanor.length + d.skrivet.length !== fore) nytt = true;
      return;
    }
    var ordning = inkopOrdna_(d, a);
    if (ordning !== null) { nytt = nytt || ordning; return; }
    if (!/^[\w-]{8,40}$/.test(id)) return;
    if (a.gor === 'ny') {
      var t = inkopText_(a.t);
      // Full lista: posten hoppas över i stället för att stoppa resten av enhetens ändringar.
      if (p || !t || d.poster.filter(function (x) { return !x.k && !x.b; }).length >= INKOP_MAX_) return;
      p = per['#' + id] = { id: id, t: t, s: nu, k: 0 };
      if (a.r) p.r = 1; else inkopSkrivet_(d, t);
      d.poster.push(p);
    } else if (a.gor === 'klar' && p && !p.k && !p.b) {
      p.k = nu;
      if (!p.r) inkopVana_(d, p.t, 1, nu);
    } else if (a.gor === 'angra' && p && (p.k || p.b)) {
      if (p.k && !p.r) inkopVana_(d, p.t, -1, nu);
      p.k = 0; delete p.b;
    } else if (a.gor === 'bort' && p && !p.b) {
      if (p.k && !p.r) inkopVana_(d, p.t, -1, nu);
      p.k = 0; p.b = nu;
    } else return;
    nytt = true;
  });
  if (nytt) d.poster = d.poster.filter(function (p) { return !(p.k || p.b) || nu - Math.max(p.k || 0, p.b || 0) < INKOP_KVAR_MS_; });
  return nytt;
}

/** Hur ofta något köps, till förslagen. Stor eller liten bokstav spelar ingen roll. */
function inkopVana_(d, t, steg, nu) {
  var k = t.toLowerCase(), rad = d.vanor.filter(function (v) { return v[0].toLowerCase() === k; })[0];
  if (!rad && steg > 0) d.vanor.push(rad = [t, 0, nu]);
  if (!rad) return;
  rad[1] += steg; rad[2] = nu;
  d.vanor = d.vanor.filter(function (v) { return v[1] > 0; }).sort(function (a, b) { return b[1] - a[1] || b[2] - a[2]; }).slice(0, INKOP_VANOR_);
}

/** Det enheten får: listan i butikens ordning (InkopOrdning.js), det som bockats av senaste dygnet (för Ångra) och det som köps oftast. */
function inkopSvar_(d, nu) {
  var ordnad = inkopSorterad_(d, d.poster.filter(function (p) { return !p.k && !p.b; }));
  return {
    v: d.v,
    lista: ordnad.lista, avd: ordnad.avd, butiker: ordnad.butiker, butik: ordnad.butik,
    klara: d.poster.filter(function (p) { return p.k && !p.b && nu - p.k < 86400000; }).sort(function (a, b) { return b.k - a.k; }).slice(0, 20)
      .map(function (p) { return { id: p.id, t: p.t }; }),
    vanliga: d.vanor.slice(0, 40).map(function (v) { return v[0]; }),
    tidigare: d.skrivet
  };
}

/** enhet: id för den som frågar, så att bara de andra väcks. En ändring ger ingen notis, så pushen är lugn. */
function feedInkop_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var andra = Array.isArray(params.andra) ? params.andra.slice(0, 100) : [], nu = Date.now();
  var d = inkopHel_(andra.length ? delatAndra_('inkop', enhet, function (o) { return inkopAndra_(inkopHel_(o), andra, nu); }, true) : delatLas_('inkop'));
  return Number(params.v) === d.v && d.v ? { notModified: true, v: d.v } : inkopSvar_(d, nu);
}

// ===== Dagar.js =====
/**
 * Födelsedagar och egna högtidsdagar till utskrifterna på sidan Jessis grejer (Niklas 2026-12-29, web/jessi.js).
 * Repot är öppet: namn och datum får bara ligga i data/delat/dagar.json i Drive (Delat.js), aldrig i koden, i loggen eller i ett felmeddelande.
 *
 * { v, dagar: [{ id, namn, man, d, ar: födelseår eller första året, eller null, motiv: bara högtidsdagar, av: den som lade in den, egen: true = delas inte }] }
 * En egen dag lämnar aldrig hubben till någon annan än av (Niklas 2026-12-29). Dagar utan av är från tiden före delningen: de är delade, och den som
 * slutar dela en sådan tar över den. En egen dag som är någon annans behandlas som om den inte finns.
 */
var DAGAR_MAX_ = 60, DAGAR_MOTIV_ = ['hjarta', 'ringar', 'stjarnor', 'ljus'];   // samma som MOTIV i web/bujo.js

/** Action "hubbDagar", alla inloggade. params: { gor: 'las' | 'ny' | 'dela' | 'bort', id, namn, man, d, ar, motiv, dela }. Svarar alltid med de dagar den inloggade får se. */
function apiHubbDagar_(params, session) {
  var gor = String(params.gor || 'las'), vem = String(session.user || ''), fn;
  if (!vem) throw httpError_(401, 'Logga in');
  function syns(x) { return dagSyns_(x, vem); }
  if (gor === 'las') return dagarUt_(delatLas_('dagar'), vem);
  var id = String(params.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig dag');
  if (gor === 'ny') {
    var man = Number(params.man), d = Number(params.d), ar = params.ar ? Number(params.ar) : null, nu = new Date().getFullYear();
    var namn = String(params.namn || '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!namn || namn.length > 30) throw httpError_(400, 'Skriv ett namn med högst 30 tecken');
    var motiv = params.motiv ? String(params.motiv) : null;
    if (motiv && DAGAR_MOTIV_.indexOf(motiv) < 0) throw httpError_(400, 'Okänt motiv');
    if (!(man >= 1 && man <= 12 && man % 1 === 0 && d >= 1 && d % 1 === 0 && d <= new Date(2028, man, 0).getDate())) throw httpError_(400, 'Datumet finns inte');
    if (ar !== null && !(ar % 1 === 0 && ar >= 1900 && ar <= nu + (motiv ? 20 : 0)))   // en högtidsdag får ligga framåt
      throw httpError_(400, 'Året stämmer inte');
    fn = function (l) {
      if (l.some(function (x) { return x.id === id; })) return false;   // samma skickad en gång till
      if (l.filter(syns).length >= DAGAR_MAX_) throw httpError_(400, 'Det finns för många dagar. Ta bort någon först');
      var ny = { id: id, namn: namn, man: man, d: d, ar: ar, av: vem };
      if (params.dela === false) ny.egen = true;   // saknas valet kommer det från en äldre sida, där alla dagar delades
      if (motiv) ny.motiv = motiv;
      l.push(ny);
    };
  } else if (gor === 'dela') {
    if (typeof params.dela !== 'boolean') throw httpError_(400, 'Okänt val');
    fn = function (l) {
      var x = l.filter(function (q) { return q.id === id && syns(q); })[0];
      if (!x) throw httpError_(404, 'Dagen finns inte längre');
      if (x.av && x.av !== vem) throw httpError_(403, 'Bara den som lade in dagen kan ändra delningen');
      if (!x.egen === params.dela) return false;
      if (params.dela) delete x.egen; else { x.egen = true; x.av = vem; }
    };
  } else if (gor === 'bort') {
    fn = function (l) {
      for (var i = l.length - 1; i >= 0; i--) if (l[i].id === id && syns(l[i])) { l.splice(i, 1); return true; }
      return false;
    };
  } else throw httpError_(400, 'Okänd åtgärd');
  return dagarUt_(delatAndra_('dagar', '', function (o) { return fn(o.dagar = o.dagar || []); }, true), vem);
}
function dagSyns_(x, vem) { return !x.egen || x.av === vem; }
/** hogtid och dela: webben visar formulären först när backend kan ta emot det. min = får ändra delningen. Användarnamnet i av skickas aldrig ut. */
function dagarUt_(o, vem) {
  return { hogtid: true, dela: true, dagar: (o.dagar || []).filter(function (x) { return dagSyns_(x, vem); }).sort(function (a, b) { return a.man - b.man || a.d - b.d; }).map(function (x) {
    var y = { id: x.id, namn: x.namn, man: x.man, d: x.d, ar: x.ar, delad: !x.egen, min: !x.av || x.av === vem };
    if (x.motiv) y.motiv = x.motiv;
    return y;
  }) };
}

// ===== Dagen.js =====
/**
 * Kortet Dagen på hubbens sida Jessis grejer (web/dagen.js, Niklas 2026-12-29), efter launcherns widget Dagen.
 * Det mesta har webben redan egna åtgärder för. Här finns bara kalendern (Kalender.js), som annars bara går till launchern.
 * Bara de två som skriver lappar till varandra får den. Titlar och platser loggas aldrig.
 */

/** Action "hubbDagen": { kalender: [{ b, e, h: heldag, titel, plats, namn: kalendern }] } för i dag och i morgon. */
function apiHubbDagen_(session) {
  var jag = lappVem_(session);
  if (!jag) return { kalender: [] };
  var k = feedKalender_(), ut = [];
  if (!k) return { kalender: [] };
  function dag(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }
  var idag = dag(Date.now(), KALENDER_TZ_), imorgon = dag(Date.parse(idag + 'T12:00:00Z') + 864e5, 'UTC');
  (k.kalendrar || []).forEach(function (kal) {
    (kal.handelser || []).forEach(function (h) {
      // Heldagar räknas i UTC-midnatt och slutar vid nästa midnatt
      var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = dag(h.b, tz), till = dag(Math.max(h.b, h.e - 1), tz);
      if (till < idag || fran > imorgon) return;
      ut.push({ b: h.b, e: h.e, h: !!h.h, titel: kalJobb_(kal) ? kalTitel_(kal, h, jag) : h.titel, plats: h.plats, namn: kal.namn || '', dagar: [fran <= idag && till >= idag, fran <= imorgon && till >= imorgon] });
    });
  });
  return { kalender: ut.sort(function (a, b) { return a.b - b.b; }).slice(0, 30), fel: k.fel || null };
}

/* ---------- Kortet Din dag (web/dindag.js, Niklas 2026-12-31) ----------
 * Samma sammanfattning som i launcherns Kalender (ui/DagSamman.kt). Här läses det som webben inte får själv: kalendern med ens egna kalendrar, arbetspassen,
 * hur långt det är till platserna och familjens födelsedagar. Räkningen mot väder, elpris och klockan görs i webben.
 * Hemmets och jobbets lägen lämnar aldrig servern, bara minuter och kilometer. Av platserna i kalendern frågar Googles kartor bara efter just platsen,
 * med en grov ruta runt trakten. Restiden är en uppskattning ur avståndet, utan trafik.
 */
var DINDAG_KLOCKA_ = /^([01]\d|2[0-3]):[0-5]\d$/, DINDAG_LANGST_KM_ = 300;

/**
 * Action "dinDag". params.gor 'val' sparar { marginal } | { plats: id, min } | { arbete: ['HH:MM', 'HH:MM'] | null } för den inloggade, i data/delat/dindag.json.
 * Svar: { jag, handelser: [{ b, e, h, titel, plats, under, annans, jobb, dagar: [i dag, i morgon], res: { id, min, km, fran, egen } }], arbete, arbeteEget, marginal, fodda }.
 * jag är null för andra än Niklas och Jessi, och då finns inget mer.
 */
function apiDinDag_(params, session) {
  var jag = lappVem_(session);
  if (!jag) return { jag: null };
  if (params.gor === 'val') dinDagSpara_(jag, params);
  var egna = dinDagVal_(jag), hem = hemPlats_(), resa = dinDagJobb_(jag), pass = dinDagPass_(jag, egna, resa);
  var lista = dinDagLista_(jag, pass);
  dinDagResor_(lista, egna.rest || {}, hem, resa);
  return {
    jag: jag, handelser: lista, arbete: egna.arbete || (resa && resa.start ? [resa.start, resa.slut] : null), arbeteEget: !!egna.arbete, kalenderpass: pass.kalender,
    marginal: egna.marginal == null ? 5 : egna.marginal, fodda: jag === 'niklas' ? dinDagFodda_(jag) : []
  };
}

function dinDagVal_(jag) { return (delatLas_('dindag').vem || {})[jag] || {}; }
function dinDagSpara_(jag, p) {
  var min = function (v, max) { v = Math.round(Number(v)); if (!(v >= 0 && v <= max)) throw httpError_(400, 'Ogiltig tid'); return v; };
  if (p.plats != null && !/^[0-9a-f]{12}$|^jobbet$/.test(p.plats)) throw httpError_(400, 'Ogiltig plats');
  if (p.arbete && !(Array.isArray(p.arbete) && p.arbete.length === 2 && p.arbete.every(function (t) { return DINDAG_KLOCKA_.test(t); }) && p.arbete[0] !== p.arbete[1])) throw httpError_(400, 'Ogiltig arbetstid');
  delatAndra_('dindag', '', function (o) {
    var alla = o.vem = o.vem || {}, x = alla[jag] = alla[jag] || {};
    if (p.marginal != null) x.marginal = min(p.marginal, 60);
    if (p.plats != null) {
      x.rest = x.rest || {};
      delete x.rest[p.plats];   // sist i ordningen, så att den äldsta är den som glöms
      x.rest[p.plats] = min(p.min, 600);
      var k = Object.keys(x.rest);
      if (k.length > 200) delete x.rest[k[0]];
    }
    if (p.arbete !== undefined) { if (p.arbete) x.arbete = p.arbete.slice(); else delete x.arbete; }
  });
}

/** Den inloggades rad i TRAFIK_RESOR, om den finns. */
function dinDagJobb_(jag) {
  return trafikResor_().filter(function (r) { return r.namn.toLowerCase().split(' ')[0] === jag; })[0] || null;
}

/** De egna arbetspassen i dag och i morgon: ur den egna jobbkalendern, annars de fasta tiderna måndag till fredag. Röda dagar tar webben bort (bujo.js har dem). */
function dinDagPass_(jag, egna, resa) {
  var k = feedKalender_(), ut = [], hittad = false;
  ((k && k.kalendrar) || []).forEach(function (kal) {
    if ((kalJobb_(kal) || '').toLowerCase() !== jag) return;
    hittad = true;
    (kal.handelser || []).forEach(function (h) { if (!h.h && h.e > h.b) ut.push({ b: h.b, e: h.e }); });
  });
  if (!hittad) {
    var tid = egna.arbete || (resa && resa.start ? [resa.start, resa.slut] : null);
    if (tid) ut = trafikPass_({ start: tid[0], slut: tid[1] });
  }
  ut.kalender = hittad;
  return ut;
}

function dinDagLista_(jag, pass) {
  function dag(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }
  var idag = dag(Date.now(), KALENDER_TZ_), imorgon = dag(Date.parse(idag + 'T12:00:00Z') + 864e5, 'UTC'), ut = [], sedda = {}, k = feedKalender_();
  function lagg(h, x) {
    var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = dag(h.b, tz), till = dag(Math.max(h.b, h.e - 1), tz);
    if (till < idag || fran > imorgon) return;
    // Samma händelse kan ligga i två kalendrar
    var n = h.b + '|' + h.e + '|' + x.titel.toLowerCase();
    if (sedda[n]) return;
    sedda[n] = 1;
    ut.push({ b: h.b, e: h.e, h: !!h.h, titel: x.titel, plats: h.plats || '', under: x.under || '', annans: !!x.annans, jobb: !!x.jobb, dagar: [fran <= idag && till >= idag, fran <= imorgon && till >= imorgon] });
  }
  // Ett eget pass i kalendern är passet, och står inte två gånger
  function arPass(h) { return !h.h && pass.some(function (p) { return p.b === h.b; }); }
  ((k && k.kalendrar) || []).forEach(function (kal) {
    var vem = (kalJobb_(kal) || '').toLowerCase();
    if (vem && kal.dold && vem !== jag) return;
    (kal.handelser || []).forEach(function (h) { lagg(h, { titel: kalTitel_(kal, h, jag), under: vem ? '' : kal.namn, annans: vem && vem !== jag, jobb: vem === jag || !vem && arPass(h) }); });
  });
  // Hos Jessi är det Niklas delat med henne hans, och ger inga resor
  kalenderEgna_(jag).forEach(function (kal) { kal.handelser.forEach(function (h) { lagg(h, { titel: h.titel, under: kal.namn, annans: jag !== 'niklas', jobb: jag === 'niklas' && arPass(h) }); }); });
  pass.forEach(function (p) { if (!ut.some(function (h) { return h.jobb && h.b === p.b; })) lagg({ b: p.b, e: p.e, h: false }, { titel: 'Jobbet', jobb: true }); });
  return ut.sort(function (a, b) { return (b.h ? 1 : 0) - (a.h ? 1 : 0) || a.b - b.b; }).slice(0, 60);
}

/* ---------- Resorna ---------- */
function dinDagKm_(a, b) {
  var x = (b.lon - a.lon) * 111.2 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180), y = (b.lat - a.lat) * 111.2;
  return Math.sqrt(x * x + y * y);
}
/** Restid med bil ur vägens längd, uppåt till hela fem minuter. Långsammare på korta sträckor, där det mesta är tätort. */
function dinDagMin_(vag) { return Math.max(5, Math.ceil(vag / Math.min(80, 28 + 0.85 * vag) * 60 / 5) * 5); }
/** Går det att åka dit? Länkar och möten på nätet är ingen plats. */
function dinDagArPlats_(s) { return !!s && !/https?:\/\/|\b(teams|zoom|meet|online|telefon)\b/i.test(s); }

/** Man åker från förra stället om det slutar mindre än tre timmar innan, annars hemifrån. */
function dinDagResor_(lista, rest, hem, jobb) {
  var forra = null;
  lista.filter(function (p) { return !p.h && !p.annans; }).sort(function (a, b) { return a.b - b.b; }).forEach(function (p) {
    var har = dinDagArPlats_(p.plats);
    if (!har && !p.jobb) return;
    var id = p.jobb ? 'jobbet' : sha256Hex_(p.plats.toLowerCase().replace(/\s+/g, ' ').trim()).slice(0, 12);
    var mal = p.jobb ? jobb && { lat: jobb.lat, lon: jobb.lon } : p.e > Date.now() && hem ? dinDagSlaUpp_(p.plats, id, hem) : null;
    var fran = forra && p.b >= forra.p.e && p.b - forra.p.e <= 3 * 36e5 ? forra : null, start = fran ? fran.lage : hem;
    var km = mal && start ? dinDagKm_(start, mal) : null;
    if (mal) forra = { p: p, lage: mal };
    var egen = Object.prototype.hasOwnProperty.call(rest, id), vag = km == null ? null : km * 1.35;   // vägen är ungefär en tredjedel längre än fågelvägen
    p.res = { id: id, min: egen ? rest[id] : vag == null ? null : km < 0.4 ? 0 : dinDagMin_(vag), km: vag == null ? null : Math.round(vag), fran: fran ? fran.p.jobb ? 'jobbet' : fran.p.titel : '', egen: egen };
  });
}

/** Platsens läge ur Googles kartor, eller null. Det som inte hittas provas igen efter en stund. Platser och svar loggas aldrig. */
function dinDagSlaUpp_(plats, id, hem) {
  var cache = CacheService.getScriptCache(), n = 'dindag:plats:' + id, hit = cache.get(n), ut = null;
  if (hit) return JSON.parse(hit);
  try {
    var lat = Math.round(hem.lat), lon = Math.round(hem.lon);
    var svar = Maps.newGeocoder().setLanguage('sv').setRegion('se').setBounds(lat - 1.5, lon - 2.5, lat + 1.5, lon + 2.5).geocode(plats.replace(/\s*\n\s*/g, ', ').slice(0, 200));
    var r = svar && svar.status === 'OK' && svar.results[0], l = r && r.geometry && r.geometry.location;
    if (l && !(r.types || []).some(function (t) { return t === 'country' || /^administrative_area/.test(t); })) {
      // Utan siffror i texten är det inte säkert en adress: då ska platsen ligga i trakten
      if (dinDagKm_(hem, { lat: l.lat, lon: l.lng }) <= (/\d/.test(plats) ? DINDAG_LANGST_KM_ : 130)) ut = { lat: roundTo_(l.lat, 4), lon: roundTo_(l.lng, 4) };
    }
  } catch (e) { console.error('dinDag: platsen kunde inte slås upp'); }
  cache.put(n, JSON.stringify(ut), ut ? 21600 : 900);
  return ut;
}

/** Familjens födelsedagar i dag och i morgon, ur kontona på Ronnys sida: [{ namn, om: 0 | 1, ar, jag }]. ar = det man fyller. */
function dinDagFodda_(jag) {
  try {
    var alla = feedFodda_(), ut = [];
    [0, 1].forEach(function (n) {
      var d = Utilities.formatDate(new Date(Date.now() + n * 864e5), KALENDER_TZ_, 'yyyy-MM-dd').split('-').map(Number);
      alla.forEach(function (f) { if (f.man === d[1] && f.d === d[2]) ut.push({ namn: f.namn.split(' ')[0], om: n, ar: f.ar ? d[0] - f.ar : null, jag: f.namn.split(' ')[0].toLowerCase() === jag }); });
    });
    return ut;
  } catch (e) { console.error('dinDag: födelsedagarna kunde inte läsas'); return []; }
}

// ===== Bujon.js =====
/**
 * Den interaktiva bujon på Jessis grejer (web/bujobok.js, Niklas 2026-12-29).
 * Var och en som loggar in har sin egen bok. Vems den är kommer ur inloggningen, aldrig ur anropet.
 * Innehållet är privat: det ligger bara i data/bujo i Drive och får aldrig loggas, gå i en push eller stå i ett felmeddelande.
 *
 * Boken är delad i små filer: ÅÅÅÅ-MM (månadens sidor och dagar), ar-ÅÅÅÅ (årsöversikten), e-<id> (en egen sida), alltid (val och lista över egna
 * sidor) och logg-ÅÅÅÅ-MM. Varje fil är { v: nummer, p: { nyckel: värde } }. Webben bestämmer vad som står i värdena, här kontrolleras bara form och
 * storlek. En ändring byter ett helt värde, så den tål att skickas igen när svaret kom bort.
 *
 * Allt är privat från början. En post på en dag kan delas (dl: 1, Niklas 2026-12-29: "ha en egen, men välja om något ska delas"). Då lägger hubben en
 * kopia i ~delat.json, som Niklas och Jessi ser i sina böcker. Bara den som skrev den kan ändra den, och kopian tas bort när delningen gör det.
 *
 * Loggen skrivs av hubben när en ändring bär en loggrad: en rad per sak (nyckeln), så att den som ändras inte loggas två gånger.
 */
var BUJON_FIL_ = /^(alltid|\d{4}-(0[1-9]|1[0-2])|ar-\d{4}|e-[0-9a-f]{8})$/, BUJON_LAS_ = /^(alltid|\d{4}-(0[1-9]|1[0-2])|ar-\d{4}|e-[0-9a-f]{8}|logg-\d{4}-(0[1-9]|1[0-2]))$/;
var BUJON_NYCKEL_ = /^[a-z]:[\w:.,-]{1,90}$/, BUJON_VARDE_ = 1500, BUJON_MAX_ = 400000, BUJON_LOGG_ = 3000;

/** Action "hubbBujo". params: { filer: { namn: numret webben har }, andra: [{ fil, k, v: värde eller null, logg: { typ, text, d } eller null }] }. */
function apiHubbBujo_(params, session) {
  var vem = String(session.user || ''), ut = { filer: {} };
  if (!vem) throw httpError_(401, 'Logga in');
  var andra = Array.isArray(params.andra) ? params.andra : [], fragar = params.filer && typeof params.filer === 'object' ? params.filer : {};
  if (andra.length > 60 || Object.keys(fragar).length > 16) throw httpError_(400, 'För mycket på en gång');
  if (andra.length) ut.sparat = bujonAndra_(vem, andra, lappVem_(session));
  var jag = lappVem_(session), namn = Object.keys(fragar), utanFarg = 0;
  // Alla filer hämtas med en fråga till cachen. Först efter sparningen: under låset ska den läsa det som gäller just då.
  medForhamtat_(namn.map(function (fil) { return bujonNyckel_(vem, fil); }).concat(jag ? [bujonNyckel_('', 'delat')] : []), function () {
    namn.forEach(function (fil) {
      if (!BUJON_LAS_.test(fil)) throw httpError_(400, 'Ogiltig sida');
      var o = bujonLas_(vem, fil);
      if (Number(fragar[fil]) !== o.v) ut.filer[fil] = o;
    });
    if (jag) { utanFarg = bujonUtanFarg_(jag, bujonLas_('', 'delat').p).length; ut.jag = jag; ut.delade = bujonDelade_(jag); }
  });
  if (utanFarg) bujonFargaDelade_(vem, jag);   // utanför det förhämtade: under låset ska filen läsas på nytt
  // Kalendern (Kalender.js) finns för en månad framåt, och bara för Niklas och Jessi, som i kortet Dagen
  if (params.kalender) ut.kalender = jag ? bujonKalender_(jag) : [];
  return ut;
}

/** Alla ändringar kontrolleras innan något sparas. */
function bujonAndra_(vem, andra, jag) {
  var per = {}, rader = [], v = {};
  andra.forEach(function (a) {
    var fil = String(a && a.fil || ''), k = String(a && a.k || ''), varde = a && a.v;
    if (!BUJON_FIL_.test(fil) || !BUJON_NYCKEL_.test(k)) throw httpError_(400, 'Ogiltig ändring');
    if (varde != null && JSON.stringify(varde).length > BUJON_VARDE_) throw httpError_(400, 'Texten är för lång');
    (per[fil] = per[fil] || []).push([k, varde]);
    if (a.logg !== undefined) rader.push([fil + '|' + k, a.logg]);
  });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    Object.keys(per).forEach(function (fil) {
      v[fil] = bujonSpara_(vem, fil, function (p) { per[fil].forEach(function (x) { if (x[1] == null) delete p[x[0]]; else p[x[0]] = x[1]; }); });
    });
    if (jag) bujonDela_(jag, andra);
    if (rader.length) {
      var nu = Date.now(), logg = 'logg-' + Utilities.formatDate(new Date(nu), 'Europe/Stockholm', 'yyyy-MM');
      v[logg] = bujonSpara_(vem, logg, function (p) {
        rader.forEach(function (r) {
          var l = r[1];
          if (!l) { delete p[r[0]]; return; }   // ångrat
          p[r[0]] = { t: nu, typ: String(l.typ || '').slice(0, 12), text: String(l.text || '').slice(0, 160), d: /^\d{4}-\d\d-\d\d$/.test(l.d) ? l.d : undefined };
        });
        var alla = Object.keys(p);
        if (alla.length > BUJON_LOGG_) alla.sort(function (a, b) { return p[a].t - p[b].t; }).slice(0, alla.length - BUJON_LOGG_).forEach(function (k) { delete p[k]; });
      });
    }
  } finally { lock.releaseLock(); }
  return v;
}

/** Kopiorna av det som är delat. Filen skrivs bara när något delat ändras. Under lås. */
function bujonDela_(jag, andra) {
  var o = bujonLas_('', 'delat'), poster = andra.filter(function (a) { return /^p:/.test(a.k) && (a.v && a.v.dl || (o.p || {})[jag + '|' + a.k]); });
  if (!poster.length) return;
  bujonSpara_('', 'delat', function (p) {
    poster.forEach(function (a) {
      var v = a.v, k = jag + '|' + a.k;
      // Flyttas en post till en annan månad tas den bort ur den gamla filen: en post i en annan månad får då inte försvinna
      if (v && v.dl) p[k] = { d: String(v.d), t: String(v.t || '').slice(0, 200), kl: v.kl, sl: v.sl, k: v.k ? 1 : undefined, f: bujonFarg_(v.f), av: jag };
      else if (v || p[k] && p[k].d.slice(0, 7) === a.fil) delete p[k];
    });
    var gammal = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
    Object.keys(p).forEach(function (k) { if (p[k].d < gammal) delete p[k]; });
  });
}
/** Pennans färg följer med det som delas (Jessi 2026-12-30): den andra ser raden i samma färg som den skrevs med. '' = ingen känd färg. */
function bujonFarg_(f) { return /^#[0-9a-f]{6}$/i.test(f) ? String(f) : ''; }
function bujonUtanFarg_(jag, p) { return Object.keys(p || {}).filter(function (k) { return p[k].av === jag && p[k].f === undefined; }); }
/** Det som delades innan färgen följde med får den här, en gång, när den som skrev det öppnar sin bok. */
function bujonFargaDelade_(vem, jag) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(2000)) return;   // nästa fråga gör det
  try {
    bujonSpara_('', 'delat', function (p) {
      bujonUtanFarg_(jag, p).forEach(function (k) { p[k].f = bujonFarg_(((bujonLas_(vem, p[k].d.slice(0, 7)).p || {})[k.slice(jag.length + 1)] || {}).f); });
    });
  } finally { lock.releaseLock(); }
}
/** Det den andra har delat. */
function bujonDelade_(jag) {
  var p = bujonLas_('', 'delat').p || {};
  return Object.keys(p).filter(function (k) { return p[k].av !== jag; }).map(function (k) { return p[k]; });
}

function bujonNyckel_(vem, fil) { return 'bujon:' + vem + ':' + fil; }
/** Filens id ligger i cachen (partFile_ i Store.js), så att den inte letas upp på namn vid varje sparning. */
function bujonFil_(vem, fil) { return partFile_({ cacheKey: bujonNyckel_(vem, fil), dir: 'bujo', name: vem + '~' + fil + '.json' }); }
function bujonCacha_(vem, fil, text) {
  var cache = CacheService.getScriptCache(), k = bujonNyckel_(vem, fil);
  delaText_(k, text);
  try { if (text.length < 90000) { cache.put(k, text, 21600); return; } } catch (e) { /* för stort: läses från Drive */ }
  cache.remove(k);
}
/** En fil som inte finns är tom. Går den inte att läsa blir det ett fel, aldrig en tom sida. */
function bujonLas_(vem, fil) {
  var hit = cacheText_(bujonNyckel_(vem, fil));
  if (hit) return JSON.parse(hit);
  var f = bujonFil_(vem, fil), o = f ? driveJson_(f) : { v: 0, p: {} };
  bujonCacha_(vem, fil, JSON.stringify(o));
  return o;
}
/** Under lås. Svarar med det nya numret. */
function bujonSpara_(vem, fil, fn) {
  var o = bujonLas_(vem, fil), f = bujonFil_(vem, fil);
  fn(o.p = o.p || {});
  o.v = (Number(o.v) || 0) + 1;
  var text = JSON.stringify(o);
  if (text.length > BUJON_MAX_) throw httpError_(400, 'Sidan är full');
  var cache = CacheService.getScriptCache(), k = bujonNyckel_(vem, fil);
  cache.remove(k);   // går skrivningen fel ska nästa läsning gå till Drive
  if (f) f.setContent(text); else cache.put('id:' + k, dataFolder_('bujo').createFile(vem + '~' + fil + '.json', text, 'application/json').getId(), ID_TTL_);
  bujonCacha_(vem, fil, text);
  return o.v;
}

/** Händelserna ur den vanliga kalendern: [{ d: dagen, kl, titel }]. En händelse över flera dagar blir en rad per dag.
 * Arbetspassen (Niklas 2026-12-30: "så arbetstiderna läggs in automatiskt") står bara på dagen de börjar, med sluttiden i texten, även nattpass. */
function bujonKalender_(jag) {
  var k = feedKalender_(true), ut = [], sedda = {};
  function dagar(h, titel) {
    var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = Utilities.formatDate(new Date(h.b), tz, 'yyyy-MM-dd'), till = Utilities.formatDate(new Date(Math.max(h.b, h.e - 1)), tz, 'yyyy-MM-dd');
    for (var t = Date.parse(fran + 'T12:00:00Z'), n = 0; n < 32; n++, t += 864e5) {
      var d = new Date(t).toISOString().slice(0, 10);
      if (d > till) break;
      var rad = { d: d, kl: h.h || n ? '' : Utilities.formatDate(new Date(h.b), tz, 'HH.mm'), titel: titel }, nyckel = rad.d + '|' + rad.kl + '|' + titel;
      if (!sedda[nyckel]) { sedda[nyckel] = 1; ut.push(rad); }   // samma händelse kan ligga i två kalendrar
    }
  }
  ((k && k.kalendrar) || []).forEach(function (kal) {
    var jobb = kalJobb_(kal);
    if (jobb && kal.dold && jobb.toLowerCase() !== jag) return;
    (kal.handelser || []).forEach(function (h) {
      if (jobb && !h.h) {
        var kl = function (ms, f) { return Utilities.formatDate(new Date(ms), KALENDER_TZ_, f); };
        ut.push({ d: kl(h.b, 'yyyy-MM-dd'), kl: kl(h.b, 'HH.mm'), titel: kalTitel_(kal, h, jag) + ' till ' + kl(h.e, 'HH.mm') });
        return;
      }
      dagar(h, kalTitel_(kal, h, jag));
    });
  });
  kalenderEgna_(jag).forEach(function (kal) { kal.handelser.forEach(function (h) { dagar(h, h.titel); }); });
  return ut.slice(0, 1200);
}

/* ---------- Widgeten Bujjo i GK Launcher ----------
 * Enhetens nyckel säger inte vems telefonen är (de äldre enheterna delar en), så boken kopplas för sig. Den inloggade tar fram en kod på sidan Bujjo och
 * skriver in den i widgeten, som då får en egen nyckel till just den boken. Samma kod går att använda på flera enheter medan den gäller (Niklas 2026-12-29:
 * plattan och mobilen till samma bok), och varje enhet får sin egen nyckel, så de tidigare kopplade ligger kvar. Bara nyckelns SHA-256 sparas, i Script Property BUJON_WIDGET.
 */
var BUJON_KOD_S_ = 600, BUJON_KOPPLADE_ = 12;

function bujonKopplade_() { try { return JSON.parse(prop_('BUJON_WIDGET') || '[]'); } catch (e) { return []; } }
function bujonKoppladeAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw httpError_(503, 'Upptaget, försök igen');
  try { var l = fn(bujonKopplade_()); PropertiesService.getScriptProperties().setProperty('BUJON_WIDGET', JSON.stringify(l)); } finally { lock.releaseLock(); }
}
function bujonKodRen_(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

/** Action "hubbBujoWidget", från sidan Bujjo. gor: 'kod' = ny engångskod, 'bort' = koppla från id. Svarar alltid med de egna kopplade telefonerna. */
function apiHubbBujoWidget_(params, session) {
  var vem = String(session.user || ''), ut = {};
  if (!vem) throw httpError_(401, 'Logga in');
  if (params.gor === 'kod') {
    var kod = parKod_(sha256Hex_(Utilities.getUuid() + Utilities.getUuid()));
    CacheService.getScriptCache().put('bujonkod:' + bujonKodRen_(kod), vem, BUJON_KOD_S_);
    ut.kod = kod; ut.minuter = BUJON_KOD_S_ / 60;
  } else if (params.gor === 'bort') {
    bujonKoppladeAndra_(function (l) { return l.filter(function (x) { return !(x.u === vem && x.i === String(params.id)); }); });
  }
  ut.telefoner = bujonKopplade_().filter(function (x) { return x.u === vem; }).map(function (x) { return { id: x.i, namn: x.n, t: x.t }; });
  return ut;
}

/** Action "bujowidget", från launchern. params.kod byts mot en nyckel. Annars params.nyckel och samma filer och ändringar som hubbBujo. */
function feedBujo_(params) {
  params = params || {};
  if (params.kod) {
    feedRateLimit_('bujokod', 40);
    var vem = CacheService.getScriptCache().get('bujonkod:' + bujonKodRen_(params.kod));
    if (!vem) throw httpError_(400, 'Koden stämmer inte eller har gått ut. Ta fram en ny kod i Bujjo på hubben, under Pärm.');
    var nyckel = nyLasnyckel_(), id = sha256Hex_(nyckel);
    bujonKoppladeAndra_(function (l) {
      var egna = l.filter(function (x) { return x.u === vem; }).slice(-(BUJON_KOPPLADE_ - 1));
      return l.filter(function (x) { return x.u !== vem; }).concat(egna, [{ i: id.slice(0, 10), h: id, u: vem, n: String(params.namn || 'Telefon').replace(/[<>]/g, '').slice(0, 40), t: Date.now() }]);
    });
    return { nyckel: nyckel };
  }
  if (typeof params.nyckel !== 'string' || params.nyckel.length !== 64) throw httpError_(403, 'Inte kopplad');
  var h = sha256Hex_(params.nyckel), hit = bujonKopplade_().filter(function (x) { return x.h === h; })[0];
  // En borttagen användares telefon får inte läsa vidare
  if (!hit || !prop_('HUB_HASH_' + hit.u)) throw httpError_(403, 'Inte kopplad');
  feedRateLimit_('bujo:' + hit.i, 600);
  var ut = apiHubbBujo_({ filer: params.filer, andra: params.andra, kalender: params.kalender }, { user: hit.u });
  // Födelsedagar och högtidsdagar, med samma regler för delning som i boken (Niklas 2026-12-29: "widgeten ska visa allt som finns i hubben")
  if (params.kalender) ut.dagar = dagarUt_(delatLas_('dagar'), hit.u).dagar;
  return ut;
}

// ===== Samtalval.js =====
/**
 * Telefonappen Samtals inställningar från hubben (Niklas 2027-01-01): action "samtalval", sidan Samtal-appen i Mobilkontroll (web/samtalsida.js).
 *
 * Samtal har ingen INTERNET-rätt. Launchern på samma telefon bär över: den hämtar det som ska ändras, lämnar det till Samtal och skickar hit
 * hur inställningarna står efteråt. Telefonen har alltid rätt: här ligger bara ändringar som väntar, och en ändring på telefonen syns här.
 * Samtal beskriver själv sina inställningar (namn, text, värden), så att sidan alltid stämmer med versionen som är installerad.
 * Aldrig namn, nummer, listor eller samtal.
 *
 * data/delat/samtalval.json: { v, kom: [{ nr, e: enhet, id, v, t }], enheter: { enhet: { t, kod, klar, ratt, val: [...] } } }
 */
var SAMV_MAX_KOM_ = 60, SAMV_MAX_VAL_ = 40, SAMV_KOM_MS_ = 30 * 86400000, SAMV_GLOM_MS_ = 90 * 86400000;

function samvText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max); }
function samvKom_(d) { return (d.kom || []).filter(function (k) { return Date.now() - k.t < SAMV_KOM_MS_; }); }

/** Gäller värdet för inställningen? Svarar med värdet, eller undefined. */
function samvVarde_(i, v) {
  if (i.typ === 'av') return typeof v === 'boolean' ? v : undefined;
  if (i.typ === 'tal') return typeof v === 'number' && isFinite(v) && v >= i.min && v <= i.max ? Math.round(v) : undefined;
  return i.lista.some(function (x) { return x[0] === v; }) ? v : undefined;
}

/** En inställning som Samtal beskriver den, eller null om den inte går att läsa. */
function samvInst_(i) {
  i = i && typeof i === 'object' ? i : {};
  var ut = { id: samvText_(i.id, 40), grupp: samvText_(i.grupp, 40), namn: samvText_(i.namn, 60), text: samvText_(i.text, 200), typ: i.typ };
  if (!/^[a-z_]{2,40}$/.test(ut.id) || !ut.namn || ['av', 'tal', 'val'].indexOf(ut.typ) < 0) return null;
  if (ut.typ === 'tal') {
    ut.min = Math.round(Number(i.min)) || 0; ut.max = Math.round(Number(i.max)) || 0; ut.steg = Math.max(1, Math.round(Number(i.steg)) || 1); ut.enhet = samvText_(i.enhet, 10);
  }
  if (ut.typ === 'val') ut.lista = (Array.isArray(i.lista) ? i.lista : []).slice(0, 20).map(function (x) { return [samvText_(x && x[0], 40), samvText_(x && x[1], 60)]; });
  if (/^[a-z_]{2,40}$/.test(i.om || '')) ut.om = i.om;   // visas bara när den inställningen är på
  ut.v = samvVarde_(ut, i.v);
  return ut.v === undefined ? null : ut;
}

/** Hubbens sida, bara ägaren. { gor: 'las' } eller { gor: 'satt', enhet, id, v }. */
function apiSamtalval_(params, session) {
  requireOwner_(session);
  var d;
  if (params.gor === 'satt') {
    var enhet = String(params.enhet || ''), id = String(params.id || '');
    d = delatAndra_('samtalval', '', function (o) {
      var e = Object.prototype.hasOwnProperty.call(o.enheter || {}, enhet) ? o.enheter[enhet] : null;
      if (!e) throw httpError_(404, 'Telefonen har inte hört av sig från Samtal än');
      var i = e.val.filter(function (x) { return x.id === id; })[0], v = i ? samvVarde_(i, params.v) : undefined;
      if (v === undefined) throw httpError_(400, 'Inställningen finns inte i den versionen av Samtal');
      // Bara det senaste för varje inställning gäller
      o.kom = samvKom_(o).filter(function (k) { return k.e !== enhet || k.id !== id; }).concat({ nr: (Number(o.v) || 0) + 1, e: enhet, id: id, v: v, t: Date.now() }).slice(-SAMV_MAX_KOM_);
    });
  } else d = delatLas_('samtalval');
  var kom = samvKom_(d), ut = {};
  Object.keys(d.enheter || {}).forEach(function (k) {
    var e = d.enheter[k];
    ut[k] = { t: e.t, kod: e.kod, ratt: e.ratt, val: e.val, vantar: {} };
    kom.forEach(function (x) { if (x.e === k && x.nr > e.klar) ut[k].vantar[x.id] = x.v; });
  });
  return { enheter: ut };
}

/** Samtal läggs in helt ren på telefonen: ändringar som väntade på den gamla ska inte dyka upp i den nya. */
function samvRensa_(enhet) {
  if (samvKom_(delatLas_('samtalval')).some(function (k) { return k.e === enhet; })) delatAndra_('samtalval', enhet, function (o) { o.kom = samvKom_(o).filter(function (k) { return k.e !== enhet; }); }, true);
}

/**
 * Launchern (sync/SamtalSynk.kt) lämnar hur Samtal står: { enhet, andrat: { kod, klar: sista numret Samtal har utfört, ratt: { kontakter, logg, ring }, val } }.
 * Svaret är ändringarna som väntar på den telefonen, { v, kom: [{ nr, id, v }] }. När Samtal har utfört dem kommer ett nytt läge.
 */
function feedSamtalval_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet), d, l = params.andrat;   // det Samtal lämnade, oförändrat av launchern
  if (l && typeof l === 'object') {
    var val = (Array.isArray(l.val) ? l.val : []).slice(0, SAMV_MAX_VAL_).map(samvInst_).filter(Boolean), r = l.ratt || {};
    if (!val.length) throw httpError_(400, 'val saknas');
    var ny = { kod: Math.round(Number(l.kod)) || 0, klar: Math.round(Number(l.klar)) || 0, ratt: { kontakter: r.kontakter === true, logg: r.logg === true, ring: r.ring === true }, val: val };
    d = delatAndra_('samtalval', id, function (o) {
      var alla = o.enheter = o.enheter || {}, har = alla[id], nu = Date.now();
      if (har && ny.klar < har.klar) ny.klar = har.klar;   // ett försenat svar, eller appen är installerad om
      function bild(e) { return JSON.stringify([e.kod, e.klar, e.ratt, e.val]); }
      if (har && bild(har) === bild(ny)) return false;
      Object.keys(alla).forEach(function (k) { if (nu - alla[k].t > SAMV_GLOM_MS_) delete alla[k]; });
      ny.t = nu; alla[id] = ny;
      o.kom = samvKom_(o).filter(function (k) { return k.e !== id || k.nr > ny.klar; });
    }, true);
  } else d = delatLas_('samtalval');
  // egna: någon annans telefon, den ska inte ha Niklas kontaktlistor (niklasEnhet_ i Kontakter.js)
  return { v: Number(d.v) || 0, egna: niklasEnhet_(id) === false, kom: samvKom_(d).filter(function (k) { return k.e === id; }).map(function (k) { return { nr: k.nr, id: k.id, v: k.v }; }) };
}

// ===== Favoriter.js =====
/**
 * Favoriterna i Smarta hem (Niklas 2027-01-02): vilka enheter var och en har valt till kortet Favoriter, i sin egen ordning. De följer
 * inloggningen, så att det man väljer på datorn också ligger framme på plattan och telefonen.
 *
 * data/delat/favoriter.json: { v, u: { användare: [id, …] } }. Bara enheternas id sparas. Vad man får se och styra avgörs som förut av
 * nedisDevices, hogtalare och nedisSet, aldrig av den här listan.
 */
var FAV_MAX_ = 60;

/** Sparar listan för en person. enhet = launchern som ändrade, tomt från hubbens sida: den väcks inte själv. */
function favSatt_(nyckel, lista, enhet) {
  var ids = Array.isArray(lista) ? lista.map(String) : null;
  if (!ids || ids.length > FAV_MAX_) throw httpError_(400, 'Högst ' + FAV_MAX_ + ' favoriter');
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  if (ids.some(function (id) { return !/^[\w:.-]{1,80}$/.test(id); })) throw httpError_(400, 'Ogiltigt enhets-id');
  return delatAndra_('favoriter', enhet, function (d) {
    d.u = d.u || {};
    if (JSON.stringify(d.u[nyckel]) === JSON.stringify(ids)) return false;
    d.u[nyckel] = ids;
  }, true);
}

/** Action "smartFavoriter". params: { gor: 'las' } eller { gor: 'satt', ids }. Vem det gäller kommer ur inloggningen, aldrig ur anropet. */
function apiSmartFavoriter_(params, session) {
  var vem = 'u_' + session.user, o = String(params.gor || 'las') === 'satt' ? favSatt_(vem, params.ids, '') : delatLas_('favoriter');
  return { ids: o.u && o.u[vem] || [] };
}

/** Nyckeln i filen för launcherns "niklas" eller "jessi". Inloggningens namn är det som gäller, samma som hubbens sida använder. */
function favNyckel_(vem) {
  if (vem === 'niklas') return 'u_' + hubOwner_();
  var namn = Object.keys(PropertiesService.getScriptProperties().getProperties()).filter(function (k) { return /^HUB_HASH_jess/.test(k); }).sort()[0];
  if (!namn) throw httpError_(404, 'Personen har ingen inloggning');
  return 'u_' + namn.slice('HUB_HASH_'.length);
}

/**
 * Action "favoriter" från launchern (Niklas 2027-01-02: samma favoriter som widget på telefonen och kort på plattan).
 * params: { enhet, vem: 'niklas' | 'jessi', gor: 'las' | 'satt' | 'hogtalare' | 'styr', ids }. Svarar med ämnets nummer och personens val.
 * 'hogtalare' ger också högtalarnas läge (och väcker plattan, se hogtSe_). 'styr' ändrar en högtalare { id, g, v } och får bara komma
 * från ägarens egna enheter: de som har Enheternas status ikryssad, vilket aldrig ingår i "allt" (MOBIL_VALJS_).
 */
function feedFavoriter_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), gor = String(params.gor || 'las'), far = !!(enhet && enhet.delar && enhet.delar.indexOf('enheter') >= 0);
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (gor === 'styr') {
    if (!far) throw httpError_(403, 'Högtalarna styrs bara från Niklas enheter');
    return hogtStyr_({ id: params.id, g: params.g, v: params.v });
  }
  if (gor === 'hogtalare') { var h = hogtSe_(); return { t: h.t, styr: far, enheter: h.enheter }; }
  var o = gor === 'satt' ? favSatt_(favNyckel_(vem), params.ids, delatEnhetId_(params, enhet)) : delatLas_('favoriter');
  return { v: Number(o.v) || 0, ids: o.u && o.u[favNyckel_(vem)] || [] };
}

// ===== InkopOrdning.js =====
/**
 * Inköpslistan i butikens ordning (Niklas 2027-01-02: "automatiskt lägga innehållet i rättordning (enligt hur affären har det placerat)").
 * Varje vara får en avdelning och listan sorteras efter den valda butiken redan i svaret (inkopSvar_ i Inkop.js), så att launcherns widget,
 * hubben och appen visar samma ordning utan att kunna något om den. Redigeraren är kortet Butikens ordning (web/inkop.js).
 *
 * Ändringar i "andra", utöver dem i Inkop.js. Alla tål att skickas igen:
 *   { gor: 'avd', t, a }              varan t hör till avdelningen a. Gäller från och med nu, oavsett mängd ("2 l mjölk" = "Mjölk").
 *   { gor: 'butik', id, n, o }        ny eller ändrad butik: namn och avdelningarnas id i den ordning man går
 *   { gor: 'butikbort', id }          den sista butiken går inte att ta bort
 *   { gor: 'valj', id }               butiken listan sorteras efter, samma för alla
 *   { gor: 'avdelning', id, n }       ny avdelning eller nytt namn
 *   { gor: 'avdelningbort', id }      dess varor hamnar i Övrigt
 *
 * I inkop.json: butiker [{ id, n, o }], butik (vald), avdNamn [[id, namn]] (nya och omdöpta), avdBort [id], varor [[vara, avdelning]].
 * Avdelningarna är desamma i alla butiker, bara ordningen skiljer. Inget av det finns förrän någon ändrat något.
 */
var INKOP_BUTIKER_ = 12, INKOP_AVD_MAX_ = 60, INKOP_VAROR_ = 600, INKOP_OVRIGT_ = 'ovrigt';

/** Avdelningarna från början, i en vanlig butiks ordning: id, namn, ord. Ett ord träffar även böjt och sist eller först i ett sammansatt ord. */
var INKOP_AVD_ = Object.freeze([
  ['frukt', 'Frukt och grönt', 'frukt,grönsak,äpple,äpplen,päron,banan,apelsin,clementin,klementin,mandarin,satsuma,citron,lime,grapefrukt,vindruv,druv,melon,mango,ananas,kiwi,avokado,persika,persikor,nektarin,plommon,granatäpple,fikon,jordgubb,hallon,blåbär,björnbär,tomat,gurka,gurkor,sallad,isberg,ruccola,rucola,spenat,babyspenat,mangold,grönkål,vitkål,rödkål,blomkål,brysselkål,kål,broccoli,lök,vitlök,purjolök,purjo,salladslök,schalottenlök,potatis,sötpotatis,morot,morötter,palsternack,rotselleri,selleri,kålrot,rödbet,rotfrukt,rädis,paprika,paprikor,chili,jalapeno,zucchini,squash,aubergine,pumpa,pumpor,svamp,champinjon,kantarell,sparris,haricots verts,sockerärt,majskolv,fänkål,ingefära,gurkmeja,basilika,persilja,dill,koriander,mynta,timjan,rosmarin,gräslök,oregano,salvia,dragon,örter,groddar,rabarber,pak choi,edamame,blommor,tulpan'],
  ['brod', 'Bröd', 'bröd,limpa,limpor,fralla,frallor,baguett,ciabatta,toast,rostbröd,pitabröd,pita,bagel,bagels,bull,kanelbull,croissant,kaka,kakor,tårta,tårtor,muffin,muffins,wienerbröd,tunnbröd,polarbröd,levain,focaccia,semla,semlor,lussekatt'],
  ['kott', 'Kött och fågel', 'kött,köttfärs,nötfärs,blandfärs,fläskfärs,kycklingfärs,färs,kyckling,kycklingfilé,kycklinglår,kalkon,anka,biff,entrecote,entrecôte,oxfilé,ryggbiff,fläsk,fläskfilé,fläskkarré,karré,kotlett,högrev,grytbit,stek,rostbiff,lamm,revben,revbensspjäll,nötkött,älg,vilt,hamburgare,burgare,kassler,pulled pork'],
  ['chark', 'Chark och pålägg', 'korv,falukorv,prinskorv,grillkorv,chorizo,salami,skinka,skinkor,bacon,sidfläsk,pålägg,leverpastej,pastej,paté,prosciutto,pancetta,pepperoni,köttbull,medvurst,salsiccia,rökt kalkon,julskinka,sylta,isterband,bresaola'],
  ['fisk', 'Fisk och skaldjur', 'fisk,lax,laxfilé,torsk,torskfilé,sej,kolja,rödspätta,makrill,strömming,böckling,räkor,räka,kräftor,krabba,mussla,musslor,skaldjur,bläckfisk,röding,rom,löjrom,stenbitsrom,sill,matjessill,ansjovis,kaviar,gravlax,crabsticks,surimi'],
  ['ost', 'Ost', 'ost,hushållsost,västerbotten,västerbottensost,parmesan,parmesanost,mozzarella,fetaost,feta,halloumi,cheddar,brie,camembert,gorgonzola,ädelost,getost,cream cheese,färskost,philadelphia,riven ost,herrgård,prästost,gouda,ricotta,mascarpone,burrata,mjukost,smältost'],
  ['mejeri', 'Mejeri och ägg', 'mjölk,mellanmjölk,lättmjölk,havredryck,havremjölk,sojamjölk,grädde,vispgrädde,matlagningsgrädde,gräddfil,creme fraiche,crème fraiche,crème fraîche,fraiche,yoghurt,turkisk yoghurt,filmjölk,fil,kefir,kvarg,keso,smör,margarin,bregott,lätta,smörgåsmargarin,ägg,jäst,kesella,risifrutti,pudding,chokladmjölk,iskaffe,smoothie'],
  ['kyl', 'Färdigmat och vegetariskt', 'färdigmat,färdigrätt,tofu,quorn,vegofärs,sojafärs,vegokorv,vegobull,vegoburgare,falafel,hummus,pizzadeg,smördeg,pajdeg,potatissallad,tzatziki,guacamole,färsk pasta,soppa,soppor,pannkak,blodpudding,tempeh,röror,skagenröra'],
  ['skafferi', 'Pasta, ris och konserver', 'pasta,spaghetti,spagetti,makaroner,makaron,penne,fusilli,tagliatelle,lasagneplattor,lasagne,gnocchi,ris,basmatiris,jasminris,risotto,risottoris,arborioris,bulgur,couscous,quinoa,matvete,linser,lins,bönor,böna,kikärt,kikärtor,krossade tomater,hela tomater,finkrossade tomater,passerade tomater,körsbärstomater på burk,tomatpuré,tomatpure,soltorkade tomater,majs,konserv,tonfisk,oliver,oliv,kapris,inlagd gurka,smörgåsgurka,ättiksgurka,saltgurka,inlagda rödbetor,kronärtskock,potatismos,pulvermos,ärtsoppa,gula ärtor,pizzasås,pastasås,pesto,sardiner,ananas på burk'],
  ['varlden', 'Tacos och asiatiskt', 'taco,tacos,tacokrydda,tacosås,tacoskal,tortilla,tortillabröd,tortillas,salsa,nachos,nachochips,tortillachips,nudlar,äggnudlar,risnudlar,nudel,kokosmjölk,kokosgrädde,soja,sojasås,fisksås,ostronsås,hoisin,sweet chili,sriracha,currypasta,curry pasta,sambal,wasabi,nori,rispapper,wok,woksås,teriyaki,sesamolja,tahini,bambuskott,wontonplåtar,naan,naanbröd'],
  ['krydda', 'Kryddor, såser och oljor', 'krydda,kryddor,kryddmix,salt,flingsalt,peppar,svartpeppar,vitpeppar,kryddpeppar,cayennepeppar,chiliflakes,chilipulver,paprikapulver,lökpulver,vitlökspulver,pulver,curry,spiskummin,kummin,kardemumma,kanel,nejlika,nejlikor,lagerblad,muskot,saffran,buljong,fond,sås,ketchup,senap,majonnäs,majonäs,bearnaise,bearnaisesås,dressing,olja,olivolja,rapsolja,solrosolja,vinäger,balsamico,balsamvinäger,ättika,ättiksprit,marinad,grillolja,tabasco,worcestersås,worcestershiresås,sambal oelek,aioli,remoulad,piri piri'],
  ['bak', 'Bakning', 'mjöl,vetemjöl,rågmjöl,dinkelmjöl,grahamsmjöl,mandelmjöl,majsmjöl,maizena,maizenamjöl,potatismjöl,socker,strösocker,farinsocker,florsocker,pärlsocker,vaniljsocker,vanilj,vaniljstång,bakpulver,bikarbonat,torrjäst,sirap,kakao,bakchoklad,blockchoklad,mandelmassa,marsipan,kokosflingor,gelatin,strössel,kristyr,ströbröd,mandelspån,russin,torkade aprikoser,dadlar,sötströ,valnöt,valnötter,pinjenötter,mandel,pumpakärn,pumpakärnor,solroskärn,solroskärnor,sesamfrö,linfrö,chiafrö,frön,vaniljsås,muffinsform,bakform'],
  ['flingor', 'Frukost och knäckebröd', 'flingor,müsli,musli,granola,havregryn,gryn,mannagryn,cornflakes,gröt,knäckebröd,knäcke,skorpa,skorpor,sylt,marmelad,honung,jordnötssmör,nutella,kex,mariekex,digestive,riskakor,majskakor,äppelmos,mos,hallonsylt,lingonsylt,lingon,välling'],
  ['kaffe', 'Kaffe och te', 'kaffe,bryggkaffe,snabbkaffe,espresso,kaffebönor,kaffekapslar,kapslar,te,tepåsar,o\'boy,oboy,chokladdryck,varm choklad,kaffefilter,filter'],
  ['snacks', 'Godis och snacks', 'godis,choklad,chokladkaka,chokladkakor,mjölkchoklad,lakrits,tuggummi,chips,ostbågar,popcorn,jordnötter,jordnöt,cashew,cashewnötter,pistage,pistagenötter,pistaschnötter,nötter,snacks,dipp,dippmix,salta pinnar,saltgodis,lösgodis,halstablett,proteinbar,chokladpudding,pralin,marshmallow,marshmallows'],
  ['dryck', 'Dryck', 'dryck,läsk,cola,coca cola,pepsi,fanta,sprite,loka,ramlösa,mineralvatten,bubbelvatten,vatten,kolsyrat vatten,juice,apelsinjuice,äppeljuice,must,äppelmust,julmust,påskmust,saft,cider,öl,folköl,lättöl,alkoholfri öl,vin,rödvin,vitvin,glögg,energidryck,redbull,red bull,nocco,tonic,ginger ale,zero'],
  ['frys', 'Fryst', 'glass,glasspinn,glasspinnar,glasstrut,fryst,frysta,djupfryst,djupfrysta,pommes,pommes frites,fiskpinnar,fiskpinne,frysgrönsaker,wokgrönsaker,ärtor,gröna ärtor,frysbär,bärmix,fryspizza,pizza,piroger,pirog,vårrullar,is,isbitar,potatisbullar,klyftpotatis,sorbet,panpizza'],
  ['hygien', 'Hygien och apotek', 'tvål,schampo,shampo,balsam,duschkräm,duschtvål,tandkräm,tandborste,tandborstar,tandtråd,munskölj,deodorant,deo,hudkräm,kräm,handkräm,rakhyvel,rakhyvlar,rakblad,raklödder,bindor,tamponger,trosskydd,bomull,bomullspads,tops,plåster,alvedon,ipren,nässpray,vitamin,d-vitamin,handsprit,hårfärg,hårspray,solkräm,kondomer,näsdukar,pappersnäsdukar,servett,våtservetter,tablett'],
  ['stad', 'Städ, papper och hushåll', 'toapapper,toalettpapper,hushållspapper,papper,tvättmedel,sköljmedel,diskmedel,maskindiskmedel,disktablett,disktabletter,maskindisktabletter,spolglans,allrengöring,rengöring,såpa,klorin,fönsterputs,disktrasa,disktrasor,trasa,trasor,svamp till disk,disksvamp,disksvampar,diskborste,soppåse,soppåsar,sopsäck,sopsäckar,påse,påsar,fryspåsar,plastpåsar,plastfolie,folie,aluminiumfolie,bakplåtspapper,smörpapper,servetter,ljus,värmeljus,stearinljus,batteri,batterier,lampa,lampor,glödlampa,glödlampor,tändstickor,tändare,avkalkning,propplösare,fläckborttagning,kalkborttagning,engångstallrikar,tejp,grillkol,tändvätska'],
  ['barn', 'Barn', 'blöj,blöja,blöjor,barnmat,ersättning,modersmjölksersättning,napp,nappar,klämmis,klämmisar,barngröt'],
  ['djur', 'Djur', 'kaninmat,kaninfoder,hö,halm,spån,kutterspån,pellets,kattmat,hundmat,kattsand,katt,hund,hundgodis,kattgodis,djurmat,foder,fågelfrö,fågelmat,talgboll,talgbollar,tuggben,bajspåsar,hundbajspåsar'],
  [INKOP_OVRIGT_, 'Övrigt', '']
]);
var INKOP_MANGD_ = /^(g|gr|gram|kg|kilo|hg|mg|dl|cl|ml|l|liter|msk|tsk|krm|st|stycken|pkt|paket|förp|burk|burkar|flaska|flaskor|ask|askar|klyfta|klyftor|knippe|knippa|kruka|nypa|näve|skiva|skivor|bit|bitar|x|ca|cirka|à|stor|stora|liten|litet|små|färsk|färskt|färska|eko|ekologisk|ekologiska|ekologiskt|gärna|extra)$/;
var INKOP_BOJNING_ = /^(s|n|en|et|t|a|e|r|er|ar|or|na|arna|erna|orna|ens|ets)$/;
var inkopOrd_ = null;

/** Varans namn utan mängd: "2 l Mjölk" och "mjölk 1,5 %" blir "mjölk". Orden delas av mellanslag. */
function inkopNyckel_(t) {
  var hel = String(t).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-zà-öø-ÿ'-]+/g, ' ').trim();
  return hel.split(' ').filter(function (o) { return /[a-zà-öø-ÿ]/.test(o) && !INKOP_MANGD_.test(o); }).join(' ').slice(0, 80) || String(t).toLowerCase().slice(0, 80);
}

/** Hur bra ordet passar varan: helt ord går före slutet av ett sammansatt (vaniljglass = glass), som går före början (laxrygg = lax). 0 = inte alls. */
function inkopTraff_(vara, ord) {
  var b = 0, i = vara.indexOf(ord);
  for (; i >= 0; i = vara.indexOf(ord, i + 1)) {
    var efter = vara.slice(i + ord.length).split(' ')[0], borjar = i === 0 || vara.charAt(i - 1) === ' ';
    var slut = !efter || ord.length > 2 && INKOP_BOJNING_.test(efter), p = 0;
    if (borjar && slut) p = 3000; else if (slut && ord.length > 2) p = 2000; else if (borjar && ord.length > 3) p = 1000;
    if (p) b = Math.max(b, p + ord.length * 10 - efter.length);
  }
  return b;
}

/** Avdelningens id. Det någon själv har flyttat går före orden i INKOP_AVD_. */
function inkopAvdAv_(t, varor) {
  var n = inkopNyckel_(t), bast = 0, svar = INKOP_OVRIGT_;
  if (varor['#' + n]) return varor['#' + n];
  if (/(^| )(djup)?fryst[ae]?( |$)/.test(n)) return 'frys';
  if (!inkopOrd_) {
    inkopOrd_ = [];
    INKOP_AVD_.forEach(function (a) { a[2].split(',').forEach(function (o) { if (o) inkopOrd_.push([o, a[0]]); }); });
  }
  inkopOrd_.forEach(function (o) { var p = inkopTraff_(n, o[0]); if (p > bast) { bast = p; svar = o[1]; } });
  return svar === 'frukt' && /(^| )torkad[et]?( |$)/.test(n) ? 'krydda' : svar;
}

/** Avdelningarna som finns, { id, n }, i grundordning. */
function inkopAvd_(d) {
  var namn = {}, bort = {}, ut = [], egna = d.avdNamn || [];
  egna.forEach(function (x) { namn['#' + x[0]] = x[1]; });
  (d.avdBort || []).forEach(function (x) { bort['#' + x] = 1; });
  INKOP_AVD_.forEach(function (a) { if (!bort['#' + a[0]]) ut.push({ id: a[0], n: namn['#' + a[0]] || a[1] }); delete namn['#' + a[0]]; });
  egna.forEach(function (x) { if (namn['#' + x[0]]) ut.splice(ut.length - 1, 0, { id: x[0], n: x[1] }); });
  return ut;
}

/** Butikens ordning med alla avdelningar som finns, var och en en gång. De som saknas läggs före Övrigt, eller sist. */
function inkopRad_(o, avd) {
  var kvar = {}, ut = [];
  avd.forEach(function (a) { kvar['#' + a.id] = 1; });
  (Array.isArray(o) ? o : []).forEach(function (id) { if (kvar['#' + id]) { ut.push(String(id)); delete kvar['#' + id]; } });
  avd.forEach(function (a) {
    if (!kvar['#' + a.id]) return;
    if (a.id !== INKOP_OVRIGT_ && ut[ut.length - 1] === INKOP_OVRIGT_) ut.splice(ut.length - 1, 0, a.id); else ut.push(a.id);
  });
  return ut;
}

function inkopButiker_(d, avd) {
  return (d.butiker && d.butiker.length ? d.butiker : [{ id: 'butik', n: 'Butiken', o: [] }]).map(function (b) { return { id: b.id, n: b.n, o: inkopRad_(b.o, avd) }; });
}

/** Ändringarna som rör ordningen. null = inte en sådan, annars om något blev annorlunda. */
function inkopOrdna_(d, a) {
  if (['avd', 'butik', 'butikbort', 'valj', 'avdelning', 'avdelningbort'].indexOf(a && a.gor) < 0) return null;
  var fore = JSON.stringify([d.butiker, d.butik, d.avdNamn, d.avdBort, d.varor]), avd = inkopAvd_(d), id = String(a.id || ''), namn = inkopText_(a.n).slice(0, 40);
  function finns(x) { return avd.some(function (y) { return y.id === x; }); }
  if (a.gor === 'avd') {
    var vara = inkopNyckel_(inkopText_(a.t));
    if (!vara || !finns(a.a)) return false;
    d.varor = [[vara, a.a]].concat((d.varor || []).filter(function (v) { return v[0] !== vara; })).slice(0, INKOP_VAROR_);
  } else if (!/^[\w-]{1,40}$/.test(id)) return false;
  else if (a.gor === 'avdelning') {
    if (!namn || !finns(id) && avd.length >= INKOP_AVD_MAX_) return false;
    d.avdNamn = (d.avdNamn || []).filter(function (x) { return x[0] !== id; }).concat([[id, namn]]);
    d.avdBort = (d.avdBort || []).filter(function (x) { return x !== id; });
  } else if (a.gor === 'avdelningbort') {
    if (id === INKOP_OVRIGT_ || !finns(id)) return false;
    d.avdNamn = (d.avdNamn || []).filter(function (x) { return x[0] !== id; });
    if (INKOP_AVD_.some(function (x) { return x[0] === id; })) d.avdBort = (d.avdBort || []).concat([id]);
    d.varor = (d.varor || []).filter(function (v) { return v[1] !== id; });
  } else {
    var b = inkopButiker_(d, avd), i = b.map(function (x) { return x.id; }).indexOf(id);
    if (a.gor === 'butik') {
      if (i < 0 && (!namn || b.length >= INKOP_BUTIKER_)) return false;
      if (i < 0) b.push({ id: id, n: namn, o: inkopRad_(a.o, avd) });
      else { if (namn) b[i].n = namn; if (Array.isArray(a.o)) b[i].o = inkopRad_(a.o, avd); }
    } else if (i < 0) return false;
    else if (a.gor === 'valj') { if ((d.butik || b[0].id) === id) return false; d.butik = id; }
    else { if (b.length < 2) return false; b.splice(i, 1); if (d.butik === id) d.butik = b[0].id; }
    d.butiker = b;
  }
  return JSON.stringify([d.butiker, d.butik, d.avdNamn, d.avdBort, d.varor]) !== fore;
}

/** Till svaret: listan i den valda butikens ordning, varje vara med avdelningens id (a). Inom en avdelning som den skrevs. */
function inkopSorterad_(d, lista) {
  var avd = inkopAvd_(d), butiker = inkopButiker_(d, avd), varor = {}, plats = {}, namn = {};
  var vald = butiker.filter(function (b) { return b.id === d.butik; })[0] || butiker[0];
  (d.varor || []).forEach(function (v) { varor['#' + v[0]] = v[1]; });
  avd.forEach(function (a) { namn['#' + a.id] = a; });
  vald.o.forEach(function (id, i) { plats['#' + id] = i; });
  lista = lista.map(function (p, i) { var a = inkopAvdAv_(p.t, varor); if (!namn['#' + a]) a = INKOP_OVRIGT_; return { id: p.id, t: p.t, a: a, i: i }; })
    .sort(function (x, y) { return plats['#' + x.a] - plats['#' + y.a] || x.i - y.i; });
  lista.forEach(function (p) { delete p.i; });
  return { lista: lista, avd: vald.o.map(function (id) { return namn['#' + id]; }), butiker: butiker, butik: vald.id };
}
