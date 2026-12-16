/**
 * KÖR DENNA EN GÅNG: välj "installera" i listan överst i editorn och klicka Kör.
 *
 * Innan dess: lägg in fyra Script Properties (Projektinställningar > Script properties):
 *   HUB_ANVANDARE_niklas ditt lösenord till hubben, minst 10 tecken (byts direkt mot en hash).
 *                        Fler användare: HUB_ANVANDARE_<namn>, t.ex. HUB_ANVANDARE_sambo.
 *   TIBBER_TOKEN         från developer.tibber.com
 *   VRM_TOKEN            från VRM > Preferences > Integrations > Access tokens
 *   VRM_INSTALLATION_ID  siffrorna i VRM-adressen
 *
 * installera() gör resten: hittar Drive-mappen och kalkylarken, testar Tibber och VRM,
 * startar importen, skapar webbappen och skriver ut adressen i loggen.
 */
function installera() {
  var props = PropertiesService.getScriptProperties();
  var steg = function (text) { console.log('✓ ' + text); };

  // 1. Lösenord
  usersMigrate_();
  var users = Object.keys(props.getProperties()).filter(function (k) { return k.indexOf('HUB_HASH_') === 0; })
    .map(function (k) { return k.slice('HUB_HASH_'.length); });
  if (!users.length) throw new Error('Lägg in HUB_ANVANDARE_<namn> (lösenord, minst 10 tecken) i Script Properties och kör igen.');
  steg('Användare: ' + users.join(', ') + ' (lösenorden är sparade som hash)');

  // 2. Mappen skriptet ligger i, och kalkylarken där
  var folder = DriveApp.getFileById(ScriptApp.getScriptId()).getParents().next();
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  props.setProperty('IMPORT_SHEET_ID', findOrCreateSheet_(folder, 'Savidden Hub – Import'));
  props.setProperty('ARCHIVE_SHEET_ID', findOrCreateSheet_(folder, 'Savidden Hub – Arkiv'));
  sheet_('import', 'logg'); sheet_('archive', 'vrm_dag');
  var index = readIndex_(); index.dirty = true; saveIndex_(index);
  steg('Drive-mappen "' + folder.getName() + '" och kalkylarken är kopplade');

  // 3. Källor
  ['TIBBER_TOKEN', 'VRM_TOKEN', 'VRM_INSTALLATION_ID'].forEach(function (k) {
    if (!prop_(k)) console.log('! ' + k + ' saknas i Script Properties');
  });
  try {
    var p = tibberPrices_();
    steg('Tibber svarar: pris nu ' + (p.current ? p.current.total : '?') + ' kr/kWh');
  } catch (e) { console.log('! Tibber: ' + e.message); }
  try {
    var v = vrmNow_();
    steg('VRM svarar: batteri ' + v.batterySoc + ' %, sol ' + v.pvPower + ' W');
  } catch (e2) { console.log('! VRM: ' + e2.message); }

  // 4. Triggers + historik om en minut
  steg('Schema: ' + setupTriggers_());
  ScriptApp.newTrigger('jobBackfillOnce').timeBased().after(60 * 1000).create();
  steg('Historiken hämtas om en minut (se fliken logg i Import-bladet)');

  // 5. Webbappen
  try {
    var url = ensureDeployment_();
    steg('Webbappen finns');
    console.log('\nSKICKA DENNA ADRESS TILL CLAUDE:\n' + url + '\n');
  } catch (e3) {
    console.log('! Webbappen: ' + e3.message);
  }

  // 6. Baslinje för självuppdateringen
  try { githubUpdate_(true); steg('Koden stämmer med GitHub, uppdateras automatiskt var 5:e minut'); }
  catch (e4) { console.log('! GitHub: ' + e4.message); }
}

function findOrCreateSheet_(folder, name) {
  var it = folder.getFilesByName(name);
  if (it.hasNext()) return it.next().getId();
  var ss = SpreadsheetApp.create(name);
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  return ss.getId();
}

/** Skapar webbapp-deploymenten första gången (via Apps Script API) och sparar DEPLOYMENT_ID. */
function ensureDeployment_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DEPLOYMENT_ID');
  if (!id) {
    var list = scriptApi_('get', '/deployments').deployments || [];
    var existing = list.filter(function (d) {
      return (d.entryPoints || []).some(function (e) { return e.entryPointType === 'WEB_APP'; }) &&
        d.deploymentConfig && d.deploymentConfig.versionNumber;
    })[0];
    if (existing) {
      id = existing.deploymentId;
    } else {
      var version = scriptApi_('post', '/versions', { description: 'Första installationen' });
      id = scriptApi_('post', '/deployments', {
        versionNumber: version.versionNumber, manifestFileName: 'appsscript', description: 'Savidden Hub'
      }).deploymentId;
    }
    props.setProperty('DEPLOYMENT_ID', id);
  }
  return 'https://script.google.com/macros/s/' + id + '/exec';
}
