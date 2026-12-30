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
