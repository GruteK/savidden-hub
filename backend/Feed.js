/**
 * Launcher-feeden, kontrakt v1 (docs/LAUNCHER-FEED.md).
 * Bara läsning och aggregat. Läser endast sparade partitioner: hämtar aldrig från VRM eller Tibber i anropet.
 */

// Ändras under Inställningar (FEED_MAX_PER_TIMME, FEED_GAMMAL_MIN).
function feedMaxPerHour_() { return settingNum_('FEED_MAX_PER_TIMME', 60, 10, 600); }
function feedStaleMs_() { return settingNum_('FEED_GAMMAL_MIN', 10, 2, 120) * 60000; }

/**
 * Anrop per timme, räknat i CacheService per timfönster. Utan grupp: feedens gemensamma tak (FEED_MAX_PER_TIMME, 60).
 * Med grupp (t.ex. "recept") räknas den för sig, så att telefonernas och plattans flödesuppdateringar inte äter upp
 * taket för receptsökningen (Niklas 2026-12-19: "för många anrop" efter två sökningar).
 */
function feedRateLimit_(grupp, max) {
  var cache = CacheService.getScriptCache();
  var key = 'feed:rate:' + (grupp ? grupp + ':' : '') + Math.floor(Date.now() / 3600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > (max || feedMaxPerHour_())) throw httpError_(429, 'För många anrop, vänta en stund');
  cache.put(key, String(n), 3700);
}

/** v saknas = gamla platta formatet (bakåtkompatibelt). */
/** Blocken i svaret → delen de hör till (MOBIL_DELAR_ i Mobil.js). cards och alerts filtreras rad för rad. */
var FEED_DEL_ = Object.freeze({ price: 'el', today: 'el', yesterday: 'el', month: 'el', tibber: 'el', history: 'el', prognos: 'el', hours: 'el',
  victron: 'sol', vrm: 'sol', sol: 'sol', elnat: 'sol', elvakt: 'sol', budget: 'ekonomi', ronny: 'ronny', matlista: 'ronny', paket: 'paket', luft: 'luft',
  nyheter: 'nyheter', kalender: 'kalender', fodda: 'kalender' });

/** Tar bort allt som enheten inte får. Block som inte är med i FEED_DEL_ skickas inte, så nya block är stängda tills de fått en del. */
function feedFiltrera_(out, delar) {
  var har = function (d) { return delar.indexOf(d) >= 0; }, ut = { v: out.v, asOf: out.asOf, stale: out.stale };
  Object.keys(FEED_DEL_).forEach(function (k) { if (out[k] !== undefined && har(FEED_DEL_[k])) ut[k] = out[k]; });
  if (out.nedis && (har('hemmet') || har('kameror'))) {
    var n = Object.assign({}, out.nedis);
    n.enheter = (n.enheter || []).filter(function (e) { return har(e.typ === 'kamera' ? 'kameror' : 'hemmet'); });
    if (!har('hemmet')) { n.total = { w: 0, idagKwh: 0, manadKwh: 0, arKwh: 0 }; n.dagar = []; n.sedan = null; }
    ut.nedis = n;
  }
  if (out.cards) ut.cards = out.cards.filter(function (c) { return har({ 'hub.price': 'el', 'hub.farm': 'el', 'hub.victron': 'sol' }[c.id]); });
  ut.alerts = (out.alerts || []).filter(function (a) { return /^victron\./.test(a.id) && har('sol') || a.id === 'ronny.rapport' && har('ronny'); });
  ut.errors = {};
  Object.keys(out.errors || {}).forEach(function (k) { if (k === 'nedis' ? har('hemmet') || har('kameror') : har(FEED_DEL_[k])) ut.errors[k] = out.errors[k]; });
  return ut;
}

/** delar = det som får skickas till enheten, null = allt. */
function feedSummary_(params, delar) {
  params = params && typeof params === 'object' ? params : {};
  if (Number(params.v) !== 1) {
    if (delar) throw httpError_(400, 'Enheten behöver ett nyare bygge');
    return apiSummary_();
  }
  var include = Array.isArray(params.include) ? params.include : [];
  var opts = {};
  ['month', 'hours', 'vrm', 'tibber', 'history', 'cards', 'budget', 'prognos', 'ronny', 'nedis', 'paket', 'sol', 'elnat', 'elvakt', 'luft', 'nyheter', 'matlista', 'kalender', 'fodda'].forEach(function (k) { opts[k] = include.indexOf(k) >= 0; });
  // Det som inte får skickas hämtas inte ens.
  if (delar) Object.keys(opts).forEach(function (k) {
    if (k === 'nedis' ? delar.indexOf('hemmet') < 0 && delar.indexOf('kameror') < 0 : FEED_DEL_[k] && delar.indexOf(FEED_DEL_[k]) < 0) opts[k] = false;
  });
  var data = medForhamtat_(feedNycklar_(opts), function () { return feedBuildV1_(opts, delar); });
  if (params.since && params.since === data.version) return { notModified: true, version: data.version };
  return data;
}

/** Det feedBuildV1_ läser ur cachen. En nyckel som glöms här läses som vanligt, en och en. */
function feedNycklar_(opts) {
  var dag = function (n) { return Utilities.formatDate(new Date(Date.now() - n * 86400000), 'Europe/Stockholm', 'yyyy-MM-dd'); };
  var idag = dag(0), delar = ['prices', 'daily/' + idag.slice(0, 7), 'daily/' + dag(1).slice(0, 7)], ut = ['now'];
  if (opts.hours || opts.vrm || opts.tibber) delar.push('hourly/' + idag);
  if (opts.tibber) delar.push('hourly/' + dag(1));
  if (opts.vrm) { delar.push('daily/' + dag(7).slice(0, 7)); ut.push('feed:diag'); }
  if (opts.history) for (var d = 14; d >= 0; d--) delar.push('hourly/' + dag(d));
  if (opts.prognos) { ut.push(feedFjolNyckel_(idag), EL_RAKNINGAR_NYCKEL_); delar.push('daily/' + elManadFore_(idag.slice(0, 7))); }
  if (opts.ronny) ut.push('feed:ronny');
  if (opts.budget) ut.push('feed:budget3');
  if (opts.nedis) ut.push('nedis:devices', 'nedis:feedhist:' + idag);
  if (opts.nyheter) ut.push('nyheter1');
  if (opts.sol) ut.push('feed:sol1');
  if (opts.elnat) ut.push('vrm:elnat2:1');
  return ut.concat(partNycklar_(delar));
}

function feedFjolNyckel_(todayStr) { return 'feed:fjol:' + (todayStr.slice(0, 4) - 1) + '-' + todayStr.slice(5, 7); }

function feedBuildV1_(opts, delar) {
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
    stale: !asOf || Date.now() - Date.parse(asOf) > feedStaleMs_(),
    price: pricesFresh ? feedPrice_(prices) : null,
    // Gården (Tibbers mätare). Victron ingår aldrig här.
    today: feedDay_(dayRow_(month, todayStr)),
    yesterday: feedDayShort_(dayRow_(yMonth, yStr)),
    // Victron: liten fristående solcellsinstallation. Egna siffror, blandas aldrig med gården.
    victron: {
      name: 'Solcellsinstallationen',
      now: vrm ? {
        soc: roundTo_(vrm.batterySoc, 0),
        batteryW: roundTo_(vrm.batteryPower, 0),
        pvW: roundTo_(vrm.pvPower, 0),
        loadW: roundTo_(vrm.consumptionPower, 0),
        gridW: roundTo_(vrm.gridPower, 0)
      } : null,
      today: feedVictronDay_(dayRow_(month, todayStr)),
      yesterday: feedVictronDay_(dayRow_(yMonth, yStr))
    },
    alerts: feedAlerts_(),
    errors: {
      vrm: nowPart && nowPart.vrmError ? feedError_(nowPart.vrmError, nowPart.vrmErrorCode)
        : (!nowPart ? { code: 'no_data', msg: 'Inget nu-läge sparat än' } : null),
      tibber: pricesFresh ? null : { code: 'no_data', msg: 'Dagens priser saknas' }
    }
  };
  if (opts.hours) {
    var hourly = readPart_('hourly/' + todayStr) || { rows: [] };
    out.today.hours = hourly.rows.map(function (r) {
      return { h: Utilities.formatDate(new Date(r.from), tz, 'HH'), kwh: roundTo_(r.kwh, 1), kr: roundTo_(r.cost, 2) };
    });
  }
  if (opts.vrm) out.vrm = feedVrmBlock_(todayStr);
  if (opts.tibber) out.tibber = feedTibberBlock_(todayStr);
  if (opts.history) out.history = feedHistoryBlock_();
  if (opts.cards) out.cards = feedCards_(out);
  // Räkningen bygger på betalningar i ekonomin: bara till enheter som får ekonomin, och FEED_EKONOMI=0 stänger av.
  if (opts.prognos) out.prognos = feedPrognos_(todayStr, month, (!delar || delar.indexOf('ekonomi') >= 0) && (prop_('FEED_EKONOMI') || '1') === '1');
  // Ronnys användning av plattan (Ronny.js), läses ur Ronnyhubs arkiv utan att något skrivs dit.
  if (opts.ronny) {
    try { out.ronny = feedRonny_(); } catch (e) { out.ronny = null; out.errors = Object.assign(out.errors || {}, { ronny: { code: 'unavailable', message: 'Ronnyhubs data svarar inte' } }); }
  }
  // Månadens budget (avdelningen Ekonomi). På som standard sedan ekonomidatan bekräftats (2026-12-16); FEED_EKONOMI=0
  // stänger av. FEED_KEY ger då även ekonomisiffror: bara summor och högst tre kategorinamn, aldrig enskilda köp.
  if (opts.budget) {
    out.budget = null;
    if ((prop_('FEED_EKONOMI') || '1') === '1') {
      try { out.budget = feedBudget_(); } catch (e) { out.errors = Object.assign(out.errors || {}, { budget: { code: 'unavailable', message: 'Ekonomin svarar inte' } }); }
    }
  }
  // Smart Life-enheter och deras förbrukning (Nedis.js). Bara läsning; styrning går via action "styr".
  if (opts.nedis) {
    try { out.nedis = feedNedis_(); } catch (e) { out.nedis = null; out.errors = Object.assign(out.errors || {}, { nedis: { code: 'unavailable', message: 'Smart Life svarar inte' } }); }
  }
  // Paket på väg (Paket.js), utplockat ur fraktbolagens mejl och manuella spårningsnummer. FEED_PAKET=0 stänger av.
  if (opts.paket) {
    try { out.paket = feedPaket_(); } catch (e) { out.paket = null; out.errors = Object.assign(out.errors || {}, { paket: { code: 'unavailable', message: 'Paketen svarar inte' } }); }
  }
  // Luftkvalitet från Airthings (Airthings.js, cache 5 min). Bara läsning.
  if (opts.luft) {
    try { out.luft = apiAirthings_(); } catch (e) { out.luft = null; out.errors = Object.assign(out.errors || {}, { luft: { code: 'unavailable', message: 'Airthings svarar inte' } }); }
  }
  // Nyhetskortet (Nyheter.js): rubriker från SVT Nyheter och Norrtelje Tidning, cache 15 min. FEED_NYHETER=0 stänger av.
  if (opts.nyheter) {
    try { out.nyheter = feedNyheter_(); } catch (e) { out.nyheter = null; out.errors = Object.assign(out.errors || {}, { nyheter: { code: 'unavailable', message: 'Nyheterna svarar inte' } }); }
  }
  // Ronnys matlista (Matlista.js), sparad i 3 h. FEED_MATLISTA=0 stänger av.
  if (opts.matlista) {
    try { out.matlista = feedMatlista_(); } catch (e) { out.matlista = null; out.errors = Object.assign(out.errors || {}, { matlista: { code: 'unavailable', message: 'Matlistan svarar inte' } }); }
  }
  // Kalendern som telefonen inte får via sin egen synk (Kalender.js): ur KALENDER_ICS, cache 10 min, eller från en telefon som delar den.
  if (opts.kalender) {
    try { out.kalender = feedKalender_(); } catch (e) { out.kalender = null; out.errors = Object.assign(out.errors || {}, { kalender: { code: 'unavailable', message: 'Kalendern svarar inte' } }); }
  }
  // Familjens födelsedagar till Din dag (Ronny.js), cache 6 h. Bara den telefon som frågar får dem.
  if (opts.fodda) {
    try { out.fodda = feedFodda_(); } catch (e) { out.fodda = null; out.errors = Object.assign(out.errors || {}, { fodda: { code: 'unavailable', message: 'Födelsedagarna svarar inte' } }); }
  }
  // Plattans flik Sol (Sol.js): bara solcellsinstallationen, aldrig gårdens el.
  if (opts.sol) {
    try { out.sol = feedSol_(); } catch (e) { out.sol = null; out.errors = Object.assign(out.errors || {}, { sol: { code: 'unavailable', message: 'Soldatan svarar inte' } }); }
  }
  // Elen in från nätet (Elnat.js): bara till den som valt det, aldrig bland larmen.
  if (opts.elnat) {
    try { out.elnat = feedElnat_(); } catch (e) { out.elnat = null; out.errors = Object.assign(out.errors || {}, { elnat: { code: 'unavailable', message: 'Elnätets mätning svarar inte' } }); }
  }
  // Elen till kaninerna och frysarna (Elvakt.js): bara till den som valt det, aldrig bland larmen.
  if (opts.elvakt) {
    try { out.elvakt = feedElvakt_(); } catch (e) { out.elvakt = null; out.errors = Object.assign(out.errors || {}, { elvakt: { code: 'unavailable', message: 'Kaninernas el gick inte att läsa' } }); }
  }
  if (opts.month) {
    var sum = function (f) {
      var vals = month.rows.map(f).filter(function (v) { return v !== null && v !== undefined; });
      return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null;
    };
    out.month = {
      usedKwh: roundTo_(sum(function (r) { return r.kwh; }), 1),
      costKr: roundTo_(sum(function (r) { return r.cost; }), 2),
      days: month.rows.map(function (r) { return { d: r.date, used: roundTo_(r.kwh, 1), kr: roundTo_(r.cost, 2) }; })
    };
    out.victron.month = {
      solarKwh: roundTo_(sum(function (r) { return r.solar; }), 1),
      loadKwh: roundTo_(sum(function (r) { return vrmLoadKwh_(r); }), 1),
      days: month.rows.filter(function (r) { return r.solar !== undefined; }).map(function (r) {
        return { d: r.date, solar: roundTo_(r.solar, 1), load: roundTo_(vrmLoadKwh_(r), 1) };
      })
    };
  }
  if (delar) out = feedFiltrera_(out, delar);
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

/**
 * Victrons last (AC-utgången), summerad ur VRM-flödena. OBS: inte hela huset, bara det Victron matar.
 */
function vrmLoadKwh_(r) {
  var parts = [r.solarToHouse, r.batteryToHouse, r.gridToHouse];
  if (parts.every(function (v) { return v === null || v === undefined; })) return null;
  return parts.reduce(function (a, v) { return a + (Number(v) || 0); }, 0);
}

/** Gårdens dag: bara Tibbers mätare. costKr kommer ofta först nästa dag. */
function feedDay_(r) {
  return {
    usedKwh: roundTo_(r.kwh, 1),
    costKr: roundTo_(r.cost, 2),
    soldKwh: roundTo_(r.soldKwh, 1),
    profitKr: roundTo_(r.profit, 2)
  };
}

function feedDayShort_(r) {
  return { usedKwh: roundTo_(r.kwh, 1), costKr: roundTo_(r.cost, 2) };
}

/** Victron-anläggningens dag: sol, last och varifrån lasten kom. selfPct = sol+batteri / last. */
function feedVictronDay_(r) {
  var load = vrmLoadKwh_(r);
  var own = (Number(r.solarToHouse) || 0) + (Number(r.batteryToHouse) || 0);
  return {
    solarKwh: roundTo_(r.solar, 1),
    loadKwh: roundTo_(load, 1),
    fromSolarKwh: roundTo_(r.solarToHouse, 1),
    fromBatteryKwh: roundTo_(r.batteryToHouse, 1),
    fromGridKwh: roundTo_(r.gridToHouse, 1),
    selfPct: load ? Math.round(own / load * 100) : null
  };
}

/** Larm (Alerts.js) i kontraktets form: { id, level: bad|warn|info, text, since }, viktigast först. */
function feedAlerts_() {
  var ids = { soc_low: 'victron.lowSoc', vrm_offline: 'victron.offline' };
  var levels = { kritiskt: 'bad', varning: 'warn' };
  var rank = { bad: 0, warn: 1, info: 2 };
  try {
    var nya = rapportLage_().nya || 0, appar = apparNya_();
    return activeAlerts_().map(function (a) {
      return { id: ids[a.id] || String(a.id || ''), level: levels[a.level] || 'info', text: String(a.msg || '').slice(0, 200), since: a.since || null };
    }).concat(nya ? [{ id: 'ronny.rapport', level: 'info', text: 'Ronny har rapporterat ' + (nya > 1 ? nya + ' fel' : 'ett fel') + '. Se Fjärrhjälp i hubben.', since: null }] : []).concat(appar ? [{ id: 'ronny.appar', level: 'warn', text: (appar > 1 ? appar + ' nya appar' : 'En ny app') + ' att se över. Se Fjärrhjälp i hubben.', since: null }] : []).filter(function (a) { return a.text; }).sort(function (x, y) { return rank[x.level] - rank[y.level]; });
  } catch (e) { return []; }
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

/* ---------- Detaljblock för GK Launcher (include "vrm", "tibber", "history", "cards") ---------- */

/**
 * VRM-koder som launcherns kort visar. Bara mätvärden: inga id, namn på installationen eller inställningar.
 * Sparas av refreshNow_ (via feedStoreDiag_) så att feeden aldrig anropar VRM själv.
 */
var FEED_DIAG_CODES_ = ['PVP', 'Pdc', 'PVV', 'PVI', 'ScS', 'ScMm', 'ScI', 'ScOR', 'MCPT', 'MCPY', 'YT', 'YY', 'YU',
  'ScERR', 'bs', 'SOC', 'bp', 'bst', 'bt', 'V', 'bv', 'I', 'bc', 'CE', 'ba', 'ca', 'TTG', 'H9', 'bT', 'H4', 'H5',
  'H1', 'H7', 'H8', 'H22', 'H21', 'a1', 'o1', 'dc', 'OV1', 'OI1', 'OF', 'S', 'g1', 'IV1', 'II1', 'IF1', 'AI',
  'AILIM', 'Agl'];

/** Anropas av refreshNow_ efter vrmNow_ (diagnostiken ligger då redan i cache). Fel här stoppar aldrig nu-läget. */
function feedStoreDiag_() {
  try {
    var wanted = {}, seen = {}, out = [];
    FEED_DIAG_CODES_.forEach(function (c) { wanted[c] = true; });
    vrmDiagnostics_().forEach(function (r) {
      if (!wanted[r.code] || seen[r.code]) return;
      seen[r.code] = true;
      out.push({ c: r.code, r: r.raw === undefined ? null : r.raw, f: r.value === undefined ? null : String(r.value).slice(0, 40) });
    });
    // Temperaturen vid batteriet kommer från olika enheter, så den får en egen kod (launcherns Hela systemet på plattan)
    var temp = vrmBatTemp_(vrmDiagnostics_());
    if (temp !== null) out.push({ c: 'hubTemp', r: temp, f: null });
    var text = JSON.stringify({ at: new Date().toISOString(), d: out });
    CacheService.getScriptCache().put('feed:diag', text, 21600);
    if (text.length < 8000) PropertiesService.getScriptProperties().setProperty('FEED_DIAG', text);
  } catch (e) { /* diagnostiken är bara extra */ }
}

function feedReadDiag_() {
  var raw = cacheText_('feed:diag') || PropertiesService.getScriptProperties().getProperty('FEED_DIAG');
  return raw ? JSON.parse(raw) : null;
}

/** VRM-serie-nycklar (samma som VRM:s stats) → fält i hubbens partitioner. */
var FEED_VRM_SERIES_ = { Pc: 'solarToHouse', Pb: 'solarToBattery', Pg: 'solarToGrid', Gc: 'gridToHouse',
  Gb: 'gridToBattery', Bc: 'batteryToHouse', Bg: 'batteryToGrid' };

/** Rader → { Pc: [[ms, kWh], …], …, kwh: [[ms, husets kWh]] }, samma form som VRM:s stats-records. */
function feedSeries_(rows, timeOf) {
  var out = {};
  Object.keys(FEED_VRM_SERIES_).forEach(function (k) { out[k] = []; });
  out.kwh = [];
  rows.forEach(function (r) {
    var t = timeOf(r);
    if (isNaN(t)) return;
    var any = false;
    Object.keys(FEED_VRM_SERIES_).forEach(function (k) {
      var v = r[FEED_VRM_SERIES_[k]];
      if (v !== null && v !== undefined) { out[k].push([t, roundTo_(v, 3)]); any = true; }
    });
    var house = r.house !== undefined && r.house !== null ? r.house : (any ? vrmLoadKwh_(r) : null);
    if (house !== null) out.kwh.push([t, roundTo_(house, 3)]);
  });
  return out;
}

function feedVrmBlock_(todayStr) {
  var tz = 'Europe/Stockholm';
  var diag = feedReadDiag_();
  var hourly = readPart_('hourly/' + todayStr) || { rows: [] };
  // Dagar: från månadens början men minst 7 dagar bakåt (som launchern hämtade från VRM själv).
  var from = Utilities.formatDate(new Date(Date.now() - 7 * 86400000), tz, 'yyyy-MM-dd');
  if (from > todayStr.slice(0, 7) + '-01') from = todayStr.slice(0, 7) + '-01';
  var months = [from.slice(0, 7)];
  if (months[0] !== todayStr.slice(0, 7)) months.push(todayStr.slice(0, 7));
  var days = [];
  months.forEach(function (m) { days = days.concat((readPart_('daily/' + m) || { rows: [] }).rows); });
  days = days.filter(function (r) { return r.date >= from && r.solar !== undefined; });
  return {
    diagAt: diag ? diag.at : null,
    diag: diag ? diag.d : [],
    hours: feedSeries_(hourly.rows.filter(function (r) { return r.house !== undefined || r.solar !== undefined; }),
      function (r) { return Date.parse(r.from); }),
    days: feedSeries_(days, function (r) { return dayStartMs_(r.date); })
  };
}

/** Midnatt svensk tid för "yyyy-MM-dd" i millisekunder. */
function dayStartMs_(date) {
  var probe = new Date(date + 'T12:00:00Z');
  var offset = Utilities.formatDate(probe, 'Europe/Stockholm', 'XXX'); // "+01:00" eller "+02:00"
  return Date.parse(date + 'T00:00:00' + offset);
}

/** Tibber-blocket i samma form som Tibbers GraphQL-hem, så att launcherns befintliga kod kan läsa det. */
function feedTibberBlock_(todayStr) {
  var tz = 'Europe/Stockholm';
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  var all = prices.today.concat(prices.tomorrow || []);
  var t = Date.now(), cur = null;
  all.forEach(function (p) { if (Date.parse(p.t) <= t) cur = p; });
  var gp = function (p) { return { total: roundTo_(p.p, 4), startsAt: p.t, level: p.l }; };
  var yStr = Utilities.formatDate(new Date(Date.now() - 86400000), tz, 'yyyy-MM-dd');
  var hourly = [];
  [yStr, todayStr].forEach(function (d) {
    (readPart_('hourly/' + d) || { rows: [] }).rows.forEach(function (r) {
      if (r.kwh !== undefined && r.kwh !== null) hourly.push({ from: r.from, consumption: r.kwh, cost: r.cost === undefined ? null : r.cost });
    });
  });
  var daily = [];
  var monthStart = todayStr.slice(0, 7) + '-01';
  (readPart_('daily/' + todayStr.slice(0, 7)) || { rows: [] }).rows.forEach(function (r) {
    if (r.kwh !== undefined && r.kwh !== null && r.date >= monthStart) {
      daily.push({ from: Utilities.formatDate(new Date(dayStartMs_(r.date)), tz, "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"),
        consumption: r.kwh, cost: r.cost === undefined ? null : r.cost });
    }
  });
  var step = all.length > 1 ? (Date.parse(all[1].t) - Date.parse(all[0].t)) / 60000 : 60;
  return {
    quarter: step === 15,
    home: {
      appNickname: null,
      currentSubscription: { priceInfo: {
        current: cur ? Object.assign(gp(cur), { currency: 'SEK' }) : null,
        today: prices.today.map(gp),
        tomorrow: (prices.tomorrow || []).map(gp)
      } },
      hourly: { nodes: hourly },
      daily: { nodes: daily }
    }
  };
}

/** Timpriser (kr/kWh) de senaste 14 dygnen från hubbens timpartitioner (Tibbers enhetspris per timme). */
function feedHistoryBlock_() {
  var tz = 'Europe/Stockholm', nodes = [];
  for (var d = 14; d >= 0; d--) {
    var key = 'hourly/' + Utilities.formatDate(new Date(Date.now() - d * 86400000), tz, 'yyyy-MM-dd');
    (readPart_(key) || { rows: [] }).rows.forEach(function (r) {
      if (r.unitPrice !== undefined && r.unitPrice !== null) nodes.push({ total: roundTo_(r.unitPrice, 4), startsAt: r.from });
    });
  }
  return nodes;
}

/**
 * Generiska kort. Launchern ritar dem rakt av i Mitt Flöde, så nya tjänster i hubben syns utan ny launcher.
 * Fält: id, title, value, sub, level (good|warn|bad|info), icon, chart (tal), chartLabel, details [[etikett, värde]].
 */
function feedCards_(out) {
  var cards = [];
  var sv = function (x, d) { return x === null || x === undefined ? '–' : Number(x).toFixed(d).replace('.', ','); };
  var levelOf = function (l) { return { VERY_CHEAP: 'good', CHEAP: 'good', NORMAL: 'info', EXPENSIVE: 'warn', VERY_EXPENSIVE: 'bad' }[l] || 'info'; };
  var hm = function (iso) { return Utilities.formatDate(new Date(iso), 'Europe/Stockholm', 'HH:mm'); };
  if (out.price && out.price.now) {
    var c3 = out.price.cheapest && out.price.cheapest['3h'];
    cards.push({ id: 'hub.price', title: 'Elpris nu', value: Math.round(out.price.now.p * 100) + ' öre/kWh',
      sub: c3 ? 'Billigaste 3 h från ' + hm(c3.start) : null, level: levelOf(out.price.now.l), icon: 'bolt',
      chart: out.price.today.map(function (p) { return Math.round(p.p * 100); }), chartLabel: 'Pris idag (öre/kWh)',
      details: [['Snitt idag', Math.round(out.price.dayAvg * 100) + ' öre'], ['Lägst idag', Math.round(out.price.dayMin * 100) + ' öre'],
        ['Högst idag', Math.round(out.price.dayMax * 100) + ' öre']] });
  }
  if (out.today.usedKwh !== null || out.yesterday.usedKwh !== null) {
    var hasToday = out.today.usedKwh !== null;
    var day = hasToday ? out.today : out.yesterday;
    cards.push({ id: 'hub.farm', title: hasToday ? 'Gården idag' : 'Gården i går', value: sv(day.usedKwh, 1) + ' kWh',
      sub: day.costKr === null ? 'Kostnaden kommer i morgon' : sv(day.costKr, 2) + ' kr',
      level: 'info', icon: 'home',
      details: [['I går', sv(out.yesterday.usedKwh, 1) + ' kWh, ' + sv(out.yesterday.costKr, 2) + ' kr']] });
  }
  var v = out.victron;
  if (v.now) {
    var g = v.now.gridW;
    cards.push({ id: 'hub.victron', title: v.name, value: sv(v.now.soc, 0) + ' %',
      sub: 'Sol ' + sv(v.now.pvW, 0) + ' W · last ' + sv(v.now.loadW, 0) + ' W' + (g !== null && g > 30 ? ' · nät ' + g + ' W' : ''),
      level: out.stale ? 'warn' : (v.now.soc !== null && v.now.soc < 20 ? 'bad' : 'info'), icon: 'battery',
      details: [['Batteri', sv(v.now.batteryW, 0) + ' W'], ['Sol idag', sv(v.today.solarKwh, 1) + ' kWh'],
        ['Last idag', sv(v.today.loadKwh, 1) + ' kWh'],
        ['Från sol och batteri', v.today.selfPct === null ? '–' : v.today.selfPct + ' %']] });
  }
  return cards;
}

/* Månadsprognos för gårdens el (bara Tibber): hittills, prognos för hela månaden och samma månad i fjol.
   Prognosen = hela dagar hittills + snittet för de senaste (upp till 7) hela dagarna × återstående dagar. Första veckan i
   månaden räknas dagar ur förra månaden med i snittet. medRakning = även hela elräkningen med nätavgift (Elrakning.js). */
function feedPrognos_(todayStr, month, medRakning) {
  var y = +todayStr.slice(0, 4), m = +todayStr.slice(5, 7), dagar = new Date(y, m, 0).getDate(), idag = +todayStr.slice(8, 10);
  var rows = (month.rows || []).filter(function (r) { return r.date && r.date.slice(0, 7) === todayStr.slice(0, 7) && r.kwh !== undefined && r.kwh !== null; })
    .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var hela = rows.filter(function (r) { return r.date < todayStr && r.cost !== undefined && r.cost !== null; });
  var sum = function (list, f) { return list.reduce(function (a, r) { return a + (Number(f(r)) || 0); }, 0); };
  var hittillsKr = sum(rows, function (r) { return r.cost; }), hittillsKwh = sum(rows, function (r) { return r.kwh; });
  var senaste = hela.slice(-7);
  if (senaste.length < 7) {
    var fore = (readPart_('daily/' + elManadFore_(todayStr.slice(0, 7))) || { rows: [] }).rows.filter(function (r) { return r.kwh != null && r.cost != null; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (fore.length) senaste = fore.slice(senaste.length - 7).concat(senaste);
  }
  var snittKr = senaste.length ? sum(senaste, function (r) { return r.cost; }) / senaste.length : null;
  var snittKwh = senaste.length ? sum(senaste, function (r) { return r.kwh; }) / senaste.length : null;
  var rest = dagar - hela.length;
  var prognosKr = snittKr === null ? null : sum(hela, function (r) { return r.cost; }) + snittKr * rest;
  var prognosKwh = snittKwh === null ? null : sum(hela, function (r) { return r.kwh; }) + snittKwh * rest;
  // Samma månad i fjol (ligger i arkivet när den är äldre än ARCHIVE_DAYS).
  // Sparas en timme, även när månaden saknas: annars letas filen upp på Drive i varje anrop.
  var fKey = 'daily/' + (y - 1) + '-' + todayStr.slice(5, 7);
  var fjol = cached_(feedFjolNyckel_(todayStr), 3600, function () { return readPart_(fKey) || readPart_(fKey, true); });
  var fRows = fjol && fjol.rows ? fjol.rows.filter(function (r) { return r.kwh !== undefined && r.kwh !== null; }) : [];
  var ifjol = null;
  if (fRows.length >= 20) {
    var fHitt = fRows.filter(function (r) { return +String(r.date).slice(8, 10) <= idag; });
    ifjol = {
      kr: roundTo_(sum(fRows, function (r) { return r.cost; }), 0), kwh: roundTo_(sum(fRows, function (r) { return r.kwh; }), 0),
      hittillsKr: roundTo_(sum(fHitt, function (r) { return r.cost; }), 0), hittillsKwh: roundTo_(sum(fHitt, function (r) { return r.kwh; }), 0),
      dagKr: fRows.map(function (r) { return roundTo_(r.cost, 1); })
    };
  }
  var ut = {
    manad: todayStr.slice(0, 7), dagar: dagar, dagarGatt: idag, helaDagar: hela.length,
    hittillsKr: roundTo_(hittillsKr, 0), hittillsKwh: roundTo_(hittillsKwh, 0),
    prognosKr: prognosKr === null ? null : roundTo_(prognosKr, 0), prognosKwh: prognosKwh === null ? null : roundTo_(prognosKwh, 0),
    snittKrDag: snittKr === null ? null : roundTo_(snittKr, 1),
    dagKr: rows.map(function (r) { return roundTo_(r.cost, 1); }),
    ifjol: ifjol
  };
  if (medRakning) {
    try { ut.rakning = elRakning_(ut, elRakningar_(), function (ym) { return ym === fKey.slice(6) ? fjol : readPart_('daily/' + ym); }); } catch (e) { ut.rakning = null; }
  }
  return ut;
}

/* Budgetblocket räknas om högst en gång i kvarten (ekonomin ändras bara vid import). */
function feedBudget_() {
  var hit = cacheText_('feed:budget3');
  if (hit) return JSON.parse(hit);
  var b = ekoBudgetFeed_();
  CacheService.getScriptCache().put('feed:budget3', JSON.stringify(b), 900);
  return b;
}
