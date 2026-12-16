/** Gemensam HTTP-hjälp. Loggar aldrig headers eller token. */
function fetchJson_(url, options, sourceName) {
  var opts = Object.assign({ muteHttpExceptions: true }, options || {});
  var res = UrlFetchApp.fetch(url, opts);
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    throw httpError_(502, sourceName + ' svarade ' + code);
  }
  return JSON.parse(res.getContentText());
}

function cached_(key, ttlSec, fn) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var value = fn();
  var str = JSON.stringify(value);
  if (str.length < 90000) cache.put(key, str, ttlSec);
  return value;
}
