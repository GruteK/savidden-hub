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
