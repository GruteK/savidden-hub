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
