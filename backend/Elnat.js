/**
 * Elen in från nätet (Niklas 2027-01-01: "varning för när inkommande el från nätet är svajigt eller orimligt lågt").
 * Mäts av växelriktaren där nätet går in i solcellsinstallationen: spänning (VRM-koden IV1) och frekvens (IF1). Bara läsning.
 */
var ELNAT_DAGAR_ = Object.freeze({ 1: '15mins', 7: '15mins', 30: 'hours' });

/** VRM:s historik: { v: [[ms, snitt, lägst, högst]], hz: [...] }, äldst först. */
function elnatHistorik_(start, end, interval) {
  var rec = vrmGet_('/installations/' + vrmSite_() + '/stats', {
    type: 'custom', 'attributeCodes[]': ['IV1', 'IF1'], interval: interval, start: start, end: end
  }).records || {};
  var serie = function (kod, dec) {
    return (Array.isArray(rec[kod]) ? rec[kod] : []).filter(function (p) { return p && p[1] !== null && p[1] !== undefined; }).map(function (p) {
      return [Number(p[0])].concat([p[1], p[2], p[3]].map(function (x) { return x === null || x === undefined ? null : roundTo_(Number(x), dec); }));
    });
  };
  return { v: serie('IV1', 1), hz: serie('IF1', 2) };
}

/** Åtgärden elnat. params: { dagar: 1, 7 eller 30 }. Sparas i fem minuter. */
function apiElnat_(params) {
  var dagar = ELNAT_DAGAR_[Number(params && params.dagar)] ? Number(params.dagar) : 1;
  return cached_('vrm:elnat:' + dagar, 300, function () {
    var end = Math.floor(Date.now() / 1000), h = elnatHistorik_(end - dagar * 86400, end, ELNAT_DAGAR_[dagar]);
    return { at: new Date().toISOString(), dagar: dagar, v: h.v, hz: h.hz };
  });
}
