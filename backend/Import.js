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
