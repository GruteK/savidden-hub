/**
 * Statusvy för ägaren: hur mår integrationerna och jobben? Bara läsning, inga hemligheter.
 * Används av åtgärden "status" (kräver inloggning).
 */

var STATUS_SOURCES_ = ['Tibber', 'VRM', 'Nedis'];

function apiStatus_() {
  var props = PropertiesService.getScriptProperties();
  var sources = {};
  STATUS_SOURCES_.forEach(function (s) {
    var h = sourceHealth_(s);
    sources[s] = {
      configured: s === 'Tibber' ? !!props.getProperty('TIBBER_TOKEN')
        : s === 'Nedis' ? !!props.getProperty('NEDIS_AUTH')
        : !!(props.getProperty('VRM_TOKEN') && props.getProperty('VRM_INSTALLATION_ID')),
      ok: h.ok === undefined ? null : h.ok,
      lastOk: h.lastOk || null,
      lastError: h.lastError || null
    };
  });

  var index = readIndex_();
  var prices = readPart_('prices') || { today: [], tomorrow: [] };
  return {
    checkedAt: new Date().toISOString(),
    sources: sources,
    alerts: activeAlerts_(),
    jobs: lastJobRuns_(),
    data: {
      indexVersion: index.version || null,
      partitions: Object.keys(index.parts || {}).length,
      pricesToday: (prices.today || []).length,
      pricesTomorrow: (prices.tomorrow || []).length
    },
    triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }),
    codeVersion: (props.getProperty('GITHUB_SHA') || '').slice(0, 7) || null
  };
}

/** Senaste körning per jobb, och senaste fel, ur loggbladet (högst 200 rader bakåt). */
function lastJobRuns_() {
  var out = {};
  try {
    var sh = sheet_('import', 'logg');
    var last = sh.getLastRow();
    if (last < 2) return out;
    var n = Math.min(200, last - 1);
    var rows = sh.getRange(last - n + 1, 1, n, 4).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i], job = String(r[1]);
      var at = r[0] instanceof Date ? r[0].toISOString() : String(r[0]);
      var j = out[job] = out[job] || {};
      if (!j.last) j.last = { at: at, status: String(r[2]), msg: String(r[3]).slice(0, 200) };
      if (!j.lastError && r[2] === 'FEL') j.lastError = { at: at, msg: String(r[3]).slice(0, 200) };
    }
  } catch (err) {
    out._fel = err.message;
  }
  return out;
}
