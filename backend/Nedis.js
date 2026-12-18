/**
 * Nedis SmartLife (Tuya-moln) via samma inloggning som Home Assistants officiella Tuya-integration:
 * du skannar en QR-kod i Smart Life-appen en gång. Inget utvecklarkonto hos Tuya behövs.
 * Protokollet följer Tuyas egen SDK, tuya-device-sharing-sdk (customerapi.py och user.py).
 *
 * Läsning: hem, enheter och status. Styrning: BARA enheter i NEDIS_TILLATNA och BARA kommandon
 * i NEDIS_KODER_ (av/på, ljusstyrka, färgtemperatur). Varje kommando loggas. Den här modulen kan
 * aldrig nå Victron eller Tibber.
 *
 * Script Properties:
 *   NEDIS_TILLATNA  kommaseparerade enhets-id:n som får styras (tom = ingen styrning, bara läsning)
 *   NEDIS_AUTH      sätts av inloggningen (token, endpoint). Rör inte.
 *
 * Inloggning från skripteditorn: sätt NEDIS_USER_CODE (Smart Life > Jag > Inställningar >
 * Konto och säkerhet > Användarkod) och kör nedisLoggaIn(). Öppna länken i loggen, skanna
 * QR-koden med Smart Life-appen och godkänn inom 4 minuter.
 */

var NEDIS_CLIENT_ID_ = 'HA_3y9q4ak7g4ephrvke';
var NEDIS_SCHEMA_ = 'haauthorize';
var NEDIS_LOGIN_HOST_ = 'https://apigw.iotbing.com';
var NEDIS_ENDPOINT_RE_ = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(tuyaeu|tuyaus|tuyacn|tuyain|iotbing|wgine)\.com$/;
var NEDIS_KODER_ = {
  switch_led: 'bool', switch: 'bool', switch_1: 'bool', switch_2: 'bool', switch_3: 'bool', switch_4: 'bool',
  bright_value: 'int', bright_value_v2: 'int', temp_value: 'int', temp_value_v2: 'int'
};

/* ---------- Inloggning ---------- */

/** Steg 1: hämtar en QR-kod. Returnerar QR-texten och en GIF som data-URL. */
function nedisLoginStart_(userCode) {
  userCode = String(userCode || '').trim();
  if (!/^[A-Za-z0-9]{4,40}$/.test(userCode)) throw httpError_(400, 'Ogiltig användarkod från Smart Life');
  var json = fetchJson_(NEDIS_LOGIN_HOST_ + '/v1.0/m/life/home-assistant/qrcode/tokens?clientid=' + NEDIS_CLIENT_ID_ +
    '&usercode=' + encodeURIComponent(userCode) + '&schema=' + NEDIS_SCHEMA_, { method: 'post' }, 'Nedis');
  if (!json.success || !json.result || !json.result.qrcode) {
    throw sourceError_('Nedis', 'auth', 'kunde inte skapa QR-kod: ' + (json.msg || json.code || 'okänt fel'));
  }
  var qrData = 'tuyaSmart--qrLogin?token=' + json.result.qrcode;
  PropertiesService.getScriptProperties().setProperty('NEDIS_PENDING',
    JSON.stringify({ userCode: userCode, qr: json.result.qrcode, at: Date.now() }));
  var q = qrcode(0, 'Q');
  q.addData(qrData);
  q.make();
  return { qrData: qrData, qrImage: q.createDataURL(6, 4) };
}

/** Steg 2: kollar om QR-koden har godkänts i appen. Sparar token när den har det. */
function nedisLoginCheck_() {
  var props = PropertiesService.getScriptProperties();
  var pending = JSON.parse(props.getProperty('NEDIS_PENDING') || 'null');
  if (!pending) throw httpError_(400, 'Ingen pågående inloggning');
  var json = fetchJson_(NEDIS_LOGIN_HOST_ + '/v1.0/m/life/home-assistant/qrcode/tokens/' + encodeURIComponent(pending.qr) +
    '?clientid=' + NEDIS_CLIENT_ID_ + '&usercode=' + encodeURIComponent(pending.userCode), { method: 'get' }, 'Nedis');
  if (!json.success) return { done: false, msg: json.msg || null };
  var r = json.result || {};
  if (!r.access_token || !r.endpoint) throw sourceError_('Nedis', 'bad_response', 'inloggningen saknar token');
  // Token skickas till endpoint vid varje anrop: bara Tuyas egna https-adresser godtas.
  if (!NEDIS_ENDPOINT_RE_.test(r.endpoint)) throw sourceError_('Nedis', 'bad_response', 'oväntad serveradress: ' + r.endpoint);
  props.setProperty('NEDIS_AUTH', JSON.stringify({
    t: json.t, uid: r.uid, expire_time: r.expire_time, access_token: r.access_token,
    refresh_token: r.refresh_token, endpoint: r.endpoint, terminal_id: r.terminal_id, user_code: pending.userCode
  }));
  props.deleteProperty('NEDIS_PENDING');
  CacheService.getScriptCache().remove('nedis:devices');
  return { done: true };
}

/** Kör från skripteditorn. Sparar QR-koden som bild i Drive-mappen och väntar på att du skannar den. */
function nedisLoggaIn() {
  var start = nedisLoginStart_(prop_('NEDIS_USER_CODE', true));
  var b64 = start.qrImage.split(',')[1];
  var file = DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true))
    .createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/gif', 'nedis-qr.gif'));
  console.log('Öppna och skanna med Smart Life-appen: ' + file.getUrl());
  try {
    for (var i = 0; i < 80; i++) {
      Utilities.sleep(3000);
      var r = nedisLoginCheck_();
      if (r.done) {
        var n = nedisDevices_().length;
        console.log('Inloggad. Hittade ' + n + ' enheter.');
        logJob_('nedis', 'OK', 'Inloggad, ' + n + ' enheter');
        return;
      }
    }
    console.log('Ingen skanning inom 4 minuter. Kör nedisLoggaIn() igen.');
  } finally {
    file.setTrashed(true);
  }
}

/** Kör från skripteditorn: listar alla enheter med id, så du kan välja vilka som ska in i NEDIS_TILLATNA. */
function nedisLista() {
  CacheService.getScriptCache().remove('nedis:devices');
  nedisDevices_().forEach(function (d) {
    var lampa = NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1;
    console.log((d.online ? '' : '[offline] ') + d.name + ' | ' + d.id + ' | ' + d.category +
      (lampa ? ' (lampa)' : ' (kan inte styras)') + (d.controllable ? ' | TILLÅTEN' : '') + ' | ' + d.home);
  });
}

/** Loggar ut och glömmer token. */
function nedisLoggaUt() {
  PropertiesService.getScriptProperties().deleteProperty('NEDIS_AUTH');
  CacheService.getScriptCache().remove('nedis:devices');
  console.log('Nedis utloggad.');
}

/* ---------- Läsning ---------- */

/** Alla enheter i alla hem, med status. Cachas 60 s. */
function nedisDevices_() {
  return cached_('nedis:devices', 60, function () {
    var homes = nedisCall_('GET', '/v1.0/m/life/users/homes') || [];
    var allowed = nedisAllowed_();
    var out = [];
    homes.forEach(function (home) {
      var devs = nedisCall_('GET', '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) }) || [];
      devs.forEach(function (d) {
        var status = {};
        (d.status || []).forEach(function (s) { if (s && s.code !== undefined) status[s.code] = s.value; });
        out.push({
          id: d.id, name: d.name, category: d.category, product: d.product_name || null,
          online: !!d.online, home: home.name, status: status, controllable: allowed.indexOf(d.id) !== -1 && NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1
        });
      });
    });
    return out;
  });
}

/* ---------- Styrning ---------- */

/**
 * Skickar kommandon till EN tillåten enhet. params: { id, commands: [{ code, value }] }.
 * Bara koder i NEDIS_KODER_ och bara enheter i NEDIS_TILLATNA.
 */
function nedisSet_(params) {
  var id = String(params.id || '');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
  if (nedisAllowed_().indexOf(id) === -1) throw httpError_(403, 'Enheten får inte styras (lägg till den i NEDIS_TILLATNA)');
  var cmds = Array.isArray(params.commands) ? params.commands : [];
  if (!cmds.length || cmds.length > 4) throw httpError_(400, 'Ange 1–4 kommandon');
  cmds = cmds.map(function (c) {
    var type = NEDIS_KODER_[c && c.code];
    if (!type) throw httpError_(400, 'Kommandot är inte tillåtet: ' + (c && c.code));
    if (type === 'bool' && typeof c.value !== 'boolean') throw httpError_(400, c.code + ' ska vara true/false');
    if (type === 'int' && !(Number.isInteger(c.value) && c.value >= 0 && c.value <= 1000)) {
      throw httpError_(400, c.code + ' ska vara ett heltal 0–1000');
    }
    return { code: c.code, value: c.value };
  });
  var dev = nedisDevices_().filter(function (d) { return d.id === id; })[0];
  if (!dev) throw httpError_(404, 'Enheten finns inte');
  if (NEDIS_LAMP_CATEGORIES_.indexOf(dev.category) === -1) {
    throw httpError_(403, dev.name + ' är inte en lampa (kategori ' + dev.category + ') och får inte styras härifrån');
  }
  nedisCall_('POST', '/v1.1/m/thing/' + id + '/commands', null, { commands: cmds });
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'STYR', dev.name + ': ' + cmds.map(function (c) { return c.code + '=' + c.value; }).join(', '));
  return { ok: true };
}

/**
 * Bara lampkategorier får styras (Tuya-kategorier). Stickproppar (cz, pc) och allt annat blockeras,
 * eftersom en stickpropp kan sitta på frysarna eller djurvärmen. Vanliga strömbrytare (kg) blockeras av samma skäl.
 */
var NEDIS_LAMP_CATEGORIES_ = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];

function nedisAllowed_() {
  return prop_('NEDIS_TILLATNA').split(',').map(function (s) { return s.trim(); }).filter(String);
}

/* ---------- Signerade och krypterade anrop (enligt tuya-device-sharing-sdk) ---------- */

function nedisAuth_() {
  var raw = PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH');
  if (!raw) throw sourceError_('Nedis', 'auth', 'inte inloggad, kör nedisLoggaIn()');
  var auth = JSON.parse(raw);
  if (!NEDIS_ENDPOINT_RE_.test(auth.endpoint)) throw sourceError_('Nedis', 'auth', 'oväntad serveradress, logga in igen');
  return auth;
}

function nedisRequest_(method, path, params, body, noRefresh) {
  var auth = noRefresh ? nedisAuth_() : nedisRefreshIfNeeded_();
  var rid = Utilities.getUuid();
  var hashKey = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rid + auth.refresh_token, Utilities.Charset.UTF_8));
  var secret = hex_(Utilities.computeHmacSha256Signature(hashKey, rid, Utilities.Charset.UTF_8)).slice(0, 16);

  var queryEnc = '', bodyEnc = '', url = auth.endpoint + path;
  if (params && Object.keys(params).length) {
    queryEnc = nedisEncrypt_(JSON.stringify(params), secret);
    url += '?encdata=' + encodeURIComponent(queryEnc);
  }
  if (body && Object.keys(body).length) bodyEnc = nedisEncrypt_(JSON.stringify(body), secret);

  var headers = {
    'X-appKey': NEDIS_CLIENT_ID_, 'X-requestId': rid, 'X-sid': '',
    'X-time': String(Date.now()), 'X-token': auth.access_token
  };
  var signStr = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token']
    .filter(function (k) { return headers[k] !== ''; })
    .map(function (k) { return k + '=' + headers[k]; }).join('||') + queryEnc + bodyEnc;
  headers['X-sign'] = hex_(Utilities.computeHmacSha256Signature(signStr, hashKey, Utilities.Charset.UTF_8));
  delete headers['X-sid'];

  var opts = { method: method.toLowerCase(), headers: headers };
  if (bodyEnc) { opts.contentType = 'application/json'; opts.payload = JSON.stringify({ encdata: bodyEnc }); }
  var json = fetchJson_(url, opts, 'Nedis');
  if (!json.success) {
    var code = String(json.code || '');
    var kind = /^(1010|1011|1012|1004)$/.test(code) || /token/i.test(json.msg || '') ? 'auth' : 'bad_response';
    throw markFailure_(sourceError_('Nedis', kind, (json.msg || 'fel') + ' (' + code + ')'));
  }
  var result = json.result;
  if (typeof result === 'string' && result) {
    var text = nedisDecrypt_(result, secret);
    try { result = JSON.parse(text); } catch (e) { result = text; }
  }
  return { t: json.t, result: result === undefined ? null : result };
}

/** Som nedisRequest_ men returnerar bara resultatet. */
function nedisCall_(method, path, params, body) {
  return nedisRequest_(method, path, params, body).result;
}

/** Förnyar access-token en minut innan den går ut. Under skriptlås så att två anrop inte förnyar samtidigt. */
function nedisRefreshIfNeeded_() {
  var auth = nedisAuth_();
  var expireAt = Number(auth.t) + Number(auth.expire_time) * 1000;
  if (expireAt - 60000 > Date.now()) return auth;
  var lock = null;
  if (!LOCK_HELD_) {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) throw sourceError_('Nedis', 'unavailable', 'kunde inte förnya token (låst)');
  }
  try {
    auth = nedisAuth_(); // någon annan kan ha hunnit förnya
    if (Number(auth.t) + Number(auth.expire_time) * 1000 - 60000 > Date.now()) return auth;
    var r = nedisRequest_('GET', '/v1.0/m/token/' + auth.refresh_token, null, null, true);
    var res = r.result || {};
    if (!res.accessToken) throw markFailure_(sourceError_('Nedis', 'auth', 'kunde inte förnya token, logga in igen'));
    auth.t = r.t; auth.expire_time = res.expireTime; auth.uid = res.uid;
    auth.access_token = res.accessToken; auth.refresh_token = res.refreshToken;
    PropertiesService.getScriptProperties().setProperty('NEDIS_AUTH', JSON.stringify(auth));
    return auth;
  } finally {
    if (lock) lock.releaseLock();
  }
}

/** base64(nonce) + base64(chiffertext+tagg), som i SDK:n. */
function nedisEncrypt_(text, secret) {
  var alphabet = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678', nonce = '';
  for (var i = 0; i < 12; i++) nonce += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  var ct = aesGcmEncrypt_(utf8Bytes_(secret), utf8Bytes_(nonce), utf8Bytes_(text));
  return Utilities.base64Encode(utf8Bytes_(nonce).map(signedByte_)) + Utilities.base64Encode(ct.map(signedByte_));
}

function nedisDecrypt_(b64, secret) {
  var bytes = Utilities.base64Decode(b64).map(function (b) { return b & 0xff; });
  var plain = aesGcmDecrypt_(utf8Bytes_(secret), bytes.slice(0, 12), bytes.slice(12));
  return Utilities.newBlob(plain.map(signedByte_)).getDataAsString('UTF-8');
}

function utf8Bytes_(s) { return Utilities.newBlob(String(s)).getBytes().map(function (b) { return b & 0xff; }); }
function signedByte_(b) { return b > 127 ? b - 256 : b; }
function hex_(bytes) {
  return bytes.map(function (b) { var v = (b & 0xff).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}
