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
  var data = feedBuildV1_(include.indexOf('month') >= 0, include.indexOf('hours') >= 0);
  if (params.since && params.since === data.version) return { notModified: true, version: data.version };
  return data;
}

function feedBuildV1_(withMonth, withHours) {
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
    now: vrm ? {
      soc: roundTo_(vrm.batterySoc, 0),
      batteryW: roundTo_(vrm.batteryPower, 0),
      pvW: roundTo_(vrm.pvPower, 0),
      loadW: roundTo_(vrm.consumptionPower, 0),
      gridW: roundTo_(vrm.gridPower, 0)
    } : null,
    price: pricesFresh ? feedPrice_(prices) : null,
    today: feedDay_(dayRow_(month, todayStr)),
    yesterday: feedDayShort_(dayRow_(yMonth, yStr)),
    errors: {
      vrm: nowPart && nowPart.vrmError ? feedError_(nowPart.vrmError, nowPart.vrmErrorCode)
        : (!nowPart ? { code: 'no_data', msg: 'Inget nu-läge sparat än' } : null),
      tibber: pricesFresh ? null : { code: 'no_data', msg: 'Dagens priser saknas' }
    }
  };
  if (withHours) {
    var hourly = readPart_('hourly/' + todayStr) || { rows: [] };
    out.today.hours = hourly.rows.map(function (r) {
      return { h: Utilities.formatDate(new Date(r.from), tz, 'HH'), kwh: roundTo_(r.kwh, 1), kr: roundTo_(r.cost, 2) };
    });
  }
  if (withMonth) {
    var sum = function (f) {
      var vals = month.rows.map(f).filter(function (v) { return v !== null && v !== undefined; });
      return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
    };
    out.month = {
      usedKwh: roundTo_(sum(function (r) { return houseKwh_(r); }), 1),
      costKr: roundTo_(sum(function (r) { return r.cost; }), 2),
      solarKwh: roundTo_(sum(function (r) { return r.solar; }), 1),
      days: month.rows.map(function (r) {
        return { d: r.date, solar: roundTo_(r.solar, 1), used: roundTo_(houseKwh_(r), 1), kr: roundTo_(r.cost, 2) };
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

/** Husets förbrukning: från VRM-flödena om de finns, annars Tibbers köpta kWh. */
function houseKwh_(r) {
  var parts = [r.solarToHouse, r.batteryToHouse, r.gridToHouse];
  if (parts.every(function (v) { return v === null || v === undefined; })) return r.kwh === undefined ? null : r.kwh;
  return parts.reduce(function (a, v) { return a + (Number(v) || 0); }, 0);
}

function feedDay_(r) {
  var used = houseKwh_(r);
  var own = (Number(r.solarToHouse) || 0) + (Number(r.batteryToHouse) || 0);
  var gridParts = [r.gridToHouse, r.gridToBattery].filter(function (v) { return v !== null && v !== undefined; });
  return {
    solarKwh: roundTo_(r.solar, 1),
    usedKwh: roundTo_(used, 1),
    gridKwh: roundTo_(r.kwh !== undefined && r.kwh !== null ? r.kwh
      : (gridParts.length ? gridParts.reduce(function (a, b) { return a + Number(b); }, 0) : null), 1),
    soldKwh: roundTo_(r.soldKwh, 1),
    costKr: roundTo_(r.cost, 2),
    profitKr: roundTo_(r.profit, 2),
    selfPct: used && r.gridToHouse !== undefined && r.gridToHouse !== null ? Math.round(own / used * 100) : null
  };
}

function feedDayShort_(r) {
  return { solarKwh: roundTo_(r.solar, 1), usedKwh: roundTo_(houseKwh_(r), 1), costKr: roundTo_(r.cost, 2) };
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
