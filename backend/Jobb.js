/**
 * Jobbposter från GK Launchers att göra-lista (Niklas 2026-12-18) till arket "Att göra – jobb" i hubbens
 * Drive-mapp. Bonway Fordonshantering läser arket och gör felrapporter av raderna.
 *
 * Det enda launchern får skriva: rader i just det här arket, nyckel = ID. Kräver FEED_KEY och delar
 * feedens takt (feedRateLimit_). Styr ingen enhet. Värden som börjar med = + - @ skrivs som text.
 *
 * Kolumner: ID (unikt), SKAPAD (ÅÅÅÅ-MM-DD TT:MM), TEXT, REGNR (valfri), sedan FEL, LAMPA,
 * MÄTARSTÄLLNING, KLAR (ÅÅÅÅ-MM-DD TT:MM eller tom), STATUS (Öppen/Klar/Borttagen) och ÄNDRAD.
 * Arkets id sparas i Script Property JOBB_ARK (letas annars upp via namnet, skapas om det saknas).
 */
var JOBB_ARK_NAMN_ = 'Att göra – jobb';
var JOBB_KOLUMNER_ = ['ID', 'SKAPAD', 'TEXT', 'REGNR', 'FEL', 'LAMPA', 'MÄTARSTÄLLNING', 'KLAR', 'STATUS', 'ÄNDRAD'];
var JOBB_MAX_RADER_ = 40;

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
  var sh = ss.getSheets()[0];
  var head = sh.getRange(1, 1, 1, JOBB_KOLUMNER_.length).getValues()[0];
  if (String(head[0]) !== 'ID') {
    sh.getRange(1, 1, 1, JOBB_KOLUMNER_.length).setValues([JOBB_KOLUMNER_]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Allt som text: datum ska stå exakt ÅÅÅÅ-MM-DD TT:MM och ID/regnr/mätare inte bli tal.
    sh.getRange(1, 1, sh.getMaxRows(), JOBB_KOLUMNER_.length).setNumberFormat('@');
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
  // Samma id flera gånger i ett anrop: bara den sista räknas.
  var seen = {};
  rader = rader.reverse().filter(function (r) { if (seen[r[0]]) return false; seen[r[0]] = 1; return true; }).reverse();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var sh = jobbBlad_();
    var last = sh.getLastRow();
    var ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getDisplayValues().map(function (x) { return String(x[0]); }) : [];
    var nya = [];
    rader.forEach(function (row) {
      var i = ids.indexOf(row[0]);
      if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setNumberFormat('@').setValues([row]);
      else { nya.push(row); ids.push(row[0]); }
    });
    if (nya.length) sh.getRange(sh.getLastRow() + 1, 1, nya.length, JOBB_KOLUMNER_.length).setNumberFormat('@').setValues(nya);
    return { ark: sh.getParent().getId(), antal: rader.length };
  } finally {
    lock.releaseLock();
  }
}
