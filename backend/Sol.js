/**
 * Plattans flik Sol (Niklas 2026-12-20): allt om solcellsinstallationen (Victron) i ett feedblock, include "sol".
 * Blandas aldrig med gårdens el (Tibber): "sparat" = egen el från sol och batteri × timpriset som lasten annars
 * hade kostat (islandCost/islandKwh från Import.js). DC-lasten kommer från vrm_dc_dag och nu-lägets dcTodayKwh.
 * Bara läsning. Cache 10 min.
 */
function feedSol_() {
  var tz = 'Europe/Stockholm';
  var nowPart = readNow_();
  var vrm = nowPart && nowPart.vrm;
  var now = vrm ? {
    pvW: roundTo_(vrm.pvPower, 0), batteryW: roundTo_(vrm.batteryPower, 0), soc: roundTo_(vrm.batterySoc, 0),
    loadW: roundTo_(vrm.consumptionPower, 0), dcW: roundTo_(vrm.dcLoadPower, 0), dcTodayKwh: roundTo_(vrm.dcTodayKwh, 2),
    at: vrm.updatedAt || null
  } : null;
  var hist = cached_('feed:sol1', 600, function () {
    var today = new Date();
    var year = Utilities.formatDate(today, tz, 'yyyy');
    var monthNow = Number(Utilities.formatDate(today, tz, 'M'));
    var dc = {};
    try {
      var sh = sheet_('import', 'vrm_dc_dag');
      var n = sh.getLastRow() - 1;
      if (n > 0) sh.getRange(Math.max(2, n - 90 + 2), 1, Math.min(n, 90), 3).getValues().forEach(function (r) {
        var d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') : String(r[0]);
        dc[d] = { kwh: Number(r[1]) || 0, maxW: Number(r[2]) || 0 };
      });
    } catch (e) { /* DC-bladet saknas än */ }
    var rows = [];
    // Hela året (för årets summor) plus december i fjol om vi är tidigt på året, så att 60 dagar alltid finns.
    var months = [];
    for (var m = 1; m <= monthNow; m++) months.push(year + '-' + ('0' + m).slice(-2));
    if (monthNow <= 2) { var py = String(Number(year) - 1); months.unshift(py + '-11', py + '-12'); }
    months.forEach(function (key) { var p = readPart_('daily/' + key); if (p && p.rows) rows = rows.concat(p.rows); });
    var days = rows.filter(function (r) { return r.solar !== undefined && r.solar !== null; }).map(function (r) {
      var load = vrmLoadKwh_(r);
      var own = (Number(r.solarToHouse) || 0) + (Number(r.batteryToHouse) || 0);
      var price = r.islandKwh ? r.islandCost / r.islandKwh : null;
      return {
        d: r.date, solar: roundTo_(r.solar, 2), load: roundTo_(load, 2), own: roundTo_(own, 2), grid: roundTo_(r.gridToHouse, 2),
        price: roundTo_(price, 3), saved: price !== null ? roundTo_(own * price, 2) : null,
        dc: dc[r.date] ? roundTo_(dc[r.date].kwh, 2) : null, dcMaxW: dc[r.date] ? dc[r.date].maxW : null
      };
    }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    var sum = function (list, k) { return roundTo_(list.reduce(function (a, x) { return a + (Number(x[k]) || 0); }, 0), 2); };   // två decimaler: på vintern är en månad bara några hundra Wh
    var monthKey = year + '-' + ('0' + monthNow).slice(-2);
    var mDays = days.filter(function (x) { return x.d.slice(0, 7) === monthKey; });
    var yDays = days.filter(function (x) { return x.d.slice(0, 4) === year; });
    var best = yDays.reduce(function (a, x) { return !a || x.solar > a.solar ? x : a; }, null);
    return {
      days: days.slice(-60),
      month: { solar: sum(mDays, 'solar'), own: sum(mDays, 'own'), saved: sum(mDays, 'saved'), dc: sum(mDays, 'dc') },
      year: { solar: sum(yDays, 'solar'), own: sum(yDays, 'own'), saved: sum(yDays, 'saved'), best: best ? { d: best.d, solar: best.solar } : null }
    };
  });
  hist.now = now;
  return hist;
}
