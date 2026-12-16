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
/** Gemensam HTTP-hjälp. Loggar aldrig headers eller token. */
function fetchJson_(url, options, sourceName) {
  var opts = Object.assign({ muteHttpExceptions: true }, options || {});
  var res = UrlFetchApp.fetch(url, opts);
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    throw httpError_(502, sourceName + ' svarade ' + code);
  }
  return JSON.parse(res.getContentText());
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
var USER_RE_ = /^[a-z0-9._-]{2,30}$/;
var DUMMY_SALT_ = '00000000000000000000000000000000';

function normalizeUser_(name) {
  return typeof name === 'string' ? name.trim().toLowerCase() : '';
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
    if (!USER_RE_.test(user)) throw httpError_(500, k + ': namnet får bara ha a-z, 0-9, . _ - (2–30 tecken)');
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

/** Loggar ut alla enheter för en användare, även de som ligger i cachen. */
function logoutUser_(props, user) {
  var all = props.getProperties(), keys = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    var s; try { s = JSON.parse(all[k]); } catch (e) { s = {}; }
    if (sessionUser_(s) === user) { props.deleteProperty(k); keys.push(k); }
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
  return sh;
}

/** Uppdaterar rader med samma nyckel (kolumn A) och lägger till nya i slutet. */
function upsertSheet_(name, rows) {
  if (!rows.length) return 0;
  var sh = sheet_('import', name);
  var last = sh.getLastRow();
  var keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
  var index = {};
  keys.forEach(function (k, i) { index[k] = i + 2; });
  var append = [];
  rows.forEach(function (row) {
    var rowNum = index[String(row[0])];
    if (rowNum) sh.getRange(rowNum, 1, 1, row.length).setValues([row]);
    else append.push(row);
  });
  if (append.length) sh.getRange(sh.getLastRow() + 1, 1, append.length, append[0].length).setValues(append);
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
  values.forEach(function (r) { (String(r[0]) < cutoffIso ? old : keep).push(r); });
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
 *   data/prices.json, data/now.json
 *   data/index.json               { parts: { "hourly/2026-12-16": "<version>", ... } }
 *   data/arkiv/...                samma struktur för arkiverade partitioner
 * En partition skrivs bara om dess innehåll faktiskt ändrats, och då får den en ny version.
 * Klienten skickar vilka versioner den har och får bara tillbaka ändrade partitioner.
 */

var PART_KEY_RE_ = /^(hourly\/\d{4}-\d{2}-\d{2}|daily\/\d{4}-\d{2}|prices|now)$/;

function dataFolder_(path) {
  var folder = childFolder_(DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true)), 'data');
  String(path || '').split('/').filter(String).forEach(function (p) { folder = childFolder_(folder, p); });
  return folder;
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function splitKey_(key, archived) {
  if (!PART_KEY_RE_.test(key) && key !== 'index' && key !== 'arkiv-index') throw httpError_(400, 'Ogiltig partition');
  var parts = key.split('/');
  var name = parts.pop() + '.json';
  var dir = (archived ? 'arkiv/' : '') + parts.join('/');
  return { dir: dir, name: name, cacheKey: 'json:' + dir + '/' + name };
}

function readPart_(key, archived) {
  var f = splitKey_(key, archived);
  var cache = CacheService.getScriptCache();
  var hit = cache.get(f.cacheKey);
  if (hit) return JSON.parse(hit);
  var it = dataFolder_(f.dir).getFilesByName(f.name);
  if (!it.hasNext()) return null;
  var text = it.next().getBlob().getDataAsString('UTF-8');
  if (text.length < 95000) cache.put(f.cacheKey, text, 21600);
  return JSON.parse(text);
}

function writePart_(key, obj, archived) {
  var f = splitKey_(key, archived);
  var text = JSON.stringify(obj);
  var folder = dataFolder_(f.dir);
  var it = folder.getFilesByName(f.name);
  if (it.hasNext()) it.next().setContent(text);
  else folder.createFile(f.name, text, 'application/json');
  var cache = CacheService.getScriptCache();
  if (text.length < 95000) cache.put(f.cacheKey, text, 21600); else cache.remove(f.cacheKey);
}

function deletePart_(key, archived) {
  var f = splitKey_(key, archived);
  var it = dataFolder_(f.dir).getFilesByName(f.name);
  while (it.hasNext()) it.next().setTrashed(true);
  CacheService.getScriptCache().remove(f.cacheKey);
}

/**
 * Slår ihop inkommande rader med partitionens rader (på `rowKey`) och skriver BARA om något ändrats.
 * Returnerar true om partitionen ändrades.
 */
function upsertPart_(key, incoming, rowKey, index) {
  var existing = readPart_(key) || { key: key, rows: [] };
  var merged = mergeRows_(existing.rows, incoming, rowKey);
  if (JSON.stringify(merged) === JSON.stringify(existing.rows)) return false;
  return setPart_(key, { rows: merged }, index);
}

/** Skriver en partition om innehållet skiljer sig och uppdaterar index (index skrivs av anroparen). */
function setPart_(key, content, index) {
  var existing = readPart_(key);
  if (existing) {
    var a = Object.assign({}, existing); delete a.version; delete a.key;
    if (JSON.stringify(a) === JSON.stringify(content)) return false;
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

// ===== Tibber.js =====
/**
 * Tibber-klient. Skickar ENDAST GraphQL-queries. Mutationer och subscriptions avvisas
 * innan något skickas, så klienten kan inte ändra något i Tibber.
 */
var TIBBER_URL_ = 'https://api.tibber.com/v1-beta/gql';

function tibberQuery_(query, variables) {
  if (/\bmutation\b/i.test(query) || /^\s*subscription\b/i.test(query)) {
    throw httpError_(500, 'Endast läsande Tibber-queries är tillåtna');
  }
  var json = fetchJson_(TIBBER_URL_, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + prop_('TIBBER_TOKEN', true) },
    payload: JSON.stringify({ query: query, variables: variables || {} })
  }, 'Tibber');
  if (json.errors && json.errors.length) {
    throw httpError_(502, 'Tibber: ' + json.errors.map(function (e) { return e.message; }).join('; '));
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
      data = tibberQuery_(q('priceInfo(resolution: QUARTER_HOURLY)'), { id: tibberHomeId_() });
    } catch (err) {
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
        { id: id, last: last }
      ).viewer.home.production || prod;
    } catch (err) { /* Ingen försäljning via Tibber */ }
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
        raw: r.rawValue, value: r.formattedValue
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
 * Energiflöden i kWh per dag. VRM-koder:
 *  Pc sol->hus, Pb sol->batteri, Pg sol->nät, Gc nät->hus, Gb nät->batteri, Bc batteri->hus, Bg batteri->nät
 */
function vrmDailyRange_(days) {
  days = Math.max(1, Math.min(Number(days) || 30, 400));
  return cached_('vrm:daily:' + days, 1800, function () {
    var end = Math.floor(Date.now() / 1000);
    var start = end - days * 86400;
    var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
      type: 'kwh', interval: 'days', start: start, end: end
    });
    var rec = json.records || {};
    var byDay = {};
    Object.keys(rec).forEach(function (code) {
      if (!Array.isArray(rec[code])) return;
      rec[code].forEach(function (pt) {
        var day = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', 'yyyy-MM-dd');
        byDay[day] = byDay[day] || {};
        byDay[day][code] = (byDay[day][code] || 0) + Number(pt[1] || 0);
      });
    });
    return Object.keys(byDay).sort().map(function (day) {
      var d = byDay[day], g = function (k) { return d[k] || 0; };
      return {
        date: day,
        solar: g('Pc') + g('Pb') + g('Pg'),
        solarToHouse: g('Pc'),
        solarToBattery: g('Pb'),
        solarToGrid: g('Pg'),
        gridToHouse: g('Gc'),
        gridToBattery: g('Gb'),
        batteryToHouse: g('Bc'),
        batteryToGrid: g('Bg')
      };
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
  var handlers = ['jobImport', 'jobRefreshNow', 'jobArchive', 'jobGithubUpdate', 'jobBackfillOnce'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (handlers.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('jobImport').timeBased().everyHours(1).nearMinute(10).create();
  ScriptApp.newTrigger('jobRefreshNow').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('jobArchive').timeBased().onMonthDay(1).atHour(3).create();
  ScriptApp.newTrigger('jobGithubUpdate').timeBased().everyMinutes(5).create();
  return 'import varje timme, nu-läge och GitHub-koll var 5:e minut, arkivering den 1:a varje månad';
}

/** Hämtar historik bakåt i tiden. Startas automatiskt en gång av installera(). */
function jobBackfillOnce() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'jobBackfillOnce') ScriptApp.deleteTrigger(t);
  });
  withLock_('backfill', function () {
    importHourly_(744);
    importDaily_(Math.min(archiveDays_(), 365));
    importPrices_();
    refreshNow_();
    return 'Historik hämtad';
  });
}

function jobImport() {
  if (new Date().getHours() === 3) { try { pruneSessions_(); } catch (e) { /* inte kritiskt */ } }
  withLock_('import', function () {
    var h = importHourly_(48);
    var d = importDaily_(3);
    importPrices_();
    return h + ' timmar, ' + d + ' dagar';
  });
}

function jobRefreshNow() {
  try { refreshNow_(); } catch (err) { logJob_('nu', 'FEL', err.message); }
}

function jobArchive() {
  withLock_('arkiv', function () { return archive_(); });
}

function withLock_(job, fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { logJob_(job, 'HOPPAD', 'Annat jobb körs'); return; }
  try {
    logJob_(job, 'OK', fn());
  } catch (err) {
    logJob_(job, 'FEL', err.message);
    throw err;
  } finally {
    lock.releaseLock();
  }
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
  var index = readIndex_();
  var changed = 0;
  groupBy_(rows, function (r) { return r.from.slice(0, 10); }).forEach(function (g) {
    if (upsertPart_('hourly/' + g.key, g.rows, 'from', index)) changed++;
  });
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

function importPrices_() {
  CacheService.getScriptCache().remove('tibber:prices');
  var p = tibberPrices_();
  var now = new Date();
  upsertSheet_('tibber_priser', p.today.concat(p.tomorrow).map(function (x) {
    return [x.startsAt, num_(x.total), num_(x.energy), num_(x.tax), x.level || '', now];
  }));
  var slim = function (x) { return { t: x.startsAt, p: num_(x.total), l: x.level || null }; };
  var index = readIndex_();
  setPart_('prices', { today: p.today.map(slim), tomorrow: p.tomorrow.map(slim) }, index);
  saveIndex_(index);
}

function refreshNow_() {
  var prices = readPart_('prices');
  if (!prices || !prices.today.length || !isToday_(prices.today[0].t)) importPrices_();
  var vrm = null, vrmError = null;
  try { vrm = vrmNow_(); } catch (err) { vrmError = err.message; }
  var obj = { key: 'now', version: new Date().toISOString(), vrm: vrm, vrmError: vrmError };
  writePart_('now', obj);
  return obj;
}

/* ---------- Arkivering ---------- */

function archive_() {
  var cutoff = Utilities.formatDate(new Date(Date.now() - archiveDays_() * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd');
  var moved = 0;
  ['tibber_timme', 'tibber_priser', 'vrm_dag'].forEach(function (name) { moved += archiveSheetRows_(name, cutoff); });

  // Partitioner som helt ligger före cutoff flyttas till data/arkiv/ (dagar: före cutoff, månader: före cutoff-månaden)
  var index = readIndex_(), arkiv = readIndex_(true), parts = 0;
  Object.keys(index.parts).forEach(function (key) {
    var m = /^(hourly|daily)\/(.+)$/.exec(key);
    if (!m) return;
    var old = m[1] === 'hourly' ? m[2] < cutoff : m[2] < cutoff.slice(0, 7);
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
    var part = readPart_(key);
    if (part) changed[key] = part;
  });
  return { indexVersion: index.version || null, keys: wanted.filter(function (k) { return index.parts[k]; }), changed: changed };
}

/** Läget just nu (litet). Uppdateras av trigger var 5:e minut, eller direkt om det är äldre än 2 min. */
function apiNow_() {
  var now = readPart_('now');
  if (!now || Date.now() - Date.parse(now.version) > 120000) now = refreshNow_();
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
  var future = slots.filter(function (p) { return Date.parse(p.t) + 3600000 > Date.now(); });
  if (future.length < 2) return null;
  var stepMin = (Date.parse(future[1].t) - Date.parse(future[0].t)) / 60000 || 60;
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
 * Savidden Hub backend. Ett JSON-API som BARA läser data.
 *
 * Säkerhetsprinciper:
 *  - Varje anrop utom "login" och "summary" kräver en giltig enhetsnyckel (se Auth.js).
 *  - "summary" kräver FEED_KEY och returnerar bara en liten sammanfattning.
 *  - Endast åtgärderna i OWNER_ACTIONS_ finns. Det finns ingen åtgärd som styr någon enhet.
 *  - Interna funktioner slutar på "_" så att de inte kan köras som publika funktioner.
 */

var OWNER_ACTIONS_ = Object.freeze({
  me: function (params, session) { return { user: session.user, device: session.device }; },
  logout: function (params, session, req) { return logout_(req.token); },
  now: function () { return apiNow_(); },
  sync: function (params) { return apiSync_(params); },
  archive: function (params) { return apiArchive_(params); },
  archiveIndex: function () { return apiArchiveIndex_(); },
  vrmCodes: function () { return vrmCodes_(); }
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
      return json_({ ok: true, data: apiSummary_() });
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
