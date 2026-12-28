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
