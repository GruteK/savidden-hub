/**
 * Larm för Victron-anläggningen (frysar, värme och kameror i djurstugan). Bara läsning:
 * larmen tittar på nu-läget och styr aldrig något.
 *
 * Regler (gränser kan ändras i Script Properties):
 *   soc_low      batteriet under LARM_SOC_LAG % (standard 30) = varning, under LARM_SOC_KRITISK % (15) = kritiskt.
 *                Släpper först när batteriet är 5 procentenheter över varningsgränsen.
 *   vrm_offline  anläggningen har inte rapporterat till VRM på LARM_OFFLINE_MIN minuter (30),
 *                eller VRM har inte gått att nå på lika länge.
 * Ett larm meddelas när det uppstår, när det blir värre, var 6:e timme medan det pågår och när det släpper.
 * Aktiva larm sparas i Script Property LARM_STATE och visas i status (och kan läsas av feeden via activeAlerts_).
 */

var ALERT_REPEAT_MS_ = 6 * 3600000;

function checkAlerts_(now) {
  var props = PropertiesService.getScriptProperties();
  var socLow = Number(props.getProperty('LARM_SOC_LAG')) || 30;
  var socCrit = Number(props.getProperty('LARM_SOC_KRITISK')) || 15;
  var offlineMs = (Number(props.getProperty('LARM_OFFLINE_MIN')) || 30) * 60000;
  if (!props.getProperty('VRM_TOKEN')) return;

  var state = alertState_();
  var t = Date.now();
  var v = now && now.vrm;

  // Batteri
  var soc = v && v.batterySoc;
  if (soc !== null && soc !== undefined) {
    var level = soc < socCrit ? 'kritiskt' : soc < socLow ? 'varning' : null;
    var cleared = soc >= socLow + 5;
    updateAlert_(state, 'soc_low', level, cleared,
      'Djurstugans batteri är ' + Math.round(soc) + ' %' + (v.batteryPower !== null && v.batteryPower < 0
        ? ' och laddar ur med ' + Math.round(-v.batteryPower) + ' W' : ''), t);
  }

  // Tystnad: senaste rapport från anläggningen, eller hur länge VRM har varit onåbart
  var lastSeen = v && v.dataAt ? Date.parse(v.dataAt) : null;
  if (!v) {
    state._vrmFailSince = state._vrmFailSince || t;
    lastSeen = state._lastSeen || state._vrmFailSince;
  } else {
    delete state._vrmFailSince;
    if (lastSeen) state._lastSeen = lastSeen;
  }
  var silentMs = lastSeen ? t - lastSeen : 0;
  updateAlert_(state, 'vrm_offline', silentMs > offlineMs ? 'kritiskt' : null, silentMs <= offlineMs,
    silentMs <= offlineMs ? 'Victron rapporterar igen'
    : v ? 'Victron har inte rapporterat sedan ' + fmtTime_(lastSeen)
      : 'VRM går inte att nå sedan ' + fmtTime_(lastSeen) + (now && now.vrmError ? ' (' + now.vrmError + ')' : ''), t);

  saveAlertState_(state);
}

function updateAlert_(state, id, level, cleared, msg, t) {
  var a = state[id];
  if (level) {
    var rank = { varning: 1, kritiskt: 2 };
    if (!a) {
      a = state[id] = { id: id, level: level, since: new Date(t).toISOString(), msg: msg };
      notifyAlert_(a, 'nytt');
      a.notifiedAt = t;
    } else {
      var worse = rank[level] > rank[a.level];
      a.level = worse ? level : a.level;
      a.msg = msg;
      if (worse || t - (a.notifiedAt || 0) > ALERT_REPEAT_MS_) {
        notifyAlert_(a, worse ? 'värre' : 'pågår');
        a.notifiedAt = t;
      }
    }
  } else if (a && cleared) {
    a.msg = msg;
    notifyAlert_(a, 'över');
    delete state[id];
  }
}

/** Kanal för meddelanden. Loggar alltid i loggarket; fler kanaler (mejl, launcher) kopplas in här. */
function notifyAlert_(alert, event) {
  var text = (event === 'över' ? 'Larm över: ' : 'LARM (' + alert.level + '): ') + alert.msg;
  logJob_('larm', event === 'över' ? 'OK' : 'LARM', text);
}

/** Aktiva larm, utan interna fält. */
function activeAlerts_() {
  var state = alertState_();
  return Object.keys(state).filter(function (k) { return k.charAt(0) !== '_'; }).map(function (k) {
    var a = state[k];
    return { id: a.id, level: a.level, since: a.since, msg: a.msg };
  });
}

function alertState_() {
  var raw = PropertiesService.getScriptProperties().getProperty('LARM_STATE');
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function saveAlertState_(state) {
  var props = PropertiesService.getScriptProperties();
  var text = JSON.stringify(state);
  if (props.getProperty('LARM_STATE') !== text) props.setProperty('LARM_STATE', text);
}

function fmtTime_(ms) {
  return ms ? Utilities.formatDate(new Date(ms), 'Europe/Stockholm', 'd MMM HH:mm') : 'okänd tid';
}
