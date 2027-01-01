/**
 * Mobilkontroll (Niklas 2026-12-25): uppdateringar, säkerhetskopior, egna widgetar och nya telefoner. Bara ägaren.
 * Allt om telefonerna ligger kvar i launcherns admin-backend och går via bygg-kroken (Launcher.js), så GK Admin
 * fungerar som förut bredvid. Hubben sparar bara anmälningar från nya telefoner.
 *
 * Ny telefon: launchern anmäler sig (doPost 'parkoppla', utan nyckel) med en egen slumpad hemlighet. Hubben sparar
 * hemlighetens SHA-256, aldrig hemligheten. Samma kod räknas fram ur den här och på telefonen. Först när ägaren
 * godkänt just den raden får den som kan visa hemligheten launcherns adress och en app-nyckel som bara gäller den enheten.
 *
 * Urval per enhet: en ny enhet får bara det ägaren kryssat i. Den har en egen läsnyckel till hubben, som hubben sparar som
 * SHA-256 ihop med delarna (FEED_ENHETER), så det bortvalda lämnar aldrig hubben. Nyckeln dras in när enheten kopplas från.
 * Enheter från före valet använder FEED_KEY och får allt, tills ägaren gör ett urval för dem.
 *
 * Ronnys platta (typ 'ronny', Niklas 2026-12-27) godkänns i samma lista men får inget härifrån. Ronnys backend frågar med
 * 'ronnykoppling' om plattans hemlighet är godkänd och lämnar själv ut Ronnys nyckel (Koppla.gs i Ronnyhub). Då sparas modell och tid
 * (RONNY_KOPPLADE), så att plattan syns bland enheterna även utan GK Launcher och Fjärrhjälp (Niklas 2026-12-28).
 */
var MOBIL_DELAR_ = Object.freeze(['el', 'sol', 'ekonomi', 'hemmet', 'kameror', 'kalender', 'paket', 'recept', 'luft', 'nyheter',
  'ronny', 'jobb', 'inkop', 'lappar', 'enheter', 'installningar', 'kopior']);   // samma som Delar.kt och DELAR i launcherns Code.gs
/** Ingår aldrig i "allt" (null): måste kryssas i för just den enheten (Niklas 2026-12-27, enheternas status är bara till ägaren). */
var MOBIL_VALJS_ = Object.freeze(['enheter']);
/**
 * Delar som kommit till efter att enheter fått ett eget urval, i ordning. Ny del = lägg den sist här. Nytt sedan urvalet sparades
 * slås på av sig självt på ägarens egna enheter, de med Enheternas status (mobilNyaDelar_). FEED_ENHETER har antalet som enheten känner till i n.
 */
var MOBIL_NYA_ = Object.freeze(['inkop', 'lappar']);
var PAR_BYGGE_ = 268;   // första bygget som förstår ett urval
var PAR_TECKEN_ = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // samma alfabet som Parkoppling.kt
var PAR_MAX_ = 12;
var PAR_TID_MS_ = 24 * 3600 * 1000;
var PAR_RONNY_MS_ = 3600 * 1000;   // så länge gäller ett godkännande av Ronnys platta

/** Koden på telefonen och i Mobilkontroll, t.ex. "K7M-2QX". */
function parKod_(hash) {
  var ut = '';
  for (var i = 0; i < 6; i++) ut += PAR_TECKEN_.charAt(parseInt(hash.substr(i * 2, 2), 16) % PAR_TECKEN_.length);
  return ut.slice(0, 3) + '-' + ut.slice(3);
}

function parLas_() {
  var l = [];
  try { l = JSON.parse(prop_('PARKOPPLA') || '[]'); } catch (e) { l = []; }
  var nu = Date.now();
  return l.filter(function (r) { return r && nu - r.sedd < PAR_TID_MS_; });
}

/** Läser, ändrar och sparar listan utan att två anrop skriver över varandra. */
function parAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var l = parLas_(), ut = fn(l);
    PropertiesService.getScriptProperties().setProperty('PARKOPPLA', JSON.stringify(l));
    return ut;
  } finally { lock.releaseLock(); }
}

/** Telefonens anmälan och fråga (Parkoppling.kt). Svaret innehåller nycklar bara för en godkänd anmälan. */
function feedParkoppla_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig anmälan');
  var hash = sha256Hex_(hemlig);
  if (req.klar) {
    parAndra_(function (l) { for (var i = l.length - 1; i >= 0; i--) if (l[i].hash === hash && l[i].status === 'godkand') l.splice(i, 1); });
    return { status: 'klar' };
  }
  var nu = Date.now(), rad = parLas_().filter(function (r) { return r.hash === hash; })[0];
  if (!rad || nu - rad.sedd > 60000) {
    var id = String(req.id || '');
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw httpError_(400, 'Ogiltig anmälan');
    rad = parAndra_(function (l) {
      var r = l.filter(function (x) { return x.hash === hash; })[0];
      if (!r) {
        if (l.length >= PAR_MAX_) {
          // Nekade rader ger plats åt nya. Väntande trängs aldrig undan av någon annan.
          var n = -1;
          l.forEach(function (x, i) { if (n < 0 && x.status === 'nekad') n = i; });
          if (n < 0) throw httpError_(429, 'För många telefoner väntar redan i Mobilkontroll');
          l.splice(n, 1);
        }
        r = { hash: hash, id: id, status: 'vantar', skapad: nu };
        if (req.typ === 'ronny') r.typ = 'ronny';   // sätts bara här, så att en godkänd rad aldrig kan byta sort
        l.push(r);
      }
      r.sedd = nu;
      r.modell = String(req.modell || 'Okänd enhet').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 60);
      r.platta = !!req.platta;
      r.bygge = Number(req.bygge) || null;
      return r;
    });
  }
  if (rad.typ === 'ronny') return { status: rad.status === 'godkand' && !parRonnyOk_(rad) ? 'gammal' : rad.status };
  if (rad.status !== 'godkand') return { status: rad.status };
  // Nyckeln hämtas först nu och sparas aldrig i hubben. egen = den gäller bara den här enheten.
  var svar = mobilHook_('mobilAppKey', { device: rad.id }), nyckel = svar.egen ? svar.appKey : null;
  if (!nyckel) throw httpError_(502, 'Launcherns backend har ingen app-nyckel');
  return { status: 'godkand', adminUrl: prop_('LAUNCHER_ADMIN_URL'), adminKey: nyckel };
}

function parRonnyOk_(r) { return r.typ === 'ronny' && r.status === 'godkand' && Date.now() - r.ok < PAR_RONNY_MS_; }
/** Ronnys backend frågar om plattan med den här hemligheten är godkänd. Svarar aldrig ja för en telefon. */
function feedRonnyKoppling_(req) {
  var hash = sha256Hex_(String(req.hemlig || ''));
  var rad = parLas_().filter(function (r) { return r.hash === hash && parRonnyOk_(r); })[0];
  if (!rad) return { godkand: false };
  try { ronnyKoppladeAndra_(rad.modell, true); } catch (e) { logJob_('mobil', 'FEL', 'Ronnys Hub i listan: ' + e.message); }   // kopplingen gäller ändå
  return { godkand: true, modell: rad.modell };
}

/** Plattor som har kopplats till Ronnys Hub med kod: [{ modell, t }]. En per modell, för plattan har inget eget id här. */
function ronnyKopplade_() {
  try { return JSON.parse(prop_('RONNY_KOPPLADE') || '[]') || []; } catch (e) { return []; }
}
function ronnyKoppladeAndra_(modell, med) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var kvar = ronnyKopplade_().filter(function (r) { return r.modell !== modell; });
    if (med) kvar.unshift({ modell: modell, t: Date.now() });
    PropertiesService.getScriptProperties().setProperty('RONNY_KOPPLADE', JSON.stringify(kvar.slice(0, 12)));
  } finally { lock.releaseLock(); }
}

/** { enhetens id: { h: läsnyckelns SHA-256, d: valda delar eller null = allt } } */
function feedEnheter_() {
  try { return JSON.parse(prop_('FEED_ENHETER') || '{}') || {}; } catch (e) { return {}; }
}
function feedEnheterAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = feedEnheter_();
    fn(alla);
    var text = JSON.stringify(alla);
    if (text.length > 8900) throw httpError_(400, 'För många enheter med eget urval');
    PropertiesService.getScriptProperties().setProperty('FEED_ENHETER', text);
  } finally { lock.releaseLock(); }
}
function mobilDelar_(v) { return Array.isArray(v) ? MOBIL_DELAR_.filter(function (d) { return v.indexOf(d) >= 0; }) : null; }
function nyLasnyckel_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

/** Ändra vad en enhet får. Hubbens spärr sätts först, sedan får launcherns backend veta det. */
function mobilSattDelar_(device, delar) {
  device = String(device || '');
  delar = mobilDelar_(delar);
  if (feedEnheter_()[device]) {
    feedEnheterAndra_(function (alla) { if (alla[device]) { alla[device].d = delar; alla[device].n = MOBIL_NYA_.length; } });
    return mobilHook_('mobilDelar', { device: device, delar: delar });
  }
  if (!delar) return mobilHook_('mobilDelar', { device: device, delar: null });
  // Första urvalet för en äldre enhet: FEED_KEY byts mot en egen nyckel, som enheten hämtar vid nästa synk.
  var nyckel = nyLasnyckel_(), svar = mobilHook_('mobilDelar', { device: device, delar: delar, hubKey: nyckel });
  feedEnheterAndra_(function (alla) { alla[device] = { h: sha256Hex_(nyckel), d: delar, n: MOBIL_NYA_.length }; });
  return svar;
}

/**
 * Slår på nya delar på ägarens egna enheter med eget urval (Niklas 2026-12-29: Inköpslista och Lappar gick inte att välja). Andra enheter
 * med urval rörs aldrig, och det som valts bort efter att delen kom stannar bortvalt. En ny del som är ikryssad men som en för gammal
 * backend i launchern släppt skickas igen. Går det inte prövas det igen, högst var tionde minut. Svarar med Mobilkontrolls lista.
 */
function mobilNyaDelar_(mobil) {
  var alla = feedEnheter_(), cache = CacheService.getScriptCache(), antal = MOBIL_NYA_.length;
  (mobil.phones || []).slice().forEach(function (p) {
    var e = alla[p.id];
    if (!e || !Array.isArray(e.d) || !Array.isArray(p.delar) || p.franko) return;
    var egen = e.d.indexOf('enheter') >= 0, nya = egen ? MOBIL_NYA_.slice(e.n || 0) : [];
    var ska = mobilDelar_(e.d.concat(nya));
    var saknas = MOBIL_NYA_.filter(function (d) { return ska.indexOf(d) >= 0 && p.delar.indexOf(d) < 0; });
    if (!saknas.length && !(egen && (e.n || 0) < antal) || cache.get('mobil:nya:' + p.id)) return;
    cache.put('mobil:nya:' + p.id, '1', 600);
    try {
      if (saknas.length) {
        var svar = mobilHook_('mobilDelar', { device: p.id, delar: ska }).mobil;
        var fick = (svar.phones.filter(function (x) { return x.id === p.id; })[0] || {}).delar || [];
        mobil = svar;
        if (saknas.some(function (d) { return fick.indexOf(d) < 0; })) return;   // launcherns backend är inte publicerad än
      }
      feedEnheterAndra_(function (l) { if (l[p.id] && String(l[p.id].d) === String(e.d)) { l[p.id].d = ska; l[p.id].n = antal; } });
      if (saknas.length) logJob_('mobil', 'OK', 'Nya delar på ' + p.name + ': ' + saknas.join(', '));
    } catch (err) { logJob_('mobil', 'FEL', 'Nya delar: ' + err.message); }
  });
  return mobil;
}

function mobilKopplaFran_(device) {
  device = String(device || '');
  var svar = mobilHook_('mobilKopplaFran', { device: device });
  feedEnheterAndra_(function (alla) { delete alla[device]; });
  return svar;
}

/** Nycklar till enheter som inte finns kvar i launcherns lista dras in. */
function feedStada_(phones) {
  var kvar = {}, alla = feedEnheter_();
  phones.forEach(function (p) { kvar[p.id] = true; });
  if (Object.keys(alla).some(function (id) { return !kvar[id]; }))
    feedEnheterAndra_(function (l) { Object.keys(l).forEach(function (id) { if (!kvar[id]) delete l[id]; }); });
}

function mobilHook_(op, extra) {
  var body = launcherHookRaw_(op, extra);
  if (!body.ok) throw httpError_(502, launcherFel_(body.error));
  return body;
}

/** Webbens åtgärd → op i launcherns bygg-krok och fälten som får följa med. */
var MOBIL_OPS_ = Object.freeze({
  las: ['mobil', []],
  stabil: ['mobilStable', ['versionCode']],
  enhet: ['mobilPhone', ['device', 'name', 'channel', 'update', 'ownWidgets']],
  policy: ['mobilPolicy', ['update']],
  kopia: ['mobilBackup', ['device']],
  aterstall: ['mobilRestore', ['device', 'id']],
  avbryt: ['mobilCancel', ['device']],
  felsok: ['mobilFelsok', ['device', 'pa', 'min']],   // trådlös felsökning i valt antal minuter, bara på en enhet som fått behörigheten med kabel
  kopiaNamn: ['mobilBackupName', ['id', 'name']],
  kopiaTaBort: ['mobilBackupDelete', ['id']],
  visning: ['mobilPreview', ['device']],
  kopiaVisa: ['mobilBackupView', ['id']],   // skärmarna i en viss kopia, innan den återställs
  backend: ['mobilBackend', []],
  backendPublicera: ['mobilBackendPublish', []]
});

function apiMobil_(session, params) {
  requireOwner_(session);
  params = params || {};
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false, nya: [] };
  var gor = String(params.gor || 'las');
  // Mobilkontroll frågar var tjugonde sekund: ringarna runt enheterna följer med i samma svar
  if (gor === 'nya') return Object.assign({ nya: parVy_(), ronnyhub: ronnyKopplade_() }, params.medHjalp ? { hjalp: hjalpVy_().enheter } : {});
  if (gor === 'modeller') return { modeller: modellerSlaUpp_(params.modeller) };
  if (gor === 'godkann' || gor === 'neka') return mobilSvaraNy_(session, gor, params);
  if (gor === 'ronnyBort') {   // bara raden i listan, plattan behåller Ronnys sida
    ronnyKoppladeAndra_(String(params.modell || ''), false);
    logJob_('mobil', 'OK', 'Ronnys Hub borttagen ur listan: ' + String(params.modell || '').slice(0, 60) + ' (' + session.user + ')');
    return { configured: true, nya: parVy_(), ronnyhub: ronnyKopplade_() };
  }
  if (gor === 'delar' || gor === 'kopplaFran') {
    var s = gor === 'delar' ? mobilSattDelar_(params.device, params.delar) : mobilKopplaFran_(params.device);
    logJob_('mobil', 'OK', gor + ' (' + session.user + ')');
    return { configured: true, mobil: s.mobil ? saviddenMarkera_(s.mobil) : s.mobil, nya: parVy_() };
  }
  if (gor === 'apk') {   // länk till ett bygge åt Fjärrhjälp. Gäller i fem minuter och bara den filen, loggas inte
    var apk = launcherApk_(Number(params.versionCode) || 0, params.hjalp);
    if (!apk || !apk.url) throw httpError_(400, 'Publicera backend först, i kortet Bygge och backend');
    logJob_('mobil', 'OK', 'apk b' + apk.versionCode + ' (' + session.user + ')');
    return { apk: apk };
  }
  if (gor === 'appen') {   // ska Savidden eller Samtal ligga på enheten? (Savidden.js)
    var medApp = saviddenSatt_(params.device, params.pa, params.app);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen ' + (params.pa === true ? 'på' : 'av') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(medApp), nya: parVy_() };
  }
  if (gor === 'appenNu') {   // knappen Uppdatera nu i rutan Savidden-appen
    var nuMobil = saviddenNu_(String(params.device || ''), params.app);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen uppdateras nu (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(nuMobil), nya: parVy_() };
  }
  if (gor === 'appOm') {   // avinstallera, installera om, återställ eller behåll ren (appomBe_ i Savidden.js)
    var omMobil = appomBe_(String(params.device || ''), params.app, String(params.vad || ''), params.utan === true);
    logJob_('mobil', 'OK', inlagdApp_(params.app).namn + '-appen: ' + String(params.vad) + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(omMobil), nya: parVy_(), hjalp: hjalpVy_().enheter };
  }
  if (gor === 'prio') {   // rutan Prioriterad Beta i kortet Enheter (Savidden.js)
    var prioMobil = prioSatt_(String(params.device || ''), params.pa);
    logJob_('mobil', 'OK', 'prioriterad beta ' + (params.pa === true ? 'på' : 'av') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(prioMobil), nya: parVy_() };
  }
  if (gor === 'tvinga') {   // knappen Installera nu i kortet Enheter (hjalpTvingaNu_)
    var tv = hjalpTvingaNu_(String(params.device || ''));
    logJob_('mobil', 'OK', 'installera b' + tv.kod + ' nu (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(tv.mobil), nya: parVy_(), hjalp: hjalpVy_().enheter };
  }
  if (gor === 'betaTid') {   // Beta på alla i fem timmar, eller tillbaka till standard direkt (Kanal.js)
    var tidMobil = params.pa === true ? kanalStart_() : kanalSlut_();
    hjalpByggen_(tidMobil); enheterSpara_(tidMobil);
    logJob_('mobil', 'OK', (params.pa === true ? 'Beta på alla enheter i fem timmar' : 'Alla enheter till sin standard') + ' (' + session.user + ')');
    return { configured: true, mobil: saviddenMarkera_(tidMobil), nya: parVy_() };
  }
  if (!Object.prototype.hasOwnProperty.call(MOBIL_OPS_, gor)) throw httpError_(400, 'Okänd åtgärd');
  if (gor === 'enhet' && params.channel !== undefined && kanalStandard_(String(params.device || ''), params.channel)) gor = 'las';
  var def = MOBIL_OPS_[gor], extra = {};
  def[1].forEach(function (k) { if (params[k] !== undefined) extra[k] = params[k]; });
  var svar = mobilHook_(def[0], extra);
  // Skicka ut nu (Niklas 2026-12-27): det stabila bygget går ut till våra enheter direkt. Utan direkt väntar det till fredag (hjalpLauncher_).
  var direkt = gor === 'stabil' && params.direkt === true && Number(params.versionCode) > 0;
  if (direkt) PropertiesService.getScriptProperties().setProperty('HJALP_NU', JSON.stringify({ k: Number(params.versionCode), t: Date.now() + 86400000, d: {} }));
  else if (gor === 'stabil') {
    PropertiesService.getScriptProperties().deleteProperty('HJALP_NU');
    PropertiesService.getScriptProperties().setProperty('HJALP_STABIL', JSON.stringify({ k: Number(params.versionCode) || 0, t: Date.now() }));
  }
  // Begäran om trådlös felsökning gäller i en timme. Launchern sover ofta, så Fjärrhjälp på samma enhet får väcka den när ADB ska på.
  // När ADB ska av stänger Fjärrhjälp den själv (från 1.17): att väcka launchern kräver ADB, så då slogs den på igen.
  if (gor === 'felsok' && /^[0-9a-f]{16}$/.test(params.hjalp || '')) CacheService.getScriptCache().put('hj:v:' + params.hjalp, params.pa === true ? 'pa' : 'av', 3600);
  if (gor === 'las' && svar.mobil) { feedStada_(svar.mobil.phones || []); svar.mobil = mobilNyaDelar_(svar.mobil); }
  if (gor === 'backendPublicera') CacheService.getScriptCache().removeAll(Object.keys(feedEnheter_()).map(function (id) { return 'mobil:nya:' + id; }));
  if (svar.mobil) { hjalpByggen_(svar.mobil); enheterSpara_(svar.mobil); }   // byten av kanal och nya byggen gäller direkt
  if (gor !== 'las' && gor !== 'visning' && gor !== 'kopiaVisa' && gor !== 'backend') logJob_('mobil', 'OK', gor + ' (' + session.user + ')');
  return { configured: true, direkt: direkt, mobil: svar.mobil ? saviddenMarkera_(svar.mobil) : null, visning: svar.preview || null, kopia: svar.view || null, backend: svar.backend || null, nya: parVy_(), ronnyhub: ronnyKopplade_(), modeller: modellVy_() };
}

/**
 * Modellnamn ur Googles öppna enhetslista ("OnePlus CPH2653" -> "OnePlus 13"). Listan hämtas hel, så inget om enheterna skickas
 * till Google. Svaret sparas i Script Property MODELLNAMN: { modell: [namn, tid] }, tomt namn = finns inte i listan.
 */
var MODELLISTA_ = 'https://storage.googleapis.com/play_public/supported_devices.csv';
function modellerSparade_() {
  try { return JSON.parse(prop_('MODELLNAMN') || '{}') || {}; } catch (e) { return {}; }
}
/** Ett uppslag per modell. En modell som saknades prövas igen efter en vecka, för nya telefoner kommer in i listan efter hand. */
function modellVy_() {
  var alla = modellerSparade_(), ut = {}, grans = Date.now() - 7 * 86400000;
  Object.keys(alla).forEach(function (m) { if (alla[m][0] || alla[m][1] > grans) ut[m] = alla[m][0]; });
  return ut;
}
function modellerSlaUpp_(lista) {
  var klara = modellVy_(), sok = (Array.isArray(lista) ? lista : []).filter(function (m, i, l) {
    return typeof m === 'string' && /^[\w .+()\/-]{2,60}$/.test(m) && !Object.prototype.hasOwnProperty.call(klara, m) && l.indexOf(m) === i;
  }).slice(0, 12);
  if (!sok.length) return klara;
  var svar = UrlFetchApp.fetch(MODELLISTA_, { muteHttpExceptions: true });
  if (svar.getResponseCode() !== 200) throw httpError_(502, 'Enhetslistan svarar inte');
  var text = svar.getContentText('UTF-16'), nya = {};
  if (text.indexOf('"Pixel 8"') < 0) throw httpError_(502, 'Enhetslistan gick inte att läsa');   // hellre inget svar än att allt sparas som okänt
  sok.forEach(function (m) { nya[m] = [modellIListan_(text, m), Date.now()]; });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = Object.assign(modellerSparade_(), nya);
    Object.keys(alla).sort(function (a, b) { return alla[b][1] - alla[a][1]; }).slice(60).forEach(function (m) { delete alla[m]; });
    PropertiesService.getScriptProperties().setProperty('MODELLNAMN', JSON.stringify(alla));
  } finally { lock.releaseLock(); }
  return modellVy_();
}
/** Raderna är "märke","namn","enhet","modell". Samma modellkod kan finnas hos flera märken, då gäller telefonens eget. */
function modellIListan_(text, modell) {
  var delat = modell.indexOf(' '), marke = modell.slice(0, Math.max(0, delat)).toLowerCase(), traff = '';
  var koder = [modell.slice(delat + 1), modell];
  for (var k = 0; k < 2 && !traff; k++) {
    var slut = ',"' + koder[k] + '"', i = -1;
    while ((i = text.indexOf(slut, i + 1)) >= 0) {
      var efter = text.charAt(i + slut.length);
      if (efter && efter !== '\r' && efter !== '\n') continue;
      var f = text.slice(text.lastIndexOf('\n', i) + 1, i).split('","'), namn = String(f[1] || '').trim().slice(0, 60);
      if (!namn || namn === koder[k]) continue;
      if (f[0].replace('"', '').toLowerCase() === marke) return namn;
      traff = traff || namn;
    }
  }
  return traff;
}

function parVy_() {
  return parLas_().filter(function (r) { return r.status !== 'nekad'; }).map(function (r) {
    return { ref: r.hash.slice(0, 16), kod: parKod_(r.hash), modell: r.modell, platta: r.platta, typ: r.typ || '', bygge: r.bygge, status: r.status, skapad: r.skapad, sedd: r.sedd };
  });
}

/**
 * Någon annans telefon (Övriga enheter i Fjärrhjälp) börjar på Stabil även i launchern, som annars har Beta som förval (Niklas 2026-12-27).
 * Körs en gång, när telefonen kopplas eller läggs i gruppen, så att kanalen går att byta för hand efteråt. Enheterna paras ihop på modell:
 * har någon av våra eller två telefoner samma modell rörs inget. Svarar launcherns lista efter bytet, annars null.
 */
function mobilOvrigStabil_(modell, phones) {
  var lika = function (m) { return String(m || '').trim().toLowerCase() === String(modell || '').trim().toLowerCase(); };
  try {
    var alla = hjalpLas_('HJALP_ENHETER', {}), hj = Object.keys(alla).filter(function (id) { return alla[id].status === 'godkand' && lika(alla[id].modell); });
    if (!modell || !hj.length || hj.some(function (id) { return alla[id].grupp !== 'ovriga'; })) return null;
    var tel = (phones || mobilHook_('mobil').mobil.phones || []).filter(function (p) { return !p.sekundar && lika(p.model); });
    if (tel.length !== 1 || tel[0].channel === 'stabil') return null;
    var ny = mobilHook_('mobilPhone', { device: tel[0].id, channel: 'stabil' }).mobil || null;
    if (ny) { hjalpByggen_(ny); enheterSpara_(ny); }
    logJob_('mobil', 'OK', 'Stabil som förval för ' + modell);
    return ny;
  } catch (x) { logJob_('mobil', 'FEL', 'Stabil som förval: ' + x.message); return null; }   // godkännandet gäller ändå
}

function mobilSvaraNy_(session, gor, params) {
  var ref = String(params.ref || '');
  if (!/^[0-9a-f]{16}$/.test(ref)) throw httpError_(400, 'Okänd anmälan');
  var rad = parAndra_(function (l) {
    var r = l.filter(function (x) { return x.hash.slice(0, 16) === ref; })[0];
    if (!r) throw httpError_(404, 'Anmälan finns inte kvar');
    if (gor === 'godkann' && r.status === 'nekad') throw httpError_(400, 'Anmälan är redan nekad');
    if (gor === 'godkann' && r.typ !== 'ronny' && !(r.bygge >= PAR_BYGGE_)) throw httpError_(400, 'Enheten behöver bygge ' + PAR_BYGGE_ + ' eller nyare');
    if (gor === 'neka') r.status = 'nekad';
    else if (r.typ === 'ronny') { r.status = 'godkand'; r.ok = Date.now(); }
    return r;
  });
  var ronny = rad.typ === 'ronny';
  if (gor === 'godkann' && !ronny) {
    // Enheten läggs upp med sina egna nycklar och sitt urval innan anmälan räknas som godkänd. En för gammal backend svarar med fel här.
    var delar = mobilDelar_(params.delar) || [], nyckel = nyLasnyckel_();
    var svar = mobilHook_('mobilNy', { device: rad.id, modell: rad.modell, name: String(params.name || '').trim().slice(0, 60), delar: delar, hubKey: nyckel });
    feedEnheterAndra_(function (alla) { alla[rad.id] = { h: sha256Hex_(nyckel), d: delar, n: MOBIL_NYA_.length }; });
    parAndra_(function (l) { l.forEach(function (x) { if (x.hash === rad.hash) x.status = 'godkand'; }); });
  }
  logJob_('mobil', 'OK', (gor === 'godkann' ? 'Ny enhet godkänd: ' : 'Ny enhet nekad: ') + (ronny ? 'Ronnys Hub på ' : '') + rad.modell + ' ' + parKod_(rad.hash) + ' (' + session.user + ')');
  var out = { configured: true, nya: parVy_() };
  if (gor === 'godkann' && !ronny) {
    var mobil = svar.mobil && mobilOvrigStabil_(rad.modell, svar.mobil.phones) || svar.mobil;
    out.mobil = mobil ? saviddenMarkera_(mobil) : mobil;
  }
  return out;
}
