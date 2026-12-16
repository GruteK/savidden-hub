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

function launcherHook_(op, extra) {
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
  if (!body.ok) throw httpError_(502, body.error === 'bad key' ? 'Launcherns backend godtog inte nyckeln'
    : body.error === 'unknown op' ? 'Launcherns backend är för gammal: tryck Publicera backend på admin-sidan' : 'Launcherns backend: ' + body.error);
  return op === 'pairHub' ? { paired: !!body.paired } : launcherBuildView_(body.build);
}

/** Bara det webben visar. */
function launcherBuildView_(b) {
  b = b || {};
  return {
    configured: true,
    run: b.run ? { number: b.run.number, status: b.run.status, conclusion: b.run.conclusion, updated: b.run.updated, url: b.run.url } : null,
    ahead: b.ahead === undefined ? null : b.ahead,
    pending: (b.pending || []).slice(0, 10),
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
  return launcherHook_('build');
}
