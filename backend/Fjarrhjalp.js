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
  return function (nyckel, dflt) { try { return JSON.parse(alla[nyckel] || '') || dflt; } catch (e) { return dflt; } };
}
function hjalpText_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').slice(0, n); }

/** Appens fråga. En okänd enhet får bara vänta tills ägaren godkänt den. */
function fjarrhjalp_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig enhet');
  var hash = sha256Hex_(hemlig), id = hash.slice(0, 16), cache = CacheService.getScriptCache(), nu = Date.now();
  var e = hjalpLas_('HJALP_ENHETER', {})[id];
  if (!e || e.h !== hash || nu - (e.sedd || 0) > 3600000) {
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
      return alla[id];
    });
  }
  feedRateLimit_('hjalp:' + id, 1500);
  var ok = e.status === 'godkand', appar = {};
  Object.keys(req.appar || {}).slice(0, 8).forEach(function (a) { if (/^[\w.]{3,80}$/.test(a)) appar[a] = Number(req.appar[a]) || 0; });
  // Hur snart appen ska fråga igen: under hjälpen, när skärmen är tänd (från 1.8) och i vila
  var nasta = !ok ? 20 : e.av ? 900 : cache.get('hj:a:' + id) ? 4 : req.skarm === true ? 60 : 180;
  if (ok && !e.av && !req.wifi) nasta = nasta === 4 ? 15 : 600;   // över mobilnät: Ronnys platta har lite data (Niklas 2026-12-27)
  cache.put('hj:s:' + id, JSON.stringify({ tid: nu, nasta: nasta, android: hjalpText_(req.android, 10), batteri: Number(req.batteri), laddar: !!req.laddar, wifi: !!req.wifi,
    behorig: !!req.behorig, remsa: !!req.remsa, batteriUndantag: req.batteriUndantag !== false,
    sovNat: req.sovNat === 1,   // OnePlus viloläge stänger av nätet, från 1.13
    adb: req.adb === true, styr: req.styr === 'hjalp' || req.styr === 'dator' ? req.styr : '',   // från 1.9
    adbFel: hjalpText_(req.adbFel, 200), adbKollad: Number(req.adbKollad) || 0, appar: appar }), 21600);
  if (!ok) return { status: e.status, nasta: nasta };
  if (req.svar) hjalpTaSvar_(id, req.svar, cache);
  if (req.rapport) rapportTaLogg_(id, req.rapport);
  if (req.applista && ok && !e.av) apparTa_(id, req.applista);
  if (req.andra && !e.av) apparTaAndra_(id, req.andra);   // från 1.10
  var las = hjalpLasAlla_(), ut = { status: 'godkand', publik: las('HJALP_NYCKEL', {}).publik || '', nasta: nasta };   // efter det som sparats ovan
  if (e.av) return ut;   // avstängd i hubben: inga uppdrag, och enheten frågar bara en gång i kvarten
  var appar = las('APPAR_LAGE', {}), jobb = las('HJALP_KO', []).filter(function (j) { return j.id === id && j.t > nu; })[0];
  var be = rapportBe_(id, las('RAPPORT_LAGE', {}));
  if (be) ut.rapport = be;   // Ronny har rapporterat ett fel (Felrapport.js)
  ut.applista = apparHar_(id, appar);   // appen svarar med listan om den har ändrats (Ronnyappar.js)
  ut.andra = apparHarAndra_(id, appar);
  if (cache.get('hj:v:' + id)) { ut.vack = true; cache.remove('hj:v:' + id); }   // ADB-knappen i Mobilkontroll: väck launchern (från 1.12)
  if (jobb) { ut.p = jobb.p; ut.s = jobb.s; cache.put('hj:h:' + id + ':' + jobb.n, '1', 3600); }
  return ut;
}

function hjalpTaSvar_(id, svar, cache) {
  var n = Number(svar.n);
  var fanns = hjalpAndra_('HJALP_KO', [], function (ko) {
    for (var i = ko.length - 1, hit = false; i >= 0; i--) {
      if (ko[i].id === id && ko[i].n === n) { ko.splice(i, 1); hit = true; } else if (ko[i].t < Date.now()) ko.splice(i, 1);
    }
    return hit;
  });
  if (!fanns) return;   // en uppdatering av hjälpappen tas bort ur kön först när den nya versionen svarar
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
  var las = hjalpLasAlla_(), alla = las('HJALP_ENHETER', {}), ko = las('HJALP_KO', []), appar = las('APPAR_LAGE', {}), nu = Date.now(), nycklar = [];
  Object.keys(alla).forEach(function (id) { nycklar.push('hj:s:' + id, 'hj:y:' + id); });
  var cachat = nycklar.length ? CacheService.getScriptCache().getAll(nycklar) : {};
  return {
    nyckel: las('HJALP_NYCKEL', null), nya: las('RAPPORT_LAGE', {}).nya || 0,
    enheter: Object.keys(alla).map(function (id) {
      var e = alla[id], s = null;
      try { s = JSON.parse(cachat['hj:s:' + id] || 'null'); } catch (x) { /* visas som okänt */ }
      return { id: id, kod: parKod_(e.h), namn: e.namn || '', grupp: e.grupp || '', modell: e.modell, status: e.status, av: !!e.av, rsa: e.rsa, sedd: s ? s.tid : e.sedd, lage: s, styr: cachat['hj:y:' + id] ? 'hjalp' : s && nu - s.tid < (s.nasta || 180) * 1000 + 180000 ? s.styr || '' : '',
        ko: ko.filter(function (j) { return j.id === id && j.t > nu; }).map(function (j) { return { n: j.n, typ: j.typ, t: j.t }; }),
        applista: Object.keys(appar).filter(function (k) { return k.split('.')[0] === id; }).sort().map(function (k) { return appar[k].d; }).join() };
    })
  };
}

/** Webbens anrop. */
function apiHjalp_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), id = String(params.id || ''), logg = function (t) { logJob_('fjärrhjälp', 'OK', t + ' (' + session.user + ')'); };
  if (gor === 'svar') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 300);
    var svar = hjalpSvar_(id, Number(params.n));
    return { svar: svar, hamtad: !!svar || !!CacheService.getScriptCache().get('hj:h:' + id + ':' + Number(params.n)) };
  }
  if (/^rapport/.test(gor)) return apiRapport_(gor, params);
  if (/^appar/.test(gor)) return apiAppar_(gor, id, params);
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
      if (gor === 'godkann') { alla[id].status = 'godkand'; alla[id].grupp = params.grupp === 'ronny' ? 'ronny' : 'vara'; }
    });
    logg(gor + ' ' + id);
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
    hjalpAndra_('HJALP_KO', [], function (ko) {
      for (var i = ko.length - 1; i >= 0; i--) if (ko[i].t < nu) ko.splice(i, 1);
      ko.push({ id: id, n: o.n, t: o.t, typ: hjalpText_(o.typ, 12), p: p, s: s });
    });
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
    // Skärmen styrs i fem minuter efter senaste uppdraget (REMSA_KVAR i appen)
    if (/^(skarm|tryck|svep|knapp|text|play)$/.test(o.typ)) CacheService.getScriptCache().put('hj:y:' + id, '1', 300);
    else if (o.typ === 'slut') CacheService.getScriptCache().remove('hj:y:' + id);
    logg('uppdrag ' + hjalpText_(o.typ, 12) + ' till ' + id);   // aldrig innehållet
    return { n: o.n };
  } else if (gor === 'avbryt') {
    hjalpAndra_('HJALP_KO', [], function (ko) { for (var i = ko.length - 1; i >= 0; i--) if (ko[i].id === id) ko.splice(i, 1); });
  } else if (gor === 'oppna') {
    CacheService.getScriptCache().put('hj:a:' + id, '1', 600);
  } else if (gor !== 'las') throw httpError_(400, 'Okänd åtgärd');
  return hjalpVy_();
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
