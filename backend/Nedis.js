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
      (lampa ? ' (lampa)' : ' (kan inte styras)') + (d.controllable ? ' | TILLÅTEN' : '') +
      (d.powerW !== undefined ? ' | ' + d.powerW + ' W, ' + d.todayKwh + ' kWh i dag' : '') + ' | ' + d.home);
  });
}

/** Loggar ut och glömmer token. */
function nedisLoggaUt() {
  PropertiesService.getScriptProperties().deleteProperty('NEDIS_AUTH');
  CacheService.getScriptCache().remove('nedis:devices');
  console.log('Nedis utloggad.');
}

/* ---------- Läsning ---------- */

/**
 * Egna namn som ersätter namnen från Smart Life överallt i hubben (webb, feed, launcher, regler).
 * Nyckel = namnet i Smart Life, gemener utan mellanslag. Niklas 2026-12-19:
 * Sänglampa 1 = Jessis lampa, Sänglampa 2 = Niklas lampa.
 */
var NEDIS_NAMNBYTEN_ = {
  'sänglampa1': 'Jessis lampa',
  'sänglampa2': 'Niklas lampa'
};
function nedisNamn_(namn) {
  var nyckel = String(namn || '').toLowerCase().replace(/\s+/g, '');
  return NEDIS_NAMNBYTEN_[nyckel] || namn;
}

/** Alla enheter i alla hem, med status. Cachas 60 s. */
function nedisDevices_() {
  return cached_('nedis:devices', 60, function () {
    var homes = nedisCall_('GET', '/v1.0/m/life/users/homes') || [];
    var allowed = nedisAllowed_();
    var dolda = nedisDolda_();
    var out = [];
    homes.forEach(function (home) {
      var devs = nedisCall_('GET', '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) }) || [];
      devs.forEach(function (d) {
        var status = {};
        (d.status || []).forEach(function (s) { if (s && s.code !== undefined) status[s.code] = s.value; });
        var dev = {
          id: d.id, name: nedisNamn_(d.name), category: d.category, product: d.product_name || null,
          online: !!d.online, home: home.name, status: status, controllable: allowed.indexOf(d.id) !== -1 && nedisKanStyras_(d),
          canAllow: nedisKanStyras_(d),
          hidden: dolda.indexOf(d.id) !== -1,
          camera: nedisArKamera_(d), cameraAllowed: nedisArKamera_(d) && nedisKamerorLista_().indexOf(d.id) !== -1
        };
        if (status.cur_power !== undefined) {
          var sc = {};
          try { sc = nedisScales_(d.id); } catch (e) { /* standardskalor används */ }
          dev.powerW = nedisScaled_(status.cur_power, sc.cur_power, 1);
          if (status.cur_voltage !== undefined) dev.voltageV = nedisScaled_(status.cur_voltage, sc.cur_voltage, 1);
          if (status.cur_current !== undefined) dev.currentMa = nedisScaled_(status.cur_current, sc.cur_current, 0);
        }
        out.push(dev);
      });
    });
    brandKolla_(out);   // före allt annat: ett brandlarm ska ut till telefonerna direkt (Brand.js)
    elvaktKolla_(out);  // är båda kaninkamerorna borta är troligen elen det också (Elvakt.js)
    var rooms = {};
    try { rooms = nedisRooms_(out.map(function (d) { return d.id; })); } catch (e) { /* rum är bara visning */ }
    out.forEach(function (d) {
      var r = rooms[d.id];
      d.room = r ? r.name : null;
      d.roomOrder = r ? r.order : null;
    });
    var energy = nedisEnergyState_();
    var manad = nedisManad_(energy);
    out.forEach(function (d) {
      if (d.powerW === undefined) return;
      d.todayKwh = Math.round((energy.wh[d.id] || 0) / 10) / 100;
      // Månaden hittills = avslutade dagar denna månad + idag (designtråden 2026-12-18, för nyckeltalskorten)
      d.monthKwh = Math.round(((manad[d.id] || 0) + (energy.wh[d.id] || 0)) / 10) / 100;
    });
    return out;
  });
}

/* ---------- Förbrukning (stickproppar med energimätning). Bara läsning. ---------- */

/** Skala per statuskod ur enhetens specifikation (t.ex. cur_power i 0,1 W => scale 1). Cachas 6 h. */
function nedisScales_(id) {
  return cached_('nedis:spec:' + id, 21600, function () {
    var spec = nedisCall_('GET', '/v1.1/m/life/' + id + '/specifications') || {};
    var out = {};
    (spec.status || []).forEach(function (st) {
      try { var v = JSON.parse(st.values || '{}'); if (v.scale !== undefined) out[st.code] = Number(v.scale); } catch (e) { /* ignorera */ }
    });
    return out;
  });
}

function nedisScaled_(raw, scale, fallback) {
  var n = Number(raw);
  if (isNaN(n)) return null;
  var s = scale === undefined || isNaN(scale) ? fallback : scale;
  return Math.round(n / Math.pow(10, s) * 10) / 10;
}

/**
 * Wh per enhet för avslutade dagar i innevarande månad. Hålls i NEDIS_ENERGI (manad/manadKey) och fylls
 * vid dygnsskiftet i nedisSample_. Första gången en månad läses den i stället ur arket nedis_dag. Bara läsning.
 */
function nedisManad_(st) {
  var nu = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM');
  if (st.manadKey === nu && st.manad) return st.manad;
  return cached_('nedis:manad:' + nu, 3600, function () { return nedisManadArk_(nu); });
}

/** Summerar arket nedis_dag för en månad (ÅÅÅÅ-MM) till Wh per enhets-id. */
function nedisManadArk_(nu) {
  var ut = {};
  try {
    var sh = sheet_('import', 'nedis_dag'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      var dag = r[1] instanceof Date ? Utilities.formatDate(r[1], 'Europe/Stockholm', 'yyyy-MM-dd') : String(r[1]).replace(/^'/, '');
      if (dag.slice(0, 7) === nu && r[2]) ut[r[2]] = (ut[r[2]] || 0) + (Number(r[4]) || 0) * 1000;
    });
  } catch (e) { /* arket finns inte än */ }
  return ut;
}

function nedisEnergyState_() {
  var raw = PropertiesService.getScriptProperties().getProperty('NEDIS_ENERGI');
  try { return raw ? JSON.parse(raw) : { date: null, last: 0, wh: {}, names: {} }; } catch (e) { return { date: null, last: 0, wh: {}, names: {} }; }
}

/**
 * Körs var 5:e minut (jobRefreshNow). Integrerar effekten till Wh per enhet och dag.
 * Vid dygnsskifte skrivs gårdagens kWh till arket nedis_dag.
 */
function nedisSample_() {
  if (!PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH')) return;
  // Listan är högst en minut gammal. Reglerna och launcherna har ofta just hämtat den, så Tuya behöver inte frågas igen.
  var devices = nedisDevices_().filter(function (d) { return d.powerW !== undefined && d.powerW !== null; });
  if (!devices.length) return;
  var st = nedisEnergyState_();
  var now = Date.now();
  var today = Utilities.formatDate(new Date(now), 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.date && st.date !== today) {
    var rows = Object.keys(st.wh).map(function (id) {
      return [st.date + ' ' + id, st.date, id, st.names[id] || '', Math.round(st.wh[id]) / 1000, new Date()];
    });
    if (rows.length) upsertSheet_('nedis_dag', rows);
    // Månadssumman räknas om ur arket (som nu har gårdagen); ny månad börjar om från noll
    var nyManad = today.slice(0, 7);
    var manad = st.date.slice(0, 7) === nyManad ? nedisManadArk_(nyManad) : {};
    CacheService.getScriptCache().remove('nedis:manad:' + nyManad);
    st = { date: today, last: st.last, wh: {}, names: {}, manad: manad, manadKey: nyManad };
  }
  st.date = today;
  var dtMs = st.last ? Math.min(now - st.last, 15 * 60000) : 0; // högst 15 min om ett prov missats
  devices.forEach(function (d) {
    st.names[d.id] = d.name;
    if (d.online) st.wh[d.id] = (st.wh[d.id] || 0) + d.powerW * dtMs / 3600000;
  });
  st.last = now;
  PropertiesService.getScriptProperties().setProperty('NEDIS_ENERGI', JSON.stringify(st));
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
  if (!nedisKanStyras_(dev)) {
    throw httpError_(403, dev.name + ' (kategori ' + dev.category + ') får inte styras härifrån');
  }
  // Stickproppar och brytare: bara av/på, aldrig något annat
  if (NEDIS_LAMP_CATEGORIES_.indexOf(dev.category) === -1 && cmds.some(function (c) { return !/^switch(_[1-4])?$/.test(c.code); })) {
    throw httpError_(403, dev.name + ' får bara slås av och på');
  }
  // Att stänga AV en stickpropp/brytare kräver en uttrycklig bekräftelse från sidan (kan sitta på frysarna)
  if (NEDIS_LAMP_CATEGORIES_.indexOf(dev.category) === -1 && cmds.some(function (c) { return c.value === false; }) && params.confirm !== true) {
    throw httpError_(409, 'Bekräfta att ' + dev.name + ' ska stängas av');
  }
  nedisCall_('POST', '/v1.1/m/thing/' + id + '/commands', null, { commands: cmds });
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'STYR', dev.name + ': ' + cmds.map(function (c) { return c.code + '=' + c.value; }).join(', '));
  return { ok: true };
}

/**
 * Bara lampkategorier får styras (Tuya-kategorier). Stickproppar (cz, pc) och allt annat blockeras,
 * eftersom en stickpropp kan sitta på frysarna eller värmen. Vanliga strömbrytare (kg) blockeras av samma skäl.
 */
var NEDIS_LAMP_CATEGORIES_ = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];

/** Värme. Bara för vilken widget de hör till (samma som VARME i web/smart.js), styrs aldrig härifrån. */
var NEDIS_VARME_CATEGORIES_ = ['qn', 'wk', 'wkf', 'rs', 'kt', 'dbl', 'wkcz', 'qt'];

/**
 * Stickproppar och brytare (Niklas 2026-12-18): får styras (bara av/på) OM ägaren själv kryssat i dem i
 * Smarta hem-inställningarna. Inget är styrbart förrän det valts; sidan varnar för frysar och värme.
 */
var NEDIS_UTTAG_CATEGORIES_ = ['cz', 'pc', 'kg', 'tdq'];
function nedisKanStyras_(d) {
  return NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1 || NEDIS_UTTAG_CATEGORIES_.indexOf(d.category) !== -1;
}

/** Enheter som ägaren valt att dölja på Smarta hem (bara visning, påverkar inte styrning). Script Property NEDIS_DOLDA. */
function nedisDolda_() {
  return prop_('NEDIS_DOLDA').split(',').map(function (s) { return s.trim(); }).filter(String);
}
function nedisSattDolda_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 200) throw httpError_(400, 'Ange en lista med högst 200 enhets-id');
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) { if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id'); });
  PropertiesService.getScriptProperties().setProperty('NEDIS_DOLDA', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'DOLDA', session.user + ': ' + ids.length + ' dolda');
  return { ids: ids };
}

/** Ägarens val av styrbara enheter (kryssrutorna på Smarta hem). */
function nedisTillatna_() { return { ids: nedisAllowed_() }; }
function nedisSattTillatna_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 50) throw httpError_(400, 'Ange en lista med högst 50 enhets-id');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) {
    if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
    if (!finns[id]) throw httpError_(404, 'Enheten finns inte: ' + id);
    if (!nedisKanStyras_(finns[id])) throw httpError_(403, finns[id].name + ' kan inte styras härifrån');
  });
  // Samma format som adminvägen (ADMIN_KEYS_.NEDIS_TILLATNA i Admin.js)
  if (ids.length && !ADMIN_KEYS_.NEDIS_TILLATNA.re.test(ids.join(','))) throw httpError_(400, 'Ogiltig lista');
  var fore = nedisAllowed_();
  PropertiesService.getScriptProperties().setProperty('NEDIS_TILLATNA', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  var namn = function (id) { return (finns[id] || {}).name || id; };
  var till = ids.filter(function (id) { return fore.indexOf(id) === -1; }).map(namn);
  var bort = fore.filter(function (id) { return ids.indexOf(id) === -1; }).map(namn);
  logJob_('nedis', 'TILLÅTNA', session.user + ': +' + (till.join(', ') || '–') + ' / −' + (bort.join(', ') || '–'));
  return { ids: ids };
}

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

/* ---------- GK Launcher (feed include "nedis" och action "styr", Niklas 2026-12-18) ---------- */

/**
 * Enheterna och förbrukningen för launcherns widgetar Styrning och Förbrukning. Bara läsning.
 * total = alla stickproppar med energimätning; days = per dag (senaste 400 dagarna) ur arket nedis_dag + idag.
 */
function feedNedis_() {
  if (!PropertiesService.getScriptProperties().getProperty('NEDIS_AUTH')) return null;
  var tz = 'Europe/Stockholm';
  var idag = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var devs = nedisDevices_();
  var hist = cached_('nedis:feedhist:' + idag, 3600, function () { return nedisDagHistorik_(); });
  var st = nedisEnergyState_();
  var idagWh = st.date === idag ? st.wh || {} : {};
  var ar = idag.slice(0, 4), man = idag.slice(0, 7);
  var perEnhetAr = {};
  Object.keys(hist.perEnhet).forEach(function (id) {
    perEnhetAr[id] = Object.keys(hist.perEnhet[id]).filter(function (d) { return d.slice(0, 4) === ar && d < idag; })
      .reduce(function (a, d) { return a + hist.perEnhet[id][d]; }, 0);
  });
  var r2 = function (v) { return Math.round(v * 100) / 100; };
  var stopp = {};
  try { stopp = reglerStopp_(devs); } catch (err) { console.warn('reglerStopp_: ' + err.message); }
  var ut = devs.map(function (d) {
    var s = d.status || {};
    var onKod = ['switch_led', 'switch', 'switch_1'].filter(function (k) { return typeof s[k] === 'boolean'; })[0] || null;
    var lampa = NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1;
    var dim = null;
    if (lampa && s.bright_value_v2 !== undefined) dim = { code: 'bright_value_v2', min: 10, max: 1000, value: Number(s.bright_value_v2) };
    else if (lampa && s.bright_value !== undefined) dim = { code: 'bright_value', min: 25, max: 255, value: Number(s.bright_value) };
    var e = {
      id: d.id, name: d.name, typ: d.camera ? 'kamera' : lampa ? 'lampa' : (NEDIS_UTTAG_CATEGORIES_.indexOf(d.category) !== -1 ? 'uttag' : 'annat'),
      bild: !!d.cameraAllowed,
      rum: d.room || null, rumOrdning: d.roomOrder === null || d.roomOrder === undefined ? null : d.roomOrder,
      online: d.online, styr: !!d.controllable && !!onKod, onKod: onKod, on: onKod ? s[onKod] : null, dim: d.controllable ? dim : null
    };
    // Brandvarnare (Tuya ywbj): bara läsning, larm och batteri, för launcherns Gården-widget (2026-12-19).
    if (d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s) {
      e.typ = 'brand';
      e.larm = s.smoke_sensor_status === 'alarm' || s.smoke_sensor_state === '1' || s.smoke_sensor_state === 'alarm';
      if (s.battery_percentage !== undefined) e.batt = Number(s.battery_percentage);
      else if (s.battery_state) e.batt = { low: 10, middle: 50, high: 100 }[s.battery_state] || null;
    }
    // Läckage-, rörelse- och dörrsensorer (Niklas 2026-12-20): plattans larmbanner och kamerapopup. Bara läsning.
    var sensor = null;
    if (d.category === 'sj' || 'watersensor_state' in s) sensor = { typ: 'lacka', larm: s.watersensor_state === 'alarm' || s.watersensor_state === '1' || s.watersensor_state === true };
    else if (d.category === 'pir' || 'pir' in s) sensor = { typ: 'rorelse', larm: s.pir === 'pir' || s.pir === true || s.pir === '1' };
    else if (d.category === 'mcs' || 'doorcontact_state' in s) sensor = { typ: 'dorr', larm: s.doorcontact_state === true || s.doorcontact_state === '1' };
    if (sensor && e.typ !== 'brand') {
      e.typ = sensor.typ; e.larm = !!sensor.larm;
      if (s.battery_percentage !== undefined) e.batt = Number(s.battery_percentage);
      else if (s.battery_state) e.batt = { low: 10, middle: 50, high: 100 }[s.battery_state] || null;
    }
    // Kategorin i launcherns widgetar för typen "annat", med samma regler som web/smart.js (2027-01-02), och mätvärdena som text
    if (e.typ === 'annat') {
      if (NEDIS_VARME_CATEGORIES_.indexOf(d.category) !== -1 || /element|värm|radiator|termostat/i.test(d.name)) e.kat = 'varme';
      else if ('va_temperature' in s || 'temp_current' in s || 'va_humidity' in s || 'humidity_value' in s) e.kat = 'sensor';
      else if (onKod) e.kat = 'uttag';
    }
    var grader = typeof s.va_temperature === 'number' ? s.va_temperature / 10 : s.temp_current, fukt = s.va_humidity !== undefined ? s.va_humidity : s.humidity_value;
    if (typeof grader === 'number') e.grader = Math.round(grader * 10) / 10;
    if (typeof fukt === 'number') e.fukt = Math.round(fukt > 100 ? fukt / 10 : fukt);
    if (d.powerW !== undefined && d.powerW !== null) {
      e.w = d.powerW;
      e.idagKwh = d.todayKwh;
      e.manadKwh = d.monthKwh;
      e.arKwh = r2((perEnhetAr[d.id] || 0) + (idagWh[d.id] || 0) / 1000);
    }
    // Automation som står still just nu och varför (Regler.js reglerStopp_), t.ex. "Startas inte: elpriset för högt"
    if (stopp[d.id]) e.automation = stopp[d.id];
    return e;
  });
  var matare = ut.filter(function (e) { return e.w !== undefined; });
  var summa = function (f) { return r2(matare.reduce(function (a, e) { return a + (Number(f(e)) || 0); }, 0)); };
  var idagTot = Object.keys(idagWh).reduce(function (a, k) { return a + idagWh[k]; }, 0) / 1000;
  var dagar = Object.keys(hist.perDag).sort().filter(function (d) { return d < idag; }).slice(-400)
    .map(function (d) { return { d: d, kwh: r2(hist.perDag[d]) }; });
  if (matare.length) dagar.push({ d: idag, kwh: r2(idagTot) });
  return {
    enheter: ut,
    total: { w: Math.round(summa(function (e) { return e.w; })), idagKwh: r2(idagTot), manadKwh: summa(function (e) { return e.manadKwh; }), arKwh: summa(function (e) { return e.arKwh; }) },
    dagar: dagar,
    sedan: dagar.length ? dagar[0].d : null,
    manad: man
  };
}

/** Arket nedis_dag: kWh per dag (alla enheter) och per enhet och dag. */
function nedisDagHistorik_() {
  var perDag = {}, perEnhet = {};
  try {
    var sh = sheet_('import', 'nedis_dag'), last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, 5).getValues().forEach(function (r) {
      var dag = r[1] instanceof Date ? Utilities.formatDate(r[1], 'Europe/Stockholm', 'yyyy-MM-dd') : String(r[1]).replace(/^'/, '');
      var kwh = Number(r[4]) || 0, id = String(r[2] || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dag) || !id) return;
      perDag[dag] = (perDag[dag] || 0) + kwh;
      if (!perEnhet[id]) perEnhet[id] = {};
      perEnhet[id][dag] = (perEnhet[id][dag] || 0) + kwh;
    });
  } catch (e) { /* arket finns inte än */ }
  return { perDag: perDag, perEnhet: perEnhet };
}

/**
 * Styrning från launcherns widget (FEED_KEY). Samma regler som nedisSet_: bara enheter ägaren kryssat i,
 * bara av/på och ljusstyrka, och en stickpropp stängs bara av med confirm. FEED_STYR=0 stänger av vägen.
 */
function feedStyr_(params) {
  if ((prop_('FEED_STYR') || '1') !== '1') throw httpError_(403, 'Styrning från launchern är avstängd (FEED_STYR)');
  var cache = CacheService.getScriptCache();
  var key = 'feed:styr:' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > 60) throw httpError_(429, 'För många styrkommandon, vänta en stund');
  cache.put(key, String(n), 700);
  params = params && typeof params === 'object' ? params : {};
  var cmds = Array.isArray(params.commands) ? params.commands : [];
  // Bara av/på och ljusstyrka från launchern (ingen färgtemperatur)
  cmds.forEach(function (c) {
    if (!c || !/^(switch_led|switch(_[1-4])?|bright_value(_v2)?)$/.test(String(c.code))) throw httpError_(400, 'Kommandot är inte tillåtet från launchern');
  });
  var res = nedisSet_({ id: params.id, commands: cmds, confirm: params.confirm === true });
  logJob_('nedis', 'LAUNCHER', 'styr ' + params.id);
  return res;
}


/* ---------- Kameror (Tuya-kategori sp). Bara visning, owner-only. ----------
 * Hubben ber Tuya om en tillfällig adress till direktsändningen (samma anrop som Home Assistants
 * kameravy, /v1.0/m/ipc/{id}/stream/actions/allocate). Videon går direkt från Tuya till webbläsaren.
 * Bara kameror i NEDIS_KAMEROR (som ägaren kryssat i). Adressen loggas aldrig.
 */

function nedisKamerorLista_() {
  return prop_('NEDIS_KAMEROR').split(',').map(function (s) { return s.trim(); }).filter(String);
}

/** params: { id, type: 'hls' (standard) | 'rtsp' | 'flv' | 'rtmp' }. Returnerar { url, type, name }. */
function nedisKameraStream_(params, session) {
  var id = String(params.id || '');
  var type = String(params.type || 'hls');
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) throw httpError_(400, 'Ogiltigt enhets-id');
  if (['hls', 'rtsp', 'flv', 'rtmp'].indexOf(type) === -1) throw httpError_(400, 'Ogiltig videotyp');
  if (nedisKamerorLista_().indexOf(id) === -1) throw httpError_(403, 'Kameran är inte ikryssad (NEDIS_KAMEROR)');
  var dev = nedisDevices_().filter(function (d) { return d.id === id; })[0];
  if (!dev || !nedisArKamera_(dev)) throw httpError_(404, 'Kameran finns inte');
  if (!dev.online) throw httpError_(409, dev.name + ' är offline');
  var r = nedisCall_('POST', '/v1.0/m/ipc/' + id + '/stream/actions/allocate', null, { type: type }) || {};
  if (!r.url) throw sourceError_('Nedis', 'bad_response', 'fick ingen videoadress för ' + dev.name);
  logJob_('nedis', 'KAMERA', (session ? session.user : 'editor') + ' öppnade ' + dev.name + ' (' + type + ')');
  return { url: r.url, type: type, name: dev.name };
}

/** Ägaren väljer vilka kameror som får visas. params: { ids: [...] } */
function nedisSattKameror_(params, session) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
  if (!ids || ids.length > 20) throw httpError_(400, 'Ange en lista med högst 20 kamera-id');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  ids.forEach(function (id) {
    if (!/^[A-Za-z0-9]{6,40}$/.test(id) || !finns[id]) throw httpError_(404, 'Kameran finns inte: ' + id);
    if (!nedisArKamera_(finns[id])) throw httpError_(400, finns[id].name + ' är ingen kamera');
  });
  PropertiesService.getScriptProperties().setProperty('NEDIS_KAMEROR', ids.join(','));
  CacheService.getScriptCache().remove('nedis:devices');
  logJob_('nedis', 'KAMEROR', session.user + ': ' + (ids.map(function (id) { return finns[id].name; }).join(', ') || 'inga'));
  return { ids: ids };
}

/**
 * Test från skripteditorn: nedisKameraTest('Cookiecam') skriver en tillfällig HLS-adress i loggen
 * (öppna i VLC: Media > Öppna nätverksström). Kräver inte NEDIS_KAMEROR, eftersom editorn bara är din.
 */
function nedisKameraTest(namn) {
  namn = String(namn || 'Cookiecam').toLowerCase();
  var cams = nedisDevices_().filter(function (d) { return nedisArKamera_(d); });
  cams.forEach(function (c) { console.log('Kamera: ' + c.name + ' | ' + c.id + (c.online ? '' : ' [offline]')); });
  var cam = cams.filter(function (c) { return c.name.toLowerCase().indexOf(namn) !== -1; })[0];
  if (!cam) { console.log('Hittade ingen kamera som heter ' + namn); return; }
  ['hls', 'rtsp'].forEach(function (type) {
    try {
      var r = nedisCall_('POST', '/v1.0/m/ipc/' + cam.id + '/stream/actions/allocate', null, { type: type }) || {};
      console.log(type.toUpperCase() + ' för ' + cam.name + ': ' + (r.url || 'ingen adress') + (r.url ? '  (gäller bara en kort stund)' : ''));
    } catch (e) {
      console.log(type.toUpperCase() + ': fel ' + e.message);
    }
  });
}

/**
 * Livebild till launcherns kamerawidget (Niklas 2026-12-18, FEED_KEY). Samma kontroll som hubbens Visa bild:
 * bara kameror som ägaren kryssat i (NEDIS_KAMEROR). FEED_KAMERA=0 stänger av vägen. Adressen loggas aldrig.
 */
function feedKamera_(params) {
  if ((prop_('FEED_KAMERA') || '1') !== '1') throw httpError_(403, 'Kameror i launchern är avstängda (FEED_KAMERA)');
  var cache = CacheService.getScriptCache();
  var key = 'feed:kamera:' + Math.floor(Date.now() / 600000);
  var n = Number(cache.get(key) || 0) + 1;
  if (n > 40) throw httpError_(429, 'För många kameraanrop, vänta en stund');
  cache.put(key, String(n), 700);
  params = params && typeof params === 'object' ? params : {};
  var type = String(params.type || 'hls');
  if (['hls', 'rtsp'].indexOf(type) === -1) throw httpError_(400, 'Ogiltig videotyp');
  return nedisKameraStream_({ id: params.id, type: type }, { user: 'launchern' });
}


/**
 * Felsökning från skripteditorn: nedisKameraDiag('Gurk'). Hämtar HLS-spellistan som webbläsaren skulle göra
 * (med Origin från hubbens sida) och loggar värd, HTTP-status, CORS-huvud och segmentens värdar.
 * Loggar aldrig hela adressen.
 */
function nedisKameraDiag(namn) {
  namn = String(namn || 'Gurk').toLowerCase();
  var cam = nedisDevices_().filter(function (d) { return nedisArKamera_(d) && d.name.toLowerCase().indexOf(namn) !== -1; })[0];
  if (!cam) { console.log('Hittade ingen kamera som heter ' + namn); return; }
  var r = nedisCall_('POST', '/v1.0/m/ipc/' + cam.id + '/stream/actions/allocate', null, { type: 'hls' }) || {};
  if (!r.url) { console.log('Ingen HLS-adress från Tuya: ' + JSON.stringify(r).slice(0, 200)); return; }
  var host = function (u) { var m = /^(https?):\/\/([^\/?#]+)/.exec(u); return m ? m[1] + '://' + m[2] : '(relativ)'; };
  console.log('Spellista: ' + host(r.url));
  var res = UrlFetchApp.fetch(r.url, { muteHttpExceptions: true, followRedirects: false,
    headers: { Origin: 'https://grutek.github.io' } });
  var h = res.getHeaders();
  var pick = function (k) { return h[k] || h[k.toLowerCase()] || '(saknas)'; };
  console.log('HTTP ' + res.getResponseCode() + ' | Content-Type ' + pick('Content-Type') +
    ' | Access-Control-Allow-Origin ' + pick('Access-Control-Allow-Origin') + ' | Location ' + (pick('Location') === '(saknas)' ? '-' : host(pick('Location'))));
  var text = res.getContentText().slice(0, 4000);
  var lines = text.split(/\r?\n/);
  console.log('Första raden: ' + lines[0]);
  var segHosts = {};
  lines.filter(function (l) { return l && l.charAt(0) !== '#'; }).forEach(function (l) { segHosts[host(l)] = true; });
  console.log('Segment/underlistor på: ' + Object.keys(segHosts).join(', '));
  var tags = lines.filter(function (l) { return /^#EXT-X-(KEY|STREAM-INF|MAP)/.test(l); }).map(function (l) { return l.replace(/URI="[^"]*"/, 'URI="…"').slice(0, 120); });
  if (tags.length) console.log('Taggar: ' + tags.slice(0, 4).join(' || '));
}


/**
 * Rummet varje enhet ligger i enligt Smart Life (samma anrop som Home Assistant: /v1.0/m/thing/ha/{id}/room).
 * Ett anrop per enhet, så resultatet cachas 6 h. Returnerar { id: { name, order } }.
 */
function nedisRooms_(ids) {
  var key = 'nedis:rooms';
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  var map = hit ? JSON.parse(hit) : {};
  var missing = ids.filter(function (id) { return !Object.prototype.hasOwnProperty.call(map, id); });
  if (!missing.length) return map;
  var started = Date.now();
  missing.forEach(function (id) {
    if (Date.now() - started > 20000) return; // resten tas nästa gång
    try {
      var r = nedisCall_('GET', '/v1.0/m/thing/ha/' + id + '/room');
      map[id] = r && r.name ? { name: String(r.name), order: Number(r.displayOrder) || 0 } : null;
    } catch (e) {
      map[id] = null;
    }
  });
  cache.put(key, JSON.stringify(map), 21600);
  return map;
}

/** Tuya-kategorier för kameror (samma lista som web/smart.js KAMEROR). */
var NEDIS_KAMERA_CATEGORIES_ = ['sp', 'sp_wnq', 'dghsxj', 'ipc'];
function nedisArKamera_(d) {
  return !!d && NEDIS_KAMERA_CATEGORIES_.indexOf(d.category) !== -1;
}
