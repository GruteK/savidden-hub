/**
 * Victron VRM-klient. ENDAST GET, och bara mot sökvägar i VRM_ALLOWED_PATHS_.
 * Det finns ingen kod här som kan skicka POST/PUT/PATCH/DELETE till VRM,
 * så växelriktare, laddare och batteri kan inte styras härifrån.
 */
var VRM_BASE_ = 'https://vrmapi.victronenergy.com/v2';
var VRM_ALLOWED_PATHS_ = [
  /^\/installations\/\d+\/diagnostics$/,
  /^\/installations\/\d+\/system-overview$/,
  /^\/installations\/\d+\/stats$/
];

function vrmGet_(path, query) {
  var allowed = VRM_ALLOWED_PATHS_.some(function (re) { return re.test(path); });
  if (!allowed) throw httpError_(500, 'VRM-sökväg inte tillåten');
  // En lista blir samma namn flera gånger (attributeCodes[]=IV1&attributeCodes[]=IF1)
  var qs = Object.keys(query || {}).map(function (k) {
    return [].concat(query[k]).map(function (v) { return encodeURIComponent(k) + '=' + encodeURIComponent(v); }).join('&');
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

/**
 * Sidan Solceller (Niklas 2027-01-01): läget just nu för varje enhet i anläggningen. Bara läsning. Diagnostiken är cachad en minut
 * och delas med nu-läget, så sidan kostar högst ett VRM-anrop i minuten hur många som än tittar.
 * Värden som anläggningen inte rapporterar blir null. Bara mätvärden och modellnamn: inga id, serienummer eller namn på installationen.
 */
function apiSolNu_() {
  var recs = vrmDiagnostics_();
  var ta = function (service, paths) {
    for (var i = 0; i < paths.length; i++) {
      for (var j = 0; j < recs.length; j++) {
        var r = recs[j];
        if (r.service === service && r.path === paths[i] && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw))) return roundTo_(Number(r.raw), 2);
      }
    }
    return null;
  };
  // Reserv för värden vars D-Bus-sökväg skiljer sig mellan firmware: VRM:s egen kod (samma koder som feeden använder)
  var kod = function (c) {
    var r = recs.filter(function (x) { return x.code === c; })[0];
    return r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? roundTo_(Number(r.raw), 2) : null;
  };
  var forst = function (a, b) { return a === null ? b : a; };
  var modell = vrmModeller_();
  return {
    vrm: vrmNow_(),
    idag: vrmIdag_(),
    genW: ta('system', ['/Ac/Genset/L1/Power']),
    vaxel: {
      modell: modell.vaxel, lage: forst(ta('vebus', ['/State']), kod('S')), dcW: ta('vebus', ['/Dc/0/Power']),
      inV: forst(ta('vebus', ['/Ac/ActiveIn/L1/V']), kod('IV1')), inA: forst(ta('vebus', ['/Ac/ActiveIn/L1/I']), kod('II1')), inHz: forst(ta('vebus', ['/Ac/ActiveIn/L1/F']), kod('IF1')),
      utV: forst(ta('vebus', ['/Ac/Out/L1/V']), kod('OV1')), utA: forst(ta('vebus', ['/Ac/Out/L1/I']), kod('OI1')), utW: ta('vebus', ['/Ac/Out/L1/P'])
    },
    laddare: {
      modell: modell.laddare, lage: forst(ta('solarcharger', ['/State']), kod('ScS')), w: forst(ta('solarcharger', ['/Yield/Power']), kod('PVP')),
      pvV: forst(ta('solarcharger', ['/Pv/V', '/Pv/0/V']), kod('PVV')), ut: forst(ta('solarcharger', ['/Dc/0/Current']), kod('ScI')),
      idagKwh: forst(ta('solarcharger', ['/History/Daily/0/Yield']), kod('YT')), toppW: forst(ta('solarcharger', ['/History/Daily/0/MaxPower']), kod('MCPT')),
      igarKwh: forst(ta('solarcharger', ['/History/Daily/1/Yield']), kod('YY')), fel: forst(ta('solarcharger', ['/ErrorCode']), kod('ScERR'))
    },
    batteri: {
      modell: modell.matare,
      v: forst(ta('system', ['/Dc/Battery/Voltage']), kod('V')), a: forst(ta('system', ['/Dc/Battery/Current']), kod('I')),
      kvarS: forst(ta('system', ['/Dc/Battery/TimeToGo']), ta('battery', ['/TimeToGo'])), temp: vrmBatTemp_(recs)
    }
  };
}

/**
 * Temperaturen vid batteriet, från den enhet som rapporterar en. Solcellsladdaren får sin från en Smart Battery Sense på batteriet
 * (Niklas 2027-01-01). Laddarens egen innertemperatur räknas inte. null om ingen skickar någon till VRM.
 */
function vrmBatTemp_(recs) {
  var tal = function (r) {
    var v = r && r.raw !== null && r.raw !== '' && !isNaN(Number(r.raw)) ? Number(r.raw) : null;
    return v !== null && v > -40 && v < 80 ? roundTo_(v, 1) : null;
  };
  var vagar = [['system', '/Dc/Battery/Temperature'], ['battery', '/Dc/0/Temperature'], ['solarcharger', '/Dc/0/Temperature'], ['vebus', '/Dc/0/Temperature']];
  for (var i = 0; i < vagar.length; i++) {
    var v = tal(recs.filter(function (r) { return r.service === vagar[i][0] && r.path === vagar[i][1]; })[0]);
    if (v !== null) return v;
  }
  return tal(recs.filter(function (r) { return r.service === 'solarcharger' && /batter\w*[ _]temp/i.test(String(r.description)) && tal(r) !== null; })[0]);
}

/** Modellnamnen på växelriktaren, solcellsladdaren och batterimätaren. Ändras nästan aldrig, så de sparas i sex timmar. Går det inte blir de null. */
function vrmModeller_() {
  var cache = CacheService.getScriptCache(), nyckel = 'vrm:modeller', sparat = cache.get(nyckel);
  if (sparat) return JSON.parse(sparat);
  var ut = { vaxel: null, laddare: null, matare: null }, tid = 21600;
  try {
    var json = vrmGet_('/installations/' + vrmSite_() + '/system-overview', {});
    ((json.records || {}).devices || json.devices || []).forEach(function (d) {
      var namn = String(d.productName || '').slice(0, 60);
      if (!ut.matare && /shunt|bmv/i.test(namn)) ut.matare = namn;
      if (!ut.vaxel && /multi|quattro|phoenix|easysolar/i.test(namn)) ut.vaxel = namn;
      if (!ut.laddare && /mppt/i.test(namn)) ut.laddare = namn;
    });
  } catch (err) { tid = 3600; }
  cache.put(nyckel, JSON.stringify(ut), tid);
  return ut;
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
    return vrmTimmar_(end - hours * 3600, end);
  });
}

/** Raderna per timme mellan två tider (sekunder). */
function vrmTimmar_(start, end) {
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
}

/**
 * Rutorna på sidan Solceller (Niklas 2027-01-01): dagens timmar och VRM:s prognos för sol och förbrukning. Bara läsning.
 * Timmarna sparas i fem minuter och prognosen i en timme. Saknas prognosen visas dagen utan den.
 */
function apiSolDag_() {
  var tz = 'Europe/Stockholm', nu = new Date(), dag = Utilities.formatDate(nu, tz, 'yyyy-MM-dd');
  var natt = Math.floor(new Date(dag + 'T00:00:00' + Utilities.formatDate(nu, tz, 'XXX')).getTime() / 1000);
  var timmar = vrmDagensTimmar_(dag, natt);
  return { dag: dag, at: timmar.at, rader: timmar.rader, prognos: vrmPrognos_(dag, natt) };
}

function vrmDagensTimmar_(dag, natt) {
  return cached_('vrm:soldag:' + dag, 300, function () {
    return { at: new Date().toISOString(), rader: vrmTimmar_(natt, Math.floor(Date.now() / 1000)).filter(function (r) { return r.from.slice(0, 10) === dag; }) };
  });
}

/** Dagens summor hittills i kWh. Den sparade dagsstatistiken får dagens rad först när importen har gått. null om VRM inte svarar. */
function vrmIdag_() {
  try {
    var nu = new Date(), dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd');
    var natt = Math.floor(new Date(dag + 'T00:00:00' + Utilities.formatDate(nu, 'Europe/Stockholm', 'XXX')).getTime() / 1000);
    var rader = vrmDagensTimmar_(dag, natt).rader, ut = { date: dag };
    if (!rader.length) return null;
    ['solar', 'solarToHouse', 'solarToBattery', 'gridToHouse', 'gridToBattery', 'batteryToHouse'].forEach(function (k) {
      ut[k] = num_(rader.reduce(function (a, r) { return a + (r[k] || 0); }, 0));
    });
    return ut;
  } catch (err) { return null; }
}

/** VRM:s prognos för dygnet i kWh per timme: { sol: [24], last: [24] }. VRM svarar i Wh. */
function vrmPrognos_(dag, natt) {
  var cache = CacheService.getScriptCache(), nyckel = 'vrm:prognos:' + dag, sparat = cache.get(nyckel);
  if (sparat) return JSON.parse(sparat);
  var ut = null, tid = 3600;
  try {
    var rec = vrmGet_('/installations/' + vrmSite_() + '/stats', { type: 'forecast', interval: 'hours', start: natt, end: natt + 86399 }).records || {};
    var serie = function (namn) {
      if (!Array.isArray(rec[namn]) || !rec[namn].length) return null;
      var l = [];
      for (var i = 0; i < 24; i++) l.push(0);
      rec[namn].forEach(function (pt) {
        var d = new Date(pt[0]);
        if (Utilities.formatDate(d, 'Europe/Stockholm', 'yyyy-MM-dd') === dag) l[Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H'))] += (Number(pt[1]) || 0) / 1000;
      });
      return l.map(num_);
    };
    ut = { sol: serie('solar_yield_forecast'), last: serie('vrm_consumption_fc') };
  } catch (err) { tid = 900; }
  cache.put(nyckel, JSON.stringify(ut), tid);
  return ut;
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
