/**
 * Självuppdatering från GitHub, samma princip som Fordonshantering (github.gs):
 * var 5:e minut kollar skriptet om mappen backend/ på main i GruteK/savidden-hub har ändrats.
 * I så fall hämtas filerna, syntaxkontrolleras, skrivs in i skriptet och samma webbapp-deployment
 * uppdateras till en ny version. Adressen ändras aldrig och du behöver inte publicera något.
 *
 * Bara kod från repots main-gren och mappen backend/ används, och bara om VARJE commit sedan förra
 * installationen har en signatur som GitHub har verifierat ("Verified"). Commits från Claude och
 * sammanslagningar i GitHubs webbgränssnitt är signerade. En vanlig `git push` med ett stulet lösenord
 * eller nyckel är det inte, och sådan kod hamnar aldrig i skriptet. Inga nycklar till GitHub behövs
 * (repot är publikt). Valfritt: GITHUB_TOKEN (läsbehörighet) om GitHub börjar begränsa anropen.
 */
var GH_REPO_ = 'GruteK/savidden-hub';
var GH_BRANCH_ = 'main';
var GH_DIR_ = 'backend/';
var GH_QUIET_MS_ = 3 * 60000; // vänta tills det varit lugnt i 3 min, så flera pushar blir en version
var GH_MAX_WAIT_MS_ = 12 * 60000; // men vänta aldrig längre än så när ändringar kommer tätt

function jobGithubUpdate() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var result = null;
  try {
    result = githubUpdate_(false);
    if (result) logJob_('github', 'OK', result);
    jobbBra_('github', !!result, !!result);   // utan installation är bara nätet bevisat: en stoppad commit ska stå kvar som fel
  } catch (err) {
    // Annars svarar GitHub 304 nästa gång, och en ändring som avbröts av ett nätfel installeras inte förrän någon pushar igen
    PropertiesService.getScriptProperties().deleteProperty('GH_ETAG_COMMIT');
    jobbFel_('github', err);
  } finally {
    lock.releaseLock();
  }
  // Här och inte i jobTick: hubben kan ha kvar de två äldre triggrarna, och då körs jobTick aldrig
  if (!result) { try { fbKollaVidByte_(); } catch (e) { logJob_('firebase', 'FEL', e.message); } }
  if (!result) { try { kanalKolla_(); } catch (e) { logJob_('mobil', 'FEL', e.message); } }
  // Ekonomins automatiska kontroll körs med den kod som redan är installerad (se EkoData.js)
  if (!result) { try { ekoAutoKorning_(); } catch (e) { logJob_('ekonomi', 'FEL', 'Automatisk kontroll: ' + e.message); } }
  // Färdiga APK-byggen till Drive, där telefonen och plattan hämtar uppdateringar (se Launcher.js)
  if (!result) launcherAutoSync_();
}

/** Returnerar en text om något uppdaterades, annars null. */
function githubUpdate_(force) {
  var props = PropertiesService.getScriptProperties();
  // Medan vi väntar på lugn hämtas commiten utan ETag: annars svarar GitHub 304 vid nästa körning
  // och den sista ändringen installeras aldrig (förrän någon pushar igen).
  var waiting = !!props.getProperty('GITHUB_WAITING_SINCE');
  var commit = ghGet_('/repos/' + GH_REPO_ + '/commits/' + GH_BRANCH_, waiting ? null : 'GH_ETAG_COMMIT');
  if (!commit) return null; // 304: inget nytt
  var sha = commit.sha;
  if (!force && props.getProperty('GITHUB_SHA') === sha) return null;
  var unsigned = unverifiedCommits_(
    props.getProperty('GITHUB_INSTALLED_SHA') || props.getProperty('GITHUB_SHA'), commit);
  if (unsigned.length) {
    props.setProperty('GITHUB_SHA', sha); // larma en gång per ny commit
    throw new Error('GitHub ' + sha.slice(0, 7) + ' installerades inte: commit utan verifierad signatur (' +
      unsigned.slice(0, 5).join(', ') + '). Koden i skriptet är oförändrad.');
  }
  var when = Date.parse(commit.commit && commit.commit.committer && commit.commit.committer.date) || 0;
  var waitingSince = Number(props.getProperty('GITHUB_WAITING_SINCE')) || 0;
  if (!force && Date.now() - when < GH_QUIET_MS_) {
    // Nästa körning tar den, utom när nya commits kommit hela tiden i över 12 minuter
    if (!waitingSince) { props.setProperty('GITHUB_WAITING_SINCE', String(Date.now())); return null; }
    if (Date.now() - waitingSince < GH_MAX_WAIT_MS_) return null;
  }

  var tree = ghGet_('/repos/' + GH_REPO_ + '/git/trees/' + sha + '?recursive=1');
  var blobs = {};
  (tree.tree || []).forEach(function (t) {
    if (t.type === 'blob' && t.path.indexOf(GH_DIR_) === 0 && /^[A-Za-z0-9_-]+\.(js|json)$/.test(t.path.slice(GH_DIR_.length))) {
      blobs[t.path.slice(GH_DIR_.length)] = t.sha;
    }
  });
  if (!force && props.getProperty('GITHUB_BLOBS') === JSON.stringify(blobs)) {
    props.setProperty('GITHUB_SHA', sha);
    props.deleteProperty('GITHUB_WAITING_SINCE');
    return null; // ändringen gällde bara webbsidan
  }

  var files = Object.keys(blobs).sort().map(function (name) {
    var url = 'https://raw.githubusercontent.com/' + GH_REPO_ + '/' + sha + '/' + GH_DIR_ + name;
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Kunde inte hämta ' + name + ' (' + res.getResponseCode() + ')');
    var isManifest = name === 'appsscript.json';
    return { name: isManifest ? 'appsscript' : name.replace(/\.js$/, ''), type: isManifest ? 'JSON' : 'SERVER_JS', source: res.getContentText('UTF-8') };
  });

  var errors = [];
  files.forEach(function (f) {
    try {
      if (f.type === 'JSON') JSON.parse(f.source);
      else new Function(f.source); // kompilerar bara, kör inget
    } catch (e) { errors.push(f.name + ': ' + e.message); }
  });
  var names = files.map(function (f) { return f.name; });
  if (names.indexOf('appsscript') === -1) errors.push('appsscript.json saknas');
  if (names.indexOf('Uppdatera') === -1) errors.push('Uppdatera.js saknas (då kan skriptet inte uppdatera sig själv längre)');
  if (errors.length) {
    props.setProperty('GITHUB_SHA', sha); // försök inte igen med samma commit
    throw new Error('GitHub ' + sha.slice(0, 7) + ' installerades inte: ' + errors.join(' · '));
  }

  scriptApi_('put', '/content', { files: files });
  var version = scriptApi_('post', '/versions', { description: 'GitHub ' + sha.slice(0, 7) });
  var deploymentId = prop_('DEPLOYMENT_ID');
  if (deploymentId) {
    scriptApi_('put', '/deployments/' + deploymentId, {
      deploymentConfig: {
        scriptId: ScriptApp.getScriptId(), versionNumber: version.versionNumber,
        manifestFileName: 'appsscript', description: 'GitHub ' + sha.slice(0, 7)
      }
    });
  }
  props.setProperty('GITHUB_SHA', sha);
  props.setProperty('GITHUB_INSTALLED_SHA', sha);
  props.deleteProperty('GITHUB_WAITING_SINCE');
  props.setProperty('GITHUB_BLOBS', JSON.stringify(blobs));
  var note = version.versionNumber > 180 ? ' VARNING: ' + version.versionNumber + ' av 200 versioner använda.' : '';
  return 'Uppdaterad till GitHub ' + sha.slice(0, 7) + ' (version ' + version.versionNumber + ').' + note;
}

/**
 * Returnerar de commits (kort sha) som saknar verifierad signatur, från förra installerade commit
 * fram till `head`. Utan tidigare installation kontrolleras bara `head`. Så kan inte en osignerad
 * commit smyga med under en signerad commit som läggs ovanpå.
 */
function unverifiedCommits_(installedSha, head) {
  var commits = [head];
  if (installedSha && installedSha !== head.sha) {
    var cmp = ghGet_('/repos/' + GH_REPO_ + '/compare/' + installedSha + '...' + head.sha + '?per_page=250');
    if ((cmp.total_commits || 0) > (cmp.commits || []).length) {
      return ['för många commits sedan ' + installedSha.slice(0, 7) + ' för att kontrollera'];
    }
    commits = (cmp.commits || []).concat([head]);
  }
  return commits.filter(function (c) {
    return !(c.commit && c.commit.verification && c.commit.verification.verified === true);
  }).map(function (c) {
    return String(c.sha).slice(0, 7) + ' ' + ((c.commit && c.commit.verification && c.commit.verification.reason) || 'okänd');
  });
}

/** GET mot GitHubs API. Med etagKey används villkorlig hämtning (304 räknas inte mot GitHubs gräns). */
function ghGet_(path, etagKey) {
  var props = PropertiesService.getScriptProperties();
  var headers = { Accept: 'application/vnd.github+json' };
  var token = props.getProperty('GITHUB_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  var etag = etagKey && props.getProperty(etagKey);
  if (etag) headers['If-None-Match'] = etag;
  var res = UrlFetchApp.fetch('https://api.github.com' + path, { headers: headers, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 304) return null;
  if (code !== 200) throw new Error('GitHub svarade ' + code + ' för ' + path);
  if (etagKey) {
    var h = res.getHeaders();
    var newTag = h.ETag || h.Etag || h.etag;
    if (newTag) props.setProperty(etagKey, newTag);
  }
  return JSON.parse(res.getContentText());
}

/** Anrop till Apps Script API för det egna projektet. Kräver att Apps Script API är påslaget. */
function scriptApi_(method, path, body) {
  var opts = {
    method: method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (body) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + path, opts);
  var code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    var msg = res.getContentText().slice(0, 300);
    if (/User has not enabled the Apps Script API/i.test(msg)) {
      throw new Error('Apps Script API är avstängt för ditt konto. Slå på det på https://script.google.com/home/usersettings och kör igen.');
    }
    if (/has not been used in project|SERVICE_DISABLED|accessNotConfigured/i.test(msg)) {
      throw new Error('Skriptets Google Cloud-projekt (standardprojektet) kan inte använda Apps Script API. ' +
        'Byt projekt under Projektinställningar > Google Cloud Platform-projekt till samma projektnummer som ' +
        'Fordonshantering använder, och kör installera igen.');
    }
    throw new Error('Apps Script API svarade ' + code + ': ' + msg);
  }
  return res.getContentText() ? JSON.parse(res.getContentText()) : {};
}
