/**
 * Inställningar för ägaren: användare och nycklar, utan att öppna Apps Script.
 *
 * Säkerhet:
 *  - Varje åtgärd här kräver att den inloggade är ägaren (HUB_AGARE, annars första användaren). Kontrolleras här
 *    på servern, inte bara genom att webbsidan döljer knapparna.
 *  - Ändringar kräver dessutom att ägaren bekräftat sitt lösenord de senaste 10 minuterna (adminUnlock), så att en
 *    stulen enhetsnyckel inte räcker för att byta lösenord eller nycklar. Felaktiga lösenord räknas i samma spärr
 *    som inloggningen.
 *  - Nycklar kan bara skrivas, aldrig läsas tillbaka: sidan får veta om en nyckel är satt och dess sista 4 tecken.
 *  - Bara nycklarna i ADMIN_KEYS_ kan ändras. Ägare, kodversion, deployment och liknande kan inte ändras härifrån.
 *  - Varje ändring loggas (vem, vad, när) i fliken logg i Import-bladet. Värden loggas aldrig.
 */
var ADMIN_UNLOCK_SECONDS_ = 600;

var ADMIN_KEYS_ = Object.freeze({
  TIBBER_TOKEN: { label: 'Tibber-token', secret: true, re: /^[\w.-]{20,200}$/, required: true },
  TIBBER_HOME_ID: { label: 'Tibber hem-id (valfritt)', re: /^[0-9a-f-]{36}$/i },
  VRM_TOKEN: { label: 'VRM-token (läsbehörig användare)', secret: true, re: /^[\w.-]{20,300}$/, required: true },
  VRM_INSTALLATION_ID: { label: 'VRM installations-id', re: /^\d{1,12}$/, required: true },
  FEED_KEY: { label: 'Nyckel för launcher-feeden', secret: true, re: /^\S{32,200}$/, generate: true },
  GITHUB_TOKEN: { label: 'GitHub-token (bara läsrätt)', secret: true, re: /^(github_pat_|ghp_)[\w]{20,300}$/ },
  LAUNCHER_ADMIN_URL: { label: 'GK Launchers admin-backend', re: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/ },
  LAUNCHER_BUILD_KEY: { label: 'Byggnyckel till GK Launcher', secret: true, re: /^\S{32,200}$/ }
});

function adminSessionKey_(session) { return 'admin:ok:' + session.key; }

function requireAdminUnlocked_(session) {
  requireOwner_(session);
  if (!CacheService.getScriptCache().get(adminSessionKey_(session))) {
    throw httpError_(403, 'Bekräfta ditt lösenord först');
  }
}

function adminAudit_(session, text) {
  logJob_('admin', 'ÄNDRING', session.user + ': ' + text);
}

/** Bekräfta ägarens lösenord. Låser upp ändringar i 10 minuter för den här enheten. */
function apiAdminUnlock_(session, params) {
  requireOwner_(session);
  var cache = CacheService.getScriptCache();
  var attempt = reserveLoginAttempt_(cache, session.user);
  var stored = prop_('HUB_HASH_' + session.user);
  var given = typeof params.password === 'string' && params.password.length <= 200 ? params.password : '';
  var parts = stored ? stored.split(':') : [DUMMY_SALT_, ''];
  if (!stored || !given || !constantTimeEquals_(passwordHash_(parts[0], given), parts[1])) {
    if (attempt.user >= LOCK_MAX_FAILS_) logJob_('admin', 'SPÄRR', session.user + ': för många felaktiga lösenord i inställningarna');
    Utilities.sleep(800);
    throw httpError_(403, 'Fel lösenord'); // inte 401: då loggar webbsidan ut enheten
  }
  cache.remove('login:fails:' + session.user);
  cache.put(adminSessionKey_(session), '1', ADMIN_UNLOCK_SECONDS_);
  return { unlockedFor: ADMIN_UNLOCK_SECONDS_ };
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
  var unlocked = !!CacheService.getScriptCache().get(adminSessionKey_(session));
  return { users: users, keys: keys, unlocked: unlocked, me: session.user };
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
    if (!def.re.test(value)) throw httpError_(400, def.label + ': värdet ser inte rätt ut');
    props.setProperty(key, value);
    what = 'ändrade ' + key;
  }
  // Rensa cachade svar som byggts med den gamla nyckeln
  CacheService.getScriptCache().removeAll(['tibber:homeId', 'tibber:prices', 'vrm:diag']);
  adminAudit_(session, what);
  return apiAdminOverview_(session);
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
