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
 * TAGGAR, KÄLLA, SPARAD, FAVORIT.
 */
var RECEPT_ARK_NAMN_ = 'Recept';
var RECEPT_KOLUMNER_ = ['ID', 'NAMN', 'URL', 'BILD', 'MINUTER', 'PORTIONER', 'INGREDIENSER', 'STEG', 'TAGGAR', 'KÄLLA', 'SPARAD', 'FAVORIT'];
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
  };
}

function receptParse_(s) {
  try { var a = JSON.parse(String(s || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
}

/** Letar upp ett schema.org Recipe i sidans JSON-LD. */
function receptFranHtml_(html) {
  var re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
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

/** Hämtar en receptsida och gör om den till en rad. */
function receptHamta_(url) {
  url = String(url || '').trim();
  var mUrl = /https:\/\/[^\s<>"']+/.exec(url); // en delad text kan innehålla mer än länken
  if (!mUrl) throw httpError_(400, 'Ange en https-länk till ett recept');
  url = mUrl[0].slice(0, 500);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (Savidden Hub receptläsare)' } });
  if (res.getResponseCode() !== 200) throw httpError_(502, 'Sidan svarade ' + res.getResponseCode());
  var blob = res.getBlob();
  if (blob.getBytes().length > 3 * 1024 * 1024) throw httpError_(413, 'Sidan är för stor');
  var r = receptFranHtml_(res.getContentText());
  if (!r) throw httpError_(422, 'Hittade inget recept på sidan (den saknar receptdata)');
  var yld = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
  var taggar = [].concat(r.recipeCategory || [], r.recipeCuisine || [], typeof r.keywords === 'string' ? r.keywords.split(',') : (r.keywords || []));
  return {
    namn: receptText_(r.name, 200) || 'Recept',
    url: url,
    bild: receptBild_(r.image),
    minuter: receptMinuter_(r.totalTime || r.cookTime || r.prepTime),
    portioner: receptText_(yld, 40),
    ingredienser: receptLista_(r.recipeIngredient || r.ingredients, 80, 200),
    steg: receptLista_(receptSteg_(r.recipeInstructions), 60, 1000),
    taggar: receptLista_(taggar, 12, 40).join(', '),
    kalla: url.replace(/^https:\/\/(www\.)?/, '').split('/')[0],
  };
}

/**
 * params.op:
 *  - "lista": alla sparade recept (nyast först).
 *  - "spara": { url } eller { namn, ingredienser, steg } för ett eget recept. Samma länk två gånger = uppdateras.
 *  - "favorit": { id, on }
 *  - "ta_bort": { id }
 */
function feedRecept_(params) {
  params = params && typeof params === 'object' ? params : {};
  var op = String(params.op || 'lista');
  if (['lista', 'spara', 'favorit', 'ta_bort'].indexOf(op) === -1) throw httpError_(400, 'Okänd receptåtgärd');
  var sh = receptBlad_();
  function alla() {
    var last = sh.getLastRow();
    return last > 1 ? sh.getRange(2, 1, last - 1, RECEPT_KOLUMNER_.length).getDisplayValues() : [];
  }
  if (op === 'lista') return { recept: alla().map(receptRad_).reverse() };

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
        taggar: receptText_(params.taggar, 200), kalla: 'eget',
      };
      if (!r.namn) throw httpError_(400, 'Receptet behöver ett namn');
      var i = r.url ? rader.map(function (x) { return x[2]; }).indexOf(r.url) : -1;
      if (i === -1 && rader.length >= RECEPT_MAX_) throw httpError_(413, 'Max ' + RECEPT_MAX_ + ' recept');
      var id = i >= 0 ? ids[i] : String(Date.now());
      var rad = [id, r.namn, r.url, r.bild, r.minuter, r.portioner, JSON.stringify(r.ingredienser), JSON.stringify(r.steg),
        r.taggar, r.kalla, Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd HH:mm'), i >= 0 ? rader[i][11] : ''];
      sh.getRange(i >= 0 ? i + 2 : sh.getLastRow() + 1, 1, 1, rad.length).setNumberFormat('@').setValues([rad]);
      return { recept: receptRad_(rad), nytt: i < 0 };
    }
    var j = ids.indexOf(String(params.id || ''));
    if (j < 0) throw httpError_(404, 'Receptet finns inte');
    if (op === 'favorit') { sh.getRange(j + 2, 12).setNumberFormat('@').setValue(params.on ? '1' : ''); return { id: ids[j], favorit: !!params.on }; }
    sh.deleteRow(j + 2);
    return { id: ids[j], borttaget: true };
  } finally {
    lock.releaseLock();
  }
}
