/**
 * Inställningar för ägaren: användare och nycklar, utan att öppna Apps Script.
 *
 * Säkerhet:
 *  - Varje åtgärd här kräver att den inloggade är ägaren (HUB_AGARE, annars första användaren). Kontrolleras här
 *    på servern, inte bara genom att webbsidan döljer knapparna.
 *  - Inloggad som ägare räcker (Niklas val 2026-12-16), inget extra lösenord.
 *  - Nycklar kan bara skrivas, aldrig läsas tillbaka: sidan får veta om en nyckel är satt och dess sista 4 tecken.
 *  - Bara nycklarna i ADMIN_KEYS_ kan ändras. Ägare, kodversion, deployment och liknande kan inte ändras härifrån.
 *  - Varje ändring loggas (vem, vad, när) i fliken logg i Import-bladet. Värden loggas aldrig.
 */
var ADMIN_KEYS_ = Object.freeze({
  TIBBER_TOKEN: { label: 'Tibber-token', secret: true, re: /^[\w.-]{20,200}$/, required: true },
  TIBBER_HOME_ID: { label: 'Tibber hem-id (valfritt)', re: /^[0-9a-f-]{36}$/i },
  VRM_TOKEN: { label: 'VRM-token (läsbehörig användare)', secret: true, re: /^[\w.-]{20,300}$/, required: true },
  VRM_INSTALLATION_ID: { label: 'VRM installations-id', re: /^\d{1,12}$/, required: true },
  FEED_KEY: { label: 'Nyckel för launcher-feeden', secret: true, re: /^\S{32,200}$/, generate: true },
  GITHUB_TOKEN: { label: 'GitHub-token (bara läsrätt)', secret: true, re: /^(github_pat_|ghp_)[\w]{20,300}$/ },
  LAUNCHER_ADMIN_URL: { label: 'GK Launchers admin-backend', re: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/ },
  LAUNCHER_BUILD_KEY: { label: 'Byggnyckel till GK Launcher', secret: true, re: /^\S{32,200}$/ },
  NEDIS_USER_CODE: { label: 'Smart Life användarkod (för Nedis-inloggning)', re: /^[A-Za-z0-9]{4,40}$/ },
  NEDIS_TILLATNA: { label: 'Nedis-enheter som får styras (id, kommaseparerade)', re: /^[A-Za-z0-9]{6,40}(,[A-Za-z0-9]{6,40}){0,49}$/ },
  AIRTHINGS_CLIENT_ID: { label: 'Airthings client id', re: /^[\w-]{8,100}$/ },
  AIRTHINGS_CLIENT_SECRET: { label: 'Airthings client secret', secret: true, re: /^\S{8,300}$/ },
  TRAFIKVERKET_NYCKEL: { label: 'Trafikverket, nyckel till öppna API:et (trafik och väglag)', secret: true, re: /^[\w-]{20,100}$/ },
  HEM_PLATS: { label: 'Hemmets läge för trafik och solprognos, "lat, lon" (valfritt, annars adressen hos Tibber)', re: /^(5[5-9]|6\d)(\.\d+)?\s*,\s*(1\d|2[0-4])(\.\d+)?$/ },
  TRAFIK_RESOR: { label: 'Till och från jobbet, "Namn 07:00-16:00 lat,lon väg 1 2" eller "Namn kalender lat,lon väg 1 2", semikolon mellan personerna', re: /^[^<>"&]{8,400}$/ },
  HEM_LAN: { label: 'Hemmets län för krisinformation, t.ex. "Uppsala län" (valfritt)', re: /^[A-Za-zÅÄÖåäö ]{3,30} län$/ },
  KALENDER_ICS: { label: 'Kalender till launchern och kortet Till och från jobbet (hemlig iCal-adress)', secret: true, re: /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\/\s?#]+\/private-[0-9a-f]+\/basic\.ics$/ },
  // Hela innehållet i Firebases två filer (Brand.js). Radbrytningar försvinner i fältet, men filerna är giltiga ändå.
  FIREBASE_NYCKEL: { label: 'Firebase, tjänstkontots nyckelfil (brandlarmet i appen)', secret: true, re: /^\{(?=[\s\S]*"private_key")(?=[\s\S]*"client_email")(?=[\s\S]*"project_id")[\s\S]{500,4500}\}$/ },
  FIREBASE_APP: { label: 'Firebase, google-services.json (brandlarmet i appen)', secret: true, re: /^\{(?=[\s\S]*"mobilesdk_app_id")(?=[\s\S]*"se\.grutek\.savidden")[\s\S]{200,8000}\}$/ },
  GOOGLE_KONTAKT_ID: { label: 'Google-kontakter, klient-id (Mobilkontroll, Kontakter)', re: /^\d+-[\w]+\.apps\.googleusercontent\.com$/ },
  GOOGLE_KONTAKT_HEMLIG: { label: 'Google-kontakter, klienthemlighet', secret: true, re: /^[\w-]{20,100}$/ },
  NEDIS_KAMEROR: { label: 'Nedis-kameror som får visas (id, kommaseparerade)', re: /^[A-Za-z0-9]{6,40}(,[A-Za-z0-9]{6,40}){0,19}$/ }
});

function requireAdminUnlocked_(session) {
  requireOwner_(session);
}

function adminAudit_(session, text) {
  logJob_('admin', 'ÄNDRING', session.user + ': ' + text);
}

/** Översikt: användare och vilka nycklar som är satta. Inga värden lämnar servern. */
function apiAdminOverview_(session) {
  requireOwner_(session);
  var all = PropertiesService.getScriptProperties().getProperties();
  var owner = hubOwner_(), sessions = {};
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    try { var s = JSON.parse(all[k]); if (s.exp > Date.now()) { var u = sessionUser_(s); sessions[u] = (sessions[u] || 0) + 1; } } catch (e) { /* trasig */ }
  });
  var users = Object.keys(all).filter(function (k) { return k.indexOf('HUB_HASH_') === 0; }).map(function (k) {
    var name = k.slice('HUB_HASH_'.length);
    return { name: name, owner: name === owner, devices: sessions[name] || 0 };
  }).sort(function (a, b) { return a.owner === b.owner ? a.name.localeCompare(b.name, 'sv') : (a.owner ? -1 : 1); });
  var keys = Object.keys(ADMIN_KEYS_).map(function (k) {
    var def = ADMIN_KEYS_[k], v = all[k] || '';
    return {
      key: k, label: def.label, secret: !!def.secret, required: !!def.required, generate: !!def.generate,
      set: !!v, hint: v ? (def.secret ? '…' + v.slice(-4) : v) : null
    };
  });
  return { users: users, keys: keys, settings: adminSettingsList_(all), unlocked: true, me: session.user };
}

/** Lägg till användare eller byt lösenord. Användarens andra enheter loggas ut. */
function apiAdminSetUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  if (!USER_RE_.test(name)) throw httpError_(400, 'Namnet får ha bokstäver, siffror, mellanslag och . _ - (2–30 tecken)');
  var pw = typeof params.password === 'string' ? params.password : '';
  if (pw.length < 10 || pw.length > 200) throw httpError_(400, 'Lösenordet måste vara 10–200 tecken');
  var props = PropertiesService.getScriptProperties();
  var existed = !!props.getProperty('HUB_HASH_' + name);
  var salt = Utilities.getUuid().replace(/-/g, '');
  props.setProperty('HUB_HASH_' + name, salt + ':' + passwordHash_(salt, pw));
  logoutUser_(props, name, name === session.user ? session.key : null);
  adminAudit_(session, existed ? 'bytte lösenord för "' + name + '"' : 'lade till användaren "' + name + '"');
  return apiAdminOverview_(session);
}

/** Ta bort en användare. Ägaren kan inte tas bort härifrån. */
function apiAdminDeleteUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  if (name === hubOwner_()) throw httpError_(400, 'Ägaren kan inte tas bort');
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('HUB_HASH_' + name)) throw httpError_(404, 'Användaren finns inte');
  props.deleteProperty('HUB_HASH_' + name);
  logoutUser_(props, name);
  adminAudit_(session, 'tog bort användaren "' + name + '"');
  return apiAdminOverview_(session);
}

/** Logga ut alla enheter för en användare (utom den här enheten om det är du själv). */
function apiAdminLogoutUser_(session, params) {
  requireAdminUnlocked_(session);
  var name = normalizeUser_(params.name);
  logoutUser_(PropertiesService.getScriptProperties(), name, name === session.user ? session.key : null);
  adminAudit_(session, 'loggade ut enheterna för "' + name + '"');
  return apiAdminOverview_(session);
}

/** Sätt, generera eller ta bort en nyckel i vitlistan. Värdet skickas aldrig tillbaka. */
function apiAdminSetKey_(session, params) {
  requireAdminUnlocked_(session);
  var key = String(params.key || '');
  if (!Object.prototype.hasOwnProperty.call(ADMIN_KEYS_, key)) throw httpError_(400, 'Den nyckeln kan inte ändras här');
  var def = ADMIN_KEYS_[key], props = PropertiesService.getScriptProperties(), what;
  if (params.generate) {
    if (!def.generate) throw httpError_(400, 'Den nyckeln kan inte genereras');
    var v = '';
    while (v.length < 48) v += Utilities.getUuid().replace(/-/g, '');
    props.setProperty(key, v.slice(0, 48));
    what = 'genererade ny ' + key;
  } else if (params.value === '' || params.value === null) {
    if (def.required) throw httpError_(400, key + ' behövs och kan inte tas bort');
    props.deleteProperty(key);
    what = 'tog bort ' + key;
  } else {
    var value = typeof params.value === 'string' ? params.value.trim() : '';
    if (!def.re.test(value) || (key === 'TRAFIK_RESOR' && !value.split(';').every(function (d) { return TRAFIK_RESA_RE_.test(d.trim()); }))) throw httpError_(400, def.label + ': värdet ser inte rätt ut');
    props.setProperty(key, value);
    what = 'ändrade ' + key;
  }
  // Rensa cachade svar som byggts med den gamla nyckeln
  CacheService.getScriptCache().removeAll(['tibber:homeId', 'tibber:prices', 'vrm:diag', 'kalender:ics'].concat(AIRTHINGS_CACHE_NYCKLAR_));
  oppnaDataRensa_();
  if (key === 'FIREBASE_NYCKEL') CacheService.getScriptCache().remove('brand:token');
  if (key === 'AIRTHINGS_CLIENT_ID') props.deleteProperty('AIRTHINGS_ACCOUNT_ID');
  adminAudit_(session, what);
  return apiAdminOverview_(session);
}

/** Nyckel, läge eller avstånd har ändrats: hämta öppna data på nytt (Trafik.js, Kris.js, Solprognos.js, Pollen.js, Vader.js, Plats.js). */
function oppnaDataRensa_() {
  var alla = PLATS_CACHE_.concat(TRAFIK_CACHE_, KRIS_CACHE_, SOLPROGNOS_CACHE_, POLLEN_CACHE_, VADER_CACHE_);
  CacheService.getScriptCache().removeAll(alla.concat(alla.map(function (k) { return k + ':ok'; })));
}

/** De senaste ändringarna och inloggningsspärrarna (från fliken logg). */
function apiAdminLog_(session) {
  requireOwner_(session);
  var sh = sheet_('import', 'logg'), last = sh.getLastRow();
  if (last < 2) return [];
  var n = Math.min(500, last - 1);
  return sh.getRange(last - n + 1, 1, n, 4).getValues().filter(function (r) {
    return r[1] === 'admin' || r[1] === 'inloggning';
  }).slice(-50).reverse().map(function (r) {
    return { at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), job: r[1], status: r[2], text: r[3] };
  });
}

/* ---------- Övriga inställningar (inga hemligheter, värdena visas) ---------- */

var ADMIN_SETTINGS_ = Object.freeze({
  SYNK_IMPORT_TIM: { group: 'Synk', label: 'Hämta historik från Tibber och VRM, var', unit: 'tim', options: [1, 2, 4, 6], dflt: 1, triggers: true },
  SYNK_NU_MIN: { group: 'Synk', label: 'Uppdatera läget just nu (och kolla efter ny kod), var', unit: 'min', options: [5, 10, 15, 30], dflt: 5, triggers: true },
  WEBB_SYNK_MIN: { group: 'Synk', label: 'Webbsidan hämtar ny historik, var', unit: 'min', options: [5, 15, 30, 60], dflt: 15 },
  ARCHIVE_DAYS: { group: 'Synk', label: 'Flytta data till arkivet efter', unit: 'dagar', min: 90, max: 3650, dflt: 365 },
  LARM_SOC_LAG: { group: 'Larm', label: 'Varning när batteriet är under', unit: '%', min: 5, max: 90, dflt: 30 },
  LARM_SOC_KRITISK: { group: 'Larm', label: 'Kritiskt när batteriet är under', unit: '%', min: 1, max: 80, dflt: 15 },
  LARM_OFFLINE_MIN: { group: 'Larm', label: 'Larma när VRM varit tyst i', unit: 'minuter', min: 10, max: 1440, dflt: 30 },
  REGLER_MIN: { group: 'Synk', label: 'Automationsreglerna kollar enheterna, var', unit: 'min', options: [1, 5], dflt: 1, triggers: true },
  FEED_MAX_PER_TIMME: { group: 'Mobiler', label: 'Högst antal anrop från telefonerna per timme', unit: 'anrop', min: 10, max: 600, dflt: 60 },
  FEED_GAMMAL_MIN: { group: 'Mobiler', label: 'Telefonerna visar "gammal data" efter', unit: 'minuter', min: 2, max: 120, dflt: 10 },
  TRAFIK_RADIE_KM: { group: 'Experiment', label: 'Visa trafik och väglag inom', unit: 'km från hemmet', min: 5, max: 150, dflt: 30 },
  FEED_EKONOMI: { group: 'Ekonomi', label: 'Skicka månadens budget till telefonerna (0 = av, 1 = på)', options: [0, 1], dflt: 1 },
  EKO_KONFIG: { group: 'Ekonomi', label: 'Ekonomins kalkylark (JSON med gemensam och personer)', json: true }
});

/** Inställningar som webbsidan behöver (alla inloggade). */
function clientSettings_() {
  return { nuMin: settingNum_('SYNK_NU_MIN', 5, 1, 30), webbSynkMin: settingNum_('WEBB_SYNK_MIN', 15, 5, 60) };
}

function adminSettingsList_(all) {
  return Object.keys(ADMIN_SETTINGS_).map(function (k) {
    var d = ADMIN_SETTINGS_[k], raw = all[k];
    return {
      key: k, group: d.group, label: d.label, unit: d.unit || null, options: d.options || null,
      min: d.min == null ? null : d.min, max: d.max == null ? null : d.max, json: !!d.json,
      dflt: d.dflt == null ? null : d.dflt,
      value: d.json ? (raw || '') : (raw ? Number(raw) : null)
    };
  });
}

/** Sätt en inställning (tomt värde = standard). Ändrade intervall skapar om schemat direkt. */
function apiAdminSetSetting_(session, params) {
  requireAdminUnlocked_(session);
  var key = String(params.key || '');
  if (!Object.prototype.hasOwnProperty.call(ADMIN_SETTINGS_, key)) throw httpError_(400, 'Den inställningen finns inte');
  var d = ADMIN_SETTINGS_[key], props = PropertiesService.getScriptProperties();
  var v = params.value, text;
  if (v === '' || v === null || v === undefined) {
    props.deleteProperty(key);
    text = key + ' = standard';
  } else if (d.json) {
    var obj;
    try { obj = JSON.parse(String(v)); } catch (e) { throw httpError_(400, 'Inte giltig JSON'); }
    if (key === 'EKO_KONFIG' && (!obj || !obj.gemensam || !Array.isArray(obj.personer) || !obj.personer.length)) {
      throw httpError_(400, 'EKO_KONFIG behöver "gemensam" och minst en i "personer"');
    }
    var str = JSON.stringify(obj);
    if (str.length > 8000) throw httpError_(400, 'För stort');
    props.setProperty(key, str);
    text = key;
  } else {
    var n = Number(v);
    if (!isFinite(n) || Math.round(n) !== n) throw httpError_(400, d.label + ': ange ett heltal');
    if (d.options && d.options.indexOf(n) === -1) throw httpError_(400, d.label + ': välj ' + d.options.join(', '));
    if (d.min != null && (n < d.min || n > d.max)) throw httpError_(400, d.label + ': ' + d.min + '–' + d.max + ' ' + d.unit);
    if (key === 'LARM_SOC_KRITISK' && n >= settingNum_('LARM_SOC_LAG', 30, 5, 90)) throw httpError_(400, 'Kritisk nivå måste vara lägre än varningsnivån');
    if (key === 'LARM_SOC_LAG' && n <= settingNum_('LARM_SOC_KRITISK', 15, 1, 80)) throw httpError_(400, 'Varningsnivån måste vara högre än kritisk nivå');
    props.setProperty(key, String(n));
    text = key + ' = ' + n;
  }
  if (key === 'TRAFIK_RADIE_KM') oppnaDataRensa_();
  var note = '';
  if (d.triggers) note = ' (schema: ' + setupTriggers_(true) + ')';
  adminAudit_(session, 'ändrade ' + text + note);
  return apiAdminOverview_(session);
}
