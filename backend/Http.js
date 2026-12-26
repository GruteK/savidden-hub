/**
 * Gemensam HTTP-hjälp för integrationerna (Tibber, VRM, ...). Loggar aldrig headers eller token.
 *
 * - Omförsök med backoff vid 429, 5xx och nätverksfel (respekterar Retry-After, högst ~20 s totalt).
 * - Fel får en stabil kod per källa: auth | rate_limited | unavailable | bad_response | no_data.
 * - Varje källas senaste lyckade anrop och senaste fel sparas (sourceHealth_) för status-vyn.
 */

var HTTP_MAX_ATTEMPTS_ = 3;
var HTTP_MAX_WAIT_MS_ = 20000;

function fetchJson_(url, options, sourceName) {
  var opts = Object.assign({ muteHttpExceptions: true }, options || {});
  var graphql = !!opts.graphql;
  delete opts.graphql;
  var started = Date.now();
  var lastErr = null;
  for (var attempt = 1; attempt <= HTTP_MAX_ATTEMPTS_; attempt++) {
    var res = null;
    try {
      res = UrlFetchApp.fetch(url, opts);
    } catch (netErr) {
      lastErr = sourceError_(sourceName, 'unavailable', 'nätverksfel');
    }
    if (res) {
      var code = res.getResponseCode();
      if (code >= 200 && code < 300) {
        var json;
        try {
          json = JSON.parse(res.getContentText());
        } catch (parseErr) {
          throw markFailure_(sourceError_(sourceName, 'bad_response', 'svarade inte med JSON'));
        }
        markSuccess_(sourceName);
        return json;
      }
      if (code === 400 && graphql) {
        // GraphQL-servrar svarar ibland 400 med { errors: [...] }; låt anroparen tolka felen.
        try { return JSON.parse(res.getContentText()); } catch (e) { /* faller igenom */ }
      }
      if (code === 401 || code === 403) {
        throw markFailure_(sourceError_(sourceName, 'auth', 'nekade åtkomst (' + code + '), kontrollera token'));
      }
      if (code !== 429 && code < 500) {
        throw markFailure_(sourceError_(sourceName, 'bad_response', 'svarade ' + code));
      }
      lastErr = sourceError_(sourceName, code === 429 ? 'rate_limited' : 'unavailable', 'svarade ' + code);
    }
    if (attempt === HTTP_MAX_ATTEMPTS_) break;
    var wait = retryDelayMs_(res, attempt);
    if (Date.now() - started + wait > HTTP_MAX_WAIT_MS_) break;
    Utilities.sleep(wait);
  }
  throw markFailure_(lastErr);
}

/** Retry-After (sekunder) om den finns och är rimlig, annars 1 s, 2 s, 4 s ... plus slumpad jitter. */
function retryDelayMs_(res, attempt) {
  var headers = res ? res.getHeaders() : {};
  var ra = Number(headers['Retry-After'] || headers['retry-after']);
  var base = !isNaN(ra) && ra > 0 ? Math.min(ra, 15) * 1000 : 1000 * Math.pow(2, attempt - 1);
  return base + Math.floor(Math.random() * 250);
}

function sourceError_(source, code, message) {
  var err = httpError_(502, source + ': ' + message);
  err.source = source;
  err.code = code;
  return err;
}

/** Fel som klienten kan visa: { code, msg }. Aldrig stackar eller token. */
function errorInfo_(err) {
  if (!err) return null;
  return { code: err.code || 'unavailable', msg: String(err.message || err).slice(0, 200) };
}

/* ---------- Källornas hälsa ----------
 * Sparas i Script Properties som HEALTH_<källa>. För att hålla nere antalet skrivningar
 * skrivs ett lyckat anrop bara om status ändrats eller om senaste notering är äldre än 10 min.
 */

function markSuccess_(source) {
  if (!source) return;
  try {
    var h = sourceHealth_(source);
    var now = Date.now();
    if (h.ok && h.lastOk && now - Date.parse(h.lastOk) < 600000) return;
    h.ok = true;
    h.lastOk = new Date(now).toISOString();
    PropertiesService.getScriptProperties().setProperty('HEALTH_' + source, JSON.stringify(h));
  } catch (e) { /* hälsa får aldrig stoppa ett anrop */ }
}

function markFailure_(err) {
  if (err && err.source) {
    try {
      var h = sourceHealth_(err.source);
      h.ok = false;
      h.lastError = { at: new Date().toISOString(), code: err.code, msg: String(err.message).slice(0, 200) };
      PropertiesService.getScriptProperties().setProperty('HEALTH_' + err.source, JSON.stringify(h));
    } catch (e) { /* ignorera */ }
  }
  return err;
}

function sourceHealth_(source) {
  var raw = PropertiesService.getScriptProperties().getProperty('HEALTH_' + source);
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function cached_(key, ttlSec, fn) {
  var hit = cacheText_(key);
  if (hit) return JSON.parse(hit);
  var value = fn();
  var str = JSON.stringify(value);
  if (str.length < 90000) CacheService.getScriptCache().put(key, str, ttlSec);
  delaText_(key, str);
  return value;
}
