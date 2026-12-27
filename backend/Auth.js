/**
 * Inloggning med användarnamn och lösenord. Flera användare (t.ex. du och sambon).
 *
 * Lägga till en användare eller byta lösenord: Script Property  HUB_ANVANDARE_<namn> = <lösenord>
 *   (namn: små bokstäver, siffror, . _ -, 2–30 tecken; lösenord minst 10 tecken).
 *   Vid nästa inloggning eller installera() byts klartexten mot HUB_HASH_<namn> (saltad hash) och raderas,
 *   och den användarens enheter loggas ut.
 * Enklast: ägaren gör allt detta under Inställningar på webbsidan (Admin.js).
 * Ta bort en användare: radera HUB_HASH_<namn>. Användarens enheter slutar fungera inom 10 minuter.
 * Det gamla enkla lösenordet (HUB_LOSENORD / HUB_LOSENORD_HASH) flyttas till användaren HUB_FORSTA_ANVANDARE
 *   (standard "niklas"), och redan inloggade enheter fortsätter fungera.
 *
 *  - Lyckad inloggning ger en slumpad enhetsnyckel som gäller i 90 dagar. Servern sparar bara nyckelns hash.
 *  - Spärr: 5 fel på 15 minuter för ett användarnamn stänger det namnet i 15 minuter, och 20 fel totalt
 *    stänger all inloggning i 15 minuter. Varje försök reserveras under lås INNAN lösenordet kontrolleras,
 *    så parallella anrop ger inte fler gissningar. Spärrar skrivs i fliken logg i Import-bladet.
 *  - Okänt användarnamn och fel lösenord ger samma svar och tar lika lång tid.
 */
var SESSION_DAYS_ = 90;
var LOCK_MAX_FAILS_ = 5;
var LOCK_MAX_FAILS_TOTAL_ = 20;
var LOCK_SECONDS_ = 900;
var HASH_ROUNDS_ = 2000;
// Namn får ha bokstäver (även å ä ö é ü), siffror, mellanslag och . _ - , t.ex. "Anna Åberg".
var USER_RE_ = /^[a-z0-9åäöéüæø._ -]{2,30}$/;
var DUMMY_SALT_ = '00000000000000000000000000000000';

function normalizeUser_(name) {
  // Samma namn oavsett stora/små bokstäver, hur å/ä/ö kodats (NFC) och extra mellanslag.
  return typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

/** Byter lösenord i klartext mot saltade hashar. Körs av installera() och vid inloggning. */
function usersMigrate_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var first = normalizeUser_(all.HUB_FORSTA_ANVANDARE) || 'niklas';
  if (all.HUB_LOSENORD_HASH && !all['HUB_HASH_' + first]) {
    // Gamla enanvändarläget: samma hash, samma inloggade enheter
    props.setProperty('HUB_HASH_' + first, all.HUB_LOSENORD_HASH);
  }
  if (all.HUB_LOSENORD_HASH) props.deleteProperty('HUB_LOSENORD_HASH');
  if (all.HUB_LOSENORD) setUserPassword_(props, first, all.HUB_LOSENORD, 'HUB_LOSENORD');

  Object.keys(all).forEach(function (k) {
    if (k.indexOf('HUB_ANVANDARE_') !== 0) return;
    var user = normalizeUser_(k.slice('HUB_ANVANDARE_'.length));
    if (!USER_RE_.test(user)) {
      // Ett felstavat namn får inte stoppa inloggningen för alla andra: logga och hoppa över.
      logJob_('inloggning', 'FEL', k + ': namnet får bara ha bokstäver, siffror, mellanslag och . _ - (2–30 tecken)');
      return;
    }
    setUserPassword_(props, user, all[k], k);
  });
}

function setUserPassword_(props, user, plain, sourceKey) {
  if (String(plain).length < 10) throw httpError_(500, sourceKey + ': lösenordet måste vara minst 10 tecken');
  var salt = Utilities.getUuid().replace(/-/g, '');
  props.setProperty('HUB_HASH_' + user, salt + ':' + passwordHash_(salt, String(plain)));
  props.deleteProperty(sourceKey);
  logoutUser_(props, user);
}

/** Loggar ut alla enheter för en användare, även de som ligger i cachen. `keepKey` (valfri) behålls. */
function logoutUser_(props, user, keepKey) {
  var all = props.getProperties(), keys = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    var s; try { s = JSON.parse(all[k]); } catch (e) { s = {}; }
    if (k !== keepKey && sessionUser_(s) === user) { props.deleteProperty(k); keys.push(k); }
  });
  if (keys.length) CacheService.getScriptCache().removeAll(keys);
  brandTaBort_(function (t) { return t.u === user && t.s !== keepKey; });
}

/** Sessioner från före flera användare saknar user och hör till första användaren. */
function sessionUser_(s) {
  return s.user || normalizeUser_(prop_('HUB_FORSTA_ANVANDARE')) || 'niklas';
}

function passwordHash_(salt, password) {
  var h = salt + ':' + password;
  for (var i = 0; i < HASH_ROUNDS_; i++) h = sha256Hex_(h);
  return h;
}

/** Inloggning: returnerar en enhetsnyckel. */
function login_(username, password, device) {
  var user = normalizeUser_(username);
  if (!USER_RE_.test(user)) user = '-'; // räknas ändå, så att svaret ser likadant ut
  var cache = CacheService.getScriptCache();
  var attempt = reserveLoginAttempt_(cache, user);
  usersMigrate_();
  var stored = user === '-' ? '' : prop_('HUB_HASH_' + user);
  var parts = stored ? stored.split(':') : [DUMMY_SALT_, ''];
  var given = typeof password === 'string' && password.length <= 200 ? password : '';
  var match = constantTimeEquals_(passwordHash_(parts[0], given), parts[1]);
  if (!stored || !given || !match) {
    if (attempt.user >= LOCK_MAX_FAILS_ || attempt.total >= LOCK_MAX_FAILS_TOTAL_) {
      logJob_('inloggning', 'SPÄRR', attempt.total >= LOCK_MAX_FAILS_TOTAL_
        ? LOCK_MAX_FAILS_TOTAL_ + ' felaktiga försök totalt. All inloggning är stängd i 15 minuter.'
        : LOCK_MAX_FAILS_ + ' felaktiga försök för "' + user + '". Det namnet är stängt i 15 minuter.');
    }
    Utilities.sleep(800);
    throw httpError_(401, 'Fel användarnamn eller lösenord');
  }
  cache.remove('login:fails:' + user);
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var session = {
    exp: Date.now() + SESSION_DAYS_ * 86400000,
    user: user,
    device: String(device || 'okänd enhet').slice(0, 60),
    created: new Date().toISOString()
  };
  PropertiesService.getScriptProperties().setProperty('SESS_' + sha256Hex_(token).slice(0, 40), JSON.stringify(session));
  try { capSessions_(); } catch (e) { /* städning får aldrig stoppa inloggningen */ }
  return { token: token, user: user, expires: new Date(session.exp).toISOString() };
}

/**
 * Reserverar ett försök: räknar upp felräknarna (per användarnamn och totalt) under lås innan lösenordet
 * kontrolleras. Användarens räknare nollställs vid lyckad inloggning; den totala räknaren går ut av sig själv.
 */
function reserveLoginAttempt_(cache, user) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) throw httpError_(429, 'Servern är upptagen. Försök igen om en stund.');
  var userKey = 'login:fails:' + user, totalKey = 'login:fails:*';
  var fails, total;
  try {
    fails = Number(cache.get(userKey) || 0);
    total = Number(cache.get(totalKey) || 0);
    if (fails < LOCK_MAX_FAILS_ && total < LOCK_MAX_FAILS_TOTAL_) {
      cache.put(userKey, String(fails + 1), LOCK_SECONDS_);
      cache.put(totalKey, String(total + 1), LOCK_SECONDS_);
    }
  } finally {
    lock.releaseLock();
  }
  if (fails >= LOCK_MAX_FAILS_ || total >= LOCK_MAX_FAILS_TOTAL_) {
    throw httpError_(429, 'För många felaktiga försök. Vänta 15 minuter.');
  }
  return { user: fails + 1, total: total + 1 };
}

/** Kontrollerar enhetsnyckeln. Kastar 401 om den saknas, är fel, har gått ut eller användaren är borttagen. */
function verifySession_(token) {
  if (typeof token !== 'string' || token.length !== 64) throw httpError_(401, 'Inte inloggad');
  var key = 'SESS_' + sha256Hex_(token).slice(0, 40);
  var cache = CacheService.getScriptCache();
  var props = PropertiesService.getScriptProperties();
  var raw = cache.get(key);
  var fromCache = !!raw;
  if (!raw) raw = props.getProperty(key);
  if (!raw) throw httpError_(401, 'Inloggningen har gått ut');
  var s = JSON.parse(raw);
  var user = sessionUser_(s);
  var gone = !fromCache && !props.getProperty('HUB_HASH_' + user) && !props.getProperty('HUB_LOSENORD_HASH');
  if (s.exp < Date.now() || gone) {
    props.deleteProperty(key);
    cache.remove(key);
    throw httpError_(401, 'Inloggningen har gått ut');
  }
  cache.put(key, raw, 600);
  return { key: key, user: user, device: s.device };
}

function logout_(token) {
  try {
    var s = verifySession_(token);
    PropertiesService.getScriptProperties().deleteProperty(s.key);
    CacheService.getScriptCache().remove(s.key);
    brandTaBort_(function (t) { return t.s === s.key; });
  } catch (e) { /* redan utloggad */ }
  return { ok: true };
}

/**
 * Varje inloggning skapar en ny SESS_-nyckel, och gamla ligger kvar tills de går ut (SESSION_DAYS_). Det fyllde
 * Script Properties (över 50 = editorn blir skrivskyddad, 2026-12-20). Behåll därför per användare bara de
 * SESS_PER_ENHET_ senaste per enhetsnamn och högst SESS_PER_ANVANDARE_ totalt; äldre loggas ut.
 */
var SESS_PER_ENHET_ = 2;
var SESS_PER_ANVANDARE_ = 8;
function capSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), perUser = {}, bort = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    var s; try { s = JSON.parse(all[k]); } catch (e) { bort.push(k); return; }
    var u = sessionUser_(s);
    (perUser[u] = perUser[u] || []).push({ k: k, device: String(s.device || ''), t: Date.parse(s.created) || (s.exp || 0) - SESSION_DAYS_ * 86400000 });
  });
  Object.keys(perUser).forEach(function (u) {
    var lista = perUser[u].sort(function (a, b) { return b.t - a.t; }), perEnhet = {}, kvar = 0;
    lista.forEach(function (x) {
      perEnhet[x.device] = (perEnhet[x.device] || 0) + 1;
      if (perEnhet[x.device] > SESS_PER_ENHET_ || kvar >= SESS_PER_ANVANDARE_) bort.push(x.k); else kvar++;
    });
  });
  bort.forEach(function (k) { props.deleteProperty(k); });
  if (bort.length) CacheService.getScriptCache().removeAll(bort);
  return bort.length;
}

/** Kör i skripteditorn för att städa direkt (annars sker det vid nästa inloggning och i nattjobbet). */
function rensaSessioner() {
  pruneSessions_();
  Logger.log('Tog bort ' + capSessions_() + ' gamla inloggningar. Script Properties nu: ' + Object.keys(PropertiesService.getScriptProperties().getProperties()).length);
}

/** Tar bort utgångna enhetsnycklar och nycklar för borttagna användare. Körs av nattjobbet. */
function pruneSessions_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('SESS_') !== 0) return;
    try {
      var s = JSON.parse(all[k]);
      if (s.exp < Date.now() || (!all['HUB_HASH_' + sessionUser_(s)] && !all.HUB_LOSENORD_HASH)) props.deleteProperty(k);
    } catch (e) { props.deleteProperty(k); }
  });
}

/**
 * Launcher-feeden: kräver FEED_KEY (minst 32 tecken) eller en enhets egen nyckel (Mobil.js, FEED_ENHETER). Avstängd om
 * FEED_KEY saknas. En enhet med urval nekas allt utom sina delar; del = delen som anropet gäller.
 * En del i MOBIL_VALJS_ måste vara vald för enheten: varken FEED_KEY eller en enhet som får allt räcker.
 * Svarar med { hash, delar, id } för en enhets egen nyckel (delar null = allt), annars null.
 */
function requireFeedKey_(given, del) {
  var expected = prop_('FEED_KEY');
  if (!expected || expected.length < 32) throw httpError_(403, 'Feeden är avstängd');
  if (typeof given !== 'string') throw httpError_(401, 'Fel nyckel');
  var valjs = !!del && MOBIL_VALJS_.indexOf(del) >= 0;
  if (constantTimeEquals_(given, expected)) {
    if (valjs) throw httpError_(403, 'Synkas inte till den här enheten');
    return null;
  }
  var hash = sha256Hex_(given), alla = feedEnheter_();
  var id = Object.keys(alla).filter(function (k) { return alla[k].h === hash; })[0];
  if (!id) throw httpError_(401, 'Fel nyckel');
  var delar = alla[id].d || null;
  if (del && (delar ? delar.indexOf(del) < 0 : valjs)) throw httpError_(403, 'Synkas inte till den här enheten');
  return { hash: hash, delar: delar, id: id };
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
