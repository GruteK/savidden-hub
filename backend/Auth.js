var GOOGLE_ISSUERS_ = ['accounts.google.com', 'https://accounts.google.com'];

/** Verifierar ett Google ID-token och att det tillhör ägaren. Kastar 401/403 annars. */
function verifyIdToken_(idToken) {
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 4096) {
    throw httpError_(401, 'Inte inloggad');
  }
  var cache = CacheService.getScriptCache();
  var cacheKey = 'idt:' + sha256Hex_(idToken);
  var cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  var res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) throw httpError_(401, 'Ogiltig inloggning');
  var info = JSON.parse(res.getContentText());

  var nowSec = Math.floor(Date.now() / 1000);
  var owner = prop_('OWNER_EMAIL', true).trim().toLowerCase();
  var ok = info.aud === prop_('GOOGLE_CLIENT_ID', true) &&
    GOOGLE_ISSUERS_.indexOf(info.iss) !== -1 &&
    String(info.email_verified) === 'true' &&
    Number(info.exp) > nowSec;
  if (!ok) throw httpError_(401, 'Ogiltig inloggning');
  if (String(info.email || '').toLowerCase() !== owner) throw httpError_(403, 'Kontot har inte behörighet');

  var user = { email: info.email };
  var ttl = Math.min(300, Number(info.exp) - nowSec);
  if (ttl > 10) cache.put(cacheKey, JSON.stringify(user), ttl);
  return user;
}

/** Launcher-feeden: kräver FEED_KEY (minst 32 tecken). Avstängd om den saknas. */
function requireFeedKey_(given) {
  var expected = prop_('FEED_KEY');
  if (!expected || expected.length < 32) throw httpError_(403, 'Feeden är avstängd');
  if (typeof given !== 'string' || !constantTimeEquals_(given, expected)) {
    throw httpError_(401, 'Fel nyckel');
  }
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
