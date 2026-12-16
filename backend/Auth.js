/**
 * Inloggning med lösenord, samma princip som Fordonshantering (PIN-inloggningen):
 *  - Lösenordet sparas bara som saltad SHA-256 (HUB_LOSENORD_HASH). Ett lösenord i klartext i
 *    Script Property HUB_LOSENORD byts automatiskt mot hashen och raderas.
 *  - Lyckad inloggning ger en slumpad enhetsnyckel som gäller i 90 dagar. Servern sparar bara nyckelns hash.
 *  - Spärr: 5 fel på 15 minuter stänger inloggningen i 15 minuter. Varje försök reserverar en plats i
 *    räknaren INNAN lösenordet kontrolleras, så parallella anrop kan inte ge fler än 5 gissningar.
 *    Spärrar skrivs i fliken logg i Import-bladet så att du ser om någon försöker.
 */
var SESSION_DAYS_ = 90;
var LOCK_MAX_FAILS_ = 5;
var LOCK_SECONDS_ = 900;
var HASH_ROUNDS_ = 2000;

/** Byter HUB_LOSENORD (klartext) mot en saltad hash. Körs av installera() och vid inloggning. */
function passwordMigrate_() {
  var props = PropertiesService.getScriptProperties();
  var plain = props.getProperty('HUB_LOSENORD');
  if (!plain) return;
  if (plain.length < 10) throw httpError_(500, 'HUB_LOSENORD måste vara minst 10 tecken');
  var salt = Utilities.getUuid().replace(/-/g, '');
  props.setProperty('HUB_LOSENORD_HASH', salt + ':' + passwordHash_(salt, plain));
  props.deleteProperty('HUB_LOSENORD');
  // Ett nytt lösenord loggar ut alla enheter, även de som ligger i cachen
  var sessKeys = Object.keys(props.getProperties()).filter(function (k) { return k.indexOf('SESS_') === 0; });
  sessKeys.forEach(function (k) { props.deleteProperty(k); });
  if (sessKeys.length) CacheService.getScriptCache().removeAll(sessKeys);
}

function passwordHash_(salt, password) {
  var h = salt + ':' + password;
  for (var i = 0; i < HASH_ROUNDS_; i++) h = sha256Hex_(h);
  return h;
}

/** Inloggning: returnerar en enhetsnyckel. */
function login_(password, device) {
  var cache = CacheService.getScriptCache();
  var attempt = reserveLoginAttempt_(cache);
  passwordMigrate_();
  var stored = prop_('HUB_LOSENORD_HASH');
  if (!stored) throw httpError_(500, 'Inget lösenord är satt. Lägg in HUB_LOSENORD i Script Properties.');
  var parts = stored.split(':');
  var ok = typeof password === 'string' && password.length <= 200 &&
    constantTimeEquals_(passwordHash_(parts[0], password), parts[1]);
  if (!ok) {
    if (attempt >= LOCK_MAX_FAILS_) {
      logJob_('inloggning', 'SPÄRR', LOCK_MAX_FAILS_ + ' felaktiga lösenord i rad. Inloggningen är stängd i 15 minuter.');
    }
    Utilities.sleep(800);
    throw httpError_(401, 'Fel lösenord');
  }
  cache.remove('login:fails');
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var session = {
    exp: Date.now() + SESSION_DAYS_ * 86400000,
    device: String(device || 'okänd enhet').slice(0, 60),
    created: new Date().toISOString()
  };
  PropertiesService.getScriptProperties().setProperty('SESS_' + sha256Hex_(token).slice(0, 40), JSON.stringify(session));
  return { token: token, expires: new Date(session.exp).toISOString() };
}

/**
 * Reserverar ett försök: räknar upp felräknaren under lås innan lösenordet kontrolleras (nollställs vid lyckad inloggning).
 * Utan låset kunde många samtidiga anrop läsa samma räknare och få fler gissningar än gränsen.
 */
function reserveLoginAttempt_(cache) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) throw httpError_(429, 'Servern är upptagen. Försök igen om en stund.');
  var fails;
  try {
    fails = Number(cache.get('login:fails') || 0);
    if (fails < LOCK_MAX_FAILS_) cache.put('login:fails', String(fails + 1), LOCK_SECONDS_);
  } finally {
    lock.releaseLock();
  }
  if (fails >= LOCK_MAX_FAILS_) throw httpError_(429, 'För många felaktiga försök. Vänta 15 minuter.');
  return fails + 1;
}

/** Kontrollerar enhetsnyckeln. Kastar 401 om den saknas, är fel eller har gått ut. */
function verifySession_(token) {
  if (typeof token !== 'string' || token.length !== 64) throw httpError_(401, 'Inte inloggad');
  var key = 'SESS_' + sha256Hex_(token).slice(0, 40);
  var cache = CacheService.getScriptCache();
  var raw = cache.get(key) || PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) throw httpError_(401, 'Inloggningen har gått ut');
  var s = JSON.parse(raw);
  if (s.exp < Date.now()) {
    PropertiesService.getScriptProperties().deleteProperty(key);
    cache.remove(key);
    throw httpError_(401, 'Inloggningen har gått ut');
  }
  cache.put(key, raw, 600);
  return { key: key, device: s.device };
}

function logout_(token) {
  try {
    var s = verifySession_(token);
    PropertiesService.getScriptProperties().deleteProperty(s.key);
    CacheService.getScriptCache().remove(s.key);
  } catch (e) { /* redan utloggad */ }
  return { ok: true };
}

/** Tar bort utgångna enhetsnycklar. Körs av nattjobbet. */
function pruneSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}

/** Launcher-feeden: kräver FEED_KEY (minst 32 tecken). Avstängd om den saknas. */
function requireFeedKey_(given) {
  var expected = prop_('FEED_KEY');
  if (!expected || expected.length < 32) throw httpError_(403, 'Feeden är avstängd');
  if (typeof given !== 'string' || !constantTimeEquals_(given, expected)) throw httpError_(401, 'Fel nyckel');
}

function constantTimeEquals_(a, b) {
  var ha = sha256Hex_(a), hb = sha256Hex_(b), diff = 0;
  for (var i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); })
    .join('');
}
