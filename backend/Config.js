/**
 * Konfiguration. Alla hemligheter läses från Script Properties, aldrig från koden.
 *
 * Nycklar (Projektinställningar > Script properties):
 *   HUB_ANVANDARE_<namn> lösenord för användaren <namn> (byts automatiskt mot HUB_HASH_<namn>), se Auth.js
 *   TIBBER_TOKEN         Tibber personal access token
 *   TIBBER_HOME_ID       (valfri) Tibber home id, annars används första hemmet
 *   VRM_TOKEN            Victron VRM access token (helst från läsbehörig användare)
 *   VRM_INSTALLATION_ID  VRM installations-id (siffror)
 *   FEED_KEY             (valfri) minst 32 tecken, aktiverar launcher-feeden "summary"
 *   LAUNCHER_ADMIN_URL   (valfri) GK Launchers admin-backend, för Bygg APK
 *   LAUNCHER_BUILD_KEY   (valfri) samma som BUILD_KEY i launcherns skript (minst 32 tecken)
 *   HUB_AGARE            (valfri) användaren som får bygga APK, annars första användaren
 */

function prop_(key, required) {
  var value = PropertiesService.getScriptProperties().getProperty(key);
  if (required && !value) throw httpError_(500, 'Saknar inställning: ' + key);
  return value || '';
}

function httpError_(status, message) {
  var err = new Error(message);
  err.status = status;
  return err;
}

/** Ett numeriskt värde från Script Properties, inom min–max, annars standardvärdet. Ändras under Inställningar. */
function settingNum_(key, dflt, min, max) {
  var n = Number(PropertiesService.getScriptProperties().getProperty(key));
  if (!isFinite(n) || n === 0) return dflt;
  return Math.max(min, Math.min(max, n));
}
