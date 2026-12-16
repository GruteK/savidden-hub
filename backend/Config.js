/**
 * Konfiguration. Alla hemligheter läses från Script Properties, aldrig från koden.
 *
 * Nycklar (Projektinställningar > Script properties):
 *   OWNER_EMAIL          ditt Google-konto, enda kontot som släpps in
 *   GOOGLE_CLIENT_ID     OAuth client ID för webbappen (publikt värde)
 *   TIBBER_TOKEN         Tibber personal access token
 *   TIBBER_HOME_ID       (valfri) Tibber home id, annars används första hemmet
 *   VRM_TOKEN            Victron VRM access token (helst från läsbehörig användare)
 *   VRM_INSTALLATION_ID  VRM installations-id (siffror)
 *   FEED_KEY             (valfri) minst 32 tecken, aktiverar launcher-feeden "summary"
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
