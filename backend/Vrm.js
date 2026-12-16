/**
 * Victron VRM-klient. ENDAST GET, och bara mot sökvägar i VRM_ALLOWED_PATHS_.
 * Det finns ingen kod här som kan skicka POST/PUT/PATCH/DELETE till VRM,
 * så växelriktare, laddare och batteri kan inte styras härifrån.
 */
var VRM_BASE_ = 'https://vrmapi.victronenergy.com/v2';
var VRM_ALLOWED_PATHS_ = [
  /^\/installations\/\d+\/diagnostics$/,
  /^\/installations\/\d+\/stats$/
];

function vrmGet_(path, query) {
  var allowed = VRM_ALLOWED_PATHS_.some(function (re) { return re.test(path); });
  if (!allowed) throw httpError_(500, 'VRM-sökväg inte tillåten');
  var qs = Object.keys(query || {}).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]);
  }).join('&');
  return fetchJson_(VRM_BASE_ + path + (qs ? '?' + qs : ''), {
    method: 'get',
    headers: { 'x-authorization': 'Token ' + prop_('VRM_TOKEN', true) }
  }, 'VRM');
}

function vrmSite_() {
  var id = prop_('VRM_INSTALLATION_ID', true);
  if (!/^\d+$/.test(id)) throw httpError_(500, 'VRM_INSTALLATION_ID ska vara siffror');
  return id;
}

function vrmDiagnostics_() {
  return cached_('vrm:diag', 60, function () {
    var json = vrmGet_('/installations/' + vrmSite_() + '/diagnostics', { count: 1000 });
    return (json.records || []).map(function (r) {
      return {
        code: r.code, description: r.description, device: r.Device,
        service: r.dbusServiceType, path: r.dbusPath,
        raw: r.rawValue, value: r.formattedValue
      };
    });
  });
}

/** Läget just nu, plockat från systemets D-Bus-värden (watt och procent). */
function vrmNow_() {
  var recs = vrmDiagnostics_();
  var sys = function (path) {
    var r = recs.filter(function (x) { return x.service === 'system' && x.path === path; })[0];
    return r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? Number(r.raw) : null;
  };
  var sum = function (paths) {
    var vals = paths.map(sys).filter(function (v) { return v !== null; });
    return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
  };
  var phases = ['L1', 'L2', 'L3'];
  var acPv = sum(phases.map(function (l) { return '/Ac/PvOnGrid/' + l + '/Power'; })
    .concat(phases.map(function (l) { return '/Ac/PvOnOutput/' + l + '/Power'; })));
  var dcPv = sys('/Dc/Pv/Power');
  var pv = (acPv === null && dcPv === null) ? null : (acPv || 0) + (dcPv || 0);
  return {
    batterySoc: sys('/Dc/Battery/Soc'),
    batteryPower: sys('/Dc/Battery/Power'),
    pvPower: pv,
    gridPower: sum(phases.map(function (l) { return '/Ac/Grid/' + l + '/Power'; })),
    consumptionPower: sum(phases.map(function (l) { return '/Ac/Consumption/' + l + '/Power'; })),
    updatedAt: new Date().toISOString()
  };
}

/** För felsökning: lista vilka värden din anläggning rapporterar (bara läsning). */
function vrmCodes_() {
  return vrmDiagnostics_().map(function (r) {
    return { device: r.device, service: r.service, path: r.path, description: r.description, value: r.value };
  });
}

/**
 * Energiflöden i kWh per dag. VRM-koder:
 *  Pc sol->hus, Pb sol->batteri, Pg sol->nät, Gc nät->hus, Gb nät->batteri, Bc batteri->hus, Bg batteri->nät
 */
function vrmDailyRange_(days) {
  days = Math.max(1, Math.min(Number(days) || 30, 400));
  return cached_('vrm:daily:' + days, 1800, function () {
    var end = Math.floor(Date.now() / 1000);
    var start = end - days * 86400;
    var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
      type: 'kwh', interval: 'days', start: start, end: end
    });
    var rec = json.records || {};
    var byDay = {};
    Object.keys(rec).forEach(function (code) {
      if (!Array.isArray(rec[code])) return;
      rec[code].forEach(function (pt) {
        var day = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', 'yyyy-MM-dd');
        byDay[day] = byDay[day] || {};
        byDay[day][code] = (byDay[day][code] || 0) + Number(pt[1] || 0);
      });
    });
    return Object.keys(byDay).sort().map(function (day) {
      var d = byDay[day], g = function (k) { return d[k] || 0; };
      return {
        date: day,
        solar: g('Pc') + g('Pb') + g('Pg'),
        solarToHouse: g('Pc'),
        solarToBattery: g('Pb'),
        solarToGrid: g('Pg'),
        gridToHouse: g('Gc'),
        gridToBattery: g('Gb'),
        batteryToHouse: g('Bc'),
        batteryToGrid: g('Bg')
      };
    });
  });
}
