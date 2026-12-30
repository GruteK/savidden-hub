/**
 * Kortet AI-reflektioner på Översikten (Niklas 2026-12-27): hur mår mobilsidan, har Ronny rapporterat fel, är det dags att optimera
 * och vilka större projekt väntar? Bara ägaren, bara läsning.
 *
 * Kortet har två delar:
 *  - nu: räknas fram här vid varje fråga ur det hubben redan vet (launcherns enheter, Fjärrhjälp, felrapporter, loggen).
 *  - text: Claudes egna reflektioner och listan över väntande projekt. Claude lägger en fil, reflektioner-<tid>.json, i hubbens
 *    datamapp i Drive och den nyaste gäller. Hubben anropar ingen AI-tjänst och skickar inget om hemmet någonstans.
 *    { sammanfattning, optimerad: launcherbygget som optimerades senast, punkter: [{ ton, tagg, text, detalj }], projekt: [{ namn, lage, detalj }] }
 * Repot är publikt: inget om läget eller projekten får stå i koden.
 */
var REFL_CACHE_ = 'refl:svar', REFL_DYGN_ = 86400000;
var REFL_JOBB_ = Object.freeze({ launcher: 'GK Launcher', mobil: 'Mobilkontroll', 'fjärrhjälp': 'Fjärrhjälp', felrapport: 'Felrapporterna', ronnyappar: 'Applistan', github: 'Hubbens uppdatering' });

function apiReflektion_(session) {
  requireOwner_(session);
  var cache = CacheService.getScriptCache(), sparat = cache.get(REFL_CACHE_);
  if (sparat) return JSON.parse(sparat);
  var ut = { t: Date.now(), nu: [], fel: [], text: null };
  // Delarna felar var för sig: det som inte gick att läsa står på kortet, så att tystnad aldrig ser ut som att allt är bra
  var del = function (namn, fn) { try { return fn(); } catch (e) { ut.fel.push(namn); console.warn('Reflektion, ' + namn + ': ' + e.message); return null; } };
  ut.text = del('Claudes reflektioner', reflText_);
  var hjalp = del('Fjärrhjälp', function () { return hjalpVy_().enheter; }) || [];
  del('Ronnys rapporter', function () { reflRapporter_(ut.nu); });
  del('Fjärrhjälp', function () { reflHjalp_(ut.nu, hjalp); });
  del('Ronnys kopior', function () { reflKopior_(ut.nu, hjalp); });
  if (prop_('LAUNCHER_ADMIN_URL') && prop_('LAUNCHER_BUILD_KEY')) {
    del('GK Launcher', function () { reflLauncher_(ut.nu, mobilHook_('mobil').mobil, hjalp, ut.text && ut.text.optimerad); });
    del('Senaste bygget', function () {
      var r = apiLauncherBygge_(session).run;
      if (r && r.status === 'completed' && r.conclusion === 'failure') refl_(ut.nu, 'varning', 8, 'Bygge', 'Bygge ' + r.number + ' av launchern misslyckades', '', 'launcher');
    });
  }
  del('Loggen', function () { reflLogg_(ut.nu); });
  ut.nu.sort(function (a, b) { return b.vikt - a.vikt; });
  var text = JSON.stringify(ut);
  if (text.length < 45000) cache.put(REFL_CACHE_, text, ut.fel.length ? 60 : 300);
  return ut;
}

/** ton: varning | bra | info. flik: dit raden leder. */
function refl_(lista, ton, vikt, tagg, text, detalj, flik) {
  lista.push({ ton: ton, vikt: vikt, tagg: tagg, text: text, detalj: detalj || '', flik: flik || '' });
}
function reflNamn_(l) { return l.length > 3 ? l.slice(0, 3).join(', ') + ' och ' + (l.length - 3) + ' till' : l.length > 1 ? l.slice(0, -1).join(', ') + ' och ' + l[l.length - 1] : l[0] || ''; }
function reflSedan_(ms) {
  var h = (Date.now() - ms) / 3600000;
  return h < 1 ? 'nyss' : h < 48 ? Math.round(h) + ' tim sedan' : Math.round(h / 24) + ' dagar sedan';
}

/* ---------- Ronnys felrapporter ---------- */
/** En rapport från betasidan är vårt eget prov och räknas inte som Ronnys. */
function reflRapporter_(lista) {
  var alla = rapportVy_(), skarpa = alla.filter(function (r) { return !r.beta; }), nya = skarpa.filter(function (r) { return !r.last; }), prov = alla.length - skarpa.length;
  var vad = function (r) { return (r.val || r.text || 'Utan beskrivning').slice(0, 140); };
  if (nya.length) refl_(lista, 'varning', 10, 'Ronny', nya.length === 1 ? 'Ronny har rapporterat ett fel som du inte har läst' : 'Ronny har rapporterat ' + nya.length + ' fel som du inte har läst', vad(nya[0]) + ' · ' + reflSedan_(nya[0].tid), 'fjarrhjalp');
  else if (skarpa.length) refl_(lista, 'info', 4, 'Ronny', 'Inga nya felrapporter från Ronny', 'Senaste: ' + vad(skarpa[0]) + ' · ' + reflSedan_(skarpa[0].tid), 'fjarrhjalp');
  else refl_(lista, 'bra', 4, 'Ronny', 'Ronny har inga felrapporter liggande', prov ? prov + (prov === 1 ? ' rapport' : ' rapporter') + ' från betasidan räknas som prov' : '', 'fjarrhjalp');
}

/* ---------- Fjärrhjälp ---------- */
/** Samma brister som brist() i web/hjalp.js, i kort form. */
function reflBrist_(l) {
  if (!l) return '';
  if (!l.behorig) return 'behörigheten saknas';
  if (l.sovNat) return 'stänger av wifi när den vilar';
  if (l.adbFel) return 'ADB fungerade inte senast';
  if (l.batteriUndantag === false) return 'får stängas för att spara batteri';
  return l.remsa ? '' : 'remsan "Niklas hjälper till" får inte visas';
}
function reflHjalp_(lista, enheter) {
  var pa = enheter.filter(function (e) { return e.status === 'godkand' && !e.av; }), friska = 0;
  pa.forEach(function (e) {
    var namn = e.namn || e.modell, ronny = e.grupp === 'ronny', tyst = Date.now() - (e.sedd || 0) > (ronny ? 12 : e.grupp === 'ovriga' ? 168 : 24) * 3600000,   // någon annans telefon får vara borta en vecka
      b = reflBrist_(e.lage);
    if (tyst) refl_(lista, 'varning', ronny ? 9 : 6, 'Tyst', namn + ' har inte svarat i Fjärrhjälp', e.sedd ? 'Hördes av ' + reflSedan_(e.sedd) : '', 'fjarrhjalp');
    else if (b) refl_(lista, 'varning', ronny ? 9 : 7, 'Se över', namn + ': ' + b, 'Mer om vad som behövs står i Fjärrhjälp', 'fjarrhjalp');
    else friska++;
  });
  if (pa.length && friska === pa.length) refl_(lista, 'bra', 2, 'Fjärrhjälp', friska === 1 ? 'Enheten svarar som den ska' : (friska === 2 ? 'Båda enheterna' : 'Alla ' + friska + ' enheter') + ' svarar som de ska', '', 'fjarrhjalp');
  var vantar = enheter.filter(function (e) { return e.status === 'vantar'; }).length;
  if (vantar) refl_(lista, 'info', 5, 'Ny', vantar + (vantar === 1 ? ' enhet väntar' : ' enheter väntar') + ' på att godkännas i Fjärrhjälp', '', 'fjarrhjalp');
  var appar = apparNya_();
  if (appar) refl_(lista, 'varning', 8, 'Appar', appar + (appar === 1 ? ' app' : ' appar') + ' att se över på enheterna', 'Ny app, eller en app som fått en känslig rättighet', 'fjarrhjalp');
}
/** Nattens kopia av Ronnys data ska aldrig vara äldre än ett par dygn. */
function reflKopior_(lista, enheter) {
  var k = ronnyKopior_()[0];
  if (!k) { if (enheter.length) refl_(lista, 'varning', 6, 'Kopia', 'Det finns ingen säkerhetskopia av Ronnys data', '', 'fjarrhjalp'); return; }
  var dygn = Math.floor((Date.now() - new Date(k.tid.slice(0, 10) + 'T12:00:00Z').getTime()) / REFL_DYGN_);
  if (dygn >= 3) refl_(lista, 'varning', 6, 'Kopia', 'Säkerhetskopian av Ronnys data är ' + dygn + ' dagar gammal', '', 'fjarrhjalp');
}

/* ---------- GK Launcher ---------- */
function reflLauncher_(lista, m, hjalp, optimerad) {
  var senaste = (m.versions || []).reduce(function (s, v) { return Math.max(s, Number(v.versionCode) || 0); }, 0), stabil = Number(m.stable) || 0;
  var pol = m.policy || {}, telefoner = (m.phones || []).filter(function (p) { return !p.franko; }), efter = [], tysta = [], utan = [], bakom = '';
  var kopior = {};
  (m.backups || []).forEach(function (b) { var t = new Date(b.created).getTime(); if (t > (kopior[b.deviceId] || 0)) kopior[b.deviceId] = t; });
  telefoner.forEach(function (p) {
    var sedd = new Date(p.seen).getTime() || 0;
    if (Date.now() - sedd > 3 * REFL_DYGN_) { tysta.push(p.name); return; }   // en enhet som inte hörs av ger ingen rättvis bild av resten
    if (!(Date.now() - (kopior[p.id] || 0) < 7 * REFL_DYGN_)) utan.push(p.name);
    if (p.sekundar || !p.versionCode) return;   // appen är gemensam, ägarens konto räknas
    // Fjärrhjälp vet vilket bygge som är inlagt även när launchern inte hunnit höra av sig
    var modell = String(p.model || '').trim().toLowerCase(), har = Number(p.versionCode);
    var lika = hjalp.filter(function (e) { return e.status === 'godkand' && e.grupp !== 'ronny' && String(e.modell || '').trim().toLowerCase() === modell; });
    if (lika.length === 1 && lika[0].lage) har = Math.max(har, Number((lika[0].lage.appar || {})[HJALP_GK_]) || 0);
    var mal = p.channel === 'stabil' ? stabil : senaste, tak = (p.update || pol).maxVersionCode;
    if (mal && har < mal && !(tak && mal > tak)) efter.push(p.name + ' har b' + har + ' och ska ha b' + mal);
  });
  if (tysta.length) refl_(lista, 'varning', 6, 'Tyst', reflNamn_(tysta) + ' har inte synkat på över tre dagar', '', 'launcher');
  if (utan.length) refl_(lista, 'varning', 5, 'Kopia', reflNamn_(utan) + ' saknar säkerhetskopia från den senaste veckan', '', 'launcher');
  if (efter.length) refl_(lista, 'info', 5, 'Bygge', efter.length === 1 ? 'En enhet väntar på ett nyare bygge' : efter.length + ' enheter väntar på ett nyare bygge', efter.slice(0, 4).join('. '), 'launcher');
  else if (telefoner.length && senaste && !tysta.length) refl_(lista, 'bra', 2, 'Bygge', 'Alla enheter har det bygge de ska ha', 'Senaste är b' + senaste + (stabil ? ', stabilt är b' + stabil : ''), 'launcher');

  // Launchern optimeras var tionde bygge (Niklas stående regel)
  if (senaste) {
    var nasta = (Math.floor((optimerad || senaste) / 10) + 1) * 10;
    if (senaste >= nasta) refl_(lista, 'varning', 7, 'Optimera', 'Dags att optimera koden i launchern', 'Senast optimerad i b' + optimerad + ', nu är den på b' + senaste, '');
    else refl_(lista, 'info', 3, 'Optimera', 'Launchern behöver inte optimeras än', 'Nästa genomgång görs i b' + nasta + ', om ' + (nasta - senaste) + (nasta - senaste === 1 ? ' bygge' : ' byggen'), '');
  }
  var ahead = Number((m.pending || {}).ahead) || 0;
  if (ahead) refl_(lista, 'info', 3, 'Väntar', ahead + (ahead === 1 ? ' ändring' : ' ändringar') + ' i launchern är inte byggda än', '', 'launcher');
}

/* ---------- Loggen ---------- */
/** Ett jobb vars senaste rad är ett fel. Har det gått bra sedan dess är felet redan över. */
function reflLogg_(lista) {
  var jobb = lastJobRuns_();
  if (jobb._fel) throw new Error(jobb._fel);
  Object.keys(REFL_JOBB_).forEach(function (j) {
    var r = jobb[j] && jobb[j].last;
    // De här loggar inte när de lyckas igen, men ett nätfel som håller i sig loggas på nytt inom ett par timmar
    if (r && (j === 'fjärrhjälp' || j === 'mobil') && JOBB_NATFEL_.test(r.msg) && Date.now() - new Date(r.at).getTime() > 3 * 3600000) return;
    if (r && r.status === 'FEL') refl_(lista, 'varning', 7, 'Fel', REFL_JOBB_[j] + ': det senaste försöket misslyckades', r.msg, 'installningar');
  });
}

/* ---------- Claudes text ---------- */
function reflText_() {
  var it = dataFolder_('').searchFiles("title contains 'reflektioner-' and trashed = false"), fil = null, namn = '';
  while (it.hasNext()) {
    var f = it.next(), n = f.getName();
    if (/^reflektioner-[\d-]{10,20}\.json$/.test(n) && n > namn) { fil = f; namn = n; }   // tiden står i namnet
  }
  if (!fil) return null;
  var d = driveJson_(fil), kort = function (v, max) { return String(v == null ? '' : v).slice(0, max); }, lista = function (v, max) { return (Array.isArray(v) ? v : []).filter(Boolean).slice(0, max); };
  return {
    t: fil.getDateCreated().getTime(), sammanfattning: kort(d.sammanfattning, 400), optimerad: Number(d.optimerad) || null,
    punkter: lista(d.punkter, 8).map(function (p) { return { ton: p.ton === 'varning' || p.ton === 'bra' ? p.ton : 'info', tagg: kort(p.tagg, 16), text: kort(p.text, 240), detalj: kort(p.detalj, 400) }; }),
    projekt: lista(d.projekt, 12).map(function (p) { return { namn: kort(p.namn, 120), lage: kort(p.lage, 20), detalj: kort(p.detalj, 400) }; })
  };
}
