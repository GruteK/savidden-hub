/**
 * Fjärrhjälp (Niklas 2026-12-26): appen i hjalpapp/ på Ronnys platta (och senare våra enheter) hämtar uppdrag härifrån, kör dem via plattans egen ADB
 * och skickar svaret tillbaka. Bara ägaren. Webbdelen är web/hjalp.js.
 *
 * Hubben är bara en brevlåda. Varje uppdrag signeras i ägarens webbläsare med en nyckel som ligger här krypterad med ägarens
 * lösenfras, och appen kontrollerar signaturen. Den som bara kommer åt hubben kan alltså inte styra en enhet. Text som ska
 * skrivas på enheten (t.ex. ett lösenord) är dessutom krypterad med enhetens egen nyckel.
 *
 * Script Properties: HJALP_NYCKEL (krypterad signeringsnyckel), HJALP_ENHETER, HJALP_KO (uppdrag som väntar).
 * Svar och skärmbilder ligger bara i cachen: bilder i 15 minuter, text i en timme. De skrivs aldrig till loggen eller Drive.
 */
var HJALP_MAX_ = 8;
var HJALP_BIT_ = 90000;

function hjalpLas_(nyckel, dflt) { try { return JSON.parse(prop_(nyckel) || '') || dflt; } catch (e) { return dflt; } }
function hjalpAndra_(nyckel, dflt, fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var v = hjalpLas_(nyckel, dflt), ut = fn(v), text = JSON.stringify(v);
    if (text.length > 8900) throw httpError_(400, 'För mycket väntar redan, prova igen när enheten hämtat det');
    PropertiesService.getScriptProperties().setProperty(nyckel, text);
    return ut;
  } finally { lock.releaseLock(); }
}
/** Flera av fjärrhjälpens värden i ett enda anrop till Script Properties. */
function hjalpLasAlla_() {
  var alla = PropertiesService.getScriptProperties().getProperties();
  var las = function (nyckel, dflt) { try { return JSON.parse(alla[nyckel] || '') || dflt; } catch (e) { return dflt; } };
  las.alla = alla;   // texterna, till fbVag_ och fbPush_
  return las;
}
function hjalpText_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, n); }

/** Hälsokollens sparade läge och vad den har rättat, ur appens fråga. null när den är av. */
function hjalpHalsa_(h) {
  if (!h || typeof h !== 'object') return null;
  return { mal: hjalpText_(h.mal, 200), tid: Number(h.tid) || 0, logg: (Array.isArray(h.logg) ? h.logg : []).slice(0, 5).map(function (r) { return { t: Number(r && r.t) || 0, vad: hjalpText_(r && r.vad, 240) }; }) };
}

/** Versionerna av våra egna appar, sparade så att hubben kan visa de senast kända när enheten har varit tyst i över sex timmar (Niklas 2026-12-29). */
function hjalpKand_(appar) {
  var ut = {};
  [HJALP_APP_, HJALP_GK_, SAVIDDEN_APP_, HJALP_INLAGDA_.telefon.paket].forEach(function (a) { var v = Number((appar || {})[a]) || 0; if (v > 0) ut[a] = v; });
  return ut;
}

/** Appens fråga. En okänd enhet får bara vänta tills ägaren godkänt den. */
function fjarrhjalp_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig enhet');
  var hash = sha256Hex_(hemlig), id = hash.slice(0, 16), cache = CacheService.getScriptCache(), nu = Date.now();
  var e = hjalpLas_('HJALP_ENHETER', {})[id];
  var kand = hjalpKand_(req.appar);
  if (!e || e.h !== hash || nu - (e.sedd || 0) > 3600000 || JSON.stringify(e.kand || {}) !== JSON.stringify(kand)) {
    if (!e) feedRateLimit_('hjalpny', 120);
    var rsa = String(req.rsa || '');
    if (!/^[A-Za-z0-9+\/=]{300,500}$/.test(rsa)) throw httpError_(400, 'Ogiltig enhet');
    e = hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      Object.keys(alla).forEach(function (k) { if (alla[k].status === 'vantar' && nu - alla[k].sedd > 24 * 3600000) delete alla[k]; });
      if (!alla[id]) {
        if (Object.keys(alla).length >= HJALP_MAX_) throw httpError_(429, 'För många enheter');
        alla[id] = { h: hash, status: 'vantar', rsa: rsa, modell: hjalpText_(req.modell, 60) };
      }
      alla[id].sedd = nu;
      var rh = Number((req.appar || {})[HJALP_RONNY_]) || 0;   // så att Ronnys Hub står kvar bland enheterna när plattan har varit tyst i över sex timmar
      if (rh) alla[id].rh = rh; else delete alla[id].rh;
      alla[id].kand = kand;
      return alla[id];
    });
  }
  feedRateLimit_('hjalp:' + id, 1500);
  // Allt appens fråga läser ur cachen, i ett anrop i stället för upp till nio
  return medForhamtat_(['hj:a:', 'hj:fb:', 'hj:v:', 'hj:pr:', 'hj:u:', 'sv:p:', 'sv:nu:', 'te:p:', 'te:nu:', 'hj:i:'].map(function (k) { return k + id; }).concat('hj:ny', 'hj:gv', 'sv:ny', 'te:ny'), function () {
    return hjalpSvara_(req, id, e, cache, nu);
  });
}

function hjalpSvara_(req, id, e, cache, nu) {
  var ok = e.status === 'godkand', appar = {};
  Object.keys(req.appar || {}).slice(0, 8).forEach(function (a) { if (/^[\w.]{3,80}$/.test(a)) appar[a] = Number(req.appar[a]) || 0; });
  // Hur snart appen ska fråga igen: under hjälpen, när skärmen är tänd (från 1.8) och i vila
  var nasta = !ok ? 20 : e.av ? 900 : cacheText_('hj:a:' + id) ? 4 : req.skarm === true ? 60 : 180;
  if (ok && !e.av && e.grupp === 'ronny' && e.kanal === 'beta') nasta = Math.min(nasta, req.skarm === true ? 20 : 60);   // någon sitter vid plattan och väntar på nästa version
  if (ok && !e.av && !req.wifi) nasta = nasta === 4 ? 15 : 600;   // över mobilnät: Ronnys platta har lite data (Niklas 2026-12-27)
  cache.put('hj:s:' + id, JSON.stringify({ tid: nu, nasta: nasta, android: hjalpText_(req.android, 10), batteri: Number(req.batteri), laddar: !!req.laddar, wifi: !!req.wifi,
    behorig: !!req.behorig, remsa: !!req.remsa, batteriUndantag: req.batteriUndantag !== false,
    sovNat: req.sovNat === 1,   // OnePlus viloläge stänger av nätet, från 1.13
    adb: req.adb === true, styr: req.styr === 'hjalp' || req.styr === 'dator' ? req.styr : '',   // från 1.9
    prov: hjalpText_(req.prov, 120),   // provknappen för ringarna, från 1.18: "nummer:pa", "nummer:klar" eller ett fel
    ring: hjalpText_(req.ring, 60), medd: hjalpText_(req.medd, 60), halsa: hjalpHalsa_(req.halsa),   // signalen, meddelandet på skärmen och hälsokollen, från 1.19
    fb: Number(req.fb) || 0,   // 2 = lyssnar på Firebase, från 1.22
    autoFel: hjalpText_(req.autoFel, 200),   // appens egen uppdatering, från 1.15
    adbFel: hjalpText_(req.adbFel, 200), adbKollad: Number(req.adbKollad) || 0, appar: appar }), 21600);
  if (!ok) return { status: e.status, nasta: nasta };
  if (req.svar) hjalpTaSvar_(id, req.svar, cache);
  if (req.rapport) rapportTaLogg_(id, req.rapport);
  if (req.applista && ok && !e.av) apparTa_(id, req.applista);
  if (req.andra && !e.av) apparTaAndra_(id, req.andra);   // från 1.10
  var las = hjalpLasAlla_(), ut = { status: 'godkand', publik: las('HJALP_NYCKEL', {}).publik || '', nasta: nasta };   // efter det som sparats ovan
  if (e.av) return ut;   // avstängd i hubben: inga uppdrag, och enheten frågar bara en gång i kvarten
  fbEnhet_(id, e, req, ut, !!cacheText_('hj:a:' + id), las.alla);   // snabbvägen (Firebase.js)
  var appar = las('APPAR_LAGE', {}), jobb = las('HJALP_KO', []).filter(function (j) { return j.id === id && j.t > nu; })[0];
  var be = rapportBe_(id, las('RAPPORT_LAGE', {}));
  if (be) ut.rapport = be;   // Ronny har rapporterat ett fel (Felrapport.js)
  ut.applista = apparHar_(id, appar);   // appen svarar med listan om den har ändrats (Ronnyappar.js)
  ut.andra = apparHarAndra_(id, appar);
  if (e.grupp === 'ronny') ut.halsa = true;   // hälsokollen gäller bara Ronnys platta, och bara om ett läge är sparat med ett signerat uppdrag
  var adb = cacheText_('hj:v:' + id);   // ADB-knappen i Mobilkontroll: väck launchern (från 1.12) eller stäng av direkt (från 1.17)
  if (adb) { ut[adb === 'av' ? 'stang' : 'vack'] = true; cache.remove('hj:v:' + id); }
  var prov = cacheText_('hj:pr:' + id);
  if (prov) { ut.prov = Number(prov); cache.remove('hj:pr:' + id); }
  var wol = datorWol_(e, req, las, nu);   // väck byggdatorn, bara när Niklas har tryckt (Dator.js), från 1.25
  if (wol) { ut.wol = wol; ut.nasta = Math.min(ut.nasta, 15); }
  var ny = hjalpNy_(e, req, Number((req.appar || {})[HJALP_APP_]) || 0, las, nu);
  // Aldrig medan någon hjälper till. Att enheten bara är öppnad i Fjärrhjälp (hj:a) räknas inte: då dröjde b314 i tio minuter (Niklas 2026-12-27).
  var hjalps = cacheText_('hj:u:' + id) || req.styr === 'hjalp' || req.styr === 'dator';
  if (ny && !jobb && req.wifi && !hjalps) ut.ny = ny;
  if (req.om) appomSvar_(id, req.om, las, nu);
  if (!jobb && !ut.ny) { var om = appomUt_(id, e, req, las, nu); if (om) { ut.om = om; return ut; } }   // avinstallera eller installera om en app: ägaren har tryckt själv, inget annat samtidigt
  if (!jobb && !ut.ny) { var tv = hjalpTvinga_(id, e, req, nu); if (tv) ut.launcher = tv; }   // Installera nu, även mitt i en hjälp: ägaren har tryckt själv
  if (!jobb && !ut.ny && !ut.launcher && !hjalps) { var gk = hjalpLauncher_(id, e, req, las, nu); if (gk) ut.launcher = gk; }
  if (!jobb && !ut.ny) { var rh = hjalpRonny_(id, e, req, las, nu); if (rh && (rh.direkt || !hjalps)) ut.ronnyhub = rh; }
  if (!jobb && !ut.ny && !ut.launcher && !hjalps) { var sv = hjalpSavidden_(id, e, req, las); if (sv) ut.savidden = sv; }   // hubbens egen app (Savidden.js)
  if (!jobb && !ut.ny && !ut.launcher && !ut.savidden && !hjalps) { var te = hjalpSavidden_(id, e, req, las, 'telefon'); if (te) ut.telefon = te; }   // telefonappen Samtal
  if (jobb) { ut.p = jobb.p; ut.s = jobb.s; cache.put('hj:h:' + id + ':' + jobb.n, '1', 3600); }
  return ut;
}

/**
 * Appen håller sig själv uppdaterad från 1.15 (Niklas 2026-12-27). Våra enheter får en ny version direkt. Ronnys platta får den först när
 * den har gått ett dygn på någon av våra och ADB fungerat därefter: en trasig version där går inte att rätta på håll.
 * HJALP_PROV: kod, tid = när den först sågs hos oss, frisk = när den senast fungerade.
 */
var HJALP_APP_ = 'se.grutek.hjalp', HJALP_SIDA_ = 'https://grutek.github.io/savidden-hub/hjalp/', HJALP_DYGN_ = 24 * 3600000;

function hjalpVersion_() {
  var cache = CacheService.getScriptCache(), text = cacheText_('hj:ny');
  if (text === null) {
    text = '';
    try {
      var r = UrlFetchApp.fetch(HJALP_SIDA_ + 'version.json', { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) text = r.getContentText();
    } catch (x) { /* nytt försök om tio minuter */ }
    cache.put('hj:ny', text, 600);
    delaText_('hj:ny', text);
  }
  try { var v = JSON.parse(text); return v.kod > 0 && /^[0-9a-f]{64}$/.test(v.sha256) ? { kod: Number(v.kod), sha256: v.sha256 } : null; } catch (x) { return null; }
}

function hjalpNy_(e, req, har, las, nu) {
  if (har < 15) return null;
  var v = hjalpVersion_(), prov = las('HJALP_PROV', {});
  if (!v) return null;
  if (e.grupp === 'vara' && har === v.kod) {
    var forsta = prov.kod !== v.kod, frisk = !forsta && req.behorig === true && !req.adbFel && Number(req.adbKollad) > prov.tid;
    if (forsta || frisk && nu - (prov.frisk || 0) > HJALP_DYGN_ / 8) hjalpAndra_('HJALP_PROV', {}, function (p) {
      if (p.kod !== v.kod) { p.kod = v.kod; p.tid = nu; p.frisk = 0; } else if (frisk) p.frisk = nu;
    });
  }
  if (har >= v.kod) return null;
  return e.grupp === 'vara' || e.kanal === 'beta' || prov.kod === v.kod && (prov.frisk || 0) - prov.tid >= HJALP_DYGN_ ? v : null;
}

/**
 * GK Launchers senaste stabila bygge läggs in en gång i veckan (Niklas 2026-12-27): fredag från klockan 20, när Niklas är hemma och kan
 * hjälpa till, med skärmen släckt och wifi. Går det inte då prövas igen lördag och söndag, klockan 9 till 20, aldrig på en vardag. Högst sex försök.
 * En enhet med ett nyare bygge lämnas i fred. Spärren i Mobilkontroll gäller. HJALP_VECKA: { enhet: { v: veckan, n: försök, k: klar } }.
 * En enhet på Beta får i stället varje nytt bygge så fort skärmen är släckt, högst tre försök per bygge. HJALP_BETA: { enhet: { k: bygge, n: försök } }.
 * Övriga enheter (Niklas 2026-12-27: någon annans telefon) får aldrig betor, bara det stabila bygget, och Fjärrhjälp när versionen gått ett dygn hos oss.
 * Beta är förvalt, som i launchern. Appen är en och samma för alla konton på enheten, så ägarens konto bestämmer.
 * Knappen Skicka ut nu i Mobilkontroll skickar ut det stabila bygget direkt: så fort skärmen är släckt, i ett dygn. HJALP_NU: { k: bygge, t: gäller till, d: { enhet: försök } }.
 * Prioriterad Beta: med ADB på kommer bygget direkt, även med skärmen tänd (Niklas 2027-01-01, prioDirekt_ i Savidden.js). Spärren och tre försök gäller.
 * Att bara göra ett bygge stabilt skickar aldrig ut det direkt (Niklas 2026-12-27). Görs det under helgen, när utskicket redan pågår, väntar
 * det till nästa fredag. HJALP_STABIL: { k: bygge, t: när det gjordes stabilt }.
 */
var HJALP_GK_ = 'se.grutek.launcher', HJALP_RONNY_ = 'se.ronnyhub.launcher';

function hjalpHelg_(nu) {
  var d = new Date(nu), dag = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u')), tim = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H'));
  return dag === 5 ? tim >= 20 && tim < 23 : dag > 5 && tim >= 9 && tim < 20;
}
function hjalpVecka_(nu) { return Math.floor((nu / HJALP_DYGN_ + 3) / 7); }   // 1970-01-01 var en torsdag, så talet byts natten till måndag
/** Gjordes bygget stabilt efter att veckans utskick började? */
function hjalpNyss_(s, mal, vecka) {
  if (s.k !== mal || hjalpVecka_(s.t) !== vecka) return false;
  var d = new Date(s.t), dag = Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u'));
  return dag > 5 || dag === 5 && Number(Utilities.formatDate(d, 'Europe/Stockholm', 'H')) >= 20;
}
function hjalpVeckaKlar_(id, vecka, klar) {
  hjalpAndra_('HJALP_VECKA', {}, function (v) {
    var r = v[id] && v[id].v === vecka ? v[id] : { v: vecka, n: 0 };
    if (klar) r.k = 1; else r.n++;
    v[id] = r;
  });
}

/** Ronnys Hub ur GitHubs releaser: { stabil, beta }. En förhandsversion (prerelease) är beta. */
function ronnyVersioner_(farsk) {
  var cache = CacheService.getScriptCache(), v = null;
  try { v = JSON.parse(cache.get('hj:rv') || 'null'); } catch (x) { /* läses om */ }
  if (v && Date.now() - v.tid < (farsk ? 120000 : 1800000)) return v;   // GitHub tillåter 60 frågor i timmen
  var lista;
  try { lista = ghGet_('/repos/GruteK/Ronnyhub/releases?per_page=15'); } catch (x) { if (v) return v; throw x; }
  var hittade = lista.map(function (r) {
    var m = /^launcher-1\.0\.(\d+)$/.exec(r.tag_name), a = (r.assets || []).filter(function (x) { return x.name === 'RonnysLauncher.apk'; })[0], s = a && /^sha256:([0-9a-f]{64})$/.exec(a.digest || '');
    return m && s && !r.draft ? { kod: Number(m[1]), url: a.browser_download_url, sha256: s[1], pre: !!r.prerelease } : null;
  }).filter(Boolean).sort(function (a, b) { return b.kod - a.kod; });
  v = { tid: Date.now(), stabil: hittade.filter(function (r) { return !r.pre; })[0] || null, beta: hittade[0] || null };
  cache.put('hj:rv', JSON.stringify(v), 21600);
  return v;
}

/**
 * Ronnys Hub på Ronnys platta, från app 1.16. Kanalen väljs bara här i hubben, av ägaren (Niklas 2026-12-27). Stabil: som launchern, fredag kväll.
 * Beta: för den som sitter vid plattan och felsöker. Varje ny version läggs in direkt, även med skärmen tänd, högst tre försök per version.
 */
function hjalpRonny_(id, e, req, las, nu) {
  var har = Number((req.appar || {})[HJALP_RONNY_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0, beta = e.kanal === 'beta';
  if (e.grupp !== 'ronny' || !har || app < 16 || !req.wifi || !req.behorig) return null;
  var vecka = hjalpVecka_(nu), rad = las('HJALP_VECKA', {})[id] || {}, cache = CacheService.getScriptCache();
  if (!beta && (req.skarm !== false || !(req.laddar || Number(req.batteri) >= 30) || !hjalpHelg_(nu) || rad.v === vecka && (rad.k || rad.n >= 6) || cache.get('hj:gk:' + id))) return null;
  try {
    if (!beta) cache.put('hj:gk:' + id, '1', 7200);
    var alla = ronnyVersioner_(beta), mal = beta ? alla.beta : alla.stabil;
    if (!mal) return null;
    if (har >= mal.kod) { if (!beta) hjalpVeckaKlar_(id, vecka, true); return null; }
    if (beta) {
      var n = Number(cache.get('hj:rn:' + id + ':' + mal.kod)) || 0;
      if (n >= 3 || cache.get('hj:rp:' + id)) return null;
      cache.put('hj:rn:' + id + ':' + mal.kod, String(n + 1), 21600);
      cache.put('hj:rp:' + id, '1', 90);
    } else hjalpVeckaKlar_(id, vecka, false);
    logJob_('fjärrhjälp', 'OK', 'Ronnys Hub 1.0.' + mal.kod + (beta ? ' beta' : ' stabil') + ' till ' + id);
    return { kod: mal.kod, url: mal.url, sha256: mal.sha256, direkt: beta };
  } catch (x) {
    if (!cache.get('hj:rf')) { cache.put('hj:rf', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'Ronnys Hub: ' + x.message); }
    return null;
  }
}

/** Det som behövs ur Mobilkontroll för att välja bygge. Delas av enheterna i fem minuter, så att launcherns backend inte frågas jämt. */
function hjalpByggen_(m) {
  var cache = CacheService.getScriptCache();
  if (!m) {
    try { var sparat = JSON.parse(cacheText_('hj:gv') || 'null'); if (sparat) return sparat; } catch (x) { /* läses om */ }
    m = mobilHook_('mobil').mobil;
  }
  var v = {
    ny: (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0), tak: (m.policy || {}).maxVersionCode || 0,
    enheter: (m.phones || []).filter(function (p) { return !p.sekundar; }).map(function (p) { return { id: p.id, namn: p.name || '', m: String(p.model || '').trim().toLowerCase(), beta: p.channel !== 'stabil', tak: p.update ? p.update.maxVersionCode || 0 : null }; })
  };
  cache.put('hj:gv', JSON.stringify(v), 300);
  delaText_('hj:gv', JSON.stringify(v));
  return v;
}

/**
 * Var enheten hämtar ett bygge av GK Launcher: GitHub, eller Drive via launcherns backend när GitHub strular (Niklas 2026-12-30).
 * Drive kräver Fjärrhjälp 1.24, som kan läsa filen därifrån. app = versionen av Fjärrhjälp på enheten.
 */
var HJALP_DRIVE_ = 24;
function launcherApk_(kod, app) {
  var a = mobilHook_('mobilApk', { versionCode: kod, drive: Number(app) >= HJALP_DRIVE_ }).apk;
  if (a && a.biljett) a = { versionCode: a.versionCode, url: prop_('LAUNCHER_ADMIN_URL') + '?action=apkBiljett&biljett=' + a.biljett, sha256: a.sha256 };
  return a;
}

/** null = enheten står inte på Beta, annars bygget den ska ha nu eller false. */
function hjalpBeta_(id, e, har, las, app) {
  var cache = CacheService.getScriptCache(), v = hjalpByggen_(), modell = String(e.modell || '').trim().toLowerCase();
  var lika = v.enheter.filter(function (p) { return p.m === modell; });
  if (!lika.length || !lika.every(function (p) { return p.beta; })) return null;
  if (!v.ny || har >= v.ny || lika.some(function (p) { var tak = p.tak === null ? v.tak : p.tak; return tak && v.ny > tak; })) return false;
  var rad = las('HJALP_BETA', {})[id] || {};
  if (rad.k === v.ny && rad.n >= 3 || cache.get('hj:gb:' + id)) return false;
  cache.put('hj:gb:' + id, '1', 600);
  hjalpAndra_('HJALP_BETA', {}, function (b) { b[id] = { k: v.ny, n: rad.k === v.ny ? rad.n + 1 : 1 }; });
  var lank = launcherApk_(v.ny, app);
  if (!lank) return false;
  logJob_('fjärrhjälp', 'OK', 'launcher beta b' + v.ny + ' till ' + id);
  return { kod: v.ny, url: lank.url, sha256: lank.sha256 };
}

/**
 * Knappen Installera nu i kortet Enheter (Niklas 2026-12-31): enhetens nästa bygge läggs in nästa gång den frågar, även med skärmen tänd, oavsett dag
 * och batteri. Ägarens konto bestämmer kanalen och spärren gäller. Trycket gäller i en kvart och skickas ut en gång.
 * hj:i:<id> = { k: bygge, t: trycket, ut: när enheten fick det }. Fjärrhjälp lyder "direkt" från 1.16.
 */
var HJALP_TVINGA_ = 16, HJALP_TVINGA_MS_ = 900000;

function hjalpTvingaNu_(device) {
  var m = mobilHook_('mobil').mobil, p = (m.phones || []).filter(function (x) { return x.id === device; })[0], enheter = hjalpLas_('HJALP_ENHETER', {});
  if (!p) throw httpError_(404, 'Enheten finns inte kvar');
  if (p.sekundar) throw httpError_(400, 'Installera från ägarens konto på enheten');
  var modell = String(p.model || '').trim().toLowerCase(), ids = Object.keys(enheter).filter(function (id) {
    var e = enheter[id];
    return modell && e.status === 'godkand' && !e.av && (e.grupp === 'vara' || e.grupp === 'ovriga') && String(e.modell || '').trim().toLowerCase() === modell;
  });
  if (!ids.length) throw httpError_(400, 'Fjärrhjälp är inte igång på enheten');
  if (ids.length > 1) throw httpError_(400, 'Flera enheter av samma modell har Fjärrhjälp');
  var kod = p.channel === 'stabil' ? Number(m.stable) || 0 : (m.versions || []).reduce(function (s, b) { return Math.max(s, Number(b.versionCode) || 0); }, 0);
  var tak = (p.update || m.policy || {}).maxVersionCode;
  if (!kod || kod <= (Number(p.versionCode) || 0)) throw httpError_(400, 'Det finns inget nyare bygge till enheten');
  if (tak && kod > tak) throw httpError_(400, 'Enheten är låst till högst b' + tak);
  CacheService.getScriptCache().put('hj:i:' + ids[0], JSON.stringify({ k: kod, t: Date.now() }), HJALP_TVINGA_MS_ / 1000);
  fbVack_(ids[0], true);
  return { mobil: m, kod: kod };
}

function hjalpTvinga_(id, e, req, nu) {
  var text = cacheText_('hj:i:' + id), v = text && JSON.parse(text), har = Number((req.appar || {})[HJALP_GK_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0;
  if (!v || v.ut || !har || har >= v.k || app < HJALP_TVINGA_ || e.grupp === 'ronny' || !req.wifi || !req.behorig) return null;
  try {
    var lank = launcherApk_(v.k, app);
    if (!lank) return null;
    v.ut = nu;
    CacheService.getScriptCache().put('hj:i:' + id, JSON.stringify(v), HJALP_TVINGA_MS_ / 1000);
    logJob_('fjärrhjälp', 'OK', 'launcher b' + v.k + ' tvingad till ' + id);
    return { kod: v.k, url: lank.url, sha256: lank.sha256, direkt: true };
  } catch (x) { logJob_('fjärrhjälp', 'FEL', 'tvingad launcher: ' + x.message); return null; }   // trycket ligger kvar till nästa fråga
}

function hjalpLauncher_(id, e, req, las, nu) {
  if (cacheText_('hj:i:' + id)) return null;   // Installera nu är på väg, samma bygge ska inte skickas två gånger
  var har = Number((req.appar || {})[HJALP_GK_]) || 0, app = Number((req.appar || {})[HJALP_APP_]) || 0;
  if (!har || app < 15 || e.grupp !== 'vara' && e.grupp !== 'ovriga' || !req.wifi || !req.behorig) return null;
  var slackt = req.skarm === false && (req.laddar || Number(req.batteri) >= 30), adb = !slackt && prioDirekt_(e, req, las);   // Prioriterad Beta: direkt, även med skärmen tänd
  if (!slackt && !adb) return null;
  if (adb) try {
    var cache = CacheService.getScriptCache();
    if (!cache.get('hj:gn')) { cache.put('hj:gn', '1', 120); hjalpByggen_(mobilHook_('mobil').mobil); }   // någon väntar på bygget: listan får vara högst två minuter gammal
    var bygge = hjalpBeta_(id, e, har, las, app); if (bygge) bygge.direkt = true; return bygge || null; } catch (x) { return null; }   // på Stabil gäller fredagen och Skicka ut nu som vanligt
  var ut = las('HJALP_NU', {}), direkt = ut.k > har && ut.t > nu && !((ut.d || {})[id] >= 3);
  if (!direkt) {
    if (e.grupp === 'vara') try { var beta = hjalpBeta_(id, e, har, las, app); if (beta !== null) return beta || null; } catch (x) {
      if (!CacheService.getScriptCache().get('hj:gf')) { CacheService.getScriptCache().put('hj:gf', '1', 3600); logJob_('fjärrhjälp', 'FEL', 'launcher beta: ' + x.message); }
      return null;
    }
    if (!hjalpHelg_(nu)) return null;
  }
  var vecka = hjalpVecka_(nu), rad = las('HJALP_VECKA', {})[id] || {}, cache = CacheService.getScriptCache();
  var sparr = (direkt ? 'hj:gd:' + ut.k + ':' : 'hj:gk:') + id;
  if (!direkt && rad.v === vecka && (rad.k || rad.n >= 6) || cache.get(sparr)) return null;
  cache.put(sparr, '1', direkt ? 600 : 7200);   // launcherns backend ska inte frågas var tredje minut
  try {
    var m = mobilHook_('mobil').mobil, modell = String(e.modell || '').trim().toLowerCase(), mal = Number(m.stable) || 0;
    if (!mal || direkt && mal !== ut.k) return null;
    if (!direkt && hjalpNyss_(las('HJALP_STABIL', {}), mal, vecka)) { hjalpVeckaKlar_(id, vecka, true); return null; }
    var lika = m.phones.filter(function (p) { return !p.sekundar && String(p.model || '').trim().toLowerCase() === modell; });
    var last = har < mal && (lika.length ? lika : [{}]).some(function (p) { var tak = (p.update || m.policy || {}).maxVersionCode; return tak && mal > tak; });
    var lank = har < mal && !last ? launcherApk_(mal, app) : null;
    if (direkt) hjalpAndra_('HJALP_NU', {}, function (v) { if (v.k === mal) v.d[id] = lank ? (v.d[id] || 0) + 1 : 3; });
    else hjalpVeckaKlar_(id, vecka, !lank);
    if (!lank) return null;
    logJob_('fjärrhjälp', 'OK', (direkt ? 'launcher direkt b' : 'veckans launcher b') + mal + ' till ' + id);
    return { kod: mal, url: lank.url, sha256: lank.sha256 };
  } catch (x) { logJob_('fjärrhjälp', 'FEL', 'veckans launcher: ' + x.message); return null; }
}

function hjalpTaSvar_(id, svar, cache) {
  var n = Number(svar.n);
  var fanns = hjalpAndra_('HJALP_KO', [], function (ko) {
    for (var i = ko.length - 1, hit = false; i >= 0; i--) {
      if (ko[i].id === id && ko[i].n === n) { ko.splice(i, 1); hit = true; } else if (ko[i].t < Date.now()) ko.splice(i, 1);
    }
    return hit;
  });
  // Före kontrollen: ett avbrutet uppdrag kan enheten redan ha hämtat och utfört
  if (cache.get('hj:b:' + id + ':' + n)) try { borttagSvar_(id, n, svar); } catch (x) { logJob_('fjärrhjälp', 'FEL', 'loggen över borttagna appar: ' + x.message); }
  if (!fanns && !cache.get('hj:f:' + id + ':' + n)) return;   // hj:f = kom via Firebase, men svaret fick ta vägen hit. En uppdatering av hjälpappen tas bort ur kön först när den nya versionen svarar
  var bild = /^[A-Za-z0-9+\/=]*$/.test(String(svar.bild || '')) ? String(svar.bild || '') : '', text = String(svar.text || ''), sek = bild ? 900 : 3600, bitar = {};
  var hel = JSON.stringify({ n: n, ok: svar.ok === true, text: text, bild: bild, b: Number(svar.b) || 0, h: Number(svar.h) || 0, tid: Date.now() });
  // Cachen räknar byte och å, ä, ö är två: spara som ren ASCII
  hel = hel.replace(/[\u0080-\uffff]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); });
  var antal = Math.ceil(hel.length / HJALP_BIT_);
  for (var i = 0; i < antal; i++) bitar['hj:r:' + id + ':' + n + ':' + i] = hel.substr(i * HJALP_BIT_, HJALP_BIT_);
  cache.putAll(bitar, sek);
  cache.put('hj:r:' + id + ':' + n, String(antal), sek);
}

function hjalpSvar_(id, n) {
  var cache = CacheService.getScriptCache(), bas = 'hj:r:' + id + ':' + n, antal = Number(cache.get(bas));
  if (!antal) return null;
  var nycklar = [];
  for (var i = 0; i < antal; i++) nycklar.push(bas + ':' + i);
  var bitar = cache.getAll(nycklar), hel = '';
  for (i = 0; i < antal; i++) { if (!bitar[nycklar[i]]) return null; hel += bitar[nycklar[i]]; }
  return JSON.parse(hel);
}

function hjalpVy_() {
  var las = hjalpLasAlla_(), alla = las('HJALP_ENHETER', {}), ko = las('HJALP_KO', []), appar = las('APPAR_LAGE', {}), om = las('APP_OM', {}), nu = Date.now(), nycklar = [];
  Object.keys(alla).forEach(function (id) { nycklar.push('hj:s:' + id, 'hj:y:' + id, 'hj:i:' + id); });
  var cachat = nycklar.length ? CacheService.getScriptCache().getAll(nycklar) : {};
  return {
    vag: fbVag_(las.alla), nyckel: las('HJALP_NYCKEL', null), nya: las('RAPPORT_LAGE', {}).nya || 0,
    enheter: Object.keys(alla).map(function (id) {
      var e = alla[id], s = null;
      try { s = JSON.parse(cachat['hj:s:' + id] || 'null'); } catch (x) { /* visas som okänt */ }
      var inst = null;
      try { inst = JSON.parse(cachat['hj:i:' + id] || 'null'); } catch (x) { /* inget på väg */ }
      return { id: id, inst: inst, om: om[id] || null, kod: parKod_(e.h), namn: e.namn || '', grupp: e.grupp || '', kanal: e.kanal || 'stabil', normal: e.normal || null, modell: e.modell, status: e.status, av: !!e.av, rsa: e.rsa, sedd: s ? s.tid : e.sedd, rh: e.rh || 0, kand: e.kand || {}, lage: s, styr: cachat['hj:y:' + id] ? 'hjalp' : s && nu - s.tid < (s.nasta || 180) * 1000 + 180000 ? s.styr || '' : '',
        ko: ko.filter(function (j) { return j.id === id && j.t > nu; }).map(function (j) { return { n: j.n, typ: j.typ, t: j.t }; }),
        applista: Object.keys(appar).filter(function (k) { return k.split('.')[0] === id; }).sort().map(function (k) { return appar[k].d; }).join() };
    })
  };
}

/** Någon hjälper till på enheten: den frågar tätare, uppdateringar väntar, och skärmen räknas som styrd. */
function hjalpPagar_(id, typ) {
  var cache = CacheService.getScriptCache();
  cache.put('hj:a:' + id, '1', 600);
  cache.put('hj:u:' + id, '1', typ === 'slut' ? 30 : 300);   // så länge väntar uppdateringarna
  // Skärmen styrs i fem minuter efter senaste uppdraget (REMSA_KVAR i appen)
  if (/^(skarm|tryck|svep|knapp|text|play)$/.test(typ)) cache.put('hj:y:' + id, '1', 300);
  else if (typ === 'slut') cache.remove('hj:y:' + id);
}

/** Webbens anrop. */
function apiHjalp_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), id = String(params.id || ''), logg = function (t) { logJob_('fjärrhjälp', 'OK', t + ' (' + session.user + ')'); };
  if (gor === 'svar') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 300);
    CacheService.getScriptCache().put('hj:u:' + id, '1', 60);
    var svar = hjalpSvar_(id, Number(params.n));
    return { svar: svar, hamtad: !!svar || !!CacheService.getScriptCache().get('hj:h:' + id + ':' + Number(params.n)) };
  }
  if (/^rapport/.test(gor)) return apiRapport_(gor, params);
  if (/^appar/.test(gor)) return apiAppar_(gor, id, params);
  if (gor === 'pin') {
    var ron = hjalpLas_('HJALP_ENHETER', {})[id] || {};
    if (ron.status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
    return ronnyPin_(ron.modell, ron.grupp !== 'ronny');   // våra egna plattor provar betan, Ronnys kör live
  }
  if (gor === 'kopior') return { kopior: ronnyKopior_() };
  if (gor === 'kopiera') { ronnyKopia_('hand'); logg('säkerhetskopia av Ronnys data'); return { kopior: ronnyKopior_() }; }
  if (gor === 'aterstall') { var t = ronnyAterstall_(String(params.kopia || '')); logg('återställde Ronnys data: ' + t); return { text: t, kopior: ronnyKopior_() }; }
  if (gor === 'nyckel') {
    var k = params.nyckel || {}, ny = { publik: String(k.publik || ''), salt: String(k.salt || ''), iv: String(k.iv || ''), data: String(k.data || ''), varv: Number(k.varv) || 0 };
    if (!/^[A-Za-z0-9+\/=]{100,200}$/.test(ny.publik) || !ny.salt || !ny.iv || !/^[A-Za-z0-9+\/=]{100,400}$/.test(ny.data) || ny.varv < 300000) throw httpError_(400, 'Ogiltig nyckel');
    hjalpAndra_('HJALP_NYCKEL', {}, function (v) {
      if (v.publik) throw httpError_(409, 'Det finns redan en nyckel. Enheterna godtar bara den.');
      Object.assign(v, ny);
    });
    logg('skapade signeringsnyckeln');
  } else if (gor === 'godkann' || gor === 'taBort' || gor === 'namn') {
    if (gor === 'godkann' && !hjalpLas_('HJALP_NYCKEL', {}).publik) throw httpError_(400, 'Skapa lösenfrasen först');
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id]) throw httpError_(404, 'Enheten finns inte kvar');
      if (gor === 'taBort') { delete alla[id]; return; }
      alla[id].namn = hjalpText_(params.namn, 40);
      if (gor === 'godkann') { alla[id].status = 'godkand'; alla[id].grupp = params.grupp === 'ronny' || params.grupp === 'ovriga' ? params.grupp : 'vara'; delete alla[id].kanal; if (params.grupp === 'ovriga') delete alla[id].vakta; }
    });
    logg(gor + ' ' + id);
    if (gor === 'godkann' && params.grupp === 'ovriga' && prop_('LAUNCHER_ADMIN_URL')) mobilOvrigStabil_((hjalpLas_('HJALP_ENHETER', {})[id] || {}).modell);
  } else if (gor === 'kanal') {
    var beta = params.kanal === 'beta';
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand' || alla[id].grupp !== 'ronny') throw httpError_(404, 'Kanalen väljs bara här för Ronnys platta');
      if (beta) alla[id].kanal = 'beta'; else delete alla[id].kanal;
    });
    logg((beta ? 'beta' : 'stabil') + ' för ' + id);
  } else if (gor === 'normal') {   // läget som knappen Gör allt normalt igen ställer (Niklas 2026-12-27)
    var nv = params.v || {}, normal = {};
    ['ljud', 'ljudMax', 'ljus', 'ljusMax', 'sjalv', 'text'].forEach(function (f) {
      if (typeof nv[f] !== 'number' || nv[f] !== Math.round(nv[f]) || nv[f] < 0 || nv[f] > 20000) throw httpError_(400, 'Ogiltigt läge');
      normal[f] = nv[f];
    });
    if (normal.ljud > normal.ljudMax || normal.ljus > normal.ljusMax || normal.ljus < 1 || normal.sjalv > 1 || normal.text < 50 || normal.text > 300) throw httpError_(400, 'Ogiltigt läge');
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
      alla[id].normal = normal;
    });
    logg('sparade normalt läge för ' + id);
  } else if (gor === 'prova') {   // ADB på i 30 sekunder, så att ringarna går att se (Niklas 2026-12-27)
    var provas = hjalpLas_('HJALP_ENHETER', {})[id] || {}, nr = Date.now();
    if (provas.status !== 'godkand' || provas.av) throw httpError_(400, 'Fjärrhjälp är inte på för enheten');
    CacheService.getScriptCache().put('hj:pr:' + id, String(nr), 600);
    CacheService.getScriptCache().put('hj:a:' + id, '1', 300);
    CacheService.getScriptCache().put('hj:u:' + id, '1', 120);
    logg('prov av ringarna på ' + id);
    return Object.assign(hjalpVy_(), { prov: nr });
  } else if (gor === 'av') {
    var av = params.av === true;
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) {
      if (!alla[id] || alla[id].status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
      if (av) alla[id].av = true; else delete alla[id].av;
    });
    if (av) hjalpAndra_('HJALP_KO', [], function (ko) { for (var i = ko.length - 1; i >= 0; i--) if (ko[i].id === id) ko.splice(i, 1); });
    logg((av ? 'av för ' : 'på för ') + id);
  } else if (gor === 'skicka') {
    var p = String(params.p || ''), s = String(params.s || ''), o = JSON.parse(p), nu = Date.now();
    if (p.length > 3000 || !/^[A-Za-z0-9+\/=]{80,100}$/.test(s) || o.e !== id || !(o.n > 0) || !(o.t > nu && o.t < nu + 25 * 3600000)) throw httpError_(400, 'Ogiltigt uppdrag');
    var mal = hjalpLas_('HJALP_ENHETER', {})[id] || {};
    if (mal.status !== 'godkand') throw httpError_(400, 'Enheten är inte godkänd');
    if (mal.av) throw httpError_(400, 'Fjärrhjälp är avstängd för enheten');
    if (o.typ === 'taBort') {   // står i loggen innan enheten kan hämta uppdraget (Ronnyappar.js)
      borttagSkickas_(id, mal, o);
      CacheService.getScriptCache().put('hj:b:' + id + ':' + o.n, '1', 21600);
    }
    hjalpAndra_('HJALP_KO', [], function (ko) {
      for (var i = ko.length - 1; i >= 0; i--) if (ko[i].t < nu) ko.splice(i, 1);
      ko.push({ id: id, n: o.n, t: o.t, typ: hjalpText_(o.typ, 12), p: p, s: s });
    });
    hjalpPagar_(id, String(o.typ));
    CacheService.getScriptCache().remove('hj:fb:' + id);   // enheten ska fråga här tätt igen
    fbVack_(id, !!params.reserv);
    if (!params.reserv) logg('uppdrag ' + hjalpText_(o.typ, 12) + ' till ' + id);   // aldrig innehållet
    return { n: o.n };
  } else if (gor === 'skickat') {   // uppdraget gick via Firebase: samma spår här som annars, utan innehållet
    if (!(Number(params.n) > 0) || (hjalpLas_('HJALP_ENHETER', {})[id] || {}).status !== 'godkand') throw httpError_(400, 'Ogiltigt uppdrag');
    CacheService.getScriptCache().put('hj:f:' + id + ':' + Number(params.n), '1', 900);
    CacheService.getScriptCache().put('hj:fb:' + id, '1', 600);
    hjalpPagar_(id, String(params.typ));
    logg('uppdrag ' + hjalpText_(params.typ, 12) + ' till ' + id + ' via Firebase');
    return { n: Number(params.n) };
  } else if (gor === 'snabb') {   // webbläsarens inloggning i databasen
    if (!fbPa_()) return { snabb: null };
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
    fbVack_(id);
    return { snabb: fbTill_('agare', { agare: true }, FB_AGARE_H_) };
  } else if (gor === 'vag') {
    var apps = params.vag === 'apps';
    PropertiesService.getScriptProperties().setProperty('HJALP_VAG', apps ? 'apps' : 'firebase');
    logg('uppdragen går via ' + (apps ? 'Apps Script' : 'Firebase'));
  } else if (gor === 'avbryt') {
    hjalpAndra_('HJALP_KO', [], function (ko) { for (var i = ko.length - 1; i >= 0; i--) if (ko[i].id === id) ko.splice(i, 1); });
  } else if (gor === 'oppna') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
    fbVack_(id);
  } else if (gor !== 'las') throw httpError_(400, 'Okänd åtgärd');
  return hjalpVy_();
}

/* ---------- PIN-koden till inställningarna i Ronnys Hub, för varje enhet som har den (Niklas 2026-12-27) ----------
 * Koden är olika på varje platta och byts varje vecka. Den läses från Ronnys backend (Koppla.gs i Ronnyhub) varje gång och sparas eller loggas aldrig här.
 * Ingen hemlighet delas: hubben skickar med ett engångsvärde, och Ronnys backend frågar hubben ('ronnypin') om det är hubbens innan den svarar.
 * Live först. Betan läser samma kod och används så länge live inte kan svara. */
var RONNY_ADRESSER_ = ['AKfycbyHfTOauQrsrPCYVBgx9ejNmlIY4ga07fIqKV3jp-KSdLHXg1LKmoZSjfxK6b-YxsG3EA', 'AKfycbzq_qi4p9eiEF-8U3xrIOzrVEAeLDp5VS9rTbagiD3iVhKc5FumTj-WYn8VEqkuW_vjYw'];

function ronnyPin_(modell, beta) {
  var cache = CacheService.getScriptCache();
  for (var i = 0; i < RONNY_ADRESSER_.length; i++) {
    var fraga = nyLasnyckel_(), svar = null;
    cache.put('rpin:' + fraga, '1', 60);
    try {
      svar = JSON.parse(UrlFetchApp.fetch('https://script.google.com/macros/s/' + RONNY_ADRESSER_[i] + '/exec', { method: 'post', contentType: 'text/plain', muteHttpExceptions: true,
        payload: JSON.stringify({ action: 'pin', fraga: fraga, modell: modell, beta: beta }) }).getContentText());
    } catch (x) { /* en version utan svaret ger en webbsida: prova nästa */ }
    cache.remove('rpin:' + fraga);
    if (svar && svar.ok === true && svar.data && /^\d{4,8}$/.test(String(svar.data.pin))) return { pin: String(svar.data.pin), test: svar.data.test === true };
  }
  throw httpError_(502, 'Ronnys Hub lämnade ingen PIN-kod');
}
/** Ronnys backend frågar om engångsvärdet är hubbens. Gäller en gång, i högst en minut. */
function feedRonnyPin_(req) {
  var fraga = String(req.fraga || ''), cache = CacheService.getScriptCache();
  if (!/^[0-9a-f]{64}$/.test(fraga) || !cache.get('rpin:' + fraga)) return { ja: false };
  cache.remove('rpin:' + fraga);
  return { ja: true };
}

/* ---------- Säkerhetskopior av Ronnys data ----------
 * Kalkylarket "Ronnys Hub – data" (quiz, meddelanden, bildspel, statistik) kopieras varje natt till ronny-kopior i hubbens
 * mapp. Koden finns redan på GitHub och apparna som releaser. Ronnyhubs Script Properties (användare, launcherns inställningar)
 * går inte att läsa härifrån och ingår inte. */
var RONNY_KOPIOR_DAGAR_ = 14, RONNY_KOPIOR_MANADER_ = 12;

function ronnyKopiaMapp_() { return childFolder_(DriveApp.getFolderById(prop_('DRIVE_FOLDER_ID', true)), 'ronny-kopior'); }

function ronnyKopior_() {
  var it = ronnyKopiaMapp_().getFiles(), ut = [];
  while (it.hasNext()) {
    var f = it.next(), m = /^Ronnys data (\d{4}-\d\d-\d\d \d\d\.\d\d) ?(.*)$/.exec(f.getName());
    if (m && !f.isTrashed()) ut.push({ id: f.getId(), tid: m[1], sort: m[2] || 'natt', url: f.getUrl() });
  }
  return ut.sort(function (a, b) { return a.tid < b.tid ? 1 : -1; });
}

/** sort: natt | hand | före återställning */
function ronnyKopia_(sort) {
  var id = ronnyArkId_();
  if (!id) throw httpError_(404, 'Hittar inte Ronnys kalkylark');
  var tid = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd HH.mm');
  DriveApp.getFileById(id).makeCopy('Ronnys data ' + tid + ' ' + sort, ronnyKopiaMapp_());
  // Bara nattkopior gallras: de 14 senaste och den första varje månad i ett år
  var natt = ronnyKopior_().filter(function (k) { return k.sort === 'natt'; }), forst = {};
  natt.forEach(function (k) { forst[k.tid.slice(0, 7)] = k.id; });
  var man = Object.keys(forst).sort().slice(-RONNY_KOPIOR_MANADER_).map(function (m) { return forst[m]; });
  natt.slice(RONNY_KOPIOR_DAGAR_).forEach(function (k) { if (man.indexOf(k.id) < 0) DriveApp.getFileById(k.id).setTrashed(true); });
  return tid;
}

/** Från jobImport varje timme: en kopia per dygn, första gången efter klockan 3. */
function ronnyNattkopia_() {
  var nu = new Date(), dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd'), tim = Number(Utilities.formatDate(nu, 'Europe/Stockholm', 'H'));
  if (tim < 3 || prop_('RONNY_KOPIA_DAG') === dag || !ronnyArkId_()) return;
  ronnyKopia_('natt');
  PropertiesService.getScriptProperties().setProperty('RONNY_KOPIA_DAG', dag);
}

/** Lägger tillbaka alla flikar från en kopia. Det som gäller nu kopieras först, så att det går att ångra. */
function ronnyAterstall_(kopiaId) {
  var k = ronnyKopior_().filter(function (x) { return x.id === kopiaId; })[0];
  if (!k) throw httpError_(404, 'Kopian finns inte kvar');
  ronnyKopia_('före återställning');
  var mal = SpreadsheetApp.openById(ronnyArkId_()), antal = 0;
  SpreadsheetApp.openById(kopiaId).getSheets().forEach(function (fran) {
    var namn = fran.getName(), tmp = fran.copyTo(mal), till = mal.getSheetByName(namn);   // via en tillfällig flik: då blir tal, datum och text exakt som i kopian
    if (!till) { tmp.setName(namn); antal++; return; }
    try {
      var r = tmp.getMaxRows(), c = tmp.getMaxColumns();
      if (till.getMaxRows() < r) till.insertRowsAfter(till.getMaxRows(), r - till.getMaxRows());
      if (till.getMaxColumns() < c) till.insertColumnsAfter(till.getMaxColumns(), c - till.getMaxColumns());
      till.clearContents();
      tmp.getRange(1, 1, r, c).copyTo(till.getRange(1, 1));
      SpreadsheetApp.flush();
      antal++;
    } finally { mal.deleteSheet(tmp); }
  });
  return antal + ' flikar från ' + k.tid;
}
