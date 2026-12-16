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

// ===== Http.js =====
/**
 * Gemensam HTTP-hjälp för integrationerna (Tibber, VRM, ...). Loggar aldrig headers eller token.
 *
 * - Omförsök med backoff vid 429, 5xx och nätverksfel (respekterar Retry-After, högst ~20 s totalt).
 * - Fel får en stabil kod per källa: auth | rate_limited | unavailable | bad_response | no_data.
 * - Varje källas senaste lyckade anrop och senaste fel sparas (sourceHealth_) för status-vyn.
 */

var HTTP_MAX_ATTEMPTS_ = 3;
var HTTP_MAX_WAIT_MS_ = 20000;

function fetchJson_(url, options, sourceName) {
  var opts = Object.assign({ muteHttpExceptions: true }, options || {});
  var graphql = !!opts.graphql;
  delete opts.graphql;
  var started = Date.now();
  var lastErr = null;
  for (var attempt = 1; attempt <= HTTP_MAX_ATTEMPTS_; attempt++) {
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
    if (attempt === HTTP_MAX_ATTEMPTS_) break;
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
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var value = fn();
  var str = JSON.stringify(value);
  if (str.length < 90000) cache.put(key, str, ttlSec);
  return value;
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
// Namn får ha bokstäver (även å ä ö é ü), siffror, mellanslag och . _ - , t.ex. "Jessi Lööv".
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
  } catch (e) { /* redan utloggad */ }
  return { ok: true };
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

/** Launcher-feeden: kräver FEED_KEY (minst 32 tecken). Avstängd om den saknas. */
function requireFeedKey_(given) {
  var expected = prop_('FEED_KEY');
  if (!expected || expected.length < 32) throw httpError_(403, 'Feeden är avstängd');
  if (typeof given !== 'string' || !constantTimeEquals_(given, expected)) throw httpError_(401, 'Fel nyckel');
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

/** Läser en partition som vanliga objekt (kolumnformatet avkodas). */
function readPart_(key, archived) {
  return decodePart_(readPartRaw_(key, archived));
}

/** Läser en partition precis som den är sparad (kolumnformat), för att skicka vidare till webbappen. */
function readPartRaw_(key, archived) {
  var f = splitKey_(key, archived);
  var cache = CacheService.getScriptCache();
  var hit = cache.get(f.cacheKey);
  if (hit) return JSON.parse(hit);
  var file = partFile_(f);
  if (!file) return null;
  var text = file.getBlob().getDataAsString('UTF-8');
  if (text.length < 95000) cache.put(f.cacheKey, text, 21600);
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
}

function deletePart_(key, archived) {
  var f = splitKey_(key, archived);
  var it = dataFolder_(f.dir).getFilesByName(f.name);
  while (it.hasNext()) it.next().setTrashed(true);
  CacheService.getScriptCache().removeAll([f.cacheKey, 'id:' + f.cacheKey]);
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
  var raw = CacheService.getScriptCache().get('now') || PropertiesService.getScriptProperties().getProperty('NOW_JSON');
  return raw ? JSON.parse(raw) : null;
}

function writeNow_(obj) {
  var text = JSON.stringify(obj);
  CacheService.getScriptCache().put('now', text, 21600);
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
  /^\/installations\/\d+\/stats$/
];

function vrmGet_(path, query) {
  var allowed = VRM_ALLOWED_PATHS_.some(function (re) { return re.test(path); });
  if (!allowed) throw httpError_(500, 'VRM-sökväg inte tillåten');
  var qs = Object.keys(query || {}).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]);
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
    dataAt: latestTs ? new Date(latestTs * 1000).toISOString() : null, // när anläggningen senast rapporterade
    updatedAt: new Date().toISOString()
  };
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
    var start = end - hours * 3600;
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
  });
}

// ===== Import.js =====
/**
 * Importjobb. Körs av tidsstyrda triggers (installeras av installera()).
 * Allt här LÄSER från Tibber/VRM och SKRIVER bara till dina egna Sheets/JSON-filer i Drive.
 */

/** Installerar triggers. Körs av installera(). */
function setupTriggers_() {
  var handlers = ['jobImport', 'jobRefreshNow', 'jobArchive', 'jobGithubUpdate', 'jobTick', 'jobBackfillOnce'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('jobImport').timeBased().everyHours(1).nearMinute(10).create();
  // En gemensam 5-minuterstrigger för nu-läge och GitHub-koll (halverar antalet körningar).
  ScriptApp.newTrigger('jobTick').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('jobArchive').timeBased().onMonthDay(1).atHour(3).create();
  return 'import varje timme, nu-läge och GitHub-koll var 5:e minut, arkivering den 1:a varje månad';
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
  if (new Date().getHours() === 3) { try { pruneSessions_(); } catch (e) { /* inte kritiskt */ } }
  withLock_('import', function () {
    var h = importHourly_(48);
    var d = importDaily_(3);
    islandBackfillOnce_();
    importPrices_();
    return h + ' timmar, ' + d + ' dagar';
  });
}

function jobRefreshNow() {
  try { refreshNow_(); } catch (err) { logJob_('nu', 'FEL', err.message); }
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
  var slim = function (x) { return { t: x.startsAt, p: num_(x.total), l: x.level || null }; };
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
 * Vad det kostade att driva ösystemets last (frysar och djurstuga) per dag, om den el hade köpts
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
  var obj = { key: 'now', version: new Date().toISOString(), vrm: vrm, vrmError: vrmError, vrmErrorCode: vrmErrorCode };
  writeNow_(obj);
  try { checkAlerts_(obj); } catch (err) { console.error('Larmkontroll: ' + err.message); }
  return obj;
}

/* ---------- Arkivering ---------- */

function archive_() {
  var cutoff = Utilities.formatDate(new Date(Date.now() - archiveDays_() * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd');
  var moved = 0;
  ['tibber_timme', 'tibber_priser', 'vrm_dag', 'vrm_timme'].forEach(function (name) { moved += archiveSheetRows_(name, cutoff); });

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

  var prices = readPart_('prices');
  if (!prices || !prices.today.length || !isToday_(prices.today[0].t)) importPrices_();
  var index = readIndex_();

  var wanted = ['prices'];
  var today = new Date();
  for (var d = 0; d < hourlyDays; d++) {
    wanted.push('hourly/' + Utilities.formatDate(new Date(today.getTime() - d * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'));
  }
  for (var m = 0; m < dailyMonths; m++) {
    var dt = new Date(today.getFullYear(), today.getMonth() - m, 1);
    wanted.push('daily/' + Utilities.formatDate(dt, 'Europe/Stockholm', 'yyyy-MM'));
  }

  var changed = {};
  wanted.forEach(function (key) {
    var version = index.parts[key];
    if (!version || have[key] === version) return;
    // fmt 2: webbappen förstår kolumnformatet och får filen som den är (mindre svar)
    var part = params.fmt === 2 ? readPartRaw_(key) : readPart_(key);
    if (part) changed[key] = part;
  });
  var res = { indexVersion: index.version || null, keys: wanted.filter(function (k) { return index.parts[k]; }), changed: changed };
  if (params.withNow) res.now = apiNow_(); // startanrop: nu-läget i samma svar
  return res;
}

/**
 * Läget just nu (litet). Uppdateras av trigger var 5:e minut. Hämtas bara direkt om triggern
 * uppenbarligen inte hunnit (äldre än 6 min), så att vanliga anrop aldrig väntar på VRM.
 */
function apiNow_() {
  var now = readNow_();
  if (!now || Date.now() - Date.parse(now.version) > 360000) now = refreshNow_();
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  return { version: now.version, vrm: now.vrm, vrmError: now.vrmError, price: currentPrice_(prices) };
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

// ===== Status.js =====
/**
 * Statusvy för ägaren: hur mår integrationerna och jobben? Bara läsning, inga hemligheter.
 * Används av åtgärden "status" (kräver inloggning).
 */

var STATUS_SOURCES_ = ['Tibber', 'VRM'];

function apiStatus_() {
  var props = PropertiesService.getScriptProperties();
  var sources = {};
  STATUS_SOURCES_.forEach(function (s) {
    var h = sourceHealth_(s);
    sources[s] = {
      configured: s === 'Tibber' ? !!props.getProperty('TIBBER_TOKEN')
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

var FEED_MAX_PER_HOUR_ = 60;
var FEED_STALE_MS_ = 10 * 60000;

/** 60 anrop per timme och nyckel, räknat i CacheService per timfönster. */
function feedRateLimit_() {
  var cache = CacheService.getScriptCache();
  var key = 'feed:rate:' + Math.floor(Date.now() / 3600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > FEED_MAX_PER_HOUR_) throw httpError_(429, 'För många anrop, vänta en stund');
  cache.put(key, String(n), 3700);
}

/** v saknas = gamla platta formatet (bakåtkompatibelt). */
function feedSummary_(params) {
  params = params && typeof params === 'object' ? params : {};
  if (Number(params.v) !== 1) return apiSummary_();
  var include = Array.isArray(params.include) ? params.include : [];
  var opts = {};
  ['month', 'hours', 'vrm', 'tibber', 'history', 'cards'].forEach(function (k) { opts[k] = include.indexOf(k) >= 0; });
  var data = feedBuildV1_(opts);
  if (params.since && params.since === data.version) return { notModified: true, version: data.version };
  return data;
}

function feedBuildV1_(opts) {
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
    stale: !asOf || Date.now() - Date.parse(asOf) > FEED_STALE_MS_,
    price: pricesFresh ? feedPrice_(prices) : null,
    // Gården (Tibbers mätare). Victron ingår aldrig här.
    today: feedDay_(dayRow_(month, todayStr)),
    yesterday: feedDayShort_(dayRow_(yMonth, yStr)),
    // Victron: liten fristående anläggning för frysar och djurstugan. Egna siffror, blandas aldrig med gården.
    victron: {
      name: 'Frysar och djurstuga',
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
    return activeAlerts_().map(function (a) {
      return { id: ids[a.id] || String(a.id || ''), level: levels[a.level] || 'info', text: String(a.msg || '').slice(0, 200), since: a.since || null };
    }).filter(function (a) { return a.text; }).sort(function (x, y) { return rank[x.level] - rank[y.level]; });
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
    var text = JSON.stringify({ at: new Date().toISOString(), d: out });
    CacheService.getScriptCache().put('feed:diag', text, 21600);
    if (text.length < 8000) PropertiesService.getScriptProperties().setProperty('FEED_DIAG', text);
  } catch (e) { /* diagnostiken är bara extra */ }
}

function feedReadDiag_() {
  var raw = CacheService.getScriptCache().get('feed:diag') || PropertiesService.getScriptProperties().getProperty('FEED_DIAG');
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

function launcherHook_(op, extra) {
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
  if (!body.ok) throw httpError_(502, body.error === 'bad key' ? 'Launcherns backend godtog inte nyckeln'
    : body.error === 'unknown op' ? 'Launcherns backend är för gammal: tryck Publicera backend på admin-sidan' : 'Launcherns backend: ' + body.error);
  return op === 'pairHub' ? { paired: !!body.paired } : launcherBuildView_(body.build);
}

/** Bara det webben visar. */
function launcherBuildView_(b) {
  b = b || {};
  return {
    configured: true,
    run: b.run ? { number: b.run.number, status: b.run.status, conclusion: b.run.conclusion, updated: b.run.updated, url: b.run.url } : null,
    ahead: b.ahead === undefined ? null : b.ahead,
    pending: (b.pending || []).slice(0, 10),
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
  return launcherHook_('build');
}

// ===== Alerts.js =====
/**
 * Larm för Victron-anläggningen (frysar, värme och kameror i djurstugan). Bara läsning:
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
      'Djurstugans batteri är ' + Math.round(soc) + ' %' + (v.batteryPower !== null && v.batteryPower < 0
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
 *  - Ändringar kräver dessutom att ägaren bekräftat sitt lösenord de senaste 10 minuterna (adminUnlock), så att en
 *    stulen enhetsnyckel inte räcker för att byta lösenord eller nycklar. Felaktiga lösenord räknas i samma spärr
 *    som inloggningen.
 *  - Nycklar kan bara skrivas, aldrig läsas tillbaka: sidan får veta om en nyckel är satt och dess sista 4 tecken.
 *  - Bara nycklarna i ADMIN_KEYS_ kan ändras. Ägare, kodversion, deployment och liknande kan inte ändras härifrån.
 *  - Varje ändring loggas (vem, vad, när) i fliken logg i Import-bladet. Värden loggas aldrig.
 */
var ADMIN_UNLOCK_SECONDS_ = 600;

var ADMIN_KEYS_ = Object.freeze({
  TIBBER_TOKEN: { label: 'Tibber-token', secret: true, re: /^[\w.-]{20,200}$/, required: true },
  TIBBER_HOME_ID: { label: 'Tibber hem-id (valfritt)', re: /^[0-9a-f-]{36}$/i },
  VRM_TOKEN: { label: 'VRM-token (läsbehörig användare)', secret: true, re: /^[\w.-]{20,300}$/, required: true },
  VRM_INSTALLATION_ID: { label: 'VRM installations-id', re: /^\d{1,12}$/, required: true },
  FEED_KEY: { label: 'Nyckel för launcher-feeden', secret: true, re: /^\S{32,200}$/, generate: true },
  GITHUB_TOKEN: { label: 'GitHub-token (bara läsrätt)', secret: true, re: /^(github_pat_|ghp_)[\w]{20,300}$/ },
  LAUNCHER_ADMIN_URL: { label: 'GK Launchers admin-backend', re: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/ },
  LAUNCHER_BUILD_KEY: { label: 'Byggnyckel till GK Launcher', secret: true, re: /^\S{32,200}$/ }
});

function adminSessionKey_(session) { return 'admin:ok:' + session.key; }

function requireAdminUnlocked_(session) {
  requireOwner_(session);
  if (!CacheService.getScriptCache().get(adminSessionKey_(session))) {
    throw httpError_(403, 'Bekräfta ditt lösenord först');
  }
}

function adminAudit_(session, text) {
  logJob_('admin', 'ÄNDRING', session.user + ': ' + text);
}

/** Bekräfta ägarens lösenord. Låser upp ändringar i 10 minuter för den här enheten. */
function apiAdminUnlock_(session, params) {
  requireOwner_(session);
  var cache = CacheService.getScriptCache();
  var attempt = reserveLoginAttempt_(cache, session.user);
  var stored = prop_('HUB_HASH_' + session.user);
  var given = typeof params.password === 'string' && params.password.length <= 200 ? params.password : '';
  var parts = stored ? stored.split(':') : [DUMMY_SALT_, ''];
  if (!stored || !given || !constantTimeEquals_(passwordHash_(parts[0], given), parts[1])) {
    if (attempt.user >= LOCK_MAX_FAILS_) logJob_('admin', 'SPÄRR', session.user + ': för många felaktiga lösenord i inställningarna');
    Utilities.sleep(800);
    throw httpError_(403, 'Fel lösenord'); // inte 401: då loggar webbsidan ut enheten
  }
  cache.remove('login:fails:' + session.user);
  cache.put(adminSessionKey_(session), '1', ADMIN_UNLOCK_SECONDS_);
  return { unlockedFor: ADMIN_UNLOCK_SECONDS_ };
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
  var unlocked = !!CacheService.getScriptCache().get(adminSessionKey_(session));
  return { users: users, keys: keys, unlocked: unlocked, me: session.user };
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
    if (!def.re.test(value)) throw httpError_(400, def.label + ': värdet ser inte rätt ut');
    props.setProperty(key, value);
    what = 'ändrade ' + key;
  }
  // Rensa cachade svar som byggts med den gamla nyckeln
  CacheService.getScriptCache().removeAll(['tibber:homeId', 'tibber:prices', 'vrm:diag']);
  adminAudit_(session, what);
  return apiAdminOverview_(session);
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

function jobGithubUpdate() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var result = githubUpdate_(false);
    if (result) logJob_('github', 'OK', result);
  } catch (err) {
    logJob_('github', 'FEL', err.message);
  } finally {
    lock.releaseLock();
  }
}

/** Returnerar en text om något uppdaterades, annars null. */
function githubUpdate_(force) {
  var props = PropertiesService.getScriptProperties();
  var commit = ghGet_('/repos/' + GH_REPO_ + '/commits/' + GH_BRANCH_, 'GH_ETAG_COMMIT');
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
  if (!force && Date.now() - when < GH_QUIET_MS_) return null; // nästa körning tar den

  var tree = ghGet_('/repos/' + GH_REPO_ + '/git/trees/' + sha + '?recursive=1');
  var blobs = {};
  (tree.tree || []).forEach(function (t) {
    if (t.type === 'blob' && t.path.indexOf(GH_DIR_) === 0 && /^[A-Za-z0-9_-]+\.(js|json)$/.test(t.path.slice(GH_DIR_.length))) {
      blobs[t.path.slice(GH_DIR_.length)] = t.sha;
    }
  });
  if (!force && props.getProperty('GITHUB_BLOBS') === JSON.stringify(blobs)) {
    props.setProperty('GITHUB_SHA', sha);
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

// ===== Main.js =====
/**
 * Savidden Hub backend. Ett JSON-API som läser data. Ägaren kan dessutom ändra användare och nycklar (Admin.js).
 *
 * Säkerhetsprinciper:
 *  - Varje anrop utom "login" och "summary" kräver en giltig enhetsnyckel (se Auth.js).
 *  - "summary" kräver FEED_KEY och returnerar bara en liten sammanfattning.
 *  - Endast åtgärderna i OWNER_ACTIONS_ finns. Det finns ingen åtgärd som styr någon enhet.
 *  - Interna funktioner slutar på "_" så att de inte kan köras som publika funktioner.
 */

var OWNER_ACTIONS_ = Object.freeze({
  me: function (params, session) { return { user: session.user, device: session.device, owner: session.user === hubOwner_() }; },
  logout: function (params, session, req) { return logout_(req.token); },
  now: function () { return apiNow_(); },
  sync: function (params) { return apiSync_(params); },
  archive: function (params) { return apiArchive_(params); },
  archiveIndex: function () { return apiArchiveIndex_(); },
  vrmCodes: function () { return vrmCodes_(); },
  status: function () { return apiStatus_(); },
  // Bygg APK till GK Launcher (bara ägaren, se Launcher.js). Styr ingen enhet.
  launcherBuildStatus: function (params, session) { return apiLauncherBuildStatus_(session); },
  launcherBuild: function (params, session) { return apiLauncherBuild_(session); },
  launcherPair: function (params, session) { return apiLauncherPair_(session, params); },
  // Inställningar: användare och nycklar (bara ägaren, ändringar kräver bekräftat lösenord, se Admin.js)
  adminOverview: function (params, session) { return apiAdminOverview_(session); },
  adminUnlock: function (params, session) { return apiAdminUnlock_(session, params); },
  adminSetUser: function (params, session) { return apiAdminSetUser_(session, params); },
  adminDeleteUser: function (params, session) { return apiAdminDeleteUser_(session, params); },
  adminLogoutUser: function (params, session) { return apiAdminLogoutUser_(session, params); },
  adminSetKey: function (params, session) { return apiAdminSetKey_(session, params); },
  adminLog: function (params, session) { return apiAdminLog_(session); }
});

function doGet() {
  // Hälsokontroll. Avslöjar inga data.
  return json_({ ok: true, service: 'savidden-hub' });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (body.length > 10000) throw httpError_(413, 'För stort anrop');
    var req = body ? JSON.parse(body) : {};
    var action = String(req.action || '');

    if (action === 'login') {
      return json_({ ok: true, data: login_(req.username, req.password, req.device) });
    }
    if (action === 'summary') {
      requireFeedKey_(req.feedKey);
      feedRateLimit_();
      return json_({ ok: true, data: feedSummary_(req.params) });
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
