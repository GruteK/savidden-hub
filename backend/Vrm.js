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
        raw: r.rawValue, value: r.formattedValue, ts: Number(r.timestamp) || null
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
  var latestTs = recs.reduce(function (m, r) { return r.ts && r.ts > m ? r.ts : m; }, 0);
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
    dcLoadPower: sys('/Dc/System/Power'), // DC-förbrukare (kräver DC-system/DC-mätare i Victron), annars null
    dataAt: latestTs ? new Date(latestTs * 1000).toISOString() : null, // när anläggningen senast rapporterade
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
 * Energiflöden i kWh. VRM-koder:
 *  Pc sol->hus, Pb sol->batteri, Pg sol->nät, Gc nät->hus, Gb nät->batteri, Bc batteri->hus, Bg batteri->nät
 */
var VRM_FLOW_CODES_ = ['Pc', 'Pb', 'Pg', 'Gc', 'Gb', 'Bc', 'Bg'];

/** Hämtar kWh-statistik och summerar per nyckel (dag eller timme i svensk tid). */
function vrmKwhBuckets_(interval, start, end, keyFormat) {
  var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
    type: 'kwh', interval: interval, start: start, end: end
  });
  var rec = json.records || {};
  var buckets = {};
  VRM_FLOW_CODES_.forEach(function (code) {
    if (!Array.isArray(rec[code])) return;
    rec[code].forEach(function (pt) {
      var key = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', keyFormat);
      buckets[key] = buckets[key] || {};
      buckets[key][code] = (buckets[key][code] || 0) + Number(pt[1] || 0);
    });
  });
  return buckets;
}

function vrmFlowRow_(d) {
  var g = function (k) { return d[k] || 0; };
  return {
    solar: g('Pc') + g('Pb') + g('Pg'),
    solarToHouse: g('Pc'),
    solarToBattery: g('Pb'),
    solarToGrid: g('Pg'),
    gridToHouse: g('Gc'),
    gridToBattery: g('Gb'),
    batteryToHouse: g('Bc'),
    batteryToGrid: g('Bg'),
    house: g('Pc') + g('Gc') + g('Bc')
  };
}

/** Energiflöden i kWh per dag, de senaste `days` dagarna. */
function vrmDailyRange_(days) {
  days = Math.max(1, Math.min(Number(days) || 30, 400));
  return cached_('vrm:daily:' + days, 1800, function () {
    var end = Math.floor(Date.now() / 1000);
    var byDay = vrmKwhBuckets_('days', end - days * 86400, end, 'yyyy-MM-dd');
    return Object.keys(byDay).sort().map(function (day) {
      return Object.assign({ date: day }, vrmFlowRow_(byDay[day]));
    });
  });
}

/**
 * Energiflöden i kWh per timme, de senaste `hours` timmarna, plus batteriets laddnivå (medel/min/max %).
 * `from` har samma format som Tibbers (2026-12-16T13:00:00.000+01:00) så raderna kan slås ihop.
 */
function vrmHourlyRange_(hours) {
  hours = Math.max(1, Math.min(Number(hours) || 48, 744));
  return cached_('vrm:hourly:' + hours, 900, function () {
    var end = Math.floor(Date.now() / 1000);
    var start = end - hours * 3600;
    var fmt = "yyyy-MM-dd'T'HH:00:00.000XXX";
    var byHour = vrmKwhBuckets_('hours', start, end, fmt);
    var soc = {};
    try {
      var json = vrmGet_('/installations/' + vrmSite_() + '/stats', {
        type: 'custom', 'attributeCodes[]': 'bs', interval: 'hours', start: start, end: end
      });
      ((json.records || {}).bs || []).forEach(function (pt) {
        var key = Utilities.formatDate(new Date(pt[0]), 'Europe/Stockholm', fmt);
        soc[key] = { avg: num_(pt[1]), min: num_(pt[2]), max: num_(pt[3]) };
      });
    } catch (err) {
      if (err.code === 'auth' || err.code === 'rate_limited') throw err;
      /* annars: anläggningen rapporterar ingen SOC-statistik */
    }
    var keys = Object.keys(byHour).concat(Object.keys(soc)).filter(function (k, i, a) { return a.indexOf(k) === i; });
    return keys.sort().map(function (from) {
      var row = Object.assign({ from: from }, vrmFlowRow_(byHour[from] || {}));
      if (soc[from]) { row.socAvg = soc[from].avg; row.socMin = soc[from].min; row.socMax = soc[from].max; }
      return row;
    });
  });
}


/**
 * DC-förbrukning (Niklas 2026-12-19): VRM:s kWh-statistik saknar DC-laster, så effekten /Dc/System/Power
 * integreras var 5:e minut (refreshNow_) till Wh per dag. Vid dygnsskifte skrivs gårdagen till arket vrm_dc_dag.
 * Returnerar dagens kWh hittills, eller null om anläggningen inte rapporterar DC-last.
 */
function vrmDcSample_(vrm) {
  if (!vrm || vrm.dcLoadPower === null || vrm.dcLoadPower === undefined) return null;
  var props = PropertiesService.getScriptProperties();
  var st;
  try { st = JSON.parse(props.getProperty('VRM_DC') || 'null'); } catch (e) { st = null; }
  st = st || { date: null, last: 0, wh: 0, maxW: 0 };
  var now = Date.now();
  var today = Utilities.formatDate(new Date(now), 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.date && st.date !== today) {
    upsertSheet_('vrm_dc_dag', [[st.date, Math.round(st.wh) / 1000, Math.round(st.maxW), new Date()]]);
    st = { date: today, last: st.last, wh: 0, maxW: 0 };
  }
  st.date = today;
  var dtMs = st.last ? Math.min(now - st.last, 15 * 60000) : 0; // högst 15 min om ett prov missats
  var w = Math.max(0, Number(vrm.dcLoadPower));
  st.wh += w * dtMs / 3600000;
  st.maxW = Math.max(st.maxW || 0, w);
  st.last = now;
  props.setProperty('VRM_DC', JSON.stringify(st));
  return Math.round(st.wh) / 1000;
}
