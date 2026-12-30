/**
 * Bygg APK till GK Launcher från hubben. Bara ägaren (HUB_AGARE, annars HUB_FORSTA_ANVANDARE / "niklas").
 *
 * Hubben har ingen GitHub-token. Den anropar launcherns admin-backend (bygg-kroken), som flyttar fram
 * main till dev på samma sätt som "Bygg APK" på admin-sidan och kopierar den färdiga APK:n till Drive-mappen
 * där telefonen hämtar uppdateringar.
 *
 * Script Properties:
 *   LAUNCHER_ADMIN_URL  launcherns Apps Script-adress (https://script.google.com/macros/s/…/exec)
 *   LAUNCHER_BUILD_KEY  samma värde som BUILD_KEY i launcherns skript (minst 32 tecken)
 */

function hubOwner_() {
  return normalizeUser_(prop_('HUB_AGARE')) || normalizeUser_(prop_('HUB_FORSTA_ANVANDARE')) || 'niklas';
}

function requireOwner_(session) {
  if (!session || session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan göra det här');
}

function launcherHookRaw_(op, extra) {
  var url = prop_('LAUNCHER_ADMIN_URL');
  var key = prop_('LAUNCHER_BUILD_KEY');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || key.length < 32) {
    throw httpError_(400, 'Bygg APK är inte inställt (LAUNCHER_ADMIN_URL och LAUNCHER_BUILD_KEY)');
  }
  var res = UrlFetchApp.fetch(url + '?action=buildHook', {
    method: 'post', contentType: 'text/plain;charset=utf-8',
    payload: JSON.stringify(Object.assign({ key: key, op: op }, extra || {})), muteHttpExceptions: true, followRedirects: true
  });
  var body;
  try { body = JSON.parse(res.getContentText()); } catch (e) { throw httpError_(502, 'Launcherns backend svarade inte med JSON (' + res.getResponseCode() + ')'); }
  return body;
}

function launcherFel_(fel) {
  return fel === 'bad key' ? 'Launcherns backend godtog inte nyckeln'
    : fel === 'unknown op' ? 'Launcherns backend är för gammal: tryck Publicera backend på admin-sidan' : 'Launcherns backend: ' + fel;
}

function launcherHook_(op, extra) {
  var body = launcherHookRaw_(op, extra);
  if (!body.ok) throw httpError_(502, launcherFel_(body.error));
  return op === 'pairHub' ? { paired: !!body.paired } : launcherBuildView_(body.build);
}

/** Bara det webben visar. */
function launcherBuildView_(b) {
  b = b || {};
  return {
    configured: true,
    run: b.run ? { number: b.run.number, status: b.run.status, conclusion: b.run.conclusion, created: b.run.created || null, updated: b.run.updated, url: b.run.url, sha: b.run.sha || null } : null,
    ahead: b.ahead === undefined ? null : b.ahead,
    pending: (b.pending || []).slice(0, 15),
    devVersion: b.devVersion || null,
    latestRelease: b.latestRelease || null,
    synced: b.synced || null,
    syncError: b.syncError || null
  };
}

function apiLauncherBuildStatus_(session) {
  requireOwner_(session);
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false };
  return launcherHook_('status');
}

/**
 * Kopplar telefonerna till hubben: skickar hubbens adress och FEED_KEY till launcherns admin-backend,
 * som lägger dem i telefonernas config. Adressen kommer från webbsidan (den adress den själv använder).
 */
function apiLauncherPair_(session, params) {
  requireOwner_(session);
  var url = String((params && params.url) || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw httpError_(400, 'Ogiltig hubbadress');
  var feedKey = prop_('FEED_KEY');
  if (feedKey.length < 32) throw httpError_(400, 'FEED_KEY saknas eller är kortare än 32 tecken');
  return launcherHook_('pairHub', { url: url, feedKey: feedKey });
}

function apiLauncherBuild_(session) {
  requireOwner_(session);
  CacheService.getScriptCache().remove('launcher:bygge');
  return launcherHook_('build');
}

/**
 * Förloppsindikatorn i menyn (Niklas 2026-12-20): pågående APK-bygge, bara ägaren.
 * Svaret cachas kort så att flera flikar/enheter delar på samma anrop. Är launcherns backend för gammal
 * för "progress" används "status" (utan steg och uppskattning), tills Publicera backend har tryckts.
 */
function apiLauncherBygge_(session) {
  var ut = launcherBygge_(session);
  // Den beställda nedstängningen av datorn (Dator.js) cachas inte med resten: den ska synas direkt. null = ingen beställd.
  try { ut.av = datorAvLage_(); } catch (e) { console.error('Dator: ' + e.message); }
  return ut;
}

function launcherBygge_(session) {
  requireOwner_(session);
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false };
  var cache = CacheService.getScriptCache(), hit = cache.get('launcher:bygge');
  if (hit) return JSON.parse(hit);
  var body = launcherHookRaw_('progress'), out, ttl;
  if (body.ok && body.progress) {
    var p = body.progress, r = p.run;
    out = { configured: true, run: r ? { number: r.number, status: r.status, conclusion: r.conclusion, title: r.title || '',
      started: r.started, updated: r.updated, url: r.url } : null, est: p.est || null, step: p.step || null, 'var': p.runner || null,
      dator: p.dator ? { runner: p.dator.runner ? { online: !!p.dator.runner.online, busy: !!p.dator.runner.busy } : null, egen: p.dator.egen, reserv: p.dator.reserv || null, error: byggdatorFel_(p.dator.error),
        ko: Array.isArray(p.dator.ko) ? p.dator.ko.slice(0, 20) : null } : null };
  } else if (body.error === 'unknown op') {
    var b = launcherHook_('status'), rr = b.run;
    out = { configured: true, old: true, run: rr ? { number: rr.number, status: rr.status, conclusion: rr.conclusion, title: '',
      started: rr.created, updated: rr.updated, url: rr.url } : null, est: null, step: null };
  } else {
    throw httpError_(502, body.error === 'bad key' ? 'Launcherns backend godtog inte nyckeln' : 'Launcherns backend: ' + body.error);
  }
  ttl = out.run && out.run.status !== 'completed' ? 15 : 45;
  cache.put('launcher:bygge', JSON.stringify(out), ttl);
  return out;
}

/** Varför byggdatorns status inte gick att läsa: 'ratt' = nyckeln får inte läsa den, 'nyckel' = ogiltig, 'grans' = för många frågor, annars GitHubs felkod. null = inget fel. */
function byggdatorFel_(fel) {
  if (!fel) return null;
  var kod = (/svarade (\d{3})/.exec(fel) || [])[1];
  if (/rate limit/i.test(fel) || kod === '429') return 'grans';
  return kod === '403' || kod === '404' ? 'ratt' : kod === '401' ? 'nyckel' : kod || 'fel';
}

/**
 * Kopierar varje färdigt APK-bygge till Drive av sig självt (Niklas 2026-12-22). Körs av tidstriggern i
 * jobGithubUpdate, var 5:e minut. Launcherns "progress" är ett lätt anrop; "status", som gör själva kopian,
 * anropas bara när det senaste bygget är klart och inte redan har bekräftats i Drive. Fel stoppar aldrig triggern.
 */
function launcherAutoSync_() {
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return;
  var cache = CacheService.getScriptCache();
  try {
    var body = launcherHookRaw_('progress');
    if (!body.ok) throw new Error(body.error || 'okänt fel');
    var run = body.progress && body.progress.run;
    if (!run || run.status !== 'completed' || run.conclusion !== 'success') return;
    if (cache.get('launcher:drive') === String(run.number)) return;
    var b = launcherHook_('status');
    if (b.syncError) throw new Error(b.syncError);
    if (!b.synced) return;
    if (!b.synced.already) logJob_('launcher', 'OK', b.synced.name + ' kopierad till Drive');
    // Är releasen inte synlig än fås förra bygget tillbaka: försök då igen vid nästa körning.
    if (b.synced.name.slice(-('-b' + run.number + '.apk').length) === '-b' + run.number + '.apk') {
      cache.put('launcher:drive', String(run.number), 21600);
    }
  } catch (err) {
    // Samma fel loggas högst var 6:e timme, annars fylls loggen var 5:e minut.
    if (cache.get('launcher:drivefel') === err.message) return;
    cache.put('launcher:drivefel', err.message, 21600);
    logJob_('launcher', 'FEL', 'Kopia till Drive: ' + err.message);
  }
}
