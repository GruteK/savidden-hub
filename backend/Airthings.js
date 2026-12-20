/**
 * Airthings (Niklas 2026-12-20): senaste mätvärdena från Airthings-mätarna (radon, CO2, VOC, temperatur,
 * fukt, tryck, partiklar ...) via Airthings Consumer API. BARA läsning: scope read:device:current_values,
 * inga anrop som styr något (API:ets remote-control för luftrenare används aldrig).
 *
 * Nycklar (Script Properties, sätts i Inställningar på webben, aldrig i repot):
 *   AIRTHINGS_CLIENT_ID, AIRTHINGS_CLIENT_SECRET  – appen registrerad på developer.airthings.com (Client Credentials).
 *   AIRTHINGS_ACCOUNT_ID                          – sparas automatiskt första gången (konsumentkontot byter aldrig id).
 *
 * Kvoten är ungefär 120 anrop i timmen. Därför:
 *   - token cachas tills 5 min före utgång (normalt 1 anrop/h),
 *   - enhetslistan cachas 6 h,
 *   - mätvärdena cachas 5 min (Airthings mätare skickar sällan oftare), alltså högst 12 anrop/h oavsett antal besökare,
 *   - senaste lyckade svar sparas 6 h och visas (märkt "gammalt") om Airthings inte svarar.
 */
var AIRTHINGS_TOKEN_URL_ = 'https://accounts-api.airthings.com/v1/token';
var AIRTHINGS_API_ = 'https://consumer-api.airthings.com/v1';
var AIRTHINGS_VARDEN_S_ = 300;
var AIRTHINGS_CACHE_NYCKLAR_ = ['airthings:token', 'airthings:enheter', 'airthings:varden', 'airthings:senast'];

function airthingsKonfigurerad_() {
  return !!(prop_('AIRTHINGS_CLIENT_ID') && prop_('AIRTHINGS_CLIENT_SECRET'));
}

function airthingsToken_(ny) {
  var cache = CacheService.getScriptCache();
  if (!ny) {
    var t = cache.get('airthings:token');
    if (t) return t;
  }
  var res = fetchJson_(AIRTHINGS_TOKEN_URL_, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: prop_('AIRTHINGS_CLIENT_ID', true),
      client_secret: prop_('AIRTHINGS_CLIENT_SECRET', true),
      scope: ['read:device:current_values']
    })
  }, 'airthings');
  if (!res || !res.access_token) throw markFailure_(sourceError_('airthings', 'auth', 'gav ingen token'));
  var ttl = Math.max(60, Math.min(21600, (Number(res.expires_in) || 3600) - 300));
  cache.put('airthings:token', res.access_token, ttl);
  return res.access_token;
}

/** GET mot Consumer API. Vid 401/403 hämtas en ny token och anropet görs om en gång. */
function airthingsGet_(path) {
  var hamta = function (token) {
    return fetchJson_(AIRTHINGS_API_ + path, { method: 'get', headers: { Authorization: 'Bearer ' + token } }, 'airthings');
  };
  try {
    return hamta(airthingsToken_(false));
  } catch (e) {
    if (e && e.code === 'auth') return hamta(airthingsToken_(true));
    throw e;
  }
}

function airthingsKonto_() {
  var id = prop_('AIRTHINGS_ACCOUNT_ID');
  if (id) return id;
  var res = airthingsGet_('/accounts');
  var konto = res && res.accounts && res.accounts[0];
  if (!konto || !konto.id) throw markFailure_(sourceError_('airthings', 'no_data', 'hittade inget konto'));
  PropertiesService.getScriptProperties().setProperty('AIRTHINGS_ACCOUNT_ID', String(konto.id));
  return String(konto.id);
}

function airthingsEnheter_(konto) {
  return cached_('airthings:enheter', 21600, function () {
    var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/devices');
    return (res && res.devices || []).map(function (d) {
      return { sn: String(d.serialNumber), namn: String(d.name || d.serialNumber), typ: String(d.type || ''), hem: d.home ? String(d.home) : null };
    });
  });
}

/** Hämtar nya värden från Airthings (högst var 5:e minut tack vare cachen). */
function airthingsHamta_() {
  var konto = airthingsKonto_();
  var enheter = airthingsEnheter_(konto);
  var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/sensors?unit=metric');
  var perSn = {};
  (res && res.results || []).forEach(function (r) { perSn[String(r.serialNumber)] = r; });
  var lista = enheter.map(function (d) {
    var r = perSn[d.sn] || {};
    var v = {};
    (r.sensors || []).forEach(function (s) {
      if (s && s.sensorType && typeof s.value === 'number') v[String(s.sensorType)] = { v: s.value, u: String(s.unit || '') };
    });
    return {
      sn: d.sn, namn: d.namn, typ: d.typ, hem: d.hem, v: v,
      matt: r.recorded ? String(r.recorded) : null,
      batteri: typeof r.batteryPercentage === 'number' ? r.batteryPercentage : null
    };
  });
  // Mätare som saknas i enhetslistan (nyss registrerade) tas också med, utan namn
  Object.keys(perSn).forEach(function (sn) {
    if (enheter.some(function (d) { return d.sn === sn; })) return;
    var r = perSn[sn], v = {};
    (r.sensors || []).forEach(function (s) { if (s && typeof s.value === 'number') v[String(s.sensorType)] = { v: s.value, u: String(s.unit || '') }; });
    lista.push({ sn: sn, namn: sn, typ: '', hem: null, v: v, matt: r.recorded || null, batteri: r.batteryPercentage == null ? null : r.batteryPercentage });
  });
  return { t: Date.now(), enheter: lista };
}

/** Webbens action "airthings": alla inloggade får se värdena (som Smarta hem). */
function apiAirthings_() {
  if (!airthingsKonfigurerad_()) return { konfigurerad: false, enheter: [] };
  var cache = CacheService.getScriptCache();
  var hit = cache.get('airthings:varden');
  if (hit) return JSON.parse(hit);
  var lock = LockService.getScriptLock();
  var last = lock.tryLock(15000);
  try {
    hit = cache.get('airthings:varden');
    if (hit) return JSON.parse(hit);
    var data = airthingsHamta_();
    data.konfigurerad = true;
    var str = JSON.stringify(data);
    cache.put('airthings:varden', str, AIRTHINGS_VARDEN_S_);
    cache.put('airthings:senast', str, 21600);
    return data;
  } catch (e) {
    var gammal = cache.get('airthings:senast');
    var info = errorInfo_(e);
    if (gammal) {
      var g = JSON.parse(gammal);
      g.gammal = true; g.fel = info && info.msg;
      return g;
    }
    if (e && e.status && e.status < 500) throw e;
    return { konfigurerad: true, enheter: [], fel: info && info.msg };
  } finally {
    if (last) lock.releaseLock();
  }
}

/**
 * Historik för en mätare (Niklas 2026-12-20: temperatur, radon och fukt, öppnas vid klick på sensorn).
 * Hämtas direkt från Airthings Sample History (GET /devices/{sn}/samples), samma scope. Upplösning väljs så att
 * varje period ryms i ett anrop (pageSize 5000) och svaret cachas, så kvoten (~120/h) räcker gott.
 */
var AIRTHINGS_PERIODER_ = Object.freeze({
  dygn: { ms: 86400000, res: null, ttl: 600 },
  vecka: { ms: 7 * 86400000, res: 'HOUR', ttl: 1800 },
  manad: { ms: 30 * 86400000, res: 'HOUR', ttl: 3600 },
  ar: { ms: 365 * 86400000, res: 'DAY', ttl: 21600 }
});
var AIRTHINGS_HIST_SENSORER_ = ['temp', 'radonShortTermAvg', 'humidity', 'co2'];

function apiAirthingsHistorik_(params) {
  if (!airthingsKonfigurerad_()) throw httpError_(400, 'Airthings är inte kopplat');
  var sn = String(params && params.sn || '');
  var period = String(params && params.period || 'vecka');
  var p = AIRTHINGS_PERIODER_[period];
  if (!p || !/^[0-9A-Za-z]{3,30}$/.test(sn)) throw httpError_(400, 'Fel mätare eller period');
  var konto = airthingsKonto_();
  if (!airthingsEnheter_(konto).some(function (d) { return d.sn === sn; })) throw httpError_(404, 'Okänd mätare');
  return cached_('airthings:hist:' + sn + ':' + period, p.ttl, function () {
    var slut = new Date(), start = new Date(slut.getTime() - p.ms);
    var q = '?start=' + encodeURIComponent(start.toISOString().slice(0, 19) + 'Z') + '&end=' + encodeURIComponent(slut.toISOString().slice(0, 19) + 'Z') +
      '&pageSize=5000&unit=metric' + (p.res ? '&resolution=' + p.res : '');
    var res = airthingsGet_('/accounts/' + encodeURIComponent(konto) + '/devices/' + sn + '/samples' + q);
    var data = res && res.data || {};
    var t = (data.time || []).map(function (x) { return Date.parse(x); });
    var serier = {};
    AIRTHINGS_HIST_SENSORER_.forEach(function (k) {
      var col = data[k];
      if (!Array.isArray(col) || !col.some(function (v) { return typeof v === 'number'; })) return;
      serier[k] = col.map(function (v) { return typeof v === 'number' ? Math.round(v * 10) / 10 : null; });
    });
    return { sn: sn, period: period, upplosning: p.res || 'raw', t: t, serier: serier, units: res && res.units || {}, hamtad: Date.now() };
  });
}

/** Kör i skripteditorn för att testa nycklarna. Loggar aldrig token eller hemlighet. */
function airthingsTesta() {
  AIRTHINGS_CACHE_NYCKLAR_.forEach(function (k) { CacheService.getScriptCache().remove(k); });
  var d = apiAirthings_();
  Logger.log(d.fel ? 'Fel: ' + d.fel : 'Airthings ok: ' + d.enheter.length + ' mätare: ' + d.enheter.map(function (x) { return x.namn + ' (' + Object.keys(x.v).join(', ') + ')'; }).join('; '));
}
