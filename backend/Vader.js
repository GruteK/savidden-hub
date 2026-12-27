/**
 * Vädret hemma till fliken Annat i Androidappen (Niklas 2026-12-27). Bara läsning, inga nycklar, alla inloggade.
 *
 * Åtgärden "varningar": SMHI:s vädervarningar som gäller hemmet. { t, varningar: [{ niva, namn, omrade, start, slut, texter: [[rubrik, text]] }] },
 * värst först. niva är YELLOW, ORANGE, RED eller MESSAGE. SMHI:s texter får inte ändras och källan ska alltid stå med. Hela listan hämtas och
 * jämförs med läget här, så läget skickas aldrig. Samma regler som i launchern (sync/Smhi.kt): områden till havs räknas inom 10 km.
 *
 * Åtgärden "vader": { t, kalla, timmar: [{ t, temp, kanns, regn, kod, vind, byar, ljust }], dagar: [{ d, kod, max, min, regn, byar }] }.
 * regn är mm under timmen (eller dagen) som börjar då, vind är m/s och kod är WMO:s väderkod. Prognosen kommer från Open-Meteo, samma som
 * launcherns väder. Deras gräns räknas per ip-adress och Apps Script delar adresser med andra, så när den är slut tas SMHI:s prognos i
 * stället. Läget skickas avrundat till en decimal, som i Solprognos.js.
 *
 * Saknas hemmets läge svarar båda { saknarPlats: true }.
 */
var VADER_CACHE_ = ['vader1', 'varningar1'];
var VARNING_URL_ = 'https://opendata-download-warnings.smhi.se/ibww/api/version/1/warning.json';
var VARNING_HAV_ = ['WIND_SEA', 'ICE_ACCRETION', 'LOW_SEA_LEVEL', 'HIGH_SEALEVEL'], VARNING_HAV_KM_ = 10;
var VARNING_NIVA_ = ['MESSAGE', 'YELLOW', 'ORANGE', 'RED'];

/* ---------- Varningar ---------- */
function apiVarningar_() {
  return senasteOk_('varningar1', 600, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, varningar: [] };
    var svar = fetchJson_(VARNING_URL_, { method: 'get' }, 'SMHI');
    if (!Array.isArray(svar)) throw sourceError_('SMHI', 'bad_response', 'svarade inte med en lista');
    return { varningar: varningarFor_(svar, p, Date.now()) };
  });
}

function varningarFor_(lista, p, nu) {
  var ut = [];
  lista.forEach(function (w) {
    var kod = w.event && w.event.code || '', namn = w.event && w.event.sv || 'Varning';
    (w.warningAreas || []).forEach(function (a) {
      var slut = Date.parse(a.approximateEnd) || null, geo = a.area && (a.area.geometry || a.area);
      if (slut && slut < nu || !geo || !geo.coordinates) return;
      if (!omradeInne_(geo, p) && !(VARNING_HAV_.indexOf(kod) >= 0 && omradeKm_(geo.coordinates, p) <= VARNING_HAV_KM_)) return;
      ut.push({
        niva: a.warningLevel && a.warningLevel.code || 'MESSAGE', namn: a.eventDescription && a.eventDescription.sv || namn,
        omrade: a.areaName && a.areaName.sv || '', start: Date.parse(a.approximateStart) || null, slut: slut,
        texter: (a.descriptions || []).filter(function (x) { return x.text && x.text.sv; }).map(function (x) { return [x.title && x.title.sv || '', x.text.sv]; })
      });
    });
  });
  return ut.sort(function (a, b) { return VARNING_NIVA_.indexOf(b.niva) - VARNING_NIVA_.indexOf(a.niva) || (a.start || 0) - (b.start || 0); });
}

/** Ligger läget i området? Första ringen är ytterkant, övriga är hål. */
function omradeInne_(geo, p) {
  function iRing(ring) {
    var inne = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > p.lat) !== (b[1] > p.lat) && p.lon < (b[0] - a[0]) * (p.lat - a[1]) / (b[1] - a[1]) + a[0]) inne = !inne;
    }
    return inne;
  }
  function iPolygon(ringar) { return ringar.length > 0 && iRing(ringar[0]) && !ringar.slice(1).some(iRing); }
  return geo.type === 'Polygon' ? iPolygon(geo.coordinates) : geo.type === 'MultiPolygon' ? geo.coordinates.some(iPolygon) : false;
}

/** Kortaste avståndet i km till områdets kant, vilken form det än har. */
function omradeKm_(koord, p) {
  if (!koord.length) return Infinity;
  if (Array.isArray(koord[0][0])) return Math.min.apply(null, koord.map(function (k) { return omradeKm_(k, p); }));
  var kx = 111.3 * Math.cos(p.lat * Math.PI / 180), ky = 111.3, bast = Infinity;
  for (var i = 1; i < koord.length; i++) {
    var ax = (koord[i - 1][0] - p.lon) * kx, ay = (koord[i - 1][1] - p.lat) * ky, dx = (koord[i][0] - p.lon) * kx - ax, dy = (koord[i][1] - p.lat) * ky - ay;
    var l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    bast = Math.min(bast, Math.sqrt(Math.pow(ax + t * dx, 2) + Math.pow(ay + t * dy, 2)));
  }
  return bast;
}

/* ---------- Prognosen ---------- */
function apiVader_() {
  return senasteOk_('vader1', 1800, function () {
    var p = hemPlats_();
    if (!p) return { saknarPlats: true, timmar: [], dagar: [] };
    var lat = p.lat.toFixed(1), lon = p.lon.toFixed(1), kalla = 'Open-Meteo', punkter;
    try {
      punkter = vaderOpenMeteo_(fetchJson_('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
        '&hourly=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&wind_speed_unit=ms&timeformat=unixtime' +
        '&timezone=Europe%2FStockholm&forecast_days=7', { method: 'get', forsok: 1 }, 'Open-Meteo'));
    } catch (e) {
      kalla = 'SMHI';
      punkter = vaderSmhi_(fetchJson_('https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/' + lon + '/lat/' + lat + '/data.json',
        { method: 'get' }, 'SMHI'));
    }
    var svar = vaderSvar_(punkter, p, Date.now());
    svar.kalla = kalla;
    return svar;
  });
}

function vaderTal_(x) { return typeof x === 'number' && Math.abs(x) < 999 ? x : null; }

/* Punkterna från källorna: { t, temp, kanns, fore, kod, vind, byar }, där fore är nederbörden sedan punkten innan. */
function vaderOpenMeteo_(svar) {
  var h = svar && svar.hourly;
  if (!h || !Array.isArray(h.time) || !Array.isArray(h.temperature_2m)) throw sourceError_('Open-Meteo', 'bad_response', 'svarade utan prognos');
  function tal(namn, i) { return vaderTal_((h[namn] || [])[i]); }
  return h.time.map(function (t, i) {
    return { t: t * 1000, temp: tal('temperature_2m', i), kanns: tal('apparent_temperature', i), fore: tal('precipitation', i) || 0,
      kod: tal('weather_code', i), vind: tal('wind_speed_10m', i), byar: tal('wind_gusts_10m', i) };
  });
}
function vaderSmhi_(svar) {
  if (!svar || !Array.isArray(svar.timeSeries)) throw sourceError_('SMHI', 'bad_response', 'svarade utan prognos');
  return svar.timeSeries.map(function (x) {
    var d = x.data || {};
    return { t: Date.parse(x.time), temp: vaderTal_(d.air_temperature), kanns: null, fore: vaderTal_(d.precipitation_amount_mean) || 0,
      kod: smhiKod_(d.symbol_code), vind: vaderTal_(d.wind_speed), byar: vaderTal_(d.wind_speed_of_gust) };
  });
}
/** SMHI:s vädersymbol (1 till 27) som WMO-kod. */
function smhiKod_(s) {
  return [3, 0, 1, 2, 2, 3, 3, 45, 80, 81, 82, 95, 66, 66, 66, 85, 86, 86, 61, 63, 65, 95, 66, 66, 66, 71, 73, 75][s] || (s === 1 ? 0 : 3);
}

function vaderSvar_(punkter, p, nu) {
  punkter = punkter.filter(function (x) { return x.t && x.temp !== null; }).sort(function (a, b) { return a.t - b.t; });
  if (punkter.length < 2) throw sourceError_('Prognosen', 'bad_response', 'var tom');
  var dagar = {}, ordning = [], timmar = [], H = 3600000;
  punkter.forEach(function (x, i) {
    var nasta = punkter[i + 1], regn = nasta ? nasta.fore : 0, dt = Utilities.formatDate(new Date(x.t), 'Europe/Stockholm', 'yyyy-MM-dd');
    if (!dagar[dt]) { dagar[dt] = { d: dt, max: -99, min: 99, regn: 0, byar: null, antal: 0, koder: {} }; ordning.push(dagar[dt]); }
    var d = dagar[dt];
    d.antal++; d.max = Math.max(d.max, x.temp); d.min = Math.min(d.min, x.temp); d.regn += regn;
    if (x.byar !== null) d.byar = Math.max(d.byar || 0, x.byar);
    if (x.kod !== null) d.koder[x.kod] = (d.koder[x.kod] || 0) + 1;
    if (nasta && nasta.t - x.t <= H && x.t > nu - H && timmar.length < 48) {
      timmar.push({ t: x.t, temp: roundTo_(x.temp, 1), kanns: x.kanns === null ? null : roundTo_(x.kanns, 1), regn: roundTo_(regn, 1), kod: x.kod,
        vind: x.vind === null ? null : Math.round(x.vind), byar: x.byar === null ? null : Math.round(x.byar), ljust: arLjust_(x.t, p) });
    }
  });
  var idag = Utilities.formatDate(new Date(nu), 'Europe/Stockholm', 'yyyy-MM-dd');
  return {
    timmar: timmar,
    // En sista dag med bara någon enstaka punkt säger inget om dygnet
    dagar: ordning.filter(function (d) { return d.d === idag || d.d > idag && d.antal > 2; }).slice(0, 7).map(function (d) {
      return { d: d.d, kod: dagensKod_(d.koder), max: Math.round(d.max), min: Math.round(d.min), regn: roundTo_(d.regn, 1), byar: d.byar === null ? null : Math.round(d.byar) };
    })
  };
}
/** Dagens väder: nederbörden om det finns någon, annars det som gäller längst. */
function dagensKod_(koder) {
  var alla = Object.keys(koder).map(Number), vata = alla.filter(function (k) { return k >= 51; });
  return (vata.length ? vata : alla).sort(function (a, b) { return koder[b] - koder[a] || b - a; })[0];
}
/** Är solen uppe? Räknas ut, eftersom bara en av källorna svarar på det. */
function arLjust_(ms, p) {
  var d = new Date(ms), dag = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000, r = Math.PI / 180;
  var lutning = -23.44 * Math.cos(2 * Math.PI / 365 * (dag + 10)) * r, vinkel = (d.getUTCHours() + d.getUTCMinutes() / 60 + p.lon / 15 - 12) * 15 * r;
  return Math.sin(p.lat * r) * Math.sin(lutning) + Math.cos(p.lat * r) * Math.cos(lutning) * Math.cos(vinkel) > -0.0145;
}
