/**
 * Savidden Hub backend. Ett JSON-API som BARA läser data.
 *
 * Säkerhetsprinciper:
 *  - Varje anrop utom "summary" kräver ett Google ID-token för OWNER_EMAIL.
 *  - "summary" kräver FEED_KEY och returnerar bara en liten sammanfattning.
 *  - Endast åtgärderna i OWNER_ACTIONS_ finns. Det finns ingen åtgärd som styr någon enhet.
 *  - Interna funktioner slutar på "_" så att de inte kan köras som publika funktioner.
 */

var OWNER_ACTIONS_ = Object.freeze({
  me: function (params, user) { return { email: user.email }; },
  now: function () { return apiNow_(); },
  sync: function (params) { return apiSync_(params); },
  archive: function (params) { return apiArchive_(params); },
  archiveIndex: function () { return apiArchiveIndex_(); },
  vrmCodes: function () { return vrmCodes_(); }
});

function doGet() {
  // Hälsokontroll. Avslöjar inga data.
  return json_({ ok: true, service: 'savidden-hub' });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (body.length > 10000) throw httpError_(413, 'För stort anrop');
    var req = body ? JSON.parse(body) : {};
    var action = String(req.action || '');

    if (action === 'summary') {
      requireFeedKey_(req.feedKey);
      return json_({ ok: true, data: apiSummary_() });
    }

    var user = verifyIdToken_(req.idToken);
    if (!Object.prototype.hasOwnProperty.call(OWNER_ACTIONS_, action)) {
      throw httpError_(400, 'Okänd åtgärd');
    }
    var data = OWNER_ACTIONS_[action](req.params || {}, user);
    return json_({ ok: true, data: data });
  } catch (err) {
    var status = err.status || 500;
    if (status >= 500) console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, status: status, error: status >= 500 && !err.status ? 'Internt fel' : err.message });
  }
}

/**
 * Kör denna en gång från Apps Script-editorn efter att du lagt in Script Properties.
 * Den godkänner behörigheter och testar anslutningarna utan att visa några token.
 */
function checkSetup() {
  var keys = ['OWNER_EMAIL', 'GOOGLE_CLIENT_ID', 'TIBBER_TOKEN', 'VRM_TOKEN', 'VRM_INSTALLATION_ID',
    'DRIVE_FOLDER_ID', 'IMPORT_SHEET_ID', 'ARCHIVE_SHEET_ID'];
  keys.forEach(function (k) { console.log(k + ': ' + (prop_(k) ? 'OK' : 'SAKNAS')); });
  console.log('FEED_KEY: ' + (prop_('FEED_KEY').length >= 32 ? 'OK' : 'av (valfri)'));
  try {
    var p = tibberPrices_();
    console.log('Tibber: OK, pris nu ' + (p.current && p.current.total) + ' kr/kWh, ' + p.today.length + ' prispunkter idag');
  } catch (err) { console.log('Tibber: FEL ' + err.message); }
  try {
    var v = vrmNow_();
    console.log('VRM: OK, batteri ' + v.batterySoc + ' %, sol ' + v.pvPower + ' W');
  } catch (err2) { console.log('VRM: FEL ' + err2.message); }
  try {
    dataFolder_('arkiv');
    saveIndex_(Object.assign(readIndex_(), { dirty: true }));
    sheet_('import', 'logg');
    sheet_('archive', 'vrm_dag');
    console.log('Drive och Sheets: OK');
  } catch (err3) { console.log('Drive/Sheets: FEL ' + err3.message); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
